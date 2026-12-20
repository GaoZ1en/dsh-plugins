import { denSessionPhase } from '../den-session-policy.mjs'
import { createSkyScroll, createStarfield } from '../appearance/starfield.mjs'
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
  const Starfield = createStarfield(React, deps.deskPrefs)
  const { button } = controls
  // Reuse the host's ConversationSession, including its draft persistence,
  // without forcing every board to follow the shell's selected View.
  const BoardView = React.createContext('chat')
  const BlankDockScope = React.createContext(null)
  const BlankSessionDock = createBlankSessionDock(React, deps, controls, { BlankDockScope, launcherFocus, DeskContextMenu, DirectoryView })
  function DenBoardView({ renderSlot }) {
    const view = React.useContext(BoardView)
    // Drag eligibility belongs to the surrounding factory, not the transcript.
    return React.useMemo(() => renderSlot('conversation.session', { view }), [renderSlot, view])
  }
  const DEN_EMBEDDED_VIEWS = { views: DenBoardView }
  // RC.1 requires an occurrence owner even when the Hero is disabled. Decline
  // Hero picks: the scoped dock guards a board switch and keeps its draft.
  const declineHeroPick = async () => {}

  function EmbeddedSession({ useSession, useConversation, renderFactorySlot, t, retry, pane, area, inputActions, sessionId, view = 'chat' }) {
    const hasActiveTargets = useConversation(snapshot => snapshot?.activeTargets?.size > 0)
    // Reuse the phase subscription. Background chats need no extra selector
    // or render when the native session finishes opening.
    const candidate = view === 'chat' && pane.focused && pane.canInteract && !pane.archived && pane.mainSessionId === sessionId
    const status = useSession(session => {
      const phase = denSessionPhase(pane, sessionId, session, hasActiveTargets)
      return candidate && phase === 'active' && session.openState === 'open' ? 'focusable' : phase
    })
    const ready = status === 'focusable'
    const phase = ready ? 'active' : status
    const available = phase !== 'unavailable'
    useLayoutEffect(() => {
      if (ready) return deps.composerFocus?.attach(pane.boardId, sessionId, area)
    }, [ready, pane.boardId, sessionId, area])
    useLayoutEffect(() => {
      if (!available || typeof inputActions?.insertQuote !== 'function') return
      return deps.fileQuotes?.register(sessionId, text => inputActions.insertQuote(text))
    }, [available, sessionId, inputActions])
    const fileDropArea = !pane.canInteract ? 'none' : view === 'chat' ? 'conversation' : 'composer'
    const content = React.useMemo(() => available && renderFactorySlot('conversation.content', {
      variant: 'embedded', phase, hero: false, onWorkspaceSelected: declineHeroPick, fileDropArea,
    }, { slots: DEN_EMBEDDED_VIEWS,
      fallback: h('div', { className: 'kden-empty', role: 'alert' }, t('sessionUnavailable')),
    }), [available, sessionId, phase, fileDropArea, renderFactorySlot, t])
    if (!available) return h('div', { className: 'kden-empty', role: 'alert' }, t('sessionUnavailable'),
      button(t('retry'), t('retry'), retry))
    const blank = pane.summary?.blank === true && !pane.archived && view === 'chat'
    return h(BoardView.Provider, { value: view }, h(deps.PromptSessionScope.Provider, { value: sessionId },
      h(BlankDockScope.Provider, { value: blank ? { ...pane, view } : null }, content)))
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
    showOverlay, area, stripRef, overlayMeasure, boardWidth, embeddedTools, toolsActive, toolsOpen, useTheme }) {
    const [retained, setRetained] = useState(null)
    const [attempt, setAttempt] = useState(0)
    const scroll = React.useMemo(createSkyScroll, [pane.sessionId])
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
        onScrollCapture: view === 'chat' ? scroll.capture : undefined,
        'data-den-native-tools': toolsOpen ? '' : undefined,
        style: { '--dsh-conversation-column-width': `${Math.max(1, boardWidth - 2)}px` } },
        renderSlot('koishi.den.session', { view, pane, area, retry: () => { retry?.(); setAttempt(value => value + 1) } }),
        h(Starfield, { key: pane.sessionId, sessionId: pane.sessionId, useTheme, scroll,
          active: view === 'chat' && pane.canInteract && !toolsOpen })),
      // RC.1 uses viewportWidth < 768 only for automatic fullscreen. Keep the
      // real board width and let the native manual fullscreen control decide.
      embeddedTools ? renderFactorySlot('sidebar.right.surface', { placement: 'embedded', active: toolsActive,
        width: Math.max(1, boardWidth - 2), viewportWidth: Math.max(768, window.innerWidth), canShow: true }) : null,
      showOverlay ? h(SessionOverlay, { area, stripRef, overlayMeasure, boardWidth, renderSlot }) : null,
      headerTarget ? createPortal(renderSlot('koishi.den.session.header.animations', { boardWidth }), headerTarget) : null)
  })

  return { EmbeddedSession, BlankSessionDock, SessionBoard }
}
