# Technical specification v0.1

> Historical Phase 0 / experimental CLI specification. See [architecture](architecture.md) for the current web service, SQLite workspace store, and LangGraph runtime.

Status: Phase 0 with an experimental CLI core built under user direction; subsequent live regressions remain manual. The production MVP schema below is not a guarantee of provider support or isolation.

## Runtime and interfaces

Node 24+ native TypeScript type stripping; `npm run build` runs `tsc --noEmit` alongside web checks because the Node runtime executes `.ts` directly. Zero external CLI runtime dependencies; SQLite uses `node:sqlite`. CLI subcommands: `doctor`, `init`, `plan`, `profiles`, `profile-add`, `start`, `sessions`, `focus`, `stop`, `reconcile`, and `resolve-unknown`. Profile IDs are aliases matching `[a-z][a-z0-9-]{0,31}` without email addresses; defaults are `account-a` and `account-b`. Prototype data lives in repository-local `.agentdeck` (gitignored), with `0700` directory mode and `0600` DB mode. Future packaging target: `~/Library/Application Support/AgentDeck`.

Auth adapters must expose an `independentSessions` capability with version and evidence, and status `unverified|verified|collision|expired`. No adapter may claim `verified` merely because a token file exists. When official identity cannot be read programmatically, display manual verification and never claim cryptographic identity validation.

The cmux adapter uses `execFile`/`spawn` with explicit argv arrays for the CLI. The only shell string required is the initial terminal command, with every value POSIX-quoted. Custom shell flags and directly interpolated prompts are rejected. Initial commands never carry secrets; because cmux may persist initial command/session environments, tokens must never be placed there.

Optional initial prompt prototype: `start --prompt-file <path>` validates a non-empty regular file ≤64 KiB, then the shell reads the file into a local variable and passes `--prompt-interactive` to the official `agy` CLI. The file is not copied into the DB or logs; its contents may appear in provider argv or provider history, and the user keeps the file available until the process starts. There is no live terminal text injection, streaming status, or delivery acknowledgment. If provider login blocks the prompt, delivery status remains `unknown`. ACP is a future option for structured events. Dangerous permission bypasses are prohibited.

## Prototype SQLite implementation

Actual schema in the experimental CLI store (`user_version 1`): `profiles(id, auth_state)` with `auth_state` initially `unverified`; `sessions(id, profile_id, cwd, workspace_id, window_id, surface_id, state, created_at, updated_at)`. States: `launching`, `workspace-open`, `closed`, `failed`, `unknown`. `BEGIN IMMEDIATE` guards the two-slot check and `INSERT`; a partial unique index prevents two active reservations per profile. Uses default rollback journal rather than WAL, storing no raw event payloads or prompts.

Failed socket preflight before reservation creates no session. A create timeout or malformed response after reservation yields `unknown` and is not retried automatically. `focus` and `stop` verify UUID and title ownership on the recorded window. `reconcile` checks workspace existence rather than process readiness. `resolve-unknown --confirmed-closed` is an explicit manual confirmation to release a reservation after the workspace/process has closed; it neither launches nor stops an agent and does not verify auth.

## Production SQLite metadata schema (planned draft, not prototype schema)

```sql
PRAGMA foreign_keys = ON;
CREATE TABLE profiles (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  root_path TEXT NOT NULL UNIQUE,
  backend TEXT NOT NULL,
  auth_state TEXT NOT NULL CHECK(auth_state IN ('unverified','verified','collision','expired')),
  verified_version TEXT,
  verified_at TEXT
);
CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES profiles(id),
  workspace_path TEXT NOT NULL,
  cmux_workspace_id TEXT UNIQUE,
  cmux_surface_id TEXT UNIQUE,
  conversation_id TEXT,
  state TEXT NOT NULL CHECK(state IN ('launching','running','waiting-user','exited','failed','unknown')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE dispatches (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id),
  state TEXT NOT NULL CHECK(state IN ('pending','sent','acknowledged','unknown','failed')),
  created_at TEXT NOT NULL
);
```

No token columns, raw auth payloads, emails, arbitrary JSON events, raw commands, or outputs are stored. Prompt hashes are omitted by default to avoid fingerprinting sensitive text. Migrations are versioned and transactional; DB corruption never triggers automatic login or token re-import.

## Environment and paths

The PoC uses a strict allowlist: system `PATH` plus standard Homebrew/macOS toolchain prefixes, `TERM`, `LANG`, `HOME`, `GEMINI_HOME`, XDG config/cache, and updater suppression. An absolute `agy` executable path is resolved. Arbitrary `PATH` entries, API keys, proxies, `NODE_OPTIONS`, LS address/CSRF variables, and conversation/project IDs are not inherited. Custom toolchain paths, git configs, and SSH credentials are not auto-imported, and global machine environments are left untouched.

Private directories (`0700`) and symlink rejection reduce path errors, though they do not protect against a malicious process running under the same OS UID or symlink races. `doctor` does not inspect user credential directories. Logs record only event codes and session IDs; subprocess stderr is never written raw because process errors may contain tokens or URLs.

## Verification

Automated tests cover: profile permissions/paths, environment secret exclusion, literal shell escaping, symlink refusal, unverified plan gating, SQLite persistence and cross-connection reservations, owned focus/stop, capacity limits, uncertain launches without duplicate retries, reconciliation, real POSIX prompt argument handling, executable stub transport, and CLI native TypeScript smoke checks. Real acceptance requires running the two-account protocol, live cmux sessions, verified identity sources, refresh/restart checks, and resource measurements; unit/integration stubs do not replace live acceptance.

## Version policy

Pin source commit references, `agy` versions, and `cmux` versions in evidence records. Changes in `agy`/provider auth semantics reset feasibility to `unverified` until re-verified by isolation smoke tests. AgentDeck never invokes auto-update while managing sessions.
