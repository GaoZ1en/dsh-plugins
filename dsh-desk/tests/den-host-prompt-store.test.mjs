import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync, writeFileSync, readdirSync, lstatSync, linkSync, unlinkSync, symlinkSync, chmodSync, mkdirSync, renameSync, readlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createDenPromptStore } from '../src/den-host-prompt-store.mjs'
const run = promisify(execFile)
const item = (id = 'one') => ({ id, workspaceId: null, title: '独立笔记', body: '{{材料}}', fields: [{ name: '材料', required: true, type: 'file', defaultValue: '' }], lastUsedAt: 0, rev: 0, pinned: false })
const setup = t => {
  const dir = mkdtempSync(join(tmpdir(), 'den-prompt-store-')); t.after(() => rmSync(dir, { recursive: true, force: true }))
  const store = createDenPromptStore(dir), base = join(dir, 'koishi-desk-prompts'), path = join(base, 'library.json')
  return { store, dir, base, path }
}
const ref = ({ id, rev }) => ({ id, rev })

test('no path fallback; list is initially empty; private JSON survives reopening and remains profile-local', async t => {
  for (const bad of [undefined, '', 'relative']) assert.throws(() => createDenPromptStore(bad))
  const { store, base, dir, path } = setup(t), other = setup(t)
  assert.deepEqual(store.list(), []); assert.deepEqual(readdirSync(dir), [])
  await store.mutate('save', { ...item(), lastUsedAt: 123 })
  assert.deepEqual(other.store.list(), [])
  assert.deepEqual(createDenPromptStore(dir).list(), [{ ...item(), rev: 1 }])
  assert.equal(lstatSync(base).mode & 0o777, 0o700)
  assert.equal(lstatSync(path).mode & 0o777, 0o600)
  assert.equal(lstatSync(join(base, 'writer.sqlite')).mode & 0o777, 0o600)
  assert.equal(JSON.parse(readFileSync(path)).version, 1)
})

test('per-item CAS: last-used does not lose content edits, other items are independent, stale delete/recreate cannot ABA', async t => {
  const { store } = setup(t)
  await store.mutate('save', item()); await store.mutate('save', item('other'))
  const [before, other] = store.list()
  await store.mutate('used', ref(before))
  assert.equal(store.list()[0].rev, before.rev); assert.ok(store.list()[0].lastUsedAt > 0)
  await store.mutate('save', { ...before, pinned: true }); await store.mutate('save', { ...other, workspaceId: 'notes' })
  assert.ok(store.list()[0].lastUsedAt > 0)
  for (const op of ['remove', 'used', 'save']) await assert.rejects(store.mutate(op, op === 'save' ? before : ref(before)), { code: 'conflict' })
  await store.mutate('remove', ref(store.list()[0])); await store.mutate('save', item())
  await assert.rejects(store.mutate('save', before), { code: 'conflict' }); assert.equal(store.list().length, 2)
})

test('independent host processes merge independent saves and only one competing writer wins', async t => {
  const { store, dir } = setup(t)
  const code = `import {createDenPromptStore as create} from ${JSON.stringify(new URL('../src/den-host-prompt-store.mjs', import.meta.url).href)}; try { await create(process.argv[1]).mutate('save', JSON.parse(process.argv[2])); console.log('ok') } catch(e) { console.log(e.code); }`
  const save = async row => (await run(process.execPath, ['--input-type=module', '-e', code, dir, JSON.stringify(row)])).stdout.trim()
  assert.deepEqual(await Promise.all([save(item()), save(item('two')), save(item('three'))]), ['ok', 'ok', 'ok'])
  const row = store.list()[0], outcomes = await Promise.all([save({ ...row, title: 'a' }), save({ ...row, title: 'b' })])
  assert.deepEqual(outcomes.sort(), ['conflict', 'ok']); assert.equal(store.list().length, 3)
})

test('reject malformed items and references, corrupt or unrecognized disk state; never replace it with empty data', async t => {
  const { store, base, path } = setup(t)
  const wrong = [{ body: '{{typo}}' }, { fields: [{ ...item().fields[0], defaultValue: 'un"representable' }] }, { rev: -1 }, { lastUsedAt: 'time' }, { pinned: 'true' }]
  for (const change of wrong) await assert.rejects(store.mutate('save', { ...item(), ...change }), { code: 'invalid' })
  await assert.rejects(store.mutate('remove', { id: 'one', rev: 1, path: '/' }), { code: 'invalid' })
  await assert.rejects(store.mutate('bogus', item()), { code: 'invalid' })
  await store.mutate('save', item())
  for (const corrupt of ['{}', '[]', 'xxx', '{"version":2,"seq":0,"items":[]}', '{"version":1,"seq":0,"items":null}']) {
    writeFileSync(path, corrupt); assert.throws(() => store.list(), { code: 'unavailable' })
    await assert.rejects(store.mutate('save', item()), { code: 'unavailable' }); assert.equal(readFileSync(path, 'utf8'), corrupt)
  }
  assert.deepEqual(readdirSync(base).sort(), ['library.json', 'writer.sqlite'])
})

test('ordinary permissions and linked aliases can be read; writes replace only the library entry atomically', async t => {
  const { store, base, path, dir } = setup(t)
  await store.mutate('save', item()); chmodSync(dir, 0o755); chmodSync(base, 0o755); chmodSync(path, 0o644)
  const keep = join(dir, 'keep'); linkSync(path, keep)
  assert.equal(store.list().length, 1); assert.equal(lstatSync(path).nlink, 2)
  await store.mutate('save', item('two'))
  assert.equal(store.list().length, 2)
  assert.equal(JSON.parse(readFileSync(keep)).items.length, 1)
  assert.notEqual(lstatSync(path).ino, lstatSync(keep).ino)
  assert.equal(lstatSync(path).mode & 0o777, 0o644)
})

test('quarantine malformed rows and all ambiguous IDs without losing their original data', async t => {
  const { store, path } = setup(t)
  await store.mutate('save', item())
  const existing = store.list()[0]
  const bad = [{ ...item('bad'), rev: 1, fields: [{ ...item().fields[0], defaultValue: 'old"data' }], keep: [42] },
    { ...item('duplicate'), rev: 1 }, { id: ' duplicate ', arbitrary: 'cannot disambiguate' }, null]
  writeFileSync(path, JSON.stringify({ version: 1, seq: 1, items: [existing, ...bad], metadata: 'keep' }))
  assert.deepEqual(store.snapshot(), { items: [existing], skipped: bad.length })
  for (const id of ['bad', 'duplicate']) {
    await assert.rejects(store.mutate('save', item(id)), { code: 'conflict' })
    await assert.rejects(store.mutate('remove', { id, rev: 1 }), { code: 'conflict' })
  }
  await store.mutate('save', { ...existing, title: 'Healthy edit' })
  await store.mutate('save', item('two'))
  assert.deepEqual(store.list().map(x => x.id), ['one', 'two'])
  const next = JSON.parse(readFileSync(path, 'utf8'))
  assert.deepEqual(next.items.slice(1, 1 + bad.length), bad)
  assert.equal(next.metadata, 'keep')
})

test('leaf and storage-directory symlinks allow bounded reads but never receive writes', async t => {
  const { store, base, path, dir } = setup(t)
  const external = join(dir, 'external.json'); const data = '{"version":1,"seq":0,"items":[]}'
  mkdirSync(base, { mode: 0o755 }); writeFileSync(external, data, { mode: 0o644 }); symlinkSync('../external.json', path)
  assert.deepEqual(store.list(), [])
  await assert.rejects(store.mutate('save', item()), { code: 'read-only' })
  assert.equal(readlinkSync(path), '../external.json'); assert.equal(readFileSync(external, 'utf8'), data)
  assert.deepEqual(readdirSync(base), ['library.json'])
  unlinkSync(external); assert.throws(() => store.list(), { code: 'ENOENT' })
  writeFileSync(external, data); renameSync(base, join(dir, 'store-elsewhere')); symlinkSync('store-elsewhere', base)
  assert.deepEqual(store.list(), []); await assert.rejects(store.mutate('save', item()), { code: 'read-only' })
  assert.equal(readlinkSync(base), 'store-elsewhere')
  assert.deepEqual(readdirSync(base), ['library.json'])
})

test('unsafe writer directory and lock stay closed without disabling readable library data', async t => {
  const { store, base, path, dir } = setup(t)
  await store.mutate('save', item()); chmodSync(base, 0o777)
  assert.equal(store.list().length, 1); await assert.rejects(store.mutate('save', item('two')), { code: 'read-only' })
  chmodSync(base, 0o755)
  const lock = join(base, 'writer.sqlite'), alias = join(dir, 'lock-alias'); linkSync(lock, alias)
  await assert.rejects(store.mutate('save', item('two')), { code: 'unavailable' }); assert.equal(store.list().length, 1)
  unlinkSync(lock); symlinkSync(alias, lock)
  await assert.rejects(store.mutate('save', item('two')), { code: 'ELOOP' }); assert.equal(store.list().length, 1)
  if (typeof process.geteuid === 'function' && process.geteuid() !== 0) {
    unlinkSync(lock); chmodSync(path, 0o444)
    await assert.rejects(store.mutate('save', item('two')), { code: 'EACCES' }); assert.equal(store.list().length, 1)
  }
})
