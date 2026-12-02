const DEN_FILE_DRAG = 'application/x-dsh-file'
const DEN_COMPOSER_CARD = '[data-composer-card]'
const DEN_DESK_SURFACE = '.kden'
const DEN_DROP_PANE = '[data-den-drop-session]'
const DEN_DROP_HIDDEN = '[hidden], [inert], [aria-hidden="true"]'
const DEN_MODAL = 'dialog:modal, [role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"]'
const DEN_DROP_EVENTS = ['dragenter', 'dragover', 'dragleave', 'drop']

function denTransferFiles(transfer) {
  const files = Array.from(transfer.files ?? [])
  const directories = new Set()
  let index = 0
  for (const item of Array.from(transfer.items ?? [])) {
    if (item.kind !== 'file') continue
    const file = files[index++]
    if (file && item.webkitGetAsEntry?.()?.isDirectory === true) directories.add(file)
  }
  return { files, directories: directories.size ? directories : undefined }
}

/** Route a real drop only to the native intake registered in its pointed-at pane.
 * No remembered focus, inferred Session id, raw upload, or synthetic event. */
export function createDenDropRouter({ readFileDrag } = {}) {
  const cards = new WeakMap(), panes = new WeakMap(), resetListeners = new Set()
  function onNativeDragReset(listener) { resetListeners.add(listener); return () => resetListeners.delete(listener) }
  function register(card, target) {
    if (!card?.matches?.(DEN_COMPOSER_CARD) || typeof target?.accepts !== 'function' || typeof target?.add !== 'function') return () => {}
    const registrations = cards.get(card) ?? new Set()
    const pane = card.closest(DEN_DROP_PANE)
    const members = pane && (panes.get(pane) ?? new Set())
    if (pane) { members.add(card); panes.set(pane, members) }
    const lease = { target, pane, session: pane?.getAttribute('data-den-drop-session') }
    registrations.add(lease)
    cards.set(card, registrations)
    return () => {
      if (!registrations.delete(lease)) return
      if (![...registrations].some(other => other.pane === pane)) members?.delete(card)
      if (registrations.size === 0 && cards.get(card) === registrations) cards.delete(card)
    }
  }

  function lookup(root, event, origin, card) {
    if (event.isTrusted !== true || !origin.isConnected || !card?.isConnected || card.ownerDocument !== root.document || origin.closest(DEN_DROP_HIDDEN) || card.closest(DEN_DROP_HIDDEN)) return
    if (card.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) === false) return
    // A non-modal ARIA declaration that is currently hidden must not turn off
    // drag-and-drop. Any *visible* foreign modal blocks the underlying card.
    for (const modal of root.document.querySelectorAll(DEN_MODAL)) {
      if (modal.closest(DEN_DROP_HIDDEN) || modal.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) === false) continue
      if (!modal.contains(card) || !modal.contains(origin)) return
    }
    const registrations = cards.get(card)
    if (registrations?.size !== 1) return
    const { target, pane, session } = registrations.values().next().value
    if (card.closest(DEN_DROP_PANE) !== pane || (pane && (!session || pane.getAttribute('data-den-drop-session') !== session ||
        card.closest('[data-conversation-session]')?.getAttribute('data-conversation-session') !== session || pane.hasAttribute?.('data-den-drop-paused')))) return
    return target.accepts() === true ? target : undefined
  }

  function install(root, onBlocked = () => {}) {
    let foreignDepth = 0, hover = null
    const highlight = pane => {
      if (hover === pane) return
      hover?.removeAttribute?.('data-den-file-hover'); hover = pane
      hover?.setAttribute?.('data-den-file-hover', '')
    }
    const end = () => { foreignDepth = 0; highlight(null) }
    function cardAt(origin, pane, internal) {
      const direct = origin?.closest(DEN_COMPOSER_CARD)
      if (direct || internal || !pane) return direct
      const members = panes.get(pane)
      return members?.size === 1 ? members.values().next().value : null
    }
    const handle = event => {
      const transfer = event.dataTransfer
      if (!transfer) return
      const types = Array.from(transfer.types ?? [])
      const internal = types.includes(DEN_FILE_DRAG)
      if (!internal && !types.includes('Files') && !transfer.files?.length) return
      const origin = event.composedPath?.().find(node => root.Element && node instanceof root.Element)
      const pane = origin?.closest(DEN_DROP_PANE)
      const card = cardAt(origin, pane, internal)
      const ownsPane = pane && !internal && !pane.hasAttribute?.('data-den-drop-paused')
      const ownsCard = card && (cards.has(card) || card.closest(DEN_DESK_SURFACE))
      if (!ownsPane && !(ownsCard && origin?.closest(DEN_COMPOSER_CARD))) {
        // Never take an unrelated control's event. The embedded native rails can
        // nevertheless observe these drags on document and display a global mask.
        if (!internal && event.isTrusted) {
          if (event.type === 'dragenter') ++foreignDepth
          if (event.type === 'dragleave') foreignDepth = Math.max(0, foreignDepth - 1)
          if (event.type === 'drop') foreignDepth = 0
        }
        highlight(null); return
      }
      const alreadyHandled = event.defaultPrevented
      event.preventDefault()
      event.stopImmediatePropagation()
      let target
      try {
        if (!alreadyHandled && (event.type === 'dragover' || event.type === 'drop') && (!internal || typeof readFileDrag === 'function')) target = lookup(root, event, origin, card)
      } catch {} // Unsupported browser surface or stale authorization: fail closed.
      if (!internal && event.isTrusted && foreignDepth && event.type !== 'dragleave' && !origin.closest(DEN_DROP_HIDDEN)) {
        // An OS drag can cross directly from the shell. Retire only the embedded
        // rails' transient drag UI. Never replay a global drop or clear a draft.
        foreignDepth = 0
        for (const reset of resetListeners) reset()
      }
      if (event.type === 'dragover') {
        highlight(target && !internal ? pane : null)
        transfer.dropEffect = target ? 'copy' : 'none'
      } else if (event.type === 'dragleave') {
        if (!pane?.contains(event.relatedTarget ?? null)) highlight(null)
      } else if (event.type === 'drop') {
        end()
        if (target) {
          try {
            // A failed application token never falls back to another payload.
            const batch = internal ? { files: [readFileDrag(transfer)].filter(Boolean) } : denTransferFiles(transfer)
            if (batch.files.length && origin.closest(DEN_DROP_PANE) === pane && cardAt(origin, pane, internal) === card && lookup(root, event, origin, card) === target) {
              target.add(batch.files, batch.directories)
              return
            }
          } catch {} // Never retry against a sibling composer or synthetic path.
        }
        onBlocked()
      }
    }
    for (const name of DEN_DROP_EVENTS) root.addEventListener(name, handle, { capture: true, passive: false })
    root.addEventListener('dragend', end, { capture: true, passive: false })
    return () => { end(); root.removeEventListener('dragend', end, true); for (const name of DEN_DROP_EVENTS) root.removeEventListener(name, handle, true) }
  }
  return { register, install, onNativeDragReset }
}

const DEN_ATTACHMENTS_SLOT = 'conversation.input.attachments'
const denIgnoreNativeDrop = () => {}

/** A single slot has no render-next. Delegate its current top contribution
 * with the same locale and injection. Contributions with their own Slot
 * children or store are not transparently wrappable. Neither the owner's
 * identity nor the Desktop release determines drop eligibility. */
export function installDenNativeDropSlot(React, slots, { router, scope } = {}) {
  if (!router || !scope || typeof slots?.entries !== 'function'
    || typeof slots?.entriesOfSlot !== 'function' || typeof slots?.subscribe !== 'function') return () => {}
  const { createElement: h, Fragment, useContext, useLayoutEffect, useRef } = React
  return slots.inject(DEN_ATTACHMENTS_SLOT, () => {
    let active
    let unsubscribe
    let disposed = false
    let syncing = false
    function sync() {
      if (disposed || syncing) return
      syncing = true
      try {
        const entries = slots.entries(DEN_ATTACHMENTS_SLOT)
        const top = entries.find(entry => entry.component !== active?.wrapped)
        const winner = slots.entriesOfSlot(DEN_ATTACHMENTS_SLOT)[0]
        if (active && active.original === top && winner?.component === active.wrapped) return
        if (active) { const current = active; active = undefined; current.dispose() }
        const original = slots.entriesOfSlot(DEN_ATTACHMENTS_SLOT)[0]
        if (typeof original?.component !== 'function' || original.store != null || original.children != null
          || (original.inject !== undefined && typeof original.inject !== 'function')) return
        const currentPriority = original.options?.priority ?? 0
        const priority = Math.floor(currentPriority) - 1
        if (!Number.isSafeInteger(priority) || priority >= currentPriority) return
        mount(original, priority)
      } finally { syncing = false }
    }
    function mount(original, priority) {
      const Native = original.component
      function DenNativeAttachments(props) {
        const sessionId = useContext(scope)
        const marker = useRef(null)
        const [railKey, resetRail] = React.useState(0)
        useLayoutEffect(() => sessionId ? router.onNativeDragReset(() => resetRail(key => key + 1)) : undefined, [sessionId])
        useLayoutEffect(() => {
          // Both ownership checks are occurrence-local. Never route by a
          // document query, remembered focus, or the currently selected desk.
          const card = marker.current?.closest(DEN_COMPOSER_CARD)
          if (!card || typeof sessionId !== 'string' || !sessionId || typeof props.onAddFiles !== 'function' ||
              card.closest('[data-conversation-session]')?.getAttribute('data-conversation-session') !== sessionId) return
          return router.register(card, {
            accepts: () => active?.wrapped === DenNativeAttachments && props.canAcceptDrop === true
              && card.closest('[data-conversation-session]')?.getAttribute('data-conversation-session') === sessionId,
            add: (files, directories) => { props.onAddFiles(files, directories) },
          })
        }, [sessionId, props.canAcceptDrop, props.onAddFiles])
        if (!sessionId) return h(Native, props)
        // The stock attachment view uses document-wide drop listeners and
        // offers no scope option. Neutralize only our embedded instances;
        // preserve native UI, uploads/removal/retry, and non-Desk instances.
        const native = h(Native, { ...props, key: railKey, canAcceptDrop: false, onAddFiles: denIgnoreNativeDrop })
        return h(Fragment, null, h('span', { ref: marker, hidden: true, 'aria-hidden': true }), native)
      }
      const dispose = slots.register({ name: DEN_ATTACHMENTS_SLOT, locale: original.locale, priority, inject: original.inject }, DenNativeAttachments)
      active = { original, wrapped: DenNativeAttachments, dispose }
    }
    try {
      unsubscribe = slots.subscribe(DEN_ATTACHMENTS_SLOT, sync)
      sync()
    } catch {
      unsubscribe?.()
      return () => {}
    }
    return () => { disposed = true; unsubscribe?.(); active?.dispose(); active = undefined }
  })
}
