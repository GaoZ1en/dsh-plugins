import test from 'node:test'
import assert from 'node:assert/strict'
import { startDenLocalPathMigration } from '../src/den-apply.mjs'
import { createDenState, DEN_STORAGE_KEY } from '../src/den-state.mjs'
import { createDenFileRuntime } from '../src/den-file-model.mjs'

const id = '00000000-0000-4000-8000-000000000001'
const pdfId = '00000000-0000-4000-8000-000000000002'
const note = { name: 'Notes.md', type: 'note', documentId: id }
const pdf = { name: 'Paper.pdf', type: 'pdf', documentId: pdfId, page: 11, zoom: 1.25 }
const notePath = '/docs/Notes.md', pdfPath = '/other/Paper.pdf'
const paths = new Map([[id, notePath], [pdfId, pdfPath]])
const tick = () => new Promise(resolve => setImmediate(resolve))
const init = { ready: true, sessionIds: [] }

function fixture({ saved = JSON.stringify({ version: 1, activeDeskId: 'desk', desks: [{ id: 'desk', name: 'Desk', activeBoardId: 'board', anchorId: 'board', boards: [{
  id: 'board', kind: 'file', files: [{ id: 'board', file: note }, { id: 'pdf', file: pdf }], fileId: 'pdf', file: pdf,
}] }] }) } = {}) {
  let blocked = false
  const storage = { getItem: k => k === DEN_STORAGE_KEY ? saved : null, setItem(k, value) {
    assert.equal(k, DEN_STORAGE_KEY)
    if (blocked) throw Error('quota')
    saved = value
  } }
  const key = JSON.stringify(['board', 'note', note.name, 'native', id])
  const draft = Object.freeze({ format: 1, key, target: `native:${id}`, text: 'unsaved draft', baseline: 'disk', version: 'v1' })
  const recovery = new Map([['board', draft]])
  let sequence = 0
  const store = createDenState({ storage, mint: () => `new-${++sequence}` })
  return { store, recovery, draft, read: () => saved, block: () => { blocked = true }, unblock: () => { blocked = false } }
}

test('converts before clearing, keeps tabs and positions, and recovers the exact draft after conversion', async () => {
  const f = fixture(), runtime = createDenFileRuntime({ recovery: f.recovery })
  let reads = 0, clears = 0
  const stop = startDenLocalPathMigration(f.store, { async legacyPaths() { reads++; return paths }, async clearLegacyPaths() {
    clears++
    const board = JSON.parse(f.read()).desks[0].boards[0]
    assert.deepEqual(board.files, [{ id: 'board', file: { name: note.name, type: 'note', path: notePath } },
      { id: 'pdf', file: { name: pdf.name, type: 'pdf', path: pdfPath, page: 11, zoom: 1.25 } }])
    assert.deepEqual(board.file, board.files[1].file)
    assert.equal(board.fileId, 'pdf')
    assert.equal(f.recovery.get('board').target, `local:${notePath}`)
  } }, f.recovery)
  try {
    assert.equal(reads, 0)
    f.store.init(init)
    const old = { id: 'board', kind: 'file', file: note }
    assert.equal(runtime.view(old).getSnapshot().opened, false)
    assert.equal(runtime.canClose('board'), false)
    await tick()
    const current = { ...old, file: f.store.getSnapshot().desks[0].boards[0].files[0].file }
    runtime.syncBoards([current])
    assert.equal(clears, 1)
    assert.equal(runtime.view(current).getSnapshot().text, 'unsaved draft')
    assert.equal(runtime.view(current).getSnapshot().recoveryPending, true)
    assert.doesNotMatch(f.read(), /documentId|unsaved draft/)
  } finally { stop(); await runtime.dispose() }
})

for (const mode of ['partial map', 'write failure', 'invalid storage', 'unavailable v2', 'disposed']) test(`leaves legacy records intact when migration is not complete: ${mode}`, async () => {
  const f = fixture(mode === 'invalid storage' ? { saved: '{bad-json' } : {})
  let clear = 0, reads = 0
  const stop = startDenLocalPathMigration(f.store, mode === 'unavailable v2' ? null : {
    async legacyPaths() { reads++; return mode === 'partial map' ? new Map([[pdfId, pdfPath]]) : paths },
    async clearLegacyPaths() { clear++ },
  }, f.recovery)
  f.store.init(init)
  const before = f.read()
  if (mode === 'write failure') f.block()
  if (mode === 'disposed') stop()
  await tick()
  assert.equal(clear, 0)
  assert.equal(f.recovery.get('board'), f.draft)
  if (mode === 'partial map') {
    const board = JSON.parse(f.read()).desks[0].boards[0]
    assert.deepEqual(board.files[0].file, note)
    assert.equal(board.files[1].file.path, pdfPath)
  } else assert.equal(f.read(), before)
  if (mode === 'unavailable v2') {
    assert.equal(reads, 0)
    assert.equal(f.store.renameDesk('desk', 'Reading'), true)
    const other = f.store.createDesk('Other')
    assert.ok(other)
    assert.equal(f.store.insertBoard(other, { kind: 'web', sheets: [{}] }) !== null, true)
    const saved = JSON.parse(f.read())
    assert.equal(saved.desks[0].name, 'Reading')
    assert.deepEqual(saved.desks[0].boards[0].files.map(sheet => sheet.file), [note, pdf])
    assert.equal(saved.desks[1].boards[0].kind, 'web')
    assert.equal(f.store.getSnapshot().storageError, null)
    assert.equal(f.store.closeBoard('board'), true)
    assert.deepEqual(JSON.parse(f.read()).desks[0].boards, [])
  }
  stop()
})

test('after one migration write failure, a successful unrelated save retries the same map', async () => {
  const f = fixture()
  let reads = 0, clears = 0
  const stop = startDenLocalPathMigration(f.store, {
    async legacyPaths() { reads++; return paths }, async clearLegacyPaths() { clears++ },
  }, f.recovery)
  try {
    f.store.init(init)
    f.block()
    await tick()
    assert.equal(clears, 0)
    assert.equal(f.store.getSnapshot().storageError, 'storageFailed')
    assert.equal(f.recovery.get('board'), f.draft)
    f.unblock()
    assert.equal(f.store.renameDesk('desk', 'Keep this rename'), true)
    await tick()
    assert.equal(reads, 1)
    assert.equal(clears, 1)
    assert.equal(JSON.parse(f.read()).desks[0].name, 'Keep this rename')
    assert.doesNotMatch(f.read(), /documentId/)
    assert.equal(f.recovery.get('board').target, `local:${notePath}`)
  } finally { stop() }
})

test('transient registry read and cleanup failures wait for later layout activity', async () => {
  const f = fixture()
  let reads = 0, clears = 0
  const stop = startDenLocalPathMigration(f.store, {
    async legacyPaths() { if (++reads === 1) throw Error('read failed'); return paths },
    async clearLegacyPaths() { if (++clears === 1) throw Error('cleanup failed') },
  }, f.recovery)
  try {
    f.store.init(init)
    await tick()
    assert.deepEqual([reads, clears], [1, 0])
    assert.match(f.read(), /documentId/)
    f.store.renameDesk('desk', 'Try migration')
    await tick()
    assert.deepEqual([reads, clears], [2, 1])
    assert.doesNotMatch(f.read(), /documentId/)
    f.store.renameDesk('desk', 'Try cleanup')
    await tick()
    assert.deepEqual([reads, clears], [2, 2])
    assert.equal(JSON.parse(f.read()).desks[0].name, 'Try cleanup')
  } finally { stop() }
})
