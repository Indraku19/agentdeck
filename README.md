<!-- markdownlint-disable MD033 -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/brand/agentdeck-wordmark-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="assets/brand/agentdeck-wordmark-light.svg" />
  <img alt="AgentDeck" src="assets/brand/agentdeck-wordmark-light.svg" width="248" />
</picture>

![AgentDeck: Your agents work together. You set the direction. PM-led planning, parallel developers and independent review.](assets/readme/hero.svg)

[Quick start](#quick-start) · [Inside AgentDeck](#inside-agentdeck) · [See it run](#from-one-goal-to-reviewed-work) · [Workflow modes](#workflow-modes) · [Development](#development) · [Contribute](CONTRIBUTING.md) · [Documentation](#documentation-and-community)

**Use Codex, Claude Code, Antigravity (`agy`), and API-compatible endpoints together, across multiple accounts, in one local workspace.**

Instead of juggling separate terminal tabs, switching logins, and copy-pasting prompts between tools, AgentDeck maps accounts and API keys to named agents with distinct roles and `@handles`. Those agents collaborate in a shared Team room, execute card-by-card on an agent-assisted Kanban board in isolated Git worktrees, and surface real diffs, checks, and handoffs before anything merges locally.

AgentDeck is in active, pre-release development. The native integration target is **macOS on Apple Silicon**; the web UI and local service run from source. Desktop/Tauri packaging and broader platform validation remain future work.

## Inside AgentDeck

Each screenshot below shows a live part of the workspace during the **Mini Shop** build (`@pm` and `@reviewer` on Codex, `@backend` and `@frontend` on Gemini).

### Team and project setup

#### 1. Multiple accounts across providers

Register several logins from the same provider (`gemini1`, `gemini2`) alongside other CLI providers (`codex`, `claude`) and OpenAI- or Anthropic-compatible API endpoints in one **Accounts** view. Track subscription expiry, 5-hour and weekly quota windows, token counts, and collisions without swapping global CLI profiles. Compact account cards keep status and primary quota visible; expand **Details & actions** for secondary usage and account actions. Choose **Reorder** to arrange accounts by dragging a handle or using the arrow buttons. The chosen order is saved across reloads and service restarts.

![AgentDeck Accounts page showing five connected accounts across Gemini, Codex, and OpenAI-compatible APIs with live 5-hour and weekly quota bars.](assets/readme/accounts.jpg)

#### 2. Multiple agents sharing one account

An account supplies the provider session; it does not lock you into a single agent or role. Give each agent its own `@handle`, role (`PM / Orchestrator`, `Developer`, `Reviewer`, or custom), specialty, and optional model override. Several agents—such as `@pm` and `@reviewer` on `codex1` below—can run on the same account and automatically queue behind that account's active turn. Execution is bounded to **a configurable global limit** (1–16 active runs, default 2, set in **Settings → Runtime → Concurrent agent limit**) and **one active run per account** so rate limits and permissions stay predictable.

![AgentDeck Agents page showing four active agents with @pm and @reviewer both hosted on Codex account codex1.](assets/readme/agents.png)

#### 3. Shared, versioned project context

Link one or more local Git repositories and publish a **Context revision** (`Rev. 2`) that travels with every task packet. Keep the project brief, repository map, working rules, architecture decisions, live work memory, and default secret exclusions (`.env`, `.agentdeck/secrets/`, `node_modules/`) synchronized for the whole team.

![AgentDeck Context page at Revision 2 showing an indexed local repository, project brief, working rules, architecture decisions, work memory, and excluded paths.](assets/readme/project-context.jpg)

### Collaboration and board execution

#### 4. Cross-provider Team room group chat

Coordinate agents running on different providers in one **Team room** using `@all` or direct `@handles`. Agents read recent room context, debate scope directly with each other, and—when `@pm` delegates in Automatic mode—turn agreed plans into real Kanban cards with dependencies and file ownership.

![AgentDeck Team room showing an @all debate between @pm, @backend, @frontend, and @reviewer alongside the live team Roster.](assets/readme/team-room.jpg)

#### 5. Agent-assisted Kanban board

Follow work across `Backlog → Ready → In progress → Review → Done`. In Automatic mode, AgentDeck promotes unblocked tasks, assigns isolated Git worktrees, dispatches developers across available account slots, triggers independent review, and merges verified results into the linked local repository.

![AgentDeck Board view in Automatic mode showing Backlog, Ready, In progress, Review, and Done columns for Mini Shop.](assets/readme/kanban-board.png)

### Per-task workspace, evidence and handoff

#### 6. Structured overview per task

Open any card to inspect or adjust its assigned account, agent, priority, division workflow round, file-ownership brief, dependencies, and acceptance criteria in one structured **Overview** tab.

![Task AD-31 Overview tab displaying assigned account and agent, priority, division workflow status, brief, and acceptance criteria.](assets/readme/task-overview.jpg)

#### 7. Dedicated agent conversation per task

Keep detailed execution output out of the main Team room. Each card's **Conversation** tab records cross-provider routing (`@pm → @frontend`), runtime lifecycle events, attached Context revision and token usage (`Inspect packet`), and lets you interrupt active work or redirect `@pm` inline.

![Task AD-35 Conversation tab showing @pm to @frontend instruction routing, attached context packet token usage, and the inline interruption composer.](assets/readme/task-conversation.jpg)

#### 8. Per-task diffs and recorded checks

Before accepting or merging work, open the **Changes** tab to verify the task's isolated branch (`agentdeck/ad-35`), modified and untracked files, redacted inline diff preview, and recorded test/check command outputs.

![Task AD-35 Changes tab showing its isolated worktree branch, six changed files, and inline diff preview.](assets/readme/task-changes.jpg)

#### 9. Explicit cross-agent task handoff

Reassign an active or blocked task cleanly using **Hand off task**. Choose a destination agent (for example `@backend` or `@reviewer`) and review a pre-filled handoff brief—AgentDeck passes the task goal, context revision, and progress summary without ever transferring native provider history or credentials.

![Hand off task modal showing destination agent selection across providers and an editable handoff context summary.](assets/readme/task-handoff.jpg)

## From one goal to reviewed work

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="assets/readme/orchestration-poster.png">
  <img src="assets/readme/orchestration.gif" alt="Animated excerpt showing PM delegation and two concurrent developer accounts in the actual AgentDeck UI." width="960" height="540">
</picture>

1. **Set the goal.** Direct `@pm` in Team room; the PM defines task briefs, acceptance criteria, file ownership, and dependencies.
2. **Build in parallel.** Up to two developers execute ready tasks in separate worktrees while dependent tasks wait.
3. **Review and revise.** An independent reviewer examines changes and checks, returning findings to the developer when needed.
4. **Verify and integrate.** After approval, a fresh recorded check and clean local merge move the task to **Done**.

<details>
<summary><strong>Explore review feedback and post-merge check evidence</strong></summary>

### Reviewer feedback becomes the next action

![Actual reviewer feedback returning the Mini Shop integration task to the frontend developer for a keyboard-focus revision.](assets/readme/review-feedback.png)

The reviewer found a keyboard-focus defect and requested a revision. The task returned to the developer with the finding attached.

### Recorded checks remain available after integration

![The integrated Mini Shop task showing an actual recorded npm test result: 35 tests passed, zero failures, exit code zero.](assets/readme/recorded-checks.png)

This example shows **35 passing tests in the generated Mini Shop project**, alongside its integrated worktree and recorded command output.

</details>

All screenshots and the animated excerpt come from real recorded builds. See [media notes](assets/readme/README.md) for asset details.

## Quick start

### Prerequisites

- Node.js **24 or newer**, npm and Git.
- macOS Apple Silicon for native provider/login and Finder integration testing.
- An installed official provider CLI (`agy`, `claude`, or `codex`) with an authenticated account, or an OpenAI-/Anthropic-compatible endpoint and API key.
- The experimental cmux CLI workflow additionally requires a separately installed [cmux](https://github.com/manaflow-ai/cmux).

Clone the repository using an account with access, then install and start the development servers:

```sh
git clone https://github.com/Indraku19/agentdeck.git
cd agentdeck
npm ci --ignore-scripts
npm run dev
```

Open **[http://127.0.0.1:5173](http://127.0.0.1:5173)**. The local workspace service listens on **[http://127.0.0.1:4317](http://127.0.0.1:4317)**. The Vite development server proxies `/api` and `/healthz` to the service.

To build and serve the application from one origin:

```sh
npm run build
npm run serve
```

Open **[http://127.0.0.1:4317](http://127.0.0.1:4317)**. The application service binds to loopback.

### Create your first project

1. Register and verify your provider accounts or API endpoints in **Accounts**.
2. Create a project and link a clean local Git repository with a default check command such as `npm test`.
3. Configure your `@pm`, `@developer`, and `@reviewer` agents in **Agents** and assign their host accounts.
4. Publish your initial **Context** revision describing the project brief, rules, and architecture decisions.
5. Switch the Board to **Automatic**, give `@pm` a goal in **Team room** (such as `@pm Build the contact page. Assign the UI to @frontend and the API to @backend.`), and follow execution from **Board** and each task drawer.

Automatic mode commits and merges approved changes **into the linked local repository**. Pushing to a remote remains an explicit user action. See the [autonomous division guide](docs/autonomous-division.md) for the full protocol, blockers, and recovery behavior.

## Workflow modes

| Mode | How work moves |
| --- | --- |
| Manual workflow | You direct task progression and execution card by card. |
| Plan & approve | Review a generated plan and explicitly dispatch ready work. |
| Automatic | PM delegation, dependency-aware scheduling, independent review, fresh checks, and local integration run automatically. |

Missing reviewers, failed checks, stale decisions, dirty linked repositories, and merge conflicts stay visible as blockers. A successful provider exit alone is never treated as acceptance evidence.

## Local data and operational boundaries

Workspace state is stored in `.agentdeck/workspace.db`; the experimental CLI uses a separate metadata database. Profiles, local API-key files, and task worktrees also live under the data directory. Treat `.agentdeck/` as private and keep it out of commits and support attachments.

Agent execution sends prompts and selected repository context to the configured provider. Git worktrees and profile directories isolate workspace tasks cleanly, though processes running as the same OS user retain that user's filesystem and credential-store access (separate profile directories do not prove macOS Keychain isolation). Rate limits remain attached to the affected account—AgentDeck does not rotate accounts automatically to bypass limits.

Optional service configuration:

| Variable | Purpose |
| --- | --- |
| `AGENTDECK_PORT` | Local service port; defaults to `4317`. |
| `AGENTDECK_DATA_DIR` | Service data directory; defaults to this checkout's `.agentdeck`. |
| `AGENTDECK_ALLOWED_ROOTS` | Allowed linked-repository roots, separated by the platform path delimiter (`:` on macOS). |

See [security guidance](SECURITY.md) before collecting logs or testing authentication changes.

## Development

```sh
npm run check
npm run build
npm test
```

The repository's GitHub `Checks / verify` job runs dependency installation, build, and tests using local fixtures and test doubles; live provider execution requires separate, explicitly authorized validation. See [testing](docs/testing.md) and [contributing](CONTRIBUTING.md).

## Documentation and community

| Document | Purpose |
| --- | --- |
| [Architecture](docs/architecture.md) | Current modules, storage, and execution boundaries. |
| [Autonomous division](docs/autonomous-division.md) | PM/developer/reviewer coordination and decision protocol. |
| [Testing](docs/testing.md) | Automated checks and focused manual verification. |
| [Experimental CLI testing](docs/manual-testing.md) | Separate cmux/session-manager workflow. |
| [Contributing](CONTRIBUTING.md) | Setup, issue triage, and pull requests. |
| [Reviewing](REVIEWING.md) | Repository PR review responsibilities and evidence. |
| [Commenting](COMMENTING.md) | Actionable issue and PR comments, including AI-assisted reviews. |
| [Code of conduct](CODE_OF_CONDUCT.md) | Community standards and reporting. |
| [Security](SECURITY.md) | Vulnerability disclosure and sensitive-data handling. |
| [Support](SUPPORT.md) | Questions, bug reports, and troubleshooting. |
| [Governance](GOVERNANCE.md) / [Maintainers](MAINTAINERS.md) | Decisions, ownership, and contact routes. |
| [Changelog](CHANGELOG.md) | Unreleased work and release-history policy. |
| [Credits](CREDITS.md) | Dependencies and research acknowledgments. |

The [PRD](docs/PRD.md), [technical specification](docs/technical-specification.md), [roadmap](docs/roadmap.md), and [Phase 0 research](docs/research/phase-0.md) preserve planning context; use source, tests, and current workflow docs when assessing shipped behavior.

## License

Copyright (C) 2026 AgentDeck contributors.

AgentDeck is licensed under the **GNU General Public License, version 3 only** (`GPL-3.0-only`). See [LICENSE](LICENSE) for the complete terms, including distribution and corresponding-source requirements. Dependencies retain their own licenses; acknowledgments are in [CREDITS.md](CREDITS.md).
