import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';
import katex from 'katex';

const sdk = '0.3.0-rc.1';
const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
const root = process.env.DSH_SDK_ROOT;
const packages = root && resolve(root, 'node_modules', '@deepseek-ai');
const optional = { skip: !root && 'Set DSH_SDK_ROOT to a project with the RC.1 SDK' };
async function client(name) {
  const dir = join(packages, `dsh-client-ui-${name}`);
  const pkg = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8'));
  assert.equal(pkg.version, sdk);
  assert.equal(pkg.name, `@deepseek-ai/dsh-client-ui-${name}`);
  return readFile(join(dir, pkg.exports['./client'].default), 'utf8');
}
const [chat, primitives] = root ? await Promise.all(['chat', 'primitives'].map(client)) : [];

test('manifest targets the RC.1 runtime', () => {
  assert.equal(manifest.engines.dsh, sdk);
});

test('actual Chat client gates selection independently of whole-reply copy', optional, () => {
  for (const fragment of ['"data-chat-flow-kind":routedNode.kind', '`assistant-step`',
    '"data-chat-group-part":groupPart', '"data-turn-process-hidden":processHidden',
    'textInteractionSource:data.status===`settled`&&data.finalNode?.messageId!==void 0',
    'MessageIconActions,{text:assistantText(closing.blocks)']) {
    assert.ok(chat.includes(fragment), `Missing Chat contract: ${fragment}`);
  }
});

test('RC.1 Primitives retains selection sources, native code copying and KaTeX ownership', optional, () => {
  for (const marker of ['"data-text-interaction-source":textInteractionSource?``:void 0',
    'data-code-block-banner', 'data-code-block-content', 'md-code-block',
    'querySelector(`pre`)?.textContent??trimmed', 'writeClipboard(text).then(',
    'onCopy:event=>{copyKatexAsTex(event.nativeEvent,event.currentTarget)}']) {
    assert.ok(primitives.includes(marker), marker);
  }
});

test('RC.1 native math copy yields to the built client and resumes on Cordis disposal', optional, async () => {
  // Execute the audited pair of functions from the actual published module, not an app shell.
  assert.equal(createHash('sha256').update(primitives).digest('hex'),
    '61ee51dd5af12681961a3c2f7ad7d98596b721c663afb6682c0c3cb281213d2b');
  const start = primitives.indexOf('function closestFormula(');
  const end = primitives.indexOf('event.preventDefault()}', start);
  assert.ok(start >= 0 && end > start);
  const helpers = primitives.slice(start, end + 'event.preventDefault()}'.length);
  const { Context } = createRequire(import.meta.url)(join(packages, 'cordis'));
  const ctx = new Context();
  const dom = new JSDOM(`<section data-chat-flow-kind="assistant-step"><div data-text-interaction-source><strong>量</strong> ${katex.renderToString('x^2')}</div></section>`);
  try {
    const { document, Element, Event } = dom.window;
    const nativeCopy = vm.runInNewContext(`${helpers};copyKatexAsTex`, { Element }, { timeout: 1000 });
    const prose = document.querySelector('[data-text-interaction-source]');
    const range = document.createRange();
    range.selectNodeContents(prose);
    document.getSelection().addRange(range);
    prose.addEventListener('copy', event => nativeCopy(event, prose));
    function copy() {
      const writes = [];
      const event = new Event('copy', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'clipboardData', { value: { setData: (...args) => writes.push(args) } });
      prose.dispatchEvent(event);
      assert.equal(event.defaultPrevented, true);
      return writes;
    }
    const bundle = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8');
    let entry;
    vm.runInNewContext(bundle, { window: { __ModuleLoader__: { load(value) { entry = value; } } }, document }, { timeout: 1000 });
    assert.equal(entry.id, manifest.name);
    const installed = await ctx.plugin(entry.factory());
    assert.deepEqual(copy(), [['text/plain', '**量** $x^2$'], ['text/markdown', '**量** $x^2$']]);
    await installed.dispose();
    // JSDOM does not implement layout-dependent innerText. Assert ownership and HTML only.
    const native = copy();
    assert.deepEqual(native.map(([mime]) => mime), ['text/plain', 'text/html']);
    assert.equal(native[1][1], '<strong>量</strong> $x^2$');
  } finally {
    await ctx.fiber.dispose();
    dom.window.close();
  }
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
