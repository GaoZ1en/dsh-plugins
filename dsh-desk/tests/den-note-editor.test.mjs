import assert from 'node:assert/strict'
import test from 'node:test'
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
