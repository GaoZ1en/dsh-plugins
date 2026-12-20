// Exact Desktop frontend fixtures; future/unreviewed artifacts remain rejected.
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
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
  sdk = resolve(sdk);
  const { name, version } = JSON.parse(await readFile(join(sdk, 'package.json'), 'utf8'));
  if (name !== '@deepseek-ai/dsh' || version !== '0.3.0-rc.1') throw new Error('Unaudited Desktop SDK: ' + version);
  const client = id => sdkFile(sdk, `dsh-client-ui-${id}`, 'lib/client.js');
  const workspace = client('workspace');
  const workspaceHash = createHash('sha256').update(await readFile(workspace)).digest('hex');
  // Platform builds generate distinct CSS identifiers. Pin each complete build.
  const desktop = workspaceHash === 'b5c00064f5a96696260143fc978324aa9e8855e874fd8244adc0e853f6f8f5b3';
  if (!desktop && workspaceHash !== '72586b2d0f3f15abe8565846eea854ba69efc78662b6bbc2f05e1b385b3340ce') throw Error('Unaudited workspace client');
  return { version, workspace, workspaceHash, path: client('slots'), renderer: client('renderer'), menu: client('context-menu'), primitives: client('primitives'),
    hash:'efab6cca5a9fd7f66e4f60087b5bc59dc635f172a13a134449907afde78465a1',
    rendererHash:'5eef849ab1d558c051a4c254d10dfae7b41a856171f2b10404279a8e7be09689',
    menuHash:desktop ? 'f570e162cf17aef241b420414c20f9a7e755868340ca3bfddf95ff2dc47ec751' : '0ff8b192317911c460207fd1f17bd040849ae29c0fbdf348472eee239fc8a91c',
    primitivesHash:desktop ? '19f7b21ad48e650719c2e3a892026b7f20ea4feaac289f3c472fc2b45282ff8e' : '61ee51dd5af12681961a3c2f7ad7d98596b721c663afb6682c0c3cb281213d2b' };
}
export function captureStaticEmptyList(node, constants) {
  if (node.type === 'VariableDeclarator' && node.id?.type === 'Identifier' &&
      node.init?.type === 'CallExpression' && node.init.callee?.object?.name === 'Object' &&
      node.init.callee?.property?.name === 'freeze' && node.init.arguments.length === 1 &&
      node.init.arguments[0]?.type === 'ArrayExpression' && node.init.arguments[0].elements.length === 0) {
    constants[node.id.name] = Object.freeze([]);
  }
}
