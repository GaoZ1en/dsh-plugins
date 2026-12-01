import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { JSDOM } from 'jsdom';

const sdkRoot = process.env.DSH_SDK_ROOT;
test('installed DSH frontend retains the guarded semantic markers', { skip: !sdkRoot && 'Set DSH_SDK_ROOT to inspect a local DSH installation' }, async () => {
  const sdk = resolve(sdkRoot);
  const { name, version } = JSON.parse(await readFile(join(sdk, 'package.json'), 'utf8'));
  assert.equal(name, '@deepseek-ai/dsh');
  const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  assert.ok(manifest.engines.dsh.split(' || ').includes(version), `DSH ${version} is not a declared target`);
  const assets = resolve(sdk, '../dsh-web-frontend/dist/assets');
  const entries = (await readdir(assets)).filter(name => /^index-.*\.js$/.test(name));
  assert.equal(entries.length, 1);
  const source = await readFile(join(assets, entries[0]), 'utf8');
  for (const marker of ['data-text-interaction-source', 'data-code-block-banner', 'data-code-block-content', 'md-code-block']) assert.ok(source.includes(marker), marker);
  // Exact minified emitted expression: MarkdownText enables sources only for
  // the supplied textInteractionSource prop. This checks an artifact, not DOM.
  assert.match(source, /["'`]data-text-interaction-source["'`]:\s*[\w$]+\s*\?\s*(?:""|''|``)\s*:\s*void 0/);
});
test('original plugin icon is well-formed standalone SVG without external assets', async () => {
  const svg = await readFile(new URL('../icon.svg', import.meta.url), 'utf8');
  const dom = new JSDOM(svg, { contentType: 'image/svg+xml' });
  try {
    assert.equal(dom.window.document.documentElement.localName, 'svg');
    assert.equal(dom.window.document.documentElement.namespaceURI, 'http://www.w3.org/2000/svg');
    assert.equal(dom.window.document.querySelector('parsererror'), null);
    assert.equal(dom.window.document.querySelector('script, foreignObject, image, use'), null);
    assert.ok(dom.window.document.querySelector('path'));
  } finally { dom.window.close(); }
});
