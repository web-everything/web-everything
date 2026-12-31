/**
 * The owner check stands at every entrance: the stack carry, red-team recovery, the stand-down answer, both review
 * entry points, the seat workers, stored repair waits, the list read, the stuck watch and the bounded owner read.
 * Every account below is made up except our App's published number, and every test names its own owner facts.
 */
import { describe, it, expect, vi } from 'vitest';
import { mkdtempSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runRedTeamOnSkip, ownRequestsOnly } from '../../lib/review-red-team-on-skip.mjs';
import { runBacklogOnlyPrep } from '../../lib/red-team-backlog-only.mjs';
import { runReconcilePass, defaultReadPrs } from '../../conveyor/reconcile-pass.mjs';
import { runOperationCli } from '../cli-adapter.mjs';
import { runExtraSeatsCli } from '../review-extra-seats.mjs';
import { writeOpenPrSnapshot } from '../../conveyor/open-pr-snapshot.mjs';
import { watchStuckPrs } from '../../conveyor/stuck-pr-watch.mjs';
import { createLiveOwnerWatchIo } from '../../conveyor/pr-live-owner-watch-io.mjs';
import { buildReviewedShaMarker } from '../../lib/review-escalation.mjs';

// This suite is about the real answers, not the fixture ones from the test setup.
vi.unmock('../../lib/our-account.mjs');
vi.unmock('../../lib/request-owner-io.mjs');

const HERE = dirname(fileURLToPath(import.meta.url));
const readSource = name => readFileSync(join(HERE, '..', '..', 'conveyor', name), 'utf8');
const SLUG = 'web-everything/web-everything';
const HEAD = 'a'.repeat(40);
const OURS = { id: 332649731, type: 'Bot' };
const OTHER = { id: 1, type: 'User' };

describe('red-team recovery', () => {
  const row = (number, requestOwner) => ({ number, headRefOid: HEAD, state: 'OPEN', requestOwner, reviews: [], comments: [],
    labels: ['review:prep', 'red-team:pending'], netFiles: { ok: true, files: ['backlog/x.md'] } });

  it.each(['not-ours', 'unknown'])('a %s request reaches neither settlement nor publishing', (owner) => {
    const readHeadFiles = vi.fn(() => ({ ok: true, files: ['backlog/x.md'] }));
    const readComments = vi.fn(() => []);
    const publishCheck = vi.fn(() => ({ ok: true }));
    const lines = [];
    const out = runRedTeamOnSkip({ repo: SLUG, env: {}, plan: { refusals: [{ kind: 'already-reviewed-head', prNumber: 5, headSha: HEAD }] },
      rawPrs: [row(5, owner)], capacity: { lanes: 1 }, readComments, readHeadFiles, publishCheck, log: l => lines.push(l) });
    expect(out.rows).toEqual([]);
    expect(readComments).not.toHaveBeenCalled();
    expect(publishCheck).not.toHaveBeenCalled();
    expect(lines.filter(l => l.includes('recovery not run'))).toHaveLength(1);
  });

  it('leaves our own rows and plan exactly as they were', () => {
    const plan = { refusals: [] }, rawPrs = [row(5, 'ours'), { number: 6, author: OURS, isCrossRepository: false }];
    const out = ownRequestsOnly({ repo: SLUG, plan, rawPrs });
    expect(out.plan).toBe(plan);
    expect(out.rawPrs).toBe(rawPrs);
  });

  it.each(['not-ours', 'unknown'])('asks again right before writing; %s writes nothing', (owner) => {
    const publishCheck = vi.fn(() => ({ ok: true })), post = vi.fn(), syncLabels = vi.fn(), readOwner = vi.fn(() => owner);
    const rows = runBacklogOnlyPrep({ repo: SLUG, enabled: true, rawPrs: [row(5, 'ours')], readComments: () => [],
      readHeadFiles: () => ({ ok: true, files: ['backlog/x.md'] }), readLive: () => ({ headRefOid: HEAD, labels: ['review:prep', 'red-team:pending'] }),
      publishCheck, sealRefusal: () => null, post, syncLabels, readOwner });
    expect(readOwner).toHaveBeenCalledWith({ pr: 5, repo: SLUG });
    expect(rows[0].action).toBe('skip');
    expect(publishCheck).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
    expect(syncLabels).not.toHaveBeenCalled();
  });
});

describe('stand-down answer', () => {
  it('is offered only to a confirmed own request; the others stay in the list and are still refused', () => {
    const pr = (number, requestOwner) => ({ number, requestOwner, headRefName: `lane/x-${number}`, headRefOid: HEAD,
      labels: [], comments: [], statusCheckRollup: [] });
    const offered = [];
    const out = runReconcilePass({ repo: 'we', readPrs: () => [pr(1, 'ours'), pr(2, 'not-ours'), pr(3, 'unknown')],
      allowStandDownAutoProceed: true, enrichStandDownAutoProceed: (prs) => { offered.push(...prs.map(p => p.number)); return prs; },
      publishNeedsYou: () => {}, readAgents: () => [], enrich: a => a, readRequiredChecks: () => ({ checks: [], source: 'test' }),
      readChecks: () => [], resolveMainSha: () => null, enrichMainRed: prs => ({ prs, mainRedWindows: [], mainLatestCheckRuns: [] }),
      stepLog: () => {} });
    expect(offered).toEqual([1]);
    expect(out.refusals.filter(r => r.kind === 'not-our-request').map(r => r.prNumber)).toEqual([2, 3]);
  });
});

describe('review-pr through the operation runner', () => {
  const declaration = { name: 'review-pr', input: { pr: { type: 'number' }, repo: { type: 'string' } }, steps: [{ name: 'post', step: { kind: 'effect' } }] };
  it.each(['not-ours', 'unknown'])('a %s request starts no run and writes none, resumed or new', async (owner) => {
    const store = { write: vi.fn(), read: vi.fn(() => ({ id: 'r1', op: 'review-pr', input: { pr: 12, repo: SLUG } })) };
    const readOwner = vi.fn(() => owner);
    for (const argv of [['--pr=12', `--repo=${SLUG}`], ['--resume=r1']]) {
      const out = await runOperationCli({ declaration, argv, store, registry: {}, sinks: {}, newRunId: () => 'r2', readOwner });
      expect(out).toMatchObject({ code: 2, stopped: 'refused' });
      expect(out.lines.join('\n')).toContain('review-pr not started');
    }
    expect(readOwner.mock.calls.map(([a]) => [a.pr, a.repo])).toEqual([[12, SLUG], [12, SLUG]]);
    expect(store.write).not.toHaveBeenCalled();
  });
});

describe('seat workers', () => {
  const quiet = async (fn) => {
    const out = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const err = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    try { await fn(); return out.mock.calls.map(([s]) => String(s)).join(''); }
    finally { out.mockRestore(); err.mockRestore(); }
  };
  it.each(['run', 'red-team', 'red-team-speculate', 'seats-speculate', 'seats-finish', 'red-team-finish', 'red-team-replay'])(
    '%s starts nothing for a request that is not ours', async (sub) => {
      const dir = mkdtempSync(join(tmpdir(), 'seat-owner-'));
      try {
        const out = join(dir, 'out.json'), readOwner = vi.fn(() => 'not-ours');
        const touched = new Proxy({}, { get: () => { throw new Error('a seat effect was reached'); } });
        const printed = await quiet(() => runExtraSeatsCli([sub, '--pr=12', `--repo=${SLUG}`, `--lane=${dir}`, `--loop-json=${out}`,
          `--read-sink=${join(dir, 'sink')}`, `--out=${out}`, `--pass=${out}`], { readOwner, seatsIo: touched, redTeamIo: touched }));
        expect(JSON.parse(printed)).toMatchObject({ status: 'skipped' });
        expect(readOwner).toHaveBeenCalledWith({ pr: 12, repo: SLUG });
        expect(existsSync(out)).toBe(sub.endsWith('-speculate'));
      } finally { rmSync(dir, { recursive: true, force: true }); }
    });
});

describe('stored repair waits', () => {
  it('the pass asks between the busy check and the resume, and no-push kinds are left out', () => {
    const source = readSource('await-verify-pass.mjs');
    const busy = source.indexOf('if (isSessionBusy(session)) {');
    const ask = source.indexOf('readOwner({ pr: record.pr', busy);
    expect(ask).toBeGreaterThan(busy);
    expect(ask).toBeLessThan(source.indexOf('io.resume({ session, prompt })', busy));
    expect(source.slice(busy, ask)).toContain('!isNoPushRecord(record)');
  });
});

describe('the list read', () => {
  const rows = [{ number: 41, labels: [], comments: [], statusCheckRollup: [] }, { number: 43, labels: [], comments: [], statusCheckRollup: [] }];
  it('one unreadable author leaves that row unknown and keeps the rest', async () => {
    const { execFileSyncThrottled } = await import('../../lib/gh-throttle.mjs');
    const readRest = (path) => {
      if (path.endsWith('/41')) throw Object.assign(new Error('boom'), { stderr: 'HTTP 404' });
      return { json: { user: { login: 'stranger-x', ...OTHER } } };
    };
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const out = defaultReadPrs({ repo: 'o/one-unreadable', exec: execFileSyncThrottled, readCommits: () => [], readComments: () => [],
        readShared: () => rows, readRest, stampOwner: true, readOnly: true, retryOpts: { sleep: () => {}, persist: false, onEvent: () => {} } });
      expect(out.map(r => [r.number, Boolean(r.authorUnreadable), r.author?.login ?? null])).toEqual([[41, true, null], [43, false, 'stranger-x']]);
      expect(out[0].requestOwner).toBe('unknown');
    } finally { err.mockRestore(); }
  });
});

describe('the shared list file', () => {
  it('says so when the owner stamp is off', () => {
    const dir = mkdtempSync(join(tmpdir(), 'snapshot-flag-'));
    try {
      const log = vi.fn();
      writeOpenPrSnapshot({ repo: 'o/flag', output: join(dir, 'prs.json') }, { fetchOpenPrs: () => [], stampOwner: false, log });
      expect(log.mock.calls.map(([l]) => l).join('')).toContain('owner stamp is off');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

describe('stuck watch cap', () => {
  it('requests that are not ours keep no place under the cap', () => {
    const stuck = (number, at) => ({ number, headRefName: `lane/x-${number}`, headRefOid: HEAD, labels: [{ name: 'review:changes' }],
      comments: [], mergeable: 'MERGEABLE', at });
    const listed = [stuck(1, '2026-12-01T00:00:00Z'), stuck(2, '2026-12-02T00:00:00Z'), stuck(3, '2026-12-03T00:00:00Z')];
    const dispatch = vi.fn(({ pr }) => ({ sessionSlug: `s-${pr}`, agentId: 'a' }));
    watchStuckPrs({ repo: SLUG, now: Date.parse('2026-12-28T12:00:00Z'), cap: 1, listPrs: () => listed,
      listTimelineEvents: ({ number }) => [{ event: 'labeled', createdAt: listed[number - 1].at }], readAgents: () => [], enrich: a => a,
      countLiveInspections: () => 0, provider: { postComment: vi.fn() }, dispatch,
      readOwner: ({ pr }) => (pr === 3 ? 'ours' : 'not-ours') });
    expect(dispatch.mock.calls.map(([c]) => c.pr)).toEqual([3]);
  });
});

describe('the live watch owner read', () => {
  it('goes through the bounded reader', async () => {
    const readGhText = vi.fn(() => JSON.stringify({ user: OURS, head: { repo: { full_name: SLUG } }, base: { repo: { full_name: SLUG } } }));
    const source = readSource('pr-live-owner-watch-io.mjs');
    expect(source).toMatch(/const readOwner = adapters\.readOwner \?\? [\s\S]{0,200}readGhText\(args\)/);
    expect(typeof createLiveOwnerWatchIo).toBe('function');
    expect(readGhText).not.toHaveBeenCalled();
    expect(buildReviewedShaMarker(HEAD)).toContain(HEAD);
  });
});
