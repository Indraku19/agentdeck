# Live authentication test

Date: November 26, 2026 (Asia/Jakarta).

- The user confirmed two accounts were ready and was willing to complete manual sign-in.
- Account types were confirmed as Personal Google / AI Pro / Ultra.
- Baseline: `agy` 1.5.14 ARM64; `cmux` was not installed initially.
- Prototype build and automated tests passed; two private scratch profiles and metadata registry were prepared. Automated test results are not treated as proof of account isolation.
- `cmux` 0.65.2 (113) installed via Homebrew cask 0.65.2.2. Both application and CLI support ARM64; GUI opened.
- External CLI socket calls returned access denied because only `cmux` child processes are allowed. Access policy was not changed; the direct CLI experiment was launched through the native `cmux` terminal instead.
- Empty profile A displayed the official Google OAuth selector instead of silently signing into the host account. This is a startup observation, not proof of isolation.
- The user completed official login A; the CLI header displayed one account identity and no sign-in-required state. The identity value was kept only in ephemeral UI comparison memory, not written to this file.
- The user reported an Antigravity Keychain popup after login. The exact dialog was not captured; keyring/file authority remains `UNKNOWN`.
- Login/identity A: `INTERACTIVE LOGIN OBSERVED`; short-restart persistence observed as described below; token refresh `UNVERIFIED`.
- The user clarified the popup offered Reset and Cancel and chose Cancel. Approximate remembered message: Antigravity Keychain unavailable/not detected. Exact OS dialog was not captured; no Keychain reset was performed.
- Metadata-only check: provider-created `antigravity-oauth-token` exists under profile A with mode `0600`; no keyring-unavailable marker was present at the checked path. Contents were not opened; existence does not establish refresh validity or exclusive credential authority.
- Official Google changelog v1.5.9 describes per-session file fallback after failed Keychain writes; consistent with the observation, but not sufficient to diagnose this exact popup conclusively.
- Profile A was stopped with Ctrl-C and relaunched with the same candidate environment. The user confirmed A restarted directly into account A without a popup, and a later UI snapshot also showed one authenticated CLI header after restart. This is a short-restart persistence observation; refresh remains untested. UI automation encountered a timeout/reset; no identity values were written to disk.
- The user independently reported three terminals with three different accounts and no further popups. This is user-reported evidence; profile environment, independent backend identity, refresh, and parallel request overlap were not independently verified.
- The user requested focusing on building and deferring further live tests to manual testing with instructions. Interactive testing stopped. An experimental SQLite/cmux CLI core and [manual-testing guide](../manual-testing.md) were built; no further live logins or model prompts were executed during the build.
- Login/identity B/C: `USER-REPORTED ONLY`; direct automated comparison failed because UI automation was unavailable. No claim of independent verification.
- Parallel prompt overlap, B restart, refresh/revoke, and resource load: `NOT RUN`.
- Technical authentication feasibility: `UNKNOWN`.
- Consumer wrapper support gate: `NOT SATISFIED` per the reviewed official FAQ; do not proceed to a consumer MVP without a clear support path.

This file records result metadata only—no emails, tokens, OAuth URLs, or terminal transcripts.
