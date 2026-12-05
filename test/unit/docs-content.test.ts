import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DOC_CATEGORIES, DOC_ENTRIES, filterDocs } from '../../web/src/features/docs/docsContent.ts';

test('bundled Docs cover all 14 required concepts with definitions, examples, and navigation links', () => {
  const requiredIds = [
    'project',
    'room',
    'role',
    'tag',
    'account',
    'provider',
    'workflow',
    'checkpoint',
    'repository',
    'worktree',
    'artifact',
    'review',
    'checks',
    'automation-modes',
  ];

  assert.equal(DOC_ENTRIES.length >= 14, true);
  for (const id of requiredIds) {
    const entry = DOC_ENTRIES.find((item) => item.id === id);
    assert.ok(entry, `Missing required doc entry: ${id}`);
    assert.ok(entry.term.trim().length > 0);
    assert.ok(entry.summary.trim().length > 0);
    assert.ok(entry.definition.trim().length > 20);
    assert.ok(entry.example.trim().length > 10);
    assert.ok(entry.relatedPages.length >= 1);
  }
});

test('filterDocs filters by search term, keywords, and category', () => {
  assert.equal(filterDocs(DOC_ENTRIES, '').length, DOC_ENTRIES.length);

  const checkpointMatches = filterDocs(DOC_ENTRIES, 'checkpoint');
  assert.ok(checkpointMatches.some((item) => item.id === 'checkpoint'));

  const shaMatches = filterDocs(DOC_ENTRIES, 'sha-256');
  assert.equal(shaMatches.length, 1);
  assert.equal(shaMatches[0].id, 'artifact');

  for (const cat of DOC_CATEGORIES.filter((c) => c !== 'All')) {
    const byCat = filterDocs(DOC_ENTRIES, '', cat);
    assert.ok(byCat.length >= 1);
    assert.ok(byCat.every((item) => item.category === cat));
  }

  assert.equal(filterDocs(DOC_ENTRIES, 'nonexistent-xyz-token').length, 0);
});
