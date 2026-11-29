/** @file pr-stall-classify.test.mjs
 * @description The stall sweep's pure classifier: every waiting state x every judge verdict, fail-closed paths, guard
 *   paths, the round ceiling, and the never-automatic actions.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { classifyStall, CLASSIFY_DEFAULTS, demoteNeverAutomatic, JUDGED_STATES, NEVER_AUTOMATIC, POLICY_ACTOR } from '../pr-stall-classify.mjs';
import { MAX_TOTAL_ROUND_EXTENSIONS } from '../round-extension-mark.mjs';
import { planStallActions } from '../pr-stall-sweep.mjs';

const REPO = 'web-everything/web-everything';
const HEAD = 'ABCDEF0123456789ABCDEF0123456789ABCDEF01';
const ACTOR = { 'system:fix-stood-down': 'system', 'system:ledger-write-miss': 'system', 'system:stale-hold': 'system', 'red-team-sent-back-cleared': 'nobody',
  'awaiting-review': 'reviewer', 'human-review-pending-advisory': 'reviewer', 'red-team-pending': 'red-team', 'drain-skip:red-team-pending': 'red-team',
  fixing: 'fixer', 'sent-back-red-team': 'fixer', draft: 'fixer', 'ci-failed': 'fixer', 'awaiting-ci': 'ci', 'ready-to-merge': 'drain',
  'in-merge-queue': 'drain', 'drain-skip:queue-file-overlap': 'drain', 'drain-skip:overlap-yield': 'drain', 'drain-skip:ready-not-reached': 'drain',
  'drain-skip:conflicting': 'fixer', 'drain-skip:checks-pending': 'ci', 'drain-skip:checks-failed': 'ci' };
const row = (waitingOn, o = {}) => ({ repo: REPO, number: 77, waitingOn, actor: ACTOR[waitingOn] ?? 'operator', stalled: true, liveJob: null,
  why: 'x', evidence: ['e1', 'e2', 'e3', 'e4'], next: { summary: 's', command: `next-for ${waitingOn}` }, ...o });
const finding = (cls, file = 'scripts/foo.mjs') => ({ file, line: 3, summary: `${cls}: the claim must be released before the push`, cls, priorAppearances: 0 });
const TRIGGER = { 'ruling-needed:referral-hold': 'referral-hold', 'ruling-needed:red-team-round-cap': 'red-team-cap', 'at-round-limit': 'review-cap' };
const counts = (latest) => ({ latestCount: latest.length, classes: Object.fromEntries(['broken', 'degraded', 'unconfirmed'].map((c) => [c, latest.filter((f) => f?.cls === c).length])) });
const verdict = (v, trigger = 'red-team-cap', o = {}) => {
  const latest = [finding(v === 'card-the-rest' ? 'degraded' : 'broken')];
  return { verdict: v, reasons: [`why-${v}`], ...(v === 'grant' ? { k: 1 } : {}), ...(v === 'not-real-verified' ? { proof: ['scripts/foo.mjs:3 -> absent'] } : {}),
    evidence: { trigger, head: HEAD.slice(0, 12).toLowerCase(), filesKnown: true, crossBroken: 0, grantsSoFar: 0, guardFiles: [], latest, ...counts(latest) }, ...o };
};
const hold = 'referral-hold';
/** Patch the evidence; a patched `latest` keeps the judge's tallies in step unless the patch sets them itself. */
const ev = (v, trigger, patch = {}) => {
  const x = verdict(v, trigger); const tallies = Array.isArray(patch.latest) ? counts([...patch.latest]) : {};
  return { ...x, evidence: { ...x.evidence, ...tallies, ...patch } };
};
const VERDICT_NAMES = [null, 'grant', 'send-back', 'card-the-rest', 'suggest-split', 'escalate', 'not-real-verified'];
const card = { id: 'we:backlog/xabc123-coverage.md', readable: true };
const run = (state, v, o = {}) => classifyStall({ row: row(state, o.row), head: HEAD, verdict: v === null ? null : verdict(v, TRIGGER[state] ?? 'red-team-cap'), files: ['scripts/foo.mjs'], card, ...o.ctx });
const at = (state, o = {}) => classifyStall({ head: HEAD, files: ['scripts/foo.mjs'], ...o, row: row(state, o.row) });

describe('never-automatic last line of defence', () => {
  it.each(NEVER_AUTOMATIC.flatMap((action) => ['system', 'policy'].map((lane) => [lane, action])))
  ('demotes %s action %s to an operator command', (lane, action) => {
    const item = { lane, action, reason: 'automatic branch', command: null, key: 'k', evidence: ['e'] };
    expect(demoteNeverAutomatic(item, 'operator-next')).toEqual({ ...item, lane: 'operator',
      reason: `fail-closed: ${action} is never automatic`, command: 'operator-next' });
    expect(item.lane).toBe(lane);
  });
  it.each(NEVER_AUTOMATIC)('preserves an operator action %s', (action) => {
    const item = { lane: 'operator', action, command: 'existing' };
    expect(demoteNeverAutomatic(item, 'fallback')).toBe(item);
  });
  it.each([['system', 'tooling-card'], ['policy', 'grant']])('preserves permitted %s action %s', (lane, action) => {
    const item = { lane, action };
    expect(demoteNeverAutomatic(item, 'fallback')).toBe(item);
  });
});

// Non-judged states: the verdict never changes the answer.
const FIXED = {
  'system:ledger-write-miss': ['system', 'await-ledger-outbox'],
  'system:fix-stood-down': ['system', 'tooling-card'],
  'system:stale-hold': ['operator', 'stale-hold'],
  'red-team-sent-back-cleared': ['system', 'rerun-red-team-gate'],
  'awaiting-review': ['system', 'ask-review-daemon'],
  'human-review-pending-advisory': ['system', 'ask-review-daemon'],
  'red-team-pending': ['system', 'ask-review-daemon'],
  'drain-skip:red-team-pending': ['system', 'ask-review-daemon'],
  fixing: ['system', 'tooling-card'], 'sent-back-red-team': ['system', 'tooling-card'], draft: ['system', 'tooling-card'],
  'ci-failed': ['system', 'tooling-card'], 'awaiting-ci': ['system', 'tooling-card'], 'ready-to-merge': ['system', 'tooling-card'],
  'in-merge-queue': ['system', 'tooling-card'], 'drain-skip:queue-file-overlap': ['system', 'tooling-card'],
  'drain-skip:ready-not-reached': ['system', 'tooling-card'], 'drain-skip:overlap-yield': ['system', 'tooling-card'],
  'drain-skip:conflicting': ['system', 'tooling-card'], 'drain-skip:checks-pending': ['system', 'tooling-card'],
  'drain-skip:checks-failed': ['system', 'tooling-card'],
  'drain-skip:escalated': ['operator', 'unclassified'], 'drain-skip:unknown': ['operator', 'unclassified'],
  'ruling-needed:dispute': ['operator', 'ruling-needed:dispute'], 'needs-decision:note': ['operator', 'needs-decision:note'],
  'draft-withdrawn': ['operator', 'draft-withdrawn'], 'needs-you': ['operator', 'needs-you'], 'human-review': ['operator', 'human-review'],
  'drain-skip:not-certified': ['operator', 'drain-skip:not-certified'], unclassified: ['operator', 'unclassified'],
  'some-future-state': ['operator', 'unclassified'],
};
// Judged states: [lane, action] per verdict, in VERDICT_NAMES order.
const JUDGED = {
  'ruling-needed:referral-hold': [['operator', 'no-verdict'], ['operator', 'no-verdict'], ['policy', 'block'], ['policy', 'card'],
    ['operator', 'suggest-split'], ['operator', 'escalate'], ['operator', 'suggest-not-real']],
  'ruling-needed:red-team-round-cap': [['operator', 'no-verdict'], ['policy', 'grant'], ['policy', 'block'], ['operator', 'card-the-rest'],
    ['operator', 'suggest-split'], ['operator', 'escalate'], ['operator', 'suggest-not-real']],
  'at-round-limit': [['operator', 'no-verdict'], ['policy', 'grant'], ['operator', 'send-back-at-round-limit'], ['operator', 'card-the-rest'],
    ['operator', 'suggest-split'], ['operator', 'escalate'], ['operator', 'suggest-not-real']],
};

describe('every state x every verdict', () => {
  const cases = [];
  for (const [state, want] of Object.entries(FIXED)) for (const v of VERDICT_NAMES) cases.push([state, v, ...want]);
  for (const [state, wants] of Object.entries(JUDGED)) VERDICT_NAMES.forEach((v, i) => cases.push([state, v, ...wants[i]]));
  it.each(cases)('%s with verdict %s -> %s / %s', (state, v, lane, action) => {
    const r = run(state, v);
    expect([r.lane, r.action]).toEqual([lane, action]);
    expect(r.key).toBe(`${REPO}#77@${HEAD.toLowerCase()}:${state}`);
    expect(r.evidence.length).toBeLessThanOrEqual(3);
    if (lane === 'operator') expect(typeof r.command).toBe('string');
    if (lane === 'policy') expect(r.actor).toBe(POLICY_ACTOR);
    expect(NEVER_AUTOMATIC.includes(r.action) && lane !== 'operator').toBe(false);
  });
  it('covers every judged state the module declares', () => expect(Object.keys(JUDGED).sort()).toEqual(Object.keys(JUDGED_STATES).sort()));
  it('covers every waiting state pr-sweep-core can emit', () => {
    const src = readFileSync(join(process.cwd(), 'scripts/operations/pr-sweep-core.mjs'), 'utf8');
    const emitted = [...src.matchAll(/done\(([^,]+),/g)].flatMap(([, arg]) => [...arg.replace(/has\('[^']*'\)/g, '').matchAll(/'([^']+)'/g)].map((m) => m[1]));
    expect(emitted.length).toBeGreaterThan(15);
    for (const s of emitted) expect(Object.keys(FIXED).includes(s) || Object.keys(JUDGED).includes(s), s).toBe(true);
    const drainKinds = /DRAIN_SKIP_ACTOR = Object\.freeze\(\{([\s\S]*?)\}\)/.exec(src)[1].match(/'([a-z-]+)':/g).map((k) => `drain-skip:${k.slice(1, -2)}`);
    for (const s of drainKinds) expect(Object.keys(FIXED), s).toContain(s);
  });
});

describe('known drain waits explain what releases them', () => {
  it.each([0, CLASSIFY_DEFAULTS.unknownMergeabilityDeadlineMs / 60_000 + 1, 10_000])('batching deferral is a known drain-owned wait without a deadline (age %s minutes)', (ageMinutes) => {
    const result = at('drain-skip:batching-deferred', { row: { actor: 'drain', ageMinutes } });
    expect(result).toMatchObject({
      action: 'drain-skip:batching-deferred',
      reason: 'drain is batching; deferred to a later pass',
    });
  });
  it('batching deferral fails closed on a contradictory operator owner', () => {
    expect(at('drain-skip:batching-deferred', { row: { actor: 'operator' } })).toMatchObject({
      lane: 'operator', action: 'unclassified',
      reason: 'fail-closed: actor "operator" does not fit drain-skip:batching-deferred',
    });
  });
  it('same-head merge-queue failure is held until the head changes', () => {
    const result = at('drain-skip:mq-same-head-failed', { row: { actor: 'drain' } });
    expect(result.reason).not.toContain('unknown waiting state');
    expect(result.reason).toMatch(/same.head.*merge.queue.*fail/i);
    expect(result.reason).toMatch(/until.*head.*chang/i);
  });
  it('a PR grouped into an open card group waits for that group', () => {
    const result = at('drain-skip:card-grouped', { row: { actor: 'drain' } });
    expect(result.reason).not.toContain('unknown waiting state');
    expect(result.reason).toMatch(/grouped.*open card group/i);
    expect(result.reason).toMatch(/wait.*group/i);
  });
});

describe('bounded drain wait for unknown mergeability', () => {
  const state = 'drain-skip:unknown-mergeability';
  const deadlineMinutes = CLASSIFY_DEFAULTS.unknownMergeabilityDeadlineMs / 60_000;
  const waiting = (ageMinutes, o = {}) => at(state, { ...o, row: { actor: 'drain', ageMinutes, ...o.row } });

  it.each([0, deadlineMinutes - 1, deadlineMinutes])('raises no operator item within the deadline (age %s minutes)', (age) => {
    expect(waiting(age)).toBeNull();
  });
  it('uses the configured deadline with the row age', () => {
    const settings = { unknownMergeabilityDeadlineMs: 2 * 60_000 };
    expect(waiting(2, { settings })).toBeNull();
    expect(waiting(3, { settings })).toMatchObject({ lane: 'system', action: 'tooling-card', smell: 'pr-stage-stall' });
  });
  it('raises exactly one tooling stall event across repeated expired passes and persisted history', () => {
    const first = waiting(deadlineMinutes + 1);
    const later = waiting(deadlineMinutes + 100);
    expect(first).toMatchObject({ lane: 'system', action: 'tooling-card', smell: 'pr-stage-stall',
      onceKey: `${REPO}#77@${HEAD.toLowerCase()}:${state}:tooling-card` });
    expect(first.reason).toMatch(/drain daemon.*past the deadline/);
    expect(later.onceKey).toBe(first.onceKey);
    const now = Date.parse('2026-11-17T12:00:00Z');
    const limits = { maxActionsPerSweep: 10, maxActionsPerHour: 10, maxActionsPerPrHead: 10 };
    const prHead = `${REPO}#77@${HEAD.toLowerCase()}`;
    expect(planStallActions([{ ...first, prHead }, { ...later, prHead }], { now, limits }).act).toHaveLength(1);
    // A different key proves the persisted once-key itself suppresses another event.
    const history = [{ ...first, prHead, key: 'historical-key', phase: 'did', ts: new Date(now).toISOString() }];
    expect(planStallActions([{ ...later, prHead }], { now, limits, history })).toEqual({ act: [], held: [] });
    expect(waiting(deadlineMinutes + 1, { head: 'd'.repeat(40) }).onceKey).not.toBe(first.onceKey);
  });
  it.each(['drain-skip:unknown', 'drain-skip:future-kind', 'some-future-state'])('still fails closed for unknown state %s', (unknown) => {
    const result = at(unknown, { row: { actor: 'drain', ageMinutes: 0 } });
    expect(result).toMatchObject({ lane: 'operator', action: 'unclassified' });
    expect(result.reason).toContain('fail-closed: unknown waiting state');
  });
  it.each([undefined, null, -1, NaN, Infinity, '1'])('fails closed on unreadable wait age %s', (age) => {
    expect(waiting(age)).toMatchObject({ lane: 'operator', action: 'unclassified', reason: 'fail-closed: unreadable mergeability wait age' });
  });
  it('fails closed on a contradictory owner', () => {
    expect(waiting(0, { row: { actor: 'operator' } })).toMatchObject({ lane: 'operator', action: 'unclassified' });
  });
  it.each([0, -1, 1.5, Infinity, '60000', CLASSIFY_DEFAULTS.unknownMergeabilityDeadlineMs + 1])('fails closed on invalid or oversized deadline %s', (deadline) => {
    expect(waiting(0, { settings: { unknownMergeabilityDeadlineMs: deadline } })).toMatchObject({ lane: 'operator', action: 'unclassified' });
  });
  it('keeps the existing operator override for expired tooling waits', () => {
    expect(waiting(deadlineMinutes + 1, { settings: { stateLanes: { [state]: 'operator' } } })).toMatchObject({ lane: 'operator', action: 'tooling-card' });
  });
});

describe('not stalled / live job', () => {
  it('a row that is not stalled is nothing to do', () => expect(at('fixing', { row: { stalled: false } })).toBeNull());
  it('an automation wait with a live job is nothing to do', () => {
    expect(at('fixing', { row: { liveJob: 'fix' } })).toBeNull();
    expect(at('awaiting-review', { row: { liveJob: 'review-job' } })).toBeNull();
  });
  it('the review daemon is asked once per head, whichever review wait it is', () => {
    expect(at('awaiting-review').onceKey).toBe(at('red-team-pending').onceKey);
    expect(at('awaiting-review').onceKey).toBe(`${REPO}#77@${HEAD.toLowerCase()}:ask-review-daemon`);
  });
  it('a tooling card names the existing health smell', () => {
    expect(run('ci-failed', null).smell).toBe('red-pr-unattended');
    expect(run('drain-skip:overlap-yield', null).smell).toBe('pr-stage-stall');
  });
});

describe('stale hold setting', () => {
  it('goes to the operator until auto-resume is turned on', () => {
    expect(run('system:stale-hold', null).lane).toBe('operator');
    const on = at('system:stale-hold', { settings: { staleHoldAutoResume: true } });
    expect([on.lane, on.action]).toEqual(['system', 'resume-stale-hold']);
    for (const files of [['.github/workflows/test.yml'], [], undefined, ['./a.mjs']]) {
      expect(at('system:stale-hold', { settings: { staleHoldAutoResume: true }, files }).lane).toBe('operator');
    }
  });
});

describe('fail closed', () => {
  it.each([
    ['null-prototype object', () => Object.create(null)],
    ['throwing message getter', () => ({ get message() { throw new Error('unreadable message'); } })],
    ['throwing conversion', () => ({ [Symbol.toPrimitive]() { throw new Error('unreadable value'); } })],
    ['unreadable message value', () => ({ message: Object.create(null) })],
    ['revoked proxy', () => { const { proxy, revoke } = Proxy.revocable({}, {}); revoke(); return proxy; }],
  ])('an unreadable thrown %s still returns an operator item', (_name, makeError) => {
    const error = makeError();
    const r = classifyStall({ row: row('fixing'), head: HEAD, get settings() { throw error; } });
    expect(r).toEqual({ lane: 'operator', action: 'unclassified', reason: 'fail-closed: classifier error (unreadable error)',
      key: `${REPO}#77@${HEAD.toLowerCase()}:fixing`, command: null, evidence: [] });
    const fallback = classifyStall({ get settings() { throw error; }, get row() { throw error; } });
    expect(fallback).toEqual({ ...r, key: '?#0@:unknown' });
  });
  it.each([
    ['error', new Error('readable error'), 'readable error'],
    ['string', 'readable string', 'readable string'],
    ['null', null, 'null'],
    ['undefined', undefined, 'undefined'],
    ['symbol', Symbol('failure'), 'Symbol(failure)'],
    ['long message', new Error('x'.repeat(200)), 'x'.repeat(120)],
  ])('a thrown %s retains its bounded diagnostic', (_name, error, message) => {
    const r = classifyStall({ get settings() { throw error; } });
    expect([r.lane, r.action]).toEqual(['operator', 'unclassified']);
    expect(r.reason).toBe(`fail-closed: classifier error (${message})`);
  });
  it.each([[null], [{}], [{ repo: REPO, number: '77', waitingOn: 'x', stalled: true }], [{ repo: REPO, number: 77, stalled: true }],
    [row('fixing', { stalled: 'false' })], [{ ...row('fixing'), stalled: undefined }], [row('fixing', { repo: '' })], [row('fixing', { repo: '../..' })], [row('fixing', { repo: 'someone/else' })], [row('fixing', { number: -3 })],
    [row('fixing', { liveJob: undefined })], [row('fixing', { liveJob: 0 })], [row('fixing', { why: { unreadable: true } })],
    [row('fixing', { evidence: { unreadable: true } })], [row('fixing', { evidence: [1] })], [row('fixing', { next: 'unreadable' })], [row('fixing', { evidence: Object.assign(new Array(2), { 1: 'e', '-1': 'e' }) })], [Object.assign([], row('fixing'))]])('an unreadable row %# is an operator item', (bad) => {
    const r = classifyStall({ row: bad, head: HEAD });
    expect([r.lane, r.action]).toEqual(['operator', 'unclassified']);
    expect(r.reason).toMatch(/fail-closed/);
  });
  it('unreadable referral evidence goes to the operator before anything else', () => {
    const r = run('ruling-needed:referral-hold', 'send-back', { row: { why: 'review paused (evidence unreadable: the referral thread is malformed)' } });
    expect([r.lane, r.action]).toEqual(['operator', 'unreadable-evidence']);
  });
  it.each([
    ['an unknown verdict', { ...verdict('send-back'), verdict: 'approve' }],
    ['findings the tallies disagree with', ev('card-the-rest', hold, { latestCount: 2, classes: { broken: 1, degraded: 1, unconfirmed: 0 } })],
    ['no tallies', ev('send-back', 'red-team-cap', { classes: undefined })],
    ['a verdict with no reasons', { verdict: 'send-back', body: 'a.mjs:1 - do the thing', evidence: verdict('send-back').evidence }],
    ['a fail-closed verdict', ev('send-back', 'red-team-cap', { failClosed: true })],
    ['a verdict for another trigger', ev('send-back', 'review-cap')],
    ['a verdict with no trigger', ev('send-back', 'red-team-cap', { trigger: undefined })],
    ['a verdict on another head', ev('grant', 'red-team-cap', { head: 'ffffffffffff' })],
    ['a verdict with no head', ev('grant', 'red-team-cap', { head: undefined })],
    ['a grant with no round count', { ...verdict('grant'), k: 0 }],
    ['a grant with an unknown spend', ev('grant', 'red-team-cap', { grantsSoFar: undefined })],
    ['a grant with a fractional spend', ev('grant', 'red-team-cap', { grantsSoFar: 0.5 })],
    ['a send-back with no fix list', ev('send-back', 'red-team-cap', { latest: [] })],
    ['a send-back with an empty finding', ev('send-back', 'red-team-cap', { latest: [{}] })],
    ['a card with a broken finding', ev('card-the-rest', hold, { latest: [finding('degraded'), finding('broken')] })],
    ['a card with a sparse finding list', ev('card-the-rest', hold, { latest: new Array(1) })],
    ['a card with a break open in another source', ev('card-the-rest', hold, { crossBroken: 1 })],
    ['a card with an unknown cross-source count', ev('card-the-rest', hold, { crossBroken: undefined })],
    ['a verdict on a 7-char head prefix', ev('grant', 'red-team-cap', { head: HEAD.slice(0, 7).toLowerCase() })],
    ['a verdict that is an array', Object.assign([], verdict('grant'))],
    ['a finding that is an array', ev('send-back', 'red-team-cap', { latest: [Object.assign([], finding('broken'))] })],
    ['evidence that is an array', { ...verdict('grant'), evidence: Object.assign([], verdict('grant').evidence) }],
    ['malformed judge guard files', ev('grant', 'red-team-cap', { guardFiles: 'scripts/lib/red-team-gate.mjs' })],
    ['a finding with unreadable prior appearances', ev('grant', 'red-team-cap', { latest: [{ ...finding('broken'), priorAppearances: 'unreadable' }] })],
    ['a sparse guard list with an extra key', ev('grant', 'red-team-cap', { guardFiles: Object.assign(new Array(1), { extra: 'x' }) })],
    ['files the judge marks unknown', ev('grant', 'red-team-cap', { filesKnown: false })],
    ['a non-boolean filesKnown', ev('grant', 'red-team-cap', { filesKnown: 'false' })],
    ['no judge guard list', ev('grant', 'red-team-cap', { guardFiles: undefined })],
    ['no judge findings list', ev('grant', 'red-team-cap', { latest: undefined })],
    ['sparse reasons', { ...verdict('grant'), reasons: new Array(1) }],
    ['a grant reporting an empty finding', ev('grant', 'red-team-cap', { latest: [{}] })],
    ['a finding of an unknown class', ev('send-back', 'red-team-cap', { latest: [{ ...finding('broken'), cls: 'unknown' }] })],
    ['a finding with a bad line', ev('send-back', 'red-team-cap', { latest: [{ ...finding('broken'), line: { bad: true } }] })],
  ])('%s is an operator item', (_n, v) => {
    const state = v.evidence?.trigger === hold || v.verdict === 'card-the-rest' ? 'ruling-needed:referral-hold' : 'ruling-needed:red-team-round-cap';
    expect(at(state, { verdict: v, card }).lane).toBe('operator');
  });
  it('a verdict getter is refused outright, so it cannot pass the ceiling then change', () => {
    let n = 0; const v = verdict('grant', 'review-cap');
    Object.defineProperty(v, 'k', { get: () => (n++ === 0 ? 1 : 100), enumerable: true });
    expect(at('at-round-limit', { verdict: v })).toMatchObject({ lane: 'operator', action: 'unclassified' });
    expect(n).toBe(0);
  });
  it('a caller count can never lower the judge\'s count below the ceiling', () => {
    expect(at('at-round-limit', { verdict: ev('grant', 'review-cap', { grantsSoFar: MAX_TOTAL_ROUND_EXTENSIONS }), grantsSoFar: 0 }).action).toBe('past-ceiling');
  });
  it.each([['Infinity', Infinity], ['fraction', 0.5], ['negative', -1], ['string', '0']])('an explicit %s grant count is not a fallback to the judge', (_n, g) => {
    expect(at('at-round-limit', { verdict: verdict('grant', 'review-cap'), grantsSoFar: g })).toMatchObject({ lane: 'operator', action: 'no-verdict' });
  });
  it('a guard path named only by a finding blocks policy', () => {
    expect(at('ruling-needed:red-team-round-cap', { verdict: ev('grant', 'red-team-cap', { latest: [finding('broken', 'scripts/lib/red-team-gate.mjs')] }) }).action).toBe('guard-file-touched');
  });
  it.each([['./.github/workflows/test.yml'], ['/scripts/lib/red-team-gate.mjs'], ['scripts/../.github/workflows/x.yml'], ['scripts//lib/x.mjs'], [' a.mjs'], ['a\\b.mjs'], ['scripts/lib/red-team-gate.mjs/'], ['a\0.mjs'], ['we:./.github/workflows/test.yml'], ['we:scripts/lib/red-team-gate.mjs']])('a non-canonical path %s is unreadable, never normalised past the guard', (path) => {
    expect(at('ruling-needed:red-team-round-cap', { verdict: verdict('grant'), files: ['a.mjs', path] })).toMatchObject({ lane: 'operator', action: 'no-verdict' });
  });
  it.each([['a string', 'scripts/lib/red-team-gate.mjs'], ['null', null], ['a list with a number', ['a.mjs', 3]], ['empty', []], ['omitted', undefined]])('a PR file list that is %s blocks policy', (_n, files) => {
    expect(at('ruling-needed:red-team-round-cap', { verdict: verdict('grant'), files }).lane).toBe('operator');
  });
  it.each([[''], ['not-a-sha'], [undefined], ['abcdef0'], ['abcdef012345']])('an unreadable head %# is an operator item', (head) => {
    expect(classifyStall({ row: row('fixing'), head }).lane).toBe('operator');
  });
  it.each([[undefined], ['person-must-decide'], ['operator'], ['drain'], [{ bad: true }]])('an automatic state with the wrong actor %s is an operator item', (actor) => {
    for (const state of ['fixing', 'awaiting-review', 'system:ledger-write-miss', 'red-team-sent-back-cleared']) {
      if (actor === ACTOR[state]) continue;
      expect(at(state, { row: { actor } }).lane, state).toBe('operator');
    }
  });
  it.each([[undefined], ['fixer'], [{ bad: true }]])('a judged state with actor %s never reaches policy', (actor) => {
    expect(at('ruling-needed:red-team-round-cap', { verdict: verdict('grant'), row: { actor } })).toMatchObject({ lane: 'operator', action: 'unclassified' });
  });
  it.each([[0], ['true'], [null]])('a malformed failClosed flag %s is an operator item', (flag) => {
    expect(at('ruling-needed:red-team-round-cap', { verdict: ev('grant', 'red-team-cap', { failClosed: flag }) }).lane).toBe('operator');
  });
  it.each([['a hidden failClosed', (v) => Object.defineProperty(v.evidence, 'failClosed', { value: true })],
    ['an inherited failClosed', (v) => { v.evidence = Object.assign(Object.create({ failClosed: true }), v.evidence); }]])('%s is never dropped by the copy', (_n, mutate) => {
    const v = verdict('grant'); mutate(v);
    expect(at('ruling-needed:red-team-round-cap', { verdict: v }).lane).toBe('operator');
  });
  it.each([['send-back', hold], ['card-the-rest', hold]])('an unreadable grant count blocks a %s too', (v, trig) => {
    expect(at('ruling-needed:referral-hold', { verdict: ev(v, trig, { grantsSoFar: 'unreadable' }), card }).lane).toBe('operator');
    expect(at('ruling-needed:referral-hold', { verdict: verdict(v, trig), grantsSoFar: 'unreadable', card }).lane).toBe('operator');
  });
  it('an array-wrapped input is unreadable', () => {
    expect(classifyStall(Object.assign([], { row: row('ruling-needed:red-team-round-cap'), head: HEAD, verdict: verdict('grant'), files: ['a.mjs'] })).lane).toBe('operator');
  });
  it('settings are read once', () => {
    let n = 0; const o = { row: row('ruling-needed:red-team-round-cap'), head: HEAD, verdict: verdict('grant'), files: ['scripts/foo.mjs'] };
    Object.defineProperty(o, 'settings', { get: () => (n++ === 0 ? { policyActions: { grant: false } } : {}), enumerable: true });
    expect(classifyStall(o).lane).toBe('operator');
  });
  it('null settings fail closed for a policy row too', () => {
    expect(at('ruling-needed:red-team-round-cap', { verdict: verdict('grant'), settings: null }).lane).toBe('operator');
  });
  it('a non-boolean stale-hold setting is unreadable', () => {
    expect(at('ruling-needed:red-team-round-cap', { verdict: verdict('grant'), settings: { staleHoldAutoResume: 'true' } }).lane).toBe('operator');
  });
  it('a send-back with an unreadable cross-source count is an operator item', () => {
    expect(at('ruling-needed:red-team-round-cap', { verdict: ev('send-back', 'red-team-cap', { crossBroken: 'unreadable' }) }).lane).toBe('operator');
  });
  it('an array card or settings is unreadable', () => {
    expect(at('ruling-needed:referral-hold', { verdict: verdict('card-the-rest', hold), card: Object.assign([], card) }).lane).toBe('operator');
    expect(at('fixing', { settings: [] }).lane).toBe('operator');
  });
  it('a getter that throws inside the row is caught, not thrown', () => {
    const bad = row('fixing'); Object.defineProperty(bad, 'waitingOn', { get() { throw new Error('boom'); } });
    expect(classifyStall({ row: bad, head: HEAD }).reason).toMatch(/fail-closed: classifier error/);
  });
});

describe('policy guardrails', () => {
  it.each(['scripts/operations/pr-sweep-core.mjs', 'scripts/lib/red-team-gate.mjs', '.github/workflows/test.yml', 'scripts/lib/merge-gate-ci.mjs', 'scripts/conveyor/pr-stall-classify.mjs',
    'scripts/lib/round-judge.mjs', 'scripts/conveyor/round-extension-mark.mjs', 'scripts/operations/extend-rounds-io.mjs', 'scripts/operations/record-referral-ruling.mjs',
    'scripts/lib/red-team-pending-watchdog.mjs'])('a guard path %s blocks every policy action', (path) => {
    for (const v of ['grant', 'send-back']) {
      const r = at('ruling-needed:red-team-round-cap', { verdict: verdict(v), files: ['scripts/foo.mjs', path] });
      expect([r.lane, r.action]).toEqual(['operator', 'guard-file-touched']);
    }
    expect(at('ruling-needed:referral-hold', { verdict: ev('card-the-rest', hold, { guardFiles: [path] }), card }).action).toBe('guard-file-touched');
  });
  it('a grant stays inside the round ceiling', () => {
    const g = (spent, k) => at('at-round-limit', { verdict: { ...verdict('grant', 'review-cap'), k }, files: ['a.mjs'], grantsSoFar: spent });
    expect(g(MAX_TOTAL_ROUND_EXTENSIONS - 2, 2)).toMatchObject({ lane: 'policy', action: 'grant', k: 2 });
    expect(g(MAX_TOTAL_ROUND_EXTENSIONS - 1, 2)).toMatchObject({ lane: 'operator', action: 'past-ceiling' });
    expect(g(MAX_TOTAL_ROUND_EXTENSIONS, 1)).toMatchObject({ lane: 'operator', action: 'past-ceiling' });
  });
  it.each([[undefined], ['unreadable'], [1]])('a grant with crossBroken %s is an operator item', (x) => {
    expect(at('ruling-needed:red-team-round-cap', { verdict: ev('grant', 'red-team-cap', { crossBroken: x }) }).lane).toBe('operator');
  });
  it('a grant never answers a referral hold', () => expect(run('ruling-needed:referral-hold', 'grant').lane).toBe('operator'));
  it('card needs an EXISTING readable card', () => {
    for (const c of [null, { id: card.id, readable: false }, { id: '', readable: true }, { readable: true }, { id: '\0', readable: true }, { id: 'xabc123', readable: true }]) {
      const r = at('ruling-needed:referral-hold', { verdict: verdict('card-the-rest', hold), card: c });
      expect([r.lane, r.action]).toEqual(['operator', 'card-the-rest']);
    }
    expect(run('ruling-needed:referral-hold', 'card-the-rest')).toMatchObject({ lane: 'policy', action: 'card', card: 'we:backlog/xabc123-coverage.md' });
  });
  it('a block carries the judge\'s concrete fix list, else the open findings', () => {
    const withBody = at('ruling-needed:referral-hold', { verdict: { ...verdict('send-back', hold), body: 'a.mjs:1 - release the claim before the push\n\nb.mjs:2 - count the retry inside the budget' } });
    expect(withBody.fixList).toEqual(['a.mjs:1 - release the claim before the push', 'b.mjs:2 - count the retry inside the budget']);
    const fix = (i) => `a${i}.mjs:1 - release the claim before the push`;
    expect(at('ruling-needed:referral-hold', { verdict: { ...verdict('send-back', hold), body: Array.from({ length: 20 }, (_, i) => fix(i)).join('\n') } }).fixList).toHaveLength(20);
    expect(at('ruling-needed:referral-hold', { verdict: { ...verdict('send-back', hold), body: Array.from({ length: 21 }, (_, i) => fix(i)).join('\n') } }).lane).toBe('operator');
    expect(at('ruling-needed:referral-hold', { verdict: { ...verdict('send-back', hold), body: 'scripts/lib/red-team-gate.mjs:4 - release the claim before the push' } }).action).toBe('guard-file-touched');
    for (const body of ['a.mjs:1 - The output is incorrect in production', '\u0000', 'x', 'a.mjs:1 - short', 'a.mjs:0 - release the claim before the push', 'a.mjs:99999999 - release the claim before the push', 'no path here at all, just words', 'a.mjs:1 - release the claim before the push\nx']) {
      expect(at('ruling-needed:referral-hold', { verdict: { ...verdict('send-back', hold), body } }).lane, JSON.stringify(body)).toBe('operator');
    }
    expect(run('ruling-needed:red-team-round-cap', 'send-back').fixList).toEqual(['scripts/foo.mjs:3 - broken: the claim must be released before the push']);
    const diagnosis = ev('send-back', 'red-team-cap', { latest: [{ ...finding('broken'), summary: 'The output is incorrect in production' }] });
    expect(at('ruling-needed:red-team-round-cap', { verdict: diagnosis }).lane).toBe('operator');
  });
  it('not-real-verified is only ever a suggestion with a command', () => {
    const r = run('ruling-needed:referral-hold', 'not-real-verified');
    expect(r).toMatchObject({ lane: 'operator', action: 'suggest-not-real' });
    expect(r.command).toMatch(/record-referral-ruling/);
  });
});

describe('every policy is a setting, and settings only make it stricter', () => {
  const actionCases = {
    systemActions: {
      'await-ledger-outbox': ['system:ledger-write-miss'],
      'resume-stale-hold': ['system:stale-hold', null, { staleHoldAutoResume: true }],
      'rerun-red-team-gate': ['red-team-sent-back-cleared'],
      'ask-review-daemon': ['awaiting-review'],
      'tooling-card': ['fixing'],
      'restart-red-team': ['red-team-pending', null, {}, { redTeam: { ageMinutes: 61, status: null, ownerAlive: null, restarts: 0, minutesSinceLastRestart: null } }],
      'publish-red-team-result': ['red-team-pending', null, {}, { redTeam: { ageMinutes: 61, status: { status: 'finished', result: { status: 'ran' } }, ownerAlive: null, restarts: 0, minutesSinceLastRestart: null } }],
    },
    policyActions: {
      grant: ['ruling-needed:red-team-round-cap', 'grant'],
      block: ['ruling-needed:red-team-round-cap', 'send-back'],
      card: ['ruling-needed:referral-hold', 'card-the-rest'],
    },
  };
  it.each(Object.keys(actionCases))('%s disable fixtures cover exactly the declared actions', (group) => {
    expect(Object.keys(actionCases[group]).sort()).toEqual(Object.keys(CLASSIFY_DEFAULTS[group]).sort());
  });
  it('a state forced to the operator never reaches an automatic lane', () => {
    expect(at('fixing', { settings: { stateLanes: { fixing: 'operator' } } })).toMatchObject({ lane: 'operator', action: 'tooling-card' });
    expect(at('ruling-needed:red-team-round-cap', { verdict: verdict('grant'), settings: { stateLanes: { 'ruling-needed:red-team-round-cap': 'operator' } } }).lane).toBe('operator');
    expect(at('fixing', { settings: { stateLanes: { fixing: 'auto' } } }).lane).toBe('system');
  });
  it.each(Object.keys(actionCases).flatMap((group) => Object.keys(CLASSIFY_DEFAULTS[group]).map((action) => [group, action])))
  ('%s.%s off sends it to the operator', (group, action) => {
    const [state, v, settings = {}, extra = {}] = actionCases[group][action];
    const o = { settings, card, ...extra, ...(v ? { verdict: verdict(v, TRIGGER[state]) } : {}) };
    expect(at(state, o)).toMatchObject({ lane: group === 'systemActions' ? 'system' : 'policy', action });
    const r = at(state, { ...o, settings: { ...settings, [group]: { [action]: false } } });
    expect([r.lane, r.action]).toEqual(['operator', action]);
    expect(r.reason).toMatch(/setting/);
    expect(typeof r.command).toBe('string');
  });
  it('the grant ceiling is a setting that can only lower the shared one', () => {
    expect(at('at-round-limit', { verdict: verdict('grant', 'review-cap'), grantsSoFar: 2, settings: { grantCeiling: 2 } }).action).toBe('past-ceiling');
    expect(at('at-round-limit', { verdict: verdict('grant', 'review-cap'), settings: { grantCeiling: MAX_TOTAL_ROUND_EXTENSIONS + 1 } }).lane).toBe('operator');
  });
  it('the fix-list length is a setting', () => {
    const body = ['a.mjs:1 - release the claim before the push', 'b.mjs:1 - release the claim before the push'].join('\n');
    expect(at('ruling-needed:referral-hold', { verdict: { ...verdict('send-back', hold), body }, settings: { maxFixListLines: 1 } }).lane).toBe('operator');
  });
  it.each([[{ stateLanes: { fixing: 'system' } }], [{ systemActions: { 'tooling-card': 'yes' } }], [{ policyActions: { 'not-real': true } }],
    [{ grantCeiling: 0 }], [{ maxFixListLines: 21 }], [{ policyActions: [] }], [{ systemAction: { 'tooling-card': false } }], [{ garbage: null }],
    [new Date()], [Object.create({ systemActions: { 'tooling-card': false } })], [{ systemActions: Object.create({ 'tooling-card': false }) }], [{ stateLanes: { fixng: 'operator' } }],
    [{ systemActions: Object.defineProperty({}, 'tooling-card', { value: false, enumerable: false }) }],
    [{ stateLanes: Object.defineProperty({}, 'fixing', { get: () => 'operator', enumerable: true }) }],
[null], [JSON.parse('{"__proto__":null}')], [JSON.parse('{"stateLanes":{"__proto__":"operator"}}')]])('an unreadable setting %# fails closed', (settings) => {
    expect(at('fixing', { settings })).toMatchObject({ lane: 'operator', action: 'unclassified' });
  });
});

describe('stand-down detection (live #5768 shape)', async () => {
  const { assessPrSweep } = await import('../../operations/pr-sweep-core.mjs');
  const { buildStandDownComment } = await import('../stand-down.mjs');
  const { AUTOMATION_LOGINS } = await import('../../lib/marker-authorship.mjs');
  const bot = AUTOMATION_LOGINS[0];
  const head = 'c'.repeat(40);
  const standDown = { author: { login: bot }, createdAt: '2026-10-21T18:01:00Z', body: buildStandDownComment({ reason: 'gate-red', detail: 'verify red' }) };
  const pr = (o = {}) => ({ repo: REPO, number: 5768, title: 'x', headRefOid: head, headCommittedAt: '2026-10-21T17:30:00Z', updatedAt: '2026-10-21T21:30:00Z',
    isDraft: false, labels: [{ name: 'review:changes' }], labelEvents: [], statusCheckRollup: [], comments: [standDown], ...o });
  const sweep = (p, o = {}) => assessPrSweep({ now: Date.parse('2026-10-21T22:05:00Z'), prs: [p], liveJobs: [], drainSkips: [], standDownLapse: 'on', ...o }).prs[0];
  it('a fixer that stood down on the live head is system:fix-stood-down, stalled, never "fixing"', () => {
    const row = sweep(pr());
    expect(row).toMatchObject({ waitingOn: 'system:fix-stood-down', actor: 'system', stalled: true });
    expect(row.why).toMatch(/reason=gate-red/);
    const c = classifyStall({ row, head, files: ['a.mjs'] });
    expect(c).toMatchObject({ lane: 'system', action: 'tooling-card', smell: 'stood-down-prs' });
    expect(c.reason).toMatch(/gate-red/);
  });
  it('the settings route it to the operator digest instead', () => {
    const c = classifyStall({ row: sweep(pr()), head, settings: { stateLanes: { 'system:fix-stood-down': 'operator' } } });
    expect(c).toMatchObject({ lane: 'operator', action: 'tooling-card' }); expect(typeof c.command).toBe('string');
  });
  it('a stand-down right now is stalled at once (terminal), not after the threshold', () => {
    expect(sweep(pr(), { now: Date.parse('2026-10-21T18:02:00Z') }).stalled).toBe(true);
  });
  it('a later fix claim, a live job, or a push (with the lapse setting on) means it is moving again', () => {
    const claim = { author: { login: bot }, createdAt: '2026-10-21T19:00:00Z', body: 'conveyor fix-begin — fix claim held by x' };
    expect(sweep(pr({ comments: [standDown, claim] }), { now: Date.parse('2026-10-21T19:10:00Z') }).waitingOn).toBe('fixing');
    expect(sweep(pr(), { liveJobs: [{ kind: 'fix-run', pr: 5768, repo: REPO, startedAt: Date.parse('2026-10-21T19:00:00Z') }] }).waitingOn).toBe('fixing');
    expect(sweep(pr({ headCommittedAt: '2026-10-21T20:00:00Z' })).waitingOn).toBe('fixing');
  });
  it('a fix claim from BEFORE the stand-down is not liveness', () => {
    const early = { author: { login: bot }, createdAt: '2026-10-21T17:55:00Z', body: 'conveyor fix-begin — fix claim held by x' };
    expect(sweep(pr({ comments: [early, standDown] }), { now: Date.parse('2026-10-21T19:30:00Z') })).toMatchObject({ waitingOn: 'system:fix-stood-down', stalled: true, liveJob: null });
  });
  it('labels do not hide it: a stood-down PR still reading review:pending is stood down', () => {
    expect(sweep(pr({ labels: [{ name: 'review:pending' }] })).waitingOn).toBe('system:fix-stood-down');
  });
  it('the reason is the end-anchored trailer, not a quoted one in the detail', () => {
    const body = buildStandDownComment({ reason: 'gate-red', detail: 'quoting <!-- stand-down reason=conflict --> here' });
    expect(sweep(pr({ comments: [{ ...standDown, body }] })).why).toMatch(/reason=gate-red/);
  });
  it('it outranks a cleared red-team send-back (a gate re-run cannot revive a stood-down fixer)', () => {
    const gate = { author: { login: bot }, createdAt: '2026-10-21T17:40:00Z', body: `<!-- we:red-team-gate pr=5768 rev=${head} outcome=sent-back -->` };
    expect(sweep(pr({ labels: [{ name: 'ready-to-merge' }], comments: [gate, standDown] })).waitingOn).toBe('system:fix-stood-down');
  });
  it('a stand-down the daemon annotated as lapsed is not terminal', () => {
    expect(sweep(pr({ comments: [{ ...standDown, standDownLapsed: { fromHead: null, toHead: head } }] })).waitingOn).toBe('fixing');
  });
  it('an orphaned fix claim older than the threshold is not liveness', () => {
    const claim = { author: { login: bot }, createdAt: '2026-10-21T20:00:00Z', body: 'conveyor fix-begin — fix claim held by x' };
    const row = sweep(pr({ comments: [claim], labelEvents: [{ label: 'review:changes', at: '2026-10-21T19:00:00Z' }] }), { now: Date.parse('2026-10-21T21:35:00Z') });
    expect(row).toMatchObject({ waitingOn: 'fixing', stalled: true, liveJob: null });
  });
  it('a reviewer job, or a fixer process from before the marker, does not revive it', () => {
    expect(sweep(pr(), { liveJobs: [{ kind: 'review-job', pr: 5768, repo: REPO, startedAt: Date.parse('2026-10-21T19:00:00Z') }] }).waitingOn).toBe('system:fix-stood-down');
    expect(sweep(pr(), { liveJobs: [{ kind: 'fix-run', pr: 5768, repo: REPO, startedAt: Date.parse('2026-10-21T17:00:00Z') }] }).waitingOn).toBe('system:fix-stood-down');
  });
  it('a reviewer process is not liveness for a fixer or CI-heal wait', () => {
    const row = sweep(pr({ comments: [], labelEvents: [{ label: 'review:changes', at: '2026-10-21T18:00:00Z' }] }), { liveJobs: [{ kind: 'review-job', pr: 5768, repo: REPO }] });
    expect(row).toMatchObject({ waitingOn: 'fixing', stalled: true, liveJob: null });
  });
  it('the owed human review keeps its operator priority over a stand-down', () => {
    expect(sweep(pr({ labels: [{ name: 'review:human' }, { name: 'advisory:accepted' }] })).waitingOn).toBe('human-review');
  });
  it('a repair state outranks the human-review exemption', () => {
    expect(sweep(pr({ labels: [{ name: 'review:human' }, { name: 'advisory:accepted' }, { name: 'review:changes' }] })).waitingOn).toBe('system:fix-stood-down');
  });
  it('the human-review exemption does not hide a stand-down behind a CI-failure wait', () => {
    const p = pr({ labels: [{ name: 'review:human' }, { name: 'advisory:accepted' }, { name: 'ci:failed' }] });
    expect(sweep(p).waitingOn).toBe('system:fix-stood-down');
  });
  it('an undated trusted stand-down still counts', () => {
    expect(sweep(pr({ comments: [{ ...standDown, createdAt: undefined }] }), { liveJobs: [{ kind: 'fix-run', pr: 5768, repo: REPO, startedAt: 1 }] })).toMatchObject({ waitingOn: 'system:fix-stood-down', stalled: true });
  });
  it.each([['> conveyor fix-begin — fix claim held by x'], ['>🔒 conveyor fix-begin — fix claim held']])('a markdown quote %j is not a claim', (body) => {
    expect(sweep(pr({ comments: [standDown, { author: { login: bot }, createdAt: '2026-10-21T19:00:00Z', body }] })).waitingOn).toBe('system:fix-stood-down');
  });
  it('a later comment that only QUOTES a claim is not renewed work', () => {
    const quote = { author: { login: bot }, createdAt: '2026-10-21T19:00:00Z', body: '> 🔒 conveyor fix-begin — fix claim held by x\nthat was earlier' };
    expect(sweep(pr({ comments: [standDown, quote] })).waitingOn).toBe('system:fix-stood-down');
  });
  it('a newer push advances a draft wait dated by an old claim', () => {
    const claim = { author: { login: bot }, createdAt: '2026-10-21T17:00:00Z', body: '🔒 conveyor fix-begin — fix claim held by x' };
    expect(sweep(pr({ isDraft: true, labels: [], comments: [claim], headCommittedAt: '2026-10-21T22:04:00Z' })).stalled).toBe(false);
  });
  it('an expired draft claim still dates the wait', () => {
    const claim = { author: { login: bot }, createdAt: '2026-10-21T17:00:00Z', body: 'conveyor fix-begin — fix claim held by x' };
    const outsider = { author: { login: 'x' }, createdAt: '2026-10-21T22:04:00Z', body: 'hi' };
    expect(sweep(pr({ isDraft: true, labels: [], updatedAt: '2026-10-21T22:04:00Z', comments: [claim, outsider] }))).toMatchObject({ waitingOn: 'draft', stalled: true });
  });
  it('a CI failure is aged from the failed check, not from a fresh comment', () => {
    const p = pr({ comments: [{ author: { login: 'x' }, createdAt: '2026-10-21T22:04:00Z', body: 'hi' }], labels: [], updatedAt: '2026-10-21T22:04:00Z',
      statusCheckRollup: [{ name: 'test', status: 'COMPLETED', conclusion: 'FAILURE', completedAt: '2026-10-21T18:00:00Z' }] });
    expect(sweep(p)).toMatchObject({ waitingOn: 'ci-failed', stalled: true });
  });
  it('the human-review exemption does not hide a stand-down behind a cleared send-back', () => {
    const gate = { author: { login: bot }, createdAt: '2026-10-21T17:40:00Z', body: `<!-- we:red-team-gate pr=5768 rev=${head} outcome=sent-back -->` };
    expect(sweep(pr({ labels: [{ name: 'review:human' }, { name: 'advisory:accepted' }], comments: [gate, standDown] })).waitingOn).toBe('system:fix-stood-down');
  });
  it('an expired claim does not outweigh a fresh push on a fixer wait', () => {
    const claim = { author: { login: bot }, createdAt: '2026-10-21T17:00:00Z', body: '🔒 conveyor fix-begin — fix claim held by x' };
    expect(sweep(pr({ comments: [claim], headCommittedAt: '2026-10-21T22:04:00Z' })).stalled).toBe(false);
  });
  it('a legacy failed status context is aged from its createdAt', () => {
    const p = pr({ comments: [], labels: [], updatedAt: '2026-10-21T22:04:00Z', statusCheckRollup: [{ context: 'ci/legacy', state: 'FAILURE', createdAt: '2026-10-21T17:00:00Z' }] });
    expect(sweep(p)).toMatchObject({ waitingOn: 'ci-failed', stalled: true });
  });
  it('an untrusted author cannot fake a stand-down', () => {
    expect(sweep(pr({ comments: [{ ...standDown, author: { login: 'someone-else' } }] })).waitingOn).toBe('fixing');
  });
  it('a fixer wait with no live job past the threshold is stalled to the system, not moving', () => {
    const row = sweep(pr({ comments: [], labelEvents: [{ label: 'review:changes', at: '2026-10-21T18:00:00Z' }] }));
    expect(row).toMatchObject({ waitingOn: 'fixing', stalled: true });
    expect(classifyStall({ row, head }).lane).toBe('system');
  });
});


describe('pending red-team watchdog evidence', () => {
  const pending = (patch = {}) => ({ ageMinutes: 61, status: null, ownerAlive: null,
    restarts: 0, minutesSinceLastRestart: null, ...patch });
  const states = ['red-team-pending', 'drain-skip:red-team-pending'];
  it.each(states)('%s restarts an old head with no live run or result', state => {
    expect(at(state, { redTeam: pending() })).toMatchObject({ lane: 'system', action: 'restart-red-team',
      key: `${REPO}#77@${HEAD.toLowerCase()}:${state}:restart-1` });
  });
  it.each([0, 1, 2])('configured cap %s controls restart exhaustion, overriding evidence policy', cap => {
    for (const state of states) for (const restarts of [0, 1, 2]) {
      const item = at(state, { settings: { maxRedTeamRestartsPerHead: cap },
        redTeam: pending({ restarts, minutesSinceLastRestart: 60, maxRestarts: 100 }) });
      expect(item).not.toHaveProperty('headCap');
      expect(item).toMatchObject(restarts < cap
        ? { lane: 'system', action: 'restart-red-team', key: expect.stringMatching(new RegExp(`restart-${restarts + 1}$`)) }
        : { lane: 'operator', action: 'red-team-restart-exhausted', command: expect.any(String), reason: expect.stringContaining('operator') });
    }
  });
  it('zero restart cap still permits publication with no item-level cap', () => {
    const item = at('red-team-pending', { settings: { maxRedTeamRestartsPerHead: 0 },
      redTeam: pending({ status: { status: 'finished', result: { status: 'ran' } } }) });
    expect(item).toMatchObject({ lane: 'system', action: 'publish-red-team-result' });
    expect(item).not.toHaveProperty('headCap');
  });
  it.each([-1, 3, 0.5, NaN, Infinity, '1', null, {}, []])('invalid classifier restart policy %j fails closed to the operator', cap => {
    expect(at('red-team-pending', { settings: { maxRedTeamRestartsPerHead: cap }, redTeam: pending() }))
      .toMatchObject({ lane: 'operator', action: 'unclassified', command: null,
        reason: expect.stringMatching(/fail-closed: classifier error.*maxRedTeamRestartsPerHead/) });
  });
  it.each(states)('%s retains the daemon fallback when evidence is omitted', state => {
    expect(at(state)).toMatchObject({ lane: 'system', action: 'ask-review-daemon' });
  });
  it.each(states)('%s never acts while a live job is attached', state => {
    for (const status of [null, { status: 'finished', result: { status: 'ran' } }]) {
      expect(at(state, { row: { liveJob: 'review-job' }, redTeam: pending({ status }) })).toBeNull();
    }
  });
  it.each(states)('%s always emits watchdog escalations even with a live job', state => {
    const attached = { row: { liveJob: 'review-job' } };
    expect(at(state, { ...attached, redTeam: pending({ ageMinutes: 181, restarts: 2, minutesSinceLastRestart: 60 }) }))
      .toMatchObject({ lane: 'operator', action: 'red-team-restart-exhausted' });
    for (const startedAt of [undefined, 'unreadable', new Date(1).toISOString(), new Date(-120 * 60_000).toISOString()]) {
      expect(at(state, { ...attached, redTeam: pending({ now: 0, ageMinutes: 120, status: { status: 'running', startedAt } }) }))
        .toMatchObject({ lane: 'operator', action: 'red-team-owner-unknown' });
    }
    expect(at(state, { ...attached, redTeam: pending({ ageMinutes: 119, status: { status: 'running' } }) })).toBeNull();
  });
  it.each(states)('%s publishes a finished head result while the pending label remains', state => {
    const item = at(state, { redTeam: pending({ restarts: 2, minutesSinceLastRestart: 0,
      status: { status: 'finished', result: { status: 'ran' } } }) });
    expect(item).toMatchObject({ lane: 'system', action: 'publish-red-team-result' });
    expect(item.action).not.toBe('restart-red-team');
  });
  it.each(states)('%s waits on young, alive, unknown-young, unreadable, or recently restarted evidence', state => {
    for (const patch of [
      { ageMinutes: 59 }, { ageMinutes: NaN }, { status: { unreadable: true } },
      { ageMinutes: 300, status: { status: 'running' }, ownerAlive: true },
      { ageMinutes: 119, status: { status: 'queued' }, ownerAlive: null },
      { restarts: 1, minutesSinceLastRestart: 59 },
    ]) expect(at(state, { redTeam: pending(patch) })).toBeNull();
  });
  it.each(states)('%s gives the spaced second restart a distinct key under the configured restart budget', state => {
    expect(at(state, { redTeam: pending({ restarts: 1, minutesSinceLastRestart: 60 }) }))
      .toMatchObject({ lane: 'system', action: 'restart-red-team',
        key: `${REPO}#77@${HEAD.toLowerCase()}:${state}:restart-2` });
  });
  it.each(states)('%s escalates the two-restart ceiling with restart and age evidence', state => {
    const item = at(state, { redTeam: pending({ ageMinutes: 181, restarts: 2, minutesSinceLastRestart: 60 }) });
    expect(item).toMatchObject({ lane: 'operator', action: 'red-team-restart-exhausted', command: expect.any(String) });
    expect(item.reason).toMatch(/restart/i);
    expect(item.reason).toMatch(/2/);
    expect(item.reason).toMatch(/181/);
  });
  it.each(['restart-red-team', 'publish-red-team-result'])('%s defaults on and switching it off routes to the operator', action => {
    expect(CLASSIFY_DEFAULTS.systemActions[action]).toBe(true);
    const redTeam = pending(action === 'publish-red-team-result' ? { status: { status: 'finished', result: { status: 'ran' } } } : {});
    const item = at('red-team-pending', { redTeam, settings: { systemActions: { [action]: false } } });
    expect(item).toMatchObject({ lane: 'operator', action, command: expect.any(String) });
    expect(item.reason).toContain(`systemActions.${action}`);
  });
  it('watchdog outcomes never classify as clear or accept actions', () => {
    for (const state of states) for (const patch of [{}, { restarts: 2 },
      { status: { status: 'finished', result: { status: 'ran' } } }, { status: { unreadable: true } }]) {
      const item = at(state, { redTeam: pending(patch) });
      if (item) expect(['restart-red-team', 'publish-red-team-result', 'red-team-restart-exhausted']).toContain(item.action);
    }
  });
  it.each(states)('%s restarts a dead owner without waiting 120 minutes', state => {
    expect(at(state, { redTeam: pending({ status: { status: 'running' }, ownerAlive: false }) }))
      .toMatchObject({ lane: 'system', action: 'restart-red-team' });
  });
  it.each(states)('%s routes unknown ownership to needs-you exactly at the stale deadline', state => {
    expect(at(state, { redTeam: pending({ now: 0, ageMinutes: 1000, status: { status: 'running', startedAt: new Date(-120 * 60_000).toISOString() } }) }))
      .toMatchObject({ lane: 'operator', action: 'red-team-owner-unknown', command: expect.any(String),
        reason: expect.stringMatching(/run age.*120.*ownership could not be proven.*needs-you/) });
  });
  it.each(states)('%s does not publish a finished status with only a legacy result string', state => {
    expect(at(state, { redTeam: pending({ status: { status: 'finished', result: 'ran' } }) }))
      .toMatchObject({ lane: 'system', action: 'restart-red-team' });
  });
  it.each(['awaiting-review', 'human-review-pending-advisory'])('%s keeps ordinary review routing even with red-team evidence', state => {
    expect(at(state, { redTeam: pending() })).toMatchObject({ lane: 'system', action: 'ask-review-daemon' });
  });
});

describe('trigger mismatch is named', () => {
  it('names the trigger and state instead of "not an object"', () => {
    const r = at('at-round-limit', { verdict: null, triggerMismatch: 'referral-hold vs at-round-limit' });
    expect(r).toMatchObject({ lane: 'operator', action: 'no-verdict' });
    expect(r.reason).toContain('trigger-mismatch: referral-hold vs at-round-limit');
    expect(r.reason).not.toContain('not an object');
  });
  it('without a mismatch the old message stays', () => {
    expect(at('at-round-limit', { verdict: null }).reason).toContain('not an object');
  });
});

describe('stall classify waits for published findings', () => {
  const RT = 'ruling-needed:red-team-round-cap';
  const empty = (age) => at(RT, { verdict: ev('send-back', 'red-team-cap', { latest: [] }), row: { ageMinutes: age } });
  it('a confirm whose findings are not yet readable is pending (no action), not ruling-needed', () => {
    expect(empty(2)).toBeNull();
  });
  it('a marked but malformed finding still goes to the operator', () => {
    const r = at(RT, { verdict: ev('send-back', 'red-team-cap', { latest: [{ cls: 'broken' }] }), row: { ageMinutes: 2 } });
    expect(r).toMatchObject({ lane: 'operator' });
  });
  it('findings pending past the bound escalate as findings-stuck', () => {
    expect(empty(CLASSIFY_DEFAULTS.findingsPendingMinutes + 1)).toMatchObject({ lane: 'operator', action: 'findings-stuck' });
  });
  it('a break open in another source, an approximate age, or a stateLanes=operator setting is never pending', () => {
    expect(at(RT, { verdict: ev('send-back', 'red-team-cap', { latest: [], crossBroken: 1 }), row: { ageMinutes: 2 } })).toMatchObject({ lane: 'operator' });
    expect(at(RT, { verdict: ev('send-back', 'red-team-cap', { latest: [] }), row: { ageMinutes: 2, approxSince: true } })).toMatchObject({ lane: 'operator' });
    expect(at(RT, { verdict: ev('send-back', 'red-team-cap', { latest: [] }), row: { ageMinutes: 2 }, settings: { stateLanes: { [RT]: 'operator' } } })).toMatchObject({ lane: 'operator' });
  });
  it('findingsPendingMinutes is an env-overridable sweep setting', async () => {
    // A fresh process: the settings/classify import cycle only resolves in the production load order.
    const { execFileSync } = await import('node:child_process');
    const url = `file://${join(process.cwd(), 'scripts/conveyor/pr-stall-settings.mjs')}`;
    const out = execFileSync(process.execPath, ['--input-type=module', '-e',
      `const m = await import(${JSON.stringify(url)}); const r = m.resolveStallSweepSettings({ env: { WE_PR_STALL_SWEEP_FINDINGS_PENDING_MINUTES: '5' }, log: () => {} }); console.log(JSON.stringify([r.errors, r.value.findingsPendingMinutes]));`], { encoding: 'utf8' });
    expect(JSON.parse(out.trim().split('\n').pop())).toEqual([[], 5]);
  });
  it('an unknown pending age fails closed', () => {
    expect(empty(undefined)).toMatchObject({ lane: 'operator' });
  });
});

describe('drain waits for a conflict or pending checks have a known owner', () => {
  it('a conflicting PR belongs to the fixer and gets a tooling card with no live job', () => {
    expect(at('drain-skip:conflicting', { row: { actor: 'fixer' } })).toMatchObject({ lane: 'system', action: 'tooling-card', smell: 'fixer-stuck' });
    expect(at('drain-skip:conflicting', { row: { actor: 'fixer', liveJob: 'fix' } })).toBeNull();
    expect(at('drain-skip:conflicting', { row: { actor: 'operator' } }).reason).toContain('does not fit');
  });
  it('pending checks belong to CI; only a stalled wait escalates', () => {
    expect(at('drain-skip:checks-pending', { row: { actor: 'ci' } })).toMatchObject({ lane: 'system', action: 'tooling-card', smell: 'ci-job-hung' });
    expect(at('drain-skip:checks-pending', { row: { actor: 'ci', stalled: false } })).toBeNull();
    expect(at('drain-skip:checks-pending', { row: { actor: 'ci', liveJob: 'ci' } })).toBeNull();
  });
  it('every kind the drain can emit is mapped or fails closed visibly', () => {
    for (const [s, actor] of [['drain-skip:conflicting', 'fixer'], ['drain-skip:checks-pending', 'ci']]) {
      expect(at(s, { row: { actor } }), s).toMatchObject({ lane: 'system', action: 'tooling-card' });
    }
    expect(at('drain-skip:future-kind', { row: { actor: 'drain' } }).reason).toContain('unknown waiting state');
  });
});


it('recovery outcome selects fixer or operator ownership', () => {
  for (const status of ['published', 'declined', 'partial', 'timeout', undefined, 'invalid']) {
    const recoveryOutcome = status && { version: 1, head: HEAD.toLowerCase(), status };
    const result = at('drain-skip:mq-same-head-failed', { row: { actor: status === 'published' ? 'fixer' : 'operator', recoveryOutcome } });
    expect(result.lane).toBe(status === 'published' ? 'system' : 'operator');
    expect(result.action).toBe(status === 'published' ? 'tooling-card' : 'mq-failure-inspection');
  }
});
