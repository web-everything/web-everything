import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { executeOwedCiReruns, probeOriginMain, resolveOwedRerunMax } from '../owed-ci-rerun-executor.mjs';
import { runReviewTick, buildCliDaemonEffects } from '../../../skills-src/conveyor/review-daemon.mjs';
vi.mock('../../lib/review-facts.mjs', async original => ({ ...await original(), warmReviewFacts: async () => ({ skipped: 'test' }) }));
const FRESH = () => ({ fresh: true, behind: 0 });
const repo = 'web-everything/web-everything';
const rows = Array.from({ length: 13 }, (_, i) => ({ kind: 'ci-timeout-rerun', prNumber: 20 - i, timeoutRetry: { pr: 20 - i } }));
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe('owed rerun executor', () => {
  it('refuses every rerun when main freshness is unknown (offline), never throwing', async () => {
    const dispatchRetry = vi.fn();
    const out = await executeOwedCiReruns({ rows: rows.slice(0, 2), repo, dispatchRetry, checkStaleness: () => ({ offline: true }) });
    expect(dispatchRetry).not.toHaveBeenCalled();
    expect(out.requested).toEqual([]);
    expect(out.refused).toHaveLength(2);
    expect(out.refused[0].reason).toMatch(/freshness unknown/);
  });

  it('executes ten oldest PRs sequentially and leaves oversized input owed next tick', async () => {
    let active = 0;
    const calls = [];
    const dispatchRetry = async (e, opts) => {
      expect(opts).toEqual({ repo, caller: 'review-daemon' }); expect(active++).toBe(0);
      await Promise.resolve(); calls.push(e.pr); active--; return { status: 'requested' };
    };
    const out = await executeOwedCiReruns({ rows: [...rows, { kind: 'review' }], repo, dispatchRetry, checkStaleness: FRESH });
    expect(calls).toEqual([8, 9, 10, 11, 12, 13, 14, 15, 16, 17]);
    expect(out).toEqual({ requested: calls, refused: [], skippedOverCap: 3 });
  });
  it('continues after thrown and unknown executor results and a throwing logger', async () => {
    const dispatchRetry = vi.fn().mockRejectedValueOnce('lost').mockResolvedValueOnce(undefined).mockResolvedValue({ status: 'requested' });
    const out = await executeOwedCiReruns({ rows, repo, max: 3, dispatchRetry, checkStaleness: FRESH, log: () => { throw Error('log'); } });
    expect(out).toEqual({ requested: [10], refused: [{ pr: 8, reason: 'lost' }, { pr: 9, reason: 'unknown timeout retry result' }], skippedOverCap: 10 });
    await expect(executeOwedCiReruns({ rows: null, log: () => { throw Error('log'); } })).resolves.toEqual({ requested: [], refused: [], skippedOverCap: 0 });
  });
  it('passes caller review-daemon and reports retry-credential-refused as a refusal', async () => {
    const root = mkdtempSync(join(tmpdir(), 'owed-credential-refusal-'));
    try {
      const dispatchRetry = vi.fn(async () => ({ status: 'refused', reason: 'retry-credential-refused' }));
      const out = await executeOwedCiReruns({ rows: rows.slice(0, 1), repo, root, max: 1,
        dispatchRetry, checkStaleness: FRESH });
      expect(dispatchRetry).toHaveBeenCalledWith(rows[0].timeoutRetry, { repo, caller: 'review-daemon' });
      expect(out).toEqual({ requested: [], refused: [{ pr: 20, reason: 'retry-credential-refused' }], skippedOverCap: 0 });
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
  it('owed-ci-rerun-survives-stale-daemon-clone: a clone N commits behind still requests the rerun via origin/main', async () => {
    const git = vi.fn(args => args[0] === 'fetch' ? { status: 0, stdout: '', stderr: '' }
      : { status: 0, stdout: `${'a'.repeat(40)}\n`, stderr: '' });
    const dispatchRetry = vi.fn(async () => ({ status: 'requested' }));
    // Default probe, real one, with an injected git: the clone's own `main` is never compared.
    const out = await executeOwedCiReruns({ rows: rows.slice(0, 2), repo, root: '/test-checkout', dispatchRetry,
      checkStaleness: r => probeOriginMain(r, git) });
    expect(dispatchRetry).toHaveBeenCalledTimes(2);
    expect(out.requested).toEqual([19, 20].sort((a, b) => a - b));
    expect(git.mock.calls.every(([args]) => !args.includes('main..origin/main') && args[0] !== 'merge')).toBe(true);
    // A behind-clone verdict from any probe no longer refuses.
    const behind = await executeOwedCiReruns({ rows: rows.slice(0, 1), repo, dispatchRetry, checkStaleness: () => ({ fresh: true, behind: 2 }) });
    expect(behind.requested).toHaveLength(1);
  });
  it.each([[{}], [{ fresh: false }], [null], [{ action: 'warn', behind: 2 }]])('refuses unless the probe positively reports fresh (%j)', async verdict => {
    const dispatchRetry = vi.fn();
    const out = await executeOwedCiReruns({ rows: rows.slice(0, 1), repo, dispatchRetry, checkStaleness: () => verdict });
    expect(dispatchRetry).not.toHaveBeenCalled();
    expect(out.refused).toHaveLength(1);
  });
  it('probeOriginMain is offline when FETCH_HEAD does not match the origin/main tracking ref', () => {
    const git = args => args[0] === 'fetch' ? { status: 0, stdout: '', stderr: '' }
      : { status: 0, stdout: `${(args[2].startsWith('FETCH_HEAD') ? 'c' : 'd').repeat(40)}\n`, stderr: '' };
    expect(probeOriginMain('/r', git)).toEqual({ offline: true });
  });
  it('probeOriginMain fails closed when the fetch fails, the rev is unreadable or the sha is malformed, and hardens the env', () => {
    const ok = { status: 0, stdout: `${'b'.repeat(40)}\n`, stderr: '' };
    expect(probeOriginMain('/r', () => ({ status: 1, stdout: '', stderr: '' }))).toEqual({ offline: true });
    expect(probeOriginMain('/r', args => args[0] === 'fetch' ? ok : { status: 1, stdout: '', stderr: '' })).toEqual({ offline: true });
    expect(probeOriginMain('/r', args => args[0] === 'fetch' ? ok : { status: 0, stdout: 'zzz\n', stderr: '' })).toEqual({ offline: true });
    vi.stubEnv('GIT_DIR', '/evil');
    const seen = [];
    expect(probeOriginMain('/r', (args, opts) => { seen.push(opts); return ok; })).toEqual({ fresh: true, sha: 'b'.repeat(40) });
    expect(seen.every(o => o.cwd === '/r' && o.env.GIT_DIR === undefined && o.env.GIT_NO_REPLACE_OBJECTS === '1')).toBe(true);
  });
  it.each([['999', 25], ['0', 1], ['bad', 10], [undefined, 10], ['4', 4]])('bounds environment max %s to %s', (value, expected) => {
    expect(resolveOwedRerunMax({ WE_OWED_RERUN_MAX_PER_PASS: value, WE_POLICY_CASCADE_LOG: '0' })).toBe(expected);
  });
});
const tick = (extra = {}) => runReviewTick({ repo, reconcile: () => ({ dispatch: rows, refusals: [] }),
  holdReconcile: () => [], statusCandidates: () => [], paused: true, hostAdmission: () => ({ admitted: false }), ...extra });
describe('review tick owed rerun wiring', () => {
  it('executes the planned repo rows even when review starts are paused and logs each result', async () => {
    const log = vi.fn();
    const executeOwedReruns = vi.fn(async () => ({ requested: [8], refused: [{ pr: 9, reason: 'held' }], skippedOverCap: 11 }));
    const out = tick({ log, executeOwedReruns });
    await out.owedCiReruns;
    expect(executeOwedReruns).toHaveBeenCalledWith({ rows, repo, log: expect.any(Function) });
    expect(log).toHaveBeenCalledWith(`review-daemon: ${repo}#8 owed ci-timeout-rerun executed: requested`);
    expect(log).toHaveBeenCalledWith(`review-daemon: ${repo}#9 owed ci-timeout-rerun executed: refused (held)`);
    expect(out.dispatched).toEqual([]);
  });
  it('isolates synchronous executor and diagnostic failures', async () => {
    const out = tick({ executeOwedReruns: () => { throw Error('offline'); }, log: () => { throw Error('logger'); } });
    expect((await out.owedCiReruns).refused).toHaveLength(13);
  });
  it('daemon awaits mechanical completion before finishing its tick', async () => {
    let release; let finished = false;
    const owedCiReruns = new Promise(resolve => { release = resolve; });
    const effects = buildCliDaemonEffects({ owner: 'test', log: { error: () => {} }, reapSessions: () => null,
      runReview: () => ({ repos: [{ repo, result: { owedCiReruns } }] }),
      runConvertAdvisories: async () => null, runPrepReview: async () => null });
    const pending = effects.tickOnce().then(() => { finished = true; });
    await Promise.resolve(); await Promise.resolve();
    expect(finished).toBe(false);
    release(); await pending; expect(finished).toBe(true);
  });
});
