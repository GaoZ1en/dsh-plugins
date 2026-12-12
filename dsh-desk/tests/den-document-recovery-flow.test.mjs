import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, mkdir, writeFile, readFile, realpath, symlink, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, basename } from 'node:path'
import { createDenFileRuntime, denFileType } from '../src/den-file-model.mjs'
import { createDenState, denActiveFileSheet, denFileSheets } from '../src/den-state.mjs'
import { createDenFilePicks } from '../src/den-file-picks.mjs'
import { denNativeDocumentClient } from '../src/den-native-document-client.mjs'
import { denCaptureNoteQuote, denOfferDraftDownload } from '../src/den-file-view.mjs'
import { denLoadNoteRaster, denLocalNoteLinkPath, denNoteLinkPath, denVerifyNoteLink } from '../src/den-note-links.mjs'
import { createDenNoteMarkdown, denMdProject, denMdStructure } from '../src/den-note-markdown.mjs'
import editor from '../src/vendor/note/editor.cjs'

const hash = value => createHash('sha256').update(value).digest('hex')
const turn = () => new Promise(resolve => setImmediate(resolve))
async function temporary(t) {
  const dir = await mkdtemp(join(tmpdir(), 'desk-doc-test-'))
  t.after(() => rm(dir, { force: true, recursive: true }))
  return realpath(dir)
}

function nativeFixture(path, io) {
  const meta = { name: basename(path), path, type: denFileType(basename(path)) }
  async function bytes(file) {
    assert.equal(file, path)
    try { return await readFile(file) }
    catch (error) { if (error.code === 'ENOENT') throw Error('desk-document/missing'); throw error }
  }
  const bridge = {
    version: 2,
    async pick() { io.push('pick'); return meta },
    async stat({ path }) { io.push('stat'); const value = await bytes(path); return { ...meta, size: value.length, version: hash(value) } },
    async read({ path, version, offset, length }) {
      io.push('read'); const value = await bytes(path)
      if (hash(value) !== version) throw Error('desk-document/conflict')
      return value.subarray(offset, offset + length)
    },
    async save({ path, version, text }) {
      io.push('save'); const value = await bytes(path)
      if (hash(value) !== version) throw Error('desk-document/conflict')
      await writeFile(path, text); return { version: hash(text) }
    },
  }
  return denNativeDocumentClient({ location: { protocol: 'dsh-app:', host: 'app' }, navigator: { platform: 'MacIntel' }, crypto: { randomUUID }, dshDeskDocuments: bridge })
}

test('chosen path survives a cold read failure; CAS retries and draft export preserve both versions', async t => {
  const dir = await temporary(t), path = join(dir, 'observations.md'), io = [], native = nativeFixture(path, io)
  const memory = new Map(), storage = { getItem: key => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value) }
  let serial = 0
  const store = createDenState({ storage, mint: () => `id-${++serial}` })
  assert.ok(store.init({ ready: true, sessionIds: [] }))
  const runtime = createDenFileRuntime({ autosaveMs: Infinity, pollMs: Infinity })
  t.after(() => runtime.dispose())
  const dossiers = id => denFileSheets(store.getSnapshot().desks.flatMap(d => d.boards).find(b => b.id === id))
  const picks = createDenFilePicks({ runtime, sheets: dossiers,
    openSheet: file => store.insertBoard(store.getSnapshot().activeDeskId, { kind: 'file', file }),
    selectSheet: () => true, register: () => assert.fail('initial path must be written as part of the sheet insertion') })
  const id = picks.open(await native.pick())
  assert.equal(dossiers(id)[0].file.path, path)
  const ledger = createDenState({ storage, mint: () => 'fresh-id' })
  assert.ok(ledger.init({ ready: true, sessionIds: [] }))
  assert.equal(denActiveFileSheet(ledger.getSnapshot().desks[0].boards[0]).file.path, path)
  const board = { kind: 'file', ...dossiers(id)[0] }, read = runtime.view(board).getSnapshot
  while (read().loading) await turn()
  assert.equal(read().opened, false); assert.equal(read().error, 'fileMissing'); assert.equal(runtime.canClose(id), true)

  const diskBase = '\ufefforiginal\r\n', draft = '\ufeff草稿\r\n\r\n'
  await writeFile(path, diskBase)
  assert.ok(await runtime.bind(board, native.restore(board.file)), 'retry directly at the stored path, without the OS picker')
  assert.ok(runtime.edit(id, draft))
  const before = io.filter(x => x === 'save').length
  await writeFile(path, 'other editor\r\n')
  for (let attempt = 1; attempt <= 2; attempt++) {
    assert.equal(await runtime.save(id), false)
    assert.equal(io.filter(x => x === 'save').length, before + attempt, 'one stale CAS per explicit save, no retry on divergent bytes')
  }
  assert.equal(io.filter(x => x === 'pick').length, 1)
  assert.equal(read().conflict, true); assert.equal(read().text, draft)
  assert.equal(await readFile(path, 'utf8'), 'other editor\r\n')

  const exported = runtime.captureDraft(id, read())
  let blob, downloaded, revoked
  const anchor = { remove() {}, click() { downloaded = { href: this.href, name: this.download } } }
  const doc = { defaultView: { Blob, setTimeout: fn => fn(), URL: { createObjectURL: value => { blob = value; return 'blob:sheet' }, revokeObjectURL: value => { revoked = value } } },
    createElement: name => { assert.equal(name, 'a'); return anchor }, body: { append: node => assert.equal(node, anchor) } }
  assert.equal(denOfferDraftDownload(doc, exported), true)
  assert.deepEqual(downloaded, { href: 'blob:sheet', name: 'observations - copy.md' })
  assert.equal(revoked, 'blob:sheet')
  assert.deepEqual(new Uint8Array(await blob.arrayBuffer()), new TextEncoder().encode(draft))
  assert.equal(denOfferDraftDownload(undefined, exported), false)
  assert.equal(read().dirty, true); assert.equal(runtime.canClose(id), false)

  await writeFile(path, diskBase)
  assert.ok(await runtime.save(id), 'retry now sees the exact original bytes and may CAS')
  assert.equal(read().dirty, false); assert.equal(await readFile(path, 'utf8'), draft)
  assert.equal(runtime.captureDraft(id, read()), null)
})

test('linked workspace original resolves dot paths to real scoped files, blocks sibling trees and local implicit reads', async t => {
  const temp = await temporary(t), root = join(temp, 'workspace'), notes = join(root, 'notes'), assets = join(root, 'assets')
  await mkdir(notes, { recursive: true }); await mkdir(assets)
  const original = join(notes, 'start.md'), other = join(temp, 'unrelated.png'), reads = []
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j8ioAAAAASUVORK5CYII=', 'base64')
  const markdown = '![](/outside.png)\n![](./../assets/./example.png)\n[[./../assets/article.pdf#page=2|Article]]'
  await writeFile(original, markdown)
  const pdfPath = join(assets, 'article.pdf')
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 120 120] >>']
  let pdf = '%PDF-1.4\n'; const offsets = [0]
  for (const [i, obj] of objects.entries()) { offsets.push(pdf.length); pdf += `${i + 1} 0 obj\n${obj}\nendobj\n` }
  const xref = pdf.length
  pdf += `xref\n0 ${offsets.length}\n0000000000 65535 f \n` + offsets.slice(1).map(n => `${String(n).padStart(10, '0')} 00000 n \n`).join('')
    + `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  await writeFile(pdfPath, pdf)
  await writeFile(join(assets, 'example.png'), png); await writeFile(other, png)
  await symlink(other, join(assets, 'alias.png'))
  const source = { kind: 'workspace', sessionId: 'authorized', path: 'notes/start.md', root, nativePath: original }
  async function disk(sessionId, path) {
    assert.equal(sessionId, 'authorized')
    const absolutePath = await realpath(join(root, path)), bytes = await readFile(absolutePath)
    return { absolutePath, bytes: bytes.length, version: hash(bytes), data: bytes }
  }
  const files = { async stat(...args) { return { ok: true, value: await disk(...args) } },
    async readBytes(id, path, { range }) {
      reads.push(path)
      const stat = await disk(id, path), data = stat.data.subarray(range.offset, range.offset + range.length)
      return { ok: true, value: { ...stat, data, offset: range.offset, eof: range.offset + data.length === stat.bytes } }
    } }
  const adapter = createDenNoteMarkdown(editor, { onOpenLink: () => assert.fail('projection cannot open links') })
  const state = editor.EditorState.create({ doc: await readFile(original, 'utf8'), extensions: [editor.markdown({ extensions: adapter.languageExtensions }), ...adapter.extensions] })
  const parsed = editor.ensureSyntaxTree(state, state.doc.length, 200)
  assert.ok(parsed)
  const model = denMdStructure(state, parsed)
  const embeds = denMdProject(model).flatMap(item => item.widget?.type === 'embed' ? [item.widget.target] : [])
  assert.deepEqual(embeds, ['./../assets/./example.png'])
  const good = await denLoadNoteRaster(files, source, embeds[0])
  assert.equal(good.type, 'image/png'); assert.deepEqual(Buffer.from(await good.arrayBuffer()), png)
  const link = [...model.links.values()].find(value => value.kind === 'wiki')
  assert.equal(link.target, './../assets/article.pdf#page=2')
  assert.deepEqual(await denVerifyNoteLink(files, source, link.target, true), { kind: 'workspace', sessionId: 'authorized', path: 'assets/article.pdf' })
  const pdfIo = [], pdfNative = nativeFixture(pdfPath, pdfIo), pdfGrant = pdfNative.restore({ name: 'article.pdf', type: 'pdf', path: pdfPath })
  const pdfRuntime = createDenFileRuntime({ pollMs: Infinity })
  t.after(() => pdfRuntime.dispose())
  const pdfSheet = { id: 'pdf', file: { name: 'article.pdf', type: 'pdf', path: pdfPath } }
  assert.ok(await pdfRuntime.bind(pdfSheet, pdfGrant))
  assert.equal(new TextDecoder().decode(pdfRuntime.view(pdfSheet).getSnapshot().bytes), pdf)
  assert.deepEqual(pdfIo, ['stat', 'read'])
  assert.equal(await denLoadNoteRaster(files, source, '../assets/alias.png'), null)
  assert.equal(await denLoadNoteRaster(files, { ...source, nativePath: join(temp, 'start.md') }, '../assets/example.png'), null)
  assert.equal(await denLoadNoteRaster(files, { kind: 'local', path: original }, '../assets/example.png'), null)
  assert.deepEqual(reads, ['assets/example.png'])
  for (const invalid of ['../../unrelated.png', '%2Ftmp/main.md', '../assets/%5cimage.md', 'https://example.com/path.md', 'foo/..']) {
    assert.equal(denNoteLinkPath(source, invalid, { wiki: true, raster: invalid.endsWith('.png') }), null, invalid)
  }
  assert.equal(denLocalNoteLinkPath(original, './sub/../linked.md'), join(notes, 'linked.md'))
  assert.equal(denLocalNoteLinkPath(original, '../../else.md'), join(temp, 'else.md'))
  assert.equal(denLocalNoteLinkPath(original, 'image.png'), null)
})

test('quote cannot survive hide, reload or renderer generation changes', () => {
  const file = { name: 'notes.pdf', type: 'pdf' }
  let snapshot = { opened: true }, owner = true, live = true
  const capture = () => denCaptureNoteQuote(file, { page: 4, text: 'exact excerpt', live: () => live }, snapshot, () => snapshot, () => owner)
  const first = capture(); owner = false; assert.equal(first.live(), false)
  owner = true; const second = capture(); snapshot = { opened: true }; assert.equal(second.live(), false)
  const third = capture(); live = false; assert.equal(third.live(), false)
})
