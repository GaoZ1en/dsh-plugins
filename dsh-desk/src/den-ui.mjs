import { denActive } from './den-controller.mjs'
import { denActiveFileSheet } from './den-state.mjs'
import { createDenDirectoryView } from './den-directory-view.mjs'
import { createDenFileView } from './den-file-view.mjs'
import { createDenLauncherView } from './den-launcher-view.mjs'
import { denImportObsidianLatexSuite, denReadNoteProfile } from './den-note-import.mjs'
import { createDenNoteSettingsView } from './den-note-settings.mjs'
import { createDeskControls } from './ui/controls.mjs'
import { createDeskContextMenu } from './ui/menu.mjs'
import { createDeskTabs } from './ui/tabs.mjs'
import { createSheetControls } from './ui/sheets.mjs'
import { createSessionViews } from './ui/session.mjs'
import { createBoardView } from './ui/board.mjs'
import { createDeskDialog } from './ui/dialog.mjs'
import { createWorkspaceView } from './ui/workspace.mjs'

export { DEN_ZH, DEN_EN } from './ui/locale.mjs'
export { createDenSignalHook } from './ui/signal.mjs'
export { denCompactMenuPosition } from './ui/menu.mjs'
export { denTabTarget, denDeskReorderTarget, denDeskContextKey, denDeskContextItems } from './ui/tabs.mjs'
export { denOverlaySpan } from './ui/session.mjs'

// Construct component types, contexts and shared focus/command registries once
// per activation. Delayed host capabilities only change props, never the tree's
// component identities or the owner of an existing Session or file draft.
export function createDenUI(React, deps) {
  const { store, actions, workspaceOrder, TerminalBody, sessionList, workspaceList } = deps
  const launcherFocus = { restoring: false }
  const noteCommands = new Map()
  const FileView = deps.fileRuntime ? createDenFileView(React, {
    runtime: deps.fileRuntime, quoteRouter: deps.fileQuotes, sessionList, actions,
    Note: deps.Note, Pdf: deps.Pdf, workspaceFiles: deps.workspaceFiles, workspaceReader: deps.workspaceReader,
    nativeDocument: deps.nativeDocument, chooseLocalFile: deps.chooseLocalFile,
    snippetPrefs: deps.snippetPrefs, notePositions: deps.notePositions, noteCommands,
  }) : null
  const NoteSettings = deps.snippetPrefs ? createDenNoteSettingsView(React, {
    prefs: deps.snippetPrefs, actions, noteCommands, importProfile: denImportObsidianLatexSuite, readProfile: denReadNoteProfile,
  }) : null
  const openSnippetSettings = NoteSettings ? () => {
    const sheet = denActiveFileSheet(denActive(store.getSnapshot()).board)
    actions.openBoardDialog('noteSnippets', sheet?.file.type === 'note' ? sheet.id : undefined)
    return true
  } : undefined
  const DirectoryView = deps.listDirectory ? createDenDirectoryView(React) : null
  const Launcher = createDenLauncherView(React, {
    actions, sessionList, workspaceList, workspaceOrder, terminalAvailable: Boolean(TerminalBody),
    resolveWeb: deps.resolveWeb, focusFence: launcherFocus, openFilePicker: deps.pickFile, openSnippetSettings,
  })
  const controls = createDeskControls(React)
  const DeskContextMenu = createDeskContextMenu(React, controls)
  const { Tabs, DeskTabs } = createDeskTabs(React, deps, controls, DeskContextMenu)
  const SheetControls = createSheetControls(React, { actions, FileView, DeskContextMenu }, controls)
  const { EmbeddedSession, BlankSessionDock, SessionBoard } = createSessionViews(React, deps, controls, { launcherFocus, DeskContextMenu, DirectoryView })
  const Pane = createBoardView(React, deps, controls, { FileView, launcherFocus, SheetControls, Tabs, SessionBoard })
  const Dialog = createDeskDialog(React, deps, controls)
  const Workspace = createWorkspaceView(React, deps, controls, { DeskTabs, Pane, Launcher, NoteSettings, Dialog })
  return { Workspace, EmbeddedSession, BlankSessionDock }
}
