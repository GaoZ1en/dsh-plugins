import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveWebInput } from '../src/core.mjs'
import { denLauncherRows } from '../src/den-launcher-model.mjs'

function denLauncherFixture(overrides = {}) {
  const sessions = [
    { id: 's1', title: '量子引力笔记', updatedAt: 1 },
    { id: 's2', title: 'Metadata draft', cwd: '/math', updatedAt: 2 },
    { id: 's3', title: 'Other Desk', cwd: '/code', updatedAt: 50 },
    { id: 'archived', title: 'Hidden metadata', updatedAt: 700 },
    { id: 'child', title: 'Hidden metadata', origin: 'subagent', updatedAt: 100 },
    { id: 'blank', title: '', blank: true, cwd: '/math', updatedAt: 90 },
    { id: 'orphan', title: 'Outside a listed workspace', cwd: '/elsewhere', updatedAt: 60 },
    { id: 'removed', title: 'Removed metadata', removed: true, updatedAt: 80 },
  ]
  const catalog = { phase: 'ready', ids: sessions.map(row => row.id), byId: Object.fromEntries(sessions.map(row => [row.id, row])) }
  const workspaces = { items: [
    { workspaceId: 'wm', title: 'Physics', path: '/research/math', sessionIds: ['s1', 's2', 'archived', 'child', 'blank', 'removed'] },
    { workspaceId: 'wc', path: '/projects/Code/', sessionIds: ['s3'] },
    { workspaceId: 'wf', title: 'Faraway', path: '/other', sessionIds: [] },
  ], archivedSessionIds: ['archived'] }
  const desk = { id: 'current', activeBoardId: 'b1', boards: [
    { id: 'b1', kind: 'session', sessionId: 's1' }, { id: 'bweb', kind: 'web' },
  ] }
  return { catalog, workspaces, desk, terminalAvailable: true, mode: 'home', t: key => key,
    indexes: new Map(), workspaceOrder: { ids: ['wc', 'genuinely-stale', 'wm'] }, ...overrides }
}

const values = rows => rows.map(row => row.value)

test('Home starts with three actions and limits recents to visible live Sessions in current Desk workspaces', () => {
  const input = denLauncherFixture()
  const more = Array.from({ length: 8 }, (_, index) => ({ id: `recent-${index}`, title: `Recent ${index}`, updatedAt: 10 + index }))
  for (const row of more) { input.catalog.ids.push(row.id); input.catalog.byId[row.id] = row; input.workspaces.items[0].sessionIds.push(row.id) }
  const rows = denLauncherRows(input)
  assert.deepEqual(rows.slice(0, 3).map(({ id }) => id), ['action:workspace', 'action:web', 'action:terminal'])
  assert.deepEqual(rows.slice(0, 2).map(({ next }) => next), ['workspace', 'web'])
  assert.deepEqual(values(rows.slice(3)), ['recent-7', 'recent-6', 'recent-5', 'recent-4', 'recent-3', 'recent-2'])
  const limited = denLauncherFixture()
  assert.deepEqual(values(denLauncherRows(limited).slice(3)), ['s2', 's1'])
  const withoutSessionBoard = { ...limited, desk: { activeBoardId: 'term', boards: [{ id: 'term', kind: 'terminal', sessionId: 's3' }] } }
  assert.deepEqual(values(denLauncherRows(withoutSessionBoard).slice(3)), ['s3'])
})

test('the fourth home row opens an explicitly available file picker, not arbitrary search input', () => {
  const input = denLauncherFixture({ fileAvailable: true })
  const rows = denLauncherRows(input)
  assert.deepEqual(rows[3], { id: 'action:file', kind: 'file', title: 'launcherOpenFile' })
  assert.deepEqual(values(rows.slice(4)), ['s2', 's1'])
  assert.equal(denLauncherRows({ ...input, fileAvailable: false }).some(row => row.kind === 'file'), false)
  assert.equal(denLauncherRows({ ...input, query: 'anything.pdf' }).some(row => row.kind === 'file'), false)
  assert.equal(denLauncherRows({ ...input, mode: 'workspace' }).some(row => row.kind === 'file'), false)
})

test('a file board offers an explicit in-board destination and a separate new board', () => {
  const t = key => ({ launcherOpenFile: '打开文件', launcherOpenFileHere: '在此栏打开文件', launcherOpenFileNewBoard: '在新栏打开文件' })[key] ?? key
  const input = denLauncherFixture({ fileAvailable: true, t })
  const desk = { ...input.desk, activeBoardId: 'files', boards: [...input.desk.boards, { id: 'files', kind: 'file' }] }
  const defaultRows = [['打开文件', undefined], ['在新栏打开文件', null]]
  const project = rows => rows.filter(row => row.kind === 'file').map(row => [row.title, row.fileBoardId])
  assert.deepEqual(project(denLauncherRows({ ...input, desk })), defaultRows)
  assert.deepEqual(project(denLauncherRows({ ...input, desk, query: '打开文件' })), defaultRows)
  for (const target of ['files', 'bweb']) {
    assert.deepEqual(project(denLauncherRows({ ...input, desk, fileBoardId: target, mode: 'file' })),
      [['在此栏打开文件', target], ['在新栏打开文件', null]])
  }
  assert.deepEqual(project(denLauncherRows({ ...input, desk, query: 'example.pdf' })), [])
  assert.deepEqual(project(denLauncherRows({ ...input, desk, fileBoardId: 'missing', mode: 'file' })), [])
})

test('the Web launcher honors explicit destination and offers a standalone override beside a PDF', () => {
  const input = denLauncherFixture(), file = { name: 'Paper.pdf', type: 'pdf' }
  const desk = { activeBoardId: 'pdf', boards: [{ id: 'pdf', kind: 'file', fileId: 'paper', files: [{ id: 'paper', file }] }] }
  const options = { ...input, desk, mode: 'web', query: 'example.com', resolveWeb: () => 'https://example.com/' }
  const project = rows => rows.map(row => [row.title, row.webBoardId])
  assert.deepEqual(project(denLauncherRows(options)), [['launcherOpenWebHere', undefined], ['launcherOpenWebNewBoard', null]])
  assert.deepEqual(project(denLauncherRows({ ...options, webBoardId: 'note' })), [['launcherOpenWebHere', 'note']])
  assert.deepEqual(project(denLauncherRows({ ...options, desk: null })), [['launcherOpenAddress', undefined]])
})

test('Home does not fabricate local recents or fall back to unrelated session or same cwd', () => {
  const input = denLauncherFixture({ hostSelected: 's3' })
  for (const desk of [null, { boards: [{ kind: 'web', id: 'w' }] }, { boards: [{ kind: 'session', sessionId: 'missing' }] }]) {
    const rows = denLauncherRows({ ...input, desk })
    assert.equal(rows.length, 3)
    assert.equal(rows[2].next, 'terminal')
  }
  const desk = { activeBoardId: 'x', boards: [{ id: 'x', kind: 'session', sessionId: 'orphan' }] }
  const rows = denLauncherRows({ ...input, desk })
  assert.equal(rows.length, 3)
  assert.equal(rows[2].value, 'orphan')
})

test('Typed Home searches titles/workspace metadata globally and never reads message contents', () => {
  const input = denLauncherFixture()
  Object.defineProperty(input.catalog.byId.s3, 'messages', { get() { assert.fail('metadata picker must never read messages') } })
  assert.deepEqual(values(denLauncherRows({ ...input, query: 'Other Desk' })), ['s3'])
  assert.deepEqual(values(denLauncherRows({ ...input, query: 'physics' })), ['s1', 's2'])
  assert.deepEqual(values(denLauncherRows({ ...input, query: 'liangziyínli' })), [])
  assert.deepEqual(values(denLauncherRows({ ...input, query: 'liangz yinli' })), ['s1'])
  assert.deepEqual(values(denLauncherRows({ ...input, query: 'Hidden' })), [])
  assert.deepEqual(values(denLauncherRows({ ...input, query: 'Other Desk', catalog: { ...input.catalog, phase: 'loading' } })), [])
})

test('Workspace mode honors saved order and searches exact host workspace metadata', () => {
  const input = denLauncherFixture({ mode: 'workspace' })
  const rows = denLauncherRows(input)
  assert.deepEqual(values(rows), ['wc', 'wm', 'wf'])
  assert.deepEqual(rows[0], { id: 'workspace:wc', kind: 'workspace', title: 'Code', detail: '/projects/Code/', value: 'wc' })
  assert.deepEqual(values(denLauncherRows({ ...input, query: 'PHYSICS /research' })), ['wm'])
  assert.deepEqual(values(denLauncherRows({ ...input, query: 'genuinely-stale' })), [])
  assert.deepEqual(values(denLauncherRows({ ...input, workspaceOrder: null })), ['wm', 'wc', 'wf'])
  assert.deepEqual(values(denLauncherRows({ ...input, workspaces: { items: [] } })), [])
})

test('Home prioritizes eligible focused or sole local terminal targets, never a different Desk', () => {
  const input = denLauncherFixture({ hostSelected: 's3' })
  assert.deepEqual(denLauncherRows(input)[2], { id: 'action:terminal', kind: 'terminal', title: 'terminal', detail: 'Physics', value: 's1' })
  const { desk } = input
  const webFocused = { ...desk, activeBoardId: 'bweb' }
  assert.equal(denLauncherRows({ ...input, desk: webFocused })[2].value, 's1')
  const twoLocals = { ...webFocused, boards: [...desk.boards, { id: 'b2', kind: 'session', sessionId: 's2' }] }
  assert.equal(denLauncherRows({ ...input, desk: twoLocals })[2].next, 'terminal')
  assert.equal(denLauncherRows({ ...input, desk: twoLocals, canOpenTerminal: id => id !== 's1' })[2].value, 's2')
  assert.equal(denLauncherRows({ ...input, canOpenTerminal: id => id === 's3' })[2].next, 'terminal')
  assert.equal(denLauncherRows({ ...input, terminalAvailable: false })[2].disabled, true)
})

test('Terminal picker projects exact eligible Session IDs and applies optional candidate authorization', () => {
  const input = denLauncherFixture({ mode: 'terminal' })
  input.catalog.ids.push('stale', 'alias', 'web:fake')
  input.catalog.byId.alias = { id: 's1', title: 'Wrong' }
  input.catalog.byId['web:fake'] = { id: 'web:fake', title: 'Not a Session' }
  const authorized = id => id === 's1' || id === 'blank'
  const rows = denLauncherRows({ ...input, canOpenTerminal: authorized })
  assert.deepEqual(values(rows), ['s1', 'blank'])
  assert.ok(rows.every(row => row.kind === 'terminal'))
  assert.deepEqual(values(denLauncherRows({ ...input, canOpenTerminal: authorized, query: 'Physics' })), ['s1', 'blank'])
  assert.deepEqual(values(denLauncherRows({ ...input, query: 'Hidden' })), [])
  assert.deepEqual(values(denLauncherRows({ ...input, canOpenTerminal() { throw Error('unavailable') } })), [])
  assert.deepEqual(values(denLauncherRows({ ...input, catalog: { ...input.catalog, phase: 'loading' } })), [])
  assert.deepEqual(values(denLauncherRows({ ...input, terminalAvailable: false })), [])
  for (const id of ['archived', 'child', 'removed', 'stale', 'alias', 'web:fake']) {
    assert.ok(!values(denLauncherRows(input)).includes(id), id)
  }
})

test('Address-like clipboard text yields one leading URL action without navigation; prose and prefixes do not', () => {
  const input = denLauncherFixture()
  input.catalog.byId.s3.title = 'https://example.org/chat'
  const calls = []
  const query = '  https://example.org/chat\n'
  const resolveWeb = text => { calls.push(text); return resolveWebInput(text) }
  const rows = denLauncherRows({ ...input, query, resolveWeb })
  assert.deepEqual(calls, ['https://example.org/chat'])
  assert.deepEqual(rows.map(row => row.kind), ['web', 'session'])
  assert.deepEqual(rows[0], { id: 'web:input', kind: 'web', title: 'launcherOpenAddress', detail: 'https://example.org/chat', value: 'https://example.org/chat' })
  for (const value of ['example.com/a', 'localhost:3030', '[::1]:3030', '例子.测试/页', '//example.com']) {
    assert.equal(denLauncherRows({ ...input, query: value, resolveWeb })[0]?.kind, 'web', value)
  }
  for (const value of ['quantum gravity', 'https', 'https:', 'https:/', 'ht:3', 'localhost:', 'example.', './example.com', 'https://example.org/a and then notes', 'first\nhttps://example.org', 'site:example.org']) {
    const before = calls.length
    assert.ok(!denLauncherRows({ ...input, query: value, resolveWeb }).some(row => row.kind === 'web'), value)
    assert.equal(calls.length, before, value)
  }
})

test('Web mode delegates exact text, search preference, and protected or invalid address policy', () => {
  const forbidden = 'http://127.0.0.1:61920'
  const calls = []
  const input = denLauncherFixture({ mode: 'web', resolveWeb: value => { calls.push(value); return resolveWebInput(value, 'bing', [forbidden]) } })
  const result = denLauncherRows({ ...input, query: ' site:example.org λ & gravity ' })
  assert.deepEqual(result, [{ id: 'web:input', kind: 'web', title: 'launcherSearchWeb', detail: 'site:example.org λ & gravity', value: 'site:example.org λ & gravity' }])
  assert.deepEqual(calls, ['site:example.org λ & gravity'])
  const safe = denLauncherRows({ ...input, query: 'custom:3000' })[0]
  assert.equal(safe.title, 'launcherOpenAddress')
  assert.equal(safe.detail, 'https://custom:3000/')
  for (const query of ['', 'https://', 'https://user:pass@example.org', 'javascript:alert(1)', 'file:///etc/passwd', `${forbidden}/secret`]) {
    assert.equal(denLauncherRows({ ...input, query }).length, 0, query)
    assert.ok(!denLauncherRows({ ...input, mode: 'home', query }).some(row => row.kind === 'web'), query)
  }
  assert.deepEqual(denLauncherRows({ ...input, query: 'https://example.org', resolveWeb: undefined }), [])
  assert.deepEqual(denLauncherRows({ ...input, query: 'https://example.org', resolveWeb: () => 'file:///tmp' }), [])
})
