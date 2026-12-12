import test from 'node:test';
import assert from 'node:assert/strict';
import { installTabShortcuts, installTabSwitchShortcuts, installTabKeyboard, installQuickOpenShortcut } from '../src/shortcuts.mjs';

import { activateDenClient, denClientLifetime } from '../../../src/den-client-lifetime.mjs';

const KEY = 'koishi.tab.shortcuts.v1';
const clone = (value) => JSON.parse(JSON.stringify(value));
const binding = (code, modifiers = ['meta']) => ({ code, modifiers });
const normalized = (value) => value === null ? null : { ...value, modifiers: value.modifiers.map((item) => item === 'primary' ? 'meta' : item).sort() };
const overlaps = (left, right) => left && right && JSON.stringify(normalized(left).modifiers) === JSON.stringify(normalized(right).modifiers)
  && [left.code, left.secondCode].filter(Boolean).some((code) => [right.code, right.secondCode].includes(code));
function setup(overrides = {}, options = {}) {
  const values = new Map();
  const errors = [];
  const calls = [];
  const listeners = new Set();
  const commands = new Map([
    ['session.new', { defaults: { 'desktop:macos': binding('KeyN') } }],
    ['page.close', { defaults: { 'desktop:macos': binding('KeyW') } }],
    ['other.keep', { defaults: { 'desktop:macos': binding('KeyK') } }],
  ]);
  let revision = 1;
  let snapshot = { revision: 'r1', sequence: 1, status: options.loading ? 'loading' : 'ready',
    document: { schemaVersion: 2, profiles: { 'desktop:macos': clone(overrides), 'web:macos': { 'other.keep': binding('KeyP', ['meta', 'alt']) } } }, error: null, usingDefaults: false };
  const publish = () => { snapshot.revision = `r${++revision}`; snapshot.sequence++; for (const listener of [...listeners]) listener(); };
  const rows = () => [...commands].map(([id, command]) => {
    const profile = snapshot.document.profiles['desktop:macos'];
    const modified = Object.hasOwn(profile, id);
    const value = modified ? profile[id] : command.defaults['desktop:macos'] ?? null;
    return { id, binding: normalized(value), modified, issue: null, conflicts: [] };
  });
  const s = {
    runtime: options.runtime ?? 'desktop', platform: options.platform ?? 'macos',
    config: { getSnapshot: () => clone(snapshot), subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener); } },
    catalog: { getSnapshot: rows }, fixedCatalog: { getSnapshot: () => options.fixed ?? [] },
    describeBinding(value) { return { binding: value, issue: options.issue ?? null,
      conflicts: rows().filter((row) => overlaps(row.binding, value)).map((row) => row.id) }; },
    register(command) {
      if (commands.has(command.id)) throw new Error('duplicate');
      assert.deepEqual(command.defaults, {});
      commands.set(command.id, command);
      return () => { calls.push({ off: command.id }); commands.delete(command.id); };
    },
    async edit(op, expected) {
      calls.push({ op: clone(op), expected });
      const injected = await options.onEdit?.(op, expected, { snapshot, publish, commands, calls });
      if (injected) return { status: injected, snapshot: clone(snapshot) };
      if (expected !== snapshot.revision) return { status: 'stale', snapshot: clone(snapshot) };
      if (!commands.has(op.id)) return { status: 'not-ready', snapshot: clone(snapshot) };
      if (snapshot.status !== 'ready') return { status: 'unreadable', snapshot: clone(snapshot) };
      const previous = clone(snapshot.document.profiles['desktop:macos']);
      if (op.type === 'set') snapshot.document.profiles['desktop:macos'][op.id] = clone(op.binding);
      else if (op.type === 'reset') delete snapshot.document.profiles['desktop:macos'][op.id];
      else assert.fail('reset-all must never be used');
      // Like the real editor, explicit edits cannot displace an existing default
      // or another override. Resetting a default also checks active conflicts.
      const row = rows().find((item) => item.id === op.id);
      if (row.binding && rows().some((other) => other.id !== row.id && overlaps(other.binding, row.binding))) {
        snapshot.document.profiles['desktop:macos'] = previous;
        return { status: 'conflict', snapshot: clone(snapshot) };
      }
      publish();
      return { status: 'saved', snapshot: clone(snapshot) };
    },
  };
  const storage = {
    getItem(key) { if (options.failRead) throw new Error('read'); return values.get(key) ?? null; },
    setItem(key, value) { if (options.failWrite) throw new Error('write'); values.set(key, value); },
    removeItem(key) { if (options.failRemove) throw new Error('remove'); values.delete(key); },
  };
  const counts = { new: 0, close: 0 };
  const actions = { newTab() { counts.new++; }, closeTab() { counts.close++; }, reportError: (code) => errors.push(code) };
  return { s, storage, actions, errors, calls, values, counts, commands, listeners,
    profile: () => clone(snapshot.document.profiles['desktop:macos']),
    userEdit(id, value) { if (value === undefined) delete snapshot.document.profiles['desktop:macos'][id]; else snapshot.document.profiles['desktop:macos'][id] = clone(value); publish(); },
    setReady() { snapshot.status = 'ready'; publish(); },
    snapshot: () => clone(snapshot),
  };
}
const edits = (fixture) => fixture.calls.filter((call) => call.op);

test('hot activation waits for native shortcut preference rollback before registering the same commands', async () => {
  const f = setup(), lifetime = denClientLifetime({});
  const before = f.profile();
  const mount = () => {
    let stop, keyboard;
    const mounted = activateDenClient({ effect: begin => { stop = begin(); } }, lifetime, () => {
      keyboard = installTabKeyboard(f.s, f.storage, { ...f.actions, openQuickSession() {} });
      return () => keyboard.dispose();
    });
    return { ready: Promise.resolve(mounted).then(() => keyboard.ready), stop };
  };
  const first = mount(); assert.equal(await first.ready, true);
  const closing = first.stop(); const next = mount();
  assert.equal(await next.ready, true); await closing;
  assert.ok(f.commands.has('koishi.tab.new')); assert.ok(f.commands.has('koishi.session.quickOpen'));
  await next.stop(); assert.deepEqual(f.profile(), before);
});

test('desktop macOS registers synchronous resolvers, transfers four overrides, and preserves unrelated profiles', async () => {
  const f = setup({ 'other.keep': binding('KeyZ', ['meta', 'alt']) });
  const before = f.snapshot().document;
  const handle = installTabShortcuts(f.s, f.storage, f.actions);
  assert.equal(await handle.ready, true);
  assert.deepEqual(f.profile(), { ...before.profiles['desktop:macos'], 'session.new': null, 'page.close': null,
    'koishi.tab.new': binding('KeyN'), 'koishi.tab.close': binding('KeyW') });
  assert.deepEqual(f.snapshot().document.profiles['web:macos'], before.profiles['web:macos']);
  assert.equal(edits(f).length, 4);
  assert.equal(new Set(edits(f).map((item) => item.expected)).size, 4);
  assert.equal(JSON.parse(f.values.get(KEY)).entries.length, 4);
  const newCommand = f.commands.get('koishi.tab.new');
  assert.equal(newCommand.resolve({ modal: null, source: 'webview' }).status, 'handled');
  newCommand.resolve({ modal: null }).run();
  assert.equal(f.counts.new, 1);
  assert.deepEqual(f.commands.get('koishi.tab.close').resolve({ modal: 'other' }), { status: 'blocked', reason: 'modal' });
  assert.equal(f.counts.close, 0);
  await handle.dispose();
  assert.deepEqual(f.profile(), before.profiles['desktop:macos']);
  assert.equal(f.values.has(KEY), false);
  assert.deepEqual(f.calls.slice(-2).map((call) => call.off), ['koishi.tab.close', 'koishi.tab.new']);
  assert.deepEqual(f.errors, []);
});

test('Desk can guard the whole shortcut group while its native dialog is open', async () => {
  const f = setup();
  let blocking = false;
  const handle = installTabShortcuts(f.s, f.storage, { ...f.actions, isObscured: () => blocking });
  assert.equal(await handle.ready, true);
  const resolve = f.commands.get('koishi.tab.new').resolve;
  const context = { modal: null, region: 'page' };
  assert.equal(resolve(context).status, 'handled');
  blocking = true;
  assert.deepEqual(resolve(context), { status: 'blocked', reason: 'modal' });
  blocking = false;
  assert.equal(resolve({ ...context, modal: 'other' }).status, 'blocked');
  resolve(context).run();
  assert.equal(f.counts.new, 1);
  await handle.dispose();
});

test('the transferred close binding defers to the native Tools resolver without changing the binding', async () => {
  const f = setup();
  let nativeClosed = 0, modalOpen = false;
  const native = { modal: null, source: 'webview', target: {} };
  const stale = { ...native, target: {} };
  const handle = installTabShortcuts(f.s, f.storage, { ...f.actions,
    isObscured: () => modalOpen,
    resolveNativeClose: context => context === native ? { status: 'handled', run: () => { nativeClosed++; } }
      : context === stale ? { status: 'blocked', reason: 'stale' } : undefined });
  assert.equal(await handle.ready, true);
  const resolve = f.commands.get('koishi.tab.close').resolve;
  resolve(native).run();
  assert.equal(nativeClosed, 1);
  assert.equal(f.counts.close, 0);
  assert.deepEqual(resolve(stale), { status: 'blocked', reason: 'stale' });
  modalOpen = true;
  assert.deepEqual(resolve(native), { status: 'blocked', reason: 'modal' });
  modalOpen = false;
  resolve({ modal: null, source: 'webview' }).run();
  assert.equal(f.counts.close, 1);
  assert.deepEqual(f.profile()['koishi.tab.close'], binding('KeyW'));
  assert.equal(f.profile()['page.close'], null);
  await handle.dispose();
});

test('other environments neither register nor access storage', async () => {
  for (const options of [{ runtime: 'web' }, { platform: 'windows' }, { platform: 'linux' }]) {
    const f = setup({}, { ...options, failRead: true });
    const h = installTabShortcuts(f.s, f.storage, f.actions);
    assert.equal(await h.ready, false); await h.dispose();
    assert.equal(f.commands.has('koishi.tab.new'), false);
    assert.deepEqual(f.errors, []);
  }
});

test('waits for ready without polling, and disposal cancels loading subscription', async () => {
  const f = setup({}, { loading: true });
  const h = installTabShortcuts(f.s, f.storage, f.actions);
  assert.equal(edits(f).length, 0);
  assert.equal(f.listeners.size, 1);
  f.setReady();
  assert.equal(await h.ready, true);
  assert.equal(f.listeners.size, 0);
  await h.dispose();
  const g = setup({}, { loading: true });
  const other = installTabShortcuts(g.s, g.storage, g.actions);
  await other.dispose();
  assert.equal(await other.ready, false);
  assert.equal(g.listeners.size, 0);
  assert.equal(edits(g).length, 0);
});

test('a foreign or fixed binding blocks only its command without being displaced', async () => {
  const cases = [
    { overrides: { 'other.keep': binding('KeyN') }, changed: ['page.close', 'koishi.tab.close'] },
    { overrides: {}, options: { fixed: [{ id: 'fixed.thing', bindings: [binding('KeyW')] }] }, changed: ['session.new', 'koishi.tab.new'] },
    { overrides: {}, options: { issue: 'reserved' }, changed: [] },
  ];
  for (const { overrides, options, changed } of cases) {
    const f = setup(overrides, options);
    const h = installTabShortcuts(f.s, f.storage, f.actions);
    assert.equal(await h.ready, false);
    assert.deepEqual(edits(f).map(call => call.op.id), changed);
    assert.equal(f.values.has(KEY), changed.length > 0);
    assert.ok(f.errors.includes('shortcuts.conflict'));
    await h.dispose();
    assert.deepEqual(f.profile(), overrides);
  }
});

test('explicit custom and null overrides for either stock or Desk commands are not replaced', async () => {
  for (const initial of [
    { 'session.new': binding('KeyG'), 'page.close': null },
    { 'koishi.tab.new': null, 'koishi.tab.close': binding('KeyH') },
    { 'session.new': binding('KeyN'), 'koishi.tab.close': null },
  ]) {
    const f = setup(initial);
    const h = installTabShortcuts(f.s, f.storage, f.actions);
    assert.equal(await h.ready, true);
    assert.equal(edits(f).length, 0);
    assert.deepEqual(f.profile(), initial);
    assert.deepEqual(f.errors, []);
    await h.dispose();
    assert.deepEqual(f.profile(), initial);
  }
});

test('preexisting matching custom overrides are retained without acquiring their ownership', async () => {
  const initial = { 'session.new': null, 'page.close': null, 'koishi.tab.new': binding('KeyN'), 'koishi.tab.close': binding('KeyW') };
  const f = setup(initial);
  const h = installTabShortcuts(f.s, f.storage, f.actions);
  assert.equal(await h.ready, true);
  assert.equal(edits(f).length, 0);
  await h.dispose(); assert.deepEqual(f.profile(), initial);
});

test('a failed transfer compensates only the affected command pair', async () => {
  let failed = false;
  const f = setup({}, { onEdit(op) { if (op.id === 'koishi.tab.close' && op.type === 'set' && !failed) { failed = true; return 'write-failed'; } } });
  const h = installTabShortcuts(f.s, f.storage, f.actions);
  assert.equal(await h.ready, false);
  assert.deepEqual(f.profile(), { 'session.new': null, 'koishi.tab.new': binding('KeyN') });
  assert.deepEqual(JSON.parse(f.values.get(KEY)).entries.map(e => e.id), ['session.new', 'koishi.tab.new']);
  assert.equal(f.commands.get('koishi.tab.new').resolve({ modal: null }).status, 'handled');
  assert.ok(f.errors.includes('shortcuts.write-failed'));
  await h.dispose();
  assert.deepEqual(f.profile(), {});
  assert.equal(f.values.has(KEY), false);
});

test('bounded stale retry preserves unrelated concurrent edits', async () => {
  let stale = false;
  const f = setup({}, { onEdit(op, expected, api) {
    if (!stale) { stale = true; api.snapshot.document.profiles['desktop:macos']['other.keep'] = binding('KeyJ'); api.publish(); return 'stale'; }
  } });
  const h = installTabShortcuts(f.s, f.storage, f.actions);
  assert.equal(await h.ready, true);
  assert.deepEqual(f.profile()['other.keep'], binding('KeyJ'));
  assert.equal(edits(f).length, 5);
  await h.dispose(); assert.deepEqual(f.profile(), { 'other.keep': binding('KeyJ') });
});

test('stale retry never steals a changed target and does not loop indefinitely', async () => {
  let changed = false;
  const f = setup({}, { onEdit(op, expected, api) {
    if (!changed) { changed = true; api.snapshot.document.profiles['desktop:macos'][op.id] = binding('KeyG'); api.publish(); return 'stale'; }
  } });
  const h = installTabShortcuts(f.s, f.storage, f.actions);
  assert.equal(await h.ready, false);
  assert.deepEqual(f.profile(), { 'session.new': binding('KeyG'), 'page.close': null, 'koishi.tab.close': binding('KeyW') });
  assert.deepEqual(edits(f).map(call => call.op.id), ['session.new', 'page.close', 'koishi.tab.close']);
  await h.dispose();
  assert.deepEqual(f.profile(), { 'session.new': binding('KeyG') });
  const g = setup({}, { onEdit: () => 'stale' });
  const other = installTabShortcuts(g.s, g.storage, g.actions);
  assert.equal(await other.ready, false);
  assert.equal(edits(g).length, 6); // Three retries per pristine stock command.
  assert.ok(g.errors.includes('shortcuts.stale'));
  await other.dispose();
});

test('a later custom ID changed while an earlier edit is in flight is not acquired or overwritten', async () => {
  let changed = false;
  const f = setup({}, { onEdit(op, expected, api) {
    if (!changed) {
      changed = true;
      api.snapshot.document.profiles['desktop:macos']['koishi.tab.new'] = binding('KeyG');
      api.publish();
      return 'stale';
    }
  } });
  const h = installTabShortcuts(f.s, f.storage, f.actions);
  assert.equal(await h.ready, false);
  assert.deepEqual(f.profile(), { 'koishi.tab.new': binding('KeyG'), 'page.close': null, 'koishi.tab.close': binding('KeyW') });
  assert.ok(f.errors.includes('shortcuts.changed'));
  await h.dispose();
  assert.deepEqual(f.profile(), { 'koishi.tab.new': binding('KeyG') });
});

test('existing custom keys execute despite an unreadable journal and stop on disposal', async () => {
  const initial = { 'koishi.tab.new': binding('KeyG'), 'koishi.tab.close': binding('KeyH') };
  const f = setup(initial, { failRead: true });
  const original = JSON.stringify({ version: 1, profile: 'desktop:macos', entries: [] });
  f.values.set(KEY, original);
  const handle = installTabShortcuts(f.s, f.storage, f.actions);
  assert.equal(await handle.ready, false);
  assert.ok(f.errors.includes('shortcuts.storage'));
  const commands = ['KeyG', 'KeyH'].map(code => {
    const [owner] = f.s.describeBinding(binding(code)).conflicts;
    return f.commands.get(owner);
  });
  for (const command of commands) command.resolve({ modal: null }).run();
  assert.deepEqual(f.counts, { new: 1, close: 1 });
  await handle.dispose();
  for (const command of commands) assert.equal(command.resolve({ modal: null }).status, 'blocked');
  assert.deepEqual(f.profile(), initial);
  assert.equal(edits(f).length, 0);
  assert.equal(f.values.get(KEY), original);
});

test('journal read/write failures cause no native preference writes', async () => {
  for (const options of [{ failRead: true }, { failWrite: true }]) {
    const f = setup({}, options);
    const h = installTabShortcuts(f.s, f.storage, f.actions);
    assert.equal(await h.ready, false);
    assert.equal(edits(f).length, 0);
    assert.ok(f.errors.includes('shortcuts.storage'));
    await h.dispose();
  }
});

test('journal removal failure remains recoverable after native values were already restored', async () => {
  const options = {};
  const f = setup({}, options);
  const h = installTabShortcuts(f.s, f.storage, f.actions);
  assert.equal(await h.ready, true);
  options.failRemove = true;
  await h.dispose();
  assert.deepEqual(f.profile(), {});
  assert.equal(f.values.has(KEY), true);
  assert.ok(f.errors.includes('shortcuts.storage'));
  options.failRemove = false;
  const second = installTabShortcuts(f.s, f.storage, f.actions);
  assert.equal(await second.ready, true);
  await second.dispose();
  assert.deepEqual(f.profile(), {});
  assert.equal(f.values.has(KEY), false);
});

test('malformed or unscoped recovery records fail closed and are retained', async () => {
  for (const raw of ['{', JSON.stringify({ version: 1, profile: 'desktop:macos', entries: [{ id: 'other.keep', before: { present: false }, after: { present: true, value: null } }] })]) {
    const f = setup(); f.values.set(KEY, raw);
    const h = installTabShortcuts(f.s, f.storage, f.actions);
    assert.equal(await h.ready, false);
    assert.equal(edits(f).length, 0);
    assert.equal(f.values.get(KEY), raw);
    assert.ok(f.errors.includes('shortcuts.journal'));
    await h.dispose();
  }
});

test('disposal restores only still-owned values, retaining newer user changes', async () => {
  const f = setup(); const h = installTabShortcuts(f.s, f.storage, f.actions);
  assert.equal(await h.ready, true);
  f.userEdit('koishi.tab.new', binding('KeyG'));
  f.userEdit('session.new', binding('KeyH'));
  await h.dispose(); await h.dispose();
  assert.deepEqual(f.profile(), { 'koishi.tab.new': binding('KeyG'), 'session.new': binding('KeyH') });
  assert.equal(f.values.has(KEY), false);
});

test('restoration failure retains its journal for a future enable', async () => {
  let restoreFail = false;
  const f = setup({}, { onEdit(op) { if (restoreFail && op.id === 'koishi.tab.close') return 'write-failed'; } });
  const h = installTabShortcuts(f.s, f.storage, f.actions);
  assert.equal(await h.ready, true);
  restoreFail = true;
  await h.dispose();
  assert.ok(f.errors.includes('shortcuts.restore'));
  assert.ok(JSON.parse(f.values.get(KEY)).entries.some((entry) => entry.id === 'koishi.tab.close'));
  restoreFail = false;
  const second = installTabShortcuts(f.s, f.storage, f.actions);
  assert.equal(await second.ready, true);
  await second.dispose();
  assert.deepEqual(f.profile(), {});
  assert.equal(f.values.has(KEY), false);
});

test('crash journal is recovered before another four-key transfer, including a write-ahead step not applied', async () => {
  const f = setup({ 'session.new': null, 'koishi.tab.new': binding('KeyN') });
  f.values.set(KEY, JSON.stringify({ version: 1, profile: 'desktop:macos', entries: [
    { id: 'session.new', before: { present: false }, after: { present: true, value: null } },
    { id: 'koishi.tab.new', before: { present: false }, after: { present: true, value: binding('KeyN') } },
    { id: 'page.close', before: { present: false }, after: { present: true, value: null } },
  ] }));
  const h = installTabShortcuts(f.s, f.storage, f.actions);
  assert.equal(await h.ready, true);
  assert.deepEqual(edits(f).slice(0, 2).map((item) => item.op), [{ type: 'reset', id: 'koishi.tab.new' }, { type: 'reset', id: 'session.new' }]);
  await h.dispose(); assert.deepEqual(f.profile(), {});
});

test('action failures, synchronous or async, are reported without unhandled rejection', async () => {
  const f = setup();
  f.actions.newTab = () => { throw new Error('sync'); };
  f.actions.closeTab = async () => { throw new Error('async'); };
  f.actions.labels = { newTab: '新增' };
  const h = installTabShortcuts(f.s, f.storage, f.actions);
  assert.equal(await h.ready, true);
  assert.equal(f.commands.get('koishi.tab.new').label(), '新增');
  f.commands.get('koishi.tab.new').resolve({ modal: null }).run();
  f.commands.get('koishi.tab.close').resolve({ modal: null }).run();
  await Promise.resolve();
  assert.equal(f.errors.filter((code) => code === 'shortcuts.action').length, 2);
  await h.dispose();
});

const SWITCH_KEY = 'koishi.tab.switchShortcuts.v1';
const switchIds = [...Array.from({ length: 9 }, (_, i) => `koishi.tab.select${i + 1}`), 'koishi.tab.previous', 'koishi.tab.next'];

test('switch group binds physical digits 1..9 and brackets, dispatches exact arguments from guest context', async () => {
  const f = setup();
  const calls = [];
  f.actions.selectTabAt = index => calls.push(['index', index]);
  f.actions.moveTab = direction => calls.push(['move', direction]);
  f.actions.labelForTarget = target => '标签 ' + target.id;
  const base = installTabShortcuts(f.s, f.storage, f.actions);
  assert.equal(await base.ready, true);
  const original = f.profile();
  const baseJournal = f.values.get(KEY);
  const h = installTabSwitchShortcuts(f.s, f.storage, f.actions);
  assert.equal(await h.ready, true);
  for (let i = 1; i <= 9; i++) {
    assert.deepEqual(f.profile()[`koishi.tab.select${i}`], binding(`Digit${i}`));
    const command = f.commands.get(`koishi.tab.select${i}`);
    assert.equal(command.label(), `标签 koishi.tab.select${i}`);
    command.resolve({ modal: null, source: 'webview' }).run();
  }
  assert.equal(f.commands.has('koishi.tab.select0'), false);
  assert.deepEqual(f.profile()['koishi.tab.previous'], binding('BracketLeft'));
  assert.deepEqual(f.profile()['koishi.tab.next'], binding('BracketRight'));
  f.commands.get('koishi.tab.previous').resolve({ modal: null, source: 'webview' }).run();
  f.commands.get('koishi.tab.next').resolve({ modal: null, source: 'webview' }).run();
  assert.deepEqual(calls, [...Array.from({ length: 9 }, (_, i) => ['index', i]), ['move', -1], ['move', 1]]);
  assert.deepEqual(f.commands.get('koishi.tab.next').resolve({ modal: 'settings' }), { status: 'blocked', reason: 'modal' });
  assert.equal(JSON.parse(f.values.get(SWITCH_KEY)).entries.length, 11);
  assert.equal(f.values.get(KEY), baseJournal);
  await h.dispose();
  assert.deepEqual(f.profile(), original);
  assert.equal(f.values.has(SWITCH_KEY), false);
  assert.equal(f.commands.get('koishi.tab.new').resolve({ modal: null }).status, 'handled');
  await base.dispose();
});

test('new binding conflicts never unbind, disarm or rewrite the existing new/close group', async () => {
  for (const options of [{}, { fixed: [{ id: 'fixed.selection', bindings: [binding('Digit3')] }] }]) {
    const f = setup(options.fixed ? {} : { 'other.keep': binding('BracketRight') }, options);
    const base = installTabShortcuts(f.s, f.storage, f.actions);
    assert.equal(await base.ready, true);
    const before = f.profile(), journal = f.values.get(KEY), count = edits(f).length;
    const h = installTabSwitchShortcuts(f.s, f.storage, f.actions);
    assert.equal(await h.ready, false);
    const blocked = options.fixed ? 'koishi.tab.select3' : 'koishi.tab.next';
    assert.deepEqual(edits(f).slice(count).map(call => call.op.id), switchIds.filter(id => id !== blocked));
    assert.equal(Object.hasOwn(f.profile(), blocked), false);
    assert.equal(f.values.get(KEY), journal);
    assert.equal(f.commands.get('koishi.tab.new').resolve({ modal: null }).status, 'handled');
    assert.equal(f.commands.get('koishi.tab.close').resolve({ modal: null }).status, 'handled');
    await h.dispose();
    assert.deepEqual(f.profile(), before);
    await base.dispose();
  }
});

test('one switch-command save failure does not roll back other switches or the base group', async () => {
  const f = setup({}, { onEdit: op => op.id === 'koishi.tab.select5' && op.type === 'set' ? 'write-failed' : undefined });
  const base = installTabShortcuts(f.s, f.storage, f.actions);
  assert.equal(await base.ready, true);
  const before = f.profile(), journal = f.values.get(KEY);
  const h = installTabSwitchShortcuts(f.s, f.storage, f.actions);
  assert.equal(await h.ready, false);
  assert.equal(Object.hasOwn(f.profile(), 'koishi.tab.select5'), false);
  assert.deepEqual(f.profile()['koishi.tab.select6'], binding('Digit6'));
  assert.equal(f.values.get(KEY), journal);
  assert.deepEqual(JSON.parse(f.values.get(SWITCH_KEY)).entries.map(item => item.id), switchIds.filter(id => id !== 'koishi.tab.select5'));
  assert.equal(f.commands.get('koishi.tab.close').resolve({ modal: null }).status, 'handled');
  await h.dispose();
  assert.deepEqual(f.profile(), before);
  await base.dispose();
});

test('switch-group disposal preserves later user edits and preexisting matching assignments', async () => {
  const f = setup({ 'koishi.tab.select1': binding('Digit1') });
  const h = installTabSwitchShortcuts(f.s, f.storage, f.actions);
  assert.equal(await h.ready, true);
  assert.equal(JSON.parse(f.values.get(SWITCH_KEY)).entries.length, 10);
  f.userEdit('koishi.tab.next', binding('KeyJ'));
  await h.dispose();
  assert.deepEqual(f.profile(), { 'koishi.tab.select1': binding('Digit1'), 'koishi.tab.next': binding('KeyJ') });
  assert.equal(f.values.has(SWITCH_KEY), false);
});

test('all eleven crash journal entries can recover on reactivation without touching N/W', async () => {
  const f = setup({ 'session.new': null, 'koishi.tab.new': binding('KeyN'), 'page.close': null, 'koishi.tab.close': binding('KeyW') });
  const before = f.profile();
  const h = installTabSwitchShortcuts(f.s, f.storage, f.actions);
  assert.equal(await h.ready, true);
  const g = setup(f.profile());
  g.values.set(SWITCH_KEY, f.values.get(SWITCH_KEY));
  const resumed = installTabSwitchShortcuts(g.s, g.storage, g.actions);
  assert.equal(await resumed.ready, true);
  assert.equal(edits(g).filter(item => item.op.type === 'reset').length, 11);
  await resumed.dispose();
  assert.deepEqual(g.profile(), before);
  assert.ok(edits(g).every(item => switchIds.includes(item.op.id)));
  await h.dispose();
});

test('combined keyboard lifecycle serializes groups and disposes switching before base', async () => {
  const f = setup();
  const reports = [];
  f.actions.reportError = (code, group) => reports.push([code, group]);
  const h = installTabKeyboard(f.s, f.storage, f.actions);
  assert.equal(await h.ready, true);
  assert.deepEqual(edits(f).slice(0, 4).map(call => call.op.id), ['session.new', 'koishi.tab.new', 'page.close', 'koishi.tab.close']);
  assert.ok(edits(f).slice(4).every(call => switchIds.includes(call.op.id)));
  assert.deepEqual(reports, [[null, 'base'], [null, 'switch']]);
  await h.dispose();
  assert.deepEqual(f.profile(), {});
  assert.equal(f.values.size, 0);
  assert.deepEqual(f.calls.filter(call => call.off).slice(-2).map(call => call.off), ['koishi.tab.close', 'koishi.tab.new']);
});

test('combined group failure retains functional base shortcuts and attributes the error', async () => {
  const f = setup({ 'other.keep': binding('Digit4') });
  const reports = [];
  f.actions.reportError = (code, group) => reports.push([code, group]);
  const h = installTabKeyboard(f.s, f.storage, f.actions);
  assert.equal(await h.ready, false);
  assert.equal(f.commands.get('koishi.tab.close').resolve({ modal: null }).status, 'handled');
  assert.ok(reports.some(([code, group]) => code === 'shortcuts.conflict' && group === 'switch'));
  assert.ok(!reports.some(([code, group]) => code === null && group === 'switch'));
  await h.dispose();
  assert.deepEqual(f.profile(), { 'other.keep': binding('Digit4') });
});

test('combined disposal during loading cancels subscriptions without starting the next group', async () => {
  const f = setup({}, { loading: true });
  const h = installTabKeyboard(f.s, f.storage, f.actions);
  await h.dispose();
  assert.equal(await h.ready, false);
  assert.equal(f.listeners.size, 0);
  assert.equal(f.commands.has('koishi.tab.select1'), false);
  assert.equal(edits(f).length, 0);
});

const QUICK_KEY = 'koishi.session.quickOpenShortcut.v1';
test('quick-open uses canonical Shift+Meta+O through the same native guest registry and restores independently', async () => {
  const f = setup(); let opened = 0;
  f.actions.openQuickSession = () => { opened++; };
  const h = installQuickOpenShortcut(f.s, f.storage, f.actions);
  assert.equal(await h.ready, true);
  assert.deepEqual(f.profile()['koishi.session.quickOpen'], binding('KeyO', ['shift', 'meta']));
  const command = f.commands.get('koishi.session.quickOpen');
  assert.deepEqual(command.defaults, {});
  assert.equal(command.resolve({ modal: 'other' }).status, 'blocked');
  command.resolve({ modal: null, source: 'webview' }).run();
  assert.equal(opened, 1);
  assert.equal(JSON.parse(f.values.get(QUICK_KEY)).entries.length, 1);
  await h.dispose();
  assert.deepEqual(f.profile(), {});
  assert.equal(f.values.has(QUICK_KEY), false);
});

test('quick-open conflict cannot disarm or restore N/W and tab navigation', async () => {
  const f = setup({ 'other.keep': binding('KeyO', ['shift', 'meta']) });
  f.actions.openQuickSession = () => {};
  const h = installTabKeyboard(f.s, f.storage, f.actions);
  assert.equal(await h.ready, false);
  assert.equal(f.commands.get('koishi.tab.close').resolve({ modal: null }).status, 'handled');
  assert.equal(f.commands.get('koishi.tab.next').resolve({ modal: null }).status, 'handled');
  assert.deepEqual(f.profile()['other.keep'], binding('KeyO', ['shift', 'meta']));
  assert.equal(f.values.has(QUICK_KEY), false);
  await h.dispose();
  assert.deepEqual(f.profile(), { 'other.keep': binding('KeyO', ['shift', 'meta']) });
});

test('combined keyboard initializes quick-open last and disposes it first', async () => {
  const f = setup(); f.actions.openQuickSession = () => {};
  const h = installTabKeyboard(f.s, f.storage, f.actions);
  assert.equal(await h.ready, true);
  assert.equal(edits(f).at(-1).op.id, 'koishi.session.quickOpen');
  await h.dispose();
  assert.equal(f.calls.filter(call => call.off)[0].off, 'koishi.session.quickOpen');
  assert.deepEqual(f.profile(), {});
});

test('quick-open leaves the macOS Web profile and its default shortcut owner alone', async () => {
  const f = setup({}, { runtime: 'web' });
  const h = installQuickOpenShortcut(f.s, f.storage, f.actions);
  assert.equal(await h.ready, false);
  assert.equal(edits(f).length, 0);
  assert.equal(f.commands.has('koishi.session.quickOpen'), false);
  await h.dispose();
});
