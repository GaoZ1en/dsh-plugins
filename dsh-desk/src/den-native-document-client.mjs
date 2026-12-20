import { denDocumentId, denFileMeta, denLocalFilePath } from './den-file-model.mjs'

const DEN_DOCUMENT_CHUNK = 512 * 1024
const denDocumentVersion = value => typeof value === 'string' && value.length > 0 && value.length <= 256 && !/[\u0000-\u001f\u007f]/u.test(value)
const denDocumentClientError = (code, extra) => Object.assign(Error(code), { code }, extra)

function denNativeDocumentError(error, write) {
  const match = /\bdesk-document\/(conflict|missing|denied|invalid|wrong-type|too-large|cancelled)\b/u.exec(error?.message ?? String(error))?.[1]
  if (match === 'conflict') return denDocumentClientError('fileConflict')
  if (match === 'too-large') return denDocumentClientError('fileSize')
  if (match === 'wrong-type' || match === 'invalid') return denDocumentClientError('fileFormat')
  if (match === 'missing') return denDocumentClientError('fileMissing', { missing: true })
  return denDocumentClientError(write ? 'fileWriteDenied' : 'fileReadFailed')
}

// This is native Desktop I/O for the Desk editor, never a Workspace or agent API.
export function denNativeDocumentClient(env = globalThis) {
  const bridge = env.dshDeskDocuments
  if (env.location?.protocol !== 'dsh-app:' || env.location.host !== 'app' || !/Mac/u.test(env.navigator?.platform ?? '')
    || bridge?.version !== 2 || !['pick', 'stat', 'read', 'save'].every(name => typeof bridge[name] === 'function')
    || typeof env.crypto?.randomUUID !== 'function') return null
  const call = async (name, payload) => {
    try { return await bridge[name](payload) }
    catch (error) { throw denNativeDocumentError(error, name === 'save') }
  }
  function open(value) {
    const expected = denFileMeta(value)
    if (!expected?.path) return null
    const { path, name, type } = expected
    const lifetime = new AbortController()
    let readEpoch = 0
    const handle = { kind: 'file', name, isNativeDocument: true, path,
      dropCache() { ++readEpoch }, // Retire only pending range work.
      async getFile() {
        const epoch = readEpoch
        const checkRead = () => {
          lifetime.signal.throwIfAborted()
          if (epoch !== readEpoch) throw denDocumentClientError('fileReadFailed')
        }
        checkRead()
        const meta = await call('stat', { path })
        checkRead()
        if (meta?.name !== name || meta.type !== type || meta.path !== path) throw denDocumentClientError('fileMismatch')
        const { size, version } = meta
        if (!denDocumentVersion(version)) throw denDocumentClientError('fileReadFailed')
        if (!Number.isSafeInteger(size) || size < 0) throw denDocumentClientError('fileReadFailed')
        const readRange = async (begin, end, signal) => {
          if (!Number.isSafeInteger(begin) || !Number.isSafeInteger(end) || begin < 0 || begin > end || end > size)
            throw denDocumentClientError('fileReadFailed')
          checkRead()
          const bytes = new Uint8Array(end - begin)
          for (let offset = begin; offset < end;) {
            signal?.throwIfAborted()
            const length = Math.min(DEN_DOCUMENT_CHUNK, end - offset)
            const chunk = await call('read', { path, version, offset, length })
            checkRead()
            if (!ArrayBuffer.isView(chunk) || Object.prototype.toString.call(chunk) !== '[object Uint8Array]' || chunk.byteLength !== length)
              throw denDocumentClientError('fileReadFailed')
            bytes.set(chunk, offset - begin)
            offset += length
          }
          return bytes
        }
        return { name, size, lastModified: version, ...(type === 'pdf' && { readRange }),
          async arrayBuffer() { return (await readRange(0, size)).buffer } }
      },
      ...(type === 'note' ? {
        async saveVersion(version, text) {
          lifetime.signal.throwIfAborted()
          if (!denDocumentVersion(version) || typeof text !== 'string') throw denDocumentClientError('fileWriteDenied')
          const saved = await call('save', { path, version, text })
          if (!denDocumentVersion(saved?.version)) throw denDocumentClientError('fileWriteDenied')
          return saved.version
        },
      } : {}),
    }
    return { ...expected, handle, release: () => lifetime.abort() }
  }
  return {
    restore: open,
    ...(typeof bridge.legacyPaths === 'function' && typeof bridge.clearLegacyPaths === 'function' ? {
      async legacyPaths() {
        const rows = await bridge.legacyPaths()
        if (!Array.isArray(rows)) throw denDocumentClientError('fileReadFailed')
        const paths = new Map()
        for (const row of rows) {
          if (!denDocumentId(row?.id) || !denLocalFilePath(row?.path) || paths.has(row.id)) throw denDocumentClientError('fileReadFailed')
          paths.set(row.id, row.path)
        }
        return paths
      },
      clearLegacyPaths: () => bridge.clearLegacyPaths(),
    } : {}),
    async pick(signal, type) {
      if (signal?.aborted) return null
      if (type !== undefined && type !== 'note' && type !== 'pdf') throw denDocumentClientError('fileMismatch')
      const requestId = env.crypto.randomUUID()
      let abort
      const cancellation = new Promise(resolve => {
        abort = () => {
          resolve(null)
          if (typeof bridge.cancel === 'function') void Promise.resolve().then(() => bridge.cancel({ requestId })).catch(() => {})
        }
        signal?.addEventListener('abort', abort, { once: true })
      })
      try {
        const selected = await Promise.race([bridge.pick({ requestId, ...(type ? { type } : {}) }), cancellation])
        if (signal?.aborted || selected === null) return null
        if (!selected || (type && selected.type !== type)) throw denDocumentClientError('fileMismatch')
        const result = open({ name: selected.name, type: selected.type, path: selected.path })
        if (!result) throw denDocumentClientError('fileMismatch')
        return result
      } catch (error) {
        if (signal?.aborted || /\bdesk-document\/cancelled\b/u.test(error?.message ?? '')) return null
        if (error?.code === 'fileMismatch') throw error
        throw denNativeDocumentError(error)
      } finally { signal?.removeEventListener('abort', abort) }
    },
  }
}

// An already open local tab targets its saved path, not a same-name sibling.
// The picker can still bind an unbound browser preview, subject to its content check.
export function denMatchesPickedDocument(file, selected) {
  const chosen = denFileMeta({ name: selected?.name, type: selected?.type ?? file?.type, path: selected?.path })
  return !!chosen && chosen.name === file?.name && chosen.type === file.type && !file.documentId
    && (!file.path || chosen.path === file.path)
}

// A different app build can still show a one-off browser preview. Never recreate a Host
// relay or ask for a renderer filesystem write grant as a fallback.
export async function denPickLocalDocument(nativeDocument, browserPreview, { signal, type, editOriginal = false } = {}) {
  if (signal?.aborted) return null
  const grant = nativeDocument ? await nativeDocument.pick(signal, type) : !editOriginal ? await browserPreview(signal) : null
  return signal?.aborted ? null : grant
}
