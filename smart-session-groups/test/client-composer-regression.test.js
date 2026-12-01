import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile,access } from 'node:fs/promises';
import { parse } from 'acorn';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import vm from 'node:vm';
import * as React from 'react';
import * as jsx from 'react/jsx-runtime';
import * as Cordis from '@deepseek-ai/cordis';
import { renderToStaticMarkup } from 'react-dom/server';
import { installSmartSidebarAddon } from '../src/client-addon.js';
import { targetSDK, sdkFile, captureStaticEmptyList } from './target-sdk.js';

// Exact SDK renderer/ledger tests. The lifecycle consumer below is explicitly a
// small composer SURROGATE, not the full ui-conversation/editor or a browser E2E.
const sdk=process.env.DSH_SDK_ROOT ? resolve(process.env.DSH_SDK_ROOT) : undefined;
const target=await targetSDK(sdk);
const asset=target.path;
let available=true;try{await access(asset);}catch{available=false;}
const options={skip:!available&&'Requires a configured audited DSH SDK'};
let cached;
async function exactRenderer(){
  if(cached)return cached;
  const source=await readFile(asset,'utf8');
  assert.equal(createHash('sha256').update(source).digest('hex'),target.hash);

  const ast=parse(source,{ecmaVersion:'latest',sourceType:'module'});
  let core,hookName;const functions=new Map(),errors={},errorNames={},classes=new Map(),constants={};
  function visit(node){
    if(!node||typeof node!=='object')return;
    captureStaticEmptyList(node,constants);
    if(node.type==='FunctionDeclaration')functions.set(node.id.name,source.slice(node.start,node.end));
    if(node.type==='VariableDeclarator'&&node.init?.type==='ClassExpression')classes.set(node.id.name,source.slice(node.init.start,node.init.end));
    if(node.type==='Property'&&['SlotOwnershipError','StaleAuthorizationError'].includes(node.key?.name??node.key?.value))errorNames[node.key?.name??node.key?.value]=node.value.name;
    if(node.type==='Property'&&(node.key?.name??node.key?.value)==='standardHookPropName')hookName=node.value?.body?.name??node.value?.name;
    if(node.type==='ClassExpression'||node.type==='ClassDeclaration'){
      const names=node.body.body.map(item=>item.key?.name),code=source.slice(node.start,node.end);
      if(['register','entriesOfSlot','specDynamic'].every(name=>names.includes(name)))core=code;
      if(node.superClass?.name==='Error')for(const name of ['SlotOwnershipError','StaleAuthorizationError'])if(code.includes('"'+name+'"'))errors[name]=vm.runInNewContext('('+code+')');
    }
    for(const value of Object.values(node))if(Array.isArray(value))value.forEach(visit);else if(typeof value==='object')visit(value);
  }
  visit(ast);for(const [name,id]of Object.entries(errorNames))errors[name]=vm.runInNewContext('('+classes.get(id)+')');
  assert.ok(core);assert.ok(errors.SlotOwnershipError);assert.ok(errors.StaleAuthorizationError);
  const SlotCore=vm.runInNewContext('('+core+')',{...constants,queueMicrotask});
  const standardHookPropName=vm.runInNewContext('('+functions.get(hookName)+')');
  let renderer=await readFile(sdkFile(sdk,'dsh-client-ui-renderer','lib/client.js'),'utf8');
  const anchors=[...renderer.matchAll(/exports\.SlotRegistry\s*=\s*SlotRegistry;/g)];assert.equal(anchors.length,1);
  const anchor=anchors[0][0];
  // Expose exact private guard only in this test copy, rather than reimplement it.
  renderer=renderer.replace(anchor,'exports.testBoundRenderSlot = boundRenderSlot;\n'+anchor);
  let registration;
  vm.runInNewContext(renderer,{window:{__ModuleLoader__:{load(value){registration=value;}}},console,queueMicrotask});
  // Target renderer uses browser-only uSES calls. Supply only the SSR snapshot
  // argument for this server-render test; do not emulate any registry/render guard.
  const SSRReact={...React,useSyncExternalStore:(subscribe,getSnapshot,getServerSnapshot)=>React.useSyncExternalStore(subscribe,getSnapshot,getServerSnapshot??getSnapshot)};
  const modules={react:SSRReact,'react/jsx-runtime':jsx,'react-dom':{},'react-dom/client':{},'@deepseek-ai/cordis':Cordis,
    '@deepseek-ai/dsh-client-ui-slots':{SlotCore,standardHookPropName,...errors}};
  cached=registration.factory(name=>{assert.ok(name in modules,name);return modules[name];});return cached;
}

test('real renderer rejects childless shadow renderSlot even while native child declaration exists',options,async()=>{
  const {SlotRegistry,testBoundRenderSlot}=await exactRenderer();const ctx=new Cordis.Context();
  try{
    const slots=new SlotRegistry(ctx);
    slots.register({name:'root',children:{'sidebar.workspaces':{kind:'single',scope:'root'}}},()=>null);
    slots.register({name:'sidebar.workspaces',children:{'sidebar.workspaces.directoryFlow':{kind:'single',scope:'root'}}},()=>null);
    slots.register({name:'sidebar.workspaces.directoryFlow'},()=>React.createElement('button',null,'native picker'));
    const disposeShadow=slots.register({name:'sidebar.workspaces',priority:-100},()=>null);
    const shadow=slots.entriesOfSlot('sidebar.workspaces')[0],native=slots.entries('sidebar.workspaces')[1];
    assert.equal(shadow.options.priority,-100);assert.ok(slots.spec('sidebar.workspaces.directoryFlow'));
    const host={isLive:entry=>slots.entries('sidebar.workspaces').includes(entry)};
    assert.throws(()=>testBoundRenderSlot(host,shadow)('sidebar.workspaces.directoryFlow',{}),/not declared by this entry/);
    assert.ok(React.isValidElement(testBoundRenderSlot(host,native)('sidebar.workspaces.directoryFlow',{})));
    assert.throws(()=>slots.register({name:'sidebar.workspaces',priority:-200,children:native.children},()=>null),/already declared/);
    disposeShadow();assert.equal(slots.entriesOfSlot('sidebar.workspaces')[0],native);
  }finally{await ctx.fiber.dispose();}
});

test('distinct alias children can render through exact ownership guard without replacing native provider',options,async()=>{
  const {SlotRegistry,testBoundRenderSlot}=await exactRenderer();const ctx=new Cordis.Context();
  try{
    const slots=new SlotRegistry(ctx);
    slots.register({name:'root',children:{'sidebar.workspaces':{kind:'single',scope:'root'}}},()=>null);
    slots.register({name:'sidebar.workspaces',children:{'sidebar.workspaces.directoryFlow':{kind:'single',scope:'root'}}},()=>null);
    const picker=()=>React.createElement('button',null,'native picker');
    slots.register({name:'sidebar.workspaces.directoryFlow'},picker);
    const native=slots.entries('sidebar.workspaces')[0],child=slots.entries('sidebar.workspaces.directoryFlow')[0];
    const alias='koishi.smartGroups.sidebar.workspaces.directoryFlow';
    const disposeShadow=slots.register({name:'sidebar.workspaces',priority:-100,children:{[alias]:native.children['sidebar.workspaces.directoryFlow']}},()=>null);
    const disposeChild=slots.register({name:alias,inject:child.inject,store:child.store,locale:child.locale},child.component);
    const shadow=slots.entriesOfSlot('sidebar.workspaces')[0];
    const host={isLive:entry=>slots.entries('sidebar.workspaces').includes(entry)};
    assert.ok(React.isValidElement(testBoundRenderSlot(host,shadow)(alias,{})));
    assert.equal(slots.entries(alias)[0].component,picker);
    disposeChild();disposeShadow();assert.equal(slots.entriesOfSlot('sidebar.workspaces')[0],native);
    assert.equal(slots.entries('sidebar.workspaces.directoryFlow')[0].component,picker);
  }finally{await ctx.fiber.dispose();}
});

test('actual renderer renders addon alias native picker, nested third-party slots and global factory; teardown preserves composer surrogate',options,async()=>{
  const renderer=await exactRenderer();const ctx=new Cordis.Context();
  const source=value=>({getSnapshot:()=>value,subscribe:()=>()=>{}});
  try{
    renderer.apply(ctx);const slots=ctx.get('slots');
    slots.installScope('session',{current:source({key:undefined}),resolve:()=>undefined});
    slots.installLocale({...source({revision:0}),bind:()=>key=>key});
    slots.register({name:'root',children:{'sidebar.workspaces':{kind:'single',scope:'root'},'conversation.composer.bar':{kind:'single',scope:'root'}}},
      ({renderSlot})=>React.createElement(React.Fragment,null,renderSlot('sidebar.workspaces',{}),renderSlot('conversation.composer.bar',{})));
    function WorkspaceBrowser({renderSlot}){return React.createElement('aside',null,renderSlot('sidebar.workspaces.directoryFlow',{}),renderSlot('sidebar.session.row.hover',{}));}
    function SmartWorkspaceBrowser({renderSlot}){return React.createElement('aside',{'data-smart-test':'alias'},renderSlot('sidebar.workspaces.directoryFlow',{}),renderSlot('sidebar.session.row.hover',{}));}
    const nativeProvider={identity:Symbol('unchanged')};ctx.provide('uiWorkspace',nativeProvider);
    slots.register({name:'sidebar.workspaces',locale:'workspace',children:{'sidebar.workspaces.directoryFlow':{kind:'single',scope:'root'},'sidebar.session.row.hover':{kind:'list',scope:'root'}}},WorkspaceBrowser);
    slots.register({name:'sidebar.workspaces.directoryFlow'},()=>React.createElement('button',{'data-native-picker':true},'Pick a directory'));
    slots.register({name:'sidebar.session.row.hover',id:'third-party',children:{'third-party.nested':{kind:'single',scope:'root'},'third-party.chain':{kind:'chain',scope:'root'}}},
      ({renderSlot,renderSlotChain,renderFactorySlot})=>React.createElement(React.Fragment,null,renderSlot('third-party.nested',{}),renderSlotChain('third-party.chain',{}),renderFactorySlot('third-party.factory',{})));
    slots.register({name:'third-party.chain',select:()=>({matched:true})},()=>React.createElement('span',{'data-chain-extension':true},'chain extension'));
    slots.register({name:'third-party.nested'},()=>React.createElement('span',{'data-nested-extension':true},'nested extension'));
    slots.registerFactory({name:'third-party.factory',scope:'root'},()=>React.createElement('span',{'data-global-factory':true},'global factory'));
    slots.register({name:'conversation.composer.bar'},()=>React.createElement('textarea',{defaultValue:'unsent draft',readOnly:true}));
    const nativeEntry=slots.entries('sidebar.workspaces')[0],composer=slots.entries('conversation.composer.bar')[0];
    const before=renderToStaticMarkup(slots.renderSlot('root',{}));assert.match(before,/unsent draft/);assert.match(before,/data-native-picker/);
    const dispose=installSmartSidebarAddon(ctx,React,SmartWorkspaceBrowser,()=>{});
    const during=renderToStaticMarkup(slots.renderSlot('root',{}));
    for(const marker of ['data-smart-test','data-native-picker','data-nested-extension','data-chain-extension','data-global-factory','unsent draft'])assert.ok(during.includes(marker),marker);
    assert.equal(ctx.get('uiWorkspace'),nativeProvider);assert.equal(slots.entries('conversation.composer.bar')[0],composer);
    const removeLate=slots.register({name:'sidebar.session.row.hover',id:'late'},()=>React.createElement('span',{'data-late-extension':true},'late'));
    await new Promise(queueMicrotask);assert.match(renderToStaticMarkup(slots.renderSlot('root',{})),/data-late-extension/);
    removeLate();await new Promise(queueMicrotask);assert.doesNotMatch(renderToStaticMarkup(slots.renderSlot('root',{})),/data-late-extension/);
    dispose();const after=renderToStaticMarkup(slots.renderSlot('root',{}));assert.doesNotMatch(after,/data-smart-test/);assert.match(after,/data-native-picker/);assert.match(after,/unsent draft/);
    assert.equal(slots.entriesOfSlot('sidebar.workspaces')[0],nativeEntry);assert.equal(slots.entries('conversation.composer.bar')[0],composer);
  }finally{await ctx.fiber.dispose();}
});

test('actual Cordis service lifetime: sidebar-only addon retains composer surrogate; replacing workspace provider remounts it',options,async()=>{
  const {SlotRegistry}=await exactRenderer();const ctx=new Cordis.Context();let mounts=0,unmounts=0;
  try{
    const slots=new SlotRegistry(ctx);
    slots.register({name:'root',children:{'sidebar.workspaces':{kind:'single',scope:'root'},'conversation.composer.bar':{kind:'single',scope:'root'}}},()=>null);
    const nativeProvider={name:'fixture-native-workspace',inject:['slots'],apply(scope){scope.provide('uiWorkspace',{identity:Symbol('native provider')});scope.slots.register({name:'sidebar.workspaces'},()=>null);}};
    let nativeFiber=ctx.plugin(nativeProvider);await nativeFiber;
    await ctx.plugin({name:'fixture-composer-surrogate',inject:['slots','uiWorkspace'],apply(scope){mounts++;scope.slots.register({name:'conversation.composer.bar'},()=>React.createElement('div',{contentEditable:true},'unsent draft'));scope.effect(()=>()=>{unmounts++;});}});
    const provider=ctx.get('uiWorkspace'),composer=slots.entries('conversation.composer.bar')[0];
    const addon=ctx.plugin({name:'fixture-sidebar-only-addon',inject:['slots','uiWorkspace'],apply(scope){scope.slots.register({name:'sidebar.workspaces',priority:-100},()=>null);}});await addon;
    assert.equal(ctx.get('uiWorkspace'),provider);assert.equal(slots.entries('conversation.composer.bar')[0],composer);assert.equal(mounts,1);assert.equal(unmounts,0);
    await addon.dispose();assert.equal(ctx.get('uiWorkspace'),provider);assert.equal(slots.entries('conversation.composer.bar')[0],composer);assert.equal(mounts,1);assert.equal(unmounts,0);
    await nativeFiber.dispose();assert.equal(unmounts,1);assert.equal(slots.entries('conversation.composer.bar').length,0);
    nativeFiber=ctx.plugin(nativeProvider);await nativeFiber;await ctx.fiber.await();
    assert.notEqual(ctx.get('uiWorkspace'),provider);assert.equal(mounts,2);assert.equal(slots.entries('conversation.composer.bar').length,1);
  }finally{await ctx.fiber.dispose();}
});
