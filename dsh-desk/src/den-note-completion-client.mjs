const SYNTAX = new Set(['prose', 'inline-math', 'block-math', 'inline-code', 'code', 'yaml'])

function untilAbort(work, signal) {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
    Promise.resolve(work).then(resolve, reject).finally(() => signal.removeEventListener('abort', abort))
    if (signal.aborted) abort()
  })
}

// Match the Web carrier's document-relative API paths. Resolve once against
// this document and refuse a different origin, even if a base URL is present.
export function createDenNoteCompletionClient(win, { timeoutMs = 62_000 } = {}) {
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
  let disposed = false, active = new AbortController()
  return {
    ready: () => !!endpoint && !!active,
    key: () => active,
    setEnabled(enabled) {
      if (disposed || enabled === !!active) return
      const previous = active
      active = enabled ? new AbortController() : null
      previous?.abort()
    },
    dispose() { disposed = true; active?.abort(); active = null },
    async request(prefix, callerSignal, syntax = 'prose') {
      if (!endpoint || !active) throw failure('notConfigured')
      if (typeof prefix !== 'string' || !prefix.trim() || prefix.length > 2000 || !prefix.isWellFormed()) throw failure('invalidContext')
      if (!SYNTAX.has(syntax)) throw failure('invalidContext')
      const signals = [active.signal, AbortSignal.timeout(timeoutMs)]
      if (callerSignal) signals.push(callerSignal)
      const signal = AbortSignal.any(signals)
      signal.throwIfAborted()
      const admission = AbortSignal.any([signal, AbortSignal.timeout(5000)])
      const status = await untilAbort(win.fetch(endpoint.href + '/status', { ...common, method: 'GET', signal: admission }), admission)
      signal.throwIfAborted()
      if (status.status === 404) throw failure('notConfigured')
      if (status.status !== 204) throw failure('unavailable')
      const generation = status.headers.get('X-Koishi-Note-Completion')
      if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/u.test(generation ?? '')) throw failure('unavailable')
      const reply = await untilAbort(win.fetch(endpoint.href, { ...common, method: 'POST', signal,
        headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-Koishi-Note-Completion': generation, 'X-Koishi-Completion-Context': syntax }, body: prefix }), signal)
      signal.throwIfAborted()
      if (reply.status === 204) return ''
      if (reply.status === 404) throw failure('notConfigured')
      const result = reply.headers.get('X-Koishi-Completion-Status')
      if (reply.status === 429) throw failure(result === 'provider-rate-limited' ? 'providerRateLimited' : result === 'provider-quota' ? 'providerQuota' : 'busy')
      if (reply.status === 504) throw failure('timeout')
      if (reply.status === 502 && result === 'no-text-budget') throw failure('noTextBudget')
      if (reply.status === 503 && result === 'adapter-stalled') throw failure('adapterStalled')
      if (reply.status === 422 && result === 'context-limit') throw failure('contextLimit')
      if (reply.status !== 200 || !/^text\/plain(?:;|$)/iu.test(reply.headers.get('content-type') ?? '') || !reply.body) throw failure('unavailable')
      const reader = reply.body.getReader(), decoder = new TextDecoder('utf-8', { fatal: true })
      let length = 0, text = '', drained = false
      try {
        for (;;) {
          const { value, done } = await untilAbort(reader.read(), signal)
          signal.throwIfAborted()
          if (done) { drained = true; break }
          length += value.byteLength
          if (length > 4096) throw failure('invalidReply')
          text += decoder.decode(value, { stream: true })
        }
        text += decoder.decode()
        return result === 'output-limited' ? { text, limited: true } : text
      } finally {
        if (!drained) void reader.cancel().catch(() => {})
        try { reader.releaseLock() } catch {}
      }
    },
  }
}
