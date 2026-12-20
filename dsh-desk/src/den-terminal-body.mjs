const DEN_TERMINAL_COPY = Object.freeze({
  zh: { idle: '未启动', retryStart: '重试启动', reconnect: '重新连接', takeControl: '接管输入', connecting: '连接中', creating: '启动中', closing: '正在结束终端',
    disconnected: '已断开', unavailable: '终端不可用', missing: '终端已失效', exited: '已退出（{code}）', failed: '终端操作失败',
    inputRejected: '终端无法发送本次输入', readOnly: '只读', label: '终端', removeBoard: '仅移除栏（不结束终端）' },
  en: { idle: 'Not started', retryStart: 'Retry Start', reconnect: 'Reconnect', takeControl: 'Take Control', connecting: 'Connecting', creating: 'Starting', closing: 'Closing terminal',
    disconnected: 'Disconnected', unavailable: 'Terminal unavailable', missing: 'Terminal no longer available', exited: 'Exited ({code})',
    failed: 'Terminal operation failed', inputRejected: 'Terminal could not send this input', readOnly: 'Read only', label: 'Terminal', removeBoard: 'Remove board only (leave terminal running)' },
})

const DEN_TERMINAL_BODY_CSS = `
.den-terminal-body{height:100%;min-height:0;min-width:0;display:flex;flex-direction:column;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary)}
.den-terminal-body[hidden]{display:none}
.den-terminal-status{display:flex;align-items:center;gap:8px;flex:none;padding:8px 12px;font-size:12px;color:var(--dsw-alias-label-secondary)}
.den-terminal-status[data-error]{color:var(--dsw-alias-state-error-primary)}
.den-terminal-status button{font:inherit;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);border-radius:6px;padding:4px 8px;cursor:pointer}
.den-terminal-status button:hover{background:var(--dsw-alias-interactive-bg-hover)}
.den-terminal-status button:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.den-terminal-body[data-empty] .den-terminal-status{flex:1;flex-direction:column;justify-content:center;gap:10px}
.den-terminal-body[data-empty] .den-terminal-status button{padding:6px 12px;border-radius:8px;font-weight:600}
.den-terminal-status svg{flex:none;color:var(--dsw-alias-label-secondary)}
.den-terminal-screen{flex:1;min-width:0;min-height:0;overflow:hidden;padding:10px 12px;box-sizing:border-box;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary)}
.den-terminal-screen>.xterm{height:100%}
`
const DEN_TERMINAL_GESTURES = ['keydown', 'beforeinput', 'paste', 'compositionend', 'drop', 'mousedown', 'touchstart']
const DEN_TERMINAL_FOCUS_REPORTS = new Set(['\x1b[I', '\x1b[O'])

export function denTerminalLinkUrl(value) {
  if (typeof value !== 'string' || !/^https?:\/\/[^/?#@]+(?:[/?#]|$)/iu.test(value)
    || /[\s\\\u0000-\u001f\u007f-\u009f]/u.test(value)) return null
  try {
    const url = new URL(value)
    return url.hostname && !url.username && !url.password ? url.href : null
  } catch { return null }
}

export function denActivateTerminalLink(event, value, open) {
  if (event?.isTrusted !== true || event.button !== 0 || event.defaultPrevented) return false
  const url = denTerminalLinkUrl(value)
  return url !== null && typeof open === 'function' && open(url) === true
}

function denTerminalLabel(language, translate, key, parameters = {}) {
  const full = `terminal.${key}`
  const value = translate?.(full, parameters)
  if (typeof value === 'string' && value && value !== full && !value.endsWith(`.${full}`)) return value
  return DEN_TERMINAL_COPY[String(language).toLowerCase().startsWith('en') ? 'en' : 'zh'][key]
    .replace(/\{(\w+)\}/gu, (_, name) => String(parameters[name] ?? ''))
}

function denTerminalWrite(xterm, data, signal) {
  if (signal.aborted) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const done = () => { signal.removeEventListener('abort', done); resolve() }
    signal.addEventListener('abort', done, { once: true })
    try { xterm.write(data, done) } catch (error) {
      signal.removeEventListener('abort', done)
      reject(error)
    }
  })
}

export async function denTerminalPaint(xterm, frame, signal) {
  if (frame.type === 'state') {
    if (!signal.aborted && (xterm.cols !== frame.info.cols || xterm.rows !== frame.info.rows)) xterm.resize(frame.info.cols, frame.info.rows)
    return
  }
  if (frame.type !== 'snapshot') return denTerminalWrite(xterm, frame.data, signal)
  // Abort releases the renderer, not the bytes already in this xterm's FIFO.
  // Drain them before reset; VT CAN also terminates any half-parsed escape.
  await denTerminalWrite(xterm, '\x18', signal)
  if (signal.aborted) return
  xterm.reset()
  xterm.resize(frame.info.cols, frame.info.rows)
  return denTerminalWrite(xterm, frame.screen, signal)
}

const DEN_TERMINAL_FONTS = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'
function denTerminalFamily(theme) {
  const family = theme?.fontFamilies?.terminal
  return family ? family + ', ' + DEN_TERMINAL_FONTS : DEN_TERMINAL_FONTS
}

// The bundled xterm default is 15 CSS pixels. Desk uses one size smaller.
export function denTerminalFontSize(preferred) {
  return Math.max(6, (Number.isFinite(preferred) ? preferred : 15) - 1)
}

/** Terminal assets may be a lazy synchronous factory; an idle board does not evaluate them. */
export function createDenTerminalBody(React, runtime, assets) {
  const { createElement: h, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } = React
  const idle = Object.freeze({ phase: 'failed', writable: false, issue: 'unavailable' })
  const noop = () => () => {}
  let constructors
  const load = () => {
    const loaded = constructors ?? (typeof assets === 'function' ? assets() : assets)
    if (typeof loaded?.Terminal !== 'function' || typeof loaded?.FitAddon !== 'function') throw new Error('Terminal assets unavailable')
    return constructors = loaded
  }

  const noTheme = () => undefined
  return function DenTerminalBody({ board, visible = true, t, language = 'zh', useTheme = noTheme, onRetryTerminal, onOpenLink, onRemoveTerminal }) {
    const theme = useTheme(snapshot => snapshot)
    const { id, sessionId, terminalId, terminalAttemptId } = board
    const model = useMemo(() => {
      try { return runtime.view(board) } catch { return null }
    }, [id, sessionId, terminalId, terminalAttemptId])
    const state = useSyncExternalStore(model?.subscribe ?? noop, model?.getSnapshot ?? (() => idle), model?.getSnapshot ?? (() => idle))
    const [setupFailed, setSetupFailed] = useState(false)
    const nodeRef = useRef(null)
    const screen = useRef(null)
    const current = useRef(null)
    current.current = { state, visible, theme, onOpenLink }
    const hasTerminal = Boolean(terminalId || state.info)
    const label = (key, params) => denTerminalLabel(language, t, key, params)
    const screenLabel = label('label')

    useLayoutEffect(() => {
      if (!model || !hasTerminal) return
      const node = nodeRef.current
      if (!node) return
      let xterm
      let fit
      let input
      let observer
      let gestureAt = Number.NEGATIVE_INFINITY
      let frame = null
      const win = node.ownerDocument.defaultView
      const measure = () => {
        const { visible: shown, state: live, theme: palette } = current.current
        if (!xterm || !fit || !shown || !node.clientWidth || !node.clientHeight) return
        const style = win.getComputedStyle(node)
        if (xterm.options.theme?.background !== style.backgroundColor || xterm.options.theme?.foreground !== style.color) {
          xterm.options.theme = { background: style.backgroundColor, foreground: style.color, cursor: style.color }
        }
        const fontFamily = denTerminalFamily(palette)
        if (xterm.options.fontFamily !== fontFamily) xterm.options.fontFamily = fontFamily
        const fontSize = denTerminalFontSize(palette?.fontSizes?.terminal)
        if (xterm.options.fontSize !== fontSize) xterm.options.fontSize = fontSize
        if (!live.info || !live.environment) return
        // Resize the displayed emulator only when the Host publishes applying
        // that size. A resize queued behind a paste cannot jump ahead on screen.
        if (xterm.cols !== live.info.cols || xterm.rows !== live.info.rows) xterm.resize(live.info.cols, live.info.rows)
        if (!live.writable) return
        const size = fit.proposeDimensions()
        if (!size) return
        const cols = Math.min(size.cols, live.environment.maxCols)
        const rows = Math.min(size.rows, live.environment.maxRows)
        if (cols < 2 || rows < 1) return
        model.resize(cols, rows)
      }
      const schedule = () => {
        if (frame !== null) return
        frame = win.requestAnimationFrame(() => { frame = null; measure() })
      }
      const rememberGesture = event => { if (event.isTrusted) gestureAt = win.performance.now() }
      const cleanup = () => {
        observer?.disconnect()
        if (frame !== null) win.cancelAnimationFrame(frame)
        for (const event of DEN_TERMINAL_GESTURES) node.removeEventListener(event, rememberGesture, true)
        input?.dispose()
        xterm?.dispose()
        screen.current = null
      }
      try {
        const { Terminal, FitAddon } = load()
        xterm = new Terminal({ disableStdin: true, cursorBlink: true, minimumContrastRatio: 4.5,
          // OSC text never navigates; an intentional click uses the Desk's web route.
          linkHandler: { activate(event, value) {
            const live = current.current
            if (live.visible) denActivateTerminalLink(event, value, url => live.onOpenLink?.(id, url))
          }, allowNonHttpProtocols: false },
          fontFamily: denTerminalFamily(current.current.theme),
          fontSize: denTerminalFontSize(current.current.theme?.fontSizes?.terminal), scrollback: 1000 })
        fit = new FitAddon()
        xterm.loadAddon(fit)
        xterm.open(node)
        for (const event of DEN_TERMINAL_GESTURES) node.addEventListener(event, rememberGesture, { capture: true, passive: true })
        input = xterm.onData(data => {
          if (!current.current.visible) return
          const typed = win.performance.now() - gestureAt < 250 && !DEN_TERMINAL_FOCUS_REPORTS.has(data)
          model.write(data, typed)
        })
        if (typeof win.ResizeObserver === 'function') {
          observer = new win.ResizeObserver(schedule)
          observer.observe(node)
        }
        screen.current = { xterm, schedule }
        setSetupFailed(false)
        schedule()
      } catch {
        cleanup()
        setSetupFailed(true)
        return
      }
      return cleanup
    }, [model, hasTerminal])

    useLayoutEffect(() => {
      if (!visible || !model || !screen.current) return
      const { xterm } = screen.current
      return model.mount((frame, signal) => denTerminalPaint(xterm, frame, signal))
    }, [model, hasTerminal, visible])

    useLayoutEffect(() => {
      const target = screen.current
      if (!target) return
      target.xterm.options.disableStdin = !visible || !state.writable
      if (state.environment) target.xterm.options.scrollback = state.environment.scrollback
      target.xterm.textarea?.setAttribute('aria-label', screenLabel)
      target.schedule()
    }, [model, hasTerminal, visible, state.writable, state.info?.cols, state.info?.rows, state.environment, screenLabel, theme])

    let status
    let action
    const issue = setupFailed ? 'unavailable' : state.issue
    if (issue) status = label(issue)
    else if (state.phase === 'creating' || state.phase === 'connecting' || state.phase === 'disconnected' || state.phase === 'closing'
      || (!hasTerminal && state.phase === 'idle')) status = label(state.phase)
    else if (state.info?.state === 'exited') status = label('exited', { code: state.info.exitCode ?? '—' })
    else if (state.info?.state === 'failed') status = label('failed')
    else if (state.phase === 'connected' && state.info?.state === 'running' && !state.writable) status = label('readOnly')
    if (model && onRetryTerminal && !hasTerminal && (state.phase === 'idle' || state.phase === 'failed')) {
      action = { title: label('retryStart'), run: () => onRetryTerminal(id) }
    } else if (hasTerminal && !setupFailed && issue !== 'missing' && (state.phase === 'failed' || state.phase === 'disconnected')) {
      action = { title: label('reconnect'), run: model?.reconnect }
    } else if (state.phase === 'connected' && state.info?.state === 'running' && !state.writable) {
      action = { title: label('takeControl'), run: model?.reconnect }
    }
    const canRemove = typeof onRemoveTerminal === 'function' && (setupFailed || ['failed', 'disconnected'].includes(state.phase))
    return h('section', { className: 'den-terminal-body', 'aria-label': screenLabel, hidden: !visible, inert: !visible, 'data-empty': !hasTerminal ? '' : undefined },
      h('style', null, DEN_TERMINAL_BODY_CSS),
      (status || action || canRemove) && h('div', { className: 'den-terminal-status', 'data-error': issue ? '' : undefined },
        !hasTerminal && h('svg', { width: 24, height: 24, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }, h('path', { d: 'M4 5h16v14H4zM8 9l3 3-3 3m5 0h3' })),
        status && h('span', { role: issue ? 'alert' : 'status' }, status), action?.run && h('button', { type: 'button', onClick: action.run }, action.title),
        canRemove && h('button', { type: 'button', onClick: () => onRemoveTerminal(id) }, label('removeBoard'))),
      hasTerminal && h('div', { className: 'den-terminal-screen', ref: nodeRef }))
  }
}
