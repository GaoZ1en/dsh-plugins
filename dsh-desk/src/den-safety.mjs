const DEN_FILE_DRAG = 'application/x-dsh-file'
const DEN_COMPOSER_CARD = '[data-composer-card]'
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

  function lookup(root, event) {
    if (event.isTrusted !== true || !root.Element || !root.document) return
    const origin = event.composedPath?.().find(node => node instanceof root.Element)
    const card = origin?.closest(DEN_COMPOSER_CARD)
    if (!card?.isConnected || card.ownerDocument !== root.document || origin.closest(DEN_DROP_HIDDEN)) return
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
      // ComposerAttachments installs one document listener per occurrence.
      // Isolate file drags *before* doing any routing, even if intake fails.
      const alreadyHandled = event.defaultPrevented
      event.preventDefault()
      event.stopImmediatePropagation()
      let target
      try {
        if (!alreadyHandled && (event.type === 'dragover' || event.type === 'drop') && (!internal || typeof readFileDrag === 'function')) target = lookup(root, event)
      } catch {} // Unsupported browser surface or stale authorization: fail closed.
      if (event.type === 'dragover') {
        transfer.dropEffect = target ? 'copy' : 'none'
      } else if (event.type === 'drop') {
        if (target) {
          try {
            // A failed application token never falls back to another payload.
            const batch = internal ? { files: [readFileDrag(transfer)].filter(Boolean) } : denTransferFiles(transfer)
            if (batch.files.length && lookup(root, event) === target) {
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
// Both shipped Desktop builds use the same attachment, conversation and file-drag Client code.
const DEN_ATTACHMENTS_COMPAT_VERSIONS = new Set(['0.2.2-rc.3', '0.2.2-rc.5'])

function denRenderMatches(entry, name, signature) {
  const component = entry?.component
  return typeof component === 'function' && component.name === name && entry.children === undefined
    && entry.store === undefined && typeof entry.inject === 'function'
    && Function.prototype.toString.call(component).replace(/\s+/g, '').includes(signature)
}

/** The installed single Slot has no render-next. Delegate the recognized
 * shipped renderer with its untouched injection and locale. The installed
 * Codex image enhancer (-10) looks below its own entry for the first native
 * conversation-locale renderer; -5 lets it compose Den without losing its UI.
 * Any other composition is left unmodified and Den drops stay blocked. */
export function installDenNativeDropSlot(React, slots, { router, scope, version } = {}) {
  if (!DEN_ATTACHMENTS_COMPAT_VERSIONS.has(version) || !router || !scope
    || typeof slots?.entries !== 'function' || typeof slots?.entriesOfSlot !== 'function' || typeof slots?.subscribe !== 'function') return () => {}
  const { createElement: h, Fragment, useContext, useLayoutEffect, useRef } = React
  return slots.inject(DEN_ATTACHMENTS_SLOT, () => {
    let active
    let unsubscribe
    let disposed = false
    const nativeEntry = entry => entry?.locale === 'conversation' && (entry.options?.priority ?? 0) === 0
      && denRenderMatches(entry, 'ComposerAttachments', 'installDocumentDropEvents(canAcceptDrop,onAddFiles,dragDepth,setDragActive,readFileDrag)')
    const codexEntry = entry => entry?.locale === undefined && entry?.options?.priority === -10
      && denRenderMatches(entry, 'ComposerImagePreviews', 'nativeComposerProps(entry,props,nativeTranslate)')
    function sync() {
      if (disposed) return
      const entries = slots.entries(DEN_ATTACHMENTS_SLOT).filter(entry => entry.component !== active?.wrapped)
      const compatible = entries.length === 1 && nativeEntry(entries[0])
        || entries.length === 2 && codexEntry(entries[0]) && nativeEntry(entries[1])
      const original = compatible ? entries.at(-1) : null
      if (active?.original === original) return
      if (active) { const current = active; active = undefined; current.dispose() }
      if (!original || slots.entriesOfSlot(DEN_ATTACHMENTS_SLOT)[0] !== entries[0]) return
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
            accepts: () => active?.wrapped === DenNativeAttachments && props.canAcceptDrop === true,
            add: (files, directories) => { props.onAddFiles(files, directories) },
          })
        }, [sessionId, props.canAcceptDrop, props.onAddFiles])
        const native = h(Native, props)
        return sessionId ? h(Fragment, null, h('span', { ref: marker, hidden: true, 'aria-hidden': true }), native) : native
      }
      const dispose = slots.register({ name: DEN_ATTACHMENTS_SLOT, locale: original.locale, priority: -5, inject: original.inject }, DenNativeAttachments)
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
