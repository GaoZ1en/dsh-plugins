import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { denOverlaySpan } from '../src/den-ui.mjs'
import { createDenSignal } from '../src/den-controller.mjs'
import { DEN_STORAGE_KEY } from '../src/den-state.mjs'
import { createComponentHarness, nodes } from './support/dialog-component.mjs'
const root = new URL('../', import.meta.url)
const read = name => readFileSync(new URL(name, root), 'utf8')
const manifest = JSON.parse(read('package.json'))
const artifact = read(process.env.DSH_WEB_TEST_ARTIFACT ?? 'client.js')
const version = process.env.DSH_WEB_TEST_VERSION ?? manifest.version

test('one public bundle registers a spatial Desk and does not load the previous tab UI', () => {
  const patch = read('cordis.patch.yml')
  assert.equal(manifest.name, '@koishi/dsh-desk')
  assert.equal(manifest.dependencies, undefined)
  assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml')
  assert.deepEqual([...patch.matchAll(/\bid: ([\w-]+)/gu)].map(match => match[1]), ['koishi-desk'])
  assert.deepEqual(Object.keys(manifest.exports).sort(), ['.', './client', './icon', './locale/*.json', './package.json'])
  assert.ok(!patch.includes('@koishi/dsh-tab-web'))
  assert.match(patch, /^      config: \{\}$/mu)
  assert.doesNotMatch(artifact, /(?:[A-Z]:[\\/]|\/Users\/|\/home\/)[^\s/]+[\\/]Documents/u)
  assert.doesNotMatch(artifact, /\/koishi-desk-assets\/(?!pdf-)/u)
  assert.equal((artifact.match(/window\.__ModuleLoader__\.load\(/g) ?? []).length, 1)
  assert.ok(!artifact.includes('function createTabBar'))
  assert.ok(!artifact.includes('tabs.apply(ctx)'))
  let entry
  runInNewContext(artifact, { TextEncoder, window: { __ModuleLoader__: { load: value => { entry = value } } } })
  assert.equal(entry.id, '@koishi/dsh-desk')
  const imports = []
  const client = entry.factory(name => { imports.push(name); return {} })
  assert.deepEqual(imports, ['react', 'react-dom'])
  assert.equal(manifest.dsh.client.external, undefined, 'ReactDOM uses the platform module table')
  assert.equal(client.name, `koishi-desk@${version}`)
  assert.equal(typeof client.apply, 'function')
})

test('bundled search starts without a dictionary and loads the offline implementation only for Han text', () => {
  // Observe factory-private state in this VM only; the public plugin has no test exports.
  const marker = `name: 'koishi-desk@${version}',`
  const probe = artifact.replace(marker, marker + ' index: createPinyinIndex, dictionary: () => denPinyinLibrary,')
  let entry
  runInNewContext(probe, { TextEncoder, window: { __ModuleLoader__: { load: value => { entry = value } } } })
  const client = entry.factory(() => ({}))
  assert.equal(client.dictionary(), undefined); assert.equal(client.index('Desk'), null); assert.equal(client.dictionary(), undefined)
  assert.equal(client.index('量子').full, 'liangzi'); const first = client.dictionary(); assert.ok(first)
  assert.equal(client.index('物理').full, 'wuli'); assert.equal(client.dictionary(), first)
})

test('Client mounts the Desk even when its optional shortcut cannot register', () => {
  let entry
  const window = { location: { origin: 'https://example.test' }, localStorage: { getItem: () => null, setItem() {} }, __ModuleLoader__: { load: v => { entry = v } } }
  runInNewContext(artifact, { window, TextEncoder, URL, AbortController, crypto, console, queueMicrotask })
  const signal = value => ({ getSnapshot: () => value, subscribe: () => () => {} })
  const entries = []
  const attempted = []
  const client = entry.factory(() => ({ Component: class {}, memo: fn => fn, createContext: () => ({}) }))
  assert.doesNotThrow(() => client.apply({
    get: () => undefined, effect: fn => fn(), provide() {},
    layout: { panelInfo: signal({ activePanelId: null }) }, uiWorkspace: {},
    sessions: { list: signal({ phase: 'ready', ids: [], byId: {} }) }, workspaces: { list: signal({ phase: 'ready', items: [], archivedSessionIds: [] }) },
    locale: { bind: () => key => key, register: () => () => {}, subscribe: () => () => {} },
    shortcuts: { register(command) { attempted.push(command); throw Error('conflicting shortcut') } },
    slots: { inject: (_key, fn) => fn(), register: opt => { entries.push(opt); return () => {} } },
  }))
  assert.ok(attempted.some(command => command.id === 'koishi.den.desk.new'))
  assert.ok(attempted.every(command => command.id !== 'koishi.den.navigate'))
  assert.deepEqual(Object.keys(attempted.find(command => command.id === 'koishi.den.desk.new').defaults), ['desktop:macos'])
  const workspace = entries.find(entry => entry.name === 'main' && entry.key === 'conversation')
  assert.equal(workspace.priority, -20)
  assert.equal(JSON.stringify(workspace?.children?.['koishi.den.session.header.animations']), '{"kind":"list","scope":"session"}')
  assert.equal(JSON.stringify(workspace?.children?.['koishi.den.session.overlay']), '{"kind":"list","scope":"session"}')
  assert.equal(JSON.stringify(workspace?.children?.['koishi.den.session']), '{"kind":"single","scope":"session"}')
  assert.ok(entries.some(entry => entry.name === 'koishi.den.session'))
  assert.ok(entries.some(entry => entry.name === 'conversation.input.right' && entry.id === 'koishi-den-prompts'), 'Desk registers its template control without replacing the composer')
  for (const slot of ['koishi.den.session.header.animations', 'koishi.den.session.overlay']) {
    assert.ok(!entries.some(entry => entry.name === slot), `Desk supplies no default occupant for ${slot}`)
  }
})

// Exercise the actual components registered by the client. Feed their refs and host
// snapshots explicitly; this checks wiring, not native visibility or hit testing.
const one = (tree, predicate) => { const hits = nodes(tree, predicate); assert.equal(hits.length, 1); return hits[0] }
const byClass = (tree, name) => one(tree, n => n.props.className === name)
const session = { id: 's', title: 'Session', blank: true, retainedBy: { mainView: 1 } }
const sessionBoard = { id: 'chat', kind: 'session', sessionId: 's' }
const catalogs = () => ({ phase: 'ready', ids: ['s'], byId: { s: session } })
const workspaces = () => ({ phase: 'ready', archivedSessionIds: [], items: [{ workspaceId: 'w', sessionIds: ['s'], title: 'Local' }] })
const tick = () => new Promise(resolve => setImmediate(resolve))
function clientFixture(t, board, { catalog = catalogs(), dirs = workspaces(), activePanelId = null } = {}) {
  let entry
  const { React, mount } = createComponentHarness(), cleanups = [], entries = [], commands = new Map(), retained = [], released = []
  const hook = sig => select => select(sig.getSnapshot())
  const sessions = createDenSignal(catalog), directories = createDenSignal(dirs), panel = createDenSignal({ activePanelId })
  const desks = [{ id: 'first', name: 'First', boards: [board], activeBoardId: board.id }, { id: 'second', name: 'Second', boards: [] }]
  const data = new Map([[DEN_STORAGE_KEY, JSON.stringify({ version: 1, desks, activeDeskId: 'first' })]])
  const storage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value), removeItem: key => data.delete(key) }
  const frames = new Map(); let frameId = 0
  const window = Object.assign(new EventTarget(), { location: { origin: 'https://example.test' }, localStorage: storage,
    innerWidth: 1000, innerHeight: 800, requestAnimationFrame(fn) { frames.set(++frameId, fn); return frameId }, cancelAnimationFrame(id) { frames.delete(id) },
    document: { createElement(tag) { assert.equal(tag, 'iframe'); return Object.assign(new EventTarget(), { setAttribute() {}, remove() {} }) } },
    __ModuleLoader__: { load: v => { entry = v } } })
  runInNewContext(artifact, { window, TextEncoder, URL, AbortController, crypto, console, queueMicrotask, setTimeout, clearTimeout,
    requestAnimationFrame: () => 1, cancelAnimationFrame() {} })
  Object.assign(React, { memo: fn => fn, Component: class {}, createContext: value => ({ value }), useContext: ctx => ctx.value })
  const h = React.createElement
  const client = entry.factory(name => name === 'react' ? React : { createPortal: (child, target) => h('portal', { target }, child) })
  const register = command => { commands.set(command.id, command); return () => commands.delete(command.id) }
  const bindings = {}, shortcuts = { runtime: 'desktop', platform: 'macos', config: createDenSignal({ status: 'ready', revision: 1, document: { profiles: { 'desktop:macos': bindings } } }),
    register(command) { bindings[command.id] = command.id === 'koishi.tab.select2' ? { code: 'Digit2', modifiers: ['meta'] } : null; return register(command) } }
  const added = []
  const presets = { list: () => ({ ok: true, value: { presets: [{ id: 'standard' }, { id: 'research', name: 'Research' }] } }) }
  client.apply({ get: key => key === 'remote.agentPresets' ? presets : undefined, provide() {}, effect: fn => cleanups.push(fn()),
    sessions: { list: sessions, retain(id) { retained.push(id); return { id, ready: Promise.resolve(), release: () => released.push(id) } } },
    uiWorkspace: { openSession() {}, pickDirectory: () => '/chosen' }, layout: { panelInfo: panel },
    workspaces: { list: directories, create(input) { added.push(input.path); return null } }, shortcuts,
    locale: { bind: () => key => key, register: () => () => {}, subscribe: () => () => {} },
    slots: { inject: (_key, run) => run(), register: (descriptor, component) => { entries.push({ ...descriptor, component }); return () => {} } } })
  const find = (name, key) => entries.find(e => e.name === name && (!key || e.key === key || e.id === key)).component
  const mounts = []
  const component = (...args) => { const instance = mount(...args); mounts.push(instance); return instance }
  t.after(async () => { for (const view of mounts.reverse()) view.unmount(); for (const fn of cleanups.reverse()) await fn?.() })
  const props = { t: key => key, SessionProvider: Symbol('SessionProvider'), useSessions: hook(sessions), usePanelInfo: hook(panel), useSessionAccess: () => true,
    renderSlot: (name, properties) => h('slot', { name, ...properties }), renderFactorySlot: (name, properties) => h('factory-slot', { name, ...properties }) }
  const desk = component(find('main', 'conversation'), props)
  const pane = () => one(desk.render(), n => n.props.board?.id === board.id)
  return { React, component, desk, pane, find, props, panel, sessions, directories, commands, retained, released, added,
    frame: () => { for (const [id, fn] of [...frames]) { frames.delete(id); fn() } }, layout: () => JSON.parse(storage.getItem(DEN_STORAGE_KEY)) }
}

test('session body, header portal and click-through overlay share one retained host reference', t => {
  const f = clientFixture(t, sessionBoard), p = f.pane(), header = {}, body = { getBoundingClientRect: () => ({ left: 100, right: 600 }) }
  const strip = { getBoundingClientRect: () => ({ left: 120 }), clientLeft: 0, clientWidth: 400 }
  const props = { ...p.props, visible: true, width: 500, stripRef: { current: strip } }
  const pane = f.component(p.type, props, tree => {
    byClass(one(tree, n => n.type === 'header'), 'kden-head-animations').props.ref(header)
    byClass(tree, 'kden-board-body').props.ref.current = body
  })
  const content = tree => one(byClass(tree, 'kden-conversation-layer'), n => n.props.SessionProvider === f.props.SessionProvider)
  assert.equal(pane.tree.props['data-den-drop-session'], 's'); assert.equal(pane.tree.props['data-den-drop-paused'], undefined)
  const child = content(pane.render()), board = f.component(child.type, child.props), provider = board.render()
  assert.equal(one(provider, n => n.type === f.props.SessionProvider), provider); assert.equal(provider.props.session.id, 's')
  assert.ok(one(provider, n => n.props.name === 'koishi.den.session')); const portal = one(provider, n => n.type === 'portal')
  assert.equal(portal.props.target, header); assert.equal(one(portal, n => n.props.name === 'koishi.den.session.header.animations').props.boardWidth, 500)
  const paint = one(provider, n => typeof n.type === 'function'), overlay = f.component(paint.type, paint.props)
  const stage = overlay.render(); assert.equal(stage.props.inert, true); assert.equal(stage.props.style.width, 400)
  assert.equal(one(stage, n => n.props.name === 'koishi.den.session.overlay').props.boardWidth, 400)
  assert.equal(nodes(one(pane.tree, n => n.type === 'header'), n => n.props.className === stage.props.className).length, 0)
  for (const guard of [{ active: false }, { visible: false }, { toolsOpen: true }, { onDesk: false }]) {
    const next = pane.render({ ...props, ...guard }); const gated = board.render(content(next).props)
    assert.equal(nodes(gated, n => n.type === paint.type).length, 0)
    if (guard.toolsOpen || guard.visible === false || guard.onDesk === false) assert.equal(next.props['data-den-drop-paused'], '')
    if (guard.toolsOpen) assert.equal(byClass(next, 'kden-conversation-layer').props.inert, true)
    if (guard.visible === false) assert.equal(byClass(next, 'kden-board-body').props.inert, true)
  }
  assert.deepEqual(f.retained, ['s'])
  const css = one(f.desk.tree, n => n.type === 'style').children[0]
  const rules = css.split(`.${stage.props.className}{`)[1]?.split('}')[0].split(';') ?? []
  for (const rule of ['position:absolute', 'top:0', 'height:50%', 'overflow:clip', 'contain:paint', 'pointer-events:none']) assert.ok(rules.includes(rule), rule)
})

test('unresolved Session has no host menu or provider until both catalogs are ready', async t => {
  const f = clientFixture(t, sessionBoard, { dirs: { ...workspaces(), phase: 'error' } })
  const p = f.pane(), pane = f.component(p.type, p.props)
  assert.equal(one(pane.tree, n => n.props.role === 'status').children[0], 'sessionUnavailable')
  assert.equal(pane.tree.props['data-den-drop-session'], undefined)
  assert.equal(nodes(pane.tree, n => n.props.SessionProvider || n.props.name === 'contextMenu.button').length, 0)
  assert.deepEqual(f.retained, [])
  f.directories.set(workspaces()); await tick()
  const resolved = pane.render(f.pane().props), child = one(resolved, n => n.props.SessionProvider === f.props.SessionProvider)
  assert.ok(one(resolved, n => n.props.name === 'contextMenu.button'))
  const board = f.component(child.type, child.props); assert.equal(board.render().props.session.id, 's')
  assert.deepEqual(f.retained, ['s']); assert.deepEqual(f.released, [])
  f.sessions.set({ phase: 'ready', ids: [], byId: {} }); await tick(); assert.deepEqual(f.released, ['s'])
})

test('selecting the file parks web placement and routes back to the original sheet from one header', async t => {
  const start = { id: 'mixed', kind: 'web', sheets: [{ id: 'page', url: 'https://example.test/' }], sheetId: 'page',
    files: [{ id: 'note', file: { name: 'Paper.md', type: 'note' } }], fileId: 'note', activeSheetKind: 'web' }
  const f = clientFixture(t, start), p = f.pane(), pane = f.component(p.type, p.props)
  const web = () => byClass(pane.tree, 'kden-board-web-body')
  const headerControl = () => one(one(pane.tree, n => n.type === 'header'), n => n.props.board?.id === 'mixed')
  const control = headerControl(), controls = f.component(control.type, control.props)
  const pick = id => one(controls.tree, n => n.type === 'select').props.onChange({ currentTarget: { value: id } })
  const page = () => one(web(), n => n.props.board?.id === 'mixed')
  const viewport = { isConnected: true, getBoundingClientRect: () => ({ left: 10, top: 20, width: 500, height: 400 }) }
  const clip = { hidden: true, style: {} }, attachments = [], host = { style: {}, append: guest => attachments.push(guest) }
  const layer = f.component(f.find('shell.overlay', 'koishi-den-web'), f.props).tree
  const surface = f.component(layer.type, layer.props), permanent = one(surface.tree, n => n.props.id === 'web:sheet:page')
  f.component(permanent.type, permanent.props, tree => { tree.props.ref.current = clip; byClass(tree, 'den-web-carrier').props.ref.current = host })
  const placeholder = f.component(page().type, { ...page().props, stripRef: { current: viewport } }, tree => { byClass(tree, 'den-web-viewport').props.ref.current = viewport })
  await tick(); f.frame()
  assert.equal(web().props.hidden, false); assert.equal(page().props.visible, true); assert.equal(clip.hidden, false); assert.equal(attachments.length, 1)
  pick('file:note'); pane.render(f.pane().props); controls.render(headerControl().props)
  placeholder.render({ ...page().props, stripRef: { current: viewport } }); f.frame()
  assert.equal(web().props.hidden, true); assert.equal(page().props.visible, false); assert.equal(clip.hidden, true)
  assert.equal(one(byClass(pane.tree, 'kden-board-body'), n => n.props.ownerBoardId === 'mixed').props.board.id, 'note')
  assert.equal(one(controls.tree, n => n.type === 'select').props.value, 'file:note')
  pick('web:page'); pane.render(f.pane().props); controls.render(headerControl().props)
  placeholder.render({ ...page().props, stripRef: { current: viewport } }); f.frame()
  assert.equal(page().props.board.sheetId, 'page'); assert.equal(web().props.hidden, false); assert.equal(clip.hidden, false)
  assert.equal(attachments.length, 1, 'switching sheets reuses the attached guest')
  assert.equal(nodes(pane.tree, n => n.props.ownerBoardId === 'mixed').length, 0)
})

test('the overlay stage follows the visible conversation width at both rail edges', () => {
  const body = { left: 120, right: 580 }
  assert.deepEqual(denOverlaySpan(body, 60, 700), { left: 0, width: 460 })
  assert.deepEqual(denOverlaySpan(body, 200, 500), { left: 80, width: 380 })
  assert.deepEqual(denOverlaySpan(body, 60, 310), { left: 0, width: 250 })
  assert.deepEqual(denOverlaySpan(body, 370, 100), { left: 250, width: 100 })
  assert.deepEqual(denOverlaySpan(body, 580, 100), { left: 0, width: 0 })
})

test('installed Cordis activates the Client with sibling-owned Services', {
  skip: !process.versions.electron && 'Requires the installed Electron ASAR runtime',
}, async () => {
  const require = createRequire(import.meta.url)
  const { Context } = await import(pathToFileURL(require.resolve('@deepseek-ai/cordis', { paths: [process.env.DSH_INSTALL_DIR] })))
  let entry
  const window = { location: { origin: 'https://example.test' }, localStorage: { getItem: () => null, setItem() {} }, __ModuleLoader__: { load: v => { entry = v } } }
  runInNewContext(artifact, { window, TextEncoder, URL, AbortController, crypto, console, queueMicrotask })
  const signal = value => ({ getSnapshot: () => value, subscribe: () => () => {} })
  const entries = []
  const client = entry.factory(() => ({ Component: class {}, memo: fn => fn, createContext: () => ({}) }))
  const fixture = new Context()
  const remote = { get terminal() { throw Error('cannot get property "remote.terminal" without inject') },
    $stream() { assert.fail('An empty Desk cannot open a terminal stream') } }
  const services = {
    remote, 'remote.terminal': {}, layout: { panelInfo: signal({ activePanelId: null }) }, uiWorkspace: {},
    sessions: { list: signal({ phase: 'ready', ids: [], byId: {} }) }, workspaces: { list: signal({ phase: 'ready', items: [], archivedSessionIds: [] }) },
    locale: { getLocale: () => ({ active: 'zh' }), bind: () => key => key, register: () => () => {}, subscribe: () => () => {} },
    shortcuts: { register: () => () => {} },
    slots: { inject: (_key, fn) => fn(), register: opt => { entries.push(opt); return () => {} } },
  }
  const providers = []
  let fiber
  try {
    for (const [key, value] of Object.entries(services)) {
      const provider = fixture.plugin({ name: `provider:${key}`, apply(ctx) { ctx.provide(key, value) } })
      providers.push(provider)
      await provider.await()
    }
    fiber = fixture.plugin({ ...client, apply(ctx) { client.apply(ctx) } })
    await fiber.await()
    assert.equal(fiber.state, 2)
    assert.ok(entries.some(entry => entry.name === 'main' && entry.key === 'conversation'))
    assert.ok(entries.some(entry => entry.id === 'koishi-den-terminal-style'), 'remote available via the checked optional lookup')
  } finally {
    await fiber?.dispose()
    for (const provider of providers.reverse()) await provider.dispose()
  }
})

test('built client includes real Den sources and independently reusable offline helpers', () => {
  for (const name of ['core', 'carrier', 'den-state', 'den-file-catalog', 'den-file-picks', 'den-document-engine', 'den-client-lifetime', 'den-controller', 'den-safety', 'den-web', 'den-terminal-runtime', 'den-terminal-body', 'den-ui', 'den-apply']) {
    const block = read(`src/${name}.mjs`).replace(/^import [^\n]*\n/gm, '').replace(/^export /gm, '')
    assert.ok(artifact.includes(block), name)
  }
  for (const file of ['shortcuts', 'quick-open', 'quick-open-view', 'pinyin', 'workspace-order']) {
    const helper = read(`modules/tabs/src/${file}.mjs`).replace(/^import [^\n]*\n/gm, '').replace(/^export /gm, '')
    assert.ok(artifact.includes(helper), file)
  }
  assert.ok(manifest.files.includes('modules/tabs/src'))
  assert.ok(manifest.files.includes('modules/tabs/LICENSE'))
  assert.ok(manifest.files.includes('src'))
  assert.ok(manifest.dsh.client.inject.includes('@deepseek-ai/dsh-client-shortcuts'))
  assert.ok(artifact.includes("'workspaces', 'shortcuts'"))
  assert.ok(artifact.includes('function loadDenTerminalAssets()'))
})

test('the production client ships one lazy source editor and one set of render fonts', () => {
  assert.ok(artifact.includes('function loadDenNoteAssets()'))
  assert.ok(artifact.includes('createDenNoteView'))
  assert.ok(artifact.includes('cm-content'))
  assert.equal(artifact.split('url(data:font/woff2;base64,').length - 1, 20)
  assert.doesNotMatch(artifact, /milkdown|prosemirror/iu)
  assert.match(read('src/vendor/note/LICENSES.txt'), /@codemirror\/state/u)
})

test('registered numbered shortcut switches the actual Desk only in the main panel', async t => {
  const f = clientFixture(t, sessionBoard); await tick()
  const rows = [...f.commands.values()].filter(row => /^koishi\.tab\.select\d$/.test(row.id))
  assert.equal(rows.length, 9); assert.ok(![...f.commands.keys()].some(id => id.startsWith('koishi.den.desk.select')))
  const command = f.commands.get('koishi.tab.select2'); assert.equal(command.label(), 'desk 2')
  const press = () => { const result = command.resolve({ modal: null, region: 'page' }); if (result.status === 'handled') result.run() }
  f.panel.set({ activePanelId: 'other' }); press(); assert.equal(f.layout().activeDeskId, 'first')
  f.panel.set({ activePanelId: null }); press(); assert.equal(f.layout().activeDeskId, 'second')
})

// The native popover APIs are the boundary under test: default focus, open and
// close callbacks are driven explicitly. This does not claim browser focus order.
function menuRefs() {
  const focus = [], rect = { left: 12, right: 150, top: 10, bottom: 30, width: 138, height: 20 }
  const trigger = { isConnected: true, focus: () => focus.push('trigger'), getBoundingClientRect: () => rect }
  const popup = Object.assign(new EventTarget(), {
    open: false, style: {}, ownerDocument: { documentElement: { clientWidth: 800, clientHeight: 500 } },
    matches: () => popup.open, showPopover() { this.open = true },
    hidePopover() { this.dispatchEvent(Object.assign(new Event('beforetoggle'), { newState: 'closed' })); this.open = false },
    getBoundingClientRect: () => rect, querySelector: () => ({ focus: () => focus.push('first') }),
    setAttribute(name, value) { this[name] = value }, removeAttribute(name) { delete this[name] },
  })
  return { trigger, popup, focus, attach: tree => { tree.props.ref.current = popup } }
}

test('Desk popover owns a menu role only while open and Escape restores its trigger', t => {
  const f = clientFixture(t, sessionBoard), group = one(f.desk.tree, n => n.props.desks)
  const tabs = f.component(group.type, group.props), refs = menuRefs()
  const request = () => one(tabs.tree, n => n.props.variant === 'desk').props.onContext('first', refs.trigger)
  const menus = () => nodes(tabs.render(), n => n.props.request)
  assert.equal(menus().length, 0); request()
  const [entry] = menus(), view = f.component(entry.type, entry.props, refs.attach)
  assert.equal(view.tree.props.role, undefined); assert.equal(refs.popup.role, 'menu'); assert.deepEqual(refs.focus, ['first'])
  view.tree.props.onKeyDown({ key: 'Escape', preventDefault() {}, stopPropagation() {} })
  assert.equal(refs.popup.role, undefined); assert.equal(refs.popup.open, false); assert.equal(menus().length, 0)
  assert.deepEqual(refs.focus, ['first','trigger'])
  // Light dismissal can arrive with no key handler while the tree is still mounted.
  request(); const [again] = menus(); view.render(again.props); assert.equal(refs.popup.role, 'menu')
  refs.popup.hidePopover(); assert.equal(refs.popup.role, undefined)
  refs.popup.dispatchEvent(new Event('toggle')); assert.equal(menus().length, 0)
})

test('blank composer exposes checked workspace and preset choices, with a separate add-workspace action', async t => {
  const f = clientFixture(t, sessionBoard)
  // Supply the scope that the registered embedded Session passes to this dock.
  const pane = f.component(f.pane().type, { ...f.pane().props, visible: true })
  const bound = one(pane.tree, n => n.props.SessionProvider === f.props.SessionProvider)
  f.React.useContext = () => ({ ...bound.props.pane, view: 'chat' })
  const dock = f.component(f.find('conversation.input.dock', 'koishi-den-blank-session-controls'), {
    t: key => key, sessionId: 's', session: { sessionId: 's', openState: 'open', blank: true }, input: { phase: 'plain', attachmentIds: [] },
    useAccess: () => true, useRemoteAccess: () => true, useConversation: fn => fn({}), useProjection: () => 'standard',
  })
  const controls = f.component(dock.tree.type, dock.tree.props); await tick()
  const refs = menuRefs(), open = (label) => {
    one(controls.render(), n => n.type === 'button' && n.props['aria-label'] === label).props.onClick({ currentTarget: refs.trigger })
    const menu = one(controls.render(), n => n.props.variant === 'choice')
    return f.component(menu.type, menu.props, refs.attach)
  }
  const preset = open('preset: presetStandardName')
  assert.equal(one(preset.tree, n => n.props.role === 'menuitemradio' && n.props['aria-checked']).props['aria-label'], 'presetStandardName')
  assert.equal(one(preset.tree, n => n.props['aria-label'] === 'Research').props['aria-checked'], false)
  preset.tree.props.onKeyDown({ key: 'Escape', preventDefault() {}, stopPropagation() {} })
  const menu = open('workspace: Local')
  assert.equal(one(menu.tree, n => n.props.role === 'menuitemradio' && n.props['aria-checked']).props['aria-label'], 'Local')
  const add = one(menu.tree, n => n.props.role === 'menuitem' && n.props['aria-label'] === 'addWorkspace'); add.props.onClick()
  await tick(); assert.deepEqual(f.added, ['/chosen'])
  const css = one(f.desk.tree, n => n.type === 'style').children[0]
  assert.match(css, /\.kden-blank-controls-inset\{[^}]*padding-inline:var\(--dsh-composer-side-clearance,/u)
  assert.match(css, /\.kden-blank-controls\{[^}]*max-inline-size:var\(--dsh-composer-card-max-width,/u)
})

test('migration retains storage/keyboard identities and vendor licenses', () => {
  for (const value of ['koishi.web.desks.v1', 'koishi.web.pins.v1', 'koishi.web.preferences.v1', 'koishi.tab.workspaceOrder.v1', 'koishi.tab.shortcuts.v1', 'dsh.tab.view.v2', 'dsh.tab.openSessions.v1', 'koishi.tab.new', 'koishi.tab.close', 'dsh-dots:personal-browser']) assert.ok(artifact.includes(value), value)
  for (const lang of ['zh', 'en']) {
    const locale = JSON.parse(read(`locale/${lang}.json`))
    assert.ok(locale.meta.title && locale.meta.description)
  }
  assert.ok(read('icon.svg').startsWith('<svg'))
  assert.ok(read('LICENSE').includes('MIT'))
  assert.ok(read('modules/tabs/LICENSE').includes('imchangchang'))
  for (const name of ['XTERM-LICENSE', 'ADDON-FIT-LICENSE']) assert.match(read(`src/vendor/terminal/${name}`), /MIT License|Permission is hereby granted/)
})
