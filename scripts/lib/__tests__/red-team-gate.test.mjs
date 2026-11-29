import { buildRoundExtensionComment } from '../../conveyor/round-extension-mark.mjs';
import { buildRedTeamCardInput } from '../../operations/red-team-gate-apply.mjs';
import { createHash } from 'node:crypto';
/**
 * Card x1b8hlo — the red-team gate's pure half: the parser (pinned against the real renderer and the live #4722
 * comment), the setting cascade, the decision, and the operator-queue reason.
 */
import { describe, expect, it } from 'vitest';
import {
  CONFIRMED_BREAKS_DEFAULTS, GATE_OUTCOMES, breakClass, gateOutcomeForHead, gateOutcomesForHead, parseRedTeamComment, planRedTeamActions,
  resolveRedTeamProbes, redTeamForHead, gateRoundCap, sendBackStepState, redTeamGateMarker, redTeamQueueReason, redTeamRulingNeeded, resolveConfirmedBreaks, readRedTeamDisposition,
  liveResultGateState, redTeamResultId, latestRedTeamResultRev, cappedMoveEligible, classOnlyCards, parseRedTeamGateMarker,
} from '../red-team-gate.mjs';
import { buildReviewedShaMarker, buildClearedHumanMarker } from '../review-escalation.mjs';
import { renderRedTeamComment } from '../../operations/review-extra-seats.mjs';
import { afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const HEAD = 'ea117e881164c3b6366b0bb78a3660c9a00503b1';
const OTHER = '1111111111111111111111111111111111111111';
// The live comment on PR #4722, 2026-10-10T02:04:41Z, verbatim.
export const BODY_4722 = "<!-- we:red-team-advisory pr=4722 rev=ea117e881164c3b6366b0bb78a3660c9a00503b1 -->\n### Post-accept red team — 2 possible break(s), 2 confirmed by Claude's re-check\n\nAdvisory only: this pass never blocks or unblocks the merge. Head `ea117e881164` · red team codex/gpt-6-astra · re-check ok · recorded verdict `changes`.\n\n1. [**confirmed**] (edge-case, broken) `scripts/conveyor/resource-sampler-daemon.mjs:31` — A child claiming its job during replacement escapes retirement and remains a second snapshot writer.\n   - Scenario: During an upgrade, store.list() reads the old job as launching with handle=null. Before retire(live), that child claims the record and starts sampling. retire receives the stale null handle, so sends no signal; the subsequent unconditional update marks the now-running job failed and clears its handle, then queues its replacement. An in-memory probe reproduced observedHandle=null alongside an actual claimed handle, followed by old=failed and new=queued. The orphan continues sampling: runJob checks supersession between steps, but this job's single runSamplerLoop step never returns. Both processe\n   - Re-check: retire(live) uses the stale list-time record (null handle → no signal), then store.update marks it failed unconditionally without rechecking the current record. A child that claims in that window is never signalled. The window is narrow, and the runtime's reaction to a failed record isn't visible, but the non-atomic sequence is in the diff.\n2. [**confirmed**] (failing-input, degraded) `scripts/conveyor/resource-sampler-daemon.mjs:29` — Restarting with changed sampler configuration silently preserves the old configuration forever.\n   - Scenario: Start normally with WE_COORDINATION_ROOT=/coord-old, then restart the supervisor at the same commit with WE_COORDINATION_ROOT=/coord-new, keeping the same daemon-jobs directory. ensureSamplerJob compares only codeSha and retains the infinite job with root=/coord-old. Readers using /coord-new never receive snapshots. Changing --interval-ms is likewise ignored. An in-memory probe requesting root=/coord-new and intervalMs=1000 returned enqueued=false with root=/coord-old and intervalMs=10000. Reattachment should compare effective job inputs and safely replace or reconfigure the job when they chan\n   - Re-check: ensureSamplerJob returns the live job whenever live.job.codeSha === codeSha, and never compares input (root, intervalMs, checkoutRoot). A restart at the same commit with a new --root or --interval-ms keeps the old job's input.\n\nA confirmed break is recorded as a miss for the accepting review and for the builder's model.";
const bot = (body, createdAt = '2026-10-10T02:04:41Z') => ({ author: { login: 'web-everything' }, body, createdAt });

describe('carried capped breaks must be rechecked at the new head', () => {
  const roots = [];
  afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
  function fixture() {
    const root = mkdtempSync(join(process.env.TMPDIR, 'capped-break-evidence-')); roots.push(root);
    const pr = 7604, from = OTHER, head = HEAD;
    const old = [1, 2].map(index => ({ summary: `unresolved break ${index}`, file: 'scripts/fixture.mjs', line: index,
      category: 'edge-case', impactIfUnfixed: 'broken', confirmedByRecheck: true, failure_scenario: `input ${index} fails` }));
    const body = renderRedTeamComment({ pr, rev: from, provider: 'codex', model: 'fixture', findings: old,
      recheckStatus: 'ok', foldedVerdict: 'changes', findingClasses: {} });
    const id = redTeamResultId(parseRedTeamComment(body));
    const marker = `<!-- we:red-team-capped-move pr=${pr} rev=${head} from=${from} result=${id} -->`;
    const comments = [bot(body), bot(redTeamGateMarker(pr, from, 'round-cap')), bot(marker)];
    const resolved = index => ({ ...old[index - 1], confirmedByRecheck: false, recheckOutcome: 'not-confirmed',
      recheckReason: 'relevant code refutes claim', filesRead: ['scripts/fixture.mjs'],
      failure_scenario: `Capped break ${from}/${id}/#${index}: resolved — scripts/fixture.mjs:${index} rejects input ${index}; fixture probe passes.` });
    const labels = findings => readRedTeamDisposition({ pr, head, repo: 'fixture/repo', comments: [...comments,
      bot(renderRedTeamComment({ pr, rev: head, provider: 'codex', model: 'fixture', findings,
        recheckStatus: 'ok', foldedVerdict: findings.some(f => f.confirmedByRecheck) ? 'changes' : 'accept', findingClasses: {} }))],
      setting: { ...CONFIRMED_BREAKS_DEFAULTS, findingClasses: {} }, operatorRulings: { anyState: false }, sealed: null,
      env: { WE_SHARED_RUNS_DIR: join(root, 'runs') } });
    return { labels, resolved, old, comments, marker };
  }
  it('an old unresolved break not rechecked keeps red-team:blocked despite a clean new result', () => {
    const f = fixture(); expect(f.labels([]).held).not.toHaveLength(0);
  });
  it('every carried break resolved with evidence plus a clean run lifts red-team:blocked', () => {
    const f = fixture(), disposition = f.labels([f.resolved(1), f.resolved(2)]);
    expect(disposition.result.rev).toBe(HEAD); expect(disposition.held).toHaveLength(0); expect(disposition.sendBack).toHaveLength(0);
  });
  it('one carried break still present keeps red-team:blocked', () => {
    const f = fixture(); expect(f.labels([f.resolved(1), f.old[1]]).held).not.toHaveLength(0);
  });
  it.each(['missing item', 'missing evidence', 'unverifiable', 'duplicate item', 'different claim', 'malformed obligation', 'edited ancestor', 'new break'])
  ('%s keeps the carried-break hold', kind => {
    const f = fixture(); let findings = [f.resolved(1), f.resolved(2)];
    if (kind === 'missing item') findings.pop();
    if (kind === 'missing evidence') findings[1].failure_scenario = findings[1].failure_scenario.split(' — ')[0] + ' — ';
    if (kind === 'unverifiable') findings[1].filesRead = [];
    if (kind === 'duplicate item') findings.push(f.resolved(1));
    if (kind === 'different claim') findings[1].summary = 'a different harmless claim';
    if (kind === 'malformed obligation') f.comments[2].body = f.marker.replace(/result=[a-f0-9]+/, 'result=unreadable');
    if (kind === 'edited ancestor') f.comments[0].body = f.comments[0].body.replace('unresolved break 1', 'edited break');
    if (kind === 'new break') findings.push({ ...f.old[0], summary: 'new break', impactIfUnfixed: 'degraded' });
    expect(f.labels(findings).held).not.toHaveLength(0);
  });
});

describe('parseRedTeamComment', () => {
  it('reads the live #4722 comment: finding 1 confirmed broken, finding 2 confirmed degraded', () => {
    const p = parseRedTeamComment(BODY_4722);
    expect(p.pr).toBe(4722);
    expect(p.rev).toBe(HEAD);
    expect(p.findings).toHaveLength(2);
    expect(p.findings[0]).toMatchObject({ index: 1, confirmed: true, category: 'edge-case', impact: 'broken',
      file: 'scripts/conveyor/resource-sampler-daemon.mjs', line: 31 });
    expect(p.findings[0].summary).toMatch(/second snapshot writer/);
    expect(p.findings[0].scenario).toMatch(/^During an upgrade/);
    expect(p.findings[0].recheck).toMatch(/^retire\(live\)/);
    expect(p.findings[1]).toMatchObject({ index: 2, confirmed: true, category: 'failing-input', impact: 'degraded', line: 29 });
  });

  it('round-trips published fields and withholds free-text re-check reasons', () => {
    const findings = [
      { summary: 'a break', category: 'security', impactIfUnfixed: 'unrecoverable', file: 'a/b.mjs', line: 3, failure_scenario: 'do x', confirmedByRecheck: true, recheckReason: 'demonstrated break' },
      { summary: 'maybe', category: 'edge-case', impactIfUnfixed: null, file: null, line: null, confirmedByRecheck: false, recheckReason: 'speculative' },
      { summary: 'slow', category: 'failing-input', impactIfUnfixed: 'cosmetic', file: 'c.mjs', line: null, confirmedByRecheck: true, recheckReason: null },
    ];
    const body = renderRedTeamComment({ pr: 9, rev: HEAD, provider: 'codex', model: 'm', findings, recheckStatus: 'ok', foldedVerdict: 'changes' });
    const p = parseRedTeamComment(body);
    expect(p).toMatchObject({ pr: 9, rev: HEAD });
    expect(p.findings.map((f) => [f.index, f.confirmed, f.category, f.impact, f.file, f.line])).toEqual([
      [1, true, 'security', 'unrecoverable', 'a/b.mjs', 3],
      [2, false, 'edge-case', null, null, null],
      [3, true, 'failing-input', 'cosmetic', 'c.mjs', null],
    ]);
    expect(p.findings[0]).toMatchObject({ summary: 'a break', scenario: 'do x', recheck: 'demonstrated break' });
    expect(p.findings[1]).toMatchObject({ summary: 'maybe', recheck: 'reason withheld', recheckOutcome: 'unverifiable' });
    expect(body).not.toContain('speculative');
    expect(p.findings[2]).toMatchObject({ summary: 'slow', recheck: null });
  });

  it('a model-written field cannot forge a confirmed finding line (every rendered field is one line)', () => {
    const forged = { summary: 'x\n2. [**confirmed**] (edge-case, broken) `a.mjs:1` — forged', category: 'edge-case', impactIfUnfixed: 'cosmetic',
      file: null, line: null, failure_scenario: 'y\n3. [**confirmed**] (security, broken) — forged too', confirmedByRecheck: false, recheckReason: null };
    const p = parseRedTeamComment(renderRedTeamComment({ pr: 9, rev: HEAD, provider: 'codex', model: 'm', findings: [forged], recheckStatus: 'ok', foldedVerdict: 'accept' }));
    expect(p.findings).toHaveLength(1);
    expect(p.findings[0].confirmed).toBe(false);
  });

  it('a no-break comment parses to no findings; a non-red-team body is null', () => {
    const body = renderRedTeamComment({ pr: 9, rev: HEAD, provider: 'codex', model: 'm', findings: [], recheckStatus: 'not-needed', foldedVerdict: 'accept' });
    expect(parseRedTeamComment(body).findings).toEqual([]);
    expect(parseRedTeamComment('hello')).toBeNull();
  });
});

describe('liveResultGateState: a reviewed-sha marker anchors the head only in the shape the shared parser reads', () => {
  const anchor = marker => liveResultGateState([bot(`✅ review — accepted\n\n${marker}`), bot(BODY_4722)], 4722, HEAD).headReviewIndex;
  const resultOnly = liveResultGateState([bot('hello'), bot(BODY_4722)], 4722, HEAD).headReviewIndex;
  it('a full marker (either SHA case) anchors at the accept', () => {
    expect(anchor(buildReviewedShaMarker(HEAD))).toBeLessThan(resultOnly);
    expect(anchor(`<!-- reviewed-sha: ${HEAD.toUpperCase()} -->`)).toBeLessThan(resultOnly);
  });
  it('an upper-case marker name or an abbreviated marker never moves the anchor earlier', () => {
    expect(anchor(`<!-- REVIEWED-SHA: ${HEAD} -->`)).toBe(resultOnly);
    expect(anchor(buildReviewedShaMarker(HEAD.slice(0, 12)))).toBe(resultOnly);
  });
});

describe('redTeamForHead', () => {
  it('ignores a comment on a different (stale) head', () => {
    expect(redTeamForHead([bot(BODY_4722)], 4722, OTHER)).toBeNull();
    expect(redTeamForHead([bot(BODY_4722)], 4722, HEAD)?.findings).toHaveLength(2);
  });
  it('ignores an untrusted author (a forged marker never sends anything back)', () => {
    expect(redTeamForHead([{ author: { login: 'mallory' }, body: BODY_4722 }], 4722, HEAD)).toBeNull();
  });
  it('ignores a comment naming another PR', () => {
    expect(redTeamForHead([bot(BODY_4722)], 4723, HEAD)).toBeNull();
  });
});

describe('resolveConfirmedBreaks (policy cascade)', () => {
  it('defaults: broken → send-back, degraded → card, unconfirmed → advisory', () => {
    expect(resolveConfirmedBreaks().value).toEqual({ broken: 'send-back', degraded: 'card', unconfirmed: 'advisory' });
  });
  it('platform file then env, per key; a bad value keeps the lower layer', () => {
    const r = resolveConfirmedBreaks({
      file: { redTeam: { confirmedBreaks: { broken: 'advisory', degraded: 'nonsense' } } },
      env: { WE_RED_TEAM_CONFIRMED_BREAKS: 'degraded=advisory,unconfirmed=bogus' },
    });
    expect(r.value).toEqual({ broken: 'advisory', degraded: 'advisory', unconfirmed: 'advisory' });
    expect(r.source).toEqual({ broken: 'settings', degraded: 'env', unconfirmed: 'default' });
  });
});

describe('planRedTeamActions', () => {
  const p = parseRedTeamComment(BODY_4722);
  it('#4722 replay: finding 1 (two writers, broken) sent back, finding 2 (stale config, degraded) carded', () => {
    const plan = planRedTeamActions(p, CONFIRMED_BREAKS_DEFAULTS);
    expect(plan.sendBack.map((f) => f.index)).toEqual([1]);
    expect(plan.card.map((f) => f.index)).toEqual([2]);
    expect(plan.advisory).toEqual([]);
  });
  it('unconfirmed stays advisory', () => {
    const plan = planRedTeamActions({ findings: [{ index: 1, confirmed: false, impact: 'broken' }] });
    expect(plan.advisory.map((f) => f.index)).toEqual([1]);
    expect(plan.sendBack).toEqual([]);
  });
  it('fail closed: confirmed with no stated impact is broken; cosmetic is degraded', () => {
    expect(breakClass({ confirmed: true, impact: null })).toBe('broken');
    expect(breakClass({ confirmed: true, impact: 'unrecoverable' })).toBe('broken');
    expect(breakClass({ confirmed: true, impact: 'cosmetic' })).toBe('degraded');
  });
});

describe('redTeamQueueReason (operator-queue placement)', () => {
  const CHANGES = [{ name: 'review:human' }, { name: 'review:changes' }];
  const pr = (comments, { head = HEAD, labels = CHANGES } = {}) => ({ number: 4722, headRefOid: head, comments, labels });
  const sentBack = bot(`${redTeamGateMarker(4722, HEAD, GATE_OUTCOMES.SENT_BACK)}\nrecord`);
  it('a confirmed break the gate SENT BACK, still under review:changes, is the fixer\'s', () => {
    expect(redTeamQueueReason(pr([bot(BODY_4722), sentBack]))).toMatch(/red team: 1 confirmed break\(s\) on this head \(#1\)/);
  });
  it('a new head clears it', () => {
    expect(redTeamQueueReason(pr([bot(BODY_4722), sentBack], { head: OTHER }))).toBeNull();
  });
  it('setting broken=advisory never holds it', () => {
    expect(redTeamQueueReason(pr([bot(BODY_4722), sentBack]), { ...CONFIRMED_BREAKS_DEFAULTS, broken: 'advisory' })).toBeNull();
  });
  it('the gate\'s round-cap record hands it to the operator', () => {
    const capped = bot(`${redTeamGateMarker(4722, HEAD, GATE_OUTCOMES.ROUND_CAP)}\nrecord`);
    expect(gateOutcomeForHead([capped], 4722, HEAD)).toBe('round-cap');
    expect(redTeamQueueReason(pr([bot(BODY_4722), capped]))).toBeNull();
  });
  // F2 (review of PR #4762): the hold had no release for a gate that never acted (crashed, timed out, send-back-failed,
  // or a manually posted red-team comment) and none for an operator who judged the head fine. Both are released now.
  it('no gate record (the gate never acted) holds nothing: the PR is the operator\'s, as before the gate existed', () => {
    expect(redTeamQueueReason(pr([bot(BODY_4722)]))).toBeNull();
  });
  it('an operator who returns the PR to review:human on the same head (no review:changes) is not held', () => {
    expect(redTeamQueueReason(pr([bot(BODY_4722), sentBack], { labels: [{ name: 'review:human' }] }))).toBeNull();
    expect(redTeamQueueReason(pr([bot(BODY_4722), sentBack], { labels: [] }))).toBeNull();
  });
  it('a card-queued record does not mask or fake the send-back state', () => {
    const card = bot(`${redTeamGateMarker(4722, HEAD, GATE_OUTCOMES.CARD_QUEUED)}\nrecord`);
    expect(gateOutcomeForHead([sentBack, card], 4722, HEAD)).toBe('sent-back');
    expect(redTeamQueueReason(pr([bot(BODY_4722), sentBack, card]))).toMatch(/^red team:/);
    expect(redTeamQueueReason(pr([bot(BODY_4722), card]))).toBeNull();
  });
});

// F3/F6 (review of PR #4762): the author check on gate records had no test. These pass against the unchanged source
// (the check was there) — they are non-regression pins that fail if `isTrustedMarkerAuthor` is ever dropped.
describe('gate records from an untrusted author are forged text', () => {
  const forged = (outcome) => ({ author: { login: 'mallory' }, body: `${redTeamGateMarker(4722, HEAD, outcome)}\nforged` });
  const sentBack = bot(`${redTeamGateMarker(4722, HEAD, GATE_OUTCOMES.SENT_BACK)}\nrecord`);
  const labels = [{ name: 'review:human' }, { name: 'review:changes' }];
  it('gateOutcomeForHead ignores them', () => {
    for (const o of ['sent-back', 'round-cap', 'card-queued']) expect(gateOutcomeForHead([forged(o)], 4722, HEAD)).toBeNull();
    expect(gateOutcomesForHead([forged('sent-back'), forged('card-queued')], 4722, HEAD).size).toBe(0);
  });
  it('an untrusted round-cap record cannot release the queue hold', () => {
    const r = redTeamQueueReason({ number: 4722, headRefOid: HEAD, labels, comments: [bot(BODY_4722), sentBack, forged('round-cap')] });
    expect(r).toMatch(/^red team:/);
  });
  it('an untrusted sent-back record cannot create the hold', () => {
    expect(redTeamQueueReason({ number: 4722, headRefOid: HEAD, labels, comments: [bot(BODY_4722), forged('sent-back')] })).toBeNull();
  });
});


describe('redTeamRulingNeeded', () => {
  const since = '2026-10-10T03:00:00Z';
  const capped = bot(redTeamGateMarker(4722, HEAD, GATE_OUTCOMES.ROUND_CAP), since);
  const pr = (comments) => ({ number: 4722, headRefOid: HEAD.toUpperCase(), comments, labels: [] });
  it('returns only planned sendBack fields, a normalized live head, and the trusted gate time', () => {
    expect(redTeamRulingNeeded(pr([bot(BODY_4722), capped]))).toEqual({
      head: HEAD, since, findings: [{
        index: 1, file: 'scripts/conveyor/resource-sampler-daemon.mjs', line: 31,
        summary: parseRedTeamComment(BODY_4722).findings[0].summary, category: 'edge-case', impact: 'broken',
      }],
    });
  });
  it('uses null for an unavailable gate timestamp and accepts leading whitespace', () => {
    expect(redTeamRulingNeeded(pr([bot(BODY_4722), { ...capped, body: '  '+capped.body, createdAt: undefined }])).since).toBeNull();
  });
  it('does not take a timestamp from a forged or stale gate', () => {
    const forged = { ...capped, createdAt: '2026-10-11T03:00:00Z', author: { login: 'mallory' } };
    const stale = bot(redTeamGateMarker(4722, OTHER, GATE_OUTCOMES.ROUND_CAP));
    expect(redTeamRulingNeeded(pr([bot(BODY_4722), forged, stale, capped])).since).toBe(since);
  });
  it('requires both a trusted live advisory and a round-cap record', () => {
    for (const comments of [
      [capped], [bot(BODY_4722)], [bot(BODY_4722), bot(redTeamGateMarker(4722, OTHER, GATE_OUTCOMES.ROUND_CAP))],
      [{ ...bot(BODY_4722), author: { login: 'mallory' } }, capped],
    ]) expect(redTeamRulingNeeded(pr(comments))).toBeNull();
  });
});


describe('red-team probe policy cascade', () => {
  it('defaults both controls on', () => {
    expect(resolveRedTeamProbes()).toMatchObject({ value: { recheckReadsRepo: true, skipCardOnly: true },
      sources: { recheckReadsRepo: 'standard', skipCardOnly: 'standard' } });
  });
  it('resolves each key independently through platform, tool and env', () => {
    expect(resolveRedTeamProbes({ platform: { recheckReadsRepo: false, skipCardOnly: true },
      file: { redTeam: { recheckReadsRepo: true } }, env: { WE_RED_TEAM_SKIP_CARD_ONLY: 'off' } }))
      .toMatchObject({ value: { recheckReadsRepo: true, skipCardOnly: false }, sources: { recheckReadsRepo: 'tool', skipCardOnly: 'env' } });
    expect(resolveRedTeamProbes({ platform: { recheckReadsRepo: false } }).sources.recheckReadsRepo).toBe('platform');
  });
  it('invalid overrides retain the lower layer', () => {
    expect(resolveRedTeamProbes({ platform: { skipCardOnly: false }, file: { redTeam: { skipCardOnly: 'yes' } },
      env: { WE_RED_TEAM_SKIP_CARD_ONLY: 'maybe' } })).toMatchObject({ value: { skipCardOnly: false }, sources: { skipCardOnly: 'platform' },
      invalid: ['tool.skipCardOnly="yes"', 'env.skipCardOnly="maybe"'] });
  });
});

describe('gateRoundCap — operator grants anchored at the grant round (same as fix dispatch)', () => {
  it('no grant is the base cap', () => expect(gateRoundCap({ cap: 5 })).toBe(5));
  it('--by=1 at round 12 is round 13; the additive floor never lowers it', () => {
    expect(gateRoundCap({ cap: 5, grants: [{ by: 1, at: 't' }], roundAt: () => 12 })).toBe(13);
    expect(gateRoundCap({ cap: 5, grants: [{ by: 1, at: 't' }], roundAt: () => 2 })).toBe(6);
  });
  it('an unreadable grant round counts only additively', () => {
    expect(gateRoundCap({ cap: 5, grants: [{ by: 2, at: 't' }], roundAt: () => null })).toBe(7);
  });
});

describe('sendBackStepState — a grant after the cap reopens the send-back step', () => {
  const rec = (outcome, at) => ({ at, i: at, ts: 0, gate: { outcome } });
  it('raced records without a grant: the cap wins either way', () => {
    expect(sendBackStepState([rec('sent-back', 1), rec('round-cap', 2)])).toEqual({ outcome: 'round-cap', reopened: false });
    expect(sendBackStepState([rec('round-cap', 1), rec('sent-back', 2)])).toEqual({ outcome: 'round-cap', reopened: false });
  });
  it('a grant after the cap reopens; a send-back after the grant stands; a later cap closes again', () => {
    expect(sendBackStepState([rec('round-cap', 1)], [2])).toEqual({ outcome: 'round-cap', reopened: true });
    expect(sendBackStepState([rec('round-cap', 1), rec('sent-back', 3)], [2])).toEqual({ outcome: 'sent-back', reopened: false });
    expect(sendBackStepState([rec('round-cap', 1), rec('round-cap', 3)], [2])).toEqual({ outcome: 'round-cap', reopened: false });
    expect(sendBackStepState([rec('round-cap', 2)], [1])).toEqual({ outcome: 'round-cap', reopened: false });
  });
  it('uses the cap decision snapshot even when its comment lands after the grant or send-back', () => {
    const cap = (at, grantIds) => ({ ...rec('round-cap', at), gate: { outcome: 'round-cap', grantIds } });
    const sent = (at, grantIds = ['1']) => ({ ...rec('sent-back', at), gate: { outcome: 'sent-back', grantIds } });
    expect(sendBackStepState([cap(2, [])], [1])).toEqual({ outcome: 'round-cap', reopened: true });
    expect(sendBackStepState([cap(2, []), sent(3)], [1])).toEqual({ outcome: 'sent-back', reopened: false });
    expect(sendBackStepState([sent(2), cap(3, [])], [1])).toEqual({ outcome: 'sent-back', reopened: false });
    // An older decision cannot undo a newer decision that already considered the grant.
    expect(sendBackStepState([cap(2, ['1']), cap(3, [])], [1])).toEqual({ outcome: 'round-cap', reopened: false });
    expect(sendBackStepState([sent(2), cap(3, ['1'])], [1])).toEqual({ outcome: 'round-cap', reopened: false });
    // Unknown repo / foreign grants receive no credit, even with snapshot metadata.
    expect(sendBackStepState([sent(2), cap(3, [])])).toEqual({ outcome: 'round-cap', reopened: false });
    // Replacing an older grant does not hide the fresh one behind an unchanged grant count.
    expect(sendBackStepState([cap(2, ['old'])], [{ index: 1, id: 'new' }])).toEqual({ outcome: 'round-cap', reopened: true });
    // A historical sender cannot claim it saw a later edit to a grant at the same position.
    expect(sendBackStepState([sent(2, ['old']), cap(3, ['old'])], [{ index: 1, id: 'edited' }]))
      .toEqual({ outcome: 'round-cap', reopened: true });
    expect(sendBackStepState([rec('sent-back', 2), cap(3, ['old'])], [{ index: 1, id: 'edited' }]))
      .toEqual({ outcome: 'round-cap', reopened: true });
    expect(sendBackStepState([cap(2, ['old']), rec('sent-back', 3)], [{ index: 1, id: 'edited' }]))
      .toEqual({ outcome: 'round-cap', reopened: true });
    // Duplicate senders with older or absent snapshots cannot erase proven usage of the fresh grant.
    expect(sendBackStepState([sent(2), sent(3, []), cap(4, [])], [1]))
      .toEqual({ outcome: 'sent-back', reopened: false });
    expect(sendBackStepState([sent(2), rec('sent-back', 3), cap(4, [])], [1]))
      .toEqual({ outcome: 'sent-back', reopened: false });
  });
});

describe('readRedTeamDisposition: only a human operator releases a break held at the round cap', () => {
  const PR = 7001;
  const head = 'b'.repeat(40);
  const automation = { author: { login: 'web-everything' } };
  const human = { author: { login: 'chalbert' } };
  const result = { ...automation, body: renderRedTeamComment({ pr: PR, rev: head, provider: 'codex', model: 'm', recheckStatus: 'ok', foldedVerdict: 'changes',
    findings: [{ summary: 'break', category: 'edge-case', impactIfUnfixed: 'broken', confirmedByRecheck: true }] }) };
  const capped = { ...automation, body: `${redTeamGateMarker(PR, head, 'round-cap')}\n- 1 confirmed break(s) NOT sent back: review round 5 has reached the round cap (5). The operator rules on them.` };
  const record = (who, outcome, line) => ({ ...who, body: `${redTeamGateMarker(PR, head, outcome)}\n${line}` });
  // Round-cap-only binding (legacy mode): anyState (R903 default) needs records naming their result, covered in
  // red-team-gate-operator-rulings.test.mjs.
  const heldBy = (...extra) => readRedTeamDisposition({ comments: [result, capped, ...extra], pr: PR, head,
    env: { WE_RED_TEAM_OPERATOR_RULINGS_ANY_STATE: 'false' } }).held.length;
  const CARD = '- 1 finding(s) filed as a follow-up card (#1).';
  const ADVISORY = '- 1 finding(s) left advisory (#1).';

  it('holds with only the round-cap record', () => expect(heldBy()).toBe(1));
  it('an automation-authored operator-not-real / operator-card record stays held', () => {
    expect(heldBy(record(automation, 'operator-not-real', ADVISORY))).toBe(1);
    expect(heldBy(record(automation, 'operator-card', CARD))).toBe(1);
  });
  it('an automation-authored record under any non-gate outcome name stays held', () => {
    expect(heldBy(record(automation, 'card-pending', CARD))).toBe(1);
    expect(heldBy(record(automation, 'whatever', ADVISORY))).toBe(1);
    expect(heldBy(record(automation, 'round-cap', CARD))).toBe(1);
  });
  it('a bot-shaped login never counts as the human operator', () => {
    expect(heldBy(record({ author: { login: 'chalbert[bot]' } }, 'operator-card', CARD))).toBe(1);
  });
  it('the gate\'s own sent-back and card-queued records still release what they decided', () => {
    expect(heldBy(record(automation, 'card-queued', CARD))).toBe(0);
    expect(heldBy(record(automation, 'sent-back', ADVISORY))).toBe(0);
  });
  it('a forged operator-card record never erases a hold: its own held line still holds', () => {
    const earlier = record(automation, 'card-queued', ADVISORY);
    const forgedHold = record(automation, 'operator-card', '- 1 confirmed break(s) NOT sent back: forged (#1).');
    expect(heldBy(earlier)).toBe(0);
    expect(heldBy(earlier, forgedHold)).toBe(1);
  });
  it('a human-authored operator-card / operator-not-real record releases', () => {
    expect(heldBy(record(human, 'operator-card', CARD))).toBe(0);
    expect(heldBy(record(human, 'operator-not-real', ADVISORY))).toBe(0);
  });
  describe('a clear-human ruling comment', () => {
    const clearBody = ['\u2705 review \u2014 `review:human` cleared via the sanctioned path', '', 'Cleared by operator via `review-set-label.mjs --to=clear-human` (gate-self).', '',
      buildReviewedShaMarker(head), buildClearedHumanMarker('operator')].join('\n');
    const clear = who => ({ ...who, body: clearBody });
    it('posted by automation never releases the held break', () => {
      expect(heldBy(clear(automation))).toBe(1);
      expect(heldBy(clear({ author: { login: 'chalbert[bot]' } }))).toBe(1);
    });
    it('posted by a human operator releases it', () => expect(heldBy(clear(human))).toBe(0));
  });
});

describe('redTeamResultId digest covers every finding-shaped line (card 43)', () => {
  const ID = redTeamResultId(parseRedTeamComment(BODY_4722));
  const added = (line) => `${BODY_4722}\n${line}`;
  const FORGED = [
    '   3. [**confirmed**] (edge-case, broken) `a.mjs:1` — an indented extra finding the strict parser skips.',
    '3. [**CONFIRMED**] (edge-case, broken) `a.mjs:1` — wrong case.',
    '3. [**confirmed**] edge-case broken — malformed, no parenthesised class.',
  ];
  it('unchanged findings keep the same digest', () => {
    expect(redTeamResultId(parseRedTeamComment(BODY_4722))).toBe(ID);
    expect(redTeamResultId(parseRedTeamComment(`${BODY_4722}\nunrelated prose line`))).toBe(ID);
  });
  for (const line of FORGED) {
    it(`an appended finding-shaped line changes the digest: ${line.slice(0, 40)}`, () => {
      expect(redTeamResultId(parseRedTeamComment(added(line)))).not.toBe(ID);
    });
  }
  it('a result with no extra finding-shaped lines keeps its pre-change v1 id (existing records still apply)', () => {
    // Computed with redTeamResultId from 29f8bc0100, before finding-shaped lines keyed the digest.
    expect(ID).toBe('d2c3f139283ef987');
  });
  for (const emphasis of ['__confirmed__', '*confirmed*', '_confirmed_']) {
    it(`an appended [${emphasis}] finding changes the digest and invalidates the old sent-back record`, () => {
      const line = `2. [${emphasis}] (security, broken) -- New break.`;
      const edited = added(line);
      const parsed = parseRedTeamComment(edited);
      expect(parsed.shapedLines).toEqual([line]);
      expect(parsed.findings).toEqual(parseRedTeamComment(BODY_4722).findings);
      expect(redTeamResultId(parsed)).not.toBe(ID);
      const record = bot(redTeamGateMarker(4722, HEAD, GATE_OUTCOMES.SENT_BACK, ID));
      expect(liveResultGateState([bot(BODY_4722), record], 4722, HEAD).outcomes.has(GATE_OUTCOMES.SENT_BACK)).toBe(true);
      expect(liveResultGateState([bot(edited), record], 4722, HEAD).outcomes.has(GATE_OUTCOMES.SENT_BACK)).toBe(false);
    });
  }
  it('changing a skipped finding-shaped line changes a v2 id without altering blocking classification', () => {
    const before = parseRedTeamComment(added(FORGED[0]));
    const after = parseRedTeamComment(added(FORGED[0].replace('extra finding', 'edited finding')));
    expect(before.shapedLines).toHaveLength(1);
    expect(after.shapedLines).toHaveLength(1);
    expect(redTeamResultId(before)).not.toBe(ID);
    expect(redTeamResultId(after)).not.toBe(ID);
    expect(redTeamResultId(after)).not.toBe(redTeamResultId(before));
    expect(before.findings.map(breakClass)).toEqual(['broken', 'degraded']);
    expect(after.findings.map(breakClass)).toEqual(before.findings.map(breakClass));
    expect(planRedTeamActions(after)).toEqual(planRedTeamActions(before));
  });
  it('skipped finding-shaped lines do not alter blocking classification', () => {
    const before = parseRedTeamComment(BODY_4722);
    expect(before.findings.map(breakClass)).toEqual(['broken', 'degraded']);
    const lines = [...FORGED];
    for (const verdict of ['confirmed', 'not confirmed', 'unverifiable']) {
      for (const emphasis of ['*', '_', '__', '***', '*_']) {
        lines.push(`3. [${emphasis}${verdict}${emphasis}] (security, broken) — New break.`);
      }
    }
    for (const line of lines) {
      const after = parseRedTeamComment(added(line));
      expect(after.shapedLines).toEqual([line.trim()]);
      expect(after.findings.map(breakClass)).toEqual(before.findings.map(breakClass));
      expect(planRedTeamActions(after)).toEqual(planRedTeamActions(before));
    }
  });
  it('shapedLines preserves the compared and serialized parsed shape while keying the digest', () => {
    const before = parseRedTeamComment(BODY_4722);
    const after = parseRedTeamComment(added(FORGED[0]));
    const expected = { pr: 4722, rev: HEAD, findings: before.findings };
    expect(before.shapedLines).toEqual([]);
    expect(after.shapedLines).toEqual([FORGED[0].trim()]);
    expect(after).toEqual(expected);
    expect(Object.keys(after)).toEqual(['pr', 'rev', 'findings']);
    expect(Object.getOwnPropertyDescriptor(after, 'shapedLines').enumerable).toBe(false);
    expect(JSON.stringify(after)).toBe(JSON.stringify(expected));
    expect(JSON.stringify(after)).toBe(JSON.stringify(before));
    expect(redTeamResultId(after)).not.toBe(redTeamResultId(before));
  });
  it('a removed or changed finding changes the digest', () => {
    expect(redTeamResultId(parseRedTeamComment(BODY_4722.replace('Restarting with', 'Restarted with')))).not.toBe(ID);
    expect(redTeamResultId(parseRedTeamComment(BODY_4722.replace(/\n2\. \[\*\*confirmed.*?\n/s, '\n')))).not.toBe(ID);
  });
  it('a sent-back record keyed on the old digest does not apply to the edited result (fails closed)', () => {
    const record = bot(redTeamGateMarker(4722, HEAD, GATE_OUTCOMES.SENT_BACK, ID));
    const before = liveResultGateState([bot(BODY_4722), record], 4722, HEAD);
    expect(before.outcomes.has(GATE_OUTCOMES.SENT_BACK)).toBe(true);
    const after = liveResultGateState([bot(added(FORGED[0])), record], 4722, HEAD);
    expect(after.resultId).not.toBe(ID);
    expect(after.outcomes.has(GATE_OUTCOMES.SENT_BACK)).toBe(false);
  });
});


describe('finding class gate', () => {
  const classSetting = { ...CONFIRMED_BREAKS_DEFAULTS, findingClasses: {} };
  const deferredBody = () => BODY_4722.split('2. [**confirmed**]')[0] + '   - Class: theoretical-race → defer-card (basis: requires concurrent replacement)\n';
  it('preserves an operator block on a class-deferred finding', () => {
    const body = deferredBody();
    const parsed = parseRedTeamComment(body);
    const id = redTeamResultId(parsed);
    const comments = [bot(body),
      bot(`${redTeamGateMarker(4722, HEAD, GATE_OUTCOMES.ROUND_CAP, id)}\n- 1 confirmed break(s) NOT sent back: cap (#1).`),
      { author: { login: 'chalbert' }, createdAt: '2026-10-10T02:05:41Z',
        body: `${redTeamGateMarker(4722, HEAD, 'operator-block', id)}\n- 1 confirmed break(s) sent back to the fixer (#1).` }];
    const read = setting => readRedTeamDisposition({ comments, pr: 4722, head: HEAD, setting, env: {} });
    expect(planRedTeamActions(parsed, classSetting).card).toHaveLength(1);
    const deferred = read(classSetting);
    expect(deferred.held).toEqual(parsed.findings);
    expect(deferred.sendBack).toEqual([]);
    expect(deferred.dispositions.get(1).state).toBe('held');
    const fixNow = read({ ...classSetting, findingClasses: { 'theoretical-race': 'fix-now' } });
    expect(fixNow.held).toEqual(parsed.findings);
    expect(fixNow.dispositions.get(1).state).toBe('held');
  });
  it.each(['security-reachable-today', 'theoretical-race'])('revoking security deferral reopens a recorded class-only card (%s)', findingClass => {
    const body = deferredBody().replace('Class: theoretical-race', `Class: ${findingClass}`)
      + '   - Security class: security-reachable-today\n';
    const parsed = parseRedTeamComment(body);
    const allowed = { ...classSetting, findingClasses: { 'security-reachable-today': 'defer-card', allowSecurityDefer: true } };
    expect(planRedTeamActions(parsed, allowed).card).toHaveLength(1);
    const comments = [bot(body), bot(`${redTeamGateMarker(4722, HEAD, GATE_OUTCOMES.CARD_QUEUED, redTeamResultId(parsed), null, classOnlyCards(planRedTeamActions(parsed, allowed).card, allowed).map(f => f.index))}\n- 1 finding(s) filed as a follow-up card (#1).`)];
    const read = (thread, setting) => readRedTeamDisposition({ comments: thread, pr: 4722, head: HEAD, setting, env: {} });
    expect(read(comments, allowed)).toMatchObject({ sendBack: [], held: [] });
    const revoked = { ...allowed, findingClasses: { ...allowed.findingClasses, allowSecurityDefer: false } };
    const reopened = read(comments, revoked);
    expect(reopened.sendBack).toHaveLength(1);
    expect(reopened.held).toEqual([]);
    expect(reopened.dispositions.get(1).state).toBe('open');
    const capped = [...comments, bot(`${redTeamGateMarker(4722, HEAD, GATE_OUTCOMES.ROUND_CAP, redTeamResultId(parsed))}\n- 1 confirmed break(s) NOT sent back: cap.`)];
    expect(read(capped, revoked)).toMatchObject({ sendBack: [], held: parsed.findings });
    expect(read(comments, { ...revoked, broken: 'card' })).toMatchObject({ sendBack: [], held: [] });
  });
  it('preserves an unclassified recorded card when ordinary policy now sends back', () => {
    const body = BODY_4722.split('2. [**confirmed**]')[0];
    const parsed = parseRedTeamComment(body);
    const comments = [bot(body), bot(`${redTeamGateMarker(4722, HEAD, GATE_OUTCOMES.CARD_QUEUED, redTeamResultId(parsed))}\n- 1 finding(s) filed as a follow-up card (#1).`)];
    expect(readRedTeamDisposition({ comments, pr: 4722, head: HEAD, setting: classSetting, env: {} }))
      .toMatchObject({ sendBack: [], held: [] });
  });
  it('preserves a classified ordinary-policy card when ordinary policy later sends back', () => {
    const body = deferredBody().replace('edge-case, broken)', 'edge-case, degraded)');
    const parsed = parseRedTeamComment(body);
    const cardSetting = { ...CONFIRMED_BREAKS_DEFAULTS, degraded: 'card', findingClasses: { 'theoretical-race': 'fix-now' } };
    const f = parsed.findings[0];
    expect(f.impact).toBe('degraded');
    expect(planRedTeamActions({ findings: [f] }, cardSetting).card).toEqual([f]);
    expect(classOnlyCards([f], cardSetting)).toEqual([]);
    const marker = redTeamGateMarker(4722, HEAD, GATE_OUTCOMES.CARD_QUEUED, redTeamResultId(parsed), null, classOnlyCards([f], cardSetting).map(x => x.index));
    expect(marker).not.toContain('class=');
    const comments = [bot(body), bot(`${marker}\n- 1 finding(s) filed as a follow-up card (#1).`)];
    expect(readRedTeamDisposition({ comments, pr: 4722, head: HEAD, setting: { ...cardSetting, degraded: 'send-back' }, env: {} }))
      .toMatchObject({ sendBack: [], held: [] });
  });
  it('round-trips the class-only card indices on the gate marker', () => {
    const marker = redTeamGateMarker(4722, HEAD, GATE_OUTCOMES.CARD_QUEUED, '0123456789abcdef', null, [3, 1, 3]);
    expect(marker).toContain(' class=1,3 -->');
    expect(parseRedTeamGateMarker(marker)).toMatchObject({ outcome: 'card-queued', classCards: [1, 3] });
    expect(parseRedTeamGateMarker(redTeamGateMarker(4722, HEAD, GATE_OUTCOMES.CARD_QUEUED, '0123456789abcdef')).classCards).toBeUndefined();
  });
  it('cards deferred findings without a send-back or admission hold or operator ruling', () => {
    const parsed = parseRedTeamComment(deferredBody());
    expect(parsed.findings[0]).toMatchObject({ findingClass: 'theoretical-race', classBasis: 'requires concurrent replacement' });
    expect(planRedTeamActions(parsed, classSetting)).toMatchObject({ sendBack: [], card: parsed.findings });
    const state = readRedTeamDisposition({ comments: [bot(deferredBody())], pr: 4722, head: HEAD, setting: classSetting });
    expect(state.sendBack).toEqual([]);
    expect(state.held).toEqual([]);
    const comments = [bot(deferredBody()), bot(redTeamGateMarker(4722, HEAD, GATE_OUTCOMES.ROUND_CAP, redTeamResultId(parsed)))];
    expect(readRedTeamDisposition({ comments, pr: 4722, head: HEAD, setting: classSetting }).held).toEqual([]);
    expect(redTeamRulingNeeded({ comments: [bot(deferredBody())], number: 4722, headRefOid: HEAD }, classSetting)).toBeNull();
  });
  it('puts classification in the follow-up card title and digest', () => {
    const input = buildRedTeamCardInput({ repo: 'owner/repo', pr: 4722, head: HEAD, findings: parseRedTeamComment(deferredBody()).findings });
    expect(input.title).toContain('theoretical-race');
    expect(input.digest).toContain('Class: theoretical-race');
    expect(input.digest).toContain('requires concurrent replacement');
  });
  it('does not trust the rendered action, and missing basis or an operator override blocks', () => {
    const parsed = parseRedTeamComment(deferredBody().replace('→ defer-card', '→ fix-now'));
    expect(planRedTeamActions(parsed, classSetting).card).toHaveLength(1);
    expect(planRedTeamActions(parsed, { ...CONFIRMED_BREAKS_DEFAULTS, findingClasses: { 'theoretical-race': 'fix-now' } }).sendBack).toHaveLength(1);
    delete parsed.findings[0].classBasis;
    expect(planRedTeamActions(parsed, classSetting).sendBack).toHaveLength(1);
  });
  it('rekeys v3 results when only findingClass changes', () => {
    const a = parseRedTeamComment(deferredBody());
    const b = parseRedTeamComment(deferredBody().replace('Class: theoretical-race', 'Class: coverage-or-style'));
    expect(a.findings[0].classBasis).toBe(b.findings[0].classBasis);
    expect(redTeamResultId(a)).not.toBe(redTeamResultId(b));
  });
  it('keeps old v1/v2 result ids and keys class and basis only in v3', () => {
    const parsed = parseRedTeamComment(BODY_4722);
    const fields = ['index', 'confirmed', 'recheckOutcome', 'category', 'impact', 'file', 'line', 'summary', 'scenario', 'recheck'];
    const rows = parsed.findings.map(f => fields.map(k => f[k] ?? null));
    expect(redTeamResultId(parsed)).toBe(createHash('sha256').update(JSON.stringify(['v1', rows])).digest('hex').slice(0, 16));
    const malformed = parseRedTeamComment(BODY_4722 + '\n 3. [confirmed] malformed');
    expect(redTeamResultId(malformed)).toBe(createHash('sha256').update(JSON.stringify(['v2', rows, malformed.shapedLines])).digest('hex').slice(0, 16));
    const classified = parseRedTeamComment(deferredBody());
    const id = redTeamResultId(classified);
    classified.findings[0].classBasis = 'other basis';
    expect(redTeamResultId(classified)).not.toBe(id);
  });
});

describe('planRedTeamActions: class deferral × confirmed × impact', () => {
  const deferredClasses = { 'theoretical-race': 'defer-card', 'coverage-or-style': 'defer-card' };
  const finding = (confirmed, impact, findingClass) => ({ index: 1, confirmed, impact, findingClass, classBasis: 'basis' });
  const where = (plan, f) => (plan.card.includes(f) ? 'card' : plan.sendBack.includes(f) ? 'sendBack' : 'advisory');
  const cases = [];
  for (const findingClass of ['theoretical-race', 'coverage-or-style']) {
    for (const impact of ['broken', 'degraded']) {
      cases.push([true, impact, findingClass, 'card']);
      cases.push([false, impact, findingClass, 'advisory']);
    }
  }
  it.each(cases)('confirmed=%s impact=%s class=%s → %s', (confirmed, impact, findingClass, expected) => {
    const f = finding(confirmed, impact, findingClass);
    const setting = { ...CONFIRMED_BREAKS_DEFAULTS, findingClasses: deferredClasses };
    expect(where(planRedTeamActions({ findings: [f] }, setting), f)).toBe(expected);
  });
  it('an unconfirmed deferred-class finding is never carded even if ordinary policy would send back', () => {
    const f = finding(false, 'broken', 'theoretical-race');
    const setting = { ...CONFIRMED_BREAKS_DEFAULTS, unconfirmed: 'send-back', findingClasses: deferredClasses };
    expect(where(planRedTeamActions({ findings: [f] }, setting), f)).toBe('advisory');
  });
  it('an unconfirmed finding of a fix-now class follows ordinary policy', () => {
    const f = finding(false, 'broken', 'live-reproduced');
    const setting = { ...CONFIRMED_BREAKS_DEFAULTS, unconfirmed: 'send-back', findingClasses: deferredClasses };
    expect(where(planRedTeamActions({ findings: [f] }, setting), f)).toBe('sendBack');
  });
});

it('a later policy-clear cannot supersede an unresolved confirmed break without a stored seal', () => {
  const comments = [
    bot(BODY_4722),
    bot(`<!-- we:red-team-advisory pr=4722 rev=${HEAD} -->
Red team not required on this head: card-only diff.`, '2026-10-10T03:04:41Z'),
  ];
  const disposition = readRedTeamDisposition({ comments, pr: 4722, head: HEAD, env: {} });
  expect(disposition.result.findings.some(f => f.confirmed)).toBe(true);
  expect(disposition.sendBack.map(f => f.index)).toContain(1);
});


it.each([
  ['incomplete marker', `<!-- we:red-team-advisory pr=4722 rev=${HEAD} -->`],
  ['completed clean review', renderRedTeamComment({ pr: 4722, rev: HEAD, findings: [],
    provider: 'codex', model: 'm', recheckStatus: 'ok', foldedVerdict: 'accept' })],
])('a policy-clear after an intervening %s cannot bury an earlier confirmed break', (_name, body) => {
  const comments = [
    bot(BODY_4722),
    bot(body, '2026-10-10T03:04:41Z'),
    bot(`<!-- we:red-team-advisory pr=4722 rev=${HEAD} -->
Red team not required on this head: card-only diff.`, '2026-10-10T04:04:41Z'),
  ];
  const disposition = readRedTeamDisposition({ comments, pr: 4722, head: HEAD, env: {}, sealed: null });
  expect(disposition.result.policyClear).not.toBe(true);
  expect(disposition.result.findings.some(f => f.confirmed)).toBe(true);
  expect(disposition.sendBack.map(f => f.index)).toContain(1);
});


describe('cappedMoveEligible', () => {
  const pr = 7604, repo = 'web-everything/web-everything', rev = '8be4a616' + '1'.repeat(32), head = 'f96105c0' + '2'.repeat(32);
  const result = bot(renderRedTeamComment({ pr, rev, provider: 'codex', model: 'fixture', recheckStatus: 'ok', foldedVerdict: 'changes',
    findings: [{ summary: 'pending fix brief', confirmedByRecheck: true, impactIfUnfixed: 'broken', category: 'edge-case' }] }));
  const cap = bot(redTeamGateMarker(pr, rev, 'round-cap'));
  it('cappedMoveEligible: newest result capped on another rev', () => {
    expect(latestRedTeamResultRev([result, cap], pr)).toBe(rev);
    expect(cappedMoveEligible({ comments: [result, cap], pr, head, repo })).toBe(true);
  });
  it.each(['missing result', 'untrusted result', 'untrusted cap', 'sent-back', 'card-queued', 'live result', 'newer uncapped result', 'malformed head', 'unknown comments'])
  ('refuses %s', kind => {
    let comments = [result, cap], live = head;
    if (kind === 'missing result') comments = [cap];
    if (kind === 'untrusted result') comments = [{ ...result, author: { login: 'outsider' } }, cap];
    if (kind === 'untrusted cap') comments = [result, { ...cap, author: { login: 'outsider' } }];
    if (['sent-back', 'card-queued'].includes(kind)) comments = [result, bot(redTeamGateMarker(pr, rev, kind))];
    if (kind === 'live result') comments.push(bot(result.body.replace(rev, head)));
    if (kind === 'newer uncapped result') comments.push(bot(result.body.replace(rev, 'd'.repeat(40))));
    if (kind === 'malformed head') live = 'bad';
    if (kind === 'unknown comments') comments = null;
    expect(cappedMoveEligible({ comments, pr, head: live, repo })).toBe(false);
  });
});

it('cappedMoveEligible refuses a cap reopened by an authenticated round grant', () => {
  const pr = 7604, repo = 'web-everything/web-everything', rev = '8be4a616' + '1'.repeat(32), head = 'f96105c0' + '2'.repeat(32);
  const result = bot(renderRedTeamComment({ pr, rev, provider: 'codex', model: 'fixture', recheckStatus: 'ok', foldedVerdict: 'changes',
    findings: [{ summary: 'pending fix brief', confirmedByRecheck: true, impactIfUnfixed: 'broken', category: 'edge-case' }] }));
  const comments = [result, bot(redTeamGateMarker(pr, rev, 'round-cap')),
    { author: { login: 'chalbert' }, body: buildRoundExtensionComment({ repo, pr, by: 1, actor: 'chalbert', channel: 'fixture',
      reason: 'another round', at: '2026-11-29T10:00:00.000Z' }) }];
  expect(liveResultGateState(comments, pr, rev, repo).reopened).toBe(true);
  expect(cappedMoveEligible({ comments, pr, head, repo })).toBe(false);
});
