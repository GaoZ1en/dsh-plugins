import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply as applyDesk, DEN_PDF_ASSET_BASE } from '../index.js'
import { DEN_PROMPT_ROUTE, mountDenPromptLibrary } from '../src/den-host-prompt-route.mjs'
import { createDenPromptClient } from '../src/den-prompt-client.mjs'
import { runAtLoopback as withLocalDeskRequest } from './support/loopback.mjs'
const origin = 'http://127.0.0.1:51347'
const row = { id: 'demo', title: '独立笔记', workspaceId: 'workspace-demo', body: '原样保留\n', fields: [], pinned: true, rev: 0, lastUsedAt: 0 }
function fixture(t, { remote = false, listener = origin } = {}) {
  const profileDir = mkdtempSync(join(tmpdir(), 'den-prompt-route-')); t.after(() => rmSync(profileDir, { recursive: true, force: true }))
  const peer = { principal: { kind: 'owner' }, signal: new AbortController().signal }
  const routes = []; let registrations = 0
  const connection = { allowsRemoteAuthorities: remote, browserPeer: peer, admit(req) {
    const cred = req.headers.get('x-test-cookie'); return cred === 'signed' ? { peer } : cred === 'api' ? { peer: { ...peer } } : { rejection: 401 }
  }, fetch: { register(value) { registrations++; routes.push(value); return () => { registrations-- } } } }
  const dispose = mountDenPromptLibrary({ connection, webServer: { getOrigin: () => listener } }, { profileDir })
  if (dispose) t.after(dispose)
  function request({ method = 'GET', path = method === 'POST' ? DEN_PROMPT_ROUTE+'/mutate' : DEN_PROMPT_ROUTE, body, headers: extra = {}, native = true } = {}) {
    const headers = { host: new URL(origin).host, 'x-test-cookie': 'signed', 'x-koishi-desk-prompts': '1', origin, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', ...extra }
    for (const name of Object.keys(headers)) if (headers[name] === null) delete headers[name]
    const req = new Request('http://dsh.internal' + path, { method, headers, body, duplex: 'half' })
    const target = routes.find(r=>r.methods.includes(method)).fetch
    return native ? withLocalDeskRequest(req, target) : target(req)
  }
  return { request, profileDir, dispose, connection, registered: () => registrations, routes }
}
test('Host mounts library from profileContext.dir without relying on the environment or mounting a profile import', async t => {
  const f = fixture(t), decoy = fixture(t), webRoutes = [], fetchRoutes = []
  const previous = process.env.DSH_PROFILE_DIR
  process.env.DSH_PROFILE_DIR = decoy.profileDir
  t.after(() => { if (previous === undefined) delete process.env.DSH_PROFILE_DIR; else process.env.DSH_PROFILE_DIR = previous })
  const connection = { ...f.connection, fetch: { register(route) { fetchRoutes.push(route); return () => {} } } }
  const webServer = { getOrigin: () => origin, register(route) { webRoutes.push(route.path); return () => {} } }
  function activate(profileContext) {
    const services = { connection, ...(profileContext && { profileContext }) }
    const scope = { webServer, effect: effect => { const dispose = effect(); if (dispose) t.after(dispose) },
      inject(keys, callback) { if (keys.every(k => k in services)) callback({ ...services, effect: this.effect }) } }
    applyDesk({ inject(keys, callback) { assert.deepEqual(keys, ['webServer']); callback(scope) } })
  }
  activate(null)
  assert.deepEqual(webRoutes, ['pdf.min.mjs', 'pdf.worker.min.mjs', 'jbig2_nowasm_fallback.js'].map(name => DEN_PDF_ASSET_BASE + name))
  assert.equal(fetchRoutes.length, 0)
  activate({}); assert.equal(fetchRoutes.length, 0) // a shell path never replaces missing boot facts
  activate({ dir: f.profileDir }); assert.deepEqual(fetchRoutes.map(r => r.path), [DEN_PROMPT_ROUTE, DEN_PROMPT_ROUTE+'/mutate'])
  const request = new Request('http://dsh.internal' + DEN_PROMPT_ROUTE+'/mutate', { method: 'POST', body: JSON.stringify({ op: 'save', item: row }), headers: {
    host: new URL(origin).host, origin, 'x-test-cookie': 'signed', 'content-type': 'application/json', 'x-koishi-desk-prompts': '1',
  } })
  assert.equal((await withLocalDeskRequest(request, fetchRoutes[1].fetch)).status, 204)
  assert.deepEqual(readdirSync(decoy.profileDir), []); assert.deepEqual(readdirSync(f.profileDir), ['koishi-desk-prompts'])
})

test('only an authenticated local browser owner may access both the read and write carrier', async t => {
  assert.equal(fixture(t, { listener: 'http://192.0.2.1:51347' }).registered(), 0)
  const f = fixture(t, { remote: true }) // configured remote authority does not disqualify a proven local owner
  assert.equal(await f.request({ native: false }).then(res => res.status), 403)
  assert.deepEqual(f.routes.map(r=>[r.methods,r.requestBody]), [[['GET'],'buffered'],[['POST'],'streaming']])
  for (const method of ['GET', 'POST']) {
    for (const [headers, code] of [[{ 'x-test-cookie': '' }, 401], [{ 'x-test-cookie': 'api' }, 403], [{ host: '192.0.2.1:51347' }, 403], [{ host: '127.0.0.1:1' }, 403],
      [{ origin: 'https://elsewhere.test' }, 403], [{ 'sec-fetch-site': 'cross-site' }, 403], [{ 'x-koishi-desk-prompts': null }, 403]]) {
      const res = await f.request({ method, headers }); assert.equal(res.status, code); assert.equal(await res.text(), '')
    }
  }
  for (const suffix of ['/other', '?workspace=test']) assert.equal((await f.request({ path: DEN_PROMPT_ROUTE + suffix })).status, 400)
  assert.deepEqual(readdirSync(f.profileDir), [])
  const desktop = await f.request({ headers: { origin: null, 'sec-fetch-site': null } }); assert.equal(desktop.status, 200)
  assert.equal(desktop.headers.get('cache-control'), 'no-store'); assert.deepEqual(await desktop.json(), [])
  assert.equal((await f.request({ headers: { forwarded: 'for=127.0.0.1' } })).status, 403)
  assert.equal((await f.request({ headers: { 'x-forwarded-for': '127.0.0.1' } })).status, 403)
})

test('bounded input and generic failures leave no files or mutation on failure; no query-supplied locations', async t => {
  const f = fixture(t)
  const post = (body, headers = {}) => f.request({ method: 'POST', body, headers })
  for (const data of ['{', '[]', '{"op":"load","item":null}', JSON.stringify({ op: 'save', item: row, path: '/arbitrary' })]) assert.equal((await post(data)).status, 400)
  assert.equal((await post(' '.repeat(1024 * 1024 + 1))).status, 413)
  assert.equal((await post('{}', { 'content-type': 'text/plain' })).status, 415)
  assert.deepEqual(readdirSync(f.profileDir), [])
})

test('deactivation interrupts a pending request body before writing and unregisters once', async t => {
  const f = fixture(t)
  const body = new ReadableStream({ start(control) { control.enqueue(new TextEncoder().encode('{')) } })
  const pending = f.request({ method: 'POST', body })
  f.dispose(); f.dispose()
  assert.equal(f.registered(), 0)
  assert.notEqual((await pending).status, 204)
  assert.deepEqual(readdirSync(f.profileDir), [])
  assert.equal((await f.request()).status, 404)
})

function clientEnv(url, fetcher, base = url) { return { location: new URL(url), document: { baseURI: base }, fetch: fetcher } }
test('safe client adapter round trips against real route; returns list, rejects conflicts and never sends prompt body on used/delete', async t => {
  const f = fixture(t), calls = []
  const api = createDenPromptClient(clientEnv(origin, async (url, req) => {
    calls.push(req); assert.equal(url, origin + DEN_PROMPT_ROUTE + (req.method==='POST'?'/mutate':''))
    assert.equal(req.redirect, 'error'); assert.equal(req.mode, 'same-origin'); assert.equal(req.credentials, 'same-origin')
    return f.request({ method: req.method, body: req.body, headers: Object.fromEntries(new Headers(req.headers)) })
  }))
  assert.ok(api.ready()); assert.deepEqual(await api.list(), []); await api.save(row)
  const [saved] = await api.list(); await api.used(saved); await api.save({ ...saved, title: '新版' })
  await assert.rejects(api.remove(saved), { code: 'conflict' }); await assert.rejects(api.save(saved), { code: 'conflict' })
  const [latest] = await api.list(); assert.ok(latest.lastUsedAt > 0); assert.equal(latest.title, '新版')
  await api.remove(latest); assert.deepEqual(await api.list(), [])
  for (const req of calls.filter(r => r.body)) {
    const { op, item } = JSON.parse(req.body); if (op !== 'save') assert.deepEqual(Object.keys(item).sort(), ['id', 'rev'])
  }
  api.dispose(); await assert.rejects(api.save(row), { code: 'unavailable' }); assert.equal(api.ready(), false)
})

test('client refuses remote or redirected base/unsupported schemes and malformed or oversized responses', async () => {
  for (const [url, base] of [[origin, 'https://example.test/'], [origin, origin + '/else/'], ['https://example.test/'], ['dsh-app://web/'], ['file:///x'], ['http://user:pwd@localhost/']]) {
    const api = createDenPromptClient(clientEnv(url, () => assert.fail('should not fetch'), base))
    assert.equal(api.ready(), false); await assert.rejects(api.list(), { code: 'unavailable' })
  }
  const make = () => Response.json([null]); assert.ok(createDenPromptClient(clientEnv('dsh-app://app/', make)).ready())
  for (const response of [make, () => Response.json([{ ...row, rev: 1 }, { ...row, rev: 1 }]), () => Response.json(row), () => new Response('x'.repeat(4 * 1024 * 1024 + 1), { headers: { 'Content-Type': 'application/json' } })]) {
    const api = createDenPromptClient(clientEnv(origin, response)); await assert.rejects(api.list(), { code: 'unavailable' })
  }
})
