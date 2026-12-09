import type { WorkflowMode } from '../model';

const roleLabels: Record<string, string> = { orchestrator: 'Coordinator', developer: 'Contributor', reviewer: 'Reviewer', custom: 'Custom contributor' };
export const roleLabel = (role: string): string => roleLabels[role] ?? role;
export const workflowModeLabel = (mode: WorkflowMode): string => ({ 'Manual workflow': 'Manual', 'Plan & approve': 'Approve plans first', Automatic: 'Automatic' })[mode];
export const workflowModeDescription = (mode: WorkflowMode): string => ({
  'Manual workflow': 'You decide when each task starts.',
  'Plan & approve': 'Review the plan before tasks are created. Start the work when you are ready.',
  Automatic: 'Your team runs ready tasks, checks the results, and requests independent review. Accepted work is saved locally.',
})[mode];

const labels: Record<string, string> = {
  'Project Board': 'Task board', 'All Results': 'All results', Approvals: 'Data approvals',
  Workflow: 'Work progress', Context: 'Knowledge', Projects: 'Initiatives',
  'Working context': 'Working knowledge', 'Working rules': 'Working rules',
  'New initiative': 'New initiative', 'New result': 'New document', 'New record': 'Add entry',
  'Save as Result': 'Save as a document', 'Review required': 'Approve data changes first',
  'Direct local writes': 'Save data changes directly', 'Manual only': 'Only you edit data',
  'No results yet': 'Your team’s results will appear here', 'No proposals waiting': 'No data changes need your approval',
  'No active work': 'Your team is ready for its next task', 'Projects menu': 'Initiatives menu',
  'No initiatives yet': 'Organize a goal into an initiative', 'Records': 'Business records',
  'Owner approved': 'Approved by you', 'Company-wide': 'Across projects',
};
export const productText = (text: string): string => labels[text] ?? text;
