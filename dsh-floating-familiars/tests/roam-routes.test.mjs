import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWander, roamPoint } from '../scene.js';

const dimensions = [800, 400];

test('first hops cover all eight visible headings; speed and dwell vary at similar distances', () => {
  const directions = Array(8).fill(0), spawns = new Set(), distances = [], medium = [];
  for (let i = 0; i < 256; i++) {
    const zone = i % 4, cursor = createWander(Math.imul(i + 1, 0x9e3779b9), zone);
    const spawn = roamPoint(.5, 0, ...dimensions, zone, cursor);
    const { from, dx, dy, distance, speed, dwell } = cursor.leg;
    const screenAngle = Math.atan2(dy * 338, dx * 744);
    directions[(Math.round(screenAngle * 4 / Math.PI) + 8) % 8]++;
    assert.equal(Number(from[0] > .5) + 2 * Number(from[1] > .5), zone);
    spawns.add(`${Math.round(spawn.x)},${Math.round(spawn.y)}`);
    distances.push(distance);
    if (distance > .28 && distance < .42) medium.push({ speed, dwell });
  }
  assert.ok(directions.every(n => n >= 10 && n <= 80), `first hop octants: ${directions}`);
  assert.ok(spawns.size > 240);
  assert.ok(Math.min(...distances) < .12 && Math.max(...distances) > .65);
  assert.ok(medium.length > 25);
  assert.ok(medium.some(p => p.speed < .09) && medium.some(p => p.speed > .15));
  assert.ok(medium.some(p => p.dwell < .5) && medium.some(p => p.dwell > 2.3));
});

test('wandering picks new destinations and varying durations rather than restarting a loop', () => {
  const cursor = createWander(8132, 1);
  const route = [];
  for (let t = 0; t < 210; t += .25) {
    roamPoint(.4, t, ...dimensions, 1, cursor);
    if (route.at(-1) !== cursor.leg) route.push(cursor.leg);
  }
  assert.ok(route.length > 20);
  assert.equal(new Set(route.map(leg => leg.to.join(','))).size, route.length);
  assert.ok(new Set(route.map(leg => Math.round((leg.finish - leg.start) * 2))).size >= 5);
  assert.ok(route.slice(1).every((leg, index) => leg.from === route[index].to));
});

test('actor seeds vary the route, while resize and repeat reads preserve normalized positions', () => {
  const same = createWander(123, 2), replay = createWander(123, 2), different = createWander(124, 2);
  const offset = .71;
  for (const t of [0, .3, 1, 8, 21, 38, 65]) {
    const a = roamPoint(offset, t, ...dimensions, 2, same);
    assert.deepEqual(a, roamPoint(offset, t, ...dimensions, 2, replay));
  }
  assert.notDeepEqual(roamPoint(offset, 65, ...dimensions, 2, same), roamPoint(offset, 65, ...dimensions, 2, different));
  const a = roamPoint(offset, 44, 800, 400, 2, same);
  const b = roamPoint(offset, 44, 610, 340, 2, same);
  assert.ok(Math.abs((a.x - 12) / 744 - (b.x - 12) / 554) < 1e-9);
  assert.ok(Math.abs((a.y - 15) / 338 - (b.y - 15) / 278) < 1e-9);
});
