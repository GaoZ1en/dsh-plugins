import { quickSessionItems } from '../modules/tabs/src/quick-open.mjs'
import { orderedWorkspaceIds } from '../modules/tabs/src/workspace-order.mjs'
import { denReadingPDFBoard } from './den-controller.mjs'

const denLauncherText = value => typeof value === 'string' ? value.trim() : ''
const denLauncherFold = value => denLauncherText(value).normalize('NFKC').toLocaleLowerCase()
const denLauncherBasename = value => denLauncherText(value).replace(/[\\/]+$/u, '').split(/[\\/]/u).at(-1) ?? ''
const denLauncherWorkspaceName = item => denLauncherText(item.title) || denLauncherBasename(item.path) || item.workspaceId

// A home suggestion must look like an address before the web resolver runs:
// it accepts arbitrary text as a search, but the launcher's home must not.
function denLauncherAddressIntent(input) {
  if (/\s/u.test(input)) return false
  if (/^(?:https?:)?\/\//iu.test(input)) return true
  // Conservative bare addresses: a complete host (including IDNs), localhost
  // or IPv6. Reject relative paths, empty labels and unfinished host/port text.
  const host = input.match(/^((?:localhost|\[[\da-f:.]+\]|[^\s/?#:@]+\.[^\s/?#:@]+))(?::\d+)?(?:[/?#]|$)/iu)?.[1]
  if (!host) return false
  if (host.startsWith('[') || host.toLowerCase() === 'localhost') return true
  return host.split('.').every(label => /^[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?$/u.test(label))
}

function denLauncherWebRow(input, resolveWeb, t, explicitMode = false) {
  if (!input || typeof resolveWeb !== 'function') return null
  const address = denLauncherAddressIntent(input)
  if (!address && !explicitMode) return null
  try {
    const resolved = resolveWeb(input)
    if (typeof resolved !== 'string' || !resolved || !/^https?:\/\//iu.test(resolved)) return null
    const url = new URL(resolved)
    if (url.username || url.password) return null
    const search = url.searchParams.get('q') === input
    // A host-looking input resolved as a search is not an address suggestion.
    if (search && !explicitMode) return null
    // Execution still sends the original input through openWeb, not around it.
    return { id: 'web:input', kind: 'web', title: t(search ? 'launcherSearchWeb' : 'launcherOpenAddress'), detail: search ? input : url.href, value: input }
  } catch { return null }
}

/** Project metadata and policy checks into stable selectable rows. Does not
 * navigate, create anything or make remote requests. `resolveWeb` and
 * `canOpenTerminal` must be synchronous, read-only policies supplied by the UI.
 * Terminal rows are candidates; UI and Host still enforce Session authorization. */
export function denLauncherRows({ desk, catalog, workspaces, workspaceOrder, query, mode = 'home', terminalAvailable,
  fileAvailable, snippetsAvailable, fileBoardId, webBoardId, t = key => key, indexes, resolveWeb, canOpenTerminal } = {}) {
  const input = denLauncherText(query)
  const active = desk?.boards?.find(board => board.id === desk.activeBoardId)
  const fileTarget = desk?.boards?.find(board => board.id === fileBoardId && ['web', 'file'].includes(board.kind))
  const standaloneFile = { id: 'action:file-new-board', kind: 'file', title: t('launcherOpenFileNewBoard'), fileBoardId: null }
  const fileRows = fileAvailable !== true ? [] : fileTarget ? [
    { id: 'action:file', kind: 'file', title: t('launcherOpenFileHere'), fileBoardId: fileTarget.id }, standaloneFile,
  ] : typeof fileBoardId === 'string' ? [] : [
    { id: 'action:file', kind: 'file', title: t('launcherOpenFile') },
    ...(active && ['file', 'web'].includes(active.kind) ? [standaloneFile] : []),
  ]
  const webRows = row => !row ? [] : typeof webBoardId === 'string' ? [
    { ...row, title: t('launcherOpenWebHere'), webBoardId },
  ] : denReadingPDFBoard(active) ? [
    { ...row, title: t('launcherOpenWebHere') },
    { ...row, id: 'web:input-new-board', title: t('launcherOpenWebNewBoard'), webBoardId: null },
  ] : [row]
  const matchingFiles = () => {
    if (!input) return fileRows
    const needle = input.toLocaleLowerCase()
    return t('launcherOpenFile').toLocaleLowerCase().includes(needle) ? fileRows : fileRows.filter(row => row.title.toLocaleLowerCase().includes(needle))
  }
  if (mode === 'file') return matchingFiles()
  if (mode === 'web') return webRows(denLauncherWebRow(input, resolveWeb, t, true))
  const items = (workspaces?.items ?? []).filter(item => denLauncherText(item?.workspaceId))
  const itemById = new Map()
  for (const item of items) if (!itemById.has(item.workspaceId)) itemById.set(item.workspaceId, item)
  const archived = new Set(workspaces?.archivedSessionIds ?? [])
  const ownerBySession = new Map()
  for (const item of itemById.values()) {
    for (const id of item.sessionIds ?? []) if (!ownerBySession.has(id)) ownerBySession.set(id, item)
  }
  if (mode === 'workspace') {
    const terms = denLauncherFold(input).split(/\s+/u).filter(Boolean)
    const order = workspaceOrder?.ids ?? workspaceOrder
    return orderedWorkspaceIds([...itemById.values()], Array.isArray(order) ? [...new Set(order)] : []).flatMap(id => {
      const item = itemById.get(id)
      const title = denLauncherWorkspaceName(item)
      const detail = denLauncherText(item.path)
      const haystack = denLauncherFold(`${title}\n${detail}\n${id}`)
      return terms.every(term => haystack.includes(term))
        ? [{ id: `workspace:${id}`, kind: 'workspace', title, ...(detail ? { detail } : {}), value: id }]
        : []
    })
  }
  const local = []
  let focused = null
  for (const board of desk?.boards ?? []) {
    if ((board.kind !== 'session' && board.kind !== 'terminal') || !denLauncherText(board.sessionId)) continue
    if (!local.includes(board.sessionId)) local.push(board.sessionId)
    if (board.id === desk.activeBoardId) focused = board.sessionId
  }
  const catalogIds = new Set(catalog?.phase === 'ready' ? catalog.ids ?? [] : [])
  const isKnownSession = id => {
    const row = catalog?.byId?.[id]
    return typeof id === 'string' && catalogIds.has(id) && row?.id === id && !archived.has(id)
      && !id.startsWith('web:') && row.origin !== 'subagent' && row.removed !== true
  }
  const permitsTerminal = terminalAvailable === true
  const permitsSessionTerminal = id => {
    if (!permitsTerminal || !isKnownSession(id)) return false
    if (typeof canOpenTerminal !== 'function') return true
    try { return canOpenTerminal(id) === true } catch { return false }
  }
  const metadata = (data, needle, currentId) => quickSessionItems(data, workspaces, needle, currentId, t('untitled'), indexes)
  const sessionRows = results => results.map(item => ({ id: `session:${item.id}`, kind: 'session', title: item.title,
    ...(item.workspace ? { detail: item.workspace } : {}), value: item.id }))
  if (mode === 'terminal') {
    if (!permitsTerminal) return []
    const ids = [...catalogIds].filter(permitsSessionTerminal)
    // Terminal targets are real existing Sessions, including authorized blanks;
    // the search helper's blank hiding is specifically for opening chat history.
    const byId = Object.fromEntries(ids.map(id => {
      const { title, cwd, updatedAt } = catalog.byId[id]
      return [id, { id, title, cwd, updatedAt }]
    }))
    return metadata({ phase: 'ready', ids, byId }, input, focused).map(item => ({ id: `terminal:${item.id}`, kind: 'terminal',
      title: item.title, ...(item.workspace ? { detail: item.workspace } : {}), value: item.id }))
  }
  if (mode !== 'home') return []
  const snippets = snippetsAvailable === true ? { id: 'action:note-snippets', kind: 'snippets', title: t('fileSnippetSettings') } : null
  if (input) {
    const url = denLauncherWebRow(input, resolveWeb, t)
    const ids = [...catalogIds].filter(isKnownSession)
    const match = snippets && [snippets.title, 'LaTeX Suite', 'math snippets', '片段设置'].some(label => denLauncherFold(label).includes(denLauncherFold(input)))
    return [...webRows(url), ...matchingFiles(), ...(match ? [snippets] : []), ...sessionRows(metadata({ ...catalog, ids }, input, focused))]
  }
  // A focused authorized Session/Terminal is unambiguous. If a different kind
  // is focused, auto-target only when the current Desk has one valid choice.
  const localTerminalIds = local.filter(permitsSessionTerminal)
  const target = localTerminalIds.includes(focused) ? focused : localTerminalIds.length === 1 ? localTerminalIds[0] : null
  const owner = ownerBySession.get(target)
  const terminalDetail = owner ? denLauncherWorkspaceName(owner) : denLauncherBasename(catalog?.byId?.[target]?.cwd)
  const rows = [
    { id: 'action:workspace', kind: 'action', title: t('newSession'), next: 'workspace' },
    { id: 'action:web', kind: 'action', title: t('launcherOpenWeb'), next: 'web' },
    target ? { id: 'action:terminal', kind: 'terminal', title: t('terminal'), value: target,
      ...(terminalDetail ? { detail: terminalDetail } : {}) }
      : { id: 'action:terminal', kind: 'action', title: t('terminal'), next: 'terminal',
        ...(!permitsTerminal ? { disabled: true, detail: t('terminalUnavailable') } : {}) },
    ...fileRows, ...(snippets ? [snippets] : []),
  ]
  const localWorkspaces = new Set(local.filter(isKnownSession).map(id => ownerBySession.get(id)).filter(Boolean))
  if (localWorkspaces.size === 0) return rows
  const recentIds = [...catalogIds].filter(id => localWorkspaces.has(ownerBySession.get(id)) && isKnownSession(id) && !catalog.byId[id].blank)
  // Home recents are suggestions, not the directory: typed search and the
  // quick finder still expose all matching Sessions, including older ones.
  return rows.concat(sessionRows(metadata({ ...catalog, ids: recentIds }, '', null).slice(0, 6)))
}
