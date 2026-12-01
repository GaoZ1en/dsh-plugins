import assert from 'node:assert/strict'
import test from 'node:test'
import { denCompileNoteSnippets, denNoteProject, denNoteRawOffset, denNoteScan, denNoteSnippetAt, denNoteTypedSnippet, denNoteVisualSnippet } from '../src/den-note-engine.mjs'

const { rules, error } = denCompileNoteSnippets(`{defaults: false, rules: [
  {trigger: 'af', replacement: '\\\\alpha', options: 'mA'},
  {trigger: 'zz', replacement: '\\\\zeta', options: 'm'},
  {trigger: 'tt', replacement: 'plain', options: 'tA'},
  {trigger: 'cc', replacement: 'code', options: 'cA', language: 'tex'},
  {trigger: 'U', replacement: '\\\\underbrace{\${VISUAL}}', options: 'mv'},
]}`)
assert.equal(error, null)

const filler = 'Unrelated Markdown text.\n'.repeat(20_000)

test('long notes, over 192 formulas, and wide lines keep their first and last formulas', () => {
  const raw = '\uFEFF---\r\ntitle: $notYAML$\r\n---\r\n'
    + ('$s$\r\n').repeat(260) + filler
    + '```tex\r\n$notFence$\r\n```\r\n'
    + '[<'.repeat(20_000) + ' $wide$ and $$ here\n'
    + '$$\nfirst \\int\n$$\nHead $af$\nTail $zz$'
  const project = denNoteProject(raw), scan = denNoteScan(project.text)
  assert.ok(project.text.length > 350_000)
  assert.equal(scan.math.length, 265)
  assert.equal(scan.math[0].latex, 's')
  assert.equal(scan.math[260].latex, 'wide')
  assert.equal(scan.math[262].kind, 'block')
  assert.equal(scan.math.at(-1).latex, 'zz')
  assert.deepEqual(scan.protectedSpans.map(span => span.kind), ['yaml', 'code'])
  for (const token of scan.math) {
    const from = denNoteRawOffset(project, token.bodyFrom), to = denNoteRawOffset(project, token.bodyTo)
    assert.equal(raw.slice(from, to).replaceAll('\r\n', '\n'), token.latex)
  }
  const manual = scan.math.at(-1)
  const selection = denNoteVisualSnippet(project.text, manual.bodyFrom, manual.bodyTo, 'U', scan, rules)
  assert.equal(selection.text, '\\underbrace{zz}')
  assert.equal(denNoteSnippetAt(project.text, manual.bodyTo, scan, { rules }).text, '\\zeta')
})

test('literal typing in a long note works at both ends, and preserves protected and multiline contexts', () => {
  const text = '---\ntitle: t\n---\nHead $a$\n' + filler + '```tex\nc\n```\n\n$$\na\n$$\nTail $a$\n---\nt'
  const scan = denNoteScan(text)
  const typed = (position, char) => denNoteTypedSnippet(text, position, position, char, rules, scan)
  const thenFull = (position, char) => denNoteTypedSnippet(text, position, position, char, rules)
  const yaml = text.indexOf('title: t') + 'title: t'.length
  assert.equal(typed(yaml, 't'), null)
  const head = text.indexOf('Head $a') + 'Head $a'.length
  const block = text.lastIndexOf('\na\n') + 2
  const tail = text.indexOf('Tail $a') + 'Tail $a'.length
  const code = text.lastIndexOf('\nc\n') + 2
  for (const [position, char, replacement] of [[head, 'f', '\\alpha'], [block, 'f', '\\alpha'], [tail, 'f', '\\alpha'], [code, 'c', 'code'], [text.length, 't', 'plain']]) {
    const plan = typed(position, char)
    assert.equal(plan?.text, replacement)
    assert.deepEqual(plan, thenFull(position, char))
  }
  assert.equal(denNoteTypedSnippet(text, tail, tail, 'f', [], scan), null)
  assert.equal(denNoteSnippetAt(text, tail, scan, { rules: [] }), null)
})

test('full document context is retained for oversized individual formulas and unclosed protected blocks', () => {
  const text = filler + '$' + 'x'.repeat(3100) + ' a$\n$$\n' + 'x'.repeat(3100) + '\na\n$$\nLate $z$\n```\nt'
  const scan = denNoteScan(text)
  assert.deepEqual(scan.math.map(range => [range.kind, range.latex]), [['inline', undefined], ['block', undefined], ['inline', 'z']])
  for (const position of [scan.math[0].bodyTo, text.indexOf('\na\n$$') + 2]) {
    assert.equal(denNoteTypedSnippet(text, position, position, 'f', rules, scan)?.text, '\\alpha')
  }
  assert.equal(denNoteTypedSnippet(text, text.length, text.length, 't', rules, scan), null)
  assert.equal(denNoteTypedSnippet('---\nt', 5, 5, 't', rules), null)
})

test('line-local candidate scanning agrees with exact structural parsing at delimiters and escaped offsets', () => {
  const lines = [
    '\n', '$a$ and $$', 'new 🧮 $a$ followed by `t`', 'x $a', 'Escaped \\$a and \\(a\\)',
    'Paragraph\n    t', '\n    t\n    t', '```tex\nc', '```tex\nc\n```\nt', '$$\na\n$$\n$t$',
    '$$a$$', '$$\n- \\text{a}\n$$', '---\ntitle: t\n---\n$a$', 'text [name](target) and $a$', '[[note|$a$]] and $a$',
  ]
  for (const text of lines) {
    const scope = denNoteScan(text)
    for (let i = 0; i <= text.length; i++) for (const char of ['f', 't', 'c', '$', '\\', '5', ' ']) {
      const full = denNoteTypedSnippet(text, i, i, char, rules)
      const cached = denNoteTypedSnippet(text, i, i, char, rules, scope)
      assert.deepEqual(cached, full, `candidate at ${i} with ${char} in ${JSON.stringify(text)}`)
    }
  }
})
