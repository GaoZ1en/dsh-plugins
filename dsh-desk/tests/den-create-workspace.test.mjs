import test from 'node:test'
import assert from 'node:assert/strict'
import { denPickWorkspaceDirectory } from '../src/den-create-workspace.mjs'

function deferred() {
  let resolve, reject
  const promise = new Promise((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

function fixture({ path = '/some workspace ', native = true } = {}) {
  const calls = []
  const controller = new AbortController()
  const workspace = { workspaceId: 'workspace', path, sessionIds: [] }
  const uiWorkspace = {
    async pickDirectory(...args) { calls.push(['native', this, args]); return path },
  }
  return { calls, controller, workspace, options: {
    uiWorkspace, supportsNative: native, signal: controller.signal,
    async pickFallback(input) { calls.push(['fallback', input]); return path },
    async createWorkspace(...args) { calls.push(['create', args]); return workspace },
  } }
}

test('native choice calls the live workspace service with no args and preserves the exact path', async () => {
  const { calls, options, workspace } = fixture()
  assert.strictEqual(await denPickWorkspaceDirectory(options), workspace)
  assert.deepEqual(calls, [['native', options.uiWorkspace, []], ['create', [{ path: workspace.path }]]])
})

test('a non-native Host uses only the fallback and passes the caller signal', async () => {
  const { calls, options, workspace } = fixture({ native: false, path: 'D:\\remote workspace' })
  assert.strictEqual(await denPickWorkspaceDirectory(options), workspace)
  assert.deepEqual(calls, [['fallback', { signal: options.signal }], ['create', [{ path: workspace.path }]]])
})

test('only an explicit unavailable native backend opens the fallback', async () => {
  const failures = [
    new Error('directory picker failed: directoryPicker.pick needs the native capability; the composed picker serves "browse"'),
    Object.assign(new Error('backend unavailable'), { rpcError: { code: 'directory-picker/unavailable' } }),
  ]
  for (const error of failures) {
    const { calls, options, workspace } = fixture()
    options.uiWorkspace.pickDirectory = async () => { throw error }
    assert.strictEqual(await denPickWorkspaceDirectory(options), workspace)
    assert.deepEqual(calls, [['fallback', { signal: options.signal }], ['create', [{ path: workspace.path }]]])
    await assert.rejects(denPickWorkspaceDirectory({ ...options, pickFallback: undefined }), reason => reason === error)
  }
})

test('stale native unavailability does not open a fallback dialog', async () => {
  const { calls, controller, options } = fixture()
  const pick = deferred()
  options.uiWorkspace.pickDirectory = () => pick.promise
  const pending = denPickWorkspaceDirectory(options)
  controller.abort()
  pick.reject(Object.assign(new Error('backend unavailable'), { rpcError: { code: 'directory-picker/unavailable' } }))
  assert.equal(await pending, null)
  assert.deepEqual(calls, [])
})

test('cancelled or invalid picker results and an absent fallback do not create', async () => {
  for (const native of [true, false]) {
    for (const path of [null, '', { path: '/wrong' }]) {
      const { calls, options } = fixture({ path, native })
      assert.equal(await denPickWorkspaceDirectory(options), null)
      assert.deepEqual(calls.map(([verb]) => verb), [native ? 'native' : 'fallback'])
    }
  }
  const { calls, options } = fixture({ native: false })
  assert.equal(await denPickWorkspaceDirectory({ ...options, pickFallback: undefined }), null)
  assert.deepEqual(calls, [])
})

test('an initially closed guard or aborted signal prevents any picker or create call', async () => {
  const { calls, controller, options } = fixture()
  assert.equal(await denPickWorkspaceDirectory({ ...options, guard: () => false }), null)
  controller.abort()
  assert.equal(await denPickWorkspaceDirectory(options), null)
  assert.deepEqual(calls, [])
})

test('guard or signal invalidation while choosing prevents even a valid path from creating', async () => {
  for (const invalidation of ['guard', 'signal']) {
    const native = invalidation === 'guard'
    const { calls, controller, options } = fixture({ native })
    const pick = deferred()
    let allowed = true
    options.guard = () => allowed
    if (native) options.uiWorkspace.pickDirectory = () => pick.promise
    else options.pickFallback = () => pick.promise
    const pending = denPickWorkspaceDirectory(options)
    if (native) allowed = false
    else controller.abort()
    pick.resolve('/chosen')
    assert.equal(await pending, null)
    assert.deepEqual(calls, [])
  }
})

test('an already-started create is not rolled back but its stale WorkspaceView is discarded', async () => {
  for (const invalidation of ['guard', 'signal']) {
    const { controller, options, workspace } = fixture()
    const started = deferred(), create = deferred()
    let allowed = true
    options.guard = () => allowed
    options.createWorkspace = input => { started.resolve(input); return create.promise }
    const pending = denPickWorkspaceDirectory(options)
    assert.deepEqual(await started.promise, { path: workspace.path })
    if (invalidation === 'guard') allowed = false
    else controller.abort()
    create.resolve(workspace)
    assert.equal(await pending, null)
  }
})

test('fallback modal can dismiss during Host creation and never apply the late Workspace', async () => {
  const { options, workspace } = fixture({ native: false })
  const writing = deferred(), started = deferred()
  const dialog = new AbortController()
  let acceptModal, selectDirectory, effect
  options.createWorkspace = path => { started.resolve(path); return writing.promise }
  const pending = denPickWorkspaceDirectory({ ...options, commitFallback({ signal, commit }) {
    assert.equal(signal, options.signal)
    selectDirectory = path => { effect = commit(path, dialog.signal) }
    return new Promise(resolve => { acceptModal = resolve })
  } })
  selectDirectory(workspace.path)
  assert.deepEqual(await started.promise, { path: workspace.path })
  dialog.abort()
  acceptModal(null)
  assert.equal(await pending, null, 'the dialog returns before the Host reply')
  assert.equal(await effect, null)
  writing.resolve(workspace)
})

test('an active fallback commit returns the created Workspace, not a path to create twice', async () => {
  const { options, workspace, calls } = fixture({ native: false })
  const result = await denPickWorkspaceDirectory({ ...options, commitFallback({ signal, commit }) { return commit(workspace.path, signal) } })
  assert.equal(result, workspace)
  assert.deepEqual(calls, [['create', [{ path: workspace.path }]]])
})

test('active failures propagate unchanged and never trigger a second picker', async () => {
  const failure = new Error('picker failed')
  const { calls, options } = fixture()
  const denied = Object.assign(new Error('directory picker failed: access denied'), { rpcError: { code: 'gateway/forbidden' } })
  const other = new Error('directory picker failed: directoryPicker.pick needs the native capability; the composed picker serves "browse" (extra)')
  for (const reason of [failure, denied, other]) {
    await assert.rejects(denPickWorkspaceDirectory({ ...options, uiWorkspace: {
      async pickDirectory() { throw reason },
    } }), error => error === reason)
    assert.deepEqual(calls, [])
  }
  await assert.rejects(denPickWorkspaceDirectory({ ...options, supportsNative: false,
    async pickFallback() { throw failure },
  }), error => error === failure)
  assert.deepEqual(calls, [])
  await assert.rejects(denPickWorkspaceDirectory({ ...options,
    async createWorkspace() { throw failure },
  }), error => error === failure)
  assert.deepEqual(calls.map(([verb]) => verb), ['native'])
})

test('failures from stale picker and create operations are discarded', async () => {
  for (const stage of ['pick', 'create']) {
    const { controller, options } = fixture()
    const settled = deferred(), started = deferred()
    const operation = () => { started.resolve(); return settled.promise }
    if (stage === 'pick') options.uiWorkspace.pickDirectory = operation
    else options.createWorkspace = operation
    const pending = denPickWorkspaceDirectory(options)
    await started.promise
    controller.abort()
    settled.reject(new Error('too late'))
    assert.equal(await pending, null)
  }
})
