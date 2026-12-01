import { denReadNotePosition } from './den-note-position.mjs'

const DEN_NOTE_POSITION_KEY = 'koishi.desk.notePositions.v1'
const DEN_NOTE_POSITION_CAPACITY = 128
const denNotePositionValidBoard = id => typeof id === 'string' && id.length > 0 && id.length <= 128 && !/[\u0000-\u001f\u007f]/u.test(id)

// Independent of the layout and the access ledger: only anonymous board keys
// and validated position numbers, never content, file paths, or authority.
export function createDenNotePositionStore(storage) {
  const records = new Map(), drafts = new Map()
  try {
    const raw = storage?.getItem(DEN_NOTE_POSITION_KEY)
    if (typeof raw === 'string' && raw.length <= 128_000) {
      const rows = JSON.parse(raw)
      if (Array.isArray(rows)) for (const pair of rows.slice(-DEN_NOTE_POSITION_CAPACITY)) {
        if (!Array.isArray(pair) || !denNotePositionValidBoard(pair[0])) continue
        const value = denReadNotePosition(pair[1])
        if (value) records.set(pair[0], value)
      }
    }
  } catch {}
  function persist() {
    try { storage?.setItem(DEN_NOTE_POSITION_KEY, JSON.stringify([...records])) } catch {}
  }
  return {
    get: id => drafts.get(id) ?? records.get(id) ?? null,
    remember(id, raw) {
      if (!denNotePositionValidBoard(id)) return false
      const value = denReadNotePosition(raw)
      if (!value) return false
      drafts.delete(id); drafts.set(id, value)
      while (drafts.size > DEN_NOTE_POSITION_CAPACITY) drafts.delete(drafts.keys().next().value)
      return true
    },
    set(id, raw) {
      if (!denNotePositionValidBoard(id)) return false
      const value = denReadNotePosition(raw)
      if (!value) return false
      drafts.delete(id)
      if (JSON.stringify(value) === JSON.stringify(records.get(id))) return false
      records.delete(id); records.set(id, value)
      while (records.size > DEN_NOTE_POSITION_CAPACITY) records.delete(records.keys().next().value)
      persist()
      return true
    },
    prune(ids) {
      const keep = new Set(ids)
      let changed = false
      for (const id of drafts.keys()) if (!keep.has(id)) drafts.delete(id)
      for (const id of records.keys()) if (!keep.has(id)) { records.delete(id); changed = true }
      if (changed) persist()
    },
  }
}
