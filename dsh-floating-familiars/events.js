export const projectionKey = 'floating-familiars';

const natural = n => Number.isSafeInteger(n) && n >= 0;
const nonempty = s => typeof s === 'string' && s.length > 0;
const emptyView = Object.freeze({ actors: Object.freeze([]) });

export function init(_header, inheritedEventCount) {
  return { inheritedEventCount, view: emptyView };
}

function localChild(data) {
  if (!nonempty(data?.childId)) return false;
  if (data.mode === 'continuable') return data.version === 0 || data.version === 1
    || (data.version === 3 && nonempty(data.name));
  if (data.mode === 'one-shot') return data.version === 0 || data.version === 1;
  return data.mode === 'unknown' && data.version === 1;
}

function isDelivery(message) {
  const source = message?.source;
  if (message?.role !== 'user' || !nonempty(source?.senderSessionId)) return false;
  if (source.kind === 'agent-message') return source.form === 'relay';
  if (source.kind !== 'subagent-settled' || source.form !== 'notice') return false;

  // DSH 0.3.0-rc.1 createSettlementMessage emits: [runtime summary,
  // one of three fixed dispositions, optional closing text..., other metadata].
  // Only the closing-message arm credits the child with a delivered reply.
  // Fail closed if the Host changes this unversioned wrapper. Never retain text.
  const wrapper = message.content?.[1];
  const closing = message.content?.[2];
  return wrapper?.type === 'text' && wrapper.text === 'Its closing message:'
    && closing?.type === 'text' && nonempty(closing.text);
}

export function applyEvent(state, event) {
  if (!natural(event.seq) || event.seq < state.inheritedEventCount) return state;
  const rows = state.view.actors;
  if (event.type === 'subagent/catalog' && localChild(event.data)) {
    const { childId, name } = event.data;
    if (rows.some(row => row.id === childId)) return state;
    const row = {
      id: childId,
      // Older catalogs have no name. The known ID is safer than a task label.
      label: nonempty(name) ? name : childId,
      sessionId: childId,
      // Activity comes from the existing Client useSessionStatus hook. A catalog
      // row is a creation fact, not a current runtime start or running state.
      active: null,
      notice: null,
      stamp: null,
    };
    return { ...state, view: { actors: [...rows, row] } };
  }

  // Standard relay and settlement delivery insert into the durable inbox first.
  // Do not ring again when the same message is later admitted as `user/message`,
  // on removal/cancellation, or on in-place replacement of pending content.
  if (event.type !== 'agent/inbox/spliced' || !natural(event.time) || rows.length === 0
      || event.data?.outcome !== undefined || !['next-turn', 'next-step'].includes(event.data?.target)
      || (event.data?.removedCount ?? 0) !== 0 || !Array.isArray(event.data?.inserted)) return state;
  let senders;
  for (const message of event.data.inserted) {
    if (isDelivery(message)) (senders ??= new Set()).add(message.source.senderSessionId);
  }
  if (!senders) return state;

  let changed = false;
  const actors = rows.map(row => {
    if (!senders.has(row.id) || event.seq <= (row.notice ?? -1)) return row;
    changed = true;
    return { ...row, notice: event.seq, stamp: event.time };
  });
  return changed ? { ...state, view: { actors } } : state;
}

export const viewOf = state => state.view;

function validView(value) {
  return value !== null && typeof value === 'object' && Array.isArray(value.actors)
    && Object.keys(value).length === 1 && value.actors.every(row =>
      row !== null && typeof row === 'object' && Object.keys(row).length === 6
      && nonempty(row.id) && nonempty(row.label) && row.sessionId === row.id && row.active === null
      && ((row.notice === null && row.stamp === null) || (natural(row.notice) && natural(row.stamp))));
}

// DSH 0.3.0-rc.1's registry uses only .parse() at the checkpoint/wire boundary.
// A tiny validation adapter keeps this plain Host package dependency-free.
function schema(kind, valid) {
  return {
    parse(value) {
      if (!valid(value)) throw new TypeError(`floating-familiars: invalid ${kind}`);
      return value;
    },
  };
}

export const stateSchema = schema('checkpoint', value =>
  value !== null && typeof value === 'object' && Object.keys(value).length === 2
  && natural(value.inheritedEventCount) && validView(value.view));
export const viewSchema = schema('view', validView);
