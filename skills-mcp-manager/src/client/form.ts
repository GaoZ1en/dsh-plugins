import type { McpList, McpServerConfig, McpServerSummary } from '../protocol.ts'
import { mcpCapabilities } from './capabilities.ts'
import type { Translate } from './locales.ts'

export interface McpForm {
  id?: string
  revision?: number
  name: string
  transport: 'stdio' | 'streamable-http'
  enabled: boolean
  command: string
  args: string
  cwd: string
  url: string
  envRefs: string
  headerRefs: string
}
export const emptyForm = (): McpForm => ({
  name: '', transport: 'stdio', enabled: false, command: '', args: '', cwd: '', url: '', envRefs: '', headerRefs: '',
})
export function refsText(refs?: Record<string, string>): string {
  return Object.entries(refs || {}).map(([key, value]) => `${key}=${value}`).join('\n')
}
export function editMcpForm(server: McpServerSummary, revision: number): McpForm {
  return { id: server.id, revision, name: server.name, transport: server.transport, enabled: server.enabled,
    command: server.command || '', args: (server.args || []).join('\n'), cwd: server.cwd || '', url: server.url || '',
    envRefs: refsText(server.envRefs), headerRefs: refsText(server.headerRefs) }
}

/** Refresh updates the inventory, never the draft's concurrency token. */
export function mcpDraftStatus(draft: McpForm, list: McpList) {
  if (!draft.id) return { revision: list.revision }
  const server = list.servers.find(item => item.id === draft.id)
  if (!server || !mcpCapabilities(server).edit) return { stale: 'draftUnavailable' as const }
  if (draft.revision !== list.revision) return { stale: 'draftExpired' as const, server }
  return { revision: draft.revision }
}

export function reloadMcpDraft(draft: McpForm, list: McpList, confirm: () => boolean): McpForm {
  const { server } = mcpDraftStatus(draft, list)
  return server && confirm() ? editMcpForm(server, list.revision) : draft
}

export class McpFieldError extends Error {
  readonly field: 'name' | 'command' | 'url' | 'cwd' | 'envRefs' | 'headerRefs'
  constructor(field: McpFieldError['field'], message: string) {
    super(message)
    this.field = field
  }
}
function parseRefs(text: string, field: 'envRefs' | 'headerRefs', t: Translate): Record<string, string> {
  const result: Record<string, string> = Object.create(null)
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    const at = line.indexOf('=')
    const key = line.slice(0, at).trim(), value = line.slice(at + 1).trim()
    if (at <= 0 || !key || !value || Object.hasOwn(result, key)) throw new McpFieldError(field, t('invalidRefs'))
    result[key] = value
  }
  return result
}

/** Pure wire-payload builder shared by Save and Test. Host validates reference syntax and paths. */
export function buildMcpServer(form: McpForm, t: Translate): McpServerConfig {
  if (!form.name.trim()) throw new McpFieldError('name', t('required'))
  const target = form.transport === 'stdio' ? 'command' : 'url'
  if (!form[target].trim()) throw new McpFieldError(target, t('required'))
  const base: McpServerConfig = {
    ...(form.id ? { id: form.id } : {}), name: form.name.trim(), transport: form.transport, enabled: form.enabled,
  }
  if (form.transport === 'streamable-http') return { ...base, url: form.url.trim(), headerRefs: parseRefs(form.headerRefs, 'headerRefs', t) }
  const cwd = form.cwd.trim()
  // Browser and Host platforms can differ. Accept POSIX and Windows roots here;
  // the actual Host still enforces its own isAbsolute and permission checks.
  if (cwd && (cwd.length > 4096 || /[\x00-\x1f\x7f]/.test(cwd) || !/^(?:[a-z]:)?[\\/]/i.test(cwd))) {
    throw new McpFieldError('cwd', t('invalidCwd'))
  }
  return {
    ...base, command: form.command.trim(), args: form.args.split('\n').filter(value => value !== ''),
    ...(cwd ? { cwd } : {}), envRefs: parseRefs(form.envRefs, 'envRefs', t),
  }
}
