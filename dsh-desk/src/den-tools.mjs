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
  return { presetName, directCount: Array.isArray(catalog) ? catalog.length : summary?.directCount ?? 0 }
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
