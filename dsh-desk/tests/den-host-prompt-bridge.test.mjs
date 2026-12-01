import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable, Writable } from 'node:stream'
import test from 'node:test'
import { mountDenPromptLibrary } from '../src/den-host-prompt-route.mjs'
import { createDenPromptClient } from '../src/den-prompt-client.mjs'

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

test('installed DSH HTTP bridge saves two Desk templates and lists both after reopening', options, async t => {
  const carrier = transport(await installedBridge())
  const profileDir = mkdtempSync(join(tmpdir(), 'den-prompt-bridge-'))
  t.after(() => rmSync(profileDir, { recursive: true, force: true }))
  function open() {
    const dispose = mountDenPromptLibrary({ connection: carrier.connection, webServer: { getOrigin: () => origin } }, { profileDir })
    assert.equal(typeof dispose, 'function')
    const client = carrier.openClient()
    const close = () => { client.dispose(); return dispose() }
    t.after(close)
    return { client, close }
  }
  const rows = ['alpha', 'beta'].map(id => ({ id, title: `Fixture ${id}`, body: `Synthetic ${id}\n`,
    fields: [], workspaceId: null, pinned: false, rev: 0, lastUsedAt: 0 }))
  const first = open()
  for (const row of rows) await first.client.save(row)
  await first.close()
  const reopened = await open().client.list()
  assert.deepEqual(reopened, rows.map((row, index) => ({ ...row, rev: index + 1 })))
  assert.deepEqual(carrier.calls, [
    ['POST', listPath + '/mutate', 'streaming', 204],
    ['POST', listPath + '/mutate', 'streaming', 204],
    ['GET', listPath, 'buffered', 200],
  ])
})
