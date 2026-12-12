import test from 'node:test'
import assert from 'node:assert/strict'
import { createDenNoteView } from '../src/den-note-view.mjs'
import { createComponentHarness, nodes } from './support/dialog-component.mjs'

test('note layout effects can bind current props before an editor root is attached', () => {
  const { React, mount } = createComponentHarness()
  const Note = createDenNoteView(React, { loadEditor: () => assert.fail('no editor root yet') })
  let record = { id: 'note', path: '/sample.md', opened: true, text: '# sample', dirty: true }
  const props = { readCurrent: () => record, t: key => `i18n:${key}` }
  const view = mount(Note, { ...props, record })
  const status = () => nodes(view.tree, n => n.props.className === 'kden-note-status')[0]
  assert.deepEqual(status().children, ['i18n:noteDirty'])
  record = { ...record, conflict: true }
  view.render({ ...props, record })
  assert.deepEqual(status().children, ['i18n:noteConflict'])
  assert.equal(status().props.role, 'alert')
  view.unmount()
})
