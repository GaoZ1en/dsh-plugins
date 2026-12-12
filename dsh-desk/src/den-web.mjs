export const WEB_ENGINE_CHOICES = [['google', 'Google'], ['bing', 'Bing'], ['duckduckgo', 'DuckDuckGo']]

export const DEN_WEB_ZH = Object.freeze({
  denWebBoard: '网页栏', denWebNew: '新网页', denWebClose: '关闭网页',
  denWebBack: '后退', denWebForward: '前进', denWebReload: '刷新', denWebAddress: '地址或搜索',
  denWebLoading: '加载中', denWebUnavailable: '网页不可用', denWebFailed: '操作失败',
  denWebInvalidUrl: '网址无效', denWebProtected: '地址不可访问', denWebRetry: '重试',
  denWebOptions: '浏览选项', denWebExternal: '系统浏览器', denWebBar: '自动隐藏地址栏', denWebSearch: '搜索引擎',
  denWebPin: '固定网页', denWebUnpin: '取消固定', denWebEditPin: '编辑固定网页', denWebPinTitle: '名称',
  denWebPinUrl: '起始地址', denWebSave: '保存', denWebCancel: '取消',
})
export const DEN_WEB_EN = Object.freeze({
  denWebBoard: 'Web board', denWebNew: 'New page', denWebClose: 'Close page',
  denWebBack: 'Back', denWebForward: 'Forward', denWebReload: 'Reload', denWebAddress: 'Address or search',
  denWebLoading: 'Loading', denWebUnavailable: 'Page unavailable', denWebFailed: 'Action failed',
  denWebInvalidUrl: 'Invalid URL', denWebProtected: 'Address unavailable', denWebRetry: 'Retry',
  denWebOptions: 'Browser options', denWebExternal: 'System browser', denWebBar: 'Auto-hide address bar', denWebSearch: 'Search engine',
  denWebPin: 'Pin page', denWebUnpin: 'Unpin page', denWebEditPin: 'Edit pinned page', denWebPinTitle: 'Name',
  denWebPinUrl: 'Start address', denWebSave: 'Save', denWebCancel: 'Cancel',
})

export function denSheetCoreId(sheet) {
  return sheet?.pinId ?? sheet?.carrierId ?? (sheet ? `web:sheet:${sheet.id}` : undefined)
}

/** Existing records never move relative to each other in the carrier DOM. */
export function denWebCarrierOrder(previous, ids) {
  const remaining = new Set(ids)
  const stable = previous.filter(id => remaining.delete(id))
  return [...stable, ...remaining]
}

function denWebEdges(rect) {
  if (!rect || ![rect.left, rect.top, rect.width, rect.height].every(Number.isFinite)
    || rect.width <= 0 || rect.height <= 0) return null
  const right = rect.left + rect.width
  const bottom = rect.top + rect.height
  if (!Number.isFinite(right) || !Number.isFinite(bottom)) return null
  return { left: rect.left, top: rect.top, right, bottom }
}

/** Physically clip the outer carrier box, preserving the web page's full viewport inside it. */
export function denWebClip(pane, strip, viewport, { hidden = false, requested = true } = {}) {
  if (hidden || !requested) return null
  const page = denWebEdges(pane)
  const track = denWebEdges(strip)
  const screen = denWebEdges(viewport)
  if (!page || !track || !screen) return null
  const left = Math.max(page.left, track.left, screen.left)
  const top = Math.max(page.top, track.top, screen.top)
  const right = Math.min(page.right, track.right, screen.right)
  const bottom = Math.min(page.bottom, track.bottom, screen.bottom)
  if (left >= right || top >= bottom) return null
  return { clip: { left, top, width: right - left, height: bottom - top }, page: {
    left: page.left - left, top: page.top - top, width: pane.width, height: pane.height,
  } }
}

function denWebApplyPlacement(host, placement) {
  const { frame, page } = host
  const positions = placement?.positions
  host.onFocus = placement?.onFocus
  if (!positions) {
    if (!frame.hidden) frame.hidden = true
    return
  }
  for (const key of ['left', 'top', 'width', 'height']) {
    const outer = `${positions.clip[key]}px`
    const inner = `${positions.page[key]}px`
    if (frame.style[key] !== outer) frame.style[key] = outer
    if (page.style[key] !== inner) page.style[key] = inner
  }
  if (frame.hidden) frame.hidden = false
}

/** One shared animation frame performs all layout reads before writing any carrier geometry. */
export function createDenWebGeometry(win) {
  const placements = new Set()
  const hosts = new Map()
  const observed = new Map()
  let frame = null
  let observer = null
  let started = false
  let hidden = true

  const observe = el => {
    if (!el) return
    const count = observed.get(el) ?? 0
    if (!count) observer?.observe(el)
    observed.set(el, count + 1)
  }
  const unobserve = el => {
    if (!el) return
    const count = observed.get(el) ?? 0
    if (count > 1) observed.set(el, count - 1)
    else if (count === 1) { observed.delete(el); observer?.unobserve(el) }
  }
  const observeStrip = (record, strip) => {
    if (record.strip === strip) return
    unobserve(record.strip)
    record.strip = strip
    observe(strip)
  }
  const viewport = () => {
    const visual = win.visualViewport
    return visual && visual.width > 0 && visual.height > 0
      ? { left: visual.offsetLeft, top: visual.offsetTop, width: visual.width, height: visual.height }
      : { left: 0, top: 0, width: win.innerWidth, height: win.innerHeight }
  }
  const measure = () => {
    frame = null
    if (!started || hidden) return
    const visible = new Map()
    const boxes = new Map()
    const screen = viewport()
    for (const record of placements) {
      if (!record.node.isConnected || record.node.closest?.('[inert], [hidden]') || !hosts.has(record.id)) continue
      const current = visible.get(record.id)
      // Two placeholders may reference one permanent pin. Focused wins, then first visible.
      if (current && (!record.selected || current.selected)) continue
      const strip = record.getStrip()
      observeStrip(record, strip)
      if (!strip?.isConnected) continue
      if (!boxes.has(strip)) {
        const box = strip.getBoundingClientRect()
        boxes.set(strip, { left: box.left + (strip.clientLeft ?? 0), top: box.top + (strip.clientTop ?? 0),
          width: strip.clientWidth ?? box.width, height: strip.clientHeight ?? box.height })
      }
      const positions = denWebClip(record.node.getBoundingClientRect(), boxes.get(strip), screen)
      if (positions) visible.set(record.id, { positions, onFocus: record.onFocus, selected: record.selected })
    }
    for (const [id, host] of hosts) denWebApplyPlacement(host, visible.get(id))
  }
  const schedule = () => {
    if (!started || hidden || frame !== null) return
    frame = win.requestAnimationFrame(measure)
  }
  const onScroll = event => {
    const target = event.target
    if (target === win || target === win.document || [...placements].some(record =>
      target === record.strip || (typeof target?.contains === 'function' && target.contains(record.node)))) schedule()
  }
  const cancel = () => {
    if (frame !== null) win.cancelAnimationFrame(frame)
    frame = null
  }
  return {
    start() {
      if (started || !win) return () => {}
      started = true
      if (typeof win.ResizeObserver === 'function') {
        observer = new win.ResizeObserver(schedule)
        for (const el of observed.keys()) observer.observe(el)
      }
      win.addEventListener('resize', schedule)
      win.addEventListener('scroll', onScroll, { capture: true, passive: true })
      const visual = win.visualViewport
      visual?.addEventListener('resize', schedule)
      visual?.addEventListener('scroll', schedule)
      schedule()
      return () => {
        started = false
        cancel()
        observer?.disconnect()
        observer = null
        win.removeEventListener('resize', schedule)
        win.removeEventListener('scroll', onScroll, true)
        visual?.removeEventListener('resize', schedule)
        visual?.removeEventListener('scroll', schedule)
        for (const host of hosts.values()) denWebApplyPlacement(host, null)
      }
    },
    setHidden(value) {
      hidden = Boolean(value)
      if (hidden) {
        cancel()
        for (const host of hosts.values()) denWebApplyPlacement(host, null)
      } else schedule()
    },
    registerPane(id, node, getStrip, { selected = false, onFocus } = {}) {
      const record = { id, node, getStrip, strip: null, selected, onFocus }
      placements.add(record)
      observe(node)
      observeStrip(record, getStrip())
      schedule()
      const unregister = () => {
        if (!placements.delete(record)) return
        unobserve(node)
        unobserve(record.strip)
        if (![...placements].some(other => other.id === id)) {
          const host = hosts.get(id)
          if (host) denWebApplyPlacement(host, null)
        }
        schedule()
      }
      unregister.select = value => { if (record.selected !== value) { record.selected = value; schedule() } }
      return unregister
    },
    registerHost(id, frame, page) {
      const host = { frame, page }
      hosts.set(id, host)
      denWebApplyPlacement(host, null)
      schedule()
      return () => {
        if (hosts.get(id) !== host) return
        denWebApplyPlacement(host, null)
        hosts.delete(id)
      }
    },
    focus(id) {
      const host = hosts.get(id)
      if (host && !host.frame.hidden) host.onFocus?.()
    },
    refresh: schedule,
  }
}

export const DEN_WEB_CSS = `
.den-web-board{display:flex;position:relative;flex:1 1 auto;flex-direction:column;width:100%;height:100%;min-width:0;min-height:0;overflow:hidden;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-base);font-size:12px}
.den-web-chrome{position:relative;flex:none;min-width:0}
.den-web-tools,.den-web-options{display:flex;align-items:center;gap:2px;min-width:0;padding:3px 6px;border-bottom:.5px solid var(--dsw-alias-border-l1)}
.den-web-button{appearance:none;min-width:26px;min-height:26px;flex:none;padding:4px 6px;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;line-height:1.2;cursor:pointer;display:inline-grid;place-items:center}
.den-web-button:hover:not(:disabled),.den-web-button[aria-expanded=true]{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.den-web-button:disabled{opacity:.4;cursor:default}
.den-web-button:focus-visible,.den-web-input:focus-visible,.den-web-select:focus-visible,.den-web-reveal:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}
.den-web-tools[hidden],.den-web-options[hidden]{display:none!important}
.den-web-reveal{display:block;width:100%;height:8px;padding:0;border:0;border-bottom:.5px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-base);cursor:pointer}
.den-web-form{display:flex;flex:1;min-width:0}
.den-web-input,.den-web-select{min-width:0;min-height:26px;padding:3px 6px;box-sizing:border-box;border:1px solid var(--dsw-alias-border-l1);border-radius:6px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit}
.den-web-input{flex:1;width:100%}
.den-web-form .den-web-input{border-color:transparent;background:transparent}
.den-web-form .den-web-input:hover,.den-web-form .den-web-input:focus{border-color:var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1)}
.den-web-options{flex-wrap:wrap;gap:4px}
.den-web-options label{min-width:0;display:inline-flex;align-items:center;gap:4px}
.den-web-options form{display:flex;flex-wrap:wrap;align-items:center;gap:4px;min-width:0;width:100%}
.den-web-options form label{flex:1 1 130px}
.den-web-status{display:flex;align-items:center;flex:none;gap:4px;min-width:0;padding:2px 6px;border-bottom:.5px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-state-error-primary)}
.den-web-status span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.den-web-viewport{position:relative;flex:1 1 0;min-height:0;overflow:hidden}
.den-web-progress{position:absolute;inset:auto auto 0 0;width:35%;height:1px;background:var(--dsw-alias-brand-primary);pointer-events:none}
.den-web-surface{position:fixed;inset:0;z-index:1;pointer-events:none!important}
.den-web-clip{position:fixed;overflow:hidden;pointer-events:auto;-webkit-app-region:no-drag}
.den-web-surface[hidden],.den-web-clip[hidden],html:has([data-sidebar-drawer]:not([data-sidebar-collapsed]),[data-rightbar-fullscreen]:not(:has(.kden[data-den-tools])),.kden [data-sidebar-right-placement=embedded][data-sidebar-right-panel=fullscreen][data-sidebar-right-open]:not([hidden]),dialog:modal,[role=dialog][aria-modal=true]:not([hidden]),[role=alertdialog][aria-modal=true]:not([hidden])) .den-web-surface{display:none!important}
.den-web-carrier{position:absolute;display:flex;overflow:hidden;background:var(--dsw-alias-bg-base)}
.den-web-carrier>.kw-webview,.den-web-carrier>.kw-iframe{flex:1 1 auto;width:100%;height:100%;min-width:0;min-height:0;border:0;background:var(--dsw-alias-bg-base)}
/* Electron's internal iframe relies on its webview host being a flex container. */
.den-web-carrier>.kw-webview{display:flex;-webkit-app-region:no-drag}
.den-web-carrier>.kw-iframe{display:block}
`

export function createDenWebUI(React, { workspace, actions }, env = globalThis.window) {
  const { createElement: h, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } = React
  const geometry = createDenWebGeometry(env)
  const useWeb = () => useSyncExternalStore(workspace.subscribe, workspace.getSnapshot, workspace.getSnapshot)
  const glyph = path => h('svg', { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor',
    strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }, h('path', { d: path }))
  const button = (label, body, onClick, extra = {}) => h('button', {
    type: 'button', className: 'den-web-button', title: label, 'aria-label': label, onClick, ...extra,
  }, body)

  function PermanentCarrier({ id, title }) {
    const frame = useRef(null)
    const page = useRef(null)
    useLayoutEffect(() => {
      const unregister = geometry.registerHost(id, frame.current, page.current)
      let detach
      try { detach = workspace.attach(id, page.current) } catch (error) {
        unregister()
        if (workspace.getSnapshot().tabs.some(tab => tab.id === id)) throw error
      }
      return () => { unregister(); detach?.() }
    }, [id])
    const focus = () => geometry.focus(id)
    return h('div', { ref: frame, className: 'den-web-clip', hidden: true, 'aria-label': title,
      onFocus: focus, onPointerDown: focus,
    }, h('div', { ref: page, className: 'den-web-carrier' }))
  }

  function WebSurface({ hidden = false }) {
    const snapshot = useWeb()
    const committedOrder = useRef([])
    const byId = new Map(snapshot.tabs.map(tab => [tab.id, tab]))
    const order = denWebCarrierOrder(committedOrder.current, byId.keys())
    useLayoutEffect(() => geometry.start(), [])
    useLayoutEffect(() => { geometry.setHidden(hidden) }, [hidden])
    useLayoutEffect(() => { committedOrder.current = order })
    return h('div', { className: 'den-web-surface', hidden: hidden || undefined },
      h('style', null, DEN_WEB_CSS),
      order.map(id => h(PermanentCarrier, { key: id, id, title: byId.get(id)?.title })))
  }

  function AddressInput({ currentUrl, readUrl, addressRef, navigate, t }) {
    const [draft, setDraft] = useState(currentUrl)
    const dirty = useRef(false)
    const version = useRef(0)
    useEffect(() => { if (!dirty.current) setDraft(currentUrl) }, [currentUrl])
    return h('form', { className: 'den-web-form', onSubmit: event => {
        event.preventDefault()
        if (!draft.trim()) return
        const submitted = ++version.current
        void navigate(draft).then(ok => {
          if (!ok || version.current !== submitted) return
          dirty.current = false
          setDraft(readUrl() || draft)
        })
      } }, h('input', { ref: addressRef, className: 'den-web-input', 'aria-label': t('denWebAddress'),
        value: draft, spellCheck: false, autoCapitalize: 'off', autoCorrect: 'off',
        onChange: event => { ++version.current; dirty.current = true; setDraft(event.target.value) },
        onKeyDown: event => {
          if (event.key !== 'Escape' || event.nativeEvent?.isComposing) return
          event.stopPropagation()
          ++version.current
          dirty.current = false
          setDraft(currentUrl)
          event.currentTarget.blur()
        },
      }))
  }

  function PinForm({ active, onSave, onCancel, t }) {
    const [title, setTitle] = useState(active?.title ?? '')
    const [startUrl, setStartUrl] = useState(active?.startUrl ?? '')
    return h('form', { onSubmit: event => { event.preventDefault(); if (startUrl.trim()) void onSave({ title, startUrl }) } },
      h('label', null, t('denWebPinTitle'), h('input', { className: 'den-web-input', value: title, maxLength: 160,
        onChange: event => setTitle(event.target.value) })),
      h('label', null, t('denWebPinUrl'), h('input', { className: 'den-web-input', value: startUrl,
        spellCheck: false, onChange: event => setStartUrl(event.target.value) })),
      h('button', { className: 'den-web-button', type: 'submit', disabled: !startUrl.trim() }, t('denWebSave')),
      button(t('denWebCancel'), t('denWebCancel'), onCancel))
  }

  function WebBoard({ board, stripRef, t, onFocus, visible = true, selected = false }) {
    const snapshot = useWeb()
    const translate = t ?? (key => DEN_WEB_EN[key] ?? key)
    const sheet = board.sheets.find(item => item.id === board.sheetId)
    const coreId = denSheetCoreId(sheet)
    const byId = new Map(snapshot.tabs.map(tab => [tab.id, tab]))
    const current = byId.get(coreId)
    const placeholder = useRef(null)
    const addressRef = useRef(null)
    const optionsRef = useRef(null)
    const focusRef = useRef(onFocus)
    const stripSource = useRef(stripRef)
    const pane = useRef(null)
    const actionEpoch = useRef(0)
    const revealFrame = useRef(null)
    focusRef.current = onFocus
    stripSource.current = stripRef
    const [hovered, setHovered] = useState(false)
    const [chromeFocused, setChromeFocused] = useState(false)
    const optionsId = useId()
    const [options, setOptions] = useState(false)
    const [pinEdit, setPinEdit] = useState(false)
    const [failure, setFailure] = useState(null)
    useEffect(() => { setFailure(null); setPinEdit(false) }, [coreId])
    useEffect(() => {
      if (!visible) { setOptions(false); setPinEdit(false); setChromeFocused(false); setHovered(false) }
    }, [visible])
    useLayoutEffect(() => () => {
      ++actionEpoch.current
      if (revealFrame.current !== null) env?.cancelAnimationFrame(revealFrame.current)
      revealFrame.current = null
    }, [coreId, visible])
    useLayoutEffect(() => {
      if (!visible || !coreId || !current?.requested) return
      const unregister = geometry.registerPane(coreId, placeholder.current, () => {
        const source = stripSource.current
        return typeof source === 'function' ? source() : source?.current
      }, { onFocus: () => focusRef.current?.() })
      pane.current = unregister
      return () => { unregister(); pane.current = null }
    }, [visible, coreId, current?.requested])
    useLayoutEffect(() => { pane.current?.select(selected) }, [visible, coreId, current?.requested, selected])

    const perform = async (operation, errorKey = 'denWebFailed') => {
      const attempt = ++actionEpoch.current
      setFailure(null)
      let key = errorKey
      try {
        const result = await operation()
        if (result !== false && result?.ok !== false) return actionEpoch.current === attempt
      } catch (error) {
        const code = error?.code ?? error?.message
        key = code === 'invalidUrl' ? 'denWebInvalidUrl' : code === 'protectedUrl' ? 'denWebProtected' : errorKey
      }
      if (actionEpoch.current === attempt) setFailure({ coreId, key })
      return false
    }
    const pin = current?.pinned === true || Boolean(sheet?.pinId)
    const availableUrl = current?.url || sheet?.url || ''
    const policy = snapshot.preferences
    const autoHide = policy?.toolbarAutoHide === true
    const barVisible = visible && (!autoHide || !availableUrl || hovered || chromeFocused || options)
    const readUrl = () => workspace.getSnapshot().tabs.find(tab => tab.id === coreId)?.url || availableUrl
    const onAction = name => perform(() => workspace[name](coreId))
    const navigate = value => perform(() => sheet ? actions.navigateSheet(board.id, sheet.id, value) : actions.openSheet(board.id, value), 'denWebInvalidUrl')
    const onSave = async input => {
      const ok = await perform(() => typeof actions.updatePinned === 'function'
        ? actions.updatePinned(board.id, sheet.id, input) : workspace.updatePinned(coreId, input), 'denWebInvalidUrl')
      if (ok) setPinEdit(false)
    }
    const status = failure?.coreId === coreId ? translate(failure.key) : current?.error ?? snapshot.storageError
    const retry = () => {
      setFailure(null)
      if (snapshot.pinCatalogReady === false) try {
        workspace.ensurePinCatalog()
        if (!current && workspace.getSnapshot().tabs.some(tab => tab.id === coreId)) actions.requestSheet(board.id, sheet.id)
      } catch { /* The current read error is in the snapshot; page reload is independent. */ }
      if (current?.error) return onAction('reload')
    }
    const reveal = () => {
      setHovered(true)
      if (!env || revealFrame.current !== null) return
      revealFrame.current = env.requestAnimationFrame(() => {
        revealFrame.current = null
        addressRef.current?.focus()
      })
    }
    return h('section', { className: 'den-web-board', 'aria-label': translate('denWebBoard'),
      onPointerDown: () => focusRef.current?.(), onFocus: () => focusRef.current?.(),
    },
      h('div', { className: 'den-web-chrome', onMouseLeave: () => setHovered(false),
        onFocus: () => setChromeFocused(true),
        onBlur: event => { if (!event.relatedTarget || !event.currentTarget.contains(event.relatedTarget)) setChromeFocused(false) },
        onKeyDown: event => {
          if (!options || event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent?.isComposing) return
          event.preventDefault()
          event.stopPropagation()
          setOptions(false)
          setPinEdit(false)
          optionsRef.current?.focus()
        },
      },
        autoHide && !barVisible ? h('button', { type: 'button', className: 'den-web-reveal', 'aria-label': translate('denWebAddress'),
          onFocus: event => event.stopPropagation(), onMouseEnter: () => setHovered(true), onClick: reveal,
        }) : null,
        h('div', { className: 'den-web-tools', hidden: !barVisible },
          button(translate('denWebBack'), glyph('M9.5 3.5 5 8l4.5 4.5'), () => onAction('back'), { disabled: !current?.canGoBack }),
          button(translate('denWebForward'), glyph('M6.5 3.5 11 8l-4.5 4.5'), () => onAction('forward'), { disabled: !current?.canGoForward }),
          button(translate('denWebReload'), glyph('M13 5.5A5.5 5.5 0 1 0 13 9M13 2v4H9'), () => onAction('reload'), { disabled: !current?.requested }),
          h(AddressInput, { key: coreId, currentUrl: availableUrl, readUrl, addressRef, navigate, t: translate }),
          button(translate('denWebOptions'), glyph('M3 5h3m3 0h4M3 11h6m3 0h1M6 3.5v3m6 3v3'), () => setOptions(value => !value),
            { ref: optionsRef, 'aria-expanded': options, 'aria-controls': optionsId })),
        h('div', { className: 'den-web-options', id: optionsId, hidden: !options },
          h('label', null, h('input', { type: 'checkbox', checked: autoHide,
            onChange: event => void perform(() => workspace.setToolbarAutoHide(event.target.checked)),
          }), translate('denWebBar')),
          h('label', null, translate('denWebSearch'), h('select', { className: 'den-web-select', value: policy?.searchEngine ?? 'google',
            onChange: event => void perform(() => workspace.setSearchEngine(event.target.value)),
          }, WEB_ENGINE_CHOICES.map(([value, label]) => h('option', { key: value, value }, label)))),
          button(translate('denWebExternal'), translate('denWebExternal'), () => onAction('openExternal'), { disabled: !availableUrl || !current }),
          typeof actions.pinSheet === 'function' && typeof actions.unpinSheet === 'function'
            ? button(translate(pin ? 'denWebUnpin' : 'denWebPin'), translate(pin ? 'denWebUnpin' : 'denWebPin'),
              () => perform(() => pin ? actions.unpinSheet(board.id, sheet.id) : actions.pinSheet(board.id, sheet.id)),
              { disabled: !sheet || (!pin && !availableUrl) }) : null,
          pin ? button(translate('denWebEditPin'), translate('denWebEditPin'), () => setPinEdit(value => !value), { 'aria-expanded': pinEdit }) : null,
          options && pin && pinEdit ? h(PinForm, { key: coreId, active: current, onSave, onCancel: () => setPinEdit(false), t: translate }) : null),
        current?.loading ? h('div', { className: 'den-web-progress', role: 'progressbar', 'aria-label': translate('denWebLoading') }) : null),
      status ? h('div', { className: 'den-web-status', role: 'alert' }, h('span', { title: status }, status),
        current?.error || snapshot.pinCatalogReady === false ? button(translate('denWebRetry'), translate('denWebRetry'), retry) : null) : null,
      h('div', { className: 'den-web-viewport', ref: placeholder }))
  }

  return { WebBoard, WebSurface, PinForm, refreshGeometry: geometry.refresh }
}
