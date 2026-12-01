import test from 'node:test'
import assert from 'node:assert/strict'
import * as api from '../src/workspace-order.mjs'

const items = (...ids) => ids.map(workspaceId => ({ workspaceId, path: '/not/an/id/' + workspaceId }))
const host = items('b', 'a', 'c')

// Pure functions and in-memory storage only. No React/DOM/browser mocks or previews.
test('workspace order normalizes IDs, appends host newcomers, filters stale IDs without mutating input', () => {
  const saved = ['c', 'gone', 'a']
  assert.deepEqual(api.orderedWorkspaceIds(host, saved), ['c', 'a', 'b'])
  assert.deepEqual(api.orderedWorkspaceIds(items('b', 'a', 'c', 'new'), saved), ['c', 'a', 'b', 'new'])
  assert.deepEqual(saved, ['c', 'gone', 'a'])
  assert.deepEqual(api.workspaceOrderIds(['a', null, 'a', '', 7, 'c']), ['a', 'c'])
  assert.throws(() => api.workspaceOrderIds({ ids: ['a'] }))
})

test('top/up/down use exact workspace IDs and preserve unrelated live entries', () => {
  assert.deepEqual(api.moveWorkspace(host, ['c', 'gone'], 'a', 'top'), ['a', 'c', 'b'])
  assert.deepEqual(api.moveWorkspace(host, ['c', 'gone'], 'a', 'up'), ['c', 'a', 'b'])
  assert.deepEqual(api.moveWorkspace(host, ['c'], 'c', 'down'), ['b', 'c', 'a'])
  assert.deepEqual(api.moveWorkspace(host, [], 'b', 'up'), ['b', 'a', 'c'])
  assert.deepEqual(api.moveWorkspace(host, [], 'c', 'down'), ['b', 'a', 'c'])
  assert.throws(() => api.moveWorkspace(host, [], '/not/an/id/a', 'top'))
  assert.throws(() => api.moveWorkspace(host, [], 'a', 'remote-reorder'))
})

function memory(initial = ['c', 'gone']) {
  const data = new Map([[api.WORKSPACE_ORDER_KEY, JSON.stringify(initial)], ['dsh.tab.view.v2', 'untouched']])
  let readFails = false
  let writeFails = false
  const storage = {
    getItem(key) { if (readFails) throw Error('read'); return data.get(key) ?? null },
    setItem(key, value) { if (writeFails) throw Error('quota'); data.set(key, value) },
  }
  return { data, storage, setReadFails: value => { readFails = value }, setWriteFails: value => { writeFails = value } }
}

test('loading/filtering order never writes; successful transactions use independent key and prune only stale IDs', () => {
  const env = memory()
  const store = api.createWorkspaceOrderStore(() => env.storage)
  assert.deepEqual(store.getSnapshot(), { ids: ['c', 'gone'], error: false })
  assert.ok(Object.isFrozen(store.getSnapshot()) && Object.isFrozen(store.getSnapshot().ids))
  assert.equal(store.getSnapshot(), store.getSnapshot())
  assert.deepEqual(api.orderedWorkspaceIds([], store.getSnapshot().ids), [])
  assert.equal(env.data.get(api.WORKSPACE_ORDER_KEY), '["c","gone"]')
  assert.equal(store.change(host, 'a', 'top'), true)
  assert.deepEqual(store.getSnapshot(), { ids: ['a', 'c', 'b'], error: false })
  assert.deepEqual(JSON.parse(env.data.get(api.WORKSPACE_ORDER_KEY)), ['a', 'c', 'b'])
  assert.equal(env.data.get('dsh.tab.view.v2'), 'untouched')
  assert.equal(store.change(host, 'a', 'reset'), true)
  assert.deepEqual(store.getSnapshot().ids, [])
  assert.deepEqual(api.orderedWorkspaceIds(host, store.getSnapshot().ids), ['b', 'a', 'c'])
})

test('write failure is transactional, reports short error state, and can retry without losing live IDs', () => {
  const env = memory(['c', 'a'])
  const store = api.createWorkspaceOrderStore(() => env.storage)
  let calls = 0
  const off = store.subscribe(() => calls++)
  env.setWriteFails(true)
  assert.equal(store.change(host, 'b', 'top'), false)
  assert.deepEqual(store.getSnapshot(), { ids: ['c', 'a'], error: true })
  assert.equal(env.data.get(api.WORKSPACE_ORDER_KEY), '["c","a"]')
  assert.equal(store.change(host, 'c', 'reset'), false)
  assert.deepEqual(store.getSnapshot(), { ids: ['c', 'a'], error: true })
  assert.equal(env.data.get('dsh.tab.view.v2'), 'untouched')
  env.setWriteFails(false)
  assert.equal(store.change(host, 'b', 'top'), true)
  assert.deepEqual(store.getSnapshot(), { ids: ['b', 'c', 'a'], error: false })
  assert.equal(calls, 3)
  off()
  store.change(host, 'b', 'reset')
  assert.equal(calls, 3)
})

test('moves rebase on readable storage, but reset replaces even corrupt order', () => {
  const env = memory(['c', 'a'])
  env.setReadFails(true)
  const store = api.createWorkspaceOrderStore(() => env.storage)
  assert.deepEqual(store.getSnapshot(), { ids: [], error: true })
  assert.equal(store.change(host, 'a', 'top'), false)
  assert.equal(env.data.get(api.WORKSPACE_ORDER_KEY), '["c","a"]')
  env.setReadFails(false)
  env.data.set(api.WORKSPACE_ORDER_KEY, '["a","b","c"]')
  assert.equal(store.change(host, 'c', 'up'), true)
  assert.deepEqual(store.getSnapshot().ids, ['a', 'c', 'b'])
  env.data.set(api.WORKSPACE_ORDER_KEY, '{bad')
  assert.equal(store.change(host, 'a', 'down'), false)
  assert.equal(env.data.get(api.WORKSPACE_ORDER_KEY), '{bad')
  assert.deepEqual(store.getSnapshot(), { ids: ['a', 'c', 'b'], error: true })
  assert.equal(store.change(host, 'a', 'reset'), true)
  assert.equal(env.data.get(api.WORKSPACE_ORDER_KEY), '[]')
  assert.deepEqual(store.getSnapshot(), { ids: [], error: false })
  assert.equal(env.data.get('dsh.tab.view.v2'), 'untouched')
  const unavailable = api.createWorkspaceOrderStore(() => { throw Error('disabled') })
  assert.equal(unavailable.getSnapshot().error, true)
  assert.equal(unavailable.change(host, 'a', 'top'), false)
})
