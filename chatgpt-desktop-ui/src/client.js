export function createClient(React, appearance) {
  const h = React.createElement;
  const css = `
/* The existing transparent macOS frame owns the caption clearance. Paint its
   backing like the tab row; do not extend the interactive bar over the opener. */
html[data-platform="darwin"] div:has(> [data-shell-bottom]):has(> [data-shell-overlay]){background:var(--dsw-alias-bg-module-platform)}
.koishi-cg-reasoning{box-sizing:border-box;min-width:0;max-inline-size:100%;padding-inline-start:12px;border-inline-start:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary)}
`;

  function ReasoningBody({ text, running, renderFactorySlot }) {
    return h('div', { className: 'koishi-cg-reasoning' }, renderFactorySlot('conversation.chat.reasoning.content', { text, running }));
  }

  return {
    name: 'koishi-message-style@0.2.13',
    inject: ['slots', 'theme'],
    apply(ctx) {
      ctx.effect(() => appearance.installPalette(ctx.theme));
      ctx.effect(() => {
        const style = document.createElement('style');
        style.dataset.plugin = '@koishi/dsh-chatgpt-message-style';
        style.textContent = css;
        document.head.appendChild(style);
        return () => style.remove();
      });
      // The official user renderer exclusively owns its message-source chain.
      // Keep user/steering intact rather than duplicate or bypass that seat.
      ctx.slots.inject('conversation.chat.reasoning.body', () => ctx.slots.register({ name: 'conversation.chat.reasoning.body', priority: 29 }, ReasoningBody));
    }
  };
}
