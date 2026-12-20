import test from 'node:test'
import assert from 'node:assert/strict'
import { createDenState } from '../src/den-state.mjs'
import { createDenActions, createDenSignal, denActive } from '../src/den-controller.mjs'
import { normalizeWebUrl } from '../src/core.mjs'

function fixture(t, { existing = false, delayed = false } = {}) {
  const values = new Map(), layoutSelection = createDenSignal({ activePanelId: null })
  const storage = { getItem: k => values.get(k) ?? null, setItem: (k, value) => values.set(k, value) }
  const summary = (id, cwd, main = false) => ({ id, cwd, blank: true, retainedBy: main ? { mainView: 1 } : {}, projectionValues: { agentPreset: 'research' } })
  const a = summary('a', '/a', true), b = summary('b', '/b'), c = summary('c', '/b')
  const sessionList = createDenSignal({ phase: 'ready', ids: ['a','b','c'], byId: { a, b, c } })
  const workspaceList = createDenSignal({ phase: 'ready', archivedSessionIds: [], items: [{ workspaceId: 'wa', path: '/a', sessionIds: ['a'] }, { workspaceId: 'wb', path: '/b', sessionIds: ['b','c'] }] })
  let i = 0, resolve
  const store = createDenState({ storage, mint: () => `pane-${++i}`, validateUrl: normalizeWebUrl })
  const live = { sessionId: 'a', blank: true, openState: 'open', pendingSubmissions: [] }
  const input = { phase: 'plain', attachmentIds: [], text: 'draft left under its original Session' }
  const calls = [], nextNavigation = new AbortController()
  const actions = createDenActions({ store, storage, sessionList, workspaceList, layout: { beginNavigation: () => nextNavigation.signal, panelInfo: layoutSelection, selectPanel(id) { layoutSelection.set({ activePanelId: id }) } },
    workspace: { getSnapshot: () => ({ tabs: [] }) },
    uiWorkspace: { connectWorkspace(id, options) { calls.push(['connect', id, options]); return delayed ? new Promise(done => { resolve = done }) : Promise.resolve('b') },
      openSession(id) {
        calls.push(['open', id])
        const { ids, byId } = sessionList.getSnapshot()
        sessionList.set({ phase: 'ready', ids, byId: Object.fromEntries(ids.map(key => [key, { ...byId[key], retainedBy: key === id ? { mainView: 1 } : {} }])) })
      } },
    readBoundSession: id => id === live.sessionId ? live : undefined,
    readBoundInput: id => id === live.sessionId ? input : undefined,
    createWorkspaceSession: async req => { calls.push(['fresh', req]); return 'c' },
    selectSessionPreset: async (id, preset) => { calls.push(['preset', id, preset]); return { ok: true, value: preset === 'refused' ? 'research' : preset } },
  })
  const active = () => denActive(store.getSnapshot())
  const id = active().board.id, desk = active().desk.id
  store.resizeBoard(id, .72); store.setBoardPinned(id, true)
  let other
  if (existing) {
    other = store.insertBoard(desk, { kind: 'session', sessionId: 'b' })
    store.focusBoard(id)
  }
  const submit = (workspace = 'wb', guard = () => true) => actions.switchBlankWorkspace(id, 'a', workspace, guard)
  t.after(() => actions.dispose())
  return { actions, active, store, storage, id, desk, other, calls, live, input, submit, layoutSelection, nextNavigation, complete: () => resolve('b') }
}

test('workspace switch keeps the pinned Desk board and uses the same preset; native sync cannot append a second board', async t => {
  const f = fixture(t)
  assert.equal(await f.submit('wa'), true)
  assert.deepEqual(f.calls, [])
  assert.equal(await f.submit(), true)
  await Promise.resolve()
  const { desk, board } = f.active()
  assert.equal(desk.boards.length, 1); assert.equal(desk.anchorId, f.id)
  assert.deepEqual(board, { id: f.id, kind: 'session', sessionId: 'b', width: .72, pinned: true })
  assert.deepEqual(f.calls, [['connect', 'wb', { agentPreset: 'research' }], ['open', 'b']])
})

test('an already-connected Host Session is shown even when the Desk layout write fails', async t => {
  const f = fixture(t)
  f.storage.setItem = () => { throw Error('quota') }
  assert.equal(await f.submit(), true)
  await Promise.resolve()
  assert.equal(f.active().board.id, f.id)
  assert.equal(f.active().board.sessionId, 'b')
  assert.equal(f.active().desk.boards.length, 1)
  assert.equal(f.store.getSnapshot().storageError, 'storageFailed')
  assert.deepEqual(f.calls, [['connect', 'wb', { agentPreset: 'research' }], ['open', 'b']])
})

test('workspace switch never reuses or changes an already open destination board', async t => {
  const f = fixture(t, { existing: true })
  assert.equal(await f.submit(), true)
  await Promise.resolve()
  assert.deepEqual(f.active().desk.boards.map(b => [b.id, b.sessionId]), [[f.id, 'c'], [f.other, 'b']])
  assert.deepEqual(f.calls, [['fresh', { workspaceId: 'wb', agentPreset: 'research' }], ['open', 'c']])
})

test('switch refuses attachments, late attachments, a pending first prompt, and a focus round trip', async t => {
  for (const cause of ['never', 'attachment', 'native-attachment', 'prompt', 'focus', 'navigation']) {
    const f = fixture(t, { delayed: true })
    let permitted = cause !== 'never'
    const work = f.submit('wb', () => permitted)
    if (cause !== 'never') {
      if (cause === 'attachment') permitted = false
      if (cause === 'native-attachment') f.input.attachmentIds.push('unsubmitted')
      if (cause === 'prompt') f.live.pendingSubmissions.push({ requestId: 'first' })
      if (cause === 'navigation') f.nextNavigation.abort()
      if (cause === 'focus') {
        f.layoutSelection.set({ activePanelId: 'other' })
        f.layoutSelection.set({ activePanelId: null })
      }
      f.complete()
    }
    assert.equal(await work, false, cause)
    assert.equal(f.active().board.sessionId, 'a')
    assert.equal(f.active().desk.boards.length, 1)
    assert.ok(!f.calls.some(([kind]) => kind === 'open'))
  }
})

test('preset changes target the current blank Session exactly, not a workspace navigation or global draft', async t => {
  const f = fixture(t)
  assert.equal(await f.actions.selectBlankPreset(f.id, 'b', 'standard'), false)
  assert.equal(await f.actions.selectBlankPreset(f.id, 'a', 'research'), true)
  assert.equal(await f.actions.selectBlankPreset(f.id, 'a', 'refused'), false, 'Host kept a different preset')
  assert.equal(await f.actions.selectBlankPreset(f.id, 'a', 'standard'), true)
  f.live.promptAttempted = true
  assert.equal(await f.actions.selectBlankPreset(f.id, 'a', 'other'), false)
  assert.deepEqual(f.calls, [['preset', 'a', 'refused'], ['preset', 'a', 'standard']])
})
