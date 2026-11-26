# Live authentication test

Tanggal: 26 November 2026 (Asia/Jakarta).

- Pengguna menyatakan dua akun siap dan bersedia menyelesaikan login manual.
- Jenis akun dikonfirmasi Personal Google / AI Pro / Ultra.
- Baseline: agy 1.5.14 ARM64; cmux tidak terpasang saat awal.
- Build dan automated tests untuk prototype lulus; dua profile scratch privat dan metadata registry tersedia. Hasil tests tidak dianggap bukti isolasi akun.
- cmux 0.65.2 (113), Homebrew cask 0.65.2.2 installed. Application and CLI support ARM64; GUI opened.
- External CLI socket calls returned access denied because only cmux child processes are allowed. Access policy was not changed. Direct CLI experiment launched through native cmux terminal instead.
- Empty profile A displayed official Google OAuth selector instead of silently signing into host account. This is a startup observation, not proof of isolation.
- User completed official login A; CLI header contained one account identity and no sign-in-required state. Identity value kept only in ephemeral UI comparison memory, not this file.
- User reported an Antigravity Keychain popup after login. Exact dialog not captured; keyring/file authority remains UNKNOWN.
- Login/identity A: INTERACTIVE LOGIN OBSERVED; short-restart persistence observed as described below; refresh UNVERIFIED.
- User clarified the popup offered Reset and Cancel; they chose Cancel. Approximate remembered message: Antigravity Keychain unavailable/not detected. Exact OS dialog not captured; no Keychain reset performed.
- Metadata-only check: provider-created `antigravity-oauth-token` exists under profile A with mode 0600; no keyring-unavailable marker at the checked path. Contents were not opened. Existence does not establish refresh validity or exclusive credential authority.
- Official Google changelog v1.5.9 describes per-session file fallback after failed Keychain writes; consistent with the observation but not sufficient to diagnose this exact popup conclusively.
- A was stopped with Ctrl-C and relaunched with the same candidate environment. User confirmed A restarted directly into account A without a popup. A later UI snapshot also showed one authenticated CLI header after restart. This is a short-restart persistence observation; refresh remains untested. UI automation had a timeout/reset; no identity values were written to disk.
- User independently reported three terminals with three different accounts and no further popups. This is user-reported evidence; profile environment, independent backend identity, refresh and parallel request overlap were not independently verified.
- User requested focusing on building and deferring further live tests to manual testing with instructions. Interactive testing stopped. An experimental SQLite/cmux CLI core and [manual-testing guide](../manual-testing.md) were built; no further live logins or model prompts performed during build.
- Login/identity B/C: USER-REPORTED ONLY; direct automated comparison failed because UI automation was unavailable. No claim of independent verification.
- Parallel prompt overlap, B restart, refresh/revoke, resource load: NOT RUN.
- Technical authentication feasibility: UNKNOWN.
- Consumer wrapper support gate: NOT SATISFIED menurut FAQ resmi yang diperiksa; tidak melanjutkan MVP tanpa jalur dukungan yang jelas.

File ini hanya menyimpan metadata hasil, tanpa email/token/OAuth URL atau terminal transcript.
