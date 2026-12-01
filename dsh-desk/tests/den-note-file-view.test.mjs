import test from 'node:test'
import assert from 'node:assert/strict'
import { createDenFileRuntime } from '../src/den-file-model.mjs'
import { createDenFileQuoteRouter } from '../src/den-file-quote.mjs'
import { denCaptureNoteQuote, denNoteDocumentPort, denNotePreferenceProps, denNoteWorkspaceMode, denSheetCommandRegistration } from '../src/den-file-view.mjs'
import { createDenNoteSource } from '../src/den-note-source.mjs'
import { createDenNotePrefs, DEN_NOTE_SETTINGS_I18N } from '../src/den-note-settings.mjs'
import { DEN_NOTE_MATH_INPUT_DEFAULTS } from '../src/den-note-math-input.mjs'
import { denNoteScan, denNoteTypedSnippet } from '../src/den-note-engine.mjs'

const name = 'Fixture.md', id = 'sheet', path = `/notes/${name}`
const native = { id, kind: 'file', file: { type: 'note', name, path } }
const workspace = { id, kind: 'file', file: { type: 'note', name, source: { kind: 'workspace', sessionId: 'session', path: 'Theory/' + name } } }
const engine = recovery => createDenFileRuntime({ autosaveMs: Infinity, pollMs: Infinity, recovery })
const portFor = (runtime, board) => denNoteDocumentPort(runtime, board.id, runtime.view(board).getSnapshot)

function disk(text) {
  let version = '1'; const writes = []
  return { writes, get text() { return text }, writeExternal(value) { text = value; version += '+' }, grant: { writeGranted: true, handle: {
    kind: 'file', name, path, isNativeDocument: true,
    async getFile() { const bytes = Buffer.from(text); return { name, size: bytes.length, lastModified: version, arrayBuffer: async () => bytes } },
    async saveVersion(expected, draft) {
      writes.push(expected)
      if (expected !== version) throw Object.assign(Error('stale'), { code: 'fileConflict' })
      text = draft; return version += '+'
    },
  } } }
}

test('file-view port quotes exact editor source and only saves the snapshot that owns the draft', async t => {
  const raw = '\ufeffA\r\n探针\r\n', file = disk(raw), runtime = engine(), router = createDenFileQuoteRouter()
  t.after(() => runtime.dispose()); t.after(() => router.dispose())
  assert.ok(await runtime.bind(native, file.grant))
  const port = portFor(runtime, native), opened = port.readCurrent()
  const source = createDenNoteSource({ snapshot: opened, readCurrent: port.readCurrent, commit: port.onChange, save: port.onSave })
  const value = source.selection({ from: 0, to: source.project.text.length })
  const offer = denCaptureNoteQuote(native.file, value, source.snapshot, port.readCurrent)
  const excerpts = []
  router.register('chosen-session', text => { excerpts.push(text); return true })
  assert.equal(offer.live() && router.insert('chosen-session', offer.quote), true)
  assert.deepEqual(excerpts, [name + '\n\nA\r\n探针\r\n'])
  assert.equal(port.onChange('missing revision'), false)
  assert.equal(port.onChange('copied revision', { ...opened }), false)
  const next = raw.replace('探针', '已改')
  assert.ok(port.onChange(next, opened))
  assert.equal(offer.live(), false)
  assert.equal(denCaptureNoteQuote(native.file, value, opened, port.readCurrent), null)
  assert.equal(port.onChange('stale edit', opened), false)
  assert.equal(await port.onSave(opened), false)
  assert.deepEqual(file.writes, [])
  assert.ok(await port.onSave(port.readCurrent()))
  assert.deepEqual(file.writes, ['1']); assert.equal(file.text, next)
  assert.equal(port.readCurrent().dirty, false)
})

test('conflict and reload keep drafts with the runtime; an old view cannot edit or save a recovered sheet', async t => {
  const file = disk('original'), recovery = new Map()
  let runtime = engine(recovery); t.after(() => runtime.dispose())
  assert.ok(await runtime.bind(native, file.grant))
  const previous = portFor(runtime, native)
  assert.ok(previous.onChange('unsaved', previous.readCurrent()))
  const dirty = previous.readCurrent()
  file.writeExternal('external')
  assert.equal(await previous.onSave(dirty), false)
  assert.equal(previous.readCurrent().conflict, true)
  await runtime.dispose(); runtime = engine(recovery)
  const recovered = portFor(runtime, native)
  assert.equal(recovered.readCurrent().text, 'unsaved'); assert.equal(recovered.readCurrent().recoveryPending, true)
  assert.equal(recovered.onChange('no grant', recovered.readCurrent()), false)
  assert.ok(await runtime.bind(native, file.grant))
  assert.equal(previous.onChange('retired', dirty), false)
  assert.equal(await previous.onSave(dirty), false)
  assert.equal(await recovered.onSave(recovered.readCurrent()), false)
  assert.equal(runtime.canClose(id), false); assert.equal(file.text, 'external')
  assert.ok(await runtime.reload(id, true)); assert.equal(recovered.readCurrent().text, 'external')
})

test('workspace note projection and related files use distinct read and stat grants', async t => {
  const runtime = engine(); t.after(() => runtime.dispose())
  const reader = async () => new File(['read only'], name)
  assert.ok(await runtime.bind(workspace, { reader }))
  const { readCurrent, onChange } = portFor(runtime, workspace), record = readCurrent()
  const quote = denCaptureNoteQuote(workspace.file, { text: 'read' }, record, readCurrent)
  assert.equal(onChange('no workspace writes', record), false)
  assert.equal(denNoteWorkspaceMode(record, false, true, true), 'hidden')
  assert.equal(denNoteWorkspaceMode(record, true, false, true), 'note')
  assert.equal(denNoteWorkspaceMode(record, true, true, false), 'note')
  assert.equal(denNoteWorkspaceMode(record, true, true, true), 'linked')
  assert.ok(runtime.releaseWorkspace(id, reader)); assert.equal(quote.live(), false)
  assert.equal(readCurrent().opened, false); assert.equal(readCurrent().text, '')
  assert.ok(await runtime.bind(workspace, disk('read only').grant))
  for (const canRead of [true, false]) assert.equal(denNoteWorkspaceMode(readCurrent(), canRead, true, true), 'note', 'picking a native original is not a grant for linked workspace files')
})

test('equation command registrations belong to each sheet and a retired registration cannot remove its replacement', () => {
  const registry = new Map(), calls = []
  const first = denSheetCommandRegistration(registry, 'first'), second = denSheetCommandRegistration(registry, 'second')
  const commands = key => ({ selectEquation: () => calls.push('select:' + key), boxEquation: () => calls.push('box:' + key) })
  const off = first(commands('retired')), offSecond = second(commands('second'))
  const offNew = first(commands('first')); off()
  registry.get('second').selectEquation(); registry.get('first').boxEquation()
  assert.deepEqual(calls, ['select:second', 'box:first'])
  offSecond(); offNew(); assert.equal(registry.size, 0)
})

test('file-view props forward live personal rule changes, path filters and the full CodeMirror behavior profile', () => {
  const values = new Map(), prefs = createDenNotePrefs({ getItem: key => values.get(key) ?? null, setItem: (key, val) => values.set(key, val) })
  const rule = replacement => JSON.stringify({ defaults: false, rules: [{ trigger: 'go', replacement, options: 'mA', includedPaths: ['Theory/*.md'] }] })
  const invoke = file => {
    const props = denNotePreferenceProps(file, prefs.getSnapshot()), text = '$g$'
    return denNoteTypedSnippet(text, 2, 2, 'o', props.snippetRules, denNoteScan(text), { path: props.snippetPath })?.text
  }
  assert.equal(prefs.set(rule('X'), { concealEnabled: true, mathPreviewEnabled: false }).error, null)
  assert.equal(invoke(workspace.file), 'X'); assert.equal(invoke(native.file), undefined)
  const math = denNotePreferenceProps(workspace.file, prefs.getSnapshot()).mathSettings
  assert.equal(math.concealEnabled, true); assert.equal(math.mathPreviewEnabled, false)
  for (const option of Object.keys(DEN_NOTE_MATH_INPUT_DEFAULTS)) {
    assert.ok(option in math)
    for (const locale of ['en', 'zh']) assert.ok(DEN_NOTE_SETTINGS_I18N[locale]['fileMath_' + option], option)
  }
  assert.equal(prefs.set(rule('Y')).error, null); assert.equal(invoke(workspace.file), 'Y')
})
