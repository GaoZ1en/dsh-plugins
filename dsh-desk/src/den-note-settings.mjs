import { denCompileNoteSnippets, denNoteReplacementDefault, denReadNoteDeclarations } from './den-note-engine.mjs'
import { DEN_SUITE_DEFAULTS } from './den-note-suite-defaults.mjs'
import { DEN_NOTE_MATH_INPUT_DEFAULTS } from './den-note-math-input.mjs'

const DEN_NOTE_SETTINGS_KEY = 'koishi.desk.noteSnippets.v1'
const DEN_NOTE_PROFILE_KEY = 'koishi.desk.noteProfile.v1'
const DEN_NOTE_IMPORT_LIMIT = 1024 * 1024
const denNoteMathNames = Object.keys(DEN_NOTE_MATH_INPUT_DEFAULTS)
const denNoteSimpleRuleFields = new Set(['id', 'trigger', 'replacement', 'options', 'description'])

export const DEN_NOTE_SETTINGS_I18N = {
  zh: { fileMath_concealEnabled: '简写数学符号', fileMath_mathPreviewEnabled: '编辑时预览',
    fileMathSelect: '选中公式', fileMathBox: '框住公式', fileMathNoSelection: '光标不在可编辑的公式内',
    fileSnippetSettings: '数学片段', fileSnippetError: '片段配置无效', fileMath_autofractionEnabled: '自动分式', fileMath_taboutEnabled: 'Tab 跳出', fileMath_matrixShortcutsEnabled: '矩阵键位', fileMath_autoEnlargeBrackets: '自动放大括号', noteRules: '片段', noteBehavior: '编辑行为', noteRulesSource: '配置源码', noteSearchRules: '搜索片段',
    noteAllRules: '全部', notePersonalRules: '我的片段', noteDefaultRules: '默认片段', noteDisabledRules: '已停用', noteRuleNew: '新建',
    noteRulePersonal: '个人', noteRuleDefault: '默认', noteRuleOverride: '覆盖默认', noteRuleOverridden: '已覆盖', noteRuleDisabled: '已停用',
    noteRuleTrigger: '触发词', noteRuleReplacement: '替换内容', noteRuleOptions: '选项', noteRuleDescription: '名称', noteRuleComplex: '规则源码',
    noteRuleDisable: '停用', noteRuleRestore: '恢复', noteRuleDelete: '移除', noteRuleEdit: '编辑规则', noteRuleApply: '应用此项', noteRuleFields: '字段',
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
    noteRuleDisable: 'Disable', noteRuleRestore: 'Restore', noteRuleDelete: 'Remove', noteRuleEdit: 'Edit rule', noteRuleApply: 'Apply rule', noteRuleFields: 'Fields',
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

// Import and the form use the same bounded persistent shape. Values unknown to
// this build are never executed.
function denNoteMathSettings(patch, fallback = DEN_NOTE_MATH_INPUT_DEFAULTS) {
  const math = {}
  for (const name of denNoteMathNames) {
    const kind = DEN_NOTE_MATH_INPUT_DEFAULTS[name]
    const value = patch?.[name]
    const normalized = Array.isArray(kind) && typeof value === 'string' ? value.split(',').map(item => item.trim()).filter(Boolean) : value
    const valid = typeof kind === 'boolean' ? typeof normalized === 'boolean'
      : Array.isArray(kind) ? Array.isArray(normalized) && normalized.length <= 64 && normalized.every(entry => typeof entry === 'string' && entry.length <= 80 && !/[\u0000\r\n]/u.test(entry))
        : typeof normalized === 'string' && normalized.length <= 256 && !/[\u0000\r\n]/u.test(normalized)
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

export function denNoteSettingsRows(profile, query = '', filter = 'all') {
  const personal = profile.rules ?? []
  const overrideIds = new Set(personal.map(row => row.id).filter(Boolean))
  const disabled = new Set([...(profile.disabled ?? []), ...personal.filter(row => row.disabled).map(denRuleTrigger)])
  const defaultIds = new Set(DEN_SUITE_DEFAULTS.map(row => row.id))
  const rows = [
    ...personal.map((rule, index) => ({ key: `p${index}`, rule, index, status: rule.disabled ? 'disabled' : defaultIds.has(rule.id) ? 'override' : 'personal' })),
    ...DEN_SUITE_DEFAULTS.map(rule => ({ key: rule.id, rule, status: overrideIds.has(rule.id) ? 'overridden'
      : profile.defaults === false || disabled.has(rule.id) || disabled.has(denRuleTrigger(rule)) ? 'disabled' : 'default' })),
  ]
  const needles = query.trim().toLocaleLowerCase().split(/\s+/u)
  return rows.filter(({ rule, index, status }) => {
    if ((filter === 'personal' && index === undefined) || (filter === 'default' && index !== undefined) || (filter === 'disabled' && !['disabled', 'overridden'].includes(status))) return false
    const searchable = [rule.id, denRuleShownTrigger(rule), rule.triggerKey, rule.options, rule.description, denRuleText(rule)].filter(Boolean).join('\n').toLocaleLowerCase()
    return needles.every(part => searchable.includes(part))
  })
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
  if (!file || !Number.isInteger(file.size) || file.size < 1 || file.size > DEN_NOTE_IMPORT_LIMIT || typeof file.text !== 'function') return { error: { message: 'noteImportFailed' } }
  try {
    const content = await file.text()
    if (content.length > DEN_NOTE_IMPORT_LIMIT || new TextEncoder().encode(content).length > DEN_NOTE_IMPORT_LIMIT) return { error: { message: 'noteImportFailed' } }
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
@media(max-width:570px){.kden-math-settings{padding:12px}.kden-math-browser{grid-template-columns:1fr}.kden-math-list{min-height:70px;max-height:28dvh}.kden-note-settings-dialog{width:calc(100vw - 22px);max-height:calc(100dvh - 22px)}}
`

export function createDenNoteSettingsView(React, { prefs, actions, noteCommands, importProfile, readProfile } = {}) {
  const { createElement: h, useMemo, useRef, useState, useLayoutEffect, useSyncExternalStore } = React
  const parse = source => {
    if (!source.trim()) return { profile: { defaults: true, rules: [] } }
    if (readProfile) return readProfile(source)
    try { const value = JSON.parse(source); return { profile: Array.isArray(value) ? { defaults: true, rules: value } : value } }
    catch { return { error: { message: 'Expected a declarative profile' } } }
  }
  const origin = (row, tr) => {
    const from = tr(row.index === undefined ? 'noteRuleDefault' : 'noteRulePersonal')
    const state = { override: 'noteRuleOverride', overridden: 'noteRuleOverridden', disabled: 'noteRuleDisabled' }[row.status]
    return state ? `${from} · ${tr(state)}` : from
  }

  return function NoteSettings({ t, boardId, embedded = false, onClose }) {
    const dialog = useRef(null), pick = useRef(null), list = useRef(null), importGeneration = useRef(0)
    const saved = useSyncExternalStore(prefs.subscribe, prefs.getSnapshot)
    const [base, setBase] = useState(saved)
    const [source, setSource] = useState(saved.source)
    const [math, setMath] = useState(saved.math)
    const [tab, setTab] = useState(() => parse(saved.source).profile ? 'rules' : 'source')
    const [filter, setFilter] = useState('all'), [query, setQuery] = useState('')
    const [selected, setSelected] = useState('')
    const [ruleEdit, setRuleEdit] = useState(null)
    const [rawRule, setRawRule] = useState(false)
    const [staged, setStaged] = useState(null)
    const [error, setError] = useState(saved.error)
    const [notice, setNotice] = useState('')
    const [retained, setRetained] = useState(null)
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
    const begin = (row, next = false) => {
      const original = row && (denNoteReplacementDefault(row.rule) ?? (row.index === undefined ? row.rule : null))
      const draft = original && row.index === undefined ? { id: original.id, replacement: original.replacement ?? '' }
        : row?.rule ?? { trigger: '', replacement: '', options: 'mA' }
      setRuleEdit({ index: row?.index, draft, original })
      setSelected(row?.key ?? '')
      setRawRule(next || !original && (Object.keys(draft).some(field => !denNoteSimpleRuleFields.has(field)) || typeof draft.trigger !== 'string') || typeof draft.replacement !== 'string')
    }
    const addRule = () => { begin(); setFilter('personal'); setTab('rules') }
    const toggleEditField = (field, value) => {
      setRuleEdit(previous => ({ ...previous, raw: undefined, draft: { ...previous.draft, [field]: value } }))
      setError(null)
    }
    const profileWithEdit = () => {
      if (!profile) return { error: parseError }
      if (!ruleEdit) return { profile }
      let row = ruleEdit.draft
      if (ruleEdit.raw !== undefined) {
        const result = parse('[' + ruleEdit.raw + ']')
        if (!result.profile || result.profile.rules?.length !== 1) return { error: result.error ?? { message: 'Expected one rule' } }
        row = result.profile.rules[0]
      }
      const rules = [...(profile.rules ?? [])]
      const index = ruleEdit.index ?? rules.length
      rules[index] = row
      const modified = { ...profile, rules }
      const checked = denCompileNoteSnippets(denProfileSource(modified))
      if (checked.error) return { error: checked.error }
      return { profile: modified, index }
    }
    const applyRule = () => {
      const next = profileWithEdit()
      if (next.error) { setError(next.error); return false }
      update(next.profile); setSelected('p' + next.index); setRuleEdit(null); setFilter('all'); setQuery('')
      return true
    }
    const captureDraft = () => ({ base, source, math, ruleEdit, staged, rawRule, tab, selected })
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
      setError(null); setNotice('')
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
    const save = () => {
      let nextSource = source
      if (ruleEdit) {
        const next = profileWithEdit()
        if (next.error) { setError(next.error); return }
        nextSource = denProfileSource(next.profile)
      }
      const result = prefs.set(nextSource, math, { expected: base })
      if (result.error) { setError(result.error); return }
      const next = prefs.getSnapshot()
      setBase(next); setSource(next.source); setMath(next.math); setRuleEdit(null); setError(null); setNotice(tr('noteSaved'))
      if (!embedded) close()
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
      if (ruleEdit || !staged) return
      const next = replace ? { profile: staged.profile, added: staged.profile.rules?.length ?? 0, skipped: 0 }
        : denMergeNoteSettingsProfiles(profile, staged.profile)
      const compiled = denCompileNoteSnippets(denProfileSource(next.profile))
      if (compiled.error) { setError(compiled.error); return }
      update(next.profile); setMath(current => denNoteMathSettings(staged.math, replace ? DEN_NOTE_MATH_INPUT_DEFAULTS : current))
      const skipped = next.skipped + (staged.summary?.skipped?.length ?? 0)
      setNotice(`${tr('noteImported')} · ${next.added}${skipped ? ` · ${tr('noteSkipped')} ${skipped}` : ''}`)
      setStaged(null); setTab('rules'); setSelected(''); setQuery(''); setFilter('all')
    }
    const button = (text, handler, props = {}) => h('button', { type: 'button', className: 'kden-btn', onClick: handler, ...props }, text)
    const rowList = useMemo(() => profile ? denNoteSettingsRows(profile, query, filter) : [], [profile, query, filter])
    const activeRow = rowList.find(row => row.key === selected) ?? rowList[0]
    const navigate = (event, fromSearch = false) => {
      if (!rowList.length || ruleEdit || event.isComposing) return
      let target = rowList.indexOf(activeRow)
      if (fromSearch && event.key === 'ArrowDown') target = Math.max(0, target)
      else if (fromSearch) return
      else if (event.key === 'ArrowDown') target++
      else if (event.key === 'ArrowUp') target--
      else if (event.key === 'Home') target = 0
      else if (event.key === 'End') target = rowList.length - 1
      else return
      event.preventDefault()
      const next = rowList[Math.max(0, Math.min(rowList.length - 1, target))]
      setSelected(next.key)
      list.current?.querySelector(`[data-note-row="${next.key}"]`)?.focus()
    }
    const field = (key, value, change, text = false, props = {}) => h('label', null, tr(key), h(text ? 'textarea' : 'input', {
      value: value ?? '', spellCheck: false, onChange: event => change(event.target.value), ...props,
    }))
    function details(row) {
      if (ruleEdit) return h('div', { className: 'kden-math-detail' },
        h('div', { className: 'kden-math-actions' }, h('h3', { className: 'kden-math-title' }, ruleEdit.draft.id || denRuleShownTrigger(ruleEdit.draft) || tr('noteRuleNew')),
          h('span', { className: 'kden-math-grow' }), !rawRule
            ? button(tr('noteRuleComplex'), () => setRawRule(true))
            : ruleEdit.raw === undefined && (ruleEdit.original || typeof ruleEdit.draft.trigger === 'string') && typeof ruleEdit.draft.replacement === 'string'
              && Object.keys(ruleEdit.draft).every(key => denNoteSimpleRuleFields.has(key)) ? button(tr('noteRuleFields'), () => setRawRule(false)) : null),
        rawRule ? field('noteRuleComplex', ruleEdit.raw ?? JSON.stringify(ruleEdit.draft, null, 2), raw => setRuleEdit(previous => ({ ...previous, raw })), true, { rows: 8 })
          : h(React.Fragment, null, field('noteRuleDescription', ruleEdit.draft.description, value => toggleEditField('description', value)),
            field('noteRuleTrigger', ruleEdit.original ? denRuleShownTrigger(ruleEdit.original) : ruleEdit.draft.trigger, value => toggleEditField('trigger', value), false, ruleEdit.original ? { readOnly: true } : { autoFocus: true }),
            field('noteRuleReplacement', ruleEdit.draft.replacement, value => toggleEditField('replacement', value), true, { rows: 4, autoFocus: !!ruleEdit.original }),
            field('noteRuleOptions', ruleEdit.original?.options ?? ruleEdit.draft.options, value => toggleEditField('options', value), false, { readOnly: !!ruleEdit.original })),
        h('div', { className: 'kden-math-actions' }, button(tr('cancel'), () => { setRuleEdit(null); setError(null) }), button(tr('noteRuleApply'), applyRule)))
      if (!row) return h('div', { className: 'kden-math-detail kden-math-muted' }, tr('noteRuleEmpty'))
      const { rule, index, status } = row
      const personal = index !== undefined
      const overridden = status === 'overridden'
      const disabled = status === 'disabled'
      const replacement = rule.handler ? tr('noteRuleBuiltin') + ` · ${rule.handler}` : denRuleText(rule)
      return h('div', { className: 'kden-math-detail' },
        h('div', { className: 'kden-math-actions' }, h('h3', { className: 'kden-math-title', title: denRuleShownTrigger(rule) }, rule.description || denRuleShownTrigger(rule) || rule.id),
          h('span', { className: 'kden-math-grow' }), h('span', { className: 'kden-math-muted' }, origin(row, tr))),
        field('noteRuleTrigger', denRuleShownTrigger(rule), () => {}, false, { readOnly: true }),
        field('noteRuleReplacement', replacement, () => {}, true, { readOnly: true, rows: 3 }),
        field('noteRuleOptions', `${(denNoteReplacementDefault(rule) ?? rule).options ?? ''}${(denNoteReplacementDefault(rule) ?? rule).triggerKey ? ` · ${(denNoteReplacementDefault(rule) ?? rule).triggerKey}` : ''}`, () => {}, false, { readOnly: true }),
        h('div', { className: 'kden-math-actions' },
          !overridden ? button(tr(personal ? 'edit' : 'noteRuleEdit'), () => begin(row)) : null,
          personal ? button(tr('noteRuleDelete'), () => { update({ ...profile, rules: profile.rules.filter((_, i) => i !== index) }); setSelected('') })
            : button(tr(disabled || overridden ? 'noteRuleRestore' : 'noteRuleDisable'),
              () => update(denNoteToggleDefault(profile, rule.id, disabled || overridden)), { disabled: profile.defaults === false })))
    }
    const settingsBody = h('div', { className: 'kden-math-settings' }, h('style', null, DEN_MATH_SETTINGS_CSS),
      h('div', { className: 'kden-math-top' }, h('h2', null, tr('fileSnippetSettings')), h('span', { className: 'kden-math-grow' }),
        commands ? button(tr('fileMathSelect'), () => run('selectEquation'), { disabled: dirty || embedded }) : null,
        commands ? button(tr('fileMathBox'), () => run('boxEquation'), { disabled: dirty || embedded }) : null,
        button(tr('noteImport'), () => pick.current?.click(), { disabled: importing || !!ruleEdit }),
        h('input', { hidden: true, type: 'file', ref: pick, accept: '.json,application/json,.js,.txt', onChange: loadImport })),
      staged ? h('div', { className: 'kden-math-actions kden-math-import' }, h('strong', { className: 'kden-math-import-name', title: staged.name }, staged.name),
        h('span', { className: 'kden-math-muted' }, `${tr('noteImportReview')} · ${staged.profile.rules?.length ?? 0}${staged.summary?.skipped?.length ? ` · ${tr('noteSkipped')} ${staged.summary.skipped.length}` : ''}`),
        h('span', { className: 'kden-math-grow' }),
        button(tr('cancel'), () => setStaged(null)), button(tr('noteImportMerge'), () => commitImport(false), { disabled: !profile || !!ruleEdit }),
        button(tr('noteImportReplace'), () => commitImport(true), { disabled: !!ruleEdit })) : null,
      h('nav', { className: 'kden-math-tabs', 'aria-label': tr('fileSnippetSettings') },
        ...[['rules', 'noteRules'], ['behavior', 'noteBehavior'], ['source', 'noteRulesSource']].map(([key, label]) => button(tr(label), () => setTab(key),
          { key, 'aria-pressed': tab === key, disabled: !!ruleEdit && tab !== key }))),
      tab === 'rules' ? profile ? h('div', { className: 'kden-math-browser' },
        h('div', { className: 'kden-math-rail' }, h('div', { className: 'kden-math-actions' },
          h('label', { className: 'kden-math-grow' }, tr('noteSearchRules'), h('input', { type: 'search', value: query, disabled: !!ruleEdit,
            onKeyDown: event => navigate(event, true), onChange: event => setQuery(event.target.value) })),
          button(tr('noteRuleNew'), addRule, { disabled: !!ruleEdit })),
          h('div', { className: 'kden-math-filters', role: 'group', 'aria-label': tr('noteRules') },
            ...[['all','noteAllRules'],['personal','notePersonalRules'],['default','noteDefaultRules'],['disabled','noteDisabledRules']].map(([key,label]) =>
              button(tr(label), () => setFilter(key), { key, 'aria-pressed': filter === key }))),
          h('ul', { ref: list, className: 'kden-math-list', 'aria-label': tr('noteRules'), onKeyDown: navigate }, rowList.length ? rowList.map(row => h('li', { key: row.key },
            button(h(React.Fragment, null, h('code', { title: denRuleShownTrigger(row.rule) }, denRuleShownTrigger(row.rule) || row.rule.id),
              h('span', { className: 'kden-math-muted' }, `${origin(row, tr)}${row.rule.description ? ` · ${row.rule.description}` : row.rule.options ? ` · ${row.rule.options}` : ''}`)),
            () => setSelected(row.key), { className: 'kden-btn kden-math-row', 'data-note-row': row.key, 'aria-pressed': activeRow?.key === row.key,
              tabIndex: activeRow?.key === row.key ? 0 : -1, disabled: !!ruleEdit })))
              : h('li', { className: 'kden-math-muted' }, tr('noteRuleNoMatches'))),
          h('div', { className: 'kden-math-muted', role: 'status' }, rowList.length)),
        details(activeRow)) : h('span', { className: 'kden-math-muted' }, tr('fileSnippetError')) : null,
      tab === 'behavior' ? h('div', { className: 'kden-math-section' },
        profile ? h('label', { className: 'kden-math-switch' }, h('input', { type: 'checkbox', checked: profile.defaults !== false, onChange: event => update({ ...profile, defaults: event.target.checked }) }), tr('noteDefaultsEnabled')) : null,
        h('div', { className: 'kden-math-setting-grid' }, denNoteMathNames.map(key => {
          const value = math[key], initialValue = DEN_NOTE_MATH_INPUT_DEFAULTS[key]
          return typeof initialValue === 'boolean' ? h('label', { className: 'kden-math-switch', key }, h('input', { type: 'checkbox', checked: value,
            onChange: event => { const checked = event.target.checked; setMath(previous => ({ ...previous, [key]: checked })); setNotice('') } }), tr('fileMath_' + key))
            : field('fileMath_' + key, Array.isArray(value) ? value.join(', ') : value,
              next => { setMath(old => ({ ...old, [key]: next })); setNotice('') }, false, { key, maxLength: 256 })
        })),
        h('div', { className: 'kden-math-actions' }, button(tr('noteResetBehavior'), () => { setMath(previous => ({ ...previous, ...Object.fromEntries(denNoteMathNames.map(key => [key, DEN_NOTE_MATH_INPUT_DEFAULTS[key]])) })); setNotice('') }))) : null,
      tab === 'source' ? field('noteRulesSource', source, next => { setSource(next); setNotice(''); setError(null); setRuleEdit(null) }, true, { rows: 14 }) : null,
      changedElsewhere ? h('div', { className: 'kden-math-actions kden-math-import' }, h('span', { className: 'kden-math-status', role: 'alert' }, tr('noteSettingsChangedElsewhere')),
        h('span', { className: 'kden-math-grow' }), button(tr('noteReloadSaved'), loadSaved, { disabled: importing }), button(tr('noteMergeDraft'), mergeDraft, { disabled: importing })) : null,
      h('div', { className: 'kden-math-footer' },
        error && !(changedElsewhere && error.message === 'noteSettingsChangedElsewhere') ? h('span', { role: 'alert', className: 'kden-math-status' }, ['storageFailed', 'fileMathNoSelection', 'noteImportFailed', 'noteSettingsChangedElsewhere'].includes(error.message)
          ? `${tr(error.message)}${error.code ? ` · ${error.code}` : ''}${error.skipped ? ` · ${tr('noteSkipped')} ${error.skipped}` : ''}`
          : `${tr('fileSnippetError')}${Number.isInteger(error.index) ? ' · ' + error.index : ''}: ${error.message}`) : null,
        !error && (dirty || notice) ? h('span', { role: 'status', className: 'kden-math-status' }, notice || tr('noteChanged')) : null,
        h('span', { className: 'kden-math-grow' }), retained ? button(tr('noteRestoreDraft'), restoreDraft, { disabled: importing }) : null, !embedded || dirty ? button(tr('cancel'), () => embedded ? (setSource(base.source), setMath(base.math), setError(base.error), setNotice(''), setRuleEdit(null), setStaged(null)) : close()) : null,
        button(tr('save'), save, { className: 'kden-btn kden-primary', disabled: !dirty || importing || !!changedElsewhere })))
    if (embedded) return settingsBody
    return h('dialog', { ref: dialog, className: 'kden-dialog kden-note-settings-dialog', role: 'dialog', 'aria-modal': true,
      'aria-label': tr('fileSnippetSettings'), onCancel: event => { event.preventDefault(); close() } }, settingsBody)
  }
}
