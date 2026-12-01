import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeWebUrl, createWebWorkspace, WEB_STORAGE_KEY } from '../src/core.mjs'

function storage(initial = null) {
  const data = new Map(initial === null ? [] : [[WEB_STORAGE_KEY, initial]])
  return { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value), data }
}
function fixture(settings = {}) {
  const persistent = settings.storage ?? storage()
  const calls = []
  const carriers = []
  let visible = true
  let counter = 0
  const api = createWebWorkspace({
    storage: persistent, randomId: () => String(++counter),
    forbiddenOrigins: ['http://127.0.0.1:61920'],
    message: value => value,
    onActivate: id => calls.push(['activate', id]),
    isVisible: () => visible,
    onEmpty: () => calls.push(['empty']),
    createCarrier: (_host, handlers) => {
      const instance = {
        handlers, ready: settings.ready ?? Promise.resolve(),
        navigate: async url => { calls.push(['navigate', url]); handlers.onState({ url, title: 'Document title', loading: false }) },
        reload: async () => calls.push(['reload']),
        back: async () => calls.push(['back']), forward: async () => calls.push(['forward']),
        dispose: async () => { instance.disposals++; calls.push(['dispose']) }, disposals: 0,
      }
      carriers.push(instance)
      return instance
    },
  })
  return { api, persistent, calls, carriers, setVisible: value => { visible = value } }
}
const settle = async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve() }
const savedPin = { id: 'web:fixture', title: 'Fixture', startUrl: 'https://example.test/' }
const pinnedStorage = () => storage(JSON.stringify({ version: 1, initialized: true, pinnedPages: [savedPin] }))
const pins = f => JSON.parse(f.persistent.getItem(WEB_STORAGE_KEY)).pinnedPages

test('load failures expose only the localizable status and clear on the next navigation', async () => {
  const f = fixture()
  const id = await f.api.open('https://example.test/article.pdf')
  f.api.attach(id, {})
  await settle()
  const emit = f.carriers[0].handlers.onState
  emit({ error: 'loadFailed', nativeDiagnostic: 'NATIVE: -20', loading: false })
  assert.equal(f.api.getSnapshot().tabs.find(x => x.id === id).error, 'loadFailed')
  emit({ error: null, loading: true })
  assert.equal(f.api.getSnapshot().tabs.find(x => x.id === id).error, null)
  await f.api.dispose()
})

test('only validated HTTP(S) user addresses enter the model', () => {
  assert.equal(normalizeWebUrl('example.com/p'), 'https://example.com/p')
  assert.equal(normalizeWebUrl('localhost:3000'), 'https://localhost:3000/')
  assert.equal(normalizeWebUrl('http://example.com'), 'http://example.com/')
  for (const invalid of ['', 'javascript:alert(1)', 'file:///etc/passwd', 'data:text/plain,x', 'dsh-app://app', 'https://user:pass@example.com', 'not a host']) {
    assert.throws(() => normalizeWebUrl(invalid), /invalidUrl/)
  }
  assert.throws(() => normalizeWebUrl('http://127.0.0.1:61920/path', ['http://127.0.0.1:61920']), /protectedUrl/)
})

test('fresh storage has no preset pins; existing saved pins remain removable', async () => {
  const empty = fixture()
  assert.deepEqual(empty.api.getSnapshot().tabs, [])
  assert.deepEqual(pins(empty), [])
  await empty.api.dispose()
  const f = fixture({ storage: pinnedStorage() })
  assert.equal(f.api.getSnapshot().activeTabId, null)
  assert.deepEqual(pins(f), [savedPin])
  assert.equal(f.carriers.length, 0)
  const first = f.api.getSnapshot().tabs[0].id
  f.api.unpin(first)
  assert.deepEqual(pins(f), [])
  await f.api.dispose()
  const next = fixture({ storage: f.persistent })
  assert.equal(next.api.getSnapshot().tabs.length, 0)
  assert.deepEqual(pins(next), [])
})

test('ordinary tabs are not restored or silently saved', async () => {
  const f = fixture()
  await f.api.open('https://example.com/page?temporary=1')
  const saved = f.persistent.getItem(WEB_STORAGE_KEY)
  assert.ok(!saved.includes('example.com'))
  const restored = fixture({ storage: f.persistent })
  assert.equal(restored.api.getSnapshot().tabs.length, 0)
  assert.equal(restored.carriers.length, 0)
  await Promise.all([f.api.dispose(), restored.api.dispose()])
})

test('pinned edits change only explicit name/start URL, not the live page', async () => {
  const f = fixture()
  const id = await f.api.open('example.com/one')
  f.api.attach(id, {})
  await settle()
  f.api.pin(id)
  f.api.updatePinned(id, { title: 'Research', startUrl: 'example.com/two' })
  const page = f.api.getSnapshot().tabs.find(tab => tab.id === id)
  assert.equal(page.title, 'Research')
  assert.equal(page.startUrl, 'https://example.com/two')
  assert.equal(page.url, 'https://example.com/one')
  assert.ok(!f.calls.some(call => call[0] === 'navigate'))
  f.carriers[0].handlers.onState({ title: 'Redirected', url: 'https://example.com/callback?token=unsaved' })
  assert.equal(f.api.getSnapshot().tabs.find(tab => tab.id === id).title, 'Research')
  assert.ok(!f.persistent.getItem(WEB_STORAGE_KEY).includes('unsaved'))
  await f.api.dispose()
})

test('snapshot is immutable and stable between updates', async () => {
  const f = fixture()
  const state = f.api.getSnapshot()
  assert.equal(state, f.api.getSnapshot())
  assert.ok(Object.isFrozen(state.tabs))
  assert.throws(() => state.tabs.push({}))
  const id = await f.api.open('example.com')
  assert.notEqual(state, f.api.getSnapshot())
  assert.ok(id.startsWith('web:'))
  await f.api.dispose()
})

test('same mounted native instance survives repeated activations', async () => {
  const f = fixture()
  const id = await f.api.open('example.com')
  const detach = f.api.attach(id, {})
  await settle()
  f.api.activate(id)
  f.api.activate(id)
  await settle()
  assert.equal(f.carriers.length, 1)
  assert.equal(f.carriers[0].disposals, 0)
  assert.equal(f.calls.filter(call => call[0] === 'navigate').length, 0)
  detach()
  await settle()
  assert.equal(f.carriers[0].disposals, 1)
  await f.api.dispose()
  assert.equal(f.carriers[0].disposals, 1)
})

test('close selects right then left; background closes do not navigate', async () => {
  const f = fixture()
  const a = await f.api.open('a.example')
  const b = await f.api.open('b.example')
  const c = await f.api.open('c.example')
  f.api.activate(b)
  await f.api.close(b)
  assert.equal(f.api.getSnapshot().activeTabId, c)
  await f.api.close(c)
  assert.equal(f.api.getSnapshot().activeTabId, a)
  f.setVisible(false)
  const previousCalls = f.calls.length
  await f.api.close(a)
  assert.equal(f.calls.length, previousCalls)
  await f.api.dispose()
})

test('the last unpinned page returns to the owner navigation fallback', async () => {
  const empty = storage(JSON.stringify({ version: 1, initialized: true, pinnedPages: [] }))
  const f = fixture({ storage: empty })
  const id = await f.api.open('example.com')
  await f.api.close(id)
  assert.deepEqual(f.calls.at(-1), ['empty'])
  assert.equal(f.api.getSnapshot().activeTabId, null)
})

test('pinned pages reject accidental close and support explicit reorder', async () => {
  const f = fixture({ storage: pinnedStorage() })
  const first = f.api.getSnapshot().tabs[0].id
  const second = await f.api.open('example.com')
  f.api.pin(second)
  await assert.rejects(f.api.close(first), /pinnedPage/)
  f.api.reorderPinned([second, first])
  assert.deepEqual(pins(f).map(pin => pin.id), [second, first])
  assert.throws(() => f.api.reorderPinned([first, first]), /invalidOrder/)
  f.api.unpin(second)
  assert.equal(f.api.getSnapshot().tabs.find(tab => tab.id === second).requested, true)
  await f.api.dispose()
})

test('save failure reports an error without applying an unsaved pin edit', async () => {
  const saved = pinnedStorage()
  const f = fixture({ storage: saved })
  const id = f.api.getSnapshot().tabs[0].id
  const write = saved.setItem
  saved.setItem = () => { throw Error('quota') }
  assert.throws(() => f.api.updatePinned(id, { title: 'Unsaved', startUrl: 'example.com' }), /storageFailed/)
  assert.equal(f.api.getSnapshot().tabs[0].title, savedPin.title)
  assert.equal(f.api.getSnapshot().storageError, 'storageFailed')
  saved.setItem = write
  f.api.updatePinned(id, { title: 'Recovered', startUrl: 'example.com' })
  assert.equal(pins(f)[0].title, 'Recovered'); assert.equal(f.api.getSnapshot().storageError, null)
  await f.api.dispose()
})

test('corrupt config is surfaced and is not silently overwritten', async () => {
  const saved = storage('{broken')
  const f = fixture({ storage: saved })
  assert.equal(f.api.getSnapshot().storageError, 'configInvalid')
  const id = await f.api.open('new.test')
  assert.throws(() => f.api.pin(id), /configInvalid/)
  assert.throws(() => f.api.reorderPinned([]), /configInvalid/)
  assert.equal(saved.getItem(WEB_STORAGE_KEY), '{broken')
  saved.setItem(WEB_STORAGE_KEY, pinnedStorage().getItem(WEB_STORAGE_KEY))
  f.api.pin(id)
  assert.deepEqual(pins(f).map(p => p.id), [savedPin.id, id]); assert.equal(f.api.getSnapshot().pinCatalogReady, true)
  await f.api.dispose()
})

for (const operation of ['pin', 'unpin', 'update']) test(`first ${operation} after a failed catalog read preserves the live carrier`, async () => {
  const saved = pinnedStorage(), read = saved.getItem
  let denied = true
  saved.getItem = key => { if (key === WEB_STORAGE_KEY && denied) throw Error('unavailable'); return read(key) }
  const f = fixture({ storage: saved })
  const id = f.api.restoreSheet(savedPin.id, 'example.test/from-layout')
  f.api.activate(id); f.api.attach(id, {}); await settle()
  const guest = f.carriers[0], position = 'https://example.test/current'
  guest.handlers.onState({ url: position, title: 'Live title', loading: false }); guest.handlers.onCommitted(position)
  const next = await f.api.open('new.test')
  assert.equal(f.api.getSnapshot().pinCatalogReady, false); assert.equal(f.api.getSnapshot().storageError, 'storageFailed')
  denied = false
  if (operation === 'pin') f.api.pin(next)
  if (operation === 'unpin') f.api.unpin(id)
  if (operation === 'update') f.api.updatePinned(id, { title: 'Revised', startUrl: 'example.test/new-home' })
  const { tabs, pinCatalogReady, storageError } = f.api.getSnapshot(), tab = tabs.find(t => t.id === id)
  assert.equal(pinCatalogReady, true); assert.equal(storageError, null)
  assert.deepEqual(tabs.map(t => t.id), [id, next]); assert.equal(tab.url, position); assert.equal(tab.requested, true)
  assert.equal(f.carriers.length, 1); assert.equal(guest.disposals, 0)
  const expected = operation === 'unpin' ? [] : operation === 'update' ? [{ ...savedPin, title: 'Revised', startUrl: 'https://example.test/new-home' }]
    : [savedPin, { id: next, title: 'new.test', startUrl: 'https://new.test/' }]
  assert.deepEqual(pins(f), expected)
  guest.handlers.onState({ url: position + '/still-live' }); assert.equal(f.api.getSnapshot().tabs[0].url, position + '/still-live')
  await f.api.dispose()
})

test('close during asynchronous creation cleans up the exact carrier once', async () => {
  let resolve
  const ready = new Promise(done => { resolve = done })
  const f = fixture({ ready })
  const id = await f.api.open('example.com')
  f.api.attach(id, {})
  await settle()
  const closing = f.api.close(id)
  resolve()
  await closing
  assert.equal(f.carriers.length, 1)
  // Carrier dispose implementations are idempotent; the model must not call twice.
  assert.equal(f.carriers[0].disposals, 1)
  assert.equal(f.api.getSnapshot().tabs.some(tab => tab.id === id), false)
  await f.api.dispose()
})

test('a reattached guest owns its state, resume and new-page callbacks before the old one settles', async () => {
  let resolve
  const ready = new Promise(done => { resolve = done })
  const f = fixture({ ready })
  const id = await f.api.open('example.com')
  const detach = f.api.attach(id, {})
  await settle()
  detach()
  const host = {}
  const oldHostLease = f.api.attach(id, host)
  const live = f.api.attach(id, host)
  oldHostLease() // Same host does not make the older attachment current.
  await settle()
  assert.equal(f.carriers.length, 2)
  const old = f.carriers[0].handlers, replacement = f.carriers[1].handlers
  old.onState({ error: 'rendererStopped', title: 'stale' })
  old.onCommitted('https://example.com/stale')
  old.onOpen('https://example.com/foreign')
  replacement.onState({ title: 'current', url: 'https://example.com/live', error: null })
  replacement.onCommitted('https://example.com/live?q=%2f#top')
  resolve()
  await settle()
  assert.equal(f.api.getSnapshot().tabs.find(tab => tab.id === id).title, 'current')
  assert.deepEqual(f.api.getSnapshot().tabs.map(tab => tab.id), [id], 'no stale popup or preset page')
  assert.match([...f.persistent.data.values()].join(' '), /live\?q=%2f#top/)
  assert.doesNotMatch([...f.persistent.data.values()].join(' '), /stale|foreign/)
  assert.equal(f.carriers[0].disposals, 1)
  live()
  await f.api.dispose()
  assert.equal(f.carriers[1].disposals, 1)
})

test('stopped native renderer can be replaced by Retry', async () => {
  const f = fixture()
  const id = await f.api.open('example.com')
  f.api.attach(id, {})
  await settle()
  f.carriers[0].handlers.onState({ error: 'rendererStopped', loading: false })
  await f.api.reload(id)
  assert.equal(f.carriers[0].disposals, 1)
  assert.equal(f.carriers.length, 2)
  await f.api.dispose()
})
