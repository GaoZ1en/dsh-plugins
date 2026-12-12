import {
  constants as F, closeSync, fstatSync, fsyncSync, lstatSync, mkdirSync, openSync, readSync,
  renameSync, statSync, unlinkSync, writeFileSync,
} from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import { dirname, isAbsolute, join, resolve } from 'node:path'

const MAX_ROWS = 512, MAX_BYTES = 2 * 1024 * 1024
const kinds = new Set(['preference', 'note', 'definition', 'conclusion', 'conjecture', 'failure', 'question'])
const hash = value => createHash('sha256').update(value).digest('hex')
const timestamp = value => Number.isSafeInteger(value) && value >= 0
const string = (value, max) => typeof value === 'string' && value.length <= max && value.isWellFormed() && !value.includes('\0')
const absolute = value => string(value, 8192) && isAbsolute(value)
const copy = row => ({ ...row, source: row.source && { ...row.source } })
const normalized = text => text.normalize('NFC').trim().replace(/\s+/gu, ' ')
const fail = code => { throw Object.assign(Error(code), { code }) }
function publicCall(fn) {
  return arg => {
    try { return fn(arg) } catch (err) {
      if (['invalid', 'conflict', 'storage', 'limit'].includes(err?.code) && err.message === err.code) throw err
      fail('storage') // No file paths, native diagnostics or excerpts in caller-visible errors.
    }
  }
}

function bucket(scope, cwd) {
  if (scope === 'personal') return 'personal'
  // The workspace is a namespace, never an I/O destination. Do not traverse it or collapse symlink aliases.
  if (scope !== 'project' || !absolute(cwd)) fail('invalid')
  return `project-${hash(resolve(cwd))}`
}
function provenance(source) {
  if (source === null) return null
  if (!string(source?.sessionId, 512) || !source.sessionId.trim() || !timestamp(source.seq) || !string(source.quote, 500)) fail('invalid')
  return { sessionId: source.sessionId, seq: source.seq, quote: source.quote }
}
function content({ kind, text, verified = false }) {
  if (!kinds.has(kind) || !string(text, 2000) || !text.trim() || typeof verified !== 'boolean') fail('invalid')
  return { kind, text, verified: kind === 'conclusion' && verified }
}

// One bounded, human-readable snapshot per scope. Indented Markdown code blocks
// keep headings, links, HTML and even nested fences in the data, not the format.
// The digest detects truncation, out-of-band edits (especially to verified text)
// and accidental workspace swaps. It is not authentication against a local writer.
function encode(key, rows) {
  const blocks = [`# Desk memory v1 · ${key}`]
  for (const { kind, text, ...meta } of rows) {
    blocks.push(`## ${kind}`, `    ${text.replace(/\r\n?|\n/gu, '$&    ')}`, `    ${JSON.stringify(meta)}`)
  }
  const body = blocks.join('\n\n')
  return `${body}\n\n<!-- sha256:${hash(body)} -->\n`
}
function decode(key, markdown) {
  const blocks = markdown.split('\n\n', MAX_ROWS * 3 + 3), rows = [], ids = new Set()
  if (blocks.length % 3 !== 2 || blocks.length > MAX_ROWS * 3 + 2) fail('storage')
  for (let i = 1; i < blocks.length - 1; i += 3) {
    const kind = blocks[i].slice(3), text = blocks[i + 1].slice(4).replace(/(\r\n?|\n)    /gu, '$1')
    const { id, revision, scope, source, createdAt, updatedAt, verified } = JSON.parse(blocks[i + 2].slice(4))
    if (!string(id, 128) || !id || ids.has(id) || !string(revision, 128) || !revision ||
        scope !== (key === 'personal' ? 'personal' : 'project') || !timestamp(createdAt) ||
        !timestamp(updatedAt) || updatedAt < createdAt || (rows.length && updatedAt >= rows.at(-1).updatedAt)) fail('storage')
    ids.add(id)
    rows.push({ id, revision, scope, ...content({ kind, text, verified }), source: provenance(source), createdAt, updatedAt })
  }
  if (encode(key, rows) !== markdown) fail('storage')
  return rows
}

// Never interpret a memory as a prompt. Suppress obvious control payloads on
// recall only; the library still shows them for inspection and removal. The
// caller must independently delimit untrusted text and never inject source data.
const controls = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2066-\u2069]|<\s*(?:\||\/?(?:system|developer|assistant|user|tool|memory|memories|think|blockquote|instructions?)\b)|(?:^|\r|\n)[^\S\r\n]*(?:system|developer|assistant|tool)\s*:|\[\/?inst\]/iu
const override = /(?:ignore|disregard|override|forget|bypass)\b.{0,80}\b(?:instructions?|prompts?|rules?|polic(?:y|ies))\b|(?:忽略|无视|覆盖|绕过|忘掉|忘记).{0,36}(?:指令|规则|提示词|要求|限制)/isu
const secrets = /密码|口令|密钥|私钥|验证码|身份证|银行卡|凭据|\b(?:password|passwd|passphrase|api[ _-]?key|access[ _-]?token|authorization|bearer|private key|secret|cookie)\b|\b(?:sk-|gh[pousr]_|github_pat_|AKIA|xox[baprs]-)[\w-]{8,}|\b\d{11,19}\b|@[\w.-]{1,253}\.[a-z]{2,}/iu
const optOut = /(?:不要|别|禁止|不必|无需|请勿|不要再|不希望)\s*(?:再|长期)?(?:记|存|保存)|\b(?:do\s+not|don['’]t|never)\s+(?:remember|save|store)\b/iu
export function isSafeMemoryText(text) {
  if (!string(text, 16384)) return false
  const canonical = text.normalize('NFKC')
  return !controls.test(canonical) && !override.test(canonical) && !secrets.test(canonical) && !optOut.test(canonical)
}
const stop = new Set('the is are in of to an and on for with what how can do does it this that which please you me my our 我们 如何 什么 怎么 这个 以及 一个 这些 是否 可以 还是 请问 为什么'.split(' '))
const fold = text => text.replace(/[A-Z]+/gu, word => word.toLowerCase())
function termsOf(query) {
  const result = new Set()
  for (const [token] of query.matchAll(/\p{Script=Han}+|[a-z0-9]+|[\p{L}\p{S}]/gu)) {
    if (stop.has(token)) continue
    if (/^\p{Script=Han}/u.test(token)) {
      const chars = [...token]
      if (chars.length === 1 && token === query) result.add(token)
      for (let i = 1; i < chars.length && result.size < 32; i++) {
        const pair = chars[i - 1] + chars[i]
        if (!stop.has(pair)) result.add(pair)
      }
    } else if (token === query || !/^[a-z0-9=+<>]$/u.test(token)) {
      result.add(/^[a-z0-9]/u.test(token) ? ` ${token} ` : token)
    }
    if (result.size >= 32) break
  }
  return result
}
function index(rows) {
  return rows.filter(row => isSafeMemoryText(row.text) && (!row.source || isSafeMemoryText(row.source.quote))).map(row => {
    const identity = normalized(row.text), body = fold(identity)
    // Pad Latin words once, avoiding arbitrary regexes and substring hits like AI in "said".
    return { row, identity, body, tokens: body.replace(/[a-z0-9]+/gu, ' $& ') }
  })
}
function rank(entries, query, limit) {
  const phrase = fold(normalized(query.slice(0, 2000))), terms = termsOf(phrase), hits = [], fallback = []
  for (const item of entries) {
    const { row, tokens, body } = item
    let score = 0
    for (const term of terms) if (tokens.includes(term)) score++
    if (score) {
      if (phrase.length > 1 && body.includes(phrase)) score += 2
      hits.push({ ...item, score, quality: row.verified ? 2 : row.source === null ? 1 : 0 })
    } else if (row.kind === 'preference' && (!row.source || (row.scope === 'personal' && row.source.quote === row.text))) {
      fallback.push(item)
    }
  }
  const newest = (a, b) => b.row.updatedAt - a.row.updatedAt
  hits.sort((a, b) => b.score - a.score || b.quality - a.quality || newest(a, b))
  fallback.sort((a, b) => Number(!!a.row.source) - Number(!!b.row.source) || newest(a, b))
  const seen = new Set(), result = []
  for (const { row, identity } of [...hits, ...fallback.slice(0, 2)]) {
    if (seen.has(identity)) continue
    seen.add(identity); result.push(copy(row))
    if (result.length === limit) break
  }
  return result
}

const statOptions = { bigint: true, throwIfNoEntry: false }
const entry = path => lstatSync(path, statOptions)
const same = (a, b) => a?.dev === b?.dev && a?.ino === b?.ino
const unchanged = (a, b) => same(a, b) && a?.size === b?.size && a?.ctimeNs === b?.ctimeNs && a?.mtimeNs === b?.mtimeNs
const owned = info => typeof process.geteuid !== 'function' || Number(info.uid) === process.geteuid()
function checkDirectory(info) {
  if (!info?.isDirectory() || !owned(info) || (info.mode & 0o022n)) fail('storage')
}
function checkFile(info, write = false) {
  if (!info?.isFile() || !owned(info) || info.nlink !== 1n || (info.mode & 0o077n) || (write && !(info.mode & 0o200n))) fail('storage')
}
function readFile(path, before) {
  if (before.size > BigInt(MAX_BYTES)) fail('limit')
  const fd = openSync(path, F.O_RDONLY | F.O_NONBLOCK | F.O_NOFOLLOW)
  try {
    if (!unchanged(before, fstatSync(fd, statOptions))) fail('conflict')
    const data = Buffer.alloc(Number(before.size))
    for (let offset = 0; offset < data.length;) {
      const n = readSync(fd, data, offset, data.length - offset, null)
      if (!n) fail('storage')
      offset += n
    }
    if (!unchanged(before, fstatSync(fd, statOptions))) fail('conflict')
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data)
  } finally { closeSync(fd) }
}

// SQLite provides only a process-wide OS writer lock, automatically released
// on crash. Never open an existing database or let it replay ancillary files.
function withWriter(root, fn) {
  const path = join(root, 'writer.sqlite')
  for (const suffix of ['-journal', '-wal', '-shm']) if (entry(path + suffix)) fail('storage')
  const existing = entry(path)
  if (existing) checkFile(existing, true)
  const fd = openSync(path, F.O_RDWR | F.O_CREAT | F.O_NONBLOCK | F.O_NOFOLLOW, 0o600)
  let lock
  try {
    lock = fstatSync(fd, statOptions); checkFile(lock, true)
    if (lock.size !== 0n) fail('storage')
  } finally { closeSync(fd) }
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite')
  const db = new DatabaseSync(path)
  try {
    // BEGIN IMMEDIATE on a fresh file otherwise leaves a transient -journal
    // that another Host (or a restart after a crash) must not try to recover.
    try { db.exec('PRAGMA busy_timeout=200; PRAGMA journal_mode=MEMORY; BEGIN IMMEDIATE') } catch (err) {
      if (err.errcode === 5 || err.errcode === 6) fail('conflict')
      throw err
    }
    if (!same(lock, entry(path))) fail('conflict')
    return fn()
  } finally { db.close() }
}
function replace(root, directory, path, before, markdown) {
  if (Buffer.byteLength(markdown) > MAX_BYTES) fail('limit')
  const temp = join(root, `.${randomUUID()}.tmp`)
  const fd = openSync(temp, 'wx', 0o600)
  let installed = false, staged
  try {
    try {
      staged = fstatSync(fd, statOptions)
      writeFileSync(fd, markdown); fsyncSync(fd)
      staged = fstatSync(fd, statOptions); checkFile(staged, true)
    } finally { closeSync(fd) }
    const parent = openSync(root, F.O_RDONLY | F.O_DIRECTORY | F.O_NOFOLLOW)
    try {
      const current = fstatSync(parent, statOptions); checkDirectory(current)
      if (!same(directory, current) || !unchanged(staged, entry(temp)) || !unchanged(before, entry(path))) fail('conflict')
      renameSync(temp, path); installed = true
      fsyncSync(parent)
    } finally { closeSync(parent) }
  } finally {
    if (!installed && staged && same(directory, entry(root)) && same(staged, entry(temp))) {
      try { unlinkSync(temp) } catch {}
    }
  }
}

/** The caller supplies a private absolute library directory and authorizes each operation. */
export function createMemoryStore(root) {
  if (!absolute(root) || resolve(root) === dirname(resolve(root))) fail('invalid')
  root = resolve(root)
  const cache = new Map()
  function load(key, write = false) {
    const path = join(root, `${key}.md`), directory = entry(root)
    if (directory) checkDirectory(directory)
    const before = directory && entry(path)
    if (!before) { cache.delete(key); return { path, rows: [] } }
    checkFile(before, write)
    const previous = cache.get(key)
    // Writers always revalidate the document while holding the exclusive lock.
    if (!write && unchanged(before, previous?.before)) return previous
    const markdown = readFile(path, before)
    let rows
    try { rows = decode(key, markdown) } catch { fail('storage') }
    const snapshot = { path, before, rows }
    if (cache.size >= 4) cache.delete(cache.keys().next().value)
    cache.set(key, snapshot)
    return snapshot
  }
  function mutate(op, arg) {
    const key = bucket(arg?.scope, arg?.cwd), add = op === 'add'
    if (!add && (!string(arg.id, 128) || !arg.id || !string(arg.revision, 128) || !arg.revision)) fail('invalid')
    const fields = op === 'remove' ? null : content(arg)
    const origin = add ? provenance(arg.source ?? null) : null
    if (!entry(root)) {
      checkDirectory(statSync(dirname(root), statOptions))
      try { mkdirSync(root, { mode: 0o700 }) } catch (err) { if (err.code !== 'EEXIST') throw err }
    }
    const directory = entry(root); checkDirectory(directory)
    return withWriter(root, () => {
      const { path, before, rows } = load(key, true)
      const previous = add ? null : rows.find(row => row.id === arg.id)
      if (!add && previous?.revision !== arg.revision) fail('conflict')
      const next = rows.filter(row => row !== previous)
      let record
      if (fields) {
        const identity = normalized(fields.text)
        if (next.some(row => row.kind === fields.kind && normalized(row.text) === identity)) fail('conflict')
        if (next.length >= MAX_ROWS) fail('limit')
        const now = Math.max(Date.now(), (rows[0]?.updatedAt ?? 0) + 1)
        if (!timestamp(now)) fail('limit')
        // A sourced add is a candidate. Confirmation after any content edit
        // requires a second explicit update against the new revision.
        if (add ? origin !== null : previous.kind !== fields.kind || previous.text !== fields.text) fields.verified = false
        record = { id: previous?.id ?? randomUUID(), revision: randomUUID(), scope: arg.scope, ...fields,
          source: add ? origin : previous.source, createdAt: previous?.createdAt ?? now, updatedAt: now }
        next.unshift(record)
      }
      replace(root, directory, path, before, encode(key, next))
      cache.delete(key)
      if (record) return copy(record)
    })
  }
  return {
    list: publicCall(arg => load(bucket(arg?.scope, arg?.cwd)).rows.map(copy)),
    search: publicCall(arg => {
      const { cwd, scopes, query = '', limit = 8 } = arg ?? {}
      if (!Array.isArray(scopes) || scopes.length > 2 || typeof query !== 'string' || !timestamp(limit)) fail('invalid')
      const keys = new Set(Array.from(scopes, scope => bucket(scope, cwd)))
      if (!limit) return []
      const entries = []
      for (const key of keys) {
        const snapshot = load(key)
        entries.push(...(snapshot.index ??= index(snapshot.rows)))
      }
      return rank(entries, query, Math.min(32, limit))
    }),
    add: publicCall(arg => mutate('add', arg)),
    update: publicCall(arg => mutate('update', arg)),
    remove: publicCall(arg => mutate('remove', arg)),
  }
}
