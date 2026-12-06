import type { State } from '../types/workspace.ts';
import type { StudioState, StudioSettings, Division, BusinessRecord, RecordFieldValue } from '../types/studio.ts';

export type FieldSpec = { key: string; label: string; type?: 'text' | 'textarea' | 'number' | 'money' | 'date' | 'email' | 'url'; required?: boolean };
export type ModuleSpec = { id: string; label: string; singular: string; statuses: string[]; fields: FieldSpec[] };
const field = (key: string, label: string, type: FieldSpec['type'] = 'text', required = false): FieldSpec => ({ key, label, type, required });
const dated = [field('owner', 'Owner'), field('dueDate', 'Due date', 'date'), field('notes', 'Notes', 'textarea')];
const contact = [field('organization', 'Organization'), field('contact', 'Contact name'), field('email', 'Email', 'email'), field('phone', 'Phone'), field('notes', 'Notes', 'textarea')];
const document = [field('content', 'Content', 'textarea', true), ...dated];
export const STUDIO_MODULES: ModuleSpec[] = [
  { id: 'goals', label: 'Goals', singular: 'Goal', statuses: ['Planned','Active','Achieved','Cancelled'], fields: [field('metric','Metric'),field('target','Target','number'),field('current','Current','number'),...dated] },
  { id: 'decisions', label: 'Decisions', singular: 'Decision', statuses: ['Proposed','Decided','Superseded'], fields: [field('rationale','Rationale','textarea',true),field('alternatives','Alternatives','textarea'),...dated] },
  { id: 'releases', label: 'Releases', singular: 'Release', statuses: ['Planned','Preparing','Released','Cancelled'], fields: [field('version','Release version','text',true),field('repository','Repository'),field('commit','Commit / receipt'),field('releaseDate','Release date','date'),field('notes','Release notes','textarea')] },
  { id: 'research', label: 'Research', singular: 'Research note', statuses: ['Draft','Researching','Reviewed','Archived'], fields: [field('question','Research question','textarea',true),field('findings','Findings','textarea'),field('source','Source URL','url'),...dated] },
  { id: 'specifications', label: 'Specifications', singular: 'Specification', statuses: ['Draft','In review','Approved','Superseded'], fields: document },
  { id: 'campaigns', label: 'Campaigns', singular: 'Campaign', statuses: ['Planned','Active','Completed','Cancelled'], fields: [field('audience','Audience','text',true),field('goal','Goal','textarea',true),field('channel','Channels'),field('budget','Budget','money'),field('startDate','Start date','date'),...dated] },
  { id: 'content', label: 'Content Calendar', singular: 'Content item', statuses: ['Idea','Draft','In review','Ready','Published','Cancelled'], fields: [field('channel','Channel','text',true),field('scheduledAt','Planned date','date'),field('publishedAt','Recorded publication date','date'),field('content','Copy / brief','textarea'),...dated] },
  { id: 'prospects', label: 'Prospects & Pipeline', singular: 'Prospect', statuses: ['New','Contacted','Qualified','Proposal','Won','Lost'], fields: [field('value','Potential value','money'),...contact] },
  { id: 'proposals', label: 'Proposals', singular: 'Proposal', statuses: ['Draft','Sent','Accepted','Rejected','Expired'], fields: [field('customer','Customer','text',true),field('amount','Amount','money'),field('validUntil','Valid until','date'),field('content','Proposal content','textarea'),...dated] },
  { id: 'tickets', label: 'Tickets', singular: 'Ticket', statuses: ['Open','In progress','Waiting','Resolved','Closed'], fields: [field('customer','Customer'),field('priority','Priority'),field('issue','Issue','textarea',true),field('resolution','Resolution','textarea'),...dated] },
  { id: 'knowledge', label: 'Knowledge Base', singular: 'Article', statuses: ['Draft','In review','Published','Superseded'], fields: document },
  { id: 'feedback', label: 'Feedback', singular: 'Feedback', statuses: ['New','Triaged','Planned','Addressed','Closed'], fields: [field('customer','Customer'),field('feedback','Feedback','textarea',true),...dated] },
  { id: 'sops', label: 'SOP', singular: 'Procedure', statuses: ['Draft','In review','Active','Superseded'], fields: document },
  { id: 'vendors', label: 'Vendors', singular: 'Vendor', statuses: ['Prospective','Active','Inactive'], fields: contact },
  { id: 'delivery', label: 'Delivery', singular: 'Delivery', statuses: ['Planned','In progress','Waiting','Completed','Cancelled'], fields: [field('customer','Customer'),field('reference','Order / service reference'),...dated] },
  { id: 'budgets', label: 'Budgets', singular: 'Budget', statuses: ['Draft','Active','Closed'], fields: [field('amount','Budget amount','money',true),field('category','Category','text',true),field('startDate','From','date',true),field('endDate','Until','date',true),field('notes','Notes','textarea')] },
  { id: 'invoices', label: 'Invoices', singular: 'Invoice', statuses: ['Draft','Issued','Paid','Void'], fields: [field('customer','Customer','text',true),field('number','Invoice number','text',true),field('items','Line items','textarea',true),field('tax','Tax amount','money'),field('discount','Discount amount','money'),field('dueDate','Due date','date'),field('paidDate','Payment recorded on','date'),field('notes','Notes','textarea')] },
  { id: 'expenses', label: 'Expenses', singular: 'Expense', statuses: ['Draft','Recorded','Void'], fields: [field('amount','Amount','money',true),field('category','Category','text',true),field('vendor','Vendor'),field('date','Recorded date','date',true),field('notes','Notes','textarea')] },
  { id: 'roles', label: 'Roles', singular: 'Role', statuses: ['Draft','Open','Filled','Closed'], fields: [field('responsibilities','Responsibilities','textarea',true),field('requirements','Requirements','textarea'),...dated] },
  { id: 'hiring', label: 'Hiring', singular: 'Candidate', statuses: ['Applied','Screening','Interview','Offer','Hired','Rejected'], fields: [field('role','Role','text',true),field('contact','Candidate name','text',true),field('email','Email','email'),...dated] },
  { id: 'onboarding', label: 'Onboarding', singular: 'Onboarding checklist', statuses: ['Planned','In progress','Completed','Cancelled'], fields: [field('person','Person / contractor','text',true),field('checklist','Checklist','textarea',true),...dated] },
  { id: 'contracts', label: 'Contracts', singular: 'Contract', statuses: ['Draft','In review','Signed','Expired','Terminated'], fields: [field('counterparty','Counterparty','text',true),field('startDate','Start date','date'),field('endDate','End date','date'),field('obligations','Obligations','textarea'),...dated] },
  { id: 'policies', label: 'Policies', singular: 'Policy', statuses: ['Draft','In review','Active','Superseded'], fields: document },
  { id: 'risks', label: 'Risk Register', singular: 'Risk', statuses: ['Identified','Assessing','Mitigating','Accepted','Closed'], fields: [field('likelihood','Likelihood'),field('impact','Impact'),field('mitigation','Mitigation','textarea',true),...dated] },
];
export const DIVISION_TEMPLATES = [
  { id:'leadership', name:'Leadership & Strategy', purpose:'Set company direction and record decisions.', modules:['goals','decisions'] },
  { id:'it', name:'IT & Engineering', purpose:'Build and maintain products, systems, and automation.', modules:['repositories','issues','releases'] },
  { id:'product', name:'Product & Design', purpose:'Understand customers and define the product.', modules:['research','roadmap','specifications'] },
  { id:'marketing', name:'Marketing', purpose:'Develop brand, campaigns, and useful content.', modules:['campaigns','content','brand'] },
  { id:'sales', name:'Sales', purpose:'Develop opportunities and prepare customer proposals.', modules:['prospects','proposals'] },
  { id:'support', name:'Customer Support', purpose:'Resolve customer issues and improve service.', modules:['tickets','knowledge','feedback'] },
  { id:'operations', name:'Operations', purpose:'Run repeatable processes and deliver customer work.', modules:['sops','vendors','delivery'] },
  { id:'finance', name:'Finance', purpose:'Track local budgets, invoices, and expenses.', modules:['budgets','invoices','expenses','reports'] },
  { id:'people', name:'People & HR', purpose:'Organize people, hiring, and onboarding.', modules:['roles','hiring','onboarding'] },
  { id:'legal', name:'Legal & Risk', purpose:'Maintain contracts, policies, and risk records.', modules:['contracts','policies','risks'] },
  { id:'custom', name:'Custom', purpose:'Coordinate work for this division.', modules:[] as string[] },
];
export const DEFAULT_STUDIO_SETTINGS: StudioSettings = { language:'en', theme:'dark', currency:'USD', timezone:'UTC', divisionScope:'project', writePolicy:'review-required', dataMode:'records', projectsView:'initiatives' };
export function emptyStudio(): StudioState { return { divisions:[], bindings:[], initiatives:[], records:[], proposals:[], results:[], settings:{...DEFAULT_STUDIO_SETTINGS}, projectSettings:{} }; }
export function studioFor(state: State): StudioState {
  const studio = structuredClone(state.studio ?? emptyStudio());
  studio.projectSettings=Object.fromEntries(Object.entries(studio.projectSettings).filter(([id])=>state.projects.some(p=>p.id===id)));
  studio.bindings=studio.bindings.filter(b=>state.projects.some(p=>p.id===b.projectId)&&state.rooms?.some(r=>r.id===b.roomId&&r.projectId===b.projectId));
  studio.divisions=studio.divisions.filter(d=>d.scope==='workspace'||studio.bindings.some(b=>b.divisionId===d.id));
  studio.initiatives=studio.initiatives.filter(i=>state.projects.some(p=>p.id===i.projectId));
  studio.records=studio.records.filter(r=>state.projects.some(p=>p.id===r.projectId));
  studio.results=studio.results.filter(r=>state.projects.some(p=>p.id===r.projectId));
  studio.proposals=studio.proposals.filter(r=>state.projects.some(p=>p.id===r.projectId));
  for (const room of state.rooms ?? []) {
    const existing=studio.bindings.find(b=>b.roomId===room.id);
    if(existing){const d=studio.divisions.find(d=>d.id===existing.divisionId);if(d?.scope==='project'){d.name=room.name;d.archived=room.archived;}continue;}
    const id='division-'+room.id;
    studio.divisions.push({id, template:'custom', name:room.name, scope:'project', projectId:room.projectId, modules:[], context:'',contextRevision:1,archived:room.archived});
    studio.bindings.push({projectId:room.projectId,divisionId:id,roomId:room.id});
  }
  return studio;
}
export function settingsFor(state: State, projectId?: string): StudioSettings { const studio=state.studio; return {...DEFAULT_STUDIO_SETTINGS,...studio?.settings,...(projectId?studio?.projectSettings[projectId]:{})}; }
export function divisionsFor(state: State, projectId: string): Division[] { const s=studioFor(state); return s.bindings.filter(b=>b.projectId===projectId).map(b=>s.divisions.find(d=>d.id===b.divisionId)!).filter(Boolean); }
export function moneyScale(currency: string): number { return 10 ** (new Intl.NumberFormat('en',{style:'currency',currency}).resolvedOptions().maximumFractionDigits ?? 2); }
export function formatMoney(amount: number, currency: string, language='en'): string { return new Intl.NumberFormat(language,{style:'currency',currency}).format(amount/moneyScale(currency)); }
export function reportTotals(records: BusinessRecord[]) {
  const live=records.filter(r=>!r.archived);
  const income=live.filter(r=>r.kind==='invoices'&&r.status==='Paid').reduce((n,r)=>n+Number(r.fields.total??0),0);
  const expenses=live.filter(r=>r.kind==='expenses'&&r.status==='Recorded').reduce((n,r)=>n+Number(r.fields.amount??0),0);
  const outstanding=live.filter(r=>r.kind==='invoices'&&r.status==='Issued').reduce((n,r)=>n+Number(r.fields.total??0),0);
  return {income,expenses,outstanding,net:income-expenses};
}
export function contextLayers(state: State, projectId: string, roomId?: string, initiativeId?: string): Array<{scope:string;revision:number;content:string}> {
  const studio=studioFor(state), binding=studio.bindings.find(b=>b.projectId===projectId&&b.roomId===roomId);
  const division=studio.divisions.find(d=>d.id===binding?.divisionId);
  const initiative=studio.initiatives.find(i=>i.id===initiativeId&&i.projectId===projectId&&i.divisionIds.includes(division?.id??''));
  return [...(division?.context?[{scope:'Division: '+division.name,revision:division.contextRevision,content:division.context}]:[]),...(initiative?.context?[{scope:'Initiative: '+initiative.title,revision:initiative.version,content:initiative.context}]:[])];
}
export function validFieldValue(value: unknown): value is RecordFieldValue { return typeof value==='string'||typeof value==='boolean'||(typeof value==='number'&&Number.isFinite(value)); }
