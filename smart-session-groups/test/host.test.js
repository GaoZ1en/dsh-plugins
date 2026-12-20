import test from 'node:test';
import assert from 'node:assert/strict';
import { apply as applyStorage } from '@deepseek-ai/dsh-storage-domain';
import { HostConnectionService } from '@deepseek-ai/dsh-client-connection';
import { apply,domainSpec,makeRoute,loadSource } from '../src/index.js';
import { GroupStore } from '../src/store.js';
import { createWorkspace } from '../src/domain.js';

function backend(){
  const medium={tables:{workspaces:{},metadata:{},configuration:{}},global:null};
  let fail=false,closed=0;
  return {medium,get closed(){return closed;},setFail(value){fail=value;},kv:{async open(){return {
    loadAll:async()=>structuredClone(medium),
    putRecord:async(table,key,value)=>{if(fail)throw Error('disk-full');medium.tables[table][key]=structuredClone(value);},
    deleteRecord:async(table,key)=>{delete medium.tables[table][key];},
    deleteRecords:async(table,keys)=>{for(const key of keys)delete medium.tables[table][key];},
    setGlobal:async(value)=>{medium.global=structuredClone(value);},close:async()=>{closed++;},
  };}}};
}
async function fixture(storeBackend=backend()){
  const disposers=[],events=new Map(),routes=new Map(),sessions=new Map();
  const workspace={id:'w',sessionIds:['s1','s2']};
  const user={id:'m1',role:'user',source:{kind:'user'},content:[{type:'text',text:'Product design review'}]};
  const raw=[
    {seq:0,type:'agent/inbox/spliced',data:{target:'next-turn',start:0,inserted:[user]}},
    {seq:1,type:'turn/start',data:{turn:1}},
    {seq:2,type:'agent/inbox/spliced',data:{target:'next-turn',start:0,removedCount:1,inserted:[]}},
    {seq:3,type:'user/message',surfaceOp:'append',data:user},
    {seq:4,type:'turn/end',data:{turn:1,reason:{kind:'completed'}}},
  ];
  const source={session:{id:'s1',createdAt:1},capturedThroughSeq:4,inheritedEventCount:0,events:[raw[3]]};
  const ctx={
    storage:{backend:{get:()=>storeBackend},mount:()=>()=>{}},
    inject(_names,fn){fn(ctx);return Promise.resolve();},provide(name,value){ctx[name]=value;},
    effect(fn){const dispose=fn();if(typeof dispose==='function')disposers.push(dispose);return dispose;},
    emit(){},logger:{warn(){},error(){}},
    connection:{fetch:{register(route){routes.set(route.path,route);disposers.push(()=>routes.delete(route.path));return ()=>routes.delete(route.path);}}},
    workspaceRegistry:{get:id=>id==='w'?workspace:undefined,list:()=>[workspace],archivedSessionIds:[]},
    sessionQuery:{readSurface:async id=>structuredClone({...source,session:{...source.session,id}}),
      readSession:async id=>structuredClone({session:{...source.session,id},inheritedEventCount:0,events:raw}),listSessions:async()=>[{header:{id:'s1',createdAt:1}},{header:{id:'s2',origin:'subagent'}}]},
    agents:{get:id=>sessions.get(id)},
    llm:{listProviders:()=>[{id:'test',name:'Test'}],listModels:async()=>[{id:'m',name:'Model'}],prepareCall(){throw Error('No real provider calls allowed in test');}},
    on(event,handler){events.set(event,handler);disposers.push(()=>events.delete(event));},
  };
  await applyStorage(ctx,{backend:'test',routes:{}});
  async function close(){for(const disposer of disposers.reverse())await disposer();}
  return {ctx,routes,events,storeBackend,source,raw,sessions,workspace,close};
}
function request(operation,payload,overrides={}){
  return new Request('http://localhost/api/koishi.smartGroups.'+operation,{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({type:'client-request',rpcId:'request-1',method:'koishi.smartGroups.'+operation,payload,...overrides})});
}
async function call(f,operation,payload){const response=await f.routes.get('/api/koishi.smartGroups.'+operation).fetch(request(operation,payload));assert.equal(response.status,200);return (await response.json()).result;}

test('real storage-domain table preserves manual lock across close/reopen and rejected durability',async()=>{
  const f=await fixture();const domain=await f.ctx.storageDomain.open(domainSpec);
  const store=new GroupStore(domain.table('workspaces'),{workspaceMembers:async()=>['s1']});
  const d=await store.snapshot('w');const locked=await store.mutate('w',d.revision,{type:'assign',sessionIds:['s1'],groupId:null});
  f.storeBackend.setFail(true);
  await assert.rejects(store.mutate('w',locked.revision,{type:'unlockSessions',sessionIds:['s1']}));
  assert.equal((await store.snapshot('w')).assignments.s1.manualLock,true);
  f.storeBackend.setFail(false);await store.close();await domain.close();
  const restored=await f.ctx.storageDomain.open(domainSpec);
  assert.equal(restored.table('workspaces').get('w').assignments.s1.manualLock,true);
  await restored.close();await f.close();
});
test('real domain refuses corrupted manual state rather than skipping records',async()=>{
  const f=await fixture();f.storeBackend.medium.tables.workspaces.w={workspaceId:'w',assignments:{s1:{manualLock:true}}};
  await assert.rejects(f.ctx.storageDomain.open(domainSpec),error=>error.code==='invalid-record');
  assert.ok(f.storeBackend.medium.tables.workspaces.w.assignments.s1.manualLock);await f.close();
});
test('plugin routes mutate through real domain, require revisions and dispose cleanly',async()=>{
  const f=await fixture();await apply(f.ctx);
  assert.equal(f.routes.size,11);
  const first=await call(f,'snapshot',{workspaceId:'w'});assert.equal(first.ok,true);
  assert.equal(first.value.document.settings.enabled,false);
  const next=await call(f,'mutate',{workspaceId:'w',expectedRevision:0,operation:{type:'assign',sessionIds:['s1'],groupId:null}});
  assert.equal(next.value.document.assignments.s1.manualLock,true);
  const stale=await call(f,'mutate',{workspaceId:'w',expectedRevision:0,operation:{type:'unlockSessions',sessionIds:['s1']}});
  assert.equal(stale.error.code,'revision-conflict');
  const models=await call(f,'models',{});assert.equal(models.value.providers[0].models[0].id,'m');
  const preview=await call(f,'preview',{workspaceId:'w'});assert.equal(preview.value.count,0);
  await f.close();assert.equal(f.routes.size,0);assert.equal(f.events.size,0);
});
test('storage failure exposes error route without throwing away native client activation',async()=>{
  const f=await fixture();f.storeBackend.medium.tables.workspaces.w={broken:true};
  await apply(f.ctx);assert.equal(f.routes.size,11);
  assert.equal((await call(f,'snapshot',{workspaceId:'w'})).error.code,'storage-unavailable');await f.close();
});
test('route parser bounds body, method, schema and envelope; no raw errors leak',async()=>{
  let calls=0;const route=makeRoute('snapshot',async()=>{calls++;throw Error('API_KEY=private');});
  assert.equal((await route.fetch(request('snapshot',{workspaceId:'w'},{method:'wrong'}))).status,400);
  assert.equal((await route.fetch(request('snapshot',{workspaceId:'w'},{unexpected:true}))).status,400);
  assert.equal((await route.fetch(new Request('http://localhost',{method:'GET'}))).status,405);
  assert.equal((await route.fetch(new Request('http://localhost',{method:'POST',body:'x'.repeat(70000),headers:{'content-type':'application/json'}}))).status,413);
  const invalid=await route.fetch(request('snapshot',{workspaceId:'w',unlock:true}));assert.equal((await invalid.json()).result.error.code,'invalid-input');
  assert.equal(calls,0);const response=await route.fetch(request('snapshot',{workspaceId:'w'}));
  assert.equal(response.headers.get('cache-control'),'no-store');assert.ok(!(await response.text()).includes('private'));assert.equal(calls,1);
});
test('manual RPC is staged, requires explicit grouped inclusion, and rejects client results',async()=>{
  const f=await fixture();await apply(f.ctx);
  let document=(await call(f,'snapshot',{workspaceId:'w'})).value.document;
  async function mutate(operation){document=(await call(f,'mutate',{workspaceId:'w',expectedRevision:document.revision,operation})).value.document;}
  const global=(await call(f,'globalSettings',{})).value;
  assert.equal((await call(f,'updateGlobalSettings',{expectedRevision:global.revision,settings:{...global.settings,provider:'test',model:'m'},confirmed:true})).ok,true);
  await mutate({type:'createGroup',id:'g',name:'Research',parentId:null});
  await mutate({type:'assign',sessionIds:['s1'],groupId:'g'});
  await mutate({type:'unlockSessions',sessionIds:['s1']});
  assert.deepEqual((await call(f,'preview',{workspaceId:'w'})).value.sessionIds,[]);
  const preview=(await call(f,'preview',{workspaceId:'w',includeGrouped:true})).value;
  assert.deepEqual(preview.sessionIds,['s1']);
  const payload={workspaceId:'w',sessionIds:['s1'],confirmed:true,maxCalls:1,configRevision:preview.configRevision,previewId:preview.previewId};
  assert.equal((await call(f,'classify',payload)).error.code,'include-grouped-required');
  const classified=await call(f,'classify',{...payload,includeGrouped:true});assert.equal(classified.ok,true);
  assert.equal(classified.value.queued,1);assert.match(classified.value.batchId,/^[a-f0-9-]{36}$/);
  await call(f,'cancel',{workspaceId:'w'});
  const snapshot=(await call(f,'snapshot',{workspaceId:'w'})).value;
  assert.deepEqual(snapshot.document,document);assert.equal(snapshot.status.batch.id,classified.value.batchId);
  const applyPayload={workspaceId:'w',batchId:classified.value.batchId,expectedRevision:document.revision,confirmed:true};
  assert.equal((await call(f,'applyBatch',{...applyPayload,results:[]})).error.code,'invalid-input');
  assert.equal((await call(f,'applyBatch',{...applyPayload,confirmed:false})).error.code,'invalid-input');
  assert.equal((await call(f,'applyBatch',{...applyPayload,batchId:'constructor'})).error.code,'invalid-input');
  assert.equal((await call(f,'applyBatch',applyPayload)).error.code,'batch-not-ready');
  assert.equal((await call(f,'discardBatch',{workspaceId:'w',batchId:classified.value.batchId})).value.discarded,true);
  for(const sessionId of ['toString','__proto__',' s1','s1\n'])assert.equal((await call(f,'classify',{...payload,sessionIds:[sessionId]})).error.code,'invalid-input');
  assert.equal((await call(f,'classify',{...payload,sessionIds:[]})).error.code,'invalid-input');
  await f.close();
});

test('preview defaults to ungrouped and prioritizes them before bounded grouped surface reads',async()=>{
  const f=await fixture();await apply(f.ctx);
  f.workspace.sessionIds=[...Array.from({length:220},(_,n)=>`grouped-${n}`),'ungrouped'];
  f.ctx.sessionQuery.listSessions=async()=>f.workspace.sessionIds.map(id=>({header:{id,createdAt:1}}));
  let reads=0;f.ctx.sessionQuery.readSurface=async id=>{reads++;return structuredClone({...f.source,session:{id,createdAt:1}});};
  let d=(await call(f,'snapshot',{workspaceId:'w'})).value.document;
  for(const operation of [{type:'createGroup',id:'g',name:'Grouped',parentId:null},
    {type:'assign',sessionIds:f.workspace.sessionIds.slice(0,-1),groupId:'g'},
    {type:'unlockSessions',sessionIds:f.workspace.sessionIds.slice(0,-1),confirmed:true}]) {
    d=(await call(f,'mutate',{workspaceId:'w',expectedRevision:d.revision,operation})).value.document;
  }
  assert.deepEqual((await call(f,'preview',{workspaceId:'w'})).value.sessionIds,['ungrouped']);assert.equal(reads,1);
  reads=0;const included=(await call(f,'preview',{workspaceId:'w',includeGrouped:true})).value;
  assert.equal(included.sessionIds[0],'ungrouped');assert.equal(included.count,50);assert.equal(reads,50);
  await f.close();
});

test('preview rechecks revision and source guards after asynchronous loads',async()=>{
  const f=await fixture();await apply(f.ctx);
  f.ctx.sessionQuery.readSurface=async()=>{f.ctx.workspaceRegistry.archivedSessionIds=['s1'];return structuredClone(f.source);};
  assert.deepEqual((await call(f,'preview',{workspaceId:'w'})).value.sessionIds,[]);
  f.ctx.workspaceRegistry.archivedSessionIds=[];
  f.ctx.sessionQuery.readSurface=async()=>{await call(f,'mutate',{workspaceId:'w',expectedRevision:0,operation:{type:'lockSessions',sessionIds:['s1']}});return structuredClone(f.source);};
  assert.equal((await call(f,'preview',{workspaceId:'w'})).error.code,'revision-conflict');await f.close();
});

test('global Settings routes work without workspaces and persist through real-domain reopen',async()=>{
  const medium=backend(),f=await fixture(medium);f.ctx.workspaceRegistry.get=()=>undefined;f.ctx.workspaceRegistry.list=()=>[];await apply(f.ctx);
  const initial=(await call(f,'globalSettings',{})).value;assert.equal(initial.revision,0);assert.equal(initial.settings.model,'');
  assert.equal((await call(f,'globalSettings',{workspaceId:'w'})).error.code,'invalid-input');
  const payload={expectedRevision:initial.revision,settings:{...initial.settings,provider:'test',model:'m',dailyLimit:19},confirmed:true};
  assert.equal((await call(f,'updateGlobalSettings',{...payload,confirmed:false})).error.code,'invalid-input');
  const saved=(await call(f,'updateGlobalSettings',payload)).value;assert.equal(saved.revision,1);
  assert.equal((await call(f,'updateGlobalSettings',payload)).error.code,'revision-conflict');
  assert.deepEqual(medium.medium.tables.workspaces,{});await f.close();
  const restored=await fixture(medium);await apply(restored.ctx);
  assert.deepEqual((await call(restored,'globalSettings',{})).value,saved);
  const snapshot=(await call(restored,'snapshot',{workspaceId:'w'})).value;assert.equal(snapshot.document.settings.dailyLimit,19);assert.equal(snapshot.configRevision,1);
  assert.equal((await call(restored,'mutate',{workspaceId:'w',expectedRevision:0,operation:{type:'settings',patch:{model:'local'}}})).error.code,'global-settings-required');
  assert.equal((await call(restored,'mutate',{workspaceId:'w',expectedRevision:0,configRevision:1,autoScope:'completed-turn-v1',operation:{type:'settings',patch:{enabled:true}}})).value.document.settings.enabled,true);
  await restored.close();
});

test('real host migration never picks among conflicting workspaces or changes manual state on open',async()=>{
  const f=await fixture();const a=createWorkspace('w'),b=createWorkspace('other');
  Object.assign(a.settings,{provider:'test',model:'old',enabled:true,dailyLimit:7});Object.assign(b.settings,{provider:'test',model:'different',dailyLimit:9});
  a.assignments.s1={groupId:null,manualLock:true,order:0,source:'manual',reason:''};
  f.storeBackend.medium.tables.workspaces={w:a,other:b};let modelCalls=0;f.ctx.llm.prepareCall=()=>{modelCalls++;throw Error('forbidden');};
  await apply(f.ctx);const migration=(await call(f,'globalSettings',{})).value;
  assert.equal(migration.migration.state,'choice-required');assert.equal(migration.migration.choices.length,2);assert.equal(modelCalls,0);
  assert.deepEqual(f.storeBackend.medium.tables.workspaces,{w:a,other:b});
  assert.equal((await call(f,'classify',{workspaceId:'w',sessionIds:['s2'],maxCalls:1,confirmed:true,configRevision:0,previewId:crypto.randomUUID()})).error.code,'global-settings-choice-required');
  const selected=migration.migration.choices.find(choice=>choice.workspaceId==='other').settings;
  assert.equal((await call(f,'updateGlobalSettings',{expectedRevision:0,settings:selected,confirmed:true})).value.migration.state,'ready');
  const snapshot=(await call(f,'snapshot',{workspaceId:'w'})).value;
  assert.equal(snapshot.document.settings.model,'different');assert.equal(snapshot.document.settings.enabled,false);assert.equal(snapshot.document.assignments.s1.manualLock,true);
  assert.deepEqual(f.storeBackend.medium.tables.workspaces,{w:a,other:b});assert.equal(modelCalls,0);await f.close();
});

test('preview and auto-enable consent cannot silently switch to a newer global model',async()=>{
  const f=await fixture();await apply(f.ctx);let global=(await call(f,'globalSettings',{})).value;
  global=(await call(f,'updateGlobalSettings',{expectedRevision:global.revision,settings:{...global.settings,provider:'test',model:'model-A'},confirmed:true})).value;
  const preview=(await call(f,'preview',{workspaceId:'w'})).value;assert.equal(preview.configRevision,global.revision);
  const snapshot=(await call(f,'snapshot',{workspaceId:'w'})).value;
  global=(await call(f,'updateGlobalSettings',{expectedRevision:global.revision,settings:{...global.settings,model:'model-B'},confirmed:true})).value;
  const classify={workspaceId:'w',sessionIds:['s1'],maxCalls:1,confirmed:true,previewId:preview.previewId};
  assert.equal((await call(f,'classify',classify)).error.code,'invalid-input');
  assert.equal((await call(f,'classify',{...classify,configRevision:preview.configRevision})).error.code,'global-settings-changed');
  const enable={workspaceId:'w',expectedRevision:snapshot.document.revision,autoScope:'completed-turn-v1',operation:{type:'settings',patch:{enabled:true}}};
  assert.equal((await call(f,'mutate',enable)).error.code,'invalid-input');
  assert.equal((await call(f,'mutate',{...enable,configRevision:snapshot.configRevision})).error.code,'global-settings-changed');
  f.ctx.sessionQuery.readSurface=async()=>{global=(await call(f,'updateGlobalSettings',{expectedRevision:global.revision,settings:{...global.settings,model:'model-C'},confirmed:true})).value;return structuredClone(f.source);};
  assert.equal((await call(f,'preview',{workspaceId:'w'})).error.code,'settings-changed');
  assert.equal(f.storeBackend.medium.tables.metadata.usage,undefined);await f.close();
});

test('failed real-domain global settings persistence preserves the previously published config',async()=>{
  const f=await fixture();await apply(f.ctx);const before=(await call(f,'globalSettings',{})).value;
  f.storeBackend.setFail(true);
  assert.equal((await call(f,'updateGlobalSettings',{expectedRevision:before.revision,settings:{...before.settings,provider:'test',model:'m'},confirmed:true})).ok,false);
  assert.deepEqual((await call(f,'globalSettings',{})).value,before);assert.equal(f.storeBackend.medium.tables.configuration.settings.revision,before.revision);
  f.storeBackend.setFail(false);await f.close();
});

test('actual SDK exact-route dispatcher denies non-owner peers before calling plugin',async()=>{
  let calls=0;const route=makeRoute('snapshot',async()=>{calls++;return {};});
  const service={fetchRoutes:new Map([[route.path,{...route,methods:new Set(route.methods)}]]),interceptors:new Map()};
  const handler=HostConnectionService.prototype.createSharedFetchHandler.call(service,'/api');
  assert.equal((await handler.fetch(request('snapshot',{workspaceId:'w'}),{principal:{kind:'remote'}})).status,403);assert.equal(calls,0);
  assert.equal((await handler.fetch(request('snapshot',{workspaceId:'w'}),{principal:{kind:'owner'}})).status,200);assert.equal(calls,1);
});
test('actual SDK admission rejects unauthenticated and untrusted requests',()=>{
  const service={isTrustedRequest:()=>true,disposed:false,authentication:{authenticate:()=>({rejection:401})}};
  assert.deepEqual(HostConnectionService.prototype.admit.call(service,request('snapshot',{workspaceId:'w'})),{rejection:401});
  service.isTrustedRequest=()=>false;
  assert.deepEqual(HostConnectionService.prototype.admit.call(service,request('snapshot',{workspaceId:'w'})),{rejection:403});
});
test('source checks canonical workspace membership, subagents, archive and live inbox',async()=>{
  const f=await fixture(),signal=new AbortController().signal;
  await assert.rejects(loadSource(f.ctx,'w','outsider',signal),error=>error.code==='session-not-in-workspace');
  f.ctx.workspaceRegistry.archivedSessionIds.push('s1');assert.equal((await loadSource(f.ctx,'w','s1',signal)).reason,'archived');f.ctx.workspaceRegistry.archivedSessionIds=[];
  f.source.session.origin='subagent';assert.equal((await loadSource(f.ctx,'w','s1',signal)).reason,'subagent');delete f.source.session.origin;
  f.sessions.set('s1',{status:'idle',inbox:{nextTurn:[{}],nextStep:[]}});assert.equal((await loadSource(f.ctx,'w','s1',signal)).busy,true);
  f.sessions.clear();const source=await loadSource(f.ctx,'w','s1',signal);assert.equal(source.dialogue[0].text,'Product design review');
  f.workspace.sessionIds=[];assert.throws(source.assertCurrent,error=>error.code==='source-changed');await f.close();
});

async function groupingFixture(t,enabled=true,legacy=false) {
  const f=await fixture();
  t.after(()=>f.close());
  const w=createWorkspace('w');Object.assign(w.settings,{provider:'p',model:'m',enabled});
  if (enabled && !legacy) w.settings.autoScope='completed-turn-v1';
  f.storeBackend.medium.tables.workspaces.w=w;
  const headers=[{id:'s1',cwd:'/tmp',createdAt:1}];
  f.source.session=headers[0];
  f.ctx.sessionQuery.listSessions=async()=>headers.map(header=>({header}));
  let reads=0,prepares=0;
  const requests=[];
  const readSurface=f.ctx.sessionQuery.readSurface;
  f.ctx.sessionQuery.readSurface=async id=>{reads++;return readSurface(id);};
  f.ctx.llm.prepareCall=async config=>{
    prepares++;
    return {config,async *stream(request){
      requests.push(JSON.parse(request.messages[0].content[0].text));
      const value={targetGroupId:'proposal',newGroups:[{id:'proposal',parentId:null,name:'Research',description:''}],confidence:.99,reason:'Evidence'};
      yield {type:'text-delta',text:JSON.stringify(value)};
      yield {type:'finish',reason:{kind:'stop'}};
    }};
  };
  await apply(f.ctx);
  const rpc=(method,payload={})=>call(f,method,{workspaceId:'w',...payload});
  const classify=preview=>rpc('classify',{confirmed:true,maxCalls:1,configRevision:preview.configRevision,previewId:preview.previewId,sessionIds:['s1']});
  const automatic=()=>f.events.get('session/event')({id:'s1',header:headers[0]},f.raw.at(-1));
  return {...f,rpc,automatic,classify,requests,get prepares(){return prepares;},get reads(){return reads;}};
}

test('old enabled flag and stale UI cannot send until the owner opts into completed turns',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.now()});
  const f=await groupingFixture(t,true,true);
  const {document,configRevision}=(await f.rpc('snapshot')).value;
  assert.equal(document.settings.enabled,false);
  assert.equal(f.storeBackend.medium.tables.workspaces.w.settings.enabled,true);
  const request={expectedRevision:0,configRevision,operation:{type:'settings',patch:{enabled:true}}};
  assert.equal((await f.rpc('mutate',request)).error.code,'invalid-input');
  f.automatic();t.mock.timers.tick(30001);await new Promise(resolve=>setImmediate(resolve));
  assert.equal(f.reads,0);assert.equal(f.prepares,0);
  assert.equal((await f.rpc('mutate',{...request,autoScope:'completed-turn-v1'})).value.document.settings.enabled,true);
  assert.equal(f.storeBackend.medium.tables.workspaces.w.settings.autoScope,'completed-turn-v1');
  assert.equal(f.reads,0);
  f.automatic();t.mock.timers.tick(30001);await new Promise(resolve=>setImmediate(resolve));
  assert.equal(f.prepares,1);
});

for(const enabled of [false,true]) test(`automatic classification uses only its workspace switch: ${enabled}`,async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.now()});
  const f=await groupingFixture(t,enabled);
  assert.equal((await f.rpc('status')).value.queued,0);assert.equal(f.reads,0);
  f.automatic();t.mock.timers.tick(30001);await new Promise(resolve=>setImmediate(resolve));
  const status=(await f.rpc('status')).value;
  assert.equal(status.usage.calls,Number(enabled));assert.equal(f.prepares,Number(enabled));
  if(enabled)assert.deepEqual(f.requests[0].conversation,[{role:'user',text:'Product design review'}]);
  else assert.equal(f.reads,0);
});

test('manual lock excludes a session even when automatic grouping is enabled',async t=>{
  const f=await groupingFixture(t);
  const manual=await f.rpc('mutate',{expectedRevision:0,operation:{type:'assign',sessionIds:['s1'],groupId:null}});
  assert.equal(manual.value.document.assignments.s1.manualLock,true);
  assert.equal((await f.rpc('preview')).value.count,0);
  const {queued,usage}= (await f.rpc('status')).value;
  assert.equal(queued,0);assert.equal(usage.calls,0);assert.equal(f.reads,0);assert.equal(f.prepares,0);
});

test('cold preview is invalidated by new input and mismatched session headers',async t=>{
  const f=await groupingFixture(t);
  const preview=(await f.rpc('preview')).value;
  assert.deepEqual(preview.sessionIds,['s1']);assert.ok(!JSON.stringify(preview).includes('/tmp'));
  f.events.get('session/event')({id:'s1',header:f.source.session},f.raw[0]);
  assert.equal((await f.classify(preview)).error.code,'preview-expired');
  const read=f.ctx.sessionQuery.readSurface;
  f.ctx.sessionQuery.readSurface=async id=>{const data=await read(id);data.session.createdAt++;return data;};
  assert.deepEqual((await f.rpc('preview')).value.sessionIds,[]);
  assert.equal(f.prepares,0);
});

test('manual AI works with automatic grouping off; one-use preview excludes hidden inputs and mixed replies',async t=>{
  const f=await groupingFixture(t,false);
  f.source.events=[];
  assert.deepEqual((await f.rpc('preview')).value.sessionIds,[]);
  const add=(type,data,surfaceOp)=>{
    const event={seq:f.raw.length,type,data,surfaceOp};f.raw.push(event);
    if(surfaceOp)f.source.events.push(event);
    f.source.capturedThroughSeq=event.seq;
  };
  const text=text=>[{type:'text',text}], user={id:'new',role:'user',source:{kind:'user'},content:text('NEW')};
  add('agent/inbox/spliced',{target:'next-turn',start:0,inserted:[user]});
  add('turn/start',{turn:2});
  add('agent/inbox/spliced',{target:'next-turn',start:0,removedCount:1,inserted:[]});
  add('user/message',user,'append');
  add('assistant/message',{message:{role:'assistant',content:text('VISIBLE')}},'append');
  add('user/message',{...user,id:'unproven',content:text('FORGED')},'append');
  add('assistant/message',{message:{role:'assistant',content:text('PRIVATE ECHO')}},'append');
  add('turn/end',{turn:2,reason:{kind:'completed'}});
  const preview=(await f.rpc('preview')).value;assert.equal(preview.count,1);
  const res=await f.classify(preview);assert.equal(res.ok,true);
  assert.equal((await f.classify(preview)).error.code,'preview-expired');
  // Let the queued zero-delay timer run; all storage and provider operations are in-memory.
  await new Promise(resolve=>setTimeout(resolve,5));
  const status=(await f.rpc('status')).value;
  assert.equal(status.batch.canApply,true);
  assert.deepEqual(f.requests[0].conversation,[{role:'user',text:'NEW'},{role:'assistant',text:'VISIBLE'}]);
  assert.equal(f.prepares,1);assert.ok(!JSON.stringify(status).includes('/tmp'));
  f.ctx.workspaceRegistry.archivedSessionIds.push('s1');
  const applied=await f.rpc('applyBatch',{batchId:status.batch.id,confirmed:true,expectedRevision:status.batch.baseRevision});
  assert.equal(applied.error.code,'source-changed');
  const stale=(await f.rpc('snapshot')).value;
  assert.equal(stale.status.batch.state,'stale');assert.equal(stale.status.batch.canApply,false);
  assert.ok(!JSON.stringify(stale.status.batch).includes('Research'));
  assert.deepEqual(stale.document.assignments,{});
});

test('automatic trigger rejects a subagent and cancels on a new insertion',async t=>{
  const f=await groupingFixture(t);f.source.session.origin='subagent';f.automatic();
  assert.equal((await f.rpc('status')).value.queued,0);
  delete f.source.session.origin;f.automatic();
  assert.equal((await f.rpc('status')).value.queued,1);
  f.events.get('session/event')({id:'s1',header:f.source.session},f.raw[0]);
  assert.equal((await f.rpc('status')).value.queued,0);
  assert.equal(f.prepares,0);
});

test('subagents do not consume the 200 candidate read budget',async t=>{
  const f=await fixture();t.after(()=>f.close());
  f.workspace.sessionIds=Array.from({length:430},(_,i)=>`candidate-${i}`);
  f.ctx.sessionQuery.listSessions=async()=>f.workspace.sessionIds.map((id,i)=>({header:{id,createdAt:1,delegationDepth:i<220?1:0}}));
  let reads=0;
  const read=f.ctx.sessionQuery.readSurface;
  f.ctx.sessionQuery.readSurface=async id=>{reads++;return read(id);};
  await apply(f.ctx);
  const first=(await call(f,'preview',{workspaceId:'w'})).value;
  assert.equal(first.sessionIds[0],'candidate-220');assert.equal(first.count,50);assert.equal(reads,50);
  reads=0;f.source.events=[];
  const next=(await call(f,'preview',{workspaceId:'w'})).value;
  assert.equal(next.count,0);assert.equal(reads,200);
});
