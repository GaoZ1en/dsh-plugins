import assert from 'node:assert/strict'
import test from 'node:test'
import { createDenNotePositionStore } from '../src/den-note-position-store.mjs'
import { denCaptureNotePosition, denPrepareNotePosition, denRestoreNotePosition } from '../src/den-note-position.mjs'

const text = '# Overview\n\n# A title that must not be serialized\n\nFormula $x$.\n'

function storageFixture() {
  const data = new Map()
  return { data, getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) }
}

test('only anonymous board identifiers and position numbers cross a remount', () => {
  const storage = storageFixture()
  const first = createDenNotePositionStore(storage)
  const record = denCaptureNotePosition(denPrepareNotePosition(text), { topLine: 5, rowOffset: 7, caret: 52 })
  assert.equal(first.set('board1', { ...record, path: '/never/save/this', note: text, lease: 'no-capability' }), true)
  assert.equal(first.set('board1', record), false)
  const [serialized] = storage.data.values()
  assert.doesNotMatch(serialized, /Overview|Formula|never\/save|no-capability|lease/)
  const mounted = createDenNotePositionStore(storage)
  assert.deepEqual(denRestoreNotePosition(denPrepareNotePosition(text), mounted.get('board1')),
    { topLine: 5, rowOffset: 7, caret: 52, exact: true })
  assert.equal(mounted.get('same-name-other-board'), null)
  mounted.prune([])
  assert.equal(createDenNotePositionStore(storage).get('board1'), null)
})

test('an unsaved Sheet viewport survives a switch without replacing its durable position', () => {
  const storage = storageFixture(), store = createDenNotePositionStore(storage)
  const model = denPrepareNotePosition(text)
  const saved = denCaptureNotePosition(model, { topLine: 2 })
  const draft = denCaptureNotePosition(denPrepareNotePosition(text + 'Draft'), { topLine: 5, caret: 63 })
  store.set('note', saved)
  assert.equal(store.remember('note', draft), true)
  assert.deepEqual(store.get('note'), draft)
  assert.deepEqual(createDenNotePositionStore(storage).get('note'), saved)
  store.set('note', saved)
  assert.deepEqual(store.get('note'), saved)
  store.remember('note', draft)
  store.prune([])
  assert.equal(store.get('note'), null)
})

test('opening more notes does not evict reading positions of Sheets still on the Desk', () => {
  const storage = storageFixture(), store = createDenNotePositionStore(storage)
  const position = denCaptureNotePosition(denPrepareNotePosition(text), { topLine: 5 })
  const ids = Array.from({ length: 150 }, (_, i) => `note-${i}`)
  for (const id of ids) store.set(id, position)
  store.prune(ids.slice(0, -1))
  const again = createDenNotePositionStore(storage)
  assert.deepEqual(again.get(ids[0]), position)
  assert.equal(again.get(ids.at(-1)), null)
})

test('malformed metadata and unavailable storage do not affect note access', () => {
  const storage = storageFixture()
  storage.data.set('koishi.desk.notePositions.v1', '[["board",{"v":1,"caret":"source"}]]')
  assert.equal(createDenNotePositionStore(storage).get('board'), null)
  const denied = { getItem() { throw Error('blocked') }, setItem() { throw Error('blocked') } }
  const store = createDenNotePositionStore(denied)
  assert.equal(store.set('board', denCaptureNotePosition(denPrepareNotePosition('abc'), { topLine: 1 })), true)
  assert.equal(store.get('board').topLine, 1)
})
