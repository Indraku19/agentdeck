import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { inspectPickedFolder } from '../../src/fs/picker.ts';
import type { FolderPicker } from '../../src/fs/picker.ts';
import { createWorkspaceService } from '../../src/server/http.ts';
import type { RuntimeAdapter, StartTurnInput } from '../../src/runtime/providers/agy-adapter.ts';
import type { FolderPickResult } from '../../shared/types/commands.ts';

function makeTempRoot(prefix = 'agentdeck-picker-') {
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

test('inspectPickedFolder validates Git repos, detects default branch and npm test', () => {
  const parent = makeTempRoot();
  const repoDir = join(parent, 'my-cool-app');
  try {
    execFileSync('git', ['init', '-b', 'main', repoDir], { stdio: 'ignore' });
    writeFileSync(
      join(repoDir, 'package.json'),
      JSON.stringify({ name: 'my-cool-app', scripts: { test: 'node --test' } }),
    );

    const picked = inspectPickedFolder(`${repoDir}/`);
    assert.equal(picked.cancelled, false);
    assert.equal(picked.isGitRepo, true);
    assert.equal(picked.path, repoDir);
    assert.equal(picked.suggestedName, 'my-cool-app');
    assert.equal(picked.suggestedProjectName, 'My Cool App');
    assert.equal(picked.defaultBranch, 'main');
    assert.equal(picked.suggestedCheckCommand, 'npm test');
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});

test('inspectPickedFolder reports non-Git folders cleanly without throwing', () => {
  const dir = makeTempRoot();
  try {
    const picked = inspectPickedFolder(dir);
    assert.equal(picked.cancelled, false);
    assert.equal(picked.isGitRepo, false);
    assert.equal(picked.path, dir);
    assert.ok(picked.warning && picked.warning.length > 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('POST /api/fs/pick-folder returns picker selection and handles cancellation', async () => {
  const root = makeTempRoot();
  const repoDir = join(root, 'sample-repo');
  execFileSync('git', ['init', '-b', 'main', repoDir], { stdio: 'ignore' });

  let nextCancelled = false;
  const mockPicker: FolderPicker = async (opts) => {
    if (nextCancelled) return { cancelled: true };
    return inspectPickedFolder(repoDir, opts?.allowedRepoRoots);
  };

  const service = createWorkspaceService({
    root,
    runtimeAdapter: new StubAdapter(),
    folderPicker: mockPicker,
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

    const pickRes = await fetch(`${base}/api/fs/pick-folder`, {
      method: 'POST',
      headers: { Origin: base, 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ defaultPath: root }),
    });
    assert.equal(pickRes.status, 200);
    const picked = (await pickRes.json()) as FolderPickResult;
    assert.equal(picked.cancelled, false);
    if (!picked.cancelled) {
      assert.equal(picked.isGitRepo, true);
      assert.equal(picked.suggestedName, 'sample-repo');
      assert.equal(picked.suggestedProjectName, 'Sample Repo');
    }

    nextCancelled = true;
    const cancelRes = await fetch(`${base}/api/fs/pick-folder`, {
      method: 'POST',
      headers: { Origin: base, 'Content-Type': 'application/json', Cookie: cookie },
      body: '{}',
    });
    assert.equal(cancelRes.status, 200);
    const cancelled = (await cancelRes.json()) as FolderPickResult;
    assert.deepEqual(cancelled, { cancelled: true });

    // Enforces store.allowedRepoRoots when AGENTDECK_ALLOWED_ROOTS is set
    const prevAllowed = process.env.AGENTDECK_ALLOWED_ROOTS;
    const allowedOnly = join(root, 'allowed-only');
    mkdirSync(allowedOnly, { recursive: true });
    process.env.AGENTDECK_ALLOWED_ROOTS = allowedOnly;
    let receivedAllowedRoots: string[] | undefined;
    const restrictedService = createWorkspaceService({
      root: join(root, 'restricted-data'),
      runtimeAdapter: new StubAdapter(),
      folderPicker: async (opts) => {
        receivedAllowedRoots = opts?.allowedRepoRoots;
        return inspectPickedFolder(repoDir, opts?.allowedRepoRoots);
      },
    });
    try {
      await new Promise<void>((resolve) => restrictedService.server.listen(0, '127.0.0.1', resolve));
      const rPort = (restrictedService.server.address() as AddressInfo).port;
      const rBase = `http://127.0.0.1:${rPort}`;
      const rSess = await fetch(`${rBase}/api/session`, { method: 'POST', headers: { Origin: rBase } });
      const rCookie = rSess.headers.get('set-cookie')!.split(';')[0];
      const blockedRes = await fetch(`${rBase}/api/fs/pick-folder`, {
        method: 'POST',
        headers: { Origin: rBase, 'Content-Type': 'application/json', Cookie: rCookie },
        body: JSON.stringify({ defaultPath: root }),
      });
      assert.equal(blockedRes.status, 200);
      const blockedBody = (await blockedRes.json()) as Exclude<FolderPickResult, { cancelled: true }>;
      assert.deepEqual(receivedAllowedRoots, [realpathSync(allowedOnly)]);
      assert.equal(blockedBody.isGitRepo, false);
      assert.match(blockedBody.warning ?? '', /allowed/i);
    } finally {
      if (prevAllowed === undefined) delete process.env.AGENTDECK_ALLOWED_ROOTS;
      else process.env.AGENTDECK_ALLOWED_ROOTS = prevAllowed;
      await restrictedService.close();
    }
  } finally {
    await service.close();
    rmSync(root, { recursive: true, force: true });
  }
});
