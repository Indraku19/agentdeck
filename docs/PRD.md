# AgentDeck — Initial PRD

> Historical planning document (November 26, 2026). See [README](../README.md), [architecture](architecture.md), and [autonomous division](autonomous-division.md) for current shipped behavior.

Status at authoring time: conditional draft; November 26, 2026. The authentication gate had not yet passed. User accounts were personal; Google's FAQ stated consumer wrappers were unsupported. Official support needed resolution before any MVP implementation even if technical tests later passed.

## Updated product direction

AgentDeck was conceived as a lighter-weight alternative to Orca + Flow. Its target end state is cross-account and cross-provider orchestration with shared project context: Antigravity first, followed by Codex and Claude Code via subscription CLIs. One project can span multiple repositories; agents receive relevant briefs, rules, decisions, progress, and artifact references without automatically sharing private conversations.

The Kanban Board serves as the primary project view. Each card is a task, with details, chat, changes, and context in a side drawer. The orchestrator prepares backlog drafts for review; manual, plan-and-approve, and automatic workflows share the same underlying engine and permission model. Handoff to another account remains an explicit user choice.

An initial UI prototype was built to evaluate these flows with demo data. That prototype did not access CLI SQLite storage or launch agents, and the three workflow modes were not yet live-executed. See [ui-prototype.md](ui-prototype.md) for actual service integration and QA scope.

## Problem and users

macOS developers holding separate personal and work accounts—or multiple client projects—want two Antigravity agents running concurrently without repeated sign-outs and sign-ins. Accounts must be chosen explicitly by the user, and account identity must be verifiable before running tasks.

## Goals

- Two legitimate accounts, two simultaneous sessions, separate workspaces, and resume after restart.
- Lightweight local manager built on Node.js/TypeScript and SQLite metadata.
- Terminals, permission prompts, and agent interactions remain inside official cmux/`agy` surfaces.
- Users can clearly see the selected account, unverified status, process status, and why a task failed.

## MVP scope (gated by authentication verification)

CLI support for profile registration, official login handoff, start/list/focus/stop session management, prompt dispatch to a selected account, and profile-bound conversation resume. A simple local status view follows only after the core stabilizes. Account identity comes from official adapters/providers or clearly sourced observations; profile labels are never treated as authenticated identities.

Out of scope: building a custom terminal emulator, IDE, inference proxy, cloud sync, custom token vault, quota-based auto-rotation, quota scraping, or private APIs. Parallel personal-account support is not promised until verified.

## Acceptance criteria

1. All authentication cases in the two-account protocol PASS on the pinned versions.
2. Dispatches for A never enter session B; mismatched resumes are rejected before execution.
3. States `launching`, `running`, `waiting-user`, `exited`, `failed`, and `unknown` are cleanly distinguished; terminal text is never treated as a reliable API status.
4. Rate limits only pause or queue the affected account—never auto-select another account.
5. Application DB and logs never store raw credentials, authorization codes, or OAuth URLs.
6. Only sessions owned by AgentDeck can be stopped, based on verified references.
7. Initial overhead target: idle manager RSS <100 MiB, idle CPU <1%, default concurrency of 2 (targets, not measured benchmarks; full two-agent budget calibrated after PoC on 16 GiB RAM so memory pressure stays controlled).

## User flow

Register profile → sign in via official app → verify identity → select profile and workspace → start cmux session → inspect permissions/output in terminal → focus or stop. If identity is ambiguous, dispatch is refused until verified. No hidden re-logins.

## Product risks

Global keyring collision is the primary feasibility risk. If no official or provably stable independent mechanism exists, stop the single-user macOS multi-account MVP and document alternatives (separate OS users or enterprise ADC) along with UX/billing implications. Never silently pivot into an account switcher.
