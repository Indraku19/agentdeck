import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { WorkspaceStore } from '../../src/server/store.ts';

function makeTempRoot(prefix = 'agentdeck-limits-') {
  return realpathSync(mkdtempSync(join(tmpdir(), prefix)));
}

test('account.create and account.update validate, persist, and clear 5h, weekly, and proExpiresAt fields', () => {
  const root = makeTempRoot();
  try {
    let store = new WorkspaceStore(root);
    let snap = store.snapshot();

    snap = store.command({
      id: randomUUID(),
      baseVersion: snap.version,
      action: {
        type: 'account.create',
        name: 'Pro Account',
        label: 'pro@example.com',
        limit5hTokens: 200_000,
        limitWeeklyTokens: 1_500_000,
        proExpiresAt: '2026-12-28',
      },
    });

    const created = snap.state.accounts.find((a) => a.name === 'Pro Account');
    assert.ok(created);
    assert.equal(created.limit5hTokens, 200_000);
    assert.equal(created.limitWeeklyTokens, 1_500_000);
    assert.equal(created.proExpiresAt, '2026-12-28');

    assert.throws(
      () =>
        store.command({
          id: randomUUID(),
          baseVersion: snap.version,
          action: {
            type: 'account.update',
            accountId: created.id,
            proExpiresAt: '2026-02-31',
          },
        }),
      /valid calendar date/,
    );

    assert.throws(
      () =>
        store.command({
          id: randomUUID(),
          baseVersion: snap.version,
          action: {
            type: 'account.update',
            accountId: created.id,
            limit5hTokens: 500,
          },
        }),
      /5-hour token limit/,
    );

    snap = store.command({
      id: randomUUID(),
      baseVersion: snap.version,
      action: {
        type: 'account.update',
        accountId: created.id,
        limit5hTokens: 300_000,
        limitWeeklyTokens: null,
        proExpiresAt: null,
      },
    });
    store.close();

    store = new WorkspaceStore(root);
    const reloaded = store.snapshot().state.accounts.find((a) => a.id === created.id);
    assert.ok(reloaded);
    assert.equal(reloaded.limit5hTokens, 300_000);
    assert.equal(reloaded.limitWeeklyTokens, null);
    assert.equal(reloaded.proExpiresAt, null);
    store.close();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('usageSummaries computes rolling 5h and 7-day token windows and reset timestamps accurately', () => {
  const root = makeTempRoot();
  try {
    const store = new WorkspaceStore(root);
    const now = Date.now();
    const oneHourAgo = new Date(now - 60 * 60 * 1000).toISOString();
    const twoDaysAgo = new Date(now - 2 * 24 * 60 * 60 * 1000).toISOString();
    const tenDaysAgo = new Date(now - 10 * 24 * 60 * 60 * 1000).toISOString();

    const insert = store.db.prepare(
      'INSERT INTO workspace_usage_ledger(id,account_id,task_id,dispatch_id,input_tokens,output_tokens,cache_read_tokens,total_tokens,model,duration_ms,outcome,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
    );
    insert.run(randomUUID(), 'personal', 'AD-24', randomUUID(), 800, 200, 0, 1000, 'gemini-3-pro', 1200, 'completed', oneHourAgo);
    insert.run(randomUUID(), 'personal', 'AD-24', randomUUID(), 0, 0, 0, 0, 'gemini-3-pro', 300, 'rate-limited', oneHourAgo);
    insert.run(randomUUID(), 'personal', 'AD-21', randomUUID(), 3500, 500, 0, 4000, 'gemini-3-pro', 2100, 'completed', twoDaysAgo);
    insert.run(randomUUID(), 'personal', 'AD-18', randomUUID(), 9000, 1000, 0, 10000, 'gemini-3-pro', 3000, 'completed', tenDaysAgo);

    const summaries = store.usageSummaries();
    const personal = summaries.personal;
    assert.equal(personal.totalTokens, 15_000);
    assert.equal(personal.window5hTokens, 1000);
    assert.equal(personal.window5hTurns, 2);
    assert.equal(personal.window5hRateLimitHits, 1);
    assert.equal(
      personal.window5hResetAt,
      new Date(Date.parse(oneHourAgo) + 5 * 60 * 60 * 1000).toISOString(),
    );

    assert.equal(personal.windowWeeklyTokens, 5000);
    assert.equal(personal.windowWeeklyTurns, 3);
    assert.equal(personal.windowWeeklyRateLimitHits, 1);
    assert.equal(
      personal.windowWeeklyResetAt,
      new Date(Date.parse(twoDaysAgo) + 7 * 24 * 60 * 60 * 1000).toISOString(),
    );

    assert.equal(summaries.work.window5hTokens, 0);
    assert.equal(summaries.work.window5hResetAt, null);
    assert.equal(summaries.work.windowWeeklyTokens, 0);
    assert.equal(summaries.work.windowWeeklyResetAt, null);

    store.close();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
