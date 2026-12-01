import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { quickOpenKey, quickOpenScrollTop, quickOpenOutside } from '../src/quick-open-view.mjs'
import { createSessionQuickOpen } from '../src/quick-open.mjs'
import { createComponentHarness, nodes } from '../../../tests/support/dialog-component.mjs'

// Like the client factory, supply the fragment's React binding without a global browser.
const source = readFileSync(new URL('../src/quick-open-view.mjs', import.meta.url), 'utf8')
const factory = new Function('React', source.replace(/^export /gm, '') + '\nreturn createQuickOpenView')

test('actual keyboard policy handles only plain list navigation, pick and dismiss', () => {
  assert.deepEqual(quickOpenKey({ key: 'ArrowUp' }), { type: 'move', direction: -1 })
  assert.deepEqual(quickOpenKey({ key: 'ArrowDown' }), { type: 'move', direction: 1 })
  assert.deepEqual(quickOpenKey({ key: 'Enter' }), { type: 'pick' })
  assert.deepEqual(quickOpenKey({ key: 'Escape' }), { type: 'close' })
  assert.deepEqual(quickOpenKey({ key: 'ArrowDown', shiftKey: true }), { type: 'move', direction: 1 })
  for (const key of ['Tab', 'Home', 'End', 'ArrowLeft', 'ArrowRight', 'a', ' ']) {
    assert.equal(quickOpenKey({ key }), null)
  }
})

test('composition, keyCode 229, handled keys and platform modifiers never navigate or pick', () => {
  for (const key of ['ArrowUp', 'ArrowDown', 'Enter', 'Escape']) {
    for (const flags of [{ isComposing: true }, { nativeEvent: { isComposing: true } },
      { keyCode: 229 }, { nativeEvent: { keyCode: 229 } }, { ctrlKey: true }, { altKey: true },
      { metaKey: true }, { defaultPrevented: true }]) {
      assert.equal(quickOpenKey({ key, ...flags }), null, key + ': ' + JSON.stringify(flags))
    }
    assert.equal(quickOpenKey({ key }, true), null)
  }
})

test('selection scrolling moves only enough to reveal the row within its own list', () => {
  assert.equal(quickOpenScrollTop(100, 200, 140, 58, 1000), 100, 'visible row does not move')
  assert.equal(quickOpenScrollTop(100, 200, 60, 58, 1000), 60, 'previous row reveals its top')
  assert.equal(quickOpenScrollTop(100, 200, 300, 58, 1000), 158, 'next row reveals its bottom')
  assert.equal(quickOpenScrollTop(100, 200, 100, 200, 1000), 100, 'exact viewport is stable')
  assert.equal(quickOpenScrollTop(100, 200, 150, 300, 1000), 150, 'oversized row aligns top')
  assert.equal(quickOpenScrollTop(0, 200, -10, 58, 1000), 0, 'clamps at content start')
  assert.equal(quickOpenScrollTop(700, 200, 980, 58, 1000), 800, 'clamps at content end')
  assert.equal(quickOpenScrollTop(0, 200, 0, 58, 58), 0, 'short content stays still')
})

test('backdrop hit policy excludes dialog interior and border coordinates', () => {
  const rect = { left: 30, right: 670, top: 120, bottom: 500 }
  for (const point of [[20, 200], [680, 200], [300, 110], [300, 510]]) {
    assert.equal(quickOpenOutside(...point, rect), true)
  }
  for (const point of [[40, 200], [30, 200], [670, 200], [300, 120], [300, 500]]) {
    assert.equal(quickOpenOutside(...point, rect), false)
  }
})

const one = (tree, predicate) => { const rows = nodes(tree, predicate); assert.equal(rows.length, 1); return rows[0] }
const role = (tree, value) => one(tree, n => n.props.role === value)
function picker(t, onPick = () => {}) {
  let catalog = { phase: 'ready', ids: ['a','b'], byId: { a: { id: 'a', title: 'Alpha' }, b: { id: 'b', title: 'Beta' } } }
  const workspaces = { items: [] }, picks = [], focus = [], input = { focus: options => focus.push(options), select() {} }
  const quickOpen = createSessionQuickOpen({ read: () => ({ catalog, workspaces, currentId: 'a' }),
    openSession(id) { picks.push([id, quickOpen.getSnapshot().open]); onPick(id) } })
  const list = { clientTop: 0, scrollTop: 0, clientHeight: 60, scrollHeight: 120, getBoundingClientRect: () => ({ top: 10 }) }
  const dialog = { open: false, showModal() { this.open = true }, close() { this.open = false },
    getBoundingClientRect: () => ({ left: 20, right: 100, top: 20, bottom: 100 }) }
  const { React, mount } = createComponentHarness()
  const view = mount(factory(React)({ quickOpen }), { useSessions: select => select(catalog), useWorkspaces: select => select(workspaces), t: key => key }, tree => {
    one(tree, n => n.type === 'dialog').props.ref.current = dialog
    role(tree, 'combobox').props.ref.current = input; role(tree, 'listbox').props.ref.current = list
    nodes(tree, n => n.props.role === 'option').forEach((node, i) => node.props.ref({
      getBoundingClientRect: () => ({ top: 10 + i * 60 - list.scrollTop, height: 60 }),
    }))
  })
  const render = () => { view.render(); return view.tree }
  const handlers = () => one(view.tree, n => n.type === 'dialog').props
  const key = (value, target = input) => {
    const event = { key: value, target, preventDefault() { this.prevented = true }, stopPropagation() {} }
    handlers().onKeyDown(event); return !!event.prevented
  }
  t.after(() => { view.unmount(); quickOpen.dispose() })
  return { quickOpen, picks, dialog, focus, render, key, handlers, setCatalog: value => { catalog = value } }
}

test('quick-open focuses the search, announces the selected row and dismisses before navigating', t => {
  const q = picker(t)
  q.quickOpen.open(); let tree = q.render()
  assert.equal(q.dialog.open, true); assert.deepEqual(q.focus, [{ preventScroll: true }])
  const input = role(tree, 'combobox'), list = role(tree, 'listbox')
  assert.equal(input.props['aria-expanded'], true); assert.equal(input.props['aria-controls'], list.props.id)
  input.props.onCompositionStart(); assert.equal(q.key('Escape'), true); assert.equal(q.key('Enter'), false)
  q.handlers().onCancel({ preventDefault() {} }); assert.equal(q.quickOpen.getSnapshot().open, true)
  input.props.onCompositionEnd(); assert.equal(q.key('ArrowDown', {}), false); assert.equal(q.key('ArrowDown'), true)
  tree = q.render()
  const selected = one(tree, n => n.props.role === 'option' && n.props['aria-selected'])
  assert.equal(selected.props.id, role(tree, 'combobox').props['aria-activedescendant'])
  assert.equal(role(tree, 'listbox').props.ref.current.scrollTop, 60)
  assert.ok(q.key('Enter')); q.render(); assert.equal(q.dialog.open, false); assert.deepEqual(q.picks, [['b', false]])
  q.quickOpen.open(); tree = q.render()
  const row = nodes(tree, n => n.props.role === 'option')[1]
  let keptFocus = false
  row.props.onPointerDown({ button: 0, preventDefault() { keptFocus = true } }); assert.equal(keptFocus, true)
  assert.equal(q.quickOpen.getSnapshot().selectedId, 'b'); row.props.onClick(); assert.deepEqual(q.picks.at(-1), ['b', false])
})

test('quick-open announces metadata changes and no matches; only an outside press and click dismiss', t => {
  const q = picker(t); q.setCatalog({ phase: 'loading' }); q.quickOpen.open()
  let tree = q.render(); assert.equal(role(tree, 'status').children[0], 'quick.loading')
  q.setCatalog({ phase: 'ready', ids: [], byId: {} }); q.render(); tree = q.render()
  assert.equal(role(tree, 'status').children[0], 'quick.empty')
  role(tree, 'combobox').props.onChange({ target: { value: 'unknown' } }); tree = q.render()
  assert.equal(role(tree, 'status').children[0], 'quick.noMatch'); assert.equal(role(tree, 'combobox').props['aria-activedescendant'], undefined)
  q.key('Enter'); assert.deepEqual(q.picks, [])
  const pointer = x => ({ currentTarget: q.dialog, target: q.dialog, button: 0, clientX: x, clientY: 25 })
  const h = q.handlers(); h.onPointerDown(pointer(30)); h.onClick(pointer(5)); assert.equal(q.quickOpen.getSnapshot().open, true)
  h.onClose({ currentTarget: q.dialog }); assert.equal(q.quickOpen.getSnapshot().open, true, 'queued native close after reopen')
  h.onPointerDown(pointer(5)); h.onClick(pointer(5)); assert.equal(q.quickOpen.getSnapshot().open, false)
})

test('refused Session navigation leaves an accessible error and close action', t => {
  const q = picker(t, () => { throw Error('session removed') }); q.quickOpen.open(); q.render(); q.key('Enter')
  const tree = q.render(); assert.equal(role(tree, 'alert').children[0], 'quick.failed'); assert.equal(q.dialog.open, true)
  one(tree, n => n.type === 'button' && n.props['aria-label'] === 'quick.close').props.onClick()
  q.render(); assert.equal(q.dialog.open, false)
})

test('shipped picker styles use scoped theme tokens and keep scrolling local to the list', t => {
  const css = one(picker(t).render(), n => n.type === 'style').children[0]
  assert.match(css, /overscroll-behavior:\s*contain/)
  const tokens = [...css.matchAll(/var\((--[^)]+)\)/g)].map((match) => match[1])
  const allowed = new Set(['bg-overlay', 'bg-layer-1', 'bg-layer-2', 'bg-base', 'border-l1', 'border-l2',
    'label-primary', 'label-secondary', 'label-tertiary', 'brand-primary', 'interactive-bg-hover', 'state-error-primary']
    .map((token) => '--dsw-alias-' + token).concat('--dsw-static-neutral-850'))
  assert.ok(tokens.length > 0)
  for (const token of tokens) assert.ok(allowed.has(token), token)
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|oklch|color)\s*\(|:\s*(?:transparent|black|white)\b/)
  assert.doesNotMatch(css, /backdrop-filter|vibrancy|body\s*\{|:root\s*\{/)
})
