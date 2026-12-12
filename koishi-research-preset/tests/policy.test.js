import test from 'node:test';
import assert from 'node:assert/strict';
import { MANAGEMENT_TOOLS, inheritedUnapprovedTools, apply } from '../index.js';
import { APPROVED_TOOLS } from '../tool-allowlist.js';
import { createMathResultListener } from '../math-policy.js';

const exec = () => ({ name: 'mcp__sage__sage_run', callId: 'call1', arguments: { code: '2+2' }, agent: { id: 'session1' }, signal: new AbortController().signal });
const result = () => ({ isError: false, value: { content: [{ type: 'text', text: 'full payload' }], structuredContent: { mode: 'run', ok: true, result: '4', resultType: 'sage.rings.integer.Integer', truncated: false, error: null, stdout: '', stderr: '', warnings: [], stdoutTruncated: false, stderrTruncated: false } }, content: [{ type: 'text', text: 'full payload' }] });
const storage = () => {
  const saved = [];
  return { saved, async saveText(input) { saved.push(input); return { locator: `/fixture/file-${saved.length}`, bytes: Buffer.byteLength(input.content), retrievalHint: 'Use read with offset/limit, or grep this path to search within it.' }; } };
};

// Public-contract double, not a replacement for live HostLoader validation:
// unknown deny names fail; change notifications are synchronous/unfiltered;
// masks intersect on inherited tools, while each scope's own tools stay visible.
function toolPolicyFixture() {
  const research = {}, child = { parent: research }, standard = {};
  const layers = new Map(), restrictions = new Set(), listeners = new Set(), effects = [];
  const filters = [], modes = [];
  const layer = scope => {
    if (!layers.has(scope)) layers.set(scope, new Map());
    return layers.get(scope);
  };
  const chain = scope => scope ? [...chain(scope.parent), scope] : [];
  const notify = () => { for (const listener of [...listeners]) listener(); };
  const owned = cleanup => {
    let active = true;
    const dispose = () => { if (active) { active = false; cleanup(); } };
    effects.push(dispose); return dispose;
  };
  const visible = scope => {
    const ancestors = chain(scope), definitions = new Map(layer(undefined));
    for (const ancestor of ancestors.slice(0, -1)) for (const entry of layer(ancestor)) definitions.set(...entry);
    for (const [name] of definitions) {
      if ([...restrictions].some(mask => ancestors.includes(mask.scope) && mask.deny.has(name))) definitions.delete(name);
    }
    if (scope) for (const entry of layer(scope)) definitions.set(...entry);
    return definitions;
  };
  const schemas = scope => [...visible(scope).values()].map(({ execute, ...schema }) => structuredClone(schema));
  const ctx = {
    systemPrompt: { variable() {}, context() {} },
    tools: {
      guard() {},
      schemas,
      // 0.2.2-rc.5 has no presentAs: native execution belongs to a preset row.
      restrict(filter) {
        assert.deepEqual(Object.keys(filter), ['deny'], 'policy must never create an allowlist');
        assert.ok(filter.deny.length > 0);
        for (const name of filter.deny) assert.ok(layer(undefined).has(name), `unknown global tool: ${name}`);
        filters.push(structuredClone(filter));
        const mask = { scope: research, deny: new Set(filter.deny) };
        restrictions.add(mask);
        const dispose = owned(() => { restrictions.delete(mask); notify(); });
        notify(); return dispose;
      },
    },
    on(event, listener) {
      assert.equal(event, 'tools/change'); listeners.add(listener);
      return owned(() => { listeners.delete(listener); });
    },
  };
  const register = (name, scope) => {
    assert.ok(!layer(scope).has(name));
    const definition = { name, description: `Tool ${name}`, parameters: { type: 'object', properties: { text: { type: 'string' } } }, execute: args => args };
    layer(scope).set(name, definition); notify();
    return () => { if (layer(scope).get(name) === definition) { layer(scope).delete(name); notify(); } };
  };
  return {
    ctx, research, child, standard, register, schemas, filters, modes, listeners, restrictions, notify,
    get: (name, scope) => visible(scope).get(name),
    dispose: () => { for (const cleanup of effects.splice(0).reverse()) cleanup(); },
  };
}

test('tool policy denies the complement of approved capabilities, preserving research tools', () => {
  const f = toolPolicyFixture();
  for (const name of ['skills_mcp_manager', 'session_search', 'mcp__sage__sage_run', 'working_directory', 'read', 'plugin_manager']) f.register(name);
  assert.deepEqual(inheritedUnapprovedTools(f.ctx.tools), ['skills_mcp_manager', 'plugin_manager']);
  apply(f.ctx);
  assert.deepEqual(f.modes, []);
  assert.deepEqual(f.filters, [{ deny: ['skills_mcp_manager', 'plugin_manager'] }]);
  assert.deepEqual(f.schemas(f.research).map(tool => tool.name), ['session_search', 'mcp__sage__sage_run', 'working_directory', 'read']);
  assert.deepEqual(inheritedUnapprovedTools({ schemas: () => [] }), []);
});

test('every management tool registered after apply is hidden without recursive restriction churn', () => {
  const f = toolPolicyFixture();
  apply(f.ctx);
  assert.deepEqual(f.filters, []);
  for (const name of MANAGEMENT_TOOLS) {
    f.register(name);
    assert.equal(f.get(name, f.research), undefined);
    assert.equal(f.get(name, f.child), undefined);
    assert.ok(f.get(name, f.standard));
    assert.ok(f.get(name));
  }
  assert.deepEqual(f.schemas(f.research), []);
  assert.deepEqual(f.filters, MANAGEMENT_TOOLS.map(name => ({ deny: [name] })));
  for (let n = 0; n < 10; n++) f.notify();
  assert.equal(f.filters.length, MANAGEMENT_TOOLS.length);
});

const GOAL_TOOLS = ['create_goal', 'get_goal', 'update_goal'];
const STILL_MANAGEMENT = ['plugin_manager', 'skills_mcp_manager', 'cordis_inspect_list', 'cordis_inspect_query', 'todo_write', 'workflow', 'schedule_create', 'schedule_update', 'schedule_delete', 'schedule_list', 'schedule_edit', 'schedule_view'];

test('initial goal registrations retain native schemas while all other management tools stay denied', () => {
  const f = toolPolicyFixture();
  for (const name of [...GOAL_TOOLS, ...STILL_MANAGEMENT]) f.register(name);
  const globalBefore = f.schemas(), standardBefore = f.schemas(f.standard);
  const goalSchemas = globalBefore.filter(tool => GOAL_TOOLS.includes(tool.name));
  assert.deepEqual([...MANAGEMENT_TOOLS].sort(), [...STILL_MANAGEMENT].sort());
  apply(f.ctx);
  assert.deepEqual(f.schemas(f.research), goalSchemas);
  assert.deepEqual(f.schemas(f.child), goalSchemas);
  assert.deepEqual(f.schemas(), globalBefore);
  assert.deepEqual(f.schemas(f.standard), standardBefore);
  for (const name of GOAL_TOOLS) {
    assert.equal(f.get(name, f.research), f.get(name));
    assert.equal(f.get(name, f.child), f.get(name));
  }
  for (const name of STILL_MANAGEMENT) {
    assert.equal(f.get(name, f.research), undefined);
    assert.equal(f.get(name, f.child), undefined);
    assert.ok(f.get(name, f.standard));
  }
});

test('late goal registrations remain visible without weakening late management masks or standard scope', () => {
  const f = toolPolicyFixture();
  apply(f.ctx);
  for (const [index, name] of GOAL_TOOLS.entries()) {
    f.register(name);
    assert.equal(f.filters.length, index, 'goal registration must not add a deny mask');
    f.register(STILL_MANAGEMENT[index]);
  }
  for (const name of STILL_MANAGEMENT.slice(GOAL_TOOLS.length)) f.register(name);
  const goalSchemas = f.schemas().filter(tool => GOAL_TOOLS.includes(tool.name));
  assert.deepEqual(f.schemas(f.research), goalSchemas);
  assert.deepEqual(f.schemas(f.child), goalSchemas);
  assert.deepEqual(f.schemas(f.standard), f.schemas());
  assert.deepEqual(f.filters, STILL_MANAGEMENT.map(name => ({ deny: [name] })));
  for (let n = 0; n < 3; n++) f.notify();
  assert.equal(f.filters.length, STILL_MANAGEMENT.length);
});

test('opening goals does not lift independent restrictions or broaden child and standard scopes', () => {
  const f = toolPolicyFixture();
  for (const name of GOAL_TOOLS) f.register(name);
  f.register('child_only', f.child); f.register('standard_only', f.standard);
  f.ctx.tools.restrict({ deny: ['create_goal', 'update_goal'] });
  const standardBefore = f.schemas(f.standard), childBefore = f.schemas(f.child), researchBefore = f.schemas(f.research);
  apply(f.ctx);
  assert.deepEqual(f.schemas(f.research), researchBefore);
  assert.deepEqual(f.schemas(f.child), childBefore);
  assert.deepEqual(f.schemas(f.standard), standardBefore);
  assert.deepEqual(f.filters, [{ deny: ['create_goal', 'update_goal'] }]);
  f.register('skills_mcp_manager');
  assert.equal(f.get('skills_mcp_manager', f.child), undefined);
  assert.ok(f.get('skills_mcp_manager', f.standard));
  assert.equal(f.get('create_goal', f.child), undefined);
  assert.equal(f.get('update_goal', f.child), undefined);
  assert.ok(f.get('get_goal', f.child));
  assert.equal(f.get('child_only', f.research), undefined);
  assert.equal(f.get('child_only', f.standard), undefined);
  assert.equal(f.get('standard_only', f.child), undefined);
});

test('late skills manager remains denied through unregister/re-register without lifting any mask', () => {
  const f = toolPolicyFixture(); f.register('plugin_manager'); apply(f.ctx);
  const unregister = f.register('skills_mcp_manager');
  assert.equal(f.get('skills_mcp_manager', f.research), undefined);
  unregister(); f.notify(); f.register('skills_mcp_manager');
  assert.equal(f.get('skills_mcp_manager', f.research), undefined);
  assert.equal(f.get('skills_mcp_manager', f.child), undefined);
  assert.deepEqual(f.filters, [{ deny: ['plugin_manager'] }, { deny: ['skills_mcp_manager'] }]);
  assert.equal(f.restrictions.size, 2);
});

test('policy keeps ordinary schemas and call inputs unchanged and does not expand scope', () => {
  const f = toolPolicyFixture();
  f.register('read'); f.register('mcp__sage__sage_run', f.research);
  f.register('structured_output', f.child); f.register('standard_only', f.standard);
  // A management name existing only in another scope is not a global target.
  f.register('workflow', f.standard);
  const globalBefore = f.schemas(), standardBefore = f.schemas(f.standard);
  const researchBefore = f.schemas(f.research), childBefore = f.schemas(f.child);
  const definition = f.get('read', f.research), definitionBefore = structuredClone(f.schemas()[0]);
  const args = Object.freeze({ text: 'unchanged λ payload' });
  apply(f.ctx);
  assert.deepEqual(f.filters, []);
  assert.deepEqual(f.schemas(), globalBefore); assert.deepEqual(f.schemas(f.standard), standardBefore);
  assert.deepEqual(f.schemas(f.research), researchBefore); assert.deepEqual(f.schemas(f.child), childBefore);
  for (const name of ['web_search', 'skills_mcp_manager_extra', 'mcp__sage__sage_verify_checks']) f.register(name);
  const standardWithLateTools = f.schemas(f.standard);
  f.register('skills_mcp_manager');
  assert.deepEqual(f.schemas(f.standard).filter(tool => tool.name !== 'skills_mcp_manager'), standardWithLateTools);
  assert.ok(f.get('skills_mcp_manager', f.standard)); assert.ok(f.get('workflow', f.standard));
  for (const name of ['read', 'web_search', 'mcp__sage__sage_run', 'mcp__sage__sage_verify_checks']) {
    assert.ok(f.get(name, f.research)); assert.ok(f.get(name, f.child));
  }
  assert.ok(f.get('structured_output', f.child));
  assert.equal(f.get('structured_output', f.research), undefined);
  assert.equal(f.get('standard_only', f.research), undefined);
  assert.equal(f.get('mcp__sage__sage_run', f.standard), undefined);
  assert.equal(f.get('read', f.research), definition);
  assert.deepEqual(f.schemas(f.research).find(tool => tool.name === 'read'), definitionBefore);
  assert.equal(definition.execute(args), args); assert.deepEqual(args, { text: 'unchanged λ payload' });
  assert.equal(f.get('skills_mcp_manager_extra', f.research), undefined);
  assert.equal(f.get('skills_mcp_manager_extra', f.child), undefined);
  assert.deepEqual(f.filters, [{ deny: ['skills_mcp_manager_extra'] }, { deny: ['skills_mcp_manager'] }]);
});

test('existing restrictions stay intersected while child-owned tools remain visible', () => {
  const f = toolPolicyFixture();
  f.register('read'); f.register('web_search'); f.register('structured_output', f.child);
  f.ctx.tools.restrict({ deny: ['read'] });
  apply(f.ctx); f.register('skills_mcp_manager');
  assert.deepEqual(f.schemas(f.research).map(tool => tool.name), ['web_search']);
  assert.deepEqual(f.schemas(f.child).map(tool => tool.name), ['web_search', 'structured_output']);
  assert.ok(f.get('read', f.standard)); assert.ok(f.get('skills_mcp_manager', f.standard));
  assert.deepEqual(f.filters, [{ deny: ['read'] }, { deny: ['skills_mcp_manager'] }]);
});

test('scoped policy unload releases its listener and masks without reregistering them', () => {
  const f = toolPolicyFixture(); f.register('plugin_manager'); apply(f.ctx); f.register('skills_mcp_manager');
  f.dispose();
  assert.equal(f.listeners.size, 0); assert.equal(f.restrictions.size, 0); assert.deepEqual(f.modes, []);
  assert.ok(f.get('plugin_manager', f.research)); assert.ok(f.get('skills_mcp_manager', f.child));
  f.register('workflow'); assert.equal(f.filters.length, 2);
});

test('a failed restrict does not mark an uninstalled mask as covered', () => {
  const f = toolPolicyFixture(), restrict = f.ctx.tools.restrict;
  f.register('skills_mcp_manager');
  f.ctx.tools.restrict = () => { throw new Error('restriction failed'); };
  assert.throws(() => apply(f.ctx), /restriction failed/);
  f.ctx.tools.restrict = restrict; f.notify();
  assert.deepEqual(f.filters, [{ deny: ['skills_mcp_manager'] }]);
  assert.equal(f.get('skills_mcp_manager', f.research), undefined);
});
test('unknown future globals are denied initially and late without touching other scopes', () => {
  const f = toolPolicyFixture();
  const unknown = ['automation_create', 'codex_image_generate', 'dsh_im_group_history', 'new_plugin_capability_2030', 'mcp__newserver__run', 'mcp__sage__new_unapproved_tool'];
  f.register(unknown[0]); apply(f.ctx);
  for (const name of unknown.slice(1)) f.register(name);
  for (const name of unknown) {
    assert.equal(f.get(name, f.research), undefined);
    assert.equal(f.get(name, f.child), undefined);
    assert.ok(f.get(name, f.standard)); assert.ok(f.get(name));
  }
  const unregister = f.register('future_reloaded'); unregister(); f.register('future_reloaded');
  assert.equal(f.get('future_reloaded', f.child), undefined);
  assert.equal(f.filters.flatMap(x => x.deny).filter(x => x === 'future_reloaded').length, 1);
  const count = f.filters.length; f.notify(); assert.equal(f.filters.length, count);
});

test('all approved exact names may arrive late without enabling providers or copying schemas', () => {
  const f = toolPolicyFixture(); apply(f.ctx);
  assert.equal(new Set(APPROVED_TOOLS).size, APPROVED_TOOLS.length);
  assert.equal(APPROVED_TOOLS.length, 42);
  assert.ok(Object.isFrozen(APPROVED_TOOLS));
  for (const name of APPROVED_TOOLS) {
    f.register(name);
    assert.equal(f.get(name, f.research), f.get(name));
    assert.equal(f.get(name, f.child), f.get(name));
  }
  assert.deepEqual(f.filters, []);
  assert.deepEqual(f.schemas(f.research), f.schemas());
});

test('explicit preset tools survive inheritance even when absent from global view', () => {
  const f = toolPolicyFixture();
  f.register('read', f.research); f.register('subagent', f.research);
  f.register('exit_plan_mode', f.research); apply(f.ctx);
  f.register('unexpected_global');
  for (const name of ['read', 'subagent', 'exit_plan_mode']) {
    assert.ok(f.get(name, f.child)); assert.ok(f.get(name, f.research));
    assert.equal(f.get(name, f.standard), undefined);
  }
  assert.equal(f.get('unexpected_global', f.child), undefined);
});

test('math projection saves server-returned evidence without changing canonical value or contexts', async () => {
  const store = storage(), e = exec(), r = result(); const before = structuredClone(r);
  const contexts = [{ role: 'user', content: [{ type: 'text', text: 'context' }] }];
  const decision = await createMathResultListener(store)(e, r, async () => ({ kind: 'accept', additionalContexts: contexts }));
  assert.equal(store.saved.length, 2); assert.equal(decision.kind, 'accept'); assert.equal(decision.additionalContexts, contexts);
  assert.ok(!Object.hasOwn(decision, 'value')); assert.deepEqual(r, before);
  const data = JSON.parse(store.saved[0].content);
  assert.equal(data.completeness, 'server-returned'); assert.deepEqual(data.received.value, r.value);
  assert.deepEqual(data.arguments, e.arguments); assert.equal(store.saved[0].owner.sessionId, 'session1');
  assert.match(decision.content[0].text, /4/); assert.match(decision.content[0].text, /\/fixture\/file-1/); assert.doesNotMatch(decision.content[0].text, /file-2|retrievalHint/);
});
test('the complete inline response, including the single canonical locator, fits 4096 characters', async () => {
  const store = storage(), r = result(); r.value.structuredContent.result = '𝛼'.repeat(6000);
  const output = await createMathResultListener(store)(exec(), r, async () => ({ kind: 'accept' }));
  assert.ok(output.content[0].text.length <= 4096); assert.match(output.content[0].text, /display omitted/);
  assert.match(output.content[0].text, /\/fixture\/file-1/); assert.doesNotMatch(output.content[0].text, /file-2/);
});

test('retrieval hints cannot inject instructions; invalid or excessive locators preserve original content', async () => {
  const original = { kind: 'accept' };
  const store = { async saveText() { return { locator: '/fixture/result', retrievalHint: 'NOT_AN_INSTRUCTION' }; } };
  const decision = await createMathResultListener(store)(exec(), result(), async () => original);
  assert.doesNotMatch(decision.content[0].text, /NOT_AN_INSTRUCTION/);
  for (const locator of ['', 'fake\nheader', 'x'.repeat(5000)]) {
    const broken = { async saveText() { return { locator }; } };
    assert.equal(await createMathResultListener(broken)(exec(), result(), async () => original), original);
  }
});

test('blocked/value-replaced/redacted/errored/unknown/non-math outcomes pass through', async () => {
  const cases = [
    [exec(), result(), { kind: 'block', feedback: [{ type: 'text', text: 'blocked' }] }],
    [exec(), result(), { kind: 'accept', value: { replacement: true } }],
    [exec(), result(), { kind: 'accept', content: [{ type: 'text', text: 'redacted' }] }],
    [exec(), { isError: true, error: { message: 'failed' }, content: [] }, { kind: 'accept' }],
    [exec(), { ...result(), value: {} }, { kind: 'accept' }],
    [{ ...exec(), name: 'read' }, result(), { kind: 'accept' }],
    [{ ...exec(), agent: undefined }, result(), { kind: 'accept' }],
  ];
  for (const [e, r, next] of cases) {
    const store = storage(); assert.equal(await createMathResultListener(store)(e, r, async () => next), next); assert.equal(store.saved.length, 0);
  }
});
test('storage failure keeps original decision and does not retry execution', async () => {
  const store = { saveText: async () => { throw new Error('ENOSPC'); } }; let warnings = 0, nextCalls = 0;
  const original = { kind: 'accept' };
  assert.equal(await createMathResultListener(store, { onStorageError: () => warnings++ })(exec(), result(), async () => { nextCalls++; return original; }), original);
  assert.equal(warnings, 1); assert.equal(nextCalls, 1);
});
test('cancellation before or during persistence does not project a success', async () => {
  for (const before of [true, false]) {
    const controller = new AbortController(), e = { ...exec(), signal: controller.signal }, original = { kind: 'accept' };
    let writes = 0;
    const store = { async saveText() { writes++; controller.abort(); return { retrievalHint: 'read x' }; } };
    if (before) controller.abort();
    assert.equal(await createMathResultListener(store)(e, result(), async () => original), original);
    assert.equal(writes, before ? 0 : 1);
  }
});
