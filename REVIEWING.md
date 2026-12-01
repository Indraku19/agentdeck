# Pull request review guide

This guide is for reviewing changes to the AgentDeck repository. The application's independent reviewer agent follows the separate [autonomous task protocol](docs/autonomous-division.md).

## Review responsibilities

Read the problem statement, the current diff and relevant surrounding code. Establish the expected behavior before judging the implementation. Check that the patch solves the stated problem without unrelated scope or unsupported claims. Apply the [commenting guide](COMMENTING.md) when recording findings.

A useful review covers correctness, meaningful failure paths, security/privacy impact, maintainability and validation. UI changes should include appropriate evidence of layout, keyboard behavior, errors and responsive behavior. Treat reports of tests as claims until supported by the command/output or CI result.

## AgentDeck-specific invariants

| Area | What to inspect |
| --- | --- |
| Scheduling | Global capacity, one-run-per-account locks and shared task/room capacity remain enforced. Dependencies are Done before dependent dispatch, including interrupted/resumed paths. |
| Roles and acceptance | PM plans are validated atomically; developer/reviewer ownership and current generations are checked. Stale callbacks, empty submissions and provider exit codes cannot accept work. |
| Review and Git integration | Independent approval, fresh recorded checks and reviewed-content validation precede automatic local integration. Dirty repositories and conflicts remain blockers; changes are not silently overwritten or pushed remotely. |
| Interruptions and restart | Work/check cancellation supersedes earlier generations, obsolete native contexts cannot reappear, and uncertain runs remain visible rather than being guessed successful. |
| Accounts and providers | Authentication, identity confirmation, provider permission failures and quotas are respected. No credential swapping or automatic quota bypass is introduced. |
| Local security | Loopback/origin/session checks, repository-root validation, symlink handling, secret-file permissions, index/diff filtering and error redaction are preserved. |
| Persistence and API | State transitions, optimistic version checks, idempotency, transaction boundaries and migrations preserve existing workspace/account data. |

Use these as relevant questions, not a reason to demand every check for every PR.

## Evidence and severity

A finding should identify the affected location, a concrete trigger, the observable failure or risk, and a feasible correction or verification step. Distinguish confirmed behavior from inference. Check whether the existing code already handles the case before requesting a fix.

| Priority | Meaning |
| --- | --- |
| P0 | A critical, immediate issue with a demonstrated broad impact; use sparingly. |
| P1 | A serious correctness, security or data-integrity defect requiring correction before merge. |
| P2 | A substantive defect in a supported scenario or an acceptance requirement. |
| P3 | A lower-impact improvement; normally a suggestion rather than a merge blocker. |

Record all material findings and group duplicate root causes. A preference about naming or formatting is not a correctness defect. Avoid inventing findings to fill a review quota.

## Validation and outcomes

Run focused checks for the changed behavior. Use `npm run build` and `npm test` for the full repository checks when appropriate. Documentation-only PRs normally need link/path/example checks. See [testing](docs/testing.md). Do not dispatch live paid provider runs or destructive authentication scenarios without authorization.

Use GitHub review states deliberately:

- **Comment** for questions, non-blocking feedback or a partial review.
- **Request changes** for actionable merge-blocking defects, with evidence and priority.
- **Approve** when the reviewed revision satisfies its scope and no blocking findings remain.

An author cannot provide independent review of their own PR. Reassess relevant findings after substantive commits; identify which revision was reviewed. Explain remaining uncertainty instead of certifying untested behavior. CI success and review approval are separate evidence; neither guarantees the absence of defects.

Automated reviewers should identify themselves, inspect the current revision and leave evidence-based findings. Their permissions and merge authority come from repository configuration and maintainer decisions, not this guide or a generated approval.
