import { AlertCircle, Sparkles } from "lucide-react";
import { Modal } from "../../components/common/ui";

export function RoomDelegateModal({
  open,
  projectName,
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
  roomDelegateGoal: string;
  roomAutoDelegate: boolean;
  roomSending: boolean;
  error: string;
  onClose: () => void;
  onSetGoal: (value: string) => void;
  onSetAutoDelegate: (checked: boolean) => void;
  onSubmit: () => Promise<void>;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Ask PM to delegate in Team room"
      description="Your orchestrator (@pm) breaks down this goal in the group chat and tags developer handles (@backend, @frontend) with an anti-loop depth-1 limit."
    >
      <form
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
          Auto-trigger developer handles tagged by @pm (depth 1)
        </label>
        <div className="dialog-footer">
          <span>Project: {projectName}</span>
          <button
            className="button primary"
            disabled={roomSending || !roomDelegateGoal.trim()}
            type="submit"
          >
            <Sparkles size={14} />
            {roomSending ? "Sending…" : "Delegate to @pm"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
