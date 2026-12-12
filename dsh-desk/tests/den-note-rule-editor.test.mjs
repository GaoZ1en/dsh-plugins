import assert from 'node:assert/strict'
import test from 'node:test'
import { denReadNoteProfile } from '../src/den-note-import.mjs'
import { createDenNotePrefs, DEN_NOTE_SETTINGS_I18N, denNoteEditedProfile, denNoteRuleEditor, denNoteRuleOptions,
  denNoteRuleFields, denNoteRuleScope, denNoteSettingsProfile, denNoteSettingsDrafts, denNoteSettingsRows, denSaveNoteSettings } from '../src/den-note-settings.mjs'

function fixture() {
  const values = new Map(), writes = []
  const prefs = createDenNotePrefs({ getItem: key => values.get(key), setItem(key, value) { writes.push(key); values.set(key, value) } })
  return { prefs, writes }
}
const changed = (edit, fields) => ({ ...edit, draft: { ...edit.draft, ...fields } })

test('new and personal snippets and editor options each commit in one guarded preference write', () => {
  const { prefs, writes } = fixture(), base = prefs.getSnapshot()
  assert.equal(Object.keys(base.math).length, 22)
  for (const locale of Object.values(DEN_NOTE_SETTINGS_I18N)) for (const name of Object.keys(base.math)) assert.ok(locale['fileMath_' + name])
  const ruleEdit = changed(denNoteRuleEditor(), { trigger: 'ket', replacement: '|$0\\rangle' })
  const { snapshot, edited } = denSaveNoteSettings(prefs, { base, ruleEdit, math: { ...base.math, taboutEnabled: false } }, {})
  assert.deepEqual(writes, ['koishi.desk.noteProfile.v1'])
  assert.equal(snapshot.math.taboutEnabled, false)
  assert.equal(edited.index, 0)
  const [row] = denNoteSettingsRows(edited.profile, 'ket', 'personal')
  assert.equal(row.rule.options, 'mA')
  const edit = changed(denNoteRuleEditor(row), { replacement: 'new value' })
  const result = denSaveNoteSettings(prefs, { base: snapshot, ruleEdit: edit, math: snapshot.math }, edited.profile)
  assert.equal(result.edited.index, 0)
  assert.deepEqual(JSON.parse(result.snapshot.source).rules, [edit.draft])
  assert.equal(writes.length, 2)
})

test('scope, automatic and word controls touch only their own letters, including combined and unknown flags', () => {
  for (const flag of ['', 't', 'm', 'M', 'n', 'T', 'C', 'c']) {
    const next = denNoteRuleOptions('mArUw?', 'scope', flag)
    assert.equal(denNoteRuleScope(next), flag)
    assert.equal(next, flag + 'ArUw?')
  }
  assert.equal(denNoteRuleScope('nAM'), 'm')
  assert.equal(denNoteRuleScope('tAwM'), 'mixed')
  assert.equal(denNoteRuleOptions('tArM?w', 'A', false), 'trM?w')
  assert.equal(denNoteRuleOptions('nAUM?', 'w', true), 'nAUM?w')
  assert.equal(denNoteRuleOptions('mA', 'A', true), 'mA')
  assert.equal(denNoteRuleOptions('mw', 'w', false), 'm')
  assert.equal(denNoteRuleOptions('tAwM', 'scope', 'mixed'), 'tAwM')
})

test('switching between snippets folds only into memory, preserving complex rules and trusted default triggers', () => {
  const profile = { rules: [{ trigger: 'x', replacement: 'a', priority: 2, context: { lineStart: true } }] }
  const [row] = denNoteSettingsRows(profile, 'x', 'personal')
  const edit = denNoteRuleEditor(row)
  assert.equal(edit.complex, true)
  const folded = denNoteEditedProfile(profile, { ...edit, raw: JSON.stringify({ ...row.rule, replacement: 'b' }) })
  assert.equal(folded.profile.rules[0].priority, 2)
  assert.deepEqual({ ...folded.profile.rules[0].context }, { lineStart: true })
  assert.equal(profile.rules[0].replacement, 'a')
  const original = denNoteSettingsRows(folded.profile, '', 'default').find(row => row.key === 'suite-4')
  const override = changed(denNoteRuleEditor(original), { replacement: 'updated' })
  const next = denNoteEditedProfile(folded.profile, override)
  assert.deepEqual(next.profile.rules[1], { id: original.key, replacement: 'updated' })
  assert.equal(denNoteEditedProfile(folded.profile, changed(override, { options: 't' })).error.index, 2)
  assert.equal(denNoteRuleEditor(denNoteSettingsRows(next.profile, 'updated', 'personal')[0]).original, original.rule)
})

test('malformed, unknown and executable rule drafts cannot overwrite the saved profile', () => {
  const { prefs, writes } = fixture(), base = prefs.getSnapshot()
  const edit = denNoteRuleEditor()
  assert.equal(denSaveNoteSettings(prefs, { base, ruleEdit: changed(edit, { trigger: 'half' }), math: base.math }, {}).error.message, 'noteMissingReplacement')
  for (const ruleEdit of [edit, changed(edit, { trigger: 'x', replacement: 'x', options: 'mA?' }), changed(edit, { trigger: '(x+)+', replacement: 'x', options: 'mr' }),
    { ...edit, raw: '{trigger:"x",replacement:()=>42}' }, { ...edit, raw: '{trigger:"x",replacement:"y"},{trigger:"z",replacement:"y"}' }]) {
    assert.ok(denSaveNoteSettings(prefs, { base, ruleEdit, math: base.math }, {}).error)
    assert.equal(prefs.getSnapshot(), base)
  }
  assert.deepEqual(writes, [])
})

test('invalid declarations never reach the rule browser and raw profile drafts remain recoverable', () => {
  const { prefs, writes } = fixture(), base = prefs.getSnapshot(), page = denNoteSettingsDrafts(prefs, true)
  for (const source of ['{disabled:1}', '{disabled:[{}]}', '{rules:[{trigger:"x",replacement:"a",options:42}]}']) {
    assert.ok(denReadNoteProfile(source).profile)
    const result = denNoteSettingsProfile(source, denReadNoteProfile)
    assert.ok(result.error)
    assert.equal(result.profile, undefined)
    page.draft = { base, source, math: base.math, tab: 'source' }
    assert.ok(denSaveNoteSettings(prefs, page.draft).error)
    assert.equal(denNoteSettingsDrafts(prefs, true).draft.source, source)
  }
  assert.deepEqual(writes, [])
  assert.deepEqual(denNoteSettingsRows({ disabled: 1 }), [])
  assert.ok(denNoteSettingsProfile('[{id:"suite-1",disabled:true,description:{}}]', denReadNoteProfile).error)
  const { profile } = denNoteSettingsProfile('{disabled:"suite-1"}', denReadNoteProfile)
  assert.equal(denNoteSettingsRows(profile)[0].status, 'disabled')
})

test('opening a dynamic replacement shows its handler and never adds an empty replacement', () => {
  const row = denNoteSettingsRows({}, 'suite-3').find(row => row.key === 'suite-3')
  const preview = denNoteRuleEditor(row)
  assert.equal(preview.dynamic, 'display')
  const armed = denNoteRuleEditor(row, true)
  assert.equal(armed.dynamic, undefined)
  const { prefs, writes } = fixture(), base = prefs.getSnapshot()
  assert.deepEqual(denNoteEditedProfile({}, null).profile, {})
  assert.equal(denSaveNoteSettings(prefs, { base, math: base.math, ruleEdit: armed }, {}).error.message, 'noteMissingReplacement')
  assert.deepEqual(writes, [])
  const ruleEdit = changed(armed, { replacement: 'display replacement' })
  assert.equal(denSaveNoteSettings(prefs, { base, math: base.math, ruleEdit }, {}).edited.profile.rules[0].replacement, 'display replacement')
})

test('single-rule source can return to validated fields; malformed and complex drafts keep their source', () => {
  const editor = denNoteRuleEditor(), raw = '{trigger:"xx",replacement:"value",options:"mAwU"}'
  const { edit } = denNoteRuleFields({}, { ...editor, raw })
  assert.equal(edit.raw, undefined)
  assert.equal(edit.index, undefined)
  assert.equal(edit.draft.options, 'mAwU')
  assert.equal(denNoteEditedProfile({}, edit).profile.rules[0].trigger, 'xx')
  for (const text of ['{trigger:', '{trigger:"x",replacement:"y",priority:2}', '{trigger:"x",replacement:"y",options:"m?"}']) {
    const change = { ...editor, raw: text }
    assert.ok(denNoteRuleFields({}, change).error)
    assert.equal(change.raw, text)
  }
})

test('closed dialogs and embedded panels retain independent drafts and reject stale snapshots', () => {
  const { prefs, writes } = fixture(), base = prefs.getSnapshot()
  const page = denNoteSettingsDrafts(prefs, true), dialog = denNoteSettingsDrafts(prefs, false)
  page.draft = { base, math: base.math, ruleEdit: changed(denNoteRuleEditor(), { trigger: 'a', replacement: 'mine' }) }
  dialog.draft = { base, math: base.math, source: '[{trigger:"b",replacement:"other"}]' }
  assert.equal(writes.length, 0)
  assert.equal(denSaveNoteSettings(prefs, dialog.draft).snapshot.source, dialog.draft.source)
  const reopened = denNoteSettingsDrafts(prefs, true).draft
  assert.equal(denSaveNoteSettings(prefs, reopened, {}).error.message, 'noteSettingsChangedElsewhere')
  assert.equal(reopened.ruleEdit.draft.replacement, 'mine')
  assert.equal(denReadNoteProfile(prefs.getSnapshot().source).profile.rules[0].replacement, 'other')
  assert.equal(writes.length, 1)
  assert.equal(denNoteSettingsDrafts(fixture().prefs, true).draft, undefined)
})

test('search gives the case-sensitive exact trigger precedence over replacement text, prefixes and case variants', () => {
  const rules = ['x', 'ketX', 'KET', 'ket'].map(trigger => ({ trigger, replacement: 'ket' }))
  assert.deepEqual(denNoteSettingsRows({ rules }, 'ket', 'personal').map(row => row.index), [3, 2, 1, 0])
  assert.deepEqual(denNoteSettingsRows({ rules }, '', 'personal').map(row => row.index), [0, 1, 2, 3])
})
