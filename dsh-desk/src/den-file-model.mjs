import { createDenDocumentEngine } from './den-document-engine.mjs'

// A local Desktop document is a pathname. Workspace references and transient
// browser snapshots are separate; the layout never contains a file handle.
export const DEN_NOTE_LIMIT = 4 * 1024 * 1024
export const DEN_PDF_LIMIT = 100 * 1024 * 1024
export const DEN_RASTER_LIMIT = 2 * 1024 * 1024
export const DEN_FILE_QUOTE_LIMIT = 16_000
export const denFileByteLimit = type => type === 'pdf' ? DEN_PDF_LIMIT : DEN_NOTE_LIMIT

export function denFileType(name) {
  if (typeof name !== 'string' || !name || name.length > 255 || /[\\/\u0000-\u001f\u007f]/u.test(name)) return null
  if (/\.pdf$/iu.test(name)) return 'pdf'
  if (/\.(?:md|markdown)$/iu.test(name)) return 'note'
  return null
}

export function denDocumentId(value) {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(value)
}

export function denLocalFilePath(value) {
  return typeof value === 'string' && value.length <= 4096 && value.startsWith('/')
    && !/[\u0000-\u001f\u007f]/u.test(value) && value.split('/').slice(1).every(part => part && part !== '.' && part !== '..')
}

export function denFileMeta(value) {
  if (!value || !['note', 'pdf'].includes(value.type) || denFileType(value.name) !== value.type) return null
  const result = { name: value.name, type: value.type }
  if (value.type === 'pdf') {
    if (Number.isSafeInteger(value.page) && value.page >= 1 && value.page <= 100000) result.page = value.page
    if (Number.isFinite(value.zoom) && value.zoom >= .25 && value.zoom <= 5) result.zoom = value.zoom
  }
  // A workspace ref may be restored only through DSH's own read authorization.
  const source = value.source
  if (source?.kind === 'workspace' && typeof source.sessionId === 'string' && source.sessionId.length > 0 && source.sessionId.length <= 512
    && !/[\u0000-\u001f\u007f]/u.test(source.sessionId) && typeof source.path === 'string' && source.path.length <= 4096
    && !source.path.startsWith('/') && !/[\\:\u0000-\u001f\u007f]/u.test(source.path)
    && source.path.split('/').every(part => part && part !== '.' && part !== '..') && source.path.split('/').at(-1) === value.name) {
    result.source = { kind: 'workspace', sessionId: source.sessionId, path: source.path }
  }
  if (source && !result.source) return null // Never reinterpret an invalid workspace ref as a local file.
  // A picked native original may retain its workspace reference for scoped
  // links only. The local path still owns the document bytes and save target.
  if (value.path !== undefined) {
    if (!denLocalFilePath(value.path) || value.path.split('/').at(-1) !== value.name) return null
    result.path = value.path
  }
  // Preserve only for one-time layout conversion, never for native file I/O.
  if (!source && !result.path && denDocumentId(value.documentId)) result.documentId = value.documentId
  return result
}

function denFileIssue(code) {
  return Object.assign(new Error(code), { code })
}
async function denReadSelectedFile(file, type) {
  if (!file || !Number.isSafeInteger(file.size) || file.size < 0 || file.size > denFileByteLimit(type)) throw denFileIssue('fileSize')
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (bytes.length !== file.size) throw denFileIssue('fileChanged')
  if (type === 'pdf') {
    if (!new TextDecoder().decode(bytes.subarray(0, 1024)).includes('%PDF-')) throw denFileIssue('fileFormat')
    return { bytes }
  }
  try { return { text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes) } }
  catch { throw denFileIssue('fileFormat') }
}

// Public compatibility façade. The engine receives only bounded file I/O and
// metadata validation; it cannot discover a file, ask DSH for a grant, or persist one.
export function createDenFileRuntime(options) {
  return createDenDocumentEngine({ meta: denFileMeta, validPath: denLocalFilePath, read: denReadSelectedFile, noteLimit: DEN_NOTE_LIMIT }, options)
}

export function denFileQuote({ name, type }, selection) {
  if (!selection || typeof selection.text !== 'string' || !selection.text.trim() || selection.text.length > DEN_FILE_QUOTE_LIMIT || denFileType(name) !== type) return null
  const page = type === 'pdf' && Number.isSafeInteger(selection.page) && selection.page > 0 ? selection.page : null
  return { text: selection.text, source: page ? `${name} · ${page}` : name }
}
