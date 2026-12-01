# Testing AgentDeck

## Automated checks

Use Node.js 24+ and install the locked dependencies:

```sh
npm ci --ignore-scripts
npm run check
npm run build
npm test
```

The GitHub `Checks / verify` workflow runs dependency installation, build and tests on Node.js 24/Linux. This validates the suite and build; native macOS login, Keychain, Finder and cmux behavior need separate manual evidence.

Run a focused test file directly when investigating a behavior:

```sh
node --test test/runtime/autonomous-division.test.ts
node --test test/runtime/parallel-runtime.test.ts
node --test test/runtime/pm-delegation-room.test.ts
node --test test/workspace/workspace-service.test.ts
```

Tests should use temporary directories, disposable Git repositories, synthetic identities and test adapters. Add meaningful regression cases around the changed behavior rather than duplicating its implementation.

## UI and runtime verification

Start `npm run dev` and use an isolated test data directory and disposable linked repository when the scenario changes state. Keep the user's existing authentication and workspace intact. Live provider runs require explicit authorization, valid accounts and sufficient quota.

| Changed area | Useful scenarios |
| --- | --- |
| PM delegation | Valid four-task plan, complete briefs, DAG validation, replay idempotency and updates to existing tasks. |
| Scheduling | Two-account overlap, shared room/task capacity, same-account queuing, unmet dependencies and interrupted/resumed dispatch. |
| Review/integration | Review request, independent reviewer assignment, revision feedback, fresh checks, content changes after review, dirty repository and merge conflict. |
| Interrupt/restart | Cancellation, stale result rejection, latest human/PM direction, native conversation reset and uncertain runs after an unclean shutdown. |
| Accounts/providers | Official authentication, identity confirmation, denied tool actions, malformed/empty responses, rate limits and sanitized errors. |
| UI | Keyboard access, focus restoration, narrow/short viewports, scroll reachability, long content and readable error states. |
| Persistence/API | Version conflicts, repeated commands, migration compatibility, data preservation and session/origin validation. |

Use the [autonomous division guide](autonomous-division.md) for current acceptance behavior. The [experimental CLI manual guide](manual-testing.md) covers the separate cmux workflow and historical research gates.

## Record evidence

Report the command, exit status, relevant counts and platform. For a manual flow, record the actual action and observed result. A screenshot of a button is not proof that its operation completed. Mark unavailable live or browser checks as outstanding; do not silently replace them with static inspection.

For documentation-only changes, validate Markdown links and anchors, referenced files, npm script names and GitHub template structure. Security-related reproductions follow [SECURITY.md](../SECURITY.md).
