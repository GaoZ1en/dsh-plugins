import { createHash, randomUUID } from 'node:crypto'
import { closeSync, constants as F, lstatSync, openSync, statSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'

const modes = ['on', 'project', 'read', 'off']
const nat = value => Number.isSafeInteger(value) && value >= 0
const locked = ({ header }) => header.origin === 'subagent' || (header.delegationDepth ?? 0) > 0 || header.agentPreset === 'koishi-research-reviewer'
const identity = ({ id, header }) => createHash('sha256').update(JSON.stringify([id, header.createdAt, header.cwd])).digest('hex')
const closed = Object.freeze({ mode: 'off', scopes: Object.freeze([]), canWrite: false, since: Infinity, epoch: '' })
const owned = stat => !process.geteuid || process.geteuid() === stat.uid
const fail = code => { throw Error(code) }

// Never infer permission from the global default at model-call time. Only the
// local owner's composer may enroll a *new, blank* session. A restored session,
// automation, IM, fork or subagent cannot acquire access just by running a step.
export function createMemoryPolicy(profileDir, sessions, now = Date.now) {
  if (!isAbsolute(profileDir)) fail('storage')
  const path = join(profileDir, 'koishi-desk-memory-policy.sqlite')
  function database(write, run) {
    let db
    try {
      const parent = statSync(profileDir)
      if (!parent.isDirectory() || !owned(parent) || (parent.mode & 0o022)) fail('storage')
      const info = lstatSync(path, { throwIfNoEntry: false })
      if (!info) {
        if (!write) return run(null)
        closeSync(openSync(path, F.O_WRONLY | F.O_NOFOLLOW | F.O_CREAT | F.O_EXCL, 0o600))
      } else if (!info.isFile() || !owned(info) || info.nlink !== 1 || (info.mode & 0o077)) fail('storage')
      const { DatabaseSync } = process.getBuiltinModule('node:sqlite')
      db = new DatabaseSync(path, { readOnly: !write })
      db.exec('PRAGMA trusted_schema=OFF')
      if (!write) return run(db)
      db.exec(`PRAGMA busy_timeout=150; BEGIN IMMEDIATE;
        CREATE TABLE IF NOT EXISTS policy (id TEXT PRIMARY KEY, mode TEXT NOT NULL, since INTEGER NOT NULL, epoch TEXT NOT NULL) STRICT`)
      const result = run(db)
      db.exec('COMMIT')
      return result
    } catch (error) {
      if (['conflict', 'invalid', 'locked'].includes(error.message)) throw error
      fail('storage')
    } finally { db?.close() }
  }
  function row(db, key) {
    const item = db?.prepare('SELECT mode, since, epoch FROM policy WHERE id=?').get(key)
    if (item && (!modes.includes(item.mode) || !nat(item.since) || !item.epoch)) fail('storage')
    return item
  }
  function put(db, key, mode, since) {
    if (!modes.includes(mode) || !nat(since)) fail('invalid')
    db.prepare('INSERT OR REPLACE INTO policy (id,mode,since,epoch) VALUES(?,?,?,?)').run(key, mode, since, randomUUID())
  }
  function live(s) {
    return !!s?.id && sessions.get(s.id) === s && nat(s.seq) && nat(s.header.createdAt) &&
      typeof s.header.cwd === 'string' && isAbsolute(s.header.cwd)
  }
  function canEnroll(s) {
    // Permission and preset choices can append metadata before the first chat.
    return !s.header.isSeeded && !s.header.parentSession && !s.firstLiveSeq &&
      !(s.surface?.nodes.length ?? s.seq) && !s.requestHeader?.()
  }
  function current(db, s) {
    const existing = row(db, identity(s))
    if (existing || !canEnroll(s)) return existing ?? { mode: 'off' }
    const preset = row(db, 'default')
    return preset && preset.mode !== 'off' && s.header.createdAt > preset.since
      ? { mode: preset.mode, enroll: true } : { mode: 'off' }
  }
  return {
    defaultMode: () => database(false, db => row(db, 'default')?.mode ?? 'off'),
    setDefault(mode, expected) {
      return database(true, db => {
        if ((row(db, 'default')?.mode ?? 'off') !== expected) fail('conflict')
        if (mode !== expected) put(db, 'default', mode, now())
      })
    },
    describe(s) {
      if (!live(s)) fail('unavailable')
      if (locked(s)) return { mode: 'off', locked: true }
      const state = database(false, db => current(db, s))
      if (!state.enroll) return { mode: state.mode, locked: false }
      return database(true, db => {
        const { mode, enroll } = current(db, s)
        if (enroll) put(db, identity(s), mode, s.seq)
        return { mode, locked: false }
      })
    },
    setMode(s, mode, expected) {
      if (!live(s)) fail('unavailable')
      if (locked(s)) fail('locked')
      return database(true, db => {
        if (current(db, s).mode !== expected) fail('conflict')
        // seq is the NEXT event number, not the last one. Never backfill a
        // pre-switch message, including an earlier writable interval.
        put(db, identity(s), mode, s.seq)
        return { mode, locked: false }
      })
    },
    // The grouping plugin may have a SessionQuery header for a cold session.
    // Read the exact identity only. Never enroll it or return a memory scope,
    // record, path or write capability. The consumer rechecks before each send.
    grouping(id, header) {
      try {
        if (typeof id !== 'string' || !id) return null
        const session = sessions.get(id)
        if (header !== undefined && (header.id !== id || !nat(header.createdAt) ||
            typeof header.cwd !== 'string' || !isAbsolute(header.cwd) || locked({ header }))) return null
        if (session && (!live(session) || locked(session) ||
            (header && identity(session) !== identity({ id, header })))) return null
        if (!session && !header) return null
        const key = identity(session ?? { id, header })
        const state = database(false, db => row(db, key))
        if (!state || state.mode === 'off' || (session && state.since > session.seq)) return null
        return { since: state.since, epoch: state.epoch }
      } catch { return null }
    },
    access(s) {
      try {
        if (!live(s) || locked(s)) return closed
        const state = database(false, db => row(db, identity(s)))
        if (!state || state.mode === 'off' || state.since > s.seq) return closed
        return { ...state, cwd: s.header.cwd, scopes: state.mode === 'project' ? ['project'] : ['personal', 'project'],
          canWrite: state.mode === 'on' || state.mode === 'project' }
      } catch { return closed }
    },
  }
}
