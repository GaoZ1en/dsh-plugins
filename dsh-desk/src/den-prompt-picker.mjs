import { DEN_PROMPT_SURFACE_CSS, denPromptIcon, denPromptExcerpt } from './den-prompt-surface.mjs'
import { createDenPromptForms } from './den-prompt-forms.mjs'
import { extractDenPromptHistory } from './den-prompt-sources.mjs'

// A capture belongs to the initiating component, not the most recently active pane.
export function denPromptTarget(actions, token) {
  const pos = token ?? actions?.captureInsertion?.()
  if (!pos || ![pos.start, pos.end, pos.draftRev].every(Number.isSafeInteger) || pos.draftRev < 0 || pos.start < 0 || pos.end < pos.start) return null
  return { actions, span: { start: token ? pos.start : pos.end, end: pos.end, draftRev: pos.draftRev } }
}
export function denInsertPrompt(target, actions, text) {
  return Boolean(text && target && target.actions === actions && actions?.insertText(text, target.span) === true)
}
export function denPromptRows(items, ws, query = '') {
  const words = query.trim().toLowerCase().split(/\s+/u).filter(Boolean)
  return items.filter(item => {
    if (item.workspaceId !== null && item.workspaceId !== ws) return false
    if (!words.length) return true
    const title = item.title.toLowerCase(), pending = words.filter(word => !title.includes(word))
    if (!pending.length) return true
    const body = item.body.toLowerCase()
    return pending.every(word => body.includes(word))
  }).sort((a,b) => Number(b.pinned)-Number(a.pinned) || b.lastUsedAt-a.lastUsedAt || a.title.localeCompare(b.title) || a.id.localeCompare(b.id))
}
export function denPromptPosition(board, anchor, width, height) {
  const left = Math.max(6,board.left+6), right = Math.min(width-6,board.right-6)
  if (right <= left || anchor.bottom < 0 || anchor.top > height) return null
  const w = Math.min(420,right-left), x=Math.min(right-w,Math.max(left,anchor.right-w))
  const above=anchor.top-14, below=height-anchor.bottom-14, limit=Math.min(560,Math.round(height*.74))
  if(above<150&&below>above)return {position:'fixed',width:w,left:x,top:anchor.bottom+6,maxHeight:Math.max(1,Math.min(limit,below))}
  return {position:'fixed',width:w,left:x,bottom:height-anchor.top+6,maxHeight:Math.max(1,Math.min(limit,above))}
}
export function denNewPrompt(workspaceId, body='') {
  return { id:crypto.randomUUID(), title:'', body, fields:[], pinned:false, workspaceId, rev:0, lastUsedAt:0 }
}
export function denStudyPrompt(ws) {
  const fields = ['研究材料','目标笔记','审查记录','对照框架'].map((name,i)=>({name,type:'file',required:i<2,defaultValue:''}))
  return { ...denNewPrompt(ws), title:'从研究材料写成独立笔记', fields, body:`请把 {{研究材料}} 整理成一篇可以独立阅读的研究笔记，写入 {{目标笔记}}。{{?审查记录}}\n用 {{审查记录}} 校核推导；确认的错误直接修正，不写成勘误。{{/审查记录}}\n\n从问题本身写起，依次建立框架、推导和例子。保留决定符号、系数、边界项和适用条件的步骤，不转述原文如何论述。只修改目标笔记。{{?对照框架}}\n\n请与 {{对照框架}} 比较：在对话里说明哪些结论能接上、哪里还差一步；不要写进笔记。{{/对照框架}}` }
}

export function createDenPromptPicker(React, deps) {
  const { createElement:h, useState, useEffect, useLayoutEffect, useRef, useCallback } = React
  const { Editor, Fill } = createDenPromptForms(React)
  const icon=(name,size)=>denPromptIcon(h,name,size)
  const bn=(label,fn,props={},child=label)=>h('button',{type:'button',className:'kden-btn',title:label,'aria-label':label,onClick:fn,...props},child)
  const tool=(label,glyph,fn,props={})=>bn(label,fn,{className:'kden-btn kden-prompt-mini',...props},icon(glyph))
  const command=(label,glyph,fn,props={})=>bn(label,fn,{className:'kden-btn kden-prompt-command',...props},h(React.Fragment,null,icon(glyph),h('span',null,label)))
  function History({useChat,selectedId,onAccept,L}) {
    const rows=useChat(extractDenPromptHistory)
    const [chosen,set]=useState(()=>new Set(selectedId==null?[]:[selectedId]))
    const result=rows.filter(x=>chosen.has(x.id))
    return h(React.Fragment,null,h('div',{className:'kden-prompt-history'},...rows.map(x=>h('label',{key:x.id},h('input',{type:'checkbox',checked:chosen.has(x.id),onChange:()=>set(prev=>{const n=new Set(prev);if(n.has(x.id))n.delete(x.id);else n.add(x.id);return n})}),h('span',{title:x.text},x.text)))),!rows.length&&h('p',{role:'status'},L('暂无用户消息','No user messages')),h('footer',{className:'kden-prompt-footer'},h('small',null,L(`已选 ${result.length} 条`,`${result.length} selected`)),bn(L('下一步','Next'),()=>onAccept(result.map(x=>x.text).join('\n\n')),{disabled:!result.length,className:'kden-btn kden-primary'})))
  }
  function Open({sessionId,useChat,inputActions,useInput,useSessionAccess,workspaceId,buttonRef,request,close}) {
    const L=(zh,en)=>deps.locale()==='zh'?zh:en
    const [view,setView]=useState(request.kind==='bookmark'?'history':'list'),[items,setItems]=useState([]),[query,setQuery]=useState(''),[cursor,setCursor]=useState(0),[item,setItem]=useState(null),[operationError,setError]=useState(''),[readError,setReadError]=useState(''),[loading,setLoading]=useState(true),[layout,setLayout]=useState(null),[stale,setStale]=useState(false)
    const error=operationError||(view==='list'?readError:'')
    const target=useRef(request.target), alive=useRef(true), reading=useRef(null), panel=useRef(null),search=useRef(null), once=useRef(false),[busy,setBusy]=useState(false)
    const draft=useInput(s=>s.draft), phase=useInput(s=>s.phase), canList=useSessionAccess(sessionId,'workspaceFiles/list')
    const listFiles=useCallback(async(path,signal)=>{if(!canList||!deps.workspaceFiles) throw Error('denied'); const r=await deps.workspaceFiles.list(sessionId,path||'.',signal); if(!r?.ok) throw Error('failed');return r.value.entries},[sessionId,canList])
    const load=useCallback(async(afterSave=false)=>{
      reading.current?.abort(); const task=new AbortController(); reading.current=task; setLoading(true)
      const current=()=>alive.current&&!task.signal.aborted
      try{const next=await deps.client.list(task.signal);if(current()){setItems(next);setReadError('')}}
      catch{if(current())setReadError(prev=>afterSave||prev==='savedReload'?'savedReload':'load')}
      finally{if(current()){reading.current=null;setLoading(false)}}
    },[])
    useLayoutEffect(()=>{alive.current=true;return()=>{alive.current=false;reading.current?.abort()}},[])
    useEffect(()=>{void load()},[load])
    useLayoutEffect(()=>{
      const btn=buttonRef.current, board=btn?.closest('.kden-board'); if(!board){close(false);return}
      const measure=()=>{if(!btn.isConnected||btn.closest('[hidden],[inert]')){close(false);return}const pos=denPromptPosition(board.getBoundingClientRect(),btn.getBoundingClientRect(),window.innerWidth,window.innerHeight); if(!pos){close(false);return}setLayout(prev=>prev&&Object.keys(pos).every(k=>prev[k]===pos[k])?prev:pos)}
      measure();const resize=new ResizeObserver(measure);resize.observe(board);resize.observe(btn);window.addEventListener('resize',measure);document.addEventListener('scroll',measure,true)
      const observer=new MutationObserver(measure);for(let n=btn;n;n=n.parentElement){observer.observe(n,{attributes:true,attributeFilter:['inert','hidden']});if(n===board)break}
      return()=>{resize.disconnect();observer.disconnect();window.removeEventListener('resize',measure);document.removeEventListener('scroll',measure,true)}
    },[request])
    const restore=useRef(null)
    const visible=!!layout
    const rows=denPromptRows(items,workspaceId,query),idx=Math.max(0,Math.min(rows.length-1,cursor))
    const matching=rows.length>0, emptyLibrary=!loading&&!query&&!error&&!matching
    useLayoutEffect(()=>{
      const owner=panel.current
      if(!visible||!owner)return
      let node
      if(view==='list'){
        if(restore.current==='add')node=owner.querySelector('[data-add]')
        else if(restore.current==='manage')node=owner.querySelector('[data-selected=true] .kden-prompt-manage')
        restore.current=null
        node??=search.current
      }
      node??=owner.querySelector('form input:not([type=checkbox]),form textarea,.kden-prompt-history input:checked')
        ??owner.querySelector('.kden-prompt-content input,.kden-prompt-content textarea,.kden-prompt-content button:not(:disabled)')
        ??owner.querySelector('header button')
      node?.focus({preventScroll:true})
    },[view,visible,view==='list'&&emptyLibrary])
    function root(){setView('list');setError('');setStale(false)}
    const back=()=>{if(view==='list')close(true);else if(view==='delete')setView('manage');else{restore.current=view==='manage'?'manage':view==='sources'?'add':null;root()}}
    const edit=(it)=>{setItem(it);setError('');setView('edit')}
    const save=async value=>{await deps.client.save(value);if(alive.current){root();void load(true)}}
    const mutate=async fn=>{if(once.current)return;once.current=true;setBusy(true);try{await fn();if(alive.current){root();await load()}}catch(e){if(alive.current)setError(e.code==='conflict'?'conflict':e.code==='read-only'?'readOnly':'save')}finally{once.current=false;if(alive.current)setBusy(false)}}
    const insert=(it,text)=>{if(!alive.current)return false;if(phase!=='plain'){setError('locked');return false}if(!denInsertPrompt(target.current,inputActions,text)){setError('stale');setStale(true);return false}alive.current=false;close('inserted');void deps.client.used(it).catch(()=>{});return true}
    const pick=it=>{if(!it)return;setItem(it);if(it.fields.length){setView('fill');return}insert(it,it.body)}
    // The Session editor retains its selection when focus leaves it. This explicit
    // choice refreshes only that binding, even when activated from the keyboard.
    // Never convert a stale slash-token replacement into an ordinary insertion.
    const reposition=()=>{
      if(request.span || !alive.current || target.current?.actions!==inputActions || buttonRef.current?.closest('[hidden],[inert]')) return
      const fresh=denPromptTarget(inputActions)
      if(!fresh)return
      target.current=fresh;setStale(false);setError('')
      const returnTo=panel.current?.querySelector('form button[type=submit]')??search.current
      returnTo?.focus({preventScroll:true})
    }
    const key=e=>{if(e.isComposing||e.nativeEvent?.isComposing||e.keyCode===229)return;if(e.defaultPrevented)return;if(e.key==='Escape'){e.preventDefault();e.stopPropagation();back();return}if((view==='sources'||view==='manage'||(view==='list'&&emptyLibrary))&&['ArrowDown','ArrowUp'].includes(e.key)&&!e.metaKey&&!e.ctrlKey&&!e.altKey){const buttons=Array.from(panel.current.querySelectorAll('.kden-prompt-command:not(:disabled)'));const at=buttons.indexOf(e.target);if(at!==-1){e.preventDefault();e.stopPropagation();buttons[(at+(e.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length].focus()}return}if(view!=='list'||e.target!==search.current||e.metaKey||e.ctrlKey||e.altKey||e.shiftKey||e.repeat&&e.key==='Enter')return;if(['ArrowUp','ArrowDown','Enter'].includes(e.key)){e.preventDefault();e.stopPropagation();if(e.key==='Enter')pick(rows[idx]);else{const i=Math.max(0,Math.min(rows.length-1,idx+(e.key==='ArrowUp'?-1:1)));setCursor(i);panel.current?.querySelector(`[data-row="${i}"]`)?.scrollIntoView({block:'nearest'})}}}
    if(!visible)return null
    const title={list:L('提示词库','Templates'),sources:L('新建模板','New template'),edit:item?.rev?L('编辑模板','Edit template'):L('新建模板','New template'),fill:item?.title,history:L('从对话收藏','Save from conversation'),manage:item?.title,delete:L('删除模板？','Delete template?')}[view]
    const msg={locked:L('输入框暂不可插入','Composer currently unavailable for insertion'),load:L('模板库读取失败','Could not read library'),savedReload:L('模板已保存，列表未能刷新','Template saved, but the list could not refresh'),save:L('保存失败','Could not save'),readOnly:L('模板库只读','The template library is read-only'),conflict:L('模板已在别处修改','Template changed elsewhere'),stale:request.span?L('插入位置已失效，请在原输入框重新调用 /tpl。','Insertion expired. Reopen /tpl in the original composer.'):L('未插入。可改用原输入框目前的光标位置。','Not inserted. You can use the original composer’s current caret instead.')}
    const sourceActions=()=>h('div',{className:'kden-prompt-nav'},
      command(L('空白模板','Blank template'),'file',()=>edit(denNewPrompt(workspaceId))),
      command(L('从当前草稿','From draft'),'draft',()=>edit(denNewPrompt(workspaceId,draft)),{disabled:!draft?.trim()}),
      command(L('从本次对话','From conversation'),'chat',()=>setView('history')),
      workspaceId!=null&&h('hr',{className:'kden-prompt-rule'}),
      workspaceId!=null&&command(L('独立笔记模板','Research note template'),'note',()=>edit(denStudyPrompt(workspaceId))))
    function libraryRow(it,i){
      return h('div',{key:it.id,className:'kden-prompt-entry','data-row':i,'data-selected':i===idx,onPointerMove:e=>{if(e.pointerType==='mouse'&&i!==idx)setCursor(i)}},
        bn(it.title,()=>pick(it),{className:'kden-btn kden-prompt-pick',onFocus:()=>setCursor(i)},h(React.Fragment,null,
          it.pinned&&icon('pin',12),h('span',{className:'kden-prompt-copy'},h('span',{className:'kden-prompt-name'},it.title)),it.fields.length>0&&icon('next',12))),
        tool(L('管理','Manage')+' · '+it.title,'more',()=>{setItem(it);setCursor(i);setView('manage')},{className:'kden-btn kden-prompt-mini kden-prompt-manage'}))
    }
    const notice=error&&h('div',{className:'kden-prompt-alert',role:'alert'},msg[error],
      (error==='load'||error==='savedReload'||error==='conflict')&&bn(L('重新载入','Reload'),()=>{root();void load()}),
      stale&&!request.span&&bn(L('使用原输入框光标','Use original composer caret'),reposition))
    const toolbar=h('header',{className:'kden-prompt-bar'},
      view!=='list'&&tool(L('返回','Back'),'back',back),
      view==='list'&&!emptyLibrary?h('label',{className:'kden-prompt-search'},icon('search',16),h('span',null,L('搜索模板','Find templates')),
        h('input',{ref:search,value:query,onChange:e=>{setQuery(e.target.value);setCursor(0)}})) : h('h2',{className:'kden-prompt-title',title},title),
      view==='list'&&!emptyLibrary&&!readError&&tool(L('新建模板','New template'),'plus',()=>setView('sources'),{'data-add':true}),
      tool(L('关闭','Close'),'close',()=>close(true)))
    let content
    if(view==='list'){
      if(emptyLibrary)content=h(React.Fragment,null,h('p',{className:'kden-prompt-cap'},L('添加第一条模板','Add your first template')),sourceActions())
      else content=h(React.Fragment,null,h('span',{className:'kden-prompt-announce',role:'status','aria-atomic':true},matching?`${idx+1} / ${rows.length} · ${rows[idx].title}`:''),
        matching?h('div',{className:'kden-prompt-library'},rows.map(libraryRow)):!error&&h('p',{className:'kden-prompt-status',role:'status'},loading?L('读取中…','Loading…'):L('无匹配模板','No matches')))
    }else if(view==='sources')content=sourceActions()
    else if(view==='manage')content=h('div',{className:'kden-prompt-nav'},
      command(L('编辑模板','Edit template'),'edit',()=>edit(item)),
      command(item.pinned?L('取消置顶','Unpin'):L('置顶','Pin'),'pin',()=>mutate(()=>deps.client.save({...item,pinned:!item.pinned})),{disabled:busy}),
      h('hr',{className:'kden-prompt-rule'}),command(L('删除模板','Delete template'),'trash',()=>setView('delete'),{className:'kden-btn kden-prompt-command kden-danger'}))
    else if(view==='history')content=h(History,{useChat,selectedId:request.selectedId,L,onAccept:text=>edit(denNewPrompt(workspaceId,text))})
    else if(view==='edit')content=h(Editor,{key:item.id,item,workspaceId,locale:deps.locale(),onSave:save,onCancel:root})
    else if(view==='fill')content=h(Fill,{key:item.id,item,sessionId,locale:deps.locale(),listFiles:canList&&deps.workspaceFiles?listFiles:undefined,onInsert:text=>insert(item,text),onCancel:root})
    else if(view==='delete')content=h(React.Fragment,null,h('p',{className:'kden-prompt-status'},item.title),h('footer',{className:'kden-prompt-footer'},bn(L('取消','Cancel'),back),bn(L('删除','Delete'),()=>mutate(()=>deps.client.remove(item)),{disabled:busy,className:'kden-btn kden-danger'})))
    return deps.createPortal(h('section',{ref:panel,role:'dialog','aria-label':title,className:'kden-prompt-pop',style:layout,onKeyDown:key,onClick:e=>e.stopPropagation()},
      h('style',null,DEN_PROMPT_SURFACE_CSS),toolbar,h('div',{className:'kden-prompt-content',key:view},notice,view==='list'&&items.skipped>0&&h('p',{className:'kden-prompt-status',role:'status'},L(`已跳过 ${items.skipped} 条无效模板`,`Skipped ${items.skipped} invalid templates`)),content),
      view==='list'&&matching&&denPromptExcerpt(rows[idx])&&h('div',{className:'kden-prompt-previewline'},denPromptExcerpt(rows[idx]))),document.body)

  }
  function Trigger(props){const {sessionId,inputActions,useWorkspaces}=props, ws=useWorkspaces(s=>s.items?.find(w=>w.sessionIds?.includes(sessionId))), ref=useRef(null), focus=useRef(null), seq=useRef(0),[request,set]=useState(null)
    const close=useCallback(restore=>{
      set(null);if(!restore)return
      const btn=ref.current;if(!btn?.isConnected||btn.closest('[hidden],[inert]'))return
      const editors=btn.closest('[data-composer-card]')?.querySelectorAll('[contenteditable="true"]')
      const node=restore==='inserted'&&editors?.length===1?editors[0]:focus.current
      ;(node?.isConnected&&!node.closest('[hidden],[inert]')?node:btn).focus({preventScroll:true})
    },[])
    const open=event=>{
      const btn=ref.current;if(!btn?.isConnected||btn.closest('[hidden],[inert]'))return false
      const active=btn.ownerDocument.activeElement, card=btn.closest('[data-composer-card]')
      const inEditor=!!card&&active?.isContentEditable&&active.closest('[data-composer-card]')===card
      // The source gives us a Session, not a mounted occurrence. Focus is a veto,
      // never a means to discover or redirect the insertion destination.
      if(event.span&&!inEditor)return false
      const target=denPromptTarget(inputActions,event.span);if(!target)return false
      focus.current=inEditor||(event.kind==='bookmark'&&active?.matches('.kden-prompt-bookmark')&&btn.closest('.kden-board')?.contains(active))?active:btn
      set({...event,target,key:++seq.current});return true
    }
    useLayoutEffect(()=>deps.sources.subscribe(sessionId,open),[sessionId,inputActions])
    const label=deps.locale()==='zh'?'模板':'Templates'
    return h(React.Fragment,null,bn(label,()=>request?close(true):open({kind:'pick'}),{ref,className:'kden-btn kden-prompt-button','aria-haspopup':'dialog','aria-expanded':!!request,onMouseDown:e=>{if(e.button===0)e.preventDefault()}},icon('bookmark',16)),request&&h(Open,{...props,key:request.key,workspaceId:ws?.workspaceId??null,buttonRef:ref,request,close}))
  }
  return function PromptButton(props){const scope=React.useContext(deps.Scope);return scope&&scope===props.sessionId?h(Trigger,{...props,key:props.sessionId}):null}
}
