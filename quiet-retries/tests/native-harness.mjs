// Load the published RC.1 SDK sources from a read-only dependency directory.
// No GUI, gateway, profile, browser module loader, or Session is opened.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire, registerHooks, stripTypeScriptTypes } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

assert.ok(process.env.DSH_SDK_ROOT, 'Set DSH_SDK_ROOT to a project with the RC.1 SDK');
export const anchor = createRequire(resolve(process.env.DSH_SDK_ROOT, 'package.json'));
export const sdk = '0.3.0-rc.1';
assert.equal(createRequire(import.meta.url)('../package.json').engines.dsh, sdk);
export const cordis = () => import(pathToFileURL(anchor.resolve('@deepseek-ai/cordis')).href);
function clientRoot(name) {
  const id = `@deepseek-ai/dsh-client-ui-${name}`;
  const file = anchor.resolve(`${id}/package.json`);
  const manifest = anchor(file);
  assert.equal(manifest.name, id);
  assert.equal(manifest.version, sdk, `${id} must match the target SDK`);
  return pathToFileURL(`${dirname(file)}/src/client/`).href;
}
const roots = { chat: clientRoot('chat'), conversation: clientRoot('conversation') };
const local = url => Object.values(roots).some(root => url?.startsWith(root));
registerHooks({
  resolve(specifier, context, next) {
    if (local(context.parentURL)) {
      // Browser-only dependency, not shipped as a standalone package. The tests
      // read native snapshots synchronously, without mounting React subscribers.
      if (specifier === '@deepseek-ai/dsh-client-store') return { url: new URL('./snapshot-store.mjs', import.meta.url).href, shortCircuit: true };
      // TS's `import { type A }` can leave an empty side-effect import.
      if (specifier === '@deepseek-ai/dsh-api-session-controller/client') return { url: 'data:text/javascript,export{}', shortCircuit: true };
    }
    if (local(specifier)) return { url: specifier, shortCircuit: true };
    return next(specifier, context);
  },
  load(url, context, next) {
    if (local(url) && url.endsWith('.ts')) return { format: 'module', shortCircuit: true,
      source: stripTypeScriptTypes(readFileSync(fileURLToPath(url), 'utf8'), { mode: 'transform' }) };
    return next(url, context);
  },
});
export const conversation = name => import(roots.conversation + 'conversation/' + name + '.ts');
export const chat = name => import(roots.chat + 'conversation-nodes/' + name + '.ts');
