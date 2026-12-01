import assert from 'node:assert/strict'
import test from 'node:test'
import { createDenNotePrefs, denMergeNoteSettingsProfiles, denNoteSettingsRows, denNoteToggleDefault, denReadNoteSettingsImport } from '../src/den-note-settings.mjs'

test('invalid snippet settings never overwrite the last usable rules', () => {
  const entries = new Map()
  const storage = { getItem: key => entries.get(key), setItem: (key, value) => entries.set(key, value) }
  const prefs = createDenNotePrefs(storage)
  const text = '[{trigger: "ii", replacement: "x", options: "mA"}]'
  assert.equal(prefs.set(text).error, null)
  const snapshot = prefs.getSnapshot()
  assert.ok(snapshot.rules.length)
  assert.ok(prefs.set('[{trigger:"x", replacement: () => 1}]').error)
  assert.equal(prefs.getSnapshot(), snapshot)
  assert.equal(createDenNotePrefs(storage).getSnapshot().source, text)
  assert.equal(prefs.set('').error, null)
  assert.equal(prefs.getSnapshot().source, '')
})

test('old settings are never rewritten on load and imported profile metadata persists atomically', () => {
  const values = new Map([['koishi.desk.noteSnippets.v1', '[]']]); let writes = 0
  const storage = { getItem: key => values.get(key), setItem(key, value) { writes++; values.set(key, value) } }
  const prefs = createDenNotePrefs(storage)
  const before = prefs.getSnapshot()
  assert.equal(before.importId, null)
  assert.equal(writes, 0)
  assert.equal(prefs.set('[]', { matrixShortcutsEnvNames: 'matrix, cases', concealEnabled: true }, { expected: before, importId: 'vault-v1' }).error, null)
  assert.equal(prefs.getSnapshot().importId, 'vault-v1')
  assert.deepEqual(prefs.getSnapshot().math.matrixShortcutsEnvNames, ['matrix', 'cases'])
  assert.equal(prefs.getSnapshot().math.concealEnabled, true)
  assert.equal(prefs.set('', undefined, { expected: before }).error.message, 'noteSettingsChangedElsewhere')
  assert.equal(writes, 1)
  assert.equal(prefs.set('[{trigger:"xx",replacement:"x"}]').error, null)
  assert.equal(createDenNotePrefs(storage).getSnapshot().importId, 'vault-v1')
  assert.equal(writes, 2)
})

test('refuses an external localStorage change even when each view holds its own preferences', () => {
  const values = new Map()
  const storage = { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value) }
  const one = createDenNotePrefs(storage), two = createDenNotePrefs(storage)
  assert.equal(one.set('[]', undefined, { importId: 'own-import' }).error, null)
  assert.equal(two.set('').error.message, 'noteSettingsChangedElsewhere')
  assert.equal(createDenNotePrefs(storage).getSnapshot().importId, 'own-import')
  const legacy = new Map([['koishi.desk.noteSnippets.v1', '[]']])
  const old = createDenNotePrefs({ getItem: key => legacy.get(key), setItem: (key, value) => legacy.set(key, value) })
  legacy.set('koishi.desk.noteSnippets.v1', '[{trigger:"z",replacement:"z"}]')
  assert.equal(old.set('').error.message, 'noteSettingsChangedElsewhere')
  assert.equal(legacy.has('koishi.desk.noteProfile.v1'), false)
})

test('rules browse all 199 defaults separately from personal and overridden entries', () => {
  assert.equal(denNoteSettingsRows({}, '', 'default').length, 199)
  const profile = { rules: [{ id: 'suite-1', trigger: 'mk', replacement: 'personal template' }] }
  const mine = denNoteSettingsRows(profile, 'personal MK', 'personal')
  assert.equal(mine.length, 1)
  assert.equal(mine[0].status, 'override')
  assert.equal(denNoteSettingsRows(profile, 'suite-1', 'disabled').some(row => row.status === 'overridden'), true)
  assert.equal(denNoteSettingsRows({ ...profile, defaults: false }, '', 'default').every(row => ['disabled', 'overridden'].includes(row.status)), true)
})

test('restoring one disabled default does not restore siblings with the same trigger', () => {
  const profile = { disabled: ['mk'], rules: [{ id: 'suite-1', trigger: 'mk', replacement: 'personal template' }] }
  const restored = denNoteToggleDefault(profile, 'suite-1', true)
  assert.equal(restored.rules.length, 0)
  assert.equal(restored.disabled.includes('mk'), false)
  assert.equal(restored.disabled.includes('suite-2'), true)
  const toggled = denNoteToggleDefault(restored, 'suite-1', false)
  assert.equal(toggled.disabled.includes('suite-1'), true)
})

test('explicit profile merge retains current duplicate rules and variables', () => {
  const mine = { trigger: 'a', replacement: 'my definition', options: 'mA' }
  const incoming = { ...mine, replacement: 'imported definition', options: 'nAM' }
  const next = denMergeNoteSettingsProfiles({ defaults: false, rules: [mine], variables: { Greek: 'mine' }, disabled: ['suite-3'] },
    { defaults: true, rules: [incoming, { trigger: 'b', replacement: 'other definition' }], variables: { Greek: 'import', Custom: 'new' }, disabled: ['suite-5'] })
  assert.equal(next.profile.rules[0], mine)
  assert.deepEqual(next.profile.variables, { Greek: 'mine', Custom: 'new' })
  assert.deepEqual(next.profile.disabled, ['suite-3', 'suite-5'])
  assert.equal(next.profile.defaults, false)
  assert.equal(next.added, 1)
  assert.equal(next.skipped, 1)
})

test('import reads only the explicit bounded file and never mutates preferences', async () => {
  let selected = 0, imported = 0
  const parse = source => {
    try { const value = JSON.parse(source); return { profile: Array.isArray(value) ? { rules: value } : value } }
    catch { return { error: { message: 'bad declarative source' } } }
  }
  const dependencies = { readProfile: parse, importProfile: source => { imported++; assert.equal(source, 'obsidian data'); return { source: '[]', math: { concealEnabled: true }, summary: { fixture: 1 } } } }
  const file = content => ({ name: 'fixture.json', size: content.length, text: async () => { selected++; return content } })
  const oversized = { ...file('unused'), size: 2 * 1024 * 1024 }
  assert.ok((await denReadNoteSettingsImport(oversized, dependencies)).error)
  assert.equal(selected, 0)
  const portable = await denReadNoteSettingsImport(file(JSON.stringify({ source: '[]', math: { concealEnabled: false } })), dependencies)
  assert.equal(portable.math.concealEnabled, false)
  assert.equal(imported, 0)
  const obsidian = await denReadNoteSettingsImport(file('obsidian data'), dependencies)
  assert.deepEqual(obsidian.profile, { rules: [] })
  assert.equal(obsidian.math.concealEnabled, true)
  assert.equal(obsidian.name, 'fixture.json')
  assert.equal(selected, 2)
  assert.equal(imported, 1)
})
