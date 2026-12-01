import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { Script } from 'node:vm'
import test from 'node:test'
import { denTerminalFontSize } from '../src/den-terminal-body.mjs'

test('Desk reduces terminal text by one size without changing bundled xterm', () => {
  assert.equal(denTerminalFontSize(), 14)
  assert.equal(denTerminalFontSize(18), 17)
  assert.equal(denTerminalFontSize(NaN), 14)
  assert.equal(denTerminalFontSize(6), 6)
})

const assets = new URL('../src/vendor/terminal/', import.meta.url)
const hashes = {
  'xterm.js': '14903579ff54664cd72f8e8699e6961a6272c21863ec1c3b118cdc8af5d4a972',
  'xterm.css': '854a7c0fb70e8b1a083c16797ab827299fb18744f5ad34f227b48337e33293c6',
  'XTERM-LICENSE': 'b569f629d00f2626a8100df2a1798210535621e42164dfd426a6fe5aac7b0ccd',
  'addon-fit.js': 'ba3ea256ce0620a0992a197d6c9baea64823fc93d8da07a9e366ca9943c18527',
  'ADDON-FIT-LICENSE': 'e256f01188af527e4d06d21d06fbf785ae9c50d4b328bf03cbe0ba7f0aa4228f',
}

test('terminal assets and MIT notices stay byte-identical to the verified packages', async () => {
  for (const [name, sha256] of Object.entries(hashes)) {
    const file = await readFile(new URL(name, assets))
    assert.equal(createHash('sha256').update(file).digest('hex'), sha256, name)
  }
})

test('pinned UMD scripts compile inside local CommonJS wrappers without evaluating browser code', async () => {
  for (const file of ['xterm.js', 'addon-fit.js']) {
    const code = await readFile(new URL(file, assets), 'utf8')
    assert.doesNotThrow(() => new Script(`(function(){ const module = { exports: {} }; const exports = module.exports;\n${code}\nreturn module.exports; })()`, { filename: file }))
  }
})
