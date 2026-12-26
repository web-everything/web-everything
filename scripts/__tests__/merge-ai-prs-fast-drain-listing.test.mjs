import { mkdtempSync, rmSync, writeFileSync, readFileSync, truncateSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { setImmediate } from 'node:timers/promises';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { performance } from 'node:perf_hooks';
import * as fastDrainContext from '../lib/fast-drain-context.mjs';
import { readFastDrainContext, readFastDrainPassInventory, LEAN_OPEN_PR_FIELDS, readFastDrainFacts } from '../lib/fast-drain-context.mjs';
import { readSharedOpenPrs, SNAPSHOT_FIELDS } from '../lib/pr-snapshot.mjs';
import { snapshotPath, PR_SNAPSHOT_VERSION, markPrSnapshotDirty } from '../lib/pr-snapshot-store.mjs';
import { runEnqueueCandidates } from '../lib/drain-concurrency.mjs';
import { overlapYieldWaits } from '../conveyor/land-overlap-yield.mjs';
import { reviewCiGate } from '../lib/review-ci-gate.mjs';
import fixture from './fixtures/fast-drain-18-prs.json';
import recorded from './fixtures/fast-drain-18-prs.recorded.json';
import { it, expect, describe } from 'vitest';
import { classifyChildFailure } from '../lib/child-failure-class.mjs';
import { runFastDrainContextCli } from './fixtures/fast-drain-context-cli.mjs';

const unavailable = 'snapshot unavailable/disabled/stale/dirty — retry next pass';
const incomplete = reason => `fast-drain: incomplete pass context (${reason}) — retry next pass`;
const overBudget = kind => `snapshot refresh over budget (${kind}) — retry next pass`;

it('DRAIN-SNAPSHOT T7: catch-up CLI refreshes a stale source with selfRefresh off', () => {
  const result = runFastDrainContextCli({ catchUp: true, staleSnapshotMs: 600_000, rowCount: 18, now: () => 1_700_000_000_000 });
  expect(result.status, result.stderr).toBe(0);
  expect(result.stderr).not.toContain('incomplete pass context');
  for (const name of ['web-everything', 'frontierui', 'plateau-app']) {
    expect(result.calls.filter(a => a[0] === 'api' && a[1] === 'graphql'
      && a.some(v => v.includes(`name:"${name}"`) && v.includes('pullRequests(states:OPEN')
        && v.includes('statusCheckRollup'))), name).toHaveLength(1);
  }
});

it('DRAIN-SNAPSHOT T7b: catch-up CLI with a stale source and a failing refresh holds', () => {
  const result = runFastDrainContextCli({ catchUp: true, staleSnapshotMs: 600_000, failSnapshotRefresh: true, now: () => 1_700_000_000_000 });
  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain('incomplete pass context');
  expect(result.failedSnapshotCalls.length).toBeGreaterThan(0);
  expect(result.passSnapshotPublished).toBe(false);
});

it('DRAIN-SNAPSHOT T7c/T8: catch-up CLI passes target age and shared refresh budgets', () => {
  const result = runFastDrainContextCli({ catchUp: true, observeOptions: true, rowCount: 18, now: () => 1_700_000_000_000 });
  expect(result.status, result.stderr).toBe(0);
  expect(result.observedOptions).toContainEqual({ name: 'readFastDrainContext', options: { targetMaxAgeMs: 60_000 } });
  expect(result.observedOptions).toContainEqual({ name: 'budgetSnapshotRefresh', options: { stageMs: 45_000, cumulativeMs: 120_000 } });
});

it('negative first: catch-up retains a review:changes block under narrowed reads', () => {
  const result = runFastDrainContextCli({ catchUp: true, rowCount: 18,
    targetLabels: [{ name: 'ready-to-merge' }, { name: 'review:changes' }] });
  expect(result.status, result.stderr).toBe(0);
  const decision = JSON.parse(result.stdout);
  expect(decision.toMerge).toEqual([]);
  expect(decision.skipped.some(p => p.num === 7 && /review/.test(p.reason))).toBe(true);
});

it('tier 1: catch-up without --from-green-event makes zero full-PR pagination calls', () => {
  const result = runFastDrainContextCli({ catchUp: true, rowCount: 18 });
  expect(result.status, result.stderr).toBe(0);
  expect(result.fullListings + result.heavyListings).toBe(0);
  expect(result.calls.filter(a => a[0] === 'pr' && a[1] === 'view' && a.includes('--json')
    && a[a.indexOf('--json') + 1].includes('body')).map(a => a[2])).toEqual(['7']);
});

it('CLI catch-up check/status reads use the default gh-throttle transport within a bounded call budget', () => {
  const result = runFastDrainContextCli({ catchUp: true, rowCount: 18, workflowEditSetting: 'off' });
  expect(result.status, result.stderr).toBe(0);
  expect(result.bareCheckReads).toEqual([]);
  expect(JSON.parse(result.stdout).toMerge.map(p => p.num), result.stdout).toEqual([7]);
  const endpoints = result.calls.filter(a => a[0] === 'api')
    .flatMap(a => a.filter(v => /\/commits\/.*\/(check-runs|status)\?/.test(v)));
  const target = 'repos/fixture/web-everything/commits/' + '7'.padStart(40, '0');
  expect(endpoints).toEqual(expect.arrayContaining([
    `${target}/check-runs?per_page=100&filter=all`, `${target}/status?per_page=100`,
  ]));
  expect(endpoints).toHaveLength(2);
  expect(result.fullListings + result.heavyListings).toBe(0);
  expect(result.calls.filter(a => a[0] === 'pr' && a[1] === 'view'
    && a[a.indexOf('--json') + 1] === 'headRefOid')).toHaveLength(1);
  expect(result.calls.filter(a => a[0] === 'api' && a.includes('--paginate')
    && a.includes('repos/fixture/web-everything/issues/7/comments'))).toHaveLength(1);
  expect(result.calls.filter(a => a[0] === 'api' && a[1] === 'graphql'
    && a.some(v => v.includes('comments{totalCount}')))).toHaveLength(1);
  // Includes lean membership/default-branch probes and the live waiver head,
  // paged comments and independent count; catches repeated hydration/listing.
  expect(result.calls.length, JSON.stringify(result.calls)).toBeLessThanOrEqual(30);
});

it('catch-up excludes incomplete check evidence from the fast snapshot and reaches slow classification', () => {
  const result = runFastDrainContextCli({ catchUp: true, rowCount: 18,
    livePatches: { 7: { liveCheckRunPages: [] } } });
  expect(result.status, result.stderr).toBe(0);
  expect(result.leanListings).toBeGreaterThan(0);
  expect(result.fullListings + result.heavyListings).toBeGreaterThan(0);
  const decision = JSON.parse(result.stdout);
  expect(decision.toMerge).toEqual([]);
  expect(decision.skipped.some(p => p.num === 7 && /check evidence incomplete.*complete live check read/.test(p.reason))).toBe(true);
});

it('catch-up computes complete head-bound checks from PR views containing only requested gh fields', () => {
  const result = runFastDrainContextCli({ catchUp: true, rowCount: 18, workflowEditSetting: 'off' });
  expect(result.status, result.stderr).toBe(0);
  expect(JSON.parse(result.stdout).toMerge.map(p => p.num), result.stdout).toEqual([7]);
  expect(result.prViews.length).toBeGreaterThan(0);
  for (const { fields, view } of result.prViews) {
    expect(Object.keys(view).every(f => fields.includes(f))).toBe(true);
    expect(view).not.toHaveProperty('rowsComplete');
    expect(view).not.toHaveProperty('rowsHead');
  }
  const endpoints = result.calls.filter(a => a[0] === 'api' && a.includes('--paginate') && a.includes('--slurp')).map(a => a.at(-1));
  expect(endpoints).toContain(`repos/fixture/web-everything/commits/${'7'.padStart(40, '0')}/check-runs?per_page=100&filter=all`);
  expect(endpoints).toContain(`repos/fixture/web-everything/commits/${'7'.padStart(40, '0')}/status?per_page=100`);
});

const passingRun = { id: 1, name: 'test', status: 'completed', conclusion: 'success', head_sha: '7'.padStart(40, '0') };
it.each([
  ['capped check pages', { liveCheckRunPages: [{ total_count: 101, check_runs: [passingRun] }] }],
  ['missing check pages', { liveCheckRunPages: [] }],
  ['unknown check count', { liveCheckRunPages: [{ check_runs: [passingRun] }] }],
  ['unreadable check pages', { liveCheckRunPages: {} }],
  ['missing status pages', { liveStatusPages: [] }],
])('catch-up skips %s despite a green required check and cached completeness', (_name, patch) => {
  const result = runFastDrainContextCli({ catchUp: true, rowCount: 18, workflowEditSetting: 'off',
    livePatches: { 7: { ...patch,
      statusCheckRollup: Array.from({ length: 100 }, (_, i) => ({ __typename: 'CheckRun', name: i ? `check-${i}` : 'test',
        status: 'COMPLETED', conclusion: 'SUCCESS' })), liveCheckRuns: [passingRun] } } });
  expect(result.status, result.stderr).toBe(0);
  const decision = JSON.parse(result.stdout);
  expect(decision.toMerge).toEqual([]);
  expect(decision.skipped.some(p => p.num === 7 && /check evidence incomplete.*complete live check read/.test(p.reason))).toBe(true);
});

it('catch-up discovers failing CodeQL omitted from a capped PR view even when the required check passes', () => {
  const result = runFastDrainContextCli({ catchUp: true, rowCount: 18, workflowEditSetting: 'off',
    livePatches: { 7: {
      statusCheckRollup: Array.from({ length: 100 }, (_, i) => ({ __typename: 'CheckRun', name: i ? `check-${i}` : 'test',
        status: 'COMPLETED', conclusion: 'SUCCESS' })),
      liveCheckRuns: [passingRun, { ...passingRun, id: 2, name: 'CodeQL', conclusion: 'failure' }],
    } } });
  expect(result.status, result.stderr).toBe(0);
  const decision = JSON.parse(result.stdout);
  expect(decision.toMerge).toEqual([]);
  expect(decision.skipped.some(p => p.num === 7 && /CodeQL/.test(p.reason)), result.stdout).toBe(true);
});

it('a live default-branch change during membership is read afresh, refuses publication and falls back to slow classification', () => {
  const result = runFastDrainContextCli({ catchUp: true, rowCount: 18, branchAfterMembership: 'develop' });
  expect(result.status, result.stderr).toBe(0);
  expect(result.passSnapshotPublished).toBe(false);
  expect(result.fullListings + result.heavyListings).toBeGreaterThan(0);
  expect(result.stderr).toContain('default branch changed during membership — discarded pass snapshot; falling back to live listing');
  expect(result.cachedBranch).toBe('develop');
  expect(result.calls.some(a => a[0] === 'api' && a[1]?.endsWith('/git/ref/heads/develop'))).toBe(true);
  const decision = JSON.parse(result.stdout);
  expect(decision.toMerge).toEqual([]);
  expect(decision.skipped.some(p => p.num === 7 && /base is not develop \(main\)/.test(p.reason))).toBe(true);
});

process.env.WE_UNDER_TEST = '1';
const { readFreshGateChecks, reduceOpenPrContext, prepareDrainVerdicts, planDrainPass, buildOverlapRows, revalidateForMerge } = await import('../merge-ai-prs.mjs');
const { repo, rows } = fixture;
const inventory = prs => ({ rows: prs.map(p => Object.fromEntries(LEAN_OPEN_PR_FIELDS.split(',').map(f => [f, p[f]]))),
  totalCount: prs.length, hasNextPage: false, truncated: false });
const head = { sha: 'a'.repeat(40), defaultBranch: 'main' };

function pass(extra = {}) {
  const dir = mkdtempSync(join(process.env.TMPDIR, 'fast-pass-'));
  const options = { path: join(dir, 'round.json'), repos: [repo], targetRepo: repo,
    snapshots: new Map([[repo, rows]]), readMain: async () => head, listLean: async () => inventory(rows),
    now: () => 1000, env: {}, ...extra };
  return { options, close: () => rmSync(dir, { recursive: true, force: true }) };
}

// All new pass probes use a synthetic lock, injected heads/clock/transports, and temp files.
function refreshPass() {
  const f = pass({ lock: async fn => ({ ok: true, value: await fn(() => true) }) });
  const env = { VITEST: '1', WE_PR_SNAPSHOT_DIR: dirname(f.options.path), WE_PR_SNAPSHOT_TTL_MS: '75000' };
  let clock = 20_000;
  const sourcePath = snapshotPath(env.WE_PR_SNAPSHOT_DIR, repo);
  // The shared snapshot projects its declared fields; membership/state and manifests come from live readers.
  const sourceRows = rows.map(({ manifest, state, ...p }) => p);
  const seed = (prs = sourceRows, fields = SNAPSHOT_FIELDS) => writeFileSync(sourcePath, JSON.stringify({
    v: PR_SNAPSHOT_VERSION, repo, fetchedAtMs: clock, fields, prs, count: prs.length,
  }));
  const readSnapshot = () => readSharedOpenPrs({ repo, fields: SNAPSHOT_FIELDS, env, now: () => clock,
    cacheOnly: true, smokeChild: false, exec: () => { throw Error('cache-only read fetched'); } });
  seed();
  Object.assign(f.options, { now: () => clock, readSnapshot });
  const context = () => readFastDrainContext({ repos: [repo], targetRepo: repo, onlyPr: 7, failClosed: true,
    now: () => clock, readInventory: () => readFastDrainPassInventory(f.options),
    readFull: async (_repo, n) => rows.find(p => p.number === n), readManifest: async (_repo, p) => p.manifest });
  return { ...f, env, sourcePath, sourceRows, seed, context, advance: ms => { clock += ms; } };
}

describe('DRAIN-SNAPSHOT strict reuse', () => {
  for (const invalid of ['TTL expired', 'dirty', 'missing', 'missing field']) {
    it(`T1: reuse refreshes a source that became ${invalid}`, async () => {
      const f = refreshPass();
      try {
        await readFastDrainPassInventory(f.options);
        const round = readFileSync(f.options.path, 'utf8');
        if (invalid === 'TTL expired') { f.advance(75_000); f.options.env = { WE_FAST_DRAIN_LISTING_SNAPSHOT_TTL_SEC: '120' }; }
        if (invalid === 'dirty') {
          f.advance(10_000);
          expect(markPrSnapshotDirty({ repo, env: f.env, nowMs: 30_000 })).toBe(true);
        }
        if (invalid === 'missing') rmSync(f.sourcePath);
        if (invalid === 'missing field') f.seed(rows, SNAPSHOT_FIELDS.filter(field => field !== 'body'));
        const refreshed = f.sourceRows.map(p => ({ ...p, body: `fresh ${invalid}` }));
        let refreshes = 0;
        f.options.refreshSnapshot = () => { refreshes++; f.seed(refreshed); return f.options.readSnapshot(); };
        const result = await readFastDrainPassInventory(f.options);
        expect(result.snapshots.get(repo)).toEqual(refreshed);
        expect(refreshes).toBe(1);
        expect(readFileSync(f.options.path, 'utf8')).toBe(round);
      } finally { f.close(); }
    });
  }

  for (const bad of ['null', 'non-array', 'throws']) {
    it(`T3: reuse fails closed when refresh is ${bad}, with refresh reached`, async () => {
      const f = refreshPass();
      try {
        await readFastDrainPassInventory(f.options);
        const round = readFileSync(f.options.path, 'utf8');
        rmSync(f.sourcePath);
        let refreshes = 0;
        f.options.refreshSnapshot = () => { refreshes++; if (bad === 'throws') throw Error('fixture unreadable'); return bad === 'null' ? null : {}; };
        await expect(f.context()).rejects.toThrow(incomplete(bad === 'throws' ? 'fixture unreadable' : unavailable));
        expect(refreshes).toBe(1);
        expect(readFileSync(f.options.path, 'utf8')).toBe(round);
      } finally { f.close(); }
    });
  }

  for (const bad of [null, {}]) {
    it(`T3b: pre-clock ${bad === null ? 'null' : 'non-array'} is discarded; the later source read decides`, async () => {
      for (const succeeds of [true, false]) {
        const f = refreshPass();
        try {
          rmSync(f.sourcePath);
          let calls = 0;
          f.options.refreshSnapshot = () => {
            if (++calls === 1) return bad;
            if (!succeeds) return null;
            f.seed(); return f.options.readSnapshot();
          };
          if (succeeds) await expect(f.context()).resolves.toBeTruthy();
          else await expect(f.context()).rejects.toThrow(incomplete(unavailable));
          expect(calls).toBe(2);
          expect(existsSync(f.options.path)).toBe(succeeds);
        } finally { f.close(); }
      }
    });
  }

  for (const mode of ['main moving', 'round expiring']) {
    it(`T4/T5: ${mode} during a reuse refresh refuses without rewriting the round`, async () => {
      const f = refreshPass();
      try {
        await readFastDrainPassInventory(f.options);
        const round = readFileSync(f.options.path, 'utf8');
        rmSync(f.sourcePath);
        let refreshes = 0, moved = false;
        f.options.readMain = async () => moved ? { ...head, sha: 'b'.repeat(40) } : head;
        f.options.refreshSnapshot = () => {
          refreshes++; f.seed();
          if (mode === 'main moving') moved = true;
          else f.advance(90_000);
          return rows;
        };
        await expect(f.context()).rejects.toThrow(mode === 'main moving' ? 'main changed' : 'expired while reading');
        expect(refreshes).toBe(1);
        expect(readFileSync(f.options.path, 'utf8')).toBe(round);
      } finally { f.close(); }
    });
  }

  for (const mode of ['build', 'reuse', 'locked reuse']) {
    it(`T14: ${mode} refuses a source invalidated during the final head read`, async () => {
      const f = refreshPass();
      try {
        let round;
        if (mode !== 'build') { await readFastDrainPassInventory(f.options); round = readFileSync(f.options.path, 'utf8'); }
        let mains = 0, refreshes = 0, reads = 0;
        f.options.refreshSnapshot = () => { refreshes++; f.seed(); return rows; };
        f.options.readMain = async () => {
          if (++mains === (mode === 'reuse' ? 2 : 3)) rmSync(f.sourcePath);
          return head;
        };
        if (mode === 'locked reuse') f.options.read = path => {
          if (++reads === 2) throw Error('force locked reuse');
          return JSON.parse(readFileSync(path, 'utf8'));
        };
        await expect(f.context()).rejects.toThrow(incomplete(unavailable));
        expect(refreshes).toBe(0);
        if (round) expect(readFileSync(f.options.path, 'utf8')).toBe(round);
        else expect(existsSync(f.options.path)).toBe(false);
      } finally { f.close(); }
    });
  }
});

describe('DRAIN-SNAPSHOT shared refresh budget', () => {
  it('T8: unreadable budgets refuse before calling the transport', () => {
    let calls = 0;
    for (const invalid of [{ stageMs: 0 }, { stageMs: NaN }, { stageMs: Infinity },
      { cumulativeMs: undefined }, { cumulativeMs: -1 }, { cumulativeMs: Infinity }, { now: null }]) {
      expect(() => fastDrainContext.budgetSnapshotRefresh(() => { calls++; return rows; },
        { stageMs: 50, cumulativeMs: 80, now: () => 0, ...invalid }))
        .toThrow('snapshot refresh budget unreadable — retry next pass');
    }
    expect(calls).toBe(0);
  });

  it('T8: unreadable or backwards clock evidence refuses without returning rows', () => {
    for (const times of [[NaN], [10, NaN], [10, 9]]) {
      let ticks = 0, calls = 0;
      const refresh = fastDrainContext.budgetSnapshotRefresh(() => { calls++; return rows; },
        { stageMs: 50, cumulativeMs: 80, now: () => times[ticks++] });
      expect(() => refresh(repo)).toThrow('snapshot refresh clock unreadable — retry next pass');
      expect(calls).toBe(times.length === 1 ? 0 : 1);
    }
  });

  it('T8: cumulative time spans repos and stages, equality passes, stage wins over cumulative', () => {
    for (const durations of [[40, 50], [51], [90]]) {
      let clock = 0, calls = 0;
      const observed = [];
      const refresh = fastDrainContext.budgetSnapshotRefresh((repo, budget) => {
        observed.push({ repo, ...budget }); clock += durations[calls++]; return rows;
      }, { stageMs: 50, cumulativeMs: 80, now: () => clock });
      if (durations.length === 2) expect(refresh('fixture/first')).toBe(rows);
      expect(() => refresh('fixture/second')).toThrow(overBudget(durations.length === 2 ? 'cumulative' : 'stage'));
      expect(calls).toBe(durations.length);
      expect(observed.map(o => o.lockWaitMs)).toEqual(durations.length === 2 ? [50, 40] : [50]);
    }
  });

  it('T8e: late null wins, is counted, and prevents the next invocation', () => {
    let clock = 0, calls = 0;
    const refresh = fastDrainContext.budgetSnapshotRefresh(() => { calls++; clock += 90; return null; },
      { stageMs: 50, cumulativeMs: 80, now: () => clock });
    expect(refresh(repo)).toBeNull();
    expect(() => refresh(repo)).toThrow(overBudget('cumulative'));
    expect(calls).toBe(1);
  });

  it('an over-budget pre-clock null cannot publish or admit after another reader repairs the source', async () => {
    const outcomes = [];
    for (const [stageMs, cumulativeMs, kind] of [[50, 80, 'stage'], [50, 100, 'stage'], [100, 80, 'cumulative'], [90, 90, null]]) {
      const f = refreshPass();
      try {
        rmSync(f.sourcePath);
        let clock = 0, refreshes = 0, admissions = 0;
        f.options.refreshSnapshot = fastDrainContext.budgetSnapshotRefresh(() => {
          refreshes++; clock += 90; return null;
        }, { stageMs, cumulativeMs, now: () => clock });
        // Another reader publishes after the discarded pre-clock null, so no later refresh is invoked.
        f.options.readMain = async () => { f.seed(); return head; };
        const error = await f.context().then(() => { admissions++; return null; }, failure => failure);
        outcomes.push({ kind, refreshes, elapsed: clock, admissions, published: existsSync(f.options.path),
          diagnostic: error?.message ?? null, classification: error ? classifyChildFailure(error.message) : null });
      } finally { f.close(); }
    }
    expect(outcomes).toEqual(['stage', 'stage', 'cumulative', null].map(kind => ({
      kind, refreshes: 1, elapsed: 90, admissions: kind ? 0 : 1, published: !kind,
      diagnostic: kind ? incomplete(overBudget(kind)) : null, classification: kind ? 'incomplete-context' : null,
    })));
  });

  it('T8e: an under-budget error propagates unchanged and its time is counted', () => {
    let clock = 0, calls = 0;
    const error = Error('fixture transport');
    const waits = [];
    const refresh = fastDrainContext.budgetSnapshotRefresh((_repo, { lockWaitMs }) => {
      waits.push(lockWaitMs); calls++; clock += 10; if (calls === 1) throw error; return rows;
    }, { stageMs: 50, cumulativeMs: 55, now: () => clock });
    let thrown;
    try { refresh(repo); } catch (e) { thrown = e; }
    expect(thrown).toBe(error);
    expect(refresh(repo)).toBe(rows);
    expect(waits).toEqual([50, 45]);
  });

  for (const result of ['rows', 'non-array', 'throws']) {
    it(`T8: pre-clock ${result} beyond the stage budget refuses before later work`, async () => {
      const f = refreshPass();
      try {
        rmSync(f.sourcePath);
        let clock = 0, calls = 0;
        f.options.refreshSnapshot = fastDrainContext.budgetSnapshotRefresh(() => {
          calls++; clock += 51; if (result === 'throws') throw Error('late error'); return result === 'rows' ? rows : {};
        }, { stageMs: 50, cumulativeMs: 80, now: () => clock });
        await expect(f.context()).rejects.toThrow(incomplete(overBudget('stage')));
        expect(calls).toBe(1);
        expect(existsSync(f.options.path)).toBe(false);
      } finally { f.close(); }
    });
  }

  it('T8c: pre-clock lock-wait null is discarded, counted, and leaves a 200ms source wait', async () => {
    const f = refreshPass();
    try {
      rmSync(f.sourcePath);
      let clock = 0;
      const seen = [];
      f.options.refreshSnapshot = fastDrainContext.budgetSnapshotRefresh((_repo, budget) => {
        seen.push(budget); clock += seen.length === 1 ? 300 : 200; return null;
      }, { stageMs: 300, cumulativeMs: 500, now: () => clock });
      await expect(f.context()).rejects.toThrow(incomplete(unavailable));
      expect(seen).toEqual([{ remainingMs: 500, lockWaitMs: 300 }, { remainingMs: 200, lockWaitMs: 200 }]);
      expect(existsSync(f.options.path)).toBe(false);
    } finally { f.close(); }
  });

  for (const mode of ['cold build', 'reuse']) {
    it(`T8d: ${mode} refuses the next invocation at exactly zero cumulative budget`, async () => {
      const f = refreshPass();
      try {
        let round;
        if (mode === 'reuse') { await readFastDrainPassInventory(f.options); round = readFileSync(f.options.path, 'utf8'); }
        rmSync(f.sourcePath);
        let clock = 0, calls = 0;
        const seen = [];
        f.options.refreshSnapshot = fastDrainContext.budgetSnapshotRefresh((_repo, budget) => {
          calls++; seen.push(budget); clock += 300; return null;
        }, { stageMs: 300, cumulativeMs: 300, now: () => clock });
        if (mode === 'reuse') await expect(f.context()).rejects.toThrow(incomplete(unavailable));
        await expect(f.context()).rejects.toThrow(incomplete(overBudget('cumulative')));
        expect(clock).toBe(300);
        expect(calls).toBe(1);
        expect(seen).toEqual([{ remainingMs: 300, lockWaitMs: 300 }]);
        if (round) expect(readFileSync(f.options.path, 'utf8')).toBe(round);
        else expect(existsSync(f.options.path)).toBe(false);
      } finally { f.close(); }
    });
  }

  for (const slow of ['transport', 'hydration']) {
    it(`T8/T9: real blocking ${slow} is included in the stage budget`, async () => {
      const f = refreshPass();
      try {
        rmSync(f.sourcePath);
        const calls = [];
        const prs = rows.slice(0, 1);
        const exec = (_file, argv) => {
          calls.push(argv);
          if ((slow === 'transport' && argv[0] === 'api') || (slow === 'hydration' && argv[0] === 'pr')) {
            Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 80);
          }
          if (argv[0] === 'pr') return JSON.stringify({ comments: [], body: prs[0].body, files: prs[0].files });
          expect(argv.slice(0, 2)).toEqual(['api', 'graphql']);
          return JSON.stringify({ data: { repository: { pullRequests: { totalCount: 1,
            pageInfo: { hasNextPage: false, endCursor: null }, nodes: prs.map(p => ({ ...p,
              labels: { nodes: p.labels }, commits: { nodes: [] } })) } } } });
        };
        let stages = 0;
        f.options.refreshSnapshot = fastDrainContext.budgetSnapshotRefresh((slug, { lockWaitMs }) => {
          stages++;
          return readSharedOpenPrs({ repo: slug, fields: SNAPSHOT_FIELDS, env: f.env, now: f.options.now,
            smokeChild: false, exec, lockWaitMs,
            paging: { pageSize: 20, pageRetries: 0, heavyMaxAgeSeconds: 600 } });
        }, { stageMs: 30, cumulativeMs: 1000, now: () => performance.now() });
        await expect(f.context()).rejects.toThrow(incomplete(overBudget('stage')));
        expect(stages).toBe(1);
        expect(calls.filter(a => a[0] === 'api')).toHaveLength(1);
        expect(calls.filter(a => a[0] === 'pr')).toHaveLength(1);
        expect(existsSync(f.options.path)).toBe(false);
      } finally { f.close(); }
    });
  }

  // withFileLock's deadline uses whole-ms Date.now(); a 300 ms wait can measure just under 300 here.
  const expectLockWait = elapsed => {
    expect(elapsed).toBeGreaterThanOrEqual(295);
    expect(elapsed).toBeLessThanOrEqual(500);
  };
  it('T8: lock-wait limits allow timer rounding and reject a skipped wait', () => {
    for (const elapsed of [295, 299.1, 299.9, 300, 500]) expect(() => expectLockWait(elapsed)).not.toThrow();
    for (const elapsed of [0, 294.9, 500.1, NaN]) expect(() => expectLockWait(elapsed)).toThrow();
  });

  for (const reuse of [true, false]) {
    it(`T8: real lock holder refuses ${reuse ? 'reuse within the requested wait' : 'cold build after pre-clock null'}`, async () => {
      const f = refreshPass();
      let holder;
      try {
        if (reuse) await readFastDrainPassInventory(f.options);
        const round = reuse ? readFileSync(f.options.path, 'utf8') : null;
        rmSync(f.sourcePath);
        const lockPath = f.sourcePath.replace(/\.json$/, '.lock');
        holder = spawn(process.execPath, ['--input-type=module', '-e', `
          import {writeFileSync, unlinkSync} from 'node:fs';
          writeFileSync(process.argv[1], String(process.pid), {flag:'wx'});
          process.send('held');
          const timer = setTimeout(() => process.exit(2), 10000);
          process.on('message', () => { clearTimeout(timer); unlinkSync(process.argv[1]); process.exit(0); });
        `, lockPath], { cwd: dirname(f.options.path), env: {}, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
        expect((await once(holder, 'message'))[0]).toBe('held');
        let fetches = 0;
        const waits = [];
        f.options.refreshSnapshot = fastDrainContext.budgetSnapshotRefresh((slug, { lockWaitMs }) => {
          waits.push(lockWaitMs);
          return readSharedOpenPrs({ repo: slug, fields: SNAPSHOT_FIELDS, env: f.env, now: f.options.now,
            smokeChild: false, lockWaitMs, exec: () => { fetches++; throw Error('must not fetch under held lock'); } });
        }, { stageMs: 300, cumulativeMs: 1000, now: () => performance.now() });
        const started = performance.now();
        await expect(f.context()).rejects.toThrow(incomplete(unavailable));
        const elapsed = performance.now() - started;
        if (reuse) expectLockWait(elapsed);
        expect(waits).toHaveLength(reuse ? 1 : 2);
        expect(fetches).toBe(0);
        expect(holder.exitCode).toBeNull();
        expect(readFileSync(lockPath, 'utf8')).toBe(String(holder.pid));
        if (round) expect(readFileSync(f.options.path, 'utf8')).toBe(round);
        else expect(existsSync(f.options.path)).toBe(false);
      } finally {
        if (holder && holder.exitCode === null) {
          const closed = once(holder, 'close'); holder.send('release');
          expect((await closed)[0]).toBe(0);
        }
        f.close();
      }
    });
  }
});

it('three concurrent catch-up drains share one base snapshot and revalidate lean membership per reader', async () => {
  let pages = 0, mains = 0, snapshotReads = 0;
  const f = pass({ readMain: async () => { mains++; return head; },
    readSnapshot: () => { snapshotReads++; return rows; },
    listLean: async () => { pages++; await setImmediate(); return inventory(rows); } });
  try {
    const results = await Promise.all([1, 2, 3].map(() => readFastDrainPassInventory(f.options)));
    expect(pages).toBe(3); // Fresh lean membership for each child; no full-PR pages.
    expect(snapshotReads).toBe(4);
    expect(mains).toBe(9); // Each reader rechecks after membership, and cold waiters also recheck under the lock.
    expect(results.every(r => r.inventories.get(repo).totalCount === 18)).toBe(true);
  } finally { f.close(); }
});

for (const invalid of ['main moved', 'TTL expired', 'future', 'corrupt', 'oversized', 'legacy round']) {
  it(`${invalid} invalidates the pass and publishes new source rows under the lock`, async () => {
    const f = pass();
    try {
      await readFastDrainPassInventory(f.options);
      const replacement = rows.map(p => ({ ...p, body: 'replacement source facts' }));
      let locked = 0;
      const next = { ...f.options, readSnapshot: () => replacement,
        lock: async fn => { locked++; return { ok: true, value: await fn(() => true) }; } };
      if (invalid === 'main moved') next.readMain = async () => ({ ...head, sha: 'b'.repeat(40) });
      if (invalid === 'TTL expired') next.now = () => 61_000;
      if (invalid === 'future') next.now = () => 999;
      if (invalid === 'corrupt') writeFileSync(f.options.path, '{');
      if (invalid === 'oversized') truncateSync(f.options.path, 64 * 1024 * 1024 + 1);
      if (invalid === 'legacy round') writeFileSync(f.options.path, JSON.stringify({ repo, writtenAt: 1000, rows, defaultBranch: 'main' }));
      const result = await readFastDrainPassInventory(next);
      expect(locked).toBe(1);
      expect(result.snapshots.get(repo)).toEqual(replacement);
      expect(JSON.parse(readFileSync(f.options.path, 'utf8')).rows).toEqual(replacement);
    } finally { f.close(); }
  });
}

for (const fence of ['lost', 'missing']) {
  it(`a ${fence} ownership fence refuses publication before a reader can observe it`, async () => {
    let held = true, valueReturned = false;
    const f = pass({ listLean: async () => { held = false; return inventory(rows); },
      lock: async fn => { const value = await fn(fence === 'lost' ? () => held : undefined); valueReturned = true; return { ok: false, value, reason: 'lock-lost' }; } });
    try {
      await expect(readFastDrainPassInventory(f.options)).rejects.toThrow('lock-lost');
      expect(valueReturned).toBe(false);
      expect(existsSync(f.options.path)).toBe(false);
    } finally { f.close(); }
  });
}

for (const ttl of ['2', '120', '0']) {
  it(`pass reuse honours configured snapshot TTL=${ttl}s, including cache disable`, async () => {
    let now = 1000, locks = 0;
    const f = pass({ now: () => now, env: { WE_FAST_DRAIN_LISTING_SNAPSHOT_TTL_SEC: ttl },
      lock: async fn => { locks++; return { ok: true, value: await fn(() => true) }; } });
    try {
      if (ttl === '0') {
        await expect(readFastDrainPassInventory(f.options)).rejects.toThrow('snapshot disabled');
        expect(locks).toBe(0);
        expect(existsSync(f.options.path)).toBe(false);
      } else {
        await readFastDrainPassInventory(f.options);
        now += Number(ttl) * 1000 - 1;
        await readFastDrainPassInventory(f.options);
        expect(locks).toBe(1);
        now++;
        await readFastDrainPassInventory(f.options);
        expect(locks).toBe(2);
      }
    } finally { f.close(); }
  });
}

for (const underLock of [false, true]) {
  it(`expiry during awaited membership refuses a ${underLock ? 'locked' : 'direct'} hit`, async () => {
    let now = 1000;
    const f = pass({ now: () => now });
    try {
      await readFastDrainPassInventory(f.options);
      let reads = 0;
      const read = path => { if (underLock && ++reads === 1) throw Error('force lock recheck'); return JSON.parse(readFileSync(path, 'utf8')); };
      await expect(readFastDrainPassInventory({ ...f.options, read,
        listLean: async () => { now += 70_000; return inventory(rows); },
      })).rejects.toThrow('expired while reading');
    } finally { f.close(); }
  });
}

it('expiry during cold membership reads refuses publication', async () => {
  let now = 1000;
  const f = pass({ now: () => now, listLean: async () => { now += 70_000; return inventory(rows); } });
  try {
    await expect(readFastDrainPassInventory(f.options)).rejects.toThrow('expired while reading');
    expect(existsSync(f.options.path)).toBe(false);
  } finally { f.close(); }
});

it('unknown main, incomplete/oversized inventory and lock refusal defer explicitly to the next pass', async () => {
  for (const patch of [
    { readMain: async () => ({ sha: null }) },
    { listLean: async () => ({ ...inventory(rows), totalCount: 19 }) },
    { listLean: async () => ({ ...inventory(rows), hasNextPage: true, truncated: true }) },
    { lock: async () => ({ ok: false, reason: 'round-lock-deadline' }) },
  ]) {
    const f = pass(patch);
    try { await expect(readFastDrainPassInventory(f.options)).rejects.toThrow(); }
    finally { f.close(); }
  }
});

// Use the same reduction, carrier health/join, overlap planner and final head gate as the drain.
async function productionDecision(byRepo, targetRepo, number, fresh, { degraded = false } = {}) {
  const localRepo = [...byRepo.keys()][0];
  const listings = [...byRepo].map(([repo, prs]) => ({ repo, prs: structuredClone(prs) }));
  const reads = new Map(listings.flatMap(({ repo, prs }) => prs.map(p => [`${repo}::${p.number}`,
    { manifest: p.manifest ?? p.recordedManifest, commits: p.commits ?? [], degraded }])));
  const openPrContext = reduceOpenPrContext({ listings, reads });
  const options = { listings, openPrContext, repos: [...byRepo.keys()], onlyPr: String(number), onlyRepo: targetRepo,
    localSlug: localRepo, isLocalRepo: r => r === localRepo, defaultBranchOf: () => 'main', label: 'ready-to-merge',
    readOf: (r, n) => reads.get(`${r}::${n}`) };
  const { verdicts } = prepareDrainVerdicts(options);
  const overlap = buildOverlapRows({ candidates: verdicts, verdicts, openPrContext, localSlug: localRepo });
  const waits = overlapYieldWaits({ candidates: overlap.candidateRows.map(p => ({ ...p, readyAtMs: 1000, windowMs: 60_000 })),
    openPrs: overlap.openPrRows, nowMs: 2000 });
  const { plan, carrierHealth } = planDrainPass({ ...options, verdicts, overlapContext: waits });
  const enqueue = [], refused = [];
  await runEnqueueCandidates(plan.ready, { run: async c => {
    const gate = revalidateForMerge(await fresh(c), { defaultBranch: 'main', expectedHeadSha: c.listedHeadSha });
    if (gate.decision === 'merge') enqueue.push(c.num);
    else refused.push([c.num, gate.reason]);
  } });
  return { enqueue, refused, ready: plan.ready.map(p => p.num),
    skipped: verdicts.filter(p => p.decision !== 'merge').map(p => [p.num, p.reason]),
    deferred: plan.deferred.map(p => [p.num, p.waitOn, p.coupleDeferReason]),
    health: [...carrierHealth], waits: [...waits], complete: openPrContext.contextComplete };
}

for (const [name, recording] of [['frozen', fixture], ['recorded', recorded]]) {
  it(`${name} 18-PR parity uses production reduction, planning and enqueue revalidation with differing live facts`, async () => {
    const { repo: targetRepo, rows: source } = recording;
    expect(source).toHaveLength(18);
    const live = structuredClone(source);
    // A target and every related component must refresh despite identical head/updatedAt.
    const snapshot = source.map(p => ({ ...p, mergeable: 'UNKNOWN', statusCheckRollup: [] }));
    let listings = 0;
    const f = pass({ repos: [targetRepo], targetRepo, readSnapshot: () => snapshot,
      listLean: async () => { listings++; return inventory(live); } });
    try {
      const before = [], after = [];
      for (const p of live) {
        const context = await readFastDrainContext({ repos: [targetRepo], targetRepo, onlyPr: p.number,
          readInventory: () => readFastDrainPassInventory(f.options), failClosed: true,
          readFull: async (_repo, n) => live.find(p => p.number === n),
          readManifest: async (_repo, p) => p.manifest ?? p.recordedManifest });
        const fresh = c => live.find(p => p.number === c.num);
        before.push(await productionDecision(new Map([[targetRepo, live]]), targetRepo, p.number, fresh));
        after.push(await productionDecision(context, targetRepo, p.number, fresh));
      }
      expect(after).toEqual(before);
      expect(before.some(p => p.enqueue.length)).toBe(true);
      expect(before.some(p => p.skipped.length || p.deferred.length)).toBe(true);
      expect(listings).toBe(18);
    } finally { f.close(); }
  });
}

it('listing context reads overlap within the configured bound and preserve the blocked target', async () => {
  let active = 0, peak = 0;
  const context = await readFastDrainContext({ repos: [repo], targetRepo: repo, onlyPr: 7,
    readSnapshot: () => rows, listLean: async () => inventory(rows), concurrency: 2, failClosed: true,
    readFull: async (_repo, n) => rows.find(p => p.number === n),
    readManifest: async (_repo, p) => { active++; peak = Math.max(peak, active); await setImmediate(); active--; return p.manifest; } });
  expect(peak).toBe(2);
  expect(context.get(repo).find(p => p.number === 8).labels).toContainEqual({ name: 'review:changes' });
});

it('catch-up holds on incomplete context without falling back to full pagination', () => {
  const r = runFastDrainContextCli({ catchUp: true, leanIncomplete: true, rowCount: 18 });
  expect(r.status).not.toBe(0);
  expect(r.fullListings + r.heavyListings).toBe(0);
  expect(r.stderr).toContain('retry next pass');
});

for (const invalid of ['TTL expired', 'dirty', 'disabled']) {
  it(`pass reuse rejects a source snapshot that became ${invalid}, without refreshing it`, async () => {
    const f = pass();
    let now = 20_000, refreshes = 0;
    const env = { WE_PR_SNAPSHOT_DIR: dirname(f.options.path), WE_PR_SNAPSHOT: '1', WE_PR_SNAPSHOT_TTL_MS: '75000' };
    writeFileSync(snapshotPath(env.WE_PR_SNAPSHOT_DIR, repo), JSON.stringify({ v: PR_SNAPSHOT_VERSION,
      repo, prs: rows, fields: SNAPSHOT_FIELDS, fetchedAtMs: 0 }));
    f.options.readSnapshot = r => readSharedOpenPrs({ repo: r, fields: SNAPSHOT_FIELDS, env, now: () => now,
      cacheOnly: true, exec: () => { refreshes++; throw Error('must not refresh'); } });
    try {
      await readFastDrainPassInventory(f.options);
      if (invalid === 'TTL expired') now = 75_000;
      if (invalid === 'dirty') markPrSnapshotDirty({ repo, env, nowMs: now });
      if (invalid === 'disabled') env.WE_PR_SNAPSHOT = '0';
      await expect(readFastDrainPassInventory(f.options)).rejects.toThrow('snapshot unavailable/disabled/stale/dirty');
      expect(refreshes).toBe(0);
    } finally { f.close(); }
  });
}

it('cascade sibling reads run within gateReads, keep result order and join failures before releasing the pool', async () => {
  let active = 0, peak = 0, settled = 0;
  const read = async n => {
    active++; peak = Math.max(peak, active);
    await setImmediate(); active--; settled++;
    if (n === 1) throw Error('unreadable sibling');
    return n;
  };
  await expect(readFastDrainFacts([1, 2, 3, 4], 2, read)).rejects.toThrow('unreadable sibling');
  expect(peak).toBe(2);
  expect(active).toBe(0);
  expect(settled).toBe(4);
  expect(await readFastDrainFacts([3, 1, 2], 2, async n => { await setImmediate(); return n; })).toEqual([3, 1, 2]);
});

it('cascade check/status reads overlap through the injected client and keep head-bound completeness', async () => {
  let active = 0, peak = 0;
  const calls = [];
  const checks = await readFreshGateChecks({ repo, headSha: head.sha, exec: async (file, argv) => {
    calls.push([file, argv]); active++; peak = Math.max(peak, active); await setImmediate(); active--;
    return { stdout: JSON.stringify([argv.at(-1).includes('/check-runs?')
      ? { total_count: 1, check_runs: [{ id: 1, name: 'test', status: 'completed', conclusion: 'success' }] }
      : { total_count: 0, statuses: [] }]) };
  } });
  expect(peak).toBe(2);
  expect(calls).toHaveLength(2);
  expect(calls.every(([file, argv]) => file === 'gh' && argv.includes('--paginate') && argv.at(-1).includes(head.sha))).toBe(true);
  expect(checks.rowsComplete).toBe(true);
  expect(checks.rowsHead).toBe(head.sha);
});

it('cascade missing status pages never turn a green check-run into complete evidence', async () => {
  const checks = await readFreshGateChecks({ repo, headSha: head.sha, concurrency: 1,
    exec: async (_file, argv) => ({ stdout: JSON.stringify(argv.at(-1).includes('/check-runs?')
      ? [{ total_count: 1, check_runs: [{ id: 1, name: 'test', status: 'completed', conclusion: 'success' }] }]
      : []) }) });
  expect(checks.rowsComplete).toBe(false);
  expect(reviewCiGate({ headSha: head.sha, requiredChecks: ['test'], checks,
    rowsComplete: checks.rowsComplete, rowsHead: checks.rowsHead }).allowed).toBe(false);
  await expect(readFreshGateChecks({ repo, headSha: head.sha,
    exec: async () => { throw Error('unreadable GitHub'); } })).rejects.toThrow('unreadable GitHub');
});

it('missing status pages skip real classification and cascade revalidation despite a green check-run', async () => {
  const target = rows[16];
  const complete = await productionDecision(new Map([[repo, [target]]]), repo, target.number, () => target);
  expect(complete.ready).toEqual([target.number]);
  expect(complete.enqueue).toEqual([target.number]);
  const checks = await readFreshGateChecks({ repo, headSha: target.headRefOid,
    exec: async (_file, argv) => ({ stdout: JSON.stringify(argv.at(-1).includes('/check-runs?')
      ? [{ total_count: 1, check_runs: [{ id: 1, name: 'test', status: 'completed', conclusion: 'success' }] }]
      : []) }) });
  expect(checks.rowsComplete).toBe(false);
  const incomplete = { ...target, statusCheckRollup: checks, rowsComplete: checks.rowsComplete, rowsHead: checks.rowsHead };
  const classified = await productionDecision(new Map([[repo, [incomplete]]]), repo, target.number, () => incomplete);
  expect(classified.ready).toEqual([]);
  expect(classified.enqueue).toEqual([]);
  expect(classified.skipped).toEqual([[target.number, expect.stringContaining('check evidence incomplete')]]);
  const revalidated = await productionDecision(new Map([[repo, [target]]]), repo, target.number, () => incomplete);
  expect(revalidated.ready).toEqual([target.number]);
  expect(revalidated.enqueue).toEqual([]);
  expect(revalidated.refused).toEqual([[target.number, expect.stringContaining('check evidence incomplete')]]);
});

it('a main move while waiting for the pass lock is rebound before any snapshot is published', async () => {
  let sha = head.sha;
  const f = pass({ readMain: async () => ({ ...head, sha }),
    lock: async fn => { sha = 'b'.repeat(40); return { ok: true, value: await fn(() => true) }; } });
  try {
    await readFastDrainPassInventory(f.options);
    expect(JSON.parse(readFileSync(f.options.path, 'utf8')).heads[repo].sha).toBe(sha);
  } finally { f.close(); }
});

it('main-SHA and minimal inventory reads fan out within gateReads across context repos', async () => {
  let active = 0, peak = 0;
  const bounded = async value => { active++; peak = Math.max(peak, active); await setImmediate(); active--; return value; };
  const repos = [repo, 'fixture/two', 'fixture/three'];
  const f = pass({ repos, concurrency: 2, readSnapshot: () => rows,
    readMain: () => bounded(head), listLean: () => bounded(inventory(rows)) });
  try {
    const result = await readFastDrainPassInventory(f.options);
    expect(peak).toBe(2);
    expect(result.inventories.size).toBe(3);
  } finally { f.close(); }
});

it('a newly opened blocker prevents enqueue during valid pass reuse with unchanged main and TTL', async () => {
  const target = rows[0], blocker = rows[1];
  let live = [target], snapshotReads = 0, membershipReads = 0;
  const fullReads = [];
  const f = pass({ readSnapshot: () => { snapshotReads++; return [target]; },
    listLean: async () => { membershipReads++; return inventory(live); } });
  const context = () => readFastDrainContext({ repos: [repo], targetRepo: repo, onlyPr: target.number,
    readInventory: () => readFastDrainPassInventory(f.options), failClosed: true,
    readFull: async (_repo, number) => { fullReads.push(number); return live.find(p => p.number === number); },
    readManifest: async (_repo, p) => p.manifest });
  try {
    expect((await productionDecision(await context(), repo, target.number, () => target)).enqueue).toEqual([7]);
    // The same main SHA and clock keep the pass valid; opening this PR does not move main.
    live = [target, blocker];
    const decision = await productionDecision(await context(), repo, target.number, () => target);
    expect(decision.enqueue).toEqual([]);
    expect(decision.deferred.map(([num, waitOn]) => [num, waitOn])).toEqual([[7, [108]]]);
    expect(membershipReads).toBe(2);
    expect(snapshotReads).toBe(3);
    expect(fullReads).toEqual([7, 7, 8]);
  } finally { f.close(); }
});

it('valid pass reuse fails closed when live membership revalidation is unreadable or incomplete', async () => {
  const f = pass();
  try {
    await readFastDrainPassInventory(f.options);
    for (const listLean of [
      async () => { throw Error('membership unreadable'); },
      async () => ({ ...inventory(rows), totalCount: rows.length + 1 }),
    ]) {
      await expect(readFastDrainContext({ repos: [repo], targetRepo: repo, onlyPr: 7,
        readInventory: () => readFastDrainPassInventory({ ...f.options, listLean }), failClosed: true,
        readFull: async (_repo, number) => rows.find(p => p.number === number), readManifest: async (_repo, p) => p.manifest,
      })).rejects.toThrow(/incomplete pass context.*retry next pass/);
    }
  } finally { f.close(); }
});

for (const conclusion of ['FAILURE', 'SUCCESS']) {
  it(`scope=full reconciles an unrelated same-head PR from live ${conclusion} checks and labels`, () => {
    const result = runFastDrainContextCli({ catchUp: true, scope: 'full', rowCount: 18,
      livePatches: { 8: { mergeable: 'UNKNOWN',
        labels: [{ name: 'ready-to-merge' }, { name: 'review:accepted' }, ...(conclusion === 'SUCCESS' ? [{ name: 'ci:failed' }] : [])],
        statusCheckRollup: [{ __typename: 'CheckRun', name: 'test', status: 'COMPLETED', conclusion }] } } });
    expect(result.status, result.stderr).toBe(0);
    expect(result.fullListings + result.heavyListings).toBe(0);
    expect(result.calls.some(a => a[0] === 'pr' && a[1] === 'view' && a[2] === '8'
      && a[a.indexOf('--json') + 1].includes('statusCheckRollup'))).toBe(true);
    expect(JSON.parse(result.stdout).reconciledLabels).toContain(8);
  });
}

it('production couple health holds an impl when its same-head carrier gained a live review hold', async () => {
  const implRepo = 'fixture/frontierui';
  const impl = { ...rows[16], manifest: null };
  const carrier = { ...rows[15], manifest: { item: 122, blockedBy: [], stackParents: [],
    repos: [{ repo: 'we', ref: rows[15].headRefName }, { repo: 'fui', ref: impl.headRefName }] } };
  const liveCarrier = { ...carrier, labels: [{ name: 'review:changes' }] };
  const byRepo = new Map([[repo, [liveCarrier]], [implRepo, [impl]]]);
  const context = await readFastDrainContext({ repos: [...byRepo.keys()], targetRepo: implRepo, onlyPr: impl.number,
    readSnapshot: r => r === repo ? [carrier] : [impl], listLean: async r => inventory(byRepo.get(r)), failClosed: true,
    readFull: async (r, n) => byRepo.get(r).find(p => p.number === n), readManifest: async (_r, p) => p.manifest });
  const fresh = () => impl;
  const before = await productionDecision(byRepo, implRepo, impl.number, fresh);
  const after = await productionDecision(context, implRepo, impl.number, fresh);
  expect(after).toEqual(before);
  expect(after.health[0][1].held).toBe(true);
  expect(after.deferred).toHaveLength(1);
  expect(after.enqueue).toEqual([]);
  // A positive control makes the live carrier refresh load-bearing.
  const stale = await productionDecision(new Map([[repo, [carrier]], [implRepo, [impl]]]), implRepo, impl.number, fresh);
  expect(stale.enqueue).toEqual([impl.number]);
});

it('production context reduction refuses absent-carrier proof after a degraded read', async () => {
  const implRepo = 'fixture/frontierui', impl = { ...rows[16], manifest: null };
  const byRepo = new Map([[repo, []], [implRepo, [impl]]]);
  expect((await productionDecision(byRepo, implRepo, impl.number, () => impl)).enqueue).toEqual([impl.number]);
  const incomplete = await productionDecision(byRepo, implRepo, impl.number, () => impl, { degraded: true });
  expect(incomplete.complete).toBe(false);
  expect(incomplete.enqueue).toEqual([]);
  expect(incomplete.deferred).toHaveLength(1);
});

it('production overlap planning refreshes a related same-head red check before choosing enqueue order', async () => {
  const green = rows[16];
  const target = { ...green, number: 100, files: [{ path: 'src/shared.mjs', additions: 1, deletions: 0 }] };
  const partner = { ...rows[15], files: [{ path: 'src/shared.mjs', additions: 100, deletions: 0 }] };
  const redPartner = { ...partner, statusCheckRollup: [{ name: 'test', status: 'COMPLETED', conclusion: 'FAILURE' }] };
  const live = [target, redPartner];
  const context = await readFastDrainContext({ repos: [repo], targetRepo: repo, onlyPr: target.number,
    readSnapshot: () => [target, partner], listLean: async () => inventory(live), failClosed: true,
    readFull: async (_r, n) => live.find(p => p.number === n), readManifest: async (_r, p) => p.manifest });
  const after = await productionDecision(context, repo, target.number, () => target);
  expect(after).toEqual(await productionDecision(new Map([[repo, live]]), repo, target.number, () => target));
  expect(after.enqueue).toEqual([target.number]);
  const stale = await productionDecision(new Map([[repo, [target, partner]]]), repo, target.number, () => target);
  expect(stale.waits).toHaveLength(1);
  expect(stale.enqueue).toEqual([]);
});

for (const change of ['head', 'CI', 'review hold']) {
  it(`production enqueue revalidation refuses a target whose ${change} changed after planning`, async () => {
    const target = rows[16];
    const context = await readFastDrainContext({ repos: [repo], targetRepo: repo, onlyPr: target.number,
      readSnapshot: () => [target], listLean: async () => inventory([target]), failClosed: true,
      readFull: async () => target, readManifest: async (_r, p) => p.manifest });
    const fresh = { ...target, ...(change === 'head' ? { headRefOid: 'f'.repeat(40) } : change === 'CI'
      ? { statusCheckRollup: [{ name: 'test', status: 'COMPLETED', conclusion: 'FAILURE' }] }
      : { labels: [{ name: 'ready-to-merge' }, { name: 'review:changes' }] }) };
    const result = await productionDecision(context, repo, target.number, () => fresh);
    expect(result.ready).toEqual([target.number]);
    expect(result.enqueue).toEqual([]);
    expect(result.refused).toHaveLength(1);
  });
}

for (const phase of ['cold', 'direct hit', 'locked hit']) {
  for (const invalid of ['expired', 'dirty']) {
    it(`source refresh during ${phase} membership replaces ${invalid} pass rows with fresh cache-only evidence`, async () => {
      const f = pass();
      let now = 20_000, refreshes = 0;
      const env = { WE_PR_SNAPSHOT_DIR: dirname(f.options.path), WE_PR_SNAPSHOT: '1', WE_PR_SNAPSHOT_TTL_MS: '75000' };
      const sourcePath = snapshotPath(env.WE_PR_SNAPSHOT_DIR, repo);
      const publish = (prs, fetchedAtMs) => writeFileSync(sourcePath, JSON.stringify({ v: PR_SNAPSHOT_VERSION,
        repo, prs, fields: SNAPSHOT_FIELDS, fetchedAtMs }));
      publish(rows, 0);
      f.options.readSnapshot = r => readSharedOpenPrs({ repo: r, fields: SNAPSHOT_FIELDS, env, now: () => now,
        cacheOnly: true, exec: () => { refreshes++; throw Error('must not refresh'); } });
      const replacement = rows.map(p => ({ ...p, labels: [{ name: 'review:changes' }],
        statusCheckRollup: [{ name: 'test', status: 'COMPLETED', conclusion: 'FAILURE' }] }));
      try {
        if (phase !== 'cold') await readFastDrainPassInventory(f.options);
        let reads = 0;
        const result = await readFastDrainPassInventory({ ...f.options,
          read: path => { if (phase === 'locked hit' && ++reads === 1) throw Error('force locked hit'); return JSON.parse(readFileSync(path, 'utf8')); },
          listLean: async () => {
            await setImmediate();
            if (invalid === 'expired') now = 75_000;
            else markPrSnapshotDirty({ repo, env, nowMs: now });
            expect(f.options.readSnapshot(repo)).toBeNull(); // The old source no longer passes cacheOnly validation.
            publish(replacement, ++now);
            return inventory(rows); // Identical head/updatedAt cannot make the pass's old checks reusable.
          },
        });
        const freshRows = f.options.readSnapshot(repo);
        expect(freshRows).not.toBeNull();
        expect(result.snapshots.get(repo)).toEqual(freshRows);
        expect(result.snapshots.get(repo)[0].statusCheckRollup[0].conclusion).toBe('FAILURE');
        if (phase === 'cold') expect(JSON.parse(readFileSync(f.options.path, 'utf8')).rows).toEqual(freshRows);
        expect(refreshes).toBe(0);
      } finally { f.close(); }
    });
  }

  it(`main moving during ${phase} membership discards the snapshot and falls back to live listing`, async () => {
    const sibling = 'fixture/sibling';
    let siblingHead = head;
    const f = pass({ repos: [repo, sibling], readSnapshot: () => rows,
      readMain: async r => r === sibling ? siblingHead : head });
    try {
      if (phase !== 'cold') await readFastDrainPassInventory(f.options);
      const before = phase === 'cold' ? null : readFileSync(f.options.path, 'utf8');
      let reads = 0, writes = 0, membershipFinished = false;
      const logs = [];
      const result = await readFastDrainContext({ repos: f.options.repos, targetRepo: repo, onlyPr: 7,
        readInventory: () => readFastDrainPassInventory({ ...f.options,
          read: path => { if (phase === 'locked hit' && ++reads === 1) throw Error('force locked hit'); return JSON.parse(readFileSync(path, 'utf8')); },
          write: () => { writes++; },
          listLean: async () => {
            await setImmediate();
            siblingHead = { ...head, sha: 'b'.repeat(40) };
            membershipFinished = true;
            return inventory(rows);
          },
        }),
        readFull: async (_repo, number) => rows.find(p => p.number === number),
        readManifest: async (_repo, p) => p.manifest,
        log: line => logs.push(line),
      });
      expect(membershipFinished).toBe(true);
      expect(result).toBeNull(); // The caller selects its slow live-listing path on null.
      expect(logs).toEqual([expect.stringContaining('context fell back to full listing (pass main changed while reading')]);
      expect(writes).toBe(0);
      if (phase === 'cold') expect(existsSync(f.options.path)).toBe(false);
      else expect(readFileSync(f.options.path, 'utf8')).toBe(before);
    } finally { f.close(); }
  });

  for (const invalid of ['expired', 'dirty']) {
    it(`source snapshot becoming ${invalid} during ${phase} membership reads defers without publication`, async () => {
      const f = pass();
      let now = 20_000;
      const env = { WE_PR_SNAPSHOT_DIR: dirname(f.options.path), WE_PR_SNAPSHOT: '1', WE_PR_SNAPSHOT_TTL_MS: '75000' };
      writeFileSync(snapshotPath(env.WE_PR_SNAPSHOT_DIR, repo), JSON.stringify({ v: PR_SNAPSHOT_VERSION,
        repo, prs: rows, fields: SNAPSHOT_FIELDS, fetchedAtMs: 0 }));
      f.options.readSnapshot = r => readSharedOpenPrs({ repo: r, fields: SNAPSHOT_FIELDS, env, now: () => now, cacheOnly: true,
        exec: () => { throw Error('cache-only source must never refresh'); } });
      try {
        if (phase !== 'cold') await readFastDrainPassInventory(f.options);
        let reads = 0, writes = 0;
        await expect(readFastDrainPassInventory({ ...f.options,
          read: path => { if (phase === 'locked hit' && ++reads === 1) throw Error('force locked hit'); return JSON.parse(readFileSync(path, 'utf8')); },
          write: () => { writes++; },
          listLean: async () => {
            if (invalid === 'expired') now = 75_000;
            else markPrSnapshotDirty({ repo, env, nowMs: now });
            return inventory(rows);
          },
        })).rejects.toThrow('snapshot unavailable/disabled/stale/dirty');
        expect(writes).toBe(0);
      } finally { f.close(); }
    });
  }
}

for (const number of [7, 8]) {
  it(`full scope resolves capped live checks for ${number === 7 ? 'the target gate' : 'unrelated lifecycle reconciliation'}`, () => {
    const sha = number.toString(16).padStart(40, '0');
    const result = runFastDrainContextCli({ catchUp: true, scope: 'full', rowCount: 18,
      livePatches: { [number]: {
        statusCheckRollup: Array.from({ length: 100 }, (_, i) => ({ __typename: 'CheckRun', name: i ? `check-${i}` : 'test',
          status: 'COMPLETED', conclusion: 'SUCCESS' })),
        liveCheckRuns: [{ id: 12345, name: 'test', status: 'completed', conclusion: 'failure', head_sha: sha }],
      } } });
    expect(result.status, result.stderr).toBe(0);
    expect(result.calls.some(a => a[0] === 'api' && a[1]?.includes(`${sha}/check-runs?`)
      && a.includes('--paginate') && a.includes('--slurp'))).toBe(true);
    const decision = JSON.parse(result.stdout);
    expect(decision.reconciledLabels).toContain(number);
    if (number === 7) {
      expect(decision.toMerge).toEqual([]);
      expect(decision.skipped.some(p => p.num === 7 && /required check/.test(p.reason))).toBe(true);
    }
  });
}

describe('stale cache-only snapshot on the first catch-up child (drain-fastdrain-crash)', () => {
  it('builds the round by refreshing a stale source snapshot once, then serves the rest from the round', async () => {
    const f = pass();
    let refreshes = 0, stored = null;
    const options = { ...f.options, readSnapshot: () => stored,
      refreshSnapshot: () => { refreshes++; stored = rows; return stored; } };
    try {
      const first = await readFastDrainPassInventory(options);
      expect(first.snapshots.get(repo)).toEqual(rows);
      const built = refreshes;
      expect(built).toBeGreaterThan(0);
      // T2: invalidate the stored source again; reuse must refresh exactly once.
      stored = null;
      await expect(readFastDrainPassInventory(options)).resolves.toBeTruthy();
      expect(refreshes).toBe(built + 1);
    } finally { f.close(); }
  });

  it('a refresh slower than the pass TTL still builds a round (bound starts after it); membership read after the bound still fails closed', async () => {
    const f = pass();
    let t = 1000, stored = null;
    const slow = { ...f.options, now: () => t, readSnapshot: () => stored, refreshSnapshot: () => { if (t === 1000) t += 90_000; stored = rows; return stored; } };
    try {
      await expect(readFastDrainPassInventory(slow)).resolves.toBeTruthy();
      const late = pass();
      let u = 1000, lateStored = null;
      await expect(readFastDrainPassInventory({ ...late.options, now: () => u, readSnapshot: () => lateStored, refreshSnapshot: () => { lateStored = rows; return lateStored; },
        listLean: async () => { u += 90_000; return inventory(rows); } })).rejects.toThrow('expired while reading');
      late.close();
    } finally { f.close(); }
  });

  it('finding 1: after a refresh the source of every repo is re-read, so the published rows are the newest, not held ones', async () => {
    const f = pass();
    let n = 0, stored = null;
    const newest = rows.map(p => ({ ...p, body: 'newest source' }));
    try {
      const result = await readFastDrainPassInventory({ ...f.options, readSnapshot: () => n < 3 ? null : stored,
        refreshSnapshot: () => { stored = ++n >= 3 ? newest : rows; return stored; } });
      expect(result.snapshots.get(repo)).toEqual(newest);
      expect(JSON.parse(readFileSync(f.options.path, 'utf8')).rows).toEqual(newest);
    } finally { f.close(); }
  });

  it('finding 2: writtenAt is the oldest evidence time and a refresh never renews it', async () => {
    const f = pass();
    let t = 5000, n = 0, stored = null;
    try {
      await readFastDrainPassInventory({ ...f.options, now: () => t, readSnapshot: () => n < 3 ? null : stored,
        refreshSnapshot: () => { n++; t += 10_000; stored = rows; return stored; } });
      // The clock starts once, before main and membership are read; later refreshes advance time but not writtenAt.
      expect(JSON.parse(readFileSync(f.options.path, 'utf8')).writtenAt).toBe(15_000);
    } finally { f.close(); }
  });

  it('finding 4: main moving during a source refresh is rejected as incomplete context, never rebased', async () => {
    const f = pass();
    let calls = 0, moved = false, stored = null;
    try {
      await expect(readFastDrainPassInventory({ ...f.options, readSnapshot: () => calls < 3 ? null : stored,
        refreshSnapshot: () => { if (++calls >= 3) moved = true; stored = rows; return stored; },
        readMain: async () => (moved ? { ...head, sha: 'd'.repeat(40) } : head) })).rejects.toThrow('main changed');
      expect(existsSync(f.options.path)).toBe(false);
    } finally { f.close(); }
  });

  it('finding 3: a target read that outlived the bound while the inventory built is read again', async () => {
    let t = 1000, targetReads = 0;
    const context = await readFastDrainContext({ repos: [repo], targetRepo: repo, onlyPr: 7, failClosed: true, now: () => t, targetMaxAgeMs: 60_000,
      readInventory: async () => { await setImmediate(); t += 90_000; return { snapshots: new Map([[repo, rows]]) }; },
      readSnapshot: () => rows, listLean: async () => inventory(rows),
      readFull: async (_repo, n) => { if (n === 7) targetReads++; return rows.find(p => p.number === n); },
      readManifest: async (_repo, p) => p.manifest });
    expect(context.get(repo)).toBeTruthy();
    expect(targetReads).toBe(2);
  });

  it('a main move or an expiry while reading membership after a refresh is rejected, not published', async () => {
    for (const mode of ['main-moved', 'expired']) {
      const f = pass();
      let t = 1000, moved = false;
      const options = { ...f.options, now: () => t, readSnapshot: () => null, refreshSnapshot: () => rows,
        listLean: async () => { if (mode === 'expired') t += 90_000; else moved = true; return inventory(rows); },
        readMain: async () => (moved ? { ...head, sha: 'c'.repeat(40) } : head) };
      try {
        await expect(readFastDrainPassInventory(options)).rejects.toThrow(mode === 'expired' ? 'expired while reading' : 'main changed');
        expect(existsSync(f.options.path)).toBe(false);
      } finally { f.close(); }
    }
  });

  for (const bad of ['null', 'throws', 'not-array']) {
    it(`stays fail-closed and publishes no round when the refresh is ${bad}`, async () => {
      const f = pass();
      const refreshSnapshot = () => { if (bad === 'throws') throw new Error('pr list unreadable'); return bad === 'null' ? null : {}; };
      try {
        await expect(readFastDrainPassInventory({ ...f.options, readSnapshot: () => null, refreshSnapshot })).rejects.toThrow(/snapshot unavailable|pr list unreadable/);
        expect(existsSync(f.options.path)).toBe(false);
      } finally { f.close(); }
    });
  }

  it('with no refreshSnapshot the reader refuses as before (classified incomplete-context)', async () => {
    const f = pass();
    let refreshCalls = 0;
    try {
      // The library without a refresh callback still refuses a stale source.
      await expect(readFastDrainPassInventory({ ...f.options, readSnapshot: () => null })).rejects.toThrow('snapshot unavailable/disabled/stale/dirty — retry next pass');
      expect(existsSync(f.options.path)).toBe(false);
      await expect(readFastDrainContext({ repos: [repo], targetRepo: repo, onlyPr: 7, failClosed: true,
        readInventory: () => readFastDrainPassInventory({ ...f.options, readSnapshot: () => null }),
        readSnapshot: () => null, listLean: async () => inventory(rows), readFull: async (_r, n) => { refreshCalls++; return rows.find(p => p.number === n); },
        readManifest: async (_r, p) => p.manifest })).rejects.toThrow(/incomplete pass context \(snapshot unavailable\/disabled\/stale\/dirty/);
      expect(classifyChildFailure('merge-ai-prs ✗ Error: fast-drain: incomplete pass context (snapshot unavailable/disabled/stale/dirty — retry next pass) — retry next pass'))
        .toBe('incomplete-context');
      // The library default target-age bound remains unlimited; catch-up injects its own bound.
      let t = 0, reads = 0;
      await readFastDrainContext({ repos: [repo], targetRepo: repo, onlyPr: 7, failClosed: true, now: () => t,
        readInventory: async () => { await setImmediate(); t += 90_000; return { snapshots: new Map([[repo, rows]]) }; },
        readSnapshot: () => rows, listLean: async () => inventory(rows),
        readFull: async (_r, n) => { if (n === 7) reads++; return rows.find(p => p.number === n); }, readManifest: async (_r, p) => p.manifest });
      expect(reads).toBe(1);
    } finally { f.close(); }
  });

  it('selfRefresh OFF: a source invalidated during the final main-head read is still caught (main order)', async () => {
    const f = pass();
    let mains = 0;
    try {
      await expect(readFastDrainPassInventory({ ...f.options,
        readMain: async () => { mains++; return head; },
        readSnapshot: () => (mains >= 3 ? null : rows) })).rejects.toThrow('snapshot unavailable/disabled/stale/dirty');
      expect(existsSync(f.options.path)).toBe(false);
    } finally { f.close(); }
  });

  it('classifies the incomplete pass context failure instead of "unknown"', () => {
    expect(classifyChildFailure('merge-ai-prs Error: fast-drain: incomplete pass context (snapshot unavailable/disabled/stale/dirty) — retry next pass'))
      .toBe('incomplete-context');
    expect(classifyChildFailure('something else entirely')).toBe('unknown');
  });
});
