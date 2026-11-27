import { DatabaseSync } from 'node:sqlite';
import { chmodSync, closeSync, lstatSync, openSync } from 'node:fs';
import { join } from 'node:path';
import { privateDirectory, profilePaths } from '../core/profiles.ts';
import { DeckError } from '../core/errors.ts';

export type SessionState = 'launching' | 'workspace-open' | 'closed' | 'failed' | 'unknown';
export type Session = { id: string; profile_id: string; cwd: string; workspace_id: string | null; window_id: string | null; surface_id: string | null; state: SessionState; created_at: string; updated_at: string };

export class Store {
  db: DatabaseSync;
  constructor(root: string) {
    privateDirectory(root);
    const path = join(root, 'metadata.db');
    try {
      const stat = lstatSync(path);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1) throw new DeckError('UNSAFE_DB', 'Unsafe metadata database path.');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      closeSync(openSync(path, 'wx', 0o600));
    }
    chmodSync(path, 0o600);
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA journal_mode=DELETE;');
    const version = Number((this.db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version);
    if (version > 1) { this.db.close(); throw new DeckError('DB_VERSION', 'Database is newer than this AgentDeck version.'); }
    if (version === 0) this.db.exec(`
      BEGIN IMMEDIATE;
      CREATE TABLE IF NOT EXISTS profiles(id TEXT PRIMARY KEY, auth_state TEXT NOT NULL DEFAULT 'unverified' CHECK(auth_state='unverified'));
      CREATE TABLE IF NOT EXISTS sessions(
        id TEXT PRIMARY KEY, profile_id TEXT NOT NULL REFERENCES profiles(id), cwd TEXT NOT NULL,
        workspace_id TEXT UNIQUE, window_id TEXT, surface_id TEXT UNIQUE,
        state TEXT NOT NULL CHECK(state IN ('launching','workspace-open','closed','failed','unknown')),
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS one_session_per_profile ON sessions(profile_id) WHERE state IN ('launching','workspace-open','unknown');
      PRAGMA user_version=1;
      COMMIT;
    `);
  }
  close() { this.db.close(); }
  addProfile(id: string) {
    profilePaths('/validation-only', id);
    this.db.prepare('INSERT OR IGNORE INTO profiles(id) VALUES(?)').run(id);
  }
  profiles() { return this.db.prepare('SELECT id, auth_state FROM profiles ORDER BY id').all(); }
  sessions() { return this.db.prepare('SELECT * FROM sessions ORDER BY created_at, id').all() as Session[]; }
  session(id: string) {
    const row = this.db.prepare('SELECT * FROM sessions WHERE id=?').get(id) as Session | undefined;
    if (!row) throw new DeckError('SESSION_NOT_FOUND', 'Session is not owned by this AgentDeck registry.');
    return row;
  }
  reserve(id: string, profile: string, cwd: string) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      if (!this.db.prepare('SELECT id FROM profiles WHERE id=?').get(profile)) throw new DeckError('PROFILE_NOT_FOUND', 'Register the profile first.');
      if (this.db.prepare("SELECT id FROM sessions WHERE profile_id=? AND state IN ('launching','workspace-open','unknown')").get(profile)) throw new DeckError('PROFILE_BUSY', 'Profile already has a reserved session. Reconcile or close it before starting another.');
      const count = Number((this.db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE state IN ('launching','workspace-open','unknown')").get() as { n: number }).n);
      if (count >= 2) throw new DeckError('CAPACITY', 'Two managed sessions are already reserved. Close one before starting another.');
      const now = new Date().toISOString();
      this.db.prepare("INSERT INTO sessions(id,profile_id,cwd,state,created_at,updated_at) VALUES(?,?,?,'launching',?,?)").run(id, profile, cwd, now, now);
      this.db.exec('COMMIT');
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  bind(id: string, target: { workspaceId: string; windowId: string; surfaceId: string }) {
    this.db.prepare("UPDATE sessions SET workspace_id=?,window_id=?,surface_id=?,state='workspace-open',updated_at=? WHERE id=? AND state='launching'").run(target.workspaceId,target.windowId,target.surfaceId,new Date().toISOString(),id);
    return this.session(id);
  }
  state(id: string, state: SessionState) {
    this.db.prepare('UPDATE sessions SET state=?,updated_at=? WHERE id=?').run(state,new Date().toISOString(),id);
    return this.session(id);
  }
}
