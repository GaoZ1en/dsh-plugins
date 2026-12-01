import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname, basename } from 'node:path'
import { createDenPromptStore } from '../src/den-host-prompt-store.mjs'
import { extractDenPromptHistory } from '../src/den-prompt-sources.mjs'
import { renderDenPrompt } from '../src/den-prompt-model.mjs'
import { denPromptRows, denPromptTarget, denInsertPrompt, denNewPrompt } from '../src/den-prompt-picker.mjs'

test('save two human messages, reopen in another session, fill a different paper and insert only in its draft', async t=>{
  const root=realpathSync(tmpdir()), base=mkdtempSync(join(root,'desk-prompts-flow-'))
  t.after(()=>{const p=realpathSync(base);assert.equal(dirname(p),root);assert.ok(basename(p).startsWith('desk-prompts-flow-'));rmSync(p,{recursive:true})})
  const rows=[['user','框架：论文A.md'],['assistant','不应收藏'],['user','写成独立 note；保持 $e^{{2}}$。']]
  const chat={order:[0,1,2], nodes:new Map(rows.map(([kind,text],i)=>[i,{kind,data:{kind,messageId:String(i),source:{kind},content:[{type:'text',text}]}}]))}
  const body=extractDenPromptHistory(chat).map(x=>x.text).join('\n\n').replace('论文A.md','{{材料}}')
  const item={...denNewPrompt('note',body),title:'独立 note',fields:[{name:'材料',type:'file',required:true,defaultValue:''}]}
  await createDenPromptStore(base).mutate('save',item)
  const reloaded=createDenPromptStore(base).list()
  assert.equal(reloaded.length,1);assert.deepEqual(denPromptRows(reloaded,'other'),[])
  const rendered=renderDenPrompt(denPromptRows(reloaded,'note','框架 独立')[0],{材料:'论文 B.md'})
  assert.equal(rendered,'框架：@"论文 B.md"\n\n写成独立 note；保持 $e^{{2}}$。')
  const changes=[];const right={captureInsertion:()=>({start:2,end:2,draftRev:1}),insertText:(text,span)=>{changes.push({text,span});return true}}
  const left={insertText:()=>assert.fail('left draft must not change')}, target=denPromptTarget(right)
  assert.equal(denInsertPrompt(target,left,rendered),false);assert.equal(denInsertPrompt(target,right,rendered),true)
  assert.deepEqual(changes,[{text:rendered,span:{start:2,end:2,draftRev:1}}]);assert.doesNotMatch(JSON.stringify(createDenPromptStore(base).list()),/论文 B|论文A|不应收藏/)
})
