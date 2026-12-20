import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';
import katex from 'katex';
import { createCopyHandler, createClient } from '../src/client.js';

function fixture(content = '<p>复制 <strong>Markdown</strong></p>', { kind = 'assistant-step', outerAttrs = '' } = {}) {
  const dom = new JSDOM(`<!doctype html><body><section data-chat-flow-kind="${kind}" data-chat-node-key="assistant:1" ${outerAttrs}><div id="source" data-text-interaction-source="">${content}</div></section></body>`, { pretendToBeVisual: true });
  const saved = new Map();
  for (const key of ['window', 'document', 'Node', 'Element', 'HTMLElement', 'Text', 'Range', 'NodeFilter', 'getComputedStyle']) {
    saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value: key === 'getComputedStyle' ? dom.window.getComputedStyle.bind(dom.window) : key === 'window' ? dom.window : dom.window[key] });
  }
  const doc = dom.window.document;
  const source = doc.querySelector('#source');
  function select(element = source) {
    const range = doc.createRange();
    range.selectNodeContents(element);
    const selection = dom.window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    return selection;
  }
  return { dom, doc, source, select, close() {
    dom.window.close();
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  } };
}
function withFixture(fn, content, options) {
  const f = fixture(content, options);
  try { return fn(f); } finally { f.close(); }
}
function copyEvent(doc, { clipboard = true, alreadyPrevented = false, throwType = null } = {}) {
  const event = new doc.defaultView.Event('copy', { bubbles: true, cancelable: true });
  const values = new Map();
  const writes = [];
  if (clipboard) Object.defineProperty(event, 'clipboardData', { value: { setData(type, value) {
    writes.push([type, value]);
    if (type === throwType || throwType === '*') throw new Error('clipboard unavailable');
    values.set(type, value);
  } } });
  if (alreadyPrevented) event.preventDefault();
  return { event, values, writes };
}

test('handler uses supplied document.getSelection and writes matching Markdown MIME payloads', () => {
  withFixture(({ doc, select }) => {
    select();
    const original = doc.getSelection.bind(doc);
    let reads = 0;
    doc.getSelection = () => { reads++; return original(); };
    const { event, values } = copyEvent(doc);
    assert.equal(createCopyHandler(doc)(event), true);
    assert.ok(reads > 0);
    assert.equal(event.defaultPrevented, true);
    assert.equal(values.get('text/plain'), values.get('text/markdown'));
    assert.match(values.get('text/plain'), /复制 (?:\*\*Markdown\*\*|__Markdown__)/);
    assert.equal(values.has('text/html'), false, 'do not promote rendered HTML over Markdown');
  });
});
test('ordinary plain text is handled without inventing formatting', () => {
  withFixture(({ doc, select }) => {
    select();
    const { event, values } = copyEvent(doc);
    assert.equal(createCopyHandler(doc)(event), true);
    assert.equal(values.get('text/plain'), '纯文本');
    assert.equal(values.get('text/markdown'), '纯文本');
  }, '<p>纯文本</p>');
});
test('mixed Chinese and formula copy retains one TeX source', () => {
  const source = String.raw`X_\xi\cdot\theta-\alpha_\xi`;
  withFixture(({ doc, select }) => {
    select();
    const { event, values } = copyEvent(doc);
    assert.equal(createCopyHandler(doc)(event), true);
    const result = values.get('text/plain');
    assert.ok(result.includes(`$${source}$`));
    assert.equal(result.split(source).length - 1, 1);
  }, `<p>按 ${katex.renderToString(source)} 推导，保留边界。</p>`);
});
test('missing clipboardData falls back without canceling native copy', () => {
  withFixture(({ doc, select }) => {
    select();
    const { event, writes } = copyEvent(doc, { clipboard: false });
    assert.equal(createCopyHandler(doc)(event), false);
    assert.equal(event.defaultPrevented, false);
    assert.equal(writes.length, 0);
  });
});
test('an already handled copy is not overwritten', () => {
  withFixture(({ doc, select }) => {
    select();
    const { event, writes } = copyEvent(doc, { alreadyPrevented: true });
    assert.equal(createCopyHandler(doc)(event), false);
    assert.equal(writes.length, 0);
    assert.equal(event.defaultPrevented, true);
  });
});
for (const throwType of ['text/plain', 'text/markdown']) {
  test(`clipboard ${throwType} write failure returns false and does not cancel default`, () => {
    withFixture(({ doc, select }) => {
      select();
      const { event } = copyEvent(doc, { throwType });
      assert.doesNotThrow(() => assert.equal(createCopyHandler(doc)(event), false));
      assert.equal(event.defaultPrevented, false);
    });
  });
}
test('selection read errors fall back safely', () => {
  withFixture(({ doc }) => {
    doc.getSelection = () => { throw new Error('selection unavailable'); };
    const { event, writes } = copyEvent(doc);
    assert.doesNotThrow(() => assert.equal(createCopyHandler(doc)(event), false));
    assert.equal(event.defaultPrevented, false);
    assert.equal(writes.length, 0);
  });
});
test('no selection does not copy an entire reply implicitly', () => {
  withFixture(({ doc }) => {
    const { event, writes } = copyEvent(doc);
    assert.equal(createCopyHandler(doc)(event), false);
    assert.equal(event.defaultPrevented, false);
    assert.equal(writes.length, 0);
  });
});
for (const [label, content, options] of [
  ['user', '<p>user</p>', { kind: 'user' }],
  ['tool', '<p>tool</p>', { kind: 'tool-call' }],
  ['streaming', '<p>not settled</p>', { outerAttrs: 'data-streaming="true"' }],
  ['hidden ancestor', '<p>hidden</p>', { outerAttrs: 'hidden' }],
  ['reasoning ancestor', '<p>reasoning</p>', { outerAttrs: 'data-variant="think"' }],
  ['Chat reasoning group', '<p>reasoning</p>', { outerAttrs: 'data-chat-group-part="reasoning"' }],
  ['hidden Chat process', '<p>hidden process</p>', { outerAttrs: 'data-turn-process-hidden="true"' }],
  ['editable', '<div contenteditable="true">draft</div>'],
  ['invalid math', '<span class="katex-error">\\invalid</span>'],
  ['math without source', '<span class="katex"><span class="katex-html">x</span></span>'],
  ['blank annotation', '<span class="katex"><annotation encoding="application/x-tex"> </annotation></span>'],
  ['ambiguous formula', '<span class="katex"><annotation encoding="application/x-tex">x</annotation><annotation encoding="application/x-tex">y</annotation></span>'],
]) {
  test(`handler leaves ${label} selection and clipboard untouched`, () => {
    withFixture(({ doc, select }) => {
      select();
      const { event, writes } = copyEvent(doc);
      assert.equal(createCopyHandler(doc)(event), false);
      assert.equal(event.defaultPrevented, false);
      assert.equal(writes.length, 0);
    }, content, options);
  });
}
test('an assistant step without a durable text source is never intercepted', () => {
  withFixture(({ doc, source, select }) => {
    source.removeAttribute('data-text-interaction-source');
    select();
    const { event, writes } = copyEvent(doc);
    assert.equal(createCopyHandler(doc)(event), false);
    assert.equal(event.defaultPrevented, false);
    assert.equal(writes.length, 0);
  });
});
test('focused textarea prevents hijacking even while the document has an assistant selection', () => {
  withFixture(({ doc, select }) => {
    const textarea = doc.createElement('textarea');
    textarea.value = 'private draft';
    doc.body.append(textarea);
    textarea.focus();
    select();
    assert.equal(doc.activeElement, textarea);
    assert.equal(doc.getSelection().isCollapsed, false);
    const { event, writes } = copyEvent(doc);
    assert.equal(createCopyHandler(doc)(event), false);
    assert.equal(event.defaultPrevented, false);
    assert.equal(writes.length, 0);
  });
});
test('native button copy event is not intercepted despite an existing assistant selection', () => {
  withFixture(({ doc, select }) => {
    select();
    const button = doc.createElement('button');
    button.textContent = 'native copy';
    doc.body.append(button);
    const handler = createCopyHandler(doc);
    let handled;
    button.addEventListener('copy', (event) => { handled = handler(event); });
    const { event, writes } = copyEvent(doc);
    button.dispatchEvent(event);
    assert.equal(event.target, button);
    assert.equal(handled, false);
    assert.equal(event.defaultPrevented, false);
    assert.equal(writes.length, 0);
  });
});
test('RC.1 toolbar, action icons and non-cancelable copies retain native ownership', () => {
  withFixture(({ doc, source, select }) => {
    select();
    doc.addEventListener('copy', createCopyHandler(doc), true);
    for (const attr of ['data-code-block-banner', 'role="button"', 'data-text-interaction-exclude']) {
      doc.body.insertAdjacentHTML('beforeend', `<div ${attr}><svg><path/></svg></div>`);
      const { event, writes } = copyEvent(doc);
      doc.body.lastElementChild.querySelector('path').dispatchEvent(event);
      assert.equal(event.defaultPrevented, false);
      assert.deepEqual(writes, []);
    }
    const { event, writes } = copyEvent(doc);
    Object.defineProperty(event, 'cancelable', { value: false });
    source.dispatchEvent(event);
    assert.deepEqual(writes, []);
  });
});

test('hidden selection endpoint is not claimed by the clipboard handler', () => {
  withFixture(({ doc, select }) => {
    select(doc.querySelector('#secret'));
    const { event, writes } = copyEvent(doc);
    assert.equal(createCopyHandler(doc)(event), false);
    assert.equal(event.defaultPrevented, false);
    assert.equal(writes.length, 0);
  }, '<p>visible<span id="secret" style="display:none">SECRET</span>end</p>');
});
test('client effects own a capture listener and dispose removes exactly that listener', () => {
  withFixture(({ doc, source, select }) => {
    const client = createClient(doc);
    assert.deepEqual(client.inject, []);
    const added = [];
    const removed = [];
    const originalAdd = doc.addEventListener.bind(doc);
    const originalRemove = doc.removeEventListener.bind(doc);
    doc.addEventListener = (name, listener, options) => { added.push([name, listener, options]); originalAdd(name, listener, options); };
    doc.removeEventListener = (name, listener, options) => { removed.push([name, listener, options]); originalRemove(name, listener, options); };
    const disposers = [];
    let effectCalls = 0;
    client.apply({ effect(body) {
      effectCalls++;
      const dispose = body();
      assert.equal(typeof dispose, 'function');
      disposers.push(dispose);
      return dispose;
    } });
    assert.ok(effectCalls > 0);
    const registration = added.find(([name]) => name === 'copy');
    assert.ok(registration, 'register a document copy listener');
    assert.ok(registration[2] === true || registration[2]?.capture === true, 'listen in capture phase');
    select();
    const first = copyEvent(doc);
    source.dispatchEvent(first.event);
    assert.equal(first.event.defaultPrevented, true);
    assert.ok(first.values.get('text/plain'));
    for (const dispose of disposers.reverse()) dispose();
    assert.ok(removed.some(([name, listener, options]) => name === 'copy' && listener === registration[1] && (options === true || options?.capture === true)));
    const after = copyEvent(doc);
    source.dispatchEvent(after.event);
    assert.equal(after.event.defaultPrevented, false);
    assert.equal(after.writes.length, 0);
  });
});
test('repeated activation and disposal do not leave copy interception behind', () => {
  withFixture(({ doc, source, select }) => {
    select();
    for (let index = 0; index < 3; index++) {
      const disposers = [];
      createClient(doc).apply({ effect(fn) { const dispose = fn(); disposers.push(dispose); return dispose; } });
      const active = copyEvent(doc);
      source.dispatchEvent(active.event);
      assert.equal(active.event.defaultPrevented, true);
      for (const dispose of disposers) dispose();
      const inactive = copyEvent(doc);
      source.dispatchEvent(inactive.event);
      assert.equal(inactive.event.defaultPrevented, false);
      assert.equal(inactive.writes.length, 0);
    }
  });
});
test('built client registers the exact module id and has zero runtime module dependencies', async () => {
  const url = new URL('../lib/client.js', import.meta.url);
  const bundle = await readFile(url, 'utf8');
  assert.doesNotMatch(bundle, /^\s*import\s/m, 'the browser artifact must be self-contained');
  assert.doesNotMatch(bundle, /\bimport\s*\(/, 'no dynamic runtime imports');
  assert.doesNotMatch(bundle, /\brequire\s*\(/, 'no runtime require calls');
  const registrations = [];
  const dom = new JSDOM('<!doctype html><body></body>');
  try {
    const context = vm.createContext({ window: { __ModuleLoader__: { load(entry) { registrations.push(entry); } } }, document: dom.window.document, console });
    vm.runInContext(bundle, context, { filename: 'markdown-copy/lib/client.js', timeout: 1000 });
    assert.equal(registrations.length, 1);
    const [registration] = registrations;
    assert.equal(registration.id, '@koishi/dsh-markdown-copy');
    assert.equal(typeof registration.factory, 'function');
    const exports = registration.factory((id) => { throw new Error(`unexpected runtime dependency: ${id}`); });
    assert.ok(exports && typeof exports === 'object');
    assert.equal(typeof exports.apply, 'function');
    assert.equal(Array.from(exports.inject).length, 0);
  } finally { dom.window.close(); }
});
