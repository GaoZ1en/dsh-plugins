import { denNoteScan } from './den-note-engine.mjs'

// These are matching hints, not cryptographic digests or file identities. They
// must never be used to authorize a read, pass a version check, or write a file.
const DEN_NOTE_POS_LIMIT = 4 * 1024 * 1024
const DEN_NOTE_POS_MAX_OFFSET = 16_777_216
const DEN_NOTE_POS_FNV = 0x811c9dc5
const DEN_NOTE_POS_JENKINS = 0x6d2b79f5
const DEN_NOTE_POS_HEADING_WIDTH = 5

function denNotePosFnv(hash, n) { return Math.imul(hash ^ n, 0x01000193) }
function denNotePosJenkins(hash, n) { hash += n; hash = (hash + (hash << 10)) | 0; return hash ^ (hash >>> 6) }
function denNotePosFinish(hash) { hash += hash << 3; hash ^= hash >>> 11; return (hash + (hash << 15)) >>> 0 }

function denNotePosTitle(title) {
  let a = DEN_NOTE_POS_FNV, b = DEN_NOTE_POS_JENKINS
  for (let i = 0; i < title.length; i++) {
    const code = title.charCodeAt(i)
    a = denNotePosFnv(a, code)
    b = denNotePosJenkins(b, code)
  }
  return [a >>> 0, denNotePosFinish(b)]
}

/** Prepare once per normalized document. Feed the preview scanner's headings
 * if available; don't derive headings from lines inside fences or frontmatter.
 * A dense heading index keeps even near-limit documents bounded. It contains
 * positions and hashes only, not raw lines, selected text, or caret geometry. */
export function denPrepareNotePosition(text, headings) {
  if (typeof text !== 'string' || text.length > DEN_NOTE_POS_LIMIT) return null
  const marks = Array.isArray(headings) ? headings : denNoteScan(text).headings
  const index = new Uint32Array(Math.min(marks.length, Math.ceil(text.length / 4)) * DEN_NOTE_POS_HEADING_WIDTH)
  const ancestry = new Array(7)
  let cursor = 0, used = 0, lines = 1, a = DEN_NOTE_POS_FNV, b = DEN_NOTE_POS_JENKINS
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    a = denNotePosFnv(a, code)
    b = denNotePosJenkins(b, code)
    if (code === 10) { lines++; continue }
    if ((i !== 0 && text.charCodeAt(i - 1) !== 10) || used === index.length) continue
    while (cursor < marks.length && (!Number.isSafeInteger(marks[cursor]?.from) || marks[cursor].from < i)) cursor++
    if (marks[cursor]?.from !== i) continue
    const { content, to, level } = marks[cursor++]
    const newline = text.indexOf('\n', i)
    if (!Number.isSafeInteger(content) || content <= i || content >= to || to !== (newline < 0 ? text.length : newline) || !denNotePosInt(level, 1, 6)) continue
    const title = text.slice(content, to).trim().replace(/[ \t]+/gu, ' ').replace(/(?:^| )#+$/u, '')
    if (!title) continue
    const [title1, title2] = denNotePosTitle(title)
    ancestry.fill(undefined, level)
    let parent = level - 1
    while (parent > 0 && !ancestry[parent]) parent--
    const [parent1, parent2] = ancestry[parent] ?? [DEN_NOTE_POS_FNV, DEN_NOTE_POS_JENKINS]
    const section1 = denNotePosFnv(denNotePosFnv(parent1, level), title1) >>> 0
    const section2 = denNotePosFinish(denNotePosJenkins(denNotePosJenkins(parent2, level), title2))
    ancestry[level] = [section1, section2]
    index.set([lines, title1, title2, section1, section2], used)
    used += DEN_NOTE_POS_HEADING_WIDTH
  }
  return { length: text.length, lines, hash1: a >>> 0, hash2: denNotePosFinish(b), index: index.subarray(0, used) }
}

function denNotePosInt(n, min, max) { return Number.isSafeInteger(n) && n >= min && n <= max }
const denNotePosHash = n => denNotePosInt(n, 0, 0xffffffff)
const denNotePosObject = row => Boolean(row && typeof row === 'object' && !Array.isArray(row))

/** Validate and copy a potentially old/corrupt local position. Persist only
 * these known numeric fields; extensions cannot smuggle arbitrary text. */
export function denReadNotePosition(value) {
  if (!denNotePosObject(value)) return null
  const { v, length, hash1, hash2, topLine, rowOffset, caret, heading } = value
  if (v !== 1 || !denNotePosInt(length, 0, DEN_NOTE_POS_LIMIT) || !denNotePosHash(hash1) || !denNotePosHash(hash2)
    || !denNotePosInt(topLine, 1, length + 1) || !Number.isFinite(rowOffset) || rowOffset < 0 || rowOffset > DEN_NOTE_POS_MAX_OFFSET
    || (caret !== undefined && !denNotePosInt(caret, 0, length))) return null
  const record = { v, length, hash1, hash2, topLine, rowOffset }
  if (caret !== undefined) record.caret = caret
  if (heading !== undefined) {
    if (!denNotePosObject(heading)) return null
    const { line, title1, title2, section1, section2 } = heading
    if (!denNotePosInt(line, 1, topLine) || ![title1, title2, section1, section2].every(denNotePosHash)) return null
    record.heading = { line, title1, title2, section1, section2 }
  }
  return record
}

/** topLine is a one-based source line; caret is a UTF-16 source offset.
 * The caret is optional and never records the other endpoint of a selection. */
export function denCaptureNotePosition(model, { topLine, rowOffset = 0, caret } = {}) {
  if (!model || !denNotePosInt(topLine, 1, Number.MAX_SAFE_INTEGER) || !Number.isFinite(rowOffset)) return null
  const { length, lines, hash1, hash2, index } = model
  const line = Math.min(lines, topLine)
  const record = { v: 1, length, hash1, hash2, topLine: line, rowOffset: Math.min(DEN_NOTE_POS_MAX_OFFSET, Math.max(0, rowOffset)) }
  if (denNotePosInt(caret, 0, length)) record.caret = caret
  let lo = 0, hi = index.length / DEN_NOTE_POS_HEADING_WIDTH
  while (lo < hi) {
    const mid = lo + ((hi - lo) >> 1)
    if (index[mid * DEN_NOTE_POS_HEADING_WIDTH] <= line) lo = mid + 1
    else hi = mid
  }
  if (lo) {
    const i = (lo - 1) * DEN_NOTE_POS_HEADING_WIDTH
    record.heading = { line: index[i], title1: index[i + 1], title2: index[i + 2], section1: index[i + 3], section2: index[i + 4] }
  }
  return record
}

/** If the source changed, prefer the same heading hierarchy and use source
 * distance to disambiguate repeats. Never apply a stale caret/visual offset. */
export function denRestoreNotePosition(model, value) {
  const record = denReadNotePosition(value)
  if (!model || !record) return null
  const { length, lines, hash1, hash2, index } = model
  const topLine = Math.min(lines, record.topLine)
  if (length === record.length && hash1 === record.hash1 && hash2 === record.hash2) {
    return { topLine, rowOffset: record.rowOffset, ...(record.caret !== undefined ? { caret: record.caret } : {}), exact: true }
  }
  const hint = record.heading
  let matchingLine = 0, distance = Infinity, hierarchy = false
  if (hint) for (let i = 0; i < index.length; i += DEN_NOTE_POS_HEADING_WIDTH) {
    if (index[i + 1] !== hint.title1 || index[i + 2] !== hint.title2) continue
    const sameSection = index[i + 3] === hint.section1 && index[i + 4] === hint.section2
    const nextDistance = Math.abs(index[i] - hint.line)
    if ((sameSection && !hierarchy) || (sameSection === hierarchy && nextDistance < distance)) {
      matchingLine = index[i]
      distance = nextDistance
      hierarchy = sameSection
    }
  }
  if (!matchingLine) {
    distance = 13 // Only fall back to a heading near the original viewport.
    for (let i = 0; i < index.length; i += DEN_NOTE_POS_HEADING_WIDTH) {
      const candidate = Math.abs(index[i] - topLine)
      if (candidate < distance) { matchingLine = index[i]; distance = candidate }
      if (index[i] > topLine && candidate >= distance) break
    }
  }
  return { topLine: matchingLine || topLine, rowOffset: 0, exact: false }
}
