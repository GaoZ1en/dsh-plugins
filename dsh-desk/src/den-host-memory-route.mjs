import { isAbsolute, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { admitLocalDeskBrowser, denDeskLocalWebOrigin, hasLocalDeskRequestProof, isLocalDeskRequest } from './den-host-local-origin.mjs'

export const MEMORY_ROUTE = '/api/koishi-desk/memory'
const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin' }
const statuses = new Map([['invalid', 400], ['conflict', 409], ['limit', 413], ['locked', 423], ['storage', 503], ['unavailable', 404]])
const fail = code => { throw Error(code) }
const reply = status => new Response(null, { status, headers })
const isProject = session => typeof session?.header?.cwd === 'string' && isAbsolute(session.header.cwd) &&
  session.header.origin !== 'subagent' && !(session.header.delegationDepth > 0)

// Local owner review is independent of the model's permissions. No callable
// tool can point this handler at a directory, grant access or confirm a claim.
export function memoryOperation({ sessions, store, policy, workspaces }, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('invalid')
  const { action, sessionId, mode, expected, scope, kind, text, id, revision, verified } = input
  const session = () => {
    if (typeof sessionId !== 'string' || !sessionId) fail('invalid')
    return sessions.get(sessionId) ?? fail('unavailable')
  }
  if (action === 'mode') return policy.describe(session())
  if (action === 'setMode') return policy.setMode(session(), mode, expected)
  // A project survives the closure of its first session. Resolve the ID from
  // the current host catalog for every request, never from a submitted path.
  function projects() {
    const roots = new Set()
    for (const workspace of workspaces?.() ?? []) roots.add(resolve(workspace.path))
    for (const s of sessions.list()) if (isProject(s)) roots.add(resolve(s.header.cwd))
    return [...roots].map(label => ({ projectId: createHash('sha256').update(label).digest('hex'), label }))
  }
  if (action === 'settings' || action === 'setDefault') {
    if (action === 'setDefault') policy.setDefault(mode, expected)
    return { defaultMode: policy.defaultMode(), projects: projects() }
  }
  if (!['personal', 'project'].includes(scope) || !['list', 'add', 'update', 'remove'].includes(action)) fail('invalid')
  const cwd = scope === 'project' ? projects().find(p => p.projectId === input.projectId)?.label ?? fail('unavailable') : undefined
  const address = { scope, cwd }
  if (action === 'add') store.add({ ...address, kind, text, source: null, verified: false })
  if (action === 'update') {
    if (typeof verified !== 'boolean') fail('invalid')
    store.update({ ...address, id, revision, kind, text, verified })
  }
  if (action === 'remove') store.remove({ ...address, id, revision })
  return { records: store.list(address) }
}

export function mountMemoryRoute({ connection, webServer }, runtime) {
  const web = denDeskLocalWebOrigin(webServer), lifecycle = new AbortController()
  if (!web) return
  const unregister = connection.fetch.register({ path: MEMORY_ROUTE, methods: ['POST'], requestBody: 'buffered',
    async fetch(request) {
      try {
        const { peer, rejection } = admitLocalDeskBrowser(connection, request)
        if (rejection !== undefined) return reply(rejection)
        if (!hasLocalDeskRequestProof(request) || !isLocalDeskRequest(request, web, { requireOriginForPost: true }) ||
          request.headers.get('x-koishi-desk-memory') !== '1') return reply(403)
        const url = new URL(request.url)
        if (url.pathname !== MEMORY_ROUTE || url.search || url.hash || request.method !== 'POST') return reply(400)
        if (request.headers.get('content-type') !== 'application/json' || request.headers.has('content-encoding')) return reply(415)
        const body = await request.arrayBuffer()
        if (body.byteLength > 16384) return reply(413)
        let input
        try { input = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body)) } catch { return reply(400) }
        if (request.signal.aborted || lifecycle.signal.aborted || peer.signal.aborted) return reply(404)
        return Response.json(memoryOperation(runtime, input), { headers })
      } catch (err) { return reply(statuses.get(err?.message) ?? 503) }
    },
  })
  return () => { lifecycle.abort(); return unregister() }
}
