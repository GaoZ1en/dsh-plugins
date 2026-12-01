import assert from 'node:assert/strict'
import test from 'node:test'
import { denLocalNoteLinkPath, denNoteLinkPath, denLoadNoteRaster, denVerifyNoteLink } from '../src/den-note-links.mjs'

const source = { kind: 'workspace', path: 'Notes/current.md', sessionId: 'owner', root: '/work' }

test('explicit native links resolve dot segments and hidden names up to the filesystem root', () => {
  const note = '/notes/ch1/current.md'
  for (const [value, expected] of [['../shared.md', '/notes/shared.md'], ['.private.md', '/notes/ch1/.private.md'],
    ['./sub/a%20b.pdf#page', '/notes/ch1/sub/a b.pdf'], ['../../at-root.md', '/at-root.md'], ['../../../at-root.md', '/at-root.md']]) {
    assert.equal(denLocalNoteLinkPath(note, value), expected)
  }
  for (const invalid of ['/private.md', 'file:///private.md', 'https://x.invalid/a.md', '%2fprivate.md', 'alias%5cevil.md', 'dir/', 'bad%00.md']) {
    assert.equal(denLocalNoteLinkPath(note, invalid), null)
  }
  assert.equal(denLocalNoteLinkPath('not-native.md', 'sibling.md'), null)
})

test('workspace note anchors cannot turn into absolute or out-of-workspace paths', () => {
  assert.equal(denNoteLinkPath(source, '../Images/example%20one.png', { raster: true }), 'Images/example one.png')
  assert.equal(denNoteLinkPath(source, 'Reference#Section', { wiki: true }), 'Notes/Reference.md')
  for (const path of ['../../private.md', '/secret.md', 'https://ex.invalid/test.md', '%2fsecret.md', '../.private.md', 'alias%5cevil.md']) assert.equal(denNoteLinkPath(source, path), null)
})

test('attachment reads are bounded and fail closed on canonical path or revision mismatch', async () => {
  const path = 'asset.png'
  const data = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10, 0, 0)
  const val = full => ({ absolutePath: full, version: 'v1', bytes: data.length })
  const files = {
    async stat(id, relative) { assert.equal(id, 'owner'); return { ok: true, value: val('/work/' + relative) } },
    async readBytes(id, relative, opts) {
      assert.equal(id, 'owner'); assert.equal(relative, 'Notes/' + path); assert.deepEqual(opts.range, { offset: 0, length: data.length })
      return { ok: true, value: { ...val('/work/' + relative), offset: 0, data, eof: true } }
    },
  }
  const blob = await denLoadNoteRaster(files, source, path)
  assert.equal(blob.type, 'image/png')
  assert.equal(blob.size, data.length)
  assert.deepEqual(await denVerifyNoteLink(files, source, 'Reference', true), { kind: 'workspace', sessionId: 'owner', path: 'Notes/Reference.md' })
  assert.equal(await denLoadNoteRaster({ ...files, stat: async () => ({ ok: true, value: val('/elsewhere/another.png') }) }, source, path), null)
  assert.equal(await denLoadNoteRaster({ ...files, readBytes: async () => ({ ok: true, value: { ...val('/elsewhere/another.png'), offset: 0, data, eof: true } }) }, source, path), null)
})
