import { constants as F, closeSync, fstatSync, fsyncSync, lstatSync, mkdirSync, openSync, readSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { isAbsolute, join } from 'node:path'
import { validateDenPromptItem } from './den-prompt-model.mjs'

export const DEN_PROMPT_LIBRARY_LIMIT = 4 * 1024 * 1024
const MAX_ITEMS = 2048
const error = code => Object.assign(Error(code), { code })
const nat = n => Number.isSafeInteger(n) && n >= 0
function checkPrivate(stat, directory) {
  if ((directory ? !stat.isDirectory() : !stat.isFile() || stat.nlink !== 1) || (stat.mode & 0o077) !== 0 ||
      (typeof process.getuid === 'function' && stat.uid !== process.getuid())) throw error('unavailable')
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
  function directory(create) {
    if (!lstatSync(profileDir).isDirectory()) throw error('unavailable')
    if (create) { try { mkdirSync(dir, { mode: 0o700 }) } catch (err) { if (err.code !== 'EEXIST') throw err } }
    try { checkPrivate(lstatSync(dir), true); return true } catch (err) { if (err.code === 'ENOENT' && !create) return false; throw err }
  }
  function read() {
    let fd
    try { fd = openSync(path, F.O_RDONLY | F.O_NONBLOCK | F.O_NOFOLLOW) }
    catch (err) { if (err.code === 'ENOENT') return { version: 1, seq: 0, items: [] }; throw err }
    try {
      const stat = fstatSync(fd); checkPrivate(stat, false)
      if (!stat.size || stat.size > DEN_PROMPT_LIBRARY_LIMIT) throw error('unavailable')
      const bytes = Buffer.alloc(stat.size)
      let offset = 0
      while (offset < bytes.length) {
        const n = readSync(fd, bytes, offset, bytes.length - offset, null)
        if (!n) throw error('unavailable'); offset += n
      }
      const data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
      if (data?.version !== 1 || !nat(data.seq) || !Array.isArray(data.items) || data.items.length > MAX_ITEMS) throw error('unavailable')
      const ids = new Set()
      const items = data.items.map(raw => {
        const item = validateDenPromptItem(raw)
        if (item.rev < 1 || item.rev > data.seq || ids.has(item.id)) throw error('unavailable')
        ids.add(item.id)
        return item
      })
      return { version: 1, seq: data.seq, items }
    } catch { throw error('unavailable') } finally { closeSync(fd) }
  }
  function commit(state) {
    const text = JSON.stringify(state)
    if (Buffer.byteLength(text) > DEN_PROMPT_LIBRARY_LIMIT || state.items.length > MAX_ITEMS) throw error('capacity')
    const temp = join(dir, `.${randomUUID()}.tmp`)
    const fd = openSync(temp, 'wx', 0o600)
    let installed = false
    try {
      try { writeFileSync(fd, text); fsyncSync(fd) } finally { closeSync(fd) }
      renameSync(temp, path); installed = true
      const parent = openSync(dir, F.O_RDONLY | F.O_DIRECTORY | F.O_NOFOLLOW)
      try { fsyncSync(parent) } finally { closeSync(parent) }
    } finally { if (!installed) try { unlinkSync(temp) } catch {} }
  }
  function mutation(op, arg) {
    if (op === 'save') return checked(arg)
    if (!['remove', 'used'].includes(op) || !arg || typeof arg !== 'object' || Object.keys(arg).some(k => k !== 'id' && k !== 'rev') ||
        typeof arg.id !== 'string' || !arg.id.trim() || arg.id.length > 160 || !nat(arg.rev) || arg.rev === 0) throw error('invalid')
    return { id: arg.id, rev: arg.rev }
  }
  return {
    list() { return directory(false) ? read().items : [] },
    async mutate(op, payload, signal) {
      const arg = mutation(op, payload)
      const { DatabaseSync } = await import('node:sqlite')
      signal?.throwIfAborted()
      directory(true)
      const fd = openSync(lock, F.O_RDWR | F.O_CREAT | F.O_NOFOLLOW | F.O_NONBLOCK, 0o600)
      try { checkPrivate(fstatSync(fd), false) } finally { closeSync(fd) }
      const db = new DatabaseSync(lock)
      try {
        db.exec('PRAGMA busy_timeout=500; BEGIN IMMEDIATE')
        const state = read(), index = state.items.findIndex(row => row.id === arg.id), previous = state.items[index]
        if ((previous?.rev ?? 0) !== arg.rev || (!previous && op !== 'save')) throw error('conflict')
        if (op === 'save') {
          if (!nat(state.seq + 1)) throw error('capacity')
          const item = { ...arg, rev: ++state.seq, lastUsedAt: previous?.lastUsedAt ?? 0 }
          if (previous) state.items[index] = item; else state.items.push(item)
        } else if (op === 'remove') state.items.splice(index, 1)
        else previous.lastUsedAt = Math.max(previous.lastUsedAt, Date.now()) // usage is not a content edit
        commit(state)
      } finally { db.close() } // rollback the empty lock transaction, releasing the OS lock
    },
  }
}
