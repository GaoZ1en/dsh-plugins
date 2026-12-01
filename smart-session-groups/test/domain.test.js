import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorkspace, validateWorkspace, mutateWorkspace, applyClassification, GroupingError } from '../src/domain.js';

const ids = ['s1', 's2', 's3', 's4'];
const context = (doc, patch = {}) => ({ expectedRevision: doc.revision, sessionIds: ids, now: 1234, ...patch });
const mutate = (doc, operation, patch) => mutateWorkspace(doc, operation, context(doc, patch));
const group = (doc, id, parentId = null, name = id) => mutate(doc, { type: 'createGroup', id, parentId, name });
const result = (patch = {}) => ({ sessionId: 's1', targetGroupId: null, newGroups: [], confidence: 0.95, reason: 'Related topic', fingerprint: 'sha256:abc', endSeq: 17, ...patch });
const classify = (doc, patch, ctx) => applyClassification(doc, result(patch), context(doc, ctx));
const errorCode = code => error => error instanceof GroupingError && error.code === code;
function frozen(value) { if (value && typeof value === 'object') { Object.values(value).forEach(frozen); Object.freeze(value); } return value; }

 test('fresh workspace has precise defaults and detached validated copies', () => {
  const doc = createWorkspace('w');
  assert.deepEqual(doc, { schemaVersion: 1, workspaceId: 'w', revision: 0, groups: [], assignments: {}, processed: {},
    settings: { enabled: false, provider: '', model: '', dailyLimit: 50, cooldownMs: 600000, maxContextChars: 16000, confidenceThreshold: 0.8, maxGroups: 200 }, history: [] });
  const copy = validateWorkspace(frozen(doc)); copy.settings.dailyLimit = 2;
  assert.equal(doc.settings.dailyLimit, 50);
});

test('manual operations and classification never mutate any input', () => {
  const doc = frozen(createWorkspace('w')); const op = frozen({ type: 'createGroup', id: 'a', name: ' A ', parentId: null });
  const ctx = frozen(context(doc)); const next = mutateWorkspace(doc, op, ctx);
  assert.equal(next.groups[0].name, 'A'); assert.equal(doc.groups.length, 0); assert.equal(next.revision, 1);
  const ai = frozen(result({ targetGroupId: 'a' })); const after = applyClassification(frozen(next), ai, frozen(context(next)));
  assert.equal(after.assignments.s1.groupId, 'a'); assert.equal(next.assignments.s1, undefined);
});

test('three group levels allowed; fourth, cycles, and deep subtree reparent rejected atomically', () => {
  let doc = group(group(group(createWorkspace('w'), 'a'), 'b', 'a'), 'c', 'b');
  const before = structuredClone(doc);
  assert.throws(() => group(doc, 'd', 'c'), errorCode('invalid-document'));
  assert.throws(() => mutate(doc, { type: 'moveGroup', groupId: 'a', parentId: 'c' }), errorCode('invalid-document'));
  doc = group(doc, 'x');
  assert.throws(() => mutate(doc, { type: 'moveGroup', groupId: 'a', parentId: 'x' }), errorCode('invalid-document'));
  assert.deepEqual(before.groups, doc.groups.slice(0, 3));
});

test('group creation uses injected or pure deterministic IDs and detects collisions', () => {
  const doc = createWorkspace('w');
  assert.equal(mutate(doc, { type: 'createGroup', name: 'a', parentId: null }).groups[0].id, 'group-1');
  const next = mutate(doc, { type: 'createGroup', name: 'a', parentId: null }, { idFactory: () => 'a' });
  assert.throws(() => mutate(next, { type: 'createGroup', name: 'b', parentId: null }, { idFactory: () => 'a' }), errorCode('invalid-input'));
  assert.throws(() => group(doc, '__proto__'), errorCode('invalid-input'));
});

for (const [left, right] of [[' Ａ ', 'a'], ['Straße', 'STRASSE'], ['ΟΣ', 'οσ'], ['É', 'E\u0301'], ['ᾀ', 'ἀι'], ['ẞ', 'ss'], ['Ꭰ', 'ꭰ']]) {
  test(`sibling names are NFKC/trim/case-fold unique: ${left}`, () => {
    const doc = group(createWorkspace('w'), 'a', null, left);
    assert.throws(() => group(doc, 'b', null, right), errorCode('invalid-document'));
    assert.doesNotThrow(() => group(doc, 'b', 'a', right));
  });
}

test('rename/move explicitly lock group metadata and preserve subtree', () => {
  let doc = group(group(group(createWorkspace('w'), 'a'), 'b'), 'c', 'a');
  doc = mutate(doc, { type: 'unlockGroup', groupId: 'c' }); assert.equal(doc.groups[2].manualLock, false);
  doc = mutate(doc, { type: 'renameGroup', groupId: 'c', name: 'Child' }); assert.equal(doc.groups[2].manualLock, true);
  doc = mutate(doc, { type: 'moveGroup', groupId: 'c', parentId: 'b' }); assert.equal(doc.groups[2].parentId, 'b');
  doc = mutate(doc, { type: 'moveGroup', groupId: 'b', parentId: null, beforeGroupId: 'a' });
  assert.ok(doc.groups.find(g => g.id === 'b').order < doc.groups.find(g => g.id === 'a').order);
  doc = mutate(doc, { type: 'unlockGroup', groupId: 'a' });
  doc = mutate(doc, { type: 'lockGroup', groupId: 'a' }); assert.equal(doc.groups[0].manualLock, true);
  assert.throws(() => mutate(doc, { type: 'moveGroup', groupId: 'a', parentId: null, beforeGroupId: 'c' }));
  assert.throws(() => mutate(doc, { type: 'moveGroup', groupId: 'a', parentId: null, beforeGroupId: 'a' }));
});

test('manual assignment including ungrouped locks sessions; explicit unlock permits AI', () => {
  let doc = group(createWorkspace('w'), 'a');
  doc = mutate(doc, { type: 'assign', sessionIds: ['s1'], groupId: null });
  assert.deepEqual(doc.assignments.s1, { groupId: null, manualLock: true, order: 0, source: 'manual', reason: '' });
  assert.throws(() => classify(doc, { targetGroupId: 'a' }), errorCode('session-locked'));
  doc = mutate(doc, { type: 'unlockSessions', sessionIds: ['s1'] });
  doc = classify(doc, { targetGroupId: 'a' }); assert.equal(doc.assignments.s1.groupId, 'a');
  doc = mutate(doc, { type: 'lockSessions', sessionIds: ['s2'] });
  assert.equal(doc.assignments.s2.groupId, null); assert.equal(doc.assignments.s2.manualLock, true);
});

test('batch unlock requires true confirmation and never changes unrelated locks', () => {
  let doc = mutate(createWorkspace('w'), { type: 'lockSessions', sessionIds: ['s1', 's2', 's3'] });
  assert.throws(() => mutate(doc, { type: 'unlockSessions', sessionIds: ['s1', 's2'] }), errorCode('confirmation-required'));
  doc = mutate(doc, { type: 'unlockSessions', sessionIds: ['s1', 's2'], confirmed: true });
  assert.equal(doc.assignments.s1.manualLock, false); assert.equal(doc.assignments.s2.manualLock, false); assert.equal(doc.assignments.s3.manualLock, true);
});

test('session batch moves preserve requested order and validate anchors/membership', () => {
  let doc = mutate(createWorkspace('w'), { type: 'assign', sessionIds: ['s1', 's2', 's3'], groupId: null });
  doc = mutate(doc, { type: 'assign', sessionIds: ['s3', 's2'], groupId: null, beforeSessionId: 's1' });
  assert.deepEqual(Object.entries(doc.assignments).sort((a,b) => a[1].order-b[1].order).map(([key]) => key), ['s3', 's2', 's1']);
  assert.throws(() => mutate(doc, { type: 'assign', sessionIds: ['s1'], groupId: null, beforeSessionId: 's1' }));
  assert.throws(() => mutate(doc, { type: 'assign', sessionIds: ['s1'], groupId: null, beforeSessionId: 's4' }));
  assert.throws(() => mutate(doc, { type: 'assign', sessionIds: ['outsider'], groupId: null }), errorCode('not-found'));
  assert.throws(() => mutate(doc, { type: 'assign', sessionIds: ['s1', 's1'], groupId: null }));
  assert.throws(() => mutate(doc, { type: 'assign', sessionIds: [], groupId: null }));
});

test('dissolve promotes children and members one level, preserves locked descendants and sessions', () => {
  let doc = group(group(group(createWorkspace('w'), 'a'), 'b', 'a'), 'c', 'b');
  doc = classify(doc, { targetGroupId: 'b' });
  doc = mutate(doc, { type: 'assign', sessionIds: ['s2'], groupId: 'b' });
  doc = mutate(doc, { type: 'assign', sessionIds: ['s3'], groupId: 'c' });
  assert.throws(() => mutate(doc, { type: 'dissolveGroup', groupId: 'b', confirmed: false }), errorCode('confirmation-required'));
  doc = mutate(doc, { type: 'dissolveGroup', groupId: 'b', confirmed: true });
  assert.equal(doc.groups.find(g => g.id === 'c').parentId, 'a');
  assert.equal(doc.groups.find(g => g.id === 'c').manualLock, true);
  for (const s of ['s1', 's2']) { assert.equal(doc.assignments[s].groupId, 'a'); assert.equal(doc.assignments[s].manualLock, true); }
  assert.equal(doc.assignments.s3.groupId, 'c'); assert.equal(Object.keys(doc.assignments).length, 3);
  doc = mutate(doc, { type: 'dissolveGroup', groupId: 'a', confirmed: true });
  assert.equal(doc.groups[0].parentId, null); assert.equal(doc.assignments.s2.groupId, null); assert.equal(doc.assignments.s2.manualLock, true);
});

test('dissolve fails atomically on promoted sibling collision or departed affected session', () => {
  let doc = group(group(group(createWorkspace('w'), 'a', null, 'same'), 'b'), 'c', 'b', 'same');
  assert.throws(() => mutate(doc, { type: 'dissolveGroup', groupId: 'b', confirmed: true }), errorCode('invalid-document'));
  doc = classify(doc, { targetGroupId: 'a' });
  assert.throws(() => mutate(doc, { type: 'dissolveGroup', groupId: 'a', confirmed: true }, { sessionIds: ['s2'] }), errorCode('not-found'));
});

test('AI may add members and children to locked groups without touching their metadata', () => {
  const doc = group(createWorkspace('w'), 'locked');
  const next = classify(doc, { targetGroupId: 'child', newGroups: [{ id: 'child', parentId: 'locked', name: 'Child', description: 'Topic' }] }, { idFactory: () => 'generated' });
  assert.deepEqual(next.groups[0], doc.groups[0]); assert.equal(next.groups[1].id, 'generated');
  assert.equal(next.groups[1].parentId, 'locked'); assert.equal(next.groups[1].manualLock, false);
  assert.equal(next.assignments.s1.groupId, 'generated'); assert.equal(next.processed.s1.status, 'applied');
  assert.equal(next.processed.s1.classifiedAt, 1234);
});

test('AI resolves temporary references independent of input order', () => {
  const next = classify(createWorkspace('w'), { targetGroupId: 'c', newGroups: [
    { id: 'c', parentId: 'b', name: 'C', description: '' },
    { id: 'a', parentId: null, name: 'A', description: '' },
    { id: 'b', parentId: 'a', name: 'B', description: '' }
  ] }, { idFactory: (() => { let n = 0; return () => `generated-${++n}`; })() });
  assert.equal(next.assignments.s1.groupId, 'generated-1');
  assert.equal(next.groups[0].parentId, 'generated-3'); assert.equal(next.groups[2].parentId, 'generated-2');
});

test('low confidence records needs-review, without new groups or assignment changes', () => {
  const doc = classify(createWorkspace('w'));
  let calls = 0;
  const next = classify(doc, { confidence: 0.79, targetGroupId: 'new', newGroups: [{ id: 'new', parentId: null, name: 'New', description: '' }] }, { idFactory: () => { calls++; return 'unused'; } });
  assert.deepEqual(next.assignments, doc.assignments); assert.deepEqual(next.groups, doc.groups);
  assert.equal(next.processed.s1.status, 'needs-review'); assert.equal(calls, 0);
  const equal = classify(createWorkspace('w'), { confidence: 0.8 }); assert.equal(equal.processed.s1.status, 'applied');
});

test('stale AI/manual revisions fail even when result is low-confidence or target unchanged', () => {
  const doc = mutate(createWorkspace('w'), { type: 'lockSessions', sessionIds: ['s1'] });
  assert.throws(() => classify(doc, { confidence: 0.1 }, { expectedRevision: 0 }), errorCode('revision-conflict'));
  assert.throws(() => mutate(doc, { type: 'settings', patch: {} }, { expectedRevision: 0 }), errorCode('revision-conflict'));
  assert.throws(() => classify(doc, { confidence: 0.1 }), errorCode('session-locked'));
});

test('AI rejects metadata edits, unknown targets, duplicate IDs, cycles, excessive depth, and factory collisions', () => {
  const doc = group(createWorkspace('w'), 'a');
  for (const patch of [
    { renameGroup: 'a' }, { targetGroupId: 'missing' }, { sessionId: 'missing' },
    { newGroups: [{ id: 'a', parentId: null, name: 'Overwrite', description: '' }] },
    { newGroups: [{ id: 'x', parentId: 'x', name: 'Cycle', description: '' }] },
    { newGroups: [{ id: 'x', parentId: null, name: 'X', description: '', manualLock: true }] },
    { newGroups: [{ id: 'x', parentId: null, name: 'X', description: '' }, { id: 'x', parentId: null, name: 'Y', description: '' }] },
    { newGroups: [1, 2, 3].map((n) => ({ id: `x${n}`, parentId: n === 1 ? 'a' : `x${n-1}`, name: `X${n}`, description: '' })) }
  ]) assert.throws(() => classify(doc, patch));
  assert.throws(() => classify(doc, { newGroups: [{ id: 'x', parentId: null, name: 'X', description: '' }] }, { idFactory: () => 'a' }));
});

test('undo removes only immediately preceding automatic changes, advances revision and cannot repeat', () => {
  const doc = group(createWorkspace('w'), 'a');
  const ai = classify(doc, { targetGroupId: 'a' });
  assert.throws(() => mutate(ai, { type: 'undo', confirmed: false }), errorCode('confirmation-required'));
  const undone = mutate(ai, { type: 'undo', confirmed: true });
  assert.deepEqual(undone.assignments, doc.assignments); assert.deepEqual(undone.groups, doc.groups);
  assert.deepEqual(undone.processed, doc.processed); assert.equal(undone.revision, ai.revision + 1);
  assert.throws(() => mutate(undone, { type: 'undo', confirmed: true }), errorCode('undo-unavailable'));
});

for (const operation of [{ type: 'settings', patch: { dailyLimit: 10 } }, { type: 'lockSessions', sessionIds: ['s1'] }, { type: 'renameGroup', groupId: 'a', name: 'Renamed' }]) {
  test(`undo cannot restore stale state after ${operation.type}`, () => {
    const doc = mutate(classify(group(createWorkspace('w'), 'a'), { targetGroupId: 'a' }), operation);
    assert.throws(() => mutate(doc, { type: 'undo', confirmed: true }), errorCode('undo-unavailable'));
  });
}

test('undo rejects restoring changed sessions that left workspace', () => {
  const doc = classify(createWorkspace('w'));
  assert.throws(() => mutate(doc, { type: 'undo', confirmed: true }, { sessionIds: ['s2'] }), errorCode('not-found'));
});

test('history is capped at fifty, non-recursive, and valid across repeated AI commits', () => {
  let doc = createWorkspace('w');
  for (let i = 0; i < 55; i++) doc = classify(doc, { fingerprint: `f${i}`, endSeq: i });
  assert.equal(doc.history.length, 50); assert.equal(doc.history[0].revision, 6);
  assert.ok(doc.history.every(entry => !Object.hasOwn(entry.priorState, 'history')));
  assert.deepEqual(validateWorkspace(doc), doc);
});

test('settings opt-in requires selected model/provider; valid cap boundaries accepted', () => {
  const doc = createWorkspace('w');
  assert.throws(() => mutate(doc, { type: 'settings', patch: { enabled: true } }));
  const next = mutate(doc, { type: 'settings', patch: { enabled: true, provider: 'p', model: 'm', dailyLimit: 1000, cooldownMs: 60000, maxContextChars: 24000, confidenceThreshold: 0, maxGroups: 1000 } });
  assert.equal(next.settings.enabled, true);
  assert.doesNotThrow(() => mutate(next, { type: 'settings', patch: { enabled: false, provider: '', model: '' } }));
});

for (const patch of [ { unknown: true }, { enabled: 'yes' }, { provider: 'p'.repeat(201) }, { model: null },
  { dailyLimit: 0 }, { dailyLimit: 1001 }, { dailyLimit: 1.5 }, { cooldownMs: 59999 }, { cooldownMs: 86400001 },
  { maxContextChars: 999 }, { maxContextChars: 24001 }, { confidenceThreshold: -0.1 }, { confidenceThreshold: 1.1 },
  { maxGroups: 0 }, { maxGroups: 1001 }, { enabled: true, provider: ' ', model: 'm' } ]) {
  test(`settings rejects invalid patch ${JSON.stringify(patch)}`, () => assert.throws(() => mutate(createWorkspace('w'), { type: 'settings', patch })));
}

test('group cap applies to manual/AI creation and cannot be lowered below current tree', () => {
  let doc = group(createWorkspace('w'), 'a');
  doc = mutate(doc, { type: 'settings', patch: { maxGroups: 1 } });
  assert.throws(() => group(doc, 'b'));
  assert.throws(() => classify(doc, { newGroups: [{ id: 'b', parentId: null, name: 'B', description: '' }] }));
  const two = group(group(createWorkspace('w'), 'a'), 'b');
  assert.throws(() => mutate(two, { type: 'settings', patch: { maxGroups: 1 } }));
});

for (const key of ['__proto__', 'constructor', 'prototype', 'toString', 'valueOf', 'hasOwnProperty']) {
  test(`dangerous keys/identifiers rejected without prototype changes: ${key}`, () => {
    assert.throws(() => createWorkspace(key));
    assert.throws(() => mutate(createWorkspace('w'), JSON.parse(`{"type":"settings","patch":{"${key}":{}}}`)));
    const doc = createWorkspace('w'); Object.defineProperty(doc.assignments, key, { value: {}, enumerable: true });
    assert.throws(() => validateWorkspace(doc), errorCode('invalid-document'));
    assert.equal({}.polluted, undefined);
  });
}

test('rejects oversized values, missing/extra fields, unsafe objects, accessors, cycles, symbols and sparse arrays', () => {
  for (const bad of ['', 'w'.repeat(257), ' w', 'a\nb']) assert.throws(() => createWorkspace(bad));
  const doc = createWorkspace('w');
  for (const operation of [ { type: 'createGroup', name: 'a'.repeat(81), parentId: null },
    { type: 'createGroup', name: 'a', parentId: null, description: 'a'.repeat(301) },
    { type: 'createGroup', name: 'a' }, { type: 'wat' }, { type: 'settings', patch: { enabled: false }, extra: 1 },
    { type: 'lockSessions', sessionIds: Array(2) }, { type: 'lockSessions', sessionIds: Array.from({ length: 10001 }, (_, i) => `s${i}`) },
    Object.assign(Object.create({ evil: true }), { type: 'settings', patch: {} }),
    { type: 'settings', patch: new Date() } ]) assert.throws(() => mutate(doc, operation));
  let accessed = false;
  const accessor = { type: 'settings', get patch() { accessed = true; return {}; } };
  assert.throws(() => mutate(doc, accessor)); assert.equal(accessed, false);
  const cycle = {}; cycle.self = cycle; assert.throws(() => mutate(doc, { type: 'settings', patch: cycle }));
  assert.throws(() => mutate(doc, { type: 'settings', patch: { [Symbol('x')]: 1 } }));
  assert.throws(() => classify(doc, { reason: 'a'.repeat(2001) }));
  assert.throws(() => classify(doc, { fingerprint: 'a'.repeat(513) }));
  assert.throws(() => classify(doc, { endSeq: -1 }));
  assert.throws(() => classify(doc, { confidence: NaN }));
});

test('stored document schema fails closed for every structural field', () => {
  const corruptions = [d => { d.schemaVersion = 2; }, d => { d.revision = -1; }, d => { d.extra = 1; },
    d => { delete d.settings; }, d => { d.assignments.s1 = { groupId: 'absent', manualLock: false, order: 0, source: 'ai', reason: '' }; },
    d => { d.processed.s1 = { fingerprint: 'f', endSeq: 0, classifiedAt: 0, status: 'unknown' }; },
    d => { d.groups = [{ id: 'a', parentId: null, name: 'A', description: '', order: Infinity, manualLock: false, source: 'ai' }]; },
    d => { d.history = [{ kind: 'manual', revision: 1, priorState: {} }]; }];
  for (const corrupt of corruptions) { const doc = createWorkspace('w'); corrupt(doc); assert.throws(() => validateWorkspace(doc), errorCode('invalid-document')); }
  const ai = classify(createWorkspace('w')); ai.history[0].priorState.workspaceId = 'other';
  assert.throws(() => validateWorkspace(ai), errorCode('invalid-document'));
});

test('context validates time, membership, revision and ID factory', () => {
  const doc = createWorkspace('w');
  for (const patch of [{ now: -1 }, { now: NaN }, { expectedRevision: 0.5 }, { sessionIds: ['s1', 's1'] }, { sessionIds: ['constructor'] }, { idFactory: 1 }, { extra: true }])
    assert.throws(() => mutate(doc, { type: 'settings', patch: {} }, patch));
  let accessed = false;
  const ctx = { ...context(doc), get now() { accessed = true; return 0; } };
  assert.throws(() => mutateWorkspace(doc, { type: 'settings', patch: {} }, ctx));
  assert.equal(accessed, false);
});

test('default Unicode folding does not conflate dotless i with Latin i', () => {
  const doc = group(createWorkspace('w'), 'a', null, 'ı');
  assert.doesNotThrow(() => group(doc, 'b', null, 'i'));
});

test('history byte cap prunes old snapshots even before fifty entries', () => {
  let doc = createWorkspace('w');
  doc.groups = Array.from({ length: 200 }, (_, n) => ({ id: `g${n}`, parentId: null, name: `Group ${n}`, description: '界'.repeat(300), order: n, source: 'ai', manualLock: false }));
  doc = validateWorkspace(doc);
  for (let n = 0; n < 28; n++) doc = classify(doc, { endSeq: n });
  assert.ok(doc.history.length < 28 && doc.history.length > 0);
  assert.ok(Buffer.byteLength(JSON.stringify(doc.history)) <= 4 * 1024 * 1024);
  assert.equal(doc.history.at(-1).revision, doc.revision);
});

test('oversized history/documents fail closed instead of silently truncating corrupt stored data', () => {
  const doc = createWorkspace('w');
  doc.assignments = Object.fromEntries(Array.from({ length: 4500 }, (_, n) => [`s${n}`, { groupId: null, manualLock: false, order: n, source: 'ai', reason: '界'.repeat(2000) }]));
  assert.throws(() => validateWorkspace(doc), errorCode('invalid-document'));
  const history = classify(createWorkspace('w'));
  history.history = Array.from({ length: 51 }, () => history.history[0]);
  assert.throws(() => validateWorkspace(history), errorCode('invalid-document'));
});

test('undo refuses stale settings/group metadata/session locks even in structurally valid imported history', () => {
  for (const corrupt of [d => { d.settings.dailyLimit = 12; }, d => { d.groups[0].name = 'Manual edit'; }, d => { d.assignments.s1.manualLock = true; }]) {
    const doc = classify(group(createWorkspace('w'), 'a'), { targetGroupId: 'a' });
    corrupt(doc);
    assert.throws(() => mutate(doc, { type: 'undo', confirmed: true }), errorCode('undo-unavailable'));
  }
});

test('undo low-confidence processing still validates session membership', () => {
  const doc = classify(createWorkspace('w'), { confidence: 0.1 });
  assert.throws(() => mutate(doc, { type: 'undo', confirmed: true }, { sessionIds: [] }), errorCode('not-found'));
});

test('state byte cap guarantees even large accepted workspaces keep the latest undo point', () => {
  let doc = createWorkspace('w');
  doc.assignments = Object.fromEntries(Array.from({ length: 1200 }, (_, n) => [`s${n}`, { groupId: null, manualLock: false, order: n, source: 'ai', reason: 'r'.repeat(2000) }]));
  doc = validateWorkspace(doc);
  doc = classify(doc); doc = classify(doc);
  assert.equal(doc.history.length, 1);
  assert.equal(mutate(doc, { type: 'undo', confirmed: true }).revision, 3);
  const tooLarge = createWorkspace('w');
  tooLarge.assignments = Object.fromEntries(Array.from({ length: 1700 }, (_, n) => [`s${n}`, { groupId: null, manualLock: false, order: n, source: 'ai', reason: 'r'.repeat(2000) }]));
  assert.throws(() => validateWorkspace(tooLarge), errorCode('invalid-document'));
});
