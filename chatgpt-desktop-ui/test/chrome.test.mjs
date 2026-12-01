import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const source = readFileSync(new URL('../src/client.js', import.meta.url), 'utf8')

test('palette does not add material covers or change interactive tab chrome', () => {
  for (const removed of ['koishi-window-chrome', '[data-dsh-tab-bar]', '[data-slot="sidebar"]', '#root', 'setVibrancy', '::before', '::after', 'backdrop-filter']) assert.ok(!source.includes(removed), removed)
})

test('caption clearance paints only the existing macOS frame using the tab-row token', () => {
  const rule = source.match(/html\[data-platform="darwin"\] div:has\(> \[data-shell-bottom\]\):has\(> \[data-shell-overlay\]\)\{([^}]+)\}/)
  assert.ok(rule, 'scoped existing frame background rule')
  assert.equal(rule[1], 'background:var(--dsw-alias-bg-module-platform)')
  assert.doesNotMatch(rule[1], /position|inset|left|top|width|height|z-index|pointer-events|app-region|padding|content/)
  // Theme reference, not a fixed dark color: no explicit theme switching or DOM node.
  assert.doesNotMatch(rule[1], /#[0-9a-f]|rgba?\(/i)
})

test('message styling keeps its original removable effects', () => {
  assert.ok(source.includes('return () => style.remove()'))
  assert.ok(source.includes('appearance.installPalette(ctx.theme)'))
  assert.ok(source.includes('conversation.chat.reasoning.body'))
  assert.ok(source.includes("name: 'koishi-message-style@0.2.13'"))
  assert.ok(!source.includes('querySelector'))
  assert.ok(!source.includes('document.body'))
})
