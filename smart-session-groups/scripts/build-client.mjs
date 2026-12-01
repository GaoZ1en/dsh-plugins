import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';

export const UPSTREAM_SHA256 = 'bb31f7870381f737b2cb45db4c7911a08a4949856bc86b648a10d3e85a3e9f89';
const UPSTREAM = '@deepseek-ai/dsh-client-ui-workspace/client';
const require = createRequire(import.meta.url);
export const readUpstream = () => readFile(require.resolve(UPSTREAM), 'utf8');
const root = fileURLToPath(new URL('../', import.meta.url));
export const sha256 = value => createHash('sha256').update(value).digest('hex');
const license = readFileSync(resolve(root, 'THIRD_PARTY_LICENSES/dsh-client-ui-workspace.MIT'), 'utf8');
if (sha256(license) !== 'ebb4f09972aee8608be255debaf78451a68e95c290f55c240dec2ecfa16ea6be') {
  throw new Error('Upstream workspace license differs from the pinned npm package notice');
}

export function replaceOnce(source, before, after, label) {
  const first = source.indexOf(before);
  if (first < 0 || source.indexOf(before, first + before.length) !== -1) throw new Error(`Expected exactly one upstream anchor: ${label}`);
  return source.slice(0, first) + after + source.slice(first + before.length);
}

// The npm and Desktop builds assign different CSS-module class names. Use addon-owned
// styles and class names so an existing native tag cannot suppress or restyle the addon.
export const PUBLIC_CSS_MODULES = [
  ['rows/WorkspaceBrowser', 'bhn1Oq_', 'dshSgWorkspace_'],
  ['rows/Rows', 'YDXeBa_', 'dshSgRows_'],
  ['WorkspacePicker', '_G5b-a_', 'dshSgPicker_'],
];

export function deriveClient(upstream, runtime, ui, addon) {
  if (sha256(upstream) !== UPSTREAM_SHA256) throw new Error('Official workspace baseline SHA256 mismatch; audit the new upstream before changing transforms');
  const edits = [];
  const change = (label, before, after) => { upstream = replaceOnce(upstream, before, after, label); edits.push({ label, before, after }); };
  const loaderStart = 'window.__ModuleLoader__.load({';
  change('preserve upstream license inline', loaderStart,
    `/*! Derived from @deepseek-ai/dsh-client-ui-workspace 0.2.2-rc.1.\n${license}*/\n${loaderStart}`);
  change('module identity', 'id: "@deepseek-ai/dsh-client-ui-workspace",', 'id: "@koishi/dsh-smart-session-groups",');
  // Do not execute the upstream apply again: its service owns the conversation dependency.
  // Keep the original provider and child declarations alive; alias only sidebar render occurrences.
  // Groups render the complete filtered workspace list; native pagination stays for the
  // no-workspace section and the untouched FlatList. All original row code stays in place.
  change('workspace grouped rows', '\t\t\t\tconst sessions = visible.rows;', '\t\t\t\tconst sessions = workspaceId === void 0 ? visible.rows : group.sessions;');
  change('group renderer occurrence', '\t\t\t\t\t\tsessions.map((node) => {', '\t\t\t\t\t\trenderSmartWorkspaceSessions({ workspaceId, expanded: group.expanded, nodes: group.sessions, fallbackNodes: visible.rows, currentId: current, revealSessionId, orderBy: rowState.orderBy }, (node, smartDrag) => {');
  change('preserve native sorting mode', '\t\t\tconst rowState = (0, react.useMemo)(() => ({\n\t\t\t\t...orderState,\n\t\t\t\tarchivedFilter\n\t\t\t}), [orderState, archivedFilter]);', '\t\t\tconst rowState = (0, react.useMemo)(() => ({\n\t\t\t\t...orderState,\n\t\t\t\tarchivedFilter,\n\t\t\t\torderBy\n\t\t\t}), [orderState, archivedFilter, orderBy]);');
  change('group drag adapter', '\t\t\t\t\t\t\t\tdrag: dragProps,', '\t\t\t\t\t\t\t\tdrag: smartDrag ?? dragProps,');
  change('workspace pagination', '\t\t\t\t\t\tcollapsed.hiddenCount > 0 && (0, react_jsx_runtime.jsx)("button", {', '\t\t\t\t\t\tworkspaceId === void 0 && collapsed.hiddenCount > 0 && (0, react_jsx_runtime.jsx)("button", {');
  const plain = (source, isUI = false) => {
    if (isUI) source = replaceOnce(source, "import { SMART_GROUPS_MIME, createSmartWorkspaceController, smartGroupTree, smartGroupOptions, smartDropOperation, smartBatchRequest, smartVisibleSessions, loadSmartViewState, saveSmartViewState } from './client-runtime.js';\n", '', 'UI helper import');
    source = source.replace(/^export (?=(?:function|const) )/gm, '');
    if (/^\s*(?:import|export)\s/m.test(source) || /\brequire\s*\(/.test(source)) throw new Error('Client additions must have no external dependencies');
    return source;
  };
  const addition = `\n\t\t// BEGIN smart-session-groups additions (deterministically inlined)\n${plain(runtime)}\n${plain(ui, true)}\n${plain(addon)}\nconst { SmartWorkspaceBrowser, renderSmartWorkspaceSessions, SmartGroupsSettings } = createSmartGroupsComponents(react, WorkspaceBrowser, _deepseek_ai_dsh_client_ui_primitives);\nfunction applySmartSidebar(ctx) {\n  const api = createSmartGroupsApi(ctx.connection);\n  ctx.effect(() => attachSmartGroupCreation(ctx, api), 'smart-groups: native session creation');\n  ctx.effect(() => installSmartGroupSettings(ctx, SmartGroupsSettings, api), 'smart-groups: global settings page');\n  ctx.effect(() => attachSmartGroupMenu(ctx, api), 'smart-groups: native menu');\n  ctx.effect(() => installSmartSidebarAddon(ctx, react, SmartWorkspaceBrowser, api), 'smart-groups: sidebar aliases');\n}\n\t\t// END smart-session-groups additions\n`;
  change('inline grouping implementation', '\t\texports.apply = apply;', addition + '\t\texports.apply = applySmartSidebar;');
  change('depend on native provider without replacing it', '\t\texports.inject = inject;', '\t\texports.inject = ["connection", "slots", "uiWorkspace", "contextMenus", "workspaces", "sessions"];');
  change('remove stale upstream source map', '//# sourceMappingURL=client.js.map', '// Upstream source map omitted: deterministic derivative; see UPSTREAM.md.');
  for (const [module, originalClass, addonClass] of PUBLIC_CSS_MODULES) {
    const file = `${module}.module.css`;
    const basename = file.split('/').at(-1);
    const pathTail = `/packages/client/ui-workspace/src/client/${file}.mjs`;
    const [region] = upstream.split('\n').filter(line => line.includes('dsh-css:') && line.endsWith(pathTail));
    const start = upstream.indexOf(region);
    const end = upstream.indexOf('\n\t\t//#endregion', start);
    if (!region || end < 0) throw new Error(`Cannot locate npm CSS module: ${file}`);
    const before = upstream.slice(start, end);
    const after = replaceOnce(before, region, `\t\t//#region ${file}`, `strip build metadata for ${file}`)
      .replaceAll(originalClass, addonClass);
    const tag = replaceOnce(after, `"@deepseek-ai/dsh-client-ui-workspace/${basename}"`, `"@koishi/dsh-smart-session-groups/${basename}"`, file);
    change(`isolate CSS module ${file}`, before, replaceOnce(tag,
      'tag.dataset.plugin = "@deepseek-ai/dsh-client-ui-workspace";', 'tag.dataset.plugin = "@koishi/dsh-smart-session-groups";', `CSS owner for ${file}`));
  }
  // The same require set is a hard invariant, not a bundler external fallback.
  const requires = source => [...source.matchAll(/\brequire\("([^"]+)"\)/g)].map(match => match[1]).sort();
  let original = upstream;
  for (const edit of [...edits].reverse()) original = replaceOnce(original, edit.after, edit.before, `reverse ${edit.label}`);
  if (JSON.stringify(requires(original)) !== JSON.stringify(requires(upstream))) throw new Error('Unexpected client dependency');
  if (sha256(original) !== UPSTREAM_SHA256) throw new Error('Transform failed byte-for-byte reversibility');
  return { code: upstream, edits };
}

export async function buildClient() {
  const [upstream, runtime, ui, addon] = await Promise.all([readUpstream(), ...['src/client-runtime.js', 'src/client-ui.js', 'src/client-addon.js'].map(path => readFile(resolve(root, path), 'utf8'))]);
  const { code, edits } = deriveClient(upstream, runtime, ui, addon);
  await mkdir(resolve(root, 'lib'), { recursive: true });
  await writeFile(resolve(root, 'lib/client.js'), code);
  console.log(`Built lib/client.js: ${Buffer.byteLength(code)} bytes, SHA256 ${sha256(code)}, ${edits.length} audited edits`);
  return code;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await buildClient();
