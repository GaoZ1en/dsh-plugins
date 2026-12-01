import test from 'node:test'
import assert from 'node:assert/strict'
import { createDenState, denActiveFileSheet, DEN_DEFAULT_BOARD_WIDTH, DEN_STORAGE_KEY } from '../src/den-state.mjs'

const SESSION_V2 = 'dsh.tab.view.v2'
const SESSION_V1 = 'dsh.tab.openSessions.v1'
const WEB_PINS = 'koishi.web.pins.v1'
function fixture(initial = {}, options = {}) {
  const entries = new Map(Object.entries(initial))
  const writes = []
  const reads = []
  let tick = 0
  let readDown = false
  let writeDown = false
  const store = createDenState({
    storage: {
      getItem(key) { reads.push(key); if (readDown) throw Error('read'); return entries.get(key) ?? null },
      setItem(key, value) { if (writeDown) throw Error('write'); writes.push(key); entries.set(key, value) },
    },
    mint: () => `id${++tick}`, defaultDeskName: '工作台',
    validateUrl(value) {
      const url = new URL(value)
      if (url.protocol !== 'https:' || url.username || url.password || url.hostname === 'dsh.local') throw Error('blocked')
      return url.href
    }, ...options,
  })
  return { store, reads, writes, entries, readDown(value) { readDown = value }, writeDown(value) { writeDown = value } }
}
const ready = (sessionIds = ['s1', 's2', 's3'], extra) => ({ ready: true, sessionIds, ...extra })
const desk = (store, id = store.getSnapshot().activeDeskId) => store.getSnapshot().desks.find(desk => desk.id === id)
const board = (store, id) => store.getSnapshot().desks.flatMap(desk => desk.boards).find(board => board.id === id)
const persisted = entries => JSON.parse(entries.get(DEN_STORAGE_KEY))

test('file layout keeps sanitized metadata and reading position, not file bytes or handles', () => {
  const { store, writes, entries } = fixture()
  assert.equal(store.init(ready()), true)
  const start = desk(store).id
  assert.equal(store.insertBoard(start, { kind: 'file', file: { type: 'pdf', name: '../secret.pdf' } }), null)
  assert.equal(store.insertBoard(start, { kind: 'file', file: { type: 'pdf', name: 'README.md' } }), null)
  const source = { kind: 'workspace', sessionId: 's1', path: 'papers/Article.pdf' }
  const pdf = store.insertBoard(start, { kind: 'file', width: .65, file: { type: 'pdf', name: 'Article.pdf', source: { ...source, secret: 'never save' }, handle: {}, bytes: [1, 2], page: 5, zoom: 1.1 } })
  const noteMeta = { type: 'note', name: 'Notes.md', path: '/documents/Notes.md' }
  assert.equal(store.insertBoard(start, { kind: 'file', file: { ...noteMeta, source: { kind: 'workspace', path: '../Notes.md', sessionId: 's1' } } }), null)
  const note = store.insertBoard(start, { kind: 'file', file: { ...noteMeta, text: 'never save' } })
  assert.ok(pdf && note)
  assert.deepEqual(denActiveFileSheet(board(store, pdf)).file, { name: 'Article.pdf', type: 'pdf', source, page: 5, zoom: 1.1 })
  assert.deepEqual(denActiveFileSheet(board(store, note)).file, noteMeta)
  const before = writes.length
  assert.equal(store.updateFile(pdf, { page: -1 }), false)
  assert.equal(store.updateFile(pdf, { zoom: Infinity }), false)
  assert.equal(store.updateFile(note, { page: 1 }), false)
  assert.equal(store.updateFile(pdf, { page: 5, zoom: 1.1 }), true)
  assert.equal(writes.length, before)
  assert.equal(store.updateFile(pdf, { page: 8, source: { kind: 'workspace', sessionId: 's2', path: 'other/Article.pdf' } }), true)
  assert.equal(desk(store).activeBoardId, note)
  assert.equal(desk(store).anchorId, note)
  assert.deepEqual(denActiveFileSheet(board(store, pdf)).file, { name: 'Article.pdf', type: 'pdf', source, page: 8, zoom: 1.1 })
  assert.equal(store.setBoardPinned(pdf, true), true)
  assert.equal(store.closeBoard(pdf), false)
  const dest = store.createDesk('Reading')
  assert.equal(store.moveBoard(pdf, dest), true)
  assert.equal(store.moveBoard(note, dest), true)
  assert.equal(board(store, pdf).width, undefined)
  assert.equal(store.reorderBoard(note, 0), true)
  assert.deepEqual(desk(store, dest).boards.map(b => b.id), [note, pdf])
  assert.doesNotMatch(entries.get(DEN_STORAGE_KEY), /never save|handle|bytes|\.\.\//)
  const restored = fixture(Object.fromEntries(entries)).store
  assert.equal(restored.init(ready(['s2'])), true)
  assert.deepEqual(board(restored, pdf), board(store, pdf))
  assert.deepEqual(board(restored, note), board(store, note))
})

test('initial migration uses the authoritative catalog when available and preserves old keys', () => {
  const initial = {
    [SESSION_V2]: JSON.stringify({ tabs: ['s2', 'missing', 's1', 's1', 'archived'], pinned: ['s1', 'missing'] }),
    [SESSION_V1]: JSON.stringify(['older']),
    [WEB_PINS]: JSON.stringify({ version: 1, initialized: true, pinnedPages: [
      { id: 'web:wiki', title: 'Do not copy', startUrl: 'https://wiki.test/secret' },
      { id: 'web:wiki' }, { id: 'web:docs' },
    ] }),
  }
  const { store, entries, reads, writes } = fixture(initial)
  const pre = store.getSnapshot()
  assert.equal(pre.ready, false)
  assert.equal(desk(store).name, '工作台')
  assert.equal(store.createDesk('Too early'), null)
  assert.equal(store.getSnapshot(), pre)
  assert.deepEqual(reads, [])
  assert.equal(store.init(ready(['s1', 's2', 's3', 'archived'], { archivedSessionIds: ['archived'], activeSessionId: 's3' })), true)
  const active = desk(store)
  assert.deepEqual(active.boards.map(board => board.sessionId), ['s2', 's1', 's3', undefined, undefined])
  assert.equal(active.boards[1].pinned, true)
  assert.equal(active.activeBoardId, active.boards[2].id)
  assert.equal(active.anchorId, active.activeBoardId)
  assert.deepEqual(active.boards[3].sheets, [{ id: active.boards[3].sheetId, pinId: 'web:wiki' }])
  assert.deepEqual(writes, [DEN_STORAGE_KEY])
  for (const [key, value] of Object.entries(initial)) assert.equal(entries.get(key), value)
  const saved = persisted(entries)
  assert.deepEqual(Object.keys(saved), ['version', 'activeDeskId', 'desks'])
  assert.equal(JSON.stringify(saved).includes('/secret'), false)
  store.init(ready(['s1', 's2', 's3'], { legacySessions: ['s3'], legacyPins: ['web:new'] }))
  assert.deepEqual(writes, [DEN_STORAGE_KEY])
})

test('unknown membership keeps valid saved Session IDs through local edits until a real catalog can reconcile', () => {
  const raw = { version: 1, activeDeskId: 'saved', desks: [{ id: 'saved', name: 'Saved', boards: [
    { id: 'keep', kind: 'session', sessionId: 's1' }, { id: 'duplicate', kind: 'session', sessionId: 's1' },
    { id: 'bad', kind: 'session', sessionId: ' padded' }, { id: 'old', kind: 'session', sessionId: 'archived' },
    { id: 'gone', kind: 'session', sessionId: 'deleted' }, { id: 'note', kind: 'file', file: { name: 'Local.md', type: 'note', path: '/docs/Local.md' } },
    { id: 'web', kind: 'web', sheets: [{ id: 'page', url: 'https://example.test/' }] },
  ] }] }
  const { store, entries } = fixture({ [DEN_STORAGE_KEY]: JSON.stringify(raw) })
  assert.ok(store.init({ ready: false, sessionIds: [] }))
  assert.equal(store.sessionConfirmed('s1'), false)
  assert.ok(store.createDesk('Offline work'))
  assert.equal(store.insertBoard('saved', { kind: 'session', sessionId: 's2' }), null)
  assert.deepEqual(persisted(entries).desks[0].boards.map(b => b.id), ['keep', 'old', 'gone', 'note', 'web'])
  assert.equal(denActiveFileSheet(board(store, 'note')).file.path, '/docs/Local.md')
  assert.equal(board(store, 'web').sheets[0].url, 'https://example.test/')
  assert.equal(store.reconcile({ ready: true }), false, 'a missing ID list is not confirmed empty')
  assert.ok(store.reconcile(ready(['s1', 'archived'], { archivedSessionIds: ['archived'] })))
  assert.deepEqual(desk(store, 'saved').boards.map(b => b.id), ['keep', 'note', 'web'])
  assert.equal(store.sessionConfirmed('s1'), true)
  assert.ok(store.reconcile(ready([])))
  assert.deepEqual(desk(store, 'saved').boards.map(b => b.id), ['note', 'web'])
})

test('confirming an unresolved Session notifies its pane without writing the layout', () => {
  const { store, writes } = fixture({ [SESSION_V1]: JSON.stringify(['s1']) })
  store.init({ ready: false })
  assert.equal(desk(store).boards[0].sessionId, 's1')
  const before = writes.length, confirmations = []
  store.subscribe(() => confirmations.push(store.sessionConfirmed('s1')))
  store.reconcile(ready(['s1']))
  store.reconcile({ ready: false })
  assert.equal(store.sessionConfirmed('s1'), true, 'a transient catalog failure need not unmount a confirmed pane')
  store.reconcile(ready(['s1']))
  assert.deepEqual(confirmations, [true])
  assert.equal(writes.length, before)
})

test('an existing blank layout never gets legacy content; v1 Session seeds are fallback only', () => {
  const current = { version: 1, activeDeskId: 'established', desks: [{ id: 'established', name: 'Empty', activeBoardId: null, anchorId: null, boards: [] }] }
  const established = fixture({ [DEN_STORAGE_KEY]: JSON.stringify(current), [SESSION_V1]: JSON.stringify(['s2']) })
  established.store.init(ready())
  assert.deepEqual(established.reads, [DEN_STORAGE_KEY])
  assert.deepEqual(established.writes, [])
  assert.deepEqual(desk(established.store).boards, [])
  const old = fixture({ [SESSION_V2]: '{broken', [SESSION_V1]: JSON.stringify(['s2']) })
  old.store.reconcile(ready())
  assert.deepEqual(desk(old.store).boards.map(item => item.sessionId), ['s2'])
})

test('restore sanitizes layout, rejects cross-desk duplicate sessions and pins, and keeps unavailable terminal boards', () => {
  const raw = { version: 1, activeDeskId: 'bad', desks: [
    { id: 'd1', name: '   ', activeBoardId: 'removed', anchorId: 'bad', boards: [
      { id: 'removed', kind: 'session', sessionId: 'removed', pinned: true },
      { id: 's-board', kind: 'session', sessionId: 's1', pinned: true, width: 77, arbitrary: 'discard' },
      { id: 'web-board', kind: 'web', width: -1, sheetId: 'not-present', sheets: [
        { id: 'pin', pinId: 'web:x', url: 'https://not-persisted.test/' },
        { id: 'unsafe', url: 'javascript:alert(1)' },
        { id: 'ordinary', url: 'https://EXAMPLE.test/one' },
        { id: 'ordinary', url: 'https://discard.test' },
      ] },
      { id: 'term', kind: 'terminal', sessionId: 'missing', terminalId: 't1', shellPath: '/bin/zsh', rawData: 'never save' },
    ] },
    { id: 'd2', name: ' Second ', boards: [
      { id: 'dup-session', kind: 'session', sessionId: 's1' },
      { id: 'dup-pins', kind: 'web', sheets: [{ id: 'dup', pinId: 'web:x' }] },
      { id: 'term-dup', kind: 'terminal', sessionId: 'missing', terminalId: 't1' },
    ] },
    { id: 'd2', name: 'duplicate' }, null,
  ] }
  const { store, entries } = fixture({ [DEN_STORAGE_KEY]: JSON.stringify(raw) })
  store.init(ready())
  assert.equal(desk(store).id, 'd1')
  assert.equal(desk(store).name, '工作台')
  assert.equal(desk(store).activeBoardId, 's-board')
  assert.equal(desk(store).anchorId, 's-board')
  assert.deepEqual(board(store, 's-board'), { id: 's-board', kind: 'session', sessionId: 's1', pinned: true, width: 1 })
  assert.deepEqual(board(store, 'web-board').sheets, [{ id: 'pin', pinId: 'web:x' }, { id: 'unsafe' }, { id: 'ordinary', url: 'https://example.test/one' }])
  assert.equal(board(store, 'web-board').sheetId, 'pin')
  assert.deepEqual(board(store, 'term'), { id: 'term', kind: 'terminal', sessionId: 'missing', terminalId: 't1', shellPath: '/bin/zsh' })
  assert.deepEqual(desk(store, 'd2'), { id: 'd2', name: 'Second', boards: [], activeBoardId: null, anchorId: null })
  assert.equal(JSON.stringify(persisted(entries)).includes('rawData'), false)
})

test('moves and reorders without changing board identity; focus and pan are independent', () => {
  const { store } = fixture()
  store.init(ready())
  assert.equal(DEN_DEFAULT_BOARD_WIDTH, 0.5)
  const first = desk(store).id
  const b1 = store.insertBoard(first, { kind: 'session', sessionId: 's1' })
  const b2 = store.insertBoard(first, { kind: 'session', sessionId: 's2' })
  const b3 = store.insertBoard(first, { kind: 'session', sessionId: 's3' })
  assert.equal(store.focusBoard(b2), true)
  assert.equal(store.panTo(b3), true)
  assert.equal(desk(store).activeBoardId, b2)
  assert.equal(desk(store).anchorId, b3)
  assert.equal(store.resizeBoard(b1, 0.53), true)
  assert.equal(store.resizeBoard(b1, -1), false)
  assert.equal(board(store, b1).width, 0.53)
  let notifications = 0
  const off = store.subscribe(() => { notifications++ })
  const b3Object = board(store, b3)
  assert.equal(store.reorderBoard(b3, -1), true)
  assert.equal(desk(store).boards[0], b3Object)
  assert.equal(store.reorderBoard(b3, 0), true)
  assert.equal(notifications, 1)
  assert.equal(Object.isFrozen(desk(store).boards[0]), true)
  off()
  const target = store.createDesk('  阅读  ')
  assert.equal(store.getSnapshot().activeDeskId, target)
  assert.equal(store.renameDesk(target, ' '), false)
  assert.equal(store.renameDesk(target, '阅读台'), true)
  assert.equal(store.reorderDesk(target, 0), true)
  assert.equal(store.getSnapshot().desks[0].name, '阅读台')
  assert.equal(store.insertBoard(target, { kind: 'session', sessionId: 's1' }), null)
  assert.equal(store.moveBoard(b2, target, 0), true)
  assert.equal(desk(store).activeBoardId, b2)
  assert.equal(desk(store, first).activeBoardId, b1)
  assert.equal(desk(store, first).anchorId, b3)
  assert.equal(store.panTo(b3), false)
  assert.equal(store.setBoardPinned(b2, true), true)
  assert.equal(store.closeBoard(b2), false)
  assert.equal(store.deleteDesk(target, first), true)
  assert.deepEqual(desk(store).boards.map(item => item.id), [b3, b1, b2])
  assert.equal(board(store, b2).pinned, true)
  assert.equal(store.deleteDesk(first, target), false)
  assert.equal(store.setBoardPinned(b2, false), true)
  assert.equal(store.closeBoard(b2), true)
  assert.equal(store.focusBoard(b3), true)
  assert.equal(store.closeBoard(b3), true)
  assert.equal(desk(store).activeBoardId, b1)
  assert.equal(desk(store).anchorId, b1)
})

test('Desk names are not truncated on rename or on reload', () => {
  const f = fixture()
  f.store.init(ready())
  const name = '完整名称 '.repeat(32).trim() + ' – final'
  const id = f.store.createDesk('Short')
  assert.ok(f.store.renameDesk(id, name))
  assert.equal(desk(f.store, id).name, name)
  const restored = fixture(Object.fromEntries(f.entries)).store
  restored.init(ready())
  assert.equal(desk(restored, id).name, name)
})

test('reordering an inactive Desk persists its tab order without switching the active Desk', () => {
  const { store, entries } = fixture()
  store.init(ready())
  const first = desk(store).id
  const second = store.createDesk('Second')
  const third = store.createDesk('Third')
  store.selectDesk(second)
  assert.equal(store.reorderDesk(third, 0), true)
  assert.equal(store.getSnapshot().activeDeskId, second)
  assert.deepEqual(store.getSnapshot().desks.map(item => item.id), [third, first, second])
  const restored = fixture(Object.fromEntries(entries)).store
  restored.init(ready())
  assert.equal(restored.getSnapshot().activeDeskId, second)
  assert.deepEqual(restored.getSnapshot().desks.map(item => item.id), [third, first, second])
})

test('sheet transfer is atomic, keeps exact pin and carrier identities, and survives restore', () => {
  const { store, entries, writes } = fixture()
  store.init(ready())
  const source = desk(store).id
  const destination = store.createDesk('Destination')
  const existing = store.insertBoard(destination, { kind: 'session', sessionId: 's2' })
  const web = store.insertBoard(source, { kind: 'web', width: 0.83, sheetId: 'pin-seed', sheets: [
    { url: 'https://one.test/' },
    { id: 'pin-seed', pinId: 'web:fixed' },
    { carrierId: 'web:retained-carrier', url: 'https://other.test/' },
  ] })
  store.focusBoard(web)
  const webBefore = board(store, web)
  const [one, pinned, other] = webBefore.sheets
  const snapshots = []
  const off = store.subscribe(() => snapshots.push(store.getSnapshot()))
  const count = writes.length
  const moved = store.transferActiveItem(web, destination)
  assert.ok(moved && moved !== web)
  assert.equal(writes.length, count + 1)
  assert.equal(snapshots.length, 1)
  const d = desk(store, destination)
  assert.deepEqual(d.boards.map(board => board.id), [existing, moved])
  assert.equal(d.activeBoardId, existing)
  assert.equal(d.anchorId, existing)
  assert.equal(store.getSnapshot().activeDeskId, source)
  assert.equal(desk(store).activeBoardId, web)
  assert.equal(desk(store).anchorId, web)
  assert.equal(board(store, web).sheetId, other.id)
  assert.deepEqual(board(store, web).sheets, [one, other])
  assert.equal(board(store, moved).sheets[0], pinned)
  assert.equal(board(store, moved).sheetId, pinned.id)
  assert.equal(board(store, web).width, 0.83, 'the remaining source board keeps its width')
  assert.equal(board(store, moved).width, undefined, 'the moved Sheet uses default width')
  assert.equal(store.transferActiveItem(moved, destination), null)
  assert.equal(store.transferActiveItem(web, 'missing'), null)
  assert.equal(store.transferActiveItem('missing', destination), null)
  assert.equal(snapshots.length, 1)
  off()
  const movedOther = store.transferActiveItem(web, destination)
  assert.equal(board(store, movedOther).sheets[0], other)
  assert.equal(board(store, web).sheetId, one.id)
  const restored = fixture(Object.fromEntries(entries)).store
  restored.init(ready())
  assert.deepEqual(restored.getSnapshot(), store.getSnapshot())
})

test('whole-board transfer keeps locked Session and terminal identities; mint failure cannot remove a Sheet', () => {
  let permitMint = true
  let next = 0
  const { store, writes } = fixture({}, { mint: () => permitMint ? `id${++next}` : null })
  store.init(ready())
  const source = desk(store).id
  const destination = store.createDesk('Destination')
  const session = store.insertBoard(source, { kind: 'session', sessionId: 's1', width: 0.7, pinned: true })
  const terminal = store.insertBoard(source, { kind: 'terminal', sessionId: 's1', terminalId: 'pty', shellPath: '/bin/zsh', pinned: true })
  const s = board(store, session), t = board(store, terminal)
  store.focusBoard(session)
  assert.equal(store.transferActiveItem(session, destination), session)
  assert.equal(desk(store).activeBoardId, terminal)
  assert.equal(store.transferActiveItem(terminal, destination), terminal)
  assert.equal(desk(store).activeBoardId, null)
  assert.equal(desk(store).anchorId, null)
  const { width: _width, ...movedSession } = s
  assert.deepEqual(board(store, session), movedSession)
  assert.equal(board(store, terminal), t)
  const single = store.insertBoard(source, { kind: 'web', width: 0.8, sheets: [{ pinId: 'web:single-pin' }] })
  const web = store.insertBoard(source, { kind: 'web', sheets: [{}, { pinId: 'web:multi-pin' }] })
  const singleBefore = board(store, single)
  permitMint = false
  assert.equal(store.transferActiveItem(single, destination), single)
  assert.equal(board(store, single).width, undefined)
  assert.equal(board(store, single).sheets[0], singleBefore.sheets[0])
  assert.equal(board(store, single).sheetId, singleBefore.sheetId)
  const before = store.getSnapshot()
  const count = writes.length
  assert.equal(store.transferActiveItem(web, destination), null)
  assert.equal(store.getSnapshot(), before)
  assert.equal(writes.length, count)
})

test('ready catalog alone removes unavailable Sessions, not terminal handles', () => {
  const { store } = fixture()
  store.init(ready())
  const id = desk(store).id
  const a = store.insertBoard(id, { kind: 'session', sessionId: 's1', pinned: true })
  const b = store.insertBoard(id, { kind: 'session', sessionId: 's2' })
  const t = store.insertBoard(id, { kind: 'terminal', sessionId: 's1' })
  assert.equal(store.updateTerminal(t, { terminalId: 'term-a', shellPath: '/bin/bash' }), true)
  assert.equal(store.insertBoard(id, { kind: 'terminal', sessionId: 's1', terminalId: 'term-a' }), null)
  assert.equal(store.focusBoard(a), true)
  assert.equal(store.reconcile({ ready: false, sessionIds: [] }), false)
  assert.equal(desk(store).activeBoardId, a)
  store.reconcile(ready(new Set(['s1', 's2']), { archivedSessionIds: new Set(['s1']) }))
  assert.deepEqual(desk(store).boards.map(item => item.id), [b, t])
  assert.equal(desk(store).activeBoardId, b)
  assert.equal(store.updateTerminal(t, { terminalId: null, shellPath: null }), true)
  assert.deepEqual(board(store, t), { id: t, kind: 'terminal', sessionId: 's1', terminalId: null })
  assert.equal(store.closeBoard(t), true)
})

test('ordinary source URL is explicit, pins store references only, and sheets close by nearest neighbor', () => {
  const { store, entries } = fixture()
  store.init(ready())
  const one = desk(store).id
  const w = store.insertBoard(one, { kind: 'web' })
  const blank = board(store, w).sheetId
  assert.deepEqual(board(store, w).sheets, [{ id: blank }])
  assert.equal(store.updateSheet(w, blank, { url: 'https://EXAMPLE.test' }), true)
  assert.equal(store.updateSheet(w, blank, { url: 'https://dsh.local/private' }), false)
  const pin = store.insertSheet(w, { pinId: 'web:one', url: 'https://not-copied.test' }, 0)
  assert.deepEqual(board(store, w).sheets[0], { id: pin, pinId: 'web:one' })
  assert.equal(store.closeBoard(w), false)
  assert.equal(store.closeSheet(w, pin), false)
  const two = store.createDesk('2')
  assert.equal(store.insertBoard(two, { kind: 'web', sheets: [{ pinId: 'web:one' }] }), null)
  const w2 = store.insertBoard(two, { kind: 'web', sheets: [{ url: 'https://safe.test' }] })
  assert.equal(store.updateSheet(w2, board(store, w2).sheetId, { pinId: 'web:one' }), false)
  assert.equal(store.updateSheet(w, pin, { pinId: null, url: 'https://unpin.test' }), true)
  assert.equal(store.selectSheet(w, pin), true)
  assert.equal(store.closeSheet(w, pin), true)
  assert.equal(board(store, w).sheetId, blank)
  assert.equal(JSON.stringify(persisted(entries)).includes('not-copied'), false)
  assert.equal(store.closeSheet(w, blank), true)
  assert.equal(board(store, w), undefined)
})

test('unpinning can keep a live carrier ID, while all effective carrier IDs are globally unique', () => {
  const { store, entries } = fixture()
  store.init(ready())
  const first = desk(store).id
  const w = store.insertBoard(first, { kind: 'web', sheets: [{ pinId: 'web:pin' }] })
  const sheetId = board(store, w).sheetId
  const second = store.createDesk('Other')
  assert.equal(store.insertBoard(second, { kind: 'web', sheets: [{ carrierId: 'web:pin' }] }), null)
  assert.equal(store.updateSheet(w, sheetId, { pinId: null, carrierId: 'web:pin', url: 'https://explicit.test' }), true)
  assert.deepEqual(board(store, w).sheets[0], { id: sheetId, carrierId: 'web:pin', url: 'https://explicit.test/' })
  assert.equal(store.insertSheet(w, { pinId: 'web:pin' }), null)
  assert.equal(store.insertSheet(w, { carrierId: 'web:invalid id' }), null)
  const other = store.insertBoard(second, { kind: 'web' })
  const otherSheet = board(store, other).sheetId
  assert.equal(store.updateSheet(w, sheetId, { carrierId: `web:sheet:${otherSheet}` }), false)
  assert.equal(store.updateSheet(w, sheetId, { pinId: `web:sheet:${otherSheet}` }), false)
  const restored = fixture({ [DEN_STORAGE_KEY]: entries.get(DEN_STORAGE_KEY) })
  restored.store.init(ready())
  assert.deepEqual(board(restored.store, w).sheets[0], { id: sheetId, carrierId: 'web:pin', url: 'https://explicit.test/' })
  assert.equal(store.updateSheet(w, sheetId, { pinId: 'web:pin', url: 'https://discard.test' }), true)
  assert.deepEqual(board(store, w).sheets[0], { id: sheetId, pinId: 'web:pin' })
})

test('write failure keeps local mutations usable without touching the durable record', () => {
  const { store, entries, writeDown } = fixture()
  store.init(ready(['s1'], { legacySessions: ['s1'] }))
  const before = entries.get(DEN_STORAGE_KEY)
  writeDown(true)
  assert.equal(store.renameDesk(desk(store).id, 'unsaved'), true)
  assert.equal(desk(store).name, 'unsaved')
  assert.equal(store.getSnapshot().storageError, 'storageFailed')
  assert.equal(entries.get(DEN_STORAGE_KEY), before)
  store.reconcile(ready([]))
  assert.deepEqual(desk(store).boards, [])
  assert.equal(entries.get(DEN_STORAGE_KEY), before)
  writeDown(false)
  assert.equal(store.renameDesk(desk(store).id, 'saved'), true)
  assert.equal(store.getSnapshot().storageError, null)
  assert.deepEqual(persisted(entries).desks[0].boards, [])
})

test('Retry after a temporary storage read failure recovers the old Desk alongside new work', () => {
  const raw = JSON.stringify({ version: 1, activeDeskId: 'old', desks: [{ id: 'old', name: 'Research', boards: [] }] })
  const { store, entries, readDown } = fixture({ [DEN_STORAGE_KEY]: raw })
  readDown(true); store.init(ready())
  assert.equal(store.retryStorage(), false)
  const temporary = store.createDesk('Notes')
  assert.ok(temporary)
  readDown(false)
  assert.equal(store.retryStorage(), true)
  assert.equal(store.getSnapshot().activeDeskId, temporary)
  assert.deepEqual(persisted(entries).desks.map(d => d.name), ['Research', 'Notes'])
  assert.equal(store.renameDesk('old', 'Reading'), true)
  assert.equal(persisted(entries).desks[0].name, 'Reading')
})

test('unreadable and future-schema values never get silently replaced', () => {
  const raw = JSON.stringify({ version: 2, unknown: true })
  const future = fixture({ [DEN_STORAGE_KEY]: raw })
  assert.equal(future.store.init(ready()), true)
  assert.equal(future.store.getSnapshot().storageError, 'invalidStorage')
  assert.ok(future.store.createDesk('new'))
  assert.equal(future.entries.get(DEN_STORAGE_KEY), raw)
  const unreadable = fixture({ [DEN_STORAGE_KEY]: raw })
  unreadable.readDown(true)
  unreadable.store.init(ready())
  unreadable.readDown(false)
  assert.ok(unreadable.store.createDesk('new'))
  assert.equal(unreadable.entries.get(DEN_STORAGE_KEY), raw)
  const corrupt = fixture({ [DEN_STORAGE_KEY]: '{bad' })
  corrupt.store.init(ready())
  assert.equal(corrupt.store.getSnapshot().storageError, 'invalidStorage')
  assert.deepEqual(corrupt.writes, [])
  assert.equal(corrupt.store.renameDesk(desk(corrupt.store).id, 'Recovered'), true)
  assert.equal(persisted(corrupt.entries).desks[0].name, 'Recovered')
})
