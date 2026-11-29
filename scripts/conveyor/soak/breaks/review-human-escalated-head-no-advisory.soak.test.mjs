import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import * as hold from '../../review-referral-hold.mjs';
import * as core from '../../reconcile-core.mjs';
import * as review from '../../../operations/review-pr.mjs';
import * as jury from '../../../lib/jury-core.mjs';
import b, { NOW, REPO, CAPTURED_OPTIONS, rawRun, scenario } from './review-human-escalated-head-no-advisory.mjs';
import { scanMultiRepo } from '../../../lib/multi-repo-scan.mjs';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Runtime policy reads use declared empty configuration in a private fixture, never checkout/host files.
const policyFixture = vi.hoisted(() => ({ root: null, file: null, unexpected: [] }));
vi.mock('node:fs', async original => {
  const fs = await original();
  return { ...fs, readFileSync(path, ...args) {
    if (!policyFixture.root) return fs.readFileSync(path, ...args);
    const name = String(path);
    if (name.startsWith(policyFixture.root + '/')) return fs.readFileSync(path, ...args);
    const configuration = name.includes('/scripts/') && name.endsWith('.json')
      || /\/\.claude\/(?:platform-preferences|operator-overrides)\.json$/.test(name);
    if (configuration) return fs.readFileSync(policyFixture.file, ...args);
    policyFixture.unexpected.push(name);
    throw Error('undeclared fixture read: ' + name);
  } };
});

vi.mock('node:child_process', async original => {
  const cp = await original();
  return { ...cp, ...Object.fromEntries(['exec', 'execSync', 'execFile', 'execFileSync', 'spawn', 'spawnSync'].map(method =>
    [method, (...args) => {
      if (!policyFixture.root) return cp[method](...args);
      policyFixture.unexpected.push(`child_process.${method}: ${String(args[0])}`);
      throw Error('fixture forbids external processes');
    }])) };
});

describe('review-human-escalated-head-no-advisory', () => {
  beforeEach(() => {
    policyFixture.root = mkdtempSync(join(tmpdir(), 'escalated-policy-'));
    policyFixture.cwd = vi.spyOn(process, 'cwd').mockReturnValue(policyFixture.root);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    policyFixture.file = join(policyFixture.root, 'policy.json');
    policyFixture.unexpected = [];
    writeFileSync(policyFixture.file, '{}');
  });
  afterEach(() => {
    const { root, unexpected } = policyFixture;
    policyFixture.root = null;
    policyFixture.cwd.mockRestore();
    vi.useRealTimers();
    rmSync(root, { recursive: true, force: true });
    expect(unexpected).toEqual([]);
  });

  it('uses a repository-neutral fixture whose raw records retain their explicit repository', () => {
    // Scan the exported fixture value in memory: no checkout walk or source-file read.
    expect(scanMultiRepo(`const repo = ${JSON.stringify(REPO)};`)).toEqual([]);
    const record = rawRun({ jury });
    expect(record.input.repo).toBe(REPO);
    expect(hold.reviewRunEvidence(record).repo).toBe(REPO);
  });

  it('exercises both ticks, partial publication, counted failures, missing anchor and conversion deferral', async () => {
    const report = await b.run({ api: { hold, core, review, jury } });
    expect(b.judge(report)).toEqual([]);
  });

  it('tick 1 refuses dispatch and names the refused run and operator re-arm', () => {
    const { pr, plan } = scenario({ hold, core, review, jury }, CAPTURED_OPTIONS);
    expect(plan.dispatch).toEqual([]);
    expect(plan.refusals.map(row => row.kind)).toContain('review-referrals-pending');
    expect(pr.referralHoldAutoResolve).toMatchObject({ outcome: 'stay' });
    expect(pr.referralHoldAutoResolve.why).toContain('review-pr-pr7385-332540e3');
    expect(pr.referralHoldAutoResolve.why).toContain('an operator re-arm runs the one owed advisory');
  });
});
