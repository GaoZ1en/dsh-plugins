import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { request as httpRequest } from 'node:http'
import { Readable, Writable } from 'node:stream'
import { pathToFileURL } from 'node:url'
import test from 'node:test'
import { apply as applyDesk, DEN_PDF_ASSET_BASE } from '../index.js'
import { createDenPromptClient } from '../src/den-prompt-client.mjs'
import { createMemoryClient } from '../src/runtime/memory.mjs'
import { MEMORY_ROUTE } from '../src/den-host-memory-route.mjs'

const install = process.env.DSH_INSTALL_DIR
const inAsar = process.versions.electron && /(?:^|[\\/])app\.asar[\\/]/u.test(install ?? '')
const options = { skip: inAsar ? false : 'requires the installed DSH Electron ASAR' }
const origin = 'http://127.0.0.1:51347' // synthetic Host header only; no listener
const listPath = '/api/koishi-desk/prompt-library'

async function installedBridge() {
  const require = createRequire(join(install, 'package.json'))
  const file = require.resolve('@deepseek-ai/dsh-client-connection/src/http-bridge.ts')
  // Node does not type-strip node_modules. Erase types, not behavior, from the
  // installed source; no copied implementation and no unpacking the ASAR.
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

test('installed DSH HTTP bridge rejects the old shared streaming GET before entering its handler', options, async () => {
  const carrier = transport(await installedBridge())
  let entered = false
  carrier.connection.fetch.register({ path: listPath, methods: ['GET', 'POST'], requestBody: 'streaming',
    fetch() { entered = true; return Response.json([]) } })
  await assert.rejects(carrier.fetch(origin + listPath, { method: 'GET' }), { name: 'TypeError', message: /GET\/HEAD method cannot have body/iu })
  assert.equal(entered, false)
})

test('installed Host verifies native local browser access and denies remote/API/direct callers with a separate temp store', options, async t => {
  const require = createRequire(join(install, 'package.json'))
  const load = module => import(pathToFileURL(require.resolve(`@deepseek-ai/${module}`)).href)
  const [{ Context }, { WebServer }, clientConnection] = await Promise.all([load('cordis'), load('dsh-host-webserver'), load('dsh-client-connection')])
  const ctx = new Context()
  ctx.provide('credentials')
  let secret
  ctx.set('credentials', { async modifyRecord(_, update) { return secret = (await update(secret)) ?? secret } })
  const profileDir = mkdtempSync(join(tmpdir(), 'den-prompt-bridge-'))
  ctx.provide('profileContext'); ctx.set('profileContext', { dir: profileDir })
  const fibers = []
  t.after(async () => {
    for (const fiber of fibers.reverse()) await fiber.dispose()
    rmSync(profileDir, { recursive: true, force: true })
  })
  const activate = async (plugin, config) => {
    const fiber = ctx.plugin(plugin, config); fibers.push(fiber); await fiber
  }
  await activate(WebServer, { host: '127.0.0.1', port: 0 })
  await activate(clientConnection, { trustedHosts: ['remote.example.test'] })
  for (const name of ['dsh-session', 'dsh-system-prompt', 'dsh-tools']) await activate((await load(name)).default)
  await activate(await load('dsh-tool-executor-native'))
  const session = ctx.sessions.create('desk-memory-fixture', { meta: { cwd: profileDir } })
  const { webServer, connection } = ctx, localOrigin = webServer.getOrigin()
  assert.equal(connection.allowsRemoteAuthorities, true)
  const mutatePath = listPath + '/mutate'
  const rows = ['alpha', 'beta'].map(id => ({ id, title: `Fixture ${id}`, body: `Synthetic ${id}\n`,
    fields: [], workspaceId: null, pinned: false, rev: 0, lastUsedAt: 0 }))
  function open() {
    const fiber = ctx.plugin({ apply: applyDesk })
    fibers.push(fiber)
    return fiber
  }
  const first = open(); await first
  function makeBrowserCookie(authority) {
    const launch = new URL(connection.authenticatedUrl(`http://${authority}/`))
    let cookie
    assert.equal(connection.authorizeIndex({ url: launch.pathname + launch.search, method: 'GET', headers: { host: authority } }, {
      writeHead(status, headers) { assert.equal(status, 303); cookie = headers['set-cookie']?.split(';')[0] }, end() {},
    }), false)
    assert.ok(cookie)
    return cookie
  }
  const wire = (url, { method = 'GET', headers, body } = {}) => new Promise((resolve, reject) => {
    const request = httpRequest(new URL(url), { method, headers, agent: false }, res => {
      const chunks = []; res.on('data', chunk => chunks.push(chunk)); res.on('error', reject)
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }))
    })
    request.on('error', reject); request.end(body)
  })
  const authority = new URL(localOrigin).host, browser = makeBrowserCookie(authority)
  const defaultHeaders = { host: authority, cookie: browser, 'x-koishi-desk-prompts': '1' }
  const safe = (path, opts = {}) => wire(localOrigin + path, { ...opts, headers: { ...defaultHeaders, ...opts.headers } })
  const apiConnect = new URL(connection.authenticatedUrl(localOrigin + '/connect'))
  const api = await wire(apiConnect); assert.equal(api.status, 302)
  const apiCookie = api.headers['set-cookie'][0].split(';')[0]
  const remoteCookie = makeBrowserCookie('remote.example.test')
  const rejectedBy = [
    [401, { cookie: 'unverified=1' }], [403, { cookie: apiCookie }],
    [403, { host: 'remote.example.test', cookie: remoteCookie }], [401, { cookie: remoteCookie }],
    [403, { forwarded: 'for=127.0.0.1' }], [403, { 'x-forwarded-for': '127.0.0.1' }],
    [403, { 'x-koishi-desk-prompts': '' }], [403, { origin: 'https://unrelated.example.test' }],
  ]
  for (const [code, headers] of rejectedBy) {
    assert.equal((await safe(listPath, { headers })).status, code)
    assert.equal((await safe(mutatePath, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ op: 'save', item: rows[0] }) })).status, code)
  }
  const fetchHandler = connection.createSharedFetchHandler('/api')
  const forgedNative = () => new Request('http://dsh.internal' + listPath, { headers: defaultHeaders })
  assert.equal((await fetchHandler.fetch(forgedNative(), connection.browserPeer)).status, 403)
  const viewer = connection.createPeer({ principal: { kind: 'liveshare-viewer' } })
  t.after(() => viewer.dispose())
  assert.equal((await fetchHandler.fetch(forgedNative(), viewer)).status, 403)
  assert.equal((await wire(localOrigin + DEN_PDF_ASSET_BASE + 'pdf.min.mjs', { method: 'HEAD' })).status, 200)
  const win = { location: new URL(localOrigin), document: { baseURI: localOrigin + '/' }, fetch: async (url, options) => {
    assert.equal(new URL(url).origin, localOrigin)
    const res = await safe(new URL(url).pathname, { method: options.method, body: options.body, headers: Object.fromEntries(new Headers(options.headers)) })
    return new Response(res.body.length ? res.body : null, { status: res.status, headers: res.headers })
  } }
  const client = createDenPromptClient(win), memory = createMemoryClient(win)
  t.after(() => { client.dispose(); memory.dispose() })
  const request = { action: 'mode', sessionId: session.id }
  for (const [status, bad] of rejectedBy.slice(0, 6)) {
    assert.equal((await safe(MEMORY_ROUTE, { method: 'POST', headers: { 'x-koishi-desk-memory': '1',
      'content-type': 'application/json', ...bad }, body: JSON.stringify(request) })).status, status)
  }
  const access = async () => {
    const agent = { session }, signal = new AbortController().signal
    const tools = await ctx.tools.resolve({ agent, signal, modelSelection: { provider: 'test', model: 'test' } })
    try { return ['desk_memory_search', 'desk_memory_add'].filter(name => tools.view(agent).has(name)) }
    finally { tools.dispose() }
  }
  assert.deepEqual(await memory.request(request), { mode: 'off', locked: false })
  assert.deepEqual(await access(), [])
  const privacy = ctx.get('koishiDeskPrivacy')
  assert.equal(privacy.grouping(session.id), null)
  assert.equal(privacy.grouping('missing'), null)
  for (const [expected, mode, names] of [['off', 'on', ['desk_memory_search', 'desk_memory_add']],
    ['on', 'read', ['desk_memory_search']], ['read', 'off', []]]) {
    await memory.request({ ...request, action: 'setMode', expected, mode })
    assert.deepEqual(await access(), names)
    const cut = privacy.grouping(session.id, session.header)
    if (mode === 'off') assert.equal(cut, null)
    else {
      assert.deepEqual(Object.keys(cut).sort(), ['epoch', 'since'])
      assert.equal(cut.since, session.seq)
    }
  }
  const { projects: [project] } = await memory.request({ action: 'settings' })
  assert.equal(project.label, profileDir)
  const address = { scope: 'project', projectId: project.projectId }
  const { records: [claim] } = await memory.request({ ...address, action: 'add', kind: 'conclusion', text: 'Test boundary', verified: true })
  assert.equal(claim.verified, false)
  const confirm = { ...address, action: 'update', kind: claim.kind, id: claim.id, text: claim.text, revision: claim.revision, verified: true }
  const { records: [reviewed] } = await memory.request(confirm)
  assert.equal(reviewed.verified, true)
  await assert.rejects(memory.request(confirm), /conflict/)
  assert.deepEqual(await client.list(), [])
  for (const row of rows) await client.save(row)
  await memory.request({ ...request, action: 'setMode', expected: 'off', mode: 'project' })
  const before = privacy.grouping(session.id)
  await first.dispose()
  assert.equal(privacy.grouping(session.id), null)
  assert.equal(ctx.get('koishiDeskPrivacy'), undefined)
  assert.equal((await safe(listPath)).status, 404)
  assert.equal(ctx.tools.get('desk_memory_add'), undefined)
  const reopened = open(); await reopened
  const after = ctx.get('koishiDeskPrivacy').grouping(session.id)
  assert.equal(after.since, before.since)
  assert.notEqual(after.epoch, before.epoch)
  await memory.request({ ...request, action: 'setMode', expected: 'project', mode: 'off' })
  assert.deepEqual(await client.list(), rows.map((row, index) => ({ ...row, rev: index + 1 })))
  assert.deepEqual(await memory.request(request), { mode: 'off', locked: false })
  assert.deepEqual((await memory.request({ ...address, action: 'list' })).records, [reviewed])
  assert.deepEqual((await memory.request({ ...address, action: 'remove', id: claim.id, revision: reviewed.revision })).records, [])
  await verifyResearchFlow({ ctx, load, session, memory, address })
})

// Real Host registrations + browser carrier + on-disk store. Only the agent
// identity and utterances are synthetic; never contact a model or a real user.
async function verifyResearchFlow({ ctx, load, session, memory, address }) {
  const { agentEvents } = await load('dsh-agent'), { createScope } = await load('dsh-scope')
  const { renderContextSnapshot } = await load('dsh-system-prompt')
  const switchTo = (s, expected, mode) => memory.request({ action: 'setMode', sessionId: s.id, expected, mode })
  const project = '边界通量可能消失', personal = '我偏好中文回答', forgotten = '不应补录的内容'
  async function turn(s, text, check) {
    const agent = { session: s, id: s.id }, scoped = createScope(ctx, agent), events = agentEvents(ctx, agent)
    const input = { agent, scope: agent, signal: new AbortController().signal, modelSelection: { provider: 'fixture', model: 'fixture' } }
    const message = { role: 'user', id: `m-${s.seq}`, content: [{ type: 'text', text }],
      source: { kind: 'user', rpcId: `r-${s.seq}`, clientTimeZone: 'Asia/Shanghai' } }
    const turn = s.seq ? 2 : 1
    s.append('agent/inbox/spliced', { target: 'next-turn', start: 0, inserted: [message] })
    events.emit('agent/inbox/inserted', { message })
    s.append('turn/start', { turn })
    s.append('agent/inbox/spliced', { target: 'next-turn', start: 0, removedCount: 1, inserted: [] })
    events.emit('agent/inbox/claimed', { message, turn })
    const toolSet = await ctx.tools.resolve(input)
    try {
      const assembly = await ctx.systemPrompt.assemble({ ...input, toolSet })
      const context = renderContextSnapshot(ctx.systemPrompt.refreshContext(assembly, input))
      s.append('user/message', message, { surfaceOp: 'append' })
      let n = 0
      await check(context, async (scope, kind, quote) => {
        const calls = [{ id: `add-${++n}`, name: 'desk_memory_add', type: 'tool-call', arguments: JSON.stringify({ scope, kind, quote }) }]
        const { results } = await ctx.tools.execute({ ...input, calls, toolSet })
        return !!results[0].result.value?.id
      })
      s.append('turn/end', { turn, reason: { kind: 'completed' } })
    } finally { toolSet.dispose(); await scoped.dispose() }
  }
  await turn(session, forgotten, async (_, add) => assert.equal(await add('personal', 'note', forgotten), false))
  await switchTo(session, 'off', 'on')
  await turn(session, `${personal}。${project}。`, async (_, add) => {
    assert.equal(await add('personal', 'note', forgotten), false)
    assert.equal(await add('personal', 'preference', personal), true)
    assert.equal(await add('project', 'conjecture', project), true)
    await switchTo(session, 'on', 'off')
    assert.equal(await add('project', 'note', personal), false)
  })
  const { records: [saved] } = await memory.request({ ...address, action: 'list' })
  assert.equal(saved.source.sessionId, session.id)
  assert.equal(saved.source.quote, project)
  assert.equal(saved.verified, false)
  for (const [mode, cwd, sameWorkspace] of [['project', session.header.cwd, true], ['read', join(session.header.cwd, 'other'), false]]) {
    const next = ctx.sessions.create(`flow-${mode}`, { meta: { cwd } })
    await switchTo(next, 'off', mode)
    await turn(next, '边界通量的状态如何？', async (context, add) => {
      assert.equal(context.includes(project), sameWorkspace)
      assert.equal(context.includes('conjecture'), sameWorkspace)
      assert.equal(context.includes(personal), !sameWorkspace)
      assert.equal(context.includes(forgotten), false)
      assert.equal(await add('personal', 'question', '边界通量的状态如何？'), false)
    })
  }
}
