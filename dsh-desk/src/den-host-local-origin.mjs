// Used by Host features restricted to the authenticated local browser owner.
export function denIsLoopbackOrigin(origin) {
  try {
    const { hostname, protocol } = new URL(origin)
    return (protocol === 'http:' || protocol === 'https:') && ['127.0.0.1', '[::1]', 'localhost'].includes(hostname)
  } catch { return false }
}
