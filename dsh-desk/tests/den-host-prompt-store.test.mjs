import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync, writeFileSync, readdirSync, lstatSync, linkSync, unlinkSync, symlinkSync, chmodSync } from 'node:fs'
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
  const wrong = [{ body: '{{typo}}' }, { fields: [{ ...item().fields[0], defaultValue: '../outside' }] }, { rev: -1 }, { lastUsedAt: 'time' }, { pinned: 'true' }]
  for (const change of wrong) await assert.rejects(store.mutate('save', { ...item(), ...change }), { code: 'invalid' })
  await assert.rejects(store.mutate('remove', { id: 'one', rev: 1, path: '/' }), { code: 'invalid' })
  await assert.rejects(store.mutate('bogus', item()), { code: 'invalid' })
  await store.mutate('save', item())
  for (const corrupt of ['{}', '[]', 'xxx', '{"version":2,"seq":0,"items":[]}', '{"version":1,"seq":0,"items":[null]}']) {
    writeFileSync(path, corrupt); assert.throws(() => store.list(), { code: 'unavailable' })
    await assert.rejects(store.mutate('save', item()), { code: 'unavailable' }); assert.equal(readFileSync(path, 'utf8'), corrupt)
  }
  assert.deepEqual(readdirSync(base).sort(), ['library.json', 'writer.sqlite'])
})

test('unsafe directory modes, symlinks, shared-inode data are not accepted', async t => {
  const { store, base, path, dir } = setup(t)
  await store.mutate('save', item()); chmodSync(base, 0o755); assert.throws(() => store.list()); chmodSync(base, 0o700)
  const keep = join(dir, 'keep'); linkSync(path, keep); assert.throws(() => store.list()); unlinkSync(path); symlinkSync(keep, path)
  await assert.rejects(store.mutate('save', item('two'))); assert.equal(JSON.parse(readFileSync(keep)).items.length, 1)
})
