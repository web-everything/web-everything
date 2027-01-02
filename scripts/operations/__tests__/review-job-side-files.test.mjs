// @vitest-environment node
/**
 * The helper files of a running review live in their own folder below the job folder, and the three readers of the
 * job folder (the review-job listing, the live-owner watch, the dead-run reaper) judge every name in it by one rule.
 * Everything here runs on made-up temp folders: no real job folder, pull request or process is read.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const vanishing = vi.hoisted(() => new Set());
vi.mock('node:fs', async original => {
  const fs = await original();
  // A listed file that is removed before it is read: the real read then fails the way it does in production.
  const readFileSync = (path, ...rest) => {
    if (vanishing.has(String(path))) fs.rmSync(path, { force: true });
    return fs.readFileSync(path, ...rest);
  };
  return { ...fs, readFileSync };
});
vi.mock('node:child_process', async original => ({
  ...await original(), spawn: vi.fn(() => ({ pid: 4243, unref() {} })),
}));
vi.mock('../dispatch-lane-io.mjs', async original => ({ ...await original(), defaultListAgents: () => [] }));
vi.mock('../worker-wrapper-launch.mjs', async original => ({ ...await original(), listWrappedWorkerAgents: () => [] }));

import { createReviewJobIo } from '../review-job.mjs';
import { classifyReviewJobFile, listReviewJobAgents } from '../review-job-store.mjs';
import { newRunRecord } from '../run-record.mjs';
import { runPath, writeRun } from '../run-store.mjs';
import { reapDeadReviewRuns } from '../../lib/reap-dead-review-runs.mjs';
import { createLiveOwnerWatchIo } from '../../conveyor/pr-live-owner-watch-io.mjs';
import { probeLiveBindings } from '../../conveyor/health-watch.mjs';
import { CONSTELLATION_REPOS } from '../../lib/constellation-repos.mjs';
import { decodeRecoveryAdmission } from '../../lib/drain-red-team-evidence.mjs';

const REPO = CONSTELLATION_REPOS.we.slug;
const HEAD = 'a'.repeat(40);
const LIVE = 111, DEAD = 222;
const HOUR = 3600000, NOW = Date.parse('2026-11-08T12:00:00Z');
const roots = [];
let root, dir, side;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'review-side-')); roots.push(root);
  dir = join(root, '.operations', 'review-jobs'); side = join(dir, 'side-files');
  mkdirSync(dir, { recursive: true });
});
afterEach(() => { vanishing.clear(); roots.splice(0).forEach(r => rmSync(r, { recursive: true, force: true })); });

const put = (folder, name, value) => {
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, name), typeof value === 'string' ? value : JSON.stringify(value));
  return join(folder, name);
};
const job = (slug, pid = LIVE, pr = 7) => ({ slug, pid, pr, repo: REPO, startedAt: new Date(NOW).toISOString(), cwd: '/made-up' });
const admission = (pid, pr = 7, repo = REPO) => ({ schema: 1, pid, prior: null, queued: { status: 'queued', pid, repo, pr, head: HEAD } });
const READ = { runId: 'review-pr-1', pr: 7, repo: REPO, read: {} };
const PASS = { status: 'speculated', rev: HEAD };
const LOOP = { runId: 'review-pr-1', verdict: null, findings: {} };
/** Every helper file a review left in the job folder itself before the side folder existed. */
const oldLayout = (slug, pr = 7, pid = DEAD, repo = REPO) => [
  [`${slug}.loop.json`, LOOP], [`${slug}.seats.loop.json`, LOOP], [`${slug}.red-team.loop.json`, LOOP],
  [`${slug}.red-team.loop.json.admission.json`, admission(pid, pr, repo)],
  [`${slug}.spec-red-team.read.json`, READ], [`${slug}.spec-red-team.pass.json`, PASS],
  [`${slug}.spec-seats.read.json`, READ], [`${slug}.spec-seats.pass.json`, PASS],
];
/** Names that look like a helper file and are not one. */
const LOOKALIKES = [
  ['review-7.loop.json', '{}'], ['review-7.seats.loop.json', '{"status":"speculated"}'], ['review-7.red-team.loop.json', '[]'],
  ['review-7.red-team.loop.json', JSON.stringify({ pid: LIVE, findings: {} })],
  ['review-7.red-team.loop.json.admission.json', '{}'],
  ['review-7.red-team.loop.json.admission.json', JSON.stringify({ ...admission(LIVE), pid: DEAD })],
  // An admission the runner would refuse, or one that names another PR than its file.
  ['review-7.red-team.loop.json.admission.json', JSON.stringify({ ...admission(LIVE), queued: { status: 'queued', pid: LIVE, repo: REPO, pr: 7 } })],
  ['review-7.red-team.loop.json.admission.json', JSON.stringify({ ...admission(LIVE), queued: { status: 'queued', pid: LIVE, repo: REPO, pr: 7, head: 'main' } })],
  [`review-${Number.MAX_SAFE_INTEGER + 2}.red-team.loop.json.admission.json`, JSON.stringify(admission(LIVE, Number.MAX_SAFE_INTEGER + 2))],
  ['review-7.red-team.loop.json.admission.json', JSON.stringify(admission(LIVE, 8))],
  ['review-7.red-team.loop.json.admission.json', JSON.stringify(admission(LIVE, 7, CONSTELLATION_REPOS['plateau-app'].slug))],
  ['review-pa-7.red-team.loop.json.admission.json', JSON.stringify(admission(LIVE))],
  ['review-fui-7.red-team.loop.json.admission.json', JSON.stringify(admission(LIVE))],
  ['review-7.spec-red-team.read.json', '{"status":"speculated"}'], ['review-7.spec-seats.pass.json', '{}'],
  ['review-7.spec-seats.pass.json', JSON.stringify({ ...PASS, slug: 'review-7' })],
  ['review-pa-7.spec-seats.pass.json', '{'], ['review-zz-7.spec-seats.pass.json', JSON.stringify(PASS)],
  ['fix-7.loop.json', JSON.stringify(LOOP)], ['review-7b.loop.json', JSON.stringify(LOOP)],
];

const listing = () => listReviewJobAgents({ dir, isAlive: () => true, readOnly: true });

async function watchEvidence() {
  writeFileSync(join(root, 'platform.json'), '{}');
  const env = { GH_REPO: REPO, OPERATION_REVIEW_JOBS_DIR: dir, WE_PLATFORM_PREFERENCES_FILE: join(root, 'platform.json'),
    WE_COORDINATION_ROOT: join(root, 'coordination'), WE_LIVE_OWNER_WATCH_DIR: join(root, 'watch'),
    WE_NEEDS_YOU_FEED: join(root, 'feed.jsonl'), WE_POLICY_CASCADE_LOG: '0' };
  const io = await createLiveOwnerWatchIo({ env, home: root, root, now: NOW, adapters: {
    probePid: () => ({ alive: true }), readActivity: () => NOW, readRedTeamStatus: () => null,
    readLedgerSnapshot: () => ({ status: 'ok', rows: [] }), readRequiredChecks: () => ({ source: 'live', checks: [] }),
  } });
  const pr = { repo: REPO, number: 7, headRefOid: HEAD, headRefName: 'lane/made-up', baseRefName: 'main', labels: [],
    statusCheckRollup: [], createdAt: new Date(NOW - HOUR).toISOString(), updatedAt: new Date(NOW).toISOString() };
  return io.readEvidence(pr, [pr]);
}

/** One dead, old run for PR 7 and one for PR 8; the sweep is a dry run unless a test says otherwise. */
function sweep() {
  const runs = join(root, 'runs'); mkdirSync(runs, { recursive: true });
  for (const [id, pr] of [['review-dead', 7], ['review-other', 8]]) {
    writeRun({ ...newRunRecord({ id, op: 'review-pr', input: { pr, repo: REPO } }),
      pending: { kind: 'effect', step: 'review', stepIndex: 0 } }, runs);
    utimesSync(runPath(id, runs), new Date(NOW - 8 * HOUR), new Date(NOW - 8 * HOUR));
  }
  return reapDeadReviewRuns({ dir: runs, now: NOW, log: () => {}, tool: {},
    env: { WE_PLATFORM_PREFERENCES_FILE: join(root, 'preferences.json'), OPERATION_REVIEW_JOBS_DIR: dir },
    probes: { pidIdentity: pid => ({ alive: pid === LIVE }), leases: () => '[]', sessions: () => '[]' } });
}
const BOTH = ['review-dead', 'review-other'];

beforeAll(async () => {
  // These roots share circular dependencies: finish each import before the next, as the watch IO does.
  await import('../../conveyor/pr-stall-sweep.mjs');
  await import('../../conveyor/reconcile-pass.mjs');
}, 60_000);

describe('the helper files of a running review', () => {
  it('are written below the job folder in every phase, so the listing stays complete', () => {
    const seen = [];
    const look = label => seen.push({ label, top: readdirSync(dir).filter(n => n.endsWith('.json')),
      incomplete: listing().incomplete, helpers: existsSync(side) ? readdirSync(side).sort() : [] });
    const spawnNode = (_bin, args) => {
      const loop = args.find(a => a.startsWith('--loop-json=')).slice('--loop-json='.length);
      expect(loop.startsWith(`${side}/`)).toBe(true);
      expect(existsSync(loop)).toBe(true);
      look(args.find(a => /^(run|red-team|red-team-finish|seats-finish)$/.test(a)));
      return { status: 0, stdout: '{"status":"ok"}', stderr: '' };
    };
    put(dir, 'review-7.json', job('review-7'));
    const others = ['review-8.spec-red-team.pass.json', 'review-8.loop.json'].map(n => put(side, n, PASS));
    const io = createReviewJobIo({ root, env: {}, dir, spawnNode, log: () => {},
      spawnSpeculative: () => ({ pid: 4242, unref() {} }) });
    const input = { pr: 7, repo: REPO, lanePath: join(root, 'lane'), slug: 'review-7' };

    io.runExtraSeats({ ...input, loopPayload: LOOP });
    io.runRedTeam({ ...input, loopPayload: LOOP, redTeamAdmission: admission(LIVE) });
    const redTeam = io.startSpeculativeRedTeam({ ...input, waitMs: 1 });
    const seats = io.startSpeculativeSeats({ ...input, waitMs: 1 });
    for (const handle of [redTeam, seats]) {
      for (const [file, value] of [[handle.readSink, READ], [handle.passFile, PASS], [handle.reservedFile, {}]]) {
        expect(file.startsWith(`${side}/`)).toBe(true);
        writeFileSync(file, JSON.stringify(value));
      }
    }
    look('speculative');
    // Both speculative logs lie directly in the job folder, not with the helper files.
    expect([redTeam.logFile, seats.logFile]).toEqual(
      [join(dir, 'review-7.spec-red-team.log'), join(dir, 'review-7.spec-seats.log')]);
    for (const { logFile } of [redTeam, seats]) expect(existsSync(logFile)).toBe(true);
    io.finishSpeculativeRedTeam({ ...input, loopPayload: LOOP, handle: redTeam });
    io.finishSpeculativeSeats({ ...input, loopPayload: LOOP, handle: seats });
    io.cleanupSpeculativeRedTeam(redTeam);
    io.cleanupSpeculativeSeats(seats);

    expect(seen.map(s => s.label)).toEqual(['run', 'red-team', 'speculative', 'red-team-finish', 'seats-finish']);
    for (const phase of seen) {
      expect(phase.top, phase.label).toEqual(['review-7.json']);
      expect(phase.incomplete, phase.label).toBeUndefined();
    }
    expect(seen[1].helpers).toContain('review-7.red-team.loop.json.admission.json');
    // The end of the review clears its own helper files and nobody else's.
    expect(readdirSync(side).filter(n => n.endsWith('.json')).sort()).toEqual(others.map(p => p.slice(side.length + 1)).sort());
  });

  it('still counts as the job activity the health watch reads', () => {
    put(dir, 'review-7.json', job('review-7'));
    const old = new Date(NOW - HOUR);
    utimesSync(join(dir, 'review-7.json'), old, old);
    const reserved = put(side, 'review-7.spec-red-team.pass.json.reserved', {});
    utimesSync(reserved, new Date(NOW - 1000), new Date(NOW - 1000));
    const [row] = probeLiveBindings([], { roots: [root], isAlive: () => true, nowMs: NOW });
    expect(row.lastActivityAgeMs).toBe(1000);
  });
});

describe('both layouts while the change lands', () => {
  it('a review running with its files in the old place is still listed, once, by all three readers', async () => {
    for (const [slug, pr, repo] of [['review-7', 7, REPO], ['review-pa-338', 338, CONSTELLATION_REPOS['plateau-app'].slug],
      ['review-fui-12', 12, CONSTELLATION_REPOS.frontierui.slug]]) {
      for (const [name, value] of oldLayout(slug, pr, DEAD, repo)) put(dir, name, value);
    }
    put(dir, 'review-7.json', job('review-7', LIVE));
    for (const [name, value] of oldLayout('review-8', 8)) put(side, name, value);

    const rows = listing();
    expect(rows.map(r => r.name)).toEqual(['review-7']);
    expect(rows.incomplete).toBeUndefined();
    expect((await watchEvidence()).claims).toMatchObject([{ kind: 'review-job' }]);
    const result = sweep();
    expect(result.kept).toEqual({ 'live-review-job': ['review-dead'] });
    expect(result.wouldReap).toEqual(['review-other']);
  });

  it('a new review does not remove files another job left in the old place', () => {
    const stale = put(dir, 'review-7.spec-red-team.pass.json', PASS);
    const io = createReviewJobIo({ root, env: {}, dir, log: () => {}, spawnSpeculative: () => ({ pid: 4242, unref() {} }) });
    const handle = io.startSpeculativeRedTeam({ pr: 7, repo: REPO, lanePath: root, slug: 'review-7', waitMs: 1 });
    expect(handle.passFile).not.toBe(stale);
    expect(existsSync(stale)).toBe(true);
  });
});

describe('a damaged record or a look-alike', () => {
  it.each([['review-7.json', '{'], ['review-7.json', '{}'], ['review-pa-7.json', 'null'],
    ['review-7.json', JSON.stringify({ pid: LIVE, pr: 7, repo: REPO })], ...LOOKALIKES])(
    'keeps all three readers incomplete: %s %s', async (name, text) => {
      put(dir, name, text);
      expect(listing().incomplete).toEqual(['review-job-unreadable']);
      await expect(watchEvidence()).rejects.toThrow('review job record incomplete');
      expect(sweep().kept).toEqual({ 'probe-unreadable': BOTH });
    });

  it('a link to nothing in place of a record is damage, not a vanished file', async () => {
    symlinkSync(join(root, 'nowhere'), join(dir, 'review-7.json'));
    expect(listing().incomplete).toEqual(['review-job-unreadable']);
    await expect(watchEvidence()).rejects.toThrow('review job record incomplete');
    expect(sweep().kept).toEqual({ 'probe-unreadable': BOTH });
  });
});

describe('a file that vanished between listing and reading', () => {
  it.each(['review-7.json', 'review-7.spec-seats.pass.json', 'review-7.red-team.loop.json'])(
    'is not damage to the listing or the watch: %s', async name => {
      vanishing.add(put(dir, name, PASS));
      expect(listing().incomplete).toBeUndefined();
      vanishing.add(put(dir, name, PASS));
      expect((await watchEvidence()).claims).toEqual([]);
    });

  it('lets the reaper judge when a helper file vanished', () => {
    vanishing.add(put(dir, 'review-7.spec-seats.pass.json', PASS));
    expect(sweep().wouldReap).toEqual(BOTH);
  });

  it('keeps every run when a job record vanished under the reaper', () => {
    vanishing.add(put(dir, 'review-9.json', job('review-9')));
    expect(sweep().kept).toEqual({ 'probe-unreadable': BOTH });
  });

  it.each([['old place', () => dir], ['side folder', () => side]])(
    'keeps every run when an admission vanishes between listing and reading (%s)', (_n, folder) => {
      vanishing.add(put(folder(), 'review-7.red-team.loop.json.admission.json', admission(LIVE)));
      expect(sweep().kept).toEqual({ 'probe-unreadable': BOTH });
    });
});

describe('what stays held or bounded', () => {
  it('keeps every run when the side folder exists and cannot be listed', () => {
    writeFileSync(side, 'not a folder');
    expect(sweep().kept).toEqual({ 'probe-unreadable': BOTH });
  });

  it('the live-owner watch refuses a job record over 2 MiB', async () => {
    put(dir, 'review-7.json', { ...job('review-7'), padding: 'x'.repeat(2 * 1024 * 1024) });
    await expect(watchEvidence()).rejects.toThrow('review job record incomplete');
  });
});

describe('the reaper and a red team admission file', () => {
  it.each([['old place', () => dir], ['side folder', () => side]])(
    'keeps every run for an admission naming the same number in another repository (%s)', (_n, folder) => {
      put(folder(), 'review-7.red-team.loop.json.admission.json', admission(LIVE, 7, CONSTELLATION_REPOS['plateau-app'].slug));
      expect(sweep().kept).toEqual({ 'probe-unreadable': BOTH });
      expect(sweep().wouldReap).toEqual([]);
    });

  it.each([['old place', () => dir], ['side folder', () => side]])('keeps the runs of its PR while its process lives (%s)', (_n, folder) => {
    put(folder(), 'review-7.red-team.loop.json.admission.json', admission(LIVE));
    const result = sweep();
    expect(result.kept).toEqual({ 'live-review-job': ['review-dead'] });
    expect(result.wouldReap).toEqual(['review-other']);
  });

  it('judges the runs once that process is gone', () => {
    put(dir, 'review-7.red-team.loop.json.admission.json', admission(DEAD));
    put(side, 'review-8.red-team.loop.json.admission.json', admission(DEAD, 8));
    expect(sweep().wouldReap).toEqual(BOTH);
  });

  it('keeps every run when an admission file in the side folder is damaged', () => {
    put(side, 'review-7.red-team.loop.json.admission.json', '{');
    expect(sweep().kept).toEqual({ 'probe-unreadable': BOTH });
  });
});

describe('admission schema parity with the runner', () => {
  it.each([
    ['valid', admission(LIVE), true],
    ['numeric string', admission(LIVE, '7'), true],
    ['unsafe integer matching its filename', admission(LIVE, Number.MAX_SAFE_INTEGER + 2), false],
    ['missing head', { ...admission(LIVE), queued: { ...admission(LIVE).queued, head: undefined } }, false],
    ['invalid head', { ...admission(LIVE), queued: { ...admission(LIVE).queued, head: 'main' } }, false],
    ['different queued pid', { ...admission(LIVE), pid: DEAD }, false],
    ['missing prior', { schema: 1, pid: LIVE, queued: admission(LIVE).queued }, false],
    ['wrong schema', { ...admission(LIVE), schema: 2 }, false],
    ['not queued', { ...admission(LIVE), queued: { ...admission(LIVE).queued, status: 'running' } }, false],
    ['zero PR', admission(LIVE, 0), false],
    ['fractional PR', admission(LIVE, 7.5), false],
  ])('agrees on %s', (_label, value, accepted) => {
    const decode = () => decodeRecoveryAdmission(value);
    if (accepted) expect(decode()).toEqual(value);
    else expect(decode).toThrow('invalid recovery admission schema');
    const name = `review-${value.queued.pr}.red-team.loop.json.admission.json`;
    expect(classifyReviewJobFile(name, { readText: () => JSON.stringify(value) }).kind).toBe(accepted ? 'helper' : 'damaged');
  });
});
