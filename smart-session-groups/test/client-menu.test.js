import test from 'node:test';
import assert from 'node:assert/strict';
import * as addon from '../src/client-addon.js';
import { readFile, access } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import vm from 'node:vm';
import * as jsx from 'react/jsx-runtime';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { targetSDK } from './target-sdk.js';

const {attachSmartGroupMenu,installSmartGroupSettings}=addon;

test('global grouping settings register in existing settings navigation with lifecycle cleanup',()=>{
  const api=()=>{},component=()=>null,seen=[];let removed=0;
  const ctx={slots:{inject(name,callback){assert.equal(name,'settings.section');return callback();},register(entry,view){seen.push([entry,view]);return()=>removed++;}}};
  const dispose=installSmartGroupSettings(ctx,component,api);
  assert.equal(seen.length,1);const [entry,view]=seen[0];assert.equal(entry.name,'settings.section');assert.equal(entry.id,'koishi-smart-session-groups');
  assert.equal(entry.label(),'会话分组');assert.equal(entry.inject().smartGroupsApi,api);assert.equal(view,component);
  dispose();assert.equal(removed,1);
});

function menuFixture(ids=['w']) {
  const menus=[],expanded=[],active=new Set();let removed=0;
  const api=()=>{throw Error('No menu network reads');};
  const list=snapshot({items:ids.map(workspaceId=>({workspaceId,sessionIds:['s']}))});
  const ctx={contextMenus:{register(entry){menus.push(entry);active.add(entry);return()=>{active.delete(entry);removed++;};}},workspaces:{list},
    uiWorkspace:{view:{setGroupExpanded(...args){expanded.push(args);}}}};
  for(const key of ['open','close','active'])Object.defineProperty(ctx.contextMenus,key,{get(){throw Error('Plugin must not use native popup API: '+key);}});
  const release=attachSmartGroupMenu(ctx,api);
  return {ctx,api,menus,expanded,active,release,get removed(){return removed;},leaf(workspaceId='w'){return menus[0].resolve({workspaceId})[0];}};
}

test('only one native workspace leaf is registered: no submenu, batch entry, popup API or other providers',()=>{
  const f=menuFixture(),received=[];
  try {
    assert.equal(addon.attachSmartGroupCommands,undefined);
    assert.equal(f.api.openCommands,undefined);
    assert.deepEqual(f.menus.map(({id,target,order})=>({id,target,order})),[{id:'workspace.koishi-smart-groups',target:'workspace',order:250}]);
    const provider=f.menus[0],leaf=f.leaf();
    assert.deepEqual(Object.keys(leaf).sort(),['id','label','run']);
    assert.equal(leaf.id,'groups');assert.equal(leaf.label,'会话分组');assert.equal(typeof leaf.run,'function');
    assert.equal(Object.hasOwn(leaf,'children'),false);assert.equal(Object.hasOwn(leaf,'submenu'),false);
    assert.deepEqual(provider.resolve({workspaceId:'missing'}),[]);
    assert.deepEqual(provider.observe(),[f.ctx.workspaces.list],'No unused action-state observer');
    const stop=f.api.subscribeAction(event=>received.push(event),'w');
    f.api.setActionState('w',{canUndo:true,enabled:true});
    assert.deepEqual(Object.keys(f.leaf()).sort(),['id','label','run']);
    leaf.run();assert.deepEqual(received,[{workspaceId:'w',action:'workspace',command:'manage'}]);
    assert.deepEqual(f.expanded,[]);stop();
  } finally {f.release();f.release();}
  assert.equal(f.removed,1);assert.equal(f.active.size,0);
  assert.equal(f.api.subscribeAction,undefined);assert.equal(f.api.setActionState,undefined);assert.equal(f.api.openCommands,undefined);
});

test('collapsed workspace expands through the existing view action and delivers manage once after mount',async()=>{
  const f=menuFixture(),received=[];
  try {
    const leaf=f.leaf();leaf.run();leaf.run();
    assert.deepEqual(f.expanded,[['w',true],['w',true]]);
    const stop=f.api.subscribeAction(event=>received.push(event),'w');
    assert.deepEqual(received,[]);await Promise.resolve();
    assert.deepEqual(received,[{workspaceId:'w',action:'workspace',command:'manage'}]);
    leaf.run();assert.equal(received.length,2);assert.equal(f.expanded.length,2);
    stop();leaf.run();
    const cancel=f.api.subscribeAction(event=>received.push(event),'w');cancel();await Promise.resolve();
    assert.equal(received.length,2,'Unmount cancels a queued microtask delivery');
    const again=f.api.subscribeAction(event=>received.push(event),'w');await Promise.resolve();
    assert.equal(received.length,2,'Consumed pending action is not replayed');again();
  } finally {f.release();}
});

test('pending delivery is bounded to the latest 16 workspace occurrences and expires at ten seconds',async t=>{
  let now=1000;t.mock.method(Date,'now',()=>now);
  const ids=Array.from({length:18},(_,i)=>'w'+i),f=menuFixture(ids),received=[];
  try {
    for(const id of ids.slice(0,17))f.leaf(id).run();
    f.leaf('w1').run();f.leaf('w17').run();
    for(const id of ids)f.api.subscribeAction(event=>received.push(event),id);
    await Promise.resolve();
    assert.deepEqual(received.map(event=>event.workspaceId),ids.filter(id=>!['w0','w2'].includes(id)));
    assert.ok(received.every(event=>event.command==='manage'));
  } finally {f.release();}
  const expiring=menuFixture(['fresh','stale']),expired=[];
  try {
    expiring.leaf('stale').run();now+=1;expiring.leaf('fresh').run();now+=9999;
    expiring.api.subscribeAction(event=>expired.push(event),'stale');
    expiring.api.subscribeAction(event=>expired.push(event),'fresh');await Promise.resolve();
    assert.deepEqual(expired,[{workspaceId:'fresh',action:'workspace',command:'manage'}]);
  } finally {expiring.release();}
});

test('without an existing expansion action the leaf creates no pending delivery',async()=>{
  const f=menuFixture(),received=[];
  try {
    delete f.ctx.uiWorkspace;f.leaf().run();
    f.api.subscribeAction(event=>received.push(event),'w');await Promise.resolve();
    assert.deepEqual(received,[]);assert.deepEqual(f.expanded,[]);
  } finally {f.release();}
});

test('unload cancels pending delivery and stale actions/subscriptions without touching native popups',async()=>{
  const f=menuFixture(['w','other']),received=[],leaf=f.leaf(),subscribe=f.api.subscribeAction,setState=f.api.setActionState;
  leaf.run();f.leaf('other').run();
  const stop=subscribe(event=>received.push(event),'w');
  f.release();f.release();await Promise.resolve();
  leaf.run();subscribe(event=>received.push(event),'other')();setState('w',{enabled:true});stop();
  assert.deepEqual(received,[]);assert.deepEqual(f.expanded,[['w',true],['other',true]]);
  assert.deepEqual(f.menus[0].resolve({workspaceId:'w'}),[]);
  assert.equal(f.removed,1);assert.equal(f.active.size,0);
  assert.equal(f.api.subscribeAction,undefined);assert.equal(f.api.setActionState,undefined);assert.equal(f.api.openCommands,undefined);
});

const sdk=process.env.DSH_SDK_ROOT;
const target=await targetSDK(sdk);
const contextAsset=target.menu;
const workspaceAsset=target.workspace;
let available=true;try{await access(contextAsset);await access(workspaceAsset);}catch{available=false;}
const exactOptions={skip:!available&&'Requires audited Desktop context-menu and workspace SDK'};
const settle=async()=>{for(let n=0;n<8;n++)await Promise.resolve();};
function snapshot(initial) {
  let value=initial;const listeners=new Set();
  return {getSnapshot:()=>value,subscribe(fn){listeners.add(fn);return()=>listeners.delete(fn);},set(next){if(value===next)return;value=next;for(const fn of [...listeners])fn();},get subscribers(){return listeners.size;}};
}
async function nativeFixture() {
  const source=await readFile(contextAsset,'utf8');
  assert.equal(createHash('sha256').update(source).digest('hex'),target.menuHash);
  let registration,sequence=0;const timers=new Map(),effects=[],overlays=[],menus=[],opened=[];
  class Element {closest(){return null;}}
  class HTMLElement extends Element {focus(){}}
  class DOMRect {constructor(x,y,width,height){Object.assign(this,{x,y,width,height,left:x,top:y,right:x+width,bottom:y+height});}}
  const document={activeElement:new HTMLElement(),addEventListener(){},removeEventListener(){}};
  const window={__ModuleLoader__:{load(value){registration=value;}},addEventListener(){},removeEventListener(){}};
  const setTimer=fn=>{const id=++sequence;timers.set(id,fn);return id;},clearTimer=id=>timers.delete(id);
  vm.runInNewContext(source,{window,document,Element,HTMLElement,DOMRect,AbortController,AbortSignal,console,queueMicrotask,setTimeout:setTimer,clearTimeout:clearTimer});
  let menuProps;function NativeMenu(props){menuProps=props;return null;}
  const modules={
    react:React,
    'react/jsx-runtime':jsx,
    '@deepseek-ai/dsh-client-ui-primitives/client':{Menu:NativeMenu,MENU_TRANSITION_MS:{replace:0,dismiss:0,prepare:0}},
    '@deepseek-ai/dsh-client-store':{createSnapshotStore:snapshot,defineStore(spec){return {create(){const state=snapshot(spec.init());return {...state,actions:Object.fromEntries(Object.entries(spec.actions).map(([name,fn])=>[name,(...args)=>{const draft={...state.getSnapshot()};fn(draft,...args);state.set(draft);}]))};}};}}
  };
  const plugin=registration.factory(name=>{assert.ok(Object.hasOwn(modules,name),name);return modules[name];});
  const ctx={uiSession:{sessionStatus:Object.assign(snapshot(new Map()),{readingReady:snapshot(true)})},locale:{...snapshot(0),register(){},bind:()=>key=>key},shortcuts:{catalog:snapshot([])},
    effect(fn){const release=fn();if(typeof release==='function')effects.push(release);return release;},provide(name,value){ctx[name]=value;},
    slots:{provideRoot(){},registerFactory(){return()=>{};},inject(_name,fn){const release=fn();if(typeof release==='function')effects.push(release);return release;},register(options,component){overlays.push({options,component});return()=>{};}},
    workspaces:{list:snapshot({items:[{workspaceId:'w',sessionIds:['s']}],pinnedSessionIds:[],archivedSessionIds:[]})}};
  plugin.apply(ctx,{resolutionTimeoutMs:1000});
  const register=ctx.contextMenus.register,open=ctx.contextMenus.open,close=ctx.contextMenus.close;let closeCalls=0;
  ctx.contextMenus.register=entry=>{menus.push(entry);return register(entry);};
  ctx.contextMenus.open=(target,point)=>{opened.push({target,point});return open(target,point);};
  ctx.contextMenus.close=()=>{closeCalls++;return close();};
  const overlay=overlays.find(entry=>entry.options.id==='context-menu');assert.ok(overlay);
  const state=overlay.options.store.create(),injected=overlay.options.inject();
  return {ctx,menus,opened,overlay,state,injected,NativeMenu,get menuProps(){return menuProps;},get closeCalls(){return closeCalls;},
    async publish(){await settle();for(const [id,fn] of [...timers]){timers.delete(id);fn();}await settle();},
    async select(index=0){await this.publish();injected.select(state.getSnapshot().items[index].id);await settle();},
    dispose(){for(const release of effects.reverse())release();timers.clear();}};
}

// The former custom-kind command bridge was removed, so its popup validation,
// anchoring, replacement and callback tests no longer describe any supported API.
// Exercise the remaining leaf through the real SDK registry and renderer instead.
test('exact SDK renders the workspace contribution as one native leaf and selects manage without a plugin popup',exactOptions,async()=>{
  const f=await nativeFixture(),api=()=>{},received=[];
  const release=attachSmartGroupMenu(f.ctx,api),stop=api.subscribeAction(event=>received.push(event),'w');
  try {
    assert.deepEqual(f.menus.map(entry=>entry.target),['workspace']);assert.equal(api.openCommands,undefined);
    assert.equal(f.ctx.contextMenus.active.subscribers,0,'No popup lifecycle subscription');
    f.ctx.contextMenus.open({kind:'workspace',value:{workspaceId:'w'}},{x:10,y:20});await f.publish();
    const current=f.state.getSnapshot();assert.deepEqual(Array.from(current.items,item=>item.label),['会话分组']);
    assert.equal(current.items[0].children,undefined);
    renderToStaticMarkup(React.createElement(f.overlay.component,{...f.injected,t:key=>key,useStore:()=>current,actions:f.state.actions,useCatalog:()=>[],renderSlot(){}}));
    const rendered={props:f.menuProps};assert.equal(rendered.props.items.length,1);
    assert.equal(rendered.props.items[0].submenu,undefined);assert.equal(rendered.props.items[0].label,'会话分组');
    await f.select();assert.deepEqual(received,[{workspaceId:'w',action:'workspace',command:'manage'}]);
    assert.equal(f.opened.length,1,'Only the official workspace menu was opened');assert.equal(f.closeCalls,0);
    assert.equal(f.ctx.contextMenus.active.getSnapshot(),null);
  } finally {stop();release();f.dispose();}
});

async function registerOfficialSessionMenus(f,actions) {
  // Evaluate the untouched official registration function, not a synthetic native
  // provider. No bundle/module is changed or replaced by this fixture.
  const source=await readFile(workspaceAsset,'utf8');
  const {parse}=await import('acorn');
  const ast=parse(source,{ecmaVersion:'latest',sourceType:'module'});let declaration;
  function visit(node){
    if(!node||typeof node!=='object')return;
    if(node.type==='FunctionDeclaration'&&node.id?.name==='registerSessionMenus')declaration=node;
    for(const value of Object.values(node))if(Array.isArray(value))value.forEach(visit);else if(typeof value==='object')visit(value);
  }
  visit(ast);assert.ok(declaration);
  const register=vm.runInNewContext('('+source.slice(declaration.start,declaration.end)+')');
  const access=snapshot(true);f.ctx.remoteAccess={source:()=>access};register(f.ctx,actions);
}

test('exact SDK official session providers, ordering, callbacks and live membership remain untouched',exactOptions,async()=>{
  const f=await nativeFixture(),api=()=>{},received=[],calls=[];
  await registerOfficialSessionMenus(f,Object.fromEntries(['pinSession','unpinSession','requestSessionRename','forkSession','copySessionId','archiveSession','unarchiveSession'].map(name=>[name,(...args)=>calls.push([name,...args])])));
  const official=f.menus.slice(),release=attachSmartGroupMenu(f.ctx,api),stop=api.subscribeAction(event=>received.push(event),'w');
  try {
    assert.deepEqual(official.map(entry=>entry.id),['session.pin','session.rename','session.read-state','session.fork','session.id','session.id','session.archive']);
    assert.deepEqual(f.menus.slice(0,official.length),official);
    assert.deepEqual(f.menus.slice(official.length).map(entry=>entry.target),['workspace']);assert.equal(api.openCommands,undefined);
    const target={kind:'session',value:{sessionId:'s',displayTitle:'Original'}};
    const labels=['menu.pinSession','rename','menu.markUnread','menu.fork','menu.sessionId','menu.archiveSession'];
    f.ctx.contextMenus.open(target,{x:10,y:20});await f.publish();
    assert.deepEqual(Array.from(f.state.getSnapshot().items,item=>item.label),labels);
    api.setActionState('w',{canUndo:true,enabled:true});await f.publish();
    assert.deepEqual(Array.from(f.state.getSnapshot().items,item=>item.label),labels);
    await f.select(1);assert.deepEqual(calls,[['requestSessionRename','s','Original']]);assert.deepEqual(received,[]);
    f.ctx.contextMenus.open(target,{x:10,y:20});await f.publish();
    f.ctx.workspaces.list.set({...f.ctx.workspaces.list.getSnapshot(),pinnedSessionIds:['s']});await f.publish();
    assert.equal(f.state.getSnapshot().items[0].label,'menu.unpinSession');
    await f.select(0);assert.deepEqual(calls.at(-1),['unpinSession','s']);
    f.ctx.contextMenus.open(target,{x:10,y:20});await f.publish();
    const active=f.ctx.contextMenus.active.getSnapshot();release();release();await f.publish();
    assert.equal(f.ctx.contextMenus.active.getSnapshot(),active,'Unloading grouping does not close the official session menu');
    assert.deepEqual(Array.from(f.state.getSnapshot().items,item=>item.label),['menu.unpinSession',...labels.slice(1)]);
    assert.equal(f.closeCalls,0);assert.equal(api.subscribeAction,undefined);assert.equal(api.setActionState,undefined);
    await f.select(3);assert.deepEqual(calls.at(-1),['forkSession','s']);
  } finally {stop();release();f.dispose();}
});

test('exact SDK unload removes only the workspace leaf and cancels collapsed pending delivery',exactOptions,async()=>{
  const f=await nativeFixture(),api=()=>{},expanded=[],received=[];
  f.ctx.uiWorkspace={view:{setGroupExpanded(...args){expanded.push(args);}}};
  const release=attachSmartGroupMenu(f.ctx,api),subscribe=api.subscribeAction;
  try {
    f.ctx.contextMenus.open({kind:'workspace',value:{workspaceId:'w'}},{x:10,y:20});await f.select();
    assert.deepEqual(expanded,[['w',true]]);
    subscribe(event=>received.push(event),'w');release();release();await settle();
    assert.deepEqual(received,[]);assert.equal(api.openCommands,undefined);
    const resolution=f.ctx.contextMenus.resolve({kind:'workspace',value:{workspaceId:'w'}});
    try {await resolution.ready;assert.equal(resolution.source.getSnapshot().length,0);}finally{resolution.dispose();}
    assert.equal(f.ctx.contextMenus.active.subscribers,0);assert.equal(f.opened.length,1);assert.equal(f.closeCalls,0);
  } finally {release();f.dispose();}
});
