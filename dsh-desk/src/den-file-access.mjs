import { DEN_FILE_FILTERS, DEN_NOTE_LIMIT, DEN_PDF_LIMIT, denFileType, denFileMeta } from './den-file-model.mjs'

// A FileList gives us only a snapshot; it is never turned into native path or
// write authority. Only a direct OS picker gesture can produce a file handle.
export async function denChooseFile(env = globalThis, input, { useHandle = true, noteOnly = false, onFallback, signal } = {}) {
  if (signal?.aborted) return null
  if (useHandle && typeof env.showOpenFilePicker === 'function') {
    try {
      const [handle] = await env.showOpenFilePicker({ types: noteOnly ? [DEN_FILE_FILTERS[0]] : DEN_FILE_FILTERS, multiple: false,
        id: 'desk-academic-file', startIn: 'documents', excludeAcceptAllOption: false })
      if (signal?.aborted || !handle || !denFileType(handle.name) || (noteOnly && denFileType(handle.name) !== 'note')) return null
      return { handle, name: handle.name }
    } catch (error) {
      if (error?.name === 'AbortError') return null
      // Once the native picker consumes the click, opening a second picker
      // automatically can fail (or surprise the user). Report why instead.
      if (!noteOnly && ['SecurityError', 'NotSupportedError', 'NotAllowedError', 'TypeError'].includes(error?.name)) onFallback?.()
      throw error
    }
  } else if (noteOnly) return null
  if (!input || typeof input.click !== 'function') return null
  return new Promise(resolve => {
    const finish = value => {
      input.removeEventListener('change', change)
      input.removeEventListener('cancel', cancel)
      signal?.removeEventListener('abort', cancel)
      input.value = ''
      resolve(value)
    }
    const change = () => { const file = input.files?.[0]; finish(file && denFileType(file.name) ? { file, name: file.name } : null) }
    const cancel = () => finish(null)
    input.addEventListener('change', change)
    input.addEventListener('cancel', cancel)
    signal?.addEventListener('abort', cancel, { once: true })
    if (signal?.aborted) { cancel(); return }
    input.value = ''
    try { input.click() } catch { cancel() }
  })
}

export async function denPrepareFileGrant(grant) {
  if (!grant?.handle || denFileType(grant.name) !== 'note') return grant
  const { handle } = grant
  let writeGranted = false
  try {
    if (typeof handle.createWritable === 'function') {
      writeGranted = typeof handle.requestPermission === 'function'
        ? await handle.requestPermission({ mode: 'readwrite' }) === 'granted'
        : typeof handle.queryPermission === 'function' && await handle.queryPermission({ mode: 'readwrite' }) === 'granted'
    }
  } catch { /* The document can still be opened. Do not write automatically. */ }
  return { ...grant, writeGranted }
}

// Only accept an explicitly chosen, relative workspace file and retain the
// owning Session on the wire. Reads are bounded by the caller and Host.
export function denMakeWorkspaceReader(source, readBytes, signal, readStat) {
  let cached, epoch = 0
  const reader = async () => {
    const generation = epoch
    const check = () => {
      signal?.throwIfAborted()
      if (epoch !== generation) throw Error('read-retired')
    }
    check()
    if (!source || typeof readBytes !== 'function') throw Error('read-unavailable')
    const path = source.path
    const name = typeof path === 'string' ? path.split('/').at(-1) : ''
    const type = denFileType(name)
    if (!denFileMeta({ name, type, source })?.source) throw Error('read-unavailable')
    if (cached && typeof readStat === 'function') {
      const probe = await readStat(source.sessionId, path, signal)
      check()
      if (!probe?.ok) throw Error('read-unavailable')
      if (probe.value?.version === cached.lastModified && (probe.value?.bytes === undefined || probe.value.bytes === cached.size)) return cached
    }
    const limit = type === 'pdf' ? DEN_PDF_LIMIT : DEN_NOTE_LIMIT
    const chunk = 1024 * 1024
    let data, revision
    for (let offset = 0;;) {
      signal?.throwIfAborted()
      const result = await readBytes(source.sessionId, path, { range: { offset, length: chunk } }, signal)
      check()
      if (result?.ok !== true) throw Error('read-unavailable')
      const value = result.value
      if (!Number.isSafeInteger(value?.bytes) || value.bytes < 0 || value.bytes > limit) throw Error('read-size')
      if (!(value.data instanceof Uint8Array) || typeof value.version !== 'string' || (revision != null && revision !== value.version)
        || value.offset !== offset || offset + value.data.length > value.bytes || (!value.eof && !value.data.length)) throw Error('read-changed')
      if (!data) data = new Uint8Array(value.bytes)
      if (data.length !== value.bytes) throw Error('read-changed')
      data.set(value.data, offset)
      offset += value.data.length
      revision = value.version
      if (value.eof) {
        if (offset !== data.length) throw Error('read-changed')
        cached = { name, size: data.length, lastModified: revision, async arrayBuffer() { return data.buffer } }
        return cached
      }
    }
  }
  reader.dropCache = () => { ++epoch; cached = undefined }
  return reader
}
