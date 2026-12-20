import { AsyncLocalStorage } from 'node:async_hooks';
import { importHostModule } from './host-api.js';

export const name = 'koishi-reviewed-goal-tool';
export const inject = ['loader', 'agents', 'goals', 'tools', 'systemPrompt', 'sessionProjections'];

/** Install the rc.1 model tools without changing the Host Goal service or the user Remote. */
export async function registerReviewedGoalTools(ctx, nativeModule, config = {}) {
  const calls = new AsyncLocalStorage();
  const policy = () => ctx.get('researchCompletionReview');
  const goal = method => (...args) => ctx.goals[method](...args);
  const isRequired = agent => agent?.session.header.origin !== 'subagent';
  const goals = Object.fromEntries(['get', 'create', 'edit', 'pause', 'resume', 'block'].map(method => [method, goal(method)]));
  goals.complete = (agent, ref) => {
    const exec = calls.getStore();
    const review = policy();
    if (!isRequired(agent)) return ctx.goals.complete(agent, ref);
    if (!review || !exec || exec.agent !== agent) {
      throw new Error('Independent Goal review is required but unavailable. Configure or restore the research reviewer; the Goal remains incomplete.');
    }
    // This is the call made by the native tool after validating its arguments and turn authority.
    // No wrappers, promises, or callbacks can interleave between permit consumption and native CAS.
    const permit = review.consume(exec, ref);
    try { return ctx.goals.complete(agent, ref); }
    finally { review.finishCommit(agent, permit); }
  };
  const disposers = [];
  let installed = false;
  try {
    await nativeModule.apply({
      sessionProjections: ctx.sessionProjections,
      agents: ctx.agents,
      goals,
      systemPrompt: ctx.systemPrompt,
      tools: { register(definition) {
        if (definition.name !== 'update_goal') {
          const off = ctx.tools.register(definition);
          disposers.push(off);
          return off;
        }
        installed = true;
        const wrapped = {
          ...definition,
          execute(args, exec) { return calls.run(exec, () => definition.execute(args, exec)); },
          finalizeContent(exec, result) {
            const native = definition.finalizeContent?.(exec, result);
            const review = policy()?.presentation(exec);
            if (!review) return native;
            return [...(native ?? result.content), { type: 'text', text: review }];
          },
        };
        const off = ctx.tools.register(wrapped);
        disposers.push(off);
        return off;
      } },
    }, config);
    if (!installed) throw new Error('The host did not register the expected update_goal tool.');
  } catch (error) {
    for (const dispose of disposers.reverse()) dispose();
    throw error;
  }
}

export async function apply(ctx, config) {
  const native = await importHostModule(ctx, '@deepseek-ai/dsh-tool-goal');
  await registerReviewedGoalTools(ctx, native, config);
}
