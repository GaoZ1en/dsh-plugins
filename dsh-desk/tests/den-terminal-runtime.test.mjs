import assert from 'node:assert/strict'
import { setImmediate as turn } from 'node:timers/promises'
import test from 'node:test'
import { createDenTerminalRuntime } from '../src/den-terminal-runtime.mjs'

const saved = Object.freeze({ id: 'board-a', sessionId: 's-a', terminalId: 'tty-a' })
const fresh = Object.freeze({ id: 'board-b', sessionId: 's-b' })
const holdFrame = { type: 'retained' }
const environment = { maxCols: 170, maxRows: 90, maxInputBytes: 120, maxBufferedBytes: 800, scrollback: 1000 }
const good = value => ({ ok: true, value })
const bad = code => ({ ok: false, error: Object.assign(new Error(code), { code }) })
const info = (id, overrides) => ({ id, cols: 80, rows: 24, state: 'running', shell: { path: '/bin/zsh' }, ...overrides })
const snapshot = (id, overrides) => ({ type: 'snapshot', info: info(id), sequence: 10, writable: true, screen: 'screen', ...overrides })

function channel(signal) {
  const queue = []
  let wake
  let closed = false
  const push = frame => { queue.push(frame); wake?.() }
  const close = () => { closed = true; wake?.() }
  signal.addEventListener('abort', close, { once: true })
  if (signal.aborted) close()
  return { push, close, async *[Symbol.asyncIterator]() {
    try {
      while (!closed) {
        if (!queue.length) await new Promise(resolve => { wake = resolve })
        else yield queue.shift()
      }
    } finally { signal.removeEventListener('abort', close) }
  } }
}

function fakeRemote({ autoHold = true, environments = environment, watch = false } = {}) {
  const calls = []
  const holds = []
  const attachments = []
  const rosters = []
  const opened = []
  const accepted = []
  const terminal = {
    async environment(session, signal) { calls.push(['environment', session, signal]); return good(environments) },
    async shells(session, signal) { calls.push(['shells', session, signal]); return good([{ path: '/bin/zsh' }]) },
    async create(session, request, signal) { calls.push(['create', session, request, signal]); return good(info(request.id)) },
    retain(session, id, signal) {
      calls.push(['retain', session, id, signal]); const feed = channel(signal)
      holds.push({ id, feed, signal })
      if (autoHold) feed.push(holdFrame)
      return feed
    },
    attach(session, id, signal) {
      calls.push(['attach', session, id, signal]); const feed = channel(signal)
      const sent = []
      attachments.push({ id, feed, signal, sent })
      return { ...feed, send(command) { sent.push(command) } }
    },
    async close(session, id) { calls.push(['close', session, id]); return good(undefined) },
  }
  if (watch) terminal.watch = (session, signal) => {
    calls.push(['watch', session, signal]); const feed = channel(signal)
    rosters.push({ session, feed, signal })
    return feed
  }
  function $stream(options) {
    const lifetime = new AbortController()
    let generationAbort
    let restart = false
    opened.push({ options, restart() { restart = true; generationAbort.abort(new Error('carrier failed')) } })
    return {
      dispose() { lifetime.abort() },
      async *[Symbol.asyncIterator]() {
        let generation = 0
        while (!lifetime.signal.aborted) {
          generationAbort = new AbortController()
          const signal = AbortSignal.any([lifetime.signal, generationAbort.signal])
          generation++
          try {
            for await (const value of options.open(signal)) {
              if (signal.aborted) break
              yield { generation, signal, value, accept() { accepted.push([options.name, generation, value.type]) } }
            }
            if (lifetime.signal.aborted) break
            if (!restart) throw options.ended()
            restart = false
            options.carrierFailed?.()
          } finally { generationAbort.abort() }
        }
      },
    }
  }
  const remote = { terminal, $stream }
  return { remote, calls, holds, attachments, rosters, opened, accepted }
}

function useRuntime(t, fake = fakeRemote(), onExited) {
  const runtime = createDenTerminalRuntime({ remote: fake.remote, randomId: () => 'new-id', onExited })
  t.after(() => runtime.dispose())
  return { ...fake, runtime }
}

test('restored identities get independent holds even when never mounted; a blank board never starts', async t => {
  const { runtime, calls, holds } = useRuntime(t)
  const second = { ...saved, id: 'board-c', sessionId: 's-c', terminalId: 'tty-c' }
  runtime.reconcileBoards([saved, fresh, second]); await turn()
  assert.deepEqual(calls.map(call => call.slice(0, 3)), [['retain', 's-a', 'tty-a'], ['retain', 's-c', 'tty-c']])
  runtime.reconcileBoards([second, saved, fresh]); await turn()
  assert.equal(holds.length, 2)
  runtime.reconcileBoards([second]); await turn()
  assert.equal(holds[0].signal.aborted, true)
  assert.equal(holds[1].signal.aborted, false)
  await runtime.dispose()
  assert.equal(holds[1].signal.aborted, true)
  assert.equal(calls.some(([method]) => method === 'close'), false)
})

test('one roster per bound Session detects only the exact exited offscreen terminal', async t => {
  const events = []
  const { runtime, rosters, calls, opened, accepted } = useRuntime(t, fakeRemote({ watch: true }), (...args) => {
    assert.equal(runtime.hasExited({ id: args[0], sessionId: args[1], terminalId: args[2] }), true)
    events.push(args)
  })
  const sibling = { ...saved, id: 'board-c', terminalId: 'tty-c' }
  const other = { ...saved, id: 'board-d', sessionId: 's-d' }
  runtime.syncBoards([saved, fresh, sibling, other]); await turn()
  assert.deepEqual(rosters.map(roster => roster.session), ['s-a', 's-d'])
  rosters[0].feed.push([info('unrelated', { state: 'exited' }), info(saved.terminalId, { state: 'failed' })])
  rosters[1].feed.push([])
  await turn()
  assert.deepEqual(events, [])
  assert.ok(accepted.some(([name]) => name === 'Den terminal roster'))
  opened.find(row => row.options.name === 'Den terminal roster').restart(); await turn()
  assert.equal(rosters[0].signal.aborted, true)
  assert.equal(rosters[2].session, 's-a')
  rosters[0].feed.push([info(sibling.terminalId, { state: 'exited' })])
  rosters[2].feed.push([]); await turn()
  assert.deepEqual(events, [])
  const exited = [info(saved.terminalId, { state: 'exited' })]
  rosters[2].feed.push(exited); rosters[2].feed.push(exited); await turn()
  assert.deepEqual(events, [[saved.id, saved.sessionId, saved.terminalId]])
  assert.equal(runtime.hasExited(sibling), false)
  assert.equal(runtime.hasExited(other), false)
  assert.equal(runtime.hasExited({ ...saved, sessionId: other.sessionId }), false)
  runtime.syncBoards([sibling, other]); await turn()
  assert.equal(runtime.hasExited(saved), false)
  assert.equal(rosters[2].signal.aborted, false)
  runtime.syncBoards([other]); await turn()
  assert.equal(rosters[2].signal.aborted, true)
  await runtime.dispose()
  assert.equal(rosters[1].signal.aborted, true)
  assert.equal(calls.some(([method]) => method === 'attach' || method === 'close'), false)
})

test('a roster exit that races create waits until the exact ID is persisted', async t => {
  const events = []
  const { runtime, remote, rosters } = useRuntime(t, fakeRemote({ watch: true }), (...args) => events.push(args))
  const creating = { ...fresh, sessionId: saved.sessionId }
  runtime.syncBoards([saved, creating]); await turn()
  let complete
  remote.terminal.create = async () => await new Promise(resolve => { complete = resolve })
  const creation = runtime.create(creating)
  await turn()
  rosters[0].feed.push([info('new-id', { state: 'exited' })]); await turn()
  assert.deepEqual(events, [])
  complete(good(info('new-id')))
  const bound = { ...creating, ...await creation }
  assert.equal(runtime.hasExited(bound), false)
  runtime.syncBoards([saved, bound]); await turn()
  assert.equal(runtime.hasExited(bound), true)
  assert.deepEqual(events, [[creating.id, creating.sessionId, 'new-id']])
})

test('the exact attached exit frame is a fallback without roster support', async t => {
  const events = []
  const { runtime, attachments, calls } = useRuntime(t, fakeRemote(), (...args) => events.push(args))
  runtime.syncBoards([saved])
  const off = runtime.view(saved).mount(() => {})
  await turn()
  attachments[0].feed.push(snapshot(saved.terminalId)); await turn()
  attachments[0].feed.push({ type: 'state', info: info(saved.terminalId, { state: 'exited' }), writable: false }); await turn()
  assert.deepEqual(events, [[saved.id, saved.sessionId, saved.terminalId]])
  assert.equal(runtime.hasExited(saved), true)
  assert.equal(calls.some(([method]) => method === 'close'), false)
  off()
})

test('visible output waits for retain ACK and screen parse; detach releases attachment only', async t => {
  const { runtime, holds, attachments, accepted } = useRuntime(t, fakeRemote({ autoHold: false }))
  const view = runtime.view(saved)
  const frames = []
  let finish
  const unmount = view.mount(frame => { frames.push(frame.type); return new Promise(resolve => { finish = resolve }) })
  await turn(); assert.equal(attachments.length, 0)
  holds[0].feed.push(holdFrame); await turn()
  assert.equal(attachments.length, 1)
  assert.deepEqual(accepted, [['Den terminal hold', 1, 'retained']])
  attachments[0].feed.push(snapshot('tty-a'))
  attachments[0].feed.push({ type: 'output', sequence: 11, data: 'later' })
  await turn()
  assert.deepEqual(frames, ['snapshot'])
  assert.equal(view.write('too soon', true), false)
  finish(); await turn()
  assert.deepEqual(frames, ['snapshot', 'output'])
  assert.equal(view.getSnapshot().writable, true)
  finish(); unmount(); await turn()
  assert.equal(attachments[0].signal.aborted, true)
  assert.equal(holds[0].signal.aborted, false)
  assert.equal(view.write('after unmount', true), false)
})

test('explicit Start verifies selected shell, retries exact allocation id, and persists no automatic operation', async t => {
  const { runtime, remote, calls } = useRuntime(t)
  runtime.reconcileBoards([fresh]); await turn()
  assert.deepEqual(calls, [])
  const originalCreate = remote.terminal.create
  let attempt = 0
  remote.terminal.create = async (...args) => {
    const value = await originalCreate(...args)
    return attempt++ === 0 ? bad('external/failure') : value
  }
  const chosen = { ...fresh, shellPath: '/bin/zsh' }
  await assert.rejects(runtime.create(chosen), /external\/failure/)
  const updates = await Promise.all([runtime.create(chosen), runtime.create(chosen)])
  assert.deepEqual(updates, Array(2).fill({ terminalId: 'new-id', shellPath: '/bin/zsh' }))
  assert.deepEqual(calls.filter(([method]) => method === 'create').map(call => call[2]), Array(2).fill({
    id: 'new-id', cols: 80, rows: 24, shellPath: '/bin/zsh',
  }))
  assert.deepEqual(calls.filter(([method]) => method === 'retain').map(call => call.slice(0, 3)), [['retain', 's-b', 'new-id']])
  await assert.rejects(runtime.create({ ...fresh, terminalId: 'new-id' }))
})

test('saved missing target and unapproved shell do not allocate a replacement', async t => {
  const { runtime, remote, calls } = useRuntime(t)
  remote.terminal.retain = async function* () { throw bad('terminal/unavailable').error }
  runtime.reconcileBoards([saved, fresh])
  await turn()
  assert.equal(runtime.view(saved).getSnapshot().issue, 'missing')
  await assert.rejects(runtime.create(saved))
  await assert.rejects(runtime.create({ ...fresh, shellPath: '/not/discovered' }))
  assert.equal(calls.some(([method]) => method === 'create'), false)
})

test('input uses attachment-local sequence and ACK capacity; resize clamps and deduplicates', async t => {
  const { runtime, attachments } = useRuntime(t)
  const view = runtime.view(saved)
  view.mount(async () => {})
  await turn()
  const output = attachments[0]
  output.feed.push(snapshot('tty-a', { inputWindow: { maxBytes: 85, frameOverheadBytes: 10 } })); await turn()
  assert.equal(view.write('α', true), true)
  assert.equal(view.resize(300, 200), true)
  assert.equal(view.resize(300, 200), false)
  assert.deepEqual(output.sent, [{ type: 'write', data: 'α', typed: true, sequence: 1 }])
  output.feed.push({ type: 'ack', sequence: 1 }); await turn()
  assert.deepEqual(output.sent[1], { type: 'resize', cols: 170, rows: 90, sequence: 2 })
  output.feed.push({ type: 'ack', sequence: 2, refusal: 'read-only' }); await turn()
  assert.equal(view.write('dropped', true), false)
  assert.equal(view.getSnapshot().writable, false)
})

test('published Host dimensions reach the renderer before later output', async t => {
  const { runtime, attachments } = useRuntime(t)
  const view = runtime.view(saved), frames = []
  let confirmResize
  view.mount(async frame => {
    frames.push(frame.type)
    if (frame.type === 'state') await new Promise(resolve => { confirmResize = resolve })
  }); await turn()
  const a = attachments[0]
  a.feed.push(snapshot('tty-a')); await turn()
  assert.equal(view.resize(100, 25), true)
  a.feed.push({ type: 'state', info: info('tty-a', { cols: 100, rows: 25 }), writable: true })
  a.feed.push({ type: 'output', sequence: 11, data: 'after resize' })
  await turn()
  assert.deepEqual(frames, ['snapshot', 'state'])
  confirmResize(); await turn()
  assert.deepEqual(frames, ['snapshot', 'state', 'output'])
  assert.equal(view.getSnapshot().info.cols, 100)
})

test('a paste larger than both Host limits drains in exact scalar-safe order with framing, ACK and resize', async t => {
  const { runtime, attachments } = useRuntime(t, fakeRemote({ environments: { ...environment, maxInputBytes: 26, maxBufferedBytes: 100 } }))
  const view = runtime.view(saved)
  view.mount(async () => {}); await turn()
  const attachment = attachments[0]
  const inputWindow = { maxBytes: 120, frameOverheadBytes: 19 }
  attachment.feed.push(snapshot('tty-a', { inputWindow })); await turn()
  const paste = '\u001b[200~' + 'x"\\\t\u0000\r\n\b\f\u001b漢🥝𝛼'.repeat(29) + '\u001b[201~'
  assert.equal(view.write(paste, true), true)
  assert.equal(view.resize(120, 30), true)
  assert.equal(view.write('later', true), true)
  let ack = 0
  while (attachment.sent.length > ack) {
    const outstanding = attachment.sent.slice(ack)
    const sum = f => outstanding.reduce((n, command) => n + f(command), 0)
    assert.ok(sum(command => command.data ? Buffer.byteLength(command.data) : 0) <= 26)
    assert.ok(sum(command => Buffer.byteLength(JSON.stringify(command))) <= 100)
    assert.ok(sum(command => Buffer.byteLength(JSON.stringify(command)) + inputWindow.frameOverheadBytes) <= inputWindow.maxBytes)
    attachment.feed.push({ type: 'ack', sequence: ++ack }); await turn()
    assert.ok(ack < 200)
  }
  assert.ok(ack > 10, 'sequence width crosses a digit boundary')
  assert.equal(attachment.signal.aborted, false)
  assert.equal(view.getSnapshot().writable, true)
  assert.equal(view.getSnapshot().issue, undefined)
  assert.deepEqual(attachment.sent.map(command => command.sequence), Array.from({ length: ack }, (_, i) => i + 1))
  assert.deepEqual(attachment.sent.slice(-2), [{ type: 'resize', cols: 120, rows: 30, sequence: ack - 1 }, { type: 'write', data: 'later', typed: true, sequence: ack }])
  const chunks = attachment.sent.slice(0, -2)
  assert.ok(chunks.every(command => command.type === 'write' && command.typed === true && command.data.isWellFormed()))
  assert.equal(chunks.map(command => command.data).join(''), paste)
})

test('an over-cap or unencodable enqueue does not disturb earlier input or disconnect; output gaps do', async t => {
  const { runtime, attachments, calls } = useRuntime(t, fakeRemote({ environments: { ...environment, maxInputBytes: 3 } }))
  const view = runtime.view(saved)
  view.mount(async () => {}); await turn()
  const attachment = attachments[0]
  attachment.feed.push(snapshot('tty-a')); await turn()
  assert.equal(view.write('abc', true), true)
  assert.equal(view.write('x🥝y', true), false)
  assert.equal(view.write('x'.repeat(16 * 1024 * 1024 + 1), true), false)
  assert.equal(view.getSnapshot().issue, 'inputFull')
  assert.equal(view.getSnapshot().writable, true)
  assert.equal(attachment.signal.aborted, false)
  assert.equal(view.write('def', true), true)
  assert.deepEqual(attachment.sent.map(command => command.data), ['abc'])
  attachment.feed.push({ type: 'ack', sequence: 1 }); await turn()
  assert.deepEqual(attachment.sent.map(command => [command.sequence, command.data]), [[1, 'abc'], [2, 'def']])
  assert.equal(view.getSnapshot().issue, undefined)
  attachment.feed.push({ type: 'output', sequence: 12, data: 'gap' }); await turn()
  assert.equal(view.getSnapshot().issue, 'failed')
  assert.equal(attachment.signal.aborted, true)
  assert.equal(calls.some(([method]) => method === 'close'), false)
})

test('losing control discards unsent chunks and never drains them on later ACKs', async t => {
  const { runtime, attachments } = useRuntime(t, fakeRemote({ environments: { ...environment, maxInputBytes: 8 } }))
  const view = runtime.view(saved)
  view.mount(async () => {}); await turn()
  const a = attachments[0]
  a.feed.push(snapshot('tty-a')); await turn()
  assert.equal(view.write('abcdefgh12345678abcdefghijklmnop', true), true)
  assert.deepEqual(a.sent.map(command => command.data), ['abcdefgh'])
  a.feed.push({ type: 'state', info: info('tty-a'), writable: false })
  a.feed.push({ type: 'ack', sequence: 1 })
  await turn()
  assert.deepEqual(a.sent.map(command => command.data), ['abcdefgh'])
  assert.equal(view.getSnapshot().writable, false)
  assert.equal(a.signal.aborted, false)
})

test('carrier recovery gets a fresh snapshot and never replays queued input', async t => {
  const { runtime, attachments, opened } = useRuntime(t)
  const view = runtime.view(saved)
  view.mount(async () => {}); await turn()
  attachments[0].feed.push(snapshot('tty-a')); await turn()
  assert.equal(view.write('old', true), true)
  opened.find(entry => entry.options.name === 'Den terminal output').restart(); await turn()
  assert.equal(view.getSnapshot().writable, false)
  assert.equal(attachments.length, 2)
  attachments[1].feed.push(snapshot('tty-a', { sequence: 90 })); await turn()
  assert.deepEqual(attachments[1].sent, [])
  assert.equal(view.write('new', true), true)
  assert.deepEqual(attachments[1].sent, [{ sequence: 1, type: 'write', data: 'new', typed: true }])
})

test('an explicit close uses the exact identity and failures stay retryable', async t => {
  const { runtime, remote, calls, holds } = useRuntime(t)
  const originalClose = remote.terminal.close
  let attempt = 0
  remote.terminal.close = async (...args) => {
    const result = await originalClose(...args)
    return attempt++ === 0 ? bad('external/cleanup-failed') : result
  }
  runtime.reconcileBoards([saved]); await turn()
  await assert.rejects(runtime.close(saved), /cleanup-failed/)
  assert.equal(holds[0].signal.aborted, false)
  assert.equal(runtime.view(saved).getSnapshot().phase, 'failed')
  await Promise.all([runtime.close(saved), runtime.close(saved)]); await turn()
  assert.equal(holds[0].signal.aborted, true)
  await runtime.close(saved)
  assert.deepEqual(calls.filter(([method]) => method === 'close'), Array(2).fill(['close', 's-a', 'tty-a']))
})

test('close racing with a creation seals the reserved ID and never publishes a replacement', async t => {
  const { runtime, remote, calls } = useRuntime(t)
  let finish
  remote.terminal.create = async (session, request) => {
    calls.push(['create', session, request.id]); await new Promise(resolve => { finish = resolve }); return good(info(request.id))
  }
  const creation = runtime.create(fresh)
  const rejection = assert.rejects(creation)
  await turn()
  assert.equal(typeof finish, 'function')
  const closing = runtime.close(fresh)
  // The Host already owns the idempotent tombstone; a lost browser reply
  // cannot prevent the exact close from being sent and completed.
  await closing
  assert.equal(runtime.view(fresh).getSnapshot().phase, 'closed')
  finish()
  await rejection
  assert.deepEqual(calls.filter(([method]) => method === 'create' || method === 'close'), [
    ['create', 's-b', 'new-id'], ['close', 's-b', 'new-id'],
  ])
  assert.equal(runtime.view(fresh).getSnapshot().phase, 'closed')
})
