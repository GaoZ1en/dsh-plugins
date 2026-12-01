import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { COLOR_OVERRIDES } from '../src/palette.js';

function resolveToken(token, mode, seen = new Set()) {
  assert(!seen.has(token), `Cyclic color reference: ${token}`);
  seen.add(token);
  const value = COLOR_OVERRIDES[token]?.[mode];
  assert(value, `Missing ${token}/${mode}`);
  const ref = /^var\((--dsw-[a-z0-9-]+)\)$/.exec(value);
  return ref ? resolveToken(ref[1], mode, seen) : value;
}
const washes = ['top', 'top-clear', 'bottom', 'bottom-clear'];
const glass = ['fill', 'hover', 'collapsed-fill', 'collapsed-hover'];

test('sidebar top, tab navigation ground and caption clearance use identical light/dark colors', () => {
  assert.deepEqual(COLOR_OVERRIDES['--dsw-alias-bg-module-platform'], COLOR_OVERRIDES['--dsw-specific-sidebar-fill']);
  for (const mode of ['light', 'dark']) {
    assert.equal(resolveToken('--dsw-specific-sidebar-tint', mode), resolveToken('--dsw-alias-bg-module-platform', mode));
  }
});

test('macOS existing sidebar surface uses the same opaque fill as the shared palette', () => {
  for (const mode of ['light', 'dark']) {
    assert.equal(resolveToken('--dsw-specific-sidebar-tint', mode), COLOR_OVERRIDES['--dsw-specific-sidebar-fill'][mode]);
    assert.match(resolveToken('--dsw-specific-sidebar-tint', mode), /^#[0-9a-f]{6}$/);
    for (const suffix of washes) assert.equal(resolveToken(`--dsw-specific-sidebar-wash-${suffix}`, mode), 'transparent');
  }
});

test('normal and collapsed native controls share opaque coordinated fill and distinct hover', () => {
  for (const mode of ['light', 'dark']) {
    const fill = resolveToken('--dsw-specific-sidebar-glass-fill', mode);
    const hover = resolveToken('--dsw-specific-sidebar-glass-hover', mode);
    assert.equal(fill, resolveToken('--dsw-specific-selector', mode));
    assert.equal(hover, resolveToken('--dsw-alias-interactive-bg-hover-solid', mode));
    assert.notEqual(fill, hover);
    assert.equal(resolveToken('--dsw-specific-sidebar-glass-collapsed-fill', mode), fill);
    assert.equal(resolveToken('--dsw-specific-sidebar-glass-collapsed-hover', mode), hover);
    for (const suffix of glass) assert.match(resolveToken(`--dsw-specific-sidebar-glass-${suffix}`, mode), /^#[0-9a-f]{6}$/);
  }
});

test('sidebar and controls preserve primary/secondary text contrast in both schemes', () => {
  const luminance = hex => {
    const [r, g, b] = hex.slice(1).match(/../g).map(x => parseInt(x, 16) / 255)
      .map(x => x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  for (const mode of ['light', 'dark']) for (const label of ['primary', 'secondary']) {
    for (const surface of ['--dsw-specific-sidebar-tint', ...glass.map(suffix => `--dsw-specific-sidebar-glass-${suffix}`)]) {
      const a = luminance(resolveToken(`--dsw-alias-label-${label}`, mode)), b = luminance(resolveToken(surface, mode));
      assert((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) >= 4.5, `${mode}/${label}/${surface}`);
    }
  }
});

test('installed Desktop consumes the macOS tokens, with no added layout or DOM layer', {
  skip: (!process.versions.electron || !process.env.DSH_INSTALL_DIR) && 'Requires the ASAR-aware Electron runtime and DSH_INSTALL_DIR',
}, async () => {
  const require = createRequire(import.meta.url);
  const source = async (name, file) => readFile(join(dirname(require.resolve(name + '/package.json', { paths: [process.env.DSH_INSTALL_DIR] })), file), 'utf8');
  const css = await source('@deepseek-ai/dsh-client-ui-layout', 'src/client/AppFrame.module.css');
  assert(css.includes('var(--dsw-specific-sidebar-tint)'));
  for (const suffix of washes) assert(css.includes(`var(--dsw-specific-sidebar-wash-${suffix})`));
  const controls = await source('@deepseek-ai/dsh-client-ui-sidebar', 'src/client/SidebarRoot.module.css');
  for (const suffix of glass) assert(controls.includes(`var(--dsw-specific-sidebar-glass-${suffix})`));
  const client = await readFile(new URL('../src/client.js', import.meta.url), 'utf8');
  assert.doesNotMatch(client, /querySelector|document\.body|setVibrancy|backdrop-filter|data-dsh-tab-bar/);
  // Existing frame backing may be painted, but its official structure is not replaced.
  assert(css.includes('background: transparent'));
  const layout = await source('@deepseek-ai/dsh-client-ui-layout', 'src/client/AppFrame.tsx');
  assert(layout.includes('data-shell-bottom'));
  assert(layout.includes('data-shell-overlay'));
});
