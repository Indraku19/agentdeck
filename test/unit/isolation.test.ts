import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, realpathSync, rmSync, statSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { candidateEnvironment, prepare } from '../../src/core/profiles.ts';
import { plan, shellQuote } from '../../src/cli/poc.ts';

test('two profile directories are private, distinct and idempotent', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'agentdeck-')));
  try {
    const profiles = prepare(root);
    assert.notEqual(profiles[0].home, profiles[1].home);
    for (const p of profiles) for (const path of [p.home, p.gemini, p.claude, p.codex, p.workspace]) assert.equal(statSync(path).mode & 0o777, 0o700);
    assert.deepEqual(prepare(root), profiles);
  } finally { rmSync(root, { recursive: true }); }
});

test('host secrets and daemon identity cannot enter candidate environment', () => {
  const env = candidateEnvironment('/tmp/poc', 'account-a', { ANTIGRAVITY_LS_ADDRESS: 'host', GEMINI_API_KEY: 'secret', ANTHROPIC_API_KEY: 'sk-ant-secret', OPENAI_API_KEY: 'sk-openai-secret', NODE_OPTIONS: '--require evil', PATH: '/untrusted' });
  assert.equal('ANTIGRAVITY_LS_ADDRESS' in env, false);
  assert.equal('GEMINI_API_KEY' in env, false);
  assert.equal('ANTHROPIC_API_KEY' in env, false);
  assert.equal('OPENAI_API_KEY' in env, false);
  assert.equal('NODE_OPTIONS' in env, false);
  assert.equal(env.PATH.includes('untrusted'), false);
  assert.ok(env.CLAUDE_CONFIG_DIR.endsWith('/profiles/account-a/.claude'));
  assert.ok(env.CODEX_HOME.endsWith('/profiles/account-a/.codex'));
});

test('shell values cannot inject commands', () => {
  const value = "a'b $(touch /tmp/agentdeck-injected) `id` ; test";
  assert.equal(execFileSync('/bin/sh', ['-c', `printf %s ${shellQuote(value)}`], { encoding: 'utf8' }), value);
  assert.throws(() => shellQuote('line\nbreak'));
});

test('symlink profiles are rejected without touching target', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'agentdeck-')));
  try {
    symlinkSync(tmpdir(), join(root, 'profiles'));
    assert.throws(() => prepare(root), /Unsafe/);
  } finally { rmSync(root, { recursive: true }); }
});

test('plans never assert authentication succeeded', () => {
  assert.equal(plan('/tmp/poc', '/usr/local/bin/agy').status, 'EXPERIMENTAL_NOT_AUTH_ISOLATED');
});
