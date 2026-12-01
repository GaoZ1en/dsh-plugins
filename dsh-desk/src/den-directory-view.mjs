export const DEN_DIRECTORY_EN = {
  directoryTitle: 'Select Workspace Directory', directoryPath: 'Directory path', directoryHome: 'Home', directoryGo: 'Go',
  directoryHidden: 'Show hidden folders', directoryNew: 'New folder', directoryName: 'Folder name', directoryCreate: 'Create',
  directoryEmpty: 'No folders', directoryTruncated: 'More folders not shown', directoryReadFailed: 'Could not list folders',
  directoryUnavailable: 'Folder browsing unavailable', directoryCreateFailed: 'Could not create folder', directoryExists: 'Folder already exists',
}

export const DEN_DIRECTORY_ZH = {
  directoryTitle: '选择工作区目录', directoryPath: '目录路径', directoryHome: '主目录', directoryGo: '前往',
  directoryHidden: '显示隐藏文件夹', directoryNew: '新建文件夹', directoryName: '文件夹名称', directoryCreate: '创建',
  directoryEmpty: '没有文件夹', directoryTruncated: '部分文件夹未显示', directoryReadFailed: '无法列出文件夹',
  directoryUnavailable: '无法浏览文件夹', directoryCreateFailed: '无法创建文件夹', directoryExists: '文件夹已存在',
}

export const DEN_DIRECTORY_STYLE = `
.kden-dialog.kden-directory{width:min(680px,calc(100vw - 28px));max-width:none;max-height:calc(100dvh - 28px);overflow:auto}
.kden-directory-path,.kden-directory-crumbs,.kden-directory-footer{display:flex;align-items:center;gap:4px;min-width:0}
.kden-directory form.kden-directory-path{display:flex;gap:4px}.kden-directory-path input{flex:1}
.kden-directory-crumbs{overflow:auto;margin-bottom:4px;color:var(--dsw-alias-label-secondary)}
.kden-directory-crumbs .kden-btn{min-width:0;flex:none;max-width: min(220px,70vw);overflow:hidden;text-overflow:ellipsis;display:block}
.kden-directory-crumbs .kden-btn[aria-current=location]{color:var(--dsw-alias-label-primary)}
.kden-directory-columns{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);margin:10px 0;min-height:min(180px,29dvh);border-block:1px solid var(--dsw-alias-border-l1)}
.kden-directory-level{list-style:none;margin:0;padding:4px;min-width:0;max-height:42dvh;overflow:auto}
.kden-directory-level+.kden-directory-level{border-inline-start:1px solid var(--dsw-alias-border-l1)}
.kden-directory-level .kden-btn{display:flex;justify-content:flex-start;width:100%;min-width:0;text-align:start}
.kden-directory-level .kden-btn span:first-child{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis}
.kden-directory-level .kden-btn[aria-current=location]{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}
.kden-directory-status{font-size:12px;margin:4px 0;color:var(--dsw-alias-label-secondary)}
.kden-directory-footer{flex-wrap:wrap;margin-top:10px}.kden-directory-footer .kden-dialog-actions{margin-inline-start:auto}
.kden-directory .kden-directory-create{margin-top:10px}
@media (pointer:coarse){.kden-directory input{font-size:16px}}
`

// Own the latest operation independently of whether the service honors abort.
export function createDenDirectoryTasks(signal) {
  let current = null
  let closed = false
  const active = () => !closed && !signal?.aborted
  function cancel() {
    const old = current
    current = null
    old?.abort()
  }
  function close() {
    closed = true
    signal?.removeEventListener('abort', close)
    cancel()
  }
  if (signal?.aborted) close()
  else signal?.addEventListener('abort', close, { once: true })
  return { active, cancel, close, async run(work, accept, reject) {
    if (!active()) return
    cancel()
    const job = current = new AbortController()
    const latest = () => active() && current === job
    // In particular, a mount cleaned up in the same tick never starts a scan.
    await Promise.resolve()
    if (!latest()) return
    let result
    try { result = await work(job.signal) } catch (error) {
      if (latest()) { current = null; reject(error) }
      return
    }
    if (latest()) { current = null; accept(result) }
  } }
}

const emptyView = { level: null, child: null, scan: null, error: null }
const safeName = name => name.trim() !== '' && name !== '.' && name !== '..' && !/[/\\\u0000]/u.test(name)
const isAbsolutePath = path => /^(?:\/|[A-Za-z]:[/\\]|\\\\[^\\/]+[/\\][^\\/]+)/u.test(path) && !path.includes('\0')

export function createDenDirectoryView(React) {
  const { createElement: h, useLayoutEffect, useRef, useState } = React
  const button = (text, props) => h('button', { type: 'button', className: 'kden-btn', ...props }, text)
  return function DirectoryView({ request: { signal, onPick, onCommit }, listDirectory, createDirectory, focusFence, t }) {
    const dialog = useRef(null)
    const cancelButton = useRef(null)
    const folderInput = useRef(null)
    const crumbsRef = useRef(null)
    const composing = useRef(false)
    const lifeRef = useRef(null)
    const api = useRef(null)
    const [ended, setEnded] = useState(null)
    const [view, setView] = useState(emptyView)
    const [draft, setDraft] = useState(null)
    const [hidden, setHidden] = useState(false)
    const [folder, setFolder] = useState(null)
    const [creating, setCreating] = useState(false)
    const [committing, setCommitting] = useState(false)
    const [createError, setCreateError] = useState(null)
    const [pathOnly, setPathOnly] = useState(false)
    const listing = view.child ?? view.level
    const shownLevel = view.scan?.base ?? view.level
    const shownChild = view.scan?.base ? null : view.child
    const path = draft ?? listing?.path ?? ''
    const listed = Boolean(listing && draft === null && !view.scan)
    const pickable = !committing && (draft !== null ? isAbsolutePath(path) : listed)

    useLayoutEffect(() => { api.current = { onPick, onCommit, listDirectory, createDirectory } })

    function browse(path, base = null) {
      const life = lifeRef.current
      if (!life?.tasks.active() || life.creating || life.committing) return
      setView(previous => ({ ...previous, scan: { path, base }, error: null }))
      void life.tasks.run(async scanSignal => {
        const result = await api.current.listDirectory(path, scanSignal)
        if (typeof result?.path !== 'string' || !result.path || !Array.isArray(result.crumbs) || !Array.isArray(result.entries)) {
          throw new TypeError('Invalid directory listing')
        }
        return result
      }, result => {
        setView({ level: base ?? result, child: base ? result : null, scan: null, error: null })
        setDraft(null)
      }, reason => {
        const unavailable = reason?.rpcError?.code === 'directory-picker/unavailable'
        setView(previous => ({ ...previous, scan: null, error: unavailable ? 'directoryUnavailable' : 'directoryReadFailed' }))
        if (unavailable) setPathOnly(true)
      })
    }

    useLayoutEffect(() => {
      const node = dialog.current
      if (!node || signal.aborted) return
      const tasks = createDenDirectoryTasks(signal)
      const life = { tasks, creating: false, committing: false, finish(value) {
        if (!tasks.active()) return
        dispose()
        setEnded(signal)
        api.current.onPick(value)
      } }
      const dispose = () => {
        tasks.close()
        signal.removeEventListener('abort', onAbort)
        if (lifeRef.current === life) lifeRef.current = null
        if (node.open) {
          const restoring = focusFence?.restoring
          if (focusFence) focusFence.restoring = true
          try { node.close() } finally { if (focusFence) focusFence.restoring = restoring }
        }
      }
      const onAbort = () => { dispose(); setEnded(signal) }
      signal.addEventListener('abort', onAbort, { once: true })
      lifeRef.current = life
      composing.current = false
      setView(emptyView); setDraft(null); setHidden(false); setFolder(null); setCreating(false); setCommitting(false); setCreateError(null); setPathOnly(false)
      try { node.showModal() } catch { life.finish(null); return }
      browse()
      return dispose
    }, [signal])

    useLayoutEffect(() => {
      const node = dialog.current
      if (node?.open && !node.contains(node.ownerDocument.activeElement)) (folderInput.current ?? cancelButton.current)?.focus()
      const trail = crumbsRef.current
      if (trail) trail.scrollLeft = trail.scrollWidth
    }, [listing?.path, folder === null])

    function pick() {
      const life = lifeRef.current
      if (!life?.tasks.active() || folder !== null || !pickable || life.committing) return
      const commit = api.current.onCommit
      if (typeof commit !== 'function') { life.finish(path); return }
      life.committing = true
      setView(previous => ({ ...previous, scan: null, error: null }))
      setCommitting(true); setCreateError(null)
      void life.tasks.run(commitSignal => commit(path, commitSignal), result => life.finish(result), reason => {
        life.committing = false
        setCommitting(false)
        setCreateError(typeof reason?.message === 'string' && reason.message || t('failed'))
      })
    }
    function cancel() {
      const life = lifeRef.current
      if (folder === null || life?.creating) life?.finish(null)
      else { setFolder(null); setCreateError(null) }
    }
    function changePath(event) {
      const life = lifeRef.current
      if (!life?.tasks.active() || life.committing) return
      life.tasks.cancel()
      setCreateError(null)
      setView(previous => ({ ...previous, scan: null, error: pathOnly ? previous.error : null }))
      const value = event.target.value
      setDraft(value === listing?.path ? null : value)
    }
    function submitPath(event) {
      event.preventDefault()
      if (composing.current) return
      if (pickable) pick()
      else if (!pathOnly && path.trim()) browse(path)
    }
    function submitFolder(event) {
      event.preventDefault()
      const life = lifeRef.current
      const create = api.current.createDirectory
      if (!life?.tasks.active() || life.creating || composing.current || !create || !listing || folder === null || !safeName(folder)) return
      life.creating = true
      setCreating(true); setCreateError(null)
      void life.tasks.run(async () => {
        const created = await create(listing.path, folder)
        if (typeof created !== 'string' || !created) throw new TypeError('Invalid new directory path')
        return created
      }, created => {
        life.creating = false
        setCreating(false); setFolder(null)
        browse(created)
      }, reason => {
        life.creating = false
        setCreating(false)
        setCreateError(t(reason?.rpcError?.code === 'directory-picker/exists' ? 'directoryExists' : 'directoryCreateFailed'))
      })
    }

    if (signal.aborted || ended === signal) return null
    const title = t('directoryTitle')
    const status = (message, role = 'status') => h('div', { className: 'kden-directory-status' + (role === 'alert' ? ' kden-danger' : ''), role }, message)
    const inputEvents = {
      onCompositionStart: () => { composing.current = true },
      onCompositionEnd: () => { composing.current = false },
      onKeyDown: event => { if (event.key === 'Enter' && (event.nativeEvent.isComposing || composing.current)) event.preventDefault() },
    }
    const selectRow = (row, level) => { setDraft(null); browse(row.path, level) }
    const column = (level, activePath) => {
      const rows = level.entries.filter(row => hidden || !row.hidden || row.path === activePath)
      return h('ul', { className: 'kden-directory-level', 'aria-label': level.path }, rows.length ? rows.map(row =>
        h('li', { key: row.path }, button([h('span', { key: 'name', dir: 'auto' }, row.name), h('span', { key: 'arrow', 'aria-hidden': true }, '›')], {
          title: row.path, 'aria-current': row.path === activePath ? 'location' : undefined, disabled: committing, onClick: () => selectRow(row, level),
        }))) : h('li', { className: 'kden-directory-status' }, t('directoryEmpty')))
    }
    const goTo = destination => { setDraft(null); browse(destination) }
    return h('dialog', { ref: dialog, className: 'kden-dialog kden-directory', 'aria-label': title,
      onCancel: event => { event.preventDefault(); cancel() },
      onClose: event => { if (!event.currentTarget.open) lifeRef.current?.finish(null) },
    }, h('h2', null, title),
    h('div', { inert: folder !== null || undefined },
      !pathOnly ? h('nav', { ref: crumbsRef, className: 'kden-directory-crumbs', 'aria-label': t('directoryPath') }, listing
        ? listing.crumbs.map((crumb, index) => h(React.Fragment, { key: crumb.path },
          index > 0 ? h('span', { 'aria-hidden': true }, '›') : null,
          button(crumb.path === listing.home ? t('directoryHome') : crumb.name, {
            title: crumb.path, 'aria-current': crumb.path === listing.path ? 'location' : undefined, disabled: committing, onClick: () => goTo(crumb.path),
          }))) : button(t('directoryHome'), { disabled: committing, onClick: () => goTo(undefined) })) : null,
      h('form', { className: 'kden-directory-path', onSubmit: submitPath },
        h('input', { ...inputEvents, className: 'kden-dialog-input', type: 'text', spellCheck: false, 'aria-label': t('directoryPath'), value: path, readOnly: committing, onChange: changePath }),
        !pathOnly ? button(t('directoryGo'), { disabled: committing || path.trim() === '', onClick: () => browse(path) }) : null),
      !pathOnly && shownLevel ? h('div', { className: 'kden-directory-columns', 'aria-busy': Boolean(view.scan) },
        column(shownLevel, view.scan?.base ? view.scan.path : shownChild?.path), shownChild ? column(shownChild) : null) : null,
      view.scan || committing ? status(t('loading')) : null,
      !pathOnly && (shownLevel?.truncated || shownChild?.truncated) ? status(t('directoryTruncated')) : null,
      view.error ? status(t(view.error), 'alert') : null,
      folder === null && createError ? status(createError, 'alert') : null,
      folder === null ? h('div', { className: 'kden-directory-footer' },
        typeof createDirectory === 'function' && !pathOnly ? button(t('directoryNew'), { disabled: committing || !listed, onClick: () => { setCreateError(null); setFolder('') } }) : null,
        !pathOnly ? button(t('directoryHidden'), { 'aria-pressed': hidden, disabled: committing, onClick: () => setHidden(!hidden) }) : null,
        h('div', { className: 'kden-dialog-actions' }, button(t('cancel'), { ref: cancelButton, autoFocus: true, onClick: cancel }),
          button(t('open'), { className: 'kden-btn kden-primary', disabled: !pickable, onClick: pick }))) : null),
    folder !== null ? h('form', { className: 'kden-directory-create', onSubmit: submitFolder },
      h('label', null, t('directoryName'), h('input', { ...inputEvents, ref: folderInput, autoFocus: true, className: 'kden-dialog-input', value: folder,
        disabled: creating, onChange: event => { setFolder(event.target.value); setCreateError(null) } })),
      createError ? status(createError, 'alert') : null,
      h('div', { className: 'kden-dialog-actions' }, button(t('cancel'), { onClick: cancel }),
        button(t('directoryCreate'), { className: 'kden-btn kden-primary', type: 'submit', disabled: creating || !safeName(folder) }))) : null)
  }
}
