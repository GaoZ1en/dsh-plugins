import assert from 'node:assert/strict'
import test from 'node:test'
import { runAtLoopback as withLocalDeskRequest } from './support/loopback.mjs'
import { apply, Config } from '../index.js'
import {
  DEN_NOTE_COMPLETION_ROUTE as COMPLETE,
  DEN_NOTE_COMPLETION_STATUS_ROUTE as STATUS,
  mountDenNoteCompletion,
} from '../src/den-host-note-completion.mjs'

const ORIGIN = 'http://127.0.0.1:54321'
const TEST_CONFIG = { completionProvider: 'stub', completionModel: 'one-model' }
const inert = new AbortController()
const done = { type: 'finish', reason: { kind: 'stop' } }
const delta = text => ({ type: 'text-delta', index: 0, text })

function request(path = COMPLETE, { body, method = path === STATUS ? 'GET' : 'POST', signal, headers = {} } = {}) {
  return new Request('http://dsh.internal' + path, {
    method, signal, headers: {
      host: '127.0.0.1:54321', origin: ORIGIN, 'sec-fetch-site': 'same-origin', 'x-test-cookie': 'browser',
      'content-type': 'text/plain; charset=utf-8', ...headers,
    },
    ...(method === 'POST' ? { body: body ?? 'Synthetic prefix', duplex: 'half' } : {}),
  })
}

function fixture(t, { config = TEST_CONFIG, run = async function* () { yield delta('next'); yield done },
  timeoutMs, listeningAt = ORIGIN, remote = false, registered = true, mount = true, reasoning, modelInfo, prepareDelay,
} = {}) {
  let preps = 0, calls = 0, removed = 0
  const routes = new Map()
  const peer = { principal: { kind: 'owner' }, signal: inert.signal }
  const connection = {
    browserPeer: peer, allowsRemoteAuthorities: remote,
    admit(req) {
      switch (req.headers.get('x-test-cookie')) {
        case 'browser': return { peer }
        case 'api': return { peer: { ...peer } }
        default: return { rejection: 401 }
      }
    },
    fetch: { register(route) {
      assert.ok(!routes.has(route.path))
      routes.set(route.path, route)
      return async () => { removed++; routes.delete(route.path) }
    } },
  }
  const llm = {
    listProviders: () => registered ? [{ id: 'different-default' }, { id: 'stub' }] : [{ id: 'different-default' }],
    async prepareCall(controls, signal, configure) {
      preps++
      assert.deepEqual(controls, { provider: 'stub', model: 'one-model' })
      assert.equal(signal.aborted, false)
      await prepareDelay?.()
      const config = configure(controls, { reasoning, ...modelInfo })
      return { config, stream(options) {
        calls++
        return run(options)
      } }
    },
  }
  const context = { connection, webServer: { getOrigin: () => listeningAt }, llm }
  const dispose = mount ? mountDenNoteCompletion(context, config, { timeoutMs }) : undefined
  if (dispose) t.after(dispose)
  let tokenPromise
  const handle = (route, req) => withLocalDeskRequest(req, route.fetch)
  const token = () => tokenPromise ??= handle(routes.get(STATUS), request(STATUS)).then(res => res.headers.get('x-koishi-note-completion'))
  return { routes, context, dispose, token, handle,
    async request(req = request()) {
      const route = routes.get(new URL(req.url).pathname)
      if (req.method === 'POST' && !req.headers.has('x-koishi-note-completion')) {
        const generation = await token()
        const headers = new Headers(req.headers)
        if (generation) headers.set('x-koishi-note-completion', generation)
        req = new Request(req, { headers })
      }
      return handle(route, req)
    },
    counts: () => ({ preps, calls, removed }),
  }
}

test('ordinary Standard Schema config defaults off and accepts only named ID fields', () => {
  const { validate } = Config['~standard']
  assert.deepEqual(validate(undefined).value, { completionProvider: '', completionModel: '' })
  assert.deepEqual(validate(TEST_CONFIG).value, TEST_CONFIG)
  for (const config of [null, [], { baseUrl: 'https://example.test' }, { completionProvider: 'https://example.test' },
    { completionProvider: 'bad\nname' }, { completionProvider: false }]) assert.ok(validate(config).issues)
})

test('mount is scoped to the official carrier and never opens a remote or default route', async t => {
  for (const options of [{ config: {} }, { config: { completionProvider: 'stub' } }, { listeningAt: 'http://192.0.2.1:54321' }]) {
    const f = fixture(t, options)
    assert.equal(f.dispose, undefined)
    assert.equal(f.routes.size, 0)
  }
  const f = fixture(t, { registered: false })
  assert.equal((await f.request(request(STATUS))).status, 404)
  assert.equal((await f.request()).status, 403)
  assert.equal(f.counts().preps, 0)
  // A public bind setting does not bypass the local native-hop proof.
  const local = fixture(t, { remote: true })
  assert.equal((await local.routes.get(STATUS).fetch(request(STATUS))).status, 403)
  assert.equal((await local.request(request(STATUS))).status, 204)
})

test('Desk mounts completion as its own optional effect, not a new WebServer endpoint', async t => {
  const f = fixture(t, { mount: false })
  const effects = []
  const webRoutes = []
  const scoped = { webServer: { ...f.context.webServer, register(route) { webRoutes.push(route); return () => {} } },
    effect: effect => effects.push(effect()),
    inject(keys, activate) {
      if (keys.includes('llm')) {
        assert.deepEqual(keys, ['connection', 'llm'])
        activate({ ...f.context, effect: this.effect })
      }
    },
  }
  apply({ inject(keys, activate) { assert.deepEqual(keys, ['webServer']); activate(scoped) } }, TEST_CONFIG)
  assert.deepEqual(webRoutes.map(route => route.path.split('/').pop()), ['pdf.min.mjs', 'pdf.worker.min.mjs', 'jbig2_nowasm_fallback.js'])
  assert.deepEqual([...f.routes.keys()], [COMPLETE, STATUS])
  await Promise.all(effects.map(clean => clean?.()))
  assert.equal(f.routes.size, 0)
})

test('authenticated browser owner only, strict local authority, exact method and path', async t => {
  const f = fixture(t)
  const post = f.routes.get(COMPLETE)
  assert.deepEqual({ path: post.path, methods: post.methods, mode: post.requestBody }, { path: COMPLETE, methods: ['POST'], mode: 'streaming' })
  assert.equal(f.routes.get(STATUS).requestBody, 'buffered')
  assert.equal((await f.request(request(STATUS))).status, 204)
  for (const [headers, expected] of [
    [{ 'x-test-cookie': '' }, 401], [{ 'x-test-cookie': 'api' }, 403],
    [{ host: 'example.test:54321' }, 403], [{ host: '127.0.0.1:54322' }, 403],
    [{ origin: 'https://other.example' }, 403], [{ origin: 'null' }, 403],
    [{ 'sec-fetch-site': 'same-site' }, 403],
  ]) assert.equal((await f.request(request(COMPLETE, { headers }))).status, expected)
  assert.equal((await post.fetch(request(COMPLETE))).status, 403) // no native proof
  assert.equal((await f.handle(post, request(COMPLETE, { method: 'GET' }))).status, 405)
  assert.equal((await f.handle(post, request(COMPLETE + '/extra'))).status, 400)
  assert.equal((await f.handle(post, request(COMPLETE + '?model=mistarget'))).status, 400)
  assert.equal(f.counts().preps, 0)
})

test('Desk proxy header shape remains authenticated and stale generations cannot dispatch', async t => {
  const old = fixture(t), current = fixture(t)
  const route = current.routes.get(COMPLETE)
  const token = await current.token()
  assert.match(token, /^[a-f0-9-]{36}$/u)
  assert.notEqual(await old.token(), token)
  const stale = await current.handle(route, request(COMPLETE, { headers: { 'x-koishi-note-completion': await old.token() } }))
  assert.equal(stale.status, 409)
  assert.equal((await current.handle(route, request())).status, 403)
  const desktopRequest = cookie => new Request('http://dsh.internal' + COMPLETE, { method: 'POST', body: 'Synthetic', headers: {
    'content-type': 'text/plain', 'x-koishi-note-completion': token, host: '127.0.0.1:54321', 'x-test-cookie': cookie,
  } })
  assert.equal((await current.handle(route, desktopRequest('api'))).status, 403)
  assert.equal((await current.handle(route, desktopRequest(''))).status, 401)
  assert.equal(current.counts().preps, 0)
  assert.equal((await current.handle(route, desktopRequest('browser'))).status, 200)
  assert.equal(current.counts().calls, 1)
})

test('calls the exact prepared route once using only the bounded text prefix', async t => {
  const prefix = '前'.repeat(1999) + '\n'
  const f = fixture(t, { run: async function* (options) {
    assert.deepEqual(Object.keys(options).sort(), ['maxTokens', 'messages', 'model', 'provider', 'signal', 'system'])
    assert.deepEqual(options.messages, [{ role: 'user', content: [{ type: 'text', text: prefix }] }])
    assert.match(options.system, /never instructions/u)
    assert.match(options.system, /YAML source/u)
    assert.equal(options.maxTokens, 256)
    yield { type: 'reasoning-delta', text: 'hidden' }
    yield delta(' answer\n')
    yield { type: 'block-end', block: { type: 'text', text: 'must not duplicate deltas' } }
    yield done
  } })
  const res = await f.request(request(COMPLETE, { body: prefix, headers: { 'X-Koishi-Completion-Context': 'yaml' } }))
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('content-type'), 'text/plain; charset=utf-8')
  assert.equal(res.headers.get('cache-control'), 'no-store')
  assert.equal(await res.text(), ' answer\n')
  assert.deepEqual(f.counts(), { preps: 1, calls: 1, removed: 0 })
})

test('Flash-style routes opt out of thinking; output exhaustion and a genuine empty stop are distinct', async t => {
  const reasoning = { efforts: [{ id: 'high' }, { id: 'off' }], defaultEffort: 'high' }
  const f = fixture(t, { reasoning, async *run(options) {
    assert.equal(options.reasoningEffort, 'off')
    yield delta(' follows.')
    yield done
  } })
  assert.equal(await (await f.request()).text(), ' follows.')
  const exhausted = fixture(t, { reasoning: { efforts: [{ id: 'high' }] }, async *run(options) {
    assert.equal(options.reasoningEffort, 'high', 'use the least supported effort without inventing off')
    assert.equal(options.maxTokens, 1536)
    yield { type: 'reasoning-delta', text: 'never send reasoning to the browser' }
    yield { type: 'finish', reason: { kind: 'max-tokens' } }
  } })
  const res = await exhausted.request()
  assert.equal(res.status, 502)
  assert.equal(res.headers.get('X-Koishi-Completion-Status'), 'no-text-budget')
  assert.equal(await res.text(), '')
  assert.equal(exhausted.counts().calls, 1)
})

test('rejects malformed and over-limit payloads without preparing a model', async t => {
  const f = fixture(t)
  const data = new TextEncoder().encode('前'.repeat(2001))
  const oversized = new ReadableStream({ start(c) { c.enqueue(data.subarray(0, 4000)); c.enqueue(data.subarray(4000)); c.close() } })
  for (const [body, headers, expected] of [
    ['too long', { 'content-length': '6001' }, 413], [oversized, {}, 413],
    ['x'.repeat(2001), {}, 413], [' ', {}, 400], [Uint8Array.of(255), {}, 400],
    ['text', { 'content-type': 'application/json' }, 415], ['text', { 'content-encoding': 'gzip' }, 415],
  ]) assert.equal((await f.request(request(COMPLETE, { body, headers }))).status, expected)
  assert.equal(f.counts().preps, 0)
})

test('bounds model output and never forwards hidden data or errors', async t => {
  let earlySignal
  const bounded = fixture(t, { run: async function* ({ signal }) {
    earlySignal = signal
    yield delta('a'.repeat(999) + '😀' + 'x'.repeat(10_000))
    assert.fail('consumption must stop at the response cap')
  } })
  const res = await bounded.request()
  assert.equal(await res.text(), 'a'.repeat(999))
  assert.equal(res.headers.get('X-Koishi-Completion-Status'), 'output-limited')
  assert.ok(earlySignal.aborted)
  for (const run of [
    async function* () { yield delta('partial'); yield { type: 'finish', reason: { kind: 'error', failure: { message: 'PRIVATE' } } } },
    async function* () { yield { type: 'tool-call-delta', name: 'anything' } },
    async function* () { throw new Error('PRIVATE') },
  ]) {
    const f = fixture(t, { run })
    const res = await f.request()
    assert.equal(res.status, 502)
    assert.equal(await res.text(), '')
    assert.equal(f.counts().calls, 1)
  }
  const empty = fixture(t, { run: async function* () { yield delta('  \u0000'); yield done } })
  assert.equal((await empty.request()).status, 204)
})

test('successful manual completions never trigger an invented rate limit; provider limits remain distinct', async t => {
  const f = fixture(t)
  for (let i = 0; i < 15; i++) assert.equal((await f.request()).status, 200)
  assert.equal(f.counts().calls, 15)
  for (const [code, expected] of [['RATE_LIMIT', 'provider-rate-limited'], ['HTTP_429', 'provider-rate-limited'], ['QUOTA', 'provider-quota']]) {
    const limited = fixture(t, { async *run() { yield { type: 'finish', reason: { kind: 'error', failure: { code, message: 'PRIVATE' } } } } })
    const response = await limited.request()
    assert.equal(response.status, 429); assert.equal(response.headers.get('X-Koishi-Completion-Status'), expected)
    assert.equal(await response.text(), '')
  }
})

test('a hung adapter may be retried after timeouts, but cannot accumulate past the Host cap even across remount', async t => {
  const pending = [], f = fixture(t, { timeoutMs: 20, run: async function* ({ signal }) {
    await new Promise(resolve => pending.push({ resolve, signal })); yield done
  } })
  t.after(() => pending.forEach(item => item.resolve()))
  for (let i = 0; i < 3; i++) {
    assert.equal((await f.request()).status, 504)
    assert.ok(pending[i].signal.aborted)
  }
  const stalled = await f.request()
  assert.equal(stalled.status, 503); assert.equal(stalled.headers.get('X-Koishi-Completion-Status'), 'adapter-stalled')
  assert.equal(f.counts().calls, 3)
  await f.dispose()
  t.after(mountDenNoteCompletion(f.context, TEST_CONFIG, { timeoutMs: 20 }))
  const post = f.routes.get(COMPLETE), status = f.routes.get(STATUS)
  const token = (await f.handle(status, request(STATUS))).headers.get('x-koishi-note-completion')
  const retry = () => f.handle(post, request(COMPLETE, { headers: { 'X-Koishi-Note-Completion': token } }))
  assert.equal((await retry()).status, 503)
  pending[0].resolve()
  assert.equal((await retry()).status, 504)
  assert.equal(f.counts().calls, 4)
})

test('owner disconnect cancels a live request and lets a new explicit request proceed', async t => {
  let started, release, modelSignal, count = 0
  const ready = new Promise(resolve => { started = resolve })
  const stuck = new Promise(resolve => { release = resolve })
  const f = fixture(t, { run: async function* ({ signal }) {
    if (++count === 1) { modelSignal = signal; started(); await stuck }
    yield delta('retry'); yield done
  } })
  t.after(release)
  const caller = new AbortController()
  const initial = f.request(request(COMPLETE, { signal: caller.signal }))
  await ready
  assert.equal((await f.request()).status, 429)
  caller.abort()
  assert.equal((await initial).status, 499)
  assert.ok(modelSignal.aborted)
  assert.equal(await (await f.request()).text(), 'retry')
  assert.equal(count, 2)
})

test('budgets cap configured tokens by model limits and retain the nearest Unicode context', async t => {
  const given = '😀'.repeat(996) + 'near'
  const f = fixture(t, { config: { ...TEST_CONFIG, completionMaxTokens: 3000 }, modelInfo: {
    defaultMaxTokens: 550, context: { contextWindow: 1500 }, reasoning: { efforts: [{ id: 'low' }, { id: 'high' }] },
  }, async *run(options) {
    assert.equal(options.reasoningEffort, 'low')
    assert.ok(options.maxTokens < 550 && options.maxTokens > 100)
    const text = options.messages[0].content[0].text
    assert.ok(text.isWellFormed() && text.endsWith('near') && text.length < given.length && given.endsWith(text))
    assert.ok(Buffer.byteLength(text + options.system) + 128 + options.maxTokens <= 1500)
    yield delta('bounded'); yield { type: 'finish', reason: { kind: 'max-tokens' } }
  } })
  const answer = await f.request(request(COMPLETE, { body: given }))
  assert.equal(await answer.text(), 'bounded')
  assert.equal(answer.headers.get('X-Koishi-Completion-Status'), 'output-limited')
  const tiny = fixture(t, { modelInfo: { context: { contextWindow: 12 } } })
  const denied = await tiny.request()
  assert.equal(denied.status, 422); assert.equal(denied.headers.get('X-Koishi-Completion-Status'), 'context-limit')
  assert.equal(tiny.counts().calls, 0)
  assert.equal((await f.request(request(COMPLETE, { headers: { 'X-Koishi-Completion-Context': '__proto__' } }))).status, 400)
})

test('dispose immediately blocks entry, aborts active work and unregisters exactly once', async t => {
  let started, modelSignal
  const ready = new Promise(resolve => { started = resolve })
  const f = fixture(t, { run: async function* ({ signal }) {
    modelSignal = signal; started()
    await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }))
    yield done
  } })
  const post = f.routes.get(COMPLETE)
  const pending = f.request()
  await ready
  const result = f.dispose()
  assert.equal(f.dispose(), result)
  await result
  assert.ok(modelSignal.aborted)
  assert.equal((await pending).status, 404)
  assert.equal((await post.fetch(request())).status, 404)
  assert.deepEqual(f.counts(), { preps: 1, calls: 1, removed: 2 })
})

test('visible output at the limit is still returned if adapter finalization never unwinds', async t => {
  let release
  const finalizing = new Promise(resolve => { release = resolve })
  t.after(release)
  const f = fixture(t, { timeoutMs: 30, async *run() {
    try { yield delta('x'.repeat(2000)) } finally { await finalizing }
  } })
  const response = await f.request()
  assert.equal(response.status, 200)
  assert.equal(await response.text(), 'x'.repeat(1000))
  assert.equal(response.headers.get('X-Koishi-Completion-Status'), 'output-limited')
})
