import { createWorkspaceOrderStore } from '../../modules/tabs/src/workspace-order.mjs'
import { closeDenResources } from '../den-client-lifetime.mjs'
import { createDenSignal, denActive } from '../den-controller.mjs'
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

// A navigation can precede the Session mount, or reuse an already mounted
// editor. Join those events once, after dialog restoration and rail placement.
export function createDeskComposerFocus({ win, layout, focusBoundInput }, store, onStop) {
  let pending, ready, frame
  function cancel() {
    if (!pending) return
    pending.events.abort()
    clearTimeout(pending.timeout)
    pending = undefined
    if (frame !== undefined) win.cancelAnimationFrame(frame)
    frame = undefined
  }
  function current() {
    const { board } = denActive(store.getSnapshot())
    return pending && board?.id === pending.id && board.sessionId === pending.sessionId && layout.panelInfo.getSnapshot().activePanelId === null
  }
  function schedule() {
    if (!pending || ready?.id !== pending.id || ready.sessionId !== pending.sessionId || pending.scheduled) return
    const ticket = pending
    ticket.scheduled = true
    const commit = () => {
      if (pending !== ticket) return
      ticket.scheduled = false
      frame = undefined
      if (ready?.id !== ticket.id || ready.sessionId !== ticket.sessionId) return
      const doc = win.document
      // Look only at the focus chain, not every retained transcript. A native
      // mount may have already restored the caret in this very composer.
      const active = doc.activeElement
      const alreadyFocused = active?.isContentEditable && ready.area?.current?.contains(active)
      const allowed = current() && doc.hasFocus() && !alreadyFocused && !active?.closest('dialog:modal, [aria-modal="true"]')
      cancel()
      if (allowed) focusBoundInput(ticket.sessionId)
    }
    // A live editor can take the next keystroke as soon as the current
    // commit finishes. An open picker must finish its native close first.
    if (win.document.activeElement?.closest('dialog:modal')) frame = win.requestAnimationFrame(commit)
    else queueMicrotask(commit)
  }
  const invalidate = () => { if (pending && !current()) cancel() }
  onStop(store.subscribe(invalidate))
  onStop(layout.panelInfo.subscribe(invalidate))
  onStop(cancel)
  return {
    request(id, sessionId) {
      cancel()
      const events = new AbortController()
      pending = { id, sessionId, events, timeout: setTimeout(cancel, 2000) }
      // A later gesture wins, even if it stays on the same board. Don't
      // treat dialog.close() restoring the previous element as user input.
      for (const type of ['pointerdown', 'keydown', 'wheel']) {
        win.addEventListener(type, cancel, { capture: true, passive: true, signal: events.signal })
      }
      win.addEventListener('blur', cancel, { signal: events.signal })
      schedule()
    },
    pending: () => !!pending,
    attach(id, sessionId, area) {
      const owner = ready = { id, sessionId, area }
      schedule()
      return () => { if (ready === owner) ready = undefined }
    },
  }
}

export function connectDeskSessions(ctx, host, store, onStop) {
  const { sessionList, workspaceList, uiWorkspace, layout, storage, developerViews, retain, listPresets,
    readBoundSession, readBoundInput, createWorkspaceSession, selectSessionPreset,
    chooseWorkspace, listDirectory, createDirectory, toggleSidebar } = host
  const presets = createDenSignal({ phase: 'idle', options: [] })
  const composerFocus = createDeskComposerFocus(host, store, onStop)
  return {
    controller: { sessionList, workspaceList, uiWorkspace, layout, storage, requestComposer: composerFocus.request,
      readBoundSession, readBoundInput, createWorkspaceSession, selectSessionPreset },
    view: { sessionList, workspaceList, uiWorkspace, chooseWorkspace, listDirectory, createDirectory, toggleSidebar, composerFocus,
      presets, readPresets: createDenPresetReader(presets, listPresets),
      workspaceOrder: createWorkspaceOrderStore(() => storage),
      codingTools: developerViews, views: conversationViews(ctx, developerViews, onStop),
      retainSession: retainDeskSessions(store, retain, onStop) },
  }
}
