import assert from 'node:assert/strict'
import test from 'node:test'
import { denConcealSafeColor, denConcealWrappers } from '../src/den-note-conceal-wrappers.mjs'
import { denMathStructure } from '../src/den-note-math-input.mjs'

const glyphs = new Map([['\\alpha', 'α'], ['\\theta', 'θ'], ['\\infty', '∞']])
const prefix = '😀 $'
function fixture(body, { protect = [], allow = [] } = {}) {
  const source = prefix + body + '$ note'
  const range = { bodyFrom: prefix.length, bodyTo: prefix.length + body.length }
  const ctx = { range, ...denMathStructure(source, range) }
  const groupAt = new Map(ctx.pairs.filter(({ open, close }) => open.value === '{' && close.value === '}' && !open.control && !close.control)
    .map(({ open, close }) => [open.from, close]))
  const denied = protect.map(raw => { const from = source.indexOf(raw); assert.ok(from >= 0); return [from, from + raw.length] })
  const allowedWrappers = new Set(allow.map(raw => source.indexOf(raw)))
  const groups = denConcealWrappers(source, ctx, {
    groupAt, gap: (from, to) => /^[\t ]*$/u.test(source.slice(from, to)), glyphFor: raw => glyphs.get(raw),
    blocked: (from, to) => denied.some(([a, b]) => a < to && from < b), allowedWrappers,
  })
  function rows() {
    return groups.map(({ from, to, spans, marks, protect }) => {
      assert.equal(protect, true)
      assert.ok(range.bodyFrom <= from && from < to && to <= range.bodyTo)
      for (const item of [...spans, ...marks ?? []]) {
        assert.ok(from <= item.from && item.from < item.to && item.to <= to)
        assert.doesNotMatch(source.slice(item.from, item.to), /[\r\n]/u)
      }
      assert.ok(spans.every((span, i) => !i || spans[i - 1].to <= span.from))
      assert.ok(marks?.every(m => spans.every(s => s.to <= m.from || m.to <= s.from)) ?? true)
      return {
        raw: source.slice(from, to),
        spans: spans.map(({ from, to, glyph }) => [source.slice(from, to), glyph]),
        ...(marks ? { marks: marks.map(({ from, to, allowProtected, ...meta }) => [source.slice(from, to), meta]) } : {}),
      }
    })
  }
  return { groups, rows }
}

test('all seven font wrappers keep their original body offsets individually editable', () => {
  for (const [name, font] of Object.entries({ mathrm: 'roman', mathbf: 'bold-roman', boldsymbol: 'bold',
    mathcal: 'calligraphic', mathbb: 'double-struck', mathscr: 'script', mathfrak: 'fraktur' })) {
    const opening = '\\' + name + ' {', body = String.raw`😀Z_i`, raw = opening + body + '}'
    assert.deepEqual(fixture(raw).rows(), [
      { raw, spans: [[opening, ''], ['}', '']], marks: [[body, { font }]] },
    ])
  }
  assert.deepEqual(fixture(String.raw`\mathbf \alpha + \mathbb R`).rows(), [
    { raw: '\\mathbf \\alpha', spans: [['\\mathbf ', '']], marks: [['\\alpha', { font: 'bold-roman' }]] },
    { raw: '\\mathbb R', spans: [['\\mathbb ', '']], marks: [['R', { font: 'double-struck' }]] },
  ])
  assert.deepEqual(fixture(String.raw`\mathrm{R\mathbb{Q}}`).groups.map(g => g.marks[0].font), ['roman', 'double-struck'])
})

test('the protection exception admits only authorized plain text and operator wrappers, including literal parentheses', () => {
  const text = String.raw`\text{where ( x}`
  const operator = String.raw`\operatorname{tr}`
  const star = String.raw`\operatorname* {arg max}`
  const macros = [text, operator, star]
  const { groups, rows } = fixture(macros.join(' '), { protect: macros, allow: macros })
  assert.deepEqual(rows(), [
    { raw: text, spans: [['\\text{', ''], ['}', '']], marks: [['where ( x', { font: 'text' }]] },
    { raw: operator, spans: [['\\operatorname{', ''], ['}', '']], marks: [['tr', { font: 'roman' }]] },
    { raw: star, spans: [['\\operatorname* {', ''], ['}', '']], marks: [['arg max', { font: 'roman' }]] },
  ])
  for (const { spans, marks } of groups) assert.ok([...spans, ...marks].every(item => item.allowProtected))
  assert.deepEqual(fixture(macros.join(' '), { protect: macros }).groups, [])
  for (const unsafe of [String.raw`\operatorname*{\alpha_i}`, String.raw`\text{\% escaped}`, String.raw`\text{a {b}}`]) {
    assert.deepEqual(fixture(unsafe, { protect: [unsafe], allow: [unsafe] }).groups, [])
  }
})

test('all seven accents combine a known atomic base in single-token and braced forms', () => {
  for (const [name, accent] of Object.entries({ hat: '\u0302', dot: '\u0307', ddot: '\u0308', bar: '\u0304',
    tilde: '\u0303', vec: '\u20d7', overrightarrow: '\u20d7' })) {
    for (const [arg, letter] of [[' x', 'x'], ['{ x }', 'x'], [' \\theta', 'θ'], ['{\\alpha}', 'α']]) {
      const raw = '\\' + name + arg
      assert.deepEqual(fixture(raw).rows(), [{ raw, spans: [[raw, (letter + accent).normalize('NFC')]] }])
    }
  }
  const raw = String.raw`\hat 𝑥`
  assert.deepEqual(fixture(raw).rows(), [{ raw, spans: [[raw, '𝑥\u0302']] }])
})

test('multi-token accents and overline/underline mark the argument without replacing it', () => {
  for (const line of ['hat', 'dot', 'ddot', 'bar', 'tilde', 'vec', 'overrightarrow', 'overline', 'underline']) {
    const opening = '\\' + line + '{', body = String.raw`\alpha+xy`, raw = opening + body + '}'
    assert.deepEqual(fixture(raw).rows(), [{ raw, spans: [[opening, ''], ['}', '']], marks: [[body, { line }]] }])
  }
  assert.deepEqual(fixture(String.raw`\overline x`).rows(), [
    { raw: '\\overline x', spans: [['\\overline ', '']], marks: [['x', { line: 'overline' }]] },
  ])
})

test('textcolor allowlists opaque names and hex, styling editable math and allowing nested constructs', () => {
  for (const [input, color] of [['ReD', 'red'], ['RoyalBlue', 'royalblue'], ['#1E9', '#1e9'], ['11AaFf', '#11aaff'], ['#Ff3300', '#ff3300']]) {
    assert.equal(denConcealSafeColor(input), color)
    const opening = '\\textcolor{' + input + '} {', body = String.raw`\mathbf{x}+\alpha`, raw = opening + body + '}'
    assert.deepEqual(fixture(raw).rows(), [
      { raw, spans: [[opening, ''], ['}', '']], marks: [[body, { color }]] },
      { raw: '\\mathbf{x}', spans: [['\\mathbf{', ''], ['}', '']], marks: [['x', { font: 'bold-roman' }]] },
    ])
  }
  for (const input of [' RoyalBlue ', ' #1E9 ', 'currentColor', 'inherit', 'transparent', 'rgb(1,0,0)', 'var(--x)', 'red;display:none',
    'red\n', 'red\r', 'red\0', 'red!important', 'url(https://example.com)', '#abcd', '#abcd1234', '#badhex', '\\red', '{red}']) {
    assert.equal(denConcealSafeColor(input), undefined, JSON.stringify(input))
    assert.deepEqual(fixture(`\\textcolor{${input}}{x}`).groups, [], JSON.stringify(input))
  }
})

test('guards reject nested literal/verb controls, comments, multiline and overlong shapes; escaped braces are not group ends', () => {
  const text = String.raw`\text{\mathbb{Q}\operatorname*{tr}}`
  const verbatim = String.raw`\verb|\mathfrak{q}|`
  assert.deepEqual(fixture(`${text} ${verbatim}`, { protect: [text, verbatim], allow: [text] }).groups, [])
  for (const raw of [String.raw`\\mathbb{R}`, String.raw`\hat{\verb|}|}`, String.raw`\tilde\unknown`, String.raw`\mathbf{}`, String.raw`\textcolor{red}x`,
    '\\vec{x% }\ny}', '\\ddot % no\nx', '\\mathbb{X\nY}', '\\overline{unclosed', '\\mathcal{' + 'x'.repeat(250) + '}']) {
    assert.deepEqual(fixture(raw).groups, [], JSON.stringify(raw))
  }
  const raw = String.raw`\overline{\}x}`
  assert.deepEqual(fixture(raw).rows(), [{ raw, spans: [['\\overline{', ''], ['}', '']], marks: [['\\}x', { line: 'overline' }]] }])
})
