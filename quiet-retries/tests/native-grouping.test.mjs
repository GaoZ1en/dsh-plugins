// From workspace root: node --test quiet-retries/tests/native-grouping.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { chat, conversation } from './native-harness.mjs';

const { ConversationNodeAssembler } = await conversation('assembler');
const { ConversationEventRegistry } = await conversation('event-registry');
const { ConversationViewRegistry } = await conversation('view-registry');
const { ConversationGroupRegistry } = await conversation('group-registry');
const { registerConversationNodes } = await chat('register');
const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8');

function fixture() {
  const scope = { effect: setup => setup() }; // Fresh registries, isolated from the live app.
  const events = new ConversationEventRegistry(scope), views = new ConversationViewRegistry(scope);
  const groups = new ConversationGroupRegistry(scope, views);
  const uiConversation = { events, views, groups };
  registerConversationNodes({ uiConversation });
  const engine = new ConversationNodeAssembler(events, views, groups);
  engine.activateTarget('chat');
  let seq = 0;
  const push = (type, data, surfaceOp) => {
    const event = { seq: ++seq, time: seq * 100, type, data, ...(surfaceOp && { surfaceOp }) };
    engine.append({ type: type === 'assistant/live-chunk' ? 'transient' : 'event', event });
    engine.flush();
  };
  let step = { turn: 1, step: 1 };
  const retry = () => ({ ...step, retryId: 'r', retry: 1 });
  const rebuild = () => { engine.rebuildRegistry(); engine.flush(); };
  const install = () => {
    const disposers = [];
    const ctx = { uiConversation, effect(setup) { disposers.push(setup()); },
      slots: { inject: (_seat, run) => run(), register: () => () => {} } };
    const window = { __ModuleLoader__: { load: ({ factory }) => factory().apply(ctx) } };
    runInNewContext(source, { window }, { filename: 'quiet-retries/client.js' });
    return () => { for (const dispose of disposers.splice(0).reverse()) dispose(); };
  };
  // Read the exact ordered roots and group member sources consumed by the renderer.
  const structure = () => {
    const grouped = engine.grouped('chat'), { nodes } = engine.snapshot('chat');
    function label({ key }) {
      const node = nodes.get(key);
      if (node.kind === 'tool-call') return `${node.kind}:${node.data.root.callId}`;
      if (node.kind === 'assistant-step') return node.data.blocks.map(block => block.text).join('');
      if (node.kind === 'turn-error') return `${node.kind}:${node.data.message}`;
      return node.kind;
    }
    return grouped.entries.map(ref => ref.kind === 'node' ? label(ref)
      : grouped.groupSource(ref.key).getSnapshot().members.map(label));
  };
  push('turn/start', { turn: 1 }); push('step/start', step);
  return { events, engine, structure, rebuild, install,
    nextStep() {
      push('step/end', step);
      step = { ...step, step: step.step + 1 };
      push('step/start', step);
    },
    tool(id) {
      push('tool/call', { ...step, callId: id, name: 'read', arguments: '{}' });
      push('tool/result', { ...step, message: { id: `result-${id}`, role: 'tool', source: { callId: id }, content: [{ type: 'text', text: 'ok' }] } }, 'append');
    },
    schedule: () => push('llm/retry', { ...retry(), provider: 'fixture', mode: 'normal', policyKey: 'http', maxRetries: 2, delayMs: 10, failure: { message: 'test disconnect' } }),
    started: () => push('llm/retry-started', retry()),
    text: text => push('assistant/live-chunk', { ...step, attemptId: 'attempt', chunk: { type: 'text-delta', index: 0, text } }),
    prose: () => push('assistant/message', { ...step, message: { id: 'reply', role: 'assistant', content: [{ type: 'text', text: 'visible reply' }] } }, 'append'),
    error: () => push('turn/end', { turn: 1, reason: { kind: 'error', error: { code: 'TEST', message: 'terminal failure' } } }),
  };
}

const split = ['turn-process', ['tool-call:a'], 'model-retry', ['tool-call:b']];
const combined = ['turn-process', ['tool-call:a', 'tool-call:b']];
test('native process roots: hiding only the renderer splits; suppressing the retry projection merges; unloading restores', t => {
  // The old slot-only plugin could not affect this native group input.
  const baseline = fixture();
  baseline.tool('a'); baseline.nextStep(); baseline.schedule(); baseline.started(); baseline.tool('b');
  assert.deepEqual(baseline.structure(), split);
  const f = fixture();
  f.tool('a'); f.nextStep(); f.schedule();
  let changes = 0;
  const stop = f.events.subscribe(() => changes++); t.after(stop);
  const dispose = f.install(); t.after(dispose);
  // Existing node, incremental update in the interval before the roster rebuild.
  f.started(); f.tool('b');
  assert.deepEqual(f.structure(), combined);
  assert.equal(changes, 1);
  f.rebuild();
  assert.deepEqual(f.structure(), combined);
  const hidden = f.engine.snapshot('chat').nodes.values().find(node => node.kind === 'model-retry');
  assert.equal(hidden.visibility, 'hidden');
  assert.equal(hidden.data.current.retryState, 'started');
  dispose(); assert.equal(changes, 2); f.rebuild();
  assert.deepEqual(f.structure(), split);
  const node = f.engine.snapshot('chat').nodes.values().find(node => node.kind === 'model-retry');
  assert.equal(node.data.current.retryState, 'started');
});

test('native assistant reset still receives llm/retry; real prose and terminal error remain visible', t => {
  const f = fixture(); t.after(f.install());
  f.tool('a'); f.nextStep(); f.text('discarded partial');
  assert.deepEqual(f.structure(), ['turn-process', ['tool-call:a'], 'discarded partial']);
  f.schedule(); f.started(); f.tool('b');
  assert.deepEqual(f.structure(), combined);
  f.prose(); f.tool('c'); f.error();
  assert.deepEqual(f.structure(), [...combined, 'visible reply', ['tool-call:c'], 'turn-error:terminal failure', 'turn-tail']);
});

test('negative control: exclusively claiming llm/retry leaves the failed stream in Chat', t => {
  const f = fixture();
  // A seemingly safer registration is not equivalent: exclusive applies across
  // the whole Chat target, including the native assistant-step state machine.
  const stop = f.events.register({
    target: 'chat', kind: 'exclusive-probe',
    match: { 'llm/retry': () => ({ id: 'probe', role: 'start', exclusive: true }) },
    start: () => null, update: () => null, buildViewNode: () => null,
  });
  t.after(stop);
  f.rebuild();
  f.text('discarded partial'); f.schedule();
  assert.ok(f.structure().includes('discarded partial'));
  stop(); f.rebuild();
  assert.ok(!f.structure().includes('discarded partial'));
  assert.ok(f.structure().includes('model-retry'));
});
