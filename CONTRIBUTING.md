# Contributing to AgentDeck

Contributions to code, documentation, tests, accessibility and reproducible bug reports are welcome. Participation follows the [code of conduct](CODE_OF_CONDUCT.md).

## Before starting

Search existing issues and pull requests. For a substantial feature or a change to authentication, scheduling, persistence or Git integration, open an issue describing the concrete problem and intended behavior before investing in a large implementation. Small documentation corrections and focused bug fixes can go directly to a PR.

Read the [README](README.md), [architecture](docs/architecture.md), [Division Studio](docs/division-studio.md) and [autonomous workflow](docs/autonomous-division.md). The [maintainer](MAINTAINERS.md) can clarify scope and direction. Feature requests are proposals, not commitments or delivery dates.

## Set up a development checkout

```sh
git clone https://github.com/Indraku19/agentdeck.git
cd agentdeck
npm ci --ignore-scripts
npm run dev
```

External contributors can fork the repository when access and repository settings allow it, then clone their fork. Branch names should describe the change, for example `docs/review-guide` or `fix/stale-review-result`; coding agents use `codex/` branches by default.

Use Node.js 24+, Git and the platform/provider prerequisites in the README. Unit and integration tests use temporary state and adapters. Live provider testing can consume quota and modify a linked repository; use an authorized test account and a disposable Git repository.

## Make a focused change

- Explain the user-visible problem and expected outcome.
- Follow nearby TypeScript/React patterns and keep shared contracts in `shared/`.
- Preserve existing accounts, profile data, worktrees and unrelated user changes.
- Keep authentication, one-run-per-account, global capacity, worktree separation and dependency gates intact.
- Preserve role/ownership/generation checks, recorded verification and independent review before automatic local integration.
- Never include credentials, OAuth callbacks, raw authentication codes, private transcripts, `.agentdeck` state or `.env` files in a patch.
- Document changed behavior and meaningful limitations. Add regression coverage for behavioral changes; small prose-only fixes do not need implementation-mirroring tests.

## Validate the change

For code changes, run the checks relevant to the modified behavior, then the same build and test checks used by CI:

```sh
npm run check
npm run build
npm test
```

See [testing](docs/testing.md) for individual test files and manual scenarios. State exactly what ran and what did not. A provider claiming success is not a recorded test result.

For documentation-only changes, check relative links, file paths, commands, examples and formatting. If package metadata or executable configuration changes, run the relevant package/build checks too.

## Open a pull request

Use the PR template. A useful description explains:

1. The concrete problem and resulting behavior.
2. The implementation and any material compatibility or migration impact.
3. Validation commands and outcomes, plus outstanding checks.
4. Screenshots for UI changes, with personal data and secrets removed.

Link related issues. Keep unrelated cleanup separate. Mark unfinished work as a draft. Do not request a reviewer by repeatedly mentioning people or posting the same request in several places.

Reviewers follow [REVIEWING.md](REVIEWING.md); everyone commenting follows [COMMENTING.md](COMMENTING.md). Authors should answer actionable feedback, explain disagreements and summarize the changes made. A reviewer reassesses the current revision after substantive updates. Maintainers decide whether and how a PR is merged.

## AI-assisted contributions

AI assistance is welcome. The submitting contributor remains responsible for correctness, source provenance, permission to contribute and validation. Mention material AI assistance when it helps reviewers understand the work. Check generated code, claims, citations and comments yourself. Label unverified concerns as questions; do not post generated review output as established findings without evidence.

Coding agents should read [AGENTS.md](AGENTS.md). Neither a generated approval nor a green test badge replaces repository review.

## Licensing

Submit work you are entitled to contribute under the repository's [GNU GPL v3-only license](LICENSE) (`GPL-3.0-only`). Retain existing copyright and third-party notices. If introducing a dependency or copied material, identify its origin and license and explain any redistribution requirements. No separate CLA or DCO sign-off process is currently configured.
