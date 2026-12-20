// Desk order is a presentation axis. Keep React's physical DOM order stable so
// reordering cannot detach native scrollports, focused editors or PTY nodes.
export function denRailStableRows(previousIds, rows) {
  const byId = new Map(rows.map(row => [row.id, row]))
  const result = []
  for (const id of previousIds) {
    if (!byId.has(id)) continue
    result.push(byId.get(id))
    byId.delete(id)
  }
  return result.concat([...byId.values()])
}

// Edge contact counts as intersecting, even at zero area. Observe the same
// positive boundary we use for interactivity, in both scroll directions.
const visibleRatio = 0.000001
export function denRailVisible(entry) {
  return entry.isIntersecting && entry.intersectionRatio >= visibleRatio
}

// An occurrence owns both observers: leaving main must retire queued callbacks
// as well as detach; returning may create an entirely new set of elements.
export function observeDenRailViewport(el, nodes, measure, visibility, env = globalThis) {
  let live = true
  const resized = () => { if (live) measure(el.clientWidth) }
  const resize = env.ResizeObserver ? new env.ResizeObserver(resized) : null
  const intersection = env.IntersectionObserver ? new env.IntersectionObserver(entries => {
    if (live) visibility(entries)
  }, { root: el, threshold: visibleRatio }) : null
  resize?.observe(el)
  if (intersection) for (const node of nodes) intersection.observe(node)
  resized()
  return { intersection, disconnect() { live = false; resize?.disconnect(); intersection?.disconnect() } }
}

// Axial slot geometry is measured in physical rail coordinates. Never call
// scrollIntoView here: also scrolling the vertical chat viewport is unwanted.
export function denRailDropIndex(rows, id, clientX) {
  if (!Number.isFinite(clientX)) return -1
  const index = rows.findIndex(row => row.id === id)
  if (index < 0) return -1
  const others = rows.filter(row => row.id !== id)
  const before = others.findIndex(row => clientX < (row.left + row.right) / 2)
  return before < 0 ? others.length : before
}

export function denRailEdgeVelocity(clientX, left, right) {
  const zone = Math.min(52, (right - left) / 3)
  if (zone <= 0) return 0
  const clamp = value => Math.max(0, Math.min(1, value))
  return 20 * (clamp((clientX - right + zone) / zone) ** 2 - clamp((left + zone - clientX) / zone) ** 2)
}

/** CSS/WAAPI-only FLIP and pointer sorting. The data owner applies at most one
 * transaction; no preview ever changes DOM order or guest ownership. */
export function createDenRail({ getRail, getBoards, onReorder, onGeometry, env = globalThis.window }) {
  let gesture = null
  let suppress = null
  let frame = null
  let flipFrame = null
  let previous = null
  let mark = null
  const animations = new Map()
  const now = () => env?.performance?.now?.() ?? Date.now()
  const reduceMotion = () => env?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true
  const currentRows = () => getBoards().filter(row => row.node && !row.node.hidden && row.node.isConnected !== false)
  const sameRows = (a, b) => a.length === b.length && a.every((id, i) => id === b[i].id)
  const cancelAnimations = () => {
    if (flipFrame !== null) env?.cancelAnimationFrame(flipFrame)
    flipFrame = null
    for (const { animation } of animations.values()) animation.cancel()
    animations.clear()
  }
  const clearMark = () => { if (mark) delete mark.dataset.denRailDrop; mark = null }
  const geometries = rows => rows.map(({ id, node }) => {
    const { left, right } = node.getBoundingClientRect()
    return { id, node, left, right }
  })
  const railPositions = (rail, rows) => {
    const origin = rail.getBoundingClientRect().left - rail.scrollLeft
    return new Map(geometries(rows).map(row => [row.id, { node: row.node, x: row.left - origin }]))
  }
  function followAnimations() {
    if (!animations.size || flipFrame !== null) return
    flipFrame = env?.requestAnimationFrame(() => {
      flipFrame = null
      for (const [node, { animation }] of animations) {
        if (animation.playState === 'finished' || animation.playState === 'idle' || node.isConnected === false) animations.delete(node)
      }
      onGeometry?.() // Include the final, untransformed placement.
      followAnimations()
    }) ?? null
  }
  function layout() {
    const rail = getRail()
    if (!rail) { cancel(); return }
    const rows = currentRows()
    const ids = rows.map(row => row.id)
    if (gesture && (gesture.rail !== rail || !sameRows(gesture.ids, rows))) finish(null, false)
    // Include only a permutation of the same nodes. Do not animate a Desk
    // switch, insertion, unmount, or anything that might start guest loading.
    const sameMembership = previous?.rail === rail && previous.ids.length === ids.length
      && rows.every(({ id, node }) => previous.positions.get(id)?.node === node)
    const reordered = sameMembership && !sameRows(previous.ids, rows)
    if (sameMembership && !reordered && animations.size) return
    const old = previous
    // Interrupt a prior FLIP from its current visual offset, not its eventual
    // endpoint, when a second keyboard reorder lands before it finishes.
    const currentOffsets = new Map()
    if (reordered) for (const [node, { animation, dx }] of animations) {
      const progress = animation.effect?.getComputedTiming?.().progress
      if (Number.isFinite(progress)) currentOffsets.set(node, dx * (1 - progress))
    }
    if (!sameMembership || reordered) cancelAnimations()
    const positions = railPositions(rail, rows)
    previous = { rail, ids, positions }
    // Registration measures the first placement. Later CSS order / slot changes
    // can move a placeholder without resizing or scrolling any observed box.
    if (old && onGeometry) {
      const changed = !sameMembership || reordered || ids.some(id => positions.get(id).x !== old.positions.get(id).x)
      if (changed) onGeometry()
    }
    if (!reordered || reduceMotion()) return
    for (const [id, next] of positions) {
      const before = old.positions.get(id)
      const dx = before.x + (currentOffsets.get(next.node) ?? 0) - next.x
      if (Math.abs(dx) < 0.75 || typeof next.node.animate !== 'function') continue
      const animation = next.node.animate([{ transform: `translateX(${dx}px)` }, { transform: 'translateX(0px)' }], {
        duration: 170, easing: 'cubic-bezier(.2,.75,.3,1)',
      })
      animations.set(next.node, { animation, dx })
    }
    followAnimations()
  }
  function updateMark() {
    if (!gesture?.dragging) return null
    clearMark()
    const rows = currentRows()
    if (getRail() !== gesture.rail || !sameRows(gesture.ids, rows)) return null
    const to = denRailDropIndex(geometries(rows), gesture.id, gesture.x)
    const from = rows.findIndex(row => row.id === gesture.id)
    if (to < 0 || from < 0 || to === from) return null
    const others = rows.filter(row => row.id !== gesture.id)
    const neighbor = others[to] ?? others.at(-1)
    if (neighbor) {
      mark = neighbor.node
      mark.dataset.denRailDrop = to < others.length ? 'before' : 'after'
    }
    return to
  }
  function scheduleEdge() {
    if (frame !== null || !gesture?.dragging) return
    frame = env?.requestAnimationFrame(() => {
      frame = null
      if (!gesture?.dragging) return
      const rail = gesture.rail
      const box = rail.getBoundingClientRect()
      const dx = denRailEdgeVelocity(gesture.x, box.left, box.right)
      const before = rail.scrollLeft
      rail.scrollLeft = Math.max(0, Math.min(rail.scrollWidth - rail.clientWidth, before + dx))
      if (rail.scrollLeft === before) return
      updateMark()
      onGeometry?.()
      scheduleEdge()
    }) ?? null
  }
  function finish(event, commit) {
    const g = gesture
    if (!g || (event && (event.pointerId !== g.pointerId || event.currentTarget !== g.target))) return
    if (Number.isFinite(event?.clientX)) g.x = event.clientX
    let to = null
    if (commit && g.dragging) {
      const box = g.rail.getBoundingClientRect()
      if (g.x >= box.left - 24 && g.x <= box.right + 24 && event.clientY >= box.top && event.clientY <= box.bottom) to = updateMark()
    }
    // Mark before releasing capture: a synchronous lostpointercapture is harmless.
    gesture = null
    if (frame !== null) env?.cancelAnimationFrame(frame)
    frame = null
    clearMark()
    if (g.dragging) {
      suppress = { id: g.id, deadline: now() + 500 }
      delete g.rail.dataset.denRailDragging
      delete g.node.dataset.denRailSource
      event?.preventDefault()
      event?.stopPropagation()
    }
    if (g.target.hasPointerCapture?.(g.pointerId)) g.target.releasePointerCapture(g.pointerId)
    if (to !== null) onReorder(g.id, to)
  }
  function handleTitle(id) {
    return {
      onPointerDown(event) {
        if (gesture || event.defaultPrevented || event.button !== 0 || event.isPrimary === false
          || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
        const rail = getRail()
        const rows = currentRows()
        const row = rows.find(value => value.id === id)
        const target = event.currentTarget
        if (!rail || !row || rows.length < 2 || typeof target.setPointerCapture !== 'function') return
        suppress = null
        try { target.setPointerCapture(event.pointerId) } catch { return }
        gesture = { id, pointerId: event.pointerId, node: row.node, rail, target,
          ids: rows.map(value => value.id), x: event.clientX, startX: event.clientX, startY: event.clientY, dragging: false }
      },
      onPointerMove(event) {
        const g = gesture
        if (!g || g.id !== id || g.pointerId !== event.pointerId) return
        if (!g.dragging) {
          const dx = Math.abs(event.clientX - g.startX)
          const dy = Math.abs(event.clientY - g.startY)
          if (dy > dx && dy > 7) { finish(event, false); return }
          if (dx < 7) return
          cancelAnimations()
          g.dragging = true
          g.rail.dataset.denRailDragging = ''
          g.node.dataset.denRailSource = ''
        }
        event.preventDefault()
        event.stopPropagation()
        g.x = event.clientX
        updateMark()
        scheduleEdge()
      },
      onPointerUp: event => finish(event, true),
      onPointerCancel: event => finish(event, false),
      onLostPointerCapture: event => finish(event, false),
      onClickCapture(event) {
        if (event.detail === 0 || suppress?.id !== id || now() > suppress.deadline) return
        suppress = null
        event.preventDefault()
        event.stopPropagation()
      },
      onKeyDown(event) {
        if (gesture?.id !== id || event.key !== 'Escape' || event.isComposing || event.nativeEvent?.isComposing) return
        event.preventDefault()
        event.stopPropagation()
        finish(null, false)
      },
    }
  }
  function cancel() { finish(null, false); cancelAnimations(); previous = null; suppress = null }
  return { handleTitle, layout, cancel, isDragging: () => gesture?.dragging === true }
}
