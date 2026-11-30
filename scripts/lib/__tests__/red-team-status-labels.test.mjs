// @vitest-environment node
import { usePolicyFixture } from '../../conveyor/soak/policy-fixture.mjs';
import { describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readDrainRedTeamEvidence, recordRedTeamStatus } from '../drain-red-team-evidence.mjs';
import { planRedTeamStatusLabels, syncRedTeamStatusLabels } from '../red-team-status-labels.mjs';
import { resolveRedTeamProbes } from '../red-team-gate.mjs';
import { redTeamOwedFor } from '../review-red-team-policy.mjs';
import { redTeamEnqueueHold } from '../drain-queue-safety.mjs';
import { readRedTeamCheckFact } from '../red-team-check-run.mjs';
import { evaluatePrGates } from '../merge-gate-ci.mjs';
import * as escalatedEvidence from '../drain-red-team-evidence.mjs';
import * as escalatedReview from '../../operations/review-pr.mjs';
import * as escalatedJury from '../jury-core.mjs';
import { HEAD as ESC_HEAD, REPO as ESC_REPO, redTeamThread, NOW as ESC_NOW, redTeamFixture } from '../../conveyor/soak/breaks/review-human-escalated-head-no-advisory.mjs';

describe('captured #7385 thread', () => {
  const policyFixture = usePolicyFixture(ESC_NOW);

  it.each(['accept', 'changes'])('a recorded card-queued gate result on the head plans red-team:clear even while a new pass is scheduled (%s)', outcome => {
    const root = mkdtempSync(join(policyFixture.root, 'escalated-red-team-labels-'));
    try {
      const { evidence, env } = redTeamFixture({ review: escalatedReview, jury: escalatedJury, evidence: escalatedEvidence }, root, { outcome });
      expect(evidence.ok).not.toBe(false);
      expect(planRedTeamStatusLabels({ repo: ESC_REPO, pr: 7385, head: ESC_HEAD, env,
        labels: ['red-team:pending'], comments: redTeamThread(), evidence }))
        .toEqual({ add: 'red-team:clear', remove: ['red-team:pending'] });
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
  it('the same scheduled evidence with no head result stays pending', () => {
    const root = mkdtempSync(join(policyFixture.root, 'escalated-red-team-no-result-'));
    try {
      expect(planRedTeamStatusLabels({ repo: ESC_REPO, pr: 7385, head: ESC_HEAD, env: { WE_SHARED_RUNS_DIR: join(root, 'runs') },
        labels: ['red-team:clear'], comments: [], evidence: { scheduled: true } }))
        .toEqual({ add: 'red-team:pending', remove: ['red-team:clear'] });
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
});
const head = 'a'.repeat(40);
const result = (findings = '') => ({ author: { login: 'web-everything' }, body: `<!-- we:red-team-advisory pr=42 rev=${head} -->\n${findings}` });
const broken = '1. [**confirmed**] (edge-case, broken) `scripts/x.mjs:1` — break';
const input = { repo: 'o/n', pr: 42, head, env: {}, labels: ['red-team:clear'] };
describe('head-bound red-team operator labels', () => {
  it('shows scheduled/in-flight as pending and provisions through the label provider', () => {
    const provider = { ensureLabel: vi.fn(), setLabels: vi.fn() };
    const log = vi.fn();
    const plan = syncRedTeamStatusLabels({ ...input, evidence: { scheduled: true, inFlight: true },
      live: { headRefOid: head, labels: input.labels }, comments: [], provider, log });
    expect(plan).toEqual({ add: 'red-team:pending', remove: ['red-team:clear'] });
    expect(provider.ensureLabel).toHaveBeenCalledWith('o/n', 'red-team:pending', expect.objectContaining({ color: 'fbca04' }));
    expect(provider.setLabels).toHaveBeenCalledWith('o/n', 42, plan);
    expect(log).toHaveBeenCalledWith(expect.stringMatching(/statusLabels=true.*standard/));
  });
  it('a clean recorded result is clear', () => {
    expect(planRedTeamStatusLabels({ ...input, labels: ['red-team:pending'], comments: [result()] }))
      .toEqual({ add: 'red-team:clear', remove: ['red-team:pending'] });
  });
  it.each(['sent-back', 'round-cap'])('a %s break is blocked', outcome => {
    const gate = { author: { login: 'web-everything' }, body: `<!-- we:red-team-gate pr=42 rev=${head} outcome=${outcome} -->` };
    expect(planRedTeamStatusLabels({ ...input, comments: [result(broken), gate] }).add).toBe('red-team:blocked');
  });
  it('cards and advisories are clear', () => {
    const gate = { author: { login: 'web-everything' }, body: `<!-- we:red-team-gate pr=42 rev=${head} outcome=card-queued -->\n- 1 finding(s) filed as a follow-up card (#1).` };
    expect(planRedTeamStatusLabels({ ...input, labels: [], comments: [result(broken), gate] }).add).toBe('red-team:clear');
  });
  it('drops old-head labels without trusting stale or forged results', () => {
    for (const comments of [[result()], [{ ...result(), author: { login: 'attacker' } }]]) {
      expect(planRedTeamStatusLabels({ ...input, head: 'b'.repeat(40), comments }))
        .toEqual({ add: null, remove: ['red-team:clear'] });
    }
  });
  it('does not publish against a changed head or when disabled', () => {
    const provider = { setLabels: vi.fn() };
    syncRedTeamStatusLabels({ ...input, live: { headRefOid: 'b'.repeat(40) }, provider });
    syncRedTeamStatusLabels({ ...input, env: { WE_RED_TEAM_STATUS_LABELS: 'false' }, provider });
    expect(provider.setLabels).not.toHaveBeenCalled();
  });
  it('shows a card-only head as pending only when the pass is not skipped or has started', () => {
    const loopPayload = { findings: { read: { netChangedFiles: ['backlog/123-card.md'], netRenameSources: [] } } };
    const plan = (env, evidence) => planRedTeamStatusLabels({ ...input, labels: [], comments: [], env, evidence: { loopPayload, ...evidence } }).add;
    expect(plan({}, { scheduled: true })).toBeNull();
    expect(plan({ WE_RED_TEAM_SKIP_CARD_ONLY: 'false' }, { scheduled: true })).toBe('red-team:pending');
    expect(plan({}, { scheduled: true, inFlight: true })).toBe('red-team:pending');
  });
  it('resolves the setting through standard, platform, tool, and env', () => {
    expect(resolveRedTeamProbes({ platform: { statusLabels: false } })).toMatchObject({ value: { statusLabels: false }, sources: { statusLabels: 'platform' } });
    expect(resolveRedTeamProbes({ platform: { statusLabels: false }, file: { redTeam: { statusLabels: true } } }))
      .toMatchObject({ value: { statusLabels: true }, sources: { statusLabels: 'tool' } });
    expect(resolveRedTeamProbes({ file: { redTeam: { statusLabels: false } }, env: { WE_RED_TEAM_STATUS_LABELS: 'on' } }))
      .toMatchObject({ value: { statusLabels: true }, sources: { statusLabels: 'env' } });
  });
});

it('a blocked label with no result and no local status record is kept, never planned for removal', () => {
  expect(planRedTeamStatusLabels({ ...input, labels: ['red-team:blocked'], comments: [], evidence: {} }))
    .toEqual({ add: null, remove: [] });
});

it('a pending label with no result and nothing owed is kept, never planned for removal', () => {
  expect(planRedTeamStatusLabels({ ...input, labels: ['red-team:pending'], comments: [], evidence: {} }))
    .toEqual({ add: null, remove: [] });
  expect(planRedTeamStatusLabels({ ...input, labels: ['red-team:pending', 'red-team:clear'], comments: [], evidence: {} }))
    .toEqual({ add: null, remove: ['red-team:clear'] });
});

describe('finished stored results without a marker', () => {
  it.each([
    ['changes', 1, 'red-team:blocked'], ['accept', 0, 'red-team:clear'],
    ['changes', 0, 'red-team:blocked'], ['changes', undefined, 'red-team:blocked'],
    ['accept', 3, 'red-team:clear'],
  ])('finished %s with %s confirmed becomes %s, never pending', (foldedVerdict, confirmedMissCount, desired) => {
    expect(planRedTeamStatusLabels({ ...input, labels: ['red-team:pending'], comments: [],
      evidence: { scheduled: true, status: { status: 'finished', result: { foldedVerdict, confirmedMissCount } } } }))
      .toEqual({ add: desired, remove: ['red-team:pending'] });
  });
  it('keeps existing scheduling behavior for a finished result without a verdict', () => {
    expect(planRedTeamStatusLabels({ ...input, comments: [], evidence: { scheduled: true, status: { status: 'finished', result: {} } } }).add).toBe('red-team:pending');
  });
  it.each(['unknown', '', null])('unknown verdict %s falls through without clearing', foldedVerdict => {
    expect(planRedTeamStatusLabels({ ...input, comments: [], evidence: { scheduled: true,
      status: { status: 'finished', result: { foldedVerdict } } } }).add).toBe('red-team:pending');
  });
  it('live marker disposition takes precedence over the stored verdict', () => {
    expect(planRedTeamStatusLabels({ ...input, labels: [], comments: [result(broken)],
      evidence: { status: { status: 'finished', result: { foldedVerdict: 'accept' } } } }).add).toBe('red-team:blocked');
  });
});


it('the real drain evidence reader exposes the finished status and its full result for label recovery', () => {
  const root = mkdtempSync(join(tmpdir(), 'red-team-label-evidence-'));
  try {
    const env = { WE_SHARED_RUNS_DIR: join(root, 'runs') };
    const storedResult = { status: 'ran', comment: 'withheld', foldedVerdict: 'changes', confirmedMissCount: 1, findings: [] };
    recordRedTeamStatus({ repo: input.repo, pr: input.pr, loopPayload: { findings: { read: { netBasis: { rev: head } } } },
      status: 'finished', result: storedResult }, { env, readPidStart: () => null });
    const evidence = readDrainRedTeamEvidence({ repo: input.repo, pr: input.pr, head, env,
      runsDir: env.WE_SHARED_RUNS_DIR, list: () => [], readScorecards: () => [] });
    expect(evidence.status).toMatchObject({ repo: input.repo, pr: input.pr, head, status: 'finished', result: storedResult });
    expect(planRedTeamStatusLabels({ ...input, labels: ['red-team:pending'], comments: [], evidence }))
      .toEqual({ add: 'red-team:blocked', remove: ['red-team:pending'] });
  } finally { rmSync(root, { recursive: true, force: true }); }
});

describe('stale pending on a card-only current head', () => {
  const card = ['backlog/123-card.md'];
  const plan = (headFiles, extra = {}, env = {}) => planRedTeamStatusLabels({ ...input, labels: ['red-team:pending'], comments: [], env, headFiles, evidence: { skipCardOnly: true, status: { status: 'finished', result: { status: 'skipped', policy: 'card-only' } }, ...extra } });
  it('drops pending when the current head is card-only and nothing is owed', () => {
    expect(plan(card)).toEqual({ add: null, remove: ['red-team:pending'] });
    expect(planRedTeamStatusLabels({ ...input, labels: ['red-team:pending', 'red-team:clear'], comments: [], headFiles: card, evidence: { skipCardOnly: true, status: { status: 'finished', result: { status: 'skipped', policy: 'card-only' } } } }).remove.sort()).toEqual(['red-team:clear', 'red-team:pending']);
  });
  it('keeps pending for a mixed diff', () => {
    expect(plan([...card, 'scripts/x.mjs'])).toEqual({ add: null, remove: [] });
  });
  it('keeps pending when the head cannot be classified', () => {
    for (const files of [null, [], undefined]) expect(plan(files)).toEqual({ add: null, remove: [] });
  });
  it('keeps pending when evidence is unknown, the skip is off, or a pass started', () => {
    expect(plan(card, { ok: false, reason: 'review-unfinished' }).remove).toEqual([]);
    expect(plan(card, {}, { WE_RED_TEAM_SKIP_CARD_ONLY: 'false' }).remove).toEqual([]);
    expect(plan(card, { inFlight: true }).remove).toEqual([]);
    expect(plan(card, { carryConflict: { reason: 'conflicting carry' } }).remove).toEqual([]);
    expect(plan(card, { status: { status: 'finished', result: { status: 'skipped', policy: 'card-only' } } }).remove).toEqual(['red-team:pending']);
    expect(plan(card, { status: { status: 'finished', result: { foldedVerdict: 'changes' } } }).add).toBe('red-team:blocked');
    expect(plan(card, { skipCardOnly: undefined }).remove).toEqual([]);
    for (const status of [undefined, { status: 'finished', result: {} }, { status: 'finished' }, { status: 'finished', result: { status: 'skipped' } }]) expect(plan(card, { status }).remove).toEqual([]);
    expect(plan([' backlog/123-card.md '], {}).remove).toEqual([]);
  });
  it('sync reads the live head files only for a pending label and survives an unreadable read', () => {
    const run = (readPrFiles, movedTo) => {
      const provider = { ensureLabel: vi.fn(), setLabels: vi.fn(), readPrFiles, readPrState: () => ({ headRefOid: movedTo ?? head }) };
      return { plan: syncRedTeamStatusLabels({ ...input, labels: ['red-team:pending'], evidence: { skipCardOnly: true, status: { status: 'finished', result: { status: 'skipped', policy: 'card-only' } } }, live: { headRefOid: head, labels: ['red-team:pending'] }, comments: [], provider }), provider };
    };
    expect(run(() => card).plan.remove).toEqual(['red-team:pending']);
    expect(run(() => { throw Error('gh down'); }).plan.remove).toEqual([]);
    // A throwing head re-check must never let stored card-only evidence drop pending (fail closed, audit probe).
    const recheckThrows = { ensureLabel: vi.fn(), setLabels: vi.fn(), readPrFiles: () => ['scripts/x.mjs'], readPrState: () => { throw Error('gh down'); } };
    const bypassEvidence = { skipCardOnly: true, loopPayload: { findings: { read: { netChangedFiles: ['backlog/1-c.md'], netRenameSources: [], netBasis: { rev: head } } } } };
    expect(syncRedTeamStatusLabels({ ...input, labels: ['red-team:pending'], evidence: bypassEvidence, live: { headRefOid: head, labels: ['red-team:pending'] }, comments: [], provider: recheckThrows }))
      .toEqual({ add: null, remove: [] });
    expect(recheckThrows.setLabels).not.toHaveBeenCalled();
    // Stored card-only evidence never overrides live files that hold code, or a truncated (capped) list.
    const withFiles = readPrFiles => syncRedTeamStatusLabels({ ...input, labels: ['red-team:pending'], evidence: bypassEvidence, live: { headRefOid: head, labels: ['red-team:pending'] }, comments: [],
      provider: { ensureLabel: vi.fn(), setLabels: vi.fn(), readPrFiles, readPrState: () => ({ headRefOid: head }) } });
    expect(withFiles(() => ['scripts/x.mjs']).remove).toEqual([]);
    expect(withFiles(() => Array.from({ length: 3000 }, (_, i) => `backlog/${i}-c.md`)).remove).toEqual([]);
    expect(withFiles(() => ['backlog/1-c.md']).remove).toEqual(['red-team:pending']);
    expect(run(() => ['scripts/x.mjs']).plan.remove).toEqual([]);
    expect(run(() => Array.from({ length: 3000 }, (_, i) => `backlog/${i}-c.md`)).plan.remove).toEqual([]);
    expect(run(() => card, 'b'.repeat(40)).plan).toEqual({ add: null, remove: [], skipped: 'head-moved' });
    expect(run(() => card, 'b'.repeat(40)).provider.setLabels).not.toHaveBeenCalled();
  });
});

it('headFiles path keeps pending when the settings file is unreadable (the default is not proof)', () => {
  const evidence = { skipCardOnly: true, status: { status: 'finished', result: { status: 'skipped', policy: 'card-only' } } };
  const planFor = settingsPath => planRedTeamStatusLabels({ ...input, labels: ['red-team:pending'], comments: [], env: {}, headFiles: ['backlog/1-c.md'], evidence, settingsPath });
  expect(planFor('/nonexistent/red-team.json').remove).toEqual([]);
  expect(planFor(undefined).remove).toEqual(['red-team:pending']);
});

describe('card-only head that bypasses the red-team pass loses a stale pending label (#6733)', () => {
  const card = { findings: { read: { netChangedFiles: ['backlog/8182-card.md'], netRenameSources: [], netBasis: { rev: head } } } };
  const plan = (labels, evidence, env = {}) => planRedTeamStatusLabels({ ...input, labels, comments: [], env, evidence });
  it('removes red-team:pending when the head is proven card-only and nothing is owed', () => {
    expect(plan(['red-team:pending'], { loopPayload: card })).toEqual({ add: null, remove: ['red-team:pending'] });
  });
  it('never removes red-team:blocked on a card-only head', () => {
    expect(plan(['red-team:blocked'], { loopPayload: card })).toEqual({ add: null, remove: [] });
  });
  it.each([['inFlight'], ['scheduled'], ['recorded']])('keeps pending while a pass is %s', key => {
    expect(plan(['red-team:pending'], { loopPayload: card, [key]: true })).toEqual({ add: null, remove: [] });
  });
  it('keeps pending when the card-only skip policy is off (evidence or env)', () => {
    expect(plan(['red-team:pending'], { loopPayload: card }, { WE_RED_TEAM_SKIP_CARD_ONLY: 'false' })).toEqual({ add: null, remove: [] });
    expect(plan(['red-team:pending'], { loopPayload: card, skipCardOnly: false })).toEqual({ add: null, remove: [] });
  });
  const bound = read => ({ findings: { read: { netBasis: { rev: head }, ...read } } });
  it.each([
    ['unreadable net files', bound({ netChangedFiles: [], netRenameSources: [] })],
    ['missing net files', bound({ netRenameSources: [] })],
    ['missing read', {}],
    ['a code file in the diff', bound({ netChangedFiles: ['backlog/1-card.md', 'scripts/x.mjs'], netRenameSources: [] })],
    ['a rename source outside cards', bound({ netChangedFiles: ['backlog/1-card.md'], netRenameSources: ['scripts/old.mjs'] })],
    ['missing rename evidence (audit probe)', bound({ netChangedFiles: ['backlog/1-card.md'] })],
    ['null rename evidence (audit probe)', bound({ netChangedFiles: ['backlog/1-card.md'], netRenameSources: null })],
  ])('keeps pending on %s', (_name, loopPayload) => {
    expect(plan(['red-team:pending'], { loopPayload })).toEqual({ add: null, remove: [] });
  });
  it('audit probe: card-only evidence bound to a different head (historical fallback) never removes pending', () => {
    const older = { findings: { read: { netChangedFiles: ['backlog/8182-card.md'], netRenameSources: [], netBasis: { rev: 'b'.repeat(40) } } } };
    const unbound = { findings: { read: { netChangedFiles: ['backlog/8182-card.md'], netRenameSources: [] } } };
    expect(plan(['red-team:pending'], { loopPayload: older })).toEqual({ add: null, remove: [] });
    expect(plan(['red-team:pending'], { loopPayload: unbound })).toEqual({ add: null, remove: [] });
  });
  it('audit probe: a carry conflict on the evidence keeps pending', () => {
    expect(plan(['red-team:pending'], { loopPayload: card, carryConflict: { reason: 'conflicting carry' } })).toEqual({ add: null, remove: [] });
  });
  it('audit probe: an unreadable policy file (catch-all default) keeps pending; a readable file or recorded skip removes it', () => {
    const planWith = (evidence, settingsPath) => planRedTeamStatusLabels({ ...input, labels: ['red-team:pending'], comments: [], env: {}, evidence, settingsPath });
    expect(planWith({ loopPayload: card }, '/nonexistent/red-team.json')).toEqual({ add: null, remove: [] });
    expect(planWith({ loopPayload: card, skipCardOnly: true }, '/nonexistent/red-team.json')).toEqual({ add: null, remove: ['red-team:pending'] });
    expect(planWith({ loopPayload: card })).toEqual({ add: null, remove: ['red-team:pending'] });
  });
  it('keeps pending when the run evidence is unreadable', () => {
    expect(plan(['red-team:pending'], { ok: false, loopPayload: card })).toEqual({ add: null, remove: [] });
  });
  it('still removes a stale clear label alongside the pending one', () => {
    expect(plan(['red-team:pending', 'red-team:clear'], { loopPayload: card }).remove.sort()).toEqual(['red-team:clear', 'red-team:pending']);
  });
});

describe('stored not-owed pending settlement', () => {
  const fixture = usePolicyFixture(ESC_NOW);
  const stored = () => ({ repo: input.repo, pr: input.pr, head, status: 'finished', result: 'not-owed' });
  const fresh = () => ({ ok: true, scheduled: false, inFlight: false, recorded: false, seatRecorded: false });
  const options = () => ({ ...input, env: { WE_SHARED_RUNS_DIR: join(fixture.root, 'runs') },
    labels: ['review:human', 'red-team:pending'], comments: [], evidence: {},
    storedStatus: stored(), freshEvidence: fresh(), headVerified: true });
  const expected = { add: null, remove: ['red-team:pending'], notOwedSettle: true };

  it.each(['review:human', 'review:changes'])('a pending label on a non-accepted head whose stored status is finished/not-owed is removed (#7453 shape, %s)', verdict => {
    expect(planRedTeamStatusLabels({ ...options(), labels: [verdict, 'red-team:pending'] })).toEqual(expected);
  });
  it('also removes stale clear and accepts a matching fresh status regardless of key order', () => {
    expect(planRedTeamStatusLabels({ ...options(), labels: ['review:human', 'red-team:pending', 'red-team:clear'],
      freshEvidence: { ...fresh(), status: { result: 'not-owed', status: 'finished', head, pr: 42, repo: 'o/n' } } }))
      .toEqual({ ...expected, remove: ['red-team:clear', 'red-team:pending'] });
  });
  const negatives = [
    ['missing status', { storedStatus: undefined }], ['null status', { storedStatus: null }],
    ...['running', 'queued'].map(status => [`status ${status}`, { storedStatus: { ...stored(), status } }]),
    ...['ran', 'failed', { status: 'skipped', policy: 'card-only' }, { priorResult: 'not-owed' }]
      .map(result => [`result ${JSON.stringify(result)}`, { storedStatus: { ...stored(), result } }]),
    ...[['head', 'b'.repeat(40)], ['pr', 43], ['repo', 'other/repo']]
      .map(([key, value]) => [`mismatched ${key}`, { storedStatus: { ...stored(), [key]: value } }]),
    ...[undefined, null, [], {}, 'unknown'].map(freshEvidence => [`fresh ${JSON.stringify(freshEvidence)}`, { freshEvidence }]),
    ...['scheduled', 'inFlight', 'recorded', 'queued', 'carryConflict', 'seatRecorded']
      .map(key => [`fresh ${key}`, { freshEvidence: { ...fresh(), [key]: true } }]),
    ...['scheduled', 'inFlight', 'recorded', 'seatRecorded'].flatMap(key => [undefined, null, 0, 'false']
      .map(value => [`fresh ${key}=${String(value)}`, { freshEvidence: { ...fresh(), [key]: value } }])),
    ['fresh failed', { freshEvidence: { ...fresh(), ok: false } }],
    ['carry key even when null', { freshEvidence: { ...fresh(), carry: null } }],
    ['carried loop', { freshEvidence: { ...fresh(), loopPayload: { carriedFrom: head } } }],
    ['different fresh status', { freshEvidence: { ...fresh(), status: { ...stored(), status: 'running' } } }],
    ['null fresh status', { freshEvidence: { ...fresh(), status: null } }],
    ...['scheduled', 'inFlight', 'recorded', 'queued', 'carryConflict'].map(key => [`evidence ${key}`, { evidence: { [key]: true } }]),
    ['failed evidence', { evidence: { ok: false } }],
    ...['review:accepted', 'advisory:accepted', 'review:pending', 'review:awaiting-advisory']
      .map(label => [`live ${label}`, { labels: ['review:human', 'red-team:pending', label] }]),
    ['no non-accepted verdict', { labels: ['red-team:pending'] }],
    ['unverified head', { headVerified: false }],
  ];
  it.each(negatives)('keeps pending for %s', (_name, overrides) => {
    const plan = planRedTeamStatusLabels({ ...options(), ...overrides });
    expect(plan.add).toBeNull();
    expect(plan.remove).not.toContain('red-team:pending');
    expect(plan.notOwedSettle).toBeUndefined();
  });
  it('keeps blocked and pending together and lets a trusted recorded break win', () => {
    expect(planRedTeamStatusLabels({ ...options(), labels: ['review:human', 'red-team:pending', 'red-team:blocked'] }))
      .toEqual({ add: null, remove: [] });
    expect(planRedTeamStatusLabels({ ...options(), comments: [result(broken)] }))
      .toEqual({ add: 'red-team:blocked', remove: ['red-team:pending'] });
  });
  it('a later accepting queued review re-adds pending after a settlement', () => {
    expect(planRedTeamStatusLabels({ ...options(), labels: ['review:accepted'], evidence: { scheduled: true } }))
      .toEqual({ add: 'red-team:pending', remove: [] });
  });

  const acceptedReviews = [
    ['plain accept', { verdict: { verdict: 'accept' } }],
    ['confirmed prevention', { verdict: { verdict: 'prevention-outstanding' }, findings: { confirm: 'accept' } }],
    ['advisory accept', { verdict: { verdict: 'needs-human', humanRequired: true,
      lenses: ['correctness', 'security'], lensVerdicts: { correctness: 'accept', security: 'accept' }, findings: [] },
    findings: { read: { netBasis: { rev: head } } } }],
  ];
  it.each(acceptedReviews)('keeps pending when the shared owed rule sees %s despite a stored not-owed finish', (_name, loopPayload) => {
    expect(redTeamOwedFor(loopPayload)).toBe(true);
    for (const source of ['evidence', 'freshEvidence']) {
      const base = options();
      expect(planRedTeamStatusLabels({ ...base, [source]: { ...base[source], loopPayload } }))
        .toEqual({ add: null, remove: [] });
    }
  });

  it('an accepted head with no red-team label is held by the drain even without scheduled evidence', () => {
    expect(redTeamEnqueueHold({ repo: input.repo, pr: input.pr, head,
      env: options().env, labels: ['review:accepted'], comments: [], scheduled: false,
      loopPayload: { verdict: { verdict: 'accept' } } }))
      .toMatch(/post-accept red team unknown\(missing\).*no result/);
  });

  it('an accepted head with no red-team label is held by the merge gate without a head-bound result', () => {
    const fixtureCheckApp = 123;
    const gh = vi.fn(() => JSON.stringify({ total_count: 0, check_runs: [] }));
    const redTeamCheck = readRedTeamCheckFact({ repo: input.repo, pr: input.pr, headSha: head, appId: fixtureCheckApp, gh });
    const verdict = evaluatePrGates({ repo: input.repo, num: input.pr, defaultBranch: 'main',
      pr: { number: input.pr, title: 'fixture', body: 'Fixture body', headRefOid: head,
        baseRefName: 'main', labels: ['review:accepted', 'ready-to-merge'], commits: [] },
      redTeamGateSource: 'both', redTeamCheck, pinnedHead: { sha: head },
      gatePaths: { files: ['docs/fixture.md'] },
    }, { write: vi.fn() });
    expect(gh).toHaveBeenCalledTimes(1);
    expect(gh).toHaveBeenCalledWith(['api', `repos/${input.repo}/commits/${head}/check-runs?check_name=red-team&filter=all&per_page=100`], expect.any(Object));
    expect(verdict.ok).toBe(false);
    expect(verdict.results).toContainEqual({ id: 'red-team', status: 'hold', reason: 'no red-team check run on head' });
  });

  function syncFixture() {
    const base = options();
    const state = { headRefOid: head, labels: base.labels };
    const provider = { readPrState: vi.fn(() => state), readComments: vi.fn(() => []),
      readPrFiles: vi.fn(() => ['scripts/fixture.mjs']), ensureLabel: vi.fn(), setLabels: vi.fn() };
    const recheckProvider = { readPrState: vi.fn(() => state), readComments: vi.fn(() => []) };
    const readStoredStatus = vi.fn(stored), readFreshEvidence = vi.fn(fresh);
    const log = vi.fn();
    return { provider, recheckProvider, readStoredStatus, readFreshEvidence, log,
      args: { ...base, live: state, provider, recheckProvider, readStoredStatus, readFreshEvidence,
        readGrantScope: vi.fn(() => null), readCheckClear: vi.fn(() => false), log, settleNotOwed: true } };
  }
  it('settles once only after status/evidence/status and a final head guard', () => {
    const f = syncFixture();
    expect(syncRedTeamStatusLabels(f.args)).toEqual(expected);
    expect(f.readStoredStatus).toHaveBeenCalledTimes(4);
    expect(f.readFreshEvidence).toHaveBeenCalledTimes(2);
    expect(f.readStoredStatus).toHaveBeenCalledWith({ repo: input.repo, pr: input.pr, head, env: f.args.env });
    const statusOrder = f.readStoredStatus.mock.invocationCallOrder;
    const evidenceOrder = f.readFreshEvidence.mock.invocationCallOrder;
    expect(statusOrder[0]).toBeLessThan(evidenceOrder[0]);
    expect(evidenceOrder[0]).toBeLessThan(statusOrder[1]);
    expect(statusOrder[2]).toBeLessThan(evidenceOrder[1]);
    expect(evidenceOrder[1]).toBeLessThan(statusOrder[3]);
    expect(statusOrder[3]).toBeLessThan(f.recheckProvider.readPrState.mock.invocationCallOrder.at(-1));
    expect(f.provider.setLabels).toHaveBeenCalledTimes(1);
    expect(f.provider.setLabels).toHaveBeenCalledWith('o/n', 42, { add: null, remove: ['red-team:pending'] });
  });
  it.each(['no pending', 'opt-in absent', 'only one reader', 'no readers under test'])('never reads settlement evidence or writes with %s', name => {
    const f = syncFixture();
    if (name === 'no pending') f.args.live = { headRefOid: head, labels: ['review:human'] };
    if (name === 'opt-in absent') delete f.args.settleNotOwed;
    if (name === 'only one reader') delete f.args.readFreshEvidence;
    if (name === 'no readers under test') { delete f.args.readFreshEvidence; delete f.args.readStoredStatus; }
    expect(syncRedTeamStatusLabels(f.args).notOwedSettle).toBeUndefined();
    expect(f.readStoredStatus).not.toHaveBeenCalled();
    expect(f.readFreshEvidence).not.toHaveBeenCalled();
    expect(f.provider.setLabels).not.toHaveBeenCalled();
  });
  it.each(['readStoredStatus', 'readFreshEvidence'])('a throwing %s holds pending with a named diagnostic', key => {
    const f = syncFixture();
    f[key].mockImplementation(() => { throw Error('fixture unreadable'); });
    expect(syncRedTeamStatusLabels(f.args).notOwedSettle).toBeUndefined();
    expect(f.provider.setLabels).not.toHaveBeenCalled();
    expect(f.log).toHaveBeenCalledWith(expect.stringContaining('settle-evidence-unreadable'));
  });
  it('holds if the second status read differs from the first', () => {
    const f = syncFixture();
    f.readStoredStatus.mockReturnValueOnce(stored()).mockReturnValue({ ...stored(), status: 'running' });
    expect(syncRedTeamStatusLabels(f.args).notOwedSettle).toBeUndefined();
    expect(f.provider.setLabels).not.toHaveBeenCalled();
  });
  it('rechecks the shared owed rule before writing when a fresh review accepts the same head', () => {
    const f = syncFixture();
    f.readFreshEvidence.mockReturnValueOnce(fresh()).mockReturnValue({ ...fresh(), loopPayload: acceptedReviews[0][1] });
    expect(syncRedTeamStatusLabels(f.args)).toEqual({ add: null, remove: [], skipped: 'settle-changed' });
    expect(f.provider.setLabels).not.toHaveBeenCalled();
  });
  it('checks the head after the initial evidence reads', () => {
    const f = syncFixture();
    f.readFreshEvidence.mockImplementation(() => {
      f.provider.readPrState.mockReturnValue({ headRefOid: 'b'.repeat(40) });
      return fresh();
    });
    expect(syncRedTeamStatusLabels(f.args).skipped).toBe('head-moved');
    expect(f.provider.setLabels).not.toHaveBeenCalled();
  });
  it.each(['review pending', 'running status', 'scheduled evidence', 'different second status',
    'thread throws', 'thread malformed', 'labels missing', 'labels malformed', 'head moved',
    'head moves during evidence', 'head moves during last status', 'final review pending', 'final labels missing',
    'status throws', 'evidence throws'])('pre-write %s refuses the settlement', name => {
    const f = syncFixture();
    const held = { headRefOid: head, labels: ['review:human', 'review:pending', 'red-team:pending'] };
    let skipped = 'settle-changed';
    if (name === 'review pending') f.recheckProvider.readPrState.mockReturnValue(held);
    if (name === 'running status') f.readStoredStatus.mockReturnValueOnce(stored()).mockReturnValueOnce(stored()).mockReturnValue({ ...stored(), status: 'running' });
    if (name === 'scheduled evidence') f.readFreshEvidence.mockReturnValueOnce(fresh()).mockReturnValue({ ...fresh(), scheduled: true });
    if (name === 'different second status') f.readStoredStatus.mockReturnValueOnce(stored()).mockReturnValueOnce(stored()).mockReturnValueOnce(stored()).mockReturnValue({ ...stored(), status: 'running' });
    if (name.startsWith('thread')) {
      skipped = 'thread-unreadable';
      f.recheckProvider.readComments.mockImplementation(() => { if (name === 'thread throws') throw Error('thread down'); return null; });
    }
    if (name.startsWith('labels')) f.recheckProvider.readPrState.mockReturnValue({ headRefOid: head, ...(name === 'labels malformed' ? { labels: {} } : {}) });
    if (name === 'head moved') { skipped = 'head-moved'; f.recheckProvider.readPrState.mockReturnValue({ headRefOid: 'b'.repeat(40) }); }
    if (name.startsWith('head moves during')) {
      skipped = 'head-moved';
      const move = () => f.recheckProvider.readPrState.mockReturnValue({ headRefOid: 'b'.repeat(40) });
      if (name.endsWith('evidence')) f.readFreshEvidence.mockReturnValueOnce(fresh()).mockImplementation(() => { move(); return fresh(); });
      else f.readStoredStatus.mockReturnValueOnce(stored()).mockReturnValueOnce(stored()).mockReturnValueOnce(stored()).mockImplementation(() => { move(); return stored(); });
    }
    if (name === 'final review pending') f.recheckProvider.readPrState.mockReturnValueOnce(f.args.live).mockReturnValue(held);
    if (name === 'final labels missing') f.recheckProvider.readPrState.mockReturnValueOnce(f.args.live).mockReturnValue({ headRefOid: head });
    if (name === 'status throws') f.readStoredStatus.mockReturnValueOnce(stored()).mockReturnValueOnce(stored()).mockImplementation(() => { throw Error('status down'); });
    if (name === 'evidence throws') f.readFreshEvidence.mockReturnValueOnce(fresh()).mockImplementation(() => { throw Error('evidence down'); });
    expect(syncRedTeamStatusLabels(f.args).skipped).toBe(skipped);
    expect(f.provider.setLabels).not.toHaveBeenCalled();
  });
  it('a trusted break appearing in the pre-write thread writes blocked', () => {
    const f = syncFixture();
    f.recheckProvider.readComments.mockReturnValue([result(broken)]);
    expect(syncRedTeamStatusLabels(f.args)).toEqual({ add: 'red-team:blocked', remove: ['red-team:pending'] });
    expect(f.provider.setLabels).toHaveBeenCalledTimes(1);
    expect(f.provider.setLabels).toHaveBeenCalledWith('o/n', 42, { add: 'red-team:blocked', remove: ['red-team:pending'] });
  });
  it('dry-run returns the settlement without writing', () => {
    const f = syncFixture();
    expect(syncRedTeamStatusLabels({ ...f.args, dryRun: true })).toEqual(expected);
    expect(f.provider.setLabels).not.toHaveBeenCalled();
    expect(f.recheckProvider.readPrState).not.toHaveBeenCalled();
  });
});
