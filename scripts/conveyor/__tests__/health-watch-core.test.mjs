/**
 * @file scripts/conveyor/__tests__/health-watch-core.test.mjs
 * @description #4077 (health daemon slice 1) — drives the PURE CORE (health-watch-core.mjs) through each seed
 *   smell's breach → open → clean → close sequence via {@link runHealthTick}, plus {@link stepEpisodes} directly
 *   for the episode-model mechanics (pending, flap cap, tracked silence, reminder) and the rendering helpers.
 *   Never asserts a whole tick/memory object with toEqual — only the fields each behavior actually turns on.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import {
  MINUTE, HOUR, DEFAULT_HEALTH_CONFIG, BLOCKING_REFUSALS, parseDaemonLog, tickIsUnproductive, foldDaemonMemory,
  emptyHealthState, stepEpisodes, planActions, scrubText, fmtAge, renderEpisodeReport, renderHealthSection,
  runHealthTick, scrubDeep, fenceFor, renderInvestigationSection,
  foldOperatorHolds, parseOperatorHoldRecords, operatorHoldView, OPERATOR_HOLD_KINDS,
} from '../health-watch-core.mjs';
import daemonSilent from '../health-smells/daemon-silent.mjs';
import daemonOwedNoDispatch from '../health-smells/daemon-owed-no-dispatch.mjs';
import cloneStale from '../health-smells/clone-stale.mjs';
import draftNotPromoted from '../health-smells/draft-not-promoted.mjs';
import repeatedPrAttempts from '../health-smells/repeated-pr-attempts.mjs';
import redPrUnattended from '../health-smells/red-pr-unattended.mjs';
import badCredentials from '../health-smells/bad-credentials.mjs';
import laneStarvation from '../health-smells/lane-starvation.mjs';
import healthTickOverrun from '../health-smells/health-tick-overrun.mjs';
import heavyQueueWait from '../health-smells/heavy-queue-wait.mjs';
import claudeAuthExpired from '../health-smells/claude-auth-expired.mjs';
import dispatchTrustRefused from '../health-smells/dispatch-trust-refused.mjs';
import loggedSmell from '../health-smells/logged-smell-persisting.mjs';
import { validateSmellShape } from '../health-smells-shape.mjs';
import operatorHoldSmell from '../health-smells/operator-hold-aged.mjs';

const sample = (name, text, over = {}) => ({ name, mtimeMs: 0, sizeBytes: text.length, text, bootstrap: false, defaultIntervalMs: 120_000, ...over });

// ── 1. parseDaemonLog / tickIsUnproductive ──────────────────────────────────────────────────────────────────

describe('parseDaemonLog — fix-dispatch style block', () => {
  const text = [
    'reconcile-fix-dispatch-daemon: tick (a, b) — dispatched 0, refused 3',
    'reconcile-fix-dispatch-daemon: refused dispatch-failed web-everything/web-everything PR #2653 — dispatch-lane: no value for the brief placeholder {{SCOPE}} — refusing to fill it with nothing',
    'reconcile-fix-dispatch-daemon: reconcile-refused nothing-owed web-everything/web-everything PR #2658 — phase `open` — nothing new to do',
    'reconcile-fix-dispatch-daemon: frontier-ui/frontierui tick failed (non-fatal, other repos unaffected): review-dispatch: the dispatching checkout is 4 commit(s) behind origin/main — refusing to dispatch',
    'reconcile-fix-dispatch-daemon: refused no-lane web-everything/web-everything PR #2661 — no free lane in the pool',
  ].join('\n');

  it('folds the summary + every detail line into ONE tick block', () => {
    const parsed = parseDaemonLog(text);
    expect(parsed.ticks.length).toBe(1);
    const t = parsed.ticks[0];
    expect(t.dispatched).toBe(0);
    expect(t.refused).toBe(3);
    expect(t.wholeFailed).toBe(false);
  });

  it('classifies blocking vs benign refusals correctly', () => {
    const t = parseDaemonLog(text).ticks[0];
    // blocking: dispatch-failed refusal, the stale-checkout repo-tick-failure, the no-lane refusal
    expect(t.blocking.some((b) => /dispatch-failed/.test(b))).toBe(true);
    expect(t.blocking.some((b) => /stale-checkout/.test(b))).toBe(true);
    expect(t.blocking.some((b) => /refused no-lane/.test(b))).toBe(true);
    expect(t.blocking.length).toBe(3);
    // benign: nothing-owed is a correct no-op, never blocking
    expect(t.benign.some((b) => /nothing-owed/.test(b))).toBe(true);
    expect(t.blocking.some((b) => /nothing-owed/.test(b))).toBe(false);
  });

  it('records the no-lane refusal subject and the placeholder text verbatim (for the recommend() regex)', () => {
    const t = parseDaemonLog(text).ticks[0];
    expect(t.noLane).toEqual([{ repo: 'web-everything/web-everything' }]);
    expect(t.blocking.find((b) => /dispatch-failed/.test(b))).toContain('{{SCOPE}}');
  });

  it('BLOCKING_REFUSALS names exactly the "wanted to act and could not" kinds', () => {
    expect([...BLOCKING_REFUSALS].sort()).toEqual(['dispatch-failed', 'lane-failed', 'no-lane', 'spawn-failed', 'stale-checkout']);
    expect(BLOCKING_REFUSALS.has('nothing-owed')).toBe(false);
  });

  it('tickIsUnproductive: dispatched 0 with any blocking reason is unproductive', () => {
    expect(tickIsUnproductive(parseDaemonLog(text).ticks[0])).toBe(true);
  });
});

describe('parseDaemonLog — review-daemon style block', () => {
  const text = [
    'review-daemon: tick (x) — 2 owed, dispatched 0, failed 2',
    "review-daemon: tick failed (non-fatal): Cannot read properties of undefined (reading 'map')",
    'review-daemon: started on Mac:1, tick every 120000ms.',
  ].join('\n');

  it('a "failed N" summary line is unproductive on its own (blocking: dispatch failed)', () => {
    const parsed = parseDaemonLog(text);
    expect(parsed.ticks.length).toBe(2);
    const [t1, t2] = parsed.ticks;
    expect(t1.owed).toBe(2);
    expect(t1.dispatched).toBe(0);
    expect(t1.failed).toBe(2);
    expect(t1.blocking).toContain('dispatch failed');
    expect(tickIsUnproductive(t1)).toBe(true);
  });

  it('a thrown tick becomes its OWN wholeFailed tick, also unproductive', () => {
    const t2 = parseDaemonLog(text).ticks[1];
    expect(t2.wholeFailed).toBe(true);
    expect(t2.blocking[0]).toMatch(/^tick failed: Cannot read properties of undefined/);
    expect(tickIsUnproductive(t2)).toBe(true);
  });

  it('a "started on …, tick every Nms" line sets the interval and counts a restart', () => {
    const parsed = parseDaemonLog(text);
    expect(parsed.intervalMs).toBe(120_000);
    expect(parsed.restarts).toBe(1);
  });

  it('an idle tick (nothing owed, nothing blocking) is productive, never unproductive', () => {
    expect(tickIsUnproductive(parseDaemonLog('review-daemon: tick (y) — nothing owed, dispatched 0').ticks[0])).toBe(false);
  });
});

describe('foldDaemonMemory', () => {
  it('bootstrap spreads a single-tick sample\'s time from mtime; a second, incremental sample stamps `now`', () => {
    const boot = foldDaemonMemory(undefined, { name: 'd', mtimeMs: 1000, sizeBytes: 10, text: 'd: tick (1) — dispatched 1', bootstrap: true, defaultIntervalMs: 120_000 }, 1000);
    expect(boot.lastTickAt).toBe(1000);
    expect(boot.lastTickEstimated).toBe(true);
    const next = foldDaemonMemory(boot, { name: 'd', mtimeMs: 5000, sizeBytes: 20, text: 'd: tick (2) — dispatched 1', bootstrap: false, defaultIntervalMs: 120_000 }, 5000);
    expect(next.lastTickAt).toBe(5000);
    expect(next.lastTickEstimated).toBe(false);
    expect(next.ticksSeen).toBe(2);
  });

  it('tracks an unproductive streak across samples and resets it the moment a tick dispatches something', () => {
    let mem = foldDaemonMemory(undefined, sample('d', 'd: tick (1) — dispatched 0, refused 1\nd: refused no-lane web-everything/web-everything PR #1 — no free lane', { mtimeMs: 0 }), 0);
    expect(mem.unproductiveSince).toBe(0);
    expect(mem.unproductiveTicks).toBe(1);
    mem = foldDaemonMemory(mem, sample('d', 'd: tick (2) — dispatched 1', { mtimeMs: 1000 }), 1000);
    expect(mem.unproductiveSince).toBeNull();
    expect(mem.unproductiveTicks).toBe(0);
  });
});

// ── 2. Per-smell breach → open → clean → close sequences ────────────────────────────────────────────────────

describe('smell: daemon-silent — alive lease, no tick for >10 min opens; ticks resume closes it', () => {
  const lease = (heartbeatAt) => ({ log: 'fix-dispatch-daemon', role: 'reconcile-fix-dispatch-daemon', pid: 4242, pidAlive: true, heartbeatAt });

  it('runs the whole sequence', () => {
    let state = emptyHealthState();
    // Tick 1 (t=0): establish a baseline tick — not yet silent.
    let r = runHealthTick(state, {
      daemonLogs: [sample('fix-dispatch-daemon', 'fix-dispatch-daemon: tick (1) — dispatched 1, refused 0', { mtimeMs: 0 })],
      leases: [lease(0)],
    }, [daemonSilent], 0);
    state = r.state;
    expect(r.transitions).toEqual([]);

    // Tick 2 (t=65min): no growth, no new tick — well past the 10-minute threshold and past the 60-minute
    // "observed gap" window (so the daemon's normal cadence doesn't get computed from a single old sample).
    const t2 = 65 * MINUTE;
    r = runHealthTick(state, {
      daemonLogs: [sample('fix-dispatch-daemon', '', { mtimeMs: 0, sizeBytes: 100 })],
      leases: [lease(t2)],
    }, [daemonSilent], t2);
    state = r.state;
    expect(r.transitions.some((t) => t.type === 'opened' && t.key === 'daemon-silent::fix-dispatch-daemon')).toBe(true);
    expect(state.episodes['daemon-silent::fix-dispatch-daemon'].status).toBe('open');

    // Tick 3 & 4: ticks resume — two clean samples (closeAfter=2) close it.
    const t3 = t2 + MINUTE;
    r = runHealthTick(state, {
      daemonLogs: [sample('fix-dispatch-daemon', 'fix-dispatch-daemon: tick (2) — dispatched 1, refused 0', { mtimeMs: t3, sizeBytes: 150 })],
      leases: [lease(t3)],
    }, [daemonSilent], t3);
    state = r.state;
    expect(state.episodes['daemon-silent::fix-dispatch-daemon'].status).toBe('open'); // 1 clean sample, not closed yet

    const t4 = t3 + MINUTE;
    r = runHealthTick(state, {
      daemonLogs: [sample('fix-dispatch-daemon', 'fix-dispatch-daemon: tick (3) — dispatched 1, refused 0', { mtimeMs: t4, sizeBytes: 200 })],
      leases: [lease(t4)],
    }, [daemonSilent], t4);
    state = r.state;
    expect(r.transitions.some((t) => t.type === 'closed' && t.key === 'daemon-silent::fix-dispatch-daemon')).toBe(true);
    expect(state.episodes['daemon-silent::fix-dispatch-daemon']).toBeUndefined();
  });

  it('a dead pid breaches immediately regardless of timing', () => {
    const r = runHealthTick(emptyHealthState(), {
      daemonLogs: [sample('fix-dispatch-daemon', 'fix-dispatch-daemon: tick (1) — dispatched 1, refused 0', { mtimeMs: 0 })],
      leases: [{ log: 'fix-dispatch-daemon', role: 'x', pid: 99999999, pidAlive: false, heartbeatAt: 0 }],
    }, [daemonSilent], 0);
    expect(r.evaluations[0].results[0].breach).toBe(true);
  });
});

describe('smell: daemon-owed-no-dispatch', () => {
  it('streak rule: 30+ min of dispatched-0 + blocking refusal opens; a dispatched>0 tick cleans, 2 cleans close', () => {
    let state = emptyHealthState();
    const noLaneText = (n, pr) => `fix-dispatch-daemon: tick (${n}) — dispatched 0, refused 1\nfix-dispatch-daemon: refused no-lane web-everything/web-everything PR #${pr} — no free lane in the pool`;

    let r = runHealthTick(state, { daemonLogs: [sample('fix-dispatch-daemon', noLaneText(1, 4001), { mtimeMs: 0 })] }, [daemonOwedNoDispatch], 0);
    state = r.state;
    expect(r.transitions).toEqual([]); // dur=0, not yet 30 minutes

    const t2 = 31 * MINUTE;
    r = runHealthTick(state, { daemonLogs: [sample('fix-dispatch-daemon', noLaneText(2, 4002), { mtimeMs: t2 })] }, [daemonOwedNoDispatch], t2);
    state = r.state;
    expect(r.transitions.some((t) => t.type === 'opened' && t.key === 'daemon-owed-no-dispatch::fix-dispatch-daemon')).toBe(true);

    const t3 = t2 + MINUTE;
    r = runHealthTick(state, { daemonLogs: [sample('fix-dispatch-daemon', 'fix-dispatch-daemon: tick (3) — dispatched 1, refused 0', { mtimeMs: t3 })] }, [daemonOwedNoDispatch], t3);
    state = r.state;
    expect(state.episodes['daemon-owed-no-dispatch::fix-dispatch-daemon'].status).toBe('open');

    const t4 = t3 + MINUTE;
    r = runHealthTick(state, { daemonLogs: [sample('fix-dispatch-daemon', 'fix-dispatch-daemon: tick (4) — dispatched 1, refused 0', { mtimeMs: t4 })] }, [daemonOwedNoDispatch], t4);
    expect(r.transitions.some((t) => t.type === 'closed' && t.key === 'daemon-owed-no-dispatch::fix-dispatch-daemon')).toBe(true);
  });

  it('ratio rule: 3 of 5 recent ticks (>=60%) unproductive breaches even with no 30-minute streak', () => {
    const text = [
      'review-daemon: tick (1) — dispatched 0, refused 1',
      'review-daemon: refused no-lane web-everything/web-everything PR #3001 — no free lane',
      'review-daemon: tick (2) — dispatched 0, refused 1',
      'review-daemon: refused no-lane web-everything/web-everything PR #3002 — no free lane',
      'review-daemon: tick (3) — dispatched 0, refused 1',
      'review-daemon: refused no-lane web-everything/web-everything PR #3003 — no free lane',
      'review-daemon: tick (4) — dispatched 1, refused 0',
      'review-daemon: tick (5) — dispatched 1, refused 0',
    ].join('\n');
    let state = emptyHealthState();
    let r = runHealthTick(state, { daemonLogs: [sample('review-daemon', text, { mtimeMs: 0 })] }, [daemonOwedNoDispatch], 0);
    state = r.state;
    const res = r.evaluations[0].results.find((x) => x.subject === 'review-daemon');
    expect(res.breach).toBe(true);
    expect(res.measure.last30m.ticks).toBe(5);
    expect(res.measure.last30m.unproductive).toBe(3);
    expect(r.transitions.some((t) => t.type === 'opened' && t.key === 'daemon-owed-no-dispatch::review-daemon')).toBe(true);

    // Quiet down: two productive-only samples close it.
    const t2 = MINUTE;
    r = runHealthTick(state, { daemonLogs: [sample('review-daemon', 'review-daemon: tick (6) — dispatched 1, refused 0', { mtimeMs: t2 })] }, [daemonOwedNoDispatch], t2);
    state = r.state;
    const t3 = 2 * MINUTE;
    r = runHealthTick(state, { daemonLogs: [sample('review-daemon', 'review-daemon: tick (7) — dispatched 1, refused 0', { mtimeMs: t3 })] }, [daemonOwedNoDispatch], t3);
    expect(r.transitions.some((t) => t.type === 'closed' && t.key === 'daemon-owed-no-dispatch::review-daemon')).toBe(true);
  });
});

describe('smell: clone-stale', () => {
  it('a smoke-rejected alert opens; later adoption with no recent bad alert closes (2 clean samples)', () => {
    let state = emptyHealthState();
    let r = runHealthTick(state, {
      selfSync: [{ cloneKey: 'we-primary', alerts: [{ at: 0, kind: 'smoke-rejected', detail: { failed: 'gh-smoke' } }], rebuild: { adopted: null, rejected: null, quarantine: null, inProgress: null } }],
    }, [cloneStale], 0);
    state = r.state;
    expect(r.transitions.some((t) => t.type === 'opened' && t.key === 'clone-stale::clone:we-primary')).toBe(true);

    const t2 = 20 * MINUTE;
    r = runHealthTick(state, {
      selfSync: [{ cloneKey: 'we-primary', alerts: [{ at: 0, kind: 'smoke-rejected', detail: { failed: 'gh-smoke' } }], rebuild: { adopted: { at: t2 }, rejected: null, quarantine: null, inProgress: null } }],
    }, [cloneStale], t2);
    state = r.state;
    expect(state.episodes['clone-stale::clone:we-primary'].status).toBe('open');

    const t3 = t2 + MINUTE;
    r = runHealthTick(state, {
      selfSync: [{ cloneKey: 'we-primary', alerts: [{ at: 0, kind: 'smoke-rejected', detail: { failed: 'gh-smoke' } }], rebuild: { adopted: { at: t2 }, rejected: null, quarantine: null, inProgress: null } }],
    }, [cloneStale], t3);
    expect(r.transitions.some((t) => t.type === 'closed' && t.key === 'clone-stale::clone:we-primary')).toBe(true);
  });
});

describe('smell: bad-credentials', () => {
  it('3 "Bad credentials" lines in 15 min opens; quiet closes after 3 clean samples', () => {
    const text = ['review-daemon: gh api call failed: Bad credentials', 'review-daemon: gh api call failed: Bad credentials', 'review-daemon: gh api call failed: Bad credentials'].join('\n');
    let state = emptyHealthState();
    let r = runHealthTick(state, { daemonLogs: [sample('review-daemon', text, { mtimeMs: 0 })] }, [badCredentials], 0);
    state = r.state;
    expect(r.transitions.some((t) => t.type === 'opened' && t.key === 'bad-credentials::github-auth')).toBe(true);

    // Past the 15-minute window, with no new errors: 3 clean samples close it.
    let now = 16 * MINUTE;
    r = runHealthTick(state, { daemonLogs: [] }, [badCredentials], now);
    state = r.state;
    expect(state.episodes['bad-credentials::github-auth'].status).toBe('open');
    now += MINUTE;
    r = runHealthTick(state, { daemonLogs: [] }, [badCredentials], now);
    state = r.state;
    expect(state.episodes['bad-credentials::github-auth'].status).toBe('open');
    now += MINUTE;
    r = runHealthTick(state, { daemonLogs: [] }, [badCredentials], now);
    expect(r.transitions.some((t) => t.type === 'closed' && t.key === 'bad-credentials::github-auth')).toBe(true);
  });
});

// #4174 follow-up (live-caught 2026-09-27) — 17 real "Workspace not trusted" refusals in
// ~/workspace/wev-review-daemon/.conveyor/fix-dispatch-daemon.log, across fix-/ci-heal-/review dispatches.
describe('parseDaemonLog / foldDaemonMemory — trust refusals', () => {
  it('counts a "Workspace not trusted" refusal line, same as AUTH_ERROR counts a 401', () => {
    const text = 'Workspace not trusted. Run `claude` in /x/dispatch/abc once and accept the trust prompt, then retry.';
    expect(parseDaemonLog(text).trustRefusals).toBe(1);
  });

  it('folds into trustRefusalTimes, kept within the 2h window like authErrorTimes', () => {
    const mem = foldDaemonMemory(undefined, sample('fix-dispatch-daemon', 'Workspace not trusted. Run `claude` in /x once and accept the trust prompt, then retry.', { mtimeMs: 0 }), 0);
    expect(mem.trustRefusalTimes).toHaveLength(1);
  });

  // PR #2824 review — memory persisted by a daemon build that predates `trustRefusalTimes` must not crash the fold.
  it('folds a refusal into LEGACY memory that has no trustRefusalTimes field', () => {
    const legacy = foldDaemonMemory(undefined, sample('fix-dispatch-daemon', '', { mtimeMs: 0 }), 0);
    delete legacy.trustRefusalTimes;
    const mem = foldDaemonMemory(legacy, sample('fix-dispatch-daemon', 'Workspace not trusted. Run `claude` in /x once and accept the trust prompt, then retry.', { mtimeMs: 1, sizeBytes: 10 }), 1);
    expect(mem.trustRefusalTimes).toHaveLength(1);
  });

  it('counts the dispatch sink\'s normalized refusal line (lower-case "workspace not trusted")', () => {
    const line = 'reconcile-fix-dispatch-daemon: refused dispatch-failed web-everything/web-everything PR #2822 — claude could not be started (workspace not trusted for /x/dispatch/a) — no agent exists';
    expect(parseDaemonLog(line).trustRefusals).toBe(1);
  });
});

describe('smell: dispatch-trust-refused', () => {
  it('2 "Workspace not trusted" refusals in 60 min opens; quiet closes after 3 clean samples', () => {
    const text = [
      'reconcile-fix-dispatch-daemon: tick (web-everything/web-everything) — dispatched 0, refused 1',
      'Workspace not trusted. Run `claude` in /x/dispatch/a once and accept the trust prompt, then retry.',
      'reconcile-fix-dispatch-daemon: refused dispatch-failed web-everything/web-everything PR #2822 — claude could not be started (workspace not trusted for /x/dispatch/a) — no agent exists',
      'Workspace not trusted. Run `claude` in /x/dispatch/b once and accept the trust prompt, then retry.',
    ].join('\n');
    let state = emptyHealthState();
    let r = runHealthTick(state, { daemonLogs: [sample('fix-dispatch-daemon', text, { mtimeMs: 0 })] }, [dispatchTrustRefused], 0);
    state = r.state;
    expect(r.transitions.some((t) => t.type === 'opened' && t.key === 'dispatch-trust-refused::dispatch-trust')).toBe(true);

    // Past the 60-minute window, with no new refusals: 3 clean samples close it.
    let now = 61 * MINUTE;
    r = runHealthTick(state, { daemonLogs: [] }, [dispatchTrustRefused], now);
    state = r.state;
    expect(state.episodes['dispatch-trust-refused::dispatch-trust'].status).toBe('open');
    now += MINUTE;
    r = runHealthTick(state, { daemonLogs: [] }, [dispatchTrustRefused], now);
    state = r.state;
    expect(state.episodes['dispatch-trust-refused::dispatch-trust'].status).toBe('open');
    now += MINUTE;
    r = runHealthTick(state, { daemonLogs: [] }, [dispatchTrustRefused], now);
    expect(r.transitions.some((t) => t.type === 'closed' && t.key === 'dispatch-trust-refused::dispatch-trust')).toBe(true);
  });

  it('a single refusal (below minErrors=2) never opens', () => {
    const text = 'Workspace not trusted. Run `claude` in /x/dispatch/only-one once and accept the trust prompt, then retry.';
    const state = emptyHealthState();
    const r = runHealthTick(state, { daemonLogs: [sample('fix-dispatch-daemon', text, { mtimeMs: 0 })] }, [dispatchTrustRefused], 0);
    expect(r.transitions.some((t) => t.type === 'opened')).toBe(false);
  });

  it('opens on the sink\'s normalized refusal lines alone, with no raw CLI stderr logged (PR #2824 review)', () => {
    const text = ['a', 'b'].map((s) => `reconcile-fix-dispatch-daemon: refused dispatch-failed web-everything/web-everything PR #2822 — claude could not be started (workspace not trusted for /x/dispatch/${s}) — no agent exists`).join('\n');
    const r = runHealthTick(emptyHealthState(), { daemonLogs: [sample('fix-dispatch-daemon', text, { mtimeMs: 0 })] }, [dispatchTrustRefused], 0);
    expect(r.transitions.some((t) => t.type === 'opened' && t.key === 'dispatch-trust-refused::dispatch-trust')).toBe(true);
  });
});

// Live incident, night of 2026-09-25/26 ET — the operator's Claude login expired; every daemon-dispatched
// session hit the CLI's own auth failure and sat dead all night with nothing alerting the operator.
describe('smell: claude-auth-expired (live incident, night of 2026-09-25/26 ET)', () => {
  it('RED→GREEN: 2 auth-expired sessions in 30 min opens; a single one does not', () => {
    let state = emptyHealthState();
    let r = runHealthTick(state, { authExpired: [{ name: 'ci-heal-2711', startedAt: 0 }] }, [claudeAuthExpired], 0);
    expect(r.transitions.some((t) => t.type === 'opened' && t.key === 'claude-auth-expired::claude-auth')).toBe(false);

    state = r.state;
    r = runHealthTick(state, { authExpired: [
      { name: 'ci-heal-2711', startedAt: 0 }, { name: 'ci-heal-2712', startedAt: 5 * MINUTE },
    ] }, [claudeAuthExpired], 6 * MINUTE);
    expect(r.transitions.some((t) => t.type === 'opened' && t.key === 'claude-auth-expired::claude-auth')).toBe(true);
    const ep = r.state.episodes['claude-auth-expired::claude-auth'];
    expect(ep.summary).toMatch(/ci-heal-2711/);
    expect(ep.summary).toMatch(/ci-heal-2712/);
    expect(ep.recommendation).toMatch(/\/login/);
  });

  it('a session whose failure is OLDER than the 30-minute window no longer counts', () => {
    const state = emptyHealthState();
    const r = runHealthTick(state, { authExpired: [
      { name: 'ci-heal-2711', startedAt: 0 }, { name: 'ci-heal-2712', startedAt: 31 * MINUTE },
    ] }, [claudeAuthExpired], 31 * MINUTE);
    // Only ci-heal-2712 is within the 30-minute window — one session, below the minCount:2 threshold.
    expect(r.transitions.some((t) => t.type === 'opened')).toBe(false);
  });

  // `claude-auth-expired` was approved to notify by an earlier operator decision and the Sun 2026-09-27
  // `notify-list.mjs` addition (`health-smells-notify-list.mjs`) is additive — it never demotes a sign already
  // approved, so this stays a real, un-suppressed notify.
  it('THE URGENT NOTIFY EXCEPTION: opens with a `notify` action that is NEVER suppressed, even in shadow mode', () => {
    const state = emptyHealthState();
    const r = runHealthTick(state, { authExpired: [
      { name: 'ci-heal-2711', startedAt: 0 }, { name: 'ci-heal-2712', startedAt: 0 },
    ] }, [claudeAuthExpired], 0, { config: { mode: 'shadow' } });
    expect(r.transitions.some((t) => t.type === 'opened')).toBe(true);
    const notify = r.plan.find((p) => p.kind === 'notify' && p.key === 'claude-auth-expired::claude-auth');
    expect(notify).toBeDefined();
    expect(notify.suppressed).toBeNull();
  });

  it('closes after `closeAfter` (1) clean sample once the auth-expired count drops below minCount', () => {
    let state = emptyHealthState();
    let r = runHealthTick(state, { authExpired: [
      { name: 'ci-heal-2711', startedAt: 0 }, { name: 'ci-heal-2712', startedAt: 0 },
    ] }, [claudeAuthExpired], 0);
    state = r.state;
    expect(state.episodes['claude-auth-expired::claude-auth'].status).toBe('open');

    r = runHealthTick(state, { authExpired: [] }, [claudeAuthExpired], MINUTE);
    expect(r.transitions.some((t) => t.type === 'closed' && t.key === 'claude-auth-expired::claude-auth')).toBe(true);
  });

  it('a probe that did not sample this tick (no `authExpired` key) never moves the episode', () => {
    let state = emptyHealthState();
    let r = runHealthTick(state, { authExpired: [
      { name: 'ci-heal-2711', startedAt: 0 }, { name: 'ci-heal-2712', startedAt: 0 },
    ] }, [claudeAuthExpired], 0);
    state = r.state;
    r = runHealthTick(state, {}, [claudeAuthExpired], MINUTE); // no `authExpired` probe this tick
    expect(r.transitions).toEqual([]);
    expect(r.state.episodes['claude-auth-expired::claude-auth'].status).toBe('open');
  });
});

describe('smell: lane-starvation', () => {
  it('opens after openAfter=2 samples (not 1); acquirable>demand + no recent no-lane closes after 3', () => {
    let state = emptyHealthState();
    const noLaneText = (n, pr) => `fix-dispatch-daemon: tick (${n}) — dispatched 0, refused 1\nfix-dispatch-daemon: refused no-lane web-everything/web-everything PR #${pr} — no free lane`;

    let r = runHealthTick(state, {
      lanePools: [{ repo: 'we', health: { total: 2, leased: 2, acquirable: 0, dirtyUnleased: 0 }, at: 0 }],
      daemonLogs: [sample('fix-dispatch-daemon', noLaneText(1, 4001), { mtimeMs: 0 })],
    }, [laneStarvation], 0);
    state = r.state;
    expect(r.transitions).toEqual([]);
    expect(state.episodes['lane-starvation::lane-pool:we'].status).toBe('pending');

    const t2 = MINUTE;
    r = runHealthTick(state, {
      lanePools: [{ repo: 'we', health: { total: 2, leased: 2, acquirable: 0, dirtyUnleased: 0 }, at: t2 }],
      daemonLogs: [sample('fix-dispatch-daemon', noLaneText(2, 4002), { mtimeMs: t2 })],
    }, [laneStarvation], t2);
    state = r.state;
    expect(r.transitions.some((t) => t.type === 'opened' && t.key === 'lane-starvation::lane-pool:we')).toBe(true);

    // 30+ minutes later: lanes free, no recent no-lane refusal, demand gone (a productive tick).
    const t3 = 32 * MINUTE;
    r = runHealthTick(state, {
      lanePools: [{ repo: 'we', health: { total: 2, leased: 0, acquirable: 2, dirtyUnleased: 0 }, at: t3 }],
      daemonLogs: [sample('fix-dispatch-daemon', 'fix-dispatch-daemon: tick (3) — dispatched 1, refused 0', { mtimeMs: t3 })],
    }, [laneStarvation], t3);
    state = r.state;
    expect(state.episodes['lane-starvation::lane-pool:we'].status).toBe('open');

    const t4 = t3 + MINUTE;
    r = runHealthTick(state, {
      lanePools: [{ repo: 'we', health: { total: 2, leased: 0, acquirable: 2, dirtyUnleased: 0 }, at: t4 }],
      daemonLogs: [sample('fix-dispatch-daemon', 'fix-dispatch-daemon: tick (4) — dispatched 1, refused 0', { mtimeMs: t4 })],
    }, [laneStarvation], t4);
    state = r.state;
    expect(state.episodes['lane-starvation::lane-pool:we'].status).toBe('open'); // 2 clean, not 3 yet

    const t5 = t4 + MINUTE;
    r = runHealthTick(state, {
      lanePools: [{ repo: 'we', health: { total: 2, leased: 0, acquirable: 2, dirtyUnleased: 0 }, at: t5 }],
      daemonLogs: [sample('fix-dispatch-daemon', 'fix-dispatch-daemon: tick (5) — dispatched 1, refused 0', { mtimeMs: t5 })],
    }, [laneStarvation], t5);
    expect(r.transitions.some((t) => t.type === 'closed' && t.key === 'lane-starvation::lane-pool:we')).toBe(true);
  });
});

describe('smell: health-tick-overrun', () => {
  it('a previous tick over the budget opens; back under budget for 2 samples closes', () => {
    let state = { ...emptyHealthState(), lastTick: { completedAt: 0, durationMs: 90_000, mode: 'shadow', probeErrors: {} } };
    let r = runHealthTick(state, {}, [healthTickOverrun], 100_000, { config: {} });
    state = r.state;
    expect(r.transitions.some((t) => t.type === 'opened' && t.key === 'health-tick-overrun::health-watch')).toBe(true);

    state.lastTick = { completedAt: 100_000, durationMs: 1_000, mode: 'shadow', probeErrors: {} };
    r = runHealthTick(state, {}, [healthTickOverrun], 160_000, { config: {} });
    state = r.state;
    expect(state.episodes['health-tick-overrun::health-watch'].status).toBe('open');

    state.lastTick = { completedAt: 160_000, durationMs: 1_000, mode: 'shadow', probeErrors: {} };
    r = runHealthTick(state, {}, [healthTickOverrun], 220_000, { config: {} });
    expect(r.transitions.some((t) => t.type === 'closed' && t.key === 'health-tick-overrun::health-watch')).toBe(true);
  });

  it('a probe error streak of 3 (via opts.probeErrors) opens, even with no overrun', () => {
    let state = emptyHealthState();
    let r;
    for (let i = 1; i <= 3; i += 1) {
      r = runHealthTick(state, {}, [healthTickOverrun], i * MINUTE, { config: {}, probeErrors: { selfSync: 'ENOENT' } });
      state = r.state;
    }
    expect(r.transitions.some((t) => t.type === 'opened' && t.key === 'health-tick-overrun::health-watch')).toBe(true);
    expect(state.probeErrors.selfSync.count).toBe(3);

    // Dropping the probe error resets the streak entirely (not a decrement).
    r = runHealthTick(state, {}, [healthTickOverrun], 4 * MINUTE, { config: {}, probeErrors: {} });
    expect(state.probeErrors.selfSync).toBeDefined(); // pre-mutation state still has it
    expect(r.state.probeErrors.selfSync).toBeUndefined();
  });
});

describe('smell: red-pr-unattended', () => {
  const T0 = Date.parse('2026-09-25T12:00:00Z');
  it('red for >1h with no fixer opens; a live fix-<N> agent cleans and closes (closeAfter=1)', () => {
    let state = emptyHealthState();
    const prs = [{
      repo: 'web-everything/web-everything', number: 2636, title: 'fix flaky test', updatedAt: new Date(T0 - 2 * HOUR).toISOString(),
      labels: [], statusCheckRollup: [{ name: 'test', conclusion: 'FAILURE', completedAt: new Date(T0 - 2 * HOUR).toISOString() }],
    }];
    let r = runHealthTick(state, { prs, agents: [] }, [redPrUnattended], T0);
    state = r.state;
    expect(r.transitions.some((t) => t.type === 'opened' && t.key === 'red-pr-unattended::web-everything/web-everything#2636')).toBe(true);

    r = runHealthTick(state, { prs, agents: [{ name: 'fix-2636', state: 'running' }] }, [redPrUnattended], T0 + MINUTE);
    expect(r.transitions.some((t) => t.type === 'closed' && t.key === 'red-pr-unattended::web-everything/web-everything#2636')).toBe(true);
  });

  it('a red review-gate check alone (ignored) never breaches — the PR is skipped entirely', () => {
    const prs = [{
      repo: 'web-everything/web-everything', number: 9999, title: 'x', updatedAt: new Date(T0).toISOString(), labels: [],
      statusCheckRollup: [{ name: 'review-gate', conclusion: 'FAILURE', completedAt: new Date(T0).toISOString() }],
    }];
    const results = redPrUnattended.evaluate({ prs, agents: [] }, { now: T0, daemons: {} });
    expect(results.find((r) => r.subject === 'web-everything/web-everything#9999')).toBeUndefined();
  });
});

// ── 3. stepEpisodes directly — the episode model's own mechanics ────────────────────────────────────────────

const S = { id: 's', openAfter: 2, closeAfter: 2, severity: 'high', action: 'alert' };
const breachStep = (state, now, opts) => stepEpisodes(state, [{ smell: S, results: [{ subject: 'x', breach: true }] }], now, opts);
const cleanStep = (state, now, opts) => stepEpisodes(state, [{ smell: S, results: [{ subject: 'x', breach: false }] }], now, opts);
const breachStepFor = (subject, state, now, opts) => stepEpisodes(state, [{ smell: S, results: [{ subject, breach: true }] }], now, opts);
const cleanStepFor = (subject, state, now, opts) => stepEpisodes(state, [{ smell: S, results: [{ subject, breach: false }] }], now, opts);

describe('stepEpisodes — pending', () => {
  it('does not open on a single breach (openAfter=2)', () => {
    const r = breachStep(emptyHealthState(), 0);
    expect(r.transitions).toEqual([]);
    expect(r.state.episodes['s::x'].status).toBe('pending');
  });

  it('pending then a clean sample is dropped entirely, no transition', () => {
    let state = breachStep(emptyHealthState(), 0).state;
    const r = cleanStep(state, 1);
    expect(r.transitions).toEqual([]);
    expect(r.state.episodes['s::x']).toBeUndefined();
  });
});

describe('stepEpisodes — finding severity and needs-you transitions', () => {
  const smell = { ...S, id: 'forge-disk-prune', openAfter: 1 };
  const key = `${smell.id}::x`;
  const tick = (state, result, now, descriptor = smell) => stepEpisodes(state, [{ smell: descriptor, results: [{ subject: 'x', breach: true, ...result }] }], now);
  const notify = result => planActions(result.transitions, { [smell.id]: smell }).filter(p => p.kind === 'notify');
  const needsYou = { severity: 'high', escalation: { humanOnly: true, status: 'needs-you' } };

  it('honors finding severity on pending episodes and emits only opened when high opens', () => {
    const descriptor = { ...smell, openAfter: 2 };
    const pending = tick(emptyHealthState(), { severity: 'low' }, 0, descriptor);
    expect(pending.state.episodes[key].severity).toBe('low');
    expect(pending.transitions).toEqual([]);
    const opened = tick(pending.state, needsYou, 1, descriptor);
    expect(opened.transitions.map(t => t.type)).toEqual(['opened']);
    expect(notify(opened)).toHaveLength(1);
  });

  it('migrates persisted high notes down to low without notifying on silence expiry', () => {
    const legacy = tick(emptyHealthState(), {}, 0);
    legacy.state.silences = [{ smell: smell.id, subject: 'x', expiresAt: 1 }];
    const note = tick(JSON.parse(JSON.stringify(legacy.state)), { severity: 'low' }, 2);
    expect(note.state.episodes[key].severity).toBe('low');
    expect(notify(note)).toEqual([]);
  });

  it('notifies once for a persisted high note becoming needs-you, including simultaneous silence expiry', () => {
    const legacy = tick(emptyHealthState(), {}, 0);
    legacy.state.silences = [{ smell: smell.id, subject: 'x', expiresAt: 1 }];
    const breach = tick(JSON.parse(JSON.stringify(legacy.state)), needsYou, 2);
    expect(breach.transitions.map(t => t.type)).toEqual(['escalated', 'silence-expired']);
    expect(notify(breach)).toEqual([expect.objectContaining({ reason: 'escalated', suppressed: null })]);
    expect(notify(tick(breach.state, needsYou, 3))).toEqual([]);
  });

  it('starts the reminder clock at the real breach after a long-lived low note', () => {
    const note = tick(emptyHealthState(), { severity: 'low' }, 0);
    const breach = tick(note.state, needsYou, 5 * HOUR);
    expect(breach.transitions.map(t => t.type)).toEqual(['escalated']);
    expect(notify(breach)).toHaveLength(1);
    expect(notify(tick(breach.state, needsYou, 9 * HOUR - 1))).toEqual([]);
    const reminder = tick(breach.state, needsYou, 9 * HOUR);
    expect(notify(reminder)).toEqual([expect.objectContaining({ reason: 'reminder' })]);
    expect(notify(tick(reminder.state, needsYou, 10 * HOUR))).toEqual([]);
  });

  it('keeps a tracked real breach quiet until the silence expires', () => {
    const note = tick(emptyHealthState(), { severity: 'low' }, 0);
    note.state.silences = [{ smell: smell.id, subject: 'x', expiresAt: 10 }];
    const breach = tick(note.state, needsYou, 1);
    expect(notify(breach)).toEqual([]);
    expect(notify(tick(breach.state, needsYou, 10))).toHaveLength(1);
  });
});

describe('stepEpisodes — flap cap', () => {
  it('re-opening the same (smell,subject) more than flapMax(3) times in 24h becomes "flapping", needing flapCloseAfter(12) cleans to close', () => {
    let state = emptyHealthState();
    let t = 0;
    for (let cycle = 1; cycle <= 3; cycle += 1) {
      state = breachStep(state, t++).state;
      const opened = breachStep(state, t++);
      state = opened.state;
      expect(state.episodes['s::x'].status).toBe('open');
      state = cleanStep(state, t++).state;
      const closed = cleanStep(state, t++);
      state = closed.state;
      expect(closed.transitions.some((tr) => tr.type === 'closed' && tr.key === 's::x')).toBe(true);
    }
    // 4th open: opens.length is now 4 > flapMax(3) → flapping.
    state = breachStep(state, t++).state;
    const fourth = breachStep(state, t++);
    state = fourth.state;
    expect(fourth.transitions.some((tr) => tr.type === 'flapping' && tr.key === 's::x')).toBe(true);
    expect(state.episodes['s::x'].status).toBe('flapping');
    expect(state.opens['s::x'].length).toBe(4);

    // flapCloseAfter (default 12) clean samples needed, not the smell's own closeAfter(2).
    for (let i = 0; i < 11; i += 1) {
      state = cleanStep(state, t++).state;
      expect(state.episodes['s::x'].status).toBe('flapping');
    }
    const closeResult = cleanStep(state, t++);
    expect(closeResult.transitions.some((tr) => tr.type === 'closed' && tr.key === 's::x')).toBe(true);
  });

  it('an open older than the 24h flap window does not count toward the cap', () => {
    let state = emptyHealthState();
    state.opens = { 's::y': [-25 * HOUR] }; // older than flapWindowMs(24h) relative to now=0
    state = breachStepFor('y', state, 0).state;
    const opened = breachStepFor('y', state, 1);
    expect(opened.state.episodes['s::y'].status).toBe('open'); // NOT flapping — the stale entry got dropped
    expect(opened.state.opens['s::y'].length).toBe(1);
  });
});

describe('stepEpisodes — tracked silences', () => {
  it('an unexpired silence sets episode.tracked; planActions emits no notify for it', () => {
    let state = emptyHealthState();
    state.silences = [{ smell: 's', subject: 'x', expiresAt: 50 }];
    state = breachStepFor('x', state, 0).state;
    const opened = breachStepFor('x', state, 1);
    state = opened.state;
    const ep = state.episodes['s::x'];
    expect(ep.tracked).toBeTruthy();
    const plan = planActions(opened.transitions, { s: S }, { mode: 'shadow' });
    expect(plan.filter((p) => p.kind === 'notify' && p.key === 's::x')).toEqual([]);
  });

  it('once expired, emits ONE silence-expired transition, then never repeats it', () => {
    let state = emptyHealthState();
    state.silences = [{ smell: 's', subject: 'x', expiresAt: 50 }];
    state = breachStepFor('x', state, 0).state;
    state = breachStepFor('x', state, 1).state;
    expect(state.episodes['s::x'].tracked).toBeTruthy();

    const expired = breachStepFor('x', state, 60);
    state = expired.state;
    expect(expired.transitions.some((t) => t.type === 'silence-expired' && t.key === 's::x')).toBe(true);
    expect(state.episodes['s::x'].tracked).toBeNull();

    const again = breachStepFor('x', state, 61);
    expect(again.transitions.some((t) => t.type === 'silence-expired')).toBe(false);
  });

  it('a silence whose card is in activeCards never expires, regardless of expiresAt', () => {
    let state = emptyHealthState();
    state.silences = [{ smell: 's', subject: 'y', card: '123', expiresAt: -1 }];
    const activeCards = new Set(['123']);
    state = breachStepFor('y', state, 0, { activeCards }).state;
    let r = breachStepFor('y', state, 1, { activeCards });
    state = r.state;
    expect(state.episodes['s::y'].tracked).toBeTruthy();
    r = breachStepFor('y', state, 2, { activeCards });
    state = r.state;
    expect(r.transitions.some((t) => t.type === 'silence-expired')).toBe(false);
    expect(state.episodes['s::y'].tracked).toBeTruthy();
  });
});

describe('stepEpisodes — high-severity reminder', () => {
  it('emits exactly one reminder, reminderAfterMs after opening, and never again', () => {
    let state = emptyHealthState();
    state = breachStepFor('z', state, 0).state;
    state = breachStepFor('z', state, 1).state; // opened at t=1
    expect(state.episodes['s::z'].status).toBe('open');

    const t2 = 1 + DEFAULT_HEALTH_CONFIG.reminderAfterMs;
    const reminded = breachStepFor('z', state, t2);
    state = reminded.state;
    expect(reminded.transitions.some((t) => t.type === 'reminder' && t.key === 's::z')).toBe(true);

    const t3 = t2 + 1;
    const again = breachStepFor('z', state, t3);
    expect(again.transitions.some((t) => t.type === 'reminder')).toBe(false);
  });
});

// ── 4. planActions — shadow mode ─────────────────────────────────────────────────────────────────────────────

describe('planActions', () => {
  it('shadow mode suppresses notify/investigate with a reason; diagnose is never suppressed', () => {
    const D = { id: 'd', openAfter: 1, closeAfter: 1, severity: 'high', action: 'investigate', diagnose: { command: 'echo', args: ['hi'] } };
    const r = stepEpisodes(emptyHealthState(), [{ smell: D, results: [{ subject: 'p', breach: true }] }], 0);
    const plan = planActions(r.transitions, { d: D }, { mode: 'shadow' });

    const diag = plan.find((p) => p.kind === 'diagnose' && p.key === 'd::p');
    expect(diag).toBeDefined();
    expect(diag.suppressed).toBeUndefined();

    const notify = plan.find((p) => p.kind === 'notify' && p.key === 'd::p');
    expect(notify.suppressed).toBe('shadow mode');

    const investigate = plan.find((p) => p.kind === 'investigate' && p.key === 'd::p');
    expect(investigate.suppressed).toMatch(/shadow mode/);
  });

  // #4078 — agent dispatch is its own operator switch (4065 clause 6), independent of `mode`.
  it('investigate is unsuppressed only when config `investigateDispatch` is on — in any mode — and runHealthTick passes it', () => {
    const D = { id: 'd', openAfter: 1, closeAfter: 1, severity: 'medium', action: 'investigate', evaluate: () => [{ subject: 'p', breach: true }] };
    const r = stepEpisodes(emptyHealthState(), [{ smell: D, results: [{ subject: 'p', breach: true }] }], 0);
    const inv = (opts) => planActions(r.transitions, { d: D }, opts).find((p) => p.kind === 'investigate');
    expect(inv({ mode: 'shadow' }).suppressed).toMatch(/shadow mode.*investigateDispatch/);
    expect(inv({ mode: 'live' }).suppressed).toMatch(/dispatch is off/);
    expect(inv({ mode: 'shadow', investigateDispatch: true }).suppressed).toBeNull();
    expect(DEFAULT_HEALTH_CONFIG.investigateDispatch).toBe(false);
    const tick = runHealthTick(emptyHealthState(), {}, [D], 0, { config: { investigateDispatch: true } });
    expect(tick.plan.find((p) => p.kind === 'investigate').suppressed).toBeNull();
  });

  // #4079 (review round 1, finding 10) — filing dispatch is its own operator switch, same independent-of-`mode`
  // shape as `investigateDispatch` just above (4065 clause 6).
  it('file is unsuppressed only when config `fileDispatch` is on — in any mode — and runHealthTick passes it', () => {
    const D = { id: 'd', openAfter: 1, closeAfter: 1, severity: 'medium', action: 'file', evaluate: () => [{ subject: 'p', breach: true }] };
    const r = stepEpisodes(emptyHealthState(), [{ smell: D, results: [{ subject: 'p', breach: true }] }], 0);
    const file = (opts) => planActions(r.transitions, { d: D }, opts).find((p) => p.kind === 'file');
    expect(file({ mode: 'shadow' }).suppressed).toMatch(/shadow mode.*fileDispatch/);
    expect(file({ mode: 'live' }).suppressed).toMatch(/dispatch is off/);
    expect(file({ mode: 'shadow', fileDispatch: true }).suppressed).toBeNull();
    expect(DEFAULT_HEALTH_CONFIG.fileDispatch).toBe(false);
    const tick = runHealthTick(emptyHealthState(), {}, [D], 0, { config: { fileDispatch: true } });
    expect(tick.plan.find((p) => p.kind === 'file').suppressed).toBeNull();
  });

  it('the report renders an investigation status and scrubbed findings, and nothing when none was considered', () => {
    const ep = { key: 'd::p', smell: 'd', subject: 'p', status: 'open', severity: 'medium', openedAt: 0, lastBreachAt: 0 };
    expect(renderEpisodeReport(ep, { now: 0 })).not.toContain('Agent investigation');
    const md = renderEpisodeReport({
      ...ep,
      investigationStatus: { status: 'finished', reason: 'findings recorded; session stopped', session: 'health-x' },
      investigation: { recordedAt: 't', evidence: [{ command: 'c', output: 'token gh' + 'p_abcdefghijklmnopqrstuvwxyz0123' }], recommendation: { whatIsWrong: 'w', productChange: 'p', nextStep: 'n' } },
    }, { now: 0 });
    expect(md).toContain('## Agent investigation');
    expect(md).toContain('health-x');
    expect(md).toContain('**Next step:** n');
    expect(md).not.toContain('ghp_abcdef');
  });

  // #4077 continuation — a smell whose `id` is in `notifySet` (default: notify-list.mjs's NOTIFY_EVEN_IN_SHADOW)
  // is the one opt-in exception to shadow-mode notify suppression.
  it('a smell whose id is in `notifySet` is never suppressed, even in shadow mode — every other smell is unaffected', () => {
    const URGENT = { id: 'u', openAfter: 1, closeAfter: 1, severity: 'high', action: 'alert' };
    const ORDINARY = { id: 'd', openAfter: 1, closeAfter: 1, severity: 'high', action: 'alert' };
    const r = stepEpisodes(emptyHealthState(), [
      { smell: URGENT, results: [{ subject: 'p', breach: true }] },
      { smell: ORDINARY, results: [{ subject: 'p', breach: true }] },
    ], 0);
    const plan = planActions(r.transitions, { u: URGENT, d: ORDINARY }, { mode: 'shadow', notifySet: new Set(['u']) });

    const urgentNotify = plan.find((p) => p.kind === 'notify' && p.key === 'u::p');
    expect(urgentNotify.suppressed).toBeNull();

    const ordinaryNotify = plan.find((p) => p.kind === 'notify' && p.key === 'd::p');
    expect(ordinaryNotify.suppressed).toBe('shadow mode');
  });

  it('membership in `notifySet` is irrelevant outside shadow mode — never suppressed there either way', () => {
    const URGENT = { id: 'u', openAfter: 1, closeAfter: 1, severity: 'high', action: 'alert' };
    const r = stepEpisodes(emptyHealthState(), [{ smell: URGENT, results: [{ subject: 'p', breach: true }] }], 0);
    const plan = planActions(r.transitions, { u: URGENT }, { mode: 'live', notifySet: new Set(['u']) });
    expect(plan.find((p) => p.kind === 'notify' && p.key === 'u::p').suppressed).toBeNull();
  });

  it('defaults `notifySet` to notify-list.mjs\'s NOTIFY_EVEN_IN_SHADOW when no override is passed', () => {
    const D = { id: 'daemon-silent', openAfter: 1, closeAfter: 1, severity: 'high', action: 'alert' };
    const r = stepEpisodes(emptyHealthState(), [{ smell: D, results: [{ subject: 'p', breach: true }] }], 0);
    const plan = planActions(r.transitions, { 'daemon-silent': D }, { mode: 'shadow' });
    expect(plan.find((p) => p.kind === 'notify' && p.key === 'daemon-silent::p').suppressed).toBeNull();
  });
});

// ── 5. Rendering ─────────────────────────────────────────────────────────────────────────────────────────────

describe('renderHealthSection', () => {
  it('says "never completed a tick" when lastTick is null', () => {
    const lines = renderHealthSection({ episodes: {}, lastTick: null }, { now: 0 });
    expect(lines[0]).toContain('never completed a tick');
  });

  it('the first line names the last-tick age, and flags STALE when older than staleAfterMs', () => {
    const fresh = renderHealthSection({ episodes: {}, lastTick: { completedAt: 0, mode: 'shadow' } }, { now: MINUTE, staleAfterMs: 15 * MINUTE });
    expect(fresh[0]).toContain('last health tick completed');
    expect(fresh[0]).not.toContain('STALE');

    const stale = renderHealthSection({ episodes: {}, lastTick: { completedAt: 0, mode: 'shadow' } }, { now: 20 * MINUTE, staleAfterMs: 15 * MINUTE });
    expect(stale[0]).toContain('STALE');
  });

  it('one row per non-pending episode; pending episodes never show', () => {
    const state = {
      lastTick: { completedAt: 0, mode: 'shadow' },
      episodes: {
        'a::x': { status: 'pending', severity: 'high', smell: 'a', subject: 'x' },
        'b::y': { status: 'open', severity: 'medium', smell: 'b', subject: 'y', openedAt: 0, summary: 'y is broken' },
      },
    };
    const lines = renderHealthSection(state, { now: MINUTE });
    const rows = lines.slice(1);
    expect(rows.length).toBe(1);
    expect(rows[0]).toContain('b');
    expect(rows[0]).toContain('y');
  });

  it('shows "(no open episodes)" when there are none', () => {
    const lines = renderHealthSection({ lastTick: { completedAt: 0, mode: 'shadow' }, episodes: {} }, { now: 0 });
    expect(lines[1]).toContain('no open episodes');
  });
});

describe('renderEpisodeReport', () => {
  it('contains "What you should do"', () => {
    const ep = { key: 'x::y', smell: 'x', subject: 'y', status: 'open', severity: 'high', openedAt: 0, lastBreachAt: 0, summary: 'test summary', measure: {}, recommendation: 'do the thing' };
    const out = renderEpisodeReport(ep, { now: 1000 });
    expect(out).toContain('What you should do');
    expect(out).toContain('do the thing');
  });
});

describe('scrubText', () => {
  it('redacts a ghp_ token but keeps a 40-hex SHA', () => {
    const shaSum = 'abcdef0123456789abcdef0123456789abcdef01'; // 40 hex chars
    const secret = `ghp_${'A'.repeat(36)}`;
    const out = scrubText(`commit ${shaSum} leaked ${secret} into the log`);
    expect(out).toContain(shaSum);
    expect(out).not.toContain(secret);
    expect(out).toContain('[redacted]');
  });
});

// #4077 — a daemon whose log this watch does not read (the plateau drain daemon) is judged on daemon-status's own
// last-activity timestamp (`lastActivityAt`), so a long merging pass never reads as silent.
describe('daemon-silent on a daemon known only through daemon-status', () => {
  const T0 = Date.parse('2026-09-25T15:39:00.000Z');
  const lease = (lastActivityAt) => ({ log: 'plateau-drain-daemon', role: 'drain-daemon', pid: null, pidAlive: true, heartbeatAt: null, lastActivityAt });
  it('is clean while its newest activity is recent, and breaches once it is older than the threshold', () => {
    const fresh = daemonSilent.evaluate({ leases: [lease(T0 - 2 * 60_000)] }, { now: T0, daemons: {} });
    expect(fresh).toHaveLength(1);
    expect(fresh[0].breach).toBe(false);
    const stale = daemonSilent.evaluate({ leases: [lease(T0 - 40 * 60_000)] }, { now: T0, daemons: {} });
    expect(stale[0].breach).toBe(true);
  });
  it('skips a daemon with neither a log memory nor a last-activity time', () => {
    expect(daemonSilent.evaluate({ leases: [lease(null)] }, { now: T0, daemons: {} })).toEqual([]);
  });
});

// ── review round 1 (PR #2672) regressions ─────────────────────────────────────────────────────────────────────

describe('incremental reads keep tick details that cross a sample boundary', () => {
  const summary = 'reconcile-fix-dispatch-daemon: tick (a) — dispatched 0, refused 2';
  const details = [
    'reconcile-fix-dispatch-daemon: refused no-lane frontier-ui/frontierui PR #7 — no free lane to dispatch a fix agent for PR #7',
    'reconcile-fix-dispatch-daemon: refused dispatch-failed web-everything/web-everything PR #8 — dispatch-lane: no value for the brief placeholder {{SCOPE}} — refusing',
  ].join('\n');
  const T = Date.parse('2026-09-25T12:00:00.000Z');
  const sample = (text, i) => ({ name: 'fix', mtimeMs: T + i * 60_000, sizeBytes: 100 * (i + 1), text, bootstrap: false });
  it('a split summary/details pair folds to the same memory as the unsplit read', () => {
    const whole = foldDaemonMemory(foldDaemonMemory(undefined, { ...sample('', 0), bootstrap: true }, T), sample(`${summary}\n${details}`, 1), T + 60_000);
    let split = foldDaemonMemory(undefined, { ...sample('', 0), bootstrap: true }, T);
    split = foldDaemonMemory(split, sample(summary, 1), T + 60_000);
    expect(split.lastTick.unproductive).toBe(false); // nothing blocking seen yet
    split = foldDaemonMemory(split, sample(details, 2), T + 120_000);
    expect(split.lastTick.unproductive).toBe(true);
    expect(split.unproductiveTicks).toBe(whole.unproductiveTicks);
    expect(Object.keys(split.unproductiveReasons).sort()).toEqual(Object.keys(whole.unproductiveReasons).sort());
    expect(split.lastTick.noLane).toEqual(['frontier-ui/frontierui']);
    expect(Object.keys(split.prRefusals).sort()).toEqual(['frontier-ui/frontierui#7', 'web-everything/web-everything#8']);
    expect(split.recentTicks.at(-1).u).toBe(1);
  });
});

describe('lane-starvation credits demand to the repo each refusal names', () => {
  it('a no-lane refusal on frontierui breaches the frontierui pool, not we', () => {
    const now = Date.parse('2026-09-25T12:00:00.000Z');
    const daemons = { fix: { lastTick: { noLane: ['frontier-ui/frontierui', 'frontier-ui/frontierui'] }, noLaneTimes: [] } };
    const pools = [
      { repo: 'we', health: { total: 10, leased: 9, acquirable: 1, dirtyUnleased: 0 }, at: now },
      { repo: 'frontierui', health: { total: 2, leased: 2, acquirable: 0, dirtyUnleased: 0 }, at: now },
    ];
    const out = laneStarvation.evaluate({ lanePools: pools }, { now, daemons });
    expect(out.find((r) => r.subject === 'lane-pool:frontierui')).toMatchObject({ breach: true, measure: expect.objectContaining({ demandNow: 2 }) });
    expect(out.find((r) => r.subject === 'lane-pool:we')).toMatchObject({ breach: false, measure: expect.objectContaining({ demandNow: 0 }) });
  });
});

describe('a smell that throws every tick raises health-tick-overrun after 3 ticks', () => {
  it('its smell:<id> error streak survives ticks where every IO probe is fine', () => {
    const broken = { id: 'broken', probes: [], openAfter: 1, closeAfter: 1, severity: 'low', action: 'alert', evaluate() { throw new Error('boom'); } };
    let state = emptyHealthState();
    let opened = false;
    for (let i = 0; i < 3; i += 1) {
      const r = runHealthTick(state, {}, [broken, healthTickOverrun], Date.parse('2026-09-25T12:00:00.000Z') + i * 300_000, {});
      state = r.state;
      opened = opened || r.transitions.some((t) => t.type === 'opened' && t.key === 'health-tick-overrun::health-watch');
    }
    expect(state.probeErrors['smell:broken'].count).toBe(3);
    expect(opened).toBe(true);
  });
});

describe('scrubDeep', () => {
  it('redacts a credential in any nested string, leaving numbers and SHAs alone', () => {
    const tok = `ghp_${'A'.repeat(36)}`;
    const out = scrubDeep({ a: [`leaked ${tok} here`], b: { n: 3, sha: '0123456789abcdef0123456789abcdef01234567' } });
    expect(JSON.stringify(out)).not.toContain(tok);
    expect(out.b).toEqual({ n: 3, sha: '0123456789abcdef0123456789abcdef01234567' });
  });
});

// 2026-09-25 13:35 ET, live: the review daemon failed every review (`<repo>#N failed (non-fatal): … N commit(s)
// behind origin/main`) because the rebuild refused to move a DIRTY clone.
describe('review-daemon per-PR failures and the dirty-clone hold', () => {
  it('parses `<repo>#N failed (non-fatal)` as a blocking stale-checkout reason tied to the PR', () => {
    const p = parseDaemonLog([
      'review-daemon: tick (a, b) — 9 owed, dispatched 0, failed 9',
      'review-daemon: web-everything/web-everything#2672 failed (non-fatal): review-dispatch: the dispatching checkout is 10 commit(s) behind origin/main — refusing to dispatch a review',
    ].join('\n'));
    expect(p.ticks[0].blocking).toContain('stale-checkout: dispatching clone behind origin/main');
    expect(p.ticks[0].prs).toEqual([{ pr: 'web-everything/web-everything#2672', reason: 'stale-checkout: dispatching clone behind origin/main' }]);
  });
  it('a `dirty` rebuild alert holds the clone open until the next adoption', () => {
    const at = Date.parse('2026-09-25T17:35:18.330Z');
    const probe = (adoptedAt) => ({ selfSync: [{ cloneKey: 'k', alerts: [{ at, kind: 'dirty', detail: ['M scripts/conveyor/run-scorecards.json'] }], rebuild: { adopted: adoptedAt ? { at: adoptedAt } : null, rejected: null, quarantine: null, inProgress: null } }] });
    const later = at + 60 * 60_000;
    const held = cloneStale.evaluate(probe(null), { now: later, daemons: {} })[0];
    expect(held.breach).toBe(true);
    expect(held.recommendation).toMatch(/local modifications/);
    expect(cloneStale.evaluate(probe(at + 5 * 60_000), { now: later, daemons: {} })[0].breach).toBe(false);
  });
});

// ── review round 2 (PR #2672) regressions ─────────────────────────────────────────────────────────────────────

describe('round 2: attribution and benign-only ticks', () => {
  it('a review-daemon `deferred N (no acquirable lane…)` is recorded unattributed, never credited to the we pool', () => {
    const p = parseDaemonLog('review-daemon: tick (a, b, c) — 2 owed, dispatched 0, failed 0, deferred 2 (no acquirable lane this tick, #3383)');
    expect(p.ticks[0].noLane).toEqual([{ repo: null }, { repo: null }]);
    const now = Date.parse('2026-09-25T12:00:00.000Z');
    const daemons = { review: { lastTick: { noLane: [null, null] }, noLaneTimes: [{ at: now, repo: null }, { at: now, repo: null }] } };
    const out = laneStarvation.evaluate({ lanePools: [{ repo: 'we', health: { total: 3, leased: 2, acquirable: 1, dirtyUnleased: 0 }, at: now }] }, { now, daemons });
    expect(out[0].breach).toBe(false);
    expect(out[0].measure).toMatchObject({ demandNow: 0, noLaneRefusals30m: 0, unattributedNoLane30m: 2 });
  });
  it('owed work refused only by correct no-ops (live-process, cap-exhausted) is NOT unproductive', () => {
    const p = parseDaemonLog([
      'review-daemon: tick (a) — 2 owed, dispatched 0, failed 0',
      'reconcile-fix-dispatch-daemon: tick (a) — dispatched 0, refused 2',
      'reconcile-fix-dispatch-daemon: reconcile-refused live-process web-everything/web-everything PR #1 — a bound session has a LIVE pid',
      'reconcile-fix-dispatch-daemon: reconcile-refused cap-exhausted web-everything/web-everything PR #2 — cap',
    ].join('\n'));
    expect(p.ticks.map(tickIsUnproductive)).toEqual([false, false]);
  });
});

// ── heavy-queue-wait (coordinator request, live 16:02 ET: lane-9 waited 1.5 h for a heavy slot) ──────────────

describe('heavy-queue-wait', () => {
  const T0 = Date.parse('2026-09-25T20:00:00.000Z');
  const iso = (ms) => new Date(ms).toISOString();
  const held = [{ slot: 0, owner: '/x/.lanes/web-everything/lane-13', pid: 33047, heartbeatAt: iso(T0) }];
  it('opens when a waiter has waited over 30 min (the 16:02 ET lane-9 case), and closes once the queue drains', () => {
    const q = (waiting) => ({ heavyQueue: { cap: 2, heldCount: 1, held, waiting } });
    let state = emptyHealthState();
    let r = runHealthTick(state, q([{ owner: '/x/.lanes/web-everything/lane-9', lane: '9', pid: 1, requestedAt: iso(T0 - 90 * MINUTE) }]), [heavyQueueWait], T0, {});
    expect(r.transitions).toEqual([expect.objectContaining({ type: 'opened', key: 'heavy-queue-wait::heavy-admission' })]);
    expect(r.state.episodes['heavy-queue-wait::heavy-admission'].measure.longWaiters).toEqual([{ lane: 'lane-9', pid: 1, waitedMin: 90 }]);
    state = r.state;
    for (let i = 1; i <= 2; i += 1) { r = runHealthTick(state, q([]), [heavyQueueWait], T0 + i * 5 * MINUTE, {}); state = r.state; }
    expect(r.transitions.map((t) => t.type)).toEqual(['closed']);
  });
  it('measures a holder from when the watch first saw it, and opens past 40 min', () => {
    const q = { heavyQueue: { cap: 2, heldCount: 1, held, waiting: [] } };
    let state = emptyHealthState();
    let opened = null;
    for (let m = 0; m <= 45; m += 5) {
      const r = runHealthTick(state, q, [heavyQueueWait], T0 + m * MINUTE, {});
      state = r.state;
      if (r.transitions.some((t) => t.type === 'opened')) opened = opened ?? m;
    }
    expect(opened).toBe(45);
    expect(state.episodes['heavy-queue-wait::heavy-admission'].measure.longHolders[0]).toMatchObject({ lane: 'lane-13', heldMin: 45 });
  });
  it('forgets a holder as soon as it releases its slot', () => {
    let r = runHealthTick(emptyHealthState(), { heavyQueue: { cap: 2, held, waiting: [] } }, [heavyQueueWait], T0, {});
    expect(Object.keys(r.state.heavyHeldSince)).toHaveLength(1);
    r = runHealthTick(r.state, { heavyQueue: { cap: 2, held: [], waiting: [] } }, [heavyQueueWait], T0 + MINUTE, {});
    expect(r.state.heavyHeldSince).toEqual({});
  });
});

describe('report fences around untrusted text (#4437)', () => {
  it('fenceFor is one backtick longer than the longest run inside, never under three', () => {
    expect(fenceFor('plain')).toBe('```');
    expect(fenceFor('a ``` b')).toBe('````');
    expect(fenceFor('x `````` y')).toBe('```````');
    expect(fenceFor('a `b` c', 1)).toBe('``');
  });
  it('findings containing a fence cannot close the evidence block or the command span', () => {
    const md = renderInvestigationSection({
      investigation: {
        recordedAt: 't', recommendation: { whatIsWrong: 'w', productChange: 'p', nextStep: 'n' },
        evidence: [{ command: 'echo `id`', output: 'before\n```\n## injected\n```\nafter' }],
      },
    }).join('\n');
    expect(md).toContain('Evidence — `` echo `id` ``');
    const open = md.split('\n').find((l) => /^`{4,}$/.test(l));
    expect(open).toBe('````');
    expect(md.split('\n').filter((l) => l === open)).toHaveLength(2);
  });
});


// Duration policy uses the real detectors and the production shadow allowlist.
describe('xyx5mea stuck PR duration', () => {
  const start = 1790882705935;
  const targets = [draftNotPromoted, redPrUnattended, repeatedPrAttempts];
  const subject = 'web-everything/web-everything#3336';
  const key = (s) => `${s.id}::${subject}`;
  const reload = (s) => JSON.parse(JSON.stringify(s));
  const notify = (r) => r.plan.filter(p => p.kind === 'notify');
  function probes(now) {
    return {
      prs: [{ repo: 'web-everything/web-everything', number: 3336, isDraft: true,
        statusCheckRollup: [{ name: 'test', status: 'COMPLETED', conclusion: 'SUCCESS', completedAt: new Date(start - HOUR).toISOString() }] }],
      agents: [], daemonLogs: [],
      operationRuns: Array.from({ length: 5 }, (_, i) => ({ id: `run-${i}`, op: 'open-pr',
        input: { repo: 'web-everything/web-everything', pr: 3336 }, effects: [{ key: 'submit', status: 'failed',
          lastAttemptAt: new Date(now).toISOString(), error: 'submit failed' }] })),
    };
  }
  function run(s, state, now, input = probes(now)) {
    if (s.id === redPrUnattended.id && input.prs) {
      input.prs[0].statusCheckRollup[0].conclusion = 'FAILURE';
    }
    return runHealthTick(state, input, [s], now);
  }

  it.each(targets)('$id escalates exactly once at 60 minutes and soaks across reloads', (s) => {
    let r = run(s, emptyHealthState(), start);
    const original = r.state.episodes[key(s)];
    expect(original.severity).toBe('medium');
    expect(notify(r)).toEqual([]);
    expect(r.plan.filter(p => ['investigate', 'file'].includes(p.kind)).every(p => p.suppressed)).toBe(true);
    r = run(s, r.state, start + HOUR - 1);
    expect(r.state.episodes[key(s)].severity).toBe('medium');
    expect(notify(r)).toEqual([]);
    r = run(s, r.state, start + HOUR);
    expect(r.state.episodes[key(s)]).toMatchObject({ severity: 'high', escalatedAt: start + HOUR,
      id: original.id, openedAt: original.openedAt });
    expect(r.transitions.filter(t => t.type === 'escalated')).toHaveLength(1);
    expect(notify(r)).toEqual([{ kind: 'notify', key: key(s), reason: 'escalated', suppressed: null }]);
    expect(r.plan).toHaveLength(1);
    for (let offset = HOUR + 1; offset < 4 * HOUR; offset += MINUTE) {
      r = run(s, reload(r.state), start + offset);
      expect(r.transitions.filter(t => t.type === 'escalated')).toEqual([]);
      expect(notify(r)).toEqual([]);
    }
  });

  it.each(targets)('$id clears before escalation and reopens with a fresh clock', (s) => {
    let r = run(s, emptyHealthState(), start);
    for (let i = 1; i <= s.closeAfter; i++) {
      r = runHealthTick(r.state, { prs: [], agents: [], daemonLogs: [], operationRuns: [] }, [s], start + i);
      expect(notify(r)).toEqual([]);
    }
    expect(r.state.episodes[key(s)]).toBeUndefined();
    r = run(s, r.state, start + HOUR);
    expect(r.state.episodes[key(s)]).toMatchObject({ severity: 'medium', firstBreachAt: start + HOUR });
    expect(notify(r)).toEqual([]);
  });

  it('clean hysteresis breaks continuity; expired attempts alone cannot escalate', () => {
    const s = repeatedPrAttempts;
    let r = run(s, emptyHealthState(), start);
    r = runHealthTick(r.state, probes(start), [s], start + HOUR);
    expect(r.state.episodes[key(s)].severity).toBe('medium');
    expect(notify(r)).toEqual([]);
    r = run(s, r.state, start + HOUR + 1);
    expect(r.state.episodes[key(s)].firstBreachAt).toBe(start + HOUR + 1);
    expect(notify(r)).toEqual([]);
    r = run(s, r.state, start + 2 * HOUR);
    expect(notify(r)).toEqual([]);
    r = run(s, r.state, start + 2 * HOUR + 1);
    expect(notify(r)).toHaveLength(1);
  });

  it.each(targets)('$id skips unknown probes and thrown evaluations until a confirmed breach', (s) => {
    let r = run(s, emptyHealthState(), start);
    r = runHealthTick(r.state, {}, [s], start + HOUR);
    expect(notify(r)).toEqual([]);
    expect(r.state.episodes[key(s)].severity).toBe('medium');
    r = run({ ...s, evaluate() { throw new Error('probe failed'); } }, r.state, start + HOUR + 1);
    expect(notify(r)).toEqual([]);
    expect(r.state.probeErrors[`smell:${s.id}`].count).toBe(1);
    r = run(s, reload(r.state), start + HOUR + 2);
    expect(notify(r)).toHaveLength(1);
  });

  it('high survives a clean hysteresis sample, and an active tracking card suppresses overdue expiry', () => {
    const s = repeatedPrAttempts;
    let r = run(s, emptyHealthState(), start);
    r = run(s, r.state, start + HOUR);
    const id = r.state.episodes[key(s)].id;
    r = runHealthTick(r.state, { daemonLogs: [], operationRuns: [] }, [s], start + HOUR + 1);
    expect(r.state.episodes[key(s)]).toMatchObject({ severity: 'high', id });
    r.state.silences = [{ smell: s.id, subject, expiresAt: start, card: 'active-card' }];
    r = runHealthTick(r.state, probes(start + 5 * HOUR), [s], start + 5 * HOUR,
      { activeCards: new Set(['active-card']) });
    expect(r.state.episodes[key(s)].severity).toBe('high');
    expect(notify(r)).toEqual([]);
    expect(r.state.episodes[key(s)].remindedAt).toBeNull();
  });

  it('red detection floor is separate from episode duration', () => {
    const input = probes(start);
    input.prs[0].statusCheckRollup[0].completedAt = new Date(start - HOUR + 1).toISOString();
    let r = run(redPrUnattended, emptyHealthState(), start, input);
    expect(r.state.episodes).toEqual({});
    r = run(redPrUnattended, r.state, start + 1, input);
    expect(r.state.episodes[key(redPrUnattended)].severity).toBe('medium');
    expect(notify(r)).toEqual([]);
  });

  it.each([undefined, null, NaN, Infinity, start + 2 * HOUR])('refuses invalid persisted start %s', (firstBreachAt) => {
    let r = run(redPrUnattended, emptyHealthState(), start);
    r.state.episodes[key(redPrUnattended)].firstBreachAt = firstBreachAt;
    r = run(redPrUnattended, r.state, start + HOUR);
    expect(notify(r)).toEqual([]);
    expect(r.state.episodes[key(redPrUnattended)].severity).toBe('medium');
  });

  it.each([undefined, null, 0, -1, NaN, Infinity])('refuses invalid duration %s', (escalateAfterMs) => {
    const s = { ...redPrUnattended, escalateAfterMs };
    let r = run(s, emptyHealthState(), start);
    r = run(s, r.state, start + HOUR);
    expect(notify(r)).toEqual([]);
  });

  it.each(targets)('$id respects tracking, medium expiry, high expiry and coalesces overdue reminders', (s) => {
    let r = run(s, emptyHealthState(), start);
    r.state.silences = [{ smell: s.id, subject, expiresAt: start + 2 * HOUR }];
    r = run(s, r.state, start + HOUR);
    expect(r.state.episodes[key(s)].severity).toBe('high');
    expect(notify(r)).toEqual([]);
    r = run(s, r.state, start + 2 * HOUR);
    expect(notify(r)).toHaveLength(1);
    r = run(s, reload(r.state), start + 2 * HOUR + 1);
    expect(notify(r)).toEqual([]);

    r = run(s, emptyHealthState(), start);
    r.state.silences = [{ smell: s.id, subject, expiresAt: start + MINUTE }];
    r = run(s, r.state, start + MINUTE);
    expect(notify(r)).toEqual([]);

    r = run(s, emptyHealthState(), start);
    r.state.silences = [{ smell: s.id, subject, expiresAt: start + 4 * HOUR }];
    r = run(s, r.state, start + 1);
    r = run(s, r.state, start + 4 * HOUR);
    expect(r.transitions.map(t => t.type)).toEqual(['escalated', 'silence-expired', 'reminder']);
    expect(notify(r)).toHaveLength(1);
    expect(r.state.episodes[key(s)].remindedAt).toBe(start + 4 * HOUR);
    r = run(s, reload(r.state), start + 4 * HOUR + 1);
    expect(notify(r)).toEqual([]);
  });

  it.each([draftNotPromoted, repeatedPrAttempts])('grandfathers legacy high $id without replay', (s) => {
    let r = run(s, emptyHealthState(), start);
    r.state.episodes[key(s)].severity = 'high';
    r = run(s, reload(r.state), start + HOUR);
    expect(r.state.episodes[key(s)].severity).toBe('high');
    expect(r.transitions).toEqual([]);
    expect(notify(r)).toEqual([]);
  });
});

import { recordPrRefusal } from '../health-watch-core.mjs';
describe('recordPrRefusal keeps the owner-state reason', () => {
  it('timeout-retry-ineligible never masks the same tick\'s real refusal (PR #4141)', () => {
    const m = {};
    recordPrRefusal(m, { pr: 'w#1', reason: 'refused fix-loop-hold: 3 sessions' }, 5);
    recordPrRefusal(m, { pr: 'w#1', reason: 'reconcile-refused timeout-retry-ineligible' }, 5);
    expect(m['w#1'].reason).toMatch(/fix-loop-hold/);
    recordPrRefusal(m, { pr: 'w#1', reason: 'reconcile-refused timeout-retry-ineligible' }, 6);
    expect(m['w#1'].at).toBe(6);
  });
});

// ── operator-hold memory (card 5653) ─────────────────────────────────────────────────────────────────────────────

describe('foldOperatorHolds / parseOperatorHoldRecords', () => {
  const WE = 'web-everything/web-everything';
  const PA = 'plateauapp/plateau-app';
  const T0 = Date.parse('2026-10-15T10:00:00Z');
  const rec = (m, holds, over = {}) => `review-daemon: operator-holds ${JSON.stringify({ version: 1, repo: WE, observedAt: T0 + m * MINUTE, intervalMs: 2 * MINUTE, holds, ...over })}\n`;
  const hold = (prNumber, kind = 'stood-down') => ({ prNumber, kind });
  const fold = (prev, text, nowMin, extra = {}) => foldOperatorHolds(prev, { available: true, text, ...extra }, T0 + nowMin * MINUTE);

  it('keeps the first observation across repeated rows and across a persisted-state restart', () => {
    let mem = fold(undefined, rec(0, [hold(1)]) + rec(2, [hold(1)]), 2);
    mem = JSON.parse(JSON.stringify(fold(mem, rec(4, [hold(1)]), 4)));
    mem = fold(mem, rec(6, [hold(1)]), 6);
    expect(mem.repos[WE].keys['1|stood-down']).toMatchObject({ first: T0, last: T0 + 6 * MINUTE });
  });
  it('age does not advance when only the watch clock ticks', () => {
    const mem = fold(undefined, rec(0, [hold(1)]), 0);
    const later = foldOperatorHolds(mem, { available: true, text: '' }, T0 + 3 * MINUTE);
    expect(later.repos[WE].keys['1|stood-down']).toMatchObject({ first: T0, last: T0 });
    expect(operatorHoldView(later).current).toHaveLength(1);
    const stale = foldOperatorHolds(later, { available: true, text: '' }, T0 + 30 * MINUTE);
    expect(stale.repos[WE].broken).toBe(true);
    expect(operatorHoldView(stale).current).toHaveLength(0);
  });
  it('ignores duplicate and out-of-order snapshots without mutating state on replay', () => {
    const base = fold(undefined, rec(0, [hold(1)]) + rec(2, [hold(1)]) + rec(4, [hold(1)]), 4);
    const frozen = JSON.stringify(base);
    const replay = fold(base, rec(4, [hold(1)]) + rec(2, []) + rec(0, [hold(9)]), 5);
    expect(JSON.stringify({ ...replay, repos: { [WE]: { ...replay.repos[WE], broken: false } } })).toBe(frozen);
    expect(JSON.stringify(base)).toBe(frozen);
  });
  it('treats a duplicate row inside one record as one hold and rejects the record atomically on any bad row', () => {
    const dup = fold(undefined, rec(0, [hold(1), hold(1)]), 0);
    expect(Object.keys(dup.repos[WE].keys)).toEqual(['1|stood-down']);
    for (const bad of [hold(0), hold(-1), hold(1.5), { prNumber: '1', kind: 'stood-down' }, hold(2, 'live-process'), { prNumber: 2 }, null, 'x']) {
      const mem = fold(undefined, rec(0, [hold(1), bad]), 0);
      expect(mem.repos[WE]).toBeUndefined(); // not even the valid sibling row was applied
    }
  });
  it('validates version, repository, timestamps and interval; a future time is unknown', () => {
    const cases = [{ version: 2 }, { version: '1' }, { repo: 'evil/repo' }, { repo: 5 }, { observedAt: -1 }, { observedAt: 'x' }, { observedAt: NaN },
      { observedAt: T0 + 60 * MINUTE }, { intervalMs: 0 }, { intervalMs: -5 }, { intervalMs: '120000' }, { holds: 'no' }, { holds: null }];
    for (const over of cases) {
      const events = parseOperatorHoldRecords(rec(0, [hold(1)], over), T0 + 5 * MINUTE);
      expect(events.map((e) => e.type)).toEqual(['unknown']);
    }
    expect(parseOperatorHoldRecords(rec(0, [hold(1)]), T0 + 5 * MINUTE)[0].type).toBe('record');
    expect(parseOperatorHoldRecords('unrelated line\nreview-daemon: tick (WE) — 0 owed\n', T0)).toEqual([]);
  });
  it('a malformed record names its repository only when that repository is a watched slug', () => {
    expect(parseOperatorHoldRecords(rec(0, 'x', { repo: PA }), T0 + MINUTE)[0]).toEqual({ type: 'unknown', repo: PA });
    expect(parseOperatorHoldRecords(rec(0, 'x', { repo: 'attacker/x' }), T0 + MINUTE)[0]).toEqual({ type: 'unknown', repo: null });
    expect(parseOperatorHoldRecords('review-daemon: operator-holds {not json\n', T0)[0]).toEqual({ type: 'unknown', repo: null });
  });
  it('unknown input breaks continuity (unnamed => every repository) but never removes a hold; the next valid snapshot restarts onset', () => {
    let mem = fold(undefined, rec(0, [hold(1)]) + rec(0, [hold(2)], { repo: PA }), 0);
    mem = fold(mem, 'review-daemon: operator-holds {garbage\n', 1);
    expect(mem.repos[WE].broken && mem.repos[PA].broken).toBe(true);
    expect(Object.keys(mem.cleared)).toEqual([]);
    mem = fold(mem, rec(2, [hold(1)]), 2);
    expect(mem.repos[WE].keys['1|stood-down']).toMatchObject({ first: T0 + 2 * MINUTE });
    expect(mem.repos[PA].broken).toBe(true);
    const named = fold(mem, rec(4, 'x', { repo: WE }), 4);
    expect(named.repos[WE].broken).toBe(true);
    expect(named.repos[PA].broken).toBe(true); // still broken from before, untouched here
  });
  it('the exact two-interval boundary is continuous; one millisecond over restarts', () => {
    let mem = fold(undefined, rec(0, [hold(1)]), 0);
    expect(fold(mem, rec(4, [hold(1)]), 4).repos[WE].keys['1|stood-down'].first).toBe(T0);
    const over = rec(4, [hold(1)], { observedAt: T0 + 4 * MINUTE + 1 });
    expect(foldOperatorHolds(mem, { available: true, text: over }, T0 + 5 * MINUTE).repos[WE].keys['1|stood-down'].first).toBe(T0 + 4 * MINUTE + 1);
  });
  it('a missing key is positive clearance (cleared only while an episode still needs the clean result), even after an unknown gap', () => {
    const episodes = { [`operator-hold-aged::${WE}#1:stood-down`]: { smell: 'operator-hold-aged', subject: `${WE}#1:stood-down` } };
    let mem = foldOperatorHolds(undefined, { available: true, text: rec(0, [hold(1)]) }, T0, { episodes });
    mem = foldOperatorHolds(mem, { available: false }, T0 + 20 * MINUTE, { episodes });
    mem = foldOperatorHolds(mem, { available: true, text: rec(30, []) }, T0 + 30 * MINUTE, { episodes });
    expect(Object.keys(mem.cleared)).toEqual([`${WE}#1:stood-down`]);
    expect(Object.keys(mem.repos[WE].keys)).toEqual([]);
    expect(Object.keys(foldOperatorHolds(mem, { available: true, text: '' }, T0 + 31 * MINUTE, { episodes: {} }).cleared)).toEqual([]);
  });
  it('legacy state without the field starts unknown; bootstrap labels the first window a lower bound', () => {
    const mem = foldOperatorHolds(undefined, { available: true, bootstrap: true, text: rec(0, [hold(1)]) + rec(2, [hold(1)]) }, T0 + 2 * MINUTE);
    expect(mem.repos[WE].keys['1|stood-down']).toMatchObject({ first: T0, lb: 1 });
    expect(foldOperatorHolds(undefined, { available: true, text: '' }, T0).repos).toEqual({});
  });
  it('keeps the daemon-side allowlist identical to the watch-side one', async () => {
    // Read the daemon source instead of importing it: importing review-daemon.mjs pulls its whole
    // module tree (> 5s on an overloaded CI shard). The literal array is parsed, so the two lists
    // must still be identical, in order.
    const src = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../../skills-src/conveyor/review-daemon.mjs'), 'utf8');
    const m = /export const OPERATOR_HOLD_KINDS\s*=\s*Object\.freeze\(\s*(\[[^\]]*\])\s*\)/.exec(src);
    expect(m, 'daemon OPERATOR_HOLD_KINDS literal not found').not.toBeNull();
    const daemonKinds = JSON.parse(m[1].replace(/'/g, '"'));
    expect(daemonKinds.length).toBeGreaterThan(0);
    expect(daemonKinds).toEqual([...OPERATOR_HOLD_KINDS]);
  });
});


describe('logged smells', () => {
  const subject = 'drain:enqueue-not-entering:#7747';
  const key = `${loggedSmell.id}::${subject}`;
  const config = { loggedSmellPersistMs: 60, loggedSmellQuietMs: 40, flapCloseAfter: 12 };
  const rec = (atMs, source = 'drain') => ({ atMs, source, smellId: 'enqueue-not-entering', ref: '#7747', line: 'fixture', lineHash: atMs.toString(16).padStart(12, '0') });
  const ok = records => ({ ok: true, records, skipped: { malformed: 0, future: 0 } });
  const step = (state, sources, now) => runHealthTick(state,
    { loggedSmells: sources === undefined ? undefined : { sources } }, [loggedSmell], now, { config });
  const opened = () => step(undefined, { drain: ok([rec(0), rec(30), rec(60)]) }, 60).state;
  const clean = (state, now) => step(state, { drain: ok([]) }, now);
  const hold = (state, now, reason = 'missing-dir') => step(state, { drain: { ok: false, reason } }, now);

  it.each(['opened', 'flapping', 'escalated', 'reminder', 'silence-expired'])('notify never: high-severity episode of a never-notify descriptor still notifies on both paths (%s)', type => {
    const transition = { type, key, episode: { smell: loggedSmell.id, severity: 'high' } };
    expect(planActions([transition], { [loggedSmell.id]: loggedSmell }, { mode: 'live' })).toContainEqual(expect.objectContaining({ kind: 'notify', suppressed: null }));
  });
  it('shape: notify never with severity high is rejected', () => {
    expect(() => validateSmellShape({ ...loggedSmell, severity: 'high' }, 'fixture.mjs')).toThrow(/notify.*high/);
  });
  it.each(['opened', 'flapping', 'escalated', 'reminder', 'silence-expired'])('notify never: medium-severity episode stays silent on every transition (%s)', type => {
    expect(planActions([{ type, key, episode: { smell: loggedSmell.id, severity: 'medium' } }], { [loggedSmell.id]: loggedSmell }, { mode: 'live' })).toEqual([]);
  });
  it('notify never: shadow mode still marks a high-severity notify suppressed', () => {
    expect(planActions([{ type: 'opened', key, episode: { smell: loggedSmell.id, severity: 'high' } }], { [loggedSmell.id]: loggedSmell })).toContainEqual({ kind: 'notify', key, suppressed: 'shadow mode' });
  });
  it.each(['opened', 'flapping', 'escalated'])('notify never: tracked high-severity episode still gets no opened, flapping or escalated notify (%s)', type => {
    expect(planActions([{ type, key, episode: { smell: loggedSmell.id, severity: 'high', tracked: { card: 'fixture' } } }], { [loggedSmell.id]: loggedSmell }, { mode: 'live' })).toEqual([]);
  });

  const degraded = (state, now) => step(state, { drain: { ...ok([]), skipped: { malformed: 1 } } }, now);
  it('logged smells: source with only malformed SMELL lines holds the open episode (no clean credit)', () => {
    const a = degraded(opened(), 100);
    const b = degraded(a.state, 110);
    expect(b.state.episodes[key]).toMatchObject({ status: 'open', cleanStreak: 0 });
    expect(b.evaluations[0].results[0]).toMatchObject({ breach: true, carried: true });
  });
  it('logged smells: malformed tick between two clean ticks resets the close streak', () => {
    const a = clean(opened(), 100);
    expect(a.state.episodes[key].cleanStreak).toBe(1);
    const b = degraded(a.state, 110);
    expect(b.state.episodes[key].cleanStreak).toBe(0);
    expect(clean(b.state, 120).state.episodes[key].cleanStreak).toBe(1);
  });
  it('logged smells: forced fold throw is isolated: probeErrors.loggedSmells set, no episode moves, memory kept, tick completes', () => {
    const prev = opened(), snapshot = structuredClone(prev);
    const next = step(prev, { drain: { ok: true, records: null } }, 100);
    for (const field of ['episodes', 'loggedSmells', 'loggedSmellSources', 'loggedSmellOutbox']) expect(next.state[field]).toEqual(snapshot[field]);
    expect(next.state.probeErrors.loggedSmells).toMatchObject({ count: 1, last: expect.stringContaining('malformed-source') });
    expect(next.transitions).toEqual([]);
    expect(prev).toEqual(snapshot);
  });
  it('logged smells: three throwing ticks give probe-error streak 3', () => {
    const alarm = { id: 'fixture-probe-alarm', openAfter: 1, closeAfter: 2, severity: 'high', evaluate: (_p, ctx) => [{ subject: 'loggedSmells', breach: ctx.probeErrors.loggedSmells?.count >= 3 }] };
    let state = opened();
    for (let n = 1; n <= 3; n++) state = runHealthTick(state, { loggedSmells: { sources: { drain: { ok: true, records: null } } } }, [loggedSmell, alarm], 100 + n, { config }).state;
    expect(state.probeErrors.loggedSmells.count).toBe(3);
    expect(state.episodes['fixture-probe-alarm::loggedSmells'].status).toBe('open');
  });
  it('logged smells: malformed saved memory entry is dropped and the next tick folds normally', () => {
    const state = opened();
    state.loggedSmells['drain:bad:-'] = { lastHashes: null };
    const next = step(state, { drain: ok([rec(70)]) }, 70);
    expect(next.state.loggedSmells['drain:bad:-']).toBeUndefined();
    expect(next.state.loggedSmells[subject].sightings).toBe(4);
    expect(next.loggedSmellSkipped.invalidMemory).toBe(1);
    expect(clean(next.state, 110).state.probeErrors.loggedSmells).toBeUndefined();
  });
  it.each([0, -1, NaN, Infinity, 'bad'])('logged smells: invalid config value uses the default, returns a warning, and folds normally (%s)', bad => {
    const next = runHealthTick(undefined, { loggedSmells: { sources: { drain: ok([rec(0)]) } } }, [loggedSmell], 0,
      { config: { loggedSmellQuietMs: bad, loggedSmellPersistMs: bad } });
    expect(next.state.loggedSmells[subject].sightings).toBe(1);
    expect(next.warnings).toEqual(['logged-smells: config loggedSmellPersistMs invalid, default used', 'logged-smells: config loggedSmellQuietMs invalid, default used']);
    expect(next.state.probeErrors).toEqual({});
  });
  it.each(['corrupt', 'missing', 'container'].flatMap(c => ['open', 'flapping'].map(s => [c, s])))('logged smells: corrupt memory of an open episode followed by unreadable and degraded ticks earns no clean credit (%s %s)', (corruption, status) => {
    let state = opened();
    state.episodes[key].status = status;
    if (corruption === 'corrupt') state.loggedSmells[subject].lastHashes = null;
    if (corruption === 'missing') delete state.loggedSmells[subject];
    if (corruption === 'container') state.loggedSmells = [];
    for (const [now, mode] of [[100, 'hold'], [110, 'hold'], [120, 'degraded'], [130, 'clean'], [140, 'clean']]) {
      state = (mode === 'hold' ? hold(state, now) : mode === 'degraded' ? degraded(state, now) : clean(state, now)).state;
      expect(state.episodes[key]).toMatchObject({ status, cleanStreak: 0 });
    }
    const need = status === 'flapping' ? config.flapCloseAfter : 2;
    for (let n = 1; n < need; n++) {
      state = clean(state, 150 + n).state;
      expect(state.episodes[key]).toMatchObject({ status, cleanStreak: n });
    }
    expect(clean(state, 150 + need).state.episodes[key]).toBeUndefined();
  });
  it('logged smells: recovered subject that keeps logging stays a breach although its saved age is unknown', () => {
    let state = opened();
    delete state.loggedSmells[subject];
    state = clean(state, 100).state;
    for (const now of [120, 150, 180]) {
      state = step(state, { drain: ok([rec(now)]) }, now).state;
      expect(state.episodes[key]).toMatchObject({ status: 'open', cleanStreak: 0 });
      expect(state.loggedSmells[subject].recovered).toBe(true);
    }
  });
  it('logged smells: reopen adds a second outbox entry keyed by eventId', () => {
    const first = opened(), old = structuredClone(Object.values(first.loggedSmellOutbox)[0]);
    const closed = clean(clean(first, 100).state, 110).state;
    const reopened = step(closed, { drain: ok([rec(150), rec(180), rec(210)]) }, 210).state;
    expect(Object.keys(reopened.loggedSmellOutbox)).toHaveLength(2);
    expect(reopened.loggedSmellOutbox[old.eventId]).toEqual(old);
    for (const [id, entry] of Object.entries(reopened.loggedSmellOutbox)) expect(id).toBe(entry.eventId);
  });
  it('logged smells: the 201st reservation is saved and a backlog warning is returned', () => {
    const records = Array.from({ length: 200 }, (_, n) => [0, 30, 60].map(at => ({ ...rec(at), ref: `#${n}` }))).flat();
    const full = step(undefined, { drain: ok(records) }, 60).state;
    expect(Object.values(full.loggedSmellOutbox)).toHaveLength(200);
    const closed = clean(clean(full, 100).state, 110).state;
    const next = step(closed, { drain: ok([rec(150), rec(180), rec(210)]) }, 210);
    expect(Object.values(next.state.loggedSmellOutbox)).toHaveLength(201);
    expect(next.warnings).toContain('logged-smells: outbox-backlog 201');
    expect(clean(next.state, 220).warnings).not.toContain('logged-smells: outbox-backlog 201');
  });

  it.each([
    ['eventId format', e => { e.eventId = 'bad'; }], ['eventId map key', (_e, box, id) => { box['0'.repeat(16)] = box[id]; delete box[id]; }],
    ['eventId hash', e => { e.openedAt++; }], ['episodeKey', e => { e.episodeKey = 'other::'; }], ['episodeId', e => { e.episodeId = ''; }],
    ['openedAt', e => { e.openedAt = 300_101; }], ['status', e => { e.status = 'unknown'; }], ['attempts', e => { e.attempts = -1; }],
    ['nextAttemptAt', e => { e.nextAttemptAt = NaN; }], ['degradedLoggedAt', e => { e.degradedLoggedAt = -1; }],
    ['payload.kind', e => { e.payload.kind = 'other'; }], ['payload.detail.eventId', e => { e.payload.detail.eventId = 'bad'; }],
    ['payload.detail.episode', e => { e.payload.detail.episode = 'bad'; }], ['payload.detail.subject', e => { e.payload.detail.subject = 'other'; }],
  ])('logged smells: invalid outbox field %s drops the entry and rebuilds the open episode\'s reservation', (_field, corrupt) => {
    const state = opened(), original = structuredClone(Object.values(state.loggedSmellOutbox)[0]);
    corrupt(Object.values(state.loggedSmellOutbox)[0], state.loggedSmellOutbox, original.eventId);
    const next = clean(state, 70);
    expect(next.state.loggedSmellOutbox).toEqual({ [original.eventId]: original });
    expect(next.loggedSmellSkipped.invalidMemory).toBe(1);
    expect(next.warnings).toContainEqual(expect.stringContaining('invalid outbox entry'));
  });
  it('logged smells: corrupt reservation of a closed episode is dropped with a warning', () => {
    const state = clean(clean(opened(), 100).state, 110).state;
    Object.values(state.loggedSmellOutbox)[0].attempts = null;
    const next = clean(state, 120);
    expect(next.state.loggedSmellOutbox).toEqual({});
    expect(next.warnings).toContainEqual(expect.stringContaining('invalid outbox entry'));
  });
  it('logged smells: far-future nextAttemptAt is made due and the reservation kept', () => {
    const state = opened(), entry = Object.values(state.loggedSmellOutbox)[0];
    entry.nextAttemptAt = 9_000_000; entry.degradedLoggedAt = 1_000;
    const next = clean(state, 70);
    expect(next.state.loggedSmellOutbox[entry.eventId]).toEqual({ ...entry, nextAttemptAt: 70, degradedLoggedAt: 0 });
  });
  it('health section: pending event marker shown with a recommendation present, and pending line shown after the episode closed', () => {
    const state = opened();
    expect(renderHealthSection(state, { now: 120 }).join('\n')).toContain(`${state.episodes[key].recommendation} (event pending)`);
    const closed = clean(clean(state, 100).state, 110).state;
    expect(renderHealthSection(closed, { now: 60_060 }).join('\n')).toContain(`logged-smell events pending: 1 (oldest ${fmtAge(60_000)})`);
  });
  it('health section: oldest pending age comes from the smallest openedAt', () => {
    const state = opened();
    const later = step(clean(clean(state, 100).state, 110).state, { drain: ok([rec(150), rec(180), rec(210)]) }, 210).state;
    later.loggedSmellOutbox = Object.fromEntries(Object.entries(later.loggedSmellOutbox).reverse());
    expect(renderHealthSection(later, { now: 120_060 }).join('\n')).toContain(`logged-smell events pending: 2 (oldest ${fmtAge(120_000)})`);
  });
  it('health section: held legacy outbox reservation with missing opening metadata reports unknown age', () => {
    const state = { ...emptyHealthState(), loggedSmellOutbox: {
      [key]: { eventId: 'e2c93d9a8821a458', status: 'pending', attempts: 3,
        payload: { kind: 'smell-persisting', detail: { eventId: 'e2c93d9a8821a458', episode: 'legacy-episode', subject } } },
    } };
    expect(renderHealthSection(state, { now: 1_000 }).join('\n')).toContain('logged-smell events pending: 1 (oldest unknown)');
  });

  it('logged smells: an unreadable stretch over loggedSmellQuietMs followed by valid lines continues the run (no reopen)', () => {
    let state = opened();
    for (const at of [80, 100, 120, 140]) state = hold(state, at).state;
    const next = step(state, { drain: ok([rec(150)]) }, 150);
    expect(next.state.loggedSmells[subject].firstAt).toBe(0);
    expect(next.state.episodes[key].cleanStreak).toBe(0);
    expect(next.transitions).toEqual([]);
  });
  it('logged smells: one held tick inside a readable gap over loggedSmellQuietMs starts a new run', () => {
    const next = step(hold(opened(), 70).state, { drain: ok([rec(120)]) }, 120);
    expect(next.state.loggedSmells[subject]).toMatchObject({ firstAt: 120, lastAt: 120, sightings: 1 });
  });
  it.each([false, true])('logged smells: last sighting 00:00, unreadable through 04:00, recovered records at 01:00 and 04:00 stay one run (subject first seen on recovery: %s)', firstSeen => {
    const record = atMs => rec(atMs), midnight = 6 * HOUR;
    const production = (state, sources, now) => runHealthTick(state, { loggedSmells: { sources } }, [loggedSmell], now);
    let state = production(undefined, { drain: ok(firstSeen ? [] : Array.from({ length: 7 }, (_, n) => record(n * HOUR))) }, midnight).state;
    for (let m = 10; m <= 240; m += 10) state = production(state, { drain: { ok: false, reason: 'read-error' } }, midnight + m * MINUTE).state;
    const next = production(state, { drain: ok([record(midnight + HOUR), record(midnight + 4 * HOUR)]) }, midnight + 4 * HOUR);
    expect(next.state.loggedSmells[subject].firstAt).toBe(firstSeen ? midnight + HOUR : 0);
    expect(next.state.loggedSmells[subject].sightings).toBe(firstSeen ? 2 : 9);
    if (!firstSeen) expect(next.state.episodes[key]).toMatchObject({ status: 'open', cleanStreak: 0 });
    expect(next.transitions).toEqual([]);
  });

  it.each(['missing-dir', 'missing-file', 'read-error'])('logged smells: missing drain source holds open episode (%s)', reason => {
    const state = opened();
    const next = hold(state, 1_000, reason);
    expect(next.state.episodes[key]).toMatchObject({ status: 'open', cleanStreak: 0 });
    expect(next.evaluations[0].results[0]).toMatchObject({ breach: true, carried: true });
    expect(next.state.loggedSmells[subject]).toMatchObject({ firstAt: 0, lastAt: 60, held: true });
  });

  it('logged smells: partial-source failure moves only readable sources', () => {
    const state = opened();
    const next = step(state, { drain: { ok: false, reason: 'missing-dir' }, review: ok([rec(60, 'review'), rec(90, 'review'), rec(120, 'review')]) }, 120);
    expect(next.state.episodes[key].status).toBe('open');
    expect(next.state.episodes[`${loggedSmell.id}::review:enqueue-not-entering:#7747`].status).toBe('open');
    const cold = hold(step(undefined, { drain: ok([rec(0)]) }, 0).state, 120);
    expect(cold.state.episodes[key]).toBeUndefined();
  });

  it('logged smells: recovery needs two observed clean ticks', () => {
    const first = clean(opened(), 100);
    expect(first.state.episodes[key].cleanStreak).toBe(1);
    const carried = hold(first.state, 110);
    expect(carried.state.episodes[key].cleanStreak).toBe(0);
    const recovery = clean(carried.state, 120);
    expect(recovery.state.episodes[key].cleanStreak).toBe(1);
    const closed = clean(recovery.state, 130);
    expect(closed.state.episodes[key]).toBeUndefined();
    expect(closed.state.history.at(-1)).toMatchObject({ status: 'closed' });
  });

  it('logged smells: flapping episode held through outage, closes after flapCloseAfter observed clean ticks', () => {
    let state = opened();
    state.episodes[key].status = 'flapping';
    for (let i = 0; i < 11; i++) state = clean(state, 100 + i).state;
    expect(state.episodes[key].cleanStreak).toBe(11);
    state = hold(state, 120).state;
    expect(state.episodes[key]).toMatchObject({ status: 'flapping', cleanStreak: 0 });
    for (let i = 0; i < 11; i++) state = clean(state, 130 + i).state;
    expect(state.episodes[key].status).toBe('flapping');
    expect(clean(state, 150).state.episodes[key]).toBeUndefined();
  });

  it('logged smells: undefined probe moves no episode', () => {
    const prev = opened();
    const next = step(prev, undefined, 1_000);
    expect(next.state.episodes).toEqual(prev.episodes);
    expect(next.state.loggedSmells).toEqual(prev.loggedSmells);
    expect(next.transitions).toEqual([]);
  });

  it('logged smells: outbox reservation on opened only', () => {
    const state = opened();
    const entry = Object.values(state.loggedSmellOutbox).find(e => e.episodeKey === key);
    expect(entry).toMatchObject({ status: 'pending', attempts: 0, eventId: expect.stringMatching(/^[a-f0-9]{16}$/),
      payload: { kind: 'smell-persisting', repo: 'unknown', pr: 7747, daemon: 'health-watch',
        detail: { eventId: entry.eventId, owner: 'drain', subject, firstAt: 0, lastAt: 60, sightings: 3, episode: state.episodes[key].id } } });
    expect(opened().loggedSmellOutbox[entry.eventId].eventId).toBe(entry.eventId);
    expect(step(state, { drain: ok([rec(70)]) }, 70).state.loggedSmellOutbox).toEqual(state.loggedSmellOutbox);
    const flap = step({ ...emptyHealthState(), opens: { [key]: [1, 2, 3] } }, { drain: ok([rec(0), rec(30), rec(60)]) }, 60);
    expect(flap.transitions[0].type).toBe('flapping');
    expect(flap.state.loggedSmellOutbox).toEqual({});
    for (const status of ['published']) {
      const prev = opened();
      prev.loggedSmellOutbox[entry.eventId].status = status;
      expect(clean(clean(prev, 100).state, 110).state.loggedSmellOutbox).toEqual({});
    }
  });

  it('logged smells: notify never in every mode (opened, escalated, flapping, silence-expired, reminder), positive control still notifies', () => {
    // planActions distinguishes shadow from all other strings; these are the documented caller modes.
    for (const mode of ['shadow', 'live', 'active', 'notify', 'investigate', 'file']) {
      for (const type of ['opened', 'escalated', 'flapping', 'silence-expired', 'reminder']) {
        for (const severity of ['medium', 'high']) {
          const transition = { type, key, episode: { smell: loggedSmell.id, severity, tracked: null } };
          const actual = planActions([transition], { [loggedSmell.id]: loggedSmell }, { mode }).filter(p => p.kind === 'notify');
          if (severity === 'medium') expect(actual).toEqual([]);
          else expect(actual).toEqual(planActions([transition], { [loggedSmell.id]: { ...loggedSmell, notify: undefined } }, { mode }).filter(p => p.kind === 'notify'));
        }
        const control = { type, key: 'control', episode: { smell: operatorHoldSmell.id, severity: 'high', tracked: null } };
        expect(planActions([control], { [operatorHoldSmell.id]: operatorHoldSmell }, { mode })).toContainEqual(expect.objectContaining({ kind: 'notify', suppressed: null }));
      }
    }
  });
});

it('logged smells: prunes a completed outbox entry whose episode already closed while publication was pending', () => {
  const subject = 'drain:tick-starved:-';
  const records = [0, 30, 60].map(atMs => ({ atMs, source: 'drain', smellId: 'tick-starved', ref: '-', line: '', lineHash: atMs.toString(16).padStart(12, '0') }));
  const prior = runHealthTick(undefined, { loggedSmells: { sources: { drain: { ok: true, records } } } }, [loggedSmell], 60,
    { config: { loggedSmellPersistMs: 60, loggedSmellQuietMs: 40 } }).state;
  Object.values(prior.loggedSmellOutbox)[0].status = 'published';
  delete prior.episodes[`${loggedSmell.id}::${subject}`];
  expect(runHealthTick(prior, {}, [loggedSmell], 1_000).state.loggedSmellOutbox).toEqual({});
});
