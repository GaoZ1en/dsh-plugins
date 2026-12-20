import { importHostModule } from './host-api.js';
import { buildSummaryRequest, collectSummary, splitResearchConfig } from './compaction-core.js';
import { summarizeWithLengthRecovery } from './compaction-recovery.js';
import { archiveCompactionInput } from './compaction-evidence.js';

export const name = 'koishi-research-compaction';
export const inject = ['loader', 'llm', 'tokenMeter', 'sessions', 'sessionProjections', 'spillStore'];

export async function apply(ctx, config = {}) {
  const { engineConfig, summaryPolicy, recoveryPolicy, summaryProfile } = splitResearchConfig(config);
  const [{ BasicCompactionEngine }, { BlockAssembler, LlmError }] = await Promise.all([
    importHostModule(ctx, '@deepseek-ai/dsh-compaction-basic'),
    importHostModule(ctx, '@deepseek-ai/dsh-llm'),
  ]);
  if (![BasicCompactionEngine, BlockAssembler, LlmError].every(value => typeof value === 'function')) throw new Error('The Host lacks the required public compaction/LLM exports.');
  const store = ctx.spillStore;
  if (typeof store?.saveText !== 'function') throw new Error('Research compaction requires its private evidence store.');

  // Only the supported summarizer hook changes. The real Host base class owns
  // transactions, pressure accounting, pairing, retention and overflow recovery.
  class ResearchCompaction extends BasicCompactionEngine {
    async summarize(input, agent, signal) {
      signal?.throwIfAborted();
      // The rc.1 base engine registers this host-only state before activation.
      // Read it via public SessionData, never the engine's private handle: the
      // latest request header may point to a route which only ever overflowed.
      const route = agent.session.readonlyView().getState('compactionAnsweredRoute');
      if (!route?.meta.registered) throw new Error('Compaction route projection is unavailable.');
      if (route.meta.error) throw route.error;
      // Already inside the official transaction. Failure leaves history intact.
      const { footer } = await archiveCompactionInput({ input, session: agent.session, store, signal, summaryProfile });
      const options = buildSummaryRequest(input, agent, this.config, signal, { summaryPolicy, evidenceFooter: footer, summaryProfile, answeredRoute: route.value });
      try {
        const checkpoint = await summarizeWithLengthRecovery({
          options, footer, summaryPolicy, recoveryPolicy, summaryProfile, store, signal,
          run: (request, observation) => collectSummary(this.ctx.llm.stream(request), BlockAssembler, signal, observation),
        });
        signal?.throwIfAborted();
        // Both dispatches use this exact route. Audit/usage belong to the selected
        // completed stream; recovery evidence records any additional attempt.
        return { ...checkpoint, llmStreamCall: true, provider: options.provider, model: options.model, maxTokens: options.maxTokens };
      } catch (error) {
        if (error?.finishKind === 'aborted' || error?.code === 'ABORTED') throw error;
        if (error?.llmFailure) {
          const failure = error.llmFailure;
          throw new LlmError(failure.message, failure.code, failure);
        }
        throw error;
      }
    }
  }
  // The inherited Config sees only engine fields. Research-only controls have
  // been separately validated; this child remains owned by the isolated realm.
  await ctx.plugin(ResearchCompaction, engineConfig);
}
