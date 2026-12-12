import { isDeepStrictEqual } from 'node:util';
import { extractDialogue } from './classifier.js';

const natural = value => Number.isSafeInteger(value) && value >= 0;
const direct = message => message?.role === 'user' && message.source?.kind === 'user';
// DSH records a principal only for non-owner RPC callers. Keep this allowlist
// in sync with Desk: malformed or future source variants are not owner evidence.
function owner(message) {
  if (!direct(message)) return false;
  const {source}=message, fields=Object.keys(source);
  return fields.length===1 || (typeof source.rpcId==='string' && !!source.rpcId.trim() &&
    (source.clientTimeZone===undefined || typeof source.clientTimeZone==='string') &&
    fields.every(field=>['kind','rpcId','clientTimeZone'].includes(field)));
}
const original = event => event.surfaceOp === 'append' && event.sourceEventSeqs === undefined;

/** Host-only, never a credential supplied by a browser or a durable record. Resolve
 * the optional service afresh: Desk and this plugin can unload independently. */
export function captureWindow(ctx, sessionId, header) {
  function read(identity) {
    try {
      if (identity !== undefined && identity?.id !== sessionId) return null;
      const result = ctx.get('koishiDeskPrivacy')?.grouping(sessionId, identity);
      if (!result || typeof result.then === 'function') {
        // A broken async implementation cannot authorize synchronous dispatch.
        if (result) Promise.resolve(result).catch(() => {});
        return null;
      }
      const { epoch, since } = result;
      return typeof epoch === 'string' && epoch.trim() && natural(since) ? { epoch, since } : null;
    } catch { return null; }
  }
  const issued = read(header);
  if (!issued) return null;
  return Object.freeze({ since: issued.since, current(identity = header) {
    const now = read(identity);
    return now !== null && now.epoch === issued.epoch && now.since === issued.since;
  } });
}

/** The surface alone omits the inbox. An input submitted while private may only
 * be claimed/committed after opt-in. Reconstruct both queues from the contiguous
 * log; release only still-visible originals with an exact in-window claim. */
export function windowDialogue(surface, log, since) {
  if (!natural(since) || !natural(log?.inheritedEventCount) || !Array.isArray(log.events) ||
      log.inheritedEventCount !== surface.inheritedEventCount || log.events.length !== surface.capturedThroughSeq + 1 ||
      !Array.isArray(surface.events)) return [];
  const start = Math.max(since, log.inheritedEventCount);
  if (start >= log.events.length) return [];
  const visible = new Set(surface.events.map(event => event.seq));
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
