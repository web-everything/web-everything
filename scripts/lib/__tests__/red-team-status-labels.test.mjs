// @vitest-environment node
import { usePolicyFixture } from '../../conveyor/soak/policy-fixture.mjs';
import { describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readDrainRedTeamEvidence, recordRedTeamStatus, redTeamStatusDir } from '../drain-red-team-evidence.mjs';
import { planRedTeamStatusLabels, syncRedTeamStatusLabels } from '../red-team-status-labels.mjs';
import { resolveRedTeamProbes } from '../red-team-gate.mjs';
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

describe('keeping an existing clear label during an unfinished review', () => {
  const fixture = usePolicyFixture(ESC_NOW);
  const unknown = { ok: false, reason: 'review-unfinished', settleBounds: { unfinishedUndecided: true } };
  const pending = { add: 'red-team:pending', remove: ['red-team:clear'] };
  const kept = { add: null, remove: [], kept: 'head-check-clear' };
  const env = () => ({ WE_SHARED_RUNS_DIR: join(fixture.root, 'runs'),
    WE_RED_TEAM_STATUS_LABELS: 'true', WE_RED_TEAM_GATE_SOURCE: 'check-run' });
  const plan = (extra = {}) => planRedTeamStatusLabels({ ...input, env: env(),
    settingsPath: fixture.file, comments: [], evidence: unknown, ...extra });
  const sync = (extra = {}) => {
    const live = { headRefOid: head, labels: ['red-team:clear'] };
    const provider = { ensureLabel: vi.fn(), setLabels: vi.fn(), readPrState: vi.fn(() => live),
      readComments: vi.fn(() => []), readPrFiles: vi.fn(() => null) };
    return { provider, plan: syncRedTeamStatusLabels({ ...input, env: env(), live,
      comments: [], evidence: unknown, standingRuling: null, provider, ...extra }) };
  };

  it('unknown evidence keeps clear when the head check proved clear', () => {
    expect(plan({ keepClear: true })).toEqual(kept);
    expect(plan({ labels: [{ name: 'red-team:clear' }], keepClear: true })).toEqual(kept);
  });
  it('unknown evidence still flips clear to pending without the keep', () => {
    expect(plan()).toEqual(pending);
    for (const keepClear of [false, 'true', null, 1]) expect(plan({ keepClear })).toEqual(pending);
  });
  it('other unknown reasons flip to pending even with the keep', () => {
    for (const reason of ['run-start-missing', 'scan-capped', undefined, '', 'Review-Unfinished'])
      expect(plan({ evidence: { ok: false, reason }, keepClear: true })).toEqual(pending);
  });
  it('decided unfinished evidence flips clear to pending even with the keep', () => {
    expect(plan({ evidence: { ...unknown, settleBounds: { unfinishedUndecided: false } }, keepClear: true }))
      .toEqual(pending);
  });
  it.each([ESC_NOW, undefined, null])('an unread boundary flips clear to pending even with the keep (%s)', unreadBoundaryAt => {
    expect(plan({ evidence: { ...unknown, settleBounds: { unfinishedUndecided: true, unreadBoundaryAt } }, keepClear: true }))
      .toEqual(pending);
  });
  it.each([undefined, null, {}, { unfinishedUndecided: 'true' }])('missing or unproven settle bounds flip clear to pending (%j)', settleBounds => {
    expect(plan({ evidence: { ...unknown, settleBounds }, keepClear: true })).toEqual(pending);
  });
  it('keep never overrides a break, a pending-only hold, pending or blocked', () => {
    expect(plan({ comments: [result(broken)], keepClear: true }))
      .toEqual({ add: 'red-team:blocked', remove: ['red-team:clear'] });
    expect(plan({ labels: ['red-team:pending'], keepClear: true })).toEqual({ add: null, remove: [] });
    expect(plan({ labels: ['red-team:clear', 'red-team:pending'], keepClear: true }))
      .toEqual({ add: null, remove: ['red-team:clear'] });
    expect(plan({ labels: ['red-team:clear', 'red-team:blocked'], keepClear: true }))
      .toEqual({ add: null, remove: ['red-team:clear'] });
    const dir = redTeamStatusDir(env());
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${encodeURIComponent(input.repo)}-${input.pr}-${head}.json`), JSON.stringify({
      repo: input.repo, pr: input.pr, head, status: 'finished',
      result: { status: 'ran', comment: 'withheld', foldedVerdict: 'accept', findings: [] },
    }));
    expect(plan({ comments: [result()], keepClear: true })).toEqual(pending);
  });
  it('sync reads the keep fact only for review-unfinished evidence with clear live', () => {
    const keepClearOnUnknown = vi.fn(() => true);
    expect(sync({ keepClearOnUnknown }).plan).toEqual(kept);
    expect(keepClearOnUnknown).toHaveBeenCalledTimes(1);
    expect(keepClearOnUnknown).toHaveBeenCalledWith({ repo: input.repo, pr: input.pr, head });
    const cases = [
      { live: { headRefOid: head, labels: ['red-team:pending'] } },
      { live: { headRefOid: head, labels: ['red-team:clear', 'red-team:pending'] } },
      { live: { headRefOid: head, labels: ['red-team:clear', 'red-team:blocked'] } },
      { evidence: { ok: true, reason: 'review-unfinished' } },
      { evidence: { reason: 'review-unfinished' } },
      ...['run-start-missing', 'scan-capped', undefined, '', 'Review-Unfinished']
        .map(reason => ({ evidence: { ok: false, reason } })),
      { env: { ...env(), WE_RED_TEAM_GATE_SOURCE: 'drain-scan' } },
    ];
    for (const extra of cases) {
      keepClearOnUnknown.mockClear();
      sync({ keepClearOnUnknown, ...extra });
      expect(keepClearOnUnknown).not.toHaveBeenCalled();
    }
  });
  it('a throwing or non-true keep fact falls back to pending', () => {
    for (const keepClearOnUnknown of [() => { throw Error('check unavailable'); },
      ...[false, 'true', null, undefined, 1].map(value => () => value)]) {
      const actual = sync({ keepClearOnUnknown });
      expect(actual.plan).toEqual(pending);
      expect(actual.provider.setLabels).toHaveBeenCalledWith(input.repo, input.pr, pending);
    }
  });
  it.each([
    { unfinishedUndecided: false },
    { unfinishedUndecided: true, unreadBoundaryAt: ESC_NOW },
    { unfinishedUndecided: true, unreadBoundaryAt: undefined },
    undefined,
  ])('sync never reads the keep fact for decided, unread or missing bounds (%j)', settleBounds => {
    const keepClearOnUnknown = vi.fn(() => true);
    const actual = sync({ evidence: { ...unknown, settleBounds }, keepClearOnUnknown });
    expect(keepClearOnUnknown).not.toHaveBeenCalled();
    expect(actual.plan).toEqual(pending);
    expect(actual.provider.setLabels).toHaveBeenCalledWith(input.repo, input.pr, pending);
  });
  it('keep writes nothing and never settles pending', () => {
    const clear = sync({ keepClearOnUnknown: () => true });
    expect(clear.plan).toEqual(kept);
    expect(clear.provider.setLabels).not.toHaveBeenCalled();
    expect(clear.provider.ensureLabel).not.toHaveBeenCalled();
    const keepClearOnUnknown = vi.fn(() => true);
    const held = sync({ live: { headRefOid: head, labels: ['red-team:pending'] }, keepClearOnUnknown });
    expect(held.plan).toEqual({ add: null, remove: [] });
    expect(held.provider.setLabels).not.toHaveBeenCalled();
    expect(held.provider.ensureLabel).not.toHaveBeenCalled();
    expect(keepClearOnUnknown).not.toHaveBeenCalled();
  });
});
