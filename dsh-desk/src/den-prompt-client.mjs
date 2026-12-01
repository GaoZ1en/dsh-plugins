import { validateDenPromptItem } from './den-prompt-model.mjs'

// Fixed, document-local DSH endpoint only. No clipboard, network fallback,
// origin storage, credentials in URLs, arbitrary base URL or redirect handling.
export function createDenPromptClient(win = globalThis) {
  let endpoint
  try {
    const url = new URL('api/koishi-desk/prompt-library', win.document.baseURI)
    const desktop = url.protocol === 'dsh-app:' && url.host === 'app'
    const local = /^https?:$/u.test(url.protocol) && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
    if ((desktop || local) && !url.username && !url.password && url.protocol === win.location.protocol && url.host === win.location.host &&
        url.pathname === '/api/koishi-desk/prompt-library' && typeof win.fetch === 'function') endpoint = url.href
  } catch {}
  const life = new AbortController()
  const fail = code => Object.assign(Error(code), { code })
  async function call(op, item, callerSignal) {
    if (!endpoint || life.signal.aborted) throw fail('unavailable')
    let body
    if (op !== 'list') {
      try {
        const value = op === 'save' ? validateDenPromptItem(item) : { id: item.id, rev: item.rev }
        body = JSON.stringify({ op, item: value })
      } catch { throw fail('invalid') }
    }
    const signal = AbortSignal.any([life.signal, AbortSignal.timeout(16000), ...(callerSignal ? [callerSignal] : [])])
    let res
    try {
      res = await win.fetch(body ? endpoint + '/mutate' : endpoint, { method: body ? 'POST' : 'GET', mode: 'same-origin', credentials: 'same-origin',
        redirect: 'error', cache: 'no-store', signal, headers: { 'X-Koishi-Desk-Prompts': '1', ...(body && { 'Content-Type': 'application/json' }) }, body })
      signal.throwIfAborted()
    } catch { throw fail('unavailable') }
    if (op !== 'list' && res.status === 204) return
    if (op !== 'list' || res.status !== 200 || !/^application\/json(?:;|$)/iu.test(res.headers.get('content-type') ?? '') || !res.body) {
      throw fail(({ 400: 'invalid', 409: 'conflict', 413: 'capacity', 423: 'read-only' })[res.status] ?? 'unavailable')
    }
    const reader = res.body.getReader(), decoder = new TextDecoder('utf-8', { fatal: true })
    let length = 0, text = '', done = false
    try {
      while (!done) {
        const chunk = await reader.read(); signal.throwIfAborted(); done = chunk.done
        if (done) break
        length += chunk.value.byteLength
        if (length > 4 * 1024 * 1024) throw fail('unavailable')
        text += decoder.decode(chunk.value, { stream: true })
      }
      const items = JSON.parse(text + decoder.decode())
      if (!Array.isArray(items) || items.length > 2048) throw fail('unavailable')
      const ids = new Set()
      const result = items.map(row => {
        const item = validateDenPromptItem(row)
        if (item.rev < 1 || ids.has(item.id)) throw fail('unavailable')
        ids.add(item.id); return item
      })
      const skipped = Number(res.headers.get('x-koishi-desk-prompts-skipped'))
      if (Number.isInteger(skipped) && skipped > 0 && skipped + result.length <= 2048) Object.defineProperty(result, 'skipped', { value: skipped })
      return result
    } catch { throw fail('unavailable') }
    finally { if (!done) void reader.cancel().catch(() => {}); reader.releaseLock() }
  }
  return { ready: () => !!endpoint && !life.signal.aborted, dispose: () => life.abort(), list: signal => call('list', undefined, signal),
    save: item => call('save', item), remove: item => call('remove', item), used: item => call('used', item) }
}
