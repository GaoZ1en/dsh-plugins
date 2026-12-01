import assert from 'node:assert/strict'
import test from 'node:test'
import { denNoteProject, denNoteScan } from '../src/den-note-engine.mjs'
import { denCaptureNotePosition, denPrepareNotePosition, denReadNotePosition, denRestoreNotePosition } from '../src/den-note-position.mjs'

const prepare = text => denPrepareNotePosition(text, denNoteScan(text).headings)

test('normalized mixed EOL and UTF-16 source round trip the exact top row and optional caret', () => {
  const text = denNoteProject('\uFEFF# Note\r\n段落 🌱 $x$\r\n\rEnd').text
  const caret = text.indexOf('🌱') + 2
  const prior = prepare(text)
  const record = denCaptureNotePosition(prior, { topLine: 2, rowOffset: 8.25, caret, anchor: 0, selectedText: text })
  const later = denPrepareNotePosition(`${text}`)
  assert.deepEqual(denRestoreNotePosition(later, JSON.parse(JSON.stringify(record))), { topLine: 2, rowOffset: 8.25, caret, exact: true })
  assert.deepEqual(denRestoreNotePosition(later, denCaptureNotePosition(prior, { topLine: 2 })), { topLine: 2, rowOffset: 0, exact: true })
  assert.deepEqual(denRestoreNotePosition(later, denCaptureNotePosition(prior, { topLine: 1, caret: 0 })), { topLine: 1, rowOffset: 0, caret: 0, exact: true })
  assert.equal(Object.hasOwn(record, 'anchor'), false)
  assert.equal(Object.hasOwn(record, 'selectedText'), false)
  assert.notEqual(prior.hash1, later.hash2)
})

test('external edits including same-length changes use the nearest recognizable heading without a stale caret', () => {
  const original = prepare('# Start\nText\n\n## HiddenTitle ###\nline a\nline b\n')
  const record = denCaptureNotePosition(original, { topLine: 6, rowOffset: 160, caret: original.length })
  const changed = prepare('Updated\nin another editor\n\n# Start\nText\n\n## HiddenTitle\nline a\nline c\n')
  assert.deepEqual(denRestoreNotePosition(changed, record), { topLine: 7, rowOffset: 0, exact: false })
  assert.deepEqual(denRestoreNotePosition(prepare('# Start\nText\n\n## HiddenTitle ###\nline a\nline c\n'), record), { topLine: 4, rowOffset: 0, exact: false })
  const serialized = JSON.stringify(record)
  assert.doesNotMatch(serialized, /HiddenTitle|Start|line a/)
  assert.ok(Object.values(record.heading).every(Number.isInteger))
})

test('the same ancestor path wins over a nearer duplicate heading; same-path ties use proximity', () => {
  const old = prepare('# Far\n\n## Results\nparagraph\n# Near\n\n## Results\ncontents\n')
  const record = denCaptureNotePosition(old, { topLine: 8 })
  const changed = prepare('# Far\n\n\n\n\n\n## Results\nfar contents\n# Near\n\n\n## Results\nnew near contents\n')
  assert.deepEqual(denRestoreNotePosition(changed, record), { topLine: 12, rowOffset: 0, exact: false })
  const repeats = prepare('# Near\n## Results\nfirst\n\n\n\n\n## Results\nsecond\n')
  assert.equal(denRestoreNotePosition(repeats, record).topLine, 8)
  const moved = prepare('# New parent\n## Results\nmoved\n')
  assert.equal(denRestoreNotePosition(moved, record).topLine, 2)
})

test('scanner-supplied headings exclude YAML and backtick/tilde fenced examples', () => {
  const text = '---\n# yaml heading\n---\n# Section\n```text\n## Fence example\n```\n~~~\n## Also fence\n~~~\nparagraph'
  const model = prepare(text)
  assert.equal(denCaptureNotePosition(model, { topLine: 2 }).heading, undefined)
  const record = denCaptureNotePosition(model, { topLine: 11 })
  assert.equal(record.heading.line, 4)
  const changed = '# Foreword\n## Fence example\n\n' + text.slice(text.indexOf('# Section'))
  assert.equal(denRestoreNotePosition(prepare(changed), record).topLine, 4)
})

test('missing or unmatched headings keep a reasonable row and clamp to the new line count', () => {
  const record = denCaptureNotePosition(prepare('# Removed\n\none\ntwo\nthree'), { topLine: 5, rowOffset: 24, caret: 12 })
  assert.deepEqual(denRestoreNotePosition(prepare('# Replacement\n\nshort'), record), { topLine: 1, rowOffset: 0, exact: false })
  const plain = denCaptureNotePosition(prepare('alpha\nbeta\ngamma'), { topLine: 2 })
  assert.deepEqual(denRestoreNotePosition(prepare('other\nplain\ntext'), plain), { topLine: 2, rowOffset: 0, exact: false })
  assert.deepEqual(denRestoreNotePosition(prepare(''), plain), { topLine: 1, rowOffset: 0, exact: false })
})

test('reject malformed persisted records and strip unknown fields, including nested text', () => {
  const model = prepare('# a\nb')
  const record = denCaptureNotePosition(model, { topLine: 9, rowOffset: 10_000, caret: -1 })
  assert.equal(record.topLine, 2)
  assert.equal(record.rowOffset, 10_000)
  assert.equal(denCaptureNotePosition(model, { topLine: 1, rowOffset: 50_000_000 }).rowOffset, 16_777_216)
  assert.equal(record.caret, undefined)
  assert.deepEqual(denReadNotePosition({ ...record, heading: { ...record.heading, title: 'private' }, text: 'private' }), record)
  assert.deepEqual(denReadNotePosition(JSON.parse(JSON.stringify(record))), record)
  for (const bad of [null, [], {}, { ...record, v: 2 }, { ...record, hash1: -1 }, { ...record, hash2: 2 ** 32 }, { ...record, topLine: 0 },
    { ...record, topLine: 1.1 }, { ...record, length: 4 * 1024 * 1024 + 1 }, { ...record, caret: 20 }, { ...record, caret: null },
    { ...record, rowOffset: -1 }, { ...record, rowOffset: NaN }, { ...record, rowOffset: Infinity }, { ...record, rowOffset: '3' },
    { ...record, heading: { ...record.heading, title1: null } }, { ...record, heading: { ...record.heading, line: 3 } }]) {
    assert.equal(denReadNotePosition(bad), null)
    assert.equal(denRestoreNotePosition(model, bad), null)
  }
  assert.equal(denCaptureNotePosition(model, { topLine: 0 }), null)
  assert.equal(denCaptureNotePosition(model, { topLine: 1, rowOffset: Infinity }), null)
  assert.equal(denCaptureNotePosition(model, { topLine: 1, rowOffset: -.25 }).rowOffset, 0)
})

test('the full 4MiB document still hashes to the tail, including a heading, without storing raw content', () => {
  const limit = 4 * 1024 * 1024
  const tail = '\n# Finish\nthe end'
  const prefix = 'p'.repeat(limit - tail.length)
  const text = prefix + tail
  const model = prepare(text)
  assert.equal(model.length, limit)
  assert.equal(model.lines, 3)
  const record = denCaptureNotePosition(model, { topLine: 3, rowOffset: 6, caret: limit })
  assert.equal(record.heading.line, 2)
  assert.deepEqual(denRestoreNotePosition(prepare(text), record), { topLine: 3, rowOffset: 6, caret: limit, exact: true })
  assert.deepEqual(denRestoreNotePosition(prepare(prefix + tail.slice(0, -1) + '!'), record), { topLine: 2, rowOffset: 0, exact: false })
  assert.ok(JSON.stringify(record).length < 300)
  assert.equal(denPrepareNotePosition(text + '!'), null)
})
