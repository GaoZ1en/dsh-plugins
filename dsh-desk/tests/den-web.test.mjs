import test from 'node:test'
import assert from 'node:assert/strict'
import { createDenWebGeometry, denSheetCoreId, denWebCarrierOrder, denWebClip, DEN_WEB_CSS, DEN_WEB_EN, DEN_WEB_ZH } from '../src/den-web.mjs'

const box = (left, top, width, height) => ({ left, top, width, height })
const viewport = box(0, 0, 1000, 800)

test('partly visible carriers retain the full layout viewport behind the clipped pane', () => {
  assert.deepEqual(denWebClip(box(280, 80, 700, 500), box(40, 100, 850, 600), viewport), {
    clip: box(280, 100, 610, 480), page: box(0, -20, 700, 500),
  })
  assert.deepEqual(denWebClip(box(-120, -60, 460, 500), box(-50, -30, 860, 600), viewport), {
    clip: box(0, 0, 340, 440), page: box(-120, -60, 460, 500),
  })
  assert.deepEqual(denWebClip(box(980, 580, 90, 500), box(0, 0, 1090, 900), viewport), {
    clip: box(980, 580, 20, 220), page: box(0, 0, 90, 500),
  })
})

test('native guests retain flex layout while browser iframe fallback remains a block', () => {
  assert.match(DEN_WEB_CSS, /\.den-web-carrier>\.kw-webview,\.den-web-carrier>\.kw-iframe\{[^}]*width:100%;height:100%/)
  assert.match(DEN_WEB_CSS, /\.den-web-carrier>\.kw-webview\{display:flex;/)
  assert.match(DEN_WEB_CSS, /\.den-web-carrier>\.kw-iframe\{display:block\}/)
})

test('hidden, cold, edge-only, offscreen and malformed positions paint nothing', () => {
  const pane = box(100, 100, 600, 600)
  const strip = box(100, 0, 300, 600)
  assert.equal(denWebClip(pane, strip, viewport, { hidden: true }), null)
  assert.equal(denWebClip(pane, strip, viewport, { requested: false }), null)
  assert.equal(denWebClip(box(400, 100, 600, 600), strip, viewport), null)
  assert.equal(denWebClip(box(401, 100, 600, 600), strip, viewport), null)
  assert.equal(denWebClip(box(NaN, 100, 600, 600), strip, viewport), null)
  assert.equal(denWebClip(pane, box(0, 0, 0, 800), viewport), null)
  assert.equal(denWebClip(pane, strip, null), null)
})

test('pin identity and carrier insertion order survive sheet and pin reordering', () => {
  assert.equal(denSheetCoreId(undefined), undefined)
  assert.equal(denSheetCoreId({ id: 's' }), 'web:sheet:s')
  assert.equal(denSheetCoreId({ id: 's', pinId: 'web:pin', carrierId: 'web:other' }), 'web:pin')
  assert.equal(denSheetCoreId({ id: 's', carrierId: 'web:pin' }), 'web:pin')
  assert.deepEqual(denWebCarrierOrder(['p1', 'p2', 'closed', 's1'], ['new', 's1', 'p2', 'p1', 'new']), ['p1', 'p2', 's1', 'new'])
  assert.deepEqual(Object.keys(DEN_WEB_ZH).sort(), Object.keys(DEN_WEB_EN).sort())
})

function makeGeometry() {
  const events = new Map()
  const frames = new Map()
  const observed = new Set()
  const reads = []
  let seq = 0
  let resize
  const win = {
    innerWidth: 1000,
    innerHeight: 800,
    addEventListener(type, cb) { assert.equal(events.has(type), false); events.set(type, cb) },
    removeEventListener(type, cb) { assert.equal(events.get(type), cb); events.delete(type) },
    requestAnimationFrame(cb) { frames.set(++seq, cb); return seq },
    cancelAnimationFrame(id) { frames.delete(id) },
    ResizeObserver: class {
      constructor(cb) { resize = cb }
      observe(element) { observed.add(element) }
      unobserve(element) { observed.delete(element) }
      disconnect() { observed.clear() }
    },
  }
  const runFrame = () => {
    assert.equal(frames.size, 1)
    const [id, callback] = frames.entries().next().value
    frames.delete(id)
    callback()
  }
  const node = (name, rect) => ({ isConnected: true, rect,
    getBoundingClientRect() { reads.push(name); return this.rect },
  })
  const host = () => ({ frame: { hidden: true, style: {} }, page: { style: {} } })
  return { geometry: createDenWebGeometry(win), events, frames, observed, reads, runFrame, node, host, resize: () => resize() }
}

test('one frame measures visible independent carriers; scrolling never moves or replaces their hosts', () => {
  const { geometry, events, frames, observed, reads, runFrame, node, host, resize } = makeGeometry()
  const strip = node('strip', box(100, 0, 800, 800))
  const one = node('one', box(100, 90, 600, 600))
  const two = node('two', box(720, 90, 600, 600))
  const hosts = [host(), host()]
  const stop = geometry.start()
  const releaseHosts = hosts.map(({ frame, page }, index) => geometry.registerHost(String(index), frame, page))
  const off1 = geometry.registerPane('0', one, () => strip)
  const off2 = geometry.registerPane('1', two, () => strip)
  assert.equal(frames.size, 0, 'hidden geometry schedules nothing')
  geometry.setHidden(false)
  resize()
  geometry.refresh()
  assert.equal(observed.size, 3)
  runFrame()
  assert.deepEqual(reads, ['strip', 'one', 'two'])
  assert.equal(hosts[0].frame.hidden, false)
  assert.equal(hosts[1].frame.style.width, '180px')
  assert.equal(hosts[1].page.style.width, '600px')
  one.rect = box(-650, 90, 600, 600)
  two.rect = box(90, 90, 600, 600)
  events.get('scroll')({ target: {} })
  assert.equal(frames.size, 0, 'a descendant chat scroller cannot cause geometry work')
  events.get('scroll')({ target: strip })
  runFrame()
  assert.equal(hosts[0].frame.hidden, true)
  assert.equal(hosts[1].frame.style.left, '100px')
  assert.equal(hosts[1].page.style.left, '-10px')
  off1()
  off2()
  assert.equal(observed.size, 0)
  for (const release of releaseHosts) release()
  stop()
  assert.equal(events.size, 0)
  assert.equal(frames.size, 0)
})

test('a tall guest retains an 800px layout viewport while the outer carrier clips height', () => {
  const { geometry, runFrame, node, host, resize } = makeGeometry()
  const strip = node('strip', box(100, 30, 800, 740))
  const placeholder = node('page', box(80, 40, 650, 800))
  const carrier = host()
  const stop = geometry.start()
  const unregisterHost = geometry.registerHost('sheet', carrier.frame, carrier.page)
  const unregisterPane = geometry.registerPane('sheet', placeholder, () => strip)
  geometry.setHidden(false)
  runFrame()
  assert.deepEqual(carrier.frame.style, { left: '100px', top: '40px', width: '630px', height: '730px' })
  assert.deepEqual(carrier.page.style, { left: '-20px', top: '0px', width: '650px', height: '800px' })
  strip.rect = box(100, 70, 600, 550)
  resize()
  runFrame()
  assert.equal(carrier.frame.style.height, '550px')
  assert.equal(carrier.page.style.top, '-30px')
  assert.equal(carrier.page.style.height, '800px')
  unregisterPane()
  unregisterHost()
  stop()
})

test('focus disambiguates shared pin mounts and occlusion hides them without discarding placement', () => {
  const { geometry, runFrame, node, host, frames } = makeGeometry()
  const strip = node('strip', viewport)
  const frame = host()
  const stop = geometry.start()
  geometry.registerHost('pin', frame.frame, frame.page)
  const calls = []
  geometry.registerPane('pin', node('initial', box(40, 40, 400, 400)), () => strip, { onFocus: () => calls.push(1) })
  const other = geometry.registerPane('pin', node('focused', box(500, 40, 400, 400)), () => strip, { onFocus: () => calls.push(2) })
  geometry.setHidden(false)
  runFrame()
  assert.equal(frame.frame.style.left, '40px')
  geometry.focus('pin')
  other.select(true)
  runFrame()
  assert.equal(frame.frame.style.left, '500px')
  geometry.focus('pin')
  geometry.refresh()
  geometry.setHidden(true)
  assert.equal(frames.size, 0)
  assert.equal(frame.frame.hidden, true)
  geometry.focus('pin')
  assert.deepEqual(calls, [1, 2])
  geometry.setHidden(false)
  runFrame()
  assert.equal(frame.frame.style.left, '500px')
  assert.equal(frame.frame.hidden, false)
  stop()
})
