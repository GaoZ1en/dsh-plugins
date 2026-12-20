import { createWebCarrier } from '../carrier.mjs'
import { createDenSignal } from '../den-controller.mjs'
import { denPickWorkspaceDirectory } from '../den-create-workspace.mjs'
import { denChooseFile, denMakeWorkspaceReader } from '../den-file-access.mjs'
import { denNativeDocumentClient, denPickLocalDocument } from '../den-native-document-client.mjs'
import { createDenToolsPlacement } from '../den-tools.mjs'

// Resolve renderer capabilities once per client generation. Keep the native
// document bridge, browser lease and Session-scoped workspace reader separate.
export function createDeskHost(ctx, win) {
  const { layout, sessions, workspaces, uiWorkspace, shortcuts } = ctx
  let storage
  try { storage = win.localStorage } catch { /* Layout and notes report unavailable storage. */ }
  const forbiddenOrigins = [win.location.origin]
  try { forbiddenOrigins.push(new URL(win.__DSH_TRANSPORT__?.streamBaseUrl).origin) } catch {}
  // Remote namespaces are dotted Cordis services, not properties on the gateway.
  const remote = ctx.get('remote')
  const terminal = ctx.get('remote.terminal')
  const workspaceFiles = ctx.get('remote.workspaceFiles')
  const nativeDocument = denNativeDocumentClient(win)
  const boundInput = id => {
    const binding = sessions.binding(id)
    return binding && ctx.get('conversation')?.input.for(binding.ctx)
  }
  return {
    win, storage, layout, shortcuts, uiWorkspace, sessionList: sessions.list, workspaceList: workspaces.list,
    forbiddenOrigins, createCarrier: (host, handlers) => createWebCarrier(host, handlers, win),
    terminalRemote: terminal && typeof remote?.$stream === 'function'
      ? { terminal, $stream: options => remote.$stream(options) } : null,
    nativeDocument, workspaceFiles,
    workspaceReader: workspaceFiles ? (source, signal) => denMakeWorkspaceReader(source,
      (...args) => workspaceFiles.readBytes(...args), signal, (...args) => workspaceFiles.stat(...args)) : undefined,
    chooseLocalFile: (input, options) => denPickLocalDocument(nativeDocument,
      signal => denChooseFile(win, input, { signal }), options),
    chooseWorkspace: opts => denPickWorkspaceDirectory({ ...opts, uiWorkspace, createWorkspace: input => workspaces.create(input) }),
    listDirectory: (path, signal) => uiWorkspace.listDirectory(path, signal),
    createDirectory: (path, name) => uiWorkspace.createDirectory(path, name),
    toggleSidebar: () => layout.toggleSidebar(),
    developerViews: ctx.get('configForms')?.developerTools?.enabled,
    // A connection alone no longer computes the Conversation in 0.3. Keep
    // each board live independently of mainView (which belongs to navigation).
    retain: id => sessions.retain(id, { source: 'koishiDenBoard', facets: { conversation: true } }),
    listPresets: () => ctx.get('remote.agentPresets')?.list(),
    readBoundSession: id => sessions.binding(id)?.session.getSnapshot(),
    readBoundInput: id => boundInput(id)?.state.getSnapshot(),
    focusBoundInput(id) {
      try {
        const input = boundInput(id)
        // Use the Session's own edit guard and restore its Lexical selection.
        if (input?.canInsertReferences()) input.focus()
      } catch { /* The Session scope may have been released since the commit. */ }
    },
    createWorkspaceSession: input => sessions.create(input),
    selectSessionPreset: (id, preset) => ctx.get('remote.agentPresets')?.select(id, preset),
  }
}

// Keep the Desk mounted across panel switches, including when the Tools
// provider is itself reloading. With no provider there is no embedded surface.
export function connectDeskTools(ctx, store, onStop) {
  const toolsHosting = createDenSignal(null)
  const releaseConversation = ctx.layout.retainConversation?.()
  if (releaseConversation) onStop(releaseConversation)
  // Cordis also owns the child effect; remove the placement before releasing
  // the surrounding layout even if both effects are being disposed together.
  let stopped = false, detach
  onStop(() => { stopped = true; detach?.() })
  ctx.inject?.(['sidebarRightHosting'], scope => {
    scope.effect(() => {
      if (stopped) return
      const hosting = scope.sidebarRightHosting
      const unregister = hosting.register(createDenToolsPlacement(store))
      const release = () => {
        if (detach !== release) return
        detach = undefined
        try { toolsHosting.set(null) } finally { unregister() }
      }
      detach = release
      try { toolsHosting.set(hosting) } catch (error) { release(); throw error }
      return release
    })
  })
  return { toolsHosting, resolveNativeClose: context => toolsHosting.getSnapshot()?.resolveCloseShortcut?.(context) }
}
