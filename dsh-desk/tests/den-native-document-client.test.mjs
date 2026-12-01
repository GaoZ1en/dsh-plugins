import test from 'node:test'
import assert from 'node:assert/strict'
import { createDenFileRuntime, denFileMeta } from '../src/den-file-model.mjs'
import { denMatchesPickedDocument, denNativeDocumentClient, denPickLocalDocument } from '../src/den-native-document-client.mjs'
import { denFileRuntimeBoards } from '../src/den-controller.mjs'

const notePath = '/docs/Example.md'
const pdfPath = '/docs/Example.pdf'
const scope = { location: new URL('dsh-app://app/'), navigator: { platform: 'MacIntel' }, crypto }
const encode = string => new TextEncoder().encode(string)

function nativeFixture() {
  const files = new Map([
    [notePath, { name: 'Example.md', type: 'note', version: '1', bytes: encode('Example $x$') }],
    [pdfPath, { name: 'Example.pdf', type: 'pdf', version: '1', bytes: new Uint8Array(512 * 1024 + 7) }],
  ])
  files.get(pdfPath).bytes.set(encode('%PDF-1.7\n'))
  const calls = []
  const bridge = {
    version: 2,
    pick({ type, requestId }) {
      calls.push(['pick', { type, requestId }])
      const path = type === 'pdf' ? pdfPath : notePath
      const { name, type: actual, version, bytes } = files.get(path)
      return { path, name, type: actual, version, size: bytes.length }
    },
    stat(args) {
      calls.push(['stat', args]); const file = files.get(args.path)
      if (!file) throw Error('Error invoking remote method: Error: desk-document/missing')
      return { path: args.path, name: file.name, type: file.type, size: file.bytes.length, version: file.version }
    },
    read(args) {
      calls.push(['read', args]); const file = files.get(args.path)
      if (file.version !== args.version) throw Error('desk-document/conflict')
      return file.bytes.slice(args.offset, args.offset + args.length)
    },
    save(args) {
      calls.push(['save', args]); const file = files.get(args.path)
      if (file.version !== args.version) throw Error('desk-document/conflict')
      file.bytes = encode(args.text); file.version = String(Number(file.version) + 1)
      return { version: file.version }
    },
  }
  const create = overrides => denNativeDocumentClient({ ...scope, dshDeskDocuments: bridge, ...overrides })
  return { files, calls, bridge, create }
}

test('bridge available only in the local desktop and exact supported version', () => {
  const { create, bridge } = nativeFixture()
  assert.ok(create())
  for (const location of ['http://127.0.0.1:9876/', 'https://app/', 'dsh-app://other/', 'dsh-app://app:8080/'])
    assert.equal(create({ location: new URL(location) }), null)
  assert.equal(create({ navigator: { platform: 'Win32' } }), null)
  assert.equal(create({ dshDeskDocuments: { ...bridge, version: 1 } }), null)
  assert.equal(create({ dshDeskDocuments: undefined }), null)
})

test('one-off fallback is read-only preview, not a hidden fallback after native picker cancellation', async () => {
  let previews = 0
  const preview = async () => { previews++; return { file: { name: 'Example.md' }, name: 'Example.md' } }
  assert.equal(await denPickLocalDocument({ pick: async () => null }, preview), null)
  assert.equal(await denPickLocalDocument(null, preview, { editOriginal: true }), null)
  const grant = await denPickLocalDocument(null, preview)
  assert.equal(grant.name, 'Example.md'); assert.equal(grant.writeGranted, undefined); assert.equal(grant.path, undefined)
  assert.equal(previews, 1)
})

test('cancel uses the current request ID and discards a late picker result', async () => {
  const { create, bridge } = nativeFixture()
  const abort = new AbortController()
  let choose, picked, cancelled
  bridge.pick = args => { picked = args; return new Promise(resolve => { choose = resolve }) }
  bridge.cancel = args => { cancelled = args; return true }
  const pending = create().pick(abort.signal, 'pdf')
  abort.abort()
  assert.equal(await pending, null)
  assert.deepEqual(cancelled, { requestId: picked.requestId })
  assert.equal(picked.type, 'pdf')
  choose({ path: pdfPath, name: 'Example.pdf', type: 'pdf' })
})

test('exact descriptor stat and bounded slices restore PDF without invoking a picker', async () => {
  const { create, calls, files, bridge } = nativeFixture()
  const file = { name: 'Example.pdf', type: 'pdf', path: pdfPath, page: 5, zoom: 1.25 }
  const doc = create().restore(file)
  assert.equal(doc.writeGranted, undefined)
  assert.equal(doc.handle.saveVersion, undefined)
  assert.deepEqual(new Uint8Array(await (await doc.handle.getFile()).arrayBuffer()), files.get(pdfPath).bytes)
  assert.deepEqual(calls, [['stat', { path: pdfPath }],
    ['read', { path: pdfPath, version: '1', offset: 0, length: 512 * 1024 }],
    ['read', { path: pdfPath, version: '1', offset: 512 * 1024, length: 7 }]])
  assert.equal(create().restore({ ...file, path: 'relative/Example.pdf' }), null)
  assert.equal(create().restore({ ...file, name: 'Unrelated.pdf' }), null)
  await assert.rejects(create().restore({ ...file, path: '/some/Example.pdf' }).handle.getFile(), { code: 'fileMissing', missing: true })
  bridge.read = () => new Uint8Array(2)
  await assert.rejects((await doc.handle.getFile()).arrayBuffer(), { code: 'fileReadFailed' })
})

test('closing a board stops future read slices without forgetting the registered document', async () => {
  const { create, bridge, files } = nativeFixture()
  let finish, reads = 0
  bridge.read = () => { reads++; return new Promise(resolve => { finish = resolve }) }
  const file = { name: 'Example.pdf', type: 'pdf', path: pdfPath }
  const doc = create().restore(file)
  const snapshot = await doc.handle.getFile()
  const read = snapshot.arrayBuffer()
  doc.release()
  finish(files.get(pdfPath).bytes.slice(0, 512 * 1024))
  await assert.rejects(read, { name: 'AbortError' })
  assert.equal(reads, 1)
  assert.equal((await create().restore(file).handle.getFile()).name, 'Example.pdf')
})

test('native autosave uses loaded version in the main-process compare-and-save', async () => {
  const { create, calls, files } = nativeFixture()
  const file = denFileMeta(await create().pick())
  assert.deepEqual(file, { name: 'Example.md', type: 'note', path: notePath })
  const board = { id: 'board', kind: 'file', file }
  const runtime = createDenFileRuntime({ autosaveMs: Infinity })
  try {
    assert.equal(await runtime.bind(board, create().restore(board.file)), true)
    const { getSnapshot } = runtime.view(board)
    assert.equal(getSnapshot().readOnly, false)
    assert.equal(getSnapshot().text, 'Example $x$')
    assert.equal(getSnapshot().canAuthorize, undefined)
    const ioLength = calls.length
    assert.equal(runtime.edit(board.id, 'Edited'), true)
    assert.equal(await runtime.save(board.id, true), true)
    assert.deepEqual(calls.slice(ioLength), [['save', { path: notePath, version: '1', text: 'Edited' }]])
    assert.equal(runtime.edit(board.id, 'My draft'), true)
    files.get(notePath).version = '3'; files.get(notePath).bytes = encode('Externally edited')
    assert.equal(await runtime.save(board.id), false)
    assert.equal(getSnapshot().error, 'fileConflict')
    assert.equal(getSnapshot().text, 'My draft')
    assert.equal(new TextDecoder().decode(files.get(notePath).bytes), 'Externally edited')
    assert.deepEqual(calls.slice(ioLength + 1), [
      ['save', { path: notePath, version: '2', text: 'My draft' }],
      ['stat', { path: notePath }],
      ['read', { path: notePath, version: '3', offset: 0, length: encode('Externally edited').length }],
    ], 'explicit save checked the old version before reading the divergent bytes')
    assert.equal(await runtime.reload(board.id, true), true)
    assert.equal(getSnapshot().text, 'Externally edited')
  } finally { await runtime.dispose() }
})

test('a cold sibling waits for selection and a live sibling cannot erase a native note draft', async () => {
  const { create, calls } = nativeFixture(), native = create()
  const files = [{ id: 'note', file: { name: 'Example.md', type: 'note', path: notePath } },
    { id: 'pdf', file: { name: 'Example.pdf', type: 'pdf', path: pdfPath, page: 5, zoom: 1.25 } }]
  const board = { id: 'reading', kind: 'file', files, fileId: 'note' }
  const state = { activeDeskId: 'desk', desks: [{ id: 'desk', activeBoardId: board.id, boards: [board] }] }
  const runtime = createDenFileRuntime({ autosaveMs: Infinity })
  try {
    const [note] = denFileRuntimeBoards(state, true)
    assert.equal(await runtime.bind(note, native.restore(note.file)), true)
    assert.deepEqual(calls.filter(([kind]) => kind === 'stat').map(([, args]) => args.path), [notePath])
    assert.equal(runtime.edit(note.id, 'Draft kept when switching'), true)
    board.fileId = 'pdf'
    const [pdf] = denFileRuntimeBoards(state, true)
    assert.equal(await runtime.bind(pdf, native.restore(pdf.file)), true)
    assert.equal(runtime.view(pdf).getSnapshot().readOnly, true)
    assert.equal(runtime.view(note).getSnapshot().text, 'Draft kept when switching')
    assert.equal(runtime.view(note).getSnapshot().dirty, true)
    runtime.syncBoards([note])
    assert.equal(runtime.view(note).getSnapshot().text, 'Draft kept when switching')
    assert.deepEqual(calls.filter(([kind]) => kind === 'stat').map(([, args]) => args.path), [notePath, pdfPath])
    assert.equal(calls.some(([kind]) => kind === 'pick'), false)
  } finally { await runtime.dispose() }
})

test('snapshot-only boards accept matching names and types; path-backed boards keep their exact path', () => {
  const file = { name: 'Example.md', type: 'note' }
  const picked = { ...file, path: notePath }
  assert.equal(denMatchesPickedDocument(file, picked), true)
  assert.equal(denMatchesPickedDocument(file, { ...picked, name: 'Sibling.md' }), false)
  assert.equal(denMatchesPickedDocument(file, { ...picked, type: 'pdf' }), false)
  assert.equal(denMatchesPickedDocument({ ...file, path: notePath }, picked), true)
  assert.equal(denMatchesPickedDocument({ ...file, path: pdfPath }, picked), false)
  assert.equal(denMatchesPickedDocument({ ...file, path: notePath }, { ...file }), false)
})

test('persist local paths without handles or bytes, preserving legacy ID only for conversion', () => {
  const documentId = '00000000-0000-4000-8000-000000000001'
  const raw = { name: 'Example.md', type: 'note', documentId, path: notePath, body: 'text', version: 'a' }
  assert.deepEqual(denFileMeta(raw), { name: 'Example.md', type: 'note', path: notePath })
  assert.deepEqual(denFileMeta({ ...raw, path: undefined }), { name: 'Example.md', type: 'note', documentId })
  assert.equal(nativeFixture().create().restore({ ...raw, path: undefined }), null)
  const source = { kind: 'workspace', sessionId: 'old', path: 'notes/Example.md' }
  assert.deepEqual(denFileMeta({ ...raw, source }), { name: 'Example.md', type: 'note', source, path: notePath })
  assert.equal(denFileMeta({ ...raw, source: { ...source, path: notePath } }), null)
})
