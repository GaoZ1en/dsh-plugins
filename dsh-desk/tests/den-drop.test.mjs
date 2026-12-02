import assert from 'node:assert/strict'
import test from 'node:test'
import { createDenDropRouter, installDenNativeDropSlot } from '../src/den-safety.mjs'

const tokenType = 'application/x-dsh-file'

function fixture() {
  const modalNodes = []
  const documentListeners = new Map()
  const doc = { querySelectorAll: () => modalNodes.slice(), addEventListener(type, callback) {
    const callbacks = documentListeners.get(type) ?? []
    documentListeners.set(type, [...callbacks, callback])
  } }
  class Element {
    constructor({ parent = null, card = false, desk = false, paneId, session, hidden = false, connected = true, visible = true } = {}) {
      Object.assign(this, { parent, card, desk, paneId, session, hidden, isConnected: connected, visible, ownerDocument: doc, attributes: new Map() })
    }
    matches(query) { return query === '[data-composer-card]' && this.card || query === '.kden' && this.desk
      || query === '[data-den-drop-session]' && this.paneId != null || query === '[data-conversation-session]' && this.session != null }
    closest(query) {
      for (let node = this; node; node = node.parent) {
        if (node.matches(query) || query.includes('[hidden]') && node.hidden) return node
      }
      return null
    }
    getAttribute(name) { return name === 'data-conversation-session' ? this.session ?? null
      : name === 'data-den-drop-session' ? this.paneId ?? null : this.attributes.get(name) ?? null }
    setAttribute(name, value) { this.attributes.set(name, value) }
    removeAttribute(name) { this.attributes.delete(name) }
    checkVisibility() { return this.visible }
    contains(node) { for (; node; node = node.parent) if (node === this) return true; return false }
  }
  const listeners = new Map()
  const root = { Element, document: doc,
    addEventListener(name, listener, options) { assert.deepEqual(options, { capture: true, passive: false }); listeners.set(name, listener) },
    removeEventListener(name, listener, options) { assert.equal(listener, listeners.get(name)); assert.equal(options, true); listeners.delete(name) },
  }
  const desk = new Element({ desk: true })
  const foreign = new Element({ parent: desk }) // Web/file/terminal boards carry no Session drop marker.
  const create = session => {
    const pane = new Element({ parent: desk, paneId: session })
    const header = new Element({ parent: pane })
    const wrapper = new Element({ parent: pane, session }) // Native [data-conversation-content].
    const transcript = new Element({ parent: wrapper })
    const card = new Element({ parent: wrapper, card: true })
    const child = new Element({ parent: card })
    return { pane, header, wrapper, transcript, card, child }
  }
  const left = create('left'), right = create('right')
  const dispatch = (type, target, dataTransfer, options = {}) => {
    const path = []
    for (let node = target; node; node = node.parent) path.push(node)
    const event = {
      type, target, isTrusted: true, dataTransfer, defaultPrevented: false, stopped: false,
      composedPath: () => [...path, doc, root],
      preventDefault() { this.defaultPrevented = true },
      stopImmediatePropagation() { this.stopped = true },
      ...options,
    }
    listeners.get(type)?.(event)
    if (!event.stopped) for (const listener of documentListeners.get(type) ?? []) listener(event)
    return event
  }
  return { root, left, right, foreign, listeners, modalNodes, dispatch }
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

test('external file drag across transcript, header and composer stays on the pointed Session pane', () => {
  const { root, left, right, foreign, dispatch } = fixture()
  const leftBatches = [], rightBatches = [], bubbled = []
  const router = createDenDropRouter()
  router.register(left.card, target(leftBatches))
  router.register(right.card, target(rightBatches))
  const off = router.install(root)
  // Stock document listeners activate even if their embedded renderer is disabled.
  // Deliver the later event phase rather than assuming capture worked from add() counts.
  for (const type of ['dragenter', 'dragover', 'dragleave', 'drop']) {
    root.document.addEventListener(type, e => bubbled.push([e.type, e.target]))
  }
  const hover = batch([]) // Browser protected mode: Files type is visible, file contents are not.
  function over(node) {
    hover.dropEffect = 'none'
    assertBlocked(dispatch('dragover', node, hover))
    assert.equal(hover.dropEffect, 'copy')
  }
  const highlighted = board => board.pane.getAttribute('data-den-file-hover') !== null
  assertBlocked(dispatch('dragenter', left.transcript, hover)); over(left.transcript)
  assert.equal(highlighted(left), true); assert.equal(highlighted(right), false)
  assertBlocked(dispatch('dragleave', left.transcript, hover, { relatedTarget: left.child }))
  assert.equal(highlighted(left), true)
  assertBlocked(dispatch('dragleave', left.child, hover, { relatedTarget: right.header }))
  assertBlocked(dispatch('dragenter', right.header, hover)); over(right.header)
  assert.equal(highlighted(left), false); assert.equal(highlighted(right), true)
  over(right.child); over(right.transcript)
  const file = new File(['actual drop'], 'right.txt')
  assertBlocked(dispatch('drop', right.transcript, batch([file])))
  assert.deepEqual(rightBatches, [[[file], undefined]])
  assert.equal(highlighted(right), false)
  assert.deepEqual(leftBatches, [])
  assert.deepEqual(bubbled, [])
  over(left.header)
  assertBlocked(dispatch('drop', left.header, batch([file])))
  assert.deepEqual(leftBatches, [[[file], undefined]])
  for (const type of ['dragenter', 'dragover', 'dragleave', 'drop']) {
    const transfer = { ...batch([file]), dropEffect: 'link' }
    const event = dispatch(type, foreign, transfer)
    assert.equal(event.stopped, false); assert.equal(event.defaultPrevented, false)
    assert.equal(transfer.dropEffect, 'link')
  }
  assert.deepEqual(bubbled.map(([type, node]) => node === foreign && type), ['dragenter', 'dragover', 'dragleave', 'drop'])
  assert.equal(leftBatches.length, 1); assert.equal(rightBatches.length, 1)
  over(right.transcript); dispatch('dragend', right.transcript, hover)
  assert.equal(highlighted(right), false)
  over(left.transcript); off(); assert.equal(highlighted(left), false)
})

test('pane intake requires exactly one live composer of the same occurrence at drop time', () => {
  const { root, left, right, modalNodes, dispatch } = fixture()
  const accepted = [], sibling = []
  const router = createDenDropRouter()
  router.register(left.card, target(sibling))
  const unregister = router.register(right.card, target(accepted))
  const stop = router.install(root)
  const transfer = batch([new File(['x'], 'x')])
  function refused() {
    transfer.dropEffect = 'copy'
    assertBlocked(dispatch('dragover', right.transcript, transfer))
    assert.equal(transfer.dropEffect, 'none')
    assertBlocked(dispatch('drop', right.header, transfer))
    assert.deepEqual(accepted, []); assert.deepEqual(sibling, [])
  }
  const replacement = new root.Element({ parent: right.wrapper, card: true })
  const unmountSecond = router.register(replacement, target(accepted))
  refused(); unmountSecond()
  right.card.hidden = true; refused(); right.card.hidden = false
  right.card.isConnected = false; refused(); right.card.isConnected = true
  modalNodes.push(left.wrapper); refused(); modalNodes.pop()
  right.card.parent = left.wrapper; refused(); right.card.parent = right.wrapper
  // Previously authorised hover is not a grant after the board is rebound or unmounted.
  transfer.dropEffect = 'none'
  assertBlocked(dispatch('dragover', right.transcript, transfer)); assert.equal(transfer.dropEffect, 'copy')
  right.pane.paneId = 'rebound'; refused(); right.pane.paneId = 'right'
  unregister(); refused()
  const unregisterNew = router.register(replacement, target(accepted))
  unregister() // The old occurrence's cleanup cannot revoke the new one.
  assertBlocked(dispatch('drop', right.transcript, transfer))
  assert.deepEqual(accepted, [[transfer.files, undefined]])
  assert.deepEqual(sibling, [])
  unregisterNew(); stop()
})

test('blocked, hidden, foreign, disconnected, forged and ambiguity cases never fall back to an authorized sibling', () => {
  const { root, left, right, foreign, modalNodes, dispatch } = fixture()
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
  const unrelated = dispatch('drop', foreign, transfer) // A non-Session board on the same desk.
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
  const away = { ...owned, dropEffect: 'none' }
  dispatch('dragover', left.transcript, away)
  assert.notEqual(away.dropEffect, 'copy')
  dispatch('drop', left.header, away)
  assert.deepEqual(reads, []); assert.deepEqual(calls, [])
  blocked.length = 0 // Either ignored or explicitly refused; never consume the token off-card.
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

// Each mounted attachment occurrence has its own hook state, effects and cleanups.
// Re-render explicitly after events; this fixture does not claim to paint native UI.
function attachmentHooks() {
  let current
  const React = {
    Fragment: 'fragment', createElement: (component, props, ...children) => ({ component, props, children }),
    useContext: scope => current.context(scope), useRef: () => ({ current: current.marker() }),
    useState(initial) {
      const row = current, index = row.index++
      if (!(index in row.values)) row.values[index] = initial
      return [row.values[index], next => { row.values[index] = typeof next === 'function' ? next(row.values[index]) : next }]
    },
    useLayoutEffect(commit, deps) {
      const row = current, index = row.index++, previous = row.effects[index]
      if (previous && deps.length === previous.deps.length && deps.every((value, n) => Object.is(value, previous.deps[n]))) return
      previous?.cleanup?.(); row.effects[index] = { deps, cleanup: commit() }
    },
  }
  function occurrence(context, marker) {
    const row = { context, marker, values: [], effects: [], index: 0 }
    return { render(component, props) { current = row; row.index = 0; try { return component(props) } finally { current = undefined } },
      unmount() { for (const effect of row.effects) effect?.cleanup?.(); row.effects.length = 0 } }
  }
  return { React, occurrence }
}

test('native attachment props and exact Den card ownership survive file drop', () => {
  const { native, slots, key, update, listeners, readFileDrag } = slotFixture({ slotsReady: false })
  const { root, right, dispatch } = fixture()
  const router = createDenDropRouter()
  const scope = { value: null }
  let marker = null
  const { React, occurrence } = attachmentHooks()
  const mounted = occurrence(current => { assert.equal(current, scope); return scope.value }, () => marker)
  const uninstall = installDenNativeDropSlot(React, slots, { router, scope })
  assert.equal(slots.entries(key).length, 0)
  update(entries => [...entries, native])
  const wrapper = slots.entriesOfSlot(key)[0]
  assert.notEqual(wrapper, native)
  assert.equal(wrapper.locale, 'conversation')
  assert.equal(wrapper.inject, native.inject)
  const calls = []
  const props = { canAcceptDrop: true, attachments: [], uploads: {}, t: key => key, readFileDrag, onAddFiles: (...args) => calls.push(args) }
  const outside = mounted.render(wrapper.component, props)
  assert.equal(outside.component, native.component)
  assert.deepEqual(outside.props, { ...props, readFileDrag })
  marker = right.child
  scope.value = 'left'
  const mismatched = mounted.render(wrapper.component, props)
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
  mounted.render(wrapper.component, { ...props, canAcceptDrop: false })
  const unavailable = batch([])
  assertBlocked(dispatch('dragover', right.header, unavailable))
  assert.equal(unavailable.dropEffect, 'none')
  assertBlocked(dispatch('drop', right.transcript, batch([file])))
  assert.deepEqual(calls, [])
  mounted.render(wrapper.component, props)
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
  mounted.unmount(); uninstall(); stop()
  assert.equal(listeners.size, 0)
})

test('installed Codex decoration delegates through Den exactly once', () => {
  const { native, codex, slots, key, readFileDrag } = slotFixture({ withCodex: true })
  const { root, right, foreign, dispatch } = fixture()
  const router = createDenDropRouter()
  const scope = {}
  const { React, occurrence } = attachmentHooks()
  const mounted = occurrence(() => 'right', () => right.child)
  const uninstall = installDenNativeDropSlot(React, slots, { router, scope })
  assert.deepEqual(slots.entries(key).map(entry => entry.options.priority ?? 0), [-11, -10, 0])
  const adapter = slots.entriesOfSlot(key)[0]
  const calls = []
  const props = { sessionId: 'right', canAcceptDrop: true, onAddFiles: (...args) => calls.push(args), nativeTranslate: code => code }
  const decorated = mounted.render(adapter.component, props).children[1]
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
  // A genuine foreign enter can activate the native rail's body portal. Returning to the
  // pane must retire that transient child without revoking its native Session callback.
  const hover = batch([])
  assert.equal(dispatch('dragenter', foreign, hover).stopped, false)
  assertBlocked(dispatch('dragenter', right.transcript, hover))
  const reset = mounted.render(adapter.component, props).children[1]
  assert.notEqual(reset.props.key, decorated.props.key)
  assertBlocked(dispatch('dragover', right.child, hover))
  assert.equal(mounted.render(adapter.component, props).children[1].props.key, reset.props.key)
  assertBlocked(dispatch('drop', right.child, batch([file])))
  assert.deepEqual(calls, [[[file], undefined]])
  mounted.unmount(); stop(); uninstall()
  assert.deepEqual(slots.entries(key), [codex, native])
})

test('a lower-priority attachment contribution does not disable exact Desk routing', () => {
  const { native, codex, slots, key, update } = slotFixture({ withCodex: true })
  const other = { component: function OtherAttachments() {}, options: { priority: 7 }, locale: 'conversation' }
  update(entries => [...entries, other])
  const { root, left, right, foreign, dispatch } = fixture()
  const { React, occurrence } = attachmentHooks()
  const leftMount = occurrence(() => 'left', () => left.child)
  const rightMount = occurrence(() => 'right', () => right.child)
  const log = []
  const router = createDenDropRouter()
  const uninstall = installDenNativeDropSlot(React, slots, { router, scope: {}, version: '0.2.2-rc.5' })
  const props = { canAcceptDrop: true, nativeTranslate: x => x }
  const adapter = slots.entriesOfSlot(key)[0]
  function render(mount, onAddFiles) {
    const decorated = mount.render(adapter.component, { ...props, onAddFiles }).children[1]
    assert.equal(decorated.component, codex.component)
    return decorated.component(decorated.props)
  }
  const nativeLeft = render(leftMount, () => log.push('left'))
  const nativeRight = render(rightMount, () => log.push('right'))
  assert.equal(nativeLeft.component, native.component)
  assert.equal(nativeRight.component, native.component)
  const stop = router.install(root)
  const transfer = batch([new File(['example'], 'file.txt')])
  for (const type of ['dragenter', 'dragover', 'dragleave', 'drop']) {
    const unrelated = dispatch(type, foreign, transfer)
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
  leftMount.unmount(); rightMount.unmount()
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
