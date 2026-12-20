// A baseline is the exact text and native CAS version accepted together. A
// draft also has its own revision, independent of read and write generations.
function denDraftKey(id, file) {
  return JSON.stringify([id, file.type, file.name, ...(file.path ? ['local', file.path]
    : file.source ? ['workspace', file.source.sessionId, file.source.path] : file.documentId ? ['native', file.documentId] : ['unregistered'])])
}

// Compute the window-local draft conversion without mutating the Map. Its
// caller commits the layout first, then applies these updates before publish.
export function denConvertRecoveredPaths(recovery, paths, meta) {
  const next = new Map(recovery)
  let unresolved = false
  for (const [slot, draft] of recovery ?? []) {
    let fields
    try { fields = JSON.parse(draft.key) } catch { /* unrelated slot */ }
    const id = fields?.[3] === 'native' && fields[4]
    const target = typeof draft?.target === 'string' && draft.target.startsWith('native:') ? draft.target.slice(7) : null
    if (!id && !target) continue
    const file = paths.has(id || target) && meta({ type: fields?.[1], name: fields?.[2], path: paths.get(id || target) })
    if (!file?.path || (!id && fields?.[3] !== 'workspace') || (id && target && target !== id)
      || (slot !== fields[0] && slot !== draft.key)) { unresolved = true; continue }
    const key = id ? denDraftKey(fields[0], file) : draft.key
    const nextSlot = slot === draft.key ? key : slot
    if (nextSlot !== slot && next.has(nextSlot)) { unresolved = true; continue }
    next.delete(slot)
    // v1's metadata stamp is not comparable to the v2 content version.
    // Discard just the old token; recovery must still match the exact bytes.
    const { version: _legacyVersion, ...content } = draft
    next.set(nextSlot, Object.freeze({ ...content, key, target: `local:${file.path}` }))
  }
  return { next, unresolved }
}

const HIDDEN_PDF_LIMIT = 2
const HIDDEN_PDF_BYTES = 64 * 1024 * 1024

export function createDenDocumentEngine(codec, { pollMs = 2400, autosaveMs = 850, recovery,
  setIntervalFn = globalThis.setInterval, clearIntervalFn = globalThis.clearInterval,
  setTimeoutFn = globalThis.setTimeout, clearTimeoutFn = globalThis.clearTimeout } = {}) {
  const records = new Map(), watched = new Set(), hiddenPdfs = new Set()
  let lifecycle = 'live', disposal, activeIds = null, ticker = null
  const current = r => records.get(r.id) === r
  const live = r => lifecycle === 'live' && current(r)
  const owns = (r, op) => current(r) && r.operation?.generation === op.generation
  const selected = r => !activeIds || activeIds.has(r.id)
  const visible = r => r.meta.type !== 'pdf' || selected(r)
  const issue = code => Object.assign(Error(code), { code })
  const keyFor = denDraftKey
  const targetFor = h => h?.isNativeDocument && codec.validPath(h.path) ? `local:${h.path}` : null
  const baseline = (file, payload, handle) => ({ text: payload.text, stamp: `${file.lastModified}:${file.size}`,
    version: handle?.isNativeDocument ? file.lastModified : undefined })
  function publish(r, patch) {
    if (!current(r)) return false
    const previous = r.state
    r.state = Object.freeze({ ...previous, ...patch,
      contentRevision: (previous.contentRevision ?? 0) + Number(typeof patch.text === 'string' && patch.text !== previous.text) })
    for (const fn of [...r.listeners]) fn()
    return true
  }
  function restore(r) {
    if (r.meta.documentId) return // Leave old drafts untouched until path conversion.
    const key = keyFor(r.id, r.meta)
    const primary = recovery?.get(r.id)
    const slot = primary?.key === key && primary.format === 1 ? r.id : key
    const d = recovery?.get(slot)
    if (!d || d.key !== key || d.format !== 1 || r.meta.type !== 'note'
      || typeof d.text !== 'string' || typeof d.baseline !== 'string') return
    r.base = { text: d.baseline, version: d.version }
    r.recovering = { target: d.target }
    r.state = Object.freeze({ ...r.state, text: d.text, opened: true, dirty: true, recoveryPending: true,
      conflict: !!d.conflict, error: d.conflict ? 'fileConflict' : undefined })
    recovery.delete(slot)
  }
  function record(board) {
    if (lifecycle !== 'live') return null
    const meta = codec.meta(board?.file)
    if (!meta) return null
    if (records.has(board.id)) {
      const existing = records.get(board.id), key = keyFor(board.id, meta)
      return key === keyFor(board.id, existing.meta) || key === existing.operation?.commitKey ? existing : null
    }
    const r = { id: board.id, meta, base: null, binding: null, operation: null, generation: 0, revision: 0,
      debounce: null, listeners: new Set(), state: Object.freeze({ ...meta, id: board.id,
        path: meta.path ?? meta.source?.path ?? meta.name, text: '', readOnly: true, opened: false }) }
    r.view = { getSnapshot: () => r.state, subscribe(fn) { r.listeners.add(fn); return () => r.listeners.delete(fn) } }
    restore(r)
    records.set(board.id, r)
    return r
  }
  function stopPoll(r) {
    watched.delete(r)
    if (!watched.size && ticker !== null) { clearIntervalFn(ticker); ticker = null }
  }
  function stopSave(r) { if (r.debounce !== null) clearTimeoutFn(r.debounce); r.debounce = null }
  function schedule(r) {
    stopSave(r)
    r.saveWanted = false
    if (!live(r) || !Number.isFinite(autosaveMs) || !r.binding?.writable || r.state.conflict || !r.state.dirty) return
    if (r.operation) { r.saveWanted = true; return }
    const timer = setTimeoutFn(() => {
      if (live(r) && r.debounce === timer) { r.debounce = null; void save(r.id, true) }
    }, autosaveMs)
    r.debounce = timer
  }
  function poll(r) {
    if (!live(r) || !selected(r) || !r.binding?.pollable || !Number.isFinite(pollMs)) { stopPoll(r); return }
    watched.add(r)
    if (ticker !== null) return
    const timer = setIntervalFn(() => {
      if (ticker !== timer) return
      for (const item of watched) if (!item.operation && !item.state.conflict) void refresh(item, 'poll')
    }, pollMs)
    ticker = timer
  }
  function begin(r, kind) {
    const op = { kind, generation: ++r.generation, revision: r.revision }
    r.operation = op
    return op
  }
  function finish(r, op, patch = {}) {
    if (!owns(r, op)) return false
    r.operation = null // observers may immediately start another operation
    const changed = publish(r, { loading: false, saving: false, ...patch })
    if (r.saveWanted && !r.state.error) schedule(r)
    return changed
  }
  const status = b => ({ readOnly: !b?.writable, writeReady: !!b?.writable,
    refreshable: !!b?.pollable,
    boundLocalPath: b?.handle?.isNativeDocument && !b.closed && codec.validPath(b.handle.path) ? b.handle.path : undefined })
  function closeBinding(b) {
    if (!b || b.closed) return
    b.closed = true
    try { return Promise.resolve(b.release?.()).catch(() => {}) } catch { /* already gone */ }
  }
  function dropCache(b) {
    // This cancels further range requests, not the grant. A one-off File has
    // nothing to revoke and stays available for re-reading.
    try { (b?.handle ?? b?.reader)?.dropCache?.() } catch { /* optional reader cache */ }
  }
  function makeBinding({ file, handle, reader, release }, type) {
    return { handle, reader: handle ? () => handle.getFile() : typeof reader === 'function' ? reader : () => file,
      writable: type === 'note' && handle?.isNativeDocument === true && typeof handle.saveVersion === 'function',
      pollable: !!handle || typeof reader === 'function', release }
  }
  function abandon(r) {
    const op = r.operation
    r.operation = null
    if (op?.candidate) { dropCache(op.candidate); void closeBinding(op.candidate) }
  }
  async function refresh(r, kind = 'reload') {
    const b = r.binding
    if (!live(r) || !visible(r) || !b || (r.operation && !(r.operation.kind === 'poll' && kind !== 'poll'))) return false
    const op = begin(r, kind)
    const quiet = kind === 'poll'
    if (!quiet) publish(r, { loading: true, error: undefined })
    let readFinished
    try {
      // The previous generation may still have one range request in flight.
      // Repeated hide/show never starts more than one byte pipeline per grant.
      if (b.reading) await b.reading
      if (!owns(r, op)) return false
      b.reading = new Promise(done => { readFinished = done })
      const file = await b.reader()
      if (!owns(r, op)) return false
      if (quiet && r.base?.stamp === `${file.lastModified}:${file.size}` && !r.state.conflict
        && (r.meta.type !== 'pdf' || (file.lastModified != null && !r.state.error))) { finishQuiet(); return true }
      const payload = await codec.read(file, r.meta.type)
      if (!owns(r, op)) return false
      const next = baseline(file, payload, b.handle)
      if (r.meta.type === 'note' && (r.revision !== op.revision || (r.state.dirty && kind !== 'discard'))) {
        // A discard applies to the draft confirmed at invocation, not to new
        // input accepted while the original was being read.
        if (r.state.conflict || r.base?.text !== next.text) finish(r, op, { dirty: true, conflict: true, error: 'fileConflict' })
        else {
          // Full, version-checked read on the same live binding: metadata may
          // have changed without changing a single byte of the UTF-8 original.
          r.base = next
          finishQuiet(); if (r.state.dirty) schedule(r)
        }
        return true
      }
      r.base = next
      // A range source owns a versioned read closure, not an indexable buffer.
      // Explicit retry must accept a fresh one even for the same stamp.
      if (!quiet && payload.bytes instanceof Uint8Array && r.state.bytes instanceof Uint8Array
        && r.state.bytes.length === payload.bytes.length && payload.bytes.every((v, i) => v === r.state.bytes[i])) payload.bytes = r.state.bytes
      finish(r, op, { ...payload, opened: true, suspended: false, missing: false, dirty: false, conflict: false, error: undefined })
      return true
    } catch (e) {
      if (owns(r, op)) {
        // A version changing between stat and read did not yield any text to
        // compare. A background check can try again without alarming the user.
        if (quiet && b.handle?.isNativeDocument && e?.code === 'fileConflict') { finishQuiet(); return false }
        // Never keep projecting a PDF after a failed access/version check.
        const failed = { missing: !!e?.missing, error: e?.code ?? 'fileReadFailed' }
        if (r.meta.type === 'pdf') {
          dropCache(b); r.base = null
          finish(r, op, { ...failed, bytes: undefined, opened: false })
        } else finish(r, op, failed)
      }
      return false
    } finally {
      if (readFinished) { b.reading = null; readFinished() }
      if (owns(r, op)) finishQuiet()
    }
    function finishQuiet() {
      if (quiet) { r.operation = null; if (r.saveWanted) schedule(r) }
      else finish(r, op)
    }
  }
  // Store an explicitly chosen identity before I/O. A successful checked
  // read is still required before publishing bytes or a writable editor.
  async function bind(board, grant = {}) {
    const r = record(board), handle = grant?.handle
    const candidate = makeBinding(grant ?? {}, r?.meta.type)
    const reject = () => { void closeBinding(candidate); return false }
    if (!r || !grant || (r.operation && r.operation.kind !== 'poll') || (!handle && typeof grant.reader !== 'function' && !grant.file)) return reject()
    let meta = codec.meta(board.file)
    if (keyFor(r.id, meta) !== keyFor(r.id, r.meta) || (handle && (!handle.isNativeDocument || handle.kind !== 'file' || typeof handle.getFile !== 'function' || handle.name !== meta.name))
      || (grant.file?.name && grant.file.name !== meta.name) || (handle?.isNativeDocument && !codec.validPath(handle.path))
      || meta.documentId || (meta.path && (!handle?.isNativeDocument || handle.path !== meta.path))) {
      publish(r, { error: 'fileMismatch' }); return reject()
    }
    const target = targetFor(handle)
    if (r.recovering && (!target || target !== r.recovering.target)) { publish(r, { error: 'fileMismatch' }); return reject() }
    if (r.state.dirty && !r.recovering) return reject()
    let old = r.binding
    const op = begin(r, 'bind')
    op.candidate = candidate
    stopPoll(r); stopSave(r)
    if (hiddenPdfs.has(r)) suspendPdf(r)
    else publish(r, { loading: true, error: undefined })
    try {
      if (grant.persist) {
        const registered = target && codec.meta({ ...meta, path: handle.path })
        if (!registered?.path) throw issue('fileMismatch')
        op.commitKey = keyFor(r.id, registered)
        if (grant.persist() !== true || !owns(r, op)) throw issue('filePathNotStored')
        r.meta = meta = registered // The chosen sheet identity is independent of I/O.
        r.binding = null; dropCache(old); void closeBinding(old); old = null
        if (!r.recovering) {
          r.base = null
          publish(r, { ...meta, ...status(null), opened: false, bytes: undefined, text: '' })
        }
      }
      let payload, next
      for (;;) {
        if (!owns(r, op)) return reject()
        // Ledger-backed or one-off PDF bindings can be parked without bytes.
        if (!visible(r)) break
        const visibility = op.visibility
        try {
          const file = await candidate.reader()
          if (!owns(r, op)) return reject()
          if (visibility !== op.visibility) continue
          payload = await codec.read(file, meta.type)
          if (!owns(r, op)) return reject()
          if (visibility !== op.visibility) { payload = undefined; continue }
          next = baseline(file, payload, handle)
          break
        } catch (e) {
          // dropCache can reject the range already in flight. Only a visibility
          // change is retryable; read denial and invalid format remain failures.
          if (!owns(r, op)) return reject()
          if (visibility === op.visibility) throw e
        }
      }
      if (op.revision !== r.revision) throw issue('fileMismatch')
      // Restore a draft only to its original editor target. Changed disk
      // contents never replace that draft or receive an automatic write.
      const preserve = r.recovering
      const conflict = preserve && r.base.text !== next.text
      op.candidate = null
      r.binding = candidate
      r.recovering = null
      const hidden = !visible(r)
      if (!conflict) r.base = hidden ? null : next
      else if (r.base.version === next.version) r.base = { text: r.base.text } // These known-different bytes cannot share a trusted token.
      const patch = preserve ? { dirty: true, conflict: !!conflict } : hidden ? { bytes: undefined, dirty: false, conflict: false }
        : { ...payload, dirty: false, conflict: false }
      finish(r, op, { ...r.meta, path: r.meta.path ?? r.meta.source?.path ?? r.meta.name, ...status(candidate), ...patch, bindingGeneration: op.generation, recoveryPending: false, opened: !hidden, suspended: hidden,
        missing: false, error: conflict ? 'fileConflict' : undefined })
      if (hidden) dropCache(candidate)
      void closeBinding(old)
      if (current(r) && r.binding === candidate) { poll(r); if (preserve) schedule(r) }
      return true
    } catch (e) {
      if (owns(r, op)) {
        finish(r, op, { error: e?.code ?? 'fileReadFailed', missing: !!e?.missing })
        poll(r); if (r.state.dirty) schedule(r)
        if (selected(r) && r.state.suspended && r.binding && !r.operation) void refresh(r, 'resume')
      }
      return reject()
    }
  }
  function save(id, automatic = false, draining = false) {
    const r = records.get(id), b = r?.binding
    if (!r || (!live(r) && !draining) || !b?.writable || (automatic && r.state.conflict) || !r.state.dirty || r.meta.type !== 'note') return false
    if (r.operation && r.operation.kind !== 'poll') {
      if (automatic) r.saveWanted = true
      return false
    }
    const draft = r.state.text, base = r.base, h = b.handle, retry = r.state.conflict
    stopSave(r)
    const op = begin(r, 'save')
    // Install the completion latch before observable state (including callbacks
    // that may synchronously dispose the runtime).
    let settle
    op.done = new Promise(resolve => { settle = resolve })
    publish(r, { saving: true, error: undefined })
    void commit().then(settle, () => settle(false))
    return op.done
    async function commit() {
      let nextVersion
      try {
        if (!owns(r, op)) return false
        if (typeof base?.version !== 'string') throw issue(retry ? 'fileConflict' : 'fileWriteDenied')
        let token = base.version
        for (let attempt = 0; ; attempt++) {
          try {
            nextVersion = await h.saveVersion(token, draft)
            if (typeof nextVersion !== 'string' || !nextVersion) throw issue('fileWriteDenied')
            break
          } catch (error) {
            if (error?.code !== 'fileConflict' || !live(r) || !owns(r, op)) throw error
            let observed
            try {
              const file = await h.getFile()
              observed = baseline(file, await codec.read(file, 'note'), h)
            } catch (e) { throw e?.code === 'fileConflict' ? issue('fileBusy') : e }
            if (!owns(r, op) || !live(r)) throw error
            if (observed.text === draft) { nextVersion = observed.version; break } // already saved
            if (observed.text !== base.text) throw error // includes BOM and line endings
            r.base = observed
            if (r.revision !== op.revision) {
              // Never resubmit a superseded draft after a slow read.
              finish(r, op, { dirty: r.state.text !== observed.text, conflict: false }); schedule(r); return false
            }
            if (attempt || observed.version === token) throw issue('fileBusy')
            token = observed.version // one retry, still conditional on these exact bytes
          }
        }
        if (!owns(r, op)) return false
        r.base = { text: draft, version: nextVersion }
        finish(r, op, { dirty: draft !== r.state.text, conflict: false, error: undefined })
        schedule(r)
        return true
      } catch (e) {
        if (owns(r, op)) {
          // A write can fail after newer input returned to the *old* baseline.
          // Disk is now unverified: the apparent clean ABA revision is a draft.
          finish(r, op, { dirty: true, conflict: retry || e?.code === 'fileConflict', error: e?.code ?? 'fileWriteDenied' })
        }
        return false
      }
    }
  }
  function releaseWorkspace(id, reader) {
    const r = records.get(id)
    if (!r || !live(r) || typeof reader !== 'function') return false
    if (r.operation?.candidate?.reader === reader && r.binding?.reader !== reader) {
      abandon(r); publish(r, { loading: false }); poll(r); return true
    }
    if (r.binding?.reader !== reader) return false
    hiddenPdfs.delete(r)
    abandon(r); stopPoll(r); stopSave(r); dropCache(r.binding); void closeBinding(r.binding)
    r.binding = null; r.base = null
    return publish(r, { ...status(null), opened: false, suspended: false, loading: false, bytes: undefined, text: '', error: undefined })
  }
  function suspendPdf(r) {
    hiddenPdfs.delete(r)
    dropCache(r.binding); r.base = null
    publish(r, { bytes: undefined, opened: false, suspended: true, loading: !!r.operation })
  }
  function parkPdf(r) {
    if (r.operation?.kind === 'bind') {
      r.operation.visibility = (r.operation.visibility ?? 0) + 1
      dropCache(r.operation.candidate)
      suspendPdf(r)
      return
    }
    abandon(r)
    const { opened, bytes, loading, error } = r.state
    if (!opened || !bytes?.byteLength || bytes.byteLength > HIDDEN_PDF_BYTES || error) {
      suspendPdf(r)
      return
    }
    // The workspace reader's private cache aliases this buffer. Retire an
    // interrupted read, but never invalidate a retained range source's epoch.
    if (r.binding?.reading && bytes instanceof Uint8Array) dropCache(r.binding)
    hiddenPdfs.add(r)
    let total = 0
    for (const item of hiddenPdfs) total += item.state.bytes.byteLength
    for (const oldest of hiddenPdfs) {
      if (hiddenPdfs.size <= HIDDEN_PDF_LIMIT && total <= HIDDEN_PDF_BYTES) break
      total -= oldest.state.bytes.byteLength
      suspendPdf(oldest)
    }
    if (loading && hiddenPdfs.has(r)) publish(r, { loading: false })
  }
  function setActiveSheets(ids) {
    if (lifecycle !== 'live') return Promise.resolve()
    const before = activeIds
    activeIds = new Set(ids)
    // Promote all arrivals first: a departing sheet must not evict the one
    // being shown just because its record was inserted earlier in the Map.
    for (const r of hiddenPdfs) if (selected(r)) hiddenPdfs.delete(r)
    const jobs = []
    for (const r of records.values()) {
      if ((!before || before.has(r.id)) === selected(r)) continue
      if (!selected(r)) {
        stopPoll(r)
        if (r.meta.type === 'pdf') parkPdf(r) // notes retain their draft, editor and save timer
      } else if (r.binding) {
        poll(r)
        // Same quiet stat as a visible poll: no loading placeholder, no
        // duplicate byte read and no snapshot notification on a cache hit.
        if (!r.operation) jobs.push(refresh(r, r.meta.type === 'pdf' && r.state.opened ? 'poll' : 'resume'))
      }
    }
    return Promise.all(jobs)
  }
  function remove(r) {
    hiddenPdfs.delete(r)
    stopPoll(r); stopSave(r); abandon(r); dropCache(r.binding)
    const old = r.binding; r.binding = null; r.base = null
    r.state = Object.freeze({ ...r.state, ...status(null), opened: false, saving: false, loading: false, bytes: undefined, text: '', dirty: false })
    records.delete(r.id); r.listeners.clear(); void closeBinding(old)
  }
  function syncBoards(boards) {
    if (lifecycle !== 'live') return
    const ledger = new Map(boards.map(b => [b.id, b]))
    for (const r of records.values()) {
      const meta = codec.meta(ledger.get(r.id)?.file)
      if (!meta || (keyFor(r.id, meta) !== keyFor(r.id, r.meta) && keyFor(r.id, meta) !== r.operation?.commitKey)) remove(r)
    }
    // An empty/fallback ledger is not evidence that the user discarded an
    // unclaimed draft. Consume exact matches only; confirmed close applies to
    // materialized records through the membership pass above.
    if (recovery?.size) for (const b of ledger.values()) {
      const meta = codec.meta(b.file), key = meta && keyFor(b.id, meta)
      if (key && (recovery.get(b.id)?.key === key || recovery.has(key))) record(b)
    }
  }
  function dispose() {
    if (disposal) return disposal
    lifecycle = 'draining'
    let resolve
    disposal = new Promise(done => { resolve = done })
    const jobs = [...records.values()].map(async r => {
      stopPoll(r); stopSave(r); r.listeners.clear()
      const saving = r.operation?.kind === 'save' && r.operation.done
      const busyRead = !!r.operation && !saving
      if (saving) await saving
      else abandon(r)
      if (recovery && !busyRead && r.state.dirty && !r.state.error && !r.state.conflict && r.binding?.writable) await save(r.id, true, true)
      const b = r.binding
      try {
        if (recovery && r.state.dirty && r.base) {
          const payload = Object.freeze({ format: 1, key: keyFor(r.id, r.meta), target: r.recovering?.target ?? targetFor(b?.handle),
            text: r.state.text, baseline: r.base.text, version: r.base.version, conflict: !!r.state.conflict })
          // Never replace a different identity's parked payload, even if a
          // fallback ledger reused the sheet id. The composite slot is exact.
          recovery.set(recovery.has(r.id) ? payload.key : r.id, payload)
        }
      } finally {
        await closeBinding(b)
        remove(r)
      }
    })
    void Promise.allSettled(jobs).then(() => { lifecycle = 'disposed'; resolve() })
    return disposal
  }
  return {
    view(board) { return record(board)?.view }, bind, async save(id, automatic = false) { return save(id, automatic) }, releaseWorkspace, setActiveSheets, syncBoards, dispose,
    setAutosaveDelay(ms) {
      if (ms === autosaveMs || !Number.isFinite(ms) || ms <= 0) return
      autosaveMs = ms
      // Re-arm only pending timers. Never start a write for a failed save,
      // a conflicted draft or an idle record just because a setting changed.
      for (const r of records.values()) if (r.debounce !== null) schedule(r)
    },
    captureDraft(id, expectedSnapshot) {
      const r = records.get(id)
      if (!r || !live(r) || r.state !== expectedSnapshot || r.meta.type !== 'note' || !r.state.dirty) return null
      return { name: r.meta.name, text: r.state.text }
    },
    canClose(id) {
      const r = records.get(id), s = r?.state
      if (s?.dirty || s?.saving) return false
      if (r) {
        if (!r.meta.documentId) return true
        const key = keyFor(id, r.meta)
        return recovery?.get(id)?.key !== key && !recovery?.has(key)
      }
      if (!recovery?.size) return true
      if (recovery.has(id)) return false
      const prefix = JSON.stringify([id]).slice(0, -1) + ','
      return ![...recovery.keys()].some(k => typeof k === 'string' && k.startsWith(prefix))
    },
    hasDirty() { return !!recovery?.size || [...records.values()].some(r => r.state.dirty || r.state.saving) },
    edit(id, text, expectedSnapshot) {
      const r = records.get(id)
      if (!r || !live(r) || (expectedSnapshot !== undefined && r.state !== expectedSnapshot) || r.operation?.commitKey || r.meta.type !== 'note' || !r.state.opened || r.state.readOnly || typeof text !== 'string') return false
      ++r.revision
      // Undo to an obsolete baseline is not a confirmed discard. Protect the
      // local text until the user decides what to do with the other version.
      publish(r, { text, dirty: !!r.state.conflict || text !== r.base.text })
      schedule(r); return true
    },
    reload(id, discard = false) {
      const r = records.get(id)
      return !r || (r.state.dirty && !discard) ? false : refresh(r, discard ? 'discard' : 'reload')
    },
  }
}
