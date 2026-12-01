import { applyEvent, init, projectionKey, stateSchema, viewOf, viewSchema } from './events.js';

export const inject = ['sessionProjections'];

export async function apply(ctx) {
  // Registration is owned by the plugin's Cordis fiber. Nothing here mutates
  // an Agent, Session, its inbox, or the underlying data; DSH drives the fold.
  await ctx.sessionProjections.register({
    key: projectionKey,
    stateVersion: 1,
    stateSchema,
    init,
    apply: applyEvent,
    wire: { viewSchema, view: viewOf, summary: false },
  });
}
