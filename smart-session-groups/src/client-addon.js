// Public slot-ledger adapter. The official workspace plugin remains mounted.
// Every rendered alias owns its own declarations; no private renderer faces are borrowed.
export function installSmartSidebarAddon(ctx, React, SmartWorkspaceBrowser, api) {
  const slot = 'sidebar.workspaces';
  const alias = key => 'koishi.smartGroups.' + key;
  let closed = false, signature = [], releases = [], watches = [], updating = false;
  const releaseMirrors = () => { for (const release of releases.splice(0).reverse()) release(); };
  const releaseWatches = () => { for (const release of watches.splice(0)) release(); };
  const capture = entry => {
    const keys = new Set(), identities = [entry]; let count = 0;
    const visit = (source, sourceSlot, depth) => {
      if (++count > 1000 || depth > 16) throw new Error('Sidebar extension tree exceeds the supported limit');
      const children = [];
      for (const key of Object.keys(source.children ?? {})) {
        if (keys.has(key)) throw new Error('Duplicate sidebar child ownership');
        keys.add(key);
        const entries = ctx.slots.entries(key); identities.push(entries);
        children.push({ key, entries: entries.map(child => visit(child, key, depth + 1)) });
      }
      return { source, sourceSlot, children };
    };
    return { tree: visit(entry, slot, 0), keys, identities };
  };
  const mount = (tree, root = false) => {
    const { source, sourceSlot, children } = tree;
    const declarations = Object.fromEntries(Object.entries(source.children ?? {}).map(([key, spec]) => [alias(key), spec]));
    const options = {
      ...source.options,
      name: root ? slot : alias(sourceSlot),
      ...(root ? { priority: -100 } : {}),
      ...(source.store ? { store: source.store } : {}),
      ...(source.locale ? { locale: source.locale } : {}),
      ...(source.select ? { select: source.select } : {}),
      ...(Object.keys(declarations).length ? { children: declarations } : {}),
      ...(root ? { inject: (...args) => ({ ...(typeof source.inject === 'function' ? source.inject(...args) : source.inject ?? {}), smartGroupsApi: api }) }
        : source.inject ? { inject: source.inject } : {}),
    };
    const Component = root ? SmartWorkspaceBrowser : source.component;
    function AuthorizedSidebarOccurrence(props) {
      const next = { ...props };
      if (props.renderSlot) next.renderSlot = (key, ...args) => {
        if (!Object.hasOwn(source.children ?? {}, key)) throw new Error('Undeclared sidebar child: ' + key);
        return props.renderSlot(alias(key), ...args);
      };
      if (props.renderSlotChain) next.renderSlotChain = (key, ...args) => {
        if (!Object.hasOwn(source.children ?? {}, key)) throw new Error('Undeclared sidebar chain: ' + key);
        return props.renderSlotChain(alias(key), ...args);
      };
      return React.createElement(Component, next);
    }
    releases.push(ctx.slots.register(options, AuthorizedSidebarOccurrence));
    for (const { entries } of children) for (const child of entries) mount(child);
  };
  const sync = () => {
    if (closed || updating) return;
    updating = true;
    try {
      const original = ctx.slots.entries(slot).find(entry => entry.component?.name === 'WorkspaceBrowser' && entry.locale === 'workspace');
      if (!original) { signature = []; releaseWatches(); releaseMirrors(); return; }
      const snapshot = capture(original);
      if (signature.length === snapshot.identities.length && signature.every((entry, i) => entry === snapshot.identities[i])) return;
      signature = snapshot.identities;
      releaseWatches(); releaseMirrors();
      watches = [...snapshot.keys].map(key => ctx.slots.subscribe(key, sync));
      mount(snapshot.tree, true);
    } catch (error) {
      releaseMirrors();
      console.warn('Smart groups: retaining the native sidebar because its extension tree cannot be safely mirrored.', error.message);
    } finally { updating = false; }
  };
  const stop = ctx.slots.subscribe(slot, sync);
  sync();
  return () => { if (closed) return; closed = true; stop(); releaseWatches(); releaseMirrors(); };
}

/** Register in the existing Settings navigation; do not create a separate settings shell. */
export function installSmartGroupSettings(ctx, component, api) {
  return ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section', id: 'koishi-smart-session-groups', order: 21,
    label: () => '会话分组', inject: () => ({ smartGroupsApi: api })
  }, component));
}

/** Fresh creation uses the same Host-backed Session service as the native workspace
 * button, but deliberately omits its optional reusable-blank id. Existing drafts
 * and manually grouped blank sessions must not be moved by another group's plus. */
export function attachSmartGroupCreation(ctx, api) {
  const lifetime = new AbortController(), pending = new Set();
  const fail = (code, extra = {}) => { throw Object.assign(new Error(code), { code, ...extra }); };
  api.createInGroup = async (workspaceId, groupId) => {
    if (lifetime.signal.aborted) fail('closed');
    if (pending.has(workspaceId)) fail('session-create-pending');
    if (typeof ctx.sessions?.create !== 'function' || typeof ctx.uiWorkspace?.openSession !== 'function') fail('session-create-unavailable');
    pending.add(workspaceId);
    let sessionId, assigned = false, created = false;
    try {
      const before = await api('snapshot', { workspaceId }, lifetime.signal);
      if (!before.document.groups.some(group => group.id === groupId)) fail('group-not-found');
      lifetime.signal.throwIfAborted();
      sessionId = await ctx.sessions.create({ workspaceId });
      if (typeof sessionId !== 'string' || !sessionId || sessionId.length > 200) fail('session-create-unavailable');
      created = true;
      lifetime.signal.throwIfAborted();
      const latest = await api('snapshot', { workspaceId }, lifetime.signal);
      if (!latest.document.groups.some(group => group.id === groupId)) fail('group-not-found');
      lifetime.signal.throwIfAborted();
      await api('mutate', { workspaceId, expectedRevision: latest.document.revision,
        operation: { type: 'assign', sessionIds: [sessionId], groupId } }, lifetime.signal);
      assigned = true;
      lifetime.signal.throwIfAborted();
      ctx.uiWorkspace.openSession(sessionId);
      return { sessionId };
    } catch (error) {
      if (created && !lifetime.signal.aborted) {
        // Creation is not rolled back or retried if assignment races another edit.
        // Keep the new conversation reachable through the native navigation.
        if (!assigned) try { ctx.uiWorkspace.openSession(sessionId); } catch { /* keep the original outcome */ }
        fail(assigned ? 'created-session-open-failed' : 'created-session-not-grouped', { createdSessionId: sessionId });
      }
      throw error;
    } finally { pending.delete(workspaceId); }
  };
  return () => { lifetime.abort(); pending.clear(); delete api.createInGroup; };
}

/** One entry in the existing native workspace menu opens the inline manager.
 * Group commands stay in that manager; no plugin popup provider is installed. */
export function attachSmartGroupMenu(ctx, api) {
  const listeners = new Map(), pending = new Map();
  let closed = false;
  // Retain the mounted UI's lifecycle contract without storing unused menu state.
  api.setActionState = () => {};
  const emit = (workspaceId, action) => {
    for (const listener of listeners.get(workspaceId) ?? []) listener(action);
  };
  api.subscribeAction = (listener, workspaceId) => {
    if (closed) return () => {};
    const set = listeners.get(workspaceId) ?? new Set(); set.add(listener); listeners.set(workspaceId, set);
    const queued = pending.get(workspaceId); pending.delete(workspaceId);
    if (queued && Date.now() - queued.at < 10000) queueMicrotask(() => {
      if (!closed && set.has(listener)) listener(queued.action);
    });
    return () => { set.delete(listener); if (!set.size && listeners.get(workspaceId) === set) listeners.delete(workspaceId); };
  };
  const releaseWorkspace = ctx.contextMenus.register({
    id: 'workspace.koishi-smart-groups', target: 'workspace', order: 250,
    observe: () => [ctx.workspaces.list],
    resolve: ({ workspaceId }) => !closed && ctx.workspaces.list.getSnapshot().items.some(item => item.workspaceId === workspaceId) ? [{
      id: 'groups', label: '会话分组',
      run: () => {
        if (closed) return;
        const action = { workspaceId, action: 'workspace', command: 'manage' };
        if (listeners.has(workspaceId)) return emit(workspaceId, action);
        // Expand the existing workspace; deliver only after its inline UI mounts.
        if (typeof ctx.uiWorkspace?.view?.setGroupExpanded !== 'function') return;
        pending.delete(workspaceId); pending.set(workspaceId, { at: Date.now(), action });
        while (pending.size > 16) pending.delete(pending.keys().next().value);
        ctx.uiWorkspace.view.setGroupExpanded(workspaceId, true);
      }
    }] : []
  });
  // Native individual-session menus and their providers remain untouched.
  return () => {
    if (closed) return;
    closed = true; releaseWorkspace(); listeners.clear(); pending.clear(); delete api.subscribeAction; delete api.setActionState;
  };
}
