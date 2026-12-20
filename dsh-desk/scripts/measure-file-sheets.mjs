// Count live model buffers and actual refresh calls, not JS heap/RSS. Accept a
// previous source tree to run the identical synthetic traversal against it.
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const root = process.argv[2] ? pathToFileURL(resolve(process.argv[2]) + '/') : new URL('../', import.meta.url)
const load = name => import(new URL(`src/${name}.mjs`, root))
const { createDenFileRuntime } = await load('den-file-model')
const { createDenState } = await load('den-state')
const { denFileRuntimeBoards } = await load('den-controller')
const data = new Map(), timers = new Set()
let serial = 0, stats = 0, reads = 0
const store = createDenState({ storage: { getItem: k => data.get(k) ?? null, setItem: (k,v) => data.set(k,v) }, mint: () => `fixture-${++serial}` })
store.init({ ready: true, sessionIds: [] })
const desk = store.getSnapshot().activeDeskId
const runtime = createDenFileRuntime({ setIntervalFn: fn => (timers.add(fn), fn), clearIntervalFn: fn => timers.delete(fn) })
const rows = selected => denFileRuntimeBoards(store.getSnapshot(), selected)
let board
try {
  for (let i = 0; i < 32; i++) {
    const file = { type: 'pdf', name: `${i}.pdf` }
    if (i === 0) board = store.insertBoard(desk, { kind: 'file', file })
    else assert.ok(store.insertFileSheet(board, file))
    runtime.syncBoards(rows(false))
    const selected = rows(true)
    await runtime.setActiveSheets?.(selected.map(row => row.id))
    const reader = async () => {
      stats++
      const bytes = new TextEncoder().encode(`%PDF-1.4\n${i}`)
      return { name: file.name, size: bytes.length, lastModified: 1, async arrayBuffer() { reads++; return bytes.buffer } }
    }
    assert.equal(await runtime.bind(selected[0], { reader }), true)
  }
  const retainedContents = rows(false).filter(row => runtime.view(row).getSnapshot().bytes).length
  const beforeTick = stats
  timers.forEach(tick => tick()); await new Promise(resolve => setImmediate(resolve))
  const extraStatCalls = stats - beforeTick, beforeReads = reads, beforeStats = stats
  const current = rows(true).map(row => row.id)
  for (let i = 0; i < 5; i++) {
    await runtime.setActiveSheets?.([])
    await runtime.setActiveSheets?.(current)
  }
  console.log(JSON.stringify({ sheets: rows(false).length, selected: current.length, retainedContents, activePolls: timers.size,
    extraStatCalls, resumeStats: stats - beforeStats, resumeReads: reads - beforeReads }))
} finally { await runtime.dispose() }
