import test from 'node:test'
import assert from 'node:assert/strict'
import { denInsertPrompt, denNewPrompt, denPromptPosition, denPromptRows, denPromptTarget, denStudyPrompt } from '../src/den-prompt-picker.mjs'
import { renderDenPrompt } from '../src/den-prompt-model.mjs'
import { denPromptExcerpt } from '../src/den-prompt-surface.mjs'
function input(initial,span) {
  let text=initial,rev=0,undo
  return { captureInsertion:()=>({...span,draftRev:rev}), edit(next){text=next;rev++}, get text(){return text},
    insertText(str,s){if(s.draftRev!==rev)return false;undo=text;text=text.slice(0,s.start)+str+text.slice(s.end);rev++;return true},undo(){text=undo;rev++} }
}
test('button does not replace selected prose, and an old capture cannot cross to the other pane',()=>{
  const right=input('A📖B',{start:1,end:3}),left=input('left',{start:1,end:1}),capture=denPromptTarget(right)
  assert.equal(denInsertPrompt(capture,left,'wrong'),false);assert.equal(denInsertPrompt(capture,right,'OK'),true)
  assert.equal(right.text,'A📖OKB');assert.equal(left.text,'left');right.undo();assert.equal(right.text,'A📖B')
  assert.equal(denInsertPrompt(capture,right,'stale'),false)
})
test('slash uses its guarded source span, not the active selection or the entire draft',()=>{
  const actions=input('x /tpl y',{start:8,end:8}), capture=denPromptTarget(actions,{start:2,end:6,draftRev:0})
  assert.equal(denInsertPrompt(capture,actions,'abc'),true);assert.equal(actions.text,'x abc y');actions.undo();assert.equal(actions.text,'x /tpl y')
  actions.edit('changed');assert.equal(denInsertPrompt(capture,actions,'new'),false);assert.equal(actions.text,'changed')
})
test('workspace and global rows, body+title matching, stable pin/recent sort',()=>{
  const rows=[['A','ws',false,2],['B',null,true,1],['C','other',true,5]].map(([title,workspaceId,pinned,lastUsedAt])=>({...denNewPrompt(workspaceId),title,pinned,lastUsedAt,body:'汉字 field'}))
  assert.deepEqual(denPromptRows(rows,'ws','FIELD 汉').map(r=>r.title),['B','A']);assert.deepEqual(denPromptRows(rows,'ws','field A').map(r=>r.title),['A']);assert.equal(denPromptRows(rows,null).length,1)
})
test('Generic research template has two required file fields and excludes unselected optional instructions',()=>{
  const item=denStudyPrompt('note');assert.equal(item.fields.filter(f=>f.required).length,2)
  const text=renderDenPrompt(item,{'研究材料':'论文 A.md','目标笔记':'新 笔记.md'});assert.match(text,/@"论文 A.md"/);assert.equal((text.match(/@"/g) ?? []).length,2);assert.doesNotMatch(text,/审查记录|对照框架|请与|校核推导|\{\{/)
  assert.match(renderDenPrompt(item,{'研究材料':'a.md','目标笔记':'b.md','对照框架':'other.md'}),/请与 @"other.md" 比较/)
})
test('library excerpt is a bounded single line and only simplifies declared template fields',()=>{
  const item={title:'Short',body:'note {{?paper}}\n{{paper}}{{/paper}} $e^{{2}}$',fields:[{name:'paper'}]}
  assert.equal(denPromptExcerpt(item),'note 〈paper〉 $e^{{2}}$');assert.equal(denPromptExcerpt({...item,body:item.title}),'');assert.ok(denPromptExcerpt({...item,body:'x'.repeat(2000)}).length<=500)
})
test('short pane flips the surface below its trigger; tall panes remain bounded',()=>{
  const p=denPromptPosition({left:0,right:500},{top:48,bottom:76,right:450},800,400)
  assert.ok(p.top>=76&&p.top+p.maxHeight<=400);assert.equal(p.bottom,undefined)
  assert.ok(denPromptPosition({left:0,right:500},{top:2000,bottom:2028,right:450},2000,2100).maxHeight<=560)
})
test('floating surface fits source board and viewport including a clipped narrow pane',()=>{
  for(const [left,right] of [[0,270],[230,530],[-110,130],[600,1400]]){const p=denPromptPosition({left,right},{top:540,right:right-25,bottom:580},1024,640);assert.ok(p.left>=Math.max(0,left));assert.ok(p.left+p.width<=Math.min(right,1024));assert.ok(p.maxHeight+p.bottom<=640)}
  assert.equal(denPromptPosition({left:-500,right:-50},{top:500,right:-60,bottom:540},900,640),null)
})
