import { denFileType, denLocalFilePath } from './den-file-model.mjs'

export function denNoteRelativeParts(value) {
  if (typeof value !== 'string' || value.length > 768) return null
  const target = value.split('#', 1)[0].trim()
  if (!target || target.startsWith('/') || target.endsWith('/') || /[\\:\u0000-\u001f\u007f]/u.test(target)) return null
  const parts = []
  for (const piece of target.split('/')) {
    let segment
    try { segment = decodeURIComponent(piece) } catch { return null }
    if (!segment || /[/\\:\u0000-\u001f\u007f]/u.test(segment)) return null
    parts.push(segment)
  }
  // A final directory marker never becomes an implicit .md file.
  return parts.at(-1) === '.' || parts.at(-1) === '..' ? null : parts
}

function denNoteResolveParts(base, parts, local, { wiki = false, raster = false } = {}) {
  if (!parts) return null
  for (const segment of parts) {
    if (segment === '.') continue
    if (segment === '..') {
      if (!base.length && !local) return null // An out-of-workspace request cannot be redirected into the workspace.
      base.pop() // Native paths stop at the filesystem root.
      continue
    }
    if (!local && segment.startsWith('.')) return null
    base.push(segment)
  }
  const leaf = base.at(-1)
  if (!leaf) return null
  if (raster ? !/\.(?:png|jpe?g|webp|gif)$/iu.test(leaf) : !denFileType(leaf)) {
    if (!wiki || raster || /\.[\w]{1,8}$/u.test(leaf)) return null
    base[base.length - 1] += '.md'
    if (!denFileType(base.at(-1))) return null
  }
  const path = base.join('/')
  return path.length <= 4096 ? path : null
}

export function denNoteLinkPath(source, value, options) {
  if (source?.kind !== 'workspace' || typeof source.path !== 'string') return null
  const pieces = source.path.split('/')
  if (pieces.some(piece => !piece || piece === '.' || piece === '..' || /[\\:\u0000-\u001f\u007f]/u.test(piece))) return null
  return denNoteResolveParts(pieces.slice(0, -1), denNoteRelativeParts(value), false, options)
}

// Explicit clicks resolve relative to the original. Only native I/O decides
// whether the resulting path exists and can be opened; embeds stay scoped.
export function denLocalNoteLinkPath(original, value, wiki = false) {
  if (!denLocalFilePath(original)) return null
  const base = original.slice(1).split('/').slice(0, -1)
  const path = denNoteResolveParts(base, denNoteRelativeParts(value), true, { wiki })
  return path && denLocalFilePath('/' + path) ? '/' + path : null
}

export function denNoteWorkspaceScope(source, nativePath) {
  if (typeof source?.root !== 'string' || !source.root.startsWith('/')) return false
  const root = source.root.replace(/\/+$/u, '') + '/'
  return !nativePath || nativePath === root + source.path
}

// Canonical stat identities close the symlink/alias path across the same
// existing workspace read permission. No local-native capability is used.
async function denVerifyNoteTarget(files, source, path, signal) {
  if (!files || typeof files.stat !== 'function' || !denNoteWorkspaceScope(source, source.nativePath)) return null
  const root = source.root.replace(/\/+$/u, '') + '/'
  signal?.throwIfAborted()
  const original = await files.stat(source.sessionId, source.path, signal)
  signal?.throwIfAborted()
  if (!original?.ok || original.value?.absolutePath !== root + source.path) return null
  const result = await files.stat(source.sessionId, path, signal)
  signal?.throwIfAborted()
  return result?.ok && result.value?.absolutePath === root + path ? result.value : null
}

export async function denVerifyNoteLink(files, source, target, wiki, signal) {
  const path = denNoteLinkPath(source, target, { wiki })
  if (!path || !(await denVerifyNoteTarget(files, source, path, signal))) return null
  return { kind: 'workspace', sessionId: source.sessionId, path }
}

function denRasterMime(path, bytes) {
  if (/\.png$/iu.test(path) && [137,80,78,71,13,10,26,10].every((n, i) => bytes[i] === n)) return 'image/png'
  if (/\.jpe?g$/iu.test(path) && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg'
  const ascii = (from, count) => String.fromCharCode(...bytes.subarray(from, from + count))
  if (/\.webp$/iu.test(path) && ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return 'image/webp'
  if (/\.gif$/iu.test(path) && ['GIF87a', 'GIF89a'].includes(ascii(0, 6))) return 'image/gif'
  return null
}

export async function denLoadNoteRaster(files, source, target, signal) {
  const path = denNoteLinkPath(source, target, { raster: true })
  if (!path) return null
  try {
    const stat = await denVerifyNoteTarget(files, source, path, signal)
    if (!stat || !Number.isSafeInteger(stat.bytes) || stat.bytes < 8) return null
    const header = new Uint8Array(Math.min(stat.bytes, 12)), chunks = []
    let offset = 0, type
    while (offset < stat.bytes) {
      signal?.throwIfAborted()
      const length = Math.min(stat.bytes - offset, 256 * 1024)
      const result = await files.readBytes(source.sessionId, path, { range: { offset, length } }, signal)
      signal?.throwIfAborted()
      const value = result?.ok && result.value
      if (!value || value.absolutePath !== stat.absolutePath || value.version !== stat.version || value.bytes !== stat.bytes
        || value.offset !== offset || !(value.data instanceof Uint8Array) || !value.data.length || value.data.length > length) return null
      if (offset < header.length) {
        header.set(value.data.subarray(0, header.length - offset), offset)
        if (offset + value.data.length >= header.length && !(type = denRasterMime(path, header))) return null
      }
      chunks.push(value.data)
      offset += value.data.length
      if (Boolean(value.eof) !== (offset === stat.bytes)) return null
    }
    return new Blob(chunks, { type })
  } catch { return null }
}
