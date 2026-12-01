import assert from 'node:assert/strict'
import test from 'node:test'
import { createDenDirectoryTasks, createDenDirectoryView } from '../src/den-directory-view.mjs'
import { denPickWorkspaceDirectory } from '../src/den-create-workspace.mjs'
import { createComponentHarness, nodes } from './support/dialog-component.mjs'

function deferred() {
  let resolve, reject
  const promise = new Promise((ok, bad) => { resolve = ok; reject = bad })
  return { promise, resolve, reject }
}

function scans(tasks) {
  const calls = []
  const events = []
  const start = path => {
    const reply = deferred()
    const done = tasks.run(signal => { calls.push({ path, signal }); return reply.promise },
      value => events.push(['listing', value]),
      reason => events.push(['error', reason]))
    return { ...reply, done }
  }
  return { calls, events, start }
}

test('a superseding directory scan aborts the wire and rejects stale replies in either order', async () => {
  for (const outcome of ['resolve', 'reject']) {
    const tasks = createDenDirectoryTasks()
    const { calls, events, start } = scans(tasks)
    const old = start('/old')
    await Promise.resolve()
    const fresh = start('/fresh')
    await Promise.resolve()
    assert.deepEqual(calls.map(call => [call.path, call.signal.aborted]), [['/old', true], ['/fresh', false]])
    if (outcome === 'resolve') { old.resolve('/old'); await old.done }
    fresh.resolve('/fresh')
    await fresh.done
    if (outcome === 'reject') { old.reject(new Error('stale failure')); await old.done }
    assert.deepEqual(events, [['listing', '/fresh']])
    tasks.close()
  }
})

test('editing withdraws the pending path scan without closing the picker', async () => {
  const tasks = createDenDirectoryTasks()
  const { calls, events, start } = scans(tasks)
  const pending = start('/submitted')
  await Promise.resolve()
  tasks.cancel()
  pending.resolve('/submitted')
  await pending.done
  assert.equal(calls[0].signal.aborted, true)
  assert.deepEqual(events, [])
  assert.equal(tasks.active(), true)
  const next = start('/edited')
  const error = new Error('unreadable')
  next.reject(error)
  await next.done
  assert.deepEqual(events, [['error', error]])
  tasks.close()
})

test('request abort ignores the result of an uncancellable create and cannot relist', async () => {
  const request = new AbortController()
  const tasks = createDenDirectoryTasks(request.signal)
  const { calls, events, start } = scans(tasks)
  const create = deferred()
  let called = false
  const done = tasks.run(() => { called = true; return create.promise }, path => { start(path) }, assert.fail)
  await Promise.resolve()
  assert.equal(called, true)
  request.abort()
  assert.equal(tasks.active(), false)
  create.resolve('/parent/new')
  await done
  assert.deepEqual(calls, [])
  assert.deepEqual(events, [])
})

test('unmount discards queued and in-flight scans; a prior abort cannot start a scan', async () => {
  const queued = createDenDirectoryTasks()
  const pending = scans(queued)
  const cancelled = pending.start(undefined)
  queued.close()
  await cancelled.done
  assert.deepEqual(pending.calls, [])

  const tasks = createDenDirectoryTasks()
  const active = scans(tasks)
  const running = active.start(undefined)
  await Promise.resolve()
  tasks.close()
  assert.equal(active.calls[0].signal.aborted, true)
  running.reject(new Error('late failure'))
  await running.done
  assert.deepEqual(active.events, [])

  const aborted = scans(createDenDirectoryTasks(AbortSignal.abort()))
  await aborted.start(undefined).done
  assert.deepEqual(aborted.calls, [])
})

const turn = () => new Promise(resolve => setImmediate(resolve))

test('manual Open submits the exact absolute path to Host after a list error; denial stays in the same form', async t => {
  const owner = new AbortController(), scans = [], writes = []
  const { React, mount } = createComponentHarness()
  const Directory = createDenDirectoryView(React)
  let view
  const result = denPickWorkspaceDirectory({ supportsNative: false, signal: owner.signal,
    createWorkspace(input) { const reply = deferred(); writes.push({ input, reply }); return reply.promise },
    commitFallback({ signal, commit }) {
      return new Promise(onPick => {
        const dialog = { open: false, showModal() { this.open = true }, close() { this.open = false }, contains: () => true, ownerDocument: {} }
        view = mount(Directory, { request: { signal, onPick, onCommit: commit }, t: key => key,
          listDirectory(path) { scans.push(path); throw Error('cannot read directory listing') }, createDirectory: assert.fail,
        }, tree => { if (tree) tree.props.ref.current = dialog })
      })
    },
  })
  t.after(() => { owner.abort(); view.unmount() })
  const button = text => nodes(view.tree, n => n.type === 'button' && n.children[0] === text)[0].props
  const input = () => nodes(view.tree, n => n.props['aria-label'] === 'directoryPath' && n.type === 'input')[0].props
  const change = path => { input().onChange({ target: { value: path } }); view.render() }
  const submit = () => nodes(view.tree, n => n.type === 'form')[0].props.onSubmit({ preventDefault() {} })
  const alerts = () => nodes(view.tree, n => n.props.role === 'alert').flatMap(n => n.children)
  await turn(); view.render()
  assert.deepEqual(alerts(), ['directoryReadFailed'])
  for (const path of ['relative/path', 'D:relative', '/bad\0path']) {
    change(path); assert.equal(button('open').disabled, true)
  }
  for (const path of ['D:\\workspace', '\\\\server\\share\\workspace', '/usable/workspace ']) {
    change(path); assert.equal(button('open').disabled, false); assert.equal(button('directoryNew').disabled, true)
  }
  input().onCompositionStart(); submit(); await turn()
  assert.equal(writes.length, 0)
  input().onCompositionEnd()
  const open = button('open').onClick
  open(); open(); await turn(); view.render()
  assert.equal(button('open').disabled, true)
  assert.deepEqual(writes.map(({ input }) => input), [{ path: '/usable/workspace ' }])
  writes[0].reply.reject(Error('Workspace access denied by Host')); await turn(); view.render()
  assert.deepEqual(alerts(), ['Workspace access denied by Host'])
  assert.equal(input().value, '/usable/workspace ')
  assert.equal(button('open').disabled, false)
  change('/accepted/workspace'); submit(); await turn()
  assert.deepEqual(writes.map(({ input }) => input), [{ path: '/usable/workspace ' }, { path: '/accepted/workspace' }])
  assert.deepEqual(scans, [undefined], 'Open does not implicitly browse the typed path')
  const workspace = { workspaceId: 'created', path: '/accepted/workspace' }
  writes[1].reply.resolve(workspace)
  assert.equal(await result, workspace)
  assert.equal(view.render(), null)
})

test('Go can browse independently; a pending scan cannot replace the typed Open destination with the previous listing', async t => {
  const { React, mount } = createComponentHarness(), list = deferred(), submit = deferred()
  const scans = [], paths = [], picks = [], owner = new AbortController()
  const first = { path: '/listed', crumbs: [], entries: [] }
  const dialog = { showModal() {} }
  const view = mount(createDenDirectoryView(React), { request: { signal: owner.signal,
    onCommit(path) { paths.push(path); return submit.promise }, onPick: result => picks.push(result) },
    listDirectory(path, signal) { scans.push({ path, signal }); return path ? list.promise : first },
    createDirectory: assert.fail, t: key => key,
  }, tree => { if (tree) tree.props.ref.current = dialog })
  t.after(() => { owner.abort(); view.unmount() })
  const button = text => nodes(view.tree, n => n.type === 'button' && n.children[0] === text)[0].props
  const input = () => nodes(view.tree, n => n.type === 'input')[0].props
  await turn(); view.render()
  assert.equal(button('directoryNew').disabled, false)
  input().onChange({ target: { value: '/typed' } }); view.render()
  assert.equal(button('directoryNew').disabled, true)
  button('directoryGo').onClick(); await turn(); view.render()
  assert.deepEqual(scans.map(scan => scan.path), [undefined, '/typed'])
  assert.equal(button('open').disabled, false)
  button('open').onClick(); await turn()
  assert.deepEqual(paths, ['/typed'])
  assert.equal(scans[1].signal.aborted, true)
  list.resolve({ ...first, path: '/stale' }); await turn(); view.render()
  assert.equal(input().value, '/typed')
  button('cancel').onClick(); submit.resolve('late'); await turn()
  assert.deepEqual(picks, [null])
})
