import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agentHandleError, normalizeAgentHandle, suggestAgentHandle } from '../../web/src/features/agents/identity.ts';
import { parseCommand } from '../../src/server/validation.ts';

test('generated mention handles are accepted by server validation, including non-Latin names and reserved mentions', () => {
  for (const name of ['QA Engineer', 'José / Frontend', '日本語', 'ALL', '🚀', 'a'.repeat(60), '---123---']) {
    const handle = suggestAgentHandle(name, []);
    assert.equal(agentHandleError(handle, []), null);
    assert.equal(parseCommand({ type: 'agent.create', handle, name, role: 'developer', accountId: 'work' }).type, 'agent.create');
  }
  assert.equal(suggestAgentHandle('QA Engineer', []), 'qa-engineer');
  assert.equal(suggestAgentHandle('  ', []), '');
});

test('generated handles avoid collisions without exceeding the mention length limit', () => {
  assert.equal(suggestAgentHandle('QA Engineer', ['qa-engineer', 'qa-engineer-2']), 'qa-engineer-3');
  const base = 'a'.repeat(24);
  const occupied = [base, ...Array.from({ length: 10 }, (_, index) => `${base.slice(0, 24 - `-${index + 2}`.length)}-${index + 2}`)];
  const next = suggestAgentHandle(base, occupied);
  assert.equal(next, `${'a'.repeat(21)}-12`);
  assert.equal(agentHandleError(next, occupied), null);
});

test('custom handles report malformed, reserved and duplicate values before submission', () => {
  assert.equal(normalizeAgentHandle(' @QA '), 'qa');
  assert.equal(agentHandleError('@QA', []), null);
  for (const handle of ['all', '@ALL', '', '-qa', 'qa engineer', 'x'.repeat(25), '<script>']) {
    assert.ok(agentHandleError(handle, []));
  }
  assert.match(agentHandleError('@QA', ['qa'])!, /already in use/);
});
