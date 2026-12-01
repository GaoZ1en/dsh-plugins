import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { createClient } from '../src/client.js';

const React = { createElement: (type, props, ...children) => ({ type, props, children }) };
test('reasoning preserves the official content factory props and declares no user/steering seat', () => {
  const registrations = [];
  createClient(React, {}).apply({ effect() {}, slots: { inject(_name, callback) { callback(); }, register(options, view) { registrations.push({ options, view }); return () => {}; } } });
  assert.equal(registrations.length, 1);
  assert.deepEqual(registrations[0].options, { name: 'conversation.chat.reasoning.body', priority: 29 });
  const calls = [];
  const tree = registrations[0].view({ text: 'Original reasoning λ', running: true, renderFactorySlot(...args) { calls.push(args); return 'official-content'; } });
  assert.equal(tree.props.className, 'koishi-cg-reasoning');
  assert.deepEqual(tree.children, ['official-content']);
  assert.deepEqual(calls, [['conversation.chat.reasoning.content', { text: 'Original reasoning λ', running: true }]]);
});

const sdk = process.env.DSH_SDK_ROOT;
const sdkOptions = { skip: !sdk && 'Set DSH_SDK_ROOT to a trusted, supported DSH Desktop runtime.' };
async function actualRegistry() {
  const root = resolve(sdk);
  const require = createRequire(join(root, 'package.json'));
  const { parse } = require('acorn');
  const assets = join(root, 'node_modules/@deepseek-ai/dsh-web-frontend/dist/assets');
  const entry = (await readdir(assets)).find(name => /^index-.*\.js$/.test(name));
  const source = await readFile(join(assets, entry), 'utf8');
  const ast = parse(source, { ecmaVersion: 'latest', sourceType: 'module' });
  let classSource;
  const staticEmptyLists = {};
  function walk(node) {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'VariableDeclarator' && node.id?.type === 'Identifier' &&
        node.init?.type === 'CallExpression' && node.init.callee?.object?.name === 'Object' &&
        node.init.callee?.property?.name === 'freeze' && node.init.arguments.length === 1 &&
        node.init.arguments[0]?.type === 'ArrayExpression' && node.init.arguments[0].elements.length === 0) {
      staticEmptyLists[node.id.name] = Object.freeze([]);
    }
    if (node.type === 'ClassExpression' || node.type === 'ClassDeclaration') {
      const methods = node.body.body.map(item => item.key?.name);
      if (['register', 'entriesOfSlot', 'specDynamic'].every(name => methods.includes(name))) classSource = source.slice(node.start, node.end);
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(walk);
      else if (value && typeof value === 'object') walk(value);
    }
  }
  walk(ast);
  assert.ok(classSource, 'actual browser SlotRegistry class must be found');
  // Resolve immutable empty-list constants from the target AST, not minifier
  // names. No registry method or target source text is replaced/normalized.
  const Registry = vm.runInNewContext(`(${classSource})`, { ...staticEmptyLists, queueMicrotask });
  const registry = new Registry();
  registry.register({ name: 'root', children: {
    'conversation.chat.node': { kind: 'keyed', scope: 'session' },
    'conversation.chat.reasoning.body': { kind: 'single', scope: 'session' },
  } }, () => null);
  const officialUser = () => 'official-user';
  const officialSteering = () => 'official-steering';
  registry.register({ name: 'conversation.chat.node', key: 'user', children: { 'conversation.chat.user.before': { kind: 'chain', scope: 'session' } } }, officialUser);
  registry.register({ name: 'conversation.chat.node', key: 'steering' }, officialSteering);
  registry.register({ name: 'conversation.chat.reasoning.body', priority: 100 }, () => 'official-reasoning');
  return { registry, officialUser, officialSteering };
}

test('actual target native user, admitted/pending steering and echo share the exact coordinated bubble token', sdkOptions, async () => {
  const assets = join(resolve(sdk), 'node_modules/@deepseek-ai/dsh-web-frontend/dist/assets');
  const css = (await Promise.all((await readdir(assets)).filter(name => name.endsWith('.css')).map(name => readFile(join(assets, name), 'utf8')))).join('\n');
  const nativeRules = [...css.matchAll(/[^{}]+\{([^{}]*background:var\(--dsw-specific-bubble\)[^{}]*)\}/g)].map(match => match[1]);
  assert.ok(nativeRules.some(rule => rule.includes('color:var(--dsw-alias-label-primary)')));
  const chat = await readFile(join(resolve(sdk), 'node_modules/@deepseek-ai/dsh-client-ui-chat/lib/client.js'), 'utf8');
  for (const name of ['PendingSteeringBubble', 'PendingSubmissionBubble', 'UserMessageNodeView']) {
    const start = chat.indexOf(`function ${name}(`);
    assert.ok(start >= 0, name);
    assert.match(chat.slice(start, start + 900), /jsx\)\(UserStyleBubble/);
  }
  const bubble = chat.slice(chat.indexOf('function UserStyleBubble('), chat.indexOf('function PendingSteeringBubble('));
  assert.match(bubble, /renderFactorySlot\(["'`]conversation\.chat\.user\.content["'`]/);
  const content = chat.slice(chat.indexOf('function UserContent('), chat.indexOf('function UserContent(') + 7000);
  assert.ok(content.includes('.UserMessageBubble'));
});

test('actual native plus button consumes selector fill and keeps menu, hover and disabled behavior', sdkOptions, async () => {
  const source = await readFile(join(resolve(sdk), 'node_modules/@deepseek-ai/dsh-client-ui-conversation/lib/client.js'), 'utf8');
  const require = createRequire(join(resolve(sdk), 'package.json'));
  const { parse } = require('acorn');
  const ast = parse(source, { ecmaVersion: 'latest', sourceType: 'module' });
  let mapping;
  const styles = [];
  function walk(node) {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'VariableDeclarator') {
      if (node.id?.name === 'InputBar_module_css_default') mapping = node.init;
      if (node.id?.name?.startsWith('css')) {
        if (typeof node.init?.value === 'string') styles.push(node.init.value);
        else if (node.init?.type === 'TemplateLiteral' && node.init.expressions.length === 0) styles.push(node.init.quasis[0].value.cooked);
      }
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(walk);
      else if (value && typeof value === 'object') walk(value);
    }
  }
  walk(ast);
  const addValue = mapping?.properties.find(property => (property.key.name ?? property.key.value) === 'add')?.value;
  const addClass = addValue?.value ?? addValue?.quasis?.[0]?.value?.cooked;
  assert.ok(addClass, 'resolve native add class from its own audited mapping');
  const css = styles.find(text => text.includes(`.${addClass}{`));
  assert.ok(css);
  const start = css.indexOf(`.${addClass}{`);
  const rule = css.slice(start, css.indexOf('}', start));
  assert.match(rule, /background:var\(--dsw-specific-selector\)/);
  assert.match(rule, /color:var\(--dsw-alias-label-primary\)/);
  assert.ok(css.includes(`.${addClass}:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover-solid)`));
  assert.ok(css.includes(`.${addClass}:disabled{opacity:.5;cursor:default}`));
  const buttonOffset = /className:\s*InputBar_module_css_default\.add/.exec(source)?.index;
  assert.notEqual(buttonOffset, undefined);
  const button = source.slice(buttonOffset, buttonOffset + 700);
  assert.match(button, /onClick:\s*onToggleCommandMenu/);
  assert.match(button, /disabled:\s*locked\s*\|\|\s*toggleCommandMenu\s*===\s*void 0/);
});

test('actual target SlotRegistry reproduces the rejected 0.2.5 duplicate child declaration', sdkOptions, async () => {
  const { registry } = await actualRegistry();
  assert.throws(() => registry.register({ name: 'conversation.chat.node', key: 'user', priority: -31, children: { 'conversation.chat.user.before': { kind: 'chain', scope: 'session' } } }, () => null), /conversation\.chat\.user\.before.*already declared/);
  assert.equal(registry.entriesOfSlot('conversation.chat.node').length, 2);
});

test('generated client activates real Cordis effects and actual SlotRegistry without stealing official seats; unload releases theme/style/reasoning', sdkOptions, async () => {
  const { registry, officialUser, officialSteering } = await actualRegistry();
  const { Context, Service } = await import(pathToFileURL(join(resolve(sdk), 'node_modules/@deepseek-ai/cordis/lib/index.js')));
  let registration, appended = 0, removed = 0, paletteInstalled = 0, paletteDisposed = 0;
  const document = { createElement: () => ({ dataset: {}, remove() { removed++; } }), head: { appendChild() { appended++; } } };
  vm.runInNewContext(await readFile(new URL('../lib/client.js', import.meta.url), 'utf8'), { window: { __ModuleLoader__: { load: value => { registration = value; } } }, document });
  const plugin = registration.factory(name => { assert.equal(name, 'react'); return React; });
  const ctx = new Context();
  class Slots extends Service {
    constructor(owner) { super(owner, 'slots'); }
    inject(_owner, callback) { return this.ctx.effect(callback); }
    register(options, view) { return registry.register(options, view); }
  }
  await ctx.plugin(Slots);
  ctx.provide('theme', { overrideTokens(_source, tokens) { assert.equal(Object.keys(tokens).length, 40); paletteInstalled++; return () => { paletteDisposed++; }; } });
  let fiber;
  try {
    fiber = ctx.plugin(plugin); await fiber.await();
    assert.equal(fiber.state, 2);
    assert.equal(paletteInstalled, 1); assert.equal(appended, 1);
    const nodes = registry.entriesOfSlot('conversation.chat.node');
    assert.equal(nodes.length, 2);
    assert.equal(nodes.find(node => node.options.key === 'user').component, officialUser);
    assert.equal(nodes.find(node => node.options.key === 'steering').component, officialSteering);
    assert.equal(registry.entriesOfSlot('conversation.chat.reasoning.body')[0].options.priority, 29);
    await fiber.dispose(); while (fiber.inertia) await fiber.inertia;
    assert.equal(paletteDisposed, 1); assert.equal(removed, 1);
    assert.equal(registry.entriesOfSlot('conversation.chat.reasoning.body')[0].options.priority, 100);
    assert.equal(registry.spec('conversation.chat.user.before').kind, 'chain');
    assert.equal(registry.entriesOfSlot('conversation.chat.node').length, 2);
  } finally { await ctx.fiber.dispose(); }
});
