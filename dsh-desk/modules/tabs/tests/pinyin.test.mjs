import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import pinyinVendor from '../src/vendor/pinyin-pro-3.29.5/index.js'
import { createPinyinIndex, matchesPinyin } from '../src/pinyin.mjs'
import { quickSessionItems, createSessionQuickOpen } from '../src/quick-open.mjs'

const summary = (id, title, updatedAt = 0, extra = {}) => ({ id, title, updatedAt, blank: false, ...extra })
const catalog = (...rows) => ({ phase: 'ready', ids: rows.map(row => row.id), byId: Object.fromEntries(rows.map(row => [row.id, row])) })
const ids = (rows, query, workspaces = {}, currentId = null) => quickSessionItems(catalog(...rows), workspaces, query, currentId).map(row => row.id)
const chinese = summary('calculation', '计算渐近对称', 1)

test('real offline dictionary supports full spelling, initials, case and spaced spelling', () => {
  for (const query of ['jisuanjianjin', 'jsjj', 'JI SUAN JIAN JIN', 'ＪＩＳＵＡＮＪＩＡＮＪＩＮ', '  jiSuanJianJin  ', '计算渐近', '对称']) {
    assert.deepEqual(ids([chinese], query), ['calculation'], query)
  }
  assert.deepEqual(ids([chinese], 'jisuanjianjing'), [])
})

test('mixed Chinese, full spelling, initials and ASCII use the same character sequence', () => {
  const row = summary('mixed', 'BMS 计算渐近对称与 AdS3')
  for (const query of ['BMSjisuan', 'bmsjsjj', '计算jianjin', 'ji算j近', 'bms 计算jianjin ads3', 'jsjj AdS3', 'jianjin对称']) {
    assert.deepEqual(ids([row], query), ['mixed'], query)
  }
  assert.deepEqual(ids([row], 'jisuan missing'), [])
})

test('workspace spelling/initials compose with title/path/id terms without transliterating paths', () => {
  const rows = [chinese, summary('plain-id', 'English metadata')]
  const workspaces = { items: [{ title: '量子引力', path: '/research/notes', sessionIds: ['calculation', 'plain-id'] }] }
  for (const query of ['liangziyinli', 'l z y l', 'lZyl', 'l子yin力', 'jsjj lzyl', 'English lzyl', 'lzyl /research/notes', 'plain-id lzyl']) {
    const expected = query.startsWith('jsjj') ? ['calculation'] : query.startsWith('English') || query.startsWith('plain-id') ? ['plain-id'] : ['calculation', 'plain-id']
    assert.deepEqual(ids(rows, query, workspaces), expected, query)
  }
  assert.deepEqual(ids(rows, 'lzyl missing', workspaces), [])
  const fallback = { items: [{ title: '', path: '/research/量子引力/', sessionIds: ['calculation'] }] }
  assert.deepEqual(ids(rows, 'lzyl', fallback), ['calculation'])
  const pathOnly = { items: [{ title: 'Visible', path: '/research/量子引力', sessionIds: ['calculation'] }] }
  assert.deepEqual(ids(rows, 'lzyl', pathOnly), [])
  assert.deepEqual(ids(rows, '/research/量子引力', pathOnly), ['calculation'])
})

test('all original matches and their ordering outrank phonetic additions regardless of current/recency', () => {
  const rows = [summary('phonetic', '计算渐近对称', 99999), summary('prefix', 'jsjj notes', 100),
    summary('substring', 'notes jsjj', 200), summary('exact', 'jsjj', 1), summary('id-jsjj', 'Metadata', 10)]
  assert.deepEqual(ids(rows, 'jsjj', {}, 'phonetic'), ['exact', 'prefix', 'substring', 'id-jsjj', 'phonetic'])
  const ws = { items: [{ title: 'jsjj', sessionIds: ['workspace'] }] }
  assert.deepEqual(ids([...rows, summary('workspace', 'Other', 20)], 'jsjj', ws, 'phonetic'),
    ['exact', 'prefix', 'substring', 'workspace', 'id-jsjj', 'phonetic'])
  assert.deepEqual(ids([summary('older', '计算渐近', 1), summary('newer', '计算渐近', 2)], 'jsjj'), ['newer', 'older'])
})

test('the dictionary handles non-example characters and context-selected common polyphones only', () => {
  for (const [title, queries] of [
    ['黑洞热力学', ['heidongrelixue', 'hdrlx']], ['协变相空间', ['xiebianxiangkongjian', 'xbxkj']],
    ['重庆银行音乐快乐重复长大', ['chongqing', 'yinhang', 'yinyue', 'kuaile', 'chongfu', 'zhangda']],
    ['女绿龘', ['nvlvda', 'nld']],
  ]) {
    for (const query of queries) assert.deepEqual(ids([summary('x', title)], query), ['x'], `${title}: ${query}`)
  }
  assert.deepEqual(ids([summary('x', '重庆银行')], 'zhongqing'), [])
  assert.deepEqual(ids([summary('x', '重庆银行')], 'yinxing'), [])
  const long = createPinyinIndex('重行乐'.repeat(120))
  assert.equal(long.units.length, 360)
  assert.ok(long.units.every(unit => unit.length <= 3))
  assert.equal(matchesPinyin(long, 'z'.repeat(128) + 'not-found'), false)
})

test('Unicode is preserved; unsupported astral Han is literal, never falsely claimed as covered', () => {
  const row = summary('unicode', '𠮷𠀀𰻞龘😀')
  assert.deepEqual(ids([row], '𠮷𠀀𰻞'), ['unicode'])
  assert.deepEqual(ids([row], '𠮷𠀀𰻞da😀'), ['unicode'])
  assert.deepEqual(ids([row], 'ji'), [])
  assert.equal(createPinyinIndex('ASCII only 😀'), null)
  const index = createPinyinIndex('𠮷计算')
  assert.equal(index.units[0][0], '𠮷')
  assert.equal(matchesPinyin(index, '𠮷js'), true)
})

test('picker still excludes archived/blank/subagent/invisible rows and never reads messages', () => {
  const forbidden = () => { throw Error('message bodies must not be accessed') }
  const visible = summary('visible', '计算渐近', 1)
  Object.defineProperty(visible, 'messages', { get: forbidden })
  Object.defineProperty(visible, 'history', { get: forbidden })
  const source = catalog(visible, summary('archived', '计算渐近', 9), summary('blank', '计算渐近', 9, { blank: true }),
    summary('child', '计算渐近', 9, { origin: 'subagent' }), summary('web:page', '计算渐近', 9))
  source.byId.invisible = summary('invisible', '计算渐近', 9)
  assert.deepEqual(quickSessionItems(source, { archivedSessionIds: ['archived'] }, 'jsjj', null).map(row => row.id), ['visible'])
  assert.deepEqual(quickSessionItems({ ...source, phase: 'pending' }, {}, 'jsjj', null), [])
})

test('real controller refreshes changed title/workspace metadata without a stale persistent index', () => {
  const data = { catalog: catalog(chinese), workspaces: { items: [{ title: '量子引力', sessionIds: ['calculation'] }] } }
  const opened = []
  const controller = createSessionQuickOpen({ read: () => data, openSession: id => opened.push(id) })
  controller.open(); controller.setQuery('jsjj lzyl')
  assert.equal(controller.getSnapshot().items[0]?.id, 'calculation')
  data.catalog = catalog(summary('calculation', '黑洞热力学'))
  controller.refresh()
  assert.deepEqual(controller.getSnapshot().items, [])
  controller.setQuery('hdrlx lzyl')
  assert.equal(controller.getSnapshot().items[0]?.id, 'calculation')
  data.workspaces.items[0].title = '协变相空间'
  controller.refresh()
  assert.deepEqual(controller.getSnapshot().items, [])
  controller.setQuery('hdrlx xbxkj'); controller.pick()
  assert.deepEqual(opened, ['calculation'])
  assert.equal(controller.getSnapshot().open, false)
})

test('vendored browser source is pinned, MIT attributed, self-contained and has no network/eval primitives', () => {
  const source = readFileSync(new URL('../src/vendor/pinyin-pro-3.29.5/index.js', import.meta.url))
  assert.equal(source.length, 325698)
  assert.equal(createHash('sha256').update(source).digest('hex'), 'a488173470768ace074c3c4fffbb880e83523b3aa9598a8147c930e7f2d5c7dc')
  assert.doesNotMatch(source.toString(), /\b(?:eval|require|fetch|XMLHttpRequest|WebSocket|importScripts)\s*\(|new\s+Function\b|\bimport\s*\(/u)
  const license = readFileSync(new URL('../src/vendor/pinyin-pro-3.29.5/LICENSE', import.meta.url), 'utf8')
  assert.match(license, /MIT License/)
  assert.match(license, /Copyright \(c\) 2022-present zh-lx/)
  assert.equal(typeof pinyinVendor.pinyin, 'function')
})
