// The terminal Remote owns the PTY; the gateway's RemoteStream owns reconnection.
// A board retains its exact identity across desks. Only a visible body attaches
// output/input; neither stopping a follower nor losing a hold closes the PTY.
const DEN_TERMINAL_ID = /^[\w-]{1,128}$/u
const DEN_TERMINAL_EMPTY_STATE = Object.freeze({ phase: 'idle', writable: false })
const denTerminalBytes = new TextEncoder()

function denTerminalCommandBytes(input, sequence) {
  return denTerminalBytes.encode(JSON.stringify({ ...input, sequence })).byteLength
}

function denTerminalWriteFrame(segment, start, sequence, frame) {
  const { input: { data }, maxRaw, maxEncoded, baseEncoded, overhead } = segment
  const fixed = baseEncoded + String(sequence).length
  const jsonLimit = maxEncoded - fixed
  let end = start, raw = 0, json = 0
  while (end < data.length) {
    const point = data.codePointAt(end)
    const wide = point > 0xffff
    const bytes = wide ? 4 : point <= 0x7f ? 1 : point <= 0x7ff ? 2 : 3
    // JSON escapes lone surrogates; TextEncoder uses a three-byte replacement.
    const quoted = point === 0x22 || point === 0x5c || (point >= 8 && point <= 13 && point !== 11) ? 2
      : point < 0x20 || (point >= 0xd800 && point <= 0xdfff) ? 6 : bytes
    if (raw + bytes > maxRaw || json + quoted > jsonLimit) break
    raw += bytes; json += quoted; end += wide ? 2 : 1
  }
  if (end === start) return false
  frame.end = end
  frame.raw = raw
  frame.encoded = fixed + json
  frame.framed = frame.encoded + overhead
  return true
}

function denTerminalInputSegment(input, lastSequence, environment, window) {
  if (lastSequence === Number.MAX_SAFE_INTEGER) return null
  const overhead = window?.frameOverheadBytes ?? 0
  const maxEncoded = Math.min(environment.maxBufferedBytes, window ? window.maxBytes - overhead : Infinity)
  if (input.type !== 'write') {
    const sequence = lastSequence + 1
    const encoded = denTerminalCommandBytes(input, sequence)
    return encoded <= maxEncoded ? { input, lastSequence: sequence, frame: { raw: 0, encoded, framed: encoded + overhead }, next: null } : null
  }
  const segment = { input, maxRaw: environment.maxInputBytes, maxEncoded, overhead,
    baseEncoded: denTerminalCommandBytes({ ...input, data: '' }, 0) - 1, offset: 0, frame: null, next: null }
  // Validate and reserve safe sequences atomically with constant scratch space.
  // Only the original string is retained; create wire commands as credit allows.
  const scratch = {}
  let sequence = lastSequence
  let offset = 0
  do {
    if (sequence === Number.MAX_SAFE_INTEGER || !denTerminalWriteFrame(segment, offset, ++sequence, scratch)) return null
    offset = scratch.end
  } while (offset < input.data.length)
  segment.lastSequence = sequence
  return segment
}

class DenTerminalIssue extends Error {
  constructor(issue) { super(issue); this.issue = issue }
}

function denTerminalIssue(error) {
  if (error?.issue) return error.issue
  if (error?.code === 'terminal/unavailable' || error?.code === 'session/not-found') return 'missing'
  return 'failed'
}

function denTerminalValue(result) {
  if (result?.ok !== true) throw result?.error ?? new DenTerminalIssue('unavailable')
  return result.value
}

function denTerminalWait(signal, register) {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    let unregister
    const settle = (callback, result) => {
      signal.removeEventListener('abort', abort)
      unregister?.()
      callback(result)
    }
    const abort = () => settle(reject, signal.reason)
    signal.addEventListener('abort', abort, { once: true })
    unregister = register(value => settle(resolve, value), error => settle(reject, error))
    if (signal.aborted) abort()
  })
}

function denTerminalInfoMatches(record, info) {
  return info?.id === record.terminalId && Number.isSafeInteger(info.cols) && info.cols >= 2
    && Number.isSafeInteger(info.rows) && info.rows >= 1
}

/** The returned board data is metadata only; the runtime never persists screen or input. */
export function createDenTerminalRuntime({ remote, randomId = () => globalThis.crypto.randomUUID(), onExited } = {}) {
  const records = new Map()
  const rosters = new Map()
  const detaching = new Set()
  let disposed = false
  function terminalRemote() {
    if (!remote?.terminal) throw new DenTerminalIssue('unavailable')
    return remote.terminal
  }
  function dropStream(stream) {
    if (!stream) return
    const cleanup = Promise.resolve().then(() => stream.dispose()).catch(() => {}).finally(() => detaching.delete(cleanup))
    detaching.add(cleanup)
  }
  function isLive(record) {
    return !disposed && !record.closed && !record.lifetime.signal.aborted && records.get(record.id) === record
  }
  function hasExitEvidence(record, id) {
    return Boolean(id && record && isLive(record) && record.ledgerId === id && record.terminalId === id && record.exitId === id)
  }
  function notifyExit(record) {
    const id = record.exitId
    if (typeof onExited !== 'function' || !hasExitEvidence(record, id) || record.closing
      || record.exitQueued?.id === id || record.exitNotified === id) return
    const ticket = { id }
    record.exitQueued = ticket
    // Do not re-enter board reconciliation, and recheck the exact committed
    // identity after the current ledger transaction has returned.
    queueMicrotask(() => {
      if (record.exitQueued !== ticket) return
      record.exitQueued = null
      if (!hasExitEvidence(record, id) || record.closing || record.exitNotified === id) return
      record.exitNotified = id
      try { onExited(record.id, record.sessionId, id) } catch { /* Observer failures do not stop native streams. */ }
    })
  }
  function observeExit(record, id, info) {
    if (!id || !isLive(record) || info?.id !== id || info.state !== 'exited') return
    // A shared roster can see a just-created identity before the create RPC
    // returns. Keep only exact evidence, and wait for the ledger to adopt it.
    if (record.terminalId !== id && (!record.creation || record.attemptId !== id)) return
    record.exitId = id
    notifyExit(record)
  }
  function stopRoster(sessionId, roster) {
    if (rosters.get(sessionId) !== roster) return
    rosters.delete(sessionId)
    dropStream(roster.stream)
  }
  function ensureRoster(sessionId) {
    if (rosters.has(sessionId)) return
    let terminal
    try { terminal = terminalRemote() } catch { return }
    if (typeof terminal.watch !== 'function') return // Attach frames still provide evidence.
    const roster = { stream: null }
    rosters.set(sessionId, roster)
    try {
      roster.stream = remote.$stream({
        name: 'Den terminal roster',
        open: signal => terminal.watch(sessionId, signal),
        ended: () => new DenTerminalIssue('disconnected'),
      })
      void (async () => {
        try {
          let generation
          for await (const item of roster.stream) {
            if (rosters.get(sessionId) !== roster || disposed) return
            if (item.signal.aborted || !Array.isArray(item.value)) continue
            if (generation !== item.generation) { item.accept(); generation = item.generation }
            const exited = new Map(item.value.filter(info => info?.state === 'exited').map(info => [info.id, info]))
            for (const record of records.values()) {
              if (record.sessionId !== sessionId) continue
              const id = record.terminalId ?? record.attemptId
              observeExit(record, id, exited.get(id))
            }
          }
        } catch { /* An unavailable roster does not establish process exit. */ }
        finally { stopRoster(sessionId, roster) }
      })()
    } catch { stopRoster(sessionId, roster) }
  }
  function patch(record, change) {
    if (record.lifetime.signal.aborted) return
    record.state = Object.freeze({ ...record.state, ...change })
    for (const notify of [...record.listeners]) notify()
  }
  function stopOutput(record) {
    const stream = record.output
    record.output = null
    if (record.attachment) stopAttachment(record.attachment)
    record.attachment = null
    dropStream(stream)
  }
  function stopHold(record) {
    const hold = record.hold
    record.hold = null
    if (!hold) return
    for (const waiter of [...hold.waiters]) waiter.reject(new DenTerminalIssue('disconnected'))
    dropStream(hold.stream)
  }
  function stopRecord(record) {
    stopOutput(record)
    stopHold(record)
    record.lifetime.abort()
    record.listeners.clear()
  }
  function adoptId(record, id) {
    if (id === record.terminalId) return
    stopOutput(record)
    stopHold(record)
    record.terminalId = id
    record.attemptId = null
    if (record.exitId !== id) record.exitId = null
    record.exitQueued = null
    record.exitNotified = null
    patch(record, { ...DEN_TERMINAL_EMPTY_STATE, info: undefined, issue: undefined, environment: undefined })
    if (id) {
      ensureHold(record)
      if (record.renderer) connect(record)
    }
  }
  function ensureHold(record) {
    if (!record.terminalId || record.closing || record.closed || record.lifetime.signal.aborted || record.hold) return record.hold
    const hold = { signal: null, error: null, waiters: new Set(), stream: null }
    const id = record.terminalId
    record.hold = hold
    function markError(error) {
      if (record.hold !== hold || record.closed || record.closing) return
      hold.error = error
      hold.signal = null
      for (const waiter of [...hold.waiters]) waiter.reject(error)
      stopOutput(record)
      patch(record, { phase: 'failed', writable: false, issue: denTerminalIssue(error) })
    }
    try {
      const terminal = terminalRemote()
      hold.stream = remote.$stream({
        name: 'Den terminal hold',
        open: signal => terminal.retain(record.sessionId, id, signal),
        ended: () => new DenTerminalIssue('disconnected'),
        carrierFailed: () => {
          if (record.hold !== hold) return
          hold.signal = null
          patch(record, { phase: 'disconnected', writable: false, issue: undefined })
        },
      })
      void (async () => {
        try {
          for await (const item of hold.stream) {
            if (record.hold !== hold) return
            if (item.value?.type !== 'retained' || (hold.signal && !hold.signal.aborted)) throw new DenTerminalIssue('failed')
            item.accept()
            hold.signal = item.signal
            for (const waiter of [...hold.waiters]) waiter.resolve()
          }
          if (record.hold === hold) markError(new DenTerminalIssue('disconnected'))
        } catch (error) { markError(error) }
      })()
    } catch (error) { markError(error) }
    return hold
  }
  async function waitHold(hold, signal) {
    signal.throwIfAborted()
    if (!hold) throw new DenTerminalIssue('unavailable')
    if (hold.error) throw hold.error
    if (hold.signal && !hold.signal.aborted) return
    await denTerminalWait(signal, (resolve, reject) => {
      const waiter = { resolve, reject }
      hold.waiters.add(waiter)
      return () => hold.waiters.delete(waiter)
    })
  }
  function failAttachment(record, issue) {
    stopOutput(record)
    patch(record, { phase: 'failed', writable: false, issue })
  }
  function discardTerminalQueue(attachment) {
    attachment.first = attachment.last = null
    attachment.desiredSize = null
    attachment.controlLost = true
  }
  function stopAttachment(attachment) {
    discardTerminalQueue(attachment)
    attachment.pending.clear()
    attachment.abort.abort()
  }
  function denTerminalFlush(record, attachment) {
    const { environment } = record.state
    while (record.attachment === attachment && record.state.writable && !attachment.controlLost && !attachment.signal.aborted && attachment.first) {
      const segment = attachment.first
      const sequence = attachment.sent + 1
      if (!segment.frame) {
        const frame = {}
        if (!denTerminalWriteFrame(segment, segment.offset, sequence, frame)) { failAttachment(record, 'failed'); return }
        segment.frame = frame
      }
      const next = segment.frame
      if (attachment.raw + next.raw > environment.maxInputBytes || attachment.encoded + next.encoded > environment.maxBufferedBytes
        || (attachment.window && attachment.inFlight + next.framed > attachment.window.maxBytes)) break
      const command = segment.input.type === 'write'
        ? { ...segment.input, data: segment.input.data.slice(segment.offset, next.end), sequence }
        : { ...segment.input, sequence }
      if (sequence === segment.lastSequence) {
        attachment.first = segment.next
        if (!attachment.first) attachment.last = null
      } else {
        segment.offset = next.end
        segment.frame = null
      }
      attachment.sent = sequence
      attachment.pending.set(sequence, next)
      attachment.raw += next.raw
      attachment.encoded += next.encoded
      attachment.inFlight += next.framed
      try { attachment.handle.send(command) } catch { failAttachment(record, 'failed'); return }
    }
  }
  function send(record, input) {
    const attachment = record.attachment
    const { environment, writable, info } = record.state
    if (!writable || !attachment?.ready || attachment.controlLost || attachment.signal.aborted || !record.renderer || !environment || !info) return false
    const segment = denTerminalInputSegment(input, attachment.reserved, environment, attachment.window)
    if (!segment) {
      patch(record, { issue: 'inputRejected' })
      return false
    }
    attachment.reserved = segment.lastSequence
    if (attachment.last) attachment.last.next = segment
    else attachment.first = segment
    attachment.last = segment
    if (record.state.issue === 'inputRejected') patch(record, { issue: undefined })
    denTerminalFlush(record, attachment)
    return record.attachment === attachment
  }
  function connect(record, retry = false) {
    if (!record.renderer || !record.terminalId || record.closed || record.closing || record.lifetime.signal.aborted) return
    if (record.output && !retry) return
    stopOutput(record)
    if (retry && record.hold?.error) stopHold(record)
    const hold = ensureHold(record)
    if (hold?.error) return
    const id = record.terminalId
    const render = record.renderer
    let stream
    patch(record, { phase: 'connecting', writable: false, issue: undefined })
    try {
      const terminal = terminalRemote()
      stream = remote.$stream({
        name: 'Den terminal output',
        async *open(signal) {
          await waitHold(hold, signal)
          const environment = denTerminalValue(await terminal.environment(record.sessionId, signal))
          signal.throwIfAborted()
          if (record.output !== stream) return
          patch(record, { environment })
          const handle = terminal.attach(record.sessionId, id, signal)
          const attachment = { handle, signal, abort: new AbortController(), first: null, last: null, pending: new Map(),
            sent: 0, reserved: 0, acknowledged: 0, raw: 0, encoded: 0, inFlight: 0,
            window: undefined, ready: false, controlLost: false, desiredSize: null, outputSequence: null }
          record.attachment = attachment
          try { yield* handle }
          finally {
            stopAttachment(attachment)
            if (record.attachment === attachment) record.attachment = null
          }
        },
        ended: () => new DenTerminalIssue('disconnected'),
        carrierFailed: () => {
          if (record.output === stream) patch(record, { phase: 'disconnected', writable: false, issue: undefined })
        },
      })
      record.output = stream
    } catch (error) {
      patch(record, { phase: 'failed', writable: false, issue: denTerminalIssue(error) })
      return
    }
    void (async () => {
      try {
        for await (const item of stream) {
          if (record.output !== stream) return
          const { value: frame } = item
          const attachment = record.attachment
          if (!attachment || attachment.signal !== item.signal) throw new DenTerminalIssue('failed')
          if (!attachment.ready) {
            if (frame.type !== 'snapshot' || !denTerminalInfoMatches(record, frame.info)
              || !Number.isSafeInteger(frame.sequence) || frame.sequence < 0) throw new DenTerminalIssue('failed')
            attachment.outputSequence = frame.sequence
            const window = frame.inputWindow
            const environment = record.state.environment
            if (!Number.isSafeInteger(environment?.maxInputBytes) || environment.maxInputBytes < 1
              || !Number.isSafeInteger(environment.maxBufferedBytes) || environment.maxBufferedBytes < 1
              || (window && (!Number.isSafeInteger(window.maxBytes) || !Number.isSafeInteger(window.frameOverheadBytes)
                || window.frameOverheadBytes < 0 || window.maxBytes <= window.frameOverheadBytes))) throw new DenTerminalIssue('failed')
            attachment.window = window
            // Do not report writable until xterm has applied the fresh screen.
            await render(frame, AbortSignal.any([item.signal, attachment.abort.signal]))
            if (record.output !== stream) return
            if (item.signal.aborted) continue
            attachment.ready = true
            item.accept()
          } else if (frame.type === 'snapshot') throw new DenTerminalIssue('failed')
          if (frame.type === 'snapshot' || frame.type === 'state') {
            if (!denTerminalInfoMatches(record, frame.info)) throw new DenTerminalIssue('failed')
            const prior = record.state.info
            if (frame.type === 'state' && (prior?.cols !== frame.info.cols || prior?.rows !== frame.info.rows)) {
              await render(frame, AbortSignal.any([item.signal, attachment.abort.signal]))
              if (record.output !== stream) return
            }
            if (item.signal.aborted) continue
            observeExit(record, id, frame.info)
            if (!frame.writable || frame.info.state !== 'running') {
              // It will never regain control on this physical attachment. Never queue stale input for later.
              discardTerminalQueue(attachment)
            }
            patch(record, { phase: 'connected', info: frame.info, writable: !attachment.controlLost, issue: undefined })
          } else if (frame.type === 'output') {
            if (!Number.isSafeInteger(frame.sequence) || frame.sequence !== attachment.outputSequence + 1) throw new DenTerminalIssue('failed')
            attachment.outputSequence = frame.sequence
            await render(frame, AbortSignal.any([item.signal, attachment.abort.signal]))
          } else if (frame.type === 'ack') {
            const sent = attachment.pending.get(frame.sequence)
            if (!sent || frame.sequence !== ++attachment.acknowledged) throw new DenTerminalIssue('failed')
            attachment.pending.delete(frame.sequence)
            attachment.raw -= sent.raw
            attachment.encoded -= sent.encoded
            attachment.inFlight -= sent.framed
            if (frame.refusal) {
              discardTerminalQueue(attachment)
              patch(record, { writable: false })
            }
            denTerminalFlush(record, attachment)
          } else throw new DenTerminalIssue('failed')
        }
      } catch (error) {
        if (record.output === stream) {
          stopOutput(record)
          const issue = denTerminalIssue(error)
          const exited = record.state.info?.state === 'exited' && issue === 'disconnected'
          patch(record, { phase: exited ? 'connected' : issue === 'disconnected' ? 'disconnected' : 'failed', writable: false,
            issue: exited || issue === 'disconnected' ? undefined : issue })
        }
      }
    })()
  }
  function recordFor(board) {
    if (disposed || typeof board?.id !== 'string' || !board.id || typeof board.sessionId !== 'string' || !board.sessionId
      || [board.terminalId, board.terminalAttemptId].some(id => id != null && (typeof id !== 'string' || !DEN_TERMINAL_ID.test(id)))) throw new DenTerminalIssue('unavailable')
    const previous = records.get(board.id)
    if (previous?.sessionId === board.sessionId) {
      // A delayed parent snapshot without the new ID cannot undo an explicit Start.
      if (board.terminalId && !previous.creation && !previous.closing && !previous.closed) adoptId(previous, board.terminalId)
      if (!previous.terminalId && !previous.attemptId && board.terminalAttemptId) previous.attemptId = board.terminalAttemptId
      return previous
    }
    if (previous) stopRecord(previous)
    const record = { id: board.id, sessionId: board.sessionId, terminalId: board.terminalId || null, attemptId: board.terminalId ? null : board.terminalAttemptId ?? null,
      ledgerId: null, exitId: null, exitQueued: null, exitNotified: null,
      lifetime: new AbortController(), listeners: new Set(), state: DEN_TERMINAL_EMPTY_STATE,
      hold: null, renderer: null, attachment: null, output: null, creation: null, closing: null, closed: false }
    record.view = Object.freeze({
      getSnapshot: () => record.state,
      subscribe(notify) { record.listeners.add(notify); return () => record.listeners.delete(notify) },
      mount(render) {
        record.renderer = render
        connect(record, Boolean(record.output))
        return () => {
          if (record.renderer !== render) return
          record.renderer = null
          stopOutput(record)
          if (record.state.writable) patch(record, { writable: false })
        }
      },
      reconnect: () => connect(record, true),
      write: (data, typed = false) => typeof data === 'string' && data.length > 0 && send(record, { type: 'write', data, ...(typed ? { typed: true } : {}) }),
      resize(cols, rows) {
        const attachment = record.attachment
        const { info, environment } = record.state
        if (!attachment || !info || !environment || !Number.isSafeInteger(cols) || !Number.isSafeInteger(rows) || cols < 2 || rows < 1) return false
        cols = Math.min(cols, environment.maxCols)
        rows = Math.min(rows, environment.maxRows)
        const desired = attachment.desiredSize
        if ((desired ?? info).cols === cols && (desired ?? info).rows === rows) return false
        if (!send(record, { type: 'resize', cols, rows })) return false
        attachment.desiredSize = { cols, rows }
        return true
      },
    })
    records.set(board.id, record)
    return record
  }
  function reconcileBoards(boards) {
    if (disposed) return
    const ids = new Set()
    const sessions = new Set()
    for (const board of boards) {
      try {
        const record = recordFor(board)
        ids.add(record.id)
        record.ledgerId = board.terminalId ?? null
        if (isLive(record) && record.ledgerId && record.ledgerId === record.terminalId) sessions.add(record.sessionId)
        ensureHold(record)
        notifyExit(record)
      } catch { /* One malformed or stale board must not block the rest. */ }
    }
    for (const [id, record] of records) {
      if (!ids.has(id)) { stopRecord(record); records.delete(id) }
    }
    for (const [sessionId, roster] of rosters) if (!sessions.has(sessionId)) stopRoster(sessionId, roster)
    for (const sessionId of sessions) ensureRoster(sessionId)
  }
  async function create(board, reserveAttempt) {
    const record = recordFor(board)
    if (record.creation) return record.creation
    if (record.closing || record.closed || record.terminalId) throw new DenTerminalIssue('unavailable')
    const terminal = terminalRemote()
    const id = record.attemptId ?? randomId()
    if (typeof id !== 'string' || !DEN_TERMINAL_ID.test(id)) throw new DenTerminalIssue('unavailable')
    // The Desk owner durably reserves the Host id before submitting anything.
    // If the reply is lost, a later window can retry or close this same id.
    if (reserveAttempt && reserveAttempt(id) !== true) {
      patch(record, { phase: 'failed', writable: false, issue: 'failed' })
      throw new DenTerminalIssue('failed')
    }
    record.attemptId = id
    const signal = record.lifetime.signal
    const shellPath = typeof board.shellPath === 'string' && board.shellPath ? board.shellPath : undefined
    patch(record, { phase: 'creating', writable: false, issue: undefined })
    const op = Promise.resolve().then(async () => {
      const environment = denTerminalValue(await terminal.environment(record.sessionId, signal))
      signal.throwIfAborted()
      if (record.closing || record.closed) throw new DenTerminalIssue('unavailable')
      if (shellPath !== undefined) {
        const shells = denTerminalValue(await terminal.shells(record.sessionId, signal))
        if (!shells.some(shell => shell.path === shellPath)) throw new DenTerminalIssue('unavailable')
      }
      signal.throwIfAborted()
      if (record.closing || record.closed) throw new DenTerminalIssue('unavailable')
      const info = denTerminalValue(await terminal.create(record.sessionId, { id, cols: Math.min(80, environment.maxCols),
        rows: Math.min(24, environment.maxRows), ...(shellPath ? { shellPath } : {}) }, signal))
      signal.throwIfAborted()
      if (record.closing || record.closed || info?.id !== id) throw new DenTerminalIssue('unavailable')
      adoptId(record, id)
      observeExit(record, id, info)
      patch(record, { info, environment })
      return { terminalId: id, shellPath: info.shell?.path ?? shellPath }
    }).catch(error => {
      if (!record.closing && !record.closed) patch(record, { phase: 'failed', writable: false, issue: denTerminalIssue(error) })
      throw error
    }).finally(() => { if (record.creation === op) record.creation = null })
    record.creation = op
    return op
  }
  async function close(board) {
    const record = recordFor(board)
    if (record.closing) return record.closing
    if (record.closed) return
    const terminalId = record.terminalId ?? record.attemptId
    stopOutput(record)
    patch(record, { phase: 'closing', writable: false, issue: undefined })
    const op = Promise.resolve().then(async () => {
      if (terminalId) {
        // The Host close seals this ID before waiting for the published
        // allocation. Do not wait on a delayed or lost create reply first.
        try { denTerminalValue(await terminalRemote().close(record.sessionId, terminalId)) }
        catch (error) { if (error?.code !== 'session/not-found' && error?.code !== 'terminal/unavailable') throw error }
      }
      record.closed = true
      stopHold(record)
      patch(record, { phase: 'closed', writable: false, issue: undefined })
    }).catch(error => {
      patch(record, { phase: 'failed', writable: false, issue: denTerminalIssue(error) })
      throw error
    }).finally(() => {
      if (record.closing === op) { record.closing = null; notifyExit(record) }
    })
    record.closing = op
    return op
  }
  return Object.freeze({
    view: board => recordFor(board).view,
    reconcileBoards,
    syncBoards: reconcileBoards,
    hasExited(board) {
      const record = records.get(board?.id)
      return Boolean(record && record.sessionId === board.sessionId && hasExitEvidence(record, board.terminalId))
    },
    create,
    close,
    async dispose() {
      if (!disposed) {
        disposed = true
        for (const [sessionId, roster] of rosters) stopRoster(sessionId, roster)
        for (const record of records.values()) stopRecord(record)
        records.clear()
      }
      await Promise.all(detaching)
    },
  })
}
