import { denPdfSource, denPdfDocumentOptions, denPdfFeedback, denPdfFitWidth, denPdfOutline, denPdfOutlinePage, denPdfPage, denPdfPageInput, denPdfSearch, denPdfWorkerUrl, denPdfZoom } from './den-pdf-model.mjs'
import { createDenPdfScroll } from './den-pdf-scroll.mjs'

export const DEN_PDF_I18N = {
  zh: { pdfPrevious: '上一页', pdfNext: '下一页', pdfPage: '页码', pdfZoomOut: '缩小', pdfZoomIn: '放大', pdfFit: '适合宽度',
    pdfOutline: '目录', pdfSearch: '查找', pdfFindInDocument: '搜索 PDF', pdfNoOutline: '此文件没有可用目录', pdfMore: '显示更多', pdfOutlineFailed: '目录读取失败', pdfNoMatches: '未找到匹配项',
    pdfSearchFailed: '搜索失败', pdfReload: '重新读取', pdfSendSelection: '将选中文本加入会话',
    pdfLoading: '正在打开 PDF', pdfUnavailable: '无法预览 PDF', pdfProtected: '暂不支持带密码的 PDF', pdfPageUnavailable: '无法显示此页' },
  en: { pdfPrevious: 'Previous page', pdfNext: 'Next page', pdfPage: 'Page', pdfZoomOut: 'Zoom out', pdfZoomIn: 'Zoom in', pdfFit: 'Fit width',
    pdfOutline: 'Outline', pdfSearch: 'Find', pdfFindInDocument: 'Search PDF', pdfNoOutline: 'No available outline', pdfMore: 'Show more', pdfOutlineFailed: 'Could not read outline', pdfNoMatches: 'No matches',
    pdfSearchFailed: 'Search failed', pdfReload: 'Reload file', pdfSendSelection: 'Add selected text to conversation',
    pdfLoading: 'Opening PDF', pdfUnavailable: 'Cannot preview PDF', pdfProtected: 'Password-protected PDF is not supported', pdfPageUnavailable: 'Cannot display this page' },
}

// The text positioning rules are the PDF.js 6.5.438 TextLayer contract;
// see src/vendor/pdf/LICENSE and its provenance. All reader chrome uses DSH tokens.
const DEN_PDF_STYLE = `
.kden-pdf{display:flex;flex:1;flex-direction:column;min-height:0;min-width:0;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary)}
.kden-pdf-tools,.kden-pdf-find{display:flex;flex:0 0 auto;align-items:center;gap:2px;padding:3px 6px;border-bottom:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-base);font-size:12px}
.kden-pdf-tools{overflow-x:auto;scrollbar-width:none;white-space:nowrap}.kden-pdf-tools>*{flex-shrink:0}
.kden-pdf-tools-divider{margin-inline:3px;border-inline-start:1px solid var(--dsw-alias-border-l1);height:16px}
.kden-pdf-tools .kden-pdf-feedback{flex:1 0 auto;padding:0 4px}
.kden-pdf-btn{display:inline-flex;align-items:center;justify-content:center;min-height:26px;min-width:24px;max-width:100%;padding:2px 5px;color:inherit;border:1px solid transparent;border-radius:5px;background:transparent;font:inherit;cursor:pointer}
.kden-pdf-btn:not(:disabled):hover,.kden-pdf-btn[aria-pressed=true]{background:var(--dsw-alias-interactive-bg-hover)}
.kden-pdf-btn:disabled{opacity:.4;cursor:default}
.kden-pdf-btn:focus-visible,.kden-pdf-input:focus-visible,.kden-pdf-scroll:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}
.kden-pdf-pageform{display:flex;align-items:center;gap:4px;margin-inline:3px;color:var(--dsw-alias-label-secondary);white-space:nowrap}
.kden-pdf-input{min-height:22px;box-sizing:border-box;padding:2px 4px;min-width:0;border:1px solid var(--dsw-alias-border-l2);border-radius:5px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit}
.kden-pdf-pageform input{text-align:center;box-sizing:content-box}.kden-pdf-find input{flex:1}
.kden-pdf-results{flex:0 0 auto;max-height:min(32%,200px);overflow:auto;border-bottom:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-base);font-size:12px}
.kden-pdf-item{display:block;text-align:start;width:100%;padding-inline-start:calc(8px + min(7,var(--kden-pdf-depth,0)) * 9px);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.kden-pdf-status{padding:7px;color:var(--dsw-alias-label-secondary);font-size:12px}.kden-pdf-status[role=alert]{color:var(--dsw-alias-state-error-primary)}
.kden-pdf-scroll{flex:1;min-width:0;min-height:0;overflow:auto;overflow-anchor:none;overscroll-behavior:contain;scrollbar-gutter:stable;padding:8px;contain:strict}
.kden-pdf-pages{position:relative;margin-inline:auto;contain:layout style paint}
.kden-pdf-surface{position:absolute;left:0;contain:strict;background:Canvas;color-scheme:only light;isolation:isolate}
.kden-pdf-scroll>.kden-pdf-status{position:sticky;top:0;height:0;box-sizing:content-box;padding-block:0;z-index:1}
.kden-pdf-surface canvas{display:block;width:100%;height:100%;pointer-events:none}
.kden-pdf-text{position:absolute;inset:0;overflow:clip;text-align:initial;line-height:1;letter-spacing:normal;word-spacing:normal;text-size-adjust:none;forced-color-adjust:none;transform-origin:0 0;user-select:text;--min-font-size:1;--text-scale-factor:calc(var(--total-scale-factor) * var(--min-font-size));--min-font-size-inv:calc(1 / var(--min-font-size))}
.kden-pdf-text :is(span,br){position:absolute;color:transparent;white-space:pre;cursor:text;transform-origin:0 0;user-select:text}
.kden-pdf-text > :not(.markedContent),.kden-pdf-text .markedContent span:not(.markedContent){--font-height:0;--scale-x:1;--rotate:0deg;z-index:1;font-size:calc(var(--text-scale-factor) * var(--font-height));transform:rotate(var(--rotate)) scaleX(var(--scale-x)) scale(var(--min-font-size-inv))}
.kden-pdf-text .markedContent{display:contents}.kden-pdf-text span[role=img]{user-select:none;cursor:default}
`

export function createDenPdfView(React, loadPdfEngine) {
  const { createElement: h, useEffect, useLayoutEffect, useRef, useState } = React
  const button = (label, glyph, onClick, props = {}) => h('button', { type: 'button', className: 'kden-pdf-btn', title: label, 'aria-label': label, onClick, ...props }, glyph)

  // A record view survives cold eviction but is released when the sheet closes.
  const anchors = new WeakMap()
  function PdfDocument({ record, slot, visible = true, t, onPosition, onSelection, onReload }) {
    const [opened, setOpened] = useState(null)
    const [activated, setActivated] = useState(visible)
    const [failure, setFailure] = useState(null)
    const [retry, setRetry] = useState(0)
    const [position, setPosition] = useState(() => ({ page: denPdfPage(anchors.get(slot)?.page ?? record.page), zoom: denPdfZoom(record.zoom) }))
    const [pageField, setPageField] = useState(() => String(position.page))
    const [presented, setPresented] = useState(null)
    const [pageFailure, setPageFailure] = useState(null)
    const [panel, setPanel] = useState(null)
    const [outline, setOutline] = useState(null), [outlineCount, setOutlineCount] = useState(100)
    const [query, setQuery] = useState('')
    const [search, setSearch] = useState(null)
    const [snippet, setSnippet] = useState('')
    const scroller = useRef(null), pageHost = useRef(null), searchAbort = useRef(null)
    const reader = useRef(null), positionRef = useRef(position), generation = useRef(0)
    const pendingPosition = useRef(null)
    const positionListener = useRef(onPosition); positionListener.current = onPosition
    const bytes = record.bytes
    const translate = key => t?.(key) ?? DEN_PDF_I18N.en[key] ?? key
    const savePosition = () => {
      const next = pendingPosition.current
      pendingPosition.current = null
      if (next) positionListener.current?.(next)
    }
    const acceptPosition = (page, zoom, count, scrolling = false) => {
      const next = { page: denPdfPage(page, count), zoom: denPdfZoom(zoom) }
      if (positionRef.current.page === next.page && positionRef.current.zoom === next.zoom) {
        if (!scrolling) savePosition()
        return
      }
      setPageField(String(next.page))
      positionRef.current = next
      setPosition(next)
      pendingPosition.current = scrolling ? next : null
      if (!scrolling) positionListener.current?.(next)
    }

    useLayoutEffect(() => () => { pendingPosition.current = null }, [bytes, slot])
    useEffect(() => { if (visible) setActivated(true) }, [visible])

    // Creating an actual Worker ourselves avoids PDF.js's fake-worker fallback;
    // CSP failures are surfaced, not worked around with eval/blob/CDN paths.
    useEffect(() => {
      if (!bytes || !activated) return
      setFailure(null)
      const current = ++generation.current
      let rawWorker, worker, task, source, active = true, cleaned = false
      const cleanup = () => {
        if (cleaned) return
        cleaned = true
        source?.range?.abort()
        // Let the task retire fonts, canvases and its message handlers first.
        // A dead/hung Worker may never answer, so cap its cleanup handshake.
        rawWorker?.removeEventListener('error', fail)
        let limit, terminated = false
        const terminate = () => {
          if (terminated) return
          terminated = true
          clearTimeout(limit)
          try { worker?.destroy() } catch {}
          rawWorker?.terminate()
        }
        if (!task) { terminate(); return }
        limit = setTimeout(terminate, 750)
        try { void Promise.resolve(task.destroy()).then(terminate, terminate) } catch { terminate() }
      }
      const fail = error => {
        if (!active) return
        active = false
        setFailure({ bytes, code: error?.name === 'PasswordException' ? 'pdfProtected' : 'pdfUnavailable' })
        cleanup()
      }
      void (async () => {
        const engine = await loadPdfEngine?.()
        if (!active) return
        const win = scroller.current?.ownerDocument.defaultView
        if (!win?.Worker || typeof engine?.PDFWorker?.create !== 'function' || typeof engine?.TextLayer !== 'function') throw Error('No PDF worker')
        const url = denPdfWorkerUrl(engine.GlobalWorkerOptions?.workerSrc, win.location.href)
        rawWorker = new win.Worker(url, { type: 'module', name: 'DSH Desk PDF' })
        rawWorker.addEventListener('error', fail, { once: true })
        worker = engine.PDFWorker.create({ port: rawWorker })
        source = denPdfSource(engine, bytes, fail)
        task = engine.getDocument({ ...denPdfDocumentOptions(undefined, worker, url), ...source })
        const document = await task.promise
        if (!active) return
        if (!Number.isSafeInteger(document.numPages) || document.numPages < 1 || document.numPages > 0x7fffffff) throw Error('Invalid PDF page count')
        const previous = positionRef.current
        acceptPosition(previous.page, previous.zoom, document.numPages)
        setOpened({ bytes, engine, document, generation: current })
      })().catch(fail)
      return () => { active = false; cleanup() }
    }, [bytes, activated, retry])

    const loaded = opened?.bytes === bytes && failure?.bytes !== bytes && opened.generation === generation.current ? opened : null
    const doc = loaded?.document ?? null
    const page = denPdfPage(position.page, doc?.numPages)
    const zoom = position.zoom
    const go = number => {
      if (!doc) return
      const target = denPdfPage(number, doc.numPages)
      reader.current?.jump(target)
      setPageField(String(target))
      acceptPosition(target, zoom, doc.numPages)
    }
    const setZoom = value => { if (doc) acceptPosition(page, value, doc.numPages) }

    useLayoutEffect(() => {
      if (!loaded) return
      const instance = createDenPdfScroll({ host: pageHost.current, scroll: scroller.current, loaded,
        initial: anchors.get(slot) ?? positionRef.current, label: translate('pdfPage'),
        onPage: number => acceptPosition(number, positionRef.current.zoom, doc.numPages, true),
        onSettled: savePosition,
        onPaint: () => setPresented({ generation: loaded.generation, count: doc.numPages }),
        onError: failed => setPageFailure(failed ? loaded.generation : null) })
      reader.current = instance
      return () => {
        if (slot && instance.initialized()) anchors.set(slot, instance.anchor())
        instance.dispose()
        reader.current = null
      }
    }, [loaded, slot])

    useLayoutEffect(() => {
      const instance = reader.current, node = scroller.current
      if (!instance || !node) return
      if (!visible) {
        instance.pause()
        // Do not put a bookmark write on the click path, or lose the last
        // page when switching away before the scrolling timer expires.
        if (!pendingPosition.current) return
        const timer = setTimeout(savePosition, 180)
        return () => clearTimeout(timer)
      }
      const win = node.ownerDocument.defaultView
      const update = () => {
        const width = denPdfFitWidth(node.clientWidth)
        if (width) instance.show(width, zoom)
      }
      const observer = typeof win?.ResizeObserver === 'function' ? new win.ResizeObserver(update) : null
      observer?.observe(node)
      update()
      return () => observer?.disconnect()
    }, [loaded, visible, zoom, slot])

    useEffect(() => {
      if (!visible || !onSelection) return
      const owner = pageHost.current?.ownerDocument
      if (!owner) return
      const choose = () => setSnippet(reader.current?.selection()?.text ?? '')
      choose()
      owner.addEventListener('selectionchange', choose)
      return () => owner.removeEventListener('selectionchange', choose)
    }, [visible, Boolean(onSelection), loaded, zoom])

    useEffect(() => {
      setOutline(null); setOutlineCount(100); setSearch(null)
      return () => searchAbort.current?.abort()
    }, [doc])
    useEffect(() => {
      if (!visible || !doc || panel !== 'outline') return
      let active = true
      void doc.getOutline().then(items => { if (active) setOutline(denPdfOutline(items)) }, () => { if (active) setOutline(false) })
      return () => { active = false }
    }, [doc, panel, visible])
    useEffect(() => {
      if (!visible || panel !== 'search') {
        searchAbort.current?.abort()
        setSearch(previous => previous?.pending ? null : previous)
      }
    }, [panel, visible])

    const submitSearch = event => {
      event.preventDefault()
      const needle = query.trim()
      if (!doc || !needle || event.nativeEvent?.isComposing) return
      searchAbort.current?.abort()
      const control = new AbortController()
      searchAbort.current = control
      const { signal } = control
      setSearch({ pending: true })
      void denPdfSearch(doc, needle, { signal, onProgress: (done, total) => setSearch({ pending: true, done, total }) })
        .then(result => { if (!signal.aborted) setSearch(result) }, () => { if (!signal.aborted) setSearch({ failed: true }) })
    }
    const goOutline = destination => {
      const epoch = loaded?.generation
      void denPdfOutlinePage(doc, destination).then(number => { if (number !== null && epoch === generation.current) go(number) }, () => {})
    }
    const painted = loaded && presented?.generation === loaded.generation ? presented : null
    const error = failure?.bytes === bytes ? failure.code
      : loaded && pageFailure === loaded.generation ? 'pdfPageUnavailable' : record.error
    const feedback = denPdfFeedback(painted, error, bytes || record.loading, visible)
    const sending = typeof onSelection === 'function'
    const divider = () => h('span', { className: 'kden-pdf-tools-divider', 'aria-hidden': true })
    const icon = path => h('svg', { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor',
      strokeWidth: 1.35, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }, h('path', { d: path }))
    const toggle = value => { setPanel(panel === value ? null : value); if (panel === 'search') setSearch(null) }
    const tools = h('div', { className: 'kden-pdf-tools', role: 'group', 'aria-label': record.name },
      button(translate('pdfPrevious'), '‹', () => go(page - 1), { disabled: !doc || page === 1 }),
      h('form', { className: 'kden-pdf-pageform', onSubmit: event => {
        event.preventDefault()
        const value = denPdfPageInput(pageField, doc?.numPages ?? 0)
        if (value !== null) go(value); else setPageField(String(page))
      } }, h('input', { className: 'kden-pdf-input', value: pageField, disabled: !doc, 'aria-label': translate('pdfPage'),
        style: { width: `${Math.max(3, String(doc?.numPages ?? '').length)}ch` },
        onChange: event => setPageField(event.target.value), inputMode: 'numeric', onBlur: () => setPageField(String(page)) }), h('span', null, `/ ${doc?.numPages ?? presented?.count ?? '–'}`)),
      button(translate('pdfNext'), '›', () => go(page + 1), { disabled: !doc || page >= doc.numPages }),
      divider(),
      button(translate('pdfZoomOut'), '−', () => setZoom(zoom - .15), { disabled: !doc || zoom <= .5 }),
      button(translate('pdfFit'), `${Math.round(zoom * 100)}%`, () => setZoom(1), { disabled: !doc }),
      button(translate('pdfZoomIn'), '+', () => setZoom(zoom + .15), { disabled: !doc || zoom >= 3 }),
      divider(),
      button(translate('pdfOutline'), icon('M5 4h8M5 8h8M5 12h8M2.5 4h.1m-.1 4h.1m-.1 4h.1'), () => toggle('outline'), { disabled: !doc, 'aria-pressed': panel === 'outline' }),
      button(translate('pdfSearch'), icon('M11 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm-1 3 3 3'), () => toggle('search'), { disabled: !doc, 'aria-pressed': panel === 'search' }),
      typeof onReload === 'function' ? button(translate('pdfReload'), '↻', () => {
        // Explicit reload also retires a stuck open or render when rereading
        // returns the same bytes. Only the same visible generation may retry.
        const needsRetry = !painted || !!error
        const at = generation.current
        void Promise.resolve(onReload()).then(ok => {
          if (ok && needsRetry && generation.current === at) setRetry(value => value + 1)
        }).catch(() => {})
      }, { disabled: record.loading }) : null,
      sending ? button(translate('pdfSendSelection'), '↪', () => {
        const quote = reader.current?.selection()
        if (visible && quote) onSelection({ ...quote, name: record.name })
      }, { disabled: !snippet || !visible || !painted, onMouseDown: event => event.preventDefault() }) : null,
      feedback.toolbar ? h('span', { className: 'kden-pdf-status kden-pdf-feedback', role: 'alert' }, translate(feedback.toolbar)) : null)
    const status = (text, role = 'status') => h('div', { className: 'kden-pdf-status', role }, text)
    const searching = panel === 'search' && doc ? h(React.Fragment, null,
      h('form', { className: 'kden-pdf-find', onSubmit: submitSearch }, h('input', { className: 'kden-pdf-input', value: query,
        'aria-label': translate('pdfFindInDocument'), spellCheck: false, onChange: event => { searchAbort.current?.abort(); setSearch(null); setQuery(event.target.value) } }),
      h('button', { type: 'submit', className: 'kden-pdf-btn', disabled: !query.trim() }, translate('pdfSearch'))),
      search ? h('div', { className: 'kden-pdf-results', 'aria-label': translate('pdfSearch') }, search.pending ? status(search.done ? `${search.done} / ${search.total}` : translate('pdfLoading'))
        : search.failed ? status(translate('pdfSearchFailed'), 'alert')
          : search.matches.length ? search.matches.map(row => button(`${translate('pdfPage')} ${row.page} · ${row.count}`, `${translate('pdfPage')} ${row.page} · ${row.count}`, () => go(row.page),
            { key: row.page, className: 'kden-pdf-btn kden-pdf-item', 'aria-current': page === row.page ? 'page' : undefined })) : status(translate('pdfNoMatches'))) : null) : null
    const contents = panel === 'outline' && doc ? h('div', { className: 'kden-pdf-results', 'aria-label': translate('pdfOutline') },
      outline === false ? status(translate('pdfOutlineFailed'), 'alert') : !outline ? status(translate('pdfLoading')) : !outline.length ? status(translate('pdfNoOutline')) : outline.slice(0, outlineCount).map((row, index) => button(row.title, row.title,
        () => goOutline(row.destination), { key: index, className: 'kden-pdf-btn kden-pdf-item', disabled: !row.destination, style: { '--kden-pdf-depth': row.depth } })),
      outline?.length > outlineCount ? button(translate('pdfMore'), translate('pdfMore'), () => setOutlineCount(n => n + 100)) : null) : null
    return h('section', { className: 'kden-pdf', 'aria-label': record.name, 'aria-hidden': !visible || undefined, inert: !visible || undefined }, h('style', null, DEN_PDF_STYLE), tools,
      contents, searching,
      h('div', { ref: scroller, className: 'kden-pdf-scroll', tabIndex: visible ? 0 : -1 },
        feedback.surface ? status(translate(feedback.surface), error ? 'alert' : 'status') : null,
        h('div', { ref: pageHost, className: 'kden-pdf-pages' })))
  }
  return function DenPdfView(props) {
    return props.record ? h(PdfDocument, { ...props, key: props.record.id }) : null
  }
}
