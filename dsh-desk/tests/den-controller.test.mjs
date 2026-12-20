import test from 'node:test'
import assert from 'node:assert/strict'
import { createDenActions, createDenSignal, denActive, denFileRuntimeBoards, denPaneWidth, denRailPrefs, denScrollLeft } from '../src/den-controller.mjs'
import { createDenState, DEN_STORAGE_KEY, denActiveFileSheet } from '../src/den-state.mjs'
import { createWebWorkspace, normalizeWebUrl, WEB_STORAGE_KEY } from '../src/core.mjs'

const fixedPages = () => new Map([[WEB_STORAGE_KEY, JSON.stringify({
  version: 1, initialized: true, pinnedPages: [{ id: 'web:fixed', title: 'Fixed', startUrl: 'https://fixed.example.test/' }],
})]])

async function setup({ values = new Map(), deskPrefs, activePanelId = null, terminalRuntime, fileRuntime, connectWorkspace, sessionPhase = 'ready', workspacePhase = 'ready' } = {}) {
  const storage = { getItem: k => values.get(k) ?? null, setItem: (k, v) => values.set(k, v) }
  const store = createDenState({ storage, mint: (() => { let next = 0; return () => 'id' + ++next })(), validateUrl: normalizeWebUrl })
  const workspace = createWebWorkspace({ storage })
  const ids = ['s1', 's2', 's3']
  const catalog = id => ({ phase: 'ready', ids, byId: Object.fromEntries(ids.map(name => [name, { retainedBy: name === id ? { mainView: 1 } : {} }])) })
  const sessions = createDenSignal(sessionPhase === 'ready' ? catalog('s1') : { phase: sessionPhase, ids: [], byId: {} })
  const workspaces = createDenSignal({ phase: workspacePhase, archivedSessionIds: [] })
  const panel = createDenSignal({ activePanelId })
  let navigation
  const beginNavigation = () => { navigation?.abort(); navigation = new AbortController(); return navigation.signal }
  const host = [], focusRequests = []
  const actions = createDenActions({ store, workspace, deskPrefs, terminalRuntime, fileRuntime, storage, sessionList: sessions, workspaceList: workspaces,
    requestComposer: (boardId, sessionId) => focusRequests.push([boardId, sessionId]),
    uiWorkspace: { connectWorkspace, openSession(id) { host.push(id); sessions.set(catalog(id)); panel.set({ activePanelId: null }) } },
    layout: { beginNavigation, panelInfo: panel, selectPanel(id) { panel.set({ activePanelId: id }) } } })
  await Promise.resolve()
  return { store, actions, workspace, workspaces, sessions, panel, catalog, host, focusRequests, beginNavigation, done() { actions.dispose(); return workspace.dispose() } }
}

for (const catalogName of ['sessions', 'workspaces']) for (const phase of ['loading', 'error']) {
  test(`local layout is immediately usable with ${catalogName} ${phase}; navigation waits for confirmation`, async t => {
    const saved = { version: 1, activeDeskId: 'saved', desks: [{ id: 'saved', name: 'Saved', activeBoardId: 'session', boards: [
      { id: 'session', kind: 'session', sessionId: 's2' }, { id: 'old', kind: 'session', sessionId: 's3' },
      { id: 'note', kind: 'file', file: { type: 'note', name: 'Local.md', path: '/docs/Local.md' } },
      { id: 'web', kind: 'web', sheets: [{ id: 'sheet', url: 'https://example.test/' }] },
    ] }] }
    const values = new Map([[WEB_STORAGE_KEY, JSON.stringify({ version: 1, initialized: true, pinnedPages: [] })], [DEN_STORAGE_KEY, JSON.stringify(saved)]])
    const synced = []
    const f = await setup({ values, [catalogName === 'sessions' ? 'sessionPhase' : 'workspacePhase']: phase,
      fileRuntime: { syncBoards: rows => synced.push(...rows) } })
    t.after(f.done)
    assert.equal(f.store.getSnapshot().ready, true)
    assert.equal(synced[0].file.path, '/docs/Local.md')
    assert.ok(f.workspace.getSnapshot().tabs.some(tab => tab.url === 'https://example.test/'))
    assert.ok(f.actions.addDesk('Local work'))
    assert.equal(f.actions.routeSession('s2'), false)
    assert.ok(f.actions.openDesk('saved'))
    assert.equal(denActive(f.store.getSnapshot()).board.id, 'session')
    assert.deepEqual(f.host, [])
    assert.deepEqual(JSON.parse(values.get(DEN_STORAGE_KEY)).desks[0].boards.map(b => b.id), ['session', 'old', 'note', 'web'])
    f.workspaces.set({ phase: 'ready', archivedSessionIds: ['s3'] })
    f.sessions.set(f.catalog('s1'))
    await Promise.resolve()
    assert.deepEqual(f.host, ['s2'])
    assert.equal(denActive(f.store.getSnapshot()).board.id, 'session')
    assert.deepEqual(denActive(f.store.getSnapshot()).desk.boards.map(b => b.id), ['session', 'note', 'web'])
  })
}

test('late catalog seeds a fresh Desk but never steals focus from newer local work', async t => {
  for (const create of [false, true]) {
    const f = await setup({ sessionPhase: 'loading' })
    t.after(f.done)
    const local = create && f.actions.addDesk('Local')
    f.sessions.set(f.catalog('s1'))
    await Promise.resolve()
    if (local) {
      assert.equal(denActive(f.store.getSnapshot()).desk.id, local)
      assert.equal(denActive(f.store.getSnapshot()).board, null)
    } else assert.equal(denActive(f.store.getSnapshot()).board.sessionId, 's1')
    assert.deepEqual(f.host, [])
  }
})

test('offline migration preserves legacy sessions and pins; explicit local focus wins over late default selection', async t => {
  for (const keepLocal of [false, true]) {
    const values = fixedPages()
    const legacy = JSON.stringify({ tabs: ['s2', 'missing', 's2'], pinned: ['s2'] })
    values.set('dsh.tab.view.v2', legacy)
    const f = await setup({ values, sessionPhase: 'loading' })
    t.after(f.done)
    const { board, desk } = denActive(f.store.getSnapshot())
    assert.equal(board.sessionId, 's2')
    assert.equal(board.pinned, true)
    assert.equal(desk.boards.at(-1).sheets[0].pinId, 'web:fixed')
    if (keepLocal) f.actions.focus(board.id) // Even clicking the already active tab is explicit.
    f.sessions.set(f.catalog('s1'))
    await Promise.resolve()
    const restored = denActive(f.store.getSnapshot())
    assert.equal(restored.board.sessionId, keepLocal ? 's2' : 's1')
    assert.deepEqual(restored.desk.boards.filter(b => b.kind === 'session').map(b => b.sessionId), keepLocal ? ['s2'] : ['s2', 's1'])
    assert.deepEqual(f.host, keepLocal ? ['s2'] : [])
    assert.equal(values.get('dsh.tab.view.v2'), legacy)
  }
})

test('one failed layout read is not evidence of first run; retry restores the saved selection without default navigation', async t => {
  const saved = JSON.stringify({ version: 1, activeDeskId: 'd', desks: [{ id: 'd', activeBoardId: 'w', boards: [
    { id: 'w', kind: 'web', sheets: [{ id: 'page', url: 'https://example.test/' }] },
  ] }] })
  const values = new Map([[DEN_STORAGE_KEY, saved]])
  let reads = 0
  values.get = key => { if (key === DEN_STORAGE_KEY && ++reads === 1) throw Error('read'); return Map.prototype.get.call(values, key) }
  const f = await setup({ values, sessionPhase: 'error' })
  t.after(f.done)
  assert.equal(reads, 1)
  assert.equal(f.store.getSnapshot().storageError, 'storageFailed')
  assert.ok(f.store.retryStorage())
  f.sessions.set(f.catalog('s1'))
  await Promise.resolve()
  assert.equal(denActive(f.store.getSnapshot()).board.id, 'w')
  assert.deepEqual(f.host, [])
})

test('a saved unresolved Session never steals a later local board or Host panel choice', async t => {
  for (const choice of ['local', 'panel']) {
    const values = new Map([[DEN_STORAGE_KEY, JSON.stringify({ version: 1, activeDeskId: 'd', desks: [{ id: 'd', activeBoardId: 's', boards: [
      { id: 's', kind: 'session', sessionId: 's2' }, { id: 'w', kind: 'web', sheets: [{ id: 'page' }] },
    ] }] })]])
    const f = await setup({ values, workspacePhase: 'error' })
    t.after(f.done)
    if (choice === 'local') f.actions.focus('w')
    else f.panel.set({ activePanelId: 'settings' })
    f.workspaces.set({ phase: 'ready', archivedSessionIds: [] })
    await Promise.resolve()
    assert.deepEqual(f.host, [])
    if (choice === 'local') assert.equal(denActive(f.store.getSnapshot()).board.id, 'w')
    else assert.equal(f.panel.getSnapshot().activePanelId, 'settings')
  }
})

for (const sessionPhase of ['ready', 'loading']) for (const sidebar of [false, true]) {
  test(`restoring a saved Session never exits settings (${sessionPhase}, sidebar=${sidebar})`, async t => {
    const values = new Map([[DEN_STORAGE_KEY, JSON.stringify({ version: 1, activeDeskId: 'd', desks: [{ id: 'd', activeBoardId: 's', boards: [
      { id: 's', kind: 'session', sessionId: 's2' },
    ] }] })]])
    const f = await setup({ values, activePanelId: 'settings', sessionPhase })
    t.after(f.done)
    f.sessions.set(f.catalog('s1'))
    await Promise.resolve()
    if (sidebar) f.sessions.set(f.catalog('s3'))
    await Promise.resolve()
    assert.equal(f.panel.getSnapshot().activePanelId, 'settings')
    assert.deepEqual(f.host, [])
    f.panel.set({ activePanelId: null })
    await Promise.resolve(); await Promise.resolve()
    assert.equal(denActive(f.store.getSnapshot()).board.sessionId, sidebar ? 's3' : 's2')
    assert.equal(f.actions.hostSelected(), sidebar ? 's3' : 's2')
    assert.deepEqual(f.host, sidebar ? [] : ['s2'])
  })
}

test('partial controller setup releases all earlier resources even if one unsubscribe fails', async () => {
  for (const failure of ['subscribe', 'sync']) {
    const active = new Set()
    const signal = name => ({ getSnapshot: () => ({ activePanelId: null, ids: [], desks: [], ready: true }), subscribe() {
      if (failure === 'subscribe' && name === 'panel') throw Error(failure)
      active.add(name)
      return () => { active.delete(name); if (name === 'store') throw Error('off') }
    } })
    let released = 0
    assert.throws(() => createDenActions({
      store: { ...signal('store'), reconcile() {} }, sessionList: signal('sessions'), workspaceList: signal('workspaces'),
      workspace: signal('web'), layout: { panelInfo: signal('panel') },
      fileCoordinator: { sync() { throw Error('sync') }, dispose() { released++ } },
    }), { message: failure })
    assert.equal(active.size, 0)
    assert.equal(released, 1)
  }
})

test('session navigation requests the exact composer, unlike click capture, reflow and catalog updates', async t => {
  const f = await setup()
  t.after(f.done)
  const current = () => denActive(f.store.getSnapshot()).board.id
  const first = current()
  assert.deepEqual(f.focusRequests, [])
  f.actions.routeSession('s2') // Launcher and quick finder
  const opened = f.actions.reveal.getSnapshot()
  assert.equal(opened.immediate, false)
  const second = current()
  await Promise.resolve()
  f.actions.moveFocus(-1)
  assert.deepEqual(f.actions.reveal.getSnapshot(), { ...opened, id: first, seq: opened.seq + 1 })
  await Promise.resolve()
  f.actions.moveFocus(1)
  assert.deepEqual(f.actions.reveal.getSnapshot(), { ...opened, seq: opened.seq + 2 })
  await Promise.resolve()
  assert.deepEqual(f.focusRequests, [[second, 's2'], [first, 's1'], [second, 's2']])
  f.actions.focus(first, { pan: false })
  f.actions.requestReveal(first, true)
  await Promise.resolve()
  f.sessions.set(f.catalog('s1'))
  await Promise.resolve()
  assert.equal(f.focusRequests.length, 3)
  f.sessions.set(f.catalog('s3')) // Sidebar
  await Promise.resolve()
  assert.deepEqual(f.focusRequests[3], [current(), 's3'])
  f.actions.openWeb('https://example.test/')
  assert.equal(f.focusRequests.length, 4)
})

test('sidebar navigation focuses a unique Session Board across desks and never reacts to intermediate panel state', async () => {
  const { store, actions, sessions, panel, catalog, done } = await setup()
  const first = denActive(store.getSnapshot()).board
  assert.equal(first.sessionId, 's1')
  const other = actions.addDesk('Other')
  assert.ok(other)
  const board = actions.openWeb('https://example.test/')
  assert.equal(denActive(store.getSnapshot()).board.id, board)
  panel.set({ activePanelId: 'plugins' })
  sessions.set(catalog('s2'))
  panel.set({ activePanelId: null })
  await Promise.resolve()
  assert.equal(denActive(store.getSnapshot()).board.sessionId, 's2')
  sessions.set(catalog('s1'))
  await Promise.resolve()
  assert.equal(denActive(store.getSnapshot()).board.id, first.id)
  assert.equal(store.getSnapshot().desks.flatMap(desk => desk.boards).filter(board => board.sessionId === 's1').length, 1)
  await done()
})

test('RC.1 routes projected child Sessions outside primary ids; only archive/removal retires the board', async t => {
  const f = await setup()
  t.after(f.done)
  const catalog = (mainView, selected) => {
    const list = f.catalog(selected)
    list.byId.child = { id: 'child', parentId: 's1', origin: 'subagent', retainedBy: { mainView } }
    list.byId.stale = { id: 'stale', retainedBy: {} }
    return list
  }
  f.sessions.set(catalog(1, 's1')) // mainView retain, before previous release
  f.sessions.set(catalog(1))
  await Promise.resolve()
  const child = denActive(f.store.getSnapshot()).board
  assert.equal(child.sessionId, 'child')
  assert.equal(f.actions.hostSelected(), 'child')
  assert.equal(f.actions.routeSession('stale'), false)
  f.sessions.set(catalog(0, 's1'))
  await Promise.resolve()
  assert.equal(denActive(f.store.getSnapshot()).board.sessionId, 's1')
  assert.equal(denActive(f.store.getSnapshot()).desk.boards.some(b => b.id === child.id), true)
  f.sessions.set(catalog(1))
  await Promise.resolve()
  assert.equal(denActive(f.store.getSnapshot()).board.id, child.id)
  f.workspaces.set({ phase: 'ready', archivedSessionIds: ['child'] })
  await Promise.resolve()
  assert.equal(denActive(f.store.getSnapshot()).desk.boards.some(b => b.id === child.id), false)
  assert.deepEqual(f.host, [])
})

test('RC.1 reopening the same mainView refocuses or restores its board; ordinary updates keep local focus', async t => {
  const f = await setup()
  t.after(f.done)
  const prior = denActive(f.store.getSnapshot()).board.id
  const pulse = () => {
    const overlap = f.catalog('s1')
    overlap.byId.s1.retainedBy.mainView = 2
    f.sessions.set(overlap)
    f.sessions.set(f.catalog('s1'))
  }
  const web = f.actions.openWeb('https://example.test/')
  f.sessions.set(f.catalog('s1'))
  await Promise.resolve()
  assert.equal(denActive(f.store.getSnapshot()).board.id, web)
  pulse()
  await Promise.resolve()
  assert.equal(denActive(f.store.getSnapshot()).board.id, prior)
  assert.ok(f.actions.closeBoard(prior))
  assert.equal(denActive(f.store.getSnapshot()).board.id, web)
  f.panel.set({ activePanelId: 'settings' })
  pulse()
  await Promise.resolve()
  assert.equal(denActive(f.store.getSnapshot()).board.id, web)
  f.panel.set({ activePanelId: null })
  await Promise.resolve()
  assert.equal(denActive(f.store.getSnapshot()).board.sessionId, 's1')
  pulse()
  f.actions.focus(web)
  await Promise.resolve()
  assert.equal(denActive(f.store.getSnapshot()).board.id, web, 'newer explicit local focus wins')
  assert.deepEqual(f.host, [])
})

test('a dismissed or superseded Session launch leaves the Host result alive without stealing focus', async t => {
  for (const change of ['dismiss', 'replace modal', 'panel round trip', 'board round trip', 'native focus', 'pending navigation', 'failure']) {
    let finish, fail
    const hostWrites = []
    const f = await setup({ connectWorkspace(id) { hostWrites.push(id); return new Promise((ok, bad) => { finish = ok; fail = bad }) } })
    t.after(f.done)
    const prior = denActive(f.store.getSnapshot()).board.id
    f.actions.openLauncher()
    const request = f.actions.modal.getSnapshot()
    const pending = f.actions.createSession('workspace', request)
    if (change === 'replace modal') f.actions.openLauncher()
    else if (change === 'panel round trip') { f.panel.set({ activePanelId: 'plugins' }); f.panel.set({ activePanelId: null }) }
    else if (change === 'board round trip') { f.actions.openWeb('https://example.test/'); f.actions.focus(prior) }
    else if (change === 'native focus') f.sessions.set(f.catalog('s3'))
    else if (change === 'pending navigation') f.beginNavigation()
    else f.actions.dismiss()
    if (change === 'failure') fail(new Error('late rejection'))
    else finish('s2')
    assert.equal(await pending, false, change)
    assert.equal(f.focusRequests.some(([, id]) => id === 's2'), false)
    assert.deepEqual(hostWrites, ['workspace'])
    assert.equal(f.host.includes('s2'), false)
    assert.ok(!f.store.getSnapshot().desks.flatMap(desk => desk.boards).some(board => board.sessionId === 's2'))
    assert.equal(f.actions.notice.getSnapshot(), null)
  }
})

test('a Session launch whose context stays current routes exactly once', async t => {
  const f = await setup({ connectWorkspace: async () => 's2' })
  t.after(f.done)
  f.actions.openLauncher()
  assert.equal(await f.actions.createSession('workspace', f.actions.modal.getSnapshot()), true)
  assert.equal(denActive(f.store.getSnapshot()).board.sessionId, 's2')
  assert.deepEqual(f.focusRequests, [[denActive(f.store.getSnapshot()).board.id, 's2']])
  assert.deepEqual(f.host, ['s2'])
})

test('deleting an inactive Desk keeps the active board, scroll reveal, and Host selection', async () => {
  const { store, actions, host, done } = await setup()
  const active = denActive(store.getSnapshot())
  const inactive = store.createDesk('Inactive')
  store.selectDesk(active.desk.id)
  const reveal = actions.reveal.getSnapshot()
  assert.equal(actions.deleteDesk(inactive, active.desk.id), true)
  assert.equal(denActive(store.getSnapshot()).board.id, active.board.id)
  assert.equal(actions.reveal.getSnapshot(), reveal)
  assert.deepEqual(host, [])
  await done()
})

test('file Boards synchronize by exact membership, update position offstage, and protect a dirty or saving note', async () => {
  const sync = []
  const states = new Map()
  const fileRuntime = {
    syncBoards: boards => sync.push(boards.map(board => board.id)),
    canClose: id => !states.get(id)?.dirty && !states.get(id)?.saving,
    view: board => ({ getSnapshot: () => states.get(board.id) }),
  }
  const { store, actions, done } = await setup({ fileRuntime })
  const sourceDesk = store.getSnapshot().activeDeskId
  assert.equal(actions.openFile({ name: 'bad.txt', type: 'note' }), null)
  const pdf = actions.openFile({ name: 'Article.pdf', type: 'pdf', page: 2 })
  const note = actions.openFile({ name: 'Notes.md', type: 'note' })
  assert.ok(pdf && note)
  assert.deepEqual(sync, [[pdf], [pdf, note]])
  assert.equal(actions.updateFilePosition(pdf, { page: 8, zoom: 1.2 }), true)
  assert.equal(denActive(store.getSnapshot()).board.id, note)
  assert.equal(sync.length, 2, 'a position change must not touch volatile file records')
  states.set(note, { dirty: true, saving: true })
  assert.equal(actions.closeFileBoard(note, true), false)
  assert.equal(actions.closeActive(), false)
  assert.equal(actions.modal.getSnapshot(), null)
  states.set(note, { dirty: true })
  assert.equal(actions.closeActive(), false)
  assert.deepEqual(actions.modal.getSnapshot(), { kind: 'closeFile', id: note })
  actions.dismiss()
  const destination = actions.addDesk('Reading')
  assert.equal(actions.openDesk(sourceDesk), true)
  const i = store.getSnapshot().desks.findIndex(d => d.id === destination)
  assert.equal(actions.transferFocusedToDeskAt(i + 1), true)
  assert.equal(sync.length, 2, 'moving a dirty note preserves its runtime and identity')
  assert.equal(store.getSnapshot().activeDeskId, sourceDesk)
  assert.equal(actions.closeFileBoard(note, true), true)
  assert.deepEqual(sync.at(-1), [pdf])
  await done()
})

test('mixed file Sheets keep independent runtime records; closing one cannot discard a sibling draft', async () => {
  const synced = [], records = new Map(), reloads = []
  const fileRuntime = { syncBoards: rows => synced.push(rows.map(row => row.id)),
    canClose: id => !records.get(id)?.dirty && !records.get(id)?.saving,
    view: row => ({ getSnapshot: () => records.get(row.id) }), reload: (id, discard) => reloads.push([id, discard]) > 0 }
  const { store, actions, done } = await setup({ fileRuntime })
  const board = actions.openFile({ name: 'Paper.pdf', type: 'pdf', page: 12 })
  const note = actions.openFile({ name: 'Notes.md', type: 'note' }, board)
  assert.notEqual(note, board)
  assert.equal(denActive(store.getSnapshot()).board.fileId, note)
  assert.deepEqual(denFileRuntimeBoards(store.getSnapshot()).map(row => row.id), [board, note])
  assert.deepEqual(denFileRuntimeBoards(store.getSnapshot(), true).map(row => row.id), [note])
  records.set(note, { dirty: true })
  assert.equal(actions.selectFileSheet(board, board), true)
  assert.equal(denActiveFileSheet(denActive(store.getSnapshot()).board).file.page, 12)
  assert.deepEqual(denFileRuntimeBoards(store.getSnapshot(), true).map(row => row.id), [board])
  assert.equal(actions.closeFileBoard(board), false, 'a hidden draft protects the whole board')
  assert.deepEqual(actions.modal.getSnapshot(), { kind: 'closeFile', id: board })
  actions.dismiss()
  assert.equal(actions.closeFileSheet(board, note), false)
  assert.deepEqual(actions.modal.getSnapshot(), { kind: 'closeFile', id: board, sheetId: note })
  assert.equal(actions.reloadFileSheet(board, note, true), true)
  assert.deepEqual(reloads, [[note, true]])
  assert.equal(actions.closeFileSheet(board, note, true), true)
  assert.deepEqual(synced.at(-1), [board])
  assert.equal(denActiveFileSheet(denActive(store.getSnapshot()).board).file.name, 'Paper.pdf')
  await done()
})

test('closing a final Sheet requests its newly active fixed neighbor but not while hidden', async () => {
  const { store, actions, workspace, host, done } = await setup({ values: fixedPages() })
  const first = denActive(store.getSnapshot()).board
  assert.equal(workspace.getSnapshot().tabs.find(tab => tab.pinned).requested, false)
  const id = actions.openWeb('https://example.test/')
  const sheet = denActive(store.getSnapshot()).board.sheetId
  assert.equal(actions.closeSheet(id, sheet), true)
  // The next board is now the active selection, so no second click is needed.
  const chosen = denActive(store.getSnapshot()).board
  assert.equal(chosen.kind, 'web')
  assert.equal(workspace.getSnapshot().tabs.find(tab => tab.pinned).requested, true)
  assert.equal(actions.reveal.getSnapshot().id, chosen.id)
  assert.equal(first.sessionId, 's1')
  assert.deepEqual(host, [])
  await done()
})

test('numeric Desk switching and transfer follow current Desk order and no-op for a missing slot', async () => {
  const { store, actions, workspace, panel, host, done } = await setup({ values: fixedPages() })
  const start = denActive(store.getSnapshot())
  const second = actions.addDesk('Second')
  const third = actions.addDesk('Third')
  assert.equal(store.reorderDesk(third, 1), true)
  assert.equal(actions.switchDeskAt(1), true)
  const before = store.getSnapshot()
  for (const invalid of [0, -1, '2', 2.5, 4, NaN, Infinity]) {
    assert.equal(actions.switchDeskAt(invalid), false)
    assert.equal(actions.transferFocusedToDeskAt(invalid), false)
  }
  assert.equal(actions.transferFocusedToDeskAt(1), false)
  assert.equal(actions.switchDeskAt(1), false)
  assert.equal(store.getSnapshot(), before)
  assert.equal(actions.transferFocusedToDeskAt(2), true)
  assert.equal(store.getSnapshot().activeDeskId, start.desk.id)
  const { board } = denActive(store.getSnapshot())
  assert.equal(board.kind, 'web')
  assert.equal(workspace.getSnapshot().tabs[0].requested, true)
  assert.equal(actions.reveal.getSnapshot().id, board.id)
  const desks = store.getSnapshot().desks
  assert.deepEqual(desks.map(desk => desk.id), [start.desk.id, third, second])
  assert.equal(desks[1].boards[0], start.board)
  assert.equal(desks[1].activeBoardId, start.board.id)
  assert.equal(desks[1].anchorId, start.board.id)
  assert.deepEqual(desks[2].boards, [])
  assert.deepEqual(host, [])
  panel.set({ activePanelId: 'settings' })
  assert.equal(actions.transferFocusedToDeskAt(2), false)
  assert.equal(actions.switchDeskAt(2), true)
  assert.equal(panel.getSnapshot().activePanelId, null)
  assert.equal(denActive(store.getSnapshot()).board, start.board)
  await done()
})

for (const activeFile of [false, true]) {
  test(`numeric transfer moves the entire mixed board with ${activeFile ? 'a PDF' : 'a live page'} selected`, async t => {
    const synced = []
    const draft = { dirty: true, text: 'unsaved' }
    const records = new Map()
    const fileRuntime = {
      syncBoards: rows => synced.push(rows.map(row => row.id)),
      canClose: id => !records.get(id)?.dirty,
      view: row => ({ getSnapshot: () => records.get(row.id) }),
    }
    const { store, actions, workspace, host, done } = await setup({ fileRuntime, values: fixedPages() })
    t.after(done)
    const { desk: source, board: neighbor } = denActive(store.getSnapshot())
    const id = source.boards.find(board => board.kind === 'web').id
    const live = actions.openSheet(id, 'https://example.test/')
    const pdf = actions.openFile({ name: 'Article.pdf', type: 'pdf', page: 8 }, id)
    const note = actions.openFile({ name: 'Notes.md', type: 'note' }, id)
    assert.ok(live && pdf && note)
    records.set(note, draft)
    assert.equal(activeFile ? actions.selectFileSheet(id, pdf) : actions.selectSheet(id, live), true)
    const dest = store.createDesk('Destination')
    const existing = store.insertBoard(dest, { kind: 'session', sessionId: 's2' })
    const unrelated = store.getSnapshot().desks.find(desk => desk.id === dest)
    assert.equal(actions.switchDeskAt(1), true)
    assert.equal(store.resizeBoard(id, .75), true)
    const before = denActive(store.getSnapshot()).board
    assert.equal(before.id, id)
    assert.equal(before.sheetId, live)
    assert.equal(denActiveFileSheet(before)?.id, activeFile ? pdf : undefined)
    const core = workspace.getSnapshot().tabs.find(tab => tab.id === `web:sheet:${live}`)
    assert.equal(core.requested, true)
    assert.equal(workspace.getSnapshot().tabs.find(tab => tab.id === 'web:fixed').requested, false)
    const catalogEvents = synced.length
    assert.equal(actions.transferFocusedToDeskAt(2), true)
    const after = store.getSnapshot()
    assert.equal(after.activeDeskId, source.id)
    assert.equal(denActive(after).board, neighbor)
    assert.deepEqual(after.desks[0].boards, [neighbor])
    assert.equal(actions.reveal.getSnapshot().id, neighbor.id)
    const target = after.desks.find(desk => desk.id === dest)
    assert.equal(target.activeBoardId, existing)
    assert.equal(target.anchorId, unrelated.anchorId)
    const { width, ...boardAtDestination } = before
    assert.equal(width, .75)
    assert.deepEqual(target.boards, [...unrelated.boards, boardAtDestination])
    assert.equal(target.boards[1].sheets, before.sheets)
    assert.equal(target.boards[1].fileSheets, before.fileSheets)
    assert.deepEqual(workspace.getSnapshot().tabs.find(tab => tab.id === core.id), core)
    assert.equal(workspace.getSnapshot().tabs.find(tab => tab.id === 'web:fixed').requested, false)
    assert.equal(synced.length, catalogEvents, 'moving the board does not replace its file runtime records')
    assert.equal(records.get(note), draft)
    assert.ok(host.every(id => id === neighbor.sessionId), 'do not select the destination Session')
  })
}

test('toggleFocusedPin delegates to the selected Sheet or focused board; a blank web URL does not escape', async () => {
  const { store, actions, workspace, done } = await setup()
  const { desk, board } = denActive(store.getSnapshot())
  assert.equal(actions.toggleFocusedPin(), true)
  assert.equal(denActive(store.getSnapshot()).board.pinned, true)
  assert.equal(actions.closeBoard(board.id), false)
  assert.equal(actions.toggleFocusedPin(), true)
  assert.equal(denActive(store.getSnapshot()).board.pinned, undefined)
  const id = actions.openWeb('https://example.test/')
  const first = denActive(store.getSnapshot()).board.sheets[0]
  const second = actions.openSheet(id, 'https://another.test/')
  assert.equal(actions.toggleFocusedPin(), true)
  const pinned = denActive(store.getSnapshot()).board
  assert.equal(pinned.sheets[0], first)
  assert.deepEqual(pinned.sheets[1], { id: second, pinId: `web:sheet:${second}` })
  assert.equal(workspace.getSnapshot().tabs.find(tab => tab.id === `web:sheet:${second}`).pinned, true)
  assert.equal(actions.toggleFocusedPin(), true)
  assert.equal(workspace.getSnapshot().tabs.find(tab => tab.id === `web:sheet:${second}`).pinned, false)
  actions.openSheet(id)
  const before = store.getSnapshot()
  assert.equal(actions.toggleFocusedPin(), false)
  assert.equal(store.getSnapshot(), before)
  const term = store.insertBoard(desk.id, { kind: 'terminal', sessionId: 's1', terminalId: 'pty' })
  assert.equal(actions.toggleFocusedPin(), true)
  assert.equal(denActive(store.getSnapshot()).board.pinned, true)
  assert.equal(actions.closeBoard(term), false)
  assert.equal(actions.toggleFocusedPin(), true)
  assert.equal(denActive(store.getSnapshot()).board.pinned, undefined)
  await done()
})

test('restoration and Desk selection load only a selected fixed sheet on the visible main panel', async () => {
  const values = new Map([
    ['koishi.web.desks.v1', JSON.stringify({ version: 1, activeDeskId: 'one', desks: [
      { id: 'one', name: 'One', activeBoardId: 'fixed1', boards: [{ id: 'fixed1', kind: 'web', sheetId: 'shared1', sheets: [{ id: 'shared1', pinId: 'web:chatgpt' }] }] },
      { id: 'two', name: 'Two', activeBoardId: 'fixed2', boards: [{ id: 'fixed2', kind: 'web', sheetId: 'shared2', sheets: [{ id: 'shared2', pinId: 'web:second' }] }] },
    ] })],
    ['koishi.web.pins.v1', JSON.stringify({ version: 1, initialized: true, pinnedPages: [
      { id: 'web:chatgpt', title: 'One', startUrl: 'https://chatgpt.com/' },
      { id: 'web:second', title: 'Two', startUrl: 'https://example.org/' },
    ] })],
  ])
  const { store, actions, workspace, panel, done } = await setup({ values, activePanelId: 'plugins' })
  const requested = () => workspace.getSnapshot().tabs.filter(tab => tab.requested).map(tab => tab.id)
  assert.deepEqual(requested(), [])
  assert.equal(actions.requestSheet('fixed2', 'shared2'), false)
  panel.set({ activePanelId: null })
  await Promise.resolve()
  assert.equal(denActive(store.getSnapshot()).board.id, 'fixed1')
  assert.deepEqual(requested(), ['web:chatgpt'])
  assert.equal(actions.switchDeskAt(2), true)
  assert.deepEqual(requested(), ['web:chatgpt', 'web:second'])
  await done()
})

test('opening a terminal creates it once; closing it is direct without changing the Session', async () => {
  const calls = []
  const terminalRuntime = {
    syncBoards() {},
    create(board) { calls.push(['create', board.sessionId, board.id]); return { terminalId: 'live-pty' } },
    close(board) { calls.push(['close', board.sessionId, board.terminalId]) },
  }
  const { store, actions, host, done } = await setup({ terminalRuntime })
  const other = store.insertBoard(store.getSnapshot().activeDeskId, { kind: 'terminal', sessionId: 's2', terminalId: 'saved-pty' })
  const id = actions.openTerminal('s1')
  assert.ok(id)
  const started = actions.retryTerminal(id)
  assert.equal(started, actions.retryTerminal(id))
  assert.equal(await started, true)
  assert.equal(denActive(store.getSnapshot()).board.terminalId, 'live-pty')
  assert.equal(actions.toggleFocusedPin(), true)
  assert.equal(actions.closeBoard(id), false)
  assert.equal(actions.toggleFocusedPin(), true)
  const closing = actions.closeActive()
  assert.equal(closing, actions.closeBoard(id))
  assert.equal(actions.modal.getSnapshot(), null)
  assert.equal(await closing, true)
  assert.deepEqual(calls, [['create', 's1', id], ['close', 's1', 'live-pty']])
  assert.equal(store.getSnapshot().desks[0].boards.some(item => item.id === id), false)
  assert.equal(store.getSnapshot().desks[0].boards.some(item => item.id === other), true)
  assert.deepEqual(host, [])
  await done()
})

test('confirmed shell exit closes its exact board, even pinned, without closing the Session or another terminal', async () => {
  const calls = []
  let state = 'running'
  const terminalRuntime = {
    syncBoards() {},
    hasExited: board => board.terminalId === 'exited-pty' && state === 'exited',
    close(board) { calls.push([board.sessionId, board.terminalId]); return Promise.reject(new Error('cleanup refused')) },
  }
  const { store, actions, host, done } = await setup({ terminalRuntime })
  const desk = denActive(store.getSnapshot()).desk
  const other = store.insertBoard(desk.id, { kind: 'terminal', sessionId: 's1', terminalId: 'other-pty' })
  const exited = store.insertBoard(desk.id, { kind: 'terminal', sessionId: 's1', terminalId: 'exited-pty', pinned: true })
  actions.focus(exited)
  assert.equal(actions.closeExitedTerminal(exited, 's1', 'exited-pty'), false)
  state = 'failed'
  assert.equal(actions.closeExitedTerminal(exited, 's1', 'exited-pty'), false)
  state = 'exited'
  assert.equal(actions.closeExitedTerminal(exited, 's1', 'other-pty'), false)
  assert.equal(actions.closeExitedTerminal(exited, 's2', 'exited-pty'), false)
  assert.equal(actions.closeExitedTerminal(exited, 's1', 'exited-pty'), true)
  assert.equal(actions.closeExitedTerminal(exited, 's1', 'exited-pty'), false)
  assert.deepEqual(calls, [['s1', 'exited-pty']])
  assert.ok(denActive(store.getSnapshot()).desk.boards.some(board => board.id === other))
  assert.equal(actions.closeExitedTerminal(exited, 's1', 'exited-pty'), false)
  assert.deepEqual(host, [])
  await done()
})

test('same-turn close cancels unsent creation, while delayed creation cannot resurrect a closed board', async () => {
  let settle
  const calls = []
  const terminalRuntime = {
    syncBoards() {},
    create(board) { calls.push(['create', board.id]); return new Promise(resolve => { settle = resolve }) },
    close(board) { calls.push(['close', board.id]); return undefined },
  }
  const { store, actions, done } = await setup({ terminalRuntime })
  const unopened = actions.openTerminal('s1')
  assert.equal(await actions.closeBoard(unopened), true)
  assert.deepEqual(calls, [['close', unopened]])
  const id = actions.openTerminal('s1')
  const created = actions.retryTerminal(id)
  await Promise.resolve()
  const closing = actions.closeBoard(id)
  assert.equal(actions.toggleFocusedPin(), false)
  assert.equal(actions.retryTerminal(id), false)
  assert.equal(await closing, true)
  settle({ terminalId: 'late-pty' })
  assert.equal(await created, false)
  assert.equal(store.getSnapshot().desks[0].boards.some(board => board.id === id), false)
  assert.deepEqual(calls, [['close', unopened], ['create', id], ['close', id]])
  await done()
})

test('opening or focusing a restored missing PTY never creates one; failed manual close can retry', async () => {
  const calls = []
  const terminalRuntime = {
    syncBoards() {},
    create() { assert.fail('restored boards must not open a new PTY') },
    close(board) { calls.push([board.sessionId, board.terminalId]); if (calls.length === 1) throw Error('remote failed') },
  }
  const { store, actions, done } = await setup({ terminalRuntime })
  const id = store.insertBoard(store.getSnapshot().activeDeskId, { kind: 'terminal', sessionId: 's1', terminalId: 'missing-pty' })
  assert.equal(actions.focus(id), true)
  assert.equal(actions.retryTerminal(id), false)
  assert.equal(await actions.closeBoard(id), false)
  assert.equal(denActive(store.getSnapshot()).board.terminalId, 'missing-pty')
  assert.equal(actions.notice.getSnapshot(), 'failed')
  assert.equal(await actions.closeBoard(id), true)
  assert.deepEqual(calls, [['s1', 'missing-pty'], ['s1', 'missing-pty']])
  await done()
})

test('explicit unavailable-terminal removal never attempts Host close or recreates the saved terminal', async t => {
  const f = await setup()
  t.after(f.done)
  const desk = denActive(f.store.getSnapshot()).desk.id
  const id = f.store.insertBoard(desk, { kind: 'terminal', sessionId: 's1', terminalId: 'pty-unknown' })
  assert.equal(f.actions.closeBoard(id), false)
  assert.equal(denActive(f.store.getSnapshot()).board.terminalId, 'pty-unknown')
  assert.equal(f.actions.retryTerminal(id), false)
  assert.equal(f.actions.removeUnavailableTerminal(id), true)
  assert.equal(f.store.getSnapshot().desks.flatMap(item => item.boards).some(board => board.id === id), false)
  assert.deepEqual(f.host, [])
})

test('terminal links use the regular new Web Board only from a live terminal on the displayed Desk', async t => {
  const f = await setup()
  t.after(f.done)
  const source = denActive(f.store.getSnapshot()).desk.id
  const tty = f.store.insertBoard(source, { kind: 'terminal', sessionId: 's1', terminalId: 'pty' })
  for (const value of ['javascript:alert(1)', 'file:///temp', 'https://user:pw@example.test/', '//example.test', 'https:///example.test', 'http://example.test/\tq']) {
    assert.equal(f.actions.openTerminalLink(tty, value), false, value)
  }
  f.panel.set({ activePanelId: 'plugins' })
  assert.equal(f.actions.openTerminalLink(tty, 'https://example.test'), false)
  f.panel.set({ activePanelId: null })
  assert.ok(f.actions.addDesk('Other'))
  assert.equal(f.actions.openTerminalLink(tty, 'https://example.test'), false)
  assert.equal(f.actions.openDesk(source), true)
  assert.equal(f.actions.openTerminalLink(tty, 'HTTPS://example.test/a?q=b#c'), true)
  const { board } = denActive(f.store.getSnapshot())
  assert.equal(board.kind, 'web')
  assert.equal(board.sheets[0].url, 'https://example.test/a?q=b#c')
  assert.equal(f.workspace.getSnapshot().tabs.find(tab => tab.url === board.sheets[0].url)?.requested, true)
})

test('focused width steps by 10% of app pixels and no-ops at bounds and on narrow rails', async () => {
  const { store, actions, done } = await setup()
  const active = denActive(store.getSnapshot()).board
  const actual = () => denPaneWidth(1000, denActive(store.getSnapshot()).board.width, 2)
  assert.equal(actual(), 482)
  assert.equal(actions.adjustFocusedWidth(1, 1000, 1200), true)
  assert.equal(actual(), 602)
  assert.equal(actions.reveal.getSnapshot().id, active.id)
  assert.equal(actions.adjustFocusedWidth(-1, 1000), true)
  assert.equal(actual(), 502)
  assert.equal(actions.adjustFocusedWidth(-1, 1000, 5000), true)
  assert.equal(actual(), 342)
  const min = store.getSnapshot()
  assert.equal(actions.adjustFocusedWidth(-1, 1000), false)
  assert.equal(actions.adjustFocusedWidth(1, 619), false)
  assert.equal(actions.adjustFocusedWidth(2, 1000), false)
  assert.equal(actions.adjustFocusedWidth(1, 1000, 0), false)
  assert.equal(actions.adjustFocusedWidth(1, NaN), false)
  assert.equal(store.getSnapshot(), min)
  await done()
})

test('live width preferences preserve the ledger and step from the current pixels, not a stale default', async t => {
  const deskPrefs = createDenSignal({ boardWidth: 60, railGap: 20, widthStep: 5 })
  const values = new Map()
  const { store, actions, done } = await setup({ deskPrefs, values })
  t.after(done)
  const board = () => denActive(store.getSnapshot()).board
  const pixels = () => denPaneWidth(1000, board().width, deskPrefs.getSnapshot())
  assert.equal(pixels(), 564)
  assert.equal(board().width, undefined)
  assert.equal(actions.adjustFocusedWidth(1, 1000, 1200), true)
  assert.equal(pixels(), 624)
  assert.equal(board().width, .65)
  const saved = values.get(DEN_STORAGE_KEY)
  const snapshot = store.getSnapshot()
  deskPrefs.set({ boardWidth: 100, railGap: 4, widthStep: 20 })
  assert.equal(pixels(), 645)
  assert.equal(store.getSnapshot(), snapshot)
  assert.equal(values.get(DEN_STORAGE_KEY), saved)
  assert.equal(actions.adjustFocusedWidth(-1, 1000, 1200), true)
  assert.equal(pixels(), 405)
  assert.equal(actions.adjustFocusedWidth(1, 619, 1200), false)
})

test('rail layout selection excludes command-only and unrelated settings; narrow and full panes use both edges', () => {
  const previous = denRailPrefs()
  assert.deepEqual(previous, { boardWidth: 50, railGap: 12 })
  assert.equal(denRailPrefs({ railGap: 12, widthStep: 5, other: 'unrelated' }, previous), previous)
  assert.equal(denRailPrefs({ railGap: NaN, boardWidth: 0 }, previous), previous)
  for (const railGap of [4, 12, 24]) {
    const prefs = { railGap, boardWidth: 100 }
    assert.equal(denPaneWidth(1000, undefined, prefs), 1000 - 2 * railGap)
    assert.equal(denPaneWidth(1000, .75, prefs), (1000 - 2 * railGap) * .75)
    assert.equal(denPaneWidth(619, .75, prefs), 619 - 2 * railGap)
    assert.equal(denPaneWidth(619, undefined, { railGap }), 619 - 2 * railGap)
    assert.equal(denPaneWidth(1001, undefined, { railGap }), Math.floor((1001 - 3 * railGap) / 2))
    assert.equal(denPaneWidth(620, undefined, { railGap, boardWidth: 35 }), (620 - 3 * railGap) / 2)
  }
  assert.equal(denPaneWidth(1000, undefined, { railGap: 4, boardWidth: 35 }), 345)
  const geometry = { current: 0, viewportLeft: 10, viewportWidth: 1000, paneLeft: 234, paneRight: 1040, railGap: 24, limit: 500 }
  assert.equal(denScrollLeft(geometry), 54)
  assert.equal(denScrollLeft({ ...geometry, restore: true }), 200)
  assert.equal(denScrollLeft({ ...geometry, current: 50, paneLeft: 20 }), 36)
})

test('scroll geometry reveals boards without artificial trailing space', () => {
  assert.equal(denPaneWidth(500, 0.35), 476)
  assert.equal(denPaneWidth(1000, undefined, 1), 482)
  assert.equal(denPaneWidth(1000, undefined, 2), 482)
  assert.equal(denPaneWidth(620, undefined, 2), 292)
  assert.equal(denPaneWidth(1000, undefined, 3), 482)
  assert.equal(denPaneWidth(1000, 0.35, 1), 342)
  const geometry = { current: 0, viewportLeft: 0, viewportWidth: 1000, limit: 72 }
  assert.equal(denScrollLeft({ ...geometry, paneLeft: 566, paneRight: 1060 }), 72, 'reveal only the clipped right edge')
  assert.equal(denScrollLeft({ ...geometry, paneLeft: 12, paneRight: 554 }), 0, 'fully visible left board needs no movement')
  assert.equal(denScrollLeft({ ...geometry, current: 72, paneLeft: -60, paneRight: 482 }), 0, 'moving back reveals the missing left edge')
  assert.equal(denScrollLeft({ ...geometry, paneLeft: 510, paneRight: 988, limit: 0 }), 0, 'two fitting boards do not pan')
  assert.equal(denScrollLeft({ ...geometry, paneLeft: 566, paneRight: 1060, restore: true }), 72, 'restoring the last board still stops at the content edge')
  assert.equal(denScrollLeft({ ...geometry, paneLeft: 530, paneRight: 1008 }), 20, 'non-final boards move only enough to fit')
})
