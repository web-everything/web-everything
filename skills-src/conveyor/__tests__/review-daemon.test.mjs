import { completeCheckRows } from '../../../scripts/lib/__tests__/helpers/complete-check-rows.mjs';
import { dispatchReview } from '../../../scripts/operations/review-dispatch.mjs';
import { readReviewCiGate } from '../../../scripts/lib/review-ci-gate-io.mjs';
import { sweepAuthorStamps } from '../../../scripts/lib/author-stamp-restore.mjs';
/**
 * @file skills-src/conveyor/__tests__/review-daemon.test.mjs
 * @description Unit proof of #3876's standalone Review daemon — the pure loop (mirrors #3870's own tests)
 *   and the per-tick sequence, both with every effect injected (no real gh/claude, no real lease/timer).
 */
import { describe, it, expect, vi } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Keep host-wide operator settings out of hermetic daemon fixtures; exercise the real reader
// against an explicitly injected missing store. Operator precedence has policy-cascade coverage.
const operatorFixture = await vi.hoisted(async () => {
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const { randomUUID } = await import('node:crypto');
  return { file: join(tmpdir(), `missing-review-operator-${randomUUID()}.json`) };
});
vi.mock('../../../scripts/lib/operator-override-reader.mjs', async importOriginal => {
  const actual = await importOriginal();
  return { ...actual, readOperatorOverrides: options => actual.readOperatorOverrides({ ...options, file: operatorFixture.file }) };
});

// Mocked so `defaultReapSessions`'s own describe block below can assert exactly what it passes through
// WITHOUT ever shelling a real `claude agents`/`claude stop`/`gh` call — this repo's own hard rule (never touch
// a real process in a test; inject a fake). `session-reaper.mjs`'s OWN test suite
// (scripts/conveyor/__tests__/session-reaper.test.mjs) already proves `runSessionReaperPass`'s real behavior;
// this file only needs to prove review-daemon.mjs wires it correctly.
const runSessionReaperPassMock = vi.fn(() => ({ scanned: 0, stopped: 0, alreadyGone: 0, failures: 0, anomalies: 0, kept: 0 }));
vi.mock('../../../scripts/conveyor/session-reaper.mjs', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, runSessionReaperPass: (...args) => runSessionReaperPassMock(...args) };
});

// #x01u7az — same reasoning: `runReviewTick`'s new `holdReconcile` default (`sweepReviewHoldLabels`) shells a
// real `gh pr list` when not injected. Every `runReviewTick(...)` call below that omits `holdReconcile`
// exercises this mock (a plain no-op), never a real `gh` call; the sweep's own real behavior is proven by its
// OWN test file (scripts/conveyor/__tests__/review-hold-reconcile.test.mjs) and this daemon's wiring of it is
// proven separately below (the dedicated `runReviewTick — the review-hold reconcile sweep` describe block,
// which injects its own fake to assert the wiring).
const sweepReviewHoldLabelsMock = vi.fn(() => []);
vi.mock('../../../scripts/conveyor/review-hold-reconcile.mjs', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, sweepReviewHoldLabels: (...args) => sweepReviewHoldLabelsMock(...args) };
});
// Same reasoning for the human-surface re-park sweep (live #5193): its default shells real `gh` reads. Its behavior is
// proven in scripts/conveyor/__tests__/human-surface-repark.test.mjs; the wiring test below injects its own fake.
const sweepHumanSurfaceReparkMock = vi.fn(() => []);
vi.mock('../../../scripts/conveyor/human-surface-repark.mjs', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, sweepHumanSurfaceRepark: (...args) => sweepHumanSurfaceReparkMock(...args) };
});
// PR #6409 review: the author-stamp sweep shells real `gh` reads. The daemon and the real hold sweep both import
// this one wrapper, so a test can prove the stamp sweep is reached through the unmocked hold sweep.
const sweepAuthorStampsMock = vi.fn(() => []);
vi.mock('../../../scripts/lib/author-stamp-restore.mjs', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, sweepAuthorStamps: (...args) => sweepAuthorStampsMock(...args) };
});

import {
  runDaemonLoop, runReviewTick, runReviewTickAllRepos, REVIEW_DAEMON_REPOS, buildCliDaemonEffects, realSleep,
  REVIEW_DAEMON_LEASE_KEY, DEFAULT_INTERVAL_MS, defaultReapSessions, hasStaleMainRefusal, defaultAcquirableLaneCount,
  explainPendingNotDispatched, priorityNamesForLiveProcessPrs, runConvertAdvisoryTick, runConvertAdvisoryTickAllRepos,
  resolveConvertAdvisoryEnabled, sweepReviewHolds, operatorHoldsFromPlan, formatOperatorHoldsRecord, OPERATOR_HOLD_KINDS,
  countLiveReviewRounds,
} from '../review-daemon.mjs';
import { planReviewDispatch } from '../../../scripts/operations/review-dispatch.mjs';
import { tagReviewStatus } from '../../../scripts/conveyor/review-status-tag.mjs';
import { CONSTELLATION_REPOS } from '../../../scripts/lib/constellation-repos.mjs';
import { REPO_ROOT as SESSION_REAPER_REPO_ROOT, DEFAULT_IDLE_REAP_THRESHOLD_MS } from '../../../scripts/conveyor/session-reaper.mjs';
import { assertMainNotStale } from '../../../scripts/lib/main-staleness.mjs';

// card x5f2daz — the prep-review stage is ON by default and reads a live `gh pr list`; every `tickOnce` test injects
// this stub so none reaches GitHub (the hermetic guard fails the test otherwise).
const noPrepReview = () => null;

// #3383 bug 1 — wired into withSelfSync's `hasStaleRefusal` option in main(); tested here in isolation
// (pure, no IO) against the exact shapes `runReviewTickAllRepos` returns (`failed[]` per-PR, `repos[].error`
// whole-repo).
/** The `review-status:*` writes only (the same writer also keeps the one `status:*` label, pr-status-label.mjs). */
const reviewStatusCalls = (calls) => calls.filter((c) => !(String(c.spec?.add ?? '').startsWith('status:')
  || (!c.spec?.add && (c.spec?.remove ?? []).length && c.spec.remove.every((r) => r.startsWith('status:')))));

describe('live review cap with Node configuration options', () => {
  it.each([
    'node scripts/verify-lane.mjs run --files=scripts/operations/review-job.mjs',
    'node ./scripts/verify-lane.mjs run --files=scripts/operations/review-loop-cli.mjs',
    'node scripts/verify-lane.mjs --files=scripts/operations/review-job.mjs',
    'node scripts/verify-lane.mjs run --files scripts/operations/review-loop-cli.mjs',
    'node scripts/verify-lane.mjs run --files="scripts/operations/review-job.mjs"',
    'node scripts/verify-lane.mjs run --files=skills-src/Review Work/review-job.mjs',
    'node scripts/verify-lane.mjs run --repo=/tmp/Review Work --files=../Wörk/`source`/review-loop-cli.mjs --json',
    'node scripts/verify-lane.mjs run --files=Review\rWork/review-job.mjs',
    'node scripts/verify-lane.mjs run --files=Review\u2028Work/review-job.mjs',
    'node -r ./package.json scripts/verify-lane.mjs run --files=scripts/operations/review-job.mjs',
    'node -r ./package.json -r ./boot.cjs scripts/verify-lane.mjs run --files=scripts/operations/review-job.mjs',
    'node --require=./package.json --import=./boot.mjs scripts/verify-lane.mjs --files=scripts/operations/review-job.mjs',
    'node -r ./package.json --no-warnings scripts/verify-lane.mjs run --files=scripts/operations/review-job.mjs',
    'node -r ./package.json -- scripts/verify-lane.mjs run --files=scripts/operations/review-loop-cli.mjs',
    'node -r ./package.json --stack-size=1024 scripts/verify-lane.mjs --files=scripts/operations/review-job.mjs',
    'node --title worker scripts/verify-lane.mjs run --files=scripts/operations/review-job.mjs',
    'node --openssl-config ./openssl.cnf scripts/verify-lane.mjs run --files=scripts/operations/review-loop-cli.mjs',
    'nodejs scripts/verify-lane.mjs run --files=scripts/operations/review-loop-cli.mjs',
    'bun scripts/verify-lane.mjs run --files=scripts/operations/review-job.mjs',
  ])('keeps three review seats available for a relative verifier: %s', async command => {
    const { liveReviewRoundBudget } = await import('../review-daemon.mjs');
    const budget = liveReviewRoundBudget({ env: { WE_REVIEW_MAX_LIVE_ROUNDS: '3' },
      listCommands: () => `101 1 ${command}` });
    const before = { live: budget.live, left: budget.left };
    const dispatch = vi.fn(() => ({ agentId: 'started-review' }));
    const tick = runReviewTickAllRepos({ startIndex: 0, repos: ['web-everything/web-everything'], liveReviewBudget: budget,
      authGateOverride: () => ({ paused: false, reason: null }),
      reconcile: () => ({ dispatch: [1, 2, 3].map(prNumber => ({ kind: 'review', prNumber })), refusals: [] }),
      dispatch, holdReconcile: () => [], tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [],
      acquirableLanes: () => 40 });
    expect({ ...before, dispatched: tick.dispatched.length, deferred: tick.deferredForCap })
      .toEqual({ live: 0, left: 3, dispatched: 3, deferred: 0 });
    expect(dispatch).toHaveBeenCalledTimes(3);
  });

  it('daemon dispatch passes the planned head as expectedHead (an unpinned job would refuse)', async () => {
    const { liveReviewRoundBudget } = await import('../review-daemon.mjs');
    const budget = liveReviewRoundBudget({ env: { WE_REVIEW_MAX_LIVE_ROUNDS: '3' }, listCommands: () => '' });
    const head = 'c'.repeat(40);
    const dispatch = vi.fn(() => ({ agentId: 'started-review' }));
    runReviewTickAllRepos({ startIndex: 0, repos: ['web-everything/web-everything'], liveReviewBudget: budget,
      authGateOverride: () => ({ paused: false, reason: null }),
      reconcile: () => ({ dispatch: [{ kind: 'review', prNumber: 1, headRefOid: head }], refusals: [] }),
      dispatch, holdReconcile: () => [], tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [],
      acquirableLanes: () => 40 });
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ pr: 1, expectedHead: head }));
  });

  it.each([['head-moved', false], ['refused-no-expected-head', true]])('counts a dispatch refusal (%s) as refused: seat refunded, no tag, no take', async (outcome, attention) => {
    const { liveReviewRoundBudget } = await import('../review-daemon.mjs');
    const budget = liveReviewRoundBudget({ env: { WE_REVIEW_MAX_LIVE_ROUNDS: '3' }, listCommands: () => '' });
    const tagRound = vi.fn(), take = vi.fn();
    const tick = runReviewTickAllRepos({ startIndex: 0, repos: ['web-everything/web-everything'], liveReviewBudget: budget,
      authGateOverride: () => ({ paused: false, reason: null }),
      reconcile: () => ({ dispatch: [{ kind: 'review', prNumber: 1, headRefOid: 'c'.repeat(40) }], refusals: [] }),
      dispatch: () => ({ refused: true, outcome, reason: 'x' }), holdReconcile: () => [], tagRound, tagStatus: () => {},
      statusCandidates: () => [], acquirableLanes: () => 40, host: { admitted: true, take } });
    expect(tick.refused).toEqual([expect.objectContaining({ prNumber: 1, outcome })]);
    expect(tick.dispatched).toEqual([]);
    expect(tick.attention ?? []).toHaveLength(attention ? 1 : 0);
    expect(budget.left).toBe(3);
    expect(tagRound).not.toHaveBeenCalled();
    expect(take).not.toHaveBeenCalled();
  });

  it.each([
    'node scripts/verify-lane.mjs Work/scripts/operations/review-job.mjs --files=changed.mjs',
    'node scripts/verify-lane.mjs Work/scripts/operations/review-job.mjs run --files=changed.mjs',
    'node -r ./Boot.json Work/boot.cjs scripts/verify-lane.mjs --files=scripts/operations/review-job.mjs',
    'node -r ./package.json --unknown-option value scripts/verify-lane.mjs --files=scripts/operations/review-job.mjs',
  ])('keeps unexplained path fragments outside the verifier signature ambiguous: %s', async command => {
    const { liveReviewRoundBudget } = await import('../review-daemon.mjs');
    expect(liveReviewRoundBudget({ env: { WE_REVIEW_MAX_LIVE_ROUNDS: '3' }, listCommands: () => command }))
      .toMatchObject({ left: 0, reason: expect.stringContaining('unknown') });
  });

  it('still counts independent reviews beside a relative verifier file list', async () => {
    const { liveReviewRoundBudget } = await import('../review-daemon.mjs');
    expect(liveReviewRoundBudget({ env: { WE_REVIEW_MAX_LIVE_ROUNDS: '3' }, listCommands: () => [
      '101 1 node scripts/verify-lane.mjs run --files=scripts/operations/review-job.mjs',
      '102 1 node scripts/operations/review-job.mjs run --pr=1',
      '103 1 node scripts/operations/review-loop-cli.mjs --pr=2',
    ].join('\n') })).toMatchObject({ live: 2, left: 1 });
  });

  it('resolves absolute runtime paths without consuming a utility argument and holds conflicting paths', async () => {
    const { liveReviewRoundBudget } = await import('../review-daemon.mjs');
    const root = mkdtempSync(join(tmpdir(), 'review-runtime-paths-'));
    const prefix = join(root, 'Node');
    const runtime = join(`${prefix} Tools`, 'bin', 'node');
    const budget = tail => liveReviewRoundBudget({ env: { WE_REVIEW_MAX_LIVE_ROUNDS: '3' },
      listCommands: () => [101, 102, 103].map(pr => `${pr} 1 ${runtime} ${tail} --pr=${pr}`).join('\n') });
    try {
      mkdirSync(join(`${prefix} Tools`, 'bin'), { recursive: true });
      writeFileSync(runtime, '');
      expect(budget('scripts/operations/review-loop-cli.mjs')).toMatchObject({ live: 3, left: 0 });
      expect(budget('--require=./package.json scripts/operations/review-loop-cli.mjs'))
        .toMatchObject({ live: 3, left: 0 });
      expect(budget('"scripts/verify-lane.mjs" --files=scripts/operations/review-loop-cli.mjs'))
        .toMatchObject({ live: 0, left: 3 });
      writeFileSync(prefix, '');
      expect(budget('scripts/operations/review-loop-cli.mjs'))
        .toMatchObject({ left: 0, reason: expect.stringContaining('unknown') });
      rmSync(runtime);
      // Only the extensionless utility prefix exists; its arguments mention node and a review.
      expect(budget('scripts/operations/review-loop-cli.mjs')).toMatchObject({ live: 0, left: 3 });
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it.each([
    '/Applications/Node Tools/bin/node',
    './Node Tools/bin/nodejs',
    '../Bun Tools/bin/bun',
    'Node Tools/bin/node',
    '/Applications/Node -Tools/bin/node',
    '/Applications/node -e Tools/bin/node',
    './node --print Tools/bin/node',
    'bun -p Tools/bin/bun',
    '/Applications/Node\tTools/bin/electron',
    '/Applications/Node\rTools/bin/node',
    '/Applications/Node\u2028Tools/bin/node',
    '/Applications/Nöde\u200b Tools/bin/node',
    '/Applications/Node `Tools`/bin/node',
    '/Applications/Node \\Tools/bin/node',
    '"/Applications/Node Tools/bin/node"',
  ])('holds dispatch for reviews behind a spaced runtime path: %s', async runtime => {
    const { liveReviewRoundBudget } = await import('../review-daemon.mjs');
    const budget = liveReviewRoundBudget({ env: { WE_REVIEW_MAX_LIVE_ROUNDS: '3' },
      listCommands: () => [101, 102, 103].map(pr =>
        `${pr} 1 ${runtime} scripts/operations/review-loop-cli.mjs --pr=${pr}`).join('\n') });
    expect(budget.left).toBe(0);
    const dispatch = vi.fn();
    const tick = runReviewTickAllRepos({ startIndex: 0, repos: ['web-everything/web-everything'], liveReviewBudget: budget,
      authGateOverride: () => ({ paused: false, reason: null }),
      reconcile: () => ({ dispatch: [{ kind: 'review', prNumber: 104 }], refusals: [] }),
      dispatch, holdReconcile: () => [], tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [],
      acquirableLanes: () => 40 });
    expect(tick.deferredForCap).toBe(1);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it.each([
    './Review -Work/scripts/operations/review-loop-cli.mjs',
    '../Review --Work/scripts/operations/review-job.mjs',
    'Review --files=Work/scripts/operations/review-loop-cli.mjs',
    './Review ./Work/scripts/operations/review-loop-cli.mjs',
    './Review ../Work/scripts/operations/review-loop-cli.mjs',
    './Review - Work/scripts/operations/review-loop-cli.mjs',
    '-r ./Boot -Work/boot.cjs scripts/operations/review-loop-cli.mjs',
    './Review.mjs Work/scripts/operations/review-loop-cli.mjs',
    '../Review.cjs Work/scripts/operations/review-job.mjs',
    'Review.js Work/scripts/operations/review-loop-cli.mjs',
    './Review.mjs\tWork/scripts/operations/review-loop-cli.mjs',
    './Review.mjs\rWork/scripts/operations/review-loop-cli.mjs',
    './Review.mjs\u2028Work/scripts/operations/review-loop-cli.mjs',
    './Review.mjs\u2029Work/scripts/operations/review-loop-cli.mjs',
    './Review.mjs Wörk/scripts/operations/review-loop-cli.mjs',
    './Review.mjs -Work/scripts/operations/review-loop-cli.mjs',
    './Review.mjs --files=Work/scripts/operations/review-loop-cli.mjs',
    './Review.mjs ./Work/scripts/operations/review-loop-cli.mjs',
    './Review.mjs ../Work/scripts/operations/review-loop-cli.mjs',
    '-r ./Boot.json Work/boot.cjs scripts/operations/review-loop-cli.mjs',
    '--require=../Boot.node Work/boot.cjs scripts/operations/review-loop-cli.mjs',
    '--import=./Boot.mjs Work/boot.mjs scripts/operations/review-loop-cli.mjs',
    '-r ./Boot.json Work/boot.cjs -- scripts/operations/review-loop-cli.mjs',
    '-r ./Boot.json Work/boot.cjs -r ./second.cjs scripts/operations/review-loop-cli.mjs',
    '-r ./Boot.json -Work/boot.cjs scripts/operations/review-loop-cli.mjs',
    '--require=./Boot.json ./Work/boot.cjs scripts/operations/review-loop-cli.mjs',
    '-r Boot.json Work/boot.hook ./scripts/operations/review-loop-cli.mjs',
    '--import Boot.mjs Work/boot.mjs ./scripts/operations/review-loop-cli.mjs',
    './review-loop-cli.mjs Work/scripts/operations/review-job.mjs',
    './review-job.mjs Work/scripts/operations/review-loop-cli.mjs',
  ])('holds dispatch for flattened relative paths with ambiguous directory fragments: %s', async argv => {
    const { liveReviewRoundBudget } = await import('../review-daemon.mjs');
    const budget = liveReviewRoundBudget({ env: { WE_REVIEW_MAX_LIVE_ROUNDS: '3' },
      listCommands: () => [1, 2, 3].map(pr => `${100 + pr} 1 node ${argv} --pr=${pr}`).join('\n') });
    const leftBeforeTick = budget.left;
    const dispatch = vi.fn(() => ({ agentId: 'unexpected-review' }));
    const tick = runReviewTickAllRepos({ startIndex: 0, repos: ['web-everything/web-everything'], liveReviewBudget: budget,
      authGateOverride: () => ({ paused: false, reason: null }),
      reconcile: () => ({ dispatch: [1, 2, 3].map(prNumber => ({ kind: 'review', prNumber })), refusals: [] }),
      dispatch, holdReconcile: () => [], tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [],
      acquirableLanes: () => 40 });
    expect({ left: leftBeforeTick, dispatched: tick.dispatched.length, deferred: tick.deferredForCap })
      .toEqual({ left: 0, dispatched: 0, deferred: 3 });
    expect(dispatch).not.toHaveBeenCalled();
  });

  it.each(['--openssl-config', '--icu-data-dir', '--redirect-warnings', '--diagnostic-dir'])
  ('skips the value of %s before locating the entrypoint', async flag => {
    const { liveReviewRoundBudget } = await import('../review-daemon.mjs');
    const root = mkdtempSync(join(tmpdir(), 'review-node-options-'));
    const config = join(root, 'openssl.cnf');
    writeFileSync(config, '');
    try {
      for (const option of [`${flag} ${config}`, `${flag} "${config}"`, `${flag}='${config}'`,
        `${flag}=${config}`, `${flag.replaceAll('-', '_').replace(/^__/, '--')} ${config}`]) {
        const commands = [1, 2, 3].map(pr =>
          `${100 + pr} 1 node ${option} scripts/operations/review-loop-cli.mjs --pr=${pr}`);
        expect(liveReviewRoundBudget({ env: { WE_REVIEW_MAX_LIVE_ROUNDS: '3' },
          listCommands: () => commands.join('\n') }), option).toMatchObject({ live: 3, left: 0 });
        // Unquoted output paths may not exist yet: they cannot disambiguate a verifier entrypoint from
        // a script-looking fragment inside the value. Explicit quotes can disambiguate either kind.
        const ambiguousOutput = ['--redirect-warnings', '--diagnostic-dir'].includes(flag) && !/["']/.test(option);
        expect(liveReviewRoundBudget({ env: { WE_REVIEW_MAX_LIVE_ROUNDS: '3' },
          listCommands: () => `node ${option} ${join(process.cwd(), 'scripts/verify-lane.mjs')} --files=scripts/operations/review-loop-cli.mjs` }),
        option).toMatchObject(ambiguousOutput ? { left: 0, reason: expect.stringContaining('unknown') } : { live: 0, left: 3 });
      }
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it.each(['--future-value /tmp/openssl.cnf', '--logfile /tmp/v8.log', '--future-value=/tmp/with space/config.cnf'])
  ('holds dispatch when an unknown option could hide the script: %s', async option => {
    const { liveReviewRoundBudget } = await import('../review-daemon.mjs');
    expect(liveReviewRoundBudget({ env: { WE_REVIEW_MAX_LIVE_ROUNDS: '3' },
      listCommands: () => `node ${option} scripts/operations/review-loop-cli.mjs` }))
      .toMatchObject({ left: 0, reason: expect.stringContaining('unknown') });
    expect(liveReviewRoundBudget({ env: { WE_REVIEW_MAX_LIVE_ROUNDS: '3' },
      listCommands: () => `node ${option} scripts/verify-lane.mjs` })).toMatchObject({ live: 0, left: 3 });
  });

  it.each(['--no-warnings', '--inspect=127.0.0.1:9229', '--enable-source-maps --max-old-space-size 4096',
    '--trace-gc', '--dns-result-order ipv4first --unhandled-rejections strict'])
  ('distinguishes reviews from verifier arguments after known options: %s', async option => {
    const { liveReviewRoundBudget } = await import('../review-daemon.mjs');
    for (const [entry, live] of [['scripts/operations/review-job.mjs', 1], ['scripts/verify-lane.mjs', 0]]) {
      expect(liveReviewRoundBudget({ env: { WE_REVIEW_MAX_LIVE_ROUNDS: '3' },
        listCommands: () => `node ${option} ${join(process.cwd(), entry)} --files=scripts/operations/review-loop-cli.mjs` }))
        .toMatchObject({ live, left: 3 - live });
    }
  });

  it('resolves flattened spaced option paths and holds ambiguous text values', async () => {
    const { liveReviewRoundBudget } = await import('../review-daemon.mjs');
    const root = mkdtempSync(join(tmpdir(), 'review-option-spaces-'));
    const config = join(root, 'config dir', 'openssl.js');
    mkdirSync(join(root, 'config dir'));
    writeFileSync(config, '');
    const budget = option => liveReviewRoundBudget({ env: { WE_REVIEW_MAX_LIVE_ROUNDS: '3' },
      listCommands: () => [1, 2, 3].map(pr =>
        `${100 + pr} 1 node ${option} scripts/operations/review-loop-cli.mjs --pr=${pr}`).join('\n') });
    try {
      for (const option of [`--openssl-config ${config}`, `--openssl-config=${config}`,
        `--icu-data-dir ${join(root, 'config dir')}`, `--openssl-config "${config}"`]) {
        expect(budget(option), option).toMatchObject({ live: 3, left: 0 });
      }
      // A prefix that also exists makes the flattened value impossible to recover with certainty.
      writeFileSync(join(root, 'config'), '');
      expect(budget(`--openssl-config ${config}`)).toMatchObject({ left: 0, reason: expect.stringContaining('unknown') });
      expect(liveReviewRoundBudget({ env: { WE_REVIEW_MAX_LIVE_ROUNDS: '3' },
        listCommands: () => `node --openssl-config ${config} scripts/verify-lane.mjs` }))
        .toMatchObject({ live: 0, left: 3 });
      for (const option of ['--openssl-config ./config dir/openssl.js', '--title worker dir/worker.js',
        '--conditions custom dir/condition.js', '--conditions custom -e', '--conditions /tmp -e',
        '--openssl-config ./config -e /openssl.cnf', '--conditions custom --require',
        '--redirect-warnings /tmp -e']) {
        expect(budget(option), option).toMatchObject({ left: 0, reason: expect.stringContaining('unknown') });
      }
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it('does not deduplicate a job whose condition contains a loop filename', async () => {
    const { liveReviewRoundBudget } = await import('../review-daemon.mjs');
    expect(liveReviewRoundBudget({ env: { WE_REVIEW_MAX_LIVE_ROUNDS: '2' }, listCommands: () => [
      '101 1 node scripts/operations/review-job.mjs',
      '102 101 node --conditions custom fake/review-loop-cli.mjs scripts/operations/review-job.mjs',
    ].join('\n') })).toMatchObject({ left: 0, reason: expect.stringContaining('unknown') });
  });
});

describe('hasStaleMainRefusal', () => {
  const staleMessage = () => {
    let message = null;
    try { assertMainNotStale('/repo', () => ({ action: 'warn', reason: 'diverged', behind: 1, ahead: 5, dirty: false })); }
    catch (e) { message = e.message; }
    return message;
  };
  it('true when a per-PR dispatch failed with the real assertMainNotStale refusal message', () => {
    expect(hasStaleMainRefusal({ failed: [{ prNumber: 42, repo: 'web-everything/web-everything', error: staleMessage() }] })).toBe(true);
  });
  it('true when a WHOLE-REPO tick failed with it (forEachRepo\'s own {repo, error} capture)', () => {
    expect(hasStaleMainRefusal({ repos: [{ repo: 'plateauapp/plateau-app', error: staleMessage() }] })).toBe(true);
  });
  it('false for an ordinary, unrelated failure in either shape', () => {
    expect(hasStaleMainRefusal({ failed: [{ prNumber: 1, error: 'gh: rate limited' }] })).toBe(false);
    expect(hasStaleMainRefusal({ repos: [{ repo: 'x', error: 'ENOTFOUND' }] })).toBe(false);
  });
  it('false with nothing failed, or a missing/malformed result', () => {
    expect(hasStaleMainRefusal({ failed: [], repos: [] })).toBe(false);
    expect(hasStaleMainRefusal({})).toBe(false);
    expect(hasStaleMainRefusal(undefined)).toBe(false);
  });
});

describe('runDaemonLoop — the pure control flow', () => {
  it('requires a tickOnce effect', async () => {
    await expect(runDaemonLoop({})).rejects.toThrow(/requires a tickOnce effect/);
  });

  it('ticks, sleeps between ticks, and stops at maxTicks', async () => {
    const sleep = vi.fn(async () => {});
    const tickOnce = vi.fn(async () => ({ reviewsOwed: 0 }));
    const out = await runDaemonLoop({ tickOnce, sleep, maxTicks: 3 });
    expect(tickOnce).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenCalledTimes(2);
    expect(out).toEqual({ ticks: 3, stoppedReason: 'max-ticks' });
  });

  it('a failing tick is isolated — reported via onTickError, never fatal', async () => {
    const onTickError = vi.fn();
    let n = 0;
    const tickOnce = vi.fn(async () => { n += 1; if (n === 1) throw new Error('gh hiccup'); return {}; });
    const out = await runDaemonLoop({ tickOnce, sleep: async () => {}, onTickError, maxTicks: 2 });
    expect(onTickError).toHaveBeenCalledTimes(1);
    expect(out).toEqual({ ticks: 2, stoppedReason: 'max-ticks' });
  });

  it('a lost heartbeat stops the loop immediately', async () => {
    let hb = 0;
    const heartbeat = vi.fn(async () => { hb += 1; return hb < 2; });
    const sleep = vi.fn(async () => {});
    const out = await runDaemonLoop({ tickOnce: async () => ({}), sleep, heartbeat, maxTicks: Infinity });
    expect(sleep).toHaveBeenCalledTimes(1);
    expect(out).toEqual({ ticks: 2, stoppedReason: 'lease-lost' });
  });
});

describe('runReviewTick — stale status sweep', () => {
  const repo = 'web-everything/web-everything';
  const cleanPr = { number: 10, mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN',
    statusCheckRollup: [{ name: 'test', status: 'COMPLETED', conclusion: 'SUCCESS' }],
    labels: [{ name: 'status:conflict' }, { name: 'review:accepted' }] };
  const plan = { dispatch: [{ kind: 'review', prNumber: 11 }], refusals: [],
    notes: [{ kind: 'nothing-owed', prNumber: 10 }] };
  const base = {
    repo, reconcile: () => plan, readPrs: () => [cleanPr], readAgents: () => [],
    holdReconcile: () => [], tagRound: () => {}, statusCandidates: () => [],
  };

  it('tags a resolved conflict before dispatch, forwards planner facts, and does not write twice', () => {
    const order = [];
    const provider = { ensureLabel: vi.fn(), setLabels: vi.fn(() => order.push('write')) };
    const tagStatus = vi.fn(opts => {
      order.push('tag');
      return tagReviewStatus({ ...opts, provider, readFixClaim: () => null,
        requiredChecks: ['test'], prStatusSettings: {}, signalFix: () => {} });
    });
    const out = runReviewTick({ ...base, tagStatus,
      dispatch: () => { order.push('dispatch'); return { agentId: 'review-11' }; } });
    expect(order).toEqual(['tag', 'write', 'dispatch']);
    expect(tagStatus.mock.calls[0][0]).toMatchObject({ pr: 10, repo, agents: [],
      defaultBranch: 'main', prState: cleanPr, currentLabels: cleanPr.labels,
      isDraft: false, mergeConflicted: false, planRows: plan.notes });
    expect(out.staleStatusSwept).toEqual([10]);
    expect(out.staleConflictStatusCleared).toEqual([10]);
    expect(provider.setLabels).toHaveBeenCalledTimes(1);
    expect(provider.setLabels).toHaveBeenCalledWith(repo, 10, {
      add: 'status:ready-to-merge', remove: ['status:conflict'],
    });
    // PR 10 was swept and not dispatched, so the end-of-tick pass skips it: tagged once per tick.
    expect(tagStatus).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['status:ready-to-merge', ['review:changes'], 'status:sent-back-review'],
    ['status:awaiting-base', ['review:accepted'], 'status:ready-to-merge'],
  ])('refreshes stale %s before dispatch', (stale, reviewLabels, desired) => {
    const prState = { ...cleanPr, labels: [stale, ...reviewLabels] };
    const provider = { ensureLabel: vi.fn(), setLabels: vi.fn() };
    const tagStatus = opts => tagReviewStatus({ ...opts, provider, readFixClaim: () => null,
      requiredChecks: ['test'], prStatusSettings: {}, signalFix: () => {} });
    const out = runReviewTick({ ...base, readPrs: () => [prState], tagStatus,
      dispatch: () => {
        expect(provider.setLabels).toHaveBeenCalledTimes(1);
        expect(provider.setLabels).toHaveBeenCalledWith(repo, 10, {
          add: desired, remove: [stale],
        });
        return { agentId: 'review-11' };
      } });
    expect(out.failed).toEqual([]);
    expect(provider.setLabels).toHaveBeenCalledTimes(1);
    expect(out.staleStatusSwept).toEqual([10]);
    expect(out.staleConflictStatusCleared).toEqual([]);
  });

  it('does not write or report an already-correct status', () => {
    const prState = { ...cleanPr, labels: ['review:changes', 'status:sent-back-review'] };
    const provider = { ensureLabel: vi.fn(), setLabels: vi.fn() };
    const tagStatus = vi.fn(opts => tagReviewStatus({ ...opts, provider, readFixClaim: () => null,
      requiredChecks: ['test'], prStatusSettings: {}, signalFix: () => {} }));
    const out = runReviewTick({ ...base, readPrs: () => [prState], tagStatus,
      dispatch: () => {
        expect(tagStatus).toHaveBeenCalledOnce();
        expect(provider.setLabels).not.toHaveBeenCalled();
        return {};
      } });
    expect(out.failed).toEqual([]);
    expect(provider.setLabels).not.toHaveBeenCalled();
    expect(out.staleStatusSwept).toEqual([]);
    expect(out.staleConflictStatusCleared).toEqual([]);
  });

  it.each([
    { mergeStateStatus: 'DIRTY' },
    { mergeable: 'CONFLICTING' },
    { labels: ['status:conflict', 'merge-status:conflicting'] },
  ])('leaves a still-conflicting PR to the later loop: %j', conflict => {
    const order = [];
    const tagStatus = vi.fn(() => { order.push('tag'); });
    const out = runReviewTick({ ...base, readPrs: () => [{ ...cleanPr, ...conflict }], tagStatus,
      dispatch: () => { order.push('dispatch'); return {}; } });
    expect(out.staleStatusSwept).toEqual([]);
    expect(out.staleConflictStatusCleared).toEqual([]);
    expect(order).toEqual(['dispatch', 'tag']);
    expect(tagStatus).toHaveBeenCalledOnce();
  });

  it('logs a one-line cause for both sweep and later-loop failures without failing the tick', () => {
    const log = vi.fn();
    const dispatch = vi.fn(() => ({}));
    const out = runReviewTick({ ...base, dispatch, log,
      tagStatus: () => { throw new Error('label API down\nextra details'); } });
    expect(dispatch).toHaveBeenCalledOnce();
    expect(out.reconcileError).toBeNull();
    expect(out.staleStatusSwept).toEqual([]);
    expect(out.staleConflictStatusCleared).toEqual([]);
    expect(log.mock.calls).toEqual([
      [`review-daemon: ${repo}#10 status sweep skipped: label API down`],
      [`review-daemon: ${repo}#10 status tag failed: label API down`],
    ]);
  });

  it('preserves malformed entries and still sweeps the other PRs without throwing', () => {
    const malformed = [null, { number: 1, labels: null }];
    const otherPr = { ...cleanPr, number: 12 };
    const log = vi.fn();
    const onPlan = vi.fn();
    const tagStatus = vi.fn(() => ({ removed: ['status:conflict'], prStatus: 'status:ready-to-merge' }));
    let out;
    expect(() => {
      out = runReviewTick({ ...base, reconcile: () => ({ dispatch: [], refusals: [], notes: [] }),
        readPrs: () => [cleanPr, ...malformed, otherPr], tagStatus, log, onPlan });
    }).not.toThrow();
    expect(out.staleStatusSwept).toEqual([10, 12]);
    expect(tagStatus.mock.calls.map(([opts]) => opts.pr)).toEqual([10, 12]);
    const snapshot = onPlan.mock.calls[0][0].rawPrs;
    expect(snapshot[1]).toBe(malformed[0]);
    expect(snapshot[2]).toBe(malformed[1]);
    expect(log.mock.calls.map(([line]) => line)).toEqual([
      expect.stringMatching(/^review-daemon: web-everything\/web-everything#\? status sweep skipped: .+/),
      expect.stringMatching(/^review-daemon: web-everything\/web-everything#1 status sweep skipped: .+/),
    ]);
  });
});

describe('runReviewTick — the per-tick sequence', () => {
  const owedPlan = (entries, refusals = []) => ({ dispatch: entries, refusals });

  it('forwards the PR snapshot escalation and statute paths to the review session launcher', () => {
    const dispatch = vi.fn(() => ({ agentId: 'review-agent' }));
    runReviewTick({
      readAgents: () => [],
      readPrs: () => [{ number: 10, body: '## Escalation reason\n\n- statute',
        files: [{ path: 'docs/agent/platform-decisions.md' }] }],
      reconcile: () => owedPlan([{ kind: 'review', prNumber: 10 }]),
      dispatch, tagRound: vi.fn(), tagStatus: vi.fn(), statusCandidates: () => [],
    });
    expect(dispatch).toHaveBeenCalledWith({ pr: 10, repo: 'web-everything/web-everything',
      escalationReason: ['statute'], scopePaths: ['docs/agent/platform-decisions.md'] });
  });

  it('dispatches every review-kind entry, tags its round, and ignores non-review kinds', () => {
    const reconcile = vi.fn(() => owedPlan([
      { kind: 'review', prNumber: 10, attempts: 1 },
      { kind: 'fix', prNumber: 11 }, // not this daemon's job
    ]));
    const dispatch = vi.fn(({ pr }) => ({ agentId: `agent-${pr}` }));
    const tagRound = vi.fn();
    const tagStatus = vi.fn();
    const out = runReviewTick({ reconcile, dispatch, tagRound, tagStatus, statusCandidates: () => [], now: () => 7 });
    expect(dispatch).toHaveBeenCalledTimes(1);
    // No PR file snapshot is available: unknown scope must retain high-care routing.
    expect(dispatch).toHaveBeenCalledWith({ pr: 10, repo: 'web-everything/web-everything', escalationReason: [], scopePaths: [], careLevel: 'high' });
    expect(tagRound).toHaveBeenCalledWith({ pr: 10, repo: expect.any(String), round: 2 }); // attempts+1
    expect(out).toEqual({
      reviewsOwed: 1, dispatched: [{ prNumber: 10, agentId: 'agent-10' }], failed: [], notStarted: [], refusals: 0,
      pendingNotDispatched: [], reconcileError: null, deferredForLanes: 0, deferredForCap: 0, deferredForCapReason: null, deferredForAuth: 0, deferredForHost: 0, authPaused: false, authPauseReason: null,
      staleStatusSwept: [], staleConflictStatusCleared: [],
      holdReconcile: [], holdReconcileError: null, liveProcessPrs: [], operatorHolds: { observedAt: 7, holds: [] },
    });
  });

  // x26lw6u — the job dispatch: the row carries the mode and the job pid, and a declined start (a live job
  // already on the PR, or the lane cool-off) is reported as skipped with no round tag, never as dispatched.
  // Live-caught 2026-09-25 on the daemon overlay: the first cut named this field `skipped`, which collides with
  // withSelfSync's own `{skipped: true}` whole-tick shape and crashed onTick ("boolean true is not iterable").
  it('onTick survives withSelfSync\'s skipped-tick shape ({skipped: true})', () => {
    const lines = [];
    const fx = buildCliDaemonEffects({ owner: 'o', log: { error: (l) => lines.push(l) }, reapSessions: () => null, runReview: () => ({}) });
    expect(() => fx.onTick({ skipped: true, reason: 'tick-in-progress', repos: [], dispatched: [], failed: [], refusals: [], reconcileFailed: [], reviewsOwed: 0 })).not.toThrow();
  });

  it('a job dispatch records mode + jobPid; a skipped job start gets no round tag and lands in notStarted', () => {
    const reconcile = vi.fn(() => owedPlan([{ kind: 'review', prNumber: 10, attempts: 0 }, { kind: 'review', prNumber: 20, attempts: 0 }]));
    const dispatch = vi.fn(({ pr }) => (pr === 10
      ? { mode: 'job', agentId: null, jobPid: 4242 }
      : { mode: 'job', agentId: null, jobPid: 77, skipped: 'live-job' }));
    const tagRound = vi.fn();
    const out = runReviewTick({ reconcile, dispatch, tagRound, tagStatus: () => {}, statusCandidates: () => [] });
    expect(out.dispatched).toEqual([{ prNumber: 10, agentId: null, mode: 'job', jobPid: 4242 }]);
    expect(out.notStarted).toEqual([{ prNumber: 20, reason: 'live-job' }]);
    expect(tagRound).toHaveBeenCalledTimes(1);
    expect(tagRound).toHaveBeenCalledWith(expect.objectContaining({ pr: 10 }));
  });

  it('a failed dispatch is isolated: no round tag, recorded in failed, does not stop the tick', () => {
    const reconcile = vi.fn(() => owedPlan([{ kind: 'review', prNumber: 10, attempts: 0 }, { kind: 'review', prNumber: 20, attempts: 0 }]));
    const dispatch = vi.fn(({ pr }) => { if (pr === 10) throw new Error('checkout stale'); return { agentId: 'a20' }; });
    const tagRound = vi.fn();
    const out = runReviewTick({ reconcile, dispatch, tagRound, tagStatus: () => {}, statusCandidates: () => [] });
    expect(tagRound).toHaveBeenCalledTimes(1);
    expect(tagRound).toHaveBeenCalledWith(expect.objectContaining({ pr: 20 }));
    expect(out.failed).toEqual([{ prNumber: 10, error: 'checkout stale' }]);
    expect(out.dispatched).toEqual([{ prNumber: 20, agentId: 'a20' }]);
  });

  it('a failing tag (round or status) never fails the tick — cosmetic only', () => {
    const reconcile = vi.fn(() => owedPlan([{ kind: 'review', prNumber: 10, attempts: 0 }]));
    const dispatch = vi.fn(() => ({ agentId: 'a10' }));
    const tagRound = vi.fn(() => { throw new Error('gh label API down'); });
    const tagStatus = vi.fn(() => { throw new Error('gh label API down'); });
    const out = runReviewTick({ reconcile, dispatch, tagRound, tagStatus, statusCandidates: (r) => r });
    expect(out.dispatched).toEqual([{ prNumber: 10, agentId: 'a10' }]);
    expect(out.failed).toEqual([]);
  });

  it('status candidates cover both the reviews owed and non-nothing-owed refusals (via the injected selector)', () => {
    const reviews = [{ kind: 'review', prNumber: 10, attempts: 0 }];
    const refusals = [{ kind: 'needs-human', prNumber: 30 }];
    const reconcile = vi.fn(() => owedPlan(reviews, refusals));
    const statusCandidates = vi.fn((r, ref) => [...r, ...ref]);
    const tagStatus = vi.fn();
    runReviewTick({ reconcile, dispatch: () => ({ agentId: 'a' }), tagRound: () => {}, tagStatus, statusCandidates });
    expect(statusCandidates).toHaveBeenCalledWith(reviews, refusals, [], []);
    expect(tagStatus).toHaveBeenCalledTimes(2);
  });

  // Live-caught 2026-09-22, #xli631k: a PR owed a FIX (not a review) used to never reach statusCandidates at
  // all, so review-status:reviewing sat stale once its review session finished (PR #2472, ~2h stale).
  it('fix-kind dispatch entries reach statusCandidates as its own third argument, not silently dropped', () => {
    const reviews = [{ kind: 'review', prNumber: 10, attempts: 0 }];
    const fixes = [{ kind: 'fix', prNumber: 20, attempts: 1 }];
    const reconcile = vi.fn(() => owedPlan([...reviews, ...fixes], []));
    const statusCandidates = vi.fn(() => []);
    runReviewTick({ reconcile, dispatch: () => ({ agentId: 'a' }), tagRound: () => {}, tagStatus: () => {}, statusCandidates });
    expect(statusCandidates).toHaveBeenCalledWith(reviews, [], fixes, []);
  });

  // Live-caught 2026-09-26, PR #2742, card xg790dh: same shape as the fix-owed miss above — a PR owed a
  // CI-HEAL (not a fix) used to never reach statusCandidates at all either.
  it('ci-heal-kind dispatch entries reach statusCandidates as its own fourth argument, not silently dropped', () => {
    const reviews = [{ kind: 'review', prNumber: 10, attempts: 0 }];
    const ciHeals = [{ kind: 'ci-heal', prNumber: 2742, attempts: 0 }];
    const reconcile = vi.fn(() => owedPlan([...reviews, ...ciHeals], []));
    const statusCandidates = vi.fn(() => []);
    runReviewTick({ reconcile, dispatch: () => ({ agentId: 'a' }), tagRound: () => {}, tagStatus: () => {}, statusCandidates });
    expect(statusCandidates).toHaveBeenCalledWith(reviews, [], [], ciHeals);
  });

  it('an agent id missing from the dispatch result records null, not undefined or a throw', () => {
    const reconcile = vi.fn(() => owedPlan([{ kind: 'review', prNumber: 10, attempts: 0 }]));
    const out = runReviewTick({ reconcile, dispatch: () => ({}), tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [] });
    expect(out.dispatched).toEqual([{ prNumber: 10, agentId: null }]);
  });

  it('no reviews owed → dispatches nothing, still runs the status sweep', () => {
    const reconcile = vi.fn(() => owedPlan([], [{ kind: 'ci-red', prNumber: 40 }]));
    const tagStatus = vi.fn();
    const out = runReviewTick({ reconcile, dispatch: () => { throw new Error('should not be called'); }, tagRound: () => {}, tagStatus, statusCandidates: (r, ref) => ref });
    expect(out).toMatchObject({ reviewsOwed: 0, dispatched: [], failed: [], refusals: 1 });
    expect(tagStatus).toHaveBeenCalledTimes(1);
  });

  // Live-caught 2026-09-26, PR web-everything/web-everything#2711, card x8who76 — END-TO-END with #2711's REAL label
  // sequence and the REAL `selectStatusCandidates`/`tagReviewStatus` (only the `gh` provider is faked): #2711
  // got `review:accepted` + `ready-to-merge` (phase `queued` → `classifyPr`), which `reconcile-pass.mjs`'s real
  // `runReconcilePass` refuses as `nothing-owed` — NOT a review/fix dispatch entry, and (before this fix)
  // silently dropped by `selectStatusCandidates`'s own `nothing-owed` exclusion. No `review-<pr>`/`fix-<pr>`
  // session or job was live (the review job had already finished; `review-2711.log` was the only thing left in
  // `.operations/review-jobs/`), yet `review-status:reviewing` (added while the review round was still live)
  // sat on the PR uncleared — "accepted AND reviewing" at once. This proves the daemon's real per-tick wiring,
  // not just the pure `selectStatusCandidates`/`tagReviewStatus` units in isolation.
  // PR #4779 review round 5: the `status:*` label was only written for PRs `statusCandidates` returned, so a PR
  // with no planner row this tick (accepted, or parked with a person) kept a stale `status:*` label forever.
  it('a PR with no planner row still ends the tick with exactly one correct status:* label (stale ones removed)', () => {
    const reconcile = vi.fn(() => ({ dispatch: [], refusals: [], notes: [] }));
    const readPrs = () => [
      { number: 4800, labels: [{ name: 'review:accepted' }, { name: 'status:awaiting-review' }],
        statusCheckRollup: [{ name: 'test', status: 'COMPLETED', conclusion: 'SUCCESS' }] },
      { number: 4801, labels: [{ name: 'review:human' }, { name: 'status:fixing' }] },
      { number: 4802, labels: [{ name: 'review:human' }] }, // nothing to show, nothing stale: no write
    ];
    const setLabelsCalls = [];
    const fakeProvider = {
      readLabels: () => { throw new Error('must use the shared currentLabels, never re-read'); },
      ensureLabel: () => {},
      setLabels: (repo, pr, spec) => setLabelsCalls.push({ pr, spec }),
    };
    runReviewTick({
      reconcile, readPrs, readAgents: () => [],
      tagStatus: (opts) => tagReviewStatus({ ...opts, provider: fakeProvider, readFixClaim: () => null, requiredChecks: ['test'] }),
      dispatch: () => { throw new Error('nothing owed'); }, tagRound: () => {},
    });
    expect(setLabelsCalls).toEqual([
      { pr: 4800, spec: { add: 'status:ready-to-merge', remove: ['status:awaiting-review'] } },
      { pr: 4801, spec: { add: undefined, remove: ['status:fixing'] } },
    ]);
  });

  it('#2711: a PR that just went from review-owed to accepted+ready-to-merge gets review-status:reviewing cleared within one tick', () => {
    const pr2711Labels = [
      { name: 'review:accepted' }, { name: 'ready-to-merge' },
      { name: 'review-round:2' }, { name: 'review-status:reviewing' }, { name: 'checking' },
    ];
    const reconcile = vi.fn(() => ({
      dispatch: [],
      refusals: [{ kind: 'nothing-owed', prNumber: 2711, phase: 'queued' }],
    }));
    const readPrs = () => [{ number: 2711, labels: pr2711Labels }];
    // No `review-2711`/`fix-2711` row at all — the job already finished and its record was already removed
    // (`listAgentsWithReviewJobs`'s own "a dead/absent job must not keep a PR looking busy forever" contract).
    const readAgents = () => [];
    const setLabelsCalls = [];
    const fakeProvider = {
      readLabels: () => { throw new Error('must use the shared currentLabels, never re-read'); },
      ensureLabel: () => {},
      setLabels: (repo, pr, spec) => setLabelsCalls.push({ repo, pr, spec }),
    };
    const tagStatus = (opts) => tagReviewStatus({ ...opts, provider: fakeProvider });
    const out = runReviewTick({
      reconcile, readPrs, readAgents, tagStatus,
      dispatch: () => { throw new Error('nothing should be dispatched — #2711 owes nothing'); },
      tagRound: () => { throw new Error('no round tag on a non-dispatched PR'); },
    });
    expect(out.reviewsOwed).toBe(0);
    expect(out.dispatched).toEqual([]);
    expect(reviewStatusCalls(setLabelsCalls)).toEqual([
      { repo: 'web-everything/web-everything', pr: 2711, spec: { add: undefined, remove: ['review-status:reviewing'] } },
    ]);
  });

  // Live-caught 2026-09-26, PR web-everything/web-everything#2742, card xg790dh — END-TO-END with #2742's REAL label
  // sequence and the REAL `selectStatusCandidates`/`tagReviewStatus` (only the `gh` provider is faked): #2742's
  // `fix-2742` session finished (`state: 'done'`, idle 11+ min) and its re-push then went CI-red (`ci:failed`),
  // so `reconcile-pass.mjs`'s real `runReconcilePass` now dispatches a `kind:'ci-heal'` entry for it — NOT a
  // review/fix dispatch, and (before this fix) `kind:'ci-heal'` matched neither `reviews` nor `fixes` in
  // `runReviewTick`'s own filters, so it never reached `selectStatusCandidates` at all.
  // `review-status:fixing` (added while the fix was genuinely live) sat stale — the operator read "fixing" on a
  // PR nothing was actually touching.
  it('#2742: a PR that just went from fix-owed to ci-heal-owed gets review-status:fixing cleared (no ci-heal session live yet)', () => {
    const pr2742Labels = [
      { name: 'review:pending' }, { name: 'ci:failed' },
      { name: 'review-round:1' }, { name: 'review-status:fixing' },
    ];
    const reconcile = vi.fn(() => ({
      dispatch: [{ kind: 'ci-heal', prNumber: 2742, attempts: 0 }],
      refusals: [],
    }));
    const readPrs = () => [{ number: 2742, labels: pr2742Labels }];
    // The fix session finished (`state: 'done'`) — not live, and no `ci-heal-2742` session has started yet.
    const readAgents = () => [{ name: 'fix-2742', state: 'done' }];
    const setLabelsCalls = [];
    const fakeProvider = {
      readLabels: () => { throw new Error('must use the shared currentLabels, never re-read'); },
      ensureLabel: () => {},
      setLabels: (repo, pr, spec) => setLabelsCalls.push({ repo, pr, spec }),
    };
    const tagStatus = (opts) => tagReviewStatus({ ...opts, provider: fakeProvider });
    const out = runReviewTick({
      reconcile, readPrs, readAgents, tagStatus,
      dispatch: () => { throw new Error('runReviewTick never dispatches a ci-heal itself'); },
      tagRound: () => { throw new Error('no round tag on a non-review dispatch'); },
    });
    expect(out.reviewsOwed).toBe(0);
    expect(out.dispatched).toEqual([]);
    expect(reviewStatusCalls(setLabelsCalls)).toEqual([
      { repo: 'web-everything/web-everything', pr: 2742, spec: { add: undefined, remove: ['review-status:fixing'] } },
    ]);
  });

  it('#2742 follow-on: once a live ci-heal-2742 session actually starts, the status flips straight to healing-ci', () => {
    const pr2742Labels = [
      { name: 'review:pending' }, { name: 'ci:failed' },
      { name: 'review-round:1' }, { name: 'review-status:fixing' },
    ];
    const reconcile = vi.fn(() => ({
      dispatch: [{ kind: 'ci-heal', prNumber: 2742, attempts: 0 }],
      refusals: [],
    }));
    const readPrs = () => [{ number: 2742, labels: pr2742Labels }];
    const readAgents = () => [{ name: 'fix-2742', state: 'done' }, { name: 'ci-heal-2742', state: 'working' }];
    const setLabelsCalls = [];
    const fakeProvider = {
      readLabels: () => { throw new Error('must use the shared currentLabels, never re-read'); },
      ensureLabel: () => {},
      setLabels: (repo, pr, spec) => setLabelsCalls.push({ repo, pr, spec }),
    };
    const tagStatus = (opts) => tagReviewStatus({ ...opts, provider: fakeProvider });
    runReviewTick({
      reconcile, readPrs, readAgents, tagStatus,
      dispatch: () => { throw new Error('runReviewTick never dispatches a ci-heal itself'); },
      tagRound: () => { throw new Error('no round tag on a non-review dispatch'); },
    });
    expect(reviewStatusCalls(setLabelsCalls)).toEqual([
      { repo: 'web-everything/web-everything', pr: 2742, spec: { add: 'review-status:healing-ci', remove: ['review-status:fixing'] } },
    ]);
  });

  // draft-first PRs (operator-approved 2026-09-27) — a draft PR's own `isDraft` field, carried on the SAME
  // `rawPrs` snapshot this tick already reads, must reach `tagStatus` so the operator sees
  // `review-status:awaiting-ci` instead of no label at all. No dispatch happens (reconcile-core.mjs refuses
  // `draft`, not owed a review) — this test pins the LABEL WIRING, not reconcile-core's own dispatch logic
  // (that is `reconcile-core.test.mjs`'s job).
  it('draft-first PRs: a draft PR refused `draft` gets tagged review-status:awaiting-ci, with no gh re-read of isDraft', () => {
    const reconcile = vi.fn(() => ({
      dispatch: [],
      refusals: [{ kind: 'draft', prNumber: 3001 }],
    }));
    const readPrs = () => [{ number: 3001, labels: [{ name: 'review:pending' }], isDraft: true }];
    const readAgents = () => [];
    const setLabelsCalls = [];
    const fakeProvider = {
      readLabels: () => { throw new Error('must use the shared currentLabels, never re-read'); },
      ensureLabel: () => {},
      setLabels: (repo, pr, spec) => setLabelsCalls.push({ repo, pr, spec }),
    };
    const tagStatus = (opts) => tagReviewStatus({ ...opts, provider: fakeProvider });
    const out = runReviewTick({
      reconcile, readPrs, readAgents, tagStatus,
      dispatch: () => { throw new Error('a draft PR is never dispatched a review'); },
      tagRound: () => { throw new Error('no round tag on a non-dispatched PR'); },
    });
    expect(out.dispatched).toEqual([]);
    expect(reviewStatusCalls(setLabelsCalls)).toEqual([
      { repo: 'web-everything/web-everything', pr: 3001, spec: { add: 'review-status:awaiting-ci', remove: [] } },
    ]);
  });
});

describe('CLI red-team reserve wiring', () => {
  const repo = 'web-everything/web-everything';
  const head = 'a'.repeat(40);
  const entries = (count, blocked) => Array.from({ length: count }, (_, i) => ({
    key: `${repo}#${i + 1}`, repo, pr: i + 1, head, enqueuedAt: 1, attempts: 0,
    ...(blocked ? { blocked, blockedReason: 'fixture evidence' } : {}),
  }));
  const live = ({ pr }) => ({ number: pr, state: 'OPEN', isDraft: false,
    headRefOid: head, labels: ['red-team:pending'], comments: [], reviews: [] });
  async function fixture(seed, check) {
    vi.resetModules(); // A fresh daemon must restore its production queue on its first tick.
    const directory = mkdtempSync(join(tmpdir(), 'review-reserve-'));
    const file = join(directory, 'queue.json');
    writeFileSync(file, JSON.stringify(seed));
    vi.stubEnv('WE_RED_TEAM_QUEUE_FILE', file);
    vi.stubEnv('WE_RED_TEAM_DISPATCH_QUEUE', 'on');
    vi.stubEnv('WE_REVIEW_MAX_LIVE_ROUNDS', '8');
    vi.stubEnv('WE_REVIEW_RED_TEAM_ON_SKIP', '1');
    vi.stubEnv('WE_RED_TEAM_QUEUE_MIN_CONCURRENT', '0');
    try {
      const daemon = await import('../review-daemon.mjs');
      const log = { error: vi.fn() };
      const opts = extra => daemon.cliReviewTickOpts({ log, readLivePr: live, listCommands: () => '', ...extra });
      await check({ daemon, opts, log });
    } finally {
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
      rmSync(directory, { recursive: true, force: true });
    }
  }

  it('restores the production queue before computing the first CLI tick reserve', async () => {
    await fixture(entries(3), ({ opts }) => {
      const readLivePr = vi.fn(live);
      const production = opts({ readLivePr });
      expect(production.liveReviewBudget).toMatchObject({ reserve: 3, left: 8 });
      production.reconcileRedTeamQueue();
      expect(readLivePr).toHaveBeenCalledTimes(3);
      expect(production.liveReviewBudget.reserve).toBe(3);
    });
  });

  it.each([undefined, 'planner-skip', 'review-unfinished'])('lends back the reserve for an empty or blocked-only queue (%s)', async blocked => {
    await fixture(blocked ? entries(6, blocked) : [], ({ opts }) => {
      const production = opts();
      production.reconcileRedTeamQueue();
      expect(production.liveReviewBudget).toMatchObject({ reserve: 0, left: 8 });
      expect(production.liveReviewBudget.reason).not.toContain('red-team reserve');
    });
  });

  it('uses reconciled runnable heads, excluding terminal and unreadable entries on the same tick', async () => {
    await fixture([...entries(5), entries(6, 'planner-skip')[5], entries(7)[6]], ({ opts }) => {
      const production = opts({ readLivePr: ({ pr }) => pr === 1 ? { state: 'MERGED' }
        : pr === 2 ? { state: 'CLOSED' } : pr === 3 ? null
          : pr === 4 ? { ...live({ pr }), comments: null } : pr === 7 ? { ...live({ pr }), isDraft: true }
            : { ...live({ pr }), ...(pr === 6 ? { headRefOid: 'b'.repeat(40) } : {}) } });
      const budget = production.liveReviewBudget;
      expect(budget.reserve).toBe(4);
      budget.left = 5; // Reconciliation must not replenish the shared balance.
      production.reconcileRedTeamQueue();
      expect(budget).toMatchObject({ reserve: 2, left: 5 });
      expect(budget.reason).toContain('red-team reserve 2');
    });
  });

  it('lends back the reserve when inventory is incomplete or the queue is disabled', async () => {
    await fixture(entries(6), ({ opts }) => {
      const production = opts();
      production.reconcileRedTeamQueue({ inventoryComplete: false });
      expect(production.liveReviewBudget.reserve).toBe(0);
      production.reconcileRedTeamQueue();
      expect(production.liveReviewBudget.reserve).toBe(4);
      vi.stubEnv('WE_RED_TEAM_DISPATCH_QUEUE', 'off');
      expect(opts().liveReviewBudget.reserve).toBe(0);
    });
  });

  it('logs an unreadable queue once while lending the reserve back', async () => {
    await fixture(entries(6), async ({ opts, log }) => {
      const queueModule = await import('../../../scripts/lib/red-team-dispatch-queue.mjs');
      const create = queueModule.createRedTeamDispatchQueue;
      vi.spyOn(queueModule, 'createRedTeamDispatchQueue').mockImplementation(options => {
        const queue = create(options);
        queue.entries = () => { throw Error('queue entries unavailable'); };
        return queue;
      });
      const production = opts();
      expect(production.liveReviewBudget.reserve).toBe(0);
      expect(production.liveReviewBudget.reason).not.toContain('red-team reserve');
      expect(log.error.mock.calls.flat().filter(line => line.includes('reserve queue unreadable'))).toHaveLength(1);
    });
  });

  it('dispatches five of fifteen pending red-team PRs within two hours under sustained review load', async () => {
    await fixture(entries(15), async ({ daemon, opts }) => {
      const labels = await import('../../../scripts/lib/red-team-result-label-sync.mjs');
      vi.spyOn(labels, 'syncResultOnHeadLabels').mockImplementation(({ rawPrs }) => ({ rawPrs }));
      const catchUp = await import('../../../scripts/lib/red-team-gate-catchup.mjs');
      vi.spyOn(catchUp, 'runGateCatchUp').mockReturnValue({});
      const evidence = await import('../../../scripts/lib/drain-red-team-evidence.mjs');
      vi.spyOn(evidence, 'readDrainRedTeamEvidence').mockReturnValue({ recorded: false,
        loopPayload: { verdict: { verdict: 'accept' }, findings: { read: { netBasis: { rev: head } } } } });
      vi.spyOn(evidence, 'readRedTeamStatus').mockReturnValue(null);
      vi.spyOn(evidence, 'readRecoveryWitness').mockReturnValue({ rawWriter: { parsed: null } });
      const start = Date.parse('2026-11-20T12:00:00Z');
      let clock = start;
      let pid = 100;
      const jobs = [];
      const dispatched = new Map();
      const lastDispatch = new Map();
      const job = await import('../../../scripts/operations/review-job.mjs');
      vi.spyOn(job, 'dispatchReviewJob').mockImplementation(({ pr, redTeamOnly }) => {
        expect(redTeamOnly).toBe(true);
        dispatched.set(pr, clock);
        jobs.push({ pid: ++pid, until: clock + 30 * 60_000 });
        return { jobPid: pid };
      });
      const ordinary = Array.from({ length: 20 }, (_, i) => ({ number: 1000 + i, labels: ['review:pending'] }));
      for (let minute = 0; minute <= 120; minute += 10) {
        clock = start + minute * 60_000;
        const pending = entries(15).filter(entry => !dispatched.has(entry.pr));
        const production = opts({ listCommands: () => jobs.filter(job => job.until > clock)
          .map(job => `${job.pid} 1 node scripts/operations/review-job.mjs run`).join('\n') });
        const out = daemon.runReviewTickAllRepos({
          repos: ['frontier-ui/frontierui', repo], startIndex: 0,
          authGateOverride: () => ({ paused: false }),
          liveReviewBudget: production.liveReviewBudget, reconcileRedTeamQueue: production.reconcileRedTeamQueue,
          redTeamOnSkip: options => production.redTeamOnSkip({ ...options, now: () => clock, lastDispatch }),
          reconcile: ({ repo: current }) => current === repo
            ? { dispatch: [], refusals: pending.map(entry => ({ kind: 'already-reviewed-head', prNumber: entry.pr, headSha: head })) }
            : { dispatch: ordinary.map(pr => ({ kind: 'review', prNumber: pr.number })), refusals: [] },
          readPrs: ({ repo: current }) => current === repo ? pending.map(entry => live({ pr: entry.pr })) : ordinary,
          readAgents: () => [], hostAdmission: () => ({ admitted: true, maxPerTick: 40 }),
          acquirableLanes: () => 40, recoveryAcquirableLanes: () => 40,
          dispatch: () => { jobs.push({ pid: ++pid, until: start + 3 * 60 * 60_000 }); return { agentId: `ordinary-${pid}` }; },
          holdReconcile: () => [], tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [], now: () => clock,
        });
        expect(out.repos.every(row => !row.error)).toBe(true);
        expect(jobs.filter(job => job.until > clock).length).toBeLessThanOrEqual(8);
        expect(production.liveReviewBudget.left).toBeGreaterThanOrEqual(0);
      }
      expect(dispatched.size).toBeGreaterThanOrEqual(5);
      expect([...dispatched.values()].sort((a, b) => a - b)[4] - start).toBeLessThanOrEqual(2 * 60 * 60_000);
      expect(jobs.some(job => job.until === start + 3 * 60 * 60_000)).toBe(true);
    });
  });
});

describe('runReviewTick — #3383 bug 3: dispatch is capped by acquirableLanes, never by reviews owed alone', () => {
  const owedPlan = (entries, refusals = []) => ({ dispatch: entries, refusals });
  const reviewsPlan = (n) => owedPlan(Array.from({ length: n }, (_, i) => ({ kind: 'review', prNumber: 100 + i, attempts: 0 })));

  describe('red team keeps reserved review slots', () => {
    const budgetFor = async (options = {}) => {
      const { liveReviewRoundBudget } = await import('../review-daemon.mjs');
      return liveReviewRoundBudget({ env: {}, listCommands: () => '',
        readFile: () => JSON.stringify({ maxLiveReviewRounds: 12 }),
        readOverrides: () => ({ readable: true, values: {} }), queueSize: 12, ...options });
    };
    const tick = budget => runReviewTick({ reconcile: () => reviewsPlan(12), liveReviewBudget: budget,
      dispatch: ({ pr }) => ({ agentId: `agent-${pr}` }),
      readPrs: () => Array.from({ length: 12 }, (_, i) => ({ number: 100 + i, labels: ['review:pending'] })),
      readAgents: () => [], hostAdmission: () => ({ admitted: true, maxPerTick: 40 }),
      acquirableLanes: () => 40, holdReconcile: () => [], tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [] });

    it.each([12, 8, 4, 3, 0])('ordinary reviews stop at the reserve with %i raw slots left', async left => {
      const { redTeamQueueAdmitCount } = await import('../../../scripts/lib/red-team-dispatch-queue.mjs');
      const budget = await budgetFor();
      budget.left = left;
      const out = tick(budget);
      expect(out.dispatched).toHaveLength(Math.max(0, left - 4));
      expect(budget.left).toBe(Math.min(left, 4));
      expect(redTeamQueueAdmitCount({ lanes: 40, remainingStarts: 40, budget })).toBe(Math.min(left, 4));
      expect(out.pendingNotDispatched[0].reasons.join(' ')).toContain(`live review rounds ${12 - Math.min(left, 4)} of maxLiveReviewRounds=12`);
      expect(out.pendingNotDispatched[0].reasons.join(' ')).toContain('red-team reserve 4');
    });

    it.each([0, 1, 8, 99, 'x', -1, 1.5, undefined])('bounds operator reserve %j with default 4', async value => {
      const budget = await budgetFor({ readOverrides: () => ({ readable: true,
        values: { 'redTeam.queue.reservedSlots': value } }) });
      const reserve = Number.isInteger(value) && value >= 0 && value <= 8 ? value : 4;
      expect(budget).toMatchObject({ reserve, max: 12, left: 12 });
      expect(tick(budget).dispatched).toHaveLength(12 - reserve);
      if (!reserve) expect(budget.reason).not.toContain('red-team reserve');
    });

    it.each([
      ['unreadable', () => ({ readable: false, values: { 'redTeam.queue.reservedSlots': 0 } })],
      ['throws', () => { throw Error('unreadable'); }],
    ])('defaults to 4 when operator store %s', async (_name, readOverrides) => {
      expect(await budgetFor({ readOverrides })).toMatchObject({ reserve: 4 });
    });

    it.each([0, undefined, -1, 1.5, '12'])('lends all slots to reviews with empty or unknown queue %j', async queueSize => {
      const budget = await budgetFor({ queueSize });
      expect(budget.reserve).toBe(0);
      expect(budget.reason).not.toContain('red-team reserve');
      expect(tick(budget).dispatched).toHaveLength(12);
      expect(budget.left).toBe(0);
    });

    it.each([[2, 12, 2], [20, 3, 3]])('clamps reserve to queue %i and max %i', async (queueSize, max, reserve) => {
      const budget = await budgetFor({ queueSize, readFile: () => JSON.stringify({ maxLiveReviewRounds: max }) });
      expect(budget.reserve).toBe(reserve);
    });

    it('keeps unknown process evidence closed with the existing early-return shape', async () => {
      const budget = await budgetFor({ listCommands: () => { throw Error('ps unavailable'); } });
      expect(budget).toEqual({ left: 0, reason: expect.stringContaining('live review rounds unknown') });
      expect(tick(budget).dispatched).toHaveLength(0);
    });
  });

  it('defaults to unbounded (Infinity) when acquirableLanes is omitted — every pre-existing caller is unaffected', () => {
    const dispatch = vi.fn(({ pr }) => ({ agentId: `agent-${pr}` }));
    const out = runReviewTick({ reconcile: () => reviewsPlan(5), dispatch, tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [] });
    expect(dispatch).toHaveBeenCalledTimes(5);
    expect(out.dispatched).toHaveLength(5);
    expect(out.deferredForLanes).toBe(0);
  });

  it('live incident shape (2026-09-24): 5 owed reviews, only 2 lanes acquirable → dispatches exactly 2, defers 3', () => {
    const dispatch = vi.fn(({ pr }) => ({ agentId: `agent-${pr}` }));
    const acquirableLanes = vi.fn(() => 2);
    const out = runReviewTick({
      reconcile: () => reviewsPlan(5), dispatch, tagRound: () => {}, tagStatus: () => {},
      statusCandidates: () => [], acquirableLanes,
    });
    expect(dispatch).toHaveBeenCalledTimes(2);
    expect(dispatch).toHaveBeenCalledWith({ pr: 100, repo: expect.any(String), escalationReason: [], scopePaths: [], careLevel: 'high' });
    expect(dispatch).toHaveBeenCalledWith({ pr: 101, repo: expect.any(String), escalationReason: [], scopePaths: [], careLevel: 'high' });
    expect(out.reviewsOwed).toBe(5); // still owed — a deferral is not a loss
    expect(out.dispatched).toHaveLength(2);
    expect(out.deferredForLanes).toBe(3);
    expect(acquirableLanes).toHaveBeenCalledWith({ repo: expect.any(String) });
  });

  it('zero acquirable lanes → dispatches nothing this tick, defers everything, never throws', () => {
    const dispatch = vi.fn();
    const out = runReviewTick({
      reconcile: () => reviewsPlan(3), dispatch, tagRound: () => {}, tagStatus: () => {},
      statusCandidates: () => [], acquirableLanes: () => 0,
    });
    expect(dispatch).not.toHaveBeenCalled();
    expect(out.deferredForLanes).toBe(3);
    expect(out.reviewsOwed).toBe(3);
  });

  it('more lanes acquirable than reviews owed → dispatches every owed review, defers none', () => {
    const dispatch = vi.fn(({ pr }) => ({ agentId: `agent-${pr}` }));
    const out = runReviewTick({
      reconcile: () => reviewsPlan(2), dispatch, tagRound: () => {}, tagStatus: () => {},
      statusCandidates: () => [], acquirableLanes: () => 10,
    });
    expect(dispatch).toHaveBeenCalledTimes(2);
    expect(out.deferredForLanes).toBe(0);
  });

  it('a negative/garbage acquirableLanes read fails toward "dispatch nothing", never toward "dispatch more"', () => {
    const dispatch = vi.fn();
    const out = runReviewTick({
      reconcile: () => reviewsPlan(3), dispatch, tagRound: () => {}, tagStatus: () => {},
      statusCandidates: () => [], acquirableLanes: () => -1,
    });
    expect(dispatch).not.toHaveBeenCalled();
    expect(out.deferredForLanes).toBe(3);
  });

  it('host admission (verify-admission): not admitted → dispatches nothing, every review stays owed (queued, never dropped)', () => {
    const dispatch = vi.fn();
    const out = runReviewTick({
      reconcile: () => reviewsPlan(3), dispatch, tagRound: () => {}, tagStatus: () => {},
      statusCandidates: () => [], acquirableLanes: () => 10,
      hostAdmission: () => ({ admitted: false, reason: 'host memory headroom 1785MB (free+swap); host.minMemoryHeadroomMb=2048 (standard)' }),
    });
    expect(dispatch).not.toHaveBeenCalled();
    expect(out.reviewsOwed).toBe(3);
    expect(out.deferredForHost).toBe(3);
    expect(out.deferredForLanes).toBe(0);
  });

  it('host admission (verify-admission): admitted → at most maxPerTick new sessions; a throwing check fails closed', () => {
    const dispatch = vi.fn(({ pr }) => ({ agentId: `agent-${pr}` }));
    const out = runReviewTick({
      reconcile: () => reviewsPlan(5), dispatch, tagRound: () => {}, tagStatus: () => {},
      statusCandidates: () => [], acquirableLanes: () => 10, hostAdmission: () => ({ admitted: true, reason: 'ok', maxPerTick: 2 }),
    });
    expect(dispatch).toHaveBeenCalledTimes(2);
    expect(out.reviewsOwed).toBe(5);
    const closed = vi.fn();
    const failed = runReviewTick({
      reconcile: () => reviewsPlan(2), dispatch: closed, tagRound: () => {}, tagStatus: () => {},
      statusCandidates: () => [], acquirableLanes: () => 10, hostAdmission: () => { throw Error('vm_stat timed out'); },
    });
    expect(closed).not.toHaveBeenCalled();
    expect(failed.deferredForHost).toBe(2);
  });

  it.each([2, 3])('reserves a host start for red-team recovery before %i ordinary reviews owed', (owed) => {
    const order = [];
    let recoveryStartsAvailable;
    const take = vi.fn();
    const dispatch = vi.fn(({ pr }) => { order.push('ordinary'); return { agentId: `agent-${pr}` }; });
    const redTeamOnSkip = vi.fn(({ capacity }) => {
      order.push('red-team');
      recoveryStartsAvailable = capacity.remainingStarts;
      if (capacity.remainingStarts < 1) return { dispatched: [] };
      capacity.take();
      capacity.remainingStarts--;
      return { dispatched: [{ prNumber: 900, agentId: 'red-team' }] };
    });
    const out = runReviewTick({ reconcile: () => reviewsPlan(owed), dispatch, redTeamOnSkip,
      hostAdmission: () => ({ admitted: true, maxPerTick: 2, take }),
      tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [], acquirableLanes: () => 10,
    });
    expect(redTeamOnSkip).toHaveBeenCalledTimes(1);
    expect(recoveryStartsAvailable).toBeGreaterThanOrEqual(1);
    expect(order).toEqual(['red-team', 'ordinary']);
    expect(out.redTeamOnSkip.dispatched).toHaveLength(1);
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(out.dispatched).toHaveLength(1);
    const totalStarts = out.dispatched.length + out.redTeamOnSkip.dispatched.length;
    expect(totalStarts).toBeLessThanOrEqual(2);
    expect(take).toHaveBeenCalledTimes(totalStarts);
  });

  it.each([1, 2])('with maxPerTick=%i, ordinary keeps a start and recovery uses only a reserved start', (maxPerTick) => {
    const order = [];
    const dispatch = vi.fn(({ pr }) => { order.push('ordinary'); return { agentId: `agent-${pr}` }; });
    const take = vi.fn();
    const redTeamOnSkip = vi.fn(({ capacity }) => {
      order.push('red-team');
      if (capacity.remainingStarts < 1) return { dispatched: [] };
      capacity.take();
      capacity.remainingStarts--;
      return { dispatched: [{ prNumber: 900, agentId: 'red-team' }] };
    });
    const out = runReviewTick({ reconcile: () => reviewsPlan(2), dispatch, redTeamOnSkip,
      hostAdmission: () => ({ admitted: true, maxPerTick, take }),
      tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [], acquirableLanes: () => 10,
    });
    expect(redTeamOnSkip).toHaveBeenCalledTimes(1);
    expect(order).toEqual(maxPerTick === 1 ? ['ordinary', 'red-team'] : ['red-team', 'ordinary']);
    expect(out.redTeamOnSkip.dispatched).toHaveLength(maxPerTick - 1);
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(out.dispatched).toHaveLength(1);
    expect(out.reviewsOwed).toBe(2);
    expect(out.deferredForHost).toBe(1);
    expect(out.dispatched.length + out.redTeamOnSkip.dispatched.length).toBe(maxPerTick);
    expect(take.mock.calls).toEqual(Array.from({ length: maxPerTick }, () => [1]));
  });

  it('counts a red-team start exactly once after recovery throws and continues ordinary dispatch within host and lane bounds', () => {
    // Exercise each bound independently; three reports of the same start must consume only one seat.
    for (const [maxPerTick, lanes] of [[3, 5], [5, 3]]) {
      const take = vi.fn();
      const log = vi.fn();
      const order = [];
      const dispatch = vi.fn(({ pr }) => { order.push('ordinary'); return { agentId: `agent-${pr}` }; });
      const redTeamOnSkip = vi.fn(({ capacity }) => {
        order.push('red-team');
        capacity.remainingStarts--;
        capacity.lanes--;
        capacity.take();
        throw new Error('recovery failed after starting');
      });
      const out = runReviewTick({ reconcile: () => reviewsPlan(5), dispatch, redTeamOnSkip, log,
        hostAdmission: () => ({ admitted: true, maxPerTick, take }), acquirableLanes: () => lanes,
        tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [],
      });
      expect(redTeamOnSkip).toHaveBeenCalledTimes(1);
      expect(log).toHaveBeenCalledWith(expect.stringContaining('red-team recovery failed'));
      const ordinaryStarts = Math.min(maxPerTick - 1, lanes - 1);
      expect(dispatch).toHaveBeenCalledTimes(ordinaryStarts);
      expect(out.dispatched).toHaveLength(ordinaryStarts);
      expect(out.dispatched.length).toBeLessThanOrEqual(maxPerTick - 1);
      expect(out.dispatched.length + 1).toBeLessThanOrEqual(lanes);
      expect(order).toEqual(['red-team', ...Array(ordinaryStarts).fill('ordinary')]);
      expect(take).toHaveBeenCalledTimes(ordinaryStarts + 1);
      expect(take.mock.calls).toEqual(Array.from({ length: ordinaryStarts + 1 }, () => [1]));
    }
  });

  it('keeps host-start enforcement when lane capacity is unbounded and recovery starts nothing', () => {
    // Default acquirableLanes is Infinity: Infinity - Infinity must not poison occupiedLanes with NaN.
    for (const redTeamOnSkip of [vi.fn(() => ({ dispatched: [] })), vi.fn(() => { throw new Error('boom'); }), undefined]) {
      const take = vi.fn();
      const dispatch = vi.fn(({ pr }) => ({ agentId: `agent-${pr}` }));
      const out = runReviewTick({ reconcile: () => reviewsPlan(5), dispatch, redTeamOnSkip, log: () => {},
        hostAdmission: () => ({ admitted: true, maxPerTick: 2, take }),
        tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [] });
      // Recovery started nothing, so the whole host budget (2) is still available to ordinary reviews.
      expect(dispatch).toHaveBeenCalledTimes(2);
      expect(out.dispatched).toHaveLength(2);
      expect(take).toHaveBeenCalledTimes(2);
    }
  });

  it('host admission (verify-admission audit): one shared per-tick budget across repos, evaluated once', async () => {
    const { sharedHostBudget } = await import('../review-daemon.mjs');
    const check = vi.fn(() => ({ admitted: true, reason: 'ok', maxPerTick: 2 }));
    const hostAdmission = sharedHostBudget(check);
    const dispatch = vi.fn(({ pr }) => ({ agentId: `agent-${pr}` }));
    for (let i = 0; i < 3; i++) {
      runReviewTick({ reconcile: () => reviewsPlan(3), dispatch, tagRound: () => {}, tagStatus: () => {},
        statusCandidates: () => [], acquirableLanes: () => 10, hostAdmission });
    }
    expect(dispatch).toHaveBeenCalledTimes(2);
    expect(check).toHaveBeenCalledTimes(1);
  });

  it.each([NaN, -1, 2.5, '3', undefined, Infinity, -Infinity])('malformed shared budget %s fails closed and warns once across ticks', async (maxPerTick) => {
    const { sharedHostBudget } = await import('../review-daemon.mjs');
    const { DEFAULT_MAX_REVIEW_DISPATCH_PER_TICK: expected } = await import('../../../scripts/lib/host-overload-settings.mjs');
    const log = vi.fn();
    const check = () => ({ admitted: true, maxPerTick });
    const hostAdmission = sharedHostBudget(check, log);
    expect(hostAdmission()).toMatchObject({ maxPerTick: expected, startBudget: expected });
    hostAdmission().take(expected);
    expect(hostAdmission()).toMatchObject({ maxPerTick: 0, startBudget: expected });
    expect(sharedHostBudget(check, log)()).toMatchObject({ maxPerTick: expected, startBudget: expected });
    expect(log).toHaveBeenCalledOnce();
    expect(log).toHaveBeenCalledWith(`review-daemon: review-start-budget-malformed (got ${String(maxPerTick)}) - using safe default ${expected}`);
  });

  it('an unavailable standard budget falls back to one start', async () => {
    const settings = await import('../../../scripts/lib/host-overload-settings.mjs');
    const standard = vi.spyOn(settings, 'DEFAULT_MAX_REVIEW_DISPATCH_PER_TICK', 'get').mockReturnValue(undefined);
    try {
      const { sharedHostBudget } = await import('../review-daemon.mjs');
      const log = vi.fn();
      expect(sharedHostBudget(() => ({ admitted: true, maxPerTick: false }), log)())
        .toMatchObject({ maxPerTick: 1, startBudget: 1 });
      expect(log).toHaveBeenCalledWith('review-daemon: review-start-budget-malformed (got false) - using safe default 1');
    } finally { standard.mockRestore(); }
  });

  it.each([0, 3])('valid shared budget %s is preserved without a warning', async (maxPerTick) => {
    const { sharedHostBudget } = await import('../review-daemon.mjs');
    const log = vi.fn();
    const hostAdmission = sharedHostBudget(() => ({ admitted: true, maxPerTick }), log);
    expect(hostAdmission()).toMatchObject({ maxPerTick, startBudget: maxPerTick });
    expect(log).not.toHaveBeenCalled();
  });

  it('a throwing malformed-budget logger cannot break admission or retry its warning', async () => {
    const { sharedHostBudget } = await import('../review-daemon.mjs');
    const { DEFAULT_MAX_REVIEW_DISPATCH_PER_TICK: expected } = await import('../../../scripts/lib/host-overload-settings.mjs');
    const log = vi.fn(() => { throw Error('logger unavailable'); });
    const check = () => ({ admitted: true, maxPerTick: null });
    expect(sharedHostBudget(check, log)()).toMatchObject({ maxPerTick: expected, startBudget: expected });
    expect(sharedHostBudget(check, log)()).toMatchObject({ maxPerTick: expected, startBudget: expected });
    expect(log).toHaveBeenCalledOnce();
  });

  it('host admission (verify-admission): runReviewTickAllRepos wraps one check into a host-wide budget across every repo', () => {
    const check = vi.fn(() => ({ admitted: true, reason: 'ok', maxPerTick: 2 }));
    const dispatch = vi.fn(({ pr }) => ({ agentId: `agent-${pr}` }));
    const tick = (opts) => runReviewTick({ reconcile: () => reviewsPlan(3), dispatch, tagRound: () => {}, tagStatus: () => {},
      statusCandidates: () => [], acquirableLanes: () => 10, ...opts });
    runReviewTickAllRepos({ startIndex: 0, repos: ['web-everything/web-everything', 'frontier-ui/frontierui', 'plateauapp/plateau-app'], tick, hostAdmission: check,
      authGateOverride: () => ({ paused: false, reason: null }) });
    expect(check).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledTimes(2);
  });

  it('defaultReviewHostAdmission (verify-admission): host verdict + the cascade per-tick cap, non-interactive; fails closed on an unreadable policy', async () => {
    const { defaultReviewHostAdmission } = await import('../review-daemon.mjs');
    const { loadHostOverloadSettings } = await import('../../../scripts/lib/host-overload-settings.mjs');
    // Hermetic: the idle-CPU raise (red-team-queue.json) and the real host CPU reading must not move the per-tick cap here.
    const env = { ...process.env, WE_HOST_MAX_REVIEW_DISPATCH_PER_TICK: '3', WE_RED_TEAM_QUEUE_REVIEW_STARTS_WHILE_IDLE: '0' };
    const admission = vi.fn(() => ({ admitted: true, reason: 'host load ok' }));
    expect(defaultReviewHostAdmission({ env, admission, loadPolicy: loadHostOverloadSettings, readCpuIdlePct: () => 90 }))
      .toEqual({ admitted: true, reason: 'host load ok', maxPerTick: 3 });
    // The idle raise itself, pinned with an injected floor and CPU reading (never the host's real idle).
    const raised = defaultReviewHostAdmission({ env, admission, loadPolicy: loadHostOverloadSettings, log: () => {},
      loadFloor: () => ({ minConcurrent: 4, idlePct: 10, reviewStartsPerTick: 4 }), readCpuIdlePct: () => 90 });
    expect(raised).toEqual({ admitted: true, reason: 'host load ok', maxPerTick: 4 });
    const busy = defaultReviewHostAdmission({ env, admission, loadPolicy: loadHostOverloadSettings, log: () => {},
      loadFloor: () => ({ minConcurrent: 4, idlePct: 10, reviewStartsPerTick: 4 }), readCpuIdlePct: () => 5 });
    expect(busy).toEqual({ admitted: true, reason: 'host load ok', maxPerTick: 3 });
    expect(admission).toHaveBeenCalledWith({ env, interactive: false,
      policy: expect.objectContaining({ sources: expect.objectContaining({ 'host.maxReviewDispatchPerTick': 'env' }) }) });
    // A not-admitted host verdict flows through the tick: nothing dispatched, every review stays owed.
    const low = () => defaultReviewHostAdmission({ env, loadPolicy: loadHostOverloadSettings,
      admission: () => ({ admitted: false, reason: 'host memory headroom 900MB (free+swap)' }) });
    expect(low()).toMatchObject({ admitted: false, maxPerTick: 3 });
    const dispatch = vi.fn();
    const out = runReviewTick({ reconcile: () => reviewsPlan(2), dispatch, tagRound: () => {}, tagStatus: () => {},
      statusCandidates: () => [], acquirableLanes: () => 10, hostAdmission: low });
    expect(dispatch).not.toHaveBeenCalled();
    expect(out.deferredForHost).toBe(2);
    // An unreadable policy admits nothing, and the host is never sampled.
    const sampled = vi.fn();
    expect(defaultReviewHostAdmission({ env, admission: sampled, loadPolicy: () => { throw Error('host-overload: bad json\nmore'); } }))
      .toEqual({ admitted: false, reason: 'host policy unreadable: host-overload: bad json' });
    expect(sampled).not.toHaveBeenCalled();
  });

  it('host admission (verify-admission): the CLI daemon\'s review pass is wired to defaultReviewHostAdmission', async () => {
    const { cliReviewTickOpts, defaultReviewHostAdmission, defaultRecoveryLaneNumbers } = await import('../review-daemon.mjs');
    const opts = cliReviewTickOpts({ log: { error: () => {} }, listCommands: () => '' });
    expect(typeof defaultReviewHostAdmission).toBe('function');
    expect(opts.hostAdmission).toBe(defaultReviewHostAdmission);
    expect(opts.recoveryAcquirableLanes).toBe(defaultRecoveryLaneNumbers);
    // The default runReview of buildCliDaemonEffects runs with those opts, and the host check it hands every repo's
    // tick is the real one (real host-load + memory readers; the Vitest host seams stand in for the machine).
    vi.stubEnv('WE_REVIEW_FACTS', '0');
    // Hermetic: the real CPU-idle reading must not raise the per-tick cap in this wiring test.
    vi.stubEnv('WE_RED_TEAM_QUEUE_REVIEW_STARTS_WHILE_IDLE', '0');
    const dispatchLockRoot = mkdtempSync(join(tmpdir(), 'ordinary-dispatch-'));
    try {
      const seen = [];
      const tick = vi.fn((o) => { seen.push(o); return { reviewsOwed: 0, dispatched: [], failed: [], refusals: 0 }; });
      const effects = buildCliDaemonEffects({ owner: 'test', dispatchLockRoot, log: { error: () => {} }, reapSessions: () => null,
        runPrepReview: noPrepReview, convertAdvisoryEnabled: false,
        reviewTickOpts: (args) => ({ ...cliReviewTickOpts({ ...args, listCommands: () => '' }), tick, repos: ['web-everything/web-everything'], authGateOverride: () => ({ paused: false, reason: null }) }) });
      await effects.tickOnce();
      expect(tick).toHaveBeenCalledTimes(1);
      expect(seen[0].hostAdmission()).toMatchObject({ admitted: true, maxPerTick: 2 });
      vi.stubEnv('WE_TEST_HOST_LOAD1', '999');
      await effects.tickOnce();
      expect(seen[1].hostAdmission()).toMatchObject({ admitted: false, reason: expect.stringContaining('host load 999.00/') });
      vi.stubEnv('WE_TEST_HOST_LOAD1', '0');
      vi.stubEnv('WE_TEST_HOST_MEMORY_MB', '10');
      expect(defaultReviewHostAdmission()).toMatchObject({ admitted: false, reason: expect.stringContaining('host memory headroom 10MB') });
    } finally { vi.unstubAllEnvs(); rmSync(dispatchLockRoot, { recursive: true, force: true }); }
  });

  it.each([[1, 3, 1], [3, 1, 1], [2, 2, 2]])('combines the host per-tick cap %i and live-review capacity %i across repos', (maxPerTick, left, expected) => {
    const liveReviewBudget = { left };
    const hostAdmission = vi.fn(() => ({ admitted: true, reason: 'host ok', maxPerTick }));
    const dispatch = vi.fn(({ pr }) => ({ agentId: `agent-${pr}` }));
    runReviewTickAllRepos({ startIndex: 0, repos: ['web-everything/web-everything', 'frontier-ui/frontierui'], liveReviewBudget, hostAdmission,
      reconcile: () => reviewsPlan(3), dispatch, tagRound: () => {}, tagStatus: () => {},
      statusCandidates: () => [], acquirableLanes: () => 10, holdReconcile: () => [],
      authGateOverride: () => ({ paused: false, reason: null }),
    });
    expect(dispatch).toHaveBeenCalledTimes(expected);
    expect(liveReviewBudget.left).toBe(left - expected);
    expect(hostAdmission).toHaveBeenCalledTimes(1);
  });

  it('a confirmed non-start preserves both budgets for a later repo, while an uncertain start spends both', () => {
    for (const uncertain of [false, true]) {
      const liveReviewBudget = { left: 1 };
      const dispatch = vi.fn(({ repo }) => {
        if (repo === 'frontier-ui/frontierui') return { agentId: 'healthy' };
        if (uncertain) throw Error('job record write failed after spawn');
        return { skipped: 'unreadable-ci' };
      });
      const out = runReviewTickAllRepos({ startIndex: 0, repos: ['web-everything/web-everything', 'frontier-ui/frontierui'], liveReviewBudget,
        hostAdmission: () => ({ admitted: true, reason: 'host ok', maxPerTick: 1 }),
        reconcile: () => reviewsPlan(1), dispatch, tagRound: () => {}, tagStatus: () => {},
        statusCandidates: () => [], acquirableLanes: () => 10, holdReconcile: () => [],
        authGateOverride: () => ({ paused: false, reason: null }),
      });
      expect(dispatch).toHaveBeenCalledTimes(uncertain ? 1 : 2);
      expect(out.dispatched).toEqual(uncertain ? [] : [{ prNumber: 100, agentId: 'healthy', repo: 'frontier-ui/frontierui' }]);
      expect(liveReviewBudget.left).toBe(0);
    }
  });

  it('host denial preserves live-review capacity and explains the pending review without reporting lane starvation', () => {
    const dispatch = vi.fn();
    const liveReviewBudget = { left: 2 };
    const out = runReviewTick({ reconcile: () => reviewsPlan(1), dispatch, liveReviewBudget,
      hostAdmission: () => ({ admitted: false, reason: 'host memory low' }),
      readPrs: () => [{ number: 100, labels: ['review:pending'] }], readAgents: () => [],
      tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [], acquirableLanes: () => 10,
    });
    expect(dispatch).not.toHaveBeenCalled();
    expect(liveReviewBudget.left).toBe(2);
    expect(out).toMatchObject({ deferredForHost: 1, deferredForCap: 0, deferredForLanes: 0 });
    expect(out.pendingNotDispatched[0].reasons.join('\n')).toContain('held by host admission (host memory low)');
  });

  it.each([[0, 8], [7, 1], [8, 0], [9, 0]])('review-concurrency.json default is 8 and is read via the tool layer: %i live leaves %i slots', async (live, left) => {
    const { liveReviewRoundBudget } = await import('../review-daemon.mjs');
    const commands = Array.from({ length: live }, (_, i) =>
      `${101 + i} 1 node scripts/operations/review-job.mjs run --pr=${i + 1}`).join('\n');
    // Exercise the shipped file through the default toolPath, without an env override.
    const budget = liveReviewRoundBudget({ env: {}, listCommands: () => commands });
    expect(budget).toMatchObject({ live, max: 8, left });
    expect(budget.reason).toBe(`live review rounds ${live} of maxLiveReviewRounds=8 (tool)`);
  });

  it('holds all new rounds when the committed default is unreadable and no valid override exists', async () => {
    const { liveReviewRoundBudget } = await import('../review-daemon.mjs');
    const budget = liveReviewRoundBudget({ env: {}, listCommands: () => '',
      readFile: () => { throw new Error('settings unreadable'); } });
    expect(budget).toMatchObject({ max: 0, live: 0, left: 0 });
    expect(budget.reason).toBe('live review rounds 0 of maxLiveReviewRounds=0 (standard)');
  });

  it.each(['{', '{}', ...[17, 0, 1.5, null].map(maxLiveReviewRounds => JSON.stringify({ maxLiveReviewRounds }))])(
    'holds all new rounds when the committed default is invalid (%s) and no valid override exists', async contents => {
      const { liveReviewRoundBudget } = await import('../review-daemon.mjs');
      const budget = liveReviewRoundBudget({ env: {}, listCommands: () => '', readFile: () => contents });
      expect(budget).toMatchObject({ max: 0, live: 0, left: 0 });
      expect(budget.reason).toBe('live review rounds 0 of maxLiveReviewRounds=0 (standard)');
    });

  it.each(['tool', 'env'])('accepts 16 and falls back to a finite default for 17, 0 and non-integers from the %s layer', async layer => {
    const { liveReviewRoundBudget } = await import('../review-daemon.mjs');
    const dir = mkdtempSync(join(tmpdir(), 'review-cap-bounds-'));
    const toolPath = join(dir, 'review-concurrency.json');
    try {
      for (const max of [16, 17, 0, 1.5, null]) {
        writeFileSync(toolPath, JSON.stringify({ maxLiveReviewRounds: layer === 'tool' ? max : 8 }));
        const budget = liveReviewRoundBudget({ toolPath, listCommands: () => '',
          env: layer === 'env' ? { WE_REVIEW_MAX_LIVE_ROUNDS: String(max) } : {} });
        if (max === 16) {
          expect(budget).toMatchObject({ max: 16, live: 0, left: 16 });
          expect(budget.reason).toContain(`maxLiveReviewRounds=16 (${layer})`);
        } else {
          expect(budget).toMatchObject({ max: 8, live: 0, left: 8 });
          expect(budget.reason).toContain(`maxLiveReviewRounds=8 (${layer === 'tool' ? 'standard' : 'tool'})`);
        }
      }
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it.each([0, 1, 4, 5])('a live cap of 16 holds excess owed reviews with a lane reason when the pool has %i acquirable lanes', async laneCount => {
    const { liveReviewRoundBudget, defaultAcquirableLaneNumbers } = await import('../review-daemon.mjs');
    const lanes = Math.floor(laneCount / 2);
    const pool = Array.from({ length: laneCount }, (_, i) => i + 1);
    const budget = liveReviewRoundBudget({ env: { WE_REVIEW_MAX_LIVE_ROUNDS: '16' }, listCommands: () => '' });
    const dispatch = vi.fn(({ pr }) => ({ agentId: `agent-${pr}` }));
    const poolExhaustion = { exhausted: vi.fn(), recovered: vi.fn() };
    const prs = Array.from({ length: 16 }, (_, i) => ({ number: 100 + i, labels: ['review:pending'] }));
    const out = runReviewTick({ reconcile: () => reviewsPlan(16), dispatch, liveReviewBudget: budget,
      readPrs: () => prs, readAgents: () => [],
      acquirableLanes: opts => defaultAcquirableLaneNumbers(opts, { readLanes: () => pool }),
      hostAdmission: () => ({ admitted: true, maxPerTick: 8 }), poolExhaustion,
      holdReconcile: () => [], tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [],
    });
    expect(dispatch).toHaveBeenCalledTimes(lanes);
    expect(out.failed).toEqual([]);
    expect(out.reviewsOwed).toBe(16);
    expect(out.deferredForLanes).toBe(16 - lanes);
    expect(out.deferredForCap).toBe(0);
    expect(budget.left).toBe(16 - lanes);
    expect(out.pendingNotDispatched).toHaveLength(16 - lanes);
    for (const row of out.pendingNotDispatched) {
      expect(row.reasons.join(' ')).toContain('no acquirable lane this tick');
    }
    if (lanes === 0) expect(poolExhaustion.exhausted).toHaveBeenCalledWith(expect.objectContaining({ deferred: 16 }));
    else expect(poolExhaustion.recovered).toHaveBeenCalled();
  });

  it.each([0, 1])('with %i free lanes, red-team-only recovery uses unhalved capacity while ordinary reviews defer for lanes', async laneCount => {
    const { defaultAcquirableLaneNumbers, defaultRecoveryLaneNumbers } = await import('../review-daemon.mjs');
    const pool = Array.from({ length: laneCount }, (_, i) => i + 1);
    const readLanes = vi.fn(() => pool);
    const dispatch = vi.fn();
    const recoveryDispatch = vi.fn(() => ({ prNumber: 900, agentId: 'red-team' }));
    let recoveryLanes;
    const out = runReviewTick({ reconcile: () => reviewsPlan(1), dispatch,
      readPrs: () => [{ number: 100, labels: ['review:pending'] }], readAgents: () => [],
      acquirableLanes: opts => defaultAcquirableLaneNumbers(opts, { readLanes }),
      recoveryAcquirableLanes: opts => defaultRecoveryLaneNumbers(opts, { readLanes }),
      redTeamOnSkip: ({ capacity }) => {
        recoveryLanes = capacity.lanes;
        if (capacity.lanes < 1 || capacity.remainingStarts < 1) return { dispatched: [] };
        capacity.take();
        capacity.lanes--;
        capacity.remainingStarts--;
        return { dispatched: [recoveryDispatch()] };
      },
      hostAdmission: () => ({ admitted: true, maxPerTick: 2 }),
      holdReconcile: () => [], tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [],
    });
    expect(recoveryLanes).toBe(laneCount);
    expect(recoveryDispatch).toHaveBeenCalledTimes(laneCount);
    expect(out.redTeamOnSkip.dispatched).toHaveLength(laneCount);
    expect(dispatch).not.toHaveBeenCalled();
    expect(out.deferredForLanes).toBe(1);
    expect(out.pendingNotDispatched[0].reasons.join(' ')).toContain('no acquirable lane this tick');
    expect(out.failed).toEqual([]);
  });

  it.each([0, 1, 2])('recovery subtracts occupied starts from raw capacity %i and floors at zero', rawLanes => {
    let recoveryLanes;
    const redTeamOnSkip = vi.fn(({ capacity }) => {
      recoveryLanes = capacity.lanes;
      return { dispatched: [] };
    });
    runReviewTick({ reconcile: () => reviewsPlan(1), dispatch: () => ({ agentId: 'ordinary' }),
      acquirableLanes: () => 1, recoveryAcquirableLanes: () => rawLanes, redTeamOnSkip,
      hostAdmission: () => ({ admitted: true, maxPerTick: 1 }),
      holdReconcile: () => [], tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [],
    });
    expect(redTeamOnSkip).toHaveBeenCalledTimes(1);
    expect(recoveryLanes).toBe(Math.max(0, rawLanes - 1));
  });

  it('PR #7023 red team: no ordinary reviews owed + one free lane ⇒ red-team-only recovery still starts (production readers)', async () => {
    const { defaultAcquirableLaneNumbers, defaultRecoveryLaneNumbers } = await import('../review-daemon.mjs');
    const readLanes = vi.fn(() => [7]);
    const dispatch = vi.fn();
    let seen;
    const out = runReviewTick({ reconcile: () => owedPlan([]), dispatch,
      acquirableLanes: opts => defaultAcquirableLaneNumbers(opts, { readLanes }),
      recoveryAcquirableLanes: opts => defaultRecoveryLaneNumbers(opts, { readLanes }),
      liveReviewBudget: { left: 4 },
      redTeamOnSkip: ({ capacity }) => {
        seen = { lanes: capacity.lanes, starts: capacity.remainingStarts };
        if (capacity.lanes < 1 || capacity.remainingStarts < 1) return { dispatched: [], skipped: ['no review capacity left'] };
        capacity.take(); capacity.lanes--; capacity.remainingStarts--;
        return { dispatched: [{ prNumber: 900 }] };
      },
      hostAdmission: () => ({ admitted: true, maxPerTick: 4 }),
      holdReconcile: () => [], tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [],
    });
    expect(seen).toEqual({ lanes: 1, starts: 4 });
    expect(out.redTeamOnSkip.dispatched).toEqual([{ prNumber: 900 }]);
    expect(dispatch).not.toHaveBeenCalled();
    expect(out.failed).toEqual([]);
  });

  it('a throwing recovery lane read fails closed to 0 recovery lanes and never aborts ordinary dispatch', () => {
    const log = vi.fn();
    let recoveryLanes;
    const dispatch = vi.fn(({ pr }) => ({ agentId: `agent-${pr}` }));
    const out = runReviewTick({ reconcile: () => reviewsPlan(1), dispatch, log,
      acquirableLanes: () => 2, recoveryAcquirableLanes: () => { throw new Error('lane pool unreadable'); },
      redTeamOnSkip: ({ capacity }) => { recoveryLanes = capacity.lanes; return { dispatched: [] }; },
      hostAdmission: () => ({ admitted: true, maxPerTick: 2 }),
      holdReconcile: () => [], tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [],
    });
    expect(recoveryLanes).toBe(0);
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(out.dispatched.map(d => d.prNumber)).toEqual([100]);
    expect(log.mock.calls.flat().join('\n')).toContain('recovery lane read failed (lane pool unreadable)');
  });

  it('EMERGENCY live-review cap: a shared budget bounds new reviews across repos; 0 left dispatches nothing', async () => {
    const { liveReviewRoundBudget } = await import('../review-daemon.mjs');
    const budget = liveReviewRoundBudget({ env: { WE_REVIEW_MAX_LIVE_ROUNDS: '3' }, listCommands: () => '101 1 node scripts/operations/review-job.mjs --pr=1\n102 101 node x/review-loop-cli.mjs\n103 1 node other.mjs\n' });
    expect(budget).toMatchObject({ live: 1, max: 3, left: 2 });
    const dispatch = vi.fn(({ pr }) => ({ agentId: `agent-${pr}` }));
    for (let i = 0; i < 2; i++) runReviewTick({ reconcile: () => reviewsPlan(3), dispatch, tagRound: () => {}, tagStatus: () => {},
      statusCandidates: () => [], acquirableLanes: () => 10, liveReviewBudget: budget });
    expect(dispatch).toHaveBeenCalledTimes(2);
    const closed = liveReviewRoundBudget({ env: { WE_REVIEW_MAX_LIVE_ROUNDS: '3' }, listCommands: () => { throw Error('ps failed'); } });
    expect(closed.left).toBe(0);
    expect(liveReviewRoundBudget({ env: { WE_REVIEW_MAX_LIVE_ROUNDS: '5' }, listCommands: () => '' })).toMatchObject({ max: 5, left: 5 });
  });

  it('live-review cap counts only processes RUNNING a review script, never one that names it in an argument (live 2026-10-20)', async () => {
    const { liveReviewRoundBudget } = await import('../review-daemon.mjs');
    const ps = [
      'node /snap/scripts/verify-lane.mjs --repo=/x --files=scripts/operations/review-job.mjs,scripts/operations/review-loop-cli.mjs',
      'node /snap/scripts/verify-lane.mjs --files=["scripts/operations/review-job.mjs"]',
      '101 1 /usr/local/bin/node /clone/scripts/operations/review-job.mjs run --pr=5766',
      '102 101 node scripts/operations/review-loop-cli.mjs --pr=5766 --repo=a/b',
      'grep review-job.mjs',
      'vim scripts/operations/review-loop-cli.mjs',
    ].join('\n');
    expect(liveReviewRoundBudget({ env: { WE_REVIEW_MAX_LIVE_ROUNDS: '3' }, listCommands: () => ps })).toMatchObject({ live: 1, max: 3, left: 2 });
    // a preload / loader value is not the script; other node runtimes and a direct (shebang) run still count
    const preloaded = [
      'node --import ./boot.mjs scripts/operations/review-loop-cli.mjs --pr=1',
      'node -r ./boot.cjs --max-old-space-size=4096 scripts/operations/review-loop-cli.mjs --pr=2',
      '/usr/bin/nodejs scripts/operations/review-loop-cli.mjs --pr=3',
      '/clone/scripts/operations/review-loop-cli.mjs --pr=4',
    ].join('\n');
    expect(liveReviewRoundBudget({ env: { WE_REVIEW_MAX_LIVE_ROUNDS: '3' }, listCommands: () => preloaded })).toMatchObject({ live: 4, left: 0 });
  });

  it.each(['-r ./package.json', '--require ./package.json', '--require=./package.json',
    '-r "./package.json"', "-r './package.json'", '-r ../Boot Work/package.json',
    '-r ./bootstrap.hook', '-r ./native.node', '-r ./package', '--require=./package',
    '-r ./bootstrap/', '-r ./package.json -r ./boot.cjs',
    '-r ./Boot.v1 Work/boot.cjs', '--require=./Boot.v1 Work/boot.cjs',
    '-r "./Boot.json Work/boot.cjs"', '-r "./Boot Work/bootstrap"',
    `-r ${join(process.cwd(), 'package.json')}`])('JSON and other preload files preserve the cap: %s', async preload => {
    const { liveReviewRoundBudget } = await import('../review-daemon.mjs');
    const commands = [1, 2, 3].map(pr =>
      `node ${preload} scripts/operations/review-loop-cli.mjs --pr=${pr} --repo=web-everything/web-everything`);
    const budget = liveReviewRoundBudget({ env: { WE_REVIEW_MAX_LIVE_ROUNDS: '3' }, listCommands: () => commands.join('\n') });
    expect(budget).toMatchObject({ live: 3, max: 3, left: 0 });
    const dispatch = vi.fn(() => ({ agentId: 'unexpected-review' }));
    runReviewTick({ reconcile: () => reviewsPlan(3), dispatch, liveReviewBudget: budget,
      tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [], acquirableLanes: () => 40 });
    expect(dispatch).not.toHaveBeenCalled();
  });

  it.each(['-r ./package.json', '--require=./package.json'])('holds ambiguous preloaded verifier listings: %s', async preload => {
    const { liveReviewRoundBudget } = await import('../review-daemon.mjs');
    const command = `node ${preload} scripts/verify-lane.mjs scripts/operations/review-loop-cli.mjs`;
    expect(liveReviewRoundBudget({ env: { WE_REVIEW_MAX_LIVE_ROUNDS: '3' }, listCommands: () => command }))
      .toMatchObject({ left: 0, reason: expect.stringContaining('unknown') });
    // Explicit quoted argv still excludes a verifier's changed-file arguments.
    expect(liveReviewRoundBudget({ env: { WE_REVIEW_MAX_LIVE_ROUNDS: '3' },
      listCommands: () => `node ${preload.replace('./package.json', '"./package.json"')} -- "scripts/verify-lane.mjs" --files=scripts/operations/review-loop-cli.mjs` }))
      .toMatchObject({ live: 0, left: 3 });
  });

  it.each(['-r ./package', '--require=./package', '-r ./bootstrap.hook'])('holds ambiguous spaced review paths after extensionless preloads: %s', async preload => {
    const { liveReviewRoundBudget } = await import('../review-daemon.mjs');
    const command = `node ${preload} scripts/Review Work/review-loop-cli.mjs --pr=1`;
    expect(liveReviewRoundBudget({ env: { WE_REVIEW_MAX_LIVE_ROUNDS: '3' }, listCommands: () => command }))
      .toMatchObject({ left: 0, reason: expect.stringContaining('ambiguous script path') });
  });

  it('confirmed non-starts leave capacity for healthy repos on every tick', () => {
    for (let tick = 0; tick < 2; tick++) {
      const budget = { left: 3 };
      const out = runReviewTickAllRepos({ startIndex: 0, repos: ['web-everything/web-everything', 'frontier-ui/frontierui'], liveReviewBudget: budget,
        reconcile: ({ repo }) => repo === 'web-everything/web-everything' ? reviewsPlan(3) : reviewsPlan(1),
        dispatch: ({ repo }) => {
          if (repo === 'frontier-ui/frontierui') return { agentId: 'healthy' };
          return { skipped: 'review-ci: unreadable-ci' };
        },
        holdReconcile: () => [], tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [], acquirableLanes: () => 40,
      });
      expect(out.dispatched).toEqual([{ prNumber: 100, agentId: 'healthy', repo: 'frontier-ui/frontierui' }]);
      expect(out.deferredForCap).toBe(0);
      expect(budget.left).toBe(2);
    }
  });

  it.each([null, { left: 1 }])('retains reservations on exceptions that may follow a successful spawn: %j', liveReviewBudget => {
    const dispatch = vi.fn(() => { throw Error('job record write failed after spawn'); });
    const out = runReviewTick({ reconcile: () => reviewsPlan(3), dispatch, liveReviewBudget,
      acquirableLanes: () => [4], holdReconcile: () => [], tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [],
    });
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(out.failed).toEqual([{ prNumber: 100, error: 'job record write failed after spawn' }]);
    if (liveReviewBudget) expect(liveReviewBudget.left).toBe(0);
  });

  it('tries later eligible reviews with refunded capacity and reuses only unconsumed lanes', () => {
    const budget = { left: 1 };
    const dispatch = vi.fn(({ pr }) => pr === 100 ? { skipped: 'unreadable-ci' } : { agentId: 'started' });
    const prs = [100, 101, 102].map(number => ({ number, labels: ['review:pending'] }));
    const out = runReviewTick({ reconcile: () => reviewsPlan(3), dispatch, liveReviewBudget: budget,
      readPrs: () => prs, readAgents: () => [], acquirableLanes: () => [4, 9],
      holdReconcile: () => [], tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [],
    });
    expect(out.dispatched).toEqual([{ prNumber: 101, agentId: 'started' }]);
    expect(dispatch.mock.calls.map(([o]) => [o.pr, o.preferLane])).toEqual([[100, 4], [101, 4]]);
    expect(out.notStarted).toEqual([{ prNumber: 100, reason: 'unreadable-ci' }]);
    expect(out.deferredForCap).toBe(1);
    expect(out.pendingNotDispatched.map(o => o.prNumber)).toEqual([102]);
    expect(budget.left).toBe(0);
  });

  // PR #5769 audit: a live-job skip keeps its seat unless this tick's ps count already holds that job.
  it.each([
    ['not counted this tick', new Set(), 0],
    ['already counted this tick', new Set([77]), 1],
    ['no counted set', undefined, 0],
  ])('a live-job skip refunds its reservation only when its pid was counted (%s)', (_name, countedJobPids, left) => {
    const budget = { left: 1, ...(countedJobPids ? { countedJobPids } : {}) };
    const dispatch = vi.fn(() => ({ mode: 'job', agentId: null, jobPid: 77, skipped: 'live-job' }));
    const prs = [100].map(number => ({ number, labels: ['review:pending'] }));
    runReviewTick({ reconcile: () => reviewsPlan(1), dispatch, liveReviewBudget: budget,
      readPrs: () => prs, readAgents: () => [], acquirableLanes: () => [4],
      holdReconcile: () => [], tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [],
    });
    expect(budget.left).toBe(left);
  });

  it('each job absorbs at most one descendant loop, never below max(jobs, loops); counted job pids are reported', () => {
    const counted = new Set();
    expect(countLiveReviewRounds(['10 1 node /a/review-job.mjs', '11 10 node /a/review-loop-cli.mjs',
      '12 10 node /a/review-loop-cli.mjs'], { countedJobPids: counted })).toBe(2);
    expect([...counted]).toEqual([10]);
    expect(countLiveReviewRounds(['10 1 node /a/review-job.mjs', '20 1 node /a/review-job.mjs',
      '11 10 node /a/review-loop-cli.mjs', '12 10 node /a/review-loop-cli.mjs', '13 10 node /a/review-loop-cli.mjs'])).toBe(4);
  });

  it.each([
    ['independent commands without ancestry', [
      'node /a/review-job.mjs run --pr=1', 'node /a/review-job.mjs run --pr=2', 'node /a/review-loop-cli.mjs --pr=3',
    ], 3],
    ['only actual child loops deduplicate', [
      '10 1 node /a/review-job.mjs run --pr=1', '11 10 node /a/review-loop-cli.mjs --pr=1',
      '20 1 node /a/review-job.mjs run --pr=2', '30 1 node /a/review-loop-cli.mjs --pr=1',
    ], 3],
    ['intermediate parent processes', [
      '10 1 node /a/review-job.mjs', '11 10 sh wrapper.sh', '12 11 node /a/review-loop-cli.mjs',
    ], 1],
    ['unquoted whitespace in checkout paths', [
      '10 1 node /Users/user/Review Work/scripts/operations/review-job.mjs run --pr=1',
      '11 10 node /Users/user/Review Work/scripts/operations/review-loop-cli.mjs --pr=1',
    ], 1],
    ['quoted paths and preload values', [
      'node --import "/a/Boot Work/boot.mjs" "/a/Review Work/review-job.mjs" run',
      "node -r '/a/Boot Work/boot.cjs' '/a/Review Work/review-loop-cli.mjs'",
      'node /a/Review Work/review-loop-cli.mjs --pr=3',
      '"/a/Review Work/review-loop-cli.mjs" --pr=4',
    ], 4],
    ['unquoted preload paths and runtime scalar values', [
      'node --import /a/Boot Work/boot.mjs /a/Review Work/review-job.mjs run',
      'node -r /a/Boot Work/boot.cjs /a/Review Work/review-loop-cli.mjs',
      'node --conditions development --title worker /a/Review Work/review-job.mjs',
    ], 3],
    ['script extensions inside spaced directory names', [
      'node /a/Review.mjs/Work Space/review-job.mjs',
    ], 1],
    ['argument-like text inside spaced checkout names', [
      'node /a/Review.mjs Work/review-job.mjs run --pr=1',
      'node /a/Review - Work/review-job.mjs run --pr=2',
      'node /a/Review -- Work/review-loop-cli.mjs --pr=3',
    ], 3, path => path === '/a/Review.mjs Work/review-job.mjs'],
    ['spaced preload paths supplied with equals', [
      'node --import=/a/Boot Work/boot.mjs /a/review-job.mjs',
      'node --require=/a/Boot Work/boot.cjs /a/review-loop-cli.mjs',
      'node --loader="/a/Boot Work/boot.mjs" /a/review-job.mjs',
      'node --import=/a/Review Work/review-job.mjs /a/verify-lane.mjs',
    ], 3],
    ['review filenames in other scripts and runtime evaluation arguments', [
      'node /a/Review Work/verify-lane.mjs --files=/a/review-job.mjs',
      'node /a/verify-lane.mjs scripts/operations/review-job.mjs',
      'node "scripts/tool.mjs" inspect scripts/operations/review-loop-cli.mjs',
      'node --import /a/review-job.mjs /a/verify-lane.mjs',
      'node -e "text" /a/review-job.mjs', 'node --print "text" /a/review-loop-cli.mjs',
      'node -e0 /a/review-job.mjs', 'node -p0 /a/review-loop-cli.mjs',
      '/bin/sh /a/review-job.mjs', 'grep /a/review-job.mjs', 'vim scripts/operations/review-loop-cli.mjs',
      '/usr/bin/grep scripts/operations/review-job.mjs', '/usr/bin/vim scripts/operations/review-loop-cli.mjs',
      'node tool inspect scripts/operations/review-job.mjs',
    ], 0],
    ['parent cycles terminate and unrelated loops still count', [
      '10 11 node other.mjs', '11 10 node /a/review-loop-cli.mjs',
    ], 1],
  ])('counts live rounds: %s', (_name, lines, expected, isScriptFile) => {
    expect(countLiveReviewRounds(lines, { isScriptFile })).toBe(expected);
  });

  it('resolves ambiguous absolute script paths on disk and holds when the listing cannot distinguish them', async () => {
    const { liveReviewRoundBudget } = await import('../review-daemon.mjs');
    const root = mkdtempSync(join(tmpdir(), 'review-paths-'));
    const prefix = join(root, 'Review.mjs');
    const script = join(`${prefix} Work`, 'review-job.mjs');
    try {
      mkdirSync(`${prefix} Work`);
      writeFileSync(script, '');
      const read = () => liveReviewRoundBudget({ env: { WE_REVIEW_MAX_LIVE_ROUNDS: '3' }, listCommands: () => `node ${script} run --pr=1` });
      expect(read()).toMatchObject({ live: 1, left: 2 });
      // Both argv interpretations now name real files: taking either interpretation could undercount.
      writeFileSync(prefix, '');
      expect(read()).toMatchObject({ left: 0, reason: expect.stringContaining('ambiguous script path') });
      expect(liveReviewRoundBudget({ env: { WE_REVIEW_MAX_LIVE_ROUNDS: '3' }, listCommands: () => 'node /missing/Review.mjs Work/review-job.mjs' }))
        .toMatchObject({ left: 0, reason: expect.stringContaining('ambiguous script path') });
      expect(liveReviewRoundBudget({ env: { WE_REVIEW_MAX_LIVE_ROUNDS: '3' }, listCommands: () => `node ${prefix} inspect scripts/operations/review-job.mjs` }))
        .toMatchObject({ live: 0, left: 3 });
      for (const files of ['x'.repeat(1500), Array(150).fill('scripts/some-file.mjs').join(' ')]) {
        expect(liveReviewRoundBudget({ env: { WE_REVIEW_MAX_LIVE_ROUNDS: '3' }, listCommands: () => `node ${prefix} --files=${files} scripts/operations/review-job.mjs` }))
          .toMatchObject({ live: 0, left: 3 });
      }
      const shortPrefix = join(root, 'Review');
      const otherScript = join(`${shortPrefix} Work`, 'review-loop-cli.mjs');
      mkdirSync(`${shortPrefix} Work`);
      writeFileSync(otherScript, '');
      writeFileSync(shortPrefix, '');
      expect(liveReviewRoundBudget({ env: { WE_REVIEW_MAX_LIVE_ROUNDS: '3' }, listCommands: () => `node ${otherScript} --pr=1` }))
        .toMatchObject({ left: 0, reason: expect.stringContaining('ambiguous script path') });
      const dashScript = join(root, 'Review -Work', 'review-job.mjs');
      mkdirSync(join(root, 'Review -Work'));
      writeFileSync(dashScript, '');
      // The extensionless prefix from the previous case makes this command ambiguous too.
      expect(liveReviewRoundBudget({ env: { WE_REVIEW_MAX_LIVE_ROUNDS: '3' }, listCommands: () => `node ${dashScript} run --pr=1` }))
        .toMatchObject({ left: 0, reason: expect.stringContaining('ambiguous script path') });
      rmSync(shortPrefix);
      // Once only the full script exists, the option-like directory fragment must not hide it.
      expect(liveReviewRoundBudget({ env: { WE_REVIEW_MAX_LIVE_ROUNDS: '3' }, listCommands: () => `node ${dashScript} run --pr=1` }))
        .toMatchObject({ live: 1, left: 2 });
      expect(liveReviewRoundBudget({ env: { WE_REVIEW_MAX_LIVE_ROUNDS: '3' }, listCommands: () => 'node Review Work/scripts/operations/review-job.mjs run --pr=1' }))
        .toMatchObject({ left: 0, reason: expect.stringContaining('ambiguous script path') });
      expect(() => countLiveReviewRounds(['node /a/Review Work/review-job.mjs'], {
        isScriptFile: () => { throw Object.assign(new Error('unreadable'), { code: 'EACCES' }); },
      })).toThrow('unreadable');
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it('a cap-bound tick says the live-review cap held the review, never "no acquirable lane"', async () => {
    const { liveReviewRoundBudget } = await import('../review-daemon.mjs');
    const budget = liveReviewRoundBudget({ env: { WE_REVIEW_MAX_LIVE_ROUNDS: '3' }, listCommands: () => 'node a/review-job.mjs run\nnode b/review-job.mjs run\nnode c/review-job.mjs run' });
    const prs = [100, 101].map((number) => ({ number, labels: [{ name: 'review:human' }] }));
    const out = runReviewTick({ reconcile: () => reviewsPlan(2), readPrs: () => prs, readAgents: () => [], dispatch: vi.fn(),
      tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [], acquirableLanes: () => 40, liveReviewBudget: budget });
    expect(out.deferredForLanes).toBe(0);
    expect(out.deferredForCap).toBe(2);
    const reasons = out.pendingNotDispatched.flatMap((p) => p.reasons).join('\n');
    expect(reasons).toMatch(/held by the live-review cap \(live review rounds 3 of maxLiveReviewRounds=3 \(env\); 40 lane\(s\) acquirable\)/);
    expect(reasons).not.toMatch(/no acquirable lane/);
    const starved = runReviewTick({ reconcile: () => reviewsPlan(2), readPrs: () => prs, readAgents: () => [], dispatch: vi.fn(),
      tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [], acquirableLanes: () => 0 });
    expect(starved.deferredForLanes).toBe(2);
    expect(starved.pendingNotDispatched[0].reasons.join('\n')).toMatch(/no acquirable lane this tick \(0 acquirable\)/);
  });

  it('refreshes the cap deferral reason to live 6 of 6 after four starts, rather than reporting the initial 2 of 6', () => {
    const liveReviewBudget = { left: 4, live: 2, max: 6, reason: 'live review rounds 2 of maxLiveReviewRounds=6 (env)' };
    const dispatch = vi.fn(({ pr }) => ({ agentId: `agent-${pr}` }));
    const prs = Array.from({ length: 5 }, (_, i) => ({ number: 100 + i, labels: ['review:pending'] }));
    const out = runReviewTick({ reconcile: () => reviewsPlan(5), dispatch, liveReviewBudget,
      readPrs: () => prs, readAgents: () => [], tagRound: () => {}, tagStatus: () => {},
      statusCandidates: () => [], acquirableLanes: () => 10,
    });
    expect(dispatch).toHaveBeenCalledTimes(4);
    expect(out.dispatched).toHaveLength(4);
    expect(liveReviewBudget.left).toBe(0);
    expect(out.deferredForCap).toBe(1);
    expect(out.pendingNotDispatched).toHaveLength(1);
    const reasons = out.pendingNotDispatched.flatMap(p => p.reasons).join('\n');
    expect(reasons).toContain('held by the live-review cap');
    expect(reasons).not.toContain('live review rounds 2 of maxLiveReviewRounds=6');
    expect(reasons).toContain('live review rounds 6 of maxLiveReviewRounds=6 (env)');
    expect(out.deferredForCapReason).toContain('live review rounds 6 of maxLiveReviewRounds=6 (env)');
  });

  it('reports host start exhaustion with one review owed and live 2 of 6, never a live-review cap hold while capacity remains', () => {
    const liveReviewBudget = { left: 4, live: 2, max: 6, reason: 'live review rounds 2 of maxLiveReviewRounds=6 (env)' };
    const dispatch = vi.fn(({ pr }) => ({ agentId: `agent-${pr}` }));
    const redTeamOnSkip = vi.fn(({ capacity }) => {
      if (capacity.remainingStarts < 1) return { dispatched: [] };
      capacity.take();
      capacity.remainingStarts--;
      capacity.budget.left--;
      return { dispatched: [{ prNumber: 900, agentId: 'red-team' }] };
    });
    const out = runReviewTick({ reconcile: () => reviewsPlan(2), dispatch, redTeamOnSkip, liveReviewBudget,
      hostAdmission: () => ({ admitted: true, maxPerTick: 2 }),
      readPrs: () => [{ number: 100, labels: ['review:pending'] }, { number: 101, labels: ['review:pending'] }], readAgents: () => [],
      tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [], acquirableLanes: () => 10,
    });
    expect(out.pendingNotDispatched).toHaveLength(1);
    const reasons = out.pendingNotDispatched.flatMap(p => p.reasons).join('\n');
    expect(reasons).toContain('per-tick review start budget (2 of 2 used this tick; host admitted: not checked)');
    expect(reasons).not.toContain('held by the live-review cap');
    expect(liveReviewBudget.left).toBe(2);
    expect(out).toMatchObject({ deferredForHost: 1, deferredForCap: 0, deferredForCapReason: null });
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(out.redTeamOnSkip.dispatched).toHaveLength(1);
  });

  it('scarce review seats go main-fix first, then review:human / ready-to-merge, oldest first', async () => {
    const { orderReviewsForDispatch } = await import('../review-daemon.mjs');
    const reviews = [{ prNumber: 9 }, { prNumber: 8 }, { prNumber: 7 }, { prNumber: 6, mainFix: true }, { prNumber: 5 }];
    const labelsByPr = new Map([[8, [{ name: 'review:human' }]], [9, ['ready-to-merge']]]);
    expect(orderReviewsForDispatch(reviews, { labelsByPr }).map((r) => r.prNumber)).toEqual([6, 8, 9, 5, 7]);
    // red-team request rows keep their slots (the main-fix red-team is placed first on purpose)
    const withRedTeam = [{ prNumber: 20, redTeamRequest: {} }, { prNumber: 9 }, { prNumber: 8 }, { prNumber: 3, carriedAcceptHead: 'a' }];
    expect(orderReviewsForDispatch(withRedTeam, { labelsByPr }).map((r) => r.prNumber)).toEqual([20, 8, 9, 3]);
    const dispatch = vi.fn(({ pr }) => ({ agentId: `agent-${pr}` }));
    runReviewTick({ reconcile: () => ({ dispatch: reviews.map((r) => ({ kind: 'review', ...r })), refusals: [] }),
      readPrs: () => [5, 6, 7, 8, 9].map((number) => ({ number, labels: labelsByPr.get(number) ?? [] })), readAgents: () => [],
      dispatch, tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [], acquirableLanes: () => 2 });
    expect(dispatch.mock.calls.map(([o]) => o.pr)).toEqual([6, 8]);
  });

  it('deferred reviews still feed statusCandidates (the whole owed list, not just what got dispatched)', () => {
    const statusCandidates = vi.fn(() => []);
    runReviewTick({
      reconcile: () => reviewsPlan(4), dispatch: vi.fn(({ pr }) => ({ agentId: `agent-${pr}` })),
      tagRound: () => {}, tagStatus: () => {}, statusCandidates, acquirableLanes: () => 1,
    });
    expect(statusCandidates).toHaveBeenCalledTimes(1);
    expect(statusCandidates.mock.calls[0][0]).toHaveLength(4); // all 4 owed reviews, not just the 1 dispatched
  });
});

describe('review dispatch waiting history', () => {
  const state = () => ({ firstOwedAt: new Map(), lastDispatched: new Map() });
  function tick(dispatchState, numbers, options = {}) {
    return runReviewTick({ repo: 'web-everything/web-everything', dispatchState,
      reconcile: () => ({ dispatch: numbers.map(prNumber => ({ kind: 'review', prNumber, headRefOid: 'head', attempts: 0 })), refusals: [] }),
      readPrs: () => numbers.map(number => ({ number, headRefOid: 'head', labels: ['review:pending'] })),
      readAgents: () => [], dispatch: () => ({ agentId: 'review' }),
      tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [],
      acquirableLanes: () => 10, now: () => 100,
      diagnoseJob: () => ({ exitCode: 1, signal: null, lastErrorLine: 'fatal: job failed' }),
      writeJobDiagnosis: () => {}, ...options });
  }

  it('serves continuously owed higher PRs before newly owed lower PRs, removes cleared ages, and isolates repos', () => {
    const history = state();
    tick(history, [7012, 7013], { acquirableLanes: () => 0 });
    const dispatch = vi.fn(() => ({}));
    tick(history, [6933, 7013, 7012], { now: () => 200, dispatch,
      hostAdmission: () => ({ admitted: true, maxPerTick: 2 }) });
    expect(dispatch.mock.calls.map(([o]) => o.pr)).toEqual([7012, 7013]);
    tick(history, [7012], { repo: 'frontier-ui/frontierui', now: () => 250, acquirableLanes: () => 0 });
    tick(history, [6933, 7013], { now: () => 300, acquirableLanes: () => 0 });
    expect(history.firstOwedAt.has('web-everything/web-everything#7012')).toBe(false);
    expect(history.firstOwedAt.get('frontier-ui/frontierui#7012')).toBe(250);
    tick(history, [7012, 6933, 7013], { now: () => 400, dispatch });
    expect(dispatch.mock.calls.slice(2).map(([o]) => o.pr)).toEqual([7013, 6933, 7012]);
  });

  it('keeps rank and red-team slots ahead of age, and leaves inputs unchanged', async () => {
    const { orderReviewsForDispatch } = await import('../review-daemon.mjs');
    const reviews = [{ prNumber: 1 }, { prNumber: 2 }, { prNumber: 3, redTeamRequest: {} },
      { prNumber: 4 }, { prNumber: 5, mainFix: true }, { prNumber: 6 }];
    const owedSince = new Map([[1, 20], [2, 10], [4, 100], [5, 200], [6, 10]]);
    const labelsByPr = new Map([[4, ['review:human']]]);
    expect(orderReviewsForDispatch(reviews, { owedSince, labelsByPr }).map(r => r.prNumber)).toEqual([5, 4, 3, 2, 6, 1]);
    expect(reviews.map(r => r.prNumber)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(owedSince.get(2)).toBe(10);
  });

  it('explains exhausted shared starts with the original budget and admitted memory reason', async () => {
    const { sharedHostBudget } = await import('../review-daemon.mjs');
    const reason = 'host load 0.28, memory fine source=memory-pressure';
    const hostAdmission = sharedHostBudget(() => ({ admitted: true, maxPerTick: 1, reason }));
    tick(state(), [1], { hostAdmission });
    const out = tick(state(), [2], { repo: 'frontier-ui/frontierui', hostAdmission });
    expect(out.pendingNotDispatched[0].reasons).toEqual([
      `review owed, held by the per-tick review start budget (1 of 1 used this tick; host admitted: ${reason})`,
    ]);
    expect(out.deferredForHost).toBe(1);
    expect(out.deferredForLanes).toBe(0);
  });

  it('holds an admitted zero shared budget across repos with the start-budget message', async () => {
    const { sharedHostBudget } = await import('../review-daemon.mjs');
    const check = vi.fn(() => ({ admitted: true, maxPerTick: 0, reason: 'host ok' }));
    const hostAdmission = sharedHostBudget(check);
    const dispatch = vi.fn();
    for (const repo of ['web-everything/web-everything', 'frontier-ui/frontierui']) {
      const out = tick(state(), [1], { repo, hostAdmission, dispatch });
      expect(out.pendingNotDispatched[0].reasons).toEqual([
        'review owed, held by the per-tick review start budget (0 of 0 used this tick; host admitted: host ok)',
      ]);
      expect(out.deferredForHost).toBe(1);
      expect(out.failed).toEqual([]);
    }
    expect(dispatch).not.toHaveBeenCalled();
    expect(hostAdmission()).toMatchObject({ maxPerTick: 0, startBudget: 0 });
    expect(check).toHaveBeenCalledTimes(1);
  });

  it('records a dead same-head job as no-verdict once, retries immediately, and retains its owed age', () => {
    const history = state();
    const log = vi.fn();
    tick(history, [7012], { dispatch: () => ({ mode: 'job', jobPid: 42 }) });
    const dispatch = vi.fn(() => ({}));
    const tagRound = vi.fn();
    const out = tick(history, [6933, 7012], { now: () => 200, isPidAlive: () => false, log, dispatch, tagRound,
      hostAdmission: () => ({ admitted: true, maxPerTick: 1 }) });
    expect(out.endedNoVerdict).toEqual([{ prNumber: 7012, reason: 'review-job-ended-no-verdict', jobPid: 42,
      diagnosis: 'exit=1 signal=? last="fatal: job failed"' }]);
    expect(log).toHaveBeenCalledWith('review-daemon: web-everything/web-everything#7012 review-job-ended-no-verdict (job pid 42; exit=1 signal=? last="fatal: job failed") - will retry');
    expect(dispatch.mock.calls.map(([o]) => o.pr)).toEqual([7012]);
    expect(tagRound).toHaveBeenCalledWith(expect.objectContaining({ pr: 7012, round: 1 }));
    expect(history.firstOwedAt.get('web-everything/web-everything#7012')).toBe(100);
    expect(out.failed).toEqual([]);
    const next = tick(history, [7012], { isPidAlive: () => false, acquirableLanes: () => 0, log });
    expect(next.endedNoVerdict).toBeUndefined();
    expect(log).toHaveBeenCalledTimes(1);
  });

  it('stores the dispatch slug and diagnoses it before retrying', () => {
    const history = state();
    tick(history, [7012], { dispatch: () => ({ jobPid: 42, sessionSlug: 'review-we-7012' }) });
    expect(history.lastDispatched.get('web-everything/web-everything#7012')).toEqual({ pid: 42, head: 'head', slug: 'review-we-7012' });
    const diagnoseJob = vi.fn(() => ({ exitCode: null, signal: 'SIGTERM', lastErrorLine: 'stopped', tail: 'stopped', marker: true }));
    const writeJobDiagnosis = vi.fn();
    const out = tick(history, [7012], { isPidAlive: () => false, diagnoseJob, writeJobDiagnosis });
    expect(diagnoseJob).toHaveBeenCalledWith({ slug: 'review-we-7012', pid: 42 });
    expect(writeJobDiagnosis).toHaveBeenCalledWith({ slug: 'review-we-7012', pid: 42 }, expect.objectContaining({ tail: 'stopped' }));
    expect(out.endedNoVerdict[0].diagnosis).toBe('exit=? signal=SIGTERM last="stopped"');
  });

  it('derives the canonical slug for historical dispatch state without a slug', () => {
    const history = state();
    history.lastDispatched.set('we#7012', { pid: 42, head: 'head' });
    const diagnoseJob = vi.fn(() => ({ exitCode: 2, signal: null, lastErrorLine: 'error' }));
    const out = tick(history, [7012], { repo: 'we', isPidAlive: () => false, diagnoseJob });
    expect(diagnoseJob).toHaveBeenCalledWith({ slug: 'review-7012', pid: 42 });
    expect(out.endedNoVerdict[0].diagnosis).toBe('exit=2 signal=? last="error"');
  });

  it.each(['read', 'write'])('diagnostic %s failure never stops the tick or retry', failure => {
    const history = state();
    tick(history, [7012], { dispatch: () => ({ jobPid: 42, sessionSlug: 'review-we-7012' }) });
    const dispatch = vi.fn(() => ({}));
    const out = tick(history, [7012], { isPidAlive: () => false, dispatch,
      ...(failure === 'read' ? { diagnoseJob: () => { throw Error('denied'); } }
        : { writeJobDiagnosis: () => { throw Error('denied'); } }) });
    expect(out.endedNoVerdict[0].diagnosis).toBe(failure === 'read'
      ? 'exit=? signal=? last="diagnosis unavailable"' : 'exit=1 signal=? last="fatal: job failed"');
    expect(dispatch).toHaveBeenCalledTimes(1);
  });

  it.each([
    { head: 'head', alive: true }, { head: 'head', alive: null },
    { head: 'changed', alive: false }, { head: null, alive: false },
  ])('does not claim no-verdict without a dead same-head job: %j', ({ head, alive }) => {
    const history = state();
    history.lastDispatched.set('web-everything/web-everything#7012', { pid: 42, head });
    const log = vi.fn();
    const out = tick(history, [7012], { isPidAlive: () => alive, log, acquirableLanes: () => 0 });
    expect(out.endedNoVerdict).toBeUndefined();
    expect(log).not.toHaveBeenCalled();
  });

  it('yields to peers from the second consecutive no-verdict, with one start per tick and no cooldown', () => {
    const history = state(); // Older injected state has no counter map yet.
    const dispatch = vi.fn(() => ({ mode: 'job', jobPid: 42 }));
    const log = vi.fn();
    const options = { dispatch, log, isPidAlive: () => false,
      hostAdmission: () => ({ admitted: true, maxPerTick: 1 }) };
    tick(history, [7012], options);
    const first = tick(history, [7012, 7013], { ...options, now: () => 200 });
    expect(first.endedNoVerdict).toHaveLength(1);
    expect(history.firstOwedAt.get('web-everything/web-everything#7012')).toBe(100);
    const second = tick(history, [7012, 7013], { ...options, now: () => 300 });
    expect(second.endedNoVerdict).toEqual([{ prNumber: 7012, reason: 'review-job-ended-no-verdict', jobPid: 42,
      diagnosis: 'exit=1 signal=? last="fatal: job failed"' }]);
    expect(history.firstOwedAt.get('web-everything/web-everything#7012')).toBe(300);
    expect(history.noVerdictCounts.get('web-everything/web-everything#7012')).toEqual({ head: 'head', count: 2 });
    tick(history, [7012, 7013], { ...options, now: () => 400 });
    tick(history, [7012, 7013], { ...options, now: () => 500 });
    tick(history, [7012, 7013], { ...options, now: () => 600 });
    expect(dispatch.mock.calls.map(([o]) => o.pr)).toEqual([7012, 7012, 7013, 7013, 7012, 7013]);
    expect(log.mock.calls.filter(([line]) => line.includes('review-job-ended-no-verdict'))).toHaveLength(5);
  });

  it.each([true, false])('retains age and retry history through live-process refusals (known open PRs: %s)', (knownOpen) => {
    const history = state();
    tick(history, [7012], { dispatch: () => ({ jobPid: 42 }) });
    tick(history, [7012], { now: () => 200, isPidAlive: () => false, dispatch: () => ({ jobPid: 43 }) });
    tick(history, [], { now: () => 300,
      readPrs: knownOpen ? () => [{ number: 7012, headRefOid: 'head', labels: [] }] : null,
      reconcile: () => ({ dispatch: [], refusals: [{ prNumber: '7012', kind: 'live-process' }] }) });
    expect(history.firstOwedAt.get('web-everything/web-everything#7012')).toBe(100);
    expect(history.lastDispatched.get('web-everything/web-everything#7012')).toEqual({ pid: 43, head: 'head' });
    expect(history.noVerdictCounts.get('web-everything/web-everything#7012')).toEqual({ head: 'head', count: 1 });
    const out = tick(history, [7012], { now: () => 400, isPidAlive: () => false });
    expect(out.endedNoVerdict).toHaveLength(1);
    expect(history.firstOwedAt.get('web-everything/web-everything#7012')).toBe(400);
  });

  it.each(['not-owed', 'closed', 'head-changed', 'refused-head-changed'])('clears consecutive no-verdict history when %s', (reason) => {
    const history = state();
    const key = 'web-everything/web-everything#7012';
    tick(history, [7012], { dispatch: () => ({ jobPid: 42 }) });
    tick(history, [7012], { isPidAlive: () => false });
    history.noVerdictCounts.set('frontier-ui/frontierui#7012', { head: 'head', count: 2 });
    const changed = reason.includes('head-changed');
    tick(history, reason === 'head-changed' ? [7012] : [], {
      acquirableLanes: () => 0,
      readPrs: () => reason === 'closed' ? [] : [{ number: 7012, headRefOid: changed ? 'new-head' : 'head', labels: [] }],
      ...(reason === 'head-changed' ? { reconcile: () => ({ dispatch: [{ kind: 'review', prNumber: 7012, headRefOid: 'new-head' }], refusals: [] }) } : {}),
      ...(reason === 'closed' || reason === 'refused-head-changed'
        ? { reconcile: () => ({ dispatch: [], refusals: [{ prNumber: 7012, kind: 'live-process' }] }) } : {}),
    });
    expect(history.noVerdictCounts.has(key)).toBe(false);
    expect(history.noVerdictCounts.get('frontier-ui/frontierui#7012')).toEqual({ head: 'head', count: 2 });
    if (!changed) expect(history.firstOwedAt.has(key)).toBe(false);
    tick(history, [7012], { dispatch: () => ({ jobPid: 43 }) });
    const age = history.firstOwedAt.get(key);
    const out = tick(history, [7012], { now: () => 500, isPidAlive: () => false });
    expect(out.endedNoVerdict).toHaveLength(1);
    expect(history.noVerdictCounts.get(key)).toEqual({ head: 'head', count: 1 });
    expect(history.firstOwedAt.get(key)).toBe(age);
  });

  it('deletes the ended job before logging and still retries and tags when the logger throws', () => {
    const history = state();
    const key = 'web-everything/web-everything#7012';
    tick(history, [7012], { dispatch: () => ({ jobPid: 42 }) });
    const deletedBeforeLog = [];
    const log = vi.fn(() => {
      deletedBeforeLog.push(!history.lastDispatched.has(key));
      throw new Error('logger unavailable');
    });
    const dispatch = vi.fn(() => ({}));
    const tagRound = vi.fn();
    const out = tick(history, [7012], { isPidAlive: () => false, log, dispatch, tagRound });
    expect(deletedBeforeLog).toEqual([true]);
    expect(out.endedNoVerdict).toHaveLength(1);
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(tagRound).toHaveBeenCalledWith(expect.objectContaining({ pr: 7012, round: 1 }));
    expect(history.lastDispatched.has(key)).toBe(false);
    expect(tick(history, [7012], { isPidAlive: () => false, log }).endedNoVerdict).toBeUndefined();
    expect(log).toHaveBeenCalledTimes(1);
  });
});

// Card x5kagse (epic #4075/#3383) — the follow-up to #2717: while the operator's Claude login is broken, no NEW
// review session is dispatched. Mirrors the acquirableLanes suite just above (`paused` behaves exactly like
// `acquirableLanes: () => 0`, but for a different cause) — see `we:scripts/conveyor/claude-auth-health.mjs`'s
// own file header for the full incident and design.
describe('runReviewTick — the Claude-auth-broken gate skips dispatch outright (card x5kagse)', () => {
  const owedPlan = (entries, refusals = []) => ({ dispatch: entries, refusals });
  const reviewsPlan = (n) => owedPlan(Array.from({ length: n }, (_, i) => ({ kind: 'review', prNumber: 100 + i, attempts: 0 })));

  it('paused: dispatches nothing, defers every owed review under deferredForAuth (never deferredForLanes)', () => {
    const dispatch = vi.fn();
    const out = runReviewTick({
      reconcile: () => reviewsPlan(3), dispatch, tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [],
      paused: true, pauseReason: 'paused: Claude login expired — run /login',
    });
    expect(dispatch).not.toHaveBeenCalled();
    expect(out.reviewsOwed).toBe(3); // still owed — a pause is not a loss
    expect(out.deferredForAuth).toBe(3);
    expect(out.deferredForLanes).toBe(0);
    expect(out.authPaused).toBe(true);
    expect(out.authPauseReason).toBe('paused: Claude login expired — run /login');
  });

  it('paused overrides an otherwise-generous acquirableLanes — the gate is checked first', () => {
    const dispatch = vi.fn();
    const out = runReviewTick({
      reconcile: () => reviewsPlan(2), dispatch, tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [],
      acquirableLanes: () => 10, paused: true,
    });
    expect(dispatch).not.toHaveBeenCalled();
    expect(out.deferredForAuth).toBe(2);
  });

  it('not paused (the default): behaves exactly as every pre-existing test already proves — no authPaused/deferredForAuth cost', () => {
    const dispatch = vi.fn(({ pr }) => ({ agentId: `agent-${pr}` }));
    const out = runReviewTick({ reconcile: () => reviewsPlan(2), dispatch, tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [] });
    expect(dispatch).toHaveBeenCalledTimes(2);
    expect(out.authPaused).toBe(false);
    expect(out.deferredForAuth).toBe(0);
    expect(out.authPauseReason).toBeNull();
  });

  it('deferred (paused) reviews still feed statusCandidates — nothing owed is silently dropped', () => {
    const statusCandidates = vi.fn(() => []);
    runReviewTick({
      reconcile: () => reviewsPlan(4), dispatch: vi.fn(), tagRound: () => {}, tagStatus: () => {},
      statusCandidates, paused: true,
    });
    expect(statusCandidates.mock.calls[0][0]).toHaveLength(4);
  });
});

describe('runReviewTickAllRepos — the Claude-auth-broken gate is computed ONCE and forwarded to every repo (card x5kagse)', () => {
  it('paused: no repo\'s tick ever dispatches, and the aggregate reports authPaused/authPauseReason', () => {
    const dispatch = vi.fn();
    const tick = (opts) => runReviewTick({
      reconcile: () => ({ dispatch: [{ kind: 'review', prNumber: 1, attempts: 0 }], refusals: [] }),
      dispatch, tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [], ...opts,
    });
    const out = runReviewTickAllRepos({ startIndex: 0,
      repos: ['web-everything/web-everything', 'frontier-ui/frontierui'], tick,
      authGateOverride: () => ({ paused: true, reason: 'paused: Claude login expired — run /login' }),
    });
    expect(dispatch).not.toHaveBeenCalled();
    expect(out.dispatched).toEqual([]);
    expect(out.deferredForAuth).toBe(2); // one owed review per repo, both deferred
    expect(out.authPaused).toBe(true);
    expect(out.authPauseReason).toBe('paused: Claude login expired — run /login');
  });

  it('not paused via authGateOverride: dispatch proceeds exactly as an unpaused tick would', () => {
    const dispatch = vi.fn(({ pr }) => ({ agentId: `a${pr}` }));
    const tick = (opts) => runReviewTick({
      reconcile: () => ({ dispatch: [{ kind: 'review', prNumber: 1, attempts: 0 }], refusals: [] }),
      dispatch, tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [], ...opts,
    });
    const out = runReviewTickAllRepos({ startIndex: 0,
      repos: ['web-everything/web-everything'], tick, authGateOverride: () => ({ paused: false, reason: null }),
    });
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(out.authPaused).toBe(false);
  });

  it('with a fake `tick` (not the real runReviewTick) and no authGateOverride, the gate defaults unpaused rather than shelling out (test hermeticity)', () => {
    const tick = vi.fn(() => ({ reviewsOwed: 0, dispatched: [], failed: [], refusals: 0 }));
    const out = runReviewTickAllRepos({ startIndex: 0, repos: ['web-everything/web-everything'], tick });
    expect(out.authPaused).toBe(false);
    expect(tick).toHaveBeenCalledWith({ repo: 'web-everything/web-everything', paused: false, pauseReason: null });
  });
});

describe('buildCliDaemonEffects.onTick — logs the exact pause line when authPaused (card x5kagse)', () => {
  it('logs the required wording when result.authPaused is true', () => {
    const lines = [];
    const fx = buildCliDaemonEffects({ owner: 'o', log: { error: (l) => lines.push(l) }, reapSessions: () => null, runReview: () => ({}) });
    fx.onTick({
      repos: [{ repo: 'web-everything/web-everything' }], reviewsOwed: 0, dispatched: [], failed: [],
      authPaused: true, authPauseReason: 'paused: Claude login expired — run /login',
    });
    expect(lines).toContain('review-daemon: paused: Claude login expired — run /login');
  });

  it('logs nothing extra when not paused', () => {
    const lines = [];
    const fx = buildCliDaemonEffects({ owner: 'o', log: { error: (l) => lines.push(l) }, reapSessions: () => null, runReview: () => ({}) });
    fx.onTick({ repos: [{ repo: 'web-everything/web-everything' }], reviewsOwed: 0, dispatched: [], failed: [], authPaused: false });
    expect(lines.some((l) => l.includes('paused: Claude login expired'))).toBe(false);
  });
});

describe('buildCliDaemonEffects.onTick — logs an accept carry-forward entry from the hold-reconcile sweep (card xu7kxtt)', () => {
  it('logs stamp restore and refusal outcomes with their reasons and strips terminal controls', () => {
    const lines = [];
    const fx = buildCliDaemonEffects({ owner: 'o', log: { error: (l) => lines.push(l) }, reapSessions: () => null, runReview: () => ({}) });
    fx.onTick({
      repos: [{ repo: 'o/n' }], reviewsOwed: 0, dispatched: [], failed: [],
      holdReconcile: [
        { repo: 'o/n', num: 6244, stampRestore: 'restore', detail: { reason: 'history agrees' } },
        { repo: 'o/n', num: 7, stampRestore: 'refuse', detail: { reason: 'unreadable\nedit\u001b' } },
      ],
    });
    expect(lines).toContain('review-daemon: o/n#6244 author-stamp restore - history agrees');
    expect(lines).toContain('review-daemon: o/n#7 author-stamp refuse - unreadable edit ');
  });

  // PR #4631 round 5 (same class as the sweep call): the log line that makes a carry visible was wired with no test, so deleting it
  // left the daemon carrying clearances silently.
  it('logs the carry outcome, its detail and its error, one line per entry', () => {
    const lines = [];
    const fx = buildCliDaemonEffects({ owner: 'o', log: { error: (l) => lines.push(l) }, reapSessions: () => null, runReview: () => ({}) });
    fx.onTick({
      repos: [{ repo: 'web-everything/web-everything' }], reviewsOwed: 0, dispatched: [], failed: [],
      holdReconcile: [
        { repo: 'web-everything/web-everything', num: 4535, carry: 'carried', detail: 'ok' },
        { repo: 'web-everything/web-everything', num: 0, carry: 'sweep-failed', error: 'comments unreadable' },
      ],
    });
    expect(lines).toContain('review-daemon: web-everything/web-everything#4535 accept carry-forward carried — ok');
    expect(lines).toContain('review-daemon: web-everything/web-everything#0 accept carry-forward sweep-failed (FAILED: comments unreadable)');
  });
});

describe('runReviewTickAllRepos — #3383 bug 3: deferredForLanes aggregates across repos', () => {
  it('sums each repo tick\'s own deferredForLanes into the combined total', () => {
    const tick = vi.fn()
      .mockReturnValueOnce({ reviewsOwed: 3, dispatched: [], failed: [], refusals: 0, reconcileError: null, deferredForLanes: 2 })
      .mockReturnValueOnce({ reviewsOwed: 1, dispatched: [], failed: [], refusals: 0, reconcileError: null, deferredForLanes: 0 });
    const out = runReviewTickAllRepos({ startIndex: 0, repos: ['web-everything/web-everything', 'frontier-ui/frontierui'], tick });
    expect(out.deferredForLanes).toBe(2);
  });
});

describe('defaultAcquirableLaneCount — wiring only (never a real lane-pool/git call in this test)', () => {
  it('is exported as a function taking {repo}', () => {
    expect(typeof defaultAcquirableLaneCount).toBe('function');
  });
});

describe('runReviewTick — reconcile itself is isolated (regression, #xvzwiew live-caught 2026-09-23)', () => {
  // Live production evidence (`~/workspace/wev-review-daemon/.conveyor/review-daemon.log`):
  //   review-daemon: frontier-ui/frontierui#? failed (non-fatal): spawnSync claude ENOENT
  //   review-daemon: frontier-ui/frontierui reconcile failed (non-fatal, other repos unaffected): spawnSync claude ENOENT
  // Both lines were ONE underlying failure — `reconcile-pass.mjs`'s own `claude agents --json` read throwing —
  // reported twice and misleadingly: the first line reads as if a SPECIFIC PR's review dispatch failed, but no
  // PR was ever identified (reconcile crashed before `dispatch` could even be reached).
  const throwingClaudeSpawn = () => {
    const err = new Error('spawnSync claude ENOENT');
    err.code = 'ENOENT';
    throw err;
  };

  it('a reconcile throw no longer escapes runReviewTick — it comes back as reconcileError, not a thrown exception', () => {
    const reconcile = vi.fn(() => throwingClaudeSpawn());
    const dispatch = vi.fn();
    expect(() => runReviewTick({ reconcile, dispatch, tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [] }))
      .not.toThrow();
    const out = runReviewTick({ reconcile, dispatch, tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [] });
    expect(out).toEqual({
      reviewsOwed: 0, dispatched: [], failed: [], refusals: 0, reconcileError: 'spawnSync claude ENOENT', deferredForLanes: 0,
      staleStatusSwept: [], staleConflictStatusCleared: [],
      holdReconcile: [], holdReconcileError: null,
    });
    expect(dispatch).not.toHaveBeenCalled(); // reconcile crashed before any PR was identified
  });

  it('a DEFERRED PR read is "owed unknown" on the reconcile-failed channel, never a silent 0 owed', () => {
    const reconcile = vi.fn(() => ({ outcome: 'deferred-low-budget', deferred: true, message: 'author lookup throttled', dispatch: [], refusals: [], notes: [], prs: 0, agents: 0 }));
    const out = runReviewTick({ reconcile, dispatch: () => ({}), tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [] });
    expect(out.reviewsOwed).toBe(0);
    expect(out.reconcileError).toMatch(/deferred.*owed unknown.*author lookup throttled/);
  });

  it('a successful reconcile still reports reconcileError: null (never undefined)', () => {
    const reconcile = vi.fn(() => ({ dispatch: [], refusals: [] }));
    const out = runReviewTick({ reconcile, dispatch: () => ({}), tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [] });
    expect(out.reconcileError).toBeNull();
  });
});

describe('runReviewTick — repo reaches reconcile too (regression, #xvyuwtg live-caught 2026-09-22)', () => {
  // plateau-app PR #167 sat `review:pending` with nothing watching it: `repo` reached `dispatch`/`tagRound`/
  // `tagStatus` but `reconcile` was always called as `reconcile({})`, so a tick "for" plateau-app still
  // discovered WE's own PRs. Fixed by passing `{repo}` into `reconcile` too.
  it('reconcile is called with the SAME repo this tick was given, not unconditionally omitted', () => {
    const reconcile = vi.fn(() => ({ dispatch: [], refusals: [] }));
    runReviewTick({ reconcile, dispatch: () => ({}), tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [], repo: 'plateauapp/plateau-app' });
    // #4133 — also receives `readPrs`/`readAgents` closures now (the tick's own single reads, reused inside
    // reconcile rather than re-fetched); `objectContaining` keeps this assertion about `repo` specifically.
    expect(reconcile).toHaveBeenCalledWith(expect.objectContaining({ repo: 'plateauapp/plateau-app' }));
  });
});

// #4133 (epic #3383/#4075) — audit `we:reports/2026-09-24-daemon-blocking-antipatterns.md` finding R2: one
// `gh pr list` / `claude agents --json` per tick, reused by reconcile AND the tag helpers, never re-fetched
// once per PR.
describe('runReviewTick — #4133 shared reads (opt-in via readPrs/readAgents)', () => {
  it('omitting readPrs/readAgents (the default) passes the default branch without extra reads — tags get no currentLabels/agents', () => {
    const reconcile = vi.fn(() => ({ dispatch: [{ kind: 'review', prNumber: 10, attempts: 0 }], refusals: [] }));
    const tagRound = vi.fn();
    const tagStatus = vi.fn();
    runReviewTick({
      reconcile, dispatch: () => ({ agentId: 'a' }), tagRound, tagStatus,
      statusCandidates: () => [{ prNumber: 10 }],
    });
    expect(reconcile).toHaveBeenCalledWith({ repo: expect.any(String), defaultBranch: 'main' });
    expect(tagRound).toHaveBeenCalledWith(expect.objectContaining({ currentLabels: undefined }));
    expect(tagStatus).toHaveBeenCalledWith(expect.objectContaining({ agents: undefined, currentLabels: undefined }));
  });

  it('when opted in, readPrs/readAgents are each called ONCE per tick, never once per PR', () => {
    const prs = [{ number: 10, labels: [{ name: 'review:pending' }] }, { number: 20, labels: [{ name: 'review:pending' }] }];
    const agents = [{ name: 'review-10', state: 'working' }];
    const readPrs = vi.fn(() => prs);
    const readAgents = vi.fn(() => agents);
    const reconcile = vi.fn(() => ({
      dispatch: [{ kind: 'review', prNumber: 10, attempts: 0 }, { kind: 'review', prNumber: 20, attempts: 0 }],
      refusals: [],
    }));
    const tagRound = vi.fn();
    const tagStatus = vi.fn();
    runReviewTick({
      reconcile, readPrs, readAgents, dispatch: ({ pr }) => ({ agentId: `a${pr}` }), tagRound, tagStatus,
      statusCandidates: () => [{ prNumber: 10 }, { prNumber: 20 }],
    });
    expect(readPrs).toHaveBeenCalledTimes(1); // NOT once per PR, even though two PRs got tagged
    expect(readAgents).toHaveBeenCalledTimes(1);
  });

  it('reconcile receives readPrs/readAgents closures returning the SAME tick data (no second fetch inside reconcile)', () => {
    const prs = [{ number: 10, labels: [] }];
    const agents = [{ name: 'review-10', state: 'working' }];
    const readPrs = vi.fn(() => prs);
    const readAgents = vi.fn(() => agents);
    let reconcileSawPrs = null;
    let reconcileSawAgents = null;
    const reconcile = vi.fn(({ readPrs: innerReadPrs, readAgents: innerReadAgents }) => {
      reconcileSawPrs = innerReadPrs();
      reconcileSawAgents = innerReadAgents();
      return { dispatch: [], refusals: [] };
    });
    runReviewTick({ reconcile, readPrs, readAgents, dispatch: () => ({}), tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [] });
    expect(reconcileSawPrs).toBe(prs); // the identical array, not a re-fetched copy
    expect(reconcileSawAgents).toBe(agents);
    expect(readPrs).toHaveBeenCalledTimes(1); // reconcile's own closure call did NOT trigger a second real fetch
    expect(readAgents).toHaveBeenCalledTimes(1);
  });

  it('tagRound/tagStatus receive each PR\'s own already-fetched labels, and tagStatus reuses the tick\'s own agents for a PR NOT dispatched this tick', () => {
    const prs = [{ number: 10, labels: [{ name: 'review-round:1' }] }, { number: 20, labels: [{ name: 'review-status:reviewing' }] }];
    const agents = [{ name: 'review-20', state: 'blocked' }];
    const reconcile = vi.fn(() => ({ dispatch: [{ kind: 'review', prNumber: 10, attempts: 0 }], refusals: [{ prNumber: 20 }] }));
    const tagRound = vi.fn();
    const tagStatus = vi.fn();
    runReviewTick({
      reconcile, readPrs: () => prs, readAgents: () => agents, dispatch: () => ({ agentId: 'a' }), tagRound, tagStatus,
      statusCandidates: () => [{ prNumber: 10 }, { prNumber: 20 }],
    });
    expect(tagRound).toHaveBeenCalledWith(expect.objectContaining({ pr: 10, currentLabels: prs[0].labels }));
    expect(tagStatus).toHaveBeenCalledWith(expect.objectContaining({ pr: 20, agents, currentLabels: prs[1].labels }));
  });

  it('a PR dispatched THIS tick gets NO snapshot agents — its fresh job record postdates the pre-dispatch read, so tagStatus must re-list', () => {
    const prs = [{ number: 10, labels: [{ name: 'review:pending' }] }];
    const agents = []; // read before dispatch: the new review job is not in it yet
    const reconcile = vi.fn(() => ({ dispatch: [{ kind: 'review', prNumber: 10, attempts: 0 }], refusals: [] }));
    const tagStatus = vi.fn();
    runReviewTick({
      reconcile, readPrs: () => prs, readAgents: () => agents, dispatch: () => ({ mode: 'job', jobPid: 123 }), tagRound: () => {}, tagStatus,
      statusCandidates: () => [{ prNumber: 10 }],
    });
    expect(tagStatus).toHaveBeenCalledTimes(1);
    const arg = tagStatus.mock.calls[0][0];
    expect(arg.pr).toBe(10);
    expect(arg.agents).toBeUndefined(); // → tagReviewStatus falls back to its own fresh, job-aware listing
    expect(arg.currentLabels).toBe(prs[0].labels);
  });

  it('a readPrs/readAgents failure is isolated exactly like a reconcile failure — reconcileError, not a throw', () => {
    const readPrs = () => { throw new Error('gh: rate limited'); };
    const out = runReviewTick({ reconcile: () => ({ dispatch: [], refusals: [] }), readPrs, readAgents: () => [], dispatch: () => ({}), tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [] });
    expect(out.reconcileError).toBe('gh: rate limited');
    expect(out.dispatched).toEqual([]);
  });

  // Live 2026-10-09 22:43Z-00:00Z: the drain's self-sync smoke was rejected 3 times with only
  // "Command failed: gh pr list ... --json <16 fields>" — the error's first line is the command, gh's stderr
  // (the actual cause) sat on line 2+ and was dropped, then the held-state detail was cut at 300 chars.
  it('an execFileSync "Command failed" keeps gh stderr, cause FIRST, so a downstream 300-char cut never drops it', () => {
    const cmd = 'gh pr list --repo web-everything/web-everything --state open --limit 35 --json number,title,body,url,isDraft,createdAt,updatedAt,headRefName,headRefOid,baseRefName,mergeable,mergeStateStatus,labels,files,comments,statusCheckRollup';
    const readPrs = () => {
      const err = new Error(`Command failed: ${cmd}\nGraphQL: Something went wrong while executing your query. This may be the result of a timeout.\n`);
      err.status = 1;
      err.stderr = 'GraphQL: Something went wrong while executing your query. This may be the result of a timeout.\n';
      throw err;
    };
    const out = runReviewTick({ reconcile: () => ({ dispatch: [], refusals: [] }), readPrs, readAgents: () => [], dispatch: () => ({}), tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [] });
    expect(out.reconcileError.slice(0, 300)).toContain('Something went wrong while executing your query');
    expect(out.reconcileError).toContain('exit 1');
    expect(out.reconcileError).toContain('gh pr list');
  });

  it('a "Command failed" with EMPTY stderr says so explicitly instead of looking like a truncation', () => {
    const readPrs = () => { const err = new Error('Command failed: gh pr list --repo a/b'); err.status = null; err.signal = 'SIGKILL'; err.stderr = ''; throw err; };
    const out = runReviewTick({ reconcile: () => ({ dispatch: [], refusals: [] }), readPrs, readAgents: () => [], dispatch: () => ({}), tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [] });
    expect(out.reconcileError).toContain('no output');
    expect(out.reconcileError).toContain('SIGKILL');
  });

  it('never carries a token-shaped string from stderr into reconcileError', () => {
    const readPrs = () => { const err = new Error('Command failed: gh pr list'); err.status = 1; err.stderr = 'HTTP 401: Bad credentials (token gh' + 's_abcdefghijklmnopqrstuvwxyz0123456789)\n'; throw err; };
    const out = runReviewTick({ reconcile: () => ({ dispatch: [], refusals: [] }), readPrs, readAgents: () => [], dispatch: () => ({}), tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [] });
    expect(out.reconcileError).toContain('HTTP 401');
    expect(out.reconcileError).not.toMatch(/ghs_[A-Za-z0-9]{10}/);
  });
});

describe('runReviewTick — real dispatchReview contract (regression, #3876 live-caught)', () => {
  // Live-caught 2026-09-22: `dispatch({ pr, repo: null })` passed the mock's own tests (which mocked
  // `dispatch` entirely) but broke the FIRST real run — `planReviewDispatch` does `String(repo ?? '').trim()`
  // then `repoKeyForSlug(repoStr)`, so `null` becomes `''`, which is not a constellation repo, unlike
  // `reconcile-pass.mjs`/`reconcile-fix-dispatch.mjs`'s OWN convention where `repo: null` defaults to 'we'.
  // This test calls the REAL (pure, no-IO) `planReviewDispatch` with the exact `repo` value `runReviewTick`
  // passes, so a future reintroduction of `repo: null` fails here even if every `dispatch` mock still passes.
  it('the repo value passed to dispatch is one planReviewDispatch actually accepts', () => {
    let capturedRepo;
    const dispatch = ({ repo }) => { capturedRepo = repo; return { agentId: 'a' }; };
    runReviewTick({
      reconcile: () => ({ dispatch: [{ kind: 'review', prNumber: 10, attempts: 0 }], refusals: [] }),
      dispatch, tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [],
    });
    expect(() => planReviewDispatch({ pr: 10, repo: capturedRepo })).not.toThrow();
  });
});

// #x01u7az — the review-hold reconcile sweep (a stray review:pending beside a live review:human; a stray
// advisory:* once review:human is cleared) is wired into THIS daemon, not only into we:skills-src/conveyor/
// runner.mjs's own retired mechanical-pass dispatcher (see review-daemon.mjs's own import comment for why: this
// daemon is the one that is actually running, with no extra launchd install). These tests prove the wiring — the
// sweep's OWN decision logic is proven in scripts/conveyor/__tests__/review-hold-reconcile.test.mjs.
describe('runReviewTick — the review-hold reconcile sweep (#x01u7az)', () => {
  const noop = () => ({ dispatch: [], refusals: [] });

  it('the default hold sweep runs the human-surface re-park first, then the reconcile (live #5193)', () => {
    sweepHumanSurfaceReparkMock.mockReturnValueOnce([{ num: 5193, repark: 'reparked', head: 'a'.repeat(40), files: ['.github/workflows/ci.yml'] }]);
    sweepReviewHoldLabelsMock.mockReturnValueOnce([{ num: 7, remove: ['review:pending'] }]);
    const r = runReviewTick({
      reconcile: noop, dispatch: () => ({}), tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [],
      repo: 'web-everything/web-everything',
    });
    expect(sweepHumanSurfaceReparkMock).toHaveBeenCalledWith({ repo: 'web-everything/web-everything', restoreStamps: sweepAuthorStamps });
    expect(sweepReviewHoldLabelsMock).toHaveBeenCalledWith({ repo: 'web-everything/web-everything', restoreStamps: sweepAuthorStamps });
    expect(r.holdReconcile.map((h) => h.num)).toEqual([5193, 7]);
    expect(r.holdReconcile[0].repark).toBe('reparked');
  });

  it('a re-park failure is its own entry and never stops the reconcile', () => {
    sweepHumanSurfaceReparkMock.mockImplementationOnce(() => { throw new Error('gh down'); });
    sweepReviewHoldLabelsMock.mockReturnValueOnce([{ num: 7, remove: ['review:pending'] }]);
    expect(sweepReviewHolds({ repo: 'o/n' })).toEqual([{ num: 0, repark: 'sweep-failed', error: 'gh down' }, { num: 7, remove: ['review:pending'] }]);
  });

  it('runs holdReconcile with THIS tick\'s own repo, independent of reconcile\'s plan', () => {
    const holdReconcile = vi.fn(() => []);
    runReviewTick({
      reconcile: noop, dispatch: () => ({}), tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [],
      holdReconcile, repo: 'plateauapp/plateau-app',
    });
    expect(holdReconcile).toHaveBeenCalledWith({ repo: 'plateauapp/plateau-app', restoreStamps: sweepAuthorStamps });
  });

  it('passes the stamp sweep to holdReconcile with shared reads', () => {
    let listedPrs;
    const holdReconcile = vi.fn(({ listPrs }) => { listedPrs = listPrs(); return []; });
    const prs = [{ number: 6244, labels: [] }];
    runReviewTick({
      reconcile: noop, dispatch: () => ({}), tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [],
      holdReconcile, repo: 'o/n', readPrs: () => prs, readAgents: () => [],
    });
    expect(holdReconcile).toHaveBeenCalledWith({ repo: 'o/n', restoreStamps: sweepAuthorStamps,
      listPrs: expect.any(Function) });
    expect(listedPrs).toBe(prs);
  });

  it('runs the stamp sweep exactly once through the real hold sweep on the shared-reads path', async () => {
    const { sweepReviewHoldLabels: realSweep } = await vi.importActual('../../../scripts/conveyor/review-hold-reconcile.mjs');
    // Only the hold sweep's GitHub-facing seams are hermetic; the daemon's own arguments pass through untouched.
    sweepReviewHoldLabelsMock.mockImplementationOnce((opts) => realSweep({
      provider: { currentRepo: () => 'o/n', readPrState: () => ({}), setLabels: () => {}, postComment: () => {} },
      exec: () => '', numberingRestamp: () => null, readComments: () => [], acceptCarry: () => null,
      settings: { referralDefault: 'operator' },
      readPr: ({ number }) => ({ number, state: 'OPEN', headRefOid: 'a'.repeat(40), labels: [], comments: [] }),
      log: () => {}, ...opts,
    }));
    sweepAuthorStampsMock.mockClear();
    sweepAuthorStampsMock.mockReturnValueOnce([
      { num: 6244, action: 'restore', detail: { reason: 'history agrees' } },
      { num: 6245, action: 'skip', detail: { reason: 'already stamped' } },
    ]);
    const r = runReviewTick({
      reconcile: () => ({ dispatch: [], refusals: [] }), dispatch: () => ({}), tagRound: () => {}, tagStatus: () => {},
      statusCandidates: () => [], repo: 'o/n',
      readPrs: () => [{ number: 6244, labels: [] }, { number: 6245, labels: [] }], readAgents: () => [],
    });
    expect(sweepAuthorStampsMock).toHaveBeenCalledTimes(1);
    expect(sweepAuthorStampsMock).toHaveBeenCalledWith(expect.objectContaining({ repo: 'o/n', dryRun: false }));
    expect(r.holdReconcile.filter((h) => h.stampRestore)).toEqual([
      { num: 6244, stampRestore: 'restore', detail: { reason: 'history agrees' } },
    ]);
  });

  it('folds a real finding onto the tick result under `holdReconcile`', () => {
    const holdReconcile = () => [{ num: 2549, remove: ['review:pending'] }];
    const out = runReviewTick({
      reconcile: noop, dispatch: () => ({}), tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [],
      holdReconcile,
    });
    expect(out.holdReconcile).toEqual([{ num: 2549, remove: ['review:pending'] }]);
    expect(out.holdReconcileError).toBeNull();
  });

  it('a holdReconcile throw is isolated — reported via holdReconcileError, never escapes the tick', () => {
    const holdReconcile = () => { throw new Error('gh: rate limited'); };
    expect(() => runReviewTick({
      reconcile: noop, dispatch: () => ({}), tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [],
      holdReconcile,
    })).not.toThrow();
    const out = runReviewTick({
      reconcile: noop, dispatch: () => ({}), tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [],
      holdReconcile,
    });
    expect(out.holdReconcile).toEqual([]);
    expect(out.holdReconcileError).toBe('gh: rate limited');
    // A holdReconcile failure never blocks the rest of the tick — dispatch/tag still ran.
    expect(out.reconcileError).toBeNull();
  });

  it('runs even when reconcile itself throws — a review-hold label stray has nothing to do with discovery', () => {
    const holdReconcile = vi.fn(() => [{ num: 2578, remove: ['advisory:accepted'] }]);
    const reconcile = () => { throw new Error('spawnSync claude ENOENT'); };
    const out = runReviewTick({
      reconcile, dispatch: () => ({}), tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [],
      holdReconcile,
    });
    expect(holdReconcile).toHaveBeenCalledTimes(1);
    expect(out.holdReconcile).toEqual([{ num: 2578, remove: ['advisory:accepted'] }]);
    expect(out.reconcileError).toBe('spawnSync claude ENOENT');
  });
});

describe('REVIEW_DAEMON_REPOS', () => {
  it('is every constellation repo\'s real slug, not just WE (live-caught 2026-09-22, #xvyuwtg: plateau-app PR #167 sat unwatched)', () => {
    expect(REVIEW_DAEMON_REPOS.sort()).toEqual(Object.values(CONSTELLATION_REPOS).map((r) => r.slug).sort());
    expect(REVIEW_DAEMON_REPOS).toContain('plateauapp/plateau-app');
    expect(REVIEW_DAEMON_REPOS).toContain('frontier-ui/frontierui');
    expect(REVIEW_DAEMON_REPOS).toContain('web-everything/web-everything');
  });
});

describe('runReviewTickAllRepos — one runReviewTick call per watched repo', () => {
  it('ticks every repo in the list, tagging each dispatched/failed entry with its own repo', () => {
    const tick = vi.fn(({ repo }) => (repo === 'web-everything/web-everything'
      ? { reviewsOwed: 1, dispatched: [{ prNumber: 10, agentId: 'a10' }], failed: [], refusals: 0 }
      : { reviewsOwed: 1, dispatched: [], failed: [{ prNumber: 20, error: 'boom' }], refusals: 1 }));
    const out = runReviewTickAllRepos({ startIndex: 0, repos: ['web-everything/web-everything', 'frontier-ui/frontierui'], tick });
    expect(tick).toHaveBeenCalledTimes(2);
    expect(tick).toHaveBeenCalledWith(expect.objectContaining({ repo: 'web-everything/web-everything' }));
    expect(tick).toHaveBeenCalledWith(expect.objectContaining({ repo: 'frontier-ui/frontierui' }));
    expect(out.reviewsOwed).toBe(2);
    expect(out.refusals).toBe(1);
    expect(out.dispatched).toEqual([{ prNumber: 10, agentId: 'a10', repo: 'web-everything/web-everything' }]);
    expect(out.failed).toEqual([{ prNumber: 20, error: 'boom', repo: 'frontier-ui/frontierui' }]);
    expect(out.repos).toEqual([
      { repo: 'web-everything/web-everything', result: expect.any(Object) },
      { repo: 'frontier-ui/frontierui', result: expect.any(Object) },
    ]);
  });

  it('one repo throwing (a gh outage, a rate limit) never stops the others — isolated the same way a bad PR is isolated one level down', () => {
    const tick = vi.fn(({ repo }) => {
      if (repo === 'frontier-ui/frontierui') throw new Error('gh: rate limited');
      return { reviewsOwed: 1, dispatched: [{ prNumber: 1, agentId: 'a1' }], failed: [], refusals: 0 };
    });
    const out = runReviewTickAllRepos({ startIndex: 0, repos: ['frontier-ui/frontierui', 'web-everything/web-everything'], tick });
    expect(out.dispatched).toEqual([{ prNumber: 1, agentId: 'a1', repo: 'web-everything/web-everything' }]);
    expect(out.failed).toEqual([{ prNumber: null, repo: 'frontier-ui/frontierui', error: 'gh: rate limited' }]);
    expect(out.repos[0]).toEqual({ repo: 'frontier-ui/frontierui', error: 'gh: rate limited' });
  });

  it('every non-`repo` option is forwarded to every repo\'s own tick call', () => {
    const tick = vi.fn(() => ({ reviewsOwed: 0, dispatched: [], failed: [], refusals: 0 }));
    const dispatch = () => ({});
    runReviewTickAllRepos({ startIndex: 0, repos: ['web-everything/web-everything'], tick, dispatch });
    // card x5kagse — `tick` here is a fake (not the real `runReviewTick`), so the auth gate defaults to
    // not-paused without any real IO; `paused`/`pauseReason` are still forwarded into every call, same as any
    // other shared per-tick fact (`acquirableLanes`, `readPrs`, ...).
    expect(tick).toHaveBeenCalledWith({ dispatch, repo: 'web-everything/web-everything', paused: false, pauseReason: null });
  });

  // Regression, #xvzwiew live-caught 2026-09-23: a repo whose `runReviewTick` catches its own reconcile
  // failure (see the sibling describe block above) used to have NO way to surface that — before this fix,
  // `runReviewTick` just threw, `forEachRepo` caught it, and this function double-reported it (once as a
  // bogus `prNumber: null` "failed dispatch", once as `repos[].error`). Now `runReviewTick` never throws for
  // a reconcile failure; it returns `reconcileError` instead, and THIS function must fold that into its own
  // `reconcileFailed` bucket — never into `failed` (that would resurrect the exact misleading report this
  // whole fix removes).
  it('a repo whose tick reports reconcileError is folded into reconcileFailed, never into failed', () => {
    const tick = vi.fn(({ repo }) => (repo === 'frontier-ui/frontierui'
      ? { reviewsOwed: 0, dispatched: [], failed: [], refusals: 0, reconcileError: 'spawnSync claude ENOENT' }
      : { reviewsOwed: 1, dispatched: [{ prNumber: 1, agentId: 'a1' }], failed: [], refusals: 0, reconcileError: null }));
    const out = runReviewTickAllRepos({ startIndex: 0, repos: ['web-everything/web-everything', 'frontier-ui/frontierui'], tick });
    expect(out.failed).toEqual([]); // no bogus `prNumber: null` dispatch failure
    expect(out.reconcileFailed).toEqual([{ repo: 'frontier-ui/frontierui', error: 'spawnSync claude ENOENT' }]);
    expect(out.dispatched).toEqual([{ prNumber: 1, agentId: 'a1', repo: 'web-everything/web-everything' }]);
    expect(out.reviewsOwed).toBe(1); // the healthy repo's own count is untouched by the other repo's reconcile failure
  });

  // #x01u7az — holdReconcile results/errors are aggregated the SAME way as dispatched/failed: tagged with
  // their own repo, folded across every watched repo, one bad repo isolated from the rest.
  it('aggregates holdReconcile findings across repos, each tagged with its own repo', () => {
    const tick = vi.fn(({ repo }) => (repo === 'web-everything/web-everything'
      ? { reviewsOwed: 0, dispatched: [], failed: [], refusals: 0, reconcileError: null, holdReconcile: [{ num: 2549, remove: ['review:pending'] }], holdReconcileError: null }
      : { reviewsOwed: 0, dispatched: [], failed: [], refusals: 0, reconcileError: null, holdReconcile: [], holdReconcileError: null }));
    const out = runReviewTickAllRepos({ startIndex: 0, repos: ['web-everything/web-everything', 'frontier-ui/frontierui'], tick });
    expect(out.holdReconcile).toEqual([{ num: 2549, remove: ['review:pending'], repo: 'web-everything/web-everything' }]);
    expect(out.holdReconcileFailed).toEqual([]);
  });

  it('a repo whose holdReconcile failed is folded into holdReconcileFailed even when its reconcile itself failed too', () => {
    const tick = vi.fn(({ repo }) => (repo === 'web-everything/web-everything'
      ? { reviewsOwed: 0, dispatched: [], failed: [], refusals: 0, reconcileError: 'spawnSync claude ENOENT', holdReconcile: [], holdReconcileError: 'gh: rate limited' }
      : { reviewsOwed: 1, dispatched: [], failed: [], refusals: 0, reconcileError: null, holdReconcile: [], holdReconcileError: null }));
    const out = runReviewTickAllRepos({ startIndex: 0, repos: ['web-everything/web-everything', 'frontier-ui/frontierui'], tick });
    expect(out.reconcileFailed).toEqual([{ repo: 'web-everything/web-everything', error: 'spawnSync claude ENOENT' }]);
    expect(out.holdReconcileFailed).toEqual([{ repo: 'web-everything/web-everything', error: 'gh: rate limited' }]);
    expect(out.reviewsOwed).toBe(1); // frontier-ui/frontierui's own count is untouched
  });

  it('a fake tick that omits holdReconcile entirely (older-shaped mock) never throws — defaults to nothing found', () => {
    const tick = vi.fn(() => ({ reviewsOwed: 0, dispatched: [], failed: [], refusals: 0 }));
    const out = runReviewTickAllRepos({ startIndex: 0, repos: ['web-everything/web-everything'], tick });
    expect(out.holdReconcile).toEqual([]);
    expect(out.holdReconcileFailed).toEqual([]);
  });

  it('defaults to REVIEW_DAEMON_REPOS and to the real runReviewTick when nothing is injected', () => {
    // No network call happens here: reconcile-pass.mjs's OWN default readers are what would hit `gh`, and this
    // test injects neither `repos` nor `tick`'s inner effects — it only proves the DEFAULTS are wired, via a
    // spy on `tick` itself so the real runReviewTick's own IO defaults are never reached.
    const tick = vi.fn(() => ({ reviewsOwed: 0, dispatched: [], failed: [], refusals: 0 }));
    const out = runReviewTickAllRepos({ startIndex: 0, tick });
    expect(tick).toHaveBeenCalledTimes(REVIEW_DAEMON_REPOS.length);
    expect(out.repos.map((r) => r.repo)).toEqual(REVIEW_DAEMON_REPOS);
  });
});

// #xconv1 (web-everything/web-everything#2766/#2767 unblock, epic #3383/#4075) — the mechanical, no-session
// convert-advisory stage: posts the converted advisory note + runs ONE targeted-check judge seat for a
// `kind:'convert-advisory'` dispatch entry. A SEPARATE, ADDITIVE async pipeline from `runReviewTick` (see that
// function's own doc above for why) — every test here injects `convertAdvisory`/`tick`, never the real
// `dispatchConvertAdvisory`/`judgeSpawn`.
describe('runConvertAdvisoryTick', () => {
  const convertPlan = (entries, refusals = []) => ({ dispatch: entries, refusals });
  const entry = (prNumber) => ({ kind: 'convert-advisory', prNumber, headSha: 'a'.repeat(40), escalation: { kind: 'test-gaming' } });

  it('runs the injected convertAdvisory effect for every convert-advisory entry, ignoring other kinds', async () => {
    const reconcile = vi.fn(() => convertPlan([entry(2766), { kind: 'review', prNumber: 10 }, { kind: 'fix', prNumber: 11 }]));
    const convertAdvisory = vi.fn(async () => ({ posted: true, targetedCheckAnswer: { verdict: 'accept' } }));
    const out = await runConvertAdvisoryTick({ reconcile, convertAdvisory });
    expect(convertAdvisory).toHaveBeenCalledTimes(1);
    expect(convertAdvisory).toHaveBeenCalledWith(expect.objectContaining({ prNumber: 2766 }), expect.objectContaining({ repo: expect.any(String) }));
    expect(out).toEqual({ convertAdvisoriesOwed: 1, posted: [{ prNumber: 2766, outcome: 'accept' }], skipped: [], failed: [], reconcileError: null });
  });

  it('a skipped (already-converted) entry lands in `skipped`, not `posted`', async () => {
    const reconcile = vi.fn(() => convertPlan([entry(2766)]));
    const convertAdvisory = vi.fn(async () => ({ skipped: 'already-converted' }));
    const out = await runConvertAdvisoryTick({ reconcile, convertAdvisory });
    expect(out.posted).toEqual([]);
    expect(out.skipped).toEqual([{ prNumber: 2766, reason: 'already-converted' }]);
  });

  it('PR #2781 review — a label repair on an already-converted head is surfaced, never hidden under a bare skip', async () => {
    const reconcile = vi.fn(() => convertPlan([entry(2766)]));
    const convertAdvisory = vi.fn(async () => ({ skipped: 'already-converted', repairedLabels: true }));
    const out = await runConvertAdvisoryTick({ reconcile, convertAdvisory });
    expect(out.skipped).toEqual([{ prNumber: 2766, reason: 'already-converted', repairedLabels: true }]);
  });

  it('PR #2781 review, round 3 — an UNVERIFIED label repair (timeline unreadable) is surfaced too', async () => {
    const reconcile = vi.fn(() => convertPlan([entry(2766)]));
    const convertAdvisory = vi.fn(async () => ({ skipped: 'already-converted', labelRepairUnverified: true }));
    const out = await runConvertAdvisoryTick({ reconcile, convertAdvisory });
    expect(out.skipped).toEqual([{ prNumber: 2766, reason: 'already-converted', labelRepairUnverified: true }]);
  });

  it('one bad entry never aborts the rest — a convertAdvisory throw lands in `failed`, siblings still run', async () => {
    const reconcile = vi.fn(() => convertPlan([entry(1), entry(2)]));
    const convertAdvisory = vi.fn(async ({ prNumber }) => {
      if (prNumber === 1) throw new Error('gh comment failed');
      return { posted: true, targetedCheckAnswer: { verdict: 'changes' } };
    });
    const out = await runConvertAdvisoryTick({ reconcile, convertAdvisory });
    expect(out.failed).toEqual([{ prNumber: 1, error: 'gh comment failed' }]);
    expect(out.posted).toEqual([{ prNumber: 2, outcome: 'changes' }]);
  });

  it('a reconcile failure is caught and reported as `reconcileError`, never thrown', async () => {
    const reconcile = () => { throw new Error('claude agents ENOENT'); };
    const out = await runConvertAdvisoryTick({ reconcile, convertAdvisory: vi.fn() });
    expect(out).toEqual({ convertAdvisoriesOwed: 0, posted: [], skipped: [], failed: [], reconcileError: 'claude agents ENOENT' });
  });

  it('#4133-style shared reads — comments/labels ride the SAME `readPrs` closure into `convertAdvisory`, no second fetch', async () => {
    const rawPrs = [{ number: 2766, comments: ['c1'], labels: ['l1'] }];
    const readPrs = vi.fn(() => rawPrs);
    const readAgents = vi.fn(() => []);
    const reconcile = vi.fn(() => convertPlan([entry(2766)]));
    const convertAdvisory = vi.fn(async () => ({ posted: true, targetedCheckAnswer: { verdict: 'accept' } }));
    await runConvertAdvisoryTick({ reconcile, convertAdvisory, readPrs, readAgents });
    expect(readPrs).toHaveBeenCalledTimes(1);
    expect(convertAdvisory).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ comments: ['c1'], labels: ['l1'] }));
  });
});

describe('runConvertAdvisoryTickAllRepos', () => {
  it('calls `tick` once per watched repo and aggregates posted/skipped/failed across them', async () => {
    const tick = vi.fn(async ({ repo }) => (repo === REVIEW_DAEMON_REPOS[0]
      ? { convertAdvisoriesOwed: 1, posted: [{ prNumber: 1, outcome: 'accept' }], skipped: [], failed: [] }
      : { convertAdvisoriesOwed: 0, posted: [], skipped: [], failed: [] }));
    const out = await runConvertAdvisoryTickAllRepos({ tick });
    expect(tick).toHaveBeenCalledTimes(REVIEW_DAEMON_REPOS.length);
    expect(out.convertAdvisoriesOwed).toBe(1);
    expect(out.posted).toEqual([{ prNumber: 1, outcome: 'accept', repo: REVIEW_DAEMON_REPOS[0] }]);
  });

  it('one repo throwing never aborts the rest — its own `{repo, error}` entry, siblings unaffected', async () => {
    const tick = vi.fn(async ({ repo }) => {
      if (repo === REVIEW_DAEMON_REPOS[0]) throw new Error('gh outage');
      return { convertAdvisoriesOwed: 0, posted: [], skipped: [], failed: [] };
    });
    const out = await runConvertAdvisoryTickAllRepos({ tick });
    expect(out.failed).toEqual([{ prNumber: null, repo: REVIEW_DAEMON_REPOS[0], error: 'gh outage' }]);
    expect(out.repos.find((r) => r.repo === REVIEW_DAEMON_REPOS[0]).error).toBe('gh outage');
  });

  it('a repo whose reconcile itself failed reports through `reconcileFailed`, not `failed`', async () => {
    const tick = vi.fn(async () => ({ convertAdvisoriesOwed: 0, posted: [], skipped: [], failed: [], reconcileError: 'claude agents ENOENT' }));
    const out = await runConvertAdvisoryTickAllRepos({ tick });
    expect(out.reconcileFailed).toHaveLength(REVIEW_DAEMON_REPOS.length);
    expect(out.failed).toEqual([]);
  });
});

describe('resolveConvertAdvisoryEnabled', () => {
  it.each([
    ['disabled setting', '{"convertAdvisory":{"enabled":false}}', {}, false],
    ['env enables over setting', '{"convertAdvisory":{"enabled":false}}', { REVIEW_DAEMON_CONVERT_ADVISORY: '1' }, true],
    ['missing file', null, {}, true],
    ['corrupt JSON', '{', {}, true],
    ['env disables over setting', '{"convertAdvisory":{"enabled":true}}', { REVIEW_DAEMON_CONVERT_ADVISORY: '0' }, false],
    ['non-boolean setting', '{"convertAdvisory":{"enabled":"false"}}', {}, true],
    ['missing setting', '{}', {}, true],
    ['normalized true', '{"convertAdvisory":{"enabled":false}}', { REVIEW_DAEMON_CONVERT_ADVISORY: ' TRUE ' }, true],
    ['normalized false', '{"convertAdvisory":{"enabled":true}}', { REVIEW_DAEMON_CONVERT_ADVISORY: ' FALSE ' }, false],
    ['unknown env falls back to setting', '{"convertAdvisory":{"enabled":false}}', { REVIEW_DAEMON_CONVERT_ADVISORY: 'unknown' }, false],
  ])('%s', (_name, contents, env, expected) => {
    const dir = mkdtempSync(join(tmpdir(), 'review-daemon-settings-'));
    try {
      const path = join(dir, 'settings.json');
      if (contents !== null) writeFileSync(path, contents);
      expect(resolveConvertAdvisoryEnabled(env, { path })).toBe(expected);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('the committed product setting resolves to true with empty env', () => {
    expect(resolveConvertAdvisoryEnabled({})).toBe(true);
  });
});

describe('buildCliDaemonEffects.tickOnce — folds the convert-advisory stage onto the tick result (#xconv1)', () => {
  const fakeReview = () => ({ repos: [], reviewsOwed: 0, dispatched: [], failed: [] });

  it('ON BY DEFAULT: with env unset, the daemon runs the convert-advisory stage', async () => {
    const saved = process.env.REVIEW_DAEMON_CONVERT_ADVISORY;
    delete process.env.REVIEW_DAEMON_CONVERT_ADVISORY;
    try {
      const runConvertAdvisories = vi.fn(async () => ({ posted: [] }));
      const effects = buildCliDaemonEffects({ owner: 'x', reapSessions: () => null, runReview: fakeReview, runConvertAdvisories, runPrepReview: noPrepReview });
      const result = await effects.tickOnce();
      expect(runConvertAdvisories).toHaveBeenCalledTimes(1);
      expect(result.convertAdvisory).toEqual({ posted: [] });
      expect(result).toHaveProperty('repos');
    } finally {
      if (saved === undefined) delete process.env.REVIEW_DAEMON_CONVERT_ADVISORY;
      else process.env.REVIEW_DAEMON_CONVERT_ADVISORY = saved;
    }
  });

  it('honors boolean env overrides and uses the enabled setting for an empty env flag', async () => {
    const saved = process.env.REVIEW_DAEMON_CONVERT_ADVISORY;
    try {
      for (const [value, expected] of [['1', 1], ['true', 1], ['0', 0], ['false', 0], ['', 1]]) {
        process.env.REVIEW_DAEMON_CONVERT_ADVISORY = value;
        const runConvertAdvisories = vi.fn(async () => ({ posted: [] }));
        await buildCliDaemonEffects({ owner: 'x', reapSessions: () => null, runReview: fakeReview, runConvertAdvisories, runPrepReview: noPrepReview }).tickOnce();
        expect(runConvertAdvisories).toHaveBeenCalledTimes(expected);
      }
    } finally {
      if (saved === undefined) delete process.env.REVIEW_DAEMON_CONVERT_ADVISORY;
      else process.env.REVIEW_DAEMON_CONVERT_ADVISORY = saved;
    }
  });

  it('explicitly disabled skips conversion and logs the stranded-PR warning once per tick', async () => {
    const log = { error: vi.fn() };
    const runConvertAdvisories = vi.fn();
    const effects = buildCliDaemonEffects({
      owner: 'x', log, reapSessions: () => null, runReview: fakeReview,
      runConvertAdvisories, runPrepReview: noPrepReview, convertAdvisoryEnabled: false,
    });
    for (let tick = 1; tick <= 2; tick++) {
      expect((await effects.tickOnce()).convertAdvisory).toBeNull();
      expect(runConvertAdvisories).not.toHaveBeenCalled();
      expect(log.error.mock.calls.filter(([line]) => line.includes('convert-advisory stage disabled')))
        .toEqual(Array.from({ length: tick }, () => [
          'review-daemon: convert-advisory stage disabled (convertAdvisory.enabled=false) — any PR owed a convert-advisory is stranded',
        ]));
    }
  });

  it('runs runConvertAdvisories AFTER the review stage and folds its result under `convertAdvisory`', async () => {
    const order = [];
    const effects = buildCliDaemonEffects({
      owner: 'x',
      convertAdvisoryEnabled: true,
      runPrepReview: noPrepReview,
      reapSessions: () => null,
      runReview: () => { order.push('review'); return fakeReview(); },
      runConvertAdvisories: async () => { order.push('convert-advisory'); return { convertAdvisoriesOwed: 1, posted: [{ prNumber: 2766, outcome: 'accept', repo: 'web-everything/web-everything' }], skipped: [], failed: [] }; },
    });
    const result = await effects.tickOnce();
    expect(order).toEqual(['review', 'convert-advisory']);
    expect(result.convertAdvisory).toEqual({ convertAdvisoriesOwed: 1, posted: [{ prNumber: 2766, outcome: 'accept', repo: 'web-everything/web-everything' }], skipped: [], failed: [] });
    // The review tick's own fields are still present — folding convertAdvisory on never replaces them.
    expect(result).toHaveProperty('repos');
  });

  it('a convert-advisory tick failure is swallowed (logged, non-fatal) — never breaks the review tick', async () => {
    const log = { error: vi.fn() };
    const effects = buildCliDaemonEffects({
      owner: 'x', log, reapSessions: () => null, runReview: fakeReview, convertAdvisoryEnabled: true, runPrepReview: noPrepReview,
      runConvertAdvisories: () => { throw new Error('gh unreadable'); },
    });
    const result = await effects.tickOnce();
    expect(result.convertAdvisory).toBeNull();
    expect(log.error).toHaveBeenCalledWith(expect.stringMatching(/convert-advisory tick failed \(non-fatal\)/));
    expect(result).toHaveProperty('repos');
  });

  it('onTick logs posted/skipped/failed/reconcileFailed lines, and is silent when `convertAdvisory` is absent (an older tick shape)', () => {
    const log = { error: vi.fn() };
    const effects = buildCliDaemonEffects({ owner: 'x', log });
    effects.onTick({
      repos: [], reviewsOwed: 0, dispatched: [], failed: [],
      convertAdvisory: {
        posted: [{ prNumber: 2766, outcome: 'accept', repo: 'web-everything/web-everything' }],
        skipped: [{ prNumber: 2767, reason: 'already-converted', repo: 'web-everything/web-everything' }],
        failed: [{ prNumber: 9, error: 'boom', repo: 'web-everything/web-everything' }],
        reconcileFailed: [{ repo: 'frontier-ui/frontierui', error: 'ENOENT' }],
      },
    });
    expect(log.error.mock.calls.map((c) => c[0])).toEqual(expect.arrayContaining([
      expect.stringMatching(/web-everything\/web-everything#2766 convert-advisory posted \(targeted check: accept\)/),
      expect.stringMatching(/web-everything\/web-everything#2767 convert-advisory skipped — already-converted/),
      expect.stringMatching(/web-everything\/web-everything#9 convert-advisory failed \(non-fatal\): boom/),
      expect.stringMatching(/frontier-ui\/frontierui convert-advisory reconcile failed \(non-fatal, other repos unaffected\): ENOENT/),
    ]));

    log.error.mockClear();
    // No `convertAdvisory` field at all (a tick shape from before this stage existed, or the daemon's own
    // whole-tick skip shape) — must be silent, never throw on `result.convertAdvisory.posted`.
    expect(() => effects.onTick({ repos: [], reviewsOwed: 0, dispatched: [], failed: [] })).not.toThrow();
    expect(log.error.mock.calls.some((c) => /convert-advisory/.test(c[0]))).toBe(false);
  });
});

describe('REVIEW_DAEMON_LEASE_KEY / DEFAULT_INTERVAL_MS', () => {
  it('is a distinct key, never the Dispatcher default or #3870\'s own key', () => {
    expect(REVIEW_DAEMON_LEASE_KEY).toBe('<conveyor:review-daemon-lease>');
    expect(REVIEW_DAEMON_LEASE_KEY).not.toBe('<conveyor:runner-singleton-lease>');
    expect(REVIEW_DAEMON_LEASE_KEY).not.toBe('<conveyor:reconcile-fix-dispatch-daemon-lease>');
  });

  it('matches the runner\'s own tick cadence', () => {
    expect(DEFAULT_INTERVAL_MS).toBe(120_000);
  });
});

describe('buildCliDaemonEffects — the real-effect factory (heartbeat wiring only)', () => {
  it('exposes the shape runDaemonLoop needs', () => {
    const effects = buildCliDaemonEffects({ owner: 'x' });
    expect(effects.intervalMs).toBe(DEFAULT_INTERVAL_MS);
    expect(typeof effects.tickOnce).toBe('function');
    expect(typeof effects.sleep).toBe('function');
    expect(typeof effects.heartbeat).toBe('function');
    expect(typeof effects.onTick).toBe('function');
    expect(typeof effects.onTickError).toBe('function');
  });
});

// ── epic #3383: this daemon now ALSO ticks the session reaper (we:scripts/conveyor/session-reaper.mjs), the
//    pass that used to live only inside the retired runner.mjs dispatcher. See review-daemon.mjs's own file
//    header ("THE SESSION REAPER LIVES HERE TOO") for the ownership decision and its justification. ──────────

describe('buildCliDaemonEffects.tickOnce — now also runs a session-reap pass each tick (epic #3383)', () => {
  // `runReview` is injected here too (a fake, never the real `runReviewTickAllRepos`) — this describe block
  // proves the FOLD of `reapSessions()` onto the tick result, not the review tick itself (that is
  // `runReviewTickAllRepos`'s own describe block, above), and must never shell a real `gh`/`claude` call.
  const fakeReview = () => ({ repos: [], reviewsOwed: 1, dispatched: [], failed: [] });
  // #xconv1 — likewise: `runConvertAdvisories` defaults to the real `runConvertAdvisoryTickAllRepos` (real
  // `gh`/judge IO), same discipline as `runReview` above.
  const fakeConvertAdvisories = () => null;

  it('folds the injected reapSessions() result onto the review tick result, under `sessionReap`', async () => {
    const reapSessions = vi.fn(() => ({ scanned: 3, stopped: 1, alreadyGone: 0, failures: 0, anomalies: 0, kept: 2 }));
    const effects = buildCliDaemonEffects({ owner: 'x', reapSessions, runReview: fakeReview, runConvertAdvisories: fakeConvertAdvisories, runPrepReview: noPrepReview });
    const result = await effects.tickOnce();
    expect(reapSessions).toHaveBeenCalledTimes(1);
    expect(result.sessionReap).toEqual({ scanned: 3, stopped: 1, alreadyGone: 0, failures: 0, anomalies: 0, kept: 2 });
    // The review tick's own fields are still present — folding sessionReap on never replaces them.
    expect(result).toHaveProperty('repos');
    expect(result.reviewsOwed).toBe(1);
  });

  it('a session-reap failure is swallowed (logged, non-fatal) — never breaks the review tick', async () => {
    const reapSessions = () => { throw new Error('claude agents unreadable'); };
    const log = { error: vi.fn() };
    const effects = buildCliDaemonEffects({ owner: 'x', reapSessions, runReview: fakeReview, runConvertAdvisories: fakeConvertAdvisories, runPrepReview: noPrepReview, log });
    const result = await effects.tickOnce();
    expect(result.sessionReap).toBeNull();
    expect(log.error).toHaveBeenCalledWith(expect.stringMatching(/session-reap failed \(non-fatal\)/));
    expect(result).toHaveProperty('repos'); // the review tick itself still ran to completion
  });

  it('onTick logs the session-reap summary line when one is present, and skips it when `unreadable`', () => {
    const log = { error: vi.fn() };
    const effects = buildCliDaemonEffects({ owner: 'x', log });
    effects.onTick({ repos: [], reviewsOwed: 0, dispatched: [], failed: [], sessionReap: { scanned: 5, stopped: 2, alreadyGone: 1, failures: 0, anomalies: 0, kept: 2 } });
    expect(log.error).toHaveBeenCalledWith(expect.stringMatching(/session-reap — 5 scanned, 2 stopped, 1 already gone, 2 kept/));

    log.error.mockClear();
    effects.onTick({ repos: [], reviewsOwed: 0, dispatched: [], failed: [], sessionReap: { unreadable: true } });
    expect(log.error.mock.calls.some((c) => /session-reap —/.test(c[0]))).toBe(false);

    log.error.mockClear();
    effects.onTick({ repos: [], reviewsOwed: 0, dispatched: [], failed: [], sessionReap: null });
    expect(log.error.mock.calls.some((c) => /session-reap —/.test(c[0]))).toBe(false);
  });

  // #3383 follow-up (live-caught 2026-09-26) — onTick surfaces a non-zero `deferred` (this pass's reap
  // budget was hit, and some genuine reap candidates carried to the next tick) so an operator reading the
  // log sees it, never a silent gap between `scanned` and `stopped`.
  it('onTick logs the deferred-to-next-tick count and budget when the reap pass hit its budget', () => {
    const log = { error: vi.fn() };
    const effects = buildCliDaemonEffects({ owner: 'x', log });
    effects.onTick({
      repos: [], reviewsOwed: 0, dispatched: [], failed: [],
      sessionReap: {
        scanned: 1500, stopped: 150, alreadyGone: 0, failures: 0, anomalies: 0, kept: 0, deferred: 1350,
        reapBudget: { maxStops: 150, maxDurationMs: 45_000, exhausted: true },
      },
    });
    expect(log.error).toHaveBeenCalledWith(expect.stringMatching(/1350 deferred to next tick \(reap budget: 150 stops \/ 45000ms, #3383\)/));
  });
});

describe('priorityNamesForLiveProcessPrs — #3383 follow-up: which session names a budget-bounded reap should clear first', () => {
  it('mints every role\'s session name (review/fix/ci-heal) for each live-process-blocked PR', () => {
    const names = priorityNamesForLiveProcessPrs([{ repo: 'web-everything/web-everything', prNumber: 2771 }]);
    expect(names).toEqual(new Set(['review-2771', 'fix-2771', 'ci-heal-2771']));
  });

  it('tags a non-WE repo\'s session names correctly (never bare numbers for a sibling repo)', () => {
    const names = priorityNamesForLiveProcessPrs([{ repo: 'plateauapp/plateau-app', prNumber: 55 }]);
    expect(names).toEqual(new Set(['review-pa-55', 'fix-pa-55', 'ci-heal-pa-55']));
  });

  it('skips an unresolvable repo rather than throwing, and handles an empty/missing list', () => {
    expect(priorityNamesForLiveProcessPrs([{ repo: 'not/a-repo', prNumber: 1 }])).toEqual(new Set());
    expect(priorityNamesForLiveProcessPrs([])).toEqual(new Set());
    expect(priorityNamesForLiveProcessPrs(undefined)).toEqual(new Set());
  });
});

describe('runReviewTick — liveProcessPrs (#3383 follow-up): the PR numbers reconcile refused `live-process` this tick', () => {
  it('collects prNumber from every live-process refusal, ignoring every other refusal kind', () => {
    const reconcile = vi.fn(() => ({
      dispatch: [],
      refusals: [
        { kind: 'live-process', prNumber: 2771 },
        { kind: 'nothing-owed', prNumber: 99 },
        { kind: 'live-process', prNumber: 2772 },
      ],
    }));
    const out = runReviewTick({ reconcile, dispatch: vi.fn(), tagRound: vi.fn(), tagStatus: vi.fn(), statusCandidates: () => [] });
    expect(out.liveProcessPrs).toEqual([2771, 2772]);
  });

  it('empty when nothing was refused live-process this tick', () => {
    const reconcile = vi.fn(() => ({ dispatch: [], refusals: [{ kind: 'nothing-owed', prNumber: 1 }] }));
    const out = runReviewTick({ reconcile, dispatch: vi.fn(), tagRound: vi.fn(), tagStatus: vi.fn(), statusCandidates: () => [] });
    expect(out.liveProcessPrs).toEqual([]);
  });
});

describe('runReviewTickAllRepos — liveProcessPrs (#3383 follow-up): aggregated across repos, repo-tagged', () => {
  it('tags each entry with the repo it came from', () => {
    const tick = vi.fn(({ repo }) => ({
      reviewsOwed: 0, dispatched: [], failed: [], refusals: 0, reconcileError: null,
      liveProcessPrs: repo === 'web-everything/web-everything' ? [10] : [],
    }));
    const out = runReviewTickAllRepos({ startIndex: 0, repos: ['web-everything/web-everything', 'plateauapp/plateau-app'], tick });
    expect(out.liveProcessPrs).toEqual([{ repo: 'web-everything/web-everything', prNumber: 10 }]);
  });
});

describe('buildCliDaemonEffects.tickOnce — carries liveProcessPrs into the NEXT tick\'s reapSessions call as priorityNames (#3383 follow-up)', () => {
  it('the first tick reaps with an empty priorityNames; the second tick reaps with names derived from the FIRST tick\'s own liveProcessPrs', async () => {
    let call = 0;
    const runReview = () => {
      call += 1;
      return call === 1
        ? { repos: [], reviewsOwed: 0, dispatched: [], failed: [], liveProcessPrs: [{ repo: 'web-everything/web-everything', prNumber: 2771 }] }
        : { repos: [], reviewsOwed: 0, dispatched: [], failed: [], liveProcessPrs: [] };
    };
    const reapSessions = vi.fn(() => ({ scanned: 0, stopped: 0, alreadyGone: 0, failures: 0, anomalies: 0, kept: 0 }));
    const effects = buildCliDaemonEffects({ owner: 'x', reapSessions, runReview, runConvertAdvisories: () => null, runPrepReview: noPrepReview });
    await effects.tickOnce();
    expect(reapSessions).toHaveBeenNthCalledWith(1, { priorityNames: new Set() });
    await effects.tickOnce();
    expect(reapSessions).toHaveBeenNthCalledWith(2, { priorityNames: new Set(['review-2771', 'fix-2771', 'ci-heal-2771']) });
  });
});

describe('buildCliDaemonEffects.onTick — logs the review-hold reconcile sweep\'s own findings (#x01u7az)', () => {
  it('logs one line per removal, naming the repo, PR, and labels removed', () => {
    const log = { error: vi.fn() };
    const effects = buildCliDaemonEffects({ owner: 'x', log });
    effects.onTick({
      repos: [], reviewsOwed: 0, dispatched: [], failed: [],
      holdReconcile: [{ num: 2549, remove: ['review:pending'], repo: 'web-everything/web-everything' }],
    });
    expect(log.error).toHaveBeenCalledWith(expect.stringMatching(/web-everything\/web-everything#2549 hold-reconcile removed review:pending/));
  });

  it('logs a non-fatal holdReconcile failure per repo', () => {
    const log = { error: vi.fn() };
    const effects = buildCliDaemonEffects({ owner: 'x', log });
    effects.onTick({
      repos: [], reviewsOwed: 0, dispatched: [], failed: [],
      holdReconcileFailed: [{ repo: 'frontier-ui/frontierui', error: 'gh: rate limited' }],
    });
    expect(log.error).toHaveBeenCalledWith(expect.stringMatching(/frontier-ui\/frontierui hold-reconcile failed \(non-fatal, other repos unaffected\): gh: rate limited/));
  });

  it('logs nothing extra when both are absent/empty', () => {
    const log = { error: vi.fn() };
    const effects = buildCliDaemonEffects({ owner: 'x', log });
    effects.onTick({ repos: [], reviewsOwed: 0, dispatched: [], failed: [] });
    expect(log.error.mock.calls.some((c) => /hold-reconcile/.test(c[0]))).toBe(false);
  });

  // #2766/#2767 follow-up — a FLAGGED- or HEALED-only entry carries NO `remove` key at all
  // (`sweepReviewHoldLabels`'s own return doc: the three fields are independent and optional). Before this
  // fix, the log line below unconditionally read `h.remove.join(',')` — a bare `TypeError: Cannot read
  // properties of undefined` on exactly this shape, live in the daemon's own tick loop the first time it ever
  // saw one (this sweep's entries reach `onTick` completely unfiltered from `runReviewTick`).
  it('does NOT throw on a flagged-only entry (no `remove` key) — regression for the #2766/#2767 shape', () => {
    const log = { error: vi.fn() };
    const effects = buildCliDaemonEffects({ owner: 'x', log });
    expect(() => effects.onTick({
      repos: [], reviewsOwed: 0, dispatched: [], failed: [],
      holdReconcile: [{ num: 2767, flagged: ['review:accepted', 'review:human'], flagReason: 'fetch-unavailable', fetchError: 'gh: rate limited', repo: 'web-everything/web-everything' }],
    })).not.toThrow();
    expect(log.error).toHaveBeenCalledWith(expect.stringMatching(/web-everything\/web-everything#2767 hold-reconcile FLAGGED contradictory review:accepted,review:human — not auto-resolved \(fetch-unavailable, fetch error: gh: rate limited\)/));
  });

  it('does NOT throw on a healed-only entry (no `remove` key), and logs the heal + comment status', () => {
    const log = { error: vi.fn() };
    const effects = buildCliDaemonEffects({ owner: 'x', log });
    expect(() => effects.onTick({
      repos: [], reviewsOwed: 0, dispatched: [], failed: [],
      holdReconcile: [{ num: 2767, healed: ['review:accepted'], commentPosted: true, repo: 'web-everything/web-everything' }],
    })).not.toThrow();
    expect(log.error).toHaveBeenCalledWith(expect.stringMatching(/web-everything\/web-everything#2767 hold-reconcile HEALED — removed review:accepted, comment posted/));
  });
});

describe('defaultReapSessions — wiring, scoped stricter than session-reaper.mjs\'s own CLI default', () => {
  it('calls runSessionReaperPass with allowedCwd/neverReapWorking/idleThresholdMs set (never a real claude/gh call)', () => {
    runSessionReaperPassMock.mockClear();
    const result = defaultReapSessions();
    expect(runSessionReaperPassMock).toHaveBeenCalledTimes(1);
    expect(runSessionReaperPassMock).toHaveBeenCalledWith({
      allowedCwd: SESSION_REAPER_REPO_ROOT,
      neverReapWorking: true,
      idleThresholdMs: DEFAULT_IDLE_REAP_THRESHOLD_MS,
      reapedLedger: expect.objectContaining({ has: expect.any(Function), add: expect.any(Function), save: expect.any(Function) }),
      priorityNames: null, // #3383 follow-up — omitted by every pre-existing caller, forwarded as-is
      // #ghost-sessions-inflate-cap — explicitly wired ON here (session-reaper.mjs's own bare default is OFF;
      // see that function's own docblock for why), never left to that default.
      pidDeadFor: expect.any(Function),
    });
    expect(result).toEqual({ scanned: 0, stopped: 0, alreadyGone: 0, failures: 0, anomalies: 0, kept: 0 });
  });
});

describe('realSleep — regression, live-caught on THIS daemon\'s own first launchd-managed run', () => {
  // The actual incident that surfaced this whole bug class: this daemon, deployed to a dedicated
  // launchd-managed clone, exited right after its first tick instead of looping. `.unref()`-ing the sleep
  // timer told Node it was fine to exit before it fired, and nothing else kept the event loop alive between
  // ticks. The SAME pattern was copied into #3870's and #3871's own daemons and fixed there too.
  it('realSleep\'s own timer is REF\'d — a resident daemon must not let Node exit before it fires', () => {
    const real = global.setTimeout;
    let captured;
    global.setTimeout = (fn, ms) => { captured = real(fn, ms); return captured; };
    try {
      realSleep(60_000); // never awaited — only the timer's own ref state is asserted, then cleared
      expect(captured.hasRef()).toBe(true); // FAILS if realSleep re-adds `.unref()`
    } finally {
      clearTimeout(captured);
      global.setTimeout = real;
    }
  });
});

// Live-caught 2026-09-26: WE PRs #2746–#2758 sat `review:pending` while every tick logged only "N owed" — no line
// said WHY each parked PR was skipped, and a skipped tick printed "tick () — 0 owed" (an empty repo list).
describe('review:pending PRs the tick did not dispatch — the daemon prints why', () => {
  const pending = (number) => ({ number, labels: [{ name: 'review:pending' }] });

  it('explainPendingNotDispatched: refusal, other-kind, lane-deferral and absent reasons; dispatched and unlabelled PRs skipped', () => {
    const plan = {
      dispatch: [{ kind: 'review', prNumber: 1 }, { kind: 'review', prNumber: 5 }, { kind: 'ci-heal', prNumber: 3, why: 'required check failing' }],
      refusals: [{ kind: 'live-process', prNumber: 2, why: 'a bound session has a LIVE pid', cwd: '/lane-9', pid: 42 }],
    };
    const out = explainPendingNotDispatched({
      prs: [pending(1), pending(2), { number: 3, labels: [{ name: 'ci:failed' }] }, pending(4), pending(5), { number: 6, labels: [] }],
      plan, dispatchable: [{ prNumber: 1 }], deferredForLanes: [{ prNumber: 5 }],
    });
    expect(out).toEqual([
      { prNumber: 2, labels: ['review:pending'], reasons: ['live-process: a bound session has a LIVE pid [cwd=/lane-9 pid=42]'] },
      { prNumber: 3, labels: ['ci:failed'], reasons: ['owed a ci-heal, not a review — required check failing'] },
      { prNumber: 4, labels: ['review:pending'], reasons: ['absent from the reconcile plan (no dispatch, no refusal)'] },
      { prNumber: 5, labels: ['review:pending'], reasons: ['review owed, but no acquirable lane this tick'] },
    ]);
    expect(explainPendingNotDispatched({ prs: null, plan })).toEqual([]);
  });

  it('explainPendingNotDispatched: a same-head pause is logged (it has no notice), a referral pause is not', () => {
    const plan = { dispatch: [], refusals: [
      { kind: 'review-referrals-pending', prNumber: 7, why: 'review paused: head abc was already reviewed 1 time(s)', referralHold: { kind: 'same-head' } },
      { kind: 'review-referrals-pending', prNumber: 8, why: 'review paused: 2 referrals', referralHold: { kind: undefined } },
    ] };
    const out = explainPendingNotDispatched({ prs: [pending(7), pending(8)], plan });
    expect(out.map(o => o.prNumber)).toEqual([7]);
    expect(out[0].reasons[0]).toMatch(/already reviewed 1 time/);
  });

  it('runReviewTick (shared reads) returns pendingNotDispatched, and onTick prints one line per PR', () => {
    const prs = [pending(2746), pending(2758)];
    const out = runReviewTick({
      readPrs: () => prs, readAgents: () => [],
      reconcile: () => ({ dispatch: [{ kind: 'review', prNumber: 2758 }], refusals: [{ kind: 'live-process', prNumber: 2746, why: 'live pid' }] }),
      dispatch: () => ({ mode: 'job', jobPid: 1 }), tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [], holdReconcile: () => [],
    });
    expect(out.pendingNotDispatched).toEqual([{ prNumber: 2746, labels: ['review:pending'], reasons: ['live-process: live pid'] }]);
    const lines = [];
    const fx = buildCliDaemonEffects({ owner: 'o', log: { error: (l) => lines.push(l) } });
    fx.onTick({ repos: [{ repo: 'web-everything/web-everything' }], reviewsOwed: 1, dispatched: [], failed: [],
      pendingNotDispatched: out.pendingNotDispatched.map((p) => ({ ...p, repo: 'web-everything/web-everything' })) });
    expect(lines).toContain('review-daemon: web-everything/web-everything#2746 review:pending, no review dispatched — live-process: live pid');
  });

  it('runReviewTickAllRepos aggregates pendingNotDispatched with the repo', () => {
    const r = runReviewTickAllRepos({ startIndex: 0, repos: ['a/b'], tick: () => ({ reviewsOwed: 0, refusals: 0, dispatched: [], failed: [], pendingNotDispatched: [{ prNumber: 9, reasons: ['x'] }] }) });
    expect(r.pendingNotDispatched).toEqual([{ prNumber: 9, reasons: ['x'], repo: 'a/b' }]);
  });

  it('a withSelfSync-skipped tick prints its reason, never "tick ()"', () => {
    const lines = [];
    const fx = buildCliDaemonEffects({ owner: 'o', log: { error: (l) => lines.push(l) } });
    fx.onTick({ skipped: true, reason: 'writer-active', repos: [], dispatched: [], failed: [], reviewsOwed: 0 });
    expect(lines).toEqual(['review-daemon: tick skipped (writer-active) — no repo was read this tick']);
  });

  it('tickOnce reaps BEFORE discovery, so a hung session it stops frees its PR in the SAME tick', async () => {
    const order = [];
    const fx = buildCliDaemonEffects({
      owner: 'o', log: { error: () => {} },
      reapSessions: () => { order.push('reap'); return null; },
      runReview: () => { order.push('review'); return { repos: [], reviewsOwed: 0, dispatched: [], failed: [] }; },
      // #xconv1 — never the real `runConvertAdvisoryTickAllRepos` (real gh/judge IO) in a unit test.
      runConvertAdvisories: () => null,
      runPrepReview: noPrepReview,
    });
    await fx.tickOnce();
    expect(order).toEqual(['reap', 'review']);
  });
});

it('x6n7c2p required checks before review — synthetic #3432 four-tick soak spends one round', () => {
  const tagRound = vi.fn();
  const spawnAgent = vi.fn(() => '');
  const sequence = [['a', 'in_progress', null], ['a', 'completed', 'failure'],
    ['b', 'in_progress', null], ['b', 'completed', 'success']];
  const dispatched = [];
  for (const [head, status, conclusion] of sequence) {
    const out = runReviewTick({ repo: 'web-everything/web-everything',
      reconcile: () => ({ dispatch: [{ kind: 'review', prNumber: 3432, attempts: 2, headRefOid: head.repeat(40) }], refusals: [] }),
      readPrs: () => [{ number: 3432, labels: [{ name: 'review:pending' }] }], readAgents: () => [],
      acquirableLanes: () => 1, tagRound, tagStatus: () => {}, statusCandidates: () => [], holdReconcile: () => [],
      dispatch: options => dispatchReview({ ...options, root: '/repo', checkStaleness: () => ({ fresh: true, behind: 0 }),
        io: { liveHead: () => head.repeat(40) },
        ciGate: args => readReviewCiGate({ ...args, policy: { startAfter: 'ci-green' }, readHead: () => head.repeat(40),
          readRequired: () => ({ source: 'live', checks: ['test', 'daemon-soak'] }),
          readChecks: ({ headSha: rowsHead }) => completeCheckRows([{ name: 'test', status: 'completed', conclusion: 'success' }, { name: 'daemon-soak', status, conclusion }], rowsHead),
        }),
        readBrief: () => 'review {{PR}}', mintSessionId: () => 'ci-soak', ensureSessionCwd: path => path,
        resolveSettingsEnv: () => ({}), isolateSession: () => ({ worktreeSettings: {} }), spawnAgent,
      }),
    });
    dispatched.push(out.dispatched.length);
    if (conclusion !== 'success') {
      expect(out.notStarted).toEqual([{ prNumber: 3432, reason: conclusion === 'failure'
        ? 'review-ci: ci-red: daemon-soak=failure'
        : 'review-ci: required-checks-not-successful: daemon-soak=pending' }]);
      expect(tagRound).not.toHaveBeenCalled();
      expect(spawnAgent).not.toHaveBeenCalled();
    }
  }
  expect(dispatched).toEqual([0, 0, 0, 1]);
  expect(spawnAgent).toHaveBeenCalledTimes(1);
  expect(tagRound).toHaveBeenCalledTimes(1);
  expect(tagRound).toHaveBeenCalledWith(expect.objectContaining({ pr: 3432, round: 3 }));
});

it.each([false, true])('xux0rs9: a referral pause is announced once (parallel CI refusal: %s)', async parallel => {
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { notifyReferralHold } = await import('../../../scripts/conveyor/review-referral-hold.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'review-tick-hold-'));
  const post = vi.fn(), log = vi.fn(), dispatch = vi.fn();
  const hold = { head: 'a'.repeat(40), episode: 'hold-3481', count: 4,
    why: 'review paused: 4 referrals need a ruling; it resumes on a new push, a ruling, or a send-back' };
  const subject = { number: 3481, labels: [{ name: 'review:human' }, { name: 'review:pending' }], comments: [] };
  const refusal = { kind: 'review-referrals-pending', prNumber: 3481, referralHold: hold, why: hold.why };
  const plan = { dispatch: [], refusals: [parallel ? { kind: 'owed-ci-rerun', prNumber: 3481, reviewRefusal: refusal } : refusal] };
  try {
    for (let tick = 0; tick < 3; tick++) {
      runReviewTick({ repo: 'web-everything/web-everything', reconcile: () => plan, dispatch,
        readPrs: () => [subject], readAgents: () => [], holdReconcile: () => [],
        tagRound: vi.fn(), tagStatus: vi.fn(),
        notifyReferral: args => notifyReferralHold({ ...args, dir, post, log }),
      });
    }
    expect(dispatch).not.toHaveBeenCalled();
    expect(post).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledTimes(1);
    expect(explainPendingNotDispatched({ prs: [subject], plan })).toEqual([]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

it('xux0rs9: an unreadable notice receipt does not prevent another PR from being reviewed', () => {
  const dispatch = vi.fn(() => ({ agentId: 'new-review' }));
  const result = runReviewTick({ repo: 'web-everything/web-everything',
    reconcile: () => ({ dispatch: [{ kind: 'review', prNumber: 3508 }], refusals: [
      { kind: 'review-referrals-pending', prNumber: 3481, referralHold: { episode: 'broken-receipt' } },
    ] }), dispatch, holdReconcile: () => [], tagRound: vi.fn(), tagStatus: vi.fn(),
    notifyReferral: () => { throw Error('unreadable receipt'); },
  });
  expect(dispatch).toHaveBeenCalledTimes(1);
  expect(result.failed).toContainEqual({ prNumber: 3481, error: 'pause notice: unreadable receipt' });
});


describe('#4154 shared scan lane assignments', () => {
  it.each([[[4, 9]], [2]])('acquirableLanes caps by count and preserves numeric dispatch shape: %j', lanes => {
    const dispatch = vi.fn(() => ({}));
    const out = runReviewTick({
      reconcile: () => ({ dispatch: [100, 101, 102].map(prNumber => ({ kind: 'review', prNumber })), refusals: [] }),
      acquirableLanes: () => lanes, dispatch, tagRound: () => {}, tagStatus: () => {},
      holdReconcile: () => [], statusCandidates: () => [],
    });
    expect(out.deferredForLanes).toBe(1);
    expect(dispatch.mock.calls.map(([call]) => call)).toEqual([100, 101].map((pr, i) => ({
      pr, repo: expect.any(String), escalationReason: [], scopePaths: [], careLevel: 'high',
      ...(Array.isArray(lanes) ? { preferLane: lanes[i] } : {}),
    })));
  });
});

it('tags a waiting stack surfaced only as a note using the same base/default branch snapshot', () => {
  const pr = { number: 3915, isDraft: true, baseRefName: 'lane/base', labels: [] };
  const reconcile = vi.fn(() => ({ dispatch: [], refusals: [], notes: [{ kind: 'stacked-awaiting-base', prNumber: 3915 }] }));
  const tagStatus = vi.fn();
  runReviewTick({ reconcile, readPrs: () => [pr], readAgents: () => [], defaultBranch: 'release',
    tagStatus, tagRound: () => {}, dispatch: vi.fn(), holdReconcile: () => [] });
  expect(reconcile).toHaveBeenCalledWith(expect.objectContaining({ defaultBranch: 'release' }));
  expect(tagStatus).toHaveBeenCalledOnce();
  expect(tagStatus).toHaveBeenCalledWith(expect.objectContaining({ pr: 3915, isDraft: true, prState: pr, defaultBranch: 'release' }));
});


it('card 273 forwards only explicitly waived advisory heads to dispatch', () => {
  const dispatch = vi.fn(() => ({ agentId: 'advisory-agent' }));
  runReviewTick({ readAgents: () => [], readPrs: () => [],
    reconcile: () => ({ dispatch: [{ kind: 'review', prNumber: 5157,
      advisoryReview: { head: 'a'.repeat(40), reason: 'human-handoff', ciWaived: true } }], refusals: [] }),
    dispatch, tagRound: vi.fn(), tagStatus: vi.fn(), statusCandidates: () => [], acquirableLanes: () => 1 });
  expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({
    advisoryCiWaiver: { head: 'a'.repeat(40), reason: 'human-handoff' } }));
});

describe('operator-hold snapshots (card 5653)', () => {
  const WE = 'web-everything/web-everything';
  const base = { holdReconcile: () => [], statusCandidates: () => [], tagRound: vi.fn(), tagStatus: vi.fn(), dispatch: vi.fn(), now: () => 1_000 };

  it('extracts all four kinds, top-level and nested, deduplicated, ignoring other kinds and bad numbers', () => {
    const plan = { dispatch: [], refusals: [
      { kind: 'cap-exhausted', prNumber: 4, why: 'free text is never read' },
      { kind: 'cap-exhausted', prNumber: 4 },
      { kind: 'stood-down', prNumber: 5 },
      { kind: 'owed-ci-rerun', prNumber: 6, reviewRefusal: { kind: 'review-referrals-pending' } },
      { kind: 'review-referrals-pending', prNumber: 6, referralHold: { kind: 'same-head' } },
      { kind: 'ruling-dispute', prNumber: 7 },
      { kind: 'live-process', prNumber: 8 },
      { kind: 'stood-down', prNumber: '9' }, // numeric string is coerced by Number() and accepted
      { kind: 'stood-down', prNumber: 0 }, { kind: 'stood-down', prNumber: -2 }, { kind: 'stood-down', prNumber: 1.5 },
      { kind: 'stood-down', prNumber: null }, { kind: 'bogus', prNumber: 10 }, null,
    ] };
    expect(operatorHoldsFromPlan(plan)).toEqual([
      { prNumber: 4, kind: 'cap-exhausted' }, { prNumber: 5, kind: 'stood-down' },
      { prNumber: 6, kind: 'review-referrals-pending' }, { prNumber: 7, kind: 'ruling-dispute' },
      { prNumber: 9, kind: 'stood-down' },
    ]);
    expect(operatorHoldsFromPlan({})).toEqual([]);
    expect(OPERATOR_HOLD_KINDS).toHaveLength(4);
  });

  // Live #5752: a failed referral persist with retries left resumes on its own; it waits on a person only once exhausted.
  it('leaves out a referral persist failure that still has retries, and reports it once they are exhausted', () => {
    const retrying = { persistenceFailed: true, exhausted: false, retryAt: 2_000 };
    const exhausted = { persistenceFailed: true, exhausted: true, retryAt: null };
    expect(operatorHoldsFromPlan({ refusals: [
      { kind: 'review-referrals-pending', prNumber: 1, referralHold: retrying },
      { kind: 'owed-ci-rerun', prNumber: 2, reviewRefusal: { kind: 'review-referrals-pending', referralHold: retrying } },
      { kind: 'review-referrals-pending', prNumber: 3, referralHold: exhausted },
      { kind: 'review-referrals-pending', prNumber: 4, referralHold: { persistenceFailed: false, exhausted: false, retryAt: null } },
    ] })).toEqual([{ prNumber: 3, kind: 'review-referrals-pending' }, { prNumber: 4, kind: 'review-referrals-pending' }]);
  });

  it('a successful tick carries the snapshot taken at plan completion, empty list included, without changing dispatch', () => {
    const plan = { dispatch: [], refusals: [{ kind: 'stood-down', prNumber: 5 }] };
    const out = runReviewTick({ ...base, repo: WE, reconcile: () => plan });
    expect(out.operatorHolds).toEqual({ observedAt: 1_000, holds: [{ prNumber: 5, kind: 'stood-down' }] });
    expect(out.dispatched).toEqual([]);
    expect(runReviewTick({ ...base, repo: WE, reconcile: () => ({ dispatch: [], refusals: [] }) }).operatorHolds).toEqual({ observedAt: 1_000, holds: [] });
  });

  it('uses the final replacement plan after promotion', () => {
    const reconcile = vi.fn().mockReturnValueOnce({ dispatch: [{ kind: 'promote-draft', prNumber: 7 }], refusals: [{ kind: 'stood-down', prNumber: 1 }] })
      .mockReturnValueOnce({ dispatch: [], refusals: [{ kind: 'ruling-dispute', prNumber: 2 }] });
    const out = runReviewTick({ ...base, repo: WE, reconcile, readPrs: () => [{ number: 7, isDraft: true, labels: [] }], readAgents: () => [],
      promoteDrafts: () => ({ rows: [{ pr: 7, action: 'promoted' }] }) });
    expect(out.operatorHolds.holds).toEqual([{ prNumber: 2, kind: 'ruling-dispute' }]);
  });

  it('withholds the snapshot when the promotion replan failed, the reconcile threw, or the shared PR read failed', () => {
    const stale = { dispatch: [{ kind: 'promote-draft', prNumber: 7 }], refusals: [{ kind: 'stood-down', prNumber: 1 }] };
    const replanFailed = runReviewTick({ ...base, repo: WE, reconcile: vi.fn().mockReturnValueOnce(stale).mockImplementationOnce(() => { throw Error('replan'); }),
      readPrs: () => [{ number: 7, isDraft: true, labels: [] }], readAgents: () => [], promoteDrafts: () => ({ rows: [{ pr: 7, action: 'promoted' }] }) });
    expect(replanFailed.operatorHolds).toBeNull();
    const threw = runReviewTick({ ...base, repo: WE, reconcile: () => { throw Error('claude agents ENOENT'); } });
    expect(threw.operatorHolds).toBeUndefined();
    const unreadable = runReviewTick({ ...base, repo: WE, readPrs: () => { throw Error('gh'); }, readAgents: () => [], reconcile: vi.fn() });
    expect(unreadable.operatorHolds).toBeUndefined();
  });

  it('aggregates one snapshot per successfully observed repository and skips failed repos', () => {
    const [a, b, c] = REVIEW_DAEMON_REPOS;
    const tick = ({ repo }) => {
      if (repo === b) throw new Error('outage');
      if (repo === c) return { reconcileError: 'x', reviewsOwed: 0, dispatched: [], failed: [] };
      return { reviewsOwed: 0, dispatched: [], failed: [], refusals: 0, operatorHolds: { observedAt: 9, holds: [{ prNumber: 1, kind: 'cap-exhausted' }] } };
    };
    const out = runReviewTickAllRepos({ startIndex: 0, tick, authGateOverride: () => ({ paused: false, reason: null }) });
    expect(out.operatorHoldSnapshots).toEqual([{ repo: a, observedAt: 9, holds: [{ prNumber: 1, kind: 'cap-exhausted' }] }]);
  });

  it('onTick emits one parseable single-line record per snapshot with the resolved interval; a skipped tick emits none', () => {
    const lines = [];
    const fx = buildCliDaemonEffects({ owner: 'o', intervalMs: 45_000, log: { error: (l) => lines.push(l) }, reapSessions: () => null, runReview: () => ({}) });
    fx.onTick({ repos: [{ repo: WE }], reviewsOwed: 0, dispatched: [], failed: [], authPaused: false,
      operatorHoldSnapshots: [{ repo: WE, observedAt: 123, holds: [{ prNumber: 3, kind: 'stood-down' }] }, { repo: REVIEW_DAEMON_REPOS[1], observedAt: 124, holds: [] }] });
    const records = lines.filter((l) => l.startsWith('review-daemon: operator-holds '));
    expect(records).toHaveLength(2);
    expect(records[0]).not.toMatch(/\n/);
    expect(JSON.parse(records[0].slice('review-daemon: operator-holds '.length))).toEqual({ version: 1, repo: WE, observedAt: 123, intervalMs: 45_000, holds: [{ prNumber: 3, kind: 'stood-down' }] });
    expect(records[1]).toBe(formatOperatorHoldsRecord({ repo: REVIEW_DAEMON_REPOS[1], observedAt: 124, intervalMs: 45_000, holds: [] }));
    const skipped = [];
    const fx2 = buildCliDaemonEffects({ owner: 'o', log: { error: (l) => skipped.push(l) }, reapSessions: () => null, runReview: () => ({}) });
    fx2.onTick({ skipped: true, reason: 'tick-in-progress', repos: [], dispatched: [], failed: [], refusals: [], reconcileFailed: [], reviewsOwed: 0 });
    expect(skipped.some((l) => l.includes('operator-holds'))).toBe(false);
  });
});


it.each(['idle', 'low', 'denied', 'floor throws', 'sample throws', 'infinite'])(
  'defaultReviewHostAdmission idle raise: %s', async mode => {
    const { defaultReviewHostAdmission } = await import('../review-daemon.mjs');
    const maxPerTick = mode === 'infinite' ? Infinity : 2;
    const loadFloor = vi.fn(() => {
      if (mode === 'floor throws') throw Error('unreadable');
      return { minConcurrent: 2, idlePct: 10, reviewStartsPerTick: 3 };
    });
    const readCpuIdlePct = vi.fn(() => {
      if (mode === 'sample throws') throw Error('unreadable');
      return mode === 'low' ? 9 : 10;
    });
    const log = vi.fn();
    const result = defaultReviewHostAdmission({ loadFloor, readCpuIdlePct, log,
      loadPolicy: () => ({ settings: { host: { maxReviewDispatchPerTick: maxPerTick } } }),
      admission: () => ({ admitted: mode !== 'denied', reason: 'verdict' }),
    });
    expect(result).toEqual({ admitted: mode !== 'denied', reason: 'verdict', maxPerTick: mode === 'idle' ? 3 : maxPerTick });
    expect(log).toHaveBeenCalledTimes(mode === 'idle' ? 1 : 0);
    if (mode === 'denied') {
      expect(loadFloor).not.toHaveBeenCalled();
      expect(readCpuIdlePct).not.toHaveBeenCalled();
    }
  });

it('capability-off refuses ordinary reviews while recovery safety and hold reconciliation run', () => {
  const dispatch = vi.fn(), redTeamOnSkip = vi.fn(), holdReconcile = vi.fn(() => []);
  const resolveProfile = vi.fn(() => ({ capabilities: { review: false } }));
  const out = runReviewTick({ repo: 'web-everything/web-everything', resolveProfile,
    reconcile: () => ({ dispatch: [{ kind: 'review', prNumber: 88 }], refusals: [] }),
    dispatch, redTeamOnSkip, holdReconcile, tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [],
  });
  expect(out.notStarted).toEqual([expect.objectContaining({ prNumber: 88, reason: expect.stringContaining('capability unavailable') })]);
  expect(dispatch).not.toHaveBeenCalled();
  expect(redTeamOnSkip).toHaveBeenCalledOnce();
  expect(holdReconcile).toHaveBeenCalledOnce();
});


it('capability-off scope-bloat recovery never refreshes/pushes, records an attempt or publishes a marker', () => {
  const push = vi.fn(), rerun = vi.fn();
  const refreshScopeBloat = vi.fn(() => { push(); rerun(); return {ok: true}; });
  const recordScopeBloatRefresh = vi.fn(), postRefreshMarker = vi.fn(), holdReconcile = vi.fn(() => []);
  const out = runReviewTick({ repo: 'web-everything/web-everything',
    resolveProfile: () => ({capabilities: {review: false}}),
    reconcile: () => ({dispatch: [], refusals: [{kind: 'scope-bloat', prNumber: 89,
      scopeBloat: {stale: true}, headRefName: 'lane/x', headRefOid: 'a'.repeat(40)}]}),
    refreshScopeBloat, recordScopeBloatRefresh, postRefreshMarker, holdReconcile,
    tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [],
  });
  expect(out.failed).toContainEqual({prNumber: 89, error: expect.stringContaining('capability unavailable')});
  for (const effect of [refreshScopeBloat, push, rerun, recordScopeBloatRefresh, postRefreshMarker]) expect(effect).not.toHaveBeenCalled();
  expect(holdReconcile).toHaveBeenCalledOnce();
});

it.each([false, true])('capability-off convert-advisory refuses judge and publication (dryRun=%s)', async dryRun => {
  const judge = vi.fn(), publish = vi.fn();
  const convertAdvisory = vi.fn(async () => { judge(); publish(); return {posted: true}; });
  const reconcile = vi.fn(() => ({dispatch: [{kind: 'convert-advisory', prNumber: 90}], refusals: []}));
  const out = await runConvertAdvisoryTick({repo: 'web-everything/web-everything', dryRun,
    resolveProfile: () => ({capabilities: {review: false}}), reconcile, convertAdvisory});
  expect(out.skipped).toEqual([{prNumber: 90, reason: expect.stringContaining('capability unavailable')}]);
  expect(out.convertAdvisoriesOwed).toBe(1);
  expect(reconcile).toHaveBeenCalledOnce();
  for (const effect of [convertAdvisory, judge, publish]) expect(effect).not.toHaveBeenCalled();
});

it('capability-off blocks same-tick draft promotion before ready or replanning', () => {
  const ready = vi.fn();
  const promoteDrafts = vi.fn(() => { ready(); return { rows: [{ pr: 91, action: 'promoted' }] }; });
  const reconcile = vi.fn(() => ({ dispatch: [{ kind: 'promote-draft', prNumber: 91 }], refusals: [] }));
  const notePromotions = vi.fn();
  runReviewTick({ repo: 'web-everything/web-everything',
    resolveProfile: () => ({ capabilities: { review: false } }), reconcile, promoteDrafts, notePromotions,
    holdReconcile: () => [], tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [],
  });
  expect(promoteDrafts).not.toHaveBeenCalled();
  expect(ready).not.toHaveBeenCalled();
  expect(reconcile).toHaveBeenCalledOnce();
  expect(notePromotions).toHaveBeenCalledWith(expect.objectContaining({
    promotions: [expect.objectContaining({ pr: 91, action: 'skip', why: expect.stringContaining('capability unavailable') })],
  }));
});


// These spies are scoped to the new fixtures; existing tests keep their original effects.
import * as wedgeFacts from '../../../scripts/lib/review-facts.mjs';
import * as wedgePolicy from '../../../scripts/lib/policy-cascade.mjs';
import * as wedgeLease from '../../../scripts/lib/review-fast-pass-cli.mjs';
import * as wedgeHeap from '../../../scripts/lib/daemon-heap-log.mjs';
import { withSelfSync } from '../../../scripts/lib/daemon-self-sync.mjs';
import { createWedgeProducer } from '../../../scripts/lib/wedge-producer.mjs';
import { getCurrentTest } from '@vitest/runner';

describe('wedge dispatch and settlement wiring', () => {
  const withWedge = async fn => {
    const root = mkdtempSync(join(tmpdir(), 'wedge-daemon-'));
    const spies = [
      vi.spyOn(wedgeFacts, 'warmReviewFacts').mockResolvedValue({ skipped: 'fixture' }),
      vi.spyOn(wedgePolicy, 'cascadePolicy').mockImplementation((_key, _tool, { standard }) => ({ value: standard, sources: {} })),
      vi.spyOn(wedgeLease, 'withReviewDispatchLease').mockImplementation(run => run(() => true)),
      vi.spyOn(wedgeHeap, 'logDaemonHeap').mockReturnValue(null),
      vi.spyOn(Date, 'now').mockReturnValue(1700000000000),
    ];
    const producer = { begin: vi.fn(), stage: vi.fn(), commit: vi.fn(), gap: vi.fn(),
      dispatch: vi.fn((dispatch, args) => dispatch(args)) };
    const dispatch = vi.fn(() => ({ jobPid: 23 }));
    const log = { error: vi.fn() };
    let recovery;
    const effects = overrides => buildCliDaemonEffects({ owner: 'fixture-owner', dispatchLockRoot: root,
      wedgeProducer: producer, log, reapSessions: () => null, runPrepReview: () => null,
      convertAdvisoryEnabled: false,
      reviewTickOpts: ({ dispatchWithLease }) => {
        recovery = args => dispatchWithLease(dispatch, args, { recovery: true });
        return { dispatch, readLiveReviewBudget: () => ({ left: 3, reserve: 1 }), acquirableLanes: () => [7] };
      },
      tick: ({ dispatch: ordinary, repo }) => {
        ordinary({ repo, pr: 1 }); recovery({ repo, pr: 2 });
        return { reviewsOwed: 2, dispatched: [], failed: [], refusals: 0 };
      }, ...overrides });
    try { await fn({ effects, producer, dispatch, log, root }); }
    finally { spies.reverse().forEach(spy => spy.mockRestore()); rmSync(root, { recursive: true, force: true }); }
  };
  it('wedge_counts_ordinary_and_recovery_dispatches', () => withWedge(async ({ effects, producer, dispatch }) => {
    const fx = effects();
    const result = await fx.tickOnce(); fx.onTick(result);
    expect(producer.dispatch).toHaveBeenCalledTimes(2 * REVIEW_DAEMON_REPOS.length);
    expect(dispatch).toHaveBeenCalledTimes(2 * REVIEW_DAEMON_REPOS.length);
    expect(producer.begin).toHaveBeenCalledTimes(1);
    const { sessionReap, convertAdvisory, prepReview, ...reviewResult } = result;
    expect(producer.stage).toHaveBeenCalledWith(reviewResult);
    expect(producer.commit).toHaveBeenCalledTimes(1);
  }));
  it('wedge_excludes_capacity_and_lane_skips', () => withWedge(async ({ effects, producer, dispatch }) => {
    let recovery;
    const fx = effects({
      reviewTickOpts: ({ dispatchWithLease }) => {
        recovery = args => dispatchWithLease(dispatch, args, { recovery: true });
        return { dispatch, readLiveReviewBudget: () => ({ left: 0, reserve: 0 }), acquirableLanes: () => [7] };
      },
      tick: ({ dispatch: ordinary, repo }) => {
        ordinary({ repo }); recovery({ repo });
        return { reviewsOwed: 0, dispatched: [], failed: [], refusals: 0 };
      },
    });
    await fx.tickOnce();
    expect(dispatch).not.toHaveBeenCalled();
    expect(producer.dispatch).not.toHaveBeenCalled();
    // Also prove recording is wired, so a missing producer cannot make this exclusion vacuous.
    expect(producer.begin).toHaveBeenCalledTimes(1);
  }));
  it('wedge_excludes_lane_skips_with_capacity', () => withWedge(async ({ effects, producer, dispatch }) => {
    let recovery;
    const fx = effects({ reviewTickOpts: ({ dispatchWithLease }) => {
      recovery = args => dispatchWithLease(dispatch, args, { recovery: true });
      return { dispatch, readLiveReviewBudget: () => ({ left: 3, reserve: 0 }), acquirableLanes: () => [] };
    }, tick: ({ dispatch: ordinary, repo }) => {
      expect(ordinary({ repo })).toMatchObject({ skipped: 'lane inventory empty or unknown' });
      expect(recovery({ repo })).toMatchObject({ skipped: 'lane inventory empty or unknown' });
      return { reviewsOwed: 0, dispatched: [], failed: [] };
    } });
    await fx.tickOnce();
    expect(dispatch).not.toHaveBeenCalled(); expect(producer.dispatch).not.toHaveBeenCalled();
  }));
  it('wedge_one_gap_for_skipped_tick', () => withWedge(async ({ effects, producer, log, root }) => {
    const fx = withSelfSync(effects(), { root, log, onRestart: vi.fn(),
      rebuild: async () => ({ moved: false, reason: 'state-unreadable' }),
      readState: () => ({}), acquireRead: vi.fn(), releaseRead: vi.fn(), env: {} });
    await runDaemonLoop({ ...fx, heartbeat: () => true, maxTicks: 1 });
    expect(producer.begin).not.toHaveBeenCalled();
    expect(producer.gap).toHaveBeenCalledTimes(1);
    expect(producer.gap).toHaveBeenCalledWith('state-unreadable');
    expect(producer.commit).not.toHaveBeenCalled();
  }));
  it('wedge_one_gap_for_outer_tick_error', () => withWedge(async ({ effects, producer, log, root }) => {
    const fx = withSelfSync(effects(), { root, log, onRestart: vi.fn(),
      rebuild: async () => ({ moved: false, reason: 'up-to-date' }),
      readState: () => { throw Error('outer read'); }, acquireRead: vi.fn(), releaseRead: vi.fn(), env: {} });
    await runDaemonLoop({ ...fx, heartbeat: () => true, maxTicks: 1 });
    expect(producer.begin).not.toHaveBeenCalled();
    expect(producer.gap).toHaveBeenCalledTimes(1);
    expect(producer.commit).not.toHaveBeenCalled();
  }));
  it('wedge_one_gap_for_rejected_run_review', () => withWedge(async ({ effects, producer }) => {
    await runDaemonLoop({ ...effects({ runReview: async () => { throw Error('review read'); } }), heartbeat: () => true, maxTicks: 1 });
    expect(producer.begin).toHaveBeenCalledTimes(1);
    expect(producer.gap).toHaveBeenCalledTimes(1); expect(producer.commit).not.toHaveBeenCalled();
  }));
  it('on_tick_throw_drops_once', () => withWedge(async ({ effects, producer }) => {
    const fx = effects({ runReview: async () => ({ reviewsOwed: 0, repos: [], dispatched: [], failed: [], prepReview: null,
      pendingNotDispatched: [{ labels: [], reasons: null }] }) });
    await runDaemonLoop({ ...fx, heartbeat: () => true, maxTicks: 1 });
    expect(producer.gap).toHaveBeenCalledTimes(1); expect(producer.commit).not.toHaveBeenCalled();
  }));
  it('wedge_rejection_after_staging_drops_once', () => withWedge(async ({ effects, producer }) => {
    const fx = effects({ runReview: async () => ({ repos: [{ repo: 'fixture', result: {
      owedCiReruns: Promise.resolve().then(() => { throw Error('owed reruns failed'); }),
    } }], reviewsOwed: 0, dispatched: [], failed: [] }) });
    await runDaemonLoop({ ...fx, heartbeat: () => true, maxTicks: 1 });
    expect(producer.stage).toHaveBeenCalledTimes(1);
    expect(producer.gap).toHaveBeenCalledTimes(1); expect(producer.commit).not.toHaveBeenCalled();
  }));
  it('wedge_producer_null_is_unchanged', () => withWedge(async ({ effects, producer, log }) => {
    const fx = effects({ wedgeProducer: null });
    const result = await fx.tickOnce(); fx.onTick(result);
    expect(result.reviewsOwed).toBe(2 * REVIEW_DAEMON_REPOS.length);
    expect(producer.begin).not.toHaveBeenCalled();
    expect(log.error.mock.calls.flat().join('\n')).not.toContain('wedge');
  }));
  it('wedge_default_producer_is_null', () => withWedge(async ({ log }) => {
    const fx = buildCliDaemonEffects({ log, reapSessions: () => null, runPrepReview: () => null,
      convertAdvisoryEnabled: false, runReview: async () => ({ repos: [], reviewsOwed: 0, dispatched: [], failed: [] }) });
    const result = await fx.tickOnce(); fx.onTick(result);
    expect(log.error.mock.calls.flat().join('\n')).not.toContain('wedge');
  }));
  it('wedge_keeps_results_and_capacity_refunds', () => withWedge(async ({ root }) => {
    const producer = createWedgeProducer({ root, directory: join(root, 'off'), cloneKey: 'c'.repeat(16),
      readState: () => ({ adopted: { head: 'a'.repeat(40), at: '1970-01-01T00:00:00.000Z' } }), readHead: () => 'a'.repeat(40), log: { error: () => {} } });
    const run = instrumented => {
      const budget = { left: 1 };
      const dispatch = vi.fn(({ pr }) => pr === 100 ? { skipped: 'unreadable-ci' } : { agentId: 'started' });
      const args = [];
      producer.begin();
      const result = runReviewTick({ repo: REVIEW_DAEMON_REPOS[0],
        reconcile: () => ({ dispatch: [100, 101, 102].map(prNumber => ({ kind: 'review', prNumber, attempts: 0 })), refusals: [] }),
        dispatch: options => { args.push(options); return instrumented ? producer.dispatch(dispatch, options) : dispatch(options); },
        liveReviewBudget: budget, acquirableLanes: () => [4, 9], readPrs: () => [], readAgents: () => [],
        holdReconcile: () => [], tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [] });
      return { result, left: budget.left, args };
    };
    const baseline = run(false), observed = run(true);
    expect(observed).toEqual(baseline);
    expect(observed.left).toBe(0);
    expect(observed.args.map(a => [a.pr, a.preferLane])).toEqual([[100, 4], [101, 4]]);
    expect(observed.result.dispatched).toEqual([{ prNumber: 101, agentId: 'started' }]);
  }));
  it('wedge_daemon_named_test_presence_gate', () => {
    const names = tasks => tasks.flatMap(t => t.type === 'suite' ? names(t.tasks) : t.mode === 'run' ? [t.name] : []);
    const registered = names(getCurrentTest().file.tasks);
    const prep = readFileSync(new URL('../../../scripts/lib/__tests__/fixtures/wedge-producer-prep.md', import.meta.url), 'utf8');
    const section = prep.split('- review-daemon.test.mjs (F7):')[1].split('- Command,')[0];
    const promised = [...section.matchAll(/`([a-z][a-z0-9_]+)`/g)].map(m => m[1]);
    expect(promised).toHaveLength(7);
    for (const name of [...promised, 'on_tick_throw_drops_once', 'wedge_excludes_lane_skips_with_capacity']) {
      expect(registered).toContain(name);
    }
  });
});
