export function parseMentions(text: string): string[] {
  const pattern =
    /(?:^|[\s([{"'])@([a-z0-9][a-z0-9_-]{0,23})(?=$|[\s),.!?:;\]}"'])/gi;
  const seen = new Set<string>();
  const mentions: string[] = [];
  for (const match of text.matchAll(pattern)) {
    const handle = (match[1] ?? "").toLowerCase();
    if (handle && !seen.has(handle)) {
      seen.add(handle);
      mentions.push(handle);
    }
  }
  return mentions;
}
