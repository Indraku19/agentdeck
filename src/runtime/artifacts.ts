import { createHash, randomUUID } from 'node:crypto';
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import type { Artifact, Task } from '../../shared/types/workspace.ts';
import { privateDirectory } from '../core/profiles.ts';
import { DeckError } from '../core/errors.ts';

const allowed = new Set(['.md', '.txt', '.html', '.csv', '.json', '.svg']);
function fail(message: string): never { throw new DeckError('INVALID_COMMAND', message); }
const safeId = (id: string) => /^[a-zA-Z0-9-]{1,80}$/.test(id) ? id : fail('Invalid artifact identity.');

export function artifactWorkspace(root: string, taskId: string): string {
  return privateDirectory(join(privateDirectory(join(root, 'artifact-workspaces')), safeId(taskId)));
}

function readPrivateFile(path: string): Buffer {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > 1_048_576) fail('Artifact files must be regular files of at most 1 MiB.');
    const data = readFileSync(fd);
    if (data.length > 1_048_576) fail('Artifact file exceeds 1 MiB.');
    return data;
  } finally { closeSync(fd); }
}

export function inspectArtifacts(root: string, taskId: string) {
  const cwd = artifactWorkspace(root, taskId);
  const files: { path: string; sha256: string; bytes: number; data: Buffer }[] = [];
  let total = 0, entries = 0;
  const walk = (dir: string, prefix = '', depth = 0) => {
    if (depth > 8) fail('Artifact directories exceed the depth limit.');
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (++entries > 500) fail('Artifact workspace exceeds the entry limit.');
      if (entry.name.startsWith('.') || /^(secrets?|credentials?|node_modules)$/i.test(entry.name)) continue;
      const path = join(dir, entry.name), relative = prefix + entry.name;
      const stat = lstatSync(path);
      if (stat.isSymbolicLink()) fail('Artifact symlinks are not accepted.');
      if (stat.isDirectory()) { privateDirectory(path); walk(path, relative + '/', depth + 1); continue; }
      if (!allowed.has(extname(entry.name).toLowerCase())) fail('Artifact outputs must be Markdown, text, HTML, CSV, JSON or SVG.');
      const data = readPrivateFile(path);
      if (!data.length) fail('Artifact outputs cannot be empty.');
      total += data.length;
      if (total > 5_242_880 || files.length >= 50) fail('An artifact submission supports up to 50 files and 5 MiB.');
      files.push({ path: relative, bytes: data.length, sha256: createHash('sha256').update(data).digest('hex'), data });
    }
  };
  walk(cwd);
  if (!files.length) fail('Create real output files before submitting an artifact task.');
  files.sort((a, b) => a.path.localeCompare(b.path));
  const digest = createHash('sha256').update(JSON.stringify(files.map(({ data, ...file }) => file))).digest('hex');
  return { files, digest };
}

export function captureArtifacts(root: string, task: Task): Artifact {
  if (task.kind !== 'artifact' || !task.agentId || !task.automation || task.agentId !== task.automation.developerAgentId) fail('Only the assigned artifact author can submit work.');
  const inspected = inspectArtifacts(root, task.id);
  const previous = task.artifacts?.at(-1);
  if (previous?.digest === inspected.digest && previous.generation === task.automation.generation) return previous;
  const artifact: Artifact = {
    id: randomUUID(), taskId: task.id, version: (previous?.version ?? 0) + 1,
    generation: task.automation.generation, authorAgentId: task.agentId,
    digest: inspected.digest, files: inspected.files.map(({ data, ...file }) => file), createdAt: new Date().toISOString(),
  };
  const directory = privateDirectory(join(privateDirectory(join(root, 'artifacts')), artifact.id));
  for (const [index, file] of inspected.files.entries()) writeFileSync(join(directory, String(index)), file.data, { flag: 'wx', mode: 0o600 });
  return artifact;
}

export function readArtifact(root: string, artifact: Artifact, index: number): Buffer {
  const file = artifact.files[index];
  if (!Number.isSafeInteger(index) || !file) fail('Artifact file not found.');
  const directory = privateDirectory(join(privateDirectory(join(root, 'artifacts')), safeId(artifact.id)));
  const data = readPrivateFile(join(directory, String(index)));
  if (createHash('sha256').update(data).digest('hex') !== file.sha256) fail('Stored artifact content changed; export refused.');
  return data;
}
