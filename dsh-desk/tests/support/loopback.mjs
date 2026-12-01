import { createServer } from 'node:http'
import { once } from 'node:events'
import { installDenDeskLocalOrigin } from '../../src/den-host-local-origin.mjs'

// Exercise the Host middleware in isolation. A loopback server supplies a real
// IncomingMessage; the route double supplies its own body stream and signal.
// No Desktop runtime, preload, credentials, or app fixture is required.
export async function runAtLoopback(request, runRoute) {
  const url = new URL(request.url)
  const server = createServer()
  const listening = once(server, 'listening')
  server.listen(0, '127.0.0.1')
  await listening
  try {
    const address = new URL(`http://127.0.0.1:${server.address().port}`)
    let result, failure
    installDenDeskLocalOrigin({ on(event, dispatch) {
      if (event !== 'connection/request') throw Error('Unexpected Host event')
      server.on('request', async (incoming, outgoing) => {
        try {
          await dispatch(incoming, outgoing, async () => {
            result = await runRoute(request)
            outgoing.writeHead(204).end()
          })
        } catch (error) { failure = error; outgoing.destroy() }
      })
    } }, address, [url.pathname])
    const response = await fetch(new URL(url.pathname + url.search, address), {
      method: request.method, redirect: 'error', headers: { connection: 'close' }, signal: AbortSignal.timeout(5000),
    }).catch(error => { throw failure ?? error })
    if (!result) throw Error(`Synthetic request failed: ${response.status}`)
    return result
  } finally {
    server.closeAllConnections()
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
  }
}
