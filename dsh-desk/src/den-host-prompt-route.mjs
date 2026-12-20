import { isAbsolute } from 'node:path'
import { createDenPromptStore } from './den-host-prompt-store.mjs'
import { admitLocalDeskBrowser, denDeskLocalWebOrigin, hasLocalDeskRequestProof, isLocalDeskRequest } from './den-host-local-origin.mjs'

export const DEN_PROMPT_ROUTE = '/api/koishi-desk/prompt-library'
const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin' }
const reply = status => new Response(null, { status, headers })
const failed = code => Object.assign(Error(code), { code })
async function readMutation(request, signal) {
  if (request.headers.has('content-encoding') || !/^application\/json(?:\s*;\s*charset=utf-8)?$/iu.test(request.headers.get('content-type') ?? '')) throw failed('media')
  const size = request.headers.get('content-length'), declared = size === null ? null : Number(size)
  if (size !== null && (!/^\d+$/u.test(size) || !Number.isSafeInteger(declared))) throw failed('invalid')
  if (!request.body) throw failed('invalid')
  const reader = request.body.getReader(), decoder = new TextDecoder('utf-8', { fatal: true })
  // Release a pending read on abort; the DSH bridge closes the unread native
  // upload after sending the error response. Cancelling here destroys its socket.
  const release = () => { try { reader.releaseLock() } catch {} }
  signal.addEventListener('abort', release, { once: true })
  const chunks = []; let bytes = 0
  try {
    for (;;) {
      signal.throwIfAborted()
      const { value, done } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (!Number.isSafeInteger(bytes) || (declared !== null && bytes > declared)) throw failed('invalid')
      const text = decoder.decode(value, { stream: true })
      if (text) chunks.push(text)
    }
    signal.throwIfAborted()
    if (declared !== null && bytes !== declared) throw failed('invalid')
    chunks.push(decoder.decode())
    const data = JSON.parse(chunks.join(''))
    if (!data || Object.keys(data).length !== 2 || !Object.hasOwn(data, 'op') || !Object.hasOwn(data, 'item')) throw failed('invalid')
    return data
  } catch { signal.throwIfAborted(); throw failed('invalid') }
  finally { signal.removeEventListener('abort', release); release() }
}

function listResponse({ items, skipped }, signal) {
  const encoder = new TextEncoder()
  let index = 0, text = '[', offset = 0
  const body = new ReadableStream({
    pull(controller) {
      // The carrier also checks disconnect and waits for socket drain. End
      // production rather than asking it to discard the rest of the library.
      if (signal.aborted) { controller.close(); return }
      if (offset === text.length) {
        if (index < items.length) {
          text = (index ? ',' : '') + JSON.stringify(items[index++]); offset = 0
        } else {
          controller.enqueue(encoder.encode(']')); controller.close(); return
        }
      }
      // encodeInto does not split a UTF-8 character or consume half of a
      // surrogate pair; the buffer bounds transport chunks, not record length.
      const bytes = new Uint8Array(Math.min(64 * 1024, (text.length - offset) * 3))
      const { read, written } = encoder.encodeInto(text.slice(offset), bytes)
      offset += read
      controller.enqueue(bytes.subarray(0, written))
    },
  })
  return new Response(body, { headers: { ...headers, 'Content-Type': 'application/json',
    ...(skipped && { 'X-Koishi-Desk-Prompts-Skipped': String(skipped) }) } })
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
      const signals = [request.signal, life.signal, peer.signal]
      if (method === 'GET') {
        const signal = AbortSignal.any(signals)
        signal.throwIfAborted()
        return listResponse(store.snapshot(signal), signal)
      }
      const signal = AbortSignal.any([...signals, AbortSignal.timeout(15000)])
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
  // Keep the read-only GET buffered and bound writes while streaming. RC.1
  // selects the mode for each exact route before consuming the native body.
  const offList = connection.fetch.register({ path: DEN_PROMPT_ROUTE, methods: ['GET'], requestBody: 'buffered', fetch: handle('GET', DEN_PROMPT_ROUTE) })
  let offMutation
  try { offMutation = connection.fetch.register({ path: mutationPath, methods: ['POST'], requestBody: 'streaming', fetch: handle('POST', mutationPath) }) }
  catch (err) { life.abort(); void offList(); throw err }
  let disposed
  return () => { if (!life.signal.aborted) { life.abort(); disposed = Promise.all([offList(), offMutation()]) }; return disposed }
}
