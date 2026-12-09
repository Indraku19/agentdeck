import { useState } from 'react';
import type { AgentSkill, SkillImportSource } from '../../../../shared/types/skills.ts';
import type { WorkspaceCommand, FolderPickResult } from '../../../../shared/types/commands.ts';
import type { CommandResult } from '../../api/useWorkspace';
import { MAX_AGENT_SKILLS } from '../../../../shared/domain/skills.ts';

export function SkillPicker({ library, selected, onChange, onExecute, saving }: {
  library: AgentSkill[]; selected: string[]; onChange: (ids: string[]) => void;
  onExecute: (command: WorkspaceCommand) => Promise<CommandResult>; saving: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [importing, setImporting] = useState(false);
  const [kind, setKind] = useState<'local' | 'github'>('github');
  const [location, setLocation] = useState('');
  const [preview, setPreview] = useState<AgentSkill | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [inspected, setInspected] = useState<string | null>(null);
  const selectedSkills = library.filter(skill => selected.includes(skill.id));
  async function previewImport() {
    setError(''); setPreview(null); setBusy(true);
    try {
      const source: SkillImportSource = kind === 'local' ? { kind, path: location.trim() } : { kind, url: location.trim() };
      const response = await fetch('/api/skills/preview', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(source) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message ?? 'Could not preview this skill.');
      setPreview(body as AgentSkill);
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not preview this skill.'); }
    finally { setBusy(false); }
  }
  async function browse() {
    setBusy(true); setError('');
    try {
      const response = await fetch('/api/fs/pick-folder', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const body = await response.json() as FolderPickResult & { message?: string };
      if (!response.ok) throw new Error(body.message ?? 'Could not open the folder picker.');
      if ('path' in body && body.path) { setLocation(body.path); setPreview(null); }
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not choose a folder.'); }
    finally { setBusy(false); }
  }
  return <section className="agent-skills" aria-label="Agent skills">
    <div className="agent-skills-heading"><strong>Skills <span className="muted">(optional)</span></strong>
      <button type="button" className="button subtle sm" aria-expanded={open} aria-controls="agent-skill-library" onClick={() => setOpen(!open)}>{open ? 'Close library' : 'Add skills'}</button>
    </div>
    <p className="agent-identity-hint">Reusable guides the agent can use when the task calls for them.</p>
    {selectedSkills.length > 0 && <div className="agent-skill-chips">{selectedSkills.map(skill => <button type="button" key={skill.id} className="agent-skill-chip" aria-label={`Remove ${skill.name} from this agent`} disabled={saving} onClick={() => onChange(selected.filter(id => id !== skill.id))}>{skill.name}<span aria-hidden="true">×</span></button>)}</div>}
    {open && <div id="agent-skill-library" className="agent-skill-library">
      <label>Find a skill<input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search names and descriptions" /></label>
      <p className="agent-identity-hint">Choose up to {MAX_AGENT_SKILLS} skills. Adding a skill keeps the agent’s existing permissions.</p>
      <div className="agent-skill-options">{library.filter(skill => `${skill.name} ${skill.description}`.toLowerCase().includes(query.toLowerCase())).map(skill => <div key={skill.id} className="agent-skill-option">
        <label className="checkbox-label"><input type="checkbox" checked={selected.includes(skill.id)} disabled={saving || (!selected.includes(skill.id) && selected.length >= MAX_AGENT_SKILLS)} onChange={event => onChange(event.target.checked ? [...selected, skill.id] : selected.filter(id => id !== skill.id))} /><span><strong>{skill.name}</strong><small>{skill.description}</small><small>{skill.source.kind === 'builtin' ? 'Included with AgentDeck' : `${skill.source.kind === 'github' ? 'GitHub' : 'Local import'} · ${skill.version.slice(0, 8)}`}</small></span></label>
        <button type="button" className="button subtle sm" aria-expanded={inspected === skill.id} onClick={() => setInspected(inspected === skill.id ? null : skill.id)}>View skill<span className="sr-only"> {skill.name}</span></button>
        {inspected === skill.id && <div className="agent-skill-preview"><p className="agent-identity-hint">{skill.source.location}</p><pre>{skill.files.find(file => file.path === 'SKILL.md')?.content}</pre><p className="agent-identity-hint">Files: {skill.files.map(file => file.path).join(', ')}</p>{skill.source.kind !== 'builtin' && <button type="button" className="button subtle sm" disabled={saving || selected.includes(skill.id)} onClick={async () => { setError(''); const result = await onExecute({ type: 'skill.delete', skillId: skill.id }); if (!result.ok) return; }}>Remove from library</button>}</div>}
      </div>)}</div>
      <button type="button" className="button sm" aria-expanded={importing} onClick={() => { setImporting(!importing); setError(''); }}>Import skill</button>
      {importing && <div className="agent-skill-import">
        <label>Import from<select value={kind} disabled={busy} onChange={event => { setKind(event.target.value as typeof kind); setLocation(''); setPreview(null); }}><option value="github">Public GitHub repository</option><option value="local">Local skill folder</option></select></label>
        <label>{kind === 'github' ? 'GitHub skill URL' : 'Skill folder path'}<input value={location} disabled={busy} onChange={event => { setLocation(event.target.value); setPreview(null); }} placeholder={kind === 'github' ? 'https://github.com/owner/repo/tree/main/skills/name' : '/absolute/path/to/skill-folder'} /></label>
        {kind === 'local' && <button type="button" className="button sm" disabled={busy} onClick={() => void browse()}>Choose folder</button>}
        <p className="agent-identity-hint">Choose one folder containing SKILL.md and its supporting files. GitHub imports are pinned to a commit. Imported scripts do not run automatically.</p>
        <button type="button" className="button sm" disabled={busy || !location.trim()} onClick={() => void previewImport()}>{busy ? 'Reading skill…' : 'Preview import'}</button>
        {preview && <div className="agent-skill-preview" aria-label="Skill import preview"><strong>{preview.name}</strong><p>{preview.description}</p><p className="agent-identity-hint">Source: {preview.source.location}<br />Version: {preview.source.revision ?? preview.version}<br />License: {preview.license ?? 'Not specified'}{preview.compatibility && <><br />Requires: {preview.compatibility}</>}</p><p className="agent-identity-hint">{preview.files.length} files: {preview.files.map(file => file.path).join(', ')}</p><pre>{preview.files.find(file => file.path === 'SKILL.md')?.content}</pre>
          <button type="button" className="button primary sm" disabled={saving || busy || selected.length >= MAX_AGENT_SKILLS} onClick={async () => {
            setError('');
            if (!library.some(skill => skill.id === preview.id)) {
              const result = await onExecute({ type: 'skill.import', skill: preview });
              if (!result.ok) return;
            }
            onChange(selected.includes(preview.id) ? selected : [...selected, preview.id]);
            setPreview(null); setImporting(false); setLocation('');
          }}>Add to library and select</button>
        </div>}
      </div>}
      {error && <p className="dialog-alert" role="alert">{error}</p>}
    </div>}
  </section>;
}
