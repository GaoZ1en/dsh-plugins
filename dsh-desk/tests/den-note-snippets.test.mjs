import test from 'node:test'
import assert from 'node:assert/strict'
import { denCompileNoteSnippets, denDefaultNoteSnippets, denNoteMathTabOut, denNoteScan, denNoteSnippetAt, denNoteTypedSnippet, denNoteVisualSnippet } from '../src/den-note-engine.mjs'

const compile = source => {
  const result = denCompileNoteSnippets(source)
  assert.equal(result.error, null, JSON.stringify(result.error))
  return result.rules
}
function edit(doc, plan) {
  assert.ok(plan)
  const { from, to, text, fields } = plan
  assert.ok(Number.isInteger(from) && Number.isInteger(to) && 0 <= from && from <= to && to <= doc.length)
  for (const group of fields) for (const range of group) {
    assert.ok(Number.isInteger(range.from) && Number.isInteger(range.to) && 0 <= range.from && range.from <= range.to && range.to <= text.length)
  }
  return {
    text: doc.slice(0, from) + text + doc.slice(to),
    selected: (fields[0] ?? [{ from: text.length, to: text.length }]).map(({ from, to }) => text.slice(from, to)),
  }
}
const manual = (text, cursor, rules) => denNoteSnippetAt(text, cursor, denNoteScan(text), { rules })

test('compiler accepts quiet data declarations with comments, trailing commas and priorities', () => {
  const rules = compile(String.raw`[
    // author notes
    {trigger: 'frac', replacement: '\\tfrac{${'${0:num}'}}{${'${1:den}'}}$2', options: 'm', description: 'Math', },
    {'trigger': 'frac', 'replacement': 'priority', options: 'n', priority: 10},
    {trigger: 'it', replacement: '*$0*', options: 'tw'},
  ];`)
  assert.ok(Object.isFrozen(rules) && Object.isFrozen(rules[0].parts[0]))
  assert.deepEqual(edit('$frac$', manual('$frac$', 5, rules)), { text: '$priority$', selected: [''] })
  assert.deepEqual(edit('$$\nfrac\n$$', manual('$$\nfrac\n$$', 7, rules)), { text: '$$\n\\tfrac{num}{den}\n$$', selected: ['num'] })
  assert.equal(manual('split', 5, rules), null)
  assert.equal(manual('items', 2, rules), null)
  assert.deepEqual(edit('it,', manual('it,', 2, rules)), { text: '**,', selected: [''] })
  const lower = compile(`[{trigger:'par', replacement:'no', options:'m', priority:-1}]`)
  assert.equal(edit('$par$', manual('$par$', 4, lower)).text, '$\\frac{ \\partial y }{ \\partial x }$')
})

test('Regex suffix captures match literal or r rules, and single-char auto keeps the original range', () => {
  const rules = compile(String.raw`[
    {trigger: /([A-Za-z])(\d)/, replacement: '[[0]]_{[[1]]}$0', options: 'mA'},
    {trigger: 'h(ello)', replacement: '[[0]]$0', flags: 'i', options: 'tr'}
  ]`)
  assert.equal(manual('$x2$', 3, rules), null)
  assert.deepEqual(edit('$x$', denNoteTypedSnippet('$x$', 2, 2, '2', rules)), { text: '$x_{2}$', selected: [''] })
  assert.deepEqual(edit('HELLO', manual('HELLO', 5, rules)), { text: 'ELLO', selected: [''] })
  assert.equal(denNoteTypedSnippet('$x$', 2, 2, '12', rules), null)
  assert.equal(denNoteTypedSnippet('x', 1, 1, '2', rules), null)
})

test('selection wraps in the exact scope; literal input cannot become a snippet field', () => {
  const rules = compile(String.raw`[
    {trigger: 'B', replacement: '\\underbrace{${'${VISUAL}'}}_{${'${0:note}'}}$1', options: 'mv'},
    {trigger: 'l', replacement: '\\left\\{ ${'${0:{x}}'} \\right\\}', options: 'm'},
  ]`)
  const source = '$a+#{literal}+b$'
  const plan = denNoteTypedSnippet(source, 1, source.length - 1, 'B', rules)
  assert.deepEqual(edit(source, plan), { text: '$\\underbrace{a+#{literal}+b}_{note}$', selected: ['note'] })
  assert.equal(denNoteTypedSnippet(source, 0, 4, 'B', rules), null)
  assert.equal(denNoteTypedSnippet('a+b', 0, 3, 'B', rules), null)
  assert.deepEqual(edit('$l$', manual('$l$', 2, rules)), { text: '$\\left\\{ {x} \\right\\}$', selected: ['{x}'] })
})

test('refuses executable snippets and problematic regex atom/group combinations', () => {
  for (const text of [
    `[{trigger:'x', replacement: () => 'x'}]`, `[{trigger: new RegExp('x'), replacement:'x'}]`,
    `[{trigger:'x', replacement: \`literal\`}]`, `[{trigger:'x', replacement:'x', context:'mapper'}]`, `[]; foo()`,
    `[{trigger:'x', replacement:'x', replacement:'y'}]`, `[{trigger:'x', replacement:'x', options:'q'}]`,
    String.raw`[{trigger: /(a+)+/, replacement: 'x'}]`, String.raw`[{trigger: /a+a+b/, replacement: 'x'}]`,
    String.raw`[{trigger: /a?(ab|c)d?/, replacement: 'x'}]`, String.raw`[{trigger: /(a|aa){16}/, replacement: 'x'}]`,
    String.raw`[{trigger: /(a)\1/, replacement: 'x'}]`, String.raw`[{trigger: /(?<=a)x/, replacement: 'x'}]`,
    String.raw`[{trigger: /a/g, replacement: 'x'}]`, String.raw`[{trigger: /a*/, replacement: 'x'}]`,
  ]) {
    const result = denCompileNoteSnippets(text)
    assert.ok(result.error, text)
    assert.deepEqual(result.rules, [])
  }
  assert.deepEqual(compile('\n/* empty */ export default {defaults:false,rules:[]}'), [])
  assert.ok(denCompileNoteSnippets(' '.repeat(131073)).error)
})

test('text snippets leave YAML, code, wiki destinations and math untouched', () => {
  const rules = compile(`{defaults:false,rules:[{trigger:'xx', replacement:'y', options:'tA'}]}`)
  for (const [text, pos] of [['---\ntitle: x\n---', 12], ['`x`', 2], ['[[x]]', 3], ['[a](x)', 5], ['$x$', 2]]) {
    assert.equal(denNoteTypedSnippet(text, pos, pos, 'x', rules), null, text)
  }
  assert.deepEqual(edit('start x', denNoteTypedSnippet('start x', 7, 7, 'x', rules)), { text: 'start y', selected: [''] })
  const scan = denNoteScan('a $x$ $yy')
  assert.equal(denNoteMathTabOut(4, scan), 5)
  assert.equal(denNoteMathTabOut(3, scan), null)
  assert.equal(denNoteMathTabOut(9, scan), null)
})

const typeAt = (fixture, rules, opts) => {
  const at = fixture.indexOf('▮'), ch = fixture[at + 1]
  const src = fixture.slice(0, at) + fixture.slice(at + 2)
  const plan = denNoteTypedSnippet(src, at, at, ch, rules, undefined, opts)
  return plan ? edit(src, plan) : null
}

test('pinned 1.14.5 catalogue retains all active rows and deterministic math defaults', () => {
  assert.equal(denDefaultNoteSnippets().length, 199)
  assert.deepEqual(typeAt('m▮k'), { text: '${}{}$', selected: [''] })
  assert.deepEqual(typeAt('d▮m'), { text: '$$\n\n$$', selected: [''] })
  assert.deepEqual(typeAt('Prose d▮m'), { text: 'Prose \n$$\n\n$$', selected: [''] })
  assert.deepEqual(typeAt('- item d▮m'), { text: '- item \n$$\n\n$$', selected: [''] })
  assert.equal(typeAt('# d▮m'), null)
  assert.equal(typeAt('d▮m followed by text'), null)
  for (const [source, expected] of [
    ['$@▮l$', '$\\lambda$'], ['$x▮2$', '$x_{2}$'], ['$\\alpha▮3$', '$\\alpha_{3}$'], ['$\\leq▮3$', '$\\leq 3$'],
    ['$x_{3}▮4$', '$x_{34}$'], ['$x▮sr$', '$x^{2}$'], ['$pma▮t$', '$\\begin{pmatrix}\\end{pmatrix}$'],
    ['$$\npma▮t\n$$', '$$\n\\begin{pmatrix}\n\n\\end{pmatrix}\n$$'], ['$\\to▮x$', '$\\to x$'],
    ['$iden▮2$', '$\\begin{pmatrix}\n1 & 0 \\\\\n0 & 1\n\\end{pmatrix}$'], ['$/▮/$', '$\\frac{}{}$'],
  ]) {
    // Trigger a single final character; the selected marker may appear before the
    // prior text fixture variant when the whole word in the tests is emphasized.
    const fixture = source === '$x▮sr$' ? '$xs▮r$' : source
    assert.equal(typeAt(fixture)?.text, expected, fixture)
  }
  assert.equal(typeAt('$\\ce{H▮2}$'), null)
  assert.equal(typeAt('$\\ce{H-▮>}$'), null)
  const macro = denNoteTypedSnippet('$\\to$', 4, 4, 'p')
  assert.equal(macro.skipUndo, true)
  assert.equal(macro.text, '\\top')
  const visual = denNoteVisualSnippet('$a+b$', 1, 4, 'U')
  assert.deepEqual(edit('$a+b$', visual), { text: '$\\underbrace{ a+b }_{  }$', selected: [''] })
})

test('profiles disable or override pinned rows and use configurable variables', () => {
  const { rules, variables, error } = denCompileNoteSnippets(String.raw`export default {
    disabled: ['mk', '@l'],
    variables: {GREEK:'(?:alpha|lambda)', MARK:'(?:one|two)'},
    rules: [
      {id:'suite-11', trigger:'gx', replacement:'chosen', options:'mA'},
      {trigger:'(${ '${MARK}' })ff', replacement:'[[0]]', options:'trA'},
    ],
  };`)
  assert.equal(error, null)
  assert.equal(variables['${GREEK}'], '(?:alpha|lambda)')
  assert.equal(typeAt('m▮k', rules), null)
  assert.equal(typeAt('$@▮l$', rules), null)
  assert.equal(typeAt('$g▮x$', rules).text, '$chosen$')
  assert.equal(typeAt('twof▮f', rules).text, 'two')
})

test('rules honor text macros, inline and fenced code, languages, path globs, priorities and dedicated keys', () => {
  const rules = compile(String.raw`{defaults:false,rules:[
    {trigger:'go', replacement:'plain', options:'tA'},
    {trigger:'go', replacement:'math text', options:'TA'},
    {trigger:'go', replacement:'fenced', options:'cA', language:'js'},
    {trigger:'go', replacement:'inline code', options:'CA'},
    {trigger:'go', replacement:'macro argument', options:'mA', includedMacros:['tag:2'], priority:5},
    {trigger:'go', replacement:'math', options:'mA', excludedEnvironments:['align'], includedPaths:['Notes/**/*.md']},
    {trigger:'k', replacement:'key', options:'t', triggerKey:'Ctrl-k'},
    {trigger:'tail', replacement:'short', options:'t'},
    {trigger:'longtail', replacement:'long', options:'t'},
  ]}`)
  assert.equal(typeAt('g▮o', rules).text, 'plain')
  assert.equal(typeAt('$\\text{g▮o}$', rules).text, '$\\text{math text}$')
  assert.equal(typeAt('```js\ng▮o\n```', rules).text, '```js\nfenced\n```')
  assert.equal(typeAt('```ts\ng▮o\n```', rules), null)
  assert.equal(typeAt('`g▮o`', rules).text, '`inline code`')
  assert.equal(typeAt('$\\tag{a}{g▮o}$', rules).text, '$\\tag{a}{macro argument}$')
  assert.equal(typeAt('$g▮o$', rules, { path: 'Notes/Study/a.md' }).text, '$math$')
  assert.equal(typeAt('$g▮o$', rules, { path: 'other/a.md' }), null)
  assert.equal(typeAt('$$\n\\begin{align}g▮o\\end{align}\n$$', rules, { path: 'Notes/a.md' }), null)
  assert.equal(manual('k', 1, rules), null)
  assert.equal(denNoteSnippetAt('k', 1, undefined, { rules, mode: 'key', key: 'Ctrl-k' }).text, 'key')
  assert.equal(manual('longtail', 8, rules).text, 'long')
})

test('triggerAfter consumes only the matching suffix, visual stops preserve the new selection', () => {
  const rules = compile(`{defaults:false,rules:[
    {trigger:'left', triggerAfter:'right', replacement:'[[0]]', options:'tA'},
    {trigger:/go/, triggerAfter:/next\\d/, replacement:'done', options:'tA'},
    {trigger:'ls', replacement:'start', options:'tA', context:{lineStart:true}},
  ]}`)
  assert.equal(typeAt('lef▮tright again', rules).text, 'left again')
  assert.equal(typeAt('g▮onext4 again', rules).text, 'done again')
  assert.equal(typeAt('g▮onext5 again', rules).text, 'done again')
  assert.equal(typeAt('g▮o elsewhere', rules), null)
  assert.equal(typeAt('l▮s', rules).text, 'start')
  assert.equal(typeAt('a l▮s', rules), null)
  assert.deepEqual(edit('$a+b$', denNoteVisualSnippet('$a+b$', 1, 4, 'C')), { text: '$\\cancel{ a+b }$', selected: ['\\cancel{ a+b }'] })
})

test('replacement-only overrides reuse the fixed stock trigger and capture rules without trusting a supplied regex', () => {
  const profile = row => denCompileNoteSnippets(JSON.stringify({ rules: [row] }))
  const ok = profile({ id: 'suite-71', replacement: '[[1]]^{[[2]]}' })
  assert.equal(ok.error, null)
  const source = '$x2$', at = 3
  const expanded = denNoteSnippetAt(source, at, denNoteScan(source), { rules: ok.rules, mode: 'auto' })
  assert.equal(expanded.ruleId, 'suite-71')
  assert.equal(expanded.text, 'x^{2}')
  assert.notEqual(denNoteSnippetAt('$\\pu{x2}$', 7, undefined, { rules: ok.rules, mode: 'auto' })?.ruleId, 'suite-71')
  assert.match(profile({ id: 'suite-71', trigger: { pattern: '(a+)+', flags: '' }, replacement: 'bad' }).error.message, /potentially expensive/u)
  assert.match(profile({ id: 'suite-71', replacement: 'bad', options: 't' }).error.message, /cannot change/u)
  assert.ok(profile({ id: 'unknown', replacement: 'bad' }).error)
  assert.equal(profile({ id: 'suite-3', replacement: 'manual replacement' }).rules.find(row => row.id === 'suite-3').handler, undefined)
})
