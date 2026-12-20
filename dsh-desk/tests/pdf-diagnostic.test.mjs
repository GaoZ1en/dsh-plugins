import test from 'node:test'
import assert from 'node:assert/strict'
import { createWebCarrier } from '../src/carrier.mjs'

async function carrier(t, initialUrl = '', loadURL = async () => {}) {
  const changes = []
  class Guest extends EventTarget {
    setAttribute() {} remove() {}
    getURL() { return 'https://example.test/' } getTitle() { return 'Example' }
    canGoBack() { return false } canGoForward() { return false }
    loadURL(url) { return loadURL(url) }
    emit(name, props) { this.dispatchEvent(Object.assign(new Event(name), props)) }
  }
  const guest = new Guest()
  const web = createWebCarrier({ append() { guest.emit('dom-ready') } }, { initialUrl, onState: change => changes.push(change) }, {
    document: { createElement: () => guest }, dshDesktop: { protocolVersion: 1, browser: {
      async acquire(scope) { assert.equal(scope, 'dsh-dots:personal-browser'); return { lease: 'fixture', partition: 'persist:test' } },
      async release() {},
    } },
  })
  t.after(() => web.dispose())
  await web.ready
  return { guest, changes, web }
}

test('guest console warnings, subframe failures and cancelled loads do not mark the page failed', async t => {
  const { guest, changes } = await carrier(t)
  const url = 'chrome://resources/js/an-internal-path.js?private=1'
  guest.emit('console-message', { level: 3, sourceId: url, message: 'TypeError: private note' })
  guest.emit('did-fail-load', { isMainFrame: false, validatedURL: url, errorCode: -20 })
  guest.emit('did-fail-load', { isMainFrame: true, validatedURL: url, errorCode: -3 })
  guest.emit('did-stop-loading')
  assert.ok(changes.every(change => !change.error))
  guest.emit('did-fail-load', { isMainFrame: true, validatedURL: url, errorCode: -105 })
  assert.deepEqual(changes.at(-1), { loading: false, error: 'loadFailed' })
  assert.doesNotMatch(JSON.stringify(changes), /internal-path|TypeError|private|NATIVE:|PDF:/u)
})

test('a late rejected initial navigation cannot put an error over the new page', async t => {
  let cancel
  const { changes, web } = await carrier(t, 'https://example.test/old', url => url.endsWith('/old')
    ? new Promise((_, reject) => { cancel = reject }) : Promise.resolve())
  await web.navigate('https://example.test/new')
  cancel(Error('ERR_FAILED old page'))
  await new Promise(resolve => setImmediate(resolve))
  assert.ok(changes.every(change => !change.error))
})

test('Electron abort is not a navigation failure; a real current error is reported', async t => {
  const { web } = await carrier(t, '', async url => { throw Error(url.endsWith('/cancel') ? 'ERR_ABORTED (-3) loading' : 'ERR_NAME_NOT_RESOLVED') })
  await web.navigate('https://example.test/cancel')
  await assert.rejects(web.navigate('https://example.test/fail'), /ERR_NAME_NOT_RESOLVED/u)
})
