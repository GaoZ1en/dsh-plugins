// A plugin update replaces this module, not the current inner Window. Serialize
// generations there, not in the Cordis service registry or persistent storage.
// Recovery contains only failed/unfinished note drafts, never file handles.
const DEN_CLIENT_LIFETIME = Symbol.for('@koishi/dsh-desk/client-lifetime/v1')

export function denClientLifetime(win) {
  if (Object.hasOwn(win, DEN_CLIENT_LIFETIME)) return win[DEN_CLIENT_LIFETIME]
  const lifetime = { stopping: null, recovery: new Map(), hasLiveDraft: null }
  Object.defineProperty(win, DEN_CLIENT_LIFETIME, { value: lifetime })
  // One guard for the window, including the gap while an update is draining
  // and any unresolved conflict parked while the plugin is disabled.
  win.addEventListener?.('beforeunload', event => {
    if (!lifetime.recovery.size && !lifetime.hasLiveDraft?.()) return
    event.preventDefault(); event.returnValue = true
  })
  return lifetime
}

// Invoke all disposers now (in ownership order), then await every asynchronous
// release. A failed optional service cannot strand unrelated leases or timers.
export async function closeDenResources(disposers) {
  const results = await Promise.allSettled(disposers.filter(Boolean).map(async dispose => dispose()))
  const errors = results.filter(result => result.status === 'rejected').map(result => result.reason)
  if (errors.length) throw new AggregateError(errors, 'Desk cleanup failed')
}

export function activateDenClient(ctx, lifetime, start) {
  let live = true, resources
  ctx.effect(() => () => {
    live = false
    if (!resources) return
    // Publish the barrier before starting cleanup. An immediate reactivation
    // cannot register duplicate shortcuts or restore notes against an old save.
    let finish
    const barrier = new Promise(resolve => { finish = resolve })
    lifetime.stopping = barrier
    let result
    try { result = resources() } catch (error) { result = Promise.reject(error) }
    return Promise.resolve(result).finally(() => {
      if (lifetime.stopping === barrier) lifetime.stopping = null
      finish()
    })
  })
  const activate = () => { if (live) resources = start(lifetime.recovery) }
  // Cordis registrations have a synchronous first activation. The old fiber's
  // effect also returns its promise for loaders that already await disposal.
  if (lifetime.stopping) return lifetime.stopping.then(activate)
  activate()
}
