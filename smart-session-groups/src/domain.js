// Pure workspace grouping rules. No host, persistence, clock, or model dependencies.
const DEFAULT_SETTINGS = Object.freeze({ enabled: false, provider: '', model: '', dailyLimit: 50,
  cooldownMs: 600000, maxContextChars: 16000, confidenceThreshold: 0.8, maxGroups: 200 });
const BAD_KEYS = new Set([...Object.getOwnPropertyNames(Object.prototype), 'prototype']);
const MAX_SESSIONS = 10000;
const MAX_GROUPS = 1000;
const MAX_DOCUMENT_BYTES = 8 * 1024 * 1024;
const MAX_STATE_BYTES = 3 * 1024 * 1024;
const MAX_HISTORY_BYTES = 4 * 1024 * 1024;
const STATE_KEYS = ['schemaVersion', 'workspaceId', 'revision', 'groups', 'assignments', 'processed', 'settings'];
const own = (object, key) => Object.hasOwn(object, key);

export class GroupingError extends Error {
  constructor(code, message) { super(message); this.name = 'GroupingError'; this.code = code; }
}
function fail(message, code = 'invalid-input') { throw new GroupingError(code, message); }
function assert(condition, message, code) { if (!condition) fail(message, code); }

// Reject non-JSON values, accessors, sparse arrays, polluted prototypes, excessive
// nesting/size and poison keys BEFORE cloning or indexing any untrusted input.
function jsonInput(value, maxBytes = MAX_DOCUMENT_BYTES) {
  const ancestors = new Set();
  let nodes = 0;
  let chars = 0;
  function visit(item, depth) {
    assert(++nodes <= 1000000 && depth <= 20, 'Input is too large or deeply nested');
    if (typeof item === 'string') { chars += item.length; assert(chars <= maxBytes, 'Input is too large'); return; }
    if (item === null || typeof item === 'boolean') return;
    if (typeof item === 'number') { assert(Number.isFinite(item), 'Numbers must be finite'); return; }
    assert(typeof item === 'object', 'Only JSON data is accepted');
    assert(!ancestors.has(item), 'Cyclic input is not accepted');
    const array = Array.isArray(item);
    const proto = Object.getPrototypeOf(item);
    assert(array ? proto === Array.prototype : proto === Object.prototype || proto === null, 'Non-plain object');
    ancestors.add(item);
    const keys = Reflect.ownKeys(item);
    assert(keys.length <= (array ? MAX_SESSIONS + 1 : MAX_SESSIONS), 'Too many entries');
    for (const key of keys) {
      assert(typeof key === 'string' && !BAD_KEYS.has(key), 'Unsafe property key');
      if (array && key === 'length') continue;
      if (array) assert(/^(0|[1-9]\d*)$/.test(key) && Number(key) < item.length, 'Invalid array property');
      chars += key.length;
      assert(chars <= maxBytes, 'Input is too large');
      const descriptor = Object.getOwnPropertyDescriptor(item, key);
      assert(descriptor.enumerable && own(descriptor, 'value'), 'Accessors/non-enumerable fields are not accepted');
      visit(descriptor.value, depth + 1);
    }
    if (array) assert(keys.length === item.length + 1, 'Sparse arrays are not accepted');
    ancestors.delete(item);
  }
  visit(value, 0);
  assert(new TextEncoder().encode(JSON.stringify(value)).length <= maxBytes, 'Input exceeds storage byte limit');
}
function object(value) { assert(value !== null && typeof value === 'object' && !Array.isArray(value), 'Expected object'); }
function fields(value, required, optional = []) {
  object(value);
  assert(required.every(key => own(value, key)), `Missing required fields: ${required.join(', ')}`);
  const allowed = new Set([...required, ...optional]);
  assert(Object.keys(value).every(key => allowed.has(key)), 'Unexpected field');
}
function text(value, max, nonempty = false) {
  assert(typeof value === 'string' && value.length <= max && (!nonempty || value.trim().length > 0), `Expected ${nonempty ? 'nonempty ' : ''}string of at most ${max} characters`);
  assert(!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value), 'Control characters are not accepted');
}
function id(value) {
  text(value, 256, true);
  assert(value.trim() === value && !BAD_KEYS.has(value) && !/[\r\n\t]/u.test(value), 'Unsafe or invalid identifier');
}
function nullableId(value) { if (value !== null) id(value); }
function integer(value, min = 0, max = Number.MAX_SAFE_INTEGER) { assert(Number.isSafeInteger(value) && value >= min && value <= max, 'Integer outside allowed range'); }
function boolean(value) { assert(typeof value === 'boolean', 'Expected boolean'); }
function source(value) { assert(value === 'manual' || value === 'ai', 'Invalid source'); }
function probability(value) { assert(typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1, 'Expected probability in [0,1]'); }
function nameKey(value) {
  // Per-code-point casing avoids contextual final-sigma rules and expands full
  // folds (sharp-s, Greek prosgegrammeni, etc.). Unicode default case folding
  // preserves dotless i and uses uppercase for Cherokee, unlike other scripts.
  return Array.from(value.normalize('NFKC').trim(), char => {
    const code = char.codePointAt(0);
    if ((code >= 0x13a0 && code <= 0x13fd) || (code >= 0xab70 && code <= 0xabbf)) return char.toUpperCase();
    return char === '\u0131' ? char : char.toLowerCase().toUpperCase().toLowerCase();
  }).join('');
}
function groupName(value) { text(value, 80, true); assert(nameKey(value).length > 0, 'Empty normalized group name'); }
function settings(value) {
  fields(value, Object.keys(DEFAULT_SETTINGS), ['autoScope']);
  if (own(value, 'autoScope')) assert(value.autoScope === 'completed-turn-v1', 'Invalid automatic grouping scope');
  boolean(value.enabled); text(value.provider, 200); text(value.model, 200);
  integer(value.dailyLimit, 1, 1000); integer(value.cooldownMs, 60000, 86400000);
  integer(value.maxContextChars, 1000, 24000); probability(value.confidenceThreshold);
  integer(value.maxGroups, 1, MAX_GROUPS);
  assert(!value.enabled || (value.provider.trim() && value.model.trim()), 'Enabling requires provider and model');
}
function validateState(doc) {
  assert(doc.schemaVersion === 1, 'Unsupported schema version'); id(doc.workspaceId); integer(doc.revision);
  settings(doc.settings);
  assert(Array.isArray(doc.groups) && doc.groups.length <= doc.settings.maxGroups, 'Too many groups');
  const groups = new Map(); const siblingNames = new Map();
  for (const group of doc.groups) {
    fields(group, ['id', 'parentId', 'name', 'description', 'order', 'manualLock', 'source']);
    id(group.id); nullableId(group.parentId); groupName(group.name); text(group.description, 300);
    integer(group.order); boolean(group.manualLock); source(group.source);
    assert(!groups.has(group.id), 'Duplicate group ID'); groups.set(group.id, group);
    const names = siblingNames.get(group.parentId) ?? new Set();
    assert(!names.has(nameKey(group.name)), 'Duplicate normalized sibling group name');
    names.add(nameKey(group.name)); siblingNames.set(group.parentId, names);
  }
  for (const group of groups.values()) {
    let current = group; const seen = new Set();
    while (current) {
      assert(!seen.has(current.id), 'Group cycle'); seen.add(current.id);
      assert(seen.size <= 3, 'Groups may be at most three levels deep');
      if (current.parentId === null) break;
      assert(groups.has(current.parentId), 'Missing parent group'); current = groups.get(current.parentId);
    }
  }
  object(doc.assignments); object(doc.processed);
  assert(Object.keys(doc.assignments).length <= MAX_SESSIONS && Object.keys(doc.processed).length <= MAX_SESSIONS, 'Too many sessions');
  for (const [sessionId, assignment] of Object.entries(doc.assignments)) {
    id(sessionId); fields(assignment, ['groupId', 'manualLock', 'order', 'source', 'reason']);
    nullableId(assignment.groupId); boolean(assignment.manualLock); integer(assignment.order);
    source(assignment.source); text(assignment.reason, 2000);
    assert(assignment.groupId === null || groups.has(assignment.groupId), 'Assignment references missing group');
  }
  for (const [sessionId, processed] of Object.entries(doc.processed)) {
    id(sessionId); fields(processed, ['fingerprint', 'endSeq', 'classifiedAt', 'status']);
    text(processed.fingerprint, 512, true); integer(processed.endSeq); integer(processed.classifiedAt);
    assert(['applied', 'needs-review'].includes(processed.status), 'Invalid processed status');
  }
  // Keep every individual snapshot smaller than the history budget: even the
  // largest accepted workspace retains at least the most recent AI undo point.
  const state = Object.fromEntries(STATE_KEYS.map(key => [key, doc[key]]));
  assert(new TextEncoder().encode(JSON.stringify(state)).length <= MAX_STATE_BYTES, 'Workspace state exceeds storage limit');
}

export function createWorkspace(workspaceId) {
  id(workspaceId);
  return { schemaVersion: 1, workspaceId, revision: 0, groups: [], assignments: {}, processed: {}, settings: { ...DEFAULT_SETTINGS }, history: [] };
}

export function validateWorkspace(doc) {
  try {
    jsonInput(doc); fields(doc, [...STATE_KEYS, 'history']); validateState(doc);
    assert(Array.isArray(doc.history) && doc.history.length <= 50, 'Invalid history length');
    let previousRevision = 0;
    for (const entry of doc.history) {
      fields(entry, ['kind', 'revision', 'priorState']);
      assert(entry.kind === 'classification', 'Invalid history kind'); integer(entry.revision, 1, doc.revision);
      assert(entry.revision > previousRevision, 'History revisions must increase'); previousRevision = entry.revision;
      fields(entry.priorState, STATE_KEYS); validateState(entry.priorState);
      assert(entry.priorState.workspaceId === doc.workspaceId && entry.priorState.revision === entry.revision - 1, 'Invalid history snapshot identity/revision');
    }
    assert(new TextEncoder().encode(JSON.stringify(doc.history)).length <= MAX_HISTORY_BYTES, 'History exceeds storage limit');
    return structuredClone(doc);
  } catch (error) {
    if (error instanceof GroupingError) throw new GroupingError('invalid-document', error.message);
    throw error;
  }
}
function contextFor(doc, context) {
  object(context);
  assert(Object.getPrototypeOf(context) === Object.prototype || Object.getPrototypeOf(context) === null, 'Context must be a plain object');
  for (const key of Reflect.ownKeys(context)) {
    assert(typeof key === 'string' && !BAD_KEYS.has(key), 'Unsafe context key');
    const descriptor = Object.getOwnPropertyDescriptor(context, key);
    assert(descriptor.enumerable && own(descriptor, 'value'), 'Context accessors/non-enumerable fields are forbidden');
  }
  fields(context, ['expectedRevision', 'sessionIds', 'now'], ['idFactory']);
  integer(context.expectedRevision); integer(context.now);
  if (own(context, 'idFactory')) assert(typeof context.idFactory === 'function', 'idFactory must be a function');
  jsonInput(context.sessionIds, 4 * 1024 * 1024);
  assert(Array.isArray(context.sessionIds) && context.sessionIds.length <= MAX_SESSIONS, 'Invalid membership list');
  const members = new Set();
  for (const sessionId of context.sessionIds) { id(sessionId); assert(!members.has(sessionId), 'Duplicate membership'); members.add(sessionId); }
  assert(context.expectedRevision === doc.revision, 'Workspace revision changed; refresh before retrying', 'revision-conflict');
  assert(doc.revision < Number.MAX_SAFE_INTEGER, 'Revision exhausted');
  return members;
}
function requireMembers(ids, members) {
  assert(Array.isArray(ids) && ids.length > 0 && ids.length <= MAX_SESSIONS, 'Select at least one session');
  const seen = new Set();
  for (const sessionId of ids) {
    id(sessionId); assert(!seen.has(sessionId), 'Duplicate selected session'); seen.add(sessionId);
    assert(members.has(sessionId), 'Session does not belong to workspace', 'not-found');
  }
}
function getGroup(doc, groupId) {
  id(groupId); const group = doc.groups.find(item => item.id === groupId);
  assert(group, 'Group not found', 'not-found'); return group;
}
function requireParent(doc, groupId) { nullableId(groupId); if (groupId !== null) getGroup(doc, groupId); }
function nextOrder(values) {
  const max = values.reduce((value, item) => Math.max(value, item.order), -1);
  assert(max < Number.MAX_SAFE_INTEGER, 'Ordering exhausted'); return max + 1;
}
function groupOrder(doc, parentId) { return nextOrder(doc.groups.filter(group => group.parentId === parentId)); }
function sessionOrder(doc, groupId) { return nextOrder(Object.values(doc.assignments).filter(item => item.groupId === groupId)); }
function newId(doc, context, requested) {
  let fallback = `group-${doc.revision + 1}`;
  for (let suffix = 1; doc.groups.some(group => group.id === fallback); suffix++) fallback = `group-${doc.revision + 1}-${suffix}`;
  const value = requested ?? (context.idFactory ? context.idFactory() : fallback);
  id(value);
  assert(!doc.groups.some(group => group.id === value), 'Duplicate group ID'); return value;
}
function ensureConfirmation(value) { assert(value === true, 'Explicit confirmation required', 'confirmation-required'); }
function finish(doc) { doc.revision += 1; return validateWorkspace(doc); }

export function mutateWorkspace(input, operation, context) {
  const doc = validateWorkspace(input); const members = contextFor(doc, context);
  jsonInput(operation, 4 * 1024 * 1024); object(operation); text(operation.type, 40, true);
  switch (operation.type) {
    case 'createGroup': {
      fields(operation, ['type', 'name', 'parentId'], ['description', 'id']);
      groupName(operation.name); requireParent(doc, operation.parentId);
      if (own(operation, 'id')) id(operation.id);
      if (own(operation, 'description')) text(operation.description, 300);
      doc.groups.push({ id: newId(doc, context, operation.id), parentId: operation.parentId, name: operation.name.trim(),
        description: operation.description ?? '', order: groupOrder(doc, operation.parentId), manualLock: true, source: 'manual' });
      break;
    }
    case 'renameGroup': {
      fields(operation, ['type', 'groupId', 'name']); groupName(operation.name);
      Object.assign(getGroup(doc, operation.groupId), { name: operation.name.trim(), manualLock: true, source: 'manual' }); break;
    }
    case 'moveGroup': {
      fields(operation, ['type', 'groupId', 'parentId'], ['beforeGroupId']);
      const group = getGroup(doc, operation.groupId); requireParent(doc, operation.parentId);
      let before;
      if (own(operation, 'beforeGroupId')) {
        nullableId(operation.beforeGroupId);
        if (operation.beforeGroupId !== null) {
          before = getGroup(doc, operation.beforeGroupId);
          assert(before.id !== group.id && before.parentId === operation.parentId, 'Ordering anchor must be a different sibling');
        }
      }
      Object.assign(group, { parentId: operation.parentId, manualLock: true, source: 'manual' });
      const siblings = doc.groups.filter(item => item.parentId === operation.parentId && item.id !== group.id).sort((a, b) => a.order - b.order);
      siblings.splice(before ? siblings.indexOf(before) : siblings.length, 0, group);
      siblings.forEach((item, index) => { item.order = index; }); break;
    }
    case 'dissolveGroup': {
      fields(operation, ['type', 'groupId', 'confirmed']); ensureConfirmation(operation.confirmed);
      const group = getGroup(doc, operation.groupId);
      const affectedSessions = Object.entries(doc.assignments).filter(([, item]) => item.groupId === group.id).map(([sessionId]) => sessionId);
      if (affectedSessions.length) requireMembers(affectedSessions, members);
      for (const child of doc.groups.filter(item => item.parentId === group.id)) {
        Object.assign(child, { parentId: group.parentId, order: groupOrder(doc, group.parentId), manualLock: true, source: 'manual' });
      }
      for (const assignment of Object.values(doc.assignments).filter(item => item.groupId === group.id)) {
        Object.assign(assignment, { groupId: group.parentId, order: sessionOrder(doc, group.parentId), manualLock: true, source: 'manual' });
      }
      doc.groups = doc.groups.filter(item => item.id !== group.id); break;
    }
    case 'assign': {
      fields(operation, ['type', 'sessionIds', 'groupId'], ['beforeSessionId']);
      requireMembers(operation.sessionIds, members); requireParent(doc, operation.groupId);
      let before;
      if (own(operation, 'beforeSessionId')) {
        nullableId(operation.beforeSessionId);
        if (operation.beforeSessionId !== null) {
          requireMembers([operation.beforeSessionId], members); before = operation.beforeSessionId;
          assert(!operation.sessionIds.includes(before) && doc.assignments[before]?.groupId === operation.groupId, 'Ordering anchor must be a different assigned sibling');
        }
      }
      const moved = new Set(operation.sessionIds);
      const siblings = Object.entries(doc.assignments).filter(([key, item]) => item.groupId === operation.groupId && !moved.has(key)).sort((a, b) => a[1].order - b[1].order).map(([key]) => key);
      for (const sessionId of operation.sessionIds) doc.assignments[sessionId] = { groupId: operation.groupId, manualLock: true, order: 0, source: 'manual', reason: '' };
      siblings.splice(before ? siblings.indexOf(before) : siblings.length, 0, ...operation.sessionIds);
      siblings.forEach((sessionId, index) => { doc.assignments[sessionId].order = index; }); break;
    }
    case 'unlockSessions':
    case 'lockSessions': {
      fields(operation, ['type', 'sessionIds'], operation.type === 'unlockSessions' ? ['confirmed'] : []);
      requireMembers(operation.sessionIds, members);
      if (own(operation, 'confirmed')) boolean(operation.confirmed);
      if (operation.type === 'unlockSessions' && operation.sessionIds.length > 1) ensureConfirmation(operation.confirmed);
      for (const sessionId of operation.sessionIds) {
        const assignment = doc.assignments[sessionId] ?? { groupId: null, manualLock: false, order: sessionOrder(doc, null), source: 'manual', reason: '' };
        assignment.manualLock = operation.type === 'lockSessions'; assignment.source = 'manual'; doc.assignments[sessionId] = assignment;
      }
      break;
    }
    case 'lockGroup':
    case 'unlockGroup': {
      fields(operation, ['type', 'groupId']); const group = getGroup(doc, operation.groupId);
      group.manualLock = operation.type === 'lockGroup'; group.source = 'manual'; break;
    }
    case 'settings': {
      fields(operation, ['type', 'patch']); fields(operation.patch, [], Object.keys(DEFAULT_SETTINGS));
      doc.settings = { ...doc.settings, ...operation.patch };
      if (operation.patch.enabled === true) doc.settings.autoScope = 'completed-turn-v1';
      if (operation.patch.enabled === false) delete doc.settings.autoScope;
      settings(doc.settings); break;
    }
    case 'undo': {
      fields(operation, ['type', 'confirmed']); ensureConfirmation(operation.confirmed);
      const latest = doc.history.at(-1);
      assert(latest && latest.revision === doc.revision, 'No immediately preceding automatic change to undo', 'undo-unavailable');
      // Revision checks are authoritative for normal writes. These additional
      // invariants fail closed if an imported/corrupt snapshot claims that an
      // automatic operation changed settings or manual metadata/locks.
      const equal = (left, right) => JSON.stringify(left) === JSON.stringify(right);
      assert(equal(latest.priorState.settings, doc.settings), 'Undo would restore stale settings', 'undo-unavailable');
      for (const group of latest.priorState.groups) assert(equal(group, doc.groups.find(item => item.id === group.id)), 'Undo would restore stale group metadata', 'undo-unavailable');
      for (const [sessionId, assignment] of Object.entries(doc.assignments)) {
        if (assignment.manualLock || latest.priorState.assignments[sessionId]?.manualLock) assert(equal(assignment, latest.priorState.assignments[sessionId]), 'Undo would restore stale session locks', 'undo-unavailable');
      }
      const restored = { ...structuredClone(latest.priorState), revision: doc.revision, history: doc.history.slice(0, -1) };
      // Do not revive arrangements for sessions which have since left the workspace.
      for (const map of ['assignments', 'processed']) {
        for (const sessionId of new Set([...Object.keys(restored[map]), ...Object.keys(doc[map])])) {
          if (!members.has(sessionId)) {
            assert(JSON.stringify(restored[map][sessionId]) === JSON.stringify(doc[map][sessionId]), 'Undo references a session no longer in workspace', 'not-found');
          }
        }
      }
      return finish(restored);
    }
    default: fail('Unknown operation');
  }
  return finish(doc);
}

export function applyClassification(input, result, context) {
  const doc = validateWorkspace(input); const members = contextFor(doc, context);
  jsonInput(result, 1024 * 1024);
  fields(result, ['sessionId', 'targetGroupId', 'newGroups', 'confidence', 'reason', 'fingerprint', 'endSeq']);
  requireMembers([result.sessionId], members); nullableId(result.targetGroupId);
  probability(result.confidence); text(result.reason, 2000); text(result.fingerprint, 512, true); integer(result.endSeq);
  assert(Array.isArray(result.newGroups) && result.newGroups.length <= MAX_GROUPS, 'Too many proposed groups');
  assert(!doc.assignments[result.sessionId]?.manualLock, 'Session is manually locked', 'session-locked');
  const temporary = new Map();
  for (const group of result.newGroups) {
    fields(group, ['id', 'parentId', 'name', 'description']); id(group.id); nullableId(group.parentId); groupName(group.name); text(group.description, 300);
    assert(!temporary.has(group.id) && !doc.groups.some(item => item.id === group.id), 'Duplicate proposed group ID');
    temporary.set(group.id, group);
  }
  const known = new Set([...doc.groups.map(group => group.id), ...temporary.keys()]);
  assert(result.targetGroupId === null || known.has(result.targetGroupId), 'Unknown target group', 'not-found');
  for (const group of temporary.values()) assert(group.parentId === null || known.has(group.parentId), 'Unknown proposed parent', 'not-found');
  // Validate the entire proposal even when confidence is low, but do not persist
  // its groups or assignment until the threshold is met.
  const proposed = structuredClone(doc);
  for (const group of temporary.values()) proposed.groups.push({ ...group, name: group.name.trim(), order: groupOrder(proposed, group.parentId), manualLock: false, source: 'ai' });
  validateWorkspace(proposed);
  const priorState = structuredClone(doc); delete priorState.history;
  if (result.confidence >= doc.settings.confidenceThreshold) {
    const mapped = new Map();
    const used = new Set(doc.groups.map(group => group.id));
    for (const tempId of temporary.keys()) {
      const generated = context.idFactory ? context.idFactory() : tempId; id(generated);
      assert(!used.has(generated), 'Generated group ID collision'); used.add(generated); mapped.set(tempId, generated);
    }
    for (const group of temporary.values()) {
      const parentId = mapped.get(group.parentId) ?? group.parentId;
      doc.groups.push({ ...group, id: mapped.get(group.id), parentId, name: group.name.trim(), order: groupOrder(doc, parentId), manualLock: false, source: 'ai' });
    }
    const groupId = mapped.get(result.targetGroupId) ?? result.targetGroupId;
    const previous = doc.assignments[result.sessionId];
    doc.assignments[result.sessionId] = { groupId, manualLock: false,
      order: previous?.groupId === groupId ? previous.order : sessionOrder(doc, groupId), source: 'ai', reason: result.reason };
  }
  doc.processed[result.sessionId] = { fingerprint: result.fingerprint, endSeq: result.endSeq, classifiedAt: context.now,
    status: result.confidence >= doc.settings.confidenceThreshold ? 'applied' : 'needs-review' };
  doc.history.push({ kind: 'classification', revision: doc.revision + 1, priorState });
  while (doc.history.length > 50 || new TextEncoder().encode(JSON.stringify(doc.history)).length > MAX_HISTORY_BYTES) doc.history.shift();
  return finish(doc);
}
