import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { createSkyClock, phaseAt, seasonOf } from '../src/appearance/observatory.mjs'

test('session-derived seasons survive remounts and reach every row of the offline atlas', () => {
  const ids = Array.from({ length: 1024 }, (_, i) => `session-${i}`)
  const rows = ids.map(seasonOf)
  assert.deepEqual(ids.reverse().map(seasonOf).reverse(), rows)
  for (let i = 0; i < 4; i++) assert.ok(rows.filter(row => row === i).length > 180)
  const atlas = readFileSync(new URL('../src/appearance/observatory.webp', import.meta.url))
  assert.equal(atlas.toString('ascii', 8, 16), 'WEBPVP8X')
  assert.ok(atlas[20] & 16, 'has transparency')
  assert.equal(atlas.readUIntLE(24, 3) + 1, 376 * 4)
  assert.equal(atlas.readUIntLE(27, 3) + 1, 120 * 4)
})

test('local light changes on the hour and stays night across midnight', () => {
  for (const [hour, before, after] of [[5, 3, 0], [8, 0, 1], [17, 1, 2], [19, 2, 3], [24, 3, 3]]) {
    const date = new Date(2026, 11, 19, hour)
    assert.equal(phaseAt(new Date(+date - 1)), before)
    assert.equal(phaseAt(date), after)
  }
})

test('boards share one timer, resync on wake, and release all callbacks on unmount', () => {
  let time = new Date(2026, 11, 19, 16, 59, 59, 750)
  const timers = new Map(), win = Object.assign(new EventTarget(), {
    document: new EventTarget(),
    setTimeout(fn, delay) { const id = Symbol(); timers.set(id, { fn, delay }); return id },
    clearTimeout(id) { timers.delete(id) },
  })
  const clock = createSkyClock(win, () => time), seen = []
  const off = clock.subscribe(() => seen.push(clock.getSnapshot()))
  const other = clock.subscribe(() => seen.push(clock.getSnapshot()))
  assert.equal(timers.size, 1)
  const [next] = timers.values()
  assert.equal(next.delay, 250)
  time = new Date(+time + 250); next.fn()
  assert.deepEqual(seen, [2, 2])
  off(); assert.equal(timers.size, 1)
  time.setHours(22); win.document.dispatchEvent(new Event('visibilitychange'))
  time.setHours(6); win.dispatchEvent(new Event('focus'))
  assert.deepEqual(seen, [2, 2, 3, 0])
  other(); win.dispatchEvent(new Event('focus')); win.document.dispatchEvent(new Event('visibilitychange'))
  assert.equal(timers.size, 0)
})
