import { createDenSignal } from './den-controller.mjs'

// A file board can offer an excerpt only to an explicitly chosen, live Desk
// composer. No command is submitted, and nothing goes to another Session.
export function createDenFileQuoteRouter() {
  const slots = new Map()
  const available = createDenSignal([])
  const refresh = () => available.set([...slots.keys()])
  return {
    available,
    register(sessionId, insert) {
      if (typeof sessionId !== 'string' || !sessionId || typeof insert !== 'function') return () => {}
      slots.set(sessionId, insert)
      refresh()
      return () => { if (slots.get(sessionId) === insert) { slots.delete(sessionId); refresh() } }
    },
    insert(sessionId, quote) {
      if (!quote || typeof quote.text !== 'string' || typeof quote.source !== 'string') return false
      const insert = slots.get(sessionId)
      // Quote ownership lives in the stock composer; its editing guard (busy,
      // frozen, revision) remains in force. Never use setDraft to replace text.
      try { return insert?.(`${quote.source}\n\n${quote.text}`) === true } catch { return false }
    },
    dispose() { slots.clear(); refresh() },
  }
}
