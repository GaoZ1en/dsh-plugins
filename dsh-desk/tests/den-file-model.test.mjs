import assert from 'node:assert/strict'
import test from 'node:test'
import { createDenFileRuntime, denFileMeta, denFileQuote } from '../src/den-file-model.mjs'
import { createDenFileQuoteRouter } from '../src/den-file-quote.mjs'
import { denChooseFile, denPrepareFileGrant } from '../src/den-file-access.mjs'

const note = { id: 'note-1', file: { name: 'note.md', type: 'note' } }
const file = (name, text, version = 1) => new File([text], name, { lastModified: version })

function makeHandle(name, original, { deny = false, beforeCloseCheck } = {}) {
  let disk = original, version = 1
  const calls = []
  const handle = { kind: 'file', name,
    async getFile() { const blob = file(name, disk, version); return blob },
    async requestPermission(options) { calls.push(options.mode); return deny ? 'denied' : 'granted' },
    async createWritable() {
      let stage
      return { async write(text) { stage = text; beforeCloseCheck?.() }, async close() { disk = stage; version++; calls.push('commit') }, async abort() { calls.push('abort') } }
    },
  }
  return { handle, calls, get disk() { return disk }, external(text) { disk = text; version++ } }
}

test('selection and layout descriptors carry no mutable handles or policy grants', async () => {
  const grant = makeHandle('note.md', 'text').handle
  assert.deepEqual(await denChooseFile({ showOpenFilePicker: async () => [grant] }), { name: 'note.md', handle: grant })
  assert.equal(denFileMeta({ name: 'note.md', type: 'note', draft: 'draft', handle: grant, source: { kind: 'workspace', path: '../note.md', sessionId: 's' } }), null)
  assert.deepEqual(denFileMeta({ ...note.file, path: '/notes/note.md', draft: 'draft', handle: grant }), { ...note.file, path: '/notes/note.md' })
  assert.equal(denFileMeta({ name: '/absolute/file.md', type: 'note' }), null)
  assert.deepEqual(denFileMeta({ name: 'article.pdf', type: 'pdf', page: 18, zoom: 1.6, data: [222] }), { name: 'article.pdf', type: 'pdf', page: 18, zoom: 1.6 })
})

test('only picker-granted Markdown handles authorize editing, not API presence or PDFs', async () => {
  const denied = makeHandle('note.md', 'unchanged', { deny: true })
  const grant = await denPrepareFileGrant({ name: 'note.md', handle: denied.handle })
  const pdf = makeHandle('preprint.pdf', '%PDF-fixture')
  await denPrepareFileGrant({ name: 'preprint.pdf', handle: pdf.handle })
  assert.deepEqual(pdf.calls, [])
  assert.equal(grant.writeGranted, false)
  const runtime = createDenFileRuntime()
  try {
    assert.equal(await runtime.bind(note, grant), true)
    assert.equal(runtime.view(note).getSnapshot().canAuthorize, true)
    assert.equal(runtime.edit(note.id, 'never written'), false)
    assert.equal(await runtime.authorize(note.id), false)
    assert.equal(await runtime.save(note.id), false)
    assert.equal(denied.disk, 'unchanged')
  } finally { await runtime.dispose() }
})

test('a selected file copy is read-only; an exact handle saves only on request', async () => {
  const grants = makeHandle('note.md', '\uFEFF---\r\n---\r\n[[ref]]')
  const runtime = createDenFileRuntime()
  try {
    assert.equal(await runtime.bind(note, { file: await grants.handle.getFile() }), true)
    assert.equal(runtime.edit(note.id, 'refused'), false)
    assert.equal(await runtime.bind(note, { handle: grants.handle }), true)
    assert.equal(runtime.edit(note.id, 'still refused'), false)
    assert.equal(await runtime.authorize(note.id), true)
    const text = runtime.view(note).getSnapshot().text
    assert.equal(text, '\uFEFF---\r\n---\r\n[[ref]]')
    assert.ok(runtime.edit(note.id, text + '\r\n$$x^2$$'))
    assert.equal(runtime.canClose(note.id), false)
    assert.deepEqual(grants.calls, ['readwrite'])
    assert.equal(await runtime.save(note.id), true)
    assert.deepEqual(grants.calls, ['readwrite', 'readwrite', 'commit'])
    assert.equal(grants.disk, text + '\r\n$$x^2$$')
    assert.equal(runtime.canClose(note.id), true)
  } finally { await runtime.dispose() }
})

test('save detects intervening disk content, aborts staged bytes and preserves both drafts', async () => {
  const grants = makeHandle('note.md', 'baseline', { beforeCloseCheck: () => grants.external('other app') })
  const runtime = createDenFileRuntime()
  try {
    await runtime.bind(note, { handle: grants.handle, writeGranted: true })
    runtime.edit(note.id, 'my changes')
    assert.equal(await runtime.save(note.id), false)
    assert.equal(runtime.view(note).getSnapshot().conflict, true)
    assert.equal(runtime.view(note).getSnapshot().text, 'my changes')
    assert.equal(grants.disk, 'other app')
    assert.deepEqual(grants.calls, ['readwrite', 'abort'])
    assert.equal(await runtime.reload(note.id), false)
    assert.equal(await runtime.reload(note.id, true), true)
    assert.equal(runtime.view(note).getSnapshot().text, 'other app')
  } finally { await runtime.dispose() }
})

test('granted notes debounce saves without prompting and stop on external edits', async () => {
  const jobs = new Set()
  const grants = makeHandle('note.md', 'baseline')
  const runtime = createDenFileRuntime({ setTimeoutFn(fn) { jobs.add(fn); return fn }, clearTimeoutFn(fn) { jobs.delete(fn) } })
  const flush = async () => { for (const fn of [...jobs]) { jobs.delete(fn); fn() }; await new Promise(resolve => setImmediate(resolve)) }
  try {
    assert.equal(await runtime.bind(note, { handle: grants.handle, writeGranted: true }), true)
    runtime.edit(note.id, 'a'); runtime.edit(note.id, 'ab')
    assert.equal(jobs.size, 1)
    assert.deepEqual(grants.calls, [])
    await flush()
    assert.equal(grants.disk, 'ab')
    assert.deepEqual(grants.calls, ['commit'])
    grants.external('Obsidian edit')
    runtime.edit(note.id, 'my draft')
    await flush()
    assert.equal(grants.disk, 'Obsidian edit')
    assert.equal(runtime.view(note).getSnapshot().text, 'my draft')
    assert.equal(runtime.view(note).getSnapshot().conflict, true)
    assert.equal(jobs.size, 0)
  } finally { await runtime.dispose() }
})

test('selected file text is offered only to the chosen available composer and never submitted', () => {
  const router = createDenFileQuoteRouter()
  const observed = []
  const a = router.register('a', text => { observed.push(['a', text]); return true })
  const b = router.register('b', text => { observed.push(['b', text]); return true })
  const quote = denFileQuote({ name: 'article.pdf', type: 'pdf' }, { page: 9, text: 'the assumption' })
  assert.equal(router.insert('gone', quote), false)
  assert.deepEqual(observed, [])
  assert.equal(router.insert('b', quote), true)
  assert.deepEqual(observed, [['b', 'article.pdf · 9\n\nthe assumption']])
  a(); b()
  assert.equal(router.insert('b', quote), false)
  router.dispose()
})
