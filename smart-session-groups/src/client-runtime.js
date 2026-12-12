// Pure/runtime helpers are inlined into the official factory by build-client.mjs.
export const SMART_GROUPS_MIME = 'application/x-dsh-smart-groups';

export function createSmartGroupsApi(connection) {
  return async (operation, payload, signal) => {
    // A mixed-generation page must not send classification to a pre-privacy Host.
    if (operation === 'classify' && !payload?.previewId) throw new Error('preview-expired');
    const result = await connection.rpc.call('/api', 'koishi.smartGroups.' + operation, payload, signal);
    if (!result || typeof result.ok !== 'boolean') throw new Error('Invalid grouping RPC response');
    if (!result.ok) {
      const error = new Error(result.error?.message || 'Grouping request failed');
      error.code = result.error?.code;
      throw error;
    }
    return result.value;
  };
}

// Each mounted workspace owns one serialized poller. No timer or request survives disposal.
export function createSmartWorkspaceController(api, workspaceId, timers = globalThis) {
  let state = { snapshot: null, error: '', busy: false, notice: '' };
  let active = false, generation = 0, timer, polling = null, pollError = '';
  const listeners = new Set(), requests = new Set();
  const publish = (patch) => { state = { ...state, ...patch }; for (const fn of listeners) fn(); };
  const request = async (operation, payload) => {
    const abort = new AbortController(); requests.add(abort);
    try { return await api(operation, operation === 'models' ? {} : { workspaceId, ...payload }, abort.signal); }
    finally { requests.delete(abort); }
  };
  const refresh = () => {
    if (!active) return Promise.resolve();
    if (polling) return polling;
    const epoch = generation;
    polling = request('snapshot', {}).then(snapshot => {
      if (active && generation === epoch) {
        const current = state.snapshot;
        // A poll may have started before a successful mutation. Never roll back its revision.
        publish({ ...(current && snapshot.document.revision < current.document.revision ? {} : { snapshot }),
          ...(pollError && state.error === pollError ? { error: '' } : {}) });
        pollError = '';
      }
      return snapshot;
    }).catch(error => {
      if (active && generation === epoch && error.name !== 'AbortError') { pollError = error.message; publish({ error: error.message }); }
    }).finally(() => {
      if (generation !== epoch) return;
      polling = null;
      if (active) { timers.clearTimeout(timer); timer = timers.setTimeout(refresh, 3000); }
    });
    return polling;
  };
  return {
    getSnapshot: () => state,
    subscribe: listener => { listeners.add(listener); return () => listeners.delete(listener); },
    start() { if (!active) { active = true; generation++; void refresh(); } },
    stop() {
      active = false; generation++; timers.clearTimeout(timer);
      for (const abort of requests) abort.abort(); requests.clear(); polling = null;
    },
    refresh,
    async execute(operation, payload = {}) {
      if (state.busy) throw new Error('A grouping operation is already in progress');
      const epoch = generation;
      publish({ busy: true, error: '', notice: '' });
      try {
        if (operation === 'mutate' || operation === 'applyBatch') {
          if (!state.snapshot) throw new Error('Wait for workspace groups to load');
          payload = { ...payload, expectedRevision: state.snapshot.document.revision };
        }
        const result = await request(operation, payload);
        if (active && generation === epoch) {
          // The next snapshot remains authoritative; never retry a conflicting write.
          if (result?.document && (!state.snapshot || result.document.revision >= state.snapshot.document.revision)) publish({ snapshot: { ...state.snapshot, document: result.document,
            ...(Number.isSafeInteger(result.configRevision) ? { configRevision: result.configRevision } : {}) } });
          if (operation === 'classify') publish({ notice: `正在为 ${result.queued} 个会话生成分组建议。` });
          if (operation === 'applyBatch') publish({ notice: '已应用确认的分组建议。' });
          if (operation === 'cancel') publish({ notice: '已停止后续整理。已完成的调用计入用量，已应用的调整保留。' });
        }
        return result;
      } catch (error) {
        if (active && generation === epoch && error.name !== 'AbortError') publish({ error: error.message });
        throw error;
      } finally {
        if (active && generation === epoch) {
          // Wait out an older poll before issuing a post-mutation refresh.
          if (polling) await polling;
          await refresh();
          if (active && generation === epoch) publish({ busy: false });
        }
      }
    }
  };
}

export function smartGroupTree(document, nodes, orderBy = 'manual') {
  const byId = new Map(document.groups.map(group => [group.id, { ...group, children: [], sessions: [], count: 0, running: 0 }]));
  const root = { id: null, children: [], sessions: [], count: 0, running: 0 };
  for (const group of byId.values()) (byId.get(group.parentId) || root).children.push(group);
  for (const node of nodes) (byId.get(document.assignments[node.id]?.groupId) || root).sessions.push(node);
  const index = new Map(nodes.map((node, i) => [node.id, i]));
  const reached = new Set();
  const visit = (group, depth, ancestors) => {
    if (depth > 3 || ancestors.has(group.id)) throw new Error('Invalid grouping tree');
    const seen = new Set(ancestors).add(group.id);
    if (group.id !== null) reached.add(group.id);
    group.children.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
    group.sessions.sort((a, b) => Number(Boolean(b.blank)) - Number(Boolean(a.blank)) || Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) ||
      (orderBy === 'manual' ? (document.assignments[a.id]?.order ?? index.get(a.id)) - (document.assignments[b.id]?.order ?? index.get(b.id)) : 0) || index.get(a.id) - index.get(b.id));
    group.count = group.sessions.length;
    group.running = group.sessions.filter(node => node.running).length;
    for (const child of group.children) { visit(child, depth + 1, seen); group.count += child.count; group.running += child.running; }
  };
  visit(root, 0, new Set());
  if (reached.size !== byId.size) throw new Error('Invalid grouping tree: unreachable groups');
  return root;
}

export function smartVisibleSessions(nodes, requested = 5, revealIds = []) {
  const minimum = 5;
  const prefix = Math.min(nodes.length, Math.max(minimum, Number.isSafeInteger(requested) ? requested : minimum));
  const reveal = new Set(revealIds.filter(Boolean).slice(0, 2));
  // Reveal the actual row, not every preceding row. A distant active session must
  // not silently turn a compact list into hundreds of rows.
  const rows = nodes.filter((node, index) => index < prefix || reveal.has(node.id));
  return { rows, hiddenCount: nodes.length - rows.length, count: rows.length, minimum,
    requested: prefix, canCollapse: prefix > minimum };
}

export function loadSmartViewState(workspaceId, storage) {
  try {
    storage ??= globalThis.localStorage;
    const raw = storage?.getItem('koishi.smartGroups.view.v1');
    if (!raw || raw.length > 131072) return { folded: {}, pages: {} };
    const all = JSON.parse(raw);
    const value = Object.hasOwn(all, workspaceId) ? all[workspaceId] : null;
    return cleanSmartViewState(value);
  } catch { return { folded: {}, pages: {} }; }
}

function cleanSmartViewState(value) {
  const result = { folded: {}, pages: {} };
  for (const kind of ['folded', 'pages']) {
    const source = value?.[kind];
    if (!source || typeof source !== 'object' || Array.isArray(source)) continue;
    for (const key of Object.keys(source).slice(0, 256)) {
      if (!key || key.length > 200 || ['__proto__', 'prototype', 'constructor'].includes(key)) continue;
      const item = source[key];
      if (kind === 'folded' ? typeof item === 'boolean' : Number.isSafeInteger(item) && item >= 5 && item <= 10000) result[kind][key] = item;
    }
  }
  return result;
}

export function saveSmartViewState(workspaceId, value, storage) {
  if (typeof workspaceId !== 'string' || !workspaceId || workspaceId.length > 200 || ['__proto__', 'prototype', 'constructor'].includes(workspaceId)) return;
  try {
    storage ??= globalThis.localStorage;
    const raw = storage?.getItem('koishi.smartGroups.view.v1');
    let previous;
    try { previous = raw && raw.length <= 131072 ? JSON.parse(raw) : {}; } catch { previous = {}; }
    const all = {};
    if (previous && typeof previous === 'object' && !Array.isArray(previous)) {
      for (const key of Object.keys(previous).filter(key => key !== workspaceId && !['__proto__', 'prototype', 'constructor'].includes(key)).slice(-63)) all[key] = cleanSmartViewState(previous[key]);
    }
    all[workspaceId] = cleanSmartViewState(value);
    // Drop oldest workspace preferences before exceeding a bounded local record.
    while (JSON.stringify(all).length > 131072 && Object.keys(all).length > 1) delete all[Object.keys(all)[0]];
    storage?.setItem('koishi.smartGroups.view.v1', JSON.stringify(all));
  } catch { /* Private mode, disabled storage and quota errors must not break the sidebar. */ }
}

export function smartGroupOptions(document) {
  const byId = new Map(document.groups.map(group => [group.id, group]));
  return document.groups.map(group => {
    const names = [group.name], visited = new Set([group.id]);
    let parent = byId.get(group.parentId);
    while (parent && !visited.has(parent.id)) { visited.add(parent.id); names.unshift(parent.name); parent = byId.get(parent.parentId); }
    return { id: group.id, label: names.join(' / '), depth: names.length };
  }).sort((a, b) => a.label.localeCompare(b.label));
}

export function smartDropOperation(raw, workspaceId, groupId, beforeSessionId = null, beforeGroupId = null) {
  let data;
  try { data = JSON.parse(raw); } catch { return null; }
  if (data?.workspaceId !== workspaceId) return null;
  if (data.kind === 'sessions' && Array.isArray(data.sessionIds) && data.sessionIds.length && data.sessionIds.every(id => typeof id === 'string')) {
    if (data.sessionIds.includes(beforeSessionId)) return null;
    return { type: 'assign', sessionIds: [...new Set(data.sessionIds)], groupId, beforeSessionId };
  }
  if (data.kind === 'group' && typeof data.groupId === 'string' && data.groupId !== groupId && data.groupId !== beforeGroupId)
    return { type: 'moveGroup', groupId: data.groupId, parentId: groupId, beforeGroupId };
  return null;
}

export function smartBatchRequest(preview, selected, maxCalls, includeGrouped = false) {
  const limit = Math.min(50, preview.limit, preview.count);
  if (!Number.isInteger(maxCalls) || maxCalls < 1 || maxCalls > limit) throw new Error(`本次可整理 1–${Math.max(0, limit)} 个会话`);
  if (!Array.isArray(selected) || typeof includeGrouped !== 'boolean') throw new Error('无效的选择范围');
  const allowed = new Set(preview.sessionIds);
  const sessionIds = [...new Set(selected)];
  if (!sessionIds.length) throw new Error('请至少选择一个可整理的会话');
  if (sessionIds.some(id => !allowed.has(id))) throw new Error('候选范围已变化，请重新选择');
  if (sessionIds.length > maxCalls) throw new Error('已选会话超过本次整理上限，请减少选择或提高上限');
  return { sessionIds, confirmed: true, maxCalls, includeGrouped,
    ...(preview.previewId ? { previewId: preview.previewId } : {}),
    ...(Number.isSafeInteger(preview.configRevision) && preview.configRevision >= 0 ? { configRevision: preview.configRevision } : {}) };

}
