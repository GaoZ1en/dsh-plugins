// On macOS the main process consumes every editable binding before the region
// is known. Only explicit user assignments belong in that global key map.
// Receive the page default from DSH after local input handlers have run.
function observePagePin(shortcuts, command, binding) {
  return shortcuts.observeFixedInput(input => {
    if (input.type !== 'keydown') return
    const { gesture: g, context } = input
    if (g.code !== binding.code || !g.control || g.alt || g.meta || g.shift || g.secondCode || g.repeat || g.composing || g.defaultPrevented) return
    const config = shortcuts.config.getSnapshot()
    if (config.status !== 'ready' || Object.hasOwn(config.document.profiles['desktop:macos'] ?? {}, command.id)) return
    const result = command.resolve(context)
    if (result.status !== 'handled') return
    const { conflicts, issue } = shortcuts.describeBinding(binding)
    if (issue !== null || conflicts.length) return
    input.consume()
    result.run()
  })
}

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
      const pin = id === 'board.pin', binding = { code, modifiers }
      const command = { id: 'koishi.den.' + id, label: () => label, aliases: [],
        defaults: pin ? {} : { 'desktop:macos': binding }, regions, modals: [],
        resolve: ({ modal, region, source, target }) => {
          if (!regions.includes(region)) return { status: 'pass' }
          if (pin && (source === 'iframe' || source === 'webview' || target?.isContentEditable ||
            target?.closest?.('webview, iframe, [contenteditable="plaintext-only"], [role="textbox"]'))) return { status: 'pass' }
          if (!actions.inMain() || isObscured() || modal !== null) return { status: 'blocked', reason: 'unavailable' }
          return { status: 'handled', run }
        },
      }
      offs.push(shortcuts.register(command))
      if (pin && shortcuts.runtime === 'desktop' && shortcuts.platform === 'macos') {
        offs.push(observePagePin(shortcuts, command, binding))
      }
    } catch { failed = true }
  }
  report(failed ? 'shortcutsFailed' : null)
  return () => { for (const off of offs.reverse()) off() }
}
