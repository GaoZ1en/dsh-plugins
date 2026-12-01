import { DEN_SUITE_DEFAULTS, DEN_SUITE_MACROS, DEN_SUITE_VARIABLES } from './den-note-suite-defaults.mjs'

// Editor offsets use UTF-16 with LF. Store the original BOM and each line
// separator independently, and splice only the changed source ranges.
export function denNoteProject(raw) {
  const bom = raw.startsWith('\uFEFF') ? 1 : 0
  const source = raw.slice(bom)
  const offsets = [[0, bom]]
  let extra = bom
  for (const m of source.matchAll(/\r\n/g)) {
    offsets.push([m.index + bom - extra + 1, ++extra])
  }
  return { raw, text: source.replace(/\r\n?/g, '\n'), offsets }
}

export function denNoteRawOffset(project, position) {
  if (position < 0 || position > project.text.length || !Number.isSafeInteger(position)) throw RangeError('note offset')
  let lo = 0, hi = project.offsets.length
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1
    if (project.offsets[mid][0] <= position) lo = mid
    else hi = mid
  }
  return position + project.offsets[lo][1]
}

export function denNoteApplyChanges(project, changes) {
  let result = '', mark = 0
  const rememberedEol = /\r\n|\r|\n/g
  const firstEol = project.raw.match(rememberedEol)?.[0] ?? '\n'
  for (const { from, to, text } of changes) {
    const a = denNoteRawOffset(project, from), b = denNoteRawOffset(project, to)
    if (a < mark || a > b) throw RangeError('unordered note changes')
    const old = project.raw.slice(a, b).match(rememberedEol) ?? []
    let index = 0
    result += project.raw.slice(mark, a) + text.replace(/\r\n|\r|\n/g, () => old[index++] ?? old.at(-1) ?? firstEol)
    mark = b
  }
  return result + project.raw.slice(mark)
}

// Keep source offsets and snippet scopes for every formula, but never hand an
// arbitrarily large individual expression to the renderer.
const DEN_NOTE_MATH_LIMIT = 3_000
const denNoteMathTrigger = /^[ \t]*?(\$\$|\\\[)/u
const denNoteTextToken = (kind, from, to, extra) => ({ kind, from, to, ...extra })
function denNoteEscapedAt(text, position) {
  let index = position - 1
  while (index >= 0 && text[index] === '\\') index--
  return (position - index) % 2 === 0
}

function denNoteMathClose(line, from, delimiter, loose = false) {
  for (let off = from; (off = line.indexOf(delimiter, off)) !== -1; off += delimiter.length) {
    if (denNoteEscapedAt(line, off)) continue
    if (delimiter === '$' && (line[off - 1] === '$' || line[off + 1] === '$')) continue
    if (!loose && delimiter === '$' && (/\s/u.test(line[off - 1] ?? '') || /[\d]/u.test(line[off + 1] ?? ''))) continue
    return off
  }
  return -1
}

function denNoteClosedMath(kind, source, from, to, bodyFrom, bodyTo, delta = 0) {
  const latex = bodyTo - bodyFrom <= DEN_NOTE_MATH_LIMIT ? source.slice(bodyFrom, bodyTo) : undefined
  if (kind === 'block' && latex !== undefined && !latex.trim()) return null
  return denNoteTextToken(kind, delta + from, delta + to, { bodyFrom: delta + bodyFrom, bodyTo: delta + bodyTo,
    ...(latex === undefined ? {} : { latex }) })
}

function denNoteInline(line, base, math, protectedSpans) {
  if (!/[`$\\<[!]/u.test(line)) return
  // Each lookup cursor only moves forward within its own role. Malformed
  // links and backtick runs cannot repeatedly scan the remainder of a line.
  const delimiters = new Map()
  const next = (delimiter, from, role = delimiter) => {
    let at = delimiters.get(role)
    if (at === undefined || (at !== -1 && at < from)) {
      at = line.indexOf(delimiter, from)
      delimiters.set(role, at)
    }
    return at
  }
  let ticks
  const nextTick = (length, after) => {
    if (!ticks) {
      ticks = new Map()
      let from = line.indexOf('`')
      while (from !== -1) {
        let end = from + 1
        while (line[end] === '`') end++
        const size = end - from
        let entries = ticks.get(size)
        if (!entries) ticks.set(size, entries = { offsets: [], head: 0 })
        entries.offsets.push(from)
        from = line.indexOf('`', end)
      }
    }
    const entries = ticks.get(length)
    if (!entries) return -1
    while (entries.offsets[entries.head] < after) entries.head++
    return entries.offsets[entries.head] ?? -1
  }
  for (let i = 0; i < line.length;) {
    if (line[i] === '`' && !denNoteEscapedAt(line, i)) {
      let length = 1
      while (line[i + length] === '`') length++
      const after = nextTick(length, i + length)
      if (after >= 0) {
        protectedSpans.push(denNoteTextToken('code', base + i, base + after + length, { inline: true, bodyFrom: base + i + length, bodyTo: base + after }))
        i = after + length; continue
      }
      i += length; continue
    }
    // An adjacent pair in prose is an empty inline formula, not a block.
    // Keep it available to key handling without rendering a blank math widget.
    if (line.startsWith('$$', i) && line[i - 1] !== '$' && line[i + 2] !== '$' && !denNoteEscapedAt(line, i)) {
      math.push(denNoteTextToken('inline', base + i, base + i + 2, { bodyFrom: base + i + 1, bodyTo: base + i + 1, latex: '' }))
      i += 2; continue
    }
    const open = line.startsWith('\\(', i) ? '\\(' : line[i] === '$' && line[i - 1] !== '$' && line[i + 1] !== '$' ? '$' : ''
    if (open && !denNoteEscapedAt(line, i)) {
      const inside = i + open.length
      const close = open === '$' ? '$' : '\\)'
      if (open !== '$' || !/\s/u.test(line[inside] ?? '')) {
        const end = denNoteMathClose(line, inside, close)
        if (end >= inside) {
          math.push(denNoteClosedMath('inline', line, i, end + close.length, inside, end, base))
          i = end + close.length; continue
        }
        math.push(denNoteTextToken('openInline', base + i, base + line.length, { bodyFrom: base + inside, bodyTo: base + line.length }))
        return
      }
    }
    // Skip wiki links and explicit links/destinations as source. Never load
    // assets or interpret a note's HTML, URI, YAML, or Obsidian directives.
    if ((line.startsWith('[[', i) || line.startsWith('![[', i)) && !denNoteEscapedAt(line, i)) {
      const end = next(']]', i + 2)
      if (end >= 0) { protectedSpans.push(denNoteTextToken('wiki', base + i, base + end + 2)); i = end + 2; continue }
    }
    if (line[i] === '<' && !denNoteEscapedAt(line, i)) {
      const end = next('>', i + 1)
      if (end >= 0) { protectedSpans.push(denNoteTextToken('markup', base + i, base + end + 1)); i = end + 1; continue }
    }
    if (line[i] === '[' || line.startsWith('![', i)) {
      const end = next(']', i + (line[i] === '!' ? 2 : 1), 'label')
      const suffix = end < 0 ? '' : line[end + 1]
      if (suffix === '(' || suffix === '[') {
        const after = next(suffix === '(' ? ')' : ']', end + 2)
        if (after >= 0) { protectedSpans.push(denNoteTextToken('link', base + i, base + after + 1)); i = after + 1; continue }
      }
    }
    i++
  }
}

export function denNoteScan(text) {
  const result = { math: [], headings: [], protectedSpans: [] }
  const { math, headings, protectedSpans } = result
  let base = 0, fence, block, yaml = false, blank = true
  while (base <= text.length) {
    const from = base, newline = text.indexOf('\n', from), to = newline < 0 ? text.length : newline
    const line = text.slice(from, to)
    base = to + 1
    if (from === 0 && /^---[ \t]*$/u.test(line)) { yaml = true; continue }
    if (yaml) {
      if (/^(?:---|\.\.\.)[ \t]*$/u.test(line)) {
        yaml = false
        protectedSpans.push(denNoteTextToken('yaml', 0, to)); blank = true
      }
      continue
    }
    if (fence) {
      const close = /^ {0,3}(`+|~+)[ \t]*$/u.exec(line)
      if (close && close[1][0] === fence.char && close[1].length >= fence.length) {
        protectedSpans.push(denNoteTextToken('code', fence.from, to, { language: fence.language, bodyFrom: fence.bodyFrom, bodyTo: from })); fence = null; blank = true
      }
      continue
    }
    if (block) {
      const end = denNoteMathClose(line, 0, block.close, true)
      if (end >= 0 && !line.slice(end + block.close.length).trim()) {
        const token = denNoteClosedMath('block', text, block.from, to, block.bodyFrom, from + end)
        if (token) math.push(token)
        block = null; blank = true
      }
      continue
    }
    const startFence = /^ {0,3}(`{3,}(?!`)|~{3,}(?!~))(.*)$/u.exec(line)
    if (startFence && (startFence[1][0] === '~' || !startFence[2].includes('`'))) {
      fence = { from, char: startFence[1][0], length: startFence[1].length, bodyFrom: to + 1, language: startFence[2].trim().split(/\s+/u)[0] }; continue
    }
    if (/^(?: {4}|\t)/u.test(line) && blank) {
      protectedSpans.push(denNoteTextToken('code', from, to)); continue
    }
    const display = denNoteMathTrigger.exec(line)
    if (display) {
      const close = display[1] === '$$' ? '$$' : '\\]'
      const start = display[0].length
      const end = denNoteMathClose(line, start, close, true)
      if (end >= 0 && !line.slice(end + close.length).trim()) {
        const token = denNoteClosedMath('block', line, 0, line.length, start, end, from)
        if (token) math.push(token)
      } else if (end < 0) block = { from, close, bodyFrom: from + start }
      blank = true; continue
    }
    const heading = /^ {0,3}(#{1,6})(?:[ \t]+|$)/u.exec(line)
    if (heading && to > from + heading[0].length) {
      headings.push(denNoteTextToken('heading', from, to, { content: from + heading[0].length, level: heading[1].length }))
    }
    denNoteInline(line, from, math, protectedSpans)
    blank = !line.trim()
  }
  if (yaml) protectedSpans.push(denNoteTextToken('yaml', 0, text.length, { open: true }))
  if (fence) protectedSpans.push(denNoteTextToken('code', fence.from, text.length, { open: true, language: fence.language, bodyFrom: Math.min(fence.bodyFrom, text.length), bodyTo: text.length }))
  if (block) math.push(denNoteTextToken('openBlock', block.from, text.length, { bodyFrom: block.bodyFrom, bodyTo: text.length }))
  return result
}

// The importer reads declarations, never evaluates JavaScript. Defaults have
// a separate trusted catalogue; handler identifiers are not accepted here.
const DEN_SNIPPET_SOURCE_LIMIT = 128 * 1024
const DEN_SNIPPET_RULE_LIMIT = 512
const DEN_SNIPPET_WINDOW = 128
const DEN_SNIPPET_SELECTION_LIMIT = 4096
const DEN_SNIPPET_FIELDS = new Set(['id', 'disabled', 'trigger', 'triggerAfter', 'replacement', 'options', 'flags', 'priority', 'description', 'triggerKey', 'language', 'excludedMacros', 'includedMacros', 'excludedEnvironments', 'includedPaths', 'context'])
const DEN_SNIPPET_CONFIG_FIELDS = new Set(['defaults', 'disabled', 'variables', 'rules', 'macros', 'boundary', 'removeSnippetWhitespace', 'preferCustom'])
const DEN_SNIPPET_EMPTY = Object.freeze([])
const denSnippetBefore = (text, offset) => Array.from(text.slice(Math.max(0, offset - 2), offset)).at(-1) ?? ''
const denSnippetAfter = (text, offset) => offset < text.length ? String.fromCodePoint(text.codePointAt(offset)) : ''

function denReadSnippetOptions(source, { obsidian = false, replacement, variablesOnly = false } = {}) {
  let at = 0
  const fail = message => { throw Object.assign(new SyntaxError(message), { offset: at }) }
  function spaces() {
    for (;;) {
      while (/\s/u.test(source[at] ?? '')) at++
      if (source.startsWith('//', at)) {
        while (at < source.length && source[at] !== '\n') at++
      } else if (source.startsWith('/*', at)) {
        const end = source.indexOf('*/', at + 2)
        if (end < 0) fail('Unterminated comment')
        at = end + 2
      } else return
    }
  }
  function accept(character) { spaces(); if (source[at] !== character) return false; at++; return true }
  function take(character) { if (!accept(character)) fail(`Expected ${character}`) }
  function readString() {
    const quote = source[at++]
    let text = ''
    while (at < source.length) {
      const ch = source[at++]
      if (ch === quote) return text
      if (/[\r\n\u0000-\u001f]/u.test(ch)) fail('Unescaped control character in string')
      if (ch !== '\\') { text += ch; continue }
      const esc = source[at++]
      if (esc === 'u' || esc === 'x') {
        const size = esc === 'u' ? 4 : 2
        const code = source.slice(at, at + size)
        if (code.length !== size || !/^[0-9a-f]+$/iu.test(code)) fail('Invalid Unicode escape')
        text += String.fromCharCode(Number.parseInt(code, 16)); at += size
      } else {
        const escapes = { '\\': '\\', '"': '"', "'": "'", '/': '/', n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' }
        if (Object.hasOwn(escapes, esc)) text += escapes[esc]
        else if (obsidian && esc === 'v') text += '\v'
        else if (obsidian && esc && !/[\d\r\n]/u.test(esc)) text += esc // ECMAScript legacy IdentityEscape, no evaluation
        else fail('Unsupported string escape; write LaTeX backslashes twice')
      }
    }
    fail('Unterminated string')
  }
  function readPattern() {
    at++
    let pattern = '', characterClass = false
    while (at < source.length) {
      const ch = source[at++]
      if (/[\r\n]/u.test(ch)) fail('Unterminated regular expression')
      if (ch === '\\') { pattern += ch + (source[at++] ?? ''); continue }
      if (ch === '[') characterClass = true
      if (ch === ']') characterClass = false
      if (ch === '/' && !characterClass) {
        const flags = /^[a-z]*/iu.exec(source.slice(at))[0]
        at += flags.length
        return { pattern, flags }
      }
      pattern += ch
    }
    fail('Unterminated regular expression')
  }
  function readValue(depth = 0) {
    spaces()
    if (depth > 6) fail('Declarations are nested too deeply')
    if (source[at] === '"' || source[at] === "'") return readString()
    if (source[at] === '/') return readPattern()
    if (source[at] === '[') return readArray(() => readValue(depth + 1))
    if (source[at] === '{') return readObject(depth)
    const keyword = /^(true|false|null)\b/u.exec(source.slice(at))?.[0]
    if (keyword) { at += keyword.length; return keyword === 'null' ? null : keyword === 'true' }
    const number = /^-?\d+/u.exec(source.slice(at))?.[0]
    if (!number) fail('Expected a data value, not an expression')
    at += number.length
    return Number(number)
  }
  function readArray(value) {
    const result = []
    take('[')
    while (!accept(']')) {
      if (result.length >= DEN_SNIPPET_RULE_LIMIT) fail('Too many items')
      result.push(value())
      if (!accept(',')) { take(']'); break }
    }
    return result
  }
  function readObject(depth, allowed) {
    const fields = Object.create(null)
    take('{')
    while (!accept('}')) {
      if (Object.keys(fields).length >= 64) fail('Too many declaration fields')
      spaces()
      const quoted = source[at] === '"' || source[at] === "'"
      const key = quoted ? readString() : /^[a-zA-Z_$][a-zA-Z0-9_$]*/u.exec(source.slice(at))?.[0]
      if (!key || (allowed && !allowed.has(key)) || ['__proto__', 'prototype', 'constructor'].includes(key)) fail('Unsupported declaration field: ' + key)
      if (!quoted) at += key.length
      if (Object.hasOwn(fields, key)) fail('Duplicate declaration field: ' + key)
      take(':')
      spaces()
      const special = key === 'replacement' && allowed === DEN_SNIPPET_FIELDS ? replacement?.(source, at) : null
      if (special) { at = special.end; fields[key] = special.value }
      else fields[key] = key === 'rules' && allowed === DEN_SNIPPET_CONFIG_FIELDS
        ? readArray(() => readObject(depth + 2, DEN_SNIPPET_FIELDS)) : readValue(depth + 1)
      if (!accept(',')) { take('}'); break }
    }
    return fields
  }
  spaces()
  if (at === source.length) return { rules: [] }
  const lead = /^export\s+default\b/u.exec(source.slice(at))?.[0]
  if (lead) { at += lead.length; spaces() }
  const config = variablesOnly ? readObject(0) : source[at] === '{' ? readObject(0, DEN_SNIPPET_CONFIG_FIELDS)
    : { rules: readArray(() => readObject(1, DEN_SNIPPET_FIELDS)) }
  accept(';'); spaces()
  if (at !== source.length) fail('Extra content after snippet list')
  return config
}

export function denReadNoteDeclarations(source, options) {
  if (typeof source !== 'string' || source.length > DEN_SNIPPET_SOURCE_LIMIT || new TextEncoder().encode(source).length > DEN_SNIPPET_SOURCE_LIMIT) throw Error('Snippet data must be text of at most 128 KiB')
  if (options?.variablesOnly && !source.trim()) return Object.create(null)
  return denReadSnippetOptions(source, options)
}

// Reviewable ReDoS envelope: a bounded suffix, max 8 nested unquantified
// groups, only atom quantifiers, one variable-width atom per branch, at most
// 256 total branch paths and 16 exact repetitions. No lookarounds, backrefs,
// named/conditional groups, property escapes or inline flags. User text never
// becomes regex syntax. The sticky flag avoids the engine's implicit scan.
function denSafeSnippetRegex(pattern, flags, prefix = false) {
  if (!pattern || pattern.length > 1024 || /[\r\n\u0000]/u.test(pattern)) throw Error('Invalid regular expression length')
  if (!/^[imsu]*$/u.test(flags) || new Set(flags).size !== flags.length) throw Error('Only i, m, s, u regex flags are supported')
  let at = 0, depth = 0, groups = 0
  const unsafe = () => { throw Error('Unsupported or potentially expensive regular expression') }
  function escaped(inClass) {
    const esc = pattern[at++]
    const legacyIdentity = !flags.includes('u') && /^[A-Za-z]$/u.test(esc ?? '') && !'ckpP'.includes(esc)
    if (!esc || (/[A-Za-z0-9]/u.test(esc) && !'dDsSwWbBfnrtvux'.includes(esc) && !legacyIdentity)) unsafe()
    if (esc === 'u' || esc === 'x') {
      const size = esc === 'u' ? 4 : 2
      if (!new RegExp(`^[0-9a-f]{${size}}$`, 'i').test(pattern.slice(at, at + size))) unsafe()
      at += size
    }
    return !inClass && 'bB'.includes(esc)
  }
  function branch() {
    let width = 0, variable = 0, paths = 1
    while (at < pattern.length && !')|'.includes(pattern[at])) {
      const char = pattern[at++]
      let atom = { width: 1, variable: 0, paths: 1 }, canQuantify = true
      if (char === '(') {
        if (++depth > 8) unsafe()
        if (pattern.startsWith('?:', at)) at += 2
        else if (pattern[at] === '?' || ++groups > 8) unsafe()
        atom = alternation()
        if (pattern[at++] !== ')') unsafe()
        depth--; canQuantify = false
      } else if (char === '[') {
        if (pattern[at] === '^') at++
        const start = at
        while (at < pattern.length && pattern[at] !== ']') { if (pattern[at++] === '\\') escaped(true) }
        if (at === start || pattern[at++] !== ']') unsafe()
      } else if (char === '\\') {
        if (escaped(false)) { atom.width = 0; canQuantify = false }
      } else if (char === '^' || char === '$') { atom.width = 0; canQuantify = false }
      else if ('*+?]'.includes(char) || (char === '{' && /^\d/.test(pattern.slice(at)))) unsafe()
      if (['?', '*', '+'].includes(pattern[at]) || (pattern[at] === '{' && /^\d/.test(pattern.slice(at + 1)))) {
        if (!canQuantify) unsafe()
        const q = pattern[at++]
        if (q === '{') {
          const count = /^(\d{1,2})(?:,(\d{0,2}))?\}/u.exec(pattern.slice(at))
          if (!count) unsafe()
          const min = Number(count[1]), max = count[2] === undefined ? min : count[2] === '' ? Infinity : Number(count[2])
          if (min > 16 || max < min || (max !== Infinity && max > 16)) unsafe()
          atom.width = min; atom.variable = Number(min !== max); at += count[0].length
        } else { atom.width = q === '+' ? 1 : 0; atom.variable = 1 }
        if (pattern[at] === '?') at++
      }
      width += atom.width; variable += atom.variable; paths *= atom.paths
      if (variable > 1 || paths > 256) unsafe()
    }
    return { width, variable, paths }
  }
  function alternation() {
    const result = branch()
    while (pattern[at] === '|') {
      at++
      const next = branch()
      result.width = Math.min(result.width, next.width)
      result.variable = Math.max(result.variable, next.variable)
      result.paths += next.paths
      if (result.paths > 256) unsafe()
    }
    return result
  }
  if (alternation().width < 1 || at !== pattern.length) unsafe()
  try { return new RegExp(`(?:${pattern})${prefix ? '' : '(?![\\s\\S])'}`, flags + 'y') }
  catch { throw Error('Invalid regular expression') }
}

function denReadSnippetReplacement(value) {
  const parts = []
  let plain = ''
  const flush = () => { if (plain) { parts.push({ text: plain }); plain = '' } }
  for (let at = 0; at < value.length;) {
    if (value[at] === '\\' && value[at + 1] === '$') { plain += '$'; at += 2; continue }
    if (value.startsWith('${VISUAL}', at)) { flush(); parts.push({ visual: true }); at += 9; continue }
    if (value.startsWith('[[', at)) {
      const match = /^\[\[(\d{1,2})\]\]/u.exec(value.slice(at))
      if (match) { flush(); parts.push({ capture: Number(match[1]) }); at += match[0].length; continue }
    }
    if (value[at] === '$') {
      const bare = /^\$(\d{1,2})(?!\d)/u.exec(value.slice(at))
      if (bare) { flush(); parts.push({ stop: Number(bare[1]), value: '' }); at += bare[0].length; continue }
      const field = /^\$\{(\d{1,2})(?=[:}])/u.exec(value.slice(at))
      if (field) {
        let end = at + field[0].length
        const begin = end + 1
        if (value[end] === ':') {
          let nested = 0
          for (end++; end < value.length; end++) {
            if (value[end] === '\\' && ['{', '}'].includes(value[end + 1])) { end++; continue }
            if (value[end] === '{') nested++
            else if (value[end] === '}' && nested-- === 0) break
          }
        }
        if (value[end] !== '}') throw Error('Unterminated tabstop')
        const fill = value[begin - 1] === ':' ? value.slice(begin, end) : ''
        if (/[\r\n]/u.test(fill)) throw Error('Tabstop defaults must stay on one line')
        flush(); parts.push({ stop: Number(field[1]), value: fill }); at = end + 1; continue
      }
    }
    plain += value[at++]
  }
  flush()
  if (parts.filter(part => part.stop !== undefined).length > 32) throw Error('Too many tabstops')
  return parts
}

const DEN_SUITE_PREFIXES = new Set(DEN_SUITE_MACROS.flatMap(macro => Array.from({ length: Math.max(0, macro.length - 1) }, (_, i) => macro.slice(0, i + 2))))
const DEN_SUITE_REGEX_SOURCE = /\$\{[A-Z_][A-Z_0-9]*\}/gu
// User variables that contain words only need no native regex privileges.
const denSuiteVariableWords = value => typeof value === 'string' && /^(?:[A-Za-z]+(?:\|[A-Za-z]+){0,79}|\(\?:[A-Za-z]+(?:\|[A-Za-z]+){0,79}\))$/u.test(value)
  ? (value.startsWith('(?:') ? value.slice(3, -1) : value).split('|') : null
const DEN_SUITE_BOUNDARY = '., +-\n\t:;!?\\/{}[]()=~$\'"|`<>*^%#@&'
const DEN_SUITE_TEXT_MACROS = new Set(['text', 'textit', 'textrm', 'textsf', 'texttt', 'textbf', 'textmd', 'textnormal', 'mbox', 'hbox', 'operatorname', 'color', 'tag', 'tag*'])
const denSuiteOrder = (a, b) => b.priority - a.priority || b.triggerLength - a.triggerLength || Number(a.stock) - Number(b.stock) || a.index - b.index
const denSuiteStrings = (value, hint, pattern) => {
  if (value === undefined) return DEN_SNIPPET_EMPTY
  const list = typeof value === 'string' ? [value] : value
  if (!Array.isArray(list) || list.length > 256 || list.some(s => typeof s !== 'string' || !pattern.test(s))) throw Error('Invalid ' + hint)
  return Object.freeze(list.slice())
}
const denSuiteName = /^(?:\\?[A-Za-z]+\*?)(?::[1-9][0-9]?)?$/u
function denSuiteMacroScope(value, hint) {
  const list = typeof value === 'string' ? [value] : value ?? []
  if (!Array.isArray(list) || list.length > 64) throw Error('Invalid ' + hint)
  return Object.freeze(list.map(entry => {
    if (typeof entry === 'string' && denSuiteName.test(entry)) {
      const [name, argument] = entry.replace(/^\\/u, '').split(':')
      return Object.freeze({ name, args: argument ? [Number(argument)] : null })
    }
    if (entry && typeof entry === 'object' && !Array.isArray(entry) && Object.keys(entry).every(k => ['name', 'args'].includes(k)) &&
      typeof entry.name === 'string' && /^\\?[A-Za-z]+\*?$/u.test(entry.name) && Array.isArray(entry.args) &&
      entry.args.length <= 12 && entry.args.every(n => Number.isInteger(n) && n >= 1 && n <= 99)) {
      return Object.freeze({ name: entry.name.replace(/^\\/u, ''), args: Object.freeze(entry.args.slice()) })
    }
    throw Error('Invalid ' + hint + ' macro scope')
  }))
}
function denSuitePathMatch(pattern, path) {
  // Segment glob with bounded memoized states. No regex interpretation of paths.
  if (typeof path !== 'string' || path.length > 512 || !pattern) return false
  const p = pattern.split('/'), v = path.replaceAll('\\', '/').split('/')
  function segmentMatch(a, b) {
    let i = 0, j = 0, star = -1, retry = 0
    while (i < b.length) {
      if (j < a.length && (a[j] === '?' || a[j] === b[i])) { i++; j++ }
      else if (a[j] === '*') { star = j++; retry = i }
      else if (star >= 0) { j = star + 1; i = ++retry }
      else return false
    }
    while (a[j] === '*') j++
    return j === a.length
  }
  const memo = new Map()
  const loop = (a, b) => {
    const id = a * (v.length + 1) + b
    if (memo.has(id)) return memo.get(id)
    const yes = a === p.length ? b === v.length : p[a] === '**'
      ? loop(a + 1, b) || (b < v.length && loop(a, b + 1)) : b < v.length && segmentMatch(p[a], v[b]) && loop(a + 1, b + 1)
    memo.set(id, yes)
    return yes
  }
  return loop(0, 0)
}
function denSuiteVariables(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('Variables must be a record of strings')
  const merged = Object.assign(Object.create(null), DEN_SUITE_VARIABLES)
  for (const [key, value] of Object.entries(input)) {
    const name = key.startsWith('${') ? key : '${' + key + '}'
    if (!/^\$\{[A-Z_][A-Z_0-9]{0,31}\}$/u.test(name) || typeof value !== 'string' || value.length > 512 || /[\u0000\r\n]/u.test(value)) throw Error('Invalid snippet variable: ' + key)
    merged[name] = value
  }
  return Object.freeze(merged)
}
function denSuiteReplacement(value) {
  if (typeof value === 'string' && value.length <= 4096 && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value)) return denReadSnippetReplacement(value)
  if (!Array.isArray(value) || value.length > 64) throw Error('Replacement must be bounded text or replacement nodes')
  return value.map(node => {
    if (!node || typeof node !== 'object' || Array.isArray(node)) throw Error('Invalid replacement node')
    const literal = s => typeof s === 'string' && s.length <= 4096 && !/[\u0000\u007f]/u.test(s)
    if (Object.keys(node).every(k => ['text'].includes(k)) && literal(node.text)) return { text: node.text }
    if (Object.keys(node).every(k => ['tabstop', 'text'].includes(k)) && Number.isInteger(node.tabstop) && node.tabstop >= 0 && node.tabstop < 100 && literal(node.text ?? '')) return { stop: node.tabstop, value: node.text ?? '' }
    if (Object.keys(node).every(k => ['capture', 'default'].includes(k)) && (Number.isInteger(node.capture) && node.capture >= 0 && node.capture < 100 || typeof node.capture === 'string' && /^(?:[A-Za-z_][A-Za-z_0-9]*|\$\{VISUAL(?:_ORIGINAL)?\})$/u.test(node.capture)) && literal(node.default ?? '')) return { capture: node.capture, fallback: node.default ?? '' }
    if (Object.keys(node).every(k => ['identity'].includes(k)) && Number.isInteger(node.identity) && node.identity >= 0 && node.identity <= 9) return { identity: node.identity }
    throw Error('Unrecognized replacement node')
  })
}
function denSuiteRule(row, index, options) {
  const { stock, trustedTrigger = stock, variables, boundary, removeSnippetWhitespace, macroPrefixes, preferCustom = false } = options
  const { trigger = '', replacement, priority = 0, options: flagsText = '', description, flags = '', triggerKey = '', language = '' } = row
  if (!Number.isSafeInteger(priority) || Math.abs(priority) > 10000) throw Error('Priority must be an integer from -10000 to 10000')
  if (typeof flagsText !== 'string' || !/^[tmMnArvwTcCU]*$/u.test(flagsText) || new Set(flagsText).size !== flagsText.length) throw Error('Supported options: t m M n T c C A r v w U')
  if (description !== undefined && (typeof description !== 'string' || description.length > 240)) throw Error('Invalid snippet description')
  if (typeof flags !== 'string' || typeof triggerKey !== 'string' || (triggerKey && !/^(?:(?:Mod|Ctrl|Alt|Shift|Meta)-)*(?:[a-z0-9]|Tab|Space|Enter|Arrow(?:Right|Left|Up|Down)|F(?:[1-9]|1[0-2]))$/iu.test(triggerKey)) || typeof language !== 'string' || language.length > 48) throw Error('Invalid flags, triggerKey or language')
  if (row.id !== undefined && (typeof row.id !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/u.test(row.id))) throw Error('Invalid snippet ID')
  const regex = flagsText.includes('r') || !!trigger && typeof trigger === 'object'
  const raw = typeof trigger === 'string' ? trigger : trigger?.pattern
  if (typeof raw !== 'string' || (!raw && !triggerKey) || raw.length > 256 || /[\r\n\u0000]/u.test(raw) || (!regex && flags)) throw Error('Invalid snippet trigger')
  const expand = (input, fallback) => input.replace(DEN_SUITE_REGEX_SOURCE, name => variables[name] ?? fallback[name] ?? name)
  let pattern = expand(raw, {})
  const stockTrusted = trustedTrigger && [...raw.matchAll(DEN_SUITE_REGEX_SOURCE)].every(([name]) => variables[name] === DEN_SUITE_VARIABLES[name]
    || denSuiteVariableWords(variables[name]) !== null)
  const visual = flagsText.includes('v')
  const compiledParts = stock && row.handler ? [] : denSuiteReplacement(replacement)
  if (visual && (regex || (!triggerKey && Array.from(pattern).length !== 1))) throw Error('Visual snippets need a character or key binding and cannot be regex')
  if (regex && typeof trigger !== 'string' && trigger.flags && flags) throw Error('Use either a regex literal flag or the flags field')
  const regFlags = flags || trigger.flags || ''
  // Only reviewed pinned pattern text gets native matching; overriding one of its
  // variables sends the entire result through the strict bounded custom checker.
  const test = regex ? (stockTrusted ? new RegExp(`(?:${pattern})(?![\\s\\S])`, regFlags + 'y') : denSafeSnippetRegex(pattern, regFlags)) : null
  const after = row.triggerAfter === undefined ? undefined : typeof row.triggerAfter === 'string' ? row.triggerAfter : row.triggerAfter?.pattern
  if (row.triggerAfter !== undefined && (typeof after !== 'string' || after.length > 256 || /[\r\n\u0000]/u.test(after) || visual
    || (typeof row.triggerAfter !== 'string' && !regex))) throw Error('Invalid triggerAfter')
  const afterPattern = after === undefined ? undefined : expand(after, {})
  const afterTest = regex && afterPattern ? denSafeSnippetRegex(afterPattern, row.triggerAfter?.flags || regFlags, true) : null
  const scopes = [...flagsText].filter(ch => 'tmMnTcC'.includes(ch)).join('')
  const ruleset = {
    index, stock, preferCustom, id: row.id, raw, priority, description, triggerLength: pattern.length,
    scopes, visual, auto: flagsText.includes('A'), word: flagsText.includes('w'), skipUndo: flagsText.includes('U'),
    trigger: regex ? null : pattern, test: test ? (text, at) => { test.lastIndex = at; return test.exec(text) } : null,
    triggerKey, language, afterPattern, afterTest: afterTest ? text => { afterTest.lastIndex = 0; return afterTest.exec(text)?.[0]?.length } : null,
    excludedMacros: denSuiteMacroScope(row.excludedMacros, 'excludedMacros'),
    includedMacros: denSuiteMacroScope(row.includedMacros, 'includedMacros'),
    excludedEnvironments: denSuiteStrings(row.excludedEnvironments, 'excludedEnvironments', /^[A-Za-z][A-Za-z0-9*_-]{0,63}$/u),
    includedPaths: denSuiteStrings(row.includedPaths, 'includedPaths', /^[^\u0000\r\n]{1,256}$/u),
    context: row.context, boundary, removeSnippetWhitespace, macroPrefixes, variables,
    parts: Object.freeze(compiledParts.map(Object.freeze)), handler: stock ? row.handler : undefined,
  }
  if (row.context !== undefined && (!row.context || typeof row.context !== 'object' || Array.isArray(row.context) || Object.keys(row.context).some(k => !['environment', 'macro', 'lineStart', 'lineEnd'].includes(k)) ||
    Object.entries(row.context).some(([k, v]) => ['lineStart', 'lineEnd'].includes(k) ? typeof v !== 'boolean' : typeof v !== 'string' || !/^[a-zA-Z][a-zA-Z0-9*_-]{0,63}$/u.test(v)))) throw Error('Invalid scoped context predicate')
  return Object.freeze(ruleset)
}
const denSuiteStockById = new Map(DEN_SUITE_DEFAULTS.map(row => [row.id, row]))
const denSuiteReplacementKeys = new Set(['id', 'replacement', 'description', 'disabled'])

export function denNoteReplacementDefault(row) {
  if (row?.trigger !== undefined || !Object.hasOwn(row ?? {}, 'replacement')) return undefined
  return denSuiteStockById.get(row.id)
}

let denSuiteStock
export function denDefaultNoteSnippets() {
  if (!denSuiteStock) {
    const options = { stock: true, variables: DEN_SUITE_VARIABLES, boundary: DEN_SUITE_BOUNDARY, macroPrefixes: DEN_SUITE_PREFIXES, removeSnippetWhitespace: true }
    denSuiteStock = Object.freeze(DEN_SUITE_DEFAULTS.map((row, index) => denSuiteRule(row, index, options)).sort(denSuiteOrder))
  }
  return denSuiteStock
}

/** Reads arrays, export-default arrays and a declarative profile. Returned rules
 * already include remaining defaults. Rule IDs from the pinned table can be
 * disabled or replaced; a trigger string in `disabled` suppresses all defaults with it. */
export function denCompileNoteSnippets(source) {
  let index
  try {
    const config = denReadNoteDeclarations(source)
    if (config.defaults !== undefined && typeof config.defaults !== 'boolean') throw Error('defaults must be a boolean')
    const disabled = new Set(denSuiteStrings(config.disabled, 'disabled', /^[^\u0000\r\n]{1,256}$/u))
    const macros = denSuiteStrings(config.macros, 'macros', /^\\[a-zA-Z]{1,64}$/u)
    const macroPrefixes = macros.length ? new Set([...DEN_SUITE_PREFIXES, ...macros.flatMap(macro => Array.from({length: macro.length - 1}, (_, i) => macro.slice(0, i + 2)))]) : DEN_SUITE_PREFIXES
    const boundary = config.boundary ?? DEN_SUITE_BOUNDARY
    if (typeof boundary !== 'string' || boundary.length > 128 || /[\u0000]/u.test(boundary)) throw Error('Invalid word delimiters')
    const variables = denSuiteVariables(config.variables)
    const removeSnippetWhitespace = config.removeSnippetWhitespace ?? true
    if (typeof removeSnippetWhitespace !== 'boolean') throw Error('removeSnippetWhitespace must be a boolean')
    const preferCustom = config.preferCustom ?? false
    if (typeof preferCustom !== 'boolean') throw Error('preferCustom must be a boolean')
    const options = { variables, boundary, macroPrefixes, removeSnippetWhitespace, preferCustom }
    const rules = [], seen = new Set()
    for (const [i, row] of (config.rules ?? []).entries()) {
      index = i + 1
      if (row.disabled !== undefined && typeof row.disabled !== 'boolean') throw Error('disabled must be a boolean')
      if (row.id) {
        if (seen.has(row.id)) throw Error('Duplicate snippet ID')
        seen.add(row.id); disabled.add(row.id)
      }
      if (row.disabled) {
        if (!row.id && typeof row.trigger !== 'string') throw Error('A disabled rule needs a snippet ID or trigger')
        if (row.trigger) disabled.add(row.trigger)
      } else {
        const original = denNoteReplacementDefault(row)
        if (!original) rules.push(denSuiteRule(row, i, { ...options, stock: false }))
        else {
          if (Object.keys(row).some(key => !denSuiteReplacementKeys.has(key))) throw Error('A default replacement cannot change its trigger or scope')
          const { handler: _handler, ...template } = original
          // Only the exact catalogue provides trigger/scope. Copy the user's
          // declarative replacement, never a handler or a new trusted pattern.
          rules.push(denSuiteRule({ ...template, replacement: row.replacement, description: row.description ?? template.description }, i,
            { ...options, stock: false, trustedTrigger: true }))
        }
      }
    }
    index = undefined
    if (config.defaults !== false) {
      const defaults = !preferCustom && !config.variables && !config.macros && config.boundary === undefined && config.removeSnippetWhitespace === undefined
        ? denDefaultNoteSnippets() : DEN_SUITE_DEFAULTS.map((row, i) => denSuiteRule(row, i, { ...options, stock: true }))
      rules.push(...defaults.filter(rule => !disabled.has(rule.id) && !disabled.has(rule.raw)))
    }
    return { rules: Object.freeze(rules.sort((a, b) => (preferCustom ? Number(a.stock) - Number(b.stock) : 0) || denSuiteOrder(a, b))), variables, error: null }
  } catch (error) {
    return { rules: DEN_SNIPPET_EMPTY, error: Object.freeze({ message: error.message, ...(Number.isInteger(error.offset) ? { offset: error.offset } : {}), ...(index ? { index } : {}) }) }
  }
}

function denSuiteCapture(match, key, selected) {
  if (key === '${VISUAL}') return selected.parsed
  if (key === '${VISUAL_ORIGINAL}') return selected.original
  return typeof key === 'number' ? match?.[key + 1] : match?.groups?.[key]
}
function denSuiteIdentity(n) {
  return '\\begin{pmatrix}\n' + Array.from({ length: n }, (_, row) => Array.from({ length: n }, (_, col) => row === col ? 1 : 0).join(' & ')).join(' \\\\\n') + '\n\\end{pmatrix}'
}
function denNoteSnippetContent(rule, parts, captures, context, selected = { original: '', parsed: '' }) {
  let text = ''
  const stops = new Map()
  for (const part of parts) {
    const start = text.length
    const value = part.stop !== undefined ? part.value : part.text ?? (part.visual ? selected.parsed : part.originalVisual ? selected.original : part.identity !== undefined
      ? denSuiteIdentity(Math.min(9, Number(denSuiteCapture(captures, part.identity, selected)) || 0)) : denSuiteCapture(captures, part.capture, selected) ?? part.fallback ?? '')
    text += value.replace(/\r\n?/g, '\n')
    if (text.length > 8192) return null
    if (part.stop !== undefined) {
      const ranges = stops.get(part.stop) ?? []
      ranges.push({ from: start, to: text.length })
      stops.set(part.stop, ranges)
    }
  }
  if (context.name === 'n' && rule.removeSnippetWhitespace) text = text.trimEnd()
  const fields = [...stops].sort((a, b) => a[0] - b[0]).map(([, ranges]) => ranges.map(r => ({ from: Math.min(r.from, text.length), to: Math.min(r.to, text.length) })))
  return { text, fields }
}

function denSuiteContextStack(text, from, to) {
  const stack = [], braces = []
  let pending = null
  // Bound lookahead as well as the loop. Unclosed `[`/comments cannot search
  // through the rest of the document for a bracket/newline outside this window.
  text = text.slice(Math.max(from, to - 8192), to)
  to = text.length
  for (let at = 0; at < to;) {
    if (text[at] === '%') { const end = text.indexOf('\n', at + 1); at = end < 0 || end > to ? to : end + 1; continue }
    const ch = text[at]
    if (ch === '\\') {
      const command = /^[a-zA-Z]+\*?/u.exec(text.slice(at + 1, Math.min(to, at + 74)))?.[0]
      if (!command) { at += 2; pending = null; continue }
      const next = at + 1 + command.length
      if (command === 'begin' || command === 'end') {
        const env = /^\s*\{([a-zA-Z][a-zA-Z*0-9_-]*)\}/u.exec(text.slice(next, Math.min(to, next + 90)))
        if (env) {
          if (command === 'begin') stack.push({ kind: 'environment', name: env[1] })
          else { const open = stack.findLastIndex(frame => frame.kind === 'environment' && frame.name === env[1]); if (open !== -1) stack.splice(open, 1) }
          pending = null; at = next + env[0].length; continue
        }
      }
      pending = { name: command, arg: 0 }
      at = next; continue
    }
    if (ch === '{') {
      const frame = pending ? { kind: 'macro', name: pending.name, arg: pending.arg + 1 } : null
      braces.push(frame)
      if (frame) stack.push(frame)
      pending = null
    } else if (ch === '}') {
      const frame = braces.pop()
      if (frame) { const i = stack.indexOf(frame); if (i !== -1) stack.splice(i, 1); pending = frame }
      else pending = null
    } else if (ch === '[' && pending) {
      const end = text.indexOf(']', at + 1)
      if (end >= 0 && end < to) { at = end + 1; continue }
      pending = null
    } else if (!/\s/u.test(ch)) pending = null
    at++
  }
  return stack
}
// Scanner arrays are document-ordered and internally disjoint. Looking at the
// neighbors of the cursor avoids a prefix walk on formula-dense long notes.
function denNoteSpanAfter(spans, position, includeEnd = false) {
  let lo = 0, hi = spans.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (spans[mid].to < position || (!includeEnd && spans[mid].to === position)) lo = mid + 1
    else hi = mid
  }
  return spans[lo]
}
function denNoteSnippetContext(text, from, to, scope) {
  const intersects = span => span && (span.from < to && span.to > from ||
    (from === to && span.from <= from && (from < span.to || span.open && from === span.to)))
  let protectedSpan = denNoteSpanAfter(scope.protectedSpans, from, from === to)
  if (protectedSpan?.to === from && !protectedSpan.open) protectedSpan = denNoteSpanAfter(scope.protectedSpans, from)
  if (!intersects(protectedSpan)) protectedSpan = null
  if (protectedSpan) {
    if (protectedSpan.kind !== 'code' || !(protectedSpan.bodyFrom <= from && to <= protectedSpan.bodyTo)) return null
    const name = protectedSpan.inline ? 'C' : protectedSpan.language === 'math' ? 'M' : 'c'
    return { name, language: protectedSpan.language || '', start: protectedSpan.bodyFrom,
      stack: name === 'M' ? denSuiteContextStack(text, protectedSpan.bodyFrom, from) : [] }
  }
  const math = denNoteSpanAfter(scope.math, from, true)
  if (math && math.bodyFrom <= from && to <= math.bodyTo) {
    const stack = denSuiteContextStack(text, math.bodyFrom, from)
    const kind = ['block', 'openBlock'].includes(math.kind) ? 'M' : 'n'
    return { name: stack.some(e => e.kind === 'macro' && DEN_SUITE_TEXT_MACROS.has(e.name)) ? 'T' : kind, math: kind, start: math.bodyFrom, stack }
  }
  const crossing = math?.to === from ? denNoteSpanAfter(scope.math, from) : math
  if (crossing && (crossing.from < to && crossing.to > from || (from === to && crossing.from < from && from < crossing.to))) return null
  return { name: 't', start: 0, stack: [] }
}
function denNoteSnippetAllowed(rule, context, options) {
  if (!context || rule.language && rule.language !== context.language || rule.includedPaths.length && !rule.includedPaths.some(pattern => denSuitePathMatch(pattern, options.path))) return false
  const match = (frame, specs) => frame && specs.some(spec => spec.name === frame.name && (!spec.args || spec.args.includes(frame.arg)))
  const macros = context.stack.filter(e => e.kind === 'macro')
  if (macros.some(e => match(e, rule.excludedMacros)) || context.stack.some(e => e.kind === 'environment' && rule.excludedEnvironments.includes(e.name))) return false
  if (rule.includedMacros.length && !match(macros.at(-1), rule.includedMacros)) return false
  const pred = rule.context
  if (pred && (pred.environment && !context.stack.some(e => e.kind === 'environment' && e.name === pred.environment)
      || pred.macro && macros.at(-1)?.name !== pred.macro || !options.deferLine && (pred.lineStart !== undefined && pred.lineStart !== options.lineStart
      || pred.lineEnd !== undefined && pred.lineEnd !== options.lineEnd))) return false
  if (rule.includedMacros.length) return true
  return !rule.scopes || rule.scopes.includes(context.name) || (['M', 'n'].includes(context.name) && rule.scopes.includes('m'))
}
function denSuiteWordBoundary(rule, text, from, to) {
  const delimiter = ch => !ch || /\s/u.test(ch) || rule.boundary.includes(ch)
  return !rule.word || (delimiter(denSnippetBefore(text, from)) && delimiter(denSnippetAfter(text, to)))
}
function denSuiteHandler(rule, match, text, from, to) {
  switch (rule.handler) {
    case 'identity': return denSuiteIdentity(Number(match[1]))
    case 'knownMacro': return rule.macroPrefixes.has(match[0]) ? match[0] : null
    case 'spaceAfterMacro': return rule.macroPrefixes.has(match[0]) ? null : match[0].slice(0, -1) + ' ' + match[0].at(-1)
    case 'letterSubscript': {
      const [, slash, name, digit] = match
      if (!slash) return `${name}_{${digit}}`
      const isGreek = denSuiteVariableWords(rule.variables['${GREEK}'])?.includes(name)
      return isGreek ? `${slash}${name}_{${digit}}` : `${slash}${name} ${digit}`
    }
    case 'display': {
      const start = text.lastIndexOf('\n', from - 1) + 1
      const next = text.indexOf('\n', to)
      const tail = text.slice(to, next < 0 ? text.length : next)
      const before = text.slice(start, from)
      if (tail.trim() || /^\s*(?:#{1,6}\s|[-*_]{3,}\s|\||<)/u.test(before)) return null
      if (!before.trim()) return '$$\n$0\n$$'
      const quote = /^\s*(?:>\s*)+/u.exec(before)?.[0] ?? ''
      const list = /^\s*(?:[-+*]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/u.exec(before.slice(quote.length))
      if (list) return '\n' + quote + '$$\n' + quote + '$0\n' + quote + '$$'
      if (quote && !before.slice(quote.length).trim()) return '$$\n' + quote + '$0\n' + quote + '$$'
      return '\n' + quote + '$$\n' + quote + '$0\n' + quote + '$$'
    }
    default: return null
  }
}
function denSuiteDefaultMode(rule, mode, key) {
  if (rule.visual) return false
  if (mode === 'key') return !!rule.triggerKey && rule.triggerKey.toLowerCase() === key?.toLowerCase()
  return mode === 'auto' ? rule.auto : !rule.triggerKey && !rule.auto
}
export function denNoteSnippetAt(text, cursor, scope, { rules, mode = 'manual', path, key } = {}) {
  if (Array.isArray(rules) && !rules.length) return null
  scope ??= denNoteScan(text)
  const context = denNoteSnippetContext(text, cursor, cursor, scope)
  if (!context) return null
  const { start: lineStart, end: lineEnd } = denNoteLinesAt(text, cursor)
  const start = Math.max(context.start, lineStart - 1, cursor - DEN_SNIPPET_WINDOW)
  const lookback = text.slice(start, cursor)
  const after = text.slice(cursor, Math.min(lineEnd, cursor + DEN_SNIPPET_WINDOW))
  const activeRules = Array.isArray(rules) ? rules : denDefaultNoteSnippets()
  for (const rule of activeRules) {
    if (!denSuiteDefaultMode(rule, mode, key) || !denNoteSnippetAllowed(rule, context, { path, deferLine: true })) continue
    let match = null, from, to = cursor
    if (mode === 'key' && rule.auto) from = cursor
    else if (rule.test) {
      for (let at = 0; at < lookback.length;) {
        const possible = rule.test(lookback, at)
        if (possible?.[0] && possible.index === at) { match = possible; from = start + at; break }
        at += lookback.codePointAt(at) > 0xFFFF ? 2 : 1
      }
      if (from === undefined) continue
    } else {
      if (!lookback.endsWith(rule.trigger)) continue
      from = cursor - rule.trigger.length
      match = [rule.trigger, rule.trigger]
    }
    if (rule.afterPattern) {
      const length = rule.afterTest ? rule.afterTest(after) : after.startsWith(rule.afterPattern) ? rule.afterPattern.length : 0
      if (!length) continue
      to += length
    }
    const target = denNoteSnippetContext(text, from, to, scope)
    if (target?.name !== context.name || !denSuiteWordBoundary(rule, text, from, to)
      || !denNoteSnippetAllowed(rule, context, { path, lineStart: !text.slice(lineStart, from).trim(), lineEnd: !text.slice(to, lineEnd).trim() })) continue
    // A stock auto-trigger must not eat a personal manual trigger, or the
    // first part of a longer personal trigger, before it can be completed.
    if (rule.stock && rule.preferCustom && mode === 'auto' && activeRules.some(custom => {
      if (custom.stock || custom.visual || !denNoteSnippetAllowed(custom, context, { path, deferLine: true })) return false
      if (!custom.trigger) return !custom.auto && custom.raw === rule.raw && denSuiteWordBoundary(custom, text, from, to)
      const available = Math.min(lookback.length, custom.trigger.length)
      for (let length = Math.max(1, cursor - from); length <= available; length++) {
        if (length === custom.trigger.length && custom.auto) continue // An auto match was already attempted above.
        const at = cursor - length, partial = lookback.slice(-length)
        if (custom.trigger.startsWith(partial) && denSuiteWordBoundary(custom, text, at, to) &&
          denNoteSnippetAllowed(custom, context, { path, lineStart: !text.slice(lineStart, at).trim(), lineEnd: !text.slice(to, lineEnd).trim() })) return true
      }
      return false
    })) continue
    let parts = rule.parts
    if (rule.handler) {
      // Dynamic defaults have deliberately fixed audited behavior and no editor API.
      if (rule.test && !match) continue
      const result = denSuiteHandler(rule, match, text, from, cursor)
      if (result === null) continue
      parts = rule.handler === 'display' ? denReadSnippetReplacement(result) : [{ text: result }]
    }
    const content = denNoteSnippetContent(rule, parts, match, context)
    if (content) return { from, to, ...content, ...(rule.skipUndo ? { skipUndo: true } : {}), ruleId: rule.id }
  }
  return null
}

export function denNoteVisualSnippet(text, from, to, key, scope, rules, { path, keyBinding = false } = {}) {
  if (from >= to || to - from > DEN_SNIPPET_SELECTION_LIMIT || Array.isArray(rules) && !rules.length) return null
  const context = denNoteSnippetContext(text, from, to, scope ?? denNoteScan(text))
  if (!context) return null
  const rule = (Array.isArray(rules) ? rules : denDefaultNoteSnippets()).find(rule => rule.visual && (keyBinding ? rule.triggerKey && rule.triggerKey.toLowerCase() === key?.toLowerCase() : rule.trigger === key) &&
    denNoteSnippetAllowed(rule, context, { path }) && denSuiteWordBoundary(rule, text, from, to))
  if (!rule) return null
  const original = text.slice(from, to)
  const parsed = original.replace(/\n[ \t]*(?:> ?)+/gu, '\n')
  const content = denNoteSnippetContent(rule, rule.parts, null, context, { original, parsed })
  if (!content) return null
  if (!content.fields.length) content.fields = [[{ from: 0, to: content.text.length }]]
  return { from, to, ...content, ruleId: rule.id }
}

function denNoteLinesAt(text, at) {
  const start = at > 0 ? text.lastIndexOf('\n', at - 1) + 1 : 0
  const newline = text.indexOf('\n', at)
  return { start, end: newline < 0 ? text.length : newline }
}

// Parsing an ordinary inserted character does not need to rescan the whole
// document. The cached scan carries surrounding multiline syntax, and the
// changed line is retokenized so adjacent `$`/code/link punctuation still works.
// Delimiter edits that can change a multiline block use the exact scanner.
function denNoteLocalTyping(text, at, entered, scope) {
  if (!scope) return null
  const { start, end } = denNoteLinesAt(text, at)
  const before = text.slice(start, at), after = text.slice(at, end), line = before + entered + after
  const oldLine = text.slice(start, end)
  const math = denNoteSpanAfter(scope.math, start, true)
  const protectedSpan = denNoteSpanAfter(scope.protectedSpans, start, true)
  const multi = [math, protectedSpan].find(span => span && span.from <= end && span.to >= start &&
    (span.from < start || span.to > end || span.kind === 'openBlock' || span.open && ['code', 'yaml'].includes(span.kind)))
  const result = { math: [], protectedSpans: [] }
  if (multi) {
    // yaml/code/math delimiters are ASCII punctuation. In the interior of an
    // existing multiline span, letters/digits/space cannot open or close it.
    if (multi.from >= start || multi.to <= end && !multi.open && multi.kind !== 'openBlock'
      || !/^[\p{L}\p{N}\p{M} \u3000]$/u.test(entered)) return null
    const origin = Math.max(0, Math.min(start - 1, at - 8192))
    const placed = { ...multi }
    for (const key of ['from', 'to', 'bodyFrom', 'bodyTo']) if (Number.isInteger(multi[key])) {
      const offset = multi[key]
      placed[key] = offset - origin + (offset > at || offset === at && ['to', 'bodyTo'].includes(key) ? entered.length : 0)
    }
    if (multi.kind === 'block' || multi.kind === 'openBlock') result.math.push(placed)
    else result.protectedSpans.push(placed)
    return { text: text.slice(origin, start) + line, origin, scan: result }
  }
  const opens = value => denNoteMathTrigger.test(value) || /^ {0,3}(?:`{3,}|~{3,})/u.test(value) || start === 0 && /^---[ \t]*$/u.test(value)
  if (opens(oldLine) || opens(line)) return null
  const origin = start > 0 ? start - 1 : 0
  const base = start - origin
  let indentedCode = false
  if (/^(?: {4}|\t)/u.test(line)) {
    const previousLineStart = origin > 0 ? text.lastIndexOf('\n', origin - 1) + 1 : 0
    const prior = text.slice(previousLineStart, origin)
    const priorClosed = [denNoteSpanAfter(scope.math, origin, true), denNoteSpanAfter(scope.protectedSpans, origin, true)]
      .some(span => span?.to === origin && (span.kind === 'yaml' || span.kind === 'block' || span.kind === 'code' && !span.inline && span.bodyFrom !== undefined))
    indentedCode = !prior.trim() || priorClosed || denNoteMathTrigger.test(prior)
    // Consecutive indented code lines keep the blank state in the scanner.
    const prevCode = denNoteSpanAfter(scope.protectedSpans, previousLineStart, true)
    if (prevCode?.kind === 'code' && prevCode.to === origin) indentedCode = true
  }
  if (indentedCode) result.protectedSpans.push(denNoteTextToken('code', base, base + line.length))
  else denNoteInline(line, base, result.math, result.protectedSpans)
  return { text: text.slice(origin, start) + line, origin, scan: result }
}

export function denNoteTypedSnippet(text, from, to, entered, rules, scope, { path } = {}) {
  if (typeof entered !== 'string' || !entered || entered.length > 2 || Array.from(entered).length !== 1 || /[\r\n\u0000-\u001f]/u.test(entered)
    || !Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < from || to > text.length
    || Array.isArray(rules) && !rules.length) return null
  if (from !== to) return denNoteVisualSnippet(text, from, to, entered, scope ?? denNoteScan(text), rules, { path })
  if (Array.isArray(rules) && !rules.some(rule => rule.auto && !rule.visual)) return null
  let local = denNoteLocalTyping(text, from, entered, scope)
  if (!local) {
    const candidate = text.slice(0, from) + entered + text.slice(from)
    local = { text: candidate, origin: 0, scan: denNoteScan(candidate) }
  }
  const plan = denNoteSnippetAt(local.text, from - local.origin + entered.length, local.scan, { rules, mode: 'auto', path })
  return plan && plan.from + local.origin <= from ? { ...plan, from: plan.from + local.origin, to: plan.to + local.origin - entered.length } : null
}

/** A passive Tab-out only at the end of a complete single-line formula. */
export function denNoteMathTabOut(position, scope) {
  const math = scope.math.find(span => span.kind === 'inline' && span.bodyTo === position)
  return math?.to ?? null
}
