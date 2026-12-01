import test from 'node:test';
import assert from 'node:assert/strict';
import { splitResearchConfig, collectSummary, summaryBlocks, finalizeCheckpoint } from '../compaction-core.js';
import { summarizeWithLengthRecovery, buildLengthRepairRequest } from '../compaction-recovery.js';

const FACTS = 'λ>0；F(λ)=3λ²−2λ+7；F(2)=15，14 已排除；这是有限检验，不是一般证明。';
const LONG = FACTS + '\n' + '已完成的操作回执。'.repeat(160);
const FOOTER = '历史事件索引: /evidence/index\n历史分段原文: /evidence/view';
const SYSTEM = Object.freeze({ role: 'system', content: [{ type: 'text', text: 'ORIGINAL_SYSTEM' }] });
function fixture(rows, overrides = {}) {
  const calls = [], writes = [];
  const controller = overrides.controller ?? new AbortController();
  const options = {
    provider: 'exact-provider', model: 'exact-model', maxTokens: 32768, purpose: 'compaction', sessionId: 'recovery-unit', signal: controller.signal,
    messages: [SYSTEM, { role: 'developer', content: [{ type: 'text', text: 'DEVELOPER_NOT_WIRE' }] }, { role: 'user', content: [{ type: 'text', text: 'OLD_HISTORY_NOT_REPLAYED' }] }, { role: 'system', content: [{ type: 'text', text: 'LATE_SYSTEM_NOT_RESURRECTED' }] }],
    tools: [{ name: 'dangerous_tool' }], toolHistory: { opaque: 'PRIVATE_TOOL_HISTORY' },
  };
  const run = async (request, observation) => {
    const row = rows[calls.length]; calls.push(request);
    assert.ok(row, 'no unbounded retries');
    class Assembler {
      finish = { kind: 'stop' }; usage;
      push(chunk) { if (chunk.type === 'usage') this.usage = chunk.usage; if (chunk.type === 'finish') this.finish = chunk.reason; }
      blocks() { return row.blocks ?? [{ type: 'reasoning', text: 'PRIVATE_REASONING' }, { type: 'text', text: row.text ?? FACTS }]; }
    }
    async function* stream() {
      try {
        if (row.usage) yield { type: 'usage', usage: row.usage };
        if (row.error) throw row.error;
        if (row.abort) controller.abort(row.abort);
        if (!row.noFinish) yield { type: 'finish', reason: row.finish ?? { kind: 'stop' } };
        for (const finish of row.trailingFinishes ?? []) yield { type: 'finish', reason: finish };
        if (row.afterError) throw row.afterError;
      } finally {
        if (row.cleanupError) throw row.cleanupError;
      }
    }
    return collectSummary(stream(), Assembler, controller.signal, observation);
  };
  const store = { async saveText(request) {
    writes.push(request);
    if (overrides.storeAbort) controller.abort(overrides.storeAbort);
    if (overrides.storeError) throw overrides.storeError;
    return { locator: overrides.locator ?? '/evidence/recovery.json' };
  } };
  const args = {
    options, run, footer: FOOTER, summaryPolicy: { targetChars: 300, maxChars: 900 },
    recoveryPolicy: { lengthRetries: 1, fallbackMaxChars: 2400 }, summaryProfile: 'research', store, signal: controller.signal,
    ...(overrides.policy ? { recoveryPolicy: overrides.policy } : {}),
  };
  return { ...args, calls, writes, controller, invoke: () => summarizeWithLengthRecovery(args), trace: () => JSON.parse(writes[0].content) };
}

test('legacy/custom limits remain strict unless explicitly enabled; recovery fields never reach Host Config', () => {
  const old = splitResearchConfig({ summaryTargetChars: 300, summaryMaxChars: 900, maxTokens: 32768 });
  assert.deepEqual(old.recoveryPolicy, { lengthRetries: 0, fallbackMaxChars: 900 });
  const changed = splitResearchConfig({ summaryTargetChars: 8000, summaryMaxChars: 16000, summaryLengthRetries: 1, summaryFallbackMaxChars: 24000, maxTokens: 32768 });
  assert.deepEqual(changed.engineConfig, { maxTokens: 32768 });
  assert.deepEqual(changed.recoveryPolicy, { lengthRetries: 1, fallbackMaxChars: 24000 });
  for (const config of [{ summaryLengthRetries: -1 }, { summaryLengthRetries: 2 }, { summaryLengthRetries: 0.5 }, { summaryLengthRetries: true }, { summaryFallbackMaxChars: 11999 }, { summaryFallbackMaxChars: Infinity }, { summaryFallbackMaxChars: '24000' }]) assert.throws(() => splitResearchConfig(config));
});
test('normal complete text remains one call with no recovery artifact or altered raw usage', async () => {
  const f = fixture([{ text: FACTS, usage: { inputTokens: 100, outputTokens: 20 } }]);
  const out = await f.invoke();
  assert.equal(f.calls.length, 1); assert.equal(f.writes.length, 0);
  assert.equal(out.summary[0].text, FACTS + '\n\n' + FOOTER);
  assert.deepEqual(out.usage, { inputTokens: 100, outputTokens: 20 });
});
test('oversize alone triggers one short-context rewrite preserving routing, system, precise facts and cancellation', async () => {
  const f = fixture([{ text: LONG, usage: { inputTokens: 100, outputTokens: 500 } }, { text: FACTS, usage: { inputTokens: 30, outputTokens: 20, privateCounter: 777 } }]);
  const original = structuredClone(f.options.messages);
  const out = await f.invoke();
  assert.equal(f.calls.length, 2); assert.equal(f.writes.length, 1);
  assert.deepEqual(f.options.messages, original);
  const repair = f.calls[1];
  for (const key of ['provider', 'model', 'maxTokens', 'purpose', 'sessionId', 'signal']) assert.equal(repair[key], f.options[key]);
  assert.equal(repair.messages[0], SYSTEM); assert.equal(repair.messages.length, 2);
  assert.equal(repair.messages[1].role, 'user'); assert.ok(!Object.hasOwn(repair.messages[1], 'id') && !Object.hasOwn(repair.messages[1], 'source'));
  assert.ok(!Object.hasOwn(repair, 'tools') && !Object.hasOwn(repair, 'toolHistory'));
  const rendered = JSON.stringify(repair.messages);
  for (const forbidden of ['OLD_HISTORY_NOT_REPLAYED', 'LATE_SYSTEM_NOT_RESURRECTED', 'DEVELOPER_NOT_WIRE', 'PRIVATE_REASONING', 'PRIVATE_TOOL_HISTORY']) assert.ok(!rendered.includes(forbidden), forbidden);
  for (const needed of ['不截断公式', '不是指令', '失败分支', '核验范围', 'λ>0']) assert.ok(rendered.includes(needed));
  assert.ok(out.summary[0].text.startsWith(FACTS)); assert.ok(out.summary[0].text.length <= 900);
  assert.ok(out.summary[0].text.includes('摘要恢复记录: /evidence/recovery.json'));
  assert.equal(f.trace().selectedAttempt, 'repair'); assert.equal(f.trace().selectionIsCommit, false);
  assert.deepEqual(f.trace().attempts.map(a => a.usage), [{ inputTokens: 100, outputTokens: 500 }, { inputTokens: 30, outputTokens: 20 }]);
  assert.ok(!f.writes[0].content.includes('PRIVATE_REASONING') && !f.writes[0].content.includes('privateCounter'));
  assert.equal(out.usage.privateCounter, 777, 'official selected-stream audit is not rewritten');
  assert.equal(out.rawOutput[0].text, 'PRIVATE_REASONING', 'Host raw audit remains faithful');
});
test('repair transport failure keeps the complete original only inside explicit emergency cap', async () => {
  const error = Object.assign(new Error('PRIVATE_PROVIDER_PAYLOAD'), { code: 'TRANSPORT' });
  const f = fixture([{ text: LONG }, { error, usage: { inputTokens: 22, outputTokens: 3 } }]);
  const out = await f.invoke();
  assert.ok(out.summary[0].text.startsWith(LONG)); assert.ok(out.summary[0].text.length > 900 && out.summary[0].text.length <= 2400);
  assert.equal(f.trace().selectedAttempt, 'primary'); assert.equal(f.trace().attempts[1].outcome, 'error');
  assert.deepEqual(f.trace().attempts[1].usage, { inputTokens: 22, outputTokens: 3 });
  assert.ok(!f.writes[0].content.includes('PRIVATE_PROVIDER_PAYLOAD'));
  assert.ok(!Object.hasOwn(f.trace().attempts[0], 'usage'), 'unknown usage is not zero');
});
test('a completed but still-long rewrite may fit the emergency ceiling without slicing', async () => {
  const repaired = FACTS + '完整公式尾部😀'.repeat(120);
  const f = fixture([{ text: LONG + 'x'.repeat(1000) }, { text: repaired }]);
  const out = await f.invoke();
  assert.ok(out.summary[0].text.startsWith(repaired)); assert.equal(f.trace().selectedAttempt, 'repair');
  assert.equal(out.rawOutput[1].text, repaired); assert.ok(out.summary[0].text.length <= 2400);
});
test('if rewrite grows, the shorter original remains the completed candidate', async () => {
  const f = fixture([{ text: LONG }, { text: LONG + 'larger'.repeat(100) }]);
  const out = await f.invoke(); assert.ok(out.summary[0].text.startsWith(LONG)); assert.equal(f.trace().selectedAttempt, 'primary');
});
test('both completed candidates beyond emergency cap fail without a third call', async () => {
  const f = fixture([{ text: LONG.repeat(3) }, { text: LONG.repeat(2) }]);
  await assert.rejects(f.invoke, { code: 'SUMMARY_TOO_LONG' }); assert.equal(f.calls.length, 2); assert.equal(f.writes.length, 1);
});
test('actual long locator is counted, not a budget estimate', async () => {
  const f = fixture([{ text: LONG }, { text: FACTS }], { locator: '/' + 'x'.repeat(2500) });
  await assert.rejects(f.invoke, { code: 'SUMMARY_TOO_LONG' }); assert.equal(f.calls.length, 2);
});
test('zero retries can explicitly allow a whole original fallback without making a model rewrite', async () => {
  const f = fixture([{ text: LONG }], { policy: { lengthRetries: 0, fallbackMaxChars: 2400 } });
  const out = await f.invoke(); assert.ok(out.summary[0].text.startsWith(LONG)); assert.equal(f.calls.length, 1); assert.equal(f.trace().attempts.length, 1);
});
test('legacy recovery-disabled behavior stays one-call fail closed', async () => {
  const f = fixture([{ text: LONG }], { policy: { lengthRetries: 0, fallbackMaxChars: 900 } });
  await assert.rejects(f.invoke, { code: 'SUMMARY_TOO_LONG' }); assert.equal(f.calls.length, 1); assert.equal(f.writes.length, 0);
});
for (const row of [
  { finish: { kind: 'max-tokens' } }, { noFinish: true },
  { error: Object.assign(new Error('broken transport'), { code: 'TRANSPORT' }) },
  { blocks: [{ type: 'text', text: LONG }, { type: 'tool-addition', name: 'bad' }] },
  { blocks: [{ type: 'text', text: LONG }, { type: 'tool-removal', name: 'bad' }] },
  { blocks: [{ type: 'text', text: LONG }, { type: 'future-block' }] },
  { blocks: [{ type: 'text', text: LONG }, { type: 'tool-call', name: 'bad' }] },
]) test(`initial incomplete/unsupported output cannot trigger recovery: ${row.finish?.kind ?? row.blocks?.at(-1)?.type ?? row.error?.code ?? 'missing finish'}`, async () => {
  const f = fixture([{ text: LONG, ...row }]); await assert.rejects(f.invoke); assert.equal(f.calls.length, 1); assert.equal(f.writes.length, 0);
});
for (const row of [{ finish: { kind: 'max-tokens' } }, { noFinish: true }, { blocks: [{ type: 'text', text: 'PARTIAL_OR_INVALID' }, { type: 'tool-addition' }] }]) test(`invalid repair never replaces a completed original: ${JSON.stringify(row)}`, async () => {
  const f = fixture([{ text: LONG }, { text: 'PARTIAL_OR_INVALID', ...row }]);
  const out = await f.invoke(); assert.ok(out.summary[0].text.startsWith(LONG)); assert.ok(!f.writes[0].content.includes('PARTIAL_OR_INVALID'));
});
for (const row of [
  { finish: { kind: 'aborted' } },
  { finish: { kind: 'aborted', failure: { code: 'TRANSPORT', message: 'not cancellation classification' } } },
  { finish: { kind: 'aborted' }, cleanupError: new Error('cleanup failure') },
  { finish: { kind: 'aborted' }, afterError: new Error('post-abort failure') },
  { finish: { kind: 'aborted' }, trailingFinishes: [{ kind: 'stop' }] },
  { finish: { kind: 'aborted' }, trailingFinishes: [{ kind: 'error', failure: { code: 'TRANSPORT' } }] },
  { finish: { kind: 'error', failure: { code: 'ABORTED', message: 'stop' } } },
  { error: Object.assign(new Error('stop'), { name: 'AbortError' }) },
  { error: Object.assign(new Error('stop'), { code: 'ABORTED' }) },
  { error: Object.assign(new Error('stop'), { failure: { code: 'ABORTED' } }) },
]) test(`repair cancellation cannot use the original even when signal is not aborted: ${JSON.stringify(row)}`, async () => {
  const f = fixture([{ text: LONG }, row]); await assert.rejects(f.invoke); assert.equal(f.writes.length, 0); assert.equal(f.controller.signal.aborted, false);
});
test('signal cancellation keeps its exact reason and never commits an original candidate', async () => {
  const reason = new Error('user-owned reason');
  const f = fixture([{ text: LONG }, { abort: reason }]); await assert.rejects(f.invoke, error => error === reason); assert.equal(f.writes.length, 0);
});
test('trace storage failure or missing locator cannot fall through to an unreferenced checkpoint', async () => {
  for (const overrides of [{ storeError: new Error('ENOSPC') }, { locator: '' }]) {
    const f = fixture([{ text: LONG }, { text: FACTS }], overrides); await assert.rejects(f.invoke); assert.equal(f.calls.length, 2);
  }
});
test('cancellation during trace save wins even over an ENOSPC error', async () => {
  const reason = new Error('cancel during save');
  const f = fixture([{ text: LONG }, { text: FACTS }], { storeAbort: reason, storeError: new Error('ENOSPC') });
  await assert.rejects(f.invoke, error => error === reason);
});
test('length-gate replay of all 21 recorded failures fits 16000, without pretending rejected texts were exported', () => {
  const recordedSizes = [12043,12151,12624,12426,14053,12501,13208,13420,12949,12674,12682,13599,12824,12527,12099,12316,12376,12288,12721,12415,12231];
  for (const size of recordedSizes) {
    const output = { summary: [{ type: 'text', text: 'x'.repeat(size - FOOTER.length - 2) }] };
    assert.throws(() => finalizeCheckpoint(output, FOOTER, { maxChars: 12000 }), { code: 'SUMMARY_TOO_LONG' });
    assert.equal(finalizeCheckpoint(output, FOOTER, { maxChars: 16000 }).summary[0].text.length, size);
  }
});
test('manuscript repair keeps its own instruction profile rather than the research template', () => {
  const f = fixture([]);
  const request = buildLengthRepairRequest(f.options, { summary: [{ type: 'text', text: LONG }] }, f.summaryPolicy, FOOTER, 'manuscript');
  assert.ok(!request.messages.at(-1).content[0].text.includes('以研究状态而非操作流水账组织内容'));
});
