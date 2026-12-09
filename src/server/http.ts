import { object, keys } from "./validation.ts";
import { previewSkill } from "./skills.ts";
import type { SkillImportSource } from "../../shared/types/skills.ts";
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { extname, resolve, sep } from 'node:path';
import type { Cmux } from '../cli/cmux.ts';
import { DeckError } from '../core/errors.ts';
import { deleteAccountApiKey } from '../core/secrets.ts';
import { MultiProviderAdapter } from '../runtime/providers/multi-adapter.ts';
import type { RuntimeAdapter } from '../runtime/providers/agy-adapter.ts';
import { WorkspaceRuntime } from '../runtime/runtime.ts';
import type { QuotaFetcher } from '../runtime/providers/agy-quota.ts';
import type { ModelFetcher } from '../runtime/providers/provider-models.ts';
import { pickFolderFromFinder } from '../fs/picker.ts';
import type { FolderPicker } from '../fs/picker.ts';
import { WorkspaceStore } from './store.ts';
import {
  parseAccountApiKeyBody,
  parseCheckRunBody,
  parseDispatchItem,
  parseDispatchParallelBody,
  parseInterruptBody,
  parseLoginCancelBody,
  parseLoginCompleteBody,
  parseLoginLaunchBody,
  parseLoginStartBody,
  parsePickFolderBody,
  parseProbeModelsBody,
  parseRoomDelegateBody,
  parseRoomMessageBody,
} from './validation.ts';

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

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  if (!req.headers['content-type']?.startsWith('application/json')) {
    throw new DeckError('JSON_REQUIRED', 'Use application/json.');
  }
  const contentLength = Number(req.headers['content-length']);
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    req.resume();
    throw new DeckError('BODY_TOO_LARGE', 'Request exceeds 256 KiB.');
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      req.resume();
      throw new DeckError('BODY_TOO_LARGE', 'Request exceeds 256 KiB.');
    }
    chunks.push(Buffer.from(chunk));
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new DeckError('INVALID_COMMAND', 'Invalid JSON body.');
  }
}

export function createWorkspaceService(options: {
  root: string;
  development?: boolean;
  assets?: string;
  devOrigins?: string[];
  allowedRepoRoots?: string[];
  runtimeAdapter?: RuntimeAdapter;
  agyPath?: string | null;
  claudePath?: string | null;
  codexPath?: string | null;
  quotaFetcher?: QuotaFetcher;
  modelFetcher?: ModelFetcher;
  fetchFn?: typeof fetch;
  folderPicker?: FolderPicker;
  loginDeadlineMs?: number;
  checkTimeoutMs?: number;
  cmuxFactory?: (binary: string) => Cmux;
}) {
  const store = new WorkspaceStore(options.root, { allowedRepoRoots: options.allowedRepoRoots });
  const sessions = new Map<string, number>();
  const streams = new Set<ServerResponse>();
  const folderPicker = options.folderPicker ?? pickFolderFromFinder;
  let pickerBusy = false;
  let skillImportBusy = false;

  const writeStreamPayload = (payload: string) => {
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
  };

  const broadcastVersion = (version: number) => {
    writeStreamPayload(`data: ${JSON.stringify({ version })}\n\n`);
  };

  const broadcastRuntime = () => {
    const version = store.snapshot().version;
    writeStreamPayload(`data: ${JSON.stringify({ version, runtimeEvent: true })}\n\n`);
  };

  const adapter =
    options.runtimeAdapter ??
    new MultiProviderAdapter({
      dataRoot: store.root,
      agyPath: options.agyPath,
      claudePath: options.claudePath,
      codexPath: options.codexPath,
      fetchFn: options.fetchFn,
    });
  const runtime = new WorkspaceRuntime({
    store,
    adapter,
    agyPath: options.agyPath,
    claudePath: options.claudePath,
    codexPath: options.codexPath,
    quotaFetcher: options.quotaFetcher,
    modelFetcher: options.modelFetcher,
    fetchFn: options.fetchFn,
    loginDeadlineMs: options.loginDeadlineMs,
    checkTimeoutMs: options.checkTimeoutMs,
    cmuxFactory: options.cmuxFactory,
    onStateChange: broadcastVersion,
    onRuntimeChange: broadcastRuntime,
  });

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
    let url: URL;
    try {
      url = new URL(req.url, 'http://' + req.headers.host);
    } catch {
      json(res, 400, { code: 'INVALID_COMMAND', message: 'Invalid request path.' });
      return;
    }
    try {
      if (url.pathname === '/healthz' && req.method === 'GET') {
        const status = runtime.status();
        json(res, 200, { status: 'ok', runtimeConnected: status.connected, agyAvailable: status.agyAvailable, activeRuns: status.activeRuns.length });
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
          const status = runtime.status();
          json(res, 200, { status: 'connected', runtimeConnected: status.connected });
          return;
        }
        const sessionToken = authenticated(req);
        if (!sessionToken) {
          json(res, 401, { code: 'SESSION_REQUIRED', message: 'Reconnect to the local service.' });
          return;
        }
        const studioSource = /^\/api\/projects\/([^/]+)\/studio\/divisions\/([^/]+)\/messages\/([^/]+)$/.exec(url.pathname);
        if(studioSource && req.method==='GET') {
          const projectId=decodePathSegment(studioSource[1]),divisionId=decodePathSegment(studioSource[2]),messageId=decodePathSegment(studioSource[3]);
          const binding=store.snapshot().state.studio?.bindings.find(b=>b.projectId===projectId&&b.divisionId===divisionId);
          if(!binding)throw new DeckError('NOT_FOUND','Division not found.');
          json(res,200,{message:store.findRoomMessage(projectId,binding.roomId,messageId)});return;
        }
        const studioExport = /^\/api\/projects\/([^/]+)\/studio\/results\/([^/]+)\/versions\/(\d+)$/.exec(url.pathname);
        if(studioExport && req.method === 'GET') {
          const projectId=decodePathSegment(studioExport[1]), resultId=decodePathSegment(studioExport[2]), version=Number(studioExport[3]);
          const result=store.snapshot().state.studio?.results.find(r=>r.id===resultId&&r.projectId===projectId);
          const document=result?.versions.find(v=>v.version===version);
          if(!document)throw new DeckError('NOT_FOUND','Result version not found.');
          res.writeHead(200,{'Content-Type':'text/markdown; charset=utf-8','Content-Disposition':`attachment; filename="document-v${version}.md"`,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
          res.end(document.content);return;
        }
        const studioRead = /^\/api\/projects\/([^/]+)\/studio$/.exec(url.pathname);
        if(studioRead && req.method === 'GET') {
          const projectId=decodePathSegment(studioRead[1]), state=store.snapshot().state;
          if(!state.projects.some(p=>p.id===projectId))throw new DeckError('NOT_FOUND','Project not found.');
          const studio=state.studio!, divisionId=url.searchParams.get('divisionId'), kind=url.searchParams.get('kind'), query=(url.searchParams.get('q')??'').toLowerCase();
          const offset=Number(url.searchParams.get('offset')??0),limit=Number(url.searchParams.get('limit')??50);
          if(!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(limit)||limit<1||limit>200)throw new DeckError('INVALID_COMMAND','Invalid pagination.');
          if(divisionId&&!studio.bindings.some(b=>b.projectId===projectId&&b.divisionId===divisionId))throw new DeckError('NOT_FOUND','Division not found.');
          const records=studio.records.filter(r=>r.projectId===projectId&&(!divisionId||r.divisionId===divisionId)&&(!kind||r.kind===kind)&&(url.searchParams.get('archived')==='true'?r.archived:!r.archived)&&(!url.searchParams.get('status')||r.status===url.searchParams.get('status'))&&(!url.searchParams.get('initiativeId')||r.initiativeId===url.searchParams.get('initiativeId'))&&r.title.toLowerCase().includes(query));
          json(res,200,{records:records.slice(offset,offset+limit),total:records.length,offset,limit});return;
        }
        if (url.pathname === '/api/workspace' && req.method === 'GET') {
          const snap = store.snapshot();
          json(res, 200, { ...snap, runtime: runtime.status() });
          return;
        }
        if (url.pathname === '/api/runtime/status' && req.method === 'GET') {
          json(res, 200, runtime.status());
          return;
        }
        if (url.pathname === '/api/skills/preview' && req.method === 'POST') {
          const source = object(await readJsonBody(req));
          keys(source, source.kind === 'local' ? ['kind', 'path'] : ['kind', 'url']);
          if ((source.kind !== 'local' && source.kind !== 'github') || typeof source[source.kind === 'local' ? 'path' : 'url'] !== 'string') throw new DeckError('INVALID_SKILL', 'Choose a skill folder or GitHub URL.');
          if (skillImportBusy) throw new DeckError('SKILL_IMPORT_BUSY', 'Another skill preview is running. Try again when it finishes.');
          skillImportBusy = true;
          try { json(res, 200, await previewSkill(source as SkillImportSource, { allowedRoots: store.allowedRepoRoots, fetchFn: options.fetchFn })); }
          finally { skillImportBusy = false; }
          return;
        }
        if (url.pathname === '/api/fs/pick-folder' && req.method === 'POST') {
          if (pickerBusy) {
            throw new DeckError('PICKER_BUSY', 'Finder folder picker is already open.');
          }
          const body = parsePickFolderBody(await readJsonBody(req));
          pickerBusy = true;
          try {
            const result = await folderPicker({
              defaultPath: body.defaultPath,
              allowedRepoRoots: store.allowedRepoRoots,
            });
            json(res, 200, result);
          } finally {
            pickerBusy = false;
          }
          return;
        }
        if (url.pathname === '/api/providers/probe-models' && req.method === 'POST') {
          const body = parseProbeModelsBody(await readJsonBody(req));
          json(res, 200, await runtime.probeProviderModels(body));
          return;
        }
        if (url.pathname === '/api/accounts/quota/refresh' && req.method === 'POST') {
          const liveQuotaByAccount = await runtime.refreshAccountQuota();
          json(res, 200, { liveQuotaByAccount, runtime: runtime.status() });
          return;
        }
        const accountApiKeyMatch = /^\/api\/accounts\/([^/]+)\/api-key$/.exec(url.pathname);
        if (accountApiKeyMatch && req.method === 'POST') {
          const accountId = decodePathSegment(accountApiKeyMatch[1]);
          if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(accountId)) throw new DeckError('INVALID_COMMAND', 'Invalid account ID.');
          const body = parseAccountApiKeyBody(await readJsonBody(req));
          json(res, 200, await runtime.configureAccountApiKey(accountId, body));
          return;
        }
        const accountModelsMatch = /^\/api\/accounts\/([^/]+)\/models$/.exec(url.pathname);
        if (accountModelsMatch && req.method === 'GET') {
          const accountId = decodePathSegment(accountModelsMatch[1]);
          if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(accountId)) throw new DeckError('INVALID_COMMAND', 'Invalid account ID.');
          json(res, 200, await runtime.listAccountModels(accountId));
          return;
        }
        const accountQuotaMatch = /^\/api\/accounts\/([^/]+)\/quota\/refresh$/.exec(url.pathname);
        if (accountQuotaMatch && req.method === 'POST') {
          const accountId = decodePathSegment(accountQuotaMatch[1]);
          if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(accountId)) throw new DeckError('INVALID_COMMAND', 'Invalid account ID.');
          const liveQuotaByAccount = await runtime.refreshAccountQuota(accountId);
          json(res, 200, { liveQuotaByAccount, runtime: runtime.status() });
          return;
        }
        const loginActionMatch = /^\/api\/accounts\/([^/]+)\/login\/(launch|start|status|complete|cancel)$/.exec(url.pathname);
        if (loginActionMatch) {
          const accountId = decodePathSegment(loginActionMatch[1]);
          if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(accountId)) throw new DeckError('INVALID_COMMAND', 'Invalid account ID.');
          const action = loginActionMatch[2];
          if (action === 'launch' && req.method === 'POST') {
            const body = req.headers['content-type'] ? parseLoginLaunchBody(await readJsonBody(req)) : {};
            json(res, 200, runtime.launchOfficialLogin(accountId, body));
            return;
          }
          if (action === 'start' && req.method === 'POST') {
            const body = req.headers['content-type'] ? parseLoginStartBody(await readJsonBody(req)) : {};
            json(res, 200, await runtime.startOfficialLogin(accountId, sessionToken, body));
            return;
          }
          if (action === 'status' && req.method === 'GET') {
            json(res, 200, { flow: runtime.getOfficialLoginStatus(accountId, sessionToken) });
            return;
          }
          if (action === 'complete' && req.method === 'POST') {
            const body = parseLoginCompleteBody(await readJsonBody(req));
            json(res, 200, await runtime.completeOfficialLogin(accountId, sessionToken, body.flowId, body.answer));
            return;
          }
          if (action === 'cancel' && req.method === 'POST') {
            const body = parseLoginCancelBody(await readJsonBody(req));
            json(res, 200, await runtime.cancelOfficialLogin(accountId, sessionToken, body.flowId));
            return;
          }
        }
        if (url.pathname === '/api/runtime/dispatch' && req.method === 'POST') {
          const input = parseDispatchItem(await readJsonBody(req));
          const run = runtime.dispatch(input);
          json(res, 200, { run, runtime: runtime.status() });
          return;
        }
        if (url.pathname === '/api/runtime/dispatch-parallel' && req.method === 'POST') {
          const items = parseDispatchParallelBody(await readJsonBody(req));
          const runs = runtime.dispatchParallel(items);
          json(res, 200, { runs, runtime: runtime.status() });
          return;
        }
        const stopMatch = /^\/api\/runtime\/runs\/([^/]+)\/stop$/.exec(url.pathname);
        if (stopMatch && req.method === 'POST') {
          const runId = decodePathSegment(stopMatch[1]);
          if (!/^[a-zA-Z0-9-]{16,80}$/.test(runId)) throw new DeckError('INVALID_COMMAND', 'Invalid run ID.');
          json(res, 200, runtime.stopRun(runId));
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
        const interruptMatch = /^\/api\/tasks\/([^/]+)\/interrupt$/.exec(url.pathname);
        if (interruptMatch && req.method === 'POST') {
          const taskId = decodePathSegment(interruptMatch[1]);
          if (!/^[A-Za-z0-9-]{1,80}$/.test(taskId)) throw new DeckError('INVALID_COMMAND', 'Invalid task reference.');
          const body = parseInterruptBody(await readJsonBody(req));
          const result = await runtime.interruptTask(taskId, body.text);
          json(res, 200, { ...result, workspace: { ...store.snapshot(), runtime: runtime.status() } });
          return;
        }
        const checksMatch = /^\/api\/tasks\/([^/]+)\/checks$/.exec(url.pathname);
        if (checksMatch && req.method === 'GET') {
          const taskId = decodePathSegment(checksMatch[1]);
          if (!/^[A-Za-z0-9-]{1,80}$/.test(taskId)) throw new DeckError('INVALID_COMMAND', 'Invalid task reference.');
          json(res, 200, { checks: store.taskChecks(taskId) });
          return;
        }
        const runCheckMatch = /^\/api\/tasks\/([^/]+)\/checks\/run$/.exec(url.pathname);
        if (runCheckMatch && req.method === 'POST') {
          const taskId = decodePathSegment(runCheckMatch[1]);
          if (!/^[A-Za-z0-9-]{1,80}$/.test(taskId)) throw new DeckError('INVALID_COMMAND', 'Invalid task reference.');
          const body = parseCheckRunBody(await readJsonBody(req));
          const check = runtime.runTaskCheck(taskId, body.command);
          json(res, 200, { check, runtime: runtime.status() });
          return;
        }
        const stopCheckMatch = /^\/api\/runtime\/checks\/([^/]+)\/stop$/.exec(url.pathname);
        if (stopCheckMatch && req.method === 'POST') {
          const checkId = decodePathSegment(stopCheckMatch[1]);
          if (!/^[a-zA-Z0-9-]{16,80}$/.test(checkId)) throw new DeckError('INVALID_COMMAND', 'Invalid check ID.');
          const stopped = runtime.stopCheck(checkId);
          json(res, 200, { ...stopped, runtime: runtime.status() });
          return;
        }
        const workflowGetMatch = /^\/api\/projects\/([^/]+)\/workflow$/.exec(url.pathname);
        if (workflowGetMatch && req.method === 'GET') {
          const projectId = decodePathSegment(workflowGetMatch[1]);
          if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(projectId)) throw new DeckError('INVALID_COMMAND', 'Invalid project reference.');
          const overview = store.projectWorkflow(projectId);
          json(res, 200, {
            ...overview,
            schedulerActive: runtime.status().scheduler.activeProjectIds.includes(projectId),
          });
          return;
        }
        const workflowMatch = /^\/api\/projects\/([^/]+)\/workflow\/(step|start|pause)$/.exec(url.pathname);
        if (workflowMatch && req.method === 'POST') {
          const projectId = decodePathSegment(workflowMatch[1]);
          if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(projectId)) throw new DeckError('INVALID_COMMAND', 'Invalid project reference.');
          const action = workflowMatch[2];
          if (action === 'step') {
            const result = runtime.runWorkflowStep(projectId);
            json(res, 200, { result, runtime: runtime.status() });
            return;
          }
          if (action === 'start') {
            const result = runtime.startScheduler(projectId);
            json(res, 200, { result, runtime: runtime.status() });
            return;
          }
          runtime.pauseScheduler(projectId);
          json(res, 200, { paused: true, runtime: runtime.status() });
          return;
        }
        const artifactDownload = /^\/api\/tasks\/([^/]+)\/artifacts\/([a-zA-Z0-9-]{1,80})\/files\/(\d+)$/.exec(url.pathname);
        if (artifactDownload && req.method === 'GET') {
          const taskId = decodePathSegment(artifactDownload[1]);
          const { file, data } = store.artifactFile(taskId, artifactDownload[2], Number(artifactDownload[3]));
          res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="artifact"; filename*=UTF-8''${encodeURIComponent(file.path.split('/').at(-1)!)}`, 'X-Content-Type-Options': 'nosniff' });
          res.end(data);
          return;
        }
        const roomGetMatch = /^\/api\/projects\/([^/]+)\/(?:room|rooms\/([^/]+))$/.exec(url.pathname);
        if (roomGetMatch && req.method === 'GET') {
          const projectId = decodePathSegment(roomGetMatch[1]);
          if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(projectId)) throw new DeckError('INVALID_COMMAND', 'Invalid project reference.');
          json(res, 200, {
            messages: store.roomMessages(projectId, roomGetMatch[2] ? decodePathSegment(roomGetMatch[2]) : undefined),
            activeRoomTurns: runtime.status().activeRoomTurns.filter(t => t.projectId === projectId && t.roomId === store.requireRoom(projectId, roomGetMatch[2] ? decodePathSegment(roomGetMatch[2]) : undefined).id),
          });
          return;
        }
        const roomCreateTasksMatch = /^\/api\/projects\/([^/]+)\/(?:room|rooms\/([^/]+))\/messages\/([^/]+)\/create-tasks$/.exec(url.pathname);
        if (roomCreateTasksMatch && req.method === 'POST') {
          const projectId = decodePathSegment(roomCreateTasksMatch[1]);
          const roomId = store.requireRoom(projectId, roomCreateTasksMatch[2] ? decodePathSegment(roomCreateTasksMatch[2]) : undefined, true).id;
          const messageId = decodePathSegment(roomCreateTasksMatch[3]);
          if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(projectId)) throw new DeckError('INVALID_COMMAND', 'Invalid project reference.');
          if (!/^[a-zA-Z0-9-]{16,80}$/.test(messageId)) throw new DeckError('INVALID_COMMAND', 'Invalid message reference.');
          const created = await runtime.createTasksFromRoomMessage(projectId, messageId, roomId);
          json(res, 200, { ...created, workspace: { ...store.snapshot(), runtime: runtime.status() } });
          return;
        }
        const roomActionMatch = /^\/api\/projects\/([^/]+)\/(?:room|rooms\/([^/]+))\/(messages|delegate|stop|clear)$/.exec(url.pathname);
        if (roomActionMatch && req.method === 'POST') {
          const projectId = decodePathSegment(roomActionMatch[1]);
          if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(projectId)) throw new DeckError('INVALID_COMMAND', 'Invalid project reference.');
          const roomId = store.requireRoom(projectId, roomActionMatch[2] ? decodePathSegment(roomActionMatch[2]) : undefined, true).id;
          const action = roomActionMatch[3];
          if (action === 'messages') {
            const body = parseRoomMessageBody(await readJsonBody(req));
            const resPayload = await runtime.postRoomMessage(projectId, body.text, body.autoDelegate, roomId);
            json(res, 200, { ...resPayload, runtime: runtime.status() });
            return;
          }
          if (action === 'delegate') {
            const body = parseRoomDelegateBody(await readJsonBody(req));
            const resPayload = await runtime.delegateViaPmInRoom(projectId, body.goal, body.autoDelegate, roomId);
            json(res, 200, { ...resPayload, runtime: runtime.status() });
            return;
          }
          if (action === 'stop') {
            runtime.stopRoomTurns(projectId, roomId);
            json(res, 200, { stopped: true, runtime: runtime.status() });
            return;
          }
          runtime.clearRoomMessages(projectId, roomId);
          json(res, 200, { cleared: true, runtime: runtime.status() });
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
          const input = await readJsonBody(req);
          const preAction = (input as { action?: { type?: unknown; taskId?: unknown } })?.action;
          if (preAction?.type === 'task.delete' && typeof preAction.taskId === 'string') {
            const status = runtime.status();
            if (
              status.activeRuns.some(r => r.taskId === preAction.taskId) ||
              status.activeChecks.some(c => c.taskId === preAction.taskId)
            ) {
              throw new DeckError('TASK_BUSY', 'Stop the active run or check before deleting this task.');
            }
          }
          const beforeTaskIds = new Set(store.snapshot().state.tasks.map(t => t.id));
          let snapshot = store.command(input);
          if (!snapshot.duplicate) {
            const actionObj = (input as { action?: { type?: unknown; project?: unknown; goal?: unknown; accountId?: unknown } })?.action;
            if (actionObj?.type === 'account.delete' && typeof actionObj.accountId === 'string') {
              deleteAccountApiKey(store.root, actionObj.accountId);
            }
            if (
              actionObj?.type === 'plan.approve' &&
              typeof actionObj.project === 'string' &&
              typeof actionObj.goal === 'string'
            ) {
              const createdTasks = snapshot.state.tasks.filter(t => !beforeTaskIds.has(t.id));
              if (runtime.announcePlanDelegation(actionObj.project, actionObj.goal, createdTasks) !== null) {
                snapshot = { ...store.snapshot(), duplicate: false };
              }
            }
            runtime.onWorkspaceChanged();
            snapshot = { ...store.snapshot(), duplicate: false };
          }
          const envelope = { ...snapshot, runtime: runtime.status() };
          json(res, 200, envelope);
          if (!snapshot.duplicate) {
            broadcastVersion(snapshot.version);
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
        'AUTH_UNVERIFIED',
        'AUTH_COLLISION',
        'ACCOUNT_LIMITED',
        'ACCOUNT_BUSY',
        'ACCOUNT_IN_USE',
        'LAST_ACCOUNT',
        'TASK_BUSY',
        'WORKTREE_ACTIVE',
        'CAPACITY',
        'WORKDIR_COLLISION',
        'ACCOUNT_EXISTS',
        'AGENT_EXISTS',
        'AGENT_HANDLE_EXISTS',
        'LAST_AGENT',
        'LOGIN_IN_PROGRESS',
        'LOGIN_NOT_ACTIVE',
        'DEPENDENCY_CYCLE',
        'CHECK_BUSY',
        'CHECK_CAPACITY',
      ];
      const status =
        safe.code === 'JSON_REQUIRED'
          ? 415
          : safe.code === 'BODY_TOO_LARGE'
            ? 413
            : safe.code === 'RUNTIME_UNAVAILABLE'
              ? 503
              : conflictCodes.includes(safe.code)
                ? 409
                : ['TASK_NOT_FOUND', 'CONTEXT_NOT_FOUND', 'PROJECT_NOT_FOUND', 'ACCOUNT_NOT_FOUND', 'AGENT_NOT_FOUND', 'RUN_NOT_FOUND', 'CHECK_NOT_FOUND', 'NOT_FOUND'].includes(safe.code)
                  ? 404
                  : ['SERVICE_ERROR', 'UNSAFE_DB', 'DB_VERSION', 'DATA_INVALID'].includes(safe.code)
                    ? 500
                    : 400;
      json(res, status, { code: safe.code, message: safe.message });
    }
  });
  server.requestTimeout = 20000;
  server.headersTimeout = 10000;
  return {
    server,
    store,
    runtime,
    close: async () => {
      await runtime.close();
      for (const stream of streams) stream.end();
      streams.clear();
      server.closeIdleConnections();
      if (server.listening) await new Promise<void>((resolve, reject) => server.close(error => (error ? reject(error) : resolve())));
      store.close();
      sessions.clear();
    },
  };
}
