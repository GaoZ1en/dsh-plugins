import assert from 'node:assert/strict'
import test from 'node:test'
import editor from '../src/vendor/note/editor.cjs'
import { createDenNoteMarkdown, denMdEmbedInfo, denMdMathTables, denMdProject, denMdSafeLink, denMdStructure } from '../src/den-note-markdown.mjs'
import { denNoteScan } from '../src/den-note-engine.mjs'
import { denPlanNoteMath } from '../src/den-note-math-render.mjs'

function parse(doc, options) {
  const adapter = createDenNoteMarkdown(editor, options)
  const state = editor.EditorState.create({ doc, extensions: [editor.markdown({ extensions: [editor.GFM, ...adapter.languageExtensions] }), ...adapter.extensions] })
  const full = editor.ensureSyntaxTree(state, state.doc.length, 200)
  assert.ok(full)
  return { state, adapter, model: denMdStructure(state, full) }
}

const replaced = (state, rules) => rules.filter(x => x.kind === 'replace').map(({ from, to, widget }) => [state.doc.sliceString(from, to), widget?.type])

test('list prefix and hanging depth stay aligned across true parsed list continuations', () => {
  const doc = '3) parent one\n   wrapped parent\n   - [x] child\n     wrapped child\n     1. inner\n\n       end paragraph\n\nordinary *text*'
  const { state, model } = parse(doc)
  const rules = denMdProject(model)
  assert.ok(rules.some(x => x.from === state.doc.line(1).from && x.className?.includes('kden-md-list-start') && x.style.includes('--kden-md-depth:0')))
  assert.ok(rules.some(x => x.from === state.doc.line(2).from && x.className?.endsWith('kden-md-list') && x.style.includes('--kden-md-depth:0')))
  assert.ok(rules.some(x => x.from === state.doc.line(3).from && x.className?.includes('kden-md-task-checked') && x.style.includes('--kden-md-depth:1')))
  assert.ok(rules.some(x => x.from === state.doc.line(4).from && x.className?.endsWith('kden-md-list') && x.style.includes('--kden-md-depth:1')))
  assert.ok(rules.some(x => x.from === state.doc.line(5).from && x.style?.includes('--kden-md-depth:2')))
  assert.ok(replaced(state, rules).some(([raw, type]) => raw === '3) ' && type === 'list'))
  assert.ok(replaced(state, rules).some(([raw, type]) => raw === '   - [x] ' && type === 'task'))
  assert.ok(!rules.some(x => x.from === state.doc.line(9).from && x.className?.includes('list')))
  assert.equal(state.doc.toString(), doc)
})

test('inline styling only hides delimiters on inactive lines and calls no network', () => {
  const doc = '# A *bold?* heading\n\n**strong**, _em_, `code`, [label](https://example.invalid) and [[folder/note#heading|alias]]\n\n[^n]: detail\n\nSee [^n] and [[#^part|here]]. ^part\n\n==marker== %%private text%%\n'
  const { state, model, adapter } = parse(doc, { onOpenLink: () => assert.fail('projection does not navigate'), loadEmbed: () => assert.fail('projection does not load blobs') })
  const all = denMdProject(model)
  assert.ok(replaced(state, all).some(([raw]) => raw === '# '))
  assert.ok(replaced(state, all).some(([raw]) => raw === '](https://example.invalid)'))
  assert.ok(replaced(state, all).some(([raw]) => raw === '[[folder/note#heading|'))
  assert.ok(replaced(state, all).some(([raw]) => raw === '%%private text%%'))
  assert.ok(replaced(state, all).some(([raw, widget]) => raw === '[^n]:' && widget === 'footnote-def'))
  assert.ok(model.definitions.has('n'))
  assert.ok(model.anchors.has('part'))
  assert.equal(model.links.get(doc.indexOf('[[folder')).kind, 'wiki')
  const point = doc.indexOf('label') + 1
  const focusedState = state.update({ effects: adapter.focus.of(true), selection: { anchor: point } }).state
  const focused = focusedState.field(adapter.field)
  const active = denMdProject(focused.model, { ranges: focusedState.selection.ranges, focused: focused.focused })
  assert.ok(!replaced(focusedState, active).some(([raw]) => raw.includes('https://')))
  assert.ok(replaced(focusedState, active).some(([raw]) => raw === '%%private text%%'))
  assert.equal(focused.model, state.field(adapter.field).model)
  assert.equal(focusedState.doc.toString(), doc)
})

test('moving or extending the selection within a multiline Setext heading keeps its underline editable', () => {
  const doc = 'First title row\nSecond title row\n============\n\nOutside'
  const { state, adapter, model } = parse(doc)
  assert.equal(model.tree.topNode.firstChild.name, 'SetextHeading1')
  const underline = state.doc.line(3)
  const underlineHidden = current => {
    let hidden = false
    current.field(adapter.field).decorations.between(underline.from, underline.to, (from, to) => {
      if (from === underline.from && to === underline.to) hidden = true
    })
    return hidden
  }
  const firstRow = state.doc.line(1).from + 2, secondRow = state.doc.line(2).from + 2
  const outside = state.doc.line(5).from + 2
  const focused = state.update({ effects: adapter.focus.of(true), selection: { anchor: outside } }).state
  assert.ok(underlineHidden(focused))
  const second = focused.update({ selection: { anchor: secondRow } }).state
  assert.ok(!underlineHidden(second))
  const first = second.update({ selection: { anchor: firstRow } }).state
  assert.ok(!underlineHidden(first))
  const selected = first.update({ selection: { anchor: firstRow + 4, head: firstRow } }).state
  assert.ok(!underlineHidden(selected))
  const outsideAgain = selected.update({ selection: { anchor: outside } }).state
  assert.ok(underlineHidden(outsideAgain))
  assert.equal(outsideAgain.doc.toString(), doc)
})

test('tree projects standalone table, metadata, quote and code without interpreting HTML', () => {
  const doc = '---\ntitle: **literal**\ntags: [one, two]\n---\n\n> [!tip]+ Real advice\n> follow the **source**\n\n| Name | Value |\n| :--- | ---: |\n| <b>A</b> | _x_ |\n\n```ts\nlet x = "[[not-a-link]]";\n```\n'
  const { state, model } = parse(doc)
  const rules = denMdProject(model)
  assert.deepEqual(model.properties.values.map(v => v.name), ['title', 'tags'])
  assert.deepEqual(rules.flatMap(x => x.widget?.type === 'table' ? [x.widget.align] : []), [['start', 'end']])
  const table = rules.find(x => x.widget?.type === 'table').widget
  assert.deepEqual(table.rows[1][0].parts, [{ text: '<b>' }, { text: 'A' }, { text: '</b>' }])
  assert.deepEqual(table.rows[1][1].parts, [{ tag: 'em', parts: [{ text: 'x' }] }])
  assert.ok(rules.some(x => x.className?.includes('kden-md-callout-title')))
  assert.ok(replaced(state, rules).some(([raw, widget]) => raw === '```ts' && widget === 'language'))
  assert.ok(![...model.links.values()].some(link => link.target.includes('not-a-link')))
  const pivot = doc.indexOf('_x_') + 1
  const focused = denMdProject(model, { ranges: [{ from: pivot, to: pivot }], focused: true })
  assert.ok(!focused.some(x => x.widget?.type === 'table'))
  assert.ok(focused.some(x => x.widget?.type === 'properties'))
  assert.equal(state.doc.toString(), doc)
})

test('inactive tables own inline math and link to the full-document formula plan', () => {
  const doc = '# Formula $a*b*c$\n\n$$\n\\begin{equation}x=2\\label{eq:x}\\end{equation}\n$$\n\n| $u$ | Value |\n| --- | :---: |\n| **$a*b*c$** | Before $\\eqref{eq:x}$ then $x\\|y$ and `code $z$` |\n'
  const math = denNoteScan(doc).math, planned = denPlanNoteMath(math)
  const options = { getMathRanges: () => math, getMathText: (_, token) => planned.get(token.from), renderInlineMath() {} }
  const { state, model, adapter } = parse(doc, options)
  const rules = denMdProject(model, { mathRanges: math, mathText: token => planned.get(token.from) })
  const table = rules.find(rule => rule.widget?.type === 'table').widget
  const outside = math[0]
  assert.ok(!rules.some(rule => rule.kind === 'replace' && rule.from < outside.to && outside.from < rule.to))
  assert.deepEqual(denMdMathTables(state, model.tree, { mathRanges: math }), [{ from: table.from, to: table.to }])
  assert.equal(table.rows[0][0].parts[0].latex, 'u')
  assert.deepEqual(table.rows[1][0].parts, [{ tag: 'strong', parts: [{ math: math.find(token => token.from > table.from && token.latex === 'a*b*c'), latex: 'a*b*c', text: '$a*b*c$' }] }])
  const [ref, norm] = table.rows[1][1].parts.filter(part => part.math)
  assert.equal(ref.latex, planned.get(ref.math.from))
  assert.notEqual(ref.latex, ref.math.latex)
  assert.equal(norm.latex, 'x\\|y')
  assert.ok(table.rows[1][1].parts.some(part => part.tag === 'code' && part.parts[0].text === 'code $z$'))
  assert.ok(replaced(state, rules).some(([raw]) => raw === '# '))
  const selection = { anchor: table.rows[1][0].from + 1 }
  const engaged = state.update({ selection, effects: adapter.focus.of(true) }).state
  assert.deepEqual(denMdMathTables(engaged, model.tree, { focused: true, mathRanges: math }), [])
  const tableTypes = state => {
    const widgets = []
    state.field(adapter.field).decorations.between(table.from, table.to, (_from, _to, value) => { if (value.widget) widgets.push(value.widget.model.type) })
    return widgets
  }
  assert.ok(tableTypes(state).includes('table'))
  assert.ok(!tableTypes(engaged).includes('table'))
  assert.equal(engaged.doc.toString(), doc)
})

test('a malformed formula crossing a GFM column separator remains source', () => {
  const doc = '| Left | Right |\n| --- | --- |\n| $a | b$ |\n'
  const { state, model } = parse(doc)
  const mathRanges = denNoteScan(doc).math
  assert.equal(mathRanges[0].latex, 'a | b')
  assert.deepEqual(denMdMathTables(state, model.tree, { mathRanges }), [])
  assert.ok(!denMdProject(model, { mathRanges }).some(rule => rule.widget?.type === 'table'))
  assert.equal(state.doc.toString(), doc)
})

test('tables beyond the old 160k prefix still appear in the parsed model', () => {
  const prefix = ('ordinary paragraph ' + 's'.repeat(120) + '\n\n').repeat(1200)
  assert.ok(prefix.length > 160_000)
  const doc = prefix + '| $a$ |\n| --- |\n| $b$ |\n'
  const { state, model } = parse(doc)
  const mathRanges = denNoteScan(doc).math
  const table = denMdProject(model, { mathRanges }).find(rule => rule.widget?.type === 'table')
  assert.equal(table.from, prefix.length)
  assert.equal(table.widget.rows[1][0].parts[0].latex, 'b')
  assert.deepEqual(denMdMathTables(state, model.tree, { mathRanges }), [{ from: table.from, to: table.to }])
})

test('nested list, quote and fenced code never emit overlapping replacements', () => {
  const doc = '> 1. ```js\n>    hello()\n>    ```\n>\n> 2. Rest of list\n'
  const { state, model } = parse(doc)
  const rules = denMdProject(model).filter(rule => rule.kind === 'replace').sort((a, b) => a.from - b.from)
  for (const [index, rule] of rules.entries()) if (index) assert.ok(rules[index - 1].to <= rule.from)
  assert.ok(rules.some(rule => rule.widget?.type === 'language'))
  assert.equal(state.doc.toString(), doc)
})

test('link resolver rejects executable targets, credentials, traversal and external embeds', () => {
  for (const invalid of ['file:///private/note', 'javascript:foo', 'https://u:p@example.invalid/x', '../../notes', 'safe/%2e%2e/x', '%2fHidden', '~/.git', 'https://x\n.test']) {
    assert.equal(denMdSafeLink(invalid, 'x'), null, invalid)
  }
  assert.equal(denMdSafeLink('https://example.invalid/public.png', 'external', true), null)
  assert.equal(denMdSafeLink('diagram.svg', 'vector', true).kind, 'embed')
  assert.equal(denMdEmbedInfo(denMdSafeLink('diagram.svg', 'vector', true)), null)
  assert.deepEqual(denMdEmbedInfo(denMdSafeLink('figures/diagram.png', '350x220', true, true), '350x220'), { target: 'figures/diagram.png', label: 'diagram.png', width: 350, height: 220 })
  const { state, model } = parse('![[figures/diagram.png|350x220]] and ![alt](https://example.invalid/x.png)')
  const renders = denMdProject(model)
  assert.equal(renders.filter(x => x.widget?.type === 'embed').length, 1)
  assert.equal(replaced(state, renders).find(x => x[1] === 'embed')?.[0], '![[figures/diagram.png|350x220]]')
})