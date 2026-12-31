/**
 * @file One comment whose account cannot be read holds only its own request. Runs the real `conveyor-state.mjs` CLI
 *   against a fake `gh`, then feeds its `prs` to the tick planner.
 */
import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { planTick } from '../../conveyor/tick-core.mjs';
import { buildStandDownComment } from '../../conveyor/stand-down.mjs';

const STATE_CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'conveyor-state.mjs');

// Made-up values only: what a failing `gh` might print, none of which may reach the state.
const LEAKS = ['made up secret with blanks', 'lowercase_made_up_value', 'first-made-up-line', 'second-made-up-line', 'cut-short-made-up'];
const STDERR = `TOKEN="${LEAKS[0]}" made_up_var=${LEAKS[1]} KEY="${LEAKS[2]}\n${LEAKS[3]}" SECRET="${LEAKS[4]}\n`;

const request = (n) => ({
  number: 100 + n, state: 'OPEN', headRefName: `lane/${n}-x`, statusCheckRollup: [], labels: [{ name: 'review:changes' }],
  mergeStateStatus: 'CLEAN', comments: [{ id: `IC_${n}`, author: { login: 'web-everything' }, body: 'note' }],
});

function runState({ listFails = false, accountNumber = null } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'conveyor-state-account-'));
  try {
    mkdirSync(join(root, 'backlog'));
    const requests = [1, 2, 3].map(request);
    if (accountNumber !== null) requests.forEach(row => {
      row.comments[0].body = buildStandDownComment({ reason: 'needs-judgment', detail: 'fixture decision' });
    });
    const shim = `#!/usr/bin/env node
const argv = process.argv.slice(2);
const ids = argv.filter((a) => a.startsWith('ids[]=')).map((a) => a.slice(6));
if (argv[0] === 'pr' && !${listFails}) process.stdout.write(${JSON.stringify(JSON.stringify(requests))});
else if (argv[0] === 'api' && (${accountNumber !== null} || !ids.includes('IC_2'))) process.stdout.write(JSON.stringify({ data: { nodes:
  ids.map((id) => ({ id, author: { __typename: 'Bot', databaseId: ${accountNumber ?? 332649731} } })) } }));
else { process.stderr.write(${JSON.stringify(STDERR)}); process.exitCode = 1; }
`;
    writeFileSync(join(root, 'gh'), shim);
    chmodSync(join(root, 'gh'), 0o755);
    const out = execFileSync('node', [STATE_CLI, '--json', `--backlog-dir=${join(root, 'backlog')}`],
      { encoding: 'utf8', env: { ...process.env, PATH: `${root}:${process.env.PATH}` }, stdio: ['ignore', 'pipe', 'pipe'] });
    return JSON.parse(out);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe('conveyor-state with one unreadable comment account', () => {
  it.each([332649731, 1])('counts a stand-down only by the looked-up account (%s)', accountNumber => {
    const state = runState({ accountNumber });
    expect(state.prs).toHaveLength(3);
    expect(state.prs.map(row => row.stoodDown)).toEqual(Array(3).fill(accountNumber === 332649731));
  });
  it('keeps every request, plans no repair for that one and none beside the running one', () => {
    const state = runState();
    expect(state.prs.map((p) => p.prNumber)).toEqual([101, 102, 103]);
    expect(state.prs.map((p) => p.accountsUnreadable === true)).toEqual([false, true, false]);
    expect(state.health.errors.join(' ')).toContain('#102');
    for (const leak of LEAKS) expect(JSON.stringify(state)).not.toContain(leak);

    const guard = { pr: 103, num: '3', lane: 9, spawnedTick: 0, claimed: true };
    const tick = planTick({ state, freeLanes: [1, 2, 3],
      bookkeeping: { tick: 1, launchedNums: ['1', '2', '3'], fixGuards: [guard], fixAttempts: { 103: 1 } } });
    expect(tick.decisions.spawnFixes.map((s) => s.pr)).toEqual([101]);
    expect(tick.nextState.fixGuards.map((g) => g.pr).sort()).toEqual([101, 103]);
    expect(tick.nextState.fixAttempts).toEqual({ 103: 1 });
  });

  it('a failed list read still gives an empty list and says so', () => {
    const state = runState({ listFails: true });
    expect(state.prs).toEqual([]);
    expect(state.health.errors.join(' ')).toContain('gh pr list');
  });
});
