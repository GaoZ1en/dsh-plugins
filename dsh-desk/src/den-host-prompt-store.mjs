import { constants as F, closeSync, fchmodSync, fstatSync, fsyncSync, lstatSync, mkdirSync, openSync, readSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { isAbsolute, join } from 'node:path'
import { createDenPromptJsonReader, validateDenPromptItem } from './den-prompt-model.mjs'

const IO_CHUNK = 64 * 1024
const error = code => Object.assign(Error(code), { code })
const nat = n => Number.isSafeInteger(n) && n >= 0
const exists = path => {
  try { return lstatSync(path) } catch (err) { if (err.code !== 'ENOENT') throw err }
}
const processOwns = info => typeof process.geteuid !== 'function' || info.uid === process.geteuid()
const sameEntry = (a, b) => a?.dev === b?.dev && a?.ino === b?.ino
function checkControlDirectory(info) {
  if (!info.isDirectory() || !processOwns(info) || (info.mode & 0o022) !== 0) throw error('read-only')
}
function checkPrivateLock(info) {
  if (!info.isFile() || !processOwns(info) || info.nlink !== 1 || (info.mode & 0o077) !== 0) throw error('unavailable')
}
function checked(item) {
  try { return validateDenPromptItem(item) } catch { throw error('invalid') }
}

// No path, journal name, or library revision is supplied by the renderer.
// SQLite supplies only a kernel-backed exclusive writer lock; prompt data is
// versioned JSON. A process crash releases the lock without a stale-lock timer.
export function createDenPromptStore(profileDir) {
  if (typeof profileDir !== 'string' || !isAbsolute(profileDir)) throw error('unavailable')
  const dir = join(profileDir, 'koishi-desk-prompts'), path = join(dir, 'library.json'), lock = join(dir, 'writer.sqlite')
  function directory(write) {
    // The profile path is deployment configuration, not a per-request path.
    // An owner may choose a symlinked profile; a symlink replacing the library's
    // own control directory, however, is not a destination for Host writes.
    const profile = statSync(profileDir)
    if (!profile.isDirectory()) throw error('unavailable')
    if (write) {
      checkControlDirectory(profile)
      try { mkdirSync(dir, { mode: 0o700 }) } catch (err) { if (err.code !== 'EEXIST') throw err }
      checkControlDirectory(lstatSync(dir))
      return true
    }
    if (!exists(dir)) return false
    if (!statSync(dir).isDirectory()) throw error('unavailable')
    return true
  }
  function read(entry = exists(path), write = false, signal) {
    if (!entry) return { version: 1, seq: 0, items: [] }
    if (write && entry.isSymbolicLink()) throw error('read-only')
    const fd = openSync(path, (write ? F.O_RDWR | F.O_NOFOLLOW : F.O_RDONLY) | F.O_NONBLOCK)
    try {
      const stat = fstatSync(fd)
      if (write && !sameEntry(stat, entry)) throw error('conflict')
      if (!stat.isFile() || !Number.isSafeInteger(stat.size) || stat.size <= 0) throw error('unavailable')
      // Read the opened file's observed extent, not an actively growing stream.
      const bytes = Buffer.alloc(Math.min(stat.size, IO_CHUNK)), decoder = new TextDecoder('utf-8', { fatal: true })
      const reader = createDenPromptJsonReader({ envelope: true })
      let offset = 0
      try {
        while (offset < stat.size) {
          signal?.throwIfAborted()
          const n = readSync(fd, bytes, 0, Math.min(bytes.length, stat.size - offset), null)
          if (!n) throw error('unavailable'); offset += n
          reader.write(decoder.decode(bytes.subarray(0, n), { stream: true }))
        }
        reader.write(decoder.decode())
        const data = reader.finish()
        if (data?.version !== 1 || !nat(data.seq) || !Array.isArray(data.items)) throw error('unavailable')
        return data
      } catch { signal?.throwIfAborted(); throw error('unavailable') }
    } finally { closeSync(fd) }
  }
  function indexRows(state) {
    const indexes = new Map(), valid = []
    for (const [i, raw] of state.items.entries()) {
      // Reserve even a malformed row's recognizable ID. An otherwise valid
      // duplicate is also quarantined rather than mutating an ambiguous item.
      if (typeof raw?.id === 'string' && raw.id.trim()) {
        const id = raw.id.trim()
        indexes.set(id, indexes.has(id) ? -1 : i)
      }
    }
    for (const raw of state.items) {
      try {
        const item = checked(raw)
        if (item.rev > 0 && item.rev <= state.seq && indexes.get(item.id) !== -1) valid.push(item)
      } catch {}
    }
    return { indexes, items: valid, skipped: state.items.length - valid.length }
  }
  function commit(state, before, signal) {
    const temp = join(dir, `.${randomUUID()}.tmp`)
    const fd = openSync(temp, 'wx', 0o600)
    let installed = false
    try {
      try {
        // Keep the v1 JSON format and quarantined rows, without serializing the
        // whole library to one more string (or encoded byte buffer).
        let chunk = '{', separator = ''
        const append = text => {
          if (chunk.length + text.length >= IO_CHUNK) {
            signal?.throwIfAborted()
            writeFileSync(fd, chunk)
            chunk = ''
            if (text.length >= IO_CHUNK) { writeFileSync(fd, text); return }
          }
          chunk += text
        }
        for (const key of Object.keys(state)) {
          append(separator + JSON.stringify(key) + ':'); separator = ','
          if (key !== 'items') { append(JSON.stringify(state[key])); continue }
          append('[')
          for (const [i, item] of state.items.entries()) {
            if (i) append(',')
            append(JSON.stringify(item))
          }
          append(']')
        }
        append('}')
        writeFileSync(fd, chunk)
        // Preserve ordinary read bits (e.g. 0644) without creating a mutable
        // staging inode for other users or copying executable/special bits.
        if (before) fchmodSync(fd, 0o600 | (before.mode & 0o044))
        fsyncSync(fd)
      } finally { closeSync(fd) }
      signal?.throwIfAborted()
      const current = exists(path)
      if (current?.isSymbolicLink()) throw error('read-only')
      if (!sameEntry(before, current) || before?.size !== current?.size || before?.mtimeMs !== current?.mtimeMs || before?.ctimeMs !== current?.ctimeMs) throw error('conflict')
      const parent = openSync(dir, F.O_RDONLY | F.O_DIRECTORY | F.O_NOFOLLOW)
      try {
        checkControlDirectory(fstatSync(parent))
        renameSync(temp, path); installed = true
        fsyncSync(parent)
      } finally { closeSync(parent) }
    } finally { if (!installed) try { unlinkSync(temp) } catch {} }
  }
  function mutation(op, arg) {
    if (op === 'save') return checked(arg)
    if (!['remove', 'used'].includes(op) || !arg || typeof arg !== 'object' || Object.keys(arg).some(k => k !== 'id' && k !== 'rev') ||
        typeof arg.id !== 'string' || !arg.id.trim() || arg.id.length > 160 || !nat(arg.rev) || arg.rev === 0) throw error('invalid')
    return { id: arg.id, rev: arg.rev }
  }
  function snapshot(signal) {
    const result = directory(false) ? indexRows(read(undefined, false, signal)) : { items: [], skipped: 0 }
    return { items: result.items, skipped: result.skipped }
  }
  return {
    snapshot,
    list() { return snapshot().items },
    async mutate(op, payload, signal) {
      const arg = mutation(op, payload)
      const { DatabaseSync } = await import('node:sqlite')
      signal?.throwIfAborted()
      directory(true)
      if (exists(path)?.isSymbolicLink()) throw error('read-only')
      const fd = openSync(lock, F.O_RDWR | F.O_CREAT | F.O_NOFOLLOW | F.O_NONBLOCK, 0o600)
      try { checkPrivateLock(fstatSync(fd)) } finally { closeSync(fd) }
      const db = new DatabaseSync(lock)
      try {
        db.exec('PRAGMA busy_timeout=500; BEGIN IMMEDIATE')
        const before = exists(path), state = read(before, true, signal)
        const { indexes, items } = indexRows(state)
        const index = indexes.get(arg.id), previous = items.find(row => row.id === arg.id)
        if ((index !== undefined && !previous) || (previous?.rev ?? 0) !== arg.rev || (!previous && op !== 'save')) throw error('conflict')
        if (op === 'save') {
          if (!nat(state.seq + 1)) throw error('capacity')
          const item = { ...arg, rev: ++state.seq, lastUsedAt: previous?.lastUsedAt ?? 0 }
          if (previous) state.items[index] = item; else state.items.push(item)
        } else if (op === 'remove') state.items.splice(index, 1)
        else state.items[index].lastUsedAt = Math.max(previous.lastUsedAt, Date.now()) // usage is not a content edit
        commit(state, before, signal)
      } finally { db.close() } // rollback the empty lock transaction, releasing the OS lock
    },
  }
}
