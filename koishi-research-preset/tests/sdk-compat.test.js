// Optional real-SDK suite. Run check with DSH_SDK_ROOT=<extracted target>/dsh.
// No profile writes, providers, network, model or mathematical kernels are used.
import test from 'node:test';
import assert from 'node:assert/strict';
import { join, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as policy from '../index.js';
import * as mathResults from '../math-results.js';
import { collectSummary } from '../compaction-core.js';
import * as compaction from '../compaction.js';

const sdk = process.env.DSH_SDK_ROOT;
const options = { skip: !sdk && 'Set DSH_SDK_ROOT to a supported SDK root.' };
const { host, bundleDir, mapBundleExports } = sdk ? await import('./sdk-harness.js') : {};
const sdkRoot = process.env.DSH_INSTALL_DIR;
const moduleAt = name => host(`@deepseek-ai/${name}`);
const { ToolStep } = sdk ? await moduleAt('dsh-tools/pipeline') : {};
async function runtime() {
  const [{ Context }, { default: Loader }, { default: Prompt }, { ToolsService }, { createScope }, native, { default: SessionData }, { default: Projections }] = await Promise.all([
    moduleAt('cordis'), moduleAt('cordis-plugin-loader'), moduleAt('dsh-system-prompt'), moduleAt('dsh-tools'), moduleAt('dsh-scope'), moduleAt('dsh-tool-registry-native'),
    moduleAt('dsh-session-data-persisted'), moduleAt('dsh-session-projection'),
  ]);
  const ctx = new Context();
  ctx.baseUrl = pathToFileURL(sdkRoot + sep).href;
  await ctx.plugin(Loader);
  await ctx.plugin(SessionData);
  await ctx.plugin(Projections);
  await ctx.plugin(Prompt);
  await ctx.plugin(ToolsService);
  await ctx.plugin(native);
  const scopeKey = { id: 'isolated-sdk-fixture' };
  const scoped = createScope(ctx, scopeKey);
  await scoped.ctx.plugin(native);
  return { ctx, scoped, scopeKey, createScope };
}
const definition = (name, execute = async () => 'ok') => ({ name, description: name, parameters: { type: 'object', properties: {} }, output: { schema: {}, render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] }, execute });
const call = (name, id = 'sdk-call') => ({ type: 'tool-call', name, id, arguments: '{}' });

test('real target registry/native executor inherits restrictions and rejects removed presentAs', options, async () => {
  const f = await runtime();
  try {
    assert.equal(f.ctx.tools.presentAs, undefined);
    let executions = 0;
    f.ctx.tools.register(definition('read', async () => { executions++; return 'unaltered'; }));
    f.ctx.tools.register(definition('schedule_edit', async () => { executions++; return 'must-not-run'; }));
    await f.scoped.ctx.plugin(policy);
    f.ctx.tools.register(definition('schedule_view'));
    const child = { id: 'sdk-child' };
    const childScope = f.createScope(f.ctx, child, { parent: f.scopeKey });
    try {
      assert.deepEqual(ToolStep.capture(f.ctx.tools, child).declarations.map(x => x.name), ['read']);
      assert.ok(f.ctx.tools.get('schedule_edit'));
      const batch = await f.ctx.tools.execute({ calls: [call('read'), call('schedule_edit', 'denied')], agent: child, signal: new AbortController().signal });
      assert.equal(batch.results.length, 2);
      assert.equal(batch.results[0].result.value, 'unaltered', JSON.stringify(batch.results[0].result));
      assert.equal(batch.results[1].result.isError, true);
      assert.equal(executions, 1);
    } finally { await childScope.dispose(); }
  } finally { await f.scoped.dispose(); await f.ctx.fiber.dispose(); }
});

test('real registry closes future plugin names and preserves child-owned tools across reloads', options, async () => {
  const f = await runtime();
  let executions = 0;
  try {
    f.scoped.ctx.get('tools').register(definition('read'));
    await f.scoped.ctx.plugin(policy);
    const child = { id: 'boundary-sdk-child' }, standard = { id: 'boundary-sdk-standard' };
    const childScope = f.createScope(f.ctx, child, { parent: f.scopeKey });
    const standardScope = f.createScope(f.ctx, standard);
    try {
      childScope.ctx.get('tools').register(definition('structured_output'));
      for (let i = 0; i < 2; i++) {
        const off = f.ctx.tools.register(definition('future_plugin_not_known_at_policy_authoring', async () => { executions++; return 'counter'; }));
        assert.deepEqual(ToolStep.capture(f.ctx.tools, child).declarations.map(t => t.name), ['read', 'structured_output']);
        assert.ok(f.ctx.tools.get('future_plugin_not_known_at_policy_authoring', standard));
        const denied = await f.ctx.tools.execute({ calls: [call('future_plugin_not_known_at_policy_authoring')], agent: child, signal: new AbortController().signal });
        assert.equal(denied.results[0].result.isError, true);
        assert.equal(executions, i);
        const allowed = await f.ctx.tools.execute({ calls: [call('future_plugin_not_known_at_policy_authoring')], agent: standard, signal: new AbortController().signal });
        assert.equal(allowed.results[0].result.isError, false, JSON.stringify(allowed.results[0].result)); assert.equal(executions, i + 1);
        off();
      }
      f.ctx.tools.register(definition('mcp__sage__sage_run'));
      assert.ok(f.ctx.tools.get('mcp__sage__sage_run', child), 'approved mathematical provider may arrive late');
      assert.equal(f.ctx.tools.get('structured_output', standard), undefined);
    } finally { await childScope.dispose(); await standardScope.dispose(); }
  } finally { await f.scoped.dispose(); await f.ctx.fiber.dispose(); }
});

test('complete persona remains unchanged on refresh and rejects retired tools even when registered', options, async () => {
  const f = await runtime();
  try {
    const persona = await moduleAt('dsh-persona');
    const { renderPrompt, renderContextSnapshot } = await moduleAt('dsh-system-prompt');
    await f.scoped.ctx.plugin(persona, { prefix: 'Fixture persona', complete: true, includeRuntimeContext: true });
    await f.scoped.ctx.plugin(policy);
    const agent = Object.assign(f.scopeKey, { session: { header: {} } });
    const input = { agent, scope: agent, modelSelection: { provider: 'test', model: 'offline' }, signal: new AbortController().signal };
    for (const mode of ['off', 'on', 'read', 'off']) {
      const names = mode === 'off' ? [] : mode === 'read' ? ['desk_memory_search'] : ['desk_memory_add', 'desk_memory_search'];
      const remove = names.map(name => f.ctx.tools.register(definition(name)));
      const toolStep = ToolStep.capture(f.ctx.tools, agent);
      const assembly = await f.ctx.systemPrompt.assemble({ ...input, toolStep });
      remove.forEach(off => off());
      const refreshed = f.ctx.systemPrompt.refreshContext(assembly, input);
      assert.equal(renderPrompt(refreshed), 'Fixture persona');
      const text = renderContextSnapshot(refreshed);
      assert.equal(text, renderContextSnapshot(assembly));
      assert.deepEqual(assembly.tools, []);
      assert.equal(text, '');
      if (names.length) {
        const batch = await f.ctx.tools.execute({ agent, toolStep, signal: input.signal, calls: [call(names[0])] });
        assert.equal(batch.results[0].result.isError, true, 'withdrawn tools cannot execute in the accepted step');
      }
    }
  } finally { await f.scoped.dispose(); await f.ctx.fiber.dispose(); }
});

test('real target batch pipeline keeps canonical math values while projecting saved evidence', options, async () => {
  const f = await runtime();
  const writes = [];
  const payload = { content: [{ type: 'text', text: 'full payload' }], structuredContent: { mode: 'run', ok: true, result: '4', resultType: 'sage.rings.integer.Integer', truncated: false, error: null, stdout: '', stderr: '', warnings: [], stdoutTruncated: false, stderrTruncated: false } };
  try {
    f.scoped.ctx.provide('spillStore');
    f.scoped.ctx.set('spillStore', { async saveText(input) { writes.push(input); return { locator: `/fixture/${writes.length}`, bytes: Buffer.byteLength(input.content), retrievalHint: 'Read this fixture locator.' }; } });
    const mathFiber = f.scoped.ctx.plugin(mathResults);
    await mathFiber.await();
    assert.ok(f.scoped.ctx.get('spillStore'));
    assert.equal(mathFiber.state, 2, 'math projection must activate before dispatch');
    const { createMcpToolDefinition } = await moduleAt('dsh-mcp-client');
    let observed = 0;
    f.scoped.ctx.on('tools/post-execute', async (exec, _result, next) => {
      observed++;
      if (exec.callId === 'masked') return { kind: 'accept', content: [{ type: 'text', text: 'masked' }] };
      return next();
    });
    f.ctx.tools.register(createMcpToolDefinition(f.ctx, {
      name: 'mcp__sage__sage_run', rawName: 'sage_run', description: 'Offline fixture',
      inputSchema: { type: 'object', properties: {} },
      call: async (_, exec) => exec.callId === 'failed' ? { ...payload, isError: true } : payload,
    }));
    const execute = async id => {
      const batch = await f.ctx.tools.execute({ calls: [call('mcp__sage__sage_run', id)], agent: f.scopeKey, signal: new AbortController().signal });
      return batch.results[0].result;
    };
    const result = await execute('accepted');
    assert.equal(result.isError, false);
    assert.deepEqual(result.value, payload);
    assert.equal(observed, 1, 'scoped post-execute event must reach this preset');
    assert.equal(writes.length, 2);
    assert.match(result.content[0].text, /原始数据（服务器实际返回）: \/fixture\/1/);
    assert.deepEqual(JSON.parse(writes[0].content).received.value, payload);
    assert.deepEqual((await execute('masked')).content, [{ type: 'text', text: 'masked' }]);
    assert.equal((await execute('failed')).isError, true);
    assert.equal(writes.length, 2, 'redacted and failed results are not saved');
  } finally { await f.scoped.dispose(); await f.ctx.fiber.dispose(); }
});

test('real target BlockAssembler accepts complete streams and rejects incomplete or cancelled output', options, async () => {
  const { BlockAssembler } = await moduleAt('dsh-llm');
  async function* stream(finish = true) { yield { type: 'text-delta', index: 0, text: 'λ>0; F(2)=15, not 14.' }; if (finish) yield { type: 'finish', reason: { kind: 'stop' }, usage: { inputTokens: 12, outputTokens: 4 } }; }
  const result = await collectSummary(stream(), BlockAssembler);
  assert.equal(result.summary[0].text, 'λ>0; F(2)=15, not 14.');
  await assert.rejects(() => collectSummary(stream(false), BlockAssembler), /without a finish chunk/);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(() => collectSummary(stream(), BlockAssembler, controller.signal), { name: 'AbortError' });
});

test('production adapter mounts a real target BasicCompactionEngine and inherits model-switch pressure unchanged', options, async () => {
  const f = await runtime();
  try {
    const { BasicCompactionEngine } = await moduleAt('dsh-compaction-basic');
    const saved = [];
    for (const [name, value] of Object.entries({
      llm: { async *stream() { yield { type: 'text-delta', index: 0, text: 'Keep λ>0 and F(2)=15.' }; yield { type: 'finish', reason: { kind: 'stop' } }; } },
      tokenMeter: {}, sessions: {},
      spillStore: { async saveText(input) { saved.push(input); return { locator: `/fixture/compact-${saved.length}`, bytes: Buffer.byteLength(input.content), retrievalHint: 'Read this fixture.' }; } },
    })) { f.scoped.ctx.provide(name); f.scoped.ctx.set(name, value); }
    for (const [id, name] of [['basic', '@deepseek-ai/dsh-compaction-basic'], ['llm-module', '@deepseek-ai/dsh-llm']]) await f.ctx.loader.create({ id, name, disabled: true });
    await f.ctx.loader.await();
    const fiber = f.scoped.ctx.plugin(compaction, { auto: false, maxTokens: 32768, retainTokens: 8192, summaryLengthRetries: 1, summaryMaxChars: 16000, summaryFallbackMaxChars: 24000 });
    await fiber.await();
    const engine = f.scoped.ctx.get('compaction');
    assert.ok(engine instanceof BasicCompactionEngine);
    const implementation = Object.getPrototypeOf(engine);
    assert.equal(Object.getPrototypeOf(implementation), BasicCompactionEngine.prototype);
    assert.equal(Object.hasOwn(implementation, 'compactPressure'), false);
    assert.equal(Object.hasOwn(implementation, '_registerAutomaticCompaction'), false);
    assert.equal(Object.hasOwn(engine.config, 'summaryLengthRetries'), false);
    const message = { role: 'user', content: [{ type: 'text', text: 'Define λ>0.' }] };
    const event = { seq: 0, type: 'user/message', data: message };
    const session = {
      id: 'sdk-compaction', surface: { nodes: [0] }, deriveEventMessage: () => message,
      readonlyView: () => ({ readEvents: async () => [event], getState: key => {
        assert.equal(key, 'compactionAnsweredRoute');
        return { meta: { registered: true }, value: { provider: 'fixture', model: 'fixture-model' } };
      } }),
      requestHeader: () => ({ config: { provider: 'overflowed', model: 'never-answered' } }),
      toolHistory: () => ({ tools: [], updates: [] }),
    };
    const output = await engine.summarize({ messages: [message], tools: [] }, { session });
    assert.equal(saved.length, 2);
    assert.equal(output.rawOutput[0].text, 'Keep λ>0 and F(2)=15.');
    assert.match(output.summary[0].text, /历史事件索引: \/fixture\/compact-2/);
    assert.equal(output.provider, 'fixture');
  } finally { await f.scoped.dispose(); await f.ctx.fiber.dispose(); }
});

test('real Loader imports every preset row and validates all target Config schemas', options, async t => {
  const { Context, resolveConfig } = await moduleAt('cordis');
  const { default: Loader, interpolate } = await moduleAt('cordis-plugin-loader');
  const { composeEntries, loadOverlayPatches } = await moduleAt('dsh-app-boot');
  const manifest = mapBundleExports(t);
  const ctx = new Context();
  ctx.baseUrl = pathToFileURL(sdkRoot + sep).href;
  await ctx.plugin(Loader);
  try {
    const rows = composeEntries([loadOverlayPatches('research-sdk', join(bundleDir, manifest.dsh.bundle.patch))]);
    let checked = 0;
    const configOf = value => interpolate(ctx, value);
    const visit = async entries => {
      for (const row of entries) {
        if (row.group) { await visit(row.config); continue; }
        const mod = await ctx.loader.root.tree.import(row.name);
        const plugin = ctx.loader.unwrapExports(mod);
        if (row.name === '@deepseek-ai/dsh-agent-preset') {
          resolveConfig(plugin, { ...row.config, plugins: row.config.plugins });
          await visit(row.config.plugins);
        } else {
          const config = configOf(row.config);
          resolveConfig(plugin, config);
          checked++;
        }
      }
    };
    await visit(rows);
    assert.ok(checked >= 40, `validated ${checked} concrete rows`);
    // Resolve the real native registry through the same loader as the presets.
    await ctx.loader.root.update([{ id: 'native-sdk-mount', name: '@deepseek-ai/dsh-tool-registry-native' }]);
    await ctx.loader.await();
    assert.ok(ctx.loader.resolve('native-sdk-mount').moduleNamespace.NativeToolRegistry);
  } finally { await ctx.fiber.dispose(); }
});
