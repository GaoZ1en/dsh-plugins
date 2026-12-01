import { isAbsolute } from 'node:path'
import { createDenPromptStore } from './den-host-prompt-store.mjs'
import { denIsLoopbackOrigin } from './den-host-local-origin.mjs'

export const DEN_PROMPT_ROUTE = '/api/koishi-desk/prompt-library'
const LIMIT = 1024 * 1024
const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin' }
const reply = status => new Response(null, { status, headers })
const failed = code => Object.assign(Error(code), { code })
function localAuthority(request, web) {
  const authority = request.headers.get('host'), origin = request.headers.get('origin'), site = request.headers.get('sec-fetch-site')
  if (!/^(?:127\.0\.0\.1|localhost|\[::1\])(?::[0-9]{1,5})?$/iu.test(authority ?? '')) return false
  const local = new URL(`${web.protocol}//${authority}`)
  // Desktop's authenticated local proxy strips Origin / Sec-Fetch-Site. Both
  // carriers still must supply our non-simple header, even for reads.
  return local.port === web.port && (!site || site === 'same-origin') && (!origin || origin === local.origin) &&
    request.headers.get('x-koishi-desk-prompts') === '1'
}
async function readMutation(request, signal) {
  if (request.headers.has('content-encoding') || !/^application\/json(?:\s*;\s*charset=utf-8)?$/iu.test(request.headers.get('content-type') ?? '')) throw failed('media')
  const size = request.headers.get('content-length')
  if (size !== null && !/^\d+$/u.test(size)) throw failed('invalid')
  if (Number(size) > LIMIT) throw failed('capacity')
  if (!request.body) throw failed('invalid')
  const reader = request.body.getReader(), decoder = new TextDecoder('utf-8', { fatal: true })
  const release = () => { try { reader.releaseLock() } catch {} }
  signal.addEventListener('abort', release, { once: true })
  let bytes = 0, text = ''
  try {
    for (;;) {
      signal.throwIfAborted()
      const { value, done } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > LIMIT) throw failed('capacity')
      text += decoder.decode(value, { stream: true })
    }
    if (size !== null && bytes !== Number(size)) throw failed('invalid')
    const data = JSON.parse(text + decoder.decode())
    if (!data || Object.keys(data).length !== 2 || !Object.hasOwn(data, 'op') || !Object.hasOwn(data, 'item')) throw failed('invalid')
    return data
  } catch (err) { if (err?.code === 'capacity') throw err; throw failed('invalid') }
  finally { signal.removeEventListener('abort', release); release() }
}
export function mountDenPromptLibrary({ webServer, connection }, { profileDir } = {}) {
  if (typeof profileDir !== 'string' || !isAbsolute(profileDir) || connection.allowsRemoteAuthorities !== false || !connection.fetch?.register || !denIsLoopbackOrigin(webServer.getOrigin())) return
  const web = new URL(webServer.getOrigin()), life = new AbortController(), store = createDenPromptStore(profileDir)
  const mutationPath = DEN_PROMPT_ROUTE + '/mutate'
  const handle = (method, path) => async request => {
    if (life.signal.aborted || connection.allowsRemoteAuthorities !== false) return reply(404)
    try {
      const { peer, rejection } = connection.admit(request)
      if (rejection !== undefined || !peer || peer !== connection.browserPeer || peer.principal?.kind !== 'owner' || peer.signal.aborted) return reply(rejection ?? 403)
      if (!localAuthority(request, web)) return reply(403)
      const url = new URL(request.url)
      if (url.pathname !== path || url.search || url.hash) return reply(400)
      if (request.method !== method) return reply(405)
      if (method === 'GET') return Response.json(store.list(), { headers })
      const signal = AbortSignal.any([request.signal, life.signal, peer.signal, AbortSignal.timeout(15000)])
      const { op, item } = await readMutation(request, signal)
      signal.throwIfAborted()
      await store.mutate(op, item, signal)
      return reply(204)
    } catch (err) {
      return reply(({ invalid: 400, conflict: 409, capacity: 413, media: 415 })[err?.code] ?? 503)
    }
  }
  // DSH's HTTP bridge attaches a ReadableStream to *every* streaming
  // request. GET cannot carry a body. Mode is per exact path, not method.
  const offList = connection.fetch.register({ path: DEN_PROMPT_ROUTE, methods: ['GET'], requestBody: 'buffered', fetch: handle('GET', DEN_PROMPT_ROUTE) })
  let offMutation
  try { offMutation = connection.fetch.register({ path: mutationPath, methods: ['POST'], requestBody: 'streaming', fetch: handle('POST', mutationPath) }) }
  catch (err) { life.abort(); void offList(); throw err }
  let disposed
  return () => { if (!life.signal.aborted) { life.abort(); disposed = Promise.all([offList(), offMutation()]) }; return disposed }
}
