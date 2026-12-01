// Match the Web carrier's document-relative API paths. Resolve once against
// this document and refuse a different origin, even if a base URL is present.
export function createDenNoteCompletionClient(win) {
  let endpoint
  try {
    const url = new URL('api/koishi-desk/note-completion', win.document.baseURI)
    const local = /^https?:$/u.test(url.protocol) && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
    // WHATWG URL can report the opaque string `null` for a custom scheme;
    // compare its actual host/protocol rather than accepting two null origins.
    const desktop = url.protocol === 'dsh-app:' && url.host === 'app'
    if ((local || desktop) && url.protocol === win.location.protocol && url.host === win.location.host &&
        !url.username && !url.password && typeof win.fetch === 'function') endpoint = url
  } catch {}
  const common = { mode: 'same-origin', credentials: 'same-origin', redirect: 'error', cache: 'no-store' }
  const failure = code => Object.assign(Error('Note completion is unavailable'), { code })
  let disposed = false
  const active = new AbortController()
  return {
    ready: () => !!endpoint && !disposed,
    dispose() { disposed = true; active.abort() },
    async request(prefix, callerSignal) {
      if (!endpoint || disposed) throw failure('notConfigured')
      if (typeof prefix !== 'string' || !prefix.trim() || prefix.length > 2000 || !prefix.isWellFormed()) throw failure('invalidContext')
      const signals = [active.signal, AbortSignal.timeout(18_000)]
      if (callerSignal) signals.push(callerSignal)
      const signal = AbortSignal.any(signals)
      signal.throwIfAborted()
      const status = await win.fetch(endpoint.href + '/status', { ...common, method: 'GET', signal })
      signal.throwIfAborted()
      if (status.status === 404) throw failure('notConfigured')
      if (status.status !== 204) throw failure('unavailable')
      const generation = status.headers.get('X-Koishi-Note-Completion')
      if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/u.test(generation ?? '')) throw failure('unavailable')
      const reply = await win.fetch(endpoint.href, { ...common, method: 'POST', signal,
        headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-Koishi-Note-Completion': generation }, body: prefix })
      signal.throwIfAborted()
      if (reply.status === 204) return ''
      if (reply.status === 404) throw failure('notConfigured')
      if (reply.status === 429) throw failure('busy')
      if (reply.status === 504) throw failure('timeout')
      if (reply.status === 502 && reply.headers.get('X-Koishi-Completion-Status') === 'no-text-budget') throw failure('noTextBudget')
      if (reply.status !== 200 || !/^text\/plain(?:;|$)/iu.test(reply.headers.get('content-type') ?? '') || !reply.body) throw failure('unavailable')
      const reader = reply.body.getReader(), decoder = new TextDecoder('utf-8', { fatal: true })
      let length = 0, text = '', drained = false
      try {
        for (;;) {
          const { value, done } = await reader.read()
          signal.throwIfAborted()
          if (done) { drained = true; break }
          length += value.byteLength
          if (length > 4096) throw failure('invalidReply')
          text += decoder.decode(value, { stream: true })
        }
        return text + decoder.decode()
      } finally {
        if (!drained) void reader.cancel().catch(() => {})
        reader.releaseLock()
      }
    },
  }
}
