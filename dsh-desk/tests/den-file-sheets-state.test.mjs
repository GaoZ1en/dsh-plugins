import test from 'node:test'
import assert from 'node:assert/strict'
import { createDenState, DEN_STORAGE_KEY, denFileSheets, denActiveFileSheet } from '../src/den-state.mjs'

const pdf = (name = 'Paper.pdf', extra = {}) => ({ type: 'pdf', name, ...extra })
const note = (name = 'Notes.md', extra = {}) => ({ type: 'note', name, ...extra })
const registered = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const rawDesk = (boards, id = 'first') => ({ id, name: id, boards })
const rawLayout = (...desks) => ({ version: 1, activeDeskId: desks[0].id, desks })

function start(initial, nextMint) {
  const entries = new Map(initial ? [[DEN_STORAGE_KEY, JSON.stringify(initial)]] : [])
  let counter = 0
  const store = createDenState({ storage: {
    getItem: key => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, value),
  }, mint: nextMint ?? (() => `generated-${++counter}`), validateUrl: value => new URL(value).href })
  assert.equal(store.init({ ready: true, sessionIds: ['session'] }), true)
  return { store, read: () => JSON.parse(entries.get(DEN_STORAGE_KEY)) }
}

const board = (store, id) => store.getSnapshot().desks.flatMap(desk => desk.boards).find(board => board.id === id)
const firstDesk = store => store.getSnapshot().desks[0]

function throwOnMint() { throw Error('legacy migration must not mint') }

test('legacy file board migrates without changing its file identity or page and zoom', () => {
  const file = pdf('Thesis.pdf', { page: 19, zoom: 1.5, documentId: registered(1) })
  const legacy = { kind: 'file', id: 'old-reader', file, width: .8, pinned: true }
  assert.deepEqual(denFileSheets(legacy), [], 'old records are decoded only on restore')
  const desk = rawDesk([legacy]); desk.activeBoardId = legacy.id; desk.anchorId = legacy.id
  const { store, read } = start(rawLayout(desk), throwOnMint)
  const restored = board(store, legacy.id)
  assert.deepEqual(restored, { kind: 'file', id: legacy.id, width: .8, pinned: true, files: [{ id: legacy.id, file }], fileId: legacy.id })
  assert.equal(Object.hasOwn(restored, 'file'), false)
  assert.equal(denActiveFileSheet(restored), restored.files[0])
  assert.equal(firstDesk(store).anchorId, legacy.id)
  assert.equal(firstDesk(store).activeBoardId, legacy.id)
  const migrated = read()
  assert.deepEqual(migrated.desks[0].boards[0], { ...restored, file })
  const again = start(migrated, throwOnMint).store
  assert.deepEqual(board(again, legacy.id), restored)
  assert.deepEqual(denFileSheets({ kind: 'session', id: 's' }), [])
  assert.equal(denActiveFileSheet(null), null)
})

test('mixed sheets preserve order, selection, metadata and independent identity through move and restore', () => {
  const { store, read } = start()
  const sourceDesk = firstDesk(store).id
  const pane = store.insertBoard(sourceDesk, { kind: 'file', width: .65, file: pdf('One.pdf', { page: 3, zoom: 1.25 }) })
  const second = store.insertFileSheet(pane, note())
  const third = store.insertFileSheet(pane, pdf('Two.pdf', { page: 12 }))
  assert.deepEqual(denFileSheets(board(store, pane)).map(sheet => sheet.id), [pane, second, third])
  assert.equal(board(store, pane).fileId, third)
  assert.ok(store.updateFile(pane, { page: 17, zoom: 2, text: 'unsafe' }, pane))
  assert.equal(denActiveFileSheet(board(store, pane)).file.page, 12)
  assert.ok(store.updateFilePath(pane, '/tmp/Notes.md', 'Notes.md', 'note', second))
  assert.equal(board(store, pane).fileId, third)
  assert.ok(store.selectFileSheet(pane, second))
  assert.deepEqual(denActiveFileSheet(board(store, pane)).file, note('Notes.md', { path: '/tmp/Notes.md' }))
  assert.equal(store.updateFile(pane, { page: 1 }), false)
  assert.equal(store.updateFilePath(pane, '/tmp/One.pdf', 'One.pdf', 'pdf', second), false)
  assert.ok(store.selectFileSheet(pane, pane))
  assert.deepEqual(denActiveFileSheet(board(store, pane)).file, pdf('One.pdf', { page: 17, zoom: 2 }))
  const destination = store.createDesk('Reading')
  assert.ok(store.moveBoard(pane, destination))
  assert.equal(board(store, pane).width, undefined)
  assert.deepEqual(firstDesk(store).boards, [])
  assert.deepEqual(start(read()).store.getSnapshot().desks, store.getSnapshot().desks)
})

test('selecting and closing sheets preserve board focus and choose the nearest right then left sheet', () => {
  const { store } = start()
  const deskId = firstDesk(store).id
  const pane = store.insertBoard(deskId, { kind: 'file', file: note('First.md') })
  const second = store.insertFileSheet(pane, pdf('Second.pdf'))
  const third = store.insertFileSheet(pane, note('Third.md'))
  const other = store.insertBoard(deskId, { kind: 'web' })
  assert.equal(store.selectFileSheet(pane, other), false)
  assert.equal(store.closeFileSheet(pane, other), false)
  assert.ok(store.selectFileSheet(pane, second))
  assert.equal(firstDesk(store).activeBoardId, other)
  assert.equal(firstDesk(store).anchorId, other)
  assert.ok(store.closeFileSheet(pane, second))
  assert.equal(board(store, pane).fileId, third)
  assert.ok(store.closeFileSheet(pane, third))
  assert.equal(board(store, pane).fileId, pane)
  assert.ok(store.setBoardPinned(pane, true))
  assert.equal(store.closeFileSheet(pane, pane), false)
  assert.ok(store.setBoardPinned(pane, false))
  assert.ok(store.closeFileSheet(pane, pane))
  assert.equal(board(store, pane), undefined)
  assert.equal(firstDesk(store).activeBoardId, other)
})

test('equal names do not imply equal documents; exact local paths reuse an existing sheet', () => {
  const { store } = start()
  const pane = store.insertBoard(firstDesk(store).id, { kind: 'file', file: pdf('Paper.pdf', { path: '/one/Paper.pdf', page: 9 }) })
  const second = store.insertFileSheet(pane, pdf('Paper.pdf', { path: '/two/Paper.pdf', page: 21 }))
  const snapshot = store.insertFileSheet(pane, pdf('Paper.pdf'))
  assert.notEqual(second, pane)
  assert.notEqual(snapshot, pane)
  assert.notEqual(snapshot, second)
  assert.equal(store.insertFileSheet(pane, pdf('Paper.pdf', { path: '/one/Paper.pdf', page: 1 })), pane)
  assert.equal(board(store, pane).fileId, pane)
  assert.equal(board(store, pane).files.length, 3)
  assert.equal(denActiveFileSheet(board(store, pane)).file.page, 9)
  assert.equal(store.updateFilePath(pane, '/one/Paper.pdf', 'Paper.pdf', 'pdf', snapshot), false)
  assert.equal(store.updateFilePath(pane, 'wrong', 'Paper.pdf', 'pdf', snapshot), false)
})

test('canonical restore strips unsafe metadata, rejects claimed ids, and ignores stale compatibility data', () => {
  const first = { kind: 'file', id: 'outer', fileId: 'uuid-duplicate', file: note('Stale.md'), files: [
    { id: 'outer', file: pdf('Live.pdf', { documentId: registered(1), page: 8, bytes: 'never' }) },
    { id: 'outer', file: note() }, { id: 'later-pane', file: note() }, { id: 'later-desk', file: note() },
    { id: 'duplicate', file: pdf('../Wrong.pdf') },
    { id: 'duplicate', handle: 'never', file: note('Correct.md', { text: 'never' }) },
    { id: 'uuid-duplicate', file: pdf('Live.pdf', { documentId: registered(1) }) },
  ] }
  const later = { kind: 'file', id: 'later-pane', files: [{ id: 'duplicate', file: note() }, { id: 'safe', file: note('Second.md') }], fileId: 'safe' }
  const { store, read } = start(rawLayout(rawDesk([first]), rawDesk([later], 'later-desk')))
  const outer = board(store, first.id)
  assert.deepEqual(outer.files, [{ id: 'outer', file: pdf('Live.pdf', { documentId: registered(1), page: 8 }) }, { id: 'duplicate', file: note('Correct.md') }])
  assert.equal(outer.fileId, 'outer')
  assert.equal(Object.hasOwn(outer, 'file'), false)
  assert.deepEqual(read().desks[0].boards[0].file, outer.files[0].file)
  assert.deepEqual(board(store, later.id).files, [{ id: 'safe', file: note('Second.md') }])
  assert.doesNotMatch(JSON.stringify(read()), /Stale\.md|handle|bytes|never|\/private/)
})

test('more than 32 file sheets keep order, exact metadata and selection through insertion and reload', () => {
  const existing = { id: 'reader', kind: 'file', fileId: 'sheet-35', files: Array.from({ length: 40 }, (_, i) => ({ id: `sheet-${i}`, file: note(`Note${i}.md`, { path: `/tmp/Note${i}.md` }) })) }
  const ids = ['sheet-3', 'new-sheet', 'other-board']
  const { store, read } = start(rawLayout(rawDesk([existing])), () => ids.shift())
  const restored = board(store, 'reader')
  assert.deepEqual(restored.files, existing.files)
  assert.equal(restored.fileId, 'sheet-35')
  assert.equal(store.insertFileSheet('reader', note('Extra.md')), 'new-sheet')
  assert.equal(store.insertFileSheet('reader', note('Note5.md', { path: '/tmp/Note5.md' })), 'sheet-5')
  assert.equal(store.insertBoard(firstDesk(store).id, { kind: 'file', file: note('Fresh.md') }), 'other-board')
  assert.equal(board(store, 'reader').files.length, 41)
  assert.deepEqual(board(start(read()).store, 'reader'), board(store, 'reader'))
})
