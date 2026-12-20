import { randomUUID } from 'node:crypto';

const human = message => message?.role === 'user' && message.source?.kind === 'user';
const text = (value, max) => typeof value === 'string' && value.isWellFormed() && !value.includes('\0') && Buffer.byteLength(value) <= max;

export function stageCandidate(args) {
  if (!args || typeof args !== 'object' || Array.isArray(args) ||
      Object.keys(args).some(key => !['chat', 'claims', 'arguments'].includes(key))) {
    throw new Error('Submit only the proposed chat text, optionally with claims and objections. File inputs are not supported.');
  }
  const { chat, claims = '', arguments: objections = '' } = args;
  if (!text(chat, 256 * 1024) || !chat.trim() || !text(claims, 12000) || !text(objections, 24000)) {
    throw new Error('A complete nonempty text answer within the submission limits is required.');
  }
  return Object.freeze({ chat, claims, arguments: objections });
}

// The persisted session need not keep the entire log resident. Refuse missing
// ranges rather than sending partially reconstructed context to another model.
export async function reviewEvents(session, signal) {
  const end = session.seq;
  if (!Number.isSafeInteger(end) || end <= 0 || end > 100000) invalid('Unverifiable review range.');
  const events = [];
  for (let start = 0; start < end; start += 256) {
    signal?.throwIfAborted();
    const stop = Math.min(start + 256, end);
    const page = await session.readEvents(start, stop);
    signal?.throwIfAborted();
    if (page.length !== stop - start) invalid('Missing review history.');
    for (let seq = start; seq < stop; seq++) {
      const event = page[seq - start];
      if (event?.seq !== seq) invalid('Missing review history.');
      if (session.isOwnSeq(seq) && ['goal/change', 'user/message', 'command/run', 'turn/start', 'turn/end', 'tool/call', 'tool/result'].includes(event.type)) events.push(event);
    }
  }
  return events;
}

// Accept only a plain local user or an owner RPC.
// A principal (even an owner-looking one), relay metadata, malformed optional
// fields, or an unknown source must never authorize a second model request.
function owner(message) {
  if (!human(message)) return false;
  const source = message.source;
  const keys = Object.keys(source);
  return keys.length === 1 || (typeof source.rpcId === 'string' && !!source.rpcId.trim() &&
    (source.clientTimeZone === undefined || typeof source.clientTimeZone === 'string') &&
    keys.every(key => ['kind', 'rpcId', 'clientTimeZone'].includes(key)));
}

// Do not treat a slash command as proof of ownership. Accept only a native model
// mutation in a turn with direct user input. Never pass through command args.
function mutationTurn(events, change) {
  const turn = events.findLast(e => e.seq < change.seq && ['turn/start', 'turn/end', 'goal/change'].includes(e.type));
  if (turn?.type !== 'turn/start') invalid('Review needs a Goal created or edited from direct user text.');
  const span = events.filter(e => e.seq > turn.seq && e.seq < change.seq);
  const name = change.data.operation === 'create' ? 'create_goal' : 'update_goal';
  const call = span.findLast(e => e.type === 'tool/call' && e.data.name === name);
  if (!call || !span.some(e => e.seq < call.seq && e.type === 'user/message' && e.surfaceOp === 'append' && owner(e.data)) ||
      span.some(e => e.type === 'command/run' && e.data.name === 'goal') ||
      span.some(e => e.type === 'tool/result' && e.data.message?.toolCallId === call.data.callId)) {
    invalid('The Goal mutation cannot be associated with a direct owner request.');
  }
  return turn.seq;
}

function invalid(message) { throw new Error(message); }

/** Only this Goal's own human text is eligible. Do not follow links, load files,
 * read Desk, include prior turns as context, or trust a model-generated objective. */
export function buildPacket(events, goal, submission) {
  const changes = events.filter(e => e.type === 'goal/change' && e.data.version === 1 && e.data.kind === 'goal/change');
  const current = changes.at(-1)?.data.goal;
  const creation = changes.findLast(e => e.data.operation === 'create' && e.data.goal?.id === goal.id);
  if (!creation || current?.id !== goal.id || current?.revision !== goal.revision) {
    invalid('The current Goal has no unambiguous origin in this session.');
  }
  const start = mutationTurn(events, creation);
  const requirements = [];
  let bytes = 0;
  function add(seq, value) {
    if (!text(value, 256 * 1024) || !value.trim() || requirements.length >= 32 || (bytes += Buffer.byteLength(value)) > 256 * 1024) {
      invalid('The complete set of user requirements must fit the text-only review limit.');
    }
    requirements.push({ id: `requirement-${seq}`, source: `user-${seq}`, text: value });
  }
  for (const event of events) {
    if (event.seq <= start) continue;
    const data = event.data;
    if (event.type === 'user/message' && event.surfaceOp === 'append') {
      if (!owner(data)) {
        // Non-human DSH notices are not review sources. Do not silently drop
        // an unverified participant from a mixed-owner request and then pass it.
        if (!['goal', 'runtime-context', 'skill-catalog', 'time-context'].includes(data.source?.kind) || data.source.principal !== undefined) {
          invalid('This Goal contains a delegated or unverified message.');
        }
        continue;
      }
      if (!Array.isArray(data.content) || data.content.some(block => block.type !== 'text' || typeof block.text !== 'string' || Object.keys(block).length !== 2)) {
        invalid('This review cannot verify tasks containing attachments or non-text inputs.');
      }
      add(event.seq, data.content.map(block => block.text).join('\n'));
    }
    if (event.type === 'goal/change' && data.operation === 'edit' && data.goal?.id === goal.id) mutationTurn(events, event);
  }
  if (!requirements.length) invalid('The Goal has no human text to review.');
  const { chat, claims, arguments: objections } = stageCandidate(submission);
  return { packetId: randomUUID(), files: new Map([['chat', chat]]), input: {
    requirements, artifacts: [{ id: 'chat' }], submission: { claims, arguments: objections },
  } };
}

/** Count only native, committed review denials since this Goal was created or
 * explicitly resumed. No state files, transcript imports or cached approvals. */
export function revisionsUsed(events, goal) {
  const edge = events.findLast(e => e.type === 'goal/change' && e.data.goal?.id === goal.id &&
    ['create', 'resume'].includes(e.data.operation));
  if (!edge) return 0;
  const calls = new Set();
  let count = 0;
  for (const event of events) {
    if (event.seq <= edge.seq) continue;
    const data = event.data;
    if (event.type === 'tool/call' && data.name === 'update_goal') calls.add(data.callId);
    if (event.type === 'tool/result' && calls.delete(data.message?.toolCallId) && data.message.isError &&
        data.error?.code === 'RESEARCH_REVIEW_REVISE') count++;
  }
  return count;
}
