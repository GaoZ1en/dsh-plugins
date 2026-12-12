import { denNoteRelativeParts } from './den-note-links.mjs'
import { denNoteMathEqual } from './den-note-math-render.mjs'
// Structural projection of the pinned CodeMirror Markdown tree. All edits go
// through CodeMirror transactions; decorations never become the document.
const DEN_MD_HEADING = /^(?:ATX|Setext)Heading([1-6])$/u
const DEN_MD_KEY = /^\s*([\p{L}_][\p{L}\p{N}_. -]*(?<! )|"[^"\r\n]+"|'[^'\r\n]+')\s*:\s*(.*)$/u
const DEN_MD_CALLOUT = /^\[!([\w-]+)\]([+-])?(?:[ \t]+|$)/u
const DEN_MD_CALLOUT_ICON = Object.freeze({ note: '◆', info: 'ℹ', abstract: '≡', summary: '≡', tip: '✧', hint: '✧', important: '✧', success: '✓', question: '?', warning: '!', caution: '!', danger: '!', failure: '×', bug: '×', example: '▤', quote: '❝' })
const DEN_MD_TEXT = Object.freeze({ properties: 'Properties', task: 'Task', checked: 'Completed task', table: 'Table' })

const denMdChildren = node => {
  const result = []
  for (let child = node.firstChild; child; child = child.nextSibling) result.push(child)
  return result
}
const denMdNode = (node, name) => denMdChildren(node).find(child => child.name === name)
const denMdText = (doc, node) => node ? doc.sliceString(node.from, node.to) : ''
const denMdSlug = text => text.normalize('NFKC').trim().toLowerCase().replace(/[\p{P}\p{S}]+/gu, ' ').replace(/\s+/gu, '-')
const denMdRef = text => text.trim().toLowerCase().replace(/\s+/gu, ' ')
const denMdSpan = (from, to) => ({ from, to })
const denMdUnescape = text => text.replace(/\\([!"#$%&'()*+,\-./:;<=>?@[\]\\^_`{|}~])/gu, '$1')
const DEN_MD_RASTER = /\.(?:png|jpe?g|webp|gif|avif)$/iu
const DEN_MD_RASTER_MIME = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif'])

const denMdInlineInputs = new WeakMap()
const denMdBlockId = /\^([\p{L}\p{N}_-]+)(?=[ \t]*(?:\n|$))/uy
const denMdFootnote = /\[\^([\p{L}\p{N}_-]+)\]/uy
const denMdWiki = /(!?)\[\[([^\[\]|\r\n]+?)(?:\|([^\[\]\r\n]+))?\]\]/uy
function denMdInlineSpecial(cx, next, pos) {
  if (next !== 33 && next !== 37 && next !== 61 && next !== 91 && next !== 94) return -1
  const check = cx.char(pos + 1)
  if (next === 33 && (check !== 91 || cx.char(pos + 2) !== 91)) return -1
  if (next === 37 && check !== 37 || next === 61 && check !== 61 || next === 91 && check !== 91 && check !== 94) return -1
  let input = denMdInlineInputs.get(cx)
  if (!input) {
    input = { text: cx.slice(cx.offset, cx.end), closes: new Map() }
    denMdInlineInputs.set(cx, input)
  }
  const at = pos - cx.offset
  const parse = re => { re.lastIndex = at; return re.exec(input.text) }
  if (next === 94) {
    if (at > 0 && !/\s/u.test(input.text[at - 1])) return -1
    const match = parse(denMdBlockId)
    return match ? cx.addElement(cx.elt('DeskBlockId', pos, pos + match[0].length)) : -1
  }
  if (next === 91 && check === 94) {
    const match = parse(denMdFootnote)
    return match ? cx.addElement(cx.elt('DeskFootnote', pos, pos + match[0].length)) : -1
  }
  if (next === 91 || next === 33) {
    const match = parse(denMdWiki)
    if (!match || !match[2].trim()) return -1
    const start = pos + match[1].length + 2
    const body = [cx.elt('DeskWikiTarget', start, start + match[2].length)]
    if (match[3] != null) body.push(cx.elt('DeskWikiAlias', start + match[2].length + 1, pos + match[0].length - 2))
    return cx.addElement(cx.elt(match[1] ? 'DeskEmbed' : 'DeskWiki', pos, pos + match[0].length, body))
  }
  const delimiter = next === 37 ? '%%' : '=='
  // Inline parsing visits candidates in order. Reuse the nearest closer (or
  // EOF), so many unmatched/escaped markers do not rescan the same paragraph.
  function after(mark, from) {
    let end = input.closes.get(mark)
    if (end === undefined || end !== -1 && end < from) {
      end = input.text.indexOf(mark, from)
      if (mark !== '\n') while (end >= 0 && input.text[end - 1] === '\\') end = input.text.indexOf(mark, end + 2)
      input.closes.set(mark, end)
    }
    return end
  }
  const end = after(delimiter, at + 2)
  if (end < 0) return -1
  if (delimiter === '==') {
    const newline = after('\n', at + 2)
    if (end === at + 2 || newline >= 0 && newline < end) return -1
  }
  return cx.addElement(cx.elt(delimiter === '%%' ? 'DeskComment' : 'DeskHighlight', pos, cx.offset + end + 2))
}

export const DEN_NOTE_MARKDOWN_LANGUAGE = Object.freeze({
  defineNodes: ['DeskWiki', 'DeskWikiAlias', 'DeskWikiTarget', 'DeskEmbed', 'DeskFootnote', 'DeskComment', 'DeskHighlight', 'DeskBlockId'],
  parseInline: [{ name: 'DeskObsidianInline', before: 'Link', parse: denMdInlineSpecial }],
})

export function denMdSafeLink(target, label, embed = false, wiki = false) {
  if (typeof target !== 'string' || !target) return null
  const clean = denMdUnescape(target.trim())
  if (!clean || /[\u0000-\u001f\u007f]/u.test(clean)) return null
  if (clean.startsWith('#')) return { kind: 'anchor', target: clean.slice(1), label }
  if (/^https?:\/\//iu.test(clean) && !embed && !wiki) {
    try {
      const url = new URL(clean)
      return url.username || url.password ? null : { kind: 'https', target: url.href, label }
    } catch { return null }
  }
  if (/^[\p{L}][\w+.-]*:/u.test(clean) || /^(?:\/|\\|~)|\\/u.test(clean)) return null
  // Syntax recognition permits normal dot segments. The scoped or explicit
  // local resolver decides whether normalization stays within its allowed base.
  if (!denNoteRelativeParts(clean)) return null
  return { kind: embed ? 'embed' : wiki ? 'wiki' : 'local', target: clean, label }
}

export function denMdEmbedInfo(link, alias) {
  if (link?.kind !== 'embed' || !DEN_MD_RASTER.test(link.target.split('#', 1)[0])) return null
  const dimensions = typeof alias === 'string' && /^(\d+)(?:x(\d+))?$/u.exec(alias)
  const label = dimensions ? link.target.split(/[\/#]/u).filter(Boolean).at(-1) : link.label
  return { target: link.target, label, width: dimensions ? Math.min(1200, Math.max(24, Number(dimensions[1]))) : undefined,
    height: dimensions?.[2] ? Math.min(1200, Math.max(24, Number(dimensions[2]))) : undefined }
}

function denMdProperties(doc) {
  if (doc.lines < 2 || !/^\uFEFF?---[ \t]*$/u.test(doc.line(1).text)) return null
  const values = []
  for (let number = 2; number <= doc.lines; number++) {
    const line = doc.line(number)
    if (/^(?:---|\.\.\.)[ \t]*$/u.test(line.text)) {
      return { from: 0, to: line.to, values }
    }
    const entry = DEN_MD_KEY.exec(line.text)
    if (entry) values.push({ name: entry[1].trimEnd(), value: entry[2] })
  }
  return null
}

// Fills the gap between adjacent syntax nodes with ordinary text. Never
// interprets HTML or a URL; used only for non-editing table cell projections.
function denMdCellParts(doc, cell, tokens = [], mathText) {
  const literal = (from, to) => {
    if (from >= to) return []
    const parts = []
    for (let i = denMdFirstIntersection(tokens, from), token; (token = tokens[i]) && token.from < to; i++) {
      if (token.from < from || token.to > to) continue
      if (token.from > from) parts.push({ text: doc.sliceString(from, token.from) })
      parts.push({ math: token, latex: mathText?.(token) ?? token.latex, text: doc.sliceString(token.from, token.to) })
      from = token.to
    }
    if (from < to) parts.push({ text: doc.sliceString(from, to) })
    return parts
  }
  const leaf = (node, depth = 0) => {
    const raw = denMdText(doc, node)
    if (depth > 6) return literal(node.from, node.to)
    if (node.name === 'DeskComment') return []
    const simple = { Emphasis: ['em', 1], StrongEmphasis: ['strong', 2], Strikethrough: ['s', 2], DeskHighlight: ['mark', 2] }[node.name]
    if (simple) return [{ tag: simple[0], parts: collect(node, node.from + simple[1], node.to - simple[1], depth + 1) }]
    if (node.name === 'InlineCode') {
      const count = /^`+/u.exec(raw)?.[0].length ?? 1
      return [{ tag: 'code', parts: [{ text: raw.slice(count, -count) }] }]
    }
    if (node.name === 'DeskWiki' || node.name === 'DeskEmbed') {
      return [{ tag: 'span', className: 'kden-md-link', parts: [{ text: denMdText(doc, denMdNode(node, 'DeskWikiAlias') ?? denMdNode(node, 'DeskWikiTarget')) }] }]
    }
    if (node.name === 'Link' || node.name === 'Image') {
      const marks = denMdChildren(node).filter(child => child.name === 'LinkMark')
      if (marks.length >= 2) return [{ tag: 'span', className: 'kden-md-link', parts: collect(node, marks[0].to, marks[1].from, depth + 1) }]
    }
    if (node.name === 'Escape') return [{ text: denMdUnescape(raw) }]
    return [{ text: raw }]
  }
  const collect = (parent, from, to, depth) => {
    const parts = []
    for (const child of denMdChildren(parent)) {
      if (child.from < from || child.to > to) continue
      // Markdown is not authoritative inside math. Its punctuation nodes may
      // overlap a LaTeX token (e.g. a*b*c) and must not split the formula.
      const overlap = denMdFirstIntersection(tokens, child.from), first = tokens[overlap]
      if (first?.from < child.to) {
        const trim = { Emphasis: 1, StrongEmphasis: 2, Strikethrough: 2, DeskHighlight: 2 }[child.name]
        const marks = child.name === 'Link' || child.name === 'Image' ? denMdChildren(child).filter(node => node.name === 'LinkMark') : []
        const body = trim ? [child.from + trim, child.to - trim] : marks.length >= 2 ? [marks[0].to, marks[1].from] : null
        if (!body || first.from < body[0] || tokens[denMdFirstIntersection(tokens, child.to) - 1]?.to > body[1]
          || tokens[denMdFirstIntersection(tokens, child.to)]?.from < child.to) continue
      }
      for (const part of literal(from, child.from)) parts.push(part)
      for (const part of leaf(child, depth)) parts.push(part)
      from = child.to
    }
    for (const part of literal(from, to)) parts.push(part)
    return parts
  }
  return collect(cell, cell.from, cell.to, 0)
}

function denMdTable(doc, node) {
  if (node.parent?.name !== 'Document' || node.from !== doc.lineAt(node.from).from) return null
  const children = denMdChildren(node)
  const rows = children.filter(child => child.name === 'TableHeader' || child.name === 'TableRow')
  const delim = children.find(child => child.name === 'TableDelimiter')
  if (!rows.length || !delim) return null
  const align = denMdText(doc, delim).trim().replace(/^\||\|$/gu, '').split('|').map(raw => {
    const cell = raw.trim()
    return cell.startsWith(':') && cell.endsWith(':') ? 'center' : cell.endsWith(':') ? 'end' : 'start'
  })
  const cells = rows.map(row => denMdChildren(row).filter(child => child.name === 'TableCell'))
  return { type: 'table', from: node.from, to: doc.lineAt(node.to).to, rows: cells, align }
}

function denMdFirstIntersection(sorted, from) {
  let lo = 0, hi = sorted.length
  while (lo < hi) { const mid = (lo + hi) >> 1; if (sorted[mid].to <= from) lo = mid + 1; else hi = mid }
  return lo
}

function denMdInactiveTableMath(table, sorted) {
  const cells = new Map()
  let entries = 0, row = 0, col = 0
  for (let index = denMdFirstIntersection(sorted, table.from), token; (token = sorted[index]) && token.from < table.to; index++) {
    if (token.kind !== 'inline') return null
    let cell
    // Walk the rows only once; only complete formulas contained by a cell
    // may be claimed. An unescaped pipe that split a formula remains source.
    while (row < table.rows.length) {
      const current = table.rows[row][col]
      if (!current) { row++; col = 0; continue }
      if (current.to <= token.from) { col++; continue }
      cell = current
      break
    }
    if (!cell || token.from < cell.from || token.to > cell.to) return null
    if (!cells.has(cell.from)) cells.set(cell.from, [])
    cells.get(cell.from).push(token)
    entries++
  }
  return { cells, entries }
}

const denMdCompleteMath = tokens => tokens.filter(token => token.kind === 'inline' || token.kind === 'block').sort((a, b) => a.from - b.from)

// Pure counterpart to denMdProject's ownership logic. The upstream math StateField
// can call this before the Markdown StateField exists, avoiding cyclic dependencies.
export function denMdMathTables(state, tree, { focused = false, ranges = state.selection.ranges, mathRanges = [] } = {}) {
  if (!tree?.resolveInner) return []
  const math = denMdCompleteMath(mathRanges), result = []
  const checked = new Set()
  for (const token of math) {
    if (token.kind !== 'inline' || token.to > tree.length) continue
    let node = tree.resolveInner(token.from, 1)
    for (; node && node.name !== 'Table'; node = node.parent) {}
    if (!node || checked.has(node.from)) continue
    checked.add(node.from)
    const table = denMdTable(state.doc, node)
    if (!table || focused && denMdIsEditing(ranges, table.from, table.to)) continue
    const ownership = denMdInactiveTableMath(table, math)
    if (ownership?.entries) result.push({ from: table.from, to: table.to })
  }
  return result
}

// Analyse only the available, incrementally maintained Lezer tree, including
// positions past any fixed prefix. Selection changes reuse the positional model.
export function denMdStructure(state, tree) {
  const doc = state.doc
  const properties = denMdProperties(doc)
  const lines = new Map(), inline = [], blocks = [], links = new Map(), headings = new Map(), refs = new Map(), definitions = new Map(), footnotes = new Map(), anchors = new Map()
  const upto = Math.min(doc.length, tree.length)
  const atLine = number => {
    let state = lines.get(number)
    if (!state) { state = { line: doc.line(number), quotes: [], mathSafe: true }; lines.set(number, state) }
    return state
  }
  const onLines = (node, run) => {
    const start = doc.lineAt(node.from).number
    const end = doc.lineAt(Math.min(Math.max(node.from, node.to - 1), upto)).number
    for (let number = start; number <= end; number++) run(atLine(number), number === start, number === end)
  }
  const push = (node, attrs = {}) => inline.push({ from: node.from, to: node.to, ...attrs })
  const marker = (node, before = node.from, after = node.to, attrs = {}) => {
    if (before < after) inline.push({ from: before, to: after, for: denMdSpan(node.from, node.to), hide: true, ...attrs })
  }
  const pendingReferences = []
  const recordFootnote = (node, id, definition, to = node.to) => {
    if (definition) definitions.set(id, node.from)
    else if (!footnotes.has(id)) footnotes.set(id, footnotes.size + 1)
    inline.push({ from: node.from, to, widget: { type: definition ? 'footnote-def' : 'footnote', text: () => String(footnotes.get(id) ?? id), from: node.from }, hide: true })
    if (!definition) links.set(node.from, { kind: 'footnote', target: id, label: id })
  }
  if (properties) blocks.push({ type: 'properties', ...properties })
  tree.iterate({ to: upto, enter(ref) {
    if (ref.from >= upto) return false
    const { node, name } = ref
    if (name === 'Document') return
    if (properties && ref.from < properties.to) return false
    const heading = DEN_MD_HEADING.exec(name)
    if (heading) {
      const level = Number(heading[1]), line = doc.lineAt(node.from)
      const marks = denMdChildren(node).filter(child => child.name === 'HeaderMark')
      const opening = marks.find(mark => mark.from <= line.to)
      const trailing = marks.findLast(mark => mark !== opening && mark.to <= line.to)
      const start = opening ? opening.to + (/^[ \t]*/u.exec(doc.sliceString(opening.to, line.to))?.[0].length ?? 0) : node.from
      const to = trailing ? trailing.from : line.to
      atLine(line.number).heading = level
      headings.set(denMdSlug(doc.sliceString(start, to)), start)
      push(denMdSpan(start, to), { className: 'kden-md-heading-text' })
      if (opening) marker(node, opening.from, start)
      if (trailing) marker(node, trailing.from, trailing.to)
      if (!opening && marks[0]) {
        const bottom = atLine(doc.lineAt(marks[0].from).number)
        bottom.setext = { from: marks[0].from, to: marks[0].to, headingFrom: line.from }
      }
      return
    }
    if (name === 'Blockquote') {
      const mark = denMdNode(node, 'QuoteMark')
      onLines(node, info => info.quotes.push(node.from))
      if (mark) {
        const info = atLine(doc.lineAt(mark.from).number)
        const text = info.line.text.slice(mark.to - info.line.from).trimStart()
        const callout = DEN_MD_CALLOUT.exec(text)
        if (callout) {
          const start = info.line.to - text.length
          const kind = callout[1].toLowerCase()
          const label = kind.charAt(0).toUpperCase() + kind.slice(1)
          info.calloutHeader = { from: start, to: start + callout[0].length, label, kind, hasTitle: text.length > callout[0].length }
          onLines(node, (entry, top, bottom) => { entry.callout = { kind, top, bottom } })
        }
      }
      return
    }
    if (name === 'ListItem') {
      const mark = denMdNode(node, 'ListMark')
      if (!mark) return
      const raw = denMdText(doc, mark)
      const ordered = /^\d{1,9}[.)]$/u.test(raw)
      let depth = 1
      for (let parent = node.parent; parent && depth < 12; parent = parent.parent) if (parent.name === 'ListItem') depth++
      onLines(node, (info, top) => {
        const end = top ? mark.to + (/^[ \t]*/u.exec(doc.sliceString(mark.to, info.line.to))?.[0].length ?? 0) : null
        info.list = { depth, label: ordered ? raw : '\u2022', markerWidth: Math.min(11, Math.max(2.1, ordered ? raw.length * .65 + .7 : 2.1)), markerEnd: end }
      })
      return
    }
    if (name === 'TaskMarker') {
      const info = atLine(doc.lineAt(node.from).number)
      info.task = { from: node.from, to: node.to, checked: /\[x\]/iu.test(denMdText(doc, node)) }
      return false
    }
    if (name === 'FencedCode' || name === 'CodeBlock') {
      const content = denMdChildren(node)
      const codes = content.filter(child => child.name === 'CodeMark')
      const language = denMdText(doc, content.find(child => child.name === 'CodeInfo')).trim()
      onLines(node, (info, top, bottom) => { info.code = { top, bottom, language: top && codes.length ? language.split(/[ \t]/u)[0] : '', fence: top && codes.length > 0 || bottom && codes.length > 1 } })
      return false
    }
    if (name === 'HorizontalRule') {
      atLine(doc.lineAt(node.from).number).rule = denMdSpan(node.from, node.to)
      return false
    }
    if (name === 'Table') {
      const table = denMdTable(doc, node)
      if (table) blocks.push(table)
      onLines(node, info => { info.table = true })
      return
    }
    if (name === 'LinkReference') {
      const label = denMdText(doc, denMdNode(node, 'LinkLabel')).slice(1, -1)
      const url = denMdText(doc, denMdNode(node, 'URL'))
      const identifier = /^\^([\p{L}\p{N}_-]+)$/u.exec(label)
      if (identifier) {
        const separator = denMdNode(node, 'LinkMark')
        if (separator) recordFootnote(node, identifier[1], true, separator.to)
      } else if (label && url) refs.set(denMdRef(label), url)
      return false
    }
    if (name === 'Link' || name === 'Image') {
      const children = denMdChildren(node)
      const marks = children.filter(child => child.name === 'LinkMark')
      if (marks.length < 2) return
      const labelFrom = marks[0].to, labelTo = marks[1].from
      const isImage = name === 'Image'
      if (labelFrom > labelTo || (!isImage && labelFrom === labelTo)) return
      const label = doc.sliceString(labelFrom, labelTo)
      const url = denMdText(doc, children.find(child => child.name === 'URL'))
      const rawRef = denMdText(doc, children.find(child => child.name === 'LinkLabel')).slice(1, -1) || label
      const range = denMdSpan(node.from, node.to)
      const emit = target => {
        const descriptor = denMdSafeLink(target, label, isImage)
        const raster = denMdEmbedInfo(descriptor)
        if (raster) marker(range, range.from, range.to, { widget: { type: 'embed', from: range.from, ...raster } })
        else if (labelFrom < labelTo) {
          marker(range, node.from, labelFrom)
          marker(range, labelTo, node.to)
          push(denMdSpan(labelFrom, labelTo), { className: isImage ? 'kden-md-link kden-md-embed-label' : 'kden-md-link', link: range.from })
        }
        if (descriptor) links.set(range.from, descriptor)
      }
      if (url || marks[2] && doc.sliceString(marks[2].from, marks[2].to) === '(') emit(url)
      else pendingReferences.push({ key: denMdRef(rawRef), emit })
      return
    }
    if (name === 'Autolink') {
      const url = denMdNode(node, 'URL')
      if (!url) return
      const source = denMdText(doc, url)
      const descriptor = denMdSafeLink(source, source)
      marker(node, node.from, url.from); marker(node, url.to, node.to)
      push(url, { className: 'kden-md-link', link: node.from })
      if (descriptor) links.set(node.from, descriptor)
      return false
    }
    if (name === 'URL' && !['Link', 'Image', 'Autolink', 'LinkReference'].includes(node.parent?.name)) {
      const source = denMdText(doc, node)
      const descriptor = denMdSafeLink(source.startsWith('www.') ? 'https://' + source : source, source)
      push(node, { className: 'kden-md-link', link: node.from })
      if (descriptor) links.set(node.from, descriptor)
      return false
    }
    if (name === 'DeskWiki' || name === 'DeskEmbed') {
      const embed = name === 'DeskEmbed'
      const targetNode = denMdNode(node, 'DeskWikiTarget'), labelNode = denMdNode(node, 'DeskWikiAlias') ?? targetNode
      if (!targetNode || !labelNode) return false
      const raw = denMdText(doc, targetNode), label = denMdText(doc, labelNode)
      const descriptor = denMdSafeLink(raw, label, embed, true)
      const raster = denMdEmbedInfo(descriptor, labelNode !== targetNode ? label : undefined)
      if (raster) marker(node, node.from, node.to, { widget: { type: 'embed', from: node.from, ...raster } })
      else {
        marker(node, node.from, labelNode.from); marker(node, labelNode.to, node.to)
        push(labelNode, { className: embed ? 'kden-md-link kden-md-embed-label' : 'kden-md-link', link: node.from })
      }
      if (descriptor) links.set(node.from, descriptor)
      return false
    }
    if (name === 'DeskFootnote') {
      const text = denMdText(doc, node).slice(2, -1), line = doc.lineAt(node.from)
      const definition = /^[ \t>]*$/u.test(doc.sliceString(line.from, node.from)) && doc.sliceString(node.to, node.to + 1) === ':'
      recordFootnote(node, text, definition, node.to + (definition ? 1 : 0))
      return false
    }
    if (name === 'DeskBlockId') {
      const parent = node.parent
      anchors.set(denMdText(doc, node).slice(1), parent?.from ?? node.from)
      marker(node)
      return false
    }
    if (name === 'DeskComment') { marker(node); return false }
    if (name === 'DeskHighlight') {
      marker(node, node.from, node.from + 2); marker(node, node.to - 2, node.to)
      push(denMdSpan(node.from + 2, node.to - 2), { className: 'kden-md-highlight' })
      return false
    }
    const marks = { Emphasis: 'EmphasisMark', StrongEmphasis: 'EmphasisMark', Strikethrough: 'StrikethroughMark', InlineCode: 'CodeMark' }[name]
    if (marks) {
      const children = denMdChildren(node).filter(child => child.name === marks)
      if (children.length >= 2) {
        const first = children[0], last = children.at(-1)
        marker(node, first.from, first.to); marker(node, last.from, last.to)
        if (name === 'InlineCode') push(denMdSpan(first.to, last.from), { className: 'kden-md-inline-code' })
        else if (name === 'Strikethrough') push(denMdSpan(first.to, last.from), { className: 'kden-md-strike' })
      }
    }
    if (name === 'Escape') marker(node, node.from, node.from + 1)
  } })
  for (const entry of pendingReferences) if (refs.has(entry.key)) entry.emit(refs.get(entry.key))
  return { tree, doc, properties, lines, inline, blocks, links, headings, definitions, anchors }
}

const denMdIsEditing = (ranges, from, to) => ranges.some(range => range.from <= to && range.to >= from)

export function denMdProject(model, { ranges = [], focused = false, mathRanges = [], mathText, allowMathTables = true } = {}) {
  const { doc, lines, inline, blocks } = model
  const result = [], blocked = [], covered = []
  const math = denMdCompleteMath(mathRanges)
  const intersects = (ranges, a, b) => {
    // Math and independent block replacements are nonoverlapping and sorted.
    const first = denMdFirstIntersection(ranges, a)
    return first < ranges.length && ranges[first].from < b
  }
  const editing = (from, to) => focused && denMdIsEditing(ranges, from, to)
  for (const block of blocks) {
    if (editing(block.from, block.to)) continue
    const hasMath = intersects(math, block.from, block.to)
    if (hasMath && (block.type !== 'table' || !allowMathTables)) continue
    const ownership = hasMath ? denMdInactiveTableMath(block, math) : null
    if (hasMath && !ownership) continue
    let widget = block
    if (block.type === 'table') {
      const numbers = []
      const preparedText = token => { const latex = mathText?.(token) ?? token.latex; numbers.push(latex); return latex }
      const rows = block.rows.map(row => row.map(cell => ({ from: cell.from, parts: denMdCellParts(doc, cell, ownership?.cells.get(cell.from), preparedText) })))
      widget = { ...block, rows, sourceBlock: block, mathSignature: numbers }
    }
    blocked.push(block)
    result.push({ kind: 'replace', block: true, from: block.from, to: block.to, widget })
  }
  blocked.sort((a, b) => a.from - b.from)
  const hidden = (from, to, widget) => {
    if (from < to && !intersects(blocked, from, to) && !intersects(math, from, to)) {
      covered.push({ from, to })
      result.push({ kind: 'replace', from, to, widget })
    }
  }
  for (const info of lines.values()) {
    const { line, list, quotes, code, callout, calloutHeader, setext, rule, task } = info
    const lineEnd = Math.max(line.from + 1, line.to)
    const formula = math[denMdFirstIntersection(math, line.from)]
    if (intersects(blocked, line.from, lineEnd) || formula && formula.from <= line.from && lineEnd <= formula.to) continue
    const active = editing(line.from, line.to)
    const classes = [], style = []
    let quoteEnd = line.from, structuralEnd = line.from
    if (quotes.length) {
      classes.push('kden-md-quote')
      style.push(`--kden-md-qdepth:${Math.min(8, quotes.length)}`)
      const prefix = /^(?:[ \t]*>[ \t]?)+/u.exec(line.text)?.[0] ?? ''
      quoteEnd += prefix.length
      structuralEnd = quoteEnd
      if (!list && prefix && !editing(line.from, quoteEnd)) hidden(line.from, quoteEnd)
    }
    if (callout) classes.push('kden-md-callout', `kden-md-callout-${callout.kind}`, ...(callout.top ? ['kden-md-callout-first'] : []), ...(callout.bottom ? ['kden-md-callout-last'] : []))
    if (calloutHeader && !active) {
      classes.push('kden-md-callout-title')
      hidden(calloutHeader.from, calloutHeader.to, { type: 'callout', from: calloutHeader.from, text: calloutHeader.label, kind: calloutHeader.kind, hasTitle: calloutHeader.hasTitle })
    }
    if (list) {
      const taskPrefix = task ? task.to + (/^[ \t]+/u.exec(doc.sliceString(task.to, line.to))?.[0].length ?? 0) : null
      classes.push('kden-md-list')
      style.push(`--kden-md-depth:${list.depth - 1}`, `--kden-md-hang:${list.markerWidth}ch`)
      if (list.markerEnd != null) {
        const end = taskPrefix ?? list.markerEnd
        structuralEnd = Math.max(structuralEnd, end)
        classes.push('kden-md-list-start')
        if (!editing(line.from, end)) {
          if (task) {
            classes.push('kden-md-task-line')
            if (task.checked) classes.push('kden-md-task-checked')
            hidden(line.from, end, { type: 'task', from: task.from, to: task.to, checked: task.checked })
          } else hidden(line.from, end, { type: 'list', text: list.label, from: line.from, width: list.markerWidth, unordered: list.label === '\u2022' })
        } else classes.push('kden-md-list-source')
      } else {
        const whitespace = /^[ \t]+/u.exec(doc.sliceString(quoteEnd, line.to))?.[0].length ?? 0
        structuralEnd = quoteEnd + whitespace
        if (!editing(line.from, structuralEnd)) hidden(line.from, structuralEnd)
      }
    }
    if (info.heading) classes.push(`kden-md-heading-${info.heading}`)
    if (setext && !editing(setext.headingFrom, line.to)) {
      classes.push('kden-md-setext'); hidden(setext.from, setext.to)
    }
    if (rule && !active) { classes.push('kden-md-rule-line'); hidden(rule.from, rule.to, { type: 'rule', from: rule.from }) }
    if (info.table) classes.push('kden-md-table-source')
    if (code) {
      classes.push('kden-md-code', ...(code.top ? ['kden-md-code-first'] : []), ...(code.bottom ? ['kden-md-code-last'] : []))
      if (code.fence && !active) {
        classes.push('kden-md-code-fence')
        hidden(structuralEnd, line.to, code.language ? { type: 'language', text: code.language, from: structuralEnd } : undefined)
      }
    }
    if (classes.length) result.push({ kind: 'line', from: line.from, className: classes.join(' '), style: style.join(';') })
  }
  covered.sort((a, b) => a.from - b.from)
  for (const rule of inline) {
    if (rule.from >= rule.to || intersects(blocked, rule.from, rule.to) || intersects(covered, rule.from, rule.to) || intersects(math, rule.from, rule.to)) continue
    if (rule.hide) {
      const { from, to } = rule.for ?? rule
      const lineFrom = doc.lineAt(from).from, lineTo = doc.lineAt(to).to
      if (!editing(lineFrom, lineTo)) result.push({ ...rule, kind: 'replace' })
    } else if (rule.className) result.push({ ...rule, kind: 'mark' })
  }
  return result
}

function denMdAppendParts(document, parent, parts, renderInlineMath) {
  for (const part of parts) {
    if (part.math) {
      const span = document.createElement('span')
      span.className = 'kden-note-math kden-note-math-inline'
      span.dataset.denMdFrom = String(part.math.bodyFrom ?? part.math.from)
      try {
        if (typeof renderInlineMath === 'function') renderInlineMath(span, part.latex, part.math)
        else span.textContent = part.text
      } catch { span.textContent = part.text }
      parent.append(span)
      continue
    }
    if (!part.tag) { parent.append(document.createTextNode(part.text)); continue }
    const child = document.createElement(part.tag)
    if (part.className) child.className = part.className
    denMdAppendParts(document, child, part.parts, renderInlineMath)
    parent.append(child)
  }
}

const DEN_MD_THEME = {
  '.cm-line.kden-md-list': { paddingInlineStart: 'calc(var(--kden-md-depth) * 1.6em + var(--kden-md-hang) + var(--kden-md-quote-indent, 0em))', position: 'relative' },
  '.cm-line.kden-md-list-start': { textIndent: 'calc(-1 * var(--kden-md-hang))' },
  '.cm-line.kden-md-list-source': { textIndent: 'calc(-1 * var(--kden-md-hang))' },
  '.kden-md-list-marker': { display: 'inline-block', width: 'var(--kden-md-hang)', textIndent: '0', fontVariantNumeric: 'tabular-nums', color: 'var(--dsw-alias-label-secondary)', userSelect: 'none', whiteSpace: 'pre' },
  '.kden-md-list-dot': { fontSize: '0.86em', width: 'calc(var(--kden-md-hang) / .86)', verticalAlign: 'baseline' },
  '.cm-line.kden-md-quote': { '--kden-md-quote-indent': 'calc(.65em + var(--kden-md-qdepth) * .62em)', paddingInlineStart: 'var(--kden-md-quote-indent)', position: 'relative' },
  '.cm-line.kden-md-list.kden-md-quote': { paddingInlineStart: 'calc(var(--kden-md-depth) * 1.6em + var(--kden-md-hang) + var(--kden-md-quote-indent))' },
  '.cm-line.kden-md-quote::before': { content: '""', position: 'absolute', insetBlock: '0', insetInlineStart: 'calc((var(--kden-md-qdepth) - 1) * .6em)', width: '2px', backgroundColor: 'var(--dsw-alias-border-l2)', pointerEvents: 'none' },
  '.cm-line.kden-md-callout': { backgroundColor: 'var(--dsw-alias-bg-layer-1)', paddingInlineEnd: '.75em' },
  '.cm-line.kden-md-callout-first': { borderStartStartRadius: '6px', borderStartEndRadius: '6px', paddingTop: '.32em' },
  '.cm-line.kden-md-callout-last': { borderEndStartRadius: '6px', borderEndEndRadius: '6px', paddingBottom: '.34em' },
  '.cm-line.kden-md-callout-title': { fontWeight: '650' },
  '.kden-md-callout-glyph': { color: 'var(--dsw-alias-label-secondary)', marginInlineEnd: '.55em' },
  '.kden-md-task': { display: 'inline-block', width: 'var(--kden-md-hang)', verticalAlign: 'baseline', userSelect: 'none', textIndent: '0' },
  '.kden-md-task-box': { display: 'inline-grid', placeItems: 'center', width: '1.04em', height: '1.04em', boxSizing: 'border-box', border: '1px solid var(--dsw-alias-border-l2)', borderRadius: '4px', color: 'var(--dsw-alias-label-primary)', cursor: 'pointer', verticalAlign: '-.08em', fontFamily: 'system-ui', fontSize: '.88em', lineHeight: '1' },
  '.kden-md-task[data-checked="true"] .kden-md-task-box': { backgroundColor: 'var(--dsw-alias-bg-layer-2)' },
  '.cm-line.kden-md-task-checked': { color: 'var(--dsw-alias-label-secondary)' },
  '.cm-line.kden-md-heading-1': { fontSize: '1.56em', lineHeight: '1.28', marginBlock: '.27em .18em' },
  '.cm-line.kden-md-heading-2': { fontSize: '1.34em', lineHeight: '1.33', marginBlock: '.24em .12em' },
  '.cm-line.kden-md-heading-3': { fontSize: '1.16em', lineHeight: '1.41', marginBlock: '.20em .10em' },
  '.cm-line.kden-md-heading-4,.cm-line.kden-md-heading-5,.cm-line.kden-md-heading-6': { marginBlock: '.16em .08em' },
  '.kden-md-heading-text': { fontWeight: '660', letterSpacing: '-.012em' },
  '.cm-line.kden-md-setext': { minHeight: '0', lineHeight: '0.35' },
  '.kden-md-inline-code,.cm-line.kden-md-code,.cm-line.kden-md-table-source': { fontFamily: 'var(--ds-font-family-code, ui-monospace, monospace)', fontSize: '.88em', overflowWrap: 'normal' },
  '.kden-md-inline-code': { backgroundColor: 'var(--dsw-alias-bg-layer-1)', padding: '.08em .24em', borderRadius: '4px' },
  '.cm-line.kden-md-code': { paddingInline: '.65em', paddingInlineStart: 'calc(.65em + var(--kden-md-quote-indent, 0em) + var(--kden-md-depth, 0) * 1.6em)', backgroundColor: 'var(--dsw-alias-bg-layer-1)', lineHeight: '1.6' },
  '.cm-line.kden-md-code-first': { borderStartStartRadius: '7px', borderStartEndRadius: '7px', paddingTop: '.3em' },
  '.cm-line.kden-md-code-last': { borderEndStartRadius: '7px', borderEndEndRadius: '7px', paddingBottom: '.3em' },
  '.cm-line.kden-md-code-fence': { minHeight: '0', lineHeight: '1em' },
  '.kden-md-code-language': { color: 'var(--dsw-alias-label-secondary)', fontSize: '.8em', paddingInline: '.14em', cursor: 'text', textIndent: '0' },
  '.kden-md-strike': { textDecoration: 'line-through' },
  '.kden-md-highlight': { color: 'inherit', backgroundColor: 'var(--dsw-alias-bg-layer-2)', borderRadius: '2px' },
  '.kden-md-link': { color: 'var(--dsw-alias-label-primary)', textDecorationLine: 'underline', textDecorationColor: 'var(--dsw-alias-label-secondary)', textUnderlineOffset: '.18em', textDecorationThickness: 'from-font' },
  '.kden-md-link[data-den-md-link]': { cursor: 'text' },
  '.kden-md-embed-label::before,.kden-md-image-pending::before': { content: '"↳ "', color: 'var(--dsw-alias-label-secondary)' },
  '.kden-md-image': { display: 'inline-block', verticalAlign: 'middle', maxWidth: '100%', cursor: 'text' },
  '.kden-md-image img': { display: 'block', maxWidth: '100%', height: 'auto', objectFit: 'contain', maxHeight: 'min(60dvh, 750px)', borderRadius: '5px' },
  '.kden-md-footnote': { fontSize: '.72em', verticalAlign: 'super', lineHeight: '0', cursor: 'text' },
  '.kden-md-footnote-def': { color: 'var(--dsw-alias-label-secondary)', marginInlineEnd: '.4em', fontVariantNumeric: 'tabular-nums' },
  '.kden-md-rule': { display: 'inline-block', width: '100%', verticalAlign: 'middle', borderTop: '1px solid var(--dsw-alias-border-l2)', cursor: 'text' },
  '.kden-md-properties': { display: 'flex', alignItems: 'baseline', gap: '.5em', fontSize: '.88em', lineHeight: '1.6', paddingBlock: '.36em .8em', borderBottom: '1px solid var(--dsw-alias-border-l1)', marginBlockEnd: '.75em', color: 'var(--dsw-alias-label-secondary)', cursor: 'text' },
  '.kden-md-properties-label': { color: 'var(--dsw-alias-label-primary)', fontWeight: '620', whiteSpace: 'nowrap' },
  '.kden-md-properties-summary': { flex: '1', minWidth: '0', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', paddingInlineStart: '.4em' },
  '.kden-md-table': { maxWidth: '100%', overflowX: 'auto', marginBlock: '.45em .65em' },
  '.kden-md-table table': { borderSpacing: '0', borderCollapse: 'collapse', minWidth: '60%', fontSize: '.94em' },
  '.kden-md-table th,.kden-md-table td': { border: '1px solid var(--dsw-alias-border-l1)', padding: '.31em .67em', textAlign: 'start', overflowWrap: 'anywhere', minWidth: '2.25em', verticalAlign: 'top', cursor: 'text' },
  '.kden-md-table th': { fontWeight: '650', backgroundColor: 'var(--dsw-alias-bg-layer-1)' },
}

export function createDenNoteMarkdown(assets, { getMathRanges = () => [], getMathText, renderInlineMath, onOpenLink, loadEmbed, t } = {}) {
  const { StateField, StateEffect, EditorView, Decoration, WidgetType, syntaxTree } = assets
  const focus = StateEffect.define()
  const resource = new WeakMap()
  const label = key => {
    const translation = t?.(`noteMd${key.charAt(0).toUpperCase()}${key.slice(1)}`)
    return typeof translation === 'string' && !translation.startsWith('noteMd') ? translation : DEN_MD_TEXT[key]
  }
  class MarkdownWidget extends WidgetType {
    constructor(model) { super(); this.model = model }
    eq(other) {
      if (other.model === this.model) return true
      const a = this.model, b = other.model
      if (a.type === 'table' && b.type === 'table') return a.sourceBlock === b.sourceBlock && a.mathSignature.length === b.mathSignature.length && a.mathSignature.every((formula, i) => denNoteMathEqual(formula, b.mathSignature[i]))
      return a.type === b.type && a.from === b.from && a.to === b.to && a.text === b.text && a.checked === b.checked && a.kind === b.kind
        && a.hasTitle === b.hasTitle && a.target === b.target && a.label === b.label && a.width === b.width && a.height === b.height && a.type !== 'table' && a.type !== 'properties'
    }
    ignoreEvent() { return false }
    destroy(dom) {
      const loading = resource.get(dom)
      if (!loading) return
      loading.abort.abort()
      if (loading.url) loading.URL.revokeObjectURL(loading.url)
      resource.delete(dom)
    }
    toDOM(view) {
      const document = view.dom.ownerDocument, model = this.model, { type, from } = model
      const tag = type === 'properties' || type === 'table' ? 'div' : type === 'footnote' ? 'sup' : 'span'
      const dom = document.createElement(tag)
      dom.dataset.denMdWidget = type
      dom.dataset.denMdFrom = String(from)
      if (type === 'properties') {
        const heading = document.createElement('span')
        heading.className = 'kden-md-properties-label'
        heading.textContent = '›  ' + label('properties')
        const summary = document.createElement('span')
        summary.className = 'kden-md-properties-summary'
        summary.textContent = model.values.length ? model.values.length + ' · ' + model.values.slice(0, 5).map(item => item.name).join(' · ') : ''
        dom.className = 'kden-md-properties'
        dom.append(heading, summary)
      } else if (type === 'table') {
        dom.className = 'kden-md-table'
        const table = document.createElement('table'), head = document.createElement('thead'), body = document.createElement('tbody')
        table.setAttribute('aria-label', label('table'))
        table.append(head, body)
        for (const [index, cells] of model.rows.entries()) {
          const row = document.createElement('tr')
          for (const [column, part] of cells.entries()) {
            const cell = document.createElement(index === 0 ? 'th' : 'td')
            cell.dataset.denMdFrom = String(part.from)
            cell.style.textAlign = model.align[column] ?? 'start'
            denMdAppendParts(document, cell, part.parts, renderInlineMath)
            row.append(cell)
          }
          ;(index === 0 ? head : body).append(row)
        }
        dom.append(table)
      } else if (type === 'embed') {
        dom.className = 'kden-md-image'
        const fallback = document.createElement('span')
        fallback.className = 'kden-md-link kden-md-image-pending'
        fallback.textContent = model.label || model.target
        dom.append(fallback)
        const win = document.defaultView
        if (typeof loadEmbed === 'function' && win?.URL?.createObjectURL) {
          const loading = { abort: new AbortController(), URL: win.URL, url: null }
          resource.set(dom, loading)
          // Renderer only receives safe local blobs from an injected scoped
          // provider. The original Markdown target is never an element src.
          Promise.resolve().then(() => loading.abort.signal.aborted ? null : loadEmbed({ target: model.target }, loading.abort.signal)).then(blob => {
            if (loading.abort.signal.aborted || !blob) return
            if (!DEN_MD_RASTER_MIME.has(blob.type) || !(blob.size > 0)) return
            const image = document.createElement('img')
            image.alt = model.label || model.target
            image.decoding = 'async'
            if (model.width) image.style.width = `${model.width}px`
            if (model.height) { image.style.height = `${model.height}px`; image.style.objectPosition = 'left center' }
            loading.url = loading.URL.createObjectURL(blob)
            image.src = loading.url
            return Promise.resolve(image.decode()).then(() => {
              if (!loading.abort.signal.aborted) dom.replaceChildren(image)
            })
          }).catch(() => {
            if (loading.url) { loading.URL.revokeObjectURL(loading.url); loading.url = null }
          })
        }
      } else if (type === 'list') {
        dom.className = 'kden-md-list-marker' + (model.unordered ? ' kden-md-list-dot' : '')
        dom.textContent = model.text
      } else if (type === 'task') {
        dom.className = 'kden-md-task'
        dom.dataset.checked = String(model.checked)
        dom.dataset.denMdTo = String(model.to)
        dom.setAttribute('role', 'checkbox')
        dom.setAttribute('aria-checked', String(model.checked))
        dom.setAttribute('aria-label', label(model.checked ? 'checked' : 'task'))
        const box = document.createElement('span')
        box.className = 'kden-md-task-box'
        box.textContent = model.checked ? '✓' : ''
        dom.append(box)
      } else if (type === 'callout') {
        const glyph = document.createElement('span')
        glyph.className = 'kden-md-callout-glyph'
        glyph.textContent = DEN_MD_CALLOUT_ICON[model.kind] ?? '◆'
        glyph.setAttribute('aria-hidden', 'true')
        dom.append(glyph)
        if (!model.hasTitle) dom.append(document.createTextNode(model.text))
      } else if (type === 'footnote' || type === 'footnote-def') {
        dom.className = type === 'footnote' ? 'kden-md-footnote kden-md-link' : 'kden-md-footnote-def'
        dom.textContent = typeof model.text === 'function' ? model.text() : model.text
      } else if (type === 'rule') {
        dom.className = 'kden-md-rule'
        dom.setAttribute('role', 'separator')
      } else if (type === 'language') {
        dom.className = 'kden-md-code-language'
        dom.textContent = model.text
      }
      return dom
    }
  }
  function build(state, model, focused) {
    const projected = denMdProject(model, { ranges: state.selection.ranges, focused, mathRanges: getMathRanges(state),
      allowMathTables: typeof renderInlineMath === 'function', mathText: getMathText ? token => getMathText(state, token) : undefined })
    return Decoration.set(projected.map(item => {
      if (item.kind === 'line') return Decoration.line({ attributes: { class: item.className, ...(item.style ? { style: item.style } : {}) } }).range(item.from)
      if (item.kind === 'mark') return Decoration.mark({ class: item.className, attributes: item.link != null && model.links.has(item.link) ? { 'data-den-md-link': String(item.link) } : {} }).range(item.from, item.to)
      return Decoration.replace({ inclusive: false, block: Boolean(item.block), widget: item.widget ? new MarkdownWidget(item.widget) : undefined }).range(item.from, item.to)
    }), true)
  }
  const field = StateField.define({
    create(state) {
      const model = denMdStructure(state, syntaxTree(state))
      return { model, decorations: build(state, model, false), focused: false }
    },
    update(previous, tr) {
      const effect = tr.effects.find(change => change.is(focus))
      const focused = effect?.value ?? previous.focused
      const tree = syntaxTree(tr.state)
      const model = tr.docChanged || tree !== previous.model.tree ? denMdStructure(tr.state, tree) : previous.model
      if (model === previous.model && focused === previous.focused && !tr.selection) return previous
      return { model, decorations: build(tr.state, model, focused), focused }
    },
    provide: f => EditorView.decorations.from(f, value => value.decorations),
  })
  const reveal = (view, at) => {
    if (!Number.isInteger(at) || at < 0 || at > view.state.doc.length) return false
    view.dispatch({ effects: focus.of(true), selection: { anchor: at }, scrollIntoView: true })
    view.focus()
    return true
  }
  const go = (view, at) => {
    const model = view.state.field(field).model
    const link = model.links.get(at)
    if (!link) return false
    if (link.kind === 'footnote') return reveal(view, model.definitions.get(link.target))
    if (link.kind === 'anchor') {
      let target
      try { target = decodeURIComponent(link.target) } catch { return false }
      if (target.startsWith('^')) {
        const token = model.anchors?.get(target.slice(1))
        return token == null ? false : reveal(view, token)
      }
      return reveal(view, model.headings.get(denMdSlug(target)))
    }
    return onOpenLink?.(link) === true
  }
  const events = EditorView.domEventHandlers({
    focus: (_, view) => view.dispatch({ effects: focus.of(true) }),
    blur: (_, view) => view.dispatch({ effects: focus.of(false) }),
    mousedown(event, view) {
      if (event.button !== 0 || event.altKey || event.shiftKey) return false
      const target = event.target?.closest?.('[data-den-md-from],[data-den-md-link]')
      if (!target || !view.contentDOM.contains(target)) return false
      const at = Number(target.dataset.denMdFrom ?? target.dataset.denMdLink)
      if ((event.metaKey || event.ctrlKey) && go(view, at)) { event.preventDefault(); return true }
      if (event.metaKey || event.ctrlKey || !target.dataset.denMdFrom) return false
      const task = target.dataset.denMdWidget === 'task'
      if (task && !view.state.readOnly && !view.composing && !view.compositionStarted) {
        const to = Number(target.dataset.denMdTo), value = view.state.doc.sliceString(at, to)
        if (/^\[[ xX]\]$/u.test(value)) {
          event.preventDefault()
          view.dispatch({ changes: { from: at + 1, to: at + 2, insert: value[1] === ' ' ? 'x' : ' ' }, userEvent: 'input.task' })
          return true
        }
      }
      if (task) return false
      if (target.dataset.denMdWidget === 'footnote' && view.state.readOnly && go(view, at)) { event.preventDefault(); return true }
      if (!view.state.readOnly || ['properties', 'table'].includes(target.dataset.denMdWidget) || target.parentElement?.closest?.('.kden-md-table')) {
        if (reveal(view, at)) { event.preventDefault(); return true }
      }
      return false
    },
  })
  return { languageExtensions: [DEN_NOTE_MARKDOWN_LANGUAGE], extensions: [field, events, EditorView.theme(DEN_MD_THEME)], field, focus }
}
