import { registerDeskAppearance } from './appearance/index.mjs'
import { normalizeWebUrl } from './core.mjs'
import { activateDenClient, closeDenResources, denClientLifetime } from './den-client-lifetime.mjs'
import { createDenActions } from './den-controller.mjs'
import { createDenState } from './den-state.mjs'
import { createDenUI } from './den-ui.mjs'
import { createDenDropRouter, installDenNativeDropSlot } from './den-safety.mjs'
import { createDeskPreferences } from './preferences.mjs'
import { createDeskSettings } from './settings/view.mjs'
import { createDeskDocuments } from './runtime/documents.mjs'
import { connectDeskTools, createDeskHost } from './runtime/host.mjs'
import { createMemoryUI } from './memory-ui/index.mjs'
import { createMemoryClient, registerMemoryHealth } from './runtime/memory.mjs'
import { mountDeskPrompts } from './runtime/prompts.mjs'
import { connectDeskSessions } from './runtime/sessions.mjs'
import { installDeskShortcuts } from './runtime/shortcuts.mjs'
import { registerDeskLocale, registerDeskSlots } from './runtime/slots.mjs'
import { createDeskSurfaces } from './runtime/surfaces.mjs'

export { startDenLocalPathMigration } from './runtime/documents.mjs'
export { registerDenPromptInspect } from './runtime/prompts.mjs'

export function applyDen(ctx, assets, win = globalThis.window) {
  const life = denClientLifetime(win)
  return activateDenClient(ctx, life, () => {
    const releases = []
    const stop = () => closeDenResources(releases.splice(0).reverse())
    try {
      mountDesk(ctx, createDeskHost(ctx, win), assets, life, release => releases.push(release))
      return stop
    } catch (error) {
      // Startup failed before activateDenClient could own our disposer. Drain
      // every acquired resource and keep the next generation behind the drain.
      let finish
      const barrier = new Promise(resolve => { finish = resolve })
      life.stopping = barrier
      const drained = () => {
        if (life.stopping === barrier) life.stopping = null
        finish()
      }
      void stop().then(drained, drained)
      throw error
    }
  })
}

function mountDesk(ctx, host, assets, life, onStop) {
  const { React, createPortal } = assets
  const { locale, t } = registerDeskLocale(ctx)
  const deskPrefs = createDeskPreferences(host.storage, host.win)
  const store = createDenState({
    storage: host.storage, mint: () => globalThis.crypto.randomUUID(),
    validateUrl: url => normalizeWebUrl(url, host.forbiddenOrigins), defaultDeskName: t('defaultDesk'),
  })
  const documents = createDeskDocuments(host, store, life, assets, onStop, deskPrefs)
  const surfaces = createDeskSurfaces(ctx, host, store, t, assets, onStop)
  const sessions = connectDeskSessions(ctx, host, store, onStop)
  const actions = createDenActions({ store, deskPrefs, ...sessions.controller, ...documents.controller, ...surfaces.controller })
  onStop(() => actions.dispose())

  const { WebSurface, PinForm, view } = surfaces.connect(actions)
  const { toolsHosting, resolveNativeClose } = connectDeskTools(ctx, store, onStop)
  const PromptSessionScope = mountDeskPrompts(ctx, host, assets, locale, onStop)
  // Stock rc.5 listens for drops on the document, not on each occurrence.
  // Keep its intake and scope it to one embedded composer, never to focus.
  const slots = ctx.slots
  if (slots.entries && slots.entriesOfSlot && slots.subscribe) {
    const drag = ctx.get('fileDrag')
    const router = createDenDropRouter({ readFileDrag: typeof drag?.read === 'function' ? data => drag.read(data) : undefined })
    onStop(installDenNativeDropSlot(React, slots, { router, scope: PromptSessionScope }))
    onStop(router.install(host.win, () => actions.notice.set('dropUnavailable')))
  }
  const { QuickOpen, controls } = installDeskShortcuts({ host, actions, resolveNativeClose, t, React, onStop })
  const ui = createDenUI(React, {
    store, deskPrefs, actions, createPortal, locale, PromptSessionScope, toolsHosting, rightbar: ctx.get('sidebarRight'),
    ...sessions.view, ...documents.view, pickFile: documents.pickFile(actions), ...view, ...controls,
  })
  const memory = createMemoryClient(host.win)
  onStop(() => memory.dispose())
  registerMemoryHealth(ctx, memory)
  const { MemorySwitch, MemorySettings } = createMemoryUI(React, { memory, createPortal })
  const Settings = createDeskSettings(React, { deskPrefs, web: view.web, PinForm, SnippetConfig: documents.settings(actions), MemorySettings })
  registerDeskSlots(ctx.slots, assets, {
    ...ui, Settings, MemorySwitch, QuickOpen, WebSurface, TerminalBody: view.TerminalBody,
  })
  registerDeskAppearance(ctx, React, deskPrefs)
}
