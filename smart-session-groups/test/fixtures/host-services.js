import { apply as applyStorage } from '@deepseek-ai/dsh-storage-domain';

/** Test-only service composition. No credentials, sockets, user files, or real model. */
export const name='smart-groups-test-services';
export async function apply(ctx) {
  const medium={global:null,tables:{workspaces:{},metadata:{},configuration:{}}};
  const routes=new Map();
  const unit={loadAll:async()=>structuredClone(medium),putRecord:async(table,key,value)=>{medium.tables[table][key]=structuredClone(value);},
    deleteRecord:async(table,key)=>{delete medium.tables[table][key];},deleteRecords:async(table,keys)=>{for(const key of keys)delete medium.tables[table][key];},
    setGlobal:async(value)=>{medium.global=structuredClone(value);},close:async()=>{}};
  // Mount real storage-domain through its public plugin apply; only its medium is in memory.
  const backend={kv:{open:async()=>unit}};
  ctx.provide('storage',{backend:{get:()=>backend},mount:()=>()=>{}});
  // storageBackendServiceKey('smartGroupsTest') uses the storage.backend prefix.
  const {storageBackendServiceKey}=await import('@deepseek-ai/dsh-storage');
  ctx.provide(storageBackendServiceKey('smartGroupsTest'),backend);
  await applyStorage(ctx,{backend:'smartGroupsTest',routes:{}});
  ctx.provide('connection',{fetch:{register(route){return ctx.effect(()=>{routes.set(route.path,route);return()=>routes.delete(route.path);});}}});
  const workspace={id:'w',sessionIds:['s']};
  ctx.provide('workspaceRegistry',{get:id=>id==='w'?workspace:undefined,list:()=>[workspace],archivedSessionIds:[]});
  ctx.provide('agents',{get:()=>undefined});
  ctx.provide('sessionQuery',{listSessions:async()=>[{header:{id:'s'}}],readSurface:async()=>({session:{id:'s'},capturedThroughSeq:4,events:[
    {type:'user/message',data:{role:'user',source:{kind:'user'},content:[{type:'text',text:'A research conversation'}]}}]})});
  ctx.provide('llm',{listProviders:()=>[],prepareCall:()=>{throw Error('Model must never be called by composition smoke');}});
  ctx.provide('smartGroupsTestState',{routes,medium});
}
