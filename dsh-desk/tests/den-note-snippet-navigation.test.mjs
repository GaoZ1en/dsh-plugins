import assert from 'node:assert/strict'
import test from 'node:test'
import { denCompileNoteSnippets, denNoteSnippetAt } from '../src/den-note-engine.mjs'
import { denNoteCustomTabstops } from '../src/den-note-view.mjs'
import editor from '../src/vendor/note/editor.cjs'

test('manual fields advance numerically, keep edited offsets and select repeated fields together', () => {
  const { rules, error } = denCompileNoteSnippets(String.raw`{defaults:false,rules:[{trigger:'pair', replacement:'(${ '${0:x}' }, ${ '${0:x}' })_{${ '${1:{a}}' }}$2', options:'m'}]}`)
  assert.equal(error, null)
  const before = '$pair$'
  const plan = denNoteSnippetAt(before, 5, undefined, { rules })
  const stops = denNoteCustomTabstops(editor)
  const view = { state: editor.EditorState.create({ doc: before, extensions: [stops.fields, editor.EditorState.allowMultipleSelections.of(true)] }),
    dispatch(spec) { this.state = this.state.update(spec).state } }
  const contents = () => view.state.selection.ranges.map(({ from, to }) => view.state.sliceDoc(from, to))
  stops.insert(view, plan, 'input.snippet')
  assert.deepEqual(contents(), ['x', 'x'])
  view.dispatch(view.state.replaceSelection('long'))
  assert.equal(view.state.doc.toString(), '$(long, long)_{{a}}$')
  assert.equal(stops.step(view, 1), true)
  assert.deepEqual(contents(), ['{a}'])
  assert.equal(stops.step(view, -1), true)
  assert.deepEqual(contents(), ['long', 'long'])
  assert.equal(stops.step(view, 1), true)
  assert.equal(stops.step(view, 1), true)
  assert.equal(view.state.selection.main.head, view.state.doc.length - 1)
  assert.equal(stops.step(view, 1), true)
  assert.equal(stops.step(view, 1), false)
})

test('moving cursor out of a snippet disposes its local Tab state', () => {
  const stops = denNoteCustomTabstops(editor)
  const view = { state: editor.EditorState.create({ doc: '$xx$', extensions: [stops.fields] }), dispatch(spec) { this.state = this.state.update(spec).state } }
  stops.insert(view, { from: 1, to: 3, text: 'A+B', fields: [[{ from: 0, to: 1 }], [{ from: 2, to: 3 }]] }, 'input.snippet')
  assert.equal(view.state.field(stops.fields).length, 1)
  view.dispatch({ selection: { anchor: 5 } })
  assert.equal(view.state.field(stops.fields)?.length ?? 0, 0)
  assert.equal(stops.step(view, 1), false)
})
