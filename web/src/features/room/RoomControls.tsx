import { useState } from 'react';
import type { Room, WorkspaceAgent } from '../../../../shared/types/workspace.ts';
import type { WorkspaceCommand } from '../../../../shared/types/commands.ts';
import type { CommandResult } from '../../api/useWorkspace';
import { Modal } from '../../components/common/ui';

export function RoomControls({ rooms, room, projectId, agents, saving, onSelect, onExecute }: {
  rooms: Room[]; room?: Room; projectId: string; agents: WorkspaceAgent[]; saving: boolean;
  onSelect: (id: string) => void; onExecute: (action: WorkspaceCommand) => Promise<CommandResult>;
}) {
  const [editing, setEditing] = useState<'new' | 'edit' | null>(null);
  const [name, setName] = useState('');
  const [purpose, setPurpose] = useState('');
  const [members, setMembers] = useState<string[]>([]);
  const [coordinator, setCoordinator] = useState('');
  const [reviewer, setReviewer] = useState('');
  const [error, setError] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const open = (mode: 'new' | 'edit') => {
    setEditing(mode); setError('');
    setName(mode === 'edit' ? room?.name ?? '' : '');
    setPurpose(mode === 'edit' ? room?.purpose ?? '' : '');
    setMembers(mode === 'edit' ? room?.members.map(m => m.agentId) ?? [] : []);
    setCoordinator(mode === 'edit' ? room?.coordinatorId ?? '' : '');
    setReviewer(mode === 'edit' ? room?.reviewerId ?? '' : '');
  };
  return <div className="room-controls">
    <label><span className="sr-only">Room</span><select aria-label="Room" value={room?.id ?? ''} onChange={e => onSelect(e.target.value)}>
      {rooms.filter(r => !r.archived).map(r => <option value={r.id} key={r.id}>{r.name}</option>)}
    </select></label>
    <button type="button" className="button subtle sm" onClick={() => open('new')}>New room</button>
    <button type="button" className="button subtle sm" disabled={!room} onClick={() => open('edit')}>Room settings</button>
    {rooms.some(r => r.archived) && <button type="button" className="button subtle sm" onClick={() => setShowArchived(!showArchived)}>Archived rooms</button>}
    {showArchived && rooms.filter(r => r.archived).map(r => <button key={r.id} className="button sm" disabled={saving} onClick={async () => {
      const res = await onExecute({ type: 'room.archive', projectId, roomId: r.id, archived: false });
      if (res.ok) { onSelect(r.id); setShowArchived(false); }
    }}>Restore {r.name}</button>)}
    <Modal open={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'Create room' : 'Room settings'}>
      <form className="dialog-form" onSubmit={async e => {
        e.preventDefault(); setError('');
        const values = { projectId, name, purpose, memberIds: members, coordinatorId: coordinator || null, reviewerId: reviewer || null };
        const res = await onExecute(editing === 'new' ? { type: 'room.create', ...values } : { type: 'room.update', roomId: room!.id, ...values });
        if (!res.ok) { setError(res.message); return; }
        if (editing === 'new') { const created = res.envelope.state.rooms?.find(r => r.projectId === projectId && r.name === name.trim()); if (created) onSelect(created.id); }
        setEditing(null);
      }}>
        {error && <p className="dialog-alert" role="alert">{error}</p>}
        {editing === 'new' && <label>Template<select aria-label="Template" defaultValue="Custom" onChange={e => {
          const template = e.target.value; setName(template === 'Custom' ? '' : template);
          setPurpose(({ Building: 'Build and verify the product.', Marketing: 'Plan and create marketing materials.', Sales: 'Research customers and prepare sales materials.', Design: 'Develop design briefs and specifications.' } as Record<string, string>)[template] ?? '');
        }}>{['Custom', 'Building', 'Marketing', 'Sales', 'Design'].map(t => <option key={t}>{t}</option>)}</select></label>}
        <label>Name<input autoFocus required maxLength={80} value={name} onChange={e => setName(e.target.value)} /></label>
        <label>Purpose<textarea required maxLength={1000} value={purpose} onChange={e => setPurpose(e.target.value)} /></label>
        <fieldset><legend>Members</legend><div className="room-member-options">{agents.map(a => <label className="checkbox-label" key={a.id}>
          <input type="checkbox" checked={members.includes(a.id)} onChange={e => {
            setMembers(e.target.checked ? [...members, a.id] : members.filter(id => id !== a.id));
            if (!e.target.checked) { if (coordinator === a.id) setCoordinator(''); if (reviewer === a.id) setReviewer(''); }
          }} />@{a.handle} · {a.jobRole ?? a.role}
        </label>)}</div></fieldset>
        <div className="form-grid">
          <label>Coordinator<select aria-label="Coordinator" value={coordinator} onChange={e => setCoordinator(e.target.value)}><option value="">Unassigned</option>{agents.filter(a => members.includes(a.id) && a.role === 'orchestrator').map(a => <option key={a.id} value={a.id}>@{a.handle}</option>)}</select></label>
          <label>Reviewer<select aria-label="Reviewer" value={reviewer} onChange={e => setReviewer(e.target.value)}><option value="">Unassigned</option>{agents.filter(a => members.includes(a.id) && a.role === 'reviewer').map(a => <option key={a.id} value={a.id}>@{a.handle}</option>)}</select></label>
        </div>
        <div className="dialog-actions">
          {editing === 'edit' && room && !room.id.startsWith('general-') && <button type="button" className="button danger" disabled={saving} onClick={async () => {
            const res = await onExecute({ type: 'room.archive', projectId, roomId: room.id, archived: true });
            if (res.ok) { onSelect(''); setEditing(null); } else setError(res.message);
          }}>Archive room</button>}
          <button type="button" className="button" onClick={() => setEditing(null)}>Cancel</button>
          <button type="submit" className="button primary" disabled={saving}>{saving ? 'Saving…' : 'Save room'}</button>
        </div>
      </form>
    </Modal>
  </div>;
}
