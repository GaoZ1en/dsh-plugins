import pinyinVendor from './vendor/pinyin-pro-3.29.5/index.js'

// Local metadata only. One context-selected reading per character, never a Cartesian
// product of polyphones. Unknown characters remain literal (including astral Han).
const pinyinFold = text => text.normalize('NFKC').toLocaleLowerCase()

export function createPinyinIndex(text) {
  const normalized = pinyinFold(text)
  if (!/\p{Script=Han}/u.test(normalized)) return null
  const units = pinyinVendor.pinyin(normalized, { type: 'all', toneType: 'none', v: true })
    .filter(unit => !/^\s+$/u.test(unit.origin))
    .map(unit => {
      const literal = pinyinFold(unit.origin)
      const reading = unit.isZh ? pinyinFold(unit.pinyin) : literal
      return [...new Set([literal, reading, unit.isZh ? reading[0] : literal])]
    })
  return {
    units,
    full: units.map(unit => unit[1] ?? unit[0]).join(''),
    initials: units.map(unit => unit.at(-1)).join(''),
  }
}

export function matchesPinyin(index, term) {
  if (!index || !term) return false
  // The caller also checks literal metadata. These two common cases need no graph.
  if (index.full.includes(term) || index.initials.includes(term)) return true
  // A character is either literal, its full reading, or its first letter. Carry
  // only query offsets at each character boundary: O(text * query), not 3^text.
  let offsets = new Set()
  for (const alternatives of index.units) {
    offsets.add(0) // substring may begin at any metadata character
    const next = new Set()
    for (const offset of offsets) {
      for (const spelling of alternatives) {
        const remaining = term.length - offset
        if (remaining <= spelling.length && spelling.startsWith(term.slice(offset))) return true
        if (term.startsWith(spelling, offset)) next.add(offset + spelling.length)
      }
    }
    offsets = next
  }
  return false
}
