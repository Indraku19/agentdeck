<!-- markdownlint-disable MD033 -->
<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/agentdeck-wordmark-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="assets/brand/agentdeck-wordmark-light.svg" />
    <img alt="AgentDeck" src="assets/brand/agentdeck-wordmark-light.svg" width="260" />
  </picture>

  <p><strong>Coordinate Codex, Claude Code, Antigravity (<code>agy</code>), and API-compatible agents across multiple accounts and cross-functional teams in one local workspace.</strong></p>

  <p>
    <a href="#quick-start">Quick start</a> ·
    <a href="#product-tour">Product tour</a> ·
    <a href="#how-it-works">How it works</a> ·
    <a href="#workflow-modes">Workflow modes</a> ·
    <a href="#local-data-and-operational-boundaries">Configuration</a> ·
    <a href="#documentation-and-community">Documentation</a>
  </p>

  <p><code>v0.2.0</code> pre-release (<a href="CHANGELOG.md">Changelog</a>) · <code>GPL-3.0-only</code> · Node.js 24+ · macOS Apple Silicon target</p>

  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="assets/readme/demo-poster.png" />
    <img src="assets/readme/demo.gif" alt="Walkthrough of AgentDeck 0.2.0 showing Division Studio, Task board, Git diffs, Division Discussion, Data approvals, All results, and Agent skills." width="960" />
  </picture>
</div>

---

Instead of juggling terminal tabs, swapping logins, and copy-pasting prompts between AI tools, AgentDeck runs your provider accounts and API keys through named agents with distinct system roles (**Coordinator** / `orchestrator`, **Contributor** / `developer`, **Reviewer** / `reviewer`, **Custom contributor** / `custom`) and optional reusable [Agent skills](docs/agent-skills.md). Teams collaborate in **Division Studio**, track work on a shared **Task board** via durable **LangGraph** workflows, execute in isolated Git worktrees, Git-free local folder snapshots, or local artifact directories, and verify diffs, checks, and reviews before anything is accepted locally.

## Why AgentDeck

| Area | What AgentDeck provides |
| :--- | :--- |
| **Multi-provider & multi-account** | Use `agy`, `claude`, `codex`, and OpenAI-/Anthropic-compatible API endpoints together. Multiple agents share an account via sequential turn queuing, bounded by a configurable global slot limit (1–16, default 2 in **Settings → Work capacity → Simultaneous jobs**) and one active run per account. |
| **Division Studio & business workflows** | Organize projects into configurable **Divisions** across 10 templates (**Leadership & Strategy**, **IT & Engineering**, **Product & Design**, **Marketing**, **Sales**, **Customer Support**, **Operations**, **Finance**, **People & HR**, **Legal & Risk**) plus **Custom**, with **Initiatives**, local business records, owner-reviewed **Data approvals**, and versioned **All results**. |
| **Isolated workspaces & LangGraph** | Run coding tasks in per-task Git worktrees or Git-free local folder snapshots (`package.json` `scripts.test` fallback, optional empty-folder Git init), and produce repository-free **Artifact deliverables** with SHA-256 manifests and authenticated exports. |
| **Verification-first boundaries** | Independent reviewers inspect exact submissions and recorded checks before local integration or sync. Reusable [Agent skills](docs/agent-skills.md) load on demand without altering role permissions, and all state remains local in `.agentdeck/workspace.db`. |

## Product tour

All `0.2.0` screenshots and the walkthrough GIF in this README were captured from a live running AgentDeck workspace populated with synthetic project data (**Northstar Launch**, linked to two temporary local Git repositories) without consuming provider quota or exposing personal data.

### Division Studio & delivery

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="assets/readme/studio-today.png" width="100%" alt="Division Studio Today founder desk showing pending Data approvals, active divisions, and Northstar Launch with 2 linked repos." />
      <br />
      <strong>Today — Founder desk</strong><br />
      <sub>Surfaces pending <b>Data approvals</b>, active slot capacity, open tasks per division, and repository status in one view.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="assets/readme/task-board.png" width="100%" alt="Cross-division Task board showing Backlog, Ready, In progress, Review, and Done columns with division and initiative filters." />
      <br />
      <strong>Task board — Cross-division Kanban</strong><br />
      <sub>Follows coding and artifact work across <code>Backlog → Ready → In progress → Review → Done</code> with division and initiative filters.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="assets/readme/work-progress.png" width="100%" alt="Work progress view showing durable LangGraph pipeline stages, room and work-kind filters, and task execution cards." />
      <br />
      <strong>Work progress — Durable workflow stages</strong><br />
      <sub>Filters execution by division room, work kind, or task while keeping LangGraph checkpoints, receipts, and event logs inspectable.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="assets/readme/division-discussion.png" width="100%" alt="IT & Engineering Division Discussion showing coordinator plan chips, developer status replies, and the live Team Roster." />
      <br />
      <strong>Division Discussion — Scoped rooms &amp; roster</strong><br />
      <sub>Keeps separate chat history, turn queues, and scoped <code>@all</code> / <code>@handle</code> routing per division alongside the live team Roster.</sub>
    </td>
  </tr>
</table>

### Business modules, data approvals, results & knowledge

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="assets/readme/business-module.png" width="100%" alt="Marketing Campaigns business module showing typed local records, status filters, owners, due dates, and CSV export." />
      <br />
      <strong>Business modules — Typed local records</strong><br />
      <sub>Tracks division-specific records (Campaigns, Content Calendar, Sales Pipeline, Finance Budgets/Invoices/Expenses, Support, HR, Legal) locally with CSV export.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="assets/readme/data-approvals.png" width="100%" alt="Data approvals page showing a pending Sales pipeline proposal from Growth Strategist with Approve and Reject actions." />
      <br />
      <strong>Data approvals — Owner-reviewed proposals</strong><br />
      <sub>Holds agent-proposed business record changes (default <b>Approve data changes first</b>) for atomic owner approval or rejection.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="assets/readme/all-results.png" width="100%" alt="All results library combining versioned documents (Owner approved / In review) and submitted task artifact deliverables." />
      <br />
      <strong>All results — Versioned docs &amp; artifacts</strong><br />
      <sub>Collects immutable saved documents and independently reviewed task artifact deliverables with source links and authenticated downloads.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="assets/readme/project-knowledge.png" width="100%" alt="Project knowledge at Revision 2 displaying two indexed Git repositories, project brief, repository map, and working rules." />
      <br />
      <strong>Project knowledge — Revisioned shared context</strong><br />
      <sub>Publishes versioned briefs, indexed repository maps, working rules, architecture decisions, and secret exclusions into immutable task packets.</sub>
    </td>
  </tr>
</table>

### Accounts, simplified agents, reusable skills & help

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="assets/readme/accounts.png" width="100%" alt="Accounts page showing four connected accounts across Gemini, Codex, Claude, and OpenRouter API with live 5-hour and weekly quota bars." />
      <br />
      <strong>Accounts — Multi-provider cards &amp; live quotas</strong><br />
      <sub>Tracks verified CLI logins and API endpoints side by side with 5-hour/weekly quota bars, subscription expiry, and saved card ordering.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="assets/readme/agent-skills-modal.png" width="100%" alt="Add agent modal showing Name, auto-generated mention handle, Role, Using account, attached Skill chips, and Additional instructions." />
      <br />
      <strong>Agents — Streamlined identity &amp; skills</strong><br />
      <sub>Creates agents from Name, auto-generated <code>@handle</code>, Role, and Account, with up to 8 reusable skills and optional Advanced settings.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="assets/readme/skill-library-modal.png" width="100%" alt="Skill picker and Import skill panel showing built-in AgentDeck guides and Public GitHub repository import." />
      <br />
      <strong>Agent skills — Built-in &amp; imported packages</strong><br />
      <sub>Selects 4 included guides or imports commit-pinned GitHub and local skill folders (<code>SKILL.md</code> + resources) with secret redaction.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="assets/readme/help-guides.png" width="100%" alt="Help &amp; guides learning center showing 3 learning paths, 18 categorized practical guides, and a 19-term Glossary." />
      <br />
      <strong>Help &amp; guides — Bundled learning center</strong><br />
      <sub>Provides <b>18 practical guides</b> across 6 categories, <b>3 learning paths</b>, searchable workflows linked to workspace tools, and a <b>19-term Glossary</b>.</sub>
    </td>
  </tr>
</table>

### Verified diffs, recorded checks & local deliverables

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="assets/readme/task-changes.png" width="100%" alt="Task AA-2 Changes tab showing isolated branch agentdeck/aa-2, changed files list, and inline diff preview." />
      <br />
      <strong>Git worktree diffs &amp; recorded checks</strong><br />
      <sub>Inspects each task's isolated branch (<code>agentdeck/aa-2</code>) or local-folder snapshot diff, changed files, and recorded test output before review.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="assets/readme/task-artifacts.png" width="100%" alt="Task AA-3 Deliverables tab showing Version 1 artifact files (launch-brief.md, press-faq.md) and a passing recorded validation check." />
      <br />
      <strong>Immutable local artifacts &amp; file checks</strong><br />
      <sub>Packages Markdown, text, HTML, CSV, JSON, or SVG outputs with SHA-256 integrity checks and exact-version independent review.</sub>
    </td>
  </tr>
</table>

See [media notes](assets/readme/README.md) for asset provenance and [UI notes](docs/ui/README.md) for responsive layout and accessibility verification captures.

## How it works

1. **Set the goal.** Address your room or division **Coordinator** (`@pm`) in **Discussion**; the coordinator creates a validated plan with task briefs, acceptance criteria, work kind (`coding` or `artifact`), file ownership, and dependencies.
2. **Build in parallel.** Up to your configured slot limit of **Contributors** work concurrently in isolated Git worktrees, isolated local-folder snapshot directories, or isolated artifact directories while dependent tasks wait.
3. **Review and revise.** An independent **Reviewer** inspects the diff or immutable artifact version and recorded checks, returning actionable findings when revisions are needed.
4. **Verify and integrate.** After approval, a fresh recorded check and clean local Git merge (for Git repositories), conflict-safe local-folder sync (for Git-free local folders), or local version acceptance (for artifacts) move the task to **Done**.

## Workflow modes

| Mode | Display label | How work moves |
| :--- | :--- | :--- |
| `Manual workflow` | **Manual** | Agents discuss and propose work; you create and dispatch tasks card by card. |
| `Plan & approve` | **Approve plans first** | Coordinator plans require explicit human approval before creating tasks, and dispatch remains explicit. |
| `Automatic` | **Automatic** | Validated coordinator plans create tasks, dependency-aware scheduling dispatches work, independent review and fresh checks run, and approved coding work integrates locally. |

Missing reviewers, failed checks, stale generations, incompatible workflow definitions, dirty linked repositories, and merge conflicts remain visible as blockers or attention states. Neither a LangGraph checkpoint nor a zero provider exit code is ever treated as acceptance evidence.

## Quick start

### Prerequisites

- **Node.js 24+** (`npm` and `git` included).
- **macOS Apple Silicon** for native provider/login and Finder integration testing.
- An authenticated official provider CLI (`agy`, `claude`, or `codex`) or an OpenAI-/Anthropic-compatible endpoint and API key (executed via LangChain `BaseChatModel` and LangGraph `ToolNode` loops).
- Optional: [cmux](https://github.com/manaflow-ai/cmux) for the separate experimental CLI workflow.

### Run from source

```sh
git clone https://github.com/Indraku19/agentdeck.git
cd agentdeck
npm ci --ignore-scripts
npm run dev
```

Open **[http://127.0.0.1:5173](http://127.0.0.1:5173)** (the local workspace service listens on **[http://127.0.0.1:4317](http://127.0.0.1:4317)** and Vite proxies `/api` and `/healthz`).

To build and serve from one loopback origin:

```sh
npm run build
npm run serve
```

Then open **[http://127.0.0.1:4317](http://127.0.0.1:4317)**.

### Create your first project

1. Register and verify provider accounts or API endpoints in **Accounts**.
2. Create a project: link one or more local Git repositories or plain local folders (with optional Git initialization on an empty folder), or start folder-free for artifact and business work.
3. Choose **Division Studio** templates (or start with **General**), configure **Coordinator**, **Contributor**, and independent **Reviewer** agents in **Agents** and **Team** (optionally attaching **Skills**), and enable the local business modules you need.
4. Publish your initial **Project knowledge** revision (plus optional **Division knowledge** or **Initiative** context).
5. Pick **Manual**, **Approve plans first**, or **Automatic**; collaborate in **Discussion**; track **Task board** and **Work progress**; review proposals in **Data approvals**; and browse deliverables in **All results** or consult **Help & guides**.

Automatic mode commits and merges approved coding changes **into the linked local Git repository** or syncs verified files into the **linked local folder**. Pushing to a remote, sending email, charging customers, or publishing content externally remains out of scope and is never triggered automatically. See [Division Studio](docs/division-studio.md), [Autonomous division](docs/autonomous-division.md), and [Architecture](docs/architecture.md).

## Local data and operational boundaries

Workspace state—including SQLite workflow events, operation receipts, room turns, LangGraph checkpoints, imported agent skills, and Division Studio state (`workspace_studio` in SQLite schema 9)—lives in `.agentdeck/workspace.db`; the experimental CLI uses a separate metadata database. Profiles, local API-key files, artifact directories, skill snapshots, local-folder snapshot workspaces, and task worktrees also live under the data directory. Treat `.agentdeck/` as private and keep it out of commits and support attachments.

Agent execution sends prompts and selected repository context to the configured provider. Git worktrees and profile directories isolate workspace tasks cleanly, though processes running as the same OS user retain that user's filesystem and credential-store access (separate profile directories do not prove macOS Keychain isolation). Rate limits remain attached to the affected account—AgentDeck does not rotate accounts automatically to bypass limits.

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `AGENTDECK_PORT` | `4317` | Loopback HTTP service port. |
| `AGENTDECK_DATA_DIR` | `./.agentdeck` | Workspace SQLite, profiles, secrets, worktrees, and snapshots root. |
| `AGENTDECK_ALLOWED_ROOTS` | Checkout/configured roots | Allowed linked-repository and local skill roots (`:` separated on macOS). |

See [SECURITY.md](SECURITY.md) before collecting logs or testing authentication changes.

## Development

```sh
npm run check
npm run build
npm test
```

The repository's GitHub `Checks / verify` workflow runs dependency installation, type checks, build, and automated tests using local fixtures and test doubles; live provider execution requires separate, explicitly authorized validation. See [Testing](docs/testing.md) and [Contributing](CONTRIBUTING.md).

## Documentation and community

| Document | Purpose |
| :--- | :--- |
| [Architecture](docs/architecture.md) | Modules, SQLite schema 9 storage, LangGraph/LangChain runtime, and execution boundaries. |
| [Division Studio](docs/division-studio.md) | Configurable divisions, initiatives, local business modules, Data approvals, All results, and preferences. |
| [Agent skills](docs/agent-skills.md) | Built-in guides, local/GitHub imports, content-addressed packages, and execution boundaries. |
| [Autonomous division](docs/autonomous-division.md) | Coordinator/contributor/reviewer coordination and provider decision protocol. |
| [Cross-functional workflows plan](docs/plans/0.2.0-cross-functional-workflows.md) | `0.2.0` multi-room, artifact, LangGraph, Workflow, and Docs contracts. |
| [Workspace UI guide](docs/ui/README.md) | Shared UI patterns, status semantics, and synthetic verification captures. |
| [Testing](docs/testing.md) | Automated checks and focused manual verification. |
| [Experimental CLI testing](docs/manual-testing.md) | Separate cmux/session-manager CLI workflow. |
| [Contributing](CONTRIBUTING.md) | Development setup, issue triage, and pull request guidelines. |
| [Reviewing](REVIEWING.md) / [Commenting](COMMENTING.md) | PR review responsibilities, evidence, and actionable comment rules. |
| [Code of conduct](CODE_OF_CONDUCT.md) | Community standards and reporting. |
| [Security](SECURITY.md) / [Support](SUPPORT.md) | Vulnerability disclosure, sensitive data handling, and troubleshooting. |
| [Governance](GOVERNANCE.md) / [Maintainers](MAINTAINERS.md) | Decisions, ownership, and contact routes. |
| [Changelog](CHANGELOG.md) | Versioned release history, compatibility notes, and unreleased work. |
| [Credits](CREDITS.md) | Dependencies and research acknowledgments. |

<details>
<summary><strong>Historical planning and early-milestone documents</strong></summary>

- [Initial PRD](docs/PRD.md) — Historical product requirements draft (November 26, 2026).
- [Technical specification v0.1](docs/technical-specification.md) — Historical Phase 0 / experimental CLI specification.
- [Implementation roadmap](docs/roadmap.md) — Original phased planning estimates.
- [Phase 0 research](docs/research/phase-0.md) & [Two-account protocol](docs/research/two-account-protocol.md) — Early provider authentication feasibility notes.
- [UI prototype notes](docs/ui-prototype.md) — Early `0.1.0` Antigravity-first milestone notes.

</details>

## License

Copyright (C) 2026 AgentDeck contributors.

AgentDeck is licensed under the **GNU General Public License, version 3 only** (`GPL-3.0-only`). See [LICENSE](LICENSE) for the complete terms, including distribution and corresponding-source requirements. Dependencies retain their own licenses; acknowledgments are in [CREDITS.md](CREDITS.md).
