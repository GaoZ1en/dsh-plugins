import test from 'node:test'
import assert from 'node:assert/strict'
import { createDenSignal } from '../src/den-controller.mjs'
import { createDenPresetReader, denInlineToolsOwner, observeDenTools } from '../src/den-tools.mjs'
import { observeDenRailViewport } from '../src/den-rail.mjs'
import { createDenState, DEN_STORAGE_KEY } from '../src/den-state.mjs'
import { createDenFileCoordinator } from '../src/den-file-catalog.mjs'
import { createDenFileRuntime } from '../src/den-file-model.mjs'

test('a failed initial layout read cannot discard an unsaved note parked on plugin reload', async t => {
  const recovery = new Map(), file = { type: 'note', name: 'Draft.md', path: '/example/Draft.md' }
  const row = { id: 'file-a', kind: 'file', file }, previous = createDenFileRuntime({ recovery, pollMs: Infinity, autosaveMs: Infinity })
  const handle = { kind: 'file', isNativeDocument: true, name: file.name, path: file.path,
    async getFile() { const bytes = Buffer.from('Original'); return { name: file.name, size: bytes.length, lastModified: 'v1', arrayBuffer: async () => bytes } },
    async saveVersion() { throw Error('temporarily unavailable') } }
  assert.equal(await previous.bind(row, { handle }), true)
  assert.ok(previous.edit(row.id, 'Unsent draft')); await previous.dispose()
  assert.equal(recovery.get(row.id)?.text, 'Unsent draft')
  let blocked = true, n = 0, disk = JSON.stringify({ version: 1, activeDeskId: 'saved', desks: [{ id: 'saved', name: 'Saved', boards: [row] }] })
  const store = createDenState({ storage: {
    getItem(key) { if (key !== DEN_STORAGE_KEY) return null; if (blocked) throw Error(); return disk },
    setItem(key, value) { assert.equal(key, DEN_STORAGE_KEY); disk = value },
  }, mint: () => `new-${++n}` })
  const runtime = createDenFileRuntime({ recovery, pollMs: Infinity, autosaveMs: Infinity }), coordinator = createDenFileCoordinator({ runtime })
  const off = store.subscribe(() => coordinator.sync(store.getSnapshot()))
  t.after(async () => { off(); coordinator.dispose(); await runtime.dispose() })
  store.init({ ready: true, sessionIds: [] }); assert.equal(store.retryStorage(), false)
  assert.equal(recovery.get(row.id)?.text, 'Unsent draft'); assert.equal(runtime.canClose(row.id), false)
  const provisional = store.createDesk('New work'); blocked = false; assert.equal(store.retryStorage(), true)
  const current = runtime.view(row).getSnapshot()
  assert.equal(current.dirty, true); assert.equal(current.text, 'Unsent draft'); assert.equal(runtime.canClose(row.id), false)
  assert.deepEqual(JSON.parse(disk).desks.map(d => d.id), ['saved', provisional]); assert.ok(!disk.includes('Unsent draft'))
})

for (const [label, fail] of [['unavailable', () => { throw Error() }], ['refused', () => ({ ok: false })],
  ['invalid data', () => ({ ok: true, value: { presets: [null] } })]]) {
  test(`preset roster survives ${label} and caches a valid empty catalog`, async () => {
    const state = createDenSignal(null)
    let calls = 0
    const list = createDenPresetReader(state, () => ++calls === 1 ? fail() : { ok: true, value: { presets: [] } })
    const pending = list(); assert.equal(list(), pending)
    await pending; assert.equal(state.getSnapshot().phase, 'error')
    await list(); await list()
    assert.equal(calls, 2); assert.deepEqual(state.getSnapshot(), { phase: 'ready', options: [] })
  })
}

test('a foreground Tools pane belongs to the matching mounted visible Session only', () => {
  const board = { kind: 'session', sessionId: 'session-a', id: 'view-a' }, panel = { sessionId: 'session-a' }
  const owner = (b = board, visible = true, main = board.sessionId, mounted = main, right = panel) => denInlineToolsOwner(b, visible, main, mounted, right)
  assert.equal(owner(), 'view-a'); assert.equal(owner(board, false), null)
  assert.equal(owner(board, true, 'other'), null); assert.equal(owner(board, true, board.sessionId, 'other'), null)
  assert.equal(owner(board, true, board.sessionId, board.sessionId, null), null)
  for (const kind of ['terminal', 'web', 'file']) assert.equal(owner({ ...board, kind }), null)
})

function observerBook() {
  const book = []
  return { book, Observer: class {
    constructor(callback, options) { Object.assign(this, { callback, options, targets: [] }); book.push(this) }
    observe(node) { this.targets.push(node) }
    disconnect() { this.closed = true }
  } }
}

test('rebinding the board rail rejects notifications from the detached rail', () => {
  const resize = observerBook(), intersection = observerBook(), widths = [], entries = []
  const env = { ResizeObserver: resize.Observer, IntersectionObserver: intersection.Observer }
  const observe = (node, boards) => observeDenRailViewport(node, boards, w => widths.push(w), e => entries.push(...e), env)
  const first = observe({ clientWidth: 320 }, ['first']); first.disconnect()
  const active = { clientWidth: 400 }
  const second = observe(active, ['next']); resize.book[0].callback(); intersection.book[0].callback(['old'])
  active.clientWidth = 640; resize.book[1].callback(); intersection.book[1].callback(['active'])
  assert.deepEqual(widths, [320, 400, 640]); assert.deepEqual(entries, ['active'])
  assert.equal(intersection.book[1].options.root, active); assert.deepEqual(intersection.book[1].targets, ['next'])
  second.disconnect(); assert.ok(resize.book.every(o => o.closed) && intersection.book.every(o => o.closed))
})

test('Tools pane observer ignores a detached foreground and reports the next owner', () => {
  const observations = observerBook(), snapshots = []
  let id = 'first', expanded = false
  const host = { querySelector: () => ({ getAttribute: () => id, hasAttribute: () => expanded }) }
  const rail = { closest: () => ({ querySelector: () => host }) }
  const bind = target => observeDenTools(target, value => snapshots.push(value), observations.Observer)
  const close = bind(rail); expanded = true; observations.book[0].callback(); close()
  bind(null); id = 'next'; expanded = false; observations.book[0].callback()
  bind(rail)()
  assert.deepEqual(snapshots, [{ sessionId: 'first', expanded: false }, { sessionId: 'first', expanded: true }, null, { sessionId: 'next', expanded: false }])
})
