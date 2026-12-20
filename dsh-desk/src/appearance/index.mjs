import { FRAME_STYLE } from './chrome.mjs'
import { registerObservatory } from './observatory.mjs'
import { installPalette } from './palette.mjs'
import { REASONING_STYLE, registerReasoning } from './reasoning.mjs'

// Release the actual token layer or slot when disabled: another contribution
// must be able to take its place. Unrelated edits never restack the palette.
function whileEnabled(prefs, key, install) {
  let release
  const sync = () => {
    if (prefs.getSnapshot()[key]) release ??= install()
    else if (release) { release(); release = undefined }
  }
  sync()
  const stop = prefs.subscribe(sync)
  return () => { stop(); release?.() }
}

export function registerDeskAppearance(ctx, React, prefs, observatory) {
  const { slots } = ctx
  const AppearanceStyle = () => {
    const { frame, reasoning } = React.useSyncExternalStore(prefs.subscribe, prefs.getSnapshot)
    const css = [frame && FRAME_STYLE, reasoning && REASONING_STYLE].filter(Boolean).join('\n')
    return css ? React.createElement('style', null, css) : null
  }
  slots.inject('shell.overlay', () => slots.register({
    name: 'shell.overlay', id: 'koishi-den-appearance', order: -92,
  }, AppearanceStyle))
  ctx.effect(() => whileEnabled(prefs, 'reasoning', () => registerReasoning(slots, React)))
  ctx.effect(() => whileEnabled(prefs, 'palette', () => installPalette(ctx.theme)))
  ctx.effect(() => whileEnabled(prefs, 'observatory', () => registerObservatory(slots, React, observatory)))
}
