import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Context } from '@deepseek-ai/cordis';
import Loader from '@deepseek-ai/cordis-plugin-loader';
import { parse } from 'yaml';

test('YAML composition loads real plugin through Cordis Loader and removes all routes',async()=>{
  const ctx=new Context();
  try {
    await ctx.plugin(Loader,{baseUrl:new URL('../package.json',import.meta.url).href});
    const rows=parse(await readFile(new URL('./fixtures/cordis.yml',import.meta.url),'utf8'));
    for(const row of rows)await ctx.loader.create(row);
    await ctx.loader.await();
    const state=ctx.get('smartGroupsTestState');assert.ok(state,'test provider must mount');
    assert.equal(state.routes.size,11,'plugin must actually activate, not only import');
    async function call(operation,payload){
      const route=state.routes.get('/api/koishi.smartGroups.'+operation);
      const response=await route.fetch(new Request('http://localhost'+route.path,{method:'POST',headers:{'content-type':'application/json'},
        body:JSON.stringify({type:'client-request',rpcId:'smoke',method:'koishi.smartGroups.'+operation,payload})}));
      return (await response.json()).result;
    }
    const before=await call('snapshot',{workspaceId:'w'});assert.equal(before.ok,true);
    const grouped=await call('mutate',{workspaceId:'w',expectedRevision:0,operation:{type:'createGroup',name:'Research',parentId:null,id:'research'}});
    assert.equal(grouped.ok,true);
    const locked=await call('mutate',{workspaceId:'w',expectedRevision:1,operation:{type:'assign',sessionIds:['s'],groupId:'research'}});
    assert.equal(locked.value.document.assignments.s.manualLock,true);
    assert.equal(state.medium.tables.workspaces.w.assignments.s.groupId,'research');
    await ctx.loader.remove('smart-groups');await ctx.loader.await();assert.equal(state.routes.size,0);
    // Reinstall from the same fixture medium to exercise lifetime cleanup and durable lock recovery.
    await ctx.loader.create(rows[1]);await ctx.loader.await();
    const restored=await call('snapshot',{workspaceId:'w'});assert.equal(restored.value.document.assignments.s.manualLock,true);
    await ctx.loader.remove('smart-groups');await ctx.loader.await();assert.equal(state.routes.size,0);
  } finally {await ctx.fiber.dispose();}
});
