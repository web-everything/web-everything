import { usePolicyFixture } from '../../conveyor/soak/policy-fixture.mjs';
/**
 * @file promote-draft-pr-dispatch.test.mjs — draft-first PRs (operator-approved 2026-09-27):
 *   `runReconcilePromoteDraftDispatch`, the mechanical pass that calls `gh pr ready` on every PR
 *   `reconcile-core.mjs` planned `kind:'promote-draft'` for. No process is started and no real `gh` is
 *   shelled — `reconcile` and `provider` are injected, mirroring `ci-heal-pr-dispatch.test.mjs`'s own shape.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as releaseCore from '../../conveyor/stand-down-answer-core.mjs';
import * as reconcileCore from '../../conveyor/reconcile-core.mjs';
import * as standDownCore from '../../conveyor/stand-down.mjs';
import * as promoteDispatch from '../promote-draft-pr-dispatch.mjs';
import * as ghThrottle from '../../lib/gh-throttle.mjs';
import { fixDispatchClaimRoot, fixDispatchResource } from '../../conveyor/fix-claim-store.mjs';
import { lockDirFor } from '../../readiness/file-locks.mjs';
import { runReconcilePromoteDraftDispatch, defaultNoCodeRearm, acquireNoCodeRearmLock, defaultReadHeadCheckState, defaultReadPrLabels, isPromoteCodePath, promoteCodeClosure } from '../promote-draft-pr-dispatch.mjs';

const FRESH = () => ({ fresh: true, behind: 0 });
// Every pre-existing test in this file promotes cleanly, so it pins a fresh re-read that always says green —
// the #2811 race itself (a fresh read that disagrees with the plan) gets its OWN describe block below.
const ALWAYS_GREEN = () => ({ state: 'green', why: 'all required checks succeeded', counts: {} });
const NOOP_STATUS = () => {};

describe('review-hold-only red draft promotion', () => {
  const HEAD = 'a'.repeat(40);
  const check = (name, conclusion = 'success', extra = {}) => ({ name, status: 'completed', conclusion, ...extra });
  const heldRows = () => [check('test'), check('review-gate', 'failure'), check('merge-gate', 'failure', { id: 123 })];
  const verdict = () => ({ num: 198, head_sha: HEAD, ok: false,
    results: [{ id: 'review-hold-labels', status: 'hold', reason: 'review required' }] });

  it.each([
    ['annotated merge-gate and review-gate red', heldRows(), 'red', true],
    ['review-gate red only', [check('test'), check('review-gate', 'failure'), check('merge-gate')], 'red', true],
    ['green', [check('test'), check('review-gate'), check('merge-gate')], 'green', false],
    ['another required failure', heldRows().map(row => row.name === 'test' ? check('test', 'failure') : row), 'red', false],
    ['another required check pending', heldRows().map(row => row.name === 'test' ? { ...row, status: 'in_progress', conclusion: null } : row), 'pending', false],
    ['another required check absent', heldRows().filter(row => row.name !== 'test'), 'red', false],
    ['pending', [check('test'), check('merge-gate'), { name: 'review-gate', status: 'in_progress', conclusion: null }], 'pending', false],
    ['no evidence', [], 'unchecked', false],
  ])('the fresh reader returns reviewHoldOnly for %s', (_, rows, state, reviewHoldOnly) => {
    const out = defaultReadHeadCheckState({
      repoSlug: 'web-everything/web-everything', sha: HEAD, prNumber: 198,
      runGh: () => rows.map(row => JSON.stringify(row)).join('\n'),
      getRequiredChecks: () => ({ checks: ['test', 'merge-gate', 'review-gate'], source: 'live' }),
      readPrLabels: () => ['review:pending'], readMergeGateVerdict: verdict,
      readFreeze: () => ({ error: 'not needed' }), mergeGateSetting: { value: 'on' },
    });
    expect(out).toMatchObject({ state, reviewHoldOnly });
  });

  it('the fresh reader keeps an unannotated red merge-gate ineligible when its verdict is unreadable', () => {
    const out = defaultReadHeadCheckState({
      repoSlug: 'web-everything/web-everything', sha: HEAD, prNumber: 198,
      runGh: () => heldRows().map(row => JSON.stringify(row)).join('\n'),
      getRequiredChecks: () => ({ checks: ['test', 'merge-gate', 'review-gate'], source: 'live' }),
      readPrLabels: () => ['review:pending'], readMergeGateVerdict: () => ({ error: 'unreadable' }),
      mergeGateSetting: { value: 'on' },
    });
    expect(out).toMatchObject({ state: 'red', reviewHoldOnly: false });
  });

  it.each([
    ['red without the flag', { state: 'red' }],
    ['red with false', { state: 'red', reviewHoldOnly: false }],
    ['red with a truthy string', { state: 'red', reviewHoldOnly: 'true' }],
    ['pending despite the flag', { state: 'pending', reviewHoldOnly: true }],
    ['unchecked despite the flag', { state: 'unchecked', reviewHoldOnly: true }],
  ])('refuses %s before calling ready', (_, fresh) => {
    const ready = vi.fn();
    const result = runReconcilePromoteDraftDispatch({ readComments: () => [],
      root: '/repo',
      reconcile: () => ({ dispatch: [{ kind: 'promote-draft', prNumber: 198, headRefOid: HEAD }], refusals: [] }),
      provider: { ready }, checkStaleness: FRESH, readPrLabels: () => [],
      readHeadCheckState: () => fresh, clearAwaitingCi: NOOP_STATUS,
    });
    expect(ready).not.toHaveBeenCalled();
    expect(result.dispatched).toEqual([]);
    expect(result.refusals).toEqual([expect.objectContaining({
      pr: 198, kind: 'stale-check-refused', checkState: fresh.state, headSha: HEAD,
    })]);
  });

  it('promotes a fresh red verdict with reviewHoldOnly true through the gh pr ready seam', async () => {
    const ghThrottle = await import('../../lib/gh-throttle.mjs');
    const runGhSyncSpy = vi.spyOn(ghThrottle, 'runGhSync').mockReturnValue('');
    const clearAwaitingCi = vi.fn();
    try {
      const result = runReconcilePromoteDraftDispatch({ readComments: () => [],
        root: '/repo', repo: 'plateauapp/plateau-app',
        reconcile: () => ({ dispatch: [{ kind: 'promote-draft', prNumber: 198, headRefOid: HEAD }], refusals: [] }),
        checkStaleness: FRESH, readPrLabels: () => [],
        readHeadCheckState: () => ({ state: 'red', reviewHoldOnly: true }), clearAwaitingCi,
      });
      expect(result.dispatched).toEqual([{ pr: 198, kind: 'promote-draft' }]);
      expect(result.refusals).toEqual([]);
      expect(runGhSyncSpy).toHaveBeenCalledTimes(1);
      expect(runGhSyncSpy.mock.calls[0][0]).toEqual(['pr', 'ready', '198', '--repo', 'plateauapp/plateau-app']);
      expect(clearAwaitingCi).toHaveBeenCalledWith({ pr: 198, repo: 'plateauapp/plateau-app', state: null });
    } finally {
      runGhSyncSpy.mockRestore();
    }
  });
});

describe('runReconcilePromoteDraftDispatch (draft-first PRs)', () => {
  it('calls provider.ready for every promote-draft entry, and nothing else', async () => {
    const readyCalls = [];
    const result = runReconcilePromoteDraftDispatch({ readComments: () => [],
      root: '/repo',
      reconcile: () => ({
        dispatch: [
          { kind: 'promote-draft', prNumber: 101, headRefOid: 'a'.repeat(40) },
          { kind: 'review', prNumber: 102 },
          { kind: 'ci-heal', prNumber: 103 },
          { kind: 'promote-draft', prNumber: 104, headRefOid: 'b'.repeat(40) },
        ],
        refusals: [],
      }),
      provider: { ready: (pr) => { readyCalls.push(pr); } },
      checkStaleness: FRESH, readPrLabels: () => [],
      readHeadCheckState: ALWAYS_GREEN,
      clearAwaitingCi: NOOP_STATUS,
    });
    expect(readyCalls).toEqual([101, 104]);
    expect(result.dispatched).toEqual([{ pr: 101, kind: 'promote-draft' }, { pr: 104, kind: 'promote-draft' }]);
    expect(result.refusals).toEqual([]);
  });

  it('an empty plan promotes nothing and refuses nothing', () => {
    const result = runReconcilePromoteDraftDispatch({ readComments: () => [],
      root: '/repo', reconcile: () => ({ dispatch: [], refusals: [] }),
      provider: { ready: () => { throw new Error('must not be called'); } },
      checkStaleness: FRESH, readPrLabels: () => [],
      readHeadCheckState: () => { throw new Error('must not be called'); },
      clearAwaitingCi: NOOP_STATUS,
    });
    expect(result).toEqual({ handled: 0, deferred: [], nextCursor: null, dispatched: [], refusals: [], reconcileRefusals: 0, reconcileRefusalDetails: [] });
  });

  it('a gh failure on one PR is reported as a refusal and does not stop the rest of the batch', () => {
    const readyCalls = [];
    const result = runReconcilePromoteDraftDispatch({ readComments: () => [],
      root: '/repo',
      reconcile: () => ({
        dispatch: [
          { kind: 'promote-draft', prNumber: 55, headRefOid: 'c'.repeat(40) },
          { kind: 'promote-draft', prNumber: 56, headRefOid: 'd'.repeat(40) },
        ],
        refusals: [],
      }),
      provider: {
        ready: (pr) => {
          readyCalls.push(pr);
          if (pr === 55) throw new Error('gh pr ready failed: HTTP 502');
        },
      },
      checkStaleness: FRESH, readPrLabels: () => [],
      readHeadCheckState: ALWAYS_GREEN,
      clearAwaitingCi: NOOP_STATUS,
    });
    expect(readyCalls).toEqual([55, 56]);
    expect(result.dispatched).toEqual([{ pr: 56, kind: 'promote-draft' }]);
    expect(result.refusals).toEqual([{ pr: 55, kind: 'ready-failed', why: 'gh pr ready failed: HTTP 502' }]);
  });

  it('carries the reconcile pass\'s own refusal count through, unmodified', () => {
    const result = runReconcilePromoteDraftDispatch({ readComments: () => [],
      root: '/repo',
      reconcile: () => ({ dispatch: [], refusals: [{ kind: 'draft', prNumber: 9 }] }),
      provider: { ready: () => {} },
      checkStaleness: FRESH, readPrLabels: () => [],
      readHeadCheckState: ALWAYS_GREEN,
      clearAwaitingCi: NOOP_STATUS,
    });
    expect(result.reconcileRefusals).toBe(1);
    expect(result.reconcileRefusalDetails).toEqual([{ kind: 'draft', prNumber: 9 }]);
  });

  it('refuses an unknown --repo before ever calling reconcile or provider', () => {
    expect(() => runReconcilePromoteDraftDispatch({ readComments: () => [],
      root: '/repo', repo: 'unknown/repo',
      reconcile: () => { throw new Error('must not be called'); },
      provider: { ready: () => { throw new Error('must not be called'); } },
      checkStaleness: FRESH, readPrLabels: () => [],
      readHeadCheckState: () => { throw new Error('must not be called'); },
      clearAwaitingCi: NOOP_STATUS,
    })).toThrow(/not a constellation repo/);
  });

  it('reads a shared `--prs-file=` snapshot instead of asking `reconcile` for a fresh gh read, when given one', () => {
    let seenReadPrs = null;
    runReconcilePromoteDraftDispatch({ readComments: () => [],
      root: '/repo', prsFile: '/tmp/some-file.json',
      reconcile: (opts) => { seenReadPrs = typeof opts.readPrs; return { dispatch: [], refusals: [] }; },
      provider: { ready: () => {} },
      checkStaleness: FRESH, readPrLabels: () => [],
      readHeadCheckState: ALWAYS_GREEN,
      clearAwaitingCi: NOOP_STATUS,
    });
    expect(seenReadPrs).toBe('function');
  });
});

describe('runReconcilePromoteDraftDispatch — stale-green re-verification (#2811)', () => {
  const HEAD = 'e52307860'.padEnd(40, '0');

  it('refuses to promote when a fresh per-sha read disagrees with the plan\'s own (stale) green read', () => {
    const readyCalls = [];
    const seenArgs = [];
    const result = runReconcilePromoteDraftDispatch({ readComments: () => [],
      root: '/repo',
      reconcile: () => ({ dispatch: [{ kind: 'promote-draft', prNumber: 2811, headRefOid: HEAD }], refusals: [] }),
      provider: { ready: (pr) => { readyCalls.push(pr); } },
      checkStaleness: FRESH, readPrLabels: () => [],
      readHeadCheckState: (o) => { seenArgs.push(o); return { state: 'red', why: '1 of 1 check(s) concluded failing', counts: {} }; },
      clearAwaitingCi: NOOP_STATUS,
    });
    // THE WHOLE POINT: `gh pr ready` is never called once the fresh read disagrees.
    expect(readyCalls).toEqual([]);
    expect(result.dispatched).toEqual([]);
    expect(result.refusals).toEqual([{
      pr: 2811, kind: 'stale-check-refused', headSha: HEAD, checkState: 'red',
      why: expect.stringContaining('stale-green read'),
    }]);
    // Re-verified for the EXACT head sha the plan carried, never re-derived from the PR number.
    expect(seenArgs).toEqual([{ repoSlug: 'web-everything/web-everything', sha: HEAD }]);
  });

  it('still refuses on a fresh `pending` read — only a completed, all-succeeded read promotes', () => {
    const result = runReconcilePromoteDraftDispatch({ readComments: () => [],
      root: '/repo',
      reconcile: () => ({ dispatch: [{ kind: 'promote-draft', prNumber: 2812, headRefOid: HEAD }], refusals: [] }),
      provider: { ready: () => { throw new Error('must not be called'); } },
      checkStaleness: FRESH, readPrLabels: () => [],
      readHeadCheckState: () => ({ state: 'pending', why: '1 of 2 check(s) still running', counts: {} }),
      clearAwaitingCi: NOOP_STATUS,
    });
    expect(result.dispatched).toEqual([]);
    expect(result.refusals).toEqual([expect.objectContaining({ pr: 2812, kind: 'stale-check-refused', checkState: 'pending' })]);
  });

  it('promotes normally once the fresh re-read confirms green', () => {
    const readyCalls = [];
    const result = runReconcilePromoteDraftDispatch({ readComments: () => [],
      root: '/repo',
      reconcile: () => ({ dispatch: [{ kind: 'promote-draft', prNumber: 2813, headRefOid: HEAD }], refusals: [] }),
      provider: { ready: (pr) => { readyCalls.push(pr); } },
      checkStaleness: FRESH, readPrLabels: () => [],
      readHeadCheckState: () => ({ state: 'green', why: 'all required checks succeeded', counts: {} }),
      clearAwaitingCi: NOOP_STATUS,
    });
    expect(readyCalls).toEqual([2813]);
    expect(result.dispatched).toEqual([{ pr: 2813, kind: 'promote-draft' }]);
    expect(result.refusals).toEqual([]);
  });

  it('a re-read that cannot be performed at all refuses rather than promoting on the stale plan alone', () => {
    const result = runReconcilePromoteDraftDispatch({ readComments: () => [],
      root: '/repo',
      reconcile: () => ({ dispatch: [{ kind: 'promote-draft', prNumber: 2814, headRefOid: HEAD }], refusals: [] }),
      provider: { ready: () => { throw new Error('must not be called'); } },
      checkStaleness: FRESH, readPrLabels: () => [],
      readHeadCheckState: () => { throw new Error('gh api rate limited'); },
      clearAwaitingCi: NOOP_STATUS,
    });
    expect(result.dispatched).toEqual([]);
    expect(result.refusals).toEqual([expect.objectContaining({ pr: 2814, kind: 'stale-check-unreadable' })]);
  });

  it('clears the now-stale review-status:awaiting-ci label the instant a draft promotes (#2821)', () => {
    const statusCalls = [];
    const result = runReconcilePromoteDraftDispatch({ readComments: () => [],
      root: '/repo',
      reconcile: () => ({ dispatch: [{ kind: 'promote-draft', prNumber: 2821, headRefOid: HEAD }], refusals: [] }),
      provider: { ready: () => {} },
      checkStaleness: FRESH, readPrLabels: () => [],
      readHeadCheckState: () => ({ state: 'green', why: 'ok', counts: {} }),
      clearAwaitingCi: (o) => statusCalls.push(o),
    });
    expect(result.dispatched).toEqual([{ pr: 2821, kind: 'promote-draft' }]);
    expect(statusCalls).toEqual([{ pr: 2821, repo: 'web-everything/web-everything', state: null }]);
  });

  describe('defaultReadHeadCheckState — the real per-sha re-read (gh/getRequiredStatusChecks injected)', () => {
    it.each([
      ['red', [{ name: 'test', status: 'completed', conclusion: 'failure' }]],
      ['pending', [{ name: 'test', status: 'in_progress', conclusion: null }]],
      ['unchecked', []],
    ])('an unavailable required set refuses fresh %s checks before calling ready', (state, rows) => {
      const ready = vi.fn();
      const readHeadCheckState = args => defaultReadHeadCheckState({ ...args,
        runGh: () => rows.map(row => JSON.stringify(row)).join('\n'),
        getRequiredChecks: () => ({ checks: [], source: 'unavailable' }) });
      const result = runReconcilePromoteDraftDispatch({ readComments: () => [],
        root: '/repo', repo: 'plateauapp/plateau-app',
        reconcile: () => ({ dispatch: [{ kind: 'promote-draft', prNumber: 198, headRefOid: HEAD }], refusals: [] }),
        provider: { ready }, checkStaleness: FRESH, readPrLabels: () => [], readHeadCheckState, clearAwaitingCi: NOOP_STATUS,
      });
      expect(ready).not.toHaveBeenCalled();
      expect(result.dispatched).toEqual([]);
      expect(result.refusals).toEqual([expect.objectContaining({ kind: 'stale-check-refused', checkState: state })]);
    });

    it('asks the commit-statuses endpoint for the exact sha and reduces it against the required set', () => {
      const seenArgv = [];
      const runGh = (argv) => { seenArgv.push(argv); return '{"name":"test","status":"COMPLETED","conclusion":"SUCCESS"}\n'; };
      const getRequiredChecks = () => ({ checks: ['test'], source: 'live' });
      const out = defaultReadHeadCheckState({ repoSlug: 'web-everything/web-everything', sha: HEAD, runGh, getRequiredChecks });
      expect(out.state).toBe('green');
      expect(seenArgv[0]).toEqual(expect.arrayContaining(['api', `repos/web-everything/web-everything/commits/${HEAD}/check-runs`]));
    });

    it('reads red off a completed-failure run', () => {
      const runGh = () => '{"name":"test","status":"COMPLETED","conclusion":"FAILURE"}\n';
      const out = defaultReadHeadCheckState({
        repoSlug: 'web-everything/web-everything', sha: HEAD, runGh, getRequiredChecks: () => ({ checks: ['test'], source: 'live' }),
      });
      expect(out.state).toBe('red');
    });
  });

  describe('cwd-inferred-repo fix (we:backlog/x4ua3v8) — the DEFAULT (un-injected) provider', () => {
    // Modeled on the real live incident: plateauapp/plateau-app PR #187, headRefOid c4b00de8… — the daemon runs
    // from the WE checkout (`root`), so before this fix `gh pr ready 187` resolved against
    // `web-everything/web-everything` instead of `plateauapp/plateau-app` and refused
    // ("Command failed: gh pr ready 187"). This test does NOT inject `provider` — it exercises the REAL
    // default construction (`createDraftPromoteProvider`), mocking only the underlying `runGhSync` transport
    // so no real `gh` is ever shelled.
    const PLATEAU_HEAD = 'c4b00de87f80f3b459211191d2a619b2026c87cd';

    it('FAILS before the fix / PASSES after: the real default provider calls gh with --repo plateauapp/plateau-app for a non-WE entry', async () => {
      const ghThrottle = await import('../../lib/gh-throttle.mjs');
      const runGhSyncSpy = vi.spyOn(ghThrottle, 'runGhSync').mockReturnValue('');
      try {
        const result = runReconcilePromoteDraftDispatch({ readComments: () => [],
          root: '/repo',
          repo: 'plateauapp/plateau-app',
          reconcile: () => ({
            dispatch: [{ kind: 'promote-draft', prNumber: 187, headRefOid: PLATEAU_HEAD }],
            refusals: [],
          }),
          checkStaleness: FRESH, readPrLabels: () => [],
          readHeadCheckState: ALWAYS_GREEN,
          clearAwaitingCi: NOOP_STATUS,
        });
        expect(result.dispatched).toEqual([{ pr: 187, kind: 'promote-draft' }]);
        expect(result.refusals).toEqual([]);
        // THE FIX: the real `gh` transport was called with an explicit `--repo plateauapp/plateau-app` — before
        // this fix it was called as `['pr', 'ready', '187']` with no `--repo`, relying on `cwd` inference,
        // which (run from the WE checkout `root`) silently targeted `web-everything/web-everything` instead.
        const readyCall = runGhSyncSpy.mock.calls.find((c) => c[0][0] === 'pr' && c[0][1] === 'ready');
        expect(readyCall[0]).toEqual(['pr', 'ready', '187', '--repo', 'plateauapp/plateau-app']);
      } finally {
        runGhSyncSpy.mockRestore();
      }
    });

    it('the WE-default path stays byte-identical (no --repo) — unchanged by this fix', async () => {
      const ghThrottle = await import('../../lib/gh-throttle.mjs');
      const runGhSyncSpy = vi.spyOn(ghThrottle, 'runGhSync').mockReturnValue('');
      try {
        runReconcilePromoteDraftDispatch({ readComments: () => [],
          root: '/repo',
          reconcile: () => ({
            dispatch: [{ kind: 'promote-draft', prNumber: 999, headRefOid: 'f'.repeat(40) }],
            refusals: [],
          }),
          checkStaleness: FRESH, readPrLabels: () => [],
          readHeadCheckState: ALWAYS_GREEN,
          clearAwaitingCi: NOOP_STATUS,
        });
        const readyCall = runGhSyncSpy.mock.calls.find((c) => c[0][0] === 'pr' && c[0][1] === 'ready');
        expect(readyCall[0]).toEqual(['pr', 'ready', '999']);
      } finally {
        runGhSyncSpy.mockRestore();
      }
    });
  });

  it('a clearAwaitingCi failure is best-effort and never turns a successful promotion into a refusal', () => {
    const result = runReconcilePromoteDraftDispatch({ readComments: () => [],
      root: '/repo',
      reconcile: () => ({ dispatch: [{ kind: 'promote-draft', prNumber: 2822, headRefOid: HEAD }], refusals: [] }),
      provider: { ready: () => {} },
      checkStaleness: FRESH, readPrLabels: () => [],
      readHeadCheckState: () => ({ state: 'green', why: 'ok', counts: {} }),
      clearAwaitingCi: () => { throw new Error('gh hiccup'); },
    });
    expect(result.dispatched).toEqual([{ pr: 2822, kind: 'promote-draft' }]);
    expect(result.refusals).toEqual([]);
  });
});

it('xxh4zw8 fresh exact-head reader refuses complete cancelled evidence without a ready call', () => {
  const sha = '4ecb5deb362c81aa28de162db4616bb4c2009347';
  const required = ['test', 'smoke', 'daemon-soak', 'soak-replay-gate'];
  const runs = required.map((name, i) => ({ id: 110460009383 + i, name, status: 'completed', conclusion: name === 'smoke' ? 'cancelled' : 'success' }));
  const ready = vi.fn();
  const runGh = vi.fn(() => runs.map(row => JSON.stringify(row)).join('\n'));
  const readHeadCheckState = args => defaultReadHeadCheckState({ ...args, runGh, getRequiredChecks: () => ({ checks: required }) });
  expect(readHeadCheckState({ repoSlug: 'web-everything/web-everything', sha })).toMatchObject({ state: 'red', counts: { total: 4, failed: 1 } });
  const result = runReconcilePromoteDraftDispatch({ readComments: () => [], root: '/repo', checkStaleness: FRESH, readPrLabels: () => [],
    reconcile: () => ({ dispatch: [{ kind: 'promote-draft', prNumber: 3336, headRefOid: sha }], refusals: [] }),
    provider: { ready }, readHeadCheckState, clearAwaitingCi: NOOP_STATUS });
  expect(ready).not.toHaveBeenCalled();
  expect(result.dispatched).toEqual([]);
  expect(result.refusals).toHaveLength(1);
  expect(runGh.mock.calls[0][0]).toContain(`repos/web-everything/web-everything/commits/${sha}/check-runs`);
});


describe('xul2kwr fresh withdrawal guard', () => {
  const entry = { kind: 'promote-draft', prNumber: 3432, headRefOid: 'a'.repeat(40) };
  it.each([
    [['review-status:draft-withdrawn'], 'draft-withdrawn'],
    [[{ name: 'review-status:draft-withdrawn' }], 'draft-withdrawn'],
    [undefined, 'draft-state-unreadable'], [null, 'draft-state-unreadable'],
    [{ labels: [] }, 'draft-state-unreadable'], [[null], 'draft-state-unreadable'],
    [[{}], 'draft-state-unreadable'], [[{ name: 1 }], 'draft-state-unreadable'],
    [[''], 'draft-state-unreadable'], [[42], 'draft-state-unreadable'],
    [new Error('unavailable'), 'draft-state-unreadable'],
    [[], null], [['unrelated'], null], [[{ name: 'review-status:draft-scope-change' }], null],
  ])('fresh labels %j yield %s', (labels, kind) => {
    const calls = [];
    const ready = vi.fn(() => calls.push('ready'));
    const clear = vi.fn();
    const result = runReconcilePromoteDraftDispatch({ readComments: () => [],
      root: '/repo', repo: 'plateauapp/plateau-app', checkStaleness: FRESH,
      reconcile: () => ({ dispatch: [entry], refusals: [] }),
      readHeadCheckState: () => { calls.push('checks'); return ALWAYS_GREEN(); },
      readPrLabels: args => {
        expect(args).toEqual({ repoSlug: 'plateauapp/plateau-app', prNumber: 3432 });
        calls.push('labels');
        if (labels instanceof Error) throw labels;
        return labels;
      },
      provider: { ready }, clearAwaitingCi: clear,
    });
    expect(calls.slice(0, 2)).toEqual(['checks', 'labels']);
    if (kind) {
      expect(result.refusals).toEqual([expect.objectContaining({ pr: 3432, kind })]);
      expect(result.dispatched).toEqual([]);
      expect(ready).not.toHaveBeenCalled();
      expect(clear).not.toHaveBeenCalled();
    } else {
      expect(result.refusals).toEqual([]);
      expect(ready).toHaveBeenCalledWith(3432);
      expect(clear).toHaveBeenCalledOnce();
    }
  });

  it('reads labels with explicit repository and throttling', () => {
    const runGh = vi.fn(() => JSON.stringify({ labels: [{ name: 'unrelated' }] }));
    expect(defaultReadPrLabels({ repoSlug: 'plateauapp/plateau-app', prNumber: 3432, runGh }))
      .toEqual([{ name: 'unrelated' }]);
    expect(runGh).toHaveBeenCalledWith(
      ['pr', 'view', '3432', '--repo', 'plateauapp/plateau-app', '--json', 'labels'],
      expect.objectContaining({ throttle: expect.objectContaining({ repo: 'plateauapp/plateau-app' }) }),
    );
  });

  it.each(['bad json', '{}', 'null', '[]', '{"labels":null}', '{"labels":{}}',
    '{"labels":[null]}', '{"labels":[{}]}', '{"labels":[{"name":2}]}'])('rejects malformed envelope %s', raw => {
    expect(() => defaultReadPrLabels({ repoSlug: 'plateauapp/plateau-app', prNumber: 3432, runGh: () => raw })).toThrow();
  });
});

// LIVE INCIDENT 2026-10-03 (PR #3806): a managed daemon clone 2 commits behind origin/main made the stale-main
// guard throw for the WHOLE promote pass, though neither commit touched a file the pass imports. Promotion's only
// write is `gh pr ready` after a fresh per-sha re-check, so lag outside its own import closure must not block it.
describe('isPromoteCodePath — the declared promote code path (#3806 incident)', () => {
  it('real closure: a file the promote pass imports is on the path', () => {
    expect(promoteCodeClosure()?.complete).toBe(true);
    expect(isPromoteCodePath('scripts/operations/promote-draft-pr-dispatch.mjs')).toBe(true);
    expect(isPromoteCodePath('scripts/conveyor/reconcile-core.mjs')).toBe(true);
    expect(isPromoteCodePath('scripts/lib/draft-promote-provider.mjs')).toBe(true);
  });
  it('real closure: the CLI adapter (the two commits behind in the incident) is NOT on the path', () => {
    expect(isPromoteCodePath('scripts/operations/cli-adapter.mjs')).toBe(false);
    expect(isPromoteCodePath('scripts/operations/__tests__/render-outcome-effect-refusal.test.mjs')).toBe(false);
  });
  it('real closure: main CI evidence is on the path without the main-red owner dispatcher', () => {
    expect(promoteCodeClosure()?.complete).toBe(true);
    expect(isPromoteCodePath('scripts/conveyor/main-ci-red-probe.mjs')).toBe(true);
    expect(isPromoteCodePath('scripts/conveyor/main-ci-red-io.mjs')).toBe(false);
  });
  it('an unreadable closure fails closed: every code file counts', () => {
    expect(isPromoteCodePath('scripts/operations/cli-adapter.mjs', { closure: null })).toBe(true);
    expect(isPromoteCodePath('backlog/123-x.md', { closure: null })).toBe(false);
  });
});

describe('runReconcilePromoteDraftDispatch — a draft that is not promoted says why (#3806 incident)', () => {
  it('reports every non-green draft the plan refused, naming its check state; green and withdrawn are not double-reported', () => {
    const result = runReconcilePromoteDraftDispatch({ readComments: () => [],
      root: '/repo',
      reconcile: () => ({
        dispatch: [],
        refusals: [
          { kind: 'draft', prNumber: 7, check: 'pending' },
          { kind: 'draft', prNumber: 8, check: 'unchecked' },
          { kind: 'draft', prNumber: 9, check: 'green' }, // withdrawn: already logged as reconcile-refused
          { kind: 'fix-claimed', prNumber: 10 },
        ],
      }),
      provider: { ready: () => { throw new Error('must not be called'); } },
      checkStaleness: FRESH, readPrLabels: () => [], readHeadCheckState: ALWAYS_GREEN, clearAwaitingCi: NOOP_STATUS,
    });
    expect(result.refusals.map((r) => [r.pr, r.kind])).toEqual([[7, 'draft-not-promoted'], [8, 'draft-not-promoted']]);
    expect(result.refusals[0].why).toMatch(/pending/);
    expect(result.refusals[1].why).toMatch(/unchecked/);
  });
});

describe('runReconcilePromoteDraftDispatch — restore-review-label half (PR #3830)', () => {
  const base = { root: '/repo', checkStaleness: FRESH, clearAwaitingCi: NOOP_STATUS, readHeadCheckState: ALWAYS_GREEN, provider: { ready: () => { throw new Error('no'); } } };
  const plan = { dispatch: [{ kind: 'restore-review-label', prNumber: 3830, label: 'review:pending' }], refusals: [] };
  it('adds review:pending to a still-label-less PR and reports it', () => {
    const calls = [];
    const r = runReconcilePromoteDraftDispatch({ readComments: () => [], ...base, reconcile: () => plan, readPrLabels: () => [], addLabel: (a) => calls.push(a) });
    expect(calls).toEqual([expect.objectContaining({ prNumber: 3830, label: 'review:pending' })]);
    expect(r.dispatched).toEqual([{ pr: 3830, kind: 'restore-review-label', label: 'review:pending' }]);
  });
  it('re-reads labels and refuses when a review/landing label appeared since the plan', () => {
    const r = runReconcilePromoteDraftDispatch({ readComments: () => [], ...base, reconcile: () => plan, readPrLabels: () => [{ name: 'ready-to-merge' }], addLabel: () => { throw new Error('must not write'); } });
    expect(r.dispatched).toEqual([]);
    expect(r.refusals).toEqual([expect.objectContaining({ pr: 3830, kind: 'label-already-set' })]);
  });
  it('a failed write is a refusal, never a throw', () => {
    const r = runReconcilePromoteDraftDispatch({ readComments: () => [], ...base, reconcile: () => plan, readPrLabels: () => [], addLabel: () => { throw new Error('boom'); } });
    expect(r.refusals).toEqual([expect.objectContaining({ kind: 'label-failed' })]);
  });
});

it('yields between complete PR effects and resumes at the cursor with wraparound', () => {
  let time = 10, inEffect = false;
  const touched = [];
  const now = vi.fn(() => { expect(inEffect).toBe(false); return time; });
  const options = { readComments: () => [], root: '/repo', checkStaleness: FRESH, now, deadlineAt: 10,
    reconcile: () => ({ dispatch: [3, 1, 2].map(prNumber => ({ kind: 'promote-draft', prNumber, headRefOid: 'a' })), refusals: [] }),
    readHeadCheckState: () => { inEffect = true; time = 11; return { state: 'green' }; },
    readPrLabels: () => [], provider: { ready: pr => { touched.push(pr); } },
    clearAwaitingCi: () => { expect(inEffect).toBe(true); inEffect = false; },
  };
  const first = runReconcilePromoteDraftDispatch(options);
  expect(first).toMatchObject({ handled: 1, deferred: [2, 3], nextCursor: 2 });
  expect(touched).toEqual([1]);
  // The entry check, then each PR's clock read.
  expect(now).toHaveBeenCalledTimes(3);
  touched.length = 0;
  const second = runReconcilePromoteDraftDispatch({ readComments: () => [], ...options, cursor: first.nextCursor, deadlineAt: 20 });
  expect(touched).toEqual([2, 3, 1]);
  expect(second).toMatchObject({ handled: 3, deferred: [], nextCursor: null });
});

it('past deadline with a cursor skips reconcile, uses deferred=[cursor], and keeps the cursor for next pass', () => {
  const reconcile = vi.fn(() => ({ dispatch: [], refusals: [] }));
  const ready = vi.fn(), readHeadCheckState = vi.fn(), readPrLabels = vi.fn();
  const result = runReconcilePromoteDraftDispatch({ readComments: () => [], root: '/repo', checkStaleness: FRESH,
    now: () => 11, deadlineAt: 10, cursor: 42, reconcile,
    provider: { ready }, readHeadCheckState, readPrLabels,
  });
  expect(result).toMatchObject({ handled: 0, deferred: [42], nextCursor: 42 });
  for (const fn of [reconcile, ready, readHeadCheckState, readPrLabels]) expect(fn).not.toHaveBeenCalled();
});

it('past deadline without a cursor skips reconcile and flags deadlineSkipped', () => {
  const reconcile = vi.fn(() => ({ dispatch: [43, 42].map(prNumber => ({ kind: 'promote-draft', prNumber })), refusals: [] }));
  const ready = vi.fn(), readHeadCheckState = vi.fn(), readPrLabels = vi.fn();
  const result = runReconcilePromoteDraftDispatch({ readComments: () => [], root: '/repo', checkStaleness: FRESH,
    now: () => 11, deadlineAt: 10, reconcile, provider: { ready }, readHeadCheckState, readPrLabels,
  });
  expect(result).toMatchObject({ handled: 0, deferred: [], nextCursor: null, deadlineSkipped: true });
  for (const fn of [reconcile, ready, readHeadCheckState, readPrLabels]) expect(fn).not.toHaveBeenCalled();
});

it('promote-draft: a reconcile that always overruns the budget still handles one entry every pass (no starvation)', () => {
  let time = 0;
  const promoted = [];
  const options = { root: '/repo', checkStaleness: FRESH, now: () => time,
    reconcile: () => { time += 1000; return { dispatch: [5, 6].map(prNumber => ({ kind: 'promote-draft', prNumber, headRefOid: 'a' })), refusals: [] }; },
    readHeadCheckState: () => ({ state: 'green' }), readPrLabels: () => [],
    provider: { ready: pr => { promoted.push(pr); } }, clearAwaitingCi: () => {} };
  let cursor;
  for (let pass = 0; pass < 2; pass += 1) {
    const result = runReconcilePromoteDraftDispatch({ readComments: () => [], ...options, deadlineAt: time + 100, cursor });
    expect(result).toMatchObject({ handled: 1, deferred: [pass === 0 ? 6 : 5], nextCursor: pass === 0 ? 6 : 5 });
    cursor = result.nextCursor ?? undefined;
  }
  expect(promoted).toEqual([5, 6]);
});

it('capability-off refuses promotion while a withdrawn draft remains held', () => {
  const ready = vi.fn();
  const options = { readComments: () => [],
    root: '/repo', resolveProfile: () => ({ capabilities: { review: false } }),
    reconcile: () => ({ dispatch: [{ kind: 'promote-draft', prNumber: 198, headRefOid: 'a'.repeat(40) }], refusals: [] }),
    provider: { ready }, checkStaleness: FRESH, readPrLabels: () => [],
    readHeadCheckState: ALWAYS_GREEN, clearAwaitingCi: NOOP_STATUS,
  };
  expect(runReconcilePromoteDraftDispatch(options).refusals).toEqual([expect.objectContaining({ kind: 'unsupported-repo' })]);
  expect(ready).not.toHaveBeenCalled();
  expect(runReconcilePromoteDraftDispatch({ readComments: () => [], ...options, readPrLabels: () => ['review-status:draft-withdrawn'] }).refusals)
    .toEqual([expect.objectContaining({ kind: 'draft-withdrawn' })]);
  expect(ready).not.toHaveBeenCalled();
});

describe('fresh operator park guard', () => {
  const entry = { kind: 'promote-draft', prNumber: 3432, headRefOid: 'a'.repeat(40) };
  const park = { author: { login: 'web-everything' }, body: '<!-- operator-park -->' };

  it('a park posted after planning stops the dispatcher write', () => {
    let comments = [];
    const ready = vi.fn();
    const readComments = vi.fn(() => comments);
    const result = runReconcilePromoteDraftDispatch({
      root: '/repo', repo: 'plateauapp/plateau-app', checkStaleness: FRESH,
      reconcile: () => ({ dispatch: [entry], refusals: [] }),
      readHeadCheckState: () => { comments = [park]; return ALWAYS_GREEN(); },
      readPrLabels: () => [], readComments, provider: { ready }, clearAwaitingCi: NOOP_STATUS,
    });
    expect(readComments).toHaveBeenCalledWith(3432, { repo: 'plateauapp/plateau-app' });
    expect(result.refusals).toEqual([expect.objectContaining({ kind: 'operator-parked' })]);
    expect(result.dispatched).toEqual([]);
    expect(ready).not.toHaveBeenCalled();
  });

  it.each([undefined, null, {}, 'comments', new Error('unreadable')])(
    'fails closed for fresh comments %j', comments => {
      const ready = vi.fn();
      const result = runReconcilePromoteDraftDispatch({
        root: '/repo', checkStaleness: FRESH,
        reconcile: () => ({ dispatch: [entry], refusals: [] }),
        readHeadCheckState: ALWAYS_GREEN, readPrLabels: () => [],
        readComments: () => { if (comments instanceof Error) throw comments; return comments; },
        provider: { ready }, clearAwaitingCi: NOOP_STATUS,
      });
      expect(result.refusals).toEqual([expect.objectContaining({
        kind: 'draft-state-unreadable', why: expect.stringContaining('retry next tick'),
      })]);
      expect(ready).not.toHaveBeenCalled();
    },
  );
});

describe('fresh review-status:draft-withdrawn label guard', () => {
  const entry = { kind: 'promote-draft', prNumber: 3432, headRefOid: 'a'.repeat(40) };
  const run = (readPrLabels, ready) => runReconcilePromoteDraftDispatch({
    root: '/repo', repo: 'plateauapp/plateau-app', checkStaleness: FRESH,
    reconcile: () => ({ dispatch: [entry], refusals: [] }), readHeadCheckState: ALWAYS_GREEN,
    readComments: () => [], readPrLabels, provider: { ready }, clearAwaitingCi: NOOP_STATUS,
  });
  it.each(['review-status:draft-withdrawn', { name: 'review-status:draft-withdrawn' }])('refuses a fresh parked label %j and promotes only after removal', label => {
    const ready = vi.fn();
    let labels = [label];
    const read = vi.fn(() => labels);
    expect(run(read, ready).refusals).toEqual([expect.objectContaining({ kind: 'draft-withdrawn' })]);
    expect(read).toHaveBeenCalledWith({ repoSlug: 'plateauapp/plateau-app', prNumber: 3432 });
    expect(ready).not.toHaveBeenCalled();
    labels = [];
    expect(run(read, ready).dispatched).toEqual([expect.objectContaining({ kind: 'promote-draft' })]);
    expect(ready).toHaveBeenCalledOnce();
  });
  it('refuses a park comment posted during the label read', () => {
    const ready = vi.fn();
    let comments = [];
    const calls = [];
    const result = runReconcilePromoteDraftDispatch({ root: '/repo', checkStaleness: FRESH,
      reconcile: () => ({ dispatch: [entry], refusals: [] }), readHeadCheckState: ALWAYS_GREEN,
      readComments: () => { calls.push('comments'); return comments; },
      readPrLabels: () => {
        calls.push('labels');
        comments = [{ author: { login: 'web-everything' }, body: '<!-- operator-park -->' }];
        return [];
      },
      provider: { ready }, clearAwaitingCi: NOOP_STATUS,
    });
    expect(result.refusals).toEqual([expect.objectContaining({ kind: 'operator-parked' })]);
    expect(calls).toEqual(['labels', 'comments']);
    expect(ready).not.toHaveBeenCalled();
  });
  it.each([undefined, null, {}, [null], new Error('label read failed')])('unreadable labels fail closed: %j', labels => {
    const ready = vi.fn();
    const result = run(() => { if (labels instanceof Error) throw labels; return labels; }, ready);
    expect(result.refusals).toEqual([expect.objectContaining({ kind: 'draft-state-unreadable' })]);
    expect(ready).not.toHaveBeenCalled();
  });
});

import { runReconcileFixDispatch } from '../../conveyor/reconcile-fix-dispatch.mjs';
// D2: the real mechanical executor, with hermetic IO and writer stdout.
import { buildOperatorAnswer, NO_CODE_REARM_RECEIPT, readNoCodeRedTeamStatus } from '../../conveyor/stand-down-answer-core.mjs';
import { buildStandDownComment } from '../../conveyor/stand-down.mjs';
import { planReconcile } from '../../conveyor/reconcile-core.mjs';
import { readCompletePrComments } from '../../conveyor/pr-comments-complete.mjs';
import { runReviewLabelCli } from '../../review-set-label.mjs';
import { formatPromoteActionLine, runPromoteDraftDispatchAllRepos } from '../../../skills-src/conveyor/reconcile-fix-dispatch-daemon.mjs';

describe('operator no-code rearm executor', () => {
  let lockRoot;
  beforeEach(() => { lockRoot = mkdtempSync(join(tmpdir(), 'no-code-executor-')); });
  afterEach(() => rmSync(lockRoot, { recursive: true, force: true }));
  const head = 'a'.repeat(40);
  const c = (id, body) => ({ id, body, author: { login: 'chalbert' } });
  const begin = c('begin', `🔒 conveyor fix-begin — fix claim held

**Branch:** \`lane/x\` at \`${head}\``);
  const verdict = c('verdict', `🔁 review — changes requested

Fix defect`);
  const stop = c('stop', buildStandDownComment({ reason: 'needs-judgment', detail: 'Code owed?', head }));
  const answer = c('answer', buildOperatorAnswer({ standDownId: 'stop', actor: 'chalbert', reason: 'No code owed', channel: 'chat', disposition: 'rearm-review', noCodeOwed: true }));
  const thread = () => [verdict, begin, stop, answer];
  const entry = { kind: 'rearm-no-code', prNumber: 42, expectHead: head, answerId: 'answer' };
  const json = labels => JSON.stringify({ ok: true, labelsObserved: true, labels });
  function setup(over = {}) {
    const posted = [];
    const postComment = vi.fn(({ comment }) => posted.push(c('receipt', comment))), rearm = vi.fn(() => ({ status: 0, stdout: json(['review:pending']) }));
    const options = { root: lockRoot, now: () => 1000, checkStaleness: FRESH, provider: { ready: vi.fn() }, reconcile: () => ({ dispatch: [entry], refusals: [] }), readRedTeamStatus: () => ({ unreadable: true }), readPrLabels: () => ['review:changes'], readThread: () => [...thread(), ...posted], readClaim: () => null, postComment, rearm,
      // Legacy fixtures do not configure label effects. Refuse them locally rather than calling real gh.
      removeLabel: vi.fn(() => { throw Error('label removal requires an explicit fixture'); }),
      addLabel: vi.fn(() => { throw Error('label restore requires an explicit fixture'); }),
      acquireRearmLock: args => acquireNoCodeRearmLock({ ...args, root: lockRoot }, {
        stamp: () => ({ runnerStart: 'test-process-birth' }), identity: () => ({ alive: true }),
      }), ...over };
    return { options, postComment, rearm, run: () => runReconcilePromoteDraftDispatch(options) };
  }

  describe('content-bound release executor (STANDDOWN-RERECORD-RELEASE.S2)', () => {
    const policy = usePolicyFixture('2026-12-05T17:00:00Z');
    afterEach(() => vi.restoreAllMocks());
    const date = '2026-11-25T18:54:00Z', at = '2026-11-25T18:55:00Z';
    const releaseThread = () => {
      const cs = [verdict, begin, { ...c('L', buildStandDownComment({ reason: 'needs-judgment' })), createdAt: at },
        stop, c('answer', buildOperatorAnswer({ standDownId: 'stop', actor: 'chalbert', reason: 'No code owed',
          channel: 'chat', disposition: 'rearm-review', noCodeOwed: true, head }))];
      return [...cs, c('R', releaseCore.buildStandDownRelease({ answerId: 'answer',
        answerDigest: createHash('sha256').update(cs.at(-1).body).digest('hex'), standDownId: 'stop',
        releases: [{ id: 'L', digest: releaseCore.releaseSpanDigest(cs, 2, 3) }], head,
        reason: 'R1012: same question re-recorded', actor: 'chalbert', channel: 'chat' }))];
    };
    const executor = (cs = releaseThread(), over = {}) => {
      const unlock = vi.fn(), posted = [];
      const readHeadDate = vi.fn(() => date);
      const postComment = vi.fn(({ comment }) => posted.push(c('receipt', comment)));
      const s = setup({ readThread: () => [...cs, ...posted], postComment, readHeadDate,
        acquireRearmLock: () => unlock, ...over });
      return { ...s, postComment, readHeadDate, unlock };
    };
    const planner = (cs, holdsAcrossHeads, evidence) => planReconcile({ repo: 'we', agents: [], now: Date.parse('2026-12-05T17:00:00Z'),
      prs: [{ number: 42, state: 'OPEN', headRefName: 'lane/fixture', headRefOid: head, labels: ['review:changes'],
        mergeStateStatus: 'CLEAN', statusCheckRollup: [{ name: 'test', conclusion: 'SUCCESS', status: 'COMPLETED' }],
        files: [{ path: 'scripts/fixture.mjs' }], comments: cs, ...evidence }],
      ciHealBudget: { cap: 3, capSource: 'fixture', resetOnFixHead: true, resetSource: 'fixture' },
      ciHealBudgetRestore: false, verdictSettings: {}, codeqlOwnBudget: false, reviewLabelHeal: 'off',
      standDownHoldsAcrossHeads: { value: holdsAcrossHeads, source: 'fixture' }, shadowDeps: { mode: 'off' },
      requiredChecks: ['test'], reviewTiming: { startAfter: 'ci-green' } });
    it('executor re-check refuses a rearm when the release no longer holds', () => {
      const legacy = { ...c('L', buildStandDownComment({ reason: 'needs-judgment' })), createdAt: '2026-11-25T18:55:00Z' };
      const boundAnswer = c('answer', buildOperatorAnswer({ standDownId: 'stop', actor: 'chalbert', reason: 'No code owed',
        channel: 'chat', disposition: 'rearm-review', noCodeOwed: true, head }));
      const cs = [verdict, begin, legacy, stop, boundAnswer];
      const release = { answerId: 'answer', answerDigest: createHash('sha256').update(boundAnswer.body).digest('hex'),
        standDownId: 'stop', releases: [{ id: 'L', digest: '0'.repeat(64) }], head,
        reason: 'R1012: same question re-recorded', actor: 'chalbert', channel: 'chat' };
      cs.push(c('R', `<!-- conveyor-stand-down-release:v1 -->\n## Operator release — re-recorded stand-down\n\nRelayed on the operator's explicit instruction: @chalbert, via chat.\nReleases earlier unbound stand-down(s) \`L\` re-recorded by \`stop\`, under operator answer \`answer\` (no code owed, head \`${head}\`). This does not clear review gates.\n\n> ${release.reason}\n\n<!-- conveyor-stand-down-release-record:${Buffer.from(JSON.stringify(release)).toString('base64')} -->`));
      const unlock = vi.fn();
      const s = setup({ readThread: () => cs, acquireRearmLock: () => unlock,
        readHeadDate: vi.fn(() => '2026-11-25T18:54:00Z') });
      expect(s.run().refusals).toContainEqual(expect.objectContaining({ kind: 'rearm-no-code-stood-down', why: expect.stringContaining('L') }));
      expect(s.postComment).not.toHaveBeenCalled(); expect(s.rearm).not.toHaveBeenCalled();
      expect(unlock).toHaveBeenCalledTimes(1);
    });
    it('EX2: a valid release posts one receipt and rearms once inside the lock', () => {
      const s = executor(); expect(s.run().dispatched).toEqual([{ pr: 42, kind: 'rearm-no-code' }]);
      expect(s.postComment).toHaveBeenCalledTimes(1); expect(s.rearm).toHaveBeenCalledTimes(1);
      expect(s.readHeadDate).toHaveBeenCalledTimes(1); expect(s.unlock).toHaveBeenCalledTimes(1);
    });
    it.each(['throws', 'missing', 'malformed'])('EX3: %s head-date evidence refuses before a receipt', kind => {
      const s = executor(undefined, { readHeadDate: () => { if (kind === 'throws') throw Error('head-date timed out'); return kind === 'missing' ? null : 'garbage'; } });
      const result = s.run();
      expect(result.refusals).toContainEqual(expect.objectContaining({ kind: kind === 'throws' ? 'rearm-no-code-unreadable' : 'rearm-no-code-stood-down' }));
      expect(s.postComment).not.toHaveBeenCalled(); expect(s.rearm).not.toHaveBeenCalled(); expect(s.unlock).toHaveBeenCalledTimes(1);
    });
    it('EX4: without an unbound hold the head date is never read', () => {
      const s = executor(thread()); expect(s.run().dispatched).toHaveLength(1); expect(s.readHeadDate).not.toHaveBeenCalled();
    });
    it('EX5: a head-bound unanswered stand-down before A refuses without reading a date', () => {
      const cs = thread(); cs.splice(2, 0, c('earlier', buildStandDownComment({ reason: 'needs-judgment', head })));
      const s = executor(cs);
      expect(s.run().refusals).toContainEqual(expect.objectContaining({ kind: 'rearm-no-code-stood-down', why: expect.stringContaining('earlier') }));
      expect(s.postComment).not.toHaveBeenCalled(); expect(s.rearm).not.toHaveBeenCalled(); expect(s.readHeadDate).not.toHaveBeenCalled();
    });
    it.each(['ok', 'throws', 'sha mismatch', 'date missing', 'head moves'])('EX7: default date adapter uses only injected transport (%s)', kind => {
      const realGh = vi.spyOn(ghThrottle, 'runGhSync').mockImplementation(() => { throw Error('real gh forbidden'); });
      const runGh = vi.fn((args, opts) => {
        expect(opts.timeout).toBe(60000); expect(opts.maxBuffer).toBe(1048576);
        if (kind === 'throws') throw Error('timeout');
        if (args[0] === 'pr') return JSON.stringify({ headRefOid: kind === 'head moves' ? 'b'.repeat(40) : head });
        return JSON.stringify({ sha: kind === 'sha mismatch' ? 'b'.repeat(40) : head, committer: kind === 'date missing' ? {} : { date } });
      });
      const read = () => promoteDispatch.defaultReadHeadDate({ repoSlug: 'web-everything/web-everything', prNumber: 42, headRefOid: head, runGh });
      if (kind === 'ok') expect(read()).toBe(new Date(date).toISOString()); else expect(read).toThrow();
      expect(realGh).not.toHaveBeenCalled(); expect(runGh.mock.calls.length).toBeLessThanOrEqual(2);
    });
    it.each([[false, 'headChangedAt'], [true, 'headChangedAt'], [false, 'commits'], [true, 'commits']])(
      'PAR1-PAR4: planner/executor agree with holdsAcrossHeads=%s and %s evidence', (holdsAcrossHeads, shape) => {
        vi.spyOn(standDownCore, 'resolveStandDownHoldsAcrossHeads').mockReturnValue({ value: holdsAcrossHeads, source: 'fixture' });
        const cs = releaseThread(), evidence = shape === 'commits' ? { commits: [{ oid: head, committedDate: date }] } : { headChangedAt: date };
        expect(countUnresolved(cs, standDownCore.standDownHeadChangeAt({ headRefOid: head, ...evidence }), holdsAcrossHeads)).toBe(0);
        const result = planner(cs, holdsAcrossHeads, evidence);
        expect(result.refusals.some(r => r.kind === 'stood-down')).toBe(false);
        expect(result.dispatch).toContainEqual(expect.objectContaining({ kind: 'rearm-no-code' }));
        const s = executor(cs); expect(s.run().dispatched).toHaveLength(1);
        expect(s.readHeadDate).toHaveBeenCalledTimes(1); expect(s.postComment).toHaveBeenCalledTimes(1); expect(s.rearm).toHaveBeenCalledTimes(1);
      });
    const countUnresolved = (cs, headChangedAt, holds) => reconcileCore.countUnresolvedStandDowns(cs,
      { headRefOid: head, headChangedAt, lapseOnNewHead: holds ? 'off' : 'on' });
    it.each([false, true])('PAR5: later head date never authorizes a release; automatic lapse follows setting %s', holdsAcrossHeads => {
      vi.spyOn(standDownCore, 'resolveStandDownHoldsAcrossHeads').mockReturnValue({ value: holdsAcrossHeads, source: 'fixture' });
      const cs = releaseThread(), later = '2026-11-25T18:56:00Z';
      expect(releaseCore.isLegacyStandDownReleased(cs, 2, { headRefOid: head, headChangedAt: later })).toBe(false);
      expect(countUnresolved(cs, later, holdsAcrossHeads)).toBe(holdsAcrossHeads ? 1 : 0);
      const result = planner(cs, holdsAcrossHeads, { headChangedAt: later });
      expect(result.refusals.some(r => r.kind === 'stood-down')).toBe(holdsAcrossHeads);
      const s = executor(cs, { readHeadDate: vi.fn(() => later) }), executed = s.run();
      if (holdsAcrossHeads) {
        expect(executed.refusals).toContainEqual(expect.objectContaining({ kind: 'rearm-no-code-stood-down' }));
        expect(s.postComment).not.toHaveBeenCalled(); expect(s.rearm).not.toHaveBeenCalled();
      } else { expect(executed.dispatched).toHaveLength(1); expect(s.postComment).toHaveBeenCalledTimes(1); expect(s.rearm).toHaveBeenCalledTimes(1); }
    });
    it('RACE1: an edit after the check permits this writer; the next planner tick holds again', () => {
      const cs = releaseThread(), posted = [], s = executor(cs, {
        postComment: vi.fn(({ comment }) => { cs[2].body += '\nchanged after check'; posted.push(c('receipt', comment)); }),
        readThread: () => [...cs, ...posted],
      });
      expect(s.run().dispatched).toHaveLength(1); expect(s.rearm).toHaveBeenCalledTimes(1);
      expect(planner([...cs, ...posted], false, { headChangedAt: date }).refusals).toContainEqual(expect.objectContaining({ kind: 'stood-down' }));
    });
    it('EX8: actual writer transitions a release-bearing thread once across two executor ticks', async () => {
      // The sole permitted subprocess is the real writer using actualWriterFixture's private gh and HOME.
      const realCp = await vi.importActual('node:child_process');
      const spawn = (exe, args, opts) => {
        expect(exe).toBe(process.execPath); expect(args[0]).toMatch(/\/scripts\/conveyor\/rearm-review\.mjs$/);
        expect(opts.env.HOME).toBe(lockRoot);
        return realCp.spawnSync(exe, args, { ...opts, cwd: policy.root });
      };
      const parentRoot = lockRoot;
      lockRoot = policy.root;
      try {
        const { read, writer, postComment } = actualWriterFixture(releaseThread(), { spawn });
        const s = setup({ readThread: () => read().comments, readPrLabels: () => read().labels, readHeadDate: () => date,
          acquireRearmLock: () => () => {}, postComment, rearm: writer,
          reconcile: () => planner(read().comments, false, { headChangedAt: date, labels: read().labels }) });
        expect(s.run()).toMatchObject({ dispatched: [{ pr: 42, kind: 'rearm-no-code' }], refusals: [] });
        expect(read().labels).toEqual(['review:pending']); const after = read();
        expect(s.run().dispatched).toEqual([]); expect(read()).toEqual(after);
        expect(after.writes).toEqual(['receipt', 'labels', 'comment']);
        expect(writer).toHaveBeenCalledTimes(1); expect(postComment).toHaveBeenCalledTimes(1);
      } finally { lockRoot = parentRoot; }
    }, 120000);
  });

  describe('pre-verdict pending executor admission', () => {
    usePolicyFixture('2026-12-02T17:00:00Z');
    const labels = ['review:changes', 'review:human', 'review-round:1', 'review-status:stood-down',
      'status:answered-waiting-fixer', 'red-team:pending'];
    const pending = (over = {}) => setup({ acquireRearmLock: () => () => {}, readPrLabels: () => labels, readRedTeamStatus: vi.fn(() => null), ...over });
    const refused = (s, why) => {
      expect(s.run().refusals).toContainEqual({ pr: 42, kind: 'rearm-no-code-stale', why });
      expect(s.postComment).not.toHaveBeenCalled(); expect(s.rearm).not.toHaveBeenCalled();
    };
    it('pending-only rearm-no-code posts receipt and spawns rearm', () => {
      const s = pending();
      expect(s.run().dispatched).toContainEqual({ pr: 42, kind: 'rearm-no-code' });
      expect(s.postComment).toHaveBeenCalledTimes(1);
      expect(s.postComment).toHaveBeenCalledWith({ repoSlug: 'web-everything/web-everything',
        prNumber: 42, comment: NO_CODE_REARM_RECEIPT('answer', head) });
      expect(s.rearm).toHaveBeenCalledTimes(1);
      expect(s.rearm).toHaveBeenCalledWith({ repoSlug: 'web-everything/web-everything',
        prNumber: 42, expectHead: head, answerId: 'answer' });
      expect(s.options.readRedTeamStatus).toHaveBeenCalledTimes(2);
      expect(s.options.readRedTeamStatus).toHaveBeenNthCalledWith(1, { repo: 'web-everything/web-everything', pr: 42, head });
    });
    it.each(['review:accepted', 'advisory:accepted', 'ready-to-merge', 'red-team:clear'])(
      'pending blocks when accepted: %s', label => refused(pending({ readPrLabels: () => [...labels, label] }), 'red-team hold stands'));
    it.each([
      [{ status: 'queued' }, 'red-team pass in flight'], [{ status: 'running' }, 'red-team pass in flight'],
      [{ status: 'finished', result: 'ran' }, 'red-team pass in flight'], [{ unreadable: true }, 'red-team status unreadable'],
      [undefined, 'red-team status unreadable'],
    ])('pending blocks on stored status %j', (status, why) => refused(pending({ readRedTeamStatus: () => status }), why));
    it('throwing status port refuses before receipt', () => {
      refused(pending({ readRedTeamStatus: () => { throw Error('store failed'); } }), 'red-team status unreadable');
    });
    it.each([false, true].flatMap(pending => [false, true].map(accepted => ({ pending, accepted }))))(
      'red-team:blocked always refuses: %j', ({ pending: hasPending, accepted }) => {
        const readRedTeamStatus = vi.fn(() => null);
        refused(pending({ readRedTeamStatus, readPrLabels: () => ['review:changes', 'red-team:blocked',
          ...(hasPending ? ['red-team:pending'] : []), ...(accepted ? ['review:accepted'] : [])] }), 'red-team hold stands');
        expect(readRedTeamStatus).not.toHaveBeenCalled();
      });
    it.each([
      ['non-string body', () => [...thread(), c('bad', null)]],
      ['null comment', () => [...thread(), null]],
    ])('fail closed before receipt: %s', (_, readThread) => {
      refused(pending({ readThread }), 'red-team evidence unreadable');
    });
    it.each([
      ['queued status', () => ({ status: 'queued' }), labels, 'red-team pass in flight'],
      ['unreadable status', () => undefined, labels, 'red-team status unreadable'],
      ['throwing status', () => { throw Error('read failed'); }, labels, 'red-team status unreadable'],
      ['accepted label', () => null, [...labels, 'review:accepted'], 'red-team hold stands'],
      ['blocked label', () => null, [...labels, 'red-team:blocked'], 'red-team hold stands'],
      ['pending removed with accept', () => null, ['review:changes', 'review:accepted'], 'red-team hold stands'],
    ])('post-receipt re-check refuses %s', (_, secondStatus, secondLabels, why) => {
      const readRedTeamStatus = vi.fn().mockReturnValueOnce(null).mockImplementation(secondStatus);
      const readPrLabels = vi.fn().mockReturnValueOnce(labels).mockReturnValue(secondLabels);
      const s = pending({ readRedTeamStatus, readPrLabels });
      expect(s.run().refusals).toContainEqual({ pr: 42, kind: 'rearm-no-code-stale', why: `after receipt: ${why}` });
      expect(s.postComment).toHaveBeenCalledTimes(1); expect(s.rearm).not.toHaveBeenCalled();
      expect(readPrLabels).toHaveBeenNthCalledWith(2, { repoSlug: 'web-everything/web-everything', prNumber: 42, expectHead: head });
    });
    it('label re-check throw refuses and releases the same exclusion', () => {
      const readPrLabels = vi.fn().mockReturnValueOnce(labels).mockImplementation(() => { throw Error('labels failed'); });
      const release = vi.fn();
      const s = pending({ readPrLabels, acquireRearmLock: () => release });
      expect(s.run().refusals).toContainEqual({ pr: 42, kind: 'rearm-no-code-stale', why: 'after receipt: labels failed' });
      expect(s.postComment).toHaveBeenCalledTimes(1); expect(s.rearm).not.toHaveBeenCalled(); expect(release).toHaveBeenCalledTimes(1);
    });
    it('post-receipt thread marker blocks before the child inside the same lock', () => {
      let locked = false;
      const posted = [];
      const s = pending({ acquireRearmLock: () => { locked = true; return () => { locked = false; }; },
        readRedTeamStatus: () => { expect(locked).toBe(true); return null; },
        readThread: () => [...thread(), ...posted],
        postComment: vi.fn(({ comment }) => {
          expect(locked).toBe(true);
          posted.push(c('receipt', comment), c('result', `<!-- we:red-team-advisory pr=42 rev=${head} -->`));
        }) });
      expect(s.run().refusals).toContainEqual({ pr: 42, kind: 'rearm-no-code-stale', why: 'after receipt: red-team hold stands' });
      expect(s.options.postComment).toHaveBeenCalledTimes(1); expect(s.rearm).not.toHaveBeenCalled(); expect(locked).toBe(false);
    });
    it('pending-free entry never reads red-team status or re-reads labels', () => {
      const readRedTeamStatus = vi.fn(() => { throw Error('unexpected status read'); });
      const readPrLabels = vi.fn(() => ['review:changes']);
      const s = setup({ acquireRearmLock: () => () => {}, readRedTeamStatus, readPrLabels });
      expect(s.run().dispatched).toContainEqual({ pr: 42, kind: 'rearm-no-code' });
      expect(readRedTeamStatus).not.toHaveBeenCalled(); expect(readPrLabels).toHaveBeenCalledTimes(1);
    });
    it.each([false, true])('replays supplied #7672 facts with a populated store (queued after receipt: %s)', queued => {
      const capturedHead = '566c9206bd687a4b263031baf0c78b85727539c3';
      const capturedEntry = { ...entry, prNumber: 7672, expectHead: capturedHead };
      const posted = [];
      const capturedThread = thread().map(comment => ({ ...comment, body: comment.body.replaceAll(head, capturedHead) }));
      const env = { WE_SHARED_RUNS_DIR: lockRoot + '/runs' };
      const listDir = vi.fn(() => Array.from({ length: 5835 }, (_, i) => `other-head-${i}.json`));
      const read = vi.fn(() => { throw Error('no matching file should be read'); });
      let reads = 0;
      const s = pending({ reconcile: () => ({ dispatch: [capturedEntry], refusals: [] }),
        readThread: () => [...capturedThread, ...posted],
        postComment: vi.fn(({ comment }) => posted.push(c('receipt', comment))),
        readRedTeamStatus: identity => ++reads === 2 && queued ? { status: 'queued' }
          : readNoCodeRedTeamStatus({ ...identity, env, listDir, read }) });
      const result = s.run();
      expect(posted).toEqual([c('receipt', NO_CODE_REARM_RECEIPT('answer', capturedHead))]);
      expect(read).not.toHaveBeenCalled();
      if (queued) {
        expect(result.refusals).toContainEqual({ pr: 7672, kind: 'rearm-no-code-stale', why: 'after receipt: red-team pass in flight' });
        expect(s.rearm).not.toHaveBeenCalled();
      } else {
        expect(result.dispatched).toContainEqual({ pr: 7672, kind: 'rearm-no-code' });
        expect(s.rearm).toHaveBeenCalledTimes(1);
      expect(s.rearm).toHaveBeenCalledWith({ repoSlug: 'web-everything/web-everything', prNumber: 7672,
          expectHead: capturedHead, answerId: 'answer' });
        expect(listDir).toHaveBeenCalledTimes(2);
      }
    });
  });
  it('overlapping executors consume one answer only once', () => {
    const posted = [];
    let overlap, contender;
    const postComment = vi.fn(({ comment }) => posted.push(c(`receipt-${posted.length}`, comment)));
    const rearm = vi.fn(() => ({ status: 0, stdout: json(['review:pending']) }));
    const first = setup({ readThread: () => [...thread(), ...posted], postComment, rearm,
      readClaim: () => { overlap = contender.run(); return null; } });
    contender = setup({ ...first.options, readClaim: () => null });
    const result = first.run();
    expect(result.dispatched).toEqual([{ pr: 42, kind: 'rearm-no-code' }]);
    expect(overlap.dispatched).toEqual([]);
    expect(postComment).toHaveBeenCalledTimes(1);
    expect(rearm).toHaveBeenCalledTimes(1);
  });
  it('rechecks admission inside exclusion and releases the lock on a stale plan', () => {
    const comments = thread();
    const s = setup({ readThread: () => comments });
    const acquire = s.options.acquireRearmLock;
    s.options.acquireRearmLock = args => {
      const release = acquire(args);
      comments.push(c('receipt-by-predecessor', NO_CODE_REARM_RECEIPT('answer', head)));
      return release;
    };
    expect(s.run().refusals).toContainEqual(expect.objectContaining({ kind: 'rearm-no-code-stale' }));
    expect(s.postComment).not.toHaveBeenCalled();
    expect(s.rearm).not.toHaveBeenCalled();
    const release = acquire({ repoSlug: 'web-everything/web-everything', prNumber: 42 });
    release();
  });
  it('unreadable lock ownership refuses before reading evidence or writing', () => {
    const s = setup({ acquireRearmLock: () => { throw Error('operator must inspect lock ownership'); }, readThread: vi.fn() });
    expect(s.run().refusals).toContainEqual(expect.objectContaining({ kind: 'rearm-no-code-lock-unavailable' }));
    expect(s.options.readThread).not.toHaveBeenCalled();
    expect(s.postComment).not.toHaveBeenCalled();
    expect(s.rearm).not.toHaveBeenCalled();
  });
  it.each(['thread-read', 'claim-read', 'receipt-post', 'writer'])('releases exclusion after %s fails', stage => {
    const fail = () => { throw Error('fixture failure'); };
    const s = setup({ ...(stage === 'thread-read' ? { readThread: fail } : {}),
      ...(stage === 'claim-read' ? { readClaim: fail } : {}),
      ...(stage === 'receipt-post' ? { postComment: fail } : {}),
      ...(stage === 'writer' ? { rearm: fail } : {}) });
    expect(s.run().dispatched).toEqual([]);
    const release = s.options.acquireRearmLock({ repoSlug: 'web-everything/web-everything', prNumber: 42 });
    release();
  });
  function actualWriterFixture(comments = thread(), { spawn = spawnSync } = {}) {
    const stateFile = join(lockRoot, 'state.json');
    const ghPath = join(lockRoot, 'gh');
    writeFileSync(stateFile, JSON.stringify({ state: 'OPEN', headRefOid: head, labels: ['review:changes'], comments, writes: [] }));
    writeFileSync(ghPath, [
      `#!${process.execPath}`,
      "const fs = require('node:fs');",
      "const a = process.argv.slice(2), p = process.env.REARM_TEST_STATE, s = JSON.parse(fs.readFileSync(p, 'utf8'));",
      "const save = () => fs.writeFileSync(p, JSON.stringify(s));",
      "if (a[0] === 'pr' && a[1] === 'view') console.log(JSON.stringify(s));",
      "else if (a[0] === 'api' && a[1].includes('/comments')) console.log(JSON.stringify([s.comments]));",
      "else if (a[0] === 'pr' && a[1] === 'edit') { s.labels = s.labels.filter(l => !a.some((v,i) => v === '--remove-label' && a[i+1] === l)); const i = a.indexOf('--add-label'); if (i >= 0) s.labels.push(a[i+1]); s.writes.push('labels'); save(); }",
      "else if (a[0] === 'pr' && a[1] === 'comment') { const file = a[a.indexOf('--body-file')+1]; const body = fs.readFileSync(file === '-' ? 0 : file, 'utf8'); s.comments.push({ id: 'writer-comment', body, author: { login: 'web-everything' } }); s.writes.push('comment'); save(); }",
      "else { console.error('unexpected hermetic gh call', a); process.exit(1); }",
    ].join('\n'));
    chmodSync(ghPath, 0o755);
    const read = () => JSON.parse(readFileSync(stateFile, 'utf8'));
    const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(WE_|GH_|GITHUB_|LANE_POOL_ROOT$)/.test(k)));
    const writer = vi.fn(args => defaultNoCodeRearm({ ...args, spawn: (exe, argv, opts) => spawn(exe, argv, { ...opts,
      env: { ...cleanEnv, PATH: `${lockRoot}:${process.env.PATH}`, HOME: lockRoot, WE_COORDINATION_ROOT: lockRoot,
        WE_GH_THROTTLE_LOCK_ROOT: join(lockRoot, 'throttle'), REARM_TEST_STATE: stateFile },
    }) }));
    const postComment = vi.fn(({ comment }) => { const s = read(); s.comments.push(c('receipt', comment)); s.writes.push('receipt'); writeFileSync(stateFile, JSON.stringify(s)); });
    return { read, writer, postComment, write: state => writeFileSync(stateFile, JSON.stringify(state)) };
  }
  it('actual rearm-review writer transitions labels once across two executor ticks', () => {
    const { read, writer, postComment } = actualWriterFixture();
    const planned = [];
    const reconcile = () => {
      const result = planReconcile({ agents: [], requiredChecks: ['gate'], prs: [{ ...read(), number: 42,
        headRefName: 'lane/test', mergeStateStatus: 'CLEAN',
        statusCheckRollup: [{ name: 'gate', status: 'completed', conclusion: 'success' }],
      }] });
      planned.push(...result.dispatch.map(row => row.kind));
      return result;
    };
    const s = setup({ reconcile, readThread: () => read().comments, readPrLabels: () => read().labels, postComment, rearm: writer });
    const first = s.run();
    expect(first.refusals).toEqual([]);
    expect(first.dispatched).toEqual([{ pr: 42, kind: 'rearm-no-code' }]);
    expect(read().labels).toEqual(['review:pending']);
    const after = read();
    expect(s.run().dispatched).toEqual([]);
    expect(read()).toEqual(after);
    expect(after.writes).toEqual(['receipt', 'labels', 'comment']);
    expect(planned.filter(kind => kind === 'fix')).toEqual([]);
    expect(planned.filter(kind => kind === 'rearm-no-code')).toEqual(['rearm-no-code']);
    expect(writer).toHaveBeenCalledTimes(1);
    expect(postComment).toHaveBeenCalledTimes(1);
  }, 120000);
  it.each([false, true])('receipted replacement preserves consumed writer budgets: noCodeOwed=%s', noCodeOwed => {
    const ordinary = (id, standDownId) => c(id, buildOperatorAnswer({ standDownId, actor: 'chalbert',
      reason: 'Allow one retry', channel: 'chat', disposition: 'rearm-review' }));
    const exhausted = [verdict, begin, { ...stop, id: 'waiver-stop-1' }, ordinary('waiver-1', 'waiver-stop-1'),
      { ...begin, id: 'begin-2' }, { ...stop, id: 'waiver-stop-2' }, ordinary('waiver-2', 'waiver-stop-2'),
      { ...begin, id: 'begin-3' }, stop, answer, c('original-receipt', NO_CODE_REARM_RECEIPT('answer', head))];
    const replacement = c('replacement', buildOperatorAnswer({ standDownId: 'stop', actor: 'chalbert',
      reason: 'Inspected failed handoff', channel: 'chat', disposition: 'rearm-review', noCodeOwed: true, supersedes: 'answer' }));
    const { read, write, writer, postComment } = actualWriterFixture([...exhausted, replacement]);
    const s = setup({ reconcile: () => ({ dispatch: [{ ...entry, answerId: 'replacement' }], refusals: [] }),
      readThread: () => read().comments, readPrLabels: () => read().labels, rearm: writer,
      postComment: args => {
        postComment(args);
        // A new empty round arrives after admission. The replacement must not reset either
        // of the two spent waivers or the single spent no-code cap override in the writer.
        const state = read();
        state.comments.push({ ...begin, id: 'begin-4' }, { ...stop, id: 'stop-4' },
          c('over-budget', buildOperatorAnswer({ standDownId: 'stop-4', actor: 'chalbert',
            reason: 'Retry again', channel: 'chat', disposition: 'rearm-review', noCodeOwed })));
        write(state);
      },
    });
    const first = s.run();
    expect(first.dispatched).toEqual([]);
    expect(first.refusals).toContainEqual(expect.objectContaining({ kind: 'rearm-no-code-unconfirmed' }));
    expect(writer).toHaveBeenCalledTimes(1);
    expect(writer.mock.results[0].value.status).toBe(1);
    expect(writer.mock.results[0].value.stdout).toContain('no change made');
    expect(read().labels).toEqual(['review:changes']);
    expect(read().writes.filter(kind => kind === 'labels')).toEqual([]);
    const after = read();
    expect(s.run().dispatched).toEqual([]);
    expect(read()).toEqual(after);
    expect(writer).toHaveBeenCalledTimes(1);
    expect(postComment).toHaveBeenCalledTimes(1);
  }, 120000);
  it.each(['red-team:blocked', 'red-team:pending', 'changes verdict', 'stand-down'])(
    'post-receipt %s permits exactly one extra review through the actual writer', lateEvidence => {
      const { read, write, writer, postComment } = actualWriterFixture();
      const s = setup({ readThread: () => read().comments, readPrLabels: () => read().labels, rearm: writer,
        postComment: args => {
          postComment(args);
          const state = read();
          if (lateEvidence.startsWith('red-team:')) state.labels.push(lateEvidence);
          else state.comments.push({ ...(lateEvidence === 'changes verdict' ? verdict : stop), id: 'late-evidence' });
          write(state);
        },
      });
      // Pin the disclosed admission-to-writer window; the receipt still bounds the attempt.
      expect(s.run().dispatched).toEqual([{ pr: 42, kind: 'rearm-no-code' }]);
      expect(read().labels).toContain('review:pending');
      expect(read().labels).not.toContain('review:changes');
      expect(read().labels).not.toContain('review:accepted');
      const after = read();
      expect(s.run().dispatched).toEqual([]);
      expect(read()).toEqual(after);
      expect(after.writes).toEqual(['receipt', 'labels', 'comment']);
      expect(writer).toHaveBeenCalledTimes(1);
      expect(postComment).toHaveBeenCalledTimes(1);
    }, 120000);
  it.each(['live', 'unreadable'])('fresh %s fix claim refuses with zero writes', mode => {
    const readClaim = vi.fn(() => { if (mode === 'unreadable') throw Error('store unreadable'); return { meta: { who: 'fixer' } }; });
    const s = setup({ readClaim });
    const result = s.run();
    expect(result.refusals).toContainEqual(expect.objectContaining({ kind: mode === 'live' ? 'rearm-no-code-claimed' : 'rearm-no-code-unreadable' }));
    expect(readClaim).toHaveBeenCalledWith({ repo: 'we', pr: 42 });
    expect(s.postComment).not.toHaveBeenCalled();
    expect(s.rearm).not.toHaveBeenCalled();
  });
  it.each(['fix', 'ci-heal'])('a dispatched %s claim refuses with zero writes', kind => {
    if (!process.env.TMPDIR) throw Error('This fixture requires the task TMPDIR');
    const root = mkdtempSync(join(process.env.TMPDIR, 'rearm-claims-'));
    const previousRoot = process.env.WE_COORDINATION_ROOT;
    process.env.WE_COORDINATION_ROOT = root;
    try {
      const dir = lockDirFor(fixDispatchClaimRoot(), fixDispatchResource({ repo: 'we', pr: 42, kind }));
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'lock.json'), JSON.stringify({
        owner: 'dispatched-session', heartbeatAt: new Date().toISOString(),
        meta: { repo: 'we', pr: 42, kind },
      }));
      const s = setup({ readClaim: undefined });
      const result = s.run();
      expect(result.refusals).toContainEqual(expect.objectContaining({ kind: 'rearm-no-code-claimed' }));
      expect(result.dispatched).toEqual([]);
      expect(s.postComment).not.toHaveBeenCalled();
      expect(s.rearm).not.toHaveBeenCalled();
    } finally {
      if (previousRoot === undefined) delete process.env.WE_COORDINATION_ROOT;
      else process.env.WE_COORDINATION_ROOT = previousRoot;
      rmSync(root, { recursive: true, force: true });
    }
  });
  it.each(['outsider', 'unknown', 'unreadable', 'missing'])('receipt author %s refuses without spawning or spending the ruling', mode => {
    const posted = [];
    const s = setup({
      postComment: vi.fn(({ comment }) => posted.push({ id: 'new-receipt', body: comment, ...(mode === 'unknown' ? {} : { author: { login: 'outsider' } }) })),
      readThread: vi.fn(() => {
        if (posted.length && mode === 'unreadable') throw Error('readback failed');
        return [...thread(), ...(mode === 'missing' ? [] : posted)];
      }),
    });
    const result = s.run();
    expect(result.dispatched).toEqual([]);
    expect(result.refusals).toContainEqual(expect.objectContaining({ kind: 'rearm-no-code-receipt-failed' }));
    expect(s.rearm).not.toHaveBeenCalled();
  });
  it.each(['deadline', 'adoption'])('rearm loop defers remaining entries on %s and counts handled entries', mode => {
    let time = 0, yieldNow = false;
    const s = setup({ now: () => time, deadlineAt: 10, shouldYield: () => yieldNow,
      reconcile: () => ({ dispatch: [entry, { ...entry, prNumber: 43 }], refusals: [] }),
      rearm: vi.fn(() => { time = 11; yieldNow = mode === 'adoption'; return { status: 0, stdout: json(['review:pending']) }; }),
    });
    const result = s.run();
    expect(result).toMatchObject({ handled: 1, deferred: [43] });
    if (mode === 'adoption') expect(result.yieldedForAdoption).toBe(true);
    expect(s.options.rearm).toHaveBeenCalledTimes(1);
  });
  describe('rearm deadline starvation', () => {
    const policy = usePolicyFixture('2026-12-02T21:00:00Z');
    beforeEach(() => {
      rmSync(lockRoot, { recursive: true, force: true });
      lockRoot = mkdtempSync(join(policy.root, 'executor-'));
    });

    it('finishes the first rearm entry when planning exhausts the deadline', () => {
      let time = 0;
      const s = setup({ now: () => time, deadlineAt: 10,
        reconcile: () => { time = 11; return { dispatch: [entry], refusals: [] }; },
      });
      expect(s.run()).toMatchObject({ handled: 1, deferred: [], nextCursor: null,
        dispatched: [{ pr: 42, kind: 'rearm-no-code' }], refusals: [] });
      expect(s.postComment).toHaveBeenCalledTimes(1);
      expect(s.postComment).toHaveBeenCalledWith({ repoSlug: 'web-everything/web-everything',
        prNumber: 42, comment: NO_CODE_REARM_RECEIPT('answer', head) });
      expect(s.rearm).toHaveBeenCalledTimes(1);
      expect(s.rearm).toHaveBeenCalledWith({ repoSlug: 'web-everything/web-everything',
        prNumber: 42, expectHead: head, answerId: 'answer' });
    });

    it.each([
      ['in PR order without a cursor', undefined, 42, 43],
      ['rotated to the cursor', 43, 43, 42],
      ['wrapping beyond the last PR', 44, 42, 43],
    ])('attempts at most one over-budget rearm %s and carries the deferred cursor', (_, cursor, first, deferred) => {
      let time = 0;
      const s = setup({ now: () => time, deadlineAt: 10, cursor,
        reconcile: () => { time = 11; return { dispatch: [{ ...entry, prNumber: 43 }, entry], refusals: [] }; },
      });
      expect(s.run()).toMatchObject({ handled: 1, deferred: [deferred], nextCursor: deferred,
        dispatched: [{ pr: first, kind: 'rearm-no-code' }], refusals: [] });
      expect(s.postComment).toHaveBeenCalledTimes(1);
      expect(s.postComment).toHaveBeenCalledWith(expect.objectContaining({ prNumber: first }));
      expect(s.rearm).toHaveBeenCalledTimes(1);
      expect(s.rearm).toHaveBeenCalledWith(expect.objectContaining({ prNumber: first }));
    });

    it.each([
      [[41, 42], [100, 101]],
      [[100, 101], [41, 42]],
      [[41, 100], [42, 101]],
    ])('advances both queues across expired passes with promotion failures and lock refusals (%j, %j)', (promotions, rearms) => {
      let time = 0, cursor;
      const ready = vi.fn(() => { throw Error('promotion unavailable'); });
      const acquireRearmLock = vi.fn(() => { throw Error('lock unavailable'); });
      const s = setup({ now: () => time, provider: { ready }, acquireRearmLock,
        reconcile: () => { time += 11; return { dispatch: [
          ...promotions.map(prNumber => ({ kind: 'promote-draft', prNumber, headRefOid: head })),
          ...rearms.map(prNumber => ({ ...entry, prNumber })),
        ], refusals: [] }; },
        readHeadCheckState: ALWAYS_GREEN, readComments: () => [], clearAwaitingCi: NOOP_STATUS,
        resolveProfile: () => ({ capabilities: { review: true } }),
        readPrLabels: ({ prNumber }) => promotions.includes(prNumber) ? [] : ['review:changes'],
      });
      const cursors = Array.from({ length: 6 }, () => {
        const result = runReconcilePromoteDraftDispatch({ ...s.options, cursor, deadlineAt: time + 10 });
        cursor = result.nextCursor;
        expect(result.handled).toBe(2);
        return cursor;
      });
      expect(new Set(ready.mock.calls.map(([prNumber]) => prNumber))).toEqual(new Set(promotions));
      expect(new Set(acquireRearmLock.mock.calls.map(([args]) => args.prNumber)), `cursors: ${cursors}`).toEqual(new Set(rearms));
      expect(s.postComment).not.toHaveBeenCalled();
      expect(s.rearm).not.toHaveBeenCalled();
    });

    it.each([0, 11])('adoption after planning defers even the first rearm at time %s', plannedTime => {
      let time = 0, yieldNow = false;
      const acquireRearmLock = vi.fn(() => () => {});
      const s = setup({ now: () => time, deadlineAt: 10, shouldYield: () => yieldNow, acquireRearmLock,
        reconcile: () => { time = plannedTime; yieldNow = true; return { dispatch: [entry], refusals: [] }; },
      });
      expect(s.run()).toMatchObject({ handled: 0, deferred: [42], nextCursor: 42,
        yieldedForAdoption: true, dispatched: [] });
      expect(acquireRearmLock).not.toHaveBeenCalled();
      expect(s.postComment).not.toHaveBeenCalled();
      expect(s.rearm).not.toHaveBeenCalled();
    });

    it('refuses a queued red-team status on the first over-budget rearm before any receipt or writer', () => {
      let time = 0;
      const readRedTeamStatus = vi.fn(() => ({ status: 'queued' }));
      const s = setup({ now: () => time, deadlineAt: 10, readRedTeamStatus,
        readPrLabels: () => ['review:changes', 'red-team:pending'],
        reconcile: () => { time = 11; return { dispatch: [entry], refusals: [] }; },
      });
      expect(s.run()).toMatchObject({ handled: 1, deferred: [], dispatched: [],
        refusals: [{ pr: 42, kind: 'rearm-no-code-stale', why: 'red-team pass in flight' }] });
      expect(readRedTeamStatus).toHaveBeenCalledTimes(1);
      expect(readRedTeamStatus).toHaveBeenCalledWith({ repo: 'web-everything/web-everything', pr: 42, head });
      expect(s.postComment).not.toHaveBeenCalled();
      expect(s.rearm).not.toHaveBeenCalled();
    });

    it('attempts the first rearm independently after a promote entry exhausts the deadline', () => {
      let time = 0;
      const ready = vi.fn(() => { time = 11; });
      const s = setup({ now: () => time, deadlineAt: 10, provider: { ready },
        reconcile: () => ({ dispatch: [{ kind: 'promote-draft', prNumber: 41, headRefOid: head }, entry], refusals: [] }),
        readHeadCheckState: ALWAYS_GREEN, readComments: () => [], clearAwaitingCi: NOOP_STATUS,
        resolveProfile: () => ({ capabilities: { review: true } }),
        readPrLabels: ({ prNumber }) => prNumber === 41 ? [] : ['review:changes'],
      });
      expect(s.run()).toMatchObject({ handled: 2, deferred: [], nextCursor: null,
        dispatched: [{ pr: 41, kind: 'promote-draft' }, { pr: 42, kind: 'rearm-no-code' }], refusals: [] });
      expect(ready).toHaveBeenCalledTimes(1);
      expect(ready).toHaveBeenCalledWith(41);
      expect(s.postComment).toHaveBeenCalledTimes(1);
      expect(s.rearm).toHaveBeenCalledTimes(1);
      expect(s.rearm).toHaveBeenCalledWith(expect.objectContaining({ prNumber: 42 }));
    });
  });
  describe('stand-down rearm executor progress', () => {
    const policy = usePolicyFixture('2026-12-04T17:00:00Z');
    const label = 'review-status:stood-down';
    const newHold = () => c('new-stop', buildStandDownComment({ reason: 'needs-judgment', detail: 'New judgment owed', head }));
    beforeEach(() => {
      rmSync(lockRoot, { recursive: true, force: true });
      lockRoot = mkdtempSync(join(policy.root, 'executor-progress-'));
    });

    function progressFixture(over = {}) {
      const comments = new Map([[42, thread()], [43, thread()]]);
      let locked = false;
      const release = vi.fn(() => { locked = false; });
      const acquireRearmLock = vi.fn(() => { expect(locked).toBe(false); locked = true; return release; });
      const s = setup({ acquireRearmLock,
        readThread: pr => [...comments.get(pr)],
        postComment: ({ prNumber, comment }) => comments.get(prNumber).push(c(`receipt-${prNumber}`, comment)),
        removeLabel: () => {}, addLabel: () => {}, ...over });
      for (const port of ['readThread', 'readPrLabels', 'readClaim', 'postComment', 'rearm', 'removeLabel', 'addLabel']) {
        const effect = s.options[port];
        s.options[port] = vi.fn((...args) => { expect(locked).toBe(true); return effect(...args); });
      }
      return { ...s, postComment: s.options.postComment, rearm: s.options.rearm,
        acquireRearmLock, release, comments };
    }
    const labelFixture = (over = {}) => progressFixture({ readPrLabels: () => ['review:changes', label], ...over });
    const dispatched = result => expect(result.dispatched).toEqual([{ pr: 42, kind: 'rearm-no-code' }]);
    const refused = (result, kind) => expect(result.refusals).toContainEqual({ pr: 42, kind, why: expect.any(String) });
    function failThreadAt(s, at, mode) {
      let reads = 0;
      const read = s.options.readThread.getMockImplementation();
      s.options.readThread.mockImplementation((...args) => {
        const comments = read(...args);
        if (++reads !== at) return comments;
        if (mode === 'throw') throw Error('thread unreadable');
        if (mode === 'timeout') throw Error('thread timed out');
        if (mode === 'oversized') throw Error('thread exceeds maxPages; inspect the complete thread');
        if (mode === 'missing') return undefined;
        if (mode === 'malformed') return [...comments, { id: 'bad', body: null }];
        if (mode === 'null comment') return [...comments, null];
        return null;
      });
    }

    it('late first rearm runs when planning exhausts the deadline', () => {
      let time = 0;
      const s = progressFixture({ now: () => time, deadlineAt: 10,
        reconcile: () => { time = 11; return { dispatch: [entry], refusals: [] }; } });
      const result = s.run();
      expect(result).toMatchObject({ handled: 1, deferred: [] });
      dispatched(result);
      expect(s.postComment).toHaveBeenCalledTimes(1);
      expect(s.rearm).toHaveBeenCalledTimes(1);
    });
    it('failed first late rearm still defers second', () => {
      let time = 0;
      const acquireRearmLock = vi.fn(() => { throw Error('lock unavailable; inspect ownership'); });
      const s = progressFixture({ now: () => time, deadlineAt: 10, acquireRearmLock,
        reconcile: () => { time = 11; return { dispatch: [entry, { ...entry, prNumber: 43 }], refusals: [] }; } });
      const result = s.run();
      expect(result).toMatchObject({ handled: 1, deferred: [43], dispatched: [] });
      refused(result, 'rearm-no-code-lock-unavailable');
      expect(acquireRearmLock.mock.calls).toEqual([[{ repoSlug: 'web-everything/web-everything', prNumber: 42 }]]);
      for (const port of ['readThread', 'readPrLabels', 'readClaim', 'postComment', 'rearm', 'removeLabel', 'addLabel']) {
        expect(s.options[port]).not.toHaveBeenCalled();
      }
    });
    it('adoption yield after planning still stops the first rearm entry', () => {
      let yieldNow = false;
      const s = progressFixture({ shouldYield: () => yieldNow,
        reconcile: () => { yieldNow = true; return { dispatch: [entry], refusals: [] }; } });
      expect(s.run()).toMatchObject({ handled: 0, deferred: [42], yieldedForAdoption: true });
      expect(s.acquireRearmLock).not.toHaveBeenCalled();
    });
    it('adoption at call entry still returns before planning', () => {
      const reconcile = vi.fn();
      const s = progressFixture({ shouldYield: () => true, reconcile });
      expect(s.run()).toMatchObject({ handled: 0, deferred: [], deadlineSkipped: true, yieldedForAdoption: true });
      expect(reconcile).not.toHaveBeenCalled();
      expect(s.acquireRearmLock).not.toHaveBeenCalled();
    });
    it('successful late first rearm defers the second', () => {
      let time = 0;
      const s = progressFixture({ now: () => time, deadlineAt: 10,
        reconcile: () => { time = 11; return { dispatch: [entry, { ...entry, prNumber: 43 }], refusals: [] }; } });
      expect(s.run()).toMatchObject({ handled: 1, deferred: [43], dispatched: [{ pr: 42, kind: 'rearm-no-code' }] });
      expect(s.acquireRearmLock).toHaveBeenCalledTimes(1);
      expect(s.acquireRearmLock).toHaveBeenCalledWith({ repoSlug: 'web-everything/web-everything', prNumber: 42 });
      for (const port of ['readThread', 'readPrLabels', 'readClaim', 'postComment', 'rearm']) {
        expect(s.options[port].mock.calls.every(([arg]) => (typeof arg === 'number' ? arg : arg.prNumber ?? arg.pr) === 42)).toBe(true);
      }
    });
    it('deadline equality still permits a second entry', () => {
      let time = 0;
      const s = progressFixture({ now: () => time, deadlineAt: 10,
        reconcile: () => { time = 10; return { dispatch: [entry, { ...entry, prNumber: 43 }], refusals: [] }; } });
      expect(s.run()).toMatchObject({ handled: 2, deferred: [],
        dispatched: [{ pr: 42, kind: 'rearm-no-code' }, { pr: 43, kind: 'rearm-no-code' }] });
      expect(s.acquireRearmLock).toHaveBeenCalledTimes(2);
      expect(s.rearm).toHaveBeenCalledTimes(2);
    });
    it.each(['receipt already present', 'answerId mismatch', 'live claim', 'unknown claim', 'head moved'])(
      'late first rearm keeps every in-lock guard: %s', guard => {
        let time = 0;
        const s = progressFixture({ now: () => time, deadlineAt: 10,
          reconcile: () => { time = 11; return { dispatch: [{ ...entry, ...(guard === 'answerId mismatch' ? { answerId: 'other' } : {}) }], refusals: [] }; },
          readClaim: () => guard === 'live claim' ? { meta: { who: 'fixer' } } : guard === 'unknown claim' ? { uncertain: true } : null,
          readPrLabels: args => {
            expect(args.expectHead).toBe(head);
            if (guard === 'head moved') throw Error('head moved; inspect the current head');
            return ['review:changes'];
          },
        });
        if (guard === 'receipt already present') s.comments.get(42).push(c('prior-receipt', NO_CODE_REARM_RECEIPT('answer', head)));
        const result = s.run();
        refused(result, guard === 'live claim' ? 'rearm-no-code-claimed' : ['unknown claim', 'head moved'].includes(guard) ? 'rearm-no-code-unreadable' : 'rearm-no-code-stale');
        expect(result).toMatchObject({ handled: 1, deferred: [], dispatched: [] });
        expect(s.postComment).not.toHaveBeenCalled();
        expect(s.rearm).not.toHaveBeenCalled();
        expect(s.options.removeLabel).not.toHaveBeenCalled();
        expect(s.release).toHaveBeenCalledTimes(1);
      });

    it('confirmed rearm clears stood-down label when no hold stands', () => {
      const s = labelFixture();
      const result = s.run();
      expect(result.dispatched).toEqual([{ pr: 42, kind: 'rearm-no-code', stoodDownLabel: 'cleared' }]);
      expect(result.refusals).toEqual([]);
      expect(s.options.removeLabel.mock.calls).toEqual([[{ repoSlug: 'web-everything/web-everything', prNumber: 42, label }]]);
      expect(s.options.addLabel).not.toHaveBeenCalled();
      expect(s.options.readThread).toHaveBeenCalledTimes(4);
      for (const call of s.options.readThread.mock.calls) expect(call).toEqual([42, { repo: 'web-everything/web-everything', maxPages: 10 }]);
      expect(s.release).toHaveBeenCalledTimes(1);
    });
    it('stood-down label kept when a hold stands before removal', () => {
      const s = labelFixture();
      s.rearm.mockImplementation(() => { s.comments.get(42).push(newHold()); return { status: 0, stdout: json(['review:pending']) }; });
      const result = s.run();
      dispatched(result);
      refused(result, 'stood-down-label-kept');
      expect(s.options.removeLabel).not.toHaveBeenCalled();
      expect(s.options.addLabel).not.toHaveBeenCalled();
      expect(s.options.readThread).toHaveBeenCalledTimes(3);
    });
    it.each([false, true])('%s: stood-down label kept for an earlier unresolved hold across heads', headed => {
      const s = labelFixture();
      s.rearm.mockImplementation(() => {
        s.comments.get(42).unshift(c('earlier-stop', buildStandDownComment({ reason: 'needs-judgment', detail: 'Earlier hold', ...(headed ? { head: 'b'.repeat(40) } : {}) })));
        return { status: 0, stdout: json(['review:pending']) };
      });
      const result = s.run();
      dispatched(result);
      refused(result, 'stood-down-label-kept');
      expect(s.options.removeLabel).not.toHaveBeenCalled();
    });
    it('stood-down label restored when a hold appears after removal', () => {
      const s = labelFixture({ removeLabel: () => s.comments.get(42).push(newHold()) });
      const result = s.run();
      dispatched(result);
      refused(result, 'stood-down-label-restored');
      expect(s.options.addLabel.mock.calls).toEqual([[{ repoSlug: 'web-everything/web-everything', prNumber: 42, label }]]);
      expect(s.release).toHaveBeenCalledTimes(1);
    });
    it('removal applies then throws and a new hold appears: label restored', () => {
      let present = true;
      const s = labelFixture({
        removeLabel: () => { present = false; s.comments.get(42).push(newHold()); throw Error('lost removal response'); },
        addLabel: () => { present = true; },
      });
      const result = s.run();
      dispatched(result);
      refused(result, 'stood-down-label-clear-failed');
      refused(result, 'stood-down-label-restored');
      expect(present).toBe(true);
      expect(s.options.removeLabel).toHaveBeenCalledTimes(1);
      expect(s.options.addLabel.mock.calls).toEqual([[{ repoSlug: 'web-everything/web-everything', prNumber: 42, label }]]);
      expect(s.release).toHaveBeenCalledTimes(1);
    });
    it.each(['throw', 'non-array', 'missing', 'malformed', 'null comment', 'timeout', 'oversized'])(
      'unreadable pre-clear thread keeps label: %s', mode => {
        const s = labelFixture();
        failThreadAt(s, 3, mode);
        const result = s.run();
        dispatched(result);
        refused(result, 'stood-down-label-kept');
        expect(result.refusals.some(row => row.kind === 'rearm-no-code-unconfirmed')).toBe(false);
        expect(s.options.removeLabel).not.toHaveBeenCalled();
        expect(s.options.addLabel).not.toHaveBeenCalled();
        expect(s.release).toHaveBeenCalledTimes(1);
      });
    it.each(['throw', 'non-array', 'missing', 'malformed', 'null comment', 'timeout', 'oversized'])(
      'unreadable post-remove thread restores label: %s', mode => {
        const s = labelFixture();
        failThreadAt(s, 4, mode);
        const result = s.run();
        dispatched(result);
        refused(result, 'stood-down-label-restored');
        expect(s.options.removeLabel).toHaveBeenCalledTimes(1);
        expect(s.options.addLabel.mock.calls).toEqual([[{ repoSlug: 'web-everything/web-everything', prNumber: 42, label }]]);
        expect(s.release).toHaveBeenCalledTimes(1);
      });
    it('restore failure is reported', () => {
      const s = labelFixture({ removeLabel: () => s.comments.get(42).push(newHold()),
        addLabel: () => { throw Error('restore unavailable; inspect the PR label'); } });
      const result = s.run();
      dispatched(result);
      refused(result, 'stood-down-label-restore-failed');
      expect(result.refusals.some(row => row.kind === 'rearm-no-code-unconfirmed')).toBe(false);
      expect(s.release).toHaveBeenCalledTimes(1);
    });
    it('remove failure with a clean post-read never reports cleared', () => {
      const s = labelFixture({ removeLabel: () => { throw Error('removal failed'); } });
      const result = s.run();
      dispatched(result);
      refused(result, 'stood-down-label-clear-failed');
      expect(s.options.readThread).toHaveBeenCalledTimes(4);
      expect(s.options.addLabel).not.toHaveBeenCalled();
      expect(s.release).toHaveBeenCalledTimes(1);
    });
    it('unconfirmed rearm never touches the label', () => {
      const s = labelFixture({ rearm: () => { throw Error('writer failed'); } });
      const result = s.run();
      expect(result.dispatched).toEqual([]);
      refused(result, 'rearm-no-code-unconfirmed');
      expect(s.options.removeLabel).not.toHaveBeenCalled();
      expect(s.options.addLabel).not.toHaveBeenCalled();
      expect(s.options.readThread).toHaveBeenCalledTimes(2);
    });
    it('label absent adds no reads or writes', () => {
      const s = progressFixture();
      const result = s.run();
      dispatched(result);
      expect(result.refusals).toEqual([]);
      expect(s.options.readThread).toHaveBeenCalledTimes(2);
      expect(s.options.removeLabel).not.toHaveBeenCalled();
      expect(s.options.addLabel).not.toHaveBeenCalled();
    });
    it('untrusted forged stand-down does not keep the label', () => {
      const s = labelFixture();
      s.rearm.mockImplementation(() => { s.comments.get(42).push({ ...newHold(), author: { login: 'outsider' } }); return { status: 0, stdout: json(['review:pending']) }; });
      expect(s.run().dispatched).toEqual([{ pr: 42, kind: 'rearm-no-code', stoodDownLabel: 'cleared' }]);
      expect(s.options.removeLabel).toHaveBeenCalledTimes(1);
      expect(s.options.addLabel).not.toHaveBeenCalled();
    });
  });
  it.each(['review:pending', 'review:human'])('confirms exactly once from observed %s and pins the head', label => {
    const s = setup({ rearm: vi.fn(() => ({ status: 0, stdout: `diagnostic\n${json([label])}\n` })) });
    expect(s.run().dispatched).toEqual([{ pr: 42, kind: 'rearm-no-code' }]);
    expect(s.postComment).toHaveBeenCalledTimes(1);
    expect(s.postComment).toHaveBeenCalledWith(expect.objectContaining({ prNumber: 42, comment: NO_CODE_REARM_RECEIPT('answer', head) }));
    expect(s.options.rearm).toHaveBeenCalledTimes(1);
    expect(s.options.rearm).toHaveBeenCalledWith(expect.objectContaining({ prNumber: 42, expectHead: head, answerId: 'answer' }));
  });
  it.each([
    ['empty stdout', { status: 0, stdout: '' }],
    ['malformed JSON', { status: 0, stdout: 'not json' }],
    ['ok only without labelsObserved', { status: 0, stdout: JSON.stringify({ ok: true }) }],
    ['missing labelsObserved', { status: 0, stdout: JSON.stringify({ ok: true, labels: ['review:pending'] }) }],
    ['labels null', { status: 0, stdout: JSON.stringify({ ok: true, labelsObserved: true, labels: null }) }],
    ['changes still present', { status: 0, stdout: json(['review:pending', 'review:changes']) }],
    ['exit 1', { status: 1, stdout: json(['review:pending']) }],
    ['ok false', { status: 0, stdout: JSON.stringify({ ok: false, labelsObserved: true, labels: ['review:pending'] }) }],
    ['non-string labels', { status: 0, stdout: json(['review:pending', {}]) }],
    ['no pending or human', { status: 0, stdout: json([]) }],
  ])('zero confirms for %s', (_, child) => {
    const s = setup({ rearm: () => child });
    const result = s.run();
    expect(result.dispatched).toEqual([]);
    expect(result.refusals).toContainEqual(expect.objectContaining({ kind: 'rearm-no-code-unconfirmed' }));
    expect(s.postComment).toHaveBeenCalledTimes(1);
  });
  it.each(['throw', 'over 10 pages', 'count mismatch', 'bad labels'])('unreadable %s gives zero writes', mode => {
    const readThread = (number, opts) => {
      expect(opts).toMatchObject({ maxPages: 10 });
      if (mode === 'throw') throw Error('thread unavailable');
      if (mode === 'bad labels') return thread();
      return readCompletePrComments(number, { ...opts, gh: args => {
        if (args[1] === 'graphql') return { data: { repository: { pullRequest: { comments: { totalCount: 999 } } } } };
        return mode === 'over 10 pages' ? Array.from({ length: 100 }, (_, i) => ({ id: i, user: { login: 'chalbert' }, body: 'filler' })) : thread();
      } });
    };
    const s = setup({ readThread, ...(mode === 'bad labels' ? { readPrLabels: () => null } : {}) });
    expect(s.run().refusals).toContainEqual(expect.objectContaining({ kind: 'rearm-no-code-unreadable' }));
    expect(s.postComment).not.toHaveBeenCalled();
    expect(s.rearm).not.toHaveBeenCalled();
  });
  it.each(['over 10 pages', 'count mismatch'])('default full-thread reader refuses %s with zero writes', async mode => {
    const ghThrottle = await import('../../lib/gh-throttle.mjs');
    const gh = vi.spyOn(ghThrottle, 'runGhSync').mockImplementation(args => JSON.stringify(args[1] === 'graphql'
      ? { data: { repository: { pullRequest: { comments: { totalCount: 999 } } } } }
      : mode === 'over 10 pages' ? Array.from({ length: 100 }, (_, i) => c(`f${i}`, 'filler')) : thread()));
    try {
      const s = setup({ readThread: undefined });
      const result = s.run();
      expect(result.refusals).toContainEqual(expect.objectContaining({ kind: 'rearm-no-code-unreadable', why: expect.stringContaining('operator must inspect') }));
      expect(gh).toHaveBeenCalledTimes(mode === 'over 10 pages' ? 10 : 2);
      expect(gh.mock.calls.every(([args]) => !args.includes('--paginate'))).toBe(true);
      expect(s.postComment).not.toHaveBeenCalled();
      expect(s.rearm).not.toHaveBeenCalled();
    } finally { gh.mockRestore(); }
  });
  it.each(['changed answer', 'red-team hold', 'fix-begin raced', 'invalid answer id'])('fresh %s refuses before receipt', mode => {
    const s = setup({ readThread: () => mode === 'changed answer' ? thread().slice(0, -1) : mode === 'fix-begin raced' ? [...thread(), begin] : mode === 'invalid answer id' ? [...thread().slice(0, -1), { ...answer, id: 'answer\nattack' }] : thread(), readPrLabels: () => mode === 'red-team hold' ? ['review:changes', 'red-team:pending'] : ['review:changes'] });
    expect(s.run().refusals).toContainEqual(expect.objectContaining({ kind: 'rearm-no-code-stale' }));
    expect(s.postComment).not.toHaveBeenCalled();
    expect(s.rearm).not.toHaveBeenCalled();
  });
  it('receipt failure never spawns rearm; child throw leaves ruling spent', () => {
    const s = setup({ postComment: () => { throw Error('post failed'); } });
    expect(s.run().dispatched).toEqual([]);
    expect(s.rearm).not.toHaveBeenCalled();
    const crashed = setup({ rearm: () => { throw Error('child crashed'); } });
    expect(crashed.run().refusals).toContainEqual(expect.objectContaining({ kind: 'rearm-no-code-unconfirmed' }));
    expect(crashed.postComment).toHaveBeenCalledTimes(1);
  });
  it('101st-comment answer executes once over two ticks; tick 3 resumes ordinary review', () => {
    const comments = [...Array.from({ length: 97 }, (_, i) => c(`f${i}`, 'filler')), ...thread()];
    let labels = ['review:changes'];
    const plan = () => planReconcile({ agents: [], requiredChecks: ['gate'], prs: [{ number: 42, state: 'OPEN', headRefName: 'lane/test', headRefOid: head, rowsHead: head, rowsComplete: true, labels, comments, commentsComplete: true, mergeStateStatus: 'CLEAN', statusCheckRollup: ['gate', 'standards', 'test-shard (1)'].map(name => ({ name, status: 'completed', conclusion: 'success' })) }] });
    const s = setup({ reconcile: plan, readThread: (number, opts) => readCompletePrComments(number, { ...opts, gh: args => {
        if (args[1] === 'graphql') return { data: { repository: { pullRequest: { comments: { totalCount: comments.length } } } } };
        const page = Number(/page=(\d+)$/.exec(args[1])[1]);
        return comments.slice((page - 1) * 100, page * 100);
      } }), readPrLabels: () => labels,
      postComment: vi.fn(({ comment }) => { comments.push(c('receipt', comment)); }),
      rearm: vi.fn(() => { labels = ['review:pending']; comments.push(c('rearmed', '🔧 conveyor fix — re-armed for re-review')); return { status: 0, stdout: json(labels) }; }),
    });
    const first = s.run(), second = s.run(), third = plan();
    expect([...first.dispatched, ...second.dispatched].map(d => d.kind)).toEqual(['rearm-no-code']);
    expect(s.options.postComment).toHaveBeenCalledTimes(1);
    expect(s.options.rearm).toHaveBeenCalledTimes(1);
    expect(third.dispatch.length).toBeGreaterThan(0);
    expect(third.dispatch.every(d => d.kind === 'review')).toBe(true);
  });
  it('head-of-list promote failure still runs restore-review-label and rearm-no-code', () => {
    const addLabel = vi.fn();
    const s = setup({ reconcile: () => ({ dispatch: [{ kind: 'promote-draft', prNumber: 1, headRefOid: head }, { kind: 'restore-review-label', prNumber: 2 }, entry] }), readHeadCheckState: () => { throw Error('failed promote'); }, readPrLabels: ({ prNumber }) => prNumber === 42 ? ['review:changes'] : [], addLabel });
    expect(s.run().dispatched.map(d => d.kind)).toEqual(['restore-review-label', 'rearm-no-code']);
    expect(addLabel).toHaveBeenCalledTimes(1);
  });
  it('daemon logs mechanical rearm without launching an agent', async () => {
    const s = setup();
    const launchAgent = vi.fn();
    const fixes = runReconcileFixDispatch({ root: '/repo', checkStaleness: FRESH, reconcile: s.options.reconcile,
      dispatch: launchAgent, pickFreeLanes: () => [], findItemFn: () => null, loadItems: () => [], priorityShadow: null });
    expect(fixes.dispatched).toEqual([]);
    expect(launchAgent).not.toHaveBeenCalled();
    const result = await runPromoteDraftDispatchAllRepos({ repos: ['we'], tick: () => s.run() });
    expect(result.dispatched).toHaveLength(1);
    expect(s.rearm).toHaveBeenCalledTimes(1);
    expect(formatPromoteActionLine({ ...result.dispatched[0], repo: 'we' })).toMatch(/rearm-no-code.*no fix agent/);
  });
  it('default rearm spawns only the head-pinned writer with inert argv and bounded output', () => {
    const spawn = vi.fn(() => ({ status: 0, stdout: json(['review:pending']) }));
    expect(setup({ rearm: args => defaultNoCodeRearm({ ...args, spawn }) }).run().dispatched).toEqual([{ pr: 42, kind: 'rearm-no-code' }]);
      expect(spawn).toHaveBeenCalledTimes(1);
      const [file, args, options] = spawn.mock.calls[0];
      expect(file).toBe(process.execPath);
      expect(args[0].endsWith('/scripts/conveyor/rearm-review.mjs')).toBe(true);
      expect(args.slice(1)).toEqual(['42', '--repo=web-everything/web-everything', `--expect-head=${head}`, '--actor=conveyor (operator no-code ruling answer)']);
      expect(options).toMatchObject({ encoding: 'utf8', timeout: 120000, maxBuffer: 4 * 1024 * 1024 });
    expect(options.shell).not.toBe(true);
  });
  it('real writer fallback stdout lacks labelsObserved and cannot confirm', () => {
    const chunks = [];
    const exit = vi.spyOn(process, 'exit').mockImplementation(code => { throw Object.assign(Error('exit'), { exitCode: code }); });
    try {
      try { runReviewLabelCli({ argv: ['42', '--repo=o/n'], fixedTo: 'rearm', defaultActor: 'test', usage: 'test', buildComment: () => 'rearm', successResult: o => ({ ok: true, ...o }), refusalResult: ({ decision }) => ({ error: decision.reason }), emit: line => chunks.push(line), provider: { readPrState: () => ({ state: 'OPEN', headRefOid: head, labels: ['review:changes'], comments: [] }), setLabels: () => {}, postComment: () => {}, readLabels: () => { throw Error('readback unavailable'); } } }); } catch (e) { expect(e.exitCode).toBe(0); }
    } finally { exit.mockRestore(); }
    const stdout = chunks.join('');
    expect(JSON.parse(stdout)).toMatchObject({ ok: true, labels: ['review:pending'] });
    expect(JSON.parse(stdout)).not.toHaveProperty('labelsObserved');
    expect(setup({ rearm: () => ({ status: 0, stdout }) }).run().refusals).toContainEqual(expect.objectContaining({ kind: 'rearm-no-code-unconfirmed' }));
  });
});
