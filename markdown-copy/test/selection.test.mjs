import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import katex from 'katex';
import { selectionToMarkdown } from '../src/selection.js';

// These are current-DSH DOM contracts, not a visual mock or a GUI verification.
const originalGlobals = new Map();
function fixture(content, { kind = 'assistant-step', sourceAttrs = '', wrapperAttrs = '' } = {}) {
  const dom = new JSDOM(`<!doctype html><body><section data-chat-flow-kind="${kind}" data-chat-node-key="assistant:1"><div ${wrapperAttrs}><div id="source" data-text-interaction-source="" ${sourceAttrs}>${content}</div></div></section></body>`, { pretendToBeVisual: true });
  for (const key of ['window', 'document', 'Node', 'Element', 'HTMLElement', 'Text', 'Range', 'NodeFilter', 'getComputedStyle']) {
    if (!originalGlobals.has(key)) originalGlobals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value: key === 'getComputedStyle' ? dom.window.getComputedStyle.bind(dom.window) : key === 'window' ? dom.window : dom.window[key] });
  }
  const doc = dom.window.document;
  const selection = dom.window.getSelection();
  const source = doc.querySelector('#source');
  function choose(start = source, startOffset, end = start, endOffset) {
    const range = doc.createRange();
    if (startOffset === undefined) range.selectNodeContents(start);
    else { range.setStart(start, startOffset); range.setEnd(end, endOffset); }
    selection.removeAllRanges();
    selection.addRange(range);
    return selection;
  }
  return { dom, doc, source, selection, choose, close() {
    dom.window.close();
    for (const [key, descriptor] of originalGlobals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
    originalGlobals.clear();
  } };
}
function withFixture(content, fn, options) {
  const f = fixture(content, options);
  try { return fn(f); } finally { f.close(); }
}
function tex(source, displayMode = false) {
  return katex.renderToString(source, { displayMode, throwOnError: true });
}
function snapshot(selection) {
  const range = selection.getRangeAt(0);
  return [selection.anchorNode, selection.anchorOffset, selection.focusNode, selection.focusOffset,
    range.startContainer, range.startOffset, range.endContainer, range.endOffset];
}
test('RC.1 file mention retains authored code, not its icon or action metadata', () => {
  withFixture('<p>见 <code><button type="button" aria-label="打开" title="路径"><svg><title>icon</title></svg>a_b.ts</button></code>。</p>', ({ choose }) => {
    assert.equal(selectionToMarkdown(choose()), '见 `a_b.ts`。');
  });
});

test('RC.1 code toolbar does not leak title, actions, or localized language fallback', () => {
  for (const [label, language] of [['Code', ''], ['代码', ''], ['diff', 'diff']]) {
    withFixture(`<p>看</p><div class="md-code-block" data-code-wrap="true"><div data-code-block-banner><div><span>${label}</span><span>Title</span></div><button>复制</button></div><div data-code-block-content><pre class="shiki css-variables"><code><span class="line"><span>+</span>x</span>\n<span class="line">-y</span></code></pre></div></div>`, ({ choose, doc }) => {
      for (const dark of [false, true]) {
        doc.body.toggleAttribute('data-ds-dark-theme', dark);
        assert.equal(selectionToMarkdown(choose()), '看\n\n```' + language + '\n+x\n-y\n```');
      }
    });
  }
});

function assertUnchanged(selection, before) {
  assert.deepEqual(snapshot(selection), before, 'copy must never mutate the live selection or its Range');
}
function textNodes(root) {
  const walker = root.ownerDocument.createTreeWalker(root, root.ownerDocument.defaultView.NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  return nodes;
}

const chain = String.raw`\theta \to \omega \to X_\xi\cdot\theta-\alpha_\xi`;
const charge = String.raw`c=3/(2G)`;
test('Chinese prose plus actual KaTeX yields one copy of each original TeX source', () => {
  withFixture(`<p>内容包括：按 ${tex(chain)} 推导哈密顿形式；得到经典中心荷 ${tex(charge)}。</p>`, ({ choose }) => {
    const result = selectionToMarkdown(choose());
    assert.equal(typeof result, 'string');
    assert.ok(result.includes(`$${chain}$`), result);
    assert.ok(result.includes(`$${charge}$`), result);
    assert.equal(result.split(chain).length - 1, 1, 'MathML and visual branches must not duplicate math');
    assert.equal(result.split(charge).length - 1, 1);
    assert.match(result, /内容包括：按 .* 推导哈密顿形式；得到经典中心荷 .*。/s);
    assert.ok(!result.includes('application/x-tex'));
  });
});
test('display KaTeX retains display delimiters', () => {
  const formula = String.raw`\int_{\partial\Sigma} k_\xi[\delta g;g]`;
  withFixture(tex(formula, true), ({ choose }) => {
    const result = selectionToMarkdown(choose());
    assert.match(result, /^\s*\$\$[\s\S]*\$\$\s*$/);
    assert.ok(result.includes(formula));
    assert.equal(result.split(formula).length - 1, 1);
  });
});
test('partially selected inline formula expands only a cloned Range', () => {
  withFixture(`<p>before ${tex(chain)} after</p>`, ({ doc, choose }) => {
    const mathText = textNodes(doc.querySelector('.katex-html')).find((node) => node.data.trim());
    const selection = choose(mathText, 0, mathText, Math.min(1, mathText.length));
    const before = snapshot(selection);
    assert.equal(selectionToMarkdown(selection)?.trim(), `$${chain}$`);
    assertUnchanged(selection, before);
  });
});
test('partial display formula stays display math without live selection mutation', () => {
  withFixture(tex(charge, true), ({ doc, choose }) => {
    const mathText = textNodes(doc.querySelector('.katex-html')).find((node) => node.data.trim());
    const selection = choose(mathText, 0, mathText, 1);
    const before = snapshot(selection);
    const result = selectionToMarkdown(selection);
    assert.match(result, /^\s*\$\$[\s\S]*\$\$\s*$/);
    assert.ok(result.includes(charge));
    assertUnchanged(selection, before);
  });
});
test('backward selections have document order and retain their direction', () => {
  withFixture(`<p>甲 ${tex(charge)} 乙</p>`, ({ source, selection }) => {
    const p = source.querySelector('p');
    selection.setBaseAndExtent(p.lastChild, p.lastChild.length, p.firstChild, 0);
    const before = snapshot(selection);
    const result = selectionToMarkdown(selection);
    assert.match(result, /甲.*\$c=3\/\(2G\)\$.*乙/s);
    assertUnchanged(selection, before);
  });
});
test('plain prose selection does not add unrelated message text', () => {
  withFixture('<p>只复制这一段，不复制后半段。</p>', ({ source, choose }) => {
    const text = source.querySelector('p').firstChild;
    assert.equal(selectionToMarkdown(choose(text, 0, text, 6)), '只复制这一段');
  });
});

for (const [label, content] of [
  ['plain', '<pre><code id="code">  a_1 = `x`\n\n    b ** c\n  tail  </code></pre>'],
  ['Shiki with raw newlines', '<pre><code id="code"><span class="line">  a_1 = `x`</span>\n<span class="line"></span>\n<span class="line">    b ** c</span>\n<span class="line">  tail  </span></code></pre>'],
  ['Shiki with CSS-only newlines', '<pre><code id="code"><span class="line">  a_1 = `x`</span><span class="line"></span><span class="line">    b ** c</span><span class="line">  tail  </span></code></pre>'],
]) {
  test(`internal ${label} code selection preserves spaces, blank lines and Markdown characters verbatim`, () => {
    withFixture(`<div class="md-code-block"><div data-code-block-banner data-text-interaction-exclude><span>python</span><button>复制</button></div><div data-code-block-content>${content}</div></div>`, ({ doc, choose }) => {
      const code = doc.querySelector('#code');
      const nodes = textNodes(code);
      const selection = choose(nodes[0], 0, nodes.at(-1), nodes.at(-1).length);
      const before = snapshot(selection);
      assert.equal(selectionToMarkdown(selection), '  a_1 = `x`\n\n    b ** c\n  tail  ');
      assertUnchanged(selection, before);
    });
  });
}
test('partial plain code copies only selected characters without fences or escaping', () => {
  withFixture('<pre><code>before a_b * c `d` after</code></pre>', ({ doc, choose }) => {
    const node = doc.querySelector('code').firstChild;
    const wanted = 'a_b * c `d`';
    const start = node.data.indexOf(wanted);
    assert.equal(selectionToMarkdown(choose(node, start, node, start + wanted.length)), wanted);
  });
});
test('prose plus code gets a language fence long enough for embedded backticks', () => {
  withFixture('<p>示例：</p><div class="md-code-block"><div data-code-block-banner data-text-interaction-exclude><span>javascript</span><button>复制</button></div><div data-code-block-content><pre><code class="language-javascript">const text = "```";\n  a_b();</code></pre></div></div><p>结束。</p>', ({ choose }) => {
    const result = selectionToMarkdown(choose());
    assert.match(result, /示例：/);
    assert.match(result, /(`{4,}|~{3,})javascript\nconst text = "```";\n  a_b\(\);\n\1/);
    assert.match(result, /结束。/);
    assert.equal(result.split('javascript').length - 1, 1, 'toolbar language is metadata, not copied prose');
  });
});
test('GFM headings, emphasis, links, nested lists and quotes retain structure', () => {
  withFixture('<h2>标题</h2><p><strong>重要</strong>与<em>强调</em>；<a href="https://example.org/p?q=1">论文</a>。</p><ul><li>第一项<ul><li>子项</li></ul></li><li>第二项</li></ul><ol start="3"><li>第三项</li></ol><blockquote><p>引文</p></blockquote>', ({ choose }) => {
    const result = selectionToMarkdown(choose());
    assert.match(result, /(?:^|\n)## 标题/);
    assert.ok(result.includes('**重要**') || result.includes('__重要__'));
    assert.match(result, /(?:\*强调\*|_强调_)/);
    assert.ok(result.includes('[论文](https://example.org/p?q=1)'));
    assert.match(result, /(?:^|\n)[-*+] 第一项/);
    assert.match(result, /\n[ \t]{2,}[-*+] 子项/);
    assert.match(result, /(?:^|\n)3[.)] 第三项/);
    assert.match(result, /(?:^|\n)> 引文/);
  });
});
test('table becomes GFM and escapes literal pipes', () => {
  withFixture('<table><thead><tr><th>量</th><th>值</th></tr></thead><tbody><tr><td>a|b</td><td><strong>二</strong></td></tr></tbody></table>', ({ choose }) => {
    const result = selectionToMarkdown(choose());
    assert.match(result, /\|\s*量\s*\|\s*值\s*\|/);
    assert.match(result, /\|\s*:?-{3,}:?\s*\|\s*:?-{3,}:?\s*\|/);
    assert.ok(result.includes('a\\|b'));
    assert.ok(result.includes('**二**') || result.includes('__二__'));
  });
});
test('partial link selection retains its href without copying unselected label text', () => {
  withFixture('<p><a href="https://example.org">甲乙丙丁</a></p>', ({ doc, choose }) => {
    const node = doc.querySelector('a').firstChild;
    assert.equal(selectionToMarkdown(choose(node, 1, node, 3))?.trim(), '[乙丙](https://example.org)');
  });
});
test('partial emphasis selection retains its wrapper but not unselected text', () => {
  withFixture('<p><strong>甲乙丙丁</strong></p>', ({ doc, choose }) => {
    const node = doc.querySelector('strong').firstChild;
    const result = selectionToMarkdown(choose(node, 1, node, 3))?.trim();
    assert.ok(result === '**乙丙**' || result === '__乙丙__', result);
  });
});
test('partial heading selection preserves heading semantics', () => {
  withFixture('<h3>甲乙丙丁</h3>', ({ doc, choose }) => {
    const node = doc.querySelector('h3').firstChild;
    assert.equal(selectionToMarkdown(choose(node, 1, node, 3))?.trim(), '### 乙丙');
  });
});

const unsupported = [
  ['user message', '<p>user</p>', { kind: 'user' }],
  ['tool message', '<p>tool</p>', { kind: 'tool-call' }],
  ['streaming message', '<p>unfinished</p>', { wrapperAttrs: 'data-streaming="true"' }],
  ['hidden source', '<p>hidden</p>', { sourceAttrs: 'hidden' }],
  ['inert source', '<p>inert</p>', { sourceAttrs: 'inert' }],
  ['display-none source', '<p>hidden</p>', { sourceAttrs: 'style="display:none"' }],
  ['reasoning slot', '<div data-slot="conversation.chat.reasoning.body">reasoning</div>'],
  ['reasoning ancestor', '<div data-variant="think"><p>reasoning</p></div>'],
  ['input', '<input value="private">'],
  ['textarea', '<textarea>private</textarea>'],
  ['contenteditable', '<div contenteditable="true">draft</div>'],
  ['missing math annotation', '<span class="katex"><span class="katex-html">x</span></span>'],
  ['KaTeX error', '<span class="katex-error" title="invalid">\\badcommand</span>'],
  ['merged table cell', '<table><tr><td colspan="2">merged</td></tr></table>'],
  ['row-spanning table cell', '<table><tr><td rowspan="2">merged</td></tr><tr></tr></table>'],
  ['image', '<p>before<img src="https://example.org/x.png" alt="figure">after</p>'],
  ['video', '<video src="https://example.org/x.mp4"></video>'],
];
for (const [label, content, options] of unsupported) {
  test(`unsupported ${label} returns null instead of plausible but lossy Markdown`, () => {
    withFixture(content, ({ choose }) => assert.equal(selectionToMarkdown(choose()), null), options);
  });
}
test('selection entirely within reasoning remains unsupported', () => {
  withFixture('<div data-variant="think"><p id="reason">private reasoning</p></div>', ({ doc, choose }) => {
    assert.equal(selectionToMarkdown(choose(doc.querySelector('#reason'))), null);
  });
});
test('selections crossing message boundaries return null', () => {
  withFixture('<p>first</p>', ({ doc, source, choose }) => {
    const second = doc.createElement('section');
    second.setAttribute('data-chat-flow-kind', 'assistant-step');
    second.setAttribute('data-chat-node-key', 'assistant:2');
    second.innerHTML = '<div data-text-interaction-source=""><p>second</p></div>';
    doc.body.append(second);
    assert.equal(selectionToMarkdown(choose(source.querySelector('p').firstChild, 0, second.querySelector('p').firstChild, 6)), null);
  });
});
test('selections crossing content sources in the same message return null', () => {
  withFixture('<p>first</p>', ({ doc, source, choose }) => {
    const second = doc.createElement('div');
    second.setAttribute('data-text-interaction-source', '');
    second.textContent = 'second';
    source.parentElement.append(second);
    assert.equal(selectionToMarkdown(choose(source.firstChild.firstChild, 0, second.firstChild, 6)), null);
  });
});
test('empty, collapsed and multi-range selections return null', () => {
  withFixture('<p>text</p>', ({ selection, choose }) => {
    assert.equal(selectionToMarkdown(selection), null);
    choose();
    selection.collapseToStart();
    assert.equal(selectionToMarkdown(selection), null);
    const selected = choose();
    const range = selected.getRangeAt(0);
    const multiple = { rangeCount: 2, isCollapsed: false, getRangeAt: () => range, anchorNode: selected.anchorNode, focusNode: selected.focusNode };
    assert.equal(selectionToMarkdown(multiple), null);
  });
});
test('null selection and selections outside chat return null', () => {
  assert.equal(selectionToMarkdown(null), null);
  withFixture('<p>inside</p>', ({ doc, choose }) => {
    const outside = doc.createElement('p');
    outside.textContent = 'outside';
    doc.body.append(outside);
    assert.equal(selectionToMarkdown(choose(outside)), null);
  });
});

// Regression cases found by independent read-only review of the first version.
for (const [label, attrs] of [
  ['hidden attribute', 'hidden'],
  ['aria-hidden', 'aria-hidden="true"'],
  ['interaction exclusion', 'data-text-interaction-exclude'],
  ['display:none', 'style="display:none"'],
  ['visibility:hidden', 'style="visibility:hidden"'],
]) {
  test(`plain-text fast path must not reintroduce ${label} descendant text`, () => {
    withFixture(`<p>visible<span ${attrs}>SECRET</span>end</p>`, ({ choose }) => {
      assert.equal(selectionToMarkdown(choose()), 'visibleend');
    });
  });
}
test('plain source excludes button chrome without losing visible words', () => {
  withFixture('<p>visible<button>SECRET</button>end</p>', ({ choose }) => {
    assert.equal(selectionToMarkdown(choose()), 'visibleend');
  });
});
test('structured prose skips CSS-hidden descendants too', () => {
  withFixture('<p><strong>visible</strong><span style="display:none">SECRET</span>end</p>', ({ choose }) => {
    assert.equal(selectionToMarkdown(choose()), '**visible**end');
  });
});
for (const style of ['display:none', 'visibility:hidden']) {
  test(`a selection endpoint inside ${style} is unsupported`, () => {
    withFixture(`<p>before<span id="hidden" style="${style}">SECRET</span>after</p>`, ({ doc, choose }) => {
      const node = doc.querySelector('#hidden').firstChild;
      const selected = choose(node, 0, node, node.length);
      const before = snapshot(selected);
      assert.equal(selectionToMarkdown(selected), null);
      assertUnchanged(selected, before);
    });
  });
}
test('Shiki newline already inside a line span is not duplicated', () => {
  withFixture('<pre><code id="code"><span class="line">a\n</span><span class="line">b</span></code></pre>', ({ doc, choose }) => {
    assert.equal(selectionToMarkdown(choose(doc.querySelector('#code'))), 'a\nb');
  });
});
test('code excludes CSS-hidden descendants while preserving surrounding spacing', () => {
  withFixture('<pre><code id="code">  a<span style="display:none">SECRET</span> b  </code></pre>', ({ doc, choose }) => {
    assert.equal(selectionToMarkdown(choose(doc.querySelector('#code'))), '  a b  ');
  });
});
test('partial emphasis with leading space does not produce an invalid opening delimiter', () => {
  withFixture('<p><strong>alpha beta</strong></p>', ({ doc, choose }) => {
    const text = doc.querySelector('strong').firstChild;
    assert.equal(selectionToMarkdown(choose(text, 5, text, 10)), ' **beta**');
  });
});
test('partial emphasis with trailing space does not put whitespace before its closing delimiter', () => {
  withFixture('<p><em>alpha beta</em></p>', ({ doc, choose }) => {
    const text = doc.querySelector('em').firstChild;
    assert.equal(selectionToMarkdown(choose(text, 0, text, 6)), '*alpha* ');
  });
});
const partialTable = '<table><thead><tr><th>Head1</th><th>Head2</th></tr></thead><tbody><tr id="row"><td>abc</td><td>def</td></tr></tbody></table>';
test('selecting only a table body row does not promote data to a header', () => {
  withFixture(partialTable, ({ doc, choose }) => {
    assert.equal(selectionToMarkdown(choose(doc.querySelector('#row'))), null);
  });
});
test('touching every cell is not enough when table cell text is clipped', () => {
  withFixture(partialTable, ({ doc, choose }) => {
    const first = doc.querySelector('#row td').firstChild;
    const last = doc.querySelector('#row td:last-child').firstChild;
    assert.equal(selectionToMarkdown(choose(first, 1, last, 1)), null);
  });
});
test('a source-wide selection cannot bypass nested tool row guards', () => {
  withFixture('<p>visible</p><div data-chat-flow-kind="tool-call" data-chat-node-key="tool:1">TOOL SECRET</div>', ({ choose }) => {
    assert.equal(selectionToMarkdown(choose()), null);
  });
});
test('a source-wide selection cannot bypass nested interaction-source guards', () => {
  withFixture('<p>visible</p><div data-text-interaction-source="">OTHER SOURCE</div>', ({ choose }) => {
    assert.equal(selectionToMarkdown(choose()), null);
  });
});
test('mixed prose and fenced code preserve consecutive blank lines and trailing spaces exactly', () => {
  const code = '  first  \n\n\n    last  \n';
  withFixture(`<p>前文</p><div class="md-code-block"><div data-code-block-banner data-text-interaction-exclude><span>text</span><button>复制</button></div><div data-code-block-content><pre><code class="language-text">${code}</code></pre></div></div><p>后文</p>`, ({ choose }) => {
    const result = selectionToMarkdown(choose());
    const match = /```text\n([\s\S]*?)```/u.exec(result);
    assert.ok(match, result);
    assert.equal(match[1], code);
    assert.match(result, /^前文\n\n/);
    assert.match(result, /\n\n后文$/);
    assert.ok(!result.includes('复制'));
  });
});
