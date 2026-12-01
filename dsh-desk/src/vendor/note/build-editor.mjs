// Run only as maintainer, passing a separate directory already prepared with
// editor-build-package.json -> package.json and editor-build-lock.json -> package-lock.json,
// then `npm ci --ignore-scripts --no-audit --no-fund`. No process starts at plugin runtime.
import fs from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'

const vendor = fileURLToPath(new URL('.', import.meta.url))
if (!process.argv[2]) throw Error('Usage: node build-editor.mjs /absolute/path/to/isolated/npm/workspace')
const scratch = fs.realpathSync(resolve(process.argv[2]))
if (scratch.startsWith(fileURLToPath(new URL('../../../..', import.meta.url)))) throw Error('Use an isolated dependency build directory outside the checkout')
const cssPath = resolve(scratch, 'node_modules/katex/dist/katex.min.css')
const css = fs.readFileSync(cssPath, 'utf8').replace(/url\(fonts\/([^()]+\.woff2)\) format\("woff2"\),url\(fonts\/[^()]+\.woff\) format\("woff"\),url\(fonts\/[^()]+\.ttf\) format\("truetype"\)/g, (_, file) =>
  `url(data:font/woff2;base64,${fs.readFileSync(resolve(scratch, 'node_modules/katex/dist/fonts', file)).toString('base64')}) format("woff2")`)
if (css.includes('url(fonts/') || !css.includes('data:font/woff2;base64,')) throw Error('KaTeX font embedding did not finish')
const offline = resolve(scratch, 'katex-offline.css.txt')
fs.writeFileSync(offline, css)
fs.copyFileSync(resolve(vendor, 'editor-entry.mjs'), resolve(scratch, 'editor-entry.mjs'))
execFileSync(resolve(scratch, 'node_modules/@esbuild/darwin-arm64/bin/esbuild'), ['./editor-entry.mjs', '--bundle', '--platform=browser',
  '--format=cjs', '--minify', '--target=chrome120', '--legal-comments=eof', `--alias:katex-offline=${offline}`, '--loader:.txt=text',
  '--log-level=warning', `--outfile=${resolve(vendor, 'editor.cjs')}`], { cwd: scratch, stdio: 'inherit' })
