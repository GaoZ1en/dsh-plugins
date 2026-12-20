import { denPdfPage, denPdfPixelRatio, denPdfSelectedText, denPdfViewportScale } from './den-pdf-model.mjs'

const GAP = 10
const MAX_PAGES = 8
const MAX_PIXELS = 32_000_000
const PAGE_PIXELS = MAX_PIXELS / MAX_PAGES

// Lazy page geometry. Until a page is visited, estimate its aspect from the
// first measured sheet. A sparse prefix tree stores only deviations, not DOM
// boxes or PDFPageProxies. Jumping to page 500 does not load pages 1–499.
export function denPdfLayout(count) {
  let estimate = 1.414, width = 1, top = 0, left = 0
  const ratios = new Map(), sums = new Map()
  const height = page => width * (ratios.get(page) ?? estimate)
  function offset(page) {
    let extra = 0
    for (let i = page - 1; i > 0; i -= i & -i) extra += sums.get(i) ?? 0
    return (page - 1) * (width * estimate + GAP) + width * extra
  }
  function at(y) {
    if (!sums.size) {
      const guess = 1 + Math.floor(y / (width * estimate + GAP))
      // Division can round just below an exact fractional page boundary.
      return Math.min(count, offset(guess + 1) <= y ? guess + 1 : guess)
    }
    let low = 1, high = count
    while (low < high) {
      const mid = Math.ceil((low + high) / 2)
      if (offset(mid) <= y) low = mid
      else high = mid - 1
    }
    return low
  }
  function anchor() {
    const page = at(top)
    return { page, fraction: (top - offset(page)) / (height(page) + GAP), horizontal: left / width }
  }
  function restore({ page, fraction = 0, horizontal = 0 }) {
    page = denPdfPage(page, count)
    top = offset(page) + fraction * (height(page) + GAP)
    left = horizontal * width
  }
  return {
    offset, height, anchor, restore,
    get top() { return top }, get left() { return left }, get width() { return width },
    get total() { return offset(count + 1) - GAP },
    move(y, x) { top = Math.max(0, y); left = Math.max(0, x) },
    resize(next) {
      if (next === width) return false
      const saved = anchor()
      width = next
      restore(saved)
      return true
    },
    measure(page, ratio) {
      if (ratios.has(page)) return false
      const first = !ratios.size
      const changed = ratio !== estimate
      const saved = changed && (first || offset(page) < top) ? anchor() : null
      if (first) estimate = ratio
      ratios.set(page, ratio)
      const diff = ratio - estimate
      if (diff) for (let i = page; i <= count; i += i & -i) sums.set(i, (sums.get(i) ?? 0) + diff)
      if (saved) restore(saved)
      return changed
    },
    window(viewHeight, direction = 1, target) {
      const end = top + viewHeight
      let first = at(top + GAP)
      // An unusually tall viewport can exceed the canvas budget. Never
      // lose a destination clamped to the last scrollable position.
      const focus = target ?? (top > 0 && end >= this.total - 1 ? count : 0)
      if (focus >= first + MAX_PAGES && offset(focus) < end) first = focus - MAX_PAGES + 1
      const pages = [first]
      let last = first
      while (last < count && offset(last + 1) < end && pages.length < MAX_PAGES) pages.push(++last)
      const visible = pages.length
      // Warm a second sheet in the direction of travel *before* crossing
      // the boundary. Keep one reverse neighbor for short reversals.
      const adjacent = direction < 0 ? [first - 1, first - 2, last + 1] : [last + 1, last + 2, first - 1]
      for (const page of adjacent) {
        if (page > 0 && page <= count && pages.length < MAX_PAGES) pages.push(page)
      }
      // Keep the previous page number until most of it has left the viewport.
      let current = first < last && offset(first + 1) - top < Math.min(viewHeight / 2, height(first) / 2) ? first + 1 : first
      if (last === count && top > 0 && end >= this.total - 1) current = count
      if (target >= first && target <= last) current = target
      return { current, pages, visible }
    },
  }
}

// Own the heavy resources separately from the geometry. Protected entries
// are currently in view. The spare LRU space makes a short reversal free.
export function denPdfPageCache(release) {
  const frames = new Map()
  let pixels = 0
  function remove(page) {
    const entry = frames.get(page)
    if (!entry) return
    pixels -= entry.pixels
    frames.delete(page)
    release(entry)
  }
  return {
    get: page => frames.get(page), values: () => frames.values(),
    get pixels() { return pixels }, get size() { return frames.size },
    touch(page) {
      const entry = frames.get(page)
      if (entry) { frames.delete(page); frames.set(page, entry) }
    },
    // Reserve the in-flight canvas too. At full capacity one of the slots
    // must be outside the requested window, or an old-scale replacement.
    reserve(page, keep) {
      if (frames.size < MAX_PAGES) return
      for (const id of frames.keys()) if (!keep.includes(id)) { remove(id); return }
      remove(page)
    },
    set(entry, keep) {
      if (!(entry.pixels > 0 && entry.pixels <= PAGE_PIXELS)) throw Error('PDF page exceeds surface budget')
      remove(entry.page)
      frames.set(entry.page, entry)
      pixels += entry.pixels
      for (const page of frames.keys()) {
        if (frames.size <= MAX_PAGES && pixels <= MAX_PIXELS) break
        if (!keep.includes(page)) remove(page)
      }
      if (frames.size > MAX_PAGES) remove(frames.keys().next().value)
    },
    clear() { for (const page of frames.keys()) remove(page) },
  }
}

// Keep useful work through direction changes. Only a newly uncovered page
// preempts a speculative raster, never another equally speculative neighbor.
export function denPdfWork(plan, missing, running) {
  const { pages, current, visible } = plan
  const urgent = missing(current) ? current : pages.slice(0, visible).find(missing)
  const index = pages.indexOf(running)
  return { page: urgent ?? pages.slice(visible).find(missing),
    cancel: running != null && (index < 0 || (urgent != null && index >= visible)) }
}

export function createDenPdfScroll({ host, scroll, loaded, initial, label, onPage, onPaint, onError, onSettled }) {
  const { document: doc, engine } = loaded
  const owner = host.ownerDocument, win = owner.defaultView
  const layout = denPdfLayout(doc.numPages)
  let alive = true, shown = false, ready = false, scheduled, running, selecting, version = 0, settle
  let viewHeight = 0, viewWidth = 0, direction = 1, current = initial.page, dpr = 0, error = false, target = initial.target
  let moved = false, programmed = false, abandonedRead
  const cache = denPdfPageCache(frame => {
    if (selecting?.frame === frame) cancel(selecting)
    frame.sheet.remove()
    frame.canvas.width = frame.canvas.height = 0
  })
  const failed = new Set()
  const plan = () => layout.window(viewHeight, direction, target)
  const bookmark = () => ({ ...layout.anchor(), target })
  const valid = job => alive && shown && !job.cancelled && version === job.version
  function cancel(job) {
    if (!job || job.cancelled) return
    job.cancelled = true
    try { job.paint?.cancel() } catch {}
    try { job.layer?.cancel() } catch {}
    // getPage itself is not cancellable. A stalled speculative range must
    // not keep the only raster slot occupied after jumping elsewhere.
    if (job === running && !job.paint && !abandonedRead) {
      abandonedRead = job
      running = null
    }
  }
  function place(frame) {
    const style = frame.sheet.style
    style.top = `${layout.offset(frame.page)}px`
    style.width = `${layout.width}px`
    style.height = `${layout.height(frame.page)}px`
    if (frame.version !== version) frame.text?.remove()
  }
  // Apply offset corrections only if a measurement before the viewport
  // changed its origin. Never force layout by reading back a just-written
  // scrollTop; a native scroll event reconciles subpixel rounding.
  function align(oldY, oldX) {
    layout.move(Math.min(layout.top, layout.total - viewHeight), Math.min(layout.left, layout.width - viewWidth))
    if (Math.abs(layout.top - oldY) > .01) { programmed = true; scroll.scrollTop = layout.top }
    if (Math.abs(layout.left - oldX) > .01) { programmed = true; scroll.scrollLeft = layout.left }
  }
  function measure(page, ratio) {
    const oldY = layout.top, oldX = layout.left
    if (!layout.measure(page, ratio)) return
    host.style.height = `${layout.total}px`
    for (const frame of cache.values()) {
      if (frame.page > page) frame.sheet.style.top = `${layout.offset(frame.page)}px`
    }
    if (target) layout.restore({ page: target })
    align(oldY, oldX)
  }
  function schedule() {
    if (!alive || !shown || scheduled !== undefined) return
    scheduled = win.requestAnimationFrame(update)
  }
  function deferText() {
    clearTimeout(settle)
    settle = setTimeout(() => { settle = null; schedule() }, 180)
  }
  function update() {
    scheduled = undefined
    if (!alive || !shown) return
    const next = plan()
    if (current !== next.current) { current = next.current; onPage(current) }
    if (moved && !settle) { moved = false; onSettled?.(current, bookmark()) }
    const bad = failed.has(current)
    if (bad !== error) { error = bad; onError(bad) }
    const missing = page => !failed.has(page) && cache.get(page)?.version !== version
    const visible = next.pages.slice(0, next.visible)
    if (!ready && visible.some(page => cache.get(page)?.version === version)) { ready = true; onPaint() }
    const work = denPdfWork(next, missing, running?.page)
    if (work.cancel) cancel(running)
    if (selecting && (settle || !visible.includes(selecting.page))) cancel(selecting)
    if (work.page && !running) {
      for (const page of visible) cache.touch(page)
      const job = running = { page: work.page, version }
      void render(job).catch(() => {
        if (valid(job)) failed.add(job.page)
      }).finally(() => {
        if (running === job) running = null
        if (abandonedRead === job) abandonedRead = null
        schedule()
      })
    }
    // Text can be thousands of spans. Do not inflate the accessibility tree
    // or restart a text stream while the next canvas is still warming up.
    if (settle || running || selecting) return
    for (const frame of cache.values()) {
      if (!frame.text) continue
      const needed = frame.version === version && visible.includes(frame.page)
      if (!needed && frame.text.parentNode) frame.text.remove()
      else if (needed && !frame.text.parentNode) frame.sheet.append(frame.text)
    }
    const frame = visible.map(page => cache.get(page)).find(row => row?.version === version && !row.settled)
    if (!frame) return
    const job = selecting = { page: frame.page, version, frame }
    void renderText(job).catch(() => {
      // A corrupt text stream cannot poison a painted page or retry forever.
      if (valid(job)) frame.settled = true
    }).finally(() => {
      selecting = null
      schedule()
    })
  }
  async function renderText(job) {
    const { page, frame } = job
    const proxy = await doc.getPage(page)
    let text
    try {
      if (!valid(job)) return
      text = owner.createElement('div')
      text.className = 'kden-pdf-text'
      text.setAttribute('aria-label', `${label} ${page}`)
      frame.sheet.append(text)
      job.layer = new engine.TextLayer({ textContentSource: proxy.streamTextContent(), container: text, viewport: frame.viewport })
      await job.layer.render()
      if (!valid(job)) return
      frame.text = text
      frame.settled = true
    } finally {
      if (text && text !== frame.text) text.remove()
      try { proxy.cleanup() } catch { /* document may already be closed */ }
    }
  }
  async function render(job) {
    const { page } = job
    const proxy = await doc.getPage(page)
    let canvas
    try {
      if (!valid(job)) return
      const base = proxy.getViewport({ scale: 1 })
      const factor = denPdfViewportScale(base.width, base.height, layout.width, 1)
      if (!factor) throw Error('Invalid PDF dimensions')
      const viewport = proxy.getViewport({ scale: factor })
      const { width, height } = viewport
      measure(page, height / layout.width)
      const keep = plan().pages
      if (!keep.includes(page)) return
      const ratio = Math.min(denPdfPixelRatio(width, height, dpr), Math.sqrt(PAGE_PIXELS / width / height))
      if (!ratio) throw Error('Invalid PDF scale')
      cache.reserve(page, keep)
      canvas = owner.createElement('canvas')
      canvas.setAttribute('aria-hidden', 'true')
      canvas.width = Math.max(1, Math.floor(width * ratio))
      canvas.height = Math.max(1, Math.floor(height * ratio))
      job.paint = proxy.render({ canvas, viewport, transform: [ratio, 0, 0, ratio, 0, 0], annotationMode: 0 })
      await job.paint.promise
      if (!valid(job)) return
      const next = plan()
      if (!next.pages.includes(page)) return
      const sheet = owner.createElement('div')
      sheet.className = 'kden-pdf-surface'
      sheet.style.setProperty('--scale-factor', `${factor}`)
      sheet.style.setProperty('--total-scale-factor', `${factor * (proxy.userUnit || 1)}`)
      sheet.append(canvas)
      const frame = { page, version, sheet, viewport, canvas, pixels: canvas.width * canvas.height }
      place(frame)
      cache.set(frame, next.pages)
      canvas = null
      let following
      for (const row of cache.values()) if (row.page > page && (!following || following.page > row.page)) following = row
      host.insertBefore(sheet, following?.sheet ?? null)
      if (!ready && page === next.current) { ready = true; onPaint() }
    } finally {
      if (canvas) canvas.width = canvas.height = 0
      // Release the operator list and decoded images, not just the DOM node.
      try { proxy.cleanup() } catch { /* document may already be closed */ }
    }
  }
  function scrolled() {
    if (!shown) return
    const y = Math.max(0, scroll.scrollTop), x = Math.max(0, scroll.scrollLeft)
    const tolerance = programmed ? .5 : 0
    programmed = false
    const vertical = Math.abs(layout.top - y) > tolerance
    const changed = vertical || Math.abs(layout.left - x) > tolerance
    if (vertical) {
      direction = y < layout.top ? -1 : 1
      target = undefined
    }
    layout.move(y, x)
    if (!changed) return
    moved = true
    deferText()
    if (vertical) schedule()
  }
  function pause() {
    shown = false
    scroll.removeEventListener('scroll', scrolled)
    if (scheduled !== undefined) win.cancelAnimationFrame(scheduled)
    clearTimeout(settle); settle = null
    for (const frame of cache.values()) frame.text?.remove()
    scheduled = undefined
    cancel(running); cancel(selecting)
  }
  return {
    pause,
    show(width, zoom) {
      if (!alive) return
      const first = !dpr, resumed = !shown
      shown = true
      const density = win.devicePixelRatio || 1
      viewHeight = Math.max(1, scroll.clientHeight - 16)
      viewWidth = width
      const oldY = layout.top, oldX = layout.left
      if (layout.resize(width * zoom) || density !== dpr) {
        cancel(running); cancel(selecting); version++; failed.clear(); dpr = density
        if (first) layout.restore(initial)
        host.style.width = `${layout.width}px`
        host.style.height = `${layout.total}px`
        for (const frame of cache.values()) place(frame)
        align(resumed ? Infinity : oldY, resumed ? Infinity : oldX)
      } else if (resumed) {
        // display:none may clamp a scroll container without a scroll event.
        align(scroll.scrollTop, scroll.scrollLeft)
        deferText()
      } else align(oldY, oldX)
      if (resumed) scroll.addEventListener('scroll', scrolled, { passive: true })
      schedule()
    },
    jump(page) {
      if (!shown) return
      const oldY = layout.top, oldX = layout.left
      moved = false
      target = current = denPdfPage(page, doc.numPages)
      direction = layout.offset(target) < oldY ? -1 : 1
      layout.restore({ page })
      align(oldY, oldX); schedule()
    },
    selection() {
      if (!shown) return null
      const selection = owner.getSelection()
      for (const frame of cache.values()) {
        if (frame.version !== version || !frame.text?.parentNode) continue
        const text = denPdfSelectedText(selection, frame.text)
        if (text) return { text, page: frame.page, live: () => alive && shown && cache.get(frame.page) === frame && frame.version === version }
      }
      return null
    },
    initialized: () => !!dpr, anchor: bookmark,
    dispose() { alive = false; pause(); cache.clear() },
  }
}
