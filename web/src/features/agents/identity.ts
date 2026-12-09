export function normalizeAgentHandle(value: string): string {
  return value.trim().replace(/^@/, "").toLowerCase();
}

export function agentHandleError(value: string, existingHandles: readonly string[]): string | null {
  const handle = normalizeAgentHandle(value);
  if (!/^[a-z0-9][a-z0-9_-]{0,23}$/.test(handle) || handle === "all") {
    return 'Use 1–24 letters, digits, hyphens or underscores. Start with a letter or digit; "all" is reserved.';
  }
  if (existingHandles.some(existing => normalizeAgentHandle(existing) === handle)) {
    return `@${handle} is already in use. Choose another handle.`;
  }
  return null;
}

export function suggestAgentHandle(name: string, existingHandles: readonly string[]): string {
  if (!name.trim()) return "";
  const slug = name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 24).replace(/-+$/g, "");
  const base = !slug || slug === "all" ? "agent" : slug;
  const used = new Set(existingHandles.map(normalizeAgentHandle));
  if (!used.has(base)) return base;
  for (let index = 2; ; index++) {
    const suffix = `-${index}`;
    const candidate = `${base.slice(0, 24 - suffix.length).replace(/-+$/g, "")}${suffix}`;
    if (!used.has(candidate)) return candidate;
  }
}
