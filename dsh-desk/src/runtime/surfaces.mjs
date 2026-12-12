import { createWebWorkspace } from '../core.mjs'
import { denActive } from '../den-controller.mjs'
import { createDenTerminalBody } from '../den-terminal-body.mjs'
import { createDenTerminalRuntime } from '../den-terminal-runtime.mjs'
import { createDenWebUI, denSheetCoreId } from '../den-web.mjs'

const WEB_MESSAGES = Object.freeze({
  invalidUrl: 'denWebInvalidUrl', protectedUrl: 'denWebProtected', unavailable: 'denWebUnavailable',
  storageFailed: 'storageFailed', configInvalid: 'denWebInvalidUrl', preferencesInvalid: 'denWebUnavailable',
  invalidPreference: 'denWebUnavailable', invalidSearchEngine: 'denWebUnavailable', loadFailed: 'denWebFailed',
  openFailed: 'denWebFailed', rendererStopped: 'denWebFailed', nativeUnavailable: 'denWebUnavailable',
})

export function activateDeskPage(id, { store, web, actions, layout }) {
  const state = store.getSnapshot()
  for (const desk of state.desks) for (const board of desk.boards) {
    if (board.kind !== 'web') continue
    const sheet = board.sheets.find(value => denSheetCoreId(value) === id)
    if (!sheet) continue
    if (!actions.inMain()) layout.selectPanel(null)
    actions.focus(board.id, { requestPin: false })
    actions.selectSheet(board.id, sheet.id)
    return
  }
  const tab = web.getSnapshot().tabs.find(item => item.id === id)
  const { desk } = denActive(state)
  if (!tab || !desk) return
  const sheet = tab.pinned ? { pinId: id } : { carrierId: id, url: tab.startUrl || undefined }
  const board = store.insertBoard(desk.id, { kind: 'web', sheets: [sheet] })
  if (!board) return
  if (!actions.inMain()) layout.selectPanel(null)
  actions.focus(board)
}

// Web and terminal records must exist before the controller restores the
// ledger. Events only route while that same controller is connected.
export function createDeskSurfaces(ctx, host, store, t, { React, loadDenTerminalAssets }, onStop) {
  const { win, storage, layout, terminalRemote, forbiddenOrigins, createCarrier } = host
  let actions
  const terminalRuntime = terminalRemote ? createDenTerminalRuntime({
    remote: terminalRemote,
    onExited: (id, sessionId, terminalId) => actions?.closeExitedTerminal(id, sessionId, terminalId),
  }) : null
  if (terminalRuntime) onStop(() => terminalRuntime.dispose())
  const TerminalBody = terminalRuntime ? createDenTerminalBody(React, terminalRuntime, loadDenTerminalAssets) : null
  const web = createWebWorkspace({
    storage, forbiddenOrigins, createCarrier, newTitle: t('web'), message: code => t(WEB_MESSAGES[code] ?? 'failed'),
    randomId: () => globalThis.crypto.randomUUID(),
    onOpenRequested: (id, url) => actions?.requestWebFromCarrier(id, url),
    onActivate: id => { if (actions) activateDeskPage(id, { store, web, actions, layout }) },
    isVisible: () => false, // Active board selection belongs to the Desk ledger.
    openExternal: url => { win.open(url, '_blank', 'noopener,noreferrer') },
  })
  onStop(() => web.dispose())
  ctx.provide('koishiWebWorkspace', web)
  return {
    controller: { workspace: web, terminalRuntime },
    connect(controller) {
      actions = controller
      onStop(() => { actions = undefined })
      const { WebBoard, WebSurface, PinForm, refreshGeometry } = createDenWebUI(React, { workspace: web, actions }, win)
      const resolveWeb = value => { try { return web.inputUrl(value) } catch { return null } }
      return { WebSurface, PinForm, view: { web, WebBoard, refreshGeometry, resolveWeb, TerminalBody } }
    },
  }
}
