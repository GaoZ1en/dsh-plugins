import test from 'node:test'
import assert from 'node:assert/strict'
import { createDenUI } from '../src/den-ui.mjs'
import { createDenSignal } from '../src/den-controller.mjs'
import { deskSessionSelector } from '../src/ui/workspace.mjs'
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

test('Desk skips streaming catalog churn but refreshes titles, badges, blank eligibility and the main owner', () => {
  const select = deskSessionSelector(['left', 'right'])
  const make = (fields = {}, subagentCatalog = [], main = 'left') => ({
    phase: 'ready', ids: ['other', 'left', 'right'], projectionsBySession: { left: { values: { subagentCatalog } } },
    byId: { other: {}, left: { title: 'A', ...fields, retainedBy: { mainView: Number(main === 'left') } },
      right: { title: 'B', retainedBy: { mainView: Number(main === 'right') } } },
  })
  const first = select(make())
  for (let i = 0; i < 100; i++) {
    const next = make({ running: i % 2, updatedAt: i })
    next.byId.other.title = String(i)
    assert.equal(select(next), first)
  }
  const badge = select(make({}, ['child']))
  assert.equal(badge.rows.left.directCount, 1)
  assert.equal(badge.rows.right, first.rows.right)
  assert.equal(select(make({}, ['replacement'])), badge)
  for (const fields of [{ displayTitle: 'renamed' }, { blank: true }, { removed: true },
    { projectionValues: { agentPreset: 'standard', agentPresetSelectable: false } }]) {
    const before = select(make())
    const after = select(make(fields))
    assert.notEqual(after.rows.left, before.rows.left)
    assert.equal(after.rows.right, before.rows.right)
  }
  const switched = select(make({}, [], 'right'))
  assert.equal(switched.mainSessionId, 'right')
  assert.equal(select({ ...make(), phase: 'error' }).phase, 'error')
})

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
  const reveal = createDenSignal(null)
  const ui = createDenUI(React, {
    actions: {
      modal: createDenSignal(null), reveal, notice: createDenSignal(null),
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
  return { workspace, mount, changes, retained, host, toolsHosting, select, panel, views, sidebar, store, reveal }
}

test('only the warm main chat may keep layout across Desks and it has no interactive surface', t => {
  const f = fixture(t)
  f.toolsHosting.set(f.host)
  const [a, b] = panes(f.workspace.render())
  const parked = { onDesk: false, warmed: true, visible: false, active: false }
  const pane = f.mount(b.type, { ...b.props, ...parked })
  t.after(() => pane.unmount())
  assert.equal(pane.tree.props['data-den-parked'], '')
  assert.equal(pane.tree.props.hidden, true)
  assert.equal(pane.tree.props.inert, true)
  assert.equal(content(pane.tree).props.pane.canInteract, false)
  assert.equal(content(pane.tree).props.toolsActive, false)
  assert.equal(content(pane.tree).props.showOverlay, false)
  assert.equal(pane.render({ ...a.props, ...parked }).props['data-den-parked'], undefined)
  f.panel.set({ activePanelId: 'settings' })
  const hidden = panes(f.workspace.render())[1]
  assert.equal(pane.render({ ...hidden.props, warmed: true }).props['data-den-parked'], undefined)
  assert.equal(pane.render({ ...b.props, visible: true, warmed: true }).props.inert, undefined)
})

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

test('embedded Tools keep the board width without triggering RC.1 automatic fullscreen on resize', t => {
  const f = fixture(t)
  f.toolsHosting.set(f.host)
  const [first] = panes(f.workspace.render())
  const pane = f.mount(first.type, { ...first.props, visible: true })
  tabRow(pane.tree).onSelect(toolsId)
  const body = content(pane.render())
  const board = f.mount(body.type, body.props)
  t.after(() => { board.unmount(); pane.unmount() })
  for (const [viewport, boardWidth, expected] of [[1200, 360, 1200], [768, 340, 768], [767, 340, 768], [540, 516, 768], [960, 462, 960]]) {
    window.innerWidth = viewport
    const tools = surface(board.render({ ...body.props, boardWidth }))
    assert.equal(tools.active, true)
    assert.equal(tools.placement, 'embedded')
    assert.equal(tools.width, boardWidth - 2)
    assert.equal(tools.viewportWidth, expected)
  }
  assert.deepEqual(f.changes, [['left', true]])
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

test('a chat at the rail edge unlocks on the first visible pixel without a second geometry pass', t => {
  let report
  const original = Object.getOwnPropertyDescriptor(globalThis, 'IntersectionObserver')
  globalThis.IntersectionObserver = class {
    constructor(fn) { report = fn }
    observe() {} unobserve() {} disconnect() {}
  }
  t.after(() => { if (original) Object.defineProperty(globalThis, 'IntersectionObserver', original); else delete globalThis.IntersectionObserver })
  const f = fixture(t)
  const moves = []
  let reads = 0
  const scroller = { clientWidth: 590, clientLeft: 0, scrollWidth: 1168, scrollLeft: 0,
    getBoundingClientRect: () => ({ left: 0 }), scrollTo(options) { moves.push(options) } }
  one(f.workspace.tree, n => n.props.className === 'kden-strip').props.ref(scroller)
  const [first] = panes(f.workspace.render())
  first.props.register('a', { getBoundingClientRect: () => ({ left: 12 - scroller.scrollLeft, right: 578 - scroller.scrollLeft }) })
  const node = { dataset: { boardId: 'b' }, getBoundingClientRect() {
    ++reads; return { left: 590 - scroller.scrollLeft, right: 1156 - scroller.scrollLeft }
  } }
  first.props.register('b', node)
  f.workspace.render()
  report([{ target: node, isIntersecting: true, intersectionRatio: 0 }])
  reads = 0
  f.select('b'); f.reveal.set({ id: 'b', immediate: false })
  assert.equal(panes(f.workspace.render())[1].props.visible, false)
  assert.deepEqual(moves, [{ left: 578, behavior: 'smooth' }])
  assert.equal(reads, 1)
  scroller.scrollLeft = 1
  report([{ target: node, isIntersecting: true, intersectionRatio: 1 / 566 }])
  const target = panes(f.workspace.render())[1]
  const pane = f.mount(target.type, target.props)
  assert.equal(content(pane.tree).props.pane.canInteract, true)
  assert.equal(reads, 1)
  f.select('a'); f.reveal.set({ id: 'a', immediate: false }); f.workspace.render()
  assert.equal(moves.length, 2, 'reverse before the departing animation can move the target offscreen')
  f.reveal.set({ id: 'a', immediate: false }); f.workspace.render()
  assert.equal(moves.length, 2, 'a stationary visible chat needs no scroll')
  f.select('b'); f.reveal.set({ id: 'b', immediate: false }); f.workspace.render()
  assert.equal(moves.at(-1).behavior, 'smooth', 'partially visible chat')
  scroller.scrollLeft = 0
  report([{ target: node, isIntersecting: true, intersectionRatio: 0 }])
  f.reveal.set({ id: 'b', immediate: false }); f.workspace.render()
  assert.equal(moves.length, 4)
  assert.deepEqual(moves.at(-1), { left: 578, behavior: 'smooth' }, 'fully offscreen chat')
  window.matchMedia = query => ({ matches: query === '(prefers-reduced-motion: reduce)' })
  f.reveal.set({ id: 'b', immediate: false }); f.workspace.render()
  assert.deepEqual(moves.at(-1), { left: 578, behavior: 'instant' }, 'respect reduced motion')
  pane.unmount()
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
