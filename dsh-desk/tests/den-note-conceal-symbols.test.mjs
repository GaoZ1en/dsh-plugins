import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import assets from '../src/vendor/note/editor.cjs'
import {
  DEN_CONCEAL_SYMBOLS, DEN_CONCEAL_GREEK, DEN_CONCEAL_NOT,
  DEN_CONCEAL_BRACKETS, DEN_CONCEAL_SIZED_BRACKETS, DEN_CONCEAL_OPERATORS,
  DEN_CONCEAL_FRACTIONS, DEN_CONCEAL_SPACING, DEN_CONCEAL_SOURCE_TABLES,
  DEN_CONCEAL_SYMBOL_DISPOSITIONS, DEN_CONCEAL_KATEX_LITERAL, DEN_CONCEAL_KATEX_UNSIZED,
} from '../src/den-note-conceal-symbols.mjs'

// Independently extracted from the pinned upstream 1.14.5 source file, in
// canonical lexicographic key order; compare both keys and exact glyphs offline.
const upstream = {
  cmd_symbols: [565, 'ecb08e36199c12098ffaa0351bf4dee0788af281a7c77dbc8ac867a9f7581899'],
  greek: [96, '663d1d97babfcaf939b10544a00f26fa5a4e046adae79ff77470bd3cee99943a'],
  not_remap: [42, 'e6b63d9bf36c907f6d2c82901c93a5f71b43bef13f7c38bee5504269be025455'],
  operators: [33, '2251ce3dbe8850c307355f376ad8740d1b226079736f36f19d113c50af552a33'],
  brackets: [29, 'd811614a6452352f699b721860e550221973d089e0d8e0dc86023f4a2328021e'],
  leftrightBrackets: [12, '6db4d0865d5a04636a49f28a22cf8589093d26af848b50d58377c47b7f3be5e1'],
  fractions: [14, '329a4ccf163a072a03e9cb52875d352775a4c50ed9ae5a3078dcdc7b44b27bb7'],
}

function canonicalEntries(name, data) {
  const pairs = name === 'operators' ? data.map(key => [key, true])
    : Object.entries(data).map(([key, glyph]) => [name === 'not_remap' ? key.slice(1) : key, glyph])
  return pairs.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
}

test('inventories exact 1.14.5 source keys and values, including non-rendering rows', () => {
  assert.deepEqual(Object.keys(DEN_CONCEAL_SOURCE_TABLES).sort(), Object.keys(upstream).sort())
  for (const [name, [count, digest]] of Object.entries(upstream)) {
    const pairs = canonicalEntries(name, DEN_CONCEAL_SOURCE_TABLES[name])
    assert.equal(pairs.length, count, name)
    assert.equal(createHash('sha256').update(JSON.stringify(pairs)).digest('hex'), digest, name)
  }
  const symbolKeys = new Set([...Object.keys(DEN_CONCEAL_SOURCE_TABLES.cmd_symbols), ...Object.keys(DEN_CONCEAL_SOURCE_TABLES.greek)])
  assert.equal(symbolKeys.size, 661)
})

test('accounts for each source symbol as literal, overridden, or explicitly excluded', () => {
  const raw = { ...DEN_CONCEAL_SOURCE_TABLES.cmd_symbols, ...DEN_CONCEAL_SOURCE_TABLES.greek }
  const excluded = []
  for (const [name, sourceGlyph] of Object.entries(raw)) {
    const decision = DEN_CONCEAL_SYMBOL_DISPOSITIONS[name]
    if (decision) {
      assert.ok(decision.reason.length, name)
      assert.notEqual(decision.glyph, sourceGlyph, name)
      if (decision.glyph === null) {
        assert.equal(Object.hasOwn(DEN_CONCEAL_SYMBOLS, name), false, name)
        excluded.push(name)
        continue
      }
    }
    assert.equal(DEN_CONCEAL_SYMBOLS[name], decision ? decision.glyph : sourceGlyph, name)
  }
  assert.deepEqual(excluded.sort(), ['!', '\\', 'choose', 'displaystyle', 'middle', 'negthinspace', 'notChar', 'textcompwordmark'].sort())
  assert.ok(Object.keys(DEN_CONCEAL_SYMBOL_DISPOSITIONS).every(name => Object.hasOwn(raw, name)))
  assert.deepEqual(Object.keys(DEN_CONCEAL_SYMBOLS).filter(name => !Object.hasOwn(raw, name)).sort(), [' ', 'medspace', 'thickspace'])
  for (const map of [DEN_CONCEAL_SYMBOLS, DEN_CONCEAL_GREEK, DEN_CONCEAL_NOT, DEN_CONCEAL_BRACKETS, DEN_CONCEAL_SIZED_BRACKETS, DEN_CONCEAL_FRACTIONS]) {
    assert.ok(Object.isFrozen(map))
    assert.equal(map.toString, undefined)
    assert.ok(Object.values(map).every(glyph => typeof glyph === 'string' && glyph && !/[\r\n\u200c]/u.test(glyph)))
  }
  assert.equal(DEN_CONCEAL_SYMBOLS.limits, undefined)
})

test('keeps Desk symbol and spacing choices while retaining textual and Greek aliases', () => {
  assert.equal(DEN_CONCEAL_SYMBOLS.cdot, '·')
  assert.equal(DEN_CONCEAL_SYMBOLS.cdotp, '⋅')
  assert.equal(DEN_CONCEAL_SYMBOLS.sqrt, '√')
  assert.equal(DEN_CONCEAL_SYMBOLS.Bbbk, '𝕜')
  assert.equal(DEN_CONCEAL_SYMBOLS.nleqslant, '⩽\u0338')
  assert.equal(DEN_CONCEAL_SYMBOLS.ngeqslant, '⩾\u0338')
  assert.equal(DEN_CONCEAL_SYMBOLS.textcopyleft, '🄯')
  assert.equal(DEN_CONCEAL_SYMBOLS.textbackslash, '\\')
  assert.equal(DEN_CONCEAL_GREEK.phi, 'ϕ')
  assert.equal(DEN_CONCEAL_GREEK.varphi, 'φ')
  assert.equal(DEN_CONCEAL_GREEK.varTheta, 'Θ')
  assert.equal(DEN_CONCEAL_GREEK.upvartheta, 'ϑ')
  assert.equal(DEN_CONCEAL_GREEK.varnothing, '∅')
  const widths = { ',': '\u2009', ':': '\u205f', '>': '\u205f', ';': '\u2005', ' ': ' ',
    thinspace: '\u2009', medspace: '\u205f', thickspace: '\u2005', enspace: '\u2002', quad: '\u2003', qquad: '\u2003\u2003' }
  assert.deepEqual({ ...DEN_CONCEAL_SPACING }, widths)
  for (const [name, glyph] of Object.entries(widths)) assert.equal(DEN_CONCEAL_SYMBOLS[name], glyph)
})

test('keeps not, named operators, and brackets in their respective parser contexts', () => {
  assert.equal(Object.keys(DEN_CONCEAL_NOT).length, 42)
  assert.ok(Object.keys(DEN_CONCEAL_NOT).every(key => /^\\[A-Za-z]+$/u.test(key)))
  assert.equal(DEN_CONCEAL_NOT['\\in'], '∉')
  assert.equal(DEN_CONCEAL_NOT['\\nonsense'], undefined)
  assert.ok(DEN_CONCEAL_OPERATORS instanceof Set)
  assert.deepEqual([...DEN_CONCEAL_OPERATORS].sort(), DEN_CONCEAL_SOURCE_TABLES.operators)
  assert.equal(DEN_CONCEAL_OPERATORS.has('mod'), true)
  assert.equal(DEN_CONCEAL_SYMBOLS.mod, undefined)
  assert.deepEqual(DEN_CONCEAL_BRACKETS, DEN_CONCEAL_SOURCE_TABLES.brackets)
  for (const [name, glyph] of Object.entries(DEN_CONCEAL_BRACKETS)) assert.equal(DEN_CONCEAL_SIZED_BRACKETS['\\' + name], glyph)
  for (const [raw, glyph] of Object.entries(DEN_CONCEAL_SOURCE_TABLES.leftrightBrackets)) {
    assert.equal(DEN_CONCEAL_SIZED_BRACKETS[raw], raw === '.' ? undefined : glyph)
  }
  assert.equal(DEN_CONCEAL_SYMBOLS.gt, '>')
  assert.equal(DEN_CONCEAL_SIZED_BRACKETS['\\gt'], '⟩')
  assert.equal(DEN_CONCEAL_SYMBOLS.backslash, '∖')
  assert.equal(DEN_CONCEAL_SIZED_BRACKETS['\\backslash'], '\\')
  assert.equal(DEN_CONCEAL_SIZED_BRACKETS['\\|'], '‖')
  assert.equal(DEN_CONCEAL_SIZED_BRACKETS['|'], '|')
})

test('every symbol and delimiter has an explicit disposition against the bundled KaTeX', () => {
  const { katex } = assets
  const opts = { throwOnError: true, strict: 'ignore', trust: false }
  const reject = (formula) => { try { katex.renderToString(formula, opts); return false } catch { return true } }
  const plain = new Set([...Object.keys(DEN_CONCEAL_SYMBOLS), ...Object.keys(DEN_CONCEAL_BRACKETS)])
  assert.deepEqual([...plain].filter(name => reject(`x\\${name}${name === 'sqrt' ? '{x}' : '{}'}y`)).sort(), [...DEN_CONCEAL_KATEX_LITERAL].sort())
  assert.deepEqual(Object.keys(DEN_CONCEAL_SIZED_BRACKETS).filter(raw => reject(`\\left${raw} x\\right.`)).sort(),
    [...new Set([...DEN_CONCEAL_KATEX_LITERAL, ...DEN_CONCEAL_KATEX_UNSIZED])].map(name => '\\' + name)
      .filter(raw => Object.hasOwn(DEN_CONCEAL_SIZED_BRACKETS, raw)).sort())
  for (const raw of Object.keys(DEN_CONCEAL_NOT)) assert.equal(reject(`x\\not ${raw} y`), false, raw)
})

test('ships vulgar fractions as a separate opt-in catalog, not bare command replacements', () => {
  assert.deepEqual(DEN_CONCEAL_FRACTIONS, DEN_CONCEAL_SOURCE_TABLES.fractions)
  assert.equal(DEN_CONCEAL_FRACTIONS['{1}{2}'], '½')
  assert.equal(DEN_CONCEAL_SYMBOLS['{1}{2}'], undefined)
  for (const name of ['frac', 'tfrac', 'dfrac']) assert.equal(DEN_CONCEAL_SYMBOLS[name], undefined)
})
