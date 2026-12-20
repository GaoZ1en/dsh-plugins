import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import path from 'node:path';
const archive = process.argv.slice(2).find((arg) => arg !== '--');
assert.ok(archive, 'Usage: node scripts/check-package.mjs <package.tgz>');
const tar = gunzipSync(await readFile(path.resolve(archive)));
const entries = new Map();
for (let offset = 0; offset + 512 <= tar.length; ) {
  const header = tar.subarray(offset, offset + 512);
  if (header.every((byte) => byte === 0)) break;
  const string = (start, end) => header.subarray(start, end).toString('utf8').split('\0')[0];
  const name = string(0, 100);
  const size = Number.parseInt(string(124, 136).trim() || '0', 8);
  assert.ok(Number.isFinite(size) && size >= 0, `invalid tar size: ${name}`);
  assert.ok(name.startsWith('package/') && !name.split('/').includes('..'), `unsafe tar name: ${name}`);
  assert.ok(header[156] === 48 || header[156] === 0, `unexpected non-file entry: ${name}`);
  const relative = name.slice('package/'.length);
  assert.ok(!entries.has(relative), `duplicate entry: ${name}`);
  assert.ok(offset + 512 + size <= tar.length, `truncated entry: ${name}`);
  entries.set(relative, tar.subarray(offset + 512, offset + 512 + size));
  offset += 512 + Math.ceil(size / 512) * 512;
}
const expected = ['package.json', 'index.js', 'lib/client.js', 'cordis.patch.yml', 'locale/en.json', 'locale/zh.json', 'icon.svg', 'README.md', 'VERIFICATION.md', 'LICENSE', 'THIRD_PARTY_NOTICES.md'];
assert.deepEqual([...entries.keys()].sort(), expected.sort());
const manifest = JSON.parse(entries.get('package.json'));
const staged = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
assert.deepEqual(manifest, staged);
assert.equal(manifest.name, '@koishi/dsh-markdown-copy');
assert.equal(manifest.private, true);
assert.equal(manifest.license, 'SEE LICENSE IN LICENSE');
assert.equal(manifest.engines.dsh, '0.3.0-rc.1');
assert.equal(manifest.exports['./client'], './lib/client.js');
assert.ok(['prepack', 'prepare', 'postpack', 'preinstall', 'install', 'postinstall'].every(name => !manifest.scripts[name]));
assert.ok(['dependencies', 'optionalDependencies', 'peerDependencies', 'bundleDependencies', 'bundledDependencies'].every(name => manifest[name] === undefined));
for (const name of expected) {
  if (name !== 'package.json') assert.deepEqual(entries.get(name), await readFile(new URL(`../${name}`, import.meta.url)), `packed content differs: ${name}`);
}
for (const locale of ['en', 'zh']) {
  const meta = JSON.parse(entries.get(`locale/${locale}.json`)).meta;
  assert.ok(meta.title && meta.description);
}
const icon = entries.get('icon.svg');
assert.ok(icon.length < 256 * 1024);
assert.match(icon.toString(), /^<svg[^>]+xmlns="http:\/\/www.w3.org\/2000\/svg"/);
assert.doesNotMatch(icon.toString(), /<script|<foreignObject|href=/i);
assert.match(entries.get('LICENSE').toString(), /Copyright \(c\) 2026 Asianfleet/);
assert.doesNotMatch(entries.get('lib/client.js').toString(), /\b(?:import|require)\s*\(/);
console.log(JSON.stringify({ package: manifest.name, version: manifest.version, entries: [...entries.keys()], runtimeBytes: entries.get('lib/client.js').length, iconBytes: icon.length }, null, 2));
