import assert from 'node:assert/strict'
import test from 'node:test'
import { createDenPromptForms } from '../src/den-prompt-forms.mjs'

// Exercise the shipped component functions without another React distribution
// in Desk's build. Drive renders/effects and refs explicitly; this is not E2E.
function harness() {
  let cells = [], cursor = 0, effects = []
  const React = {
    createElement(type, props, ...children) { return { type, props: props || {}, children: children.flat(Infinity).filter(c => c != null) } },
    useState(init) { const i = cursor++; if (!(i in cells)) cells[i] = typeof init === 'function' ? init() : init; return [cells[i], value => { cells[i] = typeof value === 'function' ? value(cells[i]) : value }] },
    useId() { const i = cursor++; return cells[i] ??= `test-${i}` },
    useRef(init) { const i = cursor++; return cells[i] ??= { current: init } },
    useEffect(fn, deps) { const i = cursor++, old = cells[i]; if (!old || deps.some((v, k) => old.deps[k] !== v)) effects.push(() => { old?.cleanup?.(); cells[i] = { deps, cleanup: fn() } }) },
  }
  const api = createDenPromptForms(React)
  let panel, props
  const render = () => { cursor = 0; effects = []; const node = panel(props); for (const effect of effects) effect(); return node }
  const reset = () => { for (const cell of cells) cell?.cleanup?.(); cells = [] }
  return { api, render, mount(p) { reset(); panel = p.type; props = p.props; return render() }, reset }
}
function nodes(tree, pred) { if (!tree || typeof tree !== 'object') return []; return [...(pred(tree) ? [tree] : []), ...tree.children.flatMap(node => nodes(node, pred))] }
function one(tree, pred) { const n = nodes(tree, pred); assert.equal(n.length, 1); return n[0] }
const button = (tree, text) => one(tree, n => n.type === 'button' && (n.children[0] === text || n.props.title === text))
const input = (tree, text) => { const l = one(tree, n => n.type === 'label' && n.children[0] === text); return l.props.htmlFor ? one(tree, n => n.props.id === l.props.htmlFor) : l.children[1] }
const change = (node, value) => node.props.onChange({ target: { value } })
const click = (tree, text) => button(tree, text).props.onClick()
const event = () => ({ preventDefault() {}, stopPropagation() {} })
const submit = tree => tree.props.onSubmit(event())
const tick = () => new Promise(ok => setImmediate(ok))
const base = { id: 'id', title: 'Old', body: 'Hello, world! x^{{2}}', fields: [], pinned: false, workspaceId: null, rev: 1, lastUsedAt: 3 }

test('Editor explicitly creates a variable from selection, preserves unrelated braces, scopes and saves its field metadata', async () => {
  const h = harness(); const saved = []
  let tree = h.mount(h.api.Editor({ item: base, workspaceId: 'ws', locale: 'en', onSave: async x => saved.push(x), onCancel: assert.fail }))
  change(input(tree, 'Scope'), 'workspace'); change(input(tree, 'Name'), 'My template'); tree = h.render()
  input(tree, 'Body').props.ref.current = { selectionStart: 7, selectionEnd: 12, focus() {} }
  click(tree, 'Make field'); tree = h.render(); change(input(tree, 'Field name'), 'paper'); tree = h.render(); click(tree, 'Apply'); tree = h.render()
  assert.equal(input(tree, 'Body').props.value, 'Hello, {{paper}}! x^{{2}}')
  change(input(tree, 'Type'), 'file'); tree = h.render(); change(input(tree, 'Default value'), 'Notes/main note.md'); tree = h.render()
  input(tree, 'Body').props.ref.current = { selectionStart: 5, selectionEnd: 16, focus() {} }; click(tree, 'Wrap optional section'); tree = h.render(); submit(tree); await tick()
  assert.equal(saved.length, 1); assert.equal(saved[0].workspaceId, 'ws'); assert.equal(saved[0].title, 'My template'); assert.equal(saved[0].rev, 1)
  assert.deepEqual(saved[0].fields, [{ name: 'paper', type: 'file', required: false, defaultValue: 'Notes/main note.md' }]); assert.equal(saved[0].body, 'Hello{{?paper}}, {{paper}}{{/paper}}! x^{{2}}')
})

test('save rejection leaves staged data and conflict copy retries as a new item without changing old content', async () => {
  const h = harness(); const tries = []
  let tree = h.mount(h.api.Editor({ item: base, workspaceId: null, locale: 'en', onCancel: assert.fail, async onSave(x) { tries.push(x); if (tries.length === 1) throw Object.assign(Error(), { code: 'conflict' }) } }))
  change(input(tree, 'Body'), 'Changed by me'); tree = h.render(); submit(tree); submit(tree); await tick(); tree = h.render()
  assert.equal(tries.length, 1); assert.equal(input(tree, 'Body').props.value, 'Changed by me'); assert.match(one(tree, n => n.props.role === 'alert').children[0], /changed/i)
  click(tree, 'Save as copy'); await tick(); assert.notEqual(tries[1].id, base.id); assert.equal(tries[1].rev, 0); assert.equal(tries[1].lastUsedAt, 0); assert.equal(tries[1].body, 'Changed by me'); assert.equal(tries[1].title, 'Old (copy)'); assert.equal(base.body, 'Hello, world! x^{{2}}')
})

test('Fill validates, omits optional block, inserts only via callback once per submit and does not dismiss stale draft', () => {
  const h = harness(); const sent = []; let cancelled = 0
  const item = { ...base, body: 'Read {{paper}}{{?comment}}: {{comment}}{{/comment}}', fields: [{ name: 'paper', type: 'file', required: true, defaultValue: '' }, { name: 'comment', type: 'text', required: false, defaultValue: '' }] }
  const props = { item, sessionId: 'right', locale: 'en', onInsert(text) { sent.push(text); return false }, onCancel() { cancelled++ } }
  assert.notEqual(h.api.Fill(props).props.key, h.api.Fill({ ...props, sessionId: 'left' }).props.key)
  let tree = h.mount(h.api.Fill(props)); submit(tree); tree = h.render(); assert.equal(sent.length, 0); assert.match(one(tree, n => n.props.role === 'alert').children[0], /paper/)
  change(input(tree, 'paper'), 'New folder/x.md'); tree = h.render(); assert.equal(one(tree, n => n.type === 'pre').children[0], 'Read @"New folder/x.md"'); submit(tree); assert.deepEqual(sent, ['Read @"New folder/x.md"']); assert.equal(cancelled, 0)
  change(input(tree, 'comment'), 'Only {{paper}} in chat.'); tree = h.render(); submit(tree); assert.equal(sent[1], 'Read @"New folder/x.md": Only {{paper}} in chat.')
  tree.props.onKeyDown({ ...event(), key: 'Escape', nativeEvent: { isComposing: true } }); assert.equal(cancelled, 0)
  tree.props.onKeyDown({ ...event(), key: 'Escape' }); assert.equal(cancelled, 1)
})

test('file listing navigates session-relative paths, aborts stale requests, retries failed listings and selects file only', async () => {
  const h = harness(), requests = [], selected = []
  const listFiles = (path, signal) => new Promise((resolve, reject) => requests.push({ path, signal, resolve, reject }))
  const item = { ...base, body: '{{file}}', fields: [{ name: 'file', type: 'file', required: true, defaultValue: '' }] }
  let tree = h.mount(h.api.Fill({ item, sessionId: 'right', listFiles, locale: 'en', onInsert(text) { selected.push(text); return true }, onCancel: assert.fail }))
  click(tree, 'Choose file'); tree = h.render(); const browser = one(tree, n => typeof n.type === 'function')
  // FileList belongs to the same factory. Mount it temporarily on the same
  // hook driver, preserving its closure (including the supplied onSelect).
  let choice; let list = h.mount({ ...browser, props: { ...browser.props, onSelect: value => { choice = value } } }); await tick(); assert.equal(requests[0].path, '')
  requests[0].resolve([{ name: '../x', type: 'file' }, { name: 'A', type: 'directory' }]); await tick(); list = h.render(); assert.equal(nodes(list, n => n.children[0] === '../x').length, 0)
  click(list, 'A/'); list = h.render(); await tick(); assert.equal(requests[1].path, 'A'); assert.equal(requests[0].signal.aborted, true)
  click(list, '↑'); list = h.render(); await tick(); assert.equal(requests[1].signal.aborted, true); requests[1].resolve([{ name: 'stale', type: 'file' }]); requests[2].reject(Error()); await tick(); list = h.render(); assert.equal(nodes(list, n => n.children[0] === 'stale').length, 0)
  click(list, 'Retry'); list = h.render(); await tick(); requests[3].resolve([{ name: 'A', type: 'directory' }]); await tick(); list = h.render(); click(list, 'A/'); list = h.render(); await tick(); requests[4].resolve([{ name: 'note 1.md', type: 'file' }]); await tick(); list = h.render(); click(list, 'note 1.md'); assert.equal(choice, 'A/note 1.md'); assert.equal(selected.length, 0)
  h.reset(); assert.equal(requests[4].signal.aborted, true)
})

test('Desk surfaces: scoped form CSS, quiet disclosures, one editor field at a time and a distinct action footer', () => {
  const h = harness(), names = ['paper', 'note'], item = { ...base, body: '{{paper}} {{note}}', fields: names.map(name => ({ name, type: 'file', required: true, defaultValue: '' })) }
  const edit = h.mount(h.api.Editor({ item, locale: 'zh' }))
  const settings = one(edit, n => n.type === 'details' && n.children[0]?.children[0] === '字段设置'); assert.notEqual(settings.props.open, true)
  const configs = nodes(settings, n => n.props.className === 'pf-config'); assert.equal(configs.length, 2); assert.ok(configs[0].props.name); assert.equal(configs[0].props.name, configs[1].props.name)
  const fill = h.mount(h.api.Fill({ item, sessionId: 'r', locale: 'zh', onInsert: assert.fail, onCancel: assert.fail }))
  for (const name of names) { const node = input(fill, name), group = one(fill, n => n.props.className === 'pf-file-control' && n.children.includes(node)); assert.equal(group.children[1].props['aria-label'], `选择文件 · ${name}`); assert.equal(group.children[1].props.disabled, true); assert.equal(node.props.disabled, undefined) }
  assert.equal(one(fill, n => n.type === 'footer').children.at(-1).props.type, 'submit')
  const css = one(fill, n => n.type === 'style').children[0]; assert.match(css, /\.pf-footer\{position:sticky/); assert.doesNotMatch(css, /kden-prompt-row|kden-prompt-pop|kden-prompt-actions/)
})

test('IME confirmation does not submit, while the following ordinary Enter can insert', () => {
  const h = harness(), sent = []; const tree = h.mount(h.api.Fill({ item: base, sessionId: 'r', onInsert: x => sent.push(x), onCancel: assert.fail }))
  tree.props.onKeyDown({ ...event(), key: 'Enter', nativeEvent: { isComposing: true } }); submit(tree); assert.deepEqual(sent, [])
  tree.props.onKeyUp(); tree.props.onKeyDown({ ...event(), key: 'Enter' }); submit(tree); assert.deepEqual(sent, [base.body])
})
