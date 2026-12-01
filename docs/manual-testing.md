# Experimental CLI manual testing

This guide covers the separate **experimental cmux/session-manager CLI**. For the current web application and task runtime, use [testing.md](testing.md). Historical authentication observations are recorded in [Phase 0 research](research/phase-0.md); repeat the relevant checks before claiming that a new provider/CLI version preserves account isolation.

## 1. Prepare a test environment

Use one control terminal inside an authorized cmux workspace. The default cmux socket can reject processes that were not launched inside cmux; do not weaken that access policy to make an external terminal work.

Stop only old test processes you own with Ctrl-C, without logging out. The manager tracks sessions created through its registry. Existing manually opened terminals are not imported or stopped automatically. Avoid running two test processes against the same profile outside the registry.

```sh
cd /path/to/agentdeck
npm ci --ignore-scripts
npm run build
npm test
npm run agentdeck -- doctor
npm run agentdeck -- init
npm run agentdeck -- profiles
```

Check that the official `agy` executable and cmux are available. `socketReachable` should be true in an authorized cmux terminal. Newly initialized test profiles require identity verification. A Node SQLite experimental warning is not itself a login failure.

## 2. Start the first account

```sh
npm run agentdeck -- start account-a --experimental
```

Return to the control terminal after the workspace opens. The reported session ID, workspace/window/surface IDs and `workspace-open` state establish that cmux created a workspace. They do not prove that the provider is authenticated or ready.

In the workspace titled `AgentDeck:<session-id>`, complete official login if requested. Verify the identity in the provider's own interface. Do not put passwords, tokens or authentication codes in a chat, issue or registry. Keep the workspace title and placement unchanged during the initial ownership check.

If a Keychain dialog appears, record its sanitized text. Do not reset Keychain or change global credentials as a workaround. A successful login after dismissing a dialog does not establish which credential store was used.

## 3. Start the second account

```sh
npm run agentdeck -- start account-b --experimental
npm run agentdeck -- sessions
```

Use an authorized, distinct test identity for B. After B logs in, return to A and verify that A is still A. If B adopts A's identity or changes A's session, record an identity collision and stop the test. Do not swap tokens to conceal the result.

Expected ownership evidence includes separate session IDs and cmux workspace UUIDs. The two-session capacity applies to sessions managed by this registry, not every process on the machine. To test capacity in a disposable setup:

```sh
npm run agentdeck -- profile-add account-c
npm run agentdeck -- start account-c --experimental
```

The third start should be rejected with `CAPACITY` while two reservations remain active.

## 4. Verify prompt delivery and overlap

In A, send: `Reply exactly A_READY. Do not use tools or access any files.` In B, use `B_READY`. These marker responses verify delivery; account identity must still be checked through the provider's own interface.

For an initial prompt on a fresh launch of an already authenticated test profile:

```sh
npm run agentdeck -- start account-a --experimental --prompt-file examples/prompt-a.txt
npm run agentdeck -- start account-b --experimental --prompt-file examples/prompt-b.txt
```

The experimental CLI reads the file at launch with a 64 KiB limit. It does not copy the content into its metadata database. However, the launch mechanism can expose the prompt through provider process arguments or provider-owned history/transcripts, and its file path can appear in cmux metadata. Use nonsensitive test prompts. Do not change the file before the provider starts; shell command substitution removes trailing newlines. If login prevents initial delivery, send a manual marker and record initial delivery as unverified.

To establish concurrency, send work to B while A is still active and record the overlapping time interval. Two sequential replies do not prove parallel execution.

## 5. Focus, stop and restart

Replace `SESSION_A` and `SESSION_B` with the UUIDs returned by `sessions`:

```sh
npm run agentdeck -- focus SESSION_A
npm run agentdeck -- stop SESSION_A
npm run agentdeck -- start account-a --experimental
```

Stop closes the entire workspace owned by that session, including its processes and tabs. Save test work first. It does not request provider logout. Verify that B remains active and that restarting A preserves the correct identity. Repeat for B.

The CLI is not a daemon. Closing the control terminal does not automatically stop the agent workspaces. When returning:

```sh
cd /path/to/agentdeck
npm run agentdeck -- reconcile
npm run agentdeck -- sessions
```

Reconciliation checks workspace presence and ownership title. A workspace can exist after the provider process exits. Use `stop` for the owned workspace to release its reservation. An unavailable or ambiguous workspace is `unknown`, not assumed complete.

## 6. Failure and ownership scenarios

| Scenario | Expected result |
| --- | --- |
| Start without `--experimental` | Rejected without launching the provider. |
| Start a profile already active in the registry | `PROFILE_BUSY`. |
| Start a third managed session | `CAPACITY`. |
| Use an unauthorized cmux socket context | `CMUX_UNAVAILABLE`, without a new reservation. |
| Rename a managed workspace manually | Focus/stop rejected with `OWNERSHIP_MISMATCH`. |
| cmux times out during creation | Session becomes `unknown`; no automatic duplicate launch. |
| Close a workspace manually | Reconciliation marks it closed when listing succeeds. |
| Request an unregistered session ID | `SESSION_NOT_FOUND`. |

If creation times out without a known target UUID, inspect cmux manually for the session's ownership title. Only after confirming that no associated workspace/process remains:

```sh
npm run agentdeck -- resolve-unknown SESSION_ID --confirmed-closed
```

This records a manual closure confirmation and releases the reservation. It does not stop a process, repair credentials or verify authentication. Reconcile an interrupted launch before resolving it.

## 7. Refresh and resource use

Keep both test sessions alive through the provider's natural refresh interval, then repeat marker and identity checks. If the refresh interval was not observed, record `NOT TESTED`. Logout/revocation scenarios require separately authorized disposable accounts because they can affect shared provider credentials.

Use Activity Monitor to measure the complete process tree, idle/peak CPU, memory pressure and swap. Avoid counting a shared backend twice. Historical resource targets are design goals, not measurements of the current machine or release.

## 8. Report results

Use account aliases rather than real identities:

```text
AgentDeck commit:
macOS / CPU / Node:
agy version:
cmux version:
A login / restart:
B login / restart:
A remained A after B login:
Overlapping execution interval:
Refresh:
Sanitized Keychain dialog:
RSS / CPU / memory pressure:
FAIL / UNKNOWN / NOT TESTED cases:
```

See the [two-account protocol](research/two-account-protocol.md) for the original acceptance gate. Re-check the provider's current official documentation and account terms before treating a technical test as evidence of official third-party integration support.
