import { denFileMeta, denFileType } from './den-file-model.mjs'
import { denMatchesPickedDocument } from './den-native-document-client.mjs'

// Picked paths are ledger identities, not proof of readable bytes. Reserve
// only the exact board/path while insertion or a rebind is being handed off.
export function createDenFilePicks({ runtime, sheets, openSheet, selectSheet, register, canOpenInBoard = id => sheets(id, true).length > 0 }) {
  const pending = new Map()
  let disposed = false
  const keyFor = (id, path) => JSON.stringify([id, path])
  const row = sheet => ({ id: sheet.id, kind: 'file', file: sheet.file })
  const stateOf = sheet => runtime.view(row(sheet))?.getSnapshot()
  const sheetFor = (id, sheetId) => sheets(id).find(sheet => sheet.id === sheetId)
  const ownerOf = (id, path) => sheets(id).find(sheet => sheet.file.path === path)

  function start(grant, id, sheetId, matchCurrent = false) {
    const opening = sheetId === undefined
    const ticket = { sheetId }
    let key, handedOff = false
    const rollback = () => { if (pending.get(key) === ticket) pending.delete(key) }
    try {
      if (disposed || !runtime || !grant) return null
      const file = denFileMeta({ name: grant.name, type: grant.type ?? denFileType(grant.name), path: grant.path })
      if (!file || file.path !== grant.path) return null
      const nativePath = grant.handle?.isNativeDocument ? grant.handle.path : undefined
      if (nativePath !== file.path || (grant.handle?.isNativeDocument && !nativePath)) return null
      if (id !== undefined && (opening ? !canOpenInBoard(id) : !sheets(id).length)) return null
      if (!opening && !denMatchesPickedDocument(sheetFor(id, sheetId)?.file, grant)) return null
      if (file.path && id !== undefined) {
        key = keyFor(id, file.path)
        let earlier = pending.get(key)
        if (earlier?.sheetId && !sheetFor(id, earlier.sheetId)) { pending.delete(key); earlier = null }
        const owner = !earlier && ownerOf(id, file.path)
        if (!earlier) {
          ticket.sheetId = owner?.id ?? sheetId
          pending.set(key, ticket) // Claim before insertion, selection or focus notifies observers.
        }
        if (earlier || owner) {
          const ownerId = earlier?.sheetId ?? owner?.id
          if (!ownerId) return null // A reentrant insertion is still allocating its Sheet.
          if ((opening || ownerId !== sheetId) && !selectSheet(id, ownerId, opening)) return null
          const state = owner && opening && stateOf(owner)
          // Recovery displays the carried draft before it has a handle. Only
          // this kind of opened Sheet may accept a fresh initial picker grant.
          if (earlier || (!opening && ownerId !== sheetId) || state?.loading || (state?.opened && !state.recoveryPending))
            return { sheetId: ownerId, bound: true }
        }
      }
      if (!ticket.sheetId) {
        ticket.sheetId = openSheet(file, id)
        if (!ticket.sheetId) return null
        if (id === undefined) id = ticket.sheetId // The first Sheet uses the new board's id.
      }
      const sheet = sheetFor(id, ticket.sheetId)
      if (!sheet || !denMatchesPickedDocument(sheet.file, grant)) return null
      if (sheet.file.source && (!matchCurrent || !stateOf(sheet)?.opened)) return null
      const persist = file.path && !sheet.file.path ? () => {
        const live = sheetFor(id, ticket.sheetId)
        if (disposed || !live || !denMatchesPickedDocument(live.file, grant)) return false
        if (pending.get(key) !== ticket) return false
        const owner = ownerOf(id, file.path)
        if (owner && owner.id !== ticket.sheetId) return false
        return register(id, ticket.sheetId, file)
      } : undefined
      const bound = runtime.bind(row(sheet), { ...grant, persist })
      handedOff = true // bind owns release on rejection, replacement and close.
      return { sheetId: ticket.sheetId, bound: Promise.resolve(bound).catch(() => false).finally(rollback) }
    } finally {
      if (!handedOff) { rollback(); void grant?.release?.() }
    }
  }
  return {
    open(grant, id) { return start(grant, id)?.sheetId ?? false },
    rebind(id, sheetId, grant, matchCurrent) { return start(grant, id, sheetId, matchCurrent)?.bound ?? false },
    dispose() { disposed = true; pending.clear() },
  }
}
