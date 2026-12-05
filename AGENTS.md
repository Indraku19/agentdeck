# Repository instructions for coding agents

Read [CONTRIBUTING.md](CONTRIBUTING.md), [REVIEWING.md](REVIEWING.md) and [COMMENTING.md](COMMENTING.md) for contribution and PR-review expectations. These repository instructions are separate from AgentDeck's in-product PM/developer/reviewer protocol.

## Scope and layout

- `web/src/`: React UI and styles.
- `shared/`: workspace types, commands, fixtures and pure domain transitions.
- `src/server/`: local HTTP service, validation and SQLite workspace store.
- `src/runtime/`: provider orchestration, scheduling, checks, room coordination, autonomy and integration.
- `src/runtime/providers/`: official CLI and API-compatible adapters.
- `src/core/`, `src/fs/`, `src/cli/`: profile/secret helpers, Git/indexing and experimental cmux CLI.
- `test/`: unit, workspace, runtime and CLI tests.

Inspect the current diff before editing. Preserve unrelated user work and use a `codex/` branch when creating an agent-authored branch. Follow the user's actual scope and authorization.

## Invariants

Preserve authentication/identity gates, the configured global execution limit (default two slots), one run per account, worktree separation, Done dependencies, role/ownership/generation checks, independent task review and fresh verification before local integration. Keep quota and permission failures visible. Do not replace blocked work with invented success.

Keep the service's loopback/origin/session controls, filesystem validation, redaction and private-file permissions intact. Do not read or print real `.agentdeck` state, secrets, profiles, auth codes or private transcripts to investigate routine code changes. Use synthetic test fixtures and temporary repositories.

Do not reset the user's workspace, remove accounts, change global provider settings, perform a live provider run or consume account quota unless that action is authorized for the task.

## Validation and reporting

For behavioral changes, run focused regression checks and the relevant build/test checks (`npm run check`, `npm run build`, `npm test`). For prose-only changes, verify links, paths, commands and examples; do not invent implementation-mirroring tests.

Use actual command results when reporting validation. Separate confirmed defects, inferences and questions. Reviews and comments must be actionable and tied to the current revision. A clean diff or provider message is not proof of a passing test or successful browser flow.
