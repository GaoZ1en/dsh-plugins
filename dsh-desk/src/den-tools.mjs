import { denActive } from './den-controller.mjs'

export { denCanEditBlankSession, denSessionPhase } from './den-session-policy.mjs'

// Badges and blank composers share one read. Only a valid roster (including
// an empty one) is cached; failures wait for the next caller, never a timer.
export function createDenPresetReader(signal, list) {
  let flight
  return () => {
    if (flight) return flight
    flight = Promise.resolve().then(list).then(result => {
      const options = result?.value?.presets
      if (!result?.ok || !Array.isArray(options) || !options.every(item => typeof item?.id === 'string')) throw Error('invalid roster')
      signal.set({ phase: 'ready', options })
    }).catch(() => {
      flight = undefined
      signal.set({ phase: 'error', options: [] })
    })
    signal.set({ phase: 'loading', options: [] })
    return flight
  }
}

export function denSessionBadges(summary, projection, presets) {
  const preset = summary?.projectionValues?.agentPreset
  const presetName = typeof preset === 'string' ? presets.find(item => item.id === preset)?.name || preset : null
  const catalog = projection?.values?.subagentCatalog ?? summary?.projectionValues?.subagentCatalog
  return { presetName, directCount: Array.isArray(catalog) ? catalog.length : 0 }
}

// Capture the Session owned by this pane, never the globally selected one.
export function denNativeSessionMenu(board, summary, visible, label) {
  if (board?.kind !== 'session' || !visible || summary?.removed || typeof board.sessionId !== 'string' || !board.sessionId) return null
  return { target: { kind: 'sessionHeader', value: { sessionId: board.sessionId } }, label, size: 'sm' }
}

// The native ellipsis owns its target; neither its trigger (including its
// SVG) nor a portaled menu should select another Desk pane on the way there.
export function denShouldFocusPane(event) {
  return event.currentTarget.contains(event.target) && !event.target?.closest?.('[data-context-menu-trigger]')
}

// Tools is an optional, per-Session capability. Never substitute the shell's
// global selection when this Session or its native host isn't ready yet.
export function denToolsExpansion(hosting, sessionId) {
  if (!sessionId || typeof hosting?.expanded !== 'function' || typeof hosting.setExpanded !== 'function') return null
  const signal = hosting.expanded(sessionId)
  return typeof signal?.getSnapshot === 'function' && typeof signal.subscribe === 'function' ? signal : null
}

// A queued click can outlive the provider or the board it was rendered for.
// The capture handlers focus the owning board before any tab action runs.
export function denSetBoardTools(store, source, hosting, boardId, sessionId, open) {
  if (!hosting || source?.getSnapshot() !== hosting || !sessionId) return false
  const { board } = denActive(store.getSnapshot())
  if (board?.kind !== 'session' || board.id !== boardId || board.sessionId !== sessionId || !store.sessionConfirmed(sessionId)) return false
  const expanded = denToolsExpansion(hosting, sessionId)?.getSnapshot()
  if (typeof expanded !== 'boolean') return false
  if (expanded !== open) hosting.setExpanded(sessionId, open)
  return true
}

// Claim every Session board, not only the visible one. A background Desk must
// never send its open surface back to the application's outer right column.
export function createDenToolsPlacement(store) {
  let previous
  return {
    subscribe: listener => store.subscribe(listener),
    getSnapshot() {
      const state = store.getSnapshot()
      const { board } = denActive(state)
      const active = board?.kind === 'session' && store.sessionConfirmed(board.sessionId) ? board.sessionId : undefined
      const sessions = state.desks.flatMap(desk => desk.boards.flatMap(item => item.kind === 'session' ? [item.sessionId] : []))
      if (previous && previous.active === active && previous.sessions.length === sessions.length && sessions.every((id, i) => previous.sessions[i] === id)) return previous
      previous = { sessions, active, ownsMain: true }
      return previous
    },
  }
}

// Keep the official Rightbar instance (including document/terminal tab owners)
// mounted in its original slot. Only docked geometry changes while Den is main.
export const DEN_TOOLS_STYLE = `
@supports (left:anchor(--den-content left)) and (anchor-name:--den-content) {
  :has(> [data-rightbar-col]) > :has(.kden[data-den-tools]) {grid-column:2 / -1}
  :has(> [data-rightbar-col]):has(.kden[data-den-tools]) > [data-side=rightbar] {display:none}
  :has(> [data-rightbar-col]):has(.kden[data-den-tools]) > [data-rightbar-col] {background:transparent;pointer-events:none}
  .kden[data-den-tools] .kden-strip {anchor-name:--den-strip}
  .kden[data-den-tools] [data-den-tools-owner] .kden-board-body {anchor-name:--den-content}
  :has(> [data-rightbar-col]):has(.kden[data-den-tools]) > [data-rightbar-col] [data-sidebar-right-panel] {
    position:fixed;position-anchor:--den-content;left:max(anchor(--den-content left, 100vw), anchor(--den-strip left, 100vw));
    right:max(anchor(--den-content right, 0px), anchor(--den-strip right, 0px));
    top:anchor(--den-content top, 100vh); bottom:anchor(--den-content bottom, 0px);
    width:auto!important;max-width:none!important;--dsh-dockkit-dock-layer:12;
  }
  :has(> [data-rightbar-col]):has(.kden[data-den-tools]) > [data-rightbar-col] [data-sidebar-right-panel] [data-dockkit-host='dock'] {
    --dsh-dockkit-strip-inline-start:10px;
  }
  .kden[data-den-tools] [data-den-tools-owner] .kden-conversation-layer[inert] {
    visibility:hidden;pointer-events:none;
  }
}
`

export function denInlineToolsOwner(board, visible, mainId, mountedId, panel) {
  return visible && board?.kind === 'session' && board.sessionId && board.sessionId === mainId
    && mainId === mountedId && panel?.sessionId === mountedId ? board.id : null
}

// The host keeps background Sessions mounted. Only its foreground panel can
// supply an anchor target; a missing host/marker leaves native geometry intact.
export function observeDenTools(strip, publish, Observer = globalThis.MutationObserver) {
  const host = strip?.closest(':has(> [data-rightbar-col])')?.querySelector(':scope > [data-rightbar-col]')
  if (!host || !Observer) { publish(null); return }
  let live = true, previous
  const update = () => {
    if (!live) return
    const panel = host.querySelector('[data-sidebar-right-session]:not([data-sidebar-right-panel]):not([hidden]) [data-sidebar-right-panel]')
    const sessionId = panel?.getAttribute('data-sidebar-right-session'), expanded = panel?.hasAttribute('data-sidebar-right-open')
    if (previous !== undefined && previous?.sessionId === (sessionId ?? undefined) && previous?.expanded === expanded) return
    previous = sessionId ? { sessionId, expanded } : null
    publish(previous)
  }
  update()
  const observer = new Observer(update)
  observer.observe(host, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'data-sidebar-right-open', 'data-sidebar-right-session'] })
  return () => { live = false; observer.disconnect() }
}

export function denSetSessionTools(rightbar, sessionId, expanded) {
  if (!sessionId || rightbar?.mounted?.getSnapshot() !== sessionId) return false
  if (rightbar.isExpanded() !== expanded) rightbar.toggleExpanded()
  return true
}
