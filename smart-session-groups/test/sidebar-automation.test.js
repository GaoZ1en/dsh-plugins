import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { setImmediate } from 'node:timers/promises';
import vm from 'node:vm';
import * as Cordis from '@deepseek-ai/cordis';
import * as React from 'react';
import * as jsx from 'react/jsx-runtime';
import { renderToStaticMarkup } from 'react-dom/server';
import { installSmartSidebarAddon } from '../src/client-addon.js';
import { captureStaticEmptyList } from './target-sdk.js';

// Headless contract, not a browser or visual test. Read the installed ASAR in place:
// DSH_AUTOMATION_DIR="$DSH_PROFILE_DIR/node_modules/@michengai/dsh-automation" \
//   ELECTRON_RUN_AS_NODE=1 "$DSH_NODE_EXECUTABLE" --test test/sidebar-automation.test.js
const { DSH_INSTALL_DIR: install, DSH_AUTOMATION_DIR: automationDir } = process.env;
const options = {
  skip: !automationDir ? 'Set DSH_AUTOMATION_DIR to opt into the installed Automation 1.0.27 contract' : false,
  timeout: 5000,
};
const slot = 'sidebar.workspaces';
const child = 'sidebar.session.row.leading';
const alias = 'koishi.smartGroups.' + child;
const spec = kind => ({ kind, scope: 'root' });

function pinned(path, hash) {
  const text = readFileSync(path, 'utf8');
  assert.equal(createHash('sha256').update(text).digest('hex'), hash, `Unaudited artifact: ${path}`);
  return text;
}

function loadBundle(source, id, modules, { window = {}, ...globals } = {}) {
  let registration;
  vm.runInNewContext(source, {
    ...globals, console, Event, URL, queueMicrotask,
    window: Object.assign(window, { __ModuleLoader__: { load(value) { registration = value; } } }),
  }, { filename: id });
  assert.equal(registration?.id, id);
  return registration.factory(name => {
    assert.ok(Object.hasOwn(modules, name), `Missing bundle dependency: ${name}`);
    return modules[name];
  });
}

let artifacts;
function installedArtifacts() {
  if (artifacts) return artifacts;
  assert.ok(process.versions.electron && install, 'Use the installed Electron as Node with DSH_INSTALL_DIR set');
  const sdk = resolve(install, '../../..');
  const dsh = JSON.parse(readFileSync(join(install, 'package.json'), 'utf8'));
  assert.equal(dsh.name, '@deepseek-ai/dsh');
  assert.equal(dsh.version, '0.2.2-rc.5');
  const automation = JSON.parse(readFileSync(join(automationDir, 'package.json'), 'utf8'));
  assert.equal(automation.name, '@michengai/dsh-automation');
  assert.equal(automation.version, '1.0.27');
  const bundle = (...parts) => join(sdk, 'node_modules/@deepseek-ai', ...parts);
  const frontend = pinned(bundle('dsh-web-frontend/dist/assets/index-Ciz7DZxv.js'),
    '65411dabad4de33466b12643cf30376d3d41ea1b7ce10ce329e97c89992d308b');
  const { parse } = createRequire(join(sdk, 'package.json'))('acorn');
  const ast = parse(frontend, { ecmaVersion: 'latest', sourceType: 'module' });
  const declarations = new Map(), exports = new Map(), constants = {};
  function visit(node) {
    if (!node || typeof node !== 'object') return;
    captureStaticEmptyList(node, constants);
    if (node.type === 'FunctionDeclaration' || node.type === 'ClassDeclaration') declarations.set(node.id.name, node);
    if (node.type === 'VariableDeclarator' && node.init?.type === 'ClassExpression') declarations.set(node.id.name, node.init);
    if (node.type === 'Property' && node.value?.type === 'Identifier') {
      const name = node.key?.name ?? node.key?.value;
      if (['SlotCore', 'SlotOwnershipError', 'StaleAuthorizationError', 'standardHookPropName'].includes(name)) {
        assert.ok(!exports.has(name), `Ambiguous inline export: ${name}`);
        exports.set(name, node.value.name);
      }
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(visit);
      else if (value && typeof value === 'object') visit(value);
    }
  }
  visit(ast);
  assert.equal(exports.size, 4, 'inline slot exports');
  const uiSlots = Object.fromEntries([...exports].map(([name, identifier]) => {
    const node = declarations.get(identifier);
    assert.ok(node, `Missing inline ${name} declaration`);
    return [name, vm.runInNewContext(`(${frontend.slice(node.start, node.end)})`, { ...constants, queueMicrotask })];
  }));
  // Only add the server snapshot argument; keep the installed ledger, renderer,
  // authorization guard and Automation sidebar code unmodified.
  const serverReact = { ...React, useSyncExternalStore: (sub, get, getServer = get) => React.useSyncExternalStore(sub, get, getServer) };
  const automationSource = pinned(join(automationDir, 'lib/client.js'),
    'a60452be9e58abb641bde42a4beafabab2a4050080c8951278a222e4757790bc');
  // Only artwork and tab headers are stubbed; Automation still selects and
  // renders its actual tab bodies, with the installed registry's bound slot.
  const primitives = { SegmentedTabs: () => null };
  for (const [, name] of automationSource.matchAll(/"(Icon\w+)"/g)) primitives[name] = () => null;
  const modules = {
    react: serverReact, 'react/jsx-runtime': jsx, 'react-dom': {}, 'react-dom/client': {},
    '@deepseek-ai/cordis': Cordis, '@deepseek-ai/dsh-client-ui-slots': uiSlots,
    '@deepseek-ai/dsh-client-ui-primitives': primitives,
  };
  const renderer = loadBundle(pinned(bundle('dsh-client-ui-renderer/lib/client.js'),
    '6facb89754f0d21af91491a32646be87ff1b4a25891e44cce1732b02b0fe123b'),
    '@deepseek-ai/dsh-client-ui-renderer', modules);
  artifacts = { renderer, automationSource, modules };
  return artifacts;
}

function setup() {
  const { renderer, automationSource, modules } = installedArtifacts();
  const ctx = new Cordis.Context();
  renderer.apply(ctx);
  const slots = ctx.get('slots');
  const source = value => ({ getSnapshot: () => value, subscribe: () => () => {} });
  const label = () => key => key;
  slots.installScope('session', { current: source({ key: undefined }), resolve: () => undefined });
  slots.installLocale({ ...source({ revision: 0 }), bind: label });
  slots.register({ name: 'root', children: { [slot]: spec('single') } },
    ({ renderSlot }) => renderSlot(slot, { wide: true }));
  const actions = { identity: Symbol('native store actions') };
  let scheduledActions;
  // Surrogate UI with the official slot name/locale, store and child shape.
  // Neither UI hooks nor a browser DOM are emulated.
  function WorkspaceBrowser({ renderSlot, smartGroupsApi, actions: paneActions }) {
    assert.equal(smartGroupsApi, undefined);
    if (paneActions !== actions) scheduledActions = paneActions;
    return React.createElement('aside', { 'data-native': paneActions === actions ? 'tasks' : 'scheduled' }, renderSlot(child, {}));
  }
  function SmartSidebar({ renderSlot, smartGroupsApi, actions: paneActions }) {
    assert.equal(smartGroupsApi, api);
    assert.equal(paneActions, actions, 'Tasks keeps the native workspace store actions');
    return React.createElement('aside', { 'data-smart': true }, renderSlot(child, {}));
  }
  function api() { assert.fail('No product RPC in a slot registration test'); }
  const workspace = { identity: Symbol('native workspace service') };
  ctx.provide('uiWorkspace', workspace);
  const store = { scope: 'root', create: () => ({ ...source({}), actions }) };
  slots.register({ name: slot, locale: 'workspace', store, children: { [child]: spec('list') } }, WorkspaceBrowser);
  const native = slots.entries(slot)[0];
  const registerChild = id => slots.register({ name: child, id }, () => React.createElement('b', { 'data-child': id }));
  registerChild('original');
  const storage = new Map();
  const window = Object.assign(new EventTarget(), {
    localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) },
    setInterval() { assert.fail('The sidebar tab registry should be found without polling'); },
    clearInterval() { assert.fail('No interval should be running'); },
  });
  const automation = loadBundle(automationSource, '@michengai/dsh-automation', modules, {
    window,
    // The installed client fetches these preferences at apply; no real requests.
    async fetch(path) {
      assert.match(path, /^\/api\/michengai\/dsh-automation\/(sidebar-entry|official-schedule|task-tree-sessions)$/);
      return { ok: true, async json() { return {}; } };
    },
  });
  async function startAutomation() {
    const skipEffects = new Set(['dsh-automation: styles', 'dsh-automation: settings icon', 'dsh-automation: session sync']);
    return ctx.plugin({ name: 'fixture-automation', apply(scope) {
      automation.apply({
        slots: scope.slots, locale: { bind: label, register: () => () => {} },
        connection: { rpc: { call() { assert.fail('No runtime RPC in this contract'); } } },
        effect: (run, kind) => skipEffects.has(kind) ? undefined : scope.effect(run, kind),
      });
    } });
  }
  return {
    ctx, slots, workspace, native, WorkspaceBrowser, registerChild, startAutomation,
    setScheduledGroupBy: mode => scheduledActions.setGroupBy(mode),
    startGrouping: () => installSmartSidebarAddon(ctx, React, SmartSidebar, api),
    render(tab = 'tasks') {
      storage.set('dsh-native-sidebar.tab', tab);
      return renderToStaticMarkup(slots.renderSlot('root', {}));
    },
  };
}

const settle = () => setImmediate(); // drains ledger notifications and Automation's window event
function winner(fixture) { return fixture.slots.entriesOfSlot(slot)[0]; }
function assertWrapped(entry, original) {
  const wrapped = entry.component;
  assert.equal(wrapped.__dshNativeTabOwner, 'automation');
  assert.equal(wrapped.__dshAutomationWrapped, true);
  assert.equal(wrapped.__dshNativeTabOriginal, original);
  assert.equal(wrapped.__dshAutomationOriginal, original);
  assert.equal(original.__dshAutomationWrapped, undefined, 'no double wrapper');
}

for (const automationFirst of [true, false]) {
  test(`${automationFirst ? 'Automation' : 'Grouping'} first: exact installed wrapper follows the winning sidebar occurrence`, options, async () => {
    const f = setup();
    let automation, stopGrouping;
    try {
      if (automationFirst) {
        automation = await f.startAutomation(); await settle();
        assert.equal(winner(f), f.native);
        assertWrapped(f.native, f.WorkspaceBrowser);
        stopGrouping = f.startGrouping();
      } else {
        stopGrouping = f.startGrouping(); await settle();
        assert.notEqual(winner(f), f.native);
        assert.match(f.render(), /data-smart.*data-child="original"/s);
        automation = await f.startAutomation();
      }
      await settle();
      const assertBoth = () => {
        const selected = winner(f);
        assert.notEqual(selected, f.native);
        assert.ok(f.slots.entries(slot).includes(f.native), 'official occurrence was never removed');
        assert.equal(f.slots.entries(slot).length, 2);
        assert.equal(f.native.component, f.WorkspaceBrowser, 'Automation restores the original occurrence');
        assert.equal(f.ctx.get('uiWorkspace'), f.workspace);
        assert.equal(selected.children[child], undefined);
        assert.equal(selected.children[alias], f.native.children[child]);
        const original = selected.component.__dshNativeTabOriginal;
        assert.equal(original?.name, 'AuthorizedSidebarOccurrence');
        assertWrapped(selected, original);
        return selected;
      };
      const beforeRefresh = assertBoth();
      assert.match(f.render(), /data-smart.*data-child="original"/s);
      for (const mode of ['task', 'workspace', 'flat']) {
        if (mode !== 'task') f.setScheduledGroupBy(mode);
        const scheduled = f.render('schedule');
        assert.ok(scheduled.includes(`data-mode="${mode}"`));
        assert.match(scheduled, /data-native="scheduled".*data-child="original"/s);
        assert.doesNotMatch(scheduled, /data-smart/);
      }
      const stopLate = f.registerChild('late');
      await settle();
      const afterRefresh = assertBoth();
      assert.notEqual(afterRefresh, beforeRefresh, 'Automation follows the refreshed alias, not the stale object');
      assert.equal(beforeRefresh.component.__dshAutomationWrapped, undefined, 'superseded alias was restored');
      assert.match(f.render(), /data-smart.*data-child="late"/s);
      stopLate(); await settle();
      assertBoth();
      assert.doesNotMatch(f.render(), /data-child="late"/);

      if (automationFirst) {
        stopGrouping(); await settle();
        assert.equal(winner(f), f.native);
        assert.equal(f.slots.entries(slot).length, 1);
        assert.equal(f.slots.entries(alias).length, 0);
        assertWrapped(f.native, f.WorkspaceBrowser);
        assert.match(f.render(), /data-native.*data-child="original"/s);
        await automation.dispose(); await settle();
      } else {
        const previousAlias = winner(f);
        await automation.dispose(); await settle();
        assert.equal(previousAlias.component.__dshAutomationWrapped, undefined);
        const aliasEntry = winner(f);
        assert.notEqual(aliasEntry, f.native);
        assert.equal(aliasEntry.component.name, 'AuthorizedSidebarOccurrence');
        assert.equal(aliasEntry.component.__dshAutomationWrapped, undefined);
        assert.equal(f.native.component, f.WorkspaceBrowser);
        assert.match(f.render(), /data-smart.*data-child="original"/s);
        stopGrouping(); await settle();
      }
      assert.equal(winner(f), f.native);
      assert.equal(f.native.component, f.WorkspaceBrowser);
      assert.equal(f.slots.entries(alias).length, 0);
      assert.match(f.render(), /data-native.*data-child="original"/s);
    } finally {
      stopGrouping?.();
      await f.ctx.fiber.dispose();
      await settle();
    }
  });
}
