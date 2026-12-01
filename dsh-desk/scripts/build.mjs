import { readFile, writeFile, mkdir, rename, unlink } from 'node:fs/promises'

const root = new URL('../', import.meta.url)
const read = (name) => readFile(new URL(name, root), 'utf8')
const manifest = JSON.parse(await read('package.json'))
const versionArg = process.argv.find(arg => arg.startsWith('--version='))?.slice(10)
const version = versionArg ?? manifest.version
if (!/^\d+\.\d+\.\d+(?:[-.][0-9A-Za-z.-]+)?$/.test(version)) throw Error('Invalid plugin version')
const inline = input => input.replace(/^import [^\n]*\n/gm, '').replace(/^export /gm, '')
function moduleWrap(input) {
  return `(function () { const module = { exports: {} }; const exports = module.exports;\n${input}\nreturn module.exports; })()`
}
const [pinyinVendor, pinyinLicense, pinyin, quick, quickView, shortcuts, workspaceOrder] = await Promise.all([
  read('modules/tabs/src/vendor/pinyin-pro-3.29.5/index.js'), read('modules/tabs/src/vendor/pinyin-pro-3.29.5/LICENSE'),
  ...['pinyin', 'quick-open', 'quick-open-view', 'shortcuts', 'workspace-order'].map(name => read(`modules/tabs/src/${name}.mjs`)),
])
const terminalDir = 'src/vendor/terminal/'
const [xterm, fit, termCss] = await Promise.all(['xterm.js', 'addon-fit.js', 'xterm.css'].map(file => read(terminalDir + file)))
const noteEditor = await read('src/vendor/note/editor.cjs')
const noteAssets = `let denNoteAssets;\nfunction loadDenNoteAssets() { return denNoteAssets ??= ${moduleWrap(noteEditor)} }`
const blocks = await Promise.all([
  'core', 'carrier', 'den-state', 'den-client-lifetime', 'den-file-catalog', 'den-web', 'den-terminal-runtime', 'den-terminal-body', 'den-file-picks', 'den-controller', 'den-safety', 'den-shortcuts', 'den-rail', 'den-tools', 'den-launcher-model', 'den-launcher-view', 'den-note-suite-defaults', 'den-note-engine', 'den-note-import', 'den-note-position', 'den-note-position-store', 'den-note-math-render', 'den-note-conceal-symbols', 'den-note-conceal-wrappers', 'den-note-conceal', 'den-note-math-input', 'den-note-markdown', 'den-note-links', 'den-note-source', 'den-note-completion', 'den-note-completion-client', 'den-note-view', 'den-note-settings', 'den-pdf-model', 'den-pdf-view', 'den-document-engine', 'den-file-model', 'den-native-document-client', 'den-file-access', 'den-file-quote', 'den-prompt-model', 'den-prompt-client', 'den-prompt-forms', 'den-prompt-sources', 'den-prompt-surface', 'den-prompt-picker', 'den-file-view', 'den-create-workspace', 'den-directory-view', 'den-ui', 'den-apply',
].map(async name => inline(await read(`src/${name}.mjs`))))
const terminal = `const DEN_TERMINAL_CSS = ${JSON.stringify(termCss)};\nlet denTerminalAssets;\nfunction loadDenTerminalAssets() {\n  if (denTerminalAssets) return denTerminalAssets;\n  const { Terminal } = ${moduleWrap(xterm)};\n  const { FitAddon } = ${moduleWrap(fit)};\n  return denTerminalAssets = { Terminal, FitAddon };\n}`
const bootstrap = [
  `/* pinyin-pro@3.29.5 — offline build input\n${pinyinLicense.replace(/\*\//g, '* /')}\n*/`,
  // Only Han search needs the offline dictionary; keep Latin-only sessions
  // from constructing the vendor's tables on every Client activation.
  `let denPinyinLibrary; const pinyinVendor = { pinyin(...args) { return (denPinyinLibrary ??= ${moduleWrap(pinyinVendor)}).pinyin(...args) } };`,
  ...[pinyin, quick, quickView, shortcuts, workspaceOrder].map(inline), terminal, noteAssets, ...blocks,
].join('\n\n')
const artifact = `// Generated: one public plugin; the spatial Desk is the only main view.\nwindow.__ModuleLoader__.load({\n  id: ${JSON.stringify(manifest.name)},\n  factory(require) {\n    const React = require('react');\n    const { createPortal } = require('react-dom');\n${bootstrap}\n    return {\n      name: 'koishi-desk@${version}',\n      inject: ['slots', 'locale', 'layout', 'sessions', 'uiWorkspace', 'workspaces', 'shortcuts'],\n      apply: applyDen,\n    }\n  },\n})\n`
const path = process.argv.slice(2).find(arg => !arg.startsWith('--'))
const output = path ? new URL(path, root) : new URL('client.js', root)
await mkdir(new URL('./', output), { recursive: true })
const temporary = new URL(`./.dsh-desk-${process.pid}-${crypto.randomUUID()}.tmp`, output)
try { await writeFile(temporary, artifact, { flag: 'wx' }); await rename(temporary, output) }
finally { await unlink(temporary).catch(() => {}) }
console.log(`Built ${manifest.name}@${version} (Den)`)
