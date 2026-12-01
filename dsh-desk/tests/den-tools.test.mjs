import test from 'node:test'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { denSessionBadges, denSetSessionTools, denNativeSessionMenu, denSessionPhase, denCanEditBlankSession, denShouldFocusPane } from '../src/den-tools.mjs'

test('each board reports its own concrete preset and direct subagent count', () => {
  const presets = [{ id: 'fixture-research', name: 'Research' }]
  const summary = { projectionValues: { agentPreset: 'fixture-research', subagentCatalog: [{ id: 'stale' }] } }
  const projection = { values: { subagentCatalog: [{ id: 'one' }, { id: 'two' }] } }
  assert.deepEqual(denSessionBadges(summary, projection, presets), { presetName: 'Research', directCount: 2 })
  assert.deepEqual(denSessionBadges({ projectionValues: { agentPreset: 'unknown' } }, undefined, presets), { presetName: 'unknown', directCount: 0 })
  assert.deepEqual(denSessionBadges(undefined, undefined, presets), { presetName: null, directCount: 0 })
})

test('the native export menu captures the clicked Session even on an inactive pane', () => {
  const board = { kind: 'session', sessionId: 'left' }
  const request = denNativeSessionMenu(board, { blank: false }, true, 'More actions')
  board.sessionId = 'right'
  assert.deepEqual(request, { target: { kind: 'sessionHeader', value: { sessionId: 'left' } }, label: 'More actions', size: 'sm' })
  assert.equal(denNativeSessionMenu(board, { removed: true }, true, 'More actions'), null)
  assert.equal(denNativeSessionMenu(board, {}, false, 'More actions'), null)
  assert.equal(denNativeSessionMenu({ kind: 'file' }, {}, true, 'More actions'), null)
})

const pane = { sessionId: 'draft', mainSessionId: 'draft', focused: true, archived: false, summary: { blank: true } }
const blank = { sessionId: 'draft', blank: true, running: false, promptAttempted: false, awaitingFirstTurn: false, openState: 'loading' }

test('a known blank has the normal docked layout from cold through replay', () => {
  const phase = (owner, openState) => denSessionPhase(owner, 'draft', { ...blank, openState }, false)
  assert.deepEqual(['cold', 'loading', 'open'].map(state => phase(pane, state)), ['active', 'active', 'active'])
  assert.equal(phase({ ...pane, summary: undefined }, 'loading'), 'settling')
  assert.equal(phase({ ...pane, summary: { blank: false } }, 'loading'), 'settling')
  assert.equal(phase({ ...pane, summary: { blank: false } }, 'open'), 'active')
})

test('native concrete, running, target and optimistic first-turn evidence beat stale blank metadata', () => {
  for (const openState of ['loading', 'open']) {
    const phase = (patch, hasTarget = false) => denSessionPhase(pane, 'draft', { ...blank, openState, ...patch }, hasTarget)
    assert.equal(phase({ blank: false }), 'active')
    assert.equal(phase({ running: true }), 'active')
    assert.equal(phase({}, true), 'active')
    assert.equal(phase({ promptAttempted: true }), 'active')
    assert.equal(phase({ blank: false, promptAttempted: true, awaitingFirstTurn: true }), 'active')
  }
})

test('focus and main owner never select a different composer layout', () => {
  for (const context of [{ focused: false }, { archived: true }, { mainSessionId: 'other' }, { mainSessionId: undefined }]) {
    assert.equal(denSessionPhase({ ...pane, ...context }, 'draft', blank, false), 'active')
  }
})

test('only the exact retained Session can render content or own the quote/drop target; open errors remain retryable', () => {
  for (const [boundId, session] of [['draft', undefined], ['draft', { ...blank, removed: true }],
    ['draft', { ...blank, openState: 'error', running: true }], ['other', blank], ['draft', { ...blank, sessionId: 'other' }]]) {
    assert.equal(denSessionPhase(pane, boundId, session, true), 'unavailable')
  }
  assert.equal(denSessionPhase({ ...pane, summary: { blank: true, removed: true } }, 'draft', blank, false), 'unavailable')
})

test('native export activation by pointer or focus leaves the selected board unchanged', () => {
  const trigger = { closest: selector => selector === '[data-context-menu-trigger]' ? trigger : null }
  const svg = { closest: trigger.closest }, title = { closest: () => null }, portal = { closest: () => null }
  const section = { contains: node => [trigger, svg, title].includes(node) }
  const captures = target => denShouldFocusPane({ currentTarget: section, target })
  assert.equal(captures(trigger), false)
  assert.equal(captures(svg), false)
  assert.equal(captures(portal), false)
  assert.equal(captures(title), true)
})

test('Desk header keeps the left sidebar control and leaves right tools in the Session pane', async () => {
  const ui = await readFile(new URL('../src/den-ui.mjs', import.meta.url), 'utf8')
  const header = ui.slice(ui.indexOf("const top = h('header'"), ui.indexOf('const boards = orderedRows.map'))
  assert.match(header, /glyph\('sidebar', t\('sidebar'\), toggleSidebar/u)
  assert.doesNotMatch(header, /rightbar|toggleExpanded|kden-top-actions/iu)
  assert.match(ui, /toolsOwner \? \[\{ id: 'koishi\.den\.tools'/u)
})

test('native tools never open for the wrong Session or toggle an already-correct state', () => {
  let session = 'a', expanded = false, toggles = 0
  const rightbar = { mounted: { getSnapshot: () => session }, isExpanded: () => expanded,
    toggleExpanded() { expanded = !expanded; toggles++ } }
  assert.equal(denSetSessionTools(rightbar, 'b', true), false)
  assert.equal(denSetSessionTools(rightbar, 'a', true), true)
  assert.equal(denSetSessionTools(rightbar, 'a', true), true)
  session = 'b'
  assert.equal(denSetSessionTools(rightbar, 'a', false), false)
  assert.equal(denSetSessionTools(rightbar, 'b', false), true)
  assert.equal(toggles, 2)
})
