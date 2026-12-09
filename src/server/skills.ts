import { createHash } from 'node:crypto';
import { isUtf8 } from 'node:buffer';
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { isSkill, MAX_SKILL_BYTES, MAX_SKILL_FILES, safeSkillPath, skillMetadata } from '../../shared/domain/skills.ts';
import type { AgentSkill, SkillFile, SkillImportSource } from '../../shared/types/skills.ts';
import { DeckError } from '../core/errors.ts';
import { redactSecrets } from './validation.ts';

export function skillDigest(files: SkillFile[]): string {
  return createHash('sha256').update(JSON.stringify([...files].sort((a, b) => a.path.localeCompare(b.path)))).digest('hex');
}
export function parseSkill(value: unknown): AgentSkill {
  if (!isSkill(value) || Buffer.byteLength(JSON.stringify(value)) > MAX_SKILL_BYTES + 4096) throw new DeckError('INVALID_SKILL', 'This skill package is invalid or exceeds the 128 KiB package limit.');
  const skill = value as AgentSkill;
  if (skill.source.kind === 'builtin' || skill.version !== skillDigest(skill.files) || skill.id !== `${skill.name}-${skill.version.slice(0, 16)}`) {
    throw new DeckError('INVALID_SKILL', 'The skill content does not match its version. Preview the package again.');
  }
  if (skill.source.kind === 'github' && (!skill.source.revision || !/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+(?:\/|$)/.test(skill.source.location))) throw new DeckError('INVALID_SKILL', 'A GitHub skill must include its source and pinned commit.');
  const allowed = ['id','name','description','license','compatibility','version','source','files'];
  if (Object.keys(skill).some(key => !allowed.includes(key)) || Object.keys(skill.source).some(key => !['kind','location','revision'].includes(key)) || skill.files.some(file => Object.keys(file).some(key => !['path','content','encoding'].includes(key)))) throw new DeckError('INVALID_SKILL', 'The skill package contains unknown fields.');
  return structuredClone(skill);
}
function packageSkill(files: SkillFile[], source: AgentSkill['source']): AgentSkill {
  const entry = files.find(file => file.path === 'SKILL.md' && file.encoding === 'utf8');
  if (!entry) throw new DeckError('INVALID_SKILL', 'Choose a skill folder containing a text SKILL.md file.');
  let metadata;
  try { metadata = skillMetadata(entry.content); } catch (error) { throw new DeckError('INVALID_SKILL', (error as Error).message); }
  const version = skillDigest(files);
  return parseSkill({ ...metadata, id: `${metadata.name}-${version.slice(0, 16)}`, version, source, files });
}
function skillFile(path: string, bytes: Buffer): SkillFile {
  if (!safeSkillPath(path)) throw new DeckError('INVALID_SKILL', 'The skill contains a private or unsafe file path.');
  if (bytes.length > 64 * 1024) throw new DeckError('INVALID_SKILL', 'Each skill file must be at most 64 KiB.');
  return isUtf8(bytes) && !bytes.includes(0)
    ? { path, encoding: 'utf8', content: redactSecrets(bytes.toString('utf8')) }
    : { path, encoding: 'base64', content: bytes.toString('base64') };
}
function addFile(files: SkillFile[], file: SkillFile) {
  files.push(file);
  if (files.length > MAX_SKILL_FILES || Buffer.byteLength(JSON.stringify(files)) > MAX_SKILL_BYTES) throw new DeckError('INVALID_SKILL', 'A skill can contain up to 40 files and 128 KiB of packaged content.');
}
function inside(root: string, path: string) { const rel = relative(root, path); return rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel)); }
function localSkill(path: string, allowedRoots?: string[]): AgentSkill {
  if (!isAbsolute(path) || path.length > 1000) throw new DeckError('INVALID_SKILL', 'Enter an absolute path to the skill folder.');
  const root = resolve(path);
  for (let current = root; ; current = resolve(current, '..')) {
    if (lstatSync(current).isSymbolicLink()) throw new DeckError('INVALID_SKILL', 'Skill folders and files cannot use symbolic links.');
    if (/^(?:\.agentdeck|\.ssh|\.gnupg|\.aws|\.config|secrets|credentials|profiles)$/i.test(basename(current))) throw new DeckError('INVALID_SKILL', 'Choose a skill folder outside private account and credential directories.');
    if (current === resolve(current, '..')) break;
  }
  if (!lstatSync(root).isDirectory() || realpathSync(root) !== root) throw new DeckError('INVALID_SKILL', 'Choose a regular skill folder.');
  if (allowedRoots?.length && !allowedRoots.some(allowed => inside(realpathSync(allowed), root))) throw new DeckError('INVALID_SKILL', 'This skill folder is outside the configured allowed roots.');
  const files: SkillFile[] = [];
  let entriesSeen = 0;
  function walk(directory: string, prefix = '', depth = 0) {
    if (depth > 8) throw new DeckError('INVALID_SKILL', 'Skill folders can be nested at most eight levels.');
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (++entriesSeen > 200) throw new DeckError('INVALID_SKILL', 'This skill folder contains too many entries.');
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      const rel = `${prefix}${entry.name}`;
      if (!safeSkillPath(rel)) throw new DeckError('INVALID_SKILL', 'The skill contains a private or unsafe file path.');
      const target = join(directory, entry.name), stat = lstatSync(target);
      if (stat.isSymbolicLink()) throw new DeckError('INVALID_SKILL', 'Skill folders and files cannot use symbolic links.');
      if (!inside(root, realpathSync(target))) throw new DeckError('INVALID_SKILL', 'A skill file points outside its folder.');
      if (stat.isDirectory()) walk(target, `${rel}/`, depth + 1);
      else {
        if (!stat.isFile() || stat.nlink !== 1 || stat.size > 64 * 1024) throw new DeckError('INVALID_SKILL', 'Skill files must be regular files of at most 64 KiB without hard links.');
        const fd = openSync(target, constants.O_RDONLY | constants.O_NOFOLLOW);
        try {
          const current = fstatSync(fd);
          if (!current.isFile() || current.nlink !== 1 || current.size > 64 * 1024 || current.ino !== stat.ino || current.dev !== stat.dev) throw new DeckError('INVALID_SKILL', 'A skill file changed while importing. Preview it again.');
          addFile(files, skillFile(rel, readFileSync(fd)));
        } finally { closeSync(fd); }
      }
    }
  }
  walk(root);
  return packageSkill(files, { kind: 'local', location: root });
}

export type SkillFetch = typeof fetch;
async function boundedFetch(url: string, max: number, fetchFn: SkillFetch): Promise<Buffer> {
  const response = await fetchFn(url, { redirect: 'error', signal: AbortSignal.timeout(15000), headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'AgentDeck-skill-import' } });
  if (!response.ok) throw new DeckError('SKILL_SOURCE_UNAVAILABLE', `GitHub returned HTTP ${response.status}. Check that the skill is public and try again.`);
  if (Number(response.headers.get('content-length')) > max) throw new DeckError('INVALID_SKILL', 'The GitHub response exceeds the import limit.');
  if (!response.body) throw new DeckError('INVALID_SKILL', 'GitHub returned an empty response.');
  const reader = response.body.getReader(), chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const result = await reader.read(); if (result.done) break;
      size += result.value.length;
      if (size > max) throw new DeckError('INVALID_SKILL', 'The GitHub response exceeds the import limit.');
      chunks.push(result.value);
    }
  } finally { await reader.cancel(); }
  return Buffer.concat(chunks);
}
export async function previewSkill(source: SkillImportSource, options: { allowedRoots?: string[]; fetchFn?: SkillFetch } = {}): Promise<AgentSkill> {
  try {
    if (source.kind === 'local') return localSkill(source.path, options.allowedRoots);
    if (source.kind !== 'github' || typeof source.url !== 'string' || source.url.length > 1000) throw new DeckError('INVALID_SKILL', 'Choose a local folder or a public GitHub skill URL.');
    const url = new URL(source.url);
    if (url.protocol !== 'https:' || url.hostname !== 'github.com' || url.port || url.username || url.password || url.search || url.hash) throw new DeckError('INVALID_SKILL', 'Use an HTTPS github.com repository or skill-folder URL.');
    const parts = url.pathname.replace(/\/$/, '').split('/').slice(1).map(decodeURIComponent);
    const [owner, repoRaw, view, refValue, ...pathParts] = parts;
    const repo = repoRaw?.replace(/\.git$/, '');
    if (!/^[\w.-]+$/.test(owner ?? '') || !/^[\w.-]+$/.test(repo ?? '') || (view && !['tree', 'blob'].includes(view)) || (view && !refValue)) throw new DeckError('INVALID_SKILL', 'Use a GitHub repository URL or a tree/branch/skill-folder URL.');
    const path = (view === 'blob' && pathParts.at(-1) === 'SKILL.md' ? pathParts.slice(0, -1) : pathParts).join('/');
    if (path && !safeSkillPath(path)) throw new DeckError('INVALID_SKILL', 'The GitHub skill path is invalid.');
    const fetchFn = options.fetchFn ?? fetch;
    const api = `https://api.github.com/repos/${owner}/${repo}`;
    const commit = JSON.parse((await boundedFetch(`${api}/commits/${encodeURIComponent(refValue ?? 'HEAD')}`, 256 * 1024, fetchFn)).toString());
    if (typeof commit.sha !== 'string' || !/^[a-f0-9]{40}$/.test(commit.sha)) throw new DeckError('INVALID_SKILL', 'GitHub did not return a valid commit.');
    const tree = JSON.parse((await boundedFetch(`${api}/git/trees/${commit.sha}?recursive=1`, 4 * 1024 * 1024, fetchFn)).toString());
    if (tree.truncated || !Array.isArray(tree.tree)) throw new DeckError('INVALID_SKILL', 'The repository tree is too large. Import a downloaded skill folder instead.');
    const prefix = path ? `${path}/` : '';
    const entries = tree.tree.filter((entry: { path: string; type: string }) => typeof entry.path === 'string' && entry.path.startsWith(prefix) && entry.type !== 'tree');
    if (entries.length > 200) throw new DeckError('INVALID_SKILL', 'Choose the individual skill folder rather than the whole repository.');
    const files: SkillFile[] = [];
    for (const entry of entries) {
      const rel = entry.path.slice(prefix.length);
      if (rel.split('/').some((part: string) => part.startsWith('.') || part === 'node_modules')) continue;
      if (entry.type !== 'blob' || !['100644', '100755'].includes(entry.mode) || !safeSkillPath(rel)) throw new DeckError('INVALID_SKILL', 'The skill contains a link, submodule, private file, or unsafe path.');
      addFile(files, skillFile(rel, await boundedFetch(`https://raw.githubusercontent.com/${owner}/${repo}/${commit.sha}/${entry.path.split('/').map(encodeURIComponent).join('/')}`, 64 * 1024, fetchFn)));
    }
    return packageSkill(files, { kind: 'github', location: `https://github.com/${owner}/${repo}${path ? `/tree/${commit.sha}/${path}` : ''}`, revision: commit.sha });
  } catch (error) {
    if (error instanceof DeckError) throw error;
    throw new DeckError('SKILL_IMPORT_FAILED', 'Could not read the skill. Check its path, frontmatter, and source availability.');
  }
}
