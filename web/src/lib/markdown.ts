export type MdInline =
  | { type: 'text'; value: string }
  | { type: 'strong'; children: MdInline[] }
  | { type: 'em'; children: MdInline[] }
  | { type: 'del'; children: MdInline[] }
  | { type: 'code'; value: string }
  | { type: 'mention'; value: string }
  | { type: 'link'; label: MdInline[]; href: string }
  | { type: 'break' };

export type MdListItem = {
  children: MdInline[];
  sublists: MdListBlock[];
};

export type MdListBlock = {
  type: 'list';
  ordered: boolean;
  start: number;
  items: MdListItem[];
};

export type MdTableAlignment = 'left' | 'center' | 'right' | null;

export type MdBlock =
  | { type: 'paragraph'; children: MdInline[] }
  | { type: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; children: MdInline[] }
  | { type: 'code'; lang: string; content: string }
  | { type: 'blockquote'; blocks: MdBlock[] }
  | MdListBlock
  | {
      type: 'table';
      headers: MdInline[][];
      alignments: MdTableAlignment[];
      rows: MdInline[][][];
    }
  | { type: 'hr' };

const MENTION_CODE_RE = /^@[a-z0-9][a-z0-9_-]{0,23}$/i;
const BARE_MENTION_RE = /^@[a-z0-9][a-z0-9_-]{0,23}(?![a-zA-Z0-9_-])/i;
const FENCE_OPEN_RE = /^\s{0,3}(`{3,}|~{3,})(.*)$/;
const HR_RE = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/;
const HEADING_RE = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*$/;
const BLOCKQUOTE_RE = /^\s{0,3}>\s?(.*)$/;
const UNORDERED_LIST_RE = /^(\s*)([-*+•])\s+(.*)$/;
const ORDERED_LIST_RE = /^(\s*)(\d{1,9})([.)])\s+(.*)$/;

function isWordChar(ch: string | undefined): boolean {
  return ch !== undefined && /[a-zA-Z0-9_]/.test(ch);
}

function isEmailLocalChar(ch: string | undefined): boolean {
  return ch !== undefined && /[a-zA-Z0-9._%+-]/.test(ch);
}

function isEscapablePunct(ch: string | undefined): boolean {
  return ch !== undefined && /[\\`*_{}[\]()#+\-.!~|>@]/.test(ch);
}

function sanitizeHref(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const unwrapped =
    trimmed.startsWith('<') && trimmed.endsWith('>')
      ? trimmed.slice(1, -1).trim()
      : trimmed;
  if (!unwrapped || /\s/.test(unwrapped)) return null;
  try {
    const parsed = new URL(unwrapped);
    if (
      parsed.protocol === 'http:' ||
      parsed.protocol === 'https:' ||
      parsed.protocol === 'mailto:'
    ) {
      return parsed.href;
    }
  } catch {
    return null;
  }
  return null;
}

function findClosingDelimiter(
  input: string,
  start: number,
  delim: string,
  requireWordBoundaryAfter: boolean,
): number {
  let idx = start;
  while (idx <= input.length - delim.length) {
    if (input[idx] === '\\' && idx + 1 < input.length) {
      idx += 2;
      continue;
    }
    if (input[idx] === '`') {
      let ticks = 0;
      while (idx + ticks < input.length && input[idx + ticks] === '`') ticks += 1;
      const closeTick = input.indexOf('`'.repeat(ticks), idx + ticks);
      if (closeTick !== -1) {
        idx = closeTick + ticks;
        continue;
      }
    }
    if (input.startsWith(delim, idx)) {
      // Avoid matching `**` as closing `*`
      if (delim.length === 1 && input[idx + 1] === delim) {
        idx += 2;
        continue;
      }
      const prevChar = input[idx - 1];
      const nextChar = input[idx + delim.length];
      if (prevChar !== ' ' && prevChar !== '\t') {
        if (!requireWordBoundaryAfter || !isWordChar(nextChar)) {
          return idx;
        }
      }
    }
    idx += 1;
  }
  return -1;
}

function parseLink(input: string, start: number): { label: string; href: string; end: number } | null {
  if (input[start] !== '[') return null;
  let depth = 1;
  let idx = start + 1;
  while (idx < input.length && depth > 0) {
    if (input[idx] === '\\' && idx + 1 < input.length) {
      idx += 2;
      continue;
    }
    if (input[idx] === '[') depth += 1;
    else if (input[idx] === ']') depth -= 1;
    if (depth === 0) break;
    idx += 1;
  }
  if (depth !== 0 || input[idx] !== ']' || input[idx + 1] !== '(') return null;
  const label = input.slice(start + 1, idx);
  let urlIdx = idx + 2;
  let parenDepth = 1;
  while (urlIdx < input.length && parenDepth > 0) {
    if (input[urlIdx] === '\\' && urlIdx + 1 < input.length) {
      urlIdx += 2;
      continue;
    }
    if (input[urlIdx] === '(') parenDepth += 1;
    else if (input[urlIdx] === ')') parenDepth -= 1;
    if (parenDepth === 0) break;
    urlIdx += 1;
  }
  if (parenDepth !== 0) return null;
  const rawUrl = input.slice(idx + 2, urlIdx);
  const href = sanitizeHref(rawUrl);
  if (!href) return null;
  return { label, href, end: urlIdx + 1 };
}

/** Parses inline Markdown formatting, safe links, inline code, and @mentions. */
export function parseInline(input: string): MdInline[] {
  const nodes: MdInline[] = [];
  let textBuf = '';

  const flushText = () => {
    if (textBuf) {
      nodes.push({ type: 'text', value: textBuf });
      textBuf = '';
    }
  };

  let i = 0;
  while (i < input.length) {
    const ch = input[i];

    // Escaped punctuation
    if (ch === '\\' && isEscapablePunct(input[i + 1])) {
      textBuf += input[i + 1];
      i += 2;
      continue;
    }

    // Inline code span (`...` or ``...``)
    if (ch === '`') {
      let ticks = 0;
      while (i + ticks < input.length && input[i + ticks] === '`') ticks += 1;
      const fence = '`'.repeat(ticks);
      let searchFrom = i + ticks;
      let closeIdx = -1;
      while (searchFrom <= input.length - ticks) {
        const candidate = input.indexOf(fence, searchFrom);
        if (candidate === -1) break;
        const beforeOk = input[candidate - 1] !== '`';
        const afterOk = input[candidate + ticks] !== '`';
        if (beforeOk && afterOk) {
          closeIdx = candidate;
          break;
        }
        searchFrom = candidate + 1;
      }
      if (closeIdx !== -1) {
        let code = input.slice(i + ticks, closeIdx);
        if (
          code.length >= 2 &&
          code.startsWith(' ') &&
          code.endsWith(' ') &&
          code.trim().length > 0
        ) {
          code = code.slice(1, -1);
        }
        flushText();
        const trimmed = code.trim();
        if (MENTION_CODE_RE.test(trimmed)) {
          nodes.push({ type: 'mention', value: trimmed });
        } else {
          nodes.push({ type: 'code', value: code });
        }
        i = closeIdx + ticks;
        continue;
      }
      textBuf += fence;
      i += ticks;
      continue;
    }

    // Link [label](url)
    if (ch === '[') {
      const link = parseLink(input, i);
      if (link) {
        flushText();
        nodes.push({
          type: 'link',
          label: parseInline(link.label),
          href: link.href,
        });
        i = link.end;
        continue;
      }
    }

    // Strikethrough ~~...~~
    if (ch === '~' && input[i + 1] === '~') {
      const next = input[i + 2];
      if (next !== undefined && next !== ' ' && next !== '\t') {
        const close = findClosingDelimiter(input, i + 2, '~~', false);
        if (close > i + 2) {
          flushText();
          nodes.push({
            type: 'del',
            children: parseInline(input.slice(i + 2, close)),
          });
          i = close + 2;
          continue;
        }
      }
    }

    // Strong **...** or __...__
    if ((ch === '*' && input[i + 1] === '*') || (ch === '_' && input[i + 1] === '_')) {
      const delim = ch + ch;
      const boundaryBeforeOk = ch === '*' || !isWordChar(input[i - 1]);
      const next = input[i + 2];
      if (boundaryBeforeOk && next !== undefined && next !== ' ' && next !== '\t') {
        const close = findClosingDelimiter(input, i + 2, delim, ch === '_');
        if (close > i + 2) {
          flushText();
          nodes.push({
            type: 'strong',
            children: parseInline(input.slice(i + 2, close)),
          });
          i = close + 2;
          continue;
        }
      }
    }

    // Emphasis *...* or _..._
    if (ch === '*' || ch === '_') {
      const isDouble = input[i + 1] === ch;
      const boundaryBeforeOk = ch === '*' || !isWordChar(input[i - 1]);
      const next = input[i + 1];
      if (!isDouble && boundaryBeforeOk && next !== undefined && next !== ' ' && next !== '\t') {
        const close = findClosingDelimiter(input, i + 1, ch, ch === '_');
        if (close > i + 1) {
          flushText();
          nodes.push({
            type: 'em',
            children: parseInline(input.slice(i + 1, close)),
          });
          i = close + 1;
          continue;
        }
      }
    }

    // Bare @mention (avoid matching inside email addresses like user@gmail.com)
    if (ch === '@' && !isEmailLocalChar(input[i - 1])) {
      const match = BARE_MENTION_RE.exec(input.slice(i));
      if (match) {
        flushText();
        nodes.push({ type: 'mention', value: match[0] });
        i += match[0].length;
        continue;
      }
    }

    textBuf += ch;
    i += 1;
  }

  flushText();
  return nodes;
}

function splitTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|') && !trimmed.endsWith('\\|')) trimmed = trimmed.slice(0, -1);
  const cells: string[] = [];
  let current = '';
  for (let i = 0; i < trimmed.length; i += 1) {
    if (trimmed[i] === '\\' && trimmed[i + 1] === '|') {
      current += '|';
      i += 1;
      continue;
    }
    if (trimmed[i] === '|') {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += trimmed[i];
  }
  cells.push(current.trim());
  return cells;
}

function parseTableSeparator(line: string): MdTableAlignment[] | null {
  if (!line.includes('|') && !/^\s*:?-{3,}:?\s*$/.test(line)) return null;
  const cells = splitTableRow(line);
  if (cells.length === 0) return null;
  const alignments: MdTableAlignment[] = [];
  for (const cell of cells) {
    if (!/^:?-{3,}:?$/.test(cell)) return null;
    const left = cell.startsWith(':');
    const right = cell.endsWith(':');
    if (left && right) alignments.push('center');
    else if (left) alignments.push('left');
    else if (right) alignments.push('right');
    else alignments.push(null);
  }
  return alignments;
}

function isBlockStarter(lines: string[], index: number): boolean {
  const line = lines[index];
  if (line.trim() === '') return true;
  if (FENCE_OPEN_RE.test(line)) return true;
  if (HR_RE.test(line)) return true;
  if (HEADING_RE.test(line)) return true;
  if (BLOCKQUOTE_RE.test(line)) return true;
  if (UNORDERED_LIST_RE.test(line)) return true;
  if (ORDERED_LIST_RE.test(line)) return true;
  if (line.includes('|') && index + 1 < lines.length && parseTableSeparator(lines[index + 1]) !== null) {
    return true;
  }
  return false;
}

function matchListLine(line: string): {
  indent: number;
  ordered: boolean;
  start: number;
  content: string;
} | null {
  const ul = UNORDERED_LIST_RE.exec(line);
  if (ul) {
    return { indent: ul[1].length, ordered: false, start: 1, content: ul[3] };
  }
  const ol = ORDERED_LIST_RE.exec(line);
  if (ol) {
    return { indent: ol[1].length, ordered: true, start: Number(ol[2]), content: ol[4] };
  }
  return null;
}

function parseList(
  lines: string[],
  startIdx: number,
  baseIndent: number,
  ordered: boolean,
): { block: MdListBlock; nextIdx: number } {
  const firstMatch = matchListLine(lines[startIdx])!;
  const items: MdListItem[] = [];
  let i = startIdx;

  while (i < lines.length) {
    const line = lines[i];
    if (line.trim() === '') {
      // Check if list continues at same indent after blank line
      let peek = i + 1;
      while (peek < lines.length && lines[peek].trim() === '') peek += 1;
      const nextList = peek < lines.length ? matchListLine(lines[peek]) : null;
      if (nextList && nextList.indent === baseIndent && nextList.ordered === ordered) {
        i = peek;
        continue;
      }
      break;
    }

    const m = matchListLine(line);
    if (!m || m.indent < baseIndent || (m.indent === baseIndent && m.ordered !== ordered)) {
      break;
    }

    if (m.indent > baseIndent) {
      if (items.length === 0) break;
      const nested = parseList(lines, i, m.indent, m.ordered);
      items[items.length - 1].sublists.push(nested.block);
      i = nested.nextIdx;
      continue;
    }

    // m.indent === baseIndent && m.ordered === ordered
    const textLines = [m.content.trimEnd()];
    const sublists: MdListBlock[] = [];
    i += 1;

    while (i < lines.length) {
      const next = lines[i];
      if (next.trim() === '') break;
      if (HR_RE.test(next) || FENCE_OPEN_RE.test(next) || HEADING_RE.test(next) || BLOCKQUOTE_RE.test(next)) {
        break;
      }
      const nextList = matchListLine(next);
      if (nextList) {
        if (nextList.indent > baseIndent) {
          const nested = parseList(lines, i, nextList.indent, nextList.ordered);
          sublists.push(nested.block);
          i = nested.nextIdx;
          continue;
        }
        break;
      }
      const leadingSpaces = next.match(/^(\s*)/)?.[1].length ?? 0;
      if (leadingSpaces > baseIndent) {
        textLines.push(next.trim());
        i += 1;
        continue;
      }
      break;
    }

    const inlineChildren: MdInline[] = [];
    for (let t = 0; t < textLines.length; t += 1) {
      if (t > 0) inlineChildren.push({ type: 'break' });
      inlineChildren.push(...parseInline(textLines[t]));
    }
    items.push({ children: inlineChildren, sublists });
  }

  return {
    block: {
      type: 'list',
      ordered,
      start: firstMatch.start,
      items,
    },
    nextIdx: i,
  };
}

/** Parses Markdown text into structured blocks safe for declarative React rendering. */
export function parseMarkdown(input: string): MdBlock[] {
  const normalized = input.replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const blocks: MdBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (line.trim() === '') {
      i += 1;
      continue;
    }

    // Fenced code block
    const fence = FENCE_OPEN_RE.exec(line);
    if (fence) {
      const marker = fence[1];
      const fenceChar = marker[0];
      const fenceLen = marker.length;
      const lang = fence[2].trim().split(/\s+/)[0] ?? '';
      const closeRe = new RegExp(`^\\s{0,3}${fenceChar}{${fenceLen},}\\s*$`);
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !closeRe.test(lines[i])) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length && closeRe.test(lines[i])) {
        i += 1;
      }
      blocks.push({ type: 'code', lang, content: codeLines.join('\n') });
      continue;
    }

    // Horizontal rule
    if (HR_RE.test(line)) {
      blocks.push({ type: 'hr' });
      i += 1;
      continue;
    }

    // ATX heading
    const heading = HEADING_RE.exec(line);
    if (heading) {
      const level = heading[1].length as 1 | 2 | 3 | 4 | 5 | 6;
      blocks.push({ type: 'heading', level, children: parseInline(heading[2].trim()) });
      i += 1;
      continue;
    }

    // Blockquote
    if (BLOCKQUOTE_RE.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length) {
        const q = BLOCKQUOTE_RE.exec(lines[i]);
        if (!q) break;
        quoteLines.push(q[1]);
        i += 1;
      }
      blocks.push({ type: 'blockquote', blocks: parseMarkdown(quoteLines.join('\n')) });
      continue;
    }

    // GFM table
    if (line.includes('|') && i + 1 < lines.length) {
      const alignments = parseTableSeparator(lines[i + 1]);
      if (alignments) {
        const rawHeaders = splitTableRow(line);
        const colCount = alignments.length;
        const headers = Array.from({ length: colCount }, (_, c) =>
          parseInline(rawHeaders[c] ?? ''),
        );
        i += 2;
        const rows: MdInline[][][] = [];
        while (i < lines.length) {
          const rowLine = lines[i];
          if (
            rowLine.trim() === '' ||
            !rowLine.includes('|') ||
            FENCE_OPEN_RE.test(rowLine) ||
            HR_RE.test(rowLine) ||
            HEADING_RE.test(rowLine) ||
            BLOCKQUOTE_RE.test(rowLine)
          ) {
            break;
          }
          const rawCells = splitTableRow(rowLine);
          rows.push(
            Array.from({ length: colCount }, (_, c) => parseInline(rawCells[c] ?? '')),
          );
          i += 1;
        }
        blocks.push({ type: 'table', headers, alignments, rows });
        continue;
      }
    }

    // List
    const listMatch = matchListLine(line);
    if (listMatch) {
      const parsed = parseList(lines, i, listMatch.indent, listMatch.ordered);
      blocks.push(parsed.block);
      i = parsed.nextIdx;
      continue;
    }

    // Paragraph (preserve intentional line breaks inside chat messages)
    const paraLines: string[] = [];
    while (i < lines.length && !isBlockStarter(lines, i)) {
      paraLines.push(lines[i].trimEnd());
      i += 1;
    }
    if (paraLines.length > 0) {
      const children: MdInline[] = [];
      for (let p = 0; p < paraLines.length; p += 1) {
        if (p > 0) children.push({ type: 'break' });
        children.push(...parseInline(paraLines[p]));
      }
      blocks.push({ type: 'paragraph', children });
    } else {
      // Safety advance if an unexpected line was not consumed
      blocks.push({ type: 'paragraph', children: parseInline(lines[i]) });
      i += 1;
    }
  }

  return blocks;
}
