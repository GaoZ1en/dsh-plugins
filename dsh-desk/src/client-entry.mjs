import { applyDen } from './den-apply.mjs'
import assets from './client-assets.cjs'
import DEN_TERMINAL_CSS from './vendor/terminal/xterm.css'
import observatory from './appearance/observatory.webp'

// Only DSH can supply the host's React instance. Do not bundle a second renderer.
export function createClient(loadBuiltin, version) {
  const React = loadBuiltin('react')
  const { createPortal } = loadBuiltin('react-dom')
  const runtime = { React, createPortal, DEN_TERMINAL_CSS, observatory, ...assets }
  return {
    name: `koishi-desk@${version}`,
    inject: ['slots', 'locale', 'layout', 'sessions', 'uiWorkspace', 'workspaces', 'shortcuts', 'theme'],
    apply: ctx => applyDen(ctx, runtime),
  }
}
