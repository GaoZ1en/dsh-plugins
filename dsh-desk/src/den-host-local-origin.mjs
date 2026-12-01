import { AsyncLocalStorage } from 'node:async_hooks'
import { IncomingMessage } from 'node:http'
import { isIPv4, Socket } from 'node:net'

// Used by Host features restricted to the authenticated local browser owner.
export function denIsLoopbackOrigin(origin) {
  try {
    const { hostname, protocol } = new URL(origin)
    return (protocol === 'http:' || protocol === 'https:') && ['127.0.0.1', '[::1]', 'localhost'].includes(hostname)
  } catch { return false }
}

const localDeskRequest = new AsyncLocalStorage()

const authoritySyntax = /^(?:127\.0\.0\.1|localhost|\[::1\])(?::[0-9]{1,5})?$/iu
const proxyHeaders = ['forwarded', 'x-forwarded-for', 'x-forwarded-host', 'x-forwarded-port', 'x-forwarded-proto', 'x-real-ip']
const header = (request, name) => request.headers instanceof Headers ? request.headers.get(name) ?? undefined : request.headers?.[name]
const loopbackAddress = address => {
  if (address === '::1') return true
  const ipv4 = address?.startsWith('::ffff:') ? address.slice(7) : address
  return typeof ipv4 === 'string' && isIPv4(ipv4) && ipv4.startsWith('127.')
}
export function denDeskLocalWebOrigin(webServer) {
  try {
    const origin = new URL(webServer.getOrigin())
    if (denIsLoopbackOrigin(origin.href) && authoritySyntax.test(origin.host) &&
      !origin.username && !origin.password && origin.pathname === '/' && !origin.search && !origin.hash) return origin
  } catch {}
}

// Only the real native HTTP hop establishes socket locality. Forwarding
// headers are never evidence of a local caller. A local reverse proxy which
// rewrites the authority and replays a valid local browser credential cannot
// be distinguished from the genuine local owner by this Host transport.
export function isLocalDeskSocket(request, webOrigin) {
  if (!(request instanceof IncomingMessage) || !(request.socket instanceof Socket)) return false
  const { remoteAddress, localAddress, localPort } = request.socket
  return loopbackAddress(remoteAddress) && loopbackAddress(localAddress) &&
    localPort === Number(webOrigin.port || (webOrigin.protocol === 'https:' ? 443 : 80))
}

// Host/Origin and browser metadata narrow the signed-cookie audience and
// protect the browser from cross-site requests; none are a proof of socket locality.
export function isLocalDeskRequest(request, webOrigin, { requireOriginForPost = false } = {}) {
  const authority = header(request, 'host'), origin = header(request, 'origin'), site = header(request, 'sec-fetch-site')
  if (typeof authority !== 'string' || !authoritySyntax.test(authority) || proxyHeaders.some(name => header(request, name) !== undefined)) return false
  try {
    const local = new URL(`${webOrigin.protocol}//${authority}`)
    if (local.port !== webOrigin.port || (site !== undefined && site !== 'same-origin')) return false
    // Desktop's trusted app proxy strips both browser markers; ordinary
    // browser POSTs that do carry fetch metadata must supply same Origin.
    if (requireOriginForPost && request.method === 'POST' && origin === undefined) return site === undefined
    return origin === undefined || origin === local.origin
  } catch { return false }
}

export function admitLocalDeskBrowser(connection, request) {
  const { peer, rejection } = connection.admit(request)
  if (rejection !== undefined) return { rejection }
  if (!peer || peer !== connection.browserPeer || peer.principal?.kind !== 'owner' || peer.signal.aborted) return { rejection: 403 }
  return { peer }
}

// rc.5 connection/request is the official authenticated /api waterfall. Do
// not install another native route ahead of it, which would bypass the Host's
// other connection middleware. Only Desk's exact private routes are gated.
export function installDenDeskLocalOrigin(ctx, webOrigin, paths) {
  if (typeof ctx?.on !== 'function' || !webOrigin) return undefined
  const owned = new Set(paths)
  return ctx.on('connection/request', async (request, response, next) => {
    let url
    try { url = new URL(request.url, 'http://dsh.internal') } catch {}
    if (!owned.has(url?.pathname)) return next()
    if (!isLocalDeskSocket(request, webOrigin) || !isLocalDeskRequest(request, webOrigin)) {
      response.writeHead(403, { 'cache-control': 'no-store' })
      response.end()
      return
    }
    // The stock bridge drops the Socket when it builds Request. Carry only
    // the native route/method proof during the lifetime of that bridge call.
    const proof = { method: request.method, target: url.href, live: true }
    try { return await localDeskRequest.run(proof, next) } finally { proof.live = false }
  })
}

export function hasLocalDeskRequestProof(request) {
  const proof = localDeskRequest.getStore()
  return proof?.live === true && proof.method === request.method && proof.target === request.url
}
