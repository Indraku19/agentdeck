import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseInline, parseMarkdown } from '../../web/src/lib/markdown.ts';

test('renders Indonesian agent replies with @mentions, emphasis, and inline code cleanly', () => {
  const sample =
    'Siap `@pm`! Saya siap bantu cek *acceptance criteria* di `storefront` dan **kontrak API**.';
  const blocks = parseMarkdown(sample);
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].type, 'paragraph');
  if (blocks[0].type !== 'paragraph') return;

  assert.deepEqual(
    blocks[0].children.map((n) => n.type),
    ['text', 'mention', 'text', 'em', 'text', 'code', 'text', 'strong', 'text'],
  );
  const mention = blocks[0].children[1];
  assert.deepEqual(mention, { type: 'mention', value: '@pm' });
  const code = blocks[0].children[5];
  assert.deepEqual(code, { type: 'code', value: 'storefront' });
});

test('does not turn email addresses or snake_case identifiers into mentions or italics', () => {
  const emailNodes = parseInline('Login pakai serbaai222@gmail.com lalu tag @backend.');
  const mentions = emailNodes.filter((n) => n.type === 'mention');
  assert.deepEqual(mentions, [{ type: 'mention', value: '@backend' }]);

  const snakeNodes = parseInline('Tabel workspace_room_messages dan _penekanan ini_.');
  const ems = snakeNodes.filter((n) => n.type === 'em');
  assert.equal(ems.length, 1);
  assert.deepEqual(ems[0], {
    type: 'em',
    children: [{ type: 'text', value: 'penekanan ini' }],
  });
});

test('parses fenced code blocks including unclosed fences', () => {
  const closed = parseMarkdown('```ts\nconst ok = true;\n```');
  assert.deepEqual(closed, [{ type: 'code', lang: 'ts', content: 'const ok = true;' }]);

  const unclosed = parseMarkdown('```sh\nnpm test');
  assert.deepEqual(unclosed, [{ type: 'code', lang: 'sh', content: 'npm test' }]);
});

test('parses headings, blockquotes, nested lists, hr, and GFM tables', () => {
  const md = [
    '## Ringkasan Rencana',
    '',
    '> Pastikan tidak ada regresi.',
    '',
    '1. Setup API',
    '   - Validasi input',
    '   - Tambah test',
    '2. Update UI',
    '',
    '---',
    '',
    '| Repo | Owner | Status |',
    '| :--- | :---: | ---: |',
    '| storefront | `@frontend` | Ready |',
  ].join('\n');

  const blocks = parseMarkdown(md);
  assert.equal(blocks[0].type, 'heading');
  assert.equal(blocks[1].type, 'blockquote');
  assert.equal(blocks[2].type, 'list');
  if (blocks[2].type === 'list') {
    assert.equal(blocks[2].ordered, true);
    assert.equal(blocks[2].items.length, 2);
    assert.equal(blocks[2].items[0].sublists.length, 1);
    assert.equal(blocks[2].items[0].sublists[0].ordered, false);
    assert.equal(blocks[2].items[0].sublists[0].items.length, 2);
  }
  assert.equal(blocks[3].type, 'hr');
  assert.equal(blocks[4].type, 'table');
  if (blocks[4].type === 'table') {
    assert.deepEqual(blocks[4].alignments, ['left', 'center', 'right']);
    assert.equal(blocks[4].rows.length, 1);
    assert.deepEqual(blocks[4].rows[0][1], [{ type: 'mention', value: '@frontend' }]);
  }
});

test('allows safe http/https links and blocks javascript: URLs', () => {
  const safe = parseInline('Lihat [docs](https://antigravity.google/docs).');
  assert.equal(safe[1]?.type, 'link');
  if (safe[1]?.type === 'link') {
    assert.equal(safe[1].href, 'https://antigravity.google/docs');
  }

  const unsafe = parseInline('Klik [xss](javascript:alert(1)).');
  assert.equal(unsafe.some((n) => n.type === 'link'), false);
});
