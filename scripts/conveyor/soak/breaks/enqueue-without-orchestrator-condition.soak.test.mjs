import { it, expect, vi } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import scenario from './enqueue-without-orchestrator-condition.mjs';
// This replay supplies every earlier admission fact; never consult checkout/host configuration.
vi.mock('../../../lib/red-team-check-run.mjs', async original => ({ ...(await original()),
  readRedTeamGateSource: () => ({ value: { source: 'check-run' } }) }));
vi.mock('../../../lib/drain-api-reads.mjs', async original => ({ ...(await original()),
  resolveDrainReadsSource: () => ({ value: 'git' }) }));
vi.mock('../../../lib/drain-red-team-evidence.mjs', async original => ({ ...(await original()),
  readRedTeamPublicationHold: () => null }));

it('the #7654 shape holds across three passes, releases at the attested head and re-holds on push', async () => {
  const root = mkdtempSync(join(tmpdir(), 'condition-soak-'));
  try { expect(scenario.judge(await scenario.run({ fixtureRoot: root }))).toEqual([]); }
  finally { rmSync(root, { recursive: true, force: true }); }
});
it('fixPresent detects only the required wiring using an injected fixture tree', () => {
  const root = mkdtempSync(join(tmpdir(), 'condition-shape-'));
  try {
    expect(scenario.fixPresent(root)).toBe(false);
    mkdirSync(join(root, 'scripts/lib'), { recursive: true });
    writeFileSync(join(root, 'scripts/lib/drain-merge-strategy.mjs'), 'enqueueConditionHold');
    writeFileSync(join(root, 'scripts/lib/enqueue-conditions.mjs'), 'export function readEnqueueConditions() {}');
    expect(scenario.fixPresent(root)).toBe(true);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
