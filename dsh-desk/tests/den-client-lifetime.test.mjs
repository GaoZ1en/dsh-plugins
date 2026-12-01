import test from 'node:test'
import assert from 'node:assert/strict'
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
