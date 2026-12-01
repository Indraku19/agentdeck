# Issue and pull request commenting guide

Good comments help someone decide what to do next. Keep them specific, respectful and grounded in the current issue or diff. This applies equally to humans and AI-assisted commenters.

## Label your intent

| Label | Use |
| --- | --- |
| **Required** | A demonstrated defect or unmet acceptance requirement that should block merge. Include priority and evidence. |
| **Suggestion** | A possible improvement with a clear tradeoff; not a merge blocker unless a requirement makes it one. |
| **Question** | Information needed to understand behavior; state what is uncertain. |
| **Nit** | Optional polish with low impact. |
| **Praise** | Brief recognition of a specific useful decision; no generic filler. |

Use [REVIEWING.md](REVIEWING.md) for priority definitions and GitHub review states.

## Structure a finding

```text
Required [P2]: <concrete problem>
Location: <file/function or an inline diff comment>
Trigger: <supported input or sequence of events>
Observed or inferred impact: <what fails and why it matters>
Evidence: <test, reproduction, or relevant code path>
Suggested next step: <minimal correction or useful verification>
```

For a question, use a shorter form: **Question: Does this path also use the account lock? I could not establish that from this diff; please point me to the guard.** This is a question pattern, not a finding against the current implementation.

When proposing a change, explain the behavior it improves. Mark uncertainty explicitly. Link to the relevant code or authoritative documentation. Place inline comments on the smallest useful changed location and use a summary comment for cross-cutting concerns.

## Keep the conversation useful

- Search the thread and current code before repeating a concern.
- Group the same root cause across several locations instead of posting duplicates.
- Avoid broad rewrites, unrelated feature requests and generated walls of text.
- Explain why a request is necessary; distinguish a requirement from personal preference.
- Credit a resolved finding after checking the new revision, and resolve threads only when addressed or explicitly agreed otherwise.
- Never paste secrets, authentication URLs/codes, customer data or unredacted provider transcripts.
- Avoid pressure through repeated mentions, mass comments or unsolicited outreach.

## Authors and automated tools

Authors can reply with the change made, a verification result, or a reasoned disagreement. Keep technical decisions on the PR.

AI-assisted tools must verify generated claims and references. Do not claim tests ran unless they actually ran, represent an inference as a confirmed exploit, approve unreviewed code, or post duplicate comments on each retry. Label automated output clearly. Maintainers decide review and merge policy.
