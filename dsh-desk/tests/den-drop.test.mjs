import assert from 'node:assert/strict'
import test from 'node:test'
import { createDenDropRouter, installDenNativeDropSlot } from '../src/den-safety.mjs'

const tokenType = 'application/x-dsh-file'

function fixture() {
  const modalNodes = []
  const doc = { querySelectorAll: () => modalNodes.slice() }
  class Element {
    constructor({ parent = null, card = false, desk = false, session, hidden = false, connected = true, visible = true } = {}) {
      Object.assign(this, { parent, card, desk, session, hidden, isConnected: connected, visible, ownerDocument: doc })
    }
    matches(query) { return query === '[data-composer-card]' && this.card || query === '.kden' && this.desk }
    closest(query) {
      for (let node = this; node; node = node.parent) {
        if (node.matches(query) || query.includes('[hidden]') && node.hidden || query === '[data-conversation-session]' && node.session) return node
      }
      return null
    }
    getAttribute(name) { return name === 'data-conversation-session' ? this.session : null }
    checkVisibility() { return this.visible }
    contains(node) { for (; node; node = node.parent) if (node === this) return true; return false }
  }
  const listeners = new Map()
  const root = { Element, document: doc,
    addEventListener(name, listener, options) { assert.deepEqual(options, { capture: true, passive: false }); listeners.set(name, listener) },
    removeEventListener(name, listener, options) { assert.equal(listener, listeners.get(name)); assert.equal(options, true); listeners.delete(name) },
  }
  const create = session => {
    const wrapper = new Element({ session, desk: true })
    const card = new Element({ parent: wrapper, card: true })
    const child = new Element({ parent: card })
    return { wrapper, card, child }
  }
  const left = create('left'), right = create('right')
  const dispatch = (type, target, dataTransfer, options = {}) => {
    const event = {
      type, isTrusted: true, dataTransfer, defaultPrevented: false, stopped: false,
      composedPath: () => [target],
      preventDefault() { this.defaultPrevented = true },
      stopImmediatePropagation() { this.stopped = true },
      ...options,
    }
    listeners.get(type)?.(event)
    return event
  }
  return { root, left, right, listeners, modalNodes, dispatch }
}

const batch = files => ({ types: ['Files'], files, items: [] })
const target = (log, accepts = () => true) => ({ accepts, add: (...args) => log.push(args) })

function assertBlocked(event) {
  assert.equal(event.defaultPrevented, true)
  assert.equal(event.stopped, true)
}

test('isolates the whole native drag sequence and forwards one unchanged browser batch with directory members', () => {
  const { root, left, right, dispatch, listeners } = fixture()
  const accepted = [], sibling = [], blocked = []
  const router = createDenDropRouter()
  router.register(left.card, target(sibling))
  router.register(right.card, target(accepted))
  const stop = router.install(root, () => blocked.push(true))
  const file = new File(['image'], 'image.png', { type: 'image/png' })
  const folder = new File([], 'folder')
  const transfer = { ...batch([file, folder]), items: [{ kind: 'string' }, { kind: 'file' }, { kind: 'file', webkitGetAsEntry: () => ({ isDirectory: true }) }] }
  for (const name of ['dragenter', 'dragover', 'dragleave', 'drop']) assertBlocked(dispatch(name, right.child, transfer))
  assert.equal(transfer.dropEffect, 'copy')
  assert.equal(sibling.length, 0)
  assert.equal(blocked.length, 0)
  assert.deepEqual(accepted, [[transfer.files, new Set([folder])]])
  assert.equal(accepted[0][0][0], file)
  assert.equal(accepted[0][0][1], folder)
  stop()
  assert.equal(listeners.size, 0)
})

test('blocked, hidden, foreign, disconnected, forged and ambiguity cases never fall back to an authorized sibling', () => {
  const { root, left, right, modalNodes, dispatch } = fixture()
  const log = [], blocked = []
  let enabled = false
  const router = createDenDropRouter()
  router.register(left.card, target(log))
  const unregister = router.register(right.card, target(log, () => enabled))
  router.install(root, () => blocked.push(true))
  const transfer = batch([new File(['x'], 'x')])
  const drop = (node = right.child, options) => assertBlocked(dispatch('drop', node, transfer, options))
  drop()
  const badHover = dispatch('dragover', right.child, transfer)
  assertBlocked(badHover)
  assert.equal(transfer.dropEffect, 'none')
  enabled = true
  drop(right.child, { isTrusted: false })
  drop(right.child, { defaultPrevented: true })
  const unrelated = dispatch('drop', right.wrapper, transfer) // Same board, outside the card.
  assert.equal(unrelated.stopped, false)
  assert.equal(unrelated.defaultPrevented, false)
  right.wrapper.hidden = true; drop(); right.wrapper.hidden = false
  right.card.visible = false; drop(); right.card.visible = true
  right.card.isConnected = false; drop(); right.card.isConnected = true
  modalNodes.push(left.wrapper); drop(); modalNodes.pop()
  const unregisterDuplicate = router.register(right.card, target(log))
  drop(); unregisterDuplicate()
  unregister(); unregister(); drop()
  assert.equal(blocked.length, 9)
  assert.deepEqual(log, [])
  const newTarget = router.register(right.card, target(log))
  unregister() // A stale disposer cannot remove the replacement.
  drop()
  assert.equal(log.length, 1)
  newTarget()
})

test('exact native DSH token is resolved only on the authorized drop and never uses raw fallback', () => {
  const { root, left, right, dispatch } = fixture()
  const genuine = new File(['original'], 'original.webp', { type: 'image/webp' })
  const calls = [], reads = [], blocked = []
  const router = createDenDropRouter({ readFileDrag(transfer) { reads.push(transfer); return transfer.token === 'own' ? genuine : undefined } })
  router.register(left.card, target(calls))
  router.install(root, () => blocked.push(true))
  const owned = { types: [tokenType], token: 'own' }
  const forged = { ...batch([new File(['other'], 'other.txt')]), types: [tokenType, 'Files'], token: 'foreign' }
  assertBlocked(dispatch('dragover', left.child, owned))
  assert.equal(owned.dropEffect, 'copy')
  assert.deepEqual(reads, [])
  assertBlocked(dispatch('drop', right.child, owned))
  assert.deepEqual(reads, [])
  assertBlocked(dispatch('drop', left.child, forged))
  assert.deepEqual(calls, [])
  assertBlocked(dispatch('drop', left.child, owned))
  assert.deepEqual(calls, [[[genuine], undefined]])
  assert.deepEqual(reads, [forged, owned])
  assert.equal(blocked.length, 2)
  const text = dispatch('drop', left.child, { types: ['text/plain'] })
  assert.equal(text.stopped, false)
  assert.equal(text.defaultPrevented, false)
})

test('a native token cannot target a card revoked during payload resolution', () => {
  const { root, left, right, dispatch } = fixture()
  const calls = [], blocked = []
  let unregister
  const router = createDenDropRouter({ readFileDrag() { unregister(); return new File(['original'], 'original.png') } })
  router.register(left.card, target(calls))
  unregister = router.register(right.card, target(calls))
  router.install(root, () => blocked.push(true))
  assertBlocked(dispatch('drop', right.child, { types: [tokenType] }))
  assert.deepEqual(calls, [])
  assert.equal(blocked.length, 1)
})

test('native intake error is isolated and cannot upload again through another listener', () => {
  const { root, left, right, dispatch } = fixture()
  const accepted = [], blocked = []
  const router = createDenDropRouter()
  router.register(left.card, target(accepted))
  router.register(right.card, { accepts: () => true, add() { throw Error('refused') } })
  router.install(root, () => blocked.push(true))
  assertBlocked(dispatch('drop', right.child, batch([new File(['x'], 'x')])))
  assert.equal(blocked.length, 1)
  assert.deepEqual(accepted, [])
})

function slotFixture({ slotsReady = true, withCodex = false } = {}) {
  const key = 'conversation.input.attachments'
  const readFileDrag = () => undefined
  const installDocumentDropEvents = () => undefined
  function ComposerAttachments({ canAcceptDrop, onAddFiles, dragDepth, setDragActive, readFileDrag }) {
    return installDocumentDropEvents(canAcceptDrop, onAddFiles, dragDepth, setDragActive, readFileDrag)
  }
  const native = { component: ComposerAttachments, options: {}, registrant: 'WC', locale: 'conversation', inject: () => ({ readFileDrag }) }
  const nativeComposerProps = (entry, props, nativeTranslate) => ({ ...props, ...entry.inject(props.sessionId), t: nativeTranslate })
  function ComposerImagePreviews(props) {
    const { nativeTranslate } = props
    const entry = entries.find(entry => entry.locale === 'conversation')
    return { component: entry.component, props: nativeComposerProps(entry, props, nativeTranslate) }
  }
  const codex = { component: ComposerImagePreviews, options: { priority: -10 }, registrant: 'WC', inject: () => ({ nativeTranslate: key => key }) }
  let entries = slotsReady ? withCodex ? [codex, native] : [native] : []
  const sorted = values => values.slice().sort((a, b) => (a.options.priority ?? 0) - (b.options.priority ?? 0))
  const listeners = new Set()
  const registerLog = []
  const slots = {
    inject(name, mount) { assert.equal(name, key); return mount() },
    entries(name) { assert.equal(name, key); return entries },
    entriesOfSlot(name) { assert.equal(name, key); return entries.slice().sort((a, b) => (a.options.priority ?? 0) - (b.options.priority ?? 0)).slice(0, 1) },
    subscribe(name, fn) { assert.equal(name, key); listeners.add(fn); return () => listeners.delete(fn) },
    register(options, component) {
      assert.equal(options.name, key)
      registerLog.push(options)
      const { locale, inject, priority } = options
      const row = { options: { priority }, component, locale, inject }
      entries = sorted([...entries, row])
      return () => { entries = entries.filter(item => item !== row) }
    },
  }
  function update(transform) { entries = sorted(transform(entries)); for (const listener of [...listeners]) listener() }
  return { slots, key, native, codex, readFileDrag, listeners, registerLog, update }
}

for (const version of ['0.2.2-rc.3', '0.2.2-rc.5']) test(`${version}: native attachment props and exact Den card ownership survive file drop`, () => {
  const { native, slots, key, update, listeners, readFileDrag } = slotFixture({ slotsReady: false })
  const { root, right, dispatch } = fixture()
  const router = createDenDropRouter()
  const scope = { value: null }
  let cleanup
  let marker = null
  const React = {
    Fragment: 'fragment', createElement: (component, props, ...children) => ({ component, props, children }),
    useContext(current) { assert.equal(current, scope); return scope.value },
    useRef: () => ({ current: marker }),
    useLayoutEffect(commit) { cleanup?.(); cleanup = commit() },
  }
  const uninstall = installDenNativeDropSlot(React, slots, { router, scope, version })
  assert.equal(slots.entries(key).length, 0)
  update(entries => [...entries, native])
  const wrapper = slots.entriesOfSlot(key)[0]
  assert.notEqual(wrapper, native)
  assert.equal(wrapper.locale, 'conversation')
  assert.equal(wrapper.inject, native.inject)
  const calls = []
  const props = { canAcceptDrop: true, attachments: [], uploads: {}, t: key => key, readFileDrag, onAddFiles: (...args) => calls.push(args) }
  const outside = wrapper.component(props)
  assert.equal(outside.component, native.component)
  assert.deepEqual(outside.props, { ...props, readFileDrag })
  marker = right.child
  scope.value = 'left'
  const mismatched = wrapper.component(props)
  assert.equal(mismatched.children[1].component, native.component)
  assert.equal(mismatched.children[1].props.canAcceptDrop, false)
  assert.equal(mismatched.children[1].props.readFileDrag, readFileDrag)
  mismatched.children[1].props.onAddFiles([new File(['x'], 'not-for-this-session')])
  assert.deepEqual(calls, [])
  const stop = router.install(root)
  const file = new File(['body'], 'native.txt')
  assertBlocked(dispatch('drop', right.child, batch([file])))
  assert.deepEqual(calls, [])
  scope.value = 'right'
  wrapper.component(props)
  const hover = batch([])
  assertBlocked(dispatch('dragover', right.child, hover))
  assert.equal(hover.dropEffect, 'copy')
  assertBlocked(dispatch('drop', right.child, batch([file])))
  assert.deepEqual(calls, [[[file], undefined]])
  // A competing slot occupant takes precedence over our adapter even before React's next commit.
  const competing = { component() {}, options: { priority: -50 }, children: { child: { kind: 'single' } } }
  update(entries => [...entries, competing])
  assert.equal(slots.entriesOfSlot(key)[0], competing)
  assert.ok(!slots.entries(key).includes(wrapper))
  assertBlocked(dispatch('drop', right.child, batch([file])))
  assert.equal(calls.length, 1)
  uninstall(); stop(); cleanup?.()
  assert.equal(listeners.size, 0)
})

for (const version of ['0.2.2-rc.3', '0.2.2-rc.5']) test(`${version}: installed Codex decoration delegates through Den exactly once`, () => {
  const { native, codex, slots, key, readFileDrag } = slotFixture({ withCodex: true })
  const { root, right, dispatch } = fixture()
  const router = createDenDropRouter()
  const scope = {}
  let cleanup
  const React = {
    Fragment: 'fragment', createElement: (component, props, ...children) => ({ component, props, children }),
    useContext: () => 'right', useRef: () => ({ current: right.child }),
    useLayoutEffect(commit) { cleanup = commit() },
  }
  const uninstall = installDenNativeDropSlot(React, slots, { router, scope, version })
  assert.deepEqual(slots.entries(key).map(entry => entry.options.priority ?? 0), [-11, -10, 0])
  const adapter = slots.entriesOfSlot(key)[0]
  const calls = []
  const props = { sessionId: 'right', canAcceptDrop: true, onAddFiles: (...args) => calls.push(args), nativeTranslate: code => code }
  const decorated = adapter.component(props).children[1]
  assert.equal(decorated.component, codex.component)
  const nativeNode = decorated.component(decorated.props)
  assert.equal(nativeNode.component, native.component)
  assert.equal(nativeNode.props.canAcceptDrop, false)
  assert.equal(nativeNode.props.t, props.nativeTranslate)
  assert.equal(nativeNode.props.readFileDrag, readFileDrag)
  nativeNode.props.onAddFiles([new File(['foreign'], 'no.txt')])
  assert.deepEqual(calls, [])
  const stop = router.install(root)
  const file = new File(['data'], 'x.txt')
  assertBlocked(dispatch('drop', right.child, batch([file])))
  assert.deepEqual(calls, [[[file], undefined]])
  cleanup?.(); stop(); uninstall()
  assert.deepEqual(slots.entries(key), [codex, native])
})

test('a lower-priority attachment contribution does not disable exact Desk routing', () => {
  const { native, codex, slots, key, update } = slotFixture({ withCodex: true })
  const other = { component: function OtherAttachments() {}, options: { priority: 7 }, locale: 'conversation' }
  update(entries => [...entries, other])
  const { root, left, right, dispatch } = fixture()
  let marker = left.child, sessionId = 'left'
  const cleanups = []
  const React = {
    Fragment: 'fragment', createElement: (component, props, ...children) => ({ component, props, children }),
    useContext: () => sessionId, useRef: () => ({ current: marker }),
    useLayoutEffect(commit) { cleanups.push(commit()) },
  }
  const log = []
  const router = createDenDropRouter()
  const uninstall = installDenNativeDropSlot(React, slots, { router, scope: {}, version: '0.2.2-rc.5' })
  const props = { canAcceptDrop: true, nativeTranslate: x => x }
  const adapter = slots.entriesOfSlot(key)[0]
  function render(onAddFiles) {
    const decorated = adapter.component({ ...props, onAddFiles }).children[1]
    assert.equal(decorated.component, codex.component)
    return decorated.component(decorated.props)
  }
  const nativeLeft = render(() => log.push('left'))
  marker = right.child; sessionId = 'right'
  const nativeRight = render(() => log.push('right'))
  assert.equal(nativeLeft.component, native.component)
  assert.equal(nativeRight.component, native.component)
  const stop = router.install(root)
  const transfer = batch([new File(['example'], 'file.txt')])
  right.wrapper.desk = true
  for (const type of ['dragenter', 'dragover', 'dragleave', 'drop']) {
    const unrelated = dispatch(type, right.wrapper, transfer)
    assert.equal(unrelated.stopped, false)
    assert.equal(unrelated.defaultPrevented, false)
  }
  // Even if the stock document handlers see an unrelated drop, Desk's
  // embedded attachment rails cannot deliver it to either Session.
  for (const renderer of [nativeLeft, nativeRight]) {
    assert.equal(renderer.props.canAcceptDrop, false)
    renderer.props.onAddFiles(transfer.files)
  }
  assert.deepEqual(log, [])
  assertBlocked(dispatch('drop', right.child, transfer))
  assert.deepEqual(log, ['right'])
  cleanups.forEach(cleanup => cleanup())
  uninstall(); stop()
  assert.deepEqual(slots.entries(key), [codex, native, other])
})

test('slot delegation uses structural capabilities, not renderer names, priority, or release strings', () => {
  const { native, slots, key, update } = slotFixture()
  const foreign = { ...native, component: function ForeignAttachments() {}, options: { priority: -43 } }
  update(() => [foreign])
  const off = installDenNativeDropSlot({}, slots, { router: {}, scope: {} })
  assert.deepEqual(slots.entries(key).map(entry => entry.options.priority), [-44, -43])
  off()
  assert.equal(slots.entriesOfSlot(key)[0], foreign)
  const stateful = { ...foreign, store() {} }
  update(() => [stateful])
  installDenNativeDropSlot({}, slots, { router: {}, scope: {} })()
  assert.deepEqual(slots.entries(key), [stateful])
})
