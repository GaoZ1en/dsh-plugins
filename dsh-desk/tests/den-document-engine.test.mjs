import test from 'node:test'
import assert from 'node:assert/strict'
import { createDenFileRuntime } from '../src/den-file-model.mjs'

const ID = '/one/demo.md', OTHER = '/two/demo.md'
const sheet = (file = { name: 'demo.md', type: 'note', path: ID }, id = 'sheet') => ({ id, kind: 'file', file })
const plain = { name: 'demo.md', type: 'note' }
const workspace = { ...plain, source: { kind: 'workspace', sessionId: 'fixture', path: 'drafts/demo.md' } }
const utf8 = text => new TextEncoder().encode(text)
const snapshot = (text, version = 'v1', name = 'demo.md') => ({ name, size: utf8(text).length, lastModified: version, async arrayBuffer() { return utf8(text).buffer } })
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done }); return { resolve, promise } }
const tick = () => new Promise(resolve => setImmediate(resolve))
const error = code => Object.assign(Error(code), { code })
function disk(text = 'original', id = ID) {
  let version = 1, releases = 0, saves = 0, reads = 0
  const service = {
    grant(writable = true) { return { release() { releases++ }, handle: { kind: 'file', name: 'demo.md', path: id, isNativeDocument: true,
      async getFile() { reads++; return snapshot(text, `v${version}`) },
      ...(writable ? { async saveVersion(v, draft) { saves++; if (service.fail) throw error(service.fail); if (`v${version}` !== v) throw error('fileConflict'); text = draft; return `v${++version}` } } : {}),
    } } },
    external(next) { text = next; version++ }, get text() { return text }, get reads() { return reads }, get releases() { return releases }, get saves() { return saves },
  }
  return service
}
function clock(options) {
  const polls = new Set(), saves = new Set()
  const runtime = createDenFileRuntime({ setTimeoutFn(fn) { saves.add(fn); return fn }, clearTimeoutFn(fn) { saves.delete(fn) },
    setIntervalFn(fn) { polls.add(fn); return fn }, clearIntervalFn(fn) { polls.delete(fn) }, ...options })
  return { runtime, polls, saves, state: b => runtime.view(b).getSnapshot() }
}

test('changing the autosave preference only re-arms a pending draft and respects conflicts', async () => {
  const timers = new Map(), file = disk(), b = sheet()
  const { runtime, state } = clock({ setTimeoutFn(fn, ms) { timers.set(fn, ms); return fn }, clearTimeoutFn(fn) { timers.delete(fn) } })
  try {
    await runtime.bind(b, file.grant())
    runtime.edit(b.id, 'draft')
    const [first] = timers.keys()
    assert.equal(timers.get(first), 850)
    runtime.setAutosaveDelay(850)
    assert.ok(timers.has(first))
    runtime.setAutosaveDelay(1500)
    assert.deepEqual([...timers.values()], [1500])
    first(); await tick(); assert.equal(file.saves, 0)
    file.external('different')
    assert.equal(await runtime.save(b.id), false)
    assert.equal(state(b).conflict, true)
    runtime.setAutosaveDelay(400)
    assert.equal(timers.size, 0)
    assert.equal(file.saves, 1) // the rejected conditional write, no new attempt
    assert.equal(file.text, 'different')
    assert.equal(state(b).text, 'draft')
  } finally { await runtime.dispose() }
})

test('a checked editor draft belongs to the exact live Sheet snapshot', async () => {
  const { runtime, state } = clock(), b = sheet(), file = disk()
  try {
    await runtime.bind(b, file.grant())
    const before = state(b)
    assert.ok(runtime.edit(b.id, 'first accepted edit', before))
    assert.equal(runtime.edit(b.id, 'stale editor', before), false)
    assert.equal(runtime.edit(b.id, 'copy is not a capability', { ...state(b) }), false)
    assert.equal(state(b).text, 'first accepted edit')
    assert.equal(file.saves, 0)
    assert.ok(await runtime.save(b.id)); assert.equal(file.text, 'first accepted edit')
  } finally { await runtime.dispose() }
})

test('discard reload applies to the revision the user confirmed; later input survives even a disk change', async () => {
  const { runtime, state, saves } = clock(), b = sheet(), file = disk(), grant = file.grant()
  try {
    await runtime.bind(b, grant)
    runtime.edit(b.id, 'draft to discard')
    const read = deferred(); grant.handle.getFile = () => read.promise
    const reload = runtime.reload(b.id, true)
    assert.ok(runtime.edit(b.id, 'new input while reading'))
    file.external('new on disk'); read.resolve(snapshot(file.text, 'v2'))
    assert.equal(await reload, true)
    assert.equal(state(b).text, 'new input while reading'); assert.equal(state(b).dirty, true); assert.equal(state(b).conflict, true)
    assert.equal(state(b).loading, false); assert.equal(saves.size, 0); assert.equal(await runtime.save(b.id), false)
  } finally { await runtime.dispose() }
})

test('read completion with unchanged baseline rearms autosave only after leaving loading', async () => {
  const { runtime, state, saves } = clock(), b = sheet(), file = disk(), grant = file.grant()
  try {
    await runtime.bind(b, grant)
    const read = deferred(); grant.handle.getFile = () => read.promise
    const reload = runtime.reload(b.id)
    runtime.edit(b.id, 'typed')
    assert.equal(saves.size, 0)
    read.resolve(snapshot('original'))
    await reload; assert.equal(state(b).loading, false); assert.equal(saves.size, 1)
    ;[...saves][0](); await tick()
    assert.equal(file.text, 'typed'); assert.equal(state(b).dirty, false)
  } finally { await runtime.dispose() }
})

test('explicit local original claims its sheet identity before the first byte read, never grants early editing', async () => {
  const { runtime, state } = clock(), b = sheet(workspace), file = disk(), gate = deferred(), grant = file.grant()
  const reader = async () => snapshot('original')
  const registered = sheet({ ...workspace, path: ID })
  try {
    await runtime.bind(b, { reader }); let persisted = 0, reads = 0
    grant.handle.getFile = async () => { reads++; return { ...snapshot('original'), arrayBuffer: () => gate.promise } }
    const bind = runtime.bind(b, { ...grant, persist() {
      assert.equal(reads, 0); assert.equal(runtime.edit(b.id, 'not yet'), false)
      runtime.syncBoards([registered]); persisted++; return true
    } })
    await tick()
    assert.equal(state(registered).opened, false); assert.equal(state(registered).readOnly, true); assert.equal(persisted, 1)
    assert.equal(runtime.edit(b.id, 'not yet'), false)
    gate.resolve(utf8('original').buffer)
    assert.equal(await bind, true); assert.equal(reads, 1); assert.equal(state(registered).boundLocalPath, ID)
    assert.equal(runtime.releaseWorkspace(b.id, reader), false); assert.ok(runtime.edit(b.id, 'authorized'))
    assert.ok(await runtime.save(b.id, true)); assert.equal(file.text, 'authorized')
  } finally { await runtime.dispose() }
})

for (const reason of ['CAS-false', 'CAS-throw', 'close-during-CAS']) {
  test(`rejected sheet identity retains no candidate capability or lease: ${reason}`, async () => {
    const { runtime, state } = clock(), b = sheet(plain), f = disk(), g = f.grant()
    let oldReleased = 0, commits = 0
    try {
      await runtime.bind(b, { file: snapshot('original'), release: () => oldReleased++ })
      g.handle.getFile = () => assert.fail('rejected path must never be read')
      const oldView = runtime.view(b)
      assert.equal(await runtime.bind(b, { ...g, persist() {
        commits++
        if (reason === 'CAS-throw') throw Error('CAS')
        if (reason === 'close-during-CAS') { runtime.syncBoards([]); return true }
        return false
      } }), false)
      assert.equal(commits, 1); assert.equal(f.releases, 1); assert.equal(f.saves, 0)
      assert.equal(oldView.getSnapshot().boundLocalPath, undefined)
      assert.equal(runtime.edit(b.id, 'forbidden'), false)
      if (reason === 'close-during-CAS') assert.equal(oldReleased, 1)
      else { assert.equal(oldReleased, 0); assert.equal(state(b).text, 'original'); assert.ok(await runtime.reload(b.id)) }
    } finally { await runtime.dispose() }
  })
}

test('teardown drains the pending debounce without prompting, including input arriving during a preceding save', async () => {
  const recovery = new Map(), { runtime } = clock({ recovery }), f = disk(), b = sheet(), g = f.grant()
  const pending = deferred(), save = g.handle.saveVersion; let calls = 0
  g.handle.saveVersion = async (...args) => { if (!calls++) await pending.promise; return save(...args) }
  await runtime.bind(b, g); runtime.edit(b.id, 'first'); const saving = runtime.save(b.id, true)
  runtime.edit(b.id, '\ufeffsecond\r\n'); const done = runtime.dispose()
  assert.equal(runtime.edit(b.id, 'too late'), false); assert.equal(f.releases, 0)
  pending.resolve(); await saving; await done
  assert.equal(f.text, '\ufeffsecond\r\n'); assert.equal(f.releases, 1); assert.equal(calls, 2); assert.equal(recovery.size, 0)
})

test('a failed flush hands off only text, baseline and identity; cold conflict is protected before rebind and across another unload', async () => {
  const recovery = new Map(), f = disk('\ufeffbase\r\n'), b = sheet(), draft = '\ufeffdraft\r\n\n', external = '\ufeffelse\r\n'
  const first = clock({ recovery }); await first.runtime.bind(b, f.grant()); first.runtime.edit(b.id, draft)
  f.fail = 'fileWriteDenied'; await first.runtime.dispose()
  const payload = recovery.get(b.id)
  assert.deepEqual(Object.keys(payload).sort(), ['baseline','conflict','format','key','target','text','version'])
  assert.equal(payload.text, draft); assert.equal(payload.baseline, '\ufeffbase\r\n'); assert.equal(payload.version, 'v1')
  const second = clock({ recovery })
  assert.ok(second.runtime.hasDirty()); assert.equal(second.runtime.canClose(b.id), false)
  second.runtime.syncBoards([b]); assert.equal(second.state(b).text, draft); assert.ok(second.state(b).dirty && second.state(b).readOnly && second.state(b).recoveryPending)
  assert.equal(second.runtime.edit(b.id, 'overwrite'), false); assert.equal(await second.runtime.save(b.id), false)
  await second.runtime.dispose(); assert.deepEqual(recovery.get(b.id), payload)
  const third = clock({ recovery }); f.fail = null; f.external(external)
  try {
    assert.ok(await third.runtime.bind(b, f.grant())); assert.equal(third.state(b).recoveryPending, false)
    assert.equal(third.state(b).text, draft); assert.equal(third.state(b).conflict, true); assert.equal(third.saves.size, 0)
    assert.equal(await third.runtime.save(b.id), false); assert.equal(f.text, external)
    assert.ok(await third.runtime.reload(b.id, true)); assert.equal(third.state(b).text, external); assert.ok(third.runtime.canClose(b.id))
  } finally { await third.runtime.dispose() }
  assert.equal(recovery.size, 0)
})

test('recovered edits adopt the freshly read token only for the exact baseline bytes', async () => {
  const original = '\ufefforiginal\r\n'
  for (const scenario of ['same', 'version-changed', 'BOM-changed', 'EOL-changed', 'read-only', 'confirmed-close']) {
    const b = sheet(), f = disk(original), recovery = new Map(), first = clock({ recovery })
    await first.runtime.bind(b, f.grant()); first.runtime.edit(b.id, 'pending'); f.fail = 'fileWriteDenied'; await first.runtime.dispose(); f.fail = null
    const later = clock({ recovery })
    try {
      if (scenario === 'confirmed-close') {
        later.runtime.syncBoards([b]); assert.equal(later.runtime.canClose(b.id), false)
        later.runtime.syncBoards([]); assert.equal(recovery.size, 0); assert.ok(later.runtime.canClose(b.id)); continue
      }
      const content = scenario === 'BOM-changed' ? original.slice(1) : scenario === 'EOL-changed' ? original.replace('\r\n', '\n') : original
      if (scenario === 'version-changed' || content !== original) f.external(content)
      assert.ok(await later.runtime.bind(b, f.grant(scenario !== 'read-only')))
      assert.equal(later.state(b).conflict, content !== original)
      const canSave = content === original && scenario !== 'read-only', reads = f.reads, writes = f.saves
      assert.equal(await later.runtime.save(b.id, true), canSave)
      assert.equal(f.text, canSave ? 'pending' : content)
      assert.equal(f.reads, reads); assert.equal(f.saves, writes + Number(canSave), 'uses the newly read token on the first CAS')
    } finally { await later.runtime.dispose() }
  }
})

test('a recovered draft never uses a missing or contradicted baseline token to overwrite a known disk edit', async () => {
  for (const version of [undefined, null, 'v1']) {
    const b = sheet(), f = disk('external'), key = JSON.stringify([b.id, 'note', b.file.name, 'local', ID])
    const recovery = new Map([[b.id, { format: 1, target: `local:${ID}`, key, baseline: 'old', text: 'draft', version }]])
    const { runtime, state } = clock({ recovery })
    try {
      assert.ok(await runtime.bind(b, f.grant())); assert.equal(state(b).conflict, true)
      assert.equal(await runtime.save(b.id), false); assert.equal(state(b).error, 'fileConflict')
      assert.equal(f.saves, 0); assert.equal(f.text, 'external'); assert.equal(state(b).text, 'draft')
    } finally { await runtime.dispose() }
  }
})

test('an empty fallback or reused sheet id cannot delete, expose or overwrite a different unclaimed draft', async () => {
  const recovery = new Map(), a = sheet(), b = sheet({ ...plain, path: OTHER }), original = disk(), sibling = disk('sibling', OTHER)
  const old = clock({ recovery }); await old.runtime.bind(a, original.grant()); old.runtime.edit(a.id, 'first draft')
  original.fail = 'fileWriteDenied'; await old.runtime.dispose()
  const fallback = clock({ recovery }); fallback.runtime.syncBoards([]); await fallback.runtime.dispose(); assert.equal(recovery.size, 1)
  const reused = clock({ recovery }); reused.runtime.syncBoards([b]); await reused.runtime.bind(b, sibling.grant())
  assert.ok(reused.runtime.canClose(b.id)); assert.equal(reused.state(b).text, 'sibling')
  reused.runtime.edit(b.id, 'second draft'); sibling.fail = 'fileWriteDenied'; await reused.runtime.dispose(); assert.equal(recovery.size, 2)
  for (const [board, expected] of [[a, 'first draft'], [b, 'second draft']]) {
    const next = clock({ recovery }); next.runtime.syncBoards([board]); assert.equal(next.state(board).text, expected)
    assert.equal(next.state(board).readOnly, true); next.runtime.syncBoards([]); await next.runtime.dispose()
  }
  assert.equal(recovery.size, 0)
})

test('a workspace draft requires the same local original, not a workspace reader or a same-name native grant', async () => {
  const b = sheet(workspace), f = disk(), other = disk('original', OTHER), recovery = new Map(), first = clock({ recovery })
  await first.runtime.bind(b, { reader: async () => snapshot('original') })
  await first.runtime.bind(b, { ...f.grant(), matchCurrent: true }); first.runtime.edit(b.id, 'my draft')
  f.fail = 'fileWriteDenied'; await first.runtime.dispose(); f.fail = null
  const next = clock({ recovery }); let reads = 0
  try {
    assert.equal(await next.runtime.bind(b, { reader() { reads++; return snapshot('original') } }), false)
    assert.equal(await next.runtime.bind(b, other.grant()), false); assert.equal(other.reads, 0); assert.equal(other.saves, 0); assert.equal(reads, 0)
    assert.equal(next.state(b).text, 'my draft'); assert.ok(next.state(b).readOnly)
    assert.ok(await next.runtime.bind(b, { ...f.grant(), matchCurrent: true })); assert.ok(await next.runtime.save(b.id, true)); assert.equal(f.text, 'my draft')
  } finally { await next.runtime.dispose() }
})

test('hidden PDF parks its opened snapshot without polling or cold-reading; notes stay dirty', async () => {
  for (const mode of ['reader', 'file']) {
    const { runtime, state, polls } = clock(), pdf = sheet({ name: 'sample.pdf', type: 'pdf' }, 'pdf'), note = sheet(), f = disk()
    let reads = 0, cacheDrops = 0, release = 0
    const data = { ...snapshot('%PDF-test', 1, 'sample.pdf'), async arrayBuffer() { reads++; return utf8('%PDF-test').buffer } }
    const reader = Object.assign(async () => data, { dropCache() { cacheDrops++ } })
    const grant = { ...(mode === 'file' ? { file: data } : { reader }), release: () => release++ }
    try {
      await runtime.bind(note, f.grant()); runtime.edit(note.id, 'leave me alone')
      await runtime.setActiveSheets([]); assert.ok(await runtime.bind(pdf, grant)); assert.equal(reads, 0); assert.equal(state(pdf).bytes, undefined)
      await runtime.setActiveSheets([pdf.id]); const first = state(pdf); assert.ok(first.opened && first.bytes); assert.equal(reads, 1)
      const stalePoll = [...polls].at(-1)
      await runtime.setActiveSheets([]); assert.equal(state(pdf), first); assert.equal(polls.size, 0); assert.equal(release, 0)
      stalePoll?.(); assert.equal(state(note).text, 'leave me alone'); assert.equal(state(note).dirty, true)
      const resume = runtime.setActiveSheets([pdf.id]); assert.equal(state(pdf), first)
      await resume; assert.equal(reads, 1); assert.equal(state(pdf), first)
      if (mode === 'reader') assert.equal(cacheDrops, 1, 'only the initial hidden bind drops its private cache')
    } finally { await runtime.dispose() }
    assert.equal(release, 1)
  }
})

test('a parked PDF verifies its path quietly, notices a same-size replacement, and clears unavailable bytes', async t => {
  const { runtime, state } = clock(), pdf = sheet({ name: 'file.pdf', type: 'pdf', path: '/paper/file.pdf' })
  t.after(() => runtime.dispose())
  let version = 1, reads = 0, stats = 0, missing = false
  const handle = { name: pdf.file.name, kind: 'file', isNativeDocument: true, path: pdf.file.path,
    async getFile() {
      stats++
      if (missing) throw Object.assign(error('fileMissing'), { missing: true })
      const data = snapshot(`%PDF-${version}`, `v${version}`, this.name)
      return { ...data, arrayBuffer() { reads++; return data.arrayBuffer() } }
    } }
  await runtime.bind(pdf, { handle })
  const first = state(pdf)
  for (let i = 0; i < 5; i++) {
    await runtime.setActiveSheets([]); await runtime.setActiveSheets([pdf.id]); assert.equal(state(pdf), first)
  }
  assert.equal(stats, 6); assert.equal(reads, 1)
  await runtime.setActiveSheets([]); version++
  const checking = runtime.setActiveSheets([pdf.id]); assert.equal(state(pdf), first); await checking
  assert.deepEqual(state(pdf).bytes, utf8('%PDF-2')); assert.equal(reads, 2)
  await runtime.setActiveSheets([]); missing = true; await runtime.setActiveSheets([pdf.id])
  assert.equal(state(pdf).error, 'fileMissing'); assert.equal(state(pdf).opened, false); assert.equal(state(pdf).bytes, undefined)
  await runtime.setActiveSheets([]); missing = false; await runtime.setActiveSheets([pdf.id])
  assert.deepEqual(state(pdf).bytes, utf8('%PDF-2')); assert.equal(reads, 3)
})

test('parked range sources keep their epoch until eviction; retries and version changes install new sources', async t => {
  const runtime = createDenFileRuntime({ pollMs: Infinity })
  t.after(() => runtime.dispose())
  const state = b => runtime.view(b).getSnapshot(), MiB = 1024 * 1024
  let version = 1, rangeReads = 0
  const bind = async (id, size) => {
    const pdf = sheet({ name: `${id}.pdf`, type: 'pdf', path: `/${id}.pdf` }, id)
    let epoch = 0
    await runtime.setActiveSheets([id])
    assert.ok(await runtime.bind(pdf, { handle: { ...pdf.file, kind: 'file', isNativeDocument: true,
      dropCache() { ++epoch }, async getFile() {
        const at = epoch
        return { size, lastModified: String(version), async readRange(start, end) {
          if (at !== epoch) throw Error('retired')
          rangeReads++
          const bytes = new Uint8Array(end - start)
          if (start === 0) bytes.set(utf8('%PDF-'))
          return bytes
        } }
      } } }))
    return pdf
  }
  const a = await bind('a', 32 * MiB), first = state(a).bytes
  await runtime.setActiveSheets([]); await runtime.setActiveSheets([a.id])
  assert.equal(state(a).bytes, first); assert.equal(rangeReads, 1)
  assert.equal((await first.readRange(1024, 1032)).length, 8)
  assert.ok(await runtime.reload(a.id)); const second = state(a).bytes
  assert.notEqual(second, first); assert.equal(rangeReads, 3)
  await runtime.setActiveSheets([]); version++; await runtime.setActiveSheets([a.id])
  const third = state(a).bytes; assert.notEqual(third, second); assert.equal(rangeReads, 4)
  const b = await bind('b', 32 * MiB + 1)
  await runtime.setActiveSheets([])
  assert.equal(state(a).bytes, undefined); await assert.rejects(third.readRange(1024, 1032), /retired/)
  assert.equal((await state(b).bytes.readRange(1024, 1032)).length, 8)
  const c = await bind('c', 64 * MiB + 1)
  await runtime.setActiveSheets([])
  assert.equal(state(c).bytes, undefined); assert.ok(state(b).bytes, 'an oversize source bypasses the LRU')
})

test('revocation during a resumed workspace PDF read prevents stale buffer and poll resurrection', async () => {
  const b = sheet({ name: 'p.pdf', type: 'pdf', source: { kind: 'workspace', sessionId: 'demo', path: 'p.pdf' } }), gate = deferred()
  const { runtime, polls, state } = clock(); let reads = 0, drops = 0
  const reader = Object.assign(async () => ++reads === 1 ? snapshot('%PDF-first', 1, 'p.pdf') : gate.promise, { dropCache: () => drops++ })
  try {
    await runtime.bind(b, { reader }); await runtime.setActiveSheets([]); const loading = runtime.setActiveSheets([b.id]); await tick()
    assert.ok(runtime.releaseWorkspace(b.id, reader)); gate.resolve(snapshot('%PDF-stale', 2, 'p.pdf')); await loading
    assert.equal(state(b).opened, false); assert.equal(state(b).bytes, undefined); assert.equal(polls.size, 0); assert.equal(drops, 1)
    await runtime.setActiveSheets([]); await runtime.setActiveSheets([b.id]); assert.equal(reads, 2)
  } finally { await runtime.dispose() }
})
