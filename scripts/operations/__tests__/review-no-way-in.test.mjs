// @vitest-environment node
// Operator ruling review.fastUntilRelease20261226: producer, settlement and merge service agree on which head owes a red team.
import { describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { redTeamEnqueueHold } from '../../lib/drain-queue-safety.mjs';
import { classifyRedTeamSkip, settleRedTeamSkip } from '../../lib/red-team-skip-outcome.mjs';
import { redTeamSkipNeedsSettlement } from '../../lib/review-red-team-on-skip.mjs';
import { resolveRedTeamProbes } from '../../lib/red-team-gate.mjs';
import { createRedTeamIo, runRedTeam, speculateRedTeam } from '../review-extra-seats.mjs';
import { summarizeRedTeam } from '../review-job.mjs';

const repo = 'web-everything/web-everything', pr = 7001, head = 'a'.repeat(40);
const ON = { WE_REVIEW_RED_TEAM: '1', WE_REVIEW_EXTRA_SEATS: '1', WE_RED_TEAM_SKIP_NO_WAY_IN: '1' };
const OFF = { ...ON, WE_RED_TEAM_SKIP_NO_WAY_IN: '0' };
const noWayIn = { status: 'skipped', policy: 'no-way-in', reason: 'red team skipped: no-way-in' };
const REACHED = { status: 'error', reason: 'provider reached' };

const review = (paths = ['blocks/button/button.ts'], verdict = {}) => ({ runId: 'r', stopped: 'complete',
  verdict: { verdict: 'accept', lenses: ['correctness', 'security'], findings: [], deferredAdvisory: [], referrals: [], ...verdict },
  findings: { read: { repo, title: 't', body: '', diffText: 'diff --git a/x b/x\n+x\n', degraded: false, hasReferralRecord: false, diffScored: true,
    netChangedFiles: paths, netRenameSources: [], netBasis: { rev: head, scored: true } } } });
const seatIo = (records = []) => ({ now: () => 1_000, log: vi.fn(),
  readRecords: typeof records === 'function' ? records : () => records,
  cliAvailable: vi.fn(() => { throw Error('provider reached'); }), reserveCalls: vi.fn(), runSeat: vi.fn(), runRecheck: vi.fn() });
const produce = (loopPayload, { env = ON, records } = {}) => runRedTeam({ repo, pr, loopPayload, env }, seatIo(records));

/** Settle a producer answer and hand the resulting thread to the merge service. */
function merge(redTeam, loopPayload, env = ON) {
  const dir = mkdtempSync(join(tmpdir(), 'no-way-in-')), comments = [];
  try {
    const settled = settleRedTeamSkip({ redTeam, repo, pr, head, readHead: head, comments: [],
      io: { env: { WE_SHARED_RUNS_DIR: join(dir, 'runs') }, log: () => {}, publishNeedsYou: () => {},
        readStoredReview: () => ({ newest: loopPayload }),
        postComment: ({ body }) => comments.push({ body, author: { login: 'web-everything' } }) } });
    return { settled, comments, hold: redTeamEnqueueHold({ loopPayload, comments, pr, head, repo, env }) };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

describe('no way in: the red team is skipped and the merge service sees it', () => {
  it('a plain change is skipped with the reason code, settled with the ruling and released', async () => {
    const payload = review(), out = await produce(payload);
    expect(out).toEqual(noWayIn);
    expect(classifyRedTeamSkip(out)).toMatchObject({ kind: 'policy', policy: 'no-way-in' });
    expect(summarizeRedTeam(out)).toMatchObject({ policy: 'no-way-in' });
    const { settled, comments, hold } = merge(out, payload);
    expect(settled).toEqual({ outcome: 'policy-clear' });
    expect(comments).toHaveLength(1);
    expect(comments[0].body).toContain('no-way-in (policy redTeam.skipNoWayIn; operator ruling review.fastUntilRelease20261226)');
    expect(hold).toBeNull();
  });

  it('a listed path starts the pass, and the merge service holds the head without its result', async () => {
    const payload = review(['worker.js']);
    expect(await produce(payload)).toEqual(REACHED);
    expect(merge(REACHED, payload)).toMatchObject({ settled: { outcome: 'non-policy' }, comments: [], hold: expect.stringContaining('unknown(missing)') });
  });

  it('setting off is exactly the behaviour of before: the pass starts', async () => {
    expect(await produce(review(), { env: OFF })).toEqual(REACHED);
    expect(resolveRedTeamProbes().value.skipNoWayIn).toBe(false);
  });

  it('a security finding on a plain change owes the pass', async () => {
    expect(await produce(review(undefined, { findings: [{ category: 'security/access', summary: 'opens a door' }] }))).toEqual(REACHED);
  });

  it.each([
    ['confirmed break on an older head', [{ dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: 'b'.repeat(40), status: 'ok', confirmedMissCount: 1 }]],
    ['break recorded as a changes verdict', [{ dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: 'b'.repeat(40), status: 'ok', foldedVerdict: 'changes' }]],
    ['finished pass whose row does not say how it ended', [{ dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: 'b'.repeat(40), status: 'ok' }]],
    ['finished pass whose row lacks its count', [{ dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: 'b'.repeat(40), status: 'ok', foldedVerdict: 'accept' }]],
    ['unreadable records', () => { throw Error('store unreadable'); }],
  ])('%s keeps the pass', async (_name, records) => {
    expect(await produce(review(), { records })).toEqual(REACHED);
  });

  it('a damaged record store keeps the pass, a missing one is an empty history', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'no-way-in-store-')), storePath = join(dir, 'run-scorecards.json');
    try {
      const { readRecords } = createRedTeamIo({ env: ON, storePath });
      expect(await produce(review(), { records: readRecords })).toEqual(noWayIn);
      writeFileSync(storePath, '{"version":1,"records":[{"seat":"red-team"');
      expect(readRecords()).toEqual([]); // the ordinary read hides the damage
      expect(await produce(review(), { records: readRecords })).toEqual(REACHED);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('a finished pass that found nothing leaves a later plain head skipped', async () => {
    const records = [{ dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: 'b'.repeat(40), status: 'ok', confirmedMissCount: 0, foldedVerdict: 'accept' }];
    expect(await produce(review(), { records })).toEqual(noWayIn);
  });

  it('a break of another PR does not', async () => {
    const records = [{ dispatchKind: 'review-seat', seat: 'red-team', repo, pr: pr + 1, rev: head, status: 'ok', confirmedMissCount: 1 }];
    expect(await produce(review(), { records })).toEqual(noWayIn);
  });

  it('an early pass skips on the paths alone; the same call outside an early pass never does', async () => {
    const { read } = review().findings;
    expect(await speculateRedTeam({ repo, pr, read, env: ON, resume: false }, seatIo())).toEqual(noWayIn);
    expect(await speculateRedTeam({ repo, pr, read, env: ON }, seatIo())).toEqual(REACHED);
  });

  it('a failed clear comment is retried, for this reason code only while the review still proves it', () => {
    const stored = loopPayload => ({ repo, pr, head, status: 'finished', result: { status: 'skipped', policy: 'no-way-in' }, skipCardOnly: true, loopPayload });
    expect(redTeamSkipNeedsSettlement(stored(review()))).toBe(true);
    expect(redTeamSkipNeedsSettlement(stored(review(['worker.js'])))).toBe(false);
    expect(redTeamSkipNeedsSettlement({ ...stored(review()), result: { status: 'skipped', policy: 'other' } })).toBe(false);
  });

  it('an invented or inherited reason code never settles', () => {
    for (const policy of ['other', 'constructor', '', null, ['no-way-in']]) expect(classifyRedTeamSkip({ status: 'skipped', policy }).kind).toBe('non-policy');
    expect(classifyRedTeamSkip({ ...noWayIn, deferredByCap: true }).kind).toBe('non-policy');
  });
});
