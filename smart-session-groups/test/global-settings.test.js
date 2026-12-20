import test from 'node:test';
import assert from 'node:assert/strict';
import { GlobalSettings, defaultSharedSettings } from '../src/global-settings.js';
import { GroupStore } from '../src/store.js';
import { ClassificationQueue, UsageLedger } from '../src/queue.js';
import { createWorkspace, applyClassification } from '../src/domain.js';
const code = value => error => error.code === value;
const deferred = () => {let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
function table(entries=[]) {
  const data=new Map(structuredClone(entries));
  return {data,beforeUpdate:null,beforePersist:null,writes:0,get:key=>data.get(key),entries:()=>data.entries(),
    async put(key,value){if(this.beforePersist)await this.beforePersist(value);data.set(key,structuredClone(value));this.writes++;},
    async update(key,fn){if(this.beforeUpdate)await this.beforeUpdate();const next=fn(data.get(key));if(this.beforePersist)await this.beforePersist(next);data.set(key,structuredClone(next));this.writes++;}};
}
function legacy(workspaceId,patch={}) {const d=createWorkspace(workspaceId);d.settings={...d.settings,provider:'old-provider',model:'old-model',...patch};return d;}
async function fixture(t,{documents=[],configuration=[],configure=true}={}) {
  const workspaceTable=table(documents.map(d=>[d.workspaceId,d])),configTable=table(configuration),metadata=table();
  const global=new GlobalSettings(configTable,{legacyDocuments:()=>workspaceTable.entries(),titleFor:id=>`Title ${id}`});await global.initialize();
  if(configure && !global.snapshot().settings.model && global.snapshot().migration.state==='ready')await global.update(0,{...defaultSharedSettings(),provider:'p',model:'m'},{confirmed:true});
  const store=new GroupStore(workspaceTable,{workspaceMembers:()=>['s1','s2','s3'],workspaceMembersNow:()=>['s1','s2','s3'],globalSettings:global});
  const ledger=new UsageLedger(metadata);let calls=0;
  const hooks={load:null,prepare:null,response:null};
  const queue=new ClassificationQueue({store,ledger,captureSource:()=>({current:()=>true}),globalSettings:global,setTimer:()=>({unref(){}}),clearTimer(){},
    async loadSource(w,id,signal){if(hooks.load)await hooks.load(w,id,signal);return {eligible:true,busy:false,dialogue:[{role:'user',text:'Research topic'}],endSeq:1,assertCurrent(){signal.throwIfAborted();}};},
    async predict(document,id,excerpt,signal,options){if(hooks.prepare)await hooks.prepare(document,id,signal);options.beforeDispatch();calls++;if(hooks.response)await hooks.response(signal);
      return {result:{targetGroupId:document.groups[0]?.id??'new',newGroups:document.groups.length?[]:[{id:'new',parentId:null,name:'Research',description:''}],confidence:.99,reason:'Related'},usage:{reported:true,inputTokens:1,outputTokens:1}};}});
  t.after(async()=>{await queue.dispose();await store.close();await global.close();});
  return {global,store,queue,ledger,workspaceTable,configTable,hooks,get calls(){return calls;},
    update(patch={model:'changed'}){const v=global.snapshot();return global.update(v.revision,{...v.settings,...patch},{confirmed:true});},
    start(workspaceId,ids,options={}){return queue.startBatch(workspaceId,ids,{configRevision:global.snapshot().revision,...options});},
    async ready(){await queue.startBatch('w',['s1','s2'],{configRevision:global.snapshot().revision});await queue.drain();await queue.drain();return (await queue.status('w')).batch;},
    apply(batch){return queue.applyBatch('w',batch.id,batch.baseRevision,{confirmed:true});}};
}

test('global settings initialize with no workspace and dispatch no model calls',async t=>{
  const f=await fixture(t,{configure:false});assert.deepEqual(f.global.snapshot(),{revision:0,settings:defaultSharedSettings(),migration:{state:'ready',choices:[]}});
  assert.equal(f.workspaceTable.writes,0);assert.equal(f.calls,0);assert.equal(f.queue.pending.size,0);
  await f.update({provider:'selected',model:'chosen'});
  assert.equal((await f.store.snapshot('new-workspace')).settings.model,'chosen');
});

test('one unique configured legacy candidate migrates shared parameters without rewriting manual state',async t=>{
  const first=legacy('a',{dailyLimit:37,enabled:true}),second=legacy('b',{dailyLimit:37,enabled:false});
  first.assignments.s1={groupId:null,manualLock:true,order:0,source:'manual',reason:''};
  const f=await fixture(t,{documents:[first,second]});
  assert.equal(f.global.snapshot().settings.dailyLimit,37);assert.equal(f.global.snapshot().settings.model,'old-model');
  assert.equal(f.global.snapshot().migration.state,'ready');assert.deepEqual([...f.workspaceTable.data.values()],[first,second]);
  assert.equal(f.workspaceTable.writes,0);assert.equal(f.calls,0);
  assert.equal((await f.store.snapshot('a')).settings.enabled,false);assert.equal((await f.store.snapshot('b')).settings.enabled,false);
});

test('differing legacy parameters require explicit choice and block manual/automatic dispatch',async t=>{
  const docs=[legacy('a',{dailyLimit:12,enabled:true}),legacy('b',{dailyLimit:23})];
  const f=await fixture(t,{documents:docs}),view=f.global.snapshot();
  assert.equal(view.migration.state,'choice-required');assert.equal(view.migration.choices.length,2);assert.equal(view.settings.provider,'');
  assert.equal(view.migration.choices[0].title,'Title a');
  await assert.rejects(f.start('a',['s1']),code('global-settings-choice-required'));
  assert.equal(f.queue.enqueue('a',['s1'],{delayMs:0}),0);await f.queue.drain();assert.equal(f.calls,0);
  assert.deepEqual([...f.workspaceTable.data.values()],docs);
  await f.global.update(view.revision,view.migration.choices[1].settings,{confirmed:true});
  assert.equal(f.global.snapshot().settings.dailyLimit,23);assert.equal(f.global.snapshot().migration.state,'ready');
  assert.deepEqual([...f.workspaceTable.data.values()],docs);
  assert.equal((await f.store.snapshot('a')).settings.dailyLimit,23);
});

test('manual organization remains available while migration choice is outstanding',async t=>{
  const f=await fixture(t,{documents:[legacy('w',{enabled:true}),legacy('other',{model:'other'})]});
  const doc=await f.store.snapshot('w');
  const locked=await f.store.mutate('w',doc.revision,{type:'lockSessions',sessionIds:['s1']});assert.equal(locked.assignments.s1.manualLock,true);
  await assert.rejects(f.store.mutate('w',locked.revision,{type:'settings',patch:{enabled:true}},{configRevision:f.global.snapshot().revision}),code('global-settings-choice-required'));
  assert.equal((await f.store.mutate('w',locked.revision,{type:'settings',patch:{enabled:false}})).settings.enabled,false);
});

test('all workspaces use shared settings but only enabled remains locally writable',async t=>{
  const f=await fixture(t);await f.store.snapshot('w');await f.store.snapshot('other');
  await f.update({provider:'shared-provider',model:'shared-model',dailyLimit:17});
  const one=await f.store.mutate('w',0,{type:'settings',patch:{enabled:true}},{configRevision:f.global.snapshot().revision}),two=await f.store.snapshot('other');
  assert.equal(one.settings.model,two.settings.model);assert.equal(one.settings.dailyLimit,17);
  assert.equal(one.settings.enabled,true);assert.equal(two.settings.enabled,false);
  for(const patch of [{provider:'x'},{dailyLimit:10},{confidenceThreshold:.5},{enabled:false,model:'x'}])await assert.rejects(f.store.mutate('w',one.revision,{type:'settings',patch}),code('global-settings-required'));
});

test('shared group cap also constrains manual grouping before a model is configured',async t=>{
  const f=await fixture(t,{configure:false,documents:[legacy('w',{provider:'',model:'',maxGroups:1000})]});await f.update({maxGroups:1});
  const first=await f.store.mutate('w',0,{type:'createGroup',id:'a',name:'A',parentId:null});
  await assert.rejects(f.store.mutate('w',first.revision,{type:'createGroup',id:'b',name:'B',parentId:null}));
  assert.equal((await f.store.snapshot('w')).groups.length,1);
});

test('manual generation and automatic enabling bind consent to the captured global revision',async t=>{
  const f=await fixture(t);const consent=f.global.snapshot().revision;await f.store.snapshot('w');await f.update();
  await assert.rejects(f.start('w',['s1'],{configRevision:consent}),code('global-settings-changed'));
  await assert.rejects(f.start('w',['s1'],{configRevision:undefined}),code('invalid-input'));
  await assert.rejects(f.store.mutate('w',0,{type:'settings',patch:{enabled:true}},{configRevision:consent}),code('global-settings-changed'));
  await assert.rejects(f.store.mutate('w',0,{type:'settings',patch:{enabled:true}}),code('invalid-input'));
  assert.equal((await f.store.snapshot('w')).settings.enabled,false);assert.equal(f.calls,0);
});

test('unchanged migrated settings preserve legacy undo while later shared-setting edits prevent stale undo',async t=>{
  const base=legacy('w');const classified=applyClassification(base,{sessionId:'s1',targetGroupId:null,newGroups:[],confidence:.95,reason:'Related',fingerprint:'f',endSeq:1},
    {expectedRevision:0,sessionIds:['s1'],now:1});
  const f=await fixture(t,{documents:[classified]});
  assert.deepEqual((await f.store.mutate('w',classified.revision,{type:'undo',confirmed:true})).assignments,{});
  const batch=await f.ready();const applied=await f.apply(batch);await f.update({dailyLimit:31});
  await assert.rejects(f.store.mutate('w',applied.document.revision,{type:'undo',confirmed:true}),code('undo-unavailable'));
});

test('global updates require confirmation, exact fields, and CAS across concurrent tabs',async t=>{
  const f=await fixture(t),view=f.global.snapshot();
  await assert.rejects(f.global.update(view.revision,view.settings),code('confirmation-required'));
  await assert.rejects(f.global.update(view.revision,{...view.settings,enabled:true},{confirmed:true}),code('invalid-input'));
  await assert.rejects(f.global.update(view.revision,{...view.settings,model:''},{confirmed:true}),code('invalid-input'));
  const settled=await Promise.allSettled([f.update({model:'a'}),f.update({model:'b'})]);
  assert.equal(settled.filter(result=>result.status==='fulfilled').length,1);
  assert.equal(settled.find(result=>result.status==='rejected').reason.code,'revision-conflict');
});

test('global revision persists across restart without resurrecting pending batches or usage calls',async t=>{
  const f=await fixture(t);const batch=await f.ready();await f.update({model:'saved',dailyLimit:29});
  const configuration=[...f.configTable.data];await f.queue.dispose();
  const restored=await fixture(t,{configuration,documents:[...f.workspaceTable.data.values()]});
  assert.equal(restored.global.snapshot().settings.model,'saved');assert.equal(restored.global.snapshot().settings.dailyLimit,29);
  assert.equal(restored.global.snapshot().revision,f.global.snapshot().revision);assert.equal((await restored.queue.status('w')).batch,null);assert.equal(restored.calls,0);
  await assert.rejects(restored.apply(batch),code('batch-not-found-or-expired'));
});

test('ready drafts and pending automatic jobs invalidate on global changes without workspace revision change',async t=>{
  const f=await fixture(t);const batch=await f.ready();const revision=(await f.store.snapshot('w')).revision;
  f.queue.enqueue('other',['s3'],{delayMs:0});await f.update();
  assert.equal((await f.store.snapshot('w')).revision,revision);assert.equal(f.queue.pending.size,0);
  const status=await f.queue.status('w');assert.equal(status.batch.state,'stale');assert.equal(status.batch.reason,'settings-changed');
  await assert.rejects(f.apply(batch),code('settings-changed'));assert.deepEqual((await f.store.snapshot('w')).assignments,{});
});

for(const manual of [false,true])for(const phase of ['source','quota','prepare'])test(`global changes during ${manual?'manual':'automatic'} ${phase} prevent dispatch`,async t=>{
  const f=await fixture(t);await f.store.mutate('w',0,{type:'settings',patch:{enabled:true}},{configRevision:f.global.snapshot().revision});
  if(phase==='source')f.hooks.load=async()=>{await f.update();};
  if(phase==='prepare')f.hooks.prepare=async()=>{await f.update();};
  if(phase==='quota'){const reserve=f.ledger.reserve.bind(f.ledger);f.ledger.reserve=async(...args)=>{const day=await reserve(...args);await f.update();return day;};}
  if(manual)await f.start('w',['s1']);else f.queue.enqueue('w',['s1'],{delayMs:0});
  await f.queue.drain();assert.equal(f.calls,0);assert.deepEqual((await f.store.snapshot('w')).assignments,{});
  assert.equal((await f.ledger.read()).calls,phase==='source'?0:1);
});

test('global settings change aborts an inflight adapter and rejects late output without refunding quota',async t=>{
  const f=await fixture(t),entered=deferred(),release=deferred();let signal;
  f.hooks.response=async current=>{signal=current;entered.resolve();await release.promise;};
  await f.start('w',['s1']);const work=f.queue.drain();await entered.promise;
  await f.update();assert.equal(signal.aborted,true);release.resolve();await work;
  assert.equal(f.calls,1);assert.equal((await f.ledger.read()).calls,1);assert.deepEqual((await f.store.snapshot('w')).assignments,{});
  assert.equal((await f.queue.status('w')).batch.reason,'settings-changed');
});

test('global epoch also invalidates a manual batch during its first async snapshot',async t=>{
  const f=await fixture(t),entered=deferred(),release=deferred(),snapshot=f.store.snapshot.bind(f.store);
  f.store.snapshot=async(...args)=>{entered.resolve();await release.promise;return snapshot(...args);};
  const start=f.start('w',['s1']);await entered.promise;await f.update();release.resolve();
  await assert.rejects(start,code('settings-changed'));assert.equal(f.queue.pending.size,0);assert.equal(f.calls,0);
});

test('configured daily quota is shared across all workspaces',async t=>{
  const f=await fixture(t);await f.update({dailyLimit:1});
  await f.start('w',['s1']);await f.queue.drain();
  await f.start('other',['s2']);await f.queue.drain();
  assert.equal(f.calls,1);assert.equal((await f.queue.status('other')).batch.items[0].reason,'daily-limit');
  assert.equal((await f.ledger.read()).calls,1);
});

test('global change during apply source preparation rejects the entire batch',async t=>{
  const f=await fixture(t);const batch=await f.ready();f.hooks.load=async()=>{await f.update();};
  await assert.rejects(f.apply(batch),code('settings-changed'));assert.deepEqual((await f.store.snapshot('w')).assignments,{});
});

test('configuration epoch is checked synchronously inside the workspace updater',async t=>{
  const f=await fixture(t);const batch=await f.ready();
  // Simulate a configuration invalidation after all async reads but before the updater.
  f.workspaceTable.beforeUpdate=async()=>{f.global.state.epoch++;};
  await assert.rejects(f.apply(batch),code('settings-changed'));assert.deepEqual((await f.store.snapshot('w')).assignments,{});
});

test('settings durability failure keeps old shared model but still invalidates old drafts',async t=>{
  const f=await fixture(t);const batch=await f.ready(),before=f.global.snapshot();
  f.configTable.beforePersist=async()=>{throw Error('disk full');};await assert.rejects(f.update(),/disk full/);
  assert.deepEqual(f.global.snapshot(),before);assert.equal((await f.queue.status('w')).batch.reason,'settings-changed');
  await assert.rejects(f.apply(batch),code('settings-changed'));assert.equal((await f.ledger.read()).calls,2);
});

test('no classifications can start while shared settings persistence is pending',async t=>{
  const f=await fixture(t),entered=deferred(),release=deferred();
  f.configTable.beforePersist=async()=>{entered.resolve();await release.promise;};
  const update=f.update();await entered.promise;
  await assert.rejects(f.start('w',['s1']),code('settings-changed'));
  assert.equal(f.queue.enqueue('w',['s1'],{delayMs:0}),0);assert.equal(f.calls,0);
  release.resolve();await update;
});

test('configuration update waits for accepted workspace durability and never races capacity validation',async t=>{
  const f=await fixture(t);let doc=await f.store.snapshot('w');
  doc=await f.store.mutate('w',doc.revision,{type:'createGroup',id:'existing',name:'Existing',parentId:null});
  const entered=deferred(),release=deferred();f.workspaceTable.beforePersist=async()=>{entered.resolve();await release.promise;};
  const write=f.store.mutate('w',doc.revision,{type:'createGroup',id:'second',name:'Second',parentId:null});await entered.promise;
  let settled=false;const update=f.update({maxGroups:1}).then(()=>{settled=true;},error=>{settled=true;throw error;});
  await Promise.resolve();assert.equal(settled,false);release.resolve();await write;
  await assert.rejects(update,code('global-group-limit'));assert.equal((await f.store.snapshot('w')).groups.length,2);
});

test('corrupt global settings never silently reset or migrate over durable data',async()=>{
  for(const raw of [null,{}, {schemaVersion:1,revision:0,settings:{},migration:{state:'ready',choices:[]}}]){
    const configuration=table([['settings',raw]]),global=new GlobalSettings(configuration);
    await assert.rejects(global.initialize());assert.deepEqual(configuration.get('settings'),raw);assert.equal(configuration.writes,0);
  }
});
