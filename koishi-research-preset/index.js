import { APPROVED_TOOLS } from './tool-allowlist.js';

// This standing preset contribution owns only its own tool restriction.
export const name = 'koishi-research-tool-policy';
export const inject = ['tools'];

// Kept for historical policy fixtures; NOT the production boundary anymore.
export const MANAGEMENT_TOOLS = Object.freeze([
  'plugin_manager', 'skills_mcp_manager',
  'cordis_inspect_list', 'cordis_inspect_query',
  'todo_write',
  'schedule_create', 'schedule_update', 'schedule_delete', 'schedule_list',
  'schedule_edit', 'schedule_view',
  'workflow',
]);

const approved = new Set(APPROVED_TOOLS);

export function inheritedUnapprovedTools(tools) {
  // The no-scope view is GLOBAL, not the complete inherited preset toolset.
  // restrict({ allow }) would freeze late approved registrations and can hide
  // ancestor-owned tools from children. Apply the complement as monotonic deny
  // masks instead, using only registered globals accepted by the public API.
  return tools.schemas().map(tool => tool.name).filter(name => !approved.has(name));
}

export function apply(ctx) {
  const denied = new Set();
  const restrictUnapproved = () => {
    // restrict() rejects unknown names. tools/change is the public, unfiltered
    // notification for late registrations, including globals outside this scope.
    const deny = inheritedUnapprovedTools(ctx.tools).filter(name => !denied.has(name));
    if (!deny.length) return;
    // restrict() itself emits tools/change synchronously: mark before calling it.
    for (const name of deny) denied.add(name);
    try {
      ctx.tools.restrict({ deny });
    } catch (error) {
      for (const name of deny) denied.delete(name);
      throw error;
    }
    // Keep masks across unregister/re-register, including previously unknown
    // names. One deny entry per observed unapproved name; no temporary unmask.
  };
  // Both listener and restrictions belong to this plugin's scoped context and
  // are removed by Cordis on unload. Subscribe before taking the initial view.
  ctx.on('tools/change', restrictUnapproved);
  restrictUnapproved();
}
