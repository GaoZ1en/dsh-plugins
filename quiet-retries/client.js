window.__ModuleLoader__.load({
  id: '@koishi/dsh-quiet-retries',
  factory() {
    const seat = 'conversation.chat.node';
    const noRetryRow = () => null;
    return {
      inject: ['slots', 'uiConversation'],
      apply(ctx) {
        const registry = ctx.uiConversation.events;
        const retry = registry.entries().find(d => d.target === 'chat' && d.kind === 'model-retry');
        const descriptor = retry && Object.getOwnPropertyDescriptor(retry, 'buildViewNode');
        if (!descriptor?.writable || typeof descriptor.value !== 'function') {
          throw new Error('Incompatible Chat model-retry definition');
        }

        // DSH 0.2.2-rc.3 has no per-definition visibility filter. Adapt only the
        // view projection, not match/update: the same retry events must still
        // clear interrupted assistant streams and reach Turn/Trajectory consumers.
        ctx.effect(() => {
          function quietProjection(context) {
            // A retry already materialized before the queued rebuild must keep
            // its identity for that incremental batch (assembler invariant).
            const previous = context.current.get('chat');
            return previous == null ? null : previous.visibility === 'hidden'
              ? previous : { ...previous, visibility: 'hidden' };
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
