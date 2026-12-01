import { denCompileNoteSnippets, denReadNoteDeclarations } from './den-note-engine.mjs'

// Byte-for-byte source of LaTeX Suite's MIT-licensed 1.14.5 stock identity
// callback (upstream src/default_snippets.js). Treat it as quoted data. The
// only translation is to Desk's capped, deterministic identity node.
const DEN_OBSIDIAN_IDENTITY = "(match) => {\n\t\tconst n = match[1];\n\n\t\tlet arr = [];\n\t\tfor (let j = 0; j < n; j++) {\n\t\t\tarr[j] = [];\n\t\t\tfor (let i = 0; i < n; i++) {\n\t\t\t\tarr[j][i] = (i === j) ? 1 : 0;\n\t\t\t}\n\t\t}\n\n\t\tlet output = arr.map(el => el.join(\" & \")).join(\" \\\\\\\\\\n\");\n\t\toutput = `\\\\begin{pmatrix}\\n${output}\\n\\\\end{pmatrix}`;\n\t\treturn output;\n\t}"
const DEN_OBSIDIAN_MAX_BYTES = 256 * 1024
const DEN_OBSIDIAN_MATH_FLAGS = ['autoDelete$', 'autofractionEnabled', 'matrixShortcutsEnabled', 'taboutEnabled', 'taboutExitEquationOnlyOnEOL', 'autoEnlargeBrackets', 'autoEnlargeBracketsSpace', 'colorPairedBracketsEnabled', 'highlightCursorBracketsEnabled', 'highlightDollarEnabled', 'concealEnabled', 'mathPreviewEnabled', 'mathPreviewPositionIsAbove', 'mathPreviewLivePreviewDisplay']
const DEN_OBSIDIAN_MATH_STRINGS = ['autofractionSymbol', 'autofractionBreakingChars']
const DEN_OBSIDIAN_MATH_LISTS = ['matrixShortcutsEnvNames', 'matrixShortcutsMacroNames', 'taboutClosingSymbols', 'autoEnlargeBracketsTriggers']

export function denReadNoteProfile(source) {
  try {
    const parsed = denReadNoteDeclarations(source)
    return { profile: { defaults: true, disabled: [], variables: {}, rules: [], ...parsed }, error: null }
  } catch (error) {
    return { profile: null, error: { message: error.message, ...(Number.isInteger(error.offset) ? { offset: error.offset } : {}) } }
  }
}

export function denImportObsidianLatexSuite(source) {
  let converted = 0
  const skipped = []
  const fail = (code, detail = {}) => ({ source: null, math: null, summary: null, error: { code, ...detail } })
  if (typeof source !== 'string' || source.length > DEN_OBSIDIAN_MAX_BYTES || new TextEncoder().encode(source).length > DEN_OBSIDIAN_MAX_BYTES) return fail('size')
  let data
  try { data = JSON.parse(source.replace(/^\uFEFF/u, '')) } catch { return fail('json') }
  if (!data || typeof data !== 'object' || Array.isArray(data) || typeof data.snippets !== 'string'
    || (data.snippetVariables !== undefined && typeof data.snippetVariables !== 'string')) return fail('profile')
  // File-based configs would require another explicit file choice; never read
  // a filename contained in data.json or import a different source implicitly.
  if (data.loadSnippetsFromFile === true || data.loadSnippetVariablesFromFile === true) return fail('external-files')
  let config, variables
  try {
    variables = denReadNoteDeclarations(data.snippetVariables ?? '', { variablesOnly: true, obsidian: true })
    config = denReadNoteDeclarations(data.snippets, { obsidian: true, replacement(text, offset) {
      // Treat a reviewed public callback as a literal whitelist entry. A
      // modified callback must be authored as declarative nodes instead.
      const normalized = text.slice(offset, offset + DEN_OBSIDIAN_IDENTITY.length + 32)
      if (!normalized.replaceAll('\r\n', '\n').startsWith(DEN_OBSIDIAN_IDENTITY)) return null
      let end = offset, length = 0
      while (length < DEN_OBSIDIAN_IDENTITY.length) { if (text.startsWith('\r\n', end)) end++; end++; length++ }
      converted++
      return { end, value: [{ identity: 0 }] }
    } })
  } catch (error) {
    return fail('declaration', Number.isInteger(error.offset) ? { offset: error.offset } : {})
  }
  const defaults = data.snippetsEnabled !== false && config.defaults !== false
  const base = { defaults, preferCustom: true, variables, rules: [], ...(config.disabled ? { disabled: config.disabled } : {}),
    ...(typeof data.wordDelimiters === 'string' ? { boundary: data.wordDelimiters } : {}),
    ...(typeof data.removeSnippetWhitespace === 'boolean' ? { removeSnippetWhitespace: data.removeSnippetWhitespace } : {}) }
  const active = data.snippetsEnabled === false ? [] : config.rules ?? []
  const baseline = denCompileNoteSnippets(JSON.stringify(base))
  if (baseline.error) return fail('options')
  for (const [index, row] of active.entries()) {
    const own = denCompileNoteSnippets(JSON.stringify({ ...base, defaults: false, rules: [row] }))
    if (!own.error) base.rules.push(row)
    else skipped.push({ index: index + 1, reason: own.error.message.startsWith('Unsupported or potentially expensive regular expression') ? 'regex' : 'rule' })
  }
  if (skipped.length && !base.rules.length) return fail('rules', { skipped })
  const result = JSON.stringify(base, null, 2)
  const compiled = denCompileNoteSnippets(result)
  if (compiled.error) return fail('converted-profile')
  const math = Object.create(null)
  for (const key of DEN_OBSIDIAN_MATH_FLAGS) if (typeof data[key] === 'boolean') {
    math[key === 'mathPreviewLivePreviewDisplay' ? 'mathPreviewBelowEditedBlock' : key] = data[key]
  }
  for (const key of DEN_OBSIDIAN_MATH_STRINGS) if (typeof data[key] === 'string' && data[key].length <= 256 && !/[\u0000\r\n\u007f]/u.test(data[key])) math[key] = data[key]
  for (const key of DEN_OBSIDIAN_MATH_LISTS) {
    const value = typeof data[key] === 'string' ? data[key].split(',').map(part => part.trim()).filter(Boolean) : data[key]
    if (Array.isArray(value) && value.length <= 64 && value.every(part => typeof part === 'string' && part.length <= 80 && !/[\u0000\r\n\u007f]/u.test(part))) math[key] = value.slice()
  }
  return { source: result, math, error: null, summary: { total: config.rules?.length ?? 0, imported: base.rules.length,
    converted: data.snippetsEnabled === false ? 0 : converted, defaults: compiled.rules.filter(row => row.stock).length,
    variables: Object.keys(variables).length, disabled: data.snippetsEnabled === false, skipped } }
}
