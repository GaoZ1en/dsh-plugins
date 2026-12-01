import { denNoteScan } from './den-note-engine.mjs'
import { denRenderNoteMath } from './den-note-math-render.mjs'
import { denMathCompactProjection } from './den-note-conceal.mjs'

// Editor behavior adapted from Obsidian LaTeX Suite 1.14.5, MIT,
// Copyright (c) 2022 artisticat1. Original algorithms and settings:
// https://github.com/artisticat1/obsidian-latex-suite/tree/1.14.5/src/features
// This module deals only with current editor text and produces CM transactions.

const DEN_MATH_STRUCTURE_LIMIT = 12_000
const DEN_MATH_PAIRS = Object.freeze({ '(': ')', '[': ']', '{': '}', '\\{': '\\}', '\\lbrace': '\\rbrace',
  '\\lbrack': '\\rbrack', '\\langle': '\\rangle', '\\lvert': '\\rvert', '\\lVert': '\\rVert',
  '\\lfloor': '\\rfloor', '\\lceil': '\\rceil', '\\ulcorner': '\\urcorner' })
const DEN_MATH_RIGHT = new Set(Object.values(DEN_MATH_PAIRS))
const DEN_MATH_SIZED = new Set([...Object.keys(DEN_MATH_PAIRS), ...DEN_MATH_RIGHT,
  '|', '\\|', '\\vert', '\\Vert', '.', '<', '>', '\\lt', '\\gt', '/', '\\\\', '\\backslash',
  '\\uparrow', '\\downarrow', '\\Uparrow', '\\Downarrow'])
const DEN_MATH_LEFT_CMDS = new Set(['\\left', '\\bigl', '\\Bigl', '\\biggl', '\\Biggl'])
const DEN_MATH_RIGHT_CMDS = new Set(['\\right', '\\bigr', '\\Bigr', '\\biggr', '\\Biggr'])
const DEN_MATH_SIZE_CMDS = new Set(['\\big', '\\Big', '\\bigg', '\\Bigg'])
const DEN_MATH_MATRIX_ENVS = Object.freeze(['pmatrix', 'cases', 'align', 'gather', 'bmatrix', 'Bmatrix', 'vmatrix', 'Vmatrix', 'array', 'matrix', 'aligned', 'alignedat', 'gathered', 'smallmatrix', 'split'])
const DEN_MATH_TEXT_CMDS = new Set(['text', 'textrm', 'textbf', 'textit', 'textsf', 'texttt', 'mbox', 'operatorname', 'color', 'label', 'tag'])
const DEN_MATH_GREEK = Object.freeze({ alpha: 'α', beta: 'β', gamma: 'γ', Gamma: 'Γ', delta: 'δ', Delta: 'Δ', epsilon: 'ϵ', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'ϑ', Theta: 'Θ', iota: 'ι', kappa: 'κ', lambda: 'λ', Lambda: 'Λ', mu: 'μ', nu: 'ν', xi: 'ξ', Xi: 'Ξ', pi: 'π', Pi: 'Π', varpi: 'ϖ', rho: 'ρ', varrho: 'ϱ', sigma: 'σ', Sigma: 'Σ', varsigma: 'ς', tau: 'τ', upsilon: 'υ', Upsilon: 'Υ', phi: 'ϕ', varphi: 'φ', Phi: 'Φ', chi: 'χ', psi: 'ψ', Psi: 'Ψ', omega: 'ω', Omega: 'Ω' })
const DEN_MATH_CONCEAL = Object.freeze({ ...DEN_MATH_GREEK, infty: '∞', partial: '∂', nabla: '∇', cdot: '·', times: '×', div: '÷', to: '→', mapsto: '↦', le: '≤', leq: '≤', ge: '≥', geq: '≥', neq: '≠', equiv: '≡', approx: '≈', pm: '±', mp: '∓', in: '∈', notin: '∉', subset: '⊂', subseteq: '⊆', supset: '⊃', cap: '∩', cup: '∪', bigcap: '⋂', bigcup: '⋃', sum: '∑', prod: '∏', int: '∫', iint: '∬', oint: '∮', sqrt: '√', forall: '∀', exists: '∃', emptyset: '∅', varnothing: '∅', ldots: '…', cdots: '⋯', lvert: '|', rvert: '|', lVert: '‖', rVert: '‖', lbrace: '{', rbrace: '}', lbrack: '[', rbrack: ']', langle: '⟨', rangle: '⟩', lfloor: '⌊', rfloor: '⌋', lceil: '⌈', rceil: '⌉' })
const DEN_MATH_SUPER = Object.freeze({ 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '+': '⁺', '-': '⁻', '=': '⁼', n: 'ⁿ', i: 'ⁱ', '(': '⁽', ')': '⁾' })
const DEN_MATH_SUB = Object.freeze({ 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉', '+': '₊', '-': '₋', '=': '₌', a: 'ₐ', e: 'ₑ', h: 'ₕ', i: 'ᵢ', j: 'ⱼ', k: 'ₖ', l: 'ₗ', m: 'ₘ', n: 'ₙ', o: 'ₒ', p: 'ₚ', r: 'ᵣ', s: 'ₛ', t: 'ₜ', u: 'ᵤ', v: 'ᵥ', x: 'ₓ', '(': '₍', ')': '₎' })
const DEN_MATH_ACCENTS = Object.freeze({ dot: '\u0307', ddot: '\u0308', bar: '\u0304', hat: '\u0302', tilde: '\u0303', vec: '\u20d7' })

export const DEN_NOTE_MATH_INPUT_DEFAULTS = Object.freeze({
  autofractionEnabled: true, autofractionSymbol: '\\frac', autofractionBreakingChars: '+-=\t',
  matrixShortcutsEnabled: true, matrixShortcutsEnvNames: DEN_MATH_MATRIX_ENVS,
  matrixShortcutsMacroNames: Object.freeze(['eqalign']),
  taboutEnabled: true, taboutExitEquationOnlyOnEOL: true, taboutClosingSymbols: Object.freeze([...DEN_MATH_RIGHT]),
  autoEnlargeBrackets: true, autoEnlargeBracketsSpace: true,
  autoEnlargeBracketsTriggers: Object.freeze(['sum', 'int', 'frac', 'prod', 'bigcup', 'bigcap']),
  autoDelete$: true, colorPairedBracketsEnabled: true, highlightCursorBracketsEnabled: true,
  highlightDollarEnabled: true, concealEnabled: false, concealLinewise: false, concealVulgarFractions: false,
  mathPreviewEnabled: true, mathPreviewPositionIsAbove: true, mathPreviewBelowEditedBlock: true,
})

const denMathOptions = opts => opts ? { ...DEN_NOTE_MATH_INPUT_DEFAULTS, ...opts } : DEN_NOTE_MATH_INPUT_DEFAULTS
const denMathArray = (value, fallback) => Array.isArray(value) ? value : typeof value === 'string' ? value.split(',').map(v => v.trim()).filter(Boolean) : fallback
function denMathLine(text, at) {
  const previous = at > 0 ? text.lastIndexOf('\n', at - 1) : -1
  const next = text.indexOf('\n', at)
  return { from: previous + 1, to: next < 0 ? text.length : next, last: next < 0 }
}
function denMathEscaped(text, at) {
  let n = 0
  while (at > 0 && text[--at] === '\\') n++
  return n % 2 === 1
}
function denMathExplicitContext(source, position, protectedSpans) {
  // Initial empty pairs are absent from the preview scanner. This recovery is
  // line-scoped and refuses Markdown code/YAML/link/HTML ranges.
  const line = denMathLine(source, position)
  if (line.to - line.from > DEN_MATH_STRUCTURE_LIMIT || protectedSpans.some(r => r.from <= position && position <= r.to)) return null
  const overlaps = protectedSpans.filter(r => r.from <= line.to && r.to > line.from)
  const text = source.slice(line.from, line.to)
  if (/^(?:[\t ]*(?:>[\t ]*)*)?(?:`{3,}|~{3,})/u.test(text)) return null
  const displayPrefix = /^[\t ]*(?:>[\t ]*)*(?:(?:[-+*]|\d+[.)])[\t ]+)?/u.exec(text)[0].length
  const offset = position - line.from
  let open = null
  for (let i = 0; i < text.length; i++) {
    if (denMathEscaped(text, i) || overlaps.some(r => r.from <= line.from + i && line.from + i < r.to)) continue
    let mark
    if (text.startsWith('\\(', i)) mark = '\\('
    else if (text.startsWith('\\)', i)) mark = '\\)'
    else if (text.startsWith('\\[', i)) mark = '\\['
    else if (text.startsWith('\\]', i)) mark = '\\]'
    else if (i >= displayPrefix && text.startsWith('$$', i) && (i === displayPrefix || open?.closer === '$$')) mark = '$$'
    else if (text[i] === '$' && (text[i + 1] !== '$' || open?.closer === '$' || offset === i + 1 && text[i + 2] !== '$')) mark = '$'
    else continue
    if (open?.closer === mark) {
      if (open.bodyFrom <= position && offset <= i) return { ...open, kind: open.kind === 'openBlock' ? 'block' : 'inline', bodyTo: line.from + i, to: line.from + i + mark.length }
      open = null
    } else if (!open && ((mark === '$' && (!/\s/u.test(text[i + 1] ?? '') || offset === i + 1))
      || mark === '$$' || mark === '\\(' || mark === '\\[')) {
      open = { kind: mark === '$$' || mark === '\\[' ? 'openBlock' : 'openInline', from: line.from + i, bodyFrom: line.from + i + mark.length,
        closer: mark === '\\(' ? '\\)' : mark === '\\[' ? '\\]' : mark, opening: mark }
    }
    i += mark.length - 1
  }
  return open && open.bodyFrom <= position ? { ...open, bodyTo: line.to, to: line.to } : null
}

export function denMathEquationAt(source, position, suppliedScan) {
  if (typeof source !== 'string' || !Number.isSafeInteger(position) || position < 0 || position > source.length) return null
  const scan = suppliedScan ?? denNoteScan(source)
  const spans = scan.protectedSpans ?? []
  const candidates = (scan.math ?? []).filter(r => r.bodyFrom <= position && position <= r.bodyTo)
  let range = candidates.sort((a, b) => b.bodyFrom - a.bodyFrom || a.bodyTo - b.bodyTo)[0]
  if (!range) {
    // Don't infer a dollar context in an unparsed part of a large input.
    if (source.length > 350_000) return null
    range = denMathExplicitContext(source, position, spans)
  }
  if (!range || range.bodyTo - range.bodyFrom > DEN_MATH_STRUCTURE_LIMIT) return null
  if (spans.some(s => s.from <= range.from && range.to <= s.to && !['math', 'math-code'].includes(s.kind))) return null
  const opening = range.opening ?? /(?:\$\$?|\\\(|\\\[)$/u.exec(source.slice(range.from, range.bodyFrom))?.[0] ?? ''
  const closer = range.closer ?? (opening === '\\(' ? '\\)' : opening === '\\[' ? '\\]' : opening)
  const from = opening ? range.bodyFrom - opening.length : range.from
  const closed = (range.kind === 'inline' || range.kind === 'block') && (closer === '' || source.startsWith(closer, range.bodyTo))
  return { ...range, from, to: closed && closer ? range.bodyTo + closer.length : range.to, opening, closer, closed,
    multi: source.includes('\n', from) && source.indexOf('\n', from) < range.to }
}

/** Scan groups, delimiters, sizing control sequences, macro bodies, and named
 * environments. Each entry carries exact source offsets. Comments and escaped
 * characters do not create brackets. Recovery does not pair crossed groups. */
export function denMathStructure(source, range) {
  const { bodyFrom: start, bodyTo: end } = range
  const tokens = [], pairs = [], scopes = [], stack = [], envs = []
  if (end - start > DEN_MATH_STRUCTURE_LIMIT) return { tokens, pairs, scopes }
  let last = null
  const atom = at => {
    if (source[at] !== '\\') return { value: source[at] ?? '', to: at + 1 }
    let stop = at + 1
    if (/[A-Za-z]/u.test(source[stop] ?? '')) while (stop < end && /[A-Za-z]/u.test(source[stop])) stop++
    else stop = Math.min(end, stop + 1)
    return { value: source.slice(at, stop), to: stop }
  }
  const record = (kind, from, to, value, extra) => {
    const token = { kind, from, to, value, ...extra }
    tokens.push(token); last = token
    return token
  }
  for (let i = start; i < end;) {
    if (source[i] === '%') {
      const row = source.indexOf('\n', i)
      i = row < 0 ? end : Math.min(row, end)
      last = null; continue
    }
    if (/\s/u.test(source[i])) { i++; continue }
    const prev = last, from = i, initial = atom(i)
    let { value } = initial
    i = initial.to
    if (value === '\\begin' || value === '\\end') {
      const arg = /^\s*\{([A-Za-z]+\*?)\}/u.exec(source.slice(i, Math.min(i + 64, end)))
      if (arg) {
        const kind = value === '\\begin' ? 'envOpen' : 'envClose'
        const name = arg[1]
        i += arg[0].length
        const token = record(kind, from, i, value, { name })
        if (kind === 'envOpen') envs.push(token)
        else if (envs.at(-1)?.name === name) {
          const open = envs.pop()
          scopes.push({ kind: 'environment', name, from: open.from, to: token.to, bodyFrom: open.to, bodyTo: token.from, closed: true })
        }
        continue
      }
    }
    const directional = DEN_MATH_LEFT_CMDS.has(value) ? 'open' : DEN_MATH_RIGHT_CMDS.has(value) ? 'close' : null
    const size = directional || DEN_MATH_SIZE_CMDS.has(value)
    const control = size ? value : undefined
    let delimiterFrom = from
    if (size) {
      let next = i
      while (next < end && /[ \t]/u.test(source[next])) next++
      const delim = atom(next)
      if (next < end && DEN_MATH_SIZED.has(delim.value) && !['{', '}'].includes(delim.value)) {
        delimiterFrom = next
        i = delim.to
        value = delim.value
      } else {
        record(directional === 'close' ? 'unfinishedClose' : 'control', from, i, value)
        continue
      }
    }
    const kind = directional ?? (Object.hasOwn(DEN_MATH_PAIRS, value) ? 'open' : DEN_MATH_RIGHT.has(value) ? 'close' : 'atom')
    const depth = stack.length
    const token = record(kind, from, i, value, { control, delimiterFrom, depth })
    if (kind === 'open') {
      if (value === '{' && !control) {
        if (prev?.value === '^' || prev?.value === '_') token.macro = prev.value
        else if (prev?.value?.startsWith('\\') && /^(?:\\[A-Za-z]+)$/u.test(prev.value)) token.macro = prev.value.slice(1)
      }
      stack.push(token)
    } else if (kind === 'close') {
      const open = stack.at(-1)
      const directionalPair = DEN_MATH_LEFT_CMDS.has(open?.control) && DEN_MATH_RIGHT_CMDS.has(control)
      const plainPair = !DEN_MATH_LEFT_CMDS.has(open?.control) && !DEN_MATH_RIGHT_CMDS.has(control) && DEN_MATH_PAIRS[open?.value] === value
      if (open && (directionalPair || plainPair)) {
        stack.pop()
        pairs.push({ open, close: token, depth: open.depth })
        if (open.macro) scopes.push({ kind: 'command', name: open.macro, from: open.from, to: token.to, bodyFrom: open.to, bodyTo: token.from, closed: true })
      }
    }
  }
  for (const env of envs) scopes.push({ kind: 'environment', name: env.name, from: env.from, to: end, bodyFrom: env.to, bodyTo: end, closed: false })
  for (const open of stack) if (open.macro) scopes.push({ kind: 'command', name: open.macro, from: open.from, to: end, bodyFrom: open.to, bodyTo: end, closed: false })
  return { tokens, pairs, scopes }
}

function denMathContext(source, position, scan) {
  const range = denMathEquationAt(source, position, scan)
  return range && { range, ...denMathStructure(source, range) }
}
function denMathScope(ctx, pos, include) {
  return ctx.scopes.filter(s => s.bodyFrom <= pos && pos <= s.bodyTo && include(s))
    .sort((a, b) => b.bodyFrom - a.bodyFrom || a.bodyTo - b.bodyTo)[0] ?? null
}
function denMathTextScope(ctx, pos) {
  return denMathScope(ctx, pos, s => s.kind === 'command' && DEN_MATH_TEXT_CMDS.has(s.name))
}
function denMathCommentAt(source, pos, ctx) {
  const line = denMathLine(source, pos)
  for (let off = Math.max(ctx.range.bodyFrom, line.from); off < pos; off++) {
    if (source[off] === '%' && !denMathEscaped(source, off)) return true
  }
  return false
}
const denMathSelection = (anchor, head = anchor) => ({ anchor, head })
const denMathChange = (from, to, insert, anchor = from + insert.length) => ({ changes: { from, to, insert }, selection: denMathSelection(anchor), scrollIntoView: true })

export function denMathFractionPlan(source, from, to, opts, scan) {
  const settings = denMathOptions(opts)
  if (!settings.autofractionEnabled || from > to) return null
  const ctx = denMathContext(source, to, scan)
  if (!ctx || from < ctx.range.bodyFrom || denMathTextScope(ctx, to) || denMathCommentAt(source, to, ctx)) return null
  if (denMathScope(ctx, to, s => s.kind === 'command' && ['^', 'pu'].includes(s.name))) return null
  const { range, pairs, tokens } = ctx
  let start = from
  if (from === to) {
    const closing = new Map(pairs.map(pair => [pair.close.to, pair]))
    const tokensByEnd = new Map(tokens.map(token => [token.to, token]))
    const breaks = ` \n\r$([{${typeof settings.autofractionBreakingChars === 'string' ? settings.autofractionBreakingChars.slice(0, 64) : '+-=\t'}`
    for (; start > range.bodyFrom;) {
      const pair = closing.get(start)
      if (pair) { start = pair.open.from; continue }
      const token = tokensByEnd.get(start)
      if (token && (token.kind === 'close' || token.kind === 'envClose')) break
      if (source[start - 1] === ' ') {
        const previous = tokensByEnd.get(start - 1)?.value
        if (start < to && previous?.startsWith('\\') && Object.hasOwn(DEN_MATH_GREEK, previous.slice(1))) { start--; continue }
      }
      if (breaks.includes(source[start - 1]) && !denMathEscaped(source, start - 1)) break
      if (token?.kind === 'envOpen') break
      start = token?.value?.startsWith('\\') ? token.from : start - 1
    }
  }
  if (start === to) return null
  const strip = pairs.find(pair => pair.open.from === start && pair.close.to === to && pair.open.value === '(' && pair.close.value === ')' && !pair.open.control && !pair.close.control)
  const numerator = source.slice(strip ? strip.open.to : start, strip ? strip.close.from : to)
  const frac = typeof settings.autofractionSymbol === 'string' && /^\\[A-Za-z]+$/u.test(settings.autofractionSymbol) ? settings.autofractionSymbol : '\\frac'
  const insert = frac + '{' + numerator + '}{}'
  const denominator = start + insert.length - 1
  const numeratorAt = start + frac.length + 1
  return { ...denMathChange(start, to, insert, numerator ? denominator : numeratorAt),
    tabstops: numerator ? [{ from: denominator, to: denominator }] : [{ from: numeratorAt, to: numeratorAt }, { from: denominator, to: denominator }],
    end: start + insert.length }
}

function denMathLinePrefix(source, line) {
  const row = source.slice(line.from, line.to)
  return /^[\t ]*(?:>[\t ]*)*/u.exec(row)?.[0] ?? ''
}
function denMathMatrixPlan(source, key, pos, ctx, scope, nestedStops) {
  if (key === 'Tab') return nestedStops ? { selection: denMathSelection(nestedStops.to), scrollIntoView: true } : denMathChange(pos, pos, ' & ')
  const line = denMathLine(source, pos)
  if (key === 'Enter') {
    const bodyOnLine = source.slice(Math.max(line.from + denMathLinePrefix(source, line).length, scope.bodyFrom), pos)
    const cells = /(?:^|\\\\)([\s&]*)/u.exec(bodyOnLine)?.[1].trimStart() ?? ''
    const insert = scope.bodyFrom <= line.from && scope.bodyTo > line.to
      ? ' \\\\\n' + denMathLinePrefix(source, line) + cells
      : source.slice(scope.from, scope.to).includes('\n')
        ? ' \\\\\n' + denMathLinePrefix(source, line) + cells : ' \\\\  ' + cells
    return denMathChange(pos, pos, insert)
  }
  if (key !== 'Shift-Enter') return null
  if (scope.to <= line.to || line.last || line.to >= ctx.range.bodyTo) return scope.closed ? { selection: denMathSelection(scope.to), scrollIntoView: true } : null
  const next = denMathLine(source, line.to + 1)
  const destination = scope.closed && scope.to <= next.to ? scope.to : Math.min(next.to, ctx.range.bodyTo)
  return destination > pos ? { selection: denMathSelection(destination), scrollIntoView: true } : null
}

function denMathPairInScope(pair, scope) {
  return !scope || (scope.bodyFrom <= pair.open.from && pair.close.to <= scope.bodyTo)
}

function denMathMatrixScope(ctx, pos, settings) {
  if (!settings.matrixShortcutsEnabled) return null
  const scope = denMathScope(ctx, pos, s => s.kind === 'environment' || s.kind === 'command' && s.name && !['^', '_'].includes(s.name))
  if (!scope) return null
  const enabled = scope.kind === 'environment'
    ? denMathArray(settings.matrixShortcutsEnvNames, DEN_MATH_MATRIX_ENVS).includes(scope.name.replace(/\*$/u, ''))
    : denMathArray(settings.matrixShortcutsMacroNames, ['eqalign']).includes(scope.name)
  return enabled ? scope : null
}

function denMathAdjacentCloser(ctx, pos, scope) {
  return ctx.pairs.find(pair => pair.close.from === pos && [')', ']', '}'].includes(pair.close.value) && denMathPairInScope(pair, scope))?.close
}

function denMathForwardExit(source, pos, range) {
  if (!range.closed || !range.closer) return null
  if (!range.multi) return { selection: denMathSelection(range.to), scrollIntoView: true }
  const start = denMathLine(source, range.from), closing = denMathLine(source, range.to)
  const prefix = denMathLinePrefix(source, start)
  const cursor = denMathLine(source, pos)
  const changes = []
  const tail = source.slice(pos, Math.min(cursor.to, range.bodyTo))
  const trim = /^[\t ]+$/u.test(tail) ? tail.length : 0
  if (trim) changes.push({ from: pos, to: pos + trim, insert: '' })
  if (closing.last) changes.push({ from: closing.to, to: closing.to, insert: '\n' + prefix })
  else {
    const next = denMathLine(source, closing.to + 1)
    if (!source.slice(next.from, next.to).trim() && source.slice(next.from, next.to) !== prefix) changes.push({ from: next.from, to: next.to, insert: prefix })
    else if (source.slice(next.from, next.to).trim()) return { changes, selection: denMathSelection(next.from - trim), scrollIntoView: true }
  }
  return { changes, selection: denMathSelection(closing.to + 1 + prefix.length - trim), scrollIntoView: true }
}

export function denMathKeyPlan(source, key, from, to, opts, scan) {
  const settings = denMathOptions(opts)
  if (from !== to) return null
  const pos = to
  const ctx = denMathContext(source, pos, scan)
  if (!ctx) return null
  const { range, tokens, pairs } = ctx
  if (key === 'Backspace' && settings.autoDelete$ && range.bodyFrom === range.bodyTo && range.closed && range.opening === range.closer && /^\$\$?$/u.test(range.opening)) {
    return denMathChange(range.from, range.to, '')
  }
  if (denMathTextScope(ctx, pos) || denMathCommentAt(source, pos, ctx)) return null
  if (key === 'Backspace') {
    // Only delete a literal, empty and structurally matched pair. Neither
    // selected content nor a distant/escaped closing delimiter is ours.
    const empty = pairs.find(({ open, close }) => open.to === pos && close.from === pos
      && !open.control && !close.control && ['(', '[', '{'].includes(open.value))
    return empty ? { ...denMathChange(empty.open.from, empty.close.to, ''), isolatePairDelete: true } : null
  }
  const matrix = denMathMatrixScope(ctx, pos, settings)
  if (key === 'Tab' && settings.taboutEnabled) {
    // An actual closing bracket under the caret is a local stop, even when
    // an imported delimiter list would only pick up the next outer closer.
    const immediate = denMathAdjacentCloser(ctx, pos, matrix)
    if (immediate) return { selection: denMathSelection(immediate.to), scrollIntoView: true }
  }
  const operators = denMathArray(settings.taboutClosingSymbols, DEN_NOTE_MATH_INPUT_DEFAULTS.taboutClosingSymbols)
  const closing = token => (token.kind === 'close' && (DEN_MATH_RIGHT_CMDS.has(token.control) || operators.includes(token.value))) || token.kind === 'unfinishedClose'
  if (matrix && ['Tab', 'Enter', 'Shift-Enter'].includes(key)) {
    const nested = settings.taboutEnabled ? pairs.filter(p => p.open.to <= pos && pos < p.close.to && closing(p.close) && denMathPairInScope(p, matrix))
      .sort((a, b) => a.close.to - b.close.to)[0]?.close : null
    return denMathMatrixPlan(source, key, pos, ctx, matrix, nested)
  }
  if (!settings.taboutEnabled) return null
  if (key === 'Tab') {
    const next = tokens.find(token => token.to > pos && closing(token))
    if (next) return { selection: denMathSelection(next.to), scrollIntoView: true }
    if (!settings.taboutExitEquationOnlyOnEOL || !source.slice(pos, range.bodyTo).trim()) return denMathForwardExit(source, pos, range)
  }
  if (key === 'Shift-Tab') {
    const prev = tokens.findLast(token => token.from < pos && token.kind === 'open')
    if (prev) return { selection: denMathSelection(prev.from), scrollIntoView: true }
    if (range.opening && range.from < pos && (!settings.taboutExitEquationOnlyOnEOL || !source.slice(range.bodyFrom, pos).trim())) return { selection: denMathSelection(range.from), scrollIntoView: true }
  }
  return null
}

export function denMathEnlargeChanges(source, position, opts, scan) {
  const settings = denMathOptions(opts)
  if (!settings.autoEnlargeBrackets) return []
  const ctx = denMathContext(source, position, scan)
  if (!ctx) return []
  const triggers = denMathArray(settings.autoEnlargeBracketsTriggers, DEN_NOTE_MATH_INPUT_DEFAULTS.autoEnlargeBracketsTriggers)
    .map(t => String(t).replace(/^\\/u, '')).filter(t => /^[A-Za-z]+$/u.test(t))
  const tall = ctx.tokens.filter(t => t.kind === 'atom' && t.value.startsWith('\\') && triggers.includes(t.value.slice(1)))
  if (!tall.length) return []
  const changes = []
  for (const { open, close } of ctx.pairs) {
    if (open.control || close.control || open.value === '{' || denMathTextScope(ctx, open.from)
      || !tall.some(t => open.to <= t.from && t.to <= close.from)) continue
    const before = settings.autoEnlargeBracketsSpace && !/\s/u.test(source[open.to] ?? '') ? ' ' : ''
    const after = settings.autoEnlargeBracketsSpace && !/\s/u.test(source[close.from - 1] ?? '') ? ' ' : ''
    const openGap = /^\\[A-Za-z]+$/u.test(open.value) ? ' ' : ''
    const closeGap = /^\\[A-Za-z]+$/u.test(close.value) ? ' ' : ''
    changes.push({ from: open.from, to: open.to, insert: '\\left' + openGap + open.value + before },
      { from: close.from, to: close.to, insert: after + '\\right' + closeGap + close.value })
  }
  return changes.sort((a, b) => a.from - b.from)
}

export function denMathEquationPlan(source, action, position, scan) {
  const range = denMathEquationAt(source, position, scan)
  if (!range) return null
  const { bodyFrom, bodyTo } = range
  const raw = source.slice(bodyFrom, bodyTo)
  const left = raw.startsWith('\n') ? 1 : 0, right = raw.endsWith('\n') && raw.length > left ? 1 : 0
  const from = bodyFrom + left, to = bodyTo - right
  if (action === 'select') return { selection: denMathSelection(from, to), scrollIntoView: true }
  if (action !== 'box' || from === to) return null
  const leading = range.kind === 'block' && left === 0 ? '\n' : ''
  const trailing = range.kind === 'block' && right === 0 ? '\n' : ''
  const insert = leading + '\\boxed{' + source.slice(from, to) + '}' + trailing
  return denMathChange(from, to, insert, Math.max(from, Math.min(to, position)) + leading.length + '\\boxed{'.length)
}

export function denMathConcealPlan(source, ctx, positions = [], linewise = false) {
  const hidden = []
  const revealed = (from, to) => positions.some(({ from: a, to: b }) => a <= to && b >= from
    || linewise && denMathLine(source, a).from <= to && denMathLine(source, b).to >= from)
  const add = (from, to, glyph) => { if (!revealed(from, to) && !denMathTextScope(ctx, from)) hidden.push({ from, to, glyph }) }
  const pattern = /(?<![\\])(?:([_^])(?:\{([0-9a-z=+()\-]+)\}|([0-9a-z=+()\-]))|\\(dot|ddot|bar|hat|tilde|vec)\{([\p{L}]|\\[A-Za-z]+)\}|\\([A-Za-z]+))/gu
  const limit = ctx.range.bodyFrom
  for (const m of source.slice(limit, ctx.range.bodyTo).matchAll(pattern)) {
    const from = limit + m.index
    if (denMathCommentAt(source, from, ctx)) continue
    if (m[1]) {
      const map = m[1] === '^' ? DEN_MATH_SUPER : DEN_MATH_SUB
      const chars = [...(m[2] ?? m[3])]
      if (chars.every(c => Object.hasOwn(map, c))) add(from, from + m[0].length, chars.map(c => map[c]).join(''))
    } else if (m[4]) {
      const c = m[5].startsWith('\\') ? DEN_MATH_GREEK[m[5].slice(1)] : m[5]
      if (c) add(from, from + m[0].length, (c + DEN_MATH_ACCENTS[m[4]]).normalize('NFC'))
    } else if (Object.hasOwn(DEN_MATH_CONCEAL, m[6])) add(from, from + m[0].length, DEN_MATH_CONCEAL[m[6]])
  }
  return hidden
}

// Color is a projection of the existing lexer, not another parser or a
// replacement. Keep adjacent identifiers/digits in runs instead of emitting
// an editor span for every letter in a long display equation.
function denMathGlyphTone(source) {
  if (source[0] === '^' || source[0] === '_') return 'script'
  const name = source.slice(1)
  if (Object.hasOwn(DEN_MATH_GREEK, name) || /^(?:dot|ddot|bar|hat|tilde|vec)\{/u.test(name)) return 'variable'
  return Object.hasOwn(DEN_MATH_CONCEAL, name) ? 'operator' : 'command'
}

export function denMathSourceTones(tokens) {
  const result = []
  function add(from, to, tone) {
    if (to <= from) return
    const last = result.at(-1)
    if (last?.tone === tone && last.to === from) last.to = to
    else result.push({ from, to, tone })
  }
  for (const t of tokens) {
    if (t.kind === 'envOpen' || t.kind === 'envClose') {
      const split = t.from + t.value.length
      add(t.from, split, 'command'); add(split, t.to, 'variable')
    } else if (t.control) {
      add(t.from, t.from + t.control.length, 'command')
    } else if (t.kind === 'atom') {
      const v = t.value
      const tone = /^\d/u.test(v) ? 'number'
        : /^[_^]$/u.test(v) ? 'script'
          : /^\\\\$|^[+=&<>*/−-]$/u.test(v) ? 'operator'
            : v.startsWith('\\') ? denMathGlyphTone(v) : /^[A-Za-z\p{Script=Greek}]/u.test(v) ? 'variable' : null
      if (tone) add(t.from, t.to, tone)
    }
  }
  return result
}

// Custom replacement is structured text plus exact UTF-16 ranges. Inserting
// selected or captured source must never feed it into a second template parser.
export function denNoteFieldStack({ StateField, StateEffect, isolateHistory }) {
  const set = StateEffect.define(), push = StateEffect.define()
  const contains = (frame, ranges) => ranges.every(r => frame.groups[frame.index].some(f => f.from <= r.from && r.to <= f.to))
  const fields = StateField.define({
    create: () => null,
    update(previous, tr) {
      const update = tr.effects.find(effect => effect.is(set))
      if (update) return update.value?.length ? update.value : null
      if (tr.isUserEvent('undo') || tr.isUserEvent('redo')) return null
      const child = tr.effects.find(effect => effect.is(push))
      if (!previous?.length && !child) return previous
      let frames = previous ?? []
      if (tr.docChanged) {
        const map = (p, assoc) => tr.changes.mapPos(p, assoc)
        frames = frames.map(frame => ({ ...frame, end: map(frame.end, 1), groups: frame.groups.map((group, i) => group.map(r => {
          const side = i < frame.index ? -1 : 1
          return i !== frame.index && r.from === r.to ? { from: map(r.from, side), to: map(r.to, side) }
            : { from: map(r.from, i === frame.index ? -1 : 1), to: map(r.to, i === frame.index ? 1 : -1) }
        })) }))
      }
      if (tr.selection) while (frames.length && !contains(frames.at(-1), tr.newSelection.ranges)) frames = frames.slice(0, -1)
      return child ? [...frames.slice(-15), child.value] : frames.length ? frames : null
    },
  })
  const select = (editor, ranges) => {
    const Sel = editor.state.selection.constructor
    return Sel.create(ranges.map(({ from, to }) => Sel.range(from, to)))
  }
  function insert(editor, plan, event) {
    const groups = plan.fields.map(group => group.map(({ from, to }) => ({ from: plan.from + from, to: plan.from + to })))
    const end = plan.from + plan.text.length
    const group = groups[0]
    const anchor = Number.isInteger(plan.cursorOffset) && plan.cursorOffset >= 0 && plan.cursorOffset <= plan.text.length
      ? plan.from + plan.cursorOffset : end
    editor.dispatch({ changes: { from: plan.from, to: plan.to, insert: plan.text },
      selection: group ? select(editor, group) : { anchor },
      effects: group ? push.of({ groups, index: 0, end }) : [], scrollIntoView: true, userEvent: event,
      annotations: isolateHistory?.of('before') })
    return true
  }
  function step(editor, direction) {
    const frames = editor.state.field(fields, false) ?? []
    for (let i = frames.length - 1; i >= 0; --i) {
      const state = frames[i], index = state.index + direction, group = state.groups[index]
      if (!group && i) continue // completed child: resume the parent's next/previous field
      if (index < 0) return true
      editor.dispatch({ selection: group ? select(editor, group) : { anchor: state.end },
        effects: set.of(group ? [...frames.slice(0, i), { ...state, index }] : []), scrollIntoView: true })
      return true
    }
    return false
  }
  function clear(editor) {
    if (!editor.state.field(fields, false)?.length) return false
    editor.dispatch({ effects: set.of([]) })
    return true
  }
  function innerTabBeforeFieldExit(editor, target) {
    const frame = editor.state.field(fields, false)?.at(-1)
    if (!frame) return false
    const at = editor.state.selection.main.head
    return frame.groups[frame.index].some(f => f.from <= at && target <= f.to)
      && (frame.groups[frame.index + 1]?.every(f => target < f.from) ?? target < frame.end)
  }
  return { fields, insert, step, clear, innerTabBeforeFieldExit,
    fraction: (stops, end) => push.of({ groups: stops.map(stop => [stop]), index: 0, end }) }
}

export function createDenNoteMathInput(assets, { getSettings, getScan, getStateScan, getPlannedMath, customStops } = {}) {
  const { Decoration, EditorView, StateEffect, StateField, WidgetType, katex, showTooltip } = assets
  const ownStops = !customStops
  customStops ??= denNoteFieldStack(assets)
  const settings = () => denMathOptions(getSettings?.())
  const focus = StateEffect.define()
  const refresh = StateEffect.define()
  const guards = view => !view.composing && !view.compositionStarted && !view.state.readOnly
  const scan = view => getScan?.(view)
  const selectState = range => ({ anchor: range.anchor, head: range.head })
  class Glyph extends WidgetType {
    constructor(value, tone, script, parts, font) {
      super(); this.value = value; this.tone = tone; this.script = script; this.parts = parts; this.font = font
      this.identity = JSON.stringify([value, tone, script, parts, font])
    }
    eq(other) { return this.identity === other.identity }
    toDOM(view) {
      const doc = view.dom.ownerDocument
      const paint = (node, value, script, parts) => {
        if (script) node.dataset.script = script
        if (!parts) node.textContent = value
        else for (const part of parts) {
          const child = doc.createElement('span')
          paint(child, part.glyph, part.script, part.parts)
          node.append(child)
        }
      }
      const node = doc.createElement('span')
      node.className = `kden-math-input-glyph kden-math-ink-${this.tone}`
      if (this.font) node.dataset.mathFont = this.font
      paint(node, this.value, this.script, this.parts)
      return node
    }
    ignoreEvent() { return false }
  }
  function formulaDOM(view, latex, block) {
    const preview = view.dom.ownerDocument.createElement('span')
    preview.className = 'kden-math-input-preview'
    try { denRenderNoteMath(katex, preview, latex, block) }
    catch { preview.hidden = true }
    return preview
  }
  class Formula extends WidgetType {
    constructor(latex, block, above) { super(); this.latex = latex; this.block = block; this.above = above }
    eq(other) { return this.latex === other.latex && this.block === other.block && this.above === other.above }
    toDOM(view) {
      const anchor = view.dom.ownerDocument.createElement('span')
      anchor.className = 'kden-math-input-anchor'
      anchor.ariaHidden = 'true'
      const preview = formulaDOM(view, this.latex, this.block)
      preview.classList.add(this.above ? 'kden-math-input-above' : 'kden-math-input-below')
      anchor.append(preview)
      return anchor
    }
  }
  class BlockPreview extends WidgetType {
    constructor(latex) { super(); this.latex = latex }
    eq(other) { return this.latex === other.latex }
    paint(node) {
      try { denRenderNoteMath(katex, node, this.latex, true); node.hidden = false }
      catch { node.replaceChildren(); node.hidden = true }
    }
    updateDOM(node) { this.paint(node); return true }
    toDOM(view) {
      const node = view.dom.ownerDocument.createElement('div')
      node.className = 'kden-note-math kden-note-math-block kden-note-math-while-editing'
      node.setAttribute('aria-hidden', 'true')
      this.paint(node)
      return node
    }
  }
  function decorations(state, source, parsed, focused) {
    const opts = settings(), ranges = state.selection.ranges, { main } = state.selection
    if (!focused || state.readOnly) return { marks: Decoration.none, styleMarks: Decoration.none, tooltip: null }
    // The preview follows the complete source block, including its fences;
    // authoring commands still use the stricter body-only equation context.
    const scanned = parsed.math.find(token => token.kind === 'block' && token.from <= main.head && main.head <= token.to)
    const range = scanned ? { ...scanned, closed: true,
      opening: source.slice(scanned.bodyFrom - 2, scanned.bodyFrom) } : denMathEquationAt(source, main.head, parsed)
    if (!range) return { marks: Decoration.none, styleMarks: Decoration.none, tooltip: null }
    const current = { range, ...denMathStructure(source, range) }, { pairs } = current
    const output = [], styleMarks = []
    const mark = (from, to, classes) => {
      if (from < to && classes) output.push(Decoration.mark({ class: classes }).range(from, to))
    }
    if (opts.highlightDollarEnabled && /^\$\$?$/u.test(range.opening)) {
      mark(range.from, range.bodyFrom, 'kden-math-input-dollar')
      if (range.closed) mark(range.bodyTo, range.to, 'kden-math-input-dollar')
    }
    const active = pairs.filter(({ open, close }) => open.from <= main.head && main.head <= close.to)
      .sort((a, b) => a.close.to - a.open.from - (b.close.to - b.open.from))[0]
    for (const pair of pairs) {
      const classes = [opts.colorPairedBracketsEnabled ? `kden-math-input-depth-${pair.depth % 4}` : '',
        opts.highlightCursorBracketsEnabled && active === pair ? 'kden-math-input-pair' : ''].filter(Boolean).join(' ')
      mark(pair.open.from, pair.open.to, classes); mark(pair.close.from, pair.close.to, classes)
    }
    mark(range.from, range.to, 'kden-math-input-source')
    if (opts.concealEnabled) {
      for (const { from, to, tone } of denMathSourceTones(current.tokens)) mark(from, to, `kden-math-ink-${tone}`)
      const legacy = denMathConcealPlan(source, current, ranges, opts.concealLinewise)
      const styles = []
      for (const { from, to, glyph, tone, script, parts, font } of denMathCompactProjection(source, current, ranges, opts.concealLinewise, legacy, styles, opts.concealVulgarFractions)) {
        output.push(Decoration.replace({ widget: new Glyph(glyph, tone ?? denMathGlyphTone(source.slice(from, to)), script, parts, font) }).range(from, to))
      }
      for (const { from, to, font, line, color } of styles) {
        const attributes = {}
        if (font) attributes['data-math-font'] = font
        if (line) attributes['data-math-line'] = line
        if (color) attributes.style = `--kden-conceal-color:${color};color:${color}`
        styleMarks.push(Decoration.mark({ class: 'kden-math-conceal-style', attributes }).range(from, to))
      }
    }
    const block = range.kind === 'block' || range.kind === 'openBlock'
    let tooltip = null
    if (opts.mathPreviewEnabled && ranges.length === 1 && main.empty && katex) {
      const raw = source.slice(range.bodyFrom, range.bodyTo).trim()
      const latex = (getPlannedMath?.(state, range) ?? raw).trim()
      if (block) {
        if (opts.mathPreviewBelowEditedBlock && scanned && raw && latex && latex.length <= 12_000) {
          const row = state.doc.lineAt(scanned.to)
          output.push(Decoration.widget({ widget: new BlockPreview(latex), block: true, side: 1 }).range(row.to))
        }
      } else if (raw && latex && latex.length <= 1200) {
        const above = opts.mathPreviewPositionIsAbove
        if (showTooltip) tooltip = { pos: main.head, above, arrow: false, create(view) { return { dom: formulaDOM(view, latex, false) } } }
        else output.push(Decoration.widget({ widget: new Formula(latex, false, above), side: 1 }).range(main.head))
      }
    }
    return { marks: Decoration.set(output, true), styleMarks: Decoration.set(styleMarks, true), tooltip }
  }
  const display = StateField.define({
    create(state) { const source = state.doc.toString(); return { source, parsed: null, focused: false, marks: Decoration.none, styleMarks: Decoration.none, tooltip: null } },
    update(previous, tr) {
      const event = tr.effects.find(e => e.is(focus))
      const force = tr.effects.some(e => e.is(refresh))
      const focused = event ? event.value : previous.focused
      if (!tr.docChanged && !tr.selection && focused === previous.focused && !force && tr.startState.readOnly === tr.state.readOnly) return previous
      const source = tr.docChanged ? tr.newDoc.toString() : previous.source
      const parsed = focused ? (!tr.docChanged && previous.parsed) || getStateScan?.(tr.state) || denNoteScan(source) : null
      return { source, parsed, focused, ...decorations(tr.state, source, parsed, focused) }
    },
    provide: field => [EditorView.decorations.from(field, value => value.marks),
      EditorView.outerDecorations.from(field, value => value.styleMarks),
      ...(showTooltip ? [showTooltip.from(field, value => value.tooltip)] : [])],
  })
  const ink = (accent, weight) => `var(--kden-conceal-color, color-mix(in oklab, var(--dsw-alias-${accent}) ${weight}%, var(--dsw-alias-label-primary)))`
  const mathFont = 'ui-monospace, "SF Mono", Menlo, Consolas, "DejaVu Sans Mono", monospace'
  const theme = EditorView.theme({
    '.kden-math-input-source, .kden-math-input-glyph': { fontFamily: mathFont, fontStyle: 'italic', fontVariantLigatures: 'none' },
    '.kden-math-input-source': { fontSize: '.94em' },
    '.kden-math-input-glyph[data-script], .kden-math-input-glyph [data-script]': { position: 'relative', fontSize: '.78em' },
    '.kden-math-input-glyph[data-script="sup"], .kden-math-input-glyph [data-script="sup"]': { top: '-.38em' },
    '.kden-math-input-glyph[data-script="sub"], .kden-math-input-glyph [data-script="sub"]': { top: '.22em' },
    '[data-math-font="roman"], [data-math-font="text"], [data-math-font="roman"] .kden-math-input-glyph': { fontStyle: 'normal' },
    '[data-math-font] .kden-math-input-glyph:not([data-math-font])': { fontFamily: 'inherit' },
    '[data-math-font="bold"], [data-math-font="bold-roman"]': { fontWeight: '700' },
    '[data-math-font="bold-roman"], [data-math-font="bold-roman"] .kden-math-input-glyph': { fontStyle: 'normal' },
    '[data-math-font="calligraphic"]': { fontFamily: 'KaTeX_Caligraphic, cursive', fontStyle: 'normal' },
    '[data-math-font="script"]': { fontFamily: 'KaTeX_Script, cursive', fontStyle: 'normal' },
    '[data-math-font="double-struck"]': { fontFamily: 'KaTeX_AMS, serif', fontStyle: 'normal' },
    '[data-math-font="fraktur"]': { fontFamily: 'KaTeX_Fraktur, serif', fontStyle: 'normal' },
    '[data-math-line="overline"], [data-math-line="bar"]': { textDecoration: 'overline' },
    '[data-math-line="underline"]': { textDecoration: 'underline' },
    '[data-math-line="hat"], [data-math-line="dot"], [data-math-line="ddot"], [data-math-line="tilde"], [data-math-line="vec"], [data-math-line="overrightarrow"]': { position: 'relative' },
    ...Object.fromEntries(Object.entries({ hat: 'ˆ', dot: '˙', ddot: '¨', tilde: '˜', vec: '→', overrightarrow: '→' }).map(([accent, glyph]) =>
      [`[data-math-line="${accent}"]::before`, { content: JSON.stringify(glyph), position: 'absolute', left: '50%', top: '-.65em',
        transform: 'translateX(-50%)', fontSize: '.7em', lineHeight: '1', pointerEvents: 'none' }])),
    '.kden-math-ink-variable': { color: ink('state-success-primary', 56) },
    '.kden-math-ink-command': { color: ink('brand-primary', 67) },
    '.kden-math-ink-script': { color: ink('brand-primary', 82) },
    '.kden-math-ink-number': { color: ink('state-warn-primary', 65) },
    '.kden-math-ink-operator': { color: ink('state-error-primary', 62) },
    '.kden-math-input-depth-0': { color: ink('brand-primary', 75) },
    '.kden-math-input-depth-1': { color: ink('state-error-primary', 63) },
    '.kden-math-input-depth-2': { color: ink('state-warn-primary', 59) },
    '.kden-math-input-depth-3': { color: ink('state-success-primary', 62) },
    '.kden-math-input-pair': { backgroundColor: 'var(--dsw-alias-bg-layer-2)', outline: '1px solid var(--dsw-alias-border-l2)', borderRadius: '2px' },
    '.kden-math-input-dollar': { color: 'var(--dsw-alias-label-secondary)', fontWeight: '650' },
    '.kden-math-input-anchor': { position: 'relative', display: 'inline', width: '0', height: '0', pointerEvents: 'none', zIndex: '2' },
    '.kden-math-input-preview': { display: 'block', userSelect: 'none', maxWidth: 'min(50vw, 360px)', width: 'max-content', whiteSpace: 'normal', overflow: 'hidden',
      color: 'var(--dsw-alias-label-primary)', backgroundColor: 'var(--dsw-alias-bg-layer-2)', border: '1px solid var(--dsw-alias-border-l2)', borderRadius: '6px', padding: '4px 8px' },
    '.kden-math-input-above': { position: 'absolute', left: '0', bottom: '1.65em' },
    '.kden-math-input-below': { position: 'absolute', left: '0', top: '1.65em' },
    '.kden-math-input-preview .katex': { fontSize: '1.08em' },
    '.kden-math-input-preview .katex-display': { margin: '0' },
  })
  const extensions = [...(ownStops ? [customStops.fields] : []), display, theme, EditorView.domEventHandlers({
    focus: (_, view) => view.dispatch({ effects: focus.of(true) }),
    blur: (_, view) => view.dispatch({ effects: focus.of(false) }),
  })]
  function installFraction(view, plan) {
    const old = view.state
    const first = old.update({ changes: plan.changes, selection: plan.selection, userEvent: 'input.type.math.fraction', scrollIntoView: true })
    if (!first.docChanged) return false
    const adjusted = denMathEnlargeChanges(first.newDoc.toString(), first.newSelection.main.head, settings())
    const tail = first.state.changes(adjusted)
    const stops = plan.tabstops.map(({ from, to }) => ({ from: tail.mapPos(from, -1), to: tail.mapPos(to, 1) }))
    const end = tail.mapPos(plan.end, -1)
    view.dispatch({ changes: first.changes.compose(tail), selection: selectState(first.newSelection.map(tail).main),
      effects: customStops.fraction(stops, end), userEvent: 'input.type.math.fraction', scrollIntoView: true })
    return true
  }
  function input(view, from, to, value) {
    if (!guards(view) || view.state.selection.ranges.length !== 1 || value.length !== 1) return false
    const source = view.state.doc.toString()
    if (value === '/') {
      const plan = denMathFractionPlan(source, from, to, settings(), scan(view))
      return plan ? installFraction(view, plan) : false
    }
    if (from !== to || !settings().taboutEnabled || ![')', ']', '}'].includes(value) || source[to] !== value) return false
    const ctx = denMathContext(source, to, scan(view))
    if (!ctx || denMathTextScope(ctx, to) || denMathCommentAt(source, to, ctx)) return false
    view.dispatch({ selection: denMathSelection(to + 1), scrollIntoView: true })
    return true
  }
  function innerTab(view) {
    if (!guards(view) || view.state.selection.ranges.length !== 1 || !settings().taboutEnabled) return false
    const { main } = view.state.selection, pos = main.head
    if (!main.empty || !customStops.innerTabBeforeFieldExit(view, pos + 1)
        || ![')', ']', '}'].includes(view.state.doc.sliceString(pos, pos + 1))) return false
    const text = view.state.doc.toString(), ctx = denMathContext(text, pos, scan(view))
    if (!ctx || denMathTextScope(ctx, pos) || denMathCommentAt(text, pos, ctx)
        || !denMathAdjacentCloser(ctx, pos, denMathMatrixScope(ctx, pos, settings()))) return false
    view.dispatch({ selection: denMathSelection(pos + 1), scrollIntoView: true })
    return true
  }
  function key(view, name) {
    if (!guards(view) || view.state.selection.ranges.length !== 1) return false
    const { from, to } = view.state.selection.main
    if (ownStops && (name === 'Tab' || name === 'Shift-Tab')
        && ((name === 'Tab' && innerTab(view)) || customStops.step(view, name === 'Tab' ? 1 : -1))) return true
    const plan = denMathKeyPlan(view.state.doc.toString(), name, from, to, settings(), scan(view))
    if (!plan) return false
    const { isolatePairDelete, ...spec } = plan
    view.dispatch({ ...spec, ...(spec.changes ? { userEvent: name === 'Backspace' ? 'delete.backward' : 'input.type.math' } : {}),
      ...(isolatePairDelete ? { annotations: assets.isolateHistory?.of('full') } : {}) })
    return true
  }
  function command(view, action) {
    if (!guards(view)) return false
    const spec = denMathEquationPlan(view.state.doc.toString(), action, view.state.selection.main.head, scan(view))
    if (!spec) return false
    view.dispatch({ ...spec, ...(spec.changes ? { userEvent: 'input.math.command' } : {}) })
    return true
  }
  function enlarge(view) {
    if (!guards(view)) return false
    const changes = denMathEnlargeChanges(view.state.doc.toString(), view.state.selection.main.head, settings(), scan(view))
    if (!changes.length) return false
    view.dispatch({ changes, userEvent: 'input.type.math.enlarge' })
    return true
  }
  return { extensions, input, key, innerTab, enlarge,
    refresh: view => view.dispatch({ effects: [refresh.of(null), focus.of(view.hasFocus === true)] }),
    selectEquation: view => command(view, 'select'), boxEquation: view => command(view, 'box') }
}
