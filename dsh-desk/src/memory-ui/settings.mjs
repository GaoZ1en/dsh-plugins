import { KINDS } from './text.mjs'
import { MEMORY_CSS } from './styles.mjs'

const LIMIT = 2000
const normalized = text => text.normalize('NFC').trim().replace(/\s+/gu, ' ')
const identity = ({ id, revision }) => ({ id, revision })
const projectName = label => {
  const folder = label.split(/[\\/]/u).filter(Boolean).at(-1)
  return folder && folder !== label ? `${folder} · ${label}` : label
}
const changed = draft => draft.base
  ? draft.kind !== draft.base.kind || draft.text !== draft.base.text
  : draft.text !== '' || draft.kind !== draft.initial
const matches = (record, kind, query) => (!kind || record.kind === kind) && (!query ||
  [record.text, record.source?.quote, record.source?.sessionId].some(value => value?.toLowerCase().includes(query)))

export function createSettings(React, useResource, picker) {
  const { createElement: h, useState, useRef } = React
  const button = (label, onClick, props, variant = '') => h('button', {
    type: 'button', className: `kden-pref-btn ${variant}`, onClick, ...props,
  }, label)
  const line = (...nodes) => h('div', { className: 'kden-mem-line' }, ...nodes)
  const actions = (...nodes) => h('div', { className: 'kden-mem-actions' }, ...nodes)
  const status = (text, alert) => h('div', { className: 'kden-mem-msg', role: alert ? 'alert' : 'status' }, text)

  return function MemorySettings({ t, active = true }) {
    const settings = useResource({ action: 'settings' }, active)
    const projects = settings.data?.projects ?? []
    const [scope, setScope] = useState('personal')
    const [selectedId, select] = useState('')
    const project = scope === 'project'
    // Pin even the automatic single-project selection. A change in the open
    // sessions must never retarget a pending edit to a different directory.
    const projectId = selectedId || (project && projects.length === 1 ? projects[0].projectId : '')
    React.useLayoutEffect(() => { if (!selectedId && projectId) select(projectId) }, [selectedId, projectId])
    const selected = projects.find(item => item.projectId === projectId)
    const target = project ? (selected ? { scope, projectId } : null) : { scope }
    const list = useResource(target && { action: 'list', ...target }, active)
    const [search, setSearch] = useState('')
    const [kind, setKind] = useState('')
    const [expanded, expand] = useState(null)
    const [draft, edit] = useState(null)
    const [discard, setDiscard] = useState(false)
    const [removal, setRemoval] = useState(null)
    const [notice, notify] = useState('')
    const addButton = useRef(null), rowButton = useRef(null), textField = useRef(null), restore = useRef(false)
    const records = list.data?.records ?? []
    const query = search.trim().toLowerCase()
    const visible = records.filter(record => matches(record, kind, query))
    const saving = list.busy === 'write'
    const blocked = !target || !!list.busy || !list.data || list.failed === 'read' ||
      (project && (!!settings.busy || !!settings.error))
    const fixed = !!draft || !!removal || saving
    const stale = record => record && list.data && !records.some(item => item.id === record.id && item.revision === record.revision)
    const conflict = stale(draft?.base) || stale(removal)

    React.useLayoutEffect(() => {
      if (!active || !restore.current || list.busy) return
      restore.current = false
      ;(textField.current ?? rowButton.current ?? addButton.current)?.focus()
    }, [active, draft, removal, list.busy, discard])
    React.useEffect(() => {
      if (!notice) return
      const timer = setTimeout(() => notify(''), 2000)
      return () => clearTimeout(timer)
    }, [notice])

    function choose(nextScope, id) {
      if (fixed) return
      setScope(nextScope)
      if (nextScope === 'project') select(id ?? selected?.projectId ?? '')
      setSearch(''); setKind(''); expand(null); notify('')
    }
    function begin(record) {
      if (fixed || blocked) return
      const initial = record?.kind ?? (kind || (project ? 'note' : 'preference'))
      edit({ base: record, initial, kind: initial, text: record?.text ?? '' })
      setDiscard(false); notify('')
    }
    function close() {
      if (saving) return
      restore.current = true
      setRemoval(null); setDiscard(false); edit(null)
    }
    function cancel() {
      if (saving) return
      if (discard) { restore.current = true; setDiscard(false) }
      else if (draft && changed(draft)) setDiscard(true)
      else close()
    }
    async function commit(input) {
      if (blocked || conflict) return
      notify('')
      if (!await list.commit({ ...target, ...input })) return
      if (input.action === 'remove' || input.action === 'add') expand(null)
      if (draft) { setKind(''); setSearch('') }
      restore.current = true
      edit(null); setDiscard(false); setRemoval(null)
      notify(input.action === 'remove' ? 'memoryDeleted' : 'memorySaved')
    }
    const content = draft && normalized(draft.text)
    const duplicate = !!content && records.some(item => item.id !== draft.base?.id &&
      item.kind === draft.kind && normalized(item.text) === content)
    const canSave = draft && !discard && !conflict && !blocked && changed(draft) &&
      !duplicate && !!content && draft.text.length <= LIMIT
    function save() {
      if (!canSave) return
      const { kind, text, base } = draft
      // Verification is a distinct human action against the saved revision,
      // never a property carried forward from an edited statement.
      void commit({ ...(base ? { action: 'update', ...identity(base) } : { action: 'add' }), kind, text, verified: false })
    }
    function key(event) {
      if (event.defaultPrevented || event.nativeEvent?.isComposing || event.isComposing || event.keyCode === 229) return
      if ((draft || removal) && event.key === 'Escape') {
        event.preventDefault(); event.stopPropagation(); cancel()
      } else if (draft && event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault(); event.stopPropagation(); save()
      }
    }
    const error = state => state.error && line(status(t(state.error), true), button(t('memoryRefresh'), state.refresh))
    const kindPicker = (value, change, filter) => h('select', { value, disabled: saving || discard,
      'aria-label': t('memoryKind'), onChange: e => change(e.target.value) },
    filter && h('option', { value: '' }, t('memoryAll')),
    Object.entries(KINDS).map(([id, name]) => h('option', { key: id, value: id }, t(name))))
    const source = record => h('div', { className: 'kden-mem-source kden-mem-meta' },
      t('memorySource'), ' · ', record.source ? h('bdi', null, `${record.source.sessionId} #${record.source.seq}`) : t('memoryManual'),
      record.source?.quote && h('blockquote', { className: 'kden-mem-quote', dir: 'auto' }, record.source.quote))

    function editor() {
      const { base, text } = draft
      const title = t(base ? 'memoryModify' : 'memoryAdd')
      return h('form', { className: 'kden-mem-edit', 'aria-label': title, onSubmit: e => { e.preventDefault(); save() } },
        line(h('strong', null, title), kindPicker(draft.kind, kind => edit({ ...draft, kind }), false)),
        h('label', { className: 'kden-mem-body' }, h('span', { className: 'kden-mem-line kden-mem-meta' }, t('memoryBody'),
          h('span', { className: 'kden-mem-count' }, `${text.length} / ${LIMIT}`)),
        h('textarea', { value: text, rows: 4, maxLength: LIMIT, ref: textField, autoFocus: true, dir: 'auto',
          required: true, readOnly: saving || discard, 'aria-label': t('memoryBody'), onChange: e => edit({ ...draft, text: e.target.value }) })),
        duplicate && status(t('memoryExists'), true),
        base?.verified && changed(draft) && status(t('memoryDowngrade')),
        discard ? line(status(t('memoryDiscardPrompt')), actions(
          button(t('memoryKeep'), cancel, { autoFocus: true }), button(t('memoryDiscard'), close, {}, 'kden-mem-remove')))
          : h('div', { className: 'kden-mem-actions kden-mem-end' },
            button(t('memoryCancel'), cancel, { disabled: saving }),
            button(t('memorySave'), undefined, { disabled: !canSave, type: 'submit' }, 'kden-mem-primary')),
        base && source(base))
    }

    function row(record) {
      const { id, text, verified, kind, updatedAt } = record
      const open = expanded === id
      const date = new Date(updatedAt)
      return h('article', { key: id, className: 'kden-mem-record' },
        h('button', { type: 'button', className: 'kden-mem-preview', 'aria-expanded': open, ref: open ? rowButton : null,
          disabled: fixed, onClick: () => expand(open ? null : id) },
        h('span', { className: 'kden-mem-line kden-mem-meta' },
          h('span', { className: 'kden-mem-kind' }, h('i', { className: 'kden-mem-chevron', 'aria-hidden': true }),
            t(KINDS[kind]), kind === 'conclusion' && h('span', { className: verified ? 'kden-mem-status' : '' },
              ' · ', t(verified ? 'memoryVerified' : 'memoryCandidate'))),
          h('time', { title: `${t('memoryUpdated')} · ${date.toLocaleString()}` }, date.toLocaleDateString())),
        !open && h('span', { className: 'kden-mem-copy', dir: 'auto' }, text)),
        open && h(React.Fragment, null, h('div', { className: 'kden-mem-copy', dir: 'auto' }, text), source(record),
          line(actions(button(t('memoryEdit'), () => begin(record), { disabled: blocked }),
            kind === 'conclusion' && button(t(verified ? 'memoryUnverify' : 'memoryVerify'), () => {
              void commit({ action: 'update', ...identity(record), kind, text, verified: !verified })
            }, { disabled: blocked })),
          button(t('memoryDelete'), () => { setRemoval(record); notify('') }, { disabled: blocked }, 'kden-mem-remove'))))
    }

    function library() {
      if (draft) return editor()
      if (removal) return h('div', { className: 'kden-mem-record' },
        line(h('strong', null, t('memoryDeletePrompt')), actions(
          button(t('memoryCancel'), cancel, { disabled: saving, autoFocus: true }),
          button(t('memoryRemove'), () => commit({ action: 'remove', ...identity(removal) }),
            { disabled: blocked || !!conflict }, 'kden-mem-remove'))),
        h('div', { className: 'kden-mem-copy', dir: 'auto' }, removal.text), source(removal))
      if (!target || !list.data || list.failed === 'read') return null
      if (!records.length) return status(t('memoryEmpty'))
      return h(React.Fragment, null,
        h('div', { className: 'kden-mem-line kden-mem-filter' },
          h('label', { className: 'kden-mem-search' }, t('memorySearch'), h('input', { type: 'search', value: search,
            'aria-label': t('memorySearch'), disabled: saving, onChange: e => { setSearch(e.target.value); expand(null) } })),
          kindPicker(kind, value => { setKind(value); expand(null) }, true)),
        visible.length ? visible.map(row) : status(t('memoryNoMatch')))
    }

    return h('div', { className: 'kden-mem', onKeyDown: key }, h('style', null, MEMORY_CSS),
      h('label', { className: 'kden-pref-row' }, h('span', null, t('memoryDefault')),
        picker(t, t('memoryDefault'), settings.data?.defaultMode, settings, async mode => {
          notify('')
          if (await settings.commit({ action: 'setDefault', mode, expected: settings.data.defaultMode })) notify('memoryDefaultSaved')
        })), error(settings),
      h('div', { className: 'kden-mem-line kden-mem-scopes' }, actions(
        button(t('memoryPersonalScope'), () => choose('personal'), { 'aria-pressed': !project, disabled: fixed }),
        button(t('memoryProjectScope'), () => choose('project'), { 'aria-pressed': project, disabled: fixed })),
      !draft && !removal && button(t('memoryAdd'), () => begin(null), { ref: addButton, disabled: blocked }, 'kden-mem-primary')),
      project && projects.length > 0 && h('label', { className: 'kden-mem-line kden-mem-session' }, t('memoryDirectory'),
        h('select', { value: selected?.projectId ?? '', 'aria-label': t('memoryDirectory'), title: selected?.label,
          disabled: fixed || !!settings.busy, onChange: e => choose('project', e.target.value) },
        !selected && h('option', { value: '', disabled: true }, t(projectId ? 'memoryMissing' : 'memoryChoose')),
        projects.map(item => h('option', { key: item.projectId, value: item.projectId }, projectName(item.label))))),
      project && !settings.data && settings.busy && status(t('memoryLoading')),
      project && !selected && (projectId || !projects.length) && !settings.busy && !settings.error && line(
        status(t(projectId ? 'memoryMissing' : 'memoryNoProject'), !!projectId), button(t('memoryRefresh'), settings.refresh)),
      error(list), conflict && !list.error && status(t('memoryConflict'), true),
      saving ? status(t('memorySaving')) : list.busy && !list.data ? status(t('memoryLoading')) : notice && status(t(notice)),
      library())
  }
}
