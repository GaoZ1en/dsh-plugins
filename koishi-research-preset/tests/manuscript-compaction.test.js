import test from 'node:test';
import assert from 'node:assert/strict';
import { splitResearchConfig, buildSummaryRequest, researchSummaryInstruction, validateSummaryProfile, finalizeCheckpoint } from '../compaction-core.js';
import { MANUSCRIPT_SUMMARY_INSTRUCTION, manuscriptSummaryInstruction } from '../manuscript/summary-policy.js';
import { archiveCompactionInput } from '../compaction-evidence.js';
import { apply } from '../compaction.js';

// These are supplied text states, not a scientific calculation or model test.
const STATE = 'Review the blue and green labels in the example draft. A change to the first label was proposed, not approved. Do not edit.';
const history = { tools: [], updates: [] };
const agent = { options: { provider: 'fallback', model: 'old' }, session: {
  id: 'manuscript-route', requestHeader: () => ({ config: { provider: 'current', model: 'active' } }), toolHistory: () => history,
} };
const config = { maxTokens: 32768 };
const policy = { targetChars: 6000, maxChars: 12000 };

test('research instruction preserves current conditions, failed checks and exact archived references', () => {
  const instruction = researchSummaryInstruction();
  for (const topic of ['用户的明确要求', '边界条件', '关键公式', '失败分支', '准确来源', '使用对话的主要语言']) {
    assert.ok(instruction.includes(topic), topic);
  }
  const input = { messages: [] };
  assert.deepEqual(buildSummaryRequest(input, agent, config), buildSummaryRequest(input, agent, config, undefined, { summaryProfile: 'research' }));
});
test('profile enum defaults to research, is stripped, and rejects arbitrary prompts/objects', () => {
  for (const profile of ['research', 'manuscript']) {
    const original = Object.freeze({ summaryProfile: profile, maxTokens: 32768, summaryTargetChars: 6000, summaryMaxChars: 12000 });
    const split = splitResearchConfig(original);
    assert.equal(split.summaryProfile, profile);
    assert.deepEqual(split.engineConfig, config);
    assert.deepEqual(split.summaryPolicy, policy);
    assert.equal(original.summaryProfile, profile);
  }
  assert.equal(splitResearchConfig().summaryProfile, 'research');
  for (const profile of [null, '', 'author', 'constructor', '__proto__', 1, {}, [], () => 'prompt']) {
    assert.throws(() => splitResearchConfig({ summaryProfile: profile }), /summaryProfile/);
    assert.throws(() => validateSummaryProfile(profile), /summaryProfile/);
    assert.throws(() => buildSummaryRequest({ messages: [] }, agent, config, undefined, { summaryProfile: profile }), /summaryProfile/);
  }
  // The Host still sees and rejects unknown engine keys. No arbitrary-prompt seam.
  assert.equal(splitResearchConfig({ summaryInstruction: 'not-supported' }).engineConfig.summaryInstruction, 'not-supported');
});
test('manuscript request changes only built-in instruction, not source messages, routing or tools', () => {
  const message = Object.freeze({ role: 'user', content: [Object.freeze({ type: 'text', text: STATE })] });
  const input = Object.freeze({ messages: Object.freeze([message]), tools: Object.freeze([{ name: 'read', parameters: {} }]) });
  const signal = new AbortController().signal;
  const footer = '历史事件索引: /fixture/actual-index.txt\n历史分段原文: /fixture/actual-readable.jsonl';
  const output = buildSummaryRequest(input, agent, config, signal, { summaryProfile: 'manuscript', summaryPolicy: policy, evidenceFooter: footer });
  const research = buildSummaryRequest(input, agent, config, signal);
  assert.equal(output.messages[0], message);
  assert.equal(input.messages.length, 1);
  assert.equal(output.messages.at(-1).content[0].text, manuscriptSummaryInstruction(policy, footer));
  assert.ok(output.messages.at(-1).content[0].text.includes(MANUSCRIPT_SUMMARY_INSTRUCTION));
  assert.notEqual(output.messages.at(-1).content[0].text, research.messages.at(-1).content[0].text);
  for (const key of ['provider', 'model', 'toolHistory', 'purpose', 'sessionId', 'maxTokens', 'signal']) assert.equal(output[key], research[key]);
  assert.deepEqual(output.tools, input.tools);
  assert.notEqual(output.tools, input.tools);
  assert.match(output.messages.at(-1).content[0].text, new RegExp(`最多 ${12000 - footer.length - 2} 个`));
  assert.throws(() => manuscriptSummaryInstruction({ targetChars: 600, maxChars: 1000 }, 'x'.repeat(800)), /budget/);
});

async function fixture({ profile = 'manuscript', body = STATE, finish = { kind: 'stop' }, failStore = false, controller, missingFinish = false, extra = {} } = {}) {
  const messages = [
    { id: 'private', role: 'system', content: [{ type: 'text', text: 'PRIVATE_SYSTEM_NOT_EXPORTED' }] },
    { id: 'source', role: 'user', content: [{ type: 'text', text: STATE }] },
    { id: 'draft', role: 'assistant', content: [{ type: 'text', text: '盲读者误认为定义新量；尚未重写。不是证明核验。' }] },
  ];
  const seqs = [5, 18, 8];
  const events = new Map(messages.map((message, i) => [seqs[i], { seq: seqs[i], type: `${message.role}/message`, message }]));
  const session = {
    id: 'manuscript-adapter', surface: { nodes: seqs }, readonlyView: () => ({ readEvents: async seq => [events.get(seq)], getState: () => ({ meta: { registered: true } }) }), deriveEventMessage: event => event.message,
    requestHeader: () => ({ config: { provider: 'current', model: 'active' } }), toolHistory: () => history,
  };
  class Base { static Config = {}; constructor(ctx, cfg) { this.ctx = ctx; this.config = cfg; } }
  class LlmError extends Error { constructor(message, code, failure) { super(message); this.code = code; this.failure = failure; } }
  class Assembler {
    finish = { kind: 'stop' }; usage = { inputTokens: 10, outputTokens: 12 }; text = '';
    push(chunk) { if (chunk.type === 'text-delta') this.text += chunk.text; if (chunk.type === 'finish') this.finish = chunk.reason; }
    blocks() { return [{ type: 'text', text: this.text }]; }
  }
  const writes = [], calls = [], mounted = [];
  const entries = [
    { options: { name: '@deepseek-ai/dsh-compaction-basic' }, moduleNamespace: { BasicCompactionEngine: Base } },
    { options: { name: '@deepseek-ai/dsh-llm' }, moduleNamespace: { BlockAssembler: Assembler, LlmError } },
  ];
  const ctx = {
    loader: { *entries() { yield* entries; } },
    spillStore: { async saveText(request) {
      if (failStore) throw new Error('ENOSPC');
      writes.push(structuredClone(request));
      if (controller && writes.length === 1) controller.abort();
      return { locator: `/fixture/${request.suggestedName}`, bytes: Buffer.byteLength(request.content) };
    } },
    llm: { async *stream(options) {
      assert.equal(writes.length, 2, 'both actual artifacts must precede model request');
      calls.push(options);
      yield { type: 'text-delta', text: body };
      if (!missingFinish) yield { type: 'finish', reason: finish };
    } },
    async plugin(Implementation, cfg) {
      assert.ok(!Object.hasOwn(cfg, 'summaryProfile'));
      assert.ok(!Object.hasOwn(cfg, 'summaryTargetChars'));
      assert.ok(!Object.hasOwn(cfg, 'summaryMaxChars'));
      mounted.push(new Implementation(ctx, cfg));
    },
  };
  await apply(ctx, { summaryProfile: profile, ...config, ...extra });
  return { messages, session, ctx, writes, calls, instance: mounted[0], LlmError };
}

for (const profile of ['research', 'manuscript']) {
  test(`${profile}: adapter preserves content/privacy and uses matching fixed artifact labels`, async () => {
    const f = await fixture({ profile });
    const original = structuredClone(f.messages);
    const result = await f.instance.summarize({ messages: f.messages, tools: [{ name: 'session_event_read' }] }, { session: f.session });
    assert.deepEqual(f.messages, original);
    assert.equal(f.calls.length, 1);
    assert.equal(result.rawOutput[0].text, STATE);
    assert.match(result.summary[0].text, new RegExp(`${profile}-context-index.txt`));
    assert.doesNotMatch(result.summary[0].text, /session_event_read|context-readable.jsonl/);
    assert.ok(!f.calls[0].messages.at(-1).content[0].text.includes('context-index.txt'));
    assert.equal(result.llmStreamCall, true);
    assert.deepEqual(result.usage, { inputTokens: 10, outputTokens: 12 });
    assert.deepEqual(f.writes.map(x => x.suggestedName), [`${profile}-context-readable.jsonl`, `${profile}-context-index.txt`]);
    assert.ok(f.writes.every(x => !x.content.includes('PRIVATE_SYSTEM_NOT_EXPORTED')));
    const label = profile === 'research' ? 'Research compaction evidence' : 'Manuscript compaction evidence';
    assert.ok(f.writes.every(x => x.source.label === label));
    assert.equal(f.writes[1].content.split('\n')[0], `${label} v1`);
    const rows = f.writes[0].content.trimEnd().split('\n').map(JSON.parse);
    assert.deepEqual(rows[0], { schemaVersion: 1, kind: 'header', sessionId: f.session.id });
    assert.equal(rows.filter(x => x.kind === 'chunk' && x.eventSeq === 18 && x.field === 'text').map(x => x.text).join(''), STATE);
  });
  test(`${profile}: storage failure and cancellation do not reach summarizer`, async () => {
    const failed = await fixture({ profile, failStore: true });
    await assert.rejects(() => failed.instance.summarize({ messages: failed.messages }, { session: failed.session }), /ENOSPC/);
    assert.equal(failed.calls.length, 0);
    const controller = new AbortController();
    const cancelled = await fixture({ profile, controller });
    await assert.rejects(() => cancelled.instance.summarize({ messages: cancelled.messages }, { session: cancelled.session }, controller.signal), { name: 'AbortError' });
    assert.equal(cancelled.writes.length, 1);
    assert.equal(cancelled.calls.length, 0);
  });
  test(`${profile}: incomplete or oversized summaries cannot succeed or trigger hidden retries`, async () => {
    for (const variation of [
      { missingFinish: true },
      { finish: { kind: 'max-tokens' } },
      { finish: { kind: 'error', failure: { code: 'TRANSPORT', message: 'terminated' } } },
      { body: '' },
      { body: 'a'.repeat(3000), extra: { summaryTargetChars: 600, summaryMaxChars: 1200 } },
    ]) {
      const f = await fixture({ profile, ...variation });
      const original = structuredClone(f.messages);
      await assert.rejects(() => f.instance.summarize({ messages: f.messages }, { session: f.session }));
      assert.equal(f.calls.length, 1);
      assert.deepEqual(f.messages, original);
    }
  });
}
test('invalid profile is rejected before archive writes or mounting Host engine', async () => {
  await assert.rejects(() => apply({}, { summaryProfile: 'custom' }), /summaryProfile/);
  let writes = 0;
  await assert.rejects(() => archiveCompactionInput({ summaryProfile: '../custom', store: { saveText() { writes++; } } }), /summaryProfile/);
  assert.equal(writes, 0);
});
test('manuscript summary retains actual footer without altering raw returned content', () => {
  const output = { summary: [{ type: 'text', text: STATE }], rawOutput: [{ type: 'text', text: STATE }] };
  const footer = '历史事件索引: /fixture/manuscript-context-index.txt';
  const result = finalizeCheckpoint(output, footer, policy);
  assert.equal(result.rawOutput, output.rawOutput);
  assert.equal(result.summary[0].text, STATE + '\n\n' + footer);
  assert.equal(output.summary[0].text, STATE);
});
