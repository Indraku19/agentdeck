import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { extname, resolve, sep } from 'node:path';
import { DeckError } from '../errors.ts';
import { WorkspaceStore } from './store.ts';

const COOKIE = 'agentdeck_local_session';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const MAX_BODY_BYTES = 262144;
const MAX_STREAMS = 64;

const json = (res: ServerResponse, status: number, value: unknown) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(value));
};

function decodePathSegment(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    throw new DeckError('INVALID_COMMAND', 'Invalid URL encoding.');
  }
}

export function createWorkspaceService(options: { root: string; development?: boolean; assets?: string; devOrigins?: string[]; allowedRepoRoots?: string[] }) {
  const store = new WorkspaceStore(options.root, { allowedRepoRoots: options.allowedRepoRoots });
  const sessions = new Map<string, number>();
  const streams = new Set<ServerResponse>();
  const authenticated = (req: IncomingMessage) => {
    const cookie = req.headers.cookie?.split(';').map(v => v.trim()).find(v => v.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1);
    return cookie && ((sessions.get(cookie) ?? 0) > Date.now()) ? cookie : null;
  };
  const server = createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    const devOrigins = options.devOrigins ?? (options.development ? ['http://127.0.0.1:5173', 'http://localhost:5173'] : []);
    const allowed = new Set([`http://127.0.0.1:${port}`, `http://localhost:${port}`, ...devOrigins]);
    if (!req.headers.host || !allowed.has('http://' + req.headers.host)) {
      json(res, 403, { code: 'HOST_REJECTED', message: 'Host is not allowed.' });
      return;
    }
    if (req.headers.origin && !allowed.has(req.headers.origin)) {
      json(res, 403, { code: 'ORIGIN_REJECTED', message: 'Origin is not allowed.' });
      return;
    }
    if (req.headers['sec-fetch-site'] === 'cross-site') {
      json(res, 403, { code: 'ORIGIN_REJECTED', message: 'Cross-site access is not allowed.' });
      return;
    }
    if (!req.url || !req.url.startsWith('/') || req.url.startsWith('//')) {
      json(res, 400, { code: 'INVALID_COMMAND', message: 'Invalid request path.' });
      return;
    }
    const url = new URL(req.url, 'http://' + req.headers.host);
    try {
      if (url.pathname === '/healthz' && req.method === 'GET') {
        json(res, 200, { status: 'ok', runtimeConnected: false });
        return;
      }
      if (url.pathname.startsWith('/api/')) {
        if (['POST', 'PUT', 'DELETE', 'PATCH'].includes(req.method ?? '') && !req.headers.origin) {
          json(res, 403, { code: 'ORIGIN_REQUIRED', message: 'A same-origin request is required.' });
          return;
        }
        if (url.pathname === '/api/session' && req.method === 'POST') {
          const existing = authenticated(req);
          if (existing) {
            sessions.set(existing, Date.now() + SESSION_TTL_MS);
            res.setHeader('Set-Cookie', `${COOKIE}=${existing}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=43200`);
          } else {
            for (const [key, expiry] of sessions) if (expiry <= Date.now()) sessions.delete(key);
            if (sessions.size >= 256) {
              json(res, 429, { code: 'SESSION_LIMIT', message: 'Too many local sessions.' });
              return;
            }
            const token = randomBytes(32).toString('hex');
            sessions.set(token, Date.now() + SESSION_TTL_MS);
            res.setHeader('Set-Cookie', `${COOKIE}=${token}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=43200`);
          }
          json(res, 200, { status: 'connected', runtimeConnected: false });
          return;
        }
        if (!authenticated(req)) {
          json(res, 401, { code: 'SESSION_REQUIRED', message: 'Reconnect to the local service.' });
          return;
        }
        if (url.pathname === '/api/workspace' && req.method === 'GET') {
          json(res, 200, store.snapshot());
          return;
        }
        if (url.pathname === '/api/queue' && req.method === 'GET') {
          json(res, 200, { dispatches: store.queue() });
          return;
        }
        if (url.pathname.startsWith('/api/context/') && req.method === 'GET') {
          const id = decodePathSegment(url.pathname.slice('/api/context/'.length));
          if (!/^[a-zA-Z0-9-]{16,80}$/.test(id)) throw new DeckError('INVALID_COMMAND', 'Invalid context reference.');
          json(res, 200, store.context(id));
          return;
        }
        const changesMatch = /^\/api\/tasks\/([^/]+)\/changes$/.exec(url.pathname);
        if (changesMatch && req.method === 'GET') {
          const taskId = decodePathSegment(changesMatch[1]);
          if (!/^[A-Za-z0-9-]{1,80}$/.test(taskId)) throw new DeckError('INVALID_COMMAND', 'Invalid task reference.');
          json(res, 200, store.taskChanges(taskId));
          return;
        }
        const indexMatch = /^\/api\/projects\/([^/]+)\/index$/.exec(url.pathname);
        if (indexMatch && req.method === 'GET') {
          const projectId = decodePathSegment(indexMatch[1]);
          if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(projectId)) throw new DeckError('INVALID_COMMAND', 'Invalid project reference.');
          json(res, 200, store.projectIndex(projectId));
          return;
        }
        if (url.pathname === '/api/events' && req.method === 'GET') {
          if (streams.size >= MAX_STREAMS) {
            json(res, 429, { code: 'STREAM_LIMIT', message: 'Too many active event streams.' });
            return;
          }
          const initialVersion = store.snapshot().version;
          req.socket.setTimeout(0);
          res.setTimeout(0);
          res.writeHead(200, {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-store',
            Connection: 'keep-alive',
            'X-Accel-Buffering': 'no',
          });
          res.write(`data: ${JSON.stringify({ version: initialVersion })}\n\n`);
          streams.add(res);
          const timer = setInterval(() => {
            if (res.destroyed || res.writableEnded) {
              clearInterval(timer);
              streams.delete(res);
              return;
            }
            try {
              res.write(': heartbeat\n\n');
            } catch {
              clearInterval(timer);
              streams.delete(res);
            }
          }, 15000);
          timer.unref();
          const cleanup = () => {
            clearInterval(timer);
            streams.delete(res);
          };
          req.on('close', cleanup);
          res.on('close', cleanup);
          return;
        }
        if (url.pathname === '/api/commands' && req.method === 'POST') {
          if (!req.headers['content-type']?.startsWith('application/json')) {
            json(res, 415, { code: 'JSON_REQUIRED', message: 'Use application/json.' });
            return;
          }
          const contentLength = Number(req.headers['content-length']);
          if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
            json(res, 413, { code: 'BODY_TOO_LARGE', message: 'Request exceeds 256 KiB.' });
            req.resume();
            return;
          }
          const chunks: Buffer[] = [];
          let size = 0;
          for await (const chunk of req) {
            size += chunk.length;
            if (size > MAX_BODY_BYTES) {
              json(res, 413, { code: 'BODY_TOO_LARGE', message: 'Request exceeds 256 KiB.' });
              req.resume();
              return;
            }
            chunks.push(Buffer.from(chunk));
          }
          let input: unknown;
          try {
            input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          } catch {
            throw new DeckError('INVALID_COMMAND', 'Invalid JSON body.');
          }
          const snapshot = store.command(input);
          json(res, 200, snapshot);
          if (!snapshot.duplicate) {
            const payload = `data: ${JSON.stringify({ version: snapshot.version })}\n\n`;
            for (const stream of streams) {
              if (stream.destroyed || stream.writableEnded) {
                streams.delete(stream);
                continue;
              }
              try {
                stream.write(payload);
              } catch {
                streams.delete(stream);
              }
            }
          }
          return;
        }
        json(res, 404, { code: 'NOT_FOUND', message: 'Unknown API route.' });
        return;
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405);
        res.end();
        return;
      }
      if (!options.assets || !existsSync(options.assets)) {
        json(res, 503, { code: 'UI_NOT_BUILT', message: 'Run npm run build, or use npm run dev for the development UI.' });
        return;
      }
      const root = realpathSync(options.assets);
      const decodedPath = decodePathSegment(url.pathname);
      const candidate = resolve(root, '.' + decodedPath);
      if (!candidate.startsWith(root + sep) && candidate !== root) {
        res.writeHead(404);
        res.end();
        return;
      }
      const hasFile = existsSync(candidate) && statSync(candidate).isFile();
      if (!hasFile && extname(candidate) !== '') {
        res.writeHead(404);
        res.end();
        return;
      }
      const target = hasFile ? realpathSync(candidate) : resolve(root, 'index.html');
      if (!target.startsWith(root + sep) || !existsSync(target)) {
        res.writeHead(404);
        res.end();
        return;
      }
      const types: Record<string, string> = {
        '.html': 'text/html; charset=utf-8',
        '.js': 'text/javascript; charset=utf-8',
        '.css': 'text/css; charset=utf-8',
        '.svg': 'image/svg+xml',
        '.png': 'image/png',
        '.ico': 'image/x-icon',
        '.woff2': 'font/woff2',
        '.json': 'application/json; charset=utf-8',
      };
      res.writeHead(200, {
        'Content-Type': types[extname(target)] ?? 'application/octet-stream',
        'Cache-Control': 'no-cache',
        'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
      });
      res.end(req.method === 'HEAD' ? undefined : readFileSync(target));
    } catch (error) {
      if (res.headersSent) {
        res.end();
        return;
      }
      const safe = error instanceof DeckError ? error : new DeckError('SERVICE_ERROR', 'Local service could not complete this request. No raw diagnostics were logged.');
      const conflictCodes = [
        'VERSION_CONFLICT',
        'IDEMPOTENCY_CONFLICT',
        'HANDOFF_REQUIRED',
        'REOPEN_REQUIRED',
        'PENDING_INSTRUCTIONS',
        'TASK_BLOCKED',
        'TRANSITION_REJECTED',
        'ACCOUNT_REQUIRED',
        'SAME_ACCOUNT',
        'NOT_QUEUED',
        'GIT_NO_COMMITS',
        'WORKTREE_DIRTY',
        'REPO_IN_USE',
        'PROJECT_BUSY',
        'LAST_PROJECT',
        'NO_LINKED_REPO',
        'WORKTREE_NOT_FOUND',
        'PROJECT_EXISTS',
      ];
      const status = conflictCodes.includes(safe.code)
        ? 409
        : ['TASK_NOT_FOUND', 'CONTEXT_NOT_FOUND', 'PROJECT_NOT_FOUND'].includes(safe.code)
          ? 404
          : ['SERVICE_ERROR', 'UNSAFE_DB', 'DB_VERSION', 'DATA_INVALID'].includes(safe.code)
            ? 500
            : 400;
      json(res, status, { code: safe.code, message: safe.message });
    }
  });
  server.requestTimeout = 10000;
  server.headersTimeout = 10000;
  return {
    server,
    store,
    close: async () => {
      for (const stream of streams) stream.end();
      streams.clear();
      server.closeIdleConnections();
      if (server.listening) await new Promise<void>((resolve, reject) => server.close(error => (error ? reject(error) : resolve())));
      store.close();
      sessions.clear();
    },
  };
}
