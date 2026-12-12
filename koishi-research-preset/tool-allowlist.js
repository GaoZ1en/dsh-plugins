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
  // Bounded sustained work, planning, and inherited child composition.
  'create_goal', 'get_goal', 'update_goal', 'exit_plan_mode',
  'subagent', 'subagent_fork', 'list_agents', 'send_message', 'interrupt_agent',
  // Optional history remains available only when its provider is enabled.
  'session_search', 'session_trace', 'session_event_read',
  'session_event_search', 'session_event_trace',
  // Optional: Desk owns availability, scope and revocation on each step.
  'desk_memory_search', 'desk_memory_add',
  // Existing mathematical backends and their resource discovery/read tools.
  'list_mcp_resources', 'list_mcp_resource_templates', 'read_mcp_resource',
  'mcp__mathematica__evaluate_mathematica',
  'mcp__sage__sage_run', 'mcp__sage__sage_verify_checks',
  'mcp__xact__xact_run', 'mcp__xact__xact_verify_residuals',
]);
