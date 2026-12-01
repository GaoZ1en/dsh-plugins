// Register Desktop bindings with DSH, not a competing window key listener.
export function installDenShortcuts(shortcuts, { actions, t, isObscured, width, report }) {
  const onlyPage = ['page']
  const everywhere = ['page', 'editable', 'terminal']
  const digits = Array.from({ length: 9 }, (_, index) => index + 1)
  const table = [
    ...digits.map(n => [`desk.send${n}`, `Digit${n}`, ['meta', 'alt'], t('destination') + ' ' + n, everywhere, () => actions.transferFocusedToDeskAt(n)]),
    ['board.narrow', 'BracketLeft', ['meta', 'shift'], t('narrow'), everywhere, () => actions.adjustFocusedWidth(-1, ...width())],
    ['board.widen', 'BracketRight', ['meta', 'shift'], t('widen'), everywhere, () => actions.adjustFocusedWidth(1, ...width())],
    // Ctrl+F remains native cursor movement in editable fields and PTYs.
    ['board.pin', 'KeyF', ['control'], t('togglePin'), onlyPage, () => actions.toggleFocusedPin()],
    ['desk.new', 'KeyN', ['meta', 'shift'], t('addDesk'), everywhere, () => actions.openBoardDialog('addDesk')],
  ]
  const offs = []
  let failed = false
  for (const [id, code, modifiers, label, regions, run] of table) {
    try {
      offs.push(shortcuts.register({ id: 'koishi.den.' + id, label: () => label, aliases: [],
        defaults: { 'desktop:macos': { code, modifiers } }, regions, modals: [],
        resolve: ({ modal, region }) => {
          // Desktop registry priority bypasses descriptor.regions, so protect
          // local text/PTY shortcuts again at resolution time.
          if (!regions.includes(region)) return { status: 'pass' }
          if (!actions.inMain() || isObscured() || modal !== null) return { status: 'blocked', reason: 'unavailable' }
          return { status: 'handled', run }
        },
      }))
    } catch { failed = true }
  }
  report(failed ? 'shortcutsFailed' : null)
  return () => { for (const off of offs.reverse()) off() }
}
