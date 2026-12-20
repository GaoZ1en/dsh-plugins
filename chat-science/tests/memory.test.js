import test from 'node:test'
import assert from 'node:assert/strict'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { link, mkdir, readFile, symlink, writeFile } from 'node:fs/promises'
import { fixture, human, call } from './sdk.js'

const read = 'chat_memory_read', edit = 'chat_memory_edit'
const summary = 'summary.md', notes = 'notes', topic = `${notes}/偏好.md`
const toolNames = request => request.tools.map(t => t.name)
async function setup(t, mode, linkedNotes = false) {
  const { model, dir, create, ctx } = await fixture(t, true, mode, { readNotes: true, writeNotes: true })
  assert.equal(homedir(), dir)
  const root = join(dir, '.dsh-chat-science')
  await mkdir(root, { recursive: true })
  if (linkedNotes) await symlink(dir, join(root, notes))
  else await mkdir(join(root, notes))
  await mkdir(join(root, 'archives'))
  await writeFile(join(root, summary), '# Profile\nSYNTHETIC ONLY\nTopic: test')
  await writeFile(join(root, 'index.md'), 'Reference\nSynthetic index')
  await writeFile(join(root, 'archives/sample.md'), 'Synthetic history')
  const agent = await create('direct')
  async function run(calls, source, viewer = agent) {
    model.requests.length = 0
    model.next = () => {
      const i = model.requests.length - 1
      const item = calls[i]
      if (item) return call(item[0], item[1], `op${i}`)
    }
    viewer.followup(human('Test.', source))
    await viewer.whenIdle()
    assert.equal(model.requests.length, calls.length + 1)
    return calls.map((_,i) => model.requests[i+1].messages.find(m => m.role === 'tool' && m.toolCallId === `op${i}`)?.content[0].text)
  }
  return { model, ctx, root, dir, run, agent, create }
}

test('official Chat first request includes guidance, not content; explicit read/search/create/local edits use native FS', async t => {
  const { root, run, model } = await setup(t)
  const results = await run([
    [read, {}], [read, {query: 'synthetic'}], [read, {path: 'archives/sample.md'}],
    [edit, {path: topic, new_string: '# Test\nSynthetic note'}], [read, {path: topic, offset: 2, limit: 1}],
    [edit, {path: topic, old_string: 'Synthetic note', new_string: 'Synthetic revised'}],
    [edit, {path: summary, old_string: 'Topic: test', new_string: 'Topic: revised'}], [read, { query: 'revised' }],
  ], { kind: 'user', rpcId: 'rpc-user', clientTimeZone: 'UTC' })
  const first = model.requests[0]
  assert.doesNotMatch(JSON.stringify(first), /SYNTHETIC ONLY/)
  assert.match(results[0], /SYNTHETIC ONLY/)
  assert.match(results[1], /index.md:2: Synthetic index/)
  assert.doesNotMatch(results[1], /Synthetic history/)
  assert.match(results[2], /Synthetic history/)
  assert.match(results[3], /Saved/)
  assert.match(results[4], /Synthetic note/)
  assert.doesNotMatch(results[4], /# Test/)
  assert.match(results[5], /Saved/)
  assert.match(results[6], /Saved/)
  assert.match(results[7], /Synthetic revised/)
  assert.equal(await readFile(join(root, summary),'utf8'), '# Profile\nSYNTHETIC ONLY\nTopic: revised')
})

test('history and the index are read-only; no overwrite, unobserved, stale or ambiguous changes', async t => {
  const { root, run } = await setup(t)
  await writeFile(join(root, topic), 'repeated repeated')
  const patch = { path: summary, old_string: 'Topic', new_string: 'New' }
  const results = await run([
    [edit, patch], [edit, {path: topic, new_string: 'overwrite'}], [read, {path: topic}],
    [edit, {...patch, path: topic, old_string:'repeated'}], [read, {path:'index.md'}],
    [edit, {...patch, path:'index.md',old_string:'Reference'}], [edit, {path:'archives/wrong.md',new_string:'bad'}], [read,{}],
  ])
  for (const i of [0,1,3,5,6]) assert.doesNotMatch(results[i], /Saved/)
  await writeFile(join(root, summary), 'Topic: concurrent edit')
  assert.match((await run([[edit,patch]]))[0], /Read the current/)
  assert.equal(await readFile(join(root, summary),'utf8'), 'Topic: concurrent edit')
  assert.equal(await readFile(join(root, topic),'utf8'), 'repeated repeated')
})

test('edits must target a visible passage, not a whole document or a hidden line', async t => {
  const { run } = await setup(t)
  const result = await run([
    [read, { limit:1 }], [edit, {path:summary, old_string:'Topic: test', new_string:'new'}],
    [read, {}], [edit, {path:summary, old_string:'# Profile\nSYNTHETIC ONLY\nTopic: test',new_string:'replace all'}],
  ])
  for (const i of [1,3]) assert.match(result[i], /local passage/)
})

test('reject traversal, symlinks including dangling leaves, hard links and non-Markdown', async t => {
  const { root, dir, run } = await setup(t)
  const secret = join(dir, 'private.md')
  await writeFile(secret, 'LEAK')
  await symlink(secret, join(root, topic))
  await link(secret, join(root, notes, 'hard.md'))
  await symlink(join(dir,'other.md'), join(root,notes,'dangling.md'))
  const bad = ['../private.md', secret, topic, `${notes}/hard.md`, `${notes}/bad.js`, `${notes}/../x.md`, 'raw_memories.md', 'summary.md\0', `${notes}/a\\b.md`]
  const results = await run([...bad.map(path => [read,{path}]), [read,{query:'LEAK'}], [edit, {path:`${notes}/dangling.md`,new_string:'bad'}]])
  for (const result of results) assert.doesNotMatch(result, /LEAK|Saved/)
  await assert.rejects(readFile(join(dir,'other.md')), { code:'ENOENT' })
  assert.equal(await readFile(secret,'utf8'),'LEAK')
})

test('reject symlinked ancestor on an absent file and substituted input before execution', async t => {
  const { dir, run, ctx } = await setup(t, 'danger-full-access', true)
  assert.doesNotMatch((await run([[edit,{path:`${notes}/link.md`,new_string:'bad'}]]))[0], /Saved/)
  await assert.rejects(readFile(join(dir,'link.md')), { code:'ENOENT' })
  ctx.on('agent/pre-step', async (_,next) => {
    const decision = await next()
    return decision.messages?.length ? { ...decision, messages:[human('Not the original message.', {kind:'automation'})] } : decision
  })
  assert.doesNotMatch((await run([[read,{}]]))[0], /SYNTHETIC ONLY/)
})

test('read-only policy forbids edits and creates despite an observed file', async t => {
  const { run } = await setup(t, 'read-only')
  const result = await run([[read,{}], [edit,{path:summary, old_string:'Topic', new_string:'New'}], [edit,{path:topic,new_string:'bad'}]])
  assert.match(result[0], /SYNTHETIC ONLY/)
  for (const i of [1,2]) assert.match(result[i], /policy denies/)
})

test('automation in a reused Chat, non-owner RPC, side and delegated sessions never receive memory tools', async t => {
  const { run, model, create, agent } = await setup(t)
  await run([])
  assert.ok(toolNames(model.requests[0]).includes(read))
  const side = await create('side','chat',{origin:'side',parentSession:'direct'})
  const sub = await create('child','chat',{origin:'subagent',parentSession:'direct',delegationDepth:1})
  for (const [viewer, source] of [[agent,{kind:'automation'}], [agent,{kind:'schedule'}], [agent,{kind:'user',rpcId:'remote',principal:'other'}], [side], [sub]]) {
    const [result] = await run([[read,{}]],source,viewer)
    assert.doesNotMatch(result,/SYNTHETIC ONLY/)
    for (const request of model.requests) assert.equal(toolNames(request).some(n => n===read || n===edit),false)
  }
})
