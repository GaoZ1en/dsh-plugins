import test from 'node:test'
import assert from 'node:assert/strict'
import { createDenUI } from '../src/den-ui.mjs'
import { createDenSignal } from '../src/den-controller.mjs'
import { createComponentHarness, nodes } from './support/dialog-component.mjs'

const left = { kind: 'session', id: 'a', sessionId: 'left' }
const right = { kind: 'session', id: 'b', sessionId: 'right' }
const toolsId = 'koishi.den.tools'
const one = (tree, predicate) => {
  const hits = nodes(tree, predicate)
  assert.equal(hits.length, 1)
  return hits[0]
}
const panes = tree => nodes(tree, n => !!n.props.board)
const tabRow = tree => one(tree, n => n.props.variant === 'view').props
const content = tree => one(tree, n => !!n.props.pane)
const surface = tree => one(tree, n => n.props.name === 'sidebar.right.surface').props
const dock = tree => one(tree, n => n.props.className === 'kden-conversation-layer')

// Exercise the production ESM factories with explicit hook/component updates.
// The Session reference and slot structure are the contract here, not a DOM.
function fixture(t, { deskPrefs, refreshGeometry } = {}) {
  const { React, mount } = createComponentHarness()
  Object.assign(React, { Component: class {}, memo: fn => fn, createContext: initial => ({ value: initial }) })
  const page = { window: { innerWidth: 1200 }, requestAnimationFrame(fn) { fn(); return 1 }, cancelAnimationFrame() {} }
  for (const [key, value] of Object.entries(page)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value })
    t.after(() => { if (original) Object.defineProperty(globalThis, key, original); else Reflect.deleteProperty(globalThis, key) })
  }
  const store = createDenSignal(null), toolsHosting = createDenSignal(null), views = createDenSignal([])
  const select = (activeBoardId, boards = [left, right]) => store.set({
    activeDeskId: 'desk', ready: true, desks: [{ id: 'desk', name: 'Desk', activeBoardId, boards }],
  })
  select('a')
  store.sessionConfirmed = id => id === 'left' || id === 'right'
  const changes = [], retained = [], expanded = { left: createDenSignal(false), right: createDenSignal(false) }
  const host = {
    expanded: id => expanded[id],
    setExpanded(id, open) { changes.push([id, open]); expanded[id].set(open) },
  }
  const sessionList = createDenSignal({ phase: 'ready', ids: ['left', 'right'], byId: { left: {}, right: { retainedBy: { mainView: 1 } } } })
  const panel = createDenSignal({ activePanelId: null })
  const sidebar = () => {}
  const ui = createDenUI(React, {
    actions: {
      modal: createDenSignal(null), reveal: createDenSignal(null), notice: createDenSignal(null),
      inMain: () => panel.getSnapshot().activePanelId === null, focus: id => select(id),
    },
    store, deskPrefs, refreshGeometry, views, sessionList, toolsHosting, toggleSidebar: sidebar, shortcutError: createDenSignal(null),
    workspaceList: createDenSignal({ phase: 'ready', items: [] }), presets: createDenSignal({ options: [] }),
    web: createDenSignal({ tabs: [] }), retainSession(id) { retained.push(id); return { id, draft: `draft:${id}` } },
  })
  const slot = (name, props) => React.createElement('slot', { name, ...props })
  const workspace = mount(ui.Workspace, {
    t: key => key, SessionProvider: Symbol('provider'), useSessions: fn => fn(sessionList.getSnapshot()),
    usePanelInfo: fn => fn(panel.getSnapshot()), renderSlot: slot, renderFactorySlot: slot,
  })
  t.after(() => workspace.unmount())
  return { workspace, mount, changes, retained, host, toolsHosting, select, panel, views, sidebar, store }
}

test('storage retry is outside the truncated header text and disappears on recovery', t => {
  const { workspace, store } = fixture(t)
  const ready = store.getSnapshot()
  store.retryStorage = () => store.set(ready)
  store.set({ ...ready, storageError: 'storageFailed' })
  const notice = one(workspace.render(), n => n.props.className === 'kden-top-notice')
  const [text, retry] = notice.children
  assert.equal(text.props.className, 'kden-status')
  assert.deepEqual(text.children, ['storageFailed'])
  assert.equal(retry.type, 'button')
  retry.props.onClick()
  assert.equal(nodes(workspace.render(), n => n.props.className === 'kden-top-notice').length, 0)
})

test('host arrival and loss preserve the board order, Session identity, view and retained draft', t => {
  const f = fixture(t)
  const [first] = panes(f.workspace.tree)
  const header = one(f.workspace.tree, n => n.type === 'header')
  assert.equal(one(header, n => n.props.title === 'sidebar').props.onClick, f.sidebar)
  assert.equal(nodes(header, n => n.props.title === 'tools').length, 0)
  const pane = f.mount(first.type, { ...first.props, visible: true })
  const body = content(pane.tree)
  const board = f.mount(body.type, body.props)
  const initial = board.render()
  t.after(() => { board.unmount(); pane.unmount() })
  const update = () => {
    const [a, b] = panes(f.workspace.render())
    assert.deepEqual([a.props.key, b.props.key], ['a', 'b'])
    assert.equal(a.type, first.type)
    pane.render({ ...a.props, visible: true })
    const current = content(pane.tree)
    assert.equal(current.type, body.type)
    const bound = board.render(current.props)
    assert.equal(bound.type, initial.type)
    assert.equal(bound.props.session, initial.props.session)
    assert.equal(bound.props.session.draft, 'draft:left')
    assert.equal(dock(bound).children[0].props.name, 'koishi.den.session')
    return bound
  }
  assert.equal(nodes(pane.tree, n => n.props.variant === 'view').length, 0)
  assert.equal(nodes(initial, n => n.props.name === 'sidebar.right.surface').length, 0)
  f.views.set([{ id: 'trajectory', label: 'Trajectory' }, { id: toolsId, label: 'Impostor' }])
  update()
  assert.deepEqual(tabRow(pane.tree).items.map(item => item.id), ['chat', 'trajectory'])
  tabRow(pane.tree).onSelect('trajectory')
  f.select('a', [right, left])
  f.toolsHosting.set(f.host)
  const hosted = update()
  assert.equal(pane.tree.props.style.order, 1)
  assert.equal(surface(hosted).active, true)
  assert.equal(surface(hosted).placement, 'embedded')
  assert.equal(tabRow(pane.tree).selected, 'trajectory')
  assert.deepEqual(tabRow(pane.tree).items.map(item => item.id), ['chat', 'trajectory', toolsId])
  const click = tabRow(pane.tree).onSelect
  click(toolsId)
  assert.equal(dock(update()).props.inert, true)
  assert.deepEqual(f.changes, [['left', true]], 'never trust the shell main Session (right)')
  f.panel.set({ activePanelId: 'settings' })
  assert.equal(surface(update()).active, false)
  click('chat')
  f.toolsHosting.set(null)
  click('chat')
  assert.equal(nodes(update(), n => n.props.name === 'sidebar.right.surface').length, 0)
  f.panel.set({ activePanelId: null })
  const unhosted = update()
  assert.equal(dock(unhosted).props.inert, undefined)
  assert.deepEqual(f.changes, [['left', true]])
  assert.equal(tabRow(pane.tree).selected, 'trajectory')
  assert.deepEqual(tabRow(pane.tree).items.map(item => item.id), ['chat', 'trajectory'])
  f.toolsHosting.set({ ...f.host })
  assert.equal(dock(update()).props.inert, true)
  click('chat')
  assert.deepEqual(f.changes, [['left', true]], 'the previous provider no longer owns any tab action')
  tabRow(pane.tree).onSelect('chat')
  assert.equal(dock(update()).props.inert, undefined)
  assert.deepEqual(f.changes, [['left', true], ['left', false]])
  assert.deepEqual(f.retained, ['left'])
})

test('delayed Tools alone adds a view strip without changing the keyed conversation body or rail', t => {
  const f = fixture(t)
  const rail = one(f.workspace.tree, n => n.props.className === 'kden-strip')
  const scroller = { clientWidth: 800, scrollLeft: 0, getBoundingClientRect: () => ({ left: 0 }) }
  rail.props.ref(scroller)
  const [a] = panes(f.workspace.render())
  const first = f.mount(a.type, { ...a.props, visible: true })
  const body = one(first.tree, n => n.props.className === 'kden-board-body')
  const firstSession = content(first.tree)
  const state = createDenSignal(undefined)
  f.toolsHosting.set({ ...f.host, expanded: () => state })
  for (const ready of [false, true, false]) {
    if (ready) state.set(false)
    else if (state.getSnapshot() !== undefined) f.toolsHosting.set(null)
    const root = f.workspace.render()
    assert.equal(one(root, n => n.props.className === 'kden-strip').props.ref, rail.props.ref)
    const [current] = panes(root)
    assert.equal(current.props.viewport, 800)
    const tree = first.render({ ...current.props, visible: true })
    const updated = one(tree, n => n.props.className === 'kden-board-body')
    assert.equal(updated.props.key, body.props.key)
    assert.equal(updated.props.ref, body.props.ref)
    assert.equal(content(tree).type, firstSession.type)
    assert.equal(content(tree).props.embeddedTools, ready)
    assert.equal(nodes(tree, n => n.props.variant === 'view').length, Number(ready))
  }
  first.unmount()
})

test('a live rail reflow reuses the workspace, remeasures guests and never persists a programmatic pan', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const deskPrefs = createDenSignal({ boardWidth: 50, railGap: 12 })
  let placements = 0
  const f = fixture(t, { deskPrefs, refreshGeometry: () => placements++ })
  const strip = () => one(f.workspace.tree, n => n.props.className === 'kden-strip').props
  const moves = [], writes = []
  const scroller = { clientWidth: 1000, clientLeft: 2, scrollWidth: 1700, scrollLeft: 0,
    getBoundingClientRect: () => ({ left: 10 }), scrollTo(options) { moves.push(options); this.scrollLeft = options.left } }
  const ref = strip().ref
  ref(scroller)
  f.select('a', [left, { ...right, width: .75 }])
  f.store.panTo = id => writes.push(id)
  const saved = f.store.getSnapshot()
  const [first] = panes(f.workspace.render())
  f.workspace.render()
  assert.deepEqual(panes(f.workspace.tree).map(n => n.props.width), [482, 732])
  assert.equal(strip().style['--kden-rail-gap'], '12px')
  const before = panes(f.workspace.tree)[0].props.metrics
  const count = placements
  deskPrefs.set({ boardWidth: 50, railGap: 12, widthStep: 20, other: true })
  assert.equal(panes(f.workspace.render())[0].props.metrics, before)
  assert.equal(placements, count)
  first.props.register('a', { getBoundingClientRect: () => ({ left: 236 - scroller.scrollLeft, right: 792 - scroller.scrollLeft }) })
  first.props.register('b', { getBoundingClientRect: () => ({ left: 816 - scroller.scrollLeft, right: 1530 - scroller.scrollLeft }) })
  strip().onScroll()
  f.panel.set({ activePanelId: 'plugins' })
  deskPrefs.set({ boardWidth: 60, railGap: 24 })
  f.workspace.render()
  assert.deepEqual(moves, [], 'cannot measure hidden boards on the settings page')
  f.panel.set({ activePanelId: null })
  const current = panes(f.workspace.render())
  assert.equal(strip().ref, ref)
  assert.equal(current[0].type, first.type)
  assert.equal(strip().style['--kden-rail-gap'], '24px')
  assert.deepEqual(current.map(n => n.props.width), [556, 714])
  assert.deepEqual(moves, [{ left: 200, behavior: 'instant' }])
  assert.ok(placements > count)
  strip().onScroll()
  t.mock.timers.tick(150)
  assert.deepEqual(writes, [])
  assert.equal(f.store.getSnapshot(), saved)
  scroller.scrollLeft = 494 // Just to the right of the new gap-adjusted midpoint.
  strip().onScroll()
  t.mock.timers.tick(150)
  assert.deepEqual(writes, ['b'])
})

test('pointer and keyboard resize use live edges and discard stale drag coordinates', t => {
  const deskPrefs = createDenSignal({ railGap: 20, boardWidth: 50 })
  const f = fixture(t, { deskPrefs })
  const writes = []
  f.store.resizeBoard = (id, ratio) => writes.push([id, ratio])
  const strip = one(f.workspace.tree, n => n.props.className === 'kden-strip')
  strip.props.ref({ clientWidth: 1000, getBoundingClientRect: () => ({ left: 0 }), scrollLeft: 0 })
  f.workspace.render()
  const [first] = panes(f.workspace.render())
  const pane = f.mount(first.type, first.props)
  t.after(() => pane.unmount())
  const resize = () => one(pane.tree, n => n.props.role === 'separator').props
  const target = { setPointerCapture(id) { this.id = id }, hasPointerCapture(id) { return this.id === id }, releasePointerCapture() { this.id = null } }
  const point = clientX => ({ button: 0, pointerId: 3, currentTarget: target, clientX, preventDefault() {} })
  resize().onPointerDown(point(100))
  resize().onPointerMove(point(206))
  assert.equal(pane.render().props.style['--kden-board-w'], '576px')
  assert.equal(resize()['aria-valuenow'], 60)
  resize().onPointerUp(point(206))
  resize().onKeyDown({ key: 'ArrowRight', preventDefault() {}, stopPropagation() {} })
  assert.deepEqual(writes, [['a', .6], ['a', 494 / 960]])
  resize().onPointerDown(point(100))
  resize().onPointerMove(point(250))
  deskPrefs.set({ railGap: 4, boardWidth: 100 })
  pane.render(panes(f.workspace.render())[0].props)
  assert.equal(target.id, null)
  assert.equal(pane.render().props.style['--kden-board-w'], '992px')
  resize().onPointerUp(point(250))
  resize().onKeyDown({ key: 'ArrowRight', preventDefault() {}, stopPropagation() {} })
  assert.equal(writes.length, 2)
  resize().onKeyDown({ key: 'ArrowLeft', preventDefault() {}, stopPropagation() {} })
  assert.deepEqual(writes[2], ['a', 968 / 992])
})

test('inactive Session captures focus before selecting its own Tools; the old target cannot steal it back', t => {
  const f = fixture(t)
  f.toolsHosting.set(f.host)
  const [a, b] = panes(f.workspace.render())
  const first = f.mount(a.type, { ...a.props, visible: true })
  const second = f.mount(b.type, { ...b.props, visible: true, warmed: true })
  const stale = tabRow(first.tree).onSelect
  const activate = tabRow(second.tree).onSelect
  second.tree.props.onPointerDownCapture({ currentTarget: { contains: () => true }, target: {} })
  activate(toolsId)
  stale(toolsId)
  assert.deepEqual(f.changes, [['right', true]])
  const [afterA, afterB] = panes(f.workspace.render())
  assert.equal(content(first.render({ ...afterA.props, visible: true })).props.toolsActive, false)
  assert.equal(content(second.render({ ...afterB.props, visible: true })).props.toolsOpen, true)
  first.unmount(); second.unmount()
})
