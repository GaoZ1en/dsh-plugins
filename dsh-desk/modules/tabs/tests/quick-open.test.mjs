import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { quickSessionItems, createSessionQuickOpen } from '../src/quick-open.mjs'
const summary = (id, title, updatedAt = 0, extra = {}) => ({ id, title, displayTitle: title || 'directory-is-not-title', updatedAt, blank: false, ...extra })
const catalog = (...rows) => ({ phase: 'ready', ids: rows.map(row => row.id), byId: Object.fromEntries(rows.map(row => [row.id, row])) })
const workspaces = { items: [{ workspaceId: 'w1', title: '量子引力', path: '/research/gravity', sessionIds: ['a', 'b', 'archived'] },
  { workspaceId: 'w2', title: '', path: '/research/notes/', sessionIds: ['c'] }], archivedSessionIds: ['archived'] }

test('metadata items use only the visible ids baseline, genuine titles and exact workspace membership', () => {
  const source = catalog(summary('a', 'Covariant phase space', 1), summary('b', '', 3), summary('c', '黑洞热力学', 2), summary('archived', 'archive', 5))
  source.byId['retained-only'] = summary('retained-only', 'not in metadata baseline', 10)
  const rows = quickSessionItems(source, workspaces, '', 'a', '未命名')
  assert.deepEqual(rows.map(row => [row.id, row.title, row.workspace, row.current]), [
    ['a', 'Covariant phase space', '量子引力', true], ['b', '未命名', '量子引力', false], ['c', '黑洞热力学', 'notes', false]])
  assert.ok(rows.every(Object.isFrozen))
  assert.ok(!JSON.stringify(rows).includes('directory-is-not-title'))
})

test('subagents and archived sessions are omitted, ordinary forks remain, blank entries do not clutter search', () => {
  const source = catalog(summary('a', 'draft', 0, { blank: true }), summary('b', 'another draft', 1, { blank: true }),
    summary('child', 'agent child', 3, { origin: 'subagent' }), summary('fork', 'fork', 2, { parentId: 'a', origin: 'user' }))
  assert.deepEqual(quickSessionItems(source, workspaces, '', 'a').map(row => row.id), ['a', 'fork'])
  assert.deepEqual(quickSessionItems(source, workspaces, 'draft', 'a'), [])
})

test('search is Unicode-normalized metadata matching: title, workspace/path and id, never message content', () => {
  const source = catalog(summary('a', 'Covariant phase space', 1), summary('c', '黑洞热力学', 2))
  assert.deepEqual(quickSessionItems(source, workspaces, 'ＣＯＶＡＲＩＡＮＴ phase', null).map(row => row.id), ['a'])
  assert.deepEqual(quickSessionItems(source, workspaces, '量子 空间', null), [])
  assert.deepEqual(quickSessionItems(source, workspaces, '/research/notes', null).map(row => row.id), ['c'])
  assert.deepEqual(quickSessionItems(source, workspaces, '热力', null).map(row => row.id), ['c'])
  assert.deepEqual(quickSessionItems(source, workspaces, 'private message content', null), [])
})

test('exact/prefix title matches rank before weaker matches; recency uses updatedAt and list is bounded', () => {
  const source = catalog(summary('x', 'alpha other', 100), summary('y', 'alpha', 1), summary('z', 'other alpha', 200))
  assert.deepEqual(quickSessionItems(source, {}, 'alpha', 'x').map(row => row.id), ['y', 'x', 'z'])
  const many = catalog(...Array.from({ length: 150 }, (_, i) => summary('id-' + i, 'Title ' + i, i)))
  const rows = quickSessionItems(many, {}, '', null)
  assert.equal(rows.length, 80)
  assert.equal(rows[0].id, 'id-149')
  assert.deepEqual(quickSessionItems({ ...many, phase: 'pending' }, {}, '', null), [])
})

function setup() {
  const data = { catalog: catalog(summary('a', 'Alpha', 2), summary('b', 'Beta', 1)), workspaces: { items: [], archivedSessionIds: [] }, currentId: 'a' }
  const calls = []
  let throws = false
  let controller
  controller = createSessionQuickOpen({ read: () => data, untitled: () => 'Untitled',
    openSession(id) { calls.push({ id, openAtDispatch: controller.getSnapshot().open }); if (throws) throw Error('failure') } })
  return { data, calls, controller, fail: value => { throws = value } }
}

test('open/filter/navigation/close are ephemeral and immutable with a stable snapshot', () => {
  const { controller: c } = setup()
  const initial = c.getSnapshot()
  assert.equal(c.getSnapshot(), initial)
  assert.equal(initial.open, false)
  c.open()
  assert.equal(c.getSnapshot().selectedId, 'a')
  c.move(-1)
  assert.equal(c.getSnapshot().selectedId, 'b')
  c.move(1)
  assert.equal(c.getSnapshot().selectedId, 'a')
  c.setQuery('beta')
  assert.deepEqual(c.getSnapshot().items.map(row => row.id), ['b'])
  c.select('missing')
  assert.equal(c.getSnapshot().selectedId, 'b')
  c.close()
  assert.equal(c.getSnapshot().query, '')
  assert.deepEqual(c.getSnapshot().items, [])
  assert.ok(Object.isFrozen(c.getSnapshot()) && Object.isFrozen(c.getSnapshot().items))
})

test('pick dismisses before the single official void navigation; it does not create or load histories', () => {
  const { controller: c, calls } = setup()
  c.open(); c.pick('b')
  assert.deepEqual(calls, [{ id: 'b', openAtDispatch: false }])
  assert.equal(c.getSnapshot().open, false)
  c.pick('a')
  assert.equal(calls.length, 1)
})

test('live revalidation refuses removed/archived/missing rows and metadata loading', () => {
  const { controller: c, data, calls } = setup()
  c.open()
  data.workspaces.archivedSessionIds = ['a']
  c.pick('a')
  assert.equal(calls.length, 0)
  assert.equal(c.getSnapshot().selectedId, 'b')
  data.catalog = { ...data.catalog, phase: 'pending' }
  c.pick('b')
  assert.equal(c.getSnapshot().loading, true)
  assert.equal(calls.length, 0)
  data.catalog = catalog(summary('c', 'Fresh', 3))
  c.refresh()
  assert.equal(c.getSnapshot().selectedId, 'c')
})

test('sync navigation failure keeps the prior query/dialog with a short error; later input can retry', () => {
  const { controller: c, fail, calls } = setup()
  c.open(); c.setQuery('beta'); fail(true); c.pick()
  assert.equal(c.getSnapshot().open, true)
  assert.equal(c.getSnapshot().query, 'beta')
  assert.equal(c.getSnapshot().error, 'quick.failed')
  fail(false); c.setQuery('Alpha'); c.pick()
  assert.equal(c.getSnapshot().open, false)
  assert.equal(calls.at(-1).id, 'a')
})

test('subscriber lifecycle, duplicate refresh and disposal never leak view state', () => {
  const { controller: c } = setup()
  let count = 0
  const off = c.subscribe(() => count++)
  c.open()
  const ready = c.getSnapshot(); c.refresh()
  assert.equal(c.getSnapshot(), ready)
  assert.equal(count, 1)
  off(); c.setQuery('a'); assert.equal(count, 1)
  c.dispose(); c.open(); c.pick()
  assert.equal(c.getSnapshot().open, false)
})

test('Desk quick finder reads live metadata and routes the selected Session through the Desk', () => {
  const source = readFileSync(new URL('../../../src/den-apply.mjs', import.meta.url), 'utf8')
  const start = source.indexOf('  const quickOpen = createSessionQuickOpen({')
  const end = source.indexOf('  const openQuick =', start)
  assert.ok(start >= 0 && end > start)
  const data = catalog(summary('a', '计算渐近对称', 2))
  const sessionList = { getSnapshot: () => data }
  const workspaceList = { getSnapshot: () => workspaces }
  const calls = []
  const actions = { hostSelected: () => 'a', routeSession(id) { calls.push(id); return true } }
  const c = new Function('createSessionQuickOpen', 'sessionList', 'workspaceList', 'actions', 't',
    source.slice(start, end) + '\nreturn quickOpen')(createSessionQuickOpen, sessionList, workspaceList, actions, () => '未命名会话')
  c.open()
  assert.equal(c.getSnapshot().error, null)
  c.setQuery('计算渐近')
  assert.deepEqual(c.getSnapshot().items.map(row => row.id), ['a'])
  c.pick()
  assert.deepEqual(calls, ['a'])
  assert.equal(c.getSnapshot().open, false)
})
