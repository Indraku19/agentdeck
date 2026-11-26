# AgentDeck UI prototype

The local React/Vite application implements the agreed Kanban design. All accounts, repositories, plans, replies, file references, check results, and runtime statuses are **demo data**. It does not connect to the CLI metadata database, read credentials, access project files, or invoke an AI provider. Browser-local state is stored under `agentdeck-ui-demo-v1`.

## Start

```sh
npm ci --ignore-scripts
npm run dev
```

Open `http://127.0.0.1:5173/`. Vite binds to loopback only. `npm run build` typechecks the CLI and web UI, then creates `dist/web`; `npm run preview` serves the production build on loopback port 4173.

## Included flows

- Project boards with Backlog, Ready, In progress, Review, Done; filtering and search.
- Drag/drop and keyboard-accessible Move menus. Transitions enforce dependencies, assignment, two slots, one active turn/account, and review evidence.
- Task Overview, Conversation, Changes and Context tabs, plus full task view and editable briefs.
- Demo planner with editable goal, mode/account selection, draft task edits, repository/account assignment, dependency selection, removal/addition, and explicit approval into Backlog. Approval never dispatches work.
- Account handoff with editable context and explicit confirmation. Source messages keep their original account identity. Destination conversation is simulated; no native history or credential is transferred.
- Shared context library with revisions and excluded sources; new revisions affect future instructions, not past turns.
- Account profiles, agent presets, activity history, command palette, preference switches, and scoped demo reset.
- Project-specific boards, no cross-project search filters, responsive task panels, visible focus, reduced motion, Radix modal focus handling, and keyboard shortcuts.

## Manual QA

1. Open AD-24, inspect its account/repository/context, and send a demo instruction in Conversation. Confirm the response explicitly says it is simulated.
2. Use Plan work, change a draft title, and approve. Cards appear in Backlog; active count does not increase.
3. Attempt to start AD-25 while both slots are occupied. It must remain Ready.
4. Attempt to mark AD-29 Ready while AD-24 is incomplete. Dependency validation must reject it.
5. In AD-24, open Demo scenarios and simulate account limit. Conversation offers Review handoff. Confirm a handoff to Work; old Personal messages retain their author and no agent is launched.
6. Publish a demo context revision. Existing turns retain their original revision; the next instruction uses the new one.
7. Switch to Developer Docs or Playground. Commerce tasks must be absent; Playground has a usable empty board.
8. Reload. Demo edits persist locally. Settings → Reset demo restores only this UI's sample data, after confirmation.
9. Inspect at 1440, 1280 and 1024 px. Board may scroll horizontally within its container; sidebar and action controls stay reachable. On narrow screens task details occupy the remaining workspace.

## Still pending

Real service/API integration, provider authentication and ACP, runner events, actual context indexing, Git worktrees/artifacts, real permission handling and workflow scheduling, project directory onboarding, and Tauri packaging. The three workflow modes currently change demo plan metadata only; none executes an automatic workflow.

The visual design was guided by the available UI/UX Pro Max and UI Styling skills. No third-party application source was copied into the UI.
