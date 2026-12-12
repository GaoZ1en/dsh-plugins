import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { createMemoryPolicy } from '../src/den-host-memory-policy.mjs'
import { MEMORY_ROUTE, mountMemoryRoute, memoryOperation } from '../src/den-host-memory-route.mjs'
import { createMemoryClient, registerMemoryHealth } from '../src/runtime/memory.mjs'
import { runAtLoopback as withLocalDeskRequest } from './support/loopback.mjs'

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'desk-memory-policy-'))
  t.after(() => {
    assert.equal(dirname(dir), tmpdir()); assert.ok(dir.startsWith(join(tmpdir(), 'desk-memory-policy-')))
    rmSync(dir, { recursive: true, force: true })
  })
  const byId = new Map()
  const sessions = { get: id => byId.get(id), list: () => [...byId.values()] }
  const make = (id, header, seq = 0) => {
    const session = { id, seq, header: { createdAt: 101, cwd: '/one', ...header } }
    byId.set(id, session)
    return session
  }
  const reopen = () => createMemoryPolicy(dir, sessions, () => 100)
  return { make, sessions, dir, reopen, policy: reopen() }
}

test('an untouched profile, old chat, automation, fork and delegated session never inherit an opt-in silently', t => {
  const { dir, policy, make } = fixture(t)
  const old = make('old', { createdAt: 96 }), future = make('new'), auto = make('automated')
  assert.equal(policy.defaultMode(), 'off')
  assert.equal(policy.describe(future).mode, 'off')
  assert.deepEqual(policy.access(future).scopes, [])
  assert.deepEqual(readdirSync(dir), [])
  policy.setDefault('on', 'off')
  assert.equal(policy.defaultMode(), 'on')
  assert.throws(() => policy.setDefault('read', 'off'), /conflict/)
  assert.equal(policy.describe(old).mode, 'off')
  assert.equal(policy.access(auto).mode, 'off')
  auto.seq++
  assert.equal(policy.describe(auto).mode, 'off')
  for (const extra of [{ parentSession: future.id }, { isSeeded: true }]) {
    assert.equal(policy.describe(make('fork', extra)).mode, 'off')
  }
  const blank = make('blank', {}, 2); blank.surface = { nodes: [] }
  assert.deepEqual(policy.describe(blank), { mode: 'on', locked: false })
  assert.equal(policy.access(blank).since, 2)
  const child = make('child', { origin: 'subagent', parentSession: blank.id })
  assert.deepEqual(policy.describe(child), { mode: 'off', locked: true })
  assert.throws(() => policy.setMode(child, 'on', 'off'), /locked/)
  assert.equal(policy.access(child).mode, 'off')
  policy.setDefault('off', 'on')
  assert.equal(policy.access(blank).mode, 'on')
  assert.equal(policy.describe(make('later')).mode, 'off')
})

test('mode matrix, cutover seq, independent clients, CAS, reload and identity reuse', t => {
  const { policy, make, reopen } = fixture(t)
  const s = make('s', {}, 6), another = make('other'), otherWindow = reopen()
  let previous = 'off', last
  for (const [mode, scopes, write] of [['project', ['project'], true], ['read', ['personal', 'project'], false],
    ['on', ['personal', 'project'], true], ['off', [], false], ['on', ['personal', 'project'], true]]) {
    assert.deepEqual(policy.setMode(s, mode, previous), { mode, locked: false })
    assert.throws(() => otherWindow.setMode(s, 'on', previous), /conflict/)
    const access = otherWindow.access(s)
    assert.equal(access.mode, mode)
    assert.deepEqual(access.scopes, scopes)
    assert.equal(access.canWrite, write)
    if (mode !== 'off') {
      assert.equal(access.since, s.seq)
      assert.notEqual(access.epoch, last); last = access.epoch
    }
    assert.deepEqual(reopen().access(s), access)
    assert.equal(policy.access(another).mode, 'off')
    previous = mode; s.seq++
  }
  assert.throws(() => policy.setMode(s, 'all', previous), /invalid/)
  const remounted = make('s', { cwd: '/two' }, s.seq)
  assert.equal(policy.access(remounted).mode, 'off')
  assert.equal(policy.access(s).mode, 'off')
  assert.throws(() => policy.describe(s), /unavailable/)
  assert.equal(policy.access(undefined).mode, 'off')
})

test('grouping sees only the current cut for the exact identity, including a cold session', t => {
  const { make, policy, reopen, dir } = fixture(t)
  policy.setDefault('on', 'off')
  const s = make('grouping', { id: 'grouping' })
  const { id, header } = s
  assert.equal(policy.grouping(id), null, 'never enroll from grouping')
  assert.equal(policy.describe(s).mode, 'on')
  const grant = policy.grouping(id, header)
  assert.deepEqual(grant, { since: 0, epoch: policy.access(s).epoch })
  assert.equal(policy.grouping(id, { ...header, createdAt: 103 }), null)
  assert.equal(policy.grouping(id, { ...header, id: 'elsewhere' }), null)
  assert.equal(policy.grouping(id, { ...header, delegationDepth: 1 }), null)
  s.seq = 8
  policy.setMode(s, 'off', 'on')
  assert.equal(reopen().grouping(id, header), null)
  s.seq++
  policy.setMode(s, 'read', 'off')
  const next = policy.grouping(id)
  assert.notEqual(next.epoch, grant.epoch)
  assert.equal(next.since, 9)
  const cold = createMemoryPolicy(dir, { get: () => undefined })
  assert.equal(cold.grouping(id), null)
  assert.deepEqual(cold.grouping(id, header), next)
  make(id, { cwd: '/new' })
  assert.equal(policy.grouping(id, header), null, 'reused live id wins over a stale header')
  const reviewer = make('reviewer', { agentPreset: 'koishi-research-reviewer' })
  assert.deepEqual(policy.describe(reviewer), { mode: 'off', locked: true })
  assert.throws(() => policy.setMode(reviewer, 'on', 'off'), /locked/)
  assert.equal(policy.grouping(reviewer.id), null)
})

test('damaged policy or symlink cannot grant permissions or be overwritten', t => {
  for (const symlink of [false, true]) {
    const { policy, dir, make } = fixture(t), s = make('s')
    const file = join(dir, 'koishi-desk-memory-policy.sqlite')
    if (symlink) symlinkSync('decoy', file)
    else writeFileSync(file, 'corrupt data', { mode: 0o600 })
    assert.deepEqual(policy.access(s).scopes, [])
    assert.throws(() => policy.setMode(s, 'on', 'off'), /storage/)
    assert.throws(() => policy.describe(s), /storage/)
    assert.equal(readdirSync(dir).length, 1)
  }
})

test('admin endpoints derive project from live owner ids and never trust source, cwd or initial verification', t => {
  const f = fixture(t), entries = []
  const store = { add: row => entries.push(row), list: ({ cwd }) => entries.filter(e => e.cwd === cwd) }
  const run = input => memoryOperation({ ...f, store }, input)
  f.make('a'); f.make('alias'); f.make('b', { cwd: '/two' }); f.make('sub', { delegationDepth: 1 })
  f.workspaces = () => [{ path: '/one' }, { path: '/registered' }]
  const { projects } = run({ action: 'settings' })
  assert.deepEqual(projects.map(p => p.label), ['/one', '/registered', '/two'])
  const target = { scope: 'project', projectId: projects[0].projectId }
  const list = f.sessions.list
  f.sessions.list = () => list().filter(s => s.id !== 'a')
  assert.deepEqual(run({ action: 'settings' }).projects, projects)
  const { records } = run({ ...target, action: 'add', cwd: '/two', source: { sessionId: 'evil' }, verified: true, kind: 'conclusion', text: '候选' })
  assert.deepEqual(records, [{ scope: 'project', cwd: '/one', source: null, verified: false, kind: 'conclusion', text: '候选' }])
  assert.deepEqual(run({ ...target, action: 'list', projectId: projects[2].projectId }).records, [])
  assert.throws(() => run({ ...target, action: 'list', projectId: '/one' }), /unavailable/)
  assert.throws(() => run({ ...target, action: 'list', projectId: 'stale' }), /unavailable/)
  for (const action of ['import', 'grant', '__proto__']) assert.throws(() => run({ ...target, action }), /invalid/)
})

test('switching boards does not abandon a pending opt-out or read the stale mode on remount', async () => {
  const url = new URL('dsh-app://app/'), reads = [], waits = []
  const client = createMemoryClient({ location: url, document: { baseURI: url.href }, fetch: (_, options) => {
    const { action } = JSON.parse(options.body)
    if (action === 'mode') { reads.push(action); return Response.json({ mode: 'off', locked: false }) }
    return new Promise((resolve, reject) => waits.push({ resolve, reject, signal: options.signal }))
  } })
  const query = { action: 'mode', sessionId: 'same-chat' }, abort = new AbortController()
  const optOut = { ...query, action: 'setMode', expected: 'on', mode: 'off' }
  const events = []
  client.subscribe(() => events.push('same'), query)
  client.subscribe(() => events.push('other'), { ...query, sessionId: 'other' })
  const first = client.request(optOut, abort.signal)
  abort.abort()
  const remount = client.request(query)
  await assert.rejects(client.request(optOut), /conflict/)
  assert.equal(waits[0].signal.aborted, false)
  assert.deepEqual(reads, [])
  waits[0].resolve(Response.json({ mode: 'off', locked: false }))
  await first; assert.equal((await remount).mode, 'off')
  const failed = client.request(optOut); waits[1].reject(Error('lost reply'))
  await assert.rejects(failed, /unavailable/)
  assert.deepEqual(events, ['same', 'same'])
  client.dispose()
})

test('authenticated same-origin client, local transport proof, aborted state and health redaction', async t => {
  const f = fixture(t), s = f.make('s'), url = new URL('http://127.0.0.1:51347')
  let route, calls = 0, events = 0
  const peer = { principal: { kind: 'owner' }, signal: new AbortController().signal }
  const dispose = mountMemoryRoute({ webServer: { getOrigin: () => url.origin }, connection: {
    browserPeer: peer, admit: req => ({ peer: req.headers.has('other') ? { ...peer } : peer }),
    fetch: { register(v) { route = v; return () => { route = null } } },
  } }, f)
  function wire(args, extra = {}, native = true) {
    const headers = new Headers(args.headers); headers.set('host', url.host); headers.set('origin', url.origin)
    for (const [name, value] of Object.entries(extra)) headers.set(name, value)
    const req = new Request('http://dsh.internal' + MEMORY_ROUTE, { ...args, headers })
    return native ? withLocalDeskRequest(req, route.fetch) : route.fetch(req)
  }
  const win = { location: url, document: { baseURI: url.href }, fetch: (href, args) => {
    assert.equal(href, url.origin + MEMORY_ROUTE); calls++
    assert.equal(args.redirect, 'error'); assert.equal(args.credentials, 'same-origin')
    return wire(args)
  } }
  const client = createMemoryClient(win), stop = client.subscribe(() => { events++ })
  const input = { action: 'setMode', sessionId: s.id, mode: 'read', expected: 'off' }
  const args = { method: 'POST', body: JSON.stringify(input), headers: { 'content-type': 'application/json', 'x-koishi-desk-memory': '1' } }
  for (const extra of [{ other: 'yes' }, { origin: 'https://remote.invalid' }, { 'x-forwarded-for': '127.0.0.1' }, { 'x-koishi-desk-memory': '0' }]) {
    assert.equal((await wire(args, extra)).status, 403)
  }
  assert.equal((await wire(args, {}, false)).status, 403)
  assert.equal((await wire({ ...args, body: 'x'.repeat(16385) })).status, 413)
  assert.equal((await wire({ ...args, body: '{' })).status, 400)
  assert.equal((await wire(args, { 'content-type': 'text/plain' })).status, 415)
  assert.equal(f.policy.describe(s).mode, 'off')
  assert.deepEqual(await client.request(input), { mode: 'read', locked: false })
  assert.equal(events, 1); stop()
  await assert.rejects(client.request(input), /conflict/)
  assert.equal(f.policy.access(s).mode, 'read')
  let inspect
  registerMemoryHealth({ inject: (_, register) => register({ effect: fn => fn(), cordisInspect: { register: p => { inspect = p } } }) }, client)
  assert.deepEqual(await inspect.query('check', {}, {}), { available: true })
  await assert.rejects(inspect.query('check', { id: 's' }, {}), /Invalid/)
  client.dispose()
  assert.deepEqual(await inspect.query('check', {}, {}), { available: false })
  await assert.rejects(client.request(input), /unavailable/)
  for (const baseURI of ['https://remote.invalid/', 'http://127.0.0.1:51347/other/']) {
    const other = createMemoryClient({ ...win, document: { baseURI } }); await assert.rejects(other.request(input), /unavailable/); other.dispose()
  }
  assert.equal(calls, 3)
  await dispose(); assert.equal(route, null)
})
