import assert from 'node:assert/strict'
import test from 'node:test'
import editor from '../src/vendor/note/editor.cjs'
import { createDenNoteSource } from '../src/den-note-source.mjs'
import { denNoteApplyChanges, denNoteProject, denNoteRawOffset, denNoteScan } from '../src/den-note-engine.mjs'

test('a normalized editor projection preserves BOM, mixed endings, YAML, and wiki syntax when splicing', () => {
  const raw = '\uFEFF---\r\nname: example\r---\n# 概要\r\n[[A|reference]]\n$x+y$'
  const project = denNoteProject(raw)
  assert.equal(project.text, '---\nname: example\n---\n# 概要\n[[A|reference]]\n$x+y$')
  assert.equal(denNoteApplyChanges(project, []), raw)
  for (let i = 0; i < project.text.length; i++) {
    const r0 = denNoteRawOffset(project, i), r1 = denNoteRawOffset(project, i + 1)
    assert.equal(raw.slice(r0, r1).replace(/\r\n?/g, '\n'), project.text[i])
  }
  const a = project.text.indexOf('概要'), b = project.text.indexOf('x+y')
  assert.equal(denNoteApplyChanges(project, [{ from: a, to: a + 2, text: '结果' }, { from: b, to: b + 3, text: 'z' }]),
    '\uFEFF---\r\nname: example\r---\n# 结果\r\n[[A|reference]]\n$z$')
  assert.equal(denNoteApplyChanges(denNoteProject('a\r\nb\r\nc'), [{ from: 1, to: 2, text: '\n\n' }]), 'a\r\n\r\nb\r\nc')
})

test('the math scanner distinguishes exact formulas from YAML, code, wiki links and escapes', () => {
  const source = '---\nproof: $hidden$\n---\n# Heading and $x$\n`$code$` \\$escaped [[Note|$link$]]\n```tex\n$literal$\n```\n$$\n\\begin{aligned} x&=y\\end{aligned}\n$$\nThe \\(a+b\\) term.\n'
  const scan = denNoteScan(source)
  assert.deepEqual(scan.math.map(t => [t.kind, t.latex]), [['inline', 'x'], ['block', '\n\\begin{aligned} x&=y\\end{aligned}\n'], ['inline', 'a+b']])
  assert.deepEqual(scan.protectedSpans.map(t => t.kind), ['yaml', 'code', 'wiki', 'code'])
  assert.equal(source.slice(scan.headings[0].from, scan.headings[0].content), '# ')
  for (const token of scan.math) assert.equal(source.slice(token.bodyFrom, token.bodyTo), token.latex)
})

function sourceFixture(raw, extras = {}) {
  let record = Object.freeze({ id: 'sheet', opened: true, bindingGeneration: 1, text: raw, readOnly: false, ...extras })
  const writes = []
  const source = createDenNoteSource({ snapshot: record, readCurrent: () => record, commit(text, expected) {
    assert.equal(expected, record)
    writes.push(text); record = Object.freeze({ ...record, text, dirty: true }); return true
  } })
  let state = editor.EditorState.create({ doc: source.project.text, extensions: editor.history() })
  const view = { get state() { return state }, update([tr]) { state = tr.state }, dispatch(tr) { return source.dispatch([tr], view) } }
  const undo = editor.historyKeymap.find(binding => binding.key === 'Mod-z').run
  return { source, writes, view, undo: () => undo(view), change: changes => view.dispatch(state.update({ changes })),
    replace() { record = Object.freeze({ ...record, bindingGeneration: record.bindingGeneration + 1 }) } }
}

test('mixed EOL stays byte-exact until explicit normalization; subsequent editing and undo retain BOM and LF', () => {
  const raw = '\uFEFFA\r\nB\rC\n', f = sourceFixture(raw)
  assert.ok(f.source.mixed && f.source.normalizable())
  assert.equal(f.source.selection({ from: 0, to: f.view.state.doc.length }).text, raw.slice(1))
  assert.equal(f.change({ from: 0, insert: 'x' }), false)
  assert.deepEqual(f.writes, [])
  assert.equal(f.source.normalize(), true)
  assert.equal(f.source.mixed, false)
  assert.ok(f.source.editable())
  assert.deepEqual(f.writes, ['\uFEFFA\nB\nC\n'])
  assert.equal(f.change({ from: 1, to: 2, insert: 'β\nα' }), true)
  assert.equal(f.source.project.raw, '\uFEFFAβ\nαB\nC\n')
  assert.equal(f.undo(), true)
  assert.equal(f.source.project.raw, '\uFEFFA\nB\nC\n')
  assert.equal(f.undo(), false, 'the explicit full-file conversion is separate from editor history')
})

test('a read-only, stale, or conflicted holder cannot normalize the original', () => {
  for (const extras of [{ readOnly: true }, { conflict: true }, { loading: true }]) {
    const f = sourceFixture('a\r\nb\nc', extras)
    assert.equal(f.source.normalizable(), false)
    assert.equal(f.source.normalize(), false)
    assert.deepEqual(f.writes, [])
  }
  const f = sourceFixture('a\rb\nc'); f.replace()
  assert.equal(f.source.normalize(), false)
  assert.deepEqual(f.writes, [])
})

test('ordinary undo restores exact bytes for every uniform separator including repeated empty lines', () => {
  for (const sep of ['\r\n', '\r', '\n']) {
    const raw = '\uFEFF' + ['甲', '', '乙', ''].join(sep), f = sourceFixture(raw)
    assert.equal(f.change({ from: 0, to: f.view.state.doc.length, insert: 'Ω' }), true)
    assert.equal(f.undo(), true)
    assert.equal(f.source.project.raw, raw)
  }
})
