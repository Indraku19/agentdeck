# Phase 0 — Research & Authentication Feasibility

Audited November 26, 2026; complete source snapshots are recorded in [references.json](references.json). Initial workspace was empty; Git and Phase 0 tooling were created in that session. This audit inspected relevant authentication and session-management paths rather than performing a full security audit of every dependency across all products.

## Current decision

**HOLD MVP.** Technical isolation of two personal accounts has not been verified. No official path guaranteeing two independent consumer sessions under the same macOS user was found in the inspected sources. User accounts were confirmed as Personal Google / AI Pro / Ultra. An additional product-support gate applies: Google's [official FAQ](https://antigravity.google/docs/faq) restricts headless CLI usage for scripting/CI and states that third-party application or agent wrappers are not supported on consumer plans. This is a provider support statement that must be resolved prior to an MVP, not a finding that all ordinary terminal usage is prohibited.

Do not conclude parallel authentication is impossible: version-specific selector/scoping mechanisms still require verification. Do not infer success from a README, profile name, token file existence, or model response. Technical feasibility and official support are two separate gates; a technical PASS does not automatically clear the product-support gate.

## Verified environment

macOS 26.7.2 (`arm64`), Node 24.21.0, `agy` 1.5.14 at `~/.local/bin/agy` (Mach-O ARM64). `--help` confirmed `print`, interactive prompts, conversation resume, and ACP support. No account/profile isolation flag was observed in top-level help output. `GEMINI_HOME` and scoped keyrings must not be treated as official contracts based solely on third-party references.

`cmux` was unavailable during the baseline `doctor` check and was subsequently installed (app/CLI 0.65.2 (113), cask 0.65.2.2; universal Mach-O including ARM64). Default socket permissions restrict access to child processes of `cmux`: connections from external terminals are denied. Direct tests ran inside the `cmux` terminal UI without weakening socket access. Current environment details are in [environment.json](environment.json). `sysctl` confirmed Apple M4 with 17,179,869,184 bytes of RAM (16 GiB); two-agent throughput and RSS remain unmeasured. ARM64 binary compatibility alone does not prove concurrency fits within memory budgets.

## Repository audit

### mqnoy/orca-antigravity-flow

[worker/main.mjs](https://github.com/mqnoy/orca-antigravity-flow/blob/b88a571ee17fbaa331b03f273f35db8b128afe46/worker/main.mjs) contains:

- `buildAgyCommand` (approx. lines 199–263): overrides `HOME`/`GEMINI_HOME`; terminal commands add `SSH_CONNECTION` and clear DBus. Prompts pass via `-i` or shell-read files. This is a file-separation candidate only; clearing DBus does not isolate macOS Keychain.
- `checkAccountAuthStatus` (approx. lines 901–975): reads candidate token/account files and treats non-empty text or token fields as logged-in state. This does not verify live identity or independent refresh behavior.
- `fetchAccountQuota` (approx. lines 1030–1090): runs `agy -p /usage` with a timeout; environment sanitization strips several shared LS variables. Interactive launches and quota checks use different environments, so one path passing does not prove the other is isolated.
- Login commands (approx. line 1809) use yet another `HOME`/`GEMINI_HOME` and DBus configuration. Each execution path requires separate testing.

Manifest declares MIT license; trusted Orca worker plugin with terminal send/read and workspace write access. Node/Orca plugin runtime provides no proof of ARM64 authentication isolation. Adopt account/workflow binding concepts; do not adopt file-presence login checks or treat SSH spoofing as an official mechanism.

### stablyai/orca

[native-macos-credentials.ts](https://github.com/stablyai/orca/blob/3e227259249d2daa02ce89f927036bb931fcd1b1/src/main/antigravity/native-macos-credentials.ts) accesses default `gemini` / `antigravity` Keychain targets. [native-account-service.ts](https://github.com/stablyai/orca/blob/3e227259249d2daa02ce89f927036bb931fcd1b1/src/main/antigravity/native-account-service.ts) `selectAccount` writes selected credentials to the active backend and reads them back; `prepareForLaunch` checks that the selected account remains active. This is account switching with integrity checks, not proof of parallel account isolation.

[native-credential-backend.ts](https://github.com/stablyai/orca/blob/3e227259249d2daa02ce89f927036bb931fcd1b1/src/main/antigravity/native-credential-backend.ts) distinguishes keyrings, remote/WSL file stores, and fallback markers, rejecting ambiguous authority during fallback. [antigravity-host-acp.ts](https://github.com/stablyai/orca/blob/3e227259249d2daa02ce89f927036bb931fcd1b1/src/main/antigravity/antigravity-host-acp.ts) notes that host `agy` uses its own login/history and that `GEMINI_HOME` in that binding is not a sign-in isolator. The managed path in [antigravity-agy-orca-home.ts](https://github.com/stablyai/orca/blob/3e227259249d2daa02ce89f927036bb931fcd1b1/src/main/antigravity/antigravity-agy-orca-home.ts) passes `--gemini-dir`/`--app-data-dir`; do not equate managed ACP paths with interactive `agy` in a terminal.

[agent-launch-prompt-delivery.ts](https://github.com/stablyai/orca/blob/3e227259249d2daa02ce89f927036bb931fcd1b1/src/main/agent-launch/agent-launch-prompt-delivery.ts) distinguishes `journaled`, `terminal handoff`, and `unconfirmed`. Key takeaway: PTY writes do not prove a prompt was consumed. ACP offers structured session/operation IDs; plain terminal launches require an uncertain state when acceptance is unobserved.

MIT license; distribution scripts target macOS ARM64. No need to adopt the full Electron IDE dependency graph for a lightweight manager. Never execute Orca's native account/token read functions against user credentials.

### manaflow-ai/cmux

[CLI/CMUXCLI+TerminalCreation.swift](https://github.com/manaflow-ai/cmux/blob/fcb16b6718a5bb1999b06615b3a2d2dc0545654d/CLI/CMUXCLI%2BTerminalCreation.swift) forwards the initial command as `initial_input` to `workspace.create` followed by Enter; the shell interprets that string. [docs/cli-contract.md](https://github.com/manaflow-ai/cmux/blob/fcb16b6718a5bb1999b06615b3a2d2dc0545654d/docs/cli-contract.md) details workspace/surface IDs, CLI flags, and workspace environments that may be persisted to disk. `--layout` can ignore the initial command. Therefore, invoke the CLI via argv arrays, strictly POSIX-quote shell values, exclude secrets from command/env manifests, and avoid `--layout` in the PoC.

Fits well as an execution layer: native Swift/AppKit + Ghostty, PTY, and socket API already exist. Release workflows verify ARM64/x86_64 with macOS 14.0 deployment target. Upstream HEAD may differ from installed releases, so runtime capabilities and `--help` must still be checked dynamically.

[LICENSE](https://github.com/manaflow-ai/cmux/blob/fcb16b6718a5bb1999b06615b3a2d2dc0545654d/LICENSE) specifies `GPL-3.0-or-later` by default, with certain server components licensed differently. Use `cmux` as an external application; if bundling or copying components later, conduct a separate license review. No need to build another terminal emulator.

### herdrdev/herdr

[src/integration/targets.rs](https://github.com/herdrdev/herdr/blob/e8d7d9705a7a2c89cef4dd42079379f05685af87/src/integration/targets.rs) installs Antigravity lifecycle hooks; [src/integration/env.rs](https://github.com/herdrdev/herdr/blob/e8d7d9705a7a2c89cef4dd42079379f05685af87/src/integration/env.rs) references global hooks under `~/.gemini/config`, distinct from runtime files in `~/.gemini/antigravity-cli`. This provides session observability, not OAuth isolation.

[src/cli/agent/bindings.rs](https://github.com/herdrdev/herdr/blob/e8d7d9705a7a2c89cef4dd42079379f05685af87/src/cli/agent/bindings.rs) defines prompt/await semantics, including failure handling when an agent blocks or is never observed starting work. [src/persist/writer.rs](https://github.com/herdrdev/herdr/blob/e8d7d9705a7a2c89cef4dd42079379f05685af87/src/persist/writer.rs) persists snapshot/recovery history. Takeaway: use explicit state machines and readiness tracking; never treat terminal output text as proof of turn completion.

Apache-2.0, Rust TUI/PTY/VT runtime. Release workflow lists `aarch64-apple-darwin`; build was not run. Do not adopt Herdr's terminal runtime alongside building a new runtime; `cmux` remains the preferred execution layer.

### shyim/agm

[internal/credstore/credstore.go](https://github.com/shyim/agm/blob/064861a1e26088fe8ac914188fe883e0fc11b982/internal/credstore/credstore.go) uses global service/account constants. The macOS writer deletes matching items, writes replacements, and grants broad access (`-A`). Credentials pass via `security -w` argv, risking exposure in process inspection. Do not adopt this pattern.

[internal/api/api.go](https://github.com/shyim/agm/blob/064861a1e26088fe8ac914188fe883e0fc11b982/internal/api/api.go) defines product-specific OAuth client parameters and a loopback flow. In the audited path, authorization URL/callback lacked visible `state`/PKCE validation. Reusing third-party client constants does not constitute an officially supported integration. AgentDeck does not copy those client constants or implement that flow.

[internal/crypto/crypto.go](https://github.com/shyim/agm/blob/064861a1e26088fe8ac914188fe883e0fc11b982/internal/crypto/crypto.go) uses AES-GCM, but the default master key is stored in `.mk` alongside the encrypted store. Such encryption provides no boundary against a reader with access to both files. Quota-based `auto-switch` conflicts with project constraints and is not used.

Go provides darwin paths, though ARM64 builds were not tested. README references a LICENSE file, but no LICENSE file was present in the audited snapshot; do not copy any implementation without clear permission/licensing.

## Official mechanisms and evidence boundaries

| Path | Official evidence | Independent per account on this machine? |
|---|---|---|
| Personal browser OAuth + keyring | [Authenticate](https://antigravity.google/docs/install) | Not established; docs mention local credential sharing |
| Manual SSH OAuth | Authenticate | Official login flow; not proof of local macOS Keychain isolation |
| Enterprise / Google Cloud ADC | Authenticate | Per-process credential candidate with different billing/entitlements; untested |
| Gemini API key via provider setting | Authenticate | Official API-key path; not two personal subscription sessions |
| Enterprise SDK / API key | Authenticate + SDK docs | Research alternative, not the experimental Node CLI manager |
| `HOME`/`GEMINI_HOME`, IDE profiles | Third-party references | File-separation candidate only |

Local binary strings mention `AGY_ACCOUNT` and `ANTIGRAVITY_CREDENTIAL_SCOPE`. String presence is not a contract, does not document provisioning/refresh/keyring namespaces, and no official documentation for them was found. They were not used in the PoC. Because the Antigravity binary is proprietary rather than open-source, internal claims are bounded strictly to executable observations and public documentation.

[Official changelog v1.5.9](https://antigravity.google/docs/changelog) describes a per-session file fallback when Keychain writes fail so Keychain dialogs do not repeat on every token refresh. This does not promise cross-account isolation or prevent dialogs across process restarts. In test A, the user chose Cancel on the Reset/Cancel popup, and the provider wrote a `0600` credential file in the candidate profile. Only file metadata was inspected; proof of persistence and authority must come from restart/identity behavior rather than reading tokens.

## Security and feasibility

Credentials belong strictly to the provider; the metadata manager holds no secrets. Never import credentials, copy tokens to SQLite, or save terminal transcripts or OAuth URLs/codes. `0700` directories reduce cross-user access but do not sandbox processes running under the same OS UID; agents can still read accessible files. Shared backends, browser SSO, and credential stores may share identity even across separate folders.

The PoC verified tooling and file/environment separation. Interactive login A and a popup-free short restart were user-confirmed, with header A visible after restart. The initial Keychain popup offered Reset/Cancel and the user chose Cancel. The user also reported three terminals with three different accounts; backend independence, overlapping requests, and token refresh remain unverified. Under user direction, interactive testing stopped and the SQLite/`cmux` CLI core was built for subsequent manual tests. The [two-account protocol](two-account-protocol.md) defines collision stop conditions, restart/resume, refresh/revoke, host invariance, resource measurements, and GO/FAIL/UNKNOWN gates. Live observations are recorded in [live-test.md](live-test.md), and instructions in [manual-testing.md](../manual-testing.md).

**Recommendation:** finish direct official CLI observation tests before building dashboards. For consumer targets, seek official provider clarification/support or explicitly switch requirements to supported enterprise/API paths prior to MVP. Keep technical feasibility evidence separate from official product-support approval. Separate OS users or VMs may provide stronger boundaries at higher UX and memory cost; untested and not a final recommendation.
