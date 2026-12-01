import assert from 'node:assert/strict'
import test from 'node:test'
import { registerDenPromptInspect } from '../src/den-apply.mjs'

// Exercise the Client service registration boundary; no browser, profile or real data.
function fixture(list) {
  let attach, provider, cleanup
  registerDenPromptInspect({ inject(keys, body) { assert.deepEqual(keys, ['cordisInspect']); attach = body } }, list)
  assert.equal(provider, undefined)
  attach({ effect(start) { cleanup = start() }, cordisInspect: { register(value) { provider = value; return () => { provider = undefined } } } })
  return { get provider() { return provider }, dispose: () => cleanup() }
}

test('optional Client Inspect registers lazily, reports fresh counts only, and disposes cleanly', async () => {
  const controller = new AbortController(), { signal } = controller
  const rows = [{ title: 'private fixture', body: 'private fixture' }]
  let reads = 0
  const f = fixture(async s => { assert.equal(s, signal); reads++; return rows })
  const { manifest, query } = f.provider
  assert.equal(manifest.id, 'KoishiDeskPrompts')
  assert.deepEqual(manifest.methods.map(m => m.name), ['listStatus'])
  assert.equal(reads, 0)
  await assert.rejects(query('remove', {}, { signal }), /Invalid library health query/)
  await assert.rejects(query('listStatus', { path: 'private fixture' }, { signal }), /Invalid library health query/)
  assert.equal(reads, 0)
  assert.deepEqual(await query('listStatus', undefined, { signal }), { status: 'ok', count: 1 })
  rows.pop()
  assert.deepEqual(await query('listStatus', {}, { signal }), { status: 'ok', count: 0 })
  controller.abort()
  assert.deepEqual(await query('listStatus', {}, { signal }), { status: 'cancelled', count: null })
  assert.equal(reads, 2)
  f.dispose(); assert.equal(f.provider, undefined)
})

test('read errors and late cancellation never publish rows, error text, or a misleading zero', async () => {
  const controller = new AbortController(), { signal } = controller
  let fail = true
  const f = fixture(async () => {
    if (fail) throw Object.assign(Error('private body'), { code: 'private title' })
    controller.abort(); return [{title:'private title',body:'private body'}]
  })
  assert.deepEqual(await f.provider.query('listStatus', {}, { signal }), { status: 'unavailable', count: null })
  fail = false
  assert.deepEqual(await f.provider.query('listStatus', {}, { signal }), { status: 'cancelled', count: null })
  f.dispose()
})
