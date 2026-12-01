import test from 'node:test'
import assert from 'node:assert/strict'
import { createDenState, DEN_STORAGE_KEY, denActiveFileSheet, denFileSheets } from '../src/den-state.mjs'

const pdf = (name, extra = {}) => ({ name, type: 'pdf', ...extra })
const note = (name, extra = {}) => ({ name, type: 'note', ...extra })
const documentId = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const initialDesk = 'den:desk'

function fixture(raw, options = {}) {
  let saved = raw && JSON.stringify(raw)
  let counter = 0
  let writes = 0
  let writeBlocked = false
  const store = createDenState({
    storage: {
      getItem: key => key === DEN_STORAGE_KEY ? saved ?? null : null,
      setItem(key, value) {
        assert.equal(key, DEN_STORAGE_KEY)
        if (writeBlocked) throw Error('storage unavailable')
        saved = value
        writes++
      },
    },
    mint: options.mint ?? (() => `mixed-${++counter}`),
    validateUrl(value) {
      const url = new URL(value)
      if (url.protocol !== 'https:') throw Error('unsafe source')
      return url.href
    },
  })
  assert.ok(store.init({ ready: true, sessionIds: ['session'], confirmedPinIds: options.pins }))
  const desk = (id = initialDesk) => store.getSnapshot().desks.find(desk => desk.id === id)
  const board = id => store.getSnapshot().desks.flatMap(desk => desk.boards).find(board => board.id === id)
  return { store, desk, board, writes: () => writes, read: () => JSON.parse(saved), blockWrites: blocked => { writeBlocked = blocked } }
}

function layout(...desks) {
  return { version: 1, activeDeskId: desks[0].id, desks }
}
function savedDesk(id, boards) {
  return { id, name: id, activeBoardId: boards[0]?.id ?? null, anchorId: boards[0]?.id ?? null, boards }
}

test('mixed board retains independent selections and updates an exact hidden file without changing visibility', () => {
  const { store, board, desk, read } = fixture()
  const pane = store.insertBoard(initialDesk, { kind: 'web', sheets: [{ url: 'https://one.test' }, { url: 'https://two.test' }] })
  const [one, two] = board(pane).sheets
  assert.equal(Object.hasOwn(board(pane), 'files'), false)
  assert.ok(store.selectSheet(pane, two.id))
  const focused = store.insertBoard(initialDesk, { kind: 'session', sessionId: 'session' })
  const reader = store.insertFileSheet(pane, pdf('Read.pdf', { page: 3 }))
  const notes = store.insertFileSheet(pane, note('Notes.md'))
  assert.equal(board(pane).kind, 'web')
  assert.deepEqual(board(pane).sheets, [one, two])
  assert.equal(board(pane).sheetId, two.id)
  assert.equal(board(pane).activeSheetKind, 'file')
  assert.equal(denActiveFileSheet(board(pane)).id, notes)
  assert.equal(desk().activeBoardId, focused)
  assert.equal(desk().anchorId, focused)
  assert.ok(store.selectSheet(pane, two.id), 'select the remembered web item, switching away from file')
  assert.equal(Object.hasOwn(board(pane), 'activeSheetKind'), false)
  assert.equal(denActiveFileSheet(board(pane)), null)
  assert.ok(store.updateFile(pane, { page: 8, zoom: 1.5, bytes: 'not saved' }, reader))
  assert.ok(store.updateFilePath(pane, '/tmp/Notes.md', 'Notes.md', 'note', notes))
  assert.equal(board(pane).fileId, notes)
  assert.equal(Object.hasOwn(board(pane), 'file'), false)
  assert.deepEqual(read().desks[0].boards.find(b => b.id === pane).file, denFileSheets(board(pane))[1].file)
  assert.equal(denActiveFileSheet(board(pane)), null)
  assert.deepEqual(denFileSheets(board(pane))[0].file, pdf('Read.pdf', { page: 8, zoom: 1.5 }))
  assert.equal(store.updateFilePath(pane, '/tmp/Notes.md', 'Read.pdf', 'pdf', reader), false)
  assert.equal(store.insertFileSheet(pane, note('Notes.md', { path: '/tmp/Notes.md' })), notes, 'reuse and reveal exact local path')
  assert.equal(denActiveFileSheet(board(pane)).id, notes)
  assert.equal(denFileSheets(board(pane)).length, 2)
  const inserted = store.insertSheet(pane, { url: 'https://three.test' }, 1)
  assert.deepEqual(board(pane).sheets.map(sheet => sheet.id), [one.id, inserted, two.id])
  assert.equal(board(pane).sheetId, inserted)
  assert.equal(denActiveFileSheet(board(pane)), null)
  assert.equal(read().version, 1)
  const resumed = fixture(read())
  assert.deepEqual(resumed.board(pane), board(pane))
  assert.equal(resumed.writes(), 0, 'already-canonical mixed files and mirrors are not rewritten')
})

test('explicit web insertion upgrades a file board and last-of-kind closes preserve its layout and pins', () => {
  const { store, board, desk, read } = fixture()
  const pane = store.insertBoard(initialDesk, { kind: 'file', file: pdf('Read.pdf', { page: 5 }), width: .8, pinned: true })
  const notes = store.insertFileSheet(pane, note('Notes.md'))
  const files = board(pane).files
  assert.equal(store.insertSheet(pane, { url: 'javascript:void(0)' }), null)
  assert.equal(board(pane).kind, 'file')
  assert.equal(Object.hasOwn(board(pane), 'sheets'), false)
  const web = store.insertSheet(pane, {})
  assert.ok(web)
  assert.equal(board(pane).kind, 'web')
  assert.equal(board(pane).files, files)
  assert.equal(board(pane).fileId, notes)
  assert.equal(board(pane).files[0].id, pane)
  assert.equal(denActiveFileSheet(board(pane)), null)
  assert.deepEqual(fixture(read()).board(pane), board(pane), 'first file may share its board ID across restore')
  assert.ok(store.closeSheet(pane, web))
  assert.deepEqual(board(pane), { id: pane, kind: 'file', width: .8, pinned: true, files, fileId: notes })
  assert.ok(store.closeFileSheet(pane, notes))
  assert.equal(store.closeFileSheet(pane, pane), false, 'a pinned file-only board cannot be removed')
  const replacementWeb = store.insertSheet(pane)
  assert.ok(store.selectFileSheet(pane, pane))
  assert.ok(store.closeFileSheet(pane, pane))
  assert.deepEqual(board(pane), { id: pane, kind: 'web', width: .8, pinned: true, sheets: [{ id: replacementWeb }], sheetId: replacementWeb })
  assert.equal(desk().activeBoardId, pane)
  assert.equal(desk().anchorId, pane)
  assert.equal(store.closeSheet(pane, replacementWeb), false, 'a pinned web-only board cannot be removed')
})

test('closing an inactive kind changes only that kind’s remembered selection until the active kind runs out', () => {
  const { store, board } = fixture()
  const pane = store.insertBoard(initialDesk, { kind: 'web', sheets: [{}, {}, {}] })
  const [left, middle, right] = board(pane).sheets
  const firstFile = store.insertFileSheet(pane, note('First.md'))
  const secondFile = store.insertFileSheet(pane, note('Second.md'))
  assert.ok(store.selectSheet(pane, middle.id))
  assert.ok(store.closeFileSheet(pane, secondFile))
  assert.equal(board(pane).fileId, firstFile)
  assert.equal(denActiveFileSheet(board(pane)), null)
  assert.ok(store.selectFileSheet(pane, firstFile))
  assert.ok(store.closeSheet(pane, middle.id))
  assert.equal(board(pane).sheetId, right.id)
  assert.equal(denActiveFileSheet(board(pane)).id, firstFile)
  assert.ok(store.closeSheet(pane, left.id))
  assert.equal(board(pane).sheetId, right.id)
  assert.ok(store.closeFileSheet(pane, firstFile))
  assert.deepEqual(board(pane), { id: pane, kind: 'web', sheets: [right], sheetId: right.id })
})

test('visible mixed items transfer atomically without changing sheet identities, widths at source, or unrelated selection', () => {
  const { store, board, desk, read, writes } = fixture()
  const destination = store.createDesk('Destination')
  const other = store.insertBoard(destination, { kind: 'session', sessionId: 'session' })
  const pane = store.insertBoard(initialDesk, { kind: 'web', width: .75, sheets: [{ pinId: 'web:fixed' }] })
  const web = board(pane).sheets[0]
  const reader = store.insertFileSheet(pane, pdf('Read.pdf', { page: 8 }))
  const notes = store.insertFileSheet(pane, note('Notes.md'))
  const [readerSheet, notesSheet] = denFileSheets(board(pane))
  assert.equal(store.closeSheet(pane, web.id), false)
  const events = []
  store.subscribe(() => events.push(store.getSnapshot()))
  const before = writes()
  const movedNotes = store.transferActiveItem(pane, destination)
  assert.ok(movedNotes && movedNotes !== pane)
  assert.equal(events.length, 1)
  assert.equal(writes(), before + 1)
  assert.deepEqual(board(pane).sheets, [web])
  assert.equal(denActiveFileSheet(board(pane)), readerSheet)
  assert.equal(board(movedNotes).kind, 'file')
  assert.equal(denActiveFileSheet(board(movedNotes)), notesSheet)
  assert.equal(board(movedNotes).width, undefined)
  assert.equal(desk(destination).activeBoardId, other)
  assert.equal(desk(destination).anchorId, other)
  assert.ok(store.selectSheet(pane, web.id))
  const movedWeb = store.transferActiveItem(pane, destination)
  assert.ok(movedWeb && movedWeb !== pane)
  assert.equal(board(movedWeb).sheets[0], web)
  assert.equal(store.closeBoard(movedWeb), false, 'the exact pin still protects its new board')
  assert.equal(board(pane).kind, 'file')
  assert.equal(board(pane).width, .75)
  assert.equal(board(pane).fileId, reader)
  assert.equal(denActiveFileSheet(board(pane)), readerSheet)
  assert.equal(desk().activeBoardId, pane)
  assert.equal(desk().anchorId, pane)
  assert.deepEqual(fixture(read()).store.getSnapshot(), store.getSnapshot())
  assert.notEqual(notes, reader)
})

test('transfer keeps a legacy active file’s exact ID when only moving the whole mixed board can do so', () => {
  let counter = 0
  let mintAllowed = true
  const { store, board, desk, read } = fixture(undefined, { mint: () => mintAllowed ? `alias-${++counter}` : null })
  const destination = store.createDesk('Destination')
  const pane = store.insertBoard(initialDesk, { kind: 'file', file: note('Legacy.md'), width: .8, pinned: true })
  const web = store.insertSheet(pane)
  assert.ok(store.selectFileSheet(pane, pane))
  const file = denActiveFileSheet(board(pane))
  mintAllowed = false
  assert.equal(store.transferActiveItem(pane, destination), pane)
  assert.deepEqual(desk().boards, [])
  assert.equal(desk(destination).boards[0].id, pane)
  assert.equal(board(pane).width, undefined)
  assert.equal(board(pane).pinned, true)
  assert.equal(denActiveFileSheet(board(pane)), file)
  assert.equal(board(pane).sheetId, web)
  assert.deepEqual(fixture(read()).board(pane), board(pane))
})

test('mixed restore canonicalizes mirrors, rejects ID and carrier collisions, and retains any surviving kind', () => {
  const mixed = { id: 'mixed', kind: 'web', width: .7, sheets: [
    { id: 'mixed' }, { id: 'later-desk' }, { id: 'later-board' }, { id: 'web-live', carrierId: 'web:fixed' },
  ], sheetId: 'missing', activeSheetKind: 'file', fileId: 'duplicate-doc', file: note('Stale.md'), files: [
    { id: 'mixed', file: pdf('Live.pdf', { documentId: documentId(1), page: 6, bytes: 'secret' }) },
    { id: 'web-live', file: note('Wrong.md') }, { id: 'mixed', file: note('Wrong.md') },
    { id: 'later-desk', file: note('Wrong.md') }, { id: 'later-board', file: note('Wrong.md') },
    { id: 'duplicate-doc', file: pdf('Duplicate.pdf', { documentId: documentId(1) }) },
    { id: 'file-live', file: note('Other.md', { text: 'secret' }) },
  ] }
  const noWeb = { id: 'later-board', kind: 'web', pinned: true, activeSheetKind: 'file', sheets: [
    { id: 'file-live' }, { id: 'web-alias', pinId: 'web:fixed' },
  ], files: [{ id: 'other-file', file: note('Keep.md') }] }
  const noFile = { id: 'web-board', kind: 'web', sheets: [{ id: 'last-web' }], activeSheetKind: 'file', file: note('Stale.md'), files: [
    { id: 'mixed', file: note('Wrong.md') }, { id: 'file-live', file: note('Wrong.md') },
  ] }
  const { board, read } = fixture(layout(savedDesk('first', [mixed]), savedDesk('later-desk', [noWeb, noFile])), { pins: ['web:fixed'] })
  assert.deepEqual(board('mixed').sheets, [{ id: 'web-live', pinId: 'web:fixed' }])
  assert.equal(board('mixed').sheetId, 'web-live')
  assert.deepEqual(denFileSheets(board('mixed')).map(sheet => sheet.id), ['mixed', 'file-live'])
  assert.equal(board('mixed').fileId, 'mixed')
  assert.equal(Object.hasOwn(board('mixed'), 'file'), false)
  assert.deepEqual(denActiveFileSheet(board('mixed')).file, pdf('Live.pdf', { page: 6, documentId: documentId(1) }))
  assert.deepEqual(board('later-board'), { id: 'later-board', kind: 'file', pinned: true,
    files: [{ id: 'other-file', file: note('Keep.md') }], fileId: 'other-file' })
  assert.deepEqual(board('web-board'), { id: 'web-board', kind: 'web', sheets: [{ id: 'last-web' }], sheetId: 'last-web' })
  assert.doesNotMatch(JSON.stringify(read()), /Stale|Wrong|secret/)
})

test('mixed boards retain all 40+ file sheets and mint IDs around existing file and web sheets', () => {
  const current = { id: 'mixed', kind: 'web', sheets: [{ id: 'web-live' }], sheetId: 'web-live', fileId: 'file-35',
    activeSheetKind: 'file', files: Array.from({ length: 40 }, (_, index) => ({ id: `file-${index}`, file: note(`Note${index}.md`) })) }
  const ids = ['file-35', 'web-live', 'fresh-board', 'file-4', 'mixed', 'new-web', 'file-39', 'new-file']
  const { store, desk, board, read } = fixture(layout(savedDesk(initialDesk, [current])), { mint: () => ids.shift() })
  assert.deepEqual(board('mixed').files, current.files)
  assert.equal(denActiveFileSheet(board('mixed')).id, 'file-35')
  assert.equal(store.insertBoard(desk().id, { kind: 'session', sessionId: 'session' }), 'fresh-board')
  assert.equal(store.insertSheet('mixed'), 'new-web')
  assert.equal(store.insertFileSheet('mixed', note('Yes.md')), 'new-file')
  assert.equal(board('mixed').files.length, 41)
  assert.deepEqual(fixture(read()).board('mixed'), board('mixed'))
})

test('durable pin updates on a mixed board leave visible file and persisted layout intact on failure', () => {
  const { store, board, read, blockWrites } = fixture()
  const pane = store.insertBoard(initialDesk, { kind: 'web' })
  const web = board(pane).sheetId
  const file = store.insertFileSheet(pane, note('Notes.md'))
  const before = board(pane)
  const beforeSaved = read()
  blockWrites(true)
  assert.equal(store.updateSheet(pane, web, { pinId: 'web:pin' }, { durable: true }), false)
  assert.equal(board(pane), before)
  assert.deepEqual(read(), beforeSaved)
  blockWrites(false)
  assert.ok(store.updateSheet(pane, web, { pinId: 'web:pin' }, { durable: true }))
  assert.equal(denActiveFileSheet(board(pane)).id, file)
  assert.equal(board(pane).sheetId, web)
  assert.deepEqual(board(pane).sheets, [{ id: web, pinId: 'web:pin' }])
  assert.equal(store.closeBoard(pane), false)
  assert.deepEqual(fixture(read(), { pins: ['web:pin'] }).board(pane), board(pane))
})

test('canonical pure web and pure file version-1 layouts are untouched by mixed support', () => {
  const file = note('Legacy.md')
  const raw = layout(savedDesk(initialDesk, [
    { id: 'web', kind: 'web', sheets: [{ id: 'tab', url: 'https://legacy.test/' }], sheetId: 'tab' },
    { id: 'file', kind: 'file', width: .9, files: [{ id: 'file', file }], fileId: 'file', file },
  ]))
  const { board, read, writes } = fixture(raw, { mint: () => { throw Error('restore must not mint') } })
  assert.deepEqual(read(), raw)
  assert.equal(writes(), 0)
  assert.deepEqual(denFileSheets(board('web')), [])
  assert.equal(denActiveFileSheet(board('web')), null)
  assert.equal(denActiveFileSheet(board('file')).id, 'file')
})
