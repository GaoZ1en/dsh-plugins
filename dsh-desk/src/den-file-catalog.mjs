import { denFileSheets, denActiveFileSheet } from './den-state.mjs'

// Membership controls lifetime; selection controls I/O. A hidden sheet is not
// a closed sheet. Give the focused pane the first cold-read slot on startup.
export function denFileCatalog(state) {
  const files = [], selected = []
  let focused
  for (const desk of state.desks) for (const board of desk.boards) {
    const sheets = denFileSheets(board)
    const activeId = denActiveFileSheet(board)?.id
    for (const sheet of sheets) {
      const row = { id: sheet.id, kind: 'file', file: sheet.file }
      files.push(row)
      if (desk.id !== state.activeDeskId || sheet.id !== activeId) continue
      if (board.id === desk.activeBoardId) focused = row
      else selected.push(row)
    }
  }
  if (focused) selected.unshift(focused)
  return { files, selected }
}

function denSameIds(a, b) {
  if (a.size !== b.size) return false
  for (const id of a) if (!b.has(id)) return false
  return true
}

export function createDenFileCoordinator({ runtime, nativeDocument, positions }) {
  let live = true, hydrated = false, scheduled = false
  let members = new Set(), memberTargets = new Map(), notes = new Set(), active = new Set(), pending = [], prunePending = false
  const attempted = new Map(), inFlight = new Set()
  function schedule() {
    if (!live || scheduled || !pending.length) return
    scheduled = true
    queueMicrotask(pump) // Initial picker binds first; never steal its grant.
  }
  function pump() {
    scheduled = false
    if (!live) return
    for (const id of inFlight) if (active.has(id)) return
    while (pending.length) {
      const row = pending.shift()
      if (attempted.get(row.id) === row.file.path) continue
      attempted.set(row.id, row.file.path)
      const state = runtime.view(row)?.getSnapshot()
      if (state?.loading || (state?.opened && !state.recoveryPending)) continue
      inFlight.add(row.id)
      void (async () => {
        try {
          const grant = nativeDocument.restore(row.file)
          if (grant) await runtime.bind(row, grant)
        } catch { /* Missing/revoked originals remain explicitly reopenable. */ }
        finally { inFlight.delete(row.id); schedule() }
      })()
      return // Serial among visible choices; a retired read cannot block the next Desk.
    }
  }
  return {
    ownsNote: id => notes.has(id),
    sync(state) {
      if (!live || !state.ready) return
      const { files, selected } = denFileCatalog(state)
      const ids = new Set(files.map(row => row.id))
      const targets = new Map(files.map(({ id, file }) => [id, JSON.stringify([file.path, file.documentId, file.source])]))
      if (!hydrated || !denSameIds(ids, members) || [...targets].some(([id, target]) => target !== memberTargets.get(id))) {
        if (ids.size || members.size || runtime.hasDirty?.()) runtime.syncBoards(files)
        members = ids
        memberTargets = targets
        notes = new Set(files.filter(row => row.file.type === 'note').map(row => row.id))
        prunePending = true
        for (const id of attempted.keys()) if (!members.has(id)) attempted.delete(id)
      }
      // A failed layout read cannot establish that any previous note was closed.
      if (prunePending && !state.storageError) { positions?.prune(notes); prunePending = false }
      const next = new Set(selected.map(row => row.id))
      if (!hydrated || !denSameIds(next, active)) {
        for (const id of active) if (!next.has(id)) attempted.delete(id)
        active = next
        runtime.setActiveSheets?.(active)
      }
      hydrated = true
      if (!nativeDocument) return
      pending = selected.filter(row => row.file.path && attempted.get(row.id) !== row.file.path)
      schedule()
    },
    dispose() { live = false; pending = [] },
  }
}
