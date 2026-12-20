import { packedStars } from './hyg.mjs'

const rad = Math.PI / 180
const dot = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2]
const unit = v => { const length = Math.hypot(...v); return v.map(x => x / length) }
function direction(hours, degrees) {
  const a = hours * 15 * rad, d = degrees * rad
  return [Math.cos(a)*Math.cos(d), Math.sin(a)*Math.cos(d), Math.sin(d)]
}

let catalog
export function skyCatalog() {
  if (catalog) return catalog
  const bytes = Uint8Array.from(globalThis.atob(packedStars), c => c.charCodeAt(0))
  const data = new globalThis.DataView(bytes.buffer)
  const rows = []
  for (let p = 0; p < bytes.length; p += 12) {
    const ra = data.getUint32(p, true) / 1e6, dec = data.getInt32(p + 4, true) / 1e6
    const mag = data.getInt16(p + 8, true) / 100, bv = data.getInt16(p + 10, true) / 1000
    rows.push({ vector: direction(ra, dec), mag, bv })
  }
  return catalog = rows.sort((a, b) => b.mag - a.mag)
}

// Right ascension (hours), declination (degrees). Interpolate the vectors,
// not the angles: the autumn circuit crosses 0h twice.
const routes = [
  { roll: 26, scale: 16, via: [[12.45,54],[11.8,29],[10.6,14],[12.5,-5],[14.4,19],[15.4,42]] },
  { roll: -12, scale: 14, via: [[19.86,28],[19.6,8],[18.4,-19],[16.9,-25],[17.2,8],[18.55,38],[20.6,51]] },
  { roll: -24, scale: 19, via: [[.85,60],[.6,39],[23.8,22],[22.5,5],[1.8,16],[3.4,44]] },
  { roll: 4, scale: 19, via: [[5.6,0],[4.5,16],[3.8,24],[5.2,45],[7.3,28],[7.6,5],[6.8,-15]] },
]

function pathAt(points, t) {
  const k = Math.floor(t), f = t - k, n = points.length
  const [p, q, r, s] = [-1, 0, 1, 2].map(i => points[(k + i + n) % n])
  return unit(q.map((x, i) => x + .5*f*(r[i]-p[i] + f*(2*p[i]-5*x+4*r[i]-s[i] + f*(3*(x-r[i])+s[i]-p[i])))))
}

// An arc-length table avoids sudden speed changes between unevenly spaced
// waypoints. One cycle is independent of message count and scrollHeight.
const samples = 64
function circuit(route) {
  const points = route.via.map(([ra, dec]) => direction(ra, dec))
  const lengths = [0]
  let prev = points[0]
  for (let i = 1; i <= points.length * samples; i++) {
    const next = pathAt(points, i / samples)
    lengths.push(lengths[i-1] + Math.acos(Math.min(1, dot(prev, next))))
    prev = next
  }
  return { points, lengths }
}

export function skyCamera(season, scrollTop, width, height) {
  const route = routes[season]
  const { points, lengths } = route.arc ??= circuit(route)
  const focal = route.scale / rad, total = lengths.at(-1)
  const distance = (Math.max(0, scrollTop) * .1 / focal) % total
  let lo = 0, hi = lengths.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (lengths[mid] > distance) hi = mid
    else lo = mid
  }
  const forward = pathAt(points, (lo + (distance - lengths[lo]) / (lengths[hi] - lengths[lo])) / samples)
  const [x,y,z] = forward, west = unit([y,-x,0]), south = [z*x, z*y, -x*x-y*y]
  const down = unit(south), c = Math.cos(route.roll * rad), s = Math.sin(route.roll * rad)
  return { forward, right: west.map((v,i) => c*v-s*down[i]), down: down.map((v,i) => c*v+s*west[i]),
    focal: focal * Math.max(.64, Math.min(width / 880, height / 695)), cycle: total * focal * 10 }
}

// J2000 centres in degrees. The haze is illustrative, not a second star
// catalog. Each lobe: RA, Dec, angular radii, PA east of north, RGB, opacity.
function haze(id, ra, dec, major, minor, pa, rgb, alpha) {
  const east = direction(ra/15 + 6, 0), north = direction(ra/15, dec + 90)
  const axis = north.map((v, i) => v*Math.cos(pa*rad) + east[i]*Math.sin(pa*rad))
  return { id, vector: direction(ra/15, dec), axis, major, minor, rgb, alpha }
}
const clouds = [
  // Reflection haze around the Pleiades, especially south of Merope.
  haze('M45', 56.75, 24.12, 1.22, .78, 106, [126,173,255], .068),
  haze('M45', 56.58, 23.84, .49, .27, 160, [123,177,255], .09),
  haze('M45', 56.42, 24.35, .43, .25, 125, [151,196,255], .048),
  // Orion: compact heart and two unequal wings around the Trapezium.
  haze('M42', 83.822, -5.391, .46, .37, 25, [200,163,224], .125),
  haze('M42', 83.62, -5.48, .52, .23, 64, [168,165,232], .064),
  haze('M42', 83.99, -5.57, .41, .2, 136, [239,143,168], .085),
  // Andromeda: a foreshortened disk with a warmer bulge.
  haze('M31', 10.6847, 41.269, 1.75, .5, 38, [174,193,241], .106),
  haze('M31', 10.6847, 41.269, .46, .25, 38, [255,222,182], .16),
]

export function projectHaze({ forward, right, down, focal }, width, height, paint) {
  for (const cloud of clouds) {
    const denom = 1 + dot(forward, cloud.vector)
    if (denom < .01) continue
    const k = 2*focal/denom, scale = k*rad
    const u = dot(right, cloud.vector), v = dot(down, cloud.vector)
    const x = width/2 + k*u, y = height/2 + k*v, radius = scale*cloud.major
    if (x < -radius || x > width+radius || y < -radius || y > height+radius) continue
    // Differentiate the same stereographic projection along the major axis
    // so that even at the edge of a rolled field the object tracks its stars.
    const slope = dot(forward, cloud.axis)/denom
    const angle = Math.atan2(dot(down, cloud.axis) - v*slope, dot(right, cloud.axis) - u*slope)
    paint(cloud, x, y, radius, scale*cloud.minor, angle)
  }
}

export function projectSky(camera, width, height, paint) {
  const { forward, right, down, focal } = camera
  const limit = 2 / (1 + ((width/2+14)**2 + (height/2+14)**2) / (4*focal*focal)) - 1
  for (const star of skyCatalog()) {
    const z = dot(forward, star.vector)
    if (z < limit) continue
    const k = 2*focal / (1+z)
    const x = width/2 + k*dot(right, star.vector), y = height/2 + k*dot(down, star.vector)
    if (x < -14 || x > width+14 || y < -14 || y > height+14) continue
    paint(star, x, y)
  }
}
