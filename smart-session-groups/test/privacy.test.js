import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { targetSDK } from './target-sdk.js';
import { captureWindow, windowDialogue } from '../src/privacy.js';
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

test('the service is resolved on each check; neither returned objects nor provider identity are trusted',()=>{
  const issued={since:0,epoch:'first'};
  let service={grouping:()=>issued};
  const ctx={get(name){assert.equal(name,'koishiDeskPrivacy');return service;}};
  const window=captureWindow(ctx,'s');assert.equal(window.current(),true);
  issued.since=1;assert.equal(window.current(),false);issued.since=0;
  service={grouping:()=>({since:0,epoch:'later'})};assert.equal(window.current(),false);
  service=null;assert.equal(window.current(),false);
  assert.equal(captureWindow({},'s'),null);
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
test('installed SDK: actual Session and SessionQuery surface plus inbox distinguish delayed user admission without model traffic',{
  skip:!sdk&&'Set DSH_SDK_ROOT to select an audited Desktop SDK',
}, async()=>{
  await targetSDK(resolve(sdk));
  const req=createRequire(join(resolve(sdk),'package.json'));
  const {Session}=req('@deepseek-ai/dsh-session');
  const {SessionQueryEngine}=req('@deepseek-ai/dsh-session-query');
  const {createUserMessage}=req('@deepseek-ai/dsh-llm');
  const session=Session.create('sg-privacy-test'),events=[];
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
  const ctx={sessionQuery:engine,workspaceRegistry:{get:()=>({sessionIds:[session.id]}),archivedSessionIds:[]},agents:new Map(),
    get:()=>({grouping:(id,header)=>id===session.id && header?.createdAt===session.header.createdAt?{epoch:'a',since:1}:null})};
  const source=await loadSource(ctx,'w',session.id,new AbortController().signal,captureWindow(ctx,session.id,session.header));
  assert.equal(source.eligible,true);assert.deepEqual(source.dialogue,[{role:'user',text:'New'}]);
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
