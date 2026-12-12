import test from 'node:test'
import assert from 'node:assert/strict'
import { PALETTE_SOURCE, COLOR_OVERRIDES, installPalette } from '../src/appearance/palette.mjs'
import { FRAME_STYLE } from '../src/appearance/chrome.mjs'
import { REASONING_STYLE } from '../src/appearance/reasoning.mjs'

test('appearance paints the existing frame and reasoning edge without changing layout, hit areas or fonts', () => {
  assert.equal(FRAME_STYLE, 'html[data-platform="darwin"] div:has(> [data-shell-bottom]):has(> [data-shell-overlay]){background:var(--dsw-alias-bg-module-platform)}')
  assert.match(REASONING_STYLE, /^\.kden-reasoning\{[^{}]*border-inline-start:1px solid var\(--dsw-alias-border-l2\);[^{}]*\}$/)
  assert.doesNotMatch(REASONING_STYLE, /font|z-index|position|overflow:|pointer-events|app-region|::after|::before/)
})

const known = [
  '--dsw-alias-bg-base', '--dsw-alias-bg-layer-1', '--dsw-alias-bg-layer-2',
  '--dsw-alias-bg-overlay', '--dsw-alias-border-l1', '--dsw-alias-border-l2',
  '--dsw-alias-brand-primary', '--dsw-alias-label-primary', '--dsw-alias-label-secondary',
  '--dsw-alias-label-tertiary', '--dsw-alias-label-caption', '--dsw-specific-sidebar-fill',
  '--dsw-specific-sidebar-tint', '--dsw-specific-sidebar-wash-top', '--dsw-specific-sidebar-wash-top-clear',
  '--dsw-specific-sidebar-wash-bottom', '--dsw-specific-sidebar-wash-bottom-clear',
  '--dsw-specific-sidebar-glass-fill', '--dsw-specific-sidebar-glass-hover',
  '--dsw-specific-sidebar-glass-collapsed-fill', '--dsw-specific-sidebar-glass-collapsed-hover',
  '--dsw-specific-input-major', '--dsw-specific-selector', '--dsw-specific-menu', '--dsw-specific-bubble',
  '--dsw-static-neutral-50', '--dsw-static-neutral-100', '--dsw-static-neutral-850', '--dsw-static-neutral-800',
  '--dsw-alias-state-warn-tertiary', '--dsw-alias-markdown-code-block', '--dsw-alias-bg-module-platform',
  '--dsw-alias-button-floating-fill', '--dsw-alias-button-floating-hover',
  '--dsw-alias-interactive-bg-hover', '--dsw-alias-interactive-bg-hover-solid',
  '--dsw-alias-border-l2-darkmode-thin', '--dsw-alias-border-l3',
  '--dsw-menu-surface-fill', '--dsw-alias-menu-group-header-fill'
]
const rgb = hex => hex.slice(1).match(/../g).map(x => parseInt(x, 16))
const mix = (a, b, weight) => a.map((x, i) => x * (1 - weight) + b[i] * weight)
const luminance = color => {
  const values = (Array.isArray(color) ? color : rgb(color)).map(x => x / 255).map(x => x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)
  return 0.2126 * values[0] + 0.7152 * values[1] + 0.0722 * values[2]
}
const contrast = (a, b) => { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }

// The same theme layer feeds native DSH surfaces and Desk controls.
const consumers = {
  planAndApproval: ['--dsw-specific-input-major', '--dsw-alias-state-warn-tertiary'],
  fileCards: ['--dsw-static-neutral-50', '--dsw-static-neutral-100', '--dsw-static-neutral-850', '--dsw-static-neutral-800'],
  toolOutput: ['--dsw-alias-markdown-code-block', '--dsw-alias-border-l1', '--dsw-alias-border-l2'],
  questionsAndThumbnails: ['--dsw-alias-border-l2-darkmode-thin', '--dsw-alias-interactive-bg-hover', '--dsw-alias-interactive-bg-hover-solid'],
  floatingButtons: ['--dsw-alias-button-floating-fill', '--dsw-alias-button-floating-hover'],
  composerPlus: ['--dsw-specific-selector', '--dsw-alias-label-primary', '--dsw-alias-interactive-bg-hover-solid'],
  menus: ['--dsw-menu-surface-fill', '--dsw-alias-menu-group-header-fill', '--dsw-alias-border-l3'],
  settings: ['--dsw-alias-bg-module-platform', '--dsw-alias-interactive-bg-hover'],
  contextInjection: ['--dsw-alias-markdown-code-block', '--dsw-alias-label-tertiary', '--dsw-alias-label-caption'],
  userAndSteeringBubble: ['--dsw-specific-bubble', '--dsw-alias-label-primary']
}

test('palette uses verified color tokens with explicit light/dark values', () => {
  assert.deepEqual(Object.keys(COLOR_OVERRIDES), known)
  for (const [key, modes] of Object.entries(COLOR_OVERRIDES)) {
    assert.deepEqual(Object.keys(modes), ['light', 'dark'])
    for (const value of Object.values(modes)) {
      if (key.startsWith('--dsw-specific-sidebar-wash-')) assert.equal(value, 'transparent')
      else if (key === '--dsw-specific-sidebar-tint' || key.startsWith('--dsw-specific-sidebar-glass-')) assert.match(value, /^var\(--dsw-[a-z0-9-]+\)$/)
      else if (key === '--dsw-alias-state-warn-tertiary') assert.match(value, /^color-mix\(in srgb, var\(--dsw-alias-bg-layer-2\) 96%, var\(--dsw-alias-state-warn-primary\)\)$/)
      else if (key === '--dsw-menu-surface-fill' || key === '--dsw-alias-menu-group-header-fill') assert.match(value, /^rgba\(\d+,\d+,\d+,0\.\d+\)$/)
      else assert.match(value, /^#[0-9a-f]{6}$/)
    }
  }
  assert.equal(COLOR_OVERRIDES['--dsw-alias-bg-base'].dark, '#202030')
})
test('primary and secondary text remain readable on the audited opaque surfaces', () => {
  const surfaces = [
    '--dsw-alias-bg-base', '--dsw-alias-bg-layer-1', '--dsw-alias-bg-layer-2', '--dsw-alias-bg-overlay',
    '--dsw-specific-sidebar-fill', '--dsw-specific-input-major', '--dsw-specific-selector', '--dsw-specific-menu', '--dsw-specific-bubble',
    '--dsw-alias-markdown-code-block', '--dsw-alias-bg-module-platform',
    '--dsw-alias-button-floating-fill', '--dsw-alias-button-floating-hover',
    '--dsw-alias-interactive-bg-hover', '--dsw-alias-interactive-bg-hover-solid'
  ]
  for (const mode of ['light', 'dark']) {
    const cardSurfaces = mode === 'light' ? ['--dsw-static-neutral-50', '--dsw-static-neutral-100'] : ['--dsw-static-neutral-850', '--dsw-static-neutral-800']
    for (const token of ['--dsw-alias-label-primary', '--dsw-alias-label-secondary']) {
      for (const surface of [...surfaces, ...cardSurfaces]) {
        const ratio = contrast(COLOR_OVERRIDES[token][mode], COLOR_OVERRIDES[surface][mode])
        assert.ok(ratio >= 4.5, `${mode} ${token} on ${surface}: ${ratio}`)
      }
    }
  }
})
test('context body, source/summary and separator neutral labels remain readable on the coordinated surfaces', () => {
  for (const mode of ['light', 'dark']) {
    for (const text of ['--dsw-alias-label-tertiary', '--dsw-alias-label-caption']) {
      for (const surface of ['--dsw-alias-bg-base', '--dsw-alias-markdown-code-block']) {
        const ratio = contrast(COLOR_OVERRIDES[text][mode], COLOR_OVERRIDES[surface][mode])
        assert.ok(ratio >= 4.5, `${mode} ${text} on ${surface}: ${ratio}`)
      }
    }
  }
})
test('native user/steering bubble uses the exact blue-purple fill without overriding message nodes', () => {
  assert.deepEqual(COLOR_OVERRIDES['--dsw-specific-bubble'], { light: '#eeecf8', dark: '#39364f' })
  for (const mode of ['light', 'dark']) assert.ok(contrast(COLOR_OVERRIDES['--dsw-alias-label-primary'][mode], COLOR_OVERRIDES['--dsw-specific-bubble'][mode]) >= 4.5)
})
test('composer and task surfaces have explicit purple backgrounds', () => {
  assert.deepEqual(COLOR_OVERRIDES['--dsw-specific-input-major'], { light: '#f0edf7', dark: '#343449' })
  assert.deepEqual(COLOR_OVERRIDES['--dsw-specific-menu'], { light: '#ffffff', dark: '#2d2d40' })
})
test('native composer plus button has a purple selector fill and distinct readable hover', () => {
  assert.deepEqual(COLOR_OVERRIDES['--dsw-specific-selector'], { light: '#eeecf8', dark: '#2d2d40' })
  for (const mode of ['light', 'dark']) {
    const fill = COLOR_OVERRIDES['--dsw-specific-selector'][mode]
    const hover = COLOR_OVERRIDES['--dsw-alias-interactive-bg-hover-solid'][mode]
    assert.notEqual(fill, hover)
    assert.ok(contrast(COLOR_OVERRIDES['--dsw-alias-label-primary'][mode], fill) >= 4.5)
    assert.ok(contrast(COLOR_OVERRIDES['--dsw-alias-label-primary'][mode], hover) >= 4.5)
  }
})
test('every confirmed consumer has its surface tokens covered', () => {
  for (const [consumer, tokens] of Object.entries(consumers)) {
    for (const token of tokens) assert.ok(Object.hasOwn(COLOR_OVERRIDES, token), `${consumer}: ${token}`)
  }
})
test('warning, error, diff and destructive-action foregrounds are not overridden', () => {
  const protectedTokens = [
    '--dsw-alias-state-warn-primary', '--dsw-alias-state-warn-secondary',
    '--dsw-alias-state-error-primary', '--dsw-alias-state-success-primary',
    '--dsw-alias-state-ongoing-primary', '--dsw-alias-interactive-bg-hover-danger',
    '--dsw-static-neutral-00', '--dsw-static-neutral-1000'
  ]
  for (const token of protectedTokens) assert.equal(Object.hasOwn(COLOR_OVERRIDES, token), false, token)
  assert.equal(Object.keys(COLOR_OVERRIDES).some(key => /font|file-diff|static-(red|green|amber|blue|deepseek)/.test(key)), false)
  const warning = COLOR_OVERRIDES['--dsw-alias-state-warn-tertiary']
  assert.equal(warning.light, warning.dark)
  assert.ok(warning.dark.includes('var(--dsw-alias-state-warn-primary)'))
})
test('shared neutral ramps retain brightness and never flip between modes', () => {
  const originals = { '50': '#fafafa', '100': '#f5f5f5', '800': '#292929', '850': '#212123' }
  const values = []
  for (const [level, original] of Object.entries(originals)) {
    const modes = COLOR_OVERRIDES[`--dsw-static-neutral-${level}`]
    assert.equal(modes.light, modes.dark)
    assert.ok(Math.abs(luminance(modes.light) - luminance(original)) < 0.075, level)
    values.push(luminance(modes.light))
  }
  for (let i = 1; i < values.length; i++) assert.ok(values[i - 1] > values[i])
})
test('menu materials preserve translucent fills without changing backdrop behavior', () => {
  assert.equal(COLOR_OVERRIDES['--dsw-menu-surface-fill'].dark, 'rgba(45,45,64,0.45)')
  assert.equal(COLOR_OVERRIDES['--dsw-alias-menu-group-header-fill'].dark, 'rgba(45,45,64,0.94)')
  assert.equal(Object.hasOwn(COLOR_OVERRIDES, '--dsw-menu-backdrop-filter'), false)
  for (const mode of ['light', 'dark']) {
    for (const key of ['--dsw-menu-surface-fill', '--dsw-alias-menu-group-header-fill']) {
      const parts = COLOR_OVERRIDES[key][mode].match(/^rgba\((\d+),(\d+),(\d+),(0\.\d+)\)$/).slice(1).map(Number)
      const surface = mix(rgb(COLOR_OVERRIDES['--dsw-alias-bg-base'][mode]), parts.slice(0, 3), parts[3])
      for (const token of ['--dsw-alias-label-primary', '--dsw-alias-label-secondary']) assert.ok(contrast(COLOR_OVERRIDES[token][mode], surface) >= 4.5)
    }
  }
})
test('palette installation delegates one layer and returns the exact host disposer', () => {
  const calls = []
  let removed = false
  const dispose = () => { removed = true; }
  const result = installPalette({ overrideTokens(source, overrides) { calls.push({ source, overrides }); return dispose; } })
  assert.equal(calls.length, 1)
  assert.equal(PALETTE_SOURCE, '@koishi/dsh-desk')
  assert.equal(calls[0].source, PALETTE_SOURCE)
  assert.equal(calls[0].overrides, COLOR_OVERRIDES)
  assert.equal(result, dispose)
  result()
  assert.equal(removed, true)
})

function resolveToken(token, mode, seen = new Set()) {
  assert(!seen.has(token), `Cyclic color reference: ${token}`)
  seen.add(token)
  const value = COLOR_OVERRIDES[token]?.[mode]
  assert(value, `Missing ${token}/${mode}`)
  const ref = /^var\((--dsw-[a-z0-9-]+)\)$/.exec(value)
  return ref ? resolveToken(ref[1], mode, seen) : value
}
const washes = ['top', 'top-clear', 'bottom', 'bottom-clear']
const glass = ['fill', 'hover', 'collapsed-fill', 'collapsed-hover']

test('sidebar top, tab navigation ground and caption clearance use identical light/dark colors', () => {
  assert.deepEqual(COLOR_OVERRIDES['--dsw-alias-bg-module-platform'], COLOR_OVERRIDES['--dsw-specific-sidebar-fill'])
  for (const mode of ['light', 'dark']) {
    assert.equal(resolveToken('--dsw-specific-sidebar-tint', mode), resolveToken('--dsw-alias-bg-module-platform', mode))
  }
})

test('macOS existing sidebar surface uses the same opaque fill as the shared palette', () => {
  for (const mode of ['light', 'dark']) {
    assert.equal(resolveToken('--dsw-specific-sidebar-tint', mode), COLOR_OVERRIDES['--dsw-specific-sidebar-fill'][mode])
    assert.match(resolveToken('--dsw-specific-sidebar-tint', mode), /^#[0-9a-f]{6}$/)
    for (const suffix of washes) assert.equal(resolveToken(`--dsw-specific-sidebar-wash-${suffix}`, mode), 'transparent')
  }
})

test('normal and collapsed native controls share opaque coordinated fill and distinct hover', () => {
  for (const mode of ['light', 'dark']) {
    const fill = resolveToken('--dsw-specific-sidebar-glass-fill', mode)
    const hover = resolveToken('--dsw-specific-sidebar-glass-hover', mode)
    assert.equal(fill, resolveToken('--dsw-specific-selector', mode))
    assert.equal(hover, resolveToken('--dsw-alias-interactive-bg-hover-solid', mode))
    assert.notEqual(fill, hover)
    assert.equal(resolveToken('--dsw-specific-sidebar-glass-collapsed-fill', mode), fill)
    assert.equal(resolveToken('--dsw-specific-sidebar-glass-collapsed-hover', mode), hover)
    for (const suffix of glass) assert.match(resolveToken(`--dsw-specific-sidebar-glass-${suffix}`, mode), /^#[0-9a-f]{6}$/)
  }
})
