import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
const supported = '0.2.2-rc.1 || 0.2.2-rc.3 || 0.2.2-rc.5'
const audited = JSON.parse(await readFile(new URL(import.meta.resolve('@deepseek-ai/dsh-agent/package.json')), 'utf8')).version
assert.ok(supported.split(' || ').includes(audited), 'Only exact declared SDK releases may run these compatibility checks.')

test('target core SDK and separate native executor are pinned rather than borrowing stale peers', async () => {
  for (const [name, version, peer] of [
    ['@deepseek-ai/cordis', '4.1.0', '~4.1.0'],
    ['@deepseek-ai/schemastery', '3.19.0', '~3.19.0'],
    ['@deepseek-ai/dsh-tool-executor-native', '0.2.2-rc.1', undefined],
  ]) {
    assert.equal(manifest.devDependencies[name!], version)
    assert.equal(manifest.peerDependencies[name!], peer)
    const installed = JSON.parse(await readFile(new URL(import.meta.resolve(`${name}/package.json`)), 'utf8'))
    assert.equal(installed.version, name!.startsWith('@deepseek-ai/dsh-') ? audited : version, name)
  }
})

test('runtime compatibility is limited to the declared target prereleases', () => {
  assert.equal(manifest.engines.dsh, supported)
})

test('all DSH peers share the declared range and development resolves the target SDK', async t => {
  const sdk = Object.entries(manifest.peerDependencies).filter(([name]) => name.startsWith('@deepseek-ai/dsh-'))
  assert.equal(sdk.length, 20)
  for (const [name, range] of sdk) {
    assert.equal(range, supported, name)
    assert.equal(manifest.devDependencies[name], '0.2.2-rc.1', name)
    let packageURL: string
    try { packageURL = import.meta.resolve(`${name}/package.json`) }
    catch (error) {
      if (name === '@deepseek-ai/dsh-client-ui-slots' && process.env.DSH_SDK_ROOT && audited === '0.2.2-rc.3' && (error as NodeJS.ErrnoException).code === 'ERR_MODULE_NOT_FOUND') {
        await t.test(name, { skip: 'Official rc3 Desktop inlines SlotCore into its frontend; no standalone package metadata is shipped. Actual SlotRegistry is exercised by the UI SDK tests.' }, () => {})
        continue
      }
      throw error
    }
    const installed = JSON.parse(await readFile(new URL(packageURL), 'utf8'))
    assert.equal(installed.version, audited, `${name} must resolve the selected audited SDK`)
  }
})
