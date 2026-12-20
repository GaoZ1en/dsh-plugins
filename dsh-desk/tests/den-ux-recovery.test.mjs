import test from 'node:test'
import assert from 'node:assert/strict'
import { createDenSignal } from '../src/den-controller.mjs'
import { createDenPresetReader } from '../src/den-tools.mjs'
import { denRailVisible, observeDenRailViewport } from '../src/den-rail.mjs'
import { createBlankSessionDock } from '../src/ui/blank-session.mjs'
import { createDeskControls } from '../src/ui/controls.mjs'
import { createDeskDialog } from '../src/ui/dialog.mjs'
import { DEN_STYLE } from '../src/ui/styles.mjs'
import { createComponentHarness, nodes } from './support/dialog-component.mjs'

const identity = key => key

for (const fail of [() => { throw Error('offline') }, () => ({ ok: false }), () => ({ ok: true, value: { presets: [null] } })]) {
  test(`one shared roster read retries after ${fail} and caches only success`, async () => {
    const presets = createDenSignal({ phase: 'idle', options: [] })
    const rows = [{ id: 'research', name: 'Research' }]
    let calls = 0, finish
    const read = createDenPresetReader(presets, () => ++calls === 1 ? fail() : new Promise(resolve => { finish = resolve }))
    const initial = read()
    assert.equal(read(), initial, 'badge preload and blank composer share their flight')
    await initial
    assert.equal(calls, 1)
    assert.equal(presets.getSnapshot().phase, 'error')
    const retry = read()
    assert.notEqual(initial, retry)
    assert.equal(read(), retry)
    await Promise.resolve()
    assert.equal(calls, 2)
    finish({ ok: true, value: { presets: rows } })
    await retry
    assert.deepEqual(presets.getSnapshot(), { phase: 'ready', options: rows })
    await read()
    assert.equal(calls, 2)
  })
}

test('a valid empty roster is not a transient failure', async () => {
  const signal = createDenSignal(null)
  let calls = 0
  const read = createDenPresetReader(signal, () => { ++calls; return { ok: true, value: { presets: [] } } })
  await read(); await read()
  assert.equal(calls, 1)
  assert.deepEqual(signal.getSnapshot(), { phase: 'ready', options: [] })
})

test('blank composer loads presets with no selection and retries from its original button', async () => {
  const { React, mount } = createComponentHarness()
  const pane = { boardId: 'b', sessionId: 's', mainSessionId: 's', view: 'chat', focused: true, canInteract: true, summary: { blank: true } }
  Object.assign(React, { useContext: () => pane, Component: class {} })
  const presets = createDenSignal({ phase: 'idle', options: [] })
  let calls = 0, flight
  const read = createDenPresetReader(presets, () => ++calls === 1 ? { ok: false } : { ok: true, value: { presets: [{ id: 'research' }] } })
  const Dock = createBlankSessionDock(React, {
    workspaceList: createDenSignal({ phase: 'ready', items: [] }), presets, readPresets: () => (flight = read()),
  }, createDeskControls(React), { DeskContextMenu: Symbol('menu') })
  const dock = mount(Dock, {
    sessionId: 's', session: { sessionId: 's', blank: true, openState: 'open' }, input: { phase: 'plain', attachmentIds: [] },
    useProjection: () => undefined, useConversation: fn => fn({}), useAccess: () => true, useRemoteAccess: () => true, t: identity,
  })
  const picker = mount(dock.tree.type, dock.tree.props)
  await flight
  assert.equal(calls, 1)
  const retry = nodes(picker.render(), n => n.props.title === 'preset: retryPresets')[0]
  assert.equal(retry.props.disabled, false)
  const trigger = {}
  retry.props.onClick({ currentTarget: trigger })
  const waiting = nodes(picker.render(), n => n.props['aria-busy'] === true && n.type === 'button')
  assert.equal(waiting.length, 1)
  await flight
  assert.equal(calls, 2)
  const menu = nodes(picker.render(), n => n.props.variant === 'choice')[0]
  assert.equal(menu.props.request.trigger, trigger)
  assert.deepEqual(menu.props.items.map(entry => entry.key), ['research'])
  picker.unmount(); dock.unmount()
})

function trackObserver(instances) {
  return class {
    constructor(fire, options) { Object.assign(this, { fire, options, targets: [] }); instances.push(this) }
    observe(target) { this.targets.push(target) }
    disconnect() { this.disconnected = true }
  }
}

test('edge contact and the first visible pixel cross the interactivity threshold in both directions', () => {
  const observers = []
  const rail = observeDenRailViewport({ clientWidth: 590 }, [], () => {}, () => {}, { IntersectionObserver: trackObserver(observers) })
  const { threshold } = observers[0].options
  assert.ok(threshold > 0 && threshold < 1 / 4096)
  const ratios = [0, 1 / 4096, 1, threshold, 0]
  const visible = ratios.map(intersectionRatio => denRailVisible({ isIntersecting: true, intersectionRatio }))
  assert.deepEqual(visible, [false, true, true, true, false])
  assert.equal(denRailVisible({ isIntersecting: false, intersectionRatio: 1 }), false)
  rail.disconnect()
})

test('leaving and returning to main observes the new rail, not stale visibility or old widths', () => {
  const resizes = [], intersections = [], widths = [], visibility = []
  const env = { ResizeObserver: trackObserver(resizes), IntersectionObserver: trackObserver(intersections) }
  const bind = (rail, boards) => observeDenRailViewport(rail, boards, w => widths.push(w), list => visibility.push(...list), env)
  const oldRail = { clientWidth: 400 }, newRail = { clientWidth: 550 }
  const first = bind(oldRail, ['a']); first.disconnect()
  const second = bind(newRail, ['b', 'c'])
  assert.ok(resizes[0].disconnected && intersections[0].disconnected)
  assert.deepEqual(resizes[1].targets, [newRail])
  assert.equal(intersections[1].options.root, newRail)
  assert.deepEqual(intersections[1].targets, ['b', 'c'])
  resizes[0].fire(); intersections[0].fire(['old'])
  newRail.clientWidth = 600; resizes[1].fire(); intersections[1].fire(['new'])
  assert.deepEqual(widths, [400, 550, 600]); assert.deepEqual(visibility, ['new'])
  second.disconnect()
  assert.ok(resizes[1].disconnected && intersections[1].disconnected)
})

test('new and renamed desk names have no length cap in the input; tabs ellipsize without editing the name', async () => {
  const { React, mount } = createComponentHarness()
  React.Component = class {}
  const saved = [], actions = { modal: createDenSignal(null), addDesk: name => saved.push(name), dismiss: () => actions.modal.set(null) }
  const state = { desks: [{ id: 'desk', name: 'Original' }] }
  const store = { renameDesk: (id, name) => saved.push([id, name]) }
  const Dialog = createDeskDialog(React, { store, actions }, createDeskControls(React))
  const name = 'Long title '.repeat(500)
  for (const kind of ['addDesk', 'renameDesk']) {
    const detail = { kind, id: kind === 'renameDesk' ? 'desk' : undefined }
    actions.modal.set(detail)
    const dialog = { open: true, contains: () => false, ownerDocument: {}, close() {} }
    const view = mount(Dialog, { detail, state, t: identity }, tree => { tree.props.ref.current = dialog })
    const input = nodes(view.tree, n => n.type === 'input')[0]
    assert.equal(input.props.maxLength, undefined)
    input.props.onChange({ target: { value: name } })
    await nodes(view.render(), n => n.type === 'form')[0].props.onSubmit({ preventDefault() {} })
    view.unmount()
  }
  assert.deepEqual(saved, [name, ['desk', name]])
  assert.match(DEN_STYLE, /\.kden-tablist \.kden-btn\{[^}]*text-overflow:ellipsis/u)
})
