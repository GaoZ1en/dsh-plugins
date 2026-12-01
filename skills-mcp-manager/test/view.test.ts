import assert from 'node:assert/strict'
import test from 'node:test'
import { filterSkills, finishMcpMutation, matchesQuery } from '../src/client/view.ts'
import type { SkillSummary } from '../src/protocol.ts'

const items: SkillSummary[] = [
  { id: '1', revision: 'r', name: 'latex-compile', description: 'Compile TeX projects', enabled: true, source: 'user-dsh', level: 'user', writable: false, path: '/one', kind: 'bundle', whenToUse: '' },
  { id: '2', revision: 'r', name: 'appkit-interop', description: 'SwiftUI bridge', enabled: false, source: 'user-dsh', level: 'user', writable: false, path: '/two', kind: 'bundle', whenToUse: '' },
]

test('committed change releases the UI mutation while its read-only refresh is pending', { timeout: 1000 }, async () => {
  const { promise, reject } = Promise.withResolvers<void>()
  const events: unknown[] = []
  const reload = async () => { events.push('list'); try { await promise } catch { events.push('list unavailable') } }
  const receipt = { saved: true, revision: 1, runtimeWarning: 'NATIVE_UNAVAILABLE' } as const
  await finishMcpMutation(Promise.resolve(receipt), result => events.push(result), reload)
  assert.deepEqual(events, [receipt, 'list'])
  reject(new Error('read failed')); await Promise.resolve()
  assert.deepEqual(events, [receipt, 'list', 'list unavailable'])
  await assert.rejects(finishMcpMutation(Promise.reject(new Error('conflict')), result => events.push(result), reload), /conflict/)
  assert.equal(events.length, 3, 'a failed write does not report saved or refresh away the draft')
})

test('search is trimmed and case insensitive across names and descriptions', () => {
  assert.deepEqual(filterSkills(items, '  LATEX ', 'all').map(item => item.id), ['1'])
  assert.deepEqual(filterSkills(items, 'swiftui', 'all').map(item => item.id), ['2'])
  assert.deepEqual(filterSkills(items, '', 'all'), items)
})

test('availability filters compose with search without mutating inventory', () => {
  assert.deepEqual(filterSkills(items, '', 'enabled').map(item => item.id), ['1'])
  assert.deepEqual(filterSkills(items, '', 'disabled').map(item => item.id), ['2'])
  assert.deepEqual(filterSkills(items, 'latex', 'disabled'), [])
  assert.equal(items.length, 2)
  assert.equal(items[0]!.enabled, true)
})

test('MCP search supports missing optional endpoints and real no-match results', () => {
  assert.equal(matchesQuery(' ', undefined), true)
  assert.equal(matchesQuery('unknown', 'sage', undefined), false)
  assert.equal(matchesQuery('  SAGE ', 'sage', undefined), true)
  assert.equal(matchesQuery('EXAMPLE', 'server', undefined, 'https://example.org/mcp'), true)
})
