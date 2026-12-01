import assert from 'node:assert/strict'
import test from 'node:test'
import { createDenDirectoryTasks } from '../src/den-directory-view.mjs'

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
