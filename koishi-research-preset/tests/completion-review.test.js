import test from 'node:test';
import assert from 'node:assert/strict';
import { createCompletionPolicy, advanceEpoch } from '../completion-review.js';
import { reviewEvents, stageCandidate, buildPacket, revisionsUsed } from '../review-input.js';
import { registerReviewedGoalTools } from '../review-goal-tool.js';

const message = (text, kind = 'user') => ({ role: 'user', source: { kind }, content: [{ type: 'text', text }] });
const pass = { report: { verdict: 'pass', verificationScope: 'Checked both labels.', blockers: [] } };
const route = { provider: 'mock', model: 'check' };
const allow = async () => ({ kind: 'allow' });

function fixture(review = async () => pass) {
  const events = [], cancellations = [];
  const append = (type, data = {}) => events.push({ type, data, seq: events.length, surfaceOp: 'append' });
  const goal = { id: 'demo-goal', revision: 1, objective: 'Return two labels.', phase: 'active', activation: 'armed' };
  const change = operation => append('goal/change', { kind: 'goal/change', version: 1, operation, goal: { ...goal } });
  append('user/message', message('BEFORE_CREATION_TURN'));
  append('turn/start');
  append('user/message', message('Show both labels.'));
  append('tool/call', { name: 'create_goal', callId: 'new' });
  change('create');
  const settings = { enabled: true, reviewer: route };
  const agent = { id: 'demo', session: { header: { agentPreset: 'koishi-research' }, get seq() { return events.length; }, readEvents: async (a, b) => events.slice(a, b), isOwnSeq: seq => seq !== 0 },
    inbox: { nextStep: [], nextTurn: [] }, cancel: (...args) => cancellations.push(args) };
  const ctx = {
    agents: { get: () => agent, currentInitiator: () => agent },
    researchReviewSettings: { effective: () => settings },
    goals: { get: () => goal, disarm() { goal.activation = 'disarmed'; }, complete(caller, ref) {
      assert.equal(caller, agent);
      assert.equal(ref.revision, goal.revision);
      goal.phase = 'complete';
      policy.observeGoal(agent, { operation: 'complete' });
      return goal;
    } },
    get: key => key === 'researchCompletionReview' ? policy : undefined,
    tools: { register(definition) { ctx.update = definition; } },
  };
  const policy = createCompletionPolicy(ctx, review, () => events.reduce(advanceEpoch, null));
  registerReviewedGoalTools(ctx, { apply(host) {
    host.tools.register({ name: 'update_goal', execute(args, exec) {
      return host.goals.complete(exec.agent, { id: args.goal_id, revision: args.revision });
    } });
  } });
  const exec = () => ({ name: 'update_goal', agent, token: Symbol(), signal: new AbortController().signal,
    arguments: { action: 'complete', goal_id: goal.id, revision: goal.revision } });
  async function request(next = allow) {
    const call = exec();
    await policy.submit(call, { chat: 'blue green' });
    return { call, decision: await policy.gate(call, next) };
  }
  return { ctx, policy, goal, agent, settings, append, events, cancellations, exec, request, change };
}

test('only bounded explicit answer text can be submitted, never paths or attachments', () => {
  for (const item of [null, {}, { claims: 'done' }, { chat: ' ' }, { chat: 'z'.repeat(262145) }, { chat: '\0' },
    { chat: 'ok', files: ['sample.md'] }, { chat: 'ok', editable_files: [] }, { chat: 'ok', sources: ['sample.md'] }]) {
    assert.throws(() => stageCandidate(item));
  }
  const f = fixture();
  f.events[2].data.content.push({ type: 'file', attachment: { name: 'unavailable.txt' } });
  assert.throws(() => buildPacket(f.events, f.goal, { chat: 'answer' }), /attachments/);
});

test('only current committed human content enters review, not tool output, prior turns or projected messages', () => {
  const f = fixture();
  f.agent.session.isOwnSeq = () => true;
  f.append('user/message', message('INJECTED', 'skill-catalog'));
  f.append('assistant/message', message('ASSISTANT'));
  f.append('tool/result', { message: message('TOOL_OUTPUT') });
  f.append('user/message', message('Include both colors.'));
  f.events.at(-1).data.content.push({ type: 'text', text: 'Use plain text.' });
  const packet = buildPacket(f.events, f.goal, { chat: 'blue green' });
  assert.deepEqual(packet.input.requirements.map(item => item.text), ['Show both labels.', 'Include both colors.\nUse plain text.']);
  assert.deepEqual([...packet.files], [['chat', 'blue green']]);
  f.events[2].data.source.kind = 'system';
  assert.throws(() => buildPacket(f.events, f.goal, { chat: 'answer' }), /direct owner/);
});

test('plain and Desktop owner RPC messages are accepted; delegated, relayed and malformed inputs block dispatch', async () => {
  const rpc = { kind: 'user', rpcId: 'example-rpc' };
  for (const source of [rpc, { ...rpc, clientTimeZone: 'UTC' }]) {
    const f = fixture();
    f.events[2].data.source = source;
    const packet = buildPacket(f.events, f.goal, { chat: 'answer' });
    assert.equal(packet.input.requirements.length, 1);
    assert.doesNotMatch(JSON.stringify(packet.input), /rpcId|clientTimeZone/);
  }
  for (const source of [undefined, { kind: 'retry' }, { kind: 'unknown' }, { kind: 'agent-relay' },
    { ...rpc, principal: { kind: 'liveshare-viewer' } }, { ...rpc, principal: { kind: 'owner' } },
    { ...rpc, form: 'relay' }, { ...rpc, rpcId: '' }, { ...rpc, rpcId: 42 }, { ...rpc, clientTimeZone: false }, { ...rpc, other: true }]) {
    for (const followup of [false, true]) {
      let launched = false;
      const f = fixture(async () => { launched = true; return pass; });
      const foreign = { ...message('Untrusted input'), source };
      if (followup) f.append('user/message', foreign);
      else f.events[2].data = foreign;
      assert.equal((await f.request()).decision.kind, 'cancel');
      assert.equal(launched, false);
    }
  }
});

test('command/run cannot attest owner identity by itself, even with matching success or adjacent owner input', () => {
  for (const source of [{ kind: 'user' }, { kind: 'user', principal: { kind: 'liveshare-viewer' } }, undefined]) {
    const f = fixture();
    f.events[3] = { seq: 3, type: 'command/run', data: { source, name: 'goal', commandId: 'a', args: f.goal.objective } };
    f.append('command/done', { commandId: 'a', kind: 'success', sourceEventSeq: 4 });
    assert.throws(() => buildPacket(f.events, f.goal, { chat: 'answer' }), /direct owner/);
    const edited = fixture();
    edited.append('turn/start');
    edited.append('user/message', message('More detail'));
    edited.append('command/run', { source, name: 'goal', commandId: 'b', args: 'edit draft' });
    edited.change('edit');
    assert.throws(() => buildPacket(edited.events, edited.goal, { chat: 'answer' }), /direct owner/);
  }
});

test('only the exact approved execution can commit once; corrected text appears after success', async () => {
  const f = fixture(async () => ({ ...pass, repairs: [{ id: 'chat', text: 'blue and green' }] }));
  const { call, decision } = await f.request();
  assert.equal(decision.kind, 'allow');
  assert.equal(f.policy.presentation(call), undefined);
  assert.throws(() => f.ctx.update.execute(call.arguments, { ...call }), /No current/);
  assert.equal(f.ctx.update.execute(call.arguments, call).phase, 'complete');
  assert.match(f.policy.presentation(call), /blue and green/);
  assert.throws(() => f.ctx.update.execute(call.arguments, call), /No current/);
});

test('an approval never survives a later change of settings, human input, Goal revision or owner', async () => {
  for (const change of [f => { f.settings.enabled = false; }, f => { f.goal.revision++; },
    f => f.append('agent/inbox/spliced', { inserted: [message('New requirement')] }),
    f => { f.ctx.agents.get = () => undefined; }, f => f.policy.dispose()]) {
    const f = fixture();
    const { call } = await f.request();
    change(f);
    assert.throws(() => f.ctx.update.execute(call.arguments, call), /changed before commit/);
    assert.equal(f.goal.phase, 'active');
  }
});

test('a downstream veto is final; a new submission always launches a new review', async () => {
  let count = 0;
  const f = fixture(async () => { count++; return pass; });
  const veto = { kind: 'deny', reason: 'Downstream veto' };
  const { call, decision } = await f.request(async () => veto);
  assert.equal(decision, veto);
  assert.throws(() => f.ctx.update.execute(call.arguments, call));
  assert.equal(count, 0, 'never dispatch a vetoed request');
  assert.equal((await f.request()).decision.kind, 'allow');
  assert.equal((await f.policy.gate(f.exec(), allow)).info.code, 'RESEARCH_REVIEW_CANDIDATE_REQUIRED');
  assert.equal((await f.request()).decision.kind, 'allow');
  assert.equal(count, 2);
});

test('disabled, child, inactive and manuscript sessions cannot submit; no reviewer invoked', async () => {
  const f = fixture(async () => assert.fail('unexpected review'));
  for (const header of [{ agentPreset: 'koishi-manuscript' }, { agentPreset: 'koishi-research', origin: 'subagent' }]) {
    f.agent.session.header = header;
    await assert.rejects(f.request(), /active research root/);
  }
  f.agent.session.header = { agentPreset: 'koishi-research' };
  f.goal.phase = 'paused';
  await assert.rejects(f.request(), /active research root/);
  f.goal.phase = 'active';
  f.settings.enabled = false;
  await assert.rejects(f.request(), /active research root/);
  const call = f.exec();
  assert.equal((await f.policy.gate(call, allow)).kind, 'allow');
  f.settings.enabled = true;
  assert.throws(() => f.ctx.update.execute(call.arguments, call), /changed before commit/);
});

test('missing route and reviewer errors disarm without leaking private diagnostics or dropping inbox', async () => {
  for (const reviewer of [null, route]) {
    const f = fixture(async () => { throw new Error('REMOTE_DIAGNOSTIC'); });
    f.settings.reviewer = reviewer;
    const { call, decision } = await f.request();
    assert.equal(decision.kind, 'cancel');
    assert.equal(f.goal.phase, 'active');
    assert.equal(f.goal.activation, 'disarmed');
    assert.deepEqual(f.cancellations[0][1], { keepInbox: true });
    assert.doesNotMatch(f.policy.presentation(call), /REMOTE_DIAGNOSTIC/);
    assert.equal((await f.policy.gate(f.exec(), allow)).info.code, 'RESEARCH_REVIEW_STOPPED');
  }
});

test('explicit resume resets the revision budget, never reuses a prior verdict', async () => {
  const f = fixture(async () => ({ report: { ...pass.report, verdict: 'revise' } }));
  f.settings.maxAutomaticRevisions = 1;
  f.append('tool/call', { name: 'update_goal', callId: 'update' });
  f.append('tool/result', { message: { toolCallId: 'update', isError: true }, error: { code: 'RESEARCH_REVIEW_REVISE' } });
  assert.equal(revisionsUsed(f.events, f.goal), 1);
  assert.equal((await f.request()).decision.kind, 'cancel');
  f.goal.revision++;
  f.goal.activation = 'armed';
  f.change('resume');
  assert.equal(revisionsUsed(f.events, f.goal), 0);
  assert.equal((await f.request()).decision.info.code, 'RESEARCH_REVIEW_REVISE');
});

test('an inbox arrival cancels the active attempt', async () => {
  const f = fixture(async (_ctx, { signal }) => {
    f.policy.onHuman(f.agent, message('Cancel this review.'));
    assert.equal(signal.aborted, true);
    return pass;
  });
  const { decision } = await f.request();
  assert.equal(decision.info.code, 'RESEARCH_REVIEW_STALE');
});

test('missing or inherited event history cannot authorize a review', async () => {
  const f = fixture();
  const events = await reviewEvents(f.agent.session);
  assert.equal(events[0].seq, 1);
  f.agent.session.readEvents = async () => events;
  await assert.rejects(reviewEvents(f.agent.session), /Missing review history/);
  assert.equal((await f.request()).decision.kind, 'cancel');
});

test('new human input during a persisted read prevents reviewer dispatch', async () => {
  let launched = false;
  const f = fixture(async () => { launched = true; return pass; });
  f.agent.session.readEvents = async (from, to) => {
    const arrival = message('Replace the request.');
    f.append('agent/inbox/spliced', { inserted: [arrival] });
    f.policy.onHuman(f.agent, arrival);
    return f.events.slice(from, to);
  };
  assert.equal((await f.request()).decision.info.code, 'RESEARCH_REVIEW_STALE');
  assert.equal(launched, false);
});
