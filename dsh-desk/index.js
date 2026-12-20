import { readFile } from 'node:fs/promises'
import { denDeskLocalWebOrigin, installDenDeskLocalOrigin } from './src/den-host-local-origin.mjs'
import { DenNoteCompletionConfig, mountDenNoteCompletion, DEN_NOTE_COMPLETION_ROUTE, DEN_NOTE_COMPLETION_STATUS_ROUTE } from './src/den-host-note-completion.mjs'
import { mountDenPromptLibrary, DEN_PROMPT_ROUTE } from './src/den-host-prompt-route.mjs'
import { DEN_PDF_ASSET_BASE } from './src/den-pdf-model.mjs'

export const Config = DenNoteCompletionConfig
export { DEN_PDF_ASSET_BASE }

// Only these packaged scripts, never a requested local path or PDF file.
const pdfAssets = ['pdf.min.mjs', 'pdf.worker.min.mjs', 'jbig2_nowasm_fallback.js']

export function apply(ctx, config) {
  // The Desk can still attach in Client-only compositions without the PDF engine.
  ctx.inject(['webServer'], scoped => {
    for (const name of pdfAssets) {
      const asset = new URL(`./src/vendor/pdf/${name}`, import.meta.url)
      scoped.effect(() => scoped.webServer.register({ kind: 'exact', path: DEN_PDF_ASSET_BASE + name,
        async resource(request) {
          if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } })
          try {
            const bytes = await readFile(asset)
            return new Response(request.method === 'HEAD' ? null : bytes, { headers: {
              'Content-Type': 'text/javascript; charset=utf-8', 'Content-Length': String(bytes.length),
              'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff',
              'Cross-Origin-Resource-Policy': 'same-origin',
            } })
          } catch { return new Response(null, { status: 404 }) }
        },
      }))
    }
    scoped.inject(['connection'], local => local.effect(() => installDenDeskLocalOrigin(local, denDeskLocalWebOrigin(scoped.webServer),
      [DEN_PROMPT_ROUTE, DEN_PROMPT_ROUTE + '/mutate', DEN_NOTE_COMPLETION_ROUTE, DEN_NOTE_COMPLETION_STATUS_ROUTE])))
    if (config?.completionProvider && config.completionModel) {
      scoped.inject(['connection', 'connection.authentication', 'llm'], local => {
        local.effect(() => mountDenNoteCompletion(local, config))
      })
    }
    scoped.inject?.(['connection', 'connection.authentication', 'profileContext'], local => {
      local.effect(() => mountDenPromptLibrary({ webServer: scoped.webServer, connection: local.connection }, { profileDir: local.profileContext.dir }))
    })
  })
}
