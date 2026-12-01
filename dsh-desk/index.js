import { readFile } from 'node:fs/promises'
import { DenNoteCompletionConfig, mountDenNoteCompletion } from './src/den-host-note-completion.mjs'
import { mountDenPromptLibrary } from './src/den-host-prompt-route.mjs'

export const Config = DenNoteCompletionConfig

// Serve two literal public build assets, never a requested local path or file.
export const DEN_PDF_ASSET_BASE = '/koishi-desk-assets/pdf-6.5.438/'
const pdfAssets = ['pdf.min.mjs', 'pdf.worker.min.mjs']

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
    if (config?.completionProvider && config.completionModel) {
      scoped.inject(['connection', 'llm'], local => {
        local.effect(() => mountDenNoteCompletion(local, config))
      })
    }
    scoped.inject?.(['connection', 'profileContext'], local => {
      local.effect(() => mountDenPromptLibrary({ webServer: scoped.webServer, connection: local.connection }, { profileDir: local.profileContext.dir }))
    })
  })
}
