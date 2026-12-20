import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';

const client = readFileSync(new URL('./client.js', import.meta.url), 'utf8');
const terminal = ['turn-error', 'turn-max-tokens'].map(kind => ({ target: 'chat', kind, buildViewNode: () => null }));
function activate(retry, register = () => () => {}, endings = terminal) {
  let dispose, plugin;
  runInNewContext(client, { window: { __ModuleLoader__: { load: m => { plugin = m.factory(); } } } });
  plugin.apply({
    effect: setup => { dispose = setup(); },
    uiConversation: { events: { entries: () => [retry, ...endings], register } },
    slots: { inject: (_seat, fn) => fn(), register: () => () => {} },
  });
  return dispose;
}
const native = () => ({ kind: 'model-retry' });
const fresh = () => ({ target: 'chat', kind: 'model-retry', buildViewNode: native });

test('a registry collision leaves the original projection intact', () => {
  const retry = fresh();
  assert.throws(() => activate(retry, () => { throw new Error('collision'); }), /collision/);
  assert.equal(retry.buildViewNode, native);
});

test('unload does not overwrite a later owner', () => {
  const retry = fresh();
  const dispose = activate(retry);
  const later = () => null;
  retry.buildViewNode = later;
  dispose();
  assert.equal(retry.buildViewNode, later);
});

test('missing native terminal projections leave every retry visible', () => {
  for (const ending of terminal) {
    const retry = fresh();
    assert.throws(() => activate(retry, undefined, [ending]), /Incompatible Chat/);
    assert.equal(retry.buildViewNode, native);
  }
});

test('unknown or frozen definitions fail before registering anything', () => {
  for (const retry of [Object.freeze(fresh()), { ...fresh(), target: 'trajectory' }]) {
    let calls = 0;
    assert.throws(() => activate(retry, () => { calls++; }), /Incompatible Chat/);
    assert.equal(calls, 0);
  }
});
