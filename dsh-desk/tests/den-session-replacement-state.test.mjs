import test from 'node:test'
import assert from 'node:assert/strict'
import { createDenState, DEN_STORAGE_KEY } from '../src/den-state.mjs'

const catalog = {
  ready: true,
  sessionIds: ['source', 'next', 'other', 'elsewhere', 'archived', ' padded', 'bad\nID', 'x'.repeat(513)],
  archivedSessionIds: ['archived'],
}

function fixture() {
  const writes = []
  let saved = null
  let denyWrite = false
  let sequence = 0
  const storage = {
    getItem: key => key === DEN_STORAGE_KEY ? saved : null,
    setItem(key, value) {
      if (denyWrite) throw Error('quota')
      assert.equal(key, DEN_STORAGE_KEY)
      saved = value
      writes.push(value)
    },
  }
  const store = createDenState({ storage, mint: () => `id${++sequence}` })
  return {
    store, writes, saved: () => saved,
    denyWrite(value) { denyWrite = value },
    refresh() {
      const restored = createDenState({ storage })
      assert.equal(restored.init(catalog), true)
      return restored.getSnapshot()
    },
  }
}

function insertSession(store, deskId, sessionId, props) {
  const id = store.insertBoard(deskId, { kind: 'session', sessionId, ...props })
  assert.ok(id)
  return id
}

function layout(snapshot) {
  const { ready: _ready, storageError: _error, ...state } = snapshot
  return state
}

test('replacement changes only the Session binding in one publication and survives refresh', () => {
  const f = fixture(), { store, writes } = f
  assert.equal(store.init(catalog), true)
  const first = store.getSnapshot().activeDeskId
  const left = insertSession(store, first, 'other')
  const source = insertSession(store, first, 'source', { width: 0.73, pinned: true })
  // A terminal referencing the target Session is not another Session board.
  assert.ok(store.insertBoard(first, { kind: 'terminal', sessionId: 'next', terminalId: 'pty' }))
  assert.equal(store.focusBoard(source), true)
  assert.equal(store.panTo(left), true)
  const second = store.createDesk('Second')
  assert.ok(second)
  insertSession(store, second, 'elsewhere')

  const before = store.getSnapshot()
  const expected = structuredClone(before)
  expected.desks[0].boards[1].sessionId = 'next'
  const publications = []
  store.subscribe(() => publications.push([store.getSnapshot(), f.saved()]))
  const count = writes.length
  assert.equal(store.replaceSessionBoard(source, 'source', 'next'), true)
  assert.deepEqual(store.getSnapshot(), expected)
  assert.equal(writes.length, count + 1)
  assert.deepEqual(publications, [[expected, writes.at(-1)]], 'the subscriber sees the persisted binding')
  assert.deepEqual(JSON.parse(writes.at(-1)), layout(expected))
  assert.deepEqual(f.refresh(), expected)
  assert.equal(writes.length, count + 1, 'refresh needs no fixup write')
})

test('a stale expected Session cannot replace a board whose binding has already changed', () => {
  const { store, writes } = fixture()
  store.init(catalog)
  const source = insertSession(store, store.getSnapshot().activeDeskId, 'source')
  assert.equal(store.replaceSessionBoard(source, 'source', 'next'), true)
  const before = store.getSnapshot()
  const count = writes.length
  assert.equal(store.replaceSessionBoard(source, 'source', 'other'), false)
  assert.equal(store.getSnapshot(), before)
  assert.equal(writes.length, count)
})

test('unready, invalid, unavailable, non-Session, and duplicate replacements are refused without writing', () => {
  const { store, writes } = fixture()
  const unready = store.getSnapshot()
  assert.equal(store.replaceSessionBoard('id1', 'source', 'next'), false)
  assert.equal(store.getSnapshot(), unready)
  assert.equal(writes.length, 0)

  store.init(catalog)
  const first = store.getSnapshot().activeDeskId
  const source = insertSession(store, first, 'source')
  insertSession(store, first, 'other')
  const terminal = store.insertBoard(first, { kind: 'terminal', sessionId: 'source' })
  assert.ok(terminal)
  const second = store.createDesk('Second')
  assert.ok(second)
  insertSession(store, second, 'elsewhere')
  const before = store.getSnapshot()
  const count = writes.length
  let notifications = 0
  store.subscribe(() => notifications++)

  for (const [boardId, expected, next] of [
    [source, 'source', 'other'], [source, 'source', 'elsewhere'], [source, 'source', 'source'],
    [source, 'source', 'missing'], [source, 'source', 'archived'], [source, 'archived', 'next'],
    [source, 'source', ''], [source, 'source', ' padded'], [source, 'source', 'bad\nID'],
    [source, 'source', 'x'.repeat(513)], [source, 'source', null], [source, undefined, 'next'],
    ['missing-board', 'source', 'next'], [null, 'source', 'next'], [terminal, 'source', 'next'],
  ]) {
    assert.equal(store.replaceSessionBoard(boardId, expected, next), false, JSON.stringify([boardId, expected, next]))
  }
  assert.equal(store.getSnapshot(), before)
  assert.equal(writes.length, count)
  assert.equal(notifications, 0)
})

test('a denied write retains the in-memory replacement and reports that it is not yet saved', () => {
  const f = fixture(), { store, writes } = f
  store.init(catalog)
  const source = insertSession(store, store.getSnapshot().activeDeskId, 'source')
  const before = store.getSnapshot(), saved = f.saved(), count = writes.length
  const publications = []
  store.subscribe(() => publications.push(store.getSnapshot()))

  f.denyWrite(true)
  assert.equal(store.replaceSessionBoard(source, 'source', 'next'), true)
  const after = store.getSnapshot()
  assert.equal(after.desks[0].boards[0].sessionId, 'next')
  assert.equal(after.storageError, 'storageFailed')
  assert.deepEqual(publications, [after])
  assert.equal(f.saved(), saved)
  assert.equal(writes.length, count)
  assert.deepEqual(f.refresh(), before)

  assert.equal(store.replaceSessionBoard(source, 'source', 'other'), false, 'old binding is stale even before retry')
  f.denyWrite(false)
  assert.equal(store.retryStorage(), true)
  assert.equal(store.getSnapshot().storageError, null)
  assert.equal(f.refresh().desks[0].boards[0].sessionId, 'next')
})
