import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, readdir, rmdir, unlink, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'
import { buildClient, checkBindings, checkGraph } from '../scripts/build.mjs'

const root = new URL('../', import.meta.url)
const read = file => readFile(new URL(file, root), 'utf8')
const vendors = [
  'modules/tabs/src/vendor/pinyin-pro-3.29.5/index.js',
  'src/vendor/terminal/xterm.js', 'src/vendor/terminal/addon-fit.js', 'src/vendor/note/editor.cjs',
]

test('the shipped artifact reproduces from one closed ESM graph, with only the offline vendor adapters using CJS', async () => {
  const { artifact, metafile: { inputs, outputs } } = await buildClient(process.env.DSH_WEB_TEST_VERSION)
  const output = outputs['client.js']
  assert.equal(artifact === await read(process.env.DSH_WEB_TEST_ARTIFACT ?? 'client.js'), true, 'stale client; run node scripts/build.mjs')
  assert.equal(output.entryPoint, 'src/client-entry.mjs')
  assert.deepEqual(output.imports, [])
  for (const file of ['src/den-ui.mjs', 'src/den-apply.mjs', 'src/den-controller.mjs', 'src/den-state.mjs',
    'src/den-document-engine.mjs', 'src/den-terminal-body.mjs', 'src/den-web.mjs', 'src/vendor/terminal/xterm.css',
    'src/preferences.mjs', 'src/settings/view.mjs', 'src/settings/text.mjs', 'src/settings/styles.mjs',
    ...['index', 'chrome', 'palette', 'reasoning'].map(name => `src/appearance/${name}.mjs`),
    ...['shortcuts', 'quick-open', 'quick-open-view', 'pinyin', 'workspace-order'].map(name => `modules/tabs/src/${name}.mjs`)]) {
    assert.ok(output.inputs[file]?.bytesInOutput > 0, file)
  }
  for (const [name, input] of Object.entries(inputs)) {
    assert.doesNotMatch(name, /(?:node_modules|den-host-|vendor\/pdf)/)
    if (name.endsWith('.mjs')) assert.equal(input.format, 'esm', name)
  }
  const lazy = Object.values(inputs).flatMap(input => input.imports).filter(edge => edge.kind === 'require-call')
  assert.deepEqual(lazy.map(edge => edge.path).sort(), [...vendors].sort())
  for (const file of vendors) {
    assert.equal(inputs[file].format, 'cjs', file)
    assert.ok(output.inputs[file].bytesInOutput > 0, file)
  }
  assert.ok(artifact.includes('/koishi-desk-assets/pdf-'))
})

test('scope and graph checks reject implicit imports, global writes, cycles and Host or external edges', () => {
  const check = source => checkBindings(source, 'src/demo.mjs')
  assert.doesNotThrow(() => check(`import {\n value as explicit\n} from './values.mjs'; export const use = () => explicit`))
  assert.throws(() => check('export function use() { return { onLimit } }'), /undeclared binding onLimit/)
  assert.throws(() => check('const view = () => React.createElement()'), /undeclared binding React/)
  assert.throws(() => check('window = {}'), /undeclared binding window/)
  const entry = 'src/client-entry.mjs'
  const graph = { inputs: { [entry]: { imports: [] } }, outputs: { 'client.js': { entryPoint: entry, imports: [] } } }
  graph.inputs[entry].imports.push({ path: entry })
  assert.throws(() => checkGraph(graph), /Cyclic Desk import/)
  graph.inputs[entry].imports = [{ path: 'src/den-host-local-origin.mjs' }]
  graph.inputs['src/den-host-local-origin.mjs'] = { imports: [] }
  assert.throws(() => checkGraph(graph), /Unexpected Desk client dependency/)
  graph.outputs['client.js'].imports.push({ path: 'react', external: true })
  assert.throws(() => checkGraph(graph), /self-contained/)
})

test('vendor adapters synchronously evaluate only on demand and reuse each offline module', async () => {
  const require = createRequire(import.meta.url)
  const loaded = () => vendors.map(file => Boolean(require.cache[require.resolve(`../${file}`)]))
  const { createPinyinIndex } = await import('../modules/tabs/src/pinyin.mjs')
  const { default: assets } = await import('../src/client-assets.cjs')
  assert.equal(createPinyinIndex('Desk'), null)
  assert.deepEqual(loaded(), [false, false, false, false])
  assert.equal(createPinyinIndex('量子').full, 'liangzi')
  assert.deepEqual(loaded(), [true, false, false, false])
  const dictionary = require.cache[require.resolve(`../${vendors[0]}`)]
  assert.equal(createPinyinIndex('物理').full, 'wuli')
  assert.equal(require.cache[require.resolve(`../${vendors[0]}`)], dictionary)
  const terminal = assets.loadDenTerminalAssets()
  assert.deepEqual(loaded(), [true, true, true, false])
  assert.equal(assets.loadDenTerminalAssets(), terminal)
  assert.equal(typeof terminal.Terminal, 'function')
  assert.equal(typeof terminal.FitAddon, 'function')
  const editor = assets.loadDenNoteAssets()
  assert.deepEqual(loaded(), [true, true, true, true])
  assert.equal(assets.loadDenNoteAssets(), editor)
  assert.equal(typeof editor.EditorView, 'function')
  assert.equal(typeof editor.katex.renderToString, 'function')
})

test('custom output and version work from another directory; failed or check-only builds never overwrite output', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'desk-client-'))
  const output = join(dir, 'candidate.js')
  t.after(async () => {
    await unlink(output).catch(error => { if (error.code !== 'ENOENT') throw error })
    await rmdir(dir)
  })
  const run = (...args) => execFileSync(process.execPath, [fileURLToPath(new URL('scripts/build.mjs', root)), ...args],
    { cwd: dir, encoding: 'utf8', stdio: 'pipe' })
  const version = '--version=0.30.0-rc.7'
  run(version, output)
  const entries = []
  runInNewContext(await readFile(output, 'utf8'), { window: { __ModuleLoader__: { load: client => entries.push(client) } }, TextEncoder })
  assert.equal(entries.length, 1)
  assert.equal(entries[0].factory(() => ({})).name, 'koishi-desk@0.30.0-rc.7')
  run(output, version, '--check')
  await writeFile(output, 'stale')
  assert.throws(() => run('--check', output, version), /is stale/)
  assert.throws(() => run(output, '--version=not-a-version'), /Invalid plugin version/)
  assert.equal(await readFile(output, 'utf8'), 'stale')
  assert.deepEqual(await readdir(dir), ['candidate.js'])
})
