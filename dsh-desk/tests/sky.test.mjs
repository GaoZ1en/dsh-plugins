import test from 'node:test'
import assert from 'node:assert/strict'
import { skyCamera, skyCatalog, projectHaze, projectSky } from '../src/appearance/sky.mjs'
import { chatOffset, createSkyScroll } from '../src/appearance/starfield.mjs'
import { createDeskPreferences } from '../src/preferences.mjs'

test('offline HYG subset keeps the magnitude cutoff, B-V and J2000 coordinates', () => {
  const stars = skyCatalog()
  assert.equal(stars.length, 5070)
  for (const { vector, mag, bv } of stars) {
    assert.ok(Math.abs(1 - Math.hypot(...vector)) < 1e-12)
    assert.ok(mag >= -1.5 && mag <= 6 && Number.isFinite(bv))
  }
  const sirius = stars.at(-1)
  assert.equal(sirius.mag, -1.44)
  assert.equal(sirius.bv, .009)
  assert.ok(Math.abs(Math.atan2(sirius.vector[1], sirius.vector[0]) * 12/Math.PI - 6.7525) < .001)
})

test('four continuous closed circuits retrace the same viewport, including the RA seam', () => {
  for (let i = 0; i < 4; i++) {
    const at = top => skyCamera(i, top, 880, 695)
    const start = at(0), delta = at(1000)
    const distance = Math.acos(start.forward.reduce((sum, x, j) => sum + x * delta.forward[j], 0))*start.focal
    assert.ok(distance > 90 && distance < 101)
    const end = at(start.cycle - .001)
    for (const axis of ['forward', 'right', 'down']) {
      assert.ok(start[axis].every((v,j) => Math.abs(v - end[axis][j]) < .00001))
    }
    const snapshot = at(14000)
    for (let j = 0; j <= 100; j++) {
      const camera = at(j*start.cycle/100)
      for (const axis of ['forward','right','down']) assert.ok(Math.abs(Math.hypot(...camera[axis])-1)<1e-10)
    }
    assert.deepEqual(at(14000), snapshot)
    assert.deepEqual(skyCamera(i,14000,340,700).forward, snapshot.forward)
    let count = 0
    projectSky(start,880,695,(_,x,y) => {
      assert.ok(x >= -14 && x <= 894 && y >= -14 && y <= 709)
      count++
    })
    assert.ok(count > 140 && count < 500)
  }
})

test('deep sky follows the star projection and returns at the same scroll offset', () => {
  function field(season, top, width, height) {
    const camera = skyCamera(season, top, width, height), seen = []
    projectHaze(camera, width, height, (cloud, x, y, rx, ry, angle) => {
      assert.ok(rx >= ry && ry > 0 && Number.isFinite(angle))
      assert.ok(cloud.alpha > 0 && cloud.alpha <= .16)
      seen.push({ id: cloud.id, x, y, rx, ry, angle })
    })
    return seen
  }
  for (const [season, top, id] of [[2,3700,'M31'], [3,0,'M42'], [3,6940,'M45']]) {
    for (const [w,h] of [[880,695],[350,640]]) {
      const a = field(season, top, w, h).find(item => item.id === id)
      assert.ok(a && Math.hypot(a.x-w/2, a.y-h/2) < 115)
      const b = field(season, top+100, w, h).find(item => item.id === id)
      assert.ok(Math.hypot(a.x-b.x, a.y-b.y) > 4)
      assert.deepEqual(field(season, top, w, h).find(item => item.id === id), a)
    }
  }
  assert.deepEqual(field(1,0,880,695), [])
  const winter = field(3,0,880,695).find(item => item.id === 'M42')
  let nearest = Infinity
  projectSky(skyCamera(3,0,880,695),880,695,(_,x,y) => { nearest = Math.min(nearest, Math.hypot(x-winter.x, y-winter.y)) })
  assert.ok(nearest < .1, 'Orion haze stays centred on the Trapezium')
})

test('only transcript-size vertical scrolls move the sky, independent of appended content', () => {
  const board = { clientWidth: 700, clientHeight: 860 }
  const scroller = { clientWidth: 680, clientHeight: 750, scrollHeight: 3200, scrollTop: 1100 }
  const top = change => chatOffset({ ...scroller, ...change }, board)
  assert.equal(top({}), 1100)
  assert.equal(top({ scrollHeight: 7500 }), 1100)
  assert.equal(top({ scrollTop: -3 }), 0)
  assert.equal(top({ scrollTop: 3000 }), 2450)
  for (const child of [{ clientHeight: 120 }, { clientWidth: 420 }, { scrollHeight: 750 }]) assert.equal(top(child), null)
})

test('a disabled canvas keeps its position without painting or affecting another session', () => {
  const scroll = createSkyScroll(), peer = createSkyScroll(), frames = []
  const currentTarget = { clientWidth: 500, clientHeight: 800 }
  const move = scrollTop => scroll.capture({ currentTarget, target: { ...currentTarget, scrollTop, scrollHeight: 15000 } })
  const stop = scroll.subscribe(() => frames.push(scroll.position()))
  move(200); move(200); stop(); move(6400)
  assert.deepEqual(frames, [200])
  assert.equal(scroll.position(), 6400)
  assert.equal(peer.position(), 0)
})

test('the map and the clock ornament can be disabled independently on an older preference record', () => {
  let raw = '{"observatory":false}'
  const prefs = createDeskPreferences({ getItem: () => raw, setItem: (_, value) => { raw = value } })
  assert.equal(prefs.getSnapshot().starfield, true)
  prefs.update({ starfield: false }); prefs.update({ observatory: true })
  assert.equal(JSON.parse(raw).starfield, false)
  assert.equal(JSON.parse(raw).observatory, true)
})
