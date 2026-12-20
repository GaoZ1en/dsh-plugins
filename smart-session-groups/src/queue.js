import { z } from 'zod';
import { createHash, randomUUID } from 'node:crypto';
import { ClassificationError, boundDialogue, contentFingerprint } from './classifier.js';
import { applyClassification, createWorkspace } from './domain.js';

const DRAFT_TTL = 15 * 60 * 1000;
const MAX_DRAFTS = 32;
const terminalStates = new Set(['applied', 'stale', 'expired', 'discarded']);
const batchIdSchema = z.string().uuid();
const pathFor = (document, id) => {
  const parts = [];
  while (id !== null) {
    const group = document.groups.find(item => item.id === id);
    if (!group) return '未分组';
    parts.unshift(group.name); id = group.parentId;
  }
  return parts.join(' / ') || '未分组';
};

const count = z.number().int().nonnegative().safe();
export const usageSchema = z.object({ day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), calls: count,
  inputTokens: count, outputTokens: count, unreportedCalls: count,
  attempts: z.record(z.string().regex(/^[a-f0-9]{64}$/), z.object({ fingerprint: z.string().regex(/^[a-f0-9]{64}$/), at: count }).strict()),
}).strict();
const freshUsage = now => ({ day: new Date(now).toISOString().slice(0,10), calls: 0, inputTokens: 0, outputTokens: 0, unreportedCalls: 0, attempts: {} });
const attemptKey = (workspaceId, sessionId) => createHash('sha256').update(JSON.stringify([workspaceId,sessionId])).digest('hex');

/** Durable call reservation precedes provider dispatch, so crashes cannot reset the daily cap. */
export class UsageLedger {
  constructor(table, now = Date.now) { this.table = table; this.now = now; this.tail = Promise.resolve(); }
  serial(fn) { const task = this.tail.then(fn); this.tail = task.catch(() => {}); return task; }
  async read() {
    const raw = await this.table.get('usage');
    const value = raw === undefined ? freshUsage(this.now()) : usageSchema.parse(structuredClone(raw));
    return value.day === freshUsage(this.now()).day ? value : freshUsage(this.now());
  }
  reserve(workspaceId, sessionId, fingerprint, limit, manual) {
    return this.serial(async () => {
      const value = await this.read();
      if (value.calls >= limit) throw new ClassificationError('daily-limit');
      const key = attemptKey(workspaceId, sessionId);
      if (!manual && value.attempts[key]?.fingerprint === fingerprint) throw new ClassificationError('already-attempted');
      value.calls++; value.unreportedCalls++;
      value.attempts[key] = { fingerprint, at: this.now() };
      const entries = Object.entries(value.attempts).sort((a,b) => b[1].at-a[1].at).slice(0,1000);
      value.attempts = Object.fromEntries(entries);
      usageSchema.parse(value);
      await this.table.put('usage', value);
      return value.day;
    });
  }
  record(day, usage) {
    return this.serial(async () => {
      const value = await this.read();
      if (value.day !== day || !usage.reported) return;
      value.inputTokens += usage.inputTokens; value.outputTokens += usage.outputTokens;
      value.unreportedCalls = Math.max(0,value.unreportedCalls-1);
      usageSchema.parse(value);
      await this.table.put('usage',value);
    });
  }
}

/** One globally serialized worker; browser polling neither starts calls nor owns the queue. */
export class ClassificationQueue {
  constructor({ store, loadSource, predict, ledger, captureSource = () => null, now = Date.now, debounceMs = 30000,
    setTimer = setTimeout, clearTimer = clearTimeout, draftTtlMs = DRAFT_TTL, globalSettings }) {
    Object.assign(this,{store,loadSource,predict,ledger,captureSource,now,debounceMs,setTimer,clearTimer,draftTtlMs,globalSettings});
    this.pending = new Map(); this.results = new Map(); this.drafts = new Map(); this.applyJobs = new Set();
    this.current = null; this.timer = null; this.closed = false; this.lifetime = new AbortController();
    this.worker = Promise.resolve();
    this.unsubscribeSettings = globalSettings?.subscribe(()=>this.invalidateConfiguration());
  }
  invalidateConfiguration() {
    for (const draft of this.drafts.values()) if (!terminalStates.has(draft.state)) this.endDraft(draft,'stale','settings-changed');
    this.current?.controller.abort('settings-changed');
    for (const [key,item] of this.pending) {this.pending.delete(key);this.mark(item,'cancelled','settings-changed');}
    this.arm();
  }
  key(workspaceId,sessionId) { return JSON.stringify([workspaceId,sessionId]); }
  expireDrafts() {
    for (const draft of this.drafts.values()) if (!terminalStates.has(draft.state) && this.now() >= draft.expiresAt) this.endDraft(draft, 'expired', 'batch-expired');
  }
  endDraft(draft, state, reason) {
    draft.state = state; draft.reason = reason; draft.controller.abort(reason);
    for (const [key, item] of this.pending) if (item.batchId === draft.id) this.pending.delete(key);
    for (const item of draft.items) if (['queued','running','ready'].includes(item.status)) {
      item.status = state === 'stale' || state === 'expired' ? 'stale' : 'cancelled'; item.reason = reason;
    }
    // No old model output should remain visible or be forwarded by later items.
    for (const item of draft.items) {
      item.toPath = item.fromPath; item.toGroupId = item.fromGroupId;
      delete item.confidence; delete item.newGroups;
    }
    draft.virtual = null; draft.entries = []; draft.bindings.clear();
    this.arm();
  }
  getDraft(workspaceId, batchId) {
    createWorkspace(workspaceId);
    if (!batchIdSchema.safeParse(batchId).success) throw new ClassificationError('invalid-input');
    this.expireDrafts();
    const draft = this.drafts.get(workspaceId);
    // Evicted/disposed drafts are never reconstructed or implicitly rerun.
    if (!draft || draft.id !== batchId) throw new ClassificationError('batch-not-found-or-expired');
    return draft;
  }
  assertDraft(draft) {
    this.expireDrafts();
    if (this.closed) throw new ClassificationError('closed');
    if (terminalStates.has(draft.state)) throw new ClassificationError(draft.reason ?? 'batch-stale');
    if (this.globalSettings) {
      try {this.globalSettings.assertCurrent(draft.configToken,{requireConfigured:true});}
      catch(error) {this.endDraft(draft,'stale','settings-changed');throw error;}
    }
  }
  // Earlier suggestions contribute virtual group labels to later requests.
  // Removing or replacing any source invalidates even partial suggestions.
  assertSources(draft) {
    for (const binding of draft.bindings.values()) if (!binding.current()) {
      this.endDraft(draft,'stale','source-changed');
      throw new ClassificationError('source-changed');
    }
  }
  async checkRevision(draft) {
    this.assertDraft(draft);
    const document = await this.store.snapshot(draft.workspaceId);
    this.assertDraft(draft);
    if (document.revision !== draft.baseRevision) {
      this.endDraft(draft, 'stale', 'revision-conflict');
      throw new ClassificationError('revision-conflict');
    }
    return document;
  }
  async startBatch(workspaceId, sessionIds, {maxCalls=50, includeGrouped=false, configRevision, bindings} = {}) {
    createWorkspace(workspaceId);
    if (this.closed) throw new ClassificationError('closed');
    if (!Array.isArray(sessionIds) || !sessionIds.length || sessionIds.length > 50 || !Number.isInteger(maxCalls) || maxCalls < 1 || maxCalls > 50 || typeof includeGrouped !== 'boolean') throw new ClassificationError('invalid-input');
    const ids = [...new Set(sessionIds)];
    for (const id of ids) createWorkspace(id);
    if (ids.length > maxCalls) throw new ClassificationError('batch-limit');
    this.expireDrafts();
    const previous = this.drafts.get(workspaceId);
    if (previous && !terminalStates.has(previous.state)) throw new ClassificationError('batch-active');
    if (!previous && this.drafts.size >= MAX_DRAFTS) {
      const removable = [...this.drafts].find(([,value]) => terminalStates.has(value.state));
      if (!removable) throw new ClassificationError('batch-capacity');
      this.drafts.delete(removable[0]);
    }
    if (this.pending.size + ids.length > 1000) throw new ClassificationError('queue-capacity');
    if (ids.some(id => this.pending.has(this.key(workspaceId,id)) || this.current?.key === this.key(workspaceId,id))) throw new ClassificationError('session-already-queued');
    const configToken = this.globalSettings?.capture({requireConfigured:true});
    if (this.globalSettings) {
      if (!Number.isSafeInteger(configRevision) || configRevision < 0) throw new ClassificationError('invalid-input');
      if (configToken.revision !== configRevision) throw new ClassificationError('global-settings-changed');
    }
    const selected = new Map();
    for (const id of ids) {
      const binding = bindings ? bindings.get(id) : this.captureSource(id,workspaceId);
      if (!binding?.current()) throw new ClassificationError('source-changed');
      selected.set(id,binding);
    }
    const draft = {id:randomUUID(),workspaceId,bindings:selected,state:'preparing',baseRevision:null,configToken,createdAt:this.now(),expiresAt:this.now()+this.draftTtlMs,
      controller:new AbortController(),applyController:null,entries:[],virtual:null,items:ids.map(sessionId=>({sessionId,status:'queued',fromGroupId:null,toGroupId:null,fromPath:'未分组',toPath:'未分组'}))};
    this.drafts.set(workspaceId,draft); this.arm();
    try {
      const document = await this.store.snapshot(workspaceId);
      this.assertDraft(draft);
      if (draft.controller.signal.aborted) throw new ClassificationError('cancelled');
      if (!document.settings.provider || !document.settings.model) throw new ClassificationError('model-required');
      this.assertSources(draft);
      draft.baseRevision = document.revision; draft.virtual = document;
      for (const item of draft.items) {
        const assignment = document.assignments[item.sessionId];
        if (assignment?.manualLock) throw new ClassificationError('session-locked');
        if (assignment?.groupId && !includeGrouped) throw new ClassificationError('include-grouped-required');
        item.fromGroupId = item.toGroupId = assignment?.groupId ?? null;
        item.fromPath = item.toPath = pathFor(document,item.fromGroupId);
      }
      draft.state = 'running';
      for (const sessionId of ids) {
        const key = this.key(workspaceId,sessionId);
        const item = {key,workspaceId,sessionId,binding:selected.get(sessionId),manual:true,batchId:draft.id,due:this.now()};
        this.pending.set(key,item); this.mark(item,'queued');
      }
      this.arm(); return {queued:ids.length,batchId:draft.id};
    } catch (error) {
      if (draft.state === 'cancelled') {
        for (const item of draft.items) if (item.status === 'queued') {item.status='cancelled';item.reason='cancelled';}
        draft.virtual=null;
      } else if (!terminalStates.has(draft.state)) this.endDraft(draft,'discarded',safeError(error));
      throw error;
    }
  }
  finishDraft(draft) {
    if (draft && !terminalStates.has(draft.state) && draft.state !== 'applying' && !draft.items.some(item=>['queued','running'].includes(item.status))) {
      draft.state = draft.controller.signal.aborted ? 'cancelled' : 'ready';
    }
  }
  batchView(draft) {
    if (!draft) return null;
    return {id:draft.id,state:draft.state,baseRevision:draft.baseRevision,configRevision:draft.configToken?.revision ?? null,canApply:['ready','cancelled'].includes(draft.state) && draft.entries.length>0,
      createdAt:draft.createdAt,expiresAt:draft.expiresAt,...draft.reason ? {reason:draft.reason} : {},items:structuredClone(draft.items)};
  }
  applyBatch(...args) {
    const task = this.runApplyBatch(...args);
    this.applyJobs.add(task);
    task.then(()=>this.applyJobs.delete(task),()=>this.applyJobs.delete(task));
    return task;
  }
  async runApplyBatch(workspaceId,batchId,expectedRevision,{confirmed=false}={}) {
    if (confirmed !== true) throw new ClassificationError('confirmation-required');
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) throw new ClassificationError('invalid-input');
    const draft = this.getDraft(workspaceId,batchId);
    if (expectedRevision !== draft.baseRevision) throw new ClassificationError('revision-conflict');
    if (draft.state === 'applied') throw new ClassificationError('batch-already-applied');
    this.assertDraft(draft);
    this.assertSources(draft);
    if (draft.state === 'applying') throw new ClassificationError('batch-applying');
    if (!this.batchView(draft).canApply) throw new ClassificationError('batch-not-ready');
    draft.state = 'applying';
    const controller = draft.applyController = new AbortController();
    const signal = AbortSignal.any([controller.signal,this.lifetime.signal]);
    const sources = [];
    const guard = () => {
      this.assertDraft(draft);
      if (signal.aborted) throw new ClassificationError('cancelled');
      for (const source of sources) source.assertCurrent?.();
    };
    try {
      await this.checkRevision(draft); guard();
      for (const entry of draft.entries) {
        const source = await this.loadSource(workspaceId,entry.result.sessionId,signal,draft.bindings.get(entry.result.sessionId)); guard();
        if (!source.eligible || source.busy || contentFingerprint(source.dialogue,draft.virtual.settings) !== entry.result.fingerprint) throw new ClassificationError('source-changed');
        sources.push(source); guard();
      }
      await this.checkRevision(draft); guard();
      const appliedIds = new Set(draft.entries.map(entry=>entry.result.sessionId));
      const document = await this.store.classifyBatch(workspaceId,draft.baseRevision,draft.entries,{guard:()=>{guard(); this.assertSources(draft);}});
      // The synchronous updater is the linearization point. Cancellation, source
      // events or expiry during the subsequent durability await cannot roll it back.
      draft.state = 'applied'; delete draft.reason; draft.virtual = null; draft.entries = []; draft.bindings.clear();
      for (const item of draft.items) if (appliedIds.has(item.sessionId)) { item.status = 'applied'; delete item.reason; }
      return {document,batch:this.batchView(draft)};
    } catch (error) {
      if (!terminalStates.has(draft.state)) {
        if (signal.aborted && !this.closed) { draft.state = 'cancelled'; draft.reason = 'cancelled'; }
        else this.endDraft(draft,'stale',safeError(error));
      }
      throw error;
    } finally { draft.applyController = null; }
  }
  discardBatch(workspaceId,batchId) {
    const draft = this.getDraft(workspaceId,batchId);
    if (draft.state === 'applying') throw new ClassificationError('batch-applying');
    if (draft.state === 'applied') throw new ClassificationError('batch-already-applied');
    this.endDraft(draft,'discarded','batch-discarded');
    return {discarded:true,batch:this.batchView(draft)};
  }
  mark(item,status,reason) {
    if (item.batchId) {
      const draft = this.drafts.get(item.workspaceId);
      const entry = draft?.id === item.batchId && draft.items.find(value=>value.sessionId===item.sessionId);
      if (entry && !terminalStates.has(draft.state)) {
        entry.status = status; if (reason) entry.reason = reason;
        this.finishDraft(draft);
      }
    }
    const key = this.key(item.workspaceId,item.sessionId);
    this.results.delete(key);
    this.results.set(key,{workspaceId:item.workspaceId,sessionId:item.sessionId,status,...reason ? {reason} : {}});
    while (this.results.size>500) this.results.delete(this.results.keys().next().value);
  }
  enqueue(workspaceId,sessionIds,{manual=false,maxCalls=50,delayMs=this.debounceMs,header,turnEnd}={}) {
    if (this.closed) throw new ClassificationError('closed');
    if (manual) throw new ClassificationError('use-start-batch');
    createWorkspace(workspaceId);
    if (!Array.isArray(sessionIds) || sessionIds.length > 50) throw new ClassificationError('invalid-input');
    for (const id of sessionIds) createWorkspace(id);
    if (!Number.isInteger(maxCalls) || maxCalls<1 || maxCalls>50) throw new ClassificationError('invalid-call-limit');
    let configToken;
    try {configToken=this.globalSettings?.capture({requireConfigured:true});}
    catch(error) {for(const sessionId of sessionIds)this.mark({workspaceId,sessionId},'skipped',safeError(error));return 0;}
    let queued=0;
    for (const sessionId of [...new Set(sessionIds)].slice(0,maxCalls)) {
      const key=this.key(workspaceId,sessionId);
      if ((this.current?.key===key && !this.current.controller.signal.aborted) || this.pending.has(key)) continue;
      if (this.pending.size>=1000) break;
      const binding=this.captureSource(sessionId,workspaceId,header,turnEnd);
      if (!binding) { this.mark({workspaceId,sessionId},'skipped','ineligible'); continue; }
      const item={key,workspaceId,sessionId,binding,manual,configToken,due:this.now()+delayMs};
      this.pending.set(key,item); this.mark(item,'queued'); queued++;
    }
    this.arm(); return queued;
  }
  invalidateSession(sessionId) {
    for (const draft of this.drafts.values()) if (!terminalStates.has(draft.state) && draft.items.some(item=>item.sessionId===sessionId)) this.endDraft(draft,'stale','source-changed');
    if (this.current?.sessionId===sessionId) this.current.controller.abort('source-changed');
    for (const [key,item] of this.pending) if (item.sessionId===sessionId) {
      this.pending.delete(key); this.mark(item,'cancelled','source-changed');
    }
    this.arm();
  }
  cancel(workspaceId) {
    const draft = this.drafts.get(workspaceId);
    if (draft && !terminalStates.has(draft.state)) {
      draft.controller.abort('cancelled'); draft.applyController?.abort('cancelled');
      if (draft.state !== 'applying') draft.state = 'cancelled';
      draft.reason = 'cancelled';
    }
    let cancelled=0;
    if (this.current?.workspaceId===workspaceId) { this.current.controller.abort('cancelled'); cancelled++; }
    for (const [key,item] of this.pending) if (item.workspaceId===workspaceId) {
      this.pending.delete(key); this.mark(item,'cancelled'); cancelled++;
    }
    this.arm(); return cancelled;
  }
  arm() {
    if (this.timer!==null) { this.clearTimer(this.timer); this.timer=null; }
    if (this.closed) return;
    const deadlines = [...this.drafts.values()].filter(draft=>!terminalStates.has(draft.state)).map(draft=>draft.expiresAt);
    if (!this.current) deadlines.push(...[...this.pending.values()].map(item=>item.due));
    if (!deadlines.length) return;
    const due=Math.min(...deadlines);
    this.timer=this.setTimer(()=>{this.timer=null; this.expireDrafts(); void this.drain(); this.arm();},Math.max(0,due-this.now()));
    this.timer?.unref?.();
  }
  async drain() {
    if (this.closed || this.current) return this.worker;
    const item=[...this.pending.values()].filter(entry=>entry.due<=this.now()).sort((a,b)=>a.due-b.due)[0];
    if (!item) {this.arm();return;}
    this.pending.delete(item.key);
    this.current={...item,controller:new AbortController()};
    this.mark(item,'running');
    const current=this.current;
    this.worker=this.run(current).catch(error=>{
      const draft = item.batchId ? this.drafts.get(item.workspaceId) : null;
      const aborted = current.controller.signal.aborted || draft?.controller.signal.aborted;
      this.mark(item,aborted ? 'cancelled' : error?.code==='source-changed' ? 'skipped' : 'error', safeError(error));
    }).finally(()=>{this.current=null; this.finishDraft(item.batchId ? this.drafts.get(item.workspaceId) : null); this.arm();});
    return this.worker;
  }
  async run(item) {
    const draft = item.batchId ? this.getDraft(item.workspaceId,item.batchId) : null;
    const signal=AbortSignal.any([this.lifetime.signal,item.controller.signal,...draft ? [draft.controller.signal] : []]);
    const guard=()=>{
      if (draft) this.assertDraft(draft);
      else this.globalSettings?.assertCurrent(item.configToken,{requireConfigured:true});
      if (signal.aborted) throw new ClassificationError(signal.reason === 'cancelled' ? 'cancelled' : 'source-changed');
      if (!item.binding.current()) {
        if (draft) this.endDraft(draft,'stale','source-changed');
        throw new ClassificationError('source-changed');
      }
    };
    const stored=await this.store.snapshot(item.workspaceId); guard();
    if (draft && stored.revision !== draft.baseRevision) { this.endDraft(draft,'stale','revision-conflict'); throw new ClassificationError('revision-conflict'); }
    const document = draft ? draft.virtual : stored;
    if (!item.manual && !document.settings.enabled) {this.mark(item,'skipped','disabled');return;}
    if (!document.settings.provider || !document.settings.model) throw new ClassificationError('model-required');
    if (document.assignments[item.sessionId]?.manualLock) {this.mark(item,'skipped','session-locked');return;}
    const source=await this.loadSource(item.workspaceId,item.sessionId,signal,item.binding); guard();
    if (!source.eligible) {this.mark(item,'skipped',source.reason??'ineligible');return;}
    if (source.busy) {
      // A turn/end may precede subsequent queued work. Never read its transient state as idle.
      this.mark(item,item.manual ? 'skipped' : 'deferred','busy');
      if (!item.manual) this.pending.set(item.key,{...item,due:this.now()+this.debounceMs});
      return;
    }
    const fingerprint=contentFingerprint(source.dialogue,document.settings);
    const previous=document.processed[item.sessionId];
    if (!item.manual && previous?.fingerprint===fingerprint) {this.mark(item,'skipped','unchanged');return;}
    if (!item.manual && previous && this.now()-previous.classifiedAt<document.settings.cooldownMs) {
      this.pending.set(item.key,{...item,due:previous.classifiedAt+document.settings.cooldownMs});
      this.mark(item,'queued','cooldown'); return;
    }
    const excerpt=boundDialogue(source.dialogue,document.settings.maxContextChars);
    if (!excerpt.messages.length) {this.mark(item,'skipped','no-dialogue');return;}
    if (draft) await this.checkRevision(draft);
    guard(); source.assertCurrent?.();
    if (draft) this.assertSources(draft);
    const day=await this.ledger.reserve(item.workspaceId,item.sessionId,fingerprint,document.settings.dailyLimit,item.manual);
    if (draft) await this.checkRevision(draft);
    guard(); source.assertCurrent?.();
    const predicted=await this.predict(document,item.sessionId,excerpt,signal,{beforeDispatch:()=>{guard();source.assertCurrent?.();if (draft) this.assertSources(draft);}});
    // Record billable usage even if user changes grouping while the request runs.
    await this.ledger.record(day,predicted.usage);
    guard();
    const latest=await this.loadSource(item.workspaceId,item.sessionId,signal,item.binding); guard();
    if (!latest.eligible || latest.busy || fingerprint!==contentFingerprint(latest.dialogue,document.settings)) throw new ClassificationError('source-changed');
    if (draft) {
      await this.checkRevision(draft); guard(); latest.assertCurrent?.();
      this.assertSources(draft);
      const result = {...predicted.result,sessionId:item.sessionId,fingerprint,endSeq:source.endSeq};
      const groupIds = []; const at = this.now();
      const next = applyClassification(document,result,{expectedRevision:document.revision,sessionIds:draft.items.map(value=>value.sessionId),now:at,
        idFactory:()=>{const id=randomUUID(); groupIds.push(id); return id;}});
      const view = draft.items.find(value=>value.sessionId===item.sessionId);
      view.confidence = result.confidence;
      // Low-confidence proposals are displayed but are not silently committed.
      if (next.processed[item.sessionId].status !== 'applied') { this.mark(item,'skipped','low-confidence'); return; }
      const toGroupId = next.assignments[item.sessionId].groupId;
      Object.assign(view,{toGroupId,toPath:pathFor(next,toGroupId),newGroups:next.groups.filter(group=>groupIds.includes(group.id)).map(({id,parentId,name})=>({id,parentId,name}))});
      draft.entries.push({result,groupIds,at,toGroupId}); draft.virtual = next;
      this.mark(item,'ready'); return;
    }
    const committed=await this.store.classify(item.workspaceId,document.revision,{
      ...predicted.result,sessionId:item.sessionId,fingerprint,endSeq:source.endSeq,
    },{guard:()=>{guard();latest.assertCurrent?.();}});
    this.mark(item,committed.processed[item.sessionId]?.status??'applied');
  }
  async status(workspaceId) {
    this.expireDrafts();
    const draft = this.drafts.get(workspaceId);
    if (draft && draft.baseRevision !== null && !terminalStates.has(draft.state) && draft.state !== 'applying') {
      try { await this.checkRevision(draft); } catch (error) { if (!terminalStates.has(draft.state)) throw error; }
    }
    const usage=await this.ledger.read();
    this.expireDrafts();
    if (draft && !terminalStates.has(draft.state) && draft.state !== 'applying') {
      try { this.assertSources(draft); } catch (error) { if (error.code!=='source-changed') throw error; }
    }
    return { batch:this.batchView(draft), queued:[...this.pending.values()].filter(item=>item.workspaceId===workspaceId).length,
      running:this.current?.workspaceId===workspaceId ? this.current.sessionId : null,
      items:[...this.results.values()].filter(item=>item.workspaceId===workspaceId).map(({workspaceId:_,...item})=>item).slice(-100),
      usage:{day:usage.day,calls:usage.calls,inputTokens:usage.inputTokens,outputTokens:usage.outputTokens,unreportedCalls:usage.unreportedCalls} };
  }
  async dispose() {
    if (this.closed) return this.worker;
    this.closed=true; this.unsubscribeSettings?.(); this.lifetime.abort('disposed');
    if (this.timer!==null) this.clearTimer(this.timer);
    this.timer=null; this.pending.clear();
    await Promise.allSettled([this.worker,...this.applyJobs]);
    this.drafts.clear();
  }
}

export function safeError(error) {
  return typeof error?.code==='string' && /^[a-z][a-z0-9-]{0,80}$/.test(error.code) ? error.code : 'classification-failed';
}
