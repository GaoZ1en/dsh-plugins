// Synchronous consumers, lazy CommonJS execution. esbuild resolves the literal
// paths at build time and keeps the module caches private to this Desk factory.
let terminal
exports.loadDenTerminalAssets = function loadDenTerminalAssets() {
  return terminal ??= {
    Terminal: require('./vendor/terminal/xterm.js').Terminal,
    FitAddon: require('./vendor/terminal/addon-fit.js').FitAddon,
  }
}

exports.loadDenNoteAssets = function loadDenNoteAssets() {
  return require('./vendor/note/editor.cjs')
}
