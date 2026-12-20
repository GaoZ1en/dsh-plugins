import assert from 'node:assert/strict';
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { createRequire, registerHooks } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const installDir = resolve(process.env.DSH_SDK_ROOT, 'node_modules', '@deepseek-ai', 'dsh-web-app');
process.env.DSH_INSTALL_DIR = installDir;
// The SDK test imports in this file must resolve only against the selected Host.
const hostManifest = join(installDir, 'package.json');
const fromHost = createRequire(hostManifest);
const { name, version } = fromHost(hostManifest);
assert.equal(name, '@deepseek-ai/dsh-web-app');
assert.equal(version, '0.3.0-rc.1', 'run this acceptance suite against unchanged rc.1 artifacts');
export const host = async name => import(pathToFileURL(fromHost.resolve(name)));
const dsh = name => host(`@deepseek-ai/dsh-${name}`);
const { Context } = await host('@deepseek-ai/cordis');
const { default: Loader } = await host('@deepseek-ai/cordis-plugin-loader');
const { default: Group } = await host('@deepseek-ai/cordis-plugin-group');
const { default: LlmRuntime, createUserMessage, LlmAdapter } = await dsh('llm');
const { default: SessionStore } = await dsh('session-store');
const { default: SessionData } = await dsh('session-data-persisted');
const { default: SessionProjection } = await dsh('session-projection');
const { default: SystemPrompt } = await dsh('system-prompt');
const { default: LocalFS } = await dsh('fs-local');
const { default: SandboxPolicy } = await dsh('sandbox-policy');
const { default: WorkingDirectory } = await dsh('working-directory');
const { default: Tools } = await dsh('tools');
const NativeRegistry = await dsh('tool-registry-native');
const { default: Agents } = await dsh('agent');
const { default: AgentLoop } = await dsh('agent-loop');
const { default: AgentPresets } = await dsh('agent-preset-registry');
const { default: GoalService } = await dsh('goal');
const { default: Subagents } = await dsh('subagent');
const Spawn = await dsh('subagent-spawn-in-process');
const SessionPersistence = await dsh('session-persistence-jsonl');

export const ROOT_PRESET = 'koishi-research';
export const REVIEWER_PRESET = 'koishi-research-reviewer';
export const ROOT_ROUTE = { provider: 'test-root', model: 'root-model' };
export const REVIEW_ROUTE = { provider: 'test-reviewer', model: 'reviewer-model' };

export class ScriptedModel extends LlmAdapter {
  requests = [];
  errors = [];
  constructor(...steps) {
    super();
    this.steps = steps;
  }
  async resolveModel(provider, model) {
    return { provider, id: model, name: model };
  }
  async *stream(request) {
    this.requests.push(request);
    // The host reports adapter exceptions as model errors. Retain them so a
    // failed script assertion is surfaced by the test, not swallowed by AgentLoop.
    try {
      const step = this.steps.shift();
      assert.ok(step, `unexpected model request #${this.requests.length}`);
      const chunks = typeof step === 'function' ? await step(request) : step;
      for (const chunk of chunks) {
        request.signal.throwIfAborted();
        yield chunk;
      }
    } catch (error) {
      if (!request.signal.aborted) this.errors.push(error);
      throw error;
    }
  }
  assertConsumed() {
    if (this.errors.length) throw new AggregateError(this.errors, 'scripted model assertion failed');
    assert.equal(this.steps.length, 0, 'all expected model calls must run');
  }
}

const finish = kind => [
  { type: 'usage', usage: { inputTokens: 1, outputTokens: 1 } },
  { type: 'finish', reason: { kind } },
];

export function textResponse(text) {
  return [
    { type: 'block-start', index: 0, blockType: 'text' },
    { type: 'text-delta', index: 0, text },
    { type: 'block-end', index: 0, block: { type: 'text', text } },
    ...finish('stop'),
  ];
}

export function callResponse(id, name, args) {
  const argumentsJson = JSON.stringify(args);
  return [
    { type: 'block-start', index: 0, blockType: 'tool-call' },
    { type: 'tool-call-delta', index: 0, id, name, argumentsDelta: argumentsJson },
    { type: 'block-end', index: 0, block: { type: 'tool-call', id, name, arguments: argumentsJson } },
    ...finish('tool-calls'),
  ];
}

export function humanMessage(text) {
  return createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text }] });
}

export async function resultFor(agent, callId) {
  return (await agent.session.readEvents(0, agent.session.seq)).find(event =>
    event.type === 'tool/result' && event.data.message.toolCallId === callId);
}

export function messageText(message) {
  return message?.content?.flatMap(block => block.type === 'text' ? [block.text] : []).join('\n') ?? '';
}

export function toolText(request, callId) {
  return messageText(request.messages.find(message => message.role === 'tool' && message.toolCallId === callId));
}

/** Load the published overlay without linking into the Host or reading a profile. */
export const bundleDir = fileURLToPath(new URL('../', import.meta.url));
export function mapBundleExports(t) {
  const manifestURL = new URL('../package.json', import.meta.url);
  const bundle = createRequire(manifestURL);
  const manifest = bundle(fileURLToPath(manifestURL));
  const names = Object.keys(manifest.exports).filter(key => !key.includes('*')).map(key => manifest.name + key.slice(1));
  const mapping = new Map(names.map(name => [name, bundle.resolve(name)]));
  const hooks = registerHooks({ resolve(specifier, context, next) {
    const target = mapping.get(specifier);
    return next(target ? (context.conditions.includes('require') ? target : pathToFileURL(target).href) : specifier, context);
  } });
  t.after(() => hooks.deregister());
  return manifest;
}

export async function loadPublicBundle({ ctx, test: t }, enabled = false) {
  const manifest = mapBundleExports(t);
  const { composeEntries, loadOverlayPatches, auditStartupEntries } = await dsh('app-boot');
  const patch = join(bundleDir, manifest.dsh.bundle.patch);
  const rows = composeEntries([loadOverlayPatches('research-test', patch)]);
  const settings = rows.find(row => row.name === `${manifest.name}/review-settings`);
  assert.deepEqual(settings.config, { enabled: false });
  if (enabled) settings.config = { enabled, reviewer: REVIEW_ROUTE };
  for (const name of ['commands', 'shell', 'shell-env', 'subprocess', 'jobs-local', 'web', 'user-questions',
    'token-meter', 'subagent-fork-in-process']) {
    const pkg = await dsh(name);
    await ctx.plugin(pkg.default ?? pkg, name === 'subagent-fork-in-process' ? { providerName: 'fork' } : undefined);
  }
  await ctx.loader.root.update([
    ...['tool-goal', 'compaction-basic', 'llm'].map(name => ({ id: `module-${name}`, name: `@deepseek-ai/dsh-${name}`, disabled: true })),
    ...rows,
  ]);
  await ctx.loader.await();
  await auditStartupEntries(ctx, 'research-test', warning => { throw new Error(warning); });
}

/** Mount packaged DSH services in-process; all owned files are under one fresh test directory. */
export async function reviewHarness(t, { rootScript, reviewerScript, configure, rootPreset = ROOT_PRESET }) {
  const ctx = new Context();
  const base = await realpath(tmpdir());
  const root = await realpath(await mkdtemp(join(base, 'research-sdk-')));
  assert.ok(root.startsWith(join(base, 'research-sdk-')) && !root.slice(base.length + 1).includes(sep));
  t.after(async () => {
    try { await ctx.fiber.dispose(); } finally {
      assert.equal(await realpath(root), root);
      await rm(root, { recursive: true, force: true });
    }
  });
  const workspace = join(root, 'workspace');
  await mkdir(workspace);
  for (const key of ['DSH_HOME', 'DSH_PROFILE_DIR']) {
    const old = process.env[key];
    process.env[key] = join(root, key);
    await mkdir(process.env[key]);
    t.after(() => { if (old === undefined) delete process.env[key]; else process.env[key] = old; });
  }
  ctx.baseUrl = pathToFileURL(installDir + sep).href;
  await ctx.plugin(Loader);
  ctx.loader.builtins.group = Group;
  await ctx.plugin(LlmRuntime);
  await ctx.plugin(SessionData);
  await ctx.plugin(SessionStore);
  await ctx.plugin(SessionProjection);
  await ctx.plugin(SessionPersistence, { root: join(root, 'sessions') });
  await ctx.plugin(SystemPrompt, { personaPrefix: '' });
  await ctx.plugin(LocalFS);
  await ctx.plugin(SandboxPolicy, { mode: 'workspace-write', workspaceRoot: workspace });
  await ctx.plugin(WorkingDirectory);
  await ctx.plugin(await dsh('working-directory-context'));
  await ctx.plugin(Tools);
  await ctx.plugin(NativeRegistry);
  await ctx.plugin(Agents);
  await ctx.plugin(GoalService);
  await ctx.plugin(AgentLoop);
  await ctx.plugin(Subagents);
  await ctx.plugin(Spawn, { providerName: 'spawn' });
  await ctx.plugin(AgentPresets, { default: ROOT_PRESET });
  ctx.effect(() => ctx.llm.registerAdapter([ROOT_ROUTE.provider], rootScript));

  const children = [];
  const disposed = [];
  ctx.on('agent/created', ({ agent }) => {
    if (agent.session.header.origin === 'subagent') children.push(agent);
  });
  ctx.on('agent/disposed', ({ agent }) => { disposed.push(agent); });

  const { reviewerRoute = REVIEW_ROUTE } = await configure({ ctx, root, workspace, test: t }) ?? {};
  ctx.effect(() => ctx.llm.registerAdapter([reviewerRoute.provider], reviewerScript));
  const handle = await ctx.agents.create({
    sessionId: 'research-loop-parent',
    meta: { cwd: workspace, agentPreset: rootPreset },
    agentOptions: ROOT_ROUTE,
    setup: async agentCtx => { await ctx.agentPresets.mount(agentCtx, rootPreset); },
  });
  return { ctx, parent: handle.agent, children, disposed, root, workspace, reviewerRoute };
}
