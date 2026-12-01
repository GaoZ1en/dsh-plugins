export const holdFrame = { type: 'retained' }
export const environment = { maxCols: 170, maxRows: 90, maxInputBytes: 120, maxBufferedBytes: 800, scrollback: 1000 }
export const good = value => ({ ok: true, value })
export const info = (id, overrides) => ({ id, cols: 80, rows: 24, state: 'running', shell: { path: '/bin/zsh' }, ...overrides })
export const snapshot = (id, overrides) => ({ type: 'snapshot', info: info(id), sequence: 10, writable: true, screen: 'screen', ...overrides })

function channel(signal) {
  const queue = []
  let wake
  let closed = false
  const push = frame => { queue.push(frame); wake?.() }
  const close = () => { closed = true; wake?.() }
  signal.addEventListener('abort', close, { once: true })
  if (signal.aborted) close()
  return { push, close, async *[Symbol.asyncIterator]() {
    try {
      while (!closed) {
        if (!queue.length) await new Promise(resolve => { wake = resolve })
        else yield queue.shift()
      }
    } finally { signal.removeEventListener('abort', close) }
  } }
}

export function fakeRemote({ autoHold = true, environments = environment, watch = false } = {}) {
  const calls = []
  const holds = []
  const attachments = []
  const rosters = []
  const opened = []
  const accepted = []
  const terminal = {
    async environment(session, signal) { calls.push(['environment', session, signal]); return good(environments) },
    async shells(session, signal) { calls.push(['shells', session, signal]); return good([{ path: '/bin/zsh' }]) },
    async create(session, request, signal) { calls.push(['create', session, request, signal]); return good(info(request.id)) },
    retain(session, id, signal) {
      calls.push(['retain', session, id, signal]); const feed = channel(signal)
      holds.push({ id, feed, signal })
      if (autoHold) feed.push(holdFrame)
      return feed
    },
    attach(session, id, signal) {
      calls.push(['attach', session, id, signal]); const feed = channel(signal)
      const sent = []
      attachments.push({ id, feed, signal, sent })
      return { ...feed, send(command) { sent.push(command) } }
    },
    async close(session, id) { calls.push(['close', session, id]); return good(undefined) },
  }
  if (watch) terminal.watch = (session, signal) => {
    calls.push(['watch', session, signal]); const feed = channel(signal)
    rosters.push({ session, feed, signal })
    return feed
  }
  function $stream(options) {
    const lifetime = new AbortController()
    let generationAbort
    let restart = false
    opened.push({ options, restart() { restart = true; generationAbort.abort(new Error('carrier failed')) } })
    return {
      dispose() { lifetime.abort() },
      async *[Symbol.asyncIterator]() {
        let generation = 0
        while (!lifetime.signal.aborted) {
          generationAbort = new AbortController()
          const signal = AbortSignal.any([lifetime.signal, generationAbort.signal])
          generation++
          try {
            for await (const value of options.open(signal)) {
              if (signal.aborted) break
              yield { generation, signal, value, accept() { accepted.push([options.name, generation, value.type]) } }
            }
            if (lifetime.signal.aborted) break
            if (!restart) throw options.ended()
            restart = false
            options.carrierFailed?.()
          } finally { generationAbort.abort() }
        }
      },
    }
  }
  const remote = { terminal, $stream }
  return { remote, calls, holds, attachments, rosters, opened, accepted }
}
