import { denNoteProject, denNoteRawOffset } from './den-note-engine.mjs'

// CM represents every separator as one position. Remember the original encoding
// even when an edit removes every newline. A mixed file can still be selected
// and quoted, but applying LF-only CM undo records to it would be ambiguous.
export function denCmSourceFormat(raw) {
  const first = /\r\n|\r|\n/u.exec(raw)?.[0] ?? '\n'
  const mixed = first === '\r\n' ? /\r(?!\n)|(?<!\r)\n/u.test(raw) : first === '\r' ? raw.includes('\n') : raw.includes('\r')
  return { bom: raw.startsWith('\uFEFF') ? '\uFEFF' : '', separator: first, mixed }
}

export function createDenNoteSource({ snapshot, readCurrent, commit, save, limit, onLimit, onBlocked }) {
  const sameOwner = value => value?.opened === true && value.id === snapshot.id && value.bindingGeneration === snapshot.bindingGeneration
  if (!sameOwner(snapshot) || readCurrent() !== snapshot || typeof snapshot.text !== 'string') return null
  let expected = snapshot, project = denNoteProject(snapshot.text), format = denCmSourceFormat(snapshot.text), disposed = false, committing = false
  let knownDoc // CM Text identity avoids re-reading an unchanged source projection.
  const live = () => !disposed && !committing && readCurrent() === expected
  const writable = () => live() && expected.readOnly === false && !expected.loading
  const editable = () => writable() && !format.mixed
  const normalizable = () => writable() && format.mixed && !expected.conflict && !expected.saving && project.text.isWellFormed()
  const deny = () => { if (!disposed) onBlocked?.(); return false }
  function publish(raw, stillCurrent = () => true) {
    // The runtime publishes synchronously. Never put rejected bytes into
    // the view or its history, even if a nested observer replaces a grant.
    const max = limit?.() ?? Infinity
    if (Number.isFinite(max) && (raw.length > max || new TextEncoder().encode(raw).length > max)) { onLimit?.(); return false }
    let accepted = false
    committing = true
    try { accepted = commit(raw, expected) === true } finally { committing = false }
    const next = readCurrent()
    if (!accepted || disposed || !sameOwner(next) || next.text !== raw || !stillCurrent()) return deny()
    project = denNoteProject(raw); expected = next
    return true
  }
  return {
    live, editable, normalizable, get snapshot() { return expected }, get project() { return project }, get mixed() { return format.mixed },
    normalize() {
      if (!normalizable()) return deny()
      const raw = format.bom + project.text
      if (!publish(raw)) return false
      format = { bom: format.bom, separator: '\n', mixed: false }
      return true
    },
    sync(next) {
      if (disposed || committing || !sameOwner(next) || readCurrent() !== next) return false
      if (next.text !== project.raw) { project = denNoteProject(next.text); format = denCmSourceFormat(next.text); knownDoc = null }
      expected = next
      return true
    },
    selection(range) {
      if (!live() || !range || range.empty) return null
      const from = denNoteRawOffset(project, range.from), to = denNoteRawOffset(project, range.to)
      return to > from ? { text: project.raw.slice(from, to), from, to } : null
    },
    save() {
      // This is a user request. The provider re-reads the original and checks
      // the exact disk bytes; a stale conflict marker must not block that retry.
      if (!editable() || !expected.dirty || expected.saving) return false
      return save?.(expected)
    },
    // Only dispatchTransactions admits writes. CM may construct speculative
    // state.update() transactions (including snippet plans) that never dispatch.
    dispatch(transactions, view) {
      if (disposed || committing || transactions[0]?.startState !== view.state) return false
      if (transactions.some(tr => tr.docChanged)) {
        if (!editable() || (knownDoc !== view.state.doc && view.state.doc.toString() !== project.text)) return deny()
        const text = transactions.at(-1).newDoc.toString()
        if (!format.bom && text.startsWith('\uFEFF') || text.includes('\r') || !text.isWellFormed()) return deny()
        const raw = format.bom + (format.separator === '\n' ? text : text.replaceAll('\n', format.separator))
        if (raw !== project.raw && !publish(raw, () => view.state === transactions[0].startState)) return false
        knownDoc = transactions.at(-1).newDoc
      }
      view.update(transactions)
      return true
    },
    dispose() { disposed = true },
  }
}
