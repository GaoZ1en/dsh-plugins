import test from 'node:test'
import assert from 'node:assert/strict'
import { createDenNoteCompletionClient } from '../src/den-note-completion-client.mjs'
import { runAtLoopback as withLocalDeskRequest } from './support/loopback.mjs'
import { mountDenNoteCompletion } from '../src/den-host-note-completion.mjs'

const fixture = (fetch, baseURI = 'http://127.0.0.1:59435/desk/') => ({
  document: { baseURI }, location: new URL('http://127.0.0.1:59435/desk/'), fetch,
})
const generation = '00000000-0000-4000-8000-000000000003'
const ready = () => new Response(null, { status: 204, headers: { 'X-Koishi-Note-Completion': generation } })

test('disabling completion aborts preflight and revokes old suggestions without sending a draft', async () => {
  const sent = []
  const client = createDenNoteCompletionClient(fixture(async (_, req) => {
    sent.push(req.method)
    return req.method === 'GET' ? ready() : new Response('text')
  }))
  const key = client.key()
  const pending = client.request('prefix')
  client.setEnabled(false)
  await assert.rejects(pending, { name: 'AbortError' })
  await assert.rejects(client.request('draft'), { code: 'notConfigured' })
  assert.equal(client.ready(), false)
  assert.deepEqual(sent, ['GET'])
  client.setEnabled(true)
  assert.notEqual(client.key(), key)
  assert.equal(await client.request('draft'), 'text')
  client.dispose(); client.setEnabled(true)
  assert.equal(client.ready(), false)
})

test('the only request payload is the explicit prefix; transport is authenticated, mount-relative and nonredirecting', async () => {
  const calls = [], env = fixture(async (url, options) => { calls.push([url, options]); return calls.length === 1 ? ready() : new Response(' therefore $x=1$.') })
  const client = createDenNoteCompletionClient(env)
  assert.ok(client.ready()); assert.deepEqual(calls, [])
  assert.equal(await client.request('Only this prefix', new AbortController().signal, 'yaml'), ' therefore $x=1$.')
  assert.deepEqual(calls.map(([url, req]) => [url, req.method, req.body]), [
    ['http://127.0.0.1:59435/desk/api/koishi-desk/note-completion/status', 'GET', undefined],
    ['http://127.0.0.1:59435/desk/api/koishi-desk/note-completion', 'POST', 'Only this prefix'],
  ])
  assert.equal(calls[1][1].headers['X-Koishi-Note-Completion'], generation)
  assert.equal(calls[1][1].headers['X-Koishi-Completion-Context'], 'yaml')
  for (const [, req] of calls) {
    assert.equal(req.mode,'same-origin'); assert.equal(req.credentials,'same-origin'); assert.equal(req.redirect,'error'); assert.equal(req.cache,'no-store')
  }
})

test('unconfigured, foreign base and invalid input cannot send any note bytes', async () => {
  const calls = [], fetch = async (url, req) => { calls.push([url, req]); return new Response(null, { status:404 }) }
  assert.equal(createDenNoteCompletionClient(fixture(fetch,'https://other.invalid/')).ready(),false)
  const client = createDenNoteCompletionClient(fixture(fetch))
  for (const prefix of ['', 'x'.repeat(2001), '\ud800']) await assert.rejects(client.request(prefix), { code:'invalidContext' })
  assert.deepEqual(calls, [])
  await assert.rejects(client.request('draft'), { code:'notConfigured' }); assert.equal(calls.length,1); assert.equal(calls[0][1].body, undefined)
})

test('abort at preflight and bundle disposal prevent payload or publication', async () => {
  let count = 0
  const ctrl = new AbortController()
  const preflight = createDenNoteCompletionClient(fixture(async () => { count++; ctrl.abort(); return ready() }))
  await assert.rejects(preflight.request('prefix', ctrl.signal), { name:'AbortError' })
  assert.equal(count,1)
  const client = createDenNoteCompletionClient(fixture(async (_,req) => {
    if (req.method === 'GET') return ready()
    client.dispose()
    assert.equal(req.signal.aborted,true)
    return new Response('late')
  }))
  await assert.rejects(client.request('prefix'), { name:'AbortError' }); assert.equal(client.ready(),false)
})

test('a readiness response must bind the POST to its model generation', async () => {
  let sends = 0
  const client = createDenNoteCompletionClient(fixture(async () => { sends++; return new Response(null, { status: 204 }) }))
  await assert.rejects(client.request('draft'), { code:'unavailable' })
  assert.equal(sends,1)
})

test('only bounded plain text and intentional empty results reach the editor', async () => {
  for (const [reply, code] of [[new Response('<b>invalid</b>', { headers:{'content-type':'text/html'} }), 'unavailable'], [new Response('a'.repeat(4097)), 'invalidReply']]) {
    const client = createDenNoteCompletionClient(fixture(async (_,req) => req.method === 'GET' ? ready() : reply))
    await assert.rejects(client.request('prefix'), { code })
  }
  assert.equal(await createDenNoteCompletionClient(fixture(async () => ready())).request('prefix'),'')
})

test('busy, timeout and no-text-at-budget are not reported as empty suggestions', async () => {
  for (const [status, headers, code] of [
    [429, {}, 'busy'], [429, { 'X-Koishi-Completion-Status': 'provider-rate-limited' }, 'providerRateLimited'],
    [429, { 'X-Koishi-Completion-Status': 'provider-quota' }, 'providerQuota'], [504, {}, 'timeout'], [502, { 'X-Koishi-Completion-Status': 'no-text-budget' }, 'noTextBudget'],
    [502, { 'X-Koishi-Completion-Status': 'unexpected-diagnostic' }, 'unavailable'],
    [503, { 'X-Koishi-Completion-Status': 'adapter-stalled' }, 'adapterStalled'],
    [422, { 'X-Koishi-Completion-Status': 'context-limit' }, 'contextLimit'],
  ]) {
    const client = createDenNoteCompletionClient(fixture(async (_, req) => req.method === 'GET' ? ready() : new Response(null, { status, headers })))
    await assert.rejects(client.request('Only this prefix'), { code })
  }
})

test('Desktop adapter and Host exchange a single request on the exact fixed model', async t => {
  const routes = new Map(), calls = []
  const peer = { principal: { kind:'owner' }, signal: new AbortController().signal }
  const origin = 'http://127.0.0.1:59435'
  const dispose = mountDenNoteCompletion({
    connection: { browserPeer:peer, allowsRemoteAuthorities:false, admit:()=>({peer}),
      fetch: { register(r) { routes.set(r.path,r); return ()=>routes.delete(r.path) } } },
    webServer: { getOrigin: ()=>origin },
    llm: { listProviders:()=>[{id:'test-provider'}], async prepareCall(controls, _signal, configure) {
      const config = configure(controls, { defaultMaxTokens: 90 })
      return { config, async *stream(options) { calls.push(options); yield {type:'text-delta', text:'结论。'}; yield {type:'finish',reason:{kind:'stop'}} } }
    } },
  }, {completionProvider:'test-provider',completionModel:'test-model'})
  assert.equal(typeof dispose, 'function'); t.after(dispose)
  const baseURI='dsh-app://app/', location=new URL(baseURI)
  const client = createDenNoteCompletionClient({location, document:{baseURI}, async fetch(url, req) {
    const app = new URL(url)
    assert.equal(app.host,'app'); assert.equal(app.protocol,'dsh-app:')
    const route = routes.get(app.pathname)
    return withLocalDeskRequest(new Request('http://dsh.internal'+app.pathname,{ ...req,
      headers:{ ...req.headers, host: new URL(origin).host } }), route.fetch)
  }})
  assert.equal(await client.request('合成笔记。'),'结论。')
  assert.equal(calls.length,1); assert.equal(calls[0].provider,'test-provider'); assert.equal(calls[0].model,'test-model')
  assert.deepEqual(calls[0].messages,[{role:'user',content:[{type:'text',text:'合成笔记。'}]}])
  assert.equal(calls[0].maxTokens,90); assert.equal(calls[0].sessionId,undefined); assert.equal(calls[0].tools,undefined)
})

test('a limited suggestion keeps its text and an indication of truncation', async () => {
  const client = createDenNoteCompletionClient(fixture(async (_, req) => req.method === 'GET' ? ready()
    : new Response(' text', { headers: { 'X-Koishi-Completion-Status': 'output-limited' } })))
  assert.deepEqual(await client.request('prefix'), { text: ' text', limited: true })
})

test('an unresponsive client preflight or body responds to cancellation', async () => {
  let calls = 0
  const caller = new AbortController()
  const client = createDenNoteCompletionClient(fixture(() => { calls++; return new Promise(() => {}) }))
  const request = client.request('prefix', caller.signal)
  caller.abort()
  await assert.rejects(request, { name: 'AbortError' })
  assert.equal(calls, 1)
  const body = new ReadableStream({ start() {} })
  const interrupted = new AbortController()
  const reading = createDenNoteCompletionClient(fixture(async (_, req) => req.method === 'GET' ? ready()
    : new Response(body, {headers: { 'Content-Type': 'text/plain' }})))
  const delayed = reading.request('prefix', interrupted.signal)
  await new Promise(resolve => setImmediate(resolve))
  interrupted.abort()
  await assert.rejects(delayed, { name: 'AbortError' })
  assert.equal(body.locked, false)
})
