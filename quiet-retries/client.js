window.__ModuleLoader__.load({
  id: '@koishi/dsh-quiet-retries',
  factory() {
    const seat = 'conversation.chat.node';
    const noRetryRow = () => null;
    return {
      inject: ['slots', 'uiConversation'],
      apply(ctx) {
        const registry = ctx.uiConversation.events;
        const chat = registry.entries().filter(d => d.target === 'chat');
        const retry = chat.find(d => d.kind === 'model-retry');
        const descriptor = retry && Object.getOwnPropertyDescriptor(retry, 'buildViewNode');
        const terminal = ['turn-error', 'turn-max-tokens'].every(kind =>
          chat.some(d => d.kind === kind && typeof d.buildViewNode === 'function'));
        if (!terminal || !descriptor?.writable || typeof descriptor.value !== 'function') {
          throw new Error('Incompatible Chat model-retry definition');
        }

        // RC.1 filters hidden nodes before grouping. Retain its complete native
        // projection (including failed/inFlight and the stable key), changing
        // only visibility. Other consumers still receive the original events.
        ctx.effect(() => {
          function quietProjection(context) {
            const node = descriptor.value.call(this, context);
            if (node?.target !== 'chat' || node.kind !== 'model-retry' || node.visibility !== 'visible') return node;
            return { ...node, visibility: 'hidden' };
          }
          retry.buildViewNode = quietProjection;
          const restore = () => {
            if (retry.buildViewNode === quietProjection) retry.buildViewNode = descriptor.value;
          };
          try {
            // Roster changes rebuild existing Chat bindings, on both install and
            // disposal. An empty event table adds no per-event match handlers.
            const removeMarker = registry.register({
              kind: 'koishi-quiet-retry-projection', match: {},
              start: () => null, update: () => null,
            });
            return () => { restore(); removeMarker(); };
          } catch (error) {
            restore();
            throw error;
          }
        });

        // Do not flash an old row while the queued registry rebuild is pending.
        ctx.slots.inject(seat, () => ctx.slots.register(
          { name: seat, key: 'model-retry', priority: -1 }, noRetryRow,
        ));
      },
    };
  },
});
