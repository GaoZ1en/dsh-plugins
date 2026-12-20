import test from 'node:test'
import assert from 'node:assert/strict'
import { applyDen } from '../src/den-apply.mjs'
import { closeDenResources, denClientLifetime } from '../src/den-client-lifetime.mjs'
import { createDenSignal } from '../src/den-controller.mjs'
import { DEN_PDF_ASSET_BASE } from '../src/den-pdf-model.mjs'
import { createDeskFilePicker, createDeskPdfLoader } from '../src/runtime/documents.mjs'
import { createDeskHost, connectDeskTools } from '../src/runtime/host.mjs'
import { createDeskComposerFocus, retainDeskSessions } from '../src/runtime/sessions.mjs'
import { activateDeskPage } from '../src/runtime/surfaces.mjs'

function resources() {
  const releases = []
  return { onStop: fn => releases.push(fn), stop: () => closeDenResources(releases.splice(0).reverse()) }
}

test('browser host keeps renderer and transport origins private, uses dotted Services and only previews files', async () => {
  const remote = { get terminal() { assert.fail('private namespace') }, $stream(options) { assert.equal(this, remote); return options } }
  const services = new Map([['remote', remote], ['remote.terminal', { id: 'terminal' }]])
  const win = { location: new URL('https://desk.test/'), __DSH_TRANSPORT__: { streamBaseUrl: 'https://transport.test/stream' },
    get localStorage() { throw Error('blocked') } }
  const host = createDeskHost({ sessions: {}, workspaces: {}, get(key) { assert.notEqual(key, 'sidebarRight'); return services.get(key) } }, win)
  assert.equal(host.storage, undefined)
  assert.deepEqual(host.forbiddenOrigins, ['https://desk.test', 'https://transport.test'])
  assert.equal(host.terminalRemote.terminal.id, 'terminal')
  assert.equal(host.terminalRemote.$stream('request'), 'request')
  assert.equal(host.nativeDocument, null)
  const input = Object.assign(new EventTarget(), { files: [{ name: 'Notes.md' }], click() { this.dispatchEvent(new Event('change')) } })
  assert.equal(await host.chooseLocalFile(input, { editOriginal: true }), null)
  assert.deepEqual(await host.chooseLocalFile(input), { file: input.files[0], name: 'Notes.md' })
})

test('retained layout outlives the Tools provider; late registrations cannot reclaim the shell after teardown', async () => {
  const owner = resources(), events = []
  let install
  const ctx = {
    layout: { retainConversation() { events.push('retain'); return () => events.push('release') } },
    inject(keys, attach) { assert.deepEqual(keys, ['sidebarRightHosting']); install = attach },
  }
  const { toolsHosting, resolveNativeClose } = connectDeskTools(ctx, createDenSignal({ desks: [] }), owner.onStop)
  assert.deepEqual(events, ['retain'])
  assert.equal(toolsHosting.getSnapshot(), null)
  assert.equal(resolveNativeClose({}), undefined)
  function mount(name, resolveCloseShortcut) {
    let cleanup
    const provider = { resolveCloseShortcut, register(source) {
      assert.deepEqual(source.getSnapshot(), { active: undefined, sessions: [], ownsMain: true })
      events.push(name); return () => events.push(`off ${name}`)
    } }
    install({ sidebarRightHosting: provider, effect(start) { cleanup = start() } })
    return cleanup
  }
  const old = mount('first')
  assert.equal(resolveNativeClose({}), undefined)
  old()
  const current = mount('second', context => context)
  old()
  assert.equal(resolveNativeClose('page'), 'page')
  await owner.stop()
  current()
  assert.equal(mount('late'), undefined)
  assert.equal(toolsHosting.getSnapshot(), null)
  assert.deepEqual(events, ['retain', 'first', 'off first', 'second', 'off second', 'release'])
})

test('0.3 boards keep the Conversation facet but never claim mainView, even across a retry', async () => {
  const owner = resources(), calls = []
  const sessions = { retain(id, options) {
    calls.push([id, options])
    return { ready: Promise.resolve(), release() { calls.push(['release', id]) } }
  } }
  const host = createDeskHost({ sessions, workspaces: {}, get() {} }, { location: new URL('https://desk.test') })
  const retain = retainDeskSessions(createDenSignal({ desks: [] }), host.retain, owner.onStop)
  assert.equal(retain('b'), retain('b'))
  retain('b', true)
  await owner.stop()
  const keep = ['b', { source: 'koishiDenBoard', facets: { conversation: true } }]
  assert.deepEqual(calls, [keep, ['release', 'b'], keep, ['release', 'b']])
})

test('composer focus joins navigation and visible mount once, and retires stale or interrupted work', async t => {
  const owner = resources(), frames = new Map(), focused = []
  let next = 0, modal = false, editable = true
  const activeElement = { closest: () => modal }
  const win = Object.assign(new EventTarget(), {
    location: new URL('https://desk.test'), document: { hasFocus: () => true, activeElement },
    requestAnimationFrame(fn) { frames.set(++next, fn); return next }, cancelAnimationFrame(id) { frames.delete(id) },
  })
  const tick = () => { for (const [id, fn] of [...frames]) if (frames.delete(id)) fn() }
  const layout = { panelInfo: createDenSignal({ activePanelId: null }) }
  const sessions = { binding: id => ({ ctx: { id } }) }
  const input = { for: ctx => ({ canInsertReferences: () => editable, focus: () => focused.push(ctx.id) }) }
  const host = createDeskHost({ sessions, layout, workspaces: {}, get: key => key === 'conversation' ? { input } : undefined }, win)
  const state = id => ({ activeDeskId: 'desk', desks: [{ id: 'desk', activeBoardId: id, boards: [{ id, kind: 'session', sessionId: id + '1' }] }] })
  const store = createDenSignal(state('a'))
  const focus = createDeskComposerFocus(host, store, owner.onStop)
  t.after(owner.stop)
  focus.request('a', 'a1')
  tick(); assert.deepEqual(focused, [])
  const detach = focus.attach('a', 'a1')
  await Promise.resolve(); assert.deepEqual(focused, ['a1'])
  modal = true
  focus.request('a', 'a1')
  const stale = [...frames.values()][0]
  store.set(state('b'))
  focus.request('b', 'b1')
  focus.attach('b', 'b1', { current: { contains: el => el === activeElement } })
  detach(); stale(); modal = false; tick()
  assert.deepEqual(focused, ['a1', 'b1'])
  const again = () => focus.request('b', 'b1')
  activeElement.isContentEditable = true
  again(); await Promise.resolve()
  assert.deepEqual(focused, ['a1', 'b1'], 'do not re-focus an already active native draft')
  activeElement.isContentEditable = false
  for (const event of ['pointerdown', 'keydown', 'wheel', 'blur']) {
    again(); win.dispatchEvent(new Event(event)); tick()
    assert.equal(focus.pending(), false)
  }
  modal = true; again(); tick(); modal = false
  again(); editable = false; await Promise.resolve(); editable = true
  again(); layout.panelInfo.set({ activePanelId: 'plugins' }); layout.panelInfo.set({ activePanelId: null }); await Promise.resolve()
  assert.deepEqual(focused, ['a1', 'b1'])
  again(); await Promise.resolve(); assert.deepEqual(focused, ['a1', 'b1', 'b1'])
  again(); await owner.stop(); tick(); assert.equal(focused.length, 3)
})

test('Session retention follows board membership and retries, and still releases siblings after a failure', async () => {
  const owner = resources(), released = []
  const board = sessionId => ({ sessionId, kind: 'session' })
  const store = createDenSignal({ desks: [{ boards: [board('a'), board('b')] }] })
  const retain = retainDeskSessions(store, id => ({ ready: Promise.resolve(), release() {
    released.push(id); if (id === 'broken') throw Error('unavailable')
  } }), owner.onStop)
  const first = retain('a')
  retain('b')
  store.set({ desks: [{ boards: [] }, { boards: [board('a')] }] })
  assert.equal(retain('a'), first)
  assert.notEqual(retain('a', true), first)
  assert.deepEqual(released, ['b', 'a'])
  retain('broken'); retain('last')
  await assert.rejects(owner.stop(), AggregateError)
  assert.deepEqual(released, ['b', 'a', 'a', 'broken', 'last'])
  assert.equal(retain('late'), null)
})

test('web activation finds a carrier across Desks and preserves pinned versus ordinary pages', () => {
  const events = []
  const store = createDenSignal({ activeDeskId: 'here', desks: [
    { id: 'here', boards: [] },
    { id: 'there', boards: [{ id: 'other', kind: 'web', sheets: [{ id: 'page', carrierId: 'web:old' }] }] },
  ] })
  store.insertBoard = (id, value) => { events.push([id, value.sheets[0]]); return 'created' }
  const web = createDenSignal({ tabs: [{ id: 'web:pin', pinned: true }, { id: 'web:tab', startUrl: 'https://example.test/' }] })
  const layout = { selectPanel: id => events.push(['panel', id]) }
  const actions = { inMain: () => false, focus: (...args) => events.push(['focus', ...args]), selectSheet: (...args) => events.push(['sheet', ...args]) }
  for (const id of ['web:old', 'web:pin', 'web:tab', 'gone']) activateDeskPage(id, { store, web, layout, actions })
  assert.deepEqual(events, [
    ['panel', null], ['focus', 'other', { requestPin: false }], ['sheet', 'other', 'page'],
    ['here', { pinId: 'web:pin' }], ['panel', null], ['focus', 'created'],
    ['here', { carrierId: 'web:tab', url: 'https://example.test/' }], ['panel', null], ['focus', 'created'],
  ])
})

test('PDF loader shares one attempt per generation and retries against the same packaged assets', async () => {
  const urls = [], pdf = { GlobalWorkerOptions: {} }
  const load = createDeskPdfLoader({ location: new URL('dsh-app://app/page') }, async url => {
    urls.push(url)
    if (urls.length === 1) throw Error('unavailable')
    return pdf
  })
  assert.equal(urls.length, 0)
  const first = load()
  assert.equal(first, load())
  await assert.rejects(first, /unavailable/)
  assert.equal(await load(), pdf)
  assert.equal(await load(), pdf)
  const root = `dsh-app://app${DEN_PDF_ASSET_BASE}`
  assert.deepEqual(urls, [root + 'pdf.min.mjs', root + 'pdf.min.mjs'])
  assert.equal(pdf.GlobalWorkerOptions.workerSrc, root + 'pdf.worker.min.mjs')
})

test('a picker cannot commit into a changed modal, a different Desk, or a cancelled request', async () => {
  const detail = {}, controller = new AbortController()
  const state = id => ({ activeDeskId: id, desks: [{ id, boards: [] }] })
  const store = createDenSignal(state('initial')), modal = createDenSignal(detail)
  let released = 0, opened = 0
  const grant = { release: () => { released++ } }
  const pick = createDeskFilePicker(async () => grant, store, { modal,
    openPickedFile(row, board) { opened++; assert.equal(row, grant); return board } })
  const request = { detail, signal: controller.signal, deskId: 'initial', fileBoardId: 'target' }
  assert.equal(await pick(null, request), 'target')
  const first = pick(null, request); modal.set({}); assert.equal(await first, null)
  modal.set(detail)
  const second = pick(null, request); store.set(state('other')); assert.equal(await second, null)
  store.set(state('initial'))
  const third = pick(null, request); controller.abort(); assert.equal(await third, null)
  assert.deepEqual([opened, released], [1, 3])
})

test('ESM startup failure releases registrations and drains the draft guard before immediate reactivation', async () => {
  const win = { location: new URL('https://desk.test/'), localStorage: { getItem: () => null, setItem() {} } }
  const life = denClientLifetime(win), shortcuts = new Set(), effects = []
  const assets = { React: { memo: fn => fn, Component: class {}, createContext: () => ({}) } }
  let fail = true, retained = 0, palettes = 0
  const ctx = {
    get: () => undefined, provide() {}, effect: run => effects.push(run()),
    theme: { overrideTokens() { palettes++; return () => palettes-- } },
    layout: { panelInfo: createDenSignal({ activePanelId: null }), retainConversation() { retained++; return () => retained-- } },
    slots: { inject: (_, run) => run(), register({ name }) { if (fail && name === 'main') throw Error('main unavailable'); return () => {} } },
    sessions: { list: createDenSignal({ phase: 'ready', ids: [], byId: {} }) }, uiWorkspace: {},
    workspaces: { list: createDenSignal({ phase: 'ready', items: [], archivedSessionIds: [] }) },
    locale: { bind: () => key => key, register: () => () => {}, subscribe: () => () => {} },
    shortcuts: { register({ id }) { assert(!shortcuts.has(id)); shortcuts.add(id); return () => shortcuts.delete(id) } },
  }
  assert.throws(() => applyDen(ctx, assets, win), /main unavailable/)
  assert.ok(life.stopping)
  assert.equal(retained, 0)
  assert.equal(shortcuts.size, 0)
  assert.equal(palettes, 0)
  fail = false
  const ready = applyDen(ctx, assets, win)
  assert.equal(retained, 0)
  await ready
  assert.equal(retained, 1)
  assert.equal(palettes, 1)
  assert.ok(shortcuts.has('koishi.den.desk.new'))
  assert.equal(typeof life.hasLiveDraft, 'function')
  await closeDenResources(effects.reverse())
  assert.equal(palettes, 0)
  assert.equal(life.hasLiveDraft, null)
  assert.equal(life.stopping, null)
  assert.equal(retained, 0)
  assert.equal(shortcuts.size, 0)
})
