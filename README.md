<!-- markdownlint-disable MD033 -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/brand/agentdeck-wordmark-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="assets/brand/agentdeck-wordmark-light.svg" />
  <img alt="AgentDeck" src="assets/brand/agentdeck-wordmark-light.svg" width="248" />
</picture>

![AgentDeck: Your agents work together. You set the direction. PM-led planning, parallel developers and independent review.](assets/readme/hero.svg)

[Quick start](#quick-start) · [Inside AgentDeck](#inside-agentdeck) · [See it run](#from-one-goal-to-reviewed-work) · [Workflow modes](#workflow-modes) · [Development](#development) · [Contribute](CONTRIBUTING.md) · [Documentation](#documentation-and-community)

**Use Codex, Claude Code, Antigravity (`agy`), and API-compatible endpoints together, across multiple accounts and cross-functional teams, in one local workspace.**

**Division Studio** gives each project configurable divisions with Discussion, Board, Projects, Context, Results, and Team. Choose templates such as IT, Marketing, Sales, Operations, and Finance; manage local business records, review agent proposals in Approvals, and find versioned documents and artifacts in All Results. [Division Studio guide](docs/division-studio.md).

Instead of juggling separate terminal tabs, switching logins, and copy-pasting prompts between tools, AgentDeck maps accounts and API keys to named agents with distinct system roles (`orchestrator`, `developer`, `reviewer`, `custom`), descriptive `jobRole` titles, and `tags`. Agents collaborate in isolated project **Rooms** (or Division Studio **Divisions**), execute card-by-card on a shared Kanban **Board** through durable **LangGraph** workflows, work in Git repositories or plain local folders without Git, prepare owner-reviewed local business changes in **Approvals**, and surface real Git diffs, local-folder snapshots, or versioned local **Artifacts** in **All Results** with recorded checks and independent reviews before anything is accepted locally.

AgentDeck is in active, pre-release development (package version remains `0.1.0` while `0.2.0` cross-functional capabilities land on `main`). The native integration target is **macOS on Apple Silicon**; the web UI and local service run from source. Desktop/Tauri packaging and broader platform validation remain future work.

## Inside AgentDeck

The recorded-build screenshots below show a live part of the workspace during the **Mini Shop** build (`@pm` and `@reviewer` on Codex, `@backend` and `@frontend` on Gemini). The cross-functional Views section further below uses synthetic fixture captures from the UI test suite.

### Team and project setup

#### 1. Multiple accounts across providers

Register several logins from the same provider (`gemini1`, `gemini2`) alongside other CLI providers (`codex`, `claude`) and OpenAI- or Anthropic-compatible API endpoints in one **Accounts** view. Track subscription expiry, 5-hour and weekly quota windows, token counts, and collisions without swapping global CLI profiles. Compact account cards keep status and primary quota visible; expand **Details & actions** for secondary usage and account actions. Choose **Reorder** to arrange accounts by dragging a handle or using the arrow buttons. The chosen order is saved across reloads and service restarts.

![AgentDeck Accounts page showing five connected accounts across Gemini, Codex, and OpenAI-compatible APIs with live 5-hour and weekly quota bars.](assets/readme/accounts.jpg)

#### 2. Multiple agents sharing one account

An account supplies the provider session; it does not lock you into a single agent or role. Give each agent its own `@handle`, authorization role (`PM / Orchestrator`, `Developer`, `Reviewer`, or custom), descriptive `jobRole` and `tags` (such as `Frontend`, `Copywriter`, or `Sales`), optional reusable skills, additional instructions, and model override. [Agent skills](docs/agent-skills.md) can be selected from a shared library or imported from local folders and public GitHub sources. Editing `jobRole` or `tags` never grants orchestration or review authority. Several agents—such as `@pm` and `@reviewer` on `codex1` below—can run on the same account and automatically queue behind that account's active turn. Execution is bounded by a shared `ExecutionService` admission gate to **a configurable global limit** (1–16 active runs, default 2, set in **Settings → Work capacity → Simultaneous jobs**) and **one active run per account** across all projects and rooms.

![AgentDeck Agents page showing four active agents with @pm and @reviewer both hosted on Codex account codex1.](assets/readme/agents.png)

#### 3. Shared, versioned project context

Link zero or more local **Git repositories or plain local folders without Git** (with optional Git initialization on an empty folder; folder-free projects support local artifact and business work) and publish a **Context revision** (`Rev. 2`) that travels with every task packet. Keep the project brief, repository map, working rules, architecture decisions, live work memory, and default secret exclusions (`.env`, `.agentdeck/secrets/`, `node_modules/`) synchronized for the whole team. In **Division Studio**, each division also maintains its own revisioned **division context** and **initiative context**, captured together in immutable task packets when execution starts.

![AgentDeck Context page at Revision 2 showing an indexed local repository, project brief, working rules, architecture decisions, work memory, and excluded paths.](assets/readme/project-context.jpg)

### Collaboration, board execution, and cross-functional rooms

#### 4. Division Studio & isolated project Rooms

Coordinate agents running on different providers inside one project workspace. **Division Studio** layers onto project **Rooms** with a founder desk (**Today**), **Project Board**, **Approvals**, **All Results**, **Workflow**, and expandable **Divisions** (**Overview**, **Discussion**, **Board**, **Projects** / initiatives, **Context**, **Results**, **Team**, plus optional local business modules from ten templates: **Leadership & Strategy**, **IT & Engineering**, **Product & Design**, **Marketing**, **Sales**, **Customer Support**, **Operations**, **Finance**, **People & HR**, **Legal & Risk**, alongside **Custom**). Existing rooms remain **Custom** divisions with their original IDs and history, and **General** can hold only selected leads rather than every project agent.

Each room or division maintains separate chat history, turn queues, provider working directories, and scoped `@all` / `@handle` routing. Idle task status labels (`In progress` / `Review`) alone do not lock Team edits; queued instructions, running turns/checks, and active workflow or LangGraph routing remain blockers with actionable details, and **Stop** cancels room messages still routing through LangGraph (including per-agent cancellation). When the coordinator delegates, agreed plans convert into Kanban cards with dependencies, origin room references, and file ownership (automatically in **Automatic** mode, or after explicit approval in **Plan & approve**).

![AgentDeck Team room showing an @all debate between @pm, @backend, @frontend, and @reviewer alongside the live team Roster.](assets/readme/team-room.jpg)

#### 5. Agent-assisted Kanban board

Follow coding and artifact work across `Backlog → Ready → In progress → Review → Done`, or filter by division and initiative without duplicating tasks. In Automatic mode, AgentDeck promotes unblocked tasks, assigns isolated Git worktrees (for Git repositories), isolated local-folder snapshot directories (for Git-free local folders), or private artifact directories (for business deliverables), dispatches executors across available account slots, triggers independent review, and integrates or syncs verified changes into the linked local workspace.

![AgentDeck Board view in Automatic mode showing Backlog, Ready, In progress, Review, and Done columns for Mini Shop.](assets/readme/kanban-board.png)

### Cross-functional views: Studio, Rooms, Artifacts, Workflow, and Docs

The synthetic UI captures below illustrate the cross-functional workspace views added for `0.2.0` (these four captures use synthetic fixture data rather than a live provider build):

- **Division Studio, Approvals & Results:** Organize work into configurable divisions with optional local business modules (Campaigns, Content Calendar, Prospects & Pipeline, Tickets, Finance Budgets/Invoices/Expenses/Reports, Operations, People & HR, Legal & Risk), review agent business proposals in **Approvals** (default `Review required`, or `Direct local writes` / `Manual only`), manage versioned saved documents and reviewed artifacts in **All Results**, and set project/workspace preferences (English or Indonesian Studio labels, dark/light/system appearance, currency, timezone, Records vs. Documents workflow).
- **Rooms & templates:** Switch between project rooms or division discussions, manage per-room rosters, and review or approve coordinator plans in place.
- **Artifact deliverables:** Produce versioned local files (`Markdown`, `text`, `HTML`, `CSV`, `JSON`, `SVG`) in repository-free directories with SHA-256 manifests, independent exact-version review, fresh file checks, and authenticated exports. Accepted artifacts stay local deliverables and are never labeled merged or externally published.
- **Workflow inspection:** Filter project execution by room, work kind (`Coding` / `Artifact`), or task; track stage counts; approve pending coordinator plans; dispatch or stop tasks; and inspect SQLite checkpoints, operation receipts, and workflow events in a collapsible log.
- **Bundled Docs learning center:** Browse **17 categorized practical guides** across 6 categories, follow **3 learning paths**, search workflows with direct links to division tools, and consult a separate **18-concept Glossary** locally.

![Synthetic UI capture of project Rooms showing room switcher, Marketing room roster, and creation template controls.](docs/ui/rooms-desktop.png)

![Synthetic UI capture of an Artifact task showing immutable versioned local deliverables and authenticated download controls.](docs/ui/artifacts-desktop.png)

![Synthetic UI capture of the Workflow page showing stage overview, room and work-kind filters, pending plan approval, task cards, and collapsible checkpoints and logs.](docs/ui/workflow-desktop.png)

![Synthetic UI capture of the bundled Docs page showing searchable local reference cards and navigation links.](docs/ui/docs-desktop.png)

### Per-task workspace, evidence and handoff

#### 6. Structured overview per task

Open any card to inspect or adjust its assigned account, agent, priority, division workflow round, origin room, file-ownership brief, dependencies, and acceptance criteria in one structured **Overview** tab.

![Task AD-31 Overview tab displaying assigned account and agent, priority, division workflow status, brief, and acceptance criteria.](assets/readme/task-overview.jpg)

#### 7. Dedicated agent conversation per task

Keep detailed execution output out of the room chat. Each card's **Conversation** tab records cross-provider routing (`@pm → @frontend`), runtime lifecycle events, attached Context revision and token usage (`Inspect packet`), and lets you interrupt active work or redirect the coordinator inline.

![Task AD-35 Conversation tab showing @pm to @frontend instruction routing, attached context packet token usage, and the inline interruption composer.](assets/readme/task-conversation.jpg)

#### 8. Per-task diffs, artifacts, and recorded checks

Before accepting or merging work, open the **Changes** tab (or **Artifacts** tab for artifact tasks) to verify the task's isolated Git worktree branch (`agentdeck/ad-35`) or local-folder snapshot baseline diff and SHA-256 content fingerprint, modified and untracked files, redacted inline diff preview, immutable artifact versions, and recorded test/check command outputs (including automatic `package.json` `scripts.test` fallback detection when no custom check command is set).

![Task AD-35 Changes tab showing its isolated worktree branch, six changed files, and inline diff preview.](assets/readme/task-changes.jpg)

#### 9. Explicit cross-agent task handoff

Reassign an active or blocked task cleanly using **Hand off task**. Choose a destination agent (for example `@backend` or `@reviewer`) and review a pre-filled handoff brief—AgentDeck passes the task goal, context revision, and progress summary without ever transferring native provider history or credentials.

![Hand off task modal showing destination agent selection across providers and an editable handoff context summary.](assets/readme/task-handoff.jpg)

## From one goal to reviewed work

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="assets/readme/orchestration-poster.png">
  <img src="assets/readme/orchestration.gif" alt="Animated excerpt showing PM delegation and two concurrent developer accounts in the actual AgentDeck UI." width="960" height="540">
</picture>

1. **Set the goal.** Direct your room or division coordinator (`@pm`) in **Rooms** / **Discussion**; the coordinator defines task briefs, acceptance criteria, work kind (`coding` or `artifact`), file ownership, and dependencies.
2. **Build in parallel.** Up to your configured slot limit of executors work concurrently in separate Git worktrees, isolated local-folder snapshot directories, or isolated artifact directories while dependent tasks wait.
3. **Review and revise.** An independent reviewer examines changes or immutable artifact versions and recorded checks, returning findings to the executor when revisions are needed.
4. **Verify and integrate.** After approval, a fresh recorded check and clean local Git merge (for Git repositories), conflict-safe local-folder sync (for Git-free local folders), or local version acceptance (for artifacts) move the task to **Done**.

<details>
<summary><strong>Explore review feedback and post-merge check evidence</strong></summary>

### Reviewer feedback becomes the next action

![Actual reviewer feedback returning the Mini Shop integration task to the frontend developer for a keyboard-focus revision.](assets/readme/review-feedback.png)

The reviewer found a keyboard-focus defect and requested a revision. The task returned to the developer with the finding attached.

### Recorded checks remain available after integration

![The integrated Mini Shop task showing an actual recorded npm test result: 35 tests passed, zero failures, exit code zero.](assets/readme/recorded-checks.png)

This example shows **35 passing tests in the generated Mini Shop project**, alongside its integrated worktree and recorded command output.

</details>

All Mini Shop screenshots and the animated excerpt come from real recorded builds. See [media notes](assets/readme/README.md) for asset details, and [UI notes](docs/ui/README.md) for synthetic fixture UI captures.

## Quick start

### Prerequisites

- Node.js **24 or newer**, npm and Git.
- macOS Apple Silicon for native provider/login and Finder integration testing.
- An installed official provider CLI (`agy`, `claude`, or `codex`) with an authenticated account, or an OpenAI-/Anthropic-compatible endpoint and API key (executed via LangChain `BaseChatModel` and LangGraph `ToolNode` loops).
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
2. Create a project: link one or more local Git repositories or plain local folders (without Git, or optionally initialize Git on an empty folder) with an optional check command such as `npm test`, or create a folder-free project for artifact and business work.
3. Choose **Division Studio** templates for the teams you need (or start with **General**), configure coordinator (`orchestrator`), executor (`developer` / `custom`), and independent `reviewer` agents in **Agents** and **Team** (optionally adding descriptive `jobRole` and `tags`), and enable any local business modules.
4. Publish your initial **Context** revision (and optional division/initiative context).
5. Choose a workflow mode (**Manual workflow**, **Plan & approve**, or **Automatic**), collaborate in **Discussion** / **Rooms**, monitor plans, stages, and checkpoints from **Board** and **Workflow**, review business proposals in **Approvals**, browse saved documents and artifacts in **All Results**, and consult **Docs → Guides & learning paths** whenever needed.

Automatic mode commits and merges approved coding changes **into the linked local Git repository** or syncs verified files into the **linked local folder**. Pushing to a remote, sending mail, charging customers, or publishing content externally remains out of scope and is never triggered automatically. See the [Division Studio guide](docs/division-studio.md), [autonomous division guide](docs/autonomous-division.md), and [architecture guide](docs/architecture.md) for the full protocol, blockers, and recovery behavior.

## Workflow modes

| Mode | How work moves |
| --- | --- |
| Manual workflow | Agents can discuss and propose work; you create and dispatch tasks card by card. |
| Plan & approve | Coordinator plans require explicit human approval before creating tasks, and dispatch remains explicit. |
| Automatic | Validated coordinator plans create tasks, dependency-aware scheduling dispatches work, independent review and fresh checks run, and approved coding work integrates locally. |

Missing reviewers, failed checks, stale generations, incompatible workflow definitions, dirty linked repositories, and merge conflicts stay visible as blockers or attention states. Neither a LangGraph checkpoint nor a zero provider exit code is ever treated as acceptance evidence.

## Local data and operational boundaries

Workspace state—including SQLite workflow events, operation receipts, room turns, LangGraph checkpoints, and Division Studio state (`workspace_studio` in SQLite schema 9 for division bindings, initiatives, versioned documents, local business records, and proposals)—is stored in `.agentdeck/workspace.db`; the experimental CLI uses a separate metadata database. Profiles, local API-key files, artifact directories, local-folder snapshot workspaces, and task worktrees also live under the data directory. Treat `.agentdeck/` as private and keep it out of commits and support attachments.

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

The repository's GitHub `Checks / verify` job runs dependency installation, type checks, build, and tests using local fixtures and test doubles; live provider execution requires separate, explicitly authorized validation. See [testing](docs/testing.md) and [contributing](CONTRIBUTING.md).

## Documentation and community

| Document | Purpose |
| --- | --- |
| [Architecture](docs/architecture.md) | Current modules, storage, LangGraph/LangChain runtime, and execution boundaries. |
| [Division Studio](docs/division-studio.md) | Configurable divisions, initiatives, local business modules, Approvals, Results library, and preferences. |
| [Autonomous division](docs/autonomous-division.md) | Coordinator/executor/reviewer coordination and decision protocol. |
| [Cross-functional workflows plan](docs/plans/0.2.0-cross-functional-workflows.md) | 0.2.0 multi-room, artifact, LangGraph, Workflow, and Docs contracts and implementation status. |
| [Workspace UI guide](docs/ui/README.md) | Shared UI patterns, status semantics, and synthetic verification captures. |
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

The [PRD](docs/PRD.md), [technical specification](docs/technical-specification.md), [roadmap](docs/roadmap.md), and [Phase 0 research](docs/research/phase-0.md) preserve historical planning context; use source, tests, and current workflow docs when assessing shipped behavior.

## License

Copyright (C) 2026 AgentDeck contributors.

AgentDeck is licensed under the **GNU General Public License, version 3 only** (`GPL-3.0-only`). See [LICENSE](LICENSE) for the complete terms, including distribution and corresponding-source requirements. Dependencies retain their own licenses; acknowledgments are in [CREDITS.md](CREDITS.md).
