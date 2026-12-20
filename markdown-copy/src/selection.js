/*
 * Selection-to-Markdown implementation inspired by Asianfleet's
 * dsh-message-copy-enhance 0.2.1 (MIT). See THIRD_PARTY_NOTICES.md.
 * Works on the original selected subtree so partial ancestor formatting and
 * code metadata remain available; never changes the browser's actual Range.
 */
const SOURCE = '[data-text-interaction-source]';
const MATH = '.katex-display, .katex';
const EXCLUDED = 'button:not(code > button[type="button"][title][aria-label]), code > button > *, [role="button"], [data-text-interaction-exclude], [data-code-block-banner], [data-decoration], script, style, [hidden], [inert], .sr-only';
const UNSUPPORTED = 'img, svg, canvas, video, audio, iframe, input, textarea, select, [contenteditable]:not([contenteditable="false"]), .katex-error, [data-slot="conversation.chat.reasoning.body"], [data-variant="think"], [data-chat-group-part="reasoning"]';
const BLOCK = new Set(['P', 'DIV', 'SECTION', 'ARTICLE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'PRE', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'TABLE', 'HR']);

function element(node) { return node?.nodeType === 1 ? node : node?.parentElement; }
function overlaps(range, node) { return range.intersectsNode(node); }
function inRangeText(node, range) {
  if (!overlaps(range, node)) return '';
  const start = range.startContainer === node ? range.startOffset : 0;
  const end = range.endContainer === node ? range.endOffset : node.data.length;
  return node.data.slice(start, end);
}
function mathRoot(node) {
  const inner = element(node)?.closest(MATH);
  return inner?.closest('.katex-display') ?? inner;
}
function texSource(node) {
  const annotations = node.querySelectorAll('annotation[encoding="application/x-tex"]');
  if (annotations.length !== 1 || !annotations[0].textContent?.trim()) throw new Error('Ambiguous or missing TeX source');
  return annotations[0].textContent;
}
function skip(node) {
  // RC.1 inline file mentions are authored code, not toolbar actions. Only
  // take the text directly inside the button, omitting the themed link icon.
  if (node.matches(EXCLUDED) || node.getAttribute('aria-hidden') === 'true' && !node.matches('.katex-html')) return true;
  const style = node.ownerDocument.defaultView?.getComputedStyle(node);
  return style?.display === 'none' || style?.visibility === 'hidden' || style?.visibility === 'collapse';
}
function nonProse(el) {
  return el.closest('input, textarea, select, button, [role="button"], [contenteditable]:not([contenteditable="false"]), [data-code-block-banner], [data-text-interaction-exclude], [hidden], [inert], [data-slot="conversation.chat.reasoning.body"], [data-variant="think"], [data-chat-group-part="reasoning"], [data-turn-process-hidden="true"]');
}
function visible(el) {
  const view = el.ownerDocument.defaultView;
  for (let parent = el; parent; parent = parent.parentElement) {
    if (parent.hidden || parent.hasAttribute('inert')) return false;
    const style = view?.getComputedStyle(parent);
    if (style?.display === 'none' || style?.visibility === 'hidden' || style?.visibility === 'collapse') return false;
  }
  return true;
}
function escapeProse(text) {
  return text.replace(/[\\`*_[\]<>]/g, (char, offset, whole) => {
    if (char === '_' && /[\p{L}\p{N}_]$/u.test(whole.slice(0, offset)) && /^[\p{L}\p{N}_]/u.test(whole.slice(offset + 1))) return char;
    return `\\${char}`;
  }).replace(/(^|\n)([ \t]*)([#>+\-]|\d+[.)])(?=\s)/g, '$1$2\\$3');
}
function safeUrl(value) {
  if (!value || /[\u0000-\u001f\u007f]/u.test(value) || /^(?:javascript|data|vbscript):/iu.test(value.trim())) throw new Error('Unsupported link destination');
  return value.replace(/\s/g, '%20').replace(/\(/g, '%28').replace(/\)/g, '%29');
}

/** Project code text and DOM offsets, inserting only missing line separators. */
function codeProjection(root) {
  let text = '';
  let previousLineEnd = null;
  let previousLineTerminated = false;
  const offsets = new Map();
  function visit(node) {
    if (node.nodeType === 3) {
      offsets.set(node, text.length);
      text += node.data;
      return;
    }
    if (node.nodeType !== 1) return;
    if (skip(node)) return;
    const line = node.classList.contains('line');
    if (line && previousLineEnd !== null && !previousLineTerminated && !text.slice(previousLineEnd).includes('\n') && !node.textContent.startsWith('\n')) text += '\n';
    const lineStart = text.length;
    const positions = [];
    for (let i = 0; i < node.childNodes.length; i++) {
      positions[i] = text.length;
      visit(node.childNodes[i]);
    }
    positions[node.childNodes.length] = text.length;
    offsets.set(node, positions);
    if (line) {
      previousLineEnd = text.length;
      previousLineTerminated = text.slice(lineStart).endsWith('\n');
    }
  }
  visit(root);
  return {
    text,
    offset(node, index) {
      const position = offsets.get(node);
      if (position === undefined) throw new Error('Unknown code selection offset');
      return Array.isArray(position) ? position[index] : position + index;
    },
  };
}
function selectedCode(root, range) {
  const projection = codeProjection(root);
  return projection.text.slice(projection.offset(range.startContainer, range.startOffset), projection.offset(range.endContainer, range.endOffset));
}
function languageOf(pre) {
  const code = pre.querySelector('code');
  for (const cls of code?.classList ?? []) if (cls.startsWith('language-')) return cls.slice(9).replace(/[\r\n`]/g, '');
  const banner = pre.closest('.md-code-block')?.querySelector('[data-code-block-banner]');
  // RC.1 CodeToolbar puts a title next to the language in the heading;
  // CodeBanner instead has just an info string. Never copy title or actions.
  const heading = banner?.firstElementChild;
  const label = (heading?.firstElementChild ?? heading)?.textContent?.trim() ?? '';
  return !/^code$/iu.test(label) && /^[A-Za-z0-9_+#.\-]+$/u.test(label) ? label : '';
}
function longestTicks(text) {
  let longest = 0;
  for (const match of text.matchAll(/`+/g)) longest = Math.max(longest, match[0].length);
  return longest;
}
function fenced(code, language) {
  const fence = '`'.repeat(Math.max(3, longestTicks(code) + 1));
  return `${fence}${language}\n${code}${code.endsWith('\n') ? '' : '\n'}${fence}`;
}
function inlineCode(raw) {
  const text = raw.replace(/\r\n|\r|\n/g, ' ');
  const fence = '`'.repeat(Math.max(1, longestTicks(text) + 1));
  const pad = /^[` ]|[` ]$/u.test(text) && !/^ +$/u.test(text) ? ' ' : '';
  return `${fence}${pad}${text}${pad}${fence}`;
}
function isBlock(node) { return node.nodeType === 1 && (BLOCK.has(node.tagName) || node.classList.contains('katex-display')); }

function validateSelected(node, range, source) {
  if (!overlaps(range, node) || node.nodeType !== 1 || skip(node)) return;
  if (node !== source && node.matches('[data-chat-flow-kind], [data-text-interaction-source]')) throw new Error('Nested message or content source');
  if (node.matches(MATH)) { texSource(node); return; }
  if (node.matches(UNSUPPORTED) || node.hasAttribute('colspan') && node.getAttribute('colspan') !== '1' || node.hasAttribute('rowspan') && node.getAttribute('rowspan') !== '1') throw new Error('Unsupported selected content');
  for (const child of node.childNodes) validateSelected(child, range, source);
}

function renderChildren(node, range, rawProse = false) {
  const parts = [];
  let previousBlock = false;
  const children = Array.from(node.childNodes);
  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    if (!overlaps(range, child)) continue;
    const block = isBlock(child);
    const text = renderNode(child, range, rawProse);
    if (text === '') continue;
    if (child.nodeType === 3 && /^\s*$/u.test(text) && /[\r\n]/u.test(text) && (previousBlock || isBlock(children[i + 1] ?? {}))) continue;
    if (parts.length > 0 && (previousBlock || block)) parts.push('\n\n');
    parts.push(text);
    previousBlock = block;
  }
  return parts.join('');
}
function renderList(list, range) {
  const ordered = list.tagName === 'OL';
  let number = Number.parseInt(list.getAttribute('start') ?? '1', 10);
  if (!Number.isFinite(number)) number = 1;
  const items = [];
  for (const li of list.children) {
    if (li.tagName !== 'LI') throw new Error('Unsupported list child');
    const value = Number.parseInt(li.getAttribute('value') ?? '', 10);
    if (Number.isFinite(value)) number = value;
    const marker = ordered ? `${number}. ` : '- ';
    number++;
    if (!overlaps(range, li)) continue;
    const text = renderChildren(li, range);
    if (text === '') continue;
    items.push(marker + text.replace(/\n/g, `\n${' '.repeat(marker.length)}`));
  }
  return items.join('\n');
}
function renderTable(table, range) {
  // A clipped body row is not a table header. Without a source-position map,
  // partial tables retain native copy rather than inventing missing cells.
  for (const cell of table.querySelectorAll('th,td')) {
    if (range.comparePoint(cell, 0) !== 0 || range.comparePoint(cell, cell.childNodes.length) !== 0) throw new Error('Partial table');
  }
  const rows = [];
  for (const row of table.querySelectorAll('tr')) {
    if (row.closest('table') !== table) throw new Error('Nested table');
    const cells = Array.from(row.children).filter((cell) => cell.matches('th,td'));
    const rendered = cells.map((cell) => renderChildren(cell, range).replace(/\|/g, '\\|').replace(/\n/g, '<br>'));
    if (!rendered.some((text) => text !== '')) continue;
    if (cells.some((cell) => !overlaps(range, cell))) throw new Error('Partial table row');
    rows.push(rendered);
  }
  if (rows.length === 0) return '';
  const columns = rows[0].length;
  if (rows.some((row) => row.length !== columns)) throw new Error('Irregular table');
  return [rows[0], Array(columns).fill('---'), ...rows.slice(1)].map((row) => `| ${row.join(' | ')} |`).join('\n');
}
function delimited(text, marker) {
  const [, leading, body, trailing] = /^(\s*)([\s\S]*?)(\s*)$/u.exec(text);
  return body === '' ? text : `${leading}${marker}${body}${marker}${trailing}`;
}
function renderNode(node, range, rawProse = false) {
  if (!overlaps(range, node)) return '';
  if (node.nodeType === 3) {
    const text = inRangeText(node, range);
    return rawProse ? text : escapeProse(text);
  }
  if (node.nodeType !== 1 || skip(node)) return '';
  if (node.matches(MATH)) {
    const tex = texSource(node);
    return node.classList.contains('katex-display') ? `$$\n${tex}${tex.endsWith('\n') ? '' : '\n'}$$` : `$${tex}$`;
  }
  if (node.matches('.md-code-block')) {
    const pre = node.querySelector('pre');
    if (!pre) throw new Error('Missing code container');
    return renderNode(pre, range);
  }
  if (node.tagName === 'PRE') {
    // Mixed prose/code selections are fenced; entirely internal selections
    // have already taken selectedCode's verbatim path.
    const projection = codeProjection(node);
    let start = 0, end = projection.text.length;
    if (node.contains(range.startContainer)) start = projection.offset(range.startContainer, range.startOffset);
    if (node.contains(range.endContainer)) end = projection.offset(range.endContainer, range.endOffset);
    return fenced(projection.text.slice(start, end), languageOf(node));
  }
  if (node.tagName === 'UL' || node.tagName === 'OL') return renderList(node, range);
  if (node.tagName === 'TABLE') return renderTable(node, range);
  if (node.tagName === 'BR') return '  \n';
  if (node.tagName === 'HR') return '---';
  const inner = renderChildren(node, range, rawProse);
  if (inner === '') return '';
  switch (node.tagName) {
    case 'STRONG': case 'B': return delimited(inner, '**');
    case 'EM': case 'I': return delimited(inner, '*');
    case 'S': case 'DEL': case 'STRIKE': return delimited(inner, '~~');
    case 'A': {
      const href = node.getAttribute('href');
      return href ? `[${inner}](${safeUrl(href)})` : inner;
    }
    case 'CODE': {
      const projection = codeProjection(node);
      let start = 0, end = projection.text.length;
      if (node.contains(range.startContainer)) start = projection.offset(range.startContainer, range.startOffset);
      if (node.contains(range.endContainer)) end = projection.offset(range.endContainer, range.endOffset);
      return inlineCode(projection.text.slice(start, end));
    }
    case 'H1': case 'H2': case 'H3': case 'H4': case 'H5': case 'H6': return `${'#'.repeat(Number(node.tagName[1]))} ${inner}`;
    case 'BLOCKQUOTE': return inner.split('\n').map((line) => line === '' ? '>' : `> ${line}`).join('\n');
    case 'SUB': return `<sub>${inner}</sub>`;
    case 'SUP': return `<sup>${inner}</sup>`;
    default: return inner;
  }
}

/**
 * Convert a single completed assistant-prose selection, or return null when
 * unsupported. Original selection boundaries are never modified.
 * @param {Selection} selection Browser selection.
 * @returns {string|null} Markdown (code-internal selections stay verbatim).
 */
export function selectionToMarkdown(selection) {
  if (!selection || selection.rangeCount !== 1 || selection.isCollapsed) return null;
  try {
    const original = selection.getRangeAt(0);
    const start = element(original.startContainer), end = element(original.endContainer);
    if (!start || !end || nonProse(start) || nonProse(end)) return null;
    const doc = start.ownerDocument;
    if (doc.activeElement?.matches('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return null;
    const source = start.closest(SOURCE);
    if (!source || source !== end.closest(SOURCE) || !source.isConnected || !visible(source) || !visible(start) || !visible(end)) return null;
    const row = source.closest('[data-chat-flow-kind]');
    if (!row || row.getAttribute('data-chat-flow-kind') !== 'assistant-step' || row !== end.closest('[data-chat-flow-kind]')) return null;
    if (source.closest('[data-streaming]:not([data-streaming="false"]), [data-state="running"]')) return null;
    const range = original.cloneRange();
    const startMath = mathRoot(range.startContainer), endMath = mathRoot(range.endContainer);
    if (startMath && source.contains(startMath)) range.setStartBefore(startMath);
    if (endMath && source.contains(endMath)) range.setEndAfter(endMath);
    validateSelected(source, range, source);
    const codeStart = start.closest('pre') ?? start.closest('code');
    const codeEnd = end.closest('pre') ?? end.closest('code');
    if (codeStart && codeStart === codeEnd) return selectedCode(codeStart, range);
    // Gate on selected structure, not unrelated formatting elsewhere in the
    // message. Still traverse plain text to exclude hidden/chrome content.
    const signature = 'a, strong, b, em, i, del, s, code, pre, h1, h2, h3, h4, h5, h6, ul, ol, blockquote, table, .katex, .katex-display, sub, sup, hr, br';
    const formatted = Array.from(source.querySelectorAll(signature)).some((node) => overlaps(range, node) && !skip(node));
    return renderChildren(source, range, !formatted) || null;
  } catch (error) {
    // Unsupported DOM structures deliberately retain native browser copying.
    return null;
  }
}
