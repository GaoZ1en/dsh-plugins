import assert from 'node:assert/strict'
import test from 'node:test'
import { createDenActions, createDenSignal, denActive } from '../src/den-controller.mjs'
import { createDenState, DEN_STORAGE_KEY } from '../src/den-state.mjs'
import { createWebWorkspace, normalizeWebUrl, WEB_RESUME_KEY, WEB_STORAGE_KEY } from '../src/core.mjs'
import { denSheetCoreId } from '../src/den-web.mjs'

const url = 'https://example.test/research/starting-address'
const reading = 'https://example.test/reading/chapter-2'
const pin = (id = 'web:legacy') => ({ id, title: 'Reading', startUrl: url })
const pins = pages => JSON.stringify({ version: 1, initialized: true, pinnedPages: pages })
function memory(entries = [[WEB_STORAGE_KEY, pins([])]]) {
  const db = new Map(entries), writes = []
  const s = { db, writes, limit: Infinity, deny: () => false,
    size: () => [...db].reduce((n, [k, v]) => n + k.length + v.length, 0),
    getItem: k => db.get(k) ?? null,
    setItem(k, v) {
      const size = s.size() - (db.has(k) ? k.length + db.get(k).length : 0) + k.length + v.length
      if (size > s.limit || s.deny(k, v)) throw Error('quota')
      db.set(k, v); writes.push({ key: k, image: new Map(db) })
    } }
  return s
}
function boot(storage, panel = null) {
  let seq = 0
  const store = createDenState({ storage, mint: () => 'id' + ++seq, validateUrl: normalizeWebUrl })
  const carriers = []
  const web = createWebWorkspace({ storage, createCarrier(_host, handlers) {
    const carrier = { ready: Promise.resolve(), handlers, disposed: 0, dispose() { this.disposed++ }, navigate: async () => {} }
    carriers.push(carrier); return carrier
  } })
  const actions = createDenActions({ store, workspace: web, storage,
    sessionList: createDenSignal({ phase: 'ready', ids: [], byId: {} }), workspaceList: createDenSignal({ phase: 'ready' }),
    uiWorkspace: {}, layout: { panelInfo: createDenSignal({ activePanelId: panel }) } })
  return { actions, web, store, carriers,
    active: () => denActive(store.getSnapshot()).board,
    tab: id => web.getSnapshot().tabs.find(tab => tab.id === id),
    done: async () => { actions.dispose(); await web.dispose() } }
}
const page = x => x.active().sheets.find(s => s.id === x.active().sheetId)
const switchPin = x => x.actions.toggleFocusedPin()
const start = migrated => {
  const s = memory([[WEB_STORAGE_KEY, pins(migrated ? [pin()] : [])]])
  const x = boot(s)
  if (!migrated) { x.actions.openWeb(url); assert.equal(switchPin(x), true) }
  return { s, x, id: page(x).pinId }
}
for (const migrated of [true, false]) {
  const kind = migrated ? 'migrated carrier ID' : 'sheet-derived carrier ID'
  test(`${kind}: real total quota refusal keeps both copies fixed; retry preserves the live guest and resume`, async () => {
    const { s, x, id } = start(migrated)
    x.web.attach(id, {}); await new Promise(resolve => setImmediate(resolve))
    const guest = x.carriers[0]; guest.handlers.onCommitted(reading)
    const before = new Map(s.db), count = s.writes.length
    s.limit = s.size()
    assert.equal(switchPin(x), false)
    assert.equal(s.writes.length, count, 'no destructive pins write after quota refusal')
    assert.deepEqual(s.db, before)
    assert.equal(page(x).pinId, id); assert.equal(x.tab(id).pinned, true)
    assert.equal(x.store.getSnapshot().storageError, 'storageFailed')
    const restart = boot(memory(s.db), 'plugins')
    assert.equal(page(restart).pinId, id); assert.equal(restart.tab(id).url, reading); await restart.done()
    s.limit = Infinity
    assert.equal(switchPin(x), true)
    assert.equal(page(x).pinId, undefined); assert.equal(denSheetCoreId(page(x)), id); assert.equal(page(x).url, url)
    assert.equal(x.store.getSnapshot().storageError, null)
    assert.equal(x.carriers.length, 1); assert.equal(guest.disposed, 0)
    assert.equal(x.tab(id).pinned, false)
    const restored = boot(memory(s.db), 'plugins')
    assert.equal(denSheetCoreId(page(restored)), id); assert.equal(restored.tab(id).url, reading)
    assert.equal(restored.tab(id).pinned, false); assert.equal(restored.tab(id).requested, false)
    await restored.done(); await x.done()
  })
  test(`${kind}: restart at the first write of unpin restores the canonical pin, without creating a second Sheet`, async () => {
    const { s, x, id } = start(migrated), oldSheet = page(x).id
    s.writes.length = 0; assert.equal(switchPin(x), true)
    assert.deepEqual(s.writes.map(w => w.key), [DEN_STORAGE_KEY, WEB_STORAGE_KEY])
    const interrupted = boot(memory(s.writes[0].image), 'plugins')
    assert.deepEqual(page(interrupted), { id: oldSheet, pinId: id }); assert.equal(interrupted.tab(id).startUrl, url)
    assert.equal(interrupted.active().sheets.length, 1); assert.equal(interrupted.tab(id).requested, false)
    await interrupted.done(); await x.done()
  })
}
test('fixed config write refusal leaves the current sheet fixed and reports failure', async () => {
  const { s, x, id } = start(true)
  s.deny = k => k === WEB_STORAGE_KEY
  assert.equal(switchPin(x), false)
  assert.equal(page(x).pinId, id); assert.equal(x.tab(id).pinned, true); assert.equal(x.web.getSnapshot().storageError, 'storageFailed')
  const restart = boot(memory(s.db)); assert.equal(page(restart).pinId, id)
  await restart.done(); await x.done()
})
test('pin refuses an unsaved reference, and interrupted pin is normalized in place from canonical config', async () => {
  const s = memory(), x = boot(s)
  x.actions.openWeb(url); const oldSheet = page(x).id, id = denSheetCoreId(page(x))
  s.deny = k => k === DEN_STORAGE_KEY; s.writes.length = 0
  assert.equal(switchPin(x), false); assert.equal(x.store.getSnapshot().storageError, 'storageFailed')
  assert.equal(page(x).pinId, undefined); assert.equal(x.tab(id).pinned, false)
  assert.deepEqual(JSON.parse(s.getItem(WEB_STORAGE_KEY)).pinnedPages, [])
  assert.equal(s.writes[0].key, WEB_STORAGE_KEY)
  const mid = boot(memory(s.writes[0].image), 'plugins')
  assert.deepEqual(page(mid), { id: oldSheet, pinId: id }); assert.equal(mid.tab(id).startUrl, url)
  assert.equal(mid.store.getSnapshot().desks[0].boards.length, 1)
  await mid.done(); await x.done()
})
test('a historical dangling reference stays closable, reuses its resume entry and does not invent a homepage', async () => {
  const { s, x, id } = start(true), oldSheet = page(x).id
  s.setItem(WEB_STORAGE_KEY, pins([])); s.setItem(WEB_RESUME_KEY, JSON.stringify({ version: 1, pages: [[id, reading]] }))
  const restart = boot(memory(s.db))
  assert.equal(page(restart).id, oldSheet); assert.equal(page(restart).pinId, undefined)
  assert.equal(denSheetCoreId(page(restart)), id); assert.equal(restart.tab(id).url, reading)
  assert.equal(restart.actions.closeSheet(restart.active().id, oldSheet), true)
  assert.equal(restart.tab(id), undefined); await restart.done(); await x.done()
})
test('orphaned authoritative pins regain an entry without changing the active board; unreadable pins are not treated as absent', async () => {
  const { s, x, id } = start(true), oldSheet = page(x).id, board = x.active().id
  s.setItem(WEB_STORAGE_KEY, pins([pin(), pin('web:other')]))
  const repaired = boot(memory(s.db), 'plugins')
  assert.equal(repaired.active().id, board); assert.equal(repaired.active().sheetId, oldSheet)
  assert.deepEqual(repaired.store.getSnapshot().desks[0].boards.map(b => b.sheets[0].pinId), [id, 'web:other'])
  assert.equal(repaired.web.getSnapshot().tabs.every(t => !t.requested), true)
  s.setItem(WEB_STORAGE_KEY, '{broken'); const unreadable = boot(memory(s.db))
  assert.equal(page(unreadable).pinId, id); assert.equal(switchPin(unreadable), false)
  assert.equal(page(unreadable).pinId, id)
  await unreadable.done(); await repaired.done(); await x.done()
})
