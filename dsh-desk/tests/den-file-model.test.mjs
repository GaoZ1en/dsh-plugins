import assert from 'node:assert/strict'
import test from 'node:test'
import { createDenFileRuntime, denFileMeta, denFileQuote } from '../src/den-file-model.mjs'
import { createDenFileQuoteRouter } from '../src/den-file-quote.mjs'
import { denChooseFile } from '../src/den-file-access.mjs'

const note = { id: 'note-1', file: { name: 'note.md', type: 'note' } }
const file = (name, text, version = 1) => new File([text], name, { lastModified: version })

test('file input produces a one-off snapshot and never calls File System Access', async () => {
  const picked = file('note.md', 'text')
  const handlers = new Map()
  const input = { value: '', files: [picked], addEventListener: (event, fn) => handlers.set(event, fn),
    removeEventListener: event => handlers.delete(event), click: () => handlers.get('change')() }
  assert.deepEqual(await denChooseFile({ showOpenFilePicker: () => assert.fail('unexpected persistent grant') }, input), { name: 'note.md', file: picked })
  assert.equal(handlers.size, 0)
  const unsafe = { kind: 'file', name: 'note.md', getFile: () => assert.fail('browser handle not accepted'), createWritable: () => assert.fail('unexpected write stream') }
  const runtime = createDenFileRuntime()
  try {
    assert.ok(await runtime.bind(note, { file: picked }))
    assert.equal(await runtime.bind(note, { handle: unsafe, writeGranted: true }), false)
    assert.equal(runtime.edit(note.id, 'not writably bound'), false)
    assert.equal(await runtime.save(note.id), false)
    assert.equal(runtime.view(note).getSnapshot().text, 'text')
  } finally { await runtime.dispose() }
  assert.equal(denFileMeta({ name: 'note.md', type: 'note', draft: 'draft', source: { kind: 'workspace', path: '../note.md', sessionId: 's' } }), null)
  assert.deepEqual(denFileMeta({ ...note.file, path: '/notes/note.md', draft: 'draft', handle: unsafe }), { ...note.file, path: '/notes/note.md' })
  assert.equal(denFileMeta({ name: '/absolute/file.md', type: 'note' }), null)
  assert.deepEqual(denFileMeta({ name: 'article.pdf', type: 'pdf', page: 18, zoom: 1.6, data: [222] }), { name: 'article.pdf', type: 'pdf', page: 18, zoom: 1.6 })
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


test('an invalidated destination does not redirect a captured quote into a replacement composer', () => {
  const router = createDenFileQuoteRouter(), writes = []
  const first = router.register('session', text => { writes.push(text); return true })
  const target = router.target('session')
  first()
  router.register('session', () => assert.fail('replacement composer is not the chosen destination'))
  assert.equal(target.live(), false)
  assert.equal(router.insert('session', { text: 'excerpt', source: 'note.md' }, target), false)
  assert.deepEqual(writes, [])
})
