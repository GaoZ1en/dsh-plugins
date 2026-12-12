import assert from 'node:assert/strict'
import test from 'node:test'
import { spawnSync } from 'node:child_process'
import vm from 'node:vm'
import { createDenDropRouter } from '../src/den-safety.mjs'

// Optional installed-host contract test. Read only application code (no profile,
// DOM, user sessions or files). The actual archive requires Electron's fs.
function installedAttachment(t) {
  const { DSH_INSTALL_DIR: dir, DSH_NODE_EXECUTABLE: exe } = process.env
  if (!exe || !dir?.includes('app.asar/')) {
    t.skip('requires an installed Desktop SDK ASAR'); return
  }
  const reader = `const fs=require('node:fs'),path=require('node:path'),dir=process.argv[1];
    const pkg=JSON.parse(fs.readFileSync(path.join(dir,'package.json'),'utf8'));
    if(pkg.name!=='@deepseek-ai/dsh' || pkg.version!=='0.2.2-rc.5') process.exit(77);
    process.stdout.write(fs.readFileSync(path.join(dir,'../dsh-client-ui-attachment/lib/client.js')));`
  const run = spawnSync(exe, ['-e', reader, dir], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, encoding: 'utf8', timeout: 10000 })
  if (run.status === 77) { t.skip('requires the 0.2.2-rc.5 attachment renderer'); return }
  assert.ifError(run.error); assert.equal(run.status, 0, run.stderr)
  // This fixture exercises the stock document-level listener. Some custom
  // builds with the same version use a different, per-card input contract.
  if (run.stdout.includes('getDropCard')) { t.skip('requires the stock rc.5 document-level attachment rail'); return }
  return run.stdout
}

function eventBus() {
  const listeners = new Map()
  return {
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn) },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn) },
    dispatch(event) { for (const fn of [...listeners.get(event.type) ?? []]) { if (event.stopped) break; fn(event) } },
    count(type) { return listeners.get(type)?.size ?? 0 },
  }
}

function dropPage() {
  // Capture at window, then bubble at document, matching the two real listener sites.
  const document = Object.assign(eventBus(), { querySelectorAll: () => [], querySelector: () => ({}) })
  class Element {
    constructor(parent, attrs = {}) { Object.assign(this, { parent, attrs, isConnected: true, ownerDocument: document }) }
    getAttribute(name) { return this.attrs[name] ?? null }
    matches(s) { return s === '.kden' ? this.attrs.class === 'kden' : /^\[[\w-]+\]$/.test(s) && s.slice(1, -1) in this.attrs }
    closest(s) { for (let x = this; x; x = x.parent) if (x.matches(s)) return x; return null }
    contains(node) { for (; node; node = node.parent) if (node === this) return true; return false }
    checkVisibility() { return true }
  }
  const window = Object.assign(eventBus(), { document, Element, innerWidth: 1200, innerHeight: 900 })
  const desk = new Element(null, { class: 'kden' })
  const pane = id => {
    const board = new Element(desk, { 'data-den-drop-session': id })
    const content = new Element(board, { 'data-conversation-content': '', 'data-conversation-session': id })
    return { transcript: new Element(content), card: new Element(content, { 'data-composer-card': '' }) }
  }
  function send(type, target, dataTransfer) {
    const event = { type, target, dataTransfer, isTrusted: true, clientX: 200, clientY: 200,
      composedPath: () => [target], defaultPrevented: false, stopped: false,
      preventDefault() { this.defaultPrevented = true }, stopImmediatePropagation() { this.stopped = true },
    }
    window.dispatch(event); if (!event.stopped) document.dispatch(event)
    return event
  }
  return { document, window, Element, a: pane('A'), b: pane('B'), web: new Element(desk), send }
}

// Mount the shipped ComposerAttachments in a minimal hook harness. It is the
// real component that installs, removes, and resets each document drop handler.
function nativeRails(source, page) {
  let build, Native, rendering
  page.window.__ModuleLoader__ = { load(module) { build = module.factory } }
  const react = {
    useState(initial) {
      const owner = rendering
      // The boolean state is ComposerAttachments' dragActive (preview starts null).
      return [initial, next => { if (typeof initial === 'boolean') owner.active = next }]
    },
    useRef: current => ({ current }), useMemo: fn => fn(), useCallback: fn => fn,
    useEffect(fn) { const off = fn(); if (off) rendering.cleanups.push(off) },
  }
  vm.runInNewContext(source, { window: page.window, document: page.document, Element: page.Element })
  const jsx = { jsx: () => null, jsxs: () => null }
  build(id => id === 'react' ? react : id === 'react/jsx-runtime' ? jsx : {}).apply({ fileDrag: {}, slots: {
    inject(name, f) { if (name === 'conversation.input.attachments') f() },
    register(_, component) { Native = component }, registerFactory() {},
  } })
  assert.equal(typeof Native, 'function')
  return () => {
    const rail = { active: false, cleanups: [] }
    rendering = rail
    Native({ attachments: [], canAcceptDrop: false, onAddFiles: assert.fail, readFileDrag: () => undefined })
    return { get active() { return rail.active }, dispose() { for (const off of rail.cleanups) off() } }
  }
}

test('installed rc.5 attachment listeners with two Desk session panes: no wrong upload or stuck blocked overlay', t => {
  const source = installedAttachment(t); if (!source) return
  const page = dropPage(), router = createDenDropRouter(), calls = []
  const mount = nativeRails(source, page)
  let rails = [mount(), mount()]
  t.after(() => { for (const rail of rails) rail.dispose() })
  // Desk changes the embedded rail key on this signal; model its unmount/mount,
  // leaving the composer registrations intact. No simulated dragend is sent.
  t.after(router.onNativeDragReset(() => { for (const rail of rails) rail.dispose(); rails = [mount(), mount()] }))
  for (const [id, occurrence] of [['A', page.a], ['B', page.b]]) {
    t.after(router.register(occurrence.card, { accepts: () => true, add: files => calls.push([id, ...files]) }))
  }
  t.after(router.install(page.window))
  const file = new File(['synthetic'], 'test.txt')
  const batch = () => ({ types: ['Files'], items: [], files: [file] })
  for (const path of ['A to B', 'outside to B with leave', 'outside to B without leave']) {
    const count = calls.length, transfer = batch(), foreign = path.startsWith('outside'), first = foreign ? page.web : page.a.transcript
    const enter = page.send('dragenter', first, transfer)
    assert.equal(enter.stopped, !foreign, path)
    assert.equal(rails.every(v => v.active === foreign), true, path)
    page.send('dragenter', page.b.transcript, transfer)
    if (!path.endsWith('without leave')) page.send('dragleave', first, transfer)
    page.send('dragover', page.b.transcript, transfer)
    assert.equal(transfer.dropEffect, 'copy', path)
    assert.equal(calls.length, count, 'hover must not upload')
    assert.equal(page.send('drop', page.b.transcript, transfer).stopped, true, path)
    assert.deepEqual(calls.slice(count), [['B', file]], path)
    assert.equal(rails.some(v => v.active), false, path)
    assert.equal(page.document.count('drop'), 2, 'remount leaves precisely one listener per embedded native rail')
  }
  const count = calls.length
  for (const node of [page.web, page.a.transcript]) {
    const text = page.send('drop', node, { types: ['text/plain'], items: [], files: [] })
    assert.equal(text.stopped || text.defaultPrevented, false)
  }
  // A non-session surface remains outside the Desk capture route; document
  // listeners retain their ordinary behavior. No file targets either session.
  assert.equal(page.send('drop', page.web, batch()).stopped, false)
  assert.equal(calls.length, count)
})
