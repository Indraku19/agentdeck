import type { ContextPacket } from "../../../../shared/types/commands.ts";
import { Modal } from "../../components/common/ui";

export function ContextPacketModal({
  open,
  packetLoading,
  contextPacket,
  onClose,
}: {
  open: boolean;
  packetLoading: boolean;
  contextPacket: ContextPacket | null;
  onClose: () => void;
}) {
  return (
    <Modal
      wide
      open={open}
      onClose={onClose}
      title="Immutable context packet"
      description="Exact context snapshot captured when this instruction or handoff was recorded."
    >
      {packetLoading || !contextPacket ? (
        <div className="dialog-body">
          <p className="muted">Loading context packet from SQLite…</p>
        </div>
      ) : (
        <div className="context-packet-view">
          <div className="context-packet-meta">
            <span className="badge mint">
              {contextPacket.project} · rev. {contextPacket.revision}
            </span>
            <span className="badge neutral">
              {contextPacket.sourceStatus === "indexed-repository"
                ? "Indexed repository sources"
                : contextPacket.sourceStatus === "project-context" ? "Project brief and task context" : "Sample fixture sources · not indexed"}
            </span>
            <span className="muted">{contextPacket.id}</span>
          </div>
          <div className="context-packet-section">
            <h4>Task snapshot</h4>
            <p>
              <strong>{contextPacket.task.title}</strong> ({contextPacket.task.repo})
            </p>
            <p className="muted">{contextPacket.task.description}</p>
          </div>
          {contextPacket.indexedSources && contextPacket.indexedSources.length > 0 && (
            <div className="context-packet-section">
              <h4>Indexed repositories</h4>
              <ul>
                {contextPacket.indexedSources.map((src) => (
                  <li key={src.repo}>
                    {src.repo} ({src.branch} · {src.headSha ?? "unborn"}) —{" "}
                    {src.files.length} files, {src.skippedSensitiveCount} sensitive skipped
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="context-packet-section">
            <h4>Rules</h4>
            <ul>
              {contextPacket.rules.map((rule) => (
                <li key={rule}>{rule}</li>
              ))}
            </ul>
          </div>
          {contextPacket.architectureDecisions && (
            <div className="context-packet-section">
              <h4>Architecture decisions</h4>
              <p className="muted">{contextPacket.architectureDecisions}</p>
            </div>
          )}
          {contextPacket.dependencies.length > 0 && (
            <div className="context-packet-section">
              <h4>Dependencies at capture</h4>
              <ul>
                {contextPacket.dependencies.map((dep) => (
                  <li key={dep.id}>
                    {dep.id} · {dep.title} ({dep.status})
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="context-packet-section">
            <h4>Excluded by default</h4>
            <p className="muted">{contextPacket.exclusions.join(" · ")}</p>
          </div>
        </div>
      )}
    </Modal>
  );
}
