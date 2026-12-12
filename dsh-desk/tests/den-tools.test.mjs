import test from 'node:test'
import assert from 'node:assert/strict'
import { createDenToolsPlacement, denSessionBadges, denSetBoardTools, denToolsExpansion, denNativeSessionMenu, denSessionPhase, denShouldFocusPane } from '../src/den-tools.mjs'
import { createDenSignal } from '../src/den-controller.mjs'

test('each board reports its own concrete preset and direct subagent count', () => {
  const presets = [{ id: 'koishi-research', name: 'Research' }]
  const summary = { projectionValues: { agentPreset: 'koishi-research', subagentCatalog: [{ id: 'stale' }] } }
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

test('only the exact retained Session can render content or own the quote target; open errors remain retryable', () => {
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

test('native Tools requires a concrete Session and an observable, writable provider', () => {
  const expanded = createDenSignal(false)
  const hosting = { expanded(id) { assert.equal(id, 'target'); return expanded }, setExpanded() {} }
  assert.equal(denToolsExpansion(hosting, 'target'), expanded)
  assert.equal(denToolsExpansion(hosting, null), null)
  for (const unavailable of [null, {}, { expanded: hosting.expanded }, { ...hosting, expanded: () => ({}) }]) {
    assert.equal(denToolsExpansion(unavailable, 'target'), null)
  }
})

test('queued Tools actions apply only to the exact current provider, board and confirmed Session', () => {
  const calls = [], expanded = createDenSignal(false)
  const provider = { expanded: () => expanded, setExpanded(id, value) { calls.push([id, value]); expanded.set(value) } }
  const source = createDenSignal(null)
  const a = { id: 'a', kind: 'session', sessionId: 'left' }
  const b = { id: 'b', kind: 'session', sessionId: 'right' }
  let activeBoardId = 'a', confirmed = true
  const store = {
    sessionConfirmed: () => confirmed,
    getSnapshot: () => ({ activeDeskId: 'desk', desks: [{ id: 'desk', activeBoardId, boards: [a, b] }] }),
  }
  const select = (open, board = a) => denSetBoardTools(store, source, provider, board.id, board.sessionId, open)
  assert.equal(select(true), false)
  source.set(provider)
  assert.equal(select(true, b), false)
  assert.equal(select(true, { ...a, sessionId: 'right' }), false)
  assert.equal(select(true), true)
  assert.equal(select(true), true)
  confirmed = false
  assert.equal(select(false), false)
  confirmed = true
  activeBoardId = 'b'
  assert.equal(select(false), false)
  activeBoardId = 'a'
  source.set({ ...provider })
  assert.equal(select(false), false)
  source.set(null)
  assert.equal(select(false), false)
  source.set(provider)
  assert.equal(select(false), true)
  assert.deepEqual(calls, [['left', true], ['left', false]])
})

test('Tools ownership follows the active board without releasing the hidden Desk Sessions', () => {
  const desks = [
    { id: 'main', activeBoardId: 'a', boards: [{ id: 'a', kind: 'session', sessionId: 'left' }, { id: 'b', kind: 'session', sessionId: 'right' }] },
    { id: 'web', activeBoardId: 'c', boards: [{ id: 'c', kind: 'web' }, { id: 'd', kind: 'terminal', sessionId: 'left' }] },
  ]
  const signal = createDenSignal({ desks: [], activeDeskId: undefined })
  const placement = createDenToolsPlacement({ ...signal, sessionConfirmed: id => id === 'left' || id === 'right' })
  assert.deepEqual(placement.getSnapshot(), { sessions: [], active: undefined, ownsMain: true })
  const history = []
  const stop = placement.subscribe(() => history.push(placement.getSnapshot()))
  signal.set({ desks, activeDeskId: 'main' })
  const first = placement.getSnapshot()
  signal.set({ desks, activeDeskId: 'main', storageError: 'storageFailed' })
  assert.equal(placement.getSnapshot(), first)
  signal.set({ desks, activeDeskId: 'web' })
  signal.set({ desks: [{ ...desks[0], activeBoardId: 'b' }, desks[1]], activeDeskId: 'main' })
  assert.deepEqual(history, [
    { sessions: ['left', 'right'], active: 'left', ownsMain: true },
    { sessions: ['left', 'right'], active: 'left', ownsMain: true },
    { sessions: ['left', 'right'], active: undefined, ownsMain: true },
    { sessions: ['left', 'right'], active: 'right', ownsMain: true },
  ])
  stop()
  signal.set({ desks: [], activeDeskId: undefined })
  assert.equal(history.length, 4)
})
