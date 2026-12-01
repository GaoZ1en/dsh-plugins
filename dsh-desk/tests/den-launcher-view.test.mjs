import test from 'node:test'
import assert from 'node:assert/strict'
import { denLauncherKey, denLauncherStep } from '../src/den-launcher-view.mjs'

test('launcher navigation yields to IME, modifier chords, and repeated confirmation', () => {
  assert.equal(denLauncherKey({ key: 'Enter' }), 'pick')
  assert.equal(denLauncherKey({ key: 'Enter', repeat: true }), null)
  assert.equal(denLauncherKey({ key: 'ArrowDown', repeat: true }), 1)
  assert.equal(denLauncherKey({ key: 'ArrowUp' }), -1)
  assert.equal(denLauncherKey({ key: 'Enter', nativeEvent: { isComposing: true } }), null)
  assert.equal(denLauncherKey({ key: 'Enter', keyCode: 229 }), null)
  assert.equal(denLauncherKey({ key: 'ArrowUp', metaKey: true }), null)
})

test('launcher arrow selection wraps within the enabled result list', () => {
  const ids = ['one', 'three']
  assert.equal(denLauncherStep(ids, 'one', 1), 'three')
  assert.equal(denLauncherStep(ids, 'three', 1), 'one')
  assert.equal(denLauncherStep(ids, 'one', -1), 'three')
  assert.equal(denLauncherStep(ids, 'disabled', 1), 'one')
  assert.equal(denLauncherStep([], null, 1), null)
})
