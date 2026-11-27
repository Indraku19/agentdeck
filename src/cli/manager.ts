import { randomUUID } from 'node:crypto';
import { realpathSync, statSync } from 'node:fs';
import { Cmux } from './cmux.ts';
import type { Target } from './cmux.ts';
import { Store } from './cli-store.ts';
import type { Session } from './cli-store.ts';
import { candidateCommand } from './poc.ts';
import { prepareProfile, profilePaths } from '../core/profiles.ts';
import { DeckError } from '../core/errors.ts';

export class Manager {
  root: string;
  store: Store;
  cmux: Cmux;
  agy: string;
  constructor(root: string, store: Store, cmux: Cmux, agy: string) { this.root=root; this.store=store; this.cmux=cmux; this.agy=agy; }
  start(profile: string, options: { experimental: boolean; cwd?: string; promptFile?: string }) {
    if (!options.experimental) throw new DeckError('EXPERIMENT_REQUIRED', 'Authentication isolation is unverified. Use --experimental for manual testing only.');
    prepareProfile(this.root, profile);
    const cwd = realpathSync(options.cwd ?? profilePaths(this.root, profile).workspace);
    if (!statSync(cwd).isDirectory()) throw new DeckError('INVALID_CWD', 'Workspace must be a directory.');
    let promptFile: string | undefined;
    if (options.promptFile) {
      promptFile = realpathSync(options.promptFile);
      const stat = statSync(promptFile);
      if (!stat.isFile() || stat.size === 0 || stat.size > 65536) throw new DeckError('INVALID_PROMPT_FILE','Prompt file must be nonempty and at most 64 KiB.');
    }
    const command = candidateCommand(this.root, profile, this.agy, { cwd, promptFile });
    this.cmux.preflight(); // No reservation or launch when socket access is denied.
    const id = randomUUID();
    this.store.reserve(id, profile, cwd);
    try { return this.store.bind(id, this.cmux.create(id,cwd,command)); }
    catch (error) { this.store.state(id,'unknown'); throw error; }
  }
  private ownedTarget(session: Session): Target {
    if (!session.workspace_id || !session.window_id || !session.surface_id || !['workspace-open','unknown'].includes(session.state)) throw new DeckError('NO_TARGET','Session has no confirmed cmux target. Inspect cmux manually.');
    const item = this.cmux.workspaces(session.window_id).find(item => item.id.toLowerCase() === session.workspace_id!.toLowerCase());
    if (!item || item.title !== `AgentDeck:${session.id}`) throw new DeckError('OWNERSHIP_MISMATCH','Workspace is missing or its title changed. Refusing to control an unconfirmed target.');
    return {workspaceId:session.workspace_id,windowId:session.window_id,surfaceId:session.surface_id};
  }
  focus(id: string) {
    const session=this.store.session(id);
    this.cmux.action('select',this.ownedTarget(session));
    return session;
  }
  stop(id: string) {
    const session=this.store.session(id);
    const target=this.ownedTarget(session);
    try { this.cmux.action('close',target); return this.store.state(id,'closed'); }
    catch (error) { this.store.state(id,'unknown'); throw error; }
  }
  reconcile() {
    for (const session of this.store.sessions()) {
      if (!['launching','workspace-open','unknown'].includes(session.state)) continue;
      if (!session.window_id || !session.workspace_id) { this.store.state(session.id,'unknown'); continue; }
      try {
        const item=this.cmux.workspaces(session.window_id).find(item=>item.id.toLowerCase()===session.workspace_id!.toLowerCase());
        this.store.state(session.id,!item?'closed':item.title===`AgentDeck:${session.id}`?'workspace-open':'unknown');
      } catch { this.store.state(session.id,'unknown'); }
    }
    return this.store.sessions();
  }
}
