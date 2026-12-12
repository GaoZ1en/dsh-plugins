import { denSessionPhase } from '../den-session-policy.mjs'
import { createBlankSessionDock } from './blank-session.mjs'

// Stage follows the rail's visible slice, not the full board when it is panned offscreen.
export function denOverlaySpan(body, railLeft, railWidth) {
  const left = Math.max(body.left, railLeft)
  const right = Math.min(body.right, railLeft + railWidth)
  return right > left ? { left: left - body.left, width: right - left } : { left: 0, width: 0 }
}

export function createSessionViews(React, deps, controls, { launcherFocus, DeskContextMenu, DirectoryView }) {
  const { createElement: h, useState, useLayoutEffect, memo } = React
  const { retainSession, createPortal } = deps
  const { button } = controls
  // Reuse the host's ConversationSession, including its draft persistence,
  // without forcing every board to follow the shell's selected View.
  const BoardView = React.createContext('chat')
  const BlankDockScope = React.createContext(null)
  const BlankSessionDock = createBlankSessionDock(React, deps, controls, { BlankDockScope, launcherFocus, DeskContextMenu, DirectoryView })
  function DenBoardView({ renderSlot }) { return renderSlot('conversation.session', { view: React.useContext(BoardView) }) }
  const DEN_EMBEDDED_VIEWS = { views: DenBoardView }

  function EmbeddedSession({ useSession, useConversation, renderFactorySlot, t, retry, pane, inputActions, sessionId, view = 'chat' }) {
    const hasActiveTargets = useConversation(snapshot => snapshot?.activeTargets?.size > 0)
    const phase = useSession(session => denSessionPhase(pane, sessionId, session, hasActiveTargets))
    const available = phase !== 'unavailable'
    useLayoutEffect(() => {
      if (!available || typeof inputActions?.insertQuote !== 'function') return
      return deps.fileQuotes?.register(sessionId, text => inputActions.insertQuote(text))
    }, [available, sessionId, inputActions])
    if (!available) return h('div', { className: 'kden-empty', role: 'alert' }, t('sessionUnavailable'),
      button(t('retry'), t('retry'), retry))
    return h(BoardView.Provider, { value: view }, h(deps.PromptSessionScope.Provider, { value: sessionId },
      h(BlankDockScope.Provider, { value: { ...pane, view } },
        renderFactorySlot('conversation.content', { variant: 'embedded', phase, hero: false, fileDropArea: !pane.canInteract ? 'none' : view === 'chat' ? 'conversation' : 'composer' }, {
          slots: DEN_EMBEDDED_VIEWS,
          fallback: h('div', { className: 'kden-empty', role: 'alert' }, t('sessionUnavailable')),
        }))))
  }

  function SessionOverlay({ area, stripRef, overlayMeasure, boardWidth, renderSlot }) {
    const [span, setSpan] = useState(null)
    useLayoutEffect(() => {
      const measure = () => {
        const body = area.current
        const strip = stripRef.current
        if (!body || !strip) return
        const railLeft = strip.getBoundingClientRect().left + strip.clientLeft
        const next = denOverlaySpan(body.getBoundingClientRect(), railLeft, strip.clientWidth)
        setSpan(previous => previous?.left === next.left && previous.width === next.width ? previous : next)
      }
      overlayMeasure.current = measure
      measure()
      return () => { if (overlayMeasure.current === measure) overlayMeasure.current = null }
    }, [area, stripRef, overlayMeasure, boardWidth])
    return span?.width > 0 ? h('div', { className: 'kden-session-overlay', inert: true, style: span },
      renderSlot('koishi.den.session.overlay', { boardWidth: span.width })) : null
  }

  const SessionBoard = memo(function SessionBoard({ pane, SessionProvider, renderSlot, renderFactorySlot, retry, t, view, headerTarget,
    showOverlay, area, stripRef, overlayMeasure, boardWidth, embeddedTools, toolsActive, toolsOpen }) {
    const [retained, setRetained] = useState(null)
    const [attempt, setAttempt] = useState(0)
    useLayoutEffect(() => {
      setRetained({ id: pane.sessionId, reference: retainSession(pane.sessionId, attempt > 0) })
    }, [pane.sessionId, attempt])
    const unavailable = () => h('div', { className: 'kden-empty', role: 'alert' }, t('sessionUnavailable'),
      button(t('retry'), t('retry'), () => setAttempt(value => value + 1)))
    const reference = retained?.id === pane.sessionId ? retained.reference : null
    if (!reference) return unavailable()
    // The body overlay is a sibling of the conversation; the header portal keeps the same Session scope.
    return h(SessionProvider, { session: reference, empty: unavailable },
      h('div', { className: 'kden-conversation-layer', inert: toolsOpen || undefined,
        'data-den-native-tools': toolsOpen ? '' : undefined },
        renderSlot('koishi.den.session', { view, pane, retry: () => { retry?.(); setAttempt(value => value + 1) } })),
      embeddedTools ? renderFactorySlot('sidebar.right.surface', { placement: 'embedded', active: toolsActive,
        width: Math.max(1, boardWidth - 2), viewportWidth: window.innerWidth, canShow: true }) : null,
      showOverlay ? h(SessionOverlay, { area, stripRef, overlayMeasure, boardWidth, renderSlot }) : null,
      headerTarget ? createPortal(renderSlot('koishi.den.session.header.animations', { boardWidth }), headerTarget) : null)
  })

  return { EmbeddedSession, BlankSessionDock, SessionBoard }
}
