// Native guest setup is adapted from dsh-dots (MIT); the Desktop bridge owns
// the lease, sandbox, partition, navigation policy and approved popup events.
// Temporary PDF diagnosis: only static built-in resource identifiers and error
// categories leave this function. Never forward console text or URL query data.
export function pdfInternalDiagnostic(event, failedLoad = false) {
  try {
    const e = event?.details ?? event
    if (!e || (!failedLoad && ![2, 3, 'warning', 'error'].includes(e.level))) return null
    const u = new URL(failedLoad ? e.validatedURL : e.sourceId)
    if (u.username || u.password || u.port) return null
    if (!(u.protocol === 'chrome:' && u.host === 'resources') &&
        !(u.protocol === 'chrome-extension:' && u.host === 'mhjfbmdgcfjbbpaeojofohoefgiehjai')) return null
    if (!/^\/[a-zA-Z0-9_./-]{1,160}$/.test(u.pathname)) return null
    const kinds = ['ERR_BLOCKED_BY_CLIENT', 'ERR_ACCESS_DENIED', 'ERR_FILE_NOT_FOUND',
      'ERR_UNKNOWN_URL_SCHEME', 'ERR_FAILED', 'ReferenceError', 'TypeError', 'SyntaxError']
    const kind = failedLoad ? (e.errorCode === -20 ? 'ERR_BLOCKED_BY_CLIENT' : 'LOAD_ERROR')
      : kinds.find(value => typeof e.message === 'string' && e.message.includes(value)) ?? 'COMPONENT_ERROR'
    const line = e.lineNumber ?? e.line
    const suffix = Number.isInteger(line) && line > 0 && line < 2000000 ? ':' + line : ''
    return 'PDF: ' + kind + ' ' + u.protocol + '//' + u.host + u.pathname + suffix
  } catch { return null }
}

export function nativeLoadFailureName(error) {
  const names = ['ERR_BLOCKED_BY_CLIENT', 'ERR_ABORTED', 'ERR_ACCESS_DENIED', 'ERR_NAME_NOT_RESOLVED',
    'ERR_CONNECTION_REFUSED', 'ERR_CONNECTION_CLOSED', 'ERR_CONNECTION_RESET', 'ERR_CONNECTION_TIMED_OUT',
    'ERR_TIMED_OUT', 'ERR_NETWORK_CHANGED', 'ERR_INTERNET_DISCONNECTED', 'ERR_CERT_AUTHORITY_INVALID',
    'ERR_CERT_DATE_INVALID', 'ERR_SSL_PROTOCOL_ERROR', 'ERR_HTTP_RESPONSE_CODE_FAILURE',
    'ERR_INVALID_RESPONSE', 'ERR_TOO_MANY_REDIRECTS', 'ERR_EMPTY_RESPONSE', 'ERR_FAILED']
  return names.find(value => error?.code === value ||
    (typeof error?.message === 'string' && error.message.startsWith(value))) ?? null
}

export function nativeGuestAttributes(reservation) {
  // Match the installed official carrier's keyboard routing marker. It is not
  // authority: native acquire/attach still validate lease, owner and partition.
  return Object.freeze({
    'data-sidebar-browser-frame': 'webview',
    name: reservation.lease,
    partition: reservation.partition,
    allowpopups: '',
    src: 'about:blank#' + reservation.lease,
  })
}

// Electron forwards these as DOM events from the owned guest. A displayed
// address (getURL/title/stop), a provisional URL, or an iframe load is not
// proof of a successful top-level navigation.
export function observeNativeWebCommits(guest, onCommitted) {
  let candidate = null
  let finished = false
  const originOf = value => {
    try { const u = new URL(value); return ['https:', 'http:'].includes(u.protocol) ? u.origin : null }
    catch { return null }
  }
  const reset = () => { candidate = null; finished = false }
  const report = () => {
    if (!candidate) return
    try {
      // The native address may already have changed by the time the renderer
      // receives this event. Never attach a stale event to that other page.
      if (guest.getURL() === candidate) onCommitted(candidate)
    } catch { /* Guest disposal can race queued browser notifications. */ }
  }
  const listeners = {
    'did-start-navigation': event => { if (event.isMainFrame === true && !event.isInPlace) reset() },
    'did-navigate': event => {
      reset()
      const code = event.httpResponseCode
      if (Number.isInteger(code) && code >= 200 && code < 300 && originOf(event.url)) candidate = event.url
    },
    'did-finish-load': () => { finished = true; report() },
    'did-navigate-in-page': event => {
      if (event.isMainFrame !== true || !candidate || originOf(event.url) !== originOf(candidate)) return
      candidate = event.url
      if (finished) report()
    },
    'did-fail-load': event => {
      if (event.isMainFrame === true && (event.errorCode !== -3 || candidate === event.validatedURL)) reset()
    },
    'render-process-gone': reset,
  }
  for (const [event, listener] of Object.entries(listeners)) guest.addEventListener(event, listener)
  return () => { for (const [event, listener] of Object.entries(listeners)) guest.removeEventListener(event, listener); reset() }
}

export function createWebCarrier(host, handlers, environment = globalThis) {
  const bridge = environment.dshDesktop?.browser
  if (!bridge || typeof bridge.acquire !== 'function' || typeof bridge.release !== 'function') {
    return createIframeCarrier(host, handlers, environment)
  }
  let disposed = false
  let guest
  let lease
  let disposePromise
  let unsubscribe = () => {}
  let stopCommits = () => {}
  let readySettled = false
  let resolveReady
  let rejectReady
  const ready = new Promise((resolve, reject) => { resolveReady = resolve; rejectReady = reject })
  const reject = code => {
    if (readySettled) return
    readySettled = true
    const error = new Error(code)
    error.code = code
    rejectReady(error)
  }
  const state = change => { if (!disposed) handlers.onState(change) }
  const pdfErrors = new Set()
  const diagnose = (event, failedLoad = false) => {
    const result = pdfInternalDiagnostic(event, failedLoad)
    if (result && pdfErrors.size < 4) {
      pdfErrors.add(result)
      const diagnostic = [...pdfErrors].join(' · ')
      state({ error: diagnostic, nativeDiagnostic: diagnostic })
    }
  }
  const observe = () => {
    if (!guest || disposed) return
    try {
      state({ url: guest.getURL(), title: guest.getTitle(), canGoBack: guest.canGoBack(), canGoForward: guest.canGoForward() })
    } catch { /* Guest methods are unavailable before the first dom-ready. */ }
  }
  const timeout = setTimeout(() => reject('nativeUnavailable'), 20000)
  const navigateNow = async url => {
    if (disposed || !guest || !url) return
    const parsed = new URL(url)
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) throw new Error('invalidUrl')
    state({ loading: true, error: null })
    try { await guest.loadURL(parsed.href) }
    catch (error) {
      const name = nativeLoadFailureName(error)
      if (name) state({ loading: false, error: 'loadFailed', nativeDiagnostic: 'NATIVE: ' + name })
      throw error
    }
  }
  const boot = (async () => {
    try {
      // Keep the old personal scope to reuse process-local website storage;
      // this does not inspect cookies or promise persistence across app restarts.
      const reservation = await bridge.acquire('dsh-dots:personal-browser')
      if (disposed) { await bridge.release(reservation.lease); reject('unavailable'); return }
      lease = reservation.lease
      guest = environment.document.createElement('webview')
      guest.className = 'kw-webview'
      if (typeof handlers.onCommitted === 'function') stopCommits = observeNativeWebCommits(guest, url => {
        if (!disposed) handlers.onCommitted(url)
      })
      for (const [name, value] of Object.entries(nativeGuestAttributes(reservation))) guest.setAttribute(name, value)
      guest.addEventListener('dom-ready', () => {
        if (disposed || readySettled) return
        readySettled = true
        clearTimeout(timeout)
        resolveReady()
        if (handlers.initialUrl) void navigateNow(handlers.initialUrl).catch(() => state({ loading: false, error: 'loadFailed' }))
        else state({ loading: false, error: null })
      })
      guest.addEventListener('did-start-loading', () => state({ loading: true, error: null }))
      guest.addEventListener('did-stop-loading', () => {
        observe(); state({ loading: false, ...(pdfErrors.size ? { error: [...pdfErrors].join(' · ') } : {}) })
      })
      guest.addEventListener('did-start-navigation', event => {
        if (event.isMainFrame && !event.isInPlace) pdfErrors.clear()
      })
      guest.addEventListener('console-message', event => diagnose(event))
      guest.addEventListener('did-navigate', observe)
      guest.addEventListener('did-navigate-in-page', event => { if (event.isMainFrame !== false) observe() })
      guest.addEventListener('page-title-updated', observe)
      guest.addEventListener('page-favicon-updated', event => state({ favicons: event.favicons }))
      guest.addEventListener('did-fail-load', event => {
        diagnose(event, true)
        if (event.isMainFrame && event.errorCode !== -3) state({ loading: false, error: 'loadFailed',
          ...(pdfInternalDiagnostic(event, true) ? { nativeDiagnostic: pdfInternalDiagnostic(event, true) }
            : Number.isInteger(event.errorCode) ? { nativeDiagnostic: 'NATIVE: ' + event.errorCode } : {}) })
      })
      guest.addEventListener('render-process-gone', () => state({ loading: false, error: 'rendererStopped' }))
      if (typeof bridge.onOpenRequested === 'function') unsubscribe = bridge.onOpenRequested(lease, url => {
        if (!disposed) handlers.onOpen(url)
      })
      host.append(guest)
    } catch { clearTimeout(timeout); reject('nativeUnavailable') }
  })()
  return {
    ready,
    async navigate(url) { await ready; if (!disposed) await navigateNow(url) },
    async reload() { await ready; if (!disposed) { state({ error: null }); guest.reload() } },
    async back() { await ready; if (!disposed && guest.canGoBack()) guest.goBack() },
    async forward() { await ready; if (!disposed && guest.canGoForward()) guest.goForward() },
    dispose() {
      if (disposePromise) return disposePromise
      disposed = true
      clearTimeout(timeout)
      reject('unavailable')
      unsubscribe()
      stopCommits()
      guest?.remove()
      disposePromise = (async () => {
        await boot.catch(() => {})
        if (lease) {
          const retired = lease
          lease = undefined
          await bridge.release(retired)
        }
      })()
      return disposePromise
    },
  }
}

function createIframeCarrier(host, handlers, environment) {
  let disposed = false
  let currentUrl = handlers.initialUrl || 'about:blank'
  const frame = environment.document.createElement('iframe')
  frame.className = 'kw-iframe'
  frame.setAttribute('title', 'Web')
  frame.setAttribute('referrerpolicy', 'no-referrer')
  frame.setAttribute('sandbox', 'allow-scripts allow-forms allow-same-origin allow-popups allow-popups-to-escape-sandbox')
  frame.addEventListener('load', () => { if (!disposed) handlers.onState({ loading: false, canGoBack: false, canGoForward: false }) })
  frame.addEventListener('error', () => { if (!disposed) handlers.onState({ loading: false, error: 'loadFailed' }) })
  frame.src = currentUrl
  host.append(frame)
  return {
    ready: Promise.resolve(),
    async navigate(url) { if (!disposed) { currentUrl = url; frame.src = currentUrl; handlers.onState({ loading: true, error: null }) } },
    async reload() { if (!disposed) { frame.src = currentUrl; handlers.onState({ loading: true, error: null }) } },
    async back() {},
    async forward() {},
    async dispose() { if (disposed) return; disposed = true; frame.remove() },
  }
}
