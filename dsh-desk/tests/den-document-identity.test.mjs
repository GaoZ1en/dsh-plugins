import test from 'node:test'
import assert from 'node:assert/strict'
import { createDenActions, createDenSignal, denLocate } from '../src/den-controller.mjs'
import { createDenState, denFileSheets } from '../src/den-state.mjs'
import { createDenFileRuntime } from '../src/den-file-model.mjs'

const note = { type: 'note', name: 'Synthetic.md' }
const localPath = n => `/dir-${n}/${note.name}`
const turn = () => new Promise(resolve => setImmediate(resolve))
const textFile = text => ({ name: note.name, size: Buffer.byteLength(text), lastModified: 'version-1',
  arrayBuffer: async () => new TextEncoder().encode(text).buffer })
function pick(n, { gate, text = 'preview' } = {}) {
  const path = localPath(n), calls = { reads: 0, releases: 0, writes: 0 }
  const grant = { ...note, path, writeGranted: true, release() { calls.releases++ },
    handle: { kind: 'file', name: note.name, isNativeDocument: true, path,
      async getFile() { calls.reads++; await gate; return textFile(text) },
      async saveVersion() { calls.writes++; return 'version-2' } } }
  return { grant, calls }
}
function setup(t, entries = new Map()) {
  const storage = { getItem: k => entries.get(k) ?? null, setItem: (k, v) => entries.set(k, v) }
  let serial = 0
  const store = createDenState({ storage, mint: () => `synthetic-${++serial}` })
  const runtime = createDenFileRuntime({ pollMs: Infinity, autosaveMs: Infinity })
  const actions = createDenActions({ store, storage, fileRuntime: runtime, sessionList: createDenSignal({ phase: 'ready', ids: [], byId: {} }),
    workspaceList: createDenSignal({ phase: 'ready' }), workspace: createDenSignal({ tabs: [] }), layout: { panelInfo: createDenSignal({ activePanelId: null }) } })
  const board = id => denLocate(store.getSnapshot(), id)?.board
  const file = (id, sheet = id) => denFileSheets(board(id)).find(entry => entry.id === sheet)?.file
  const row = (id, sheet = id) => ({ kind: 'file', id: sheet, file: file(id, sheet) })
  const state = (id, sheet = id) => runtime.view(row(id, sheet)).getSnapshot()
  const preview = async (id, sheet = id, release) => assert.equal(await runtime.bind(row(id, sheet), { file: textFile('preview'), release }), true)
  t.after(async () => { actions.dispose(); await runtime.dispose() })
  return { actions, store, runtime, board, file, row, state, preview }
}

test('legacy reservation wins before its first await; a sibling rebind and initial picker release without reading', async t => {
  const { actions, runtime, board, file, state, preview } = setup(t)
  const first = actions.openFile(note), second = actions.openFile(note, first)
  await preview(first); await preview(first, second)
  const slow = Promise.withResolvers(), a = pick(1, { gate: slow.promise }), b = pick(1), c = pick(1)
  const job = actions.rebindPickedFile(first, first, a.grant, true)
  assert.equal(await actions.rebindPickedFile(first, second, b.grant, true), true)
  assert.equal(actions.openPickedFile(c.grant, first), first)
  assert.equal(board(first).files.length, 2)
  assert.equal(board(first).fileId, first)
  assert.ok(actions.selectFileSheet(first, second))
  assert.equal(file(first).path, localPath(1))
  assert.equal(state(first).readOnly, true)
  slow.resolve(); assert.equal(await job, true)
  assert.equal(board(first).fileId, second, 'async completion must not refocus the winner')
  assert.equal(file(first).path, localPath(1))
  assert.equal(file(first, second).path, undefined)
  assert.ok(runtime.edit(first, 'draft')); assert.equal(await runtime.save(first), true)
  assert.equal(runtime.edit(second, 'wrong sheet'), false)
  assert.ok(actions.closeFileSheet(first, first))
  assert.deepEqual(a.calls, { reads: 1, releases: 1, writes: 1 }) // bind reads once; explicit save goes straight to CAS
  for (const loser of [b, c]) assert.deepEqual(loser.calls, { reads: 0, releases: 1, writes: 0 })
})

test('initial picker owns a pending Sheet, while the same path on a different board can commit independently', async t => {
  const { actions, board, file, preview, state } = setup(t)
  const legacy = actions.openFile(note); await preview(legacy)
  const slow = Promise.withResolvers(), a = pick(2, { gate: slow.promise }), b = pick(2), c = pick(2)
  const initial = actions.openPickedFile(a.grant, legacy)
  assert.notEqual(initial, legacy)
  assert.equal(await actions.rebindPickedFile(legacy, legacy, b.grant, true), true)
  assert.equal(board(legacy).fileId, initial)
  const other = actions.openPickedFile(c.grant); await turn()
  assert.equal(file(other).path, localPath(2)); assert.equal(state(other).readOnly, false)
  assert.equal(file(legacy, initial).path, localPath(2))
  slow.resolve(); await turn()
  assert.equal(file(legacy, initial).path, localPath(2))
  assert.equal(state(legacy).text, 'preview'); assert.equal(state(legacy).readOnly, true)
  assert.equal(board(legacy).files.length, 2)
  assert.deepEqual(b.calls, { reads: 0, releases: 1, writes: 0 })
})

test('failed layout writes do not block native reads or versioned saves for new boards, sheets, or rebound previews', async t => {
  const entries = new Map()
  const { actions, store, runtime, file, state, preview } = setup(t, entries)
  const placeholder = actions.openFile(note)
  await preview(placeholder)
  const saved = [...entries]
  const setItem = entries.set.bind(entries)
  entries.set = () => { throw Error('quota') }
  const cas = []
  for (const [i, target] of ['new board', 'new sheet', 'rebind'].entries()) {
    const { grant, calls } = pick(i)
    grant.handle.saveVersion = async (version, draft) => { cas.push([grant.path, version, draft]); return 'saved' }
    const sheet = target === 'rebind' ? placeholder : actions.openPickedFile(grant, target === 'new sheet' ? placeholder : undefined)
    const board = target === 'new board' ? sheet : placeholder
    assert.ok(sheet)
    if (target === 'rebind') assert.equal(await actions.rebindPickedFile(board, sheet, grant, true), true)
    await turn()
    assert.equal(file(board, sheet).path, grant.path)
    assert.equal(calls.reads, 1)
    assert.equal(state(board, sheet).text, 'preview')
    assert.equal(store.getSnapshot().storageError, 'storageFailed')
    assert.ok(runtime.edit(sheet, target))
    assert.ok(await runtime.save(sheet))
    assert.deepEqual(cas.at(-1), [grant.path, 'version-1', target])
    assert.deepEqual([...entries], saved)
  }
  entries.set = setItem
  assert.ok(store.retryStorage())
  assert.equal(store.getSnapshot().storageError, null)
})

test('rejected commit keeps the old preview binding and releases the candidate; retry can store the path', async t => {
  const { actions, store, runtime, file, state, preview } = setup(t)
  const id = actions.openFile(note)
  let oldReleases = 0
  await preview(id, id, () => { oldReleases++ })
  const bad = pick(3), retry = pick(3), update = store.updateFilePath
  store.updateFilePath = () => false
  assert.equal(await actions.rebindPickedFile(id, id, bad.grant, true), false)
  assert.equal(file(id).path, undefined); assert.equal(state(id).boundLocalPath, undefined)
  assert.equal(state(id).text, 'preview'); assert.equal(state(id).readOnly, true)
  assert.equal(oldReleases, 0); assert.equal(runtime.edit(id, 'denied'), false)
  assert.deepEqual(bad.calls, { reads: 0, releases: 1, writes: 0 })
  assert.equal(await runtime.reload(id), true, 'the old preview still has its reader')
  store.updateFilePath = update
  assert.equal(await actions.rebindPickedFile(id, id, retry.grant, true), true)
  assert.equal(oldReleases, 1); assert.equal(file(id).path, localPath(3))
  assert.equal(retry.calls.releases, 0)
})

test('an explicitly chosen original replaces a same-name preview even when current contents differ', async t => {
  const { actions, file, state, preview } = setup(t)
  const id = actions.openFile(note); await preview(id)
  const notOriginal = pick(4, { text: 'different' })
  assert.equal(await actions.rebindPickedFile(id, id, notOriginal.grant, true), true)
  assert.equal(file(id).path, localPath(4)); assert.equal(state(id).text, 'different')
  assert.equal(state(id).readOnly, false); assert.equal(notOriginal.calls.releases, 0)
  const retry = actions.openPickedFile(pick(4).grant, id); await turn()
  assert.equal(retry, id); assert.equal(file(id).path, localPath(4))
})

test('a closed pending owner cannot commit late or unlock the next owner of the same path', async t => {
  const { actions, file, board } = setup(t)
  const id = actions.openFile(note), firstGate = Promise.withResolvers(), nextGate = Promise.withResolvers()
  const first = pick(5, { gate: firstGate.promise }), next = pick(5, { gate: nextGate.promise }), late = pick(5)
  const firstSheet = actions.openPickedFile(first.grant, id)
  assert.ok(actions.closeFileSheet(id, firstSheet))
  const nextSheet = actions.openPickedFile(next.grant, id)
  assert.notEqual(nextSheet, firstSheet)
  firstGate.resolve(); await turn()
  assert.equal(actions.openPickedFile(late.grant, id), nextSheet)
  assert.equal(file(id, nextSheet).path, localPath(5))
  nextGate.resolve(); await turn()
  assert.equal(file(id, nextSheet).path, localPath(5)); assert.equal(board(id).files.length, 2)
  assert.equal(first.calls.releases, 1); assert.equal(next.calls.releases, 0)
  assert.deepEqual(late.calls, { reads: 0, releases: 1, writes: 0 })
})

test('failed initial read retains the selected path without granting writable bytes', async t => {
  const { actions, board, state, file } = setup(t)
  const failure = pick(7), retry = pick(7)
  failure.grant.handle.getFile = async () => { throw Error('synthetic read failure') }
  const id = actions.openPickedFile(failure.grant); await turn()
  assert.equal(file(id).path, localPath(7)); assert.equal(state(id).readOnly, true)
  assert.equal(state(id).opened, false); assert.equal(failure.calls.releases, 1)
  assert.equal(await actions.rebindPickedFile(id, id, retry.grant), true)
  assert.equal(board(id).files.length, 1); assert.equal(file(id).path, localPath(7))
  assert.equal(state(id).readOnly, false)
})

test('reselecting a committed original preserves its draft; a mismatched grant descriptor is refused before reading', async t => {
  const { actions, runtime, board, state } = setup(t)
  const a = pick(8), invalid = pick(9), duplicate = pick(8)
  const id = actions.openPickedFile(a.grant); await turn()
  assert.ok(runtime.edit(id, 'unsaved draft'))
  assert.equal(actions.openPickedFile({ ...invalid.grant, path: localPath(10) }, id), false)
  assert.equal(actions.openPickedFile(duplicate.grant, id), id)
  assert.equal(board(id).files.length, 1); assert.equal(state(id).text, 'unsaved draft')
  for (const rejected of [invalid, duplicate]) assert.deepEqual(rejected.calls, { reads: 0, releases: 1, writes: 0 })
  assert.equal(a.calls.releases, 0)
})

test('workspace preview persists the chosen original alongside scoped provenance', async t => {
  const { actions, runtime, board, file, row, state } = setup(t)
  const source = { kind: 'workspace', sessionId: 'synthetic-session', path: note.name }
  const id = actions.openFile({ ...note, source }), sibling = actions.openFile(note, id)
  assert.equal(await runtime.bind(row(id), { reader: async () => textFile('preview') }), true)
  const original = pick(6), duplicate = pick(6)
  assert.equal(await actions.rebindPickedFile(id, id, original.grant, true), true)
  assert.equal(file(id).path, localPath(6)); assert.deepEqual(file(id).source, source)
  assert.equal(state(id).boundLocalPath, localPath(6)); assert.equal(state(id).readOnly, false)
  assert.equal(actions.openPickedFile(duplicate.grant, id), id)
  assert.equal(board(id).files.length, 2); assert.equal(file(id, sibling).path, undefined)
  assert.deepEqual(duplicate.calls, { reads: 0, releases: 1, writes: 0 })
  assert.ok(actions.closeFileSheet(id, id)); assert.equal(original.calls.releases, 1)
  const newSheet = actions.openPickedFile(pick(6).grant, id); await turn()
  assert.equal(file(id, newSheet).path, localPath(6))
})
