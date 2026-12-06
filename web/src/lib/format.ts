import type { Status } from "../model";

export const formatTime = (value: string, timezone?: string) => {
  if (/^\d{2}:\d{2}$/.test(value)) return value;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    ...(timezone ? {timeZone:timezone} : {}),
  });
};

export const statusClass = (status: Status) =>
  status.toLowerCase().replaceAll(" ", "-");

export function formatExactResetTime(iso: string | null): string | undefined {
  if (!iso) return undefined;
  const ms = Date.parse(iso);
  if (Number.isNaN(ms) || ms <= 0) return undefined;
  return new Date(ms).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatResetCountdown(iso: string | null): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso) - Date.now();
  if (Number.isNaN(ms) || ms <= 0) return null;
  const totalMinutes = Math.max(1, Math.round(ms / 60_000));
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const mins = totalMinutes % 60;
  if (days > 0) return `resets ${days}d ${hours}h`;
  if (hours > 0) return `resets ${hours}h ${mins}m`;
  return `resets ${mins}m`;
}

export function formatProExpiry(isoDate: string | null | undefined): {
  label: string;
  countdown: string;
  tone: "mint" | "amber" | "danger" | "neutral";
  isSet: boolean;
} {
  if (!isoDate) {
    return {
      label: "Pro expiry not set",
      countdown: "Set date",
      tone: "neutral",
      isSet: false,
    };
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) {
    return {
      label: `Pro until ${isoDate}`,
      countdown: "Active",
      tone: "neutral",
      isSet: true,
    };
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const targetUtc = Date.UTC(year, month - 1, day);
  const now = new Date();
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = Math.round((targetUtc - todayUtc) / 86_400_000);
  const formatted = new Date(year, month - 1, day).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

  if (diffDays < 0) {
    return {
      label: `Pro expired ${formatted}`,
      countdown: `${Math.abs(diffDays)}d ago`,
      tone: "danger",
      isSet: true,
    };
  }
  if (diffDays === 0) {
    return {
      label: `Pro until ${formatted}`,
      countdown: "Today",
      tone: "amber",
      isSet: true,
    };
  }
  return {
    label: `Pro until ${formatted}`,
    countdown: `${diffDays}d left`,
    tone: diffDays <= 7 ? "amber" : "mint",
    isSet: true,
  };
}
