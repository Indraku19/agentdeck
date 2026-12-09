# Agent skills

AgentDeck agents have a name, a workflow role, a selected AI account, optional reusable skills, and optional additional instructions. A Coordinator plans work, a Contributor completes tasks, and a Reviewer independently checks the results. The `custom` role remains available for existing custom contributors. Skills never change these permissions.

## Choose skills

Open Agents, then Add agent or Edit agent. Choose Add skills to search the shared library and inspect each package with View skill. AgentDeck includes small, original guides for Copywriting, UX writing, Research synthesis, and Quality review. These are AgentDeck guides, not copies of similarly named community packages.

Choose up to eight skills per agent. Additional instructions describe preferences such as tone, language, or working style. The project and division knowledge pages hold shared briefs, decisions, and constraints.

Legacy job titles, tags, colors, focus, and instructions remain stored. The editor combines existing focus and instructions for display; saving without changing that field preserves both original values. Editing the combined field moves the legacy focus into the full instruction text once. The runtime then derives a focus summary from the assigned skills or agent name. Names keep their existing mention handles when edited. Colors are selected automatically for new agents. Model overrides and agent activation are under Advanced settings.

## Import a package

In the library, select Import skill and choose:

- **Local skill folder:** choose a folder or paste its absolute path. The folder must contain `SKILL.md`.
- **Public GitHub repository:** paste a repository URL for a root skill, a skill-folder URL such as `https://github.com/owner/repo/tree/main/skills/example`, or a `blob` URL ending in `SKILL.md`. URLs accept a single-segment branch/tag or a commit SHA. For branch names containing slashes, use the full commit SHA in the URL.

Preview the description, instructions, files, license, compatibility requirements, and source version before selecting Add to library and select. This saves the package to the shared library and selects it in the current agent draft. Save the agent to apply its assignments. A failed preview leaves the library unchanged.

`SKILL.md` uses YAML frontmatter with a lowercase `name` and a `description`, followed by Markdown instructions. The importer supports plain, quoted, folded, and literal scalar values for `name`, `description`, `license`, and `compatibility`. Other metadata remains in the original file. Supporting files may include references, templates, binary assets, and scripts.

Imports are bounded to 40 files and 128 KiB of packaged content, with 64 KiB per file and 32 imported packages in the library. Hidden files and dependency folders are excluded. Private credential paths, symbolic links, hard links, Git submodules, invalid paths, and oversized files are refused. Local imports respect configured allowed roots. Text credentials are redacted before preview and storage. Binary resources are retained as base64.

GitHub imports use HTTPS on fixed GitHub hosts, refuse redirects, resolve the requested revision to a commit, and fetch files from that commit. Private repository credentials are not read or forwarded. Download a private skill yourself and import its local folder instead. Importing does not run scripts, install dependencies, or start a provider.

## Versions and execution

Each imported package has a content digest and an immutable library ID. Import a changed version as a new package, then explicitly select it on the agents that should use it. Existing assignments keep their selected version. A package cannot be removed from the library while an agent uses it.

Task and discussion runs receive only the assigned agent's packages. The initial provider prompt contains a compact skill catalog. API-compatible agents use the read-only `read_skill` tool to load full instructions and package-relative resources on demand, including in planning discussions. CLI agents receive paths to isolated package snapshots and use their provider's file-reading facilities. Claude and Gemini register that snapshot directory for the current invocation; Codex uses its existing read access without adding a writable root. Scripts are not automatically invoked, and tool availability, sandbox permissions, account gates, capacity, and independent review remain enforced.

Running turns keep their captured package content. CLI snapshots are content-addressed and verified before reuse; changed snapshots are visible failures. Provider support is covered with synthetic executables and mocked APIs; live model behavior still depends on the installed provider, permissions, and account.

## Storage and compatibility

Imported packages are persisted in the existing SQLite workspace preferences JSON. Agents store optional `skillIds`. Older workspaces without these fields use an empty imported library and no assignments; no schema migration or account reset is required. Explicit sample-data resets preserve imported skills alongside existing accounts and agents. Snapshots live under the private data directory's `skill-snapshots/` subtree.

The product UI uses English consistently, including workspaces with a previously saved Indonesian display preference. Stored preferences and user-authored content are preserved. Labels such as Work progress, Project knowledge, Initiatives, Data approvals, Completion requirements, and Simultaneous jobs describe the user-visible action while command values and route identifiers remain compatible.
