export type SkillFile = { path: string; content: string; encoding: 'utf8' | 'base64' };
export type AgentSkill = {
  id: string;
  name: string;
  description: string;
  license?: string;
  compatibility?: string;
  version: string;
  source: { kind: 'builtin' | 'local' | 'github'; location: string; revision?: string };
  files: SkillFile[];
};
export type SkillImportSource = { kind: 'local'; path: string } | { kind: 'github'; url: string };
