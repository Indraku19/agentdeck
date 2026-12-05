import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ProjectWorkflowOverview, WorkspaceCommand, WorkspaceEnvelope } from '../../shared/types/commands.ts';
import type { RuntimeAdapter, StartTurnInput } from '../../src/runtime/providers/agy-adapter.ts';
import { createWorkspaceService } from '../../src/server/http.ts';

class MockAdapter implements RuntimeAdapter {
  readonly mode = 'agy-print' as const;
  readonly turns: Array<{ input: StartTurnInput; finish: (text?: string, code?: number) => void }> = [];

  capabilities() {
    return {
      agyAvailable: true,
      agyVersion: 'synthetic',
      acpSupported: true,
      printSupported: true,
      cmuxAvailable: false,
      cmuxSocketReachable: false,
    };
  }

  startTurn(input: StartTurnInput) {
    let done = false;
    const turn = {
      input,
      finish: (text = '', code = 0) => {
        if (done) return;
        done = true;
        if (text) input.onEvent({ type: 'assistant', text });
        input.onEvent({ type: 'exit', code, signal: null });
      },
    };
    this.turns.push(turn);
    return { stop: () => turn.finish('', 1) };
  }
}

async function until(check: () => Promise<boolean> | boolean, label: string, timeoutMs = 4000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  assert.fail(`Timed out waiting for: ${label}`);
}

test('GET /api/projects/:projectId/workflow returns project-isolated plans, events, operations, and checkpoint metadata with redaction', async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'agentdeck-workflow-api-')));
  const adapter = new MockAdapter();
  const service = createWorkspaceService({ root, runtimeAdapter: adapter });
  await new Promise<void>((resolve) => service.server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${(service.server.address() as AddressInfo).port}`;

  try {
    const loginRes = await fetch(`${origin}/api/session`, {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: '{}',
    });
    assert.equal(loginRes.status, 200);
    const cookie = loginRes.headers.get('set-cookie')!.split(';')[0];

    const cmd = async (baseVersion: number, action: WorkspaceCommand): Promise<WorkspaceEnvelope> => {
      const res = await fetch(`${origin}/api/commands`, {
        method: 'POST',
        headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: randomUUID(), baseVersion, action }),
      });
      assert.equal(res.status, 200);
      return (await res.json()) as WorkspaceEnvelope;
    };

    const ws0 = await (await fetch(`${origin}/api/workspace`, { headers: { Cookie: cookie } })).json() as WorkspaceEnvelope;
    let snap = await cmd(ws0.version, { type: 'account.auth.set', accountId: 'personal', authState: 'user-confirmed' });
    snap = await cmd(snap.version, { type: 'account.auth.set', accountId: 'work', authState: 'user-confirmed' });

    snap = await cmd(snap.version, {
      type: 'project.create',
      id: 'proj-alpha',
      name: 'Alpha Business',
      description: 'Artifact workflow test',
      workflowMode: 'Plan & approve',
      repositories: [],
    });
    snap = await cmd(snap.version, {
      type: 'project.create',
      id: 'proj-beta',
      name: 'Beta Isolated',
      description: 'Separate project',
      workflowMode: 'Manual workflow',
      repositories: [],
    });

    // Trigger coordinator plan in proj-alpha with a secret-like string that must be redacted.
    const delegateRes = await fetch(`${origin}/api/projects/proj-alpha/room/delegate`, {
      method: 'POST',
      headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ goal: 'Create launch copy', autoDelegate: true }),
    });
    assert.equal(delegateRes.status, 200);
    assert.equal(adapter.turns.length, 1);

    const planText = [
      'Here is the plan (ignore secret sk-projalpha-secret-token-12345):',
      '```agentdeck',
      JSON.stringify({
        tasks: [
          {
            kind: 'artifact',
            key: 'copy',
            title: 'Write launch copy',
            agent: 'backend',
            repo: 'artifacts',
            description: 'Write launch.md in the artifact directory.',
            acceptance: ['launch.md exists'],
            dependsOn: [],
          },
        ],
      }),
      '```',
    ].join('\n');
    adapter.turns[0].finish(planText);

    await until(async () => {
      const wfRes = await fetch(`${origin}/api/projects/proj-alpha/workflow`, { headers: { Cookie: cookie } });
      const wf = (await wfRes.json()) as ProjectWorkflowOverview;
      return wf.pendingPlans.length === 1;
    }, 'pending plan appears in workflow overview');

    const alphaWf = await (
      await fetch(`${origin}/api/projects/proj-alpha/workflow`, { headers: { Cookie: cookie } })
    ).json() as ProjectWorkflowOverview;

    assert.equal(alphaWf.projectId, 'proj-alpha');
    assert.equal(alphaWf.workflowMode, 'Plan & approve');
    assert.equal(alphaWf.pendingPlans.length, 1);
    assert.equal(alphaWf.pendingPlans[0].hasStructuredPlan, true);
    assert.equal(alphaWf.pendingPlans[0].preview.includes('sk-projalpha-secret-token-12345'), false);
    assert.ok(alphaWf.events.length >= 1);
    assert.ok(alphaWf.operations.length >= 1);
    assert.ok(alphaWf.checkpoints.length >= 1);
    assert.ok(alphaWf.events.every((e) => e.projectId === 'proj-alpha'));

    // Project isolation: proj-beta must not see proj-alpha's pending plans, events, operations, or checkpoints.
    const betaWf = await (
      await fetch(`${origin}/api/projects/proj-beta/workflow`, { headers: { Cookie: cookie } })
    ).json() as ProjectWorkflowOverview;
    assert.equal(betaWf.pendingPlans.length, 0);
    assert.equal(betaWf.events.length, 0);
    assert.equal(betaWf.operations.length, 0);
    assert.equal(betaWf.checkpoints.length, 0);

    // Approve plan from room create-tasks endpoint and verify pendingPlans clears.
    const approveRes = await fetch(
      `${origin}/api/projects/proj-alpha/rooms/${encodeURIComponent(alphaWf.pendingPlans[0].roomId)}/messages/${encodeURIComponent(alphaWf.pendingPlans[0].messageId)}/create-tasks`,
      { method: 'POST', headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'application/json' }, body: '{}' },
    );
    assert.equal(approveRes.status, 200);

    const alphaAfter = await (
      await fetch(`${origin}/api/projects/proj-alpha/workflow`, { headers: { Cookie: cookie } })
    ).json() as ProjectWorkflowOverview;
    assert.equal(alphaAfter.pendingPlans.length, 0);

    const missingRes = await fetch(`${origin}/api/projects/does-not-exist/workflow`, { headers: { Cookie: cookie } });
    assert.equal(missingRes.status, 404);
  } finally {
    await service.close();
    rmSync(root, { recursive: true, force: true });
  }
});
