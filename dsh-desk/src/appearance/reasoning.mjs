export const REASONING_STYLE = '.kden-reasoning{box-sizing:border-box;min-width:0;max-inline-size:100%;padding-inline-start:12px;border-inline-start:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary)}'

// Frame the official expanded content only. DSH still owns disclosure, text
// processing, streaming, and the entire user/steering message-source chain.
export function registerReasoning(slots, React) {
  const name = 'conversation.chat.reasoning.body'
  function ReasoningBody({ text, running, renderFactorySlot }) {
    return React.createElement('div', { className: 'kden-reasoning' },
      renderFactorySlot('conversation.chat.reasoning.content', { text, running }))
  }
  return slots.inject(name, () => slots.register({ name, priority: 29 }, ReasoningBody))
}
