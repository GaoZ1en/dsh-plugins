import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { sdk, sdkOptions } from './support/rc1-sdk.mjs'
import { denOverlaySpan } from '../src/den-ui.mjs'
import { createDenSignal } from '../src/den-controller.mjs'
import { DEN_STORAGE_KEY } from '../src/den-state.mjs'
import { COLOR_OVERRIDES } from '../src/appearance/palette.mjs'
import { FRAME_STYLE } from '../src/appearance/chrome.mjs'
import { REASONING_STYLE } from '../src/appearance/reasoning.mjs'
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
  assert.equal(manifest.exports['./note-access'], undefined)
  assert.equal(manifest.exports['./file-access'], undefined)
  assert.ok(!artifact.includes("'/koishi-desk-note'"))
  assert.ok(!patch.includes('@koishi/dsh-tab-web'))
  assert.equal((artifact.match(/window\.__ModuleLoader__\.load\(/g) ?? []).length, 1)
  assert.ok(!artifact.includes('function createTabBar'))
  assert.ok(!artifact.includes('tabs.apply(ctx)'))
  const entries = []
  const window = { __ModuleLoader__: { load: value => entries.push(value) } }
  const context = { window, TextEncoder }
  runInNewContext(artifact, context, { codeGeneration: { strings: false, wasm: false } })
  assert.equal(entries.length, 1)
  const [entry] = entries
  assert.equal(entry.id, '@koishi/dsh-desk')
  const imports = []
  const client = entry.factory(name => { imports.push(name); return {} })
  assert.deepEqual(Reflect.ownKeys(context), ['window', 'TextEncoder'])
  assert.deepEqual(Reflect.ownKeys(window), ['__ModuleLoader__'])
  assert.deepEqual([...client.inject], ['slots', 'locale', 'layout', 'sessions', 'uiWorkspace', 'workspaces', 'shortcuts', 'theme'])
  assert.doesNotMatch(artifact, /dsh-chatgpt-message-style|koishi-message-style@/)
  assert.deepEqual(imports, ['react', 'react-dom'])
  assert.equal(manifest.dsh.client.external, undefined, 'ReactDOM uses the platform module table')
  assert.equal(client.name, `koishi-desk@${version}`)
  assert.equal(typeof client.apply, 'function')
})

test('bundled quick-open uses host React and resolves offline pinyin from the actual registered overlay', async t => {
  const catalog = catalogs()
  catalog.byId.s = { ...session, blank: false, title: '量子物理' }
  const f = clientFixture(t, sessionBoard, { catalog })
  await tick()
  const dialog = { open: false, showModal() { this.open = true }, close() { this.open = false } }
  const picker = f.component(f.find('shell.overlay', 'koishi-session-quick-open'), {
    ...f.props, useWorkspaces: select => select(f.directories.getSnapshot()),
  }, tree => { one(tree, n => n.type === 'dialog').props.ref.current = dialog })
  f.commands.get('koishi.session.quickOpen').resolve({ modal: null, region: 'page' }).run()
  const input = one(picker.render(), n => n.props.role === 'combobox')
  assert.equal(dialog.open, true)
  for (const [value, count] of [['liangzi', 1], ['lz wuli', 1], ['other', 0]]) {
    input.props.onChange({ target: { value } })
    assert.equal(nodes(picker.render(), n => n.props.role === 'option').length, count)
  }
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
    get: () => undefined, effect: fn => fn(), provide() {}, theme: { overrideTokens: () => () => {} },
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
function clientFixture(t, board, { catalog = catalogs(), dirs = workspaces(), activePanelId = null, savedPin = false } = {}) {
  let entry
  const { React, mount } = createComponentHarness(), cleanups = [], entries = [], commands = new Map(), retained = [], released = []
  const hook = sig => select => select(sig.getSnapshot())
  const sessions = createDenSignal(catalog), directories = createDenSignal(dirs), panel = createDenSignal({ activePanelId })
  const desks = [{ id: 'first', name: 'First', boards: [board], activeBoardId: board.id }, { id: 'second', name: 'Second', boards: [] }]
  const data = new Map([[DEN_STORAGE_KEY, JSON.stringify({ version: 1, desks, activeDeskId: 'first' })]])
  if (savedPin) data.set('koishi.web.pins.v1', JSON.stringify({ version: 1, initialized: true,
    pinnedPages: [{ id: 'web:fixed', title: 'Example', startUrl: 'https://fixed.example.test/' }] }))
  const storage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value), removeItem: key => data.delete(key) }
  const frames = new Map(); let frameId = 0
  const listenerTypes = [], slotInjections = []
  class PageTarget extends EventTarget {
    addEventListener(type, ...args) { listenerTypes.push(type); super.addEventListener(type, ...args) }
  }
  const window = Object.assign(new PageTarget(), { location: { origin: 'https://example.test' }, localStorage: storage,
    innerWidth: 1000, innerHeight: 800, requestAnimationFrame(fn) { frames.set(++frameId, fn); return frameId }, cancelAnimationFrame(id) { frames.delete(id) },
    document: Object.assign(new PageTarget(), { hasFocus: () => true, querySelector: () => null,
      createElement(tag) { assert.equal(tag, 'iframe'); return Object.assign(new EventTarget(), { setAttribute() {}, remove() {} }) } }),
    __ModuleLoader__: { load: v => { entry = v } } })
  runInNewContext(artifact, { window, document: window.document, TextEncoder, URL, AbortController, crypto, console, queueMicrotask, setTimeout, clearTimeout,
    requestAnimationFrame: window.requestAnimationFrame, cancelAnimationFrame: window.cancelAnimationFrame })
  Object.assign(React, { memo: fn => fn, Component: class {}, createContext: value => ({ value }), useContext: ctx => ctx.value })
  const h = React.createElement
  const client = entry.factory(name => name === 'react' ? React : { createPortal: (child, target) => h('portal', { target }, child) })
  const register = command => { commands.set(command.id, command); return () => commands.delete(command.id) }
  const bindings = {}, shortcuts = { runtime: 'desktop', platform: 'macos', config: createDenSignal({ status: 'ready', revision: 1, document: { profiles: { 'desktop:macos': bindings } } }),
    observeFixedInput: () => () => {},
    register(command) { bindings[command.id] = command.id === 'koishi.tab.select2' ? { code: 'Digit2', modifiers: ['meta'] } : null; return register(command) } }
  const added = []
  const presets = { list: () => ({ ok: true, value: { presets: [{ id: 'standard' }, { id: 'research', name: 'Research' }] } }) }
  const focused = []
  const conversation = { input: { for: ctx => ({ canInsertReferences: () => true, focus: () => focused.push(ctx.id) }) } }
  let injectTools
  const layers = new Map()
  client.apply({ get: key => key === 'remote.agentPresets' ? presets : key === 'conversation' ? conversation : undefined, provide() {}, effect: fn => cleanups.push(fn()),
    theme: { overrideTokens(source, tokens) {
      assert.equal(layers.has(source), false)
      layers.set(source, tokens)
      return () => layers.delete(source)
    } },
    inject(names, register) {
      if (names.includes('sidebarRightHosting')) injectTools = sidebarRightHosting => register({
        sidebarRightHosting, effect: fn => cleanups.push(fn()),
      })
    },
    sessions: { list: sessions, binding: id => ({ ctx: { id } }), retain(id) { retained.push(id); return { id, ready: Promise.resolve(), release: () => released.push(id) } } },
    uiWorkspace: { openSession() {}, pickDirectory: () => '/chosen' }, layout: { panelInfo: panel },
    workspaces: { list: directories, create(input) { added.push(input.path); return null } }, shortcuts,
    locale: { bind: () => key => key, register: () => () => {}, subscribe: () => () => {} },
    slots: { inject: (key, run) => { slotInjections.push(key); return run() }, register: (descriptor, component) => { entries.push({ ...descriptor, component }); return () => {} } } })
  const find = (name, key) => entries.find(e => e.name === name && (!key || e.key === key || e.id === key)).component
  const mounts = []
  const component = (...args) => { const instance = mount(...args); mounts.push(instance); return instance }
  t.after(async () => { for (const view of mounts.reverse()) view.unmount(); for (const fn of cleanups.reverse()) await fn?.() })
  const props = { t: key => key, SessionProvider: Symbol('SessionProvider'), useSessions: hook(sessions), usePanelInfo: hook(panel), useSessionAccess: () => true,
    renderSlot: (name, properties) => h('slot', { name, ...properties }), renderFactorySlot: (name, properties) => h('factory-slot', { name, ...properties }) }
  const desk = component(find('main', 'conversation'), props)
  const pane = () => one(desk.render(), n => n.props.board?.id === board.id)
  return { React, component, desk, pane, find, props, panel, sessions, directories, commands, retained, released, added,
    entries, slotInjections, listenerTypes, injectTools, layers, storage, focused,
    frame: () => { for (const [id, fn] of [...frames]) { frames.delete(id); fn() } }, layout: () => JSON.parse(storage.getItem(DEN_STORAGE_KEY)) }
}

test('the page-only bundle slot applies live Desk preferences without overwriting manual widths or snippets', t => {
  const f = clientFixture(t, { ...sessionBoard, width: 0.73 }, { activePanelId: 'settings' })
  const config = f.find('plugins.bundle.config', manifest.name)
  assert.equal(config({ view: 'row' }), null)
  const root = config({ view: 'page', t: f.props.t })
  const page = f.component(root.type, root.props)
  const sections = () => nodes(page.render(), n => n.type === 'section')
  const visible = () => sections().filter(n => !n.props.hidden)
  const button = (tree, key) => one(tree, n => n.type === 'button' && n.children[0] === key)
  const open = key => { button(page.render(), key).props.onClick(); return visible()[0] }
  const control = key => one(visible(), n => n.props['aria-label'] === key)
  const change = (key, value) => control(key).props.onChange({ target: { value } })
  const reset = () => button(visible(), 'settingsReset').props.onClick()
  const settings = () => JSON.parse(f.storage.getItem('koishi.desk.preferences.v1'))
  const style = f.component(f.find('shell.overlay', 'koishi-den-appearance'), {})
  assert.equal(settings(), null)
  assert.deepEqual(sections().map(n => n.props['aria-label']), ['settingsLayout', 'settingsLook', 'settingsWeb', 'settingsEditor'])
  assert.equal(visible().length, 1)
  assert.deepEqual(nodes(visible(), n => n.props.type === 'range').map(n => n.props.value), [50, 12, 10])
  assert.equal(nodes(page.tree, n => n.props.embedded).length, 0)
  change('settingsWidth', '70'); change('settingsGap', '22'); change('settingsStep', '15')
  assert.equal(f.pane().props.board.width, .73)
  assert.equal(one(f.desk.render(), n => n.props.className === 'kden-strip').props.style['--kden-rail-gap'], '22px')
  open('settingsLook'); change('settingsPalette', 'native')
  assert.equal(f.layers.size, 0)
  control('settingsReasoning').props.onClick(); assert.equal(style.render().children[0], FRAME_STYLE)
  control('settingsFrame').props.onClick(); assert.equal(style.render(), null)
  reset(); assert.equal(f.layers.size, 1); assert.equal(settings().boardWidth, 70)
  assert.equal(style.render().children[0], `${FRAME_STYLE}\n${REASONING_STYLE}`)
  const editor = one(open('settingsEditor'), n => n.props.embedded)
  change('settingsSaveDelay', '1500'); control('settingsCompletion').props.onClick()
  assert.equal(settings().autosaveMs, 1500); assert.equal(settings().completion, false)
  open('settingsLayout'); reset(); assert.equal(settings().boardWidth, 50)
  assert.equal(settings().completion, false)
  assert.equal(one(page.render(), n => n.props.embedded).type, editor.type)
  assert.ok(!f.entries.some(entry => entry.id === 'koishi-desk-memory'))
  assert.equal(f.storage.getItem('koishi.desk.noteProfile.v1'), null)
  const write = f.storage.setItem
  f.storage.setItem = () => { throw Error('quota') }
  change('settingsWidth', '99')
  assert.equal(control('settingsWidth').props.value, 50)
  assert.equal(one(visible(), n => n.props.role === 'alert').children[0], 'settingsFailed')
  f.storage.setItem = write
})

test('shipped editor stages multiple snippet edits and publishes once on the save shortcut', t => {
  const f = clientFixture(t, sessionBoard, { activePanelId: 'settings' })
  const root = f.find('plugins.bundle.config', manifest.name)({ view: 'page', t: f.props.t })
  const page = f.component(root.type, root.props)
  const click = (view, key) => one(view.render(), n => n.type === 'button' && n.children[0] === key).props.onClick()
  click(page, 'settingsEditor')
  const editor = one(page.render(), n => n.props.embedded)
  const snippet = f.component(editor.type, editor.props)
  const field = key => one(snippet.render(), n => n.type === 'label' && n.children[0] === key).children[1]
  const set = (label, value) => field(label).props.onChange({ target: { value } })
  const profileKey = 'koishi.desk.noteProfile.v1'
  const write = f.storage.setItem
  let count = 0
  f.storage.setItem = (key, value) => { if (key === profileKey) count++; write(key, value) }
  click(snippet, 'New')
  set('Trigger', 'ket'); set('Replacement', '|$0\\rangle'); set('Scope', 'M')
  assert.equal(field('Options').props.value, 'MA')
  click(snippet, 'New')
  set('Trigger', 'bra'); set('Replacement', '\\langle $0|')
  assert.equal(count, 0)
  click(page, 'settingsWeb'); click(page, 'settingsEditor')
  assert.equal(one(page.render(), n => n.props.embedded).type, editor.type)
  snippet.render().props.onKeyDown({ key: 's', metaKey: true, preventDefault() {}, stopPropagation() {} })
  assert.equal(count, 1)
  const stored = f.storage.getItem(profileKey)
  assert.deepEqual(JSON.parse(JSON.parse(stored).source).rules.map(r => [r.trigger, r.options]), [['ket', 'MA'], ['bra', 'mA']])
  click(snippet, 'Configuration source')
  set('Configuration source', '{disabled:1}')
  assert.equal(field('Configuration source').props.value, '{disabled:1}')
  assert.ok(one(snippet.tree, n => n.props.role === 'alert'))
  assert.equal(one(snippet.tree, n => n.children[0] === 'save').props.disabled, true)
  assert.equal(f.storage.getItem(profileKey), stored)
})

test('the browsing panel shares the live browser ledger, validates pinned homepages and resets only web preferences', t => {
  const f = clientFixture(t, sessionBoard, { activePanelId: 'settings', savedPin: true })
  const root = f.find('plugins.bundle.config', manifest.name)({ view: 'page', t: f.props.t })
  const page = f.component(root.type, root.props)
  one(page.tree, n => n.children[0] === 'settingsWeb').props.onClick()
  const entry = one(page.render(), n => n.props.commit)
  const browser = f.component(entry.type, entry.props)
  const control = key => one(browser.render(), n => n.props['aria-label'] === key)
  const preferences = () => JSON.parse(f.storage.getItem('koishi.web.preferences.v1'))
  control('denWebSearch').props.onChange({ target: { value: 'duckduckgo' } })
  control('denWebBar').props.onClick()
  assert.deepEqual(preferences(), { version: 1, searchEngine: 'duckduckgo', toolbarAutoHide: true })
  one(browser.render(), n => n.children[0] === 'denWebEditPin').props.onClick()
  const form = one(browser.render(), n => n.props.onSave)
  form.props.onSave({ title: 'Rejected', startUrl: 'file:///tmp/den-note.md' })
  assert.equal(one(browser.render(), n => n.props.role === 'alert').children[0], 'denWebInvalidUrl')
  form.props.onSave({ title: 'Updated', startUrl: 'https://example.org/' })
  assert.equal(one(browser.render(), n => n.props.title === 'Updated').children[0], 'Updated')
  const pins = f.storage.getItem('koishi.web.pins.v1'); assert.ok(pins.includes('Updated'))
  one(browser.render(), n => n.children[0] === 'settingsReset').props.onClick()
  assert.deepEqual(preferences(), { version: 1, searchEngine: 'google', toolbarAutoHide: false })
  assert.equal(f.storage.getItem('koishi.web.pins.v1'), pins)
  assert.equal(f.storage.getItem('koishi.desk.preferences.v1'), null)
})

test('the loaded Desk owns one global appearance layer without taking user or steering slots', t => {
  const f = clientFixture(t, sessionBoard, { activePanelId: 'settings' })
  assert.deepEqual([...f.layers.keys()], [manifest.name])
  assert.deepEqual(structuredClone(f.layers.get(manifest.name)), COLOR_OVERRIDES)
  const styles = f.entries.filter(e => e.id === 'koishi-den-appearance')
  assert.equal(styles.length, 1)
  assert.equal(styles[0].name, 'shell.overlay')
  const sheet = f.component(styles[0].component, {}).tree
  assert.equal(sheet.type, 'style')
  assert.equal(sheet.children[0], `${FRAME_STYLE}\n${REASONING_STYLE}`)
  // Desk already annotates template sources in the native user renderer's
  // child chain. Keep that hook without replacing conversation.chat.node.
  assert.deepEqual(f.slotInjections.filter(key => key.startsWith('conversation.chat.')).sort(), [
    'conversation.chat.reasoning.body', 'conversation.chat.user.before',
  ])
  const [entry] = f.entries.filter(e => e.name === 'conversation.chat.reasoning.body')
  assert.equal(entry.priority, 29)
  for (const running of [true, false]) {
    const calls = []
    const body = entry.component({ text: '思考 λ', rawText: 'raw', running, renderFactorySlot(name, props) {
      calls.push([name, structuredClone(props)])
      return 'native'
    } })
    assert.deepEqual(calls, [['conversation.chat.reasoning.content', { text: '思考 λ', running }]])
    assert.equal(body.props.className, 'kden-reasoning')
    assert.deepEqual(body.children, ['native'])
  }
})

test('bundled bracket navigation hands the keyboard to the mounted, interactive chat only once', async t => {
  const f = clientFixture(t, sessionBoard, { savedPin: true }), p = f.pane()
  await tick() // The preceding shortcut group must finish registration.
  const pane = f.component(p.type, { ...p.props, visible: false })
  const body = tree => one(tree, n => n.props.SessionProvider === f.props.SessionProvider)
  const board = f.component(body(pane.tree).type, body(pane.tree).props)
  const props = changes => {
    const tree = pane.render({ ...p.props, visible: true, ...changes })
    const seat = one(board.render(body(tree).props), n => n.props.name === 'koishi.den.session')
    return { ...seat.props, ...f.props, sessionId: 's', useSession: select => select({ ...session, sessionId: 's', openState: 'open' }),
      useConversation: select => select({ activeTargets: new Set() }) }
  }
  const view = f.component(f.find('koishi.den.session'), props({ visible: false }))
  const press = id => f.commands.get('koishi.tab.' + id).resolve({ modal: null, region: 'editable' }).run()
  press('next'); f.frame() // The second board is a saved Web page.
  assert.equal(f.pane().props.active, false)
  press('previous'); f.frame()
  assert.equal(f.pane().props.active, true)
  assert.equal(byClass(pane.tree, 'kden-board-body').props.inert, true)
  for (const change of [{ mainSessionId: null }, { active: false }, { archived: true },
    { toolsHosting: { expanded: () => createDenSignal(true), setExpanded() {} } }]) {
    view.render(props(change)); f.frame()
  }
  view.render({ ...props({}), view: 'trajectory' }); f.frame(); await tick()
  view.render({ ...props({}), useSession: select => select({ ...session, sessionId: 's', openState: 'loading' }) })
  await Promise.resolve()
  assert.deepEqual(f.focused, [])
  view.render(props({})); await Promise.resolve()
  assert.equal(byClass(pane.tree, 'kden-board-body').props.inert, undefined)
  assert.deepEqual(f.focused, ['s'])
  view.render(props({ visible: false })); view.render(props({})); f.frame(); await tick()
  assert.deepEqual(f.focused, ['s'])
  press('previous'); press('next'); await Promise.resolve()
  assert.deepEqual(f.focused, ['s', 's'])
})

test('mounted Desk leaves attachment intake and drag events to the native conversation occurrence', t => {
  const f = clientFixture(t, sessionBoard), p = f.pane(), base = { ...p.props, visible: true, warmed: true }, pane = f.component(p.type, base)
  const boardProps = one(pane.tree, n => n.props.SessionProvider === f.props.SessionProvider)
  const board = f.component(boardProps.type, boardProps.props)
  const seat = one(board.render(), n => n.props.name === 'koishi.den.session')
  const sessionProps = { ...seat.props, ...f.props, sessionId: 's', useSession: select => select({ ...session, sessionId: 's', openState: 'open' }),
    useConversation: select => select({ activeTargets: new Set() }) }
  const sessionView = f.component(f.find(seat.props.name), sessionProps), chat = sessionView.tree
  const native = one(chat, n => n.props.name === 'conversation.content')
  assert.equal(native.props.variant, 'embedded')
  assert.equal(typeof native.props.onWorkspaceSelected, 'function')
  assert.equal(native.props.fileDropArea, 'conversation')
  const trajectory = sessionView.render({ ...sessionProps, view: 'trajectory' })
  assert.equal(one(trajectory, n => n.props.name === 'conversation.content').props.fileDropArea, 'composer')
  f.frame() // Initially cold, inactive panes are inert until placement settles.
  const expanded = createDenSignal(true)
  for (const [change, view, expected] of [
    [{ active: false }, 'chat', 'conversation'], // visible blank Session; no focus required
    [{ visible: false }, 'chat', 'none'],
    [{ onDesk: false, active: false }, 'trajectory', 'none'], // hidden Desk or retained settings view
    [{ toolsHosting: { expanded: () => expanded, setExpanded() {} } }, 'chat', 'none'],
  ]) {
    const changed = one(pane.render({ ...base, ...change }), n => n.props.SessionProvider === f.props.SessionProvider)
    const slot = one(board.render(changed.props), n => n.props.name === 'koishi.den.session')
    const updated = sessionView.render({ ...sessionProps, ...slot.props, view })
    assert.equal(one(updated, n => n.props.name === 'conversation.content').props.fileDropArea, expected)
  }
  // PDFs live on file/web boards, not beneath an embedded Session. No hidden
  // conversation factory or catch-all drop surface is mounted on their behalf.
  const pdf = { id: 'pdf', kind: 'file', files: [{ id: 'paper', file: { type: 'pdf', name: 'Paper.pdf' } }], fileId: 'paper' }
  const file = pane.render({ ...base, board: pdf, sessionConfirmed: false })
  assert.equal(nodes(file, n => n.props.SessionProvider || n.props.name === 'conversation.content').length, 0)
  assert.ok(!manifest.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-attachment'))
  assert.ok(!f.slotInjections.includes('conversation.input.attachments'))
  assert.ok(!f.entries.some(entry => entry.name === 'conversation.input.attachments'))
  assert.deepEqual(f.listenerTypes.filter(type => /^(?:drag(?:start|enter|over|leave|end)?|drop)$/.test(type)), [])
  for (const tree of [f.desk.tree, pane.tree, board.tree, chat, trajectory]) {
    assert.equal(nodes(tree, n => Object.keys(n.props).some(key => /^on(?:Drag(?:Start|Enter|Over|Leave|End)?|Drop)(?:Capture)?$/.test(key))).length, 0)
  }
})

test('session body, header portal and click-through overlay share one retained host reference', t => {
  const f = clientFixture(t, sessionBoard), p = f.pane(), header = {}, body = { getBoundingClientRect: () => ({ left: 100, right: 600 }) }
  const strip = { getBoundingClientRect: () => ({ left: 120 }), clientLeft: 0, clientWidth: 400 }
  const props = { ...p.props, visible: true, width: 500, stripRef: { current: strip } }
  const pane = f.component(p.type, props, tree => {
    byClass(one(tree, n => n.type === 'header'), 'kden-head-animations').props.ref(header)
    byClass(tree, 'kden-board-body').props.ref.current = body
  })
  const content = tree => one(byClass(tree, 'kden-board-body'), n => n.props.SessionProvider === f.props.SessionProvider)
  const child = content(pane.render()), board = f.component(child.type, child.props), provider = board.render()
  assert.equal(one(provider, n => n.type === f.props.SessionProvider), provider); assert.equal(provider.props.session.id, 's')
  assert.ok(one(provider, n => n.props.name === 'koishi.den.session')); const portal = one(provider, n => n.type === 'portal')
  assert.equal(portal.props.target, header); assert.equal(one(portal, n => n.props.name === 'koishi.den.session.header.animations').props.boardWidth, 500)
  const sky = one(byClass(provider, 'kden-conversation-layer'), n => typeof n.type === 'function')
  assert.equal(sky.props.sessionId, 's'); assert.equal(sky.props.active, true)
  const paint = one(provider, n => typeof n.type === 'function' && n.props.overlayMeasure), overlay = f.component(paint.type, paint.props)
  const stage = overlay.render(); assert.equal(stage.props.inert, true); assert.equal(stage.props.style.width, 400)
  assert.equal(one(stage, n => n.props.name === 'koishi.den.session.overlay').props.boardWidth, 400)
  assert.equal(nodes(one(pane.tree, n => n.type === 'header'), n => n.props.className === stage.props.className).length, 0)
  const toolsExpanded = createDenSignal(true), expansionRequests = []
  const toolsHosting = { register: () => () => {}, expanded: () => toolsExpanded, setExpanded: (...args) => expansionRequests.push(args) }
  f.injectTools(toolsHosting)
  assert.equal(f.pane().props.toolsHosting, toolsHosting)
  const hostedPane = pane.render({ ...props, toolsHosting })
  const hosted = board.render(content(hostedPane).props)
  const native = one(hosted, n => n.props.name === 'sidebar.right.surface')
  assert.equal(native.props.placement, 'embedded')
  assert.equal(native.props.active, true)
  assert.equal(native.props.width, 498)
  assert.equal(byClass(hosted, 'kden-conversation-layer').props.inert, true)
  assert.equal(one(hosted, n => n.type === sky.type).props.active, false)
  assert.equal(hostedPane.props['data-den-tools-owner'], undefined)
  const viewTabs = one(hostedPane, n => n.props.variant === 'view')
  viewTabs.props.onSelect('chat')
  assert.deepEqual(expansionRequests, [['s', false]])
  const offDesk = board.render(content(pane.render({ ...props, toolsHosting, onDesk: false, active: false })).props)
  assert.equal(one(offDesk, n => n.props.name === 'sidebar.right.surface').props.active, false)
  assert.equal(toolsExpanded.getSnapshot(), true)
  assert.equal(nodes(hosted, n => n.type === paint.type).length, 0)
  for (const guard of [{ active: false }, { visible: false }, { onDesk: false }]) {
    const next = pane.render({ ...props, toolsHosting, ...guard }); const gated = board.render(content(next).props)
    assert.equal(nodes(gated, n => n.type === paint.type).length, 0)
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

test('RC.1 Cordis activates the Client with sibling-owned Services', sdkOptions, async () => {
  const { Context } = sdk('cordis')
  let entry
  const window = { location: { origin: 'https://example.test' }, localStorage: { getItem: () => null, setItem() {} }, __ModuleLoader__: { load: v => { entry = v } } }
  runInNewContext(artifact, { window, TextEncoder, URL, AbortController, crypto, console, queueMicrotask })
  const signal = value => ({ getSnapshot: () => value, subscribe: () => () => {} })
  const entries = []
  const client = entry.factory(() => ({ Component: class {}, memo: fn => fn, createContext: () => ({}) }))
  const fixture = new Context()
  const remote = { get terminal() { throw Error('cannot get property "remote.terminal" without inject') },
    $stream() { assert.fail('An empty Desk cannot open a terminal stream') } }
  const colors = []
  const services = {
    theme: { overrideTokens(source, tokens) {
      colors.push([source, Object.keys(tokens).length])
      return () => colors.push('released')
    } },
    remote, 'remote.terminal': {}, layout: { panelInfo: signal({ activePanelId: null }) }, uiWorkspace: {},
    sessions: { list: signal({ phase: 'ready', ids: [], byId: {} }) }, workspaces: { list: signal({ phase: 'ready', items: [], archivedSessionIds: [] }) },
    locale: { getLocale: () => ({ active: 'zh' }), bind: () => key => key, register: () => () => {}, subscribe: () => () => {} },
    shortcuts: { register: () => () => {} },
    slots: { inject: (_key, fn) => fn(), register: opt => { entries.push(opt); return () => {} } },
  }
  const providers = []
  const ownership = [], cleanupOrder = []
  services.layout.retainConversation = () => () => cleanupOrder.push('layout')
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
    assert.deepEqual(colors, [[manifest.name, 40]])
    assert.ok(entries.some(entry => entry.name === 'main' && entry.key === 'conversation'))
    assert.ok(entries.some(entry => entry.id === 'koishi-den-terminal-style'), 'remote available via the checked optional lookup')
    const hostingProvider = fixture.plugin({ name: 'provider:sidebarRightHosting', apply(ctx) {
      ctx.provide('sidebarRightHosting', { register(source) {
        ownership.push(source.getSnapshot())
        return () => cleanupOrder.push('tools')
      } })
    } })
    providers.push(hostingProvider)
    await hostingProvider.await()
    await tick()
    assert.deepEqual(ownership.map(({ active, ownsMain, sessions }) => [active, ownsMain, sessions.length]), [[undefined, true, 0]])
  } finally {
    await fiber?.dispose()
    for (const provider of providers.reverse()) await provider.dispose()
  }
  assert.deepEqual(colors, [[manifest.name, 40], 'released'])
  assert.deepEqual(cleanupOrder, ['tools', 'layout'])
})

test('manifest pins DSH and ships the module sources and all bundled notices', () => {
  assert.equal(manifest.version, '0.39.2-public.1')
  assert.ok(artifact.includes(read('src/appearance/HYG-NOTICE.txt')))
  assert.equal(manifest.engines.dsh, '0.3.0-rc.1')
  assert.ok(manifest.files.includes('modules/tabs/src'))
  assert.ok(manifest.files.includes('modules/tabs/LICENSE'))
  assert.match(read('LICENSE'), /LicenseRef-MITNC-1\.0/)
  assert.doesNotMatch(read('cordis.patch.yml'), /completionProvider|completionModel/)
  assert.doesNotMatch(artifact, /local-latex-profile|\/Users\/|\.desk-latex-profile/)
  assert.ok(manifest.files.includes('src'))
  assert.ok(manifest.dsh.client.inject.includes('@deepseek-ai/dsh-client-shortcuts'))
  assert.ok(manifest.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-theme'))
  assert.ok(manifest.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-chat'))
  for (const path of ['LICENSE', 'src/appearance/LICENSE', 'modules/tabs/LICENSE', 'modules/tabs/src/vendor/pinyin-pro-3.29.5/LICENSE',
    'src/vendor/terminal/XTERM-LICENSE', 'src/vendor/terminal/ADDON-FIT-LICENSE',
    'src/vendor/note/LICENSES.txt', 'src/vendor/note/KATEX-FONT-LICENSE.txt', 'src/vendor/note/LATEX-SUITE-LICENSE.md']) {
    assert.ok(artifact.includes(read(path)), path)
  }
  assert.doesNotMatch(artifact, /model_quantized\.onnx|KoishiDeskMemory|koishi-desk-memory|settingsMemory/)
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
    useAccess: () => true, useRemoteAccess: () => true, useConversation: fn => fn({}), useProjection: name => name === 'agentPresetSelectable' ? true : 'standard',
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
