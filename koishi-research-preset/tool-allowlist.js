// Shared, persistent capability boundary for research and manuscript.
// Exact names only: installing a global plugin (including a new MCP server)
// does not grant its tools to these presets. Deliberate additions belong here.
// Listing a name neither registers/enables its provider nor grants permission.
export const APPROVED_TOOLS = Object.freeze([
  // Work on research/manuscript files and compile with the selected shell.
  'ask_user_question', 'bash', 'pwsh',
  'read', 'read_image', 'write', 'edit', 'glob', 'grep',
  'job_list', 'job_output', 'job_kill',
  'web_search', 'web_fetch', 'present', 'skill',
  'working_directory', 'load_workspace_dependencies',
  // Native Goals and independent delegation.
  'create_goal', 'get_goal', 'update_goal', 'subagent',
  // Optional history search and direct reads.
  'session_search', 'session_event_read', 'session_event_search',
  // Existing mathematical backends.
  'mcp__mathematica__evaluate_mathematica',
  'mcp__sage__sage_run', 'mcp__sage__sage_verify_checks',
  'mcp__xact__xact_run', 'mcp__xact__xact_verify_residuals',
]);
