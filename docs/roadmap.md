# Implementation roadmap

> Historical planning document. Some milestones below predate the current implementation. See [README](../README.md), [architecture](architecture.md) and [autonomous division](autonomous-division.md) for current behavior. All time ranges below are original planning estimates, not current delivery commitments.

## Original UI prototype status

The initial design placed Kanban at the center of the workspace, with per-task chat, a restrained dark palette and English interface labels. The early React/Vite prototype covered demonstration interactions, shared context inspection, backlog review, handoff, accounts/activity and responsive layouts, separately from the experimental CLI.

At that planning stage, the service/runtime connection, real authentication, indexing, scheduling and desktop packaging were subsequent milestones. The current source now includes the local service, provider runtime and autonomous coordination described in the current architecture; simulated prototype interactions were never sufficient evidence of those integrations.

## Phase 0 — Research and authentication feasibility

Audit pinned reference repositories, official documentation and locally installed executables. Prepare a two-profile command plan and tests without credentials. Use authorized manual logins to investigate identity collisions, backend reuse, restart, refresh, revocation and resource use.

Original deliverables: research report, evidence matrix, proof of concept and design documents.

Original exit gate: two-account acceptance passes and an integration path compatible with provider support and account terms is established. If identities collide, stop the filesystem-profile approach and investigate an official alternative; do not conceal a collision with token swapping. Historical feasibility constraints remain in the research record and must be reassessed for each supported provider/version.

## Phase 1 — Headless experimental core

The initial experimental implementation included a SQLite profile/session registry, cmux launch/list/focus/stop/reconcile operations, two reservations, an initial prompt file and unknown-state recovery. Building these mechanisms did not establish that authentication isolation or a stable MVP had been verified.

Original scope: registry/migrations, provider authentication capability gates, validated cmux ownership, explicit account/workspace binding and restart-safe reconciliation.

Original estimate: 3–5 working days after the authentication contract stabilized.

Original exit gate: two real sessions remain manageable after the control process restarts, ownership targets remain correct, metadata excludes credentials and manager overhead is measured.

## Phase 2 — Prompt and session reliability

Original scope: idempotent dispatch, explicit conversation resumption, readiness detection, failure/unknown recovery, bounded account queues and version compatibility checks. Stop, reconnect and quota handling should preserve account boundaries.

Original estimate: 3–5 working days.

Original exit gate: integration tests and a real two-account regression pass without duplicate dispatch after reconnection. Current task-runtime interruption and restart behavior is documented separately in the autonomous division guide.

## Phase 3 — Local interface

The original minimal interface proposal covered identities, status, workspace selection and cmux focus after the core was verified. It did not include building another terminal renderer or IDE.

Original estimate: 2–4 working days, adjusted to the core findings and UX direction. The current web workspace has grown beyond this original minimal interface; use current source and documentation when assessing it.

## Phase 4 — Packaging and hardening

Planned areas include macOS ARM64 distribution, permissions, crash/log review, dependency/license inventory, resource soak testing and an update policy. Releases should state supported versions and known same-user isolation limits.

Original estimate: 2–4 working days. Native desktop/Tauri packaging and wider native-platform validation remain future work in the current project.

The original feasibility phase depended on authorized manual logins, cmux availability and natural provider refresh timing. Those observations cannot be replaced by assuming a successful result.
