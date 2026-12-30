// @vitest-environment node
import { gqlAccount } from './helpers/our-account-facts.mjs';
import { usePolicyFixture } from '../../conveyor/soak/policy-fixture.mjs';
import { describe, it, expect, vi } from 'vitest';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { planRedTeamOnSkip, runRedTeamOnSkip, headNeverReviewedFromRuns } from '../review-red-team-on-skip.mjs';
import { newRunRecord, writeRun } from '../../operations/run-store.mjs';
import { latestAcceptRecord } from '../accept-carry-forward.mjs';
import * as acceptanceRecords from '../accept-carry-forward.mjs';
import { dequeueSentBack } from '../drain-queue-safety.mjs';
import { PreStartDispatchRefusalError } from '../main-staleness.mjs';
import { renderRedTeamComment } from '../../operations/review-extra-seats.mjs';

// Pin import-time identity resolution as well as runtime policy and every IO port.
vi.mock('../github-app-identity.mjs', async original => ({
  ...await original(), readBotLogins: () => ['web-everything'],
}));
vi.mock('node:os', async original => {
  const os = await original();
  return { ...os, homedir: () => os.tmpdir(), hostname: () => 'fixture' };
});
vi.mock('../pid-alive.mjs', async original => ({
  ...await original(), pidNamespace: () => null, pidStartTime: () => null,
  pidIdentity: () => ({ kind: 'unknown' }),
}));

const repo = 'o/r', pr = 7850, acceptedHead = 'a'.repeat(40), head = 'b'.repeat(40);
const now = Date.parse('2026-12-21T12:00:00Z');
const createdAt = '2026-12-14T06:25:09Z';
const why = 'unprovable head move needs a full review; acceptance superseded only by stuck-queue removal(s)';
const superseded = 'later verdict or hold supersedes acceptance';
const trusted = (body, at = createdAt) => ({ body, createdAt: at, author: { login: 'web-everything', ...gqlAccount('web-everything') } });
const accept = () => trusted(`✅ review — accepted\n<!-- reviewed-sha: ${acceptedHead} -->`, '2026-12-14T05:55:00Z');
const legacy = (number = pr) => `Removed from the merge queue: #${number} in queue 25 min, state UNMERGEABLE, CI FAILURE.`;
const marked = ({ number = pr, sha = acceptedHead, cause = 'stuck', reason = 'mechanical queue failure' } = {}) =>
  `Removed from the merge queue: ${reason}.\n\n<!-- drain-queue-removal: pr=${number} head=${sha} cause=${cause} -->`;
const skip = (reason = superseded, h = head) => ({ prNumber: pr, head: h, action: 'skip', why: reason,
  ...([superseded, 'conflicting label prevents policy-clear'].includes(reason) ? { escalate: true } : {}) });
const reviewRow = (removals = 1) => ({ prNumber: pr, head, action: 'review', why, drainRemovals: removals });
const pure = async input => (await import('../drain-removal-supersession.mjs')).drainRemovalOnlySupersession(input);

describe('stuck queue removals owe a guarded fresh review', () => {
  const policy = usePolicyFixture(new Date(now));
  function fixture(body = marked()) {
    const runsDir = join(policy.root, 'runs');
    mkdirSync(runsDir, { recursive: true });
    const raw = { number: pr, headRefOid: head, state: 'OPEN', isDraft: false,
      labels: ['review:accepted', 'ready-to-merge', 'red-team:pending'],
      comments: [accept(), trusted(body)], reviews: [] };
    const env = { HOME: policy.root, WE_SHARED_RUNS_DIR: runsDir,
      WE_PLATFORM_PREFERENCES_FILE: policy.file, WE_RED_TEAM_SKIP_BACKLOG_ONLY_PREP: '0' };
    const o = { repo, rawPrs: [raw], plan: { refusals: [{ kind: 'already-reviewed-head', prNumber: pr, headSha: head }] },
      setting: { enabled: true, retryCooldownMin: 30, ciHeldRecordRetryMax: 3 }, env, cwd: policy.root,
      mergeOnlyCarry: { value: 'off', source: 'fixture' }, carryAcrossRebase: { value: 'on', source: 'fixture' },
      readEvidence: () => ({ loopPayload: { verdict: { verdict: 'accept' }, findings: { read: { netBasis: { rev: acceptedHead } } } },
        inFlight: false, queued: false, recorded: false, seatRecorded: false }),
      readStatus: () => null, readCarry: () => null, readWitness: null, readSeal: () => null,
      readReviewRuns: () => [], readCarriedCheck: () => false, readCheckFact: () => ({ ok: false, reason: 'no check' }),
      proveMove: () => ({ ok: false }), proveMergeOnlyMove: () => ({ ok: false }),
      headNeverReviewed: key => headNeverReviewedFromRuns({ ...key, env, runsDir,
        scanSettings: { file: {}, platform: {} } }),
      now: () => now, lastDispatch: new Map(), provider: { readPrState: () => raw },
      readComments: () => raw.comments, readReviews: () => raw.reviews, readCompleteReviews: () => raw.reviews,
      readHeadFiles: () => ({ ok: false }), exec: () => { throw Error('unexpected process'); },
      capacity: { lanes: 2, remainingStarts: 2, budget: { left: 2 }, take: vi.fn() },
      dispatch: vi.fn(() => ({ jobPid: 42 })), escalate: vi.fn(), settle: vi.fn(), settlePending: vi.fn(),
      publishCheck: vi.fn(), publishCarriedCheck: vi.fn(), syncLabels: vi.fn(), log: vi.fn() };
    const row = () => planRedTeamOnSkip({ ...o, refusals: o.plan.refusals, now: o.now() })[0];
    const input = () => ({ comments: raw.comments, reviews: raw.reviews, labels: raw.labels,
      pr, head: raw.headRefOid, now: o.now() });
    const record = (readHead = head) => {
      const run = newRunRecord({ id: 'review-pr-drain-fixture', op: 'review-pr', input: { repo, pr } });
      run.findings = { read: { netBasis: { rev: readHead } } };
      writeRun(run, runsDir);
    };
    return { raw, o, row, input, record, run: () => runRedTeamOnSkip(o) };
  }

  it('DR1 the #7850 replay: a stuck-queue removal after the accept on a moved head dispatches one fresh review', () => {
    const f = fixture(legacy());
    f.raw.comments.splice(1, 0, trusted(renderRedTeamComment({ pr, rev: acceptedHead, provider: 'codex', model: 'fixture',
      findings: [], foldedVerdict: 'accept', recheckStatus: 'ok', findingClasses: {} })));
    expect(f.row()).toEqual(reviewRow());
    expect(f.run().rows[0]).toEqual(reviewRow());
    expect(f.o.dispatch.mock.calls).toEqual([[{ repo, pr, expectedHead: head }]]);
  });
  it('DR2 a marked stuck removal dispatches exactly once bound to the live head', () => {
    const f = fixture();
    expect(f.row()).toEqual(reviewRow());
    expect(f.run().rows[0]).toEqual(reviewRow());
    expect(f.o.dispatch.mock.calls).toEqual([[{ repo, pr, expectedHead: head }]]);
    expect(f.o.escalate).not.toHaveBeenCalled();
    expect(f.o.settle).not.toHaveBeenCalled();
  });
  it('DR4 dispatch-once across cooldown, in-flight and stored review ticks', () => {
    const f = fixture();
    expect(f.run().dispatched).toHaveLength(1);
    expect(f.run().rows[0]).toEqual(skip('retry cooldown active'));
    f.o.readEvidence = () => ({ inFlight: true });
    expect(f.run().rows[0]).toEqual(skip('red-team pass in flight'));
    f.o.readEvidence = () => ({ loopPayload: { verdict: { verdict: 'accept' }, findings: { read: { netBasis: { rev: head } } } },
      inFlight: false, queued: false, recorded: false, seatRecorded: false });
    expect(f.run().rows[0].action).not.toBe('review');
    expect(f.o.dispatch).toHaveBeenCalledOnce();
  });
  it.each(['restart', 'cooldown-expiry', 'unknown-head-run', 'capped', 'unreadable', 'changing'])(
    'DR4-%s durable or unknown run evidence refuses', mode => {
      const f = fixture();
      if (['capped', 'unreadable', 'changing'].includes(mode)) {
        f.o.headNeverReviewed = () => mode === 'unreadable' ? (() => { throw Error('unreadable store'); })() : false;
      } else f.record(mode === 'unknown-head-run' ? undefined : head);
      // Explicit null represents a run that started before its read was saved.
      if (mode === 'unknown-head-run') f.record(null);
      f.o.lastDispatch = new Map();
      if (mode === 'cooldown-expiry') f.o.now = () => now + 31 * 60_000;
      expect(f.row()).toEqual(skip());
      f.run(); expect(f.o.dispatch).not.toHaveBeenCalled();
    });
  it('DR4-started-no-verdict keeps today\'s unfinished-review handling', () => {
    const f = fixture(); f.record();
    f.o.readEvidence = () => ({ ok: false, reason: 'review-unfinished' });
    expect(f.row()).toEqual({ ...skip('review-unfinished'), escalate: true,
      escalationContext: 'review-unfinished: an unfinished review run holds this head; a human must answer or cancel the pending confirmation' });
    f.run(); expect(f.o.dispatch).not.toHaveBeenCalled();
  });
  it('DR4-prestart-retry starts once after a refused attempt without a run', () => {
    const f = fixture();
    f.o.dispatch.mockImplementationOnce(() => { throw new PreStartDispatchRefusalError('capacity changed'); });
    expect(f.run().dispatched).toEqual([]);
    expect(f.o.lastDispatch.size).toBe(0);
    expect(f.run().dispatched).toHaveLength(1);
    f.record(); f.o.lastDispatch.clear();
    expect(f.row()).toEqual(skip());
    expect(f.o.dispatch).toHaveBeenCalledTimes(2);
  });
  it('DR4-spawn-no-run may retry after restart, but a run prevents another start', () => {
    const f = fixture();
    expect(f.run().dispatched).toHaveLength(1);
    f.o.lastDispatch = new Map();
    expect(f.run().dispatched).toHaveLength(1);
    f.record(); f.o.lastDispatch = new Map();
    expect(f.row()).toEqual(skip());
    f.run(); expect(f.o.dispatch).toHaveBeenCalledTimes(2);
  });

  const negatives = [
    ['forged-author', f => { f.raw.comments[1].author = { login: 'outsider' }; }],
    ['wrong-pr', f => { f.raw.comments[1].body = marked({ number: pr + 1 }); }],
    ['head-not-accept', f => { f.raw.comments[1].body = marked({ sha: 'c'.repeat(40) }); }],
    ['send-back', f => { f.raw.comments[1].body = marked({ cause: 'send-back' }); }],
    ['unknown-head', f => { f.raw.comments[1].body = marked({ sha: 'unknown' }); }],
    ['two-markers', f => { f.raw.comments[1].body += '\n' + marked(); }],
    ['extra-text', f => { f.raw.comments[1].body += '\noperator prose'; }],
    ['trailing-newline', f => { f.raw.comments[1].body += '\n'; }],
    ['reason-angle', f => { f.raw.comments[1].body = marked({ reason: '<hold>' }); }],
    ['reason-newline', f => { f.raw.comments[1].body = marked({ reason: 'a\nb' }); }],
    ['reason-over-300', f => { f.raw.comments[1].body = marked({ reason: 'x'.repeat(301) }); }],
    ['legacy-wrong-pr', f => { f.raw.comments[1].body = legacy(pr + 1); }],
    ['legacy-send-back', f => { f.raw.comments[1].body = 'Removed from the merge queue: state is review:changes.'; }],
    ['legacy-missing-date', f => { f.raw.comments[1] = trusted(legacy(), null); }],
    ['legacy-invalid-date', f => { f.raw.comments[1] = trusted(legacy(), 'bad'); }],
    ['operator-prose', f => { f.raw.comments.push(trusted('Please stop here')); }],
    ['DR3 changes-after', f => { f.raw.comments.push(trusted('🔁 review — changes requested')); }],
    ['DR3 changes-before', f => { f.raw.comments.splice(1, 0, trusted('🔁 review — changes requested')); }],
    ['re-arm', f => { f.raw.comments.push(trusted('Review re-armed; please review again')); }],
    ['stand-down', f => { f.raw.comments.push(trusted('Stand down')); }],
    ['formal-changes', f => { f.raw.reviews = [{ state: 'CHANGES_REQUESTED', submitted_at: createdAt }]; }],
    ['reviews-null', f => { f.raw.reviews = null; }],
    ['malformed-label', f => { f.raw.labels.push({ name: '' }); }],
    ['malformed-comment', f => { f.raw.comments.push({ body: null }); }],
    ['comments-unreadable', f => { f.raw.comments = null; }, 'PR comments unreadable'],
    ...['review:human', 'review:changes', 'review:held-mechanical', 'red-team:blocked', 'hold:fix'].map(label =>
      [label, f => { f.raw.labels.push(label); }, undefined, label !== 'hold:fix']),
    ['laterBodyDerivedHold', f => { f.raw.comments[1].body = marked({ reason: 'manifest baseline mismatch' }); }],
  ];
  it.each(negatives)('closed input %s retains today\'s exact row in pure, planner and executor', async (_name, mutate, reason, pureQualifies = false) => {
    const f = fixture(); mutate(f);
    // Broader review/red-team labels belong to the caller's existing publishableClearGuard.
    expect(await pure(f.input())).toMatchObject({ ok: pureQualifies });
    const expected = skip(reason, f.raw.headRefOid);
    expect(f.row()).toEqual(expected);
    expect(f.run().rows[0]).toEqual(expected);
    expect(f.o.dispatch).not.toHaveBeenCalled();
  });
  it('no-head-move retains today\'s red-team-only row and never requests a full review', async () => {
    const f = fixture(); f.raw.headRefOid = acceptedHead; f.o.plan.refusals[0].headSha = acceptedHead;
    expect(await pure(f.input())).toMatchObject({ ok: false });
    const expected = { prNumber: pr, head: acceptedHead, action: 'dispatch', mode: 'fresh', why: 'head never had a red-team pass' };
    expect(f.row()).toEqual(expected); expect(f.run().rows[0]).toEqual(expected);
    expect(f.o.dispatch.mock.calls).toEqual([[{ repo, pr, expectedHead: acceptedHead, redTeamOnly: true, redTeamMode: 'fresh' }]]);
  });
  it('no-head-move also refuses the same SHA spelled in uppercase', async () => {
    const f = fixture();
    expect(await pure({ ...f.input(), head: acceptedHead.toUpperCase() })).toMatchObject({ ok: false });
  });
  it.each([
    ['comments', undefined], ['reviews', undefined], ['labels', undefined], ['labels', [null]],
    ['labels', [undefined]], ['labels', new Array(1)], ['reviews', new Array(1)],
    ['head', null], ['pr', 0], ['now', undefined], ['now', NaN], ['comments', []],
  ])('pure unreadable or missing %s refuses', async (key, value) => {
    const f = fixture(); expect(await pure({ ...f.input(), [key]: value })).toMatchObject({ ok: false });
  });
  it('a 300-character marked reason remains eligible', async () => {
    const f = fixture(marked({ reason: 'x'.repeat(300) }));
    expect(await pure(f.input())).toMatchObject({ ok: true }); expect(f.row()).toEqual(reviewRow());
  });
  it('conflicting label keeps existing precedence when no superseding comment exists', () => {
    const f = fixture(); f.raw.comments.pop(); f.raw.labels.push('review:human');
    expect(f.row()).toEqual(skip('conflicting label prevents policy-clear'));
  });
  it('DR-cap counts qualifying shapes across the whole thread and logs human fallback once', async () => {
    const f = fixture();
    f.raw.comments.unshift(trusted(marked({ sha: 'c'.repeat(40) })), trusted(marked()), trusted(legacy()));
    expect(await pure(f.input())).toMatchObject({ ok: false, reason: 'cap', removals: 4 });
    const expected = { ...skip(), escalationContext: 'repeated stuck-queue removals (4 > 3); needs a human look' };
    expect(f.row()).toEqual(expected); expect(f.run().rows[0]).toEqual(expected);
    expect(f.o.log.mock.calls.flat().filter(line => line.includes(expected.escalationContext))).toHaveLength(1);
    expect(f.o.dispatch).not.toHaveBeenCalled();
  });
  it('three removals remain eligible', async () => {
    const f = fixture(); f.raw.comments.push(trusted(marked()), trusted(marked()));
    expect(await pure(f.input())).toMatchObject({ ok: true, removals: 3 });
    expect(f.row()).toEqual(reviewRow(3));
  });
  it('DR-order uses thread indexes, ignoring later-dated prose before the accept', async () => {
    const f = fixture();
    f.raw.comments.unshift(trusted('old operator prose', '2026-12-28T12:00:00Z'));
    f.raw.comments.push(trusted(marked(), '2026-12-13T12:00:00Z'));
    expect(await pure(f.input())).toEqual({ ok: true, comments: f.raw.comments.slice(0, 2), removals: 2 });
    expect(f.row()).toEqual(reviewRow(2));
    f.raw.comments.splice(3, 0, trusted('🔁 review — changes requested', '2026-12-12T12:00:00Z'));
    expect(await pure(f.input())).toMatchObject({ ok: false });
    expect(f.row()).toEqual(skip());
  });
  it('DR-throw refuses an internal reader throw and retains today\'s row', async () => {
    const f = fixture();
    const comment = { get body() { throw Error('unreadable body'); } };
    expect(await pure({ ...f.input(), comments: [accept(), comment] })).toMatchObject({ ok: false });
    const original = acceptanceRecords.latestAcceptRecord;
    const spy = vi.spyOn(acceptanceRecords, 'latestAcceptRecord').mockImplementation((comments, ...args) => {
      if (comments.length === 1) throw Error('filtered acceptance unreadable');
      return original(comments, ...args);
    });
    try {
      expect(await pure(f.input())).toMatchObject({ ok: false });
      expect(f.row()).toEqual(skip());
      f.run(); expect(f.o.dispatch).not.toHaveBeenCalled();
    } finally { spy.mockRestore(); }
  });
  it('laterBodyDerivedHold on the step-8 filtered re-derive refuses', async () => {
    const f = fixture(), original = acceptanceRecords.latestAcceptRecord;
    const spy = vi.spyOn(acceptanceRecords, 'latestAcceptRecord').mockImplementation((comments, ...args) => {
      const record = original(comments, ...args);
      return record && comments.length === 1 ? { ...record, laterBodyDerivedHold: true } : record;
    });
    try {
      expect(await pure(f.input())).toMatchObject({ ok: false });
      expect(f.row()).toEqual(skip());
      f.run(); expect(f.o.dispatch).not.toHaveBeenCalled();
    } finally { spy.mockRestore(); }
  });

  const revalidations = [
    ...['review:human', 'review:changes', 'review-status:blocked', 'red-team:blocked'].map(label =>
      [label, f => { f.o.provider.readPrState = () => ({ ...f.raw, labels: [...f.raw.labels, label] }); }]),
    ['invalid-restamp', f => { f.o.readComments = () => [...f.raw.comments, trusted(`📌 review — acceptance re-stamped after a rebase (no new review)\n<!-- reviewed-sha: ${'c'.repeat(40)} -->\n<!-- numbering-restamp: from=${acceptedHead} to=${'c'.repeat(40)} -->`)]; }],
    ['operator-comment', f => { f.o.readComments = () => [...f.raw.comments, trusted('Stop')]; }],
    ['formal-changes', f => { f.o.readCompleteReviews = () => [{ state: 'CHANGES_REQUESTED', submitted_at: createdAt }]; }],
    ['moved-head', f => { f.o.provider.readPrState = () => ({ ...f.raw, headRefOid: 'c'.repeat(40) }); }],
    ['unreadable-comments', f => { f.o.readComments = () => null; }],
    ['unreadable-reviews', f => { f.o.readCompleteReviews = () => null; }],
    ['unreadable-labels', f => { f.o.provider.readPrState = () => ({ ...f.raw, labels: null }); }],
    ['throwing-reader', f => { f.o.readComments = () => { throw Error('reader failed'); }; }],
    ['run-started', f => { f.o.provider.readPrState = () => { f.record(); return f.raw; }; }],
    ['in-flight', f => { let n = 0; const read = f.o.readEvidence; f.o.readEvidence = () => ++n === 1 ? read() : { inFlight: true }; }],
    ['expired-legacy-window', f => { let n = 0; f.raw.comments[1] = trusted(legacy()); f.o.now = () => ++n === 1 ? now : Date.parse('2026-12-29T00:00:00Z'); }],
  ];
  it.each(revalidations)('DR-revalidate %s refunds budget without consuming start capacity or cooldown', (_name, mutate) => {
    const f = fixture(); mutate(f);
    const out = f.run();
    expect(out.rows[0]).toEqual({ ...skip('dispatch refused before start: evidence changed before fresh review'), drainRemovals: 1 });
    expect(f.o.dispatch).not.toHaveBeenCalled();
    expect(f.o.capacity).toMatchObject({ lanes: 2, remainingStarts: 2, budget: { left: 2 } });
    expect(f.o.capacity.take).not.toHaveBeenCalled();
    expect(f.o.lastDispatch.has([repo + '#' + pr, head].join(String.fromCharCode(64)))).toBe(false);
  });
  it('DR-revalidate successful fresh reads run before dispatch and bind the head', () => {
    const f = fixture(), reads = [];
    f.o.provider.readPrState = () => { reads.push('state'); return f.raw; };
    f.o.readComments = () => { reads.push('comments'); return f.raw.comments; };
    f.o.readCompleteReviews = () => { reads.push('reviews'); return []; };
    f.o.dispatch.mockImplementation(args => { expect(reads).toEqual(['state', 'comments', 'reviews']); expect(args.expectedHead).toBe(head); return { jobPid: 42 }; });
    expect(f.run().dispatched).toHaveLength(1);
  });
  it.each([
    ['created-before', '2026-12-18T23:59:59.999Z', now, true],
    ['created-boundary', '2026-12-19T00:00:00Z', now, false],
    ['runtime-before', createdAt, Date.parse('2026-12-28T23:59:59.999Z'), true],
    ['runtime-boundary', createdAt, Date.parse('2026-12-29T00:00:00Z'), false],
    ['DR-legacy-expired', createdAt, Date.parse('2026-12-30T00:00:00Z'), false],
  ])('legacy %s is clock-independent in pure, planner and executor', async (_name, at, clock, qualifies) => {
    const f = fixture(legacy()); f.raw.comments[1].createdAt = at; f.o.now = () => clock;
    expect((await pure(f.input())).ok).toBe(qualifies);
    expect(f.row()).toEqual(qualifies ? reviewRow() : skip());
    expect(f.run().rows[0]).toEqual(qualifies ? reviewRow() : skip());
    expect(f.o.dispatch).toHaveBeenCalledTimes(qualifies ? 1 : 0);
  });
  it('pins both ruled legacy constants byte-for-byte', async () => {
    const m = await import('../drain-removal-supersession.mjs');
    expect(m.LEGACY_CREATED_BEFORE).toBe('2026-12-19T00:00:00Z');
    expect(m.LEGACY_RECOGNIZE_UNTIL).toBe('2026-12-29T00:00:00Z');
  });
  it('pure success re-derives a clean acceptance without mutating the input', async () => {
    const f = fixture(); const original = structuredClone(f.raw);
    const result = await pure(f.input());
    expect(result).toEqual({ ok: true, comments: [f.raw.comments[0]], removals: 1 });
    expect(latestAcceptRecord(result.comments, [])).toMatchObject({ sha: acceptedHead, laterVerdict: false, laterBodyDerivedHold: false });
    expect(f.raw).toEqual(original);
  });
  it.each([[null, null], [acceptedHead, head], ['invalid', 'invalid']])('DR-producer-window head %s/%s never falls through to legacy', async (before, after) => {
    const f = fixture(), comments = []; let reads = 0;
    const exec = (_cmd, args) => {
      if (args.some(a => a.includes('isInMergeQueue'))) return JSON.stringify({ data: { repository: { pullRequest: {
        isInMergeQueue: ++reads === 1, headRefOid: reads === 1 ? before : after } } } });
      if (args[1] === 'view') return JSON.stringify({ id: 'PR_fixture' });
      if (args.some(a => a.includes('dequeuePullRequest'))) return JSON.stringify({ data: { dequeuePullRequest: {} } });
      if (args[1] === 'comment') { comments.push(args.at(-1)); return ''; }
      throw Error('unexpected IO');
    };
    expect(dequeueSentBack({ repo, pr, reason: legacy().slice('Removed from the merge queue: '.length, -1), cause: 'stuck', exec })).toEqual({ dequeued: true });
    expect(comments).toEqual([marked({ sha: 'unknown', reason: legacy().slice('Removed from the merge queue: '.length, -1) })]);
    f.raw.comments[1] = trusted(comments[0]);
    expect(await pure(f.input())).toMatchObject({ ok: false });
    expect(f.row()).toEqual(skip());
    f.run(); expect(f.o.dispatch).not.toHaveBeenCalled();
  });
});
