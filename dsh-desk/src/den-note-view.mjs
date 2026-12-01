import { createDenNoteSource, denCmSourceFormat } from './den-note-source.mjs'
import { denNoteScan, denNoteSnippetAt, denNoteTypedSnippet, denNoteVisualSnippet } from './den-note-engine.mjs'
import { DEN_NOTE_MATH_CSS, denPlanNoteMath, denRenderNoteMath } from './den-note-math-render.mjs'
import { createDenNoteMathInput, denNoteFieldStack } from './den-note-math-input.mjs'
import { createDenNoteMarkdown, denMdMathTables } from './den-note-markdown.mjs'
import { denPrepareNotePosition, denCaptureNotePosition, denRestoreNotePosition } from './den-note-position.mjs'
import { createDenNoteCompletion } from './den-note-completion.mjs'

const DEN_NOTE_CSS = `
.kden-note{position:relative;display:flex;flex:1 1 0;flex-direction:column;min-height:0;min-width:0;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-base);overflow:hidden}
.kden-note-completion-status{position:absolute;inline-size:1px;block-size:1px;overflow:hidden;clip-path:inset(50%);pointer-events:none}
.kden-note-completion-status[data-visible]{inset-inline-end:13px;inset-block-end:6px;z-index:2;inline-size:auto;block-size:auto;max-inline-size:calc(100% - 26px);clip-path:none;padding:2px 7px;border-radius:4px;color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-2);font-size:11px}
.kden-note-editor{display:flex;flex:1 1 0;min-height:0;min-width:0}
@supports (height:1cqh) and (container-type:size){.kden-note-editor{container-type:size;--kden-note-tail:45cqh}}
.kden-note-editor>.cm-editor{width:100%;min-width:0;min-height:0}
.kden-note-footer{display:flex;gap:12px;justify-content:space-between;align-items:center;min-height:28px;padding:3px 13px;border-top:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary);font-size:11px}
.kden-note-path{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.kden-note-status{flex:none;max-width:50%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.kden-note-status[role=alert]{color:var(--dsw-alias-state-error-primary)}
.kden-note-normalize{display:flex;align-items:center;justify-content:flex-end;gap:6px;flex-wrap:wrap;padding:3px 13px;border-top:1px solid var(--dsw-alias-border-l1)}
.kden-note-editor[hidden]{display:none}
.kden-note-raw{overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;margin:0;padding:20px;flex:1;min-height:0;user-select:text}
`

const DEN_NOTE_VIEW_TEXT = {
  noteEditor: ['Markdown 笔记', 'Markdown note'], noteUnavailable: ['编辑器不可用', 'Editor unavailable'],
  noteSaving: ['正在保存', 'Saving'], noteDirty: ['未保存', 'Unsaved'], noteReadOnly: ['只读', 'Read only'],
  noteMixedEndings: ['行尾格式混用', 'Mixed line endings'], noteNormalize: ['统一为 LF', 'Normalize to LF'],
  noteConfirmNormalize: ['统一为 LF 并开始编辑', 'Normalize to LF and edit'], cancel: ['取消', 'Cancel'],
  noteConflict: ['文件在磁盘上已更改', 'File changed on disk'], noteError: ['文件操作失败', 'File operation failed'],
  noteCompletionPending: ['正在生成补全', 'Generating completion'], noteCompletionShown: ['补全可用', 'Completion available'],
  noteCompletionEmpty: ['没有补全建议', 'No completion'], noteCompletionError: ['补全失败', 'Completion failed'],
  noteCompletionNotConfigured: ['尚未选择补全模型', 'No completion model selected'],
  noteCompletionBlocked: ['请将光标移至可编辑位置', 'Place the caret in editable text'],
  noteCompletionNoContext: ['光标前没有正文', 'No text before the caret'],
  noteCompletionBusy: ['已有续写在生成', 'A completion is already running'],
  noteCompletionProviderRateLimited: ['模型暂时限流 · 稍后再试', 'Model rate limit · try again later'],
  noteCompletionProviderQuota: ['模型额度不足', 'Model quota exhausted'],
  noteCompletionTimeout: ['续写超时', 'Completion timed out'],
  noteCompletionNoTextBudget: ['模型用完额度，未返回正文', 'Model reached its output limit without text'],
  noteCompletionAccept: ['Tab 接受', 'Tab to accept'],
  noteCompletionShownLimited: ['已达输出上限 · Tab 接受', 'Output limit · Tab to accept'],
  noteCompletionAdapterStalled: ['模型未结束旧请求 · 等待或重启 DSH', 'Model requests are still stuck · wait or restart DSH'],
  noteCompletionContextLimit: ['模型上下文太短', 'Model context is too small'],
}
const COMPLETION_STATUS = { pending: 'noteCompletionPending', shown: 'noteCompletionShown', empty: 'noteCompletionEmpty',
  error: 'noteCompletionError', notConfigured: 'noteCompletionNotConfigured', blocked: 'noteCompletionBlocked',
  shownLimited: 'noteCompletionShownLimited', adapterStalled: 'noteCompletionAdapterStalled', contextLimit: 'noteCompletionContextLimit',
  providerRateLimited: 'noteCompletionProviderRateLimited', providerQuota: 'noteCompletionProviderQuota',
  noContext: 'noteCompletionNoContext', busy: 'noteCompletionBusy', timeout: 'noteCompletionTimeout', noTextBudget: 'noteCompletionNoTextBudget' }

// A literal auto-pair with no explicit stops places the cursor inside the
// pair. Explicit (including linked or numbered) snippet stops stay authoritative.
export function denNotePairPlacement(plan, key, from, to) {
  const right = { '(': ')', '[': ']', '{': '}' }[key]
  if (!plan || !right || from !== to || plan.from !== from || plan.to !== to || plan.fields?.length || plan.text !== key + right) return plan
  return { ...plan, cursorOffset: 1 }
}

// CM may step across a replacement widget as a single unit. Enter its source
// instead, at the near edge; a cursor already editing this token moves normally.
export function denNoteEnterFormula(tokens, from, to, direction, vertical = false) {
  if ((direction !== 1 && direction !== -1) || (to - from) * direction <= 0) return null
  const low = Math.min(from, to), high = Math.max(from, to)
  let crossed = null
  for (const token of tokens) {
    if (token.from > high) break
    if (token.to < low || (vertical ? token.kind !== 'block' : token.kind !== 'block' && token.kind !== 'inline')) continue
    if (from >= token.from && from <= token.to) continue
    if (direction > 0 ? token.from > from && token.from <= to : token.to < from && token.to >= to) {
      crossed = token
      if (direction > 0) break
    }
  }
  return crossed ? denNoteBodyEdge(crossed, direction, vertical) : null
}

function denNoteBodyEdge(token, direction, vertical = false) {
  const body = token.latex
  if (token.kind !== 'block' || typeof body !== 'string') return direction > 0 ? token.bodyFrom : token.bodyTo
  let start = /^(?:[\t ]*\n)*/u.exec(body)[0].length
  let end = body.length - (/\n[\t ]*$/u.exec(body)?.[0].length ?? 0)
  if (vertical) {
    // Attached fences like `$$\\begin{align}` … `\\end{align}$$`
    // have no boundary newline outside the environment. Up/Down should
    // enter a content row in that form, just as with separate fences.
    const tex = body.slice(start, end)
    const open = /^[\t ]*\\begin\{((?:align(?:at)?|equation|gather|multline|flalign)\*?)\}(?:[\t ]*\{\d+\})?[\t ]*\n/u.exec(tex)
    const close = /\n[\t ]*\\end\{([^{}]+)\}[\t ]*$/u.exec(tex)
    if (open && close && open[1] === close[1] && close.index > open[0].length && tex.slice(open[0].length, close.index).trim()) {
      start += open[0].length; end -= close[0].length
    }
  }
  return token.bodyFrom + (direction > 0 ? start : end)
}

function denNoteSkippedTextLine(view, main, next, direction) {
  const doc = view.state.doc, from = doc.lineAt(main.head)
  const number = from.number + direction
  if ((doc.lineAt(next.head).number - from.number) * direction <= 1) return null
  const line = doc.line(number)
  const block = view.lineBlockAt(line.from)
  // Whole-block previews (math, tables, properties) are not editable text rows.
  if (block.type !== 0 || block.from !== line.from || block.to !== line.to) return null
  // Use the edge row nearest the original caret, even if this source line wraps.
  const edge = direction < 0 ? line.to : line.from
  const Selection = view.state.selection.constructor // EditorSelection from this bundled editor
  const left = view.contentDOM.getBoundingClientRect().left
  const origin = view.coordsAtPos(main.head, main.assoc || direction)
  const goal = main.goalColumn ?? next.goalColumn ?? (origin ? origin.left - left : undefined)
  const fallback = () => Selection.cursor(edge, direction, undefined, goal)
  if (!line.length || goal == null) return fallback()
  const row = view.coordsAtPos(edge, direction)
  if (!row) return fallback()
  const y = (row.top + row.bottom) / 2
  const hit = view.posAtCoords({ x: left + goal, y })
  if (hit == null || hit < line.from || hit > line.to) return fallback()
  // A wrap boundary has two screen positions for one source offset.
  const distance = side => {
    const box = view.coordsAtPos(hit, side)
    return box ? Math.abs((box.top + box.bottom) / 2 - y) : Infinity
  }
  const assoc = hit === line.from ? 1 : hit === line.to ? -1 : distance(-direction) < distance(direction) ? -direction : direction
  return Selection.cursor(hit, assoc, undefined, goal)
}

export function denNoteDecorations(assets) {
  const { Decoration, EditorView, WidgetType, StateEffect, StateField, katex, syntaxTree } = assets
  const focusedEffect = StateEffect.define()
  const rendered = new WeakMap()
  class MathWidget extends WidgetType {
    constructor(token, latex) { super(); this.token = token; this.latex = latex ?? token.latex }
    sameRender(other) { return other && this.latex === other.latex && this.token.latex === other.token.latex && this.token.kind === other.token.kind }
    eq(other) { return this.sameRender(other) && this.token.bodyFrom === other.token.bodyFrom }
    updateDOM(node) {
      if (!this.sameRender(rendered.get(node))) return false
      node.dataset.denNoteOffset = String(denNoteBodyEdge(this.token, 1))
      rendered.set(node, this); return true
    }
    toDOM(view) {
      const block = this.token.kind === 'block'
      const node = view.dom.ownerDocument.createElement(block ? 'div' : 'span')
      node.className = 'kden-note-math kden-note-math-' + this.token.kind
      node.dataset.denNoteOffset = String(denNoteBodyEdge(this.token, 1))
      rendered.set(node, this)
      try { denRenderNoteMath(katex, node, this.latex, block) }
      catch { node.textContent = this.token.latex; node.classList.add('kden-note-math-source') }
      return node
    }
    ignoreEvent() { return false }
  }
  function compute(state, scan, planned, focused, tree) {
    const ranges = state.selection.ranges
    const editing = ({ from, to }) => focused && ranges.some(range => range.from <= to && range.to >= from)
    const tables = denMdMathTables(state, tree, { focused, ranges, mathRanges: scan.math })
    const decor = []
    let index = 0
    for (const token of scan.math) {
      while (tables[index]?.to <= token.from) index++
      const table = tables[index]
      if ((table && token.from >= table.from && token.to <= table.to) || typeof token.latex !== 'string' || editing(token)) continue
      if (token.kind !== 'block' && token.kind !== 'inline') continue
      decor.push(Decoration.replace({ widget: new MathWidget(token, planned.get(token.from)), block: token.kind === 'block' }).range(token.from, token.to))
    }
    return Decoration.set(decor, true)
  }
  const preview = StateField.define({
    create(state) {
      const scan = denNoteScan(state.doc.toString())
      const planned = denPlanNoteMath(scan.math)
      const tree = syntaxTree?.(state)
      return { scan, planned, tree, focused: false, decorations: compute(state, scan, planned, false, tree) }
    },
    update(previous, transaction) {
      const focus = transaction.effects.find(effect => effect.is(focusedEffect))
      const focused = focus ? focus.value : previous.focused
      const tree = syntaxTree?.(transaction.state)
      if (!transaction.docChanged && !transaction.selection && focused === previous.focused && tree === previous.tree) return previous
      const scan = transaction.docChanged ? denNoteScan(transaction.newDoc.toString()) : previous.scan
      const planned = transaction.docChanged ? denPlanNoteMath(scan.math) : previous.planned
      return { scan, planned, tree, focused, decorations: compute(transaction.state, scan, planned, focused, tree) }
    },
    provide: field => EditorView.decorations.from(field, value => value.decorations),
  })
  function clickMath(event, view) {
    if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || view.state.readOnly) return false
    const target = event.target?.closest?.('[data-den-note-offset]')
    if (!target || !view.contentDOM.contains(target)) return false
    const offset = Number(target.dataset.denNoteOffset)
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > view.state.doc.length) return false
    event.preventDefault()
    view.dispatch({ selection: { anchor: offset } })
    view.focus()
    return true
  }
  function enterMath(view, direction, vertical = false) {
    if (view.state.readOnly || view.composing || view.compositionStarted) return false
    const { main, ranges } = view.state.selection
    if (ranges.length !== 1 || !main.empty) return false
    const tokenState = view.state.field(preview)
    if (!tokenState.focused) return false
    const next = vertical ? view.moveVertically(main, direction > 0) : view.moveByChar(main, direction > 0)
    const from = Math.min(main.head, next.head), to = Math.max(main.head, next.head)
    const shown = []
    tokenState.decorations.between(from, to, (_from, _to, decoration) => { if (decoration.spec.widget?.token) shown.push(decoration.spec.widget.token) })
    const recovered = vertical ? denNoteSkippedTextLine(view, main, next, direction) : null
    const anchor = recovered ? null : denNoteEnterFormula(shown.sort((a, b) => a.from - b.from), main.head, next.head, vertical ? direction : Math.sign(next.head - main.head), vertical)
    if (!recovered && anchor === null) return false
    const target = recovered ?? (vertical ? view.state.selection.constructor.cursor(anchor, direction, undefined, main.goalColumn ?? next.goalColumn) : null)
    view.dispatch({ selection: target ? view.state.selection.replaceRange(target) : { anchor }, scrollIntoView: true, userEvent: 'select' })
    return true
  }
  return { preview, focusedEffect, enterMath, inputs: EditorView.domEventHandlers({ mousedown: clickMath,
    focus: (_, view) => view.dispatch({ effects: focusedEffect.of(true) }),
    blur: (_, view) => view.dispatch({ effects: focusedEffect.of(false) }),
  }) }
}

export function denNoteCustomTabstops(assets) { return denNoteFieldStack(assets) }

// Fn+Left/Right arrive as Home/End on macOS. CodeMirror's default line
// boundary first hits a visual row, then may jump to the edge of an entire
// rendered line block. A block can span source lines under live preview.
// Resolve the active endpoint against the Markdown document instead.
export function denNoteMoveSourceLine(editor, end, extend = false) {
  if (editor.composing || editor.compositionStarted) return false
  const { doc, selection } = editor.state
  const Select = selection.constructor
  const ranges = selection.ranges.map(({ anchor, head }) => {
    const line = doc.lineAt(head)
    const edge = end ? line.to : line.from
    return extend && anchor !== edge ? Select.range(anchor, edge) : Select.cursor(edge, line.length ? (end ? -1 : 1) : 0)
  })
  const next = Select.create(ranges, selection.mainIndex)
  if (!next.eq(selection, true)) editor.dispatch({ selection: next, scrollIntoView: true, userEvent: 'select' })
  return true // At the edge, don't fall through to a different movement rule.
}

export function denNoteEditing(a, preview, current, source) {
  const customStops = denNoteCustomTabstops(a)
  const math = createDenNoteMathInput(a, { customStops, getScan: editor => editor.state.field(preview.preview).scan,
    getStateScan: state => state.field(preview.preview, false)?.scan,
    getPlannedMath(state, range) {
      const rendered = state.field(preview.preview, false)
      if (!rendered) return undefined
      if (rendered.planned.has(range.from)) return rendered.planned.get(range.from)
      const token = rendered.scan.math.find(t => t.bodyFrom === range.bodyFrom && t.bodyTo === range.bodyTo)
      return token && rendered.planned.get(token.from)
    },
    getSettings: () => current.current.mathSettings })
  const key = a.Prec.high(a.keymap.of([
    { key: 'Mod-s', run(editor) {
      if (editor.composing || editor.compositionStarted) return false
      source.save(); return true
    } },
    { key: 'Tab', run(editor) {
      const state = editor.state
      if (editor.composing || editor.compositionStarted || state.readOnly) return false
      if (math.innerTab(editor) || customStops.step(editor, 1)) return true
      if (state.selection.ranges.length !== 1 || !state.selection.main.empty) return false
      const position = state.selection.main.head
      const text = state.doc.toString()
      const scan = state.field(preview.preview).scan
      const replacement = denNoteSnippetAt(text, position, scan, { rules: current.current.snippetRules, path: current.current.snippetPath ?? current.current.record?.path })
      if (replacement) {
        if (replacement.fields) customStops.insert(editor, replacement, 'input.snippet')
        else a.snippet(replacement.template)(editor, null, replacement.from, replacement.to)
        math.enlarge(editor)
        return true
      }
      return math.key(editor, 'Tab')
    } },
    { key: 'Shift-Tab', run: editor => !editor.composing && !editor.compositionStarted && !editor.state.readOnly && (customStops.step(editor, -1) || math.key(editor, 'Shift-Tab')) },
    { key: 'Escape', run: editor => !editor.composing && !editor.compositionStarted && (customStops.clear(editor) || math.key(editor, 'Escape')) },
    { key: 'Home', run: editor => denNoteMoveSourceLine(editor, false), shift: editor => denNoteMoveSourceLine(editor, false, true) },
    { key: 'End', run: editor => denNoteMoveSourceLine(editor, true), shift: editor => denNoteMoveSourceLine(editor, true, true) },
    { key: 'ArrowLeft', run: editor => preview.enterMath(editor, -1) },
    { key: 'ArrowRight', run: editor => preview.enterMath(editor, 1) },
    { key: 'ArrowUp', run: editor => preview.enterMath(editor, -1, true) },
    { key: 'ArrowDown', run: editor => preview.enterMath(editor, 1, true) },
    ...['Enter', 'Shift-Enter', 'Backspace'].map(key => ({ key, run: editor => math.key(editor, key) })),
  ]))
  const extraKeys = a.Prec.highest(a.EditorView.domEventHandlers({ keydown(event, editor) {
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.getModifierState?.('AltGraph') || editor.composing || editor.compositionStarted || editor.state.readOnly) return false
    const keyName = event.key === ' ' ? 'Space' : event.key
    if (!/^(?:[a-z0-9]|Tab|Space|Enter|Arrow(?:Right|Left|Up|Down)|F(?:[1-9]|1[0-2]))$/iu.test(keyName)) return false
    const key = [event.metaKey ? 'Meta' : '', event.ctrlKey ? 'Ctrl' : '', event.altKey ? 'Alt' : '', event.shiftKey ? 'Shift' : '', keyName].filter(Boolean).join('-')
    const mod = key.replace(/^(Meta|Ctrl)(?=-)/u, 'Mod')
    const { snippetPath, record, snippetRules: rules } = current.current
    const { main, ranges } = editor.state.selection
    if (ranges.length !== 1 || /^(?:Ctrl|Meta)-s$/iu.test(key)) return false
    const doc = editor.state.doc.toString(), scan = editor.state.field(preview.preview).scan
    for (const name of new Set([key, mod])) {
      const plan = main.empty
        ? denNoteSnippetAt(doc, main.head, scan, { rules, path: snippetPath ?? record?.path, mode: 'key', key: name })
        : denNoteVisualSnippet(doc, main.from, main.to, name, scan, rules, { path: snippetPath ?? record?.path, keyBinding: true })
      if (plan) { customStops.insert(editor, plan, 'input.snippet'); math.enlarge(editor); return true }
    }
    return false
  } }))
  const autoSnippets = a.EditorView.inputHandler.of((editor, from, to, text) => {
    const rules = current.current.snippetRules
    if (editor.composing || editor.compositionStarted || editor.state.readOnly) return false
    const state = editor.state
    if (state.selection.ranges.length !== 1 || state.selection.main.from !== from || state.selection.main.to !== to) return false
    const replacement = denNoteTypedSnippet(state.doc.toString(), from, to, text, rules, state.field(preview.preview).scan, { path: current.current.snippetPath ?? current.current.record?.path })
    if (!replacement) return math.input(editor, from, to, text)
    let plan = replacement
    if (from === to && !replacement.skipUndo && a.isolateHistory && replacement.ruleId) {
      const typed = editor.state.update({ changes: { from, to, insert: text }, selection: { anchor: from + text.length }, userEvent: 'input.type' })
      if (!typed.docChanged) return true
      editor.dispatch(typed)
      if (editor.state !== typed.state) return true
      plan = { ...replacement, to: replacement.to + text.length }
    }
    const paired = denNotePairPlacement(replacement, text, from, to)
    if (paired.cursorOffset !== undefined) plan = { ...plan, cursorOffset: paired.cursorOffset }
    const handled = customStops.insert(editor, plan, 'input.type.snippet')
    if (handled) math.enlarge(editor)
    return handled
  })
  return { math, extensions: [key, extraKeys, autoSnippets, ...math.extensions, customStops.fields] }
}

function denNoteEditorTheme(EditorView) {
  return EditorView.theme({
    // DSH AssistantMarkdown text preference and its 10 px leading. The
    // theme's text family includes the user's configured system font list.
    '&': { backgroundColor: 'var(--dsw-alias-bg-base)', color: 'var(--dsw-alias-label-primary)', fontSize: 'var(--dsh-content-font-size, 14px)', fontFamily: 'var(--dsw-font-family, inherit)' },
    '&.cm-focused': { outline: 'none' },
    '.cm-content': { minInlineSize: '0', maxInlineSize: '100%', boxSizing: 'border-box',
      padding: '20px clamp(14px, 5%, 42px) var(--kden-note-tail, 50px)', caretColor: 'var(--dsw-alias-label-primary)', lineHeight: 'calc(24px + var(--dsh-content-font-delta, 0px))', fontFamily: 'inherit' },
    '.cm-scroller': { overflow: 'auto', fontFamily: 'inherit' },
    '.cm-line': { padding: '0', overflowWrap: 'anywhere' },
    '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--dsw-alias-label-primary)' },
    '.cm-snippetField': { backgroundColor: 'var(--dsw-alias-bg-layer-2)' },
    '.cm-snippetFieldPosition': { borderLeftColor: 'var(--dsw-alias-border-l2)' },
    '.kden-note-math-source': { fontFamily: 'var(--ds-font-family-code, monospace)', whiteSpace: 'pre-wrap', color: 'var(--dsw-alias-label-secondary)' },
    '.kden-note-heading': { fontWeight: '650' },
    '.kden-note-h1': { fontSize: '1.52em' }, '.kden-note-h2': { fontSize: '1.30em' }, '.kden-note-h3': { fontSize: '1.16em' },
  })
}

function denNoteFallbackSelection(root, source) {
  const sel = root?.ownerDocument.getSelection()
  if (!source.live() || !sel || sel.isCollapsed || sel.rangeCount !== 1) return null
  const r = sel.getRangeAt(0), node = root.firstChild, raw = source.snapshot.text
  if (!node || node !== root.lastChild || node.nodeType !== 3 || node.data !== raw) return null
  const offset = (container, index) => container === node ? index : container === root ? index ? raw.length : 0 : -1
  const from = offset(r.startContainer, r.startOffset), to = offset(r.endContainer, r.endOffset)
  return from >= 0 && to <= raw.length && to > from ? { text: raw.slice(from, to), from, to } : null
}

// The file provider owns permissions, conflicts, save policy and all durable
// effects. This component only projects/edit text and publishes explicit local callbacks.
export function createDenNoteView(React, { loadEditor, requestCompletion: defaultRequest, completionReady: defaultReady, completionKey: defaultKey } = {}) {
  const { createElement: h, useLayoutEffect, useMemo, useRef, useState } = React
  let assets, preview, theme, highlighting
  const getEditor = () => {
    if (assets) return assets
    const a = loadEditor()
    preview = denNoteDecorations(a)
    theme = denNoteEditorTheme(a.EditorView)
    const tags = a.tags
    highlighting = a.syntaxHighlighting(a.HighlightStyle.define([
      { tag: tags.emphasis, fontStyle: 'italic' }, { tag: tags.strong, fontWeight: '650' },
      { tag: [tags.meta, tags.comment], color: 'var(--dsw-alias-label-secondary)' },
      { tag: tags.monospace, fontFamily: 'ui-monospace, monospace' },
      { tag: tags.link, textDecoration: 'underline' },
    ]))
    assets = a
    return a
  }
  return function DenNoteView({ record, readCurrent, onState, onBlocked, snippetPath, visible = true, t, onChange, onSave, onSelection, onLimit, onOpenLink, loadEmbed, registerCommands, snippetRules, mathSettings, notePositions, maxBytes = Infinity, showStatus = true,
    requestCompletion = defaultRequest, completionReady = defaultReady, completionKey = defaultKey, onCompletionStatus }) {
    const mount = useRef(null), rawNode = useRef(null), completionStatusNode = useRef(null), completionHintNode = useRef(null), retryMount = useRef(false), adapter = useRef(null), current = useRef(null)
    const [normalization, setNormalization] = useState(null)
    const [ready, setReady] = useState(null), [failed, setFailed] = useState(false)
    const css = useMemo(() => DEN_NOTE_CSS + (ready ?? '') + DEN_NOTE_MATH_CSS, [ready])
    const [attempt, retry] = useState(0)
    const soft = (key, fallback) => {
      const value = /^noteCompletion(?:Blocked|Busy)$/u.test(key) ? undefined : t?.(key)
      const locale = t?.('cancel') === '取消' ? 0 : fallback
      return typeof value === 'string' && value !== key ? value : DEN_NOTE_VIEW_TEXT[key]?.[locale] ?? key
    }
    const label = soft('noteEditor', 1)
    useLayoutEffect(() => { current.current = { record, readCurrent, onState, onBlocked, snippetPath, visible, label, onSelection, onSave, onChange, onLimit, onOpenLink, loadEmbed, mathSettings, maxBytes, snippetRules,
      requestCompletion, completionReady, completionKey, onCompletionStatus, completionText: key => soft(key, 1) } })
    useLayoutEffect(() => {
      setFailed(false)
      if (!mount.current || typeof record?.text !== 'string') return
      retryMount.current = readCurrent() !== record
      if (retryMount.current || !record.opened) return
      const source = createDenNoteSource({ snapshot: record, readCurrent, commit: (raw, expected) => current.current.onChange?.(raw, expected),
        save: expected => current.current.onSave?.(expected), limit: () => current.current.maxBytes,
        onBlocked: () => current.current.onBlocked?.(), onLimit: () => current.current.onLimit?.() })
      if (!source) return
      let view, unregister
      try {
        const a = getEditor()
        const readOnly = a.EditorState.readOnly
        const sync = new a.Compartment()
        const external = a.StateEffect.define()
        const model = { source, get project() { return source.project }, sync, external, view: null, readOnly: !source.editable(),
          index: null, positionTimer: null, pendingPosition: null, positioning: false, caretTracked: false, destroyed: false }
        const positionIndex = () => model.index ??= denPrepareNotePosition(model.project.text, view?.state.field(preview.preview).scan.headings)
        const viewportTop = () => view.scrollDOM.getBoundingClientRect().top + view.scrollDOM.clientTop
        model.capturePosition = () => {
          if (model.positioning || model.pendingPosition || !current.current.visible || !view?.scrollDOM.clientHeight) return null
          const height = Math.max(0, viewportTop() - view.documentTop)
          const block = view.lineBlockAtHeight(height)
          return denCaptureNotePosition(positionIndex(), { topLine: view.state.doc.lineAt(block.from).number,
            rowOffset: Math.max(0, height - block.top), caret: model.caretTracked ? view.state.selection.main.head : undefined })
        }
        model.writePosition = rememberDraft => {
          const note = source.live() && source.snapshot
          if (!notePositions || !note?.id || note.text !== model.project.raw) return
          const draft = note.dirty || note.saving || note.conflict
          if (draft && rememberDraft !== true) return
          const snapshot = model.capturePosition()
          if (snapshot) {
            if (draft) notePositions.remember?.(note.id, snapshot)
            else notePositions.set(note.id, snapshot)
          }
        }
        model.userPosition = event => {
          if (event.type === 'keydown' && !/^(?:Arrow(?:Up|Down|Left|Right)|Page(?:Up|Down)|Home|End| |Tab)$/u.test(event.key)) return
          if (model.positioning || model.pendingPosition) {
            model.positionGeneration = (model.positionGeneration ?? 0) + 1
            model.positioning = false; model.pendingPosition = null
          }
          model.schedulePosition()
        }
        const positionEvents = ['pointerdown', 'wheel', 'touchstart', 'keydown']
        model.schedulePosition = () => {
          if (!notePositions || model.positioning || model.destroyed || model.positionTimer !== null) return
          model.positionTimer = setTimeout(() => { model.positionTimer = null; model.writePosition() }, 240)
        }
        model.applyPosition = () => {
          if (!view || !model.pendingPosition || !current.current.visible || model.destroyed) return
          const position = model.pendingPosition
          model.pendingPosition = null
          model.positioning = true
          const target = view.state.doc.line(position.topLine).from
          // First materialize the target line, then restore its fine scroll
          // offset only after the new wrapping/widgets have been measured.
          view.dispatch({ effects: a.EditorView.scrollIntoView(target, { y: 'start', yMargin: 0 }) })
          const generation = model.positionGeneration = (model.positionGeneration ?? 0) + 1
          view.scrollDOM.ownerDocument.defaultView.requestAnimationFrame(() => {
            if (model.destroyed || generation !== model.positionGeneration) return
            view.requestMeasure({ key: model, read(editor) {
              if (generation !== model.positionGeneration || target > editor.state.doc.length) return null
              const block = editor.lineBlockAt(target)
              return editor.documentTop + block.top + Math.min(position.rowOffset, Math.max(0, block.height - 1)) - viewportTop()
            }, write(delta, editor) {
              if (model.destroyed || generation !== model.positionGeneration) return
              if (!current.current.visible) { model.pendingPosition = position; model.positioning = false; return }
              if (Number.isFinite(delta) && Math.abs(delta) > 0.5) editor.scrollDOM.scrollTop += delta
              model.positioning = false
              model.schedulePosition()
            } })
          })
        }
        const emitSelection = model.emitSelection = () => {
          current.current.onSelection?.(source.selection(view.state.selection.main), source.snapshot)
        }
        model.report = () => current.current.onState?.({ mode: source.mixed ? 'raw' : 'editor', live: source.live })
        model.normalize = expected => {
          if (source.snapshot !== expected || !source.normalize()) return false
          model.readOnly = !source.editable()
          view.dispatch({ effects: [external.of(true), sync.reconfigure(readOnly.of(model.readOnly))] })
          model.report(); model.emitSelection(); view.focus()
          return true
        }
        const editing = denNoteEditing(a, preview, current, source)
        const math = model.math = editing.math
        const completion = model.completion = createDenNoteCompletion(a, {
          scope: () => {
            const props = current.current
            if (!props.visible || !source.editable() || typeof props.requestCompletion !== 'function'
              || typeof props.completionReady !== 'function' || !props.completionReady()) return null
            return { request: props.requestCompletion, key: props.completionKey?.(), owner: source }
          },
          getScan: state => state.field(preview.preview, false)?.scan,
          invalidated: tr => tr.effects.some(effect => effect.is(external) && effect.value === true),
          onStatus: (phase, suggestion) => {
            const shown = phase === 'shown' || phase === 'shownLimited'
            const node = completionStatusNode.current
            if (node) {
              const status = phase ? current.current.completionText(COMPLETION_STATUS[phase]) : ''
              node.textContent = shown ? `${status}: ${suggestion}` : status
              node.toggleAttribute('data-visible', Boolean(phase && !shown))
            }
            const hint = completionHintNode.current
            if (hint) {
              hint.textContent = shown ? current.current.completionText(phase === 'shownLimited' ? 'noteCompletionShownLimited' : 'noteCompletionAccept') : ''
              hint.toggleAttribute('data-visible', shown)
            }
            current.current.onCompletionStatus?.(phase)
          },
        })
        const md = model.md = createDenNoteMarkdown(a, { getMathRanges: state => state.field(preview.preview, false)?.scan.math ?? [],
          getMathText: (state, token) => state.field(preview.preview, false)?.planned.get(token.from) ?? token.latex,
          renderInlineMath: (node, latex) => {
            node.classList.add('kden-note-math', 'kden-note-math-inline')
            denRenderNoteMath(a.katex, node, latex, false)
          }, onOpenLink: link => source.live() && current.current.onOpenLink?.(link), loadEmbed: (link, signal) => source.live() && current.current.loadEmbed?.(link, signal), t: soft })
        const annotations = a.EditorView.contentAttributes.of({ 'aria-label': current.current.label, spellcheck: 'false' })
        const settings = [a.markdown({ extensions: [a.GFM, ...md.languageExtensions], completeHTMLTags: false }), preview.preview, preview.inputs, theme, ...md.extensions,
          a.EditorView.lineWrapping, annotations, ...editing.extensions, ...completion.extensions, a.EditorState.allowMultipleSelections.of(true), a.history(), a.keymap.of([...a.defaultKeymap, ...a.historyKeymap]),
          highlighting,
          a.EditorView.updateListener.of(update => {
            if (update.transactions.some(tr => tr.effects.some(effect => effect.is(external)))) return
            if (update.docChanged) {
              model.index = null; model.pendingPosition = null; model.positioning = false
              model.positionGeneration = (model.positionGeneration ?? 0) + 1
            }
            if ((update.selectionSet || update.docChanged) && view) {
              if (view.hasFocus && !view.state.readOnly) model.caretTracked = true
              emitSelection(); model.schedulePosition()
            }
          }),
        ]
        model.createState = (doc, readOnlyValue, selection) => a.EditorState.create({ doc, selection,
          extensions: [...settings, sync.of(readOnly.of(readOnlyValue))] })
        let initial = model.createState(model.project.text, model.readOnly)
        const savedPosition = notePositions?.get(record.id)
        if (savedPosition) {
          model.index = denPrepareNotePosition(model.project.text, initial.field(preview.preview).scan.headings)
          const restored = denRestoreNotePosition(model.index, savedPosition)
          if (restored?.caret !== undefined) {
            initial = initial.update({ selection: { anchor: restored.caret } }).state
            model.caretTracked = true
          }
          model.pendingPosition = restored
        }
        view = new a.EditorView({ state: initial, parent: mount.current, dispatchTransactions: (transactions, editor) => source.dispatch(transactions, editor) })
        model.view = view
        adapter.current = model
        if (notePositions) {
          view.scrollDOM.addEventListener('scroll', model.schedulePosition, { passive: true })
          for (const event of positionEvents) view.dom.addEventListener(event, model.userPosition, { passive: true, capture: true })
          view.dom.ownerDocument.defaultView.addEventListener('pagehide', model.writePosition)
          model.stopPositionListeners = () => {
            view.scrollDOM.removeEventListener('scroll', model.schedulePosition)
            for (const event of positionEvents) view.dom.removeEventListener(event, model.userPosition, true)
            view.dom.ownerDocument.defaultView.removeEventListener('pagehide', model.writePosition)
          }
        }
        unregister = registerCommands?.({ selectEquation: () => source.editable() && math.selectEquation(view), boxEquation: () => source.editable() && math.boxEquation(view), focus: () => source.live() && view.focus() })
        model.report()
        setReady(a.katexCss)
      } catch {
        unregister?.(); unregister = null
        adapter.current?.stopPositionListeners?.(); adapter.current = null
        view?.destroy(); view = null
        setReady(null)
        const doc = mount.current.ownerDocument
        const fallback = adapter.current = { source, fallback: true,
          report: () => current.current.onState?.({ mode: 'raw', reason: 'noteUnavailable', live: source.live }),
          emitSelection: () => current.current.onSelection?.(denNoteFallbackSelection(rawNode.current, source), source.snapshot) }
        doc.addEventListener('selectionchange', fallback.emitSelection)
        fallback.stop = () => doc.removeEventListener('selectionchange', fallback.emitSelection)
        fallback.report()
        setFailed(true)
      }
      return () => {
        current.current.onState?.(null)
        unregister?.()
        const model = adapter.current
        if (model?.fallback) { model.stop(); adapter.current = null }
        else if (model && model.view === view) {
          if (model.positionTimer !== null) clearTimeout(model.positionTimer)
          try { model.writePosition(true) } finally {
            model.destroyed = true
            model.stopPositionListeners?.()
            adapter.current = null
            view.destroy()
          }
        } else view?.destroy()
        source.dispose()
      }
    }, [record?.id, record?.opened, record?.bindingGeneration, readCurrent, attempt])
    useLayoutEffect(() => {
      const model = adapter.current
      if (!model && retryMount.current && readCurrent() === record) { retryMount.current = false; retry(n => n + 1); return }
      if (!model || model.source.snapshot === record || readCurrent() !== record) return
      if (model.fallback) {
        if (model.source.sync(record)) { model.report(); model.emitSelection() }
        return
      }
      const oldRaw = model.project.raw, oldPosition = oldRaw !== record.text ? model.capturePosition() ?? notePositions?.get(record.id) : null
      if (!model.source.sync(record)) return
      const readOnly = !model.source.editable()
      const { view, external, sync } = model
      // Sync the provider snapshot without cancelling a completion merely
      // because autosave started/finished. A changed edit grant still expires it.
      const effects = [external.of(readOnly !== model.readOnly)]
      if (sync && readOnly !== model.readOnly) effects.push(sync.reconfigure(assets.EditorState.readOnly.of(readOnly)))
      if (record.text !== oldRaw) {
          const next = model.project
          // Re-anchor to an equivalent section instead of stale pixel/character
          // offsets. A provider reload clears undo and any obsolete selection.
          model.positionGeneration = (model.positionGeneration ?? 0) + 1
          model.positioning = false
          model.index = null
          let state = model.createState(next.text, readOnly)
          model.pendingPosition = null; model.caretTracked = false
          if (oldPosition) {
            model.index = denPrepareNotePosition(next.text, state.field(preview.preview).scan.headings)
            const restored = denRestoreNotePosition(model.index, oldPosition)
            model.pendingPosition = restored
            if (restored && view.hasFocus && !readOnly) state = state.update({ selection: { anchor: state.doc.line(restored.topLine).from } }).state
          }
          view.setState(state)
          if (view.hasFocus) {
            view.dispatch({ effects: [external.of(true), preview.focusedEffect.of(true), model.md.focus.of(true)] })
            model.math.refresh(view)
          }
          model.applyPosition()
      } else view.dispatch({ effects }) // also invalidate transactions prepared against an old snapshot
      model.readOnly = readOnly
      model.report(); model.emitSelection()
    }, [record, readCurrent])
    useLayoutEffect(() => {
      const model = adapter.current
      if (model?.view) model.completion.refresh(model.view)
    })
    useLayoutEffect(() => {
      const model = adapter.current
      if (visible && ready && model?.view) { model.view.requestMeasure(); model.applyPosition() }
    }, [visible, ready])
    useLayoutEffect(() => {
      if (!record?.dirty && !record?.saving && !record?.conflict) adapter.current?.schedulePosition?.()
    }, [record?.text, record?.dirty, record?.saving, record?.conflict])
    useLayoutEffect(() => { const model = adapter.current; if (model?.math && mathSettings) model.math.refresh(model.view) }, [mathSettings])
    const statusKey = record?.conflict ? 'noteConflict' : record?.error ? 'noteError' : record?.saving ? 'noteSaving'
      : record?.readOnly ? 'noteReadOnly' : record?.dirty ? 'noteDirty' : null
    const failedStatus = statusKey === 'noteConflict' || statusKey === 'noteError'
    const mixed = useMemo(() => typeof record?.text === 'string' && denCmSourceFormat(record.text).mixed, [record?.text])
    const normalizationAvailable = visible && mixed && ready !== null && !failed && record.opened && record.readOnly === false && !record.loading && !record.conflict && !record.saving
    const confirmingNormalization = normalizationAvailable && normalization === record
    return h('section', { className: 'kden-note', 'aria-label': label }, h('style', null, css),
      h('div', { className: 'kden-note-editor', ref: mount, hidden: failed }), failed && record === readCurrent() ? h('pre', { ref: rawNode, className: 'kden-note-raw', tabIndex: 0, 'aria-label': soft('noteRaw', 1) }, record.text) : null,
      normalizationAvailable ? h('div', { className: 'kden-note-normalize', onKeyDown: event => {
        if (event.key === 'Escape' && confirmingNormalization) { event.stopPropagation(); setNormalization(null) }
      } }, h('span', { className: 'kden-note-status' }, soft('noteMixedEndings', 1)),
        confirmingNormalization ? h('button', { type: 'button', className: 'kden-btn', onClick: () => setNormalization(null) }, soft('cancel', 1)) : null,
        h('button', { type: 'button', className: 'kden-btn', onClick: () => {
          if (!confirmingNormalization) { setNormalization(record); return }
          setNormalization(null); adapter.current?.normalize?.(record)
        } }, soft(confirmingNormalization ? 'noteConfirmNormalize' : 'noteNormalize', 1))) : null,
      h('span', { ref: completionStatusNode, className: 'kden-note-completion-status', role: 'status', 'aria-atomic': 'true' }),
      h('span', { ref: completionHintNode, className: 'kden-note-completion-status', 'aria-hidden': 'true' }),
      showStatus && (record?.path || statusKey) ? h('div', { className: 'kden-note-footer' },
        h('span', { className: 'kden-note-path', title: record.path }, record.path ?? ''),
        statusKey ? h('span', { className: 'kden-note-status', role: failedStatus ? 'alert' : 'status' }, soft(statusKey, 1)) : null) : null)
  }
}
