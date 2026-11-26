# AgentDeck UI & Persistent Workspace Service

The React/Vite application is backed by the local Node HTTP + SQLite workspace service (`workspace.db`), separate from the experimental CLI's `metadata.db`. It supports real project/repository onboarding, isolated Git worktrees, read-only diff inspection, and real repository context indexing for linked projects, while keeping sample fixtures clearly labeled for unlinked sample projects. It does **not** write business state to `localStorage`, read provider credentials, or invoke any AI provider process.

## Start

```sh
npm ci --ignore-scripts
npm run dev
```

`npm run dev` starts the local workspace service on `127.0.0.1:4317` and Vite on `127.0.0.1:5173` (proxying `/api` and `/healthz` to the loopback service). For production serving:

```sh
npm run build
npm run serve
```

Then open `http://127.0.0.1:4317/`.

## Implemented persistence, Git & UI flows

- **Service-backed workspace state**: connecting, connected, saving, offline, optimistic version conflict (`409 VERSION_CONFLICT`), and unknown-outcome feedback without auto-retrying uncertain writes or discarding unsent drafts. Multi-tab updates sync via SSE (`/api/events`).
- **Project & repository onboarding**: add projects with one or more local Git repositories (`project.create`), update/remove projects, and validate Git repository paths on the local service (`AGENTDECK_ALLOWED_ROOTS` optional).
- **Isolated Git worktrees & real Changes tab**: create/remove per-task worktrees (`agentdeck/<task-id>`) under `.agentdeck/worktrees/`, block dirty removal unless forced, and inspect `git status` + redacted unified diffs in the Changes tab (`GET /api/tasks/:id/changes`) with sensitive files (`.env*`, `*.pem`, `credentials.json`) excluded.
- **Real repository context indexer**: index linked local repositories (`GET /api/projects/:id/index`) skipping symlinks and sensitive files, and freeze indexed summaries into immutable `ContextPacket` snapshots when queuing instructions or approving handoffs. Unlinked sample projects stay explicitly labeled `sample-fixture`.
- **Project boards & server-authoritative transitions**: Backlog, Ready, In progress, Review, Done with local search/filters kept separate from persisted state.
- **Local instruction queue & cancellation**: queuing an instruction stores a user message (`Queued — runtime not connected`), captures an immutable `ContextPacket` in SQLite, and adds a `queued` dispatch record with **no simulated agent reply**.
- **Explicit account handoff**: blocked while queued instructions exist (`PENDING_INSTRUCTIONS`); once queued items are cancelled, explicit handoff records a reviewed context packet and preserves historical message account attribution.
- **Per-project context revisions & scoped sample reset**: publishing increments only `contextRevisions[project]`; resetting restores `workspace.db` sample data only without touching CLI `metadata.db` or `profiles/`.

## Sample data & pending integrations

- **Still sample/fixture data**: `Personal` and `Work` account cards, initial unlinked seed projects/tasks (`sourceStatus: 'sample-fixture'`), and recorded check counts.
- **Still pending**: verified two-account auth isolation and Google consumer-wrapper policy gate, Antigravity runtime & ACP execution, real workflow/permission scheduling, Codex/Claude adapters, and Tauri packaging.

The visual design was guided by the available UI/UX Pro Max and UI Styling skills. No third-party application source was copied into the UI.
