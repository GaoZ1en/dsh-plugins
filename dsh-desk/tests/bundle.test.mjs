import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { denOverlaySpan } from '../src/den-ui.mjs'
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
  assert.match(patch, /^      config: \{\}$/mu)
  assert.doesNotMatch(artifact, /(?:local-latex-profile|(?:[A-Z]:[\\/]|\/Users\/|\/home\/)[^\s/]+[\\/]Documents)/u)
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
  assert.ok(artifact.includes("name: 'main', key: 'conversation', priority: -20"))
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
  assert.equal(JSON.stringify(workspace?.children?.['koishi.den.session.header.animations']), '{"kind":"list","scope":"session"}')
  assert.equal(JSON.stringify(workspace?.children?.['koishi.den.session.overlay']), '{"kind":"list","scope":"session"}')
  assert.equal(JSON.stringify(workspace?.children?.['koishi.den.session']), '{"kind":"single","scope":"session"}')
  assert.ok(entries.some(entry => entry.name === 'koishi.den.session'))
  assert.ok(entries.some(entry => entry.name === 'conversation.input.right' && entry.id === 'koishi-den-prompts'), 'Desk registers its template control without replacing the composer')
  for (const slot of ['koishi.den.session.header.animations', 'koishi.den.session.overlay']) {
    assert.ok(!entries.some(entry => entry.name === slot), `Desk supplies no default occupant for ${slot}`)
  }
})

test('the optional animation seat is in the Desk board header and shares the body SessionProvider', () => {
  const ui = read('src/den-ui.mjs')
  const session = ui.slice(ui.indexOf('const SessionBoard ='), ui.indexOf('function Dialog('))
  const pane = ui.slice(ui.indexOf('const Pane ='), ui.indexOf('function Workspace('))
  const header = pane.slice(pane.indexOf("h('header',"), pane.indexOf('h(Tabs,'))
  assert.equal((session.match(/h\(SessionProvider,/gu) ?? []).length, 1)
  assert.equal((session.match(/retainSession\(/gu) ?? []).length, 1)
  assert.match(session, /if \(!reference\) return unavailable\(\)[\s\S]*?h\(SessionProvider, \{ session: reference, empty: unavailable \},\s+renderSlot\('koishi\.den\.session',[\s\S]*?headerTarget \? createPortal\(renderSlot\('koishi\.den\.session\.header\.animations', \{ boardWidth \}\), headerTarget\) : null\)/u)
  assert.match(header, /board\.kind === 'session' \? h\('div', \{ className: 'kden-head-animations', ref: setHeaderTarget \}\)/u)
  assert.match(pane, /headerTarget: onDesk && \(visible \|\| active\) \? headerTarget : null, boardWidth/u)
  assert.match(pane, /const boardWidth = delta \?\? width/u)
  assert.match(pane, /'--kden-board-w': `\$\{boardWidth\}px`/u)
  assert.match(pane, /className: 'kden-board-body', inert: bodyHidden \|\| undefined/u)
  assert.match(ui, /\.kden-head-animations:empty\{display:none\}/u)
})

test('the visible active Session board owns a click-through upper-half body overlay', () => {
  const ui = read('src/den-ui.mjs')
  const stage = ui.slice(ui.indexOf('function SessionOverlay('), ui.indexOf('const SessionBoard ='))
  const session = ui.slice(ui.indexOf('const SessionBoard ='), ui.indexOf('function Dialog('))
  const pane = ui.slice(ui.indexOf('const Pane ='), ui.indexOf('function Workspace('))
  const header = pane.slice(pane.indexOf("h('header',"), pane.indexOf('h(Tabs,'))
  assert.match(session, /h\(SessionProvider, \{ session: reference, empty: unavailable \},\s+renderSlot\('koishi\.den\.session',[^\n]*\n\s+showOverlay \? h\(SessionOverlay,/u)
  assert.match(stage, /span\?\.width > 0 \? h\('div', \{ className: 'kden-session-overlay', inert: true, style: span \},\s+renderSlot\('koishi\.den\.session\.overlay', \{ boardWidth: span\.width \}\)\) : null/u)
  assert.match(pane, /showOverlay: active && onDesk && visible && !toolsOpen/u)
  assert.match(pane, /className: 'kden-conversation-layer', inert: toolsOpen \|\| undefined \}, body/u)
  assert.doesNotMatch(header, /kden-session-overlay/u)
  assert.match(ui, /\.kden-conversation-layer\{[^}]*position:relative/u)
  const overlay = ui.match(/\.kden-session-overlay\{([^}]+)\}/u)?.[1].split(';') ?? []
  for (const rule of ['position:absolute', 'top:0', 'height:50%', 'overflow:clip', 'contain:paint', 'pointer-events:none', 'z-index:1']) {
    assert.ok(overlay.includes(rule), `missing overlay rule: ${rule}`)
  }
  assert.match(ui, /onGeometry: refreshPlacements/u)
  assert.match(ui, /const scroll = \(\) => \{\s+refreshPlacements\(\)/u)
})

test('mixed sheet routing uses one board header and parks web geometry independently of the reader', () => {
  const ui = read('src/den-ui.mjs'), web = read('src/den-web.mjs')
  assert.match(ui, /function SheetControls[\s\S]*?actions\.selectFileSheet\(board\.id, item\.id\)[\s\S]*?actions\.selectSheet\(board\.id, item\.id\)/u)
  assert.match(ui, /className: 'kden-board-web-body', hidden: !!fileSheet[\s\S]*?visible: onDesk && !fileSheet/u)
  assert.match(ui, /const fileBody = fileSheet && FileView \? h\(PaneBoundary, \{ t, key: fileSheet\.id \}/u)
  assert.match(ui, /inert: bodyHidden \|\| undefined \}, webBody, fileBody/u)
  assert.match(web, /if \(!visible \|\| !coreId \|\| !current\?\.requested\) return[\s\S]*?geometry\.registerPane[\s\S]*?return \(\) => \{ unregister\(\)/u)
})

test('blank Session controls share the native composer inset and capped width', () => {
  const ui = read('src/den-ui.mjs')
  assert.match(ui, /\.kden-blank-controls-inset\{[^}]*padding-inline:var\(--dsh-composer-side-clearance,/u)
  assert.match(ui, /\.kden-blank-controls\{[^}]*inline-size:100%;max-inline-size:var\(--dsh-composer-card-max-width,[^)]+\);margin-inline:auto/u)
  assert.match(ui, /h\('div', \{ className: 'kden-blank-controls-inset' \},\s*h\('div', \{ className: 'kden-blank-controls'/u)
})

test('Workspace and Preset share one content-sized selection menu with a separate checked mark', () => {
  const ui = read('src/den-ui.mjs')
  assert.match(ui, /\.kden-menu\.kden-choice-menu\{width:max-content;[^}]*max-width:min\(360px,calc\(100vw - 24px\)\)/u)
  assert.match(ui, /\.kden-blank-controls > \.kden-btn\{[^}]*max-width:50%/u)
  assert.doesNotMatch(ui, /\.kden-blank-controls \.kden-btn\{[^}]*max-width:50%/u)
  assert.match(ui, /\.kden-choice-menu-label\{min-width:0;overflow:hidden;text-overflow:ellipsis/u)
  assert.match(ui, /className: 'kden-choice-menu-check', 'aria-hidden': true \}, item\.checked \? icon/u)
  assert.match(ui, /item\.label, \(\) => \{ close\(true\); item\.run\(\) \}[\s\S]*?role: item\.checked === undefined \? 'menuitem' : 'menuitemradio', 'aria-checked': item\.checked/u)
  assert.doesNotMatch(ui, /renderFactorySlot\('workspace\.picker'/u)
  assert.match(ui, /const menuKind = workspaceOpen \? 'workspace' : presetOpen \? 'preset' : null/u)
  assert.match(ui, /menuKind \? h\(DeskContextMenu, \{ id: menuId, label: t\(menuKind\), request, variant: 'choice'/u)
  assert.match(ui, /'action:add-workspace'[\s\S]*?pick\('workspace', undefined, true\)/u)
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

test('numbered tab shortcut IDs route to Desks without a second Desk-select command', () => {
  assert.match(artifact, /selectTabAt: index => \{ if \(actions\.inMain\(\)\) actions\.switchDeskAt\(index \+ 1\) \}/u)
  assert.match(artifact, /selectTabAt: 'desk'/u)
  assert.match(artifact, /id: `koishi\.tab\.select\$\{index \+ 1\}`/u)
  assert.doesNotMatch(artifact, /desk\.select\$\{n\}|actions\.selectBoardAt\(/u)
})

test('the Desk context menu cannot advertise a closed popover as a shortcut-blocking menu', () => {
  const ui = read('src/den-ui.mjs')
  const menu = ui.slice(ui.indexOf('function DeskContextMenu('), ui.indexOf('function DeskTabs('))
  assert.match(ui, /desk && request \? h\(DeskContextMenu,/u)
  assert.doesNotMatch(menu, /\brole: 'menu'/u)
  assert.match(menu, /if \(!popup\.matches\(':popover-open'\)\) \{ dismiss\(\); return \}\s+popup\.setAttribute\('role', 'menu'\)/u)
  assert.match(menu, /event\.newState === 'closed'\) popup\.removeAttribute\('role'\)/u)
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
