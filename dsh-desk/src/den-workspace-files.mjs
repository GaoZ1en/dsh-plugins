import { denFileType, denFileMeta } from './den-file-model.mjs'

export function denWorkspaceChildren(path, listing) {
  const prefix = path ? path + '/' : ''
  return (listing?.entries ?? []).flatMap(entry => {
    if (typeof entry?.name !== 'string' || !entry.name || entry.name.startsWith('.') || /[\\/:\u0000-\u001f\u007f]/u.test(entry.name)) return []
    if (entry.type === 'directory') return [{ title: entry.name, path: prefix + entry.name, folder: true }]
    const type = denFileType(entry.name)
    return entry.type === 'file' && type ? [{ title: entry.name, path: prefix + entry.name, type }] : []
  })
}

const DEN_FILE_PICKER_STYLE = `
.kden-file-picker{width:min(510px,calc(100vw - 36px));min-width:0;box-sizing:border-box}
.kden-file-picker-nav{display:flex;align-items:center;gap:4px;padding-bottom:7px;border-bottom:1px solid var(--dsw-alias-border-l1)}
.kden-file-picker .kden-btn[aria-pressed=true]{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-2)}
.kden-file-picker-body{display:grid;gap:8px;margin:12px 0;min-width:0}
.kden-file-picker-crumb{display:flex;align-items:center;gap:5px;min-width:0;color:var(--dsw-alias-label-secondary);font-size:12px}
.kden-file-picker-crumb>span{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.kden-file-picker-list{list-style:none;padding:0;margin:0;max-height:36dvh;overflow:auto}
.kden-file-picker-list .kden-btn{display:flex;align-items:center;min-height:31px;width:100%;text-align:start;gap:8px}
.kden-file-picker-list .kden-btn span+span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.kden-file-picker-symbol{width:16px;text-align:center;color:var(--dsw-alias-label-secondary);flex:none}
`

export function createDenWorkspaceFilesView(React, { workspaceFiles, useSignal, sessionList, workspaceList, store, actions, pickFile, hostNote }) {
  const { createElement: h, useState, useEffect, useLayoutEffect, useRef } = React
  function Folder({ id, t, useSessionAccess, select }) {
    const canList = useSessionAccess(id, 'workspaceFiles/list') && true
    const canRead = useSessionAccess(id, 'workspaceFiles/readBytes') && true
    const [path, setPath] = useState('')
    const [state, setState] = useState({ status: 'loading', entries: [] })
    useEffect(() => {
      if (!canList || !canRead) return
      const cancel = new AbortController()
      setState({ status: 'loading', entries: [] })
      void Promise.resolve().then(() => workspaceFiles.list(id, path || '.', cancel.signal)).then(result => {
        if (cancel.signal.aborted) return
        if (!result?.ok) { setState({ status: 'fileReadFailed', entries: [] }); return }
        setState({ status: null, entries: denWorkspaceChildren(path, result.value) })
      }).catch(() => { if (!cancel.signal.aborted) setState({ status: 'fileReadFailed', entries: [] }) })
      return () => cancel.abort()
    }, [id, path, canList, canRead])
    if (!canList || !canRead) return h('span', { role: 'status' }, t('fileReadFailed'))
    return h(React.Fragment, null,
      h('div', { className: 'kden-file-picker-crumb' },
        h('button', { type: 'button', className: 'kden-btn', disabled: !path, onClick: () => setPath(path.split('/').slice(0, -1).join('/')), title: t('fileParent'), 'aria-label': t('fileParent') }, '↑'),
        h('span', { title: path }, path || '/')),
      state.status ? h('div', { role: 'status' }, t(state.status)) : null,
      h('ul', { className: 'kden-file-picker-list' }, state.entries.map(row =>
        h('li', { key: row.path }, h('button', { type: 'button', title: row.title, className: 'kden-btn', onClick: () => {
            if (row.folder) { setPath(row.path); return }
            const meta = denFileMeta({ name: row.title, type: row.type, source: { kind: 'workspace', sessionId: id, path: row.path } })
            if (meta?.source) select(meta)
          } }, h('span', { className: 'kden-file-picker-symbol', 'aria-hidden': true }, row.folder ? '›' : '·'), h('span', null, row.title))))))
  }
  return function DenWorkspaceFilesView({ t, useSessionAccess, detail }) {
    const catalog = useSignal(sessionList)
    const workspaces = useSignal(workspaceList)
    const dialog = useRef(null)
    const [selected, setSelected] = useState('')
    const nativeInput = useRef(null)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState(false)
    const [source, setSource] = useState('local')
    const [pickerFailed, setPickerFailed] = useState(false)
    const [hostWritable, setHostWritable] = useState(false)
    const pickerLife = useRef(null)
    useEffect(() => {
      const controller = new AbortController()
      pickerLife.current = controller
      void hostNote?.available(controller.signal).then(available => { if (!controller.signal.aborted) setHostWritable(available) })
      return () => { controller.abort(); if (pickerLife.current === controller) pickerLife.current = null }
    }, [])
    const handlePicker = typeof globalThis.showOpenFilePicker === 'function'
    const openNative = async (useHandle, useHost = false, pdf = false) => {
      setBusy(true); setError(false)
      try {
        if (nativeInput.current) nativeInput.current.accept = pdf ? '.pdf,application/pdf' : '.pdf,application/pdf,.md,.markdown'
        const deskId = store.getSnapshot().activeDeskId
        const result = await pickFile(nativeInput.current, { detail, deskId, useHandle, useHost, signal: pickerLife.current?.signal })
        if (actions.modal.getSnapshot() !== detail) return
        if (result) actions.dismiss()
        else if (result === false) { if (useHandle) setPickerFailed(true); setError(true) }
      } finally { if (actions.modal.getSnapshot() === detail) setBusy(false) }
    }
    const archived = new Set(workspaces.archivedSessionIds ?? [])
    const items = (workspaces.items ?? []).flatMap(ws => {
      const id = (ws.sessionIds ?? []).find(id => !archived.has(id) && catalog.byId?.[id]?.id === id && catalog.byId[id].origin !== 'subagent')
      return id ? [{ id, label: ws.title || ws.path?.split('/').at(-1) || ws.workspaceId }] : []
    })
    const id = items.find(item => item.id === selected)?.id ?? items[0]?.id
    useLayoutEffect(() => {
      const node = dialog.current
      try { node.showModal() } catch { actions.dismiss() }
      return () => { if (node.open) node.close() }
    }, [])
    const hasWorkspaces = Boolean(workspaceFiles && id && typeof useSessionAccess === 'function')
    const group = hasWorkspaces ? source : 'local'
    const button = (text, click, props) => h('button', { type: 'button', className: 'kden-btn', disabled: busy, onClick: click, ...props }, t(text))
    return h('dialog', { ref: dialog, className: 'kden-dialog kden-file-picker', role: 'dialog', 'aria-modal': true, 'aria-label': t('launcherOpenFile'),
      onCancel: event => { event.preventDefault(); if (!busy) actions.dismiss() } }, h('style', null, DEN_FILE_PICKER_STYLE), h('h2', null, t('launcherOpenFile')),
      hasWorkspaces ? h('div', { className: 'kden-file-picker-nav', role: 'group', 'aria-label': t('launcherOpenFile') },
        button('fileSystem', () => setSource('local'), { 'aria-pressed': group === 'local' }),
        button('fileWorkspace', () => setSource('workspace'), { 'aria-pressed': group === 'workspace' })) : null,
      h('input', { ref: nativeInput, hidden: true, type: 'file', accept: '.pdf,.md,.markdown' }),
      group === 'local' ? h('div', { className: 'kden-file-picker-body' },
        h('div', { className: 'kden-file-picker-nav', style: { border: 0, padding: 0 } },
          hostWritable ? h(React.Fragment, null, button('fileBrowseNote', () => void openNative(false, true), { className: 'kden-btn kden-primary', autoFocus: true }),
            button('fileBrowsePdf', () => void openNative(false, false, true))) : handlePicker && !pickerFailed ? button('fileBrowse', () => void openNative(true), { className: 'kden-btn kden-primary', autoFocus: true })
            : button('fileChoosePreview', () => void openNative(false), { className: 'kden-btn kden-primary', autoFocus: true })),
        error ? h('span', { role: 'alert' }, t(pickerFailed ? 'filePickerUnavailable' : 'fileReadFailed')) : null)
        : h('div', { className: 'kden-file-picker-body', inert: busy || undefined },
          items.length > 1 ? h('select', { 'aria-label': t('workspace'), value: id, onChange: e => setSelected(e.target.value) }, items.map(item => h('option', { key: item.id, value: item.id }, item.label)))
            : h('span', { className: 'kden-file-picker-crumb' }, items[0].label),
          h(Folder, { key: id, id, t, useSessionAccess, select: meta => { if (actions.openFile(meta)) actions.dismiss() } })),
      h('div', { className: 'kden-dialog-actions' }, button('cancel', actions.dismiss)))
  }
}
