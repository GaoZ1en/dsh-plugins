import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import * as plugin from '../index.js';
import { projectionKey } from '../events.js';

const sdkRoot = process.env.DSH_SDK_ROOT;
const webRoot = process.env.DSH_REACT_ROOT;
const req = root => createRequire(resolve(root, 'package.json'));

test('RC.1 SessionData and SessionProjectionRegistry: isolation, durable replay, summary exclusion, unload', {
  skip: !sdkRoot && 'Set DSH_SDK_ROOT to a standalone RC.1 SDK',
}, async t => {
  const sdk = req(sdkRoot);
  const { Context } = sdk('@deepseek-ai/cordis');
  for (const id of ['dsh-session','dsh-session-data','dsh-session-store','dsh-session-projection']) {
    assert.equal(sdk('@deepseek-ai/'+id+'/package.json').version, '0.3.0-rc.1');
  }
  const { SessionProjectionRegistry } = sdk('@deepseek-ai/dsh-session-projection');
  const { SessionDataService, ArraySessionData } = sdk('@deepseek-ai/dsh-session-data');
  const { Session } = sdk('@deepseek-ai/dsh-session-store');
  const { checkSessionLog, buildSessionHeader } = sdk('@deepseek-ai/dsh-session');
  const { createUserMessage } = sdk('@deepseek-ai/dsh-llm');
  const ctx = new Context(); t.after(() => ctx.fiber.dispose());
  const data = new SessionDataService(ctx), registry = new SessionProjectionRegistry(ctx);
  const make = (id, events = []) => Session.fromData(new ArraySessionData(
    checkSessionLog(id, buildSessionHeader(id), events, 0, 'snapshot'), data), {mode:'create'});
  const fiber = await ctx.plugin(plugin);
  const a = make('a'), b = make('b');
  const selected = subject => registry.getProjections(subject).values[projectionKey];
  assert.deepEqual(selected(a), {actors:[]});
  const catalog = a.append('subagent/catalog', {version:3,mode:'continuable',name:'fox',childId:'c',childCreatedAt:100,label:'private label'});
  const reply = a.append('agent/inbox/spliced', {target:'next-step',start:0,inserted:[createUserMessage({
    source:{kind:'agent-message',form:'relay',senderSessionId:'c'},content:[{type:'text',text:'private reply'}],
  })]});
  const snap = registry.getProjections(a);
  assert.equal(snap.meta[projectionKey].stateVersion, 1);
  assert.equal(snap.values[projectionKey].actors[0].notice, reply.seq);
  assert.doesNotMatch(JSON.stringify(snap), /private/);
  assert.equal(registry.summaryKeys().has(projectionKey), false);
  assert.deepEqual(selected(b), {actors:[]});
  assert.deepEqual(selected(make('a',[catalog,reply])),selected(a));
  await fiber.dispose();
  assert.equal(selected(a), undefined);
});

test('RC.1 client module on React 19 scopes projection and activity to each mounted board', {
  skip: !webRoot && 'Set DSH_REACT_ROOT to a directory containing React 19.3.1 and React DOM',
}, async () => {
  const web = req(webRoot);
  const React = web('react'), {renderToStaticMarkup} = web('react-dom/server');
  assert.equal(React.version,'19.3.1');
  let bundle, Island, removed = 0;
  vm.runInNewContext(await readFile(new URL('../client.js', import.meta.url),'utf8'), {
    window:{__ModuleLoader__:{load(value){bundle=value;}}},
  });
  const client = bundle.factory(id=>{assert.equal(id,'react');return React;});
  const disposers = [];
  client.apply({
    effect(fn){disposers.push(fn());},
    slots:{inject(slot,fn){assert.equal(slot,'koishi.den.session.overlay');disposers.push(fn());},
      register(_,fn){Island=fn;return ()=>{removed++;};}},
    locale:{bind:()=>key=>key,register(ns,dicts){assert.equal(ns,projectionKey);assert.ok(dicts.zh.hidden);return ()=>{removed++;};},subscribe(){},getSnapshot(){return 1;}},
  });
  const active = new Map([['c1',{running:true}],['c2',{running:true}],['old',{running:false}]]);
  function board(id, ids) {
    return Island({sessionId:id,boardWidth:220,
      useProjection(key,select){assert.equal(key,projectionKey);return select({actors:ids.map(sessionId=>({sessionId}))});},
      useSessionStatus(select){return select(active);},
    });
  }
  const a=board('a',['c1','c2']),b=board('b',['old']);
  assert.notEqual(a.key,b.key);
  assert.match(renderToStaticMarkup(a), /<canvas /);
  assert.equal(renderToStaticMarkup(b),'');
  assert.equal(Island({}),null);
  for (const dispose of disposers.reverse()) dispose();
  assert.equal(removed,2);
});
