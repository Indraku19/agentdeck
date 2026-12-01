# Support

Use the [issue tracker](https://github.com/Indraku19/agentdeck/issues) for questions, reproducible bugs and feature proposals. Access depends on the repository's visibility and your permissions. A separate Discord, support mailbox or guaranteed response schedule is not currently published.

## Choose the right route

| Need | Route |
| --- | --- |
| Installation or usage question | Search existing issues, then open a question with the relevant setup details. |
| Reproducible application bug | Use the bug-report issue form. |
| Feature proposal | Use the feature-request form and describe the problem and alternatives. |
| Documentation correction | Use the documentation form or open a small PR. |
| Security concern | Follow [SECURITY.md](SECURITY.md) and arrange a private channel. |
| Harassment or community conduct concern | Follow [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md). |

## Useful diagnostic information

Include the AgentDeck commit/version, macOS version and CPU architecture, Node version, affected workflow mode, provider/CLI version and a small reproduction. Note whether the issue affects the web/runtime path or the separate experimental cmux CLI.

For local checks:

```sh
node --version
npm run check
npm run build
npm test
npm run doctor
```

`doctor` reports environment/CLI discovery and experimental readiness information. Its output is diagnostic, not proof of account identity or successful live execution. Review output before sharing and replace private paths or identity details with aliases.

Do not upload databases, profiles, `.agentdeck` contents, authentication codes or raw provider transcripts. Do not reset the workspace, delete accounts or clear credentials just to collect a bug report. Use a disposable repository for reproductions that write or merge code.

Requests for a provider-account appeal, billing resolution or account quota change belong with that provider's official support.
