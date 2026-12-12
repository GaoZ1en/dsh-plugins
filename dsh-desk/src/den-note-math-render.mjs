// KaTeX counts automatic tags with CSS counters, which depend on which
// formula widgets are mounted. Plan equation tags over the complete scan
// before building any widget. All transformations are render-only.

const DEN_NOTE_AMS_ENV = Object.freeze({
  equation: { output: 'equation*', numbering: 'single' },
  align: { output: 'align*', numbering: 'rows' },
  alignat: { output: 'alignat*', numbering: 'rows', argument: true },
  gather: { output: 'gather*', numbering: 'rows' },
  // KaTeX has no flalign or multline. Preserve content, tags and row count
  // using the closest available display environments.
  flalign: { output: 'align*', numbering: 'rows' },
  multline: { output: 'gather*', numbering: 'last' },
})
const DEN_NOTE_LABEL = /^[^\s{}\\%#\u0000-\u001f\u007f]+$/u

function denMathSkip(text, at) {
  while (at < text.length) {
    if (/\s/u.test(text[at])) { at++; continue }
    if (text[at] !== '%') break
    const line = text.indexOf('\n', at + 1)
    at = line < 0 ? text.length : line + 1
  }
  return at
}

function denMathControl(text, from) {
  let to = from + 1
  if (/[A-Za-z@]/u.test(text[to] ?? '')) {
    while (/[A-Za-z@]/u.test(text[to] ?? '')) to++
  } else if (to < text.length) to++
  return { name: text.slice(from + 1, to), from, to }
}

function denMathArgument(text, at, open = '{', close = '}') {
  const from = denMathSkip(text, at)
  if (text[from] !== open) return null
  let depth = 1, groups = 0
  for (let i = from + 1; i < text.length;) {
    if (text[i] === '\\') { i = denMathControl(text, i).to; continue }
    if (text[i] === '%') { i = denMathSkip(text, i); continue }
    const char = text[i++]
    if (open !== '{' && char === '{') groups++
    else if (open !== '{' && char === '}') groups = Math.max(0, groups - 1)
    else if (!groups && char === open) depth++
    else if (!groups && char === close && --depth === 0) return { from, to: i, value: text.slice(from + 1, i - 1) }
  }
  return null
}

function denMathEnvironment(text, command) {
  if (command.name !== 'begin' && command.name !== 'end') return null
  const group = denMathArgument(text, command.to)
  return group && /^[A-Za-z]+\*?$/u.test(group.value) ? { ...group, from: command.from, name: group.value } : null
}

function denMathPatch(text, patches, deferred = false) {
  if (!patches.length) return text
  const parts = []
  let at = 0
  // Zero-length inserts come before replacements at the same offset.
  for (const item of patches.sort((a, b) => a.from - b.from || a.to - b.to)) {
    if (item.from < at) continue
    parts.push(text.slice(at, item.from))
    if (Array.isArray(item.text)) parts.push(...item.text)
    else parts.push(item.text)
    at = item.to
  }
  parts.push(text.slice(at))
  return deferred ? parts : parts.join('')
}

export function denNoteMathEqual(a, b) {
  return a === b || Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((value, i) => value === b[i])
}

function denMathAnalyze(text, isBlock) {
  const first = denMathSkip(text, 0)
  const root = isBlock && text[first] === '\\' ? denMathEnvironment(text, denMathControl(text, first)) : null
  const config = root && Object.hasOwn(DEN_NOTE_AMS_ENV, root.name.replace(/\*$/u, ''))
    ? DEN_NOTE_AMS_ENV[root.name.replace(/\*$/u, '')] : null
  const arg = config?.argument ? denMathArgument(text, root.to) : null
  const start = config ? (arg?.to ?? root.to) : 0
  const numbered = Boolean(config && !root.name.endsWith('*'))
  const split = config?.numbering === 'rows' || config?.numbering === 'last'
  const stack = []
  const patches = []
  const refs = []
  const rows = []
  const makeRow = from => ({ from, labels: [], metadata: [] })
  let row = makeRow(start), groups = 0, end = null
  const finish = to => {
    row.to = to
    const visible = denMathPatch(text.slice(row.from, to), row.metadata.map(m => ({ from: m.from - row.from, to: m.to - row.from, text: '' })))
    row.visible = denMathSkip(visible, 0) < visible.length
    rows.push(row)
  }
  for (let at = start; at < text.length;) {
    const char = text[at]
    if (char === '%') { at = denMathSkip(text, at); continue }
    if (char === '{') { groups++; at++; continue }
    if (char === '}') { groups = Math.max(0, groups - 1); at++; continue }
    if (char !== '\\') { at++; continue }
    const command = denMathControl(text, at)
    at = command.to
    // References can be inside other TeX groups, e.g. \text{see \eqref{a}}.
    if (command.name === 'ref' || command.name === 'eqref') {
      const group = denMathArgument(text, at)
      if (group && DEN_NOTE_LABEL.test(group.value)) {
        refs.push({ from: command.from, to: group.to, label: group.value, wrapped: command.name === 'eqref' })
        at = group.to
        continue
      }
    }
    if (groups || !isBlock) continue
    const env = denMathEnvironment(text, command)
    if (env) {
      if (command.name === 'begin') stack.push(env.name)
      else if (stack.at(-1) === env.name) stack.pop()
      else if (config && !stack.length && root.name === env.name) { end = env; finish(command.from) }
      at = env.to
      continue
    }
    if (stack.length) {
      // A label inside split/aligned/gathered still names the outer row.
      // Ignore labels inside matrices, arrays or unrelated nested contexts.
      if (config && command.name === 'label' && stack.every(name => ['split', 'aligned', 'alignedat', 'gathered'].includes(name))) {
        const group = denMathArgument(text, at)
        if (group && DEN_NOTE_LABEL.test(group.value)) {
          row.labels.push(group.value)
          patches.push({ from: command.from, to: group.to, text: '' })
          at = group.to
        }
      }
      continue
    }
    if (end) {
      if (command.name === 'label') {
        const group = denMathArgument(text, at)
        if (group && DEN_NOTE_LABEL.test(group.value)) {
          rows.at(-1).labels.push(group.value)
          patches.push({ from: command.from, to: group.to, text: '' })
          at = group.to
        }
      }
      continue
    }
    if (split && (command.name === '\\' || command.name === 'cr')) {
      finish(command.from)
      // Keep vertical spacing such as \\[0.5em] as part of the separator.
      // KaTeX does not accept AMS's starred (no-break) suffix.
      if (command.name === '\\' && text[at] === '*') {
        patches.push({ from: at, to: at + 1, text: '' })
        at++
      }
      at = denMathArgument(text, at, '[', ']')?.to ?? at
      row = makeRow(at)
      continue
    }
    let item
    if (command.name === 'tag' || command.name === 'label') {
      const option = command.name === 'tag' ? denMathSkip(text, at) : at
      const starred = command.name === 'tag' && text[option] === '*'
      const group = denMathArgument(text, option + Number(starred))
      if (!group) continue
      at = group.to
      item = { from: command.from, to: group.to, text: '' }
      if (command.name === 'tag') {
        row.tag = { text: group.value, starred }
        // Keep the authored tag expression verbatim, including any references.
      } else {
        patches.push(item)
        if (DEN_NOTE_LABEL.test(group.value)) row.labels.push(group.value)
      }
    } else if (command.name === 'notag' || command.name === 'nonumber') {
      row.suppressed = true
      item = { from: command.from, to: command.to, text: '' }
      if (config) patches.push(item)
    }
    if (item) row.metadata.push(item)
  }
  if (!end) finish(text.length)
  if (config && end) {
    patches.push({ from: root.from, to: root.to, text: `\\begin{${config.output}}` },
      { from: end.from, to: end.to, text: `\\end{${config.output}}` })
    const last = rows.findLastIndex(item => item.visible || item.tag)
    for (const [i, item] of rows.entries()) {
      item.automatic = numbered && item.visible && !item.suppressed && !item.tag && (config.numbering !== 'last' || i === last)
    }
  }
  return { refs, patches, rows }
}

/** Return widget TeX keyed by the scanner's token.from. Do not filter the scan
 * by selection or viewport: the numbers and references are document-local. */
export function denPlanNoteMath(tokens = [], { deferred = false } = {}) {
  const formulas = tokens.filter(token => (token.kind === 'inline' || token.kind === 'block') && typeof token.latex === 'string')
    .sort((a, b) => a.from - b.from)
  const labels = new Map()
  let nextNumber = 0
  const plans = formulas.map(token => {
    const plan = denMathAnalyze(token.latex, token.kind === 'block')
    for (const row of plan.rows) {
      if (row.automatic) {
        row.tag = { text: String(++nextNumber), starred: false }
        plan.patches.push({ from: row.from, to: row.from, text: `\\tag{${row.tag.text}}` })
      }
      if (row.tag) for (const label of row.labels) if (!labels.has(label)) labels.set(label, row.tag.text)
    }
    return { token, ...plan }
  })
  return new Map(plans.map(({ token, refs, patches }) => {
    let shared = false
    for (const { from, to, label, wrapped } of refs) {
      const value = labels.get(label)
      shared ||= value !== undefined
      // tag content is authored TeX, but still compiled by KaTeX under
      // trust:false; do not re-expand through other label plans or read files.
      const text = value === undefined ? `\\text{${wrapped ? '(??)' : '??'}}`
        : wrapped ? ['\\text{(}{', value, '}\\text{)}'] : ['{', value, '}']
      patches.push({ from, to, text })
    }
    return [token.from, denMathPatch(token.latex, patches, deferred && shared)]
  }))
}

export const DEN_NOTE_MATH_CSS = `
.kden-note .kden-note-math{font-size:84%;color:inherit;cursor:text;user-select:none}
.kden-note .kden-note-math-while-editing{cursor:default}
.kden-note .kden-note-math-while-editing[hidden]{display:none}
.kden-note-math-inline{display:inline;vertical-align:baseline}
.kden-note-math-block{display:block;box-sizing:border-box;min-inline-size:0;max-inline-size:100%;margin-block:.55em;overflow-x:auto;overflow-y:hidden;scrollbar-width:thin}
.kden-note .kden-note-math-block>.katex-display{box-sizing:border-box;inline-size:max-content;min-inline-size:100%;overflow:visible;margin:0;padding:.1em .15em}
/* Keep wide equations and their numbers in a single scrollable box. */
.kden-note .kden-note-math-block .katex-html:has(>.katex-tag){display:flex;align-items:baseline;justify-content:center;column-gap:.35em}
.kden-note .kden-note-math-block .katex-html:has(>.katex-tag)::before{content:"";flex:1 1 0}
.kden-note .kden-note-math-block .katex-html>.katex-tag{position:static;flex:1 0 auto;text-align:end}
.kden-note .kden-note-math-block .leqno .katex-html>.katex-tag{order:-1;text-align:start}
`

export function denRenderNoteMath(katex, node, latex, displayMode) {
  // Resolve shared tag parts only for a formula the editor actually paints.
  katex.render(Array.isArray(latex) ? latex.join('') : latex, node, { displayMode, trust: false, maxExpand: 256, maxSize: 12,
    strict: 'ignore', throwOnError: true, output: 'htmlAndMathml' })
}
