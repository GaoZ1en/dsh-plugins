import assert from 'node:assert/strict'
import test from 'node:test'
import { createDenFileRuntime } from '../src/den-file-model.mjs'

test('undo to the old baseline after a real conflict cannot silently discard the draft', async t => {
  const id = 'sheet', name = 'Synthetic.md', path = `/notes/${name}`
  const board = { id, kind: 'file', file: { name, type: 'note', path } }
  const original = 'original', external = 'external', recovery = new Map()
  let text = original, version = 'v1', attempts = 0, tick
  const grant = { writeGranted: true, handle: { kind: 'file', name, path, isNativeDocument: true,
    async getFile() {
      const bytes = new TextEncoder().encode(text)
      return { name, size: bytes.length, lastModified: version, arrayBuffer: async () => bytes.buffer }
    },
    async saveVersion(expected, draft) {
      attempts++
      if (expected !== version) throw Object.assign(Error('stale'), { code: 'fileConflict' })
      text = draft; return version = `${version}+1`
    },
  } }
  const start = () => createDenFileRuntime({ recovery, autosaveMs: Infinity,
    setIntervalFn(fn) { tick = fn; return fn }, clearIntervalFn() { tick = null } })
  let runtime = start()
  t.after(() => runtime.dispose())
  const snapshot = () => runtime.view(board).getSnapshot()
  function protectedDraft(expected) {
    const state = snapshot()
    assert.equal(state.text, expected)
    assert.equal(state.conflict, true)
    assert.equal(state.dirty, true)
    assert.equal(runtime.canClose(id), false)
    assert.equal(runtime.hasDirty(), true)
  }

  assert.ok(await runtime.bind(board, grant))
  assert.ok(runtime.edit(id, 'draft'))
  text = external; version = 'v2'
  assert.equal(await runtime.save(id), false)
  protectedDraft('draft')
  assert.ok(runtime.edit(id, 'draft!'))
  protectedDraft('draft!')
  assert.ok(runtime.edit(id, original)) // editor undo after the failed save, not during it
  protectedDraft(original)
  assert.equal(await runtime.reload(id), false, 'unconfirmed reload is not a discard')
  tick(); await new Promise(resolve => setImmediate(resolve))
  protectedDraft(original)
  await runtime.setActiveSheets([]); await runtime.setActiveSheets([id])
  protectedDraft(original)

  await runtime.dispose()
  assert.equal(recovery.get(id)?.text, original)
  runtime = start()
  assert.equal(runtime.canClose(id), false, 'parked draft also guards close before materialization')
  protectedDraft(original)
  assert.ok(await runtime.bind(board, grant))
  protectedDraft(original)
  assert.ok(await runtime.reload(id, true), 'explicitly confirmed discard accepts the external bytes')
  assert.equal(snapshot().text, external)
  assert.equal(snapshot().dirty, false)
  assert.equal(snapshot().conflict, false)
  assert.equal(runtime.canClose(id), true)
  assert.equal(runtime.hasDirty(), false)
  assert.equal(text, external)
  assert.equal(attempts, 1, 'only the rejected conditional write reached disk; no retry or autosave overwrote it')
})
