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
      title="Ask PM to delegate"
      description={
        isAutomatic
          ? "@pm plans tasks, assigns developers, and starts autonomous execution."
          : "@pm splits this goal and tags developers in Team room."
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
          Goal for @pm
          <textarea
            autoFocus
            required
            placeholder="e.g., Build checkout webhook validation and update the order status banner"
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
