import assert from 'node:assert/strict'
import { setImmediate as turn } from 'node:timers/promises'
import test from 'node:test'
import { createDenActions, createDenSignal, denLocate } from '../src/den-controller.mjs'
import { createDenState, DEN_STORAGE_KEY } from '../src/den-state.mjs'
import { createDenTerminalRuntime } from '../src/den-terminal-runtime.mjs'

// Only the serialized layout and the synthetic Host survive a fresh page.
function fixture(t) {
  const values = new Map()
  const live = new Map()
  const log = { creates: [], closes: [], holds: [], savedAtCreate: [] }
  const fault = { loseReply: true, failWrite: () => false }
  let serial = 0
  const storage = {
    getItem: key => values.get(key) ?? null,
    setItem(key, value) { if (fault.failWrite(JSON.parse(value))) throw Error('storage full'); values.set(key, value) },
  }
  const diskBoard = () => JSON.parse(values.get(DEN_STORAGE_KEY)).desks.flatMap(desk => desk.boards).find(board => board.kind === 'terminal')
  const ok = value => ({ ok: true, value })
  const remote = {
    terminal: {
      environment: async () => ok({ maxCols: 100, maxRows: 50 }),
      async create(_session, { id }) {
        log.creates.push(id); log.savedAtCreate.push(diskBoard()?.terminalAttemptId)
        if (!live.has(id)) live.set(id, { id, state: 'running', cols: 80, rows: 24, shell: { path: '/test/sh' } })
        if (fault.loseReply) { fault.loseReply = false; throw Error('reply lost after commit') }
        return ok(live.get(id))
      },
      async close(_session, id) { log.closes.push(id); live.delete(id); return ok(undefined) },
      async *retain(_session, id, signal) {
        log.holds.push(id)
        if (!live.has(id)) throw Object.assign(Error('missing'), { code: 'terminal/unavailable' })
        yield { type: 'retained' }
        if (!signal.aborted) await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }))
      },
    },
    $stream({ open }) {
      const ac = new AbortController()
      return { dispose: () => ac.abort(), async *[Symbol.asyncIterator]() {
        for await (const value of open(ac.signal)) yield { value, generation: 1, signal: ac.signal, accept() {} }
      } }
    },
  }
  const page = (withTerminal = true) => {
    const runtime = withTerminal ? createDenTerminalRuntime({ remote, randomId: () => 'pty-' + ++serial }) : null
    const store = createDenState({ storage, mint: () => 'board-' + ++serial })
    const actions = createDenActions({ store, storage, terminalRuntime: runtime, workspace: { getSnapshot: () => ({ tabs: [] }) },
      sessionList: createDenSignal({ phase: 'ready', ids: ['s'], byId: { s: {} } }), workspaceList: createDenSignal({ phase: 'ready' }),
      layout: { panelInfo: createDenSignal({ activePanelId: null }) }, uiWorkspace: {} })
    const dispose = async () => { actions.dispose(); if (runtime) await runtime.dispose() }
    t.after(dispose)
    return { actions, store, runtime, board: id => denLocate(store.getSnapshot(), id)?.board, dispose }
  }
  return { page, live, log, fault, diskBoard }
}

test('lost create reply and page reload: retry reuses the durable id, close cleans the only shell', async t => {
  const { page, live, log, diskBoard } = fixture(t)
  const a = page(), id = a.actions.openTerminal('s')
  assert.equal(await a.actions.retryTerminal(id), false)
  const [pty] = live.keys()
  assert.ok(pty)
  assert.equal(diskBoard().terminalId, null)
  assert.equal(diskBoard().terminalAttemptId, pty)
  await a.dispose()
  const b = page()
  await turn()
  assert.deepEqual(log.creates, [pty]); assert.deepEqual(log.holds, [])
  assert.equal(await b.actions.retryTerminal(id), true)
  assert.deepEqual(log.creates, [pty, pty]); assert.deepEqual(log.savedAtCreate, [pty, pty])
  assert.deepEqual([...live.keys()], [pty])
  assert.equal(diskBoard().terminalId, pty); assert.equal(diskBoard().terminalAttemptId, undefined)
  assert.equal(await b.actions.closeBoard(id), true)
  assert.deepEqual(log.closes, [pty]); assert.equal(live.size, 0); assert.equal(diskBoard(), undefined)
})

test('after reload close targets the original unconfirmed id without starting, even after a page with no terminal service', async t => {
  const { page, live, log, diskBoard } = fixture(t)
  const a = page(), id = a.actions.openTerminal('s')
  await a.actions.retryTerminal(id); await a.dispose()
  const pty = diskBoard().terminalAttemptId
  const offline = page(false)
  assert.equal(offline.actions.closeBoard(id), false); assert.equal(diskBoard().terminalAttemptId, pty)
  await offline.dispose()
  const b = page()
  assert.equal(await b.actions.closeBoard(id), true)
  assert.deepEqual(log.creates, [pty]); assert.deepEqual(log.closes, [pty]); assert.equal(live.size, 0)
})

test('a failed reservation write never sends create; a deliberate retry can start after storage recovers', async t => {
  const { page, live, log, fault, diskBoard } = fixture(t)
  fault.loseReply = false
  fault.failWrite = layout => layout.desks.some(desk => desk.boards.some(board => board.terminalAttemptId))
  const a = page(), id = a.actions.openTerminal('s')
  assert.equal(await a.actions.retryTerminal(id), false)
  assert.equal(a.store.getSnapshot().storageError, 'storageFailed')
  assert.equal(diskBoard().terminalAttemptId, undefined); assert.equal(a.board(id).terminalAttemptId, undefined)
  assert.deepEqual(log.creates, []); assert.equal(live.size, 0)
  fault.failWrite = () => false
  assert.equal(await a.actions.retryTerminal(id), true)
  assert.deepEqual(log.savedAtCreate, [diskBoard().terminalId]); assert.equal(live.size, 1)
})

test('failure writing the confirmation still leaves the original allocation recoverable on disk', async t => {
  const { page, live, log, fault, diskBoard } = fixture(t)
  fault.loseReply = false
  fault.failWrite = layout => layout.desks.some(desk => desk.boards.some(board => board.terminalId))
  const a = page(), id = a.actions.openTerminal('s')
  assert.equal(await a.actions.retryTerminal(id), true)
  const [pty] = live.keys()
  assert.equal(a.board(id).terminalId, pty); assert.equal(diskBoard().terminalAttemptId, pty)
  await a.dispose(); fault.failWrite = () => false
  const b = page()
  assert.equal(await b.actions.closeBoard(id), true)
  assert.deepEqual(log.creates, [pty]); assert.deepEqual(log.closes, [pty]); assert.equal(live.size, 0)
})

test('a confirmed binding that no longer exists after reload cannot create a replacement', async t => {
  const { page, live, log, fault, diskBoard } = fixture(t)
  fault.loseReply = false
  const a = page(), id = a.actions.openTerminal('s')
  assert.equal(await a.actions.retryTerminal(id), true)
  const pty = diskBoard().terminalId
  await a.dispose(); live.clear()
  const b = page(); await turn()
  assert.equal(b.runtime.view(b.board(id)).getSnapshot().issue, 'missing')
  assert.equal(b.actions.retryTerminal(id), false)
  assert.deepEqual(log.creates, [pty]); assert.equal(live.size, 0)
})
