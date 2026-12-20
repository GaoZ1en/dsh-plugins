import { createDenRail } from '../den-rail.mjs'

export function denTabTarget(event, index, count) {
  if (!Number.isInteger(index) || index < 0 || index >= count || event.defaultPrevented || event.isComposing
      || event.nativeEvent?.isComposing || event.keyCode === 229 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return null
  switch (event.key) {
    case 'ArrowLeft': return (index + count - 1) % count
    case 'ArrowRight': return (index + 1) % count
    case 'Home': return 0
    case 'End': return count - 1
    default: return null
  }
}

export function denDeskReorderTarget(event, index, count) {
  if (!Number.isInteger(index) || index < 0 || index >= count || !event.shiftKey || event.defaultPrevented || event.isComposing
    || event.nativeEvent?.isComposing || event.keyCode === 229 || event.metaKey || event.ctrlKey || event.altKey) return null
  const next = event.key === 'ArrowLeft' ? index - 1 : event.key === 'ArrowRight' ? index + 1 : -1
  return next >= 0 && next < count ? next : null
}

export function denDeskContextKey(event) {
  if (event.defaultPrevented || event.isComposing || event.nativeEvent?.isComposing || event.keyCode === 229
    || event.metaKey || event.ctrlKey || event.altKey) return false
  return event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey === true)
}

export function denDeskContextItems(items, id, t, openDialog) {
  if (!items.some(item => item.id === id)) return []
  return (items.length > 1 ? ['renameDesk', 'deleteDesk'] : ['renameDesk'])
    .map(kind => ({ key: kind, label: t(kind), run: () => openDialog(kind, id) }))
}

export function createDeskTabs(React, { store, actions }, { button }, DeskContextMenu) {
  const { createElement: h, useState, useRef, useLayoutEffect } = React
  function Tabs({ variant, label, items, selected, onSelect, onContext, menuId, contextId }) {
    const ref = useRef(null)
    const restoreFocus = useRef(null)
    const reorder = (id, index, keyboard = false) => {
      const focused = ref.current?.ownerDocument.activeElement
      if (focused?.dataset.denDeskTab === id) restoreFocus.current = { tab: focused, keyboard }
      if (!store.reorderDesk(id, index)) { restoreFocus.current = null; actions.reportError() }
    }
    const rail = React.useMemo(() => variant === 'desk' ? createDenRail({
      getRail: () => ref.current,
      getBoards: () => Array.from(ref.current?.children ?? [], node => ({ id: node.dataset.denDeskTab, node })),
      onReorder: reorder,
    }) : null, [variant])
    const revealTab = tab => {
      const row = ref.current
      if (!row || !tab) return
      const base = row.getBoundingClientRect(), next = tab.getBoundingClientRect()
      if (next.left < base.left) row.scrollLeft += next.left - base.left
      if (next.right > base.right) row.scrollLeft += next.right - base.right
    }
    useLayoutEffect(() => () => rail?.cancel(), [rail])
    useLayoutEffect(() => {
      const last = restoreFocus.current
      restoreFocus.current = null
      if (last?.tab.isConnected) {
        const { tab } = last
        if (tab.ownerDocument.activeElement === tab.ownerDocument.body) tab.focus({ preventScroll: true })
        if (last.keyboard) revealTab(tab)
      }
      rail?.layout()
    }, [rail, items])
    useLayoutEffect(() => {
      const row = ref.current
      if (!row) return
      const reveal = () => revealTab(row.querySelector('[aria-selected=true]'))
      // The header commits before the boards. Measuring here forces layout
      // with the old guest geometry and before the PDF has paused.
      const win = row.ownerDocument?.defaultView
      if (!rail || !win?.requestAnimationFrame) { reveal(); return }
      const id = win.requestAnimationFrame(reveal)
      return () => win.cancelAnimationFrame(id)
    }, [rail, selected])
    return h('div', { ref, role: 'tablist', 'aria-label': label, className: 'kden-tablist kden-' + variant + '-tabs' },
      items.map((item, index) => {
        const gesture = rail?.handleTitle(item.id)
        const context = (event, keyboard) => {
          if (!onContext || event.defaultPrevented) return
          event.preventDefault()
          event.stopPropagation()
          rail?.cancel()
          const trigger = event.currentTarget
          const rect = trigger.getBoundingClientRect()
          const point = keyboard || (!event.clientX && !event.clientY) ? null : { x: event.clientX - rect.left, y: event.clientY - rect.top }
          onContext(item.id, trigger, point)
        }
        return button(item.label, item.label, event => {
          if (onContext && event.detail !== 0 && (event.ctrlKey || event.button !== 0)) return
          onSelect(item.id)
        }, {
          ...gesture, key: item.id, role: 'tab', 'aria-selected': item.id === selected, tabIndex: item.id === selected ? 0 : -1,
          'data-den-desk-tab': rail ? item.id : undefined, draggable: rail ? false : undefined,
          'aria-haspopup': onContext ? 'menu' : undefined, 'aria-expanded': onContext ? item.id === contextId : undefined,
          'aria-controls': item.id === contextId ? menuId : undefined,
          'aria-keyshortcuts': onContext ? 'Shift+F10 ContextMenu Shift+ArrowLeft Shift+ArrowRight' : undefined,
          onContextMenu: onContext ? event => context(event, false) : undefined,
          onKeyDown: event => {
            gesture?.onKeyDown(event)
            if (onContext && denDeskContextKey(event)) { context(event, true); return }
            if (rail?.isDragging()) return
            const newIndex = rail ? denDeskReorderTarget(event, index, items.length) : null
            if (newIndex !== null) {
              event.preventDefault(); event.stopPropagation()
              reorder(item.id, newIndex, true)
              return
            }
            const target = denTabTarget(event, index, items.length)
            if (target === null) return
            event.preventDefault()
            ref.current?.children[target]?.focus({ preventScroll: true })
            onSelect(items[target].id)
          },
        })
      }))
  }

  function DeskTabs({ desks, selected, t }) {
    const menuId = React.useId()
    const [request, setRequest] = useState(null)
    const desk = desks.find(item => item.id === request?.deskId)
    const items = React.useMemo(() => desks.map(({ id, name }) => ({ id, label: name })), [desks])
    return h(React.Fragment, null,
      h(Tabs, { variant: 'desk', label: t('desk'), selected, items, onSelect: actions.openDesk,
        menuId, contextId: desk?.id, onContext: (deskId, trigger, point) => setRequest({ deskId, trigger, point }) }),
      // DSH counts every [role=menu] as a modal, even a closed popover.
      // Only mount the semantic menu while a real Desk menu was requested.
      desk && request ? h(DeskContextMenu, { id: menuId, label: t('desk') + ' · ' + desk.name, request,
        dismiss: () => setRequest(null), items: denDeskContextItems(desks, desk.id, t, actions.openBoardDialog) }) : null)
  }

  return { Tabs, DeskTabs: React.memo(DeskTabs, (a, b) => a.selected === b.selected && a.t === b.t &&
    a.desks.length === b.desks.length && a.desks.every(({ id, name }, i) => id === b.desks[i].id && name === b.desks[i].name)) }
}
