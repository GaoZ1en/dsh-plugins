import assert from 'node:assert/strict'
import test from 'node:test'
import cm from '../src/vendor/note/editor.cjs'
import { createDenFileRuntime } from '../src/den-file-model.mjs'
import { denNoteDocumentPort } from '../src/den-file-view.mjs'
import { createDenNoteSource } from '../src/den-note-source.mjs'
import { denNoteDecorations, denNoteEditing, denNoteEnterFormula } from '../src/den-note-view.mjs'

// No browser/DOM shim. Use bundled EditorState, its real transactions, input
// handlers, decoration and history fields, and the production document engine.
async function editor(t, raw, anchor = 0, max = Infinity) {
  const id = 'synthetic', name = 'Synthetic.md', path = '/notes/' + name
  const board = { id, kind: 'file', file: { name, type: 'note', path } }
  let disk = raw, version = 1, granted = true, reject = false, blocked = 0, over = 0
  const runtime = createDenFileRuntime({ pollMs: Infinity, autosaveMs: Infinity })
  t.after(() => runtime.dispose())
  const handle = { kind: 'file', isNativeDocument: true, name, path, async getFile() {
    if (!granted) throw Object.assign(Error('expired'), { expired: true, code: 'fileReadFailed' })
    const bytes = Buffer.from(disk)
    return { name, size: bytes.length, lastModified: String(version), arrayBuffer: async () => bytes }
  }, async saveVersion(expected, text) {
    if (expected !== String(version)) throw Object.assign(Error('changed'), { code: 'fileConflict' })
    disk = text; return String(++version)
  } }
  assert.equal(await runtime.bind(board, { handle }), true)
  const readCurrent = runtime.view(board).getSnapshot
  const port = denNoteDocumentPort(runtime, id, readCurrent)
  const current = { current: { record: readCurrent() } }
  let saved
  const source = createDenNoteSource({ snapshot: readCurrent(), readCurrent, limit: () => max, onBlocked: () => ++blocked, onLimit: () => ++over,
    commit(text, expected) { assert.equal(expected, readCurrent()); return !reject && port.onChange(text, expected) },
    save(expected) { assert.equal(expected, readCurrent()); return saved = port.onSave(expected) } })
  const preview = denNoteDecorations(cm), editing = denNoteEditing(cm, preview, current, source)
  const state = cm.EditorState.create({ doc: source.project.text, selection: { anchor }, extensions: [cm.markdown({ extensions: [cm.GFM] }),
    preview.preview, ...editing.extensions, cm.EditorState.allowMultipleSelections.of(true), cm.history(), cm.keymap.of(cm.historyKeymap)] })
  const view = { state, update(trs) { this.state = trs.at(-1).state } }
  view.dispatch = spec => source.dispatch([spec.startState ? spec : view.state.update(spec)], view)
  function type(text) {
    for (const ch of text) {
      const { from, to } = view.state.selection.main
      if (!view.state.facet(cm.EditorView.inputHandler).some(fn => fn(view, from, to, ch))) view.dispatch(view.state.replaceSelection(ch))
    }
  }
  const key = k => view.state.facet(cm.keymap).flat().some(binding => binding.key === k && binding.run?.(view))
  return { source, readCurrent, view, type, key, preview, math: editing.math, doc: () => view.state.doc.toString(),
    disk: () => disk, saved: () => saved, reject: () => { reject = true }, blocked: () => blocked, over: () => over,
    revoke: () => { granted = false; return runtime.reload(id, true) }, external: text => { disk = text; version++; return runtime.reload(id) } }
}

for (const eol of ['\r\n', '\r', '\n']) test(`CM history restores BOM and all EOF separators after replacing the whole file (${JSON.stringify(eol)})`, async t => {
  const original = '\uFEFF# 合成' + eol + '$x$' + eol.repeat(3), e = await editor(t, original)
  const range = { from: 1, to: e.view.state.doc.length }
  const quote = e.source.selection(range)
  assert.equal(quote.text, original.slice(quote.from, quote.to)); assert.ok(quote.text.endsWith(eol.repeat(3)))
  const plan = e.view.state.update({ changes: { from: 0, to: e.view.state.doc.length, insert: '草稿' }, userEvent: 'input.type' })
  assert.equal(e.readCurrent().dirty, false, 'preparing a transaction is not an edit')
  assert.equal(e.view.dispatch(plan), true); assert.equal(e.readCurrent().text, '\uFEFF草稿')
  assert.ok(e.key('Mod-z')); assert.equal(e.readCurrent().text, original); assert.equal(e.readCurrent().dirty, false)
  assert.ok(e.key('Mod-y')); assert.equal(e.readCurrent().text, '\uFEFF草稿')
  e.view.dispatch({ changes: { from: e.view.state.doc.length, insert: '\n\n' } })
  assert.ok(e.key('Mod-s')); assert.equal(await e.saved(), true); assert.deepEqual(Buffer.from(e.disk()), Buffer.from('\uFEFF草稿' + eol.repeat(2)))
})

test('mixed separators are selectable and untouched by CM until explicit confirmed normalization', async t => {
  const raw = '\uFEFFa\r\nb\nc\rd\r\n\r\n', e = await editor(t, raw)
  assert.equal(e.source.mixed, true); assert.equal(e.source.editable(), false)
  assert.deepEqual(e.source.selection({ from: 0, to: 6 }), { from: 1, to: 8, text: 'a\r\nb\nc\r' })
  const before = e.view.state; assert.equal(e.view.dispatch({ changes: { from: 0, to: 2 } }), false)
  assert.equal(e.view.state, before); assert.equal(e.source.save(), false); assert.equal(e.disk(), raw)
  assert.ok(e.source.normalizable()); assert.ok(e.source.normalize())
  assert.ok(e.source.editable()); assert.equal(e.disk(), raw) // normalization drafts first
  e.type('β'); assert.ok(e.key('Mod-z')); assert.equal(e.readCurrent().text, raw.replace(/\r\n?/gu, '\n'))
  assert.ok(e.key('Mod-s')); assert.equal(await e.saved(), true)
  assert.deepEqual(Buffer.from(e.disk()), Buffer.from(raw.replace(/\r\n?/gu, '\n')))
})

test('Mod-s keeps an external edit safe and retries when exact original bytes return', async t => {
  const original = '\uFEFFa\r\n', e = await editor(t, original, 1)
  e.type('b')
  await e.external(original.replace('\r\n', '\n')) // same editor text, different disk bytes
  assert.ok(e.key('Mod-s'))
  assert.equal(await e.saved(), false)
  assert.equal(e.disk(), '\uFEFFa\n')
  assert.equal(e.readCurrent().conflict, true)
  assert.equal(e.readCurrent().text, '\uFEFFab\r\n')
  assert.ok(e.source.sync(e.readCurrent()))
  assert.ok(e.source.editable(), 'the draft may still be edited while the original conflicts')

  await e.external(original)
  assert.equal(e.readCurrent().conflict, true, 'no refresh lifted the conflict marker')
  assert.ok(e.key('Mod-s'))
  assert.equal(await e.saved(), true)
  assert.equal(e.disk(), '\uFEFFab\r\n')
  assert.equal(e.readCurrent().conflict, false)
  assert.equal(e.readCurrent().dirty, false)
})

test('rejected and over-limit transactions never enter CM state or undo history', async t => {
  const e = await editor(t, 'a', 1, 4), before = e.view.state
  assert.equal(e.view.dispatch({ changes: { from: 1, insert: '中文' } }), false); assert.equal(e.over(), 1)
  e.reject(); assert.equal(e.view.dispatch({ changes: { from: 1, insert: 'x' } }), false)
  assert.equal(e.blocked(), 1); assert.equal(e.view.state, before); assert.equal(e.key('Mod-z'), false); assert.equal(e.readCurrent().dirty, false)
})

test('stale snapshots incl. same-text grant revocation reject edit/save/quote immediately', async t => {
  const e = await editor(t, 'a', 1); e.type('b')
  const tr = e.view.state.update({ changes: { from: 2, insert: 'c' } })
  assert.equal(await e.revoke(), false)
  assert.equal(e.source.live(), false); assert.equal(e.view.dispatch(tr), false); assert.equal(e.source.save(), false)
  assert.equal(e.source.selection({ from: 0, to: 1 }), null)
  assert.ok(e.source.sync(e.readCurrent())); assert.equal(e.source.editable(), false)
  assert.equal(e.view.dispatch(tr), false); assert.equal(e.readCurrent().text, 'ab'); assert.equal(e.disk(), 'a')
  assert.equal(e.source.sync({ ...e.readCurrent() }), false)
  e.source.dispose(); assert.equal(e.source.sync(e.readCurrent()), false); assert.equal(e.view.dispatch(tr), false)
})

test('bundled CM input handles //sqx inside math and resumes parent fields', async t => {
  const e = await editor(t, 'prefix $a$ end', 8)
  // Use an empty formula with actual inline context and its untouched delimiters.
  e.view.dispatch({ changes: { from: 8, to: 9 }, selection: { anchor: 8 } })
  e.type('//sqx'); assert.match(e.doc(), /\\frac\{\\sqrt\{ x \}\}\{\}/u)
  // The sqrt template has its own explicit exit field after its closing brace.
  assert.ok(e.key('Tab')); assert.ok(e.key('Tab'))
  e.type('y'); assert.match(e.doc(), /\\frac\{\\sqrt\{ x \}\}\{y\}/u)
  assert.ok(e.key('Shift-Tab')); const { from, to } = e.view.state.selection.main
  assert.equal(e.view.state.sliceDoc(from, to), '\\sqrt{ x }'); assert.equal(e.readCurrent().text, e.doc())
})

test('autofraction nested inside // returns to the parent denominator', async t => {
  const e = await editor(t, 'one $$ end', 5)
  e.type('//x/y'); assert.equal(e.doc(), 'one $\\frac{\\frac{x}{y}}{}$ end')
  assert.ok(e.key('Tab')); e.type('z'); assert.equal(e.doc(), 'one $\\frac{\\frac{x}{y}}{z}$ end')
})

test('a local Tab stop inside a superscript field precedes its outer snippet exit', async t => {
  const e = await editor(t, '$g$', 2)
  e.type('rd')
  assert.equal(e.doc(), '$g^{}$')
  const p = e.view.state.selection.main.head
  // Literal or pasted pair inside the active field (no child snippet frame).
  e.view.dispatch({ changes: { from: p, insert: '(0)' }, selection: { anchor: p + 2 } })
  assert.ok(e.key('Tab'))
  assert.equal(e.view.state.selection.main.head, p + 3)
  assert.ok(e.key('Tab'))
  assert.equal(e.view.state.selection.main.head, p + 4)
  assert.equal(e.doc(), '$g^{(0)}$')
})

test('an empty math pair deletes in one transaction and undo restores both halves', async t => {
  const e = await editor(t, '$g+[]+h$', 4)
  assert.ok(e.key('Backspace'))
  assert.equal(e.doc(), '$g++h$')
  assert.equal(e.readCurrent().text, e.doc())
  assert.ok(e.key('Mod-z'))
  assert.equal(e.doc(), '$g+[]+h$')
  assert.equal(e.view.state.selection.main.head, 4)
})

test('undo after deleting a freshly auto-paired bracket restores the full pair', async t => {
  const e = await editor(t, '$g^{}$', 4)
  e.type('(')
  assert.equal(e.doc(), '$g^{()}$')
  assert.equal(e.view.state.selection.main.head, 5)
  assert.ok(e.key('Backspace'))
  assert.equal(e.doc(), '$g^{}$')
  assert.ok(e.key('Mod-z'))
  assert.equal(e.doc(), '$g^{()}$')
  assert.equal(e.view.state.selection.main.head, 5)
})

test('vertical entry into a replaced block reaches TeX, not a delimiter-only row', async t => {
  const e = await editor(t, 'first\n$$  \na+b\nc+d\n  $$\nlast'), scan = e.view.state.field(e.preview.preview).scan
  assert.equal(scan.math.length, 1)
  assert.equal(denNoteEnterFormula(scan.math, 1, e.doc().length, 1, true), e.doc().indexOf('a+b'))
  assert.equal(denNoteEnterFormula(scan.math, e.doc().length, 1, -1, true), e.doc().indexOf('c+d') + 3)
  const widget = () => e.view.state.field(e.preview.preview).decorations.iter().value.spec.widget
  const previous = widget()
  e.view.dispatch({ changes: { from: 0, insert: '++' } })
  assert.ok(widget().sameRender(previous)); assert.equal(widget().eq(previous), false, 'reused DOM needs its live click offset refreshed')
})

test('Home and End use the active source row with or without Shift and never write', async t => {
  const e = await editor(t, 'first\n$$\\begin{align}\n  ' + 'long + '.repeat(40) + 'x\n  y\n\\end{align}$$\n')
  const run = (key, extend = false) => {
    const binding = e.view.state.facet(cm.keymap).flat().find(b => b.key === key)
    return (extend ? binding.shift : binding.run)(e.view)
  }
  const { doc } = e.view.state, line = doc.line(3), middle = line.from + 77
  e.view.dispatch({ selection: { anchor: middle }, effects: e.preview.focusedEffect.of(true) })
  assert.equal(run('Home', true), true)
  assert.equal(e.view.state.selection.main.head, line.from)
  assert.equal(e.view.state.selection.main.anchor, middle)
  assert.equal(run('End', true), true)
  assert.equal(e.view.state.selection.main.head, line.to)
  assert.equal(e.view.state.selection.main.anchor, middle)
  assert.equal(run('End'), true)
  assert.equal(e.view.state.selection.main.anchor, line.to)
  assert.equal(run('End'), true, 'same edge is handled, not passed to the native wrap rule')
  e.view.dispatch({ selection: { anchor: doc.length } })
  assert.equal(run('Home'), true)
  assert.equal(e.view.state.selection.main.head, doc.length, 'EOF blank row stays on itself')
  e.view.composing = true
  assert.equal(run('Home'), false)
  assert.equal(e.key('Mod-z'), false)
  assert.equal(e.readCurrent().dirty, false)
})

test('arrow entry skips paired attached AMS envelope rows, without changing inline token edges', async t => {
  const e = await editor(t, 'before\n\n$$\\begin{align*}\na+b\nc+d\n\\end{align*}$$\n\nafter $x$ tail')
  const [display, inline] = e.view.state.field(e.preview.preview).scan.math
  assert.equal(denNoteEnterFormula([display], 1, display.to, 1, true), e.doc().indexOf('a+b'))
  assert.equal(denNoteEnterFormula([display], inline.from, display.from, -1, true), e.doc().indexOf('c+d') + 3)
  assert.equal(denNoteEnterFormula([inline], e.doc().length, inline.from, -1), inline.bodyTo)
})

test('a delayed draft from before a provider reload cannot overwrite the new note', async t => {
  const e = await editor(t, 'before\n'), pending = e.view.state.update({ changes: { from: 0, insert: 'stale ' } })
  assert.equal(await e.external('after\n'), true); assert.equal(e.view.dispatch(pending), false)
  assert.equal(e.readCurrent().text, 'after\n'); assert.equal(e.source.save(), false); assert.equal(e.disk(), 'after\n')
})

test('editing display uses the same numbered TeX as the detached widget and does not replace source', async t => {
  const raw = 'Before\n\n  $$\\begin{align}\nx&=1 \\label{eq:test}\\\\\ny&=2\n\\end{align}$$  \n\nAfter'
  const e = await editor(t, raw), { view, preview } = e
  const displays = () => view.state.facet(cm.EditorView.decorations).flatMap(set => {
    if (typeof set === 'function') return []
    const result = []
    for (let iter = set.iter(); iter.value; iter.next()) {
      if (iter.value.spec.block && iter.value.spec.widget?.latex) result.push({ from: iter.from, to: iter.to, widget: iter.value.spec.widget })
    }
    return result
  })
  const [detached] = displays()
  assert.ok(detached.from < detached.to)
  view.hasFocus = true
  e.view.dispatch({ selection: { anchor: raw.indexOf('x&') }, effects: preview.focusedEffect.of(true) })
  e.math.refresh(view)
  const [live] = displays()
  assert.equal(displays().length, 1)
  assert.equal(live.from, view.state.doc.lineAt(raw.indexOf('$$  ')).to)
  assert.equal(live.to, live.from)
  assert.equal(live.widget.latex, detached.widget.latex.trim())
  assert.match(live.widget.latex, /\\tag\{2\}/u)
  assert.doesNotThrow(() => cm.katex.renderToString(live.widget.latex, { displayMode: true, throwOnError: true, trust: false }))
  assert.equal(e.readCurrent().text, raw)
})

test('math replacement widgets disappear at an active source selection without editing source', async t => {
  const e = await editor(t, 'before $x+y$ after'); const marks = () => e.view.state.field(e.preview.preview).decorations
  assert.equal(marks().size, 1)
  e.view.dispatch({ selection: { anchor: 9 }, effects: e.preview.focusedEffect.of(true) })
  assert.equal(marks().size, 0); assert.equal(e.doc(), 'before $x+y$ after'); assert.equal(e.readCurrent().dirty, false)
  e.view.dispatch({ selection: { anchor: 0 } }); assert.equal(marks().size, 1)
})
