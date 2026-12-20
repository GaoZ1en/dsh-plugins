// Session selection has two owners: the Host's mainView and the visible Desk.
// Only commit a restore after the catalogs settle AND the main panel is visible.
// RC.1's ordered ids are the primary catalog. The controller also publishes
// locally addressable children in byId, without listing them in the sidebar.
function addressableSessions(list) {
  const ids = new Set(list.ids ?? [])
  for (const [id, row] of Object.entries(list.byId ?? {})) {
    if (row?.origin === 'subagent' && row.parentId && !row.removed) ids.add(id)
  }
  return [...ids]
}
export function denMainSession(list, ids = addressableSessions(list)) {
  return ids.find(id => (list.byId?.[id]?.retainedBy?.mainView ?? 0) > 0)
}

export function denReadLegacy(storage) {
  try {
    const current = storage?.getItem('dsh.tab.view.v2')
    const value = current == null ? { tabs: JSON.parse(storage?.getItem('dsh.tab.openSessions.v1') ?? '[]') } : JSON.parse(current)
    if (!Array.isArray(value?.tabs)) return undefined
    const known = new Set(value.tabs)
    const pinned = [...new Set((Array.isArray(value.pinned) ? value.pinned : []).filter(id => known.has(id)))]
    return [...pinned.map(id => ({ id, pinned: true })), ...[...known].filter(id => !pinned.includes(id)).map(id => ({ id }))]
  } catch { return undefined }
}

export function createDenNavigation({ store, sessionList, workspaceList, storage, uiWorkspace, webState,
  active, inMain, route, requestReveal, requestSheet, commandError, stopped }) {
  let previousHost, pendingHost, reopened, deferredBoard, freshDesk
  let wasVisible, observed = false, queued = false
  const hostSelected = () => denMainSession(sessionList.getSnapshot())
  function status() {
    const list = sessionList.getSnapshot(), workspaces = workspaceList.getSnapshot()
    const sessionIds = addressableSessions(list)
    return { ready: list.phase === 'ready' && Array.isArray(list.ids) && workspaces.phase === 'ready', sessionIds,
      archivedSessionIds: workspaces.archivedSessionIds ?? [], activeSessionId: denMainSession(list, sessionIds) }
  }
  const confirmed = (id, input) => input.ready && input.sessionIds.includes(id)
    && !input.archivedSessionIds.includes(id) && !!sessionList.getSnapshot().byId?.[id]

  function rememberHost(sessionId, boardId) {
    if (!sessionId || stopped()) return
    const input = status()
    if (!input.ready || !inMain()) { deferredBoard = boardId; return }
    deferredBoard = undefined
    if (!confirmed(sessionId, input) || input.activeSessionId === sessionId) return
    pendingHost = sessionId
    try { uiWorkspace.openSession(sessionId) } catch { pendingHost = undefined; commandError() }
  }
  function initialize(input, visible) {
    const web = webState(), pins = web.tabs.filter(tab => tab.pinned)
    store.init({ ...input, legacySessions: denReadLegacy(storage), legacyPins: pins,
      confirmedPinIds: web.pinCatalogReady ? pins.map(tab => tab.id) : undefined })
    previousHost = input.activeSessionId
    observed = input.ready || !!previousHost
    const { desk, board } = active()
    if (store.layoutSource === 'new' && !input.ready) freshDesk = desk
    if (!board) return
    requestReveal(desk.anchorId ?? board.id, true)
    if (store.layoutSource === 'saved' && board.kind === 'session') rememberHost(board.sessionId, board.id)
    if (board.kind === 'web' && visible) requestSheet(board.id, board.sheetId)
  }
  function synchronizeHost() {
    if (stopped()) return
    const input = status(), visible = inMain(), returning = visible && wasVisible === false
    wasVisible = visible
    if (!store.getSnapshot().ready) return initialize(input, visible)
    const seed = freshDesk && active().desk === freshDesk
    store.reconcile(input)
    if (freshDesk) freshDesk = seed ? active().desk : undefined
    // The first observed mainView is the baseline, not a sidebar click. Keep
    // that baseline while hidden so separate panel / selection events converge.
    if (!visible || !input.ready) {
      if (!observed && (input.ready || input.activeSessionId)) {
        previousHost = input.activeSessionId
        observed = true
      }
    } else {
      const next = input.activeSessionId
      const changed = observed && next && (next !== previousHost || next === reopened) && next !== pendingHost
      reopened = undefined
      const board = active().board
      const restore = deferredBoard && board?.id === deferredBoard && board.kind === 'session'
      if (next !== previousHost) pendingHost = undefined
      previousHost = next
      observed = true
      deferredBoard = freshDesk = undefined
      if (changed) route(next)
      else if (restore) rememberHost(board.sessionId, board.id)
      else if (seed && next) route(next)
    }
    if (returning) {
      const { board } = active()
      if (board?.kind === 'web') requestSheet(board.id, board.sheetId)
    }
  }
  // Host retain-new/release-old can temporarily overlap. Read the settled
  // selection once, after its matching panel change.
  function queueHostSync() {
    if (queued || stopped()) return
    queued = true
    queueMicrotask(() => { queued = false; synchronizeHost() })
  }
  function onSessionChange() {
    // replaceMain retains before releasing. A second click on the same Session
    // thus publishes 1 → 2 → 1 synchronously, with no change in the final id.
    // Capture that intent even if another update has already queued the sync.
    const count = previousHost && sessionList.getSnapshot().byId?.[previousHost]?.retainedBy?.mainView
    if (count > 1) reopened = previousHost
    queueHostSync()
  }
  function localFocus() { freshDesk = deferredBoard = reopened = undefined }
  function selectDesk() { localFocus(); pendingHost = undefined }
  return { hostSelected, status, confirmed, rememberHost, localFocus, selectDesk, synchronizeHost, queueHostSync, onSessionChange }
}
