import test from 'node:test'
import assert from 'node:assert/strict'
import { denCompactMenuPosition, denDeskContextItems, denDeskContextKey, denDeskReorderTarget, denTabTarget } from '../src/den-ui.mjs'
import { denRailDropIndex } from '../src/den-rail.mjs'
import { createDenState } from '../src/den-state.mjs'

const identity = key => key

test('context menu operates on the exact clicked Desk and omits delete on the last Desk', () => {
  const active = { id: 'active' }, clicked = { id: 'clicked' }
  const calls = []
  const open = (...args) => calls.push(args)
  const menu = denDeskContextItems([active, clicked], clicked.id, identity, open)
  assert.deepEqual(menu.map(item => item.key), ['renameDesk', 'deleteDesk'])
  for (const item of menu) item.run()
  assert.deepEqual(calls, [['renameDesk', 'clicked'], ['deleteDesk', 'clicked']])
  assert.deepEqual(denDeskContextItems([clicked], clicked.id, identity, open).map(item => item.key), ['renameDesk'])
  assert.deepEqual(denDeskContextItems([active], clicked.id, identity, open), [])
})

test('only the focused tab’s relevant keyboard gestures route to its context menu or reorder', () => {
  assert.equal(denDeskContextKey({ key: 'ContextMenu' }), true)
  assert.equal(denDeskContextKey({ key: 'F10', shiftKey: true }), true)
  assert.equal(denDeskContextKey({ key: 'F10' }), false)
  assert.equal(denDeskContextKey({ key: 'F10', shiftKey: true, ctrlKey: true }), false)
  assert.equal(denDeskContextKey({ key: 'ContextMenu', nativeEvent: { isComposing: true } }), false)
  assert.equal(denDeskContextKey({ key: 'ContextMenu', defaultPrevented: true }), false)
  const shiftLeft = { key: 'ArrowLeft', shiftKey: true }
  const shiftRight = { key: 'ArrowRight', shiftKey: true }
  assert.equal(denDeskReorderTarget(shiftLeft, 1, 3), 0)
  assert.equal(denDeskReorderTarget(shiftRight, 1, 3), 2)
  assert.equal(denDeskReorderTarget(shiftLeft, 0, 3), null)
  assert.equal(denDeskReorderTarget(shiftRight, 2, 3), null)
  for (const blocker of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }, { isComposing: true }, { keyCode: 229 }, { defaultPrevented: true }]) {
    assert.equal(denDeskReorderTarget({ ...shiftLeft, ...blocker }, 1, 3), null)
  }
  assert.equal(denTabTarget({ key: 'ArrowLeft' }, 1, 3), 0)
  assert.equal(denDeskReorderTarget({ key: 'ArrowLeft' }, 1, 3), null)
  assert.equal(denTabTarget(shiftLeft, 1, 3), null)
})

test('horizontal drop slot and ledger move do not activate the dragged Desk', () => {
  let next = 0
  const ledger = createDenState({ mint: () => `desk-${++next}` })
  ledger.init({ ready: true, sessionIds: [] })
  const active = ledger.getSnapshot().activeDeskId
  const inactive = ledger.createDesk('Other')
  const last = ledger.createDesk('Last')
  assert.equal(ledger.selectDesk(active), true)
  const rows = [active, inactive, last].map((id, index) => ({ id, left: index * 60, right: index * 60 + 57 }))
  const index = denRailDropIndex(rows, inactive, 3)
  assert.equal(index, 0)
  assert.equal(ledger.reorderDesk(inactive, index), true)
  assert.deepEqual(ledger.getSnapshot().desks.map(desk => desk.id), [inactive, active, last])
  assert.equal(ledger.getSnapshot().activeDeskId, active)
})

test('compact menus open beside their trigger and only shift or flip for collisions', () => {
  const viewport = { width: 800, height: 450 }, menu = { width: 190, height: 66 }
  assert.deepEqual(denCompactMenuPosition({ left: 365, top: 12, bottom: 43 }, menu, viewport), { left: 365, top: 48 })
  assert.deepEqual(denCompactMenuPosition({ left: 780, top: 270, bottom: 300 }, menu, viewport), { left: 602, top: 305 })
  assert.deepEqual(denCompactMenuPosition({ left: 775, top: 442, bottom: 442 }, { width: 158, height: 66 }, viewport), { left: 634, top: 371 })
  assert.deepEqual(denCompactMenuPosition({ left: -9, top: 10, bottom: 40 }, { width: 84, height: 64 }, { width: 100, height: 80 }), { left: 8, top: 8 })
})
