<!-- markdownlint-disable MD033 -->
# AgentDeck

![AgentDeck: Your agents work together. You set the direction. PM-led planning, parallel developers and independent review.](assets/readme/hero.svg)

[Quick start](#quick-start) · [Multiple accounts](#multiple-accounts-one-team-room) · [See the workflow](#from-one-goal-to-reviewed-work) · [Development](#development) · [Contribute](CONTRIBUTING.md) · [Documentation](#documentation-and-community)

**Use Codex, Claude Code and Antigravity together, across multiple accounts, in one workspace.**

AgentDeck is a local-first app that connects your provider accounts and API keys to agents with their own roles and @handles. Those agents share a Team room group chat, where you can give directions, discuss work and have a PM coordinate agents running on different providers.

For example, a PM running on Codex can write an implementation brief and assign it to a developer using Antigravity. AgentDeck routes the instructions to the right agent and account, so you do not have to copy a prompt from Codex and paste it into `agy`. Follow execution on the Kanban Board, with independent review before local integration.

![AgentDeck Kanban Board during the Mini Shop build, with four PM-delegated tasks, two active developers and visible dependencies.](assets/readme/board.png)

*Actual AgentDeck UI from the recorded Mini Shop build: two developers running while dependent tasks wait.*

AgentDeck is in active, pre-release development. The native integration target is **macOS on Apple Silicon**; the web UI and local service run from source. Desktop/Tauri packaging and broader platform validation remain future work.

## Multiple accounts, one Team room

If your workflow involves opening `codex`, `claude` and `agy` in separate terminals, switching account logins, or carrying prompts between sessions, AgentDeck brings those accounts into the same project. Add and verify multiple CLI accounts, or configure API-key-backed accounts, then choose which account runs each agent. You can keep several accounts from the same provider registered alongside accounts from other providers.

Each agent has its own @handle, role and optional model. The account supplies the provider session; it does not determine the agent's role. Agents sharing an account remain separate team members and queue behind that account's active work.

An example team could look like this:

| Agent | Provider and account | Responsibility |
| --- | --- | --- |
| `@pm` | Codex · account A | Turn your goal into task briefs and assign work to the developers. |
| `@frontend` | Antigravity (`agy`) · account B | Implement the frontend work assigned by the PM. |
| `@backend` | Claude Code · account C | Implement backend tasks alongside the frontend developer when capacity allows. |
| `@reviewer` | Codex · account D | Review submitted work independently and request revisions or approve it. |

Send a goal to `@pm` in Team room. In Automatic mode, the PM's validated plan creates real Board tasks, and AgentDeck dispatches each ready task through its assigned account's provider. A Codex PM can therefore hand implementation instructions to an Antigravity or Claude Code agent within AgentDeck, without a manual copy-paste step.

The shared room includes recent chat context, @mentions and PM-triggered agent replies across providers. Automatic task handoffs also produce room coordination events; detailed implementation output and review evidence stay in each task's Conversation.

You can register more accounts and agents than are currently running. Execution is limited to **two active runs globally**, shared between tasks and Team room, with **one active run per account**. Authentication, provider permissions and each account's rate limits still apply.

## Built around the work

| Capability | What it gives you |
| --- | --- |
| **Multiple provider accounts** | Keep several CLI logins or API-key-backed accounts registered and assign an account to each agent. |
| **Cross-provider group chat** | Coordinate Codex, Claude Code, Antigravity and API-backed agents in one Team room using @handles. |
| **PM-led delegation** | Complete task briefs, acceptance criteria, file ownership and dependencies from your project goal. |
| **Parallel development** | Up to two active executions globally, one per account, with separate Git worktrees for task work. |
| **Independent review** | Automatic review handoffs, actionable revision feedback and approval before integration. |
| **Human direction** | Interrupt a developer from Kanban or use `@pm` to redirect the existing plan. |
| **Shared context** | Published project context and immutable task packets that travel with the work. |
| **Visible evidence** | Actual code diffs, recorded checks, review decisions and account usage in one workspace. |

Supported integrations include the official Gemini/Antigravity (`agy`), Claude Code (`claude`) and Codex (`codex`) CLIs, plus OpenAI-compatible and Anthropic-compatible API endpoints. Model availability depends on the selected provider and account.

## From one goal to reviewed work

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="assets/readme/orchestration-poster.png">
  <img src="assets/readme/orchestration.gif" alt="Animated excerpt showing PM delegation and two concurrent developer accounts in the actual AgentDeck UI." width="960" height="540">
</picture>

1. **Set the goal.** The PM defines the work and creates the task plan.
2. **Build in parallel.** Developers execute ready tasks in separate worktrees; dependencies determine what can start.
3. **Review and revise.** An independent reviewer examines the implementation and sends findings back to the developer.
4. **Verify and integrate.** After approval, a fresh recorded check and successful local integration move the task to Done.

Human instructions remain part of the workflow. You can interrupt active work directly from the task Conversation or direct the PM with `@pm`.

<details>
<summary><strong>Explore the review and verification evidence</strong></summary>

### Reviewer feedback becomes the next action

![Actual reviewer feedback returning the Mini Shop integration task to the frontend developer for a keyboard-focus revision.](assets/readme/review-feedback.png)

The reviewer found a keyboard-focus defect and requested a revision. The task returned to the developer with the finding attached.

### Recorded checks remain available after integration

![The integrated Mini Shop task showing an actual recorded npm test result: 35 tests passed, zero failures, exit code zero.](assets/readme/recorded-checks.png)

This example shows **35 passing tests in the generated Mini Shop project**, alongside its integrated worktree and recorded command output.

</details>

These images and the animated excerpt come from an actual recorded build. See [media notes](assets/readme/README.md) for source dates and context.

## Quick start

### Prerequisites

- Node.js **24 or newer**, npm and Git.
- macOS Apple Silicon for native provider/login and Finder integration testing.
- An installed official provider CLI and an authenticated account for the CLI integration you use, or an API-compatible endpoint and API key.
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

1. Add or verify your provider accounts using their official authentication flow, or configure API endpoints and keys. You can register multiple accounts from the same provider and mix them with other providers.
2. Create a project and link a local Git repository with a clean working tree and a real default check command, such as `npm test`.
3. Configure a PM/orchestrator, implementation developers and an independent reviewer, each with an @handle and host account. For example, use Codex for the PM, Antigravity for frontend work and Claude Code for backend work. Different accounts allow parallel execution; agents sharing an account queue behind its active work.
4. Publish project context describing the goal, architecture, file boundaries and acceptance expectations.
5. Select **Automatic**, then give the PM a goal in Team room, such as `@pm Build the contact page. Assign the UI to @frontend and the API to @backend.` Use handles from your own roster. The PM creates the task plan and AgentDeck routes the briefs to the assigned agents; inspect the resulting tasks on the Board.
6. Follow implementation, review, checks and local integration. Use the task Conversation for instructions or `@pm` directions.

Automatic mode commits and merges approved changes **into the linked local repository**. Publishing or pushing that repository to a remote is a separate action. See the [autonomous division guide](docs/autonomous-division.md) for the full protocol, blockers and recovery behavior.

## Workflow modes

| Mode | How work moves |
| --- | --- |
| Manual workflow | The user directs task progression and execution. |
| Plan & approve | Review a plan and explicitly dispatch ready work. |
| Automatic | PM delegation, dependency-aware scheduling, independent review, fresh checks and local integration are coordinated by the runtime. |

Missing reviewers, failed checks, stale decisions, dirty linked repositories and merge conflicts remain visible as blockers. A successful provider process alone is not acceptance evidence.

## Local data and operational boundaries

Workspace state is stored in `.agentdeck/workspace.db`; the experimental CLI uses a separate metadata database. Profiles, local API-key files and task worktrees also live under the data directory. Treat this directory as private and keep it out of commits and support attachments.

Workspace storage is local. Agent execution sends prompts and selected repository context to the configured provider. Git worktrees and profile directories organize work; processes running as the same OS user retain that user's filesystem and credential-store access. In particular, separate profile directories do not prove macOS Keychain identity isolation.

Rate limits remain attached to the affected account. AgentDeck does not automatically rotate accounts to bypass limits. Use official provider installations and follow the terms applicable to your account.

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

The repository's GitHub `Checks / verify` job runs dependency installation, build and tests. These checks use local fixtures and test doubles; live provider execution needs separate, explicitly authorized validation. See [testing](docs/testing.md) and [contributing](CONTRIBUTING.md).

## Documentation and community

| Document | Purpose |
| --- | --- |
| [Architecture](docs/architecture.md) | Current modules, storage and execution boundaries. |
| [Autonomous division](docs/autonomous-division.md) | PM/developer/reviewer coordination and decision protocol. |
| [Testing](docs/testing.md) | Automated checks and focused manual verification. |
| [Experimental CLI testing](docs/manual-testing.md) | Separate cmux/session-manager workflow. |
| [Contributing](CONTRIBUTING.md) | Setup, issue triage and pull requests. |
| [Reviewing](REVIEWING.md) | Repository PR review responsibilities and evidence. |
| [Commenting](COMMENTING.md) | Actionable issue and PR comments, including AI-assisted reviews. |
| [Code of conduct](CODE_OF_CONDUCT.md) | Community standards and reporting. |
| [Security](SECURITY.md) | Vulnerability disclosure and sensitive-data handling. |
| [Support](SUPPORT.md) | Questions, bug reports and troubleshooting. |
| [Governance](GOVERNANCE.md) / [Maintainers](MAINTAINERS.md) | Decisions, ownership and contact routes. |
| [Changelog](CHANGELOG.md) | Unreleased work and release-history policy. |
| [Credits](CREDITS.md) | Dependencies and research acknowledgments. |

The [PRD](docs/PRD.md), [technical specification](docs/technical-specification.md), [roadmap](docs/roadmap.md) and [Phase 0 research](docs/research/phase-0.md) preserve planning context. Historical plans can predate the current implementation; use source, tests and the current workflow documentation when assessing shipped behavior.

## License

Copyright (C) 2026 AgentDeck contributors.

AgentDeck is licensed under the **GNU General Public License, version 3 only** (`GPL-3.0-only`). See [LICENSE](LICENSE) for the complete terms, including distribution and corresponding-source requirements. Dependencies retain their own licenses; acknowledgments are in [CREDITS.md](CREDITS.md).
