export const DEN_PDF_ASSET_BASE = '/koishi-desk-assets/pdf-6.5.438/'
export const DEN_PDF_MIN_ZOOM = 0.5
export const DEN_PDF_MAX_ZOOM = 3

export function denPdfZoom(value) {
  return Number.isFinite(value) ? Math.min(DEN_PDF_MAX_ZOOM, Math.max(DEN_PDF_MIN_ZOOM, Math.round(value * 100) / 100)) : 1
}

export function denPdfPage(value, count = Number.MAX_SAFE_INTEGER) {
  return Math.min(Math.max(1, count), Number.isSafeInteger(value) && value > 0 ? value : 1)
}

export function denPdfPageInput(text, count) {
  if (typeof text !== 'string' || !/^\d+$/u.test(text.trim())) return null
  const value = Number(text)
  return Number.isSafeInteger(value) && value > 0 && value <= count ? value : null
}

export function denPdfBytes(source) {
  const value = source instanceof Uint8Array ? source : source instanceof ArrayBuffer ? new Uint8Array(source) : null
  if (!value?.byteLength) return null
  // PDF.js transfers the buffer to its worker. The source belongs to the file
  // board and must remain usable for retry, refresh and other views.
  return new Uint8Array(value)
}

// Only the trusted, version-bound local reader supplies ranges. PDF.js sees
// bytes, never a file path, a URL or the Desktop bridge.
export function denPdfSource(engine, source, fail) {
  if (typeof source?.readRange !== 'function') {
    const data = denPdfBytes(source)
    if (!data) throw Error('Invalid PDF bytes')
    return { data }
  }
  const life = new AbortController()
  const range = new engine.PDFDataRangeTransport(source.byteLength, source.initial.slice(), true)
  range.abort = () => life.abort()
  range.requestDataRange = (begin, end) => {
    if (life.signal.aborted) return
    void source.readRange(begin, end, life.signal).then(bytes => {
      if (!life.signal.aborted) range.onDataRange(begin, bytes)
    }).catch(error => {
      if (life.signal.aborted) return
      life.abort()
      fail(error)
    })
  }
  return { range, rangeChunkSize: source.initial.length, disableRange: false }
}

class DenPdfOfflineBinaryFactory {
  fetch() { return Promise.reject(new Error('PDF optional external resources are disabled')) }
}

export function denPdfDocumentOptions(data, worker, workerUrl) {
  // Even with WASM disabled, PDF.js uses wasmUrl for its pinned JS fallback.
  // Resolve from the validated worker's application origin, not from the PDF.
  return { data, worker, wasmUrl: new URL(DEN_PDF_ASSET_BASE, workerUrl).href,
    enableXfa: false, isEvalSupported: false, useWasm: false, useWorkerFetch: false,
    enableHWA: false, disableWorkerRendering: true, disableAutoFetch: true, disableStream: true, disableRange: true,
    // PDF.js may downsample large images; do not silently omit them with maxImageSize.
    BinaryDataFactory: DenPdfOfflineBinaryFactory, canvasMaxAreaInBytes: 64_000_000 }
}

/** The only executed URL is the pinned engine worker, never a document URL. */
export function denPdfWorkerUrl(source, base) {
  const origin = new URL(base)
  if (typeof source !== 'string' || !source) throw new Error('No PDF worker')
  const url = new URL(source, origin)
  const web = ['https:', 'http:'].includes(origin.protocol) && url.protocol === origin.protocol && url.origin === origin.origin
  const desktop = origin.protocol === 'dsh-app:' && origin.host === 'app'
    && url.protocol === 'dsh-app:' && url.host === 'app'
    && url.pathname === DEN_PDF_ASSET_BASE + 'pdf.worker.min.mjs' && !url.search
  if ((!web && !desktop) || url.username || url.password || url.hash) {
    throw new Error('PDF worker must be a same-origin application asset')
  }
  return url.href
}

// Keep a completed frame through temporary visibility/measurement changes.
// Replacement work can be skipped when all actual rendering inputs match.
export function denPdfSameFrame(previous, next) {
  return Boolean(previous && next && previous.docGeneration === next.docGeneration
    && previous.page === next.page && previous.zoom === next.zoom && previous.viewWidth === next.viewWidth)
}

export function denPdfFitWidth(clientWidth, inset = 16) {
  if (!Number.isFinite(clientWidth) || clientWidth <= inset) return 0
  return Math.floor(clientWidth - inset)
}

// Never replace a completed page with an opening/error placeholder. A later
// failure is a compact notice outside the scroller, not a document surface.
export function denPdfFeedback(presented, error, requested, visible) {
  return {
    surface: presented ? null : error || (requested && visible ? 'pdfLoading' : null),
    toolbar: presented && error ? error : null,
  }
}

const denPdfDimensions = (width, height) => Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0
// Leave headroom for scroll chrome below Chromium's layout coordinate limit.
const DEN_PDF_LAYOUT_AXIS = 2 ** 24

export function denPdfViewportScale(width, height, viewWidth, zoom) {
  if (!denPdfDimensions(width, height) || !denPdfDimensions(viewWidth, zoom)) return 0
  const scale = Math.min(viewWidth * zoom / width, DEN_PDF_LAYOUT_AXIS / Math.max(width, height))
  return Number.isFinite(scale) ? scale : 0
}

export function denPdfPixelRatio(width, height, dpr) {
  if (!denPdfDimensions(width, height)) return 0
  const areaRatio = Math.sqrt(12_000_000) / Math.sqrt(width) / Math.sqrt(height)
  return Math.min(Number.isFinite(dpr) && dpr > 0 ? dpr : 1, 2, 8192 / width, 8192 / height, areaRatio)
}

function denPdfNormalized(value) {
  return value.normalize('NFKC').replace(/[\u00ad\u200b\ufeff]/gu, '').replace(/\s+/gu, ' ').toLowerCase().trim()
}

export function denPdfText(items) {
  const out = []
  for (const item of items ?? []) {
    if (typeof item?.str !== 'string') continue
    // PDF.js inserts its own whitespace items. Extra separators would split
    // words when a font change or kern creates adjacent text runs.
    out.push(item.str, item.hasEOL ? '\n' : '')
  }
  return out.join('')
}

export function denPdfCountMatches(pageText, query) {
  const needle = denPdfNormalized(String(query ?? ''))
  if (!needle) return 0
  const hay = denPdfNormalized(pageText)
  let offset = 0, count = 0
  for (;;) {
    const found = hay.indexOf(needle, offset)
    if (found < 0) break
    count++
    offset = found + needle.length
  }
  return count
}

export async function denPdfSearch(document, query, { signal, onProgress } = {}) {
  const pages = document.numPages
  const matches = []
  for (let page = 1; page <= pages; page++) {
    signal?.throwIfAborted()
    const proxy = await document.getPage(page)
    signal?.throwIfAborted()
    const { items } = await proxy.getTextContent()
    signal?.throwIfAborted()
    const count = denPdfCountMatches(denPdfText(items), query)
    if (count) matches.push({ page, count })
    if (page === pages || page % 20 === 0) onProgress?.(page, pages)
  }
  return { matches }
}

/** Retain internal named/explicit destinations, never URLs or actions. */
export function denPdfOutline(items) {
  const outline = [], seen = new WeakSet()
  const stack = Array.isArray(items) ? [{ items, at: 0 }] : []
  while (stack.length) {
    const frame = stack.at(-1)
    if (frame.at >= frame.items.length) { stack.pop(); continue }
    const item = frame.items[frame.at++]
    if (!item || typeof item !== 'object' || seen.has(item)) continue
    seen.add(item)
    const title = typeof item.title === 'string' ? item.title.trim() : ''
    if (title) outline.push({ title, depth: stack.length - 1, destination: item.dest ?? null })
    if (Array.isArray(item.items) && item.items.length) stack.push({ items: item.items, at: 0 })
  }
  return outline
}

export async function denPdfOutlinePage(document, destination) {
  const target = Array.isArray(destination) ? destination : typeof destination === 'string' ? await document.getDestination(destination) : null
  if (!Array.isArray(target) || !target.length) return null
  const ref = target[0]
  const index = Number.isSafeInteger(ref) ? ref : (ref && Number.isSafeInteger(ref.num) && Number.isSafeInteger(ref.gen))
    ? await document.getPageIndex(ref) : -1
  return Number.isSafeInteger(index) && index >= 0 && index < document.numPages ? index + 1 : null
}

/** Reject selections spanning other boards or stale text layers; mark clipping. */
export function denPdfSelectedText(selection, layer) {
  if (!selection || !layer || selection.isCollapsed || selection.rangeCount !== 1) return ''
  const range = selection.getRangeAt(0)
  if (!layer.contains(range.startContainer) || !layer.contains(range.endContainer)) return ''
  const text = selection.toString()
  return text.trim() ? text : ''
}
