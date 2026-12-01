import assert from 'node:assert/strict'
import test from 'node:test'
import { denMathCompactProjection } from '../src/den-note-conceal.mjs'
import { denMathConcealPlan, denMathEquationAt, denMathStructure } from '../src/den-note-math-input.mjs'

function fixture(source) {
  const bodyStart = source.indexOf('$') + (source.includes('$$') ? 2 : 1)
  const range = denMathEquationAt(source, bodyStart)
  assert.ok(range)
  const ctx = { range, ...denMathStructure(source, range) }
  function plan(positions = [], linewise = false, vulgarFractions = false) {
    const legacy = denMathConcealPlan(source, ctx, positions, linewise)
    const before = JSON.stringify(legacy)
    const spans = denMathCompactProjection(source, ctx, positions, linewise, legacy, [], vulgarFractions)
    assert.equal(JSON.stringify(legacy), before)
    let end = range.bodyFrom
    for (const span of spans) {
      assert.ok(end <= span.from && span.from < span.to && span.to <= range.bodyTo)
      assert.ok(!/[\r\n]/u.test(source.slice(span.from, span.to)))
      end = span.to
    }
    return spans
  }
  const rows = (positions, linewise) => plan(positions, linewise).map(({ from, to, glyph, script }) => [source.slice(from, to), glyph, ...(script ? [script] : [])])
  return { plan, rows }
}
const caret = at => ({ from: at, to: at })

// A projected display may be reconstructed for assertions, not used as editor text.
function visual(source, spans) {
  let raw = source
  for (const { from, to, glyph } of spans.toReversed()) raw = raw.slice(0, from) + glyph + raw.slice(to)
  return raw
}

test('fractions replace only local delimiters with exact UTF-16 source bounds', () => {
  const source = String.raw`ϕ😀 pre $a+\dfrac {x+1} {t-2}+\frac{y}{z}+\tfrac{\alpha}{b_3}$ post`
  const { plan, rows } = fixture(source)
  assert.deepEqual(plan().slice(0, 3), [
    { from: 11, to: 19, glyph: '(', tone: 'operator' },
    { from: 22, to: 25, glyph: ')/(', tone: 'operator' },
    { from: 28, to: 29, glyph: ')', tone: 'operator' },
  ])
  assert.deepEqual(rows(), [
    ['\\dfrac {', '('], ['} {', ')/('], ['}', ')'],
    ['\\frac{', '('], ['}{', ')/('], ['}', ')'],
    ['\\tfrac{', '('], ['\\alpha', 'α'], ['}{', ')/('], ['_3', '3', 'sub'], ['}', ')'],
  ])
  assert.equal(visual(source, plan()), 'ϕ😀 pre $a+(x+1)/(t-2)+(y)/(z)+(α)/(b3)$ post')
})

test('a fraction shows all its original TeX at every active position, including both endpoints', () => {
  const body = String.raw`\frac{\alpha^2}{\frac{b}{\gamma}}`
  const source = `$\\dot{x} + ${body} + \\beta$`
  const { plan, rows } = fixture(source)
  const from = source.indexOf(body), to = from + body.length
  for (let p = from; p <= to; p++) {
    assert.deepEqual(rows([caret(p)]), [['\\dot{x}', 'ẋ'], ['\\beta', 'β']], `source offset ${p}`)
  }
  for (const selection of [{ from: 0, to: from }, { from: to, to: source.length }, { from: to - 1, to: from + 1 }]) {
    assert.ok(plan([selection]).every(s => s.to < from || s.from > to))
  }
  assert.deepEqual(rows([caret(from - 1), caret(to + 1)]).filter(([, glyph]) => glyph === ')/('), [['}{', ')/('], ['}{', ')/(']])
})

test('simple Greek, Latin and numeric scripts use CSS-style metadata with no legacy duplicates', () => {
  const source = String.raw`$T_{Az\alpha 3β}^{\Gamma d8}+s^z+t_9+u_{(i-1)}+\vec{x}+v^{b\sqrt{x}}$`
  const { plan, rows } = fixture(source)
  const scripts = plan().filter(r => r.script)
  assert.deepEqual(scripts, [
    { from: 2, to: 16, glyph: 'Azα3β', tone: 'script', script: 'sub' },
    { from: 16, to: 28, glyph: 'Γd8', tone: 'script', script: 'sup' },
    ...[['^z', 'z', 'sup'], ['_9', '9', 'sub'], ['_{(i-1)}', '(i-1)', 'sub']].map(([raw, glyph, script]) => {
      const from = source.indexOf(raw)
      return { from, to: from + raw.length, glyph, tone: 'script', script }
    }),
  ])
  assert.ok(rows().some(([raw, glyph]) => raw === '\\vec{x}' && glyph === 'x\u20d7'))
  assert.ok(rows().every(([raw]) => raw !== '^{b\\sqrt{x}}'))
  for (const p of [scripts[0].from, scripts[0].from + 4, scripts[0].to]) {
    assert.ok(plan([caret(p)]).every(s => s.to <= scripts[0].from || s.from >= scripts[0].to))
  }
})

test('linewise selection reveals all touched source lines, including both end lines', () => {
  const source = String.raw`$$
a + \frac{x}{y}
b + \beta_a
c + \tfrac{p}{q}
d + \delta^z
$$`
  const { rows } = fixture(source)
  const start = source.indexOf('\nb') + 1, end = source.indexOf('\nc') + 1
  assert.deepEqual(rows([{ from: start, to: end }], true), [
    ['\\frac{', '('], ['}{', ')/('], ['}', ')'], ['\\delta', 'δ'], ['^z', 'z', 'sup'],
  ])
  assert.deepEqual(rows([caret(source.indexOf('a +')), caret(source.indexOf('c +'))], true), [
    ['\\beta', 'β'], ['_a', 'a', 'sub'], ['\\delta', 'δ'], ['^z', 'z', 'sup'],
  ])
  assert.deepEqual(rows([{ from: end, to: start }], true), rows([{ from: start, to: end }], true))
  assert.deepEqual(rows([caret(0)], true), rows())
})

test('comments, text arguments, verbatim and escaped commands remain source', () => {
  const source = String.raw`$$
\alpha + \text{literal ( \frac{x}{y} ^z \beta)} + \operatorname*{\eta_a} + \verb|\dfrac{a}{b} \rho|
% \tfrac{b}{c} \sigma
\text % dead \delta
  {\omega^8} + \textnormal{\theta} + \text\mu
\% \pi + \_z + \\frac{x}{y} + \gamma
$$`
  assert.deepEqual(fixture(source).rows(), [['\\alpha', 'α'], ['\\pi', 'π'], ['\\gamma', 'γ']])
})

test('unfinished, multiline, overlong or unfamiliar fractions do not conceal their scaffolding', () => {
  for (const body of [String.raw`\frac{a}{}`, String.raw`\frac{a}{ `, String.raw`\frac{a}`,
    String.raw`\myfrac{a}{b}`, String.raw`\frac{\unknown{x}}{y}`, String.raw`\frac{x^}{b}`,
    `\\frac{${'x'.repeat(181)}}{z}`, '\\dfrac{x\n+y}{b}', '\\dfrac{x}{y% commented\n+z}',
    String.raw`\tfrac{x&y}{z}`, String.raw`\frac{a}{[b)}`]) {
    const { rows } = fixture(`$$\n${body}\n$$`)
    assert.ok(rows().every(([, glyph]) => glyph !== ')/('), body)
  }
})

test('known operators and explicit spaces use bounded glyphs without doubling existing spaces', () => {
  const source = String.raw`$a\le\beta + a\cdot b + a \ge b + \pm c + \sin\alpha+\cos(x)\,y\quad z\!w+\unrecognized$`
  const { rows } = fixture(source)
  assert.deepEqual(rows(), [
    ['\\le', ' ≤ '], ['\\beta', 'β'], ['\\cdot', ' ·'], ['\\ge', '≥'], ['\\pm', '±'],
    ['\\sin', 'sin '], ['\\alpha', 'α'], ['\\cos', 'cos'], ['\\,', ' '], ['\\quad', ' '],
  ])
  const from = source.indexOf('\\cdot')
  assert.ok(rows([caret(from + '\\cdot'.length)]).every(([raw]) => raw !== '\\cdot'))
})

test('paired size controls project together and both expand when the pair is active', () => {
  const source = String.raw`$\left \langle\beta+\Bigl[\frac{a}{b}\Bigr]\right\rangle+\big(x\big)+\bigl\langle x\right\rangle$`
  const { rows } = fixture(source)
  assert.deepEqual(rows(), [
    ['\\left \\langle', '⟨'], ['\\beta', 'β'], ['\\Bigl[', '['], ['\\frac{', '('], ['}{', ')/('], ['}', ')'],
    ['\\Bigr]', ']'], ['\\right\\rangle', '⟩'], ['\\big(', '('], ['\\big)', ')'],
  ])
  for (const at of [1, source.indexOf('+', source.indexOf('\\beta')), source.indexOf('+\\big(')]) {
    assert.ok(rows([caret(at)]).every(([raw]) => !['\\left \\langle', '\\right\\rangle'].includes(raw)), `source offset ${at}`)
  }
  const active = rows([caret(source.indexOf('\\left') + 2)])
  assert.ok(active.some(([raw]) => raw === '\\frac{'), 'independent nested edits still project')
  assert.deepEqual(fixture(String.raw`$\left. x \right|\left(y\middle|z\right)$`).rows(), [
    [String.raw`\left.`, ''], [String.raw`\right|`, '|'], [String.raw`\left(`, '('], [String.raw`\middle|`, '|'], [String.raw`\right)`, ')'],
  ])
})

test('all catalogued numeric fractions are opt-in and reveal both original arguments', async () => {
  const { DEN_CONCEAL_FRACTIONS } = await import('../src/den-note-conceal-symbols.mjs')
  for (const [args, glyph] of Object.entries(DEN_CONCEAL_FRACTIONS)) {
    const source = '$x+\\frac' + args + '$', { plan } = fixture(source)
    assert.equal(plan().length, 3)
    assert.deepEqual(plan([], false, true).map(x => x.glyph), [glyph])
    assert.deepEqual(plan([caret(6)], false, true), [])
  }
})

test('malformed compositions, incomplete roots and macro definitions stay literal', () => {
  for (const input of [String.raw`\frac{x_i_i}{y}`, String.raw`x^{i_i_j}`, String.raw`x^^2`, String.raw`\frac{\hat}{y}`,
    String.raw`\frac{\frac{x}}{y}`, String.raw`x^\sqrt{y}`, String.raw`\sqrt[ab]`, String.raw`\sqrt`,
    String.raw`\newcommand{\a}[1]{\alpha#1}`, String.raw`\def\foo#1{\alpha#1}`,
    String.raw`\left(a&b\right)`, String.raw`\left\lfloor x`, String.raw`\mod`]) {
    assert.deepEqual(fixture(`$${input}$`).rows(), [], input)
  }
  assert.deepEqual(fixture(String.raw`$\left(\begin{matrix}a & b\end{matrix}\right)$`).rows(), [
    [String.raw`\left(`, '('], [String.raw`\right)`, ')'],
  ])
  assert.deepEqual(fixture(String.raw`$\left\uparrow x\right\downarrow$`).rows(), [
    [String.raw`\left\uparrow`, '↑'], [String.raw`\right\downarrow`, '↓'],
  ])
})

test('nested and punctuated subscripts retain their separate display levels', () => {
  const source = String.raw`$\int_{\Sigma_{r_0}}^R+T_{f,\epsilon}+r^{-3/2}$`
  const { plan } = fixture(source)
  const scripts = plan().filter(r => r.script)
  assert.deepEqual(scripts.map(s => [source.slice(s.from, s.to), s.glyph, s.script]), [
    [String.raw`_{\Sigma_{r_0}}`, 'Σr0', 'sub'], ['^R', 'R', 'sup'], [String.raw`_{f,\epsilon}`, 'f,ϵ', 'sub'], ['^{-3/2}', '-3/2', 'sup'],
  ])
  assert.deepEqual(scripts[0].parts, [{ glyph: 'Σ' }, { glyph: 'r0', script: 'sub', parts: [{ glyph: 'r' }, { glyph: '0', script: 'sub' }] }])
  for (let i = scripts[0].from; i <= scripts[0].to; i++) {
    assert.ok(plan([caret(i)]).every(s => s.to <= scripts[0].from || s.from >= scripts[0].to))
  }
})

test('braket and set shorthand keeps inner arguments editable with balanced punctuation', () => {
  const source = String.raw`$\bra{\phi}+\ket{\psi}+\braket{\phi|\psi}+\set{a,b}+\sqrt[3]{x}$`
  const { plan, rows } = fixture(source)
  assert.equal(visual(source, plan()), '$⟨ϕ|+|ψ⟩+⟨ϕ|ψ⟩+{a,b}+3√{x}$')
  assert.deepEqual(plan().at(-1).parts, [{ glyph: '3', script: 'sup' }, { glyph: '√' }])
  const inside = source.indexOf('a,b') + 1
  assert.ok(!rows([caret(inside)]).some(([raw]) => raw === String.raw`\set{`))
})

test('negated relations, contextual limits and the complete symbol table respect protected syntax', () => {
  const source = String.raw`$\ni\nexists + x\not\in Y + \not= + \sum\limits_{i=1}^N+\lim\limits_{r\to R}+x\limits+\mod+\upalpha+\choose+\eqref{\pi}+\unknown$`
  const { rows } = fixture(source)
  const bySource = Object.fromEntries(rows())
  for (const [raw, glyph] of [[String.raw`\ni`, '∋'], [String.raw`\nexists`, '∄'], [String.raw`\not\in`, '∉'],
    [String.raw`\not=`, '≠'], [String.raw`\sum\limits`, '∑'], [String.raw`\lim\limits`, 'lim'], [String.raw`\mod`, 'mod']]) {
    assert.equal(bySource[raw], glyph, raw)
  }
  for (const raw of [String.raw`\limits`, String.raw`\upalpha`, String.raw`\choose`, String.raw`\pi`, String.raw`\unknown`]) assert.ok(!Object.hasOwn(bySource, raw), raw)
  assert.ok(!rows([caret(source.indexOf(String.raw`\not\in`) + 4)]).some(([raw]) => raw === String.raw`\in` || raw === String.raw`\not\in`))
})
