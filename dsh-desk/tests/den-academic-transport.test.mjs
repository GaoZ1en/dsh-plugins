import assert from 'node:assert/strict'
import test from 'node:test'
import { apply, DEN_PDF_ASSET_BASE } from '../index.js'
import { denMakeWorkspaceReader } from '../src/den-file-access.mjs'
import { denWorkspaceChildren } from '../src/den-workspace-files.mjs'

const uri = 'https://app.example.test'

test('the Host publishes only the two fixed PDF dependency routes', async () => {
  const routes = new Map(), dispose = []
  const scope = { effect(fn) { dispose.push(fn()) }, webServer: { register(route) { routes.set(route.path, route); return () => routes.delete(route.path) } } }
  apply({ inject(keys, activate) { assert.deepEqual(keys, ['webServer']); activate(scope) } })
  try {
    assert.deepEqual([...routes.keys()], ['pdf.min.mjs', 'pdf.worker.min.mjs'].map(name => DEN_PDF_ASSET_BASE + name))
    for (const [path, route] of routes) {
      assert.equal(route.kind, 'exact')
      const script = await route.resource(new Request(uri + path))
      assert.equal(script.status, 200)
      assert.match(script.headers.get('content-type'), /^text\/javascript/u)
      assert.equal(script.headers.get('cross-origin-resource-policy'), 'same-origin')
      assert.ok((await script.arrayBuffer()).byteLength > 100000)
      assert.equal((await route.resource(new Request(uri + path, { method: 'POST' }))).status, 405)
    }
  } finally { dispose.forEach(off => off()) }
  assert.equal(routes.size, 0)
})

test('workspace preview uses one exact scoped relative path and coherent versioned chunks', async () => {
  const args = []
  const data = new Uint8Array([1, 2, 3, 4])
  const source = { kind: 'workspace', sessionId: 's-exact', path: 'Notes/test.pdf' }
  const read = denMakeWorkspaceReader(source, async (id, path, { range }) => {
    args.push([id, path, range.offset])
    const bytes = data.subarray(range.offset, range.offset + 2)
    return { ok: true, value: { bytes: 4, data: bytes, version: '1', offset: range.offset, eof: range.offset === 2 } }
  }, undefined, async () => ({ ok: true, value: { bytes: 4, version: '1' } }))
  const file = await read()
  assert.deepEqual(new Uint8Array(await file.arrayBuffer()), data)
  assert.equal(await read(), file)
  assert.deepEqual(args, [['s-exact', 'Notes/test.pdf', 0], ['s-exact', 'Notes/test.pdf', 2]])
  const bad = denMakeWorkspaceReader({ ...source, path: '../test.pdf' }, () => assert.fail('never cross the selected workspace'))
  await assert.rejects(bad(), /read-unavailable/u)
  assert.deepEqual(denWorkspaceChildren('Notes', { entries: [{ name: 'test.pdf', type: 'file' }, { name: 'link.md', type: 'other' }, { name: '.secret', type: 'directory' }] }),
    [{ title: 'test.pdf', path: 'Notes/test.pdf', type: 'pdf' }])
})
