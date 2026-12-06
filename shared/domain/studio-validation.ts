import type { State } from '../types/workspace.ts';
import type { StudioState } from '../types/studio.ts';
import { DIVISION_TEMPLATES, STUDIO_MODULES, validFieldValue } from './studio.ts';

export function isStudioState(value:unknown,state:State):value is StudioState {
 if(!value||typeof value!=='object'||!Array.isArray(state.projects)||!Array.isArray(state.rooms))return false;
 const s=value as StudioState;
 if(![s.divisions,s.bindings,s.initiatives,s.records,s.results,s.proposals].every(Array.isArray)||!s.settings||!s.projectSettings)return false;
 const settings=s.settings;
 if(!['en','id'].includes(settings.language)||!['dark','light','system'].includes(settings.theme)||!['project','workspace'].includes(settings.divisionScope)||!['review-required','direct-local','manual'].includes(settings.writePolicy)||!['records','documents'].includes(settings.dataMode)||!['initiatives','parent'].includes(settings.projectsView)||typeof settings.currency!=='string'||typeof settings.timezone!=='string')return false;
 const unique=(values:string[])=>new Set(values).size===values.length;
 const identity=(v:unknown):v is string=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,120}$/.test(v);
 const project=(id:string)=>state.projects.some(p=>p.id===id);
 if(!s.divisions.every(d=>d&&identity(d.id)&&DIVISION_TEMPLATES.some(t=>t.id===d.template)&&typeof d.name==='string'&&typeof d.context==='string'&&Number.isSafeInteger(d.contextRevision)&&d.contextRevision>0&&typeof d.archived==='boolean'&&['project','workspace'].includes(d.scope)&&(d.scope==='workspace'||Boolean(d.projectId&&project(d.projectId)))&&Array.isArray(d.modules)&&d.modules.every(m=>[...STUDIO_MODULES.map(v=>v.id),'repositories','issues','roadmap','brand','reports'].includes(m)))||!unique(s.divisions.map(d=>d.id)))return false;
 if(!s.bindings.every(b=>b&&project(b.projectId)&&s.divisions.some(d=>d.id===b.divisionId&&(d.scope==='workspace'||d.projectId===b.projectId))&&state.rooms?.some(r=>r.id===b.roomId&&r.projectId===b.projectId))||!unique(s.bindings.map(b=>b.projectId+':'+b.divisionId))||!unique(s.bindings.map(b=>b.roomId)))return false;
 const scoped=(projectId:string,divisionId:string)=>s.bindings.some(b=>b.projectId===projectId&&b.divisionId===divisionId);
 if(!s.initiatives.every(i=>i&&identity(i.id)&&project(i.projectId)&&typeof i.title==='string'&&typeof i.description==='string'&&typeof i.context==='string'&&['Planned','Active','Completed','Archived'].includes(i.status)&&Number.isSafeInteger(i.version)&&i.version>0&&Array.isArray(i.divisionIds)&&i.divisionIds.every(id=>scoped(i.projectId,id)))||!unique(s.initiatives.map(i=>i.id)))return false;
 if(!s.records.every(r=>r&&identity(r.id)&&scoped(r.projectId,r.divisionId)&&typeof r.title==='string'&&Number.isSafeInteger(r.version)&&r.version>0&&typeof r.archived==='boolean'&&STUDIO_MODULES.some(m=>m.id===r.kind&&m.statuses.includes(r.status))&&r.fields&&typeof r.fields==='object'&&!Array.isArray(r.fields)&&Object.values(r.fields).every(validFieldValue)&&Array.isArray(r.taskIds)&&Array.isArray(r.resultIds))||!unique(s.records.map(r=>r.id)))return false;
 if(!s.results.every(r=>r&&identity(r.id)&&scoped(r.projectId,r.divisionId)&&typeof r.archived==='boolean'&&['Draft','In review','Owner approved'].includes(r.status)&&Array.isArray(r.versions)&&r.versions.length>0&&r.versions.every((v,index)=>v&&v.version===index+1&&typeof v.title==='string'&&typeof v.content==='string'&&typeof v.createdAt==='string'&&typeof v.author==='string'))||!unique(s.results.map(r=>r.id)))return false;
 if(!s.proposals.every(p=>p&&identity(p.id)&&scoped(p.projectId,p.divisionId)&&identity(p.agentId)&&['Pending','Approved','Rejected'].includes(p.state)&&typeof p.summary==='string'&&Array.isArray(p.changes)&&p.changes.length>0&&p.changes.every(c=>c&&['create','update','archive','restore'].includes(c.operation)&&STUDIO_MODULES.some(m=>m.id===c.kind)))||!unique(s.proposals.map(p=>p.id)))return false;
 return true;
}
