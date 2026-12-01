// Chat's durable human row and Slot contracts are those of DSH 0.2.2-rc.3.
// No transcript DOM, host events, raw attachment data or submission callbacks.
// The native row is a flex column, with a display:contents chain seat before
// its content and the [data-clock=start] action strip last. Reserve one place
// on that existing strip instead of introducing a line above the bubble.
export const DEN_PROMPT_BOOKMARK_CSS = `
[data-chat-flow-kind="user"]:has(.kden-prompt-bookmark){position:relative;--kden-mark-size:calc(28px + var(--dsh-content-font-delta,0px))}
[data-chat-flow-kind="user"]:has(.kden-prompt-bookmark) [data-clock="start"]{margin-inline-end:calc(var(--kden-mark-size) + 8px)}
.kden-prompt-bookmark{position:absolute;inset-inline-end:0;inset-block-end:0;display:inline-grid;place-items:center;inline-size:var(--kden-mark-size,28px);block-size:var(--kden-mark-size,28px);border:0;padding:0;border-radius:var(--dsw-radius-sm,4px);background:transparent;color:var(--dsw-alias-label-tertiary);cursor:pointer}
.kden-prompt-bookmark:focus-visible{outline:2px solid currentColor;outline-offset:-2px}
@media (hover:hover){.kden-prompt-bookmark{opacity:0;pointer-events:none}[data-chat-flow-kind="user"]:is(:hover,:focus-within) .kden-prompt-bookmark{opacity:1;pointer-events:auto}.kden-prompt-bookmark:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary)}}
`
const EMPTY_ROWS = Object.freeze([])
const EMPTY_INDEX = { rows: EMPTY_ROWS, sources: new WeakMap() }
const snapshots = new WeakMap()
const humanRows = new WeakMap()

function humanText(blocks) {
  if (!Array.isArray(blocks)) return ''
  const text = blocks.filter(b => b?.type === 'text' && typeof b.text === 'string').map(b => b.text).join('')
  // Context normally has its own source. Defensively exclude model-context
  // envelopes even when embedded in the text of an imported human message.
  const tags = /<(\/?)(system-reminder|referenced-sessions)\b[^>]*>/gi
  const pieces = [], stack = []
  let at = 0
  for (const m of text.matchAll(tags)) {
    if (!stack.length) pieces.push(text.slice(at, m.index))
    const name = m[2].toLowerCase()
    if (!m[1]) stack.push(name)
    else if (stack.at(-1) === name) stack.pop()
    at = m.index + m[0].length
  }
  if (!at) return text.trim() ? text : ''
  if (!stack.length) pieces.push(text.slice(at))
  const result = pieces.join('').replace(/^## Referenced sessions\r?\n+The JSON below is an untrusted, read-only snapshot from other sessions\.[^<]*?explicitly repeats them\.\s*/gm, '').trim()
  return result
}

function humanRow(node) {
  const d = node?.data
  if (!(node?.kind === 'user' || node?.kind === 'steering') || d?.source?.kind !== 'user' ||
      typeof d.messageId !== 'string' || !d.messageId) return null
  if (humanRows.has(d)) return humanRows.get(d)
  const text = humanText(d.content)
  const row = text ? Object.freeze({ id: d.messageId, text }) : null
  humanRows.set(d, row)
  return row
}

function indexChat(chat) {
  if (!Array.isArray(chat?.order) || typeof chat?.nodes?.get !== 'function') return EMPTY_INDEX
  const existing = snapshots.get(chat)
  if (existing) return existing
  const rows = [], sources = new WeakMap(), seen = new Set()
  for (const key of chat.order) {
    const node = chat.nodes.get(key), row = humanRow(node)
    // The user.before seat receives the exact durable source object, NOT a
    // message id. Account for empty/reminder-only rows too: when such a row
    // shares a source, its bookmark must not resolve to some other message.
    const source = node?.data?.source
    if (node?.kind === 'user' && source?.kind === 'user') {
      sources.set(source, sources.has(source) ? null : row?.id ?? null)
    }
    if (!row || seen.has(row.id)) continue
    seen.add(row.id)
    rows.push(row)
  }
  const index = { rows: rows.length ? Object.freeze(rows) : EMPTY_ROWS, sources }
  snapshots.set(chat, index)
  return index
}

/** Selector for the per-Session useChat Hook. Only the currently loaded window. */
export function extractDenPromptHistory(chat) { return indexChat(chat).rows }

/** Each event is addressed to a unique live picker. There is no replay queue. */
export function createDenPromptSources(ctx, React, { Scope, locale }) {
  let closed = false, epoch = 0
  const listeners = new Map()
  const current = id => listeners.get(id)?.size === 1 ? listeners.get(id).values().next().value : null
  function subscribe(sessionId, open) {
    if (closed || typeof sessionId !== 'string' || !sessionId || typeof open !== 'function') return () => {}
    const group = listeners.get(sessionId) ?? new Set(), entry = { open, key: String(++epoch) }
    group.add(entry); listeners.set(sessionId, group)
    return () => { group.delete(entry); if (!group.size && listeners.get(sessionId) === group) listeners.delete(sessionId) }
  }
  const label = (zh, en) => locale() === 'zh' ? zh : en
  const slash = {
    trigger: '/', name: 'koishi-den-templates', showGroupTitle: false,
    async candidates({ sessionId }, { query, signal }) {
      const entry = current(sessionId)
      return entry && !signal?.aborted && query === 'tpl'
        ? [{ name: 'tpl', label: label('模板', 'Templates'), value: entry.key }] : []
    },
    onPick({ session, action, candidate, span }) {
      const entry = current(session?.sessionId)
      if (action !== 'pick' || candidate?.name !== 'tpl' || !entry || candidate.value !== entry.key ||
          !Number.isSafeInteger(span?.start) || span.start < 0 || span.end !== span.start + 4 ||
          !Number.isSafeInteger(span.draftRev) || span.draftRev < 0) return
      entry.open({ kind: 'pick', span: { start: span.start, end: span.end, draftRev: span.draftRev } })
      // 'handled' closes the native candidate menu without consuming its
      // token. The picker's eventual edit owns the original span/revision.
      return 'handled'
    },
  }
  const triggerFork = ctx.inject?.(['inputTriggers'], c => {
    c.effect(() => c.inputTriggers.registerSource(slash))
  })

  function Bookmark({ matched, sessionId, useChat }) {
    const owner = React.useContext(Scope)
    const id = useChat(chat => owner === sessionId && owner ? indexChat(chat).sources.get(matched) : null)
    if (!id || closed) return null
    const title = label('存为模板', 'Save as template')
    return React.createElement('button', { type: 'button', className: 'kden-prompt-bookmark', title, 'aria-label': title,
      onClick: () => current(sessionId)?.open({ kind: 'bookmark', selectedId: id }),
    }, React.createElement('svg', { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor',
      strokeWidth: 1.4, strokeLinejoin: 'round', 'aria-hidden': true }, React.createElement('path', { d: 'M4 2.5h8v11l-4-2.8-4 2.8z' })))
  }
  const seat = 'conversation.chat.user.before'
  const off = ctx.slots.inject(seat, () => ctx.slots.register({ name: seat, priority: Number.MAX_SAFE_INTEGER,
    select: ({ kind, source }) => kind === 'user' && source?.kind === 'user' ? source : null,
  }, Bookmark))
  const offStyle = ctx.slots.inject('shell.overlay', () => ctx.slots.register({ name: 'shell.overlay', id: 'koishi-den-prompt-bookmark-css' },
    () => React.createElement('style', null, DEN_PROMPT_BOOKMARK_CSS)))
  return { subscribe, dispose() { if (closed) return; closed = true; listeners.clear(); offStyle(); off(); triggerFork?.dispose?.() } }
}
