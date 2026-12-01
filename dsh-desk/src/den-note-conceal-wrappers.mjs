// Wrapper projections own only their TeX scaffolding wherever possible. Source
// offsets (including marks on still-editable arguments) are UTF-16 coordinates.
const MAX_WRAPPER_SOURCE = 256
const FONT = new Map([
  ['\\mathrm', 'roman'], ['\\mathbf', 'bold-roman'], ['\\boldsymbol', 'bold'],
  ['\\mathcal', 'calligraphic'], ['\\mathbb', 'double-struck'],
  ['\\mathscr', 'script'], ['\\mathfrak', 'fraktur'],
])
const ACCENT = new Map([
  ['\\hat', '\u0302'], ['\\dot', '\u0307'], ['\\ddot', '\u0308'],
  ['\\bar', '\u0304'], ['\\tilde', '\u0303'], ['\\vec', '\u20d7'],
  ['\\overrightarrow', '\u20d7'],
])
// CSS named colors, excluding transparent and context-dependent CSS keywords.
const COLORS = new Set(`aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet
  brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan
  darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon
  darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey
  dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey
  honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral
  lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue
  lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine
  mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred
  midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid
  palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple
  red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray
  slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen`.split(/\s+/u))
const CONTROL = /^\\(?:[A-Za-z]+|[^\r\n])/u
const UNSAFE_SINGLE = /[\s\p{C}\p{M}{}\\%^_&$#~]/u
const TEXT_SPECIAL = /[\p{Cc}{}\\%^_&$#~]/u
const ACCENT_BASE = /^[\p{L}\p{N}\p{S}]\p{M}*$/u
const visible = text => /[^\s\p{C}]/u.test(text)

export function denConcealSafeColor(raw) {
  if (typeof raw !== 'string' || raw.length > 32) return undefined
  if (/^[0-9a-f]{6}$/iu.test(raw) && /\d/u.test(raw)) return '#' + raw.toLowerCase()
  if (!/^(?:[A-Za-z]+|#(?:[0-9a-f]{3}|[0-9a-f]{6}))$/iu.test(raw) || /\s/u.test(raw)) return undefined
  const color = raw.toLowerCase()
  return color[0] === '#' || COLORS.has(color) ? color : /^[0-9a-f]{6}$/u.test(color) ? '#' + color : undefined
}

function controlAt(source, from, limit) {
  const raw = CONTROL.exec(source.slice(from, limit))?.[0]
  if (!raw || (from + raw.length === limit && /^\\[A-Za-z]+$/u.test(raw) && /[A-Za-z]/u.test(source[limit] ?? ''))) return undefined
  return raw
}

function groupArgument(source, open, limit, groupAt) {
  const fast = groupAt?.get(open)?.from
  // The editor's structural parser also pairs parentheses, unlike TeX groups.
  // Only trust its shortcut on bodies with no syntax that needs re-lexing.
  if (open < fast && fast < limit && source[fast] === '}' && !/[{}\\%\r\n]/u.test(source.slice(open + 1, fast))) {
    return { from: open + 1, to: fast, end: fast + 1 }
  }
  let depth = 1
  for (let at = open + 1; at < limit;) {
    const c = source[at]
    if (c === '%' || c === '\r' || c === '\n') return undefined
    if (c === '\\') {
      const raw = controlAt(source, at, limit)
      // A verbatim delimiter can be a brace; decline rather than interpreting
      // its payload as the wrapper's syntax.
      if (!raw || raw === '\\verb') return undefined
      at += raw.length
      continue
    }
    if (c === '{') depth++
    else if (c === '}' && --depth === 0) return { from: open + 1, to: at, end: at + 1 }
    at++
  }
  return undefined
}

function argument(source, after, limit, { groupAt, gap, glyphFor }, braced = false) {
  let at = after
  while (at < limit && (source[at] === ' ' || source[at] === '\t')) at++
  if (at === limit || !gap(after, at)) return undefined
  if (source[at] === '{') return groupArgument(source, at, limit, groupAt)
  if (braced) return undefined
  if (source[at] === '\\') {
    const raw = controlAt(source, at, limit)
    if (!raw || !glyphFor(raw)) return undefined
    const to = at + raw.length
    return { from: at, to, end: to }
  }
  const raw = String.fromCodePoint(source.codePointAt(at))
  const to = at + raw.length
  if (to <= limit && !UNSAFE_SINGLE.test(raw)) return { from: at, to, end: to }
  return undefined
}

export function denConcealWrappers(source, ctx, options) {
  const { bodyFrom: start, bodyTo: end } = ctx.range
  const { blocked, glyphFor, allowedWrappers } = options
  const result = []
  for (const token of ctx.tokens) {
    const { from, value } = token
    if (token.kind !== 'atom' || token.control || from < start || token.to > end || value[0] !== '\\') continue
    const literal = value === '\\text' || value === '\\operatorname'
    const colored = value === '\\textcolor'
    const font = FONT.get(value) ?? (literal ? value === '\\text' ? 'text' : 'roman' : undefined)
    const accent = ACCENT.get(value)
    const line = accent || value === '\\overline' || value === '\\underline' ? value.slice(1) : undefined
    if (!font && !line && !colored) continue
    const allowProtected = literal && allowedWrappers?.has(from)
    if (!allowProtected && blocked(from, token.to)) continue

    const after = token.to + Number(value === '\\operatorname' && source[token.to] === '*')
    const limit = Math.min(end, from + MAX_WRAPPER_SOURCE)
    let body = argument(source, after, limit, options, colored), color
    if (!body) continue
    if (colored) {
      color = denConcealSafeColor(source.slice(body.from, body.to))
      if (!color) continue
      body = argument(source, body.end, limit, options, true)
      if (!body) continue
    }
    const raw = source.slice(body.from, body.to)
    if (!visible(raw) || literal && TEXT_SPECIAL.test(raw)) continue

    const to = body.end
    const spans = [{ from, to: body.from, glyph: '' }]
    if (body.to < to) spans.push({ from: body.to, to, glyph: '' })
    if (!allowProtected && spans.some(span => blocked(span.from, span.to))) continue
    if (accent) {
      const atom = raw.replace(/^[\t ]+|[\t ]+$/gu, '')
      const base = atom.startsWith('\\') ? glyphFor(atom) : atom
      if (base && ACCENT_BASE.test(base) && !blocked(from, to)) {
        result.push({ from, to, spans: [{ from, to, glyph: (base + accent).normalize('NFC'), tone: 'variable' }], protect: true })
        continue
      }
    }
    const mark = { from: body.from, to: body.to, ...(font ? { font } : color ? { color } : { line }) }
    if (allowProtected) {
      for (const span of spans) span.allowProtected = true
      mark.allowProtected = true
    }
    result.push({ from, to, spans, marks: [mark], protect: true })
  }
  return result
}
