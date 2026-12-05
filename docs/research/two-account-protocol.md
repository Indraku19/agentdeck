# Two-account PoC — protocol and acceptance gate

Status as of November 26, 2026: **PARTIAL / UNVERIFIED**. Login A and a popup-free short restart were observed/confirmed; the user reported three terminals running different accounts. Token refresh and backend independence remain untested. Under user direction, subsequent checks are run manually using [this guide](../manual-testing.md); unit tests are not proof of authentication isolation. See [live-test.md](live-test.md).

## Prerequisites

- `cmux` for macOS installed and running; `cmux ping` succeeds. Verify version and capabilities against pinned source contracts.
- `agy --version` and `agy --help` recorded; audited baseline was 1.5.14 ARM64.
- Two legitimate test accounts A and B; the user completes browser OAuth directly. Use test accounts—and ideally a separate macOS test user—so your primary session stays unaffected.
- Minimal model requests are acceptable for testing. Never rotate accounts when rate limits are reached.
- Never copy host tokens, modify Keychain search lists, run `agm switch`, or invoke `/logout` before global side effects are understood.

## Hypotheses

H1: A new process with isolated `HOME`/`GEMINI_HOME` obtains an isolated identity. H1 may fail because macOS Keychain is shared across all processes under the same macOS user. `XDG` and `HOME` are file-separation candidates only, not a security sandbox.

H2: Enterprise SDK/ADC supports per-process credential selection. This is an alternative research track with different entitlement and billing semantics; unverified in this build and not an automatic drop-in for personal subscriptions.

The environment variable `ANTIGRAVITY_CREDENTIAL_SCOPE` appeared as a binary string, but its semantics, Keychain namespace, and official support remain unknown. Do not enable it as a product contract. Spoofing SSH or disabling DBus does not prove macOS Keychain isolation.

## Steps

1. Run `doctor`, `prepare`, and `plan` per README. Ensure profiles A and B start empty on the first run with separate scratch workspaces. Record OS, `agy`, and `cmux` versions and binary hashes.
2. Save a baseline of the host session identity **manually**, without exporting tokens or committing email screenshots to the repository. On a dedicated macOS test user, the host baseline may be absent.
3. Open candidate A inside `cmux`. Complete official sign-in. Observe identity from the official UI/account header rather than model replies or token files. Record only alias `A`. If A signs into the host account automatically, record a collision and stop before testing B until the test environment is safe.
4. Open B while A remains alive. Sign in with a different account. If B immediately reuses A, or logging into B changes A's or the host's identity: result **FAIL**. Never overwrite global tokens to simulate isolation.
5. Re-verify both A and B identities from the official UI, then run non-mutating prompts `Reply exactly A_READY` and `Reply exactly B_READY` concurrently. Marker replies prove dispatch only, **not identity**. Record monotonic/wall-clock start and end timestamps to prove real overlap.
6. Close and reopen process A, then process B. Inspect each identity and conversation ID; resume only the conversation belonging to that profile. Avoid cross-profile `--continue`. Confirm the host session remains unchanged.
7. Test token refresh after natural session/access-token expiration without reading or editing token files. Re-verify A/B identities and run a lightweight request. If refresh windows are unknown, status remains `NOT TESTED`, not `PASS`.
8. Test network disconnect, reconnect, and terminating A while B stays active. Verify B keeps running. Perform revocation/logout only in disposable test environments once global impact is clear; verify B and host remain signed in.
9. Measure RSS across the entire process tree (including shared backends), idle and peak CPU, startup latency, and memory pressure/swap with two active sessions. Never double-count shared backend processes.
10. Store structured evidence containing versions, aliases, case IDs, timestamps, expected/observed outcomes, observer, backend/session references, and results. Never store emails, browser authorization URLs/codes, sensitive prompts, terminal dumps, refresh/access tokens, or raw credential files.

## Current result matrix

| Case | Result | Evidence |
|---|---|---|
| Node/`agy` ARM64 | Local PASS | `doctor` + `file agy`; see `environment.json` |
| Separate A/B directories, mode `0700` | Local PASS | Automated tests + `prepare` |
| Host credentials/LS env excluded | Contract PASS | Environment allowlist tests |
| Shell escaping | Contract PASS | Quotes, substitutions, and backticks remain literal |
| `cmux` launch/socket | PARTIAL | ARM64 app installed, official CLI A launched via UI; external socket restricted by default |
| Two distinct logins / official identities | PARTIAL | A observed; user reported three distinct accounts; backend mapping unverified |
| Real overlapping dispatch | NOT RUN | Depends on live login and `cmux` |
| Restart / resume isolation | PARTIAL | A restarted logged-in; B and conversation resume untested |
| Refresh / revoke isolation | NOT RUN | Sessions not tested past natural refresh window |
| Two-agent RSS / CPU | NOT RUN | No controlled measurements on two mapped profiles |

## Gate decision

`GO` only if distinct identities hold after B login, parallel prompts, restart/resume, and refresh, with the host untouched, `cmux` running, and resource budgets measured. `FAIL` on any identity collision. `UNKNOWN` when evidence is incomplete. Current decision: **UNKNOWN / HOLD MVP**.

Cleanup: exit test processes inside `cmux`. Delete `.agentdeck` only after all test processes have stopped and conversations are no longer needed. Deleting local files does not prove Keychain tokens were revoked; revoke tokens through the provider's official account mechanisms.
