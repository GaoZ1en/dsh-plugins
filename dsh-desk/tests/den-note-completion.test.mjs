import assert from 'node:assert/strict'
import test from 'node:test'
import editor from '../src/vendor/note/editor.cjs'
import { createDenNoteCompletion, denNoteCompletionKeydown, denNoteCompletionPrefix } from '../src/den-note-completion.mjs'
import { denNoteDecorations, denNoteEditing } from '../src/den-note-view.mjs'
import { denCompileNoteSnippets } from '../src/den-note-engine.mjs'
import { DEN_FILE_EN, DEN_FILE_ZH } from '../src/den-file-view.mjs'

test('both published completion locales distinguish the editable caret from an already running request', () => {
  assert.deepEqual([DEN_FILE_EN.noteCompletionBlocked, DEN_FILE_EN.noteCompletionBusy], ['Place the caret in editable text', 'A completion is already running'])
  assert.deepEqual([DEN_FILE_ZH.noteCompletionBlocked, DEN_FILE_ZH.noteCompletionBusy], ['请将光标移至可编辑位置', '已有续写在生成'])
})

const turn = async () => { await Promise.resolve(); await Promise.resolve() }
const undo = editor.historyKeymap.find(binding => binding.key === 'Mod-z').run

// Real CM state, effects, language, history, and widget ranges. This port
// intentionally has no document/window/event mocks and never creates a view.
function setup(doc = 'The result', { at = doc.length, selection, rules = [], permit = true, rejectWrite = false } = {}) {
  const permission = new editor.Compartment(), external = editor.StateEffect.define()
  const preview = denNoteDecorations(editor), local = { current: { mathSettings: {}, snippetRules: rules } }
  const editing = denNoteEditing(editor, preview, local, {})
  const completion = createDenNoteCompletion(editor, {
    getScan: state => state.field(preview.preview).scan,
    invalidated: tr => tr.effects.some(effect => effect.is(external) && effect.value === true),
  })
  const sent = [], status = [], announced = []
  let key = 1, owner = 'sheet', live = true
  const request = (...args) => new Promise((resolve, reject) => sent.push({ args, resolve, reject }))
  const newState = () => editor.EditorState.create({ doc, selection: selection ?? { anchor: at }, extensions: [
    editor.markdown({ extensions: editor.GFM }), preview.preview, ...editing.extensions, ...completion.extensions,
    editor.history(), editor.EditorState.allowMultipleSelections.of(true), permission.of(editor.EditorState.readOnly.of(!permit)),
  ] })
  let state = newState()
  function dispatch(...spec) {
    const tr = state.update(...spec)
    if (rejectWrite && tr.docChanged) return
    state = tr.state
    control.observe()
  }
  const control = completion.connect({ state: () => state, dispatch,
    binding: () => live ? { request, key, owner } : null,
    report: (phase, text) => { status.push(phase); if (phase === 'shown' || phase === 'shownLimited') announced.push(text) } })
  const ghost = () => state.field(completion.field)
  const context = { get state() { return state }, dispatch, plugin: () => ({ controller: control }) }
  return { context, get state() { return state }, field: completion.field, sent, status, announced, ghost, control, local,
    metadata: () => dispatch({ effects: external.of(false) }), external: () => dispatch({ effects: external.of(true) }), readOnly: () => dispatch({ effects: permission.reconfigure(editor.EditorState.readOnly.of(true)) }),
    routeChange(refresh = true) { ++key; if (refresh) control.refresh() }, sheetChange() { owner += '!'; control.refresh() },
    hide() { live = false; control.refresh() }, reset() { state = newState(); control.observe() }, dispatch }
}

test('only the explicit request sends at most 2000 code units of prefix and shows pure ghost text', async () => {
  const prefix = 'x🦕' + '文'.repeat(1999), suffix = ' definitely not sent'
  const s = setup(prefix + suffix, { at: prefix.length })
  assert.deepEqual(s.sent, [])
  s.dispatch({ selection: { anchor: prefix.length } })
  s.dispatch({ changes: { from: 0, to: 1, insert: 'y' }, userEvent: 'input.type' })
  assert.deepEqual(s.sent, [])
  assert.deepEqual(s.status, [])
  assert.equal(s.control.request(), true)
  assert.equal(s.control.request(), true) // repeat while pending
  assert.equal(s.sent.length, 1)
  assert.equal(s.sent[0].args.length, 3)
  assert.equal(s.sent[0].args[2], 'prose')
  assert.equal(s.sent[0].args[0], '文'.repeat(1999))
  assert.ok(s.sent[0].args[1] instanceof AbortSignal)
  assert.equal(s.control.accept(), false)
  await turn()
  assert.deepEqual(s.status, ['pending'])
  s.sent[0].resolve(' <b>literal</b>\r\nnext')
  await turn()
  assert.deepEqual(s.status, ['pending', 'shown'])
  assert.deepEqual(s.announced, [' <b>literal</b>\nnext'])
  assert.equal(s.state.doc.toString(), 'y' + prefix.slice(1) + suffix)
  assert.equal(s.state.selection.main.head, prefix.length)
  assert.equal(s.ghost().decorations.size, 1)
  const range = s.ghost().decorations.iter()
  assert.equal(range.from, prefix.length)
  assert.equal(range.to, prefix.length)
  assert.equal(range.value.spec.widget.text, ' <b>literal</b>\nnext')
  assert.equal(range.value.spec.widget.lineBreaks, 1)
  assert.equal(denNoteCompletionPrefix(s.state.doc, 2), '') // caret divides the astral code point
})

test('Tab inserts only the displayed text and is a separate undo event from surrounding typing', async () => {
  const s = setup('A suffix', { at: 1 })
  s.dispatch({ changes: { from: 1, insert: ' typed' }, selection: { anchor: 7 }, userEvent: 'input.type' })
  assert.equal(s.control.request(), true)
  s.sent[0].resolve(' complete\nline')
  await turn()
  assert.equal(s.state.doc.toString(), 'A typed suffix')
  assert.equal(s.control.accept(), true)
  assert.equal(s.state.doc.toString(), 'A typed complete\nline suffix')
  assert.equal(s.state.selection.main.head, 'A typed complete\nline'.length)
  assert.equal(s.ghost(), null)
  const at = s.state.selection.main.head
  s.dispatch({ changes: { from: at, insert: '!' }, selection: { anchor: at + 1 }, userEvent: 'input.type' })
  assert.equal(s.sent.length, 1)
  assert.equal(undo(s.context), true)
  assert.equal(s.state.doc.toString(), 'A typed complete\nline suffix')
  assert.equal(undo(s.context), true)
  assert.equal(s.state.doc.toString(), 'A typed suffix')
  assert.equal(undo(s.context), true)
  assert.equal(s.state.doc.toString(), 'A suffix')
  assert.equal(s.control.accept(), false)
})

test('a rejected note-provider write clears the ghost without changing document or undo', async () => {
  const s = setup('Original', { rejectWrite: true })
  s.control.request(); s.sent[0].resolve(' text'); await turn()
  assert.equal(s.control.accept(), true)
  assert.equal(s.state.doc.toString(), 'Original')
  assert.equal(s.ghost(), null)
  assert.equal(undo(s.context), false)
})

test('autosave-only metadata and unchanged caret transactions preserve pending and shown completion', async () => {
  const s = setup('The result')
  s.control.request()
  const { args, resolve } = s.sent[0]
  s.metadata()
  s.dispatch({ selection: s.state.selection })
  assert.equal(args[1].aborted, false)
  resolve(' follows.'); await turn()
  s.metadata()
  assert.equal(s.ghost().phase, 'shown')
  assert.equal(s.ghost().decorations.size, 1)
  assert.equal(s.control.accept(), true)
  assert.equal(s.state.doc.toString(), 'The result follows.')
})

test('changes, actual caret movement, blur/IME dismissal, external sync, and sheet/permission rollover expire in-flight work', async () => {
  for (const revoke of [
    s => s.dispatch({ changes: { from: 0, insert: 'X' } }),
    s => s.dispatch({ selection: { anchor: s.state.selection.main.head - 1 } }),
    s => s.control.dismiss(), // same command from Escape, blur, or compositionstart
    s => s.external(), s => s.readOnly(), s => s.sheetChange(), s => s.hide(), s => s.routeChange(), s => s.reset(),
  ]) {
    const s = setup()
    assert.equal(s.control.request(), true)
    const { args, resolve } = s.sent[0]
    const speculative = s.state.update({ changes: { from: 0, insert: 'speculative' } }).state
    assert.equal(speculative.field(s.field), null)
    assert.equal(args[1].aborted, false, 'uncommitted state creation must not abort')
    revoke(s)
    assert.equal(args[1].aborted, true)
    assert.equal(s.ghost(), null)
    resolve(' stale')
    await turn()
    assert.equal(s.ghost(), null)
    assert.equal(s.control.accept(), false)
    assert.ok(!s.state.doc.toString().includes('stale'))
    assert.ok(!s.status.includes('shown'))
  }
  const s = setup()
  s.control.request(); s.control.dispose()
  assert.equal(s.sent[0].args[1].aborted, true)
  s.sent[0].resolve(' destroyed'); await turn()
  assert.notEqual(s.ghost()?.phase, 'shown')
})

test('a route generation change is checked before showing or inserting even without a view refresh', async () => {
  const s = setup()
  s.control.request(); s.routeChange(false); s.sent[0].resolve(' stale data'); await turn()
  assert.equal(s.ghost(), null)
  s.control.request(); s.sent[1].resolve(' now current'); await turn()
  assert.equal(s.ghost().phase, 'shown')
  s.routeChange(false)
  assert.equal(s.control.accept(), false)
  assert.equal(s.ghost(), null)
  assert.equal(s.state.doc.toString(), 'The result')
})

test('explicit completion in math, YAML and code sends the correct syntax and only prefix', async () => {
  const docs = [
    ['prose $x+1$ end', '1$', 'inline-math'], ['prose $unclosed', null, 'inline-math'],
    ['$$\nopen', null, 'block-math'], ['$$\nx+1\n$$\nafter', '1', 'block-math'],
    ['a `code` mark', 'de', 'inline-code'], ['```ts\nnot closed', null, 'code'], ['    indented', null, 'code'],
    ['> 1. ```js\n>    hello()\n>    ```', '()', 'code'], ['---\ntitle: X\n---\ntext', 'X', 'yaml'], ['---\nunclosed: 1', null, 'yaml'],
  ]
  for (const [doc, token, syntax] of docs) {
    const at = token === null ? doc.length : doc.indexOf(token) + 1
    const s = setup(doc, { at })
    assert.equal(s.control.request(), true)
    assert.equal(s.sent.length, 1)
    assert.equal(s.sent[0].args[0], doc.slice(0, at))
    assert.equal(s.sent[0].args[2], syntax, doc)
    s.sent[0].resolve({ text: '+a', limited: true }); await turn()
    assert.equal(s.ghost().phase, 'shownLimited')
    const tab = s.state.facet(editor.keymap).flat().find(binding => binding.key === 'Tab')
    assert.equal(tab.run(s.context), true)
    assert.equal(s.state.doc.toString(), doc.slice(0, at) + '+a' + doc.slice(at))
    assert.equal(undo(s.context), true)
    assert.equal(s.state.doc.toString(), doc)
  }
})

test('read only, empty or multiple/selected ranges remain local; an available snippet does not block manual completion', () => {
  const { rules, error } = denCompileNoteSnippets("{defaults:false,rules:[{trigger:'xyz',replacement:'proof',options:'t'}, {trigger:'abc',replacement:'proof',options:'t',triggerKey:'Tab'}]}")
  assert.equal(error, null)
  const Sel = setup().state.selection.constructor
  for (const s of [setup('   '), setup('read only', { permit: false }), setup('selection', { selection: { anchor: 1, head: 2 } }),
    setup('several', { selection: Sel.create([Sel.cursor(1), Sel.cursor(3)]) })]) {
    assert.equal(s.control.request(), true)
    assert.ok(['blocked', 'noContext'].includes(s.ghost().phase))
    assert.equal(s.sent.length, 0)
  }
  for (const doc of ['prose xyz', 'prose abc']) {
    const s = setup(doc, { rules })
    assert.equal(s.control.request(), true)
    assert.equal(s.sent.length, 1)
    s.control.dispose()
  }
})

test('completion selects the modifier from real browser platform strings', () => {
  const cmd = { code: 'Space', key: ' ', metaKey: true, shiftKey: true, isTrusted: true }
  const ctrl = { ...cmd, metaKey: false, ctrlKey: true }
  for (const nav of [
    { userAgentData: { platform: 'macOS' }, platform: 'MacIntel' },
    { userAgentData: { platform: 'macOS' } }, { platform: 'MacIntel' },
    { userAgentData: { platform: '' }, platform: 'MacIntel' },
  ]) {
    assert.equal(denNoteCompletionKeydown(cmd, nav), 'request')
    assert.equal(denNoteCompletionKeydown(ctrl, nav), null)
  }
  for (const nav of [{ userAgentData: { platform: 'Windows' }, platform: 'Win32' }, { platform: 'Linux x86_64' }]) {
    assert.equal(denNoteCompletionKeydown(ctrl, nav), 'request')
    assert.equal(denNoteCompletionKeydown(cmd, nav), null)
  }
})

test('only a trusted non-repeating completion keystroke authorizes sending', () => {
  const key = { key: ' ', metaKey: true, shiftKey: true, isTrusted: true }
  const nav = { userAgentData: { platform: 'macOS' }, platform: 'MacIntel' }
  assert.equal(denNoteCompletionKeydown(key, nav), 'request')
  assert.equal(denNoteCompletionKeydown({ ...key, isTrusted: false }, nav), null)
  assert.equal(denNoteCompletionKeydown({ ...key, repeat: true }, nav), 'repeat')
  assert.equal(denNoteCompletionKeydown({ ...key, isComposing: true }, nav), null)
  assert.equal(denNoteCompletionKeydown({ ...key, keyCode: 229 }, nav), null)
  assert.equal(denNoteCompletionKeydown({ ...key, shiftKey: false }, nav), null)
  assert.equal(denNoteCompletionKeydown({ ...key, altKey: true }, nav), null)
})

test('ghost Tab and Escape have priority and delegate when no ghost is present', () => {
  const s = setup()
  const keys = s.state.facet(editor.keymap).flat()
  for (const key of ['Tab', 'Escape']) {
    const positions = keys.flatMap((binding, i) => binding.key === key ? [i] : [])
    assert.equal(positions.length, 2)
    assert.equal(keys[positions[0]].run(s.context), false)
    assert.equal(keys[positions[1] - 1].key, key === 'Tab' ? 'Mod-s' : 'Shift-Tab')
  }
})

test('empty, unconfigured and failed requests have status but no ghost; no ordinary typing publishes status', async () => {
  const s = setup()
  s.control.request(); s.sent[0].resolve(' \n'); await turn()
  assert.equal(s.ghost().phase, 'empty'); assert.equal(s.ghost().decorations.size, 0)
  s.control.request(); s.sent[1].reject(Object.assign(Error(), { code: 'notConfigured' })); await turn()
  assert.equal(s.ghost().phase, 'notConfigured'); assert.equal(s.ghost().decorations.size, 0)
  s.control.request(); s.sent[2].reject(Error('internal details')); await turn()
  assert.equal(s.ghost().phase, 'error'); assert.equal(s.ghost().decorations.size, 0)
  assert.equal(s.control.dismiss(), true); await turn()
  s.status.length = 0
  s.dispatch({ changes: { from: 0, insert: 'x' }, userEvent: 'input.type' }); await turn()
  assert.deepEqual(s.status, [])
  assert.equal(s.sent.length, 3)
})
