import test from 'node:test';
import assert from 'node:assert/strict';
import { createSmartGroupsApi, createSmartWorkspaceController, smartGroupTree, smartGroupOptions, smartDropOperation, smartBatchRequest, smartVisibleSessions, loadSmartViewState, saveSmartViewState } from '../src/client-runtime.js';

const doc = () => ({ revision: 7, groups: [
  { id: 'a', parentId: null, name: 'Physics', order: 0, manualLock: true, source: 'manual' },
  { id: 'b', parentId: 'a', name: 'Gravity', order: 0, manualLock: false, source: 'ai' },
  { id: 'c', parentId: 'b', name: 'CPS', order: 0, manualLock: false, source: 'ai' }
], assignments: { s: { groupId: 'c', order: 0 }, p: { groupId: 'a', order: 1 }, loose: { groupId: null, manualLock: true } }, processed: {} });
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const timers = () => { const pending = new Set(); return {
  pending, setTimeout(fn, ms) { assert.equal(ms, 3000); pending.add(fn); return fn; }, clearTimeout(fn) { pending.delete(fn); },
  tick() { const jobs = [...pending]; pending.clear(); jobs.forEach(fn => fn()); }
}; };

test('authenticated API uses exact channel, method, payload, signal and RPC failure code', async () => {
  const calls = [], signal = new AbortController().signal;
  const api = createSmartGroupsApi({ rpc: { async call(...args) { calls.push(args); return { ok: true, value: { revision: 4 } }; } } });
  assert.deepEqual(await api('snapshot', { workspaceId: 'w' }, signal), { revision: 4 });
  await assert.rejects(api('classify', { workspaceId: 'w', confirmed: true }, signal), /preview-expired/);
  assert.deepEqual(calls, [['/api', 'koishi.smartGroups.snapshot', { workspaceId: 'w' }, signal]]);
  const bad = createSmartGroupsApi({ rpc: { async call() { return { ok: false, error: { code: 'revision-conflict', message: 'Changed elsewhere' } }; } } });
  await assert.rejects(bad('mutate', {}), { message: 'Changed elsewhere', code: 'revision-conflict' });
});

test('three-level trees retain visible official nodes once, unassigned locks, counts and pinned-first ordering', () => {
  const nodes = [{ id: 's', running: true }, { id: 'loose' }, { id: 'p' }, { id: 'new' }, { id: 'pin', pinned: true }];
  const tree = smartGroupTree(doc(), nodes);
  assert.equal(tree.count, 5); assert.equal(tree.running, 1);
  assert.equal(tree.children[0].children[0].children[0].sessions[0], nodes[0]);
  assert.equal(tree.children[0].count, 2);
  assert.deepEqual(tree.sessions.map(node => node.id), ['pin', 'loose', 'new']);
  assert.deepEqual(smartGroupOptions(doc()).map(option => option.label), ['Physics', 'Physics / Gravity', 'Physics / Gravity / CPS']);
  assert.equal(doc().assignments.loose.manualLock, true);
  const ordered = doc(); ordered.assignments = { s: { groupId: 'a', order: 1 }, p: { groupId: 'a', order: 0 } };
  assert.deepEqual(smartGroupTree(ordered, nodes, 'updated').children[0].sessions.map(node => node.id), ['s', 'p']);
  assert.deepEqual(smartGroupTree(ordered, nodes, 'manual').children[0].sessions.map(node => node.id), ['p', 's']);
  ordered.assignments.pin = { groupId: 'a', order: 99 }; ordered.assignments.blank = { groupId: 'a', order: 100 };
  const withBlank = [...nodes, { id: 'blank', blank: true }];
  assert.deepEqual(smartGroupTree(ordered, withBlank, 'manual').children[0].sessions.map(node => node.id), ['blank', 'pin', 'p', 's']);
  const cyclic = doc(); cyclic.groups[0].parentId = 'c';
  assert.throws(() => smartGroupTree(cyclic, nodes), /unreachable/);
});

test('drag payloads reject cross-workspace and malformed data; moves lock via domain assign and support order', () => {
  const raw = JSON.stringify({ workspaceId: 'w', kind: 'sessions', sessionIds: ['s', 's', 'p'] });
  assert.equal(smartDropOperation(raw, 'other', 'a'), null);
  assert.equal(smartDropOperation('not json', 'w', 'a'), null);
  assert.equal(smartDropOperation(raw, 'w', 'a', 's'), null);
  assert.deepEqual(smartDropOperation(raw, 'w', null, 'next'), { type: 'assign', sessionIds: ['s', 'p'], groupId: null, beforeSessionId: 'next' });
  assert.deepEqual(smartDropOperation(JSON.stringify({ workspaceId: 'w', kind: 'group', groupId: 'c' }), 'w', 'a', null, 'b'), { type: 'moveGroup', groupId: 'c', parentId: 'a', beforeGroupId: 'b' });
});

test('compact pagination defaults to five, explicitly expands and reveals distant rows without expanding intervening history', () => {
  const nodes = Array.from({ length: 10000 }, (_, index) => ({ id: `s${index}` }));
  assert.equal(smartVisibleSessions(nodes).rows.length, 5);
  assert.equal(smartVisibleSessions(nodes, 15).rows.length, 15);
  assert.equal(smartVisibleSessions(nodes, 15).canCollapse, true);
  const compact = smartVisibleSessions(nodes, 5, ['s53', 's9999']);
  assert.deepEqual(compact.rows.map(node => node.id), ['s0','s1','s2','s3','s4','s53','s9999']);
  assert.equal(compact.hiddenCount, 9993); assert.equal(compact.canCollapse, false);
  assert.equal(compact.requested, 5);
  assert.equal(smartVisibleSessions(nodes, NaN).rows.length, 5);
});

test('batch confirmation never silently truncates selection or broadens grouped scope', () => {
  const preview = { sessionIds: ['a', 'b', 'c'], count: 3, limit: 2 };
  assert.deepEqual(smartBatchRequest(preview, ['a', 'a', 'c'], 2), { sessionIds: ['a', 'c'], confirmed: true, maxCalls: 2, includeGrouped: false });
  assert.equal(smartBatchRequest(preview, ['a'], 1, true).includeGrouped, true);
  assert.equal(smartBatchRequest({...preview,configRevision:8},['a'],1).configRevision,8);
  const previewId=crypto.randomUUID();
  assert.equal(smartBatchRequest({...preview,previewId},['a'],1).previewId,previewId);
  for (const limit of [0, 3, 51, 1.5, NaN]) assert.throws(() => smartBatchRequest(preview, ['a'], limit));
  assert.throws(() => smartBatchRequest(preview, [], 1), /至少/);
  assert.throws(() => smartBatchRequest(preview, ['other','a'], 2), /范围/);
  assert.throws(() => smartBatchRequest(preview, ['a','b','c'], 2), /超过/);
});

test('view preferences persist per workspace, are bounded and survive disabled or corrupt local storage', () => {
  const data = new Map(), storage = {getItem:key=>data.get(key),setItem:(key,value)=>data.set(key,value)};
  assert.deepEqual(loadSmartViewState('w',storage),{folded:{},pages:{}});
  saveSmartViewState('w',{folded:{a:false,__ungrouped__:true},pages:{a:15}},storage);
  saveSmartViewState('other',{folded:{b:true},pages:{}},storage);
  assert.deepEqual(loadSmartViewState('w',storage),{folded:{a:false,__ungrouped__:true},pages:{a:15}});
  assert.deepEqual(loadSmartViewState('other',storage).folded,{b:true});
  data.set('koishi.smartGroups.view.v1','{"w":{"folded":{"__proto__":true,"a":"yes","ok":false},"pages":{"bad":-2,"ok":5}}}');
  assert.deepEqual(loadSmartViewState('w',storage),{folded:{ok:false},pages:{ok:5}});
  data.set('koishi.smartGroups.view.v1','invalid');
  assert.deepEqual(loadSmartViewState('w',storage),{folded:{},pages:{}});
  for(let i=0;i<70;i++)saveSmartViewState('w'+i,{folded:{a:true},pages:{}},storage);
  assert.equal(Object.keys(JSON.parse(data.get('koishi.smartGroups.view.v1'))).length,64);
  const denied={getItem(){throw Error('denied');},setItem(){throw Error('denied');}};
  assert.doesNotThrow(()=>saveSmartViewState('w',{folded:{a:true}},denied));
  assert.deepEqual(loadSmartViewState('w',denied),{folded:{},pages:{}});
});

test('poller has one in-flight snapshot, polls at 3s, preserves rows on failure, aborts on disposal', async () => {
  const clock = timers(), requests = [];
  const api = (operation, payload, signal) => { const pending = deferred(); requests.push({ operation, payload, signal, ...pending }); return pending.promise; };
  const controller = createSmartWorkspaceController(api, 'w', clock);
  controller.start(); controller.start(); void controller.refresh();
  assert.equal(requests.length, 1); assert.equal(clock.pending.size, 0);
  requests[0].resolve({ document: doc() }); await flush();
  assert.equal(clock.pending.size, 1);
  clock.tick(); void controller.refresh(); assert.equal(requests.length, 2);
  requests[1].reject(new Error('offline')); await flush();
  assert.equal(controller.getSnapshot().error, 'offline');
  assert.equal(controller.getSnapshot().snapshot.document.revision, 7);
  clock.tick(); controller.stop();
  assert.equal(requests[2].signal.aborted, true); assert.equal(clock.pending.size, 0);
  requests[2].resolve({ document: { revision: 99 } }); await flush();
  assert.equal(controller.getSnapshot().snapshot.document.revision, 7);
  assert.equal(clock.pending.size, 0);
});

test('late pre-mutation poll cannot regress a successfully committed revision', async () => {
  const clock = timers(), oldPoll = deferred(), newPoll = deferred(); let polls = 0;
  const controller = createSmartWorkspaceController(async method => {
    if (method === 'mutate') return { document: { ...doc(), revision: 8 } };
    if (++polls === 1) return { document: doc() };
    return polls === 2 ? oldPoll.promise : newPoll.promise;
  }, 'w', clock);
  controller.start(); await flush(); clock.tick();
  const write = controller.execute('mutate', { operation: { type: 'lockSessions', sessionIds: ['s'] } });
  await flush(); assert.equal(controller.getSnapshot().snapshot.document.revision, 8);
  await assert.rejects(controller.execute('mutate', { operation: {} }), /already in progress/);
  oldPoll.resolve({ document: doc() }); await flush();
  assert.equal(controller.getSnapshot().snapshot.document.revision, 8);
  newPoll.resolve({ document: { ...doc(), revision: 8 } }); await write;
  assert.equal(controller.getSnapshot().busy, false); controller.stop();
});

test('explicit batch application attaches revision and never retries a stale proposal',async()=>{
  const calls=[],clock=timers();
  const api=async(method,payload)=>{calls.push([method,payload]);if(method==='snapshot')return{document:doc(),status:{batch:{id:'b',state:'stale'}}};throw Object.assign(Error('batch-stale'),{code:'batch-stale'});};
  const controller=createSmartWorkspaceController(api,'w',clock);controller.start();await flush();
  await assert.rejects(controller.execute('applyBatch',{batchId:'b',confirmed:true}),/batch-stale/);
  assert.deepEqual(calls.find(([method])=>method==='applyBatch')[1],{workspaceId:'w',batchId:'b',confirmed:true,expectedRevision:7});
  assert.equal(calls.filter(([method])=>method==='applyBatch').length,1);
  controller.stop();
});

test('mutation sends captured revision once; conflict is visible and refreshes without overwrite retry; models is strict empty payload', async () => {
  const calls = [], clock = timers(); let revision = 7;
  const api = async (operation, payload) => {
    calls.push([operation, payload]);
    if (operation === 'snapshot') return { document: { ...doc(), revision } };
    if (operation === 'models') return { providers: [] };
    revision = 8; const error = new Error('revision conflict'); error.code = 'revision-conflict'; throw error;
  };
  const controller = createSmartWorkspaceController(api, 'w', clock); controller.start(); await flush();
  await assert.rejects(controller.execute('mutate', { operation: { type: 'renameGroup', groupId: 'a', name: 'New' } }), /revision conflict/);
  assert.equal(calls.filter(([method]) => method === 'mutate').length, 1);
  assert.equal(calls.find(([method]) => method === 'mutate')[1].expectedRevision, 7);
  assert.equal(controller.getSnapshot().snapshot.document.revision, 8);
  assert.equal(controller.getSnapshot().error, 'revision conflict');
  await controller.execute('models');
  assert.deepEqual(calls.find(([method]) => method === 'models')[1], {});
  controller.stop(); assert.equal(clock.pending.size, 0);
});
