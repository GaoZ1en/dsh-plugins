import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SPECIES, drawSprite } from '../sprites.js';
import { gallery, lookFor, newScene, reconcile, activeRows, rowIsFresh, capacityFor, roamPoint, advanceRoam, tick } from '../scene.js';

const time = 1_800_000_000_000;
const child = (id, props = {}) => ({ id, sessionId: id, label: id, active: true, ...props });

test('eight species and 25 variants remain available; casting stays stable', () => {
  assert.equal(Object.keys(SPECIES).length, 8);
  assert.equal(gallery.length, 25);
  assert.equal(new Set(gallery.map(({ species, variant }) => `${species}:${variant}`)).size, 25);
  assert.ok(SPECIES.jelly.includes('moon'));
  assert.deepEqual(lookFor('subagent-1'), lookFor('subagent-1'));
  assert.equal(new Set(Array.from({ length: 128 }, (_, i) => lookFor(`subagent-${i}`).species)).size, 8);
});

test('110 historical entries create no actors or overflow, even with a recent mail notice', () => {
  const scene = newScene();
  const rows = Array.from({ length: 110 }, (_, i) => child(`past:${i}`, { active: false, notice: i, stamp: time - i }));
  assert.equal(reconcile(scene, rows, time), 0);
  assert.equal(activeRows(scene).length, 0);
});

test('110 simultaneous active children allocate only four actors and keep visible identities stable', () => {
  const scene = newScene();
  const rows = Array.from({ length: 110 }, (_, i) => child(`live:${i}`));
  assert.equal(reconcile(scene, rows, time, 100), 106);
  assert.deepEqual(activeRows(scene).map(a => a.id), rows.slice(0, 4).map(row => row.id));
  assert.equal(reconcile(scene, rows.toReversed(), time), 106);
  assert.deepEqual(activeRows(scene).map(a => a.id), rows.slice(0, 4).map(row => row.id));
  const updated = rows.map((row, i) => i === 1 ? { ...row, active: false } : row);
  assert.equal(reconcile(scene, updated, time, capacityFor(410)), 107);
  assert.deepEqual(activeRows(scene).map(a => a.id), ['live:0', 'live:2']);
  assert.equal(capacityFor(360), 1);
});

test('real activity enters immediately and a quiet departure does not manufacture mail', () => {
  const scene = newScene();
  reconcile(scene, [child('working')], time);
  const [actor] = activeRows(scene);
  reconcile(scene, [child('working', { active: false })], time + 500);
  assert.equal(actor.active, false);
  assert.equal(actor.mail, -Infinity);
  assert.equal(activeRows(newScene()).length, 0);
});

test('only actors already on screen can show an ending reply; the short deadline does not extend', () => {
  const scene = newScene();
  const stale = child('historical', { active: false, notice: 2, stamp: time - 8_000 });
  const done = child('working', { active: false, notice: 10, stamp: time - 120 });
  reconcile(scene, [child('working')], time - 1000);
  assert.equal(rowIsFresh(done, time), true);
  assert.equal(rowIsFresh(stale, time), false);
  reconcile(scene, [done, stale], time);
  assert.equal(activeRows(scene).length, 1);
  const [actor] = activeRows(scene);
  assert.equal(actor.mail, 0);
  assert.equal(actor.mailWallUntil, time + 1200);
  tick(scene, 1000); tick(scene, 1110);
  reconcile(scene, [{ ...done }], time + 110);
  assert.equal(actor.mail, 0);
  reconcile(scene, [{ ...done, notice: 12, stamp: time + 120 }], time + 120);
  assert.equal(actor.mail, scene.elapsed);
  assert.equal(actor.mailWallUntil, time + 1200);
});

test('shrinking and expanding field capacity does not replay identical recent mail', () => {
  const scene = newScene();
  const rows = [child('first'), child('second', { notice: 5, stamp: time })];
  reconcile(scene, rows, time, 2);
  assert.equal(activeRows(scene)[1].mail, 0);
  reconcile(scene, rows, time + 100, 1);
  assert.equal(activeRows(scene).length, 1);
  reconcile(scene, rows, time + 200, 2);
  assert.equal(activeRows(scene)[1].mail, -Infinity);
});

test('every variant and pose stays on integer pixels within the sprite cell', () => {
  for (const { species, variant } of gallery) {
    for (const state of ['idle', 'move', 'sleep', 'listen']) {
      for (let i = 0; i < 32; i++) {
        let rects = 0;
        drawSprite({ fillRect(x, y, w, h) {
          rects++;
          assert.ok([x, y, w, h].every(Number.isInteger), `${species}/${variant}/${state}`);
          assert.ok(x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= 32 && y + h <= 32, `${species}/${variant}/${state}: ${[x, y, w, h]}`);
        } }, species, variant, { state, phase: i / 32, time: i / 3, blink: i % 7 === 0 });
        assert.ok(rects > 12, `${species}/${variant}/${state} needs an actual drawing`);
      }
    }
  }
});


test('roaming stays inside the field bounds and alternates movement and rest', () => {
  for (const offset of [0, .26, .54, .94]) {
    const grid = Array.from({ length: 900 }, (_, i) => roamPoint(offset, i / 20, 780, 380));
    for (const { x, y } of grid) assert.ok(x >= 0 && y >= 0 && x + 32 <= 780 && y + 32 <= 380);
    assert.ok(grid.some(p => p.moving) && grid.some(p => !p.moving));
    const narrow = roamPoint(offset, 8, 47, 41);
    assert.ok(narrow.x >= 0 && narrow.y >= 0 && narrow.x + 32 <= 47 && narrow.y + 32 <= 41);
  }
});

test('mail pauses travel at its current point and resumes without catching up', () => {
  const animal = {};
  assert.equal(advanceRoam(animal, 10, false), 0);
  assert.equal(advanceRoam(animal, 13, false), 3);
  assert.equal(advanceRoam(animal, 13.1, true), 3);
  assert.equal(advanceRoam(animal, 15.9, true), 3);
  assert.equal(advanceRoam(animal, 16, false), 3);
  assert.equal(advanceRoam(animal, 17.5, false), 4.5);
  assert.equal(advanceRoam({}, 50, true), 0);
});


test('coincident hashes get distinct stationary positions and retain routes during refresh', () => {
  const scene = newScene();
  const rows = [child('subagent-1'), child('subagent-2'), child('subagent-8')];
  reconcile(scene, rows, time);
  const positions = () => activeRows(scene).map(a => roamPoint(a.offset, 0, 800, 400, a.route));
  const start = positions();
  assert.equal(new Set(start.map(p => `${p.x}:${p.y}`)).size, 3);
  reconcile(scene, rows.toReversed(), time + 30);
  assert.deepEqual(positions(), start);
});
