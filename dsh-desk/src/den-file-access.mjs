import { denFileByteLimit, denFileType, denFileMeta } from './den-file-model.mjs'

// A browser FileList provides a one-off read-only snapshot. A local path can
// only come from the separate Desktop document chooser.
export async function denChooseFile(_env, input, { signal } = {}) {
  if (signal?.aborted) return null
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
    const limit = denFileByteLimit(type)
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
