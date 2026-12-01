const DEN_FILE_DRAG = 'application/x-dsh-file'
const DEN_COMPOSER_CARD = '[data-composer-card]'
const DEN_DESK_SURFACE = '.kden'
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

/** Route a real drop only to the native intake registered for its exact card.
 * No remembered focus, inferred Session id, raw upload, or synthetic event. */
export function createDenDropRouter({ readFileDrag } = {}) {
  const cards = new WeakMap()
  function register(card, target) {
    if (!card?.matches?.(DEN_COMPOSER_CARD) || typeof target?.accepts !== 'function' || typeof target?.add !== 'function') return () => {}
    const registrations = cards.get(card) ?? new Set()
    const lease = { target }
    registrations.add(lease)
    cards.set(card, registrations)
    return () => {
      registrations.delete(lease)
      if (registrations.size === 0 && cards.get(card) === registrations) cards.delete(card)
    }
  }

  function lookup(root, event, origin, card) {
    if (event.isTrusted !== true || !card.isConnected || card.ownerDocument !== root.document || origin.closest(DEN_DROP_HIDDEN)) return
    if (card.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) === false) return
    // A non-modal ARIA declaration that is currently hidden must not turn off
    // drag-and-drop. Any *visible* foreign modal blocks the underlying card.
    for (const modal of root.document.querySelectorAll(DEN_MODAL)) {
      if (modal.closest(DEN_DROP_HIDDEN) || modal.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) === false) continue
      if (!modal.contains(card)) return
    }
    const registrations = cards.get(card)
    if (registrations?.size !== 1) return
    const { target } = registrations.values().next().value
    return target.accepts() === true ? target : undefined
  }

  function install(root, onBlocked = () => {}) {
    const handle = event => {
      const transfer = event.dataTransfer
      if (!transfer) return
      const types = Array.from(transfer.types ?? [])
      const internal = types.includes(DEN_FILE_DRAG)
      if (!internal && !types.includes('Files') && !transfer.files?.length) return
      // Do not consume drops intended for other controls, panels or guests.
      // Desk's native renderer receives a disabled drop capability separately;
      // a drop outside its card must never be sent to whichever Desk is active.
      const origin = event.composedPath?.().find(node => root.Element && node instanceof root.Element)
      const card = origin?.closest(DEN_COMPOSER_CARD)
      if (!card || (!cards.has(card) && !card.closest(DEN_DESK_SURFACE))) return
      const alreadyHandled = event.defaultPrevented
      event.preventDefault()
      event.stopImmediatePropagation()
      let target
      try {
        if (!alreadyHandled && (event.type === 'dragover' || event.type === 'drop') && (!internal || typeof readFileDrag === 'function')) target = lookup(root, event, origin, card)
      } catch {} // Unsupported browser surface or stale authorization: fail closed.
      if (event.type === 'dragover') {
        transfer.dropEffect = target ? 'copy' : 'none'
      } else if (event.type === 'drop') {
        if (target) {
          try {
            // A failed application token never falls back to another payload.
            const batch = internal ? { files: [readFileDrag(transfer)].filter(Boolean) } : denTransferFiles(transfer)
            if (batch.files.length && origin.closest(DEN_COMPOSER_CARD) === card && lookup(root, event, origin, card) === target) {
              target.add(batch.files, batch.directories)
              return
            }
          } catch {} // Never retry against a sibling composer or synthetic path.
        }
        onBlocked()
      }
    }
    for (const name of DEN_DROP_EVENTS) root.addEventListener(name, handle, { capture: true, passive: false })
    return () => { for (const name of DEN_DROP_EVENTS) root.removeEventListener(name, handle, true) }
  }
  return { register, install }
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
        const native = h(Native, { ...props, canAcceptDrop: false, onAddFiles: denIgnoreNativeDrop })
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

// Backward-compatible fail-closed guard when no native card registered intake.
export function installDenDropGuard(root, onBlocked) {
  return createDenDropRouter().install(root, onBlocked)
}
