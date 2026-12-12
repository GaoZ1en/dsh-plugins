// The browser and macOS proxy both require authenticated, same-origin requests.
// Broadcast invalidations only, never text, permissions, IDs or workspace paths.
function localEndpoint(win) {
  try {
    const url = new URL('api/koishi-desk/memory', win.document.baseURI)
    const desktop = url.protocol === 'dsh-app:' && url.host === 'app'
    const loopback = /^https?:$/u.test(url.protocol) && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
    if ((desktop || loopback) && url.protocol === win.location.protocol && url.host === win.location.host &&
        !url.username && !url.password && url.pathname === '/api/koishi-desk/memory' && typeof win.fetch === 'function') return url.href
  } catch {}
}

function resourceKey(input) {
  if (!input) return ''
  if (input.sessionId) return `mode:${input.sessionId}`
  if (input.scope) return `list:${input.scope}:${input.projectId ?? ''}`
  return 'settings'
}

export function createMemoryClient(win) {
  const url = localEndpoint(win), life = new AbortController(), listeners = new Map(), pending = new Map()
  const notify = key => {
    for (const [fn, resource] of listeners) if (!key || !resource || resource === key) fn()
  }
  const refresh = () => notify()
  let channel
  if (url) {
    win.addEventListener?.('focus', refresh)
    try {
      channel = new win.BroadcastChannel('koishi.desk.memory.changed.v1')
      channel.onmessage = refresh
    } catch {}
  }
  const fail = code => { throw Object.assign(Error(code), { code }) }
  async function send(input, caller) {
    if (!url || life.signal.aborted || caller?.aborted) fail('unavailable')
    const signal = AbortSignal.any([life.signal, AbortSignal.timeout(10000), ...(caller ? [caller] : [])])
    let res, data
    try {
      res = await win.fetch(url, { method: 'POST', cache: 'no-store', redirect: 'error', mode: 'same-origin',
        credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Koishi-Desk-Memory': '1' },
        body: JSON.stringify(input), signal })
      if (res.status === 200 && /^application\/json(?:;|$)/iu.test(res.headers.get('content-type') ?? '')) data = await res.json()
      signal.throwIfAborted()
    } catch { fail('unavailable') }
    if (!data) fail(({ 400: 'invalid', 403: 'denied', 409: 'conflict', 413: 'limit', 423: 'locked', 503: 'storage' })[res.status] ?? 'unavailable')
    return data
  }
  return {
    subscribe(fn, query) { listeners.set(fn, resourceKey(query)); return () => listeners.delete(fn) },
    async request(input, caller) {
      const key = resourceKey(input)
      if (caller?.aborted) fail('unavailable')
      if (!['setMode', 'setDefault', 'add', 'update', 'remove'].includes(input.action)) {
        if (pending.has(key)) await pending.get(key).catch(() => {})
        return send(input, caller)
      }
      // Once dispatched, mutations belong to the client, not a short-lived
      // board. A new instance's first read waits for the result, even on error.
      if (pending.has(key)) fail('conflict')
      const promise = send(input)
      pending.set(key, promise)
      try { return await promise } finally {
        pending.delete(key)
        if (!life.signal.aborted) {
          try { channel?.postMessage(1) } catch {}
          queueMicrotask(() => notify(key))
        }
      }
    },
    dispose() {
      life.abort(); listeners.clear()
      if (url) win.removeEventListener?.('focus', refresh)
      channel?.close()
    },
  }
}

// A read-only verification of the same owner-only connection used by the UI.
// Do not expose any names, directories, text, counts or actual policy choices.
export function registerMemoryHealth(ctx, client) {
  ctx.inject?.(['cordisInspect'], scope => {
    scope.effect(() => scope.cordisInspect.register({
      manifest: { id: 'KoishiDeskMemory', description: 'Desk memory connection health only.', methods: [{
        name: 'check', description: 'Check availability of the local memory controls without reading any memory.',
        inputSchema: { type: 'object', properties: {}, additionalProperties: false },
        outputSchema: { type: 'object', properties: { available: { type: 'boolean' } }, required: ['available'], additionalProperties: false },
      }] },
      async query(method, input, { signal }) {
        if (method !== 'check' || (input !== undefined && (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length))) throw Error('Invalid query')
        try {
          const data = await client.request({ action: 'settings' }, signal)
          return { available: Array.isArray(data.projects) && ['off', 'read', 'on', 'project'].includes(data.defaultMode) }
        } catch { return { available: false } }
      },
    }))
  })
}
