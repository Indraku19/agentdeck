import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const port = Number(process.env.AGENTDECK_PORT ?? 4317);
if (!Number.isInteger(port) || port < 1024 || port > 65535) {
  throw new Error('AGENTDECK_PORT must be 1024–65535.');
}

const children: ChildProcess[] = [];
let closing = false;

function shutdown(code: number) {
  if (closing) return;
  closing = true;
  process.exitCode = code;
  for (const child of children) {
    if (child.exitCode === null) child.kill('SIGTERM');
  }
  const forceTimer = setTimeout(() => {
    for (const child of children) {
      if (child.exitCode === null) child.kill('SIGKILL');
    }
  }, 3000);
  forceTimer.unref();
}

function attachLifecycle(child: ChildProcess) {
  children.push(child);
  child.on('error', () => shutdown(1));
  child.on('exit', (code) => {
    if (!closing) shutdown(code === 0 ? 1 : (code ?? 1));
  });
}

async function waitForHealthz(url: string, timeoutMs = 10000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline && !closing) {
    try {
      const response = await fetch(url);
      if (response.ok) return true;
    } catch {
      // Retry until deadline or child exit.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return false;
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

const serverProc = spawn(
  process.execPath,
  ['--watch', '--watch-path=src', '--watch-path=shared', 'src/server/index.ts'],
  {
    cwd: root,
    env: { ...process.env, AGENTDECK_DEV: '1' },
    stdio: 'inherit',
  },
);
attachLifecycle(serverProc);

const ready = await waitForHealthz(`http://127.0.0.1:${port}/healthz`);
if (!ready) {
  if (!closing) {
    console.error('AgentDeck local service failed to become healthy.');
    shutdown(1);
  }
} else if (!closing) {
  const viteProc = spawn(process.execPath, ['node_modules/vite/bin/vite.js'], {
    cwd: root,
    stdio: 'inherit',
  });
  attachLifecycle(viteProc);
}
