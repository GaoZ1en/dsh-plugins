import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { normalizeWebFavicon, createWebWorkspace } from '../src/core.mjs'

test('favicon metadata accepts only bounded HTTP(S) addresses without credentials', () => {
  assert.equal(normalizeWebFavicon('/icon.png', 'https://example.org/page'), 'https://example.org/icon.png')
  assert.equal(normalizeWebFavicon('https://cdn.example.org/icon.ico', 'https://example.org/page'), 'https://cdn.example.org/icon.ico')
  for (const icon of ['', null, 'javascript:alert(1)', 'file:///tmp/icon.png', 'data:image/svg+xml,test', 'https://user:secret@example.org/a', 'x'.repeat(8193)]) assert.equal(normalizeWebFavicon(icon, 'https://example.org/'), null)
  assert.equal(normalizeWebFavicon('http://127.0.0.1:61920/icon.png', 'https://example.org/', ['http://127.0.0.1:61920']), null)
})

test('actual model publishes native favicon metadata but never persists it with pins', async () => {
  const data = new Map()
  let events
  let disposed = 0
  const api = createWebWorkspace({
    storage: { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) },
    onActivate() {},
    createCarrier(_host, handlers) { events = handlers; return { ready: Promise.resolve(), navigate: async () => {}, dispose: async () => { disposed++ } } },
  })
  const id = await api.open('https://example.org/')
  api.attach(id, {})
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
  events.onState({ favicons: ['file:///icon', 'https://cdn.example.org/site-icon.png'] })
  assert.equal(api.getSnapshot().tabs.find(tab => tab.id === id).favicon, 'https://cdn.example.org/site-icon.png')
  api.pin(id)
  assert.ok(![...data.values()].some(value => value.includes('site-icon.png')))
  events.onState({ url: 'https://other.example/' })
  assert.equal(api.getSnapshot().tabs.find(tab => tab.id === id).favicon, null)
  events.onState({ favicons: ['/new.ico'] })
  assert.equal(api.getSnapshot().tabs.find(tab => tab.id === id).favicon, 'https://other.example/new.ico')
  await api.navigate(id, 'https://last.example/')
  assert.equal(api.getSnapshot().tabs.find(tab => tab.id === id).favicon, null)
  assert.equal(disposed, 0)
  await api.dispose()
  assert.equal(disposed, 1)
})

test('native adapter observes the public favicon event, not page DOM or an icon service', () => {
  const source = readFileSync(new URL('../src/carrier.mjs', import.meta.url), 'utf8')
  assert.ok(source.includes("guest.addEventListener('page-favicon-updated', event => state({ favicons: event.favicons }))"))
  assert.ok(!source.includes('executeJavaScript'))
  assert.ok(!source.includes('querySelector'))
  assert.ok(!source.includes('favicon.ico'))
  assert.ok(!source.includes('google.com/s2'))
})
