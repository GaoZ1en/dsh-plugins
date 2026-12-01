import { denNoteScan } from './den-note-engine.mjs'
import { denMathEquationAt } from './den-note-math-input.mjs'

const PREFIX_LIMIT = 2000
const CODE_NODES = new Set(['CodeBlock', 'FencedCode', 'InlineCode'])

export function denNoteCompletionKeydown(event, navigator) {
  // Chromium uses `macOS` in Client Hints, while the legacy value is `MacIntel`.
  const mac = [navigator?.userAgentData?.platform, navigator?.platform].some(value => typeof value === 'string' && /^mac/iu.test(value))
  if (event.isTrusted !== true || !(event.key === ' ' || event.key === 'Spacebar' || event.code === 'Space')
    || !event.shiftKey || event.altKey || (mac ? !event.metaKey || event.ctrlKey : !event.ctrlKey || event.metaKey)
    || event.isComposing || event.keyCode === 229 || event.getModifierState?.('AltGraph')) return null
  return event.repeat ? 'repeat' : 'request'
}

export function denNoteCompletionPrefix(doc, at) {
  let from = Math.max(0, at - PREFIX_LIMIT)
  // A UTF-16 window is also within the character limit. Do not send half an
  // astral character, including when a programmatic caret itself splits one.
  if (/^[\uDC00-\uDFFF]/u.test(doc.sliceString(from, from + 1))) from++
  const prefix = doc.sliceString(from, at)
  return prefix.trim() && prefix.isWellFormed() ? prefix : ''
}

// Supply only a fixed syntax category, never the suffix or document identity.
// If the Markdown parser has not reached the caret, use the local scan instead
// of blocking an intentional completion (e.g. inside a long fenced code block).
function syntaxAt(assets, state, at, scan, text) {
  const protectedSpan = scan.protectedSpans.find(({ from, to, kind, inline }) =>
    (kind === 'yaml' || kind === 'code') && from <= at && (inline ? at < to : at <= to))
  if (protectedSpan) return protectedSpan.kind === 'yaml' ? 'yaml' : protectedSpan.inline ? 'inline-code' : 'code'
  const math = scan.math.find(({ from, to, kind }) => from <= at && (at < to || at === to && kind.startsWith('open')))
  if (math) return ['block', 'openBlock'].includes(math.kind) ? 'block-math' : 'inline-math'
  const equation = denMathEquationAt(text, at, scan)
  if (equation) return equation.kind === 'block' ? 'block-math' : 'inline-math'
  for (const side of [-1, 0, 1]) {
    for (let node = assets.syntaxTree(state).resolveInner(at, side); node; node = node.parent) {
      if (CODE_NODES.has(node.name) && (node.name !== 'InlineCode' || at < node.to)) return node.name === 'InlineCode' ? 'inline-code' : 'code'
    }
  }
  return 'prose'
}

// The field is the only owner of the active request and rendered ghost. A
// transaction's effects are pure: previewing a transaction can't abort work.
export function createDenNoteCompletion(a, { scope, getScan, onStatus, invalidated } = {}) {
  const { Decoration, EditorView, StateEffect, StateField, ViewPlugin, WidgetType } = a
  const set = StateEffect.define()
  class Ghost extends WidgetType {
    constructor(text) { super(); this.text = text }
    eq(other) { return this.text === other.text }
    get lineBreaks() { return this.text.split('\n').length - 1 }
    toDOM(view) {
      const node = view.dom.ownerDocument.createElement('span')
      node.className = 'kden-note-ghost'
      node.setAttribute('aria-hidden', 'true')
      for (const [i, line] of this.text.split('\n').entries()) {
        if (i) node.append(node.ownerDocument.createElement('br'))
        node.append(line)
      }
      return node
    }
  }
  const field = StateField.define({
    create: () => null,
    update(previous, tr) {
      if (tr.docChanged || (tr.selection && !tr.selection.eq(tr.startState.selection)) || tr.reconfigured || invalidated?.(tr)) return null
      const status = tr.effects.find(effect => effect.is(set))
      return status ? status.value : previous
    },
    provide: field => EditorView.decorations.from(field, active => active?.decorations ?? Decoration.none),
  })
  const theme = EditorView.theme({
    '.kden-note-ghost': { color: 'var(--dsw-alias-label-secondary)', fontStyle: 'italic', whiteSpace: 'pre-wrap', userSelect: 'none', pointerEvents: 'none', overflowWrap: 'anywhere' },
  })

  // This port also runs on real EditorState transactions without constructing a
  // browser when testing expiry, decoration, and isolated undo behavior.
  function connect({ state, dispatch, binding, report }) {
    let disposed = false, observed = null
    const active = () => state().field(field, false)
    const publish = status => {
      if (!report) return
      queueMicrotask(() => { if (!disposed && observed === status) report(status?.phase ?? null, status?.text ?? '') })
    }
    function observe() {
      const next = active() ?? null
      if (next === observed) return
      const previous = observed
      observed = next
      if (previous?.phase === 'pending' && previous.request !== next?.request) previous.request.abort.abort()
      publish(next)
    }
    function write(spec) {
      dispatch(spec)
      observe()
    }
    function dismiss() {
      if (disposed || !active()) return false
      write({ effects: set.of(null) })
      return true
    }
    function context() {
      const current = state(), { ranges, main } = current.selection
      if (disposed || current.readOnly || ranges.length !== 1 || !main.empty) return null
      const owner = binding()
      return typeof owner?.request === 'function' ? { ...owner, state: current, at: main.head } : null
    }
    function syntax({ state, at }) {
      const text = state.doc.toString(), scan = getScan?.(state) ?? denNoteScan(text)
      return syntaxAt(a, state, at, scan, text)
    }
    function matches(request, current = context()) {
      return !!current && request.at === current.at && request.doc === current.state.doc && request.send === current.request
        && Object.is(request.key, current.key) && Object.is(request.owner, current.owner)
    }
    function refresh() {
      const old = active()
      if (!old?.request) return
      const now = context()
      if (!matches(old.request, now)) dismiss()
    }
    function request() {
      const current = context()
      if (disposed) return false
      if (!current) { write({ effects: set.of({ phase: 'blocked' }) }); return true }
      const { state, at } = current
      const prefix = denNoteCompletionPrefix(state.doc, at)
      if (!prefix) { write({ effects: set.of({ phase: 'noContext' }) }); return true }
      const old = active()
      if (old?.phase === 'pending' && matches(old.request, current)) return true // key repeat must not send again
      const req = { at, doc: state.doc, send: current.request, owner: current.owner, key: current.key, abort: new AbortController() }
      write({ effects: set.of({ request: req, phase: 'pending' }) })
      function finish(value, failure) {
        if (disposed || req.abort.signal.aborted || active()?.request !== req) return
        const now = context()
        if (!matches(req, now) || failure?.name === 'AbortError') { dismiss(); return }
        const raw = typeof value === 'string' ? value : value?.text
        const valid = typeof raw === 'string' && raw.isWellFormed() && !raw.includes('\0')
        const text = !failure && valid && raw.trim() ? raw.replace(/\r\n?/gu, '\n') : ''
        const phase = ['notConfigured', 'busy', 'timeout', 'noTextBudget', 'adapterStalled', 'contextLimit', 'providerRateLimited', 'providerQuota'].includes(failure?.code) ? failure.code
          : failure?.name === 'TimeoutError' ? 'timeout' : failure || !valid ? 'error' : text ? value?.limited ? 'shownLimited' : 'shown' : 'empty'
        const decorations = text ? Decoration.set([Decoration.widget({ widget: new Ghost(text), side: 1 }).range(at)]) : Decoration.none
        write({ effects: set.of({ request: req, phase, text, decorations }), scrollIntoView: Boolean(text) })
      }
      if (!disposed && active()?.request === req && matches(req)) {
        // Never pass the selection, filename, suffix, or live editor to the transport.
        const reject = error => finish(null, error)
        try { Promise.resolve(req.send(prefix, req.abort.signal, syntax(current))).then(value => finish(value), reject) }
        catch (error) { reject(error) }
      } else if (active()?.request === req) dismiss()
      return true
    }
    function accept() {
      const old = active()
      if (!old?.text || !['shown', 'shownLimited'].includes(old.phase)) return false
      const now = context()
      if (!matches(old.request, now)) { dismiss(); return false }
      const { at } = now, { text } = old
      write({ changes: { from: at, insert: text }, selection: { anchor: at + text.length },
        scrollIntoView: true, userEvent: 'input.complete', annotations: a.isolateHistory.of('full') })
      // The note provider can reject a write (e.g. oversized draft). Don't leave
      // a stale ghost after Tab, or allow Tab to act again after that rejection.
      if (active() === old) dismiss()
      return true
    }
    function dispose() {
      if (disposed) return
      disposed = true
      if (observed?.phase === 'pending') observed.request.abort.abort()
      if (observed) report?.(null)
      observed = null
    }
    return { request, accept, dismiss, refresh, observe, dispose }
  }
  const plugin = ViewPlugin.fromClass(class {
    constructor(view) {
      this.controller = connect({ state: () => view.state, dispatch: spec => view.dispatch(spec),
        binding: () => view.hasFocus && !view.composing && !view.compositionStarted ? scope?.(view) : null,
        report: onStatus })
      this.window = view.dom.ownerDocument.defaultView
      this.cancel = () => this.controller.dismiss()
      this.window?.addEventListener('blur', this.cancel)
      this.window?.addEventListener('pagehide', this.cancel)
    }
    update() { this.controller.observe() }
    destroy() {
      this.window?.removeEventListener('blur', this.cancel)
      this.window?.removeEventListener('pagehide', this.cancel)
      this.controller.dispose()
    }
  })
  const controller = view => view.plugin(plugin)?.controller
  const events = EditorView.domEventObservers({
    blur: (_event, view) => { controller(view)?.dismiss() },
    compositionstart: (_event, view) => { controller(view)?.dismiss() },
  })
  const trigger = a.Prec.highest(EditorView.domEventHandlers({
    keydown(event, view) {
      const action = denNoteCompletionKeydown(event, view.dom.ownerDocument.defaultView?.navigator)
      return action === 'repeat' || (action === 'request' && (controller(view)?.request() ?? false))
    },
  }))
  // An explicitly requested ghost gets first Tab/Escape while it is present.
  // With no completion these handlers return false for the normal note keys.
  const shortcut = a.Prec.highest(a.keymap.of([
    { key: 'Tab', run: view => controller(view)?.accept() ?? false },
    { key: 'Escape', run: view => controller(view)?.dismiss() ?? false },
  ]))
  return { connect, field, extensions: [field, theme, plugin, events, trigger, shortcut],
    refresh: view => controller(view)?.refresh() }
}
