import { MODES } from './text.mjs'

const errors = {
  invalid: 'memoryInvalid', conflict: 'memoryConflict', storage: 'memoryStorage', unavailable: 'memoryUnavailable',
  limit: 'memoryLimit', locked: 'memoryLocked', denied: 'memoryDenied',
}

function check(input, data) {
  switch (input.action) {
    case 'mode': case 'setMode':
      if (!Object.hasOwn(MODES, data?.mode) || typeof data.locked !== 'boolean') throw Error('unavailable')
      if (input.mode && data.mode !== input.mode) throw Error(data.locked ? 'locked' : 'conflict')
      break
    case 'settings': case 'setDefault':
      if (!Object.hasOwn(MODES, data?.defaultMode) || !Array.isArray(data.projects)) throw Error('unavailable')
      if (input.mode && data.defaultMode !== input.mode) throw Error('conflict')
      break
    default:
      if (!Array.isArray(data?.records)) throw Error('unavailable')
  }
}

// A request belongs to exactly one session/scope. Never reuse the previous
// resource's snapshot, even in the render before layout effects are committed.
export function createResourceHook(React, memory) {
  return function useResource(query, active = true) {
    const key = JSON.stringify(query)
    const [snapshot, publish] = React.useState(null)
    const resource = React.useMemo(() => {
      const read = JSON.parse(key)
      let current, data, failure, mounted = false, writing = false, invalidated = false
      async function run(change, manual = false) {
        if (!read || !mounted) return false
        if (writing) {
          if (!change) invalidated = true
          return false
        }
        // A native select can restore window focus (and trigger a read) just
        // before change. Let the explicit compare-and-set supersede that read.
        if (change && !data) return false
        current?.abort()
        const request = current = new AbortController()
        writing = !!change
        // Focus and cross-window notifications can trail a failed write. A
        // background read must not silently turn that failure into success.
        if (writing || manual) failure = null
        publish({ resource, data, busy: writing ? 'write' : 'read', ...failure })
        try {
          const result = await memory.request(change ?? read, request.signal)
          if (request.signal.aborted) return false
          check(change ?? read, result)
          data = result
          publish({ resource, data, ...failure })
          return true
        } catch (error) {
          if (request.signal.aborted) return false
          const errorKey = Object.hasOwn(errors, error?.message) ? errors[error.message] : 'memoryUnavailable'
          const duplicate = errorKey === 'memoryConflict' && ['add', 'update'].includes(change?.action)
          const problem = { failed: writing ? 'write' : 'read', error: duplicate ? 'memoryDuplicate' : errorKey }
          if (writing) failure = problem
          publish({ resource, data, ...problem })
          invalidated = false
          return false
        } finally {
          if (current === request) {
            current = null
            writing = false
            if (invalidated) { invalidated = false; void run() }
          }
        }
      }
      return {
        commit: run, refresh: () => run(undefined, true), invalidate: () => run(),
        mount() {
          mounted = true
          return () => { mounted = false; current?.abort(); current = null; writing = invalidated = false }
        },
      }
    }, [key])
    React.useLayoutEffect(resource.mount, [resource])
    React.useLayoutEffect(() => {
      if (!query || !active) return
      void resource.invalidate()
      return memory.subscribe(resource.invalidate, query)
    }, [resource, active])
    return { ...(snapshot?.resource === resource ? snapshot : { busy: query && active ? 'read' : null }),
      commit: resource.commit, refresh: resource.refresh }
  }
}
