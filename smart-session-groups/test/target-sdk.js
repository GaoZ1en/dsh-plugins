// Exact Desktop frontend fixtures; future/unreviewed artifacts remain rejected.
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';

export function sdkFile(sdk, name, relativePath) {
  if (!sdk) return undefined;
  const anchor = join(sdk, 'package.json');
  const pkg = `@deepseek-ai/${name}`;
  try { return join(dirname(createRequire(anchor).resolve(`${pkg}/package.json`)), relativePath); }
  catch (error) {
    if (error.code !== 'MODULE_NOT_FOUND' && error.code !== 'ERR_PACKAGE_PATH_NOT_EXPORTED') throw error;
    return join(sdk, 'node_modules', pkg, relativePath);
  }
}

export async function targetSDK(sdk) {
  if (!sdk) return {};
  const { name, version } = JSON.parse(await readFile(join(sdk, 'package.json'), 'utf8'));
  const rc3 = { asset: 'index-Ciz7DZxv.js', hash: '65411dabad4de33466b12643cf30376d3d41ea1b7ce10ce329e97c89992d308b', menuHash: 'b8219e60e9408982e8dcba2fd4739953fe182bc729c0f3515242baff97940f60' };
  const audited = {
    '0.2.2-rc.1': { asset: 'index-BgUyXZcc.js', hash: 'c7e9821660f7e0f0524cc7cb1a375a5171eebbe68e167b80d290bd2ea391286d', menuHash: 'b7ca0eb8bf549c420eda1d3772544df65c3dbe35bcd213d008118c765889b5ac' },
    '0.2.2-rc.3': rc3,
    '0.2.2-rc.5': { ...rc3, rendererHash: '6facb89754f0d21af91491a32646be87ff1b4a25891e44cce1732b02b0fe123b' },
  }[version];
  if (name !== '@deepseek-ai/dsh' || !audited) throw new Error('Unaudited Desktop SDK: ' + version);
  return { version, ...audited, path: sdkFile(sdk, 'dsh-web-frontend', `dist/assets/${audited.asset}`) };
}
export function captureStaticEmptyList(node, constants) {
  if (node.type === 'VariableDeclarator' && node.id?.type === 'Identifier' &&
      node.init?.type === 'CallExpression' && node.init.callee?.object?.name === 'Object' &&
      node.init.callee?.property?.name === 'freeze' && node.init.arguments.length === 1 &&
      node.init.arguments[0]?.type === 'ArrayExpression' && node.init.arguments[0].elements.length === 0) {
    constants[node.id.name] = Object.freeze([]);
  }
}
