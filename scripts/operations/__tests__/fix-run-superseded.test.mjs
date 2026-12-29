import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import { runFixCli } from '../fix-run.mjs';
import { acquireFixDispatchClaim, readFixDispatchClaim, releaseSessionFixDispatchClaims, stampBorrowedRunnerPid,
  fixDispatchResource } from '../../conveyor/fix-dispatch-claim.mjs';
import { lockDirFor } from '../../readiness/file-locks.mjs';
import { recordRoutedOutcome, consecutiveUnproductiveOnHead, ROUTED_CODEX_MAX_UNPRODUCTIVE } from '../../lib/fix-slot-borrow.mjs';
import { classifyFixRunOutcome } from '../../conveyor/fix-loop-ledger.mjs';

vi.mock('../../lib/settings-files.mjs', async original => ({ ...await original(),
  readSettings: () => ({}), readDeclaredSettings: () => ({ settings: {}, owners: {}, duplicates: [], errors: [] }),
}));
vi.mock('../../lib/policy-cascade.mjs', async original => ({ ...await original(),
  readPlatformPreferences: () => ({ prefs: {} }),
}));

const HEAD = '81d31fef4d2c6d70fd9306d663605f6b2868a7dd';
const MOVED = '545ebfaa8354ca6ff249d00cc9191385dc8c4ac2';
const NOW = Date.parse('2026-12-02T23:12:52Z');
const HOLDER = 'fixture-lane-holder';
let root;
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'fix-superseded-')); vi.spyOn(process, 'cwd').mockReturnValue(root); });
afterEach(() => { vi.restoreAllMocks(); rmSync(root, { recursive: true, force: true }); });

function fixture({ heads = [HEAD, MOVED], laneHead = HEAD, unreadable = false } = {}) {
  let views = 0, now = NOW;
  const lane = join(root, 'lane-17');
  const run = vi.fn((cmd, args, opts) => {
    expect([root, lane]).toContain(opts?.cwd);
    if (cmd === 'gh' && args[0] === 'pr' && args[1] === 'view') {
      if (unreadable && views > 0) throw Error('head read unavailable');
      const headRefOid = heads[Math.min(views++, heads.length - 1)];
      return JSON.stringify({ title: 'Fixture repair', body: 'Fixture', headRefOid });
    }
    if (cmd === 'gh' && args[0] === 'pr' && args[1] === 'comment') return '';
    if (cmd === 'node' && args.includes('acquire')) return JSON.stringify({ path: lane, holder: HOLDER });
    if (cmd === 'node' && args.includes('release')) return '';
    if (cmd === 'git' && args.includes('rev-parse')) return laneHead;
    if (cmd === 'git' && (args.includes('config') || args.includes('status'))) return '';
    throw Error(`unexpected external call ${cmd} ${args.join(' ')}`);
  });
  const spawn = vi.fn(async () => {}), appendLoopRow = vi.fn(), recordOutcome = vi.fn(), recordRouted = vi.fn();
  const releaseClaim = vi.fn(async () => ({ released: [] })), write = vi.fn(), writeErr = vi.fn();
  const args = ['--pr=7770', '--session=fix-7770', '--ref=lane/580-repair', `--prompt-file=${join(root, 'brief.md')}`,
    '--provider=codex', '--claim-repo=we', '--repo=web-everything/web-everything'];
  const io = { run, weRoot: root, readPrompt: () => 'Repair the fixture finding.', removePrompt: vi.fn(),
    readComments: async () => [{ author: { login: 'web-everything', type: 'Bot', id: 332649731 }, body:'🔁 review — changes requested\nRepair the fixture.' }],
    readPrText: async () => ({ title: 'T', body: 'B', comments: [{ body: '🔁 review — changes requested\nRepair the fixture.' }] }),
    readCiHeal: () => ({ checks: [{ name: 'unit', conclusion: 'FAILURE' }] }),
    readLease: () => ({ holder: HOLDER }), renewLease: () => {}, heartbeatMs: 0,
    resolveProvider: () => ({ spawn }), pendingRearm: { read: () => null, write: vi.fn(), clear: vi.fn() },
    timingPolicy: { pushAfterCi: true, maxWaitMinutes: 30 },
    readRequired: () => ({ checks: ['unit'] }),
    readChecks: vi.fn(async () => [{ name: 'unit', status: 'COMPLETED', conclusion: 'SUCCESS' }]),
    sleep: async ms => { now += ms; }, clock: () => now, createRunId: () => 'fixture-run',
    appendLoopRow, recordOutcome, recordRouted, releaseClaim, write, writeErr,
    readFile: () => null, fileExists: () => false, persistEvidence: vi.fn(), recordPush: vi.fn() };
  return { args, io, run, spawn, appendLoopRow, recordOutcome, recordRouted, releaseClaim, write };
}
function stampedClaim(pid) {
  const id = { repo: 'we', pr: 7770, lockRoot: join(root, 'claims') };
  expect(acquireFixDispatchClaim({ ...id, owner: 'fixture-daemon:9999', host: hostname(), pid: 9999, nowMs: NOW }).ok).toBe(true);
  expect(stampBorrowedRunnerPid({ ...id, owner: 'fixture-daemon:9999', pid,
    runnerStart: 'fixture-start', runnerArgv: 'node fix-run', nowIso: new Date(NOW).toISOString() })).toBe(true);
  const path = join(lockDirFor(id.lockRoot, fixDispatchResource(id)), 'lock.json');
  return { id, path, bytes: () => readFileSync(path, 'utf8') };
}

describe('a stale launch head ends superseded and keeps the claim', () => {
  it('replays ledger rows 9707 / 9710 / 9711 without touching another runner or the #7771 control', async () => {
    const s = stampedClaim(process.pid + 1000), before = s.bytes();
    const control = join(root, 'control-7771.json');
    writeFileSync(control, JSON.stringify([{ pr: 7771, row: 9708 }, { pr: 7771, row: 9709 }]));
    const controlBefore = readFileSync(control, 'utf8');
    for (const row of [9707, 9710, 9711]) {
      const f = fixture();
      f.io.releaseClaim = vi.fn(o => releaseSessionFixDispatchClaims({ ...o, lockRoot: s.id.lockRoot }));
      expect((await runFixCli(f.args, f.io)).code, `ledger row ${row}`).toBe(1);
      expect(f.run.mock.calls.some(([cmd, args]) => cmd === 'node' && args.includes('acquire'))).toBe(false);
      expect(f.spawn).not.toHaveBeenCalled();
      expect(f.appendLoopRow).toHaveBeenCalledWith(expect.objectContaining({ pr: 7770, head: HEAD, outcome: 'failed', infra: true,
        reason: expect.stringContaining('fix-run: superseded: PR head moved 81d31fef4 -> 545ebfaa8') }));
      expect(f.recordOutcome).not.toHaveBeenCalled(); expect(f.recordRouted).not.toHaveBeenCalled();
      expect(f.io.releaseClaim).not.toHaveBeenCalled(); expect(s.bytes()).toBe(before);
      expect(f.run.mock.calls.some(([cmd, args]) => cmd === 'gh' && args.includes('comment'))).toBe(false);
      const terminal = f.write.mock.calls.map(([s]) => s).find(s => s.includes('; claim kept'));
      expect(terminal).toContain('PR head moved; the dispatcher re-plans the new head');
      expect(classifyFixRunOutcome(terminal)).toMatchObject({ pr: 7770, outcome: 'failed', infra: true });
    }
    expect(readFileSync(control, 'utf8')).toBe(controlBefore);
  });
});
it('a superseded run never posts the unproductive comment', async () => {
  const path = join(root, 'routed.json');
  writeFileSync(path, '{}');
  const store = { read: () => JSON.parse(readFileSync(path, 'utf8')), write: value => writeFileSync(path, JSON.stringify(value)) };
  for (let i = 0; i < ROUTED_CODEX_MAX_UNPRODUCTIVE - 1; i++) recordRoutedOutcome({ repo: 'we', pr: 7770,
    head: HEAD, outcome: 'failed', reason: 'old infrastructure refusal', store, readClaim: () => null, now: NOW });
  expect(consecutiveUnproductiveOnHead(store.read(), { repo: 'we', pr: 7770, head: HEAD })).toBe(ROUTED_CODEX_MAX_UNPRODUCTIVE - 1);
  const before = readFileSync(path, 'utf8'), f = fixture();
  f.io.recordRouted = vi.fn(row => recordRoutedOutcome({ ...row, store, readClaim: () => null, now: NOW }));
  await runFixCli(f.args, f.io);
  expect(f.io.recordRouted).not.toHaveBeenCalled(); expect(readFileSync(path, 'utf8')).toBe(before);
  expect(f.run.mock.calls.filter(([cmd, args]) => cmd === 'gh' && args.includes('comment'))).toEqual([]);
});
it('a head move between the re-read and the first lane check is superseded', async () => {
  const f = fixture({ heads: [HEAD, HEAD, MOVED], laneHead: MOVED });
  await runFixCli(f.args, f.io);
  expect(f.spawn).not.toHaveBeenCalled(); expect(f.releaseClaim).not.toHaveBeenCalled();
  expect(f.recordOutcome).not.toHaveBeenCalled(); expect(f.recordRouted).not.toHaveBeenCalled();
  expect(f.appendLoopRow).toHaveBeenCalledWith(expect.objectContaining({ infra: true, reason: expect.stringContaining('fix-run: superseded:') }));
  expect(f.run.mock.calls.filter(([cmd, args]) => cmd === 'gh' && args[1] === 'view')).toHaveLength(3);
});
it('a lane refusal on an unchanged head keeps the failed repair outcome', async () => {
  const f = fixture({ heads: [HEAD], laneHead: MOVED });
  await runFixCli(f.args, f.io);
  expect(f.spawn).not.toHaveBeenCalled(); expect(f.releaseClaim).toHaveBeenCalledWith({ repo: 'we', pr: 7770, who: 'fix-7770' });
  expect(f.recordOutcome).toHaveBeenCalledWith(expect.objectContaining({ outcome: 'failed', reason: expect.stringContaining('refusing to start the agent') }));
});
it.each(['empty', 'unreadable'])('an %s re-read is not a move', async mode => {
  const f = fixture({ heads: [HEAD, undefined], unreadable: mode === 'unreadable', laneHead: MOVED });
  await runFixCli(f.args, f.io);
  expect(f.releaseClaim).toHaveBeenCalledOnce();
  expect(f.recordOutcome).toHaveBeenCalledWith(expect.objectContaining({ outcome: 'failed', reason: expect.not.stringContaining('superseded') }));
});
it('the re-read uses the launch argv', async () => {
  const f = fixture(); await runFixCli(f.args, f.io);
  const views = f.run.mock.calls.filter(([cmd, args]) => cmd === 'gh' && args[1] === 'view');
  expect(views).toHaveLength(2); expect(views[1][1]).toEqual(views[0][1]);
  expect(views[0][1]).toContain('title,body,baseRefName,mergeable,headRefOid');
  expect(views[1][2]).toMatchObject({ cwd: root, timeout: 60_000, maxBuffer: 8 * 1024 * 1024 });
});
it.each(['own', 'another'])('the production release wrapper keeps only an %s runner stamp eligible', async kind => {
  const s = stampedClaim(kind === 'own' ? process.pid : process.pid + 1000);
  vi.stubEnv('WE_COORDINATION_ROOT', root);
  // The wrapper resolves the standard claims subdirectory; fixture it there without any host store.
  const target = join(root, 'fix-dispatch-claims');
  const { renameSync } = await import('node:fs'); renameSync(s.id.lockRoot, target);
  const f = fixture({ heads: [HEAD], laneHead: MOVED }); delete f.io.releaseClaim;
  try {
    await runFixCli(f.args, f.io);
    const entry = readFixDispatchClaim({ ...s.id, lockRoot: target });
    if (kind === 'own') expect(entry).toBeNull(); else expect(entry?.meta.runnerPid).toBe(process.pid + 1000);
  } finally { vi.unstubAllEnvs(); }
});
