import { createServer, request as httpRequest } from 'node:http'
import { installDenDeskLocalOrigin } from '../src/den-host-local-origin.mjs'

// Shape-only stand-in for unit doubles. The SDK integration signs, verifies,
// isolates and revokes credentials using DSH's actual authentication provider.
export const fixtureCookie = `dsh-auth-${'a'.repeat(43)}=v1.test.${'b'.repeat(43)}`

// Unit fixtures preserve the synthetic Fetch Request (body, AbortSignal,
// auth headers). A real ephemeral socket provides only the native-hop fact.
// The installed DSH bridge integration independently exercises the full handoff.
export async function withLocalDeskRequest(request, action) {
  const target = new URL(request.url)
  let handler, value, failure
  const server = createServer((incoming, response) => {
    Promise.resolve(handler(incoming, response, async () => {
      try { value = await action(request) } catch (err) { failure = err }
      response.writeHead(204); response.end()
    })).catch(err => { failure = err; response.destroy() })
  })
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve) })
  try {
    const origin = new URL(`http://127.0.0.1:${server.address().port}`)
    installDenDeskLocalOrigin({ on(name, listener) {
      if (name !== 'connection/request' || handler) throw Error('Unexpected test listener')
      handler = listener; return () => { handler = undefined }
    } }, origin, [target.pathname])
    await new Promise((resolve, reject) => {
      const req = httpRequest(new URL(target.pathname + target.search, origin), {
        method: request.method, agent: false,
      }, response => {
        response.on('error', reject); response.on('end', resolve); response.resume()
      })
      req.on('error', reject); req.end()
    })
    if (failure) throw failure
    if (!value) throw Error('Native test request did not reach the Fetch handler')
    return value
  } finally { await new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve())) }
}
