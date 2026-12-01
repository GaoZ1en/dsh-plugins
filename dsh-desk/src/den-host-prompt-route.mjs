import { isAbsolute } from 'node:path'
import { createDenPromptStore } from './den-host-prompt-store.mjs'
import { admitLocalDeskBrowser, denDeskLocalWebOrigin, hasLocalDeskRequestProof, isLocalDeskRequest } from './den-host-local-origin.mjs'

export const DEN_PROMPT_ROUTE = '/api/koishi-desk/prompt-library'
const LIMIT = 1024 * 1024
const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin' }
const reply = status => new Response(null, { status, headers })
const failed = code => Object.assign(Error(code), { code })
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
  const web = denDeskLocalWebOrigin(webServer)
  if (typeof profileDir !== 'string' || !isAbsolute(profileDir) || !connection.fetch?.register || !web) return
  const life = new AbortController(), store = createDenPromptStore(profileDir)
  const mutationPath = DEN_PROMPT_ROUTE + '/mutate'
  const handle = (method, path) => async request => {
    if (life.signal.aborted) return reply(404)
    try {
      const { peer, rejection } = admitLocalDeskBrowser(connection, request)
      if (rejection !== undefined) return reply(rejection)
      if (!hasLocalDeskRequestProof(request) || !isLocalDeskRequest(request, web) || request.headers.get('x-koishi-desk-prompts') !== '1') return reply(403)
      const url = new URL(request.url)
      if (url.pathname !== path || url.search || url.hash) return reply(400)
      if (request.method !== method) return reply(405)
      if (method === 'GET') {
        const { items, skipped } = store.snapshot()
        return Response.json(items, { headers: skipped ? { ...headers, 'X-Koishi-Desk-Prompts-Skipped': String(skipped) } : headers })
      }
      const signal = AbortSignal.any([request.signal, life.signal, peer.signal, AbortSignal.timeout(15000)])
      const { op, item } = await readMutation(request, signal)
      signal.throwIfAborted()
      await store.mutate(op, item, signal)
      return reply(204)
    } catch (err) {
      const code = err?.code
      if (method === 'POST' && ['read-only', 'EACCES', 'EPERM', 'EROFS'].includes(code)) return reply(423)
      return reply(({ invalid: 400, conflict: 409, capacity: 413, media: 415 })[code] ?? 503)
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
