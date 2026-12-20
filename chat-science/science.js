import { createHash } from 'node:crypto'
import { closeSync, constants, fstatSync, openSync, readSync, realpathSync } from 'node:fs'
import { mkdtemp, realpath, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runCell } from './runner.js'

const digest = bytes => createHash('sha256').update(bytes).digest('hex')

// RC1 guards are synchronous. Only read our exact, bounded private PNG.
export function safePlot(path, plots) {
  const expected = plots.get(path)
  if (!expected) return false
  try {
    if (realpathSync(path) !== path) return false
    const file = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    try {
      const stat = fstatSync(file)
      if (!stat.isFile() || stat.size !== expected.bytes || stat.nlink !== 1) return false
      const bytes = Buffer.alloc(stat.size)
      return readSync(file, bytes) === bytes.length && digest(bytes) === expected.hash
    } finally { closeSync(file) }
  } catch { return false }
}

// Paths are minted by the host after the child exits. A cell cannot choose the
// destination, and a subsequent chat, even in the same folder, gets a fresh set.
export function pythonTool(attachments, plots, lifetime, current) {
  return {
    name: 'chat_python',
    description: 'Run one isolated offline Python calculation with NumPy, SciPy, SymPy, mpmath or Matplotlib. No project files or shell. Print results. The current figure is exported automatically; call present with its returned path to show it. Only these plots can be presented.',
    parameters: { type: 'object', additionalProperties: false, required: ['code'], properties: {
      code: { type: 'string', description: 'Self-contained Python. Max 32 KiB source, 15 CPU seconds, 24 KiB text, one PNG up to 2 MiB.' },
    } },
    output: { schema: { type: 'string' }, render: (_, text) => [{ type: 'text', text }] },
    presentCall: () => ({ card: 'generic', title: 'Python', kind: 'execute' }),
    async execute(args, exec) {
      if (!current(exec.agent)) throw Error('Python requires a primary Chat session.')
      const signal = AbortSignal.any([exec.signal, lifetime])
      const { output, png } = await runCell(args?.code, signal)
      signal.throwIfAborted()
      if (!png) return output || 'Completed without printed output.'
      if (png.length < 33 || !png.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) ||
          png.readUInt32BE(16) * png.readUInt32BE(20) > 8000000) throw Error('Invalid plot or more than 8 megapixels.')
      await attachments.validateImage({ data: png, mediaType: 'image/png', name: 'plot.png' })
      signal.throwIfAborted()
      const directory = await mkdtemp(join(await realpath(tmpdir()), 'dsh-chat-plot-'))
      const path = join(directory, 'plot.png')
      await writeFile(path, png, { flag: 'wx', mode: 0o600, signal })
      signal.throwIfAborted()
      if (!current(exec.agent)) throw Error('This chat has changed.')
      plots.set(path, { bytes: png.length, hash: digest(png) })
      return `${output}\nPlot ready. Call present now with this temporary path: ${path}`
    },
  }
}
