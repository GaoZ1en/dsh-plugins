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
