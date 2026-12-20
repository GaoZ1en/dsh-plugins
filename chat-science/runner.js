import { spawn } from 'node:child_process'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// Fixed trusted interpreter, never a workspace environment, PATH entry or user argument.
export const python = '/Applications/SageMath-10-9.app/Contents/Frameworks/Sage.framework/Versions/10.9/local/bin/python3.14'
const bootstrap = fileURLToPath(new URL('./cell.py', import.meta.url))
const prefix = 'dsh-chat-cell-'
const outputLimit = 24 * 1024
const plotLimit = 2 * 1024 * 1024
let active = 0

export async function runCell(code, signal, timeout = 20000) {
  signal.throwIfAborted()
  if (typeof code !== 'string' || !code.trim() || !code.isWellFormed() || Buffer.byteLength(code) > 32768) throw Error('Expected 1–32768 UTF-8 bytes of Python.')
  if (process.platform !== 'darwin' || await realpath(python).catch(() => null) !== python) throw Error('The trusted SageMath 10.9 Python runtime is unavailable.')
  const parent = await realpath(tmpdir())
  if (active >= 2) throw Error('Two Python cells are already running. Try again shortly.')
  active++
  let cwd
  try {
    cwd = await mkdtemp(join(parent, prefix))
    signal.throwIfAborted()
    const env = { HOME: cwd, TMPDIR: cwd, MPLCONFIGDIR: cwd, MPLBACKEND: 'Agg', LC_ALL: 'en_US.UTF-8', OPENBLAS_NUM_THREADS: '1', OMP_NUM_THREADS: '1', VECLIB_MAXIMUM_THREADS: '1' }
    const child = spawn(python, ['-ISBu', bootstrap], { env, cwd, stdio: ['pipe', 'pipe', 'pipe', 'pipe'] })
    const text = [], image = []
    let bytes = 0, imageBytes = 0, failure
    function stop(error) {
      if (failure) return
      failure = error
      child.kill('SIGKILL')
    }
    const cancel = () => stop(signal.reason ?? Error('Cancelled'))
    const deadline = setTimeout(() => stop(Error('Python execution timed out.')), timeout)
    signal.addEventListener('abort', cancel, { once: true })
    const consume = chunk => {
      bytes += chunk.length
      if (bytes > outputLimit) stop(Error('Output exceeds 24 KiB. Print a shorter summary.'))
      else text.push(chunk)
    }
    for (const stream of [child.stdout, child.stderr]) stream.on('data', consume)
    child.stdio[3].on('data', chunk => {
      imageBytes += chunk.length
      if (imageBytes > plotLimit) stop(Error('Plot exceeds 2 MiB. Reduce the figure size.'))
      else image.push(chunk)
    })
    for (const stream of child.stdio) stream.on('error', err => { if (err.code !== 'EPIPE') stop(err) })
    child.on('error', err => { failure ??= err })
    const exit = new Promise(resolve => child.once('close', (code, reason) => resolve({ code, reason })))
    child.stdin.end(code)
    try {
      const status = await exit
      if (failure) throw failure
      const output = Buffer.concat(text).toString('utf8').replaceAll(cwd, '<scratch>').replaceAll(bootstrap, '<runner>').replaceAll(dirname(dirname(python)), '<python>')
      if (status.code !== 0) throw Error(output.trim() || `Python stopped (${status.reason ?? status.code}).`)
      return { output, png: imageBytes ? Buffer.concat(image) : null }
    } finally {
      clearTimeout(deadline)
      signal.removeEventListener('abort', cancel)
    }
  } finally {
    active--
    // The worker has exited. Never follow a replacement or a symlink outside this call.
    if (cwd && dirname(cwd) === parent && basename(cwd).startsWith(prefix) && await realpath(cwd).catch(() => null) === cwd) {
      await rm(cwd, { recursive: true, force: true })
    }
  }
}
