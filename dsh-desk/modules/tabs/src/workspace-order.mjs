export const WORKSPACE_ORDER_KEY = 'koishi.tab.workspaceOrder.v1'
export function workspaceOrderIds(value) {
  if (!Array.isArray(value)) throw new Error('workspace-order-invalid')
  return [...new Set(value.filter((id) => typeof id === 'string' && id.length > 0))]
}
export function orderedWorkspaceIds(items, saved) {
  const host = [...new Set(items.map((item) => item.workspaceId))]
  return [...saved.filter((id) => host.includes(id)), ...host.filter((id) => !saved.includes(id))]
}
export function moveWorkspace(items, saved, id, action) {
  if (action === 'reset') return []
  const ids = orderedWorkspaceIds(items, saved)
  const index = ids.indexOf(id)
  if (index < 0) throw new Error('workspace-missing')
  const target = action === 'top' ? 0 : action === 'up' ? Math.max(0, index - 1)
    : action === 'down' ? Math.min(ids.length - 1, index + 1) : -1
  if (target < 0) throw new Error('workspace-order-action')
  ids.splice(index, 1)
  ids.splice(target, 0, id)
  return ids
}
export function createWorkspaceOrderStore(storage) {
  let snapshot = Object.freeze({ ids: Object.freeze([]), error: false })
  const listeners = new Set()
  const read = () => {
    const raw = storage().getItem(WORKSPACE_ORDER_KEY)
    return raw === null ? [] : workspaceOrderIds(JSON.parse(raw))
  }
  const publish = (ids, error) => {
    snapshot = Object.freeze({ ids: Object.freeze(ids.slice()), error })
    for (const listener of [...listeners]) listener()
  }
  try { publish(read(), false) } catch { publish([], true) }
  return {
    getSnapshot: () => snapshot,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) },
    change(items, id, action) {
      try {
        // Re-read before every transaction; a read failure must not overwrite existing order.
        const next = moveWorkspace(items, read(), id, action)
        storage().setItem(WORKSPACE_ORDER_KEY, JSON.stringify(next))
        publish(next, false)
        return true
      } catch {
        publish(snapshot.ids, true)
        return false
      }
    },
  }
}
