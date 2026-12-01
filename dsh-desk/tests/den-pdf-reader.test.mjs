import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import {
  DEN_PDF_MAX_BYTES,
  denPdfBytes, denPdfCountMatches, denPdfDocumentOptions, denPdfFeedback, denPdfFitWidth, denPdfOutline, denPdfOutlinePage, denPdfPage,
  denPdfPageInput, denPdfPixelRatio, denPdfSameFrame, denPdfSearch, denPdfSelectedText, denPdfText, denPdfWorkerUrl, denPdfZoom,
} from '../src/den-pdf-model.mjs'
import { DEN_FILE_QUOTE_LIMIT, DEN_PDF_LIMIT, denFileQuote } from '../src/den-file-model.mjs'
import { denCaptureNoteQuote } from '../src/den-file-view.mjs'
import { createDenPdfView, DEN_PDF_I18N } from '../src/den-pdf-view.mjs'

test('vendored PDF.js distribution artifacts and license are unmodified', async () => {
  for (const [filename, sha256] of Object.entries({
    'LICENSE': '0d542e0c8804e39aa7f37eb00da5a762149dc682d7829451287e11b938e94594',
    'pdf.min.mjs': '3a88402882cfa3e7e72c2c9b5149f52f0f88baf1c5b62aa11a41abdbc2072440',
    'pdf.worker.min.mjs': '1e64c8240e54735ec5913b37acd5134747799cb8c6bb3777c70adbc01232d2aa',
  })) {
    const bytes = await readFile(new URL(`../src/vendor/pdf/${filename}`, import.meta.url))
    assert.equal(createHash('sha256').update(bytes).digest('hex'), sha256)
  }
})

test('localized reader is an optional React factory and retains matching locale keys', () => {
  assert.equal(typeof createDenPdfView({}, () => assert.fail('Do not load PDF.js during factory construction')), 'function')
  assert.deepEqual(Object.keys(DEN_PDF_I18N.zh).sort(), Object.keys(DEN_PDF_I18N.en).sort())
})

test('refresh keeps valid pages, clamps a shorter rebuild, and bounds zoom and jumps', () => {
  assert.equal(denPdfPage(12, 60), 12)
  assert.equal(denPdfPage(12, 8), 8)
  assert.equal(denPdfPage(-1, 8), 1)
  assert.equal(denPdfPageInput(' 8 ', 8), 8)
  for (const text of ['', '0', '9', '-1', '1e1', '1.5', '1 2']) assert.equal(denPdfPageInput(text, 8), null, text)
  assert.equal(denPdfZoom(3.9), 3)
  assert.equal(denPdfZoom(.4), .5)
  assert.equal(denPdfZoom(1.348), 1.35)
  assert.equal(denPdfZoom(NaN), 1)
})

test('worker gets transferable bytes that do not detach the scoped source; no URL or external fetch', async () => {
  const source = Uint8Array.of(1, 2, 3)
  const bytes = denPdfBytes(source.subarray(1))
  assert.deepEqual([...bytes], [2, 3])
  structuredClone(bytes.buffer, { transfer: [bytes.buffer] })
  assert.deepEqual([...source], [1, 2, 3])
  assert.equal(denPdfBytes('file:///private/test.pdf'), null)
  assert.equal(denPdfBytes(new ArrayBuffer(DEN_PDF_MAX_BYTES + 1)), null)
  const worker = { id: 'browser-only' }
  const options = denPdfDocumentOptions(source, worker)
  assert.equal(options.worker, worker)
  assert.equal(options.data, source)
  for (const key of ['url', 'docBaseUrl', 'cMapUrl', 'iccUrl', 'standardFontDataUrl', 'wasmUrl']) assert.equal(options[key], undefined)
  for (const key of ['enableXfa', 'useWasm', 'useWorkerFetch', 'isEvalSupported']) assert.equal(options[key], false)
  await assert.rejects(new options.BinaryDataFactory().fetch({ type: 'cMap', filename: 'test' }), /disabled/u)
})

test('worker URL rejects arbitrary PDF links, other origins and script schemes', () => {
  const base = 'http://127.0.0.1:6000/'
  assert.equal(denPdfWorkerUrl('./plugins/pdf.worker.mjs', base), `${base}plugins/pdf.worker.mjs`)
  const desktopWorker = '/koishi-desk-assets/pdf-6.5.438/pdf.worker.min.mjs'
  assert.equal(denPdfWorkerUrl(desktopWorker, 'dsh-app://app/'), `dsh-app://app${desktopWorker}`)
  assert.throws(() => denPdfWorkerUrl(`dsh-app://shell${desktopWorker}`, 'dsh-app://app/'), /PDF worker/u)
  assert.throws(() => denPdfWorkerUrl('/other-worker.mjs', 'dsh-app://app/'), /PDF worker/u)
  for (const url of ['', 'data:text/javascript,0', 'file:///usr/pdf.worker.mjs', 'blob:http://127.0.0.1:6000/x',
    '//127.0.0.1:6001/worker.mjs', 'https://host/worker.mjs', 'http://user:pass@127.0.0.1:6000/x', '/worker.mjs#foo']) {
    assert.throws(() => denPdfWorkerUrl(url, base), /PDF worker/u, url)
  }
})

test('only initial PDF paint can show opening or a full-surface error', () => {
  assert.deepEqual(denPdfFeedback(null, null, true, true), { surface: 'pdfLoading', toolbar: null })
  assert.deepEqual(denPdfFeedback(null, null, true, false), { surface: null, toolbar: null })
  assert.deepEqual(denPdfFeedback(null, 'pdfProtected', true, true), { surface: 'pdfProtected', toolbar: null })
  const painted = { page: 3 }
  assert.deepEqual(denPdfFeedback(painted, null, true, true), { surface: null, toolbar: null })
  assert.deepEqual(denPdfFeedback(painted, null, true, false), { surface: null, toolbar: null })
  assert.deepEqual(denPdfFeedback(painted, 'pdfUnavailable', true, true), { surface: null, toolbar: 'pdfUnavailable' })
})

test('PDF paint identity is stable across redundant fit and visibility signals', () => {
  const fit = denPdfFitWidth(735.9)
  const frame = { docGeneration: 1, page: 3, zoom: 1, viewWidth: fit }
  assert.equal(fit, 719)
  assert.equal(denPdfFitWidth(0), 0)
  assert.equal(denPdfSameFrame(frame, { ...frame, viewWidth: denPdfFitWidth(735.1) }), true)
  assert.equal(denPdfSameFrame(frame, { ...frame, docGeneration: 2 }), false)
  assert.equal(denPdfSameFrame(frame, { ...frame, zoom: 1.15 }), false)
  assert.equal(denPdfSameFrame(frame, { ...frame, page: 4 }), false)
  assert.equal(denPdfSameFrame(frame, { ...frame, viewWidth: denPdfFitWidth(775) }), false)
})

test('HiDPI page render remains within canvas pixel and axis limits', () => {
  assert.equal(denPdfPixelRatio(650, 840, 4), 2)
  const large = denPdfPixelRatio(4000, 6000, 3)
  assert.ok(large > 0 && 4000 * 6000 * large ** 2 <= 12_000_001)
  const narrow = denPdfPixelRatio(10000, 60, 3)
  assert.ok(10000 * narrow <= 8192)
  assert.equal(denPdfPixelRatio(50000, 100, 1), 0)
  assert.equal(denPdfPixelRatio(0, 100, 1), 0)
})

test('search uses selectable PDF text across runs/lines, on all pages with cancellation', async () => {
  const body = denPdfText([{ str: 'con' }, { str: 'straint', hasEOL: true }, { str: 'ALgebra' }])
  assert.equal(denPdfCountMatches(body, 'Constraint algebra'), 1)
  assert.equal(denPdfCountMatches('ﬁeld FIeld', 'ﬁeld'), 2)
  assert.equal(denPdfCountMatches('literal a+b', 'a+b'), 1)
  let loaded = 0
  const doc = { numPages: 1050, async getPage(page) {
    assert.equal(page, ++loaded)
    return { async getTextContent() { return { items: [{ str: page === 2 ? 'constraint algebra plus constraint algebra' : page === 1049 ? 'algebra' : '' }] } } }
  } }
  assert.deepEqual(await denPdfSearch(doc, 'algebra'), { matches: [{ page: 2, count: 2 }, { page: 1049, count: 1 }], partial: false })
  assert.equal(loaded, 1050)
  assert.equal(denPdfCountMatches('a'.repeat(256) + 'y', 'a'.repeat(256) + 'x'), 0)
  const abort = new AbortController()
  loaded = 0
  await assert.rejects(denPdfSearch(doc, 'algebra', { signal: abort.signal, onProgress: () => abort.abort() }), { name: 'AbortError' })
  assert.equal(loaded, 20)
})

test('a long or deeply nested outline keeps its final destination and complete title', () => {
  const finalTitle = 'Long chapter '.repeat(30).trim(), leaf = { title: finalTitle, dest: [700] }
  let branch = leaf
  for (let i = 0; i < 17; i++) branch = { title: `Part ${i}`, items: [branch] }
  const rows = denPdfOutline([...Array.from({ length: 501 }, (_, i) => ({ title: `Appendix ${i}` })), branch])
  assert.equal(rows.length, 519)
  assert.deepEqual(rows.at(-1), { title: finalTitle, depth: 17, destination: [700] })
})

test('outline contents yield safe internal destinations only', async () => {
  const root = denPdfOutline([{ title: 'External', url: 'https://example.test', action: 'Print', items: [
    { title: 'Internal', dest: [{ num: 4, gen: 0 }, { name: 'Fit' }] },
  ] }])
  assert.deepEqual(root, [{ title: 'External', depth: 0, destination: null },
    { title: 'Internal', depth: 1, destination: [{ num: 4, gen: 0 }, { name: 'Fit' }] }])
  const fixture = { numPages: 5, getDestination: async name => name === 'anchor' ? [3] : null, getPageIndex: async ref => ref.num - 1 }
  assert.equal(await denPdfOutlinePage(fixture, root[0].destination), null)
  assert.equal(await denPdfOutlinePage(fixture, root[1].destination), 4)
  assert.equal(await denPdfOutlinePage(fixture, 'anchor'), 4)
  assert.equal(await denPdfOutlinePage(fixture, [9]), null)
  assert.equal(await denPdfOutlinePage(fixture, { action: 'launch', url: 'file:///etc/passwd' }), null)
})

test('PDF quote preserves all selected text, including beyond the former 8192 cap', () => {
  assert.equal(DEN_PDF_MAX_BYTES, DEN_PDF_LIMIT)
  const outside = {}, a = {}, b = {}
  const layer = { contains: node => node === a || node === b }
  const range = { startContainer: a, endContainer: b }
  let text = '  ' + 'T'.repeat(9_000) + '𝕏\n'
  const selection = { isCollapsed: false, rangeCount: 1, getRangeAt: () => range, toString: () => text }
  const file = { name: 'quote.pdf', type: 'pdf' }, snapshot = { opened: true }
  assert.equal(denPdfSelectedText(selection, layer), text)
  assert.deepEqual(denFileQuote(file, { text, page: 4 }), { text, source: 'quote.pdf · 4' })
  text = 'T'.repeat(DEN_FILE_QUOTE_LIMIT + 1)
  assert.equal(denPdfSelectedText(selection, layer), text)
  assert.equal(denCaptureNoteQuote(file, { text, page: 4 }, snapshot, () => snapshot).tooLong, true)
  range.endContainer = outside
  assert.equal(denPdfSelectedText(selection, layer), '')
})
