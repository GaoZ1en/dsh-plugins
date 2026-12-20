import { isDeepStrictEqual } from 'node:util';
import { extractDialogue } from './classifier.js';

const natural = value => Number.isSafeInteger(value) && value >= 0;
const direct = message => message?.role === 'user' && message.source?.kind === 'user';
// DSH records a principal only for non-owner RPC callers. Unknown variants
// cannot establish that the workspace owner submitted this text.
function owner(message) {
  if (!direct(message)) return false;
  const {source}=message, fields=Object.keys(source);
  return fields.length===1 || (typeof source.rpcId==='string' && !!source.rpcId.trim() &&
    (source.clientTimeZone===undefined || typeof source.clientTimeZone==='string') &&
    fields.every(field=>['kind','rpcId','clientTimeZone'].includes(field)));
}
const original = event => event.surfaceOp === 'append' && event.sourceEventSeqs === undefined;

export const ownerSession = header => !!header && header.origin !== 'subagent' &&
  !(header.delegationDepth > 0);

// Bind a preview or automatic job to its original Host session, not just a
// reusable id. Recheck membership even when a different batch item runs.
export function captureSource(ctx, workspaceId, id, header, turnEnd) {
  if (!ownerSession(header) || header.id !== id || !natural(header.createdAt)) return null;
  const { createdAt, cwd } = header;
  const matches = other => ownerSession(other) && other.id === id && other.createdAt === createdAt && other.cwd === cwd;
  const current = (other = header) => {
    const live = ctx.agents.get(id)?.session?.header;
    return matches(other) && (!live || matches(live)) &&
      !ctx.workspaceRegistry.archivedSessionIds.includes(id) &&
      ctx.workspaceRegistry.get(workspaceId)?.sessionIds.includes(id) === true;
  };
  return current() ? Object.freeze({ current, turnEnd }) : null;
}

/** Reconstruct both inboxes to distinguish owner text from inherited or
 * replaced messages. Automatic jobs use only the completed turn that fired. */
export function windowDialogue(surface, log, since = 0, turnEnd) {
  // RC.1 reads the surface and raw log from separate SessionData observations.
  // Never combine two session incarnations even if the id and length match.
  if (!natural(since) || !natural(log?.inheritedEventCount) || !Array.isArray(log.events) ||
      !natural(surface?.capturedThroughSeq) || !Array.isArray(surface.events) ||
      log.session?.id !== surface.session?.id || log.session?.createdAt !== surface.session?.createdAt ||
      log.inheritedEventCount !== surface.inheritedEventCount || log.events.length !== surface.capturedThroughSeq + 1) return [];
  const start = Math.max(since, log.inheritedEventCount);
  if (start >= log.events.length) return [];
  let first = start;
  if (turnEnd !== undefined) {
    const end = log.events[turnEnd];
    if (!natural(turnEnd) || end?.type !== 'turn/end' || !natural(end.data?.turn) || end.data.reason?.kind !== 'completed') return [];
    const begin = log.events.findLast(e => e?.type === 'turn/start' || (e?.type === 'turn/end' && e.seq !== turnEnd));
    if (begin?.type !== 'turn/start' || begin.seq < start || begin.seq >= turnEnd || begin.data?.turn !== end.data.turn) return [];
    first = begin.seq;
  }
  const visible = new Set(surface.events.filter(e => e.seq >= first && (turnEnd === undefined || e.seq < turnEnd)).map(e => e.seq));
  const pending = new Map([['next-turn', []], ['next-step', []]]);
  const claims = new Map(), seen = new Set(), accepted = [];
  let hasRequest = false, mixedTurn = false, steering;
  for (let seq = 0; seq < log.events.length; seq++) {
    const event = log.events[seq];
    if (event?.seq !== seq) return [];
    const { type, data } = event;
    const transfer = steering; steering = undefined;
    if (type === 'agent/inbox/spliced') {
      const list = pending.get(data?.target), count = data?.removedCount ?? 0;
      if (!list || !natural(data.start) || !natural(count) || data.start + count > list.length || !Array.isArray(data.inserted)) return [];
      // Native edit replaces a pending item in place. Steer removes one
      // next-turn item and re-inserts it, unchanged, in the next-step queue.
      // A null predecessor (private/unknown insertion) cannot be upgraded.
      const removed = list.splice(data.start, count);
      const cancelled = data.outcome === 'canceled' && count === 1 ? removed[0] : null;
      if (cancelled && data.target === 'next-turn' && !data.inserted.length) steering = cancelled;
      list.splice(data.start, 0, ...data.inserted.map(message => {
        const id = message?.id;
        const edited = cancelled && data.inserted.length === 1 && cancelled.id === id && isDeepStrictEqual(cancelled.source, message.source);
        const moved = transfer && data.target === 'next-step' && count === 0 && data.inserted.length === 1 && isDeepStrictEqual(transfer, message);
        const eligible = seq >= start && owner(message) && typeof id === 'string' && id.length > 0 && (!seen.has(id) || edited || moved);
        seen.add(id);
        // Keep positions but no text references for excluded inputs.
        return eligible ? message : null;
      }));
      if (seq >= start && data.outcome === undefined && !data.inserted.length) {
        for (const message of removed) if (message) claims.set(message.id, message);
      }
      continue;
    }
    if (seq < start) {
      if (type === 'turn/start' || type === 'turn/end') mixedTurn = false;
      else if (type === 'user/message' && direct(data)) mixedTurn = true;
      continue;
    }
    if (type === 'turn/start' || type === 'turn/end') {
      hasRequest = false; mixedTurn = false; claims.clear();
    } else if (type === 'step/end') claims.clear();
    else if (type === 'user/message' && direct(data)) {
      const queued = claims.get(data.id);
      claims.delete(data.id);
      if (!queued || !owner(data) || !visible.has(seq) || !original(event) ||
          !isDeepStrictEqual(queued.source, data.source) || !isDeepStrictEqual(queued.content, data.content)) {
        mixedTurn = true;
        continue;
      }
      if (extractDialogue([event]).length) { accepted.push(event); hasRequest = true; }
    } else if (type === 'assistant/message' && hasRequest && !mixedTurn && visible.has(seq) && original(event) && data?.message?.role === 'assistant') {
      accepted.push(event);
    }
  }
  return extractDialogue(accepted);
}
