import assert from 'node:assert/strict'
import test from 'node:test'
import { createWebCarrier, observeNativeWebCommits } from '../src/carrier.mjs'
import { createWebWorkspace, resumableWebUrl, WEB_RESUME_KEY, WEB_STORAGE_KEY } from '../src/core.mjs'

const tick = () => new Promise(resolve => setImmediate(resolve))
const pinId = 'web:pin'
const draftId = 'web:sheet:1'
const homepage = 'https://example.test/start'
const secondPage = 'https://example.test/reading/next'

function setup() {
  const db = new Map([[WEB_STORAGE_KEY, JSON.stringify({ version: 1, initialized: true,
    pinnedPages: [{ id: pinId, title: 'Pinned page', startUrl: homepage }] })]])
  const storage = { getItem: key => db.get(key) ?? null, setItem: (key, value) => db.set(key, value) }
  const events = []
  const make = () => createWebWorkspace({ storage, forbiddenOrigins: ['https://private.test'], createCarrier(_host, handlers) {
    events.push(handlers)
    return { ready: Promise.resolve(), navigate() {}, dispose() {} }
  } })
  const open = async (web, id) => { web.attach(id, {}); web.requestSheet(id); await tick(); return events.at(-1) }
  return { db, make, open }
}

test('both types of sheet restore only their last observed address, passively and without rewriting pin home', async () => {
  const { db, make, open } = setup()
  const a = make()
  a.restoreSheet(draftId, homepage)
  assert.equal(db.has(WEB_RESUME_KEY), false)
  const pin = await open(a, pinId)
  const draft = await open(a, draftId)
  const exact = secondPage + '?q=notes%20and+spaces&tag=b&tag=a#chapter%2f2'
  pin.onCommitted(exact)
  draft.onCommitted('https://example.test/another')
  pin.onState({ url: 'https://example.test/pending' })
  await a.dispose()
  const b = make()
  b.restoreSheet(draftId, homepage)
  assert.equal(b.getSnapshot().tabs.every(tab => !tab.requested), true)
  assert.equal((await open(b, pinId)).initialUrl, exact)
  assert.equal((await open(b, draftId)).initialUrl, 'https://example.test/another')
  assert.equal(b.getSnapshot().tabs.find(tab => tab.id === pinId).startUrl, homepage)
  assert.equal(JSON.parse(db.get(WEB_STORAGE_KEY)).pinnedPages[0].startUrl, homepage)
  assert.equal(JSON.parse(db.get(WEB_RESUME_KEY)).pages.find(([id]) => id === pinId)[1], exact)
  assert.doesNotMatch(db.get(WEB_RESUME_KEY), /pending/)
  await b.dispose()
})

test('changing pin homepage discards the old resume value without discarding a later eligible commit', async () => {
  const { make, open } = setup()
  const a = make()
  ;(await open(a, pinId)).onCommitted(secondPage)
  a.updatePinned(pinId, { title: 'Rename only', startUrl: homepage })
  await a.dispose()
  const b = make()
  assert.equal(b.getSnapshot().tabs[0].url, secondPage)
  const edited = 'https://example.test/new-home'
  b.updatePinned(pinId, { title: 'Now edited', startUrl: edited })
  assert.equal(b.getSnapshot().tabs[0].url, edited)
  await b.dispose()
  const c = make()
  const pin = await open(c, pinId)
  assert.equal(pin.initialUrl, edited)
  pin.onCommitted(secondPage)
  await c.dispose()
  assert.equal(make().getSnapshot().tabs[0].url, secondPage)
})

test('unpin keeps its address, closing one sheet removes only that sheet; retired callbacks cannot restore it', async () => {
  const { make, open } = setup()
  const a = make()
  a.restoreSheet(draftId, homepage)
  const pin = await open(a, pinId)
  const other = await open(a, draftId)
  pin.onCommitted(secondPage)
  other.onCommitted('https://example.test/other')
  a.unpin(pinId)
  await a.dispose()
  const b = make()
  b.restoreSheet(pinId, homepage)
  b.restoreSheet(draftId, homepage)
  const unpinned = await open(b, pinId)
  assert.equal(unpinned.initialUrl, secondPage)
  await b.close(pinId)
  unpinned.onCommitted('https://example.test/stale')
  await b.dispose()
  const c = make()
  c.restoreSheet(pinId, homepage)
  c.restoreSheet(draftId, homepage)
  assert.equal((await open(c, pinId)).initialUrl, homepage)
  assert.equal((await open(c, draftId)).initialUrl, 'https://example.test/other')
  await c.dispose()
})

test('resume preserves ordinary address octets and excludes explicitly named auth routes and credential fields', () => {
  for (const url of ['about:blank', 'example.test/page', 'https://user:pass@example.test/page',
    'https://private.test/path', 'https://auth.example.test/login', 'https://example.test/oauth/callback',
    'https://example.test/%256Cogin', 'https://example.test/home?access_token=secret',
    'https://example.test/home?code=secret&redirect_uri=next', 'https://example.test/home#id_token=secret',
    'https://example.test/download?X-Amz-Signature=private', 'https://example.test/#/sso/callback',
    'https://example.test/#%2Fpath%3Fid%3D1%26refresh_token%3Dhidden', 'https://example.test/?%2569d_token=secret']) {
    assert.equal(resumableWebUrl(url, ['https://private.test']), null, url)
  }
  for (const url of [secondPage + '?tokenizer=latex&sessionNotes=hello&opaque=%25#router-data',
    'http://example.test/docs/Use%20this%20page/?q=cat%2fdog&q=a+b#heading%2F2',
    'https://example.test/a/eyJfalkjaYZt.eyAB.aa', 'https://example.test/verylongid_abcdefghijklmnopqrstuvwxyz1234567890abcdefghijklmnopqrstuvwxyz',
    'https://example.test/docs/auth#oauth-v2', 'https://example.test/?q=dogs%26token%3Dfriend#top',
    'https://accounts.example.test/academic/pages?state=published&code=201#entity',
    'https://auth.example.test/documentation?code=PX27#state=ready']) {
    assert.equal(resumableWebUrl(url), url)
  }
})

test('unsafe committed destinations clear only that Sheet and preserve explicit home and valid neighbors', async () => {
  const { db, make, open } = setup()
  const a = make()
  const ordinary = 'https://example.test/page?literal=%2b#first'
  a.restoreSheet(draftId, homepage)
  const pin = await open(a, pinId)
  const draft = await open(a, draftId)
  pin.onCommitted(secondPage)
  draft.onCommitted(ordinary)
  pin.onState({ url: 'https://example.test/oauth/callback?code=provisional', loading: true })
  pin.onState({ error: 'loadFailed', loading: false })
  assert.deepEqual(JSON.parse(db.get(WEB_RESUME_KEY)).pages, [[pinId, secondPage], [draftId, ordinary]])
  pin.onCommitted('https://example.test/oauth/callback?code=not-for-replay')
  assert.deepEqual(JSON.parse(db.get(WEB_RESUME_KEY)).pages, [[draftId, ordinary]])
  await a.dispose()
  const b = make()
  assert.equal(b.getSnapshot().tabs[0].startUrl, homepage)
  assert.equal((await open(b, pinId)).initialUrl, homepage)
  await b.dispose()
})

test('recognized ledger cleans unsafe entries without recovering a stale duplicate; future ledger remains unchanged', async () => {
  const { db, make } = setup()
  db.set(WEB_RESUME_KEY, JSON.stringify({ version: 1, pages: [
    [pinId, secondPage], [draftId, 'https://example.test/?q=native#hash'], [pinId, 'https://private.test/oauth/callback'],
    ['invalid-id', 'https://example.test/unused'], ['web:bad', null],
  ] }))
  const a = make()
  assert.equal(a.getSnapshot().tabs[0].url, homepage)
  assert.deepEqual(JSON.parse(db.get(WEB_RESUME_KEY)).pages, [[draftId, 'https://example.test/?q=native#hash']])
  await a.dispose()
  const future = JSON.stringify({ version: 2, pages: [[pinId, secondPage]] })
  db.set(WEB_RESUME_KEY, future)
  const b = make()
  assert.equal(b.getSnapshot().tabs[0].url, homepage)
  assert.equal(db.get(WEB_RESUME_KEY), future)
  await b.dispose()
})

class Guest extends EventTarget {
  url = 'about:blank'
  getURL() { return this.url }
  emit(name, props) { this.dispatchEvent(Object.assign(new Event(name), props)) }
}

test('native observations require successful top-level load or same-document navigation of that document', () => {
  const guest = new Guest()
  const commits = []
  const stop = observeNativeWebCommits(guest, url => commits.push(url))
  guest.url = secondPage
  guest.emit('did-start-navigation', { isMainFrame: true, url: guest.url, isInPlace: false })
  guest.emit('did-stop-loading')
  guest.emit('page-title-updated')
  guest.emit('did-navigate', { httpResponseCode: 200, url: guest.url })
  assert.deepEqual(commits, [])
  guest.emit('did-finish-load')
  assert.deepEqual(commits, [secondPage])
  const spa = 'https://example.test/spa'
  guest.url = spa
  guest.emit('did-navigate-in-page', { isMainFrame: false, url: spa })
  guest.emit('did-navigate-in-page', { url: spa })
  assert.deepEqual(commits, [secondPage])
  guest.emit('did-navigate-in-page', { isMainFrame: true, url: spa })
  assert.deepEqual(commits, [secondPage, spa])
  for (const code of [0, -1, 301, 404, 500]) {
    guest.emit('did-navigate', { httpResponseCode: code, url: guest.url })
    guest.emit('did-finish-load')
  }
  guest.emit('did-navigate', { httpResponseCode: 200, url: guest.url })
  guest.emit('did-fail-load', { isMainFrame: true, errorCode: -105 })
  guest.emit('did-finish-load')
  guest.emit('did-navigate', { httpResponseCode: 200, url: guest.url })
  guest.url = 'https://other.test/race'
  guest.emit('did-finish-load')
  assert.deepEqual(commits, [secondPage, spa])
  stop()
  guest.emit('did-navigate', { httpResponseCode: 200, url: guest.url })
  guest.emit('did-finish-load')
  assert.deepEqual(commits, [secondPage, spa])
})

test('iframe fallback does not claim a load as a successful navigation', async () => {
  class Frame extends EventTarget { setAttribute() {} remove() {} }
  const frame = new Frame()
  const carrier = createWebCarrier({ append() {} }, { initialUrl: homepage, onState() {}, onCommitted: assert.fail }, {
    document: { createElement: () => frame },
  })
  frame.dispatchEvent(new Event('load'))
  await carrier.navigate(secondPage)
  frame.dispatchEvent(new Event('load'))
  await carrier.dispose()
})
