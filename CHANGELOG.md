# Changelog

This file records user-visible changes. Only published releases should receive a dated release heading; the package version alone does not establish a release.

## Unreleased

### Added

- Reusable agent skills with included guides, previewed local-folder and public GitHub imports, versioned packages, per-agent assignments, and on-demand instructions/resources in task and discussion runs.

- Docs learning center with categorized practical guides, three learning paths, searchable workflows, linked division tools, and a separate concept glossary.

- Division Studio with a founder desk, expandable division navigation, scoped Boards and initiatives, revisioned context, Team configuration, a unified Results library, and owner-reviewed business proposals.
- Ten optional division templates with persistent local business modules, including Marketing content calendars, Sales pipelines, Support tickets, Finance invoices/budgets/expenses/reports, and Operations/People/Legal records. Project preferences control language, appearance, currency, module workflow, and agent write policy.
- SQLite schema 9 stores division bindings, immutable document versions, local records, and proposals while retaining existing room identities/history and artifact review gates. See [Division Studio](docs/division-studio.md).

- Native Git-free local folder workspaces (`kind: 'local'`) with isolated per-task snapshot directories, baseline diff previews, SHA-256 content fingerprints, conflict-safe local sync after review/checks, `package.json` `scripts.test` fallback detection, and optional empty-folder Git initialization (`initGit`).
- Project Workflow page (`/api/projects/:projectId/workflow`) with room/work-kind/task filtering, stage overview, pending coordinator plan approval, task controls and collapsible checkpoints/operations/event logs, plus a bundled local Docs reference page.
- Durable LangGraph task and room workflow orchestration (`DurableWorkflowEngine`, `WorkflowCoordinator`) with SQLite schema 8 `workflow_events` and `workspace_room_turns`, explicit `Plan & approve` coordinator plan approval, incompatible definition attention states and LangChain/LangGraph tool loops for API-compatible providers.
- Shared task/room execution admission with durable provider operation receipts. Previously recorded operations cannot be silently dispatched again; unfinished receipts require inspection after restart.
- Artifact tasks for repository-free business work, with isolated local directories, immutable file versions, independent review, fresh file verification and authenticated exports. Accepted artifacts are local results, not Git merges or published content.
- Project Rooms with separate membership, coordinator/reviewer assignments, history, queues, provider working directories, scoped mentions and stop/clear actions; rooms can be created, edited, archived and restored.
- Custom agent job roles and tags, separate from the system roles that authorize orchestration and review.
- Configurable global agent concurrency (1–16, default 2), shared across tasks and room turns with one active run per account.
- Redesigned responsive workspace navigation, project setup guidance, compact account cards and accessible supporting pages.
- Local React/Vite workspace with a SQLite application service, Kanban tasks, project context and Team room.
- Official CLI-provider adapters and API-compatible endpoint integrations.
- Parallel task execution with account/capacity gates and separate Git worktrees.
- Automatic PM planning, independent task review, revision feedback, recorded checks and local integration.
- Human interruption and PM redirection from task conversations.
- Community documentation, contribution/review guidelines and GitHub issue/PR templates.

### Fixed

- Consistent English product copy across agents, project knowledge, initiatives, work progress, data approvals, completion requirements, and work capacity. Agent focus and custom instructions share one field while unchanged legacy values remain preserved.

- Agent creation and editing now start with Name, Role, and Account, with automatic unique mention handles and optional configuration under More settings. Existing handles and hidden agent settings are preserved when editing.

- Removed the footer provider-connection label: installed CLI availability no longer appears as a claim that provider accounts are connected. Local saving/offline feedback and project context remain available.

- Team edits no longer duplicate application error alerts. Idle task cards in In progress/Review do not lock room membership; queued instructions, provider turns, running checks, and active workflow actions still block changes with actionable details. Assigned legacy tasks also enforce General membership before dispatch.

- Stop cancels room messages still routing through LangGraph, including per-agent cancellation; active routing also blocks room membership changes.
- Workflow restart recovery includes pending events older than the bounded activity feed.
- Local-folder integration rejects dangling destination links and supports reviewed file-to-directory changes.

### Compatibility

- SQLite schema 6 preserves existing project chat history in General. Legacy `/room` endpoints address General only. Active room work blocks membership changes and archiving.

### Known limits

- Native integration validation targets macOS Apple Silicon; desktop/Tauri distribution remains planned.
- Same-user macOS credential-store isolation requires explicit identity verification.
- Live provider behavior, permissions, model availability and quotas depend on the selected account and provider.

Keep future entries concise and distinguish features, fixes, compatibility changes and security advisories. Do not publish undisclosed vulnerability details here.
