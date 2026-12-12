import { denFileMeta } from './den-file-model.mjs'
import { denConvertRecoveredPaths } from './den-document-engine.mjs'
import { DESK_DEFAULTS } from './preferences.mjs'

// Client-side layout; local document paths reopen through Desktop I/O. Session,
// workspace, and terminal references still use their separate Host controls.
export const DEN_STORAGE_KEY = 'koishi.web.desks.v1'
export const DEN_DEFAULT_BOARD_WIDTH = DESK_DEFAULTS.boardWidth / 100
const DEN_DEFAULT_DESK_ID = 'den:desk'
const DEN_LEGACY_SESSIONS = 'dsh.tab.view.v2'
const DEN_LEGACY_OLDER_SESSIONS = 'dsh.tab.openSessions.v1'
const DEN_LEGACY_PINS = 'koishi.web.pins.v1'

function denRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}
function denId(value) {
  return typeof value === 'string' && value.length <= 512 && value.length > 0 && value === value.trim() && !/[\u0000-\u001f\u007f]/.test(value)
}
function denWebId(value) {
  return typeof value === 'string' && /^web:[A-Za-z0-9:._-]{1,256}$/.test(value)
}
function denStateCarrierKey(sheet) {
  return sheet.pinId ?? sheet.carrierId ?? `web:sheet:${sheet.id}`
}
function denName(value) {
  return typeof value === 'string' ? value.trim().replace(/[\u0000-\u001f\u007f]/g, ' ').trim() : ''
}
function denShellPath(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 4096 && !/[\u0000-\u001f\u007f]/.test(value) ? value : undefined
}
function denWidth(value) {
  return Number.isFinite(value) && value > 0 ? Math.max(0.35, Math.min(1, value)) : undefined
}
function denArray(value) {
  return Array.isArray(value) ? value : []
}
function denIdSet(values) {
  return new Set(values && typeof values !== 'string' && typeof values[Symbol.iterator] === 'function'
    ? Array.from(values).filter(denId) : [])
}
function denAt(items, index) {
  return Number.isInteger(index) ? Math.min(items.length, Math.max(0, index)) : items.length
}
function denInsert(items, item, index) {
  const at = denAt(items, index)
  return [...items.slice(0, at), item, ...items.slice(at)]
}
function denRemove(items, index) {
  return [...items.slice(0, index), ...items.slice(index + 1)]
}
function denNeighbor(items, index) {
  return items[index]?.id ?? items[index - 1]?.id ?? null
}
function denSheetBoard(board) {
  return board?.kind === 'web' || board?.kind === 'file'
}
export function denFileSheets(board) {
  return denSheetBoard(board) ? board.files ?? [] : []
}
function denSelectedFileSheet(board) {
  return denFileSheets(board).find(sheet => sheet.id === board.fileId)
}
export function denActiveFileSheet(board) {
  if (board?.kind !== 'file' && !(board?.kind === 'web' && board.activeSheetKind === 'file')) return null
  return denSelectedFileSheet(board) ?? null
}
function denWithFileSheets(board, files, fileId, select = false) {
  const selected = files.find(sheet => sheet.id === fileId) ?? files[0]
  if (!selected) {
    const { files: _files, fileId: _id, activeSheetKind: _kind, ...web } = board
    return web
  }
  const next = { ...board, files, fileId: selected.id }
  if (select && board.kind === 'web') next.activeSheetKind = 'file'
  return next
}
function denWithoutFileSheet(board, files, index) {
  const remaining = denRemove(files, index)
  return denWithFileSheets(board, remaining, board.fileId === files[index].id ? denNeighbor(remaining, index) : board.fileId)
}
function denWithoutWebSheet(board, index) {
  const sheets = denRemove(board.sheets, index)
  if (!sheets.length) {
    const { sheets: _sheets, sheetId: _id, activeSheetKind: _kind, ...file } = board
    return { ...file, kind: 'file' }
  }
  return { ...board, sheets, sheetId: board.sheetId === board.sheets[index].id ? denNeighbor(sheets, index) : board.sheetId }
}
// Older v1 readers expect a single-file mirror, even when the selected web
// sheet hides the remembered file. Emit that mirror only at the disk boundary.
function denSerializeLayout(state) {
  return JSON.stringify({ ...state, desks: state.desks.map(desk => ({ ...desk, boards: desk.boards.map(board => {
    if (!board.files) return board
    const { files, fileId, activeSheetKind, ...base } = board
    return { ...base, files, fileId, file: denSelectedFileSheet(board).file, ...(activeSheetKind && { activeSheetKind }) }
  }) })) })
}
function denBlankDesk(id, name) {
  return { id, name, activeBoardId: null, anchorId: null, boards: [] }
}
function denFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) denFreeze(child)
    Object.freeze(value)
  }
  return value
}
function denTerminalKey(sessionId, terminalId) {
  return JSON.stringify([sessionId, terminalId])
}
function denValidTerminalAttempt(value) {
  return typeof value === 'string' && /^[\w-]{1,128}$/u.test(value)
}
function denDropBoard(desk, index) {
  const boards = denRemove(desk.boards, index)
  const id = desk.boards[index].id
  return { ...desk, boards,
    activeBoardId: desk.activeBoardId === id ? denNeighbor(boards, index) : desk.activeBoardId,
    anchorId: desk.anchorId === id ? denNeighbor(boards, index) : desk.anchorId }
}

/**
 * Layout/persistence store with no browser, service, or time dependencies.
 * `mint` returns a fresh ID, `validateUrl` returns a normalized explicit source
 * URL or throws. URL patches are supplied only after explicit user navigation.
 */
export function createDenState({ storage, mint, validateUrl, defaultDeskName = 'Desk' } = {}) {
  const fallbackName = denName(defaultDeskName) || 'Desk'
  const blank = () => ({ version: 1, activeDeskId: DEN_DEFAULT_DESK_ID, desks: [denBlankDesk(DEN_DEFAULT_DESK_ID, fallbackName)] })
  let layout = blank()
  let ready = false
  let storageError = null
  let readBlocked = false, provisional = null
  let futureSchema = false
  let layoutSource = null // 'saved' or 'new' only after an authoritative local read.
  let lastStored = null
  // null means unknown, never an authoritative empty catalog.
  let allowedSessions = null, catalogCurrent = false
  const sessionConfirmed = id => allowedSessions?.has(id) === true
  const restorableSession = id => denId(id) && (!catalogCurrent || sessionConfirmed(id))
  let snapshot = denFreeze({ ...layout, ready, storageError })
  const listeners = new Set()

  const publish = (next, error, force = false) => {
    if (!force && next === layout && error === storageError && ready === snapshot.ready) return
    layout = next
    storageError = error
    snapshot = denFreeze({ ...layout, ready, storageError })
    for (const listener of [...listeners]) listener()
  }
  function idsIn(state) {
    const ids = new Set()
    for (const desk of state.desks) {
      ids.add(desk.id)
      for (const board of desk.boards) {
        ids.add(board.id)
        for (const sheet of board.sheets ?? []) ids.add(sheet.id)
        for (const sheet of denFileSheets(board)) ids.add(sheet.id)
      }
    }
    return ids
  }
  function nextId(used) {
    for (let i = 0; i < 12; i++) {
      let id
      try { id = mint?.() } catch { return null }
      if (denId(id) && !used.has(id)) { used.add(id); return id }
    }
    return null
  }
  function sourceUrl(value) {
    if (value === undefined || value === null || value === '') return undefined
    if (typeof value !== 'string' || typeof validateUrl !== 'function') throw Error('invalidUrl')
    const normalized = validateUrl(value)
    if (typeof normalized !== 'string' || normalized.length === 0) throw Error('invalidUrl')
    return normalized
  }
  function readKey(key) {
    if (!storage || typeof storage.getItem !== 'function') throw Error('storageFailed')
    return storage.getItem(key)
  }
  function persist(next, serialized) {
    if (futureSchema) return 'invalidStorage'
    try {
      if (readBlocked) {
        // A read failure is not evidence the key was absent. Only write after we
        // know an unreadable existing layout will not be overwritten.
        if (readKey(DEN_STORAGE_KEY) != null) return 'storageFailed'
        readBlocked = false
      }
      if (!storage || typeof storage.setItem !== 'function') throw Error('storageFailed')
      const value = serialized ?? denSerializeLayout(next)
      storage.setItem(DEN_STORAGE_KEY, value)
      lastStored = value
      return null
    } catch { return 'storageFailed' }
  }
  function transact(next, result = true) {
    if (!ready) return false
    if (next === layout) return true
    const error = persist(next)
    // A failed write is exposed without discarding a usable in-memory Desk.
    // persist() still refuses to clobber an unreadable or newer disk schema.
    publish(next, error)
    return result
  }
  // Use for state that must survive a restart before a second store or an
  // external owner can be changed. Ordinary layout edits remain memory-first.
  function transactDurable(next, result = true) {
    if (!ready) return false
    const error = persist(next)
    publish(error ? layout : next, error)
    return error ? false : result
  }
  function catalog(input) {
    if (input?.ready !== true || input.sessionIds == null || typeof input.sessionIds === 'string'
      || typeof input.sessionIds[Symbol.iterator] !== 'function') return null
    const ids = denIdSet(input.sessionIds)
    for (const id of denIdSet(input.archivedSessionIds)) ids.delete(id)
    return ids
  }
  function legacySessions(input) {
    if (Array.isArray(input.legacySessions)) return input.legacySessions
    let current
    try { current = JSON.parse(readKey(DEN_LEGACY_SESSIONS)) } catch { /* older key may remain useful */ }
    if (denRecord(current) && Array.isArray(current.tabs)) {
      const pins = denIdSet(current.pinned)
      return current.tabs.map(id => ({ id, pinned: pins.has(id) }))
    }
    try { return denArray(JSON.parse(readKey(DEN_LEGACY_OLDER_SESSIONS))) } catch { return [] }
  }
  function legacyPins(input) {
    if (Array.isArray(input.legacyPins)) return input.legacyPins
    try {
      const value = JSON.parse(readKey(DEN_LEGACY_PINS))
      return value?.version === 1 && value.initialized === true ? denArray(value.pinnedPages) : []
    } catch { return [] }
  }
  function migrate(input) {
    const state = blank()
    const used = idsIn(state)
    const sessionsSeen = new Set()
    const pinsSeen = new Set()
    const boards = []
    let activeSessionBoard = null
    let activePinBoard = null
    const seeds = legacySessions(input)
    const orderedSessions = denId(input.activeSessionId) ? [...seeds, input.activeSessionId] : seeds
    for (const seed of orderedSessions) {
      const sessionId = typeof seed === 'string' ? seed : seed?.id
      if (!restorableSession(sessionId) || sessionsSeen.has(sessionId)) continue
      const id = nextId(used)
      if (!id) break
      sessionsSeen.add(sessionId)
      boards.push({ id, kind: 'session', sessionId, ...(seed?.pinned === true ? { pinned: true } : {}) })
      if (sessionId === input.activeSessionId) activeSessionBoard = id
    }
    for (const seed of legacyPins(input)) {
      const pinId = typeof seed === 'string' ? seed : seed?.id
      if (!denWebId(pinId) || pinsSeen.has(pinId)) continue
      const id = nextId(used)
      const sheetId = nextId(used)
      if (!id || !sheetId) break
      pinsSeen.add(pinId)
      // The canonical pin store retains name/startUrl; never copy those here.
      boards.push({ id, kind: 'web', sheets: [{ id: sheetId, pinId }], sheetId })
      if (pinId === input.activePinId) activePinBoard = id
    }
    const activeBoardId = activePinBoard ?? activeSessionBoard ?? boards[0]?.id ?? null
    state.desks[0] = { ...state.desks[0], boards, activeBoardId, anchorId: activeBoardId }
    return state
  }
  function restoreFiles(input, ids, outerIds) {
    if (!Array.isArray(input.files)) {
      // The compatibility mirror was the only file record on legacy file boards.
      const file = input.kind === 'file' ? denFileMeta(input.file) : null
      return file ? [{ id: input.id, file }] : []
    }
    const files = []
    const documentIds = new Set()
    for (const [index, rawSheet] of input.files.entries()) {
      if (!denRecord(rawSheet) || !denId(rawSheet.id) || ids.has(rawSheet.id)
        || (rawSheet.id === input.id ? index !== 0 : outerIds.has(rawSheet.id))) continue
      const file = denFileMeta(rawSheet.file)
      if (!file || (file.documentId && documentIds.has(file.documentId))) continue
      if (file.documentId) documentIds.add(file.documentId)
      files.push({ id: rawSheet.id, file })
      ids.add(rawSheet.id)
    }
    return files
  }
  function restore(raw, confirmedPins) {
    // A pins write and a layout write are individually atomic, not a pair.
    // Only an authoritative pin catalog (not a failed read) may repair links.
    const pins = Array.isArray(confirmedPins) ? new Set(confirmedPins.filter(denWebId)) : null
    const ids = new Set()
    // A malformed sheet cannot claim the ID of a later Desk or board.
    const outerIds = new Set()
    for (const desk of denArray(raw.desks)) {
      if (denId(desk?.id)) outerIds.add(desk.id)
      for (const board of denArray(desk?.boards)) if (denId(board?.id)) outerIds.add(board.id)
    }
    const sessions = new Set()
    const carriers = new Set()
    const terminals = new Set()
    const desks = []
    for (const inputDesk of denArray(raw.desks)) {
      if (!denRecord(inputDesk) || !denId(inputDesk.id) || ids.has(inputDesk.id)) continue
      ids.add(inputDesk.id)
      const boards = []
      for (const input of denArray(inputDesk.boards)) {
        if (!denRecord(input) || !denId(input.id) || ids.has(input.id)) continue
        const board = { id: input.id, kind: input.kind }
        const width = denWidth(input.width)
        if (width !== undefined) board.width = width
        if (input.pinned === true) board.pinned = true
        if (input.kind === 'session') {
          if (!restorableSession(input.sessionId) || sessions.has(input.sessionId)) continue
          sessions.add(input.sessionId)
          board.sessionId = input.sessionId
        } else if (input.kind === 'terminal') {
          if (!denId(input.sessionId)) continue
          board.sessionId = input.sessionId
          board.terminalId = denId(input.terminalId) ? input.terminalId : null
          // An unconfirmed allocation may already exist on the Host. Keep its
          // exact id for an explicit retry/close, without restoring it as a live PTY.
          if (board.terminalId === null && input.terminalAttemptId != null) {
            if (!denValidTerminalAttempt(input.terminalAttemptId)) continue
            board.terminalAttemptId = input.terminalAttemptId
          }
          const identity = board.terminalId ?? board.terminalAttemptId
          if (identity != null) {
            const key = denTerminalKey(board.sessionId, identity)
            if (terminals.has(key)) continue
            terminals.add(key)
          }
          const shellPath = denShellPath(input.shellPath)
          if (shellPath !== undefined) board.shellPath = shellPath
        } else if (input.kind === 'file') {
          const files = restoreFiles(input, ids, outerIds)
          if (!files.length) continue
          Object.assign(board, denWithFileSheets(board, files, input.fileId))
        } else if (input.kind === 'web') {
          const sheets = []
          for (const rawSheet of denArray(input.sheets)) {
            if (!denRecord(rawSheet) || !denId(rawSheet.id) || outerIds.has(rawSheet.id) || ids.has(rawSheet.id)) continue
            const sheet = { id: rawSheet.id }
            if (rawSheet.pinId != null) {
              if (!denWebId(rawSheet.pinId)) continue
              sheet.pinId = rawSheet.pinId
            } else {
              if (denWebId(rawSheet.carrierId)) sheet.carrierId = rawSheet.carrierId
              try {
                const url = sourceUrl(rawSheet.url)
                if (url !== undefined) sheet.url = url
              } catch { /* Unsafe ordinary source is restored as an inert blank. */ }
            }
            const key = denStateCarrierKey(sheet)
            if (!denWebId(key) || carriers.has(key)) continue
            ids.add(sheet.id)
            carriers.add(key)
            // Canonical metadata wins on an interrupted two-key update. A
            // dangling legacy pin becomes a closable ordinary Sheet; its exact
            // carrier ID can still recover a separately recorded resume URL.
            if (pins?.has(key)) sheets.push({ id: sheet.id, pinId: key })
            else if (pins && sheet.pinId) sheets.push({ id: sheet.id, carrierId: key })
            else sheets.push(sheet)
          }
          const files = restoreFiles(input, ids, outerIds)
          if (sheets.length) {
            board.sheets = sheets
            board.sheetId = sheets.some(sheet => sheet.id === input.sheetId) ? input.sheetId : sheets[0].id
          } else if (files.length) board.kind = 'file'
          else continue
          if (files.length) Object.assign(board, denWithFileSheets(board, files, input.fileId, input.activeSheetKind === 'file'))
        } else continue
        ids.add(board.id)
        boards.push(board)
      }
      const activeBoardId = boards.some(board => board.id === inputDesk.activeBoardId) ? inputDesk.activeBoardId : boards[0]?.id ?? null
      const anchorId = boards.some(board => board.id === inputDesk.anchorId) ? inputDesk.anchorId : activeBoardId
      desks.push({ id: inputDesk.id, name: denName(inputDesk.name) || fallbackName, activeBoardId, anchorId, boards })
    }
    if (desks.length === 0) desks.push(denBlankDesk(DEN_DEFAULT_DESK_ID, fallbackName))
    const active = desks.find(desk => desk.id === raw.activeDeskId) ?? desks[0]
    ids.add(active.id)
    // A persisted pin can outlive even its board (e.g. the board was only in
    // memory before the pin write). Preserve existing selection and ordering.
    for (const key of pins ?? []) if (!carriers.has(key)) {
      const id = nextId(ids), sheetId = nextId(ids)
      if (!id || !sheetId) break
      active.boards.push({ id, kind: 'web', sheets: [{ id: sheetId, pinId: key }], sheetId })
      active.activeBoardId ??= id
      active.anchorId ??= id
    }
    return { version: 1, activeDeskId: active.id, desks }
  }
  function locate(boardId) {
    for (const desk of layout.desks) {
      const index = desk.boards.findIndex(board => board.id === boardId)
      if (index !== -1) return { desk, index, board: desk.boards[index] }
    }
    return null
  }
  function replaceDesks(desks, activeDeskId = layout.activeDeskId) {
    return { ...layout, desks: layout.desks.map(desk => desks.get(desk.id) ?? desk), activeDeskId }
  }
  function replaceDesk(desk, activeDeskId) {
    return replaceDesks(new Map([[desk.id, desk]]), activeDeskId)
  }
  function replaceBoard(location, board) {
    const boards = [...location.desk.boards]
    boards[location.index] = board
    return replaceDesk({ ...location.desk, boards })
  }
  function allBoards() { return layout.desks.flatMap(desk => desk.boards) }
  function carrierUsed(key, except) {
    return allBoards().some(board => board.sheets?.some(sheet => sheet.id !== except && denStateCarrierKey(sheet) === key))
  }
  function protectedBoard(board) { return board.pinned === true || board.sheets?.some(sheet => sheet.pinId !== undefined) }
  function sheetInput(input, used, newCarriers) {
    if (!denRecord(input)) return null
    const id = nextId(used)
    if (id === null) return null
    const sheet = { id }
    if (input.pinId != null) {
      if (!denWebId(input.pinId)) return null
      sheet.pinId = input.pinId
    } else {
      if (input.carrierId != null) {
        if (!denWebId(input.carrierId)) return null
        sheet.carrierId = input.carrierId
      }
      try {
        const url = sourceUrl(input.url)
        if (url !== undefined) sheet.url = url
      } catch { return null }
    }
    const key = denStateCarrierKey(sheet)
    if (!denWebId(key) || newCarriers.has(key) || carrierUsed(key)) return null
    newCarriers.add(key)
    return sheet
  }
  function terminalUsed(sessionId, terminalId, except) {
    return terminalId !== null && allBoards().some(board => board.kind === 'terminal' && board.id !== except
      && board.sessionId === sessionId && (board.terminalId === terminalId || board.terminalAttemptId === terminalId))
  }

  const api = {
    getSnapshot: () => snapshot,
    get layoutSource() { return layoutSource },
    sessionConfirmed,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
    init(input = {}) {
      if (ready) return api.reconcile(input)
      allowedSessions = catalog(input)
      catalogCurrent = allowedSessions !== null
      let raw = null
      let error = null
      let next
      try { raw = lastStored = readKey(DEN_STORAGE_KEY) }
      catch { readBlocked = true; error = 'storageFailed' }
      if (raw != null) {
        try {
          const parsed = JSON.parse(raw)
          if (denRecord(parsed) && Number.isInteger(parsed.version) && parsed.version > 1) futureSchema = true
          if (!denRecord(parsed) || parsed.version !== 1 || !Array.isArray(parsed.desks)) throw Error('invalidStorage')
          // Unresolved legacy IDs survive ordinary saves as inert file sheets.
          // A missing Desktop bridge must not make the whole Desk read-only.
          next = restore(parsed, input.confirmedPinIds)
        } catch { error = 'invalidStorage' }
      }
      // Do not retire the bridge's only registry based on an unreadable or
      // unrecognized layout, even after a later deliberate layout repair.
      layoutSource = error ? null : next ? 'saved' : 'new'
      next ??= migrate(input)
      if (readBlocked) {
        // A temporary Desk is not the possibly existing default Desk. Distinct
        // identity lets us keep work done here when the stored layout returns.
        const id = nextId(idsIn(next))
        if (id) next = { ...next, activeDeskId: id, desks: [{ ...next.desks[0], id }] }
        provisional = next
      }
      ready = true
      // Avoid overwriting malformed/unknown data during initialization. A later
      // deliberate action can repair corrupt v1, but never a newer schema.
      if (error === null) {
        const serialized = denSerializeLayout(next)
        if (serialized !== raw) error = persist(next, serialized)
      }
      publish(next, error)
      return true
    },
    retryStorage() {
      if (!ready || futureSchema) return false
      let next = layout
      if (readBlocked) {
        try {
          const raw = readKey(DEN_STORAGE_KEY)
          if (raw != null) {
            const saved = JSON.parse(raw)
            if (saved?.version !== 1 || !Array.isArray(saved.desks)) return false
            const disk = restore(saved)
            const workspace = layout.desks.filter(desk => !provisional?.desks.includes(desk))
            if (!workspace.length) next = disk
            else {
              // Never resolve a real ID collision by dropping a live file/draft.
              const occupied = idsIn(disk)
              if ([...idsIn({ desks: workspace })].some(id => occupied.has(id))) return false
              next = restore({ ...disk, desks: [...disk.desks, ...workspace], activeDeskId: workspace.some(d => d.id === layout.activeDeskId) ? layout.activeDeskId : disk.activeDeskId })
            }
          }
          readBlocked = false; layoutSource = raw == null ? 'new' : 'saved'; provisional = null
        } catch { return false }
      }
      const error = persist(next)
      publish(next, error)
      return !error
    },
    reconcile(input) {
      if (!ready) return api.init(input)
      const ids = catalog(input)
      catalogCurrent = ids !== null
      if (!catalogCurrent) return false
      const previous = allowedSessions
      allowedSessions = ids
      let changed = false, newlyConfirmed = false
      const desks = layout.desks.map(desk => {
        let next = desk
        for (let index = desk.boards.length - 1; index >= 0; index--) {
          const board = desk.boards[index]
          if (board.kind !== 'session') continue
          if (ids.has(board.sessionId)) { newlyConfirmed ||= !previous?.has(board.sessionId); continue }
          next = denDropBoard(next, index)
          changed = true
        }
        return next
      })
      if (!changed) {
        // The UI may now mount a previously unresolved Session. No layout
        // change (or storage write) is required for that confirmation.
        if (newlyConfirmed) publish(layout, storageError, true)
        return true
      }
      const next = { ...layout, desks }
      // Authority wins in memory even when persistence fails.
      publish(next, persist(next))
      return true
    },
    createDesk(name) {
      if (!ready) return null
      const label = name === undefined ? fallbackName : denName(name)
      const id = label && nextId(idsIn(layout))
      if (!id) return null
      const next = { ...layout, activeDeskId: id, desks: [...layout.desks, denBlankDesk(id, label)] }
      return transact(next, id) || null
    },
    renameDesk(deskId, name) {
      const desk = layout.desks.find(desk => desk.id === deskId)
      const label = denName(name)
      return !!desk && !!label && transact(desk.name === label ? layout : replaceDesk({ ...desk, name: label }))
    },
    selectDesk(deskId) {
      if (!layout.desks.some(desk => desk.id === deskId)) return false
      return transact(layout.activeDeskId === deskId ? layout : { ...layout, activeDeskId: deskId })
    },
    reorderDesk(deskId, index) {
      const found = layout.desks.findIndex(desk => desk.id === deskId)
      if (found === -1 || !Number.isInteger(index)) return false
      if (denAt(layout.desks.slice(1), index) === found) return transact(layout)
      return transact({ ...layout, desks: denInsert(denRemove(layout.desks, found), layout.desks[found], index) })
    },
    deleteDesk(deskId, destinationDeskId) {
      if (deskId === destinationDeskId) return false
      const desk = layout.desks.find(desk => desk.id === deskId)
      const destination = layout.desks.find(desk => desk.id === destinationDeskId)
      if (!desk || !destination) return false
      const merged = { ...destination, boards: [...destination.boards, ...desk.boards],
        activeBoardId: destination.activeBoardId ?? desk.activeBoardId,
        anchorId: destination.anchorId ?? desk.anchorId }
      return transact({ ...layout, activeDeskId: layout.activeDeskId === deskId ? destinationDeskId : layout.activeDeskId,
        desks: layout.desks.filter(item => item !== desk).map(item => item === destination ? merged : item) })
    },
    focusBoard(boardId) {
      const location = locate(boardId)
      if (!location) return false
      const { desk } = location
      if (desk.activeBoardId === boardId && desk.anchorId === boardId && layout.activeDeskId === desk.id) return transact(layout)
      return transact(replaceDesk({ ...desk, activeBoardId: boardId, anchorId: boardId }, desk.id))
    },
    panTo(boardId) {
      const desk = layout.desks.find(desk => desk.id === layout.activeDeskId)
      if (!desk?.boards.some(board => board.id === boardId)) return false
      return transact(desk.anchorId === boardId ? layout : replaceDesk({ ...desk, anchorId: boardId }))
    },
    insertBoard(deskId, input, index) {
      const desk = layout.desks.find(desk => desk.id === deskId)
      if (!ready || !desk || !denRecord(input)) return null
      const used = idsIn(layout)
      const id = nextId(used)
      if (!id) return null
      const board = { id, kind: input.kind }
      if (input.width !== undefined) {
        const width = denWidth(input.width)
        if (width === undefined) return null
        board.width = width
      }
      if (input.pinned === true) board.pinned = true
      if (input.kind === 'session') {
        if (!catalogCurrent || !sessionConfirmed(input.sessionId) || allBoards().some(board => board.kind === 'session' && board.sessionId === input.sessionId)) return null
        board.sessionId = input.sessionId
      } else if (input.kind === 'terminal') {
        if (!catalogCurrent || !sessionConfirmed(input.sessionId) || (input.terminalId != null && !denId(input.terminalId))) return null
        board.sessionId = input.sessionId
        board.terminalId = input.terminalId ?? null
        if (terminalUsed(board.sessionId, board.terminalId)) return null
        if (input.shellPath !== undefined) {
          const shellPath = denShellPath(input.shellPath)
          if (shellPath === undefined) return null
          board.shellPath = shellPath
        }
      } else if (input.kind === 'file') {
        const file = denFileMeta(input.file)
        if (!file) return null
        Object.assign(board, denWithFileSheets(board, [{ id, file }], id))
      } else if (input.kind === 'web') {
        if (input.sheets !== undefined && !Array.isArray(input.sheets)) return null
        const newCarriers = new Set()
        const inputs = input.sheets?.length ? input.sheets : [{}]
        board.sheets = []
        for (const value of inputs) {
          const sheet = sheetInput(value, used, newCarriers)
          if (!sheet) return null
          board.sheets.push(sheet)
        }
        const selected = inputs.findIndex(sheet => sheet.id != null && sheet.id === input.sheetId)
        board.sheetId = board.sheets[Math.max(0, selected)].id
      } else return null
      const next = replaceDesk({ ...desk, boards: denInsert(desk.boards, board, index), activeBoardId: id, anchorId: id })
      return transact(next, id) || null
    },
    replaceSessionBoard(boardId, expectedSessionId, nextSessionId) {
      if (!ready || expectedSessionId === nextSessionId
        || !catalogCurrent || !sessionConfirmed(expectedSessionId) || !sessionConfirmed(nextSessionId)) return false
      const location = locate(boardId)
      const board = location?.board
      if (board?.kind !== 'session' || board.sessionId !== expectedSessionId
        || allBoards().some(item => item.kind === 'session' && item.sessionId === nextSessionId)) return false
      return transact(replaceBoard(location, { ...board, sessionId: nextSessionId }))
    },
    reorderBoard(boardId, index) {
      const location = locate(boardId)
      if (!location || !Number.isInteger(index)) return false
      const { desk, board, index: from } = location
      const others = denRemove(desk.boards, from)
      if (denAt(others, index) === from) return transact(layout)
      return transact(replaceDesk({ ...desk, boards: denInsert(others, board, index) }))
    },
    moveBoard(boardId, destinationDeskId, index) {
      const location = locate(boardId)
      const destination = layout.desks.find(desk => desk.id === destinationDeskId)
      if (!location || !destination) return false
      const { desk, board } = location
      if (desk === destination) return index === undefined ? transact(layout) : api.reorderBoard(boardId, index)
      const source = denDropBoard(desk, location.index)
      const { width: _oldWidth, ...moved } = board
      const target = { ...destination, boards: denInsert(destination.boards, _oldWidth === undefined ? board : moved, index),
        activeBoardId: destination.activeBoardId ?? board.id, anchorId: destination.anchorId ?? board.id }
      return transact(replaceDesks(new Map([[source.id, source], [target.id, target]])))
    },
    transferActiveItem(boardId, destinationDeskId) {
      const location = locate(boardId)
      const destination = layout.desks.find(desk => desk.id === destinationDeskId)
      if (!ready || !location || !destination || location.desk === destination) return null
      const { desk, board } = location
      if (board.kind !== 'web') return api.moveBoard(boardId, destinationDeskId) ? boardId : null
      const files = denFileSheets(board)
      const activeFile = denActiveFileSheet(board)
      // A legacy file sheet may share its board's ID. Move the board in that
      // case so the file can keep its live identity without borrowing another board's ID.
      if (activeFile?.id === boardId || (!activeFile && board.sheets.length === 1 && !files.length)) {
        return api.moveBoard(boardId, destinationDeskId) ? boardId : null
      }
      const index = activeFile ? files.indexOf(activeFile) : board.sheets.findIndex(sheet => sheet.id === board.sheetId)
      if (index === -1) return null
      const id = nextId(idsIn(layout))
      if (!id) return null
      const boards = [...desk.boards]
      boards[location.index] = activeFile ? denWithoutFileSheet(board, files, index) : denWithoutWebSheet(board, index)
      const source = { ...desk, boards }
      const sheet = activeFile ?? board.sheets[index]
      const moved = activeFile ? denWithFileSheets({ id, kind: 'file' }, [sheet], sheet.id)
        : { id, kind: 'web', sheets: [sheet], sheetId: sheet.id }
      // Publish both ends in one transaction so the moved sheet retains its live identity.
      const target = { ...destination, boards: [...destination.boards, moved],
        activeBoardId: destination.activeBoardId ?? id, anchorId: destination.anchorId ?? id }
      return transact(replaceDesks(new Map([[source.id, source], [target.id, target]])), id) || null
    },
    resizeBoard(boardId, value) {
      const location = locate(boardId)
      const width = denWidth(value)
      if (!location || width === undefined) return false
      return transact(location.board.width === width ? layout : replaceBoard(location, { ...location.board, width }))
    },
    setBoardPinned(boardId, pinned) {
      const location = locate(boardId)
      if (!location || typeof pinned !== 'boolean') return false
      if ((location.board.pinned === true) === pinned) return transact(layout)
      const board = { ...location.board }
      if (pinned) board.pinned = true
      else delete board.pinned
      return transact(replaceBoard(location, board))
    },
    closeBoard(boardId) {
      const location = locate(boardId)
      return !!location && !protectedBoard(location.board) && transact(replaceDesk(denDropBoard(location.desk, location.index)))
    },
    removeExitedTerminal(boardId, sessionId, terminalId) {
      const location = locate(boardId)
      const board = location?.board
      return !!terminalId && board?.kind === 'terminal' && board.sessionId === sessionId && board.terminalId === terminalId
        && transact(replaceDesk(denDropBoard(location.desk, location.index)))
    },
    insertSheet(boardId, input = {}, index) {
      const location = locate(boardId)
      if (!denSheetBoard(location?.board)) return null
      const sheet = sheetInput(input, idsIn(layout), new Set())
      if (!sheet) return null
      const { board } = location
      let next
      if (board.kind === 'file') {
        next = { ...board, kind: 'web', sheets: [sheet], sheetId: sheet.id }
      } else {
        next = { ...board, sheets: denInsert(board.sheets, sheet, index), sheetId: sheet.id }
        delete next.activeSheetKind
      }
      return transact(replaceBoard(location, next), sheet.id) || null
    },
    selectSheet(boardId, sheetId) {
      const location = locate(boardId)
      if (location?.board.kind !== 'web' || !location.board.sheets.some(sheet => sheet.id === sheetId)) return false
      const { board } = location
      if (board.sheetId === sheetId && !board.activeSheetKind) return transact(layout)
      const next = { ...board, sheetId }
      delete next.activeSheetKind
      return transact(replaceBoard(location, next))
    },
    updateSheet(boardId, sheetId, input, { durable = false } = {}) {
      const commit = durable ? transactDurable : transact
      const location = locate(boardId)
      if (location?.board.kind !== 'web' || !denRecord(input)) return false
      const index = location.board.sheets.findIndex(sheet => sheet.id === sheetId)
      if (index === -1) return false
      const previous = location.board.sheets[index]
      const pinId = Object.hasOwn(input, 'pinId') ? input.pinId ?? undefined : previous.pinId
      if (pinId !== undefined && !denWebId(pinId)) return false
      const carrierId = pinId !== undefined ? undefined
        : Object.hasOwn(input, 'carrierId') ? input.carrierId ?? undefined : previous.carrierId
      if (carrierId !== undefined && !denWebId(carrierId)) return false
      let url
      try {
        if (pinId === undefined) url = Object.hasOwn(input, 'url') ? sourceUrl(input.url) : previous.url
      } catch { return false }
      const sheet = { id: sheetId, ...(pinId !== undefined ? { pinId } : {}),
        ...(carrierId !== undefined ? { carrierId } : {}), ...(url !== undefined ? { url } : {}) }
      const key = denStateCarrierKey(sheet)
      if (!denWebId(key) || carrierUsed(key, sheetId)) return false
      if (pinId === previous.pinId && carrierId === previous.carrierId && url === previous.url) return commit(layout)
      const sheets = [...location.board.sheets]
      sheets[index] = sheet
      return commit(replaceBoard(location, { ...location.board, sheets }))
    },
    closeSheet(boardId, sheetId) {
      const location = locate(boardId)
      if (location?.board.kind !== 'web') return false
      const { board } = location
      const index = board.sheets.findIndex(sheet => sheet.id === sheetId)
      if (index === -1 || board.sheets[index].pinId !== undefined) return false
      if (board.sheets.length === 1 && !denFileSheets(board).length) return api.closeBoard(boardId)
      return transact(replaceBoard(location, denWithoutWebSheet(board, index)))
    },
    insertFileSheet(boardId, input) {
      const location = locate(boardId)
      if (!denSheetBoard(location?.board)) return null
      const file = denFileMeta(input)
      if (!file) return null
      const { board } = location
      const files = denFileSheets(board)
      const existing = file.path && files.find(sheet => sheet.file.path === file.path)
      if (existing) return api.selectFileSheet(boardId, existing.id) ? existing.id : null
      const id = nextId(idsIn(layout))
      if (!id) return null
      return transact(replaceBoard(location, denWithFileSheets(board, [...files, { id, file }], id, true)), id) || null
    },
    selectFileSheet(boardId, sheetId) {
      const location = locate(boardId)
      if (!denSheetBoard(location?.board)) return false
      const { board } = location
      const files = denFileSheets(board)
      if (!files.some(sheet => sheet.id === sheetId)) return false
      if (denActiveFileSheet(board)?.id === sheetId) return transact(layout)
      return transact(replaceBoard(location, denWithFileSheets(board, files, sheetId, true)))
    },
    closeFileSheet(boardId, sheetId) {
      const location = locate(boardId)
      if (!denSheetBoard(location?.board)) return false
      const { board } = location
      const files = denFileSheets(board)
      const index = files.findIndex(sheet => sheet.id === sheetId)
      if (index === -1) return false
      if (board.kind === 'file' && files.length === 1) return api.closeBoard(boardId)
      return transact(replaceBoard(location, denWithoutFileSheet(board, files, index)))
    },
    // Metadata updates target an exact sheet when supplied and never change selection.
    updateFile(boardId, position, sheetId) {
      const location = locate(boardId)
      if (!denSheetBoard(location?.board) || !denRecord(position)) return false
      const { board } = location
      const files = denFileSheets(board)
      const index = files.findIndex(sheet => sheet.id === (sheetId === undefined ? board.fileId : sheetId))
      const previous = files[index]?.file
      if (previous?.type !== 'pdf') return false
      const { page = previous.page, zoom = previous.zoom } = position
      const file = denFileMeta({ ...previous, page, zoom })
      if (!file || file.page !== page || file.zoom !== zoom) return false
      if (file.page === previous.page && file.zoom === previous.zoom) return transact(layout)
      const next = files.slice()
      next[index] = { id: files[index].id, file }
      return transact(replaceBoard(location, { ...board, files: next }))
    },
    migrateLocalPaths(paths, recovery) {
      if (!ready || !layoutSource || readBlocked || futureSchema || !(paths instanceof Map)) return { complete: false, saved: false }
      let changed = false, unresolved = false
      const desks = layout.desks.map(desk => ({ ...desk, boards: desk.boards.map(board => {
        const files = denFileSheets(board)
        let boardChanged = false
        const converted = files.map(sheet => {
          const { documentId, ...old } = sheet.file
          if (!documentId) return sheet
          const file = paths.has(documentId) && denFileMeta({ ...old, path: paths.get(documentId) })
          if (!file?.path) { unresolved = true; return sheet }
          changed = boardChanged = true
          return { ...sheet, file }
        })
        return boardChanged ? { ...board, files: converted } : board
      }) }))
      const drafts = denConvertRecoveredPaths(recovery, paths, denFileMeta)
      const next = changed ? { ...layout, desks } : layout
      // Even without changes, prove the real storage is writable before the
      // caller retires the only legacy data source. Don't replace an unknown
      // layout or an apparently absent value after a previous read failure.
      let error
      try { error = readKey(DEN_STORAGE_KEY) === lastStored ? persist(next) : 'storageFailed' }
      catch { error = 'storageFailed' }
      if (error) { publish(layout, error); return { complete: false, saved: false } }
      if (recovery) {
        recovery.clear()
        for (const [key, value] of drafts.next) recovery.set(key, value)
      }
      publish(next, null)
      return { complete: !unresolved && !drafts.unresolved, saved: true }
    },
    updateFilePath(boardId, path, expectedName, expectedType, sheetId) {
      const location = locate(boardId)
      if (!denSheetBoard(location?.board)) return false
      const { board } = location
      const files = denFileSheets(board)
      const index = files.findIndex(sheet => sheet.id === (sheetId === undefined ? board.fileId : sheetId))
      const previous = files[index]?.file
      if (!previous || previous.name !== expectedName || previous.type !== expectedType
        || previous.documentId || typeof path !== 'string') return false
      const file = denFileMeta({ ...previous, path })
      if (file?.path !== path) return false
      if (path === previous.path) return true
      if (previous.path || files.some(sheet => sheet.file.path === path)) return false
      const next = files.slice()
      next[index] = { id: files[index].id, file }
      return transact(replaceBoard(location, { ...board, files: next }))
    },
    reserveTerminalAttempt(boardId, sessionId, attemptId) {
      const location = locate(boardId)
      const board = location?.board
      if (board?.kind !== 'terminal' || board.sessionId !== sessionId || board.terminalId || !denValidTerminalAttempt(attemptId)
        || (board.terminalAttemptId && board.terminalAttemptId !== attemptId) || terminalUsed(sessionId, attemptId, boardId)) return false
      // A lost create reply must remain recoverable even if this window reloads.
      // Unlike presentation changes, an allocation cannot proceed on a volatile write.
      return transactDurable(board.terminalAttemptId === attemptId ? layout : replaceBoard(location, { ...board, terminalAttemptId: attemptId }))
    },
    updateTerminal(boardId, input) {
      const location = locate(boardId)
      if (location?.board.kind !== 'terminal' || !denRecord(input)) return false
      const previous = location.board
      const terminalId = Object.hasOwn(input, 'terminalId') ? input.terminalId ?? null : previous.terminalId
      if (terminalId !== null && (!denId(terminalId) || (previous.terminalAttemptId && previous.terminalAttemptId !== terminalId)
        || terminalUsed(previous.sessionId, terminalId, boardId))) return false
      const shellPath = Object.hasOwn(input, 'shellPath') ? denShellPath(input.shellPath) : previous.shellPath
      if (input.shellPath != null && shellPath === undefined) return false
      if (terminalId === previous.terminalId && shellPath === previous.shellPath) return transact(layout)
      const board = { ...previous, terminalId }
      if (terminalId !== null) delete board.terminalAttemptId
      if (shellPath === undefined) delete board.shellPath
      else board.shellPath = shellPath
      return transact(replaceBoard(location, board))
    },
  }
  return api
}
