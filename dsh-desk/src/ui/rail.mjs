import { denActive, denScrollLeft } from '../den-controller.mjs'
import { createDenRail, denRailStableRows, denRailVisible, observeDenRailViewport } from '../den-rail.mjs'

// Rail observers and ordered React rows survive panel/hosting changes. The
// ledger supplies the visual order; only opening or closing boards changes
// the physical list, so panning and sorting don't detach live content.
export function createWorkspaceRailHook(React, { store, actions, refreshGeometry, denRailWidth }) {
  const { useLayoutEffect, useRef, useState } = React
  return function useWorkspaceRail(state, desk, board, reveal, prefs, onConversation) {
    const { railGap } = prefs
    const strip = useRef(null)
    const [railNode, setRailNode] = useState(null)
    const attachRail = React.useCallback(node => { strip.current = node; setRailNode(node) }, [])
    const nodes = useRef(new Map())
    const stableIds = useRef([])
    const overlayMeasure = useRef(null)
    const refreshPlacements = React.useCallback(() => {
      refreshGeometry?.()
      overlayMeasure.current?.()
    }, [])
    const rail = React.useMemo(() => createDenRail({
      getRail: () => strip.current,
      getBoards: () => (denActive(store.getSnapshot()).desk?.boards ?? []).map(item => ({ id: item.id, node: nodes.current.get(item.id) })),
      onReorder: (id, to) => {
        const current = denActive(store.getSnapshot()).desk
        const from = current?.boards.findIndex(item => item.id === id) ?? -1
        if (from < 0 || from === to) return
        actions.focus(id, { pan: false })
        actions.reorderFocused(to - from)
      },
      onGeometry: refreshPlacements,
    }), [refreshPlacements])
    const [viewport, setViewport] = useState(0)
    const [visibleIds, setVisibleIds] = useState(() => new Set())
    const [warmed, setWarmed] = useState(() => new Set())
    const elementObserver = useRef(null)
    const scrollTimer = useRef(0)
    const lastDesk = useRef(null)
    const lastPrefs = useRef(prefs)
    const reflowScroll = useRef(null)
    const panning = useRef(false)
    useLayoutEffect(() => {
      if (!board?.id) return
      setWarmed(prev => prev.has(board.id) ? prev : new Set([...prev, board.id]))
    }, [board?.id])
    useLayoutEffect(() => () => rail.cancel(), [rail])
    const register = React.useCallback((id, node) => {
      const previous = nodes.current.get(id)
      if (previous) elementObserver.current?.unobserve(previous)
      if (node) { nodes.current.set(id, node); elementObserver.current?.observe(node) }
      else nodes.current.delete(id)
    }, [])
    useLayoutEffect(() => {
      if (!railNode) return
      const observers = observeDenRailViewport(railNode, nodes.current.values(), width => {
        setViewport(width); denRailWidth?.set(width); refreshPlacements()
      }, entries => {
        const next = entries.map(entry => [entry.target.dataset.boardId, denRailVisible(entry)])
        setVisibleIds(prev => {
          if (next.every(([id, visible]) => prev.has(id) === visible)) return prev
          const copy = new Set(prev)
          for (const [id, visible] of next) visible ? copy.add(id) : copy.delete(id)
          return copy
        })
        setWarmed(prev => {
          if (!next.some(([id, visible]) => visible && !prev.has(id))) return prev
          const copy = new Set(prev)
          for (const [id, visible] of next) if (visible) copy.add(id)
          return copy
        })
      })
      elementObserver.current = observers.intersection
      return () => {
        observers.disconnect(); elementObserver.current = null; clearTimeout(scrollTimer.current)
        setVisibleIds(new Set()); setViewport(0); denRailWidth?.set(0); lastDesk.current = null
      }
    }, [railNode, refreshPlacements])
    useLayoutEffect(() => {
      const el = strip.current
      // Settings hides the boards. Leave the last measured preferences intact
      // until the rail can actually restore its saved leading board.
      if (!onConversation || !el || viewport <= 0) {
        clearTimeout(scrollTimer.current)
        return
      }
      const switched = lastDesk.current !== desk?.id
      const reflow = lastPrefs.current !== prefs
      lastDesk.current = desk?.id
      lastPrefs.current = prefs
      if (reflow) {
        // A live preference edit changes offsets even when nothing scrolls.
        // Discard old drag/animation coordinates and any queued anchor write.
        clearTimeout(scrollTimer.current)
        rail.cancel()
        refreshPlacements()
      }
      const restore = switched || reflow
      const anchor = desk?.anchorId ?? board?.id
      const node = nodes.current.get(restore ? anchor : reveal?.id ?? anchor)
      if (!node || node.hidden) { if (switched) el.scrollLeft = 0; return }
      const bounds = node.getBoundingClientRect()
      const viewportLeft = el.getBoundingClientRect().left + el.clientLeft
      const x = denScrollLeft({ current: el.scrollLeft, viewportLeft,
        viewportWidth: el.clientWidth, paneLeft: bounds.left, paneRight: bounds.right,
        limit: el.scrollWidth - el.clientWidth, restore, railGap })
      // Let intersection delivery unlock the chat as it enters. Never measure
      // again after scrolling or force a second commit before the first paint.
      if (Math.abs(x - el.scrollLeft) >= 1) {
        const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
        panning.current = !(restore || reveal?.immediate || reduced)
        el.scrollTo({ left: x, behavior: panning.current ? 'smooth' : 'instant' })
        refreshPlacements()
      } else if (panning.current) {
        // Quick reversal to a still-visible board: stop the outgoing motion.
        panning.current = false
        el.scrollTo({ left: x, behavior: 'instant' })
      }
      // Layout may clamp scrollLeft by itself. Neither that event nor our
      // instant scroll is a user pan that should replace a saved anchor.
      reflowScroll.current = reflow ? el.scrollLeft : null
    }, [desk?.id, viewport, reveal, refreshPlacements, prefs, railGap, rail, onConversation])
    const scroll = () => {
      refreshPlacements(); clearTimeout(scrollTimer.current)
      const reflow = reflowScroll.current
      reflowScroll.current = null
      if (!onConversation || rail.isDragging() || reflow === strip.current?.scrollLeft) return
      const deskId = desk?.id
      scrollTimer.current = setTimeout(() => {
        panning.current = false
        const el = strip.current
        const selected = denActive(store.getSnapshot()).desk
        if (!el || selected?.id !== deskId) return
        const left = el.getBoundingClientRect().left + el.clientLeft + railGap
        let nearest, distance = Infinity
        for (const item of selected.boards) {
          const rect = nodes.current.get(item.id)?.getBoundingClientRect()
          if (rect && Math.abs(rect.left - left) < distance) { nearest = item.id; distance = Math.abs(rect.left - left) }
        }
        if (nearest && nearest !== selected.anchorId) store.panTo(nearest)
      }, 130)
    }
    const orderedRows = denRailStableRows(stableIds.current,
      state.desks.flatMap(item => item.boards.map((pane, index) => ({ id: pane.id, pane, index, item }))))
    useLayoutEffect(() => { stableIds.current = orderedRows.map(row => row.id) }, [state.desks])
    // Page/zoom bookmarks replace the board record, not its geometry.
    const geometry = JSON.stringify(desk?.boards.map(item => [item.id, item.width]))
    useLayoutEffect(() => {
      rail.layout()
      overlayMeasure.current?.()
    }, [rail, geometry, desk?.id, viewport, prefs, onConversation, railNode])
    return { strip, overlayMeasure, rail, register, orderedRows, viewport, visibleIds, warmed, attachRail, scroll }
  }
}
