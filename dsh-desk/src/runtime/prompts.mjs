import { createDenPromptClient } from '../den-prompt-client.mjs'
import { createDenPromptPicker } from '../den-prompt-picker.mjs'
import { createDenPromptSources } from '../den-prompt-sources.mjs'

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

export function mountDeskPrompts(ctx, { win, workspaceFiles }, { React, createPortal }, locale, onStop) {
  const Scope = React.createContext(null)
  const client = createDenPromptClient(win)
  onStop(() => client.dispose())
  registerDenPromptInspect(ctx, client.list)
  const sources = createDenPromptSources(ctx, React, { Scope, locale })
  onStop(() => sources.dispose())
  const PromptButton = createDenPromptPicker(React, { client, sources, Scope, locale, createPortal, workspaceFiles })
  ctx.slots.inject('conversation.input.right', () => ctx.slots.register({
    name: 'conversation.input.right', id: 'koishi-den-prompts', order: 10,
  }, PromptButton))
  return Scope
}
