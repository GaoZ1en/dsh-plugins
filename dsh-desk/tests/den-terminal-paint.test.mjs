import assert from 'node:assert/strict'
import { getEventListeners } from 'node:events'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { Script } from 'node:vm'
import { setImmediate as turn } from 'node:timers/promises'
import { createDenTerminalBody, denActivateTerminalLink, denTerminalPaint as paint } from '../src/den-terminal-body.mjs'
import { createDenTerminalRuntime } from '../src/den-terminal-runtime.mjs'
import { fakeRemote, info, snapshot as hostSnapshot } from './support/terminal-remote.mjs'

test('OSC links only activate from an intentional trusted primary click and have no unsafe fallback', () => {
  const urls = []
  const open = url => { urls.push(url); return true }
  const click = { isTrusted: true, button: 0 }
  for (const event of [null, {}, { ...click, isTrusted: false }, { ...click, button: 1 }, { ...click, defaultPrevented: true }]) {
    assert.equal(denActivateTerminalLink(event, 'https://example.test', open), false)
  }
  for (const url of ['http:example.test', 'https:///example.test', 'http://@example.test/', 'https://user%20name@example.test',
    'file:///private', 'data:text/plain,body', 'javascript:alert(1)', 'https://example.test/\\evil']) {
    assert.equal(denActivateTerminalLink(click, url, open), false, url)
  }
  assert.equal(denActivateTerminalLink(click, 'HTTPS://example.test/a#b', open), true)
  assert.deepEqual(urls, ['https://example.test/a#b'])
})

// Same local UMD as the bundle. Its parser, write queue and buffers all work without open()/DOM.
const code = await readFile(new URL('../src/vendor/terminal/xterm.js', import.meta.url), 'utf8')
const { Terminal } = new Script(`(function () { const module = { exports: {} }; const exports = module.exports;\n${code}\nreturn module.exports; })()`, { filename: 'xterm.js' }).runInThisContext()
const snapshot = (screen, cols = 40) => ({ type: 'snapshot', screen, info: { cols, rows: 3 } })
const output = data => ({ type: 'output', data })
const listeners = signal => getEventListeners(signal, 'abort').length
function emulator(t) {
  const term = new Terminal({ cols: 40, rows: 3 })
  t.after(() => term.dispose())
  return term
}
function rows(term) {
  const { active } = term.buffer
  const lines = Array.from({ length: active.length }, (_, i) => active.getLine(i).translateToString(true))
  while (lines.at(-1) === '') lines.pop()
  return lines
}

test('Body fit waits through queued resize and its ACK; Host state resizes once before later output', async t => {
  const { remote, attachments } = fakeRemote(), board = { id: 'board', sessionId: 'session', terminalId: 'tty' }
  const runtime = createDenTerminalRuntime({ remote }), model = runtime.view(board)
  const painted = [], layout = [], refs = [], effects = []
  let term, measure, refIndex, effectIndex
  const win = { getComputedStyle: () => ({ color: 'white', backgroundColor: 'black' }),
    requestAnimationFrame: cb => { measure = cb; return 1 }, cancelAnimationFrame() {} }
  const node = { ownerDocument: { defaultView: win }, clientWidth: 800, clientHeight: 600, addEventListener() {}, removeEventListener() {} }
  const React = {
    createElement(_type, props) { if (props?.ref) props.ref.current = node },
    useRef: value => refs[refIndex++] ??= { current: value }, useState: value => [value, () => {}],
    useMemo: f => f(), useSyncExternalStore: (_subscribe, read) => read(),
    useLayoutEffect(f, deps) {
      const i = effectIndex++, old = effects[i]
      if (!old || deps.some((v, j) => !Object.is(v, old.deps[j]))) layout.push(() => {
        old?.off?.(); effects[i] = { deps, off: f() }
      })
    },
  }
  class Screen {
    constructor(options) { term = this; this.options = options; this.cols = 80; this.rows = 24 }
    loadAddon() {} open() {} onData() { return { dispose() {} } } reset() {} dispose() {}
    resize(cols, rows) { this.cols = cols; this.rows = rows; painted.push(['resize', cols, rows]) }
    write(data, done) { painted.push(['write', this.cols, this.rows, data]); done() }
  }
  const Body = createDenTerminalBody(React, runtime, { Terminal: Screen, FitAddon: class { proposeDimensions() { return { cols: 100, rows: 30 } } } })
  let theme = { fontFamilies: { terminal: 'Monaco' }, fontSizes: { terminal: 16 } }
  const render = () => { refIndex = effectIndex = 0; Body({ board, useTheme: select => select(theme) }); for (const apply of layout.splice(0)) apply() }
  t.after(async () => { for (const effect of effects.toReversed()) effect.off?.(); await runtime.dispose() })
  render(); await turn()
  assert.equal(term.options.fontSize, 15)
  assert.match(term.options.fontFamily, /^Monaco, ui-monospace,/u)
  theme = { fontFamilies: { terminal: '' }, fontSizes: { terminal: 18 } }
  render(); measure()
  assert.equal(term.options.fontSize, 17)
  assert.match(term.options.fontFamily, /^ui-monospace,/u)
  assert.equal(attachments.length, 1)
  const { feed, sent } = attachments[0]
  feed.push(hostSnapshot('tty', { inputWindow: { maxBytes: 85, frameOverheadBytes: 10 } })); await turn()
  render()
  painted.length = 0 // skip initial snapshot paint
  assert.equal(model.write('paste', true), true)
  measure()
  assert.deepEqual(sent.map(c => c.type), ['write'])
  assert.deepEqual([term.cols, term.rows], [80, 24])
  feed.push({ type: 'ack', sequence: 1 }); await turn()
  assert.deepEqual(sent[1], { type: 'resize', cols: 100, rows: 30, sequence: 2 })
  feed.push({ type: 'ack', sequence: 2 }); await turn()
  assert.deepEqual([term.cols, term.rows], [80, 24])
  feed.push({ type: 'state', info: info('tty', { cols: 100, rows: 30 }), writable: true })
  feed.push({ type: 'output', sequence: 11, data: 'next' }); await turn()
  render(); measure()
  assert.deepEqual(painted, [['resize', 100, 30], ['write', 100, 30, 'next']])
})

test('immediate detach and reattach restores each host row exactly once, including scrollback', async t => {
  const term = emulator(t)
  let attachment = new AbortController()
  const expected = ['start']
  await paint(term, snapshot('start\r\n'), attachment.signal)
  for (let i = 1; i <= 8; i++) {
    const line = `row ${i}`
    const old = paint(term, output(line + '\r\n'), attachment.signal)
    assert.deepEqual(rows(term), expected, 'the old physical write is pending at detach')
    const previous = attachment.signal
    attachment.abort()
    attachment = new AbortController()
    expected.push(line) // already included in the next host snapshot
    const fresh = paint(term, snapshot(expected.join('\r\n') + '\r\n', 40 + i), attachment.signal)
    await Promise.all([old, fresh])
    assert.deepEqual(rows(term), expected)
    assert.equal(term.cols, 40 + i)
    assert.equal(listeners(previous), 0)
    assert.equal(listeners(attachment.signal), 0)
  }
  await paint(term, output('live'), attachment.signal)
  assert.deepEqual(rows(term), [...expected, 'live'])
})

test('rapidly superseded snapshots neither reset the winner nor poison its VT parser', async t => {
  const term = emulator(t)
  const replies = []
  const input = term.onData(data => replies.push(data))
  t.after(() => input.dispose())
  for (const fragment of ['\x1b[', '\x1b]0;partial', '\x1bPqpartial', '\uD83D']) {
    const old = new AbortController()
    const pending = paint(term, output('stale' + fragment), old.signal)
    old.abort()
    const intermediate = new AbortController()
    const skipped = paint(term, snapshot('skipped', 22), intermediate.signal)
    intermediate.abort()
    const current = new AbortController()
    await Promise.all([pending, skipped, paint(term, snapshot('HELLO'), current.signal)])
    assert.deepEqual(rows(term), ['HELLO'])
    assert.equal(term.cols, 40)
    for (const { signal } of [old, intermediate, current]) assert.equal(listeners(signal), 0)
  }
  assert.deepEqual(replies, [], 'local reset must not send terminal input')
})

test('a queued, aborted snapshot with a lost callback cannot block a new snapshot on the same emulator', async t => {
  const term = emulator(t)
  const old = new AbortController()
  const fresh = new AbortController()
  const write = term.write.bind(term)
  let submitted, late
  const queued = new Promise(resolve => { submitted = resolve })
  term.write = (data, callback) => {
    if (data !== 'obsolete screen') return write(data, callback)
    late = callback
    write(data) // parser still owns the bytes, but do not deliver their callback
    submitted()
  }
  const abandoned = paint(term, snapshot('obsolete screen'), old.signal)
  await queued
  old.abort()
  const latest = paint(term, snapshot('only screen'), fresh.signal)
  await Promise.all([abandoned, latest])
  late()
  assert.deepEqual(rows(term), ['only screen'])
  assert.equal(listeners(old.signal), 0)
  assert.equal(listeners(fresh.signal), 0)
})

test('disposing an emulator that never calls back releases its render; other screens are independent', async t => {
  const old = new AbortController()
  let lateCallback
  const disposed = { write(_data, callback) { lateCallback = callback } }
  const pending = paint(disposed, output('abandoned'), old.signal)
  assert.equal(listeners(old.signal), 1)
  old.abort()
  await pending // must not depend on any xterm callback
  assert.equal(listeners(old.signal), 0)
  const fresh = emulator(t)
  await paint(fresh, snapshot('new screen'), new AbortController().signal)
  lateCallback() // harmless even if the retired xterm does call back after all
  await paint(fresh, output('ignored'), old.signal)
  assert.deepEqual(rows(fresh), ['new screen'])
})

test('snapshot failures reject the live render, remove its abort listener and allow retry', async t => {
  const term = emulator(t)
  const attachment = new AbortController()
  const resize = term.resize
  term.resize = () => { throw Error('synthetic resize failure') }
  await assert.rejects(paint(term, snapshot('unpaintable'), attachment.signal), /synthetic resize failure/)
  assert.equal(listeners(attachment.signal), 0)
  term.resize = resize
  await paint(term, snapshot('recovered'), new AbortController().signal)
  assert.deepEqual(rows(term), ['recovered'])
})
