import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createSmartGroupsComponents, SMART_GROUPS_CSS, SMART_GROUP_INDENT } from '../src/client-ui.js';
import { SMART_GROUPS_MIME } from '../src/client-runtime.js';

const documentFixture = () => ({ revision: 0, workspaceId: 'w', groups: [
  { id: 'a', name: '产品设计', parentId: null, order: 0, manualLock: true, source: 'manual' },
  { id: 'b', name: '界面规范', parentId: 'a', order: 0, manualLock: false, source: 'ai' },
  { id: 'c', name: '可访问性', parentId: 'b', order: 0, manualLock: false, source: 'ai' }
], assignments: { s: { groupId: 'c', manualLock: true, source: 'manual', reason: '研究', order: 0 } }, processed: { s: { status: 'needs-review' } }, history: [],
settings: { enabled: false, provider: '', model: '', dailyLimit: 50, cooldownMs: 600000, maxContextChars: 16000, confidenceThreshold: .8, maxGroups: 200 } });
const settle = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };

// Real component/event functions with deterministic hooks; not a browser E2E substitute.
function harness(api = null, nativeIcons = {}) {
  let cursor = 0;
  const slots = [], pendingEffects = [];
  const equal = (a, b) => a && b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
  const hooks = {
    createElement(type, props, ...children) { return { type, props: { ...props, children } }; },
    Fragment: 'fragment', createContext: () => ({ Provider: 'provider' }), useContext: () => api,
    useState(initial) { const index = cursor++; if (!slots[index]) slots[index] = { value: typeof initial === 'function' ? initial() : initial }; return [slots[index].value, value => { slots[index].value = typeof value === 'function' ? value(slots[index].value) : value; }]; },
    useMemo(fn, deps) { const index = cursor++; if (!slots[index] || !equal(slots[index].deps, deps)) slots[index] = { deps, value: fn() }; return slots[index].value; },
    useRef(value) { const index = cursor++; if (!slots[index]) slots[index] = { value: { current: value } }; return slots[index].value; },
    useId() { return 'test-id-' + cursor++; },
    useEffect(fn, deps) { const index = cursor++; if (!slots[index] || !equal(slots[index].deps, deps)) { slots[index]?.cleanup?.(); slots[index] = { deps }; pendingEffects.push(() => { slots[index].cleanup = fn(); }); } },
    useSyncExternalStore(_subscribe, snapshot) { cursor++; return snapshot(); }
  };
  const components = createSmartGroupsComponents(hooks, () => null, nativeIcons);
  return { components, render(name, props) { cursor = 0; return components[name](props); }, effects() { for (const effect of pendingEffects.splice(0)) effect(); }, refresh() { return slots.find(slot => slot?.value?.refresh)?.value.refresh(); }, dispose() { for (const slot of slots) slot?.cleanup?.(); } };
}
function flatten(node) { if (Array.isArray(node)) return node.flatMap(flatten); if (!node || typeof node !== 'object') return []; return [node, ...flatten(node.props?.children)]; }
function text(node) { if (Array.isArray(node)) return node.map(text).join(''); if (node == null || typeof node === 'boolean') return ''; return typeof node === 'object' ? text(node.props?.children) : String(node); }
const find = (tree, predicate) => { const node = flatten(tree).find(predicate); assert.ok(node, 'expected control'); return node; };
const button = (tree, label) => find(tree, node => node.type === 'button' && (node.props?.['data-smart-action'] === label || node.props?.['aria-label'] === label || text(node) === label));
const input = (tree, label) => find(tree, node => node.props?.['aria-label'] === label);
const submit = tree => find(tree, node => node.type === 'form').props.onSubmit({ preventDefault() {} });
const component = (tree, type) => find(tree, node => node.type === type);
const command = (tree, ui, label) => component(tree, ui.components.Commands).props.items.filter(Boolean).find(item => item.label === label);
const nodesFixture = () => [{ id: 's', title: '界面键盘导航', running: true }, { id: 't', title: '组件设计参考' }];
async function workspace(document = documentFixture(), nodes = nodesFixture(), bridge = false, extra = {}, nativeIcons = {}) {
  const calls = [], actionStates = []; let listener, stopped = 0, status = { queued: 0, running: null, items: [], usage: { calls: 0 }, batch: null };
  const api = async (method, payload) => {
    calls.push([method, payload]);
    if (method === 'snapshot') return { document, status, configRevision: 0 };
    if (method === 'mutate') { document = { ...document, revision: document.revision + 1, ...(payload.operation.type === 'settings' ? { settings: { ...document.settings, ...payload.operation.patch } } : {}) }; return { document }; }
    if (method === 'preview') { const sessionIds = nodes.filter(node => !document.assignments[node.id]?.manualLock && (payload.includeGrouped || !document.assignments[node.id]?.groupId)).map(node => node.id); return { configRevision: 0, sessionIds, count: sessionIds.length, limit: 50 }; }
    if (method === 'classify') { status = { ...status, batch: { id: 'batch-1', state: 'running', baseRevision: document.revision, canApply: false, items: payload.sessionIds.map(sessionId => ({ sessionId, status: 'queued', fromPath: [], toPath: [] })) } }; return { queued: payload.sessionIds.length, batchId: 'batch-1' }; }
    if (method === 'applyBatch') { document = { ...document, revision: document.revision + 1 }; status = { ...status, batch: { ...status.batch, state: 'applied', canApply: false, items: status.batch.items.map(item => item.status === 'ready' ? { ...item, status: 'applied' } : item) } }; return { document, batch: status.batch }; }
    if (method === 'discardBatch') { status = { ...status, batch: null }; return { discarded: true }; }
    if (method === 'cancel') { if (status.batch) status = { ...status, batch: { ...status.batch, state: 'cancelled' } }; return { cancelled: 1 }; }
    throw new Error('Unexpected method');
  };
  if (bridge) { api.subscribeAction = (fn, workspaceId) => { assert.equal(workspaceId, 'w'); listener = fn; return () => { stopped++; }; }; api.setActionState = (...args) => actionStates.push(args); }
  const ui = harness(api, nativeIcons), props = { workspaceId: 'w', currentId: 's', revealSessionId: 't', nodes, fallbackNodes: nodes, renderSession: (node, drag) => ({ type: 'official-session-row', props: { id: node.id, drag } }), ...extra };
  ui.render('SmartWorkspaceGroups', props); ui.effects(); await settle();
  const render = () => ui.render('SmartWorkspaceGroups', props); let tree = render(); ui.effects();
  return { ui, api, props, render, tree, calls, actionStates, setDocument(value) { document = value; }, setStatus(value) { status = value; }, emit: value => listener?.(value), get stopped() { return stopped; } };
}

test('folder actions reuse native icons without invoking Tooltip or browser popup hints', async () => {
  const icons = { IconEllipsisOutlineRegular: () => null, IconNewChatOutlineRegular: () => null, Tooltip() { throw new Error('No plugin tooltip'); } };
  const f = await workspace(undefined, undefined, true, {}, icons);
  try {
    const more = flatten(f.tree).filter(node => node.type === icons.IconEllipsisOutlineRegular);
    const plus = flatten(f.tree).filter(node => node.type === icons.IconNewChatOutlineRegular);
    assert.equal(more.length, 3); assert.equal(plus.length, 3);
    assert.ok(more.every(node => node.props.size === undefined)); assert.ok(plus.every(node => node.props.size === 14));
    assert.ok(!flatten(f.tree).some(node => node.type === icons.Tooltip));
    for (const node of flatten(f.tree)) { assert.equal(node.props?.title, undefined); assert.equal(node.props?.['aria-haspopup'], undefined); }
    assert.equal(button(f.tree, '分组操作：产品设计').props['aria-expanded'], false);
    assert.ok(!SMART_GROUPS_CSS.includes(':focus-within')); assert.ok(!SMART_GROUPS_CSS.includes('transition:opacity'));
    assert.ok(!SMART_GROUPS_CSS.includes('data-menu-open=true'));
  } finally { f.ui.dispose(); }
});

test('Commands ignores an available native menu service and renders actionable in-flow buttons', () => {
  let opened = 0, ran = 0, closed = 0;
  const api = Object.assign(async () => ({}), { openCommands() { opened++; throw new Error('No native popup'); } });
  const ui = harness(api), props = { title: '分组', anchor: { getBoundingClientRect() { throw new Error('No anchored placement'); } }, items: [false, { label: '重命名', run: () => ran++ }, { label: '解散', run() {}, danger: true, separatorBefore: true, disabled: true }], onClose: () => closed++ };
  try {
    const tree = ui.render('Commands', props); ui.effects(); assert.equal(tree.type, ui.components.InlinePanel);
    const rename = button(tree, '重命名'), dissolve = button(tree, '解散');
    rename.props.onClick(); assert.equal(ran, 1); assert.equal(dissolve.props.disabled, true);
    assert.equal(dissolve.props['data-danger'], true); assert.equal(dissolve.props['data-separator-before'], true);
    for (const node of flatten(tree)) { assert.equal(node.props?.popover, undefined); assert.equal(node.props?.role, undefined); }
    assert.equal(opened, 0); assert.equal(closed, 0); tree.props.onClose(); assert.equal(closed, 1);
  } finally { ui.dispose(); }
  assert.equal(opened, 0);
});

test('idle sidebar contains only compact tree and unchanged native rows, no forms, selection or status second rows', async () => {
  const f = await workspace();
  try {
    assert.equal(flatten(f.tree).filter(node => node.type === 'official-session-row').length, 2);
    assert.equal(flatten(f.tree).filter(node => node.props?.role === 'treeitem').length, 3);
    assert.equal(flatten(f.tree).filter(node => ['input', 'select', 'form', 'dialog'].includes(node.type)).length, 0);
    assert.ok(!/Unassigned|Manual|needs review|running|分组…/.test(text(f.tree)));
    assert.ok(!flatten(f.tree).some(node => node.props?.className === 'dsh-smart-session-tools'));
    const row = find(f.tree, node => node.props?.className === 'dsh-sg-session' && flatten(node).some(child => child.props?.id === 's'));
    assert.equal(flatten(row).filter(node => node.type === 'official-session-row').length, 1);
    assert.ok(find(row, node => node.props?.['aria-label'] === '解锁会话分组'));
    assert.equal(flatten(row).filter(node => node.type === 'svg').length, 1); // directly actionable lock; no redundant session menu or emoji
    assert.ok(!/🔒|▱|📁/.test(text(f.tree)));
  } finally { f.ui.dispose(); }
});

test('retired session assignment bridge cannot open a manual batch or popup surface', async () => {
  const f = await workspace(documentFixture(), nodesFixture(), true);
  try {
    assert.equal(f.ui.components.AssignmentForm, undefined); assert.equal(f.ui.components.Modal, undefined);
    for (const workspaceId of ['other', 'w']) for (const action of ['assign', 'lock', 'unlock', 'batch']) {
      f.emit({ workspaceId, sessionIds: ['s', 'outside', 's'], action });
      const tree = f.render();
      assert.ok(!flatten(tree).some(node => [f.ui.components.InlinePanel, f.ui.components.Commands].includes(node.type)));
      assert.ok(!flatten(tree).some(node => ['form', 'input', 'dialog'].includes(node.type)));
    }
    assert.ok(!f.calls.some(([method]) => ['mutate', 'classify', 'applyBatch'].includes(method)));
  } finally { f.ui.dispose(); }
  assert.equal(f.stopped, 1);
});

test('workspace commands replace one inline panel with creation, auto confirmation or paid AI preview', async () => {
  const f = await workspace();
  try {
    button(f.tree, '工作区分组操作').props.onClick(); let tree = f.render();
    assert.ok(component(tree, f.ui.components.Commands));
    assert.equal(flatten(tree).filter(node => ['input', 'select', 'form', 'dialog'].includes(node.type)).length, 0);
    command(tree, f.ui, '新建分组').run(); tree = f.render();
    assert.equal(flatten(tree).filter(node => node.type === f.ui.components.InlinePanel).length, 1); assert.ok(component(tree, f.ui.components.NameForm));
    component(tree, f.ui.components.InlinePanel).props.onClose();
    button(f.render(), '工作区分组操作').props.onClick(); command(f.render(), f.ui, '启用自动分组').run();
    assert.ok(component(f.render(), f.ui.components.AutoGrouping)); component(f.render(), f.ui.components.InlinePanel).props.onClose();
    button(f.render(), '工作区分组操作').props.onClick(); command(f.render(), f.ui, '预览 AI 批量整理').run(); await settle();
    assert.ok(component(f.render(), f.ui.components.BatchPreview)); assert.ok(component(f.render(), f.ui.components.InlinePanel));
    assert.ok(f.calls.some(([method]) => method === 'preview')); assert.ok(!f.calls.some(([method]) => method === 'classify'));
  } finally { f.ui.dispose(); }
});

test('workspace management has no manual batch command, selection toolbar or sidebar checkboxes', async () => {
  const f = await workspace(documentFixture(), nodesFixture(), true);
  try {
    for (const commandName of ['manage', 'batch']) {
      f.emit({ workspaceId: 'w', action: 'workspace', command: commandName }); const tree = f.render();
      assert.ok(!flatten(tree).some(node => node.type === 'input' && node.props.type === 'checkbox'));
      assert.ok(!/批量选择会话|所选会话|已选择|完成/.test(text(tree)));
      if (commandName === 'manage') {
        const commands = component(tree, f.ui.components.Commands);
        assert.ok(!commands.props.items.some(item => /批量选择|所选|移动会话/.test(item.label)));
        commands.props.onClose();
      } else assert.ok(!flatten(tree).some(node => [f.ui.components.Commands, f.ui.components.InlinePanel].includes(node.type)));
    }
    assert.ok(!f.calls.some(([method]) => ['mutate', 'classify'].includes(method)));
  } finally { f.ui.dispose(); }
});

test('session drag always carries exactly its own ID after manual multi-selection retirement', async () => {
  const f = await workspace();
  try {
    for (const id of ['s', 't']) {
      const transfer = new Map(), row = find(f.tree, node => node.props?.className === 'dsh-sg-session' && flatten(node).some(child => child.props?.id === id));
      row.props.onDragStartCapture({ stopPropagation() {}, dataTransfer: { setData: (type, value) => transfer.set(type, value) } });
      assert.deepEqual(JSON.parse(transfer.get(SMART_GROUPS_MIME)), { workspaceId: 'w', kind: 'sessions', sessionIds: [id] });
      assert.equal(flatten(row).filter(node => node.type === 'input').length, 0);
      assert.equal(flatten(row).filter(node => node.props?.className?.startsWith('dsh-sg-lock-button')).length, 1);
    }
    assert.ok(!f.calls.some(([method]) => method === 'mutate'));
  } finally { f.ui.dispose(); }
});

test('InlinePanel is a labelled section with initial focus and Escape close but no focus trap or top layer', () => {
  const ui = harness(), calls = [], tree = ui.render('InlinePanel', { title: '移动分组', onClose: () => calls.push('close'), children: '内容' });
  const field = { focus: options => calls.push(['focus', options]) };
  tree.props.ref.current = { querySelector(selector) { assert.equal(selector, 'input,select'); return field; }, showModal() { throw new Error('No modal'); }, showPopover() { throw new Error('No popover'); } };
  ui.effects(); assert.deepEqual(calls, [['focus', { preventScroll: true }]]); assert.equal(tree.type, 'section');
  assert.equal(tree.props['aria-labelledby'], find(tree, node => node.type === 'h3').props.id);
  for (const key of ['role', 'aria-modal', 'popover', 'open', 'onCancel', 'onClose', 'onBlur']) assert.equal(tree.props[key], undefined);
  tree.props.onKeyDown({ key: 'Tab', preventDefault() { throw new Error('No focus trap'); }, stopPropagation() { throw new Error('Tab remains native'); } });
  tree.props.onKeyDown({ key: 'Escape', stopPropagation() { calls.push('stop'); } }); button(tree, '收起操作').props.onClick();
  ui.dispose(); assert.deepEqual(calls, [['focus', { preventScroll: true }], 'stop', 'close', 'close']);
  const fallback = harness(), queries = [], fallbackTree = fallback.render('InlinePanel', { title: '分组', onClose() {}, children: '操作' });
  fallbackTree.props.ref.current = { querySelector(selector) { queries.push(selector); return selector === 'button' ? field : null; } };
  fallback.effects(); assert.deepEqual(queries, ['input,select', 'button']); assert.deepEqual(calls.at(-1), ['focus', { preventScroll: true }]); fallback.dispose();
});

test('InlineChoice expands in normal flow, searches labels and IDs, and emits the exact legacy change event', () => {
  const ui = harness(), changes = [], props = { 'aria-label': '服务商', value: 'p', options: [{ value: '', label: '请选择服务商' }, { value: 'p', label: '服务商甲' }, { value: 'Q-ID', label: '服务商乙' }], onChange: event => changes.push(event) };
  try {
    let tree = ui.render('InlineChoice', props); ui.effects(); const trigger = button(tree, '服务商');
    assert.equal(tree.type, 'div'); assert.equal(tree.props.className, 'dsh-sg-choice'); assert.equal(trigger.props.type, 'button');
    assert.equal(trigger.props['aria-expanded'], false); assert.equal(text(trigger), '服务商甲'); assert.equal(trigger.props['aria-haspopup'], undefined);
    assert.ok(!flatten(tree).some(node => ['select', 'option', 'dialog'].includes(node.type) || node.props?.role === 'listbox'));
    trigger.props.onClick(); tree = ui.render('InlineChoice', props); ui.effects();
    const list = input(tree, '服务商选项'), options = flatten(list).filter(node => node.props?.role === 'option');
    assert.equal(button(tree, '服务商').props['aria-expanded'], true); assert.equal(button(tree, '服务商').props['aria-controls'], list.props.id);
    assert.equal(tree.props.children[1].props.className, 'dsh-sg-choice-content'); assert.deepEqual(options.map(text), ['请选择服务商', '服务商甲', '服务商乙']);
    assert.deepEqual(options.map(node => node.props['aria-selected']), [false, true, false]); assert.ok(options.every(node => node.type === 'button' && node.props.type === 'button'));
    input(tree, '搜索服务商').props.onChange({ target: { value: '  q-id  ' } }); tree = ui.render('InlineChoice', props);
    assert.deepEqual(flatten(tree).filter(node => node.props?.role === 'option').map(text), ['服务商乙']);
    button(tree, '服务商乙').props.onClick(); tree = ui.render('InlineChoice', props); assert.equal(button(tree, '服务商').props['aria-expanded'], false);
    assert.equal(changes.length, 1); assert.deepEqual(changes[0].target, { value: 'Q-ID' }); assert.equal(changes[0].target, changes[0].currentTarget);
    button(tree, '服务商').props.onClick(); tree = ui.render('InlineChoice', props); assert.equal(input(tree, '搜索服务商').props.value, '');
    button(tree, '请选择服务商').props.onClick(); assert.deepEqual(changes[1].target, { value: '' });
    for (const node of flatten(tree)) { assert.equal(node.props?.popover, undefined); assert.equal(node.props?.['aria-haspopup'], undefined); assert.equal(node.props?.title, undefined); }
    assert.match(SMART_GROUPS_CSS, /\.dsh-sg-choice,\.dsh-sg-choice-content,\.dsh-sg-choice-list\{position:static;min-width:0\}/);
  } finally { ui.dispose(); }
});

test('InlineChoice pages all matching options in bounded steps and resets paging on search and reopen', () => {
  const ui = harness(), props = { 'aria-label': '模型', value: 'm0', options: Array.from({ length: 123 }, (_, index) => ({ value: `m${index}`, label: `模型 ${index}` })), onChange() {} };
  const options = tree => flatten(tree).filter(node => node.props?.role === 'option');
  try {
    let tree = ui.render('InlineChoice', props); ui.effects(); button(tree, '模型').props.onClick(); tree = ui.render('InlineChoice', props); ui.effects();
    assert.equal(options(tree).length, 50); button(tree, '显示更多模型选项').props.onClick(); tree = ui.render('InlineChoice', props); assert.equal(options(tree).length, 100);
    button(tree, '显示更多模型选项').props.onClick(); tree = ui.render('InlineChoice', props); assert.equal(options(tree).length, 123);
    assert.ok(!flatten(tree).some(node => node.props?.['aria-label'] === '显示更多模型选项'));
    input(tree, '搜索模型').props.onChange({ target: { value: '模型' } }); tree = ui.render('InlineChoice', props); assert.equal(options(tree).length, 50);
    input(tree, '搜索模型').props.onChange({ target: { value: 'not-a-model' } }); tree = ui.render('InlineChoice', props); assert.equal(options(tree).length, 0); assert.ok(input(tree, '模型选项'));
    button(tree, '模型').props.onClick(); tree = ui.render('InlineChoice', props); button(tree, '模型').props.onClick(); tree = ui.render('InlineChoice', props);
    assert.equal(input(tree, '搜索模型').props.value, ''); assert.equal(options(tree).length, 50);
  } finally { ui.dispose(); }
});

test('InlineChoice disabled state and current option scope reject stale or duplicate selection callbacks', () => {
  const ui = harness(), changes = [], base = { 'aria-label': '目标分组', value: '', options: [{ value: '', label: '未分组' }, { value: 'a', label: '可用组' }, { value: 'b', label: '停用组', disabled: true }], onChange: event => changes.push(event.target.value) };
  try {
    let props = { ...base, disabled: true }, tree = ui.render('InlineChoice', props); ui.effects(); const disabledTrigger = button(tree, '目标分组');
    assert.equal(disabledTrigger.props.disabled, true); disabledTrigger.props.onClick(); tree = ui.render('InlineChoice', props); assert.equal(button(tree, '目标分组').props['aria-expanded'], false); assert.deepEqual(changes, []);
    props = base; tree = ui.render('InlineChoice', props); ui.effects(); button(tree, '目标分组').props.onClick(); tree = ui.render('InlineChoice', props); ui.effects();
    const staleOption = button(tree, '可用组'), staleSearch = input(tree, '搜索目标分组');
    assert.equal(button(tree, '停用组').props.disabled, true); button(tree, '停用组').props.onClick(); assert.deepEqual(changes, []);
    props = { ...base, disabled: true }; ui.render('InlineChoice', props); staleOption.props.onClick(); staleSearch.props.onChange({ target: { value: '停用' } }); ui.effects(); tree = ui.render('InlineChoice', props);
    assert.equal(button(tree, '目标分组').props['aria-expanded'], false); assert.ok(!flatten(tree).some(node => node.props?.role === 'listbox')); assert.deepEqual(changes, []);
    props = base; tree = ui.render('InlineChoice', props); ui.effects(); button(tree, '目标分组').props.onClick(); tree = ui.render('InlineChoice', props); ui.effects(); const removedOption = button(tree, '可用组');
    props = { ...base, options: base.options.filter(option => option.value !== 'a') }; tree = ui.render('InlineChoice', props); removedOption.props.onClick(); assert.deepEqual(changes, []);
    const selectRoot = find(tree, node => node.props?.role === 'option' && text(node) === '未分组'); selectRoot.props.onClick(); selectRoot.props.onClick(); assert.deepEqual(changes, ['']);
  } finally { ui.dispose(); }
});

test('InlineChoice Escape closes only its disclosure, Tab stays native, and outside focus is never stolen', () => {
  const ui = harness(), listeners = new Map(), calls = [], inside = {}, outside = {}, ownerDocument = { activeElement: inside, addEventListener: (name, handler) => listeners.set(name, handler), removeEventListener: name => listeners.delete(name) };
  const element = { ownerDocument, contains: target => target === inside }, props = { 'aria-label': '排序位置', value: '', options: [{ value: '', label: '放在最后' }], onChange() {} };
  try {
    let tree = ui.render('InlineChoice', props); tree.props.ref.current = element; button(tree, '排序位置').props.ref.current = { focus: options => calls.push(['focus', options]) }; ui.effects();
    button(tree, '排序位置').props.onClick(); tree = ui.render('InlineChoice', props); ui.effects(); assert.equal(listeners.size, 1);
    tree.props.onKeyDown({ key: 'Tab', preventDefault() { throw new Error('No focus trap'); }, stopPropagation() { throw new Error('Native Tab'); } });
    tree.props.onKeyDown({ key: 'Escape', preventDefault() { calls.push('prevent'); }, stopPropagation() { calls.push('stop'); } }); tree = ui.render('InlineChoice', props); ui.effects();
    assert.equal(button(tree, '排序位置').props['aria-expanded'], false); assert.deepEqual(calls, ['prevent', 'stop', ['focus', { preventScroll: true }]]); assert.equal(listeners.size, 0);
    tree.props.onKeyDown({ key: 'Escape', preventDefault() { throw new Error('Collapsed Escape bubbles to panel'); }, stopPropagation() { throw new Error('Collapsed Escape bubbles to panel'); } });
    button(tree, '排序位置').props.onClick(); tree = ui.render('InlineChoice', props); ui.effects(); listeners.get('pointerdown')({ target: inside }); assert.equal(button(ui.render('InlineChoice', props), '排序位置').props['aria-expanded'], true);
    ownerDocument.activeElement = outside; listeners.get('pointerdown')({ target: outside }); tree = ui.render('InlineChoice', props); ui.effects(); assert.equal(button(tree, '排序位置').props['aria-expanded'], false); assert.equal(calls.length, 3);
    button(tree, '排序位置').props.onClick(); tree = ui.render('InlineChoice', props); ui.effects(); tree.props.onBlur({ currentTarget: element, relatedTarget: inside }); assert.equal(button(ui.render('InlineChoice', props), '排序位置').props['aria-expanded'], true);
    tree.props.onBlur({ currentTarget: element, relatedTarget: outside }); tree = ui.render('InlineChoice', props); ui.effects(); assert.equal(button(tree, '排序位置').props['aria-expanded'], false); assert.equal(calls.length, 3);
  } finally { ui.dispose(); }
  assert.equal(listeners.size, 0);
});

test('InlineChoice keyboard navigation skips disabled options, scrolls only the list and blocks implicit search submission', () => {
  const ui = harness(), changes = [], focus = [], ownerDocument = { activeElement: null }, props = { 'aria-label': '模型', value: 'a', options: [{ value: 'a', label: '模型甲' }, { value: 'b', label: '停用模型', disabled: true }, { value: 'c', label: '模型丙' }, { value: 'd', label: '模型丁' }], onChange: event => changes.push(event) };
  const enabled = [0, 1, 2].map(index => ({ focus(options) { ownerDocument.activeElement = this; focus.push([index, options]); }, getBoundingClientRect: () => index === 0 ? { top: 90, bottom: 110 } : index === 2 ? { top: 210, bottom: 230 } : { top: 130, bottom: 150 }, scrollIntoView() { throw new Error('No ancestor/window scrolling'); } }));
  const list = { ownerDocument, scrollTop: 100, querySelectorAll(selector) { assert.equal(selector, 'button[role="option"]:not(:disabled)'); return enabled; }, getBoundingClientRect: () => ({ top: 100, bottom: 200 }) };
  try {
    let tree = ui.render('InlineChoice', props); ui.effects(); button(tree, '模型').props.onClick(); tree = ui.render('InlineChoice', props); ui.effects();
    const keyboard = input(tree, '模型选项').props.onKeyDown; let prevented = 0, stopped = 0;
    const key = key => keyboard({ key, currentTarget: list, preventDefault() { prevented++; }, stopPropagation() { stopped++; } });
    key('Home'); assert.equal(list.scrollTop, 90); key('End'); assert.equal(list.scrollTop, 120); key('ArrowDown'); assert.equal(list.scrollTop, 110); key('ArrowUp'); assert.equal(list.scrollTop, 140);
    assert.deepEqual(focus, [0, 2, 0, 2].map(index => [index, { preventScroll: true }])); assert.equal(prevented, 4); assert.equal(stopped, 4);
    key('Tab'); assert.equal(prevented, 4); assert.equal(focus.length, 4);
    let searchEnter = 0; const search = input(tree, '搜索模型'); search.props.onKeyDown({ key: 'Enter', preventDefault() { searchEnter++; } }); search.props.onKeyDown({ key: 'a', preventDefault() { throw new Error('Typing remains native'); } }); assert.equal(searchEnter, 1); assert.deepEqual(changes, []);
    ui.render('InlineChoice', { ...props, disabled: true }); key('ArrowDown'); assert.equal(prevented, 4); assert.equal(focus.length, 4); assert.deepEqual(changes, []);
  } finally { ui.dispose(); }
});

test('creation/rename focused forms submit exact manual operations and preserve group metadata protection', async () => {
  const operations = [], props = { mutate: async operation => operations.push(operation), busy: false, onClose() {} };
  const ui = harness(); let tree = ui.render('NameForm', { ...props, parentId: 'a' });
  assert.equal(button(tree, '新建分组').props.disabled, true);
  input(tree, '分组名称').props.onChange({ target: { value: '场论' } }); tree = ui.render('NameForm', { ...props, parentId: 'a' }); submit(tree); await settle();
  assert.deepEqual(operations[0], { type: 'createGroup', name: '场论', parentId: 'a' });
  const rename = harness(); tree = rename.render('NameForm', { ...props, mode: 'rename', group: { id: 'a', name: '原名' } });
  input(tree, '分组名称').props.onChange({ target: { value: '新名' } }); submit(rename.render('NameForm', { ...props, mode: 'rename', group: { id: 'a', name: '原名' } })); await settle();
  assert.deepEqual(operations[1], { type: 'renameGroup', groupId: 'a', name: '新名' });
});

test('move group form excludes own subtree and submits parent plus sibling order', async () => {
  const ui = harness(), document = documentFixture(), operations = [], props = { document, group: document.groups[1], mutate: async operation => operations.push(operation), busy: false, onClose() {} };
  let tree = ui.render('MoveGroupForm', props); const select = component(tree, ui.components.GroupSelect);
  assert.deepEqual(select.props.exclude, ['b', 'c']); select.props.onChange(null);
  tree = ui.render('MoveGroupForm', props); input(tree, '排序位置').props.onChange({ target: { value: 'a' } });
  submit(ui.render('MoveGroupForm', props)); await settle();
  assert.deepEqual(operations[0], { type: 'moveGroup', groupId: 'b', parentId: null, beforeGroupId: 'a' });
});

test('manual forms and confirmation surfaces omit design, policy and rule explanation copy', () => {
  const document = documentFixture(), cases = [
    ['NameForm', { parentId: 'a', mutate() {}, busy: false, onClose() {} }],
    ['NameForm', { mode: 'rename', group: document.groups[0], mutate() {}, busy: false, onClose() {} }],
    ['MoveGroupForm', { document, group: document.groups[1], mutate() {}, busy: false, onClose() {} }],
    ['ConfirmForm', { message: '产品文档', label: '确认解散', apply() {}, busy: false, onClose() {} }]
  ];
  for (const [name, props] of cases) {
    const ui = harness(), tree = ui.render(name, props);
    assert.ok(!/允许 AI|手动分组|人工锁定|自动锁定|保护|设计|规则|说明|不会删除|保留原|拖动|最多三级|最多三层/.test(text(tree)), name);
    assert.ok(!flatten(tree).some(node => ['dialog', 'details'].includes(node.type))); ui.dispose();
  }
});

test('group command menu limits depth and defers dissolve to explicit confirmation', async () => {
  const f = await workspace();
  try {
    button(f.tree, '分组操作：可访问性').props.onClick(); let tree = f.render();
    assert.ok(!component(tree, f.ui.components.Commands).props.items.filter(Boolean).some(item => item.label === '新建子分组'));
    command(tree, f.ui, '解散分组').run(); tree = f.render();
    const confirm = component(tree, f.ui.components.ConfirmForm); assert.equal(confirm.props.message, '可访问性');
    assert.ok(component(tree, f.ui.components.InlinePanel)); assert.ok(!f.calls.some(([method]) => method === 'mutate'));
    const local = harness(); submit(local.render('ConfirmForm', confirm.props)); await settle();
    assert.deepEqual(f.calls.find(([method]) => method === 'mutate')[1].operation, { type: 'dissolveGroup', groupId: 'c', confirmed: true });
    button(f.render(), '分组操作：产品设计').props.onClick();
    assert.ok(!component(f.render(), f.ui.components.Commands).props.items.filter(Boolean).some(item => /锁定|解锁/.test(item.label)), 'lock actions belong to the direct icon, not the menu');
  } finally { f.ui.dispose(); }
});

const globalFixture = (revision = 0) => { const { enabled, ...settings } = documentFixture().settings; return { revision, settings, migration: { state: 'ready', choices: [] } }; };
const catalogFixture = () => [{ id: 'p', name: '服务商甲', models: [{ id: 'm', name: '模型甲' }] }, { id: 'q', name: '服务商乙', models: [{ id: 'n', name: '模型乙' }] }];

test('group, order, migration, provider and model fields use InlineChoice and SSR contains no native select popup', () => {
  const ui = harness(), document = documentFixture(), values = [], groupProps = { document, value: null, exclude: ['b', 'c'], disabled: true, onChange: value => values.push(value) };
  const groupTree = ui.render('GroupSelect', groupProps), groupChoice = input(groupTree, '目标分组');
  assert.equal(groupChoice.type, ui.components.InlineChoice); assert.equal(groupChoice.props.disabled, true); assert.equal(groupChoice.props.value, '');
  assert.deepEqual(groupChoice.props.options.map(option => option.value), ['', 'a']); groupChoice.props.onChange({ target: { value: '' } }); groupChoice.props.onChange({ target: { value: 'a' } }); assert.deepEqual(values, [null, 'a']); ui.dispose();
  const moveUi = harness(), moveTree = moveUi.render('MoveGroupForm', { document, group: document.groups[1], mutate() {}, busy: true, onClose() {} });
  assert.equal(input(moveTree, '排序位置').type, moveUi.components.InlineChoice); assert.equal(input(moveTree, '排序位置').props.disabled, true); moveUi.dispose();
  const config = globalFixture(5); config.migration = { state: 'choice-required', choices: [{ workspaceId: 'old', title: '旧工作区', settings: { ...config.settings, provider: 'p', model: 'm' } }] };
  const settingsUi = harness(), settingsTree = settingsUi.render('Settings', { config, providers: catalogFixture(), onSave() {} });
  for (const label of ['沿用配置', '服务商', '模型']) assert.equal(input(settingsTree, label).type, settingsUi.components.InlineChoice);
  assert.deepEqual(input(settingsTree, '沿用配置').props.options.map(option => option.value), ['', 'old', '__custom__']); settingsUi.dispose();
  const components = createSmartGroupsComponents(React, () => null, { Modal() { throw new Error('No modal'); }, Tooltip() { throw new Error('No tooltip'); } });
  const cases = [
    ['GroupSelect', { ...groupProps, disabled: false }, ['目标分组']],
    ['MoveGroupForm', { document, group: document.groups[1], mutate() {}, busy: false, onClose() {} }, ['父分组', '排序位置']],
    ['Settings', { config, providers: catalogFixture(), onSave() {} }, ['沿用配置', '服务商', '模型']]
  ];
  for (const [name, props, labels] of cases) {
    const html = renderToStaticMarkup(React.createElement(components[name], props));
    assert.ok(!/<(?:select|option|dialog)\b|role="(?:dialog|menu|tooltip|combobox)"|aria-haspopup|aria-modal|popover=/.test(html), name);
    assert.equal((html.match(/class="dsh-sg-choice-trigger"/g) || []).length, labels.length);
    for (const label of labels) assert.match(html, new RegExp(`aria-label="${label}"[^>]*aria-expanded="false"[^>]*aria-controls=`));
  }
});

test('native settings controls share one Reload/Save footer and preserve submitted numeric fields without native CSS overrides', async () => {
  const primitives = { Button: () => null, Input: () => null }, ui = harness(null, primitives), config = globalFixture(9), saves = []; let reloads = 0;
  config.settings.provider = 'p'; config.settings.model = 'm'; const props = { config, providers: catalogFixture(), onSave: async payload => saves.push(payload), onReload() { reloads++; } };
  let tree = ui.render('Settings', props), footer = find(tree, node => node.props?.className === 'dsh-sg-footer'), controls = footer.props.children.filter(Boolean);
  assert.deepEqual(controls.map(node => node.type), [primitives.Button, primitives.Button]); assert.deepEqual(controls.map(node => [text(node), node.props.type, node.props.variant]), [['重新加载设置', 'button', 'outline'], ['保存设置', 'submit', 'primary']]); assert.ok(controls.every(node => node.props.className === undefined && node.props.size === undefined));
  assert.ok(!text(tree).includes('以下设置适用于所有工作区。自动分组在各工作区单独开启。')); assert.ok(!text(tree).includes('保存全局设置')); assert.equal(flatten(tree).filter(node => node.type === primitives.Input).length, 5); assert.equal(input(tree, '每日整理额度').props.type, 'number'); assert.equal(input(tree, '每日整理额度').props.min, 1); assert.equal(input(tree, '每日整理额度').props.max, 1000); assert.deepEqual(saves, []);
  controls[0].props.onClick(); assert.equal(reloads, 1); assert.deepEqual(saves, []); submit(tree); await settle(); assert.equal(saves[0].expectedRevision, 9); assert.equal(saves[0].confirmed, true);
  input(tree, '每日整理额度').props.onChange({ target: { value: '0' } }); tree = ui.render('Settings', props); assert.equal(find(tree, node => node.props?.['data-smart-action'] === '保存设置').props.disabled, true); props.busy = true; tree = ui.render('Settings', props); assert.ok(flatten(tree).filter(node => node.type === primitives.Button).every(node => node.props.disabled));
  assert.ok(!/\.dsh-sg-field\s+input/.test(SMART_GROUPS_CSS)); assert.ok(!SMART_GROUPS_CSS.includes('.dsh-sg-settings :where(button,input,select)')); assert.match(SMART_GROUPS_CSS, /--dsw-alias-border-l4/); assert.match(SMART_GROUPS_CSS, /--dsw-alias-bg-layer-1/); assert.match(SMART_GROUPS_CSS, /--dsw-alias-state-error-primary/); ui.dispose();
});

test('settings use three compact primary rows and keep advanced validation visible while collapsed', async () => {
  const config = globalFixture(6), saves = [], ui = harness();
  config.settings.provider = 'p'; config.settings.model = 'm';
  const props = { config, providers: catalogFixture(), onSave: async payload => saves.push(payload) };
  let tree = ui.render('Settings', props);
  const primary = find(tree, node => node.props?.className === 'dsh-sg-settings-list');
  assert.deepEqual(flatten(primary).filter(node => node.props?.['aria-label']).map(node => node.props['aria-label']), ['服务商', '模型', '每日整理额度']);
  let advanced = find(tree, node => node.type === 'details');
  assert.equal(advanced.props.open, undefined); assert.equal(text(advanced.props.children[0]), '高级选项');
  assert.deepEqual(flatten(advanced).filter(node => node.props?.type === 'number').map(node => node.props['aria-label']), ['自动整理间隔（分钟）', '上下文字符上限', '最低置信度', '每个工作区的分组数量上限']);
  assert.equal(flatten(tree).filter(node => node.props?.type === 'number').length, 5);
  input(tree, '上下文字符上限').props.onChange({ target: { value: '999' } });
  tree = ui.render('Settings', props); advanced = find(tree, node => node.type === 'details');
  assert.equal(advanced.props.open, undefined);
  const error = find(tree, node => node.props?.role === 'alert');
  assert.match(text(error), /上下文字符上限/); assert.ok(!flatten(advanced).includes(error));
  assert.equal(input(tree, '上下文字符上限').props['aria-invalid'], true);
  assert.equal(input(tree, '上下文字符上限').props['aria-describedby'], error.props.id);
  assert.equal(button(tree, '保存设置').props.disabled, true); submit(tree); assert.deepEqual(saves, []);
  input(tree, '上下文字符上限').props.onChange({ target: { value: '12000' } });
  input(tree, '自动整理间隔（分钟）').props.onChange({ target: { value: '2.5' } });
  tree = ui.render('Settings', props); assert.ok(!flatten(tree).some(node => node.props?.role === 'alert'));
  assert.equal(button(tree, '保存设置').props.disabled, false); assert.deepEqual(saves, []);
  submit(tree); await settle(); assert.equal(saves.length, 1); assert.equal(saves[0].expectedRevision, 6);
  assert.equal(saves[0].settings.cooldownMs, 150000); assert.equal(saves[0].settings.maxContextChars, 12000);
  assert.equal(saves[0].settings.confidenceThreshold, .8); assert.equal(saves[0].settings.maxGroups, 200);
  props.busy = true; tree = ui.render('Settings', props);
  assert.ok(flatten(tree).filter(node => node.props?.['aria-label'] && node.props['aria-label'] !== '全局会话分组设置').every(node => node.props.disabled));
  assert.match(SMART_GROUPS_CSS, /\.dsh-sg-settings \.dsh-sg-settings-title\{[^}]*font-size:18px/);
  assert.match(SMART_GROUPS_CSS, /@container\(max-width:460px\)/); ui.dispose();
});

test('available host Modal is never used while native Input and Button preserve form submission', async () => {
  let modalCalls = 0;
  const primitives = { Modal() { modalCalls++; throw new Error('No host modal'); }, Input: () => null, Button: () => null }, panelUi = harness(null, primitives), closes = [], close = () => closes.push('close');
  const panel = panelUi.render('InlinePanel', { title: '新建分组', onClose: close, error: 'revision-conflict', children: '内容' }); panelUi.effects();
  assert.equal(panel.type, 'section'); assert.ok(!flatten(panel).some(node => node.type === primitives.Modal || node.type === 'dialog')); assert.match(text(panel), /其他位置更新/);
  button(panel, '收起操作').props.onClick(); assert.deepEqual(closes, ['close']); assert.equal(modalCalls, 0); panelUi.dispose();
  const ui = harness(null, primitives), operations = [], props = { mutate: async operation => operations.push(operation), onClose() {}, busy: false, parentId: 'a' }; let tree = ui.render('NameForm', props);
  const field = input(tree, '分组名称'); assert.equal(field.type, primitives.Input); assert.equal(field.props.maxLength, 80); assert.equal(field.props.autoFocus, true); assert.equal(field.props['data-modal-autofocus'], undefined);
  field.props.onChange({ target: { value: '原生控件' } }); tree = ui.render('NameForm', props);
  const submitControl = find(tree, node => node.props?.type === 'submit'); assert.equal(submitControl.type, primitives.Button); assert.equal(submitControl.props.variant, 'primary'); assert.equal(submitControl.props.className, undefined);
  submit(tree); await settle(); assert.deepEqual(operations, [{ type: 'createGroup', name: '原生控件', parentId: 'a' }]); assert.equal(modalCalls, 0); ui.dispose();
});

test('native simple scope checkbox uses boolean changes while tri-state selection retains its supported DOM contract', async () => {
  const primitives = { Checkbox: () => null, Button: () => null, Input: () => null }, ui = harness(null, primitives), document = documentFixture(), calls = [];
  document.settings.provider = 'p'; document.settings.model = 'm'; const props = { document, nodes: nodesFixture(), preview: { configRevision: 0, sessionIds: ['t'], count: 1, limit: 50 }, configRevision: 0, busy: false, onClose() {}, controller: { async execute(...args) { calls.push(args); return { configRevision: 0, sessionIds: ['t'], count: 1, limit: 50 }; } } };
  let tree = ui.render('BatchPreview', props); ui.effects(); const checkbox = component(tree, primitives.Checkbox); assert.equal(checkbox.props.label, '包含已分组会话'); assert.equal(checkbox.props.checked, false); checkbox.props.onChange(true); tree = ui.render('BatchPreview', props); submit(tree); ui.effects(); await settle(); tree = ui.render('BatchPreview', props);
  assert.deepEqual(calls, [['preview', { includeGrouped: true }]]); assert.equal(component(tree, primitives.Checkbox).props.checked, true); assert.ok(selectionChecks(tree, ui).every(node => node.props.selected.length === 0)); assert.ok(!text(tree).includes('我同意')); ui.dispose();
  const selectionUi = harness(null, primitives), mixed = selectionUi.render('SelectionCheck', { label: '父分组', ids: ['s', 't'], selected: ['s'], onChange() {}, disabled: false }); assert.equal(input(mixed, '父分组').type, 'input'); assert.equal(input(mixed, '父分组').props['aria-checked'], 'mixed'); assert.match(SMART_GROUPS_CSS, /--dsw-alias-brand-primary/); selectionUi.dispose();
});

test('global settings keeps retry available after a failed initial read without duplicating a loaded footer', async () => {
  const ui = harness(), calls = []; let fail = true; const props = { smartGroupsApi: async method => { calls.push(method); if (fail) throw new Error('offline'); return method === 'globalSettings' ? globalFixture() : { providers: catalogFixture() }; } };
  ui.render('SmartGroupsSettings', props); ui.effects(); await settle(); let tree = ui.render('SmartGroupsSettings', props); assert.ok(button(tree, '重新加载设置')); assert.ok(!flatten(tree).some(node => node.type === ui.components.Settings)); fail = false; button(tree, '重新加载设置').props.onClick(); ui.render('SmartGroupsSettings', props); ui.effects(); await settle(); tree = ui.render('SmartGroupsSettings', props); assert.equal(typeof component(tree, ui.components.Settings).props.onReload, 'function'); assert.ok(!flatten(tree).some(node => node.props?.['data-smart-action'] === '重新加载设置')); assert.equal(calls.length, 4); ui.dispose();
});

test('global Save is explicit confirmation with exact model, numeric validation and latest loaded revision but no declaration gate', async () => {
  const ui = harness(), saves = [], config = globalFixture(7), props = { config, providers: catalogFixture(), onSave: async payload => saves.push(payload) };
  let tree = ui.render('Settings', props); assert.equal(button(tree, '保存设置').props.disabled, true); submit(tree); assert.deepEqual(saves, []);
  input(tree, '服务商').props.onChange({ target: { value: 'p' } }); tree = ui.render('Settings', props); assert.equal(input(tree, '模型').props.value, ''); input(tree, '模型').props.onChange({ target: { value: 'm' } });
  tree = ui.render('Settings', props); assert.equal(button(tree, '保存设置').props.disabled, false); assert.deepEqual(saves, []);
  assert.ok(!flatten(tree).some(node => node.type === 'input' && node.props.type === 'checkbox')); assert.ok(!/我同意|我确认|承担|会话上下文/.test(text(tree)));
  input(tree, '每日整理额度').props.onChange({ target: { value: '0' } }); tree = ui.render('Settings', props); assert.equal(button(tree, '保存设置').props.disabled, true); submit(tree); assert.deepEqual(saves, []);
  input(tree, '每日整理额度').props.onChange({ target: { value: '23' } }); props.busy = true; tree = ui.render('Settings', props); submit(tree); assert.deepEqual(saves, []);
  props.busy = false; props.config = globalFixture(8); tree = ui.render('Settings', props); assert.equal(button(tree, '保存设置').props.disabled, false); submit(tree); await settle();
  assert.deepEqual(saves, [{ expectedRevision: 8, settings: { ...config.settings, provider: 'p', model: 'm', dailyLimit: 23 }, confirmed: true }]); assert.ok(!('enabled' in saves[0].settings)); assert.ok(!('workspaceId' in saves[0]));
  assert.ok(!flatten(tree).some(node => node.type === ui.components.InlinePanel)); ui.dispose();
});

test('a locally edited model stays paired with its provider; converged edits follow subsequent refreshes', () => {
  const ui = harness(), config = globalFixture(1), providers = catalogFixture();
  Object.assign(config.settings, { provider: 'p', model: 'm' }); providers[0].models.push({ id: 'm2' });
  const props = { config, providers }, render = () => { const tree = ui.render('Settings', props); ui.effects(); return tree; };
  let tree = render(); input(tree, '模型').props.onChange({ target: { value: 'm2' } });
  const refresh = (revision, provider, model) => { props.config = { ...config, revision, settings: { ...config.settings, provider, model } }; return render(); };
  tree = refresh(2, 'q', 'n'); assert.equal(input(tree, '服务商').props.value, 'p'); assert.equal(input(tree, '模型').props.value, 'm2');
  assert.match(text(tree), /模型：最新 n；保留输入 m2/);
  refresh(3, 'p', 'm2'); tree = refresh(4, 'q', 'n'); assert.equal(input(tree, '服务商').props.value, 'q'); assert.equal(input(tree, '模型').props.value, 'n');
  assert.ok(!text(tree).includes('保留输入')); ui.dispose();
});

test('AI preview cancellation never classifies; Generate confirms exact selection without a declaration gate or slicing', async () => {
  const calls = [], document = { ...documentFixture(), assignments: {} }, props = { preview: { configRevision: 0, sessionIds: ['s', 't'], count: 2, limit: 2 }, document, nodes: nodesFixture(), controller: { execute: async (...args) => { calls.push(args); return { batchId: 'b', queued: 2 }; } }, busy: false, onClose() { calls.push(['close']); }, onGenerated(value) { calls.push(['generated', value]); } };
  let ui = harness(), tree = ui.render('BatchPreview', props); assert.equal(button(tree, '生成分组建议').props.disabled, true);
  submit(tree); button(tree, '取消').props.onClick(); assert.deepEqual(calls, [['close']]);
  document.settings.provider = 'p'; document.settings.model = 'm'; ui = harness(); tree = ui.render('BatchPreview', props);
  assert.equal(button(tree, '生成分组建议').props.disabled, false); assert.equal(calls.length, 1);
  assert.ok(!/我同意|承担|模型费用/.test(text(tree))); assert.deepEqual(flatten(tree).filter(node => node.type === 'input' && node.props.type === 'checkbox').map(node => node.props['aria-label']), ['包含已分组会话']);
  input(tree, '本次最多整理的会话数').props.onChange({ target: { value: '1' } }); tree = ui.render('BatchPreview', props);
  assert.equal(button(tree, '生成分组建议').props.disabled, true); assert.match(text(tree), /超过本次上限/); submit(tree); await settle(); assert.equal(calls.length, 1);
  input(tree, '本次最多整理的会话数').props.onChange({ target: { value: '2' } }); tree = ui.render('BatchPreview', props); submit(tree); await settle();
  assert.deepEqual(calls[1], ['classify', { sessionIds: ['s', 't'], confirmed: true, maxCalls: 2, includeGrouped: false, configRevision: 0 }]);
  assert.deepEqual(calls[2], ['generated', { batchId: 'b', queued: 2 }]);
  assert.ok(!calls.some(([method]) => method === 'applyBatch'));
});

test('group drag still sends revision-protected assignment without altering native row handlers', async () => {
  const f = await workspace();
  try {
    const transfer = new Map(), event = { preventDefault() {}, stopPropagation() {}, dataTransfer: { types: [SMART_GROUPS_MIME], setData: (key, value) => transfer.set(key, value), getData: key => transfer.get(key) || '' } };
    const row = find(f.tree, node => node.props?.className === 'dsh-sg-session' && flatten(node).some(child => child.props?.id === 't'));
    row.props.onDragStartCapture(event);
    const folder = find(f.tree, node => node.props?.className === 'dsh-sg-folder' && text(node).includes('产品设计'));
    folder.props.onDrop(event); await settle(); const write = f.calls.find(([method]) => method === 'mutate')[1];
    assert.equal(write.expectedRevision, 0); assert.deepEqual(write.operation, { type: 'assign', sessionIds: ['t'], groupId: 'a', beforeSessionId: null });
  } finally { f.ui.dispose(); }
});

test('empty, large and failed workspaces keep native rows reachable without inline management UI', async () => {
  const f = await workspace({ ...documentFixture(), groups: [], assignments: {} }, []);
  try { assert.ok(button(f.tree, '工作区分组操作')); assert.equal(flatten(f.tree).filter(node => ['input', 'form', 'select'].includes(node.type)).length, 0); } finally { f.ui.dispose(); }
  const nodes = Array.from({ length: 53 }, (_, index) => ({ id: `s${index}`, title: `会话 ${index}` })), large = await workspace({ ...documentFixture(), groups: [], assignments: {} }, nodes);
  try { assert.equal(flatten(large.tree).filter(node => node.type === 'official-session-row').length, 5); button(large.tree, '显示更多会话').props.onClick(); assert.equal(flatten(large.render()).filter(node => node.type === 'official-session-row').length, 10); } finally { large.ui.dispose(); }
  const offline = harness(async () => { throw new Error('Host unavailable'); }), props = { workspaceId: 'w', nodes, fallbackNodes: nodes.slice(0, 5), renderSession: node => ({ type: 'official-session-row', props: { id: node.id } }) };
  try { offline.render('SmartWorkspaceGroups', props); offline.effects(); await settle(); let tree = offline.render('SmartWorkspaceGroups', props); assert.equal(flatten(tree).filter(node => node.type === 'official-session-row').length, 5); assert.match(text(tree), /操作未完成/); button(tree, '显示更多会话').props.onClick(); assert.equal(flatten(offline.render('SmartWorkspaceGroups', props)).filter(node => node.type === 'official-session-row').length, 10); } finally { offline.dispose(); }
});

test('show-more label is concise and the last page adds fewer than five remaining rows', async () => {
  const nodes=Array.from({length:8},(_,i)=>({id:`tail${i}`,title:`会话 ${i}`}));
  const f=await workspace({...documentFixture(),groups:[],assignments:{}},nodes,false,{currentId:undefined,revealSessionId:undefined});
  try {
    const more=button(f.tree,'显示更多会话');assert.equal(text(more),'显示更多');
    assert.equal(flatten(f.tree).filter(node=>node.type==='official-session-row').length,5);
    more.props.onClick();const tree=f.render();
    assert.equal(flatten(tree).filter(node=>node.type==='official-session-row').length,8);
    assert.ok(!flatten(tree).some(node=>node.props?.['aria-label']==='显示更多会话'));
    assert.ok(!text(tree).includes('剩余'));
  } finally {f.ui.dispose();}
});

test('scoped styles keep compact rows and static inline panels without popup or composer styling', () => {
  assert.match(SMART_GROUPS_CSS, /\.dsh-sg-toolbar,\.dsh-sg-folder\{[^}]*height:34px/);
  assert.match(SMART_GROUPS_CSS, /\.dsh-sg-session\{display:flex;align-items:center;[^}]*\}/);
  assert.ok(!/\.dsh-sg-session\{[^}]*flex-direction:column/.test(SMART_GROUPS_CSS));
  assert.match(SMART_GROUPS_CSS, /\.dsh-sg-panel\{position:static;min-width:0/);
  assert.ok(!/(?:^|\})\s*(?:body|html|input|button|dialog|textarea|form|\.composer)[\s:{]/m.test(SMART_GROUPS_CSS));
  assert.ok(!/z-index:|position:fixed|position:absolute|::backdrop|dsh-sg-dialog|dsh-sg-menu\{/.test(SMART_GROUPS_CSS));
});

test('real React SSR renders a labelled in-flow section with AI scope controls and no render-time RPC or popup', () => {
  const { InlinePanel, BatchPreview } = createSmartGroupsComponents(React, () => null, { Modal() { throw new Error('No native Modal'); }, Tooltip() { throw new Error('No native Tooltip'); } });
  const html = renderToStaticMarkup(React.createElement(InlinePanel, { title: 'AI 批量整理预览', onClose() {} }, React.createElement(BatchPreview, {
    preview: { configRevision: 0, sessionIds: ['s'], count: 1, limit: 1 }, document: documentFixture(), nodes: nodesFixture(), controller: { execute() { throw new Error('No RPC during render'); } }, busy: false, onClose() {}
  })));
  assert.match(html, /^<section /); assert.match(html, /aria-labelledby=/); assert.match(html, /<h3/);
  assert.ok(!/<dialog|role="(?:dialog|menu|tooltip)"|aria-modal|popover=/.test(html));
  assert.match(html, /生成分组建议/); assert.match(html, /收起操作/); assert.match(html, /包含已分组会话/); assert.match(html, /disabled=""/);
  assert.ok(!/Unassigned|Maximum calls|Select provider|Confirm AI batch/.test(html));
});

const nativeRows = tree => flatten(tree).filter(node => node.type === 'official-session-row').map(node => node.props.id);
const selectionChecks = (tree, ui) => flatten(tree).filter(node => node.type === ui.components.SelectionCheck);

test('native workspace ellipsis bridge opens management without a persistent grouping toolbar', async () => {
  const f = await workspace(documentFixture(), nodesFixture(), true);
  try {
    assert.ok(!flatten(f.tree).some(node => node.props?.className === 'dsh-sg-toolbar'));
    assert.ok(!flatten(f.tree).some(node => node.props?.['aria-label'] === '工作区分组操作'));
    f.emit({ workspaceId: 'other', action: 'workspace' }); assert.ok(!flatten(f.render()).some(node => node.type === f.ui.components.Commands));
    f.emit({ workspaceId: 'w', action: 'workspace' }); assert.ok(command(f.render(), f.ui, '预览 AI 批量整理'));
    assert.ok(!f.calls.some(([method]) => ['classify', 'applyBatch', 'mutate'].includes(method)));
  } finally { f.ui.dispose(); }
});

test('folders default closed except navigation path; explicit folding survives snapshot revisions and reopening follows navigation only', async () => {
  const document = documentFixture(), f = await workspace(document, nodesFixture(), false, { currentId: undefined, revealSessionId: undefined });
  try {
    assert.deepEqual(nativeRows(f.tree), []); assert.ok(button(f.tree, '展开分组：产品设计')); assert.ok(button(f.tree, '展开分组：未分组'));
    button(f.tree, '展开分组：产品设计').props.onClick(); let tree = f.render(); f.ui.effects();
    assert.ok(button(tree, '展开分组：界面规范'));
    f.setDocument({ ...document, revision: 1 }); await f.ui.refresh(); tree = f.render(); f.ui.effects();
    assert.ok(button(tree, '折叠分组：产品设计'), 'poll must preserve explicit expansion');
    f.props.currentId = 's'; f.render(); f.ui.effects(); tree = f.render();
    assert.ok(nativeRows(tree).includes('s')); button(tree, '折叠分组：界面规范').props.onClick(); f.render(); f.ui.effects();
    f.setDocument({ ...document, revision: 2 }); await f.ui.refresh(); tree = f.render(); f.ui.effects(); tree = f.render();
    assert.ok(button(tree, '展开分组：界面规范')); assert.ok(!nativeRows(tree).includes('s'), 'poll must not reveal explicitly folded current row');
    f.props.currentId = 't'; f.render(); f.ui.effects(); assert.ok(nativeRows(f.render()).includes('t'));
    f.props.currentId = 's'; f.render(); f.ui.effects(); assert.ok(nativeRows(f.render()).includes('s'));
  } finally { f.ui.dispose(); }
});

test('five-row paging stays bounded for distant current rows and persists show more until explicit show less', async () => {
  const nodes = Array.from({ length: 200 }, (_, index) => ({ id: `n${index}`, title: `会话 ${index}` }));
  const document = { ...documentFixture(), groups: [], assignments: {} }, f = await workspace(document, nodes, true, { currentId: 'n199', revealSessionId: undefined });
  try {
    assert.deepEqual(nativeRows(f.tree), ['n0', 'n1', 'n2', 'n3', 'n4', 'n199']);
    assert.ok(!flatten(f.tree).some(node => node.props?.className === 'dsh-sg-toolbar'));
    button(f.tree, '显示更多会话').props.onClick(); let tree = f.render(); f.ui.effects(); assert.equal(nativeRows(tree).length, 11);
    f.setDocument({ ...document, revision: 1 }); await f.ui.refresh(); tree = f.render(); f.ui.effects(); assert.equal(nativeRows(tree).length, 11);
    button(tree, '收起列表').props.onClick(); tree = f.render(); assert.equal(nativeRows(tree).length, 6); assert.ok(nativeRows(tree).includes('n199'));
    button(tree, '折叠未分组').props.onClick(); tree = f.render(); assert.equal(nativeRows(tree).length, 0);
    button(tree, '展开分组：未分组').props.onClick(); assert.equal(nativeRows(f.render()).length, 6);
  } finally { f.ui.dispose(); }
});

test('empty inbox has no heading or placeholder; native blank row is preserved without an inbox heading', async () => {
  const document = documentFixture();
  for (const nodes of [[nodesFixture()[0]], [nodesFixture()[0], { id: 'blank', blank: true }], []]) {
    const f = await workspace(document, nodes, true, { revealSessionId: undefined });
    try {
      assert.ok(!text(f.tree).includes('未分组')); assert.ok(!flatten(f.tree).some(node => /分组：未分组/.test(node.props?.['aria-label'] || '')));
      if (nodes.some(node => node.blank)) assert.ok(nativeRows(f.tree).includes('blank'));
    } finally { f.ui.dispose(); }
  }
});

test('view state survives remount and remains scoped by workspace', async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage'), data = new Map();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value), removeItem: key => data.delete(key) } });
  const document = { ...documentFixture(), groups: [], assignments: {} }, nodes = Array.from({ length: 40 }, (_, i) => ({ id: `p${i}` }));
  let f;
  try {
    f = await workspace(document, nodes, false, { currentId: undefined, revealSessionId: undefined });
    button(f.tree, '显示更多会话').props.onClick(); f.render(); f.ui.effects(); f.ui.dispose();
    f = await workspace(document, nodes, false, { currentId: undefined, revealSessionId: undefined }); assert.equal(nativeRows(f.tree).length, 10);
    button(f.tree, '折叠未分组').props.onClick(); f.render(); f.ui.effects(); f.ui.dispose();
    f = await workspace(document, nodes, false, { currentId: undefined, revealSessionId: undefined }); assert.equal(nativeRows(f.tree).length, 0); f.ui.dispose();
    f = await workspace({ ...document, workspaceId: 'other' }, nodes, false, { workspaceId: 'other', currentId: undefined, revealSessionId: undefined }); assert.equal(nativeRows(f.tree).length, 5);
  } finally { f?.ui.dispose(); if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor); else delete globalThis.localStorage; }
});

test('selection reuses hierarchy and sort, refreshes grouped scope, and select all covers every eligible row', async () => {
  const document = documentFixture(); document.assignments.s.manualLock = false; document.groups.push({ id: 'first', name: '优先组', parentId: null, order: -1 }); document.assignments.u = { groupId: 'first', order: 0 };
  document.settings.provider = 'p'; document.settings.model = 'm';
  const calls = [], nodes = [...nodesFixture(), { id: 'u', title: '优先会话' }], props = { document, nodes, preview: { configRevision: 0, sessionIds: ['t'], count: 1, limit: 50 }, controller: { async execute(...args) { calls.push(args); return { configRevision: 0, sessionIds: ['s', 'u', 't'], count: 3, limit: 50 }; } }, busy: false, onClose() {} };
  const ui = harness(); let tree = ui.render('BatchPreview', props); ui.effects();
  assert.deepEqual(selectionChecks(tree, ui).map(node => node.props.label), ['未分组（1）', '选择会话：组件设计参考']);
  input(tree, '包含已分组会话').props.onChange({ target: { checked: true } }); tree = ui.render('BatchPreview', props); assert.equal(button(tree, '生成分组建议').props.disabled, true); ui.effects(); await settle(); tree = ui.render('BatchPreview', props);
  assert.deepEqual(calls, [['preview', { includeGrouped: true }]]);
  assert.deepEqual(flatten(tree).filter(node => node.props?.['data-group-id']).map(node => node.props['data-group-id']), ['first', 'a', 'b', 'c', '__ungrouped__']);
  assert.ok(selectionChecks(tree, ui).every(node => node.props.selected.length === 0));
  const root = selectionChecks(tree, ui).find(node => node.props.label === '产品设计（1）'); root.props.onChange(root.props.ids, true);
  tree = ui.render('BatchPreview', props); assert.deepEqual(selectionChecks(tree, ui)[0].props.selected, ['s']);
  button(tree, '全选').props.onClick(); tree = ui.render('BatchPreview', props); assert.deepEqual(selectionChecks(tree, ui)[0].props.selected, ['s', 'u', 't']);
  button(tree, '清空选择').props.onClick(); tree = ui.render('BatchPreview', props); assert.ok(selectionChecks(tree, ui).every(node => node.props.selected.length === 0));
  props.document = { ...document, revision: 1 }; tree = ui.render('BatchPreview', props); assert.equal(button(tree, '生成分组建议').props.disabled, true); ui.effects(); await settle(); tree = ui.render('BatchPreview', props); assert.ok(selectionChecks(tree, ui).every(node => node.props.selected.length === 0));
  assert.equal(calls.length, 2); assert.ok(calls.every(([method]) => method === 'preview')); ui.dispose();
});

test('group checkbox implements native mixed state and keyboard-compatible checkbox change', () => {
  const ui = harness(), changed = [], props = { label: '父分组', ids: ['a', 'b'], selected: ['a'], onChange: (...args) => changed.push(args) };
  let tree = ui.render('SelectionCheck', props), checkbox = input(tree, '父分组'); checkbox.props.ref.current = {}; ui.effects();
  assert.equal(checkbox.props.type, 'checkbox'); assert.equal(checkbox.props.checked, false); assert.equal(checkbox.props['aria-checked'], 'mixed'); assert.equal(checkbox.props.ref.current.indeterminate, true);
  checkbox.props.onChange({ target: { checked: true } }); assert.deepEqual(changed, [[['a', 'b'], true]]);
  tree = ui.render('SelectionCheck', { ...props, selected: ['a', 'b'] }); ui.effects(); checkbox = input(tree, '父分组'); assert.equal(checkbox.props.checked, true); assert.equal(checkbox.props.ref.current.indeterminate, false);
  tree = ui.render('SelectionCheck', { ...props, selected: [] }); ui.effects(); assert.equal(input(tree, '父分组').props.checked, false); ui.dispose();
});

test('empty and zero-quota previews disable generation with truthful explanation', () => {
  for (const [ids, limit] of [[[], 50], [['t'], 0]]) {
    const document = documentFixture(); document.settings.provider = 'p'; document.settings.model = 'm'; const calls = [], ui = harness();
    const props = { document, nodes: nodesFixture(), preview: { configRevision: 0, sessionIds: ids, count: ids.length, limit }, controller: { execute: (...args) => calls.push(args) }, busy: false, onClose() {} };
    const tree = ui.render('BatchPreview', props);
    assert.equal(button(tree, '生成分组建议').props.disabled, true); submit(tree); assert.deepEqual(calls, []);
    assert.match(text(tree), ids.length ? /额度为零/ : /没有可整理会话/); if (!ids.length) assert.equal(selectionChecks(tree, ui).length, 0);
  }
});

test('workspace generation opens progress, close does not cancel, review applies only after explicit confirmation', async () => {
  const document = documentFixture(); document.settings.provider = 'p'; document.settings.model = 'm'; const f = await workspace(document, nodesFixture(), true);
  try {
    f.emit({ workspaceId: 'w', action: 'workspace', command: 'preview' }); await settle();
    let tree = f.render(), form = component(tree, f.ui.components.BatchPreview); assert.equal(component(tree, f.ui.components.InlinePanel).props.title, '选择要整理的会话');
    assert.ok(f.calls.some(([method, payload]) => method === 'preview' && payload.includeGrouped === false)); assert.ok(!f.calls.some(([method]) => method === 'classify'));
    const previewUi = harness(), previewTree = previewUi.render('BatchPreview', form.props); assert.equal(button(previewTree, '生成分组建议').props.disabled, false); submit(previewTree); await settle();
    tree = f.render(); assert.ok(component(tree, f.ui.components.BatchProgress)); assert.ok(button(tree, '停止生成建议')); assert.ok(!f.calls.some(([method]) => method === 'applyBatch'));
    component(tree, f.ui.components.InlinePanel).props.onClose(); tree = f.render(); assert.ok(!flatten(tree).some(node => node.type === f.ui.components.InlinePanel)); assert.ok(button(tree, '查看分组建议进度')); assert.ok(!f.calls.some(([method]) => method === 'cancel'));
    f.setStatus({ batch: { id: 'batch-1', state: 'ready', baseRevision: 0, canApply: true, items: [{ sessionId: 't', status: 'ready', fromGroupId: null, toGroupId: 'new', fromPath: [], toPath: ['产品', '组件'], confidence: .95, newGroups: [{ name: '组件' }] }, { sessionId: 's', status: 'skipped', reason: 'low-confidence', fromPath: ['产品设计', '界面规范', '可访问性'], toPath: [] }] } }); await f.ui.refresh(); tree = f.render();
    button(tree, '查看分组建议进度').props.onClick(); const progress = component(f.render(), f.ui.components.BatchProgress), reviewUi = harness(); let review = reviewUi.render('BatchProgress', progress.props);
    assert.match(text(review), /未分组 → 产品 \/ 组件/); assert.match(text(review), /拟新建分组：组件/); assert.match(text(review), /置信度不足/); assert.match(text(review), /可访问性 → 保持原分组/);
    assert.equal(button(review, '确认应用分组建议').props.disabled, false); assert.ok(!f.calls.some(([method]) => method === 'applyBatch'));
    button(review, '确认应用分组建议').props.onClick(); await settle(); assert.deepEqual(f.calls.find(([method]) => method === 'applyBatch')[1], { workspaceId: 'w', batchId: 'batch-1', confirmed: true, expectedRevision: 0 });
    review = reviewUi.render('BatchProgress', component(f.render(), f.ui.components.BatchProgress).props); assert.match(text(review), /已应用/); assert.ok(!flatten(review).some(node => node.props?.['data-smart-action'] === '确认应用分组建议'));
  } finally { f.ui.dispose(); }
});

test('progress directly stops generation, cancelled drafts retain only server-approved apply, stale drafts can be discarded', async () => {
  const calls = [], controller = { async execute(...args) { calls.push(args); } }, ui = harness(); let closed = 0;
  const props = { status: { batch: { id: 'b', state: 'running', canApply: false, items: [{ sessionId: 's', status: 'running' }] } }, nodes: nodesFixture(), controller, busy: false, onClose() { closed++; } };
  let tree = ui.render('BatchProgress', props); assert.ok(!flatten(tree).some(node => node.props?.['data-smart-action'] === '确认应用分组建议')); button(tree, '停止生成建议').props.onClick(); await settle(); assert.deepEqual(calls, [['cancel']]); assert.ok(!/已完成调用计入用量|停止不会撤销|不会自动应用/.test(text(tree)));
  props.status.batch = { ...props.status.batch, state: 'cancelled', canApply: true }; tree = ui.render('BatchProgress', props); assert.equal(button(tree, '确认应用分组建议').props.disabled, false);
  props.status.batch = { ...props.status.batch, state: 'stale', canApply: false }; tree = ui.render('BatchProgress', props); assert.ok(!flatten(tree).some(node => node.props?.['data-smart-action'] === '确认应用分组建议')); assert.equal(calls.length, 1);
  button(tree, '放弃本批建议').props.onClick(); await settle(); assert.deepEqual(calls[1], ['discardBatch', { batchId: 'b' }]); assert.equal(closed, 1);
});

test('group commands and forms stay immediately below their target row in document flow', async () => {
  const f = await workspace();
  try {
    button(f.tree, '分组操作：界面规范').props.onClick(); let tree = f.render();
    const target = find(tree, node => node.props?.role === 'treeitem' && node.props['aria-level'] === 2);
    assert.equal(target.props.children[0].props.className, 'dsh-sg-folder');
    assert.equal(target.props.children[1].type, f.ui.components.Commands);
    assert.equal(target.props.children[2].props.role, 'group');
    assert.equal(flatten(tree).filter(node => node.type === f.ui.components.Commands).length, 1);
    assert.equal(button(tree, '分组操作：界面规范').props['aria-expanded'], true);
    command(tree, f.ui, '重命名').run(); tree = f.render();
    const renamed = find(tree, node => node.props?.role === 'treeitem' && node.props['aria-level'] === 2);
    assert.equal(renamed.props.children[1].type, f.ui.components.InlinePanel);
    assert.ok(component(renamed.props.children[1], f.ui.components.NameForm));
    assert.ok(!flatten(tree).some(node => node.props?.popover || /^(dialog|menu|tooltip)$/.test(node.props?.role || '')));
  } finally { f.ui.dispose(); }
});

test('native workspace submenu commands open forms directly, report undo availability, and preserve explicit confirmation', async () => {
  const f = await workspace(); const actionStates = [];
  try {
    const bridge = async () => ({ document: documentFixture(), status: {} }); let listener;
    bridge.subscribeAction = fn => { listener = fn; return () => {}; }; bridge.setActionState = (...args) => actionStates.push(args);
    const ui = harness(bridge), props = { ...f.props }; ui.render('SmartWorkspaceGroups', props); ui.effects(); await settle(); ui.render('SmartWorkspaceGroups', props); ui.effects();
    assert.deepEqual(actionStates.at(-1), ['w', { canUndo: false, enabled: false }]);
    for (const [commandName, componentName] of [['create', 'NameForm'], ['auto', 'AutoGrouping'], ['undo', 'ConfirmForm'], ['activity', 'Activity']]) {
      listener({ workspaceId: 'w', action: 'workspace', command: commandName }); const tree = ui.render('SmartWorkspaceGroups', props);
      assert.ok(component(tree, ui.components[componentName])); assert.ok(component(tree, ui.components.InlinePanel)); assert.ok(!flatten(tree).some(node => node.type === ui.components.Commands));
    }
    listener({ workspaceId: 'w', action: 'workspace', command: 'manage' }); const tree = ui.render('SmartWorkspaceGroups', props); assert.ok(component(tree, ui.components.Commands)); assert.ok(!component(tree, ui.components.Commands).props.items.some(item => /批量选择/.test(item.label))); ui.dispose();
  } finally { f.ui.dispose(); }
});

test('preview scope refresh waits for controller busy completion and ignores stale responses', async () => {
  const document = { ...documentFixture(), assignments: {} }; document.settings.provider = 'p'; document.settings.model = 'm';
  const calls = [], pending = [], props = { document, nodes: nodesFixture(), preview: { configRevision: 0, sessionIds: ['s', 't'], count: 2, limit: 50 }, busy: false, onClose() {}, controller: { execute(...args) { calls.push(args); return new Promise(resolve => pending.push(resolve)); } } };
  const ui = harness(); ui.render('BatchPreview', props); ui.effects();
  props.document = { ...document, revision: 1 }; props.busy = true; let tree = ui.render('BatchPreview', props); ui.effects(); assert.equal(calls.length, 0); assert.equal(button(tree, '生成分组建议').props.disabled, true);
  props.busy = false; ui.render('BatchPreview', props); ui.effects(); assert.equal(calls.length, 1);
  props.busy = true; ui.render('BatchPreview', props); ui.effects();
  props.document = { ...document, revision: 2 }; ui.render('BatchPreview', props); ui.effects();
  pending[0]({ configRevision: 0, sessionIds: ['s'], count: 1, limit: 50 }); await settle();
  props.busy = false; ui.render('BatchPreview', props); ui.effects(); assert.equal(calls.length, 2);
  pending[1]({ configRevision: 0, sessionIds: ['t'], count: 1, limit: 50 }); await settle(); tree = ui.render('BatchPreview', props);
  assert.deepEqual(selectionChecks(tree, ui).map(node => node.props.label), ['未分组（1）', '选择会话：组件设计参考']); assert.ok(selectionChecks(tree, ui).every(node => node.props.selected.length === 0)); ui.dispose();
});

test('depth steps are ten pixels and siblings share one offset without accumulated child padding', async () => {
  assert.equal(SMART_GROUP_INDENT, 10);
  const f = await workspace();
  try {
    const items = flatten(f.tree).filter(node => node.props?.role === 'treeitem');
    assert.deepEqual(items.map(node => node.props['aria-level']), [1, 2, 3]);
    for (const item of items) assert.equal(item.props.children[0].props.style['--dsh-sg-offset'], `${item.props['aria-level'] * SMART_GROUP_INDENT}px`);
    const session = id => find(f.tree, node => node.props?.className === 'dsh-sg-session' && nativeRows(node).includes(id));
    assert.equal(session('s').props.style['--dsh-sg-offset'], `${4 * SMART_GROUP_INDENT}px`); assert.equal(session('t').props.style['--dsh-sg-offset'], `${2 * SMART_GROUP_INDENT}px`, 'virtual inbox members sit one step below its folder heading');
    assert.match(SMART_GROUPS_CSS, /\.dsh-sg-children\{padding:0\}/);
    assert.ok(!/\.dsh-sg-children\{[^}]*padding-(?:inline-start|left):/.test(SMART_GROUPS_CSS));
    assert.match(SMART_GROUPS_CSS, /\.dsh-sg-folder\{[^}]*padding-inline-start:calc\([^}]*var\(--dsh-sg-offset,10px\)/);
    assert.match(SMART_GROUPS_CSS, /\.dsh-sg-native \.dshSgRows_sessionRow\{padding-inline-start:calc\([^}]*var\(--dsh-sg-offset,10px\)/);
    assert.ok(!f.calls.some(([method]) => ['mutate', 'classify', 'applyBatch'].includes(method)));
  } finally { f.ui.dispose(); }
  const plain = await workspace({ ...documentFixture(), groups: [], assignments: {} });
  try {
    assert.ok(!flatten(plain.tree).some(node => node.props?.className === 'dsh-sg-folder'));
    const rows = flatten(plain.tree).filter(node => node.props?.className === 'dsh-sg-session');
    assert.ok(rows.length > 0 && rows.every(node => node.props.style['--dsh-sg-offset'] === `${SMART_GROUP_INDENT}px`), 'heading-free native rows remain at the workspace child depth');
  } finally { plain.ui.dispose(); }
});

test('reopening batch selection while a draft exists goes to review instead of generating a competing batch', async () => {
  const f = await workspace(documentFixture(), nodesFixture(), true);
  try {
    f.setStatus({ batch: { id: 'b', state: 'ready', canApply: true, items: [{ sessionId: 't', status: 'ready' }] } }); await f.ui.refresh();
    f.emit({ workspaceId: 'w', action: 'workspace', command: 'preview' }); await settle(); const tree = f.render();
    assert.ok(component(tree, f.ui.components.BatchProgress)); assert.ok(!f.calls.some(([method]) => ['preview', 'classify', 'applyBatch'].includes(method)));
  } finally { f.ui.dispose(); }
});

test('conflicting legacy configurations require an explicit choice and remain editable before global save', async () => {
  const config = globalFixture(3), saves = [], ui = harness(); config.migration = { state: 'choice-required', choices: [
    { workspaceId: 'w1', title: '项目甲', settings: { ...config.settings, provider: 'p', model: 'm', dailyLimit: 12 } },
    { workspaceId: 'w2', title: '项目乙', settings: { ...config.settings, provider: 'q', model: 'n', dailyLimit: 34, enabled: true } }
  ] };
  const props = { config, providers: catalogFixture(), onSave: async payload => saves.push(payload) };
  let tree = ui.render('Settings', props); assert.equal(input(tree, '沿用配置').props.value, ''); assert.equal(input(tree, '服务商').props.value, ''); assert.equal(input(tree, '服务商').props.disabled, true); submit(tree); assert.deepEqual(saves, []);
  input(tree, '沿用配置').props.onChange({ target: { value: 'w2' } }); tree = ui.render('Settings', props); assert.equal(input(tree, '服务商').props.value, 'q'); assert.equal(input(tree, '模型').props.value, 'n'); assert.equal(input(tree, '每日整理额度').props.value, 34);
  input(tree, '每日整理额度').props.onChange({ target: { value: '77' } }); tree = ui.render('Settings', props); assert.equal(button(tree, '保存设置').props.disabled, false); assert.deepEqual(saves, []); submit(tree); await settle();
  assert.deepEqual(saves, [{ expectedRevision: 3, settings: { ...config.settings, provider: 'q', model: 'n', dailyLimit: 77 }, confirmed: true }]);
  input(tree, '沿用配置').props.onChange({ target: { value: '__custom__' } }); tree = ui.render('Settings', props); assert.equal(input(tree, '服务商').props.value, ''); assert.equal(button(tree, '保存设置').props.disabled, true); ui.dispose();
});

test('global settings page loads only global reads, has standalone styles, and refreshes only on explicit reload after CAS failure', async () => {
  const calls = []; let config = globalFixture(4), fail = true; const api = async (method, payload, signal) => {
    calls.push([method, payload, signal]);
    if (method === 'globalSettings') return config;
    if (method === 'models') return { providers: catalogFixture() };
    if (method === 'updateGlobalSettings') { if (fail) { const error = new Error('revision-conflict'); error.code = 'revision-conflict'; throw error; } config = { ...config, revision: config.revision + 1, settings: payload.settings }; return config; }
    throw new Error('Unexpected API');
  };
  const ui = harness(), props = { smartGroupsApi: api }; let tree = ui.render('SmartGroupsSettings', props); assert.ok(flatten(tree).some(node => node.type === 'style')); assert.ok(!flatten(tree).some(node => node.type === ui.components.InlinePanel)); assert.deepEqual(calls, []);
  ui.effects(); await settle(); tree = ui.render('SmartGroupsSettings', props); assert.deepEqual(calls.map(([method, payload]) => [method, payload]), [['globalSettings', {}], ['models', {}]]);
  const form = component(tree, ui.components.Settings), originalKey = form.props.key, draft = { ...config.settings, provider: 'p', model: 'm' };
  await form.props.onSave({ expectedRevision: 4, settings: draft, confirmed: true }); tree = ui.render('SmartGroupsSettings', props);
  assert.match(text(tree), /设置已在其他位置更新/); assert.equal(component(tree, ui.components.Settings).props.key, originalKey); assert.equal(component(tree, ui.components.Settings).props.config.revision, 4); assert.equal(calls.filter(([method]) => method === 'updateGlobalSettings').length, 1); assert.equal(calls.filter(([method]) => method === 'globalSettings').length, 1);
  assert.ok(!flatten(tree).some(node => node.props?.['data-smart-action'] === '重新加载设置')); config = { ...config, revision: 5 }; component(tree, ui.components.Settings).props.onReload(); ui.render('SmartGroupsSettings', props); ui.effects(); await settle(); tree = ui.render('SmartGroupsSettings', props); assert.equal(component(tree, ui.components.Settings).props.config.revision, 5);
  fail = false; await component(tree, ui.components.Settings).props.onSave({ expectedRevision: 5, settings: draft, confirmed: true }); tree = ui.render('SmartGroupsSettings', props); assert.match(text(tree), /全局设置已保存/); assert.equal(component(tree, ui.components.Settings).props.config.revision, 6);
  assert.ok(calls.every(([method, payload, signal]) => !('workspaceId' in payload) && signal instanceof AbortSignal && !['mutate', 'classify'].includes(method))); ui.dispose();
});

test('global settings page aborts in-flight reads and writes and rejects duplicate save clicks', async () => {
  const calls = [], pending = [], config = globalFixture(), api = (method, payload, signal) => { calls.push([method, payload, signal]); return method === 'updateGlobalSettings' ? new Promise(resolve => pending.push(resolve)) : Promise.resolve(method === 'models' ? { providers: catalogFixture() } : config); };
  const ui = harness(), props = { smartGroupsApi: api }; ui.render('SmartGroupsSettings', props); ui.effects(); await settle(); const form = component(ui.render('SmartGroupsSettings', props), ui.components.Settings);
  const payload = { expectedRevision: 0, settings: { ...config.settings, provider: 'p', model: 'm' }, confirmed: true }, save = form.props.onSave(payload); await form.props.onSave(payload); assert.equal(calls.filter(([method]) => method === 'updateGlobalSettings').length, 1);
  ui.dispose(); assert.equal(calls.at(-1)[2].aborted, true); pending[0]({ ...config, revision: 1, settings: payload.settings }); await save;
  const reads = [], loading = harness(); loading.render('SmartGroupsSettings', { smartGroupsApi: (_method, _payload, signal) => { reads.push(signal); return new Promise(() => {}); } }); loading.effects(); loading.dispose(); assert.equal(reads.length, 2); assert.ok(reads.every(signal => signal.aborted));
});

test('workspace Enable is explicit confirmation without declarations or checkboxes; unconfigured/busy guards and immediate disabling remain', async () => {
  const unconfigured = harness(), emptyProps = { document: documentFixture(), controller: { execute() { throw new Error('No automatic writes'); } }, busy: false, onClose() {} };
  let tree = unconfigured.render('AutoGrouping', emptyProps); assert.match(text(tree), /设置 → 会话分组/); assert.equal(button(tree, '启用自动分组').props.disabled, true); assert.ok(!flatten(tree).some(node => ['input', 'select'].includes(node.type))); submit(tree); unconfigured.dispose();
  const document = documentFixture(); document.settings.provider = 'p'; document.settings.model = 'm'; const f = await workspace(document, nodesFixture(), true);
  try {
    f.emit({ workspaceId: 'w', action: 'workspace', command: 'auto' }); const form = component(f.render(), f.ui.components.AutoGrouping), local = harness();
    tree = local.render('AutoGrouping', form.props); assert.equal(button(tree, '启用自动分组').props.disabled, false); assert.ok(!f.calls.some(([method]) => method === 'mutate')); assert.ok(!flatten(tree).some(node => ['input', 'select'].includes(node.type))); assert.ok(!/我同意|承担|会话上下文|模型用量/.test(text(tree))); assert.match(text(tree), /p \/ m/);
    const busyTree = local.render('AutoGrouping', { ...form.props, busy: true }); assert.equal(button(busyTree, '启用自动分组').props.disabled, true); submit(busyTree); assert.ok(!f.calls.some(([method]) => method === 'mutate'));
    tree = local.render('AutoGrouping', form.props); submit(tree); await settle();
    assert.deepEqual(f.calls.find(([method]) => method === 'mutate')[1], { workspaceId: 'w', autoScope: 'completed-turn-v1', configRevision: 0, expectedRevision: 0, operation: { type: 'settings', patch: { enabled: true } } });
    f.render(); f.ui.effects(); assert.deepEqual(f.actionStates.at(-1), ['w', { canUndo: false, enabled: true }]);
    f.emit({ workspaceId: 'w', action: 'workspace', command: 'auto' }); await settle(); assert.deepEqual(f.calls.filter(([method]) => method === 'mutate').at(-1)[1].operation, { type: 'settings', patch: { enabled: false } });
    assert.ok(!flatten(f.render()).some(node => node.type === f.ui.components.InlinePanel)); assert.ok(!f.calls.some(([method]) => ['models', 'updateGlobalSettings'].includes(method))); local.dispose();
  } finally { f.ui.dispose(); }
});

test('automatic grouping confirmation is permanently stale after route or revision changes until reopened', async () => {
  for (const change of [{ configRevision: 5 }, { provider: 'q' }, { model: 'n' }]) {
    const document = documentFixture(); document.settings.provider = 'p'; document.settings.model = 'm'; const calls = [], props = { document, configRevision: 4, busy: false, onClose() {}, controller: { async execute(...args) { calls.push(args); } } }, ui = harness();
    let tree = ui.render('AutoGrouping', props); assert.equal(button(tree, '启用自动分组').props.disabled, false); assert.deepEqual(calls, []);
    const nextProps = { ...props, configRevision: change.configRevision ?? props.configRevision, document: { ...document, settings: { ...document.settings, ...(change.provider ? { provider: change.provider } : {}), ...(change.model ? { model: change.model } : {}) } } };
    tree = ui.render('AutoGrouping', nextProps); assert.equal(button(tree, '启用自动分组').props.disabled, true); assert.match(text(tree), /配置已更新。/); assert.match(text(tree), /p \/ m/); submit(tree); ui.effects(); tree = ui.render('AutoGrouping', nextProps); assert.equal(button(tree, '启用自动分组').props.disabled, true); submit(tree); assert.deepEqual(calls, []);
    tree = ui.render('AutoGrouping', props); assert.equal(button(tree, '启用自动分组').props.disabled, true); submit(tree); assert.deepEqual(calls, []); ui.dispose();
    const reopened = harness(); tree = reopened.render('AutoGrouping', nextProps); assert.equal(button(tree, '启用自动分组').props.disabled, false); assert.ok(!text(tree).includes('重新打开后确认')); submit(tree); await settle();
    assert.deepEqual(calls, [['mutate', { operation: { type: 'settings', patch: { enabled: true } }, autoScope: 'completed-turn-v1', configRevision: nextProps.configRevision }]]); reopened.dispose();
  }
});

test('batch route and equal-value revision changes reset selection and require a fresh explicitly submitted scope', async () => {
  for (const change of ['revision', 'provider']) {
    const document = documentFixture(); document.settings.provider = 'p'; document.settings.model = 'm'; const calls = [], props = { document, configRevision: 2, preview: { configRevision: 2, sessionIds: ['t'], count: 1, limit: 50 }, nodes: nodesFixture(), busy: false, onClose() {}, controller: { async execute(...args) { calls.push(args); return args[0] === 'preview' ? { configRevision: props.configRevision, sessionIds: ['t'], count: 1, limit: 50 } : { queued: 1, batchId: 'fresh-batch' }; } } };
    const ui = harness(); let tree = ui.render('BatchPreview', props); ui.effects(); assert.equal(button(tree, '生成分组建议').props.disabled, false); assert.deepEqual(calls, []);
    if (change === 'revision') props.configRevision = 3; else props.document = { ...document, settings: { ...document.settings, provider: 'q' } };
    tree = ui.render('BatchPreview', props); assert.equal(button(tree, '生成分组建议').props.disabled, true); submit(tree); ui.effects(); await settle(); tree = ui.render('BatchPreview', props);
    assert.deepEqual(calls, [['preview', { includeGrouped: false }]]); assert.ok(selectionChecks(tree, ui).every(node => node.props.selected.length === 0)); assert.equal(button(tree, '生成分组建议').props.disabled, true); submit(tree); assert.equal(calls.length, 1);
    button(tree, '全选').props.onClick(); tree = ui.render('BatchPreview', props); assert.equal(button(tree, '生成分组建议').props.disabled, false); assert.equal(calls.length, 1); submit(tree); await settle();
    assert.deepEqual(calls[1], ['classify', { sessionIds: ['t'], confirmed: true, maxCalls: 1, includeGrouped: false, configRevision: props.configRevision }]); ui.dispose();
  }
});

test('undo availability requires latest revision and unchanged effective global settings', async () => {
  const prior = documentFixture(); delete prior.history; const valid = { ...documentFixture(), revision: 1, history: [{ kind: 'classification', revision: 1, priorState: prior }] };
  for (const [document, expected] of [[valid, true], [{ ...valid, revision: 2 }, false], [{ ...valid, settings: { ...valid.settings, provider: 'changed-global' } }, false]]) {
    const f = await workspace(document, nodesFixture(), true);
    try { assert.equal(f.actionStates.at(-1)[1].canUndo, expected); f.emit({ workspaceId: 'w', action: 'workspace' }); assert.equal(command(f.render(), f.ui, '撤销最近的 AI 调整').disabled, !expected); } finally { f.ui.dispose(); }
  }
});

test('native folder glyphs reuse one hover-swapped slot and locks never use an available native Tooltip', async () => {
  const primitives = { IconFolderCloseRegular: () => null, IconFolderOpenRegular: () => null, IconTriangleRightFillRegular: () => null, Tooltip() { throw new Error('No native Tooltip'); } }, f = await workspace(undefined, undefined, true, {}, primitives);
  try {
    let tree = f.render(), toggle = button(tree, '折叠分组：产品设计'); assert.ok(component(toggle, primitives.IconFolderOpenRegular)); const triangle = component(toggle, primitives.IconTriangleRightFillRegular); assert.equal(triangle.props['data-expanded'], undefined); assert.equal(triangle.props.className, 'dsh-sg-chevron dsh-sg-chevron-expanded'); assert.ok(!flatten(toggle).some(node => node.type === 'svg'));
    assert.ok(!flatten(tree).some(node => node.type === primitives.Tooltip)); const lock = button(tree, '解锁分组名称和位置'); assert.equal(lock.props.type, 'button'); assert.equal(lock.props.title, undefined); assert.ok(lock.props.className.includes('dsh-sg-hover-action'));
    toggle.props.onClick(); tree = f.render(); toggle = button(tree, '展开分组：产品设计'); assert.ok(component(toggle, primitives.IconFolderCloseRegular)); assert.equal(component(toggle, primitives.IconTriangleRightFillRegular).props.className, 'dsh-sg-chevron');
    assert.match(SMART_GROUPS_CSS, /\.dsh-sg-glyph-slot\{width:16px;height:20px/); assert.match(SMART_GROUPS_CSS, /\.dsh-sg-folder:hover \.dsh-sg-folder-glyph\{display:none/); assert.match(SMART_GROUPS_CSS, /\.dsh-sg-folder:hover \.dsh-sg-chevron-slot\{display:inline-flex/); assert.match(SMART_GROUPS_CSS, /prefers-reduced-motion:reduce/);
  } finally { f.ui.dispose(); }
});

test('row lock icons toggle both domains and blank ungrouped sessions directly with CAS, busy guards and no focus/modal side effects', async () => {
  for (const target of ['s', 'a', 'blank']) {
    let document = documentFixture(); const nodes = nodesFixture(), group = target === 'a';
    if (target === 'blank') { nodes.push({ id: 'blank', blank: true }); document.assignments.blank = { groupId: null, manualLock: true }; }
    const f = await workspace(document, nodes, true); let stopped = 0; const event = { stopPropagation() { stopped++; } }, subject = group ? '分组名称和位置' : '会话分组';
    const row = tree => find(tree, node => group ? node.props?.className === 'dsh-sg-folder' && flatten(node).some(child => child.props?.['aria-label'] === '折叠分组：产品设计') : node.props?.className === 'dsh-sg-session' && nativeRows(node).includes(target));
    try {
      let tree = f.render(), control = button(row(tree), `解锁${subject}`); assert.equal(control.props['aria-pressed'], true); assert.ok(control.props.className.includes('dsh-sg-hover-action')); assert.equal(control.props.disabled, false); control.props.onClick(event);
      tree = f.render(); control = button(row(tree), `解锁${subject}`); assert.equal(control.props.disabled, true); control.props.onClick(event); await settle();
      const unlock = group ? { type: 'unlockGroup', groupId: target } : { type: 'unlockSessions', sessionIds: [target] }; assert.deepEqual(f.calls.filter(([method]) => method === 'mutate').map(([, payload]) => payload), [{ workspaceId: 'w', expectedRevision: 0, operation: unlock }]);
      document = { ...document, revision: 1, ...(group ? { groups: document.groups.map(item => item.id === target ? { ...item, manualLock: false } : item) } : { assignments: { ...document.assignments, [target]: { ...document.assignments[target], manualLock: false } } }) }; f.setDocument(document); await f.ui.refresh(); tree = f.render();
      control = button(row(tree), `锁定${subject}`); assert.equal(control.props['aria-pressed'], false); assert.ok(control.props.className.includes('dsh-sg-hover-action')); control.props.onClick(event);
      control = button(row(f.render()), `锁定${subject}`); assert.equal(control.props.disabled, true); control.props.onClick(event); await settle(); const lock = group ? { type: 'lockGroup', groupId: target } : { type: 'lockSessions', sessionIds: [target] };
      assert.equal(f.calls.filter(([method]) => method === 'mutate').length, 2);
      assert.deepEqual(f.calls.filter(([method]) => method === 'mutate').at(-1)[1], { workspaceId: 'w', expectedRevision: 1, operation: lock }); assert.equal(stopped, 4); assert.ok(!flatten(f.render()).some(node => [f.ui.components.InlinePanel, f.ui.components.Commands].includes(node.type))); assert.equal(f.props.currentId, 's'); assert.ok(f.calls.every(([method]) => ['snapshot', 'mutate'].includes(method)));
      if (target === 'blank') assert.equal(document.assignments.blank.groupId, null);
    } finally { f.ui.dispose(); }
  }
  assert.match(SMART_GROUPS_CSS, /\.dsh-sg-session:hover \.dsh-sg-lock-button\.dsh-sg-hover-action/); assert.match(SMART_GROUPS_CSS, /\.dsh-sg-session:has\(:focus-visible\) \.dsh-sg-lock-button/); assert.match(SMART_GROUPS_CSS, /@media\(hover:none\)/);
});

test('folder actions precede the shared lock gutter and sidebar quantities are absent', async () => {
  const f = await workspace(documentFixture(), [...nodesFixture(), { id: 'blank', blank: true }]);
  try {
    const rows = flatten(f.tree).filter(node => ['dsh-sg-folder', 'dsh-sg-session'].includes(node.props?.className)); assert.ok(rows.length > 4);
    for (const row of rows) assert.equal(flatten(row).filter(node => node.props?.className === 'dsh-sg-lock-slot').length, 1);
    const placeholders = flatten(f.tree).filter(node => node.props?.className === 'dsh-sg-lock-slot' && node.props['aria-hidden']); assert.equal(placeholders.length, 1, 'only virtual inbox has no lock action');
    const locks = flatten(f.tree).filter(node => node.type === 'button' && node.props.className?.startsWith('dsh-sg-lock-button')); assert.equal(locks.length, 6); assert.ok(locks.filter(node => !node.props['aria-pressed']).every(node => node.props.className.includes('dsh-sg-hover-action'))); assert.ok(locks.filter(node => node.props['aria-pressed']).every(node => node.props.className.includes('dsh-sg-hover-action')));
    assert.match(SMART_GROUPS_CSS, /\.dsh-sg-lock-slot\{[^}]*width:16px;flex:0 0 16px/); assert.ok(!/\.dsh-sg-session>\.dsh-sg-icon-button\{position:absolute/.test(SMART_GROUPS_CSS));
    assert.match(SMART_GROUPS_CSS, /\.dsh-sg-folder-actions\{[^}]*width:50px;flex:0 0 50px/);
    assert.ok(!flatten(f.tree).some(node => node.props?.className === 'dsh-sg-count'));
    for (const folder of rows.filter(node => node.props.className === 'dsh-sg-folder')) {
      const children = folder.props.children.filter(node => node && typeof node === 'object'), actions = children.find(node => node.props.className === 'dsh-sg-folder-actions');
      assert.equal(children.at(-1).props.className, 'dsh-sg-lock-slot');
      if (actions) { assert.deepEqual(children.map(node => node.props.className), ['dsh-sg-folder-toggle', 'dsh-sg-folder-actions', 'dsh-sg-lock-slot']); const buttons = flatten(actions).filter(node => node.type === 'button'); assert.match(buttons[0].props['aria-label'], /^分组操作：/); assert.match(buttons[1].props['aria-label'], /中新建会话$/); assert.equal(buttons[1].props['aria-haspopup'], undefined); }
      else assert.equal(text(folder), '未分组');
    }
  } finally { f.ui.dispose(); }
});

test('native group creation is scoped, duplicate-safe, available at depth three, and reveals its exact destination', async () => {
  const document = documentFixture(), f = await workspace(document, nodesFixture(), true), creates = []; let finish;
  f.api.createInGroup = (workspaceId, groupId) => { creates.push([workspaceId, groupId]); return new Promise(resolve => { finish = resolve; }); };
  try {
    let tree = f.render(); button(tree, '折叠分组：可访问性').props.onClick(); tree = f.render();
    const create = button(tree, '在“可访问性”中新建会话'); assert.equal(create.props.disabled, false); assert.equal(flatten(create).find(node => node.type === 'svg').props.viewBox, '0 0 24 24');
    create.props.onClick(); create.props.onClick(); tree = f.render(); assert.deepEqual(creates, [['w', 'c']]);
    assert.equal(button(tree, '在“可访问性”中新建会话').props['aria-busy'], true); assert.equal(button(tree, '在“产品设计”中新建会话').props.disabled, true); assert.equal(button(tree, '分组操作：产品设计').props.disabled, true);
    const pendingLocks = flatten(tree).filter(node => node.type === 'button' && node.props.className?.startsWith('dsh-sg-lock-button')); assert.ok(pendingLocks.length > 0 && pendingLocks.every(node => node.props.disabled));
    assert.deepEqual(new Set(pendingLocks.map(node => node.props['aria-pressed'])), new Set([true, false]));
    for (const lock of pendingLocks) { assert.ok(lock.props.className.includes('dsh-sg-hover-action')); lock.props.onClick({ stopPropagation() {} }); }
    assert.ok(!f.calls.some(([method]) => method === 'mutate'));
    button(tree, '折叠分组：产品设计').props.onClick(); f.render(); f.ui.effects();
    f.props.nodes.push({ id: 'exact-fresh-session', title: '新会话', blank: true }); f.setDocument({ ...document, revision: 1, assignments: { ...document.assignments, 'exact-fresh-session': { groupId: 'c', manualLock: true } } });
    finish({ sessionId: 'exact-fresh-session' }); await settle(); tree = f.render(); f.ui.effects(); tree = f.render();
    assert.ok(button(tree, '折叠分组：产品设计')); assert.ok(button(tree, '折叠分组：界面规范')); assert.ok(button(tree, '折叠分组：可访问性')); assert.ok(nativeRows(tree).includes('exact-fresh-session'));
    const createdRow = find(tree, node => node.props?.className === 'dsh-sg-session' && nativeRows(node).includes('exact-fresh-session')); assert.ok(find(createdRow, node => node.props?.['aria-label'] === '解锁会话分组')); assert.ok(!flatten(createdRow).some(node => node.type === 'input'));
    assert.equal(f.props.currentId, 's', 'creation must not infer or mutate current-session identity'); assert.equal(button(tree, '在“可访问性”中新建会话').props.disabled, false);
    assert.ok(f.calls.filter(([method]) => method === 'snapshot').length >= 2); assert.ok(!f.calls.some(([method]) => ['mutate', 'classify', 'applyBatch'].includes(method)));
  } finally { f.ui.dispose(); }
});

test('native creation partial failure is visible and never silently retried or deleted', async () => {
  const f = await workspace(documentFixture(), nodesFixture(), true); let creates = 0;
  f.api.createInGroup = async () => { creates++; const error = new Error('revision-conflict'); error.code = 'revision-conflict'; error.createdSessionId = 'created-orphan'; throw error; };
  try {
    button(f.render(), '在“产品设计”中新建会话').props.onClick(); await settle(); const tree = f.render(); assert.equal(creates, 1); assert.match(text(tree), /会话已创建，分组结果待核对/); assert.equal(button(tree, '在“产品设计”中新建会话').props.disabled, false);
    button(tree, '刷新').props.onClick(); await settle(); assert.equal(creates, 1); assert.ok(!f.calls.some(([method]) => ['mutate', 'classify', 'delete'].includes(method)));
  } finally { f.ui.dispose(); }
  const noBridge = await workspace();
  try { assert.equal(button(noBridge.tree, '在“产品设计”中新建会话').props.disabled, true); assert.ok(!flatten(noBridge.tree).some(node => /在“未分组”中新建会话/.test(node.props?.['aria-label'] || ''))); } finally { noBridge.ui.dispose(); }
});

test('created-and-grouped session remains visible when native opening fails', async () => {
  const document = documentFixture(), f = await workspace(document, nodesFixture(), true, { currentId: undefined, revealSessionId: undefined }); let creates = 0;
  f.api.createInGroup = async (workspaceId, groupId) => {
    creates++; assert.deepEqual([workspaceId, groupId], ['w', 'a']); f.props.nodes.push({ id: 'created-not-opened', blank: true });
    f.setDocument({ ...document, revision: 1, assignments: { ...document.assignments, 'created-not-opened': { groupId: 'a', manualLock: true } } });
    const error = new Error('open failed'); error.code = 'created-session-open-failed'; error.createdSessionId = 'created-not-opened'; throw error;
  };
  try {
    button(f.render(), '在“产品设计”中新建会话').props.onClick(); await settle(); const tree = f.render(); assert.equal(creates, 1); assert.match(text(tree), /已创建并移入分组，但未能打开/); assert.ok(button(tree, '折叠分组：产品设计')); assert.ok(nativeRows(tree).includes('created-not-opened'));
    assert.ok(!f.calls.some(([method]) => method === 'mutate'));
  } finally { f.ui.dispose(); }
});

test('review actions share a wrapping footer with a distinct primary apply action', () => {
  const ui = harness(), props = { status: { batch: { id: 'b', state: 'ready', canApply: true, items: [] } }, controller: {}, busy: false, onClose() {}, onRestart() {} };
  const tree = ui.render('BatchProgress', props), footer = find(tree, node => node.props?.className === 'dsh-sg-footer');
  assert.deepEqual(flatten(footer).filter(node => node.type === 'button').map(text), ['放弃本批建议', '重新选择会话', '确认应用分组建议']);
  assert.equal(button(footer, '确认应用分组建议').props.className, 'dsh-sg-button dsh-sg-primary');
  assert.match(SMART_GROUPS_CSS, /\.dsh-sg-footer\{display:flex;flex-wrap:wrap;/);
});

test('stale review restarts through explicit discard then fresh selection with no accidental generation', async () => {
  const f = await workspace(documentFixture(), nodesFixture(), true);
  try {
    f.setStatus({ batch: { id: 'b', state: 'stale', canApply: false, items: [{ sessionId: 't', status: 'stale' }] } }); await f.ui.refresh(); f.emit({ workspaceId: 'w', action: 'workspace', command: 'activity' });
    const props = component(f.render(), f.ui.components.BatchProgress).props, ui = harness(), tree = ui.render('BatchProgress', props); assert.ok(!text(tree).includes('计入用量')); assert.ok(!flatten(tree).some(node => node.props?.['data-smart-action'] === '确认应用分组建议'));
    button(tree, '重新选择会话').props.onClick(); await settle(); assert.ok(component(f.render(), f.ui.components.BatchPreview)); const methods = f.calls.map(([method]) => method); assert.ok(methods.indexOf('discardBatch') < methods.indexOf('preview')); assert.ok(!methods.includes('classify'));
  } finally { f.ui.dispose(); }
});

test('manual preview shows the selected count and the model input scope',()=>{
  const ui=harness(),document=documentFixture();
  const tree=ui.render('BatchPreview',{document,nodes:nodesFixture(),preview:{configRevision:0,sessionIds:[],count:0,limit:50},controller:{},busy:false,onClose(){}});
  assert.match(text(tree),/可选 0 个会话 · 已选择 0 个/);assert.match(text(tree),/发送选中会话的对话摘录和分组信息/);ui.dispose();
});

for (const phase of ['before-start','new-scope']) test(`failed ${phase} cannot replay or strand a preview; explicit retry clears selection`,async()=>{
  const ui=harness(),document=documentFixture(),calls=[];Object.assign(document.settings,{provider:'p',model:'m'});
  const preview={configRevision:0,previewId:'initial',sessionIds:['t'],count:1,limit:1};
  const props={document,nodes:nodesFixture(),preview,controller:{async execute(method,payload){
    calls.push([method,payload]);if(calls.length===1)throw Error('source-changed');
    return method==='preview'?{...preview,previewId:'fresh'}:{queued:1};
  }},busy:false,onClose(){}};
  const render=()=>{const tree=ui.render('BatchPreview',props);ui.effects();return tree;};
  let tree=render();
  if(phase==='before-start'){submit(tree);submit(tree);}else {input(tree,'包含已分组会话').props.onChange({target:{checked:true}});render();}
  await settle();tree=render();assert.equal(calls.length,1);
  assert.ok(!text(tree).includes('正在获取'));assert.equal(button(tree,'生成分组建议').props.disabled,true);submit(tree);
  button(tree,'重新获取预览').props.onClick();await settle();tree=render();
  assert.deepEqual(calls[1],['preview',{includeGrouped:phase==='new-scope'}]);assert.equal(calls.length,2);
  assert.ok(selectionChecks(tree,ui).every(node=>node.props.selected.length===0));submit(tree);assert.equal(calls.length,2);
  button(tree,'全选').props.onClick();tree=render();submit(tree);await settle();
  assert.equal(calls[2][0],'classify');assert.equal(calls[2][1].previewId,'fresh');assert.equal(calls.length,3);ui.dispose();
});

test('ineligible sessions are not generic errors in Activity',()=>{
  const ui=harness();
  const tree=ui.render('Activity',{status:{items:[{status:'skipped',reason:'ineligible'}]}});
  assert.match(text(tree),/已跳过 · 会话暂不可整理/);assert.doesNotMatch(text(tree),/操作未完成/);ui.dispose();
});

test('Settings distinguishes a failed model catalog from an empty or unselected model',()=>{
  for(const [providers,expected] of [[[{'id':'p',models:[],error:'catalog-unavailable'}],'模型目录读取失败'],[[{id:'p',models:[]}],'当前服务商没有可用模型'],[catalogFixture(),'尚未选择模型']]) {
    const ui=harness(),config=globalFixture(1);Object.assign(config.settings,{provider:'p',model:''});
    const tree=ui.render('Settings',{config,providers});assert.ok(text(tree).includes(expected));assert.equal(button(tree,'保存设置').props.disabled,true);ui.dispose();
  }
});

test('searchable choices announce the current value and keep one enabled option in tab order',()=>{
  const ui=harness(),options=Array.from({length:55},(_,i)=>({value:String(i),label:'模型'+i,disabled:i===0}));
  const props={'aria-label':'模型',value:'7',options};
  let tree=ui.render('InlineChoice',props);const trigger=button(tree,'模型');
  assert.equal(text(find(tree,n=>n.props?.id===trigger.props['aria-describedby'])),'模型7');
  trigger.props.onClick();tree=ui.render('InlineChoice',props);
  const stop=tree=>flatten(tree).filter(n=>n.props?.role==='option'&&n.props.tabIndex===0).map(text);
  assert.deepEqual(stop(tree),['模型7']);button(tree,'模型8').props.onFocus();tree=ui.render('InlineChoice',props);
  assert.deepEqual(stop(tree),['模型8']);input(tree,'搜索模型').props.onChange({target:{value:'模型2'}});
  assert.deepEqual(stop(ui.render('InlineChoice',props)),['模型2']);ui.dispose();
  assert.match(SMART_GROUPS_CSS,/\.dsh-sg-settings \.dsh-sg-choice-trigger\{[^}]*white-space:normal;overflow-wrap:anywhere/);
});
