// Wrapper projections own only their TeX scaffolding wherever possible. Source
// offsets (including marks on still-editable arguments) are UTF-16 coordinates.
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
const COLOR_MAX_LENGTH = Math.max(7, ...Array.from(COLORS, color => color.length))
const CONTROL = /\\(?:[A-Za-z]+|[^\r\n])/uy
const UNSAFE_SINGLE = /[\s\p{C}\p{M}{}\\%^_&$#~]/u
const TEXT_SPECIAL = /[\p{Cc}{}\\%^_&$#~]/u
const ACCENT_BASE = /^[\p{L}\p{N}\p{S}]\p{M}*$/u
const visible = text => /[^\s\p{C}]/u.test(text)

export function denConcealSafeColor(raw) {
  if (typeof raw !== 'string' || raw.length > COLOR_MAX_LENGTH) return undefined
  if (/^[0-9a-f]{6}$/iu.test(raw) && /\d/u.test(raw)) return '#' + raw.toLowerCase()
  if (!/^(?:[A-Za-z]+|#(?:[0-9a-f]{3}|[0-9a-f]{6}))$/iu.test(raw) || /\s/u.test(raw)) return undefined
  const color = raw.toLowerCase()
  return color[0] === '#' || COLORS.has(color) ? color : /^[0-9a-f]{6}$/u.test(color) ? '#' + color : undefined
}

function controlAt(source, from, limit) {
  CONTROL.lastIndex = from
  const raw = CONTROL.exec(source)?.[0]
  return raw && from + raw.length <= limit ? raw : undefined
}

function argument(source, after, limit, { groupArgument, gap, glyphFor }, braced = false) {
  let at = after
  while (at < limit && (source[at] === ' ' || source[at] === '\t')) at++
  if (at === limit || !gap(after, at)) return undefined
  if (source[at] === '{') return groupArgument(at)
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
    let body = argument(source, after, end, options, colored), color
    if (!body) continue
    if (colored) {
      color = denConcealSafeColor(source.slice(body.from, body.to))
      if (!color) continue
      body = argument(source, body.end, end, options, true)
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
