import { SPECIES, drawSprite } from './sprites.js';

const TAU = Math.PI * 2;
export const MAX_ACTORS = 4;
export const MAIL_MS = 3200;
const HISTORY_MS = 4500;
const ENTER = .48;
const EXIT = .65;
const roster = Object.keys(SPECIES);
const clamp = (n, lo = 0, hi = 1) => Math.min(Math.max(n, lo), hi);
const out = x => 1 - (1 - clamp(x)) ** 3;

export function hash(key) {
  let h = 2166136261;
  for (const ch of String(key)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export function lookFor(key) {
  const species = roster[hash(`${key}:species`) % roster.length];
  const variants = SPECIES[species];
  return { species, variant: variants[hash(`${key}:variant`) % variants.length] };
}

// First two pages display all eight silhouettes; subsequent pages show the alternate palettes.
export const gallery = Array.from({ length: Math.max(...Object.values(SPECIES).map(x => x.length)) }, (_, n) =>
  roster.flatMap(species => SPECIES[species][n] === undefined ? [] : [{
    id: `sample:${species}:${n}`, species, variant: SPECIES[species][n], active: true,
  }])).flat();

export function newScene(seed = 0) {
  return { actors: new Map(), seen: new Map(), last: 0, elapsed: 0, seed, arrivals: 0 };
}

export function capacityFor(boardWidth) {
  return !Number.isFinite(boardWidth) || boardWidth >= 680 ? MAX_ACTORS : boardWidth >= 510 ? 3 : boardWidth >= 380 ? 2 : 1;
}

export function reconcile(scene, rows, now, capacity = MAX_ACTORS) {
  const limit = Math.min(MAX_ACTORS, Math.max(1, capacity));
  const live = rows.filter(row => row?.active === true && typeof row.id === 'string');
  const byId = new Map(rows.map(row => [row.id, row]));
  // Keep visible actors in place and fill only available capacity. Neither history nor
  // the overflow population is retained as animated actor state.
  const chosen = new Map();
  for (const row of live) if (scene.actors.has(row.id) && chosen.size < limit) chosen.set(row.id, row);
  for (const row of live) { if (chosen.size >= limit) break; chosen.set(row.id, row); }
  for (const row of chosen.values()) {
    let actor = scene.actors.get(row.id);
    if (!actor) {
      actor = { id: row.id, ...lookFor(row.id), offset: (hash(`${row.id}:motion`) % 1000) / 1000,
        entry: scene.elapsed, leaving: null, mail: -Infinity,
        wanderSeed: hash(`${scene.seed}:${scene.arrivals++}:${row.id}:wander`) };
      scene.actors.set(row.id, actor);
    }
    actor.active = true;
    actor.leaving = null;
    observeLetter(scene, actor, row, now, scene.elapsed);
  }
  let spare = limit - chosen.size;
  for (const [id, actor] of scene.actors) {
    if (chosen.has(id)) continue;
    const row = byId.get(id);
    if (row?.active || spare <= 0) { scene.actors.delete(id); continue; }
    spare--;
    observeLetter(scene, actor, row, now, scene.elapsed);
    if (actor.active) {
      actor.active = false;
      actor.exitAt = now + 1200;
    }
    if (actor.mailWallUntil > actor.exitAt) actor.mailWallUntil = actor.exitAt;
  }
  assignRoamRoutes(scene.actors.values());
  for (const [id, entry] of scene.seen) if (now - entry.at > HISTORY_MS * 2) scene.seen.delete(id);
  return Math.max(0, live.length - chosen.size);
}

function observeLetter(scene, actor, row, now, t) {
  if (!row || !Number.isFinite(row.notice) || row.notice <= (scene.seen.get(actor.id)?.notice ?? -1) || !rowIsFresh(row, now)) return;
  scene.seen.delete(actor.id);
  scene.seen.set(actor.id, { notice: row.notice, at: now });
  if (scene.seen.size > 128) scene.seen.delete(scene.seen.keys().next().value);
  actor.mailWallUntil = Math.min(row.stamp + HISTORY_MS, now + MAIL_MS);
  actor.mail = t;
}

export function rowIsFresh(row, now) { return Number.isFinite(row.stamp) && wallAge(now, row.stamp) < HISTORY_MS; }

function wallAge(now, stamp) { return stamp > now + 1000 ? Infinity : Math.max(now - stamp, 0); }

export function tick(scene, t) {
  const delta = scene.last === 0 ? 0 : clamp((t - scene.last) / 1000, 0, .125);
  scene.last = t;
  scene.elapsed += delta;
  return scene.elapsed;
}

function timeline(actor, t) {
  const age = Math.max(0, t - actor.entry);
  const period = 6.5 + actor.offset * 2.9;
  const cycle = (age + 1.1 + actor.offset * 4.4) % period;
  const phase = cycle / period;
  const listening = t - actor.mail < MAIL_MS / 1000;
  const move = cycle > 1.05 && cycle < 2.45;
  const state = listening ? 'listen' : move ? 'move' : phase > .72 ? 'sleep' : 'idle';
  return { state, blink: (age + actor.offset * 4) % 4.27 < .10 && age > .55 };
}

function lamp(ctx, x, y, age, offset, leaving = false) {
  if (age < 0 || age > .38) return;
  const p = age / .38;
  ctx.save(); ctx.globalAlpha *= (1 - p) * .9;
  for (let n = 0; n < 4; n++) {
    const a = (n * .255 + offset) * TAU;
    const r = (leaving ? 4 + p * 9 : 11 - p * 6) + n % 2;
    ctx.fillStyle = ['#fcf2d8', '#a9e7d5', '#baa5f1'][n % 3];
    ctx.fillRect(Math.round(x + Math.cos(a) * r), Math.round(y + Math.sin(a) * r), n === 2 && p < .45 ? 2 : 1, 1);
  }
  ctx.restore();
}

function letter(ctx, x, y, age, fixed) {
  if (age < .13 && !fixed) return;
  const rise = fixed ? 1 : out((age - .13) / .21);
  const fade = fixed ? 1 : 1 - out((age - 2.91) / .29);
  if (fade <= 0) return;
  ctx.save();
  ctx.globalAlpha *= rise * fade;
  y += Math.round(3 - 3 * rise);
  // Deep ink silhouette with a warm, hinged flap; the notch points at the speaker.
  ctx.fillStyle = '#43354e'; ctx.fillRect(x + 1, y, 9, 8); ctx.fillRect(x, y + 1, 11, 6); ctx.fillRect(x + 4, y + 8, 3, 1);
  ctx.fillStyle = '#fff0ca'; ctx.fillRect(x + 1, y + 1, 9, 6);
  ctx.fillStyle = '#b684a1'; ctx.fillRect(x + 2, y + 2, 2, 1); ctx.fillRect(x + 4, y + 3, 3, 1); ctx.fillRect(x + 7, y + 2, 2, 1);
  ctx.fillStyle = '#f1bc80'; ctx.fillRect(x + 5, y + 4, 1, 1);
  if (!fixed && age < .48) {
    ctx.globalAlpha *= .85 * (1 - clamp((age - .18) / .30));
    ctx.fillStyle = '#fceaa0'; ctx.fillRect(x + 11, y - 1, 2, 1); ctx.fillRect(x + 12, y - 2, 1, 3);
    ctx.fillStyle = '#e4c0fb'; ctx.fillRect(x - 2, y + 2, 1, 1);
  }
  ctx.restore();
}

// The arena is already clipped to the upper half by its Desk owner. Keep
// paths in normalized coordinates so resizing never reroutes an animal.
const SPAWN_ZONES = 4;
const EDGE = .045;
const smooth = v => { const p = clamp(v); return p * p * (3 - 2 * p); };

function preferredRoute(offset) { return Math.floor(clamp(offset, 0, .9999) * SPAWN_ZONES); }

export function createWander(seed, entrance) {
  const noise = hash(`wander:${seed >>> 0}`) || 0x51f15e;
  const cursor = { seed, noise, spawn: null, nextAt: 0, leg: null };
  // Nearby actors get distinct zones, but there is no fixed starting point.
  cursor.spawn = [.075 + .35 * random(cursor) + (entrance % 2) * .5,
    .075 + .35 * random(cursor) + (entrance >> 1) * .5];
  return cursor;
}

function random(cursor) {
  let n = cursor.noise;
  n ^= n << 13; n ^= n >>> 17; n ^= n << 5;
  cursor.noise = n >>> 0;
  return cursor.noise / 0x100000000;
}

function availableDistance(from, dx, dy) {
  const untilEdge = (p, v) => v > 0 ? (1 - EDGE - p) / v : v < 0 ? (EDGE - p) / v : Infinity;
  return Math.min(untilEdge(from[0], dx), untilEdge(from[1], dy));
}

function chooseLeg(cursor) {
  const previous = cursor.leg;
  const from = previous?.to ?? cursor.spawn;
  const size = random(cursor), spread = random(cursor);
  const wanted = size < .33 ? .072 + spread * .16 : size < .76 ? .24 + spread * .24 : .49 + spread * .27;
  const speed = .065 + random(cursor) * .115;
  const pauseRoll = random(cursor);
  const dwell = pauseRoll < .85 ? .18 + random(cursor) * 1.72 : 1.95 + random(cursor) * 1.9;
  const avoidReverse = previous && random(cursor) < .82;
  let direction, fallback, fit = -Infinity;
  for (let attempt = 0; attempt < 18; attempt++) {
    const angle = random(cursor) * TAU;
    const dx = Math.cos(angle), dy = Math.sin(angle);
    const available = availableDistance(from, dx, dy);
    const reverse = avoidReverse && dx * previous.dx + dy * previous.dy < -.75;
    const score = Math.min(wanted, available) - (reverse ? .2 : 0);
    if (available >= wanted && !reverse) { direction = { dx, dy, available }; break; }
    if (score > fit) { fit = score; fallback = { dx, dy, available }; }
  }
  const { dx, dy, available } = direction ?? fallback;
  const distance = Math.min(wanted, available);
  const to = [clamp(from[0] + dx * distance, EDGE, 1 - EDGE), clamp(from[1] + dy * distance, EDGE, 1 - EDGE)];
  const start = cursor.nextAt;
  const finish = start + Math.max(.36, distance / speed);
  cursor.leg = { from, to, dx, dy, start, finish, speed, distance, dwell };
  cursor.nextAt = finish + dwell;
}

export function assignRoamRoutes(actors) {
  const list = [...actors];
  const used = new Set();
  for (const actor of list) {
    if (Number.isInteger(actor.route) && actor.route >= 0 && actor.route < SPAWN_ZONES && !used.has(actor.route)) used.add(actor.route);
    else actor.route = undefined;
  }
  for (const actor of list) {
    if (actor.route !== undefined) continue;
    const ideal = preferredRoute(actor.offset);
    for (let step = 0; step < SPAWN_ZONES; step++) {
      const index = (ideal + step) % SPAWN_ZONES;
      if (used.has(index)) continue;
      used.add(index); actor.route = index; break;
    }
  }
}

export function roamPoint(offset, seconds, width, height, index = preferredRoute(offset), cursor) {
  const path = cursor ?? createWander(hash(`route:${index}:${offset}`), index);
  const time = Math.max(0, seconds) * (.91 + offset * .31);
  if (path.leg && time < path.leg.start) Object.assign(path, createWander(path.seed, index));
  while (path.nextAt <= time) chooseLeg(path);
  const { from: start, to: end, start: startTime, finish } = path.leg;
  const p = smooth((time - startTime) / (finish - startTime));
  const gutterX = Math.min(12, Math.max(0, (width - 32) / 2));
  const gutterY = Math.min(15, Math.max(0, (height - 32) / 2));
  return {
    x: gutterX + (start[0] + (end[0] - start[0]) * p) * Math.max(0, width - 32 - 2 * gutterX),
    y: gutterY + (start[1] + (end[1] - start[1]) * p) * Math.max(0, height - 32 - 2 * gutterY),
    flip: end[0] < start[0],
    moving: p > .002 && p < .998,
  };
}

export function advanceRoam(actor, time, paused) {
  const state = actor.roam ??= { time, travel: 0, paused };
  if (!paused && !state.paused) state.travel += Math.max(0, time - state.time);
  state.time = time;
  state.paused = paused;
  return state.travel;
}

export function paintField(ctx, scene, width, height, staticMode, now = Date.now()) {
  ctx.clearRect(0, 0, width, height);
  const t = scene.elapsed;
  for (const actor of scene.actors.values()) {
    if (actor.mailWallUntil <= now) actor.mail = -Infinity;
    const mailAge = t - actor.mail;
    const listening = mailAge < MAIL_MS / 1000;
    if (!actor.active && !listening) {
      actor.leaving ??= t;
      if (t - actor.leaving >= EXIT || staticMode || now >= actor.exitAt + EXIT * 1000) {
        scene.actors.delete(actor.id); continue;
      }
    }
    const entranceAge = Math.max(0, t - actor.entry);
    const exitAge = actor.leaving === null ? -1 : t - actor.leaving;
    const enter = staticMode ? 1 : out(entranceAge / ENTER);
    const leave = exitAge < 0 ? 0 : clamp(exitAge / EXIT) ** 2;
    const travel = advanceRoam(actor, t, listening || !actor.active || staticMode);
    const path = actor.wander ??= createWander(actor.wanderSeed, actor.route);
    const point = roamPoint(actor.offset, travel * (actor.species === 'jelly' ? .82 : 1), width, height, actor.route, path);
    const sprite = timeline(actor, t);
    const phase = (travel * (actor.species === 'jelly' ? .34 : 1.9) + actor.offset) % 1;
    let bob = !staticMode && (!listening || actor.species === 'jelly') ? Math.sin(t * (actor.species === 'jelly' ? 2.1 : 3.4) + actor.offset * TAU) * (actor.species === 'jelly' ? 2.7 : 1.3) : 0;
    if (!staticMode && !listening && point.moving && ['rabbit', 'frog'].includes(actor.species)) bob -= Math.sin(phase * Math.PI) * 5;
    const x = Math.round(clamp(point.x, 0, Math.max(0, width - 32)));
    const y = Math.round(clamp(point.y + bob - (1 - enter) * 6 - leave * 7, 0, Math.max(0, height - 32)));
    ctx.save();
    ctx.globalAlpha *= enter * (1 - leave);
    ctx.translate(x, y);
    if (point.flip) { ctx.translate(32, 0); ctx.scale(-1, 1); }
    drawSprite(ctx, actor.species, actor.variant, {
      state: listening ? 'listen' : staticMode ? 'idle' : point.moving ? 'move' : sprite.state === 'sleep' ? 'sleep' : 'idle',
      phase: staticMode ? 0 : phase, time: staticMode ? 0 : entranceAge, blink: !staticMode && sprite.blink,
    });
    ctx.restore();
    if (!staticMode) { lamp(ctx, x + 14, y + 20, entranceAge, actor.offset); lamp(ctx, x + 14, y + 20, exitAge, actor.offset, true); }
    if (listening) letter(ctx, clamp(x + (point.flip ? 2 : 16), 2, Math.max(2, width - 14)), Math.max(2, y - 2), mailAge, staticMode);
  }
}

export function activeRows(scene) { return [...scene.actors.values()]; }

