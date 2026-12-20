import { randomUUID } from 'node:crypto';
import { GroupingError, createWorkspace, validateWorkspace, mutateWorkspace, applyClassification } from './domain.js';

// Multiple wrappers around the same table must share the initialization/write
// chain. table.update itself remains the authoritative atomic revision check.
const tableQueues = new WeakMap();
const BAD_KEYS = new Set([...Object.getOwnPropertyNames(Object.prototype), 'prototype']);
function invalid(message) { throw new GroupingError('invalid-input', message); }
function copyRequest(input) {
  let nodes = 0; let chars = 0;
  const seen = new Set();
  function copy(value, depth = 0) {
    if (++nodes > 400000 || depth > 20) invalid('Request is too large or deeply nested');
    if (value === null || typeof value === 'boolean') return value;
    if (typeof value === 'string') { chars += value.length; if (chars > 8 * 1024 * 1024) invalid('Request too large'); return value; }
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value !== 'object' || seen.has(value)) invalid('Request must be acyclic JSON data');
    const array = Array.isArray(value); const proto = Object.getPrototypeOf(value);
    if (array ? proto !== Array.prototype : proto !== Object.prototype && proto !== null) invalid('Request must contain plain objects');
    const keys = Reflect.ownKeys(value);
    if (keys.length > 10001) invalid('Too many request fields');
    const result = array ? [] : {};
    seen.add(value);
    for (const key of keys) {
      if (typeof key !== 'string' || BAD_KEYS.has(key)) invalid('Unsafe request key');
      if (array && key === 'length') continue;
      if (array && (!/^(0|[1-9]\d*)$/.test(key) || Number(key) >= value.length)) invalid('Invalid array key');
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor.enumerable || !Object.hasOwn(descriptor, 'value')) invalid('Request accessors/non-enumerable fields are forbidden');
      chars += key.length; if (chars > 8 * 1024 * 1024) invalid('Request too large');
      result[key] = copy(descriptor.value, depth + 1);
    }
    if (array && keys.length !== value.length + 1) invalid('Sparse request array');
    seen.delete(value); return result;
  }
  return copy(input);
}

export class GroupStore {
  #table;
  #members;
  #membersNow;
  #now;
  #idFactory;
  #global;
  #queue;
  #closed = false;
  #pending = new Set();
  #closing;

  constructor(table, { workspaceMembers, workspaceMembersNow, now = Date.now, idFactory = randomUUID, globalSettings } = {}) {
    if (!table || !['get', 'put', 'update'].every(method => typeof table[method] === 'function')) invalid('A domain table with get/put/update is required');
    if (typeof workspaceMembers !== 'function' || typeof now !== 'function' || typeof idFactory !== 'function' || (workspaceMembersNow !== undefined && typeof workspaceMembersNow !== 'function')) invalid('Invalid store callbacks');
    this.#table = table; this.#members = workspaceMembers; this.#membersNow = workspaceMembersNow; this.#now = now; this.#idFactory = idFactory; this.#global = globalSettings;
    if (!tableQueues.has(table)) tableQueues.set(table, { tail: Promise.resolve() });
    this.#queue = tableQueues.get(table);
  }

  #enqueue(job) {
    if (this.#closed) return Promise.reject(new GroupingError('closed', 'Group store is closed'));
    const result = this.#queue.tail.then(job);
    this.#queue.tail = result.then(() => undefined, () => undefined);
    this.#pending.add(result);
    result.then(() => this.#pending.delete(result), () => this.#pending.delete(result));
    return result;
  }

  async #membership(workspaceId) {
    // createWorkspace validates the storage key before consulting the registry.
    createWorkspace(workspaceId);
    return this.#validateMembers(await this.#members(workspaceId));
  }

  #validateMembers(members) {
    if (members === null) throw new GroupingError('workspace-not-found', 'Workspace does not exist');
    const cloned = copyRequest(members);
    if (!Array.isArray(cloned) || cloned.length > 10000 || new Set(cloned).size !== cloned.length) invalid('Invalid workspace registry membership');
    for (const sessionId of cloned) createWorkspace(sessionId); // Same safe identifier grammar.
    return cloned;
  }

  #read(workspaceId, value) {
    const doc = validateWorkspace(value);
    if (doc.workspaceId !== workspaceId) throw new GroupingError('invalid-document', 'Workspace storage key does not match document');
    // Old enabled flags relied on a separate permission gate. Reset only the
    // validated copy (including undo snapshots), never rewrite data on open.
    for (const state of [doc, ...doc.history.map(entry => entry.priorState)]) {
      if (state.settings.autoScope !== 'completed-turn-v1') state.settings.enabled = false;
    }
    return doc;
  }

  async #initialize(workspaceId) {
    const existing = await this.#table.get(workspaceId);
    // undefined is the real table's only absent sentinel. null is corruption.
    if (existing !== undefined) return this.#read(workspaceId, existing);
    const doc = validateWorkspace(createWorkspace(workspaceId));
    await this.#table.put(workspaceId, structuredClone(doc));
    return doc;
  }

  snapshot(workspaceId) {
    return this.#enqueue(async () => {
      await this.#membership(workspaceId);
      const document = await this.#initialize(workspaceId);
      return this.#global ? this.#global.effective(document) : document;
    });
  }

  #change(workspaceId, expectedRevision, payload, reducer, guard) {
    let captured, configToken;
    try {
      createWorkspace(workspaceId);
      if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) invalid('expectedRevision must be a non-negative safe integer');
      if (guard !== undefined && typeof guard !== 'function') invalid('Commit guard must be a synchronous function');
      captured = copyRequest(payload);
      configToken = this.#global?.capture();
    } catch (error) { return Promise.reject(error); }
    const change = async () => {
      await this.#membership(workspaceId);
      await this.#initialize(workspaceId);
      // Refresh after initialization's durable await. The host rechecks model
      // fingerprints/idle state separately; membership is always obtained here.
      const sessionIds = await this.#membership(workspaceId);
      let committed;
      await this.#table.update(workspaceId, current => {
        this.#global?.assertCurrent(configToken);
        const raw = this.#read(workspaceId, current);
        const doc = this.#global ? this.#global.effective(raw, {forWrite:true}) : raw;
        if (doc.revision !== expectedRevision) throw new GroupingError('revision-conflict', 'Workspace revision changed; refresh before retrying');
        if (guard) {
          const checked = guard();
          if (checked && typeof checked.then === 'function') {
            Promise.resolve(checked).catch(() => {});
            invalid('Commit guard must not return a promise');
          }
        }
        // Production supplies the registry's synchronous view: async membership
        // alone cannot close a race while update waits on another domain write.
        let currentMembers = sessionIds;
        if (this.#membersNow) {
          const current = this.#membersNow(workspaceId);
          if (current && typeof current.then === 'function') {
            Promise.resolve(current).catch(() => {});
            invalid('workspaceMembersNow must not return a promise');
          }
          currentMembers = this.#validateMembers(current);
        }
        const next = reducer(doc, captured, { expectedRevision, sessionIds: currentMembers, now: this.#now(), idFactory: this.#idFactory });
        committed = this.#read(workspaceId, next);
        return structuredClone(committed);
      });
      // update may return void in adapters; never rely on its return value.
      if (!committed) throw new GroupingError('invalid-document', 'Table update did not invoke its updater');
      return this.#global ? this.#global.effective(structuredClone(committed)) : structuredClone(committed);
    };
    return this.#enqueue(() => this.#global ? this.#global.runWorkspaceWrite(change) : change());
  }

  mutate(workspaceId, expectedRevision, operation, { configRevision } = {}) {
    if (this.#global && operation?.type === 'settings') {
      let captured;
      try {
        captured = copyRequest(operation);
        if (!captured.patch || Object.keys(captured.patch).some(key=>key!=='enabled')) throw new GroupingError('global-settings-required','Global parameters must be changed in Settings');
        if (captured.patch.enabled === true) {
          const config = this.#global.capture({requireConfigured:true});
          if (!Number.isSafeInteger(configRevision) || configRevision < 0) invalid('configRevision is required when enabling automatic classification');
          if (config.revision !== configRevision) throw new GroupingError('global-settings-changed','Global settings changed; confirm the current model');
        }
      } catch (error) { return Promise.reject(error); }
      return this.#change(workspaceId, expectedRevision, captured, mutateWorkspace);
    }
    return this.#change(workspaceId, expectedRevision, operation, mutateWorkspace);
  }
  classify(workspaceId, expectedRevision, result, { guard } = {}) { return this.#change(workspaceId, expectedRevision, result, applyClassification, guard); }

  /** Server-held recommendations only: replay every successful item in ONE table update.
   * Allocated IDs and timestamps make preview and commit identical. A failure in
   * any reducer/guard leaves the entire durable document unchanged. */
  classifyBatch(workspaceId, expectedRevision, entries, { guard } = {}) {
    if (!Array.isArray(entries) || !entries.length || entries.length > 50) return Promise.reject(new GroupingError('invalid-input', 'Invalid batch size'));
    return this.#change(workspaceId, expectedRevision, entries, (document, captured, context) => {
      let next = document;
      const seen = new Set();
      for (const entry of captured) {
        if (seen.has(entry.result.sessionId)) invalid('Duplicate batch session');
        seen.add(entry.result.sessionId);
        if (!Array.isArray(entry.groupIds) || entry.result.confidence < next.settings.confidenceThreshold) invalid('Invalid staged recommendation');
        let index = 0;
        next = applyClassification(next, entry.result, { ...context, expectedRevision: next.revision, now: entry.at,
          idFactory: () => entry.groupIds[index++] });
        if (index !== entry.groupIds.length || next.assignments[entry.result.sessionId]?.groupId !== entry.toGroupId) invalid('Staged destination changed');
      }
      // One human confirmation is one durable revision and one undo operation.
      // Replay revisions/history are internal only; keep the domain's existing
      // classification history schema and its 50-entry / 4 MiB retention limits.
      const priorState = structuredClone(document); delete priorState.history;
      next.revision = document.revision + 1;
      next.history = [...document.history, { kind: 'classification', revision: next.revision, priorState }];
      while (next.history.length > 50 || new TextEncoder().encode(JSON.stringify(next.history)).length > 4 * 1024 * 1024) next.history.shift();
      return next;
    }, guard);
  }

  close() {
    if (!this.#closing) {
      this.#closed = true;
      this.#closing = Promise.allSettled([...this.#pending]).then(() => undefined);
    }
    // The injected table/adapter is owned and closed by the host, not this store.
    return this.#closing;
  }
}
