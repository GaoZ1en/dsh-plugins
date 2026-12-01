import assert from 'node:assert/strict'
import test from 'node:test'
import { denCompileNoteSnippets, denNoteScan, denNoteSnippetAt, denNoteTypedSnippet } from '../src/den-note-engine.mjs'
import { denImportObsidianLatexSuite, denReadNoteProfile } from '../src/den-note-import.mjs'

const compile = config => denImportObsidianLatexSuite(JSON.stringify(config))
function typed(rules, before, key) {
  return denNoteTypedSnippet(before, before.length, before.length, key, rules, denNoteScan(before))
}

test('Obsidian JSON round trips through the Desk compiler with variables and known math preferences', () => {
  const snippets = String.raw`[// Comments and JS data syntax
    {trigger: 'af', replacement: '\\alpha', options: 'mA'},
    {trigger: /([A-Z])\{([^}]+)\}/, replacement: '[[0]]:[[1]]', options:'rA'},
    {trigger: "\\\\(${ '${LETTERS}' })", replacement: '[[0]]', options: 'mrA'},
  ]`.replace(' })', '})')
  const config = { snippets, snippetVariables: "{ '${LETTERS}': 'alpha|beta', }", mathPreviewPositionIsAbove: false,
    concealEnabled: true, matrixShortcutsEnvNames: 'align, pmatrix, ,cases', taboutClosingSymbols: ['}', ')'],
    wordDelimiters: '-=; \t', snippetsFileLocation: '/unread/personal.md', unknownOption: 'not copied' }
  const result = compile(config)
  assert.equal(result.error, null)
  assert.deepEqual(result.summary, { total: 3, imported: 3, converted: 0, defaults: 199, variables: 1, disabled: false, skipped: [] })
  assert.equal(result.math.concealEnabled, true)
  assert.equal(result.math.mathPreviewPositionIsAbove, false)
  assert.deepEqual(result.math.matrixShortcutsEnvNames, ['align', 'pmatrix', 'cases'])
  assert.deepEqual(result.math.taboutClosingSymbols, ['}', ')'])
  assert.ok(!result.source.includes('unread'))
  assert.ok(!result.source.includes('unknownOption'))
  const parsed = denReadNoteProfile(result.source)
  assert.equal(parsed.error, null)
  assert.equal(parsed.profile.preferCustom, true)
  const { rules, error } = denCompileNoteSnippets(result.source)
  assert.equal(error, null)
  assert.equal(typed(rules, '$a', 'f').text, '\\alpha')
  assert.equal(typed(rules, '$X{abc', '}').text, 'X:abc')
})

test('personal rules win across priority, exact manual overrides, and earlier stock prefixes', () => {
  const result = compile({ snippets: JSON.stringify([
    { trigger: '@a', replacement: 'custom-low-priority', options: 'mA', priority: -1000 },
    { trigger: '@l', replacement: 'custom-manual', options: 'm' },
    { trigger: '->>', replacement: 'custom-longer', options: 'mA' },
    { trigger: '**', replacement: 'custom-text-only', options: 'tA' },
  ]) })
  assert.equal(result.error, null)
  const { rules } = denCompileNoteSnippets(result.source)
  assert.equal(typed(rules, '$@', 'a').text, 'custom-low-priority')
  assert.equal(typed(rules, '$@', 'l'), null)
  assert.equal(denNoteSnippetAt('$@l', 3, denNoteScan('$@l'), { rules }).text, 'custom-manual')
  assert.equal(typed(rules, '$-', '>'), null)
  assert.equal(typed(rules, '$->', '>').text, 'custom-longer')
  assert.ok(typed(rules, '$*', '*')?.text) // The text-only personal rule does not replace the stock math rule.
  assert.equal(typed(rules, '$@', 'b').text, '\\beta') // Ordinary stock triggers remain installed.
})

test('disabled and unsafe profiles do not re-enable stock or evaluate any source', () => {
  const off = compile({ snippets: '[{trigger:"af", replacement:"test", options:"mA"}]', snippetsEnabled: false })
  assert.equal(off.error, null)
  assert.equal(off.summary.disabled, true)
  assert.equal(denCompileNoteSnippets(off.source).rules.length, 0)
  assert.equal(compile({ snippets: '[]', loadSnippetsFromFile: true, snippetsFileLocation: 'not-read' }).error.code, 'external-files')
  const script = '[{ trigger: /cmd/, replacement: () => { globalThis.untouched = false; return "no" }, options: "mA" }]'
  const refused = compile({ snippets: script })
  assert.equal(refused.error.code, 'declaration')
  assert.ok(!JSON.stringify(refused).includes('untouched'))
  assert.equal(globalThis.untouched, undefined)
  const nested = compile({ snippets: '[{trigger:/([a-z]+)+/,options:"rA",replacement:"no"}, {trigger:"okay",replacement:"yes",options:"tA"}]' })
  assert.equal(nested.error, null)
  assert.deepEqual(nested.summary.skipped, [{ index: 1, reason: 'regex' }])
  assert.equal(nested.summary.imported, 1)
})
