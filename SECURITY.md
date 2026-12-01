# Security policy

## Scope and supported code

AgentDeck is in pre-release development. Security fixes target the current `main` branch. A separate supported-release or backport schedule has not been established.

Relevant reports include authentication or account confusion, credential exposure, unauthorized local API actions, filesystem/path escape, unsafe command execution, persistence corruption and bypasses of task role, generation, review or integration guards.

## Report a vulnerability privately

Do not include exploit details, credentials, identities or private repository contents in a public issue, PR or review comment.

If the repository offers GitHub **Report a vulnerability**, use that private reporting flow. Availability depends on GitHub features, repository visibility and configuration; this policy does not claim it is enabled. Otherwise use the private contact routes in [MAINTAINERS.md](MAINTAINERS.md). If no private route is published, open only a minimal **Private contact channel requested** issue and wait for a channel before sharing details.

Once a private channel is available, include:

- Affected commit/version, platform and relevant provider/CLI versions.
- A concise description, concrete impact and prerequisites.
- A minimal reproduction using synthetic data and a disposable repository.
- Sanitized evidence and any proposed mitigation.

Do not attach `.agentdeck` directories, workspace databases, profile directories, API-key files, `.env` files, OAuth callback URLs or authentication codes. If a credential has already been exposed, revoke it through the provider's official controls; do not repost it as evidence.

Maintainers will assess reports and coordinate fixes and disclosure where practical. No response-time, bounty or confidentiality guarantee is currently offered. Provider-service vulnerabilities should also follow the affected provider's reporting policy.

## Operational boundaries

- The service binds to `127.0.0.1` and checks request origin/session boundaries. Keep deployment within the documented local-use model.
- Repository allowlists, worktree boundaries and sensitive-file filtering limit what the application selects or operates on. Agents can execute commands with the permissions of their configured process; a Git worktree is not an OS sandbox.
- Profile directories separate local configuration. Processes under one macOS user can still share Keychain or other provider-owned resources; confirm identities through official flows.
- API keys for compatible endpoints are stored in restricted local files outside `workspace.db`; they are not claimed to be encrypted by AgentDeck.
- Agent prompts and selected context are sent to the configured provider. Review your provider settings and the repository context you authorize.
- Quotas and permission failures remain explicit blockers. Do not weaken authentication, provider permissions or cmux socket access as a troubleshooting shortcut.

Security-sensitive changes need focused review and regression evidence. See [REVIEWING.md](REVIEWING.md).
