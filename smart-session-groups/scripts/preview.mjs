import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const read=path=>readFile(resolve(root,path),'utf8');
const strip=source=>source.replace(/^import .*;\n/gm,'').replace(/^export (?=(?:function|const|class) )/gm,'');
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { Script } from 'node:vm';
import { readUpstream, PUBLIC_CSS_MODULES, UPSTREAM_SHA256, sha256 } from './build-client.mjs';
const req=createRequire(process.env.DSH_REACT_ROOT ? resolve(process.env.DSH_REACT_ROOT,'package.json') : import.meta.url);
const domReq=createRequire(req.resolve('react-dom'));
const [runtime,ui,domain,addon,upstream]=await Promise.all(['src/client-runtime.js','src/client-ui.js','src/domain.js','src/client-addon.js'].map(read).concat(readUpstream()));
if(sha256(upstream)!==UPSTREAM_SHA256)throw Error('Unexpected workspace baseline');
const nativeRowCSS=upstream.match(/"src\/client\/rows\/Rows\.module\.css":\{text:context=>`([^`]+)`/)[1].replaceAll(PUBLIC_CSS_MODULES[1][1], PUBLIC_CSS_MODULES[1][2]);
// React 19 no longer publishes UMD files. Embed just the production CJS modules for the offline page.
const react=[];
for (const [id,dep,file] of [['react','react','react'],['scheduler','scheduler','scheduler'],['react-dom','react-dom','react-dom'],['react-dom/client','react-dom','react-dom-client']]) {
  const bytes=await read(resolve(dirname(domReq.resolve(dep+'/package.json')),'cjs',file+'.production.js'));
  react.push('modules['+JSON.stringify(id)+']=(function(exports,require){\n'+bytes+'\nreturn exports;})({},name=>modules[name]);');
}
const web='const modules={};\n'+react.join('\n')+'\nconst React=modules.react,ReactDOM=modules["react-dom/client"];';
const demo=String.raw`
const rules=(()=>{__DOMAIN_SOURCE__return {createWorkspace,mutateWorkspace,applyClassification,validateWorkspace};})();
const h=React.createElement;
const nodes=[
 {id:'s1',title:'界面键盘导航',time:'刚刚'},
 {id:'s2',title:'组件设计参考',time:'2 小时'},
 {id:'s3',title:'设置页面结构',time:'昨天'},
 {id:'s4',title:'下季度预算',time:'3 天'},
 {id:'s5',title:'月度账单',time:'6 天'},
 {id:'s6',title:'检查可以提交的代码变更',time:'9 天'},
 {id:'s7',title:'整理参考文献与后续问题',time:'12 天'}];
const params=new URLSearchParams(location.search);
if(params.has('long'))nodes.push(...Array.from({length:35},(_,i)=>({id:'extra'+i,title:'较早的会话 '+i,time:'20 天'})));
let doc=rules.createWorkspace('preview');
const context=()=>({expectedRevision:doc.revision,sessionIds:nodes.map(n=>n.id),now:Date.now()});
const change=operation=>doc=rules.mutateWorkspace(doc,operation,context());
if(!params.has('plain')){
for(const [id,name,parentId] of [['product','产品设计',null],['ui','界面规范','product'],['a11y','可访问性','ui'],['drafts','设计草稿','product'],['math','行政记录',null]])change({type:'createGroup',id,name,parentId});
change({type:'assign',sessionIds:['s1'],groupId:'a11y'});
change({type:'assign',sessionIds:['s2'],groupId:'ui'});
change({type:'assign',sessionIds:['s3'],groupId:'drafts'});
change({type:'assign',sessionIds:['s4','s5'],groupId:'math'});
change({type:'unlockSessions',sessionIds:['s2','s3','s4','s5'],confirmed:true});
change({type:'unlockGroup',groupId:'math'});
}
change({type:'settings',patch:{provider:'offline-demo',model:'fixed-suggestions'}});
const status={queued:0,running:null,items:[],batch:null,usage:{day:'2026-11-07',calls:0,inputTokens:0,outputTokens:0,unreportedCalls:0}};
const actions=[],listeners=new Set();let actionState={},staged=null,epoch=0,configRevision=0;
const globalConfig=()=>{const {enabled,...settings}=doc.settings;return{revision:configRevision,settings,migration:{state:'ready',choices:[]}};};
const pathOf=(document,id)=>{const parts=[];while(id){const group=document.groups.find(g=>g.id===id);if(!group)break;parts.unshift(group.name);id=group.parentId;}return parts.join(' / ')||'未分组';};
async function api(operation,payload={}){
 actions.push(operation);
 if(operation==='globalSettings')return globalConfig();
 if(operation==='updateGlobalSettings'){
  if(payload.expectedRevision!==configRevision)throw Error('revision-conflict');
  configRevision++;doc=rules.validateWorkspace({...doc,settings:{...payload.settings,enabled:doc.settings.enabled}});
  if(status.batch&&!['applied','discarded','expired','stale'].includes(status.batch.state)){epoch++;status.batch.state='stale';status.batch.reason='settings-changed';status.batch.canApply=false;status.queued=0;status.running=null;}
  return globalConfig();
 }
 if(operation==='snapshot')return {document:structuredClone(doc),sessionIds:nodes.map(n=>n.id),status:structuredClone(status),configRevision};
 if(operation==='mutate'){if(payload.operation.type==='settings'&&payload.operation.patch.enabled===true&&payload.configRevision!==configRevision)throw Error('global-settings-changed');doc=rules.mutateWorkspace(doc,payload.operation,{...context(),expectedRevision:payload.expectedRevision});return {document:structuredClone(doc)};}
 if(operation==='models')return {providers:[{id:'offline-demo',name:'离线演示',models:[{id:'fixed-suggestions',name:'固定演示建议'}]}]};
 if(operation==='preview'){const ids=nodes.filter(node=>!node.blank&&!doc.assignments[node.id]?.manualLock&&(payload.includeGrouped||!doc.assignments[node.id]?.groupId)).map(node=>node.id);return{sessionIds:ids,count:ids.length,limit:Math.min(50,ids.length),configRevision};}
 if(operation==='classify'){
  if(payload.configRevision!==configRevision)throw Error('global-settings-changed');
  const generation=++epoch,ids=payload.sessionIds;staged={base:structuredClone(doc),virtual:structuredClone(doc)};
  status.batch={id:'demo-batch',state:'running',baseRevision:doc.revision,canApply:false,items:ids.map(sessionId=>({sessionId,status:'queued',fromGroupId:doc.assignments[sessionId]?.groupId??null,toGroupId:doc.assignments[sessionId]?.groupId??null,fromPath:pathOf(doc,doc.assignments[sessionId]?.groupId),toPath:pathOf(doc,doc.assignments[sessionId]?.groupId)}))};
  status.queued=ids.length;
  const next=index=>{if(generation!==epoch)return;if(index===ids.length){status.batch.state='ready';status.batch.canApply=true;status.running=null;return;}
   const sessionId=ids[index],item=status.batch.items[index];item.status='running';status.running=sessionId;status.queued--;
   setTimeout(()=>{if(generation!==epoch)return;const result={sessionId,targetGroupId:sessionId==='s6'?'new-tools':doc.assignments[sessionId]?.groupId??'math',newGroups:sessionId==='s6'?[{id:'new-tools',parentId:null,name:'项目维护',description:'项目与插件开发维护'}]:[],confidence:.95,reason:'固定演示建议',fingerprint:'0'.repeat(64),endSeq:1};
    const before=staged.virtual;staged.virtual=rules.applyClassification(before,result,{expectedRevision:before.revision,sessionIds:ids,now:Date.now(),idFactory:()=> 'demo-tools'});
    item.status='ready';item.toGroupId=staged.virtual.assignments[sessionId].groupId;item.toPath=pathOf(staged.virtual,item.toGroupId);item.confidence=.95;item.newGroups=staged.virtual.groups.filter(group=>!before.groups.some(old=>old.id===group.id)).map(({id,parentId,name})=>({id,parentId,name}));next(index+1);},450);
  };next(0);return{queued:ids.length,batchId:'demo-batch'};
 }
 if(operation==='cancel'){epoch++;status.queued=0;status.running=null;if(status.batch){status.batch.state='cancelled';for(const item of status.batch.items)if(['queued','running'].includes(item.status))item.status='cancelled';status.batch.canApply=status.batch.items.some(item=>item.status==='ready');}return{cancelled:1};}
 if(operation==='discardBatch'){epoch++;staged=null;status.queued=0;status.running=null;if(status.batch){status.batch.state='discarded';status.batch.canApply=false;}return{discarded:true,batch:status.batch};}
 if(operation==='applyBatch'){
  if(!status.batch?.canApply||payload.expectedRevision!==staged.base.revision||doc.revision!==staged.base.revision)throw Error('revision-conflict');
  const priorState=structuredClone(doc);delete priorState.history;const revision=doc.revision+1;
  doc=rules.validateWorkspace({...staged.virtual,revision,history:[...doc.history,{kind:'classification',revision,priorState}]});
  status.batch.state='applied';status.batch.canApply=false;for(const item of status.batch.items)if(item.status==='ready')item.status='applied';
  return{document:structuredClone(doc),batch:structuredClone(status.batch)};
 }
 if(operation==='status')return structuredClone(status);
 throw Error('Unknown preview operation');
}
api.subscribeAction=(listener)=>{listeners.add(listener);return()=>listeners.delete(listener);};
api.setActionState=(_workspaceId,state)=>{actionState=state;};
document.querySelector('#workspace-menu').onclick=()=>{for(const listener of listeners)listener({workspaceId:'preview',action:'workspace',command:'manage'});};
function NativeRow({node}){return h('div',{className:'dshSgRows_sessionRow preview-native-row',tabIndex:0,'data-preview-native-row':node.id,onClick:()=>{document.querySelector('#preview-title').textContent=node.title;}},h('span',{className:'dshSgRows_slot'}),h('span',{className:'dshSgRows_title preview-native-title'},node.title),h('span',{className:'dshSgRows_rowResting'},h('span',{className:'dshSgRows_time dshSgRows_timestamp preview-native-time'},node.time)));}
let previewCurrentId=params.get('current')||'s1',createdCount=0;
function DemoBrowser(){return h(components.SmartWorkspaceGroups,{workspaceId:'preview',nodes,fallbackNodes:nodes,currentId:previewCurrentId,orderBy:'manual',renderSession:node=>h(NativeRow,{key:node.id,node})});}
const components=createSmartGroupsComponents(React,DemoBrowser),sidebarRoot=ReactDOM.createRoot(document.getElementById('sidebar-preview'));
const renderSidebar=()=>sidebarRoot.render(h(components.SmartWorkspaceBrowser,{smartGroupsApi:api}));
attachSmartGroupCreation({sessions:{async create({workspaceId}){if(workspaceId!=='preview')throw Error('workspace-not-found');const id='created-'+(++createdCount);nodes.push({id,title:'新会话',time:'刚刚',blank:true});return id;}},uiWorkspace:{openSession(id){previewCurrentId=id;document.querySelector('#preview-title').textContent=nodes.find(node=>node.id===id)?.title||id;renderSidebar();}}},api);
renderSidebar();
window.__SMART_PREVIEW__={actions,api,openSettings,get document(){return structuredClone(doc);},get status(){return structuredClone(status);},network:'disabled'};
document.querySelector('#theme').onclick=()=>document.documentElement.classList.toggle('light');
const settingsRoot=ReactDOM.createRoot(document.querySelector('#settings-page'));
function openSettings(settingsApi=api){document.querySelector('.preview-layout').hidden=true;document.querySelector('#settings-preview').hidden=false;settingsRoot.render(h(components.SmartGroupsSettings,{smartGroupsApi:settingsApi}));}
document.querySelector('#global-settings').onclick=()=>openSettings();
document.querySelector('#close-settings').onclick=()=>{settingsRoot.render(null);document.querySelector('#settings-preview').hidden=true;document.querySelector('.preview-layout').hidden=false;};
`;
// Domain scope is isolated from UI/runtime declarations. All behavior runs offline.
const script=[web,strip(runtime),strip(ui),strip(addon),demo.replace('__DOMAIN_SOURCE__',strip(domain))].join('\n').replace(/<\/script/gi,'<\\/script');
new Script(script);
const html=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'"><title>智能分组 · 本地预览</title>
<style>
:root{color-scheme:dark;--dsh-sidebar-paint-inset:3px;--dsw-alias-background-primary:#292637;--dsw-alias-label-primary:#e4e1ec;--dsw-alias-label-secondary:#b5b0c5;--dsw-alias-label-tertiary:#858096;--dsw-alias-border-default:#ffffff14;--dsw-alias-interactive-bg-hover:#ffffff09;--dsw-alias-interactive-primary:#a8b6ee;--dsw-focus-ring-color:#a8b6ee;--dsw-radius-md:6px;--dsw-radius-lg:12px;--bg:#211f2d;--sidebar:#272433}
:root.light{color-scheme:light;--dsw-alias-background-primary:#fff;--dsw-alias-label-primary:#35333f;--dsw-alias-label-secondary:#777280;--dsw-alias-label-tertiary:#98929f;--dsw-alias-border-default:#29203816;--dsw-alias-interactive-bg-hover:#29203808;--dsw-alias-interactive-primary:#636eaa;--bg:#faf9fc;--sidebar:#f2f0f6}
*{box-sizing:border-box}body{margin:0;font:14px/1.5 -apple-system,BlinkMacSystemFont,'PingFang SC',sans-serif;color:var(--dsw-alias-label-primary);background:var(--bg)}.preview-banner{height:46px;padding:0 24px;border-bottom:1px solid var(--dsw-alias-border-default);display:flex;align-items:center;gap:12px;font-size:12px;color:var(--dsw-alias-label-secondary)}.preview-banner strong{font-weight:500;color:var(--dsw-alias-label-primary)}.preview-banner span{flex:1}.preview-banner button{font:inherit;color:inherit;background:transparent;border:1px solid var(--dsw-alias-border-default);border-radius:6px;padding:4px 10px;cursor:pointer}.preview-layout{display:grid;grid-template-columns:300px 1fr;height:calc(100vh - 46px);min-height:550px}.preview-sidebar{background:var(--sidebar);border-right:1px solid var(--dsw-alias-border-default);padding:20px 12px;overflow:auto}.preview-workspace{display:flex;align-items:center;gap:10px;height:36px;padding:0 8px;font-size:16px;margin-bottom:4px}.preview-workspace svg{width:18px;height:18px;color:var(--dsw-alias-label-secondary);fill:none;stroke:currentColor;stroke-width:1.5}.preview-native-row{font:inherit;color:inherit;border:0;border-inline:var(--dsh-sidebar-paint-inset) solid transparent;background:transparent;display:flex;align-items:center;width:100%;height:32px;padding:0 8px 0 12px;gap:10px;text-align:left;border-radius:6px;cursor:pointer;min-width:0}.preview-native-row:hover{background:var(--dsw-alias-interactive-bg-hover)}.preview-native-title{flex:1;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;font-size:13px}.preview-native-time{font-size:10px;white-space:nowrap;color:var(--dsw-alias-label-tertiary)}.preview-main{display:flex;flex-direction:column;min-width:0;padding:40px 44px 28px}.preview-kicker{font-size:11px;letter-spacing:.14em;color:var(--dsw-alias-label-tertiary);margin-bottom:12px}.preview-main h1{font-weight:500;font-size:23px;margin:0 0 18px}.preview-main p{color:var(--dsw-alias-label-secondary);font-size:14px;line-height:1.9;max-width:560px}.preview-note{border-left:2px solid var(--dsw-alias-border-default);padding-left:16px}.preview-spacer{flex:1}.preview-input{width:100%;font:inherit;color:inherit;background:var(--dsw-alias-background-primary);border:1px solid var(--dsw-alias-border-default);border-radius:16px;padding:16px 18px;resize:none;min-height:94px}.preview-fine{font-size:11px;color:var(--dsw-alias-label-tertiary);margin-top:9px}@media(max-width:680px){.preview-layout{grid-template-columns:280px minmax(260px,1fr)}.preview-main{padding:32px 20px}.preview-banner{padding:0 12px}.preview-banner span{display:none}}
.preview-workspace>span{flex:1}.preview-workspace>button{font:inherit;color:inherit;background:transparent;border:0;border-radius:5px;width:26px;height:26px;cursor:pointer}
.preview-layout[hidden],#settings-preview[hidden]{display:none}.preview-settings-heading{display:flex;align-items:center;justify-content:space-between;padding:18px 26px}.preview-settings-heading h1{font-size:22px;margin:0}.preview-settings-heading button{font:inherit;background:transparent;border:1px solid var(--dsw-alias-border-default);border-radius:7px;padding:7px 12px;color:inherit;cursor:pointer}.preview-settings-layout{display:grid;grid-template-columns:220px 1fr;height:calc(100vh - 130px)}.preview-settings-layout nav{display:flex;flex-direction:column;gap:8px;padding:12px 20px}.preview-settings-layout nav>*{padding:12px 16px;border-radius:8px}.preview-settings-layout nav>strong{background:var(--dsw-alias-interactive-bg-hover)}#settings-page{padding:18px 40px;overflow:auto}
${nativeRowCSS}
.preview-native-row{width:100%;font:inherit}.preview-native-row .preview-native-time{font-size:12px}.preview-workspace{gap:6px;padding-inline-start:12px;font-size:14px}.preview-workspace svg{width:16px;height:20px}
:root{--dsh-sidebar-label-gap:6px;--dsh-sidebar-row-padding:12px;--dsh-workspace-indent:0px}
</style>
<body><header class="preview-banner"><strong>智能分组 · 修订预览</strong><span>本地演示数据 · 不连接 DSH 或模型</span><button id="global-settings">设置</button><button id="theme">切换明暗</button></header><div class="preview-layout"><aside class="preview-sidebar"><div class="preview-workspace"><svg viewBox="0 0 24 24"><path d="M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v10H3Z"/></svg><span>演示工作区</span><button id="workspace-menu" aria-label="工作区操作">⋯</button></div><div id="sidebar-preview"></div></aside><main class="preview-main"><div class="preview-kicker">SIDEBAR PREVIEW</div><h1 id="preview-title">会话</h1><p></p><p class="preview-note"></p><div class="preview-spacer"></div><textarea class="preview-input" aria-label="布局演示输入框" placeholder="输入区域布局示意（不是现用 DSH 输入框）"></textarea><div class="preview-fine"></div></main></div><section id="settings-preview" hidden><div class="preview-settings-heading"><h1>设置</h1><button id="close-settings">返回会话</button></div><div class="preview-settings-layout"><nav><span>通用设置</span><span>模型</span><strong>会话分组</strong></nav><div id="settings-page"></div></div></section><script>${script}</script></body></html>`;
await mkdir(resolve(root,'artifacts/preview-0.3'),{recursive:true});
await writeFile(resolve(root,'artifacts/preview-0.3/index.html'),html);
console.log('Created offline interactive preview: artifacts/preview-0.3/index.html');
