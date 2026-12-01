import test from 'node:test'
import assert from 'node:assert/strict'
import vendor from '../src/vendor/pinyin-pro-3.29.5/index.js'
import { quickSessionItems, createSessionQuickOpen } from '../src/quick-open.mjs'

function directory(n) {
  const ids = Array.from({ length: n }, (_, i) => `s${i}`)
  return { phase: 'ready', ids, byId: Object.fromEntries(ids.map((id, i) => [id,
    { id, title: `协变相空间与量子引力研究笔记第${i}篇`, updatedAt: i }])) }
}

for (const count of [256, 1024]) test(`finder reuses all ${count} distinct synthetic Han readings across keystrokes`, t => {
  const read = t.mock.method(vendor, 'pinyin'), catalog = directory(count)
  const dialog = createSessionQuickOpen({ read: () => ({ catalog, workspaces: {} }) })
  dialog.open(); const calls = [], ranks = []
  for (const q of ['x', 'xi', 'xie']) {
    const previous = read.mock.callCount(); dialog.setQuery(q); calls.push(read.mock.callCount() - previous)
    ranks.push(dialog.getSnapshot().items.map(item => item.id))
  }
  assert.deepEqual(calls, [count, 0, 0]); assert.deepEqual(ranks[0], ranks[2]); assert.equal(ranks[2].length, 80)
  catalog.byId.s0 = { ...catalog.byId.s0, title: '黑洞热力学' }; dialog.refresh()
  assert.equal(read.mock.callCount(), count + 1); dialog.setQuery('heidong'); assert.equal(dialog.getSnapshot().items[0].id, 's0')
  const before = read.mock.callCount(); dialog.close(); dialog.open(); dialog.setQuery('xie')
  assert.equal(read.mock.callCount() - before, count, 'a later opening must not inherit the dialog’s private index')
  dialog.dispose()
})

test('the working set is bounded by text size; overflow remains searchable and cannot displace earlier entries', t => {
  const read = t.mock.method(vendor, 'pinyin'), catalog = directory(90), cache = new Map()
  for (const id of catalog.ids) catalog.byId[id].title = '量子场论'.repeat(192) + id
  catalog.byId.s89.title += '引力'
  const lookup = () => quickSessionItems(catalog, {}, 'yinli', null, '', cache)
  assert.deepEqual(lookup().map(row => row.id), ['s89'])
  const first = read.mock.callCount(), retained = cache.size
  assert.ok(retained > 0 && retained < 90); assert.ok([...cache.keys()].reduce((sum, key) => sum + key.length, 0) <= 64 * 1024)
  assert.deepEqual(lookup().map(row => row.id), ['s89']); assert.equal(read.mock.callCount() - first, 90 - retained)
  catalog.ids = ['s89']; lookup(); lookup()
  assert.deepEqual([...cache.keys()], [catalog.byId.s89.title]); assert.deepEqual(quickSessionItems({ phase: 'pending' }, {}, 'yinli', null, '', cache), [])
  assert.equal(cache.size, 0)
})
