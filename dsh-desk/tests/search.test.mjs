import test from 'node:test'
import assert from 'node:assert/strict'
import { createWebWorkspace, resolveWebInput, loadWebPreferences, WEB_STORAGE_KEY, WEB_PREFERENCES_KEY } from '../src/core.mjs'

function memory() {
  const data = new Map()
  return { data, getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) }
}
const make = storage => createWebWorkspace({ storage, onActivate() {}, createCarrier() { throw Error('host not attached') } })

test('addresses retain direct navigation including hosts, ports, IPs and IDNs', () => {
  for (const value of ['example.com/path', 'localhost:3000', '127.0.0.1:8080/a', '[::1]:3000', 'https://example.org/a?q=b', '例子.测试/页', '//example.com/a']) {
    assert.notEqual(new URL(resolveWebInput(value)).hostname, 'www.google.com', value)
  }
  assert.equal(resolveWebInput('http://example.org'), 'http://example.org/')
})

test('queries use the chosen search engine with exact encoded query text', () => {
  for (const [engine, hostname] of [['google', 'www.google.com'], ['bing', 'www.bing.com'], ['duckduckgo', 'duckduckgo.com']]) {
    const text = '量子引力 C++ & x+y #notes'
    const result = new URL(resolveWebInput(text, engine))
    assert.equal(result.hostname, hostname)
    assert.equal(result.searchParams.get('q'), text)
  }
  assert.equal(new URL(resolveWebInput('koishi')).searchParams.get('q'), 'koishi')
  assert.equal(new URL(resolveWebInput('site:example.org gravity')).searchParams.get('q'), 'site:example.org gravity')
})

test('unsafe or protected addresses are rejected, never downgraded into searches', () => {
  for (const value of ['javascript:alert(1)', 'file:///tmp/a', 'data:text/plain,test', 'dsh-app://app', 'https://user:pass@example.com', 'user:pass@example.com', 'https://']) {
    assert.throws(() => resolveWebInput(value), /invalidUrl/, value)
  }
  assert.throws(() => resolveWebInput('http://127.0.0.1:61920/path', 'google', ['http://127.0.0.1:61920']), /protectedUrl/)
  assert.throws(() => resolveWebInput('word', '__proto__'), /invalidSearchEngine/)
  assert.throws(() => resolveWebInput(''), /invalidUrl/)
})

test('model open and navigate share current search preferences without storing queries', async () => {
  const storage = memory()
  const api = make(storage)
  const id = await api.open('search words')
  assert.equal(new URL(api.getSnapshot().tabs.find(tab => tab.id === id).url).hostname, 'www.google.com')
  api.setSearchEngine('bing')
  await api.navigate(id, 'other words')
  const page = api.getSnapshot().tabs.find(tab => tab.id === id)
  assert.equal(page.id, id)
  assert.equal(new URL(page.url).hostname, 'www.bing.com')
  assert.ok(![...storage.data.values()].some(value => value.includes('search words') || value.includes('other words')))
  assert.ok(!storage.getItem(WEB_STORAGE_KEY).includes('bing.com'))
  await api.dispose()
})

test('explicit preferences persist independently of pinned pages', async () => {
  const storage = memory()
  const api = make(storage)
  const pins = storage.getItem(WEB_STORAGE_KEY)
  assert.deepEqual(api.getSnapshot().preferences, { toolbarAutoHide: false, searchEngine: 'google' })
  assert.ok(Object.isFrozen(api.getSnapshot().preferences))
  api.setToolbarAutoHide(true)
  api.setSearchEngine('duckduckgo')
  assert.equal(storage.getItem(WEB_STORAGE_KEY), pins)
  const restored = make(storage)
  assert.deepEqual(restored.getSnapshot().preferences, { toolbarAutoHide: true, searchEngine: 'duckduckgo' })
  restored.resetPreferences()
  assert.deepEqual(restored.getSnapshot().preferences, { toolbarAutoHide: false, searchEngine: 'google' })
  assert.equal(storage.getItem(WEB_STORAGE_KEY), pins)
  await Promise.all([api.dispose(), restored.dispose()])
})

test('invalid preferences are surfaced without silently replacing stored data', async () => {
  const storage = memory()
  storage.setItem(WEB_PREFERENCES_KEY, '{broken')
  const api = make(storage)
  assert.equal(api.getSnapshot().storageError, 'preferencesInvalid')
  assert.equal(storage.getItem(WEB_PREFERENCES_KEY), '{broken')
  assert.equal(api.getSnapshot().preferences.searchEngine, 'google')
  assert.equal(loadWebPreferences({ getItem() { throw Error('blocked') } }).error, 'storageFailed')
  await api.dispose()
})

test('failed preference writes do not apply unsaved settings or alter the guest', async () => {
  const storage = memory()
  const api = make(storage)
  const before = api.getSnapshot().preferences
  storage.setItem = () => { throw Error('quota') }
  assert.throws(() => api.setToolbarAutoHide(true), /storageFailed/)
  assert.equal(api.getSnapshot().preferences, before)
  assert.throws(() => api.setSearchEngine('invalid'), /invalidSearchEngine/)
  assert.throws(() => api.setToolbarAutoHide('true'), /invalidPreference/)
  await api.dispose()
})
