import { seasonOf } from './observatory.mjs'
import { projectHaze, projectSky, skyCamera } from './sky.mjs'

// Half-magnitude bins, from -1.5 to 6. Cache the soft stellar profiles once
// per theme rather than creating gradients or applying blur on every scroll.
const side = 48
const colors = [[145,184,255],[182,205,255],[222,226,255],[255,212,179],[255,157,129]]
const tiles = new Map()
function atlas(doc, light) {
  if (tiles.has(light)) return tiles.get(light)
  const sheet = doc.createElement('canvas')
  sheet.width = side * 16; sheet.height = side * colors.length
  const ctx = sheet.getContext('2d')
  if (!ctx) return null
  const image = ctx.createImageData(sheet.width, sheet.height)
  for (let bin = 0; bin < 16; bin++) {
    const m = bin/2 - 1.5, radius = .68 + 1.29*((6-m)/6)**1.6
    const strength = .092 + .78*((6-m)/6)**1.54
    for (let row = 0; row < side; row++) for (let col = 0; col < side; col++) {
      const xx = (col-23.5)**2, yy = (row-23.5)**2, r2 = (xx+yy)/(radius*radius)
      let value = Math.exp(-r2/2)
      if (m < 4.1) value += .17*Math.exp(-r2/17) + .054*Math.exp(-r2/96)
      if (m < 2.6) {
        const falloff = (14 - 2.5*m)**2 / 2
        value += .34*(Math.exp(-xx/.59-yy/falloff) + Math.exp(-yy/.59-xx/falloff))
      }
      for (let hue = 0; hue < colors.length; hue++) {
        const p = ((hue*side+row)*sheet.width + bin*side + col)*4
        for (let i = 0; i < 3; i++) image.data[p+i] = colors[hue][i] * (light ? .45 : 1)
        image.data[p+3] = 255 * Math.min(.94, value*strength) * (light ? .66 : .88)
      }
    }
  }
  ctx.putImageData(image, 0, 0)
  tiles.set(light, sheet)
  return sheet
}

function paintSky(ctx, sheet, season, scrollTop, w, h, light) {
  const camera = skyCamera(season, scrollTop, w, h)
  ctx.clearRect(0, 0, w, h)
  projectHaze(camera, w, h, ({ rgb, alpha }, x, y, rx, ry, angle) => {
    const color = light ? rgb.map(c => Math.round(c*.46)) : rgb
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(angle)
    ctx.scale(rx, ry)
    const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
    for (const [r, intensity] of [[0,1],[.24,.76],[.55,.29],[.8,.06],[1,0]]) {
      glow.addColorStop(r, `rgba(${color.join(',')},${alpha*intensity*(light ? .65 : 1)})`)
    }
    ctx.fillStyle = glow
    ctx.fillRect(-1, -1, 2, 2)
    ctx.restore()
  })
  projectSky(camera, w, h, ({ mag, bv }, x, y) => {
    const hue = bv < -.1 ? 0 : bv < .32 ? 1 : bv < .8 ? 2 : bv < 1.42 ? 3 : 4
    const bin = Math.round((mag + 1.5)*2)
    const extent = mag < 2.8 ? 24 : mag < 4.3 ? 12 : 5
    const pad = side/2 - extent
    ctx.drawImage(sheet, bin*side+pad, hue*side+pad, extent*2, extent*2,
      x-extent/2, y-extent/2, extent, extent)
  })
}

// The listener belongs to Desk's own board. Disregard horizontal pans and
// nested editors/code panes. Never cancel or synthesize native scroll events.
export function chatOffset(target, board) {
  if (target.clientWidth < board.clientWidth*.85 || target.clientHeight < board.clientHeight*.58 ||
      target.scrollHeight <= target.clientHeight || !Number.isFinite(target.scrollTop)) return null
  return Math.max(0, Math.min(target.scrollTop, target.scrollHeight - target.clientHeight))
}

// Hold only the numerical position on the board, never the native scroller.
// It remains current when the preference is off or the canvas is parked.
export function createSkyScroll() {
  let offset = 0, listener
  return {
    position: () => offset,
    capture({ target, currentTarget }) {
      const top = chatOffset(target, currentTarget)
      if (top === null || top === offset) return
      offset = top
      listener?.()
    },
    subscribe(notify) {
      listener = notify
      return () => { if (listener === notify) listener = undefined }
    },
  }
}

export function createStarfield(React, prefs) {
  const enabled = () => prefs.getSnapshot().starfield
  return function Starfield({ sessionId, active, useTheme, scroll }) {
    const ref = React.useRef(null)
    const show = React.useSyncExternalStore(prefs.subscribe, enabled)
    const theme = useTheme(snapshot => snapshot)
    React.useLayoutEffect(() => {
      const canvas = ref.current
      if (!canvas) return
      const doc = canvas.ownerDocument, win = doc.defaultView
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      const light = Number(win.getComputedStyle(canvas).color.match(/\d+/)?.[0]) > 128
      const sheet = atlas(doc, light)
      if (!sheet) return
      const season = seasonOf(sessionId), motion = win.matchMedia('(prefers-reduced-motion: reduce)')
      let frame = 0
      const draw = () => {
        frame = 0
        const w = canvas.clientWidth, h = canvas.clientHeight
        if (!w || !h || doc.hidden) return
        const dpr = Math.min(win.devicePixelRatio, 2, Math.sqrt(4800000/(w*h)))
        const width = Math.round(w*dpr), height = Math.round(h*dpr)
        if (canvas.width !== width || canvas.height !== height) {
          canvas.width = width; canvas.height = height
          ctx.setTransform(width/w, 0, 0, height/h, 0, 0)
        }
        paintSky(ctx, sheet, season, motion.matches ? 0 : scroll.position(), w, h, light)
      }
      const schedule = () => { if (!frame && !doc.hidden) frame = win.requestAnimationFrame(draw) }
      const stop = scroll.subscribe(() => { if (!motion.matches) schedule() })
      const resize = new win.ResizeObserver(schedule)
      resize.observe(canvas)
      doc.addEventListener('visibilitychange', schedule)
      motion.addEventListener('change', schedule)
      schedule()
      return () => {
        resize.disconnect()
        stop()
        doc.removeEventListener('visibilitychange', schedule)
        motion.removeEventListener('change', schedule)
        if (frame) win.cancelAnimationFrame(frame)
      }
    }, [sessionId, active, show, theme, scroll])
    return active && show ? React.createElement('canvas', {
      ref, className: 'kden-starfield', 'aria-hidden': true,
    }) : null
  }
}
