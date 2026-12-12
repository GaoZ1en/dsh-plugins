// Optional real-SDK suite. Run check with DSH_SDK_ROOT=<extracted target>/dsh.
// No profile writes, providers, network, model or mathematical kernels are used.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as policy from '../index.js';
import * as mathResults from '../math-results.js';
import { collectSummary } from '../compaction-core.js';
import * as compaction from '../compaction.js';

const sdk = process.env.DSH_SDK_ROOT;
const options = { skip: !sdk && 'Set DSH_SDK_ROOT to a supported SDK root.' };
const sdkRoot = sdk && resolve(sdk);
if (sdkRoot) process.env.DSH_INSTALL_DIR = join(sdkRoot, 'node_modules', '@deepseek-ai', 'dsh');
const moduleAt = name => import(pathToFileURL(join(sdkRoot, 'node_modules', '@deepseek-ai', name, 'lib/index.js')));
async function runtime() {
  const [{ Context }, { default: Loader }, { default: Prompt }, { ToolsService }, { createScope }, native] = await Promise.all([
    moduleAt('cordis'), moduleAt('cordis-plugin-loader'), moduleAt('dsh-system-prompt'), moduleAt('dsh-tools'), moduleAt('dsh-scope'), moduleAt('dsh-tool-executor-native'),
  ]);
  const ctx = new Context();
  await ctx.plugin(Prompt);
  await ctx.plugin(ToolsService);
  await ctx.plugin(Loader, { baseUrl: pathToFileURL(join(sdkRoot, 'package.json')).href });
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
    const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
    const sdkVersion = JSON.parse(await readFile(join(sdkRoot, 'package.json'), 'utf8')).version;
    assert.ok(manifest.engines.dsh.split(' || ').includes(sdkVersion), 'The SDK must be an exact declared runtime.');
    assert.equal(f.ctx.tools.presentAs, undefined);
    let executions = 0;
    f.ctx.tools.register(definition('read', async () => { executions++; return 'unaltered'; }));
    f.ctx.tools.register(definition('schedule_edit', async () => { executions++; return 'must-not-run'; }));
    await f.scoped.ctx.plugin(policy);
    f.ctx.tools.register(definition('schedule_view'));
    const child = { id: 'sdk-child' };
    const childScope = f.createScope(f.ctx, child, { parent: f.scopeKey });
    try {
      assert.deepEqual(f.ctx.tools.schemas(child).map(x => x.name), ['read']);
      assert.ok(f.ctx.tools.get('schedule_edit'));
      const batch = await f.ctx.tools.execute({ calls: [call('read'), call('schedule_edit', 'denied')], agent: child, signal: new AbortController().signal });
      assert.equal(batch.results.length, 2);
      assert.equal(batch.results[0].result.value, 'unaltered');
      assert.equal(batch.results[1].result.isError, true);
      const names = ['desk_memory_search', 'desk_memory_add'];
      for (const name of names) f.ctx.tools.register(definition(name, async () => { executions++; return 'must-not-run'; }));
      const blocked = await f.ctx.tools.execute({ calls: names.map(name => call(name, name)), agent: child, signal: new AbortController().signal });
      for (const { result } of blocked.results) {
        assert.equal(result.isError, true);
        assert.match(result.content[0].text, /Desk memory is unavailable/);
      }
      assert.equal(executions, 1);
    } finally { await childScope.dispose(); }
  } finally { await f.scoped.dispose(); await f.ctx.fiber.dispose(); }
});

test('real registry closes future plugin names and preserves child-owned tools across reloads', options, async () => {
  const f = await runtime();
  let executions = 0;
  try {
    const native = await moduleAt('dsh-tool-executor-native');
    await f.ctx.plugin(native);
    f.scoped.ctx.get('tools').register(definition('read'));
    await f.scoped.ctx.plugin(policy);
    const child = { id: 'boundary-sdk-child' }, standard = { id: 'boundary-sdk-standard' };
    const childScope = f.createScope(f.ctx, child, { parent: f.scopeKey });
    const standardScope = f.createScope(f.ctx, standard);
    try {
      childScope.ctx.get('tools').register(definition('structured_output'));
      for (let i = 0; i < 2; i++) {
        const off = f.ctx.tools.register(definition('future_plugin_not_known_at_policy_authoring', async () => { executions++; return 'counter'; }));
        assert.deepEqual(f.ctx.tools.schemas(child).map(t => t.name), ['read', 'structured_output']);
        assert.ok(f.ctx.tools.get('future_plugin_not_known_at_policy_authoring', standard));
        const denied = await f.ctx.tools.execute({ calls: [call('future_plugin_not_known_at_policy_authoring')], agent: child, signal: new AbortController().signal });
        assert.equal(denied.results[0].result.isError, true);
        assert.equal(executions, i);
        const allowed = await f.ctx.tools.execute({ calls: [call('future_plugin_not_known_at_policy_authoring')], agent: standard, signal: new AbortController().signal });
        assert.equal(allowed.results[0].result.isError, false); assert.equal(executions, i + 1);
        off();
      }
      f.ctx.tools.register(definition('mcp__sage__sage_run'));
      assert.ok(f.ctx.tools.get('mcp__sage__sage_run', child), 'approved mathematical provider may arrive late');
      assert.equal(f.ctx.tools.get('structured_output', standard), undefined);
    } finally { await childScope.dispose(); await standardScope.dispose(); }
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
    const { formatMathResult } = await import('../math-format.js');
    assert.ok(formatMathResult('mcp__sage__sage_run', payload, 4096));
    let observed = 0;
    f.scoped.ctx.on('tools/post-execute', async (_exec, _result, next) => { observed++; return next(); });
    f.ctx.tools.register(definition('mcp__sage__sage_run', async () => payload));
    const batch = await f.ctx.tools.execute({ calls: [call('mcp__sage__sage_run')], agent: f.scopeKey, signal: new AbortController().signal });
    const result = batch.results[0].result;
    assert.equal(result.isError, false);
    assert.deepEqual(result.value, payload);
    assert.equal(observed, 1, 'scoped post-execute event must reach this preset');
    assert.equal(writes.length, 2);
    assert.match(result.content[0].text, /原始数据（服务器实际返回）: \/fixture\/1/);
    assert.deepEqual(JSON.parse(writes[0].content).received.value, payload);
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
    const session = { id: 'sdk-compaction', surface: { nodes: [0] }, eventAt: () => event, deriveEventMessage: () => message, requestHeader: () => ({ config: { provider: 'fixture', model: 'fixture-model' } }), toolHistory: () => ({ tools: [], updates: [] }) };
    const output = await engine.summarize({ messages: [message], tools: [] }, { session });
    assert.equal(saved.length, 2);
    assert.equal(output.rawOutput[0].text, 'Keep λ>0 and F(2)=15.');
    assert.match(output.summary[0].text, /历史事件索引: \/fixture\/compact-2/);
    assert.equal(output.provider, 'fixture');
  } finally { await f.scoped.dispose(); await f.ctx.fiber.dispose(); }
});

test('real Loader imports every preset row and validates all target Config schemas', options, async () => {
  const { Context, resolveConfig } = await moduleAt('cordis');
  const { default: Loader } = await moduleAt('cordis-plugin-loader');
  const sdkRequire = createRequire(join(sdkRoot, 'package.json'));
  const yaml = sdkRequire('js-yaml');
  const schema = yaml.DEFAULT_SCHEMA.extend([new yaml.Type('tag:yaml.org,2002:js', { kind: 'scalar', construct: value => ({ __js: value }) })]);
  // Keep official libraries anchored to the SDK (also works inside Electron's
  // ASAR) and resolve this bundle through its own package exports. No SDK copy,
  // filesystem links, or profile installation are required.
  const bundleBase = new URL('../package.json', import.meta.url);
  const bundleManifest = JSON.parse(await readFile(bundleBase, 'utf8'));
  const ctx = new Context();
  await ctx.plugin(Loader, { baseUrl: pathToFileURL(join(sdkRoot, 'package.json')).href });
  try {
    const rows = yaml.load(await readFile(new URL('../cordis.patch.yml', import.meta.url), 'utf8'), { schema })[0].insert;
    let checked = 0;
    const configOf = value => {
      if (value?.__js !== undefined) return Function('baseUrl', `return (${value.__js});`)(bundleBase.href);
      if (Array.isArray(value)) return value.map(configOf);
      if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, configOf(item)]));
      return value;
    };
    const visit = async entries => {
      for (const row of entries) {
        if (row.group) { await visit(row.config); continue; }
        const own = row.name === bundleManifest.name || row.name.startsWith(`${bundleManifest.name}/`);
        const mod = own ? await import(row.name) : await ctx.loader.root.tree.import(row.name);
        const plugin = ctx.loader.unwrapExports(mod);
        if (row.name === '@deepseek-ai/dsh-agent-preset') {
          resolveConfig(plugin, { ...row.config, plugins: row.config.plugins });
          await visit(row.config.plugins);
        } else {
          const config = configOf(row.config);
          for (const path of config?.customSkillDirs ?? []) assert.ok((await stat(path)).isDirectory());
          resolveConfig(plugin, config);
          checked++;
        }
      }
    };
    await visit(rows);
    assert.ok(checked >= 40, `validated ${checked} concrete rows`);
    // Mount both real native rows through Loader, not a hand-written API double.
    await ctx.loader.create({ id: 'native-sdk-mount', name: '@deepseek-ai/dsh-tool-executor-native' });
    await ctx.loader.await();
    assert.ok(ctx.loader.resolve('native-sdk-mount').moduleNamespace.NativeToolExecutor);
  } finally { await ctx.fiber.dispose(); }
});
