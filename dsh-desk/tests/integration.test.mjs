import test from 'node:test'
import assert from 'node:assert/strict'
import { createComponentHarness, nodes } from './support/dialog-component.mjs'
import { createDenWebUI, DEN_WEB_EN, DEN_WEB_ZH } from '../src/den-web.mjs'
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

test('web board exposes loading and retry for the current page, without disabling unrelated actions', async () => {
  for (const labels of [DEN_WEB_EN, DEN_WEB_ZH]) {
    const { React, mount } = createComponentHarness()
    const tab = { id: 'web:fixture', requested: true, url: 'https://example.test/', loading: true }
    const calls = [], workspace = { getSnapshot: () => ({ tabs: [tab] }), reload: id => calls.push(id) }
    const { WebBoard } = createDenWebUI(React, { workspace, actions: {} })
    const board = { id: 'owner', sheets: [{ id: 'sheet', carrierId: tab.id }], sheetId: 'sheet' }
    const view = mount(WebBoard, { board, t: key => labels[key], stripRef: { current: null } })
    const button = (tree, key) => {
      assert.ok(labels[key]); const hits = nodes(tree, n => n.type === 'button' && n.props['aria-label'] === labels[key]); assert.equal(hits.length, 1); return hits[0]
    }
    try {
      assert.equal(nodes(view.tree, n => n.props.role === 'progressbar')[0].props['aria-label'], labels.denWebLoading)
      assert.equal(button(view.tree, 'denWebBack').props.disabled, true)
      tab.loading = false; tab.error = labels.denWebUnavailable
      const tree = view.render(), alerts = nodes(tree, n => n.props.role === 'alert')
      assert.equal(nodes(tree, n => n.props.role === 'progressbar').length, 0)
      assert.equal(alerts.length, 1); assert.ok(nodes(alerts[0], n => n.children.includes(tab.error)).length)
      assert.equal(button(tree, 'denWebReload').props.disabled, false)
      const retry = button(alerts[0], 'denWebRetry'); assert.ok(!retry.props.disabled); await retry.props.onClick()
      assert.deepEqual(calls, [tab.id])
    } finally { view.unmount() }
  }
})
