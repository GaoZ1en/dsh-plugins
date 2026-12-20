import test from 'node:test'
import assert from 'node:assert/strict'
import { basename, dirname } from 'node:path'
import { readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { fixture, human, call } from './sdk.js'
import { python } from '../runner.js'

const toolText = (request, id) => request.messages.find(m => m.role === 'tool' && m.toolCallId === id)?.content.map(b => b.text).join('')
const skip = process.platform !== 'darwin' || await realpath(python).catch(() => null) !== python
test('real official Chat turn: arbitrary file blocked, Python plot delivered only in the originating Agent', {timeout:35000, skip}, async t => {
  const { ctx, create, model } = await fixture(t, true, undefined, { python: true })
  const alice = await create('alice')
  const bob = await create('bob')
  let path
  model.next = request => {
    switch (model.requests.length) {
      case 1: return call('present', {files: [{path: '/etc/hosts'}]}, 'denied')
      case 2: return call('chat_python', {code: 'import matplotlib.pyplot as plt\nprint(sum(range(101)))\nplt.plot([0,1,2],[0,1,4])'}, 'calc')
      case 3: {
        path = toolText(request,'calc')?.split('temporary path: ')[1]
        if (path) return call('present', {files: [{path, description:'平方曲线'}]}, 'plot')
        break
      }
    }
  }
  alice.followup(human('Draw a plot.'))
  await alice.whenIdle()
  const requests = model.requests
  assert.match(toolText(requests[1], 'denied'), /Only a plot/)
  assert.match(toolText(requests[2], 'calc'), /5050/)
  assert.ok(path)
  const directory = dirname(path)
  t.after(async () => {
    assert.equal(await realpath(directory), directory)
    assert.equal(dirname(directory), await realpath(tmpdir()))
    assert.match(basename(directory), /^dsh-chat-plot-\w{6}$/)
    assert.equal(basename(path), 'plot.png')
    await rm(directory, {recursive:true})
  })
  assert.match(toolText(requests[3], 'plot'), /Presented/)
  assert.equal((await stat(path)).mode & 0o777, 0o600)
  assert.equal((await readFile(path)).subarray(0,8).toString('hex'), '89504e470d0a1a0a')
  assert.equal(alice.session.snapshotEvents().filter(e => e.type === 'deliverables/presented').length, 1)
  for (const [agent, files] of [[bob,[{path}]], [alice,[{path},{path}]], [alice,[{path:path + '/../plot.png'}]]]) {
    const {results} = await ctx.tools.execute({agent, calls:[call('present',{files})], signal:AbortSignal.timeout(1000)})
    assert.match(JSON.stringify(results[0].result), /Only a plot/)
  }
  assert.equal(await realpath(path),path)
  assert.equal(dirname(directory),await realpath(tmpdir()))
  await writeFile(path, Buffer.alloc((await stat(path)).size))
  const { results } = await ctx.tools.execute({agent:alice, calls:[call('present',{files:[{path}]})],signal:AbortSignal.timeout(1000)})
  assert.match(JSON.stringify(results[0].result), /Only a plot/)
})
