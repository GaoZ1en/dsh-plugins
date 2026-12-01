import test from 'node:test'
import assert from 'node:assert/strict'
import { createDenFileCoordinator } from '../src/den-file-catalog.mjs'
import { createDenFileRuntime } from '../src/den-file-model.mjs'
import { denMakeWorkspaceReader } from '../src/den-file-access.mjs'

const next = () => new Promise(resolve => setImmediate(resolve))
const sources = n => Array.from({ length: n }, (_, i) => ({ id: `sheet-${i}`, file: { type: 'pdf', name: `fixture-${i}.pdf`,
  path: `/notes/fixture-${i}.pdf` } }))
function layout(files, index, visible = true) {
  return { ready: true, activeDeskId: visible ? 'desk' : 'empty', desks: [
    { id: 'desk', activeBoardId: 'pane', boards: [{ id: 'pane', kind: 'file', files, fileId: files[index].id }] }, { id: 'empty', boards: [] }] }
}

test('cycling 32 real runtime PDF records retains only the selected buffer and poll, and restores its exact file', async () => {
  const files = sources(32), timers = new Set(), restored = [], reads = new Map()
  const runtime = createDenFileRuntime({ setIntervalFn(fn) { timers.add(fn); return fn }, clearIntervalFn: fn => timers.delete(fn) })
  const coordinator = createDenFileCoordinator({ runtime, nativeDocument: { restore(file) {
    restored.push(file.path)
    return { handle: { kind: 'file', name: file.name, path: file.path, isNativeDocument: true, async getFile() {
      reads.set(file.name, (reads.get(file.name) ?? 0) + 1)
      const bytes = new TextEncoder().encode(`%PDF-1.4\n${file.name}`)
      return { name: file.name, lastModified: 'v1', size: bytes.length, async arrayBuffer() { return bytes.buffer } }
    } } }
  } } })
  const payloads = () => files.map(sheet => runtime.view({ ...sheet, kind: 'file' }).getSnapshot().bytes).filter(Boolean)
  try {
    for (let i = 0; i < files.length; i++) { coordinator.sync(layout(files, i)); await next(); assert.equal(payloads().length, 1); assert.equal(timers.size, 1) }
    coordinator.sync(layout(files, 0, false)); await next(); assert.equal(payloads().length, 0); assert.equal(timers.size, 0)
    coordinator.sync(layout(files, 0)); await next(); assert.equal(timers.size, 1)
    assert.equal(new TextDecoder().decode(payloads()[0]), '%PDF-1.4\nfixture-0.pdf')
    assert.equal(restored.length, 32, 'reselection reuses the original grant; no new authorization')
    assert.equal(reads.get('fixture-0.pdf'), 2); assert.equal(reads.get('fixture-1.pdf'), 1)
  } finally { coordinator.dispose(); await runtime.dispose() }
  assert.equal(timers.size, 0)
})

test('a retired cold read cannot block another Desk or strand a never-bound PDF on return', async () => {
  const runtime = createDenFileRuntime({ pollMs: Infinity }); const files = sources(3), gate = Promise.withResolvers(), started = []
  const coordinator = createDenFileCoordinator({ runtime, nativeDocument: { restore(file) {
    return { handle: { kind: 'file', name: file.name, path: file.path, isNativeDocument: true, async getFile() {
      started.push(file.name); if (file === files[0].file) await gate.promise
      return { name: file.name, size: 5, lastModified: '1', arrayBuffer: async () => new TextEncoder().encode('%PDF-').buffer }
    } } }
  } } })
  const [a,b,c] = files.map(s => ({ kind: 'file', id: s.id, files: [s], fileId: s.id }))
  const desks = [{ id: 'desk', boards: [a,b], activeBoardId: a.id }, { id: 'other', boards: [c], activeBoardId: c.id }]
  const select = activeDeskId => coordinator.sync({ ready: true, desks, activeDeskId })
  try {
    select('desk'); files.forEach(s => runtime.view({ ...s, kind: 'file' })); await next()
    assert.deepEqual(started, [files[0].file.name]); select('other'); await next()
    assert.ok(started.includes(files[2].file.name), 'new Desk must start before retired read settles')
    gate.resolve(); await next(); select('desk'); await next()
    assert.ok(runtime.view(files[1]).getSnapshot().bytes, 'second never-bound pane must still restore')
  } finally { gate.resolve(); coordinator.dispose(); await runtime.dispose() }
})

test('failed cold open retries on return, and uncertain layout never prunes positions', async () => {
  const files = sources(1), runtime = createDenFileRuntime({ pollMs: Infinity }), pruned = []
  let reads = 0
  const coordinator = createDenFileCoordinator({ runtime, positions: { prune: set => pruned.push([...set]) }, nativeDocument: { restore(file) {
    return { handle: { kind: 'file', name: file.name, path: file.path, isNativeDocument: true, async getFile() {
      if (++reads === 1) throw Object.assign(Error(), { code: 'fileMissing', missing: true })
      return new File(['%PDF-1.4'], file.name)
    } } }
  } } })
  const led = visible => layout(files, 0, visible)
  try {
    coordinator.sync({ ...led(true), storageError: 'storageFailed' }); await next()
    assert.equal(reads, 1); assert.deepEqual(pruned, [])
    assert.equal(runtime.view(files[0]).getSnapshot().error, 'fileMissing')
    coordinator.sync(led(false)); await next()
    coordinator.sync(led(true)); await next()
    assert.equal(reads, 2); assert.deepEqual(pruned, [[]])
    assert.equal(runtime.view(files[0]).getSnapshot().opened, true)
  } finally { coordinator.dispose(); await runtime.dispose() }
})

test('a retired workspace read cannot refill its private byte cache after the sheet hides', async () => {
  const gate = Promise.withResolvers(); let reads = 0, probes = 0
  const reader = denMakeWorkspaceReader({ kind: 'workspace', sessionId: 'fixture', path: 'a.pdf' }, async () => {
    reads++; await gate.promise; return { ok: true, value: { version: 'v1', bytes: 2, data: Uint8Array.of(4, 2), offset: 0, eof: true } }
  }, undefined, async () => { probes++; return { ok: true, value: { version: 'v1', bytes: 2 } } })
  const retired = reader(); reader.dropCache(); gate.resolve(); await assert.rejects(retired, /read-retired/)
  assert.equal((await reader()).size, 2); assert.equal(reads, 2); assert.equal(probes, 0)
  assert.equal((await reader()).size, 2); assert.equal(probes, 1)
})
