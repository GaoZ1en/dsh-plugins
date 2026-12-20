import test from 'node:test'
import assert from 'node:assert/strict'
import { runCell, python } from '../runner.js'
import { mkdtemp, realpath, readFile, writeFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, dirname, basename } from 'node:path'

const run = code => runCell(code, AbortSignal.timeout(22000))
const skip = process.platform !== 'darwin' || await realpath(python).catch(() => null) !== python
test('actual scientific stack: Gaussian integral, numerical check and plot', {skip}, async () => {
  const { output, png } = await run(`import sympy as s, numpy as np
from scipy.integrate import quad
import matplotlib.pyplot as plt
x = s.symbols('x')
print(s.integrate(s.exp(-x**2), (x,-s.oo,s.oo)))
print('%.8f' % quad(lambda x: np.exp(-x*x), -np.inf, np.inf)[0])
t = np.linspace(-3,3,301)
plt.plot(t,np.exp(-t**2))`)
  assert.equal(output.trim(), 'sqrt(pi)\n1.77245385')
  assert.equal(png.subarray(0,8).toString('hex'), '89504e470d0a1a0a')
  assert.ok(png.length > 8000)
})
test('protect sibling data directly and via symlink, deny network, fork and process exec; clean up', {skip}, async () => {
  const base = await realpath(tmpdir())
  const path = await mkdtemp(join(base,'chat-denial-'))
  assert.equal(dirname(path), base)
  const marker = join(path,'marker')
  await writeFile(marker, 'sentinel')
  try {
    const {output} = await run(`import os,socket,subprocess
outside=${JSON.stringify(marker)}
assert not any(k.startswith('DSH_') for k in os.environ)
open('scratch','w').write('hello')
try: os.symlink(outside,'link')
except PermissionError: pass
for op in (lambda:open(outside),lambda:open(outside,'w'),lambda:open('link'),lambda:socket.create_connection(('127.0.0.1',9)),lambda:subprocess.run(['/usr/bin/true']),lambda:os.listdir('/Users')):
 try: op()
 except (PermissionError,FileNotFoundError): continue
 raise RuntimeError('not blocked')
try: pid=os.fork()
except PermissionError: pass
else:
 if pid == 0: os._exit(0)
 raise RuntimeError('fork not blocked')
print(os.path.basename(os.getcwd()))`)
    assert.equal(await readFile(marker,'utf8'), 'sentinel')
    assert.match(output, /^dsh-chat-cell-/)
    await assert.rejects(stat(join(base,output.trim())), {code:'ENOENT'})
    assert.equal((await run("import os; print(os.path.exists('scratch'))")).output, 'False\n')
  } finally {
    assert.equal(await realpath(path), path)
    assert.ok(dirname(path) === base && basename(path).startsWith('chat-denial-'))
    await rm(path,{recursive:true})
  }
})
test('bounded error, output, timeout, cancellation and input', {skip}, async () => {
  await assert.rejects(run('1/0'),/ZeroDivisionError/)
  await assert.rejects(run('print("A"*50000)'),/24 KiB/)
  await assert.rejects(run('x'.repeat(32769)), /32768/)
  await assert.rejects(runCell('while True: pass', new AbortController().signal, 150), /timed out/)
  await assert.rejects(runCell('while True: pass',AbortSignal.timeout(120)), {name:'TimeoutError'})
})
