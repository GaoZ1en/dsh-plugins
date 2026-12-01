// Read only the installed DSH chat modules, using Electron's ASAR-aware fs.
// No GUI, gateway, profile, browser module loader, or Session is opened.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire, registerHooks, stripTypeScriptTypes } from 'node:module';
import { dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

assert.ok(process.versions.electron && process.env.DSH_INSTALL_DIR,
  'Use ELECTRON_RUN_AS_NODE=1 "$DSH_NODE_EXECUTABLE" from a DSH shell');
const anchor = createRequire(`${process.env.DSH_INSTALL_DIR}/package.json`);
assert.match(anchor('./package.json').version, /^0\.2\.2-rc\.(?:3|5)$/);
const clientRoot = name => pathToFileURL(`${dirname(anchor.resolve(`@deepseek-ai/dsh-client-ui-${name}/package.json`))}/src/client/`).href;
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
