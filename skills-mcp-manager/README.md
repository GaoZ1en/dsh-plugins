# Skills & MCP Manager for DeepSeek Harness

A community fork of [zebbkira/dsh-skills-mcp-manager](https://github.com/zebbkira/dsh-skills-mcp-manager). Adds **Skills & MCP** to the Harness settings; no separate web service is needed. Version `0.2.2-koishi.5.public.1` updates the editor and protects unsaved drafts. Host policies, storage formats and the public `yaml` pin at `2.8.4` are unchanged. See [upstream provenance and attribution](UPSTREAM.md) and [LICENSE](LICENSE).

## Using the settings page

- Choose a scope, search or filter skills, and select a name to expand its details. **Import skills** and **Trash** start collapsed. Press Escape to clear a search. Use the arrow keys or Home/End to switch tabs without discarding an open MCP draft.
- In **MCP servers**, select **Add server** or **Edit**. Enter one stdio argument per line. **Advanced options** holds the optional absolute working directory and environment or header references. Save and Test highlight the first invalid field and open advanced options when necessary. Cancel or Escape asks before discarding edits.
- **Refresh does not replace a draft.** If the server list revision changes, Save is disabled for an existing draft. **Reload server** asks before replacing your edits with the latest editable entry. If the server was removed or is no longer editable, its draft cannot be saved or reloaded. Drafts are held in the mounted editor, not stored for a restart.
- A conflicting save refreshes the list without retrying the write. A committed change is reported as saved even if the runtime update or list refresh fails; refresh the list rather than repeating the write.

## Scope and permissions

- Browse, preview, import, disable, trash and restore user and registered-workspace skills. Disabling changes DSH visibility, not the skill files. Workspace overrides do not apply outside that workspace. Previously seen conversation content is not erased, and this is not a filesystem sandbox.
- Manage stdio and Streamable HTTP MCP connections. New connections start disabled. Testing or enabling a connection can start a process or contact a remote service. Existing native DSH connections can be toggled through the Host plugin manager, but their configuration and credentials are read-only here. MCP changes affect the current profile, not just one session.
- Use existing DSH credential or environment references for secrets. Each header reference supplies its entire header value. Do not put secrets in commands, URLs, or literal configuration values. Manager state and recoverable trash are stored in the current profile; legacy upstream state is not imported automatically.
- The `skills_mcp_manager` Agent tool shares the Host service with the UI, subject to session approval for mutations and connection tests. The settings API requires an authenticated local request. A successful connection test is not a continuous health check.

## Build from source

The manifest declares DSH `0.2.2-rc.1`, `0.2.2-rc.3` or `0.2.2-rc.5`. The checked-in lockfile fixes the development SDK at `0.2.2-rc.1`. Use the supported Node and pnpm versions (Node `^22.19.0` or `>=24`; pnpm 11 supports the lockfile):

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm run typecheck
pnpm test
pnpm run build
npm pack --dry-run --ignore-scripts
```

Generated `lib/` files and dependencies are not checked in. Build first, then install the local bundle directory through the Harness Plugins UI if desired. Do not edit profile files by hand. The integration tests use temporary directories and a synthetic MCP process, not the live profile.

Optional: on a POSIX shell in a DSH Desktop `0.2.2-rc.5` environment with `DSH_INSTALL_DIR` and `DSH_NODE_EXECUTABLE` set by Harness and a separate Node executable on `PATH`, run `pnpm run test:rc5`. This reads SDK modules, the settings slot contract and both theme palettes in place. The test uses the bundled Electron executable in Node mode, verifies the exact release and frontend asset, and never copies the installed SDK into the bundle. These checks do not exercise the live settings UI.
