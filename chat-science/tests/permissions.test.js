import test from 'node:test'
import assert from 'node:assert/strict'
import { call, fixture, human, ToolStep } from './sdk.js'

const math = 'mcp__mathematica__evaluate_mathematica'
const image = 'codex_image_generate'
const web = ['web_fetch','web_search']
const enhanced = [...web,'chat_python','present'].sort()
const optIn = (t, enabled) => fixture(t, enabled, undefined, { python:true, mathematica:true, images:true })
const forbidden = ['bash','pwsh','read','edit','write','glob','grep','apply_patch','read_image','subagent','mcp__sage__sage_run','mcp__xact__xact_run','mcp__mathematica__other','mcp__mathematica__evaluate_mathematica2','mcp__other__evaluate_mathematica','list_mcp_resources','read_mcp_resource','skill','schedule_create','custom_tool']
const names = (ctx, agent) => ctx.tools.getAll(agent).map(t => t.name).sort()
const tool = (name, tick) => ({ name, description: 'synthetic', parameters: { type: 'object', properties: {} }, output: { schema: { type: 'string' }, render: (_,text) => [{type:'text', text}] }, async execute() { tick(); return 'verified' } })
async function execute(ctx, agent, name, toolStep) {
  const out = await ctx.tools.execute({ agent, toolStep, signal: AbortSignal.timeout(1000), calls: [call(name)] })
  return out.results[0].result
}

test('unmodified public patch denies all opt-in tools in direct Chat turns', async t => {
  const { ctx, create, model } = await fixture(t)
  const agent = await create('defaults')
  for (const key of [math, image, 'bash', 'present', 'chat_memory_read', 'chat_memory_edit', 'chat_python']) {
    ctx.tools.register(tool(key, assert.fail))
    assert.ok((await execute(ctx, agent, key)).isError)
  }
  agent.followup(human('Check defaults.'))
  await agent.whenIdle()
  assert.deepEqual(model.requests[0].tools.map(row => row.name).sort(), web)
})

test('read-only notes do not enable writing, Python or remote services', async t => {
  const { ctx, create, model } = await fixture(t, true, undefined, { readNotes: true })
  for (const key of [math, image]) ctx.tools.register(tool(key, assert.fail))
  const agent = await create('notes')
  agent.followup(human('Check notes.'))
  await agent.whenIdle()
  assert.deepEqual(model.requests[0].tools.map(row => row.name).sort(), ['chat_memory_read', ...web])
})

test('official Chat unchanged by patch, only web before adding host tools; live attach, unload and restore', async t => {
  const { ctx, create, plugin } = await optIn(t, false)
  const agent = await create('original')
  assert.deepEqual(names(ctx,agent), web)
  const base = ctx.agentPresets.inspectCompositions(agent.ctx)
  assert.deepEqual(base[0].modules.map(m => m.moduleName).sort(), ['persona','latest-reminder','tool-web','compaction-basic','command-compact'].map(id=>'@deepseek-ai/dsh-'+id).sort())
  ctx.tools.register(tool('bash', assert.fail))
  assert.ok(ctx.tools.get('bash', agent), 'official Chat inherits Host registrations')
  const fiber = plugin()
  await fiber
  assert.deepEqual(names(ctx,agent), enhanced)
  assert.deepEqual(ctx.agentPresets.inspectCompositions(agent.ctx), base)
  await fiber.dispose()
  assert.deepEqual(names(ctx,agent), ['bash', ...web])
})

test('only exact Mathematica allowed; denied tools omitted from requests and cannot execute', async t => {
  const { ctx, create, model } = await optIn(t)
  let allowed = 0, denied = 0
  const inactive = await create('other','other')
  for (const key of forbidden.slice(0,10)) ctx.tools.register(tool(key, () => denied++))
  const agent = await create('science')
  assert.deepEqual(names(ctx,agent), enhanced)
  const off = ctx.tools.register(tool(math, () => allowed++))
  for (const key of forbidden.slice(10)) ctx.tools.register(tool(key, () => denied++))
  const local = agent.ctx.tools.register(tool('local', () => denied++))
  const expected = [...enhanced,math].sort()
  assert.deepEqual(names(ctx,agent), expected)
  assert.equal(ctx.tools.get('chat_python'), undefined)
  assert.equal(ctx.tools.get('chat_python',inactive), undefined)
  assert.ok(ctx.tools.get('bash',inactive))
  const step = ToolStep.capture(ctx.tools, agent)
  for (const key of [...forbidden, 'local']) {
    assert.equal(ctx.tools.get(key,agent), undefined, key)
    for (const frame of [undefined, step]) assert.ok((await execute(ctx,agent,key,frame)).isError,key)
  }
  assert.equal(denied,0)
  assert.ok(!(await execute(ctx,agent,math,step)).isError)
  assert.equal(allowed,1)
  agent.followup(human('Check tools.'))
  await agent.whenIdle()
  assert.deepEqual(model.requests[0].tools.map(row => row.name).sort(),expected)
  local(); off()
  assert.deepEqual(names(ctx,agent),enhanced)
  ctx.tools.register(tool(math, () => allowed++))
  assert.ok((await execute(ctx,agent,math,step)).isError)
  assert.equal(allowed,1)
  const shadow = agent.ctx.tools.register(tool(math, () => denied++))
  assert.equal(ctx.tools.get(math,agent), undefined)
  assert.ok((await execute(ctx,agent,math)).isError)
  assert.equal(denied,0)
  shadow()
  assert.deepEqual(names(ctx,agent),expected)
  await ctx.agentPresets.select(inactive,'chat')
  assert.deepEqual(names(ctx,inactive),expected)
  const python = ctx.tools.get('chat_python',inactive)
  await ctx.agentPresets.select(inactive,'other')
  assert.ok(ctx.tools.get('bash',inactive))
  assert.equal(ctx.tools.get('chat_python',inactive),undefined)
  await assert.rejects(python.execute({ code: 'print(1)' }, {agent:inactive, signal: AbortSignal.timeout(1000)}), /primary Chat/)
  await ctx.agentPresets.recompose(inactive.ctx, 'chat')
  await ctx.loader.await()
  assert.deepEqual(names(ctx,inactive),expected)
  await ctx.agentPresets.recompose(inactive.ctx, 'other')
  assert.equal(ctx.tools.get('present',inactive),undefined)
  assert.ok(ctx.tools.get('read',inactive))
})

test('Chat follows the exact Host image registration, never aliases, stale steps or local shadows', async t => {
  const { ctx, create, model } = await optIn(t)
  const agent = await create('images')
  const sub = await create('delegated','chat',{origin:'subagent',parentSession:'images',delegationDepth:1})
  let hits = 0
  for (const key of ['image_gen', 'codex_sketch', 'codex_image_generate2', 'read_image']) ctx.tools.register(tool(key, assert.fail))
  const off = ctx.tools.register(tool(image, () => hits++))
  assert.deepEqual(names(ctx,agent), [...enhanced,image].sort())
  assert.deepEqual(names(ctx,sub), web)
  assert.ok((await execute(ctx,sub,image)).isError)
  agent.followup(human('Check image tools.'))
  await agent.whenIdle()
  assert.deepEqual(model.requests[0].tools.map(row => row.name).sort(), [...enhanced,image].sort())
  const denied = await ctx.tools.execute({agent, calls:[call(image, { referenceImages:[{filePath:'example.png'}] })], signal:AbortSignal.timeout(1000)})
  assert.match(JSON.stringify(denied.results[0].result), /upload the image/)
  const step = ToolStep.capture(ctx.tools,agent)
  assert.ok(!(await execute(ctx,agent,image,step)).isError)
  const unshadow = agent.ctx.tools.register(tool(image, () => hits++))
  assert.equal(ctx.tools.get(image,agent), undefined)
  assert.ok((await execute(ctx,agent,image)).isError)
  unshadow(); off()
  assert.deepEqual(names(ctx,agent),enhanced)
  ctx.tools.register(tool(image, () => hits++))
  assert.ok((await execute(ctx,agent,image,step)).isError)
  assert.equal(hits,1)
})

test('failed scoped activation blocks calls even with pre-existing global and local tools', async t => {
  const { ctx, create, plugin } = await optIn(t, false)
  let count = 0
  ctx.tools.register(tool(math, () => count++))
  ctx.tools.register(tool(image, () => count++))
  ctx.tools.register(tool('bash', () => count++))
  const agent = await create('conflicting')
  agent.ctx.tools.register(tool('present', () => count++))
  await plugin()
  await new Promise(resolve => setImmediate(resolve))
  for (const key of [math, image, 'bash', 'present', 'chat_python']) assert.ok((await execute(ctx,agent,key)).isError,key)
  assert.equal(count,0)
  assert.equal(ctx.tools.get('bash',agent),undefined)
  assert.equal(ctx.tools.get('present',agent),undefined)
})

test('no elevated tools for delegated Chat; Web tracks the official readiness check', async t => {
  const { ctx, create } = await optIn(t)
  const sub = await create('nested','chat',{origin:'subagent',parentSession:'source',delegationDepth:1})
  ctx.tools.register(tool(math, assert.fail))
  assert.deepEqual(names(ctx,sub), web)
  for (const key of [math, 'chat_python', 'present']) assert.ok((await execute(ctx,sub,key)).isError)
  const offline = ctx.web.registerSearchProvider({id:'test', available:()=>true, ready:async()=>false, search:assert.fail})
  const agent = await create('no-search')
  assert.deepEqual(names(ctx,agent), ['chat_python',math,'present','web_fetch'].sort())
  offline()
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(names(ctx,agent), [...enhanced,math].sort())
})
