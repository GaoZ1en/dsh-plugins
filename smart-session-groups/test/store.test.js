import test from 'node:test';
import assert from 'node:assert/strict';
import { DomainFacility, defineDomain, domainTable } from '@deepseek-ai/dsh-storage-domain';
import { GroupStore } from '../src/store.js';
import { GroupingError, createWorkspace, validateWorkspace } from '../src/domain.js';

const errorCode = code => error => error.code === code;
const result = (patch = {}) => ({ sessionId: 's1', targetGroupId: null, newGroups: [], confidence: 0.95, reason: 'Related topic', fingerprint: 'f', endSeq: 1, ...patch });
const manual = (sessionIds = ['s1']) => ({ type: 'assign', sessionIds, groupId: null });
function deferred() { let resolve; let reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }

// Real installed storage-domain runtime, not a permissive update(upsert) mock.
// Its small backend writes a persistent Map and can block/fail durability.
async function fixture({ persisted = new Map(), members = ['s1', 's2'], validateOnOpen = true } = {}) {
  const state = { persisted, writes: 0, closes: 0, events: [], beforeWrite: undefined, members };
  const unit = {
    loadAll: async () => ({ tables: { workspaces: Object.fromEntries([...persisted].map(([key, value]) => [key, structuredClone(value)])) } }),
    putRecord: async (_table, key, value) => {
      if (state.beforeWrite) await state.beforeWrite(key, value);
      state.persisted.set(key, structuredClone(value)); state.writes++;
    },
    close: async () => { state.closes++; }
  };
  const ctx = { storage: { backend: { get: () => ({ kv: { open: async () => unit } }) } },
    emit: (_name, change) => { state.events.push(change); }, logger: { error() {} } };
  const facility = new DomainFacility(ctx, { backend: 'memory' });
  const spec = defineDomain({ name: 'smart_groups_test', version: 1,
    tables: { workspaces: domainTable({ parse: validateOnOpen ? validateWorkspace : value => value }) } });
  const domain = await facility.open(spec);
  const table = domain.table('workspaces');
  const options = { workspaceMembers: async id => id === 'w' || id === 'other' ? state.members : null, now: () => 2000,
    idFactory: (() => { let n = 0; return () => `generated-${++n}`; })() };
  const store = new GroupStore(table, options);
  return { state, facility, domain, table, store, options };
}

test('real table rejects update on missing key; snapshot initializes only registered workspaces', async t => {
  const { table, store, domain, state } = await fixture(); t.after(() => domain.close());
  await assert.rejects(table.update('w', () => createWorkspace('w')), errorCode('missing-key'));
  await assert.rejects(store.snapshot('missing'), errorCode('workspace-not-found'));
  assert.equal(state.writes, 0);
  const doc = await store.snapshot('w'); assert.equal(doc.revision, 0); assert.equal(state.writes, 1);
  await store.snapshot('w'); assert.equal(state.writes, 1);
});

test('concurrent initialization shares one durable write even through separate store wrappers', async t => {
  const { store, table, options, state, domain } = await fixture(); t.after(() => domain.close());
  const other = new GroupStore(table, options);
  const docs = await Promise.all(Array.from({ length: 20 }, (_, n) => (n % 2 ? store : other).snapshot('w')));
  assert.equal(state.writes, 1); assert.ok(docs.every(doc => doc.revision === 0));
  docs[0].settings.dailyLimit = 1; assert.equal(docs[1].settings.dailyLimit, 50);
});

test('simultaneous same-revision manual mutations yield exactly one winner', async t => {
  const { store, state, domain } = await fixture(); t.after(() => domain.close());
  await store.snapshot('w');
  const settled = await Promise.allSettled([store.mutate('w', 0, manual(['s1'])), store.mutate('w', 0, manual(['s2']))]);
  assert.equal(settled.filter(x => x.status === 'fulfilled').length, 1);
  assert.equal(settled.find(x => x.status === 'rejected').reason.code, 'revision-conflict');
  assert.equal((await store.snapshot('w')).revision, 1); assert.equal(state.writes, 2);
});

test('manual arrangement while AI in flight invalidates old revision without overwriting locks', async t => {
  const { store, domain } = await fixture(); t.after(() => domain.close());
  await store.snapshot('w'); const aiRevision = 0;
  await store.mutate('w', 0, manual());
  await assert.rejects(store.classify('w', aiRevision, result()), errorCode('revision-conflict'));
  await assert.rejects(store.classify('w', 1, result()), errorCode('session-locked'));
  const doc = await store.snapshot('w'); assert.equal(doc.assignments.s1.manualLock, true); assert.deepEqual(doc.processed, {});
});

test('revision is checked in table updater, not only before its serialized queue', async t => {
  const f = await fixture(); const { store, table, domain } = f; t.after(() => domain.close());
  await store.snapshot('w');
  const original = table.update.bind(table); let injected = false;
  table.update = (key, updater) => {
    if (!injected) {
      injected = true;
      const external = original(key, doc => ({ ...doc, revision: doc.revision + 1 }));
      // This queue entry precedes the store updater, as a different domain writer would.
      external.catch(() => {});
    }
    return original(key, updater);
  };
  await assert.rejects(store.mutate('w', 0, manual()), errorCode('revision-conflict'));
  const doc = await store.snapshot('w'); assert.equal(doc.revision, 1); assert.deepEqual(doc.assignments, {});
});

test('write durability precedes store resolution and real-table visibility', async t => {
  const { store, table, state, domain } = await fixture(); t.after(() => domain.close());
  await store.snapshot('w');
  const entered = deferred(); const release = deferred();
  state.beforeWrite = async () => { entered.resolve(); await release.promise; };
  let resolved = false;
  const pending = store.mutate('w', 0, manual()).then(value => { resolved = true; return value; });
  await entered.promise;
  assert.equal(resolved, false); assert.equal(table.get('w').revision, 0); assert.equal(state.persisted.get('w').revision, 0);
  release.resolve(); const doc = await pending;
  assert.equal(doc.revision, 1); assert.equal(table.get('w').revision, 1); assert.equal(state.persisted.get('w').revision, 1);
});

test('failed persistence leaves in-memory/persisted data intact and queue usable', async t => {
  const { store, table, state, domain } = await fixture(); t.after(() => domain.close());
  await store.snapshot('w'); const original = structuredClone(table.get('w'));
  state.beforeWrite = async () => { throw new Error('disk full'); };
  await assert.rejects(store.mutate('w', 0, manual()), /disk full/);
  assert.deepEqual(table.get('w'), original); assert.deepEqual(state.persisted.get('w'), original);
  state.beforeWrite = undefined;
  assert.equal((await store.mutate('w', 0, manual())).revision, 1);
});

test('failed initialization is not cached and can be retried safely', async t => {
  const { store, table, state, domain } = await fixture(); t.after(() => domain.close());
  state.beforeWrite = async () => { throw new Error('cannot initialize'); };
  await assert.rejects(store.snapshot('w'), /cannot initialize/); assert.equal(table.get('w'), undefined);
  state.beforeWrite = undefined; assert.equal((await store.snapshot('w')).revision, 0);
});

test('snapshot/results/requests are deep detached from real table and caller changes', async t => {
  const { store, table, state, domain } = await fixture(); t.after(() => domain.close());
  const first = await store.snapshot('w'); first.settings.dailyLimit = 1;
  assert.equal(table.get('w').settings.dailyLimit, 50);
  const entered = deferred(); const release = deferred();
  state.beforeWrite = async () => { entered.resolve(); await release.promise; };
  const request = manual(); const pending = store.mutate('w', 0, request);
  request.sessionIds[0] = 's2'; request.groupId = 'missing';
  await entered.promise; release.resolve(); const next = await pending;
  assert.ok(next.assignments.s1); assert.equal(next.assignments.s2, undefined);
  next.assignments.s1.manualLock = false; assert.equal(table.get('w').assignments.s1.manualLock, true);
});

test('restart preserves settings, locks, AI history, processed markers and supports undo', async t => {
  const first = await fixture();
  let doc = await first.store.mutate('w', 0, { type: 'settings', patch: { enabled: true, provider: 'provider', model: 'model' } });
  doc = await first.store.mutate('w', doc.revision, manual(['s2']));
  doc = await first.store.classify('w', doc.revision, result({ targetGroupId: 'temp', newGroups: [{ id: 'temp', parentId: null, name: 'Topic', description: '' }] }));
  await first.store.close(); await first.domain.close();
  const second = await fixture({ persisted: first.state.persisted }); t.after(() => second.domain.close());
  assert.deepEqual(await second.store.snapshot('w'), doc);
  const undone = await second.store.mutate('w', doc.revision, { type: 'undo', confirmed: true });
  assert.equal(undone.groups.length, 0); assert.equal(undone.assignments.s1, undefined);
  assert.equal(undone.assignments.s2.manualLock, true); assert.equal(undone.settings.enabled, true);
});

test('corrupt persisted documents make real-domain open fail closed without writes', async () => {
  for (const bad of [null, {}, { ...createWorkspace('w'), schemaVersion: 2 }, { ...createWorkspace('w'), extra: true }]) {
    const persisted = new Map([['w', bad]]);
    await assert.rejects(fixture({ persisted }), errorCode('invalid-record'));
    assert.deepEqual(persisted.get('w'), bad);
  }
});

test('store independently validates every read, including null, key mismatch and poison maps', async t => {
  const { store, table, state, domain } = await fixture(); t.after(() => domain.close());
  const poison = createWorkspace('w'); poison.assignments = JSON.parse('{"__proto__":{}}');
  for (const bad of [null, {}, createWorkspace('other'), poison]) {
    // storage-domain does not schema-check table.put; GroupStore must do so.
    await table.put('w', bad); const writes = state.writes;
    await assert.rejects(store.snapshot('w'), errorCode('invalid-document'));
    await assert.rejects(store.mutate('w', 0, manual()), errorCode('invalid-document'));
    assert.equal(state.writes, writes);
  }
});

test('store validates corruption introduced after its pre-read inside update', async t => {
  const { store, table, domain } = await fixture(); t.after(() => domain.close());
  await store.snapshot('w'); const original = table.update.bind(table);
  table.update = (key, updater) => { table.put(key, null).catch(() => {}); return original(key, updater); };
  await assert.rejects(store.mutate('w', 0, manual()), errorCode('invalid-document'));
});

test('membership is refreshed after initialization and selected sessions fail closed', async t => {
  const { store, state, domain } = await fixture(); t.after(() => domain.close());
  state.beforeWrite = async () => { state.members = ['s2']; };
  await assert.rejects(store.mutate('w', 0, manual()), errorCode('not-found'));
  assert.equal((await store.snapshot('w')).revision, 0);
  state.members = null;
  await assert.rejects(store.snapshot('w'), errorCode('workspace-not-found'));
});

test('invalid registry membership cannot initialize documents', async t => {
  const { store, state, domain } = await fixture(); t.after(() => domain.close());
  for (const value of [undefined, {}, ['s1', 's1'], ['constructor'], ['a'.repeat(257)], [1]]) {
    state.members = value; await assert.rejects(store.snapshot('w')); assert.equal(state.writes, 0);
  }
});

test('store ignores table update return value and returns detached committed state', async t => {
  const { store, table, domain } = await fixture(); t.after(() => domain.close());
  const original = table.update.bind(table); table.update = async (key, fn) => { await original(key, fn); };
  assert.equal((await store.mutate('w', 0, manual())).revision, 1);
});

test('commit guard runs synchronously inside actual updater after revision check', async t => {
  const { store, table, domain } = await fixture(); t.after(() => domain.close());
  await store.snapshot('w'); let calls = 0; let inside = false;
  const original = table.update.bind(table);
  table.update = (key, updater) => original(key, current => { inside = true; try { return updater(current); } finally { inside = false; } });
  await assert.rejects(store.classify('w', 0, result(), { guard() { calls++; assert.equal(inside, true); throw new Error('source changed'); } }), /source changed/);
  assert.equal(calls, 1); assert.equal((await store.snapshot('w')).revision, 0);
  await store.mutate('w', 0, { type: 'settings', patch: {} });
  await assert.rejects(store.classify('w', 0, result(), { guard() { calls++; } }), errorCode('revision-conflict'));
  assert.equal(calls, 1);
});

test('commit guard closes source-change gap while write waits in domain chain', async t => {
  const { store, table, domain } = await fixture(); t.after(() => domain.close());
  await store.snapshot('w'); let sourceEpoch = 0;
  const original = table.update.bind(table);
  table.update = (key, updater) => { sourceEpoch++; return original(key, updater); };
  await assert.rejects(store.classify('w', 0, result(), { guard() { if (sourceEpoch !== 0) throw new Error('stale source'); } }), /stale source/);
  assert.equal((await store.snapshot('w')).revision, 0);
});

test('async/invalid guards fail without durable changes', async t => {
  const { store, state, domain } = await fixture(); t.after(() => domain.close());
  await store.snapshot('w');
  await assert.rejects(store.classify('w', 0, result(), { guard: 1 }), errorCode('invalid-input'));
  await assert.rejects(store.classify('w', 0, result(), { guard: async () => {} }), errorCode('invalid-input'));
  await assert.rejects(store.classify('w', 0, result(), { guard: async () => { throw new Error('async rejection observed'); } }), errorCode('invalid-input'));
  assert.equal(state.writes, 1);
});

test('close drains admitted requests, rejects new requests, is idempotent, and never closes adapter', async t => {
  const { store, state, domain } = await fixture(); t.after(() => domain.close());
  await store.snapshot('w'); const entered = deferred(); const release = deferred();
  state.beforeWrite = async () => { entered.resolve(); await release.promise; };
  const mutation = store.mutate('w', 0, manual()); await entered.promise;
  let closed = false; const close = store.close(); assert.equal(store.close(), close); close.then(() => { closed = true; });
  await assert.rejects(store.snapshot('w'), errorCode('closed'));
  await assert.rejects(store.mutate('w', 0, manual()), errorCode('closed'));
  assert.equal(closed, false); assert.equal(state.closes, 0);
  release.resolve(); await mutation; await close;
  assert.equal(closed, true); assert.equal(state.closes, 0);
});

test('workspace documents remain isolated', async t => {
  const { store, domain } = await fixture(); t.after(() => domain.close());
  await store.mutate('w', 0, manual()); const other = await store.snapshot('other');
  assert.equal(other.revision, 0); assert.deepEqual(other.assignments, {});
});

test('store rejects unsafe/prototype/oversized request keys without executing getters or writing', async t => {
  const { store, state, domain } = await fixture(); t.after(() => domain.close());
  let getterRan = false;
  for (const op of [JSON.parse('{"type":"settings","patch":{"__proto__":{"polluted":true}}}'),
    { type: 'settings', get patch() { getterRan = true; return {}; } },
    Object.assign(Object.create({ injected: true }), { type: 'settings', patch: {} }),
    { type: 'settings', patch: { provider: 'a'.repeat(9 * 1024 * 1024) } },
    { type: 'assign', sessionIds: Array(2), groupId: null }]) await assert.rejects(store.mutate('w', 0, op), errorCode('invalid-input'));
  for (const key of ['__proto__', 'constructor', 'toString', 'a'.repeat(257)]) await assert.rejects(store.snapshot(key));
  await assert.rejects(store.mutate('w', -1, manual()), errorCode('invalid-input'));
  assert.equal(getterRan, false); assert.equal(state.writes, 0); assert.equal({}.polluted, undefined);
});

test('store validates generated IDs and clock values before durable commit', async t => {
  const { table, domain, options, state } = await fixture(); t.after(() => domain.close());
  const badClock = new GroupStore(table, { ...options, now: () => NaN });
  await assert.rejects(badClock.mutate('w', 0, manual()), errorCode('invalid-input'));
  const badId = new GroupStore(table, { ...options, idFactory: () => '__proto__' });
  await assert.rejects(badId.mutate('w', 0, { type: 'createGroup', name: 'A', parentId: null }), errorCode('invalid-input'));
  assert.equal(state.persisted.get('w').revision, 0);
});

test('constructor rejects missing table protocol and callbacks', () => {
  assert.throws(() => new GroupStore({}), errorCode('invalid-input'));
  assert.throws(() => new GroupStore({ get() {}, put() {}, update() {} }), errorCode('invalid-input'));
  assert.throws(() => new GroupStore({ get() {}, put() {}, update() {} }, { workspaceMembers: async () => [], workspaceMembersNow: 1 }), errorCode('invalid-input'));
});

test('synchronous commit membership closes delayed-updater manual/AI race', async t => {
  const { table, state, domain, options } = await fixture(); t.after(() => domain.close());
  const store = new GroupStore(table, { ...options, workspaceMembersNow: () => state.members });
  await store.snapshot('w'); const original = table.update.bind(table);
  table.update = (key, updater) => original(key, current => { state.members = ['s2']; return updater(current); });
  for (const operation of [manual(), { type: 'lockSessions', sessionIds: ['s1'] }, { type: 'unlockSessions', sessionIds: ['s1'] }]) {
    state.members = ['s1', 's2'];
    await assert.rejects(store.mutate('w', 0, operation), errorCode('not-found'));
    assert.equal(table.get('w').revision, 0);
  }
  state.members = ['s1', 's2'];
  await assert.rejects(store.classify('w', 0, result()), errorCode('not-found'));
  assert.equal(table.get('w').revision, 0); assert.equal(state.writes, 1);
});

test('synchronous commit membership detects workspace deletion before settings/group changes', async t => {
  const { table, state, domain, options } = await fixture(); t.after(() => domain.close());
  const store = new GroupStore(table, { ...options, workspaceMembersNow: () => state.members });
  await store.snapshot('w'); const original = table.update.bind(table);
  table.update = (key, updater) => original(key, current => { state.members = null; return updater(current); });
  await assert.rejects(store.mutate('w', 0, { type: 'createGroup', name: 'New', parentId: null }), errorCode('workspace-not-found'));
  assert.equal(table.get('w').revision, 0);
});

test('synchronous membership validates ordering anchor and dissolve members at commit', async t => {
  const { table, state, domain, options } = await fixture(); t.after(() => domain.close());
  const store = new GroupStore(table, { ...options, workspaceMembersNow: () => state.members });
  let doc = await store.mutate('w', 0, { type: 'createGroup', id: 'a', name: 'A', parentId: null });
  doc = await store.mutate('w', doc.revision, { type: 'assign', sessionIds: ['s2'], groupId: 'a' });
  const original = table.update.bind(table);
  table.update = (key, updater) => original(key, current => { state.members = ['s1']; return updater(current); });
  await assert.rejects(store.mutate('w', doc.revision, { type: 'assign', sessionIds: ['s1'], groupId: 'a', beforeSessionId: 's2' }), errorCode('not-found'));
  state.members = ['s1', 's2'];
  await assert.rejects(store.mutate('w', doc.revision, { type: 'dissolveGroup', groupId: 'a', confirmed: true }), errorCode('not-found'));
  assert.equal(table.get('w').revision, doc.revision);
});

test('batch replay uses one real-domain write and fails atomically on a later invalid result', async t => {
  const { store, state, domain, table } = await fixture(); t.after(() => domain.close());
  await store.snapshot('w'); const before = await store.snapshot('w'); const writes = state.writes;
  const entries = [
    { result: result({ targetGroupId: 'temp', newGroups: [{ id: 'temp', parentId: null, name: 'Research', description: '' }] }), groupIds: ['allocated'], at: 2000, toGroupId: 'allocated' },
    { result: result({ sessionId: 's2', targetGroupId: 'allocated' }), groupIds: [], at: 2001, toGroupId: 'allocated' },
  ];
  const invalid = structuredClone(entries); invalid[1].result.targetGroupId = 'missing';
  await assert.rejects(store.classifyBatch('w', 0, invalid), errorCode('not-found'));
  assert.deepEqual(table.get('w'), before); assert.equal(state.writes, writes);
  const committed = await store.classifyBatch('w', 0, entries);
  assert.equal(state.writes, writes + 1); assert.equal(committed.revision, 1); assert.equal(committed.history.length, 1);
  assert.equal(committed.groups.length, 1); assert.equal(committed.assignments.s2.groupId, 'allocated');
  assert.equal(committed.processed.s2.classifiedAt, 2001);
  await assert.rejects(store.classifyBatch('w', 0, entries), errorCode('revision-conflict'));
  assert.equal(state.writes, writes + 1);
});

test('one undo restores the entire confirmed batch and preserves unrelated manual metadata/locks', async t => {
  const { store, domain } = await fixture({members:['s1','s2','s3']}); t.after(() => domain.close());
  let doc = await store.mutate('w', 0, {type:'createGroup',id:'old',name:'Original',parentId:null});
  doc = await store.mutate('w', doc.revision, {type:'assign',sessionIds:['s1','s2'],groupId:'old'});
  doc = await store.mutate('w', doc.revision, {type:'unlockSessions',sessionIds:['s1','s2'],confirmed:true});
  const before = await store.mutate('w', doc.revision, {type:'lockSessions',sessionIds:['s3']});
  const entries = [
    {result:result({targetGroupId:'temp',newGroups:[{id:'temp',parentId:null,name:'Research',description:''}]}),groupIds:['allocated'],at:2000,toGroupId:'allocated'},
    {result:result({sessionId:'s2',targetGroupId:'allocated'}),groupIds:[],at:2001,toGroupId:'allocated'},
  ];
  const committed = await store.classifyBatch('w', before.revision, entries);
  assert.equal(committed.revision, before.revision + 1); assert.equal(committed.history.length, before.history.length + 1);
  assert.equal(committed.assignments.s1.groupId, 'allocated'); assert.equal(committed.assignments.s2.groupId, 'allocated');
  const undone = await store.mutate('w', committed.revision, {type:'undo',confirmed:true});
  assert.deepEqual(undone, {...before,revision:committed.revision+1});
  assert.equal(undone.assignments.s3.manualLock, true); assert.equal(undone.groups[0].manualLock, true);
  await assert.rejects(store.mutate('w', undone.revision, {type:'undo',confirmed:true}), errorCode('undo-unavailable'));
  const reapplied = await store.classifyBatch('w', undone.revision, entries);
  const edited = await store.mutate('w', reapplied.revision, {type:'lockSessions',sessionIds:['s1']});
  await assert.rejects(store.mutate('w', edited.revision, {type:'undo',confirmed:true}), errorCode('undo-unavailable'));
  assert.deepEqual(await store.snapshot('w'), edited);
});

test('whole-batch undo history preserves existing history and stays capped at fifty operations', async t => {
  const { store, domain } = await fixture(); t.after(() => domain.close());
  let doc = await store.classify('w', 0, result());
  const entries = ['s1','s2'].map(sessionId => ({result:result({sessionId}),groupIds:[],at:2000,toGroupId:null}));
  for (let n=0;n<55;n++) {
    const previous = doc;
    doc = await store.classifyBatch('w', previous.revision, entries);
    assert.equal(doc.revision, previous.revision+1);
    assert.equal(doc.history.at(-1).priorState.revision, previous.revision);
    assert.equal(doc.history.at(-1).revision, doc.revision);
  }
  assert.equal(doc.history.length, 50); assert.equal(doc.history[0].revision, 7);
  assert.equal(doc.history.at(-1).priorState.assignments.s2.groupId, null);
});

test('whole-batch undo prunes history at four MiB and keeps the latest complete undo point', async t => {
  const members = Array.from({length:1100},(_,n)=>`s${n}`);
  const { store, domain, table } = await fixture({members}); t.after(() => domain.close());
  const base = createWorkspace('w');
  for (const sessionId of members) base.assignments[sessionId] = {groupId:null,manualLock:false,order:0,source:'manual',reason:'x'.repeat(2000)};
  await table.put('w', validateWorkspace(base));
  const entries = ['s1','s2'].map(sessionId => ({result:result({sessionId}),groupIds:[],at:2000,toGroupId:null}));
  const first = await store.classifyBatch('w', 0, entries);
  const second = await store.classifyBatch('w', first.revision, entries);
  assert.equal(second.history.length, 1);
  assert.ok(new TextEncoder().encode(JSON.stringify(second.history)).length <= 4*1024*1024);
  const restored = await store.mutate('w', second.revision, {type:'undo',confirmed:true});
  assert.deepEqual(restored.assignments, first.assignments); assert.deepEqual(restored.processed, first.processed);
});

test('batch real-domain persistence failure leaves all assignments and groups unchanged', async t => {
  const { store, state, domain, table } = await fixture(); t.after(() => domain.close());
  await store.snapshot('w'); const before = await store.snapshot('w');
  const entries = ['s1','s2'].map(sessionId => ({ result: result({sessionId}), groupIds: [], at: 2000, toGroupId: null }));
  state.beforeWrite = async () => { throw Error('disk full'); };
  await assert.rejects(store.classifyBatch('w', 0, entries), /disk full/);
  assert.deepEqual(table.get('w'), before); assert.deepEqual(state.persisted.get('w'), before);
});

test('batch replay checks latest synchronous membership for every selected session', async t => {
  const { table, state, domain, options } = await fixture(); t.after(() => domain.close());
  const store = new GroupStore(table, { ...options, workspaceMembersNow: () => state.members });
  await store.snapshot('w'); const original = table.update.bind(table);
  table.update = (key, updater) => original(key, current => { state.members = ['s1']; return updater(current); });
  const entries = ['s1','s2'].map(sessionId => ({ result: result({sessionId}), groupIds: [], at: 2000, toGroupId: null }));
  await assert.rejects(store.classifyBatch('w', 0, entries), errorCode('not-found'));
  assert.equal(table.get('w').revision, 0); assert.deepEqual(table.get('w').assignments, {});
});

test('synchronous membership callback rejects thenables/corrupt values and observes async rejection', async t => {
  const { table, state, domain, options } = await fixture(); t.after(() => domain.close());
  for (const workspaceMembersNow of [async () => [], async () => { throw Error('unexpected async getter'); }, () => ['constructor'], () => ['s1', 's1'], () => undefined]) {
    const store = new GroupStore(table, { ...options, workspaceMembersNow });
    await assert.rejects(store.mutate('w', 0, manual()), errorCode('invalid-input'));
  }
  assert.equal(state.writes, 1); assert.equal(table.get('w').revision, 0);
});
