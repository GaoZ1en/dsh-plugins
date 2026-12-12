export function denCompactMenuPosition(anchor, box, viewport) {
  const margin = 8, gap = 5
  const clamp = (start, limit) => Math.max(margin, Math.min(start, limit - margin))
  const below = anchor.bottom + gap
  const above = anchor.top - gap - box.height
  const y = below + box.height > viewport.height - margin && above >= margin ? above : below
  return { left: clamp(anchor.left, viewport.width - box.width), top: clamp(y, viewport.height - box.height) }
}

export function createDeskContextMenu(React, { icon, icons, button }) {
  const { createElement: h, useRef, useLayoutEffect } = React
  return function DeskContextMenu({ id, label, items, request, dismiss, variant }) {
    const choice = variant === 'choice'
    const ref = useRef(null)
    const placeRef = useRef(null)
    const close = (restore = false) => {
      if (ref.current?.matches(':popover-open')) ref.current.hidePopover()
      if (restore && request?.trigger.isConnected) request.trigger.focus({ preventScroll: true })
      dismiss()
    }
    useLayoutEffect(() => {
      const popup = ref.current
      if (!request || !request.trigger.isConnected) { if (popup.matches(':popover-open')) popup.hidePopover(); return }
      const doc = popup.ownerDocument
      const win = doc.defaultView
      const place = () => {
        const viewport = { width: doc.documentElement.clientWidth, height: doc.documentElement.clientHeight }
        const rect = request.trigger.getBoundingClientRect()
        const point = request.point
        const anchor = point ? { left: rect.left + point.x, top: rect.top + point.y, bottom: rect.top + point.y } : rect
        const { left, top } = denCompactMenuPosition(anchor, popup.getBoundingClientRect(), viewport)
        popup.style.left = left + 'px'
        popup.style.top = top + 'px'
      }
      const onBeforeToggle = event => { if (event.newState === 'closed') popup.removeAttribute('role') }
      const onToggle = () => { if (!popup.matches(':popover-open')) dismiss() }
      try {
        if (!popup.matches(':popover-open')) popup.showPopover({ source: request.trigger })
        if (!popup.matches(':popover-open')) { dismiss(); return }
        popup.setAttribute('role', 'menu')
        place()
        popup.querySelector('button:not(:disabled)')?.focus({ preventScroll: true })
      } catch { close(); return }
      const row = request.trigger.parentElement
      placeRef.current = place
      popup.addEventListener('beforetoggle', onBeforeToggle)
      popup.addEventListener('toggle', onToggle)
      win?.addEventListener('resize', place)
      row?.addEventListener('scroll', place)
      return () => {
        placeRef.current = null
        popup.removeAttribute('role')
        popup.removeEventListener('beforetoggle', onBeforeToggle)
        popup.removeEventListener('toggle', onToggle)
        win?.removeEventListener('resize', place)
        row?.removeEventListener('scroll', place)
      }
    }, [request])
    useLayoutEffect(() => { placeRef.current?.() })
    const navigate = event => {
      if (event.defaultPrevented || event.isComposing || event.nativeEvent?.isComposing) return
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(true); return }
      if (event.key === 'Tab') { close(true); return }
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
      const entries = [...ref.current.querySelectorAll('button:not(:disabled)')]
      if (!entries.length) return
      const index = entries.indexOf(event.target)
      const to = event.key === 'Home' ? 0 : event.key === 'End' ? entries.length - 1
        : event.key === 'ArrowDown' ? (index + 1) % entries.length
        : index < 0 ? entries.length - 1 : (index + entries.length - 1) % entries.length
      event.preventDefault()
      event.stopPropagation()
      const entry = entries[to]
      entry.focus({ preventScroll: true })
      if (choice) {
        const menu = ref.current
        const start = menu.getBoundingClientRect().top + menu.clientTop
        const end = start + menu.clientHeight
        const { top, bottom } = entry.getBoundingClientRect()
        if (top < start) menu.scrollTop += top - start
        else if (bottom > end) menu.scrollTop += bottom - end
      }
    }
    return h('div', { id, popover: 'auto', ref, className: choice ? 'kden-menu kden-choice-menu' : 'kden-menu', 'aria-label': label, onKeyDown: navigate },
      items.map(item => button(choice ? h(React.Fragment, null,
        h('span', { className: 'kden-choice-menu-main' },
          item.icon && h('span', { className: 'kden-choice-menu-icon' }, icon(icons[item.icon], 16)),
          h('span', { className: 'kden-choice-menu-label' }, item.label)),
        h('span', { className: 'kden-choice-menu-check', 'aria-hidden': true }, item.checked ? icon('m3 8 3 3 7-7', 14) : null)) : item.label,
      item.label, () => { close(true); item.run() }, {
        key: item.key, role: item.checked === undefined ? 'menuitem' : 'menuitemradio', 'aria-checked': item.checked,
        tabIndex: -1, disabled: item.disabled, 'data-choice-divider': choice && item.divider || undefined,
      })))
  }
}
