import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as tick } from 'node:timers/promises'
import * as engine from '../src/vendor/pdf/pdf.min.mjs'
import { createDenFileRuntime } from '../src/den-file-model.mjs'
import { denNativeDocumentClient } from '../src/den-native-document-client.mjs'
import { denPdfDocumentOptions, denPdfSource, denPdfText } from '../src/den-pdf-model.mjs'

// All offsets are byte offsets because the fixture uses ASCII only. Keep the
// page descriptions together but spread the streams and xref across ranges.
function paper() {
  const count = 500, offsets = [0], streams = []
  let pdf = '%PDF-1.7\n'
  const object = (id, value) => {
    offsets[id] = pdf.length
    pdf += `${id} 0 obj\n${value}\nendobj\n`
  }
  object(1, '<< /Type /Catalog /Pages 2 0 R >>')
  const kids = Array.from({ length: count }, (_, i) => `${4 + i} 0 R`).join(' ')
  object(2, `<< /Type /Pages /Count ${count} /Kids [${kids}] /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> >>`)
  object(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
  for (let i = 0; i < count; i++) object(4 + i, `<< /Type /Page /Parent 2 0 R /Contents ${4 + count + i} 0 R >>`)
  for (let i = 0; i < count; i++) {
    pdf += ' '.repeat(8192) + '\n'
    const text = `BT /F1 14 Tf 72 700 Td (Page ${i + 1}) Tj ET\n`
    streams.push(pdf.length)
    object(4 + count + i, `<< /Length ${text.length} >>\nstream\n${text}endstream`)
  }
  pdf += ' '.repeat(256 * 1024) + '\n'
  const xref = pdf.length
  pdf += `xref\n0 ${offsets.length}\n0000000000 65535 f \n`
  for (const offset of offsets.slice(1)) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`
  pdf += `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return { bytes: new TextEncoder().encode(pdf), streams, xref }
}

const { bytes, streams, xref } = paper()

async function bind(t) {
  const file = { name: 'paper.pdf', path: '/fixture/paper.pdf', type: 'pdf' }
  const sheet = { id: 'paper', kind: 'file', file }
  const reads = [], disk = { version: 'v1' }
  const bridge = {
    version: 2, pick: assert.fail, save: assert.fail,
    stat: () => ({ ...file, version: disk.version, size: bytes.length }),
    async read({ path, version, offset, length }) {
      assert.equal(path, file.path)
      reads.push({ version, offset, length })
      if (disk.gate) await disk.gate
      if (version !== disk.version) throw Error('desk-document/conflict')
      return bytes.slice(offset, offset + length)
    },
  }
  const client = denNativeDocumentClient({ location: new URL('dsh-app://app/'), navigator: { platform: 'MacIntel' }, crypto, dshDeskDocuments: bridge })
  const runtime = createDenFileRuntime({ pollMs: Infinity })
  t.after(() => runtime.dispose())
  assert.ok(await runtime.bind(sheet, client.restore(file)))
  const source = runtime.view(sheet).getSnapshot().bytes
  assert.equal(source.byteLength, bytes.length)
  assert.equal(reads.length, 1)
  assert.equal(reads[0].offset, 0)
  assert.equal(reads[0].length, source.initial.length)
  return { source, reads, disk }
}

test('the bundled PDF.js opens a 500-page local PDF and jumps directly to a distant stream without a full read', { timeout: 15000 }, async t => {
  const { source, reads } = await bind(t)
  const covered = at => reads.some(({ offset, length }) => offset <= at && at < offset + length)
  const total = () => reads.reduce((sum, r) => sum + r.length, 0)
  const url = new URL('../src/vendor/pdf/pdf.worker.min.mjs', import.meta.url).href
  const previous = engine.GlobalWorkerOptions.workerSrc
  t.after(() => { engine.GlobalWorkerOptions.workerSrc = previous })
  engine.GlobalWorkerOptions.workerSrc = url
  const worker = engine.PDFWorker.create({})
  const failure = Promise.withResolvers()
  const input = denPdfSource(engine, source, failure.reject)
  let task
  try {
    task = engine.getDocument({ ...denPdfDocumentOptions(undefined, worker, url), ...input })
    const doc = await Promise.race([task.promise, failure.promise])
    assert.equal(doc.numPages, 500)
    const text = async n => denPdfText((await (await doc.getPage(n)).getTextContent()).items).trim()
    assert.equal(await Promise.race([text(1), failure.promise]), 'Page 1')
    assert.ok(covered(xref))
    assert.ok(!covered(streams[499]))
    const first = total()
    assert.ok(first < bytes.length / 2)
    assert.equal(await Promise.race([text(500), failure.promise]), 'Page 500')
    assert.ok(covered(streams[499]))
    assert.ok(!covered(streams[249]))
    assert.ok(total() < bytes.length / 2)
    assert.ok(reads.every(r => r.version === 'v1'))
    assert.equal(source.initial.length, reads[0].length) // The worker must not detach our reusable prefix.
    t.diagnostic(`first page: ${first} bytes, after jump: ${total()} of ${bytes.length} bytes`)
  } finally {
    input.range.abort()
    try { await task?.destroy() } finally { worker.destroy() }
  }
})

test('a changed local version fails the original transport once and never delivers replacement bytes', async t => {
  const { source, disk, reads } = await bind(t)
  const errors = [], delivered = []
  const { range } = denPdfSource(engine, source, error => errors.push(error.code))
  range.onDataRange = (begin, data) => delivered.push([begin, data.length])
  disk.version = 'v2'
  range.requestDataRange(xref, bytes.length)
  await tick()
  range.requestDataRange(streams[499], streams[499] + 100)
  await tick()
  assert.deepEqual(errors, ['fileConflict'])
  assert.deepEqual(delivered, [])
  assert.deepEqual(reads.map(r => r.version), ['v1', 'v1'])
})

test('aborting in-flight PDF transport prevents further native chunks, late delivery, and failure UI', async t => {
  const { source, disk, reads } = await bind(t)
  const gate = Promise.withResolvers(), events = []
  disk.gate = gate.promise
  const { range } = denPdfSource(engine, source, error => events.push(error))
  range.onDataRange = begin => events.push(begin)
  range.requestDataRange(source.initial.length, source.initial.length + 1024 * 1024)
  assert.equal(reads.length, 2)
  range.abort()
  gate.resolve()
  await tick()
  range.requestDataRange(xref, bytes.length)
  await tick()
  assert.equal(reads.length, 2)
  assert.deepEqual(events, [])
})
