import { useEffect, useRef, useState } from 'react'
import type { McpServerConfig } from '../protocol.ts'
import { buildMcpServer, McpFieldError, type McpForm } from './form.ts'
import type { Translate } from './locales.ts'
import css from './settings-card.module.css'

type EditorProps = {
  id: string
  t: Translate
  initial: McpForm
  busy: boolean
  area: string
  canSave: boolean
  stale?: 'draftExpired' | 'draftUnavailable'
  reloadEntry?(): void
  error: string
  tested: boolean
  clearFeedback(): void
  cancel(): void
  submit(action: 'save' | 'test', server: McpServerConfig): void
}

/** Draft-only editor. Saving or connecting still requires an explicit action in the parent. */
export function McpEditor({ id, t, initial, busy, area, canSave, stale, reloadEntry, error, tested, clearFeedback, cancel, submit }: EditorProps) {
  const [form, setForm] = useState(initial)
  const [issue, setIssue] = useState<McpFieldError>()
  const editor = useRef<HTMLElement>(null)
  const advanced = useRef<HTMLDetailsElement>(null)
  const lastAction = useRef<HTMLButtonElement | null>(null)
  const reloadButton = useRef<HTMLButtonElement>(null)
  const stdio = form.transport === 'stdio'
  useEffect(() => { editor.current?.querySelector<HTMLInputElement>('[name="name"]')?.focus() }, [])
  useEffect(() => {
    if (!issue) return
    const input = editor.current?.querySelector<HTMLElement>(`[name="${issue.field}"]`)
    if (input && advanced.current?.contains(input)) advanced.current.open = true
    input?.focus()
  }, [issue])
  useEffect(() => {
    // Disabling the fieldset can drop keyboard focus while awaiting a response.
    if (!busy && lastAction.current) {
      if (document.activeElement === document.body) {
        const target = lastAction.current.disabled ? reloadButton.current : lastAction.current
        if (!target || target.disabled) return
        target.focus()
      }
      lastAction.current = null
    }
  }, [busy, canSave, stale, reloadEntry])
  const patch = (change: Partial<McpForm>) => {
    setForm(previous => ({ ...previous, ...change }))
    if (issue && (issue.field in change || 'transport' in change)) setIssue(undefined)
    clearFeedback()
  }
  const discard = () => {
    if (!busy && (JSON.stringify(form) === JSON.stringify(initial) || window.confirm(t('discard')))) cancel()
  }
  const attempt = (action: 'save' | 'test', button: HTMLButtonElement) => {
    if (busy || (action === 'save' && !canSave)) return
    clearFeedback()
    let server: McpServerConfig
    try { server = buildMcpServer(form, t) }
    catch (err) {
      if (!(err instanceof McpFieldError)) throw err
      setIssue(err)
      return
    }
    setIssue(undefined)
    lastAction.current = button
    submit(action, server)
  }
  const field = (key: 'name' | 'transport' | 'command' | 'url' | 'args' | 'cwd' | 'envRefs' | 'headerRefs') => {
    const fieldId = `${id}-${key}`
    const invalid = issue?.field === key
    const props = {
      name: key, id: fieldId, value: form[key], className: css.input,
      'aria-invalid': invalid || undefined, 'aria-describedby': invalid ? `${fieldId}-error` : undefined,
    }
    return <div className={css.fieldLabel} key={key}>
      <label className={css.fieldName} htmlFor={fieldId}>{t(key)}</label>
      <div className={css.fieldControl}>
        {key === 'transport' ? <select {...props} onChange={e => patch({ transport: e.target.value as McpForm['transport'] })}>
          <option value="stdio">stdio</option><option value="streamable-http">streamable-http</option>
        </select> : key === 'args' || key === 'envRefs' || key === 'headerRefs' ?
          <textarea {...props} rows={key === 'args' ? 3 : 2} autoComplete="off" spellCheck={false} onChange={e => patch({ [key]: e.target.value })} /> :
          <input {...props} maxLength={key === 'name' ? 32 : undefined} autoComplete="off" spellCheck={false} onChange={e => patch({ [key]: e.target.value })} />}
        {invalid ? <span id={`${fieldId}-error`} role="alert" className={css.error}>{issue.message}</span> : null}
      </div>
    </div>
  }
  return <section ref={editor} className={css.editor} id={id} aria-labelledby={`${id}-title`} onKeyDown={event => {
    if (event.key !== 'Escape' || event.nativeEvent.isComposing || event.defaultPrevented) return
    event.preventDefault(); event.stopPropagation(); discard()
  }}>
    <h3 className={css.h} id={`${id}-title`}>{t(form.id ? 'editServer' : 'addServer')}</h3>
    <fieldset className={css.form} disabled={busy}>
      <div className={css.list}>
        {field('name')}{field('transport')}{field(stdio ? 'command' : 'url')}{stdio ? field('args') : null}
      </div>
      <details ref={advanced} className={css.disclosure} open={Boolean(initial.cwd || initial.envRefs || initial.headerRefs)}>
        <summary>{t('advanced')}
          {issue && (issue.field === 'cwd' || issue.field === 'envRefs' || issue.field === 'headerRefs') ?
            <span className={css.advancedError}>{issue.message}</span> : null}
        </summary>
        <div className={css.disclosureBody}>
          <div className={css.list}>{stdio ? <>{field('cwd')}{field('envRefs')}</> : field('headerRefs')}</div>
        </div>
      </details>
      <label className={css.checkLabel}><input type="checkbox" checked={form.enabled} onChange={event => patch({ enabled: event.target.checked })} />{t('enableOnSave')}</label>
      {stale ? <div className={css.inline}>
        <p className={css.error} role="alert">{t(stale)}</p>
        {stale === 'draftExpired' ? <button ref={reloadButton} className={css.btn} type="button" disabled={!reloadEntry} onClick={reloadEntry}>{t('reloadEntry')}</button> : null}
      </div> : null}
      {error && (!stale || area !== 'save') ? <p className={css.error} role="alert">{t('error')} · {error}</p> : null}
      {tested ? <p className={css.success} role="status">{t('testOk')}</p> : null}
      <div className={css.inline}>
        <button className={css.btnPrimary} type="button" disabled={!canSave} onClick={event => attempt('save', event.currentTarget)}>{t(busy && area === 'save' ? 'saving' : 'save')}</button>
        <button className={css.btn} type="button" onClick={event => attempt('test', event.currentTarget)}>{t(busy && area === 'test' ? 'testing' : 'test')}</button>
        <button className={css.btn} type="button" onClick={discard}>{t('cancel')}</button>
      </div>
    </fieldset>
  </section>
}
