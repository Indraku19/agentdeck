import { AlertCircle, Sparkles } from "lucide-react";
import type { WorkflowMode } from "../../model";
import { Modal } from "../../components/common/ui";

export function RoomDelegateModal({
  open,
  projectName,
  workflowMode,
  roomDelegateGoal,
  roomAutoDelegate,
  roomSending,
  error,
  onClose,
  onSetGoal,
  onSetAutoDelegate,
  onSubmit,
}: {
  open: boolean;
  projectName: string;
  workflowMode?: WorkflowMode;
  roomDelegateGoal: string;
  roomAutoDelegate: boolean;
  roomSending: boolean;
  error: string;
  onClose: () => void;
  onSetGoal: (value: string) => void;
  onSetAutoDelegate: (checked: boolean) => void;
  onSubmit: () => Promise<void>;
}) {
  const isAutomatic = workflowMode === "Automatic";
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Plan work with your team"
      description={
        isAutomatic
          ? "Your coordinator plans tasks and assigns contributors. Ready tasks can start automatically after the plan is validated."
          : "Your coordinator breaks the goal into tasks for the team. The project’s work mode controls approval and starting work."
      }
    >
      <form
        className="dialog-form"
        onSubmit={(e) => {
          e.preventDefault();
          void onSubmit();
        }}
      >
        {error && (
          <div className="dialog-alert" role="alert">
            <AlertCircle size={15} />
            <span>{error}</span>
          </div>
        )}
        <label>
          What would you like to achieve?
          <textarea
            autoFocus
            required
            placeholder="e.g. Prepare a product launch brief, landing page copy, and a review checklist"
            value={roomDelegateGoal}
            onChange={(e) => onSetGoal(e.target.value)}
            maxLength={2000}
          />
        </label>
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={roomAutoDelegate}
            onChange={(e) => onSetAutoDelegate(e.target.checked)}
          />
          {isAutomatic
            ? "Apply validated PM plan to Board and dispatch assigned developers"
            : "Auto-trigger developer handles tagged by @pm (depth 1)"}
        </label>
        <div className="dialog-footer">
          <span>Project: {projectName}</span>
          <div className="dialog-footer-actions">
            <button type="button" className="button" onClick={onClose}>
              Cancel
            </button>
            <button
              className="button primary"
              disabled={roomSending || !roomDelegateGoal.trim()}
              type="submit"
            >
              <Sparkles size={14} />
              {roomSending ? "Sending…" : "Delegate to @pm"}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
