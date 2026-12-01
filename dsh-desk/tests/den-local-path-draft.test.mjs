import test from 'node:test'
import assert from 'node:assert/strict'
import { createDenFileRuntime, denFileMeta } from '../src/den-file-model.mjs'
import { denConvertRecoveredPaths } from '../src/den-document-engine.mjs'

for (const disk of ['unchanged disk', 'different disk']) test(`migrated draft compares bytes, not the obsolete token: ${disk}`, async () => {
  const id = '00000000-0000-4000-8000-000000000001', name = 'Notes.md', path = '/docs/Notes.md'
  const board = { id: 'sheet', kind: 'file', file: { name, type: 'note', path } }
  const key = JSON.stringify(['sheet', 'note', name, 'native', id])
  const payload = { key, target: `native:${id}`, version: 'opaque-v1-stat', text: 'new draft', baseline: 'unchanged disk', format: 1 }
  const { next: recovery, unresolved } = denConvertRecoveredPaths(new Map([[key, payload]]), new Map([[id, path]]), denFileMeta)
  assert.equal(unresolved, false)
  const writes = []
  const bytes = new TextEncoder().encode(disk)
  const runtime = createDenFileRuntime({ recovery, pollMs: Infinity, autosaveMs: Infinity })
  try {
    assert.equal(await runtime.bind(board, { handle: { kind: 'file', name, path, isNativeDocument: true,
      async getFile() { return { name, size: bytes.length, lastModified: 'v2-content', async arrayBuffer() { return bytes.buffer } } },
      async saveVersion(version, text) { writes.push([version, text]); return 'v2-saved' },
    } }), true)
    assert.equal(runtime.view(board).getSnapshot().text, payload.text)
    if (disk === payload.baseline) {
      assert.equal(runtime.view(board).getSnapshot().conflict, false)
      assert.equal(await runtime.save(board.id), true)
      assert.deepEqual(writes, [['v2-content', payload.text]])
    } else {
      assert.equal(runtime.view(board).getSnapshot().conflict, true)
      assert.equal(await runtime.save(board.id), false)
      assert.deepEqual(writes, [])
    }
  } finally { await runtime.dispose() }
})
