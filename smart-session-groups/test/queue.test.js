import test from 'node:test';
import assert from 'node:assert/strict';
import { GroupStore } from '../src/store.js';
import { ClassificationQueue,UsageLedger } from '../src/queue.js';
import { abortable } from '../src/classifier.js';

function table(){const data=new Map();let tail=Promise.resolve();return {data,get:k=>data.get(k),
  put(k,v){const task=tail.then(()=>{data.set(k,structuredClone(v));});tail=task.catch(()=>{});return task;},
  update(k,fn){const task=tail.then(()=>{if(!data.has(k))throw Error('missing-key');const next=fn(data.get(k));data.set(k,structuredClone(next));return next;});tail=task.catch(()=>{});return task;}};}
function deferred(){let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};}
async function fixture(options={}){
  let now=Date.UTC(2026,10,6,12),reads=0,calls=0;
  const documents=table(),metadata=table(),members=['s1','s2'];
  const store=new GroupStore(documents,{workspaceMembers:async id=>id==='w'?members:null,now:()=>now,idFactory:()=>`g${calls}`});
  const d=await store.snapshot('w');await store.mutate('w',d.revision,{type:'settings',patch:{provider:'p',model:'m',enabled:true}});
  let dialogue=[{role:'user',text:'quantum gravity'}];let busy=false;
  const ledger=new UsageLedger(metadata,()=>now);
  const queue=new ClassificationQueue({store,ledger,capturePrivacy:()=>({current:()=>true}),now:()=>now,debounceMs:30,setTimer:()=>({unref(){}}),clearTimer:()=>{},
    loadSource:async()=>{reads++;return {eligible:true,busy,dialogue,endSeq:9,assertCurrent(){if(busy)throw Object.assign(Error('busy'),{code:'source-changed'});}};},
    predict:async(...args)=>{calls++;if(options.predict)return options.predict(...args);return {result:{targetGroupId:null,newGroups:[],confidence:0.2,reason:'uncertain'},usage:{inputTokens:10,outputTokens:3,reported:true}};}});
  return {queue,store,ledger,documents,metadata,members,get calls(){return calls;},get reads(){return reads;},setBusy:v=>busy=v,
    advance:n=>now+=n,changeText:()=>dialogue=[...dialogue,{role:'user',text:'new topic'}]};
}
test('single worker, duplicate queue events and persistent input dedup',async()=>{
  const f=await fixture();
  assert.equal(f.queue.enqueue('w',['s1','s1'],{delayMs:0}),1);
  assert.equal(f.queue.enqueue('w',['s1'],{delayMs:0}),0);
  await f.queue.drain();assert.equal(f.calls,1);
  assert.equal((await f.queue.status('w')).items[0].status,'needs-review');
  f.queue.enqueue('w',['s1'],{delayMs:0});await f.queue.drain();assert.equal(f.calls,1);
  assert.equal((await f.ledger.read()).calls,1);await f.queue.dispose();
});
test('manual lock including ungrouped prevents provider dispatch',async()=>{
  const f=await fixture();const d=await f.store.snapshot('w');await f.store.mutate('w',d.revision,{type:'assign',sessionIds:['s1'],groupId:null});
  f.queue.enqueue('w',['s1'],{delayMs:0});await f.queue.drain();assert.equal(f.calls,0);await f.queue.dispose();
});
test('manual assignment during model request survives late AI result',async()=>{
  const started=deferred(),release=deferred();
  const f=await fixture({predict:async()=>{started.resolve();await release.promise;return {result:{targetGroupId:null,newGroups:[],confidence:0.95,reason:'late'},usage:{inputTokens:1,outputTokens:1,reported:true}};}});
  f.queue.enqueue('w',['s1'],{delayMs:0});const work=f.queue.drain();await started.promise;
  const d=await f.store.snapshot('w');await f.store.mutate('w',d.revision,{type:'assign',sessionIds:['s1'],groupId:null});release.resolve();await work;
  assert.equal((await f.store.snapshot('w')).assignments.s1.manualLock,true);
  assert.equal((await f.queue.status('w')).items[0].reason,'revision-conflict');await f.queue.dispose();
});
test('source changes invalidate active requests even with late adapter output',async()=>{
  const started=deferred(),release=deferred();
  const f=await fixture({predict:async()=>{started.resolve();await release.promise;return {result:{targetGroupId:null,newGroups:[],confidence:0.9,reason:'old'},usage:{inputTokens:0,outputTokens:0,reported:false}};}});
  f.queue.enqueue('w',['s1'],{delayMs:0});const work=f.queue.drain();await started.promise;
  f.changeText();f.queue.invalidateSession('s1');release.resolve();await work;
  assert.deepEqual((await f.store.snapshot('w')).assignments,{});assert.equal((await f.queue.status('w')).items[0].status,'cancelled');await f.queue.dispose();
});
test('content change caught even when no live event notification arrived',async()=>{
  const started=deferred(),release=deferred();
  const f=await fixture({predict:async()=>{started.resolve();await release.promise;return {result:{targetGroupId:null,newGroups:[],confidence:0.9,reason:'old'},usage:{inputTokens:0,outputTokens:0,reported:false}};}});
  f.queue.enqueue('w',['s1'],{delayMs:0});const work=f.queue.drain();await started.promise;f.changeText();release.resolve();await work;
  assert.equal((await f.queue.status('w')).items[0].reason,'source-changed');await f.queue.dispose();
});
test('defer non-idle session and respect cooldown for changed content',async()=>{
  const f=await fixture();f.setBusy(true);f.queue.enqueue('w',['s1'],{delayMs:0});await f.queue.drain();assert.equal(f.calls,0);
  f.setBusy(false);f.advance(30);await f.queue.drain();assert.equal(f.calls,1);
  f.changeText();f.queue.enqueue('w',['s1'],{delayMs:0});await f.queue.drain();assert.equal(f.calls,1);
  assert.equal((await f.queue.status('w')).items[0].reason,'cooldown');
  f.advance(600000);await f.queue.drain();assert.equal(f.calls,2);await f.queue.dispose();
});
test('disabled automatic classification does not call model; confirmed manual batch can',async()=>{
  const f=await fixture();const d=await f.store.snapshot('w');await f.store.mutate('w',d.revision,{type:'settings',patch:{enabled:false}});
  f.queue.enqueue('w',['s1'],{delayMs:0});await f.queue.drain();assert.equal(f.calls,0);
  await f.queue.startBatch('w',['s1']);await f.queue.drain();assert.equal(f.calls,1);
  assert.deepEqual((await f.store.snapshot('w')).assignments,{});await f.queue.dispose();
});
test('reserved usage survives restart; identical failed automatic attempts do not loop',async()=>{
  const f=await fixture({predict:async()=>{throw Error('provider secret detail');}});
  f.queue.enqueue('w',['s1'],{delayMs:0});await f.queue.drain();
  assert.equal((await f.queue.status('w')).items[0].reason,'classification-failed');
  f.queue.enqueue('w',['s1'],{delayMs:0});await f.queue.drain();assert.equal(f.calls,1);
  const restored=new UsageLedger(f.metadata,()=>Date.UTC(2026,10,6,12));assert.equal((await restored.read()).calls,1);
  await f.queue.dispose();
});
test('global durable daily limit blocks second request and resets next UTC day',async()=>{
  const f=await fixture();const d=await f.store.snapshot('w');await f.store.mutate('w',d.revision,{type:'settings',patch:{dailyLimit:1}});
  f.queue.enqueue('w',['s1','s2'],{delayMs:0});await f.queue.drain();await f.queue.drain();assert.equal(f.calls,1);
  assert.equal((await f.queue.status('w')).items.at(-1).reason,'daily-limit');
  f.advance(86400000);f.queue.enqueue('w',['s2'],{delayMs:0});await f.queue.drain();assert.equal(f.calls,2);await f.queue.dispose();
});
test('cancel workspace and dispose abort signal-aware active operation',async()=>{
  const started=deferred();const f=await fixture({predict:async(_d,_s,_e,signal)=>{started.resolve();return abortable(new Promise(()=>{}),signal);}});
  f.queue.enqueue('w',['s1','s2'],{delayMs:0});const work=f.queue.drain();await started.promise;
  assert.equal(f.queue.cancel('w'),2);await work;await f.queue.dispose();
  assert.equal((await f.queue.status('w')).queued,0);assert.throws(()=>f.queue.enqueue('w',['s1']));
});
test('source guard is rechecked after durable quota reservation before sending dialogue',async()=>{
  const f=await fixture();const reserve=f.ledger.reserve.bind(f.ledger);
  f.ledger.reserve=async(...args)=>{const day=await reserve(...args);f.setBusy(true);return day;};
  f.queue.enqueue('w',['s1'],{delayMs:0});await f.queue.drain();assert.equal(f.calls,0);
  assert.equal((await f.queue.status('w')).items[0].reason,'source-changed');await f.queue.dispose();
});
test('quota storage corruption and failed reservations fail closed',async()=>{
  const corrupt=table();await corrupt.put('usage',{calls:0});const ledger=new UsageLedger(corrupt);
  await assert.rejects(ledger.read());await assert.rejects(ledger.reserve('w','s','a'.repeat(64),50,false));
  const broken={get:()=>undefined,put:async()=>{throw Error('disk full');}};
  await assert.rejects(new UsageLedger(broken).reserve('w','s','a'.repeat(64),50,false));
});
