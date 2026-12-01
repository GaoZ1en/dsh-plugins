import { denPickWorkspaceDirectory } from './den-create-workspace.mjs'
import { DEN_DIRECTORY_EN, DEN_DIRECTORY_ZH } from './den-directory-view.mjs'
import { createDenPresetReader } from './den-tools.mjs'

const DEN_LOCALE = 'koishi-den'
const denPdfAssetPath = '/koishi-desk-assets/pdf-6.5.438/'
let denPdfEngine
function loadDenPdfEngine() {
  if (!denPdfEngine) denPdfEngine = Promise.resolve().then(async () => {
    const base = new URL(denPdfAssetPath, window.location.href)
    const engine = await import(new URL('pdf.min.mjs', base).href)
    engine.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.mjs', base).href
    return engine
  }).catch(error => { denPdfEngine = null; throw error })
  return denPdfEngine
}

// The connected page uses the picker's own authenticated read path. Only the
// validated library size crosses Inspect; never return rows or exception text.
export function registerDenPromptInspect(ctx, list) {
  ctx.inject?.(['cordisInspect'], scope => {
    scope.effect(() => scope.cordisInspect.register({
      manifest: { id: 'KoishiDeskPrompts', description: 'Read-only Desk template library health on a connected page.', methods: [{
        name: 'listStatus', description: 'Read the library once and report its validated total count, not workspace-filtered results.',
        inputSchema: { type: 'object', properties: {}, additionalProperties: false },
        outputSchema: { type: 'object', additionalProperties: false, required: ['status', 'count'], properties: {
          status: { enum: ['ok', 'unavailable', 'cancelled'] }, count: { type: ['integer', 'null'], minimum: 0 },
        } },
      }] },
      async query(method, input, { signal }) {
        if (method !== 'listStatus' || (input !== undefined && (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length))) {
          throw Error('Invalid library health query')
        }
        if (!signal.aborted) {
          try {
            const count = (await list(signal)).length
            if (!signal.aborted) return { status: 'ok', count }
          } catch {} // No exception messages, ids, titles, or bodies in results.
        }
        return { status: signal.aborted ? 'cancelled' : 'unavailable', count: null }
      },
    }))
  })
}

export function startDenLocalPathMigration(store, nativeDocument, recovery) {
  if (!nativeDocument?.legacyPaths || !nativeDocument.clearLegacyPaths) return () => {}
  let live = true, running = false, finished = false, paths
  const attempt = () => {
    const state = store.getSnapshot()
    if (!live || running || finished || !state.ready || state.storageError !== null) return
    running = true
    void (async () => {
      try {
        paths ??= await nativeDocument.legacyPaths()
        if (!live) return
        if (!paths.size) { finished = true; return }
        const result = store.migrateLocalPaths(paths, recovery)
        // A storage failure leaves the map intact and retries only after a
        // later successful layout save, not in a retry loop.
        if (live && result.saved && result.complete) await nativeDocument.clearLegacyPaths()
        finished = result.saved || store.getSnapshot().storageError === null
      } catch { /* Retry on a later successful layout activity, never in a loop. */ }
      finally { running = false }
    })()
  }
  const stop = store.subscribe(attempt)
  attempt()
  return () => { live = false; stop() }
}

function applyDen(ctx) {
  const life = denClientLifetime(window)
  return activateDenClient(ctx, life, () => startDenClient(ctx, life))
}

function startDenClient(ctx, life) {
  const layout = ctx.layout
  const sessions = ctx.sessions
  const sessionList = sessions.list
  const workspaceList = ctx.workspaces.list
  const uiWorkspace = ctx.uiWorkspace
  const rightbar = ctx.get('sidebarRight')
  const locale = () => {
    const snapshot = ctx.locale.getLocale()
    return snapshot?.active === 'zh' ? 'zh' : 'en'
  }
  ctx.effect(() => ctx.locale.register(DEN_LOCALE, { zh: { ...DEN_ZH, ...DEN_WEB_ZH, ...DEN_LAUNCHER_TEXT.zh, ...DEN_FILE_ZH, ...DEN_PDF_I18N.zh, ...DEN_NOTE_SETTINGS_I18N.zh, ...DEN_DIRECTORY_ZH }, en: { ...DEN_EN, ...DEN_WEB_EN, ...DEN_LAUNCHER_TEXT.en, ...DEN_FILE_EN, ...DEN_PDF_I18N.en, ...DEN_NOTE_SETTINGS_I18N.en, ...DEN_DIRECTORY_EN } }))
  const t = ctx.locale.bind(DEN_LOCALE)
  const webT = code => t(DEN_WEB_MESSAGES[code] ?? 'failed')
  let storage
  try { storage = window.localStorage } catch {}
  const forbidden = [window.location.origin]
  // Match the original browser's origin denylist, including the Host transport.
  try { forbidden.push(new URL(window.__DSH_TRANSPORT__?.streamBaseUrl).origin) } catch {}
  const nativeDocument = denNativeDocumentClient(window)
  const store = createDenState({ storage, mint: () => globalThis.crypto.randomUUID(), validateUrl: url => normalizeWebUrl(url, forbidden),
    defaultDeskName: t('defaultDesk') })
  // The gateway exposes terminal as a separate dotted Cordis Service. Looking
  // it up through remote.terminal invokes a strict accessor, not a plain field.
  const remote = ctx.get('remote')
  const terminal = ctx.get('remote.terminal')
  const workspaceFiles = ctx.get('remote.workspaceFiles')
  const stopLocalMigration = startDenLocalPathMigration(store, nativeDocument, life.recovery)
  const workspaceReader = workspaceFiles ? (source, signal) => denMakeWorkspaceReader(source,
    (...args) => workspaceFiles.readBytes(...args), signal, (...args) => workspaceFiles.stat(...args)) : undefined
  const fileRuntime = createDenFileRuntime({ recovery: life.recovery })
  const positions = createDenNotePositionStore(storage)
  const fileCoordinator = createDenFileCoordinator({ runtime: fileRuntime, nativeDocument, positions })
  const notePositions = { get: positions.get, set: (id, value) => fileCoordinator.ownsNote(id) && positions.set(id, value),
    remember: (id, value) => fileCoordinator.ownsNote(id) && positions.remember(id, value) }
  life.hasLiveDraft = fileRuntime.hasDirty
  const fileQuotes = createDenFileQuoteRouter()
  const snippetPrefs = createDenNotePrefs(storage)
  const completion = createDenNoteCompletionClient(window)
  const Note = createDenNoteView(React, { loadEditor: loadDenNoteAssets,
    requestCompletion: completion.request, completionReady: completion.ready })
  const Pdf = createDenPdfView(React, loadDenPdfEngine)
  let actions
  const chooseLocalFile = (input, options) => denPickLocalDocument(nativeDocument,
    signal => denChooseFile(window, input, { signal }), options)
  const pickFile = async (input, { detail, deskId, fileBoardId, signal } = {}) => {
    try {
      const grant = await chooseLocalFile(input, { signal })
      if (!grant) return null
      if (signal?.aborted || actions.modal.getSnapshot() !== detail || denActive(store.getSnapshot()).desk?.id !== deskId) { void grant.release?.(); return null }
      return actions.openPickedFile(grant, fileBoardId)
    } catch { return false }
  }
  const runtime = terminal && typeof remote?.$stream === 'function'
    ? createDenTerminalRuntime({ remote: { terminal, $stream: options => remote.$stream(options) },
      onExited: (id, sessionId, terminalId) => actions?.closeExitedTerminal(id, sessionId, terminalId) }) : null
  const TerminalBody = runtime ? createDenTerminalBody(React, runtime, loadDenTerminalAssets) : null
  const web = createWebWorkspace({
    storage, forbiddenOrigins: forbidden, newTitle: t('web'), message: webT,
    randomId: () => globalThis.crypto.randomUUID(),
    createCarrier: (host, handlers) => createWebCarrier(host, handlers, window),
    onOpenRequested: (id, url) => actions?.requestWebFromCarrier(id, url),
    onActivate: id => {
      if (!actions) return
      for (const desk of store.getSnapshot().desks) for (const board of desk.boards) {
        const sheet = board.kind === 'web' && board.sheets.find(value => denSheetCoreId(value) === id)
        if (sheet) {
          if (!actions.inMain()) layout.selectPanel(null)
          actions.focus(board.id, { requestPin: false })
          actions.selectSheet(board.id, sheet.id)
          return
        }
      }
      const tab = web.getSnapshot().tabs.find(item => item.id === id)
      const desk = denActive(store.getSnapshot()).desk
      if (!tab || !desk) return
      const board = store.insertBoard(desk.id, { kind: 'web', sheets: [tab.pinned ? { pinId: id } : { carrierId: id, url: tab.startUrl || undefined }] })
      if (board) { if (!actions.inMain()) layout.selectPanel(null); actions.focus(board) }
    },
    isVisible: () => false, // Active board selection belongs to the Desk ledger.
    openExternal: url => { window.open(url, '_blank', 'noopener,noreferrer') },
  })
  ctx.provide('koishiWebWorkspace', web)
  actions = createDenActions({ store, workspace: web, terminalRuntime: runtime, fileRuntime, fileCoordinator, sessionList, workspaceList, uiWorkspace, layout, storage,
    readBoundSession: id => sessions.binding(id)?.session.getSnapshot(),
    readBoundInput: id => {
      const binding = sessions.binding(id)
      return binding && ctx.get('conversation')?.input.for(binding.ctx).state.getSnapshot()
    },
    createWorkspaceSession: input => sessions.create(input),
    selectSessionPreset: (id, preset) => ctx.get('remote.agentPresets')?.select(id, preset),
  })
  const workspaceOrder = createWorkspaceOrderStore(() => storage)
  const shortcutError = createDenSignal(null)
  const denRailWidth = createDenSignal(0)
  const failedShortcutGroups = new Set()
  const quickOpen = createSessionQuickOpen({
    read: () => ({ catalog: sessionList.getSnapshot(), workspaces: workspaceList.getSnapshot(), currentId: actions.hostSelected() }),
    untitled: () => t('untitled'),
    openSession(id) { if (!actions.routeSession(id)) throw Error('session-unavailable') },
  })
  const openQuick = () => { actions.dismiss(); quickOpen.open() }
  const refs = new Map()
  const retainSession = (id, retry) => {
    let reference = refs.get(id)
    if (retry && reference) { refs.delete(id); reference.release(); reference = undefined }
    if (reference) return reference
    try {
      reference = sessions.retain(id, { source: 'koishiDenBoard' })
      refs.set(id, reference)
      // History state and retries are rendered by the exact per-board scope.
      void reference.ready.catch(() => {})
      return reference
    } catch { return null }
  }
  const cleanRefs = store.subscribe(() => {
    const live = new Set(store.getSnapshot().desks.flatMap(desk => desk.boards.filter(board => board.kind === 'session').map(board => board.sessionId)))
    for (const [id, reference] of refs) if (!live.has(id)) { refs.delete(id); reference.release() }
  })
  const Web = createDenWebUI(React, { workspace: web, store, actions })
  const views = createDenSignal([])
  const developerViews = ctx.get('configForms')?.developerTools?.enabled
  const updateViews = () => {
    const next = []
    for (const entry of ctx.slots.entries?.('conversation.view') ?? []) {
      const { id, label } = entry.options ?? {}
      if (!id || id === 'chat' || (id === 'trajectory' && !developerViews?.getSnapshot()) || next.some(item => item.id === id)) continue
      let text
      try { text = typeof label === 'function' ? label() : label } catch {}
      if (text) next.push({ id, label: text })
    }
    if (JSON.stringify(next) !== JSON.stringify(views.getSnapshot())) views.set(next)
  }
  const stopViews = [ctx.slots.subscribe?.('conversation.view', updateViews), ctx.locale.subscribe(updateViews), developerViews?.subscribe(updateViews)]
  updateViews()
  const fileDrag = ctx.get('fileDrag')
  const readFileDrag = typeof fileDrag?.read === 'function' ? transfer => fileDrag.read(transfer) : undefined
  const dropRouter = createDenDropRouter({ readFileDrag })
  const DropScope = React.createContext(null)
  const promptClient = createDenPromptClient(window)
  registerDenPromptInspect(ctx, promptClient.list)
  const promptSources = createDenPromptSources(ctx, React, { Scope: DropScope, locale })
  const PromptButton = createDenPromptPicker(React, { client: promptClient, sources: promptSources, Scope: DropScope, locale, createPortal, workspaceFiles })
  ctx.slots.inject('conversation.input.right', () => ctx.slots.register({ name: 'conversation.input.right', id: 'koishi-den-prompts', order: 10 }, PromptButton))
  const presets = createDenSignal({ phase: 'idle', options: [] })
  const readPresets = createDenPresetReader(presets, () => ctx.get('remote.agentPresets')?.list())
  const { Workspace, EmbeddedSession, BlankSessionDock } = createDenUI(React, { store, actions, web, views, sessionList, workspaceList, uiWorkspace, dropRouter, DropScope,
    codingTools: developerViews,
    chooseWorkspace: opts => denPickWorkspaceDirectory({ ...opts, uiWorkspace, createWorkspace: input => ctx.workspaces.create(input) }),
    listDirectory: (path, signal) => uiWorkspace.listDirectory(path, signal),
    createDirectory: (path, name) => uiWorkspace.createDirectory(path, name),
    workspaceOrder, fileRuntime, fileQuotes, snippetPrefs, Note, Pdf, pickFile, chooseLocalFile, nativeDocument, notePositions, workspaceFiles, workspaceReader, resolveWeb: value => { try { return web.inputUrl(value) } catch { return null } },
    WebBoard: Web.WebBoard, refreshGeometry: Web.refreshGeometry, TerminalBody, retainSession, createPortal, rightbar, toggleSidebar: () => layout.toggleSidebar(),
    locale, shortcutError, denRailWidth, presets, readPresets, quickOpen: { open: openQuick }, })
  const QuickOpen = createQuickOpenView({ quickOpen })
  const SnippetConfig = createDenNoteSettingsView(React, { prefs: snippetPrefs, actions,
    importProfile: denImportObsidianLatexSuite, readProfile: denReadNoteProfile })
  ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({ name: 'plugins.bundle.config', key: '@koishi/dsh-desk', locale: DEN_LOCALE },
    props => props.view === 'page' ? React.createElement(SnippetConfig, { t: props.t, embedded: true }) : null))
  const WebLayer = props => React.createElement(Web.WebSurface, { hidden: props.usePanelInfo(info => info.activePanelId !== null), t: props.t })
  const TerminalSkin = () => React.createElement('style', null, DEN_TERMINAL_CSS)
  // The root-scoped conversation *panel* endures Session selection changes;
  // the nested main.conversation is session-maybe and would remount the whole Desk.
  ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: 'conversation', priority: -20,
    locale: DEN_LOCALE, children: {
      'koishi.den.session': { kind: 'single', scope: 'session' },
      'koishi.den.session.header.animations': { kind: 'list', scope: 'session' },
      'koishi.den.session.overlay': { kind: 'list', scope: 'session' },
    } }, Workspace))
  ctx.slots.inject('koishi.den.session', () => ctx.slots.register({ name: 'koishi.den.session', locale: DEN_LOCALE }, EmbeddedSession))
  ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({ name: 'conversation.input.dock',
    id: 'koishi-den-blank-session-controls', order: -20, locale: DEN_LOCALE }, BlankSessionDock))
  const offDropSlot = installDenNativeDropSlot(React, ctx.slots, { router: dropRouter, scope: DropScope })
  ctx.slots.inject('shell.overlay', () => [
    ctx.slots.register({ name: 'shell.overlay', id: 'koishi-den-web', order: -90, locale: DEN_LOCALE }, WebLayer),
    ctx.slots.register({ name: 'shell.overlay', id: 'koishi-session-quick-open', order: 30, locale: DEN_LOCALE }, QuickOpen),
    ...(TerminalBody ? [ctx.slots.register({ name: 'shell.overlay', id: 'koishi-den-terminal-style', order: -91 }, TerminalSkin)] : []),
  ].reduce((dispose, off) => () => { off(); dispose() }, () => {}))
  const isObscured = () => quickOpen.getSnapshot().open || actions.modal.getSnapshot() !== null
  const shortcuts = installTabKeyboard(ctx.shortcuts, storage, {
    isObscured, newTab: () => actions.openLauncher(), closeTab: () => actions.closeActive(),
    // Keep the existing numbered shortcut IDs and preference journal; the Desk
    // now owns their destination instead of selecting its numbered board.
    selectTabAt: index => { if (actions.inMain()) actions.switchDeskAt(index + 1) },
    moveTab: delta => actions.moveFocus(delta), openQuickSession: openQuick,
    reportError: (code, group) => {
      if (code) failedShortcutGroups.add(group); else failedShortcutGroups.delete(group)
      shortcutError.set(failedShortcutGroups.size ? 'shortcutsFailed' : null)
    },
    labelForTarget: target => t({ newTab: 'addBoard', closeTab: 'closeBoard', openQuickSession: 'findSession',
      selectTabAt: 'desk', moveTab: target.args?.[0] < 0 ? 'previous' : 'next' }[target.action] ?? 'strip') + (target.action === 'selectTabAt' ? ' ' + (target.args[0] + 1) : ''),
  })
  const offDenShortcuts = installDenShortcuts(ctx.shortcuts, { actions, t,
    isObscured,
    width: () => [denRailWidth.getSnapshot(), window.innerWidth],
    report: code => {
      if (code) failedShortcutGroups.add('desk'); else failedShortcutGroups.delete('desk')
      shortcutError.set(failedShortcutGroups.size ? 'shortcutsFailed' : null)
    },
  })
  return () => closeDenResources([
    stopLocalMigration, () => promptSources.dispose?.(), () => promptClient.dispose?.(), () => completion.dispose(), offDropSlot, offDenShortcuts, () => shortcuts.dispose(), () => quickOpen.dispose(), () => actions.dispose(), cleanRefs,
    ...stopViews, ...Array.from(refs.values(), ref => () => ref.release()), () => refs.clear(), () => fileQuotes.dispose(),
    () => fileRuntime.dispose(), () => runtime?.dispose(), () => web.dispose(),
  ]).finally(() => { if (life.hasLiveDraft === fileRuntime.hasDirty) life.hasLiveDraft = null })
}

const DEN_WEB_MESSAGES = Object.freeze({
  invalidUrl: 'denWebInvalidUrl', protectedUrl: 'denWebProtected', unavailable: 'denWebUnavailable',
  storageFailed: 'storageFailed', configInvalid: 'denWebInvalidUrl', preferencesInvalid: 'denWebUnavailable',
  invalidPreference: 'denWebUnavailable', invalidSearchEngine: 'denWebUnavailable', loadFailed: 'denWebFailed',
  openFailed: 'denWebFailed', rendererStopped: 'denWebFailed', nativeUnavailable: 'denWebUnavailable',
})
