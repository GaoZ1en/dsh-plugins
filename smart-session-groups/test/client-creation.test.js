import test from 'node:test';
import assert from 'node:assert/strict';
import {attachSmartGroupCreation} from '../src/client-addon.js';
import {createWorkspace,mutateWorkspace} from '../src/domain.js';
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return{promise,resolve};};
function fixture(){
  const members=['old-blank'],calls=[],created=[],opened=[];
  let doc=createWorkspace('w');
  const mutate=operation=>doc=mutateWorkspace(doc,operation,{expectedRevision:doc.revision,sessionIds:members,now:1});
  mutate({type:'createGroup',id:'old',name:'Old',parentId:null});mutate({type:'createGroup',id:'target',name:'Target',parentId:null});
  mutate({type:'assign',sessionIds:['old-blank'],groupId:'old'});
  const api=async(method,payload,signal)=>{signal?.throwIfAborted();calls.push([method,payload]);if(method==='snapshot')return{document:structuredClone(doc)};if(method==='mutate'){doc=mutateWorkspace(doc,payload.operation,{expectedRevision:payload.expectedRevision,sessionIds:members,now:2});return{document:doc};}throw Error(method);};
  const ctx={sessions:{async create(request){created.push(request);members.push('fresh');return'fresh';}},uiWorkspace:{openSession(id){opened.push(id);}}};
  return{api,ctx,members,calls,created,opened,mutate,get document(){return doc;}};
}
test('group plus uses native fresh creation, exact returned ID and manual lock, preserving prior blank',async()=>{
  const f=fixture(),release=attachSmartGroupCreation(f.ctx,f.api);
  assert.deepEqual(await f.api.createInGroup('w','target'),{sessionId:'fresh'});
  assert.deepEqual(f.created,[{workspaceId:'w'}]);assert.deepEqual(f.opened,['fresh']);
  assert.equal(f.document.assignments.fresh.groupId,'target');assert.equal(f.document.assignments.fresh.manualLock,true);
  assert.equal(f.document.assignments['old-blank'].groupId,'old');assert.equal(f.document.assignments['old-blank'].manualLock,true);
  assert.deepEqual(f.calls.map(([method])=>method),['snapshot','snapshot','mutate']);
  release();assert.equal(f.api.createInGroup,undefined);
});
test('missing target is rejected before creating a session',async()=>{
  const f=fixture(),release=attachSmartGroupCreation(f.ctx,f.api);
  await assert.rejects(f.api.createInGroup('w','gone'),{code:'group-not-found'});assert.equal(f.created.length,0);release();
});
test('duplicate group-plus clicks share one workspace creation guard',async()=>{
  const f=fixture(),gate=deferred(),release=attachSmartGroupCreation(f.ctx,f.api);
  const create=f.ctx.sessions.create;f.ctx.sessions.create=async request=>{await gate.promise;return create(request);};
  const first=f.api.createInGroup('w','target');
  await assert.rejects(f.api.createInGroup('w','old'),{code:'session-create-pending'});gate.resolve();await first;
  assert.equal(f.created.length,1);release();
});
test('a target removed during creation leaves the new session reachable, never deletes or retries it',async()=>{
  const f=fixture(),release=attachSmartGroupCreation(f.ctx,f.api),create=f.ctx.sessions.create;
  f.ctx.sessions.create=async request=>{const id=await create(request);f.mutate({type:'dissolveGroup',groupId:'target',confirmed:true});return id;};
  await assert.rejects(f.api.createInGroup('w','target'),{code:'created-session-not-grouped',createdSessionId:'fresh'});
  assert.deepEqual(f.opened,['fresh']);assert.equal(f.created.length,1);assert.equal(f.document.assignments.fresh,undefined);release();
});
test('assignment revision conflict is surfaced once with created ID and no overwrite retry',async()=>{
  const f=fixture(),seen=[],api=async(method,payload,signal)=>{seen.push(method);if(method==='mutate')throw Object.assign(Error('conflict'),{code:'revision-conflict'});return f.api(method,payload,signal);};
  const release=attachSmartGroupCreation(f.ctx,api);
  await assert.rejects(api.createInGroup('w','target'),{code:'created-session-not-grouped',createdSessionId:'fresh'});
  assert.equal(seen.filter(value=>value==='mutate').length,1);assert.deepEqual(f.opened,['fresh']);release();
});
test('unloading during native creation prevents late assignment/navigation and keeps native creation intact',async()=>{
  const f=fixture(),gate=deferred(),entered=deferred(),create=f.ctx.sessions.create;
  f.ctx.sessions.create=async request=>{entered.resolve();await gate.promise;return create(request);};
  const release=attachSmartGroupCreation(f.ctx,f.api),running=f.api.createInGroup('w','target');await entered.promise;release();gate.resolve();
  await assert.rejects(running,{name:'AbortError'});assert.equal(f.created.length,1);assert.equal(f.opened.length,0);assert.equal(f.document.assignments.fresh,undefined);
});
