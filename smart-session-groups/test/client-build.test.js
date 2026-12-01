import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import { parse } from 'acorn';
import { resolve } from 'node:path';
import vm from 'node:vm';
import * as React from 'react';
import * as jsx from 'react/jsx-runtime';
import { targetSDK, sdkFile, captureStaticEmptyList } from './target-sdk.js';
import { deriveClient, readUpstream, replaceOnce, sha256, UPSTREAM_SHA256, PUBLIC_CSS_MODULES } from '../scripts/build-client.mjs';

const root = new URL('../', import.meta.url);
const upstream = await readUpstream();
const runtime = await readFile(new URL('src/client-runtime.js', root), 'utf8');
const ui = await readFile(new URL('src/client-ui.js', root), 'utf8');
const addon = await readFile(new URL('src/client-addon.js', root), 'utf8');
const derivative = deriveClient(upstream, runtime, ui, addon);
const built = await readFile(new URL('lib/client.js', root), 'utf8');

test('public npm baseline, generated output and exact marker transforms are deterministic and reversible', () => {
  assert.equal(sha256(upstream), UPSTREAM_SHA256);
  assert.equal(built, derivative.code);
  assert.equal(deriveClient(upstream, runtime, ui, addon).code, built);
  let restored = built;
  for (const edit of [...derivative.edits].reverse()) restored = replaceOnce(restored, edit.after, edit.before, edit.label);
  assert.equal(restored, upstream, 'every original byte outside explicitly recorded edits survives');
  assert.throws(() => deriveClient(upstream + '\n', runtime, ui, addon), /SHA256 mismatch/);
  assert.throws(() => replaceOnce('one one', 'one', 'two', 'ambiguous'), /exactly one/);
  assert.throws(() => replaceOnce('one', 'two', 'three', 'missing'), /exactly one/);
});

test('only baseline require dependencies remain; original native picker, services, menus and shortcuts are intact', () => {
  const dependencies = value => [...value.matchAll(/require\("([^"]+)"\)/g)].map(match => match[1]);
  assert.deepEqual(dependencies(built), dependencies(upstream));
  assert.match(built, /id: "@koishi\/dsh-smart-session-groups"/);
  for (const [start, end] of [
    ['function WorkspacePickFlow(', 'function WorkspacePicker('],
    ['var UiWorkspaceService =', '\t\t//#endregion'],
    ['function installWorkspaceShortcuts(', '\t\t//#endregion'],
    ['function registerSessionMenus(', '\t\t//#endregion'],
    ['function SessionNodeItem(', '\t\t//#endregion']
  ]) {
    const offset = upstream.indexOf(start), finish = upstream.indexOf(end, offset + start.length);
    assert.ok(offset >= 0 && finish > offset, start);
    assert.ok(built.includes(upstream.slice(offset, finish)), `${start} must survive verbatim`);
  }
  assert.equal((built.match(/"sidebar.workspaces.directoryFlow": \{/g) || []).length, 1);
  assert.equal((built.match(/"conversation.hero.workspace.directoryFlow": \{/g) || []).length, 1);
  assert.equal((built.match(/"sidebar.session.row.trailing": \{/g) || []).length, 1);
  assert.match(built, /createSmartGroupsComponents\(react, WorkspaceBrowser, _deepseek_ai_dsh_client_ui_primitives\)/);
  assert.ok(!ui.includes('directoryPicker'));
  assert.ok(!ui.includes('slots.register'));
});

// Read-only optional target integration. Pin the exact audited frontend asset;
// this is not an emulation of SlotCore or a test against an old .upstream copy.
const sdk = process.env.DSH_SDK_ROOT ? resolve(process.env.DSH_SDK_ROOT) : undefined;
const target = await targetSDK(sdk);
const asset = target.path;
let hasSDK = true;
try { await access(asset); } catch { hasSDK = false; }
const targetOptions = { skip: !hasSDK && 'Set DSH_SDK_ROOT to an audited DSH runtime to run real SlotRegistry tests' };

function loadBundle(source, modules, globals = {}) {
  let registration;
  vm.runInNewContext(source, { window: { __ModuleLoader__: { load(value) { registration = value; } } }, AbortController, AbortSignal, console, queueMicrotask, setTimeout, clearTimeout, ...globals });
  assert.ok(registration);
  return registration.factory(name => {
    assert.ok(Object.hasOwn(modules, name), `Unresolved client dependency: ${name}`);
    return modules[name];
  });
}

async function loadTargetRegistry() {
  const source = await readFile(asset, 'utf8');
  assert.equal(sha256(source), target.hash);
  const ast = parse(source, { ecmaVersion: 'latest', sourceType: 'module' });
  let coreSource, hookName;
  const constants = {};
  const functions = new Map();
  function visit(node) {
    if (node && typeof node === 'object') captureStaticEmptyList(node, constants);
    if (node?.type === 'FunctionDeclaration') functions.set(node.id.name, source.slice(node.start, node.end));
    if (node?.type === 'Property' && (node.key?.name ?? node.key?.value) === 'standardHookPropName') hookName = node.value?.body?.name ?? node.value?.name;
    if (!node || typeof node !== 'object') return;
    if (node.type === 'ClassExpression' || node.type === 'ClassDeclaration') {
      const names = node.body.body.map(item => item.key?.name);
      if (['register', 'entriesOfSlot', 'specDynamic'].every(name => names.includes(name))) coreSource = source.slice(node.start, node.end);
    }
    for (const child of Object.values(node)) if (Array.isArray(child)) child.forEach(visit); else if (typeof child === 'object') visit(child);
  }
  visit(ast); assert.ok(coreSource);
  const SlotCore = vm.runInNewContext(`(${coreSource})`, { ...constants, queueMicrotask });
  assert.ok(functions.has(hookName), 'actual standardHookPropName export');
  const standardHookPropName = vm.runInNewContext(`(${functions.get(hookName)})`);
  // Service wiring is a fixture; every SlotRegistry and SlotCore method is target code.
  class Service { constructor(ctx, name) { this.ctx = ctx; ctx[name] = this; } }
  const renderer = await readFile(sdkFile(sdk, 'dsh-client-ui-renderer', 'lib/client.js'), 'utf8');
  if (target.rendererHash) assert.equal(sha256(renderer), target.rendererHash);
  const { SlotRegistry } = loadBundle(renderer, { react: React, 'react/jsx-runtime': jsx, 'react-dom': {}, 'react-dom/client': {}, '@deepseek-ai/cordis': { Service }, '@deepseek-ai/dsh-client-ui-slots': { SlotCore, standardHookPropName } });
  const disposers = [];
  const ctx = {
    emit() {}, on() { return () => {}; }, get(name) { return this[name]; },
    effect(callback) {
      const result = callback();
      const stack = typeof result === 'function' ? [result] : result?.[Symbol.iterator] ? [...result] : [];
      let done = false;
      const dispose = () => { if (done) return; done = true; for (const fn of stack.reverse()) fn?.(); };
      disposers.push(dispose); return dispose;
    }
  };
  const registry = new SlotRegistry(ctx);
  registry.register({ name: 'root', children: {
    'sidebar.workspaces': { kind: 'single', scope: 'root' },
    'conversation.hero.workspace': { kind: 'single', scope: 'root' },
    'contextMenu.content': { kind: 'keyed', scope: 'root' },
    'contextMenu.icon': { kind: 'keyed', scope: 'root' },
    'shell.overlay': { kind: 'list', scope: 'root' },
    'settings.section': { kind: 'list', scope: 'root' }
  } }, () => null);
  return { registry, ctx, Service, disposers, dispose: () => { for (const fn of [...disposers].reverse()) fn(); } };
}

function store(value) { return { getSnapshot: () => value, set(next) { value = next; }, subscribe: () => () => {} }; }
function workspaceFixture(ctx) {
  const commands = [], menus = [], menuEntries = [];
  ctx.sessions = { list: store({ phase: 'loading', byId: {}, ids: [] }) };
  ctx.workspaces = { list: store({ phase: 'loading', items: [], archivedSessionIds: [], pinnedSessionIds: [] }) };
  ctx.locale = { bind: () => key => key, register: () => () => {} };
  ctx.remote = { directoryPicker: {} };
  ctx.layout = { panelInfo: store({ activePanelId: null }) };
  ctx.remoteAccess = { source: () => store(true) };
  ctx.shortcuts = { register(spec) { commands.push(spec.id); return () => {}; }, catalog: store([]) };
  ctx.contextMenus = { register(spec) { menus.push(spec.id); menuEntries.push(spec); return () => {}; }, active: store(null) };
  ctx.connection = { rpc: { call() { throw new Error('No network calls during registration'); } } };
  return { commands, menus, menuEntries };
}

function loadWorkspace(Service, code = built, globals) {
  return loadBundle(code, { react: React, 'react/jsx-runtime': jsx, '@deepseek-ai/cordis': { Service }, '@deepseek-ai/dsh-client-ui-primitives': {},
    '@deepseek-ai/dsh-client-store': {
      createSnapshotStore: store,
      defineStore(spec) { return { create() { const state = store(spec.init()); return { ...state, actions: Object.fromEntries(Object.entries(spec.actions).map(([name, fn]) => [name, (...args) => fn(state.getSnapshot(), ...args)])) }; } }; }
    }
  }, globals);
}

test('addon emits matching CSS classes and its own style tags even when native tags are already loaded', () => {
  const styles = new Map();
  const document = {
    querySelector(selector) { return styles.get(selector) ?? null; },
    createElement(tag) { assert.equal(tag, 'style'); return { dataset: {} }; },
    head: { appendChild(style) {
      const { plugin, pluginCss } = style.dataset;
      assert.equal(plugin, pluginCss.slice(0, pluginCss.lastIndexOf('/')));
      styles.set(`style[data-plugin-css=${JSON.stringify(pluginCss)}]`, style.textContent);
    } }
  };
  const nativeKeys = PUBLIC_CSS_MODULES.map(([file]) => `style[data-plugin-css="@deepseek-ai/dsh-client-ui-workspace/${file.split('/').at(-1)}.module.css"]`);
  class Service {}
  loadWorkspace(Service, upstream, { document });
  const originals = nativeKeys.map(key => styles.get(key));
  assert.equal(styles.size, nativeKeys.length);
  loadWorkspace(Service, built, { document });
  assert.equal(styles.size, nativeKeys.length * 2);
  for (let i = 0; i < PUBLIC_CSS_MODULES.length; i++) {
    const [, nativeClass, addonClass] = PUBLIC_CSS_MODULES[i];
    const key = nativeKeys[i];
    const applied = styles.get(key.replace('@deepseek-ai/dsh-client-ui-workspace', '@koishi/dsh-smart-session-groups'));
    assert.equal(styles.get(key), originals[i]);
    assert.notEqual(applied, originals[i]);
    assert.equal(applied, originals[i].replaceAll(nativeClass, addonClass));
    const region = built.match(new RegExp(`var \\w+_module_css_default = \\{[^}]*"${addonClass}[^}]*\\}`, 'g'));
    assert.equal(region?.length, 1);
    for (const [className] of region[0].matchAll(new RegExp(`${addonClass}[\\w-]+`, 'g'))) {
      assert.ok(applied.includes(`.${className}`) || applied.includes(`@keyframes ${className}`), className);
    }
  }
  assert.match(ui, /\.dsh-sg-native \.dshSgRows_sessionRow\{padding-inline-start:/);
  loadWorkspace(Service, built, { document });
  assert.equal(styles.size, nativeKeys.length * 2);
});

test('actual target ledger keeps native provider and declarations while adding authorized sidebar aliases', targetOptions, async () => {
  const { registry, ctx, Service, disposers, dispose } = await loadTargetRegistry();
  const { commands, menus, menuEntries } = workspaceFixture(ctx);
  let picked = 0, listed = 0;
  ctx.remote.directoryPicker = {
    async pick() { picked++; return { ok: true, value: '/native/picked' }; },
    async list() { listed++; throw new Error('Native picker must not list'); }
  };
  const native = loadWorkspace(Service, upstream);
  native.apply(ctx);
  const nativeService = ctx.uiWorkspace;
  const nativeEntry = registry.entries('sidebar.workspaces')[0];
  const directoryFlow = () => 'native picker';
  registry.register({ name: 'sidebar.workspaces.directoryFlow' }, directoryFlow);
  registry.register({ name: 'conversation.hero.workspace.directoryFlow' }, directoryFlow);
  registry.register({ name: 'sidebar.session.row.trailing', id: 'external-native-status' }, () => 'status');
  const beforeAddon = disposers.length;
  const plugin = loadWorkspace(Service);
  assert.ok(plugin.inject.includes('uiWorkspace'));
  plugin.apply(ctx);
  assert.equal(ctx.uiWorkspace, nativeService);
  assert.equal(registry.entries('sidebar.workspaces').length, 2);
  const settingsEntry = registry.entries('settings.section')[0];
  assert.equal(registry.entries('settings.section').length, 1);
  assert.equal(settingsEntry.component.name, 'SmartGroupsSettings');
  assert.equal(settingsEntry.options.label(), '会话分组');
  assert.equal(typeof settingsEntry.inject().smartGroupsApi, 'function');
  assert.ok(menus.includes('workspace.koishi-smart-groups'));
  ctx.workspaces.list.set({phase:'ready',items:[{workspaceId:'w',sessionIds:[]}],archivedSessionIds:[],pinnedSessionIds:[]});
  menuEntries.find(entry=>entry.id==='workspace.koishi-smart-groups').resolve({workspaceId:'w'})[0].run();
  assert.equal(nativeEntry.store.create().getSnapshot().groupExpansion.w,true,'collapsed workspace uses the actual native view action');
  const received=[];const stopAction=settingsEntry.inject().smartGroupsApi.subscribeAction(value=>received.push(value),'w');
  await Promise.resolve();assert.equal(received[0].command,'manage');stopAction();
  const shadow = registry.entriesOfSlot('sidebar.workspaces')[0];
  assert.notEqual(shadow, nativeEntry);
  assert.equal(shadow.store, nativeEntry.store);
  assert.ok(!Object.hasOwn(shadow.children, 'sidebar.workspaces.directoryFlow'));
  assert.ok(Object.hasOwn(shadow.children, 'koishi.smartGroups.sidebar.workspaces.directoryFlow'));
  assert.equal(registry.entries('koishi.smartGroups.sidebar.workspaces.directoryFlow').length, 1);
  assert.equal(registry.entries('koishi.smartGroups.sidebar.session.row.trailing').length, 1);
  assert.equal(registry.entries('sidebar.workspaces.directoryFlow')[0].component, directoryFlow);
  assert.equal(registry.entries('conversation.hero.workspace.directoryFlow')[0].component, directoryFlow);
  assert.equal(registry.entries('sidebar.workspaces.session.row.action').length, 2);
  assert.equal(registry.entries('sidebar.session.row.trailing').length, 1);
  assert.equal(registry.entries('shell.overlay').length, 3);
  assert.ok(commands.includes('workspace.add')); assert.ok(commands.includes('session.fork'));
  for (const id of ['workspace.rename', 'workspace.delete', 'session.pin', 'session.rename', 'session.archive', 'session.fork', 'session.id']) assert.ok(menus.includes(id), id);
  assert.equal(typeof ctx.uiWorkspace.connectWorkspace, 'function');
  assert.equal(typeof ctx.uiWorkspace.listDirectory, 'function');
  assert.equal(await ctx.uiWorkspace.pickDirectory(), '/native/picked');
  assert.equal(picked, 1); assert.equal(listed, 0);
  assert.throws(() => registry.register({ name: 'sidebar.workspaces', priority: -200, children: { 'sidebar.workspaces.directoryFlow': { kind: 'single', scope: 'root' } } }, () => null), /already declared/);
  for (const release of disposers.slice(beforeAddon).reverse()) release();
  assert.equal(ctx.uiWorkspace, nativeService);
  assert.equal(registry.entriesOfSlot('sidebar.workspaces')[0], nativeEntry);
  assert.equal(registry.entries('sidebar.workspaces.directoryFlow')[0].component, directoryFlow);
  assert.equal(registry.entries('koishi.smartGroups.sidebar.workspaces.directoryFlow').length, 0);
  assert.equal(registry.entries('settings.section').length, 0);
  dispose();
  assert.equal(registry.entries('sidebar.workspaces').length, 0);
});
