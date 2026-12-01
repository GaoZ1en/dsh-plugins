import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { quickOpenKey, quickOpenScrollTop, quickOpenOutside } from '../src/quick-open-view.mjs'

const source = readFileSync(new URL('../src/quick-open-view.mjs', import.meta.url), 'utf8')
const code = source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '')

test('actual keyboard policy handles only plain list navigation, pick and dismiss', () => {
  assert.deepEqual(quickOpenKey({ key: 'ArrowUp' }), { type: 'move', direction: -1 })
  assert.deepEqual(quickOpenKey({ key: 'ArrowDown' }), { type: 'move', direction: 1 })
  assert.deepEqual(quickOpenKey({ key: 'Enter' }), { type: 'pick' })
  assert.deepEqual(quickOpenKey({ key: 'Escape' }), { type: 'close' })
  assert.deepEqual(quickOpenKey({ key: 'ArrowDown', shiftKey: true }), { type: 'move', direction: 1 })
  for (const key of ['Tab', 'Home', 'End', 'ArrowLeft', 'ArrowRight', 'a', ' ']) {
    assert.equal(quickOpenKey({ key }), null)
  }
})

test('composition, keyCode 229, handled keys and platform modifiers never navigate or pick', () => {
  for (const key of ['ArrowUp', 'ArrowDown', 'Enter', 'Escape']) {
    for (const flags of [{ isComposing: true }, { nativeEvent: { isComposing: true } },
      { keyCode: 229 }, { nativeEvent: { keyCode: 229 } }, { ctrlKey: true }, { altKey: true },
      { metaKey: true }, { defaultPrevented: true }]) {
      assert.equal(quickOpenKey({ key, ...flags }), null, key + ': ' + JSON.stringify(flags))
    }
    assert.equal(quickOpenKey({ key }, true), null)
  }
})

test('selection scrolling moves only enough to reveal the row within its own list', () => {
  assert.equal(quickOpenScrollTop(100, 200, 140, 58, 1000), 100, 'visible row does not move')
  assert.equal(quickOpenScrollTop(100, 200, 60, 58, 1000), 60, 'previous row reveals its top')
  assert.equal(quickOpenScrollTop(100, 200, 300, 58, 1000), 158, 'next row reveals its bottom')
  assert.equal(quickOpenScrollTop(100, 200, 100, 200, 1000), 100, 'exact viewport is stable')
  assert.equal(quickOpenScrollTop(100, 200, 150, 300, 1000), 150, 'oversized row aligns top')
  assert.equal(quickOpenScrollTop(0, 200, -10, 58, 1000), 0, 'clamps at content start')
  assert.equal(quickOpenScrollTop(700, 200, 980, 58, 1000), 800, 'clamps at content end')
  assert.equal(quickOpenScrollTop(0, 200, 0, 58, 58), 0, 'short content stays still')
})

test('backdrop hit policy excludes dialog interior and border coordinates', () => {
  const rect = { left: 30, right: 670, top: 120, bottom: 500 }
  for (const point of [[20, 200], [680, 200], [300, 110], [300, 510]]) {
    assert.equal(quickOpenOutside(...point, rect), true)
  }
  for (const point of [[40, 200], [30, 200], [670, 200], [300, 120], [300, 500]]) {
    assert.equal(quickOpenOutside(...point, rect), false)
  }
})

test('build fragment uses only enclosing React and locale-bound slot props', () => {
  assert.match(source, /export function createQuickOpenView\(actions\)/)
  assert.doesNotThrow(() => new Function('React', source.replace(/^export /gm, '') + '\nreturn createQuickOpenView'))
  assert.match(source, /return function QuickOpenView\(\{ useSessions, useWorkspaces, t \}\)/)
  assert.match(source, /useSessions\(\(state\) => state\)/)
  assert.match(source, /useWorkspaces\(\(state\) => state\)/)
  assert.match(source, /useSyncExternalStore\(quickOpen\.subscribe, quickOpen\.getSnapshot\)/)
  assert.match(source, /if \(open\) quickOpen\.refresh\(\)/)
  assert.match(source, /\[open, catalog, workspaces\]/)
  assert.doesNotMatch(code, /^import |\brequire\s*\(/m, 'the build fragment imports no runtime packages')
})

test('native dialog owns modal focus, dismissal and safe synchronous controller actions', () => {
  assert.match(source, /h\('dialog'/)
  assert.match(source, /dialog\.showModal\(\)/)
  assert.match(source, /inputRef\.current\?\.focus\(\{ preventScroll: true \}\)/)
  assert.match(source, /else if \(dialog\.open\) dialog\.close\(\)/)
  assert.match(source, /onCancel: \(event\) => \{ event\.preventDefault\(\); if \(!composing\.current\) quickOpen\.close\(\) \}/)
  assert.match(source, /!event\.currentTarget\.open && quickOpen\.getSnapshot\(\)\.open/)
  assert.match(source, /event\.target === event\.currentTarget/)
  assert.match(source, /backdropDown\.current && outside\(event\)/)
  assert.match(source, /const policy = quickOpenKey\(event, composing\.current\)/)
  assert.match(source, /event\.target !== inputRef\.current && policy\.type !== 'close'/)
  assert.match(source, /quickOpen\.move\(policy\.direction\)/)
  assert.match(source, /if \(selectedIndex >= 0\) quickOpen\.pick\(selectedId\)/)
  assert.match(source, /quickOpen\.select\(item\.id\)/)
  assert.match(source, /onClick: \(\) => quickOpen\.pick\(item\.id\)/)
  assert.doesNotMatch(code, /\bawait\b|openSession\(|createSession\(|document\.|window\.|ReactDOM|scrollIntoView|createPortal|addEventListener/)
})

test('combobox keeps focus while listbox exposes the active option and short live states', () => {
  assert.match(source, /role: 'combobox'/)
  assert.match(source, /'aria-controls': listId/)
  assert.match(source, /'aria-activedescendant': selectedIndex < 0 \? undefined : listId \+ '-' \+ selectedIndex/)
  assert.match(source, /role: 'listbox'/)
  assert.match(source, /role: 'option'/)
  assert.match(source, /'aria-selected': item\.id === selectedId/)
  assert.match(source, /onCompositionStart:/)
  assert.match(source, /onCompositionEnd:/)
  assert.match(source, /list\.scrollTop = next/)
  assert.match(source, /const next = quickOpenScrollTop\(list\.scrollTop, list\.clientHeight/)
  assert.match(source, /role: error \? 'alert' : 'status'/)
  for (const key of ['title', 'search', 'close', 'empty', 'noMatch', 'loading', 'failed', 'current']) {
    assert.ok(source.includes("'quick." + key + "'"), key)
  }
  assert.doesNotMatch(source, /\bplaceholder\b|h\('footer'|h\('h[1-6]'|dangerouslySetInnerHTML/)
})

test('compact responsive styling is scoped, token-only and does not touch system vibrancy', () => {
  const css = source.split('const css = `')[1].split('`')[0]
  assert.match(css, /width: min\(640px, calc\(100vw - 32px\)\)/)
  assert.match(css, /inset: 15vh 0 auto/)
  assert.match(css, /border-radius: 16px/)
  assert.match(css, /font: inherit/)
  assert.match(css, /text-overflow: ellipsis; white-space: nowrap/)
  assert.match(css, /overscroll-behavior: contain/)
  assert.match(css, /\.dsh-tab-quick\[open\] \{ display: flex; flex-direction: column/)
  const tokens = [...css.matchAll(/var\((--[^)]+)\)/g)].map((match) => match[1])
  const allowed = new Set(['bg-overlay', 'bg-layer-1', 'bg-layer-2', 'bg-base', 'border-l1', 'border-l2',
    'label-primary', 'label-secondary', 'label-tertiary', 'brand-primary', 'interactive-bg-hover', 'state-error-primary']
    .map((token) => '--dsw-alias-' + token).concat('--dsw-static-neutral-850'))
  assert.ok(tokens.length > 0)
  for (const token of tokens) assert.ok(allowed.has(token), token)
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|oklch|color)\s*\(|:\s*(?:transparent|black|white)\b/)
  assert.doesNotMatch(css, /backdrop-filter|vibrancy|body\s*\{|:root\s*\{/)
})
