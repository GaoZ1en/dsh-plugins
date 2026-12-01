import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import vm from 'node:vm';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import katex from 'katex';
const installed = process.argv[2];
assert.ok(installed, 'Pass the installed package directory explicitly');
const bytes = await readFile(path.join(installed, 'lib/client.js'));
const own = await readFile(new URL('../lib/client.js', import.meta.url));
assert.deepEqual(bytes, own, 'installed Client must match the tested build byte for byte');
const tex = String.raw`\theta\to\omega\to X_\xi\cdot\theta-\alpha_\xi`;
const dom = new JSDOM(`<!doctype html><body><section data-chat-flow-kind="assistant-step"><div data-text-interaction-source><p>按 ${katex.renderToString(tex)} 推导，得到 ${katex.renderToString('c=3/(2G)')}。</p></div></section></body>`, { pretendToBeVisual: true });
let entry;
const disposers = [];
try {
  const document = dom.window.document;
  vm.runInNewContext(bytes.toString(), { window: { __ModuleLoader__: { load(value) { entry = value; } } }, document }, { timeout: 1000 });
  assert.equal(entry.id, '@koishi/dsh-markdown-copy');
  entry.factory().apply({ effect(fn) { const dispose = fn(); disposers.push(dispose); return dispose; } });
  const source = document.querySelector('[data-text-interaction-source]');
  const range = document.createRange();
  range.selectNodeContents(source);
  document.getSelection().addRange(range);
  function copy() {
    const event = new dom.window.Event('copy', { bubbles: true, cancelable: true });
    const payload = new Map();
    Object.defineProperty(event, 'clipboardData', { value: { setData(type, value) { payload.set(type, value); } } });
    source.dispatchEvent(event);
    return { event, payload };
  }
  const result = copy();
  assert.equal(result.event.defaultPrevented, true);
  assert.equal(result.payload.get('text/plain'), result.payload.get('text/markdown'));
  assert.ok(result.payload.get('text/plain').includes(`$${tex}$`));
  assert.equal(result.payload.get('text/plain').split(tex).length - 1, 1);
  assert.ok(result.payload.get('text/plain').includes('$c=3/(2G)$'));
  for (const dispose of disposers.splice(0).reverse()) dispose();
  const disabled = copy();
  assert.equal(disabled.event.defaultPrevented, false);
  assert.equal(disabled.payload.size, 0);
  console.log(JSON.stringify({ installedPackage: installed, clientSHA256: createHash('sha256').update(bytes).digest('hex'), moduleFactory: 'passed', copyEventInJSDOM: 'passed', disposal: 'passed', markdown: result.payload.get('text/plain'), realBrowserClipboard: 'not-tested', renderedPluginMetadata: 'not-tested' }, null, 2));
} finally {
  for (const dispose of disposers.reverse()) dispose();
  dom.window.close();
}
