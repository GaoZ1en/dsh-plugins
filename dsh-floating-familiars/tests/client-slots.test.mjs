import { test } from 'node:test';
import assert from 'node:assert/strict';
import createClient from '../browser.js';

test('floating familiars register only the Desk session overlay', () => {
  const client = createClient({}); // No React rendering or DOM is needed for slot registration.
  const injected = [], registered = [];
  assert.deepEqual(client.inject, ['slots', 'locale']);
  client.apply({
    effect() {},
    locale: { bind() { return () => ''; }, subscribe() {}, getSnapshot() {} },
    slots: {
      inject(name, register) { injected.push(name); register(); },
      register(options, component) { registered.push(options); assert.equal(typeof component, 'function'); },
    },
  });
  assert.deepEqual(injected, ['koishi.den.session.overlay']);
  assert.deepEqual(registered, [{ name: 'koishi.den.session.overlay', id: 'floating-familiars', order: 12 }]);
});
