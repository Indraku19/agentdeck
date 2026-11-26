# AgentDeck UI & Persistent Workspace Service

The React/Vite application is now backed by the local Node HTTP + SQLite workspace service (`workspace.db`), separate from the experimental CLI's `metadata.db`. It does **not** write business state to `localStorage`, read provider credentials, index local git repositories, or invoke any AI provider process.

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

## Implemented persistence & UI flows

- **Service-backed workspace state**: connecting, connected, saving, offline, optimistic version conflict (`409 VERSION_CONFLICT`), and unknown-outcome feedback without auto-retrying uncertain writes or discarding unsent drafts. Multi-tab updates sync via SSE (`/api/events`).
- **Project boards & server-authoritative transitions**: Backlog, Ready, In progress, Review, Done with local search/filters kept separate from persisted state. Transitions validate dependencies, assignment, two-slot capacity, one active turn per account, and recorded check counts on the server.
- **Task briefs & draft backlog approval**: create tasks, edit descriptions/acceptance criteria, and approve draft plans into Backlog (approval persists tasks to SQLite without dispatching agents).
- **Local instruction queue & cancellation**: queuing an instruction stores a user message (`Queued — runtime not connected`), captures an immutable `ContextPacket` in SQLite, and adds a `queued` dispatch record with **no simulated agent reply**. Queued instructions can be cancelled before execution.
- **Explicit account handoff**: blocked while queued instructions exist (`PENDING_INSTRUCTIONS`); once queued items are cancelled, explicit handoff records a reviewed context packet and preserves historical message account attribution.
- **Per-project context revisions**: publishing a context revision increments only that project's revision (`contextRevisions[project]`). Previously captured context packets remain immutable in SQLite and inspectable from conversation messages.
- **Scoped sample reset**: resetting restores initial sample tasks, queues, context packets, and preferences in `workspace.db` only; CLI `metadata.db` and `profiles/` are untouched.

## Sample data & pending integrations

- **Still sample/fixture data**: `Personal` and `Work` account cards, initial projects/tasks, context source entries (`sample-fixture`), change file references, and check counts.
- **Still pending**: Antigravity runtime & ACP integration, verified two-account auth isolation and Google consumer-wrapper policy gate, real repository context indexing and Git worktree tracking, real workflow/permission execution, Codex/Claude adapters, and Tauri packaging.

The visual design was guided by the available UI/UX Pro Max and UI Styling skills. No third-party application source was copied into the UI.
