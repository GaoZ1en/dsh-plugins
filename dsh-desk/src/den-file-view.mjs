import { denFileQuote, denFileType } from './den-file-model.mjs'
import { denLoadNoteRaster, denLocalNoteLinkPath, denNoteWorkspaceScope, denVerifyNoteLink } from './den-note-links.mjs'
import { denMatchesPickedDocument } from './den-native-document-client.mjs'

export const DEN_FILE_ZH = {
  fileMissing: '找不到文件', file: '文件', fileBrowse: '本机文件…', fileBrowsePdf: '打开 PDF…', fileBrowseNote: '打开 Markdown…', fileEditLocal: '选取本机原件编辑', openWorkspaceFile: '打开工作区文件', fileParent: '上一级', openFile: '打开本地文件', reopenFile: '重新选择文件', fileReload: '重新读取', fileSave: '保存',
  fileRetrySave: '重试保存', fileSaveCopy: '保存副本…', fileCopyFailed: '无法导出副本，草稿仍保留', filePathNotStored: '未能保存文件位置',
  fileLinkUnavailable: '无法打开此链接',
  fileDirty: '未保存', fileSaving: '保存中', fileReadOnly: '只读预览', fileUnavailable: '文件未打开',
  fileSystem: '本机', fileWorkspace: '工作区预览', fileChoosePreview: '预览本机文件…', filePickerUnavailable: '此窗口不支持本机文件授权',
  fileSize: '文件过大', fileChanged: '文件已变化', fileFormat: '文件格式不支持', fileMismatch: '请选择原文件',
  fileConflict: '磁盘文件已修改', fileBusy: '文件正忙，尚未保存', fileReadFailed: '无法读取文件', fileWriteDenied: '无法写入原文件',
  closeFile: '关闭未保存的笔记', fileDiscard: '放弃修改', fileDiscardReload: '放弃修改并重新读取',
  fileSend: '引用选区', fileSession: '会话', fileSelectSession: '选择会话', fileSendFailed: '无法添加到草稿',
  noteEditor: 'Markdown 笔记', noteRaw: '只读 Markdown 源文', noteUnavailable: '编辑器不可用 · 只读', noteUnsupported: '格式无法原样保存 · 只读', noteEditBlocked: '修改未应用',
  noteCompletionPending: '正在续写…', noteCompletionShown: '续写建议', noteCompletionEmpty: '没有续写建议',
  noteCompletionError: '续写失败', noteCompletionNotConfigured: '尚未设置续写模型',
  noteCompletionBlocked: '请将光标移至可编辑位置', noteCompletionNoContext: '光标前没有正文', noteCompletionAccept: 'Tab 接受',
  noteCompletionBusy: '已有续写在生成', noteCompletionTimeout: '续写超时', noteCompletionNoTextBudget: '模型达到输出上限，未返回正文',
  noteCompletionProviderRateLimited: '模型暂时限流 · 稍后再试', noteCompletionProviderQuota: '模型额度不足',
  noteCompletionShownLimited: '已达输出上限 · Tab 接受', noteCompletionAdapterStalled: '模型未结束旧请求 · 等待或重启 DSH', noteCompletionContextLimit: '模型上下文太短',
  noteSaving: '正在保存', noteDirty: '未保存', noteReadOnly: '只读', noteMixedEndings: '行尾格式混用', noteNormalize: '统一为 LF',
  noteConfirmNormalize: '统一为 LF 并开始编辑', noteConflict: '文件在磁盘上已更改', noteError: '文件操作失败',
}
export const DEN_FILE_EN = {
  fileMissing: 'File not found', file: 'File', fileBrowse: 'Browse files…', fileBrowsePdf: 'Open PDF…', fileBrowseNote: 'Open Markdown…', fileEditLocal: 'Choose local original to edit', openWorkspaceFile: 'Open workspace file', fileParent: 'Parent directory', openFile: 'Open local file', reopenFile: 'Choose file again', fileReload: 'Reload file', fileSave: 'Save',
  fileRetrySave: 'Retry save', fileSaveCopy: 'Save a copy…', fileCopyFailed: 'Could not export a copy; your draft is still here', filePathNotStored: 'Could not store the file location',
  fileLinkUnavailable: 'Could not open this link',
  fileDirty: 'Unsaved', fileSaving: 'Saving', fileReadOnly: 'Read-only preview', fileUnavailable: 'File not open',
  fileSystem: 'On this device', fileWorkspace: 'Workspace preview', fileChoosePreview: 'Preview a local file…', filePickerUnavailable: 'This window cannot grant local file access',
  fileSize: 'File is too large', fileChanged: 'File changed', fileFormat: 'Unsupported file format', fileMismatch: 'Choose the original file',
  fileConflict: 'File changed on disk', fileBusy: 'File busy; not saved', fileReadFailed: 'Could not read file', fileWriteDenied: 'Could not write the original file',
  closeFile: 'Close unsaved note', fileDiscard: 'Discard changes', fileDiscardReload: 'Discard changes and reload',
  fileSend: 'Quote selection', fileSession: 'Session', fileSelectSession: 'Choose a session', fileSendFailed: 'Could not add to draft',
  noteEditor: 'Markdown note', noteRaw: 'Read-only Markdown source', noteUnavailable: 'Editor unavailable · read-only', noteUnsupported: 'Formatting cannot be preserved · read-only', noteEditBlocked: 'Edit not applied',
  noteCompletionPending: 'Generating completion…', noteCompletionShown: 'Suggested continuation', noteCompletionEmpty: 'No suggestion',
  noteCompletionError: 'Completion failed', noteCompletionNotConfigured: 'No completion model configured',
  noteCompletionBlocked: 'Place the caret in editable text', noteCompletionNoContext: 'No text before the caret', noteCompletionAccept: 'Tab to accept',
  noteCompletionBusy: 'A completion is already running', noteCompletionTimeout: 'Completion timed out', noteCompletionNoTextBudget: 'Model reached its output limit without text',
  noteCompletionProviderRateLimited: 'Model rate limit · try again later', noteCompletionProviderQuota: 'Model quota exhausted',
  noteCompletionShownLimited: 'Output limit · Tab to accept', noteCompletionAdapterStalled: 'Model requests are still stuck · wait or restart DSH', noteCompletionContextLimit: 'Model context is too small',
  noteSaving: 'Saving', noteDirty: 'Unsaved', noteReadOnly: 'Read only', noteMixedEndings: 'Mixed line endings', noteNormalize: 'Normalize to LF',
  noteConfirmNormalize: 'Normalize to LF and edit', noteConflict: 'File changed on disk', noteError: 'File operation failed',
}

const DEN_FILE_STYLE = `
.kden-file-body{flex:1;min-height:0;min-width:0;display:flex;flex-direction:column}
.kden-file-head-actions{display:flex;align-items:center;gap:2px;min-width:0;flex:0 1 auto}
.kden-file-head-actions .kden-btn{font-size:11px;min-height:26px;flex:none}
.kden-file-head-status{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;color:var(--dsw-alias-label-secondary);font-size:10px}
.kden-file-placeholder{flex:1;display:grid;place-items:center;color:var(--dsw-alias-label-secondary);font-size:12px}
.kden-file-head-error{color:var(--dsw-alias-state-error-primary)}
`

// A quote, like an edit, belongs to the precise draft the editor displayed.
// Recheck its owner and revision at submission, not just while rendering a button.
export function denCaptureNoteQuote(file, value, expected, read, owner = () => true) {
  if (!expected?.opened || expected !== read()) return null
  const live = () => {
    const now = read()
    // Status transitions publish a new object, not a new selection. PDFs
    // instead belong to the precise rendered frame supplied by the reader.
    return owner() && (value?.live?.() ?? true) && (now === expected || (file.type === 'note' && now?.opened &&
      now.id === expected.id && now.bindingGeneration === expected.bindingGeneration && now.contentRevision === expected.contentRevision && now.text === expected.text && now.readOnly === expected.readOnly))
  }
  if (!live() || typeof value?.text !== 'string' || !value.text.trim()) return null
  const quote = denFileQuote(file, value)
  return quote && { quote, live }
}

export function denOfferDraftDownload(document, draft) {
  const window = document?.defaultView, URL = window?.URL
  if (!draft || denFileType(draft.name) !== 'note' || typeof draft.text !== 'string' || !URL?.createObjectURL) return false
  let href, anchor
  try {
    href = URL.createObjectURL(new window.Blob([draft.text], { type: 'text/markdown' }))
    anchor = document.createElement('a')
    anchor.download = draft.name.replace(/(\.md|\.markdown)$/iu, ' - copy$1')
    anchor.href = href
    document.body.append(anchor)
    anchor.click()
    return true
  } catch { return false }
  finally {
    anchor?.remove()
    if (href) window.setTimeout(() => URL.revokeObjectURL(href), 1000)
  }
}

export function denNoteWorkspaceMode(record, canRead, canStat, hasWorkspaceScope) {
  // Native I/O does not itself grant scoped workspace access. A verified
  // matching original may continue to use permission already granted by DSH.
  return canRead && canStat && hasWorkspaceScope ? 'linked' : (record.boundLocalPath || canRead) ? 'note' : 'hidden'
}

export function denSheetCommandRegistration(registry, sheetId) {
  return commands => {
    registry?.set(sheetId, commands)
    return () => { if (registry?.get(sheetId) === commands) registry.delete(sheetId) }
  }
}

export function denNotePreferenceProps(file, prefs) {
  return { snippetPath: file.source?.path ?? file.name, snippetRules: prefs.rules, mathSettings: prefs.math }
}

export function denNoteDocumentPort(runtime, sheetId, readCurrent) {
  return {
    readCurrent,
    onChange: (text, expected) => !!expected?.opened && expected === readCurrent() && runtime.edit(sheetId, text, expected),
    onSave: expected => !!expected?.opened && expected === readCurrent() && runtime.save(sheetId),
  }
}

export function createDenFileView(React, { runtime, quoteRouter, sessionList, actions, Note, Pdf, workspaceReader, workspaceFiles, nativeDocument, chooseLocalFile, snippetPrefs, notePositions, noteCommands }) {
  const { createElement: h, useMemo, useRef, useState, useSyncExternalStore, useEffect, useLayoutEffect } = React
  const empty = Object.freeze({})
  const subscribeEmpty = () => () => {}
  const emptySnapshot = () => empty
  const watchCatalog = fn => sessionList.subscribe(fn)
  const readCatalog = () => sessionList.getSnapshot()
  const destinations = () => quoteRouter.available.getSnapshot().filter(id => readCatalog().byId?.[id])
  const btn = (label, content, onClick, disabled, options) => h('button', { type: 'button', className: 'kden-btn', title: label, 'aria-label': label, onClick, disabled, ...options }, content)

  function WorkspaceBinding({ board, visible, request, useSessionAccess }) {
    const source = board.file.source
    const allowed = useSessionAccess(source.sessionId, 'workspaceFiles/readBytes')
    const [activated, setActivated] = useState(visible)
    useEffect(() => { if (visible) setActivated(true) }, [visible])
    useLayoutEffect(() => {
      if (!allowed || !activated) return
      const controller = new AbortController()
      const reader = workspaceReader(source, controller.signal)
      const view = runtime.view(board)
      if (view?.getSnapshot()?.opened) return
      void runtime.bind(board, { reader })
      return () => { controller.abort(); runtime.releaseWorkspace(board.id, reader) }
    }, [allowed, activated, request, source.sessionId, source.path])
    return null
  }
  function LinkedNote({ source, ...props }) {
    const lease = useRef(null)
    useLayoutEffect(() => {
      if (!props.visible) return
      const controller = new AbortController(); lease.current = controller
      return () => { controller.abort(); lease.current = null }
    }, [props.visible])
    return h(Note, { ...props,
      loadEmbed: ({ target }, signal) => props.visible && lease.current && denLoadNoteRaster(workspaceFiles, source, target,
        signal ? AbortSignal.any([signal, lease.current.signal]) : lease.current.signal),
      onOpenLink: link => {
        const signal = lease.current?.signal
        if (!signal || !props.visible) return false
        if (link.kind === 'https') return props.onOpenLink(link)
        const live = props.owner()
        void denVerifyNoteLink(workspaceFiles, source, link.target, link.kind !== 'local', signal).then(target => {
          if (!live() || signal.aborted) return
          if (!target) { props.onLinkFailure(); return }
          const name = target.path.split('/').at(-1)
          if (!actions.openFile({ name, type: denFileType(name), source: target })) props.onLinkFailure()
        }).catch(() => { if (live() && !signal.aborted) props.onLinkFailure() })
        return true
      },
    })
  }
  function WorkspaceNote({ source, useSessionAccess, ...props }) {
    const canRead = useSessionAccess(source.sessionId, 'workspaceFiles/readBytes')
    const canStat = useSessionAccess(source.sessionId, 'workspaceFiles/stat')
    // Revoke the note projection and any cached embeds before the reader's
    // passive cleanup. A separately picked original grants only its own bytes.
    const nativePath = props.record.boundLocalPath
    const scoped = workspaceFiles && denNoteWorkspaceScope(source, nativePath)
    const mode = denNoteWorkspaceMode(props.record, canRead, canStat, scoped)
    if (mode === 'hidden') return h('div', { className: 'kden-file-placeholder' }, props.t('fileUnavailable'))
    return mode === 'linked'
      ? h(LinkedNote, { key: JSON.stringify([source.sessionId, source.path, source.root, nativePath]), source: { ...source, nativePath }, ...props }) : h(Note, props)
  }
  return function DenFileView({ board, ownerBoardId = board.id, visible, t, useSessionAccess, render }) {
    const view = runtime.view(board)
    const readCurrent = view?.getSnapshot ?? emptySnapshot
    const record = useSyncExternalStore(view?.subscribe ?? subscribeEmpty, readCurrent)
    const prefs = useSyncExternalStore(snippetPrefs?.subscribe ?? subscribeEmpty, snippetPrefs?.getSnapshot ?? emptySnapshot)
    const input = useRef(null)
    const shareDialog = useRef(null)
    const [transient, setTransient] = useState(() => ({ id: board.id }))
    // Keep the outer header and its focused select in place. A sheet switch
    // replaces only its document view and clears quote/picker UI from the old one.
    const sheetId = board.id
    const viewTicket = useRef(null)
    useLayoutEffect(() => {
      const ticket = {}
      viewTicket.current = visible ? ticket : null
      return () => { if (viewTicket.current === ticket) viewTicket.current = null }
    }, [sheetId, visible, readCurrent])
    const owner = () => { const ticket = viewTicket.current; return () => !!ticket && viewTicket.current === ticket }
    const current = transient.id === sheetId ? transient : { id: sheetId }
    if (current !== transient) setTransient(current)
    const { selection, failure, noteState, destination, choosing = false, retryRead = 0 } = current
    const liveNote = noteState?.read === readCurrent && noteState.live() ? noteState : null
    const share = current.share?.live() ? current.share : null
    // A raw preview cannot edit. A draft already owned by the file runtime
    // still needs its normal save action after an editor error.
    const canWriteNote = () => {
      return visible && record === readCurrent() && record.dirty && record.writeReady && !record.loading && !record.saving
    }
    const setField = (key, value) => setTransient(old => old.id === sheetId && old[key] !== value ? { ...old, [key]: value } : old)
    const setSelection = (value, expected) => setField('selection', value && denCaptureNoteQuote(board.file, value, expected, readCurrent, owner()))
    const setShare = value => setField('share', value)
    const setFailure = value => setField('failure', value)
    const setDestination = value => setField('destination', value)
    const setChoosing = value => setField('choosing', value)
    const onNoteState = state => setTransient(old => old.id === sheetId
      ? { ...old, noteState: state && { ...state, read: readCurrent }, ...(!state && { selection: null, share: null }) } : old)
    const boardPicker = useRef(null)
    const reopenButton = useRef(null), restorePickerFocus = useRef(false)
    useLayoutEffect(() => () => {
      boardPicker.current?.abort()
      boardPicker.current = null
      restorePickerFocus.current = false
    }, [sheetId])
    // A PDF has no session UI until the quote dialog opens. Streaming and
    // retention changes in unrelated sessions must not redraw the reader.
    const watching = board.file.type !== 'pdf' || !!share
    const ids = useSyncExternalStore(watching ? quoteRouter.available.subscribe : subscribeEmpty,
      watching ? quoteRouter.available.getSnapshot : emptySnapshot)
    const catalog = useSyncExternalStore(watching ? watchCatalog : subscribeEmpty, watching ? readCatalog : emptySnapshot)
    const selectable = watching ? ids.filter(id => catalog.byId?.[id]) : []
    const quote = visible && liveNote && selection?.live() ? selection : null
    const cancelPicker = () => { boardPicker.current?.abort(); boardPicker.current = null; restorePickerFocus.current = true; setChoosing(false) }
    const choose = async (editOriginal = false) => {
      if (boardPicker.current) return
      const expected = readCurrent(), liveOwner = owner()
      const pending = new AbortController(); boardPicker.current = pending; setChoosing(true); setFailure(null)
      try {
        const grant = await chooseLocalFile(input.current, { signal: pending.signal, type: board.file.type, editOriginal })
        if (pending.signal.aborted || !liveOwner() || expected !== readCurrent() || (editOriginal && !liveNote?.live())) { void grant?.release?.(); return }
        if (!grant) { restorePickerFocus.current = true; return }
        // The selection is committed. Stop advertising picker cancellation while reading it.
        setChoosing(false)
        if (!denMatchesPickedDocument(board.file, grant)) { void grant.release?.(); setFailure('fileMismatch'); return }
        // Once selected, the transaction belongs to this exact Sheet; changing
        // the visible Sheet while the read is pending must not redirect it.
        const ok = await actions.rebindPickedFile(ownerBoardId, sheetId, grant, editOriginal)
        if (!ok && !pending.signal.aborted) setFailure(readCurrent()?.error ?? 'fileReadFailed')
      } catch (error) {
        if (!pending.signal.aborted) { restorePickerFocus.current = true; setFailure(error?.code ?? 'fileReadFailed') }
      }
      finally { if (boardPicker.current === pending) { boardPicker.current = null; setChoosing(false) } }
    }
    useEffect(() => {
      if (!choosing && restorePickerFocus.current && visible) {
        restorePickerFocus.current = false
        reopenButton.current?.focus({ preventScroll: true })
      }
    }, [choosing, visible])
    useEffect(() => { setSelection(null); setShare(null) }, [record.bytes, record.opened, visible])
    useEffect(() => {
      const node = shareDialog.current
      if (!share || !node) return
      try { node.showModal() } catch { setShare(null) }
      return () => { if (node.open) node.close() }
    }, [share])
    const offer = (value = quote) => {
      if (!value?.live() || !visible || (board.file.type === 'note' && !liveNote?.live())) return
      const targets = destinations()
      if (!targets.length) return
      setFailure(null)
      const selected = actions.hostSelected()
      setDestination(quoteRouter.target(targets.includes(selected) ? selected : targets[0]))
      setShare(value)
    }
    const send = event => {
      event.preventDefault()
      if (!visible || !share?.live() || (board.file.type === 'note' && !liveNote?.live()) || !destinations().includes(destination?.id) || !quoteRouter.insert(destination.id, share.quote, destination)) { setFailure('fileSendFailed'); return }
      setShare(null); setFailure(null); actions.routeSession(destination.id)
    }
    const port = useMemo(() => denNoteDocumentPort(runtime, sheetId, readCurrent), [sheetId, readCurrent])
    const registerCommands = useMemo(() => denSheetCommandRegistration(noteCommands, sheetId), [sheetId])
    const noteProps = { ...port, record, t, visible, showStatus: false, onState: onNoteState, onSelection: setSelection,
      ...denNotePreferenceProps(board.file, prefs),
      notePositions, registerCommands, onBlocked: () => setFailure('noteEditBlocked'),
      owner, onLinkFailure: () => setFailure('fileLinkUnavailable'),
      onOpenLink: link => {
        if (!owner()() || record !== readCurrent()) return false
        if (link.kind === 'https') return /^https?:\/\//iu.test(link.target) && Boolean(actions.openWeb(link.target))
        // Only explicit modifier-click reaches native I/O; embeds use the
        // scoped workspace provider, even on editable native originals.
        const path = denLocalNoteLinkPath(record.boundLocalPath, link.target, link.kind !== 'local')
        if (!path || !nativeDocument) return false
        const name = path.split('/').at(-1), grant = nativeDocument.restore({ name, type: denFileType(name), path })
        if (!grant || !actions.openPickedFile(grant, ownerBoardId)) { setFailure('fileLinkUnavailable'); return false }
        return true
      },
      onChange: (text, expected) => { const ok = port.onChange(text, expected); if (ok) setFailure(null); return ok },
    }
    const openedNote = record.opened && record.type === 'note'
    const savedOriginal = nativeDocument && board.file.path
    const openSavedOriginal = () => {
      const document = nativeDocument?.restore(board.file)
      if (document) { setFailure(null); void runtime.bind(board, document) }
    }
    const reload = () => {
      setFailure(null)
      if (record.refreshable) return runtime.reload(board.id)
      if (savedOriginal) return openSavedOriginal()
      if (board.file.source) return setField('retryRead', retryRead + 1)
      return choose()
    }
    const saveCopy = event => {
      if (!visible) return
      const draft = runtime.captureDraft(sheetId, record)
      setFailure(denOfferDraftDownload(event.currentTarget?.ownerDocument, draft) ? null : 'fileCopyFailed')
    }
    const error = failure || record.error || liveNote?.reason
    const status = error || (record.saving ? 'fileSaving' : record.dirty ? 'fileDirty' : record.loading || (openedNote && !liveNote) ? 'loading' : openedNote && record.readOnly ? 'fileReadOnly' : null)
    const controls = h('div', { className: 'kden-file-head-actions' },
      status ? h('span', { role: error ? 'alert' : 'status', className: 'kden-file-head-status' + (error ? ' kden-file-head-error' : ''), title: t(status) }, t(status)) : null,
      choosing && record.opened ? btn(t('cancel'), t('cancel'), cancelPicker) : null,
      savedOriginal && record.recoveryPending
        ? btn(t('fileReload'), t('fileReload'), openSavedOriginal, record.loading, { ref: reopenButton }) : null,
      !board.file.path && liveNote && (liveNote.mode === 'editor' || record.recoveryPending) && record.readOnly && nativeDocument
        ? btn(t('fileEditLocal'), t('fileEditLocal'), () => { if (liveNote.live()) void choose(true) }, record.loading || choosing,
          { ref: reopenButton }) : null,
      record.type === 'note' && record.dirty
        ? btn(t('fileSaveCopy'), t('fileSaveCopy'), saveCopy) : null,
      record.dirty && !record.readOnly && !record.saving && !record.loading
        && (record.error || record.conflict || liveNote?.mode === 'raw')
        ? btn(t(record.error || record.conflict ? 'fileRetrySave' : 'fileSave'), t(record.error || record.conflict ? 'fileRetrySave' : 'fileSave'),
          () => { if (canWriteNote()) { setFailure(null); void runtime.save(board.id) } }) : null,
      record.opened && record.type === 'note' && record.error && !record.dirty && !record.loading && (record.refreshable || savedOriginal)
        ? btn(t('fileReload'), '↻', reload) : null,
      record.conflict && record.dirty && !record.recoveryPending && !record.loading ? btn(t('fileDiscardReload'), '↻', () => actions.openBoardDialog('reloadFile', ownerBoardId, sheetId), record.saving) : null,
      record.type === 'note' && record.opened ? btn(t('fileSend'), '❝', () => offer(), !quote || !selectable.length,
        { onMouseDown: event => { if (event.button === 0) event.preventDefault() } }) : null,
      h('input', { ref: input, hidden: true, type: 'file', accept: board.file.type === 'pdf' ? '.pdf,application/pdf' : '.md,.markdown' }))
    const body = h('div', { className: 'kden-file-body' }, h('style', null, DEN_FILE_STYLE),
      workspaceReader && board.file.source && !board.file.path && typeof useSessionAccess === 'function' ? h(WorkspaceBinding, { key: 'reader:' + sheetId, board, visible, request: retryRead, useSessionAccess }) : null,
      !record.opened ? h('div', { className: 'kden-file-placeholder' }, choosing ? btn(t('cancel'), t('cancel'), cancelPicker)
        : record.loading ? h('span', { role: 'status' }, t('loading'))
           : board.file.documentId || (board.file.path && !nativeDocument) || (board.file.source && !savedOriginal && (!workspaceReader || !useSessionAccess)) ? t('fileUnavailable')
             : h('button', { ref: reopenButton, type: 'button', className: 'kden-btn',
               onClick: reload }, t(savedOriginal || board.file.source ? 'fileReload' : 'reopenFile') + ' · ' + board.file.name))
        : record.type === 'pdf' ? h(Pdf, { key: board.id, slot: view, record: { ...record, page: board.file.page, zoom: board.file.zoom }, visible, t,
          onPosition: position => actions.updateFilePosition(ownerBoardId, position, sheetId), onReload: reload,
          onSelection: value => offer(denCaptureNoteQuote(board.file, value, record, readCurrent, owner())) })
         : board.file.source && typeof useSessionAccess === 'function'
           ? h(WorkspaceNote, { key: sheetId, ...noteProps, source: { ...board.file.source, root: catalog.byId?.[board.file.source.sessionId]?.cwd }, useSessionAccess })
           : !board.file.source || record.boundLocalPath ? h(Note, { key: sheetId, ...noteProps })
             : h('div', { className: 'kden-file-placeholder' }, t('fileUnavailable')),
      share ? h('dialog', { ref: shareDialog, className: 'kden-dialog', role: 'dialog', 'aria-modal': true, 'aria-label': t('fileSend'),
        onCancel: event => { event.preventDefault(); setShare(null) } },
        h('h2', null, t('fileSend')), h('form', { onSubmit: send },
          h('label', null, t('fileSession'), h('select', { value: destination?.id ?? '', onChange: event => setDestination(quoteRouter.target(event.target.value)) },
            selectable.map(id => h('option', { key: id, value: id }, catalog.byId[id]?.displayTitle || catalog.byId[id]?.title || t('untitled'))))),
          failure ? h('span', { role: 'alert' }, t(failure)) : null,
          h('div', { className: 'kden-dialog-actions' }, btn(t('cancel'), t('cancel'), () => setShare(null)),
            h('button', { type: 'submit', disabled: !selectable.includes(destination?.id) || !destination?.live(), className: 'kden-btn kden-primary' }, t('fileSend'))))) : null)
    return render({ controls, body })
  }
}
