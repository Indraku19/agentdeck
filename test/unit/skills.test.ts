import { test } from 'node:test';
import assert from 'node:assert/strict';
import { linkSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { isSkill, safeSkillPath, skillMetadata } from '../../shared/domain/skills.ts';
import { parseSkill, previewSkill, skillDigest } from '../../src/server/skills.ts';

const markdown = '---\nname: sample-skill\ndescription: Use when drafting a launch brief.\nlicense: MIT\n---\n\nUse evidence. See references/guide.md.\n';
const temporary = () => realpathSync(mkdtempSync(join(tmpdir(), 'agentdeck-skill-test-')));

test('skill metadata supports quoted and folded YAML values and validates names and descriptions', () => {
  assert.equal(skillMetadata(markdown).name, 'sample-skill');
  assert.equal(skillMetadata('---\nname: sample\ndescription: >-\n  First line\n  next line\n---\nBody').description, 'First line next line');
  assert.equal(skillMetadata('---\nname: sample\ndescription: "Draft a brief"\n---\nBody').description, 'Draft a brief');
  for (const text of ['# No frontmatter', markdown.replace('sample-skill', '../unsafe'), markdown.replace('description:', 'missing:'), markdown.replace('name: sample-skill', 'name: sample-skill\nname: duplicate')]) assert.throws(() => skillMetadata(text));
  for (const path of ['../secret','/etc/passwd','scripts/../../secret','a\\b','.env','auth.json','references/.agentdeck/data','references/secrets/value','service-account.pem','credentials.json','private.p12','oauth-token.json']) assert.equal(safeSkillPath(path), false, path);
});

test('local import snapshots supporting resources, redacts credentials and pins content versions', async () => {
  const root = temporary();
  try {
    writeFileSync(join(root, 'SKILL.md'), markdown);
    mkdirSync(join(root, 'references'));
    writeFileSync(join(root, 'references/guide.md'), 'Use this guide. token=sk-proj-secret_value_123456');
    mkdirSync(join(root, 'scripts'));
    writeFileSync(join(root, 'scripts/example.py'), 'raise RuntimeError("must not execute during import")');
    writeFileSync(join(root, 'asset.bin'), Buffer.from([0, 255, 1]));
    writeFileSync(join(root, '.env'), 'never import');
    const skill = await previewSkill({ kind: 'local', path: root });
    assert.equal(isSkill(skill), true);
    assert.equal(skill.files.length, 4);
    assert.equal(skill.files.find(file => file.path === 'asset.bin')!.encoding, 'base64');
    assert.doesNotMatch(JSON.stringify(skill), /sk-proj-secret_value_123456|never import/);
    assert.deepEqual(parseSkill(skill), skill);
    const unsafeFiles = [...skill.files, { path: 'client.p12', encoding: 'base64' as const, content: Buffer.from([0, 1, 255]).toString('base64') }];
    const unsafeVersion = skillDigest(unsafeFiles);
    assert.throws(() => parseSkill({ ...skill, files: unsafeFiles, version: unsafeVersion, id: `${skill.name}-${unsafeVersion.slice(0, 16)}` }), /invalid|limit/);
    writeFileSync(join(root, 'service-account.pem'), 'SYNTHETIC PRIVATE KEY MATERIAL');
    await assert.rejects(previewSkill({ kind: 'local', path: root }), /private|unsafe/);
    rmSync(join(root, 'service-account.pem'));
    assert.equal((await previewSkill({ kind: 'local', path: root })).version, skill.version);
    writeFileSync(join(root, 'references/guide.md'), 'Changed content');
    assert.notEqual((await previewSkill({ kind: 'local', path: root })).version, skill.version);
    assert.throws(() => parseSkill({ ...skill, version: 'a'.repeat(64) }));
    assert.throws(() => parseSkill({ ...skill, hidden: 'unvalidated' }));
    const oversizedFiles = [...skill.files, { path: 'large.txt', encoding: 'utf8' as const, content: 'x'.repeat(65537) }];
    const oversizedVersion = skillDigest(oversizedFiles);
    assert.throws(() => parseSkill({ ...skill, files: oversizedFiles, version: oversizedVersion, id: `${skill.name}-${oversizedVersion.slice(0, 16)}` }), /invalid|limit/);
    await assert.rejects(previewSkill({ kind: 'local', path: root }, { allowedRoots: [temporary()] }), /outside/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('local imports refuse links, private folders and oversized packages', async () => {
  const root = temporary(), outside = temporary();
  try {
    writeFileSync(join(root, 'SKILL.md'), markdown);
    writeFileSync(join(outside, 'private.md'), 'outside');
    symlinkSync(join(outside, 'private.md'), join(root, 'linked.md'));
    await assert.rejects(previewSkill({ kind: 'local', path: root }), /symbolic links/);
    rmSync(join(root, 'linked.md'));
    linkSync(join(outside, 'private.md'), join(root, 'linked.md'));
    await assert.rejects(previewSkill({ kind: 'local', path: root }), /hard links/);
    rmSync(join(root, 'linked.md'));
    writeFileSync(join(root, 'large.md'), 'x'.repeat(65537));
    await assert.rejects(previewSkill({ kind: 'local', path: root }), /64 KiB/);
    mkdirSync(join(outside, '.agentdeck'));
    await assert.rejects(previewSkill({ kind: 'local', path: join(outside, '.agentdeck') }), /private account/);
  } finally { rmSync(root, { recursive: true, force: true }); rmSync(outside, { recursive: true, force: true }); }
});

test('GitHub imports resolve a branch once and fetch only files from its pinned public commit', async () => {
  const commit = 'a'.repeat(40), urls: string[] = [];
  const fetchFn = (async (url: string | URL | Request, init?: RequestInit) => {
    const path = String(url); urls.push(path); assert.equal(init?.redirect, 'error');
    if (path.includes('/commits/')) return Response.json({ sha: commit });
    if (path.includes('/git/trees/')) return Response.json({ tree: [{ path: 'skills/sample-skill/SKILL.md', type: 'blob', mode: '100644' }, { path: 'skills/sample-skill/scripts/example.py', type: 'blob', mode: '100755' }] });
    return new Response(path.endsWith('SKILL.md') ? markdown : 'print("only on explicit execution")');
  }) as typeof fetch;
  const skill = await previewSkill({ kind: 'github', url: 'https://github.com/example/skills/tree/main/skills/sample-skill' }, { fetchFn });
  assert.equal(skill.source.revision, commit);
  assert.equal(skill.files.length, 2);
  assert.ok(urls.filter(url => url.includes('raw.githubusercontent.com')).every(url => url.includes(commit)));
  for (const url of ['http://github.com/a/b','https://localhost/a/b','https://github.com@localhost/a/b','https://github.com/a/b/tree/main/../.env','https://github.com/a/b?token=private']) await assert.rejects(previewSkill({ kind: 'github', url }, { fetchFn }));
});
