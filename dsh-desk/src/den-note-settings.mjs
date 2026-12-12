import { denCompileNoteSnippets, denNoteReplacementDefault, denReadNoteDeclarations } from './den-note-engine.mjs'
import { DEN_SUITE_DEFAULTS } from './den-note-suite-defaults.mjs'
import { DEN_NOTE_MATH_INPUT_DEFAULTS } from './den-note-math-input.mjs'

const DEN_NOTE_SETTINGS_KEY = 'koishi.desk.noteSnippets.v1'
const DEN_NOTE_PROFILE_KEY = 'koishi.desk.noteProfile.v1'
const denNoteMathNames = Object.keys(DEN_NOTE_MATH_INPUT_DEFAULTS)
const denNoteSimpleRuleFields = new Set(['id', 'trigger', 'replacement', 'options', 'description'])

export const DEN_NOTE_SETTINGS_I18N = {
  zh: { fileMath_concealEnabled: '简写数学符号', fileMath_mathPreviewEnabled: '编辑时预览',
    fileMathSelect: '选中公式', fileMathBox: '框住公式', fileMathNoSelection: '光标不在可编辑的公式内',
    fileSnippetSettings: '数学片段', fileSnippetError: '片段配置无效', fileMath_autofractionEnabled: '自动分式', fileMath_taboutEnabled: 'Tab 跳出', fileMath_matrixShortcutsEnabled: '矩阵键位', fileMath_autoEnlargeBrackets: '自动放大括号', noteRules: '片段', noteBehavior: '编辑行为', noteRulesSource: '配置源码', noteSearchRules: '搜索片段',
    noteAllRules: '全部', notePersonalRules: '我的片段', noteDefaultRules: '默认片段', noteDisabledRules: '已停用', noteRuleNew: '新建',
    noteRulePersonal: '个人', noteRuleDefault: '默认', noteRuleOverride: '覆盖默认', noteRuleOverridden: '已覆盖', noteRuleDisabled: '已停用',
    noteRuleTrigger: '触发词', noteRuleReplacement: '替换内容', noteRuleOptions: '选项', noteRuleDescription: '名称', noteRuleComplex: '规则源码',
    noteRuleDisable: '停用', noteRuleRestore: '恢复', noteRuleDelete: '移除', noteRuleEdit: '覆盖默认', noteRuleFields: '字段',
    noteRuleScope: '范围', noteScopeAll: '不限', noteScopeMath: '公式', noteScopeText: '正文', noteScopeInline: '行内公式', noteScopeBlock: '块公式',
    noteScopeMathText: '公式内文本', noteScopeCode: '代码块', noteScopeInlineCode: '行内代码', noteScopeMixed: '组合范围',
    noteRuleAuto: '自动展开', noteRuleWord: '完整单词', noteRuleFlags: '选项标志', noteRuleDiscard: '放弃此项', noteDiscard: '放弃修改',
    noteClose: '关闭', noteMissingReplacement: '请输入替换内容', noteOnlyRaw: '此规则仅支持源码编辑', noteMissingTrigger: '请输入触发词', noteInvalidTrigger: '触发词无效', noteInvalidOptions: '标志无效或重复', noteInvalidPattern: '不支持此正则表达式',
    noteInvalidRule: '需要一条声明式规则', noteDuplicateId: '片段 ID 重复', noteInvalidVisual: '选区片段需要单个字符或按键，不能使用正则',
    noteRuleBuiltin: '内置动态规则', noteRuleNoMatches: '无匹配片段', noteRuleEmpty: '未选中片段',
    noteDefaultsEnabled: '启用 LaTeX Suite 默认片段', noteResetBehavior: '恢复默认行为',
    noteImport: '导入…', noteImportMerge: '合并', noteImportReplace: '替换', noteImportReview: '待导入', noteImportFailed: '无法导入此配置',
    noteImported: '已加入草稿', noteSkipped: '未导入', noteChanged: '有未保存的修改', noteSaved: '已保存', noteSettingsChangedElsewhere: '配置已在别处修改', noteMergeDraft: '合并草稿', noteReloadSaved: '载入已保存配置', noteRestoreDraft: '取回草稿', noteMerged: '已合并 · 请检查后保存', noteMergedConflicts: '冲突项保留草稿 · 请检查后保存',
    fileMath_autofractionSymbol: '自动分式命令', fileMath_autofractionBreakingChars: '分式断点',
    fileMath_matrixShortcutsEnvNames: '矩阵环境', fileMath_matrixShortcutsMacroNames: '矩阵宏',
    fileMath_taboutExitEquationOnlyOnEOL: '仅在行尾跳出公式', fileMath_taboutClosingSymbols: '跳转分隔符',
    fileMath_autoEnlargeBracketsSpace: '放大括号时加空格', fileMath_autoEnlargeBracketsTriggers: '括号放大命令',
    'fileMath_autoDelete$': '成对删除 $', fileMath_colorPairedBracketsEnabled: '成对括号配色',
    fileMath_highlightCursorBracketsEnabled: '高亮当前括号', fileMath_highlightDollarEnabled: '高亮 $', fileMath_concealLinewise: '显示光标所在行源码',
    fileMath_concealVulgarFractions: '数字分式用单字符显示', fileMath_mathPreviewPositionIsAbove: '行内公式在光标上方预览', fileMath_mathPreviewBelowEditedBlock: '块公式下方预览',
  },
  en: { fileMath_concealEnabled: 'Conceal LaTeX symbols', fileMath_mathPreviewEnabled: 'Preview while editing',
    fileMathSelect: 'Select equation', fileMathBox: 'Box equation', fileMathNoSelection: 'The cursor is not in an editable equation',
    fileSnippetSettings: 'Math snippets', fileSnippetError: 'Invalid snippet configuration', fileMath_autofractionEnabled: 'Auto-fraction', fileMath_taboutEnabled: 'Tab out', fileMath_matrixShortcutsEnabled: 'Matrix shortcuts', fileMath_autoEnlargeBrackets: 'Enlarge brackets', noteRules: 'Snippets', noteBehavior: 'Editor behavior', noteRulesSource: 'Configuration source', noteSearchRules: 'Search snippets',
    noteAllRules: 'All', notePersonalRules: 'My snippets', noteDefaultRules: 'Defaults', noteDisabledRules: 'Disabled', noteRuleNew: 'New',
    noteRulePersonal: 'Personal', noteRuleDefault: 'Default', noteRuleOverride: 'Overrides default', noteRuleOverridden: 'Overridden', noteRuleDisabled: 'Disabled',
    noteRuleTrigger: 'Trigger', noteRuleReplacement: 'Replacement', noteRuleOptions: 'Options', noteRuleDescription: 'Name', noteRuleComplex: 'Rule source',
    noteRuleDisable: 'Disable', noteRuleRestore: 'Restore', noteRuleDelete: 'Remove', noteRuleEdit: 'Override default', noteRuleFields: 'Fields',
    noteRuleScope: 'Scope', noteScopeAll: 'All', noteScopeMath: 'Math', noteScopeText: 'Text', noteScopeInline: 'Inline math', noteScopeBlock: 'Display math',
    noteScopeMathText: 'Text in math', noteScopeCode: 'Code block', noteScopeInlineCode: 'Inline code', noteScopeMixed: 'Combined',
    noteRuleAuto: 'Auto-expand', noteRuleWord: 'Whole words', noteRuleFlags: 'Option flags', noteRuleDiscard: 'Discard rule edits', noteDiscard: 'Discard changes',
    noteClose: 'Close', noteMissingReplacement: 'Enter a replacement', noteOnlyRaw: 'This rule requires source editing', noteMissingTrigger: 'Enter a trigger', noteInvalidTrigger: 'Invalid trigger', noteInvalidOptions: 'Unknown or duplicate flag', noteInvalidPattern: 'Unsupported regular expression',
    noteInvalidRule: 'Expected one declarative rule', noteDuplicateId: 'Duplicate snippet ID', noteInvalidVisual: 'Selection snippets require one character or key, not a regex',
    noteRuleBuiltin: 'Built-in dynamic rule', noteRuleNoMatches: 'No matching snippets', noteRuleEmpty: 'No snippet selected',
    noteDefaultsEnabled: 'Use LaTeX Suite defaults', noteResetBehavior: 'Reset behavior',
    noteImport: 'Import…', noteImportMerge: 'Merge', noteImportReplace: 'Replace', noteImportReview: 'Ready to import', noteImportFailed: 'Could not import this configuration',
    noteImported: 'Added to draft', noteSkipped: 'Not imported', noteChanged: 'Unsaved changes', noteSaved: 'Saved', noteSettingsChangedElsewhere: 'Settings changed elsewhere', noteMergeDraft: 'Merge draft', noteReloadSaved: 'Load saved settings', noteRestoreDraft: 'Restore draft', noteMerged: 'Merged · review and save', noteMergedConflicts: 'Draft kept where changes conflict · review and save',
    fileMath_autofractionSymbol: 'Auto-fraction command', fileMath_autofractionBreakingChars: 'Fraction break characters',
    fileMath_matrixShortcutsEnvNames: 'Matrix environments', fileMath_matrixShortcutsMacroNames: 'Matrix macros',
    fileMath_taboutExitEquationOnlyOnEOL: 'Leave math only at end of line', fileMath_taboutClosingSymbols: 'Tab-out delimiters',
    fileMath_autoEnlargeBracketsSpace: 'Space inside enlarged brackets', fileMath_autoEnlargeBracketsTriggers: 'Bracket enlargement commands',
    'fileMath_autoDelete$': 'Delete paired $', fileMath_colorPairedBracketsEnabled: 'Color paired brackets',
    fileMath_highlightCursorBracketsEnabled: 'Highlight current brackets', fileMath_highlightDollarEnabled: 'Highlight $', fileMath_concealLinewise: 'Reveal source on the current line',
    fileMath_concealVulgarFractions: 'Use single-glyph numeric fractions', fileMath_mathPreviewPositionIsAbove: 'Preview inline math above the caret', fileMath_mathPreviewBelowEditedBlock: 'Preview below the edited block',
  },
}

// Import and the form use the same persistent shape. Values unknown to
// this build are never executed.
function denNoteMathSettings(patch, fallback = DEN_NOTE_MATH_INPUT_DEFAULTS) {
  const math = {}
  for (const name of denNoteMathNames) {
    const kind = DEN_NOTE_MATH_INPUT_DEFAULTS[name]
    const value = patch?.[name]
    const normalized = Array.isArray(kind) && typeof value === 'string' ? value.split(',').map(item => item.trim()).filter(Boolean) : value
    const valid = typeof kind === 'boolean' ? typeof normalized === 'boolean'
      : Array.isArray(kind) ? Array.isArray(normalized) && normalized.every(entry => typeof entry === 'string' && !/[\u0000\r\n]/u.test(entry))
        : typeof normalized === 'string' && !/[\u0000\r\n]/u.test(normalized)
    const item = valid ? normalized : fallback[name] ?? kind
    math[name] = Array.isArray(item) ? Object.freeze([...item]) : item
  }
  return Object.freeze(math)
}

export function createDenNotePrefs(storage, events = globalThis.window) {
  let originalProfile, originalLegacy, usesLegacy = true, snapshot
  const listeners = new Set()
  const notify = () => { for (const listener of [...listeners]) listener() }
  const failure = message => ({ error: { message } })
  function reload() {
    let rawProfile, legacy
    try {
      if (!storage) return failure('storageFailed')
      rawProfile = storage.getItem(DEN_NOTE_PROFILE_KEY) ?? null
      legacy = storage.getItem(DEN_NOTE_SETTINGS_KEY) ?? null
    } catch { return failure('storageFailed') }
    if (snapshot && rawProfile === originalProfile && (!usesLegacy || legacy === originalLegacy)) return { snapshot }
    let profile
    try { profile = JSON.parse(rawProfile ?? 'null') } catch { /* Keep legacy available; never write on load. */ }
    usesLegacy = typeof profile?.source !== 'string'
    const source = (usesLegacy ? legacy : profile.source) ?? ''
    const math = denNoteMathSettings(profile?.math)
    const importId = typeof profile?.importId === 'string' && profile.importId && profile.importId.length <= 128 ? profile.importId : null
    originalProfile = rawProfile; originalLegacy = legacy
    const pristine = rawProfile === null && legacy === null
    snapshot = Object.freeze({ source, math, importId, pristine, ...denCompileNoteSnippets(source || '[]') })
    notify()
    return { snapshot }
  }
  const storageChanged = event => {
    if (event.storageArea === storage && (event.key === null || event.key === DEN_NOTE_PROFILE_KEY || event.key === DEN_NOTE_SETTINGS_KEY)) reload()
  }
  reload()
  snapshot ??= Object.freeze({ source: '', math: denNoteMathSettings(), importId: null, pristine: false, ...denCompileNoteSnippets('[]') })
  return {
    getSnapshot: () => snapshot, reload,
    subscribe(fn) {
      if (!listeners.size) events?.addEventListener?.('storage', storageChanged)
      listeners.add(fn)
      reload() // Cover edits while this store had no subscribers.
      return () => { if (listeners.delete(fn) && !listeners.size) events?.removeEventListener?.('storage', storageChanged) }
    },
    set(next, settings = snapshot.math, { expected = snapshot, importId = snapshot.importId } = {}) {
      const loaded = reload()
      if (loaded.error) return loaded
      if (expected !== snapshot) return failure('noteSettingsChangedElsewhere')
      if (importId !== null && (typeof importId !== 'string' || !importId || importId.length > 128)) return failure('noteImportFailed')
      if (typeof next !== 'string') return failure('Invalid snippet source')
      const result = denCompileNoteSnippets(next.trim() ? next : '[]')
      if (result.error) return result
      const math = denNoteMathSettings(settings)
      try {
        const serialized = JSON.stringify({ source: next, math, importId })
        storage.setItem(DEN_NOTE_PROFILE_KEY, serialized)
        originalProfile = serialized; usesLegacy = false
      } catch { return failure('storageFailed') }
      snapshot = Object.freeze({ source: next, math, importId, pristine: false, ...result })
      notify()
      return result
    },
  }
}

const denRuleTrigger = rule => typeof rule.trigger === 'string' ? rule.trigger : rule.trigger?.pattern ?? ''
const denRuleSignature = rule => {
  if (denNoteReplacementDefault(rule)) return 'default:' + rule.id
  const options = new Set((rule.options ?? '').replace(/m/gu, 'Mn'))
  const regex = options.delete('r') || typeof rule.trigger === 'object'
  const qualifier = value => Array.isArray(value) ? value.map(item => JSON.stringify(item)).sort() : value ?? null
  return JSON.stringify([denRuleTrigger(rule), regex, [...options].sort(), [...(rule.flags || rule.trigger?.flags || '')].sort(),
    rule.triggerKey?.toLowerCase() || '', rule.triggerAfter ?? null, rule.language ?? '', qualifier(rule.excludedMacros),
    qualifier(rule.includedMacros), qualifier(rule.excludedEnvironments), qualifier(rule.includedPaths),
    Object.entries(rule.context ?? {}).sort(([left], [right]) => left.localeCompare(right))])
}
const denProfileSource = profile => JSON.stringify(profile, null, 2)
const denSettingsSame = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b)

// Do not silently reformat a handwritten source draft. Merge semantics apply to
// the individual behavior fields and whole declarations; an overlapping edit
// keeps the draft's value for review, not an implicit write to storage.
export function denRebaseNoteSettings(base, draft, saved) {
  let conflicts = 0
  const choose = (prior, mine, latest) => {
    if (denSettingsSame(prior, mine)) return latest
    if (!denSettingsSame(prior, latest) && !denSettingsSame(mine, latest)) conflicts++
    return mine
  }
  const math = Object.fromEntries(denNoteMathNames.map(key => [key, choose(base.math[key], draft.math[key], saved.math[key])]))
  let source
  if (draft.source === base.source || saved.source === base.source || draft.source === saved.source) source = choose(base.source, draft.source, saved.source)
  else {
    try {
      const [prior, mine, latest] = [base.source, draft.source, saved.source].map(text => denReadNoteDeclarations(text))
      const joinRecord = (a = {}, b = {}, c = {}) => Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b), ...Object.keys(c)])]
        .map(key => [key, choose(a[key], b[key], c[key])]).filter(([, value]) => value !== undefined))
      const key = row => row.id ? `id:${row.id}` : denRuleSignature(row)
      const toIndex = rows => {
        const index = new Map(rows.map(row => [key(row), row]))
        if (index.size !== rows.length) throw Error('Ambiguous rule order')
        return index
      }
      const [a, b, c] = [prior, mine, latest].map(data => toIndex(data.rules ?? []))
      const order = index => [...index.keys()].filter(id => a.has(id) && b.has(id) && c.has(id))
      const ordered = choose(order(a), order(b), order(c))
      const rules = [...new Set([...ordered, ...c.keys(), ...b.keys(), ...a.keys()])]
        .map(id => choose(a.get(id), b.get(id), c.get(id))).filter(Boolean)
      const { rules: _a, variables: aVars, ...aRest } = prior
      const { rules: _b, variables: bVars, ...bRest } = mine
      const { rules: _c, variables: cVars, ...cRest } = latest
      const merged = denProfileSource({ ...joinRecord(aRest, bRest, cRest), variables: joinRecord(aVars, bVars, cVars), rules })
      if (denCompileNoteSnippets(merged).error) throw Error('Conflicting declarations')
      source = merged
    } catch { conflicts++; source = draft.source }
  }
  return { source, math, conflicts }
}

const denRuleShownTrigger = rule => {
  rule = denNoteReplacementDefault(rule) ?? rule
  return typeof rule.trigger === 'string' ? rule.trigger : rule.trigger?.pattern ? `/${rule.trigger.pattern}/${rule.trigger.flags ?? ''}` : rule.triggerKey ?? ''
}
const denRuleText = row => typeof row.replacement === 'string' ? row.replacement : row.replacement && JSON.stringify(row.replacement)

const scopes = { m: 'noteScopeMath', n: 'noteScopeInline', M: 'noteScopeBlock', t: 'noteScopeText', T: 'noteScopeMathText', c: 'noteScopeCode', C: 'noteScopeInlineCode', '': 'noteScopeAll' }
export function denNoteRuleScope(options = '') {
  const flags = [...options].filter(c => Object.hasOwn(scopes, c)).join('')
  if (flags.includes('M') && flags.includes('n') && /^[Mnm]+$/u.test(flags)) return 'm'
  return flags.length > 1 ? 'mixed' : flags
}

// A field changes only its own letters. Unknown, repeated and advanced flags
// remain visible in the text field; validation still belongs to the engine.
export function denNoteRuleOptions(options = '', field, value) {
  if (field === 'scope' && Object.hasOwn(scopes, value)) return value + options.replace(/[tmMnTcC]/gu, '')
  if (field !== 'A' && field !== 'w') return options
  return value ? options.includes(field) ? options : options + field : options.replaceAll(field, '')
}

// The parser accepts data, not necessarily a usable profile. Never render
// malformed collections as rows; leave the original source in the editor.
export function denNoteSettingsProfile(source, readProfile) {
  if (!source.trim()) return { profile: { defaults: true, rules: [] } }
  const { error } = denCompileNoteSnippets(source)
  if (error) return { error }
  const result = readProfile ? readProfile(source) : { profile: denReadNoteDeclarations(source) }
  // Disabled declarations need no executable body, but their labels must
  // still be text before rendering or searching the dormant entry.
  if (result.profile?.rules?.some(rule => rule.disabled && ['id', 'description', 'triggerKey', 'options'].some(key =>
    rule[key] !== undefined && typeof rule[key] !== 'string'))) return { error: { message: 'noteInvalidRule' } }
  if (typeof result.profile?.disabled === 'string') return { profile: { ...result.profile, disabled: [result.profile.disabled] } }
  return result
}

export function denNoteRuleEditor(row, showOverride = false) {
  const original = row && (row.index === undefined ? row.rule : denNoteReplacementDefault(row.rule))
  const draft = !row ? { trigger: '', replacement: '', options: 'mA' }
    : row.index === undefined ? { id: original.id, replacement: original.replacement ?? '' } : row.rule
  const complex = !original && typeof draft.trigger !== 'string' || typeof draft.replacement !== 'string'
    || Object.keys(draft).some(key => !denNoteSimpleRuleFields.has(key)) || typeof (draft.options ?? '') !== 'string'
  const dynamic = !showOverride && row?.index === undefined ? original?.handler : undefined
  return { key: row?.key, index: row?.index, draft, original, complex, dynamic }
}

// Folding a field editor into a draft is not a preference write. Switches,
// merge and Save must all validate the *same* complete profile (variables,
// default overrides, disabled rules and raw declarations included).
export function denNoteEditedProfile(profile, edit) {
  if (!edit) return { profile }
  let row = edit.draft
  if (edit.raw !== undefined) {
    try {
      const data = denReadNoteDeclarations('[' + edit.raw + ']')
      if (data.rules.length !== 1) return { error: { message: 'noteInvalidRule' } }
      row = data.rules[0]
    } catch (error) { return { error: { message: error.message, offset: error.offset } } }
  } else if (!edit.complex && !edit.original && !row.trigger) return { error: { message: 'noteMissingTrigger' } }
  // Leaving a half-filled form must not turn typing a trigger into deletion.
  // Preserve existing rules and intentional empty replacements in source mode.
  if (edit.index === undefined && edit.raw === undefined && !row.replacement) {
    return { error: { message: 'noteMissingReplacement' } }
  }
  const rules = [...(profile.rules ?? [])]
  const index = edit.index ?? rules.length
  rules[index] = row
  const modified = { ...profile, rules }
  const { error } = denCompileNoteSnippets(denProfileSource(modified))
  return error ? { error } : { profile: modified, index }
}

export function denNoteRuleFields(profile, edit) {
  const parsed = denNoteEditedProfile(profile, edit)
  if (parsed.error) return parsed
  const fields = denNoteRuleEditor({ key: edit.key, index: parsed.index, rule: parsed.profile.rules[parsed.index] })
  return fields.complex ? { error: { message: 'noteOnlyRaw' } } : { edit: { ...fields, index: edit.index } }
}

export function denSaveNoteSettings(prefs, { base, source, math, ruleEdit }, profile) {
  const edited = ruleEdit && denNoteEditedProfile(profile, ruleEdit)
  if (edited?.error) return edited
  const result = prefs.set(edited ? denProfileSource(edited.profile) : source, math, { expected: base })
  return result.error ? result : { snapshot: prefs.getSnapshot(), edited }
}

// The plugin page and ⌘N dialog may coexist. Keep separate, in-memory drafts
// and their original CAS snapshots, never a new storage key or a stale write.
const pendingSettings = new WeakMap()
export function denNoteSettingsDrafts(prefs, embedded) {
  if (!pendingSettings.has(prefs)) pendingSettings.set(prefs, { page: {}, dialog: {} })
  return pendingSettings.get(prefs)[embedded ? 'page' : 'dialog']
}

export function denNoteSettingsRows(profile, query = '', filter = 'all') {
  const personal = profile.rules ?? []
  const blocked = typeof profile.disabled === 'string' ? [profile.disabled] : profile.disabled ?? []
  if (!Array.isArray(personal) || !Array.isArray(blocked)) return []
  const overrideIds = new Set(personal.map(row => row.id).filter(Boolean))
  const disabled = new Set([...blocked, ...personal.filter(row => row.disabled).map(denRuleTrigger)])
  const defaultIds = new Set(DEN_SUITE_DEFAULTS.map(row => row.id))
  const rows = [
    ...personal.map((rule, index) => ({ key: `p${index}`, rule, index, status: rule.disabled ? 'disabled' : defaultIds.has(rule.id) ? 'override' : 'personal' })),
    ...DEN_SUITE_DEFAULTS.map(rule => ({ key: rule.id, rule, status: overrideIds.has(rule.id) ? 'overridden'
      : profile.defaults === false || disabled.has(rule.id) || disabled.has(denRuleTrigger(rule)) ? 'disabled' : 'default' })),
  ]
  const exact = query.trim(), needles = exact.toLocaleLowerCase().split(/\s+/u)
  const matches = rows.filter(({ rule, index, status }) => {
    if ((filter === 'personal' && index === undefined) || (filter === 'default' && index !== undefined) || (filter === 'disabled' && !['disabled', 'overridden'].includes(status))) return false
    if (!exact) return true
    const original = denNoteReplacementDefault(rule) ?? rule
    const searchable = [rule.id, denRuleShownTrigger(rule), original.triggerKey, original.options, rule.description ?? original.description, denRuleText(rule)].filter(Boolean).join('\n').toLocaleLowerCase()
    return needles.every(part => searchable.includes(part))
  })
  const rank = row => {
    const trigger = denRuleShownTrigger(row.rule)
    return trigger === exact ? 0 : trigger.toLocaleLowerCase() === needles[0] ? 1 : trigger.startsWith(exact) ? 2 : 3
  }
  return exact ? matches.sort((a, b) => rank(a) - rank(b)) : matches
}

export function denNoteToggleDefault(profile, id, enable) {
  const original = DEN_SUITE_DEFAULTS.find(row => row.id === id)
  if (!original) return profile
  const trigger = denRuleTrigger(original)
  const disabled = new Set(profile.disabled ?? [])
  let rules = profile.rules ?? []
  if (!enable) disabled.add(id)
  else {
    if (profile.defaults === false) return profile
    disabled.delete(id)
    // A disabled trigger may match multiple defaults. Restore only this ID.
    if (trigger && (disabled.delete(trigger) || rules.some(rule => rule.disabled && denRuleTrigger(rule) === trigger))) {
      for (const other of DEN_SUITE_DEFAULTS) if (other.id !== id && denRuleTrigger(other) === trigger) disabled.add(other.id)
      rules = rules.filter(rule => !(rule.disabled && denRuleTrigger(rule) === trigger))
    }
    rules = rules.filter(rule => rule.id !== id)
  }
  return { ...profile, disabled: [...disabled], rules }
}

export function denMergeNoteSettingsProfiles(current, imported) {
  const rules = [...(current.rules ?? [])]
  const ids = new Set(rules.map(rule => rule.id).filter(Boolean))
  const signatures = new Set(rules.map(denRuleSignature))
  let skipped = 0, added = 0
  for (const rule of imported.rules ?? []) {
    const signature = denRuleSignature(rule)
    if ((rule.id && ids.has(rule.id)) || signatures.has(signature)) { skipped++; continue }
    rules.push(rule); signatures.add(signature); if (rule.id) ids.add(rule.id)
    added++
  }
  return { profile: { ...imported, ...current, defaults: current.defaults ?? imported.defaults,
    variables: { ...imported.variables, ...current.variables }, disabled: [...new Set([...(current.disabled ?? []), ...(imported.disabled ?? [])])],
    ...(current.macros || imported.macros ? { macros: [...new Set([...(current.macros ?? []), ...(imported.macros ?? [])])] } : {}), rules }, added, skipped }
}

export async function denReadNoteSettingsImport(file, { importProfile, readProfile }) {
  if (!file || !Number.isInteger(file.size) || file.size < 1 || typeof file.text !== 'function') return { error: { message: 'noteImportFailed' } }
  try {
    const content = await file.text()
    if (typeof content !== 'string') return { error: { message: 'noteImportFailed' } }
    let json
    try { json = JSON.parse(content) } catch { /* Optional portable envelope; declarative syntax goes to the safe parser. */ }
    if (typeof json?.source === 'string') {
      const error = denCompileNoteSnippets(json.source).error
      if (error) return { error }
      return { ...readProfile(json.source), math: json.math, name: file.name }
    }
    const original = readProfile(content)
    if (original.profile && !denCompileNoteSnippets(content).error) return { ...original, name: file.name }
    const imported = await importProfile?.(content)
    if (typeof imported?.source !== 'string' || imported.error) {
      const failure = imported?.error ?? original.error
      return { error: failure?.message ? failure : { message: 'noteImportFailed', ...(failure?.code ? { code: failure.code } : {}),
        ...(Array.isArray(failure?.skipped) ? { skipped: failure.skipped.length } : {}) } }
    }
    return { ...readProfile(imported.source), math: imported.math, summary: imported.summary, name: file.name }
  } catch { return { error: { message: 'noteImportFailed' } } }
}

function denNoteIssueText({ message, index, offset, code, skipped }, tr) {
  if (message === 'storageFailed' || message === 'fileMathNoSelection' || message.startsWith('note')) {
    return [tr(message), code, skipped].filter(Boolean).join(' · ')
  }
  const key = message.startsWith('Supported options:') ? 'noteInvalidOptions'
    : message === 'Invalid snippet trigger' ? 'noteInvalidTrigger'
      : message === 'Duplicate snippet ID' ? 'noteDuplicateId'
        : message.startsWith('Visual snippets') ? 'noteInvalidVisual'
          : message.includes('regular expression') ? 'noteInvalidPattern' : null
  return `${tr('fileSnippetError')}${Number.isInteger(index ?? offset) ? ' · ' + (index ?? offset) : ''}: ${key ? tr(key) : message}`
}

const DEN_MATH_SETTINGS_CSS = `
.kden-dialog.kden-note-settings-dialog{width:min(900px,calc(100vw - 48px));max-width:900px;max-height:calc(100dvh - 48px);padding:0;overflow:auto}
.kden-math-settings{display:flex;flex-direction:column;gap:14px;color:var(--dsw-alias-label-primary);box-sizing:border-box;min-width:0;padding:18px 20px;width:100%}
.kden-math-settings h2,.kden-math-settings h3{margin:0;line-height:1.3}
.kden-math-settings h2{font-size:17px;font-weight:650}.kden-math-settings h3{font-size:13px;font-weight:620}
.kden-math-settings .kden-btn{font:inherit;font-size:12px;min-height:29px;padding:3px 8px;border:0;border-radius:5px;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer}
.kden-math-settings .kden-btn:not(:disabled):is(:hover,:focus-visible){background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.kden-math-settings .kden-btn:disabled{opacity:.45;cursor:default}.kden-math-settings .kden-btn.kden-primary{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font-weight:600}
.kden-math-settings button:focus-visible,.kden-math-settings input:focus-visible,.kden-math-settings textarea:focus-visible{outline:2px solid var(--dsw-alias-border-l2);outline-offset:1px}
.kden-math-settings input[type=checkbox]{width:14px;height:14px;margin:0;accent-color:var(--dsw-alias-brand-primary)}
.kden-math-top,.kden-math-footer,.kden-math-actions{display:flex;align-items:center;gap:6px;flex-wrap:wrap}.kden-math-grow{flex:1}
.kden-math-tabs{display:flex;gap:4px;border-bottom:1px solid var(--dsw-alias-border-l1);padding-bottom:6px}
.kden-math-settings button[aria-pressed=true]{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font-weight:600}
.kden-math-browser{display:grid;grid-template-columns:minmax(186px,0.78fr) minmax(0,1.22fr);gap:14px;min-height:0}
.kden-math-rail{display:flex;flex-direction:column;min-width:0;gap:6px}.kden-math-filters{display:flex;gap:2px;flex-wrap:wrap}.kden-math-filters button{font-size:11px}
.kden-math-list{margin:0;padding:3px;list-style:none;overflow:auto;min-height:110px;max-height:clamp(160px,40dvh,430px);border:1px solid var(--dsw-alias-border-l1);border-radius:7px}
.kden-math-row{display:flex;flex-direction:column;align-items:flex-start;gap:2px;width:100%;padding:5px 7px!important;text-align:left;white-space:nowrap;overflow:hidden}
.kden-math-row span,.kden-math-row code{max-width:100%;overflow:hidden;text-overflow:ellipsis}.kden-math-row code{font-size:12px}
.kden-math-status,.kden-math-muted{font-size:11px;color:var(--dsw-alias-label-secondary)}.kden-math-status[role=alert]{color:var(--dsw-alias-state-error-primary)}
.kden-math-detail,.kden-math-section{min-width:0;display:grid;gap:10px;align-content:start}.kden-math-detail{padding:10px;border:1px solid var(--dsw-alias-border-l1);border-radius:7px;min-height:145px}
.kden-math-title{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.kden-math-settings label{display:grid;gap:4px;font-size:12px;color:var(--dsw-alias-label-secondary)}
.kden-math-settings input:not([type=checkbox]):not([type=file]),.kden-math-settings textarea{width:100%;box-sizing:border-box;padding:6px 8px;border-radius:5px;border:1px solid var(--dsw-alias-border-l1);font:inherit;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-base)}
.kden-math-settings textarea{font:12px/1.45 var(--ds-font-family-code,monospace);resize:vertical;tab-size:2}.kden-math-settings textarea:read-only{color:var(--dsw-alias-label-secondary)}
.kden-math-setting-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(180px,100%),1fr));gap:10px 14px}.kden-math-settings label.kden-math-switch{display:flex;align-items:center;gap:6px}
.kden-math-footer{padding-top:9px;border-top:1px solid var(--dsw-alias-border-l1);justify-content:flex-end}
.kden-math-import{padding:8px 9px;border:1px solid var(--dsw-alias-border-l1);border-radius:6px}.kden-math-import-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;max-width:28ch}
.kden-math-settings{container:den-math / inline-size}.kden-math-settings :is(label,input,textarea,select,.kden-math-grow){min-width:0}.kden-math-actions label.kden-math-grow{flex-basis:108px}
.kden-math-settings select{font:inherit;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-base);border:1px solid var(--dsw-alias-border-l1);border-radius:5px;padding:5px;min-height:30px}
.kden-math-settings select:focus-visible{outline:2px solid var(--dsw-alias-border-l2)}.kden-math-settings [aria-invalid=true]{outline:1px solid var(--dsw-alias-state-error-primary)}
.kden-math-settings summary{cursor:pointer;color:var(--dsw-alias-label-secondary);font-size:12px}.kden-math-settings summary+label{margin-top:6px}
.kden-math-tabs{flex-wrap:wrap}.kden-math-status{overflow-wrap:anywhere}.kden-math-detail,.kden-math-rail{grid-template-columns:minmax(0,1fr)}.kden-math-options{display:flex;align-items:center;gap:8px 14px;flex-wrap:wrap}
@container den-math (max-width:535px){.kden-math-browser{grid-template-columns:minmax(0,1fr)}.kden-math-list{min-height:64px;max-height:min(145px,23dvh)}}
@media(max-width:570px){.kden-math-settings{padding:12px}.kden-note-settings-dialog{width:calc(100vw - 22px);max-height:calc(100dvh - 22px)}}
`

export function createDenNoteSettingsView(React, { prefs, actions, noteCommands, importProfile, readProfile } = {}) {
  const { createElement: h, useMemo, useRef, useState, useLayoutEffect, useSyncExternalStore } = React
  const parse = source => denNoteSettingsProfile(source, readProfile)
  const origin = (row, tr) => {
    const from = tr(row.index === undefined ? 'noteRuleDefault' : 'noteRulePersonal')
    const state = { override: 'noteRuleOverride', overridden: 'noteRuleOverridden', disabled: 'noteRuleDisabled' }[row.status]
    return state ? `${from} · ${tr(state)}` : from
  }

  return function NoteSettings({ t, boardId, embedded = false, onClose }) {
    const dialog = useRef(null), pick = useRef(null), list = useRef(null), importGeneration = useRef(0)
    const search = useRef(null), editor = useRef(null), focusEditor = useRef(false)
    const saved = useSyncExternalStore(prefs.subscribe, prefs.getSnapshot)
    const cache = denNoteSettingsDrafts(prefs, embedded), initial = cache.draft
    const [base, setBase] = useState(initial?.base ?? saved)
    const [source, setSource] = useState(initial?.source ?? saved.source)
    const [math, setMath] = useState(initial?.math ?? saved.math)
    const [tab, setTab] = useState(() => initial?.tab ?? (parse(saved.source).profile ? 'rules' : 'source'))
    const [filter, setFilter] = useState(initial?.filter ?? 'all'), [query, setQuery] = useState(initial?.query ?? '')
    const [selected, setSelected] = useState(initial?.selected ?? '')
    const [ruleEdit, setRuleEdit] = useState(initial?.ruleEdit ?? null)
    const [rawRule, setRawRule] = useState(initial?.rawRule ?? false)
    const [overrideKey, setOverrideKey] = useState('')
    const [staged, setStaged] = useState(initial?.staged ?? null)
    const [error, setError] = useState(initial ? initial.error : saved.error)
    const [notice, setNotice] = useState('')
    const [retained, setRetained] = useState(cache.retained ?? null)
    const [importing, setImporting] = useState(false)
    const locale = t('cancel') === '取消' ? 'zh' : 'en'
    const tr = key => { const text = t(key); return text && text !== key ? text : DEN_NOTE_SETTINGS_I18N[locale][key] ?? key }
    const close = () => onClose ? onClose() : !embedded && actions?.dismiss()
    const dirty = source !== base.source || !denSettingsSame(math, base.math) || !!ruleEdit
    const changedElsewhere = (dirty || staged) && base !== saved
    const { profile, error: parseError } = useMemo(() => parse(source), [source])
    const commands = boardId ? noteCommands?.get(boardId) : null

    useLayoutEffect(() => {
      if (embedded) return () => { importGeneration.current++ }
      const node = dialog.current
      try { node.showModal() } catch { close(); return }
      return () => { importGeneration.current++; if (node.open) node.close() }
    }, [embedded])
    useLayoutEffect(() => {
      if (base === saved || dirty || staged || importing) return
      setBase(saved); setSource(saved.source); setMath(saved.math); setError(saved.error); setRawRule(false); setNotice('')
    }, [base, saved, dirty, staged, importing])

    const update = next => { setSource(denProfileSource(next)); setNotice(''); setError(null) }
    const captureDraft = () => ({ base, source, math, ruleEdit, staged, rawRule, tab, selected, query, filter, error })
    useLayoutEffect(() => {
      cache.draft = dirty || staged ? captureDraft() : null
      cache.retained = retained
      if (focusEditor.current) { focusEditor.current = false; editor.current?.focus() }
    })
    const profileWithEdit = () => profile ? denNoteEditedProfile(profile, ruleEdit) : { error: parseError }
    const foldRule = () => {
      if (ruleEdit) {
        const next = profileWithEdit()
        if (next.error) { setError(next.error); return false }
        update(next.profile); setSelected('p' + next.index); setRuleEdit(null)
      }
      setRawRule(false); setOverrideKey('')
      return true
    }
    const addRule = () => {
      if (!foldRule()) return
      setRuleEdit(denNoteRuleEditor()); setSelected(''); setError(null); setNotice('')
      focusEditor.current = true
    }
    const choose = key => {
      if (ruleEdit?.key !== key && !foldRule()) return false
      setSelected(key)
      return true
    }
    const loadSaved = () => {
      const { snapshot, error } = prefs.reload()
      if (error) { setError(error); return }
      if (dirty || staged) setRetained(captureDraft())
      setBase(snapshot); setSource(snapshot.source); setMath(snapshot.math); setError(snapshot.error)
      setRuleEdit(null); setStaged(null); setRawRule(false); setNotice(''); setSelected('')
      if (!parse(snapshot.source).profile) setTab('source')
    }
    const restoreDraft = () => {
      const previous = retained
      if (!previous) return
      setRetained(dirty || staged ? captureDraft() : null)
      setBase(previous.base); setSource(previous.source); setMath(previous.math); setRuleEdit(previous.ruleEdit)
      setStaged(previous.staged); setRawRule(previous.rawRule); setTab(previous.tab); setSelected(previous.selected)
      setQuery(previous.query); setFilter(previous.filter); setError(previous.error); setNotice('')
    }
    const mergeDraft = () => {
      const { snapshot, error } = prefs.reload()
      if (error) { setError(error); return }
      let nextSource = source
      if (ruleEdit) {
        const next = profileWithEdit()
        if (next.error) { setError(next.error); return }
        nextSource = denProfileSource(next.profile)
      }
      const merged = denRebaseNoteSettings(base, { source: nextSource, math }, snapshot)
      setBase(snapshot); setSource(merged.source); setMath(merged.math); setRuleEdit(null); setRawRule(false); setSelected('')
      setError(denCompileNoteSnippets(merged.source).error); setNotice(tr(merged.conflicts ? 'noteMergedConflicts' : 'noteMerged'))
    }
    const canSave = dirty && !!profile && !importing && !staged && !changedElsewhere
    const save = () => {
      if (!canSave) return
      const { snapshot: next, edited, error } = denSaveNoteSettings(prefs, captureDraft(), profile)
      if (error) { setError(error); return }
      if (edited) {
        const key = 'p' + edited.index
        setSelected(key)
        if (!denNoteSettingsRows(edited.profile, query, filter).some(row => row.key === key)) { setFilter('personal'); setQuery('') }
      }
      cache.draft = null
      setBase(next); setSource(next.source); setMath(next.math); setRuleEdit(null); setError(null); setNotice(tr('noteSaved'))
    }
    const run = name => {
      if (dirty || embedded) return
      if (commands && noteCommands.get(boardId) === commands && commands[name]?.()) {
        close(); queueMicrotask(() => { if (noteCommands.get(boardId) === commands) commands.focus?.() })
      }
      else setError({ message: 'fileMathNoSelection' })
    }
    const loadImport = async event => {
      const input = event.currentTarget
      const file = input.files?.[0]; input.value = ''
      if (!file) return
      const generation = ++importGeneration.current
      setImporting(true); setError(null); setNotice(''); setStaged(null)
      const result = await denReadNoteSettingsImport(file, { importProfile, readProfile: parse })
      if (generation !== importGeneration.current) return
      setImporting(false)
      if (result.error) setError(result.error)
      else setStaged(result)
    }
    const commitImport = replace => {
      if (!staged) return
      const edited = !replace && profileWithEdit()
      if (edited?.error) { setError(edited.error); return }
      const next = replace ? { profile: staged.profile, added: staged.profile.rules?.length ?? 0, skipped: 0 }
        : denMergeNoteSettingsProfiles(edited.profile, staged.profile)
      const compiled = denCompileNoteSnippets(denProfileSource(next.profile))
      if (compiled.error) { setError(compiled.error); return }
      if (dirty) setRetained({ ...captureDraft(), staged: null })
      setRuleEdit(null); setRawRule(false)
      update(next.profile); setMath(current => denNoteMathSettings(staged.math, replace ? DEN_NOTE_MATH_INPUT_DEFAULTS : current))
      const skipped = next.skipped + (staged.summary?.skipped?.length ?? 0)
      setNotice(`${tr('noteImported')} · ${next.added}${skipped ? ` · ${tr('noteSkipped')} ${skipped}` : ''}`)
      setStaged(null); setTab('rules'); setSelected(''); setQuery(''); setFilter('all')
    }
    const button = (text, handler, props = {}) => h('button', { type: 'button', className: 'kden-btn', onClick: handler, ...props }, text)
    const rowList = useMemo(() => profile ? denNoteSettingsRows(profile, query, filter) : [], [profile, query, filter])
    const activeRow = rowList.find(row => row.key === selected) ?? rowList[0]
    const shortcut = event => {
      if (event.nativeEvent?.isComposing || event.isComposing || !(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return
      const key = event.key.toLowerCase()
      if (key !== 's' && !(key === 'f' && search.current)) return
      event.preventDefault(); event.stopPropagation()
      if (key === 's') save()
      else { search.current.focus(); search.current.select() }
    }
    const navigate = (event, fromSearch = false) => {
      if (event.isComposing || event.nativeEvent?.isComposing) return
      if (fromSearch && event.key === 'Escape' && query) {
        event.preventDefault(); event.stopPropagation()
        if (foldRule()) setQuery('')
        return
      }
      if (!rowList.length) return
      let target = rowList.indexOf(activeRow)
      if (event.key === 'Enter') {
        event.preventDefault()
        if (choose(activeRow.key)) editor.current?.focus()
        return
      }
      if (fromSearch && event.key === 'ArrowDown') target = Math.max(0, target)
      else if (fromSearch) return
      else if (event.key === 'ArrowDown') target++
      else if (event.key === 'ArrowUp' && target === 0) { event.preventDefault(); search.current?.focus(); return }
      else if (event.key === 'ArrowUp') target--
      else if (event.key === 'Home') target = 0
      else if (event.key === 'End') target = rowList.length - 1
      else return
      event.preventDefault()
      const next = rowList[Math.max(0, Math.min(rowList.length - 1, target))]
      if (choose(next.key)) list.current?.querySelector(`[data-note-row="${next.key}"]`)?.focus()
    }
    const field = (key, value, change, text = false, props = {}) => h('label', null, tr(key), h(text ? 'textarea' : 'input', {
      value: value ?? '', spellCheck: false, onChange: event => change(event.target.value), ...props,
    }))
    const problem = error ?? (tab === 'source' ? parseError : null)
    const issue = problem && !(changedElsewhere && problem.message === 'noteSettingsChangedElsewhere') && h('span', { role: 'alert', className: 'kden-math-status' },
      denNoteIssueText(problem, tr))
    function details(row) {
      if (!row && !ruleEdit) return h('div', { className: 'kden-math-detail kden-math-muted' }, tr('noteRuleEmpty'))
      const edit = ruleEdit ?? denNoteRuleEditor(row, overrideKey === row?.key)
      const { draft, original, complex, dynamic } = edit
      const raw = complex || rawRule
      const flags = original?.options ?? draft.options ?? ''
      const scope = !raw && denNoteRuleScope(flags)
      const overridden = row?.status === 'overridden', restore = overridden || row?.status === 'disabled'
      const change = patch => { setRuleEdit({ ...edit, ...patch }); setSelected(edit.key ?? ''); setNotice(''); setError(null) }
      const toggleSource = () => {
        if (edit.raw !== undefined) {
          const next = denNoteRuleFields(profile, edit)
          if (next.error) { setError(next.error); return }
          setRuleEdit(next.edit); setError(null)
        }
        setRawRule(!raw)
      }
      const set = key => value => change({ draft: { ...draft, [key]: value } })
      const option = (flag, value) => set('options')(denNoteRuleOptions(flags, flag, value))
      const lock = !!original
      const flagCheck = (label, flag) => h('label', { className: 'kden-math-switch' }, h('input', { type: 'checkbox', checked: flags.includes(flag), disabled: lock,
        onChange: event => option(flag, event.target.checked) }), tr(label))
      const trigger = original ? denRuleShownTrigger(original) : draft.trigger
      return h('div', { className: 'kden-math-detail', key: edit.key ?? 'new' },
        h('div', { className: 'kden-math-actions' }, h('h3', { className: 'kden-math-title' }, row ? origin(row, tr) : tr('noteRuleNew')),
          h('span', { className: 'kden-math-grow' }), !complex && !overridden && !dynamic
            ? button(tr(raw ? 'noteRuleFields' : 'noteRuleComplex'), toggleSource) : null),
        raw ? field('noteRuleComplex', edit.raw ?? denProfileSource(draft), raw => change({ raw }), true, { rows: 10, ref: editor, readOnly: overridden, 'aria-invalid': !!issue })
          : h(React.Fragment, null,
            h('div', { className: 'kden-math-setting-grid' },
              field('noteRuleTrigger', trigger, set('trigger'), false, { readOnly: lock, ref: lock ? null : editor,
                'aria-invalid': !!issue && /trigger|pattern|regular expression/iu.test(problem.message) }),
              field('noteRuleDescription', draft.description ?? original?.description, set('description'), false, { readOnly: overridden || !!dynamic })),
            field('noteRuleReplacement', dynamic ? tr('noteRuleBuiltin') + ` · ${dynamic}` : draft.replacement, set('replacement'), true,
              { rows: 4, ref: lock ? editor : null, readOnly: overridden || !!dynamic }),
            h('div', { className: 'kden-math-options' },
              h('label', null, tr('noteRuleScope'), h('select', { value: scope, disabled: lock, onChange: event => option('scope', event.target.value) },
                scope === 'mixed' ? h('option', { value: scope, disabled: true }, `${tr('noteScopeMixed')} · ${flags}`) : null,
                Object.entries(scopes).map(([flag, key]) => h('option', { key, value: flag }, tr(key))))),
              flagCheck('noteRuleAuto', 'A'), flagCheck('noteRuleWord', 'w')),
            h('details', null, h('summary', null, `${tr('noteRuleFlags')} · ${flags}${original?.triggerKey ? ` · ${original.triggerKey}` : ''}`),
              field('noteRuleOptions', flags, set('options'), false, { readOnly: lock }))),
        ruleEdit ? issue : null,
        h('div', { className: 'kden-math-actions' },
          ruleEdit ? button(tr('noteRuleDiscard'), () => { setRuleEdit(null); setRawRule(false); setError(null) })
            : row.index !== undefined ? button(tr('noteRuleDelete'), () => { update({ ...profile, rules: profile.rules.filter((_, i) => i !== row.index) }); setSelected(''); setRawRule(false) })
              : button(tr(restore ? 'noteRuleRestore' : 'noteRuleDisable'), () => update(denNoteToggleDefault(profile, row.rule.id, restore)), { disabled: profile.defaults === false }),
          dynamic && !overridden ? button(tr('noteRuleEdit'), () => { setOverrideKey(row.key); focusEditor.current = true }) : null))
    }
    const settingsBody = h('div', { className: 'kden-math-settings', onKeyDown: shortcut }, h('style', null, DEN_MATH_SETTINGS_CSS),
      h('div', { className: 'kden-math-top' }, h('h2', null, tr('fileSnippetSettings')), h('span', { className: 'kden-math-grow' }),
        commands ? button(tr('fileMathSelect'), () => run('selectEquation'), { disabled: dirty || embedded }) : null,
        commands ? button(tr('fileMathBox'), () => run('boxEquation'), { disabled: dirty || embedded }) : null,
        button(tr('noteImport'), () => pick.current?.click(), { disabled: importing || !!staged }),
        h('input', { hidden: true, type: 'file', ref: pick, accept: '.json,application/json,.js,.txt', onChange: loadImport })),
      staged ? h('div', { className: 'kden-math-actions kden-math-import' }, h('strong', { className: 'kden-math-import-name', title: staged.name }, staged.name),
        h('span', { className: 'kden-math-muted' }, `${tr('noteImportReview')} · ${staged.profile.rules?.length ?? 0}${staged.summary?.skipped?.length ? ` · ${tr('noteSkipped')} ${staged.summary.skipped.length}` : ''}`),
        h('span', { className: 'kden-math-grow' }),
        button(tr('cancel'), () => setStaged(null)), button(tr('noteImportMerge'), () => commitImport(false), { disabled: !profile }),
        button(tr('noteImportReplace'), () => commitImport(true))) : null,
      h('nav', { className: 'kden-math-tabs', 'aria-label': tr('fileSnippetSettings') },
        ...[['rules', 'noteRules'], ['behavior', 'noteBehavior'], ['source', 'noteRulesSource']].map(([key, label]) => button(tr(label),
          () => { if (key !== tab && foldRule()) setTab(key) }, { key, 'aria-pressed': tab === key, disabled: key === 'rules' && !profile }))),
      tab === 'rules' ? profile ? h('div', { className: 'kden-math-browser' },
        h('div', { className: 'kden-math-rail' }, h('div', { className: 'kden-math-actions' },
          h('label', { className: 'kden-math-grow' }, tr('noteSearchRules'), h('input', { ref: search, type: 'search', value: query,
            onKeyDown: event => navigate(event, true), onChange: event => { if (foldRule()) { setQuery(event.target.value); setSelected('') } } })),
          button(tr('noteRuleNew'), addRule)),
          h('div', { className: 'kden-math-filters', role: 'group', 'aria-label': tr('noteRules') },
            ...[['all','noteAllRules'],['personal','notePersonalRules'],['default','noteDefaultRules'],['disabled','noteDisabledRules']].map(([key,label]) =>
              button(tr(label), () => { if (foldRule()) { setFilter(key); setSelected('') } }, { key, 'aria-pressed': filter === key }))),
          h('ul', { ref: list, className: 'kden-math-list', 'aria-label': tr('noteRules'), onKeyDown: navigate }, rowList.length ? rowList.map(row => h('li', { key: row.key },
            button(h(React.Fragment, null, h('code', { title: denRuleShownTrigger(row.rule) }, denRuleShownTrigger(row.rule) || row.rule.id),
              h('span', { className: 'kden-math-muted' }, `${origin(row, tr)} · ${String(row.rule.description || denRuleText(row.rule) || tr('noteRuleBuiltin'))}`)),
            () => choose(row.key), { className: 'kden-btn kden-math-row', 'data-note-row': row.key, 'aria-pressed': (ruleEdit ? ruleEdit.key : activeRow?.key) === row.key,
              tabIndex: activeRow?.key === row.key ? 0 : -1 })))
              : h('li', { className: 'kden-math-muted' }, tr('noteRuleNoMatches'))),
          h('div', { className: 'kden-math-muted', role: 'status' }, rowList.length)),
        details(ruleEdit && !ruleEdit.key ? null : activeRow)) : h('span', { className: 'kden-math-muted' }, tr('fileSnippetError')) : null,
      tab === 'behavior' ? h('div', { className: 'kden-math-section' },
        profile ? h('label', { className: 'kden-math-switch' }, h('input', { type: 'checkbox', checked: profile.defaults !== false, onChange: event => update({ ...profile, defaults: event.target.checked }) }), tr('noteDefaultsEnabled')) : null,
        h('div', { className: 'kden-math-setting-grid' }, denNoteMathNames.map(key => {
          const value = math[key], initialValue = DEN_NOTE_MATH_INPUT_DEFAULTS[key]
          return typeof initialValue === 'boolean' ? h('label', { className: 'kden-math-switch', key }, h('input', { type: 'checkbox', checked: value,
            onChange: event => { const checked = event.target.checked; setMath(previous => ({ ...previous, [key]: checked })); setNotice('') } }), tr('fileMath_' + key))
            : field('fileMath_' + key, Array.isArray(value) ? value.join(', ') : value,
              next => { setMath(old => ({ ...old, [key]: next })); setNotice('') }, false, { key })
        })),
        h('div', { className: 'kden-math-actions' }, button(tr('noteResetBehavior'), () => { setMath(previous => ({ ...previous, ...Object.fromEntries(denNoteMathNames.map(key => [key, DEN_NOTE_MATH_INPUT_DEFAULTS[key]])) })); setNotice('') }))) : null,
      tab === 'source' ? field('noteRulesSource', source, next => { setSource(next); setNotice(''); setError(null); setRuleEdit(null) }, true, { rows: 14 }) : null,
      changedElsewhere ? h('div', { className: 'kden-math-actions kden-math-import' }, h('span', { className: 'kden-math-status', role: 'alert' }, tr('noteSettingsChangedElsewhere')),
        h('span', { className: 'kden-math-grow' }), button(tr('noteReloadSaved'), loadSaved, { disabled: importing }), button(tr('noteMergeDraft'), mergeDraft, { disabled: importing })) : null,
      h('div', { className: 'kden-math-footer' },
        ruleEdit ? null : issue,
        !problem && (dirty || notice) ? h('span', { role: 'status', className: 'kden-math-status' }, notice || tr('noteChanged')) : null,
        h('span', { className: 'kden-math-grow' }), retained ? button(tr('noteRestoreDraft'), restoreDraft, { disabled: importing }) : null,
        dirty ? button(tr('noteDiscard'), () => {
          setSource(saved.source); setMath(saved.math); setBase(saved); setError(saved.error); setNotice('')
          setRuleEdit(null); setRawRule(false); setStaged(null); setSelected('')
        }, { disabled: importing }) : null,
        !embedded ? button(tr('noteClose'), close) : null,
        button(tr('save'), save, { className: 'kden-btn kden-primary', disabled: !canSave })))
    if (embedded) return settingsBody
    return h('dialog', { ref: dialog, className: 'kden-dialog kden-note-settings-dialog', role: 'dialog', 'aria-modal': true,
      'aria-label': tr('fileSnippetSettings'), onCancel: event => { event.preventDefault(); close() } }, settingsBody)
  }
}
