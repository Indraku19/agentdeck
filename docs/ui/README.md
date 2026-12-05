# AgentDeck workspace design

AgentDeck uses a calm dark workspace with mint reserved for the primary action and positive signals. Project knowledge, conversation, and execution remain separate views of the same project.

## Shared patterns

- Project navigation contains Board, Rooms, Workflow, and Context. Accounts, Agents, Activity, Docs, and Settings apply across the workspace.
- The topbar shows location and execution capacity; the footer shows connection/save feedback and technical metadata.
- [Design tokens](../../web/src/styles/tokens.css) define surfaces, text, semantic colors, spacing, and controls. Shared component and responsive rules live in [layout styles](../../web/src/styles/layout.css).
- Each view has a leading action. Secondary actions remain visible without competing with planning or delegation. Destructive actions retain explicit confirmation.
- On narrow screens navigation is a modal sheet. Task detail uses the viewport width; the Board scrolls horizontally within its own area.
- Modal focus returns to the initiating control, with a visible navigation fallback when a transient menu has disappeared. Project switching supports arrow keys, Home, End, and Escape.

## Meaning of status

Setup is advisory and derived from current workspace/runtime data. It does not certify repository cleanliness, permission grants, available quota, or dispatch acceptance. Those gates remain server-owned.

The UI distinguishes configured agents from live runs, provider reports from checks, review approval from completion, and local integration from a remote push. Sample projects are labeled. Missing or uncertain evidence remains visible.

Context saves update shared content. Publishing advances its revision; existing task context is not silently upgraded by a visual refresh.

## Validation and remaining product research

See [testing instructions](../testing.md) for the synthetic browser check and repository checks. The browser matrix covers seven pages, four task tabs, thirteen modal flows, keyboard/focus behavior, search recovery, setup, failures, long content, and offline feedback at three viewport sizes. Screenshots in this directory contain repository fixtures only.

Provider execution is covered by existing synthetic runtime tests, not by a paid live run in this redesign. A first-time-user usability session is still needed to establish whether someone can complete a real small project without guidance; automated checks do not establish that outcome.
