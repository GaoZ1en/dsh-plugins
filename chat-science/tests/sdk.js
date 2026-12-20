import assert from 'node:assert/strict'
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises'
import { createRequire, registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = resolve(process.env.CHAT_TEST_SDK || '.verify')
const anchor = createRequire(join(root, 'package.json'))
const sdk = id => import(pathToFileURL(anchor.resolve('@deepseek-ai/' + id)))
const dsh = id => sdk('dsh-' + id)
const official = anchor.resolve('@deepseek-ai/dsh-web-app/presets/chat.patch.yml')
assert.equal(anchor('@deepseek-ai/dsh-web-app/package.json').version, '0.3.0-rc.1')
assert.equal(anchor('@deepseek-ai/dsh-tools/package.json').version, '0.3.0-rc.1')
process.env.DSH_INSTALL_DIR = dirname(anchor.resolve('@deepseek-ai/dsh-web-app/package.json'))
const { Context } = await sdk('cordis')
const { default: Loader } = await sdk('cordis-plugin-loader')
const { default: Group } = await sdk('cordis-plugin-group')
const { composeEntries, loadOverlayPatches, auditStartupEntries } = await dsh('app-boot')
const { LlmAdapter, createUserMessage } = await dsh('llm')
export const { ToolStep } = await dsh('tools/pipeline')
const manifest = new URL('../package.json', import.meta.url)
const candidate = createRequire(manifest)
const meta = candidate(fileURLToPath(manifest))
const patch = fileURLToPath(new URL(meta.dsh.bundle.patch, manifest))
const route = { provider: 'offline', model: 'test' }

export class Model extends LlmAdapter {
  requests = []
  async resolveModel(provider, id) { return { provider, id, name: id } }
  async *stream(request) {
    this.requests.push(request)
    const call = this.next?.(request)
    const block = call ?? { type: 'text', text: 'done' }
    yield { type: 'block-start', index: 0, blockType: block.type }
    yield call ? { type: 'tool-call-delta', index: 0, id: call.id, name: call.name, argumentsDelta: call.arguments } : { type: 'text-delta', index: 0, text: 'done' }
    yield { type: 'block-end', index: 0, block }
    yield { type: 'usage', usage: { inputTokens: 1, outputTokens: 1 } }
    yield { type: 'finish', reason: { kind: call ? 'tool-calls' : 'stop' } }
  }
}
export const call = (name, args = {}, id = name) => ({ type: 'tool-call', id, name, arguments: JSON.stringify(args) })
export const human = (text, source = { kind: 'user' }) => createUserMessage({ source, content: [{ type: 'text', text }] })

export async function fixture(t, enabled = true, mode = 'workspace-write', options) {
  const ctx = new Context()
  const base = await realpath(tmpdir())
  const dir = await mkdtemp(join(base, 'chat-science-test-'))
  const home = process.env.HOME
  process.env.HOME = dir
  t.after(async () => {
    process.env.HOME = home
    try { await ctx.fiber.dispose() } finally {
      assert.equal(await realpath(dir), dir)
      assert.equal(dirname(dir), base)
      assert.match(basename(dir), /^chat-science-test-\w{6}$/)
      await rm(dir, { recursive: true })
    }
  })
  for (const k of ['DSH_HOME', 'DSH_PROFILE_DIR']) {
    process.env[k] = join(dir, k)
    await mkdir(process.env[k])
  }
  const entry = candidate.resolve(meta.name)
  const hooks = registerHooks({ resolve(specifier, context, next) {
    if (specifier === meta.name) return next(context.conditions.includes('require') ? entry : pathToFileURL(entry).href, context)
    return next(specifier, context)
  } })
  t.after(() => hooks.deregister())
  ctx.baseUrl = pathToFileURL(process.env.DSH_INSTALL_DIR + sep).href
  await ctx.plugin(Loader)
  ctx.loader.builtins.group = Group
  for (const [id, config] of [
    ['llm'], ['session-data-persisted'], ['session-store'], ['session-projection'], ['session-persistence-jsonl', { root: join(dir, 'sessions') }],
    ['system-prompt', { personaPrefix: 'Control persona' }], ['sandbox-policy', { mode, workspaceRoot: dir }], ['fs-sandbox'], ['fs-observation-policy'],
    ['working-directory'], ['tools'], ['tool-registry-native'], ['agent'], ['agent-loop'], ['agent-preset-registry', { default: 'chat' }],
    ['commands'], ['web'], ['token-meter'], ['attachment-local'],
  ]) {
    const mod = await dsh(id)
    await ctx.plugin(mod.default ?? mod, config)
  }
  const model = new Model()
  ctx.effect(() => ctx.llm.registerAdapter([route.provider], model))
  const chatPatch = loadOverlayPatches('test', official)
  const extra = loadOverlayPatches('test', patch)
  const original = composeEntries([chatPatch])
  const merged = composeEntries([chatPatch, extra])
  assert.deepEqual(merged.slice(0, -1), original)
  assert.equal(merged.at(-1).name, meta.name)
  assert.equal(merged.length, 2)
  if (options) merged.at(-1).config = options
  const rows = [
    ...['compaction-basic', 'llm'].map(name => ({ id: `module-${name}`, name: `@deepseek-ai/dsh-${name}`, disabled: true })),
    { id: 'preset-other', name: '@deepseek-ai/dsh-agent-preset', config: { id: 'other', plugins: [{ id: 'persona', name: '@deepseek-ai/dsh-persona', config: { prefix: 'Control' } }] } },
    ...(enabled ? merged : original),
  ]
  await ctx.loader.root.update(rows)
  await ctx.loader.await()
  await auditStartupEntries(ctx, 'chat-test', warning => { throw Error(warning) })
  const create = async (sessionId, preset = 'chat', options = {}) => (await ctx.agents.create({
    sessionId, meta: { cwd: dir, agentPreset: preset, ...options }, agentOptions: route,
    setup: async c => { await ctx.agentPresets.mount(c, preset) },
  })).agent
  const mod = await import(meta.name)
  return { ctx, model, create, dir, plugin: () => ctx.plugin(mod, options) }
}
