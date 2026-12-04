import { ArrowRight, Check, Circle } from 'lucide-react';
import type { SetupAction, SetupStep } from '../../lib/workspaceGuidance';

export function ProjectReadiness({ steps, hasWork, onAction }: { steps: SetupStep[]; hasWork: boolean; onAction: (action: SetupAction) => void }) {
  const remaining = steps.filter(step => !step.complete);
  if (hasWork && remaining.length === 0) return null;
  return (
    <details className="project-readiness" open={!hasWork}>
      <summary><span><strong>{hasWork ? 'Project setup' : 'Prepare your first project'}</strong><span className="muted">{steps.length - remaining.length}/{steps.length} steps complete</span></span><span className="readiness-summary-action">{hasWork ? 'Review setup' : 'Get started'}</span></summary>
      <div className="readiness-steps">
        {steps.map(step => (
          <div className={`readiness-step ${step.complete ? 'is-complete' : ''}`} key={step.id}>
            {step.complete ? <Check size={16} aria-label="Complete" /> : <Circle size={16} aria-label="Incomplete" />}
            <div><strong>{step.title}</strong><p>{step.detail}</p></div>
            {!step.complete && <button type="button" className="button sm" onClick={() => onAction(step.action)} aria-label={step.title}>Set up <ArrowRight size={12} /></button>}
          </div>
        ))}
      </div>
      <p className="readiness-note">Setup guidance only. Repository access, account limits, and execution permissions are validated when work runs.</p>
    </details>
  );
}
