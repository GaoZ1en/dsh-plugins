import { DEN_NOTE_LIMIT, denFileQuote, denFileType } from './den-file-model.mjs'
import { denLoadNoteRaster, denVerifyNoteLink } from './den-note-links.mjs'
import { denMatchesPickedDocument } from './den-native-document-client.mjs'

export const DEN_FILE_ZH = {
  fileMissing: '找不到文件', file: '文件', fileBrowse: '本机文件…', fileBrowsePdf: '打开 PDF…', fileBrowseNote: '打开 Markdown…', fileEditLocal: '选取本机原件编辑', openWorkspaceFile: '打开工作区文件', fileParent: '上一级', openFile: '打开本地文件', reopenFile: '重新选择文件', fileReload: '重新读取', fileSave: '保存',
  fileDirty: '未保存', fileSaving: '保存中', fileReadOnly: '只读预览', fileAuthorize: '允许编辑', fileUnavailable: '文件未打开',
  fileSystem: '本机', fileWorkspace: '工作区预览', fileChoosePreview: '预览本机文件…', filePickerUnavailable: '此窗口不支持本机文件授权',
  fileSize: '文件过大', fileChanged: '文件已变化', fileFormat: '文件格式不支持', fileMismatch: '请选择原文件',
  fileConflict: '磁盘文件已修改', fileBusy: '文件正忙，尚未保存', fileReadFailed: '无法读取文件', fileWriteDenied: '无法写入原文件',
  closeFile: '关闭未保存的笔记', fileDiscard: '放弃修改', fileDiscardReload: '放弃修改并重新读取',
  fileSend: '引用选区', fileSession: '会话', fileSelectSession: '选择会话', fileSendFailed: '无法添加到草稿',
  noteEditor: 'Markdown 笔记', noteRaw: '只读 Markdown 源文', noteUnavailable: '编辑器不可用 · 只读', noteUnsupported: '格式无法原样保存 · 只读', noteEditBlocked: '修改未应用',
  noteCompletionPending: '正在续写…', noteCompletionShown: '续写建议', noteCompletionEmpty: '没有续写建议',
  noteCompletionError: '续写失败', noteCompletionNotConfigured: '尚未设置续写模型',
  noteCompletionBlocked: '请在可编辑正文中续写', noteCompletionNoContext: '光标前没有正文', noteCompletionAccept: 'Tab 接受',
  noteCompletionBusy: '续写暂不可用 · 请求过于频繁', noteCompletionTimeout: '续写超时', noteCompletionNoTextBudget: '模型达到输出上限，未返回正文',
}
export const DEN_FILE_EN = {
  fileMissing: 'File not found', file: 'File', fileBrowse: 'Browse files…', fileBrowsePdf: 'Open PDF…', fileBrowseNote: 'Open Markdown…', fileEditLocal: 'Choose local original to edit', openWorkspaceFile: 'Open workspace file', fileParent: 'Parent directory', openFile: 'Open local file', reopenFile: 'Choose file again', fileReload: 'Reload file', fileSave: 'Save',
  fileDirty: 'Unsaved', fileSaving: 'Saving', fileReadOnly: 'Read-only preview', fileAuthorize: 'Allow editing', fileUnavailable: 'File not open',
  fileSystem: 'On this device', fileWorkspace: 'Workspace preview', fileChoosePreview: 'Preview a local file…', filePickerUnavailable: 'This window cannot grant local file access',
  fileSize: 'File is too large', fileChanged: 'File changed', fileFormat: 'Unsupported file format', fileMismatch: 'Choose the original file',
  fileConflict: 'File changed on disk', fileBusy: 'File busy; not saved', fileReadFailed: 'Could not read file', fileWriteDenied: 'Could not write the original file',
  closeFile: 'Close unsaved note', fileDiscard: 'Discard changes', fileDiscardReload: 'Discard changes and reload',
  fileSend: 'Quote selection', fileSession: 'Session', fileSelectSession: 'Choose a session', fileSendFailed: 'Could not add to draft',
  noteEditor: 'Markdown note', noteRaw: 'Read-only Markdown source', noteUnavailable: 'Editor unavailable · read-only', noteUnsupported: 'Formatting cannot be preserved · read-only', noteEditBlocked: 'Edit not applied',
  noteCompletionPending: 'Generating completion…', noteCompletionShown: 'Suggested continuation', noteCompletionEmpty: 'No suggestion',
  noteCompletionError: 'Completion failed', noteCompletionNotConfigured: 'No completion model configured',
  noteCompletionBlocked: 'Completion is available in editable prose', noteCompletionNoContext: 'No text before the caret', noteCompletionAccept: 'Tab to accept',
  noteCompletionBusy: 'Completion busy · try again shortly', noteCompletionTimeout: 'Completion timed out', noteCompletionNoTextBudget: 'Model reached its output limit without text',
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
export function denCaptureNoteQuote(file, value, expected, read) {
  if (!expected?.opened || expected !== read()) return null
  const quote = denFileQuote(file, value)
  return quote && { quote, live: () => expected === read() }
}

export function denNoteWorkspaceMode(record, canRead, canStat, hasWorkspaceRoot) {
  if (record.boundLocalPath) return 'note' // Native grant covers only this file.
  return !canRead ? 'hidden' : canStat && hasWorkspaceRoot ? 'linked' : 'note'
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
  const btn = (label, content, onClick, disabled, options) => h('button', { type: 'button', className: 'kden-btn', title: label, 'aria-label': label, onClick, disabled, ...options }, content)

  function WorkspaceBinding({ board, visible, useSessionAccess }) {
    const source = board.file.source
    const allowed = useSessionAccess(source.sessionId, 'workspaceFiles/readBytes')
    const [activated, setActivated] = useState(visible)
    useEffect(() => { if (visible) setActivated(true) }, [visible])
    useEffect(() => {
      if (!allowed || !activated) return
      const controller = new AbortController()
      const reader = workspaceReader(source, controller.signal)
      const view = runtime.view(board)
      if (view?.getSnapshot()?.opened) return
      void runtime.bind(board, { reader })
      return () => { controller.abort(); runtime.releaseWorkspace(board.id, reader) }
    }, [allowed, activated, source.sessionId, source.path])
    return null
  }
  function LinkedNote({ source, ...props }) {
    const lease = useRef(null)
    useLayoutEffect(() => {
      const controller = new AbortController(); lease.current = controller
      return () => { controller.abort(); lease.current = null }
    }, [])
    return h(Note, { ...props,
      loadEmbed: ({ target }, signal) => lease.current && denLoadNoteRaster(workspaceFiles, source, target,
        signal ? AbortSignal.any([signal, lease.current.signal]) : lease.current.signal),
      onOpenLink: link => {
        const signal = lease.current?.signal
        if (!signal) return false
        if (link.kind === 'https') return props.onOpenLink(link)
        void denVerifyNoteLink(workspaceFiles, source, link.target, link.kind !== 'local', signal).then(target => {
          if (!target || signal.aborted) return
          const name = target.path.split('/').at(-1)
          actions.openFile({ name, type: denFileType(name), source: target })
        }).catch(() => {})
        return true
      },
    })
  }
  function WorkspaceNote({ source, useSessionAccess, ...props }) {
    const canRead = useSessionAccess(source.sessionId, 'workspaceFiles/readBytes')
    const canStat = useSessionAccess(source.sessionId, 'workspaceFiles/stat')
    // Revoke the note projection and any cached embeds before the reader's
    // passive cleanup. A separately picked original grants only its own bytes.
    const mode = denNoteWorkspaceMode(props.record, canRead, canStat, workspaceFiles && source.root)
    if (mode === 'hidden') return h('div', { className: 'kden-file-placeholder' }, props.t('fileUnavailable'))
    return mode === 'linked'
      ? h(LinkedNote, { key: JSON.stringify([source.sessionId, source.path, source.root]), source, ...props }) : h(Note, props)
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
    const current = transient.id === sheetId ? transient : { id: sheetId }
    if (current !== transient) setTransient(current)
    const { selection, failure, noteState, destination = '', choosing = false } = current
    const liveNote = noteState?.read === readCurrent && noteState.live() ? noteState : null
    const share = current.share?.live() && (board.file.type !== 'note' || liveNote) ? current.share : null
    // A raw preview cannot edit. A draft already owned by the file runtime
    // still needs its normal save/re-authorization actions after an editor error.
    const canWriteNote = () => {
      const latest = readCurrent()
      return latest === record && liveNote?.live() && latest.dirty && !latest.readOnly && !latest.conflict
    }
    const setField = (key, value) => setTransient(old => old.id === sheetId && old[key] !== value ? { ...old, [key]: value } : old)
    const setSelection = (value, expected) => setField('selection', value && denCaptureNoteQuote(board.file, value, expected, readCurrent))
    const setShare = value => setField('share', value)
    const setFailure = value => setField('failure', value)
    const setDestination = value => setField('destination', value)
    const setChoosing = value => setField('choosing', value)
    const onNoteState = state => setTransient(old => old.id === sheetId
      ? { ...old, noteState: state && { ...state, read: readCurrent }, selection: null, share: null } : old)
    const boardPicker = useRef(null)
    const reopenButton = useRef(null), restorePickerFocus = useRef(false)
    useLayoutEffect(() => () => {
      boardPicker.current?.abort()
      boardPicker.current = null
      restorePickerFocus.current = false
    }, [sheetId])
    const ids = useSyncExternalStore(quoteRouter.available.subscribe, quoteRouter.available.getSnapshot)
    const catalog = useSyncExternalStore(fn => sessionList.subscribe(fn), () => sessionList.getSnapshot())
    const selectable = ids.filter(id => catalog.byId?.[id])
    const quote = liveNote && selection?.live() ? selection : null
    const cancelPicker = () => { boardPicker.current?.abort(); boardPicker.current = null; restorePickerFocus.current = true; setChoosing(false) }
    const choose = async (editOriginal = false) => {
      if (boardPicker.current) return
      const expected = readCurrent()
      const pending = new AbortController(); boardPicker.current = pending; setChoosing(true); setFailure(null)
      try {
        const grant = await chooseLocalFile(input.current, { signal: pending.signal, type: board.file.type, editOriginal })
        if (pending.signal.aborted || expected !== readCurrent() || (editOriginal && !liveNote?.live())) { void grant?.release?.(); return }
        if (!grant) { restorePickerFocus.current = true; return }
        // The selection is committed. Stop advertising picker cancellation while reading it.
        setChoosing(false)
        if (!denMatchesPickedDocument(board.file, grant)) { void grant.release?.(); setFailure('fileMismatch'); return }
        // Once selected, the transaction belongs to this exact Sheet; changing
        // the visible Sheet while the read is pending must not redirect it.
        const ok = await actions.rebindPickedFile(ownerBoardId, sheetId, grant, editOriginal)
        if (!ok && !pending.signal.aborted) setFailure(runtime.view(board)?.getSnapshot()?.error ?? 'fileReadFailed')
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
    useEffect(() => { setSelection(null); setShare(null) }, [record.bytes, record.opened])
    useEffect(() => {
      const node = shareDialog.current
      if (!share || !node) return
      try { node.showModal() } catch { setShare(null) }
      return () => { if (node.open) node.close() }
    }, [share])
    const offer = (value = quote) => {
      if (!value?.live() || !selectable.length || (board.file.type === 'note' && !liveNote?.live())) return
      setFailure(null)
      setDestination(selectable.includes(actions.hostSelected()) ? actions.hostSelected() : selectable[0])
      setShare(value)
    }
    const send = event => {
      event.preventDefault()
      if (!share?.live() || (board.file.type === 'note' && !liveNote?.live()) || !selectable.includes(destination) || !quoteRouter.insert(destination, share.quote)) { setFailure('fileSendFailed'); return }
      setShare(null); setFailure(null); actions.routeSession(destination)
    }
    const port = useMemo(() => denNoteDocumentPort(runtime, sheetId, readCurrent), [sheetId, readCurrent])
    const registerCommands = useMemo(() => denSheetCommandRegistration(noteCommands, sheetId), [sheetId])
    const noteProps = { ...port, record, t, visible, showStatus: false, onState: onNoteState, onSelection: setSelection,
      ...denNotePreferenceProps(board.file, prefs),
      notePositions, registerCommands, maxBytes: DEN_NOTE_LIMIT, onLimit: () => setFailure('fileSize'), onBlocked: () => setFailure('noteEditBlocked'),
      onOpenLink: link => link.kind === 'https' && /^https?:\/\//iu.test(link.target) && Boolean(actions.openWeb(link.target)),
      onChange: (text, expected) => { const ok = port.onChange(text, expected); if (ok) setFailure(null); return ok },
    }
    const openedNote = record.opened && record.type === 'note'
    const savedOriginal = nativeDocument && board.file.path
    const openSavedOriginal = () => {
      const document = nativeDocument?.restore(board.file)
      if (document) { setFailure(null); void runtime.bind(board, document) }
    }
    const error = record.error || failure || liveNote?.reason
    const status = error || (record.saving ? 'fileSaving' : record.dirty ? 'fileDirty' : record.loading || (openedNote && !liveNote) ? 'loading' : openedNote && record.readOnly ? 'fileReadOnly' : null)
    const controls = h('div', { className: 'kden-file-head-actions' },
      status ? h('span', { role: error ? 'alert' : 'status', className: 'kden-file-head-status' + (error ? ' kden-file-head-error' : ''), title: t(status) }, t(status)) : null,
      choosing && record.opened ? btn(t('cancel'), t('cancel'), cancelPicker) : null,
      savedOriginal && record.opened && record.recoveryPending
        ? btn(t('fileReload'), t('fileReload'), openSavedOriginal, record.loading, { ref: reopenButton }) : null,
      !board.file.path && liveNote && (liveNote.mode === 'editor' || record.dirty) && record.readOnly
        ? record.canAuthorize ? btn(t('fileAuthorize'), t('fileAuthorize'), () => { if (liveNote.live()) void runtime.authorize(board.id) }, record.loading)
          : nativeDocument ? btn(t('fileEditLocal'), t('fileEditLocal'), () => { if (liveNote.live()) void choose(true) }, record.loading || choosing,
            { ref: reopenButton }) : null : null,
      liveNote && !record.readOnly && record.dirty && !record.saving && !record.conflict
        && (liveNote.mode === 'raw' || !record.writeReady || record.error === 'fileWriteDenied' || record.error === 'fileBusy')
        ? btn(t('fileSave'), t('fileSave'), () => { if (canWriteNote()) void runtime.save(board.id) }) : null,
      record.conflict && record.dirty && !record.recoveryPending && !record.loading ? btn(t('fileDiscardReload'), '↻', () => actions.openBoardDialog('reloadFile', ownerBoardId, sheetId), record.saving) : null,
      record.type === 'note' && record.opened ? btn(t('fileSend'), '❝', () => offer(), !quote || !selectable.length,
        { onMouseDown: event => { if (event.button === 0) event.preventDefault() } }) : null,
      h('input', { ref: input, hidden: true, type: 'file', accept: board.file.type === 'pdf' ? '.pdf,application/pdf' : '.md,.markdown' }))
    const body = h('div', { className: 'kden-file-body' }, h('style', null, DEN_FILE_STYLE),
      workspaceReader && board.file.source && typeof useSessionAccess === 'function' ? h(WorkspaceBinding, { key: 'reader:' + sheetId, board, visible, useSessionAccess }) : null,
      !record.opened ? h('div', { className: 'kden-file-placeholder' }, choosing ? btn(t('cancel'), t('cancel'), cancelPicker)
        : record.loading ? h('span', { role: 'status' }, t('loading'))
           : board.file.source || board.file.documentId || (board.file.path && !nativeDocument) ? t('fileUnavailable')
             : h('button', { ref: reopenButton, type: 'button', className: 'kden-btn',
               onClick: savedOriginal ? openSavedOriginal : () => void choose() }, t(savedOriginal ? 'fileReload' : 'reopenFile') + ' · ' + board.file.name))
        : record.type === 'pdf' ? h(Pdf, { key: board.id, record: { ...record, page: board.file.page, zoom: board.file.zoom }, visible, t,
          onPosition: position => actions.updateFilePosition(ownerBoardId, position, sheetId), onReload: () => record.refreshable ? runtime.reload(board.id) : savedOriginal ? openSavedOriginal() : choose(),
          onSelection: value => offer(denCaptureNoteQuote(board.file, value, record, readCurrent)) })
         : board.file.source && typeof useSessionAccess === 'function'
           ? h(WorkspaceNote, { key: sheetId, ...noteProps, source: { ...board.file.source, root: catalog.byId?.[board.file.source.sessionId]?.cwd }, useSessionAccess })
           : !board.file.source || record.boundLocalPath ? h(Note, { key: sheetId, ...noteProps })
             : h('div', { className: 'kden-file-placeholder' }, t('fileUnavailable')),
      share ? h('dialog', { ref: shareDialog, className: 'kden-dialog', role: 'dialog', 'aria-modal': true, 'aria-label': t('fileSend'),
        onCancel: event => { event.preventDefault(); setShare(null) } },
        h('h2', null, t('fileSend')), h('form', { onSubmit: send },
          h('label', null, t('fileSession'), h('select', { value: destination, onChange: event => setDestination(event.target.value) },
            selectable.map(id => h('option', { key: id, value: id }, catalog.byId[id]?.displayTitle || catalog.byId[id]?.title || t('untitled'))))),
          failure ? h('span', { role: 'alert' }, t(failure)) : null,
          h('div', { className: 'kden-dialog-actions' }, btn(t('cancel'), t('cancel'), () => setShare(null)),
            h('button', { type: 'submit', disabled: !selectable.includes(destination), className: 'kden-btn kden-primary' }, t('fileSend'))))) : null)
    return render({ controls, body })
  }
}
