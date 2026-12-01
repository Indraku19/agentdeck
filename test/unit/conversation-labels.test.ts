import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveMessageHeading } from "../../web/src/components/chat/conversationLabels.ts";
import type {
  AccountProfile,
  Message,
  Task,
  WorkspaceAgent,
} from "../../shared/index.ts";

const accounts: AccountProfile[] = [
  {
    id: "personal",
    profileId: "gemini1",
    name: "gemini1",
    email: "g1@example.com",
    letter: "G",
    color: "mint",
    provider: "antigravity",
    authState: "user-confirmed",
    quotaStatus: "ok",
  },
  {
    id: "work",
    profileId: "gemini2",
    name: "gemini2",
    email: "g2@example.com",
    letter: "W",
    color: "blue",
    provider: "antigravity",
    authState: "user-confirmed",
    quotaStatus: "ok",
  },
];

const agents: WorkspaceAgent[] = [
  {
    id: "agent-pm",
    handle: "pm",
    name: "PM",
    accountId: "personal",
    role: "orchestrator",
    specialty: "Planning",
    systemPrompt: "",
    color: "mint",
    active: true,
  },
  {
    id: "agent-fe",
    handle: "frontend",
    name: "Frontend",
    accountId: "personal",
    role: "developer",
    specialty: "UI",
    systemPrompt: "",
    color: "mint",
    active: true,
  },
  {
    id: "agent-rev",
    handle: "reviewer",
    name: "Reviewer",
    accountId: "work",
    role: "reviewer",
    specialty: "Review",
    systemPrompt: "",
    color: "blue",
    active: true,
  },
];

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: "AD-35",
    project: "mini-shop",
    title: "Bangun UI Kontak",
    description: "Build contact UI",
    status: "In progress",
    priority: "High",
    repo: "mini-shop",
    account: "personal",
    agentId: "agent-fe",
    tags: [],
    dependencies: [],
    acceptance: ["Pass tests"],
    checks: 0,
    contextRevision: 2,
    messages: [],
    ...overrides,
  };
}

test("PM-authored instruction with targetAgentId renders @pm -> @frontend even after task moves to reviewer", () => {
  const task = makeTask({
    status: "Review",
    account: "work",
    agentId: "agent-rev",
  });
  const msg: Message = {
    id: "m1",
    role: "system",
    authorAgentId: "agent-pm",
    targetAgentId: "agent-fe",
    account: "personal",
    text: "Execute task AD-35: Bangun UI Kontak",
    revision: 2,
    time: "2026-12-02T02:50:00.000Z",
  };
  assert.equal(resolveMessageHeading(msg, task, accounts, agents), "@pm → @frontend");
});

test("legacy PM instruction without targetAgentId falls back to @frontend on matching account and in Review", () => {
  const inProgressTask = makeTask();
  const legacyMsg: Message = {
    id: "m1",
    role: "system",
    authorAgentId: "agent-pm",
    account: "personal",
    text: "Execute task AD-35: Bangun UI Kontak",
    revision: 2,
    time: "2026-12-02T02:50:00.000Z",
  };
  assert.equal(
    resolveMessageHeading(legacyMsg, inProgressTask, accounts, agents),
    "@pm → @frontend",
  );

  const reviewTask = makeTask({
    status: "Review",
    account: "work",
    agentId: "agent-rev",
    automation: {
      developerAgentId: "agent-fe",
      reviewerAgentId: "agent-rev",
      phase: "reviewing",
      round: 1,
      generation: 1,
    },
  });
  assert.equal(
    resolveMessageHeading(legacyMsg, reviewTask, accounts, agents),
    "@pm → @frontend",
  );
});

test("account-only tasks without agentId fall back to provider and account name", () => {
  const task = makeTask({ agentId: null });
  const pmMsg: Message = {
    id: "m1",
    role: "system",
    authorAgentId: "agent-pm",
    account: "personal",
    text: "Execute task AD-35: Bangun UI Kontak",
    revision: 2,
    time: "2026-12-02T02:50:00.000Z",
  };
  const humanMsg: Message = {
    id: "m2",
    role: "user",
    account: "personal",
    text: "Tolong lanjutkan.",
    revision: 2,
    time: "2026-12-02T02:51:00.000Z",
  };
  assert.equal(
    resolveMessageHeading(pmMsg, task, accounts, agents),
    "@pm → Gemini · gemini1",
  );
  assert.equal(
    resolveMessageHeading(humanMsg, task, accounts, agents),
    "You → Gemini · gemini1",
  );
});

test("agent replies resolve @handle even when agent.id differs from agent.handle", () => {
  const task = makeTask();
  const replyMsg: Message = {
    id: "m3",
    role: "agent",
    authorAgentId: "agent-fe",
    account: "personal",
    text: "Sudah selesai.",
    revision: 2,
    time: "2026-12-02T02:55:00.000Z",
  };
  assert.equal(resolveMessageHeading(replyMsg, task, accounts, agents), "@frontend");
});

test("generic Runtime event system messages do not retroactively append current task agent", () => {
  const task = makeTask({ agentId: "agent-fe" });
  const eventMsg: Message = {
    id: "m4",
    role: "system",
    text: "Developer submitted to Review",
    revision: 2,
    time: "2026-12-02T02:56:00.000Z",
  };
  assert.equal(resolveMessageHeading(eventMsg, task, accounts, agents), "Runtime event");
});
