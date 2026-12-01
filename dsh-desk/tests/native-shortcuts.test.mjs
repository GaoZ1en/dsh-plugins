import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { nativeGuestAttributes } from '../src/carrier.mjs'

// Compatibility contract checked against the installed 0.2.2-rc.1 official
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

test('shipped carrier applies the same attributes without guest-script injection or keyboard hooks', () => {
  const source = readFileSync(new URL('../src/carrier.mjs', import.meta.url), 'utf8')
  assert.ok(source.includes("bridge.acquire('dsh-dots:personal-browser')"))
  assert.ok(source.includes('Object.entries(nativeGuestAttributes(reservation))) guest.setAttribute(name, value)'))
  assert.ok(source.includes('bridge.release(retired)'))
  for (const forbidden of ['executeJavaScript', 'sendInputEvent', "addEventListener('keydown'", "setAttribute('preload'"])
    assert.ok(!source.includes(forbidden), forbidden)
})
