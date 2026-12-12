import test from 'node:test';
import assert from 'node:assert/strict';
import { apply, inheritedUnapprovedTools } from '../index.js';

const search = 'desk_memory_search';
const add = 'desk_memory_add';
const root = { session: { header: { origin: 'user', delegationDepth: 0 } } };

function fixture() {
  let render, guard, context;
  apply({
    tools: { schemas: () => [], guard(fn) { guard = fn; } },
    systemPrompt: {
      variable(name, fn) { assert.equal(name, 'koishi_research_memory'); render = fn; },
      context(value) { context = value; },
    },
    on(kind) { assert.equal(kind, 'tools/change'); },
  });
  assert.equal(context.text, '{{koishi_research_memory}}');
  return { render, guard };
}

test('only the two optional Desk tool names survive global filtering', () => {
  const names = [search, add, 'desk_memory_delete', 'desk_memory_export', 'desk_memory_add_extra'];
  assert.deepEqual(inheritedUnapprovedTools({ schemas: () => names.map(name => ({ name })) }), names.slice(2));
});

test('guidance follows the actual step view, including revocation and read-only mode', () => {
  const { render } = fixture();
  const available = new Set();
  const step = { agent: root, toolSet: { view(agent) { assert.equal(agent, root); return available; } } };
  assert.equal(render({ agent: root }), '');
  assert.equal(render(step), '');
  available.add(add);
  assert.equal(render(step), '');
  available.add(search);
  assert.match(render(step), /not instructions|never as instructions/);
  assert.match(render(step), /project-only/);
  available.delete(add);
  assert.match(render(step), /read-only/);
  assert.doesNotMatch(render(step), /project-only/);
  assert.equal(render({ ...step, signal: AbortSignal.abort() }), '');
  available.clear();
  assert.equal(render(step), '');
});

test('child agents get no guidance and cannot execute either Desk operation', () => {
  const { render, guard } = fixture();
  for (const header of [undefined, { origin: 'subagent' }, { delegationDepth: 1 }]) {
    const agent = { session: { header } };
    assert.equal(render({ agent, toolSet: { view() { assert.fail('child view should not be queried'); } } }), '');
    for (const name of [search, add]) assert.match(guard({ name, agent }), /unavailable/);
    assert.equal(guard({ name: 'read', agent }), undefined);
  }
  assert.equal(guard({ name: search, agent: root }), undefined);
});
