import type { ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  Circle,
  CircleCheck,
  CircleDashed,
  CircleDot,
  Users,
  X,
} from "lucide-react";
import { defaultAccounts } from "../model";
import type { AccountId, AccountProfile, Status } from "../model";

export const formatTime = (value: string) => {
  if (/^\d{2}:\d{2}$/.test(value)) return value;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  });
};

export const statusClass = (status: Status) =>
  status.toLowerCase().replaceAll(" ", "-");

export function StatusIcon({
  status,
  size = 14,
}: {
  status: Status;
  size?: number;
}) {
  const Icon =
    status === "Done"
      ? CircleCheck
      : status === "In progress"
        ? CircleDot
        : status === "Review"
          ? CircleDashed
          : status === "Ready"
            ? Circle
            : CircleDashed;
  return <Icon size={size} className={`status-icon ${statusClass(status)}`} />;
}

export function Avatar({
  account,
  accountsList = defaultAccounts,
  small = false,
}: {
  account: AccountId | null;
  accountsList?: AccountProfile[];
  small?: boolean;
}) {
  const found = accountsList.find((a) => a.id === account);
  return found ? (
    <span
      className={`avatar ${found.color} ${small ? "small" : ""}`}
      title={`Gemini · ${found.name}`}
    >
      {found.letter}
    </span>
  ) : (
    <span
      className={`avatar unassigned ${small ? "small" : ""}`}
      title="Unassigned"
    >
      <Users size={small ? 11 : 13} />
    </span>
  );
}

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  wide = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description: string;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(v) => {
        if (!v) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className={`dialog ${wide ? "wide" : ""}`}>
          <div className="dialog-heading">
            <div>
              <Dialog.Title>{title}</Dialog.Title>
              <Dialog.Description>{description}</Dialog.Description>
            </div>
            <Dialog.Close className="icon-button" aria-label="Close dialog">
              <X size={17} />
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function PageHeading({
  eyebrow,
  title,
  description,
}: {
  eyebrow: string;
  title: string;
  description: string;
}) {
  return (
    <div className="section-heading">
      <div className="eyebrow">{eyebrow}</div>
      <h1>{title}</h1>
      <p>{description}</p>
    </div>
  );
}

export function GeminiMark() {
  return (
    <span className="gemini-mark" aria-hidden="true">
      ✦
    </span>
  );
}

export function DiffView({ diff }: { diff: string }) {
  const lines = diff.split("\n");
  return (
    <pre className="diff-preview" aria-label="Diff preview">
      {lines.map((line, index) => {
        const cls =
          line.startsWith("+++") ||
          line.startsWith("---") ||
          line.startsWith("diff ") ||
          line.startsWith("index ")
            ? "meta"
            : line.startsWith("@@")
              ? "hunk"
              : line.startsWith("+")
                ? "add"
                : line.startsWith("-")
                  ? "del"
                  : "";
        return (
          <span key={index} className={`diff-line ${cls}`}>
            {line || " "}
          </span>
        );
      })}
    </pre>
  );
}
