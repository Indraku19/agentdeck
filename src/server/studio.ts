import { randomUUID } from 'node:crypto';
import type { State } from '../../shared/types/workspace.ts';
import type { StudioAction, StudioSettings, RecordMutation, BusinessRecord, Division, Deliverable } from '../../shared/types/studio.ts';
import { studioFor, settingsFor, STUDIO_MODULES, DIVISION_TEMPLATES, validFieldValue } from '../../shared/domain/studio.ts';
import { generalRoomId } from '../../shared/domain/rooms.ts';
import { DeckError } from '../core/errors.ts';
import { object, keys, redactSecrets } from './validation.ts';

function fail(message: string): never { throw new DeckError('INVALID_COMMAND', message); }
const str = (value: unknown, max=8000, empty=false): string => {
  if(typeof value!=='string'||value.length>max||value.includes('\0')||(!empty&&!value.trim())) fail('Invalid studio text.');
  return redactSecrets((value as string).trim());
};
const id = (value: unknown): string => {const s=str(value,120);if(!/^[a-zA-Z0-9_-]+$/.test(s))fail('Invalid identity.');return s;};
const list = (value: unknown): string[] => {if(!Array.isArray(value)||value.length>100)fail('Invalid list.');return [...new Set((value as unknown[]).map(id))];};
const integer = (value: unknown): number => {if(!Number.isSafeInteger(value)||(value as number)<1)fail('Invalid version.');return value as number;};
function settings(value:unknown): Partial<StudioSettings> {
  const o=object(value);keys(o,['language','theme','currency','timezone','divisionScope','writePolicy','dataMode','projectsView']);
  const enums:Record<string,string[]>={language:['en','id'],theme:['dark','light','system'],divisionScope:['project','workspace'],writePolicy:['review-required','direct-local','manual'],dataMode:['records','documents'],projectsView:['initiatives','parent']};
  for(const [key,values] of Object.entries(enums))if(key in o&&(typeof o[key]!=='string'||!values.includes(String(o[key]))))fail('Invalid '+key+'.');
  if('currency' in o){const c=str(o.currency,3);if(!/^[A-Z]{3}$/.test(c)||!Intl.supportedValuesOf('currency').includes(c))fail('Choose an ISO currency code.');try{new Intl.NumberFormat('en',{style:'currency',currency:c});}catch{fail('Invalid currency.');}}
  if('timezone' in o){const zone=str(o.timezone,80);try{new Intl.DateTimeFormat('en',{timeZone:zone});}catch{fail('Invalid timezone.');}}
  return o as Partial<StudioSettings>;
}
export function parseMutation(value: unknown): RecordMutation {
  const o=object(value);keys(o,['operation','recordId','expectedVersion','kind','title','status','fields','initiativeId','taskIds','resultIds']);
  if(!['create','update','archive','restore'].includes(String(o.operation)))fail('Invalid record operation.');
  const kind=id(o.kind);const spec=STUDIO_MODULES.find(m=>m.id===kind);if(!spec)fail('Unknown module.');
  const result:RecordMutation={operation:o.operation as RecordMutation['operation'],kind};
  if(o.operation!=='create'){result.recordId=id(o.recordId);result.expectedVersion=integer(o.expectedVersion);}
  if('title' in o)result.title=str(o.title,160);
  if('status' in o){result.status=str(o.status,40);if(!spec!.statuses.includes(result.status))fail('Invalid module status.');}
  if('initiativeId' in o)result.initiativeId=o.initiativeId===''?'':id(o.initiativeId);
  if('taskIds' in o)result.taskIds=list(o.taskIds);
  if('resultIds' in o)result.resultIds=list(o.resultIds);
  if('fields' in o){const fields=object(o.fields);keys(fields,spec!.fields.map(f=>f.key));result.fields={};for(const [key,value] of Object.entries(fields)){
    if(!validFieldValue(value))fail('Invalid field value.');
    const f=spec!.fields.find(f=>f.key===key)!;
    if(!['money','number'].includes(f.type??'text')&&typeof value!=='string')fail('Expected text for '+f.label+'.');
    if(f.type==='money'&&(typeof value!=='number'||!Number.isSafeInteger(value)||value<0||value>1e13))fail('Money must be a nonnegative safe integer in minor units.');
    if(f.type==='number'&&typeof value!=='number')fail('Expected a number.');
    if(f.type==='date'&&value!==''&&(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value))fail('Invalid date.');
    if(f.type==='url'&&value!==''){try{const url=new URL(String(value));if(!['https:','http:'].includes(url.protocol)||url.username||url.password)fail('Invalid URL.');}catch{fail('Invalid URL.');}}
    result.fields[key]=typeof value==='string'?str(value,16000,true):value;
  }}
  return result;
}
export function parseStudioCommand(input: unknown): StudioAction {
  const o=object(input);const type=String(o.type);
  const project=()=>id(o.projectId),division=()=>id(o.divisionId);
  switch(type){
    case 'studio.settings':keys(o,['type','projectId','settings']);return {type,...(o.projectId?{projectId:project()}:{}),settings:settings(o.settings)};
    case 'studio.division.create':keys(o,['type','projectId','template','name','sharedDivisionId','memberIds']);if(!DIVISION_TEMPLATES.some(t=>t.id===o.template))fail('Unknown division template.');return {type,projectId:project(),template:id(o.template),...(o.name?{name:str(o.name,80)}:{}),...(o.sharedDivisionId?{sharedDivisionId:id(o.sharedDivisionId)}:{}),...(o.memberIds?{memberIds:list(o.memberIds)}:{})};
    case 'studio.division.update':keys(o,['type','projectId','divisionId','name','modules','context','contextRevision','archived']);if('archived' in o&&typeof o.archived!=='boolean')fail('Invalid archive flag.');return {type,projectId:project(),divisionId:division(),...('name' in o?{name:str(o.name,80)}:{}),...('modules' in o?{modules:list(o.modules)}:{}),...('context' in o?{context:str(o.context,24000,true)}:{}),...('contextRevision' in o?{contextRevision:integer(o.contextRevision)}:{}),...('archived' in o?{archived:o.archived as boolean}:{})};
    case 'studio.initiative.save':{keys(o,['type','projectId','initiative']);const v=object(o.initiative);keys(v,['id','title','description','divisionIds','status','startDate','dueDate','context','version']);if(v.status&&!['Planned','Active','Completed','Archived'].includes(String(v.status)))fail('Invalid initiative status.');return {type,projectId:project(),initiative:{...(v.id?{id:id(v.id),version:integer(v.version)}:{}),title:str(v.title,160),divisionIds:list(v.divisionIds),description:str(v.description??'',8000,true),context:str(v.context??'',16000,true),status:(v.status??'Planned') as 'Planned',startDate:str(v.startDate??'',10,true),dueDate:str(v.dueDate??'',10,true)}};}
    case 'studio.record':keys(o,['type','projectId','divisionId','mutation']);return {type,projectId:project(),divisionId:division(),mutation:parseMutation(o.mutation)};
    case 'studio.proposal':keys(o,['type','projectId','divisionId','agentId','sourceMessageId','summary','changes']);if(!Array.isArray(o.changes)||!o.changes.length||o.changes.length>20)fail('Proposals need 1–20 changes.');return {type,projectId:project(),divisionId:division(),agentId:id(o.agentId),...(o.sourceMessageId?{sourceMessageId:id(o.sourceMessageId)}:{}),summary:str(o.summary,4000),changes:(o.changes as unknown[]).map(parseMutation)};
    case 'studio.proposal.resolve':keys(o,['type','proposalId','decision']);if(!['approve','reject'].includes(String(o.decision)))fail('Invalid decision.');return {type,proposalId:id(o.proposalId),decision:o.decision as 'approve'|'reject'};
    case 'studio.result.save':keys(o,['type','projectId','divisionId','resultId','expectedVersion','title','content','initiativeId','sourceMessageId','sourceTaskId','sourceRecordId']);return {type,projectId:project(),divisionId:division(),title:str(o.title,160),content:str(o.content,60000),...(o.resultId?{resultId:id(o.resultId),expectedVersion:integer(o.expectedVersion)}:{}),...(o.initiativeId?{initiativeId:id(o.initiativeId)}:{}),...(o.sourceMessageId?{sourceMessageId:id(o.sourceMessageId)}:{}),...(o.sourceTaskId?{sourceTaskId:id(o.sourceTaskId)}:{}),...(o.sourceRecordId?{sourceRecordId:id(o.sourceRecordId)}:{})};
    case 'studio.result.status':keys(o,['type','resultId','version','status','archived']);if(!['Draft','In review','Owner approved'].includes(String(o.status))||('archived' in o&&typeof o.archived!=='boolean'))fail('Invalid result status.');return {type,resultId:id(o.resultId),version:integer(o.version),status:o.status as Deliverable['status'],...('archived' in o?{archived:o.archived as boolean}:{})};
    case 'studio.task.link':keys(o,['type','taskId','divisionId','initiativeId']);return {type,taskId:id(o.taskId),divisionId:division(),...('initiativeId' in o?{initiativeId:o.initiativeId===''?'':id(o.initiativeId)}:{})};
    default:return fail('Unknown studio command.');
  }
}

export function applyStudioCommand(state: State, command: StudioAction): void {
  state.studio=studioFor(state);const s=state.studio,now=new Date().toISOString();
  const requireProject=(projectId:string)=>{const p=state.projects.find(p=>p.id===projectId);if(!p)fail('Project not found.');return p!;};
  const requireDivision=(projectId:string,divisionId:string,allowArchived=false)=>{requireProject(projectId);const d=s.divisions.find(d=>d.id===divisionId);if(!d||(!allowArchived&&d.archived)||!s.bindings.some(b=>b.projectId===projectId&&b.divisionId===divisionId))fail('Division not available in this project.');return d!;};
  const requireInitiative=(projectId:string,divisionId:string,initiativeId?:string)=>{if(initiativeId&&!s.initiatives.some(i=>i.id===initiativeId&&i.projectId===projectId&&i.divisionIds.includes(divisionId)&&i.status!=='Archived'))fail('Initiative not available in this division.');};
  const applyRecord=(projectId:string,divisionId:string,m:RecordMutation)=>{
    const d=requireDivision(projectId,divisionId);if(settingsFor(state,projectId).dataMode==='documents')fail('This project uses documents rather than business records.');if(!d.modules.includes(m.kind))fail('Enable this module before writing records.');
    const spec=STUDIO_MODULES.find(v=>v.id===m.kind)!;
    const old=m.recordId?s.records.find(r=>r.id===m.recordId&&r.projectId===projectId&&r.divisionId===divisionId&&r.kind===m.kind):undefined;
    if(m.operation!=='create'&&(!old||old.version!==m.expectedVersion))fail('Record version changed. Refresh and propose again.');
    if(m.operation==='archive'||m.operation==='restore'){old!.archived=m.operation==='archive';old!.version++;old!.updatedAt=now;return;}
    if(old?.archived)fail('Restore this record before editing.');
    const r:BusinessRecord=old??{id:randomUUID(),projectId,divisionId,kind:m.kind,title:'',status:spec.statuses[0],fields:{},taskIds:[],resultIds:[],archived:false,version:0,createdAt:now,updatedAt:now};
    r.title=m.title??r.title;r.status=m.status??r.status;r.fields={...r.fields,...m.fields};
    r.initiativeId=m.initiativeId===undefined?r.initiativeId:m.initiativeId||undefined;
    r.taskIds=m.taskIds??r.taskIds;r.resultIds=m.resultIds??r.resultIds;
    if(!r.title.trim())fail('Record title is required.');
    requireInitiative(projectId,divisionId,r.initiativeId);
    if(r.taskIds.some(taskId=>!state.tasks.some(t=>t.id===taskId&&t.project===projectId)))fail('Linked task is outside this project.');
    if(r.resultIds.some(resultId=>!s.results.some(v=>v.id===resultId&&v.projectId===projectId)))fail('Linked result is outside this project.');
    for(const f of spec.fields)if(f.required&&(r.fields[f.key]===undefined||r.fields[f.key]===''))fail(f.label+' is required.');
    if(r.kind==='invoices'){
      let items:unknown;try{items=JSON.parse(String(r.fields.items));}catch{fail('Provide valid line items JSON.');}
      if(!Array.isArray(items)||!items.length||items.length>100)fail('Invoices require 1–100 line items.');
      let subtotal=0;
      for(const item of items as unknown[]){const v=object(item);keys(v,['description','quantity','unitAmount']);str(v.description,300);if(typeof v.quantity!=='number'||v.quantity<=0||v.quantity>1e6||!Number.isSafeInteger(v.unitAmount)||(v.unitAmount as number)<0)fail('Invalid invoice line item.');subtotal+=Math.round(v.quantity*(v.unitAmount as number));}
      const total=subtotal+Number(r.fields.tax??0)-Number(r.fields.discount??0);if(!Number.isSafeInteger(total)||total<0||total>1e13)fail('Invalid invoice total.');r.fields.subtotal=subtotal;r.fields.total=total;
      if(r.status==='Paid'&&!r.fields.paidDate)fail('Record the payment date before marking Paid.');
      if(s.records.some(v=>v.id!==r.id&&v.projectId===projectId&&v.kind==='invoices'&&!v.archived&&v.fields.number===r.fields.number))fail('Invoice number already exists.');
    }
    if(r.kind==='budgets'&&String(r.fields.startDate)>String(r.fields.endDate))fail('Budget dates are out of order.');
    r.version++;r.updatedAt=now;if(!old)s.records.push(r);
  };
  switch(command.type){
    case 'studio.settings':{
      if(command.projectId)requireProject(command.projectId);
      const affected=command.projectId?[command.projectId]:state.projects.map(p=>p.id).filter(p=>!s.projectSettings[p]?.currency);
      if(command.settings.currency&&affected.some(p=>settingsFor(state,p).currency!==command.settings.currency&&s.records.some(r=>r.projectId===p&&['invoices','expenses','budgets','proposals','prospects','campaigns'].includes(r.kind))))fail('Currency is locked once monetary records exist; use a separate project for another currency.');
      if(command.projectId)s.projectSettings[command.projectId]={...s.projectSettings[command.projectId],...command.settings};else s.settings={...s.settings,...command.settings};break;
    }
    case 'studio.division.create':{
      requireProject(command.projectId);const template=DIVISION_TEMPLATES.find(t=>t.id===command.template)!;
      const shared=command.sharedDivisionId?s.divisions.find(d=>d.id===command.sharedDivisionId&&d.scope==='workspace'&&!d.archived):undefined;
      if(command.sharedDivisionId&&!shared)fail('Shared division not found.');
      const name=command.name??shared?.name??template.name;
      if(state.rooms?.some(r=>r.projectId===command.projectId&&r.name.toLowerCase()===name.toLowerCase()))fail('A division with this name already exists.');
      if(shared&&s.bindings.some(b=>b.projectId===command.projectId&&b.divisionId===shared.id))fail('Division already linked.');
      const memberIds=command.memberIds??[];if(memberIds.some(a=>!state.agents.some(v=>v.id===a)))fail('Unknown agent.');
      const scope=settingsFor(state,command.projectId).divisionScope;
      const d:Division=shared??{id:randomUUID(),template:template.id,name,scope,...(scope==='project'?{projectId:command.projectId}:{}),modules:[...template.modules],context:template.id==='custom'?'':template.purpose+'\nUse verified project information. Produce the requested business deliverables and record unknown facts as unknown. Local statuses do not send, publish, pay, sign, or deploy anything.',contextRevision:1,archived:false};
      if(!shared)s.divisions.push(d);
      const room={id:randomUUID(),projectId:command.projectId,name,purpose:template.purpose,members:memberIds.map(agentId=>({agentId})),coordinatorId:memberIds.find(id=>state.agents.find(a=>a.id===id)?.role==='orchestrator')??null,reviewerId:memberIds.find(id=>state.agents.find(a=>a.id===id)?.role==='reviewer')??null,archived:false};
      state.rooms??=[];state.rooms.push(room);s.bindings.push({projectId:command.projectId,divisionId:d.id,roomId:room.id});break;
    }
    case 'studio.division.update':{
      const d=requireDivision(command.projectId,command.divisionId,true);
      if(command.modules){const allowed=[...STUDIO_MODULES.map(m=>m.id),'repositories','issues','roadmap','brand','reports'];if(command.modules.some(m=>!allowed.includes(m)))fail('Unknown module.');d.modules=command.modules;}
      if(command.context!==undefined){if(command.contextRevision===undefined||command.contextRevision!==d.contextRevision)fail('Division context changed. Reload the latest revision before saving.');d.context=command.context;d.contextRevision++;}
      const bindings=s.bindings.filter(b=>b.divisionId===d.id);
      if(command.name!==undefined){if(bindings.some(b=>state.rooms?.some(r=>r.projectId===b.projectId&&r.id!==b.roomId&&r.name.toLowerCase()===command.name!.toLowerCase())))fail('Division name already exists.');d.name=command.name;}
      if(command.archived!==undefined){if(command.archived&&bindings.some(b=>b.roomId===generalRoomId(b.projectId)))fail('General must remain available.');d.archived=command.archived;}
      for(const b of bindings){const room=state.rooms?.find(r=>r.id===b.roomId);if(room){room.name=d.name;room.archived=d.archived;}}break;
    }
    case 'studio.initiative.save':{
      requireProject(command.projectId);const v=command.initiative;if(!v.divisionIds.length)fail('Select at least one division.');v.divisionIds.forEach(d=>requireDivision(command.projectId,d));
      const old=v.id?s.initiatives.find(i=>i.id===v.id&&i.projectId===command.projectId):undefined;if(v.id&&(!old||v.version!==old.version))fail('Initiative version changed.');
      const next={id:old?.id??randomUUID(),projectId:command.projectId,title:v.title,divisionIds:v.divisionIds,description:v.description??'',status:v.status??'Planned',startDate:v.startDate??'',dueDate:v.dueDate??'',context:v.context??'',version:(old?.version??0)+1,createdAt:old?.createdAt??now,updatedAt:now};
      for(const date of [next.startDate,next.dueDate])if(date&&(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))))fail('Invalid initiative date.');if(next.startDate&&next.dueDate&&next.startDate>next.dueDate)fail('Initiative dates are out of order.');
      if(old && state.tasks.some(t=>t.project===command.projectId&&t.initiativeId===old.id&&!v.divisionIds.some(d=>s.bindings.some(b=>b.divisionId===d&&b.projectId===t.project&&b.roomId===(t.roomId??generalRoomId(t.project))))))fail('Move linked tasks before removing their division from an initiative.');
      if(old)Object.assign(old,next);else s.initiatives.push(next);break;
    }
    case 'studio.record':applyRecord(command.projectId,command.divisionId,command.mutation);break;
    case 'studio.proposal':{
      const d=requireDivision(command.projectId,command.divisionId),binding=s.bindings.find(b=>b.projectId===command.projectId&&b.divisionId===d.id)!;
      const room=state.rooms?.find(r=>r.id===binding.roomId);const agent=state.agents.find(a=>a.id===command.agentId&&a.active);
      if(!agent||!room?.members.some(m=>m.agentId===agent.id))fail('Proposal author is not an active division member.');
      const policy=settingsFor(state,command.projectId).writePolicy;if(policy==='manual')fail('Agent data proposals are disabled for this project.');
      const before=structuredClone(s.records);
      for(const change of command.changes)applyRecord(command.projectId,d.id,change);
      if(policy!=='direct-local')s.records=before;
      s.proposals.push({id:randomUUID(),projectId:command.projectId,divisionId:d.id,agentId:agent.id,sourceMessageId:command.sourceMessageId,summary:command.summary,changes:command.changes,state:policy==='direct-local'?'Approved':'Pending',createdAt:now,...(policy==='direct-local'?{resolvedAt:now}:{})});break;
    }
    case 'studio.proposal.resolve':{
      const p=s.proposals.find(p=>p.id===command.proposalId);if(!p)fail('Proposal not found.');if(p!.state!=='Pending')break;
      if(command.decision==='approve')for(const change of p!.changes)applyRecord(p!.projectId,p!.divisionId,change);
      p!.state=command.decision==='approve'?'Approved':'Rejected';p!.resolvedAt=now;break;
    }
    case 'studio.result.save':{
      requireDivision(command.projectId,command.divisionId);requireInitiative(command.projectId,command.divisionId,command.initiativeId);
      if(command.sourceTaskId&&!state.tasks.some(t=>t.id===command.sourceTaskId&&t.project===command.projectId))fail('Source task not in this project.');
      if(command.sourceRecordId&&!s.records.some(r=>r.id===command.sourceRecordId&&r.projectId===command.projectId))fail('Source record not in this project.');
      const old=command.resultId?s.results.find(r=>r.id===command.resultId&&r.projectId===command.projectId&&r.divisionId===command.divisionId):undefined;
      if(command.resultId&&(!old||old.versions.at(-1)?.version!==command.expectedVersion))fail('Result version changed.');
      const result:Deliverable=old??{id:randomUUID(),projectId:command.projectId,divisionId:command.divisionId,initiativeId:command.initiativeId,sourceTaskId:command.sourceTaskId,sourceMessageId:command.sourceMessageId,sourceRecordId:command.sourceRecordId,versions:[],status:'Draft',archived:false};
      result.versions.push({version:(result.versions.at(-1)?.version??0)+1,title:command.title,content:command.content,createdAt:now,author:'Owner'});result.status='Draft';delete result.approvedVersion;if(!old)s.results.push(result);break;
    }
    case 'studio.result.status':{const r=s.results.find(r=>r.id===command.resultId);if(!r||r.versions.at(-1)?.version!==command.version)fail('Result version changed.');r!.status=command.status;if(command.status==='Owner approved')r!.approvedVersion=command.version;else delete r!.approvedVersion;if(command.archived!==undefined)r!.archived=command.archived;break;}
    case 'studio.task.link':{const task=state.tasks.find(t=>t.id===command.taskId);if(!task)fail('Task not found.');requireDivision(task!.project,command.divisionId);requireInitiative(task!.project,command.divisionId,command.initiativeId);if(task!.status==='In progress'||task!.status==='Review'||task!.messages.some(m=>['queued','running','dispatching'].includes(m.delivery??'')))fail('Stop active work before changing task scope.');const target=s.bindings.find(b=>b.projectId===task!.project&&b.divisionId===command.divisionId)!;const room=state.rooms?.find(r=>r.id===target.roomId);const assigned=[task!.agentId,task!.automation?.developerAgentId,task!.automation?.reviewerAgentId].filter(Boolean);if(assigned.some(id=>!room?.members.some(m=>m.agentId===id)))fail('Assigned author and reviewer must be members of the target division.');task!.roomId=target.roomId;task!.initiativeId=command.initiativeId||undefined;break;}
  }
  state.activity.unshift({id:randomUUID(),title:'Division workspace updated',detail:command.type,time:now});
}
