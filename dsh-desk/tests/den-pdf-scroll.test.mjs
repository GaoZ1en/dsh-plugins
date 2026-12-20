import test from 'node:test'
import assert from 'node:assert/strict'
import { createDenPdfScroll, denPdfLayout, denPdfPageCache, denPdfWork } from '../src/den-pdf-scroll.mjs'

test('mixed paper sizes are discovered lazily without shifting the reading anchor', () => {
  const model = denPdfLayout(500)
  model.resize(830)
  model.restore({ page: 454, fraction: .37, horizontal: .16 })
  const sizes = new Map([[454, 1.2], [453, .75], [455, 1.4], [13, .6], [499, 2]])
  for (const [page, ratio] of sizes) {
    assert.ok(model.measure(page, ratio))
    assert.ok(!model.measure(page, ratio))
    assert.equal(model.anchor().page, 454)
    assert.ok(Math.abs(model.anchor().fraction - .37) < 1e-10)
    assert.equal(model.left, 132.8)
  }
  let sum = 0
  for (let i = 1; i <= 500; i++) {
    assert.ok(Math.abs(sum - model.offset(i)) < 1e-7)
    sum += 830 * (sizes.get(i) ?? 1.2) + 10
  }
  assert.ok(Math.abs(sum - 10 - model.total) < 1e-7)
  const anchor = model.anchor(), y = model.top
  assert.equal(model.resize(830), false)
  assert.equal(model.top, y)
  model.resize(1000)
  assert.equal(model.anchor().page, anchor.page)
  assert.ok(Math.abs(model.anchor().fraction - anchor.fraction) < 1e-10)
  assert.equal(model.left, 160)
  model.restore({page: 504})
  assert.equal(model.anchor().page, 500)
})

test('visible pages outrank prediction, scroll direction biases prefetch and jumps skip intervening pages', () => {
  const model = denPdfLayout(500)
  model.resize(600); model.measure(1, 1.5)
  assert.deepEqual(model.window(700), { current: 1, visible: 1, pages: [1, 2, 3] })
  model.move(800, 0)
  assert.deepEqual(model.window(700), { current: 2, visible: 2, pages: [1, 2, 3, 4] })
  model.restore({ page: 225 })
  assert.deepEqual(model.window(700, -1).pages, [225, 224, 223, 226])
  assert.deepEqual(model.window(700, 1).pages, [225, 226, 227, 224])
  model.restore({ page: 500 })
  assert.deepEqual(model.window(700).pages, [500, 499])
})

test('same-size discovery is a no-op; measuring later pages leaves both scroll axes alone', () => {
  const layout = denPdfLayout(500)
  layout.resize(790); layout.measure(1, 1.5)
  layout.move(24500.5, 125.5)
  const before = layout.anchor()
  assert.equal(layout.measure(19, 1.5), false)
  assert.equal(layout.measure(30, 1.2), true)
  assert.deepEqual([layout.top, layout.left], [24500.5, 125.5])
  assert.equal(layout.measure(5, .8), true)
  assert.equal(layout.top, 24500.5 - 790 * .7)
  assert.deepEqual(layout.anchor(), before)
})

test('visible raster outranks speculative work, not another visible raster; a warm reversal does not restart painting', () => {
  const layout = denPdfLayout(500)
  layout.resize(500); layout.measure(1, 1)
  layout.restore({ page: 20, fraction: .9 })
  const next = layout.window(400, 1)
  assert.equal(next.current, 21)
  const all = () => true
  assert.deepEqual(denPdfWork(next, all, 22), { page: 21, cancel: true })
  assert.deepEqual(denPdfWork(next, all, 20), { page: 21, cancel: false })
  const cold = page => page !== 20 && page !== 21
  assert.deepEqual(denPdfWork(next, cold), { page: 22, cancel: false })
  assert.deepEqual(denPdfWork(layout.window(400, -1), cold, 22), { page: 19, cancel: false })
  assert.deepEqual(denPdfWork(next, () => false), { page: undefined, cancel: false })
  layout.restore({page: 480})
  assert.deepEqual(denPdfWork(layout.window(400), cold, 22), { page: 480, cancel: true })
})

test('in-flight paint also fits the budget; only an unprotected victim is reclaimed', () => {
  const dropped = []
  const cache = denPdfPageCache(row => dropped.push(row.page))
  const entries = [1, 2, 3, 4, 5, 6, 7, 8]
  for (const page of entries) cache.set({ page, pixels: 4_000_000 }, entries)
  cache.reserve(9, [1, 2, 3, 9])
  assert.deepEqual(dropped, [4]); assert.equal(cache.size, 7)
  assert.equal(cache.pixels + 4_000_000, 32_000_000)
  cache.set({ page: 9, pixels: 4_000_000 }, [1, 2, 3, 9])
  cache.reserve(2, [1, 2, 3, 5, 6, 7, 8, 9])
  assert.deepEqual(dropped, [4, 2])
  assert.throws(() => cache.set({ page: 2, pixels: 4_000_001 }, []), /budget/)
  assert.equal(cache.size, 7)
  cache.clear(); assert.equal(dropped.length, 9)
})

test('last page remains reachable even when the viewport holds multiple whole pages', () => {
  const model = denPdfLayout(8)
  model.resize(300); model.measure(1, 1.3)
  model.move(model.total - 950, 0)
  assert.equal(model.window(950).current, 8)
  assert.equal(model.window(950, -1, 7).current, 7)
  assert.equal(model.window(950, 1, 8).current, 8)
  model.move(0, 0)
  assert.equal(model.window(950, -1, 8).current, 1)
  const slides = denPdfLayout(120)
  slides.resize(100); slides.measure(1, .55)
  slides.move(slides.total - 900, 0)
  assert.equal(slides.window(900).current, 120)
  assert.equal(slides.window(900, -1, 119).current, 119)
  assert.equal(slides.window(900).pages.length, 8)
})

test('500-page forward and backward traversal retains at most eight canvases and releases every replacement', t => {
  const model = denPdfLayout(500), released = new Set()
  const cache = denPdfPageCache(frame => { assert.ok(!released.has(frame)); released.add(frame) })
  let created = 0, peak = 0
  model.resize(960)
  for (const direction of [1, -1]) {
    for (let i = 1; i <= 500; i++) {
      const number = direction === 1 ? i : 501 - i
      model.restore({ page: number })
      model.measure(number, (i % 5 === 0 ? .75 : 1.3))
      const { pages } = model.window(950, direction)
      for (const page of pages) {
        if (cache.get(page)) cache.touch(page)
        else {
          cache.reserve(page, pages)
          assert.ok(cache.size < 8 && cache.pixels <= 28_000_000)
          cache.set({ page, pixels: 4_000_000 }, pages); created++
        }
      }
      assert.ok(cache.size <= 8 && cache.pixels <= 32_000_000)
      assert.equal(cache.size + released.size, created)
      assert.ok(pages.every(page => cache.get(page)))
      peak = Math.max(peak, cache.pixels)
    }
  }
  cache.set({page: 1, pixels: 500_000}, [1]); created++
  assert.equal(cache.pixels, 28_500_000)
  cache.clear(); assert.equal(cache.size, 0); assert.equal(cache.pixels, 0)
  assert.equal(released.size, created)
  t.diagnostic(`${created} surfaces retired, peak ${peak} cached pixels`)
})

// Exercise the real scheduler, without a browser clock or a PDF worker.
test('scrolling does not write back offsets; stalled text/range never block a jump, failures do not spin', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const frames = new Set(), canvases = [], paints = [], reads = [], released = [], saved = [], errors = []
  let next, y = 0, writes = 0, cancelText = 0
  const element = () => ({ style: { setProperty() {} }, setAttribute() {},
    append(node) { node.parentNode = this }, remove() { this.parentNode = null } })
  const ownerDocument = {
    defaultView: { devicePixelRatio: 2, requestAnimationFrame(fn) { frames.add(fn); return fn }, cancelAnimationFrame(fn) { frames.delete(fn) } },
    createElement(tag) { const node = element(); if (tag === 'canvas') canvases.push(node); return node },
  }
  const scroll = { clientHeight: 416, scrollLeft: 0,
    get clientWidth() { throw Error('layout on scroll') },
    get scrollTop() { return y }, set scrollTop(value) { writes++; y = value },
    addEventListener(_, fn) { next = fn }, removeEventListener() { next = null } }
  const host = { ownerDocument, style: {}, insertBefore() {} }
  const text = Promise.withResolvers(), pending = Promise.withResolvers()
  const loaded = {
    engine: { TextLayer: class {
      render() { return text.promise }
      cancel() { cancelText++ }
    } },
    document: { numPages: 500, async getPage(page) {
      reads.push(page)
      if (page === 4) await pending.promise
      return {
        getViewport: ({ scale }) => ({ width: 500 * scale, height: 500 * scale }),
        render() { paints.push(page); if (page === 480) throw Error('corrupt page'); return { promise: Promise.resolve() } },
        streamTextContent() {}, cleanup() { released.push(page) },
      }
    } },
  }
  const reader = createDenPdfScroll({ host, scroll, loaded, initial: { page: 1 }, label: 'page',
    onPage() {}, onPaint() {}, onError: value => errors.push(value), onSettled: (page, anchor) => saved.push([page, anchor.page]) })
  async function pump() {
    for (let step = 0; frames.size; step++) {
      assert.ok(step < 20, 'scheduler must quiesce')
      for (const fn of [...frames]) { frames.delete(fn); fn() }
      await new Promise(resolve => setImmediate(resolve))
    }
  }
  reader.show(500, 1); await pump()
  assert.deepEqual(paints, [1, 2, 3])
  const oldWrites = writes
  y = 580.5; next(); await pump()
  assert.equal(cancelText, 1)
  assert.equal(reads.at(-1), 4)
  assert.equal(writes, oldWrites)
  t.mock.timers.tick(179); await pump(); assert.deepEqual(saved, [])
  t.mock.timers.tick(1); await pump(); assert.deepEqual(saved, [[2, 2]])
  reader.jump(480); await pump()
  assert.equal(paints.filter(page => page === 480).length, 1)
  assert.deepEqual(errors, [true])
  reader.jump(2); await pump()
  assert.deepEqual(errors, [true, false])
  reader.pause(); reader.dispose()
  pending.resolve(); text.resolve()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(frames.size, 0)
  assert.equal(released.length, reads.length)
  assert.ok(canvases.every(node => node.width === 0 && node.height === 0))
})
