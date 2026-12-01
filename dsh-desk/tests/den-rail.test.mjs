import assert from 'node:assert/strict'
import test from 'node:test'
import { createDenRail, denRailDropIndex, denRailEdgeVelocity, denRailStableRows } from '../src/den-rail.mjs'

const sample = ['A', 'B', 'C'].map((id, i) => ({ id, left: i * 110, right: i * 110 + 100 }))

test('reordering changes CSS ranking, never physical React sibling order', () => {
  const old = sample.map((row, order) => ({ ...row, order }))
  const nodes = new Map(old.map(row => [row.id, { scrollTop: row.order * 137 + 20 }]))
  const visual = ['C', 'A', 'B'].map((id, order) => ({ id, order, node: nodes.get(id) }))
  const stable = denRailStableRows(['A', 'B', 'C'], visual)
  assert.deepEqual(stable.map(({ id, order }) => [id, order]), [['A', 1], ['B', 2], ['C', 0]])
  assert.deepEqual(stable.map(({ node }) => node.scrollTop), [20, 157, 294])
  assert.deepEqual(denRailStableRows(['A', 'B', 'C'], [{ id: 'D' }, visual[2], visual[0]]).map(({ id }) => id), ['B', 'C', 'D'])
})

test('drop targets are final ordered indices with unequal widths and exclusive source', () => {
  const uneven = [{ id: 'a', left: -80, right: 10 }, { id: 'b', left: 22, right: 310 }, { id: 'c', left: 322, right: 350 }]
  assert.equal(denRailDropIndex(uneven, 'b', -50), 0)
  assert.equal(denRailDropIndex(uneven, 'b', 170), 1)
  assert.equal(denRailDropIndex(uneven, 'b', 365), 2)
  assert.equal(denRailDropIndex(uneven, 'none', 150), -1)
  assert.equal(denRailDropIndex(uneven, 'b', NaN), -1)
})

function fixture({ reduce = false } = {}) {
  let ids = ['A', 'B', 'C']
  let scrollLeft = 0, frame = 0, clock = 0
  const frames = new Map()
  const args = [], animated = [], geometry = []
  const rail = { dataset: {}, clientWidth: 275, scrollWidth: 336,
    get scrollLeft() { return scrollLeft }, set scrollLeft(n) { scrollLeft = n },
    getBoundingClientRect() { return { left: 0, right: 275, top: 10, bottom: 400 } },
  }
  const nodes = new Map(ids.map(id => [id, {
    dataset: {}, isConnected: true, vertical: { scrollTop: 830 },
    getBoundingClientRect() { const left = ids.indexOf(id) * 110 - scrollLeft; return { left, right: left + 100 } },
    animate(sequence, options) {
      const animation = { playState: 'running', progress: 0, effect: { getComputedTiming() { return { progress: animation.progress } } }, cancel() { this.playState = 'idle' } }
      animated.push({ id, sequence, options, animation })
      return animation
    },
  }]))
  const env = { performance: { now: () => clock }, matchMedia: () => ({ matches: reduce }),
    requestAnimationFrame(cb) { frames.set(++frame, cb); return frame }, cancelAnimationFrame(id) { frames.delete(id) }, }
  function tick(elapsed = 16) {
    clock += elapsed
    const batch = [...frames]
    frames.clear()
    for (const [_id, cb] of batch) cb(clock)
  }
  const list = () => ids.map(id => ({ id, node: nodes.get(id) }))
  const instance = createDenRail({ getRail: () => rail, getBoards: list, env,
    onReorder(id, index) { args.push([id, index]) }, onGeometry() { geometry.push(scrollLeft) } })
  let capture = null
  const target = {
    setPointerCapture(id) { capture = id }, hasPointerCapture(id) { return capture === id },
    releasePointerCapture(id) { assert.equal(capture, id); capture = null },
  }
  function event(extra = {}) {
    return { pointerId: 7, isPrimary: true, button: 0, clientX: 30, clientY: 20, currentTarget: target, detail: 1,
      preventDefault() { this.defaultPrevented = true }, stopPropagation() { this.stopped = true }, ...extra }
  }
  return { rail, nodes, instance, frames, tick, event, args, animated, geometry, change(idsTo) { ids = idsTo }, captured: () => capture }
}

test('title pointer drag has a threshold, one commit, native click and keyboard handling', () => {
  const { rail, nodes, instance, event, args, captured } = fixture()
  const bind = instance.handleTitle('A')
  bind.onPointerDown(event())
  bind.onPointerMove(event({ clientX: 34 }))
  bind.onPointerUp(event({ clientX: 34 }))
  assert.deepEqual(args, [])
  assert.equal(captured(), null)
  const ordinary = event()
  bind.onClickCapture(ordinary)
  assert.equal(ordinary.defaultPrevented, undefined)
  bind.onPointerDown(event())
  bind.onPointerMove(event({ clientX: 200 }))
  assert.ok(instance.isDragging())
  assert.equal(rail.dataset.denRailDragging, '')
  assert.equal(nodes.get('A').dataset.denRailSource, '')
  assert.equal(nodes.get('C').dataset.denRailDrop, 'before')
  bind.onPointerUp(event({ clientX: 280 }))
  bind.onLostPointerCapture(event({ clientX: 280 }))
  assert.deepEqual(args, [['A', 2]])
  assert.equal(rail.dataset.denRailDragging, undefined)
  assert.equal(nodes.get('C').dataset.denRailDrop, undefined)
  const keyboard = event({ detail: 0 })
  bind.onClickCapture(keyboard)
  assert.equal(keyboard.defaultPrevented, undefined)
  const click = event()
  bind.onClickCapture(click)
  assert.equal(click.defaultPrevented, true)
  assert.equal(click.stopped, true)
})

test('vertical gesture, stale rail/keyboard order, and Escape never commit', () => {
  const { rail, instance, event, args, change, captured } = fixture()
  const bind = instance.handleTitle('A')
  bind.onPointerDown(event())
  bind.onPointerMove(event({ clientX: 34, clientY: 50 }))
  assert.equal(captured(), null)
  bind.onPointerUp(event())
  bind.onPointerDown(event({ button: 2 }))
  assert.equal(captured(), null)
  bind.onPointerDown(event())
  bind.onPointerMove(event({ clientX: 225 }))
  change(['B', 'A', 'C'])
  instance.layout()
  assert.equal(captured(), null)
  bind.onPointerUp(event())
  bind.onPointerDown(event())
  bind.onPointerMove(event({ clientX: 160 }))
  bind.onKeyDown(event({ key: 'Escape' }))
  bind.onPointerDown(event())
  bind.onPointerMove(event({ clientX: 220 }))
  bind.onPointerUp(event({ clientX: 220, clientY: 5 }))
  assert.equal(rail.dataset.denRailDragging, undefined)
  assert.deepEqual(args, [])
})

test('edge scrolling clamps to rail bounds and updates native guest geometry', () => {
  const { rail, instance, event, tick, geometry, frames } = fixture()
  assert.equal(denRailEdgeVelocity(137, 0, 275), 0)
  assert.equal(denRailEdgeVelocity(0, 0, 275), -20)
  assert.equal(denRailEdgeVelocity(275, 0, 275), 20)
  const bind = instance.handleTitle('A')
  bind.onPointerDown(event())
  bind.onPointerMove(event({ clientX: 278 }))
  for (let frame = 0; frame < 6; frame++) tick()
  assert.equal(rail.scrollLeft, 61)
  assert.deepEqual(geometry, [20, 40, 60, 61])
  assert.equal(frames.size, 0)
  bind.onPointerCancel(event())
})

test('FLIP only transforms stable board nodes and follows geometry until animation ends', () => {
  const { instance, animated, nodes, change, tick, geometry, frames } = fixture()
  instance.layout()
  change(['B', 'C', 'A'])
  instance.layout()
  assert.deepEqual(animated.map(item => [item.id, item.sequence[0].transform]), [['B', 'translateX(110px)'], ['C', 'translateX(110px)'], ['A', 'translateX(-220px)']])
  assert.equal(nodes.get('A').vertical.scrollTop, 830)
  tick()
  for (const item of animated) item.animation.playState = 'finished'
  tick()
  assert.equal(frames.size, 0)
  assert.equal(geometry.length, 3)
  const interrupted = fixture()
  interrupted.instance.layout()
  interrupted.change(['B', 'C', 'A'])
  interrupted.instance.layout()
  for (const item of interrupted.animated) item.animation.progress = 0.5
  interrupted.change(['A', 'B', 'C'])
  interrupted.instance.layout()
  assert.deepEqual(interrupted.animated.slice(3).map(item => item.sequence[0].transform), ['translateX(110px)', 'translateX(-55px)', 'translateX(-55px)'])
  const reduced = fixture({ reduce: true })
  reduced.instance.layout()
  reduced.change(['B', 'A', 'C'])
  reduced.instance.layout()
  assert.deepEqual(reduced.animated, [])
})
