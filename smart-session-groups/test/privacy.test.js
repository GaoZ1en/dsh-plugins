import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { captureSource, windowDialogue } from '../src/privacy.js';
import { loadSource } from '../src/index.js';
import { classifyWithModel } from '../src/classifier.js';
import { createWorkspace } from '../src/domain.js';

const message=(id,text)=>({role:'user',id,source:{kind:'user'},content:[{type:'text',text}]});
const visible=message('a','Visible');
const hidden=message('b','Private');
function dialogue() {
  const events=[];
  const append=(type,data,surfaceOp)=>events.push({seq:events.length,type,data,surfaceOp});
  const splice=(inserted=[],removedCount=0,extra={})=>append('agent/inbox/spliced',{target:'next-step',start:0,removedCount,inserted,...extra});
  const commit=m=>append('user/message',m,'append');
  const assistant=text=>append('assistant/message',{message:{role:'assistant',content:[{type:'text',text}]}},'append');
  const extract=(since=0,skip=[],inheritedEventCount=0)=>windowDialogue({capturedThroughSeq:events.length-1,inheritedEventCount,
    events:events.filter(e=>e.surfaceOp&&!skip.includes(e.seq))},{events,inheritedEventCount},since);
  return {events,append,splice,commit,assistant,extract};
}

test('window edge is inclusive for insertion AND commit; mixed turns do not supply replies; inherited inputs stay private',()=>{
  const d=dialogue();
  d.splice([hidden]);d.splice([visible]);d.splice([],2);
  d.commit(visible);d.commit(hidden);d.assistant('Private echo');
  const one=[{role:'user',text:'Visible'}];
  assert.deepEqual(d.extract(1),one);assert.deepEqual(d.extract(2),[]);assert.deepEqual(d.extract(0,[],1),one);
  assert.deepEqual(d.extract(1,[3]),[]);
});

for(const state of ['not-claimed','cancelled','rewritten','copied','source-ref','missing-seq','missing-id','wrong-id','old-id','reordered','stale-step','overwritten']) test(`no unverifiable dialogue: ${state}`,()=>{
  const d=dialogue();const input=state==='missing-id'?{...hidden,id:undefined}:hidden;
  if (state==='old-id') { d.splice([input]);d.splice([],1,{outcome:'canceled'}); }
  d.splice([input]);
  if (state!=='not-claimed') d.splice([],1,state==='cancelled'?{outcome:'canceled'}:{});
  if (state==='stale-step') d.append('step/end',{});
  d.commit(state==='wrong-id'?{...input,id:'forged'}:state==='rewritten'?message('b','Rewritten'):input);
  const event=d.events.at(-1);
  if (state==='missing-seq') delete event.seq;
  if (state==='copied') event.surfaceOp='replace';
  if (state==='source-ref') event.sourceEventSeqs=[0];
  if (state==='reordered') d.events.reverse();
  d.assistant('Private echo');
  assert.deepEqual(d.extract(state==='old-id'?2:0,state==='overwritten'?[event.seq]:[]),[]);
});

test('a source follows workspace membership, archive and session identity without a plugin service',()=>{
  const header={id:'s',createdAt:1,cwd:'/one'}, workspace={sessionIds:['s']};
  const ctx={agents:new Map(),workspaceRegistry:{get:()=>workspace,archivedSessionIds:[]}};
  const binding=captureSource(ctx,'w','s',header);assert.equal(binding.current(),true);
  for(const patch of [{id:'other'},{cwd:'/two'},{createdAt:2},{origin:'subagent'},{delegationDepth:1}]) {
    assert.equal(binding.current({...header,...patch}),false);
  }
  ctx.agents.set('s',{session:{header:{...header,createdAt:2}}});assert.equal(binding.current(),false);
  ctx.agents.clear();ctx.workspaceRegistry.archivedSessionIds.push('s');assert.equal(binding.current(),false);
  ctx.workspaceRegistry.archivedSessionIds=[];workspace.sessionIds=[];assert.equal(binding.current(),false);
  assert.equal(captureSource(ctx,'w','s',header),null);
});

test('actual classification boundary checks before prepareCall and after awaited preparation',async()=>{
  const d=createWorkspace('w');Object.assign(d.settings,{provider:'p',model:'m'});
  for (const before of [false,true]) {
    let allowed=before,prepares=0,streams=0;
    const llm={async prepareCall(){prepares++;allowed=false;return {stream(){streams++;}};}};
    await assert.rejects(classifyWithModel(llm,d,'s',{messages:[visible]},new AbortController().signal,
      {beforeDispatch(){if(!allowed)throw Error('private');}}),/private/);
    assert.equal(prepares,Number(before));assert.equal(streams,0);
  }
});

const sdk=process.env.DSH_SDK_ROOT;
test('installed SDK: automatic grouping sees the new turn; explicit preview sees eligible history',{
  skip:!sdk&&'Set DSH_SDK_ROOT to select an audited Desktop SDK',
}, async t=>{
  const req=createRequire(join(resolve(sdk),'package.json'));
  const {checkSessionLog,buildSessionHeader}=req('@deepseek-ai/dsh-session');
  const {Session}=req('@deepseek-ai/dsh-session-store');
  const {SessionDataService,ArraySessionData}=req('@deepseek-ai/dsh-session-data');
  const {Context}=req('@deepseek-ai/cordis');
  const {SessionQueryEngine}=req('@deepseek-ai/dsh-session-query');
  const {createUserMessage}=req('@deepseek-ai/dsh-llm');
  const root=new Context(),id='sg-privacy-test';t.after(()=>root.fiber.dispose());
  const data=new ArraySessionData(checkSessionLog(id,buildSessionHeader(id),[],0,'snapshot'),new SessionDataService(root));
  const session=Session.fromData(data,{mode:'create'}),events=[];
  const append=(...args)=>events.push(session.append(...args));
  for(const [index,text] of ['Private','New'].entries()) {
    const user=createUserMessage({source:{kind:'user'},content:[{type:'text',text}]});
    append('agent/inbox/spliced',{target:'next-turn',start:0,inserted:[user]});
    append('turn/start',{turn:index+1});
    append('agent/inbox/spliced',{target:'next-turn',start:0,removedCount:1,inserted:[]});
    append('user/message',user,{surfaceOp:'append'});
    append('turn/end',{turn:index+1,reason:{kind:'completed'}});
  }
  const engine=Object.create(SessionQueryEngine.prototype);
  engine._corpus={load:id=>{assert.equal(id,session.id);return {header:session.header,inheritedEventCount:0,events};}};
  const ctx={sessionQuery:engine,workspaceRegistry:{get:()=>({sessionIds:[session.id]}),archivedSessionIds:[]},agents:new Map()};
  const load=end=>loadSource(ctx,'w',session.id,new AbortController().signal,captureSource(ctx,'w',session.id,session.header,end));
  const source=await load(events.at(-1).seq);
  assert.equal(source.eligible,true);assert.deepEqual(source.dialogue,[{role:'user',text:'New'}]);
  assert.equal((await load(4)).eligible,false);
  assert.deepEqual((await load()).dialogue.map(m=>m.text),['Private','New']);
});

test('same-length RC.1 surface and log from different SessionData incarnations are not combined',()=>{
  const d=dialogue();d.splice([visible]);d.splice([],1);d.commit(visible);
  const log={events:d.events,session:{id:'s',createdAt:10},inheritedEventCount:0};
  const surface={...log,capturedThroughSeq:d.events.length-1};
  assert.deepEqual(windowDialogue(surface,log,0),[{role:'user',text:'Visible'}]);
  assert.deepEqual(windowDialogue(surface,{...log,session:{id:'s',createdAt:11}},0),[]);
  assert.deepEqual(windowDialogue(surface,{...log,session:{id:'other',createdAt:10}},0),[]);
});

for (const action of ['edit','steer']) test(`same-window ${action} keeps original owner and never upgrades a pre-window input`,()=>{
  const d=dialogue(),source={kind:'user',rpcId:'owner',clientTimeZone:'Asia/Shanghai'};
  const queued={...hidden,source};let admitted=queued;
  d.splice([queued],0,{target:'next-turn'});
  if (action==='edit') {
    admitted={...message('b','Revised'),source};
    d.splice([admitted],1,{target:'next-turn',outcome:'canceled'});
  } else {
    d.splice([],1,{target:'next-turn',outcome:'canceled'});
    d.splice([queued]);
  }
  d.splice([],1,{target:action==='edit'?'next-turn':'next-step'});
  d.commit(admitted);
  assert.deepEqual(d.extract(0),[{role:'user',text:action==='edit'?'Revised':'Private'}]);
  assert.deepEqual(d.extract(1),[]);
});

for(const phase of ['enqueue','commit','both','unknown-source']) test(`delegated or unknown principal at ${phase} never authorizes user text or a mixed-turn reply`,()=>{
  const d=dialogue();
  const delegated={...hidden,source:{kind:'user',rpcId:'private',...(phase==='unknown-source'?{unknown:true}:{principal:{id:'peer'}})}};
  d.splice([visible,phase==='commit'?hidden:delegated]);d.splice([],2);d.commit(visible);
  d.commit(phase==='enqueue'?hidden:delegated);d.assistant('echo');
  assert.deepEqual(d.extract(),[{role:'user',text:'Visible'}]);
});
