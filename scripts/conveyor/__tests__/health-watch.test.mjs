/**
 * @file scripts/conveyor/__tests__/health-watch.test.mjs
 * @description #4077 (health daemon slice 1) — the IO shell's own pure-ish probe helpers, exercised over real
 *   temp dirs (node:fs mkdtempSync), plus one end-to-end `tick()` run against a forced lane-starvation fixture.
 *   `tick()` also reads the real GitHub App status file from the home dir — read-only, harmless, left alone.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, appendFileSync, mkdirSync, readdirSync, readFileSync, existsSync, utimesSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { EventEmitter } from 'node:events';

import {
  probeDaemonLogs, probeLeases, probeSelfSync, probeLanePools, tick, healthSectionLines, healthDir,
  probeDaemonStatus, daemonNameForLabel, runTickWithWatchdog, probeAuthExpiredSessions, probeAgents,
  probePrs, probeStaleState, probeMergedPrs, probeProcesses, probeMachineLoad, probeGhShimLanes,
  probeBgIsolationStalls, probeUntrackedBacklogCards, persistGhSpend, breakthroughEmergency, isRepeatAlert,
  resolveLaneScanTarget, resolveTickWatchdogLimit,
  probeLoggedSmells, persistLoggedSmellEvents, scanLoggedSmellEvents,
} from '../health-watch.mjs';
import { decideDelivery, DEFAULT_QUIET_SETTINGS } from '../../lib/quiet-hours.mjs';
import { replay, unacknowledged, publishAttention, diffFeed, sidecarsOf, REPORT_KINDS, GATE_KINDS } from '../../operations/needs-you-feed.mjs';
import { sweepReviewTmp, probeDiskSpace } from '../review-tmp-health.mjs';
import diskSpaceSmell from '../health-smells/disk-space.mjs';
import redTeamPendingSmell from '../health-smells/red-team-pending-overdue.mjs';
import { emptyHealthState, stepEpisodes, runHealthTick } from '../health-watch-core.mjs';
import loggedSmell, { parseLoggedSmells } from '../health-smells/logged-smell-persisting.mjs';

vi.mock('../review-tmp-health.mjs', async original => {
  const real = await original();
  return { ...real, sweepReviewTmp: vi.fn(real.sweepReviewTmp), probeDiskSpace: vi.fn(real.probeDiskSpace) };
});


// Keep the shell, persistence and real detector registry intact; supply deterministic probe results
// at the core boundary and intercept the OS transport so regression runs never ping the operator.
const episodeReplay = vi.hoisted(() => ({ probes: null, send: vi.fn(() => ({ ok: true })) }));
vi.mock('../health-watch-core.mjs', async (original) => {
  const real = await original();
  return { ...real, runHealthTick: (state, probes, smells, ...args) =>
    real.runHealthTick(state, episodeReplay.probes ?? probes, smells.map((s) => s.id === 'daemon-build-stale'
      // Keep the real detector, with a healthy host fixture independent of local daemon state.
      ? { ...s, evaluate: (probes, ctx) => s.evaluate(probes, { ...ctx, io: {
        listStates: () => [{ cloneKey: 'fixture-daemon', raw: JSON.stringify({ adopted: { mainSha: 'a'.repeat(40) } }) }],
        mergesSince: () => [],
      } }) }
      : s), ...args) };
});
vi.mock('../branch-sync.mjs', async (original) => ({
  ...await original(), notifyDesktopChecked: episodeReplay.send,
}));

const sealTestRoot = vi.hoisted(() => ({ path: null }));
vi.mock('../health-watch-section.mjs', async original => {
  const real = await original();
  return { ...real, healthDir: root => real.healthDir(root ?? sealTestRoot.path ?? undefined) };
});
vi.mock('../needs-you-feed-job.mjs', () => ({ superviseNeedsYouFeed: vi.fn(() => ({ enqueued: false })) }));
const cardBatchSeal = vi.hoisted(() => vi.fn(() => []));
vi.mock('../../operations/card-batch-seal-io.mjs', () => ({ sealDueBatches: cardBatchSeal }));

let dir;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'health-watch-test-')); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

describe('tick() — Claude auth expired NEEDS-YOU delivery', () => {
  const start = Date.parse('2026-11-07T01:52:00Z');
  const key = 'claude-auth-expired::claude-auth';
  const sessions = [
    { name: 'ci-heal-6469', startedAt: Date.parse('2026-11-07T00:13:54Z') },
    { name: 'ci-heal-6472', startedAt: Date.parse('2026-11-07T00:14:07Z') },
    { name: 'fix-6467', startedAt: Date.parse('2026-11-07T01:49:00Z') },
    { name: 'ci-heal-6469', startedAt: Date.parse('2026-11-07T01:51:00Z') },
  ];
  afterEach(() => { episodeReplay.probes = null; episodeReplay.send.mockClear(); });
  const setup = () => {
    const flags = { 'state-root': join(dir, 'state'), 'logs-dir': join(dir, 'logs'),
      'lock-root': join(dir, 'locks'), 'self-sync-dir': join(dir, 'sync'),
      'no-gh': true, 'no-diagnose': true };
    for (const name of ['logs-dir', 'lock-root', 'self-sync-dir']) mkdirSync(flags[name], { recursive: true });
    const publishNeedsYou = vi.fn();
    const run = (rows = sessions, offset = 0, extra = {}) => {
      episodeReplay.probes = { authExpired: rows };
      return tick({ ...flags, now: new Date(start + offset).toISOString(), ...extra }, { publishNeedsYou });
    };
    return { run, publishNeedsYou, statePath: join(healthDir(flags['state-root']), 'state.json') };
  };

  it('replays the four real sessions and publishes once across two ticks and a later reminder', async () => {
    const { run, publishNeedsYou } = setup();
    const first = await run();
    expect(first.transitions).toContainEqual({ type: 'opened', key });
    expect(publishNeedsYou).toHaveBeenCalledTimes(1);
    expect(publishNeedsYou.mock.calls[0][0]).toEqual({
      key, repo: 'health-watch', kind: 'claude-auth-expired', pr: 0, head: `${key}:${start}`,
      reason: 'Claude login expired — re-login', title: 'Claude login expired — re-login (run /login)',
      at: new Date(start).toISOString(),
    });
    await run(sessions, 60_000);
    const later = 5 * 3_600_000;
    await run(sessions.map(s => ({ ...s, startedAt: s.startedAt + later })), later);
    expect(publishNeedsYou).toHaveBeenCalledTimes(1);
  });

  it('does not publish for a single blip session', async () => {
    const { run, publishNeedsYou } = setup();
    const result = await run(sessions.slice(-1));
    expect(result.transitions).not.toContainEqual({ type: 'opened', key });
    expect(publishNeedsYou).not.toHaveBeenCalled();
  });

  it('publishes a new feed identity after recovery and reopening', async () => {
    const { run, publishNeedsYou } = setup();
    await run();
    expect((await run([], 1_000)).transitions).toContainEqual({ type: 'closed', key });
    await run(sessions, 2_000);
    expect(publishNeedsYou).toHaveBeenCalledTimes(2);
    expect(publishNeedsYou.mock.calls.map(([item]) => item.head)).toEqual([`${key}:${start}`, `${key}:${start + 2_000}`]);
  });

  it('reports the proposed item in dry-run without publishing or persisting', async () => {
    const { run, publishNeedsYou, statePath } = setup();
    const result = await run(sessions, 0, { 'dry-run': true });
    expect(publishNeedsYou).not.toHaveBeenCalled();
    expect(episodeReplay.send).not.toHaveBeenCalled();
    expect(existsSync(statePath)).toBe(false);
    expect(result.notifications).toContainEqual(expect.objectContaining({
      key, channel: 'needs-you', dryRun: true,
      item: expect.objectContaining({ head: `${key}:${start}`, reason: 'Claude login expired — re-login' }),
    }));
  });

  it('honors no-notify for both delivery channels', async () => {
    const { run, publishNeedsYou } = setup();
    const result = await run(sessions, 0, { 'no-notify': true });
    expect(publishNeedsYou).not.toHaveBeenCalled();
    expect(episodeReplay.send).not.toHaveBeenCalled();
    expect(result.notifications).toEqual([]);
  });

  it('logs a rejected publication and completes the tick', async () => {
    const { run, publishNeedsYou } = setup();
    publishNeedsYou.mockRejectedValueOnce(new Error('feed unavailable'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const result = await run();
      expect(publishNeedsYou).toHaveBeenCalledTimes(1);
      expect(log).toHaveBeenCalledWith(expect.stringContaining('feed unavailable'));
      expect(result.notifications).toContainEqual(expect.objectContaining({ channel: 'needs-you', ok: false, error: 'feed unavailable' }));
    } finally { log.mockRestore(); }
  });

  it('retries a rejected publication on the next tick and then stops', async () => {
    const { run, publishNeedsYou } = setup();
    publishNeedsYou.mockRejectedValueOnce(new Error('feed unavailable'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await run();
      await run();
      await run();
      expect(publishNeedsYou).toHaveBeenCalledTimes(2);
    } finally { log.mockRestore(); }
  });

  it('keeps the published re-login alert open across a complete operator-queue feed refresh', async () => {
    // Real feed publisher + the exact refresh arguments runOnce uses: an event-only alert must survive a
    // refresh whose report does not mention it (the outage is owned by health-watch, not by the queue).
    const feedPath = join(dir, 'feed', 'needs-you-events.jsonl');
    const publish = item => publishAttention(item, { path: feedPath, now: start });
    episodeReplay.probes = { authExpired: sessions };
    await tick({ 'state-root': join(dir, 'state2'), 'logs-dir': join(dir, 'logs'), 'lock-root': join(dir, 'locks'),
      'self-sync-dir': join(dir, 'sync'), 'no-gh': true, 'no-diagnose': true, now: new Date(start).toISOString() },
    { publishNeedsYou: publish });
    const openKeys = JSON.parse(readFileSync(sidecarsOf(feedPath).state, 'utf8')).openKeys;
    expect(openKeys).toHaveLength(1);
    const refreshed = diffFeed(openKeys, [], start + 60_000, { incomplete: false, clearKinds: REPORT_KINDS, alsoClear: GATE_KINDS });
    expect(refreshed.lines.filter(l => l.startsWith('NEEDS-YOU-CLEARED'))).toEqual([]);
    expect(refreshed.openKeys).toEqual(openKeys);
  });

  it('does not retry a rejected publication once an active silence tracks the episode', async () => {
    const { run, publishNeedsYou, statePath } = setup();
    publishNeedsYou.mockRejectedValueOnce(new Error('feed unavailable'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await run();
      writeFileSync(join(dirname(statePath), 'silences.json'), JSON.stringify([
        { smell: 'claude-auth-expired', subject: null, card: '1', expiresAt: start + 3_600_000 }]));
      await run();
      expect(publishNeedsYou).toHaveBeenCalledTimes(1);
    } finally { log.mockRestore(); }
  });
});

describe('lane scan cache target isolation', () => {
  it.each([
    { flags: {}, fixtureTick: false, allowed: true },
    { flags: { 'dry-run': true }, fixtureTick: false, allowed: false },
    { flags: {}, fixtureTick: true, allowed: false },
    { flags: { 'ps-fixture': '/fixture/ps' }, fixtureTick: false, allowed: false },
    { flags: { 'machine-load-fixture': '/fixture/load' }, fixtureTick: false, allowed: false },
    { flags: { 'future-fixture': '/fixture/new' }, fixtureTick: false, allowed: false },
    { flags: { 'state-root': '/fixture/state' }, fixtureTick: true, allowed: true },
    { flags: { 'state-root': '/fixture/state', 'dry-run': true }, fixtureTick: true, allowed: true },
    { flags: { 'state-root': '/fixture/state', 'ps-fixture': '/fixture/ps' }, fixtureTick: true, allowed: true },
  ])('resolves flags=$flags fixtureTick=$fixtureTick to cache allowed=$allowed', ({ flags, fixtureTick, allowed }) => {
    expect(resolveLaneScanTarget(flags, '/resolved/health', fixtureTick)).toEqual({
      laneScanDir: allowed ? '/resolved/health' : null, laneScanWrite: allowed,
    });
  });

  it.each([false, true])('tick forwards the isolated cache target to collectGh (state root: %s)', async explicitRoot => {
    sealTestRoot.path = dir; // A stand-in for the host health dir, never the real host store.
    const collectGh = vi.fn(() => ({ probes: {}, errors: {} }));
    const budget = join(dir, 'budget.json');
    writeFileSync(budget, '{}');
    const flags = {
      'dry-run': true, 'force-gh': true, 'no-diagnose': true, 'no-investigate': true,
      'logs-dir': join(dir, 'logs'), 'lock-root': join(dir, 'locks'),
      'graphql-budget-fixture': budget, 'rest-budget-fixture': budget,
      ...(explicitRoot ? { 'state-root': join(dir, 'explicit-state') } : {}),
    };
    try {
      await tick(flags, { collectGh, collectInventory: () => ({}), smells: [] });
      expect(collectGh).toHaveBeenCalledTimes(1);
      expect(collectGh.mock.calls[0][0]).toMatchObject({
        laneScanDir: explicitRoot ? healthDir(flags['state-root']) : null,
        laneScanWrite: explicitRoot,
      });
    } finally { sealTestRoot.path = null; }
  }, 30_000);

  it('tick hands collectGh the PRs with an open red-team-pending-overdue episode', async () => {
    sealTestRoot.path = dir;
    const collectGh = vi.fn(() => ({ probes: {}, errors: {} }));
    const budget = join(dir, 'budget.json');
    writeFileSync(budget, '{}');
    const stateRoot = join(dir, 'episode-state');
    const hd = healthDir(stateRoot);
    mkdirSync(hd, { recursive: true });
    writeFileSync(join(hd, 'state.json'), JSON.stringify({ version: 1, episodes: {
      a: { key: 'a', smell: 'red-team-pending-overdue', subject: 'web-everything/web-everything#7@abc1234', status: 'open' },
      b: { key: 'b', smell: 'other-smell', subject: 'web-everything/web-everything#8@abc1234', status: 'open' },
    } }));
    const flags = {
      'dry-run': true, 'force-gh': true, 'no-diagnose': true, 'no-investigate': true,
      'logs-dir': join(dir, 'logs'), 'lock-root': join(dir, 'locks'), 'state-root': stateRoot,
      'graphql-budget-fixture': budget, 'rest-budget-fixture': budget,
    };
    try {
      await tick(flags, { collectGh, collectInventory: () => ({}), smells: [] });
      expect(collectGh.mock.calls[0][0].openRedTeamPrs).toEqual(['web-everything/web-everything#7']);
    } finally { sealTestRoot.path = null; }
  }, 30_000);
});

// ── probeDaemonLogs ──────────────────────────────────────────────────────────────────────────────────────────

describe('probeDaemonLogs', () => {
  it('bootstraps on the first read, then reads only the newly appended text incrementally', () => {
    const logsDir = join(dir, 'logs');
    mkdirSync(logsDir);
    const logPath = join(logsDir, 'foo-daemon.log');
    writeFileSync(logPath, 'foo-daemon: tick (1) — dispatched 1, refused 0\n');

    const first = probeDaemonLogs(logsDir, {});
    expect(first.samples.length).toBe(1);
    expect(first.samples[0].name).toBe('foo-daemon');
    expect(first.samples[0].bootstrap).toBe(true);
    expect(first.samples[0].text).toContain('tick (1)');

    appendFileSync(logPath, 'foo-daemon: tick (2) — dispatched 1, refused 0\n');
    const second = probeDaemonLogs(logsDir, first.cursors);
    expect(second.samples[0].bootstrap).toBe(false);
    expect(second.samples[0].text).toBe('foo-daemon: tick (2) — dispatched 1, refused 0\n');
    expect(second.samples[0].text).not.toContain('tick (1)');

    // Truncation/rotation (new size smaller than the recorded cursor) forces bootstrap again.
    writeFileSync(logPath, 'foo-daemon: tick (1) — dispatched 1, refused 0\n');
    const third = probeDaemonLogs(logsDir, second.cursors);
    expect(third.samples[0].bootstrap).toBe(true);
  });

  it('returns no samples for a missing logs dir', () => {
    expect(probeDaemonLogs(join(dir, 'nope'), {})).toEqual({ samples: [], cursors: {} });
  });
});

// ── probeLeases ──────────────────────────────────────────────────────────────────────────────────────────────

describe('probeLeases', () => {
  it('maps a reconcile-* owner to its bare log name when that name is registered', () => {
    const lockRoot = join(dir, 'locks');
    mkdirSync(join(lockRoot, 'lane-1'), { recursive: true });
    writeFileSync(join(lockRoot, 'lane-1', 'lock.json'), JSON.stringify({
      owner: 'Mac:123:reconcile-fix-dispatch-daemon', pid: process.pid, heartbeatAt: new Date('2026-09-25T10:00:00Z').toISOString(),
    }));
    const out = probeLeases(lockRoot, new Set(['fix-dispatch-daemon']));
    expect(out.length).toBe(1);
    expect(out[0].log).toBe('fix-dispatch-daemon');
    expect(out[0].role).toBe('reconcile-fix-dispatch-daemon');
    expect(out[0].pidAlive).toBe(true);
    expect(out[0].heartbeatAt).toBe(Date.parse('2026-09-25T10:00:00Z'));
  });

  it('maps a pass-daemon:<name> owner to the bare name', () => {
    const lockRoot = join(dir, 'locks');
    mkdirSync(join(lockRoot, 'lane-2'), { recursive: true });
    writeFileSync(join(lockRoot, 'lane-2', 'lock.json'), JSON.stringify({
      owner: 'Mac:1:pass-daemon:lease-reaper', pid: process.pid, heartbeatAt: new Date().toISOString(),
    }));
    const out = probeLeases(lockRoot, new Set(['lease-reaper']));
    expect(out.length).toBe(1);
    expect(out[0].log).toBe('lease-reaper');
    expect(out[0].role).toBe('pass-daemon:lease-reaper');
  });

  it('returns [] for a missing lock root', () => {
    expect(probeLeases(join(dir, 'nope'), new Set())).toEqual([]);
  });
});

// ── probeSelfSync ────────────────────────────────────────────────────────────────────────────────────────────

describe('probeSelfSync', () => {
  it('parses alerts.jsonl and rebuild.json times to ms', () => {
    const syncDir = join(dir, 'self-sync');
    mkdirSync(syncDir, { recursive: true });
    writeFileSync(join(syncDir, 'clone1.alerts.jsonl'), `${JSON.stringify({ at: '2026-09-25T10:00:00Z', kind: 'smoke-rejected', detail: { failed: 'gh' } })}\n`);
    writeFileSync(join(syncDir, 'clone1.rebuild.json'), JSON.stringify({ adopted: { at: '2026-09-25T10:05:00Z' }, rejected: null, quarantine: null, inProgress: null }));

    const out = probeSelfSync(syncDir);
    expect(out.length).toBe(1);
    expect(out[0].cloneKey).toBe('clone1');
    expect(out[0].alerts[0].kind).toBe('smoke-rejected');
    expect(out[0].alerts[0].at).toBe(Date.parse('2026-09-25T10:00:00Z'));
    expect(out[0].rebuild.adopted.at).toBe(Date.parse('2026-09-25T10:05:00Z'));
  });
});

// ── probeGhShimLanes ─────────────────────────────────────────────────────────────────────────────────────────

describe('probeGhShimLanes', () => {
  function writeShim(path, { throttleCli, realGh }) {
    mkdirSync(join(path, '..'), { recursive: true });
    writeFileSync(path, [
      '#!/usr/bin/env node',
      `const REAL_GH = ${JSON.stringify(realGh)};`,
      `const GH_THROTTLE_CLI = ${JSON.stringify(throttleCli)};`,
      '',
    ].join('\n'));
  }

  it('flags the legacy shared shim when its GH_THROTTLE_CLI is baked into a lane clone', () => {
    const root = join(dir, '.claude', 'github-app-token');
    writeShim(join(root, 'gh-shim', 'gh'), {
      realGh: '/opt/homebrew/bin/gh',
      throttleCli: join(dir, 'workspace', '.lanes', 'web-everything', 'lane-22', 'scripts', 'lib', 'gh-throttle.mjs'),
    });
    const out = probeGhShimLanes({ home: dir });
    expect(out).toHaveLength(1);
    expect(out[0].inLane).toBe(true);
    expect(out[0].throttleCli).toContain('lane-22');
  });

  it('scans every per-checkout gh-shim.d/<hash>/gh, not just the legacy shared one', () => {
    const root = join(dir, '.claude', 'github-app-token');
    writeShim(join(root, 'gh-shim.d', 'abc123', 'gh'), {
      realGh: '/opt/homebrew/bin/gh',
      throttleCli: join(dir, 'workspace', 'webeverything', 'scripts', 'lib', 'gh-throttle.mjs'),
    });
    writeShim(join(root, 'gh-shim.d', 'def456', 'gh'), {
      realGh: '/opt/homebrew/bin/gh',
      throttleCli: join(dir, 'workspace', '.lanes', 'web-everything', 'lane-9', 'scripts', 'lib', 'gh-throttle.mjs'),
    });
    const out = probeGhShimLanes({ home: dir });
    expect(out).toHaveLength(2);
    expect(out.find((s) => s.path.includes('abc123')).inLane).toBe(false);
    expect(out.find((s) => s.path.includes('def456')).inLane).toBe(true);
  });

  it('never flags a stable primary-checkout path', () => {
    const root = join(dir, '.claude', 'github-app-token');
    writeShim(join(root, 'gh-shim.d', 'stable', 'gh'), {
      realGh: '/opt/homebrew/bin/gh',
      throttleCli: join(dir, 'workspace', 'webeverything', 'scripts', 'lib', 'gh-throttle.mjs'),
    });
    const out = probeGhShimLanes({ home: dir });
    expect(out).toHaveLength(1);
    expect(out[0].inLane).toBe(false);
  });

  it('returns [] when no shim has ever been written', () => {
    expect(probeGhShimLanes({ home: dir })).toEqual([]);
  });
});

// ── probeUntrackedBacklogCards ───────────────────────────────────────────────────────────────────────────────

describe('probeUntrackedBacklogCards (#4317)', () => {
  const NOW = Date.parse('2026-09-28T12:00:00Z');
  const AGED_MTIME = NOW - 30 * 60_000; // 30 min ago — past the default 15-min agedMs
  const FRESH_MTIME = NOW - 2 * 60_000; // 2 min ago — still inside a normal filing pipeline's own commit window

  it('flags an aged untracked hash-id backlog card in a known clone root', () => {
    const root = join(dir, 'wev-review-daemon');
    const exec = (cmd, args) => {
      expect(args).toEqual(['-C', root, 'status', '--porcelain', '--untracked-files=all', '--', 'backlog']);
      return '?? backlog/x3u9t41-file-the-prevention-guard.md\n';
    };
    const stat = () => ({ mtimeMs: AGED_MTIME });
    const out = probeUntrackedBacklogCards({ roots: [root], exec, stat, now: NOW });
    expect(out).toEqual([{ cloneRoot: root, rel: 'backlog/x3u9t41-file-the-prevention-guard.md', mtimeMs: AGED_MTIME }]);
  });

  it('does NOT flag a card younger than agedMs — a normal filing pipeline is still mid-commit', () => {
    const root = join(dir, 'wev-review-daemon');
    const exec = () => '?? backlog/x3u9t41-file-the-prevention-guard.md\n';
    const stat = () => ({ mtimeMs: FRESH_MTIME });
    expect(probeUntrackedBacklogCards({ roots: [root], exec, stat, now: NOW })).toEqual([]);
  });

  it('ignores a TRACKED or MODIFIED backlog entry — only an untracked (`??`) hash-id card counts', () => {
    const root = join(dir, 'wev-review-daemon');
    const exec = () => ' M backlog/0100-something.md\n?? backlog/not-a-hash-id.md\n';
    const stat = () => ({ mtimeMs: AGED_MTIME });
    expect(probeUntrackedBacklogCards({ roots: [root], exec, stat, now: NOW })).toEqual([]);
  });

  it('skips a clone root that is gone or not a real git checkout, never throwing', () => {
    const exec = () => { throw new Error('fatal: not a git repository'); };
    expect(probeUntrackedBacklogCards({ roots: [join(dir, 'gone')], exec, now: NOW })).toEqual([]);
  });

  it('scans every known clone root independently', () => {
    const rootA = join(dir, 'wev-review-daemon');
    const rootB = join(dir, 'wev-merge-daemon');
    const exec = (cmd, args) => (args[1] === rootA ? '?? backlog/x1111a1-a.md\n' : '?? backlog/x2222b2-b.md\n');
    const stat = () => ({ mtimeMs: AGED_MTIME });
    const out = probeUntrackedBacklogCards({ roots: [rootA, rootB], exec, stat, now: NOW });
    expect(out).toHaveLength(2);
    expect(out.map((c) => c.cloneRoot).sort()).toEqual([rootA, rootB].sort());
  });
});

// ── probeLanePools ───────────────────────────────────────────────────────────────────────────────────────────

describe('probeLanePools', () => {
  it('picks the LAST checked/health line even when trailing content after it is truncated', () => {
    const logsDir = join(dir, 'logs');
    mkdirSync(logsDir, { recursive: true });
    const lines = [
      `${JSON.stringify({ checked: true, health: { total: 2, leased: 1, acquirable: 1, dirtyUnleased: 0 } })}`,
      `${JSON.stringify({ checked: true, health: { total: 2, leased: 2, acquirable: 0, dirtyUnleased: 0 } })}`,
      '{"plan":[{"lane":1,"acti', // truncated trailing garbage — must not match or confuse the regex
    ].join('\n');
    writeFileSync(join(logsDir, 'lane-pool-health-watch-we.log'), lines);

    const out = probeLanePools(logsDir);
    expect(out.length).toBe(1);
    expect(out[0].repo).toBe('we');
    expect(out[0].health.acquirable).toBe(0); // the LAST line's value, not the first
    expect(out[0].health.leased).toBe(2);
  });

  it('skips a repo with no lane-pool-health-watch log', () => {
    expect(probeLanePools(join(dir, 'empty'))).toEqual([]);
  });
});

// ── probeAuthExpiredSessions — live incident, night of 2026-09-25/26 ET ─────────────────────────────────────
describe('probeAuthExpiredSessions', () => {
  const bgAgent = (over = {}) => ({ name: 'ci-heal-2711', kind: 'background', cwd: '/x/dispatch/abc', sessionId: 's-1', startedAt: '2026-09-26T10:53:00.000Z', ...over });

  it('flags a background session the injected reader confirms auth-expired, carrying its own startedAt', () => {
    const readInfo = () => ({ authExpired: true, reason: 'claude-auth' });
    const out = probeAuthExpiredSessions([bgAgent()], { readInfo });
    expect(out).toEqual([{ name: 'ci-heal-2711', startedAt: Date.parse('2026-09-26T10:53:00.000Z') }]);
  });

  it('never flags a session the reader clears, or one that throws', () => {
    expect(probeAuthExpiredSessions([bgAgent()], { readInfo: () => ({ authExpired: false, reason: 'no-signal' }) })).toEqual([]);
    expect(probeAuthExpiredSessions([bgAgent()], { readInfo: () => { throw new Error('unreadable'); } })).toEqual([]);
    expect(probeAuthExpiredSessions([bgAgent()], { readInfo: () => null })).toEqual([]);
  });

  it('skips a non-background row (interactive terminal session), or one missing cwd/sessionId, without calling the reader', () => {
    let called = false;
    const readInfo = () => { called = true; return { authExpired: true }; };
    probeAuthExpiredSessions([{ ...bgAgent(), kind: 'interactive' }], { readInfo });
    probeAuthExpiredSessions([{ ...bgAgent(), cwd: undefined }], { readInfo });
    probeAuthExpiredSessions([{ ...bgAgent(), sessionId: undefined }], { readInfo });
    expect(called).toBe(false);
  });

  it('empty/non-array input is never a guess', () => {
    expect(probeAuthExpiredSessions(undefined)).toEqual([]);
    expect(probeAuthExpiredSessions([])).toEqual([]);
  });

  it('probeAgents itself carries cwd/sessionId through — what this probe needs to resolve a transcript', () => {
    const exec = () => JSON.stringify([{ name: 'ci-heal-2711', state: 'blocked', kind: 'background', startedAt: '2026-09-26T10:53:00.000Z', cwd: '/x', sessionId: 's-1' }]);
    expect(probeAgents({ exec })).toEqual([{ name: 'ci-heal-2711', state: 'blocked', kind: 'background', startedAt: '2026-09-26T10:53:00.000Z', cwd: '/x', sessionId: 's-1', status: null, waitingFor: null, pid: null }]);
  });

  it('probeAgents carries an integer pid through (#4068 live-process-stale-transcript), never a non-integer', () => {
    const exec = () => JSON.stringify([{ name: 'a', kind: 'background', pid: 4242 }, { name: 'b', kind: 'background', pid: '17' }]);
    expect(probeAgents({ exec }).map((a) => a.pid)).toEqual([4242, null]);
  });
});

// ── probeBgIsolationStalls — #x9fbg1x, live incident fix-2748/fix-2770, 2026-09-26 ────────────────────────────
describe('probeBgIsolationStalls', () => {
  const stuckAgent = (over = {}) => ({
    name: 'fix-2748', kind: 'background', state: 'blocked', status: 'waiting', waitingFor: 'permission prompt',
    startedAt: '2026-09-26T18:00:00.000Z', cwd: '/x/dispatch/f6b254c8', sessionId: '03bd61b3-…', ...over,
  });

  it('confirms a stuck-on-permission-prompt session the injected reader confirms is the EnterWorktree guard', () => {
    const readInfo = () => ({ stall: true, evidence: 'Call EnterWorktree first…' });
    const out = probeBgIsolationStalls([stuckAgent()], { readInfo });
    expect(out).toEqual([{
      name: 'fix-2748', sessionId: '03bd61b3-…', cwd: '/x/dispatch/f6b254c8',
      startedAt: Date.parse('2026-09-26T18:00:00.000Z'), evidence: 'Call EnterWorktree first…',
    }]);
  });

  it('never flags a session the reader clears, or one that throws', () => {
    expect(probeBgIsolationStalls([stuckAgent()], { readInfo: () => ({ stall: false, reason: 'no-signal' }) })).toEqual([]);
    expect(probeBgIsolationStalls([stuckAgent()], { readInfo: () => { throw new Error('unreadable'); } })).toEqual([]);
    expect(probeBgIsolationStalls([stuckAgent()], { readInfo: () => null })).toEqual([]);
  });

  it('never even calls the reader for a session not already stuck on a permission prompt — cheap by construction', () => {
    let called = false;
    const readInfo = () => { called = true; return { stall: true }; };
    probeBgIsolationStalls([stuckAgent({ state: 'working', status: 'busy', waitingFor: null })], { readInfo });
    probeBgIsolationStalls([stuckAgent({ kind: 'interactive' })], { readInfo });
    expect(called).toBe(false);
  });

  it('empty/non-array input is never a guess', () => {
    expect(probeBgIsolationStalls(undefined)).toEqual([]);
    expect(probeBgIsolationStalls([])).toEqual([]);
  });

  // #xrv69j6 — `status`/`waitingFor` carried through too: the real shape `claude agents --json` reports for a
  // session blocked on Claude Code's own unanswerable permission prompt (live case: `fix-2735`), and the
  // `dispatch-permission-stall` health smell's only input.
  it('probeAgents carries status/waitingFor through — the dispatch-permission-stall smell\'s own input', () => {
    const exec = () => JSON.stringify([{ name: 'fix-2735', state: 'blocked', status: 'waiting', waitingFor: 'permission prompt', kind: 'background', startedAt: '2026-09-26T17:28:00.000Z', cwd: '/x', sessionId: 's-2' }]);
    const [row] = probeAgents({ exec });
    expect(row.status).toBe('waiting');
    expect(row.waitingFor).toBe('permission prompt');
  });
});

// ── probeProcesses / probeMachineLoad — machine-overload's own inputs (#4075 continuation, card xzdgabp) ─────

describe('probeProcesses', () => {
  it('shells `ps -Ao pid,ppid,pcpu,etime,command` and parses it via parsePsOutput', () => {
    const exec = (cmd, args) => {
      expect(cmd).toBe('ps');
      expect(args).toEqual(['-Ao', 'pid,ppid,pcpu,etime,command']);
      return '  PID  PPID %CPU     ELAPSED COMMAND\n    1     0   0.0  01:00:00 /sbin/launchd\n';
    };
    expect(probeProcesses({ exec })).toEqual([{ pid: 1, ppid: 0, pcpu: 0, etime: '01:00:00', command: '/sbin/launchd' }]);
  });
});

describe('probeMachineLoad', () => {
  it('normalizes os.loadavg() + core count into {load1,load5,load15,cpuCount}', () => {
    const out = probeMachineLoad({ getLoadAvg: () => [293, 210, 90], getCpuCount: () => 8 });
    expect(out).toEqual({ load1: 293, load5: 210, load15: 90, cpuCount: 8 });
  });

  it('never reports a zero/negative core count (would divide-by-zero downstream)', () => {
    expect(probeMachineLoad({ getLoadAvg: () => [1, 1, 1], getCpuCount: () => 0 }).cpuCount).toBe(1);
  });
});

// ── tick() end-to-end: the machine-overload incident fixture (#4075 continuation, card xzdgabp) ─────────────
//    Reproduces the LIVE incident (2026-09-26 ~10:34-10:55 ET) via `--ps-fixture`/`--machine-load-fixture` — no
//    load generator is ever run to test this smell.

describe('tick() — machine-overload: normal snapshot never opens, the incident fixture does', () => {
  const psFixture = (dir2, copies) => {
    const path = join(dir2, 'xzdgabp-ps-fixture.txt');
    const lines = ['  PID  PPID %CPU     ELAPSED COMMAND', '    1     0   0.0  05-01:00:00 /sbin/launchd'];
    let pid = 25000;
    for (let i = 0; i < copies; i += 1) {
      const scriptPid = pid++;
      const nodePid = pid++;
      lines.push(`${scriptPid}     1  92.0       00:19:40 /bin/sh /Users/nicolasgilbert/workspace/webeverything/scratchpad/spawn-hog2.sh`);
      lines.push(`${nodePid} ${scriptPid}  98.0       00:00:02 node -e 1`);
    }
    writeFileSync(path, lines.join('\n'));
    return path;
  };
  const loadFixture = (dir2, load1, cpuCount) => {
    const path = join(dir2, 'xzdgabp-load-fixture.json');
    writeFileSync(path, JSON.stringify({ load1, load5: load1, load15: load1, cpuCount }));
    return path;
  };

  it('a normal-load snapshot never opens an episode (2 ticks)', async () => {
    const stateRoot = join(dir, 'state-normal');
    const flags = {
      'state-root': stateRoot, 'logs-dir': join(dir, 'logs-normal'), 'lock-root': join(dir, 'locks-normal'),
      'self-sync-dir': join(dir, 'sync-normal'), 'no-gh': true, 'no-diagnose': true,
      'ps-fixture': psFixture(dir, 0), 'machine-load-fixture': loadFixture(dir, 1.2, 8),
    };
    mkdirSync(flags['logs-dir'], { recursive: true });
    mkdirSync(flags['lock-root'], { recursive: true });
    mkdirSync(flags['self-sync-dir'], { recursive: true });

    const first = await tick(flags);
    const second = await tick(flags);
    expect(first.transitions.find((t) => t.key.startsWith('machine-overload'))).toBeUndefined();
    expect(second.transitions.find((t) => t.key.startsWith('machine-overload'))).toBeUndefined();
    expect(second.section.join('\n')).not.toContain('machine-overload');
  });

  it('opens exactly one machine-overload episode after 2 ticks of the incident fixture, naming the culprit', async () => {
    const stateRoot = join(dir, 'state-incident');
    const flags = {
      'state-root': stateRoot, 'logs-dir': join(dir, 'logs-incident'), 'lock-root': join(dir, 'locks-incident'),
      'self-sync-dir': join(dir, 'sync-incident'), 'no-gh': true, 'no-diagnose': true,
      'ps-fixture': psFixture(dir, 50), 'machine-load-fixture': loadFixture(dir, 293, 8),
    };
    mkdirSync(flags['logs-dir'], { recursive: true });
    mkdirSync(flags['lock-root'], { recursive: true });
    mkdirSync(flags['self-sync-dir'], { recursive: true });

    const first = await tick(flags);
    expect(first.transitions.find((t) => t.type === 'opened' && t.key.startsWith('machine-overload'))).toBeUndefined();

    const second = await tick(flags);
    const opens = second.transitions.filter((t) => t.type === 'opened' && t.key.startsWith('machine-overload'));
    expect(opens.length).toBe(1);
    // Notified even in shadow mode — approved by an earlier operator decision; the Sun 2026-09-27
    // notify-list.mjs addition is additive and never demotes a sign already approved.
    expect(second.plan.find((p) => p.kind === 'notify' && p.key === opens[0].key)?.suppressed).toBeFalsy();

    const episodesDir = join(healthDir(stateRoot), 'episodes');
    const report = readdirSync(episodesDir).find((f) => f.includes('machine-overload') && f.endsWith('.md'));
    expect(report).toBeTruthy();
    const text = readFileSync(join(episodesDir, report), 'utf8');
    expect(text).toContain('50 ×');
    expect(text).toContain('spawn-hog2.sh');
    expect(text).toContain('orphaned, parent launchd');
    expect(text).toContain('stop tree 25000');
  });
});

// ── tick() end-to-end: a forced lane-starvation fixture ─────────────────────────────────────────────────────

describe('tick() — forced lane-starvation fixture', () => {
  it('opens exactly one lane-starvation episode after 2 ticks (openAfter=2) and writes exactly one report', async () => {
    const stateRoot = join(dir, 'state');
    const logsDir = join(dir, 'logs');
    const lockRoot = join(dir, 'locks'); // empty on purpose: no leases → daemon-silent stays inert
    const syncDir = join(dir, 'self-sync'); // empty on purpose: no alerts → clone-stale stays inert
    mkdirSync(logsDir, { recursive: true });
    mkdirSync(lockRoot, { recursive: true });
    mkdirSync(syncDir, { recursive: true });

    writeFileSync(join(logsDir, 'lane-pool-health-watch-we.log'),
      `${JSON.stringify({ checked: true, health: { total: 2, leased: 2, acquirable: 0, dirtyUnleased: 0 } })}\n`);
    const fixLog = join(logsDir, 'fix-dispatch-daemon.log');
    writeFileSync(fixLog, [
      'fix-dispatch-daemon: tick (1) — dispatched 0, refused 3',
      'fix-dispatch-daemon: refused no-lane web-everything/web-everything PR #2661 — no free lane in the pool',
      'fix-dispatch-daemon: refused no-lane web-everything/web-everything PR #2662 — no free lane in the pool',
      'fix-dispatch-daemon: refused no-lane web-everything/web-everything PR #2663 — no free lane in the pool',
      '',
    ].join('\n'));

    const flags = {
      'state-root': stateRoot, 'logs-dir': logsDir, 'lock-root': lockRoot, 'self-sync-dir': syncDir,
      'no-gh': true, 'no-diagnose': true,
    };

    const first = await tick(flags);
    expect(first.transitions.find((t) => t.type === 'opened' && t.key.startsWith('lane-starvation'))).toBeUndefined();

    // A second no-lane tick block, appended — the incremental read of just the new lines.
    appendFileSync(fixLog, [
      'fix-dispatch-daemon: tick (2) — dispatched 0, refused 3',
      'fix-dispatch-daemon: refused no-lane web-everything/web-everything PR #2664 — no free lane in the pool',
      'fix-dispatch-daemon: refused no-lane web-everything/web-everything PR #2665 — no free lane in the pool',
      'fix-dispatch-daemon: refused no-lane web-everything/web-everything PR #2666 — no free lane in the pool',
      '',
    ].join('\n'));

    const second = await tick(flags);
    const laneStarvationOpens = second.transitions.filter((t) => t.type === 'opened' && t.key.startsWith('lane-starvation'));
    expect(laneStarvationOpens.length).toBe(1);

    const episodesDir = join(healthDir(stateRoot), 'episodes');
    const reportFiles = readdirSync(episodesDir).filter((f) => f.startsWith('') && f.includes('lane-starvation') && f.endsWith('.md'));
    expect(reportFiles.length).toBe(1);

    const lines = healthSectionLines({ stateRoot });
    expect(lines[0]).toContain('last health tick completed');
  });
});

describe('tick() — an episode that closes in the same tick its investigation findings landed (#4437)', () => {
  it('keeps the findings in the rewritten closed report, exactly once, and does not append them again', async () => {
    const stateRoot = join(dir, 'state');
    const logsDir = join(dir, 'logs');
    const lockRoot = join(dir, 'locks');
    const syncDir = join(dir, 'self-sync');
    for (const d of [logsDir, lockRoot, syncDir]) mkdirSync(d, { recursive: true });
    const poolLog = join(logsDir, 'lane-pool-health-watch-we.log');
    const fixLog = join(logsDir, 'fix-dispatch-daemon.log');
    const noLaneBlock = (n) => [
      `fix-dispatch-daemon: tick (${n}) — dispatched 0, refused 3`,
      ...[1, 2, 3].map((i) => `fix-dispatch-daemon: refused no-lane web-everything/web-everything PR #${2600 + n * 10 + i} — no free lane in the pool`),
      '',
    ].join('\n');
    writeFileSync(poolLog, `${JSON.stringify({ checked: true, health: { total: 2, leased: 2, acquirable: 0, dirtyUnleased: 0 } })}\n`);
    writeFileSync(fixLog, noLaneBlock(1));
    const flags = { 'state-root': stateRoot, 'logs-dir': logsDir, 'lock-root': lockRoot, 'self-sync-dir': syncDir, 'no-gh': true, 'no-diagnose': true };
    await tick(flags);
    appendFileSync(fixLog, noLaneBlock(2));
    await tick(flags);

    const hdir = healthDir(stateRoot);
    const mdName = readdirSync(join(hdir, 'episodes')).find((f) => f.includes('lane-starvation') && f.endsWith('.md'));
    const episodeId = mdName.replace(/\.md$/, '');
    // A running entry with no handle/session (so no real `claude` is ever invoked) whose findings are already recorded.
    mkdirSync(join(hdir, 'investigations'), { recursive: true });
    writeFileSync(join(hdir, 'investigations', 'ledger.json'), JSON.stringify([{
      episodeId, key: 'lane-starvation::lane-pool:we', smell: 'lane-starvation', subject: 'lane-pool:we',
      session: null, handle: null, startedAt: Date.now(), deadlineAt: Date.now() + 20 * 60_000, status: 'running',
    }]));
    writeFileSync(join(hdir, 'investigations', `${episodeId}.json`), JSON.stringify({
      recordedAt: '2026-09-28T12:00:00.000Z',
      evidence: [{ command: 'stale-state', output: 'ZZ-EVIDENCE-LINE' }],
      recommendation: { whatIsWrong: 'ZZ-WHAT-IS-WRONG', productChange: 'p', nextStep: 'n' },
    }));

    // Healthy again: three clean ticks (closeAfter) — the last one closes the episode and rewrites its report.
    writeFileSync(poolLog, `${JSON.stringify({ checked: true, health: { total: 10, leased: 1, acquirable: 9, dirtyUnleased: 0 } })}\n`);
    appendFileSync(fixLog, 'fix-dispatch-daemon: tick (3) — dispatched 3, refused 0\n');
    let closed = null;
    for (let i = 1; i <= 6 && !closed; i += 1) {
      const t = await tick({ ...flags, now: new Date(Date.now() + i * 2 * 3_600_000).toISOString() });
      closed = t.transitions.find((x) => x.type === 'closed' && x.key.startsWith('lane-starvation')) ?? null;
    }
    expect(closed).not.toBeNull();
    const report = () => readFileSync(join(hdir, 'episodes', mdName), 'utf8');
    expect(report().match(/## Agent investigation/g)).toHaveLength(1);
    expect(report().match(/ZZ-WHAT-IS-WRONG/g)).toHaveLength(1);
    expect(report().match(/ZZ-EVIDENCE-LINE/g)).toHaveLength(1);
    expect(JSON.parse(readFileSync(join(hdir, 'investigations', 'ledger.json'), 'utf8'))[0].reportedAt).toBeTruthy();

    await tick({ ...flags, now: new Date(Date.now() + 20 * 3_600_000).toISOString() });
    expect(report().match(/## Agent investigation/g)).toHaveLength(1);
  });
});

// ── probeDaemonStatus (the declared #4067 daemon-status read as the daemon inventory) ───────────────────────

describe('probeDaemonStatus', () => {
  it('maps launchd labels to the log names the smells key on', () => {
    expect(daemonNameForLabel('com.we.fix-dispatch-daemon')).toBe('fix-dispatch-daemon');
    expect(daemonNameForLabel('com.we.conveyor-pass-daemon.merge-orphan-sweep')).toBe('merge-orphan-sweep');
    expect(daemonNameForLabel('com.plateau.drain-daemon')).toBe('plateau-drain-daemon');
  });

  it('turns assessed daemon-status rows into lease rows, with the drain judged on its newest activity', () => {
    const collect = () => ({ observedAt: 'x', daemons: [] });
    const assess = () => ({ daemons: [
      { name: 'com.we.review-daemon', readable: true, running: true, kind: 'review-daemon', state: 'alive',
        lease: { entry: { pid: 42, heartbeatAt: '2026-09-25T15:00:00.000Z' } }, tick: { found: true, logMtimeMs: Date.parse('2026-09-25T15:01:00.000Z') } },
      { name: 'com.plateau.drain-daemon', readable: true, running: true, kind: 'drain-daemon', state: 'alive', lease: { entry: null },
        tick: { found: true, at: '2026-09-25T15:17:31.332Z', lastActivityAt: '2026-09-25T15:37:21.553Z' } },
      { name: 'com.we.broken', readable: false, running: false },
    ] });
    const rows = probeDaemonStatus({ collect, assess });
    expect(rows.map((r) => r.log)).toEqual(['review-daemon', 'plateau-drain-daemon']);
    expect(rows[0]).toMatchObject({ pid: 42, pidAlive: true, heartbeatAt: Date.parse('2026-09-25T15:00:00.000Z') });
    expect(rows[1].lastActivityAt).toBe(Date.parse('2026-09-25T15:37:21.553Z'));
    expect(rows[1].heartbeatAt).toBeNull();
  });

  // 2026-09-27 — root cause of the live `daemon-silent` false-positive FLAPPING on `merge-orphan-sweep` (open
  // 36h+): that pass's log lives in its own dedicated clone (`wev-merge-daemon`, #3383's daemon split), never
  // under this watch's single `defaultLogsDir()`, so `daemon-silent.mjs` always fell back to a synthetic memory
  // that hardcoded a 2-minute interval regardless of the daemon's real (15-minute) cadence. Carrying
  // `DAEMON_MANIFEST`'s own interval on the lease lets that fallback scale its threshold correctly — see
  // `daemon-silent.mjs`'s own use of `lease.intervalMs`.
  it('carries DAEMON_MANIFEST\'s own intervalMs for a pass-daemon watcher (merge-orphan-sweep\'s real 15-minute cadence, not a hardcoded default)', () => {
    const collect = () => ({ observedAt: 'x', daemons: [] });
    const assess = () => ({ daemons: [
      { name: 'com.we.conveyor-pass-daemon.merge-orphan-sweep', readable: true, running: true, kind: 'pass-daemon', state: 'alive',
        lease: { entry: { pid: 967, heartbeatAt: '2026-09-27T07:26:00.000Z' } }, tick: { found: false, logMtimeMs: Date.parse('2026-09-27T07:26:00.000Z') } },
    ] });
    const rows = probeDaemonStatus({ collect, assess });
    expect(rows[0].log).toBe('merge-orphan-sweep');
    expect(rows[0].intervalMs).toBe(15 * 60 * 1000);
  });

  it('is null for a daemon DAEMON_MANIFEST does not cover (every resident, non-pass-daemon daemon)', () => {
    const collect = () => ({ observedAt: 'x', daemons: [] });
    const assess = () => ({ daemons: [
      { name: 'com.we.review-daemon', readable: true, running: true, kind: 'review-daemon', state: 'alive',
        lease: { entry: { pid: 1, heartbeatAt: '2026-09-27T07:26:00.000Z' } }, tick: { found: true, logMtimeMs: Date.parse('2026-09-27T07:26:00.000Z') } },
    ] });
    const rows = probeDaemonStatus({ collect, assess });
    expect(rows[0].intervalMs).toBeNull();
  });
});

// ── stale-claim's probes (x4axhga) ───────────────────────────────────────────────────────────────────────────

describe('probePrs — carries headRefName (stale-claim\'s open-PR exclusion needs it)', () => {
  it('threads headRefName through from the gh read', () => {
    const exec = () => JSON.stringify([{ number: 7, title: 'x', headRefName: 'lane/4169-soak-harness', labels: [], statusCheckRollup: [], updatedAt: 't' }]);
    const out = probePrs({ exec });
    expect(out[0]).toMatchObject({ number: 7, headRefName: 'lane/4169-soak-harness' });
  });
});

describe('probeStaleState', () => {
  it('passes the tick cache root and write control to the CLI and exposes scan decisions on stderr', () => {
    const calls = [];
    const exec = (...args) => { calls.push(args); return JSON.stringify({ verdict: { records: [], gaps: [] } }); };
    probeStaleState({ exec, laneScanDir: '/fixture/health', laneScanWrite: true });
    expect(calls[0][2]).toMatchObject({ stderr: 'inherit', env: {
      WE_HEALTH_WATCH_LANE_SCAN: '1', WE_HEALTH_WATCH_LANE_SCAN_DIR: '/fixture/health',
      WE_HEALTH_WATCH_LANE_SCAN_WRITE: '1',
    } });
    probeStaleState({ exec, laneScanDir: null, laneScanWrite: false });
    expect(calls[1][2].env).toMatchObject({ WE_HEALTH_WATCH_LANE_SCAN_DIR: '', WE_HEALTH_WATCH_LANE_SCAN_WRITE: '0' });
  });

  it.each([
    { name: 'omitted target', args: {} },
    { name: 'write requested without a directory', args: { laneScanDir: null, laneScanWrite: true } },
    { name: 'directory without an explicit write grant', args: { laneScanDir: '/fixture/health' }, dir: '/fixture/health' },
    { name: 'non-string directory', args: { laneScanDir: 42, laneScanWrite: true } },
    { name: 'truthy but non-boolean write', args: { laneScanDir: '/fixture/health', laneScanWrite: 'yes' }, dir: '/fixture/health' },
  ])('fails closed to no host cache access: $name', ({ args, dir: expectedDir = '' }) => {
    const calls = [];
    const exec = (...a) => { calls.push(a); return JSON.stringify({ verdict: { records: [], gaps: [] } }); };
    probeStaleState({ exec, ...args });
    expect(calls[0][2].env).toMatchObject({ WE_HEALTH_WATCH_LANE_SCAN_DIR: expectedDir, WE_HEALTH_WATCH_LANE_SCAN_WRITE: '0' });
  });

  it('shells the declared stale-state read and returns its verdict (records/gaps), not the whole run envelope', () => {
    const exec = () => JSON.stringify({ runId: 'x', verdict: { observedAt: 'now', records: [{ kind: 'claim', id: '4169' }], gaps: ['g'] } });
    const out = probeStaleState({ exec });
    expect(out).toEqual({ observedAt: 'now', records: [{ kind: 'claim', id: '4169' }], gaps: ['g'] });
  });
});

describe('probeMergedPrs', () => {
  it('pairs the merged-PR list (one gh call) with the real backlog/ cards read (reused from backlog-stranded-sweep.mjs, never a second scan)', () => {
    const calls = [];
    const exec = (cmd, args) => { calls.push(args); return JSON.stringify([{ number: 2689, title: 'x0zg44l: soak', headRefName: 'lane/x0zg44l-soak', body: '' }]); };
    const out = probeMergedPrs({ exec });
    // The backlog cards are WE's, so the merged-PR list must be WE's too — never whatever repo the cwd resolves to.
    expect(calls[0]).toEqual(expect.arrayContaining(['--repo', 'web-everything/web-everything']));
    expect(out.prs).toEqual([{ number: 2689, title: 'x0zg44l: soak', headRefName: 'lane/x0zg44l-soak', body: '' }]);
    // The real repo's backlog/ dir has hundreds of cards — proves this reads the real reader, not a stub.
    expect(out.cards.length).toBeGreaterThan(50);
    expect(out.cards[0]).toHaveProperty('stem');
    expect(out.cards[0]).toHaveProperty('body');
  });
});

// ── review round 1 (PR #2672) regressions ─────────────────────────────────────────────────────────────────────

describe('persisted state is scrubbed', () => {
  it('a credential in a refusal line never reaches state.json', async () => {
    const tok = `ghp_${'Q'.repeat(36)}`;
    const logsDir = join(dir, 'logs'); mkdirSync(logsDir);
    const lockRoot = join(dir, 'locks'); mkdirSync(lockRoot);
    const syncDir = join(dir, 'sync'); mkdirSync(syncDir);
    const stateRoot = join(dir, 'state');
    writeFileSync(join(logsDir, 'fix-dispatch-daemon.log'), [
      'reconcile-fix-dispatch-daemon: tick (a) — dispatched 0, refused 1',
      `reconcile-fix-dispatch-daemon: refused dispatch-failed web-everything/web-everything PR #9 — auth header token ${tok} rejected`,
      '',
    ].join('\n'));
    const flags = { 'state-root': stateRoot, 'logs-dir': logsDir, 'lock-root': lockRoot, 'self-sync-dir': syncDir, 'no-gh': true, 'no-diagnose': true };
    await tick(flags);
    const { readFileSync } = await import('node:fs');
    const stateText = readFileSync(join(healthDir(stateRoot), 'state.json'), 'utf8');
    expect(stateText).toContain('web-everything/web-everything#9');
    expect(stateText).not.toContain(tok);
  });
});

// #4079 review round 1, finding 10 — the tick's own filing-request wiring (`--no-file`, `--dry-run` never
// writing the ledger, a filing-pass failure landing in `probeErrors.file` rather than failing the tick) had
// no direct test; only the pure `planFileRequests`/`landPending` pieces did.
describe('tick() — #4079 filing-request dispatch plumbing', () => {
  const seedEpisode = (hd) => {
    mkdirSync(hd, { recursive: true });
    writeFileSync(join(hd, 'state.json'), JSON.stringify({
      episodes: {
        'my-smell::we': {
          key: 'my-smell::we', smell: 'my-smell', subject: 'we', status: 'open', id: '2026-09-01-x-we-0000',
          investigation: { recommendation: { productChange: 'add a retry' } },
        },
      },
    }));
  };
  const flagsFor = (stateRoot, n) => ({
    'state-root': stateRoot,
    'logs-dir': join(dir, `logs-file-${n}`),
    'lock-root': join(dir, `locks-file-${n}`),
    'self-sync-dir': join(dir, `sync-file-${n}`),
    'no-gh': true, 'no-diagnose': true, 'no-investigate': true,
  });
  const mkFlagDirs = (flags) => {
    mkdirSync(flags['logs-dir'], { recursive: true });
    mkdirSync(flags['lock-root'], { recursive: true });
    mkdirSync(flags['self-sync-dir'], { recursive: true });
  };

  it('plans and ledgers a filing request when config `fileDispatch` is on', async () => {
    const stateRoot = join(dir, 'state-file-1');
    const hd = healthDir(stateRoot);
    seedEpisode(hd);
    writeFileSync(join(hd, 'config.json'), JSON.stringify({ fileDispatch: true }));
    const flags = flagsFor(stateRoot, 1);
    mkFlagDirs(flags);
    await tick(flags);
    const ledger = JSON.parse(readFileSync(join(hd, 'filing', 'ledger.json'), 'utf8'));
    expect(ledger).toHaveLength(1);
    expect(ledger[0].key).toBe('my-smell::we');
    expect(ledger[0].status).toBe('pending');
  });

  it('--no-file skips the filing pass entirely — no ledger file is ever created', async () => {
    const stateRoot = join(dir, 'state-file-2');
    const hd = healthDir(stateRoot);
    seedEpisode(hd);
    writeFileSync(join(hd, 'config.json'), JSON.stringify({ fileDispatch: true }));
    const flags = { ...flagsFor(stateRoot, 2), 'no-file': true };
    mkFlagDirs(flags);
    await tick(flags);
    expect(existsSync(join(hd, 'filing', 'ledger.json'))).toBe(false);
  });

  it('--dry-run computes the plan but never writes the ledger', async () => {
    const stateRoot = join(dir, 'state-file-3');
    const hd = healthDir(stateRoot);
    seedEpisode(hd);
    writeFileSync(join(hd, 'config.json'), JSON.stringify({ fileDispatch: true }));
    const flags = { ...flagsFor(stateRoot, 3), 'dry-run': true };
    mkFlagDirs(flags);
    await tick(flags);
    expect(existsSync(join(hd, 'filing', 'ledger.json'))).toBe(false);
  });

  it('a broken filing pass (corrupt ledger) lands in probeErrors.file — never a failed tick', async () => {
    const stateRoot = join(dir, 'state-file-4');
    const hd = healthDir(stateRoot);
    seedEpisode(hd);
    writeFileSync(join(hd, 'config.json'), JSON.stringify({ fileDispatch: true }));
    mkdirSync(join(hd, 'filing'), { recursive: true });
    writeFileSync(join(hd, 'filing', 'ledger.json'), '{ not json');
    const flags = flagsFor(stateRoot, 4);
    mkFlagDirs(flags);
    const summary = await tick(flags);
    expect(summary.probeErrors.file).toMatch(/corrupt/);
  });
});

describe('runTickWithWatchdog', () => {
  const settings = (options = {}) => resolveTickWatchdogLimit({
    env: {}, platform: {}, log: () => {}, readLoad: () => ({ load1: 40, cores: 12 }), ...options,
  });

  async function simulatedTick(killAfterMs, durationMs) {
    vi.useFakeTimers();
    try {
      const child = new EventEmitter();
      child.kill = vi.fn(() => child.emit('exit', null));
      const result = runTickWithWatchdog([], { dir, killAfterMs, spawnChild: () => child });
      if (durationMs !== null) setTimeout(() => child.emit('exit', 0), durationMs);
      await vi.advanceTimersByTimeAsync(durationMs ?? killAfterMs - 1);
      if (durationMs === null) {
        expect(child.kill).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
      }
      return { code: await result, kill: child.kill };
    } finally { vi.useRealTimers(); }
  }

  it('at load 40 on 12 cores gives a healthy 174s tick more than 180s', async () => {
    const { killAfterMs } = settings();
    expect(killAfterMs).toBe(540_000);
    const result = await simulatedTick(killAfterMs, 174_000);
    expect(result.code).toBe(0);
    expect(result.kill).not.toHaveBeenCalled();
    expect(existsSync(join(dir, 'overrun.json'))).toBe(false);
  });

  it('keeps the idle-load deadline at 180s', () => {
    expect(settings({ readLoad: () => ({ load1: 2, cores: 12 }) }).killAfterMs).toBe(180_000);
  });

  it('kills a hung tick exactly at its scaled limit and records that actual limit', async () => {
    const { killAfterMs } = settings({ readLoad: () => ({ load1: 24, cores: 12 }) });
    expect(killAfterMs).toBe(360_000);
    const result = await simulatedTick(killAfterMs, null);
    expect(result.code).toBe(3);
    expect(result.kill).toHaveBeenCalledWith('SIGKILL');
    expect(JSON.parse(readFileSync(join(dir, 'overrun.json'), 'utf8')).killedAfterMs).toBe(killAfterMs);
  });

  it.each(['oops', '', 'Infinity', '-1', '0'])('logs invalid max scale %j and falls back to standard', raw => {
    const log = vi.fn();
    const result = settings({ config: { tickKillLoadScaleMax: 2 }, env: { WE_HEALTH_TICK_KILL_LOAD_SCALE_MAX: raw }, log });
    expect(result.killAfterMs).toBe(540_000);
    expect(result.sources.tickKillLoadScaleMax).toBe('standard');
    expect(log.mock.calls.flat().join('\n')).toMatch(/ignored invalid/);
    expect(log.mock.calls.flat().join('\n')).toMatch(/tickKillLoadScaleMax=3 \(standard\)/);
  });

  it('resolves standard, platform, tool and environment and logs effective sources', () => {
    const log = vi.fn();
    const result = settings({ platform: { tickKillLoadScaleMax: 2, tickKillCeilingMs: 500_000 },
      config: { tickKillLoadScaleMax: 2.5 }, env: { WE_HEALTH_TICK_KILL_CEILING_MS: '400000' }, log });
    expect(result.killAfterMs).toBe(400_000);
    expect(result.sources).toMatchObject({ tickKillLoadScaleMax: 'tool', tickKillCeilingMs: 'env', tickBudgetMs: 'standard' });
    expect(settings({ platform: { tickKillLoadScaleMax: 2 } }).sources.tickKillLoadScaleMax).toBe('platform');
    expect(log.mock.calls.flat().join('\n')).toMatch(/tickKillCeilingMs=400000 \(env\)/);
  });

  it.each([0, -1, Infinity, 2_147_483_648, { nested: 1 }])('rejects invalid absolute ceiling %j', tickKillCeilingMs => {
    const result = settings({ config: { tickKillCeilingMs, tickKillLoadScaleMax: 100 } });
    expect(result.killAfterMs).toBe(540_000);
    expect(result.sources.tickKillCeilingMs).toBe('standard');
  });

  it.each([0, -1, Infinity, 'bad'])('rejects invalid persisted tick budget %j', tickBudgetMs => {
    expect(settings({ config: { tickBudgetMs } }).killAfterMs).toBe(540_000);
  });

  it('caps even an oversized budget and scale at the absolute ceiling', () => {
    expect(settings({ config: { tickBudgetMs: 2_147_483_647, tickKillLoadScaleMax: 1e300 },
      readLoad: () => ({ load1: 1e300, cores: 1 }) }).killAfterMs).toBe(540_000);
  });

  it.each([{ load1: NaN, cores: 12 }, { load1: 40, cores: 0 }, { load1: -1, cores: 12 }])(
    'logs invalid load evidence %j and uses the bounded idle deadline', load => {
      const log = vi.fn();
      expect(settings({ readLoad: () => load, log }).killAfterMs).toBe(180_000);
      expect(log.mock.calls.flat().join('\n')).toMatch(/load.*invalid/i);
    });

  it('logs an unreadable load and uses the bounded idle deadline', () => {
    const log = vi.fn();
    expect(settings({ readLoad: () => { throw new Error('unavailable'); }, log }).killAfterMs).toBe(180_000);
    expect(log.mock.calls.flat().join('\n')).toMatch(/load.*invalid/i);
  });

  it('kills a tick that outlives its budget from OUTSIDE the tick process and records overrun.json', async () => {
    const stateRoot = join(dir, 'state');
    const hd = healthDir(stateRoot);
    mkdirSync(hd, { recursive: true });
    const hang = join(dir, 'hang.mjs');
    writeFileSync(hang, 'const end = Date.now() + 10_000; while (Date.now() < end) { /* a synchronous hang */ }\n');
    const code = await runTickWithWatchdog([], { dir: hd, killAfterMs: 300, script: hang });
    expect(code).toBe(3);
    const { readFileSync } = await import('node:fs');
    expect(JSON.parse(readFileSync(join(hd, 'overrun.json'), 'utf8')).killedAfterMs).toBe(300);
  }, 15_000);
});

// ── review round 2 (PR #2672) regressions ─────────────────────────────────────────────────────────────────────

describe('round 2: tick output, silences, partial lines', () => {
  const setup = () => {
    const logsDir = join(dir, 'logs'); mkdirSync(logsDir, { recursive: true });
    const lockRoot = join(dir, 'locks'); mkdirSync(lockRoot, { recursive: true });
    const syncDir = join(dir, 'sync'); mkdirSync(syncDir, { recursive: true });
    const stateRoot = join(dir, 'state');
    return { logsDir, stateRoot, flags: { 'state-root': stateRoot, 'logs-dir': logsDir, 'lock-root': lockRoot, 'self-sync-dir': syncDir, 'no-gh': true, 'no-diagnose': true } };
  };

  it("tick()'s own return value (printed section, --json summary) never carries a raw credential", async () => {
    const { logsDir, flags } = setup();
    const tok = `ghp_${'Z'.repeat(36)}`;
    // Bootstrap-read ticks are spread back at the interval, so 16 unproductive ticks span 30 min: the episode
    // opens on the first tick and its summary/recommendation carry the refusal text.
    const block = `reconcile-fix-dispatch-daemon: tick (a) — dispatched 0, refused 1\nreconcile-fix-dispatch-daemon: refused dispatch-failed web-everything/web-everything PR #9 — auth header token ${tok} rejected\n`;
    writeFileSync(join(logsDir, 'fix-dispatch-daemon.log'), `reconcile-fix-dispatch-daemon: started on Mac:1, tick every 120000ms.\n${block.repeat(16)}`);
    const summary = await tick(flags);
    expect(summary.transitions.some((t) => t.key === 'daemon-owed-no-dispatch::fix-dispatch-daemon')).toBe(true);
    expect(JSON.stringify(summary)).not.toContain(tok);
  });

  it('a silence set while a tick runs survives the tick (silences.json is never written by the tick)', async () => {
    const { flags, stateRoot } = setup();
    const hd = healthDir(stateRoot);
    mkdirSync(hd, { recursive: true });
    const silence = [{ smell: 'clone-stale', subject: null, card: '4078', expiresAt: Date.now() + 3_600_000 }];
    writeFileSync(join(hd, 'silences.json'), JSON.stringify(silence));
    await tick(flags);
    const { readFileSync } = await import('node:fs');
    expect(JSON.parse(readFileSync(join(hd, 'silences.json'), 'utf8'))).toEqual(silence);
    expect(JSON.parse(readFileSync(join(hd, 'state.json'), 'utf8')).silences).toBeUndefined();
  });

  it('a refusal line split across two reads (no trailing newline yet) is parsed whole on the next read', () => {
    const logsDir = join(dir, 'logs'); mkdirSync(logsDir);
    const f = join(logsDir, 'fix-dispatch-daemon.log');
    writeFileSync(f, 'reconcile-fix-dispatch-daemon: started on Mac:1, tick every 120000ms.\n');
    const a = probeDaemonLogs(logsDir, {});
    appendFileSync(f, 'reconcile-fix-dispatch-daemon: tick (a) — dispatched 0, refused 1\nreconcile-fix-dispatch-daemon: refused no-lane frontier-ui/fronti');
    const b = probeDaemonLogs(logsDir, a.cursors);
    expect(b.samples[0].text).not.toContain('frontier-ui/fronti');
    appendFileSync(f, 'erui PR #7 — no free lane\n');
    const c = probeDaemonLogs(logsDir, b.cursors);
    expect(c.samples[0].text).toBe('reconcile-fix-dispatch-daemon: refused no-lane frontier-ui/frontierui PR #7 — no free lane\n');
  });
});

// ── review round 3 (PR #2672) regressions ─────────────────────────────────────────────────────────────────────

describe('round 3: probe-error scrub and active-card silences', () => {
  const base = () => {
    const lockRoot = join(dir, 'locks'); mkdirSync(lockRoot, { recursive: true });
    const syncDir = join(dir, 'sync'); mkdirSync(syncDir, { recursive: true });
    return { 'lock-root': lockRoot, 'self-sync-dir': syncDir, 'no-gh': true, 'no-diagnose': true };
  };

  it('a credential in a probe error never reaches state.json, last-tick.json or the returned summary', async () => {
    const tok = `ghp_${'P'.repeat(36)}`;
    const badLogs = join(dir, `logs-${tok}`);
    writeFileSync(badLogs, 'not a directory'); // readdirSync throws ENOTDIR, its message naming this path
    const stateRoot = join(dir, 'state');
    const summary = await tick({ ...base(), 'state-root': stateRoot, 'logs-dir': badLogs });
    expect(Object.keys(summary.probeErrors)).toContain('daemonLogs');
    const { readFileSync } = await import('node:fs');
    const hd = healthDir(stateRoot);
    for (const text of [JSON.stringify(summary), readFileSync(join(hd, 'state.json'), 'utf8'), readFileSync(join(hd, 'last-tick.json'), 'utf8')]) {
      expect(text).not.toContain(tok);
    }
  });

  const runWithSilence = async (status) => {
    const stateRoot = join(dir, `state-${status}`);
    const hd = healthDir(stateRoot);
    mkdirSync(hd, { recursive: true });
    const logsDir = join(dir, `logs-${status}`); mkdirSync(logsDir, { recursive: true });
    const backlogDir = join(dir, `backlog-${status}`); mkdirSync(backlogDir, { recursive: true });
    writeFileSync(join(backlogDir, '9001-some-card.md'), `---\nkind: story\nstatus: ${status}\n---\n# card\n`);
    writeFileSync(join(hd, 'overrun.json'), JSON.stringify({ at: new Date().toISOString(), killedAfterMs: 180000 }));
    writeFileSync(join(hd, 'silences.json'), JSON.stringify([{ smell: 'health-tick-overrun', subject: null, card: '9001', expiresAt: Date.now() - 1000 }]));
    const summary = await tick({ ...base(), 'state-root': stateRoot, 'logs-dir': logsDir, 'backlog-dir': backlogDir });
    const { readFileSync } = await import('node:fs');
    return { summary, state: JSON.parse(readFileSync(join(hd, 'state.json'), 'utf8')) };
  };

  it('an expired silence whose tracking card is still active keeps the episode tracked', async () => {
    const { summary, state } = await runWithSilence('active');
    expect(summary.transitions.map((t) => t.type)).toContain('opened');
    expect(summary.transitions.map((t) => t.type)).not.toContain('silence-expired');
    expect(state.episodes['health-tick-overrun::health-watch'].tracked).toMatchObject({ card: '9001' });
  });

  it('once the tracking card is no longer active, the expired silence re-raises the episode', async () => {
    const { summary, state } = await runWithSilence('resolved');
    expect(summary.transitions.map((t) => t.type)).toContain('silence-expired');
    expect(state.episodes['health-tick-overrun::health-watch'].tracked).toBeNull();
  });
});

// ── review-seat-cap-near-limit (card xn2wf9t) — the per-provider daily-cap warning, record-only by design ──────

describe('tick() — review-seat-cap-near-limit: reads the scorecard store, opens record-only (never notifies)', () => {
  // Pin the historical 65/80 incident independently of the current settings defaults.
  beforeEach(() => { vi.stubEnv('WE_REVIEW_SEAT_CAP_CODEX', '80'); });
  afterEach(() => { vi.unstubAllEnvs(); });
  const base = () => {
    const lockRoot = join(dir, 'locks-seatcap'); mkdirSync(lockRoot, { recursive: true });
    const syncDir = join(dir, 'sync-seatcap'); mkdirSync(syncDir, { recursive: true });
    return { 'lock-root': lockRoot, 'self-sync-dir': syncDir, 'no-gh': true, 'no-diagnose': true };
  };
  const scorecardFixture = (rows) => {
    const path = join(dir, `xn2wf9t-store-${Math.random().toString(36).slice(2)}.json`);
    writeFileSync(path, JSON.stringify({ version: 1, records: rows }));
    return path;
  };
  const seatRow = (provider, callId, scoredAt = new Date().toISOString()) => ({ dispatchKind: 'review-seat', provider, callId, scoredAt });

  it('a quiet day (well under every cap) never opens the episode', async () => {
    const stateRoot = join(dir, 'state-seatcap-quiet');
    const flags = { ...base(), 'state-root': stateRoot, 'logs-dir': join(dir, 'logs-seatcap-quiet'), 'scorecard-store-fixture': scorecardFixture([seatRow('codex', 'c1')]) };
    mkdirSync(flags['logs-dir'], { recursive: true });
    const summary = await tick(flags);
    expect(summary.transitions.find((t) => t.key.startsWith('review-seat-cap-near-limit'))).toBeUndefined();
  });

  it('a provider near its own cap opens ONE episode, names it, and stays suppressed (shadow, never notify)', async () => {
    const stateRoot = join(dir, 'state-seatcap-hot');
    // 65/80 (the pinned historical codex cap) = 81.25% — over the 80% warn line.
    const codexRows = Array.from({ length: 65 }, (_, i) => seatRow('codex', `c${i}`));
    const flags = {
      ...base(), 'state-root': stateRoot, 'logs-dir': join(dir, 'logs-seatcap-hot'),
      'scorecard-store-fixture': scorecardFixture(codexRows),
    };
    mkdirSync(flags['logs-dir'], { recursive: true });
    const summary = await tick(flags);
    const opens = summary.transitions.filter((t) => t.type === 'opened' && t.key.startsWith('review-seat-cap-near-limit::review-seat-cap:codex'));
    expect(opens).toHaveLength(1);
    // `severity: 'low'` structurally never produces a `notify` plan entry at all (`planActions` only ever
    // pushes one for `severity === 'high'`) — only the (itself-suppressed) `investigate` entry.
    expect(summary.plan.some((p) => p.kind === 'notify' && p.key === opens[0].key)).toBe(false);
    const investigate = summary.plan.find((p) => p.kind === 'investigate' && p.key === opens[0].key);
    expect(investigate.suppressed).toMatch(/shadow mode/);
    expect(summary.section.join('\n')).toMatch(/codex.*8[1-9]%|codex.*65\/80/);
  });
});

// ── #4309 — hourly GitHub-spend persistence, wired into the tick alongside the unchanged probeGhCalls ──────────
describe('tick() — gh spend persistence (#4309)', () => {
  const H = (iso) => Date.parse(iso);
  const W1 = H('2026-09-28T12:20:00Z') / 1000; // one GitHub window spanning 11:20 → 12:20
  const W2 = H('2026-09-28T13:15:00Z') / 1000; // the next one, first seen 12:15
  const shim = (iso, used, reset) => ({ ts: iso, op: 'pr view', outcome: 'call', ok: true, caller: 'session:abcd1234', resource: 'graphql', id: 'app', inv: `${iso}-${used}`, rl: [{ used, rem: 5000 - used, limit: 5000, reset, res: 'graphql' }] });
  const flagsFor = (logPath, now) => {
    const lockRoot = join(dir, 'locks-spend'); mkdirSync(lockRoot, { recursive: true });
    const syncDir = join(dir, 'sync-spend'); mkdirSync(syncDir, { recursive: true });
    return {
      'lock-root': lockRoot, 'self-sync-dir': syncDir, 'no-gh': true, 'no-diagnose': true, 'state-root': join(dir, 'state-spend'),
      'logs-dir': join(dir, 'logs-spend'), 'gh-calls-log': logPath, now,
    };
  };

  it('persists closed hours: zero-observation hours as UNKNOWN, the baseline carried across the persistence boundary and a fresh window', async () => {
    const ghDir = join(dir, 'gh'); mkdirSync(ghDir, { recursive: true });
    const logPath = join(ghDir, 'calls.jsonl');
    const lines = [
      { ts: '2026-09-28T10:05:00.000Z', op: 'pr list', outcome: 'call', ok: true, caller: 'review-daemon.mjs' }, // pre-#4309: no rl
      { ts: '2026-09-28T10:06:00.000Z', op: 'pr list', outcome: 'call', ok: true, caller: 'review-daemon.mjs', resource: 'graphql', id: 'app', inv: 'd1' },
      shim('2026-09-28T11:50:00.000Z', 100, W1), // the window's first observation: a baseline, not "100 points"
    ];
    writeFileSync(logPath, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
    const first = await tick(flagsFor(logPath, '2026-09-28T12:30:00.000Z'));
    expect(first.probeErrors.ghCalls).toBeUndefined(); // probeGhCalls still ran, unchanged
    expect(first.probeErrors.ghSpend).toBeUndefined();
    expect(first.ghSpend.rowsWritten).toBe(3); // 10:00 (two identities) + 11:00

    // 12:10 closes a 4-point gap against the 11:50 baseline persisted in the cursor; 12:15 opens a NEW window.
    appendFileSync(logPath, [shim('2026-09-28T12:10:00.000Z', 104, W1), shim('2026-09-28T12:15:00.000Z', 7, W2)].map((l) => JSON.stringify(l)).join('\n') + '\n');
    const second = await tick(flagsFor(logPath, '2026-09-28T13:05:00.000Z'));
    expect(second.ghSpend.rowsWritten).toBe(1);
    const again = await tick(flagsFor(logPath, '2026-09-28T13:06:00.000Z'));
    expect(again.ghSpend.rowsWritten).toBe(0); // idempotent

    const rows = readFileSync(join(ghDir, 'spend-hourly.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    const byHour = (h) => rows.filter((r) => r.hour === h);
    for (const r of byHour('2026-09-28T10:00:00.000Z')) {
      expect(r.unknown).toBe(true);
      expect([r.bucketUsed, r.attributed, r.estimated, r.unattributed]).toEqual([null, null, null, null]);
      expect(r.unknownRequests).toBe(1);
    }
    expect(byHour('2026-09-28T11:00:00.000Z')[0]).toMatchObject({ unknown: true, attributed: null, requests: 1 });
    const noon = byHour('2026-09-28T12:00:00.000Z')[0];
    expect(noon).toMatchObject({ unknown: false, bucketUsed: 4, attributed: 0, estimated: 0, unattributed: 4, requests: 2, responses: 2, unknownRequests: 2 });
    expect(noon.byCaller['session:abcd1234'].attributed).toBe(0); // legacy counters never assert a caller cost
  }, 30_000); // three real ticks, each spawning probe subprocesses — explicit budget for a loaded full-suite run

  it('persistGhSpend defaults to the throttle\'s own call log and delegates to gh-spend.mjs', () => {
    const seen = [];
    persistGhSpend({ now: 1, persist: (o) => { seen.push(o); return { rowsWritten: 0 }; } });
    expect(seen[0].logPath).toMatch(/calls\.jsonl$/);
    expect(seen[0].now).toBe(1);
  });

  it('a fixture tick (--lock-root, no --gh-calls-log) never writes spend files into the real throttle dir (PR #2851 review)', async () => {
    // Stand-in for the operator's real ~/workspace/.lanes/gh-throttle: the default path tick() would resolve.
    const realThrottle = join(dir, 'real-gh-throttle'); mkdirSync(realThrottle, { recursive: true });
    writeFileSync(join(realThrottle, 'calls.jsonl'), JSON.stringify({ ts: '2020-01-01T10:05:00.000Z', op: 'pr list', outcome: 'call', ok: true, caller: 'x' }) + '\n');
    const prev = process.env.WE_GH_THROTTLE_LOCK_ROOT;
    process.env.WE_GH_THROTTLE_LOCK_ROOT = realThrottle;
    try {
      const lockRoot = join(dir, 'locks-fixture'); mkdirSync(lockRoot, { recursive: true });
      const syncDir = join(dir, 'sync-fixture'); mkdirSync(syncDir, { recursive: true });
      const summary = await tick({ 'lock-root': lockRoot, 'self-sync-dir': syncDir, 'no-gh': true, 'no-diagnose': true, 'state-root': join(dir, 'state-fixture'), 'logs-dir': join(dir, 'logs-fixture') });
      expect(readdirSync(realThrottle).sort()).toEqual(['calls.jsonl']);
      expect(summary.ghSpend).toBeNull();
    } finally {
      if (prev === undefined) delete process.env.WE_GH_THROTTLE_LOCK_ROOT; else process.env.WE_GH_THROTTLE_LOCK_ROOT = prev;
    }
  });
});


// #4378 — actual state/report boundary, no live credential access.
describe('credential inventory tick integration', () => {
  it('opens both findings, preserves unknowns, closes after two clean samples, and stores metadata only', async () => {
    const fixture = join(dir, 'inventory.json');
    const stateRoot = join(dir, 'inventory-state');
    const lockRoot = join(dir, 'inventory-locks'); mkdirSync(lockRoot);
    const syncDir = join(dir, 'inventory-sync'); mkdirSync(syncDir);
    const flags = { 'state-root': stateRoot, 'lock-root': lockRoot, 'self-sync-dir': syncDir, 'logs-dir': join(dir, 'inventory-logs'), 'no-gh': true, 'no-diagnose': true, 'credential-inventory-fixture': fixture, now: '2026-10-01T12:00:00Z' };
    const sample = { checkedAt: flags.now, repositories: [{ repo: 'a/b', secrets: { complete: true }, ci: { complete: true } }], secrets: [{ repo: 'a/b', name: 'FUI_READ_TOKEN', updated_at: '2026-01-01T00:00:00Z', value: 'SECRET_CANARY' }], ciFindings: [{ repo: 'a/b', runId: 42, attempt: 1, workflow: 'CI', observedAt: flags.now, badCredentials: true, logs: 'SECRET_CANARY' }] };
    const collectInventory = () => { throw Error('live collection forbidden'); };
    const run = async () => { writeFileSync(fixture, JSON.stringify(sample)); return tick(flags, { collectInventory }); };
    const first = await run();
    expect(first.transitions.filter((t) => t.key.startsWith('credential-inventory-stale::') && t.type === 'opened')).toHaveLength(2);
    expect(first.section.join('\n')).toContain('FUI_READ_TOKEN');
    let stored = readFileSync(join(healthDir(stateRoot), 'state.json'), 'utf8');
    expect(stored).not.toContain('SECRET_CANARY'); expect(JSON.parse(stored).credentialInventoryCache).toHaveLength(1);
    sample.repositories[0].secrets = { complete: false, errors: ['denied'] }; sample.repositories[0].ci = { complete: false, errors: ['unavailable'] }; sample.secrets = []; sample.ciFindings = [];
    const partial = await run(); expect(partial.probeErrors.credentialInventory).toContain('denied');
    expect(partial.transitions.filter((t) => t.type === 'closed' && t.key.startsWith('credential-inventory-stale::'))).toHaveLength(0);
    sample.repositories[0].secrets.complete = true; sample.repositories[0].ci.complete = true;
    expect((await run()).transitions.filter((t) => t.type === 'closed' && t.key.startsWith('credential-inventory-stale::'))).toHaveLength(0);
    expect((await run()).transitions.filter((t) => t.type === 'closed' && t.key.startsWith('credential-inventory-stale::'))).toHaveLength(2);
    delete flags['credential-inventory-fixture'];
    expect((await tick(flags, { collectInventory })).probeErrors.credentialInventory).toBeUndefined();
  }, 30000);
});

describe('credential inventory cadence', () => {
  it('samples when independently due despite another probe error, skips non-due/no-gh and fixture collection', async () => {
    const stateRoot = join(dir, 'cadence-state'); const hd = healthDir(stateRoot); mkdirSync(hd, { recursive: true });
    const lockRoot = join(dir, 'cadence-locks'); mkdirSync(lockRoot);
    const empty = join(dir, 'empty.json'); writeFileSync(empty, '{}');
    const flags = { 'state-root': stateRoot, 'lock-root': lockRoot, 'logs-dir': join(dir, 'logs'), 'self-sync-dir': join(dir, 'sync'), 'no-diagnose': true, 'graphql-budget-fixture': join(dir, 'absent.json'), 'rest-budget-fixture': empty, now: '2026-10-01T12:00:00Z' };
    // Other GitHub probes have already sampled; inventory is independently due.
    writeFileSync(join(hd, 'state.json'), JSON.stringify({ ghCache: { at: Date.parse(flags.now) } }));
    let calls = 0;
    const collectInventory = () => { calls++; return { repositories: [{ repo: 'a/b', secrets: { complete: true }, ci: { complete: true } }] }; };
    const first = await tick(flags, { collectInventory }); expect(calls).toBe(1); expect(first.probeErrors.graphqlBudget).toBeTruthy();
    await tick(flags, { collectInventory }); expect(calls).toBe(1);
    await tick({ ...flags, 'force-gh': true, 'no-gh': true }, { collectInventory }); expect(calls).toBe(1);
    await tick({ ...flags, 'credential-inventory-fixture': empty }, { collectInventory }); expect(calls).toBe(1);
  }, 30000);
});


describe('xyx5mea isolated shell replay', () => {
  const hour = 3_600_000;
  const cases = [
    ['draft-not-promoted', 3336, 1790882705935],
    ['red-pr-unattended', 3373, 1790894455629],
    ['repeated-pr-attempts', 3336, 1790882705935],
  ];
  afterEach(() => { episodeReplay.probes = null; episodeReplay.send.mockClear(); });

  it.each(cases)('%s replays captured timing, delivery and restart dedupe', async (smell, number, start) => {
    const flags = { 'state-root': join(dir, 'state'), 'logs-dir': join(dir, 'logs'),
      'lock-root': join(dir, 'locks'), 'self-sync-dir': join(dir, 'sync'),
      'no-gh': true, 'no-diagnose': true };
    for (const name of ['logs-dir', 'lock-root', 'self-sync-dir']) mkdirSync(flags[name], { recursive: true });
    const statePath = join(healthDir(flags['state-root']), 'state.json');
    const key = `${smell}::web-everything/web-everything#${number}`;
    function input(now) {
      return {
        prs: smell === 'repeated-pr-attempts' ? [] : [{
          repo: 'web-everything/web-everything', number, isDraft: smell === 'draft-not-promoted',
          statusCheckRollup: [{ name: 'test', status: 'COMPLETED',
            conclusion: smell === 'draft-not-promoted' ? 'SUCCESS' : 'FAILURE',
            completedAt: new Date(start - hour).toISOString() }],
        }],
        agents: [], daemonLogs: [],
        operationRuns: smell !== 'repeated-pr-attempts' ? [] : Array.from({ length: 5 }, (_, i) => ({
          id: `run-${i}`, op: 'open-pr', input: { repo: 'web-everything/web-everything', pr: number },
          effects: [{ key: 'submit', status: 'failed', lastAttemptAt: new Date(now).toISOString(), error: 'submit failed' }],
        })),
      };
    }
    async function at(now, extra = {}) {
      episodeReplay.probes = input(now);
      return tick({ ...flags, now: new Date(now).toISOString(), ...extra });
    }
    episodeReplay.send.mockClear();
    for (const now of [start, start + hour - 1]) {
      const r = await at(now);
      expect(r.plan.filter(p => p.kind === 'notify')).toEqual([]);
      expect(JSON.parse(readFileSync(statePath, 'utf8')).episodes[key].severity).toBe('medium');
    }
    expect(episodeReplay.send).not.toHaveBeenCalled();
    const before = readFileSync(statePath, 'utf8');
    const dry = await at(start + hour, { 'dry-run': true });
    expect(dry.plan.filter(p => p.kind === 'notify')).toEqual([
      { kind: 'notify', key, reason: 'escalated', suppressed: null },
    ]);
    expect(dry.notifications).toEqual([]);
    expect(readFileSync(statePath, 'utf8')).toBe(before);
    const quiet = await at(start + hour, { 'no-notify': true });
    expect(quiet.notifications).toEqual([]);
    expect(episodeReplay.send).not.toHaveBeenCalled();
    // Restore the below-threshold snapshot to exercise a normal send of this same transition.
    writeFileSync(statePath, before);
    const high = await at(start + hour);
    expect(high.transitions).toContainEqual({ type: 'escalated', key });
    expect(high.notifications).toEqual([{ key, ok: true, error: null }]);
    expect(episodeReplay.send).toHaveBeenCalledTimes(1);
    const episode = JSON.parse(readFileSync(statePath, 'utf8')).episodes[key];
    expect(episode).toMatchObject({ severity: 'high', escalatedAt: start + hour, firstBreachAt: start });
    const report = readFileSync(join(healthDir(flags['state-root']), 'episodes', `${episode.id}.md`), 'utf8');
    expect(report).toContain('high');
    expect(report).toContain('escalated');
    const restart = await at(start + hour + 1);
    expect(restart.notifications).toEqual([]);
    expect(restart.transitions.filter(t => t.type === 'escalated')).toEqual([]);
    expect(episodeReplay.send).toHaveBeenCalledTimes(1);
  });
});

it.each(['complete', 'incomplete', 'base-moved', 'missing-base'])('xe8y12n probe preserves fresh raw evidence from %s commit pages independently of cached/normalised labels', mode => {
  const headRefOid = 'a'.repeat(40), baseRefOid = 'b'.repeat(40);
  const expectedCommits = [{ oid: 'c'.repeat(40), messageHeadline: 'repair',
    authors: [{ name: 'Claude', email: 'noreply@anthropic.com' }] }];
  const exec = (_bin, args) => {
    if (args[1] === 'list') return JSON.stringify([{ number: 3239, labels: null }]);
    if (args[1] === 'view') {
      expect(args[args.indexOf('--json') + 1].split(',')).toContain('baseRefOid');
      return JSON.stringify({ state: 'OPEN', labels: [], headRefOid, baseRefName: 'lane/base',
        ...(mode === 'missing-base' ? {} : { baseRefOid }) });
    }
    expect(args).toEqual(expect.arrayContaining(['api', 'graphql', '--paginate', '--slurp']));
    return JSON.stringify([{ data: { repository: { pullRequest: {
      headRefOid, baseRefOid: mode === 'base-moved' ? 'd'.repeat(40) : baseRefOid,
      commits: { totalCount: mode === 'incomplete' ? 2 : 1,
        pageInfo: { hasNextPage: mode === 'incomplete', endCursor: 'page-1' },
        nodes: expectedCommits.map(commit => ({ commit: { ...commit, authors: { nodes: commit.authors } } })) },
    } } } }]);
  };
  const rows = probePrs({ exec, now: 123 });
  expect(rows[0]).toMatchObject({ labelsValid: false,
    reviewObservation: { state: 'OPEN', labels: [], commits: mode === 'complete' ? expectedCommits : null, observedAt: 123 } });
});

it('xe8y12n probe keeps an unreadable fresh observation unknown', () => {
  const commits = [{ authors: [{ name: 'Claude' }] }];
  const failed = probePrs({ exec: (_bin, args) => { if (args[1] === 'view') throw new Error('unavailable'); return JSON.stringify([{ number: 3239, labels: [] }]); }, readCommits: () => commits });
  expect(failed[0].reviewObservation).toBeNull();
});

it('xe8y12n probe re-observes only PRs whose cached labels could hide a missing review label', async () => {
  const views = [];
  const commitReads = [];
  const listed = [
    { number: 1, labels: [{ name: 'review:pending' }] },
    { number: 2, labels: [{ name: 'review:human' }, { name: 'bug' }] },
    { number: 3, labels: [{ name: 'checking' }] },
    { number: 4, labels: [] },
    { number: 5, labels: null },
    { number: 6, labels: [{ name: 'review:accepted' }], isDraft: true },
  ];
  const exec = (_bin, args) => {
    if (args[1] === 'list') return JSON.stringify(listed);
    views.push(Number(args[2]));
    return JSON.stringify({ state: 'OPEN', labels: [], headRefOid: 'a'.repeat(40) });
  };
  const rows = probePrs({ exec, now: 5, readCommits: (_slug, number) => { commitReads.push(number); return []; } });
  const byNumber = new Map(rows.map(row => [row.number, row]));
  // Each constellation repo lists the same fixture, so only count what happens for one repo's rows.
  const perRepo = new Set(views);
  expect([...perRepo].sort()).toEqual([3, 4, 5]);
  expect(views.length).toBe(perRepo.size * (rows.length / listed.length));
  expect(new Set(commitReads)).toEqual(perRepo);
  // A labelled PR costs no call but still reports a clean cached observation, so an open episode can close.
  for (const number of [1, 2, 6]) expect(byNumber.get(number).reviewObservation).toMatchObject({ state: 'OPEN', cached: true, commits: [] });
  const { default: smell } = await import('../health-smells/review-label-missing.mjs');
  const closeResults = smell.evaluate({ prs: [...byNumber.values()].filter(row => [1, 2, 6].includes(row.number)) }, { now: 10, lastTick: { completedAt: 0 } });
  expect(closeResults).toHaveLength(3);
  for (const result of closeResults) expect(result.breach).toBe(false);
  for (const number of [3, 4, 5]) expect(byNumber.get(number).reviewObservation).toMatchObject({ state: 'OPEN' });
});


describe('tmp sweep tick integration', () => {
  it('sweeps an explicit fixture once, persists cadence, and skips state-root-only ticks', async () => {
    const root = join(dir, 'tmp'); mkdirSync(root);
    const oldEntry = (path) => { mkdirSync(path); utimesSync(path, new Date(0), new Date(0)); };
    const stateRoot = join(dir, 'sweep-state'); const hd = healthDir(stateRoot); mkdirSync(hd, { recursive: true });
    writeFileSync(join(hd, 'config.json'), JSON.stringify({ tmpSweepOlderThanMs: 0 }));
    const flags = { 'state-root': stateRoot, 'tmp-sweep-root': root,
      'lock-root': join(dir, 'locks'), 'self-sync-dir': join(dir, 'sync'), 'logs-dir': join(dir, 'logs'),
      'no-gh': true, 'no-diagnose': true, 'no-notify': true };
    const tmpSweepRun = vi.fn(() => 'p1\nn/unrelated\n');
    const path = join(root, 'gh-t-AbC123'); oldEntry(path);
    const first = await tick(flags, { tmpSweepRun });
    expect(first.tmpSweep).toMatchObject({ deleted: 1, complete: true });
    expect(first.claudeJobsArchive).toBeNull();
    expect(existsSync(path)).toBe(false);
    const stamp = JSON.parse(readFileSync(join(hd, 'state.json'), 'utf8')).tmpSweep;
    expect(stamp).toMatchObject({ deleted: 1, complete: true, at: expect.any(Number), completedAt: expect.any(Number) });
    oldEntry(path);
    expect((await tick(flags, { tmpSweepRun })).tmpSweep).toBeNull();
    expect(existsSync(path)).toBe(true);
    expect(JSON.parse(readFileSync(join(hd, 'state.json'), 'utf8')).tmpSweep).toEqual(stamp);
    delete flags['tmp-sweep-root'];
    flags['state-root'] = join(dir, 'fresh-state');
    expect((await tick(flags, { tmpSweepRun })).tmpSweep).toBeNull();
    expect(tmpSweepRun).toHaveBeenCalledTimes(1);
    flags['tmp-sweep-root'] = root;
    flags['state-root'] = stateRoot;
    writeFileSync(join(hd, 'config.json'), JSON.stringify({ tmpSweepOlderThanMs: 0, tmpSweepEveryMs: 0, tmpSweepMaxDeletesPerRun: 1 }));
    oldEntry(join(root, 'gh-t-AbC124'));
    const capped = await tick(flags, { tmpSweepRun });
    expect(capped.tmpSweep).toMatchObject({ deleted: 1, complete: false, nextCursor: 'gh-t-AbC123' });
    expect(JSON.parse(readFileSync(join(hd, 'state.json'), 'utf8')).tmpSweep.nextCursor).toBe('gh-t-AbC123');
    oldEntry(path); // recreated behind the cursor: this tick must resume beyond it
    expect(JSON.parse(readFileSync(join(hd, 'state.json'), 'utf8')).tmpSweep.completedAt).toBeUndefined();
    writeFileSync(join(hd, 'config.json'), JSON.stringify({ tmpSweepOlderThanMs: 0 }));
    expect((await tick(flags, { tmpSweepRun })).tmpSweep).toMatchObject({ deleted: 1, complete: true, nextCursor: null });
    expect(existsSync(path)).toBe(true);
    flags['state-root'] = join(dir, 'dry-state');
    const dryHd = healthDir(flags['state-root']); mkdirSync(dryHd, { recursive: true });
    writeFileSync(join(dryHd, 'config.json'), JSON.stringify({ tmpSweepOlderThanMs: 0 }));
    expect((await tick({ ...flags, 'dry-run': true }, { tmpSweepRun })).tmpSweep.deleted).toBe(1);
    expect(existsSync(path)).toBe(true);
    expect(existsSync(join(dryHd, 'state.json'))).toBe(false);
    const failed = await tick(flags, { tmpSweepRun: () => { throw Error('lsof unavailable'); } });
    expect(failed.probeErrors.tmpSweep).toBeTruthy();
    expect(failed.tmpSweep).toBeNull();
    expect(existsSync(path)).toBe(true);
    flags['tmp-sweep-root'] = join(root, 'file');
    writeFileSync(flags['tmp-sweep-root'], 'not a directory');
    expect((await tick(flags, { tmpSweepRun })).probeErrors.tmpSweep).toBeTruthy();
  }, 30000);
});

describe('Claude jobs archive tick integration', () => {
  it('persists cadence, retries incomplete runs, and requires explicit roots in fixture/dry ticks', async () => {
    const jobs = join(dir, 'jobs'); mkdirSync(jobs);
    const archive = join(dir, 'archive');
    const stateRoot = join(dir, 'archive-state'); const hd = healthDir(stateRoot); mkdirSync(hd, { recursive: true });
    const config = (extra = {}) => writeFileSync(join(hd, 'config.json'), JSON.stringify({ claudeJobsArchiveOlderThanMs: 0, ...extra }));
    const job = (id) => { mkdirSync(join(jobs, id)); writeFileSync(join(jobs, id, 'state.json'), '{"state":"done"}'); utimesSync(join(jobs, id, 'state.json'), new Date(0), new Date(0)); };
    const flags = { 'state-root': stateRoot, 'claude-jobs-root': jobs, 'claude-jobs-archive-root': archive,
      'lock-root': join(dir, 'locks'), 'self-sync-dir': join(dir, 'sync'), 'logs-dir': join(dir, 'logs'),
      'no-gh': true, 'no-diagnose': true, 'no-notify': true };
    config(); job('a');
    const first = await tick(flags);
    expect(first.claudeJobsArchive).toMatchObject({ moved: 1, complete: true });
    expect(first.tmpSweep).toBeNull();
    expect(existsSync(join(jobs, 'a'))).toBe(false);
    const stamp = JSON.parse(readFileSync(join(hd, 'state.json'), 'utf8')).claudeJobsArchive;
    expect(stamp.completedAt).toEqual(expect.any(Number));
    job('b');
    expect((await tick(flags)).claudeJobsArchive).toBeNull();
    expect(JSON.parse(readFileSync(join(hd, 'state.json'), 'utf8')).claudeJobsArchive).toEqual(stamp);
    config({ claudeJobsArchiveEveryMs: 0, claudeJobsArchiveMaxMovesPerRun: 1 }); job('c');
    expect((await tick(flags)).claudeJobsArchive).toMatchObject({ moved: 1, complete: false });
    expect(JSON.parse(readFileSync(join(hd, 'state.json'), 'utf8')).claudeJobsArchive.completedAt).toBeUndefined();
    config();
    expect((await tick(flags)).claudeJobsArchive).toMatchObject({ moved: 1, complete: true });
    flags['state-root'] = join(dir, 'dry-archive-state'); job('d');
    expect((await tick({ ...flags, 'dry-run': true })).claudeJobsArchive.moved).toBe(1);
    expect(existsSync(join(jobs, 'd'))).toBe(true);
    expect(existsSync(join(healthDir(flags['state-root']), 'state.json'))).toBe(false);
    delete flags['claude-jobs-root'];
    expect((await tick(flags)).claudeJobsArchive).toBeNull();
    expect((await tick({ ...flags, 'dry-run': true })).claudeJobsArchive).toBeNull();
  }, 30000);
});

// The hook is intentionally disabled for fixture roots and dry-run ticks.
it('skips card batch sealing for state-root and dry-run ticks', async () => {
  cardBatchSeal.mockClear();
  await tick({ 'no-diagnose': true, 'state-root': dir, 'dry-run': true, 'logs-dir': join(dir, 'logs'), 'lock-root': join(dir, 'locks') });
  expect(cardBatchSeal).not.toHaveBeenCalled();
});

it('records a cardBatchSeal launch error as a probe error', async () => {
  sealTestRoot.path = dir;
  const hd = healthDir(dir); mkdirSync(hd, { recursive: true });
  writeFileSync(join(hd, 'config.json'), JSON.stringify({ tmpSweepEnabled: false, claudeJobsArchiveEnabled: false }));
  const ps = join(dir, 'ps.txt'); writeFileSync(ps, '');
  cardBatchSeal.mockImplementationOnce(() => { throw Error('seal launch failed'); });
  try {
    const out = await tick({ 'logs-dir': join(dir, 'logs'), 'lock-root': join(dir, 'locks'),
      'self-sync-dir': join(dir, 'sync'), 'ps-fixture': ps, 'no-gh': true, 'no-diagnose': true });
    expect(out.probeErrors.cardBatchSeal).toBe('seal launch failed');
    expect(cardBatchSeal).toHaveBeenCalledWith({ now: expect.any(Number) });
  } finally { sealTestRoot.path = null; }
});

// quietHours (card xmvc6oc): the breakthrough rule is "a daemon DOWN >= 30 min", so the alert must carry how long the
// daemon has been silent — not how old the episode is (which is ~0 on the opening alert, i.e. always held overnight).
describe('quietHours: a daemon-silent alert carries the silence duration, not the episode age', () => {
  const start = 1790882705935;
  const minute = 60_000;
  afterEach(() => { episodeReplay.probes = null; episodeReplay.send.mockClear(); });

  it('opening alert after 65 silent minutes says downForMs ~65 min, so it breaks through overnight', async () => {
    const flags = { 'state-root': join(dir, 'state'), 'logs-dir': join(dir, 'logs'),
      'lock-root': join(dir, 'locks'), 'self-sync-dir': join(dir, 'sync'), 'no-gh': true, 'no-diagnose': true };
    for (const name of ['logs-dir', 'lock-root', 'self-sync-dir']) mkdirSync(flags[name], { recursive: true });
    const probes = (now, text, over) => ({
      prs: [], agents: [], operationRuns: [],
      leases: [{ log: 'fix-dispatch-daemon', role: 'reconcile-fix-dispatch-daemon', pid: 4242, pidAlive: true, heartbeatAt: now }],
      daemonLogs: [{ name: 'fix-dispatch-daemon', mtimeMs: start, sizeBytes: text.length || 100, text, bootstrap: false, defaultIntervalMs: 120_000, ...over }],
    });
    episodeReplay.probes = probes(start, 'fix-dispatch-daemon: tick (1) — dispatched 1, refused 0');
    await tick({ ...flags, now: new Date(start).toISOString() });
    episodeReplay.send.mockClear();
    const later = start + 65 * minute;
    episodeReplay.probes = probes(later, '');
    const r = await tick({ ...flags, now: new Date(later).toISOString() });
    expect(r.transitions).toContainEqual({ type: 'opened', key: 'daemon-silent::fix-dispatch-daemon' });
    const call = episodeReplay.send.mock.calls.map(([n]) => n).find((n) => /daemon-silent/.test(n.title));
    expect(call.emergency.kind).toBe('daemon-down');
    expect(call.emergency.downForMs).toBeGreaterThanOrEqual(60 * minute);
    expect(call.emergency.downForMs).toBeLessThan(70 * minute);
  });
});

// A daemon that dies is first seen minutes after the fact — below the 30-minute breakthrough — so its opening alert
// is held overnight. The breakthrough depends on elapsed time, so the held alert must be re-sent once the silence
// crosses the threshold (nothing else re-alerts for hours).
describe('quietHours: a held daemon-silent alert is re-sent as an emergency once the silence crosses the threshold', () => {
  const start = 1790882705935;
  const minute = 60_000;
  afterEach(() => { episodeReplay.probes = null; episodeReplay.send.mockReset(); episodeReplay.send.mockImplementation(() => ({ ok: true })); });

  it('dead daemon: opening alert held at ~3 min, re-sent once at >= 30 min, then not again', async () => {
    const flags = { 'state-root': join(dir, 'state'), 'logs-dir': join(dir, 'logs'),
      'lock-root': join(dir, 'locks'), 'self-sync-dir': join(dir, 'sync'), 'no-gh': true, 'no-diagnose': true };
    for (const name of ['logs-dir', 'lock-root', 'self-sync-dir']) mkdirSync(flags[name], { recursive: true });
    const probes = (now, text, pidAlive) => ({
      prs: [], agents: [], operationRuns: [],
      leases: [{ log: 'fix-dispatch-daemon', role: 'reconcile-fix-dispatch-daemon', pid: 4242, pidAlive, heartbeatAt: start }],
      daemonLogs: [{ name: 'fix-dispatch-daemon', mtimeMs: start, sizeBytes: text.length || 100, text, bootstrap: false, defaultIntervalMs: 120_000 }],
    });
    const run = async (offsetMin, text, pidAlive) => {
      const now = start + offsetMin * minute;
      episodeReplay.probes = probes(now, text, pidAlive);
      return tick({ ...flags, now: new Date(now).toISOString() });
    };
    const silentCalls = () => episodeReplay.send.mock.calls.map(([n]) => n).filter((n) => /daemon-silent/.test(n.title));
    await run(0, 'fix-dispatch-daemon: tick (1) — dispatched 1, refused 0', true);
    episodeReplay.send.mockReset();
    episodeReplay.send.mockImplementation(() => ({ ok: true, suppressed: true })); // quiet hours hold everything below the threshold
    await run(3, '', false);
    expect(silentCalls()).toHaveLength(1);
    expect(silentCalls()[0].emergency.downForMs).toBeLessThan(30 * minute);
    await run(20, '', false);
    expect(silentCalls()).toHaveLength(1); // still below the threshold: no re-send
    episodeReplay.send.mockImplementation(() => ({ ok: true })); // delivered this time
    await run(35, '', false);
    expect(silentCalls()).toHaveLength(2);
    expect(silentCalls()[1].emergency.downForMs).toBeGreaterThanOrEqual(30 * minute);
    await run(40, '', false);
    expect(silentCalls()).toHaveLength(2); // delivered once: not nagged every tick
  });
});

// quietHours (card xmvc6oc): the main-red breakthrough must be wired to the health alert a red main really produces
// (`pre-existing-red-on-main`, titled `Health: pre-existing-red-on-main — main:<sha>`), not just to a title guess.
describe('quietHours: the main-red health smell is tagged as a main-red emergency', () => {
  const at2am = Date.parse('2026-10-09T02:00:00-04:00');
  const redMain = { smell: 'pre-existing-red-on-main', subject: 'main:efd88abcc', measure: { baseSha: 'efd88abcc00' } };

  it('breakthroughEmergency tags the red-main smell {kind:main-red} and a silent daemon {kind:daemon-down}', () => {
    expect(breakthroughEmergency(redMain)).toEqual({ kind: 'main-red' });
    expect(breakthroughEmergency({ smell: 'daemon-silent', measure: { silentForMs: 45 * 60_000 } })).toEqual({ kind: 'daemon-down', downForMs: 45 * 60_000 });
    expect(breakthroughEmergency({ smell: 'red-pr-unattended', subject: 'PR #1' })).toBeUndefined();
  });

  it('the tagged red-main alert is delivered at 02:00 ET, an untagged routine smell is held', () => {
    const title = `Health: ${redMain.smell} — ${redMain.subject}`;
    const tagged = { title, emergency: breakthroughEmergency(redMain) };
    expect(decideDelivery(tagged, { now: at2am, settings: DEFAULT_QUIET_SETTINGS }).deliver).toBe(true);
    expect(decideDelivery({ title: 'Health: red-pr-unattended — PR #1' }, { now: at2am, settings: DEFAULT_QUIET_SETTINGS }).deliver).toBe(false);
  });
});

// Operator ruling 2026-10-09 ("Add it", PR #4461): a red main is on the always-notify list, so in the default shadow mode
// it produces a real alert, carries the main-red tag, breaks through quiet hours, and fires once per broken main commit.
describe('quietHours: a red main is wired end to end (real tick, shadow mode → send → delivery gate)', () => {
  const start = Date.parse('2026-10-09T02:00:00-04:00');
  const minute = 60_000;
  afterEach(() => { episodeReplay.probes = null; episodeReplay.send.mockReset(); episodeReplay.send.mockImplementation(() => ({ ok: true })); });
  const marker = (baseSha) => ({
    status: 'red', redCause: 'pre-existing-on-main', head: 'h1', sha: 'h1', pool: 'p', lane: 1,
    redCauseEvidence: { baseSha, tests: [{ file: 'a.test.mjs', name: 'x' }] },
  });
  const setup = () => {
    const flags = { 'state-root': join(dir, 'state'), 'logs-dir': join(dir, 'logs'),
      'lock-root': join(dir, 'locks'), 'self-sync-dir': join(dir, 'sync'), 'no-gh': true, 'no-diagnose': true };
    for (const name of ['logs-dir', 'lock-root', 'self-sync-dir']) mkdirSync(flags[name], { recursive: true });
    // `baseShas` empty → the lanes stopped showing the red sha (the episode closes after its clean streak).
    const run = (offset, baseShas) => {
      const now = start + offset * minute;
      episodeReplay.probes = { prs: [], agents: [], operationRuns: [], leases: [], daemonLogs: [], laneVerifyMarkers: baseShas.map(marker) };
      return tick({ ...flags, now: new Date(now).toISOString() });
    };
    const redCalls = () => episodeReplay.send.mock.calls.map(([n]) => n).filter((n) => /pre-existing-red-on-main/.test(n.title));
    return { run, redCalls };
  };

  it('alerts in shadow mode with the main-red tag; the gate delivers it at 02:00 ET while a routine alert is held', async () => {
    const { run, redCalls } = setup();
    await run(0, ['efd88abcc00']);
    expect(redCalls()).toHaveLength(1);
    expect(redCalls()[0].title).toBe('Health: pre-existing-red-on-main — main:efd88abcc');
    expect(redCalls()[0].emergency).toEqual({ kind: 'main-red' });
    expect(decideDelivery(redCalls()[0], { now: start, settings: DEFAULT_QUIET_SETTINGS }).deliver).toBe(true);
    expect(decideDelivery({ title: 'Health: red-pr-unattended — PR #1' }, { now: start, settings: DEFAULT_QUIET_SETTINGS }).deliver).toBe(false);
  });

  it('alerts once per break: no repeat on later ticks, past the 4 h reminder, as main\'s tip moves, or after a close and reopen', async () => {
    const { run, redCalls } = setup();
    await run(0, ['efd88abcc00']);
    await run(1, ['efd88abcc00']);
    await run(5 * 60, ['efd88abcc00']); // past reminderAfterMs (4 h): the reminder must not re-alert
    expect(redCalls()).toHaveLength(1);
    await run(5 * 60 + 1, ['0123456789ab']); // main merged: lanes now verify at a NEW tip while main is still red
    await run(5 * 60 + 2, ['0123456789ab', 'aaaaaaaaaaaa']); // two lanes, two tips, same tick
    await run(5 * 60 + 5, ['aaaaaaaaaaaa']);
    await run(5 * 60 + 6, []); await run(5 * 60 + 7, []); // lanes go quiet briefly → episode closes
    await run(5 * 60 + 8, ['aaaaaaaaaaaa']); // reappears inside the 60 min window → same break
    expect(redCalls()).toHaveLength(1);
    await run(5 * 60 + 9 + 120, ['bbbbbbbbbbbb']); // red again two hours later, after a gap → a new break alerts
    expect(redCalls()).toHaveLength(2);
    expect(redCalls()[1].title).toBe('Health: pre-existing-red-on-main — main:bbbbbbbbb');
  });

  it('retries a failed send on the next tick until it is delivered, then stops', async () => {
    const { run, redCalls } = setup();
    episodeReplay.send.mockImplementation(() => ({ ok: false, error: 'osascript failed' }));
    await run(0, ['efd88abcc00']);
    await run(1, ['efd88abcc00']);
    expect(redCalls()).toHaveLength(2);
    episodeReplay.send.mockImplementation(() => ({ ok: true }));
    await run(2, ['efd88abcc00']);
    await run(3, ['efd88abcc00']);
    expect(redCalls()).toHaveLength(3);
  });

  it('yields to an open main-ci-red episode (it already tells the operator about this break)', () => {
    const redMain = { id: 'a', smell: 'pre-existing-red-on-main', subject: 'main:abc' };
    const ciRed = { id: 'c', smell: 'main-ci-red', subject: 'main:def', status: 'open' };
    expect(isRepeatAlert(redMain, { episodes: { c: ciRed }, history: [] }, start)).toBe(true);
    expect(isRepeatAlert(redMain, { episodes: {}, history: [] }, start)).toBe(false);
    expect(isRepeatAlert(ciRed, { episodes: { c: ciRed }, history: [] }, start)).toBe(false); // main-ci-red is never held back
    expect(breakthroughEmergency({ smell: 'main-ci-red' })).toEqual({ kind: 'main-red' });
  });

  it('ignores a marker whose baseSha is not a sha (a lane-written marker must not raise or crash a main-red alert)', async () => {
    const { run, redCalls } = setup();
    await run(0, [{ not: 'a string' }, 'zz; rm -rf', '']);
    expect(redCalls()).toHaveLength(0);
  });
});

// Card 5653: the review daemon's structured hold snapshots through the real shell (log read → fold → smell → notify).
describe('operator-hold-aged: real log, persisted state, shadow-mode delivery', () => {
  const WE = 'web-everything/web-everything';
  const start = Date.parse('2026-10-15T14:00:00-04:00'); // daytime ET
  const minute = 60_000;
  afterEach(() => { episodeReplay.probes = null; episodeReplay.send.mockReset(); episodeReplay.send.mockImplementation(() => ({ ok: true })); });
  const rec = (at, holds, repo = WE) => `${new Date(at).toISOString()} review-daemon: operator-holds ${JSON.stringify({ version: 1, repo, observedAt: at, intervalMs: 120_000, holds })}\n`;
  const setup = () => {
    const logsDir = join(dir, 'logs');
    // Hermetic machine probes: the real `ps`, load average and heavy-admission queue vary with the runner's load, so
    // an unrelated smell could open and close between two ticks and read as an operator-hold transition.
    const fixtures = join(dir, 'fixtures');
    mkdirSync(fixtures, { recursive: true });
    const psPath = join(fixtures, 'ps.txt'); writeFileSync(psPath, '  PID  PPID %CPU     ELAPSED COMMAND\n    1     0   0.0  05-01:00:00 /sbin/launchd\n');
    const loadPath = join(fixtures, 'load.json'); writeFileSync(loadPath, JSON.stringify({ load1: 0.5, load5: 0.5, load15: 0.5, cpuCount: 8 }));
    const heavyPath = join(fixtures, 'heavy.json'); writeFileSync(heavyPath, JSON.stringify({ cap: 2, fastSlots: 0, heldCount: 0, freeCount: 2, held: [], waiting: [] }));
    const flags = { 'state-root': join(dir, 'state'), 'logs-dir': logsDir, 'lock-root': join(dir, 'locks'), 'self-sync-dir': join(dir, 'sync'), 'no-gh': true, 'no-diagnose': true,
      'ps-fixture': psPath, 'machine-load-fixture': loadPath, 'heavy-status-file': heavyPath };
    for (const name of ['logs-dir', 'lock-root', 'self-sync-dir']) mkdirSync(flags[name], { recursive: true });
    const log = join(logsDir, 'review-daemon.log');
    const hold = [{ prNumber: 4433, kind: 'cap-exhausted' }];
    // Append the 2-minute snapshots in (from, to], then run one health tick at `to`.
    const run = (to, holds, from = to - 6) => {
      let text = '';
      for (let m = from + 2; m <= to; m += 2) text += rec(start + m * minute, holds);
      appendFileSync(log, text);
      return tick({ ...flags, now: new Date(start + to * minute).toISOString() });
    };
    const holdCalls = () => episodeReplay.send.mock.calls.map(([n]) => n).filter((n) => /operator-hold-aged/.test(n.title));
    return { run, hold, log, flags, holdCalls };
  };

  it('opens once past the threshold in shadow mode with a scrubbed, untagged notification; clears on a confirmed empty snapshot; a return restarts the age', async () => {
    const { run, hold, holdCalls, flags } = setup();
    writeFileSync(join(flags['logs-dir'], 'review-daemon.log'), '');
    await run(0, hold, -4);
    for (const at of [6, 12, 18, 24]) await run(at, hold);
    expect(holdCalls()).toHaveLength(0);          // 24 minutes: below the 30-minute default
    for (const at of [30, 36]) await run(at, hold);
    expect(holdCalls()).toHaveLength(1);
    expect(holdCalls()[0].title).toBe(`Health: operator-hold-aged — ${WE}#4433:cap-exhausted`);
    expect(holdCalls()[0].emergency).toBeUndefined();   // no quiet-hours breakthrough
    expect(holdCalls()[0].body).toContain('cap-exhausted');
    for (const at of [42, 48, 54, 60]) await run(at, hold);
    expect(holdCalls()).toHaveLength(1);          // one alert per episode, no reminder before the interval
    const cleared = await run(66, [], 60);
    expect(cleared.transitions.some((t) => t.type === 'closed' && t.key.startsWith('operator-hold-aged'))).toBe(true);
    await run(78, hold, 66);                      // returned: a fresh age, below threshold
    expect(holdCalls()).toHaveLength(1);
    const persisted = JSON.parse(readFileSync(join(healthDir(flags['state-root']), 'state.json'), 'utf8'));
    expect(persisted.operatorHolds.repos[WE].keys['4433|cap-exhausted']).toBeDefined();
  });

  it('the opening alert follows the ordinary quiet-hours gate: held at 02:00 ET, delivered at 14:00 ET, never a breakthrough', async () => {
    const { run, hold, holdCalls, flags } = setup();
    writeFileSync(join(flags['logs-dir'], 'review-daemon.log'), '');
    await run(0, hold, -4);
    for (const at of [6, 12, 18, 24, 30, 36]) await run(at, hold);
    const call = holdCalls()[0];
    expect(decideDelivery(call, { now: Date.parse('2026-10-15T02:00:00-04:00'), settings: DEFAULT_QUIET_SETTINGS }).deliver).toBe(false);
    expect(decideDelivery(call, { now: start, settings: DEFAULT_QUIET_SETTINGS }).deliver).toBe(true);
  });

  it('holds a half-written final record until its newline arrives and never reads it as an empty set', async () => {
    const { run, hold, log, holdCalls, flags } = setup();
    writeFileSync(log, '');
    await run(0, hold, -4);
    for (const at of [6, 12, 18, 24, 30, 36]) await run(at, hold);
    expect(holdCalls()).toHaveLength(1);
    const full = rec(start + 38 * minute, []);
    appendFileSync(log, full.slice(0, 60));
    const partial = await tick({ ...flags, now: new Date(start + 40 * minute).toISOString() });
    expect(partial.transitions.some((t) => t.type === 'closed' && t.key.startsWith('operator-hold-aged'))).toBe(false);
    appendFileSync(log, full.slice(60));
    const done = await tick({ ...flags, now: new Date(start + 42 * minute).toISOString() });
    expect(done.transitions.some((t) => t.type === 'closed' && t.key.startsWith('operator-hold-aged'))).toBe(true);
  });

  it('a missing review log is unknown, not clearance: an open episode survives it', async () => {
    const { run, hold, log, flags } = setup();
    writeFileSync(log, '');
    await run(0, hold, -4);
    for (const at of [6, 12, 18, 24, 30, 36]) await run(at, hold);
    rmSync(log);
    const out = await tick({ ...flags, now: new Date(start + 60 * minute).toISOString() });
    expect(out.transitions.some((t) => t.type === 'closed' && t.key.startsWith('operator-hold-aged'))).toBe(false);
    const persisted = JSON.parse(readFileSync(join(healthDir(flags['state-root']), 'state.json'), 'utf8'));
    expect(Object.keys(persisted.episodes).some((k) => k.startsWith('operator-hold-aged'))).toBe(true);
  });
});

it('attempts needs-you feed supervision through injected deps and contains errors', async () => {
  sealTestRoot.path = dir;
  const ensureNeedsYouFeedJob = vi.fn(() => { throw Error('feed launch failed'); });
  const hd = healthDir(dir); mkdirSync(hd, { recursive: true });
  writeFileSync(join(hd, 'config.json'), JSON.stringify({ tmpSweepEnabled: false, claudeJobsArchiveEnabled: false }));
  const ps = join(dir, 'ps.txt'); writeFileSync(ps, '');
  const flags = { 'logs-dir': join(dir, 'logs'), 'lock-root': join(dir, 'locks'),
    'self-sync-dir': join(dir, 'sync'), 'ps-fixture': ps, 'no-gh': true, 'no-diagnose': true };
  try {
    const out = await tick(flags, { ensureNeedsYouFeedJob });
    expect(ensureNeedsYouFeedJob).toHaveBeenCalledTimes(1);
    expect(out.probeErrors.needsYouFeed).toBe('feed launch failed');
    await tick({ ...flags, 'dry-run': true }, { ensureNeedsYouFeedJob });
    await tick({ ...flags, 'state-root': dir }, { ensureNeedsYouFeedJob });
    expect(ensureNeedsYouFeedJob).toHaveBeenCalledTimes(1);
  } finally { sealTestRoot.path = null; }
});

it('wires each review sweep and disk probe into tick and publishes distinct opening events', async () => {
  sealTestRoot.path = dir;
  const hd = healthDir(dir); mkdirSync(hd, { recursive: true });
  const path = join(dir, 'attention.jsonl');
  vi.stubEnv('WE_NEEDS_YOU_FEED', path);
  const now = Date.parse('2026-10-17T12:00:00Z');
  writeFileSync(join(hd, 'config.json'), JSON.stringify({ tmpSweepEnabled: true, claudeJobsArchiveEnabled: false, closeAfter: 1 }));
  writeFileSync(join(hd, 'state.json'), JSON.stringify({ tmpSweep: { completedAt: now } }));
  const ps = join(dir, 'ps.txt'); writeFileSync(ps, '');
  const flags = { 'logs-dir': join(dir, 'logs'), 'lock-root': join(dir, 'locks'),
    'self-sync-dir': join(dir, 'sync'), 'ps-fixture': ps, 'tmp-sweep-root': dir,
    'no-gh': true, 'no-diagnose': true };
  sweepReviewTmp.mockClear(); probeDiskSpace.mockClear();
  sweepReviewTmp.mockReturnValue({ directories: 0, files: 0, bytesFreed: 0, busy: 0, errors: 0 });
  probeDiskSpace.mockReturnValue({ freeGb: 9 });
  const deps = { smells: [diskSpaceSmell], ensureNeedsYouFeedJob: () => ({ enqueued: false }) };
  try {
    const first = await tick({ ...flags, now: new Date(now).toISOString() }, deps);
    expect(first.transitions.some(t => t.type === 'opened' && t.key === 'disk-space::data-volume')).toBe(true);
    expect(sweepReviewTmp).toHaveBeenCalledWith(expect.objectContaining({ tmpRoot: dir, now, dryRun: false }));
    expect(probeDiskSpace).toHaveBeenCalledTimes(1);
    expect(replay({ path })).toHaveLength(1);
    await tick({ ...flags, now: new Date(now + 1000).toISOString() }, deps);
    expect(replay({ path })).toHaveLength(1); // still open, no duplicate
    probeDiskSpace.mockReturnValue({ freeGb: 40 });
    const closed = await tick({ ...flags, now: new Date(now + 2000).toISOString() }, deps);
    expect(closed.transitions.some(t => t.type === 'closed')).toBe(true);
    probeDiskSpace.mockReturnValue({ freeGb: 9 });
    await tick({ ...flags, now: new Date(now + 3000).toISOString() }, deps);
    expect(replay({ path })).toHaveLength(2);
    const events = unacknowledged({ path });
    expect(events).toHaveLength(2); // separate openings within the same minute
    expect(new Set(events.map(e => `${e.repo}#${e.pr}@${e.head}:${e.kind}`)).size).toBe(2);
    for (const e of events) expect(e).toMatchObject({ repo: expect.any(String), pr: 0, head: expect.any(String), kind: 'disk-space' });
    probeDiskSpace.mockReturnValue({ freeGb: 40 });
    await tick({ ...flags, now: new Date(now + 4000).toISOString() }, deps);
    probeDiskSpace.mockReturnValue({ freeGb: 9 });
    const sweepCalls = sweepReviewTmp.mock.calls.length;
    const dry = await tick({ ...flags, 'dry-run': true, now: new Date(now + 5000).toISOString() }, deps);
    expect(dry.transitions.some(t => t.type === 'opened')).toBe(true);
    expect(replay({ path })).toHaveLength(2);
    expect(sweepReviewTmp).toHaveBeenCalledTimes(sweepCalls + 1);
    expect(sweepReviewTmp).toHaveBeenLastCalledWith(expect.objectContaining({ dryRun: true }));
    const fixture = await tick({ ...flags, 'tmp-sweep-root': undefined, 'state-root': dir, now: new Date(now + 6000).toISOString() }, deps);
    expect(fixture.transitions.some(t => t.type === 'opened')).toBe(true);
    expect(replay({ path })).toHaveLength(2);
    expect(sweepReviewTmp).toHaveBeenCalledTimes(sweepCalls + 1);
  } finally {
    sealTestRoot.path = null; vi.unstubAllEnvs();
    sweepReviewTmp.mockReset(); probeDiskSpace.mockReset();
    const real = await vi.importActual('../review-tmp-health.mjs');
    sweepReviewTmp.mockImplementation(real.sweepReviewTmp); probeDiskSpace.mockImplementation(real.probeDiskSpace);
  }
}, 30000);


describe('REDTEAM-STUCK-PENDING probe evidence', () => {
  const pending = { number: 71, labels: [{ name: 'review:pending' }, { name: 'red-team:pending' }] };
  it('reads one bounded timeline per non-draft pending PR and selects the latest pending addition', () => {
    const calls = [];
    const exec = (_bin, args) => {
      if (args[1] === 'list') return JSON.stringify([pending, { ...pending, number: 72, isDraft: true },
        { number: 73, labels: [{ name: 'review:pending' }] }]);
      calls.push(args);
      return JSON.stringify({ data: { repository: { pullRequest: { timelineItems: { nodes: [
        { createdAt: '2026-11-20T00:00:00Z', label: { name: 'red-team:pending' } },
        { createdAt: '2026-11-24T00:00:00Z', label: { name: 'red-team:pending' } },
        { createdAt: '2026-11-25T00:00:00Z', label: { name: 'other' } },
      ] } } } } });
    };
    const rows = probePrs({ exec, drainOptions: { env: {}, tool: { redTeamPendingMaxMin: 23 }, platform: {} } });
    expect(calls).toHaveLength(rows.length / 3);
    expect(calls.every(args => args[0] === 'api' && args.join(' ').includes('last:30,itemTypes:[LABELED_EVENT]'))).toBe(true);
    expect(rows[0]).toMatchObject({ redTeamPendingSince: '2026-11-24T00:00:00Z', redTeamPendingMaxMin: 23 });
    expect(rows[1].redTeamPendingSince).toBeNull();
  });
  it.each(['throw', 'deferred', 'missing'])('unreadable timeline is unknown: %s', mode => {
    const rows = probePrs({ exec: (_bin, args) => {
      if (args[1] === 'list') return JSON.stringify([pending]);
      if (mode === 'throw') throw new Error('unreadable');
      return JSON.stringify(mode === 'deferred' ? { deferred: true } : { data: {} });
    } });
    expect(rows[0].redTeamPendingSince).toBeNull();
  });
  it.each(['limit', 'deferred'])('marks incomplete inventory: %s', mode => {
    const rows = probePrs({ exec: () => JSON.stringify(mode === 'limit'
      ? Array.from({ length: 100 }, (_, i) => ({ number: i + 1, labels: [{ name: 'review:pending' }] }))
      : { deferred: true }) });
    expect(rows.inventoryComplete).toBe(false);
    if (rows.length) expect(rows.every(row => row.inventoryComplete === false)).toBe(true);
  });
});


describe('REDTEAM-STUCK-PENDING audit regressions', () => {
  const labels = [{ name: 'review:pending' }, { name: 'red-team:pending' }];
  const drainOptions = { env: {}, tool: { redTeamPendingMaxMin: 23 }, platform: {} };
  const timeline = JSON.stringify({ data: { repository: { pullRequest: { timelineItems: { nodes: [
    { createdAt: '2026-11-24T00:00:00Z', label: { name: 'red-team:pending' } },
  ] } } } } });
  it.each([false, true, undefined, null, 'false'])(
    'fresh pending labels with cached draft status use validated live draft evidence: %j', liveDraft => {
      const now = Date.parse('2026-11-24T12:00:00Z');
      const pr = { repo: 'web-everything/web-everything', number: 1, headRefOid: 'abcdef123456',
        labels, isDraft: false, redTeamPendingSince: '2026-11-24T00:00:00Z', redTeamPendingMaxMin: 23 };
      const step = (state, prs) => stepEpisodes(state, [{ smell: redTeamPendingSmell,
        results: redTeamPendingSmell.evaluate({ prs }, { now }) }], now);
      const opened = step(emptyHealthState(), [pr]).state;
      expect(Object.keys(opened.episodes)).toHaveLength(1);
      const reads = [];
      const rows = probePrs({ drainOptions, now, clock: () => now,
        openRedTeamPrs: ['web-everything/web-everything#1'],
        readSnapshot: ({ repo }) => repo === pr.repo ? [{ ...pr, labels: [labels[0]], isDraft: true }] : [],
        exec: (_bin, args) => {
          reads.push(args);
          if (args[0] === 'api') return timeline;
          return JSON.stringify({ labels, isDraft: liveDraft });
        } });
      const next = step(opened, rows);
      expect(next.transitions.some(t => t.type === 'closed')).toBe(liveDraft === true);
      expect(Object.keys(next.state.episodes)).toHaveLength(liveDraft === true ? 0 : 1);
      if (typeof liveDraft === 'boolean') {
        expect(rows[0]).toMatchObject({ cachedLabels: false, isDraft: liveDraft, labels });
        expect(reads.some(args => args[0] === 'api')).toBe(!liveDraft);
        if (!liveDraft) expect(rows[0]).toMatchObject({ redTeamPendingPartial: false,
          redTeamPendingSince: '2026-11-24T00:00:00Z' });
      } else expect(rows[0].cachedLabels).toBe(true);
    });
  it('fresh draft evidence replaces cached non-draft status', () => {
    const rows = probePrs({ drainOptions, openRedTeamPrs: ['web-everything/web-everything#1'],
      readSnapshot: ({ repo }) => repo === 'web-everything/web-everything'
        ? [{ number: 1, isDraft: false, labels: [labels[0]] }] : [],
      exec: () => JSON.stringify({ labels, isDraft: true }) });
    expect(rows[0]).toMatchObject({ cachedLabels: false, isDraft: true });
    expect(redTeamPendingSmell.evaluate({ prs: rows }, { now: Date.now() })[0]?.breach).toBe(false);
  });
  it('retains all 500 shared snapshot rows including pending beyond row 100', () => {
    const snapshot = Array.from({ length: 500 }, (_, i) => ({ number: i + 1, labels }));
    const rows = probePrs({ readSnapshot: () => snapshot, exec: () => timeline, drainOptions });
    expect(rows.filter(pr => pr.number === 500)).not.toHaveLength(0);
    expect(rows.length % 500).toBe(0);
    expect(rows.every(pr => pr.inventoryComplete === false && pr.cachedLabels === true)).toBe(true);
  });
  it('a shared snapshot below 500 is complete even above the gh fallback limit', () => {
    const rows = probePrs({ readSnapshot: () => Array.from({ length: 101 }, (_, i) => ({ number: i + 1, labels })), exec: () => timeline, drainOptions });
    expect(rows.inventoryComplete).toBe(true);
    expect(rows.every(pr => pr.inventoryComplete)).toBe(true);
  });
  it('shares a 60s deadline across repositories and clips the last timeline timeout', () => {
    let elapsed = 0;
    const timeouts = [];
    const rows = probePrs({ clock: () => elapsed, drainOptions, exec: (_bin, args, options) => {
      if (args[1] === 'list') return JSON.stringify([{ number: 1, labels }, { number: 2, labels }]);
      timeouts.push(options.timeoutMs);
      elapsed += 14000;
      return timeline;
    } });
    expect(timeouts).toEqual([15000, 15000, 15000, 15000, 4000]);
    expect(rows.at(-1)).toMatchObject({ redTeamPendingSince: null, redTeamPendingPartial: true });
  });
  it('a shared snapshot of non-pending PRs costs zero live pr view calls when no episode is open', () => {
    const reads = [];
    const snapshot = Array.from({ length: 40 }, (_, i) => ({ number: i + 1, labels: [{ name: 'review:pending' }] }));
    const rows = probePrs({ drainOptions, readSnapshot: () => snapshot, exec: (_bin, args) => { reads.push(args); return '{}'; } });
    expect(reads).toEqual([]);
    expect(rows.length).toBeGreaterThanOrEqual(40);
    expect(rows.every(pr => pr.cachedLabels === true)).toBe(true);
  });
  it('refreshes live labels only for PRs with an open episode, capped by the shared deadline', () => {
    let elapsed = 0;
    const reads = [];
    const snapshot = Array.from({ length: 40 }, (_, i) => ({ number: i + 1, labels: [{ name: 'review:pending' }] }));
    const rows = probePrs({ drainOptions, clock: () => elapsed, readSnapshot: ({ repo }) => (repo.endsWith('web-everything') ? snapshot : []),
      openRedTeamPrs: ['web-everything/web-everything#3', 'web-everything/web-everything#9'],
      exec: (_bin, args) => { reads.push(args); elapsed += 1000; return JSON.stringify({ labels: [], isDraft: false }); } });
    expect(reads.map(a => a[2])).toEqual(['3', '9']);
    expect(rows.filter(pr => pr.cachedLabels === false).map(pr => pr.number)).toEqual([3, 9]);
  });
  it.each(['fresh-clear', 'fresh-pending', 'failed', 'deferred', 'budget', 'invalid-labels'])('cached clear requires bounded fresh labels: %s', mode => {
    let elapsed = 0;
    const reads = [];
    const rows = probePrs({ clock: () => elapsed, drainOptions, openRedTeamPrs: ['web-everything/web-everything#1'],
      readSnapshot: () => { if (mode === 'budget') elapsed = 60000; return [{ number: 1, labels: [{ name: 'review:pending' }] }]; },
      exec: (_bin, args, options) => {
        reads.push({ args, options });
        if (mode === 'failed') throw new Error('unreadable');
        if (mode === 'deferred') return JSON.stringify({ deferred: true });
        if (args[0] === 'api') return timeline;
        return JSON.stringify({ labels: mode === 'invalid-labels' ? [null] : mode === 'fresh-pending' ? labels : [], isDraft: false });
      } });
    if (mode === 'budget') expect(reads).toEqual([]);
    else expect(reads[0]).toMatchObject({ args: ['pr', 'view', '1', '--repo', rows[0].repo, '--json', 'labels,isDraft'], options: { timeoutMs: 15000 } });
    if (mode.startsWith('fresh-')) {
      expect(rows[0].cachedLabels).toBe(false);
      expect(rows[0].labels).toEqual(mode === 'fresh-pending' ? labels : []);
    } else expect(rows[0].cachedLabels).toBe(true);
  });
});


describe('logged smell shell', () => {
  const at = Date.parse('2026-12-07T00:00:00Z');
  const subject = 'drain:enqueue-not-entering:#7747';
  const key = `${loggedSmell.id}::${subject}`;
  const opened = () => runHealthTick(undefined, { loggedSmells: { sources: { drain: {
    ok: true, ...parseLoggedSmells([0, 30, 60].map(n => `${new Date(at + n).toISOString()} SMELL enqueue-not-entering — #7747 fixture`).join('\n'), 'drain', at + 60),
  } } } }, [loggedSmell], at + 60, { config: { loggedSmellPersistMs: 60, loggedSmellQuietMs: 40 } }).state;
  const entry = state => Object.values(state.loggedSmellOutbox).find(e => e.episodeKey === key) ?? state.loggedSmellOutbox[key];
  const fixture = () => {
    const events = join(dir, 'events.jsonl');
    const statePath = join(dir, 'state.json');
    const persist = state => writeFileSync(statePath, JSON.stringify(state));
    const readState = () => JSON.parse(readFileSync(statePath, 'utf8'));
    const rows = () => existsSync(events) ? readFileSync(events, 'utf8').trim().split('\n').filter(Boolean).flatMap(line => { try { return [JSON.parse(line)]; } catch { return []; } }) : [];
    const log = vi.fn();
    const publish = (state, options = {}) => persistLoggedSmellEvents(state, {
      persist, fixture: true, env: { WE_DAEMON_EVENTS: events }, now: () => new Date(at + 60), log, ...options,
    });
    return { events, statePath, persist, readState, rows, log, publish };
  };
  const probeFixture = () => {
    const logsDir = join(dir, 'logs'), drainLogDir = join(dir, 'drain');
    mkdirSync(logsDir);
    writeFileSync(join(logsDir, 'review.log'), `${new Date(at).toISOString()} SMELL tick-starved — fixture\n`);
    return { logsDir, drainLogDir, logs: probeDaemonLogs(logsDir), now: at, subjects: { [subject]: { source: 'drain' } } };
  };
  const many = count => {
    const records = Array.from({ length: count }, (_, n) => [0, 30, 60].map(delta => ({
      atMs: at + delta, source: 'drain', smellId: 'tick-starved', ref: `#${n}`,
      line: 'fixture', lineHash: delta.toString(16).padStart(12, '0'),
    }))).flat();
    // 200 is the subject-memory limit. Additional reservations come from a later episode.
    const state = runHealthTick(undefined, { loggedSmells: { sources: { drain: { ok: true, records: records.slice(0, 600) } } } }, [loggedSmell], at + 60,
      { config: { loggedSmellPersistMs: 60, loggedSmellQuietMs: 40 } }).state;
    if (count > 200) {
      const next = opened();
      Object.assign(state.loggedSmellOutbox, next.loggedSmellOutbox);
      Object.assign(state.episodes, next.episodes);
      Object.assign(state.loggedSmells, next.loggedSmells);
    }
    return state;
  };

  it('logged smells: failed main log probe gives read-error and leaves cursors unchanged', () => {
    const options = probeFixture(), cursors = { review: { ino: 1, size: 0 } }, loopCursors = { daemon: { ino: 2, size: 0 } };
    const readLogs = vi.fn(() => { throw new Error('must not read logs again'); });
    const result = probeLoggedSmells({ ...options, logs: undefined, cursors, loopCursors, readLogs });
    expect(result.sources.review).toEqual({ ok: false, reason: 'read-error' });
    expect(readLogs).not.toHaveBeenCalled();
    expect(result).not.toHaveProperty('cursors');
    expect(result).not.toHaveProperty('loopCursors');
    expect(cursors).toEqual({ review: { ino: 1, size: 0 } });
    expect(loopCursors).toEqual({ daemon: { ino: 2, size: 0 } });
  });
  it('logged smells: quiet readable source with no new bytes is ok:true and its open episode closes after loggedSmellQuietMs plus the close count', () => {
    const options = probeFixture();
    mkdirSync(options.drainLogDir);
    writeFileSync(join(options.drainLogDir, 'daemon.log'), '');
    let state = opened(), cursors = {};
    for (const elapsed of [100, 110]) {
      const drainLogs = probeDaemonLogs(options.drainLogDir, cursors, { only: ['daemon'] });
      const probe = probeLoggedSmells({ ...options, now: at + elapsed, drainLogs });
      expect(drainLogs.samples[0].text).toBe('');
      expect(probe.sources.drain).toMatchObject({ ok: true, records: [] });
      state = runHealthTick(state, { loggedSmells: probe }, [loggedSmell], at + elapsed,
        { config: { loggedSmellPersistMs: 60, loggedSmellQuietMs: 40 } }).state;
      cursors = drainLogs.cursors;
    }
    expect(state.episodes[key]).toBeUndefined();
    expect(state.history.at(-1).status).toBe('closed');
  });

  it.each(['whole', 'prefix'])('smell-persisting: writer writes a %s then throws; retry yields exactly one parseable line', async mode => {
    const f = fixture();
    await f.publish(opened(), { appendFile: async (path, line) => {
      appendFileSync(path, mode === 'whole' ? line : line.slice(0, 40));
      throw new Error('write-then-throw');
    } });
    expect(entry(f.readState())).toMatchObject({ status: 'pending', attempts: 1 });
    await f.publish(f.readState(), { now: () => new Date(at + 600_060) });
    expect(f.rows().filter(row => row.kind === 'smell-persisting')).toHaveLength(1);
    expect(entry(f.readState()).status).toBe('published');
  });
  it('smell-persisting: state write before append fails; no append that tick', async () => {
    const f = fixture(), state = opened(), append = vi.fn();
    f.persist(state);
    await expect(f.publish(state, { persist: () => { throw new Error('disk full'); }, append })).rejects.toThrow('disk full');
    expect(append).not.toHaveBeenCalled();
    expect(entry(f.readState()).attempts).toBe(0);
    expect(f.rows()).toEqual([]);
  });
  it('smell-persisting: missing event file counts as not found and the event is appended', async () => {
    const f = fixture();
    await f.publish(opened());
    expect(f.rows()).toHaveLength(1);
    expect(entry(f.readState()).status).toBe('published');
  });
  it('smell-persisting: unterminated last fragment that parses and matches gets only a newline, no second event', async () => {
    const f = fixture(), state = opened(), appendFile = vi.fn(async (path, text) => appendFileSync(path, text));
    writeFileSync(f.events, JSON.stringify(entry(state).payload));
    await f.publish(state, { appendFile });
    expect(appendFile.mock.calls.map(([, text]) => text)).toEqual(['\n']);
    expect(f.rows()).toHaveLength(1);
    expect(entry(f.readState()).status).toBe('published');
  });
  it('smell-persisting: torn unparseable fragment from another writer does not count; event appended in one newline-prefixed call', async () => {
    const f = fixture(), state = opened(), appendFile = vi.fn(async (path, text) => appendFileSync(path, text));
    writeFileSync(f.events, `{"kind":"smell-persisting","eventId":"${entry(state).eventId}"`);
    await f.publish(state, { appendFile });
    expect(appendFile).toHaveBeenCalledTimes(1);
    expect(appendFile.mock.calls[0][1]).toMatch(/^\n\{"at":/);
    expect(f.rows().filter(row => row.kind === 'smell-persisting')).toHaveLength(1);
  });

  const advance = (state, elapsed, records = []) => runHealthTick(state, { loggedSmells: { sources: { drain: { ok: true, ...parseLoggedSmells(records.map(n => `${new Date(at + n).toISOString()} SMELL enqueue-not-entering — #7747 fixture`).join('\n'), 'drain', at + elapsed) } } } }, [loggedSmell], at + elapsed,
    { config: { loggedSmellPersistMs: 60, loggedSmellQuietMs: 40 } }).state;
  // Pin the base's persisted format independently of the current reservation builder.
  const legacyOutboxState = () => {
    const id = '2026-12-07-logged-smell-persisting-drain-enqueue-not-entering-7747-0000';
    const eventId = '05b010dba1f384ef';
    return { ...emptyHealthState(), history: [{ key, smell: loggedSmell.id, subject, id,
      openedAt: at + 60, closedAt: at + 110, status: 'closed' }], loggedSmellOutbox: {
      [key]: { eventId, status: 'pending', attempts: 4, payload: {
        kind: 'smell-persisting', repo: 'unknown', pr: 7747, daemon: 'health-watch',
        detail: { eventId, smell: 'enqueue-not-entering', source: 'drain', subject,
          firstAt: at, lastAt: at + 60, sightings: 3, ageMin: 0.001, owner: 'drain', episode: id, line: 'fixture' },
      } },
    } };
  };
  it('smell-persisting: legacy outbox pending reservation survives upgrade after closure and publishes exactly once', async () => {
    const f = fixture(), legacy = legacyOutboxState(), original = structuredClone(legacy.loggedSmellOutbox[key]);
    f.persist(legacy);
    const migrated = advance(f.readState(), 120);
    expect(migrated.episodes).toEqual({});
    expect(migrated.loggedSmellOutbox).toEqual({ [original.eventId]: { ...original, episodeKey: key,
      episodeId: original.payload.detail.episode, openedAt: at + 60, nextAttemptAt: 0, degradedLoggedAt: 0 } });
    expect(legacy.loggedSmellOutbox[key]).toEqual(original);
    await f.publish(migrated, { now: () => new Date(at + 120), append: async () => false });
    expect(f.readState().loggedSmellOutbox[original.eventId]).toMatchObject({ attempts: 5, status: 'pending', nextAttemptAt: at + 3_600_120 });
    const restarted = advance(f.readState(), 3_600_120);
    await f.publish(restarted, { now: () => new Date(at + 3_600_120), appendFile: async (path, line) => {
      appendFileSync(path, line);
      throw new Error('legacy event written before crash');
    } });
    expect(f.readState().loggedSmellOutbox[original.eventId]).toMatchObject({ attempts: 6, status: 'pending' });
    await f.publish(advance(f.readState(), 7_200_120), { now: () => new Date(at + 7_200_120) });
    expect(f.readState().loggedSmellOutbox[original.eventId].status).toBe('published');
    expect(f.rows()).toHaveLength(1);
    expect(f.rows()[0]).toMatchObject(original.payload);
  });
  it.each(['missing', 'ambiguous', 'ambiguous-active', 'invalid-time', 'wrong-hash'])('smell-persisting: legacy outbox with %s episode metadata stays held without losing its reservation', async problem => {
    const f = fixture(), legacy = legacyOutboxState(), original = structuredClone(legacy.loggedSmellOutbox[key]);
    if (problem === 'missing') legacy.history = [];
    if (problem === 'ambiguous') legacy.history.push({ ...legacy.history[0], openedAt: at + 61 });
    if (problem === 'ambiguous-active') {
      legacy.episodes[key] = { ...legacy.history[0], status: 'open', severity: 'medium', cleanStreak: 0, breachStreak: 1, samples: 3 };
      legacy.history[0].openedAt = at + 61;
    }
    if (problem === 'invalid-time') legacy.history[0].openedAt = -1;
    if (problem === 'wrong-hash') legacy.history[0].openedAt = at + 61;
    const result = runHealthTick(legacy, { loggedSmells: { sources: { drain: { ok: true, records: [] } } } }, [loggedSmell], at + 120);
    expect(result.state.loggedSmellOutbox).toEqual({ [key]: original });
    expect(result.warnings).toContainEqual(expect.stringContaining('legacy-outbox-held'));
    expect(result.warnings).toContainEqual(expect.stringContaining('restore episode metadata before retry'));
    const append = vi.fn();
    await f.publish(result.state, { now: () => new Date(at + 120), append });
    expect(append).not.toHaveBeenCalled();
    expect(f.rows()).toEqual([]);
    expect(f.readState().loggedSmellOutbox).toEqual({ [key]: original });
    if (problem === 'missing') {
      const restored = { ...f.readState(), history: legacyOutboxState().history };
      await f.publish(advance(restored, 130), { now: () => new Date(at + 130) });
      expect(f.rows()).toHaveLength(1);
    }
  });
  it('smell-persisting: reopen keeps the earlier pending reservation', async () => {
    const f = fixture();
    await f.publish(opened(), { append: async () => false });
    const old = structuredClone(entry(f.readState()));
    let state = advance(advance(f.readState(), 100), 110);
    state = advance(state, 210, [150, 180, 210]);
    expect(Object.values(state.loggedSmellOutbox)).toHaveLength(2);
    expect(state.loggedSmellOutbox[old.eventId]).toEqual(old);
    await f.publish(state, { now: () => new Date(at + 600_060) });
    expect(f.rows()).toHaveLength(2);
    expect(new Set(f.rows().map(row => row.detail.eventId)).size).toBe(2);
  });
  it('smell-persisting: overflowed episode closes before writer recovery, then publishes once', async () => {
    const f = fixture(), state = many(201), id = entry(state).eventId;
    await f.publish(state, { append: async () => false });
    const closed = advance(advance(f.readState(), 100), 110);
    expect(closed.episodes[key]).toBeUndefined();
    expect(closed.loggedSmellOutbox[id].status).toBe('pending');
    f.persist(closed);
    await f.publish(f.readState(), { now: () => new Date(at + 600_060) });
    await f.publish(f.readState(), { now: () => new Date(at + 600_060) });
    expect(f.rows().filter(row => row.detail.eventId === id)).toHaveLength(1);
  });
  it('smell-persisting: append failure backs off and publishes after recovery', async () => {
    const f = fixture(), append = vi.fn(async () => false);
    let state = opened(), tickAt = at + 60;
    for (let n = 1; n <= 7; n++) {
      await f.publish(state, { append, now: () => new Date(tickAt) });
      state = f.readState();
      expect(entry(state)).toMatchObject({ attempts: n, status: 'pending', nextAttemptAt: tickAt + Math.min(600_000 * 2 ** (n - 1), 3_600_000) });
      await f.publish(state, { append, now: () => new Date(tickAt + 1) });
      expect(append).toHaveBeenCalledTimes(n);
      tickAt = entry(state).nextAttemptAt;
    }
    expect(f.log.mock.calls.filter(([message]) => message.includes('publication-degraded'))).toHaveLength(1);
    await f.publish(f.readState(), { now: () => new Date(tickAt) });
    expect(f.rows()).toHaveLength(1);
    expect(entry(f.readState()).status).toBe('published');
  });

  it.each(['scan-error', 'ambiguous-scan', 'newline-repair', 'append-false', 'verify-absent', 'verify-error'])('smell-persisting: one attempt adds exactly one to attempts (%s)', async failure => {
    const f = fixture();
    let state = opened(), tickAt = at + 60;
    for (let n = 1; n <= 5; n++) {
      let scans = 0;
      if (failure === 'newline-repair') writeFileSync(f.events, JSON.stringify(entry(state).payload));
      const options = {
        now: () => new Date(tickAt),
        scan: (path, ids) => {
          scans++;
          if (failure === 'scan-error' || (failure === 'verify-error' && scans === 2)) throw new Error('scan denied');
          if (failure === 'ambiguous-scan') return undefined;
          return scanLoggedSmellEvents(path, ids);
        },
        append: async () => failure !== 'append-false',
        appendFile: async () => { throw new Error('repair denied'); },
      };
      await f.publish(state, options);
      state = f.readState();
      expect(entry(state)).toMatchObject({ status: 'pending', attempts: n, nextAttemptAt: tickAt + [600_000, 1_200_000, 2_400_000, 3_600_000, 3_600_000][n - 1] });
      tickAt = entry(state).nextAttemptAt;
    }
  });
  it('smell-persisting: verification scan fails after a good append; restart waits for the saved time, then publishes without a second line', async () => {
    const f = fixture(); let scans = 0;
    await f.publish(opened(), { scan: (path, ids) => { if (++scans === 2) throw new Error('verification unavailable'); return scanLoggedSmellEvents(path, ids); } });
    expect(entry(f.readState())).toMatchObject({ attempts: 1, status: 'pending', nextAttemptAt: at + 600_060 });
    const scan = vi.fn(scanLoggedSmellEvents);
    await f.publish(f.readState(), { scan, now: () => new Date(at + 600_059) });
    expect(scan).not.toHaveBeenCalled();
    await f.publish(f.readState(), { now: () => new Date(at + 600_060) });
    expect(entry(f.readState()).status).toBe('published');
    expect(f.rows()).toHaveLength(1);
  });
  it('smell-persisting: restart keeps valid reservations unchanged', async () => {
    const f = fixture(), state = many(2);
    const [first, second] = Object.values(state.loggedSmellOutbox);
    first.nextAttemptAt = at + 600_060;
    second.status = 'published';
    const expected = structuredClone(state.loggedSmellOutbox);
    f.persist(state);
    const next = runHealthTick(f.readState(), { loggedSmells: { sources: { drain: { ok: true, records: [] } } } }, [loggedSmell], at + 61);
    await f.publish(next.state);
    expect(f.readState().loggedSmellOutbox).toEqual(expected);
  });
  it('smell-persisting: another writer\'s line appended between scan and newline repair; not marked published until a complete line exists', async () => {
    const f = fixture(), state = opened();
    writeFileSync(f.events, JSON.stringify(entry(state).payload));
    await f.publish(state, { appendFile: async (path, text) => {
      appendFileSync(path, '{"kind":"other"}\n');
      appendFileSync(path, text);
    } });
    expect(entry(f.readState()).status).toBe('pending');
    await f.publish(f.readState(), { now: () => new Date(at + 600_060) });
    expect(entry(f.readState()).status).toBe('published');
    expect(f.rows().filter(row => row.kind === 'smell-persisting')).toHaveLength(1);
  });
  it('smell-persisting: torn write by another writer between scan and append swallows the event; entry stays pending and the retry yields one parseable line', async () => {
    const f = fixture();
    await f.publish(opened(), { appendFile: async (path, line) => {
      appendFileSync(path, '{"kind":"other"');
      appendFileSync(path, line);
    } });
    expect(entry(f.readState()).status).toBe('pending');
    await f.publish(f.readState(), { now: () => new Date(at + 600_060) });
    expect(f.rows().filter(row => row.kind === 'smell-persisting')).toHaveLength(1);
    expect(entry(f.readState()).status).toBe('published');
  });
  it('smell-persisting: 200 due entries use one scan before the appends and one after', async () => {
    const f = fixture(), scan = vi.fn(scanLoggedSmellEvents);
    await f.publish(many(200), { scan });
    expect(scan).toHaveBeenCalledTimes(2);
    expect(f.rows()).toHaveLength(200);
  });
  it('smell-persisting: oversized ambiguous smell line holds publication with an operator fallback', async () => {
    const f = fixture(), append = vi.fn();
    writeFileSync(f.events, `${JSON.stringify({ kind: 'smell-persisting', padding: 'x'.repeat(1024 * 1024) })}\n`);
    await f.publish(opened(), { append });
    expect(append).not.toHaveBeenCalled();
    expect(entry(f.readState())).toMatchObject({ status: 'pending', attempts: 1 });
    expect(f.log).toHaveBeenCalledWith(expect.stringContaining('event-log-oversized-smell-line; inspect event log before retry'));
  });
  it('smell-persisting: complete records of another kind and event ids inside strings prove nothing', async () => {
    const f = fixture(), state = opened(), id = entry(state).eventId;
    writeFileSync(f.events, `${JSON.stringify({ kind: 'other', detail: { eventId: id }, text: 'smell-persisting' })}\n${JSON.stringify({ kind: 'smell-persisting', detail: { eventId: '0'.repeat(16) }, text: id })}\n`);
    await f.publish(state);
    expect(f.rows().filter(row => row.kind === 'smell-persisting' && row.detail.eventId === id)).toHaveLength(1);
    expect(entry(f.readState()).status).toBe('published');
  });

  it('logged smells: missing dir is unavailable, not empty', () => {
    const options = probeFixture();
    const result = probeLoggedSmells(options);
    expect(result.sources.drain).toEqual({ ok: false, reason: 'missing-dir' });
    expect(result.sources.review).toMatchObject({ ok: true, records: [{ smellId: 'tick-starved' }] });
  });
  it('logged smells: missing file is unavailable', () => {
    const options = probeFixture();
    mkdirSync(options.drainLogDir);
    expect(probeLoggedSmells(options).sources.drain).toEqual({ ok: false, reason: 'missing-file' });
  });
  it('logged smells: read error holds drain while daemon sources still move', () => {
    const options = probeFixture();
    mkdirSync(options.drainLogDir);
    // A directory at the file path reliably fails even under a privileged test runner.
    mkdirSync(join(options.drainLogDir, 'daemon.log'));
    const result = probeLoggedSmells(options);
    expect(result.sources.drain).toEqual({ ok: false, reason: 'read-error' });
    expect(result.sources.review.ok).toBe(true);
  });
  it('logged smells: source cursors recover lines appended during outage and retain unavailable daemon subjects', () => {
    const options = probeFixture();
    mkdirSync(options.drainLogDir);
    const path = join(options.drainLogDir, 'daemon.log');
    writeFileSync(path, `${new Date(at).toISOString()} SMELL enqueue-not-entering — #7747 first\n`);
    const first = probeDaemonLogs(options.drainLogDir, {}, { only: ['daemon'] });
    expect(probeLoggedSmells({ ...options, drainLogs: first }).sources.drain.records).toHaveLength(1);
    appendFileSync(path, `${new Date(at + 1).toISOString()} SMELL enqueue-not-entering — #7747 second\n`);
    const next = probeLoggedSmells({ ...options, drainLogs: probeDaemonLogs(options.drainLogDir, first.cursors, { only: ['daemon'] }) });
    expect(next.sources.drain.records).toHaveLength(1);
    expect(next.sources.drain.records[0].atMs).toBe(at + 1);
    rmSync(join(options.logsDir, 'review.log'));
    expect(probeLoggedSmells({ ...options, subjects: { ...options.subjects, 'review:tick-starved:-': { source: 'review' } } }).sources.review).toEqual({ ok: false, reason: 'missing-file' });
  });

  it('smell-persisting: one event per opened', async () => {
    const f = fixture(), state = opened();
    await f.publish(state);
    await f.publish(f.readState());
    expect(f.rows()).toHaveLength(1);
    expect(f.rows()[0]).toMatchObject({ kind: 'smell-persisting', repo: 'unknown', pr: 7747, daemon: 'health-watch', detail: { owner: 'drain', subject } });
    expect(entry(f.readState()).status).toBe('published');
  });
  it('smell-persisting: crash before persist, restart, one event', async () => {
    const f = fixture();
    await expect(f.publish(opened(), { persist: () => { throw new Error('crash before persist'); } })).rejects.toThrow('crash before persist');
    expect(f.rows()).toHaveLength(0);
    expect(existsSync(f.statePath)).toBe(false);
    await f.publish(opened());
    expect(f.rows()).toHaveLength(1);
  });
  const crashAfterAppend = async f => {
    let writes = 0;
    await expect(f.publish(opened(), { persist: state => {
      if (++writes === 2) throw new Error('crash after append');
      f.persist(state);
    } })).rejects.toThrow('crash after append');
    expect(entry(f.readState()).status).toBe('pending');
    expect(f.rows()).toHaveLength(1);
  };
  it('smell-persisting: crash after append, restart, one event', async () => {
    const f = fixture();
    await crashAfterAppend(f);
    await f.publish(f.readState(), { now: () => new Date(at + 600_060) });
    expect(f.rows()).toHaveLength(1);
    expect(entry(f.readState()).status).toBe('published');
  });
  it('smell-persisting: crash after append, over 1 MiB appended before restart, still one line', async () => {
    const f = fixture();
    await crashAfterAppend(f);
    appendFileSync(f.events, `${JSON.stringify({ kind: 'other', padding: 'x'.repeat(1024 * 1024) })}\n`);
    await f.publish(f.readState(), { now: () => new Date(at + 600_060) });
    const events = f.rows().filter(row => row.kind === 'smell-persisting');
    expect(events).toHaveLength(1);
    expect(new Set(events.map(row => row.detail.eventId)).size).toBe(1);
  });
  it('smell-persisting: full-scan read error defers append with backoff', async () => {
    const f = fixture();
    mkdirSync(f.events);
    await f.publish(opened());
    expect(readdirSync(f.events)).toEqual([]);
    expect(entry(f.readState())).toMatchObject({ status: 'pending', attempts: 1 });
    expect(f.log).toHaveBeenCalledWith(expect.stringContaining('full-scan-read-error'));
  });
  it('smell-persisting: ambiguous scan refuses append', async () => {
    const f = fixture(), append = vi.fn(async () => true);
    await f.publish(opened(), { append, scan: () => undefined });
    expect(append).not.toHaveBeenCalled();
    expect(entry(f.readState())).toMatchObject({ status: 'pending', attempts: 1 });
  });
  it('smell-persisting: oversized outbox publishes 200 valid entries then the remaining entry', async () => {
    const f = fixture(), state = many(201);
    await f.publish(state);
    expect(f.rows()).toHaveLength(200);
    const saved = f.readState();
    expect(Object.values(saved.loggedSmellOutbox).filter(e => e.status === 'pending')).toHaveLength(1);
    expect(Object.values(saved.loggedSmellOutbox).find(e => e.status === 'pending').attempts).toBe(0);
    await f.publish(saved);
    expect(f.rows()).toHaveLength(201);
  });
  it('smell-persisting: no event on dry-run, flapping, or state-root without env', async () => {
    const f = fixture();
    await f.publish(opened(), { dryRun: true });
    expect(existsSync(f.statePath)).toBe(false);
    await f.publish(opened(), { env: {} });
    expect(entry(f.readState()).status).toBe('pending');
    const state = opened();
    state.episodes[key].status = 'flapping';
    state.loggedSmellOutbox = {};
    await f.publish(state);
    expect(f.rows()).toHaveLength(0);
  });
});
