import { isDenPromptFieldName, isDenPromptPickerPath, renderDenPrompt, validateDenPromptItem } from './den-prompt-model.mjs'

const DEN_PROMPT_FORM_WORDS = {
  zh: { remove: '移除字段', title: '名称', body: '正文', field: '字段', fields: '字段设置', type: '类型', text: '文本', file: '文件', required: '必填', optional: '可选', fallback: '默认值', scope: '范围', global: '全局', workspace: '当前工作区', pinned: '置顶', save: '保存', cancel: '取消', copy: '另存副本', copySuffix: '（副本）', insert: '插入草稿', preview: '预览', choose: '选择文件', parent: '上一级', close: '关闭', emptyList: '没有文件', loading: '加载中', retry: '重试', browseError: '无法列出文件', saveError: '无法保存', conflict: '模板已变更，可另存副本', readOnly: '模板库只读', variable: '设为字段', fieldName: '字段名称', apply: '应用', wrap: '包为可选段', badSelection: '请先在正文中选中段落',
    errors: { unused: '正文中未使用该字段', item: '模板无效', id: '模板标识无效', title: '请填写有效名称（最多 200 字）', body: '正文为空或过长', scope: '工作区无效', syntax: '字段括号不匹配', name: '字段名无效', fieldLimit: '最多 32 个字段', fields: '字段定义不匹配', path: '路径不能包含引号或控制字符', required: '请填写', value: '字段值无效', length: '生成的正文过长', empty: '没有可插入的内容' } },
  en: { remove: 'Remove field', title: 'Name', body: 'Body', field: 'Field', fields: 'Fields', type: 'Type', text: 'Text', file: 'File', required: 'Required', optional: 'Optional', fallback: 'Default value', scope: 'Scope', global: 'Global', workspace: 'Current workspace', pinned: 'Pinned', save: 'Save', cancel: 'Cancel', copy: 'Save as copy', copySuffix: ' (copy)', insert: 'Insert into draft', preview: 'Preview', choose: 'Choose file', parent: 'Parent folder', close: 'Close', emptyList: 'No files', loading: 'Loading', retry: 'Retry', browseError: 'Could not list files', saveError: 'Could not save', conflict: 'Template changed; save as a copy', readOnly: 'The template library is read-only', variable: 'Make field', fieldName: 'Field name', apply: 'Apply', wrap: 'Wrap optional section', badSelection: 'Select a passage in the body first',
    errors: { unused: 'Field not used in body', item: 'Invalid template', id: 'Invalid template ID', title: 'Enter a name (up to 200 characters)', body: 'Body is empty or too long', scope: 'Invalid workspace', syntax: 'Unmatched field brackets', name: 'Invalid field name', fieldLimit: 'Up to 32 fields', fields: 'Field definitions do not match', path: 'Path cannot contain quotation marks or control characters', required: 'Required', value: 'Invalid value', length: 'Rendered text is too long', empty: 'Nothing to insert' } },
}
const DEN_PROMPT_FORMS_STYLE = `
.kden-prompt-form{min-width:0;container-type:inline-size;display:flex;flex-direction:column;gap:0;margin:0;text-align:start;font:inherit;color:var(--dsw-alias-label-primary)}
.kden-prompt-form .pf-stack{display:grid;min-width:0;gap:14px;padding:12px 14px 16px}
.kden-prompt-form .pf-stack:empty{display:none}
.kden-prompt-form label,.kden-prompt-form .pf-field{display:grid;min-width:0;gap:5px;font-size:12px;font-weight:500;line-height:1.4;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}
.kden-prompt-form :is(input:not([type=checkbox]),textarea,select){box-sizing:border-box;display:block;min-width:0;max-width:100%;width:100%;min-height:34px;padding:6px 9px;border:1px solid var(--dsw-alias-border-l1);border-radius:7px;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-1);font:inherit;font-size:13px;font-weight:400;line-height:1.5}
.kden-prompt-form textarea{resize:vertical}.kden-prompt-form .pf-body textarea{min-height:100px;font-size:13px;line-height:1.55}
.kden-prompt-form :is(input,textarea,select,button,summary):focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}
.kden-prompt-form [aria-invalid=true]{border-color:var(--dsw-alias-state-error-primary)}
.kden-prompt-form .pf-line{display:flex;align-items:center;flex-wrap:wrap;gap:6px;min-width:0}
.kden-prompt-form .pf-line>label:not(.pf-check){flex:1 1 8rem}
.kden-prompt-form label.pf-check{display:inline-flex;align-items:center;gap:5px;min-height:30px;font-weight:400}
.kden-prompt-form .pf-check input{min-height:0;margin:0;accent-color:var(--dsw-alias-brand-primary)}
.kden-prompt-form .pf-meta{justify-content:space-between}.kden-prompt-form .pf-meta label:not(.pf-check){display:flex;align-items:center;gap:8px;flex:0 1 auto}.kden-prompt-form .pf-meta select{width:auto;min-height:30px;padding:3px 6px;font-size:12px}
.kden-prompt-form .pf-tool{min-height:27px;padding:2px 5px;font-size:12px}.kden-prompt-form .pf-tools{justify-content:flex-end}.kden-prompt-form .pf-body{display:grid;gap:4px}
.kden-prompt-form .pf-sections{min-width:0;padding:0 14px 8px}.kden-prompt-form .pf-sections>details{border-top:1px solid var(--dsw-alias-border-l1)}
.kden-prompt-form summary{display:flex;align-items:center;min-height:32px;gap:7px;color:var(--dsw-alias-label-secondary);font-size:12px;cursor:pointer;list-style:none;overflow-wrap:anywhere}.kden-prompt-form summary::-webkit-details-marker{display:none}.kden-prompt-form summary::before{content:'';flex:none;display:block;width:5px;height:5px;margin:0 3px 0 2px;border:solid currentColor;border-width:1px 1px 0 0;transform:rotate(45deg)}.kden-prompt-form details[open]>summary::before{transform:rotate(135deg)}
.kden-prompt-form summary small{margin-inline-start:auto;font-size:11px;color:var(--dsw-alias-label-tertiary)}
.kden-prompt-form .pf-section-body{display:grid;gap:12px;min-width:0;padding:4px 0 13px}.kden-prompt-form .pf-config{padding-inline-start:12px}.kden-prompt-form .pf-config summary{color:var(--dsw-alias-label-primary)}
.kden-prompt-form .pf-file-control{display:flex;align-items:center;min-width:0;border:1px solid var(--dsw-alias-border-l1);border-radius:7px;background:var(--dsw-alias-bg-layer-1)}.kden-prompt-form .pf-file-control:focus-within{border-color:var(--dsw-alias-brand-primary)}.kden-prompt-form .pf-file-control input{flex:1 1 0;width:0;border:0;background:transparent}.kden-prompt-form .pf-file-control button{flex:none;min-width:28px;min-height:27px;margin-inline-end:3px;padding:3px}
.kden-prompt-form .pf-files{display:grid;gap:4px;min-width:0;padding:3px 0 0;font-weight:400}.kden-prompt-form .pf-dir{display:flex;align-items:center;gap:5px;min-width:0}.kden-prompt-form .pf-dir span{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}.kden-prompt-form .pf-files ul{list-style:none;margin:0;padding:0;max-height:min(24dvh,180px);overflow:auto;overscroll-behavior:contain;scrollbar-width:thin}.kden-prompt-form .pf-files li>button{display:block;text-align:start;overflow:hidden;text-overflow:ellipsis;width:100%;min-height:29px}
.kden-prompt-form pre{min-width:0;max-height:min(28dvh,220px);margin:0;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;font-size:13px;line-height:1.55}
.kden-prompt-form [role=status]{color:var(--dsw-alias-label-secondary);font-size:12px}.kden-prompt-form [role=alert]{color:var(--dsw-alias-state-error-primary);font-size:12px}.kden-prompt-form>.pf-error{padding:4px 14px 10px}
.kden-prompt-form .pf-footer{position:sticky;bottom:0;z-index:1;box-sizing:border-box;display:flex;align-items:center;justify-content:flex-end;flex-wrap:wrap;gap:6px;padding:8px 14px;border-top:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-overlay)}
.kden-prompt-form .pf-footer .kden-primary{min-height:32px;padding:4px 12px;border:1px solid var(--dsw-alias-border-l2);border-radius:7px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font-weight:600}.kden-prompt-form .pf-footer .kden-primary:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover-solid,var(--dsw-alias-bg-layer-2))}
@container(max-width:265px){.kden-prompt-form .pf-stack{padding-inline:9px;gap:10px}.kden-prompt-form .pf-sections,.kden-prompt-form .pf-footer{padding-inline:9px}.kden-prompt-form .pf-meta select{max-width:8rem}.kden-prompt-form .pf-line{gap:4px}}
`
function denPromptWords(locale) { return /^zh\b/i.test(locale ?? globalThis.document?.documentElement?.lang ?? 'zh') ? DEN_PROMPT_FORM_WORDS.zh : DEN_PROMPT_FORM_WORDS.en }
function denPromptError(error, w) { return (w.errors[error?.reason] ?? w.saveError) + (error?.field ? `：${error.field}` : '') }
function denPromptId() { return globalThis.crypto.randomUUID() }
function denPromptNew(item, workspaceId) {
  return { id: denPromptId(), title: '', workspaceId: workspaceId || null, body: '', fields: [], pinned: false, rev: 0, lastUsedAt: 0, ...item }
}

export function createDenPromptForms(React) {
  const { createElement: h, useState, useRef, useEffect } = React
  const button = (text, onClick, props = {}) => h('button', { type: 'button', className: 'kden-btn', onClick, ...props }, text)
  const label = (text, input) => h('label', null, text, input)
  const check = (text, checked, onChange) => h('label', { className: 'pf-check' }, h('input', { type: 'checkbox', checked, onChange: e => onChange(e.target.checked) }), text)
  const option = (value, text) => h('option', { key: value, value }, text)
  const group = (className, ...children) => h('div', { className }, ...children)
  const row = (...children) => group('pf-line', ...children)
  const summary = (name, detail) => h('summary', null, name, detail == null ? null : h('small', null, detail))
  const footer = (...buttons) => h('footer', { className: 'pf-footer' }, ...buttons)
  const folderIcon = () => h('svg', { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinejoin: 'round', 'aria-hidden': true }, h('path', { d: 'M3 7V5.5A1.5 1.5 0 0 1 4.5 4H9l2.5 3h8a1.5 1.5 0 0 1 1.5 1.5v10a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5V7Z' }))
  const style = () => h('style', null, DEN_PROMPT_FORMS_STYLE)
  // Let the IME settle its own key; a native implicit form submit from that
  // keystroke must not save/insert. Do not preventDefault on IME's Enter.
  function useFormKeys(accept, cancel) {
    const imeKey = useRef(false)
    return {
      onKeyDown(e) {
        if (e.isComposing || e.nativeEvent?.isComposing || e.keyCode === 229 || e.nativeEvent?.keyCode === 229) {
          imeKey.current = true; e.stopPropagation(); return
        }
        imeKey.current = false
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel() }
      },
      onKeyUp() { imeKey.current = false },
      onPointerDown() { imeKey.current = false },
      onSubmit(e) { e.preventDefault(); e.stopPropagation(); if (!imeKey.current) accept() },
    }
  }

  function EditorPanel({ item, workspaceId, onSave, onCancel, locale }) {
    const w = denPromptWords(locale)
    const [draft, setDraft] = useState(() => denPromptNew(item, workspaceId))
    // Only an explicit author action declares a variable. A pasted formula
    // or code fragment must never become a form field automatically.
    const [fields, setFields] = useState(() => item?.fields ?? [])
    const [newField, setNewField] = useState(null), [error, setError] = useState('')
    const [busy, setBusy] = useState(false), [conflict, setConflict] = useState(false)
    const bodyNode = useRef(null), locked = useRef(false)
    const change = (key, value) => { setDraft(prev => ({ ...prev, [key]: value })); setError('') }
    const configure = (field, patch) => setFields(prev => prev.map(f => f.name === field.name ? { ...f, ...patch } : f))
    const selection = () => [bodyNode.current?.selectionStart ?? draft.body.length, bodyNode.current?.selectionEnd ?? draft.body.length]
    const editSpan = (from, to, replacement) => change('body', draft.body.slice(0, from) + replacement + draft.body.slice(to))
    const makeField = () => {
      const name = newField.name.trim()
      if (!isDenPromptFieldName(name)) { setError(w.errors.name); return }
      if (!fields.some(f => f.name === name)) {
        if (fields.length >= 32) { setError(w.errors.fieldLimit); return }
        setFields(prev => [...prev, { name, type: 'text', required: true, defaultValue: '' }])
      }
      editSpan(newField.from, newField.to, `{{${name}}}`); setNewField(null); bodyNode.current?.focus()
    }
    const wrap = field => {
      const [from, to] = selection(); if (from === to) { setError(w.badSelection); return }
      editSpan(from, to, `{{?${field.name}}}${draft.body.slice(from, to)}{{/${field.name}}}`)
      configure(field, { required: false }); bodyNode.current?.focus()
    }
    const save = async copy => {
      if (locked.current) return
      locked.current = true; setBusy(true); setError('')
      try {
        const next = copy ? { ...draft, id: denPromptId(), rev: 0, lastUsedAt: 0, title: draft.title.trim().slice(0, 200 - w.copySuffix.length) + w.copySuffix } : draft
        await onSave(validateDenPromptItem({ ...next, fields }))
      } catch (err) {
        if (err?.code === 'conflict') { setConflict(true); setError('') }
        else setError(err?.code === 'read-only' ? w.readOnly : denPromptError(err, w))
      } finally { locked.current = false; setBusy(false) }
    }
    const scope = workspaceId || draft.workspaceId
    const configId = React.useId()
    const settings = field => h('details', { key: field.name, name: configId, className: 'pf-config' },
      summary(field.name, `${field.type === 'file' ? w.file : w.text} · ${field.required ? w.required : w.optional}`),
      group('pf-section-body', row(label(w.type, h('select', { value: field.type, onChange: e => configure(field, { type: e.target.value }) }, option('text', w.text), option('file', w.file))), check(w.required, field.required, v => configure(field, { required: v }))),
        label(w.fallback, h(field.type === 'file' ? 'input' : 'textarea', { rows: field.type === 'text' ? 2 : undefined, value: field.defaultValue, onChange: e => configure(field, { defaultValue: e.target.value }) })),
        row(button(w.wrap, () => wrap(field)), button(w.remove, () => setFields(prev => prev.filter(f => f.name !== field.name))))))
    return h('form', { className: 'kden-prompt-form', ...useFormKeys(() => newField ? makeField() : !conflict && save(false), () => { if (newField) { setNewField(null); bodyNode.current?.focus() } else if (!locked.current) onCancel() }) },
      style(), group('pf-stack', label(w.title, h('input', { autoFocus: true, maxLength: 200, value: draft.title, onChange: e => change('title', e.target.value) })),
        group('pf-body', label(w.body, h('textarea', { ref: bodyNode, rows: 6, value: draft.body, maxLength: 65536, readOnly: !!newField, onChange: e => change('body', e.target.value) })),
          newField ? row(label(w.fieldName, h('input', { autoFocus: true, value: newField.name, maxLength: 64, onChange: e => setNewField({ ...newField, name: e.target.value }) })), button(w.apply, makeField), button(w.cancel, () => { setNewField(null); bodyNode.current?.focus() })) : group('pf-line pf-tools', button(w.variable, () => { const [from, to] = selection(); setNewField({ from, to, name: '' }) }, { className: 'kden-btn pf-tool' }))),
        group('pf-line pf-meta', label(w.scope, h('select', { value: draft.workspaceId === null ? 'global' : 'workspace', onChange: e => change('workspaceId', e.target.value === 'global' ? null : scope) }, option('global', w.global), scope ? option('workspace', w.workspace) : null)), check(w.pinned, draft.pinned, v => change('pinned', v)))),
      fields.length ? group('pf-sections', h('details', null, summary(w.fields, fields.length), fields.map(settings))) : null,
      conflict ? h('div', { className: 'pf-error', role: 'alert' }, w.conflict) : null, error ? h('div', { className: 'pf-error', role: 'alert' }, error) : null,
      footer(button(w.cancel, onCancel, { disabled: busy }), conflict ? button(w.copy, () => save(true), { disabled: busy || !!newField, className: 'kden-btn kden-primary' }) : h('button', { type: 'submit', className: 'kden-btn kden-primary', disabled: busy || !!newField }, w.save)))
  }

  function FileList({ listFiles, onSelect, w }) {
    const [path, setPath] = useState(''), [tries, setTries] = useState(0), [state, setState] = useState(null)
    useEffect(() => {
      const task = new AbortController()
      void Promise.resolve().then(async () => {
        if (task.signal.aborted) return
        const rows = await listFiles(path, task.signal)
        if (!Array.isArray(rows)) throw Error()
        const entries = rows.filter(r => r && (r.type === 'directory' || r.type === 'file') && isDenPromptPickerPath(r.name) && !r.name.includes('/') && isDenPromptPickerPath(path ? path + '/' + r.name : r.name))
          .sort((a, b) => Number(b.type === 'directory') - Number(a.type === 'directory') || a.name.localeCompare(b.name))
        if (!task.signal.aborted) setState({ path, tries, entries })
      }).catch(() => { if (!task.signal.aborted) setState({ path, tries, failed: true }) })
      return () => task.abort()
    }, [path, listFiles, tries])
    const current = state?.path === path && state.tries === tries ? state : null
    return h('div', { className: 'pf-files' }, group('pf-dir', button('↑', () => setPath(path.split('/').slice(0, -1).join('/')), { disabled: !path, 'aria-label': w.parent, title: w.parent }), h('span', { title: path || '/' }, path || '/')),
      !current ? h('span', { role: 'status' }, w.loading) : current.failed ? row(h('span', { role: 'alert' }, w.browseError), button(w.retry, () => setTries(n => n + 1))) : current.entries.length ? h('ul', null, current.entries.map(({ name, type }) => h('li', { key: name }, button(name + (type === 'directory' ? '/' : ''), () => {
        const child = path ? path + '/' + name : name
        if (type === 'directory') setPath(child); else onSelect(child)
      })))) : h('span', { role: 'status' }, w.emptyList))
  }

  function FillPanel({ item, listFiles, onInsert, onCancel, locale }) {
    const w = denPromptWords(locale)
    const [values, setValues] = useState({}), [browse, setBrowse] = useState(null), [attempted, setAttempted] = useState(false)
    let text = '', invalid
    try { text = renderDenPrompt(item, values) } catch (err) { invalid = err }
    const change = (name, value) => setValues(prev => ({ ...prev, [name]: value }))
    const formId = React.useId(), controls = useRef(new Map()), optionalPane = useRef(null)
    const closeBrowse = name => { setBrowse(null); controls.current.get(name)?.focus() }
    const renderField = f => {
      const value = Object.hasOwn(values, f.name) ? values[f.name] : f.defaultValue
      const file = f.type === 'file', opened = browse === f.name, id = `${formId}-${item.fields.indexOf(f)}`
      const control = h(file ? 'input' : 'textarea', { id, value, rows: file ? undefined : 2, ref: node => { if (node) controls.current.set(f.name, node); else controls.current.delete(f.name) }, 'aria-required': f.required, 'aria-invalid': attempted && invalid?.field === f.name || undefined, onChange: e => change(f.name, e.target.value) })
      const pick = opened ? w.close : w.choose
      return h('div', { key: f.name, className: 'pf-field' }, h('label', { htmlFor: id }, f.name),
        file ? group('pf-file-control', control, h('button', { type: 'button', className: 'kden-btn', title: pick, 'aria-label': `${pick} · ${f.name}`, 'aria-expanded': opened, 'aria-controls': opened ? id+'-files' : undefined, disabled: typeof listFiles !== 'function', onClick: () => opened ? closeBrowse(f.name) : setBrowse(f.name) }, folderIcon())) : control,
        opened ? h('div', { id: id+'-files' }, h(FileList, { key: f.name, listFiles, w, onSelect: path => { change(f.name, path); closeBrowse(f.name) } })) : null)
    }
    const insert = () => {
      setAttempted(true)
      if (!invalid) { onInsert(text); return }
      if (invalid.field && item.fields.some(f => !f.required && f.name === invalid.field) && optionalPane.current) optionalPane.current.open = true
      controls.current.get(invalid.field)?.focus()
    }
    const optional = item.fields.filter(f => !f.required)
    return h('form', { className: 'kden-prompt-form', noValidate: true, ...useFormKeys(insert, () => browse ? closeBrowse(browse) : onCancel()) }, style(),
      group('pf-stack', ...item.fields.filter(f => f.required).map(renderField)),
      group('pf-sections', optional.length ? h('details', { ref: optionalPane, onToggle: e => { if (!e.currentTarget.open && optional.some(f => f.name === browse)) setBrowse(null) } }, summary(w.optional, optional.length), group('pf-section-body', ...optional.map(renderField))) : null,
        h('details', null, summary(w.preview), group('pf-section-body', text ? h('pre', null, text) : h('span', { role: 'status' }, denPromptError(invalid, w))))),
      attempted && invalid ? h('div', { className: 'pf-error', role: 'alert' }, denPromptError(invalid, w)) : null,
      footer(button(w.cancel, onCancel), h('button', { type: 'submit', className: 'kden-btn kden-primary' }, w.insert)))
  }
  // Rebinding a panel to a different editing target drops all field and file-
  // browser state. A revision change to an *open editor* keeps local changes.
  const Editor = props => h(EditorPanel, { ...props, key: JSON.stringify([props.item?.id, props.workspaceId]) })
  const Fill = props => h(FillPanel, { ...props, key: JSON.stringify([props.sessionId, props.item.id, props.item.rev]) })
  return { Editor, Fill }
}
