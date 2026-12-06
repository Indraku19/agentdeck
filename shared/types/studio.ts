export type StudioLanguage = 'en' | 'id';
export type WritePolicy = 'review-required' | 'direct-local' | 'manual';
export type StudioSettings = {
  language: StudioLanguage; theme: 'dark' | 'light' | 'system'; currency: string; timezone: string;
  divisionScope: 'project' | 'workspace'; writePolicy: WritePolicy; dataMode: 'records' | 'documents';
  projectsView: 'initiatives' | 'parent';
};
export type Division = {
  id: string; template: string; name: string; scope: 'project' | 'workspace'; projectId?: string;
  modules: string[]; context: string; contextRevision: number; archived: boolean;
};
export type ProjectDivision = { projectId: string; divisionId: string; roomId: string };
export type Initiative = {
  id: string; projectId: string; divisionIds: string[]; title: string; description: string;
  status: 'Planned' | 'Active' | 'Completed' | 'Archived'; startDate: string; dueDate: string;
  context: string; version: number; createdAt: string; updatedAt: string;
};
export type RecordFieldValue = string | number | boolean;
export type BusinessRecord = {
  id: string; projectId: string; divisionId: string; initiativeId?: string; kind: string;
  title: string; status: string; fields: Record<string, RecordFieldValue>; taskIds: string[];
  resultIds: string[]; archived: boolean; version: number; createdAt: string; updatedAt: string;
};
export type RecordMutation = {
  operation: 'create' | 'update' | 'archive' | 'restore'; recordId?: string; expectedVersion?: number;
  kind: string; title?: string; status?: string; fields?: Record<string, RecordFieldValue>;
  initiativeId?: string; taskIds?: string[]; resultIds?: string[];
};
export type BusinessChangeProposal = {
  id: string; projectId: string; divisionId: string; agentId: string; sourceMessageId?: string;
  summary: string; changes: RecordMutation[]; state: 'Pending' | 'Approved' | 'Rejected';
  createdAt: string; resolvedAt?: string;
};
export type DeliverableVersion = { version: number; title: string; content: string; createdAt: string; author: string };
export type Deliverable = {
  id: string; projectId: string; divisionId: string; initiativeId?: string;
  sourceMessageId?: string; sourceTaskId?: string; sourceRecordId?: string;
  versions: DeliverableVersion[]; status: 'Draft' | 'In review' | 'Owner approved';
  approvedVersion?: number; archived: boolean;
};
export type StudioState = {
  divisions: Division[]; bindings: ProjectDivision[]; initiatives: Initiative[];
  records: BusinessRecord[]; proposals: BusinessChangeProposal[]; results: Deliverable[];
  settings: StudioSettings; projectSettings: Record<string, Partial<StudioSettings>>;
};
export type StudioAction =
  | { type: 'studio.settings'; projectId?: string; settings: Partial<StudioSettings> }
  | { type: 'studio.division.create'; projectId: string; template: string; name?: string; sharedDivisionId?: string; memberIds?: string[] }
  | { type: 'studio.division.update'; projectId: string; divisionId: string; name?: string; modules?: string[]; context?: string; contextRevision?: number; archived?: boolean }
  | { type: 'studio.initiative.save'; projectId: string; initiative: Partial<Initiative> & { title: string; divisionIds: string[] } }
  | { type: 'studio.record'; projectId: string; divisionId: string; mutation: RecordMutation }
  | { type: 'studio.proposal'; projectId: string; divisionId: string; agentId: string; sourceMessageId?: string; summary: string; changes: RecordMutation[] }
  | { type: 'studio.proposal.resolve'; proposalId: string; decision: 'approve' | 'reject' }
  | { type: 'studio.result.save'; projectId: string; divisionId: string; resultId?: string; expectedVersion?: number; title: string; content: string; initiativeId?: string; sourceMessageId?: string; sourceTaskId?: string; sourceRecordId?: string }
  | { type: 'studio.result.status'; resultId: string; version: number; status: Deliverable['status']; archived?: boolean }
  | { type: 'studio.task.link'; taskId: string; divisionId: string; initiativeId?: string };
