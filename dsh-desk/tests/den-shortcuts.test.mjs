import assert from 'node:assert/strict'
import test from 'node:test'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { installDenShortcuts } from '../src/den-shortcuts.mjs'

function install(failingId) {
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
  const off = installDenShortcuts({ register }, { actions, t: key => key, isObscured: () => obscured,
    width: () => [840, 1200], report: code => calls.push(['report', code]) })
  return { table, calls, off, setMain: value => { main = value }, setObscured: value => { obscured = value } }
}

test('Desk bindings use separate Desktop-only chords and the full application width', () => {
  const { table, calls, off } = install()
  assert.equal(table.size, 13)
  assert.equal(table.has('koishi.den.navigate'), false)
  assert.ok([...table.keys()].every(id => !id.startsWith('koishi.den.desk.select')))
  assert.ok([...table.values()].every(row => !/^Arrow/u.test(row.defaults['desktop:macos'].code)))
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
  press('board.pin', 'KeyF', ['control'])
  press('desk.new', 'KeyN', ['meta', 'shift'])
  const pin = table.get('koishi.den.board.pin')
  assert.deepEqual(pin.regions, ['page'])
  assert.equal(pin.resolve({ modal: null, region: 'editable' }).status, 'pass')
  assert.equal(pin.resolve({ modal: null, region: 'terminal' }).status, 'pass')
  assert.deepEqual(calls, [['report',null],['send',9],['width',-1,840,1200],['width',1,840,1200],['pin'],['dialog','addDesk']])
  off()
  assert.equal(table.size, 0)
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

test('installed DSH accepts every new default on macOS Desktop and knows no duplicate chord', {
  skip: !process.versions.electron || !process.env.DSH_INSTALL_DIR || !existsSync(process.env.DSH_INSTALL_DIR),
}, async () => {
  const require = createRequire(import.meta.url)
  const path = require.resolve('@deepseek-ai/dsh-client-shortcuts/protocol', { paths: [process.env.DSH_INSTALL_DIR] })
  const { bindingIssue } = await import(pathToFileURL(path).href)
  const seen = new Set()
  for (const row of install().table.values()) {
    const binding = row.defaults['desktop:macos']
    assert.equal(bindingIssue(binding, 'desktop', 'macos'), null, row.id)
    const key = binding.code + ':' + [...binding.modifiers].sort().join('+')
    assert.ok(!seen.has(key), key)
    seen.add(key)
  }
})
