import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
const supported = '0.2.2-rc.1 || 0.2.2-rc.3 || 0.2.2-rc.5'
const audited = JSON.parse(await readFile(new URL(import.meta.resolve('@deepseek-ai/dsh-agent/package.json')), 'utf8')).version
assert.ok(supported.split(' || ').includes(audited), 'Only exact declared SDK releases may run these compatibility checks.')

const desktop = !!(process.versions.electron && process.env.MANAGER_TEST_NODE)
if (desktop) {
  assert.equal(audited, '0.2.2-rc.5', 'Desktop tests must never fall back to the rc.1 development SDK')
  const base = resolve(process.env.DSH_INSTALL_DIR!, '..')
  const installed = (name: string) => join(base, `dsh-${name}`)
  test('rc.5 uses the actual Desktop settings contract and light/dark palettes', async () => {
    const contract = await readFile(join(installed('client-ui-settings'), 'src/client/contract/slots.ts'), 'utf8')
    assert.match(contract, /'settings\.section': \{ kind: 'list'; scope: 'root'; owner: SettingsSectionOwnerProps \}/)
    const css = await readFile(new URL('../src/client/settings-card.module.css', import.meta.url), 'utf8')
    const theme = await readFile(join(installed('client-ui-theme'), 'src/styles/design-platform.css'), 'utf8')
    const tokens = new Set(css.match(/--dsw-alias-[\w-]+/g))
    assert.ok(tokens.size > 0)
    for (const selector of ['body', 'body[data-ds-dark-theme]']) {
      const palette = [...theme.matchAll(/([^\n{}]+)\{([^{}]*)\}/g)].filter(match => match[1]!.trim() === selector).map(match => match[2]).join('\n')
      for (const token of tokens) assert.ok(palette.includes(`${token}:`), `${token} missing in ${selector}`)
    }
  })
  test('rc.5 resolves SDK imports inside the installed Desktop rather than node_modules in this project', () => {
    for (const name of ['cordis', 'schemastery', 'dsh-agent', 'dsh-tools', 'dsh-tool-executor-native', 'dsh-mcp-client', 'dsh-skill']) {
      const file = fileURLToPath(import.meta.resolve(`@deepseek-ai/${name}/package.json`))
      assert.equal(dirname(file), join(base, name))
    }
  })
}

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
      if (desktop && name === '@deepseek-ai/dsh-client-ui-slots' && (error as NodeJS.ErrnoException).code === 'MODULE_NOT_FOUND') {
        await t.test('rc.5 embeds SlotCore in its frontend, without an independent slot manifest', async () => {
          const frontend = dirname(fileURLToPath(import.meta.resolve('@deepseek-ai/dsh-web-frontend/package.json')))
          const metadata = JSON.parse(await readFile(join(frontend, 'package.json'), 'utf8'))
          assert.equal(metadata.version, audited)
          const asset = await readFile(join(frontend, 'dist/assets/index-Ciz7DZxv.js'))
          assert.equal(createHash('sha256').update(asset).digest('hex'), '65411dabad4de33466b12643cf30376d3d41ea1b7ce10ce329e97c89992d308b')
          for (const marker of [name, 'SlotCore', 'SlotOwnershipError']) assert.ok(asset.includes(marker), marker)
        })
        continue
      }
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
