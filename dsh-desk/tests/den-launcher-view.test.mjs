import test from 'node:test'
import assert from 'node:assert/strict'
import { createDenLauncherView, denLauncherKey, denLauncherStep } from '../src/den-launcher-view.mjs'
import { createDenActions, createDenSignal, denActive } from '../src/den-controller.mjs'
import { createDenState } from '../src/den-state.mjs'
import { createWebWorkspace, normalizeWebUrl } from '../src/core.mjs'
import { createComponentHarness, nodes } from './support/dialog-component.mjs'

test('launcher navigation yields to IME, modifier chords, and repeated confirmation', () => {
  assert.equal(denLauncherKey({ key: 'Enter' }), 'pick')
  assert.equal(denLauncherKey({ key: 'Enter', repeat: true }), null)
  assert.equal(denLauncherKey({ key: 'ArrowDown', repeat: true }), 1)
  assert.equal(denLauncherKey({ key: 'ArrowUp' }), -1)
  assert.equal(denLauncherKey({ key: 'Enter', nativeEvent: { isComposing: true } }), null)
  assert.equal(denLauncherKey({ key: 'Enter', keyCode: 229 }), null)
  assert.equal(denLauncherKey({ key: 'ArrowUp', metaKey: true }), null)
})

test('launcher arrow selection wraps within the enabled result list', () => {
  const ids = ['one', 'three']
  assert.equal(denLauncherStep(ids, 'one', 1), 'three')
  assert.equal(denLauncherStep(ids, 'three', 1), 'one')
  assert.equal(denLauncherStep(ids, 'one', -1), 'three')
  assert.equal(denLauncherStep(ids, 'disabled', 1), 'one')
  assert.equal(denLauncherStep([], null, 1), null)
})

test('the web entry searches directly into the requested board; the general launcher still opens Home', async t => {
  const saved = new Map(), storage = { getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) }
  let serial = 0
  const store = createDenState({ storage, mint: () => `launcher-${++serial}`, validateUrl: normalizeWebUrl })
  const workspace = createWebWorkspace({ storage })
  const sessionList = createDenSignal({ phase: 'ready', ids: [], byId: {} })
  const workspaceList = createDenSignal({ phase: 'ready', items: [], archivedSessionIds: [] })
  const actions = createDenActions({ store, storage, workspace, sessionList, workspaceList,
    layout: { panelInfo: createDenSignal({ activePanelId: null }) } })
  t.after(async () => { actions.dispose(); await workspace.dispose() })
  const { React, mount } = createComponentHarness()
  const Launcher = createDenLauncherView(React, { actions, sessionList, workspaceList, workspaceOrder: createDenSignal({ ids: [] }),
    resolveWeb: workspace.inputUrl, focusFence: {} })
  function open() {
    const dialog = { showModal() {}, close() {} }
    const instance = mount(Launcher, { state: store.getSnapshot(), detail: actions.modal.getSnapshot(), t: key => key },
      tree => { tree.props.ref.current = dialog })
    t.after(() => instance.unmount())
    return instance
  }
  function search(view, value) {
    nodes(view.tree, node => node.props.role === 'combobox')[0].props.onChange({ target: { value } })
    return nodes(view.render(), node => node.props.row)
  }
  const query = 'quantum gravity'
  const target = actions.openWeb('example.org'), other = actions.openWeb('example.net')
  assert.notEqual(target, other)
  assert.ok(actions.openWebEntry(target))
  const web = open()
  assert.equal(web.tree.props['aria-label'], 'launcherOpenWeb')
  assert.deepEqual(nodes(web.tree, node => node.type === 'label')[0].children, ['address'])
  assert.deepEqual(nodes(web.tree, node => node.props.row), [])
  const [option] = search(web, query)
  assert.equal(option.props.row.detail, query)
  assert.equal(option.props.row.title, 'launcherOpenWebHere')
  const button = option.type(option.props)
  assert.equal(button.props.disabled, false)
  button.props.onClick()
  const { board, desk } = denActive(store.getSnapshot())
  assert.equal(board.id, target)
  assert.deepEqual(board.sheets.map(sheet => sheet.url), ['https://example.org/', workspace.inputUrl(query)])
  assert.equal(desk.boards.find(item => item.id === other).sheets.length, 1)
  assert.equal(actions.modal.getSnapshot(), null)

  actions.openLauncher()
  const home = open()
  assert.deepEqual(nodes(home.tree, node => node.type === 'label')[0].children, ['launcherFind'])
  assert.ok(nodes(home.tree, node => node.props.row?.id === 'action:web').length)
  assert.deepEqual(search(home, query), [])
})
