import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { denNoteScan } from '../src/den-note-engine.mjs'
import { DEN_NOTE_MATH_CSS, denPlanNoteMath, denRenderNoteMath } from '../src/den-note-math-render.mjs'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import asset from '../src/vendor/note/editor.cjs'

const { katex } = asset
const raw = String.raw
const source = (...blocks) => blocks.map(block => `$$\n${block}\n$$`).join('\n\n')
const rendered = (latex, displayMode = true) => katex.renderToString(latex, { displayMode, trust: false, throwOnError: true, output: 'htmlAndMathml' })
const htmlPart = markup => markup.split('<span class="katex-html"')[1] ?? ''
const tagColumn = markup => htmlPart(markup).split('<span class="katex-tag"')[1]?.replace(/<[^>]*>/gu, '').replace(/^[^>]*>/u, '').replace(/\u200b/gu, '') ?? ''
const tagCount = markup => (htmlPart(markup).match(/class="eqn-num"/gu) ?? []).length
const all = note => {
  const scan = denNoteScan(note)
  const planned = denPlanNoteMath(scan.math)
  return scan.math.map(token => planned.get(token.from))
}

test('the pinned KaTeX asset loads without Node dependencies and uses only embedded WOFF2 fonts', () => {
  const code = readFileSync(new URL('../src/vendor/note/editor.cjs', import.meta.url), 'utf8')
  const offline = runInNewContext(`(function () { const module = { exports: {} }; const exports = module.exports;\n${code}\nreturn module.exports; })()`)
  const provenance = readFileSync(new URL('../src/vendor/note/PROVENANCE.md', import.meta.url), 'utf8')
  assert.equal(createHash('sha256').update(code).digest('hex'), /SHA-256: `([a-f0-9]{64})`/u.exec(provenance)?.[1])
  assert.equal(Object.hasOwn(offline, 'snippet'), false)
  assert.equal(typeof offline.EditorState.create, 'function')
  assert.equal(typeof offline.EditorView, 'function')
  assert.equal(offline.katex.version, '0.19.1')
  assert.equal(offline.katexCss, asset.katexCss)
  assert.match(offline.katex.renderToString(raw`\frac{a}{b}`), /<math\b/u)
  const fonts = [...offline.katexCss.matchAll(/url\(([^()]*)\)/gu)].map(match => match[1])
  assert.equal(fonts.length, 20)
  assert.equal(new Set(fonts).size, 20)
  assert.equal(offline.katexCss.match(/@font-face\b/gu)?.length, fonts.length)
  assert.doesNotMatch(offline.katexCss, /@import\b/iu)
  for (const font of fonts) {
    const match = /^data:font\/woff2;base64,([A-Za-z0-9+/]+=*)$/u.exec(font)
    assert.ok(match, font.slice(0, 80))
    assert.equal(Buffer.from(match[1], 'base64').subarray(0, 4).toString('ascii'), 'wOF2')
  }
})

test('document numbering continues across separate widgets and matches real KaTeX output', () => {
  const note = source(raw`\begin{equation}a=b\end{equation}`, raw`\begin{align}c&=d\\[.5em]e&=f\end{align}`,
    raw`\begin{gather}g=h\\ i=j\end{gather}`)
  const formulae = all(note)
  assert.deepEqual(formulae.map(latex => tagColumn(rendered(latex))), ['(1)', '(2)(3)', '(4)(5)'])
  assert.deepEqual(formulae.map(latex => tagCount(rendered(latex))), [0, 0, 0])
  const scan = denNoteScan(note)
  const plan = denPlanNoteMath(scan.math)
  // Positions are an independently queryable complete document plan: the
  // active source widget and the first page of widgets need never mount.
  assert.equal(tagColumn(rendered(plan.get(scan.math.at(-1).from))), '(4)(5)')
  assert.deepEqual(denPlanNoteMath([...scan.math].reverse()), plan)
  for (const token of scan.math) assert.equal(note.slice(token.bodyFrom, token.bodyTo), token.latex)
})

test('attached display fences do not consume following prose or change source on numbering', () => {
  const tex = raw`\begin{align}a&=b\\c&=d\end{align}`
  const original = `Intro\n\n$$${tex}$$\n\nAfter $x$.\n\n\n`
  const scan = denNoteScan(original), plan = denPlanNoteMath(scan.math)
  assert.deepEqual(scan.math.map(t => t.kind), ['block', 'inline'])
  assert.equal(original.slice(scan.math[0].bodyFrom,scan.math[0].bodyTo), tex)
  assert.equal(tagColumn(rendered(plan.get(scan.math[0].from))), '(1)(2)')
  assert.equal(original.slice(scan.math[0].to), '\n\nAfter $x$.\n\n\n')
})

test('explicit tags, tag*, notag/nonumber and starred environments do not consume automatic numbers', () => {
  const note = source(
    raw`\begin{equation}x+1\notag\end{equation}`,
    raw`\begin{align} a&=b\tag{A} \\ c&=d\notag \\ e&=f\tag*{B} \\ g&=h\nonumber \\ i&=j \end{align}`,
    raw`\begin{align*} a&=b \\ c&=d\tag{C}\end{align*}`,
    raw`\begin{equation*} x=y\end{equation*}`, raw`x=y`,
    raw`\begin{equation}\tag *{Q} x=y\end{equation}`,
    raw`\begin{equation}x=y\end{equation}`)
  assert.deepEqual(all(note).map(latex => tagColumn(rendered(latex))), ['', '(A)B(1)', '(C)', '', '', 'Q', '(2)'])
})

test('nested arrays, groups, comments, trailing breaks and alignat arguments preserve the row model', () => {
  const note = source(
    raw`\begin{alignat}{2}
   a &= \begin{pmatrix}1\\2\end{pmatrix} & x &= {y} \\*[1ex]
   b &= z & w &= v % ignore \\ and \notag
   \\
   \end{alignat}`,
    raw`\begin{equation}\begin{split}f&=a+b\\&+c\label{eq:split}\end{split}\end{equation}`,
    raw`\begin{multline} a+b+c \\ + d + e \end{multline}`,
    raw`\begin{flalign} x &= y && \cr p &= q && \end{flalign}`, raw`\eqref{eq:split}`)
  const tags = all(note).map(latex => rendered(latex))
  assert.deepEqual(tags.map(tagColumn), ['(1)(2)', '(3)', '(4)', '(5)(6)', ''])
  assert.match(htmlPart(tags.at(-1)).replace(/<[^>]+>/gu, ''), /\(3\)/u)
})

test('labels and forward refs scope to their document; duplicate and missing labels are deterministic', () => {
  const note = `${raw`$\eqref{eq:later},\ref{eq:manual},\eqref{eq:missing}$`}\n\n${source(
    raw`\begin{align}\label{eq:later}x &= y \\ p &= q\tag*{Q}\label{eq:manual} \\ u &= v\notag\label{eq:missing}\end{align}`,
    raw`\begin{equation}a=b\label{eq:later}\end{equation}`,
  )}`
  const latex = all(note)
  const content = htmlPart(rendered(latex[0], false)).replace(/<[^>]+>/gu, '')
  assert.match(content, /\(1\),Q,\(\?\?\)/u)
  assert.equal(all(String.raw`$\eqref{eq:later}$`)[0], raw`\text{(??)}`)
  assert.deepEqual(latex.slice(1).map(body => tagColumn(rendered(body))), ['(1)Q', '(2)'])
})

test('scanner protects frontmatter and fenced code, and ignores unfinished equation during editing', () => {
  const note = `---\nmath: "$hidden$"\n---\n\n\`\`\`tex\n${source(raw`\begin{equation}hidden\end{equation}`)}\n\`\`\`\n\n${source(raw`\begin{equation}x\end{equation}`)}\n\n$$\n${raw`\begin{equation}incomplete`}`
  const scan = denNoteScan(note)
  const map = denPlanNoteMath(scan.math)
  assert.equal(map.size, 1)
  assert.equal(tagColumn(rendered([...map.values()][0])), '(1)')
})

test('preview uses trust:false and one x-only scrollbar policy for an entire display', () => {
  const node = {}, href = raw`\href{https://example.test}{redirection}`
  let options
  assert.throws(() => denRenderNoteMath({ render(latex, target, opts) {
    assert.equal(latex, href)
    assert.equal(target, node)
    options = opts
    katex.renderToString(latex, opts)
    throw Error('fallback test')
  } }, node, href, true))
  assert.equal(options.trust, false)
  assert.equal(options.throwOnError, true)
  assert.equal(options.maxExpand, 256)
  assert.doesNotMatch(katex.renderToString(href, { ...options, throwOnError: false }), /<a[ >]/u)
  assert.match(DEN_NOTE_MATH_CSS, /\.kden-note-math\{font-size:84%/u)
  assert.match(DEN_NOTE_MATH_CSS, /katex-html>\.katex-tag\{position:static/u)
  const styleHost = readFileSync(new URL('../src/den-note-view.mjs', import.meta.url), 'utf8')
  assert.match(styleHost, /\(ready \?\? ''\) \+ DEN_NOTE_MATH_CSS/u, 'Desk overrides the pinned absolute tag position after vendor CSS')
  assert.match(DEN_NOTE_MATH_CSS, /overflow-x:auto;overflow-y:hidden/u)
  assert.doesNotMatch(DEN_NOTE_MATH_CSS, /overflow(?:-x|-y)?:scroll|overflow-y:auto|#[\da-f]{3,8}\b/iu)
})
