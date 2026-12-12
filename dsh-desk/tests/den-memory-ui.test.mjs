import assert from 'node:assert/strict'
import test from 'node:test'
import { createComponentHarness, nodes } from './support/dialog-component.mjs'
import { createMemoryUI, MEMORY_TEXT } from '../src/memory-ui/index.mjs'

const t = key => MEMORY_TEXT.zh[key]
const text = item => typeof item === 'string' ? item : item?.type === 'style' ? '' : item?.children.map(text).join('') ?? ''
const find = (ui, type, test = () => true) => nodes(ui.tree, node => node.type === type && test(node))[0]
const button = (ui, label) => find(ui, 'button', node => text(node) === label)
const field = (ui, label) => nodes(ui.tree, node => node.props['aria-label'] === label)[0]
const change = (ui, node, value) => { node.props.onChange({ target: { value } }); ui.render() }
const click = (ui, label) => {
  const node = button(ui, label)
  assert.ok(node, `Expected button ${label}`); assert.ok(!node.props.disabled, `${label} disabled`)
  node.props.onClick(); ui.render()
}
const submit = ui => { find(ui, 'form').props.onSubmit({ preventDefault() {} }); ui.render() }
const flush = async ui => { await new Promise(resolve => setImmediate(resolve)); ui.render() }
const deferred = () => {
  let resolve, reject
  const promise = new Promise((ok, fail) => { resolve = ok; reject = fail })
  return { promise, resolve, reject }
}
function fixture(testContext, component, handle, props = {}) {
  const { React, mount } = createComponentHarness()
  const calls = [], listeners = new Set()
  const memory = {
    request(input, signal) { calls.push({ input, signal }); return handle(input) },
    subscribe(fn, query) {
      assert.ok(['settings', 'list', 'mode'].includes(query.action))
      listeners.add(fn); return () => listeners.delete(fn)
    },
  }
  const ui = mount(createMemoryUI(React, { memory })[component], { t, ...props })
  testContext.after(() => ui.unmount())
  return { ui, calls, listeners, invalidate() { for (const fn of listeners) fn() } }
}
const projects = [{ projectId: 'a', label: '/work/CPS' }, { projectId: 'b', label: '/work/QG' }]
const settings = { defaultMode: 'project', projects }
const record = {
  id: 'x/a', revision: 'r/0', scope: 'personal', text: 'Boundary term', kind: 'conclusion', verified: true,
  createdAt: 1, updatedAt: 2, source: { sessionId: 'prior', seq: 0, quote: 'Using fixed endpoints' },
}
const note = { ...record, id: 'b', kind: 'note', text: 'Notebook', verified: false, source: null }
const open = (ui, title = record.text) => {
  find(ui, 'button', node => node.props['aria-expanded'] === false && text(node).includes(title)).props.onClick()
  ui.render()
}

test('localized native switch shows the host mode only after acknowledgment and sends the old value', async ctx => {
  assert.deepEqual(Object.keys(MEMORY_TEXT.zh).sort(), Object.keys(MEMORY_TEXT.en).sort())
  const write = deferred()
  const { ui, calls } = fixture(ctx, 'MemorySwitch', input => input.action === 'mode'
    ? { mode: 'read', locked: false } : write.promise, { sessionId: 'test' })
  assert.equal(find(ui, 'select').props.value, '')
  await flush(ui)
  const select = field(ui, '会话记忆')
  assert.equal(select.props.value, 'read')
  assert.deepEqual(nodes(ui.tree, n => n.type === 'option').map(text), ['记忆开启', '仅项目', '只读记忆', '无记忆'])
  change(ui, select, 'off')
  assert.deepEqual(calls[1].input, { action: 'setMode', mode: 'off', sessionId: 'test', expected: 'read' })
  assert.equal(find(ui, 'select').props.value, '')
  assert.equal(find(ui, 'select').props.disabled, true)
  change(ui, select, 'project')
  assert.equal(calls.length, 2)
  write.resolve({ mode: 'off', locked: false }); await flush(ui)
  assert.equal(find(ui, 'select').props.value, 'off')
})

test('new session never flashes the prior mode; disposal and invalidation reject stale results', async ctx => {
  const old = deferred()
  let response = { mode: 'on', locked: false }
  const { ui, calls, listeners, invalidate } = fixture(ctx, 'MemorySwitch', () => response, { sessionId: 'a' })
  await flush(ui)
  response = old.promise; invalidate()
  response = { mode: 'project', locked: true }
  ui.render({ t, sessionId: 'b' })
  assert.equal(find(ui, 'select').props.value, '')
  assert.ok(calls[1].signal.aborted)
  await flush(ui); old.resolve({ mode: 'on', locked: false }); await flush(ui)
  assert.equal(find(ui, 'select').props.value, 'project')
  assert.match(find(ui, 'select').props.title, /锁定/)
  change(ui, find(ui, 'select'), 'on'); assert.equal(calls.length, 3)
  assert.equal(listeners.size, 1)
  ui.render({ t, sessionId: null }); assert.equal(listeners.size, 0)
  assert.equal(ui.tree, null)
})

test('switch has a localized retry after unknown response, failed write or non-matching mode', async ctx => {
  let result = null
  const { ui, calls } = fixture(ctx, 'MemorySwitch', () => result, { sessionId: 'x', t: key => MEMORY_TEXT.en[key] })
  await flush(ui)
  assert.match(button(ui, 'Memory · Refresh').props.title, /unavailable/)
  result = { mode: 'on', locked: false }
  click(ui, 'Memory · Refresh'); await flush(ui)
  change(ui, find(ui, 'select'), 'off'); await flush(ui)
  assert.equal(find(ui, 'select'), undefined)
  assert.match(button(ui, 'Memory · Refresh').props.title, /changed elsewhere/)
  click(ui, 'Memory · Refresh'); await flush(ui)
  result = Promise.reject(Error('denied')); change(ui, find(ui, 'select'), 'off'); await flush(ui)
  assert.match(button(ui, 'Memory · Refresh').props.title, /denied/)
  assert.equal(calls.at(-1).input.expected, 'on')
})

test('failed switch write survives trailing invalidations until an explicit refresh', async ctx => {
  const { ui, invalidate } = fixture(ctx, 'MemorySwitch', input => {
    if (input.action === 'setMode') throw Error('conflict')
    return { mode: 'on', locked: false }
  }, { sessionId: 'x' })
  await flush(ui)
  change(ui, find(ui, 'select'), 'off'); await flush(ui)
  invalidate(); await flush(ui)
  assert.match(button(ui, '记忆 · 刷新').props.title, /已在别处更改/)
  click(ui, '记忆 · 刷新'); await flush(ui)
  assert.equal(find(ui, 'select').props.value, 'on')
})

test('single project resolves after loading without rendering a false empty state', async ctx => {
  const first = deferred()
  const { ui, calls } = fixture(ctx, 'MemorySettings', input => input.action === 'settings' ? first.promise : { records: [] })
  click(ui, '项目'); assert.doesNotMatch(text(ui.tree), /暂无项目|暂无记忆/)
  first.resolve({ defaultMode: 'off', projects: projects.slice(1) }); await flush(ui); await flush(ui)
  assert.equal(field(ui, '项目目录').props.value, 'b')
  assert.deepEqual(calls.at(-1).input, { action: 'list', scope: 'project', projectId: 'b' })
})

test('duplicates use normalized Unicode, collapsed whitespace and same category', async ctx => {
  const { ui, calls } = fixture(ctx, 'MemorySettings', input => input.action === 'settings' ? settings
    : { records: [{ ...record, text: 'Café result' }] })
  await flush(ui); click(ui, '添加记忆'); change(ui, field(ui, '类别'), 'conclusion')
  change(ui, field(ui, '正文'), '  Cafe\u0301 \n result ')
  assert.match(text(ui.tree), /该类别已有相同记忆/)
  assert.equal(button(ui, '保存').props.disabled, true)
  submit(ui); assert.equal(calls.length, 2)
  change(ui, field(ui, '类别'), 'note'); assert.equal(button(ui, '保存').props.disabled, false)
})

test('default mode uses compare-and-set, while multiple projects require an explicit choice', async ctx => {
  const pending = deferred()
  const { ui, calls } = fixture(ctx, 'MemorySettings', input => {
    if (input.action === 'settings') return settings
    if (input.action === 'setDefault') return pending.promise
    return { records: input.scope === 'personal' ? [record] : [note] }
  })
  await flush(ui)
  assert.deepEqual(calls.map(c => c.input), [{ action: 'settings' }, { action: 'list', scope: 'personal' }])
  change(ui, field(ui, '新会话默认模式'), 'off')
  assert.equal(field(ui, '新会话默认模式').props.value, '')
  assert.deepEqual(calls.at(-1).input, { action: 'setDefault', mode: 'off', expected: 'project' })
  pending.resolve({ ...settings, defaultMode: 'off' }); await flush(ui)
  assert.equal(field(ui, '新会话默认模式').props.value, 'off')
  click(ui, '项目'); assert.doesNotMatch(text(ui.tree), /Boundary term/)
  await flush(ui)
  assert.equal(field(ui, '项目目录').props.value, '')
  assert.equal(calls.length, 3)
  assert.match(text(ui.tree), /QG · \/work\/QG/)
  change(ui, field(ui, '项目目录'), 'b'); await flush(ui)
  assert.deepEqual(calls.at(-1).input, { action: 'list', scope: 'project', projectId: 'b' })
  click(ui, '添加记忆'); change(ui, field(ui, '类别'), 'question'); change(ui, field(ui, '正文'), 'why?')
  assert.equal(button(ui, '个人').props.disabled, true); assert.equal(field(ui, '项目目录').props.disabled, true)
  submit(ui); await flush(ui)
  assert.deepEqual(calls.at(-1).input, { action: 'add', scope: 'project', projectId: 'b', kind: 'question', text: 'why?', verified: false })
})

test('no project fallback, no project reads without a session, project disappearance preserves the draft', async ctx => {
  let available = []
  const { ui, calls, invalidate } = fixture(ctx, 'MemorySettings', input => input.action === 'settings'
    ? { defaultMode: 'off', projects: available } : { records: [] })
  await flush(ui); click(ui, '项目'); await flush(ui)
  assert.match(text(ui.tree), /暂无项目/); assert.equal(calls.length, 2)
  available = projects.slice(0, 1); invalidate(); await flush(ui); await flush(ui)
  assert.equal(field(ui, '项目目录').props.value, 'a')
  click(ui, '添加记忆'); change(ui, field(ui, '正文'), 'local draft')
  available = projects.slice(1); invalidate(); await flush(ui)
  assert.match(text(ui.tree), /原项目不可用/)
  assert.equal(field(ui, '正文').props.value, 'local draft')
  assert.equal(button(ui, '保存').props.disabled, true)
  submit(ui); assert.ok(!calls.some(c => c.input.action === 'add' || c.input.projectId === 'b'))
})

test('searches sources and text, filters by kind, toggles verification on the same revision', async ctx => {
  const { ui, calls } = fixture(ctx, 'MemorySettings', input => input.action === 'settings' ? settings
    : { records: [{ ...record, verified: input.verified ?? false }, note] })
  await flush(ui)
  change(ui, field(ui, '检索'), ' ENDpoints ')
  assert.doesNotMatch(text(ui.tree), /Notebook/)
  change(ui, field(ui, '类别'), 'note'); assert.match(text(ui.tree), /无匹配记忆/)
  change(ui, field(ui, '检索'), 'book'); open(ui, note.text)
  assert.match(text(ui.tree), /手动添加/); assert.equal(button(ui, '标为已验证'), undefined)
  change(ui, field(ui, '检索'), ''); change(ui, field(ui, '类别'), 'conclusion'); open(ui)
  assert.match(text(ui.tree), /prior #0.*Using fixed endpoints/)
  click(ui, '标为已验证'); await flush(ui)
  assert.deepEqual(calls.at(-1).input, { action: 'update', scope: 'personal', id: 'x/a', revision: 'r/0',
    text: record.text, kind: 'conclusion', verified: true })
  click(ui, '撤销验证'); assert.equal(calls.at(-1).input.verified, false)
})

test('verified edits become candidates; invalid and unchanged drafts never submit, including with shortcuts', async ctx => {
  const { ui, calls } = fixture(ctx, 'MemorySettings', input => input.action === 'settings' ? settings : { records: [record] })
  await flush(ui); open(ui); click(ui, '编辑')
  assert.equal(button(ui, '保存').props.disabled, true)
  for (const value of ['  ', 'a'.repeat(2001)]) {
    change(ui, field(ui, '正文'), value); submit(ui)
    assert.equal(button(ui, '保存').props.disabled, true)
  }
  assert.equal(calls.length, 2)
  change(ui, field(ui, '正文'), 'new')
  assert.match(text(ui.tree), /保存后将撤销验证/)
  change(ui, field(ui, '类别'), 'definition')
  const key = { key: 'Enter', ctrlKey: true, preventDefault() {}, stopPropagation() {} }
  ui.tree.props.onKeyDown({ ...key, isComposing: true }); assert.equal(calls.length, 2)
  ui.tree.props.onKeyDown(key); await flush(ui)
  assert.deepEqual(calls.at(-1).input, { action: 'update', scope: 'personal', id: record.id, revision: record.revision,
    text: 'new', kind: 'definition', verified: false })
})

test('reactivation keeps a stale editable draft; cancel and Escape require an explicit discard', async ctx => {
  let rev = 0
  const { ui, listeners, calls } = fixture(ctx, 'MemorySettings', input => input.action === 'settings' ? settings
    : { records: [{ ...record, revision: String(rev) }] })
  await flush(ui); open(ui); click(ui, '编辑'); change(ui, field(ui, '正文'), 'my draft')
  ui.render({ t, active: false }); assert.equal(listeners.size, 0)
  rev++; ui.render({ t, active: true }); await flush(ui)
  assert.equal(field(ui, '正文').props.value, 'my draft'); assert.match(text(ui.tree), /已在别处更改/)
  submit(ui); assert.equal(calls.length, 4)
  ui.tree.props.onKeyDown({ key: 'Escape', preventDefault() {}, stopPropagation() {} }); ui.render()
  click(ui, '继续编辑'); assert.equal(field(ui, '正文').props.value, 'my draft')
  click(ui, '取消'); click(ui, '放弃修改'); assert.equal(field(ui, '正文'), undefined)
})

test('delete needs explicit confirmation and never targets a record revised during the prompt', async ctx => {
  let entries = [record]
  const { ui, calls, invalidate } = fixture(ctx, 'MemorySettings', input => {
    if (input.action === 'settings') return settings
    if (input.action === 'remove') entries = []
    return { records: entries }
  })
  await flush(ui); open(ui); click(ui, '删除')
  assert.equal(calls.length, 2); assert.ok(button(ui, '确认删除'))
  entries = [{ ...record, revision: 'r+1' }]; invalidate(); await flush(ui)
  assert.equal(button(ui, '确认删除').props.disabled, true)
  click(ui, '取消'); click(ui, '删除'); click(ui, '确认删除'); await flush(ui)
  assert.deepEqual(calls.at(-1).input, { action: 'remove', scope: 'personal', id: 'x/a', revision: 'r+1' })
  assert.match(text(ui.tree), /记忆已删除.*暂无记忆/)
})

test('failed writes keep text, never leak internal errors, and invalidation during a write refreshes after commit', async ctx => {
  const pending = deferred()
  let attempt = 0
  const { ui, calls, invalidate } = fixture(ctx, 'MemorySettings', input => {
    if (input.action === 'settings') return settings
    if (input.action === 'list') return { records: attempt === 2 ? [note] : [] }
    if (++attempt === 1) throw Error('sensitive filesystem path')
    return pending.promise
  })
  await flush(ui); click(ui, '添加记忆'); change(ui, field(ui, '正文'), 'my draft'); submit(ui); await flush(ui)
  assert.doesNotMatch(text(ui.tree), /sensitive/); assert.match(text(ui.tree), /记忆不可用/)
  assert.equal(field(ui, '正文').props.value, 'my draft')
  submit(ui); invalidate(); await flush(ui)
  assert.equal(calls.filter(c => c.input.action === 'list').length, 1)
  pending.resolve({ records: [] }); await flush(ui)
  assert.equal(calls.filter(c => c.input.action === 'list').length, 2)
  assert.match(text(ui.tree), /Notebook/)
})
