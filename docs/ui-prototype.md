# AgentDeck UI, Persistent Workspace Service & Parallel Runtime

> Historical early-implementation note (`0.1.0` prototype / Antigravity-first milestone). See [README](../README.md), [architecture](architecture.md), [Division Studio](division-studio.md), and [UI design](ui/README.md) for current multi-provider, Rooms, Division Studio, local-folder, artifact, and LangGraph behavior.

The React/Vite application is backed by the local Node HTTP + SQLite workspace service (`workspace.db`), separate from the experimental CLI's `metadata.db`. It supports multi-account Antigravity login orchestration, parallel 2-agent execution (e.g. Backend + Frontend on separate Git worktrees), per-account token and rate-limit monitoring, real project/repository onboarding, and real repository context indexing. It does **not** write business state to `localStorage`, read raw OAuth credentials, or auto-rotate accounts.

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

## Implemented flows

- **Multi-account Antigravity management & auth gate**: register isolated `0700` profiles (`account-a`, `account-b`, or new profiles), sign in via the in-app **Sign in with Google** modal backed by official `agy acp --login` (with optional collapsible `cmux`/manual terminal fallback), and confirm login identity (`user-confirmed`) or report collision (`collision-detected`) before runtime dispatch is allowed. Raw OAuth URLs, authorization codes, and tokens are never stored in SQLite or logged.
- **Parallel 2-agent execution**: run up to 2 confirmed Antigravity accounts simultaneously via `Run now` on queued instructions or `Run 2 queued tasks in parallel` in the runtime slots modal. Server enforces max 2 active runs (`CAPACITY`), 1 run per account (`ACCOUNT_BUSY`), and isolated working directories (`WORKDIR_COLLISION`).
- **Token & rate-limit monitoring**: displays observed `stream-json` input/output/total tokens, turn counts, rate-limit (`429`) hits, last model, and configurable soft token budgets per account. A rate limit blocks only that account and task without auto-rotating to another account.
- **Project onboarding, Git worktrees & Context Indexer**: link local Git repositories, isolate per-task worktrees (`agentdeck/<task-id>`), inspect redacted worktree diffs, and freeze indexed repository snapshots into immutable `ContextPacket` records.
- **Explicit handoff**: clears `task.conversationId` so the destination account starts a fresh session with the reviewed `ContextPacket` rather than resuming the previous account's native conversation.

- **Multi-agent per Gemini account**: configure multiple specialized agents (`@pm`, `@reviewer`, `@backend`, `@frontend`, or custom handles) per Gemini Pro account in the `Agents` view and assign tasks directly to an agent in task Overview.
- **Team room group chat & PM delegation**: switch to `Team room` in the project sidebar to greet all active agents at once (broadcast or `@all`), direct messages via `@handle` chips and inline autocomplete, trigger **Ask PM to delegate** with depth-1 auto-triggered developer replies, convert PM delegation messages into Kanban tasks (`Create Kanban tasks`), jump to created `AD-xx` cards via clickable chips, and inspect live turns alongside the multi-agent roster sidebar.
- **Recorded check runner**: execute real test/lint commands inside task worktrees or linked repositories via the `Changes` tab (`POST /api/tasks/:taskId/checks/run`) with isolated env and secret redaction, updating `task.checks` from real `passed` runs to unlock `Review → Done`.
- **DAG workflow engine & scheduler**: manage task dependencies (with cycle rejection), switch project workflow mode (`Manual workflow`, `Plan & approve`, `Automatic`), run ready batches, or start/pause the event-driven automatic scheduler.

## Sample data & pending integrations

- **Still sample/fixture data**: unlinked seed projects (`sourceStatus: 'sample-fixture'`) until linked to local Git repositories via Project settings.
- **Still pending**: Codex/Claude adapters and Tauri desktop packaging.
