import assert from 'node:assert/strict';
import test from 'node:test';
import { apply, inject } from './index.js';
import { applyEvent, init, projectionKey, stateSchema, viewOf, viewSchema } from './events.js';

const catalog = (seq, childId = 'child-a', data = {}) => ({
  type: 'subagent/catalog', seq, time: 5000 + seq, data: {
    version: 3, childId, childCreatedAt: 5000 + seq, mode: 'continuable', label: 'Private task description', name: 'researcher', ...data,
  },
});
const text = text => ({ type: 'text', text });
const message = (senderSessionId = 'child-a', disposition) => ({
  id: `message-${senderSessionId}`, role: 'user',
  source: disposition === undefined
    ? { kind: 'agent-message', form: 'relay', senderSessionId }
    : { kind: 'subagent-settled', form: 'notice', senderSessionId, stopReason: 'completed' },
  content: disposition === undefined
    ? [text('Agent researcher sent a message: '), text('Do not project this')]
    : [text('The runtime summary'), ...disposition.map(text)],
});
const inbox = (seq, time, ...inserted) => ({
  type: 'agent/inbox/spliced', seq, time, data: { inserted, target: 'next-step', start: 0 },
});
const fresh = () => init({}, 0);
const view = (state = fresh()) => viewOf(state).actors;
const fold = (state, ...events) => events.reduce(applyEvent, state);

test('Host awaits one owner-scoped wire projection without other capabilities', async () => {
  assert.deepEqual(inject, ['sessionProjections']);
  let definition;
  let release;
  const registration = new Promise(resolve => { release = resolve; });
  let completed = false;
  const applying = apply({ sessionProjections: { register(d) { definition = d; return registration; } } })
    .then(() => { completed = true; });
  assert.equal(definition.key, projectionKey);
  assert.equal(definition.stateVersion, 1);
  assert.equal(definition.wire.summary, false);
  assert.equal(definition.apply, applyEvent);
  assert.equal(definition.init, init);
  assert.equal(definition.wire.view, viewOf);
  await Promise.resolve();
  assert.equal(completed, false);
  release();
  await applying;
  assert.equal(completed, true);
});

test('only own local catalog identities appear; live active is composed elsewhere', () => {
  const initial = init({}, 2);
  const inherited = catalog(1, 'fork-sibling');
  const external = catalog(2, 'remote', { mode: 'external' });
  assert.equal(fold(initial, inherited, external), initial);
  const state = fold(initial, catalog(3), catalog(4, 'old', { version: 1, mode: 'one-shot', name: undefined }));
  assert.deepEqual(view(state), [
    { id: 'child-a', label: 'researcher', sessionId: 'child-a', active: null, notice: null, stamp: null },
    { id: 'old', label: 'old', sessionId: 'old', active: null, notice: null, stamp: null },
  ]);
  assert.equal(applyEvent(state, catalog(6)), state);
});

test('relay rings at ingress, not at later user/message admission or inbox removal', () => {
  const before = fold(fresh(), catalog(0));
  const relay = message();
  const received = applyEvent(before, inbox(1, 7090, relay));
  assert.equal(view(received)[0].notice, 1);
  assert.equal(view(received)[0].stamp, 7090);
  assert.equal(view(before)[0].notice, null);
  assert.equal(fold(received, inbox(2, 7100), { type: 'user/message', data: relay, seq: 3, time: 7350 }), received);
  assert.doesNotMatch(JSON.stringify(received), /Do not project this|Private task description|message-child-a/);
});

test('only actual delivered closing text rings on settlement', () => {
  const before = fold(fresh(), catalog(0));
  assert.equal(fold(before,
    inbox(1, 6091, message('child-a', ['It left no closing message.', 'Structured result: ignored'])),
    inbox(2, 6092, message('child-a', ['It sent you a message just before finishing, so its closing message is omitted.'])),
    inbox(3, 6093, message('child-a', ['Its closing message:'])),
  ), before);
  const after = applyEvent(before, inbox(4, 6094, message('child-a', ['Its closing message:', 'Actual delivered assistant text'])));
  assert.equal(view(after)[0].notice, 4);
  assert.equal(view(after)[0].stamp, 6094);
  assert.doesNotMatch(JSON.stringify(after), /Actual delivered assistant text|runtime summary/);
});

test('cancellations and unknown RC.1 queue targets never ring', () => {
  const before = fold(fresh(), catalog(0));
  for (const patch of [{outcome:'canceled'}, {target:'unknown'}]) {
    const event = inbox(1, 7000, message());
    Object.assign(event.data, patch);
    assert.equal(applyEvent(before, event), before);
  }
});

test('ignores unrelated, unknown-sender, inherited, and replaced messages', () => {
  const state = fold(init({}, 4), catalog(4), catalog(5, 'child-b', { name: 'checker' }));
  const [first, second] = view(state);
  const user = { ...message(), source: { kind: 'user' } };
  const edit = inbox(7, 9004, message());
  edit.data.removedCount = 1;
  assert.equal(fold(state,
    inbox(3, 9001, message()), inbox(6, 9003, user, message('grandchild')), edit,
    { type: 'assistant/message', seq: 9, time: 9100 },
  ), state);
  const after = applyEvent(state, inbox(10, 9101, message('child-b')));
  assert.equal(view(after)[0], first);
  assert.notEqual(view(after)[1], second);
  assert.equal(view(after)[1].notice, 10);
});

test('notification sequence is monotonic per actor even when wall time moves backwards', () => {
  const before = fold(fresh(), catalog(0));
  const old = inbox(2, 7550, message());
  const next = inbox(5, 7100, { ...message(), id: 'new-message' });
  const after = fold(before, old, next);
  assert.equal(view(after)[0].notice, 5);
  assert.equal(view(after)[0].stamp, 7100);
  assert.equal(fold(after, old, next), after);
});

test('checkpoint and wire are JSON and do not accept leaked data', () => {
  const state = fold(fresh(), catalog(0), inbox(1, 6070, message()));
  const restored = stateSchema.parse(JSON.parse(JSON.stringify(state)));
  assert.deepEqual(viewSchema.parse(viewOf(restored)), viewOf(state));
  assert.throws(() => viewSchema.parse({ actors: [{ ...view(state)[0], text: 'leak' }] }), /invalid view/);
  assert.throws(() => stateSchema.parse({ ...restored, inheritedEventCount: -1 }), /invalid checkpoint/);
});
