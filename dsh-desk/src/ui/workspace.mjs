import { denActive, denMainSession, denRailMetrics, denRailPrefs } from '../den-controller.mjs'
import { denActiveFileSheet } from '../den-state.mjs'
import { denSessionBadges } from '../den-tools.mjs'
import { DEN_DIRECTORY_STYLE } from '../den-directory-view.mjs'
import { DEN_STYLE } from './styles.mjs'
import { absentSignal, createDenSignalHook } from './signal.mjs'
import { webSheetLabel } from './sheets.mjs'
import { createWorkspaceRailHook } from './rail.mjs'

// A host catalog publication can replace every row even when only a token
// count changed. Keep subscriptions to the fields actually drawn by Desk.
// Conversation content owns its own live Session, not this summary.
export function deskSessionSelector(sessionIds) {
  const ids = new Set(sessionIds)
  let previous
  return snapshot => {
    const main = denMainSession(snapshot)
    const mainSessionId = ids.has(main) ? main : null
    let changed = !previous || previous.mainSessionId !== mainSessionId || previous.phase !== snapshot.phase
    const rows = Object.create(null)
    for (const id of ids) {
      const row = snapshot.byId?.[id], old = previous?.rows[id]
      const displayTitle = row?.displayTitle, title = row?.title, blank = row?.blank, removed = row?.removed
      const agentPreset = row?.projectionValues?.agentPreset, agentPresetSelectable = row?.projectionValues?.agentPresetSelectable
      const catalog = snapshot.projectionsBySession?.[id]?.values?.subagentCatalog ?? row?.projectionValues?.subagentCatalog
      const directCount = Array.isArray(catalog) ? catalog.length : 0
      if (old && old.displayTitle === displayTitle && old.title === title && old.blank === blank && old.removed === removed &&
          old.projectionValues.agentPreset === agentPreset && old.projectionValues.agentPresetSelectable === agentPresetSelectable && old.directCount === directCount) {
        rows[id] = old
      } else {
        changed = true
        rows[id] = { displayTitle, title, blank, removed, projectionValues: { agentPreset, agentPresetSelectable }, directCount }
      }
    }
    if (changed) previous = { mainSessionId, rows, phase: snapshot.phase }
    return previous
  }
}

export function createWorkspaceView(React, deps, { button, glyph, PaneBoundary }, { DeskTabs, Pane, Launcher, NoteSettings, Dialog }) {
  const { createElement: h, useEffect } = React
  const { store, actions, toggleSidebar, workspaceList, deskPrefs = absentSignal } = deps
  let selected
  const railPrefs = {
    subscribe: listener => deskPrefs.subscribe(listener),
    getSnapshot() { return selected = denRailPrefs(deskPrefs.getSnapshot(), selected) },
  }
  const useSignal = createDenSignalHook(React)
  const useWorkspaceRail = createWorkspaceRailHook(React, deps)

  return function Workspace(props) {
    const { t, SessionProvider, renderSlot, renderFactorySlot, useSessions, usePanelInfo, useSessionAccess } = props
    const state = useSignal(store)
    const web = useSignal(deps.web)
    const webTabs = React.useMemo(() => new Map(web.tabs.map(tab => [tab.id, tab])), [web.tabs])
    const popup = useSignal(actions.modal)
    const reveal = useSignal(actions.reveal)
    const notice = useSignal(actions.notice)
    const shortcutError = useSignal(deps.shortcutError)
    // Page bookmarks also replace state.desks. Do not invalidate every chat
    // on a bookmark write or when a board moves to another Desk.
    const members = React.useMemo(() => JSON.stringify(state.desks.flatMap(item => item.boards.flatMap(pane =>
      (pane.kind === 'session' || pane.kind === 'terminal') && pane.sessionId ? [pane.sessionId] : [])).sort()), [state.desks])
    const selectSessions = React.useMemo(() => deskSessionSelector(JSON.parse(members)), [members])
    const { rows, mainSessionId, phase: sessionsPhase } = useSessions(selectSessions)
    const workspaces = useSignal(workspaceList)
    const archivedSessions = workspaces.archivedSessionIds ?? []
    const catalogError = sessionsPhase === 'error' || workspaces.phase === 'error'
    const { options: presetOptions } = useSignal(deps.presets)
    const onConversation = usePanelInfo(info => info.activePanelId) === null
    const { desk, board } = denActive(state)
    const toolsHosting = useSignal(deps.toolsHosting ?? absentSignal)
    const prefs = useSignal(railPrefs)
    const { strip, overlayMeasure, rail, register, orderedRows, viewport, visibleIds, warmed, attachRail, scroll } = useWorkspaceRail(state, desk, board, reveal, prefs, onConversation)
    const metrics = React.useMemo(() => denRailMetrics(viewport, prefs), [viewport, prefs])
    const hasPresetBadges = React.useMemo(() => Object.values(rows ?? {}).some(row => typeof row.projectionValues?.agentPreset === 'string'), [rows])
    useEffect(() => { if (hasPresetBadges) void deps.readPresets() }, [hasPresetBadges])

    // Keep the same panel, header and keyed board tree when Tools is injected,
    // removed, or replaced while the shell shows another panel.
    const titleOf = board => {
      if (board.kind === 'session') return rows?.[board.sessionId]?.displayTitle || rows?.[board.sessionId]?.title || t('untitled')
      const file = denActiveFileSheet(board)
      if (file || board.kind === 'file') return file?.file.name ?? t('file')
      if (board.kind === 'terminal') return t('terminal') + (rows?.[board.sessionId]?.displayTitle ? ' · ' + rows[board.sessionId].displayTitle : '')
      return webSheetLabel(board.sheets.find(sheet => sheet.id === board.sheetId), webTabs, t)
    }
    const top = h('header', { className: 'kden-top' },
      h('div', { className: 'kden-top-group' },
        glyph('sidebar', t('sidebar'), toggleSidebar, { className: 'kden-btn kden-sidebar-control' }),
        state.desks.length ? h(DeskTabs, { desks: state.desks, selected: state.activeDeskId, t }) : null,
        glyph('plus', t('addDesk'), () => actions.openBoardDialog('addDesk'), { className: 'kden-btn kden-desk-add', disabled: !state.ready, 'aria-haspopup': 'dialog' })),
      h('span', { className: 'kden-top-fill' }),
      state.storageError || notice || shortcutError ? h('span', { role: 'status', className: 'kden-top-notice' },
        h('span', { className: 'kden-status' }, t(state.storageError || notice || 'shortcutsFailed')),
        state.storageError === 'storageFailed' ? button(t('retry'), t('retry'), store.retryStorage) : null) : null)
    const boards = orderedRows.map(({ item, pane, index }) => h(Pane, {
      key: pane.id, board: pane, title: titleOf(pane), webTabs: pane.kind === 'web' ? webTabs : undefined,
      width: metrics.paneWidth(pane.width), metrics, viewport,
      active: onConversation && pane.id === board?.id, onDesk: onConversation && item.id === desk?.id,
      // A single active PDF already paints on activation. Its strip cannot
      // pan the only board out of view. Don't commit it twice waiting for IO.
      visible: onConversation && item.id === desk?.id && (visibleIds.has(pane.id) ||
        (viewport > 0 && item.boards.length === 1 && pane.id === board?.id && denActiveFileSheet(pane)?.file.type === 'pdf')),
      warmed: warmed.has(pane.id) || pane.id === board?.id,
      stripRef: strip, overlayMeasure, t, SessionProvider, renderSlot, renderFactorySlot, register, rail, railOrder: index,
      sessionSummary: pane.kind === 'session' ? rows?.[pane.sessionId] : null,
      mainSessionId: onConversation && pane.kind === 'session' && pane.sessionId === mainSessionId ? mainSessionId : null,
      sessionConfirmed: pane.kind === 'session' && store.sessionConfirmed(pane.sessionId), catalogError,
      archived: pane.kind === 'session' && archivedSessions.includes(pane.sessionId),
      // Primitive props let memoized off-Desk conversations skip unrelated updates.
      ...(pane.kind === 'session' && denSessionBadges(rows[pane.sessionId], undefined, presetOptions)),
      toolsHosting, useSessionAccess, useTheme: props.useTheme,
    }))
    return h('main', { className: 'kden', 'data-den-native-host': toolsHosting ? '' : undefined,
      'aria-label': t('desk') }, h('style', null, DEN_STYLE + DEN_DIRECTORY_STYLE),
      h('div', { className: 'kden-top-size' }, top),
      h('div', { className: 'kden-strip', style: { '--kden-rail-gap': `${prefs.railGap}px` },
        ref: attachRail, onScroll: scroll, tabIndex: 0, role: 'region', 'aria-label': t('strip') }, boards,
        !desk?.boards.length ? h('div', { className: 'kden-empty' }, state.ready ? button(t('addBoard'), t('addBoard'), () => actions.openLauncher(), { className: 'kden-btn kden-primary' }) : t('loading')) : null),
      popup ? h(PaneBoundary, { key: popup.kind + ':' + (popup.id ?? '') + ':' + (popup.sheetId ?? ''), t,
        onFailure: () => { actions.dismiss(); actions.reportError() } }, popup.kind === 'launcher' ? h(Launcher, { detail: popup, state, t, useSessionAccess })
        : popup.kind === 'noteSnippets' && NoteSettings ? h(NoteSettings, { t, boardId: popup.id })
        : h(Dialog, { detail: popup, state, t,
          onDeskDeleted: () => requestAnimationFrame(() => {
            const rail = strip.current
            const doc = rail?.ownerDocument
            if (doc?.activeElement === doc?.body) rail?.parentElement?.querySelector('.kden-desk-tabs [aria-selected=true]')?.focus({ preventScroll: true })
          }),
        })) : null)
  }
}
