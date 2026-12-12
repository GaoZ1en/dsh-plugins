import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,access} from 'node:fs/promises';
import {resolve} from 'node:path';
import { parse } from 'acorn';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
import * as React from 'react';
import * as jsx from 'react/jsx-runtime';
import {renderToStaticMarkup} from 'react-dom/server';
import {createSmartGroupsComponents} from '../src/client-ui.js';
import {targetSDK} from './target-sdk.js';
const sdk=process.env.DSH_SDK_ROOT ? resolve(process.env.DSH_SDK_ROOT) : undefined;
const target=await targetSDK(sdk);
const asset=target.path;
if (asset) await access(asset);
const options={skip:!asset&&'Requires a configured audited DSH frontend'};
let cached;
async function primitives(){
 if(cached)return cached;
 const source=await readFile(asset,'utf8');assert.equal(createHash('sha256').update(source).digest('hex'),target.hash);
 const ast=parse(source,{ecmaVersion:'latest',sourceType:'module'}),defs=new Map();
 for(const entry of ast.body){const node=entry.declaration||entry;if(node.type==='FunctionDeclaration')defs.set(node.id.name,node);if(node.type==='VariableDeclaration')for(const decl of node.declarations)if(decl.id.type==='Identifier')defs.set(decl.id.name,decl);}
 const literalStyles=name=>Object.fromEntries(defs.get(name).init.properties.map(property=>[property.key.name,defs.get(property.value.name).init.value]));
 const expression=name=>{const node=defs.get(name);const value=node.type==='VariableDeclarator'?node.init:node;return source.slice(value.start,value.end);};
 // Actual component bodies/class maps. Only class joining, portal transport and
 // modal focus effect are isolated; these render tests make NO focus/lifecycle claim.
 const current=target.version!=='0.2.2-rc.1';
 const sandbox=current ? {x:React,m:jsx,pe:(...parts)=>parts.filter(Boolean).join(' '),fu:literalStyles('fu'),J0:literalStyles('J0'),En:literalStyles('En'),lb(){},Tn:{createPortal:node=>node},Wl:()=>null,document:{body:{}},Vw:{'triangle-right-fill':{size:16}},Hw:(name,weight)=>`${name}-${weight}`} : {k:React,p:jsx,de:(...parts)=>parts.filter(Boolean).join(' '),k1:literalStyles('k1'),D0:literalStyles('D0'),Fn:literalStyles('Fn'),gy(){},Ln:{createPortal:node=>node},sl:()=>null,document:{body:{}},Qv:{'triangle-right-fill':{size:16}},ey:(name,weight)=>`${name}-${weight}`};
 vm.runInNewContext(`globalThis.result={Button:(${expression(current?'Pi':'vi')}),Input:(${expression(current?'DH':'nR')}),Modal:(${expression(current?'db':'wy')}),IconTriangleRightFillRegular:(${expression('M')})('triangle-right-fill','regular')};`,sandbox);
 return cached=sandbox.result;
}
test('actual pinned native Button forwards submit/form/accessibility props and actual Input preserves numeric constraints',options,async()=>{
 const native=await primitives();
 const button=renderToStaticMarkup(React.createElement(native.Button,{type:'submit',form:'group-form',variant:'primary','aria-label':'保存设置','data-smart-action':'保存设置'},'保存设置'));
 assert.match(button,/type="submit"/);assert.match(button,/form="group-form"/);assert.match(button,/_primary_1ulci_36/);assert.match(button,/aria-label="保存设置"/);
 const input=renderToStaticMarkup(React.createElement(native.Input,{type:'number',min:1,max:50,step:1,'aria-label':'次数',value:5,onChange(){}}));
 assert.match(input,/_wrap_14sgc_1/);assert.match(input,/_input_14sgc_25/);assert.match(input,/type="number"/);assert.match(input,/min="1"/);assert.match(input,/max="50"/);assert.match(input,/aria-label="次数"/);
});
test('actual native icon factory drops data attributes so expansion must use a class',options,async()=>{
 const native=await primitives();
 const markup=renderToStaticMarkup(React.createElement(native.IconTriangleRightFillRegular,{className:'dsh-sg-chevron dsh-sg-chevron-expanded','data-expanded':true}));
 assert.ok(!markup.includes('data-expanded'));assert.match(markup,/dsh-sg-chevron-expanded/);assert.match(markup,/data-icon="triangle-right-fill-regular"/);
});
test('plugin InlinePanel never uses available native Modal or Tooltip while Settings executes actual native controls',options,async()=>{
 const native=await primitives();let modalCalls=0,tooltipCalls=0;
 assert.equal(typeof native.Modal,'function');
 const components=createSmartGroupsComponents(React,()=>null,{...native,Modal(props){modalCalls++;return React.createElement(native.Modal,props);},Tooltip(){tooltipCalls++;throw new Error('No native Tooltip');}});
 const panel=renderToStaticMarkup(React.createElement(components.InlinePanel,{title:'新建分组',onClose(){}},React.createElement('form',{id:'group-form'},'表单')));
 assert.match(panel,/^<section /);assert.match(panel,/aria-labelledby=/);assert.match(panel,/<h3[^>]*>新建分组/);assert.match(panel,/收起操作/);
 assert.ok(!/<dialog|role="(?:dialog|menu|tooltip)"|aria-modal|popover=|_dialog_14mp3_33/.test(panel));assert.equal(modalCalls,0);assert.equal(tooltipCalls,0);assert.equal(components.Modal,undefined);
 const settings=renderToStaticMarkup(React.createElement(components.Settings,{config:{revision:0,migration:{state:'ready'},settings:{provider:'p',model:'m',dailyLimit:50,cooldownMs:600000,maxContextChars:16000,confidenceThreshold:.8,maxGroups:200}},providers:[{id:'p',models:[{id:'m'}]}],onSave(){},onReload(){}}));
 assert.match(settings,/_primary_1ulci_36/);assert.match(settings,/_outline_1ulci_56/);assert.equal((settings.match(/_input_14sgc_25/g)||[]).length,5);
 assert.ok(!settings.includes('保存全局设置'));assert.ok(!settings.includes('以下设置适用于所有工作区'));assert.ok(!settings.includes('同意'));
 assert.match(settings,/保存设置/);assert.match(settings,/重新加载设置/);
 assert.ok(!/<(?:select|option|dialog)\b|aria-haspopup|aria-modal|popover=/.test(settings));assert.equal((settings.match(/class="dsh-sg-choice-trigger"/g)||[]).length,2);assert.equal(modalCalls,0);assert.equal(tooltipCalls,0);
});
test('expanded InlineChoice executes actual native Input inside a plain in-flow list without native popup primitives',options,async()=>{
 const native=await primitives();let state=0;
 // Force only the disclosure state open; actual native Input/Button render bodies
 // still execute through React SSR. Event/focus behavior belongs to client-ui tests.
 const hooks={...React,useState(initial){const value=state++===0?true:initial;return[value,()=>{}];},useRef:current=>({current}),useEffect(){},useId:()=> 'native-choice-list'};
 const components=createSmartGroupsComponents(hooks,()=>null,{...native,Modal(){throw new Error('No native Modal');},Tooltip(){throw new Error('No native Tooltip');}});
 const tree=components.InlineChoice({'aria-label':'模型',value:'m',options:[{value:'m',label:'模型甲'},{value:'n',label:'模型乙',disabled:true}],onChange(){}}),html=renderToStaticMarkup(tree);
 assert.match(html,/class="dsh-sg-choice"/);assert.match(html,/aria-label="模型" aria-expanded="true" aria-controls="native-choice-list"/);
 assert.match(html,/_input_14sgc_25/);assert.match(html,/aria-label="搜索模型"/);assert.match(html,/role="listbox" aria-label="模型选项"/);
 assert.equal((html.match(/role="option"/g)||[]).length,2);assert.match(html,/aria-selected="true"[^>]*>模型甲/);assert.match(html,/aria-selected="false" disabled=""[^>]*>模型乙/);
 assert.ok(!/<(?:select|option|dialog)\b|role="(?:dialog|menu|tooltip|combobox)"|aria-haspopup|aria-modal|popover=/.test(html));
});
