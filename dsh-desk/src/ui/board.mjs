import { denActiveFileSheet } from '../den-state.mjs'
import { denNativeSessionMenu, denShouldFocusPane, denToolsExpansion, denSetBoardTools, denSetSessionTools } from '../den-tools.mjs'
import { absentSignal, createDenSignalHook } from './signal.mjs'

const TOOLS_VIEW = 'koishi.den.tools'

export function createBoardView(React, deps, { button, icon, icons, glyph, PaneBoundary }, { FileView, launcherFocus, SheetControls, Tabs, SessionBoard }) {
  const { createElement: h, useState, useLayoutEffect, useEffect, useRef, memo } = React
  const { store, actions, WebBoard, TerminalBody, refreshGeometry, createPortal, locale } = deps
  const useSignal = createDenSignalHook(React)

  return memo(function Pane({ board, title, webTabs, width, metrics, active, onDesk, visible, warmed, stripRef, overlayMeasure, t,
    SessionProvider, renderSlot, renderFactorySlot, register, rail, railOrder, badges, toolsHosting, anchoredTools, useSessionAccess,
    sessionSummary, sessionConfirmed, catalogError, mainSessionId, archived }) {
    const [delta, setDelta] = useState(null)
    const [settled, setSettled] = useState(false)
    const [chosen, setChosen] = useState('chat')
    const [headerTarget, setHeaderTarget] = useState(null)
    const [fileHeadTarget, setFileHeadTarget] = useState(null)
    const boardWidth = delta ?? width
    // Never accept an extension view as a substitute for native Tools.
    const views = useSignal(deps.views)
    const knownViews = React.useMemo(() => views.filter(item => item.id !== TOOLS_VIEW), [views])
    const view = knownViews.some(item => item.id === chosen) ? chosen : 'chat'
    const drag = useRef(null)
    const area = useRef(null)
    const putRef = React.useCallback(element => register(board.id, element), [register, board.id])
    useEffect(() => {
      if (!warmed || settled) return
      const frame = requestAnimationFrame(() => setSettled(true))
      return () => cancelAnimationFrame(frame)
    }, [warmed, settled])
    const { canResize, available } = metrics
    // A gesture is relative to the geometry captured at pointer-down. Changing
    // the gap or viewport must not commit that pixel delta under a new ratio.
    useLayoutEffect(() => {
      if (!drag.current) return
      const { target, id } = drag.current
      drag.current = null
      setDelta(null)
      if (target.hasPointerCapture?.(id)) target.releasePointerCapture(id)
    }, [metrics, width, onDesk])
    const boundWidth = value => {
      const next = metrics.paneWidth(metrics.manualRatio(value))
      return (next - width) * (value - width) > 0 ? next : width
    }
    const resize = next => {
      if (next === width) return
      store.resizeBoard(board.id, metrics.manualRatio(next))
      refreshGeometry?.()
    }
    const startDrag = event => {
      if (!canResize || event.button !== 0 || drag.current) return
      event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId)
      drag.current = { id: event.pointerId, start: event.clientX, base: width, target: event.currentTarget }
      setDelta(width)
    }
    const finishDrag = (event, commit) => {
      const gesture = drag.current
      if (!gesture || gesture.id !== event.pointerId) return
      drag.current = null; setDelta(null)
      if (commit) resize(boundWidth(gesture.base + event.clientX - gesture.start))
    }
    const protectedBoard = board.pinned || (board.kind === 'web' && board.sheets.some(sheet => sheet.pinId))
    const fileSheet = denActiveFileSheet(board)
    const displayedKind = fileSheet ? 'file' : board.kind
    const sheetControls = board.kind === 'web' || fileSheet ? h(SheetControls, { board, fileSheet, webTabs, visible: onDesk && visible, t }) : null
    const bodyHidden = !onDesk || !visible || (!active && !settled)
    const sessionId = sessionConfirmed && board.kind === 'session' ? board.sessionId : null
    const expansion = React.useMemo(() => denToolsExpansion(toolsHosting, sessionId), [toolsHosting, sessionId])
    const expanded = useSignal(expansion ?? absentSignal)
    const embeddedTools = expansion !== null && typeof expanded === 'boolean'
    const toolsActive = embeddedTools && active && !bodyHidden
    const anchored = !toolsHosting && active && !bodyHidden && Boolean(sessionId && anchoredTools?.sessionId === sessionId)
    const canShowTools = embeddedTools || anchored
    const toolsOpen = anchored ? anchoredTools.expanded : toolsActive && expanded
    const selectView = id => {
      if (!onDesk || !actions.inMain()) return
      if (canShowTools) {
        try {
          const open = id === TOOLS_VIEW
          if (anchored) {
            if (!denSetSessionTools(deps.rightbar, sessionId, open)) return
          } else if (!denSetBoardTools(store, deps.toolsHosting, toolsHosting, board.id, sessionId, open)) return
        } catch { actions.reportError(); return }
      }
      if (id !== TOOLS_VIEW) setChosen(id)
    }
    // Intersection/settling can lift inert after the rail's placement frame.
    useLayoutEffect(() => { if (board.kind === 'web') refreshGeometry?.() }, [board.kind, bodyHidden, displayedKind])
    const focusOnContent = React.useCallback(() => { if (!active && !launcherFocus.restoring) actions.focus(board.id, { pan: false }) }, [active, board.id])
    // Parking a browser hides its geometry; its core-owned carrier stays mounted.
    const webBody = board.kind === 'web' ? h('div', { className: 'kden-board-web-body', hidden: !!fileSheet }, h(PaneBoundary, { t },
      h(WebBoard, { board, stripRef, t, visible: onDesk && !fileSheet, selected: active, onFocus: focusOnContent }))) : null
    let body = null
    if ((warmed || active) && board.kind === 'terminal') body = TerminalBody
      ? h(TerminalBody, { board, visible: onDesk && visible, language: locale(), onRetryTerminal: actions.retryTerminal, onOpenLink: actions.openTerminalLink, onRemoveTerminal: actions.removeUnavailableTerminal })
      : h('div', { className: 'kden-empty', role: 'alert' }, t('terminalUnavailable'),
        button(t('removeTerminalBoard'), t('removeTerminalBoard'), () => actions.removeUnavailableTerminal(board.id)))
    const menuProps = sessionConfirmed && denNativeSessionMenu(board, sessionSummary, onDesk, t('sessionMore'))
    const sessionMenu = menuProps ? renderFactorySlot?.('contextMenu.button', menuProps) : null
    if (board.kind === 'session' && (warmed || active)) body = !sessionConfirmed
      ? h('div', { className: 'kden-empty', role: 'status' }, t(catalogError ? 'sessionUnavailable' : 'loading'))
      : h(SessionBoard, { SessionProvider, renderSlot, renderFactorySlot, t, view,
        embeddedTools, toolsActive, toolsOpen,
        headerTarget: onDesk && (visible || active) ? headerTarget : null, boardWidth,
        showOverlay: active && onDesk && visible && !toolsOpen, area, stripRef, overlayMeasure,
        pane: { boardId: board.id, sessionId: board.sessionId, summary: sessionSummary, focused: active && onDesk, archived, mainSessionId,
          canInteract: !bodyHidden && !toolsOpen && !fileSheet, presetName: badges?.presetName } })
    const focusPane = event => { if (denShouldFocusPane(event)) focusOnContent() }
    const fileBody = fileSheet && FileView ? h(PaneBoundary, { t, key: fileSheet.id },
      h(FileView, { board: { id: fileSheet.id, kind: 'file', file: fileSheet.file },
        ownerBoardId: board.id, visible: onDesk && (visible || active), t, useSessionAccess,
        render: ({ controls, body: content }) => h(React.Fragment, null,
          fileHeadTarget ? createPortal(controls, fileHeadTarget) : null, content),
      })) : null
    return h('section', { className: 'kden-board', ref: putRef, hidden: !onDesk,
      'data-den-drop-session': sessionId ?? undefined,
      'data-den-drop-paused': sessionId && (bodyHidden || toolsOpen || fileSheet || view !== 'chat') ? '' : undefined,
      'data-den-tools-owner': anchored || undefined,
      'data-current': active, 'data-board-id': board.id, 'aria-label': title, style: { order: railOrder, '--kden-board-w': `${boardWidth}px` },
      onPointerDownCapture: focusPane, onFocusCapture: focusPane },
      h('header', { className: 'kden-board-head' },
        h('span', { className: 'kden-board-kind', title: t(displayedKind) }, icon(icons[displayedKind], 14)),
        button(title, title, () => actions.focus(board.id), { ...rail.handleTitle(board.id), className: 'kden-btn kden-board-title', 'aria-current': active || undefined }),
        badges?.presetName || badges?.directCount ? h('span', { className: 'kden-board-meta' },
          badges.presetName ? h('span', { className: 'kden-preset-name', title: t('preset') + ': ' + badges.presetName }, badges.presetName) : null,
          badges.directCount ? h('span', null, badges.directCount + t(badges.directCount === 1 ? 'subagentOne' : 'subagentMany')) : null) : null,
        board.kind === 'session' ? h('div', { className: 'kden-head-animations', ref: setHeaderTarget }) : null,
        h('div', { className: 'kden-head-tools' },
          fileSheet ? h('div', { className: 'kden-file-head-target', ref: setFileHeadTarget }) : null, sessionMenu, sheetControls,
          protectedBoard ? h('span', { className: 'kden-pin', role: 'img', 'aria-label': t('pin') }, '◆')
            : glyph('close', t('closeBoard'), () => actions.closeBoard(board.id)))),
      sessionId && (knownViews.length || canShowTools) ? h(Tabs, {
        variant: 'view', label: t('view'), items: [{ id: 'chat', label: t('chat') }, ...knownViews,
          ...(canShowTools ? [{ id: TOOLS_VIEW, label: t('tools') }] : [])],
        selected: toolsOpen ? TOOLS_VIEW : view, onSelect: selectView,
      }) : null,
      h('div', { key: 'body', ref: area, className: 'kden-board-body', inert: bodyHidden || undefined }, webBody, fileBody,
        body ? h(PaneBoundary, { t }, body) : null),
      canResize ? h('div', { className: 'kden-resize', role: 'separator', tabIndex: 0, 'aria-orientation': 'vertical', 'aria-label': t('width'),
        'aria-valuenow': Math.max(35, Math.round(boardWidth / available * 100)), 'aria-valuemin': 35, 'aria-valuemax': 100,
        onPointerDown: startDrag,
        onPointerMove: event => { if (drag.current?.id === event.pointerId) { setDelta(boundWidth(drag.current.base + event.clientX - drag.current.start)); refreshGeometry?.() } },
        onPointerUp: event => finishDrag(event, true), onPointerCancel: event => finishDrag(event, false), onLostPointerCapture: event => finishDrag(event, false),
        onKeyDown: event => { if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); event.stopPropagation(); resize(boundWidth(width + (event.key === 'ArrowRight' ? 24 : -24))) } },
      }) : null)
  })
}
