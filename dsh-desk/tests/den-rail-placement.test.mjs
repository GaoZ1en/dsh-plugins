import assert from 'node:assert/strict'
import test from 'node:test'
import { createDenRail } from '../src/den-rail.mjs'
import { createDenWebGeometry } from '../src/den-web.mjs'

// Compose the same commit → refresh → fixed carrier path as Workspace. Only
// rectangle inputs, animation completion and the frame clock are controlled.
function placement(t, reduced) {
  const pending = new Map()
  let serial = 0
  const env = {
    innerWidth: 400, innerHeight: 240,
    matchMedia: () => ({ matches: reduced }),
    addEventListener() {}, removeEventListener() {},
    requestAnimationFrame(cb) { pending.set(++serial, cb); return serial },
    cancelAnimationFrame(id) { pending.delete(id) },
  }
  const tick = () => {
    for (const [id, cb] of [...pending]) if (pending.delete(id)) cb()
  }
  const strip = { isConnected: true, scrollLeft: 0, getBoundingClientRect: () =>
    ({ left: 0, top: 0, right: 320, width: 320, height: 200 }) }
  const animations = []
  const boards = new Map(['web', 'notes', 'session'].map(id => [id, {
    left: 0, getBoundingClientRect() { return { left: this.left, right: this.left + 160 } },
    animate() {
      const animation = { playState: 'running', cancel() { this.playState = 'idle' } }
      animations.push(animation)
      return animation
    },
  }]))
  let rows = [], reads = 0
  const pane = { isConnected: true, inert: false, closest: () => pane.inert ? pane : null, getBoundingClientRect() {
    ++reads
    return { left: boards.get('web').left, top: 40, width: 160, height: 120 }
  } }
  const frame = { hidden: true, style: {} }, page = { style: {} }
  const geometry = createDenWebGeometry(env)
  const rail = createDenRail({ getRail: () => strip, getBoards: () => rows, env, onGeometry: geometry.refresh })
  const commit = (...ids) => {
    rows = ids.map((id, index) => {
      const node = boards.get(id)
      node.left = 20 + 180 * index
      return { id, node }
    })
    rail.layout()
  }
  const stop = geometry.start()
  const releaseHost = geometry.registerHost('pin', frame, page)
  const releasePane = geometry.registerPane('pin', pane, () => strip)
  geometry.setHidden(false)
  commit('web', 'notes')
  tick()
  assert.equal(frame.style.left, '20px')
  t.after(() => { rail.cancel(); releasePane(); releaseHost(); stop() })
  return { rail, boards, frame, page, pane, geometry, commit, tick, pending, animations, reads: () => reads }
}

test('reduced motion: a committed reorder moves the fixed clip without scrolling or re-registering the pin', t => {
  const { rail, frame, page, commit, tick, pending, animations } = placement(t, true)
  commit('notes', 'web')
  tick()
  assert.equal(frame.style.left, '200px')
  assert.equal(frame.style.width, '120px') // right part is outside the strip
  assert.equal(page.style.width, '160px') // guest keeps its full viewport
  assert.equal(frame.hidden, false)
  assert.equal(animations.length, 0)
  rail.layout()
  assert.equal(pending.size, 0, 'unchanged commits schedule no follow-up work')
})

test('normal motion: the carrier follows the moving box and settles at the committed slot', t => {
  const { frame, boards, commit, tick, animations, pending } = placement(t, false)
  commit('notes', 'web')
  assert.equal(animations.length, 2)
  // Feed a measured intermediate box; testing WAAPI interpolation is not the contract.
  boards.get('web').left = 100
  tick()
  assert.equal(frame.style.left, '100px')
  boards.get('web').left = 200
  for (const animation of animations) animation.playState = 'finished'
  tick()
  assert.equal(frame.style.left, '200px')
  tick()
  assert.equal(pending.size, 0)
})

for (const reduced of [false, true]) test(`member insertion and deletion reposition the same carrier (reduced: ${reduced})`, t => {
  const { frame, commit, tick, animations } = placement(t, reduced)
  commit('session', 'web', 'notes')
  tick()
  assert.equal(frame.style.left, '200px')
  commit('web', 'notes')
  tick()
  assert.equal(frame.style.left, '20px')
  assert.equal(animations.length, 0, 'membership changes never FLIP')
})

test('several commits share one geometry read of the latest placement, not one per render', t => {
  const { frame, rail, commit, tick, reads, pending } = placement(t, true)
  const before = reads()
  commit('notes', 'web')
  commit('session', 'notes', 'web')
  tick()
  assert.equal(reads(), before + 1)
  assert.equal(frame.hidden, true, 'the final slot is wholly outside the strip')
  rail.layout()
  assert.equal(pending.size, 0)
})

test('a web body becoming eligible after the reorder frame can reveal the same registered pin', t => {
  const { frame, pane, geometry, commit, tick } = placement(t, true)
  commit('notes', 'session', 'web') // offscreen
  pane.inert = true
  tick()
  commit('notes', 'web', 'session') // visible box, old observer state
  tick()
  assert.equal(frame.hidden, true)
  pane.inert = false
  geometry.refresh() // Pane layout effect on its committed bodyHidden transition
  tick()
  assert.equal(frame.hidden, false)
  assert.equal(frame.style.left, '200px')
})

test('a committed slot offset change with stable members is measured once', t => {
  const { frame, boards, rail, tick, pending } = placement(t, true)
  boards.get('web').left = 56
  rail.layout()
  tick()
  assert.equal(frame.style.left, '56px')
  rail.layout()
  assert.equal(pending.size, 0)
})
