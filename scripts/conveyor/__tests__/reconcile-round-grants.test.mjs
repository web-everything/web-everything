import { describe, it, expect, vi } from 'vitest';
// The pass-level case below runs runReconcilePass: no test here reaches GitHub, the host or its policy cache.
vi.mock('node:child_process', async (importOriginal) => ({ ...await importOriginal(), execFileSync: vi.fn() }));
vi.mock('../../lib/gh-throttle.mjs', async (importOriginal) => ({ ...await importOriginal(), execFileSyncThrottled: vi.fn(), runGhSync: vi.fn() }));
vi.mock('../../lib/write-all-sync.mjs', () => ({ writeAllSync: vi.fn(), writeLineSync: vi.fn() }));
vi.mock('../../lib/required-status-checks.mjs', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, getRequiredStatusChecks: vi.fn(() => ({ checks: [...actual.FALLBACK_REQUIRED_STATUS_CHECKS], source: 'fixture' })) };
});
import * as core from '../reconcile-core.mjs';
import { enrichPrsWithStandingRulingGrants, standingRulingScope } from '../standing-ruling-io.mjs';
import * as grants from '../round-extension-mark.mjs';
import { ADVISORY_NOTE_MARKER } from '../advisory-round-count.mjs';
import { buildAdvisoryFixComment } from '../advisory-fix-mark.mjs';
import { CONFLICT_FIX_COMMENT_MARKER } from '../conflict-fix-round-count.mjs';
import { REARM_COMMENT_MARKER } from '../rearm-review.mjs';
import { exitContinueLedger, exitContinueGrantableAt } from '../standing-ruling-mark.mjs';
const bot = { login: 'web-everything' };
const round = () => ({ author: bot, body: REARM_COMMENT_MARKER });
const grant = (by = 1) => ({ author: { login: 'chalbert' }, body: grants.buildRoundExtensionComment({
  repo: 'we', pr: 5169, by, actor: 'chalbert', channel: 'chat', reason: 'finish repair', at: '2026-10-15T10:00Z',
}) });
const sendBack = { id: 'operator', author: { login: 'chalbert' }, createdAt: '2026-10-15T10:00Z',
  body: '🔁 review — changes requested\n\nRecorded by chalbert via chat.\n\nRepair at head aaaaaaa.' };
const end = { author: bot, body: '🔓 conveyor fix-end' };
const plan = (comments, options = {}, over = {}) => core.planReconcile({ reviewTiming: { startAfter: 'ci-green' }, repo: 'we', requiredChecks: ['gate'],
  now: Date.parse('2026-10-15T12:00Z'), roundCap: 6, prs: [{ number: 5169, state: 'OPEN',
    rowsComplete: true, rowsHead: over.headRefOid ?? 'a'.repeat(40),
    headRefName: 'lane/5169-repair', headRefOid: 'a'.repeat(40), mergeStateStatus: 'CLEAN',
    labels: [{ name: 'review:changes' }], statusCheckRollup: [{ name: 'gate', status: 'completed', conclusion: 'success' }],
    comments: [{ body: '🔁 human review — changes requested\n\nRepair the bug.' }, ...comments], ...over }], ...options });

const H = 'a'.repeat(40);
const autoGrant = { id: 'IC_auto', author: bot, createdAt: '2026-10-15T11:00:00Z', body: grants.buildRoundExtensionComment({
  repo: 'we', pr: 5169, by: 1, actor: 'chalbert', channel: 'standing-ruling-auto', reason: 'ruling', at: '2026-10-15T11:00Z',
  standingRuling: 'web-everything/web-everything#5751', head: H, episode: `web-everything/web-everything#5169@${H}:fix:12/10` }) };
const verified = { id: 'web-everything/web-everything#5751', author: 'chalbert', by: 1, maxPerPr: 3,
  repos: ['web-everything/web-everything'], cardOnlyHeads: { [H]: true }, uneditedComments: ['IC_auto'] };

describe('EXIT-CONTINUE-CREDIT anchored lifetime', () => {
  const repo = 'web-everything/web-everything', head2 = 'b'.repeat(40);
  const createdAt = '2026-10-15T11:02:00Z';
  const ledgerText = JSON.stringify({ key: 'review.loop.exit.pr5169', setAt: '2026-10-15 07:00 ET',
    new: { value: `CONTINUE head=${H} repo=${repo}` } });
  const parsed = exitContinueLedger(ledgerText, { pr: 5169 }), row = parsed.firstGrantable;
  const exit = { id: 'IC_exit', author: bot, createdAt, body: grants.buildRoundExtensionComment({
    repo, pr: 5169, by: 1, actor: 'chalbert', channel: 'delegated-exit-ruling', reason: row.value, at: createdAt,
    standingRuling: `${repo}#6000`, head: H, delegate: 'orchestrator',
    exitRuling: { index: row.index, setAt: row.setAt, valueSha256: row.valueSha256 },
    episode: `${repo}#5169@${H}:exit:${row.setAt}:${row.valueSha256}` }) };
  const scope = { exitContinue: { ruling: { id: `${repo}#6000`, author: 'chalbert' }, ledger: parsed,
    uneditedComments: ['IC_exit'], headsOfPr: { [H]: true }, headAtPost: H,
    grantableAt: exitContinueGrantableAt(parsed, { createdAt }) } };
  const spent = () => ({ ...round(), createdAt: '2026-10-15T10:50:00Z' });
  const thread = () => [{ author: bot, body: '🔁 human review — changes requested\n\nRepair the bug.', createdAt: '2026-10-15T10:00:00Z' },
    ...Array.from({ length: 12 }, spent), exit];
  const run = (comments, over = {}) => plan([], { roundCap: 10 }, { comments, standingRuling: scope, ...over });
  it('delegated grant anchors at T3 and frees one round now', () => {
    expect(run(thread()).dispatch[0]).toMatchObject({ kind: 'fix', attempts: 12,
      roundExtensionAnchor: { caps: { fix: 13 } } });
  });
  it.each(['push', 'force-push'])('granted round %s after C+S retains credit and dispatches its final review', kind => {
    const comments = [...thread(), { ...spent(), createdAt: '2026-10-15T11:30:00Z' }];
    const enriched = enrichPrsWithStandingRulingGrants([{ number: 5169, headRefOid: head2, comments }], {
      repo, readRuling: () => null, scope: input => standingRulingScope(input, {
        readRuling: () => null, cardOnly: () => false, unedited: () => ['IC_exit'],
        readExitRuling: () => scope.exitContinue.ruling, readLedger: () => ledgerText,
        now: () => Date.parse('2026-10-15T12:00:00Z'), log: () => {},
        readPrMeta: () => ({ isCrossRepository: false, headRefName: 'fixture', headRefOid: head2 }),
        readActivity: () => [{ activity_type: kind === 'push' ? 'push' : 'force_push', before: H, after: head2, timestamp: '2026-10-15T11:30:00Z' },
          { activity_type: 'push', before: head2, after: H, timestamp: '2026-10-15T10:30:00Z' }],
        belongs: () => true, readForcePushes: () => kind === 'push' ? [] : ['2026-10-15T11:30:00Z'],
      }),
    });
    expect(grants.countGrantedRoundExtensions(comments, { repo, pr: 5169, standingRuling: enriched[0].standingRuling })).toBe(1);
    const result = run(comments, { headRefOid: head2, standingRuling: enriched[0].standingRuling, labels: [{ name: 'review:pending' }] });
    expect(result.dispatch[0]).toMatchObject({ kind: 'review', finalReview: true });
    expect(result.refusals.filter(r => r.kind === 'cap-exhausted')).toEqual([]);
  });
  it('reposting after a spent round frees no second round; T3 cap stays 13', () => {
    const comments = thread();
    comments.pop();
    comments.push({ ...spent(), createdAt: '2026-10-15T10:58:00Z' }, { ...exit, createdAt: '2026-10-15T11:30:00Z' });
    expect(run(comments).refusals[0]).toMatchObject({ kind: 'cap-exhausted', attempts: 13, cap: 13 });
    expect(grants.roundExtensionGrants(comments, { repo, pr: 5169, standingRuling: scope })[0]).toMatchObject({ index: 14, anchorIndex: 13 });
  });
  it('an unreadable pass dispatches no final review; the next readable pass restores it', () => {
    const comments = [...thread(), { ...spent(), createdAt: '2026-10-15T11:30:00Z' }];
    const labels = [{ name: 'review:pending' }];
    expect(run(comments, { labels }).dispatch[0]).toMatchObject({ kind: 'review', finalReview: true });
    const unreadable = { exitContinue: { ...scope.exitContinue, headAtPost: null } };
    const held = run(comments, { labels, standingRuling: unreadable });
    expect(held.dispatch).toEqual([]);
    expect(held.refusals[0]).toMatchObject({ kind: 'cap-exhausted', capKind: 'review' });
    expect(run(comments, { labels }).dispatch[0]).toMatchObject({ kind: 'review', finalReview: true });
  });
  it('card-only PR holding both kinds counts each once', () => {
    expect(grants.countGrantedRoundExtensions([autoGrant, exit], { repo, pr: 5169,
      standingRuling: { ...verified, ...scope } })).toBe(2);
  });
  it('exit dropped by precedence never lowers the main anchored cap', () => {
    const operators = Array.from({ length: 10 }, () => ({ ...grant(), createdAt }));
    const comments = [...thread(), ...operators];
    const main = run(comments, { standingRuling: null });
    expect(run(comments)).toEqual(main);
  });
});

describe('an automatic (standing-ruling) grant frees a round NOW (live #5690)', () => {
  // Twelve rounds spent against a cap of 10: an additive +1 (cap 11) would leave the PR stuck at its limit.
  const over = [...Array.from({ length: 12 }, round), autoGrant];
  it('is anchored at the rounds spent when posted even with the anchor setting off', () => {
    for (const roundExtensionAnchor of [{ value: 'grant', source: 'standard' }, { value: 'off', source: 'repo' }]) {
      expect(plan(over, { roundCap: 10, roundExtensionAnchor }, { standingRuling: verified }).dispatch[0]).toMatchObject({ kind: 'fix', attempts: 12 });
    }
  });
  it('without the verified scope it counts for nothing (cap stays 10)', () => {
    expect(plan(over, { roundCap: 10 }).refusals[0]).toMatchObject({ kind: 'cap-exhausted', attempts: 12, cap: 10 });
  });

  // PR #5758 review: every test above injected `standingRuling` straight into planReconcile, so dropping the pass's
  // enrich call left them green. This runs the PASS, with the real enrich + scope and only the GitHub reads injected.
  describe('through runReconcilePass', () => {
    const snapshot = () => ({ rowsComplete: true, rowsHead: H, number: 5169, state: 'OPEN', headRefName: 'lane/5169-repair', headRefOid: H, baseRefName: 'main',
      mergeStateStatus: 'CLEAN', labels: [{ name: 'review:changes' }], files: [{ path: 'backlog/5169-x.md' }],
      statusCheckRollup: [{ name: 'test', status: 'COMPLETED', conclusion: 'SUCCESS', headSha: H }],
      comments: [{ body: '🔁 human review — changes requested\n\nRepair the bug.' }, ...over] });
    const id = p => p;
    const options = () => ({ repo: 'we', readPrs: () => [snapshot()], readAgents: () => [], enrich: id,
      readRequiredChecks: () => ({ checks: ['test'] }), resolveMainSha: () => null,
      enrichMainRed: prs => ({ prs, mainRedWindows: [] }), enrichAlreadyLanded: id, enrichBaseRef: id, enrichSystemFix: id,
      enrichEscalationBase: id, enrichFixClaims: id, enrichTimeouts: id, enrichReferralHolds: id, enrichLedgerHolds: id,
      enrichRulings: id, enrichScopeBloat: id, enrichCodeQL: id, enrichOwedMainRule: () => {},
      loadMechanicalRoundsSetting: () => ({ value: true, source: 'env' }),
      env: { WE_REVIEW_ROUND_CAP: '10', WE_REVIEW_START_AFTER: 'ci-green' }, now: Date.parse('2026-10-15T12:00:00Z') });
    const reads = { readRuling: () => verified, cardOnly: ({ head }) => head === H, unedited: () => ['IC_auto'] };
    const enrichWith = (deps, seen = []) => (prs, o) => { seen.push(o); return enrichPrsWithStandingRulingGrants(prs,
      { ...o, readRuling: deps.readRuling, scope: a => standingRulingScope(a, deps) }); };

    it('a verified automatic grant reaches planReconcile and frees the round', async () => {
      const { runReconcilePass } = await import('../reconcile-pass.mjs');
      const seen = [];
      const result = runReconcilePass({ ...options(), enrichStandingRulingGrants: enrichWith(reads, seen) });
      expect(seen[0]).toMatchObject({ repo: 'web-everything/web-everything' });
      const row = result.dispatch.find(d => d.prNumber === 5169);
      expect(row, JSON.stringify(result.refusals)).toMatchObject({ kind: 'fix', attempts: 12 });
      expect(row.mode).toBeUndefined();
    });
    // At the cap the pass hands the PR to a takeover (the pass's default round-cap action), never an ordinary round.
    it('without the enrich step, or once the head carries code, the cap holds', async () => {
      const { runReconcilePass } = await import('../reconcile-pass.mjs');
      for (const enrichStandingRulingGrants of [id, enrichWith({ ...reads, cardOnly: () => false })]) {
        const result = runReconcilePass({ ...options(), enrichStandingRulingGrants });
        expect(result.dispatch.find(d => d.prNumber === 5169)).toMatchObject({ kind: 'fix', mode: 'takeover', attempts: 12, cap: 10 });
      }
    });
  });
});

describe('grants anchored to spent rounds', () => {
  it('anchors +1 at eight spent rounds and owes the resulting head a review', () => {
    const comments = [...Array.from({ length: 8 }, round), grant()];
    expect(plan(comments).dispatch[0]).toMatchObject({ kind: 'fix', attempts: 8,
      roundExtensionAnchor: { setting: 'grant', source: 'standard', caps: { fix: 9 } } });
    expect(plan([...comments, round()], {}, { labels: [{ name: 'review:pending' }] }).dispatch[0]).toMatchObject({ kind: 'review' });
    expect(plan([...comments, round()]).refusals[0]).toMatchObject({ kind: 'cap-exhausted', attempts: 9, cap: 9 });
  });
  it('off retains additive caps', () => {
    expect(plan([...Array.from({ length: 8 }, round), grant()], { roundExtensionAnchor: { value: 'off', source: 'repo' } }).refusals[0])
      .toMatchObject({ kind: 'cap-exhausted', attempts: 8, cap: 7,
        roundExtensionAnchor: { setting: 'off', source: 'repo', caps: { fix: 7 } } });
  });
  it('exposes validated grants with thread indexes and clamps their combined budget', () => {
    expect(grants.roundExtensionGrants([grant(5), { ...grant(), author: bot }, grant(5), grant(5)], { repo: 'we', pr: 5169 }))
      .toEqual([{ index: 0, by: 5, at: '2026-10-15T10:00Z' }, { index: 2, by: 5, at: '2026-10-15T10:00Z' }]);
  });
  it('resolves the anchor cascade and fails closed on invalid settings', () => {
    expect(core.resolveRoundExtensionAnchor()).toEqual({ value: 'grant', source: 'standard' });
    expect(core.resolveRoundExtensionAnchor({ platform: { fix: { roundExtensionAnchor: 'off' } } })).toEqual({ value: 'off', source: 'platform' });
    expect(core.resolveRoundExtensionAnchor({ platform: { fix: { roundExtensionAnchor: 'off' } }, repo: { fix: { roundExtensionAnchor: 'grant' } } })).toEqual({ value: 'grant', source: 'repo' });
    expect(core.resolveRoundExtensionAnchor({ env: { WE_FIX_ROUND_EXTENSION_ANCHOR: 'bad' } })).toEqual({ value: 'off', source: 'env-invalid' });
  });
});

describe('open operator send-back past the cap', () => {
  it.each([
    { labels: [{ name: 'review:changes' }, { name: 'review:human' }] },
    { labels: [{ name: 'review:changes' }, { name: 'review-status:awaiting-base' }] },
    { baseRefName: 'lane/base' },
    { statusCheckRollup: [{ name: 'merge-gate', conclusion: 'FAILURE' }] },
    { statusCheckRollup: [{ name: 'review-gate', conclusion: 'FAILURE' }] },
  ])('preserves a gate hold after a review leaves no open defects: %j', over => {
    const comments = [...Array.from({ length: 8 }, round), sendBack, round(), round(),
      { author: bot, body: `${ADVISORY_NOTE_MARKER}\n\n**Verdict:** Accept\n\n**Advisory outcome:** \`accept\`\n\nNet basis: \`${'0'.repeat(40)}..${'a'.repeat(40)}\`` }];
    const p = { comments, headRefOid: 'a'.repeat(40), baseRefName: 'main', ...over };
    expect(core.operatorSendBackRound(p)).toBeNull();
    expect(plan(comments, { roundCapAction: 'takeover', takeoverBudget: 2 }, over).dispatch).toEqual([]);
    // A repository's default branch is not a stacked-base hold.
    expect(core.operatorSendBackRound({ ...p, labels: [], statusCheckRollup: [], baseRefName: 'trunk' },
      { defaultBranch: 'trunk' })).toMatchObject({ sendBackId: 'operator', used: 0 });
  });
  it.each([false, true])('dispatches its directed allowance, prior fixer chance=%s', chance => {
    const result = plan([...Array.from({ length: 8 }, round), sendBack, round(), round()], {}, { headRefOid: (chance ? 'b' : 'a').repeat(40) });
    expect(result.dispatch[0]).toMatchObject({ kind: 'fix', ...(chance ? { mode: 'ruling-not-addressed' } : {}),
      operatorSendBackRound: { sendBackId: 'operator', used: 0, allowance: 1, setting: 'fix.operatorRulingExtraRounds', source: 'standard' },
      why: expect.stringContaining('fix.operatorRulingExtraRounds=1 (source: standard)') });
    expect(plan([...Array.from({ length: 8 }, round), sendBack, round(), round()],
      { cardBatchExtract: true }, { headRefName: 'lane/card-batch-5169' }).dispatch[0])
      .toMatchObject({ kind: 'fix', operatorSendBackRound: { sendBackId: 'operator' } });
  });
  it('refuses after the allowance, with setting zero, or for an impostor', () => {
    const burned = Array.from({ length: 10 }, round);
    for (const result of [plan([...burned, sendBack, round(), round(), end]),
      plan([...burned, sendBack, round(), round()], { operatorRulingExtraRounds: { value: 0, source: 'repo' } }),
      plan([...burned, { ...sendBack, author: bot }])]) {
      expect(result.dispatch).toEqual([]);
      expect(result.refusals[0]).toMatchObject({ kind: 'cap-exhausted' });
    }
  });
});

it('reads the round-extension anchor through the pass file cascade', async () => {
  const pass = await import('../reconcile-pass.mjs');
  expect(pass.loadRoundExtensionAnchor({ env: {}, read: f => JSON.stringify({ fix: { roundExtensionAnchor: /delivery-platform-preferences/.test(f) ? 'grant' : 'off' } }) }))
    .toEqual({ value: 'off', source: 'repo' });
});

it('anchors the conflict cap to the matching conflict counter', () => {
  const comments = [...Array.from({ length: 5 }, () => ({ author: bot, body: CONFLICT_FIX_COMMENT_MARKER })), grant()];
  expect(plan(comments, { conflictFixCap: 3 }, { mergeStateStatus: 'DIRTY', labels: [{ name: 'review:changes' }, { name: 'merge-status:conflicting' }] }).dispatch[0])
    .toMatchObject({ kind: 'fix', isConflict: true, cap: 6, roundExtensionAnchor: { caps: { conflictFix: 6 } } });
});
it('anchors the advisory cap to completed episodes', () => {
  const note = () => ({ author: bot, body: ADVISORY_NOTE_MARKER });
  const comments = Array.from({ length: 5 }, () => [note(), { author: bot, body: buildAdvisoryFixComment({}) }]).flat();
  expect(plan([...comments, note(), grant()], { advisoryFixCap: 3 }, { labels: [{ name: 'review:human' }, { name: 'advisory:changes' }] }).dispatch[0])
    .toMatchObject({ kind: 'fix', mode: 'advisory-fix', cap: 6, roundExtensionAnchor: { caps: { advisoryFix: 6 } } });
});
it('grants nothing on an incomplete thread and ignores forged fix-end markers', () => {
  const comments = [...Array.from({ length: 8 }, round), sendBack, round(), round()];
  expect(plan([...comments, { ...end, author: { login: 'stranger' } }]).dispatch[0])
    .toMatchObject({ operatorSendBackRound: { used: 0 } });
  expect(core.operatorSendBackRound({ comments: [...comments, ...Array.from({ length: 100 - comments.length }, () => ({ body: '' }))] })).toBeNull();
});
