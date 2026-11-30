import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { parseAgyUsageOutput, parseCodexRateLimits } from '../../src/runtime/providers/agy-quota.ts';
import type { QuotaFetcher } from '../../src/runtime/providers/agy-quota.ts';
import { createWorkspaceService } from '../../src/server/http.ts';
import type { RuntimeAdapter, StartTurnInput } from '../../src/runtime/providers/agy-adapter.ts';
import type { LiveAccountQuota, RuntimeStatus } from '../../shared/types/commands.ts';

function makeTempRoot(prefix = 'agentdeck-live-quota-') {
  return realpathSync(mkdtempSync(join(tmpdir(), prefix)));
}

class StubAdapter implements RuntimeAdapter {
  readonly mode = 'agy-print' as const;
  capabilities() {
    return {
      agyAvailable: true,
      agyVersion: '1.5.18',
      acpSupported: true,
      printSupported: true,
      cmuxAvailable: false,
      cmuxSocketReachable: false,
    };
  }
  startTurn(_input: StartTurnInput) {
    return { stop: () => {} };
  }
}

test('parseAgyUsageOutput parses official /usage JSON groups and normalizes epoch reset times', () => {
  const sampleJson = JSON.stringify({
    conversation_id: '',
    status: 'SUCCESS',
    response: 'Gemini Models\tWeekly Limit Remaining\t73%\t2026-12-03T07:58:06Z',
    command: {
      name: 'usage',
      data: {
        groups: [
          {
            name: 'Gemini Models',
            description: 'Models within this group...',
            buckets: [
              {
                id: 'gemini-weekly',
                name: 'Weekly Limit Remaining',
                window: 'weekly',
                remaining_fraction: 0.7348,
                reset_time: '2026-12-03T07:58:06Z',
              },
              {
                id: 'gemini-5h',
                name: 'Five Hour Limit Remaining',
                window: '5h',
                remaining_fraction: 0.7375,
                reset_time: '2026-11-28T01:27:51Z',
              },
            ],
          },
          {
            name: 'Claude and GPT models',
            buckets: [
              {
                id: '3p-weekly',
                name: 'Weekly Limit Remaining',
                window: 'weekly',
                remaining_fraction: 1,
                reset_time: '1970-01-01T00:00:00Z',
              },
              {
                id: '3p-5h',
                name: 'Five Hour Limit Remaining',
                window: '5h',
                remaining_fraction: 1,
                reset_time: '1970-01-01T00:00:00Z',
              },
            ],
          },
        ],
      },
    },
  });

  const groups = parseAgyUsageOutput(sampleJson);
  assert.ok(groups);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].name, 'Gemini Models');
  assert.equal(groups[0].buckets[0].remainingPercent, 73);
  assert.equal(groups[0].buckets[0].resetTime, '2026-12-03T07:58:06.000Z');
  assert.equal(groups[0].buckets[1].remainingPercent, 74);
  assert.equal(groups[0].buckets[1].resetTime, '2026-11-28T01:27:51.000Z');
  assert.equal(groups[1].buckets[0].remainingPercent, 100);
  assert.equal(groups[1].buckets[0].resetTime, null);
});

test('parseAgyUsageOutput falls back to tab-separated response and rejects malformed input', () => {
  const fallback = parseAgyUsageOutput(
    JSON.stringify({
      status: 'SUCCESS',
      response: 'Gemini Models\tFive Hour Limit Remaining\t81%\t2026-11-28T05:00:00Z\n',
    }),
  );
  assert.ok(fallback);
  assert.equal(fallback[0].buckets[0].window, '5h');
  assert.equal(fallback[0].buckets[0].remainingPercent, 81);
  assert.equal(parseAgyUsageOutput('not json'), null);
  assert.equal(parseAgyUsageOutput('{}'), null);
});

test('parseCodexRateLimits parses app-server account/rateLimits/read and session rollout rate_limits into 5h and weekly buckets', () => {
  const rpcResult = {
    ordinaryUsageAllowed: true,
    rateLimits: {
      limitId: 'codex',
      limitName: null,
      primary: {
        usedPercent: 15,
        windowDurationMins: 300,
        resetsAt: 1796021984,
      },
      secondary: {
        usedPercent: 12,
        windowDurationMins: 10080,
        resetsAt: 1796394590,
      },
      planType: 'plus',
    },
  };
  const groups = parseCodexRateLimits(rpcResult);
  assert.ok(groups);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].name, 'Codex (plus)');
  const b5 = groups[0].buckets.find((b) => b.window === '5h')!;
  const bw = groups[0].buckets.find((b) => b.window === 'weekly')!;
  assert.equal(b5.remainingPercent, 85);
  assert.equal(b5.resetTime, new Date(1796021984 * 1000).toISOString());
  assert.equal(bw.remainingPercent, 88);
  assert.equal(bw.resetTime, new Date(1796394590 * 1000).toISOString());

  // Session rollout snake_case format
  const rolloutGroups = parseCodexRateLimits({
    limit_id: 'codex',
    primary: { used_percent: 22.4, window_minutes: 300, resets_at: 1796021984 },
    secondary: { used_percent: 40.1, window_minutes: 10080, resets_at: 1796394590 },
  });
  assert.ok(rolloutGroups);
  assert.equal(rolloutGroups[0].buckets[0].remainingPercent, 78);
  assert.equal(rolloutGroups[0].buckets[1].remainingPercent, 60);
});

test('HTTP quota refresh endpoints query only user-confirmed accounts and update runtime status', async () => {
  const root = makeTempRoot();
  const calledFor: string[] = [];
  const mockFetcher: QuotaFetcher = async (input) => {
    calledFor.push(input.accountId);
    return {
      accountId: input.accountId,
      profileId: input.profileId,
      status: 'ok',
      fetchedAt: '2026-11-28T00:00:00.000Z',
      groups: [
        {
          name: 'Gemini Models',
          buckets: [
            {
              id: 'gemini-5h',
              name: 'Five Hour Limit Remaining',
              window: '5h',
              remainingFraction: 0.74,
              remainingPercent: 74,
              resetTime: '2026-11-28T04:00:00.000Z',
            },
            {
              id: 'gemini-weekly',
              name: 'Weekly Limit Remaining',
              window: 'weekly',
              remainingFraction: 0.79,
              remainingPercent: 79,
              resetTime: '2026-12-03T07:58:06.000Z',
            },
          ],
        },
      ],
    };
  };

  const service = createWorkspaceService({
    root,
    runtimeAdapter: new StubAdapter(),
    quotaFetcher: mockFetcher,
  });

  try {
    await new Promise<void>((resolve) => service.server.listen(0, '127.0.0.1', resolve));
    const port = (service.server.address() as AddressInfo).port;
    const base = `http://127.0.0.1:${port}`;

    const sessRes = await fetch(`${base}/api/session`, {
      method: 'POST',
      headers: { Origin: base },
    });
    const cookie = sessRes.headers.get('set-cookie')!.split(';')[0];

    const wsRes = await fetch(`${base}/api/workspace`, { headers: { Cookie: cookie } });
    const ws = (await wsRes.json()) as { version: number };

    // Confirm only personal; leave work unverified.
    await fetch(`${base}/api/commands`, {
      method: 'POST',
      headers: { Origin: base, 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        id: 'confirm-personal-1',
        baseVersion: ws.version,
        action: { type: 'account.auth.set', accountId: 'personal', authState: 'user-confirmed' },
      }),
    });

    const refreshRes = await fetch(`${base}/api/accounts/quota/refresh`, {
      method: 'POST',
      headers: { Origin: base, 'Content-Type': 'application/json', Cookie: cookie },
      body: '{}',
    });
    assert.equal(refreshRes.status, 200);
    const body = (await refreshRes.json()) as {
      liveQuotaByAccount: Record<string, LiveAccountQuota>;
      runtime: RuntimeStatus;
    };

    assert.deepEqual(calledFor, ['personal']);
    assert.equal(body.liveQuotaByAccount.personal.status, 'ok');
    assert.equal(body.liveQuotaByAccount.personal.groups[0].buckets[0].remainingPercent, 74);
    assert.equal(body.liveQuotaByAccount.work.status, 'unauthenticated');
    assert.equal(body.runtime.liveQuotaByAccount.personal.status, 'ok');

    const singleRes = await fetch(`${base}/api/accounts/personal/quota/refresh`, {
      method: 'POST',
      headers: { Origin: base, 'Content-Type': 'application/json', Cookie: cookie },
      body: '{}',
    });
    assert.equal(singleRes.status, 200);
    assert.deepEqual(calledFor, ['personal', 'personal']);
  } finally {
    await service.close();
    rmSync(root, { recursive: true, force: true });
  }
});
