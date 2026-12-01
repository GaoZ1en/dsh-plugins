// Keep the official Rightbar instance (including document/terminal tab owners)
// mounted in its original slot. Only docked geometry changes while Den is main.
const DEN_TOOLS_STYLE = `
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

// Resolve against the native Session owner immediately before invoking any
// controller command. A stale click cannot send a tool into another Session.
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

function denBoundSession(pane, boundId, session) {
  return Boolean(boundId && pane?.sessionId === boundId && session?.sessionId === boundId
    && !pane.summary?.removed && !session.removed && session.openState !== 'error')
}

// Layout is independent of the active Desk board. Keep the one native docked
// composer mounted; the separate pre-first-turn controls have their own gate.
export function denSessionPhase(pane, boundId, session, hasActiveTargets) {
  if (!denBoundSession(pane, boundId, session)) return 'unavailable'
  if (hasActiveTargets || session.running || (!session.blank && !session.awaitingFirstTurn) || session.promptAttempted) return 'active'
  return pane.summary?.blank !== true && session.openState === 'loading' ? 'settling' : 'active'
}

export function denCanEditBlankSession(pane, boundId, session, hasActiveTargets) {
  return denBoundSession(pane, boundId, session) && pane.summary?.blank === true && !pane.archived
    && session.blank === true && !session.subagent && !session.running && !session.promptAttempted
    && !session.awaitingFirstTurn && !session.pendingSubmissions?.length && !hasActiveTargets
}

// The native ellipsis owns its target; neither its trigger (including its
// SVG) nor a portaled menu should select another Desk pane on the way there.
export function denShouldFocusPane(event) {
  return event.currentTarget.contains(event.target) && !event.target?.closest?.('[data-context-menu-trigger]')
}

export function denSetSessionTools(rightbar, sessionId, expanded) {
  if (!sessionId || rightbar?.mounted?.getSnapshot() !== sessionId) return false
  if (rightbar.isExpanded() !== expanded) rightbar.toggleExpanded()
  return true
}
