import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createWebWorkspace, WEB_STORAGE_KEY } from '../src/core.mjs'

const memory = preset => {
  const map = new Map(preset ? [[WEB_STORAGE_KEY, JSON.stringify({ version: 1, initialized: true, pinnedPages: [{ id: 'web:fixture', title: 'Fixture', startUrl: 'https://example.test/' }] })]] : [])
  return { getItem: key => map.get(key) ?? null, setItem: (key, value) => map.set(key, value) }
}

test('view navigation observes the intended web page even on synchronous mount', async () => {
  let api
  let observed
  api = createWebWorkspace({ storage: memory(), randomId: () => 'new-page',
    onActivate(id) { observed = api.getSnapshot(); assert.equal(observed.activeTabId, id) },
    createCarrier() { throw Error('no host attached') },
  })
  const id = await api.open('example.com')
  assert.equal(observed.activeTabId, id)
  assert.equal(observed.tabs.find(tab => tab.id === id).requested, true)
  await api.dispose()
})

test('refused main-panel navigation rolls back the active page and requested state', async () => {
  const api = createWebWorkspace({ storage: memory(true), onActivate() { throw Error('missing panel') }, createCarrier() { assert.fail('no carrier') } })
  const pin = api.getSnapshot().tabs[0].id
  assert.throws(() => api.activate(pin), /missing panel/)
  assert.equal(api.getSnapshot().activeTabId, null)
  assert.equal(api.getSnapshot().tabs[0].requested, false)
  await assert.rejects(api.open('example.com'), /missing panel/)
  assert.equal(api.getSnapshot().tabs.length, 1)
  await api.dispose()
})

test('explicitly removing the last saved pin stays empty across fresh web workspaces', async () => {
  const saved = memory(true)
  const first = createWebWorkspace({ storage: saved })
  first.unpin('web:fixture')
  assert.deepEqual(JSON.parse(saved.getItem(WEB_STORAGE_KEY)).pinnedPages, [])
  await first.dispose()
  const next = createWebWorkspace({ storage: saved })
  assert.deepEqual(next.getSnapshot().tabs, [])
  await next.dispose()
})

test('shipped Desk UI dictionaries contain only short labels and statuses', () => {
  for (const file of ['den-ui', 'den-web']) {
    const source = readFileSync(new URL('../src/' + file + '.mjs', import.meta.url), 'utf8')
    assert.doesNotMatch(source, /输入网址后|点击这里|可以选择|你可以|请先|支持自定义|功能说明/)
    assert.doesNotMatch(source, /placeholder:\s*['"][^'"]+/)
    assert.doesNotMatch(source, /document\.body\.append|executeJavaScript/)
  }
})
