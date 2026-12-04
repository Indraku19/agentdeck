import { createContext, useContext } from "react";
import type { ReactNode, RefObject } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  Circle,
  CircleCheck,
  CircleDashed,
  CircleDot,
  Users,
  X,
} from "lucide-react";
import { defaultAccounts, providerDisplayName } from "../../model";
import type { AccountId, AccountProfile, Status } from "../../model";
import { statusClass } from "../../lib/format";

export const ModalFocusContext = createContext<RefObject<HTMLElement | null> | null>(null);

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
      title={`${providerDisplayName(found.provider)} · ${found.name}`}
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
  description?: string;
  children: ReactNode;
  wide?: boolean;
}) {
  const focusContext = useContext(ModalFocusContext);
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(v) => {
        if (!v) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content
          className={`dialog ${wide ? "wide" : ""}`}
          {...(description ? {} : { "aria-describedby": undefined })}
          onCloseAutoFocus={(event) => {
            const target = [focusContext?.current, document.querySelector<HTMLElement>(".mobile-navigation-trigger"), document.querySelector<HTMLElement>(".desktop-navigation .project-switcher-trigger")].find(element => element?.isConnected && element.getClientRects().length);
            if (target) { event.preventDefault(); target.focus(); }
          }}
        >
          <div className="dialog-heading">
            <div>
              <Dialog.Title>{title}</Dialog.Title>
              {description && (
                <Dialog.Description>{description}</Dialog.Description>
              )}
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
  title,
  description,
  badge,
  actions,
}: {
  title: string;
  description?: string;
  badge?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="section-heading">
      <div className="section-heading-row">
        <div className="section-heading-title">
          <h1>{title}</h1>
          {badge}
        </div>
        {actions && <div className="section-heading-actions">{actions}</div>}
      </div>
      {description && <p>{description}</p>}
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
