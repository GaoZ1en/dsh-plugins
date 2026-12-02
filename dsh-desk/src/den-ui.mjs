import { createDenDirectoryView, DEN_DIRECTORY_STYLE } from './den-directory-view.mjs'
import { denInlineToolsOwner, observeDenTools } from './den-tools.mjs'
import { observeDenRailViewport } from './den-rail.mjs'

export const DEN_ZH = {
  desk: '桌面', defaultDesk: '桌面', addDesk: '新建桌面', renameDesk: '重命名桌面', deleteDesk: '删除桌面', destination: '移至桌面',
  name: '名称', save: '保存', cancel: '取消', addBoard: '新建栏', closeBoard: '关闭栏', narrow: '缩窄栏', widen: '加宽栏',
  sheetPicker: '切换页签', sheetMenu: '页签操作', addWebSheet: '添加网页…', addFileSheet: '添加文件…', closeFileSheet: '关闭当前文件', closeFileGroup: '关闭含未保存笔记的栏',
  previous: '上一栏', next: '下一栏', moveBoard: '移动栏', pin: '固定', unpin: '取消固定', togglePin: '固定／取消固定当前栏',
  sidebar: '左侧栏', strip: '栏', width: '栏宽', tools: '工具', preset: '预设', sessionMore: '更多操作', subagentOne: ' 个子智能体', subagentMany: ' 个子智能体',
  session: '会话', web: '网页', terminal: '终端', untitled: '未命名会话', workspace: '工作区', newSession: '新建会话', findSession: '查找会话',
  sessionUnavailable: '会话不可用', loading: '加载中', retry: '重试', failed: '操作失败', storageFailed: '桌面布局未保存', invalidStorage: '桌面布局无效',
  retryPresets: '重新加载预设', shortcutsFailed: '快捷键配置失败', presetStandardName: '标准模式', presetPtcName: 'PTC 模式', presetMinimalName: '极简模式', presetCordisName: '创造模式',
  workspaceAttachments: '含未发送附件，无法切换工作区', defaultWorkspace: '默认工作区', addWorkspace: '添加工作区…',
  terminalUnavailable: '终端不可用', removeTerminalBoard: '仅移除栏（不结束终端）', open: '打开', address: '网址或搜索',
  'quick.title': '查找会话', 'quick.query': '搜索会话', 'quick.close': '关闭', 'quick.loading': '加载中', 'quick.empty': '没有会话',
  'quick.failed': '打开失败', 'quick.untitled': '未命名会话', 'quick.search': '查找会话', 'quick.current': '当前会话',
  'quick.noMatch': '没有匹配的会话', dropUnavailable: '暂不支持拖放附件', view: '会话视图', chat: '聊天',
}
export const DEN_EN = {
  desk: 'Desk', defaultDesk: 'Desk', addDesk: 'New desk', renameDesk: 'Rename desk', deleteDesk: 'Delete desk', destination: 'Destination desk',
  name: 'Name', save: 'Save', cancel: 'Cancel', addBoard: 'New board', closeBoard: 'Close board', narrow: 'Narrow board', widen: 'Widen board',
  sheetPicker: 'Switch sheet', sheetMenu: 'Sheet actions', addWebSheet: 'Add web page…', addFileSheet: 'Add file…', closeFileSheet: 'Close current file', closeFileGroup: 'Close board with unsaved notes',
  previous: 'Previous board', next: 'Next board', moveBoard: 'Move board', pin: 'Pin', unpin: 'Unpin', togglePin: 'Toggle pin on the focused item',
  sidebar: 'Left sidebar', strip: 'Boards', width: 'Board width', tools: 'Tools', preset: 'Preset', sessionMore: 'More actions', subagentOne: ' subagent', subagentMany: ' subagents',
  session: 'Session', web: 'Web', terminal: 'Terminal', untitled: 'Untitled session', workspace: 'Workspace', newSession: 'New session', findSession: 'Find session',
  sessionUnavailable: 'Session unavailable', loading: 'Loading', retry: 'Retry', failed: 'Operation failed', storageFailed: 'Desk layout not saved', invalidStorage: 'Invalid desk layout',
  retryPresets: 'Retry loading presets', shortcutsFailed: 'Shortcut setup failed', presetStandardName: 'Standard mode', presetPtcName: 'PTC mode', presetMinimalName: 'Minimal mode', presetCordisName: 'Creator mode',
  workspaceAttachments: 'Remove attachments first', defaultWorkspace: 'Default workspace', addWorkspace: 'Add workspace…',
  terminalUnavailable: 'Terminal unavailable', removeTerminalBoard: 'Remove board without stopping terminal', open: 'Open', address: 'Address or search',
  'quick.title': 'Find session', 'quick.query': 'Search sessions', 'quick.close': 'Close', 'quick.loading': 'Loading', 'quick.empty': 'No sessions',
  'quick.failed': 'Could not open session', 'quick.untitled': 'Untitled session', 'quick.search': 'Find sessions', 'quick.current': 'Current session',
  'quick.noMatch': 'No matching sessions', dropUnavailable: 'File drop unavailable', view: 'Session view', chat: 'Chat',
}

const DEN_STYLE = `
.kden{width:100%;height:100%;flex:1;min-width:0;min-height:0;display:flex;flex-direction:column;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;position:relative;container-type:inline-size}
.kden-top{box-sizing:border-box;display:flex;flex:0 0 47px;min-width:0;align-items:center;gap:10px;padding:0 14px;padding-inline-start:max(14px,var(--dsh-frame-leading-clearance,0px));border-bottom:1px solid var(--dsw-alias-border-l1);user-select:none;-webkit-app-region:drag}
.kden-top-group{display:flex;align-items:center;gap:3px;min-width:0;-webkit-app-region:no-drag}
.kden-top-fill{flex:1;min-width:4px;-webkit-app-region:drag}
.kden-desk-add{flex:none}
[data-platform=darwin] [data-sidebar-collapsed] .kden-sidebar-control{display:none}
.kden-btn,.kden-select,.kden-dialog input{box-sizing:border-box;min-height:30px;border:1px solid transparent;border-radius:7px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px}
.kden-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-width:30px;padding:2px 6px;cursor:pointer;white-space:nowrap}
.kden-btn:not(:disabled):hover,.kden-btn[aria-pressed=true],.kden-btn[aria-expanded=true]{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.kden-btn:disabled{opacity:.42;cursor:default}
.kden-btn:focus-visible,.kden-select:focus-visible,.kden-resize:focus-visible,.kden-strip:focus-visible,.kden-dialog input:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}
.kden-select,.kden-dialog input{background:var(--dsw-alias-bg-layer-1);border-color:var(--dsw-alias-border-l1);padding:3px 8px;max-width:100%}
.kden-tablist{min-width:0;display:flex;align-items:center;gap:3px;overflow:auto hidden;scrollbar-width:none}
.kden-tablist::-webkit-scrollbar{display:none}
.kden-tablist .kden-btn{position:relative;min-height:29px;min-width:0;flex:0 0 auto;text-overflow:ellipsis;overflow:hidden;display:block;padding-inline:10px}
.kden-desk-tabs .kden-btn{max-width:150px;cursor:grab;touch-action:pan-y}
.kden-desk-tabs[data-den-rail-dragging] .kden-btn{cursor:grabbing}
.kden-desk-tabs .kden-btn[data-den-rail-source]{opacity:.58}
.kden-desk-tabs .kden-btn[data-den-rail-drop=before]{box-shadow:inset 2px 0 var(--dsw-alias-brand-primary)}
.kden-desk-tabs .kden-btn[data-den-rail-drop=after]{box-shadow:inset -2px 0 var(--dsw-alias-brand-primary)}
.kden-desk-tabs .kden-btn[aria-selected=true]{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font-weight:600}
.kden-view-tabs{flex:none;min-height:33px;padding-inline:10px;border-bottom:1px solid var(--dsw-alias-border-l1)}
.kden-view-tabs .kden-btn{min-height:31px;border-radius:5px 5px 0 0}
.kden-view-tabs .kden-btn[aria-selected=true]{color:var(--dsw-alias-label-primary);font-weight:600;box-shadow:inset 0 -2px var(--dsw-alias-brand-primary)}
.kden-pin{color:var(--dsw-alias-brand-primary);display:inline-flex;align-items:center;font-size:12px}
.kden-primary{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font-weight:600;padding-inline:10px}
.kden-primary:not(:disabled):hover{background:var(--dsw-alias-interactive-bg-hover-solid,var(--dsw-alias-interactive-bg-hover))}
.kden-strip{position:relative;isolation:isolate;display:flex;gap:12px;overflow-x:auto;overflow-y:hidden;overscroll-behavior-x:contain;scrollbar-width:thin;flex:1;min-height:0;padding-block:12px 10px}
.kden-strip::before,.kden-strip::after{content:'';flex:none;pointer-events:none}.kden-strip::before{width:0;order:-1}.kden-strip::after{order:2147483647;width:0}
.kden-board{box-sizing:border-box;flex:0 0 var(--kden-board-w);display:flex;flex-direction:column;min-height:0;min-width:0;position:relative;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-base)}
.kden-board[data-den-file-hover]{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}
.kden-board[hidden]{display:none}.kden-board[data-current=true]{border-color:var(--dsw-alias-border-l2)}
.kden-board-head{height:37px;flex:none;display:flex;align-items:center;gap:3px;min-width:0;padding:0 7px 0 9px;border-radius:11px 11px 0 0;border-bottom:1px solid var(--dsw-alias-border-l1)}
.kden-board-kind{display:grid;place-items:center;flex:0 0 22px;color:var(--dsw-alias-label-tertiary)}
.kden-board[data-current=true] .kden-board-kind{color:var(--dsw-alias-brand-primary)}
.kden-board-title{flex:1;overflow:hidden;text-overflow:ellipsis;min-width:0;display:block;text-align:left;font-weight:600;color:var(--dsw-alias-label-primary);padding-inline-start:2px}
.kden-head-animations{display:flex;align-items:center;gap:3px;min-inline-size:0;max-inline-size:min(26%,174px);position:relative;-webkit-app-region:no-drag}
.kden-head-animations:empty{display:none}
.kden-board-body{flex:1;min-height:0;min-width:0;position:relative;display:flex;flex-direction:column;overflow:hidden;border-radius:0 0 11px 11px}
.kden-board-body>[data-conversation-content]{flex:1;min-height:0}
.kden-head-tools{display:flex;align-items:center;gap:2px;min-width:0;color:var(--dsw-alias-label-secondary)}
.kden-board-head:has(.kden-sheet-control){container-type:inline-size}
.kden-head-tools .kden-sheet-picker{font-size:12px;flex:none;min-width:48px;width:clamp(48px,21cqi,112px);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.kden-sheet-control{font-size:12px;-webkit-app-region:no-drag}
.kden-file-head-target{display:contents}
.kden-board-web-body{display:flex;flex:1;min-width:0;min-height:0}
.kden-board-web-body[hidden]{display:none}
.kden-strip{reading-flow:flex-visual}
.kden-board-title{cursor:grab;touch-action:pan-y;user-select:none}
.kden-strip[data-den-rail-dragging]{cursor:grabbing}
.kden-strip[data-den-rail-dragging] .kden-board-title{cursor:grabbing}
.kden-board[data-den-rail-source] .kden-board-head{background:var(--dsw-alias-interactive-bg-hover)}
.kden-board[data-den-rail-drop]::after{content:'';position:absolute;top:6px;bottom:6px;width:2px;background:var(--dsw-alias-brand-primary);border-radius:1px;pointer-events:none;z-index:3}
.kden-board[data-den-rail-drop=before]::after{left:-7px}
.kden-board[data-den-rail-drop=after]::after{right:-7px}
.kden-conversation-layer{position:relative;display:flex;flex:1 1 0;flex-direction:column;min-width:0;min-height:0}
.kden-conversation-layer>[data-conversation-content]{flex:1;min-height:0}
.kden-session-overlay{position:absolute;top:0;left:0;width:0;height:50%;overflow:clip;contain:paint;z-index:1;pointer-events:none}
.kden-board-meta{max-width:min(56%,280px);display:flex;align-items:center;gap:9px;min-width:0;font-size:11px;color:var(--dsw-alias-label-secondary);white-space:nowrap}
.kden-board-meta span{display:block;min-width:0;overflow:hidden;text-overflow:ellipsis}
/* The setup row already names the preset while the blank Chat is displayed. */
.kden-board:has(.kden-conversation-layer:not([inert]) .kden-blank-controls) .kden-preset-name{display:none}
/* Match the native InputBar's padded root and centered card. The percentage
   in the embedded card's max-width resolves against the padded content box. */
.kden-blank-controls-inset{box-sizing:border-box;min-inline-size:0;padding-inline:var(--dsh-composer-side-clearance, 8px)}
.kden-blank-controls{display:flex;align-items:center;gap:4px;min-width:0;inline-size:100%;max-inline-size:var(--dsh-composer-card-max-width, 952px);margin-inline:auto}
.kden-blank-controls > .kden-btn{justify-content:flex-start;min-width:0;max-width:50%;white-space:nowrap}
.kden-blank-controls > .kden-btn:disabled{opacity:1;color:var(--dsw-alias-label-tertiary)}
.kden-blank-controls > .kden-btn[aria-disabled=true]{opacity:.6;cursor:default}
.kden-blank-controls > .kden-btn svg{flex:none}
.kden-blank-controls > .kden-btn span{overflow:hidden;text-overflow:ellipsis}
.kden-menu:not(.kden-choice-menu) .kden-btn[aria-checked=true]{color:var(--dsw-alias-label-primary);font-weight:600}
.kden-resize{position:absolute;z-index:2;top:29px;bottom:8px;right:-6px;width:8px;cursor:col-resize;touch-action:none;border-radius:5px}
.kden-resize:hover,.kden-resize:focus-visible{background:var(--dsw-alias-border-l2)}
.kden-empty{display:flex;align-items:center;justify-content:center;gap:8px;align-self:stretch;min-width:0;flex:1;color:var(--dsw-alias-label-secondary);font-size:13px}
.kden-status{color:var(--dsw-alias-state-error-primary);font-size:12px;white-space:nowrap;max-width:150px;overflow:hidden;text-overflow:ellipsis}
.kden-menu,.kden-dialog{box-sizing:border-box;border:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-overlay);font:inherit;box-shadow:0 14px 40px -20px var(--dsw-static-neutral-850)}
.kden-menu{inset:auto;position:fixed;margin:0;width:min(158px,calc(100vw - 16px));max-height:calc(100dvh - 16px);overflow:auto;padding:4px;border-radius:8px;-webkit-app-region:no-drag}
.kden-menu .kden-btn{display:block;text-align:start;width:100%;min-width:0;min-height:28px;overflow:hidden;text-overflow:ellipsis;padding-inline:8px}
.kden-menu.kden-choice-menu{width:max-content;min-width:min(144px,calc(100vw - 24px));max-width:min(360px,calc(100vw - 24px));overflow-x:hidden;padding:4px;border:0;border-radius:var(--dsw-radius-lg, 14px);--dsw-elevation-stroke-color:var(--dsw-alias-border-l1);box-shadow:var(--dsw-elevation-prominent)}
.kden-choice-menu .kden-btn{display:grid;grid-template-columns:minmax(0,1fr) 14px;align-items:center;gap:6px;min-height:34px;padding:6px 8px;font-size:13px;line-height:20px;color:var(--dsw-alias-label-primary);border-radius:var(--dsw-radius-md, 8px)}
.kden-choice-menu .kden-choice-menu-label{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.kden-choice-menu .kden-choice-menu-check{display:grid;place-items:center}
.kden-choice-menu .kden-btn[data-choice-divider]{margin-block-start:4px;border-block-start:1px solid var(--dsw-alias-border-l2);border-start-start-radius:0;border-start-end-radius:0}
.kden-choice-menu .kden-choice-menu-icon,.kden-choice-menu .kden-choice-menu-main{display:flex;align-items:center;gap:7px;min-width:0}
.kden-menu:not(:has(.kden-btn:hover)) .kden-btn:focus-visible{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.kden-menu .kden-danger,.kden-dialog .kden-danger{color:var(--dsw-alias-state-error-primary)}
.kden-dialog{max-width:min(430px,calc(100vw - 28px));width:100%;padding:20px;border-radius:16px}
.kden-dialog::backdrop{background:var(--dsw-alias-bg-base);opacity:.4}
.kden-dialog h2{font-size:16px;font-weight:650;margin:0 0 16px}
.kden-dialog form,.kden-dialog label{display:grid;gap:12px}.kden-dialog label{font-size:12px;color:var(--dsw-alias-label-secondary)}.kden-dialog-input{width:100%;min-width:0}.kden-dialog input,.kden-dialog select{height:34px;color:var(--dsw-alias-label-primary)}
.kden-dialog-actions{display:flex;align-items:center;justify-content:flex-end;gap:6px}.kden-dialog-modes{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:3px;margin-bottom:15px;padding:3px;border-radius:9px;background:var(--dsw-alias-bg-layer-1)}
.kden-dialog-modes .kden-btn[aria-pressed=true]{background:var(--dsw-alias-bg-layer-2)}
.kden-workspace-line{display:flex;align-items:center;gap:3px}.kden-workspace-line select{flex:1}
@container (max-width:650px){.kden-top{gap:4px;padding-inline-end:7px}.kden-status{max-width:70px}.kden-desk-tabs .kden-btn{max-width:106px}}
@container (max-width:460px){.kden-top-group{gap:0}.kden-desk-tabs .kden-btn{padding-inline:6px}}
`

export function createDenSignalHook({ useCallback, useSyncExternalStore }) {
  return function useDenSignal(signal) {
    // Host observables may be class instances. React must call our closures,
    // not extract methods that depend on the observable as their receiver.
    const subscribe = useCallback(listener => signal.subscribe(listener), [signal])
    const read = useCallback(() => signal.getSnapshot(), [signal])
    return useSyncExternalStore(subscribe, read, read)
  }
}

export function denTabTarget(event, index, count) {
  if (!Number.isInteger(index) || index < 0 || index >= count || event.defaultPrevented || event.isComposing
      || event.nativeEvent?.isComposing || event.keyCode === 229 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return null
  switch (event.key) {
    case 'ArrowLeft': return (index + count - 1) % count
    case 'ArrowRight': return (index + 1) % count
    case 'Home': return 0
    case 'End': return count - 1
    default: return null
  }
}

export function denDeskReorderTarget(event, index, count) {
  if (!Number.isInteger(index) || index < 0 || index >= count || !event.shiftKey || event.defaultPrevented || event.isComposing
    || event.nativeEvent?.isComposing || event.keyCode === 229 || event.metaKey || event.ctrlKey || event.altKey) return null
  const next = event.key === 'ArrowLeft' ? index - 1 : event.key === 'ArrowRight' ? index + 1 : -1
  return next >= 0 && next < count ? next : null
}

export function denDeskContextKey(event) {
  if (event.defaultPrevented || event.isComposing || event.nativeEvent?.isComposing || event.keyCode === 229
    || event.metaKey || event.ctrlKey || event.altKey) return false
  return event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey === true)
}

export function denDeskContextItems(items, id, t, openDialog) {
  if (!items.some(item => item.id === id)) return []
  return (items.length > 1 ? ['renameDesk', 'deleteDesk'] : ['renameDesk'])
    .map(kind => ({ key: kind, label: t(kind), run: () => openDialog(kind, id) }))
}

export function denCompactMenuPosition(anchor, box, viewport) {
  const margin = 8, gap = 5
  const clamp = (start, limit) => Math.max(margin, Math.min(start, limit - margin))
  const below = anchor.bottom + gap
  const above = anchor.top - gap - box.height
  const y = below + box.height > viewport.height - margin && above >= margin ? above : below
  return { left: clamp(anchor.left, viewport.width - box.width), top: clamp(y, viewport.height - box.height) }
}

// Stage follows the rail's visible slice, not the full board when it is panned offscreen.
export function denOverlaySpan(body, railLeft, railWidth) {
  const left = Math.max(body.left, railLeft)
  const right = Math.min(body.right, railLeft + railWidth)
  return right > left ? { left: left - body.left, width: right - left } : { left: 0, width: 0 }
}

export function createDenUI(React, deps) {
  const { createElement: h, useState, useEffect, useLayoutEffect, useRef, memo, Component } = React
  const { store, actions, workspaceOrder, WebBoard, TerminalBody, refreshGeometry, sessionList, workspaceList, retainSession, createPortal, rightbar, toggleSidebar, locale } = deps
  const useSignal = createDenSignalHook(React)
  const rightbarSession = rightbar?.mounted ?? { getSnapshot: () => undefined, subscribe: () => () => {} }
  const launcherFocus = { restoring: false }
  const noteCommands = new Map()
  const FileView = deps.fileRuntime ? createDenFileView(React, { runtime: deps.fileRuntime, quoteRouter: deps.fileQuotes,
    sessionList, actions, Note: deps.Note, Pdf: deps.Pdf, workspaceFiles: deps.workspaceFiles, workspaceReader: deps.workspaceReader,
    nativeDocument: deps.nativeDocument, chooseLocalFile: deps.chooseLocalFile, snippetPrefs: deps.snippetPrefs, notePositions: deps.notePositions, noteCommands }) : null
  const NoteSettings = deps.snippetPrefs ? createDenNoteSettingsView(React, { prefs: deps.snippetPrefs, actions, noteCommands,
    importProfile: denImportObsidianLatexSuite, readProfile: denReadNoteProfile }) : null
  const openSnippetSettings = NoteSettings ? () => {
    const sheet = denActiveFileSheet(denActive(store.getSnapshot()).board)
    actions.openBoardDialog('noteSnippets', sheet?.file.type === 'note' ? sheet.id : undefined)
    return true
  } : undefined
  const DirectoryView = deps.listDirectory ? createDenDirectoryView(React) : null
  const Launcher = createDenLauncherView(React, { actions, sessionList, workspaceList, workspaceOrder,
    terminalAvailable: Boolean(TerminalBody), resolveWeb: deps.resolveWeb, focusFence: launcherFocus, openFilePicker: deps.pickFile, openSnippetSettings })
  const icon = (d, size = 15) => h('svg', { width: size, height: size, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.35, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }, h('path', { d }))
  const icons = { left: 'M10 3 5 8l5 5', right: 'm6 3 5 5-5 5', plus: 'M8 3v10M3 8h10', close: 'm4 4 8 8m0-8-8 8',
    search: 'M10.5 6.5a4 4 0 1 1-8 0 4 4 0 1 1 8 0Zm-1 3 4 4', sidebar: 'M2 3h12v10H2zm4 0v10', more: 'M4 8h.1M8 8h.1M12 8h.1',
    desk: 'M2 3.5h12v7H2zm4 9h4m-2-2v2', file: 'M4 2.5h5l3 3v8H4zm5 0v3h3', session: 'M3 3.5h10v7H7l-3 2v-2H3z', web: 'M2.5 4h11v8h-11zm0 2.5h11M4 5.3h.1', terminal: 'M2.5 3.5h11v9h-11zM5 6l2 2-2 2m3 0h3',
    folder: 'M2 4.5h4l1.5 1.5H14v6.5H2z', preset: 'M8 2.5 13 5.3v5.4L8 13.5l-5-2.8V5.3zM5.5 8h5M8 5.5v5', down: 'm4 6 4 4 4-4' }
  const button = (text, label, run, opts = {}) => h('button', { type: 'button', className: 'kden-btn', title: label, 'aria-label': label, onClick: run, ...opts }, text)
  const glyph = (key, label, run, opts) => button(icon(icons[key]), label, run, opts)

  class PaneBoundary extends Component {
    state = { failed: false }
    static getDerivedStateFromError() { return { failed: true } }
    componentDidCatch(error) {
      console.error(this.props.onFailure ? 'koishi-desk: Desk dialog failed' : 'koishi-desk: Desk board failed', error)
      this.props.onFailure?.()
    }
    render() {
      if (this.state.failed) return this.props.onFailure ? null : h('div', { className: 'kden-empty', role: 'alert' }, this.props.t('failed'),
        button(this.props.t('retry'), this.props.t('retry'), () => this.setState({ failed: false })))
      return this.props.children
    }
  }

  function Tabs({ variant, label, items, selected, onSelect, onContext, menuId, contextId }) {
    const ref = useRef(null)
    const restoreFocus = useRef(null)
    const reorder = (id, index, keyboard = false) => {
      const focused = ref.current?.ownerDocument.activeElement
      if (focused?.dataset.denDeskTab === id) restoreFocus.current = { tab: focused, keyboard }
      if (!store.reorderDesk(id, index)) { restoreFocus.current = null; actions.reportError() }
    }
    const rail = React.useMemo(() => variant === 'desk' ? createDenRail({
      getRail: () => ref.current,
      getBoards: () => Array.from(ref.current?.children ?? [], node => ({ id: node.dataset.denDeskTab, node })),
      onReorder: reorder,
    }) : null, [variant])
    const revealTab = tab => {
      const row = ref.current
      if (!row || !tab) return
      const base = row.getBoundingClientRect(), next = tab.getBoundingClientRect()
      if (next.left < base.left) row.scrollLeft += next.left - base.left
      if (next.right > base.right) row.scrollLeft += next.right - base.right
    }
    useLayoutEffect(() => () => rail?.cancel(), [rail])
    useLayoutEffect(() => {
      const last = restoreFocus.current
      restoreFocus.current = null
      if (last?.tab.isConnected) {
        const { tab } = last
        if (tab.ownerDocument.activeElement === tab.ownerDocument.body) tab.focus({ preventScroll: true })
        if (last.keyboard) revealTab(tab)
      }
      rail?.layout()
    })
    useLayoutEffect(() => { revealTab(ref.current?.querySelector('[aria-selected=true]')) }, [selected])
    return h('div', { ref, role: 'tablist', 'aria-label': label, className: 'kden-tablist kden-' + variant + '-tabs' },
      items.map((item, index) => {
        const gesture = rail?.handleTitle(item.id)
        const context = (event, keyboard) => {
          if (!onContext || event.defaultPrevented) return
          event.preventDefault()
          event.stopPropagation()
          rail?.cancel()
          const trigger = event.currentTarget
          const rect = trigger.getBoundingClientRect()
          const point = keyboard || (!event.clientX && !event.clientY) ? null : { x: event.clientX - rect.left, y: event.clientY - rect.top }
          onContext(item.id, trigger, point)
        }
        return button(item.label, item.label, event => {
          if (onContext && event.detail !== 0 && (event.ctrlKey || event.button !== 0)) return
          onSelect(item.id)
        }, {
          ...gesture, key: item.id, role: 'tab', 'aria-selected': item.id === selected, tabIndex: item.id === selected ? 0 : -1,
          'data-den-desk-tab': rail ? item.id : undefined, draggable: rail ? false : undefined,
          'aria-haspopup': onContext ? 'menu' : undefined, 'aria-expanded': onContext ? item.id === contextId : undefined,
          'aria-controls': item.id === contextId ? menuId : undefined,
          'aria-keyshortcuts': onContext ? 'Shift+F10 ContextMenu Shift+ArrowLeft Shift+ArrowRight' : undefined,
          onContextMenu: onContext ? event => context(event, false) : undefined,
          onKeyDown: event => {
            gesture?.onKeyDown(event)
            if (onContext && denDeskContextKey(event)) { context(event, true); return }
            if (rail?.isDragging()) return
            const newIndex = rail ? denDeskReorderTarget(event, index, items.length) : null
            if (newIndex !== null) {
              event.preventDefault(); event.stopPropagation()
              reorder(item.id, newIndex, true)
              return
            }
            const target = denTabTarget(event, index, items.length)
            if (target === null) return
            event.preventDefault()
            ref.current?.children[target]?.focus({ preventScroll: true })
            onSelect(items[target].id)
          },
        })
      }))
  }

  function DeskContextMenu({ id, label, items, request, dismiss, variant }) {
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

  function DeskTabs({ desks, selected, t }) {
    const menuId = React.useId()
    const [request, setRequest] = useState(null)
    const desk = desks.find(item => item.id === request?.deskId)
    return h(React.Fragment, null,
      h(Tabs, { variant: 'desk', label: t('desk'), selected, items: desks.map(({ id, name }) => ({ id, label: name })), onSelect: actions.openDesk,
        menuId, contextId: desk?.id, onContext: (deskId, trigger, point) => setRequest({ deskId, trigger, point }) }),
      // DSH counts every [role=menu] as a modal, even a closed popover.
      // Only mount the semantic menu while a real Desk menu was requested.
      desk && request ? h(DeskContextMenu, { id: menuId, label: t('desk') + ' · ' + desk.name, request,
        dismiss: () => setRequest(null), items: denDeskContextItems(desks, desk.id, t, actions.openBoardDialog) }) : null)
  }

  const webSheetLabel = (sheet, tabs, t) => tabs?.get(denSheetCoreId(sheet))?.title || sheet?.title || t('denWebNew')

  function SheetControls({ board, fileSheet, webTabs, visible, t }) {
    const menuId = React.useId()
    const [request, setRequest] = useState(null)
    const pages = board.kind === 'web' ? board.sheets : []
    const files = denFileSheets(board)
    const page = pages.find(item => item.id === board.sheetId)
    const mixed = pages.length > 0 && files.length > 0
    const entries = [
      ...pages.map(item => ({ id: item.id, key: `web:${item.id}`, name: webSheetLabel(item, webTabs, t), type: t('web') })),
      ...files.map(item => ({ id: item.id, key: `file:${item.id}`, name: item.file.name, type: item.file.type === 'pdf' ? 'PDF' : 'Markdown' })),
    ]
    const activeKey = fileSheet ? `file:${fileSheet.id}` : `web:${page?.id}`
    const activeEntry = entries.find(item => item.key === activeKey)
    const totals = new Map(), ordinals = new Map()
    const labelOf = item => mixed ? `${item.name} · ${item.type}` : item.name
    for (const item of entries) {
      const label = labelOf(item)
      totals.set(label, (totals.get(label) ?? 0) + 1)
    }
    const options = entries.map(item => {
      const label = labelOf(item), ordinal = (ordinals.get(label) ?? 0) + 1
      ordinals.set(label, ordinal)
      return h('option', { key: item.key, value: item.key }, totals.get(label) > 1 ? `${label} · ${ordinal}` : label)
    })
    const open = visible && request?.key === activeKey
    useLayoutEffect(() => { setRequest(null) }, [activeKey, visible])
    const items = [
      ...(pages.length ? [{ key: 'add-web', label: t('denWebNew'), run: () => actions.openSheet(board.id) }]
        : [{ key: 'add-web', label: t('addWebSheet'), run: () => actions.openWebEntry(board.id) }]),
      ...(FileView ? [{ key: 'add-file', label: t('addFileSheet'), run: () => actions.openFileEntry(board.id) }] : []),
      ...(fileSheet && entries.length > 1 ? [{ key: 'close-file', label: t('closeFileSheet'), run: () => actions.closeFileSheet(board.id, fileSheet.id) }]
        : !fileSheet && page ? [{ key: 'close-web', label: t('denWebClose'), disabled: Boolean(page.pinId), run: () => actions.closeSheet(board.id, page.id) }] : []),
    ]
    return h(React.Fragment, null,
      entries.length > 1 ? h('select', {
        className: 'den-web-select kden-sheet-picker kden-sheet-control',
        'aria-label': t('sheetPicker'), title: activeEntry && labelOf(activeEntry), value: activeKey,
        onChange: event => {
          const item = entries.find(entry => entry.key === event.currentTarget.value)
          if (!item) return
          if (item.key.startsWith('file:')) actions.selectFileSheet(board.id, item.id)
          else actions.selectSheet(board.id, item.id)
        },
      }, options) : null,
      h('button', { type: 'button', className: 'den-web-button kden-sheet-control', 'aria-label': t('sheetMenu'), title: t('sheetMenu'),
        'aria-haspopup': 'menu', 'aria-expanded': open, 'aria-controls': open ? menuId : undefined,
        onClick: event => setRequest(open ? null : { key: activeKey, trigger: event.currentTarget }),
      }, icon(icons.more)),
      open ? h(DeskContextMenu, { id: menuId, label: t('sheetMenu'), request, dismiss: () => setRequest(null), items }) : null)
  }

  // Reuse the host's ConversationSession, including its draft persistence,
  // without forcing every board to follow the shell's selected View.
  const BoardView = React.createContext('chat')
  const BlankDockScope = React.createContext(null)
  const codingTools = deps.codingTools ?? { getSnapshot: () => false, subscribe: () => () => {} }
  const builtInPresetNames = new Map([['standard', 'presetStandardName'], ['ptc', 'presetPtcName'], ['minimal', 'presetMinimalName'], ['cordis', 'presetCordisName']])
  function DenBoardView({ renderSlot }) { return renderSlot('conversation.session', { view: React.useContext(BoardView) }) }
  const DEN_EMBEDDED_VIEWS = { views: DenBoardView }

  // The global dock outlet also renders in other Conversation occurrences.
  // Only the exact Desk board owning this scope may contribute controls.
  function BlankSessionDock(props) {
    const pane = React.useContext(BlankDockScope)
    if (!pane || pane.sessionId !== props.sessionId || pane.view !== 'chat') return null
    return h(BlankSessionControls, { ...props, pane, key: props.sessionId })
  }

  function BlankSessionControls({ pane, sessionId, session, input, useProjection, useConversation, useRemoteAccess, useAccess, t }) {
    const workspaces = useSignal(workspaceList)
    const { phase: presetPhase, options: presets } = useSignal(deps.presets)
    const mayListPresets = useRemoteAccess('agentPresets/list')
    const maySelectPreset = useAccess('agentPresets/select')
    const showCodingTools = useSignal(codingTools)
    const canUseNativeDirectory = useRemoteAccess('directoryPicker/pick')
    const canBrowseDirectory = useRemoteAccess('directoryPicker/list')
    const canMakeDirectory = useRemoteAccess('directoryPicker/createDirectory')
    const canCreateWorkspace = useRemoteAccess('workspace/create')
    const canAddWorkspace = deps.chooseWorkspace && canCreateWorkspace && (canUseNativeDirectory || DirectoryView && canBrowseDirectory)
    const hasActiveTargets = useConversation(snapshot => snapshot?.activeTargets?.size > 0)
    const projectedPreset = useProjection('agentPreset')
    const presetId = projectedPreset === undefined ? pane.summary?.projectionValues?.agentPreset : projectedPreset
    const presetName = option => option?.name ?? (builtInPresetNames.has(option?.id) ? t(builtInPresetNames.get(option.id)) : option?.id)
    const enabled = pane.focused && pane.mainSessionId === sessionId && pane.canInteract && session.openState === 'open'
    const blank = denCanEditBlankSession(pane, sessionId, session, hasActiveTargets)
    const live = blank && enabled && (input.phase === 'plain' || input.phase === 'claimed')
    const attachments = input.attachmentIds.length > 0
    const workspace = workspaces.items.find(item => item.sessionIds.includes(sessionId))
    const canPickWorkspace = live && !attachments && workspaces.phase === 'ready'
    const options = presets.filter(option => option.broken === undefined && (showCodingTools || option.name !== undefined || (option.id !== 'ptc' && option.id !== 'minimal')))
    const loadForBlank = live && mayListPresets
    useEffect(() => { if (loadForBlank) void deps.readPresets() }, [loadForBlank, sessionId])
    const canPickPreset = loadForBlank && maySelectPreset && (presetPhase !== 'ready' || options.length > 0)
    const menuId = React.useId()
    const [request, setRequest] = useState(null)
    const [directoryRequest, setDirectoryRequest] = useState(null)
    const [busy, setBusy] = useState(false)
    const pending = useRef(false)
    const latest = useRef(null)
    const workspaceOpen = canPickWorkspace && !busy && request?.kind === 'workspace'
    const presetOpen = canPickPreset && !busy && options.length > 0 && request?.kind === 'preset'
    // A native directory flow can finish after this board lost and regained
    // focus. Retire old callbacks as well as already in-flight Desk actions.
    const eligibility = React.useMemo(() => ({ canPickWorkspace, canPickPreset }),
      [pane.boardId, sessionId, canPickWorkspace, canPickPreset, canCreateWorkspace, canUseNativeDirectory, canBrowseDirectory])
    useLayoutEffect(() => {
      const lifetime = new AbortController()
      latest.current = { eligibility, lifetime }
      return () => {
        lifetime.abort()
        if (latest.current?.lifetime === lifetime) latest.current = null
      }
    }, [eligibility])
    useLayoutEffect(() => { setRequest(null) }, [eligibility, showCodingTools])
    useLayoutEffect(() => {
      if (presetPhase === 'error') setRequest(current => current?.kind === 'preset' ? null : current)
    }, [presetPhase])

    async function pick(kind, id, adding = false) {
      const operation = latest.current
      const permitted = () => operation?.eligibility === eligibility && latest.current === operation
        && (kind === 'workspace' ? eligibility.canPickWorkspace : eligibility.canPickPreset)
      if (pending.current || !permitted() || (!adding && (kind === 'workspace' ? id === workspace?.workspaceId : id === presetId))) return
      setRequest(null)
      pending.current = true
      setBusy(true)
      const signal = operation.lifetime.signal
      try {
        if (adding) {
          if (!canAddWorkspace) return
          const added = await deps.chooseWorkspace({ guard: permitted, signal, supportsNative: canUseNativeDirectory,
            commitFallback: DirectoryView && canBrowseDirectory ? ({ signal, commit }) => new Promise(resolve => {
              if (signal.aborted) { resolve(null); return }
              const finish = result => {
                signal.removeEventListener('abort', abort)
                setDirectoryRequest(current => current === request ? null : current)
                resolve(result)
              }
              const abort = () => finish(null)
              const request = { signal, onPick: finish, onCommit: commit }
              signal.addEventListener('abort', abort, { once: true })
              setDirectoryRequest(request)
            }) : undefined })
          if (!permitted() || !added?.workspaceId || added.workspaceId === workspace?.workspaceId) return
          id = added.workspaceId
        }
        if (kind === 'workspace') await actions.switchBlankWorkspace(pane.boardId, sessionId, id, permitted)
        else await actions.selectBlankPreset(pane.boardId, sessionId, id)
      } catch { if (permitted()) actions.reportError() }
      finally {
        pending.current = false
        if (latest.current) setBusy(false)
      }
    }

    if (!blank) return null
    const chip = (kind, name, glyphName, canPick, open, hint) => {
      const label = t(kind)
      const title = name ? label + ': ' + name : label
      const waiting = kind === 'preset' && request?.kind === kind && presetPhase === 'loading'
      return button(h(React.Fragment, null, icon(icons[glyphName], 15), h('span', null, name ?? label), icon(icons.down, 12)),
        title, event => {
          if (!canPick || pending.current) return
          if (!open && !waiting && kind === 'preset') void deps.readPresets()
          setRequest(open || waiting ? null : { kind, trigger: event.currentTarget })
        }, { title: hint ?? title, className: 'kden-btn', disabled: !canPick && !hint,
          'aria-busy': waiting || undefined, onBlur: waiting ? () => setRequest(null) : undefined,
          onKeyDown: waiting ? event => { if (event.key === 'Escape') setRequest(null) } : undefined,
          'aria-disabled': (busy || !canPick && Boolean(hint)) || undefined,
          'aria-label': hint ? title + ' · ' + hint : title, 'aria-haspopup': canPick ? 'menu' : undefined,
          'aria-expanded': canPick ? open : undefined, 'aria-controls': open ? menuId : undefined })
    }
    const workspaceTitle = item => item?.title === 'default-workspace' ? t('defaultWorkspace') : item?.title
    const actualPresetName = presetId == null ? undefined : presetName(presets.find(option => option.id === presetId)) ?? pane.presetName ?? presetId
    const menuKind = workspaceOpen ? 'workspace' : presetOpen ? 'preset' : null
    let items
    if (menuKind === 'workspace') {
      const counts = new Map()
      for (const item of workspaces.items) {
        const label = workspaceTitle(item) || item.path
        counts.set(label, (counts.get(label) ?? 0) + 1)
      }
      items = workspaces.items.map(item => {
        const title = workspaceTitle(item) || item.path
        const label = counts.get(title) > 1 && item.path ? `${title} · ${item.path}` : title
        return { key: 'workspace:' + item.workspaceId, label, icon: 'folder', checked: item.workspaceId === workspace?.workspaceId,
          run: () => { void pick('workspace', item.workspaceId) } }
      })
      if (canAddWorkspace) items.push({ key: 'action:add-workspace', label: t('addWorkspace'), icon: 'plus', divider: items.length > 0,
        run: () => { void pick('workspace', undefined, true) } })
    } else if (menuKind === 'preset') {
      items = options.map(option => ({ key: option.id, label: presetName(option), icon: 'preset', checked: option.id === presetId,
        run: () => { void pick('preset', option.id) } }))
    }
    return h('div', { className: 'kden-blank-controls-inset' },
      h('div', { className: 'kden-blank-controls', 'aria-busy': busy || undefined },
        chip('workspace', workspaceTitle(workspace), 'folder', canPickWorkspace, workspaceOpen, enabled && attachments ? t('workspaceAttachments') : undefined),
        presetId != null || canPickPreset || options.length ? chip('preset',
          presetPhase === 'error' && canPickPreset ? t('retryPresets') : actualPresetName, 'preset', canPickPreset, presetOpen) : null,
        menuKind ? h(DeskContextMenu, { id: menuId, label: t(menuKind), request, variant: 'choice',
          dismiss: () => setRequest(current => current === request ? null : current), items }) : null),
      DirectoryView && directoryRequest && !directoryRequest.signal.aborted ? h(DirectoryView, {
        request: directoryRequest, t, focusFence: launcherFocus, listDirectory: deps.listDirectory, createDirectory: canMakeDirectory ? deps.createDirectory : undefined,
      }) : null)
  }


  function EmbeddedSession({ useSession, useConversation, renderFactorySlot, t, retry, pane, inputActions, sessionId, view = 'chat' }) {
    const hasActiveTargets = useConversation(snapshot => snapshot?.activeTargets?.size > 0)
    const phase = useSession(session => denSessionPhase(pane, sessionId, session, hasActiveTargets))
    const available = phase !== 'unavailable'
    useLayoutEffect(() => {
      if (!available || typeof inputActions?.insertQuote !== 'function') return
      return deps.fileQuotes?.register(sessionId, text => inputActions.insertQuote(text))
    }, [available, sessionId, inputActions])
    if (!available) return h('div', { className: 'kden-empty', role: 'alert' }, t('sessionUnavailable'),
      button(t('retry'), t('retry'), retry))
    return h(BoardView.Provider, { value: view }, h(deps.DropScope.Provider, { value: sessionId },
      h(BlankDockScope.Provider, { value: { ...pane, view } },
        renderFactorySlot('conversation.content', { variant: 'embedded', phase, hero: false }, {
          slots: DEN_EMBEDDED_VIEWS,
          fallback: h('div', { className: 'kden-empty', role: 'alert' }, t('sessionUnavailable')),
        }))))
  }
  function SessionOverlay({ area, stripRef, overlayMeasure, boardWidth, renderSlot }) {
    const [span, setSpan] = useState(null)
    useLayoutEffect(() => {
      const measure = () => {
        const body = area.current
        const strip = stripRef.current
        if (!body || !strip) return
        const railLeft = strip.getBoundingClientRect().left + strip.clientLeft
        const next = denOverlaySpan(body.getBoundingClientRect(), railLeft, strip.clientWidth)
        setSpan(previous => previous?.left === next.left && previous.width === next.width ? previous : next)
      }
      overlayMeasure.current = measure
      measure()
      return () => { if (overlayMeasure.current === measure) overlayMeasure.current = null }
    }, [area, stripRef, overlayMeasure, boardWidth])
    return span?.width > 0 ? h('div', { className: 'kden-session-overlay', inert: true, style: span },
      renderSlot('koishi.den.session.overlay', { boardWidth: span.width })) : null
  }

  const SessionBoard = memo(function SessionBoard({ pane, SessionProvider, renderSlot, retry, t, view, headerTarget,
    showOverlay, area, stripRef, overlayMeasure, boardWidth }) {
    const [retained, setRetained] = useState(null)
    const [attempt, setAttempt] = useState(0)
    useLayoutEffect(() => {
      setRetained({ id: pane.sessionId, reference: retainSession(pane.sessionId, attempt > 0) })
    }, [pane.sessionId, attempt])
    const unavailable = () => h('div', { className: 'kden-empty', role: 'alert' }, t('sessionUnavailable'),
      button(t('retry'), t('retry'), () => setAttempt(value => value + 1)))
    const reference = retained?.id === pane.sessionId ? retained.reference : null
    if (!reference) return unavailable()
    // The body overlay is a sibling of the conversation; the header portal keeps the same Session scope.
    return h(SessionProvider, { session: reference, empty: unavailable },
      renderSlot('koishi.den.session', { view, pane, retry: () => { retry?.(); setAttempt(value => value + 1) } }),
      showOverlay ? h(SessionOverlay, { area, stripRef, overlayMeasure, boardWidth, renderSlot }) : null,
      headerTarget ? createPortal(renderSlot('koishi.den.session.header.animations', { boardWidth }), headerTarget) : null)
  })

  function Dialog({ detail, state, t, onDeskDeleted }) {
    const ref = useRef(null)
    const original = state.desks.find(item => item.id === detail.id)
    const otherDesks = state.desks.filter(desk => desk.id !== (detail.kind === 'moveBoard' ? denLocate(state, detail.id)?.desk.id : detail.id))
    const [name, setName] = useState(detail.kind === 'renameDesk' ? original?.name ?? '' : '')
    const [destination, setDestination] = useState(otherDesks[0]?.id ?? '')
    const [bad, setBad] = useState(false)
    const fileDialog = ['closeFile', 'reloadFile'].includes(detail.kind)
    const fileBoard = fileDialog ? denLocate(state, detail.id)?.board : null
    const closeGroup = detail.kind === 'closeFile' && !detail.sheetId
      && (denFileSheets(fileBoard).length > 1 || fileBoard?.kind === 'web')
    const namedFile = !closeGroup ? (detail.sheetId
      ? denFileSheets(fileBoard).find(sheet => sheet.id === detail.sheetId)?.file.name
      : denActiveFileSheet(fileBoard)?.file.name) : null
    const title = t(detail.kind === 'reloadFile' ? 'fileDiscardReload' : closeGroup ? 'closeFileGroup' : detail.kind)
      + (namedFile || (original && ['renameDesk', 'deleteDesk'].includes(detail.kind)) ? ' · ' + (namedFile ?? original.name) : '')
    useLayoutEffect(() => {
      const node = ref.current
      try { if (!node.open) node.showModal() } catch { actions.dismiss() }
      return () => { if (node.open) node.close() }
    }, [])
    const submit = async event => {
      event.preventDefault()
      try {
        const dialog = ref.current
        const focused = dialog?.contains(dialog.ownerDocument.activeElement)
        const ok = detail.kind === 'addDesk' ? actions.addDesk(name)
          : detail.kind === 'renameDesk' ? store.renameDesk(detail.id, name)
          : detail.kind === 'deleteDesk' ? actions.deleteDesk(detail.id, destination)
          : detail.kind === 'moveBoard' ? actions.moveBoard(detail.id, destination)
          : detail.kind === 'closeFile' ? (detail.sheetId ? actions.closeFileSheet(detail.id, detail.sheetId, true) : actions.closeFileBoard(detail.id, true))
          : detail.kind === 'reloadFile' ? await actions.reloadFileSheet(detail.id, detail.sheetId, true) : false
        if (actions.modal.getSnapshot() !== detail) return
        if (ok) {
          actions.dismiss()
          if (focused && detail.kind === 'deleteDesk') onDeskDeleted()
        } else setBad(true)
      } catch { setBad(true) }
    }
    const labeled = (label, node) => h('label', null, t(label), node)
    const grid = fileDialog ? null : ['addDesk', 'renameDesk'].includes(detail.kind) ? labeled('name', h('input', { autoFocus: true, className: 'kden-dialog-input', value: name, onChange: e => setName(e.target.value) }))
      : (detail.kind !== 'deleteDesk' || original?.boards.length) ? labeled('destination', h('select', { value: destination, onChange: e => setDestination(e.target.value) },
        otherDesks.map(desk => h('option', { key: desk.id, value: desk.id }, desk.name)))) : null
    const disabled = (detail.kind === 'moveBoard' && !destination) || (detail.kind === 'deleteDesk' && (state.desks.length <= 1 || original?.boards.length && !destination))
    return h('dialog', { ref, className: 'kden-dialog', 'aria-label': title, onCancel: e => { e.preventDefault(); actions.dismiss() } },
      h('h2', null, title),
      h('form', { onSubmit: submit }, grid,
        bad ? h('span', { className: 'kden-status', role: 'alert' }, t('failed')) : null,
        h('div', { className: 'kden-dialog-actions' }, button(t('cancel'), t('cancel'), () => actions.dismiss()),
            h('button', { type: 'submit', disabled, className: 'kden-btn kden-primary' }, t(fileDialog ? 'fileDiscard' : detail.kind === 'deleteDesk' ? 'deleteDesk' : 'save')))))
  }

  const Pane = memo(function Pane({ board, title, webTabs, width, viewport, active, onDesk, visible, warmed, stripRef, overlayMeasure, t, SessionProvider, renderSlot, renderFactorySlot, register, rail, railOrder, badges, toolsOwner, toolsOpen, useSessionAccess, sessionSummary, sessionConfirmed, catalogError, mainSessionId, archived }) {
    const [delta, setDelta] = useState(null)
    const [settled, setSettled] = useState(false)
    const [chosen, setChosen] = useState('chat')
    const [headerTarget, setHeaderTarget] = useState(null)
    const [fileHeadTarget, setFileHeadTarget] = useState(null)
    const boardWidth = delta ?? width
    const knownViews = useSignal(deps.views)
    const view = knownViews.some(item => item.id === chosen) ? chosen : 'chat'
    const drag = useRef(null)
    const area = useRef(null)
    const node = useRef(null)
    const putRef = React.useCallback(element => { node.current = element; register(board.id, element) }, [register, board.id])
    useEffect(() => {
      if (!warmed || settled) return
      const frame = requestAnimationFrame(() => setSettled(true))
      return () => cancelAnimationFrame(frame)
    }, [warmed, settled])
    const canResize = viewport >= 620
    const available = Math.max(1, viewport - 2 * DEN_RAIL_GAP)
    const resize = next => { store.resizeBoard(board.id, next / available); refreshGeometry?.() }
    const boundWidth = value => denPaneWidth(viewport, Math.min(1, Math.max(.35, value / available)))
    const startDrag = event => {
      if (!canResize || event.button !== 0 || drag.current) return
      event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId)
      drag.current = { id: event.pointerId, start: event.clientX, base: width }
      setDelta(width)
    }
    const finishDrag = (event, commit) => {
      const gesture = drag.current
      if (!gesture || gesture.id !== event.pointerId) return
      drag.current = null; setDelta(null)
      if (commit) resize(boundWidth(gesture.base + event.clientX - gesture.start))
    }
    const protectedBoard = board.pinned || (board.kind === 'web' && board.sheets.some(sheet => sheet.pinId))
    const fileSheet = denActiveFileSheet(board)
    const displayedKind = fileSheet ? 'file' : board.kind
    const sheetControls = board.kind === 'web' || fileSheet ? h(SheetControls, { board, fileSheet, webTabs, visible: onDesk && visible, t }) : null
    const bodyHidden = !onDesk || !visible || (!active && !settled)
    // Intersection/settling can lift inert after the rail's placement frame.
    useLayoutEffect(() => { if (board.kind === 'web') refreshGeometry?.() }, [board.kind, bodyHidden, displayedKind])
    const focusOnContent = React.useCallback(() => { if (!active && !launcherFocus.restoring) actions.focus(board.id, { pan: false }) }, [active, board.id])
    // Parking a browser hides its geometry; its core-owned carrier stays mounted.
    const webBody = board.kind === 'web' ? h('div', { className: 'kden-board-web-body', hidden: !!fileSheet }, h(PaneBoundary, { t },
      h(WebBoard, { board, stripRef, t, visible: onDesk && !fileSheet, selected: active, onFocus: focusOnContent }))) : null
    let body = null
    if ((warmed || active) && board.kind === 'terminal') body = TerminalBody
      ? h(TerminalBody, { board, visible: onDesk && visible, language: locale(), onRetryTerminal: actions.retryTerminal, onOpenLink: actions.openTerminalLink, onRemoveTerminal: actions.removeUnavailableTerminal })
      : h('div', { className: 'kden-empty', role: 'alert' }, t('terminalUnavailable'),
        button(t('removeTerminalBoard'), t('removeTerminalBoard'), () => actions.removeUnavailableTerminal(board.id)))
    const menuProps = sessionConfirmed && denNativeSessionMenu(board, sessionSummary, onDesk, t('sessionMore'))
    const sessionMenu = menuProps ? renderFactorySlot?.('contextMenu.button', menuProps) : null
    if (board.kind === 'session' && (warmed || active)) body = !sessionConfirmed
      ? h('div', { className: 'kden-empty', role: 'status' }, t(catalogError ? 'sessionUnavailable' : 'loading'))
      : h(SessionBoard, { SessionProvider, renderSlot, t, view,
        headerTarget: onDesk && (visible || active) ? headerTarget : null, boardWidth,
        showOverlay: active && onDesk && visible && !toolsOpen, area, stripRef, overlayMeasure,
        pane: { boardId: board.id, sessionId: board.sessionId, summary: sessionSummary, focused: active && onDesk, archived, mainSessionId,
          canInteract: !bodyHidden && !toolsOpen, presetName: badges?.presetName } })
    const focusPane = event => { if (denShouldFocusPane(event)) focusOnContent() }
    const fileBody = fileSheet && FileView ? h(PaneBoundary, { t, key: fileSheet.id },
      h(FileView, { board: { id: fileSheet.id, kind: 'file', file: fileSheet.file },
        ownerBoardId: board.id, visible: onDesk && (visible || active), t, useSessionAccess,
        render: ({ controls, body: content }) => h(React.Fragment, null,
          fileHeadTarget ? createPortal(controls, fileHeadTarget) : null, content),
      })) : null
    return h('section', { className: 'kden-board', ref: putRef, hidden: !onDesk,
      'data-den-drop-session': board.kind === 'session' && sessionConfirmed ? board.sessionId : undefined,
      'data-den-drop-paused': board.kind === 'session' && (bodyHidden || toolsOpen || fileSheet || view !== 'chat') ? '' : undefined,
      'data-current': active, 'data-board-id': board.id, 'data-den-tools-owner': toolsOwner || undefined, 'aria-label': title, style: { order: railOrder, '--kden-board-w': `${boardWidth}px` },
      onPointerDownCapture: focusPane, onFocusCapture: focusPane },
      h('header', { className: 'kden-board-head' },
        h('span', { className: 'kden-board-kind', title: t(displayedKind) }, icon(icons[displayedKind], 14)),
        button(title, title, () => actions.focus(board.id), { ...rail.handleTitle(board.id), className: 'kden-btn kden-board-title', 'aria-current': active || undefined }),
         badges?.presetName || badges?.directCount ? h('span', { className: 'kden-board-meta' },
           badges.presetName ? h('span', { className: 'kden-preset-name', title: t('preset') + ': ' + badges.presetName }, badges.presetName) : null,
           badges.directCount ? h('span', null, badges.directCount + t(badges.directCount === 1 ? 'subagentOne' : 'subagentMany')) : null) : null,
        board.kind === 'session' ? h('div', { className: 'kden-head-animations', ref: setHeaderTarget }) : null,
        h('div', { className: 'kden-head-tools' },
           fileSheet ? h('div', { className: 'kden-file-head-target', ref: setFileHeadTarget }) : null, sessionMenu, sheetControls,
          protectedBoard ? h('span', { className: 'kden-pin', role: 'img', 'aria-label': t('pin') }, '◆')
            : glyph('close', t('closeBoard'), () => actions.closeBoard(board.id)))),
      sessionConfirmed && (knownViews.length || toolsOwner) ? h(Tabs, {
         variant: 'view', label: t('view'), items: [{ id: 'chat', label: t('chat') }, ...knownViews,
           ...(toolsOwner ? [{ id: 'koishi.den.tools', label: t('tools') }] : [])],
         selected: toolsOpen ? 'koishi.den.tools' : view,
         onSelect: id => {
           if (toolsOwner) { try { denSetSessionTools(rightbar, board.sessionId, id === 'koishi.den.tools') } catch { actions.reportError() } }
           if (id !== 'koishi.den.tools') setChosen(id)
         },
       }) : null,
       h('div', { ref: area, className: 'kden-board-body', inert: bodyHidden || undefined }, webBody, fileBody,
          body ? h(PaneBoundary, { t }, board.kind === 'session'
            ? h('div', { className: 'kden-conversation-layer', inert: toolsOpen || undefined }, body) : body) : null),
        canResize ? h('div', { className: 'kden-resize', role: 'separator', tabIndex: 0, 'aria-orientation': 'vertical', 'aria-label': t('width'),
        'aria-valuenow': Math.round((delta ?? width) / available * 100), 'aria-valuemin': 35, 'aria-valuemax': 100,
        onPointerDown: startDrag,
        onPointerMove: event => { if (drag.current?.id === event.pointerId) { setDelta(boundWidth(drag.current.base + event.clientX - drag.current.start)); refreshGeometry?.() } },
        onPointerUp: event => finishDrag(event, true), onPointerCancel: event => finishDrag(event, false), onLostPointerCapture: event => finishDrag(event, false),
        onKeyDown: event => { if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); event.stopPropagation(); resize(boundWidth(width + (event.key === 'ArrowRight' ? 24 : -24))) } },
      }) : null)
  })

  function Workspace(props) {
    const { t, SessionProvider, renderSlot, renderFactorySlot, useSessions, usePanelInfo, useSessionAccess } = props
    useEffect(() => deps.dropRouter.install(window, () => actions.notice.set('dropUnavailable')), [])
    const state = useSignal(store)
    const web = useSignal(deps.web)
    const webTabs = React.useMemo(() => new Map(web.tabs.map(tab => [tab.id, tab])), [web.tabs])
    const popup = useSignal(actions.modal)
    const reveal = useSignal(actions.reveal)
    const notice = useSignal(actions.notice)
    const shortcutError = useSignal(deps.shortcutError)
    const rows = useSessions(snapshot => snapshot.byId)
    const mainSessionId = useSessions(denMainSession)
    const sessionsPhase = useSignal(sessionList).phase
    const workspaces = useSignal(workspaceList)
    const archivedSessions = workspaces.archivedSessionIds ?? []
    const catalogError = sessionsPhase === 'error' || workspaces.phase === 'error'
    const projections = useSessions(snapshot => snapshot.projectionsBySession)
    const { options: presetOptions } = useSignal(deps.presets)
    const layoutPanel = usePanelInfo(info => info.activePanelId)
    const { desk, board } = denActive(state)
    const strip = useRef(null)
    const [railNode, setRailNode] = useState(null)
    const attachRail = React.useCallback(node => { strip.current = node; setRailNode(node) }, [])
    const nodes = useRef(new Map())
    const stableIds = useRef([])
    const overlayMeasure = useRef(null)
    const refreshPlacements = React.useCallback(() => {
      refreshGeometry?.()
      overlayMeasure.current?.()
    }, [])
    const mountedSession = useSignal(rightbarSession)
    const anchorTools = Boolean(rightbar && window.CSS?.supports?.('(left:anchor(--den-content left)) and (anchor-name:--den-content)'))
    const [toolsPanel, setToolsPanel] = useState(null)
    const rail = React.useMemo(() => createDenRail({
      getRail: () => strip.current,
      getBoards: () => (denActive(store.getSnapshot()).desk?.boards ?? []).map(item => ({ id: item.id, node: nodes.current.get(item.id) })),
      onReorder: (id, to) => {
        const current = denActive(store.getSnapshot()).desk
        const from = current?.boards.findIndex(item => item.id === id) ?? -1
        if (from < 0 || from === to) return
        actions.focus(id, { pan: false })
        actions.reorderFocused(to - from)
      },
      onGeometry: refreshPlacements,
    }), [refreshPlacements])
    const [viewport, setViewport] = useState(0)
    const [visibleIds, setVisibleIds] = useState(() => new Set())
    const [warmed, setWarmed] = useState(() => new Set())
    const elementObserver = useRef(null)
    const scrollTimer = useRef(0)
    const lastDesk = useRef(null)
    const hasPresetBadges = React.useMemo(() => Object.values(rows ?? {}).some(row => typeof row.projectionValues?.agentPreset === 'string'), [rows])
    useEffect(() => { if (hasPresetBadges) void deps.readPresets() }, [hasPresetBadges])
    useLayoutEffect(() => {
      if (!board?.id) return
      setWarmed(prev => prev.has(board.id) ? prev : new Set([...prev, board.id]))
    }, [board?.id])
    useLayoutEffect(() => observeDenTools(anchorTools ? railNode : null, setToolsPanel), [anchorTools, railNode])
    const toolsOwnerId = store.sessionConfirmed(board?.sessionId)
      ? denInlineToolsOwner(board, visibleIds.has(board?.id), mainSessionId, mountedSession, toolsPanel) : null
    useLayoutEffect(() => () => rail.cancel(), [rail])
    const register = React.useCallback((id, node) => {
      const previous = nodes.current.get(id)
      if (previous) elementObserver.current?.unobserve(previous)
      if (node) { nodes.current.set(id, node); elementObserver.current?.observe(node) }
      else nodes.current.delete(id)
    }, [])
    useLayoutEffect(() => {
      if (!railNode) return
      const observers = observeDenRailViewport(railNode, nodes.current.values(), width => {
        setViewport(width); deps.denRailWidth?.set(width); refreshPlacements()
      }, entries => {
        const next = entries.map(entry => [entry.target.dataset.boardId, entry.isIntersecting && entry.intersectionRatio > 0])
        setVisibleIds(prev => { const copy = new Set(prev); for (const [id, visible] of next) visible ? copy.add(id) : copy.delete(id); return copy })
        setWarmed(prev => { const copy = new Set(prev); let changed = false; for (const [id, visible] of next) if (visible && !copy.has(id)) { copy.add(id); changed = true }; return changed ? copy : prev })
      })
      elementObserver.current = observers.intersection
      return () => {
        observers.disconnect(); elementObserver.current = null; clearTimeout(scrollTimer.current)
        setVisibleIds(new Set()); setViewport(0); deps.denRailWidth?.set(0); lastDesk.current = null
      }
    }, [railNode, refreshPlacements])
    useLayoutEffect(() => {
      const el = strip.current
      if (!el || viewport <= 0) return
      const switched = lastDesk.current !== desk?.id
      lastDesk.current = desk?.id
      const id = switched ? desk?.anchorId ?? board?.id : reveal?.id ?? desk?.anchorId ?? board?.id
      const node = nodes.current.get(id)
      if (!node || node.hidden) { if (switched) el.scrollLeft = 0; return }
      const bounds = node.getBoundingClientRect()
      const x = denScrollLeft({ current: el.scrollLeft, viewportLeft: el.getBoundingClientRect().left + el.clientLeft,
        viewportWidth: el.clientWidth, paneLeft: bounds.left, paneRight: bounds.right,
        limit: el.scrollWidth - el.clientWidth, restore: switched })
      if (Math.abs(x - el.scrollLeft) < 1) return
      const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      el.scrollTo({ left: x, behavior: switched || reveal?.immediate || reduced ? 'instant' : 'smooth' })
      refreshPlacements()
    }, [desk?.id, viewport, reveal, refreshPlacements])
    const scroll = () => {
      refreshPlacements(); clearTimeout(scrollTimer.current)
      if (rail.isDragging()) return
      const deskId = desk?.id
      scrollTimer.current = setTimeout(() => {
        const el = strip.current
        const selected = denActive(store.getSnapshot()).desk
        if (!el || selected?.id !== deskId) return
        const left = el.getBoundingClientRect().left + DEN_RAIL_GAP
        let nearest, distance = Infinity
        for (const item of selected.boards) {
          const rect = nodes.current.get(item.id)?.getBoundingClientRect()
          if (rect && Math.abs(rect.left - left) < distance) { nearest = item.id; distance = Math.abs(rect.left - left) }
        }
        if (nearest && nearest !== selected.anchorId) store.panTo(nearest)
      }, 130)
    }
    const orderedRows = denRailStableRows(stableIds.current,
      state.desks.flatMap(item => item.boards.map((pane, index) => ({ id: pane.id, pane, index, item }))))
    useLayoutEffect(() => {
      stableIds.current = orderedRows.map(row => row.id)
      rail.layout()
      overlayMeasure.current?.()
    })
    if (layoutPanel !== null) return null
    const titleOf = board => {
      if (board.kind === 'session') return rows?.[board.sessionId]?.displayTitle || rows?.[board.sessionId]?.title || t('untitled')
      const file = denActiveFileSheet(board)
      if (file || board.kind === 'file') return file?.file.name ?? t('file')
      if (board.kind === 'terminal') return t('terminal') + (rows?.[board.sessionId]?.displayTitle ? ' · ' + rows[board.sessionId].displayTitle : '')
      return webSheetLabel(board.sheets.find(sheet => sheet.id === board.sheetId), webTabs, t)
    }
    const top = h('header', { className: 'kden-top' },
      h('div', { className: 'kden-top-group' },
        glyph('sidebar', t('sidebar'), toggleSidebar, { className: 'kden-btn kden-sidebar-control' }),
        state.desks.length ? h(DeskTabs, { desks: state.desks, selected: state.activeDeskId, t }) : null,
        glyph('plus', t('addDesk'), () => actions.openBoardDialog('addDesk'), { className: 'kden-btn kden-desk-add', disabled: !state.ready, 'aria-haspopup': 'dialog' })),
      h('span', { className: 'kden-top-fill' }),
      state.storageError || notice || shortcutError ? h('span', { role: 'status', className: 'kden-status' }, t(state.storageError || notice || 'shortcutsFailed'),
        state.storageError === 'storageFailed' ? button(t('retry'), t('retry'), store.retryStorage) : null) : null)
    const boards = orderedRows.map(({ item, pane, index }) => {
      const toolsOwner = pane.id === toolsOwnerId
      return h(Pane, {
        key: pane.id, board: pane, title: titleOf(pane), webTabs: pane.kind === 'web' ? webTabs : undefined, width: denPaneWidth(viewport, pane.width), viewport,
        active: pane.id === board?.id, onDesk: item.id === desk?.id, visible: visibleIds.has(pane.id), warmed: warmed.has(pane.id) || pane.id === board?.id,
        stripRef: strip, overlayMeasure, t, SessionProvider, renderSlot, renderFactorySlot, register, rail, railOrder: index,
        sessionSummary: pane.kind === 'session' ? rows?.[pane.sessionId] : null, mainSessionId,
        sessionConfirmed: pane.kind === 'session' && store.sessionConfirmed(pane.sessionId), catalogError,
        archived: pane.kind === 'session' && archivedSessions.includes(pane.sessionId),
        badges: pane.kind === 'session' ? denSessionBadges(rows?.[pane.sessionId], projections?.[pane.sessionId], presetOptions) : null,
        toolsOwner, toolsOpen: toolsOwner && toolsPanel.expanded, useSessionAccess,
      })
    })
    return h('main', { className: 'kden', 'data-den-tools': toolsOwnerId || undefined, 'aria-label': t('desk') }, h('style', null, DEN_STYLE + DEN_TOOLS_STYLE + DEN_DIRECTORY_STYLE), top,
      h('div', { className: 'kden-strip', ref: attachRail, onScroll: scroll, tabIndex: 0, role: 'region', 'aria-label': t('strip') }, boards,
        !desk?.boards.length ? h('div', { className: 'kden-empty' }, state.ready ? button(t('addBoard'), t('addBoard'), () => actions.openLauncher(), { className: 'kden-btn kden-primary' }) : t('loading')) : null),
      popup ? h(PaneBoundary, { key: popup.kind + ':' + (popup.id ?? '') + ':' + (popup.sheetId ?? ''), t,
        onFailure: () => { actions.dismiss(); actions.reportError() } }, popup.kind === 'launcher' ? h(Launcher, { detail: popup, state, t, useSessionAccess })
        : popup.kind === 'noteSnippets' && NoteSettings ? h(NoteSettings, { t, boardId: popup.id })
        : h(Dialog, { detail: popup, state, t,
          onDeskDeleted: () => requestAnimationFrame(() => {
            const rail = strip.current
            const doc = rail?.ownerDocument
            if (doc?.activeElement === doc?.body) rail?.parentElement?.querySelector('.kden-desk-tabs [aria-selected=true]')?.focus({ preventScroll: true })
          }),
        })) : null)
  }
  return { Workspace, EmbeddedSession, BlankSessionDock }
}
