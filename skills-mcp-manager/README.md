# Skills & MCP Manager for DeepSeek Harness

A community fork of [zebbkira/dsh-skills-mcp-manager](https://github.com/zebbkira/dsh-skills-mcp-manager). Adds **Skills & MCP** to the Harness settings; no separate web service is needed. Version `0.2.2-koishi.4.public.1` shares the `0.2.2-koishi.4` Host and client fixes and retains the public `yaml` pin at `2.8.4`. A committed MCP change is reported as saved even if the runtime update or list refresh fails; refresh the list rather than repeating the write. See [upstream provenance and attribution](UPSTREAM.md) and [LICENSE](LICENSE).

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
