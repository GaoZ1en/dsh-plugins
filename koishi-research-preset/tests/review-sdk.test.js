import test from 'node:test';
import assert from 'node:assert/strict';
import { revisionsUsed } from '../review-input.js';

const sdk = process.env.DSH_SDK_ROOT;
const options = { skip: !sdk && 'Set DSH_SDK_ROOT to the rc.5 SDK.', timeout: 10000 };
const task = 'Return the two labels blue and green, in order.';

for (const enabled of [false, true]) {
  test(`rc.5 native Goal loop: review ${enabled ? 'requires a fresh child after revision' : 'off by default'}`, options, async t => {
    const { loadPublicBundle, reviewHarness, ScriptedModel,
      callResponse, textResponse, humanMessage, toolText, messageText, resultFor } = await import('./sdk-harness.js');
    const configure = async fixture => {
      const { ctx } = fixture;
      await loadPublicBundle(fixture, enabled);
      assert.equal(ctx.get('researchReviewSettings').effective('fixture').enabled, enabled);
      for (const name of ['desk_memory_search', 'desk_memory_add', 'bash']) ctx.tools.register({
        name, description: name, parameters: { type: 'object', properties: {} },
        output: { schema: {}, render: () => [] }, execute() { throw new Error('Unexpected ambient capability'); },
      });
    };
    let ref;
    const complete = id => callResponse(id, 'update_goal', { action: 'complete', goal_id: ref.id, revision: ref.revision });
    const start = [callResponse('new', 'create_goal', { objective: task }), req => {
      ref = JSON.parse(toolText(req, 'new')).goal;
      assert.equal(req.tools.some(tool => tool.name === 'submit_goal_review'), enabled);
      return enabled ? callResponse('draft', 'submit_goal_review', { chat: 'blue ONLY' }) : complete('done');
    }];
    const rootScript = new ScriptedModel(...start, ...(enabled ? [
      req => { assert.ok(JSON.parse(toolText(req, 'draft')).accepted); return complete('first'); },
      req => {
        assert.match(toolText(req, 'first'), /Missing second label/);
        return callResponse('revised', 'submit_goal_review', { chat: 'blue green' });
      },
      req => { assert.ok(JSON.parse(toolText(req, 'revised')).accepted); return complete('done'); },
    ] : []), req => {
      assert.equal(toolText(req, 'done').includes('independent text review passed'), enabled);
      if (enabled) assert.match(toolText(req, 'done'), /blue, green/);
      return textResponse(enabled ? 'blue, green' : 'blue green');
    });
    function round(revise) {
      let source, id, oldRef;
      const verdict = ref => ({
        verdict: revise ? 'revise' : 'pass', verificationScope: 'Compared both labels.',
        requirements: [{ id, source, requirement: task, status: revise ? 'missing' : 'satisfied', evidence: [ref] }],
        blockers: revise ? [{ requirementId: id, location: ref, finding: 'Missing second label',
          resolution: 'Include green', verification: 'Read the answer again' }] : [],
      });
      return [req => {
        assert.deepEqual(req.tools.map(tool => tool.name).sort(), ['review_edit', 'review_read', 'review_search', 'structured_output']);
        assert.doesNotMatch(JSON.stringify(req.messages), /blue ONLY|Missing second label|blue and green/);
        return callResponse('index', 'review_read', { id: 'index' });
      }, req => {
        const index = JSON.parse(toolText(req, 'index'));
        ({ source, id } = index.requirements[0]);
        return callResponse('source', 'review_read', { id: source });
      }, req => {
        assert.deepEqual(JSON.parse(toolText(req, 'source')).lines, [task]);
        return callResponse('answer', 'review_read', { id: 'chat' });
      }, req => {
        const answer = JSON.parse(toolText(req, 'answer'));
        assert.deepEqual(answer.lines, [revise ? 'blue ONLY' : 'blue green']);
        oldRef = answer.ref;
        if (revise) return callResponse('verdict', 'structured_output', verdict(answer.ref));
        return callResponse('bad-edit', 'review_edit', { id: source, old_text: 'blue', new_text: 'red' });
      }, ...(revise ? [] : [req => {
        assert.match(toolText(req, 'bad-edit'), /Only the submitted chat draft/);
        return callResponse('edit', 'review_edit', { id: 'chat', old_text: 'blue green', new_text: 'blue, green' });
      }, req => {
        assert.equal(JSON.parse(toolText(req, 'edit')).amended, true);
        return callResponse('reread', 'review_read', { id: 'chat' });
      }, req => {
        assert.deepEqual(JSON.parse(toolText(req, 'reread')).lines, ['blue, green']);
        return callResponse('stale', 'structured_output', verdict(oldRef));
      }, req => {
        assert.match(toolText(req, 'stale'), /not returned/);
        return callResponse('verdict', 'structured_output', verdict(JSON.parse(toolText(req, 'reread')).ref));
      }])];
    }
    const reviewerScript = new ScriptedModel(...(enabled ? [...round(true), ...round(false)] : []));
    const { ctx, parent, children } = await reviewHarness(t, { rootScript, reviewerScript, configure });
    parent.followup(humanMessage(task));
    await parent.whenIdle();
    assert.deepEqual([...rootScript.errors, ...reviewerScript.errors].map(e => e.message), []);
    assert.equal(ctx.goals.get(parent)?.phase, 'complete', messageText(resultFor(parent, 'first')?.data.message));
    rootScript.assertConsumed();
    reviewerScript.assertConsumed();
    assert.equal(children.length, enabled ? 2 : 0);
    if (enabled) {
      assert.notEqual(children[0].id, children[1].id);
      assert.equal(revisionsUsed(parent, ref), 1);
    }
  });
}

for (const rootPreset of ['koishi-research', 'koishi-manuscript']) {
  test(`${rootPreset}: native per-step Desk availability with synthetic providers`, options, async t => {
    const { loadPublicBundle, reviewHarness, ScriptedModel, textResponse, humanMessage, messageText } = await import('./sdk-harness.js');
    let mode;
    const configure = async fixture => {
      await loadPublicBundle(fixture);
      for (const action of ['search', 'add', 'export']) {
        fixture.ctx.tools.register({ name: `desk_memory_${action}`, description: action,
          parameters: { type: 'object', properties: {} }, output: { schema: {}, render: () => [] },
          execute() { assert.fail('no real memory calls'); },
        }, { when: () => mode === 'write' || (mode === 'read' && action === 'search') });
      }
    };
    const modes = ['off', 'read', 'write', 'off'];
    const rootScript = new ScriptedModel(...modes.map(expected => request => {
      const available = request.tools.map(tool => tool.name).filter(name => name.startsWith('desk_memory_')).sort();
      assert.deepEqual(available, expected === 'off' ? [] : expected === 'read' ? ['desk_memory_search'] : ['desk_memory_add', 'desk_memory_search']);
      const text = request.messages.map(messageText).join('\n');
      if (expected === 'off' && rootScript.requests.length === 1) assert.doesNotMatch(text, /Treat Desk memory/);
      if (expected === 'read') assert.match(text, /Memory is read-only/);
      if (expected === 'write') assert.match(text, /research progress project-only/);
      assert.ok(!request.tools.some(tool => tool.name === 'submit_goal_review'));
      return textResponse('Done.');
    }));
    const { parent } = await reviewHarness(t, { rootPreset, configure, rootScript, reviewerScript: new ScriptedModel() });
    for (mode of modes) {
      parent.followup(humanMessage('Return a label.'));
      await parent.whenIdle();
      assert.deepEqual(rootScript.errors.map(error => error.message), []);
    }
    rootScript.assertConsumed();
  });
}
