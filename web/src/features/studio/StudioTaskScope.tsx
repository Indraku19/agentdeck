import { useState } from 'react';
import type { State, Task } from '../../../../shared/types/workspace.ts';
import type { WorkspaceCommand } from '../../../../shared/types/commands.ts';
import { studioFor } from '../../../../shared/domain/studio.ts';
import type { CommandResult } from '../../api/useWorkspace';

export function StudioTaskScope({state,task,saving,execute}:{state:State;task:Task;saving:boolean;execute:(command:WorkspaceCommand)=>Promise<CommandResult>}){
 const s=studioFor(state),binding=s.bindings.find(b=>b.projectId===task.project&&b.roomId===(task.roomId??`general-${task.project}`));
 const [divisionId,setDivision]=useState(binding?.divisionId??''),[initiativeId,setInitiative]=useState(task.initiativeId??''),[error,setError]=useState('');
 const locked=saving||['In progress','Review'].includes(task.status)||task.messages.some(m=>['queued','running','dispatching'].includes(m.delivery??''));
 return <form className="studio-task-scope" onSubmit={async e=>{e.preventDefault();const res=await execute({type:'studio.task.link',taskId:task.id,divisionId,initiativeId});setError(res.ok?'Scope saved.':res.message);}}><label>Division<select value={divisionId} disabled={locked} onChange={e=>{setDivision(e.target.value);setInitiative('');}}>{s.bindings.filter(b=>b.projectId===task.project).map(b=>s.divisions.find(d=>d.id===b.divisionId)!).filter(d=>d&&!d.archived).map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label><label>Initiative<select disabled={locked} value={initiativeId} onChange={e=>setInitiative(e.target.value)}><option value="">None</option>{s.initiatives.filter(i=>i.projectId===task.project&&i.divisionIds.includes(divisionId)&&i.status!=='Archived').map(i=><option value={i.id} key={i.id}>{i.title}</option>)}</select></label><button className="button sm" type="submit" disabled={locked||!divisionId}>Save scope</button>{error&&<p role="status" className="studio-caption">{error}</p>}</form>;
}
