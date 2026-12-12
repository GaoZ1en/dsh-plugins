// Opt in with Electron's --import. Only this package's Host and test imports
// should resolve against the selected SDK. In particular the public builder
// must still read the hash-pinned npm workspace client, never the desktop copy.
import { createRequire, registerHooks } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { targetSDK } from './target-sdk.js';

if (!process.env.DSH_SDK_ROOT) throw new Error('DSH_SDK_ROOT is required');
const sdk = resolve(process.env.DSH_SDK_ROOT);
const { version } = await targetSDK(sdk);
const desktop = createRequire(join(sdk, 'package.json'));
const local = ['src', 'test'].map(folder => new URL(`../${folder}/`, import.meta.url).href);
registerHooks({
  resolve(specifier, context, next) {
    if (!specifier.startsWith('@deepseek-ai/') || !local.some(prefix => context.parentURL?.startsWith(prefix))) {
      return next(specifier, context);
    }
    return { shortCircuit: true, url: pathToFileURL(desktop.resolve(specifier)).href };
  },
});

for (const name of ['dsh-storage-domain', 'dsh-storage', 'dsh-client-connection']) {
  const manifest = `@deepseek-ai/${name}/package.json`;
  if (import.meta.resolve(manifest) !== pathToFileURL(desktop.resolve(manifest)).href || desktop(manifest).version !== version) {
    throw new Error(`Unexpected SDK resolution: ${name}`);
  }
}
