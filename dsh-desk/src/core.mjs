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

// Persist one return address, not history. Inspect explicitly named auth
// endpoints and credential fields, but never reserialize the query/hash or
// infer secrets from the length/shape of an ordinary URL value.
const WEB_AUTH_PATH = /(?:^|\/)(?:auth(?:entication)?|oauth[12]?|oidc|saml2?|sso|cas)(?:\/[^/;]+)*\/(?:callback|redirect|return|authorize|acs|token|logout)(?:[/.;]|$)|(?:^|\/)(?:callback|oauth[-_]callback|auth[-_]callback|signin[-_]oidc|saml[-_]acs)(?:[/.;]|$)|^\/(?:login|log-in|logout|log-out|sign-in|signin|signout|sign-out|password-reset|reset-password|magic-link)(?:[/.;]|$)/iu
const WEB_CREDENTIAL_FIELDS = new Set([
  'access_token', 'refresh_token', 'id_token', 'token', 'oauth_token', 'oauth_token_secret', 'oauth_verifier',
  'authorization_code', 'code_verifier', 'samlrequest', 'samlresponse',
  'session_token', 'session_id', 'password', 'passwd', 'client_secret', 'api_key', 'apikey', 'credential',
  'authorization', 'signature', 'sig', 'ticket', 'jwt', 'x-amz-signature', 'x-amz-credential', 'x-amz-security-token',
  'x-goog-signature', 'x-goog-credential', 'x-goog-security-token',
])

// Decode only for classification. Preserve a literal percent or a malformed
// escape in an otherwise valid browser address, and inspect nested encodings.
function webInspectUrlPart(value) {
  for (let depth = 0; depth < 4; depth++) {
    const next = value.replace(/%[\da-f]{2}/giu, escape => String.fromCharCode(Number.parseInt(escape.slice(1), 16)))
    if (next === value) break
    value = next
  }
  return value
}

export function resumableWebUrl(value, forbiddenOrigins = []) {
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value) || /[\u0000-\u0020\u007f]/u.test(value)) return null
  try {
    const url = new URL(normalizeWebUrl(value, forbiddenOrigins))
    const path = webInspectUrlPart(url.pathname)
    const fragment = webInspectUrlPart(url.hash.slice(1))
    const fragmentPath = fragment.split('?')[0]
    // Fragment routers may carry either `#field=value`, `#/route?field=value`,
    // or their percent-encoded equivalents. An ordinary anchor is left intact.
    const fragmentFields = fragment.includes('?') ? fragment.slice(fragment.indexOf('?') + 1) : fragment
    const fields = new Set([...url.searchParams.keys(), ...fragmentFields.split('&')
      .filter(part => part.includes('=')).map(part => part.split('=')[0])]
      .map(key => webInspectUrlPart(key).toLowerCase()))
    const exchangeContext = ['redirect_uri', 'response_type', 'grant_type', 'code_challenge', 'client_id'].some(key => fields.has(key))
    if (WEB_AUTH_PATH.test(path) || WEB_AUTH_PATH.test(fragmentPath.replace(/^!/u, ''))
      || [...fields].some(key => WEB_CREDENTIAL_FIELDS.has(key))
      || (exchangeContext && ['code', 'state', 'relaystate'].some(key => fields.has(key)))) return null
    return url.href
  } catch { return null }
}

function createWebResumeLedger(storage, forbiddenOrigins) {
  function read() {
    const raw = storage?.getItem(WEB_RESUME_KEY)
    if (raw == null) return { pages: new Map(), dirty: false }
    if (typeof raw !== 'string' || raw.length > 5_000_000) return null
    const parsed = JSON.parse(raw)
    // Unknown formats are left alone instead of being overwritten on upgrade.
    if (parsed?.version !== 1 || !Array.isArray(parsed.pages)) return null
    const pages = new Map()
    let dirty = parsed.pages.length > WEB_RESUME_MAX
    for (const pair of parsed.pages.slice(-WEB_RESUME_MAX)) {
      if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== 'string' || !WEB_CARRIER_ID.test(pair[0])) { dirty = true; continue }
      const [id, value] = pair
      if (pages.delete(id)) dirty = true // The last record is authoritative, even if unsafe.
      const url = resumableWebUrl(value, forbiddenOrigins)
      if (url === null || url !== value) dirty = true
      if (url) pages.set(id, url)
    }
    return { pages, dirty }
  }
  function save(pages) {
    storage?.setItem(WEB_RESUME_KEY, JSON.stringify({ version: 1, pages: [...pages].slice(-WEB_RESUME_MAX) }))
  }
  function mutate(id, url) {
    if (typeof id !== 'string' || !WEB_CARRIER_ID.test(id)) return
    try {
      const current = read()
      if (!current) return
      const { pages, dirty } = current
      if (!dirty && (url ? pages.get(id) === url : !pages.has(id))) return
      pages.delete(id)
      if (url) pages.set(id, url)
      save(pages)
    } catch { /* An unavailable ledger must not block browser navigation. */ }
  }
  try {
    const current = read()
    if (current?.dirty) save(current.pages)
  } catch { /* An unreadable/unknown ledger must not be replaced on upgrade. */ }
  return {
    get(id) { try { return read()?.pages.get(id) } catch { return undefined } },
    record(id, value) { mutate(id, resumableWebUrl(value, forbiddenOrigins)) },
    remove: id => mutate(id, null),
  }
}

export function createWebWorkspace(options) {
  const forbidden = options.forbiddenOrigins ?? []
  let { preferences, error: preferenceReadError } = loadWebPreferences(options.storage)
  const resume = createWebResumeLedger(options.storage, forbidden)
  const listeners = new Set()
  const records = new Map()
  const retiredCarriers = new WeakSet()
  async function retireCarrier(carrier) {
    if (retiredCarriers.has(carrier)) return
    retiredCarriers.add(carrier)
    // Remove the guest now; a pending or rejected native release is not a Desk teardown barrier.
    try { await carrier.dispose() } catch { /* Optional remote cleanup. */ }
  }
  let order = []
  let activeTabId = null
  let disposed = false
  let pinCatalogError
  let storageError = null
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
  function loadPins() {
    const { pins, error } = loadPinnedConfig(options.storage, forbidden)
    pinCatalogError = options.storage ? error : 'storageFailed'
    if (pinCatalogError) return
    for (const pin of pins) {
      const r = records.get(pin.id)
      if (!r) records.set(pin.id, makeRecord({ ...pin, pinned: true }))
      else {
        // Layout may already have opened this exact carrier while storage was unavailable.
        r.pinned = true
        r.startUrl = pin.startUrl
        r.customTitle = pin.title
        r.title = pin.title || titleOf(r.url || pin.startUrl)
        if (!r.requested) r.url = resume.get(pin.id) || pin.startUrl
      }
    }
    order = [...pins.map(pin => pin.id), ...order.filter(id => !records.get(id).pinned)]
  }
  function ensurePinCatalog() {
    if (disposed) fail('unavailable')
    if (!pinCatalogError) return
    loadPins()
    if (preferenceReadError) ({ preferences, error: preferenceReadError } = loadWebPreferences(options.storage))
    publish()
    if (pinCatalogError) fail(pinCatalogError)
  }
  function publish() {
    const error = pinCatalogError || storageError || preferenceReadError
    snapshot = Object.freeze({
      tabs: Object.freeze(order.map(id => {
        const r = records.get(id)
        return Object.freeze({ id: r.id, title: r.title, url: r.url, startUrl: r.startUrl, pinned: r.pinned,
          loading: r.loading, error: r.error, canGoBack: r.canGoBack, canGoForward: r.canGoForward, requested: r.requested, favicon: r.favicon })
      })),
      activeTabId, ready: !disposed, preferences, pinCatalogReady: !pinCatalogError,
      storageError: error ? msg(error) : null,
    })
    for (const fn of [...listeners]) fn()
  }
  function persist(pins) {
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
    preferenceReadError = null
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
    if ('error' in change) r.error = change.error ? msg(change.error) : null
    publish()
  }
  function ensure(r) {
    if (disposed || records.get(r.id) !== r || !r.requested || !r.host) return Promise.resolve(null)
    if (r.opening) return r.opening
    if (r.carrier) return Promise.resolve(r.carrier)
    const host = r.host
    const ownership = r.carrierOwnership = {}
    const owns = () => !disposed && records.get(r.id) === r && r.host === host && r.carrierOwnership === ownership
    let carrier
    const opening = Promise.resolve().then(async () => {
      if (!owns()) return null
      carrier = options.createCarrier(host, {
        initialUrl: r.url,
        onState: change => { if (owns()) patch(r, change) },
        onCommitted: url => { if (owns()) resume.record(r.id, url) },
        onOpen: url => {
          void Promise.resolve().then(() => {
            if (owns()) return options.onOpenRequested ? options.onOpenRequested(r.id, url) : api.open(url)
          }).catch(() => { if (owns()) patch(r, { error: 'openFailed' }) })
        },
      })
      if (!owns()) { void retireCarrier(carrier); return null }
      r.carrier = carrier
      await carrier.ready
      if (!owns()) { void retireCarrier(carrier); return null }
      return carrier
    }).catch(error => {
      if (owns()) {
        r.carrier = null
        r.carrierOwnership = null
        patch(r, { loading: false, error: error?.code ?? 'loadFailed' })
      }
      if (carrier) void retireCarrier(carrier)
      return null
    }).finally(() => { if (r.opening === opening) r.opening = null })
    r.opening = opening
    r.loading = true
    r.error = null
    publish()
    return opening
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
  function disposeRecord(r) {
    const { carrier } = r
    r.carrier = null
    r.carrierOwnership = null
    r.opening = null
    if (carrier) void retireCarrier(carrier)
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
    ensurePinCatalog,
    // A Den Sheet has a durable UI identity; the backing carrier is created
    // only on request, never during restoration of the layout.
    restoreSheet(id, url = '') {
      if (disposed || typeof id !== 'string' || !WEB_CARRIER_ID.test(id)) fail('unavailable')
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
      disposeRecord(r)
    },
    pin(id) {
      ensurePinCatalog()
      const r = recordOf(id)
      if (r.pinned) return false // Existing canonical pin; a caller must not roll it back.
      const startUrl = validUrl(r.url)
      const pin = { id, title: r.title, startUrl }
      persist([...pinnedRecords(), pin])
      r.pinned = true
      r.customTitle = r.title
      r.startUrl = startUrl
      order = [...order.filter(key => records.get(key).pinned), ...order.filter(key => !records.get(key).pinned)]
      publish()
      return true
    },
    unpin(id) {
      ensurePinCatalog()
      const r = recordOf(id)
      if (!r.pinned) return
      persist(pinnedRecords().filter(pin => pin.id !== id))
      r.pinned = false
      r.customTitle = ''
      order = [...order.filter(key => records.get(key).pinned), ...order.filter(key => !records.get(key).pinned)]
      publish()
    },
    updatePinned(id, input) {
      ensurePinCatalog()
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
      ensurePinCatalog()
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
        disposeRecord(r)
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
      if (r.host && r.host !== host) disposeRecord(r)
      const attachment = r.hostAttachment = {}
      r.host = host
      void ensure(r)
      return () => {
        if (r.hostAttachment !== attachment) return
        r.hostAttachment = null
        r.host = null
        disposeRecord(r)
      }
    },
    dispose() {
      if (disposed) return
      disposed = true
      const all = [...records.values()]
      records.clear()
      order = []
      activeTabId = null
      publish()
      listeners.clear()
      all.forEach(disposeRecord)
    },
  }
  loadPins()
  publish()
  // Record initialization once, including an explicitly empty pinned list.
  if (!pinCatalogError && !preferenceReadError) {
    try { persist(pinnedRecords()) } catch { /* The view remains usable with an explicit storage failure. */ }
  }
  return api
}
