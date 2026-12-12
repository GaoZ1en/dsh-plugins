// Editing conceal is a projection of local TeX syntax, not a second renderer.
// All offsets are UTF-16 editor coordinates and all glyphs are plain text.
import { DEN_CONCEAL_SYMBOLS, DEN_CONCEAL_GREEK, DEN_CONCEAL_NOT, DEN_CONCEAL_BRACKETS, DEN_CONCEAL_SIZED_BRACKETS, DEN_CONCEAL_OPERATORS, DEN_CONCEAL_FRACTIONS, DEN_CONCEAL_SOURCE_TABLES, DEN_CONCEAL_KATEX_LITERAL, DEN_CONCEAL_KATEX_UNSIZED } from './den-note-conceal-symbols.mjs'
import { denConcealWrappers, denConcealSafeColor } from './den-note-conceal-wrappers.mjs'

// Nested script projections are recursive and get progressively smaller.
const MAX_SCRIPT_DEPTH = 4
const DEN_CONCEAL_VULGAR_WIDTH = Math.max(...Object.keys(DEN_CONCEAL_FRACTIONS).map(key => key.length))
const FRAC = new Set(['\\frac', '\\dfrac', '\\tfrac'])
const GREEK = Object.freeze({ alpha: 'α', beta: 'β', gamma: 'γ', Gamma: 'Γ', delta: 'δ', Delta: 'Δ', epsilon: 'ϵ', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'ϑ', Theta: 'Θ', iota: 'ι', kappa: 'κ', lambda: 'λ', Lambda: 'Λ', mu: 'μ', nu: 'ν', xi: 'ξ', Xi: 'Ξ', pi: 'π', Pi: 'Π', varpi: 'ϖ', rho: 'ρ', varrho: 'ϱ', sigma: 'σ', Sigma: 'Σ', varsigma: 'ς', tau: 'τ', upsilon: 'υ', Upsilon: 'Υ', phi: 'ϕ', varphi: 'φ', Phi: 'Φ', chi: 'χ', psi: 'ψ', Psi: 'Ψ', omega: 'ω', Omega: 'Ω' })
const SPACING = new Map([['\\,', ' '], ['\\:', ' '], ['\\;', ' '], ['\\ ', ' '], ['\\thinspace', ' '], ['\\medspace', ' '], ['\\thickspace', ' '], ['\\enspace', ' '], ['\\quad', ' '], ['\\qquad', '  ']])
const OPERATORS = Object.freeze({ cdot: '·', times: '×', div: '÷', ast: '∗', star: '⋆', circ: '∘', bullet: '∙', oplus: '⊕', otimes: '⊗', to: '→', mapsto: '↦', leftarrow: '←', rightarrow: '→', leftrightarrow: '↔', Leftarrow: '⇐', Rightarrow: '⇒', Leftrightarrow: '⇔', gets: '←', le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠', equiv: '≡', approx: '≈', sim: '∼', simeq: '≃', cong: '≅', propto: '∝', mid: '∣', parallel: '∥', pm: '±', mp: '∓', in: '∈', notin: '∉', subset: '⊂', subseteq: '⊆', supset: '⊃', supseteq: '⊇', cap: '∩', cup: '∪', land: '∧', lor: '∨', wedge: '∧', vee: '∨', setminus: '∖' })
const NAMED = new Set('sin cos tan cot sec csc arcsin arccos arctan sinh cosh tanh coth exp log ln lg lim liminf limsup max min sup inf det dim ker gcd arg deg hom Pr'.split(' '))
const FRAC_UNARY = new Set('sqrt dot ddot bar hat tilde vec overrightarrow overline underline mathrm mathit mathbf boldsymbol mathcal mathbb mathscr mathfrak mathsf mathtt not bra ket braket set'.split(' '))
const DELIMITER = new Map([['(', '('], [')', ')'], ['[', '['], [']', ']'], ['|', '|'], ['<', '⟨'], ['>', '⟩'], ['/', '/'], ['\\{', '{'], ['\\}', '}'], ['\\lbrace', '{'], ['\\rbrace', '}'], ['\\lbrack', '['], ['\\rbrack', ']'], ['\\langle', '⟨'], ['\\rangle', '⟩'], ['\\lt', '⟨'], ['\\gt', '⟩'], ['\\lvert', '|'], ['\\rvert', '|'], ['\\vert', '|'], ['\\lVert', '‖'], ['\\rVert', '‖'], ['\\Vert', '‖'], ['\\|', '‖'], ['\\lfloor', '⌊'], ['\\rfloor', '⌋'], ['\\lceil', '⌈'], ['\\rceil', '⌉'], ['\\backslash', '\\']])
const MATCH_SIZES = new Map([['\\left', '\\right'], ['\\bigl', '\\bigr'], ['\\Bigl', '\\Bigr'], ['\\biggl', '\\biggr'], ['\\Biggl', '\\Biggr'], ...['\\big', '\\Big', '\\bigg', '\\Bigg'].map(s => [s, s])])
const MATCH_SIZE_CLOSE = new Set(MATCH_SIZES.values())
const TEXT_ARGS = new Map([...('text textrm textbf textmd textit textup textsf texttt textnormal textsc textsl emph mbox hbox vbox operatorname color label tag ref eqref pageref autoref url'.split(' ').map(s => [s, 1])),
  ['newcommand', 2], ['renewcommand', 2], ['providecommand', 2], ['def', 2],
  ['href', 2], ['textcolor', 2], ['colorbox', 2], ['fcolorbox', 3], ['htmlId', 2], ['htmlClass', 2], ['htmlStyle', 2], ['htmlData', 2]])
const HSPACE = /^[\t ]*$/u
const SIMPLE_LETTER = /^(?:[A-Za-z0-9]|(?=\p{L})\p{Script=Greek})$/u
const SCRIPT_CHAR = /^[=+(),./:;<>!|*\-−]$/u
const STRUCTURAL_BRACKETS = new Map([['\\bra', ['⟨', '|']], ['\\ket', ['|', '⟩']],
  ['\\braket', ['⟨', '⟩']], ['\\set', ['{', '}']]])
const SYMBOL_BLOCKLIST = new Set(['begin', 'end', 'label', 'tag', 'ref', 'eqref', 'nonumber', 'notag', 'hline', 'cr', 'crcr', 'middle', 'limits', 'nolimits'])

function compactActivity(source, start, end, positions, linewise) {
  const edges = new Int32Array(end - start + 2)
  for (let { from, to } of positions) {
    if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to)) continue
    if (from > to) [from, to] = [to, from]
    if (from < 0 || to > source.length) continue
    if (linewise) {
      from = (from > 0 ? source.lastIndexOf('\n', from - 1) : -1) + 1
      const next = source.indexOf('\n', to)
      to = next < 0 ? source.length : next
    }
    const a = Math.max(start, from), b = Math.min(end, to)
    if (a <= b) { edges[a - start]++; edges[b - start + 1]-- }
  }
  let count = 0, sum = 0
  for (let i = 0; i < edges.length; i++) {
    const delta = edges[i]; edges[i] = sum; count += delta
    if (count > 0) sum++
  }
  return (from, to) => edges[to - start + 1] > edges[from - start]
}

function compactProtected(body, protect) {
  const allowedWrappers = new Set()
  // Text arguments use TeX braces (ordinary parentheses inside text do not
  // balance them); stars and unbraced single-token arguments are protected too.
  const lex = /\\(?:[A-Za-z]+|[^\r\n])?|%[^\r\n]*|[{}]/gu
  const closes = new Map(), opens = [], text = [], tokens = new Map(), literals = []
  const literal = (at, to) => { protect(at, to); literals.push({ at, to }) }
  for (let match; (match = lex.exec(body));) {
    const [value] = match, at = match.index, end = lex.lastIndex
    tokens.set(at, end)
    if (value[0] === '%') { literal(at, end); continue }
    if (value === '{') { opens.push(at); continue }
    if (value === '}') { if (opens.length) closes.set(opens.pop(), end); continue }
    const name = value.slice(1)
    if (name === 'verb') {
      const start = end + Number(body[end] === '*')
      let to = start
      const char = body[start]
      if (char && char !== '\r' && char !== '\n') {
        to++
        while (to < body.length && body[to] !== '\r' && body[to] !== '\n' && body[to] !== char) to++
        if (body[to] === char) to++
      }
      literal(at, to); lex.lastIndex = to; tokens.set(at, to)
    } else if (TEXT_ARGS.has(name) || /^text[A-Za-z]+$/u.test(name) && !Object.hasOwn(DEN_CONCEAL_SOURCE_TABLES.cmd_symbols, name)) {
      text.push({ at, end: end + Number((name === 'operatorname' || name === 'tag') && body[end] === '*'), count: TEXT_ARGS.get(name) ?? 1 })
    }
  }
  let protectedThrough = 0, index = 0
  for (const { at, end, count } of text) {
    while (literals[index]?.to <= at) index++
    let to = end
    for (let n = 0; n < count && to < body.length; n++) {
      while (to < body.length) {
        if (/\s/u.test(body[to])) to++
        else if (body[to] === '%') to = tokens.get(to) ?? to + 1
        else break
      }
      if (to === body.length) break
      if (body[to] === '{') to = closes.get(to) ?? body.length
      else to = tokens.get(to) ?? to + (body.codePointAt(to) > 0xffff ? 2 : 1)
    }
    const command = body.slice(at + 1, end).replace(/\*$/u, '')
    if (['newcommand', 'renewcommand', 'providecommand', 'def'].includes(command)) {
      // Optional arity and \\def parameter text are not ordinary arguments.
      // Conservatively leave the formula tail literal after a definition.
      protect(at, body.length); protectedThrough = body.length; continue
    }
    if (command === 'textcolor' && at >= protectedThrough) {
      const first = end + (/^[\t ]*/u.exec(body.slice(end))[0].length)
      const firstTo = closes.get(first)
      const second = firstTo == null ? null : firstTo + (/^[\t ]*/u.exec(body.slice(firstTo))[0].length)
      const secondTo = closes.get(second)
      if (secondTo === to && denConcealSafeColor(body.slice(first + 1, firstTo - 1)) && !/[\r\n]/u.test(body.slice(at, to))) continue
    }
    if ((command === 'text' || command === 'operatorname') && at >= protectedThrough && !(literals[index]?.at < to)) allowedWrappers.add(at)
    protect(at, to); protectedThrough = Math.max(protectedThrough, to)
  }
  return { allowedWrappers, closes, literals }
}

// Wrappers use TeX braces, not the editor's mixed delimiter-pair recovery.
// Reuse the lexer and locate syntax that can't be safely hidden by a wrapper.
export function denConcealGroupLookup(source, { bodyFrom, bodyTo }, prepared) {
  const body = source.slice(bodyFrom, bodyTo)
  const { closes, literals } = prepared ?? compactProtected(body, () => {})
  const newlines = Array.from(body.matchAll(/[\r\n]/gu), match => match.index)
  function before(values, from, to, offset = value => value) {
    let a = 0, b = values.length
    while (a < b) {
      const mid = a + Math.floor((b - a) / 2)
      if (offset(values[mid]) < from) a = mid + 1
      else b = mid
    }
    return a < values.length && offset(values[a]) < to
  }
  return open => {
    const from = open - bodyFrom + 1
    const stop = closes.get(from - 1)
    if (stop === undefined) return undefined
    if (before(literals, from, stop - 1, item => item.at) || before(newlines, from, stop - 1)) return undefined
    return { from: open + 1, to: bodyFrom + stop - 1, end: bodyFrom + stop }
  }
}

export function denMathCompactProjection(source, ctx, positions = [], linewise = false, marks = [], vulgarFractions = false) {
  if (typeof source !== 'string') return []
  const { range, pairs = [], tokens = [] } = ctx ?? {}
  const start = range?.bodyFrom, end = range?.bodyTo
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end > source.length || end <= start) return []
  const touched = compactActivity(source, start, end, positions, linewise)
  if (touched(start, start) && touched(end, end) && positions.length === 1) return []
  const occupied = new Uint8Array(end - start)
  const hits = (mask, from, to) => {
    for (let i = from - start; i < to - start; i++) if (mask[i]) return true
    return false
  }
  const rangeIndex = () => {
    const prefix = new Int32Array(end - start + 1)
    return {
      mark(from, to) { prefix[from - start]++; prefix[to - start]-- },
      finish() {
        let active = 0, covered = 0
        for (let i = 0; i < prefix.length; i++) {
          active += prefix[i]; prefix[i] = covered
          if (active) covered++
        }
        return (from, to) => prefix[to - start] > prefix[from - start]
      },
    }
  }
  const protectedIndex = rangeIndex(), revealIndex = rangeIndex(), malformedIndex = rangeIndex()
  const body = source.slice(start, end)
  const protectedInfo = compactProtected(body, (from, to) => protectedIndex.mark(start + from, start + to))
  const allowedWrappers = new Set([...protectedInfo.allowedWrappers].map(at => at + start))
  const blocked = protectedIndex.finish()
  const argumentUnsafe = rangeIndex()
  for (const x of body.matchAll(/[\r\n$&%]/gu)) argumentUnsafe.mark(start + x.index, start + x.index + 1)
  const unsafeArgument = argumentUnsafe.finish()
  const groupArgument = denConcealGroupLookup(source, range, protectedInfo)
  const glyphFor = raw => {
    if (raw?.[0] !== '\\') return undefined
    const name = raw.slice(1)
    if (SYMBOL_BLOCKLIST.has(name) || DEN_CONCEAL_KATEX_LITERAL.has(name)) return undefined
    return SPACING.get(raw) ?? (Object.hasOwn(OPERATORS, name) ? OPERATORS[name]
      : Object.hasOwn(GREEK, name) ? GREEK[name]
        : Object.hasOwn(DEN_CONCEAL_GREEK, name) ? DEN_CONCEAL_GREEK[name]
          : Object.hasOwn(DEN_CONCEAL_BRACKETS, name) ? DEN_CONCEAL_BRACKETS[name]
            : Object.hasOwn(DEN_CONCEAL_SYMBOLS, name) ? DEN_CONCEAL_SYMBOLS[name] : undefined)
  }
  const inside = (from, to) => Number.isSafeInteger(from) && Number.isSafeInteger(to) && start <= from && from < to && to <= end
  let revealed, malformed
  const result = [], fractions = [], scripts = [], sized = [], structural = [], compounds = []
  const span = (from, to, glyph, tone = 'operator') => ({ from, to, glyph, tone })
  const add = (spans, allowProtected = false) => {
    if (!spans.length || !spans.every(({ from, to, glyph }) => inside(from, to) && typeof glyph === 'string' && !/[\r\n]/u.test(source.slice(from, to))
      && !touched(from, to) && !revealed(from, to) && (allowProtected || !blocked(from, to)) && !hits(occupied, from, to))) return false
    for (const { allowProtected: _, ...item } of spans) { occupied.fill(1, item.from - start, item.to - start); result.push(item) }
    return true
  }
  const gap = (left, right) => left <= right && HSPACE.test(source.slice(left, right))
  const indexByFrom = new Map(tokens.map((t, i) => [t.from, i]))
  const braces = new Map(), closeAt = new Map()
  const sizedTokens = new Set(), sizedOperands = new Set(), sizePairs = [], directional = []
  const sizedGlyph = v => {
    if (v === '.') return ''
    if (/^\\(?:[uU]p|[dD]own|[uU]pdown)arrow$/u.test(v)) return glyphFor(v)
    if (v[0] === '\\' && (DEN_CONCEAL_KATEX_LITERAL.has(v.slice(1)) || DEN_CONCEAL_KATEX_UNSIZED.has(v.slice(1)))) return undefined
    return DELIMITER.get(v) ?? DEN_CONCEAL_SIZED_BRACKETS[v]
  }
  for (const { open, close } of pairs) {
    if (open.value === '{' && close.value === '}' && !open.control && !close.control) {
      braces.set(open, close)
    }
    if (!open.control && !close.control) closeAt.set(open, close)
  }
  // Conceal recognizes more TeX delimiters than the authoring-key lexer. Keep
  // this scan local to this projection; it must not change Tab or pair deletion.
  let groupDepth = 0, envDepth = 0
  const largeFences = []
  const endCell = () => { for (const stack of [directional, largeFences]) while (stack.at(-1)?.env >= envDepth) stack.pop() }
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i], next = tokens[i + 1], control = t.control ?? t.value
    if (t.kind === 'envOpen') { envDepth++; continue }
    if (t.kind === 'envClose') { endCell(); envDepth = Math.max(0, envDepth - 1); continue }
    if (t.value === '&' || envDepth && ['\\\\', '\\cr'].includes(t.value)) { endCell(); continue }
    if (!t.control && t.value === '{') { groupDepth++; continue }
    if (!t.control && t.value === '}') {
      for (const stack of [directional, largeFences]) while (stack.at(-1)?.depth >= groupDepth) stack.pop()
      groupDepth = Math.max(0, groupDepth - 1); continue
    }
    if (!(MATCH_SIZES.has(control) || MATCH_SIZE_CLOSE.has(control) || control === '\\middle')) continue
    const delimiter = t.control ? t : next && gap(t.to, next.from) ? next : null
    if (!delimiter || blocked(t.from, delimiter.to)) continue
    if (!t.control) sizedOperands.add(delimiter.from)
    const glyph = sizedGlyph(delimiter.value)
    const entry = { control, depth: groupDepth, env: envDepth, token: t, delimiter, from: t.from, to: delimiter.to, glyph, mids: [] }
    const fences = ['\\left', '\\right', '\\middle'].includes(control) ? directional : largeFences
    const active = fences.at(-1), sameScope = active?.depth === groupDepth && active.env === envDepth
    if (control === '\\middle') {
      if (sameScope) active.mids.push(entry)
    } else if (MATCH_SIZES.has(control) && control !== MATCH_SIZES.get(control)) fences.push(entry)
    else if (sameScope && MATCH_SIZES.get(active.control) === control) {
      sizePairs.push([fences.pop(), entry])
    } else if (MATCH_SIZES.get(control) === control && glyph !== undefined && delimiter.value !== '.') {
      sized.push({ from: entry.from, to: entry.to, spans: [span(entry.from, entry.to, glyph)] })
      sizedTokens.add(t)
    }
  }
  for (const [open, close] of sizePairs) {
    const endpoints = [open, ...open.mids, close]
    if (endpoints.some(e => e.glyph === undefined || e.from >= e.to || /[\r\n]/u.test(source.slice(e.from, e.to)))) continue
    for (const e of endpoints) sizedTokens.add(e.token)
    sized.push({ from: open.from, to: close.to, spans: endpoints.map(e => span(e.from, e.to, e.glyph)) })
  }
  const readScript = (i, limit = tokens.length, depth = 0) => {
    const marker = tokens[i], first = tokens[i + 1]
    if (depth >= MAX_SCRIPT_DEPTH || i + 1 >= limit || !first || !gap(marker.to, first.from)) return
    const closing = braces.get(first), last = closing ? indexByFrom.get(closing.from) : i + 1
    const endToken = closing ?? first
    if (first.value === '{' && !closing || last >= limit
      || !inside(marker.from, endToken.to) || blocked(marker.from, endToken.to)) return
    let glyph = '', literal = '', prev = closing ? first.to : marker.to, scriptKinds = 0
    const parts = []
    for (let j = closing ? i + 2 : i + 1, stop = closing ? last : i + 2; j < stop; j++) {
      const t = tokens[j], v = t.value
      if (t.control || !gap(prev, t.from)) return
      if (v === '_' || v === '^') {
        const kind = v === '^' ? 1 : 2
        if (!glyph || scriptKinds & kind) { malformedIndex.mark(marker.from, endToken.to); return }
        scriptKinds |= kind
        const child = readScript(j, stop, depth + 1)
        if (!child) return
        if (literal) parts.push({ glyph: literal })
        literal = ''; parts.push(child.display); glyph += child.display.glyph
        j = child.last; prev = child.to; continue
      }
      const c = SIMPLE_LETTER.test(v) || SCRIPT_CHAR.test(v) || /^[\p{L}\p{N}]$/u.test(v)
        ? v : FRAC_UNARY.has(v.slice(1)) ? undefined : glyphFor(v)
      if (!c) return
      literal += c; glyph += c; prev = t.to; scriptKinds = 0
    }
    if (!glyph || closing && !gap(prev, closing.from)) return
    if (parts.length && literal) parts.push({ glyph: literal })
    const display = { glyph, script: marker.value === '^' ? 'sup' : 'sub', ...(parts.length ? { parts } : {}) }
    return { last, display, from: marker.from, to: endToken.to,
      spans: [{ ...span(marker.from, endToken.to, glyph, 'script'), ...display }] }
  }
  const named = name => NAMED.has(name) || DEN_CONCEAL_OPERATORS.has(name)
  const limitBase = /^\\(?:sum|prod|coprod|(?:i{1,4}|oi?|f|reverse)?int|big[A-Za-z]+|lim(?:inf|sup)?|sup|inf|min|max|det|gcd|Pr)$/u
  // Every braced argument uses the same token predicates. Index failures and
  // visible atoms once so nested fractions do not repeatedly scan their bodies.
  const bad = new Uint32Array(tokens.length + 1), visibleAtoms = new Uint32Array(tokens.length + 1)
  function validAtom(t, i) {
    const v = t.value, name = v.slice(1), next = tokens[i + 1]
    if (t.control && !sizedTokens.has(t)) return false
    if (FRAC.has(v)) {
      const c1 = braces.get(next), j = c1 && indexByFrom.get(c1.from) + 1
      const arg2 = c1 && tokens[j], c2 = braces.get(arg2)
      return !!c2 && gap(t.to, next.from) && gap(c1.to, arg2.from)
        && tokens[i + 2].from < c1.from && tokens[j + 1].from < c2.from
    }
    if (v.startsWith('\\') && FRAC_UNARY.has(name)) {
      let arg = next
      if (!arg || !gap(t.to, arg.from) || ['^', '_'].includes(arg.value)) return false
      if (name === 'sqrt' && arg.value === '[') {
        const c = closeAt.get(arg)
        arg = c && tokens[indexByFrom.get(c.from) + 1]
        if (!arg || !gap(c.to, arg.from)) return false
      }
      return arg.kind !== 'close' && (arg.value !== '{' || braces.has(arg))
    }
    if (v.startsWith('\\') && !(v === '\\limits' && limitBase.test(tokens[i - 1]?.value ?? '')
      || DELIMITER.has(v) || named(name) || glyphFor(v) !== undefined)) return false
    return !['^', '_'].includes(v) || next && gap(t.to, next.from) && !['^', '_'].includes(next.value) && next.kind !== 'close'
  }
  for (const [i, t] of tokens.entries()) {
    bad[i + 1] = bad[i] + Number(!validAtom(t, i))
    visibleAtoms[i + 1] = visibleAtoms[i] + Number(!t.control && !/^[{}()[\]\s]$/u.test(t.value) && !SPACING.has(t.value))
  }
  const simpleArgument = (open, close) => {
    const from = indexByFrom.get(open.from) + 1, to = indexByFrom.get(close.from)
    return from < to && !unsafeArgument(open.to, close.from) && bad[from] === bad[to] && visibleAtoms[from] < visibleAtoms[to]
  }
  const scriptChains = new Map()
  const rootOperand = i => {
    const t = tokens[i]
    let arg = tokens[i + 1]
    if (!arg || !gap(t.to, arg.from)) return false
    if (arg.value === '[') {
      const c = closeAt.get(arg)
      arg = c && tokens[indexByFrom.get(c.from) + 1]
      if (!arg || !gap(c.to, arg.from)) return false
    }
    return arg.kind !== 'close' && !['^', '_', '&'].includes(arg.value) && (arg.value !== '{' || braces.has(arg))
  }
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i], next = tokens[i + 1], raw = t.value
    if (t.kind !== 'atom' || t.control) continue
    if (raw === '\\not' && next && gap(t.to, next.from)) {
      const literalNot = { '=': '≠', '<': '≮', '>': '≯', '|': '∤' }
      const glyph = DEN_CONCEAL_NOT[next.value] ?? literalNot[next.value]
      if (typeof glyph === 'string' && glyph) compounds.push({ from: t.from, to: next.to, spans: [span(t.from, next.to, glyph)] })
    } else if (next?.value === '\\limits' && gap(t.to, next.from) && limitBase.test(raw)) {
      const glyph = glyphFor(raw) ?? (named(raw.slice(1)) ? raw.slice(1) : undefined)
      if (glyph) compounds.push({ from: t.from, to: next.to, spans: [span(t.from, next.to, glyph)] })
    } else if (raw === '_' || raw === '^') {
      const prev = tokens[i - 1]
      if (prev && ['_', '^'].includes(prev.value) && gap(prev.to, t.from)) {
        malformedIndex.mark(prev.from, t.to); continue
      }
      const script = readScript(i)
      if (script) {
        const prior = scriptChains.get(t.depth), bit = raw === '^' ? 1 : 2
        const adjacent = prior && prior.to <= script.from && gap(prior.to, script.from)
        if (adjacent && prior.kinds & bit) malformedIndex.mark(prior.from, script.to)
        scriptChains.set(t.depth, { from: adjacent ? prior.from : script.from, to: script.to, kinds: (adjacent ? prior.kinds : 0) | bit })
        scripts.push(script)
      }
      else if (next && gap(t.to, next.from) && FRAC_UNARY.has(next.value.slice(1))) {
        const arg = tokens[i + 2], close = braces.get(arg)
        revealIndex.mark(t.from, close?.to ?? next.to)
      }
    } else if (FRAC.has(raw) && next && gap(t.to, next.from)) {
      const n = braces.get(next), dOpen = n && tokens[indexByFrom.get(n.from) + 1], d = braces.get(dOpen)
      if (!d || !gap(n.to, dOpen.from) || !inside(t.from, d.to)
        || blocked(t.from, d.to) || !simpleArgument(next, n) || !simpleArgument(dOpen, d)) continue
      const vulgar = vulgarFractions && n.to - next.from + d.to - dOpen.from <= DEN_CONCEAL_VULGAR_WIDTH && DEN_CONCEAL_FRACTIONS[source.slice(next.from, n.to) + source.slice(dOpen.from, d.to)]
      fractions.push({ from: t.from, to: d.to, spans: vulgar ? [span(t.from, d.to, vulgar, 'number')]
        : [span(t.from, next.to, '('), span(n.from, dOpen.to, ')/('), span(d.from, d.to, ')')] })
    } else if (STRUCTURAL_BRACKETS.has(raw) && next && gap(t.to, next.from)) {
      const close = braces.get(next), [left, right] = STRUCTURAL_BRACKETS.get(raw)
      if (close && simpleArgument(next, close) && !blocked(t.from, close.to)) {
        structural.push({ from: t.from, to: close.to, spans: [span(t.from, next.to, left), span(close.from, close.to, right)] })
      }
    } else if (raw === '\\sqrt' && next?.value === '[' && gap(t.to, next.from)) {
      const close = closeAt.get(next), idx = close && tokens[indexByFrom.get(close.from) + 1], root = braces.get(idx)
      const degree = close && source.slice(next.to, close.from).trim()
      if (root && gap(close.to, idx.from) && /^[0-9A-Za-z]+$/u.test(degree) && simpleArgument(idx, root)) {
        structural.push({ from: t.from, to: root.to, spans: [{ ...span(t.from, close.to, degree + '√'),
          parts: [{ glyph: degree, script: 'sup' }, { glyph: '√' }] }] })
      }
    }
  }

  const wrappers = denConcealWrappers(source, ctx, { groupArgument, gap, glyphFor, allowedWrappers, blocked })
  // Reveal whole active constructs. For sized delimiters keep their bodies
  // independently editable, but reveal the two (or more) delimiters together.
  const groups = [...fractions, ...scripts, ...structural, ...compounds, ...wrappers]
  for (const group of groups) if (touched(group.from, group.to)) revealIndex.mark(group.from, group.to)
  for (const group of sized) if (touched(group.from, group.to)) for (const { from, to } of group.spans) revealIndex.mark(from, to)
  revealed = revealIndex.finish(); malformed = malformedIndex.finish()
  for (const group of [...groups, ...sized]) {
    if (touched(group.from, group.to) || malformed(group.from, group.to)) continue
    const allowProtected = allowedWrappers.has(group.from) && group.spans.every(s => s.allowProtected)
    if (add(group.spans, allowProtected)) for (const { allowProtected: _, ...mark } of group.marks ?? []) marks.push(mark)
  }

  const operand = (token, side) => token && (token.kind === side || SIMPLE_LETTER.test(token.value)
    || token.value.startsWith('\\') && (Object.hasOwn(GREEK, token.value.slice(1)) || /^(?:\\infty|\\partial|\\nabla)$/u.test(token.value)))
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i], v = t.value, name = v.slice(1)
    if (t.control || sizedOperands.has(t.from) || v[0] !== '\\' || !['atom', 'open', 'close'].includes(t.kind)) continue
    if (v === '\\sqrt' && !rootOperand(i) || malformed(t.from, t.to)) continue
    let glyph = glyphFor(v)
    const left = tokens[i - 1], right = tokens[i + 1]
    if (Object.hasOwn(OPERATORS, name)) {
      glyph = OPERATORS[name]
      if (operand(left, 'close') && operand(right, 'open')) {
        if (left.to === t.from) glyph = ' ' + glyph
        if (t.to === right.from) glyph += ' '
      }
    } else if (named(name)) {
      if (name === 'mod' && (!right || right.kind === 'close' || !gap(t.to, right.from) || ['^', '_', '&', '\\\\'].includes(right.value))) continue
      glyph = name + (right?.kind !== 'open' && operand(right, 'open') && t.to === right.from ? ' ' : '')
    }
    if (glyph !== undefined) add([{ ...span(t.from, t.to, glyph, /^\p{Script=Greek}$/u.test(glyph) ? 'variable' : 'operator'),
      ...(named(name) ? { font: 'roman' } : {}) }])
  }
  return result.sort((a, b) => a.from - b.from || a.to - b.to)
}
