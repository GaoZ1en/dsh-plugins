import test from 'node:test'
import assert from 'node:assert/strict'
import { createDenActions, createDenSignal, denActive, denFileRuntimeBoards, denLocate } from '../src/den-controller.mjs'
import { createDenState, denFileSheets } from '../src/den-state.mjs'
import { createDenFileRuntime } from '../src/den-file-model.mjs'
import { denSheetCoreId } from '../src/den-web.mjs'
import { createWebWorkspace, normalizeWebUrl } from '../src/core.mjs'

const page = 'https://example.test/'
const otherPage = 'https://example.test/another'
const pdf = { type: 'pdf', name: 'Paper.pdf', page: 2, zoom: 1.25 }
const note = { type: 'note', name: 'Notes.md' }
const turn = () => new Promise(resolve => setImmediate(resolve))

function setup(t, fileRuntime = createDenFileRuntime({ pollMs: Infinity, autosaveMs: Infinity })) {
  const values = new Map()
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) }
  let serial = 0
  const store = createDenState({ storage, mint: () => `mixed-${++serial}`, validateUrl: normalizeWebUrl })
  const workspace = createWebWorkspace({ storage })
  const panelInfo = createDenSignal({ activePanelId: null })
  const actions = createDenActions({ store, workspace, fileRuntime, storage,
    sessionList: createDenSignal({ phase: 'ready', ids: [], byId: {} }),
    workspaceList: createDenSignal({ phase: 'ready', archivedSessionIds: [] }),
    layout: { panelInfo, selectPanel(id) { panelInfo.set({ activePanelId: id }) } } })
  const active = () => denActive(store.getSnapshot())
  const board = id => denLocate(store.getSnapshot(), id)?.board
  const file = (id, sheetId) => denFileSheets(board(id)).find(sheet => sheet.id === sheetId)?.file
  const tab = id => workspace.getSnapshot().tabs.find(value => value.id === id)
  const fileIds = (selected = false) => denFileRuntimeBoards(store.getSnapshot(), selected).map(row => row.id)
  t.after(async () => { actions.dispose(); await fileRuntime.dispose?.(); await workspace.dispose() })
  return { actions, store, active, board, file, tab, fileIds, workspace }
}

function pick(meta, sequence) {
  const path = `/notes-${sequence}/${meta.name}`
  const bytes = new TextEncoder().encode(meta.type === 'pdf' ? '%PDF-1.7\n' : 'a note\n')
  const calls = { reads: 0, releases: 0 }
  const grant = { ...meta, path, release() { calls.releases++ }, handle: {
    kind: 'file', name: meta.name, isNativeDocument: true, path,
    async getFile() {
      calls.reads++
      return { name: meta.name, size: bytes.byteLength, lastModified: 'version-1', arrayBuffer: async () => bytes.buffer }
    },
  } }
  return { grant, path, calls }
}

test('PDF and web Sheets switch in one board without moving existing Sheets or reopening the web record', t => {
  const { actions, store, active, board, file, tab, fileIds } = setup(t)
  const id = actions.openWeb(page)
  const original = board(id).sheets[0]
  const coreId = denSheetCoreId(original)
  assert.equal(tab(coreId).requested, true)
  assert.ok(store.resizeBoard(id, 0.71))
  const before = active().desk.boards.map(item => item.id)

  const paper = actions.openFile(pdf)
  assert.ok(paper && paper !== id)
  assert.equal(active().board.id, id)
  assert.equal(board(id).activeSheetKind, 'file')
  assert.equal(board(id).fileId, paper)
  assert.equal(board(id).width, 0.71)
  assert.deepEqual(active().desk.boards.map(item => item.id), before)
  assert.deepEqual(board(id).sheets, [original])
  assert.deepEqual(file(id, paper), pdf)
  assert.deepEqual(fileIds(true), [paper])

  assert.equal(actions.requestWebFromCarrier(coreId, otherPage), false)
  assert.equal(actions.requestSheet(id, original.id), false)
  assert.equal(board(id).fileId, paper)
  assert.deepEqual(board(id).sheets, [original])
  assert.ok(actions.selectSheet(id, original.id))
  assert.deepEqual(fileIds(), [paper], 'unselected PDF is still a member')
  assert.deepEqual(fileIds(true), [], 'web selection does not cold-read the background PDF')
  assert.ok(tab(coreId), 'selecting a PDF never retires its sibling web record')
  assert.ok(actions.selectFileSheet(id, paper))
  assert.ok(actions.updateFilePosition(id, { page: 8, zoom: 1.5 }, paper))
  const second = actions.openWeb(otherPage)
  assert.ok(second)
  assert.equal(active().board.id, id)
  assert.deepEqual(board(id).sheets.map(sheet => sheet.url), [page, otherPage])
  assert.equal(file(id, paper).page, 8)
  assert.deepEqual(active().desk.boards.map(item => item.id), before)
})

test('a PDF-only board keeps its ID when adding web; Markdown and explicit new-file placement stay standalone', t => {
  const { actions, active, board, file, fileIds } = setup(t)
  const paper = actions.openFile(pdf, null)
  const web = actions.openWeb(page)
  assert.ok(web)
  assert.equal(active().board.id, paper)
  assert.equal(board(paper).sheets.length, 1)
  assert.deepEqual(file(paper, paper), pdf, 'the first file Sheet keeps its exact ID')
  assert.deepEqual(fileIds(true), [])
  const standaloneNote = actions.openFile(note)
  assert.ok(standaloneNote && standaloneNote !== paper)
  assert.equal(board(standaloneNote).kind, 'file')
  assert.equal(denFileSheets(board(standaloneNote)).length, 1)
  assert.equal(active().board.id, standaloneNote)
  assert.ok(actions.focus(paper))
  const standalonePdf = actions.openFile({ ...pdf, name: 'Another.pdf' }, null)
  assert.ok(standalonePdf && standalonePdf !== paper)
  assert.equal(board(standalonePdf).kind, 'file')
  assert.equal(active().board.id, standalonePdf)
  assert.equal(denFileSheets(board(paper)).length, 1, 'explicit new-board choice never mixes')
})

test('web-only default still makes a separate board, but explicit additions can mix web and Markdown', t => {
  const { actions, active, board, file } = setup(t)
  const first = actions.openWeb(page)
  const second = actions.openWeb(otherPage)
  assert.ok(second && second !== first)
  assert.equal(active().board.id, second)
  assert.equal(board(first).sheets.length, 1)
  const notes = actions.openFile(note, first)
  assert.ok(notes)
  assert.equal(active().board.id, first)
  assert.equal(board(first).activeSheetKind, 'file')
  assert.deepEqual(file(first, notes), note)

  const standalone = actions.openFile({ ...note, name: 'Standalone.md' }, null)
  const added = actions.openSheet(standalone, page)
  assert.ok(added)
  assert.equal(active().board.id, standalone)
  assert.equal(board(standalone).sheetId, added)
  assert.equal(file(standalone, standalone).name, 'Standalone.md')
})

test('native picks use the final destination for durable identity and per-board deduplication', async t => {
  const { actions, active, board, file } = setup(t)
  const id = actions.openWeb(page)
  const first = pick(pdf, 1)
  const sheetId = actions.openPickedFile(first.grant)
  assert.ok(sheetId && sheetId !== id)
  assert.equal(active().board.id, id)
  await turn()
  assert.equal(file(id, sheetId).path, first.path)
  assert.deepEqual(first.calls, { reads: 1, releases: 0 })

  const duplicate = pick(pdf, 1)
  assert.equal(actions.openPickedFile(duplicate.grant), sheetId)
  assert.deepEqual(duplicate.calls, { reads: 0, releases: 1 })
  assert.equal(denFileSheets(board(id)).length, 1)

  const differentBoard = pick(pdf, 1)
  const second = actions.openPickedFile(differentBoard.grant, null)
  assert.ok(second && second !== sheetId && second !== id)
  assert.equal(active().board.id, second)
  await turn()
  assert.equal(file(second, second).path, first.path)
  assert.deepEqual(differentBoard.calls, { reads: 1, releases: 0 })

  const notes = pick(note, 2)
  assert.equal(actions.focus(id), true)
  const third = actions.openPickedFile(notes.grant)
  assert.ok(third && third !== id)
  assert.equal(active().board.id, third)
  await turn()
  assert.equal(file(third, third).path, notes.path)
  assert.equal(denFileSheets(board(id)).length, 1)
})

test('hidden dirty Sheets guard closing the board, while pinned web siblings independently protect it', t => {
  const records = new Map()
  const { actions, board, file, workspace } = setup(t, {
    syncBoards() {},
    canClose: id => !records.get(id)?.dirty && !records.get(id)?.saving,
    view: row => ({ getSnapshot: () => records.get(row.id) }),
  })
  const id = actions.openWeb(page)
  const web = board(id).sheetId
  const notes = actions.openFile(note, id)
  assert.ok(notes)
  records.set(notes, { dirty: true })
  assert.ok(actions.selectSheet(id, web))
  assert.equal(actions.closeActive(), false)
  assert.deepEqual(actions.modal.getSnapshot(), { kind: 'closeFile', id })
  actions.dismiss()
  assert.ok(actions.pinSheet(id, web))
  assert.equal(actions.closeBoard(id), false)
  assert.equal(actions.modal.getSnapshot(), null, 'a pin never offers a destructive close confirmation')
  assert.equal(actions.closeFileBoard(id, true), false, 'discard cannot bypass a pinned web Sheet')
  assert.equal(actions.closeFileSheet(id, notes), false)
  assert.deepEqual(actions.modal.getSnapshot(), { kind: 'closeFile', id, sheetId: notes })
  actions.dismiss()
  assert.equal(actions.closeFileSheet(id, notes, true), true)
  assert.equal(file(id, notes), undefined)
  assert.equal(board(id).sheetId, web)
  assert.equal(workspace.getSnapshot().tabs.find(item => item.id === board(id).sheets[0].pinId)?.pinned, true)
})
