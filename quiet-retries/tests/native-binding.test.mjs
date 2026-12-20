// Exercise real Cordis teardown and Desktop's queued UiConversation rebuild. The
// feed contains only immutable, synthetic records. No real Session or web page.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { anchor, chat, conversation, cordis, sdk } from './native-harness.mjs';
import { createSnapshotStore } from './snapshot-store.mjs';
import { apply as host } from '../index.js';

const { Context } = await cordis();
const { UiConversation } = await conversation('assembly');
const { registerConversationNodes } = await chat('register');
const client = readFileSync(new URL('../client.js', import.meta.url), 'utf8');
function plugin() {
  let module;
  runInNewContext(client, { window: { __ModuleLoader__: { load(value) { module = value; } } } });
  assert.equal(module.id, '@koishi/dsh-quiet-retries');
  const instance = module.factory();
  assert.deepEqual([...instance.inject], ['slots', 'uiConversation']);
  return instance;
}

function freeze(record) {
  if (record && typeof record === 'object') {
    for (const value of Object.values(record)) freeze(value);
    Object.freeze(record);
  }
  return record;
}

function history(reason) {
  const step = { turn: 1, step: 1 };
  const retry = { ...step, retryId: 'chain', retry: 1 };
  const plan = { ...retry, provider: 'fixture', mode: 'normal', policyKey: 'http', maxRetries: 2,
    delayMs: 10, failure: { message: 'intermediate' } };
  const records = [
    ['turn/start', { turn: 1 }], ['step/start', step], ['llm/retry', plan],
    ['llm/retry-started', retry], ['llm/retry', { ...plan, retry: 2 }],
    ['step/end', step], ['turn/end', { turn: 1, reason }],
  ];
  return freeze(records.map(([type, data], i) => ({ type: 'event', event: { seq: i + 1, time: 100 + i, type, data } })));
}

function desktop(t) {
  const ctx = new Context();
  t.after(() => ctx.fiber.dispose());
  const owners = new Map();
  const conversation = new UiConversation(ctx, {
    binding: id => owners.get(id), retainInfo: id => owners.get(id).retained,
  });
  registerConversationNodes({ uiConversation: conversation });
  const definitions = conversation.events.entries();
  const retry = definitions.find(d => d.kind === 'model-retry');
  const original = { ...retry };
  let slots = 0;
  // SlotCore is bundled into the frontend. Check only the registration contract,
  // not live priority arbitration or DOM rendering.
  ctx.provide('slots', {
    inject(seat, setup) { assert.equal(seat, 'conversation.chat.node'); return setup(); },
    register(options, render) {
      assert.deepEqual({ ...options }, { name: 'conversation.chat.node', key: 'model-retry', priority: -1 });
      assert.equal(render(), null);
      slots++;
      return () => {};
    },
  });
  function open(entries, hasMore = false) {
    const sessionId = `fixture-${owners.size}`;
    const eventSource = createSnapshotStore({ entries, hasMore, revision: 0, change: { kind: 'replace' } });
    const retained = createSnapshotStore({ retainedFacets: { conversation: 1 } });
    owners.set(sessionId, { ctx, sessionId, eventSource, retained });
    const binding = conversation.binding(sessionId);
    binding.activate('chat');
    const target = binding.target('chat');
    return {
      retain(active) { retained.set({ retainedFacets: { conversation: Number(active) } }); },
      node(kind) { return target.getSnapshot()?.nodes.values().find(n => n.kind === kind); },
      prepend(older) {
        eventSource.set({ entries: [...older, ...entries], hasMore: false, revision: 1,
          change: { kind: 'prepend', entries: older } });
      },
    };
  }
  return { open, async enable() {
    const count = slots;
    const fiber = await ctx.plugin(plugin());
    assert.equal(slots, count + 1);
    assert.notEqual(retry.buildViewNode, original.buildViewNode);
    assert.deepEqual({ ...retry, buildViewNode: original.buildViewNode }, original);
    return async () => {
      await fiber.dispose();
      assert.deepEqual(retry, original);
      assert.deepEqual(conversation.events.entries(), definitions);
    };
  } };
}

test(`${sdk} published Chat routes retries separately from terminal errors and limits`, () => {
  const bundle = readFileSync(anchor.resolve('@deepseek-ai/dsh-client-ui-chat/client'), 'utf8');
  for (const key of ['model-retry', 'turn-error', 'turn-max-tokens']) {
    assert.ok(bundle.includes('name:`conversation.chat.node`,key:`' + key + '`'), key);
  }
  assert.ok(bundle.includes('entryKey:routedNode.kind'));
  assert.ok(bundle.includes('node.visibility===`visible`'));
});

test('Host activation does not touch any service or register an event', () => {
  assert.equal(host(new Proxy({}, { get: (_, key) => assert.fail(`Unexpected Host access: ${String(key)}`) })), undefined);
});

test(`${sdk} real bindings: loaded and paged history rebuild on enable, disable and re-enable`, async t => {
  const app = desktop(t);
  const records = history({ kind: 'error', error: { code: 'TEST', message: 'final' } });
  const before = structuredClone(records);
  const loaded = app.open(records);
  const original = loaded.node('model-retry').data;
  assert.deepEqual(original.attempts.map(a => a.retryState), ['started', 'cancelled']);
  const disable = await app.enable();
  assert.equal(loaded.node('model-retry').visibility, 'hidden');
  const paged = app.open(records.slice(3), true);
  assert.equal(paged.node('turn-error').data.message, 'final');
  paged.prepend(records.slice(0, 3));
  for (const binding of [loaded, paged]) {
    assert.equal(binding.node('model-retry').visibility, 'hidden');
    assert.equal(binding.node('turn-error').data.message, 'final');
  }
  await disable();
  for (const binding of [loaded, paged]) assert.deepEqual(binding.node('model-retry').data, original);
  const again = await app.enable();
  for (const binding of [loaded, paged]) assert.equal(binding.node('model-retry').visibility, 'hidden');
  await again();
  assert.deepEqual(records, before);
});

test(`${sdk} a released conversation refolds against the current plugin when retained`, async t => {
  const app = desktop(t);
  const records = history({ kind: 'error', error: { code: 'TEST', message: 'exhausted' } });
  // End after a started attempt, not a cancelled follow-up. This produces RC.1's
  // failed retry flag AND a separate native turn-error row.
  const binding = app.open(records.filter(entry => entry.event.seq !== 5));
  const baseline = binding.node('model-retry');
  assert.equal(baseline.data.failed, true);
  binding.retain(false);
  const disable = await app.enable();
  assert.equal(binding.node('model-retry'), undefined);
  binding.retain(true);
  const hidden = binding.node('model-retry');
  assert.equal(hidden.visibility, 'hidden');
  assert.equal(hidden.key, baseline.key);
  assert.deepEqual(hidden.data, baseline.data);
  assert.equal(binding.node('turn-error').data.message, 'exhausted');
  assert.equal(binding.node('turn-error').visibility, 'visible');
  binding.retain(false);
  await disable();
  binding.retain(true);
  assert.equal(binding.node('model-retry').visibility, 'visible');
});

test(`${sdk} terminal rows stay visible with the original native payload and sanitization`, async t => {
  const app = desktop(t);
  const cases = ['TEST', 'AUTH', 'QUOTA', 'ACCOUNT_QUOTA', 'CONTENT_REFUSED'].map(code => ({
    kind: 'error', error: { code, message: 'synthetic diagnostic' },
  }));
  cases.push({ kind: 'interrupted' }, { kind: 'max-tokens' },
    { kind: 'aborted', reason: { kind: 'hook', reason: 'deepseek-account/signed-out' } });
  const rows = cases.map(reason => {
    const binding = app.open(history(reason));
    const kind = reason.kind === 'max-tokens' ? 'turn-max-tokens' : 'turn-error';
    const data = binding.node(kind).data;
    if (reason.error?.code === 'AUTH') assert.equal(data.message, '');
    return { binding, kind, data };
  });
  const disable = await app.enable();
  for (const { binding, kind, data } of rows) {
    assert.equal(binding.node('model-retry').visibility, 'hidden');
    assert.equal(binding.node(kind).visibility, 'visible');
    assert.deepEqual(binding.node(kind).data, data);
  }
  await disable();
});
