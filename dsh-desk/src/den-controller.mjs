import { DEN_DEFAULT_BOARD_WIDTH, denActiveFileSheet, denFileSheets } from './den-state.mjs'
import { denSheetCoreId } from './den-web.mjs'
import { denFileMeta, denFileType } from './den-file-model.mjs'
import { createDenFilePicks } from './den-file-picks.mjs'
import { createDenFileCoordinator, denFileCatalog } from './den-file-catalog.mjs'
import { denCanEditBlankSession } from './den-tools.mjs'
import { denTerminalLinkUrl } from './den-terminal-body.mjs'

// The desk ledger owns presentation, never the Host's processes or Session data.
export function createDenSignal(initial) {
  const listeners = new Set()
  let value = initial
  return {
    getSnapshot: () => value,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) },
    set(next) { if (Object.is(next, value)) return; value = next; for (const fn of [...listeners]) fn() },
  }
}

export function denLocate(state, id) {
  for (const desk of state.desks) {
    const index = desk.boards.findIndex(board => board.id === id)
    if (index !== -1) return { desk, board: desk.boards[index], index }
  }
  return null
}

export function denActive(state) {
  const desk = state.desks.find(item => item.id === state.activeDeskId)
  if (!desk) return { desk: null, board: null, index: -1 }
  const index = desk.boards.findIndex(item => item.id === desk.activeBoardId)
  return { desk, board: desk.boards[index] ?? null, index }
}

export function denReadingPDFBoard(board) {
  return denActiveFileSheet(board)?.file.type === 'pdf'
    && (board.kind === 'web' || denFileSheets(board).every(sheet => sheet.file.type === 'pdf'))
}

// Disk access is lazy for background Sheets: only the selected file in each
// board of the current Desk is eligible on startup. The full ledger keeps all
// file runtime records and reading positions alive until actual close.
export function denFileRuntimeBoards(state, selectedOnly = false) {
  const { files, selected } = denFileCatalog(state)
  return selectedOnly ? selected : files
}

export function denMainSession(list) {
  return list.ids?.find(id => (list.byId?.[id]?.retainedBy?.mainView ?? 0) > 0)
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

export const DEN_RAIL_GAP = 12

export function denPaneWidth(viewport, saved) {
  if (!Number.isFinite(viewport)) return 0
  const available = Math.max(0, viewport - 2 * DEN_RAIL_GAP)
  if (viewport < 620) return available
  // Keep the same default half-width when adding a third or later board.
  if (saved === undefined) return Math.floor((available - DEN_RAIL_GAP) * DEN_DEFAULT_BOARD_WIDTH)
  return Math.min(available, Math.max(320, Math.round(available * saved)))
}

// Reveal only the clipped edge. Restoring a Desk can seek its saved leading
// card, but never past the natural end of the rail just to left-align it.
export function denScrollLeft({ current, viewportLeft, viewportWidth, paneLeft, paneRight, limit, restore = false }) {
  const left = viewportLeft + DEN_RAIL_GAP
  const right = viewportLeft + viewportWidth - DEN_RAIL_GAP
  const startDelta = paneLeft - left
  const endDelta = paneRight - right
  const tooWide = paneRight - paneLeft > right - left + 1
  const delta = restore || tooWide || startDelta < -1 ? startDelta : endDelta > 1 ? endDelta : 0
  return Math.max(0, Math.min(limit, current + delta))
}

export function createDenActions({ store, workspace, terminalRuntime, fileRuntime, fileCoordinator = fileRuntime && createDenFileCoordinator({ runtime: fileRuntime }), sessionList, workspaceList, uiWorkspace, layout, storage, readBoundSession, readBoundInput, createWorkspaceSession, selectSessionPreset }) {
  const read = store.getSnapshot
  const modal = createDenSignal(null)
  const notice = createDenSignal(null)
  const reveal = createDenSignal(null)
  const webState = workspace.getSnapshot
  const hostSelected = () => denMainSession(sessionList.getSnapshot())
  const currentPanel = () => layout.panelInfo.getSnapshot().activePanelId
  const inMain = () => currentPanel() === null
  const ensureMain = () => { if (!inMain()) layout.selectPanel(null) }
  const commandError = () => notice.set('failed')
  let savingNotice = null
  const fileStillSaving = () => {
    notice.set('fileSaving')
    clearTimeout(savingNotice)
    savingNotice = setTimeout(() => {
      savingNotice = null
      if (notice.getSnapshot() === 'fileSaving') notice.set(null)
    }, 1500)
    return false
  }
  let disposed = false
  let previousHost
  let previousPanel
  let hostObserved = false
  let deferredBoard = null, freshDesk = null
  const terminalStarts = new Map()
  const terminalCloses = new Map()
  let pendingHost = null
  let launchEpoch = 0
  const blankChanges = new Set()
  let rendering = false
  let revealSeq = 0
  const actualSheet = (board, id = board?.sheetId) => board?.kind === 'web' ? board.sheets.find(item => item.id === id) : undefined
  const locateSession = id => read().desks.flatMap(desk => desk.boards).find(board => board.kind === 'session' && board.sessionId === id)
  const deskOf = () => denActive(read()).desk
  const target = id => denLocate(read(), id)?.board
  const paneTarget = id => {
    const found = denLocate(read(), id)
    return found?.desk.id === read().activeDeskId && ['file', 'web'].includes(found.board.kind) ? found.board : null
  }
  const defaultFileBoard = type => {
    if (type !== 'pdf') return undefined
    const { board } = denActive(read())
    return denReadingPDFBoard(board) || board?.kind === 'web' && board.activeSheetKind !== 'file' ? board.id : undefined
  }
  const requestReveal = (id, immediate = false) => { if (id) reveal.set({ id, immediate, seq: ++revealSeq }) }
  const confirmed = (sessionId, input) => input.ready && input.sessionIds.includes(sessionId)
    && !input.archivedSessionIds.includes(sessionId) && !!sessionList.getSnapshot().byId?.[sessionId]
  const rememberHost = (sessionId, boardId) => {
    if (!sessionId || disposed) return
    const input = status()
    if (!input.ready) { deferredBoard = boardId; return }
    if (!confirmed(sessionId, input) || (input.activeSessionId === sessionId && inMain())) return
    pendingHost = { sessionId, boardId }
    try { uiWorkspace.openSession(sessionId) } catch { pendingHost = null; commandError() }
  }
  const locateOrInsert = (sessionId, deskId = deskOf()?.id) => {
    if (!deskId || !confirmed(sessionId, status())) return null
    const old = locateSession(sessionId)
    const desk = read().desks.find(item => item.id === deskId)
    const index = desk?.boards.findIndex(item => item.id === desk.activeBoardId) ?? -1
    return old?.id ?? store.insertBoard(deskId, { kind: 'session', sessionId }, index < 0 ? undefined : index + 1)
  }
  const focus = (id, { pan = true, requestPin = true, host = true, immediate = false } = {}) => {
    const location = denLocate(read(), id)
    if (!location) return false
    const { desk, board } = location
    freshDesk = null // Explicit focus supersedes a pending first-run Host selection.
    const active = denActive(read())
    if (active.desk?.id !== desk.id || active.board?.id !== id) {
      store.focusBoard(id)
      if (denActive(read()).board?.id !== id) return false
    }
    if (pan) requestReveal(id, immediate || active.desk?.id !== desk.id)
    if (board.kind === 'session' && host) rememberHost(board.sessionId, id)
    if (board.kind === 'web' && requestPin && inMain()) requestSheet(board.id, board.sheetId)
    return true
  }
  function requestSheet(boardId, sheetId) {
    const { board } = denActive(read())
    if (disposed || !inMain() || board?.kind !== 'web' || board.id !== boardId || board.activeSheetKind === 'file' || board.sheetId !== sheetId) return false
    const sheet = actualSheet(board, sheetId)
    if (!sheet) return false
    const id = denSheetCoreId(sheet)
    try {
      if (!sheet.pinId) workspace.restoreSheet(id, sheet.url ?? '')
      workspace.requestSheet(id)
      return true
    } catch { commandError(); return false }
  }
  const routeSession = (id, deskId, host = true) => {
    if (disposed) return false
    const boardId = locateOrInsert(id, deskId)
    if (!boardId) return false
    ensureMain()
    focus(boardId, { host })
    return true
  }
  const status = () => {
    const list = sessionList.getSnapshot()
    const workspaces = workspaceList.getSnapshot()
    return { ready: list.phase === 'ready' && Array.isArray(list.ids) && workspaces.phase === 'ready', sessionIds: list.ids,
      archivedSessionIds: workspaces.archivedSessionIds ?? [], activeSessionId: hostSelected() }
  }
  function synchronizeHost() {
    if (disposed || rendering) return
    const input = status()
    rendering = true
    try {
      const panel = currentPanel()
      const returningToMain = previousPanel != null && panel === null
      previousPanel = panel
      if (!read().ready) {
        const web = webState(), pins = web.tabs.filter(tab => tab.pinned)
        store.init({ ...input, legacySessions: denReadLegacy(storage), legacyPins: pins,
          confirmedPinIds: web.pinCatalogReady ? pins.map(tab => tab.id) : undefined })
        previousHost = input.activeSessionId
        hostObserved = input.ready
        const { desk, board: active } = denActive(read())
        // On first migration the Host's main Session may arrive after local
        // startup. Only seed an untouched Desk, never replace newer local work.
        if (store.layoutSource === 'new' && !input.ready) freshDesk = desk
        if (active) {
          requestReveal(desk.anchorId ?? active.id, true)
          if (store.layoutSource === 'saved' && active.kind === 'session') rememberHost(active.sessionId, active.id)
          if (active.kind === 'web' && panel === null) requestSheet(active.id, active.sheetId)
        }
        return
      }
      const seedMain = freshDesk && deskOf() === freshDesk
      store.reconcile(input)
      if (input.ready && (!hostObserved || deferredBoard)) {
        const active = denActive(read()).board
        previousHost = input.activeSessionId
        hostObserved = true
        if (panel === null && deferredBoard && active?.id === deferredBoard && active.kind === 'session') rememberHost(active.sessionId, active.id)
        else if (seedMain && previousHost && panel === null) routeSession(previousHost, undefined, false)
        deferredBoard = freshDesk = null
      } else if (input.ready && input.activeSessionId !== previousHost) {
        previousHost = input.activeSessionId
        const expected = pendingHost?.sessionId === previousHost
        pendingHost = null
        // An official selection initiated by the sidebar or an external open
        // owns the navigation only once the main panel is visible.
        if (!expected && previousHost && panel === null) routeSession(previousHost, undefined, false)
      }
      if (returningToMain) {
        const active = denActive(read()).board
        if (active?.kind === 'web') requestSheet(active.id, active.sheetId)
      }
    } finally { rendering = false }
  }
  const coreIds = new Set()
  let terminalBoards = []
  function synchronizeRecords() {
    if (disposed) return
    const ids = new Set()
    const terminals = []
    fileCoordinator?.sync(read())
    for (const desk of read().desks) for (const board of desk.boards) {
      if (board.kind === 'terminal') terminals.push(board)
      if (board.kind !== 'web') continue
      for (const sheet of board.sheets) {
        if (sheet.pinId) continue
        const id = denSheetCoreId(sheet)
        ids.add(id)
        if (!coreIds.has(id)) {
          try { workspace.restoreSheet(id, sheet.url ?? '') } catch { commandError() }
        }
      }
    }
    for (const id of coreIds) if (!ids.has(id) && !webState().tabs.some(tab => tab.id === id && tab.pinned)) {
      void workspace.close(id).catch(() => {})
    }
    coreIds.clear(); for (const id of ids) coreIds.add(id)
    if (terminals.length !== terminalBoards.length || terminals.some((board, index) => board !== terminalBoards[index])) {
      terminalBoards = terminals
      terminalRuntime?.syncBoards(terminals)
    }
  }
  // The Host can emit temporary overlap during retain-new/release-old. Route
  // only the settled selection, and after its matching panel update.
  let queuedSync = false
  function queueHostSync() {
    if (queuedSync || disposed) return
    queuedSync = true
    queueMicrotask(() => { queuedSync = false; synchronizeHost() })
  }
  const unsubscribe = [sessionList.subscribe(queueHostSync), workspaceList.subscribe(queueHostSync), store.subscribe(synchronizeRecords),
    layout.panelInfo.subscribe(() => {
      if (!inMain()) modal.set(null)
      queueHostSync()
    })]
  synchronizeHost()
  synchronizeRecords()

  const appendBoard = payload => {
    const { desk, index } = denActive(read())
    if (!desk) return null
    const id = store.insertBoard(desk.id, payload, index < 0 ? undefined : index + 1)
    if (id) focus(id)
    else commandError()
    return id
  }
  function openSheet(boardId, value = '') {
    const url = value.trim() ? workspace.inputUrl(value) : undefined
    const id = store.insertSheet(boardId, { url })
    if (!id) { commandError(); return null }
    selectSheet(boardId, id)
    return id
  }
  function selectSheet(boardId, sheetId) {
    if (!actualSheet(target(boardId), sheetId)) return false
    store.selectSheet(boardId, sheetId)
    if (target(boardId)?.sheetId !== sheetId) return false
    focus(boardId, { pan: false, requestPin: false, host: false })
    return requestSheet(boardId, sheetId)
  }
  function removeBoard(id, exited) {
    const wasActive = denActive(read()).board?.id === id
    if (!(exited ? store.removeExitedTerminal(id, exited.sessionId, exited.terminalId) : store.closeBoard(id))) { commandError(); return false }
    if (wasActive && inMain()) {
      const next = denActive(read()).board
      if (next) focus(next.id, { immediate: true })
    }
    return true
  }
  const fileRecord = sheet => fileRuntime?.view({ id: sheet.id, kind: 'file', file: sheet.file })?.getSnapshot()
  const filePicks = createDenFilePicks({ runtime: fileRuntime,
    sheets(id, visibleOnly) {
      const found = denLocate(read(), id)
      return visibleOnly && found?.desk.id !== read().activeDeskId ? [] : denFileSheets(found?.board)
    },
    canOpenInBoard: id => paneTarget(id) !== null,
    openSheet: (file, id) => actions.openFile(file, id ?? null),
    selectSheet: (id, sheetId, pan) => actions.selectFileSheet(id, sheetId, pan),
    register: (id, sheetId, file) => store.updateFilePath(id, file.path, file.name, file.type, sheetId),
  })
  function closeFileBoard(id, discard = false) {
    const board = target(id)
    if (disposed || !['file', 'web'].includes(board?.kind) || board.pinned || board.sheets?.some(sheet => sheet.pinId)) return false
    const blocked = denFileSheets(board).filter(sheet => fileRuntime?.canClose(sheet.id) === false).map(fileRecord)
    if (!blocked.length) return removeBoard(id)
    if (blocked.some(state => state?.saving)) return fileStillSaving()
    if (blocked.some(state => !state?.dirty)) return false
    if (discard === true) return removeBoard(id)
    modal.set({ kind: 'closeFile', id })
    return false
  }
  function closeFileSheet(id, sheetId, discard = false) {
    const board = target(id)
    if (disposed || !['file', 'web'].includes(board?.kind)) return false
    const entries = denFileSheets(board)
    const sheet = entries.find(entry => entry.id === sheetId)
    if (!sheet) return false
    if (entries.length === 1 && board.kind === 'file') return closeFileBoard(id, discard)
    if (fileRuntime?.canClose(sheet.id) === false) {
      const state = fileRecord(sheet)
      if (state?.saving) return fileStillSaving()
      if (!state?.dirty) return false
      if (!discard) { modal.set({ kind: 'closeFile', id, sheetId }); return false }
    }
    if (!store.closeFileSheet(id, sheetId)) return false
    if (board.activeSheetKind === 'file' && board.fileId === sheetId) {
      const next = target(id)
      if (next?.kind === 'web' && next.activeSheetKind !== 'file') requestSheet(id, next.sheetId)
    }
    return true
  }
  function closeBoard(id) {
    const board = target(id)
    if (disposed || !board || board.pinned || (board.kind === 'web' && board.sheets.some(sheet => sheet.pinId))) return false
    if (denFileSheets(board).length) return closeFileBoard(id)
    if (board.kind !== 'terminal') return removeBoard(id)
    if (!terminalRuntime) return (board.terminalId || board.terminalAttemptId) ? false : removeBoard(id)
    if (terminalCloses.has(id)) return terminalCloses.get(id)
    const op = Promise.resolve().then(async () => {
      await terminalRuntime.close(board)
      const live = target(id)
      if (disposed || live?.kind !== 'terminal' || live.sessionId !== board.sessionId
        || (live.terminalId ?? live.terminalAttemptId ?? null) !== (board.terminalId ?? board.terminalAttemptId ?? null)) return false
      return removeBoard(id)
    }).catch(() => { if (!disposed) commandError(); return false })
      .finally(() => { if (terminalCloses.get(id) === op) terminalCloses.delete(id) })
    terminalCloses.set(id, op)
    return op
  }
  function canStartTerminal(sessionId) {
    const list = sessionList.getSnapshot()
    const row = list.byId?.[sessionId]
    return !disposed && terminalRuntime && typeof sessionId === 'string' && !sessionId.startsWith('web:')
      && confirmed(sessionId, status()) && row.origin !== 'subagent' && row.removed !== true
  }
  function startTerminal(id) {
    const board = target(id)
    if (board?.kind !== 'terminal' || !canStartTerminal(board.sessionId) || board.terminalId || terminalCloses.has(id)) return false
    if (terminalStarts.has(id)) return terminalStarts.get(id)
    const op = Promise.resolve().then(async () => {
      // Do not even submit a create when the board was closed in the same turn.
      const current = target(id)
      if (!canStartTerminal(board.sessionId) || current?.kind !== 'terminal' || current.sessionId !== board.sessionId
        || current.terminalId || terminalCloses.has(id)) return false
      const update = await terminalRuntime.create(current, attemptId => store.reserveTerminalAttempt(id, board.sessionId, attemptId))
      const live = target(id)
      if (disposed || terminalCloses.has(id) || live?.kind !== 'terminal' || live.sessionId !== board.sessionId || live.terminalId) return false
      return store.updateTerminal(id, update)
    }).catch(() => { if (!disposed && !terminalCloses.has(id)) commandError(); return false })
      .finally(() => { if (terminalStarts.get(id) === op) terminalStarts.delete(id) })
    terminalStarts.set(id, op)
    return op
  }
  function openDesk(id) {
    if (!store.selectDesk(id) && read().activeDeskId !== id) return false
    freshDesk = null
    pendingHost = null
    const { desk, board } = denActive(read())
    if (board?.kind === 'session') rememberHost(board.sessionId, board.id)
    if (board?.kind === 'web' && inMain()) requestSheet(board.id, board.sheetId)
    requestReveal(desk?.anchorId ?? board?.id, true)
    return true
  }
  const deskAt = n => Number.isSafeInteger(n) && n > 0 ? read().desks[n - 1] : undefined
  function isExactBlank(boardId, sessionId) {
    const { board } = denActive(read()), catalog = sessionList.getSnapshot(), workspaces = workspaceList.getSnapshot()
    if (disposed || !inMain() || board?.kind !== 'session' || board.id !== boardId || board.sessionId !== sessionId
      || hostSelected() !== sessionId || catalog.phase !== 'ready' || workspaces.phase !== 'ready') return false
    try {
      const session = readBoundSession?.(sessionId)
      return session?.openState === 'open' && denCanEditBlankSession({ sessionId, summary: catalog.byId[sessionId],
        archived: workspaces.archivedSessionIds?.includes(sessionId) }, sessionId, session, false)
    } catch { return false }
  }
  // Recheck the bound Session and Desk ownership across asynchronous Host
  // operations. A focus round trip or a sent first prompt invalidates the work.
  function beginBlankChange(boardId, sessionId) {
    if (blankChanges.has(boardId) || !isExactBlank(boardId, sessionId)) return null
    blankChanges.add(boardId)
    let stale = false
    const observe = () => { if (!isExactBlank(boardId, sessionId)) stale = true }
    const off = [store.subscribe(observe), sessionList.subscribe(observe), layout.panelInfo.subscribe(observe)]
    return { valid: () => !stale && isExactBlank(boardId, sessionId), done() {
      for (const stop of off) stop()
      blankChanges.delete(boardId)
    } }
  }
  const actions = {
    modal, notice, reveal, hostSelected, inMain,
    requestReveal,
    focus, openDesk, routeSession,
    switchDeskAt(n) {
      const destination = deskAt(n)
      const state = read()
      if (disposed || !state.ready || !destination || (inMain() && state.activeDeskId === destination.id)) return false
      ensureMain()
      return openDesk(destination.id)
    },
    transferFocusedToDeskAt(n) {
      const destination = deskAt(n)
      const { desk, board } = denActive(read())
      if (disposed || !inMain() || !board || !destination || destination === desk) return false
      const moved = store.transferActiveItem(board.id, destination.id)
      if (!moved) return false
      const { desk: source, board: next } = denActive(read())
      // Keep the source Desk visible. Only its replacement selection loads;
      // the destination remains cold until the user switches to it.
      if (next?.kind === 'session' && next.id !== board.id) rememberHost(next.sessionId, next.id)
      if (next?.kind === 'web') requestSheet(next.id, next.sheetId)
      requestReveal(source?.anchorId ?? next?.id, true)
      return true
    },
    toggleFocusedPin() {
      if (disposed || !inMain()) return false
      const { board } = denActive(read())
      if (!board) return false
      if (board.kind !== 'web' || board.activeSheetKind === 'file') return !terminalCloses.has(board.id) && store.setBoardPinned(board.id, !board.pinned)
      const sheet = actualSheet(board)
      if (!sheet) return false
      const pinned = sheet.pinId || webState().tabs.some(tab => tab.id === denSheetCoreId(sheet) && tab.pinned)
      try { return pinned ? actions.unpinSheet(board.id, sheet.id) : actions.pinSheet(board.id, sheet.id) }
      catch { commandError(); return false }
    },
    adjustFocusedWidth(direction, railWidth, appWidth = railWidth) {
      if (disposed || !inMain() || (direction !== -1 && direction !== 1) || !Number.isFinite(railWidth) || railWidth < 620
        || !Number.isFinite(appWidth) || appWidth <= 0) return false
      const { board } = denActive(read())
      if (!board) return false
      const available = railWidth - 2 * DEN_RAIL_GAP
      const before = denPaneWidth(railWidth, board.width)
      const width = Math.max(0.35, Math.min(1, (before + direction * appWidth / 10) / available))
      if (direction * (denPaneWidth(railWidth, width) - before) <= 0) return false
      const changed = store.resizeBoard(board.id, width)
      if (changed) requestReveal(board.id, true)
      return changed
    },
    openLauncher(kind = 'session') { ensureMain(); modal.set({ kind: 'launcher', mode: kind }) },
    openFileEntry(boardId) {
      if (disposed || !fileRuntime || !paneTarget(boardId)) return false
      ensureMain()
      modal.set({ kind: 'launcher', mode: 'file', fileBoardId: boardId })
      return true
    },
    openWebEntry(boardId) {
      if (disposed || !paneTarget(boardId)) return false
      ensureMain()
      modal.set({ kind: 'launcher', mode: 'web', webBoardId: boardId })
      return true
    },
    openBoardDialog(kind, id, sheetId) { modal.set({ kind, id, ...(sheetId ? { sheetId } : {}) }) },
    dismiss() { modal.set(null) },
    reportError: commandError,
    moveFocus(delta) {
      if (!inMain()) return
      const { desk, index } = denActive(read())
      const n = desk?.boards.length ?? 0
      if (n) focus(desk.boards[(Math.max(index, 0) + delta + n) % n].id)
    },
    reorderFocused(delta) {
      const { board, desk, index } = denActive(read())
      if (board && index + delta >= 0 && index + delta < desk.boards.length && store.reorderBoard(board.id, index + delta)) requestReveal(board.id, true)
    },
    addDesk(name) { const id = store.createDesk(name); if (id) openDesk(id); return id },
    deleteDesk(id, to) {
      const prior = denActive(read())
      if (!store.deleteDesk(id, to)) return false
      const next = denActive(read())
      // Closing an inactive tab via its context menu must not pan or refocus
      // the active Desk unless the merge changed what that Desk displays.
      if (prior.desk?.id !== next.desk?.id || prior.board?.id !== next.board?.id) openDesk(next.desk?.id)
      return true
    },
    moveBoard(id, to) { if (store.moveBoard(id, to)) { ensureMain(); focus(id); return true }; return false },
    closeActive() {
      if (!inMain()) return
      // With minimal panning, the focused card need not be the leading card.
      const { board } = denActive(read())
      if (!board) return
      return closeBoard(board.id)
    },
    closeBoard, closeFileBoard, closeFileSheet,
    closeExitedTerminal(id, sessionId, terminalId) {
      const board = target(id)
      if (disposed || !terminalId || board?.kind !== 'terminal' || board.sessionId !== sessionId || board.terminalId !== terminalId
        || !terminalRuntime?.hasExited?.(board)) return false
      // A confirmed exit is already final. Do not leave a dead card in the
      // layout while the Host releases its metadata or if cleanup is refused.
      if (!terminalCloses.has(id)) {
        try { void Promise.resolve(terminalRuntime.close(board)).catch(() => {}) } catch { /* Cleanup is best-effort. */ }
      }
      return removeBoard(id, { sessionId, terminalId })
    },
    retryTerminal: startTerminal,
    removeUnavailableTerminal(id) {
      const board = target(id)
      // An explicit presentation-only remove must never claim process cleanup,
      // and must not race a start/close operation that still owns this identity.
      if (disposed || board?.kind !== 'terminal' || board.pinned || terminalStarts.has(id) || terminalCloses.has(id)) return false
      return removeBoard(id)
    },
    openTerminalLink(id, value) {
      const location = denLocate(read(), id)
      if (disposed || !inMain() || location?.board.kind !== 'terminal' || location.desk.id !== read().activeDeskId
        || terminalCloses.has(id) || !(location.board.terminalId || location.board.terminalAttemptId)) return false
      const url = denTerminalLinkUrl(value)
      if (!url) return false
      try { return Boolean(actions.openWeb(url, null)) } catch { commandError(); return false }
    },
    openWeb(value = '', boardId) {
      if (disposed) return null
      const { board } = denActive(read())
      const destination = boardId === undefined && denReadingPDFBoard(board) ? board.id : boardId
      if (destination != null) return paneTarget(destination) ? openSheet(destination, value) : null
      const url = value.trim() ? workspace.inputUrl(value) : undefined
      return appendBoard({ kind: 'web', sheets: [{ url }] })
    },
    openFile(meta, boardId) {
      if (disposed || !fileRuntime) return null
      const file = denFileMeta(meta)
      if (!file) return null
      const destination = boardId === undefined ? defaultFileBoard(file.type) : boardId
      if (destination == null) return appendBoard({ kind: 'file', file })
      if (!paneTarget(destination)) return null
      const sheetId = store.insertFileSheet(destination, file)
      if (sheetId) focus(destination, { requestPin: false })
      return sheetId
    },
    openPickedFile(grant, boardId) {
      const destination = boardId === undefined ? defaultFileBoard(grant?.type ?? denFileType(grant?.name)) : boardId
      return filePicks.open(grant, destination ?? undefined)
    },
    rebindPickedFile: filePicks.rebind,
    selectFileSheet(id, sheetId, pan = false) {
      if (disposed || !store.selectFileSheet(id, sheetId)) return false
      focus(id, { pan, requestPin: false })
      return true
    },
    updateFilePosition(id, position, sheetId) { return !disposed && store.updateFile(id, position, sheetId) },
    reloadFileSheet(id, sheetId, discard) {
      if (disposed) return false
      const board = target(id)
      const sheet = sheetId ? denFileSheets(board).find(entry => entry.id === sheetId) : denActiveFileSheet(board)
      return sheet ? fileRuntime?.reload(sheet.id, discard) : false
    },
    openTerminal(sessionId) {
      if (!canStartTerminal(sessionId)) return null
      const id = appendBoard({ kind: 'terminal', sessionId, terminalId: null })
      if (id) void startTerminal(id)
      return id
    },
    async switchBlankWorkspace(boardId, sessionId, workspaceId, draftGuard) {
      const draftSafe = () => {
        try {
          if (typeof draftGuard !== 'function' || !draftGuard()) return false
          if (!readBoundInput) return true
          const input = readBoundInput(sessionId)
          return Array.isArray(input?.attachmentIds) && !input.attachmentIds.length
            && (input.phase === 'plain' || input.phase === 'claimed')
        } catch { return false }
      }
      if (!draftSafe()) return false
      const operation = beginBlankChange(boardId, sessionId)
      if (!operation) return false
      const valid = () => operation.valid() && draftSafe()
      try {
        const pick = id => workspaceList.getSnapshot().items?.find(item => item.workspaceId === id)
        const workspace = pick(workspaceId)
        if (!workspace) return false
        if (workspace.sessionIds?.includes(sessionId)) return true
        const preset = sessionList.getSnapshot().byId[sessionId]?.projectionValues?.agentPreset
        const options = typeof preset === 'string' && preset ? { agentPreset: preset } : {}
        // Do not ask Host to recompose another board's reusable blank.
        const catalog = sessionList.getSnapshot(), archived = new Set(workspaceList.getSnapshot().archivedSessionIds ?? [])
        const reusable = catalog.ids.find(id => {
          const row = catalog.byId[id], listed = row?.projectionValues?.agentPreset
          return row?.blank === true && row.cwd === workspace.path && workspace.sessionIds?.includes(id) && !archived.has(id)
            && (options.agentPreset === undefined || typeof listed !== 'string' || listed === options.agentPreset)
        })
        const fresh = () => createWorkspaceSession?.({ workspaceId, ...options })
        const needFresh = reusable && locateSession(reusable)
        let next = await (needFresh ? fresh() : uiWorkspace.connectWorkspace(workspaceId, options))
        if (!valid() || !pick(workspaceId)) return false
        // The destination might have opened in the meantime. Never steal it.
        if (!needFresh && (next === sessionId || locateSession(next))) next = await fresh()
        if (!valid() || !pick(workspaceId)) return false
        const nextSummary = sessionList.getSnapshot().byId?.[next]
        if (!next || next === sessionId || locateSession(next) || nextSummary?.blank !== true || nextSummary.removed
          || workspaceList.getSnapshot().archivedSessionIds?.includes(next)
          || typeof workspace.path === 'string' && typeof nextSummary.cwd === 'string' && workspace.path !== nextSummary.cwd) {
          commandError(); return false
        }
        store.reconcile(status())
        if (!valid()) return false
        if (!store.replaceSessionBoard(boardId, sessionId, next)) { commandError(); return false }
        rememberHost(next, boardId)
        return true
      } catch {
        if (operation.valid()) commandError()
        return false
      } finally { operation.done() }
    },
    async selectBlankPreset(boardId, sessionId, presetId) {
      if (!selectSessionPreset || typeof presetId !== 'string' || !presetId) return false
      const operation = beginBlankChange(boardId, sessionId)
      if (!operation) return false
      try {
        if (sessionList.getSnapshot().byId[sessionId]?.projectionValues?.agentPreset === presetId) return true
        const result = await selectSessionPreset(sessionId, presetId)
        if (result?.ok === true) return operation.valid()
        if (operation.valid()) commandError()
        return false
      } catch {
        if (operation.valid()) commandError()
        return false
      } finally { operation.done() }
    },
    async createSession(workspaceId, expectedLauncher) {
      const priorModal = modal.getSnapshot()
      const { desk, board } = denActive(read())
      const sessionId = hostSelected()
      if (disposed || !inMain() || !desk || (expectedLauncher && priorModal !== expectedLauncher)) return false
      const epoch = ++launchEpoch
      let stale = false
      const ownsView = () => {
        const now = denActive(read())
        return !disposed && launchEpoch === epoch && inMain() && modal.getSnapshot() === priorModal
          && now.desk?.id === desk.id && now.board?.id === board?.id && hostSelected() === sessionId
      }
      const observe = () => { if (!ownsView()) stale = true }
      const off = [store.subscribe(observe), modal.subscribe(observe), sessionList.subscribe(observe), layout.panelInfo.subscribe(observe)]
      const current = () => !stale && ownsView()
      try {
        // Native connectWorkspace creates/reuses a Session, but does not open
        // it. Dismissal revokes only this navigation, never the Host result.
        const id = await uiWorkspace.connectWorkspace(workspaceId)
        if (!current()) return false
        if (!store.reconcile(status()) || !current()) return false
        return routeSession(id, desk.id)
      } catch { if (current()) commandError(); return false }
      finally { for (const stop of off) stop() }
    },
    openSheet, selectSheet, requestSheet,
    closeSheet(boardId, sheetId) {
      const board = target(boardId)
      const sheet = actualSheet(board, sheetId)
      if (!sheet || sheet.pinId) return false
      if (board.sheets.length === 1 && !denFileSheets(board).length) return closeBoard(boardId)
      if (!store.closeSheet(boardId, sheetId)) return false
      if (board.sheetId === sheetId && denActive(read()).board?.id === boardId && inMain()) requestSheet(boardId, target(boardId)?.sheetId)
      return true
    },
    navigateSheet(boardId, sheetId, value) {
      const sheet = actualSheet(target(boardId), sheetId)
      if (!sheet) return false
      const url = workspace.inputUrl(value)
      if (!sheet.pinId && !sheet.url && !store.updateSheet(boardId, sheetId, { url })) return false
      return workspace.navigate(denSheetCoreId(sheet), url)
    },
    pinSheet(boardId, sheetId) {
      const sheet = actualSheet(target(boardId), sheetId)
      if (!sheet || sheet.pinId) return false
      const id = denSheetCoreId(sheet)
      // The canonical catalog must exist before a reference to it is saved.
      const fixed = { pinId: id, url: null }
      const added = workspace.pin(id)
      if (store.updateSheet(boardId, sheetId, fixed, { durable: true })) return true
      if (added) try { workspace.unpin(id); return false } catch { /* Rollback can be denied too. */ }
      // Never roll back a pre-existing pin discovered during catalog recovery.
      // Its persisted config remains authoritative even if saving the link failed.
      store.updateSheet(boardId, sheetId, fixed)
      return false
    },
    unpinSheet(boardId, sheetId) {
      const sheet = actualSheet(target(boardId), sheetId)
      if (!sheet) return false
      workspace.ensurePinCatalog()
      const id = denSheetCoreId(sheet)
      const saved = webState().tabs.find(tab => tab.id === id)
      if (!sheet.pinId && !saved?.pinned) return false
      // Put the usable ordinary Sheet on disk BEFORE removing its unique pin
      // config. Both old and new IDs keep the same live carrier and resume key.
      const ordinary = { pinId: null, url: saved?.startUrl, carrierId: id === `web:sheet:${sheet.id}` ? null : id }
      if (!store.updateSheet(boardId, sheetId, ordinary, { durable: true })) return false
      if (saved?.pinned) try { workspace.unpin(id) } catch (error) {
        store.updateSheet(boardId, sheetId, { pinId: id, url: null })
        throw error
      }
      return true
    },
    updatePinned(boardId, sheetId, input) {
      const sheet = actualSheet(target(boardId), sheetId)
      if (!sheet) return false
      workspace.updatePinned(denSheetCoreId(sheet), input)
      return true
    },
    requestWebFromCarrier(coreId, value) {
      if (disposed) return false
      for (const desk of read().desks) for (const board of desk.boards) {
        if (board.kind === 'web' && board.sheets.some(sheet => denSheetCoreId(sheet) === coreId)) {
          // A guest in a hidden Sheet or inactive Desk must not steal focus.
          if (desk.id !== read().activeDeskId || board.activeSheetKind === 'file' || denSheetCoreId(actualSheet(board)) !== coreId || !inMain()) return false
          return Boolean(openSheet(board.id, value))
        }
      }
      return false
    },
    dispose() { disposed = true; filePicks.dispose(); ++launchEpoch; clearTimeout(savingNotice); for (const off of unsubscribe) off(); fileCoordinator?.dispose() },
  }
  return actions
}
