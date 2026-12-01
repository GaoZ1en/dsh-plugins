import assert from 'node:assert/strict'
import test from 'node:test'
import { createDenSignalHook, denTabTarget } from '../src/den-ui.mjs'

test('Desk and Conversation tabs wrap arrow focus without swallowing global chords or IME', () => {
  assert.equal(denTabTarget({ key: 'ArrowLeft' }, 0, 4), 3)
  assert.equal(denTabTarget({ key: 'ArrowRight' }, 3, 4), 0)
  assert.equal(denTabTarget({ key: 'Home' }, 2, 4), 0)
  assert.equal(denTabTarget({ key: 'End' }, 0, 4), 3)
  assert.equal(denTabTarget({ key: 'ArrowLeft', ctrlKey: true, metaKey: true }, 1, 4), null)
  assert.equal(denTabTarget({ key: 'ArrowLeft', nativeEvent: { isComposing: true } }, 1, 4), null)
  assert.equal(denTabTarget({ key: 'ArrowLeft' }, 0, 0), null)
})

test('launcher passes receiver-safe Workspace observables to the React subscription API', () => {
  class WorkspaceList {
    listeners = new Set()
    snapshot = { items: [] }
    refreshSnapshot() {}
    getSnapshot() { this.refreshSnapshot(); return this.snapshot }
    subscribe(listener) { this.listeners.add(listener); return () => this.listeners.delete(listener) }
  }
  const workspaceList = new WorkspaceList()
  let notices = 0
  const useSignal = createDenSignalHook({
    useCallback: callback => callback,
    useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot) {
      const unsubscribe = subscribe(() => ++notices)
      const result = getSnapshot()
      assert.equal(getServerSnapshot(), result)
      for (const listener of workspaceList.listeners) listener()
      unsubscribe()
      return result
    },
  })
  assert.equal(useSignal(workspaceList), workspaceList.snapshot)
  assert.equal(notices, 1)
  assert.equal(workspaceList.listeners.size, 0)
})
