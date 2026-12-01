// A note may link to another workspace item. Never interpret its destination
// as an absolute path, a protocol, or a path relative to the host process.
export function denNoteLinkPath(source, value, { wiki = false, raster = false } = {}) {
  if (source?.kind !== 'workspace' || typeof source.path !== 'string' || typeof value !== 'string' || value.length > 768) return null
  const anchor = value.indexOf('#')
  const target = (anchor === -1 ? value : value.slice(0, anchor)).trim()
  if (!target || target.startsWith('/') || target.endsWith('/') || /[\\:\u0000-\u001f\u007f]/u.test(target)) return null
  const parts = target.split('/')
  const base = source.path.split('/').slice(0, -1)
  for (const piece of parts) {
    let segment
    try { segment = decodeURIComponent(piece) } catch { return null }
    if (!segment || /[/\\:\u0000-\u001f\u007f]/u.test(segment)) return null
    if (segment === '.') continue
    if (segment === '..') { if (!base.pop()) return null; continue }
    if (segment.startsWith('.')) return null
    base.push(segment)
  }
  const leaf = base.at(-1)
  if (!leaf) return null
  if (raster ? !/\.(?:png|jpe?g|webp|gif)$/iu.test(leaf) : !/\.(?:md|markdown|pdf)$/iu.test(leaf)) {
    if (!wiki || raster || /\.[\w]{1,8}$/u.test(leaf)) return null
    base[base.length - 1] += '.md'
  }
  return base.join('/')
}

// The stock stat/read service can resolve symlinks. Compare its returned
// canonical identity, not just a string prefix on the Markdown link. Restrict
// this to the positively scoped original note and reject aliases.
async function denVerifyNoteTarget(files, source, path, signal) {
  if (!files || typeof files.stat !== 'function') return null
  const original = await files.stat(source.sessionId, source.path, signal)
  const root = typeof source.root === 'string' && source.root.startsWith('/') ? source.root.replace(/\/+$/u, '') + '/' : null
  if (!root || !original?.ok || original.value?.absolutePath !== root + source.path) return null
  const result = await files.stat(source.sessionId, path, signal)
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
    if (!stat || !Number.isSafeInteger(stat.bytes) || stat.bytes < 8 || stat.bytes > 2 * 1024 * 1024) return null
    const bytes = new Uint8Array(stat.bytes)
    let offset = 0
    while (offset < bytes.length) {
      signal?.throwIfAborted()
      const result = await files.readBytes(source.sessionId, path, { range: { offset, length: Math.min(bytes.length - offset, 256 * 1024) } }, signal)
      const value = result?.ok && result.value
      if (!value || value.absolutePath !== stat.absolutePath || value.version !== stat.version || value.bytes !== bytes.length
        || value.offset !== offset || !(value.data instanceof Uint8Array) || !value.data.length || value.data.length + offset > bytes.length) return null
      bytes.set(value.data, offset)
      offset += value.data.length
      if (Boolean(value.eof) !== (offset === bytes.length)) return null
    }
    const type = denRasterMime(path, bytes)
    return type ? new Blob([bytes], { type }) : null
  } catch { return null }
}
