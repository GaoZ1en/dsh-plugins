export const WEB_PANEL = 'koishi-web'
export const WEB_STORAGE_KEY = 'koishi.web.pins.v1'
export const WEB_PREFERENCES_KEY = 'koishi.web.preferences.v1'
export const WEB_RESUME_KEY = 'koishi.web.resume.v1'
const WEB_RESUME_MAX = 512
const WEB_CARRIER_ID = /^web:[A-Za-z0-9:._-]{1,256}$/u
export const SEARCH_ENGINES = Object.freeze({ google: 'https://www.google.com/search', bing: 'https://www.bing.com/search', duckduckgo: 'https://duckduckgo.com/' })
export const DEFAULT_WEB_PREFERENCES = Object.freeze({ toolbarAutoHide: false, searchEngine: 'google' })

export function normalizeWebUrl(value, forbiddenOrigins = []) {
  if (typeof value !== 'string') throw new Error('invalidUrl')
  let input = value.trim()
  if (!input || input.length > 8192) throw new Error('invalidUrl')
  if (!/^[a-z][a-z\d+.-]*:/i.test(input) || /^[^\s/:?#]+:\d+(?:[/?#]|$)/.test(input)) input = 'https://' + input
  let url
  try { url = new URL(input) } catch { throw new Error('invalidUrl') }
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password) throw new Error('invalidUrl')
  if (forbiddenOrigins.includes(url.origin)) throw new Error('protectedUrl')
  return url.href
}

export function normalizeWebFavicon(value, pageUrl, forbiddenOrigins = []) {
  if (typeof value !== 'string' || !value.trim() || value.length > 8192) return null
  try { return normalizeWebUrl(new URL(value, pageUrl).href, forbiddenOrigins) } catch { return null }
}

export function resolveWebInput(value, engine = 'google', forbiddenOrigins = []) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 8192) throw new Error('invalidUrl')
  if (!Object.hasOwn(SEARCH_ENGINES, engine)) throw new Error('invalidSearchEngine')
  const input = value.trim()
  const searchOperator = /^(?:site|filetype|intitle|inurl|before|after):/i.test(input)
  const scheme = /^[a-z][a-z\d+.-]*:/i.test(input)
  const host = /^(?:localhost|\[[\da-f:.]+\]|[^\s/?#:@]+\.[^\s/?#:@]+)(?::\d+)?(?:[/?#]|$)/i.test(input)
  const hostPort = /^[^\s/:?#]+:\d+(?:[/?#]|$)/.test(input)
  const credentials = /^[^\s/?#]+@/.test(input)
  if (!searchOperator && (scheme || host || hostPort || credentials || input.startsWith('//'))) {
    return normalizeWebUrl(input.startsWith('//') ? 'https:' + input : input, forbiddenOrigins)
  }
  const url = new URL(SEARCH_ENGINES[engine])
  url.searchParams.set('q', input)
  return normalizeWebUrl(url.href, forbiddenOrigins)
}

export function loadWebPreferences(storage) {
  let raw
  try { raw = storage?.getItem(WEB_PREFERENCES_KEY) ?? null }
  catch { return { preferences: DEFAULT_WEB_PREFERENCES, error: 'storageFailed' } }
  if (raw === null) return { preferences: DEFAULT_WEB_PREFERENCES, error: null }
  try {
    const value = JSON.parse(raw)
    if (value.version !== 1 || typeof value.toolbarAutoHide !== 'boolean' || !Object.hasOwn(SEARCH_ENGINES, value.searchEngine)) throw Error()
    return { preferences: Object.freeze({ toolbarAutoHide: value.toolbarAutoHide, searchEngine: value.searchEngine }), error: null }
  } catch { return { preferences: DEFAULT_WEB_PREFERENCES, error: 'preferencesInvalid' } }
}

export function loadPinnedConfig(storage, forbiddenOrigins = []) {
  let raw
  try { raw = storage?.getItem(WEB_STORAGE_KEY) ?? null } catch { return { pins: [], error: 'storageFailed' } }
  if (raw === null) return { pins: [], error: null }
  try {
    const data = JSON.parse(raw)
    if (data.version !== 1 || data.initialized !== true || !Array.isArray(data.pinnedPages)) throw Error()
    const seen = new Set()
    const pins = data.pinnedPages.map(pin => {
      if (!pin || typeof pin.id !== 'string' || !pin.id.startsWith('web:') || seen.has(pin.id) || typeof pin.title !== 'string') throw Error()
      seen.add(pin.id)
      return { id: pin.id, title: pin.title.trim().slice(0, 160), startUrl: normalizeWebUrl(pin.startUrl, forbiddenOrigins) }
    })
    return { pins, error: null }
  } catch { return { pins: [], error: 'configInvalid' } }
}

// Persist a return address, not a browsing history. Query/fragment values can
// contain form contents or credentials, so they never enter this ledger.
const WEB_AUTH_ROUTE = /(?:^|[/.!#_;=-])(?:auth(?:enticate|entication)?|oauth\d?|oidc|saml|sso|cas|login|log-in|logout|log-out|signin|sign-in|signon|signup|sign-up|signout|sign-out|callback|mfa|2fa|verify|password|token|reset|recover(?:y)?|activate|activation|invite|invitation|magic-link)(?=$|[/.!#_;=-])/iu
const WEB_AUTH_PARAM = /(?:token|session|sso|credential|auth|signature|passwd|password|secret|jwt|saml|ticket|^code$|^state$|^sig$|^key$|^x-amz-|^x-goog-)/iu

export function resumableWebUrl(value, forbiddenOrigins = []) {
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value)) return null
  try {
    const url = new URL(normalizeWebUrl(value, forbiddenOrigins))
    const path = decodeURIComponent(url.pathname)
    // Repeated encoding is not a useful return address, and makes an auth
    // route or embedded credentials impossible to classify reliably.
    if (/%[0-9a-f]{2}/iu.test(path) || /[@\s\x00-\x1F]/u.test(path)) return null
    let fragment = url.hash
    try { fragment = decodeURIComponent(fragment) } catch { return null }
    if (WEB_AUTH_ROUTE.test(url.hostname) || WEB_AUTH_ROUTE.test(path) || WEB_AUTH_ROUTE.test(fragment)
      || /[A-Za-z0-9_-]{48,}|(?:^|[/.])eyJ[A-Za-z0-9_-]{8,}\./u.test(path)
      || [...url.searchParams.keys()].some(key => WEB_AUTH_PARAM.test(key))
      || /(?:^|[?&#])[^/?&#=]*(?:token|credential|auth|signature|password|secret|jwt|saml|ticket|state)[^/?&#=]*=/iu.test(fragment)) return null
    url.search = ''
    url.hash = ''
    return url.href
  } catch { return null }
}

function createWebResumeLedger(storage, forbiddenOrigins) {
  function read() {
    const raw = storage?.getItem(WEB_RESUME_KEY)
    if (raw == null) return new Map()
    if (typeof raw !== 'string' || raw.length > 5_000_000) return null
    const parsed = JSON.parse(raw)
    // Unknown formats are left alone instead of being overwritten on upgrade.
    if (parsed?.version !== 1 || !Array.isArray(parsed.pages)) return null
    return new Map(parsed.pages.slice(-WEB_RESUME_MAX).flatMap(pair => {
      if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== 'string' || !WEB_CARRIER_ID.test(pair[0])) return []
      const url = resumableWebUrl(pair[1], forbiddenOrigins)
      return url ? [[pair[0], url]] : []
    }))
  }
  function mutate(id, url) {
    if (typeof id !== 'string' || !WEB_CARRIER_ID.test(id)) return
    try {
      const pages = read()
      if (!pages || (url ? pages.get(id) === url : !pages.has(id))) return
      pages.delete(id)
      if (url) pages.set(id, url)
      storage?.setItem(WEB_RESUME_KEY, JSON.stringify({ version: 1, pages: [...pages].slice(-WEB_RESUME_MAX) }))
    } catch { /* An unavailable ledger must not block browser navigation. */ }
  }
  return {
    get(id) { try { return read()?.get(id) } catch { return undefined } },
    record(id, value) {
      const url = resumableWebUrl(value, forbiddenOrigins)
      if (url) mutate(id, url)
    },
    remove: id => mutate(id, null),
  }
}

export function createWebWorkspace(options) {
  const forbidden = options.forbiddenOrigins ?? []
  const initial = loadPinnedConfig(options.storage, forbidden)
  const initialPreferences = loadWebPreferences(options.storage)
  const resume = createWebResumeLedger(options.storage, forbidden)
  let preferences = initialPreferences.preferences
  const listeners = new Set()
  const records = new Map()
  const retiredCarriers = new WeakMap()
  function retireCarrier(carrier) {
    if (!retiredCarriers.has(carrier)) retiredCarriers.set(carrier, Promise.resolve().then(() => carrier.dispose()).catch(() => {}))
    return retiredCarriers.get(carrier)
  }
  let order = []
  let activeTabId = null
  let disposed = false
  let storageError = initial.error || initialPreferences.error
  let snapshot
  let sequence = 0
  const msg = code => options.message?.(code) ?? code
  const fail = code => { throw new Error(msg(code)) }
  const titleOf = url => { try { return new URL(url).hostname } catch { return options.newTitle ?? 'New page' } }
  const newId = () => 'web:' + (options.randomId?.() ?? `${Date.now().toString(36)}-${(++sequence).toString(36)}`)

  function makeRecord(pin, requested = false) {
    const position = resume.get(pin.id) || pin.startUrl || ''
    return {
      id: pin.id, title: pin.title || titleOf(position), customTitle: pin.title || '',
      url: position, startUrl: pin.startUrl || '', pinned: pin.pinned === true,
      requested, loading: false, error: null, canGoBack: false, canGoForward: false, favicon: null,
      host: null, carrier: null, opening: null,
    }
  }
  for (const pin of initial.pins) {
    const record = makeRecord({ ...pin, pinned: true })
    records.set(record.id, record)
    order.push(record.id)
  }
  function publish() {
    snapshot = Object.freeze({
      tabs: Object.freeze(order.map(id => {
        const r = records.get(id)
        return Object.freeze({ id: r.id, title: r.title, url: r.url, startUrl: r.startUrl, pinned: r.pinned,
          loading: r.loading, error: r.error, canGoBack: r.canGoBack, canGoForward: r.canGoForward, requested: r.requested, favicon: r.favicon })
      })),
      activeTabId, ready: !disposed, preferences, pinCatalogReady: !initial.error && Boolean(options.storage),
      storageError: storageError ? msg(storageError) : null,
    })
    for (const fn of [...listeners]) fn()
  }
  function persist(pins) {
    // An unreadable pin catalog is not an empty one. Keep the original bytes
    // intact until a fresh activation can read them.
    if (initial.error) fail(initial.error)
    try {
      options.storage?.setItem(WEB_STORAGE_KEY, JSON.stringify({ version: 1, initialized: true, pinnedPages: pins }))
      if (!options.storage) throw Error()
      storageError = null
    } catch { storageError = 'storageFailed'; publish(); fail('storageFailed') }
  }
  function setPreferences(change) {
    if (disposed) fail('unavailable')
    const next = Object.freeze({ ...preferences, ...change })
    try {
      if (!options.storage) throw Error()
      options.storage.setItem(WEB_PREFERENCES_KEY, JSON.stringify({ version: 1, ...next }))
    } catch { storageError = 'storageFailed'; publish(); fail('storageFailed') }
    preferences = next
    storageError = null
    publish()
  }
  function userTarget(input) {
    try { return resolveWebInput(input, preferences.searchEngine, forbidden) } catch (error) { fail(error.message) }
  }
  function pinnedRecords() {
    return order.map(id => records.get(id)).filter(r => r.pinned).map(r => ({ id: r.id, title: r.customTitle || r.title, startUrl: r.startUrl }))
  }
  function recordOf(id) {
    if (disposed) fail('unavailable')
    const r = records.get(id)
    if (!r) fail('missingPage')
    return r
  }
  function validUrl(url) {
    try { return normalizeWebUrl(url, forbidden) } catch (error) { fail(error.message) }
  }
  function patch(r, change) {
    if (disposed || records.get(r.id) !== r) return
    if (typeof change.url === 'string') {
      try {
        const nextUrl = normalizeWebUrl(change.url, forbidden)
        if (r.url && new URL(nextUrl).origin !== new URL(r.url).origin) r.favicon = null
        r.url = nextUrl
      } catch { /* about:blank and protected intermediates are not exposed as addresses. */ }
    }
    if (Array.isArray(change.favicons)) r.favicon = change.favicons.slice(0, 16).map(value => normalizeWebFavicon(value, r.url, forbidden)).find(Boolean) ?? null
    if (typeof change.title === 'string' && !r.pinned && change.title.trim()) r.title = change.title.trim().slice(0, 240)
    for (const key of ['loading', 'canGoBack', 'canGoForward']) if (typeof change[key] === 'boolean') r[key] = change[key]
    if (change.error === 'rendererStopped') r.replaceCarrier = true
    if (change.error === null) r.nativeDiagnostic = null
    if (typeof change.nativeDiagnostic === 'string' && /^(PDF:|NATIVE:)/.test(change.nativeDiagnostic)) r.nativeDiagnostic = change.nativeDiagnostic.slice(0, 800)
    if ('error' in change) r.error = change.error ? (change.error === 'loadFailed' && r.nativeDiagnostic ? r.nativeDiagnostic : msg(change.error)) : null
    publish()
  }
  function ensure(r) {
    if (disposed || records.get(r.id) !== r || !r.requested || !r.host) return Promise.resolve(null)
    if (r.opening) return r.opening
    if (r.carrier) return r.carrier.ready.then(() => r.carrier)
    r.loading = true
    r.error = null
    publish()
    r.opening = Promise.resolve().then(() => {
      if (disposed || records.get(r.id) !== r || !r.requested || !r.host) return null
      const ownership = r.carrierOwnership = {}
      const carrier = options.createCarrier(r.host, {
        initialUrl: r.url,
        onState: change => patch(r, change),
        onCommitted: url => {
          if (!disposed && records.get(r.id) === r && r.carrierOwnership === ownership) resume.record(r.id, url)
        },
        onOpen: url => {
          if (disposed || records.get(r.id) !== r) return
          void Promise.resolve().then(() => options.onOpenRequested ? options.onOpenRequested(r.id, url) : api.open(url))
            .catch(() => patch(r, { error: 'openFailed' }))
        },
      })
      r.carrier = carrier
      return carrier.ready.then(() => {
        if (disposed || records.get(r.id) !== r) { void retireCarrier(carrier); return null }
        return carrier
      })
    }).catch(async error => {
      const failed = r.carrier
      r.carrier = null
      r.carrierOwnership = null
      if (failed) await retireCarrier(failed)
      patch(r, { loading: false, error: error?.code ?? 'loadFailed' })
      return null
    }).finally(() => { r.opening = null })
    return r.opening
  }
  function activate(id) {
    const r = recordOf(id)
    // The main viewport may mount synchronously during layout navigation.
    // Publish its intended page first so it never selects a different default.
    const previousId = activeTabId
    const previousRequested = r.requested
    activeTabId = id
    r.requested = true
    publish()
    try { options.onActivate?.(id) }
    catch (error) {
      activeTabId = previousId
      r.requested = previousRequested
      publish()
      throw error
    }
    void ensure(r)
  }
  async function disposeRecord(r) {
    const carrier = r.carrier
    r.carrier = null
    r.carrierOwnership = null
    if (carrier) await retireCarrier(carrier)
    if (r.opening) await r.opening.catch(() => {})
  }
  async function navigate(id, url) {
    const r = recordOf(id)
    const target = userTarget(url)
    if (r.url && new URL(target).origin !== new URL(r.url).origin) r.favicon = null
    r.url = target
    if (!r.pinned) r.title = titleOf(target)
    r.requested = true
    r.error = null
    publish()
    const carrier = await ensure(r)
    if (!carrier) return
    await carrier.navigate(target).catch(() => { patch(r, { error: 'loadFailed', loading: false }) })
  }
  const api = {
    getSnapshot: () => snapshot,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) },
    // A Den Sheet has a durable UI identity; the backing carrier is created
    // only on request, never during restoration of the layout.
    restoreSheet(id, url = '') {
      if (disposed || typeof id !== 'string' || !/^web:[A-Za-z0-9:._-]{1,256}$/.test(id)) fail('unavailable')
      if (records.has(id)) return id
      const startUrl = url ? validUrl(url) : ''
      records.set(id, makeRecord({ id, title: titleOf(startUrl), startUrl }))
      order.push(id)
      publish()
      return id
    },
    requestSheet(id) {
      const record = recordOf(id)
      if (!record.requested) { record.requested = true; publish() }
      void ensure(record)
    },
    inputUrl: userTarget,
    activate,
    setToolbarAutoHide(value) {
      if (typeof value !== 'boolean') fail('invalidPreference')
      setPreferences({ toolbarAutoHide: value })
    },
    setSearchEngine(value) {
      if (typeof value !== 'string' || !Object.hasOwn(SEARCH_ENGINES, value)) fail('invalidSearchEngine')
      setPreferences({ searchEngine: value })
    },
    async open(url = '') {
      if (disposed) fail('unavailable')
      if (typeof url !== 'string') fail('invalidUrl')
      const target = url.trim() ? userTarget(url) : ''
      const id = newId()
      const r = makeRecord({ id, title: titleOf(target), startUrl: target, pinned: false }, true)
      records.set(id, r)
      order.push(id)
      try { activate(id) } catch (error) { records.delete(id); order = order.filter(key => key !== id); publish(); throw error }
      return id
    },
    async close(id) {
      const r = recordOf(id)
      if (r.pinned) fail('pinnedPage')
      const index = order.indexOf(id)
      const wasActive = activeTabId === id
      const wasVisible = options.isVisible?.() === true
      const next = order[index + 1] ?? order[index - 1] ?? null
      records.delete(id)
      resume.remove(id)
      order = order.filter(key => key !== id)
      if (wasActive) activeTabId = next
      publish()
      if (wasActive && wasVisible) {
        if (next) activate(next)
        else options.onEmpty?.()
      }
      await disposeRecord(r)
    },
    pin(id) {
      const r = recordOf(id)
      if (r.pinned) return
      const startUrl = validUrl(r.url)
      const pin = { id, title: r.title, startUrl }
      persist([...pinnedRecords(), pin])
      r.pinned = true
      r.customTitle = r.title
      r.startUrl = startUrl
      order = [...order.filter(key => records.get(key).pinned), ...order.filter(key => !records.get(key).pinned)]
      publish()
    },
    unpin(id) {
      const r = recordOf(id)
      if (!r.pinned) return
      persist(pinnedRecords().filter(pin => pin.id !== id))
      r.pinned = false
      r.customTitle = ''
      order = [...order.filter(key => records.get(key).pinned), ...order.filter(key => !records.get(key).pinned)]
      publish()
    },
    updatePinned(id, input) {
      const r = recordOf(id)
      if (!r.pinned) fail('missingPage')
      const startUrl = validUrl(input.startUrl)
      const title = String(input.title ?? '').trim().slice(0, 160) || titleOf(startUrl)
      persist(pinnedRecords().map(pin => pin.id === id ? { id, title, startUrl } : pin))
      // Changing the configured homepage explicitly clears the old resume
      // address; renaming a page leaves its last committed address alone.
      if (r.startUrl !== startUrl) resume.remove(id)
      r.startUrl = startUrl
      r.title = title
      r.customTitle = title
      if (!r.requested) r.url = resume.get(id) || startUrl
      publish()
    },
    reorderPinned(ids) {
      const previous = pinnedRecords().map(pin => pin.id)
      if (!Array.isArray(ids) || ids.length !== previous.length || new Set(ids).size !== ids.length || ids.some(id => !previous.includes(id))) fail('invalidOrder')
      persist(ids.map(id => { const r = records.get(id); return { id, title: r.customTitle || r.title, startUrl: r.startUrl } }))
      order = [...ids, ...order.filter(id => !records.get(id).pinned)]
      publish()
    },
    navigate,
    async reload(id) {
      const r = recordOf(id)
      r.requested = true
      if (r.replaceCarrier) {
        r.replaceCarrier = false
        await disposeRecord(r)
      }
      const existing = r.carrier
      const carrier = await ensure(r)
      if (carrier && existing) await carrier.reload().catch(() => patch(r, { loading: false, error: 'loadFailed' }))
    },
    async back(id) { const r = recordOf(id); if (r.canGoBack && r.carrier) await r.carrier.back() },
    async forward(id) { const r = recordOf(id); if (r.canGoForward && r.carrier) await r.carrier.forward() },
    openExternal(id) { const r = recordOf(id); options.openExternal?.(validUrl(r.url)) },
    attach(id, host) {
      const r = recordOf(id)
      r.host = host
      void ensure(r)
      return () => {
        if (r.host !== host) return
        r.host = null
        void disposeRecord(r)
      }
    },
    async dispose() {
      if (disposed) return
      disposed = true
      const all = [...records.values()]
      records.clear()
      order = []
      activeTabId = null
      publish()
      listeners.clear()
      await Promise.all(all.map(disposeRecord))
    },
  }
  publish()
  // Record initialization once, including an explicitly empty pinned list.
  if (!storageError) {
    try { persist(pinnedRecords()) } catch { /* The view remains usable with an explicit storage failure. */ }
  }
  return api
}
