# Project governance

AgentDeck currently uses a maintainer-led model. The [repository owner](MAINTAINERS.md) is responsible for direction, repository access, final merge decisions and releases. There is no elected board, technical steering committee or formal membership process.

## Roles

- **Contributors** propose changes and provide accurate provenance and validation.
- **PR authors** keep scope clear, respond to feedback and update documentation and tests.
- **Reviewers** assess correctness, user impact, maintainability and evidence using [REVIEWING.md](REVIEWING.md).
- **Commenters** add reproducible findings, questions or suggestions using [COMMENTING.md](COMMENTING.md).
- **Maintainers** triage work, resolve tradeoffs, moderate participation and decide acceptance and release readiness.

These are repository roles. They are separate from the PM, developer and reviewer agents that AgentDeck runs inside a user's project. An in-app agent decision does not grant GitHub review, merge or release authority.

## Decisions

Use issues for larger proposals and PRs for concrete, reviewable changes. Describe the problem, alternatives, tradeoffs and evidence. Keep decisions on the issue or PR so future contributors can understand them. Maintainers make the final decision after considering relevant feedback; acceptance is not determined by comment count or automated approvals.

For disagreements, summarize the competing options and their user impact. Ask for maintainer input. Community concerns follow the code of conduct rather than being debated in a technical review thread.

## Merges and releases

Maintainers consider review findings and relevant checks before merging. Required checks, required approvals, CODEOWNERS enforcement and merge permissions are enforced only when configured in GitHub; this documentation does not enable them.

Release notes should identify actual changes, compatibility implications, verification and known limits. Package version `0.1.0` by itself is not evidence of a published release. Security changes follow coordinated disclosure where possible.

Trusted contributors may be invited to maintain areas after sustained contributions and review participation. Any access change is an explicit repository-owner action, not an automatic consequence of this policy.
