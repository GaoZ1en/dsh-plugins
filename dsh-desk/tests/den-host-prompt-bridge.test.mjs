import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { DEN_NOTE_COMPLETION_ROUTE, DEN_NOTE_COMPLETION_STATUS_ROUTE } from '../src/den-host-note-completion.mjs'
import { sdk, sdkOptions as options, useSessions, sourcePath } from './support/rc1-sdk.mjs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { request as httpRequest } from 'node:http'
import { Readable, Writable } from 'node:stream'
import test from 'node:test'
import { apply as applyDesk, DEN_PDF_ASSET_BASE } from '../index.js'
import { createDenPromptClient } from '../src/den-prompt-client.mjs'

const origin = 'http://127.0.0.1:51347' // synthetic Host header only; no listener
const listPath = '/api/koishi-desk/prompt-library'

async function installedBridge() {
  const file = sourcePath('dsh-client-connection/src/http-bridge.ts')
  const { stripTypeScriptTypes } = await import('node:module')
  const source = stripTypeScriptTypes(readFileSync(file, 'utf8'))
  return (await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`)).bridge
}

function transport(bridge) {
  const routes = new Map(), calls = []
  const peer = { principal: { kind: 'owner' }, signal: new AbortController().signal }
  const connection = { allowsRemoteAuthorities: false, browserPeer: peer, admit: () => ({ peer }), fetch: {
    register(route) {
      assert.ok(!routes.has(route.path), `duplicate route: ${route.path}`)
      routes.set(route.path, route)
      return () => routes.delete(route.path)
    },
  } }

  // Stand in only for the two ends of the HTTP carrier. The installed bridge
  // constructs Request (including GET body semantics) and writes the response.
  async function fetch(url, init) {
    const target = new URL(url)
    assert.equal(target.origin, origin)
    const route = routes.get(target.pathname)
    assert.ok(route?.methods.includes(init.method), `unregistered: ${init.method} ${target.pathname}`)
    const req = Readable.from(init.body === undefined ? [] : [Buffer.from(init.body)], { objectMode: false })
    Object.assign(req, { url: target.pathname + target.search, method: init.method,
      headers: { ...Object.fromEntries(new Headers(init.headers)), host: target.host } })
    const chunks = [], res = new Writable({ write(chunk, encoding, next) { chunks.push(chunk); next() } })
    let responseInit
    res.writeHead = (status, headers) => { responseInit = { status, headers } }
    await bridge(req, res, { requestBodyMode: () => route.requestBody, fetch: route.fetch }, peer)
    assert.ok(res.writableEnded)
    calls.push([req.method, req.url, route.requestBody, responseInit.status])
    return new Response(chunks.length ? Buffer.concat(chunks) : null, responseInit)
  }
  return { connection, calls, fetch, openClient: () => createDenPromptClient({ location: new URL(origin), document: { baseURI: origin + '/' }, fetch }) }
}

test('RC.1 HTTP bridge admits bodyless GET on streaming routes', options, async () => {
  const carrier = transport(await installedBridge())
  let entered = false
  carrier.connection.fetch.register({ path: listPath, methods: ['GET', 'POST'], requestBody: 'streaming',
    fetch() { entered = true; return Response.json([]) } })
  assert.equal((await carrier.fetch(origin + listPath, { method: 'GET' })).status, 200)
  assert.equal(entered, true)
})

test('RC.1 token Host accepts only local browser logins and denies remote/API/direct callers', options, async t => {
  const load = sdk
  const [{ Context }, { WebServer }, clientConnection] = await Promise.all([load('cordis'), load('dsh-host-webserver'), load('dsh-client-connection')])
  const ctx = new Context()
  ctx.provide('credentials')
  const secrets = new Map()
  ctx.set('credentials', {
    async modifyRecord(key, update) {
      const next = await update(secrets.get(key))
      if (next !== undefined) secrets.set(key, next)
      return secrets.get(key)
    },
    async readRecord(key) { return secrets.get(key) },
  })
  const profileDir = mkdtempSync(join(tmpdir(), 'den-prompt-bridge-'))
  ctx.provide('profileContext'); ctx.set('profileContext', { dir: profileDir })
  const fibers = []
  t.after(async () => {
    for (const fiber of fibers.reverse()) await fiber.dispose()
    await ctx.fiber.dispose()
    assert.equal(profileDir.startsWith(join(tmpdir(), 'den-prompt-bridge-')), true)
    rmSync(profileDir, { recursive: true, force: true })
  })
  const activate = async (plugin, config) => {
    const fiber = ctx.plugin(plugin, config); fibers.push(fiber); await fiber
  }
  await activate(WebServer, { host: '127.0.0.1', port: 0 })
  await activate(clientConnection, { trustedHosts: ['remote.example.test'] })
  await activate(load('dsh-host-authentication-token'), {})
  const auth = new URL('../.verify/authentication-desktop.mjs', import.meta.url)
  const secret = randomBytes(32).toString('base64url')
  if (existsSync(auth)) await activate(await import(auth), { readSecret: () => secret })
  const { LlmAdapter, LlmRuntime } = load('dsh-llm')
  await activate(LlmRuntime)
  const requests = []
  class OfflineAdapter extends LlmAdapter {
    async *stream(options) {
      requests.push(options)
      yield { type: 'block-start', blockType: 'text', index: 0 }
      yield { type: 'text-delta', text: '完成', index: 0 }
      yield { type: 'block-end', index: 0, block: { type: 'text', text: '完成' } }
      yield { type: 'usage', usage: { inputTokens: 1, outputTokens: 1 } }
      yield { type: 'finish', reason: { kind: 'stop' } }
    }
  }
  ctx.llm.registerAdapter(['deepseek-account'], new OfflineAdapter())
  const create = useSessions(ctx)
  for (const name of ['dsh-session-projection', 'dsh-system-prompt', 'dsh-tools']) await activate(load(name).default)
  await activate(load('dsh-tool-registry-native'))
  const session = create('desk-bridge-fixture', { cwd: profileDir })
  const { webServer, connection } = ctx, localOrigin = webServer.getOrigin()
  assert.equal(connection.allowsRemoteAuthorities, true)
  const mutatePath = listPath + '/mutate'
  const rows = ['alpha', 'beta'].map(id => ({ id, title: `Fixture ${id}`, body: `Synthetic ${id}\n`,
    fields: [], workspaceId: null, pinned: false, rev: 0, lastUsedAt: 0 }))
  function open() {
    const fiber = ctx.plugin({ apply: applyDesk }, { completionProvider: 'deepseek-account', completionModel: 'deepseek-flash' })
    fibers.push(fiber)
    return fiber
  }
  const first = open(); await first
  function launch(path = '/') {
    const entries = []
    ctx.emit('webserver/entry-url', localOrigin + path, entries)
    return new URL(entries[0].url)
  }
  async function makeBrowserCookie(host) {
    const response = await wire(launch(), { headers: { host } })
    assert.equal(response.status, 303)
    const cookie = response.headers['set-cookie'][0].split(';')[0]
    assert.match(cookie, /=v1\./u)
    return cookie
  }
  const wire = (url, { method = 'GET', headers, body } = {}) => new Promise((resolve, reject) => {
    const request = httpRequest(new URL(url), { method, headers, agent: false }, res => {
      const chunks = []; res.on('data', chunk => chunks.push(chunk)); res.on('error', reject)
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }))
    })
    request.on('error', reject); request.end(body)
  })
  const authority = new URL(localOrigin).host, browser = await makeBrowserCookie(authority)
  const defaultHeaders = { host: authority, cookie: browser, 'x-koishi-desk-prompts': '1' }
  const safe = (path, opts = {}) => wire(localOrigin + path, { ...opts, headers: { ...defaultHeaders, ...opts.headers } })
  const apiConnect = launch(clientConnection.CONNECT_PATH)
  const api = await wire(apiConnect); assert.equal(api.status, 302)
  const apiCookie = api.headers['set-cookie'][0].split(';')[0]
  assert.match(apiCookie, /=v2\./u)
  const remoteCookie = await makeBrowserCookie('remote.example.test')
  const rejectedBy = [
    [401, { cookie: 'unverified=1' }], [403, { cookie: apiCookie }],
    [403, { host: 'remote.example.test', cookie: remoteCookie }], [401, { cookie: remoteCookie }],
    [403, { forwarded: 'for=127.0.0.1' }], [403, { 'x-forwarded-for': '127.0.0.1' }],
    [403, { 'x-koishi-desk-prompts': '' }], [403, { origin: 'https://unrelated.example.test' }],
  ]
  for (const [code, headers] of rejectedBy) {
    assert.equal((await safe(listPath, { headers })).status, code, `denial #${rejectedBy.findIndex(([, row]) => row === headers)}`)
    assert.equal((await safe(mutatePath, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ op: 'save', item: rows[0] }) })).status, code)
  }
  assert.equal((await safe(listPath, { headers: { cookie: `${apiCookie}; ${browser}` } })).status, 403)
  await t.test('Official Desktop verifier: one private handshake, no client cookie trust', { skip: !existsSync(auth) }, async () => {
    const cookie = `dsh-desktop-session=${secret}`
    assert.equal((await safe(listPath, { headers: { cookie } })).status, 200)
    for (const invalid of [`${cookie}x`, `${cookie}; ${cookie}`, 'dsh-desktop-session=wrong']) {
      assert.equal((await safe(listPath, { headers: { cookie: invalid } })).status, 401)
    }
    const status = await safe(DEN_NOTE_COMPLETION_STATUS_ROUTE, { headers: { cookie } })
    assert.equal(status.status, 204)
    const complete = token => safe(DEN_NOTE_COMPLETION_ROUTE, { method: 'POST', body: '合成数学笔记', headers: {
      cookie: token, 'content-type': 'text/plain', 'x-koishi-note-completion': status.headers['x-koishi-note-completion'],
    } })
    assert.equal((await complete(apiCookie)).status, 403)
    const result = await complete(cookie)
    assert.equal(result.status, 200)
    assert.equal(result.body.toString(), '完成')
    assert.equal(requests.length, 1)
    assert.equal(requests[0].model, 'deepseek-flash')
    assert.equal(requests[0].messages.length, 1)
    assert.equal(requests[0].messages[0].content[0].text, '合成数学笔记')
    assert.equal(requests[0].tools, undefined)
  })
  const fetchHandler = connection.createSharedFetchHandler('/api')
  const forgedNative = () => new Request('http://dsh.internal' + listPath, { headers: defaultHeaders })
  assert.equal((await fetchHandler.fetch(forgedNative(), connection.browserPeer)).status, 403)
  const viewer = connection.createPeer({ principal: { kind: 'liveshare-viewer' } })
  t.after(() => viewer.dispose())
  assert.equal((await fetchHandler.fetch(forgedNative(), viewer)).status, 403)
  assert.equal((await wire(localOrigin + DEN_PDF_ASSET_BASE + 'pdf.min.mjs', { method: 'HEAD' })).status, 401)
  assert.equal((await safe(DEN_PDF_ASSET_BASE + 'pdf.min.mjs', { method: 'HEAD' })).status, 200)
  const win = { location: new URL(localOrigin), document: { baseURI: localOrigin + '/' }, fetch: async (url, options) => {
    assert.equal(new URL(url).origin, localOrigin)
    const res = await safe(new URL(url).pathname, { method: options.method, body: options.body, headers: Object.fromEntries(new Headers(options.headers)) })
    return new Response(res.body.length ? res.body : null, { status: res.status, headers: res.headers })
  } }
  const client = createDenPromptClient(win)
  t.after(() => client.dispose())
  async function checkDeskIsolation() {
    // Even on a fully configured Host Desk no longer registers agent tools,
    // a grouping grant or an endpoint for the retired composer control.
    assert.deepEqual(ctx.tools.getAll({ session }).map(tool => tool.name), [])
    assert.equal(ctx.get('koishiDeskPrivacy'), undefined)
    const old = await safe('/api/koishi-desk/memory', { method: 'POST',
      headers: { 'x-koishi-desk-memory': '1', 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'mode', sessionId: session.id }) })
    assert.equal(old.status, 404)
    assert.equal(existsSync(join(profileDir, 'koishi-desk-memory')), false)
    assert.equal(existsSync(join(profileDir, 'koishi-desk-memory-policy.sqlite')), false)
  }
  await checkDeskIsolation()
  assert.deepEqual(await client.list(), [])
  for (const row of rows) await client.save(row)
  await first.dispose()
  assert.equal((await safe(listPath)).status, 404)
  const reopened = open(); await reopened
  await checkDeskIsolation()
  assert.deepEqual(await client.list(), rows.map((row, index) => ({ ...row, rev: index + 1 })))
})
