import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'

// Source-only test harness: resolve one graph, never the running Desktop's
// older SDK or copies from several project trees. Set DSH_RC1_SDK to a tree
// containing node_modules/@deepseek-ai when running outside this workspace.
const target = '0.3.0-rc.1'
const anchor = process.env.DSH_RC1_SDK
const require = createRequire(anchor ? resolve(anchor, 'package.json') : new URL('../../.verify/package.json', import.meta.url))
const available = (() => {
  try { return require('@deepseek-ai/dsh-session-store/package.json').version === target }
  catch { return false }
})()
if (anchor && !available) throw new Error('Desk tests require a DSH 0.3.0-rc.1 SDK')
export const sdkOptions = { skip: !available && 'Set DSH_RC1_SDK to the DSH 0.3.0-rc.1 dependency tree' }
export function sdk(name) {
  const id = `@deepseek-ai/${name}`
  if (name !== 'cordis') assert.equal(require(`@deepseek-ai/${name.split('/')[0]}/package.json`).version, target)
  return require(id)
}
export const sourcePath = name => require.resolve(`@deepseek-ai/${name}`)

export function useSessions(ctx) {
  const { SessionDataService, ArraySessionData } = sdk('dsh-session-data')
  const { SessionStore } = sdk('dsh-session-store')
  const { buildSessionHeader } = sdk('dsh-session')
  const data = new SessionDataService(ctx), store = new SessionStore(ctx)
  return (id, meta) => {
    const log = new ArraySessionData({ header: buildSessionHeader(id, meta), events: [], inheritedEventCount: 0 }, data)
    const session = store.prepare(log, { mode: 'create' })
    store.enter(session)
    store.announce(session)
    return session
  }
}
