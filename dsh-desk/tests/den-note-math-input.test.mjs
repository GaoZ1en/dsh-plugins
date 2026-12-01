import assert from 'node:assert/strict'
import test from 'node:test'
import assets from '../src/vendor/note/editor.cjs'
import { denMathCompactProjection } from '../src/den-note-conceal.mjs'
import { denNoteScan } from '../src/den-note-engine.mjs'
import { createDenNoteSource } from '../src/den-note-source.mjs'
import { denNoteDecorations, denNoteEditing } from '../src/den-note-view.mjs'
import { createDenNoteMathInput, denNoteFieldStack, denMathEnlargeChanges, denMathEquationAt,
  denMathEquationPlan, denMathFractionPlan, denMathKeyPlan, denMathSourceTones, denMathStructure } from '../src/den-note-math-input.mjs'

const at = marked => { const p = marked.indexOf('▮'); assert.ok(p >= 0); return [marked.slice(0, p) + marked.slice(p + 1), p] }
function apply(source, plan) {
  const state = assets.EditorState.create({ doc: source })
  const tr = state.update(plan)
  const { from, to } = tr.newSelection.main
  return [tr.newDoc.toString(), from, to]
}

const keyed = (marked, key, settings) => { const [source, cursor] = at(marked); return denMathKeyPlan(source, key, cursor, cursor, settings) }
function expectKey(from, key, to) {
  const [source] = at(from), [next, cursor] = at(to)
  const plan = keyed(from, key)
  assert.ok(plan, `${key} not applied: ${from}`)
  assert.deepEqual(apply(source, plan), [next, cursor, cursor])
}

test('nested factors auto-fraction without crossing spaces, commands, or term boundaries', () => {
  for (const [before, after] of [
    ['$x▮$', '$\\frac{x}{▮}$'], ['$u + (a + b(c + d))▮$', '$u + \\frac{a + b(c + d)}{▮}$'],
    ['$\\alpha x▮$', '$\\frac{\\alpha x}{▮}$'], ['$g_{a+b}▮$', '$\\frac{g_{a+b}}{▮}$'],
    ['$w + \\left[ a + \\Bigl(b\\Bigr) \\right]▮$', '$w + \\frac{\\left[ a + \\Bigl(b\\Bigr) \\right]}{▮}$'],
  ]) {
    const [source, cursor] = at(before), [next, dest] = at(after)
    const plan = denMathFractionPlan(source, cursor, cursor)
    assert.ok(plan, before)
    assert.deepEqual(apply(source, plan), [next, dest, dest])
  }
  const selected = '$x+z+w$'
  assert.equal(apply(selected, denMathFractionPlan(selected, 1, 4))[0], '$\\frac{x+z}{}+w$')
})

test('autofraction does not consume code, escaped math, text macros, superscripts or math comments', () => {
  for (const input of ['`$x▮$`', '\\$x▮', '---\nx: $a▮$\n---', '$p^{xy▮}$', '$\\pu{3 m▮}$', '$\\text{word▮}$', '$x % comment▮$', '$▮$']) {
    const [source, cursor] = at(input)
    assert.equal(denMathFractionPlan(source, cursor, cursor), null, input)
  }
})

test('parser identifies nested math, escaped braces, directional sizing and valid environment boundaries', () => {
  const input = at('$$\n\\begin{align*}\na + \\left[ \\langle c, \\text{x} \\rangle \\right) ▮ \\\\ % }\n\\end{align*}\n$$')
  const range = denMathEquationAt(...input)
  const ctx = denMathStructure(input[0], range)
  assert.equal(range.opening, '$$')
  assert.equal(range.closed, true)
  assert.equal(range.multi, true)
  assert.equal(ctx.pairs.length, 3)
  assert.ok(ctx.pairs.some(p => p.open.control === '\\left' && p.close.control === '\\right'))
  assert.ok(ctx.scopes.some(x => x.name === 'align*' && x.kind === 'environment' && x.closed))
  assert.ok(ctx.scopes.some(x => x.name === 'text'))
  const [broken, position] = at('$({)}▮$')
  assert.ok(!denMathStructure(broken, denMathEquationAt(broken, position)).pairs.some(p => p.open.value === '('))
})

test('matrix Tab and Enter insert cells and rows; nested brackets and Shift+Enter leave exact bounds', () => {
  expectKey('$\\begin{pmatrix}a▮b\\end{pmatrix}$', 'Tab', '$\\begin{pmatrix}a & ▮b\\end{pmatrix}$')
  expectKey('$\\begin{pmatrix}(a▮+b)c\\end{pmatrix}$', 'Tab', '$\\begin{pmatrix}(a+b)▮c\\end{pmatrix}$')
  expectKey('$\\eqalign{a▮}$', 'Tab', '$\\eqalign{a & ▮}$')
  expectKey('$\\eqalign{g^{(0▮)}}$', 'Tab', '$\\eqalign{g^{(0)▮}}$')
  expectKey('$\\eqalign{a▮}$', 'Enter', '$\\eqalign{a \\\\  ▮}$')
  expectKey('$$\n\\begin{align*}\n  &a▮\n  &b\n\\end{align*}\n$$', 'Enter', '$$\n\\begin{align*}\n  &a \\\\\n  &▮\n  &b\n\\end{align*}\n$$')
  expectKey('$$\n\\begin{align*}\n a▮\n b\n\\end{align*}\n$$', 'Shift-Enter', '$$\n\\begin{align*}\n a\n b▮\n\\end{align*}\n$$')
  expectKey('$\\begin{pmatrix}a▮b\\end{pmatrix}$', 'Shift-Enter', '$\\begin{pmatrix}ab\\end{pmatrix}▮$')
})

test('Tab-out and reverse Tab-out honor nesting, math boundaries, and uncompleted \u005cright', () => {
  expectKey('$[({a▮})]$', 'Tab', '$[({a}▮)]$')
  expectKey('$\\left(a + b ▮\\right)$', 'Tab', '$\\left(a + b \\right)▮$')
  expectKey('$\\left(a + b \\right)▮$', 'Shift-Tab', '$▮\\left(a + b \\right)$')
  expectKey('$a▮ \\right$', 'Tab', '$a \\right▮$')
  expectKey('text $x▮$ tail', 'Tab', 'text $x$▮ tail')
  expectKey('text $▮x$ tail', 'Shift-Tab', 'text ▮$x$ tail')
  expectKey('$$\n x▮   \n$$', 'Tab', '$$\n x\n$$\n▮')
  assert.equal(keyed('$a▮+b$', 'Tab'), null)
  assert.equal(keyed('$a▮+b$', 'Shift-Tab'), null)
})

test('Tab visits the adjacent inner close before the outer close, even with a legacy delimiter list', () => {
  for (const formula of ['$g^{(0▮)}$', '$$\\begin{align}\ng^{(0▮)}\n\\end{align}$$']) {
    const [source, pos] = at(formula)
    const settings = { taboutClosingSymbols: ['}', ']'] }
    assert.equal(denMathKeyPlan(source, 'Tab', pos, pos, settings).selection.anchor, pos + 1)
    assert.equal(denMathKeyPlan(source, 'Tab', pos + 1, pos + 1, settings).selection.anchor, pos + 2)
  }
})

test('Backspace only removes true empty literal math pairs', () => {
  for (const [left, right] of [['(', ')'], ['[', ']'], ['{', '}']]) {
    expectKey(`$a+${left}▮${right}b$`, 'Backspace', '$a+▮b$')
    expectKey(`$$\na+${left}▮${right}b\n$$`, 'Backspace', '$$\na+▮b\n$$')
  }
  for (const source of [String.raw`$\{▮\}$`, '$([▮)]$', '$(▮x)$', '$(▮ )$', '$(▮]$', '$x % (▮)$', String.raw`$\text{(▮)}$`, '`$(▮)$`', '(▮)']) {
    assert.equal(keyed(source, 'Backspace'), null, source)
  }
  const [source, pos] = at('$a(▮)b$')
  assert.equal(denMathKeyPlan(source, 'Backspace', pos - 1, pos), null, 'selections are not pair deletion')
  assert.deepEqual(apply(source, keyed('$a(▮)b$', 'Backspace', { autoDelete$: false, taboutEnabled: false })), ['$ab$', 2, 2])
})

test('paired dollar deletion and empty math use actual source bounds, not a punctuation heuristic', () => {
  expectKey('x $▮$ y', 'Backspace', 'x ▮ y')
  expectKey('$$▮$$', 'Backspace', '▮')
  assert.equal(keyed('`$▮$`', 'Backspace'), null)
  assert.equal(keyed('$a▮$', 'Backspace'), null)
})

test('auto enlarge is precise and idempotent; selects and boxes preserve delimiters', () => {
  const [source, cursor] = at('$[ (\\frac{a}{b}▮) + {\\sum x} ]$')
  const changes = denMathEnlargeChanges(source, cursor)
  assert.equal(changes.length, 4)
  const [result] = apply(source, { changes })
  assert.equal(result, '$\\left[ \\left( \\frac{a}{b} \\right) + {\\sum x} \\right]$')
  assert.deepEqual(denMathEnlargeChanges(result, 19), [])
  const [text, pos] = at('pre $a▮+b$ tail')
  assert.deepEqual(apply(text, denMathEquationPlan(text, 'select', pos)), [text, 5, 8])
  assert.deepEqual(apply(text, denMathEquationPlan(text, 'box', pos)), ['pre $\\boxed{a+b}$ tail', 13, 13])
  const [block, atBlock] = at('$$\na▮+b\n$$')
  assert.equal(apply(block, denMathEquationPlan(block, 'box', atBlock))[0], '$$\n\\boxed{a+b}\n$$')
})

test('opt-in conceal changes display plans, not bytes, and reveals source beneath cursor', () => {
  const [source, position] = at('$\\dot{x}^{2}+\\beta▮+\\text{\\gamma}$')
  const range = denMathEquationAt(source, position)
  const ctx = { range, ...denMathStructure(source, range) }
  const mask = denMathCompactProjection(source, ctx, [{ from: position, to: position }])
  assert.deepEqual(mask.map(m => [m.glyph, m.script]), [['ẋ', undefined], ['2', 'sup']])
  assert.deepEqual(denMathCompactProjection(source, ctx, [{ from: position, to: position }], true), [])
})

function editor(marked, settings, readOnly = false) {
  const [doc, anchor] = at(marked)
  const customStops = denNoteFieldStack(assets)
  const math = createDenNoteMathInput(assets, { getSettings: () => settings, customStops })
  const view = { composing: false, compositionStarted: false, dispatch(spec) { this.state = this.state.update(spec).state } }
  view.state = assets.EditorState.create({ doc, selection: { anchor }, extensions: [customStops.fields, ...math.extensions, assets.history(), assets.EditorState.readOnly.of(readOnly)] })
  return { view, math, customStops }
}

test('formula source uses semantic color runs without coloring comments', () => {
  const [doc, atCaret] = at('$$\\begin{align}\n alpha12 & = \\frac{\\pi}{42}+x^{2} % no color here\n \\end{align}$$▮')
  const range = denMathEquationAt(doc, atCaret - 2)
  const tones = denMathSourceTones(denMathStructure(doc, range).tokens)
  const runs = tones.map(({ from, to, tone }) => [doc.slice(from, to), tone])
  for (const run of [['\\begin','command'], ['alpha','variable'], ['12','number'], ['&','operator'], ['\\pi','variable'], ['^','script']]) {
    assert.ok(runs.some(actual => actual[0] === run[0] && actual[1] === run[1]), JSON.stringify(run))
  }
  assert.ok(tones.every(({ from }) => from < doc.indexOf('%') || from > doc.indexOf('here')))
})

test('the styled CodeMirror projection keeps the exact conceal ranges and reveals source', () => {
  const { view, math } = editor('pre $x▮+\\alpha^2$ post', { concealEnabled: true, mathPreviewEnabled: false })
  const before = view.state.doc.toString()
  const ranges = () => view.state.facet(assets.EditorView.decorations).flatMap(set => {
    if (typeof set === 'function') return []
    const result = []
    for (let it = set.iter(); it.value; it.next()) result.push({ from: it.from, to: it.to, spec: it.value.spec })
    return result
  })
  view.hasFocus = true
  math.refresh(view)
  const visible = ranges()
  assert.ok(visible.some(r => r.spec.class === 'kden-math-input-source' && r.from === 4 && r.to === before.lastIndexOf('$') + 1))
  assert.deepEqual(visible.filter(r => r.spec.widget).map(r => [before.slice(r.from,r.to), r.spec.widget.value, r.spec.widget.tone]),
    [['\\alpha','α','variable'], ['^2','2','script']])
  assert.equal(visible.find(r => r.spec.widget?.script === 'sup')?.spec.widget.value, '2')
  view.dispatch({ selection: { anchor: before.indexOf('alpha') + 1 } })
  assert.ok(!ranges().some(r => r.spec.widget?.value === 'α'))
  assert.ok(ranges().some(r => r.spec.class === 'kden-math-ink-variable' && before.slice(r.from,r.to) === '\\alpha'))
  assert.equal(view.state.doc.toString(), before)
})

test('font, text, accents and colors are display-only outer marks in the bundled editor', () => {
  const input = String.raw`$▮\mathrm{d}+\mathcal{L}+\text{finite}+\operatorname*{Res}+\overline{a+b}+\textcolor{RoyalBlue}{\alpha}+\textcolor{red;display:none}{\beta}$`
  const { view, math } = editor(input, { concealEnabled: true, mathPreviewEnabled: false })
  const doc = view.state.doc.toString()
  const outer = () => view.state.facet(assets.EditorView.outerDecorations).flatMap(set => {
    if (typeof set === 'function') return []
    const result = []
    for (let it = set.iter(); it.value; it.next()) result.push([doc.slice(it.from, it.to), it.value.spec.attributes])
    return result
  })
  view.hasFocus = true
  view.dispatch({ selection: { anchor: doc.length - 1 } }); math.refresh(view)
  assert.deepEqual(outer(), [
    ['d', { 'data-math-font': 'roman' }], ['L', { 'data-math-font': 'calligraphic' }],
    ['finite', { 'data-math-font': 'text' }], ['Res', { 'data-math-font': 'roman' }],
    ['a+b', { 'data-math-line': 'overline' }], ['\\alpha', { style: '--kden-conceal-color:royalblue;color:royalblue' }],
  ])
  view.dispatch({ selection: { anchor: doc.indexOf('finite') + 1 } })
  assert.ok(!outer().some(([raw]) => raw === 'finite'))
  assert.equal(view.state.doc.toString(), doc)
})

test('real CodeMirror transactions give the denominator focus and Tab exits after typing safely', () => {
  const { view, math, customStops } = editor('$(x▮+b)$')
  const p = view.state.selection.main.head
  assert.equal(math.input(view, p, p, '/'), true)
  assert.equal(view.state.doc.toString(), '$\\left( \\frac{x}{}+b \\right)$')
  const q = view.state.selection.main.head
  view.dispatch({ changes: { from: q, insert: 'y' }, selection: { anchor: q + 1 } })
  assert.equal(customStops.step(view, 1), true)
  assert.equal(view.state.doc.sliceString(view.state.selection.main.head), '+b \\right)$')
  assert.equal(math.key(view, 'Tab'), true)
  assert.equal(view.state.doc.sliceString(view.state.selection.main.head), '$')
  assert.equal(math.key(view, 'Tab'), true)
  assert.equal(view.state.selection.main.head, view.state.doc.length)
  assert.equal(view.state.doc.toString(), '$\\left( \\frac{x}{y}+b \\right)$')
})

test('display preview anchors below the entire closing line, not the caret', () => {
  const settings = { mathPreviewEnabled: true, mathPreviewBelowEditedBlock: true }
  const { view, math } = editor('pre\n  $$\\begin{align}\n▮x&=1\n  \\end{align}$$   \ntail', settings)
  const text = view.state.doc.toString(), source = view.state.doc, line = source.line(4)
  const get = () => view.state.facet(assets.EditorView.decorations).flatMap(set => {
    if (typeof set === 'function') return []
    const result = []
    for (let it = set.iter(); it.value; it.next()) if (it.value.spec.block) result.push({ at: it.from, spec: it.value.spec })
    return result
  })
  assert.deepEqual(get(), [])
  view.hasFocus = true; math.refresh(view)
  const before = get()
  assert.equal(before.length, 1); assert.equal(before[0].at, line.to)
  assert.equal(before[0].spec.side, 1)
  assert.match(before[0].spec.widget.latex, /x&=1/u)
  view.dispatch({ selection: { anchor: line.to - 4 } })
  assert.equal(get()[0].at, line.to)
  view.dispatch({ selection: { anchor: line.to - 8, head: line.to - 4 } })
  assert.deepEqual(get(), [])
  view.dispatch({ selection: { anchor: source.line(3).from } })
  settings.mathPreviewBelowEditedBlock = false; math.refresh(view)
  assert.deepEqual(get(), [])
  assert.equal(view.state.doc.toString(), text)
})

test('inline preview is an anchored CodeMirror tooltip only while focused and enabled', () => {
  if (!assets.showTooltip) return
  const settings = { mathPreviewEnabled: true }
  const { view, math } = editor('one $x▮+1$ two', settings)
  const tip = () => view.state.facet(assets.showTooltip).filter(Boolean)
  assert.deepEqual(tip(), [])
  view.hasFocus = true
  math.refresh(view)
  assert.equal(tip().length, 1)
  assert.equal(tip()[0].pos, view.state.selection.main.head)
  assert.equal(tip()[0].above, true)
  assert.equal(typeof tip()[0].create, 'function')
  settings.mathPreviewEnabled = false
  math.refresh(view)
  assert.deepEqual(tip(), [])
})

test('selection and widget entry on a read-only sheet require a live owner, not an edit grant', () => {
  const text = 'see $x+y$ here', anchor = text.indexOf('$') - 1
  let record = { id: 'sheet', opened: true, bindingGeneration: 1, readOnly: true, text }
  const source = createDenNoteSource({ snapshot: record, readCurrent: () => record, commit: () => assert.fail('read-only write') })
  const view = { update([tr]) { assert.equal(tr.docChanged, false); this.state = tr.state },
    dispatch(spec) { return source.dispatch([this.state.update(spec)], this) },
    moveByChar() { return this.state.selection.constructor.cursor(text.lastIndexOf('$') + 1) },
    focus() { this.hasFocus = true } }
  let click
  class CaptureHandlers extends assets.EditorView {
    static domEventHandlers(handlers) { if (handlers.mousedown) click = handlers.mousedown; return super.domEventHandlers(handlers) }
  }
  const preview = denNoteDecorations({ ...assets, EditorView: CaptureHandlers }, editor => editor === view && source.live())
  const editing = denNoteEditing(assets, preview, { current: {} }, source), commands = editing.commands(view)
  view.state = assets.EditorState.create({ doc: text, selection: { anchor }, extensions: [preview.preview, preview.inputs, ...editing.extensions, assets.EditorState.readOnly.of(true)] })
  const token = view.state.field(preview.preview).scan.math[0]
  assert.equal(preview.enterMath(view, 1), false, 'arrow entry requires focus')
  view.dispatch({ effects: preview.focusedEffect.of(true) })
  assert.equal(preview.enterMath(view, 1), true)
  assert.equal(view.state.selection.main.head, token.bodyFrom)
  assert.equal(commands.selectEquation(), true)
  assert.equal(source.selection(view.state.selection.main).text, 'x+y')
  assert.equal(commands.boxEquation(), false)
  const target = { dataset: { denNoteOffset: String(token.bodyTo) }, closest: () => target }
  view.contentDOM = { contains: node => node === target }
  const event = { button: 0, target, preventDefault() { this.handled = true } }
  view.dispatch({ selection: { anchor } }); assert.equal(click(event, view), true)
  assert.equal(view.state.selection.main.head, token.bodyTo)
  assert.ok(view.hasFocus && event.handled)
  target.dataset.denNoteOffset = String(text.length + 1); assert.equal(click(event, view), false)
  target.dataset.denNoteOffset = String(token.bodyTo); view.composing = true
  assert.equal(click(event, view), false); assert.equal(commands.selectEquation(), false)
  view.composing = false; view.dispatch({ selection: { anchor: token.bodyFrom } })
  record = { ...record, bindingGeneration: 2 }; const before = view.state
  assert.equal(commands.selectEquation(), false); assert.equal(click(event, view), false)
  assert.equal(view.state, before)
  view.dispatch({ selection: { anchor } }); assert.equal(preview.enterMath(view, 1), false)
  assert.equal(source.project.raw, text)
})

test('scanner bounds select over-budget bodies without enabling expensive editing or rendering', () => {
  const body = '𝛼'.repeat(6000) + 'x', { view, math } = editor(`$$\n▮${body}\n$$`, { concealEnabled: true }, true)
  assert.equal(body.length, 12001)
  const before = view.state.doc, doc = before.toString(), [token] = denNoteScan(doc).math
  assert.equal(token.latex, undefined)
  assert.equal(math.selectEquation(view), true)
  assert.equal(view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to), body)
  assert.equal(view.state.doc, before)
  assert.equal(denMathEquationPlan(doc, 'box', token.bodyFrom), null)
  assert.deepEqual(denMathStructure(doc, token).tokens, [])
  assert.deepEqual(denMathCompactProjection(doc, { range: token }), [])
})

test('short explicit dollar recovery is line-scoped regardless of note length', () => {
  for (const prefix of ['', 'p'.repeat(350001) + '\n']) {
    const { view, math } = editor(prefix + '$▮ x $', undefined, true)
    const doc = view.state.doc
    assert.equal(math.selectEquation(view), true)
    assert.equal(view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to), ' x ')
    assert.equal(view.state.doc, doc)
    for (const row of ['`$▮ x $`', '$▮ ' + 'x'.repeat(12000) + ' $']) {
      const [src, pos] = at(prefix + row)
      assert.equal(denMathEquationPlan(src, 'select', pos), null)
    }
  }
})

test('real Tab command exits only at the end of a complete formula', () => {
  for (const [marked, handled] of [['a $x▮$ $yy', true], ['a $▮x$ $yy', false], ['a $x$ $yy▮', false]]) {
    const { view, math } = editor(marked), doc = view.state.doc, pos = view.state.selection.main.head
    assert.equal(math.key(view, 'Tab'), handled)
    assert.equal(view.state.selection.main.head, pos + Number(handled)); assert.equal(view.state.doc, doc)
  }
})

test('composition, read-only, and unrelated text do not intercept writing or authoring keys', () => {
  for (const fixture of [editor('$x▮$', undefined, true), editor('$x▮$'), editor('x▮')]) {
    if (fixture.view.state.doc.toString() === '$x$' && !fixture.view.state.readOnly) fixture.view.composing = true
    const { view, math } = fixture, position = view.state.selection.main.head
    const before = view.state
    assert.equal(math.input(view, position, position, '/'), false)
    assert.equal(math.key(view, 'Tab'), false)
    assert.equal(math.boxEquation(view), false)
    assert.equal(view.state, before)
  }
})
