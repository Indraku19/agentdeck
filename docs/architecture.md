# Architecture

The [0.2.0 design and migration plan](plans/0.2.0-cross-functional-workflows.md) describes the target cross-functional workspace and tracks implemented packages. The modules below describe the current implementation.

AgentDeck is a local React/Vite application backed by a Node.js HTTP service and SQLite. The provider runtime coordinates task work and Team room turns; the experimental cmux session manager remains a separate CLI path.

```mermaid
flowchart LR
  Human[Human] --> UI[React workspace]
  UI --> API[Loopback HTTP service]
  API --> Store[(SQLite workspace state)]
  API --> Runtime[Shared runtime and account locks]
  Runtime --> PM[PM room coordination]
  PM --> Auto[Autonomous task coordinator]
  Auto --> Git[Task worktrees and local integration]
  Auto --> Checks[Recorded checks]
  Runtime --> Providers[CLI and API provider adapters]
  Providers --> External[Configured provider services]
  API --> Events[SSE invalidation]
  Events --> UI
```

## Source map

| Path | Responsibility |
| --- | --- |
| `web/src/` | UI pages (Division Studio with Today, Project Board, Approvals, All Results, Divisions, business modules, initiatives, and Studio settings; classic Board, Rooms, Workflow, Context; Accounts, Agents, Activity, Docs learning center, Settings), task conversations, modals, API state synchronization and styles. |
| `shared/types/` | Workspace, Studio (`studio.ts`), and command contracts. |
| `shared/domain/` | Validation, Studio validation/domain helpers (`studio.ts`, `studio-validation.ts`), mentions, context and pure task transitions. |
| `src/server/http.ts` | Local HTTP API, session/origin controls and event streaming. |
| `src/server/store.ts` | SQLite state, transactions, dispatch records, context packets and migrations. |
| `src/server/studio.ts` | Division Studio persistence, scoped business records, immutable document versions and atomic proposal resolution. |
| `src/runtime/runtime.ts` | Provider dispatch, account/capacity gates, scheduling and interruption lifecycle. |
| `src/runtime/room.ts` | Team room coordination, LangGraph message routing and queued room turns. |
| `src/runtime/workflow-engine.ts` | Versioned LangGraph `DurableWorkflowEngine` backed by `WorkspaceCheckpointer`. |
| `src/runtime/workflows.ts` | `WorkflowCoordinator` routing task/plan/check/recovery events through LangGraph. |
| `src/runtime/task-workflow.ts` | `TaskWorkflowActions` for developer/reviewer/check/revision/integration transitions. |
| `src/runtime/agent-protocol.ts` | Structured PM plans and scoped agent decisions. |
| `src/runtime/checks.ts` / `integrate.ts` | Recorded command execution, approved local Git integration, and conflict-safe local-folder sync. |
| `src/runtime/providers/` | Official provider CLI/login/model adapters and LangChain/LangGraph API-compatible execution. |
| `src/core/` / `src/fs/` | Private profile/secret storage, repository/folder validation, Git and context indexing, and Git-free local folder snapshot workspaces (`src/fs/local-workspace.ts`). |
| `src/cli/` | Experimental cmux/session CLI and separate metadata persistence. |

## State and lifecycle

Task and Room provider launches pass through `ExecutionService`, which enforces shared account/capacity/directory admission and records operation receipts before launch. Restart marks unfinished receipts as requiring attention and scans pending workflow events even when older than the bounded activity feed; a recorded operation ID cannot silently launch again. SQLite schema 7 adds operation receipts and LangGraph checkpoint/pending-write tables, schema 8 adds durable `workflow_events` and `workspace_room_turns` for task/room orchestration, and schema 9 adds `workspace_studio` for Division Studio bindings, initiatives, immutable saved document versions, typed local business records, and owner-reviewed business proposals. `WorkspaceCheckpointer` uses Node's existing SQLite connection and plain JSON encoding without constructor hydration or environment secret lookup. Checkpoints hold workflow decisions and identity references; they are not evidence of successful side effects. `WorkflowCoordinator` and `GroupRoomCoordinator` drive production transitions through `DurableWorkflowEngine` (and **Stop** cancels room messages still routing through LangGraph, including per-agent cancellation), `HttpApiAdapter` runs API-compatible provider tool loops through a LangChain `BaseChatModel` and LangGraph `ToolNode` graph (including `propose_business_changes`, while CLI providers can emit a fenced `businessChanges` JSON envelope), `/api/projects/:projectId/workflow` exposes project-scoped workflow state, pending coordinator plans, events, operation receipts and checkpoint metadata for the Workflow page, and `/api/projects/:projectId/studio` serves scoped Studio records, source messages, and versioned document exports. The bundled Docs page serves a local learning center with 17 practical guides across 6 categories, 3 learning paths, and an 18-concept glossary.

Tasks use `coding` (the legacy default) or `artifact` work. Artifact tasks require an assigned author and independent reviewer, produce files under a private task directory and retain immutable submissions with SHA-256 manifests in task state. File checks share the existing two check slots; provider runs retain global/account admission gates. Acceptance requires the current generation, exact file digest, independent reviewer decision and a fresh file check. Exports verify the stored version again and use authenticated attachment downloads. Supported outputs are Markdown, text, HTML, CSV, JSON and SVG, capped at 50 files, 1 MiB per file and 5 MiB per submission. Symlinks and hard links are rejected; hidden and credential directories are excluded. External publishing is not performed.

Projects contain Rooms (represented in Division Studio as Divisions) with explicit members, coordinator and reviewer assignments. Room history, runtime queues, prompts, working directories and stop/clear actions are scoped to a room; account locks and global capacity remain shared. SQLite schema 6 maps legacy messages to each project's General room without changing message or task IDs, and schema 9 preserves existing room IDs and history as Custom divisions while allowing General to hold only selected leads. Legacy `/api/projects/:projectId/room` routes address General; `/api/projects/:projectId/rooms/:roomId` routes select a room. Room commands use the existing versioned command API. Idle task status labels (`In progress` / `Review`) alone do not lock Team membership edits, while queued instructions, active turns/checks, and pending workflow/LangGraph routing remain blockers with actionable details; assigned legacy tasks still enforce General membership before dispatch. Agent `jobRole` and `tags` are labels; `role` remains the authorization field. See [Division Studio](division-studio.md) for templates, local business modules, proposals, and Results.

The local service stores workspace state in `.agentdeck/workspace.db`, including projects, accounts, agents, tasks, room messages, dispatches, checks, context revisions and usage data. The experimental CLI has a separate metadata store. Account API keys are kept in restricted local files outside the workspace database.

New task IDs use a compact project code and task number, such as `AA-1`, `AA-2`, and `AB-1`, with a separate sequence for each project starting at 1. Project codes are automatically assigned as `AA`, `AB`, …, `ZZ`, `AAA`, … (`AD` is reserved for legacy IDs), independent of project names. Codes and their allocation sequence are persisted, so renaming or deleting projects does not reuse a previously issued code. The task sequence is persisted with the project and survives task deletion and service restarts. Existing task IDs remain unchanged; projects with legacy `AD-N` or `AD-<PROJECT-ID>-N` tasks continue after their own highest task number, independently of other projects.

Versioned commands, idempotency records and transaction boundaries protect state updates. SSE tells clients to refresh after changes. Existing migrations preserve data; a schema update must not reset registered accounts or project history as a convenience.

Task and Room execution share a persisted workspace concurrency limit (1–16 slots, default 2, configurable in Settings) and one active execution per account. Task work uses separate Git worktrees for Git repositories or isolated snapshot workspaces (`local-workspace`) for plain local folders without Git (with optional empty-folder Git initialization). Automatic mode validates PM plans, waits for dependencies, dispatches developers, records checks (auto-detecting `package.json` `scripts.test` when no default check command is configured), hands work to an independent reviewer and handles bounded revision loops. Reviewer approval is followed by a fresh check, validation of the reviewed workspace fingerprint and conflict-safe local integration/sync (rejecting dangling destination links and supporting reviewed file-to-directory changes) before Done.

Changing concurrency does not interrupt active work: lowering the limit pauses new admission until enough runs finish, and raising it lets eligible queued room and automatic-scheduler work proceed. The preference is stored in existing SQLite preferences JSON; older workspaces default to 2 without resetting accounts or history. Verification commands retain their separate two-process limit, and the experimental cmux CLI retains its own reservation limit.

Human instructions supersede active generations. Stale results cannot accept replacement work; canceled provider conversations are not restored as current context. After an unclean shutdown, uncertain runs remain blocked for explicit replacement instructions. See [autonomous-division.md](autonomous-division.md) for the complete protocol and recovery behavior.

## Boundaries

The service binds to loopback and applies session/origin checks. Repository roots, symlinks and sensitive-file selection are validated. Error/log/index/diff redaction reduces accidental secret disclosure.

Agent work runs with its configured process permissions. Worktrees and private profile directories are organizational boundaries, not proof of OS-user or Keychain isolation. Official login and provider-owned credential behavior still require identity verification. Requests to configured provider services carry the authorized prompts/context; AgentDeck's local workspace storage is separate from provider inference.

Automatic integration does not push to a remote. Dirty repositories, conflicts, failed checks, unavailable reviewers and stale decisions remain explicit blockers. Division Studio business modules and proposals are strictly local records—AgentDeck never sends email, publishes content externally, charges customers, transfers money, signs contracts, runs payroll, or deploys releases—and server-side validation binds business proposal targets to the active run's project, division, and author identity.

## Experimental CLI and historical research

The CLI in `src/cli/` manages owned cmux sessions, profile reservations and reconciliation separately from the web/runtime workflow. The [manual testing guide](manual-testing.md), [Phase 0 report](research/phase-0.md) and [two-account protocol](research/two-account-protocol.md) preserve its validation context. Desktop/Tauri packaging and wider native-platform validation remain planned work.


## Agent skills

Imported Agent Skills packages are bounded, validated content snapshots stored in existing workspace preferences JSON; optional agent `skillIds` select reusable library entries. Built-in guides are authored by AgentDeck. Local-folder and public GitHub imports are previewed through the authenticated API, with credential-path and link refusal, fixed GitHub hosts, redirect rejection, commit pinning, and content digests. Task and discussion dispatch receive only selected packages. API adapters expose a scoped read-only `read_skill` tool even in plan mode; CLI adapters provide verified private snapshots as on-demand references. No package scripts or installation hooks run during import. See [Agent skills](agent-skills.md) for limits and compatibility.
