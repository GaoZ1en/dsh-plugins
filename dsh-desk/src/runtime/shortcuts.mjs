import { createSessionQuickOpen } from '../../modules/tabs/src/quick-open.mjs'
import { createQuickOpenView } from '../../modules/tabs/src/quick-open-view.mjs'
import { installTabKeyboard } from '../../modules/tabs/src/shortcuts.mjs'
import { createDenSignal } from '../den-controller.mjs'
import { installDenShortcuts } from '../den-shortcuts.mjs'

export function createDeskFinder({ sessionList, workspaceList, actions, t }) {
  return createSessionQuickOpen({
    read: () => ({ catalog: sessionList.getSnapshot(), workspaces: workspaceList.getSnapshot(), currentId: actions.hostSelected() }),
    untitled: () => t('untitled'),
    openSession(id) { if (!actions.routeSession(id)) throw Error('session-unavailable') },
  })
}

export function installDeskShortcuts({ host, actions, resolveNativeClose, t, React, onStop }) {
  const { sessionList, workspaceList, shortcuts, storage, win } = host
  const quickOpen = createDeskFinder({ sessionList, workspaceList, actions, t })
  onStop(() => quickOpen.dispose())
  const QuickOpen = createQuickOpenView({ quickOpen, React })
  const openQuick = () => { actions.dismiss(); quickOpen.open() }
  const isObscured = () => quickOpen.getSnapshot().open || actions.modal.getSnapshot() !== null
  const shortcutError = createDenSignal(null)
  const denRailWidth = createDenSignal(0)
  const failedGroups = new Set()
  const reportError = (code, group) => {
    if (code) failedGroups.add(group); else failedGroups.delete(group)
    shortcutError.set(failedGroups.size ? 'shortcutsFailed' : null)
  }
  // Entries keep their preference IDs and journal; numbers select Desks, not boards.
  const keyboard = installTabKeyboard(shortcuts, storage, {
    isObscured, resolveNativeClose, reportError,
    newTab: () => actions.openLauncher(), closeTab: () => actions.closeActive(),
    selectTabAt: index => { if (actions.inMain()) actions.switchDeskAt(index + 1) },
    moveTab: delta => actions.moveFocus(delta), openQuickSession: openQuick,
    labelForTarget: target => t({ newTab: 'addBoard', closeTab: 'closeBoard', openQuickSession: 'findSession',
      selectTabAt: 'desk', moveTab: target.args?.[0] < 0 ? 'previous' : 'next' }[target.action] ?? 'strip') + (target.action === 'selectTabAt' ? ' ' + (target.args[0] + 1) : ''),
  })
  onStop(() => keyboard.dispose())
  onStop(installDenShortcuts(shortcuts, {
    actions, t, isObscured, width: () => [denRailWidth.getSnapshot(), win.innerWidth],
    report: code => reportError(code, 'desk'),
  }))
  return { QuickOpen, controls: { shortcutError, denRailWidth, quickOpen: { open: openQuick } } }
}
