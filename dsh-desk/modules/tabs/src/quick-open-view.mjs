/** Pure keyboard policy shared by the real dialog and its source tests. */
export function quickOpenKey(event, composing = false) {
  if (composing || event.isComposing || event.nativeEvent?.isComposing
    || event.keyCode === 229 || event.nativeEvent?.keyCode === 229
    || event.ctrlKey || event.altKey || event.metaKey || event.defaultPrevented) return null
  if (event.key === 'ArrowUp') return { type: 'move', direction: -1 }
  if (event.key === 'ArrowDown') return { type: 'move', direction: 1 }
  if (event.key === 'Enter') return { type: 'pick' }
  if (event.key === 'Escape') return { type: 'close' }
  return null
}

/** All coordinates are local to the list's scroll content, never the document. */
export function quickOpenScrollTop(scrollTop, height, rowTop, rowHeight, scrollHeight) {
  let next = scrollTop
  if (rowTop < scrollTop || rowHeight > height) next = rowTop
  else if (rowTop + rowHeight > scrollTop + height) next = rowTop + rowHeight - height
  return Math.max(0, Math.min(next, Math.max(0, scrollHeight - height)))
}

export function quickOpenOutside(x, y, rect) {
  return x < rect.left || x > rect.right || y < rect.top || y > rect.bottom
}

// Limit mounted rows, not which matching rows can be selected.
const QUICK_RESULT_PAGE_SIZE = 80
export function quickResultPage(count, page = 0) {
  const pages = Math.max(1, Math.ceil(count / QUICK_RESULT_PAGE_SIZE))
  const index = Math.min(pages - 1, Math.max(0, page))
  const first = index * QUICK_RESULT_PAGE_SIZE
  return { index, pages, first, end: Math.min(first + QUICK_RESULT_PAGE_SIZE, count) }
}

export function quickResultPageForItem(count, itemIndex) {
  return quickResultPage(count, Math.floor(itemIndex / QUICK_RESULT_PAGE_SIZE))
}

export function quickResultPager(h, t, { index, pages }, onPage, { listId, className, buttonClass, disabled = false }) {
  if (pages <= 1) return null
  const go = (label, arrow, next) => h('button', { type: 'button', className: buttonClass,
    'aria-label': t(label), title: t(label), 'aria-controls': listId,
    disabled: disabled || next < 0 || next >= pages, onClick: () => onPage(next) }, arrow)
  return h('div', { className }, go('resultPreviousPage', '‹', index - 1),
    h('span', { 'aria-live': 'polite' }, `${index + 1} / ${pages}`), go('resultNextPage', '›', index + 1))
}

/** The host supplies React; the controller owns filtering and navigation. */
export function createQuickOpenView({ quickOpen, React }) {
  const { createElement: h, Fragment, useId, useRef, useLayoutEffect, useSyncExternalStore } = React
  const css = `
.dsh-tab-quick { box-sizing: border-box; position: fixed; pointer-events: auto; inset: 15vh 0 auto; margin: 0 auto;
  width: min(640px, calc(100vw - 32px)); max-width: none; max-height: min(64vh, 560px);
  padding: 0; overflow: hidden; border: 1px solid var(--dsw-alias-border-l1); border-radius: 16px;
  background: var(--dsw-alias-bg-overlay); color: var(--dsw-alias-label-primary); font: inherit;
  box-shadow: 0 18px 56px -28px var(--dsw-static-neutral-850), 0 4px 18px -12px var(--dsw-static-neutral-850); }
.dsh-tab-quick[open] { display: flex; flex-direction: column; }
.dsh-tab-quick::backdrop { background: var(--dsw-alias-bg-base); opacity: .24; }
.dsh-tab-quick *, .dsh-tab-quick *::before, .dsh-tab-quick *::after { box-sizing: border-box; }
.dsh-tab-quick__search { display: flex; align-items: center; gap: 12px; min-height: 56px;
  padding: 10px 14px 10px 18px; border-bottom: 1px solid var(--dsw-alias-border-l2); }
.dsh-tab-quick__search-icon { display: flex; flex: none; color: var(--dsw-alias-label-tertiary); }
.dsh-tab-quick__input { flex: 1; min-width: 0; width: 100%; padding: 6px 0; border: 0; outline: none;
  background: none; color: var(--dsw-alias-label-primary); font: inherit; font-size: 15px; line-height: 24px;
  caret-color: var(--dsw-alias-brand-primary); }
.dsh-tab-quick__close { display: grid; place-items: center; flex: none; width: 28px; height: 28px;
  padding: 0; border: 0; border-radius: 7px; background: none; color: var(--dsw-alias-label-tertiary);
  font: inherit; cursor: pointer; }
.dsh-tab-quick__close:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.dsh-tab-quick__close:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.dsh-tab-quick__list { max-height: min(calc(64vh - 58px), 502px); min-height: 0; padding: 6px;
  overflow-y: auto; overscroll-behavior: contain; scroll-behavior: auto; scrollbar-width: thin; }
.dsh-tab-quick__option { display: flex; align-items: center; gap: 12px; min-height: 58px;
  padding: 9px 12px; border-radius: 9px; cursor: pointer; }
.dsh-tab-quick__option:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dsh-tab-quick__option[aria-selected="true"] { background: var(--dsw-alias-bg-layer-2); }
.dsh-tab-quick__icon { display: flex; flex: none; color: var(--dsw-alias-label-tertiary); }
.dsh-tab-quick__option[aria-selected="true"] .dsh-tab-quick__icon { color: var(--dsw-alias-brand-primary); }
.dsh-tab-quick__text { display: flex; flex: 1; flex-direction: column; gap: 2px; min-width: 0; }
.dsh-tab-quick__title, .dsh-tab-quick__workspace { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsh-tab-quick__title { color: var(--dsw-alias-label-primary); font-size: 13px; font-weight: 500; line-height: 19px; }
.dsh-tab-quick__workspace { color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 16px; }
.dsh-tab-quick__current { display: flex; flex: none; color: var(--dsw-alias-label-tertiary); }
.dsh-tab-quick__status { margin: 0; padding: 22px 16px; color: var(--dsw-alias-label-secondary);
  font-size: 12px; line-height: 20px; text-align: center; }
.dsh-tab-quick__status--error { color: var(--dsw-alias-state-error-primary); }
.dsh-tab-quick__pages { display: flex; flex: none; align-items: center; justify-content: flex-end; gap: 6px;
  padding: 4px 8px; border-top: 1px solid var(--dsw-alias-border-l2);
  color: var(--dsw-alias-label-secondary); font-size: 12px; font-variant-numeric: tabular-nums; }
.dsh-tab-quick__pages button:disabled { opacity: .48; cursor: default; background: none; }
@media (max-height: 500px) { .dsh-tab-quick { top: 8vh; max-height: 84vh; }
  .dsh-tab-quick__list { max-height: calc(84vh - 58px); } }
`
  const icon = (path, size = 16) => h('svg', { width: size, height: size, viewBox: '0 0 20 20',
    fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round',
    'aria-hidden': true, focusable: false }, h('path', { d: path }))

  return function QuickOpenView({ useSessions, useWorkspaces, t }) {
    const catalog = useSessions((state) => state)
    const workspaces = useWorkspaces((state) => state)
    const snapshot = useSyncExternalStore(quickOpen.subscribe, quickOpen.getSnapshot)
    const { open, query, items, selectedId, loading, error } = snapshot
    const dialogRef = useRef(null)
    const inputRef = useRef(null)
    const listRef = useRef(null)
    const rowsRef = useRef(new Map())
    const composing = useRef(false)
    const backdropDown = useRef(false)
    const listId = 'dsh-tab-quick-' + useId()
    const selectedIndex = items.findIndex((item) => item.id === selectedId)
    const page = quickResultPageForItem(items.length, selectedIndex)
    const goToPage = next => {
      if (next < 0 || next >= page.pages) return
      quickOpen.select(items[quickResultPage(items.length, next).first].id)
      inputRef.current?.focus({ preventScroll: true })
    }

    // Native modal ownership provides top-layer placement, focus trapping and restoration.
    useLayoutEffect(() => {
      const dialog = dialogRef.current
      composing.current = false
      backdropDown.current = false
      if (open) {
        if (!dialog.open) dialog.showModal()
        inputRef.current?.focus({ preventScroll: true })
        inputRef.current?.select()
      } else if (dialog.open) dialog.close()
    }, [open])
    useLayoutEffect(() => () => {
      if (dialogRef.current?.open) dialogRef.current.close()
    }, [])
    useLayoutEffect(() => {
      if (open) quickOpen.refresh()
    }, [open, catalog, workspaces])
    useLayoutEffect(() => {
      const list = listRef.current
      const row = rowsRef.current.get(selectedId)
      if (!open || !list || !row) return
      const rowTop = row.getBoundingClientRect().top - list.getBoundingClientRect().top
        + list.scrollTop - list.clientTop
      const next = quickOpenScrollTop(list.scrollTop, list.clientHeight, rowTop,
        row.getBoundingClientRect().height, list.scrollHeight)
      if (next !== list.scrollTop) list.scrollTop = next
    }, [open, selectedId, items])

    const keyDown = (event) => {
      const policy = quickOpenKey(event, composing.current)
      // Do not let a composing Escape invoke the browser's native dialog cancellation.
      if (event.key === 'Escape' && !policy && (composing.current || event.isComposing
        || event.nativeEvent?.isComposing || event.keyCode === 229 || event.nativeEvent?.keyCode === 229)) event.preventDefault()
      if (!policy || (event.target !== inputRef.current && policy.type !== 'close')) return
      event.preventDefault()
      event.stopPropagation()
      if (policy.type === 'move') quickOpen.move(policy.direction)
      else if (policy.type === 'pick') {
        if (selectedIndex >= 0) quickOpen.pick(selectedId)
      } else quickOpen.close()
    }
    const outside = (event) => event.target === event.currentTarget
      && quickOpenOutside(event.clientX, event.clientY, event.currentTarget.getBoundingClientRect())
    const status = error ? 'quick.failed' : loading ? 'quick.loading'
      : items.length === 0 ? (query.trim() ? 'quick.noMatch' : 'quick.empty') : null

    return h(Fragment, null,
      h('style', null, css),
      h('dialog', { ref: dialogRef, className: 'dsh-tab-quick', 'aria-label': t('quick.title'),
        onKeyDown: keyDown,
        onCancel: (event) => { event.preventDefault(); if (!composing.current) quickOpen.close() },
        onClose: (event) => {
          // A queued close event from a previous opening must not dismiss a new one.
          if (!event.currentTarget.open && quickOpen.getSnapshot().open) quickOpen.close()
        },
        onPointerDown: (event) => { backdropDown.current = event.button === 0 && outside(event) },
        onPointerCancel: () => { backdropDown.current = false },
        onClick: (event) => {
          const dismiss = backdropDown.current && outside(event)
          backdropDown.current = false
          if (dismiss) quickOpen.close()
        },
      },
        h('div', { className: 'dsh-tab-quick__search' },
          h('span', { className: 'dsh-tab-quick__search-icon', 'aria-hidden': true },
            icon('M8.5 14a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11Zm4-1.5L17 17', 18)),
          h('input', { ref: inputRef, className: 'dsh-tab-quick__input', type: 'text', role: 'combobox',
            'aria-label': t('quick.search'), 'aria-expanded': open, 'aria-controls': listId,
            'aria-autocomplete': 'list', 'aria-activedescendant': selectedIndex < 0 ? undefined : listId + '-' + selectedIndex,
            value: query, autoComplete: 'off', autoCapitalize: 'off', autoCorrect: 'off', spellCheck: false,
            onCompositionStart: () => { composing.current = true },
            onCompositionEnd: () => { composing.current = false },
            onChange: (event) => quickOpen.setQuery(event.target.value) }),
          h('button', { className: 'dsh-tab-quick__close', type: 'button', 'aria-label': t('quick.close'),
            onClick: () => quickOpen.close() }, icon('m6 6 8 8M14 6l-8 8', 14))),
        h('div', { ref: listRef, id: listId, className: 'dsh-tab-quick__list', role: 'listbox',
          'aria-label': t('quick.title'), 'aria-busy': loading },
          items.slice(page.first, page.end).map((item, index) => h('div', {
            key: item.id, id: listId + '-' + (page.first + index), className: 'dsh-tab-quick__option', role: 'option',
            'aria-selected': item.id === selectedId, 'aria-posinset': page.first + index + 1, 'aria-setsize': items.length,
            ref: (row) => { if (row) rowsRef.current.set(item.id, row); else rowsRef.current.delete(item.id) },
            onPointerDown: (event) => {
              if (event.button !== 0) return
              event.preventDefault() // Keep the combobox as the active keyboard/focus owner.
              quickOpen.select(item.id)
            },
            onClick: () => quickOpen.pick(item.id),
          },
            h('span', { className: 'dsh-tab-quick__icon', 'aria-hidden': true },
              icon('M5 3.5h10A1.5 1.5 0 0 1 16.5 5v7a1.5 1.5 0 0 1-1.5 1.5H9L5 17v-3.5A1.5 1.5 0 0 1 3.5 12V5A1.5 1.5 0 0 1 5 3.5ZM7 7h6M7 10h4')),
            h('span', { className: 'dsh-tab-quick__text' },
              h('span', { className: 'dsh-tab-quick__title', title: item.title }, item.title),
              h('span', { className: 'dsh-tab-quick__workspace', title: item.workspace }, item.workspace)),
            item.current ? h('span', { className: 'dsh-tab-quick__current', role: 'img', 'aria-label': t('quick.current') },
              icon('m5.5 10 3 3 6-6', 14)) : null))),
        quickResultPager(h, t, page, goToPage, { listId, className: 'dsh-tab-quick__pages', buttonClass: 'dsh-tab-quick__close' }),
        status ? h('p', { className: 'dsh-tab-quick__status' + (error ? ' dsh-tab-quick__status--error' : ''),
          role: error ? 'alert' : 'status', 'aria-live': error ? 'assertive' : 'polite' }, t(status)) : null))
  }
}
