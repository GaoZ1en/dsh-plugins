/** Electron-only preload: direct this package's SDK imports to the installed ASAR.
 * Do not rewrite SDK internals, non-DSH dependencies or the workspace's node_modules.
 */
import assert from 'node:assert/strict'
import { createRequire, registerHooks } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

assert.ok(process.versions.electron && process.env.DSH_INSTALL_DIR, 'Run test:rc5 from the installed Desktop environment')
const desktop = createRequire(join(process.env.DSH_INSTALL_DIR, 'package.json'))
assert.equal(desktop('./package.json').name, '@deepseek-ai/dsh')
assert.equal(desktop('./package.json').version, '0.2.2-rc.5')
const local = ['src', 'test', 'lib'].map(folder => new URL(`../${folder}/`, import.meta.url).href)
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (!specifier.startsWith('@deepseek-ai/') || !local.some(prefix => context.parentURL?.startsWith(prefix))) {
      return nextResolve(specifier, context)
    }
    return { shortCircuit: true, url: pathToFileURL(desktop.resolve(specifier)).href }
  },
})
