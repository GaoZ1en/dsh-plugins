import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { SkillsMcpApi } from './api.ts'
import type { ImportResult, McpList, McpMutationResult, McpRuntimeWarning, McpServerSummary, ScannedSkill, SkillDetail, SkillSummary } from '../protocol.ts'
import { editMcpForm, emptyForm, mcpDraftStatus, reloadMcpDraft, type McpForm } from './form.ts'
import { McpEditor } from './McpEditor.tsx'
import { mcpCapabilities, skillCapabilities } from './capabilities.ts'
import { matchesQuery, filterSkills, finishMcpMutation, refreshOnConflict } from './view.ts'
import type { SkillsMcpKey, Translate } from './locales.ts'
import css from './settings-card.module.css'

const api = new SkillsMcpApi()
const errorText = (error: unknown) => error instanceof Error ? error.message : String(error)

/** Ignore superseded responses and responses arriving after unmount. */
function useResource<T>(loader: () => Promise<T>) {
  const [state, setState] = useState<{ value?: T; loading: boolean; error: string }>({ loading: true, error: '' })
  const serial = useRef(0)
  const reload = useCallback(async (invalidate = false) => {
    const request = ++serial.current
    setState(previous => ({ ...(invalidate ? {} : previous), loading: true, error: '' }))
    try {
      const value = await loader()
      if (request === serial.current) setState({ value, loading: false, error: '' })
    } catch (error) {
      if (request === serial.current) setState({ loading: false, error: errorText(error) })
    }
  }, [loader])
  useEffect(() => { void reload(); return () => { serial.current++ } }, [reload])
  return { ...state, reload }
}

function useOperation() {
  const lock = useRef(false)
  const mounted = useRef(true)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [area, setArea] = useState('list')
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const run = async (operation: () => Promise<void>, area = 'list') => {
    if (lock.current) return
    lock.current = true
    setBusy(true); setMessage(''); setArea(area)
    try { await operation() }
    catch (error) { if (mounted.current) setMessage(errorText(error)) }
    finally { lock.current = false; if (mounted.current) setBusy(false) }
  }
  return { busy, message, area, setMessage, run }
}

function Icon({ name }: { name: 'search' | 'refresh' | 'chevron' | 'plus' }) {
  const paths = { search: 'm21 21-5-5 M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
    refresh: 'M20 7v5h-5 M4 17v-5h5 M6 7a7 7 0 0 1 12-1l2 3 M4 15l2 3a7 7 0 0 0 12-1',
    chevron: 'm9 5 7 7-7 7', plus: 'M12 5v14 M5 12h14' }
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>
}

function Switch({ enabled, disabled, label, onChange, t }: { enabled: boolean; disabled: boolean; label: string; onChange: () => void; t: Translate }) {
  return <button type="button" className={css.switch} role="switch" aria-checked={enabled} aria-label={label} disabled={disabled} onClick={onChange}>
    <span className={css.switchLabel}>{t(enabled ? 'enabled' : 'disabled')}</span><span className={css.track}><span className={css.thumb} /></span>
  </button>
}

function Search({ query, setQuery, t }: { query: string; setQuery: (value: string) => void; t: Translate }) {
  return <label className={css.search}><Icon name="search" /><span className={css.searchLabel}>{t('search')}</span>
    <input type="search" aria-label={t('search')} value={query} onChange={event => setQuery(event.target.value)}
      onKeyDown={event => {
        if (event.key === 'Escape' && query && !event.nativeEvent.isComposing) {
          event.preventDefault(); event.stopPropagation(); setQuery('')
        }
      }} />
  </label>
}

export function SkillsMcpManager({ t, pickDirectory }: { t: Translate; pickDirectory: () => Promise<string | null> }) {
  const [tab, setTab] = useState<'skills' | 'mcp'>('skills')
  const [cwd, setCwd] = useState('')
  const workspaces = useResource(useCallback(() => api.workspaces(), []))
  const id = useId()
  const scopeInput = useRef<HTMLSelectElement>(null)
  const previousCwd = useRef(cwd)
  useEffect(() => {
    // A scope change remounts the resource panel and its select.
    if (previousCwd.current !== cwd) scopeInput.current?.focus()
    previousCwd.current = cwd
  }, [cwd])
  const scope = (busy: boolean) => <label className={css.scope}><span>{t('workspace')}</span>
    <select ref={scopeInput} value={cwd} title={cwd || t('global')} disabled={workspaces.loading || busy} onChange={event => setCwd(event.target.value)}>
      <option value="">{t('global')}</option>
      {cwd && !workspaces.value?.some(workspace => workspace.path === cwd) ? <option value={cwd} disabled>{cwd}</option> : null}
      {(workspaces.value || []).map(workspace => <option key={workspace.id} value={workspace.path}>{workspace.title}</option>)}
    </select>
  </label>
  return <div className={css.manager}>
    <div className={css.tabs} role="tablist" aria-label={t('title')}>
      {(['skills', 'mcp'] as const).map((key, index) => <button key={key} id={`${id}-${key}`} type="button" role="tab" aria-selected={tab === key}
        aria-controls={`${id}-${key}-panel`} tabIndex={tab === key ? 0 : -1} className={tab === key ? css.tabActive : css.tab}
        onKeyDown={event => {
          if (!event.altKey && !event.metaKey && !event.ctrlKey && !event.nativeEvent.isComposing && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
            event.preventDefault()
            const next = event.key === 'Home' ? 'skills' : event.key === 'End' ? 'mcp' : index === 0 ? 'mcp' : 'skills'
            setTab(next); event.currentTarget.ownerDocument.getElementById(`${id}-${next}`)?.focus()
          }
        }} onClick={() => setTab(key)}>{t(key)}</button>)}
    </div>
    <div id={`${id}-skills-panel`} role="tabpanel" aria-labelledby={`${id}-skills`} hidden={tab !== 'skills'}>
      <ErrorMessage message={workspaces.error} t={t} />
      <SkillsPanel key={cwd} cwd={cwd} scope={scope} reloadWorkspaces={workspaces.reload} t={t} pickDirectory={pickDirectory} />
    </div>
    <div id={`${id}-mcp-panel`} role="tabpanel" aria-labelledby={`${id}-mcp`} hidden={tab !== 'mcp'}>
      <McpPanel t={t} />
    </div>
  </div>
}

function SkillsPanel({ cwd, scope, reloadWorkspaces, t, pickDirectory }: { cwd: string; scope: (busy: boolean) => ReactNode; reloadWorkspaces: () => Promise<void>; t: Translate; pickDirectory: () => Promise<string | null> }) {
  const skills = useResource(useCallback(() => api.listSkills(cwd), [cwd]))
  const trash = useResource(useCallback(() => api.listTrash(cwd), [cwd]))
  const op = useOperation()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const [detail, setDetail] = useState<{ id: string; value?: SkillDetail; error?: string } | null>(null)
  const detailSerial = useRef(0)
  useEffect(() => () => { detailSerial.current++ }, [])
  const [dir, setDir] = useState('')
  const [scanned, setScanned] = useState<ScannedSkill[] | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [results, setResults] = useState<ImportResult[]>([])
  const refresh = async () => {
    detailSerial.current++
    setDetail(null)
    await Promise.all([skills.reload(), trash.reload()])
  }
  const view = async (skill: SkillSummary) => {
    const request = ++detailSerial.current
    if (detail?.id === skill.id) { setDetail(null); return }
    setDetail({ id: skill.id })
    try {
      const value = await api.readSkill(cwd, skill)
      if (request === detailSerial.current) setDetail({ id: skill.id, value })
    } catch (error) { if (request === detailSerial.current) setDetail({ id: skill.id, error: errorText(error) }) }
  }
  const changeDir = (value: string) => { if (op.area === 'import') op.setMessage(''); setDir(value); setScanned(null); setSelected(new Set()); setResults([]) }
  const items = filterSkills(skills.value || [], query, filter)
  const id = useId()
  return <div className={css.panel} aria-busy={op.busy}>
    <div className={css.toolbar}>
      {scope(op.busy)}
      <button type="button" className={css.iconBtn} title={t('refresh')} aria-label={t('refresh')} disabled={op.busy || skills.loading}
        onClick={() => { if (op.area === 'list') op.setMessage(''); void Promise.all([refresh(), reloadWorkspaces()]) }}><Icon name="refresh" /></button>
    </div>
    <div className={css.toolbar}>
      <Search query={query} setQuery={setQuery} t={t} />
      <select className={css.filterSelect} aria-label={t('filter')} value={filter} onChange={event => setFilter(event.target.value)}>
        {(['all', 'enabled', 'disabled'] as const).map(key => <option key={key} value={key}>{t(key)}</option>)}
      </select>
      {skills.value ? <span className={css.count}>{items.length} / {skills.value.length}</span> : null}
    </div>
    <ErrorMessage message={skills.error || (op.area === 'list' ? op.message : '')} t={t} />
    <div className={css.list} aria-busy={skills.loading}>
      {!skills.value && skills.loading ? <p className={css.empty} role="status">{t('loading')}</p> : !items.length && !skills.error ? <p className={css.empty}>{t(skills.value?.length ? 'noMatches' : 'empty')}</p> : items.map((skill, index) => {
        const capabilities = skillCapabilities(skill)
        const open = detail?.id === skill.id
        const detailId = `${id}-${index}`
        return <div className={css.item} key={skill.id}>
          <div className={css.row}>
            <button type="button" className={css.itemButton} aria-expanded={open} aria-controls={open ? detailId : undefined} onClick={() => void view(skill)}>
              <span className={css.titleLine}><span className={css.name}>{skill.name}</span><span className={css.badge}>{t(skill.level)}</span>
                {capabilities.sourceDisabled ? <span className={css.warning}>{t('sourceDisabledHint')}</span> : !capabilities.toggle ? <span className={css.badge}>{t('switchUnavailable')}</span> : null}</span>
              <span className={css.desc}>{skill.description}</span>
            </button>
            <Switch enabled={skill.enabled} t={t} label={`${skill.name} · ${cwd || t('global')}`} disabled={op.busy || skills.loading || !capabilities.toggle || (capabilities.sourceDisabled && !skill.enabled)}
              onChange={() => void op.run(async () => { await api.toggleSkill(cwd, skill, !skill.enabled); await refresh() })} />
            <button type="button" className={css.iconBtn} aria-expanded={open} aria-controls={open ? detailId : undefined} aria-label={`${t(open ? 'hide' : 'details')} · ${skill.name}`}
              onClick={() => void view(skill)}><span className={open ? css.chevronOpen : css.chevron}><Icon name="chevron" /></span></button>
          </div>
          {open ? <div className={css.detail} id={detailId}>
            <p className={css.detailDescription}>{skill.description}</p>
            <dl className={css.metadata}><dt>{t('source')}</dt><dd>{skill.source}{!skill.writable ? ` · ${t('readOnly')}` : ''}</dd>
              <dt>{t('path')}</dt><dd>{skill.path}</dd></dl>
            {detail.error ? <ErrorMessage message={detail.error} t={t} /> : detail.value ? <>
              {detail.value.whenToUse ? <p className={css.note}>{t('when')} · {detail.value.whenToUse}</p> : null}
              <pre className={css.pre} tabIndex={0} aria-label={skill.name}>{detail.value.content}</pre>
            </> : <p role="status">{t('loading')}</p>}
            {capabilities.trash ? <button className={css.btnDanger} type="button" disabled={op.busy || skills.loading} onClick={() => {
              if (window.confirm(t('trashConfirm'))) void op.run(async () => { await api.trashSkill(cwd, skill); await refresh() })
            }}>{t('trash')}</button> : null}
          </div> : null}
        </div>
      })}
    </div>
    <details className={css.disclosure}>
      <summary>{t('importTitle')}</summary>
      <div className={css.disclosureBody}>
        <div className={css.list}><label className={css.fieldLabel}><span className={css.fieldName}>{t('directory')}</span>
          <span className={css.fieldControl}><input className={css.input} value={dir} disabled={op.busy} onChange={event => changeDir(event.target.value)} /></span>
        </label></div>
        <div className={css.inline}>
          <button className={css.btn} type="button" disabled={op.busy} onClick={() => void op.run(async () => { const path = await pickDirectory(); if (path) changeDir(path) }, 'import')}>{t('chooseDirectory')}</button>
          <button className={css.btn} type="button" disabled={op.busy || !dir.trim()} onClick={() => void op.run(async () => {
            setScanned(null); setSelected(new Set()); setResults([])
            setScanned(await api.scanSkills(cwd, dir.trim()))
          }, 'import')}>{t('scan')}</button>
        </div>
        <div className={css.list}>{scanned?.length === 0 ? <p className={css.empty}>{t('empty')}</p> : scanned?.map(skill => <label className={css.row} key={skill.id}>
          <input type="checkbox" disabled={op.busy} checked={selected.has(skill.id)} onChange={event => setSelected(previous => {
            const next = new Set(previous); if (event.target.checked) next.add(skill.id); else next.delete(skill.id); return next
          })} /><span className={css.main}><span className={css.name}>{skill.name}</span><span className={css.note}> · {t(skill.kind)}</span><span className={css.path}>{skill.sourcePath}</span></span>
        </label>)}</div>
        {scanned?.length ? <button className={css.btnPrimary} type="button" disabled={op.busy || !selected.size} onClick={() => void op.run(async () => {
          const chosen = scanned.filter(skill => selected.has(skill.id)).map(({ id, revision }) => ({ id, revision }))
          if (!chosen.length) throw new Error(t('selectFirst'))
          setResults(await api.importSkills(cwd, chosen)); setSelected(new Set()); setScanned(null); await refresh()
        }, 'import')}>{t('importSelected')} ({selected.size})</button> : null}
        {results.length ? <div role="status"><h4 className={css.h}>{t('imported')}</h4>{results.map((result, index) => <p key={index} className={result.ok ? css.success : css.error}>
          {result.name} · {t(result.ok ? 'importOk' : 'importFailed')}{result.reason ? ` · ${result.reason}` : ''}
        </p>)}</div> : null}
        <ErrorMessage message={op.area === 'import' ? op.message : ''} t={t} />
      </div>
    </details>
    <details className={css.disclosure}>
      <summary>{t('trashTitle')}<span className={css.count}>{trash.value?.length ?? '—'}</span></summary>
      <div className={css.disclosureBody}>
        <ErrorMessage message={trash.error} t={t} />
        <div className={css.list}>{trash.error ? null : trash.loading ? <p role="status">{t('loading')}</p> : !trash.value?.length ? <p className={css.empty}>{t('empty')}</p> : trash.value.map(item => <div className={css.row} key={item.id}>
          <div className={css.main}><div className={css.name}>{item.name}</div><div className={css.path}>{item.originalPath}</div><div className={css.note}>{item.deletedAt}</div></div>
          <button type="button" className={css.btn} disabled={op.busy} onClick={() => void op.run(async () => { await api.restoreTrash(cwd, item.id); await refresh() }, 'trash')}>{t('restore')}</button>
        </div>)}</div>
        <ErrorMessage message={op.area === 'trash' ? op.message : ''} t={t} />
      </div>
    </details>
  </div>
}

const statusKeys: Record<McpServerSummary['status'], SkillsMcpKey> = {
  loading: 'loadingStatus', loaded: 'loaded', failed: 'failed', stopped: 'stopped', external: 'external', pending: 'pending',
}
const warningKeys: Record<McpRuntimeWarning, SkillsMcpKey> = {
  NATIVE_UNAVAILABLE: 'inventoryPending', DISPOSE_FAILED: 'cleanupFailed', RUNTIME_SYNC_FAILED: 'runtimeIncomplete', LOCK_RELEASE_FAILED: 'lockReleaseFailed',
}
function McpPanel({ t }: { t: Translate }) {
  const list = useResource<McpList>(useCallback(() => api.listMcp(), []))
  const op = useOperation()
  const [draft, setDraft] = useState<McpForm | null>(null)
  const formOpen = draft !== null
  const [expanded, setExpanded] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [note, setNote] = useState<'' | 'saved' | 'testOk'>('')
  const [lastWarning, setLastWarning] = useState<McpRuntimeWarning>()
  const warning = list.value ? list.value.runtimeWarning : lastWarning
  const mutate = (write: Promise<McpMutationResult>, close?: () => void) => finishMcpMutation(write, result => {
    close?.(); setNote('saved'); setLastWarning(result?.runtimeWarning)
  }, () => list.reload(true))
  const addButton = useRef<HTMLButtonElement>(null)
  const opener = useRef<HTMLButtonElement | null>(null)
  const formId = useId()
  useEffect(() => {
    if (formOpen || op.busy || !opener.current) return
    const previous = opener.current
    opener.current = null
    if (document.activeElement === document.body) {
      const target = previous.isConnected && !previous.disabled ? previous : addButton.current
      target?.focus()
    }
  }, [formOpen, op.busy])
  const clearFeedback = () => { setNote(''); op.setMessage('') }
  const start = (button: HTMLButtonElement, initial: McpForm) => {
    opener.current = button
    clearFeedback()
    setDraft(initial)
  }
  const edit = (button: HTMLButtonElement, server: McpServerSummary) => {
    if (!mcpCapabilities(server).edit || !list.value) return
    start(button, editMcpForm(server, list.value.revision))
  }
  const status = draft && list.value ? mcpDraftStatus(draft, list.value) : undefined
  const reloadEntry = () => {
    if (!draft || !list.value || op.busy || list.loading) return
    const next = reloadMcpDraft(draft, list.value, () => window.confirm(t('reloadConfirm')))
    if (next !== draft) { clearFeedback(); setDraft(next) }
  }
  const items = (list.value?.servers || []).filter(server => matchesQuery(query, server.name, server.command, server.url))
  return <div className={css.panel} aria-busy={op.busy}>
    <div className={css.toolbar}>
      <Search query={query} setQuery={setQuery} t={t} />
      <button className={css.iconBtn} type="button" title={t('refresh')} aria-label={t('refresh')} disabled={op.busy || list.loading} onClick={() => { if (!formOpen) op.setMessage(''); void list.reload() }}><Icon name="refresh" /></button>
      <span className={css.badge}>{t('global')}</span>
      <button ref={addButton} className={css.btnPrimary} type="button" disabled={op.busy || formOpen} aria-expanded={formOpen} aria-controls={formOpen ? formId : undefined}
        onClick={event => start(event.currentTarget, emptyForm())}><Icon name="plus" />{t('addServer')}</button>
    </div>
    {!formOpen ? <ErrorMessage message={op.message} t={t} /> : null}
    {list.error ? <p className={css.error} role="alert">{t('listUnavailable')} · {list.error}</p> : null}
    {warning ? <p className={css.warning} role="status">{t(warningKeys[warning])}</p> : null}
    {note === 'saved' ? <p className={css.success} role="status">{t(note)}</p> : null}
    {draft ? <McpEditor key={draft.revision ?? 'new'} id={formId} t={t} initial={draft} busy={op.busy} area={op.area}
      canSave={status?.revision !== undefined && !list.loading} stale={status?.stale} reloadEntry={list.loading ? undefined : reloadEntry}
      error={op.message} tested={note === 'testOk'} clearFeedback={clearFeedback} cancel={() => { setDraft(null); clearFeedback() }}
      submit={(action, server) => void op.run(async () => {
        if (action === 'save') {
          if (status?.revision === undefined || list.loading || (server.enabled && !window.confirm(t('enableConfirm')))) return
          await mutate(refreshOnConflict(api.saveMcp(server, status.revision), list.reload), () => setDraft(null))
        } else {
          if (!window.confirm(t('testConfirm'))) return
          const result = await api.testMcp(server)
          if (!result.ok) throw new Error(`${t('testFailed')} ${result.error || ''}`.trim())
          setNote('testOk')
        }
      }, action)} /> : null}
    <div className={css.list} aria-busy={list.loading}>
      {!list.value && list.loading ? <p className={css.empty} role="status">{t('loading')}</p> : !items.length && !list.error ? <p className={css.empty}>{t(list.value?.servers.length ? 'noMatches' : 'empty')}</p> : items.map((server, index) => {
        const capabilities = mcpCapabilities(server)
        const open = expanded === server.id
        const detailId = `${formId}-detail-${index}`
        return <div className={css.item} key={server.id}>
          <div className={css.row}>
            <button type="button" className={css.itemButton} aria-expanded={open} aria-controls={open ? detailId : undefined} onClick={() => setExpanded(open ? null : server.id)}>
              <span className={css.titleLine}><span className={css.name}>{server.name}</span><span className={css.badge}>{t(server.source === 'native' ? 'native' : 'managed')}</span>
                {server.cleanupPending || !capabilities.toggle ? <span className={css.warning}>{t(server.cleanupPending ? 'cleanupPending' : 'switchUnavailable')}</span> : null}</span>
              <span className={css.serverMeta}><span className={css.status} data-status={server.status}><span className={css.dot} />{t(statusKeys[server.status])}</span><span>{server.toolCount} {t('tools')}</span><span>{server.transport}</span></span>
            </button>
            <Switch enabled={server.enabled} t={t} label={server.name} disabled={!capabilities.toggle || op.busy || list.loading || formOpen} onChange={() => {
              if (!list.value || (!server.enabled && !window.confirm(t('enableConfirm')))) return
              const revision = list.value.revision
              void op.run(async () => { setNote(''); await mutate(api.setMcpEnabled(server.id, !server.enabled, revision)) })
            }} />
            {capabilities.edit ? <button className={css.btn} type="button" disabled={op.busy || list.loading || formOpen} aria-label={`${t('edit')} · ${server.name}`} onClick={event => edit(event.currentTarget, server)}>{t('edit')}</button> : null}
            <button type="button" className={css.iconBtn} aria-expanded={open} aria-controls={open ? detailId : undefined} aria-label={`${t(open ? 'hide' : 'details')} · ${server.name}`} onClick={() => setExpanded(open ? null : server.id)}><span className={open ? css.chevronOpen : css.chevron}><Icon name="chevron" /></span></button>
          </div>
          {server.error ? <div className={css.rowError}><ErrorMessage message={server.error} t={t} /></div> : null}
          {open ? <div className={css.detail} id={detailId}>
            <dl className={css.metadata}>
              {server.command || server.url ? <><dt>{t(server.transport === 'stdio' ? 'command' : 'url')}</dt>
                <dd>{server.transport === 'stdio' ? [server.command, ...(server.args || [])].join(' ') : server.url}</dd></> : null}
              {!server.writable ? <><dt>{t('source')}</dt><dd>{t('native')} · {t('readOnly')}</dd></> : null}</dl>
            {capabilities.remove ? <button className={css.btnDanger} type="button" disabled={op.busy || list.loading || formOpen} onClick={() => {
              if (!list.value || !window.confirm(t('removeConfirm'))) return
              const revision = list.value.revision
              void op.run(async () => { setNote(''); await mutate(api.deleteMcp(server.id, revision)) })
            }}>{t('remove')}</button> : null}
          </div> : null}
        </div>
      })}
    </div>
    {list.value?.legacyAvailable ? <span className={css.note}>{t('legacy')}</span> : null}
  </div>
}
function ErrorMessage({ message, t }: { message: string; t: Translate }) {
  return message ? <p className={css.error} role="alert">{t('error')} · {message}</p> : null
}
