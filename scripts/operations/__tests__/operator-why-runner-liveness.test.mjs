import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWhyReader } from '../operator-why-io.mjs';
import { explainWhy } from '../operator-why.mjs';
import { runnerLiveness } from '../../conveyor/fix-dispatch-claim.mjs';
import { pidIdentity } from '../../lib/pid-alive.mjs';

vi.mock('../../lib/settings-files.mjs', async original => ({ ...await original(),
  readSettings: () => ({}), readDeclaredSettings: () => ({ settings: {}, owners: {}, duplicates: [], errors: [] }),
}));
vi.mock('../../lib/policy-cascade.mjs', async original => ({ ...await original(),
  readPlatformPreferences: () => ({ prefs: {} }),
}));

const NOW = Date.parse('2026-12-02T23:12:52Z');
let root;
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'why-runner-')); vi.spyOn(process, 'cwd').mockReturnValue(root); });
afterEach(() => { vi.restoreAllMocks(); rmSync(root, { recursive: true, force: true }); });

function fixture({ alive = true, stamped = true, agents = [], host = 'fixture-host', heartbeatAt = new Date(NOW).toISOString(),
  claimMeta = {}, probe = () => ({ alive: true }) } = {}) {
  const identity = vi.fn(probe), kernel = vi.fn(() => alive);
  const liveness = vi.fn(rec => runnerLiveness(rec, { thisHost: 'fixture-host', alive: kernel, identity, nowMs: NOW }));
  const claim = { owner: 'fixture-host:9999', heartbeatAt,
    meta: { repo: 'we', pr: 7770, kind: 'fix', host, leaseMinutes: 10,
      ...(stamped ? { runnerPid: 7070, runnerStart: 'fixture-start', runnerArgv: 'node fix-run' } : {}), ...claimMeta } };
  const read = createWhyReader({ root, home: root, coordinationRoot: join(root, 'coord'), env: {},
    run: (cmd, args) => {
      if (cmd === 'gh' && args[0] === 'pr' && args[1] === 'view') return JSON.stringify({ number: 7770,
        state: 'OPEN', labels: ['review:changes'], headRefOid: 'a'.repeat(40) });
      if (cmd === 'gh' && args[0] === 'api') return new Date(NOW).toISOString();
      throw Error(`unexpected external call ${cmd} ${args.join(' ')}`);
    }, listFiles: () => [], readText: () => { throw Error('unexpected file read'); }, pathExists: () => false,
    tail: () => ({ text: '' }), listPlists: () => [], readPlist: () => { throw Error('unexpected launchctl/plist read'); },
    readCard: () => ({ found: false }), readComments: () => [], readRequiredChecks: () => [], readChecks: () => [],
    readClaims: () => [claim], readBuildHolds: () => [], readBackoffs: () => [], readPrepareFailures: () => ({ failures: {} }),
    readAgents: () => agents, listPrs: () => [], now: () => NOW, runnerLiveness: liveness });
  const facts = read({ pr: 7770, repo: 'web-everything/web-everything' });
  return { facts, explanation: explainWhy(facts), liveness, kernel, identity };
}

it('a live codex runner with no agents row owns the fix round', () => {
  const f = fixture();
  expect(f.facts.claims[0].live).toBe(true);
  expect(f.explanation).toMatchObject({ owner: 'fix daemon (fix-7770)', waitingFor: 'fix round in progress', suggestedOp: null });
  expect(f.explanation.screen).not.toContain('clear-claim');
  expect(f.liveness).toHaveBeenCalledWith(expect.objectContaining({ pid: 7070, host: 'fixture-host', ttlMinutes: 10,
    runnerStart: 'fixture-start', runnerArgv: 'node fix-run', heartbeatAt: new Date(NOW).toISOString() }), { nowMs: NOW });
});
it('a dead runner is a stale fix claim with clear-claim', () => {
  const f = fixture({ alive: false });
  expect(f.explanation.owner).toBe('nobody (stale fix claim)');
  expect(f.explanation.suggestedOp).toContain('clear-claim');
});
it.each([true, false])('why rejects a recycled pid with a null stamp (legacy=%s)', legacy => {
  const f = fixture({ claimMeta: { runnerStart: null, runnerArgv: null,
    claimedAt: new Date(NOW - 3600_000).toISOString(),
    ...(legacy ? {} : { runnerStampedAt: new Date(NOW).toISOString() }) },
    probe: (pid, expectations) => pidIdentity(pid, { ...expectations,
      exec: () => 'S Thu Dec  3 00:12:52 2026 node unrelated-process' }) });
  expect(f.facts.claims[0].live).toBe(false);
  expect(f.explanation.owner).toBe('nobody (stale fix claim)');
  expect(f.identity).toHaveBeenCalledWith(7070, { expectStart: null, expectArgv: null,
    startedBy: legacy ? NOW - 3600_000 : NOW });
});
it.each([true, false])('without a runnerPid the session listing decides (live=%s)', live => {
  const f = fixture({ stamped: false, agents: live ? [{ name: 'fix-7770', state: 'working' }] : [] });
  expect(f.facts.claims[0].live).toBe(live); expect(f.liveness).not.toHaveBeenCalled();
});
it.each([600_000, 600_001])('why shares the foreign-host TTL at age %i', age => {
  const f = fixture({ host: 'other-host', heartbeatAt: new Date(NOW - age).toISOString() });
  expect(f.facts.claims[0].live).toBe(age <= 600_000);
  expect(f.kernel).not.toHaveBeenCalled(); expect(f.identity).not.toHaveBeenCalled();
});
