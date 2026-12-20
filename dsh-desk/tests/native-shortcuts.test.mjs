import test from 'node:test'
import assert from 'node:assert/strict'
import { createWebCarrier, nativeGuestAttributes } from '../src/carrier.mjs'

// Compatibility contract checked against the 0.3.0-rc.1 official
// ElectronWebviewPresentation and installNativeKeyboard. No DOM emulation.
test('actual native carrier attributes identify the approved guest for native shortcut routing', () => {
  const reservation = { lease: 'approved-lease-123', partition: 'platform-returned-partition' }
  const attrs = nativeGuestAttributes(reservation)
  assert.deepEqual(attrs, {
    'data-sidebar-browser-frame': 'webview',
    name: reservation.lease,
    partition: reservation.partition,
    allowpopups: '',
    src: 'about:blank#approved-lease-123',
  })
  assert.ok(Object.isFrozen(attrs))
})

test('keyboard classification never invents a persistent partition or another owner name', () => {
  for (const partition of ['temporary-scope-from-host', 'persist:platform-approved-scope']) {
    const attrs = nativeGuestAttributes({ lease: 'another-approved-lease', partition })
    assert.equal(attrs.partition, partition)
    assert.equal(attrs.name, 'another-approved-lease')
  }
})

test('an unsupported Desktop protocol cannot bind a guest or acquire a native lease', async () => {
  const attributes = {}, frame = Object.assign(new EventTarget(), { setAttribute(k, v) { attributes[k] = v }, remove() {} })
  const web = createWebCarrier({ append(node) { assert.equal(node, frame) } }, {}, {
    document: { createElement(tag) { assert.equal(tag, 'iframe'); return frame } },
    dshDesktop: { protocolVersion: 2, get browser() { assert.fail('unrecognized bridge') } },
  })
  await web.ready
  assert.equal(attributes['data-sidebar-browser-frame'], 'iframe')
  await web.dispose()
})

test('attached guest has host routing attributes, forwards favicon events and retires its lease', async t => {
  const attrs = {}, calls = [], changes = []
  const reservation = { lease: 'owned', partition: 'host-scope' }
  class Guest extends EventTarget {
    setAttribute(key, value) { attrs[key] = value }
    remove() { calls.push('remove') }
  }
  const guest = new Guest()
  const web = createWebCarrier({ append(node) {
    assert.equal(node, guest); assert.deepEqual(attrs, nativeGuestAttributes(reservation))
    guest.dispatchEvent(new Event('dom-ready'))
  } }, { onState: change => changes.push(change) }, {
    document: { createElement(tag) { assert.equal(tag, 'webview'); return guest } },
    dshDesktop: { protocolVersion: 1, browser: { async acquire(scope) { calls.push(scope); return reservation }, async release(id) { calls.push(id) } } },
  })
  t.after(() => web.dispose())
  await web.ready
  const emit = url => guest.dispatchEvent(Object.assign(new Event('page-favicon-updated'), { favicons: [url] }))
  emit('https://example.test/icon.png')
  assert.deepEqual(changes.at(-1), { favicons: ['https://example.test/icon.png'] })
  await web.dispose(); await web.dispose()
  assert.deepEqual(calls, ['dsh-dots:personal-browser', 'remove', 'owned'])
  const count = changes.length
  emit('https://example.test/stale.png'); assert.equal(changes.length, count)
})
