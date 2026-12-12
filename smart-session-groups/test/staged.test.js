import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { GroupStore } from '../src/store.js';
import { ClassificationQueue, UsageLedger } from '../src/queue.js';
import { ClassificationError, abortable } from '../src/classifier.js';

const code = expected => error => error.code === expected;
const deferred = () => { let resolve; const promise = new Promise(r=>resolve=r); return {promise,resolve}; };
function table() {
  const data = new Map(); let updates = 0;
  return {data,get updates(){return updates;},get:key=>data.get(key),put:async(key,value)=>{data.set(key,structuredClone(value));},
    update:async(key,fn)=>{const next=fn(data.get(key));data.set(key,structuredClone(next));updates++;}};
}
const prediction = (document, patch={}) => ({result:{targetGroupId:document.groups[0]?.id ?? 'proposed',
  newGroups:document.groups.length ? [] : [{id:'proposed',parentId:null,name:'Research',description:''}],confidence:0.95,reason:'related',...patch},
  usage:{inputTokens:10,outputTokens:3,reported:true}});
async function fixture(t,options={}) {
  let now = Date.UTC(2026,10,6), calls=0;
  const documents=table(), metadata=table();
  const state={members:['s1','s2','s3'],busy:new Set(),archived:new Set(),text:new Map(),epochs:new Map(),loadHook:null,predictHook:null};
  const store=new GroupStore(documents,{workspaceMembers:()=>state.members,workspaceMembersNow:()=>state.members,now:()=>now});
  await store.mutate('w',0,{type:'settings',patch:{provider:'p',model:'m',enabled:true}});
  const ledger=new UsageLedger(metadata,()=>now);
  const queue=new ClassificationQueue({store,ledger,capturePrivacy:()=>({current:()=>true}),now:()=>now,setTimer:()=>({unref(){}}),clearTimer(){},...options,
    async loadSource(workspaceId,sessionId,signal) {
      if(state.loadHook)await state.loadHook(workspaceId,sessionId,signal);
      signal.throwIfAborted();
      const epoch=state.epochs.get(sessionId)??0;
      return {eligible:state.members.includes(sessionId)&&!state.archived.has(sessionId),busy:state.busy.has(sessionId),
        dialogue:[{role:'user',text:state.text.get(sessionId)??'Private dialogue never returned in batch status'}],endSeq:1,
        assertCurrent(){if(signal.aborted || !state.members.includes(sessionId) || state.busy.has(sessionId) || state.archived.has(sessionId) || epoch!==(state.epochs.get(sessionId)??0))throw new ClassificationError('source-changed');}};
    },
    async predict(...args) {calls++;return state.predictHook ? state.predictHook(...args) : prediction(args[0]);}});
  t.after(()=>queue.dispose());
  return {queue,store,ledger,documents,state,get calls(){return calls;},advance:n=>now+=n,
    async ready(ids=['s1','s2']) {const result=await queue.startBatch('w',ids);for(const _id of ids)await queue.drain();return {...result,batch:(await queue.status('w')).batch};},
    apply(batch){return queue.applyBatch('w',batch.id,batch.baseRevision,{confirmed:true});}};
}

test('manual suggestions are server-held, detached and never persisted before atomic apply',async t=>{
  const f=await fixture(t);const before=await f.store.snapshot('w'),updates=f.documents.updates;
  const {batch}=await f.ready();
  assert.equal(batch.state,'ready');assert.equal(batch.canApply,true);
  assert.equal(f.calls,2);assert.equal((await f.ledger.read()).calls,2);
  assert.deepEqual(await f.store.snapshot('w'),before);assert.equal(f.documents.updates,updates);
  assert.equal(batch.items[0].fromPath,'未分组');assert.equal(batch.items[0].toPath,'Research');
  assert.equal(batch.items[0].toGroupId,batch.items[1].toGroupId);assert.equal(batch.items[1].newGroups.length,0);
  assert.ok(!JSON.stringify(batch).includes('Private dialogue'));
  const destination=batch.items[0].toGroupId;batch.items[0].toGroupId='tampered';
  const result=await f.apply(batch);
  assert.equal(f.documents.updates,updates+1);assert.equal(result.document.groups.length,1);
  assert.equal(result.document.assignments.s1.groupId,destination);assert.equal(result.document.assignments.s2.groupId,destination);
  assert.deepEqual(result.batch.items.map(item=>item.status),['applied','applied']);
  assert.equal((await f.ledger.read()).calls,2);
  await assert.rejects(f.apply(batch),code('batch-already-applied'));
  assert.equal(f.documents.updates,updates+1);
});

test('existing grouped sessions require explicit inclusion and show full old/new paths',async t=>{
  const f=await fixture(t);let d=await f.store.snapshot('w');
  d=await f.store.mutate('w',d.revision,{type:'createGroup',id:'old',name:'Old',parentId:null});
  d=await f.store.mutate('w',d.revision,{type:'createGroup',id:'child',name:'Child',parentId:'old'});
  d=await f.store.mutate('w',d.revision,{type:'assign',sessionIds:['s1'],groupId:'child'});
  await f.store.mutate('w',d.revision,{type:'unlockSessions',sessionIds:['s1']});
  await assert.rejects(f.queue.startBatch('w',['s1']),code('include-grouped-required'));
  await f.queue.startBatch('w',['s1'],{includeGrouped:true});await f.queue.drain();
  const batch=(await f.queue.status('w')).batch;
  assert.equal(batch.items[0].fromPath,'Old / Child');assert.equal(batch.items[0].toPath,'Old');
  assert.equal((await f.store.snapshot('w')).assignments.s1.groupId,'child');
  assert.equal((await f.apply(batch)).document.assignments.s1.groupId,'old');
});

test('mixed successes/errors/low confidence replay only successful subset in order',async t=>{
  const f=await fixture(t);
  f.state.predictHook=async(document,id)=>{if(id==='s2')throw Error('secret');return prediction(document);};
  const {batch}=await f.ready(['s1','s2','s3']);
  assert.deepEqual(batch.items.map(item=>item.status),['ready','error','ready']);
  assert.equal(batch.items[1].reason,'classification-failed');
  assert.equal(batch.items[0].toGroupId,batch.items[2].toGroupId);
  const result=await f.apply(batch);assert.deepEqual(Object.keys(result.document.assignments),['s1','s3']);assert.equal(result.document.groups.length,1);
  const second=await f.queue.startBatch('w',['s2']);
  f.state.predictHook=async document=>prediction(document,{confidence:0.2});await f.queue.drain();
  const low=(await f.queue.status('w')).batch;assert.equal(low.items[0].status,'skipped');assert.equal(low.items[0].confidence,0.2);assert.equal(low.canApply,false);
  await assert.rejects(f.queue.applyBatch('w',second.batchId,low.baseRevision,{confirmed:true}),code('batch-not-ready'));
});

test('cancel stops queued/inflight work but prior ready suggestions remain confirmable',async t=>{
  const f=await fixture(t),entered=deferred();
  await f.queue.startBatch('w',['s1','s2','s3']);await f.queue.drain();
  f.state.predictHook=async(_d,_id,_e,signal)=>{entered.resolve();return abortable(new Promise(()=>{}),signal);};
  const work=f.queue.drain();await entered.promise;
  assert.equal(f.queue.cancel('w'),2);await work;
  const batch=(await f.queue.status('w')).batch;
  assert.equal(batch.state,'cancelled');assert.equal(batch.canApply,true);
  assert.deepEqual(batch.items.map(item=>item.status),['ready','cancelled','cancelled']);
  const result=await f.apply(batch);assert.deepEqual(Object.keys(result.document.assignments),['s1']);assert.equal(f.calls,2);
});

test('cancel during preparing admits no pending work or paid calls',async t=>{
  const f=await fixture(t),entered=deferred(),release=deferred(),original=f.store.snapshot.bind(f.store);
  f.store.snapshot=async(...args)=>{entered.resolve();await release.promise;return original(...args);};
  const start=f.queue.startBatch('w',['s1']);await entered.promise;f.queue.cancel('w');release.resolve();
  await assert.rejects(start,code('cancelled'));assert.equal(f.queue.pending.size,0);assert.equal(f.calls,0);
  assert.equal((await f.queue.status('w')).batch.state,'cancelled');
});

test('concurrent apply requests and concurrent tabs cannot duplicate or replace a draft',async t=>{
  const f=await fixture(t);const {batch}=await f.ready();
  await assert.rejects(f.queue.startBatch('w',['s3']),code('batch-active'));
  const entered=deferred(),release=deferred();f.state.loadHook=async()=>{entered.resolve();await release.promise;};
  const first=f.apply(batch);await entered.promise;
  await assert.rejects(f.apply(batch),code('batch-applying'));
  await assert.rejects(Promise.resolve().then(()=>f.queue.discardBatch('w',batch.id)),code('batch-applying'));
  release.resolve();await first;assert.equal((await f.store.snapshot('w')).revision,batch.baseRevision+1);
});

test('cancel while apply is loading stops the transaction; retained suggestions can retry',async t=>{
  const f=await fixture(t);const {batch}=await f.ready();
  const entered=deferred();f.state.loadHook=async(_w,_s,signal)=>{entered.resolve();await abortable(new Promise(()=>{}),signal);};
  const apply=f.apply(batch);await entered.promise;f.queue.cancel('w');await assert.rejects(apply);
  assert.deepEqual((await f.store.snapshot('w')).assignments,{});
  const status=(await f.queue.status('w')).batch;assert.equal(status.state,'cancelled');assert.equal(status.canApply,true);
  f.state.loadHook=null;await f.apply(status);assert.equal(Object.keys((await f.store.snapshot('w')).assignments).length,2);
});

for(const mutation of [
  {type:'settings',patch:{model:'new-model'}},
  {type:'lockSessions',sessionIds:['s1']},
  {type:'createGroup',id:'external',name:'External',parentId:null},
]) test(`manual ${mutation.type} changes explicitly stale drafts without writes`,async t=>{
  const f=await fixture(t);const {batch}=await f.ready();
  await f.store.mutate('w',batch.baseRevision,mutation);const before=await f.store.snapshot('w');
  const status=(await f.queue.status('w')).batch;assert.equal(status.state,'stale');assert.equal(status.reason,'revision-conflict');assert.equal(status.canApply,false);
  await assert.rejects(f.apply(batch),code('revision-conflict'));assert.deepEqual(await f.store.snapshot('w'),before);
});

test('automatic classifications retain immediate semantics and explicitly stale earlier manual drafts',async t=>{
  const f=await fixture(t);const {batch}=await f.ready(['s1']);
  f.queue.enqueue('w',['s3'],{delayMs:0});await f.queue.drain();
  assert.ok((await f.store.snapshot('w')).assignments.s3);assert.equal((await f.queue.status('w')).batch.state,'stale');
  await assert.rejects(f.apply(batch),code('revision-conflict'));
});

for(const change of ['text','busy','archive','membership','event'])test(`apply revalidates ${change} and rejects the WHOLE batch`,async t=>{
  const f=await fixture(t);const {batch}=await f.ready();
  if(change==='text')f.state.text.set('s2','changed text without an event');
  if(change==='busy')f.state.busy.add('s2');
  if(change==='archive')f.state.archived.add('s2');
  if(change==='membership')f.state.members=['s1','s3'];
  if(change==='event')f.queue.invalidateSession('s2');
  await assert.rejects(f.apply(batch),code('source-changed'));
  assert.deepEqual((await f.store.snapshot('w')).assignments,{});assert.equal((await f.queue.status('w')).batch.state,'stale');
});

for(const change of ['busy','archive','membership','event','cancel','revision'])test(`synchronous update guard closes delayed ${change} race atomically`,async t=>{
  const f=await fixture(t);const {batch}=await f.ready();const original=f.documents.update.bind(f.documents);
  f.documents.update=async(key,fn)=>original(key,current=>{
    if(change==='busy')f.state.busy.add('s2');
    if(change==='archive')f.state.archived.add('s2');
    if(change==='membership')f.state.members=['s1','s3'];
    if(change==='event')f.queue.invalidateSession('s2');
    if(change==='cancel')f.queue.cancel('w');
    if(change==='revision'){current=structuredClone(current);current.revision++;}
    return fn(current);
  });
  await assert.rejects(f.apply(batch));assert.deepEqual((await f.store.snapshot('w')).assignments,{});
});

test('all sources are rechecked after later async loads, not just when read',async t=>{
  const f=await fixture(t);const {batch}=await f.ready();
  f.state.loadHook=async(_w,id)=>{if(id==='s2')f.state.busy.add('s1');};
  await assert.rejects(f.apply(batch),code('source-changed'));assert.deepEqual((await f.store.snapshot('w')).assignments,{});
});

test('revision changes after async source loading prevent model dispatch',async t=>{
  const f=await fixture(t);await f.queue.startBatch('w',['s1']);
  f.state.loadHook=async()=>{const d=await f.store.snapshot('w');await f.store.mutate('w',d.revision,{type:'settings',patch:{model:'changed'}});};
  await f.queue.drain();assert.equal(f.calls,0);assert.equal((await f.ledger.read()).calls,0);assert.equal((await f.queue.status('w')).batch.state,'stale');
});

test('quota-reservation awaits cannot dispatch stale manual model settings',async t=>{
  const f=await fixture(t);await f.queue.startBatch('w',['s1']);const original=f.ledger.reserve.bind(f.ledger);
  f.ledger.reserve=async(...args)=>{const day=await original(...args);const d=await f.store.snapshot('w');await f.store.mutate('w',d.revision,{type:'settings',patch:{model:'changed'}});return day;};
  await f.queue.drain();assert.equal(f.calls,0);assert.equal((await f.ledger.read()).calls,1);assert.equal((await f.queue.status('w')).batch.state,'stale');
});

test('TTL, discard and disposal are bounded ephemeral lifecycle with no refund/replay',async t=>{
  const f=await fixture(t,{draftTtlMs:100});const {batch}=await f.ready();f.advance(100);
  assert.equal((await f.queue.status('w')).batch.state,'expired');assert.equal(f.queue.drafts.get('w').virtual,null);
  await assert.rejects(f.apply(batch),code('batch-expired'));
  const next=await f.ready(['s3']);f.queue.discardBatch('w',next.batch.id);
  await assert.rejects(f.apply(next.batch),code('batch-discarded'));assert.equal((await f.ledger.read()).calls,3);
  await f.queue.dispose();assert.equal(f.queue.drafts.size,0);assert.deepEqual((await f.store.snapshot('w')).assignments,{});
});

test('global retention is capped and never evicts active drafts',async t=>{
  const f=await fixture(t);for(let n=0;n<32;n++){
    const w=`w${n}`;await f.store.mutate(w,0,{type:'settings',patch:{provider:'p',model:'m'}});await f.queue.startBatch(w,['s1']);
  }
  await assert.rejects(f.queue.startBatch('w',['s1']),code('batch-capacity'));
  const first=f.queue.drafts.get('w0');f.queue.discardBatch('w0',first.id);await f.queue.startBatch('w',['s1']);
  assert.equal(f.queue.drafts.size,32);assert.throws(()=>f.queue.getDraft('w0',first.id),code('batch-not-found-or-expired'));
});

test('cancellation/expiry after synchronous commit point cannot mislabel an accepted durable transaction',async t=>{
  const f=await fixture(t,{draftTtlMs:100});const {batch}=await f.ready();
  const entered=deferred(),release=deferred();const original=f.documents.update.bind(f.documents);
  f.documents.update=async(key,fn)=>original(key,current=>{const next=fn(current);entered.resolve();return next;}).then(async value=>{await release.promise;return value;});
  const apply=f.apply(batch);await entered.promise;f.queue.cancel('w');f.advance(100);f.queue.expireDrafts();
  release.resolve();const result=await apply;
  assert.equal(result.batch.state,'applied');assert.deepEqual(result.batch.items.map(item=>item.status),['applied','applied']);
  assert.equal(Object.keys(result.document.assignments).length,2);
});

test('batch identifiers, confirmation, bounds and expected revisions fail closed',async t=>{
  const f=await fixture(t);
  for(const ids of [[],Array(51).fill('s1'),['constructor'],['toString'],[' s1'],['s\n1']])await assert.rejects(f.queue.startBatch('w',ids));
  await assert.rejects(f.queue.startBatch('w',['s1','s2'],{maxCalls:1}),code('batch-limit'));
  await assert.rejects(f.queue.startBatch('w',['s1'],{includeGrouped:1}),code('invalid-input'));
  const {batch}=await f.ready(['s1']);
  await assert.rejects(f.queue.applyBatch('w',batch.id,batch.baseRevision),code('confirmation-required'));
  await assert.rejects(f.queue.applyBatch('w','__proto__',batch.baseRevision,{confirmed:true}),code('invalid-input'));
  await assert.rejects(f.queue.applyBatch('w',randomUUID(),batch.baseRevision,{confirmed:true}),code('batch-not-found-or-expired'));
  await assert.rejects(f.queue.applyBatch('w',batch.id,-1,{confirmed:true}),code('invalid-input'));
  await assert.rejects(f.queue.applyBatch('w',batch.id,batch.baseRevision+1,{confirmed:true}),code('revision-conflict'));
  assert.deepEqual((await f.store.snapshot('w')).assignments,{});
});

function consent() {
  const epochs=new Map([['s1','a'],['s2','b']]);
  return { epochs, capturePrivacy(id) {
    const epoch=epochs.get(id);
    return epoch ? {current:()=>epoch===epochs.get(id)} : null;
  } };
}

for (const phase of ['off','queued','busy','quota','during-call','before-commit']) test(`automatic grouping rejects a changed window: ${phase}`,async t=>{
  const privacy=consent(),f=await fixture(t,privacy),revoke=()=>privacy.epochs.set('s1','new');
  if (phase==='off') privacy.epochs.delete('s1');
  assert.equal(f.queue.enqueue('w',['s1'],{delayMs:0}),phase==='off'?0:1);
  if (phase==='queued') revoke();
  if (phase==='busy') {
    f.state.busy.add('s1');await f.queue.drain();f.state.busy.clear();f.advance(30000);revoke();
  }
  if (phase==='quota') {
    const reserve=f.ledger.reserve.bind(f.ledger);
    f.ledger.reserve=async(...args)=>{const day=await reserve(...args);revoke();return day;};
  }
  if (phase==='during-call') f.state.predictHook=d=>{revoke();return prediction(d);};
  if (phase==='before-commit') {
    const update=f.documents.update.bind(f.documents);
    f.documents.update=(key,fn)=>update(key,d=>{revoke();return fn(d);});
  }
  await f.queue.drain();
  assert.equal(f.calls,['during-call','before-commit'].includes(phase)?1:0);
  assert.equal((await f.ledger.read()).calls,['quota','during-call','before-commit'].includes(phase)?1:0);
  assert.deepEqual((await f.store.snapshot('w')).assignments,{});
});

for (const phase of ['queued','before-send','before-next-item','during-call','partial','status','before-apply','before-commit']) test(`manual batches cannot reuse a revoked authorization: ${phase}`,async t=>{
  const privacy=consent(),f=await fixture(t,privacy),revoke=()=>privacy.epochs.set('s1','new');
  await f.queue.startBatch('w',['s1','s2']);
  let sends=0;
  f.state.predictHook=(document,id,_excerpt,_signal,options)=>{
    if (phase==='before-send') revoke();
    options.beforeDispatch();sends++;
    if (phase==='during-call') revoke();
    return prediction(document);
  };
  if (phase==='queued') revoke();
  await f.queue.drain();
  if (phase==='before-next-item') revoke();
  if (phase==='partial') f.queue.cancel('w');
  await f.queue.drain();
  const batch=(await f.queue.status('w')).batch;
  if (phase==='before-commit') {
    const update=f.documents.update.bind(f.documents);
    f.documents.update=(key,fn)=>update(key,d=>{revoke();return fn(d);});
  } else revoke();
  if (phase!=='status') await assert.rejects(f.apply(batch),code('privacy-changed'));
  const stale=(await f.queue.status('w')).batch;
  assert.equal(stale.canApply,false);assert.equal(stale.state,'stale');assert.equal(stale.reason,'privacy-changed');
  assert.ok(!JSON.stringify(stale).includes('Research'));assert.deepEqual((await f.store.snapshot('w')).assignments,{});
  assert.equal(sends,['queued','before-send'].includes(phase)?0:['before-next-item','during-call','partial'].includes(phase)?1:2);
});

for(const reason of ['expired','discarded','stale']) test(`terminal ${reason} drafts erase model suggestions even before later privacy changes`,async t=>{
  const f=await fixture(t),{batch}=await f.ready();
  if (reason==='expired') f.advance(15*60*1000);
  if (reason==='discarded') f.queue.discardBatch('w',batch.id);
  if (reason==='stale') f.queue.invalidateSession('s1');
  const status=(await f.queue.status('w')).batch;
  assert.equal(status.state,reason);assert.ok(!JSON.stringify(status).includes('Research'));
  assert.ok(status.items.every(item=>item.toGroupId===item.fromGroupId && !('confidence' in item) && !('newGroups' in item)));
});
