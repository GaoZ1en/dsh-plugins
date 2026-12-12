import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

export const name = 'koishi-research-reviewer';
export const inject = ['tools', 'systemPrompt'];
export const REVIEWER_PRESET = name;
const ROLE_TOOLS = ['review_read', 'review_search', 'review_edit'];
const CAPTURE = 'structured_output';
const REVIEW_LABEL = 'Research completion review';
const runs = new Map();

const nonempty = (s, max = 16_384) => typeof s === 'string' && s.length <= max && s.trim().length !== 0;
const safeId = id => typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,239}$/.test(id);
const string = { type: 'string' };
const integer = { type: 'integer' };
const object = (properties, required = Object.keys(properties)) => ({ type: 'object', properties, required, additionalProperties: false });
const array = items => ({ type: 'array', items });
const statuses = ['satisfied', 'missing', 'unsupported', 'unverifiable'];
const verdicts = ['pass', 'revise', 'unverifiable'];
const REVIEW_RESULT_SCHEMA = object({
  verdict: { type: 'string', enum: verdicts },
  requirements: array(object({ id: string, source: string, requirement: string, status: { type: 'string', enum: statuses }, evidence: array(string) })),
  blockers: array(object({ requirementId: string, location: string, finding: string, resolution: string, verification: string })),
  verificationScope: string,
});

export class ReviewerError extends Error {
  constructor(code, message, options) { super(message, options); this.name = 'ReviewerError'; this.code = code; }
}
const invalid = message => new ReviewerError('REVIEW_INVALID_REPORT', message);
const keysAre = (value, keys) => !!value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value, k));

function fields(value, names) {
  return Object.fromEntries(names.filter(name => value?.[name] !== undefined).map(name => [name, value[name]]));
}

const INDEX = 'index';

// The reviewer receives a new scoped capability table for each attempt. Nothing
// resolves paths, follows citations, or looks up a previous child by name.
function preparePacket(packet) {
  const { input, packetId } = packet ?? {};
  if (!nonempty(packetId, 256) || !Array.isArray(input?.requirements) || !input.requirements.length ||
      input.artifacts?.length !== 1 || input.artifacts[0].id !== 'chat') {
    throw new ReviewerError('REVIEW_INVALID_PACKET', 'Missing text submission or human requirements.');
  }
  const trusted = new Map();
  const files = new Map();
  for (const item of input.requirements) {
    if (!safeId(item.id) || !safeId(item.source) || ['chat', INDEX].includes(item.source) ||
        trusted.has(item.id) || files.has(item.source) || !nonempty(item.text, 262144)) {
      throw new ReviewerError('REVIEW_INVALID_PACKET', 'Invalid or duplicate requirement.');
    }
    trusted.set(item.id, item);
    files.set(item.source, { text: item.text });
  }
  const text = packet.files?.get('chat');
  if (!nonempty(text, 262144)) throw new ReviewerError('REVIEW_INVALID_PACKET', 'Missing chat candidate.');
  files.set('chat', { text });
  const index = {
    requirements: input.requirements.map(({id, source}) => ({ id, source })),
    artifacts: [{ id: 'chat', kind: 'chat', format: 'text', repairable: true }],
    submission: fields(input.submission, ['claims', 'arguments']),
  };
  return { opening: 'Check this submission. Begin with review_read on the index.', index, files, trusted, packetId };
}

function sourceFor(run, id) {
  let base = id;
  while (base.length) {
    if (run.trusted.has(base)) return run.trusted.get(base);
    const split = base.lastIndexOf('.');
    if (split < 0) break;
    base = base.slice(0, split);
  }
}

function validateReport(report, run, captureStep) {
  const fail = detail => { throw invalid(detail); };
  if (!keysAre(report, ['verdict', 'requirements', 'blockers', 'verificationScope'])
    || !verdicts.includes(report.verdict) || !nonempty(report.verificationScope, 4000)
    || !Array.isArray(report.requirements) || report.requirements.length > 512
    || !Array.isArray(report.blockers) || report.blockers.length > 512) fail('Invalid review result fields.');

  const { verdict } = report;
  const reported = new Map();
  const covered = new Set();
  for (const row of report.requirements) {
    if (!keysAre(row, ['id', 'source', 'requirement', 'status', 'evidence']) || !safeId(row.id)
      || reported.has(row.id) || !nonempty(row.requirement) || !statuses.includes(row.status)
      || !Array.isArray(row.evidence) || row.evidence.length > 128 || new Set(row.evidence).size !== row.evidence.length) {
      fail('Invalid or duplicate requirement row.');
    }
    const base = sourceFor(run, row.id);
    if (!base || row.source !== base.source) fail(`Unknown or mismatched requirement source for ${row.id}.`);
    covered.add(base.id);
    reported.set(row.id, row);
    let hasSupport = false;
    for (const ref of row.evidence) {
      const evidence = typeof ref === 'string' ? run.citable.get(ref) : undefined;
      if (!evidence || evidence.producedIn === captureStep) {
        fail(`Evidence reference was not returned by a successful tool call in an earlier step: ${String(ref).slice(0, 200)}.`);
      }
      if (evidence.id === 'chat') hasSupport = true;
    }
    if (row.status === 'satisfied' && (!run.readIds.has(row.source) || run.readIds.get(row.source) === captureStep || !hasSupport)) {
      fail(`Satisfied requirement ${row.id} needs its original source read and a supporting evidence reference.`);
    }
  }
  if ([...run.trusted.values()].some(requirement => requirement.required !== false && !covered.has(requirement.id))) {
    fail('The report omits at least one required human source.');
  }
  const confirmation = [...reported.values()].some(row => row.status === 'missing' || row.status === 'unsupported');
  const uncertain = [...reported.values()].some(row => row.status === 'unverifiable');
  const blocked = new Set();
  for (const row of report.blockers) {
    if (!keysAre(row, ['requirementId', 'location', 'finding', 'resolution', 'verification'])
      || Object.values(row).some(value => !nonempty(value))) fail('Invalid blocker row.');
    const requirement = reported.get(row.requirementId);
    if (!requirement || requirement.status === 'satisfied') fail('A blocker must name an unsatisfied requirement.');
    const cited = run.citable.get(row.location);
    if ((!cited || cited.producedIn === captureStep) && row.location !== requirement.source) {
      fail(`Blocker location is not a read reference, cited source, or applicable gap: ${row.requirementId}.`);
    }
    blocked.add(row.requirementId);
  }
  for (const row of reported.values()) if (row.status !== 'satisfied' && !blocked.has(row.id)) fail(`Unexplained requirement: ${row.id}.`);
  if (verdict === 'pass') {
    if (confirmation || uncertain || blocked.size) fail('Pass contains blockers.');
  } else if (verdict === 'revise' ? !confirmation : confirmation || !uncertain) {
    fail('Verdict does not match the confirmed failures and verification gaps.');
  }
  return structuredClone(report);
}

function textRead(file, offset, limit, column) {
  const lines = file.text.split(/\r?\n/);
  const out = [];
  const continued = [];
  let bytes = 0;
  for (let i = offset - 1; i < Math.min(lines.length, offset - 1 + limit); i++) {
    const line = lines[i];
    const start = i === offset - 1 ? (column ?? 1) - 1 : 0;
    if (start > line.length || (start > 0 && start === line.length)) throw new Error('Column lies beyond the captured line.');
    let end = Math.min(start + 4_000, line.length);
    // Keep the end of a page away from the middle of a Unicode surrogate pair.
    if (end < line.length && /[\uDC00-\uDFFF]/.test(line[end])) end--;
    const trailing = end < line.length;
    const chunk = line.slice(start, end) + (trailing ? ' … [line continues]' : '');
    bytes += Buffer.byteLength(chunk);
    if (out.length && bytes > 20_000) break;
    if (trailing) continued.push({ line: i + 1, nextColumn: end + 1 });
    out.push(chunk);
  }
  return { lines: out, totalLines: lines.length, offset, end: offset + out.length - 1,
    ...(column === undefined ? {} : { column }), ...(continued.length ? { continued } : {}) };
}

const render = value => [{ type: 'text', text: JSON.stringify(value) }];
const output = { schema: { type: 'object' }, render: (_args, value) => render(value) };
const readParameters = object({ id: string, offset: integer, limit: integer, column: integer }, ['id']);
const searchParameters = object({ query: string, id: string, limit: integer }, ['query']);
const range = (value, fallback, max = Number.MAX_SAFE_INTEGER) => {
  if (value === undefined) return fallback;
  if (!Number.isSafeInteger(value) || value <= 0 || value > max) throw new Error(`Expected a positive integer no greater than ${max}.`);
  return value;
};
const argsWith = (args, fields) => {
  if (!args || typeof args !== 'object' || Array.isArray(args) || Object.keys(args).some(key => !fields.includes(key))) {
    throw new Error('Invalid reviewer tool arguments.');
  }
};

function reviewerRole(agent, owner, bind = false) {
  const run = runs.get(agent?.id);
  const header = agent?.session?.header;
  if (!run || run.signal.aborted || header?.id !== run.sessionId || header?.parentSession !== run.parentId
    || header?.agentPreset !== REVIEWER_PRESET || header?.origin !== 'subagent'
    || (run.child && run.child !== agent) || (run.owner && run.owner !== owner)) return;
  if (bind && !run.child) {
    run.child = agent;
    run.owner = owner;
    owner.active.add(run);
  }
  return run;
}

function routeMatches(run, agent) {
  return matchesModel(run, agent.session.requestHeader?.()?.config);
}

function matchesModel(run, route) {
  return !!route && route.provider === run.model.provider && route.model === run.model.model
    && (run.model.reasoningEffort === undefined || route.reasoningEffort === run.model.reasoningEffort);
}

const deny = (reason, code = 'REVIEW_TOOL_DENIED') => ({ reason, info: { name: 'ReviewerError', code } });

export function apply(ctx) {
  const owner = { active: new Set() };
  const tools = ctx.tools;
  const definitions = new Map();
  const prompt = readFileSync(new URL('./prompts/research-reviewer.md', import.meta.url), 'utf8');
  for (const [part, section, text] of [
    ['prefix', 'DEPLOYMENT_PERSONA_PREFIX', prompt], ['suffix', 'DEPLOYMENT_PERSONA_SUFFIX', ''],
  ]) {
    ctx.systemPrompt.section({ name: `deployment:persona-${part}`, order: ctx.systemPrompt.getSectionOrder(section), text, interpolate: false,
      ...(part === 'prefix' ? { complete: true } : {}) });
  }
  ctx.systemPrompt.suppressRuntimeContext();
  ctx.effect(() => () => {
    for (const run of owner.active) run.controller.abort(new ReviewerError('REVIEW_PRESET_UNLOADED', 'Reviewer preset was unloaded.'));
  });

  // `restrict` is model-facing only. Keep the complement current without
  // masking definitions inherited by the real child from this preset's layer.
  const hidden = new Set();
  const hideGlobals = () => {
    const extra = tools.schemas().map(schema => schema.name).filter(key => !ROLE_TOOLS.includes(key)
      && key !== CAPTURE && !hidden.has(key));
    for (const key of extra) hidden.add(key);
    if (!extra.length) return;
    try { tools.restrict({ deny: extra }); } catch (error) {
      for (const key of extra) hidden.delete(key);
      throw error;
    }
  };
  ctx.on('tools/change', hideGlobals);
  hideGlobals();

  ctx.on('agent/created', ({ agent }) => {
    const run = reviewerRole(agent, owner, true);
    if (run) agent.model.select(run.model);
  });
  ctx.on('agent/pre-step', async (event, next) => {
    const run = reviewerRole(event.agent, owner, true);
    if (!run) return { kind: 'reject' };
    const { modelSelection } = event;
    // Check the route before the very first model request, not just at tool time.
    if (!matchesModel(run, modelSelection)) {
      run.routeMismatch = true;
      return { kind: 'reject' };
    }
    // A fresh review cannot be steered with another agent's messages or a
    // second user request once the designated opening has been admitted.
    if (event.messages.some(message => ['agent-message', 'agent-relay'].includes(message.source?.kind))) return { kind: 'reject' };
    if (run.turn !== undefined) return run.turn === event.turn && !event.messages.some(message => message.source?.kind === 'user')
      ? next() : { kind: 'reject' };
    const task = event.messages.find(message => message.source?.kind === 'user' &&
      message.content?.some(block => block.type === 'text' && block.text === run.prompt[0].text));
    if (!task) return { kind: 'reject' };
    const decision = await next();
    if (decision.kind !== 'enter' || !decision.messages.some(message => message.id === task.id)) return { kind: 'reject' };
    run.signal.throwIfAborted();
    event.signal?.throwIfAborted();
    run.turn = event.turn;
    run.claimedId = task.id;
    return decision;
  });

  function add(name, description, parameters, handler) {
    const definition = { name, description, parameters, output, async execute(args, exec) {
      const run = reviewerRole(exec.agent, owner);
      exec.signal.throwIfAborted();
      if (!run || run.child !== exec.agent || !routeMatches(run, exec.agent) || !run.admitted.has(exec.token)) {
        throw new Error('No active reviewer execution authorized this tool call.');
      }
      if (run.evidence.calls.length >= 128) throw new Error('This review has reached its tool-call limit.');
      const entry = { tool: name, callId: exec.callId, state: 'started' };
      run.evidence.calls.push(entry);
      try {
        const { value, citation, apply } = await handler(run, args, exec);
        exec.signal.throwIfAborted();
        run.signal.throwIfAborted();
        run.pending.set(exec, { entry, value, citation, apply });
        return value;
      } catch (error) {
        entry.state = 'failed';
        throw error;
      }
    } };
    definitions.set(name, definition);
    tools.register(definition, { when: ({ agent }) => reviewerRole(agent, owner, true) !== undefined });
  }

  add('review_read', 'Use id "index" to list the current task sources, submitted drafts and available evidence. Read an item by its id to get its text and a citation.', readParameters,
    async (run, args, exec) => {
      argsWith(args, ['id', 'offset', 'limit', 'column']);
      if (args.id === INDEX) {
        if (Object.keys(args).length !== 1) throw new Error('Read the index with id only.');
        return { value: run.index };
      }
      const file = run.files.get(args.id);
      if (!file) throw new Error('No readable captured text with that id in this review. Paths and live reads are unavailable.');
      const column = range(args.column, undefined);
      const page = textRead(file, range(args.offset, 1), range(args.limit, column ? 1 : 80, 120), column);
      if (!page.lines.length) throw new Error('Offset lies beyond the captured text.');
      const revision = file.revision ? `:edit${file.revision}` : '';
      const ref = `read:${args.id}:${page.offset}-${page.end}${column === undefined ? '' : `:col${column}`}${revision}`;
      return { value: { ref, id: args.id, ...page },
        citation: { id: args.id, ref } };
    });

  add('review_edit', 'Correct an approved text deliverable in the current review. Replace one exact passage, then reread the corrected text before submitting your verdict.',
    object({ id: string, old_text: string, new_text: string }), (run, args) => {
      argsWith(args, ['id', 'old_text', 'new_text']);
      const { id, old_text: old, new_text: replacement } = args;
      const file = run.files.get(id);
      if (id !== 'chat' || !file) throw new Error('Only the submitted chat draft is editable.');
      if (!run.readIds.has(id)) throw new Error('Read the relevant passage before editing.');
      if (typeof old !== 'string' || !old.length || old.length > 100_000 || typeof replacement !== 'string'
        || replacement.length > 100_000 || replacement === old || !replacement.isWellFormed()) throw new Error('Provide one exact old passage and its replacement.');
      const start = file.text.indexOf(old);
      if (start < 0 || file.text.indexOf(old, start + 1) !== -1) throw new Error('The old passage must occur exactly once in the deliverable.');
      const text = file.text.slice(0, start) + replacement + file.text.slice(start + old.length);
      if (!text.trim() || text.includes('\0') || Buffer.byteLength(text) > 256 * 1024) {
        throw new Error('The corrected deliverable must be nonempty text within the submission limit.');
      }
      return { value: { id, amended: true }, apply() {
        run.files.set(id, { text, revision: (file.revision ?? 0) + 1 });
        run.repairs.set(id, text);
        run.readIds.delete(id);
        for (const [ref, citation] of run.citable) if (citation.id === id) run.citable.delete(ref);
      } };
    });

  add('review_search', 'Find a literal string in the current review text. Use returned ids and line numbers with review_read for citable evidence.', searchParameters,
    (run, args) => {
      argsWith(args, ['id', 'query', 'limit']);
      if (!nonempty(args.query, 240) || /[\r\n]/.test(args.query)) throw new Error('Search needs a nonempty single-line literal.');
      if (args.id !== undefined && !run.files.has(args.id)) throw new Error('No readable captured text with that id.');
      const matches = [];
      const limit = range(args.limit, 20, 40);
      const entries = args.id === undefined ? run.files : [[args.id, run.files.get(args.id)]];
      let truncated = false;
      outer: for (const [id, file] of entries) {
        const lines = file.text.split(/\r?\n/);
        for (let i = 0; i < lines.length; i++) {
          const index = lines[i].indexOf(args.query);
          if (index < 0) continue;
          if (matches.length >= limit) { truncated = true; break outer; }
          const start = Math.max(0, index - 150);
          matches.push({ id, line: i + 1, excerpt: lines[i].slice(start, start + 500) });
        }
      }
      return { value: { matches, truncated } };
    });

  const capture = {
    name: CAPTURE,
    description: 'Submit the final structured verdict for the current review and end this review turn.',
    parameters: REVIEW_RESULT_SCHEMA,
    output: { schema: object({ recorded: { type: 'boolean', const: true } }),
      render: () => [{ type: 'text', text: 'Structured output recorded.' }] },
    async execute(args, exec) {
      const run = reviewerRole(exec.agent, owner);
      if (!run?.captures.has(exec)) throw invalid('No current review accepts this result.');
      exec.concludeTurn();
      return { recorded: true };
    },
  };
  tools.register(capture, { when: ({ agent }) => reviewerRole(agent, owner, true) !== undefined });
  tools.guard(exec => {
    const run = reviewerRole(exec.agent, owner, true);
    if (!run || run.turn === undefined || !exec.toolSet || exec.parent !== undefined || exec.signal.aborted) return deny('Tool call is outside an authorized reviewer model step.');
    if (run.capture) return deny('The verdict for this review was already submitted.');
    if (!routeMatches(run, exec.agent)) {
      run.routeMismatch = true;
      return deny('Reviewer model does not match its fixed host route.', 'REVIEW_ROUTE_MISMATCH');
    }
    const definition = tools.executable(exec.name, exec.agent, exec.toolSet);
    if (exec.name === CAPTURE && definition === capture) {
      try {
        if ([...run.repairs.keys()].some(id => !run.readIds.has(id) || run.readIds.get(id) === exec.toolSet)) {
          throw invalid('Reread each edited deliverable in an earlier step before submitting your verdict.');
        }
        run.captures.set(exec, validateReport(exec.arguments, run, exec.toolSet));
      } catch (error) { return deny(error.message, error.code); }
      return undefined;
    }
    if (definition && definition === definitions.get(exec.name)) {
      run.admitted.add(exec.token);
      return undefined;
    }
    run.evidence.denied.push({ name: exec.name, callId: exec.callId });
    return deny('This capability is not allowed in the dedicated research reviewer.');
  });

  ctx.on('tools/result', (exec, result) => {
    const run = runs.get(exec.agent?.id);
    if (!run || run.child !== exec.agent || run.owner !== owner) return;
    run.admitted.delete(exec.token);
    if (run.captures.has(exec)) {
      if (!result.isError && result.value?.recorded === true) run.capture = run.captures.get(exec);
      run.captures.delete(exec);
    }
    const entry = run.pending.get(exec);
    if (!entry) return;
    run.pending.delete(exec);
    const expected = render(entry.value)[0].text;
    const delivered = !result.isError && result.content.some(block => block.type === 'text' && block.text === expected);
    entry.entry.state = delivered ? 'delivered' : 'not-delivered';
    if (delivered) {
      entry.apply?.();
      if (entry.citation) {
        if (!run.citable.has(entry.citation.ref)) {
          run.citable.set(entry.citation.ref, { ...entry.citation, producedIn: exec.toolSet });
        }
        if (!run.readIds.has(entry.citation.id)) run.readIds.set(entry.citation.id, exec.toolSet);
      }
    }
  });
}

function reviewConfig(config) {
  const { reviewer, reviewTimeoutMs } = config ?? {};
  if (!nonempty(reviewer?.provider, 256) || !nonempty(reviewer?.model, 256)
    || (reviewer.reasoningEffort !== undefined && !nonempty(reviewer.reasoningEffort, 128))
    || (reviewTimeoutMs !== undefined && (!Number.isSafeInteger(reviewTimeoutMs) || reviewTimeoutMs < 1 || reviewTimeoutMs > 2_147_483_647))) {
    throw new ReviewerError('REVIEW_CONFIG', 'Configure a fixed reviewer provider/model, optional reasoning effort and valid review deadline.');
  }
  // An explicit undefined overrides same-route parent effort in rc.5's spread.
  return { model: { provider: reviewer.provider, model: reviewer.model, reasoningEffort: reviewer.reasoningEffort }, reviewTimeoutMs };
}

/** A fresh child avoids importing earlier requests, verdicts or capabilities on retry. */
export async function runReview(ctx, { agent, config, packet, signal, onEvidence }) {
  signal?.throwIfAborted();
  const { model, reviewTimeoutMs } = reviewConfig(config);
  const prepared = preparePacket(packet);
  const subagents = ctx.subagents;
  const spawn = subagents.getProvider('spawn');
  if (spawn?.inheritsParentContext !== false || typeof spawn.prepareContinuable !== 'function'
    || !['agentPreset', 'agentOptions', 'depthLimit'].every(key => spawn.capabilities?.[key] === true)) {
    throw new ReviewerError('REVIEW_SPAWN_UNAVAILABLE', 'The isolated in-process spawn provider is unavailable.');
  }
  const sessionId = randomUUID();
  const controller = new AbortController();
  const reviewSignal = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
  const deadline = reviewTimeoutMs === undefined ? undefined : setTimeout(() => {
    controller.abort(new ReviewerError('REVIEW_TIMEOUT', 'Reviewer deadline elapsed.'));
  }, reviewTimeoutMs);
  deadline?.unref?.();
  const evidence = { packetId: prepared.packetId, model, sessionId, startedAt: new Date().toISOString(), calls: [], denied: [] };
  const run = {
    ...prepared, parentId: agent.id, sessionId, signal: reviewSignal, controller, model, evidence,
    citable: new Map(), readIds: new Map(), admitted: new Set(), repairs: new Map(),
    pending: new Map(), captures: new Map(),
  };
  run.prompt = [{ type: 'text', text: run.opening }];
  let published = false;
  let finished = false;
  let activation;
  let disposing;
  let failure;
  let report;
  runs.set(sessionId, run);
  const stop = () => {
    if (finished) return;
    if (activation) {
      disposing ??= Promise.resolve().then(() => activation.dispose());
      void disposing.catch(() => {});
    }
  };
  const onAbort = () => { try { stop(); } catch (error) { failure ??= { error }; } };
  reviewSignal.addEventListener('abort', onAbort, { once: true });
  try {
    reviewSignal.throwIfAborted();
    activation = await subagents.startActivation({
      childId: sessionId, parent: agent, provider: 'spawn', delivery: 'caller',
      name: `review-${sessionId.slice(0, 18)}`, label: REVIEW_LABEL, agentPreset: REVIEWER_PRESET,
      agentOptions: { ...model }, maxDepth: 1, signal: reviewSignal, prompt: run.prompt,
    });
    if (activation.childId !== sessionId) throw new ReviewerError('REVIEW_ACTIVATION_ID', 'Unexpected reviewer identity.');
    published = true;
    evidence.messageId = activation.messageId;
    if (reviewSignal.aborted) stop();
    const result = await activation.result;
    finished = true;
    reviewSignal.throwIfAborted();
    if (run.routeMismatch) throw new ReviewerError('REVIEW_ROUTE_MISMATCH', 'Reviewer ran under a different model route.');
    if (result?.stopReason !== 'completed') {
      const end = result?.stopReason;
      const code = end === 'max-tokens' ? 'REVIEW_TRUNCATED' : end === 'aborted' ? 'REVIEW_CHILD_ABORTED'
        : end === 'refusal' ? 'REVIEW_REFUSAL' : 'REVIEW_CHILD_FAILED';
      throw new ReviewerError(code, `Reviewer did not finish successfully (${end ?? 'unknown'}).${result?.diagnostic ? ` ${String(result.diagnostic).slice(0, 500)}` : ''}`);
    }
    if (!run.capture || !nonempty(evidence.messageId, 512) || evidence.messageId !== run.claimedId) {
      throw new ReviewerError('REVIEW_NO_STRUCTURED_OUTPUT', 'No accepted structured output belongs to this review turn.');
    }
    report = run.capture;
  } catch (error) {
    failure ??= { error };
  } finally {
    reviewSignal.removeEventListener('abort', onAbort);
    if (deadline !== undefined) clearTimeout(deadline);
    if ((reviewSignal.aborted || failure) && !finished) onAbort();
    if (disposing) await disposing.catch(error => { failure ??= { error }; });
    if (activation) await Promise.allSettled([activation.result]);
    run.owner?.active.delete(run);
    runs.delete(sessionId);
    evidence.finishedAt = new Date().toISOString();
    evidence.published = published;
    if (typeof onEvidence === 'function') {
      try { await onEvidence(structuredClone(evidence)); } catch (error) { failure ??= { error }; }
    }
  }
  if (signal?.aborted) signal.throwIfAborted();
  if (reviewSignal.aborted || failure) {
    const cause = reviewSignal.aborted ? reviewSignal.reason : failure.error;
    const error = new ReviewerError(cause?.code ?? 'REVIEW_ACTIVATION_FAILED',
      String(cause?.message ?? cause ?? 'Reviewer activation failed.'), { cause });
    error.sessionId = published ? sessionId : undefined;
    error.evidence = evidence;
    throw error;
  }
  const repairs = [...run.repairs].filter(([id, text]) => text !== packet.files.get(id)).map(([id, text]) => ({ id, text }));
  return { report, sessionId, messageId: evidence.messageId, evidence, repairs };
}
