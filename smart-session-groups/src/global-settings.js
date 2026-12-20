import { z } from 'zod';
import { defineDomain, domainTable } from '@deepseek-ai/dsh-storage-domain';
import { createWorkspace, validateWorkspace, GroupingError } from './domain.js';

const string = z.string().max(200).refine(value=>!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value));
export const sharedSettingsSchema = z.object({provider:string,model:string,dailyLimit:z.number().int().min(1).max(1000),
  cooldownMs:z.number().int().min(60000).max(86400000),maxContextChars:z.number().int().min(1000).max(24000),
  confidenceThreshold:z.number().min(0).max(1),maxGroups:z.number().int().min(1).max(1000)}).strict()
  .refine(value=>Boolean(value.provider.trim())===Boolean(value.model.trim()),{message:'Choose both provider and model'});
const shared = settings => sharedSettingsSchema.parse(Object.fromEntries(Object.keys(createWorkspace('defaults').settings).filter(key=>key!=='enabled').map(key=>[key,settings[key]])));
export const defaultSharedSettings = () => shared(createWorkspace('defaults').settings);
const identifier = z.string().max(256).refine(value=>{try{createWorkspace(value);return true;}catch{return false;}});
const choiceSchema = z.object({workspaceId:identifier,title:z.string().max(300).optional(),settings:sharedSettingsSchema}).strict();
export const globalSettingsRecordSchema = z.object({schemaVersion:z.literal(1),revision:z.number().int().nonnegative().safe(),settings:sharedSettingsSchema,
  migration:z.object({state:z.enum(['ready','choice-required']),choices:z.array(choiceSchema).max(1000)}).strict()}).strict()
  .refine(value=>value.migration.state==='ready' ? value.migration.choices.length===0 : value.migration.choices.length>0,{message:'Invalid migration state'});
// Separate v1 domain: never add a table to the existing v1 grouping domain.
export const globalSettingsDomainSpec = defineDomain({name:'koishi_smart_session_groups_settings',version:1,layout:'per-record',
  tables:{configuration:domainTable(globalSettingsRecordSchema)}});
const coordinators = new WeakMap();
const fail = code => {throw new GroupingError(code,code);};

/** Shared configuration writes and workspace commits share one durability lock.
 * Epoch changes at update admission invalidate work even if persistence fails;
 * the published config revision changes only after successful durable CAS. */
export class GlobalSettings {
  constructor(table,{legacyDocuments=()=>[],titleFor=()=>undefined}={}) {
    this.table=table;this.legacyDocuments=legacyDocuments;this.titleFor=titleFor;
    if(!coordinators.has(table))coordinators.set(table,{tail:Promise.resolve(),record:null,epoch:0,updating:false,listeners:new Set()});
    this.state=coordinators.get(table);this.closed=false;
  }
  serial(fn) {
    if(this.closed)return Promise.reject(new GroupingError('closed','closed'));
    const task=this.state.tail.then(fn);this.state.tail=task.catch(()=>{});return task;
  }
  runWorkspaceWrite(fn){return this.serial(fn);}
  documents() {
    const rows=[...this.legacyDocuments()];
    if(rows.length>10000)fail('migration-too-large');
    return rows.map(([key,value])=>{const doc=validateWorkspace(value);if(doc.workspaceId!==key)fail('invalid-document');return doc;});
  }
  validateCapacity(settings) {
    for(const doc of this.documents())if(doc.groups.length>settings.maxGroups)fail('global-group-limit');
  }
  async initialize() {
    return this.serial(async()=>{
      const raw=await this.table.get('settings');
      if(raw!==undefined){this.state.record=globalSettingsRecordSchema.parse(structuredClone(raw));return this.snapshot();}
      const documents=this.documents(), candidates=new Map();
      for(const document of documents) {
        if(!document.settings.provider.trim() || !document.settings.model.trim())continue;
        const settings=shared(document.settings), key=JSON.stringify(settings);
        if(!candidates.has(key)) {
          const title=this.titleFor(document.workspaceId);
          candidates.set(key,{workspaceId:document.workspaceId,...typeof title==='string'?{title:title.slice(0,300)}:{},settings});
        }
      }
      if(candidates.size>1000)fail('migration-too-large');
      const choices=[...candidates.values()];
      let settings=choices.length===1 ? choices[0].settings : defaultSharedSettings();
      // An unconfigured legacy workspace can still contain manually created groups.
      if(!choices.length)settings={...settings,maxGroups:Math.max(settings.maxGroups,...documents.map(doc=>doc.groups.length))};
      // Never silently pick one workspace's parameters if they conflict.
      let state=choices.length>1?'choice-required':'ready';
      if(state==='ready' && documents.some(doc=>doc.groups.length>settings.maxGroups))state='choice-required';
      const record=globalSettingsRecordSchema.parse({schemaVersion:1,revision:0,settings:state==='ready'?settings:defaultSharedSettings(),
        migration:{state,choices:state==='choice-required'?choices:[]}});
      await this.table.put('settings',record);this.state.record=record;return this.snapshot();
    });
  }
  snapshot() {
    if(this.closed)fail('closed');
    if(!this.state.record)fail('global-settings-unavailable');
    const {schemaVersion:_,...view}=structuredClone(this.state.record);return view;
  }
  capture({requireConfigured=false}={}) {
    if(this.closed)fail('closed');
    if(this.state.updating)fail('settings-changed');
    const view=this.snapshot();
    if(requireConfigured) {
      if(view.migration.state!=='ready')fail('global-settings-choice-required');
      if(!view.settings.provider.trim() || !view.settings.model.trim())fail('model-required');
    }
    return {revision:view.revision,epoch:this.state.epoch};
  }
  assertCurrent(token,{requireConfigured=false}={}) {
    const now=this.capture({requireConfigured});
    if(!token || now.revision!==token.revision || now.epoch!==token.epoch)fail('settings-changed');
  }
  effective(document,{forWrite=false}={}) {
    const view=this.snapshot();
    // Manual grouping remains available while a migration choice is outstanding.
    if(forWrite && (view.migration.state!=='ready' || !view.settings.provider.trim() || !view.settings.model.trim())) {
      // Preserve legacy route/enable invariants for manual-only operations, but
      // enforce the shared group cap without making existing groups unreadable.
      return {...document,settings:{...document.settings,maxGroups:Math.max(view.settings.maxGroups,document.groups.length)}};
    }
    const settings={enabled:document.settings.enabled,...view.settings};
    if (document.settings.autoScope) settings.autoScope=document.settings.autoScope;
    return {...document,settings};
  }
  subscribe(listener){this.state.listeners.add(listener);return()=>this.state.listeners.delete(listener);}
  update(expectedRevision,settings,{confirmed=false}={}) {
    if(confirmed!==true)return Promise.reject(new GroupingError('confirmation-required','confirmation-required'));
    if(!Number.isSafeInteger(expectedRevision)||expectedRevision<0)return Promise.reject(new GroupingError('invalid-input','invalid-input'));
    let captured;try{captured=sharedSettingsSchema.parse(settings);}catch{return Promise.reject(new GroupingError('invalid-input','invalid-input'));}
    return this.serial(async()=>{
      if(this.snapshot().revision!==expectedRevision)fail('revision-conflict');
      this.validateCapacity(captured);
      this.state.updating=true;this.state.epoch++;
      for(const listener of this.state.listeners){try{listener();}catch{ /* invalidation observers cannot defeat the settings guard */ }}
      let committed;
      try {
        await this.table.update('settings',raw=>{
          const current=globalSettingsRecordSchema.parse(raw);
          if(current.revision!==expectedRevision)fail('revision-conflict');
          if(current.revision>=Number.MAX_SAFE_INTEGER)fail('revision-conflict');
          this.validateCapacity(captured);
          committed=globalSettingsRecordSchema.parse({schemaVersion:1,revision:current.revision+1,settings:captured,migration:{state:'ready',choices:[]}});
          return structuredClone(committed);
        });
        if(!committed)fail('global-settings-unavailable');
        this.state.record=committed;
      } finally {this.state.updating=false;}
      return this.snapshot();
    });
  }
  async close(){this.closed=true;await this.state.tail;}
}
