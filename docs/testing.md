# Testing AgentDeck

Artifact regressions: `node --test test/runtime/artifact-tasks.test.ts` covers all three project modes, PM delegation without repositories, exact-version independent review, tamper/link rejection, idempotency and persistence. Browser fixtures use `test/ui/serve.ts` with a temporary workspace and a provider adapter that refuses live execution; after `npm run build`, run `test/ui/rooms.py` and `test/ui/artifacts.py` against its loopback port 5186 with Python Playwright.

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
node --test test/runtime/configurable-concurrency.test.ts test/workspace/concurrency-settings.test.ts
node --test test/runtime/local-folder-workspace.test.ts
node --test test/runtime/langgraph-workflows.test.ts test/runtime/workflow-api.test.ts
node --test test/runtime/pm-delegation-room.test.ts
node --test test/runtime/room-activation-regressions.test.ts
node --test test/workspace/workspace-service.test.ts test/workspace/multi-agent-registry.test.ts
node --test test/unit/docs-content.test.ts
```

Tests should use temporary directories, disposable Git repositories, synthetic identities and test adapters. Add meaningful regression cases around the changed behavior rather than duplicating its implementation.

## UI and runtime verification

Start `npm run dev` and use an isolated test data directory and disposable linked repository when the scenario changes state. Keep the user's existing authentication and workspace intact. Live provider runs require explicit authorization, valid accounts and sufficient quota.

| Changed area | Useful scenarios |
| --- | --- |
| PM delegation | Valid four-task plan, complete briefs, DAG validation, replay idempotency and updates to existing tasks. |
| Local folder workspaces | Git-free local folder linking, snapshot isolation, baseline diff previews, SHA-256 fingerprints, conflict-safe sync, dangling link rejection, file-to-directory changes, `package.json` `scripts.test` fallback and optional empty-folder Git init. |
| Division Studio & Docs | Division templates, scoped Boards/initiatives, local business modules, atomic proposal approval, saved Results versions, idle room Team edits, English/Indonesian labels and Docs learning paths/guides/glossary filtering. |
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

## Synthetic browser regression checks

The optional Python Playwright check mocks the local HTTP API with repository fixtures. It never contacts a provider or reads private workspace state. In one terminal, run:

```sh
node node_modules/vite/bin/vite.js --port 5178
```

In another terminal, use a Python virtual environment with `playwright` installed and Chromium downloaded (`python -m playwright install chromium`), then run:

```sh
python test/ui/workspace.py
```

It checks all seven pages at desktop, laptop, and narrow viewport sizes, four task tabs, thirteen modal flows, search recovery, mobile navigation, project-switcher keyboard behavior, dialog descriptions, Escape dismissal, focus restoration, failed-save draft preservation, account/provider blockers, long titles, offline feedback, Activity task links, and concurrency-setting save/reload/failure behavior. Screenshots go to `/tmp/agentdeck-redesign-artifacts/`. These are UI checks with synthetic responses; they do not establish successful provider execution or replace a first-time-user usability session.


For the compact agent identity dialog, run against the same Vite server:

```sh
node --test test/unit/agent-identity.test.ts test/workspace/multi-agent-registry.test.ts
python test/ui/agents.py
```

The agent browser check uses synthetic API responses at 1440px and 390px. It covers automatic and custom handles, collisions, reserved mentions, keyboard disclosure and focus restoration, collapsed settings, failed-save draft preservation, command payloads, unchanged hidden edit values, and missing/unconfirmed accounts. It does not contact providers. Screenshots go to `/tmp/agentdeck-identity-artifacts/`.


For skills, imports, and the English product flows:

```sh
node --test test/unit/skills.test.ts test/workspace/agent-skills.test.ts test/runtime/agent-skills.test.ts
python test/ui/agents.py
python test/ui/product-language.py
```

The Python checks use the Vite server on port 5178 (`--bypass-lock` allows an isolated test server while a development server is already running). The skill checks cover metadata, supporting resources, pinned GitHub reads with mocked responses, credential redaction, path/link refusal, authenticated preview, persistence, assignments, explicit sample reset, scoped on-demand API reads, CLI references on new/resumed turns, and task/discussion dispatch. Browser checks cover skill import previews, selected-skill chips, additional instructions, legacy preservation, work modes, task types, and English labels with an older saved language preference at desktop and mobile sizes. All providers and API responses are synthetic.
