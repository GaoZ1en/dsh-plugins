import { randomUUID } from 'node:crypto';
import { setImmediate as yieldToHost } from 'node:timers/promises';
import { z } from 'zod';
import { captureWindow, windowDialogue } from './privacy.js';
import { defineDomain, domainTable } from '@deepseek-ai/dsh-storage-domain';
import { validateWorkspace, createWorkspace } from './domain.js';
import { GroupStore } from './store.js';
import { classifyWithModel, ClassificationError, abortable } from './classifier.js';
import { ClassificationQueue, UsageLedger, usageSchema, safeError } from './queue.js';
import { GlobalSettings, globalSettingsDomainSpec, sharedSettingsSchema } from './global-settings.js';

export const name = 'koishi-smart-session-groups';
export const inject = ['connection','storageDomain','workspaceRegistry','sessionQuery','agents','llm'];
const PREFIX = 'koishi.smartGroups.';
const identifier = z.string().min(1).max(200).refine(value=>{try {createWorkspace(value);return true;} catch {return false;}});
const scope = z.object({workspaceId:identifier}).strict();
const schemas = {
  snapshot:scope, status:scope, cancel:scope,
  preview:z.object({workspaceId:identifier,includeGrouped:z.boolean().optional().default(false)}).strict(),
  models:z.object({}).strict(),
  globalSettings:z.object({}).strict(),
  updateGlobalSettings:z.object({expectedRevision:z.number().int().nonnegative().safe(),settings:sharedSettingsSchema,confirmed:z.literal(true)}).strict(),
  mutate:z.object({workspaceId:identifier,expectedRevision:z.number().int().nonnegative().safe(),operation:z.record(z.string(),z.unknown()),configRevision:z.number().int().nonnegative().safe().optional()}).strict(),
  classify:z.object({workspaceId:identifier,previewId:z.string().uuid(),sessionIds:z.array(identifier).min(1).max(50),confirmed:z.literal(true),maxCalls:z.number().int().min(1).max(50),includeGrouped:z.boolean().optional().default(false),configRevision:z.number().int().nonnegative().safe()}).strict(),
  applyBatch:z.object({workspaceId:identifier,batchId:z.string().uuid(),expectedRevision:z.number().int().nonnegative().safe(),confirmed:z.literal(true)}).strict(),
  discardBatch:z.object({workspaceId:identifier,batchId:z.string().uuid()}).strict(),
};
const documentSchema = z.unknown().superRefine((value,ctx)=>{
  try {validateWorkspace(value);} catch {ctx.addIssue({code:'custom',message:'Invalid grouping document; manual state must be recovered, not discarded.'});}
});
export const domainSpec = defineDomain({ name:'koishi_smart_session_groups', version:1, layout:'per-record',
  tables:{ workspaces:domainTable(documentSchema), metadata:domainTable(usageSchema) } });

function busyAgent(ctx,sessionId) {
  const agent=ctx.agents.get(sessionId);
  return Boolean(agent && (agent.status!=='idle' || agent.inbox.nextTurn.length || agent.inbox.nextStep.length));
}

/** Read current authoritative membership and current surface; never the assembled LLM request. */
export async function loadSource(ctx,workspaceId,sessionId,signal,window = captureWindow(ctx,sessionId)) {
  signal.throwIfAborted();
  const member=()=>ctx.workspaceRegistry.get(workspaceId)?.sessionIds.includes(sessionId)===true;
  const archived=()=>ctx.workspaceRegistry.archivedSessionIds.includes(sessionId);
  if (!member()) throw new ClassificationError('session-not-in-workspace');
  if (archived()) return {eligible:false,reason:'archived'};
  const privateSession = {eligible:false,reason:'privacy-changed'};
  if (!window?.current()) return privateSession;
  if (busyAgent(ctx,sessionId)) return {eligible:true,busy:true};
  const surface=await abortable(ctx.sessionQuery.readSurface(sessionId),signal);
  signal.throwIfAborted();
  if (!member()) throw new ClassificationError('session-not-in-workspace');
  if (surface.session.origin==='subagent') return {eligible:false,reason:'subagent'};
  if (!window.current(surface.session)) return privateSession;
  if (!surface.events.some(event=>event.seq>=window.since && event.type==='user/message' && event.data?.source?.kind==='user')) {
    return {eligible:false,reason:'empty-session'};
  }
  const log=await abortable(ctx.sessionQuery.readSession(sessionId),signal);
  signal.throwIfAborted();
  if (!member()) throw new ClassificationError('session-not-in-workspace');
  if (!window.current(log.session) || log.session.origin==='subagent') return privateSession;
  const dialogue=windowDialogue(surface,log,window.since);
  if (!dialogue.some(message=>message.role==='user')) return {eligible:false,reason:'empty-session'};
  return {eligible:!archived(),busy:busyAgent(ctx,sessionId),dialogue,endSeq:surface.capturedThroughSeq??0,
    assertCurrent(){
      signal.throwIfAborted();
      if (!window.current(surface.session)) throw new ClassificationError('privacy-changed');
      if (!member() || archived() || busyAgent(ctx,sessionId)) throw new ClassificationError('source-changed');
    }};
}

/** Handlers use Connection's owner-only exact route admission; no browser credential is read. */
export function makeRoute(method,dispatch) {
  return {path:'/api/'+PREFIX+method,methods:['POST'],requestBody:'buffered',
    async fetch(request) {
      if (request.method!=='POST') return new Response('method not allowed',{status:405});
      if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) return new Response('unsupported content type',{status:415});
      let envelope;
      try {
        // Read with a streaming byte cap even though the carrier may already buffer the body.
        const reader=request.body?.getReader(); if (!reader) throw new Error('empty');
        const chunks=[]; let bytes=0;
        try {
          for (;;) {
            const next=await reader.read(); if (next.done) break;
            bytes+=next.value.byteLength;
            if (bytes>64*1024) {await reader.cancel();return new Response('request too large',{status:413});}
            chunks.push(next.value);
          }
        } finally {reader.releaseLock();}
        const merged=new Uint8Array(bytes); let offset=0;
        for (const chunk of chunks) {merged.set(chunk,offset);offset+=chunk.byteLength;}
        envelope=z.object({type:z.literal('client-request'),rpcId:z.string().min(1).max(200),method:z.literal(PREFIX+method),payload:z.unknown()}).strict()
          .parse(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(merged)));
      } catch {return new Response('invalid request',{status:400});}
      let result;
      try {
        const payload=schemas[method].parse(envelope.payload);
        const value=await dispatch(method,payload,request.signal);
        result={ok:true,value};
      } catch(error) {
        const code=error instanceof z.ZodError ? 'invalid-input' : safeError(error);
        result={ok:false,error:{code,message:code}};
      }
      return Response.json({type:'server-response',rpcId:envelope.rpcId,result},{headers:{'cache-control':'no-store'}});
    }};
}

/** A storage-open failure disables grouping, not the official-derived workspace browser. */
export async function apply(ctx) {
  let domain,settingsDomain,globalSettings,store,queue,storageError;
  // The browser gets an opaque one-use reference, never an epoch or a header.
  const previews=new Map();
  try {
    domain=await ctx.storageDomain.open(domainSpec);
    const workspaceMembers=workspaceId=>{
      const workspace=ctx.workspaceRegistry.get(workspaceId);
      return workspace ? [...workspace.sessionIds] : null;
    };
    settingsDomain=await ctx.storageDomain.open(globalSettingsDomainSpec);
    globalSettings=new GlobalSettings(settingsDomain.table('configuration'),{legacyDocuments:()=>domain.table('workspaces').entries(),
      titleFor:id=>ctx.workspaceRegistry.get(id)?.title});
    await globalSettings.initialize();
    store=new GroupStore(domain.table('workspaces'),{workspaceMembers,workspaceMembersNow:workspaceMembers,globalSettings});
    const ledger=new UsageLedger(domain.table('metadata'));
    // Validate durable metadata before exposing mutations; do not silently reset a corrupt quota record.
    await ledger.read();
    queue=new ClassificationQueue({store,ledger,globalSettings,
      capturePrivacy:(id,header)=>captureWindow(ctx,id,header),
      loadSource:(workspaceId,sessionId,signal,window)=>loadSource(ctx,workspaceId,sessionId,signal,window),
      predict:(document,sessionId,excerpt,signal,options)=>classifyWithModel(ctx.llm,document,sessionId,excerpt,signal,options)});
  } catch(error) {
    storageError=new ClassificationError('storage-unavailable');
    ctx.logger?.warn?.('Smart grouping storage unavailable; grouping disabled and original workspace operations retained.');
  }
  const requireReady=()=>{if(storageError)throw storageError;};
  const requireWorkspace=workspaceId=>{
    const workspace=ctx.workspaceRegistry.get(workspaceId);
    if(!workspace)throw new ClassificationError('workspace-not-found');
    return workspace;
  };
  async function candidates(workspaceId,signal,includeGrouped=false) {
    const document=await store.snapshot(workspaceId);
    signal.throwIfAborted();
    const workspace=requireWorkspace(workspaceId);
    const headers=await ctx.sessionQuery.listSessions(signal);signal.throwIfAborted();
    const available=new Map(headers.filter(item=>item.header.origin!=='subagent').map(item=>[item.header.id,item.header]));
    const ids=workspace.sessionIds.filter(id=>available.has(id) && !ctx.workspaceRegistry.archivedSessionIds.includes(id) && !document.assignments[id]?.manualLock && (includeGrouped || !document.assignments[id]?.groupId))
      .sort((a,b)=>Number(Boolean(document.assignments[a]?.groupId))-Number(Boolean(document.assignments[b]?.groupId)));
    // Limit expensive surface reads; preview may be repeated for subsequent batches.
    const grants=new Map();
    let reads=0,privacySkipped=0,scanned=0;
    for(const id of ids) {
      // Skip private headers before spending the bounded surface-read budget.
      if (++scanned%64===0) await yieldToHost(undefined,{signal});
      signal.throwIfAborted();
      if(busyAgent(ctx,id))continue;
      const window=captureWindow(ctx,id,available.get(id));
      if (!window) {privacySkipped++;continue;}
      reads++;
      const source=await loadSource(ctx,workspaceId,id,signal,window);
      signal.throwIfAborted();
      if(source.eligible && !source.busy) {source.assertCurrent();grants.set(id,window);}
      else if(source.reason==='privacy-changed')privacySkipped++;
      if(grants.size>=50 || reads>=200)break;
    }
    const latest=await store.snapshot(workspaceId);signal.throwIfAborted();
    if(latest.revision!==document.revision)throw new ClassificationError('revision-conflict');
    return {document,grants,privacySkipped};
  }
  const dispatch=async(method,payload,signal)=>{
    signal.throwIfAborted();requireReady();
    if(method==='globalSettings')return globalSettings.snapshot();
    if(method==='updateGlobalSettings')return globalSettings.update(payload.expectedRevision,payload.settings,{confirmed:payload.confirmed});
    if(method==='models') {
      const providers=[];
      for(const provider of ctx.llm.listProviders()) {
        signal.throwIfAborted();
        try {providers.push({id:provider.id,name:provider.name??provider.id,models:(await ctx.llm.listModels(provider.id)).map(model=>({id:model.id,name:model.name}))});}
        catch {providers.push({id:provider.id,name:provider.name??provider.id,models:[],error:'catalog-unavailable'});}
      }
      return {providers};
    }
    const workspace=requireWorkspace(payload.workspaceId);
    if(method==='snapshot') {
      const config=globalSettings.capture();
      const document=await store.snapshot(payload.workspaceId),status=await queue.status(payload.workspaceId);
      globalSettings.assertCurrent(config);
      return {document,sessionIds:[...requireWorkspace(payload.workspaceId).sessionIds],configRevision:config.revision,status};
    }
    if(method==='status')return queue.status(payload.workspaceId);
    if(method==='cancel')return {cancelled:queue.cancel(payload.workspaceId)};
    if(method==='applyBatch')return queue.applyBatch(payload.workspaceId,payload.batchId,payload.expectedRevision,{confirmed:payload.confirmed});
    if(method==='discardBatch')return queue.discardBatch(payload.workspaceId,payload.batchId);
    if(method==='mutate') {
      if(payload.operation.type==='settings' && payload.operation.patch && Object.keys(payload.operation.patch).some(key=>key!=='enabled'))throw new ClassificationError('global-settings-required');
      queue.cancel(payload.workspaceId);
      const config=globalSettings.capture();
      return {document:await store.mutate(payload.workspaceId,payload.expectedRevision,payload.operation,{configRevision:payload.configRevision}),configRevision:config.revision};
    }
    if(method==='preview') {
      const config=globalSettings.capture();
      const result=await candidates(payload.workspaceId,signal,payload.includeGrouped);
      const usage=await queue.ledger.read();
      globalSettings.assertCurrent(config);
      signal.throwIfAborted();
      const {grants,document}=result, members=new Set(requireWorkspace(payload.workspaceId).sessionIds);
      let {privacySkipped}=result;
      for(const [id,window] of grants) {
        if(!members.has(id) || ctx.workspaceRegistry.archivedSessionIds.includes(id) || busyAgent(ctx,id)) grants.delete(id);
        else if(!window.current()) {grants.delete(id);privacySkipped++;}
      }
      const previewId=randomUUID(), now=Date.now();
      for (const [id,preview] of previews) if (now>=preview.expiresAt) previews.delete(id);
      if (previews.size>=32) previews.delete(previews.keys().next().value);
      previews.set(previewId,{...payload,grants,revision:document.revision,configRevision:config.revision,expiresAt:now+15*60*1000});
      return {previewId,privacySkipped,configRevision:config.revision,sessionIds:[...grants.keys()],count:grants.size,limit:Math.min(50,Math.max(0,document.settings.dailyLimit-usage.calls)),
        notice:'只发送 Desk 当前记忆区间内的可用对话摘录和分组信息。无记忆会话跳过。建议需确认后应用。'};
    }
    if(method==='classify') {
      if(globalSettings.capture({requireConfigured:true}).revision!==payload.configRevision)throw new ClassificationError('global-settings-changed');
      const document=await store.snapshot(payload.workspaceId);
      if(!document.settings.provider || !document.settings.model)throw new ClassificationError('model-required');
      const ids=[...new Set(payload.sessionIds)];
      if(ids.length>payload.maxCalls)throw new ClassificationError('batch-limit');
      for(const id of ids) {
        if(!requireWorkspace(payload.workspaceId).sessionIds.includes(id))throw new ClassificationError('session-not-in-workspace');
        if(document.assignments[id]?.manualLock)throw new ClassificationError('session-locked');
        if(document.assignments[id]?.groupId && !payload.includeGrouped)throw new ClassificationError('include-grouped-required');
      }
      signal.throwIfAborted();
      const preview=previews.get(payload.previewId);
      if (!preview || preview.expiresAt<=Date.now() || preview.workspaceId!==payload.workspaceId ||
          preview.includeGrouped!==payload.includeGrouped || preview.revision!==document.revision ||
          preview.configRevision!==payload.configRevision || ids.some(id=>!preview.grants.has(id))) throw new ClassificationError('preview-expired');
      previews.delete(payload.previewId);
      return queue.startBatch(payload.workspaceId,ids,{grants:preview.grants,maxCalls:payload.maxCalls,includeGrouped:payload.includeGrouped,configRevision:payload.configRevision});
    }
    throw new ClassificationError('unknown-method');
  };
  for(const method of Object.keys(schemas)) {
    // Keep route ownership explicit, including under test or alternate Connection carriers.
    ctx.effect(()=>ctx.connection.fetch.register(makeRoute(method,dispatch)),'smart-groups: '+method+' route');
  }
  if(queue) {
    ctx.on('session/event',(session,event)=>{
      if(queue.closed)return;
      if (event.surfaceOp !== undefined || ['user/message','turn/start'].includes(event.type) ||
          (event.type==='agent/inbox/spliced' && event.data?.inserted?.length)) queue.invalidateSession(session.id);
      if(event.type==='turn/end' && event.data?.reason?.kind==='completed' && session.header.origin!=='subagent') {
        // Observers run inside event append; never append to the Session or await model work here.
        for(const workspace of ctx.workspaceRegistry.list()) if(workspace.sessionIds.includes(session.id))queue.enqueue(workspace.id??workspace.workspaceId,[session.id],{header:session.header});
      }
    });
    ctx.on('agent/status',({agent,status})=>{if(status==='running')queue.invalidateSession(agent.id);});
  }
  ctx.effect(()=>async()=>{previews.clear();await queue?.dispose();await store?.close();await globalSettings?.close();await settingsDomain?.close();await domain?.close();},'smart-groups: queue and domain lifecycle');
}
