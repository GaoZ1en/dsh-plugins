import { createRequire } from 'node:module';
import { dirname, isAbsolute, join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const name = 'koishi-research-review-settings';

const anchor = process.env.DSH_INSTALL_DIR;
const requireHost = createRequire(anchor && isAbsolute(anchor) ? join(anchor, 'package.json') : import.meta.url);
const schemasteryManifest = requireHost.resolve('@deepseek-ai/schemastery/package.json');
const exported = requireHost(schemasteryManifest).exports?.['.']?.import;
const target = typeof exported === 'string' ? exported : exported?.default;
const { default: Schema } = await import(pathToFileURL(target ? join(dirname(schemasteryManifest), target) : requireHost.resolve('@deepseek-ai/schemastery')).href);

const token = () => Schema.string().min(1).max(256);
const reviewer = () => Schema.union([Schema.const(null), Schema.object({ provider: token().required(), model: token().required(), reasoningEffort: token() })]);
const revisions = () => Schema.union([Schema.const(null), Schema.natural().max(100)]);
const deadline = () => Schema.natural().min(1000).max(2_147_483_647);
const override = Schema.object({
  sessionId: token().required(),
  enabled: Schema.boolean(),
  reviewer: reviewer(),
  maxAutomaticRevisions: revisions(),
  reviewTimeoutMs: deadline(),
});

export const Config = Schema.object({
  enabled: Schema.boolean().default(false).volatile().description('Send Goal-related user text and the submitted draft to the chosen reviewer before model completion.'),
  reviewer: reviewer().volatile().description('Fixed provider/model and optional reasoning effort for the independent reviewer.'),
  maxAutomaticRevisions: revisions().volatile().description('Additional automatic revisions after the first result (default 2); null uses only the Goal round budget.'),
  reviewTimeoutMs: deadline().default(300_000).volatile().description('Deadline in milliseconds for one independent review.'),
  sessionOverrides: Schema.array(override).max(128).default([]).volatile().description('Sparse overrides keyed by the exact session ID.'),
});

const read = value => typeof value?.get === 'function' ? value.get() : value;
export function effectiveReviewSettings(config, sessionId) {
  const entry = (read(config.sessionOverrides) ?? []).findLast(item => item.sessionId === sessionId) ?? {};
  return Object.fromEntries(['enabled', 'reviewer', 'maxAutomaticRevisions', 'reviewTimeoutMs'].map(key => [
    key, Object.hasOwn(entry, key) ? entry[key] : read(config[key]),
  ]));
}

export function apply(ctx, config) {
  ctx.provide('researchReviewSettings', { effective: id => effectiveReviewSettings(config, id) });
}
