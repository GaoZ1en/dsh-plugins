import assert from 'node:assert/strict'
import test from 'node:test'
import { sdk, sdkOptions } from './support/rc1-sdk.mjs'
import { installTabKeyboard } from '../modules/tabs/src/shortcuts.mjs'
import { installDenShortcuts } from '../src/den-shortcuts.mjs'

function install(failingId, adapter = {}) {
  const table = new Map()
  const calls = []
  const register = definition => {
    if (definition.id === failingId) throw Error('unsupported shortcut')
    assert.ok(!table.has(definition.id))
    table.set(definition.id, definition)
    return () => { table.delete(definition.id) }
  }
  let main = true, obscured = false
  const actions = { inMain: () => main,
    transferFocusedToDeskAt: n => calls.push(['send', n]),
    adjustFocusedWidth: (...args) => calls.push(['width', ...args]), toggleFocusedPin: () => calls.push(['pin']),
    openBoardDialog: kind => calls.push(['dialog', kind]), }
  const off = installDenShortcuts({ register, ...adapter }, { actions, t: key => key, isObscured: () => obscured,
    width: () => [840, 1200], report: code => calls.push(['report', code]) })
  return { table, calls, off, setMain: value => { main = value }, setObscured: value => { obscured = value } }
}

test('Desk bindings use separate Desktop-only chords and the full application width', () => {
  const { table, calls, off } = install()
  assert.equal(table.size, 13)
  assert.equal(table.has('koishi.den.navigate'), false)
  assert.ok([...table.keys()].every(id => !id.startsWith('koishi.den.desk.select')))
  assert.ok([...table.values()].every(row => !/^Arrow/u.test(row.defaults['desktop:macos']?.code)))
  const press = (name, code, modifiers = []) => {
    const row = table.get('koishi.den.'+name)
    assert.deepEqual(row.defaults, { 'desktop:macos': { code, modifiers } })
    const result = row.resolve({ modal: null, region: 'page' })
    assert.equal(result.status, 'handled')
    result.run()
  }
  press('desk.send9', 'Digit9', ['meta', 'alt'])
  press('board.narrow', 'BracketLeft', ['meta', 'shift'])
  press('board.widen', 'BracketRight', ['meta', 'shift'])
  assert.deepEqual(table.get('koishi.den.board.pin').defaults, {})
  table.get('koishi.den.board.pin').resolve({ modal: null, region: 'page' }).run()
  press('desk.new', 'KeyN', ['meta', 'shift'])
  const pin = table.get('koishi.den.board.pin')
  assert.deepEqual(pin.regions, ['page'])
  assert.equal(pin.resolve({ modal: null, region: 'editable' }).status, 'pass')
  assert.equal(pin.resolve({ modal: null, region: 'terminal' }).status, 'pass')
  assert.deepEqual(calls, [['report',null],['send',9],['width',-1,840,1200],['width',1,840,1200],['pin'],['dialog','addDesk']])
  off()
  assert.equal(table.size, 0)
})

test('RC.1 Ctrl+F stays out of native priority bindings and only consumes unclaimed page input', sdkOptions, () => {
  const { parseShortcutDefinitions, effectiveShortcuts } = sdk('dsh-client-shortcuts/protocol')
  const id = 'koishi.den.board.pin', overrides = {}
  const config = { status: 'ready', document: { schemaVersion: 2, profiles: { 'desktop:macos': overrides } } }
  let listener, consumed = 0, conflicts = []
  const adapter = { runtime: 'desktop', platform: 'macos', config: { getSnapshot: () => config },
    observeFixedInput(fn) { assert.equal(listener, undefined); listener = fn; return () => { listener = undefined } },
    describeBinding(binding) { assert.deepEqual(binding, { code: 'KeyF', modifiers: ['control'] }); return { issue: null, conflicts } },
  }
  const f = install(undefined, adapter)
  const definitions = parseShortcutDefinitions([...f.table.values()].map(({ id, defaults }) => ({ id, defaults })))
  const rows = () => effectiveShortcuts(definitions, config.document, 'desktop', 'macos')
  assert.equal(rows().some(row => row.binding?.code === 'KeyF'), false)
  const key = (context, gesture) => listener({ type: 'keydown', context: { region: 'page', modal: null, ...context },
    gesture: { code: 'KeyF', control: true, ...gesture }, consume() { consumed++ } })
  listener({ type: 'reset' })
  for (const ctx of [{ region: 'terminal' }, { region: 'editable' }, { modal: 'other' }, { source: 'webview' }, { source: 'iframe' },
    { target: { isContentEditable: true } }, { target: { closest: selector => selector.includes('plaintext-only') } }]) key(ctx)
  for (const g of [{ repeat: true }, { code: 'KeyH' }, { shift: true }, { composing: true }, { defaultPrevented: true }]) key({}, g)
  f.setObscured(true); key(); f.setObscured(false)
  f.setMain(false); key(); f.setMain(true)
  config.status = 'loading'; key(); config.status = 'ready'
  overrides[id] = null; key()
  overrides[id] = { code: 'KeyP', modifiers: ['control'] }; key()
  assert.equal(rows().find(row => row.id === id).binding.code, 'KeyP')
  delete overrides[id]
  conflicts = ['other.command']; key(); conflicts = []
  assert.equal(consumed, 0)
  key()
  assert.equal(consumed, 1)
  assert.deepEqual(f.calls, [['report', null], ['pin']])
  f.off()
  assert.equal(listener, undefined)
  install(id, adapter).off()
  install(undefined, { ...adapter, runtime: 'web' }).off()
  assert.equal(listener, undefined)
})

test('new bindings do not dispatch over Desk dialogs, other panels or a DSH modal', () => {
  const { table, calls, setMain, setObscured } = install('koishi.den.board.pin')
  assert.equal(table.size, 12)
  const row = table.get('koishi.den.desk.send1')
  assert.equal(row.resolve({ modal: 'native', region: 'page' }).status, 'blocked')
  setMain(false)
  assert.equal(row.resolve({ modal: null, region: 'page' }).status, 'blocked')
  setMain(true)
  setObscured(true)
  assert.equal(row.resolve({ modal: null, region: 'page' }).status, 'blocked')
  assert.deepEqual(calls, [['report','shortcutsFailed']])
})

test('RC.1 Desktop accepts Desk defaults, persists and restores the old shortcut groups without touching other preferences', sdkOptions, async () => {
  const { parseShortcutDefinitions, parseShortcutEdit, effectiveShortcuts, ShortcutPersistence } = sdk('dsh-client-shortcuts/protocol')
  const { table } = install()
  const profile = 'desktop:macos'
  for (const [id, code] of [['session.new', 'KeyN'], ['page.close', 'KeyW']]) {
    table.set(id, { id, defaults: { [profile]: { code, modifiers: ['primary'] } } })
  }
  const original = { schemaVersion: 2, profiles: { [profile]: { 'koishi.tab.select2': null }, 'web:macos': { 'session.new': null } } }
  let raw = JSON.stringify(original), snapshot, definitions
  const persistence = new ShortcutPersistence({ read: () => raw, write: data => { raw = data } },
    'desktop', 'macos', true, value => { snapshot = value })
  function publish() {
    definitions = parseShortcutDefinitions([...table.values()].map(({ id, defaults }) => ({ id, defaults })))
    persistence.setDefinitions(definitions)
  }
  publish()
  await persistence.readCurrent()
  const rows = () => effectiveShortcuts(definitions, snapshot.document, 'desktop', 'macos')
  const journal = new Map()
  const shortcuts = {
    runtime: 'desktop', platform: 'macos', catalog: { getSnapshot: rows }, fixedCatalog: { getSnapshot: () => [] },
    config: { getSnapshot: () => snapshot, subscribe: () => () => {} },
    edit: (op, revision) => persistence.edit(parseShortcutEdit(op), revision),
    describeBinding: () => ({ issue: null, conflicts: [] }),
    register(command) {
      assert(!table.has(command.id)); table.set(command.id, command); publish()
      return () => { table.delete(command.id); publish() }
    },
  }
  const keyboard = installTabKeyboard(shortcuts, {
    getItem: key => journal.get(key) ?? null, setItem: (key, value) => journal.set(key, value), removeItem: key => journal.delete(key),
  }, { openQuickSession() {} })
  try {
    assert.equal(await keyboard.ready, true)
    assert.equal(journal.size, 3)
    assert(rows().every(row => !row.conflicts.length && !row.issue))
    const bindings = Object.fromEntries(rows().map(row => [row.id, row.binding?.code ?? null]))
    assert.equal(bindings['session.new'], null)
    assert.equal(bindings['page.close'], null)
    assert.equal(bindings['koishi.tab.new'], 'KeyN')
    assert.equal(bindings['koishi.tab.close'], 'KeyW')
    assert.equal(bindings['koishi.tab.select2'], null)
    assert.equal(bindings['koishi.tab.select9'], 'Digit9')
    assert.equal(bindings['koishi.session.quickOpen'], 'KeyO')
    assert(effectiveShortcuts(definitions, snapshot.document, 'web', 'macos').every(row => row.binding === null))
  } finally { await keyboard.dispose(); persistence.dispose() }
  assert.equal(journal.size, 0)
  assert.deepEqual(JSON.parse(raw), original)
})
