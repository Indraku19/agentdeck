# Changelog

All notable user-visible changes to this project are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/spec/v2.0.0.html), using `YYYY-MM-DD` dates. Upcoming changes go under `Unreleased` until cut into a dated version. Keep future entries concise, grouped into `Added`, `Changed`, `Fixed`, `Compatibility`, and `Known limits`, and never publish undisclosed vulnerability details here.

## [Unreleased]

## [0.2.0] - 2026-12-09

### Added

- Reusable agent skills with included guides (`Copywriting`, `UX writing`, `Research synthesis`, `Quality review`), previewed local-folder and public GitHub imports, content-addressed versioned packages, per-agent assignments, and on-demand instructions/resources in task and discussion runs. See [Agent skills](docs/agent-skills.md).
- Docs learning center with 18 categorized practical guides across 6 categories, 3 learning paths, searchable workflows, linked division tools, and a separate 19-concept glossary.
- Division Studio with a founder desk (`Today`), expandable division navigation, scoped Boards and initiatives, revisioned division/initiative context, Team configuration, a unified Results library (`All Results`), and owner-reviewed business proposals (`Approvals`).
- Ten optional division templates (plus `Custom`) with persistent local business modules, including Marketing content calendars, Sales pipelines, Support tickets, Finance invoices/budgets/expenses/reports, and Operations/People/Legal records. Project preferences control appearance, currency, timezone, division scope, module workflow (`Records` / `Documents`), and agent write policy (`Review required`, `Direct local writes`, `Manual only`).
- SQLite schema 9 (`workspace_studio`) storing division bindings, initiatives, immutable document versions, local business records, and proposals while retaining existing room identities/history and artifact review gates. See [Division Studio](docs/division-studio.md).
- Native Git-free local folder workspaces (`kind: 'local'`) with isolated per-task snapshot directories, baseline diff previews, SHA-256 content fingerprints, conflict-safe local sync after review/checks, `package.json` `scripts.test` fallback detection, and optional empty-folder Git initialization (`initGit`).
- Project Workflow page (`/api/projects/:projectId/workflow`) with room/work-kind/task filtering, stage overview, pending coordinator plan approval, task controls, and collapsible checkpoints/operations/event logs, plus a bundled local Docs reference page.
- Durable LangGraph task and room workflow orchestration (`DurableWorkflowEngine`, `WorkflowCoordinator`) with SQLite schema 8 (`workflow_events`, `workspace_room_turns`), explicit `Plan & approve` coordinator plan approval, incompatible definition attention states, and LangChain/LangGraph tool loops for API-compatible providers.
- Shared task/room execution admission (`ExecutionService`) with durable provider operation receipts and SQLite schema 7 checkpoint/pending-write tables. Previously recorded operations cannot be silently dispatched again; unfinished receipts require inspection after restart.
- Artifact tasks for repository-free business work, with isolated local directories, immutable file versions, independent review, fresh file verification, and authenticated exports. Accepted artifacts are local results, not Git merges or published content.
- Project Rooms (SQLite schema 6) with separate membership, coordinator/reviewer assignments, history, queues, provider working directories, scoped mentions, and stop/clear actions; rooms can be created, edited, archived, and restored.
- Custom agent job roles (`jobRole`) and `tags`, separate from the system roles that authorize orchestration and review.
- Configurable global agent concurrency (1–16, default 2), shared across tasks and room turns with one active run per account.

### Changed

- Standardized consistent English product copy across agents, project knowledge, initiatives, work progress, data approvals, completion requirements, and work capacity (including workspaces with a previously saved Indonesian display preference, while preserving stored preferences and user-authored content). Agent focus and custom instructions share one field while unchanged legacy values remain preserved.
- Simplified agent creation and editing to start with Name, Role, and Account, with automatic unique mention handles and optional settings under More/Advanced settings. Existing handles and hidden agent settings are preserved when editing.

### Fixed

- Removed the footer provider-connection label so installed CLI availability is no longer presented as connected provider account status; local saving/connecting/offline feedback and project context remain available.
- Fixed duplicate Studio application error alerts during Team edits; idle task cards in `In progress` or `Review` no longer lock room membership while queued instructions, active provider turns, running checks, and active workflow actions continue to block edits with actionable details. Assigned legacy tasks enforce General membership before dispatch.
- Fixed **Stop** to cancel room messages still routing through LangGraph (including per-agent cancellation); active routing also blocks room membership changes.
- Updated workflow restart recovery to include pending events older than the bounded activity feed.
- Hardened local-folder integration to reject dangling destination links and support reviewed file-to-directory changes.

### Compatibility

- Non-destructive SQLite migrations preserve existing accounts, profiles, tasks, and chat history across schemas 6–9: schema 6 maps legacy chat into each project's `General` room (with legacy `/room` endpoints addressing `General` only), schema 7 adds operation receipts and LangGraph checkpoint tables, schema 8 adds `workflow_events` and `workspace_room_turns`, and schema 9 adds `workspace_studio` preserving existing room IDs/history as `Custom` divisions.
- Agent skills persist in existing workspace preferences JSON without requiring a schema migration or account reset; sample-data resets preserve imported skills alongside existing accounts and agents.
- Stored legacy agent fields (`jobRole`, `tags`, handles, focus/instructions) and previously saved display preferences remain preserved without data loss. Active or queued room work blocks membership changes and archiving.

### Known limits

- Native integration validation targets macOS Apple Silicon; desktop/Tauri distribution remains planned.
- Same-user macOS credential-store isolation requires explicit identity verification.
- Live provider behavior, permissions, model availability, and quotas depend on the selected account and provider.

## [0.1.0] - 2026-12-04

### Added

- Local React/Vite workspace backed by a loopback Node.js HTTP service and SQLite workspace store (`workspace.db`), with Kanban board, editable revisioned project context, and Team room.
- Official CLI provider adapters (Antigravity `agy`, Claude Code, Codex) and OpenAI-/Anthropic-compatible API key endpoints with worktree coding tools and model selection.
- Multi-agent registry supporting multiple specialized agents per provider account, `@handle` / `@all` mention routing, and PM delegation with Kanban task conversion.
- Parallel task execution with account/capacity gates and isolated per-task Git worktrees.
- Automatic PM planning, independent task review, revision feedback loops, recorded checks, and local Git integration.
- Explicit cross-agent task handoff with destination agent selection, plus human interruption and PM redirection from task conversations.
- Compact project-scoped task numbering (`AA-1`, `AB-1`, reserving legacy `AD`).
- Live 5-hour and weekly quota/rate-limit monitoring for Codex and Antigravity, account reordering, compact account cards, and safe task/account deletion.
- Native macOS Finder folder picker for project repository onboarding.
- Redesigned responsive workspace navigation, project setup guidance, command palette, and accessible supporting pages.
- Community documentation, contribution/review/commenting guidelines, `GPL-3.0-only` license, and GitHub issue/PR templates.

### Fixed

- Selected Antigravity `auto` execution mode for autonomous tasks while preserving explicit execution modes and worktree sandbox boundaries.
- Preserved dependency and context guards on task resumption, and explicitly attributed PM-authored replacement instructions.
- Cleared historical task message account references safely on `account.delete`.
