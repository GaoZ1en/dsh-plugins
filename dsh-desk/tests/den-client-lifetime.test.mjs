import test from 'node:test'
import assert from 'node:assert/strict'
import { createWebCarrier } from '../src/carrier.mjs'
import { createWebWorkspace } from '../src/core.mjs'
import { activateDenClient, closeDenResources, denClientLifetime } from '../src/den-client-lifetime.mjs'

function generation(win, start) {
  let stop
  const ready = activateDenClient({ effect(fn) { stop = fn() } }, denClientLifetime(win), start)
  return { ready, stop }
}

test('rapid Client reload waits for old shortcut IDs and drafts; cancelled generations do not start', async () => {
  const win = {}, registered = new Set(), order = []
  let finish
  const first = generation(win, drafts => {
    registered.add('desk.new')
    return async () => {
      await new Promise(resolve => { finish = resolve })
      registered.delete('desk.new'); drafts.set('test-sheet', { text: 'fixture' }); order.push('old released')
    }
  })
  const drain = first.stop()
  const skipped = generation(win, () => assert.fail('unloaded before the previous teardown completed'))
  skipped.stop()
  const next = generation(win, drafts => {
    assert(!registered.has('desk.new')); assert.equal(drafts.get('test-sheet').text, 'fixture')
    registered.add('desk.new'); order.push('new registered'); return () => registered.clear()
  })
  assert(!order.length); finish(); await Promise.all([drain, skipped.ready, next.ready]); assert.deepEqual(order, ['old released', 'new registered'])
  await next.stop(); assert.equal(registered.size, 0)
  assert.equal(denClientLifetime({}).recovery.size, 0, 'different windows do not share drafts')
})

for (const pending of ['acquire', 'release']) test(`pending web ${pending} cannot delay the next Desk generation`, async () => {
  const win = {}, releases = [], attached = new Set(), lease = { lease: 'old', partition: 'test' }
  let acquire, rejectRelease, popup, subscribed = false, acquisitions = 0, started = false
  const host = { append(guest) { attached.add(guest); guest.dispatchEvent(new Event('dom-ready')) } }
  const env = { document: { createElement: () => new class extends EventTarget {
    setAttribute() {} remove() { attached.delete(this) } async loadURL() {}
  }() }, dshDesktop: { protocolVersion: 1, browser: {
    acquire() { acquisitions++; return pending === 'acquire' ? new Promise(resolve => { acquire = resolve }) : lease },
    release(id) { releases.push(id); return new Promise((_, reject) => { rejectRelease = reject }) },
    onOpenRequested(_id, fn) { popup = fn; subscribed = true; return () => { subscribed = false } },
  } } }
  const web = createWebWorkspace({ createCarrier: (node, handlers) => createWebCarrier(node, handlers, env), onOpenRequested: assert.fail })
  const first = generation(win, () => () => closeDenResources([() => web.dispose()]))
  const id = await web.open('example.test'); web.attach(id, host)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(acquisitions, 1); assert.equal(attached.size, pending === 'release' ? 1 : 0)
  const stopping = first.stop()
  assert.equal(attached.size, 0, 'guest removed synchronously'); assert.equal(subscribed, false)
  const next = generation(win, () => { started = true; return () => {} })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(started, true, 'next generation starts before unblocking the remote operation')
  assert.deepEqual(releases, pending === 'release' ? ['old'] : [])
  acquire?.(lease); popup?.('https://example.test/stale'); web.dispose()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(attached.size, 0); assert.equal(subscribed, false); assert.deepEqual(releases, ['old'])
  rejectRelease(Error('remote bridge stopped')) // Background failure must be observed, including after late acquire.
  await Promise.all([stopping, next.ready]); await next.stop()
})

test('the one window guard spans active, draining, disabled and recovered states', () => {
  const handlers = [], win = { addEventListener: (event, fn) => { assert.equal(event, 'beforeunload'); handlers.push(fn) } }
  const lifetime = denClientLifetime(win); denClientLifetime(win); assert.equal(handlers.length, 1)
  const blocked = () => { let warned = false; handlers[0]({ preventDefault() { warned = true } }); return warned }
  assert.equal(blocked(), false)
  lifetime.hasLiveDraft = () => true; assert.ok(blocked())
  lifetime.recovery.set('fixture', {}); lifetime.hasLiveDraft = null; assert.ok(blocked())
  lifetime.recovery.clear(); assert.equal(blocked(), false)
})

test('a failed release never skips document or shortcut cleanup', async () => {
  const released = []
  await assert.rejects(closeDenResources([() => { throw Error('fixture') }, undefined,
    async () => { await Promise.resolve(); released.push('files') }, () => released.push('shortcuts')]), AggregateError)
  assert.deepEqual(released, ['shortcuts', 'files'])
})
