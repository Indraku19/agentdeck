# Changelog

This file records user-visible changes. Only published releases should receive a dated release heading; the package version alone does not establish a release.

## Unreleased

### Added

- Configurable global agent concurrency (1–16, default 2), shared across tasks and room turns with one active run per account.
- Redesigned responsive workspace navigation, project setup guidance, compact account cards and accessible supporting pages.
- Local React/Vite workspace with a SQLite application service, Kanban tasks, project context and Team room.
- Official CLI-provider adapters and API-compatible endpoint integrations.
- Parallel task execution with account/capacity gates and separate Git worktrees.
- Automatic PM planning, independent task review, revision feedback, recorded checks and local integration.
- Human interruption and PM redirection from task conversations.
- Community documentation, contribution/review guidelines and GitHub issue/PR templates.

### Known limits

- Native integration validation targets macOS Apple Silicon; desktop/Tauri distribution remains planned.
- Same-user macOS credential-store isolation requires explicit identity verification.
- Live provider behavior, permissions, model availability and quotas depend on the selected account and provider.

Keep future entries concise and distinguish features, fixes, compatibility changes and security advisories. Do not publish undisclosed vulnerability details here.
