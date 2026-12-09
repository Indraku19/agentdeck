# Division Studio

AgentDeck organizes project work into divisions. A division has an Overview, Discussion, Board, Projects, Context, Results, and Team. The project-level Founder Desk, Board, Approvals, and All Results bring the work together.

## Set up a project

After creating a project, choose the division templates you need. Existing projects keep their rooms, represented as Custom divisions with the same IDs and history. No divisions are created solely because their names match a template.

Available templates are Leadership & Strategy, IT & Engineering, Product & Design, Marketing, Sales, Customer Support, Operations, Finance, People & HR, Legal & Risk, and Custom. Templates suggest modules; Division settings can enable any supported module without deleting disabled modules' data.

Assign existing agents in Team. The coordinator must have the orchestrator system role and the reviewer must have the reviewer system role. Job titles such as Marketing lead do not grant those permissions. Creating or configuring divisions does not start a provider run.

In Accounts & agents → Agents, Add agent starts with Name, Role, and Account. The name generates a unique mention handle; Edit handle lets you choose your own. Creating an agent requires a confirmed account; Manage accounts opens setup when none is available. More settings contains model, job title, tags, focus, custom instructions, and accent color. Role describes system permissions; a job title is descriptive only. Editing a name keeps the existing handle, and saving with More settings closed preserves its values. Existing agents on unconfirmed accounts remain editable, but execution still requires identity confirmation.

General can contain only the leads you choose; it does not need to retain every project agent. Uncheck unwanted members and clear any coordinator/reviewer assignment that refers to them, then save. Removing a room membership preserves the agent, its memberships elsewhere, and historical tasks. A task card's In progress or Review label alone does not lock Team edits. Actual queued instructions, running turns/checks, and active workflow actions remain blockers; the alert identifies the work to stop or cancel. An agent removed from General cannot dispatch an assigned legacy task there until its membership or task scope is corrected.

## Preferences

Project settings and Workspace defaults offer:

- English or Indonesian navigation and core Studio labels.
- Dark, light, or system appearance.
- One project currency, USD by default, and a configurable IANA timezone, UTC by default.
- Project-only divisions, or shared division definitions linked explicitly to projects.
- Review-required, direct-local-write, or manual-only business data policy.
- Structured business records or a documents-focused workflow.
- Initiatives or the parent-project summary as the Projects menu presentation.

Project overrides take precedence over workspace defaults. Changing the default scope does not convert or merge existing divisions. Shared definitions reuse names, modules, and division context; room history, membership, task execution, and business records stay bound to an explicit project. Use the project switcher to work in another linked project.

## Board and initiatives

Project Board shows work across divisions. Selecting a division filters that same set of task records; it does not duplicate tasks. Initiative filters narrow the view further. Cards identify division, initiative, work kind, assigned agent, blockers, and available outputs.

The task states remain Backlog, Ready, In progress, Review, and Done. The mobile status selector and card movement menu provide alternatives to dragging. Workflow mode and scheduler controls remain project-wide even when the Board is filtered.

Projects within a division are initiatives. An initiative can involve several divisions in the same project and includes a goal, dates, status, and additional context. Task details can change division and initiative while work is inactive; assigned authors and reviewers must remain members of the destination division.

## Context

New task packets capture project context, division context, and initiative context. Captured packets remain immutable during active runs. Division context has its own revision and rejects stale edits. Existing project exclusions, provider permissions, and independent review requirements remain enforced.

## Local business modules

| Division template | Modules |
| --- | --- |
| Leadership & Strategy | Goals, Decisions |
| IT & Engineering | Repositories, Issues, Releases |
| Product & Design | Research, Roadmap, Specifications |
| Marketing | Campaigns, Content Calendar, Brand Kit |
| Sales | Prospects & Pipeline, Proposals |
| Customer Support | Tickets, Knowledge Base, Feedback |
| Operations | SOP, Vendors, Delivery |
| Finance | Budgets, Invoices, Expenses, Reports |
| People & HR | Roles, Hiring, Onboarding |
| Legal & Risk | Contracts, Policies, Risk Register |

Repositories reuse the project's configured repositories and local folders. Issues use the existing task Board, Roadmap uses initiatives, and Brand Kit uses scoped context. Other modules provide typed local records with search, status filters, editing, archive/restore, linked work, and CSV export. Content Calendar displays dated content records; statuses and dates do not schedule an external publication.

Finance uses integer minor units for money and server-calculated invoice totals. The invoice editor accepts descriptions, quantities, and unit prices. Invoice payment dates and statuses are manual local records. Reports derive recorded income, expenses, outstanding invoices, and budget-versus-expense figures. Currency changes are refused once monetary records exist, including archived monetary records. Use a separate project for another currency; no exchange-rate conversion occurs.

No module sends email, posts social content, charges a customer, transfers money, signs contracts, runs payroll, or deploys a release. A local status records business activity; it does not provide evidence that an external action occurred.

## Agent proposals and Approvals

The default business-data policy is Review required. Assigned active division members can prepare a proposal, but its record changes remain pending until the owner approves them. Approvals displays changes and expected/current record versions. A stale version or invalid change rejects the transaction; partial application is not allowed. Repeated resolution does not apply an approved proposal twice.

API-compatible providers use the `propose_business_changes` tool in the existing LangChain/LangGraph loop. CLI providers can emit one fenced `agentdeck` JSON envelope:

```json
{
  "businessChanges": {
    "summary": "Prepare a customer prospect for review",
    "changes": [
      {
        "operation": "create",
        "kind": "prospects",
        "title": "Example cafe",
        "status": "New",
        "fields": { "organization": "Example cafe", "notes": "Synthetic example" }
      }
    ]
  }
}
```

The service binds project, division, and author identities from the active run. Model output cannot choose another division. Updates, archive, and restore require `recordId` and `expectedVersion`. Invoice `fields.items` is a JSON string containing line items with `description`, `quantity`, and integer `unitAmount`. Task plans can include an allowed `initiativeId`.

Direct local writes applies validated proposals immediately to local business records and records the resolved proposal. Manual only disables agent proposals. These policies do not alter task completion, independent artifact review, provider authentication, account limits, or integration checks.

## Results

Save as Result captures a discussion message into a draft document. Documents can also be created directly or saved from a business record. Each edit appends an immutable version; previous versions remain available in the private SQLite workspace. All Results and division Results reference the same document.

The source discussion or task remains linked. A source message can be opened even after it falls outside the latest conversation feed; if history was cleared, the saved document still exists. Markdown export returns the selected version.

Owner approved is a document label. It does not certify an artifact or move a task to Done. Existing artifact versions keep their independent review and integrity checks and appear alongside documents, with their original authenticated file download links.

## Storage and compatibility

SQLite schema 9 adds `workspace_studio`; existing accounts, profiles, room messages, workflow receipts, and artifacts remain in their existing stores. Studio commands reuse workspace versions, command IDs, session authentication, origin controls, and SSE invalidation. Read endpoints support scoped record pagination, source messages, and document exports under `/api/projects/:projectId/studio`.

Project deletion removes its Studio data from the workspace state. Shared definitions remain available to other linked projects. Archiving a division or disabling a module preserves its data. General remains available for legacy room endpoints.

## Implementation validation status

Repository CI (`Checks / verify`) runs dependency installation, `npm run build` (including TypeScript checks and Vite bundling), and `npm test` on Node.js 24/Linux for the Division Studio and Docs implementations. Interactive browser checks and live-provider verification remain separate manual checks; provider quota was not used for implementation testing.

## Learning the workspace

Open **Docs → Guides & learning paths** for setup, division teams, task delivery, saved results, and business workflows. Choose a category or search by goal. Each guide includes prerequisites, steps, an example, expected results, common pitfalls, and links to the relevant tools. **Glossary** retains the quick concept reference. Individual guides can be bookmarked using their Docs URL.
