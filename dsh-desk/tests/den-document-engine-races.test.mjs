import test from 'node:test'
import assert from 'node:assert/strict'
import { createDenFileRuntime } from '../src/den-file-model.mjs'

const localPath = name => `/notes/${name}`
const board = (id, name, meta) => ({ id, kind: 'file', file: { name, type: name.endsWith('.md') ? 'note' : 'pdf', ...meta } })
const tick = () => new Promise(resolve => setImmediate(resolve))
const gate = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b }); return { resolve, reject, promise } }
const bytes = text => new TextEncoder().encode(text)
const file = (text, name = 'page.pdf', v = 'one') => ({ name, size: bytes(text).length, lastModified: v, async arrayBuffer() { return bytes(text).buffer } })
const snapshot = (runtime, b) => runtime.view(b).getSnapshot()

for (const source of ['workspace', 'registered']) {
  test(`hiding the first ${source} PDF read truncates old ranges but preserves the existing identity`, async () => {
    const b = board('pdf', 'page.pdf', source === 'workspace' ? { source: { kind: 'workspace', sessionId: 'session', path: 'page.pdf' } }
      : source === 'registered' ? { path: localPath('page.pdf') } : {}), runtime = createDenFileRuntime({ pollMs: Infinity })
    const range = gate(); let reads = 0, drops = 0, releases = 0
    const read = async () => ++reads === 1 ? { ...file('%PDF-test'), arrayBuffer: () => range.promise } : file('%PDF-second')
    const dropCache = () => { drops++; range.reject(Error('retired range')) }
    const grant = source === 'workspace' ? { reader: Object.assign(read, { dropCache }) }
      : { handle: { name: b.file.name, kind: 'file', isNativeDocument: true, path: localPath(b.file.name), getFile: read, dropCache } }
    try {
      const binding = runtime.bind(b, { ...grant, release: () => releases++ }); await tick()
      await runtime.setActiveSheets([]); await tick()
      assert.ok(drops > 0); assert.equal(reads, 1); assert.equal(releases, 0)
      assert.equal(snapshot(runtime, b).bytes, undefined)
      assert.ok(await binding, 'already authorized reader can be retained suspended')
      await runtime.setActiveSheets([b.id]); assert.ok(await binding)
      assert.equal(reads, 2)
      assert.equal(new TextDecoder().decode(snapshot(runtime, b).bytes), '%PDF-second')
    } finally { await runtime.dispose() }
    assert.equal(releases, 1)
  })
}

test('one runtime ticker covers all selected sheets, hidden notes stay writable, reselection checks the exact baseline', async () => {
  const jobs = new Set(), runtime = createDenFileRuntime({ autosaveMs: Infinity,
    setIntervalFn(fn) { jobs.add(fn); return fn }, clearIntervalFn(fn) { jobs.delete(fn) } })
  const a = board('a', 'a.md'), b = board('b', 'b.md'), p = board('p', 'page.pdf'); let disk = 'base', reads = 0
  const grant = { kind: 'file', name: a.file.name, isNativeDocument: true, path: localPath(a.file.name),
    async getFile() { reads++; return file(disk, this.name) }, saveVersion() { assert.fail('no write expected') } }
  try {
    await runtime.bind(a, { handle: grant, writeGranted: true }); await runtime.bind(b, { reader: async () => file('note', 'b.md') }); await runtime.bind(p, { reader: async () => file('%PDF-') })
    assert.equal(jobs.size, 1); await runtime.setActiveSheets([p.id]); assert.equal(jobs.size, 1)
    assert.ok(runtime.edit(a.id, 'draft')); disk = 'different'; [...jobs][0](); await tick()
    assert.equal(reads, 1); assert.equal(snapshot(runtime, a).text, 'draft')
    await runtime.setActiveSheets([a.id, p.id]); assert.equal(reads, 2); assert.equal(snapshot(runtime, a).conflict, true)
    assert.equal(jobs.size, 1); await runtime.setActiveSheets([]); assert.equal(jobs.size, 0)
  } finally { await runtime.dispose() }
})

test('stale first resume cannot resurrect bytes or fork an unbounded set of readers under rapid selection', async () => {
  const b = board('pdf', 'page.pdf'), runtime = createDenFileRuntime({ pollMs: Infinity }), slow = gate(); let reads = 0
  const reader = async () => ++reads === 2 ? slow.promise : file(`%PDF-${reads}`, 'page.pdf', `v${reads}`)
  try {
    await runtime.bind(b, { reader }); const jobs = []
    for (let i = 0; i < 8; i++) { await runtime.setActiveSheets([]); jobs.push(runtime.setActiveSheets([b.id])) }
    await tick(); assert.equal(reads, 2)
    slow.resolve(file('%PDF-stale')); await Promise.all(jobs)
    assert.equal(reads, 3); assert.equal(new TextDecoder().decode(snapshot(runtime, b).bytes), '%PDF-3')
  } finally { await runtime.dispose() }
})

test('hiding during a hot range probe ignores its stale result without invalidating the live source', async t => {
  const b = board('pdf', 'page.pdf', { path: localPath('page.pdf') }), slow = gate()
  const runtime = createDenFileRuntime({ pollMs: Infinity })
  t.after(() => runtime.dispose())
  let probes = 0, drops = 0, reads = 0
  const fileAt = version => ({ size: 4 * 1024 * 1024, lastModified: version, async readRange(start, end) {
    reads++; const chunk = new Uint8Array(end - start); chunk.set(bytes('%PDF-1.4')); return chunk
  } })
  const handle = { ...b.file, kind: 'file', isNativeDocument: true, dropCache() { drops++ },
    getFile() { return ++probes === 2 ? slow.promise : fileAt('v1') } }
  assert.ok(await runtime.bind(b, { handle }))
  const first = snapshot(runtime, b)
  await runtime.setActiveSheets([]); const stale = runtime.setActiveSheets([b.id])
  await runtime.setActiveSheets([]); const latest = runtime.setActiveSheets([b.id])
  slow.resolve(fileAt('stale')); await Promise.all([stale, latest])
  assert.equal(snapshot(runtime, b), first); assert.equal(probes, 3); assert.equal(reads, 1); assert.equal(drops, 0)
})

test('failed in-flight save preserves later ABA input even when it equals the old baseline at teardown', async () => {
  const recovery = new Map(), runtime = createDenFileRuntime({ recovery, pollMs: Infinity, autosaveMs: Infinity })
  const b = board('note', 'aba.md', { path: localPath('aba.md') }), saving = gate()
  assert.ok(await runtime.bind(b, { writeGranted: true, handle: { name: 'aba.md', kind: 'file', isNativeDocument: true, path: localPath(b.file.name),
    getFile: () => file('A', 'aba.md'), saveVersion: () => saving.promise } }))
  runtime.edit(b.id, 'B'); const save = runtime.save(b.id, true); runtime.edit(b.id, 'A')
  const done = runtime.dispose(); saving.reject(Object.assign(Error('conflict'), { code: 'fileConflict' }))
  assert.equal(await save, false); await done
  assert.equal(recovery.get(b.id).text, 'A'); assert.equal(recovery.get(b.id).baseline, 'A'); assert.equal(recovery.get(b.id).conflict, true)
  const resumed = createDenFileRuntime({ recovery }); try { assert.equal(resumed.canClose(b.id), false); assert.ok(snapshot(resumed, b).recoveryPending) } finally { await resumed.dispose() }
})

test('a newer edit during native conflict verification is never replaced or resubmitted as the stale draft', async () => {
  const b = board('note', 'edit.md', { path: localPath('edit.md') }), runtime = createDenFileRuntime({ pollMs: Infinity, autosaveMs: Infinity })
  const read = gate(), started = gate(), writes = []; let reads = 0
  const handle = { name: 'edit.md', kind: 'file', isNativeDocument: true, path: localPath(b.file.name),
    getFile() { if (++reads === 1) return file('base', this.name, 'a'); started.resolve(); return read.promise },
    saveVersion(v, text) { writes.push([v, text]); if (v === 'a') throw Object.assign(Error(), { code: 'fileConflict' }); return 'c' } }
  try {
    await runtime.bind(b, { handle, writeGranted: true }); runtime.edit(b.id, 'one')
    const saving = runtime.save(b.id, true); await started.promise
    runtime.edit(b.id, 'one more'); read.resolve(file('base', handle.name, 'b'))
    assert.equal(await saving, false); assert.deepEqual(writes, [['a', 'one']]); assert.equal(snapshot(runtime, b).text, 'one more')
    assert.ok(await runtime.save(b.id)); assert.deepEqual(writes[1], ['b', 'one more'])
  } finally { await runtime.dispose() }
})

test('conflict readback recognizing the saved snapshot advances the baseline but not the newer draft', async t => {
  const b = board('note', 'edit.md', { path: localPath('edit.md') }), runtime = createDenFileRuntime({ pollMs: Infinity, autosaveMs: Infinity })
  t.after(() => runtime.dispose())
  const read = gate(), started = gate(), writes = []; let reads = 0
  const handle = { ...b.file, kind: 'file', isNativeDocument: true,
    getFile() { if (++reads === 1) return file('base', this.name, 'a'); started.resolve(); return read.promise },
    saveVersion(v, text) { writes.push([v, text]); if (v === 'a') throw Object.assign(Error(), { code: 'fileConflict' }); return 'c' } }
  await runtime.bind(b, { handle }); runtime.edit(b.id, 'one')
  const saving = runtime.save(b.id); await started.promise
  runtime.edit(b.id, 'two'); read.resolve(file('one', handle.name, 'b'))
  assert.ok(await saving); assert.deepEqual(writes, [['a', 'one']]); assert.equal(snapshot(runtime, b).text, 'two'); assert.ok(snapshot(runtime, b).dirty)
  assert.ok(await runtime.save(b.id)); assert.deepEqual(writes[1], ['b', 'two']); assert.equal(reads, 2)
})

test('a continuously changing native version retries only once and reports busy without losing the draft', async t => {
  const b = board('note', 'busy.md', { path: localPath('busy.md') }), runtime = createDenFileRuntime({ pollMs: Infinity, autosaveMs: Infinity })
  t.after(() => runtime.dispose())
  const writes = []; let version = 1
  const handle = { ...b.file, kind: 'file', isNativeDocument: true,
    getFile() { return file('base', this.name, String(version)) },
    saveVersion(v, text) { writes.push([v, text]); ++version; throw Object.assign(Error(), { code: 'fileConflict' }) } }
  await runtime.bind(b, { handle }); runtime.edit(b.id, 'mine')
  assert.equal(await runtime.save(b.id), false); assert.deepEqual(writes, [['1', 'mine'], ['2', 'mine']])
  const state = snapshot(runtime, b); assert.equal(state.error, 'fileBusy'); assert.equal(state.text, 'mine'); assert.ok(state.dirty)
})

test('a native poll raced by metadata neither reports an edit nor loses a dirty draft; next stable poll adopts the checked version', async () => {
  let poll, version = 'a', busy = false, writes = []
  const b = board('note', 'poll.md', { path: localPath('poll.md') }), runtime = createDenFileRuntime({ autosaveMs: Infinity,
    setIntervalFn(fn) { return poll = fn }, clearIntervalFn() {} })
  const handle = { kind: 'file', name: 'poll.md', isNativeDocument: true, path: localPath(b.file.name),
    getFile() { const f = file('base', this.name, version); if (busy) f.arrayBuffer = () => { throw Object.assign(Error(), { code: 'fileConflict' }) }; return f },
    saveVersion(v, text) { writes.push([v, text]); return 'c' } }
  try {
    await runtime.bind(b, { handle, writeGranted: true }); runtime.edit(b.id, 'draft')
    version = 'b'; busy = true; poll(); await tick()
    assert.equal(snapshot(runtime, b).error, undefined); assert.equal(snapshot(runtime, b).text, 'draft')
    busy = false; poll(); await tick(); assert.equal(snapshot(runtime, b).conflict, false)
    assert.ok(await runtime.save(b.id)); assert.deepEqual(writes, [['b', 'draft']])
  } finally { await runtime.dispose() }
})

test('write denial preserves the binding and draft; closing retires even the last view reference', async () => {
  const b = board('note', 'one.md', { path: localPath('one.md') }), runtime = createDenFileRuntime({ pollMs: Infinity })
  const view = runtime.view(b), grant = { isNativeDocument: true, kind: 'file', name: 'one.md', path: localPath(b.file.name),
    getFile: () => file('baseline', 'one.md'), saveVersion: () => { throw Object.assign(Error('denied'), { code: 'fileWriteDenied' }) } }
  try {
    await runtime.bind(b, { handle: grant, writeGranted: true }); assert.equal(view.getSnapshot().boundLocalPath, localPath('one.md'))
    runtime.edit(b.id, 'draft'); assert.equal(await runtime.save(b.id), false)
    const denied = view.getSnapshot()
    assert.equal(denied.boundLocalPath, b.file.path); assert.equal(denied.error, 'fileWriteDenied'); assert.ok(denied.dirty)
    assert.equal(denied.text, 'draft'); assert.equal(denied.readOnly, false)
    assert.equal(await runtime.bind(b, { handle: grant }), false, 'a dirty draft cannot be rebound after a write denial')
    runtime.syncBoards([]); assert.equal(view.getSnapshot().opened, false); assert.equal(view.getSnapshot().boundLocalPath, undefined)
  } finally { await runtime.dispose() }
})
