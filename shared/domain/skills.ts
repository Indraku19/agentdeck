import { isSensitivePath } from "./sensitive-paths.ts";
import type { AgentSkill, SkillFile } from '../types/skills.ts';
import type { State, WorkspaceAgent } from '../types/workspace.ts';

export const MAX_SKILL_FILES = 40;
export const MAX_SKILL_BYTES = 128 * 1024;
export const MAX_AGENT_SKILLS = 8;
export function safeSkillPath(path: string): boolean {
  return path.length > 0 && path.length <= 240 && !isSensitivePath(path) &&
    !/(?:^|\/)[^/]*token[^/]*\.(?:json|ya?ml|txt|ini|conf|toml)$/i.test(path) && path.split('/').every(part =>
    /^[a-zA-Z0-9][a-zA-Z0-9_. -]*$/.test(part) && !part.startsWith('.') &&
    !/^(?:node_modules|profiles|secrets|credentials|auth\.json|config\.json|id_rsa|id_ed25519)$/i.test(part) && !/^\.env/i.test(part));
}

export function skillMetadata(markdown: string): Pick<AgentSkill, 'name' | 'description' | 'license' | 'compatibility'> {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(markdown);
  if (!match) throw new Error('SKILL.md needs YAML frontmatter with a name and description.');
  const lines = match[1].split(/\r?\n/);
  const values: Record<string, string> = {};
  for (let index = 0; index < lines.length; index++) {
    const entry = /^(name|description|license|compatibility):\s*(.*?)\s*$/.exec(lines[index]);
    if (!entry) continue;
    if (entry[1] in values) throw new Error(`Duplicate ${entry[1]} in SKILL.md.`);
    let value = entry[2];
    if (/^[>|][-+]?\s*$/.test(value)) {
      const parts: string[] = [];
      while (index + 1 < lines.length && (/^\s/.test(lines[index + 1]) || !lines[index + 1])) parts.push(lines[++index].trim());
      value = parts.join(value.startsWith('>') ? ' ' : '\n').trim();
    } else if (value.startsWith('"')) {
      try { value = JSON.parse(value); } catch { throw new Error(`Invalid quoted ${entry[1]} in SKILL.md.`); }
    } else if (value.startsWith("'")) {
      if (!value.endsWith("'")) throw new Error(`Invalid quoted ${entry[1]} in SKILL.md.`);
      value = value.slice(1, -1).replace(/''/g, "'");
    } else value = value.replace(/\s+#.*$/, '').trim();
    values[entry[1]] = value;
  }
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(values.name ?? '') || values.name.length > 64) throw new Error('Skill names use up to 64 lowercase letters, digits, and single hyphens.');
  if (!values.description?.trim() || values.description.length > 1024) throw new Error('A skill needs a description of up to 1,024 characters.');
  if ((values.license?.length ?? 0) > 200 || (values.compatibility?.length ?? 0) > 500) throw new Error('Skill license or compatibility text is too long.');
  return { name: values.name, description: values.description, ...(values.license ? { license: values.license } : {}), ...(values.compatibility ? { compatibility: values.compatibility } : {}) };
}

export function isSkill(value: unknown): value is AgentSkill {
  if (!value || typeof value !== 'object') return false;
  const skill = value as AgentSkill;
  if (typeof skill.id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,95}$/.test(skill.id) ||
      typeof skill.version !== 'string' || !/^[a-f0-9]{64}$/.test(skill.version) ||
      !skill.source || !['builtin', 'local', 'github'].includes(skill.source.kind) ||
      typeof skill.source.location !== 'string' || skill.source.location.length > 1000 ||
      (skill.source.revision !== undefined && !/^[a-f0-9]{40}$/.test(skill.source.revision)) ||
      !Array.isArray(skill.files) || !skill.files.length || skill.files.length > MAX_SKILL_FILES ||
      new TextEncoder().encode(JSON.stringify(skill.files)).byteLength > MAX_SKILL_BYTES ||
      !skill.files.every(file => file && typeof file.path === 'string' && safeSkillPath(file.path) &&
        typeof file.content === 'string' && ['utf8', 'base64'].includes(file.encoding) &&
        (file.encoding === 'utf8' ? new TextEncoder().encode(file.content).byteLength : file.content.length / 4 * 3 - (file.content.endsWith('==') ? 2 : file.content.endsWith('=') ? 1 : 0)) <= 64 * 1024 &&
        (file.encoding !== 'base64' || /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(file.content))) ||
      new Set(skill.files.map(file => file.path.toLowerCase())).size !== skill.files.length) return false;
  const entry = skill.files.find(file => file.path === 'SKILL.md' && file.encoding === 'utf8');
  if (!entry) return false;
  try {
    const metadata = skillMetadata(entry.content);
    return metadata.name === skill.name && metadata.description === skill.description && metadata.license === skill.license && metadata.compatibility === skill.compatibility;
  } catch { return false; }
}

function builtin(name: string, description: string, instructions: string): AgentSkill {
  const files: SkillFile[] = [{ path: 'SKILL.md', encoding: 'utf8', content: `---\nname: ${name}\ndescription: ${description}\nlicense: GPL-3.0-only\n---\n\n${instructions}\n` }];
  // Built-in versions are fixed release identifiers; imported versions use a content digest.
  return { id: `builtin-${name}`, name, description, license: 'GPL-3.0-only', version: '0'.repeat(63) + '1', source: { kind: 'builtin', location: 'AgentDeck' }, files };
}
export const builtinSkills: AgentSkill[] = [
  builtin('copywriting', 'Use when drafting product messages, headlines, campaigns, and calls to action.', 'Identify the audience, desired action, product facts, and channel. Draft clear, specific copy in the requested language. Support claims with supplied evidence. Provide a headline, supporting text, and a concrete next action. Check consistency with the project voice and flag missing facts.'),
  builtin('ux-writing', 'Use when writing interface labels, onboarding, empty states, and recovery messages.', 'Start with the user goal and the actual action available. Use consistent terms and sentence case. Name buttons with an action and its object. Explain what happened and the next useful step. Distinguish saved drafts, approved work, and published results. Preserve permission and review requirements.'),
  builtin('research-synthesis', 'Use when turning research notes and supplied sources into findings and recommendations.', 'Define the research question. Group evidence into themes and distinguish observations from assumptions. Link each finding to its source. Report uncertainty and missing evidence. Recommend specific next steps. Do not invent interviews, statistics, or citations.'),
  builtin('quality-review', 'Use when checking a deliverable against its brief, completion requirements, and evidence.', 'Read the current brief and completion requirements. Inspect the exact deliverable and recorded checks. Report actionable findings with location, impact, and suggested correction. Distinguish confirmed defects from questions. A skill does not grant reviewer authority; follow the assigned role and independent review rules.'),
];
export function skillLibrary(state: Pick<State, 'skills'>): AgentSkill[] { return [...builtinSkills, ...(state.skills ?? [])]; }
export function assignedSkills(state: Pick<State, 'skills'>, agent?: Pick<WorkspaceAgent, 'skillIds'>): AgentSkill[] {
  return (agent?.skillIds ?? []).map(id => {
    const skill = skillLibrary(state).find(skill => skill.id === id);
    if (!skill) throw new Error('An assigned skill is missing. Restore it before running this agent.');
    return skill;
  });
}

/** Legacy focus stays intact until the user edits unified instructions. */
export function agentFocus(agent: Pick<WorkspaceAgent, 'specialty' | 'skillIds' | 'name'>, library: AgentSkill[] = []): string {
  return agent.specialty || library.filter(skill => agent.skillIds?.includes(skill.id)).map(skill => skill.name).join(', ') || agent.name;
}
