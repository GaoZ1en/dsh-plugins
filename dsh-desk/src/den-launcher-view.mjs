import { quickResultPage, quickResultPageForItem, quickResultPager } from '../modules/tabs/src/quick-open-view.mjs'
import { denActive } from './den-controller.mjs'
import { denLauncherRows } from './den-launcher-model.mjs'
import { createDenSignalHook } from './ui/signal.mjs'

export const DEN_LAUNCHER_TEXT = {
  zh: {
    resultPreviousPage: '上一页', resultNextPage: '下一页',
    launcherFind: '搜索会话', launcherNew: '新建栏', launcherRecent: '最近会话', launcherMatches: '会话',
    launcherOpenWeb: '打开网页', launcherOpenWebHere: '在此栏打开网页', launcherOpenWebNewBoard: '在新栏打开网页', launcherOpenAddress: '打开此网址', launcherSearchWeb: '搜索网页', launcherOpenFile: '打开文件', launcherOpenFileHere: '在此栏打开文件', launcherOpenFileNewBoard: '在新栏打开文件',
    launcherTerminal: '启动终端', launcherTerminalTarget: '终端所在会话', launcherBack: '返回', launcherEmpty: '没有匹配的项目',
    launcherNoWorkspace: '没有可用工作区', launcherNoTerminal: '没有可用会话', launcherInvalidAddress: '该网址不可用',
  },
  en: {
    resultPreviousPage: 'Previous page', resultNextPage: 'Next page',
    launcherFind: 'Find sessions', launcherNew: 'New board', launcherRecent: 'Recent sessions', launcherMatches: 'Sessions',
    launcherOpenWeb: 'Open a web page', launcherOpenWebHere: 'Open web page in this board', launcherOpenWebNewBoard: 'Open web page in a new board', launcherOpenAddress: 'Open this address', launcherSearchWeb: 'Search the web', launcherOpenFile: 'Open a file', launcherOpenFileHere: 'Open file in this board', launcherOpenFileNewBoard: 'Open file in a new board',
    launcherTerminal: 'Start terminal', launcherTerminalTarget: 'Terminal session', launcherBack: 'Back', launcherEmpty: 'No matches',
    launcherNoWorkspace: 'No workspaces available', launcherNoTerminal: 'No sessions available', launcherInvalidAddress: 'Address unavailable',
  },
}

const DEN_LAUNCHER_STYLE = `
.kden-launcher{box-sizing:border-box;width:min(540px,calc(100vw - 36px));max-width:100%;max-height:min(66dvh,510px);padding:0;border:1px solid var(--dsw-alias-border-l2);border-radius:13px;margin:clamp(38px,16dvh,140px) auto auto;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-overlay);box-shadow:0 24px 66px -24px rgb(0 0 0/.66);font:inherit;overflow:hidden}
.kden-launcher[open]{display:flex;flex-direction:column;animation:kden-launcher-in .13s ease-out}
.kden-launcher::backdrop{background:color-mix(in srgb,var(--dsw-alias-bg-base) 27%,transparent)}
@keyframes kden-launcher-in{from{opacity:0;transform:translateY(-5px) scale(.985)}to{opacity:1;transform:none}}
@media(prefers-reduced-motion:reduce){.kden-launcher[open]{animation:none}}
.kden-launcher-head{flex:none;display:flex;align-items:center;min-height:53px;padding:0 12px;gap:9px;border-bottom:1px solid var(--dsw-alias-border-l1)}
.kden-launcher-head svg{flex:none;color:var(--dsw-alias-label-secondary)}
.kden-launcher-head input{flex:1;min-width:0;min-height:35px;border:none;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:14px;padding-inline:0}
.kden-launcher-head input:focus{outline:none}
.kden-launcher-head label{flex:none;font-size:13px;color:var(--dsw-alias-label-secondary)}
.kden-launcher-head .kden-btn{flex:none}
.kden-launcher-results{overflow:auto;overscroll-behavior:contain;min-height:0;padding:6px;scrollbar-width:thin}
.kden-launcher-group{padding:8px 9px 4px;color:var(--dsw-alias-label-secondary);font-size:11px}
.kden-launcher-option{box-sizing:border-box;width:100%;min-height:37px;margin:1px 0;display:flex;align-items:center;text-align:left;gap:9px;padding:3px 9px;border:0;border-radius:7px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;cursor:pointer}
.kden-launcher-option[aria-selected=true]{background:var(--dsw-alias-interactive-bg-hover-solid,var(--dsw-alias-bg-layer-2))}
.kden-launcher-option:disabled{opacity:.48;cursor:default}
.kden-launcher-option svg{flex:none;color:var(--dsw-alias-label-secondary)}
.kden-launcher-name,.kden-launcher-detail{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.kden-launcher-name{flex:1}
.kden-launcher-detail{max-width:45%;font-size:11px;color:var(--dsw-alias-label-secondary)}
.kden-launcher-option kbd{flex:none;width:13px;margin-inline-start:2px;background:none;color:var(--dsw-alias-label-secondary);font:inherit}
.kden-launcher-status{padding:12px 15px;color:var(--dsw-alias-label-secondary);font-size:12px}
.kden-launcher-status[role=alert]{color:var(--dsw-alias-state-error-primary)}
.kden-launcher-pages{display:flex;flex:none;align-items:center;justify-content:flex-end;gap:6px;padding:4px 8px;border-top:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary);font-size:12px;font-variant-numeric:tabular-nums}
`

export function denLauncherKey(event) {
  if (event.defaultPrevented || event.isComposing || event.nativeEvent?.isComposing || event.keyCode === 229
      || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return null
  if (event.key === 'ArrowDown') return 1
  if (event.key === 'ArrowUp') return -1
  if (event.key === 'Enter' && !event.repeat) return 'pick'
  return null
}

export function denLauncherStep(ids, active, direction) {
  if (!ids.length) return null
  const at = ids.indexOf(active)
  return ids[at < 0 ? (direction > 0 ? 0 : ids.length - 1) : (at + direction + ids.length) % ids.length]
}

export function createDenLauncherView(React, { actions, sessionList, workspaceList, workspaceOrder, terminalAvailable, resolveWeb, focusFence, openFilePicker, openSnippetSettings }) {
  const { createElement: h, useCallback, useId, useLayoutEffect, useMemo, useRef, useState } = React
  const useSignal = createDenSignalHook(React)
  const neverAllow = () => false
  const paths = {
    session: 'M3 3.5h10v7H7l-3 2v-2H3z', workspace: 'M2 5h4l1 1h7v6H2z', terminal: 'M2.5 3.5h11v9h-11zM5 6l2 2-2 2m3 0h3',
    web: 'M2.5 4h11v8h-11zm0 2.5h11', search: 'M10.5 6.5a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm-1 3 4 4',
    file: 'M4 2.5h5l3 3v8H4zM9 2.5v3h3M6 9h4m-4 2h4',
    snippets: 'M12 3.5H4l5 4.5-5 4.5h8', back: 'M10 3 5 8l5 5', close: 'm4 4 8 8m0-8-8 8',
  }
  const icon = (kind, size = 15) => h('svg', { width: size, height: size, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.4,
    strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }, h('path', { d: paths[kind] ?? paths.search }))

  function TerminalOption({ useAccess, reportAccess, visible, ...props }) {
    // Keep a keyed live access check for each candidate, whether or not its
    // option is on the current page. The Host still authorizes terminal/create.
    const id = props.row.value
    const allowed = useAccess(id, 'terminal/create') === true
    useLayoutEffect(() => { reportAccess?.(id, allowed) }, [allowed, id, reportAccess])
    useLayoutEffect(() => () => { reportAccess?.(id, false) }, [id, reportAccess])
    if (!visible) return null
    // If the suggested local target is denied, keep the explicit picker.
    const row = !allowed && props.row.id === 'action:terminal'
      ? { ...props.row, kind: 'action', next: 'terminal', detail: undefined } : props.row
    return h(Option, { ...props, row, allowed: allowed || Boolean(row.next) })
  }

  function Option({ row, selected, busy, domId, element, pick, select, position, setSize, allowed = true }) {
    const disabled = Boolean(row.disabled || !allowed)
    const kind = row.kind === 'action' ? row.next : row.kind
    return h('button', { ref: element, id: domId, type: 'button', role: 'option', className: 'kden-launcher-option', tabIndex: -1,
      disabled: disabled || busy, 'aria-selected': selected && !disabled, 'aria-posinset': position, 'aria-setsize': setSize, 'data-row-id': row.id,
      onMouseDown: event => event.preventDefault(), onPointerEnter: () => { if (!disabled && !busy) select(row.id) },
      onClick: () => { if (!disabled && !busy) void pick(row) },
    }, icon(kind), h('span', { className: 'kden-launcher-name', title: row.title }, row.title),
    row.detail ? h('span', { className: 'kden-launcher-detail', title: row.detail }, row.detail) : null,
    h('kbd', { 'aria-hidden': true }, selected && !disabled ? (row.next ? '›' : '↵') : '\u00a0'))
  }

  return function DenLauncher({ detail, state, t, useSessionAccess }) {
    const catalog = useSignal(sessionList)
    const workspaces = useSignal(workspaceList)
    const order = useSignal(workspaceOrder)
    const { desk } = denActive(state)
    const baseMode = detail.mode === 'web' || detail.mode === 'file' ? detail.mode : 'home'
    const [mode, setMode] = useState(baseMode)
    const [query, setQuery] = useState('')
    const [pageIndex, setPageIndex] = useState(0)
    const [highlight, setHighlight] = useState(null)
    const [terminalAccess, setTerminalAccess] = useState(() => new Set())
    const reportAccess = useCallback((id, allowed) => setTerminalAccess(previous => {
      if (previous.has(id) === allowed) return previous
      const next = new Set(previous)
      if (allowed) next.add(id); else next.delete(id)
      return next
    }), [])
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState(false)
    const busyRef = useRef(false)
    const chooser = useRef(null), fileInput = useRef(null)
    const indexes = useMemo(() => new Map(), [])
    const nodes = useRef(new Map())
    const dialog = useRef(null)
    const input = useRef(null)
    const list = useRef(null)
    const labelId = useId(), listId = useId()
    const candidates = useMemo(() => denLauncherRows({ desk, catalog, workspaces, workspaceOrder: order.ids, query, mode, t, indexes, fileBoardId: detail.fileBoardId, webBoardId: detail.webBoardId,
      resolveWeb, terminalAvailable: terminalAvailable && typeof useSessionAccess === 'function', fileAvailable: typeof openFilePicker === 'function', snippetsAvailable: typeof openSnippetSettings === 'function' }),
    [desk, catalog, workspaces, order, query, mode, t, useSessionAccess, detail.fileBoardId, detail.webBoardId])
    const matches = mode === 'terminal' ? candidates.filter(row => terminalAccess.has(row.value)) : candidates
    const page = quickResultPage(matches.length, pageIndex)
    const rows = matches.slice(page.first, page.end)
    const selectable = row => !row.disabled
    const selected = rows.find(row => row.id === highlight && selectable(row))?.id ?? rows.find(selectable)?.id
    const selectedIndex = rows.findIndex(row => row.id === selected)
    const label = t(mode === 'file' ? 'launcherOpenFile' : mode === 'home' ? 'launcherFind' : mode === 'workspace' ? 'workspace' : mode === 'web' ? 'address' : 'launcherTerminalTarget')
    const select = id => setHighlight(id)
    const resetResults = () => { setPageIndex(0); setHighlight(null); setError(false) }
    const switchMode = next => { setMode(next); setQuery(''); resetResults(); input.current?.focus({ preventScroll: true }) }
    const goToPage = next => {
      if (busyRef.current || actions.modal.getSnapshot() !== detail || next < 0 || next >= page.pages) return
      setPageIndex(next); setHighlight(null); input.current?.focus({ preventScroll: true })
    }
    const dismiss = () => {
      chooser.current?.abort()
      if (actions.modal.getSnapshot() === detail) actions.dismiss()
    }
    const back = () => { if (mode !== baseMode) switchMode(baseMode); else dismiss() }
    useLayoutEffect(() => {
      const node = dialog.current
      try { node.showModal(); input.current?.focus({ preventScroll: true }) } catch { dismiss() }
      return () => {
        chooser.current?.abort(); chooser.current = null
        focusFence.restoring = true
        try { if (node.open) node.close() } finally { focusFence.restoring = false }
      }
    }, [])
    useLayoutEffect(() => {
      if (pageIndex !== page.index) setPageIndex(page.index)
      if (list.current) list.current.scrollTop = 0
    }, [page.index, pageIndex, mode, query])
    useLayoutEffect(() => {
      const box = list.current, option = nodes.current.get(selected)
      if (!box || !option) return
      const parent = box.getBoundingClientRect(), item = option.getBoundingClientRect()
      if (item.top < parent.top) box.scrollTop += item.top - parent.top
      if (item.bottom > parent.bottom) box.scrollTop += item.bottom - parent.bottom
    }, [selected, mode, page.index, query])

    const pick = async row => {
      if (busyRef.current || row.disabled || actions.modal.getSnapshot() !== detail) return
      if (row.next) { switchMode(row.next); return }
      if (row.kind === 'web' && row.value && !resolveWeb(row.value)) { setError(true); return }
      const pending = row.kind === 'file' ? new AbortController() : null
      chooser.current = pending
      busyRef.current = true; setBusy(true); setError(false)
      try {
        const result = row.kind === 'session' ? actions.routeSession(row.value)
          : row.kind === 'workspace' ? await actions.createSession(row.value, detail)
          : row.kind === 'terminal' ? actions.openTerminal(row.value)
          : row.kind === 'web' ? actions.openWeb(row.value, row.webBoardId)
          // Call the picker before yielding the current activation. Opening it
          // in a layout effect would lose the required permission gesture.
          : row.kind === 'file' ? await openFilePicker(fileInput.current, { detail, deskId: desk?.id, fileBoardId: row.fileBoardId, signal: pending.signal })
          : row.kind === 'snippets' ? openSnippetSettings() : null
        if (actions.modal.getSnapshot() !== detail) return
        if (result) dismiss()
        else if (row.kind !== 'file' || result === false) setError(true)
      } catch (error) {
        if (actions.modal.getSnapshot() === detail && (row.kind !== 'file' || error?.name !== 'AbortError')) setError(true)
      }
      finally {
        if (chooser.current === pending) chooser.current = null
        busyRef.current = false
        if (actions.modal.getSnapshot() === detail) setBusy(false)
      }
    }
    const onKeyDown = event => {
      const key = denLauncherKey(event)
      if (!key) return
      event.preventDefault()
      if (busyRef.current) return
      if (key === 'pick') {
        const option = nodes.current.get(selected)
        if (option?.disabled === false) option.click()
        return
      }
      const next = denLauncherStep(matches.filter(selectable).map(row => row.id), selected, key)
      const nextIndex = matches.findIndex(row => row.id === next)
      setPageIndex(quickResultPageForItem(matches.length, nextIndex).index)
      select(next)
    }
    const recents = mode === 'home' && !query.trim()
    const optionProps = (row, index) => ({ row, selected: selected === row.id, busy, domId: listId + '-' + (page.first + index),
      position: page.first + index + 1, setSize: matches.length,
      element: node => { if (node) nodes.current.set(row.id, node); else nodes.current.delete(row.id) },
      pick, select,
    })
    const positions = new Map(rows.map((row, index) => [row.id, index]))
    const options = mode === 'terminal' ? candidates.map(row => {
      const index = positions.get(row.id)
      return h(TerminalOption, { key: row.id, row, useAccess: useSessionAccess ?? neverAllow, reportAccess, visible: index !== undefined,
        ...(index === undefined ? {} : optionProps(row, index)) })
    }) : rows.map((row, index) => h(React.Fragment, { key: row.id },
      recents && row.kind === 'session' && rows[index - 1]?.kind !== 'session' ? h('div', { role: 'presentation', className: 'kden-launcher-group' }, t('launcherRecent')) : null,
      row.kind === 'terminal' ? h(TerminalOption, { ...optionProps(row, index), visible: true, useAccess: useSessionAccess ?? neverAllow })
        : h(Option, optionProps(row, index))))
    const alert = error ? t('failed') : null
    const noRows = rows.length || (mode === 'web' && !query.trim()) ? null : t(catalog.phase !== 'ready' && mode === 'home' ? 'loading'
      : mode === 'workspace' && !query.trim() ? 'launcherNoWorkspace' : mode === 'terminal' && !query.trim() ? 'launcherNoTerminal'
      : mode === 'web' ? 'launcherInvalidAddress' : 'launcherEmpty')
    return h('dialog', { ref: dialog, className: 'kden-launcher', 'aria-label': t(baseMode === 'web' ? 'launcherOpenWeb' : baseMode === 'file' ? 'launcherOpenFile' : 'launcherNew'),
      onCancel: event => { event.preventDefault(); if (busyRef.current) dismiss(); else back() },
    }, h('style', null, DEN_LAUNCHER_STYLE),
    openFilePicker ? h('input', { type: 'file', ref: fileInput, hidden: true, accept: '.pdf,application/pdf,.md,.markdown' }) : null,
    h('div', { className: 'kden-launcher-head' },
      mode === baseMode ? icon(mode === 'home' ? 'search' : mode, 17) : h('button', { type: 'button', className: 'kden-btn', title: t('launcherBack'), 'aria-label': t('launcherBack'), disabled: busy, onClick: back }, icon('back')),
      h('label', { id: labelId, htmlFor: labelId + '-input' }, label),
      h('input', { ref: input, id: labelId + '-input', type: 'text', role: 'combobox', 'aria-autocomplete': 'list', 'aria-controls': listId,
        'aria-expanded': true, 'aria-activedescendant': selectedIndex >= 0 ? listId + '-' + (page.first + selectedIndex) : undefined,
        value: query, readOnly: busy, autoComplete: 'off', spellCheck: false, autoCorrect: 'off', autoCapitalize: 'off',
        onChange: event => { setQuery(event.target.value); resetResults() }, onKeyDown,
      }),
      h('button', { type: 'button', className: 'kden-btn', title: t('cancel'), 'aria-label': t('cancel'), onClick: dismiss }, icon('close'))),
    h('div', { ref: list, id: listId, className: 'kden-launcher-results', role: 'listbox', 'aria-labelledby': labelId, 'aria-busy': busy }, options),
    quickResultPager(h, t, page, goToPage, { listId, className: 'kden-launcher-pages', buttonClass: 'kden-btn', disabled: busy }),
    busy || alert || noRows ? h('div', { className: 'kden-launcher-status', role: alert ? 'alert' : 'status' }, alert || (busy ? t('loading') : noRows)) : null)
  }
}
