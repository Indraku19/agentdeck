import type { Room, State, WorkspaceAgent } from '../types/workspace.ts';

export const generalRoomId = (projectId: string) => `general-${projectId}`;

export function generalRoom(projectId: string, agents: WorkspaceAgent[]): Room {
  return {
    id: generalRoomId(projectId), projectId, name: 'General', purpose: 'Project team discussion',
    members: agents.map(a => ({ agentId: a.id })),
    coordinatorId: agents.find(a => a.active && a.role === 'orchestrator')?.id ?? null,
    reviewerId: agents.find(a => a.active && a.role === 'reviewer')?.id ?? null,
    archived: false,
  };
}

export function projectRooms(state: State, projectId: string): Room[] {
  return state.rooms?.filter(r => r.projectId === projectId) ?? [generalRoom(projectId, state.agents)];
}

export function roomAgents(state: State, room: Room): WorkspaceAgent[] {
  const ids = new Set(room.members.map(m => m.agentId));
  return state.agents.filter(a => ids.has(a.id));
}
