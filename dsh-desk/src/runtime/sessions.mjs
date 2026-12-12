import { createWorkspaceOrderStore } from '../../modules/tabs/src/workspace-order.mjs'
import { closeDenResources } from '../den-client-lifetime.mjs'
import { createDenSignal } from '../den-controller.mjs'
import { createDenPresetReader } from '../den-tools.mjs'

// One reference per Session, not per render. Visibility, Desk transfers and
// panel switches do not terminate a binding; removing its last board does.
export function retainDeskSessions(store, retain, onStop) {
  const refs = new Map()
  let stopped = false
  const release = id => {
    const reference = refs.get(id)
    refs.delete(id)
    return reference.release()
  }
  onStop(() => {
    stopped = true
    return closeDenResources(Array.from(refs.keys(), id => () => release(id)))
  })
  onStop(store.subscribe(() => {
    const live = new Set(store.getSnapshot().desks.flatMap(desk => desk.boards
      .filter(board => board.kind === 'session').map(board => board.sessionId)))
    for (const id of refs.keys()) if (!live.has(id)) release(id)
  }))
  return (id, retry) => {
    if (stopped) return null
    if (retry && refs.has(id)) release(id)
    if (refs.has(id)) return refs.get(id)
    try {
      const reference = retain(id)
      // Failed history loads are displayed by the bound board, with retry.
      void reference.ready.catch(() => {})
      refs.set(id, reference)
      return reference
    } catch { return null }
  }
}

function conversationViews({ slots, locale }, developerViews, onStop) {
  const views = createDenSignal([])
  const update = () => {
    const next = []
    for (const entry of slots.entries?.('conversation.view') ?? []) {
      const { id, label } = entry.options ?? {}
      if (!id || id === 'chat' || (id === 'trajectory' && !developerViews?.getSnapshot()) || next.some(item => item.id === id)) continue
      let text
      try { text = typeof label === 'function' ? label() : label } catch {}
      if (text) next.push({ id, label: text })
    }
    if (JSON.stringify(next) !== JSON.stringify(views.getSnapshot())) views.set(next)
  }
  onStop(slots.subscribe?.('conversation.view', update))
  onStop(locale.subscribe(update))
  onStop(developerViews?.subscribe(update))
  update()
  return views
}

export function connectDeskSessions(ctx, host, store, onStop) {
  const { sessionList, workspaceList, uiWorkspace, layout, storage, developerViews, retain, listPresets,
    readBoundSession, readBoundInput, createWorkspaceSession, selectSessionPreset,
    chooseWorkspace, listDirectory, createDirectory, toggleSidebar } = host
  const presets = createDenSignal({ phase: 'idle', options: [] })
  return {
    controller: { sessionList, workspaceList, uiWorkspace, layout, storage,
      readBoundSession, readBoundInput, createWorkspaceSession, selectSessionPreset },
    view: { sessionList, workspaceList, uiWorkspace, chooseWorkspace, listDirectory, createDirectory, toggleSidebar,
      presets, readPresets: createDenPresetReader(presets, listPresets),
      workspaceOrder: createWorkspaceOrderStore(() => storage),
      codingTools: developerViews, views: conversationViews(ctx, developerViews, onStop),
      retainSession: retainDeskSessions(store, retain, onStop) },
  }
}
