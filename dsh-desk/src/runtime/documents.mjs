import { denActive } from '../den-controller.mjs'
import { createDenFileCoordinator } from '../den-file-catalog.mjs'
import { createDenFileRuntime } from '../den-file-model.mjs'
import { createDenFileQuoteRouter } from '../den-file-quote.mjs'
import { createDenNoteCompletionClient } from '../den-note-completion-client.mjs'
import { denImportObsidianLatexSuite, denReadNoteProfile } from '../den-note-import.mjs'
import { createDenNotePositionStore } from '../den-note-position-store.mjs'
import { createDenNotePrefs, createDenNoteSettingsView } from '../den-note-settings.mjs'
import { createDenNoteView } from '../den-note-view.mjs'
import { DEN_PDF_ASSET_BASE } from '../den-pdf-model.mjs'
import { createDenPdfView } from '../den-pdf-view.mjs'

// Import on first PDF only. A failed load must not poison the next open.
export function createDeskPdfLoader(win, load = url => import(url)) {
  let engine
  return () => {
    engine ??= Promise.resolve().then(async () => {
      const base = new URL(DEN_PDF_ASSET_BASE, win.location.href)
      const pdf = await load(new URL('pdf.min.mjs', base).href)
      pdf.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.mjs', base).href
      return pdf
    }).catch(error => { engine = null; throw error })
    return engine
  }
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

export function createDeskFilePicker(chooseLocalFile, store, actions) {
  return async (input, { detail, deskId, fileBoardId, signal } = {}) => {
    try {
      const grant = await chooseLocalFile(input, { signal })
      if (!grant) return null
      if (signal?.aborted || actions.modal.getSnapshot() !== detail || denActive(store.getSnapshot()).desk?.id !== deskId) {
        await grant.release?.()
        return null
      }
      return await actions.openPickedFile(grant, fileBoardId)
    } catch { return false }
  }
}

export function createDeskDocuments(host, store, life, { React, loadDenNoteAssets }, onStop, deskPrefs) {
  const { win, storage, nativeDocument, workspaceFiles, workspaceReader, chooseLocalFile } = host
  const fileRuntime = createDenFileRuntime({ recovery: life.recovery })
  life.hasLiveDraft = fileRuntime.hasDirty
  onStop(async () => {
    try { await fileRuntime.dispose() }
    finally { if (life.hasLiveDraft === fileRuntime.hasDirty) life.hasLiveDraft = null }
  })
  onStop(startDenLocalPathMigration(store, nativeDocument, life.recovery))
  const positions = createDenNotePositionStore(storage)
  const fileCoordinator = createDenFileCoordinator({ runtime: fileRuntime, nativeDocument, positions })
  const notePositions = {
    get: positions.get,
    set: (id, value) => fileCoordinator.ownsNote(id) && positions.set(id, value),
    remember: (id, value) => fileCoordinator.ownsNote(id) && positions.remember(id, value),
  }
  const fileQuotes = createDenFileQuoteRouter()
  onStop(() => fileQuotes.dispose())
  const snippetPrefs = createDenNotePrefs(storage, win)
  const completion = createDenNoteCompletionClient(win)
  onStop(() => completion.dispose())
  const syncEditor = () => {
    const { autosaveMs, completion: enabled } = deskPrefs.getSnapshot()
    fileRuntime.setAutosaveDelay(autosaveMs)
    completion.setEnabled(enabled)
  }
  syncEditor()
  onStop(deskPrefs.subscribe(syncEditor))
  const Note = createDenNoteView(React, { loadEditor: loadDenNoteAssets,
    requestCompletion: completion.request, completionReady: completion.ready, completionKey: completion.key })
  const Pdf = createDenPdfView(React, createDeskPdfLoader(win))
  return {
    controller: { fileRuntime, fileCoordinator },
    view: { fileRuntime, fileQuotes, snippetPrefs, Note, Pdf, chooseLocalFile, nativeDocument, notePositions, workspaceFiles, workspaceReader },
    pickFile: actions => createDeskFilePicker(chooseLocalFile, store, actions),
    settings: actions => createDenNoteSettingsView(React, { prefs: snippetPrefs, actions,
      importProfile: denImportObsidianLatexSuite, readProfile: denReadNoteProfile }),
  }
}
