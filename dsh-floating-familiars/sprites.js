// Original 32×32 pixel cels. Coordinates here are local; the caller owns the
// transform, surface, opacity, world motion and any effects around the sprite.
const ramp = (ink, shade, base, light) => [ink, shade, base, light]
const cream = ramp('#60494d', '#c99c94', '#f1d2b2', '#fff0ce')
const snow = ramp('#494653', '#ab9eae', '#e1d5d3', '#fff2df')
const soot = ramp('#211d2c', '#322a3c', '#514257', '#77617a')
const chestnut = ramp('#55303b', '#8e473f', '#bb6549', '#eb9b69')
const white = ramp('#545061', '#afa4b9', '#e8d9d5', '#fff3e5')

// Palette channels: outline, shadow, local color, upper-left light. Contrast
// markings (eyes, bibs, stripes, beaks, fruit) have their own pigment ramps.
const palettes = {
  cat: {
    black: [soot, ramp('#393044', '#49394c', '#6c556d', '#926b83'), '#f4cd79'],
    tabby: [ramp('#46303c', '#9c563f', '#ce8554', '#efac6d'), cream, '#ffdd84'],
    calico: [cream, white, '#4a7972'],
  },
  frog: {
    moss: [ramp('#303c35', '#49604a', '#77904d', '#adc165'), ramp('#47533a', '#8e9b54', '#c9ce80', '#eddb99'), '#f1ca71'],
    mint: [ramp('#25444c', '#38776f', '#64ae90', '#a1d7a4'), ramp('#3d6661', '#78a69a', '#c1e6c2', '#edf5cb'), '#f7da85'],
    cream: [ramp('#594752', '#b18886', '#dbb799', '#ffe0ab'), ramp('#795964', '#c59890', '#f5d3a7', '#fff4ca'), '#9e635f'],
  },
  crow: {
    ink: [ramp('#221d2a', '#302b3d', '#484153', '#695973'), ramp('#2c2835', '#3d374d', '#62556b', '#837285'), '#e2b9a0'],
    blue: [ramp('#222638', '#293655', '#3f5577', '#627f9f'), ramp('#222b3e', '#405576', '#5d7898', '#9ca6ba'), '#f3cbb2'],
    'white-neck': [ramp('#25202d', '#3c3146', '#55435d', '#76627b'), snow, '#e5bb9a'],
  },
  rabbit: {
    white: [white, cream, '#c47d82'],
    ash: [ramp('#403a4e', '#686176', '#92899f', '#b7a9b4'), snow, '#bc8192'],
    caramel: [ramp('#573b42', '#ad735c', '#d99e70', '#f4c78a'), cream, '#a75c64'],
    lop: [ramp('#544153', '#956a80', '#c5929c', '#e8b0a8'), snow, '#a86880'],
  },
  fox: {
    red: [ramp('#532e36', '#9d4443', '#da6444', '#f49b58'), cream, ramp('#342635', '#4a3441', '#6b454a', '#94605a')],
    arctic: [ramp('#484958', '#a1a6b8', '#d5dad9', '#f9efe0'), white, ramp('#3f4557', '#6f798f', '#aab5bf', '#cbd4d8')],
    silver: [ramp('#312a3b', '#565064', '#7a738a', '#ae9eb0'), snow, soot],
  },
  capybara: {
    caramel: [ramp('#533638', '#895345', '#b0785b', '#d89a70'), chestnut, ramp('#60283e', '#af394c', '#e97166', '#ffa078')],
    cocoa: [ramp('#392832', '#603d42', '#85534d', '#ad7462'), ramp('#3e2935', '#67444b', '#96665c', '#c58b72'), ramp('#482e51', '#75436c', '#ab618b', '#df91a2')],
    yuzu: [ramp('#64413a', '#a96943', '#cf9c53', '#edbb76'), chestnut, ramp('#854f39', '#cd8738', '#f5ba52', '#ffe48a')],
  },
  parrot: {
    cockatiel: [ramp('#494353', '#797084', '#ae9fa8', '#d7c4bd'), ramp('#625061', '#bf9d75', '#f2d99a', '#fff0b5'), '#e77d60'],
    budgie: [ramp('#264654', '#3a7081', '#5f9eb0', '#92d2c4'), ramp('#3e5c54', '#87a77b', '#d9dc97', '#fcf1b2'), '#54628e'],
    lovebird: [ramp('#2e4b47', '#4f7956', '#79a565', '#b6ce77'), ramp('#603e50', '#bf686e', '#f09881', '#ffd0a3'), '#d76369'],
  },
  jelly: {
    moon: [ramp('#4c436d', '#8179a5', '#aca7c8', '#ddd5eb'), ramp('#564179', '#76549a', '#9572bd', '#c3a0d5'), '#d9c5e2'],
    peach: [ramp('#664154', '#b4677b', '#e18ea0', '#ffc5b3'), ramp('#793e5b', '#b86579', '#f8a093', '#ffe0b5'), '#ffdfb9'],
    'star-purple': [ramp('#413454', '#685487', '#8974af', '#baa3d5'), ramp('#714e78', '#b281ab', '#e1a4c1', '#ffddca'), '#ead9db'],
  },
}

export const SPECIES = Object.freeze(Object.fromEntries(
  Object.entries(palettes).map(([name, variants]) => [name, Object.freeze(Object.keys(variants))]),
))

const oval = [[2, 6], [1, 7], [0, 8], [0, 8], [1, 7], [2, 6]]
const paw = [[1, 3], [0, 4], [0, 4], [1, 3]]
const step = [[1, 3], [1, 3], [0, 4], [0, 4]]

const rect = (ctx, c, x, y, w = 1, h = 1) => {
  ctx.fillStyle = c
  ctx.fillRect(x, y, w, h)
}

// Inclusive scanline spans measured from a piece's own anchor. An inset keeps
// the stepped silhouettes crisp, with one flat light and one flat shadow.
function shell(ctx, x, y, spans, p, lighter = true) {
  const [ink, shade, base, light] = p
  for (let i = 0; i < spans.length; i++) {
    const [l, r] = spans[i]
    rect(ctx, ink, x + l, y + i, r - l + 1)
    if (!i || i === spans.length - 1) continue
    const a = Math.max(l + 1, spans[i - 1][0], spans[i + 1][0])
    const b = Math.min(r - 1, spans[i - 1][1], spans[i + 1][1])
    if (a > b) continue
    rect(ctx, shade, x + a, y + i, b - a + 1)
    const end = b - Number(b - a > 1)
    if (i < spans.length - 2) rect(ctx, base, x + a, y + i, end - a + 1)
    if (lighter && i <= 2 && end - a >= 2) rect(ctx, light, x + a, y + i, end - a - 1)
  }
}

// Hand-placed patches retain their shape and a real transparent edge. Dots
// leave the underlying cel alone; digits select a flat color in the ramp.
function patch(ctx, x, y, rows, p) {
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]
    for (let j = 0; j < row.length;) {
      const key = row[j]
      let end = j + 1
      while (row[end] === key) end++
      if (key !== '.') rect(ctx, p[key], x + j, y + i, end - j)
      j = end
    }
  }
}

function eye(ctx, x, y, ink, iris, closed, drowsy = false) {
  if (closed) {
    rect(ctx, ink, x, y + 1, 3)
    if (drowsy) rect(ctx, ink, x + 2, y)
  } else {
    rect(ctx, ink, x, y, 3, 3)
    rect(ctx, iris, x + 1, y)
    rect(ctx, '#fff3db', x, y)
  }
}

const unit = n => ((n % 1) + 1) % 1
const wave = (u, offset = 0) => [0, 1, 0, -1][Math.floor(unit(u + offset) * 4)]
const swing = (u, offset = 0) => wave(u, offset) > 0 ? 1 : 0

const catBody = [[5, 10], [3, 11], [2, 12], [1, 12], [0, 12], [0, 12], [0, 12], [0, 13], [1, 13], [2, 12]]
const catCurl = [[4, 12], [2, 14], [1, 15], [0, 15], [0, 16], [0, 16], [1, 16], [3, 15]]
const catMask = [[3, 9], [1, 10], [0, 11], [0, 11], [0, 12], [0, 12], [1, 11], [3, 9]]
const catEar = [[0, 1], [0, 2], [0, 3], [0, 4], [0, 5], [1, 5]]
const catFarEar = [[3, 4], [2, 4], [1, 4], [0, 4], [0, 4], [0, 3]]
const catTail = [
  [[0, 2], [0, 3], [0, 3], [0, 2], [0, 2], [0, 3], [1, 4], [1, 7], [2, 8], [3, 8], [5, 7]],
  [[1, 3], [0, 3], [0, 2], [0, 2], [0, 2], [1, 3], [1, 4], [2, 6], [3, 8], [4, 8], [5, 7]],
]

function cat(ctx, v, [p, muzzle, iris], a) {
  const { moving, sleep, listen, closed, gait, idle } = a
  const back = wave(gait, 0.5)
  const fore = wave(gait, 0.02)
  const lift = moving ? -swing(gait, 0.03) : -swing(idle, 0.19)
  const flick = swing(idle, 0.46)
  const hx = sleep ? 15 : 16 + Number(moving)
  const hy = sleep ? 18 - swing(idle, 0.69) : 10 + lift - Number(listen)
  if (sleep) {
    shell(ctx, 6, 19, catCurl, p)
    shell(ctx, 5, 22 - swing(idle, 0.34), [[2, 6], [1, 8], [0, 9], [1, 10], [2, 10]], p)
  } else {
    shell(ctx, moving ? 2 : 4, 14 - flick, catTail[flick], p)
    if (v === 'tabby') {
      rect(ctx, p[1], (moving ? 2 : 4) + flick, 16 - flick, 3)
      rect(ctx, p[1], (moving ? 2 : 4) + 1, 19 - flick, 2)
    }
    shell(ctx, 9 + Number(moving), 16 + lift, catBody, p)
    shell(ctx, 8 + (moving ? back * 2 : 0), moving ? 23 - Math.max(0, back) : 23, paw, p)
    shell(ctx, 19 + (moving ? fore * 2 : Number(listen)), moving ? 23 - Math.max(0, fore) : 23, step, p)
  }
  if (v === 'tabby') {
    patch(ctx, sleep ? 10 : 11, sleep ? 20 : 18 + lift, ['1..1', '11.11', '.1..1'], p)
  } else if (v === 'calico') {
    patch(ctx, 10, sleep ? 20 : 18 + lift, ['.222', '22332', '23320', '.220'], chestnut)
    patch(ctx, 15, sleep ? 23 : 20 + lift, ['.1.', '122', '223', '.22'], soot)
  }
  const twitch = swing(idle, 0.71)
  const ey = hy - (sleep ? 2 : 5 + Number(listen) + twitch)
  shell(ctx, hx + 7, hy - (sleep ? 2 : 4 + Number(listen)), catFarEar, p, false)
  shell(ctx, hx + (sleep ? 1 : 0), ey, catEar, p)
  if (!sleep) patch(ctx, hx + 1, ey + 2, ['2.', '23', '222'], [p[0], p[1], '#c88792', '#e2a3a1'])
  shell(ctx, hx, hy, catMask, p)
  if (v === 'tabby') patch(ctx, hx + 3, hy + 1, ['111.1', '.1.1.', '.1...'], p)
  if (v === 'calico') {
    patch(ctx, hx + 1, hy + 1, ['.222.', '22322', '2232.', '.22..'], chestnut)
    patch(ctx, hx + 7, hy + 1, ['.22', '2332', '.22.'], soot)
  }
  patch(ctx, hx + 7, hy + 4, ['.222', '2332', '122.'], muzzle)
  eye(ctx, hx + 5, hy + 2, v === 'black' ? '#241b2b' : p[0], iris, closed, sleep)
  rect(ctx, v === 'black' ? '#d5949e' : '#a65c6c', hx + 11, hy + 4)
  rect(ctx, p[0], hx + 10, hy + 6)
  if (!sleep) {
    const wy = hy + 5 + swing(idle, 0.84)
    rect(ctx, p[3], hx + 2, wy, 2)
    rect(ctx, p[3], hx + 1, wy + 1)
  }
}

const frogBody = [[5, 14], [3, 16], [2, 18], [1, 19], [0, 19], [0, 20], [1, 20], [1, 19], [3, 18], [5, 16]]
const frogFace = [[5, 14], [3, 16], [2, 17], [1, 18], [0, 18], [0, 18], [1, 18], [2, 17], [4, 15]]
const frogKnee = [[3, 6], [1, 7], [0, 8], [0, 8], [0, 8], [1, 7], [2, 6]]
const frogFoot = [[3, 5], [1, 6], [0, 7], [0, 7], [1, 7]]
const turret = [[1, 3], [0, 4], [0, 5], [0, 5], [0, 5], [1, 4]]

function frog(ctx, v, [p, belly, iris], a) {
  const { moving, sleep, listen, closed, gait, idle } = a
  const hop = moving ? [0, 3, 4, 1][Math.floor(gait * 4)] : 0
  const puff = swing(idle, 0.38)
  const fy = sleep ? 15 : 12 - hop - Number(listen)
  shell(ctx, 6, (sleep ? 17 : 15) - hop, frogBody, p)
  shell(ctx, 5 - Number(moving), 20 - Math.floor(hop / 2), frogFoot, p, false)
  shell(ctx, 6, (sleep ? 19 : 18) - hop + Number(moving && hop === 3), frogKnee, p)
  shell(ctx, 19 + Number(moving), 22 - hop + Number(hop > 0), frogFoot, p, false)
  shell(ctx, 16, 17 - hop + Number(sleep) - Number(listen) - Number(sleep) * swing(idle, 0.72), oval, belly)
  shell(ctx, 10, fy - 2 - Number(listen), turret, p)
  shell(ctx, 21, fy - (sleep ? 2 : 4 + Number(listen)), turret, p)
  shell(ctx, 9, fy, frogFace, p)
  if (v === 'moss' || v === 'mint') {
    rect(ctx, p[1], 9, 21 - hop, 2)
    rect(ctx, p[1], 8, 22 - hop)
    rect(ctx, p[1], 12, 22 - hop)
    rect(ctx, p[1], 14, fy + 4)
  } else {
    rect(ctx, '#d98c91', 14, fy + 5, 2)
    rect(ctx, '#d98c91', 24, fy + 5)
  }
  if (closed) rect(ctx, p[1], 12, fy, 3)
  else {
    rect(ctx, p[0], 12, fy - 1, 3, 2)
    rect(ctx, iris, 13, fy - 1)
  }
  eye(ctx, 22, fy - Number(!sleep) * 2, p[0], iris, closed, sleep)
  const mouth = fy + 5 + Number(sleep)
  rect(ctx, p[1], 19, mouth, 5 + puff)
  rect(ctx, p[1], 24 + puff, mouth - 1, 2)
  if (puff && !sleep) rect(ctx, belly[3], 21, mouth + 1, 4)
  if (sleep) rect(ctx, belly[2], 20, 23 - swing(idle, 0.91), 3)
  rect(ctx, p[0], 9, 24 - hop)
  rect(ctx, p[0], 23 + Number(moving), 25 - hop + Number(hop > 0))
}

const crowBody = [[6, 11], [4, 13], [3, 14], [2, 14], [0, 14], [0, 14], [1, 14], [2, 13], [4, 12], [6, 10]]
const crowHead = [[2, 6], [1, 8], [0, 9], [0, 9], [0, 9], [1, 8], [2, 7], [3, 7]]
const crowTail = [[9, 13], [7, 13], [4, 13], [2, 11], [0, 9], [0, 6], [1, 4]]
const crowWing = [[6, 11], [3, 12], [2, 12], [1, 11], [0, 10], [0, 7], [0, 4]]
const crowFlap = [
  [[0, 2], [0, 4], [0, 5], [0, 6], [1, 8], [1, 9], [2, 10], [2, 11], [3, 12], [4, 12], [5, 13], [6, 12], [8, 11]],
  [[0, 3], [0, 7], [0, 11], [1, 13], [2, 13], [3, 12], [5, 10]],
  [[7, 12], [5, 13], [3, 13], [3, 12], [2, 11], [1, 10], [1, 8], [0, 7], [0, 5], [0, 3], [0, 1]],
]
const crowBill = ramp('#291f2e', '#544357', '#746172', '#a38987')

function crow(ctx, v, [p, feather, iris], a) {
  const { moving, sleep, listen, closed, gait, idle } = a
  const flap = [0, 1, 2, 1][Math.floor(unit(gait + 0.12) * 4)]
  const bob = moving ? -2 - swing(gait, 0.4) : -swing(idle, 0.09)
  const hy = sleep ? 15 : 9 + bob - Number(listen) * 2
  const hx = sleep ? 14 : 17
  shell(ctx, 3, 17 + bob - swing(idle, 0.56), crowTail, p)
  if (!moving) {
    rect(ctx, p[0], 17, 23, 1, 3)
    rect(ctx, p[0], 19, 23, 1, 3)
    rect(ctx, crowBill[1], 16, 25, 4)
    rect(ctx, p[0], 16, 26, 5)
  } else {
    rect(ctx, p[0], 15, 23 + bob + swing(gait, 0.5), 4)
    rect(ctx, crowBill[2], 14, 23 + bob + swing(gait, 0.5))
  }
  shell(ctx, 9, 14 + bob, crowBody, p)
  if (v !== 'white-neck') patch(ctx, 20, 16 + bob, ['.21', '221', '.12', '11.'], feather)
  shell(ctx, hx, hy, crowHead, p)
  if (!sleep) {
    const by = hy + 3 - Number(listen)
    shell(ctx, 24, by, [[0, 2], [0, 4], [0, 5], [0, 3]], crowBill)
    rect(ctx, crowBill[0], 25, by + 2, 4)
    rect(ctx, crowBill[3], 26, by + 1)
  }
  if (moving) {
    const wx = [5, 4, 7][flap]
    const wy = [5, 14, 15][flap] + bob
    shell(ctx, wx, wy, crowFlap[flap], p)
    const quill = v === 'white-neck' ? p : feather
    const streak = [['3..', '.22', '..2'], ['.3..', '222.', '..2.'], ['.3..', '.22.', '22..']][flap]
    patch(ctx, wx + [1, 2, 3][flap], wy + [3, 2, 3][flap], streak, quill)
  } else {
    const wy = (sleep ? 17 : 15) + bob + swing(idle, 0.7)
    shell(ctx, 9, wy, crowWing, p)
    patch(ctx, 11, wy + 2, ['..2222', '.22...', '22.22.', '..22..'], v === 'white-neck' ? p : feather)
  }
  if (v === 'white-neck') {
    const ny = sleep ? 17 : 14 + bob - Number(listen)
    patch(ctx, sleep ? 19 : 20, ny, ['...2.', '.2332', '23321', '23221', '.221.', '..1..'], feather)
  }
  eye(ctx, sleep ? 19 : 22, hy + (sleep ? 0 : 2), p[0], iris, closed, sleep)
}

const rabbitBody = [[6, 11], [4, 13], [2, 14], [1, 15], [0, 16], [0, 16], [0, 16], [0, 16], [1, 16], [2, 15], [4, 14]]
const rabbitCrouch = [[4, 13], [2, 15], [1, 16], [0, 17], [0, 17], [0, 17], [2, 16]]
const rabbitFace = [[3, 7], [1, 8], [0, 9], [0, 10], [0, 11], [0, 11], [1, 10], [2, 9]]
const rabbitEar = [
  [[1, 3], [0, 4], [0, 4], [0, 4], [0, 4], [1, 5], [1, 5], [1, 5], [2, 5], [2, 5], [2, 4]],
  [[0, 2], [0, 3], [0, 4], [1, 4], [1, 5], [2, 5], [2, 6], [3, 6], [3, 6], [4, 6], [4, 5]],
]
const droop = [[3, 5], [2, 6], [1, 5], [1, 5], [0, 4], [0, 4], [0, 4], [0, 4], [1, 3]]

function rabbit(ctx, v, [p, puff, pink], a) {
  const { moving, sleep, listen, closed, gait, idle } = a
  const hop = moving ? [0, 2, 4, 2][Math.floor(gait * 4)] : 0
  const swish = swing(idle, 0.19)
  const hy = sleep ? 17 - swish : 12 - hop - Number(listen)
  const hx = 16 + Number(moving)
  const flop = swing(moving ? gait : idle, 0.68)
  shell(ctx, 3, (sleep ? 20 : 19) - hop - swish, [[1, 3], [0, 4], [0, 5], [0, 5], [1, 4], [2, 3]], puff)
  if (sleep) {
    shell(ctx, 7, 19, rabbitCrouch, p)
  } else {
    shell(ctx, 7, 15 - hop, rabbitBody, p)
    shell(ctx, 9 - Number(moving) * wave(gait, 0.12), 22 - hop, [[2, 6], [1, 7], [0, 8], [0, 8], [1, 7]], p)
    shell(ctx, 20 + Number(moving) * wave(gait, 0.3), 23 - hop, paw, p)
  }
  if (v === 'lop') {
    shell(ctx, hx + 3, hy - 2, [[1, 4], [0, 5], [0, 6], [1, 6], [2, 5]], p)
  } else if (sleep) {
    shell(ctx, hx - 7, hy - 1 + flop, [[0, 4], [0, 6], [1, 8], [2, 9], [4, 9], [7, 8]], p)
  } else {
    shell(ctx, hx + 4, hy - (listen ? 10 : 8) + flop, rabbitEar[0], p, false)
    shell(ctx, hx - (flop ? 4 : 2), hy - (moving ? 8 : 9 + Number(listen)), rabbitEar[flop], p)
    const ey = hy - (moving ? 8 : 9 + Number(listen))
    patch(ctx, hx - (flop ? 3 : 1), ey + 2, flop ? ['2...', '22..', '.22.', '..22', '..22'] : ['22', '23', '23', '.2', '.2'], [p[0], p[1], pink, '#efb3af'])
  }
  shell(ctx, hx, hy, rabbitFace, p)
  if (v === 'lop') {
    const ey = hy + flop - Number(listen) * 2
    shell(ctx, hx - 2, ey, droop, p)
    patch(ctx, hx - 1, ey + 3, ['.2.', '.32', '23.', '22.', '.2.'], [p[0], p[1], pink, '#efb3af'])
  }
  patch(ctx, hx + 6, hy + 5, ['.222', '2322', '112.'], puff)
  eye(ctx, hx + 5, hy + 2, p[0], '#db9c84', closed, sleep)
  rect(ctx, pink, hx + 10, hy + 4 - Number(!sleep) * swing(idle, 0.41), 2)
  rect(ctx, p[0], hx + 10, hy + 5)
  if (!sleep) rect(ctx, p[3], hx + 4, hy + 5 + swing(idle, 0.41), 2)
}

const foxBody = [[5, 13], [3, 15], [1, 16], [0, 17], [0, 18], [1, 18], [2, 17], [3, 15], [5, 13]]
const foxLongTail = [[0, 4], [0, 6], [0, 9], [0, 11], [1, 13], [1, 14], [2, 14], [3, 14], [5, 13], [7, 11]]
const foxLowTail = [[4, 8], [2, 10], [1, 12], [0, 14], [0, 15], [0, 14], [1, 13], [2, 11], [4, 8]]
const foxHead = [[3, 8], [2, 9], [1, 10], [0, 11], [0, 12], [1, 13], [2, 13], [3, 11], [4, 9]]
const foxEar = [[0, 1], [0, 2], [0, 3], [0, 4], [0, 5], [0, 6], [0, 6], [1, 5]]
const foxFarEar = [[4, 5], [3, 5], [2, 5], [1, 5], [0, 5], [0, 5], [1, 5]]

function fox(ctx, v, [p, fur, sock], a) {
  const { moving, sleep, listen, closed, gait, idle } = a
  const w = wave(gait, 0.13)
  const hind = wave(gait, 0.62)
  const bob = moving ? -swing(gait, 0.33) : -swing(idle, 0.04)
  const hy = sleep ? 17 : 10 + bob - Number(listen)
  const hx = 16
  const wag = swing(moving ? gait : idle, 0.51)
  if (sleep) {
    shell(ctx, 7, 18 + bob, foxBody, p)
  } else {
    shell(ctx, 1 + Number(!moving), 13 + wag - Number(listen), foxLongTail, p)
    patch(ctx, 2 + Number(!moving), 14 + wag - Number(listen), ['222', '3322', '332.', '1222', '.122'], fur)
    shell(ctx, 8, 15 + bob, foxBody, p)
    shell(ctx, 10 + (moving ? hind * 3 : 0), 21 - Number(moving && hind > 0), step, sock)
    shell(ctx, 19 + (moving ? w * 3 : 0), 22 - Number(moving && w < 0), step, sock)
  }
  shell(ctx, hx + 5, hy - (sleep ? 2 : 5 + Number(listen)), foxFarEar, p, false)
  const ey = hy - (sleep ? 3 : 6 + Number(listen) + swing(idle, 0.74))
  shell(ctx, hx + 1, ey, foxEar, p)
  if (!sleep) patch(ctx, hx + 2, ey + 2, ['2..', '22.', '232', '232'], sock)
  shell(ctx, hx, hy, foxHead, p)
  patch(ctx, hx + 2, hy + 4, ['2........', '232....22', '22322223222', '.122223222.', '..122222...'], fur)
  if (!sleep) {
    patch(ctx, 19, hy + 8, ['.222', '2323', '.232', '.12.'], fur)
    if (v === 'red') rect(ctx, '#ea8154', hx + 6, hy + 2, 3)
  }
  rect(ctx, sock[0], hx + 12, hy + 5, 2)
  rect(ctx, sock[0], hx + 12, hy + 6)
  eye(ctx, hx + 7, hy + 3, sock[0], '#f8d080', closed, sleep)
  if (sleep) {
    shell(ctx, 4, 19 - wag, foxLowTail, p)
    patch(ctx, 13, 22 - wag, ['222..', '23222', '2322.', '122..'], fur)
  } else {
    rect(ctx, p[1], hx + 9, hy + 7 + swing(idle, 0.79), 3)
  }
}

const capyBody = [[5, 14], [3, 16], [2, 18], [1, 19], [0, 20], [0, 20], [0, 20], [0, 20], [1, 20], [2, 19], [3, 18], [5, 17]]
const capyNap = [[6, 16], [3, 18], [2, 20], [1, 21], [0, 21], [0, 21], [1, 20], [3, 19], [5, 18]]
const capyHead = [[3, 9], [2, 10], [1, 11], [0, 12], [0, 12], [0, 12], [0, 12], [1, 11], [3, 10], [5, 9]]
const capyEar = [[1, 3], [0, 4], [0, 4], [0, 4], [1, 3]]
const fruitShape = [[1, 2], [0, 3], [0, 3], [0, 3], [1, 2]]

function capybara(ctx, v, [p, muzzle, fruit], a) {
  const { moving, sleep, listen, closed, gait, idle } = a
  const wa = wave(gait, 0.09)
  const wb = wave(gait, 0.57)
  const bob = -swing(moving ? gait : idle, 0.23)
  const chew = !sleep && !listen ? swing(idle, 0.62) : 0
  const hx = 16 + Number(moving)
  const hy = (sleep ? 16 : 12 - Number(listen) * 2) + bob
  if (sleep) {
    shell(ctx, 4, 18, capyNap, p)
    rect(ctx, p[3], 12, 21 + swing(idle, 0.46), 4)
  } else {
    shell(ctx, 4 + Number(moving), 14 + bob, capyBody, p)
    shell(ctx, 7 + (moving ? wb * 2 : 0), 22 - Number(moving && wb > 0), [[1, 3], [0, 4], [0, 4], [0, 4], [1, 4]], muzzle)
    shell(ctx, 18 + (moving ? wa * 2 : 0), 22 - Number(moving && wa > 0), step, muzzle)
  }
  patch(ctx, 8, (sleep ? 21 : 19) + bob, ['1.2.1.', '.2.1.2', '..1.2.'], p)
  shell(ctx, hx + 7, hy - 1, [[1, 2], [0, 3], [0, 3], [1, 2]], p, false)
  const ey = hy - (sleep ? 1 : 2 + Number(listen) + swing(idle, 0.83))
  shell(ctx, hx + 1, ey, capyEar, p)
  rect(ctx, muzzle[2], hx + 2, ey + 1, 2)
  shell(ctx, hx, hy, capyHead, p)
  patch(ctx, hx + 8, hy + 3, ['.222', '2232', '2322', '2232', '.12.'], muzzle)
  eye(ctx, hx + 4, hy + 2, p[0], '#e8b18a', closed, sleep)
  rect(ctx, p[0], hx + 11, hy + 4, 2)
  rect(ctx, p[0], hx + 8, hy + 7 + chew, 4)
  if (chew) rect(ctx, '#f4c9a1', hx + 9, hy + 7, 2)
  const fx = sleep ? 26 : moving ? 26 : 25
  const fy = sleep ? 22 : 22 + (moving ? bob : -chew)
  shell(ctx, fx, fy, fruitShape, fruit)
  rect(ctx, '#526645', fx + 2, fy - 1, 2)
  rect(ctx, '#779055', fx + 3, fy - 2)
  rect(ctx, fruit[3], fx + 1, fy + 1)
  if (v === 'yuzu') rect(ctx, fruit[2], fx + 2, fy + 2)
  if (!moving && !sleep) rect(ctx, muzzle[2], fx - 1, fy + 3, 2)
}

const parrotBody = [[5, 11], [3, 13], [2, 14], [1, 14], [1, 13], [0, 13], [0, 12], [1, 11], [2, 10], [4, 8]]
const parrotMask = [[3, 7], [2, 8], [1, 9], [0, 9], [0, 9], [0, 9], [1, 8], [2, 7], [4, 6]]
const parrotTail = [[10, 13], [8, 12], [6, 12], [5, 11], [4, 9], [2, 8], [1, 6], [0, 4], [0, 2], [0, 0]]
const parrotWing = [[4, 8], [2, 9], [1, 10], [0, 9], [0, 8], [0, 7], [0, 5], [1, 3]]
const parrotFlap = [
  [[2, 4], [1, 6], [0, 7], [0, 8], [1, 9], [2, 10], [3, 11], [4, 12], [5, 13], [7, 12], [9, 11]],
  [[0, 4], [0, 8], [0, 11], [1, 13], [3, 13], [5, 12], [7, 10]],
  [[8, 12], [6, 13], [4, 13], [2, 12], [1, 11], [0, 9], [0, 7], [0, 4], [0, 2]],
]

function parrot(ctx, v, [p, face, cheek], a) {
  const { moving, sleep, listen, closed, gait, idle } = a
  const flap = [0, 1, 2, 1][Math.floor(unit(gait + 0.28) * 4)]
  const bob = moving ? -2 - swing(gait, 0.5) : -swing(idle, 0.17)
  const hx = sleep ? 15 : 18
  const hy = sleep ? 13 : 8 + bob - Number(listen)
  shell(ctx, 3 + Number(!moving), 17 + bob - swing(idle, 0.72), parrotTail, p, false)
  patch(ctx, 6 + Number(!moving), 20 + bob - swing(idle, 0.72), ['....22', '...22.', '..22..', '22....'], p)
  if (moving) {
    rect(ctx, face[1], 18, 24 + bob + swing(gait, 0.12), 3)
  } else {
    rect(ctx, p[0], 18, 23, 1, 3)
    rect(ctx, p[0], 20, 24, 1, 2)
    rect(ctx, face[1], 17, 25, 5)
    rect(ctx, p[0], 17, 26, 6)
  }
  shell(ctx, 10, (sleep ? 17 : 14) + bob, parrotBody, p)
  if (v === 'cockatiel' && !sleep) {
    const dy = -Number(listen) - swing(idle, 0.61)
    patch(ctx, hx - 4, hy - 4 + dy, ['33......', '.233....', '..1233..', '....233.', '.....233', '......23', '.......2'], face)
  }
  shell(ctx, hx, hy, parrotMask, face)
  if (v === 'budgie') patch(ctx, hx + 1, hy + 1, ['11...', '.11..', '11...', '.11..'], p)
  if (v === 'lovebird') patch(ctx, hx + 6, hy + 1, ['23.', '.23', '.23'], face)
  if (!sleep) {
    const cy = hy + 5
    rect(ctx, cheek, hx + 3, cy, v === 'budgie' ? 2 : 3)
    rect(ctx, cheek, hx + 3, cy + 1, 2)
    if (v === 'budgie') rect(ctx, p[0], hx + 2, cy + 1)
    const beak = v === 'lovebird'
      ? ramp('#633341', '#a54553', '#e46f67', '#ffa67d')
      : ramp('#644b53', '#b17b62', '#e1ad75', '#ffdb9a')
    shell(ctx, hx + 8, hy + 3, [[0, 2], [0, 3], [0, 3], [1, 3], [2, 2]], beak)
    rect(ctx, beak[3], hx + 9, hy + 4)
    rect(ctx, beak[0], hx + 10, hy + 6 + swing(idle, 0.91))
  }
  if (moving) {
    const wx = [5, 5, 7][flap]
    const wy = [4, 14, 15][flap] + bob
    shell(ctx, wx, wy, parrotFlap[flap], p)
    const quill = v === 'cockatiel' ? white : p
    patch(ctx, wx + [3, 3, 4][flap], wy + [3, 2, 3][flap], ['33.', '.33', '..2'], quill)
  } else {
    const wy = (sleep ? 16 : 15) + bob + swing(idle, 0.47)
    shell(ctx, 11, wy, parrotWing, p)
    const quill = v === 'cockatiel' ? white : p
    patch(ctx, 13, wy + 2, ['..332', '.332.', '232..', '22...'], quill)
    if (v === 'budgie') patch(ctx, 14, wy + 1, ['..0.', '.0.0', '0.0.', '.0..'], p)
  }
  eye(ctx, hx + (sleep ? 6 : 5), hy + 2, '#40303f', v === 'budgie' ? '#eedab8' : '#d6a379', closed, sleep)
}

const jellyBell = [
  [[8, 16], [5, 19], [3, 21], [2, 22], [1, 23], [1, 23], [0, 24], [0, 24], [0, 24], [0, 24], [0, 24], [1, 23], [2, 22]],
  [[8, 14], [5, 17], [3, 19], [2, 20], [1, 21], [1, 21], [0, 22], [0, 22], [0, 22], [0, 22], [0, 22], [0, 22], [0, 22], [1, 21], [2, 20]],
]
const jellyRing = ['.11.', '1221', '1221', '.11.']

function jelly(ctx, v, [p, motif, glint], a) {
  const { moving, sleep, listen, closed, gait, idle } = a
  const loop = moving ? gait : idle
  const tall = Number(!sleep && (listen || swing(loop, 0.14)))
  const x = 3 + tall
  const y = (sleep ? 10 : 8) - tall * 2
  const rim = y + 12 + tall * 2
  for (let i = 0; i < 5; i++) {
    const sway = sleep ? swing(idle, 0.19 * i) : wave(loop, i * 0.17)
    const length = (sleep ? 3 : 4) + (i % 2) + Number(moving && sway > 0)
    const tx = 7 + i * 4
    rect(ctx, p[0], tx, rim - 1, 2, 3)
    rect(ctx, p[1], tx, rim + 1, 2, 1 + Number(length > 4))
    rect(ctx, p[0], tx + sway, rim + 2, 2, length - 2)
    rect(ctx, motif[2], tx + sway, rim + 2)
    rect(ctx, i % 2 ? glint : p[3], tx + sway + Number(sway > 0), rim + length - 1)
  }
  shell(ctx, x, y, jellyBell[tall], p)
  const skirt = rim - 2
  rect(ctx, p[1], 6, skirt, 19)
  for (let i = 0; i < 5; i++) {
    const ry = skirt + Number((i + tall) % 2 === 0)
    rect(ctx, p[2], 6 + i * 4, ry, 3)
    rect(ctx, glint, 7 + i * 4, ry)
  }
  if (v === 'moon') {
    // Each gonad ring is separately outlined and has its own light center.
    const ringPaint = [motif[0], motif[0], glint, motif[3]]
    patch(ctx, 10, y + 3, jellyRing, ringPaint)
    patch(ctx, 16, y + 3, jellyRing, ringPaint)
    patch(ctx, 10, y + 8, jellyRing, ringPaint)
    patch(ctx, 16, y + 8, jellyRing, ringPaint)
    rect(ctx, motif[2], 11, y + 3)
    rect(ctx, motif[2], 17, y + 3)
    rect(ctx, motif[2], 11, y + 8)
    rect(ctx, motif[2], 17, y + 8)
    rect(ctx, p[3], 7, y + 5, 1, 2)
    if (!closed) rect(ctx, glint, 8, y + 4)
  } else if (v === 'peach') {
    patch(ctx, 8, y + 4, ['..33.....', '.32......', '32.......', '2........', '.....2..2'], motif)
    const ey = y + (sleep ? 8 : 7)
    eye(ctx, 15, ey, p[0], glint, closed, sleep)
    eye(ctx, 21, ey, p[0], glint, closed, sleep)
    rect(ctx, motif[0], 19, ey + 2 + swing(idle, 0.52))
    rect(ctx, motif[2], 13, ey + 2, 2)
    rect(ctx, motif[2], 24, ey + 2, 2)
  } else {
    patch(ctx, 13, y + 3, ['..3..', '..3..', '33233', '..3..', '..3..'], motif)
    rect(ctx, glint, 8 + swing(idle, 0.27), y + 6)
    rect(ctx, glint, 22, y + 4 + swing(idle, 0.53))
    rect(ctx, motif[2], 9, y + 8)
    eye(ctx, 18, y + 7, p[0], glint, closed, sleep)
    rect(ctx, p[0], 22, y + 9 + swing(idle, 0.78))
  }
}

const renderers = { cat, frog, crow, rabbit, fox, capybara, parrot, jelly }
const rhythms = { cat: 1.68, frog: 1.37, crow: 1.21, rabbit: 1.42, fox: 1.66, capybara: 1.24, parrot: 1.18, jelly: 1.52 }

/** Paint a right-facing cel. phase drives locomotion; time drives secondary beats. */
export function drawSprite(ctx, species, variant, pose = {}) {
  if (!Object.hasOwn(renderers, species)) return
  const state = pose.state
  const moving = state === 'move'
  const sleep = state === 'sleep'
  const listen = state === 'listen'
  const closed = sleep || pose.blink === true
  const gait = unit(Number.isFinite(pose.phase) ? pose.phase : 0)
  const seconds = Number.isFinite(pose.time) ? pose.time : 0
  const idle = unit(seconds / (rhythms[species] * (sleep ? 1.6 : listen ? 0.82 : 1)))
  const variants = palettes[species]
  const name = Object.hasOwn(variants, variant) ? variant : SPECIES[species][0]
  const color = ctx.fillStyle
  try {
    renderers[species](ctx, name, variants[name], { moving, sleep, listen, closed, gait, idle })
  } finally {
    ctx.fillStyle = color
  }
}
