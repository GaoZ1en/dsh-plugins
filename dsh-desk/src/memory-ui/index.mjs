import { createResourceHook } from './resource.mjs'
import { createSettings } from './settings.mjs'
import { MODES } from './text.mjs'

export { MEMORY_TEXT } from './text.mjs'

const SWITCH_CSS = `
.kden-memory-switch{display:inline-flex;align-items:center;max-width:100%;min-width:0;gap:2px;vertical-align:middle;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.4;border-radius:6px}
.kden-memory-switch :is(select,button){appearance:auto;field-sizing:content;min-width:0;max-width:100%;height:26px;padding-inline:5px;border:0;border-radius:6px;font:inherit;color:inherit;background:transparent;text-overflow:ellipsis;white-space:nowrap;overflow:hidden;cursor:pointer}
.kden-memory-switch button{appearance:none;color:var(--dsw-alias-state-error-primary)}
.kden-memory-switch option{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-1)}
.kden-memory-switch :is(select,button):hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.kden-memory-switch :is(select,button):focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.kden-memory-switch select:disabled{appearance:none;cursor:default;opacity:1}
.kden-memory-switch svg{flex:none}
`

export function createMemoryUI(React, { memory }) {
  const { createElement: h } = React
  const useResource = createResourceHook(React, memory)

  // A native picker stays attached to its own composer, including in a narrow
  // or scrolled board. While pending it shows a status, not the requested mode.
  function picker(t, label, current, state, set) {
    const locked = state.data?.locked
    const pending = state.busy === 'write' ? 'memorySaving' : 'memoryLoading'
    const value = state.busy || state.error ? '' : current ?? ''
    const text = value ? t(MODES[value]) : t(state.error ?? pending)
    const title = `${label} · ${value === 'project' ? t('memoryProjectTitle') : text}${locked ? ' · ' + t('memoryLocked') : ''}`
    return h('select', { value, title, 'aria-label': locked ? title : label, disabled: !value || locked === true,
      'aria-busy': !!state.busy, onChange: e => {
        const mode = e.target.value
        if (value && !locked && mode !== value && Object.hasOwn(MODES, mode)) set(mode)
      } },
    !value && h('option', { value: '', disabled: true }, text),
    Object.entries(MODES).map(([id, key]) => h('option', { key: id, value: id }, t(key))))
  }

  function MemorySwitch({ t, sessionId }) {
    const state = useResource(sessionId ? { action: 'mode', sessionId } : null)
    if (!sessionId) return null
    const label = t('memoryMode')
    const retry = state.error && `${label} · ${t(state.error)} · ${t('memoryRefresh')}`
    return h('span', { className: 'kden-memory-switch', 'aria-live': 'polite' }, h('style', null, SWITCH_CSS),
      !retry && h('svg', { width: 14, height: 14, viewBox: '0 0 16 16', 'aria-hidden': true,
        fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinejoin: 'round', strokeLinecap: 'round' },
      h('path', { d: 'M1.5 5 8 2l6.5 3L8 8zM1.5 8 8 11l6.5-3M1.5 11 8 14l6.5-3' })),
      retry ? h('button', { type: 'button', title: retry, 'aria-label': retry, onClick: state.refresh },
        h('span', { role: 'alert' }, t('settingsMemory')), ' · ', t('memoryRefresh'))
        : picker(t, label, state.data?.mode, state, mode => {
          void state.commit({ action: 'setMode', sessionId, expected: state.data.mode, mode })
        }),
      state.data?.locked && !state.busy && !state.error && h('svg', { width: 13, height: 13, viewBox: '0 0 16 16',
        'aria-hidden': true, fill: 'none', stroke: 'currentColor', strokeWidth: 1.5 },
      h('rect', { x: 3, y: 7, width: 10, height: 7, rx: 2 }), h('path', { d: 'M5 7V5a3 3 0 0 1 6 0v2' })))
  }

  return { MemorySwitch, MemorySettings: createSettings(React, useResource, picker) }
}
