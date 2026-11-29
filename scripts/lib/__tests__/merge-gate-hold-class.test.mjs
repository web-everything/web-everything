import { HEAD, workflowRow, workflowEvidence } from '../../conveyor/soak/fixtures/workflow-edit-protection.mjs';
// @vitest-environment node
import { completeCheckRows } from './helpers/complete-check-rows.mjs';
import { isCandidacyHold, deferCandidacyHoldsOnPrEvent, loadMergeGateHoldSetting, excusePrMergeGateHolds } from '../merge-gate-hold-class.mjs';
import { formatPrResult, workflowEditFact } from '../merge-gate-ci.mjs';
import { runDraftPromotionStep } from '../../conveyor/draft-promotion-loop.mjs';
import { readReviewCiGate, readReviewHeadAndLabels } from '../review-ci-gate-io.mjs';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parsePrResultTable as rawParse, classifyMergeGateHold, excuseMergeGateRows, resolveMergeGateHoldSetting, readMergeGateVerdict } from '../merge-gate-hold-class.mjs';
import { runReconcilePass } from '../../conveyor/reconcile-pass.mjs';
import { defaultReadHeadCheckState } from '../../operations/promote-draft-pr-dispatch.mjs';

import * as holdClass from '../merge-gate-hold-class.mjs';
import { readCurrentMainFreeze } from '../../conveyor/await-verify-pass.mjs';
import { reviewHoldGatesOnlyRed } from '../../conveyor/reconcile-core.mjs';
import { realRequiredFailures } from '../../conveyor/exhausted-retry.mjs';
import { summarize } from '../check-state-predicate.mjs';
import { GATE_IDS } from '../merge-gate-inventory.mjs';

// Real merge-gate tables list the whole gate inventory; abridged fixtures are completed with passing rows so they
// stay readable. Raw (incomplete) tables are exercised through rawParse and must be refused.
const complete = log => {
  const out = [];
  let seen = null;
  const flush = () => { if (seen) for (const id of GATE_IDS) if (!seen.has(id)) out.push(`  pass              ${id.padEnd(22)} fixture`); seen = null; };
  for (const line of String(log).split('\n')) {
    const bare = line.replace(/^\d{4}-\d\d-\d\dT\S+\s/, '');
    if (/^#\d+:|^merge-gate:/.test(bare)) flush();
    if (/^#\d+: (PASS|HOLD)\s*$/.test(bare)) seen = new Set();
    else if (seen) { const m = /^  (\S+)\s+(\S+)/.exec(bare); if (m) seen.add(m[2]); }
    out.push(line);
  }
  flush();
  return out.join('\n');
};
const parsePrResultTable = (log, n) => rawParse(complete(log), n);
const log4965Raw = `2026-10-12T09:49:30.3934630Z #4965: HOLD
2026-10-12T09:49:30.3936795Z   hold              candidate-label        no "ready-to-merge" label — the drain never considers it
2026-10-12T09:49:30.3938131Z   hold              producer-certified     not AI-generated, no ready-to-merge label, not human-cleared
2026-10-12T09:49:30.3939344Z   pass              default-base           base main vs main
2026-10-12T09:49:30.3946148Z   hold              review-hold-labels     unsatisfied review hold label without review:accepted
2026-10-12T09:49:30.3950221Z   hold              review-acceptance      park: human-gated (review:human) — only a human may clear it [...]
2026-10-12T09:49:30.3953575Z   hold              test-gaming            test-gaming suspected: tests-removed: ...
2026-10-12T09:49:30.3956372Z   pass              red-main-freeze        no freeze (ops/red-main-freeze:red-main-freeze.json + ci.yml@main)
2026-10-12T09:49:30.3959386Z   hold              ledger                 labels: labels hold
2026-10-12T09:49:30.3959878Z merge-gate: HOLD — held`;
// Positive fixture: producer-format green main-CI diagnostic plus the incident table.
const log5008 = `main CI (ci.yml@main): green
#5008: HOLD
  pass              candidate-label        ready-to-merge present
  hold              red-main-freeze        main is RED (freeze: manual freeze: merge-queue switch: ruleset apply (operator go 2026-10-12))
  pass              ledger                 labels: labels clear (ledger not consulted)
merge-gate: HOLD — held`;
const log4965 = complete(log4965Raw);
const candidacy = complete(log4965Raw.split('\n').filter(l => !l.includes('test-gaming')).join('\n'));
const candidacyWithCodeqlHold = candidacy.replace(/^(  )pass(\s+codeql\s)/m, '$1hold$2');
const sha = 'a'.repeat(40);
const row = { name: 'merge-gate', id: 123, status: 'COMPLETED', conclusion: 'FAILURE' };
const green = { name: 'test', status: 'COMPLETED', conclusion: 'SUCCESS' };
const verdict = (log = candidacy) => ({ ...parsePrResultTable(log, log.includes('#5008') ? 5008 : 4965), head_sha: sha, completed_at: '2026-10-12T11:56:08Z' });
const classify = (results, extra = {}) => classifyMergeGateHold({ results, prLabels: ['review:pending'], ...extra });
const opts = (extra = {}) => ({ prNumber: 4965, headSha: sha, labels: ['review:pending'], setting: { value: 'on' }, readVerdict: () => verdict(), ...extra });

describe('strict job table parser', () => {
  it('parses the real #4965 excerpt', () => expect(parsePrResultTable(log4965, 4965)).toMatchObject({ num: 4965, ok: false, results: expect.arrayContaining([{ status: 'hold', id: 'ledger', reason: 'labels: labels hold' }]) }));
  it.each([log4965.replace('candidate-label', 'unknown-gate'), log4965.replace('hold              candidate', 'mystery           candidate'), log4965.replace('producer-certified', 'candidate-label'), log4965.replace('#4965: HOLD', '#4965: PASS')])('rejects malformed or contradictory evidence', log => expect(parsePrResultTable(log, 4965).error).toBeTruthy());
  it('rejects a later table whose footer is missing and rejects incomplete later tables', () => {
    expect(parsePrResultTable(`${log4965}\n#4965: PASS\n  pass ledger clear`, 4965).error).toBeTruthy();
    expect(parsePrResultTable(`${candidacy}\n#4965: HOLD`, 4965).error).toBeTruthy();
  });
});
describe('all matching PR tables fail closed', () => {
  // Full-inventory tables like the real job log: every gate listed, `over` overrides [status, reason] per gate.
  const table = (num, head, over = {}) => [`#${num}: ${head}`, ...GATE_IDS.map(id => {
    const [status, reason] = over[id] ?? ['pass', 'ok'];
    return `  ${status.padEnd(17)} ${id.padEnd(22)} ${reason}`;
  })].join('\n');
  const security = table(7, 'HOLD', { codeql: ['hold', 'CodeQL failed'] });
  const review = table(7, 'HOLD', { 'review-acceptance': ['hold', 'human-only: x'] });
  const footer = '\nmerge-gate: HOLD — held';
  const read = log => ({ ...rawParse(log, 7), head_sha: sha });
  const excuse = log => excuseMergeGateRows([row], opts({ prNumber: 7, readVerdict: () => read(log) }));
  it.each([[security, review], [review, security]])('keeps CodeQL visible and red whichever table comes first', (first, second) => {
    const log = `${first}\n${second}${footer}`;
    const parsed = read(log);
    expect(parsed).toMatchObject({ ok: false, results: expect.arrayContaining([{ status: 'hold', id: 'codeql', reason: 'CodeQL failed' }]) });
    expect(parsed.results).toHaveLength(2 * GATE_IDS.length);
    expect(classify(parsed.results).excused).toBe(false);
    expect(excuse(log)).toEqual({ rows: [row], excused: false });
  });
  it.each(['#7: HOLD\n  bad row', '#7: MAYBE\n  hold review-acceptance x', '#7: HOLD extra\n  hold review-acceptance x', '#7: HOLD', '#7: PASS\n  hold review-acceptance x', `${review}\n  hold review-acceptance duplicate`])('rejects a malformed second table: %s', second => {
    const log = `${review}\n${second}${footer}`;
    expect(read(log).error).toBeTruthy();
    expect(excuse(log)).toEqual({ rows: [row], excused: false });
  });
  it('refuses a review-only table that lacks the full gate inventory (round 3)', () => {
    const partial = '#7: HOLD\n  hold               review-acceptance      human-only: x';
    expect(read(`${partial}${footer}`).error).toMatch(/incomplete verdict table.*codeql/);
    expect(excuse(`${partial}${footer}`)).toEqual({ rows: [row], excused: false });
    // one complete table does not rescue a second partial one
    expect(read(`${review}\n${partial}${footer}`).error).toMatch(/incomplete verdict table/);
    // every gate except codeql: the missing evidence alone keeps it held
    const noCodeql = review.split('\n').filter(l => !l.includes(' codeql ')).join('\n');
    expect(read(`${noCodeql}${footer}`).error).toMatch(/missing gates: codeql/);
  });
  it('keeps matching rows across a complete other-PR table and validates other tables strictly', () => {
    const other = table(8, 'PASS');
    const log = `${review}\n${other}\n${review}${footer}`;
    expect(read(log)).toMatchObject({ ok: false });
    expect(read(log).results).toHaveLength(2 * GATE_IDS.length);
    expect(excuse(log).excused).toBe(true);
    expect(read(`${log}\n${table(7, 'HOLD', { codeql: ['hold', 'failed'] })}`).error).toBeTruthy();
    // an injected other-PR header must not hide our blocking rows (historical unescaped logs)
    const injected = `${review.split('\n').slice(0, 3).join('\n')}\n#8: HOLD\n  hold              codeql                 CodeQL failed\n${review.split('\n').slice(3).join('\n')}${footer}`;
    expect(read(injected).error).toBeTruthy();
    expect(excuse(injected)).toEqual({ rows: [row], excused: false });
    expect(read(`${review}\n#8: HOLD\n  malformed other PR row\n${review}${footer}`).error).toBeTruthy();
  });
  it('still excuses a single complete review-only table', () => {
    expect(excuse(`${review}${footer}`)).toMatchObject({ excused: true, rows: [{ conclusion: 'SUCCESS' }] });
  });
  it('accepts only all-PASS tables as ok; any red main-CI line anywhere clears mainCiGreen (round 3)', () => {
    const pass = table(7, 'PASS');
    const green = 'main CI (ci.yml@main): green', red = 'main CI (ci.yml@main): RED since bbbbbbbbb';
    expect(read(`${green}\n${pass}\n${red}\n${pass}`)).toHaveProperty('error');
    expect(read(`${green}\n${pass}\n${pass}`)).toMatchObject({ ok: true, mainCiGreen: true });
    expect(read(`${green}\n${review}\n${review}${footer}`)).toMatchObject({ ok: false, mainCiGreen: true });
    // a red line after another PR's table, before or after ours, or after the footer
    for (const log of [`${green}\n${red}\n${review}\n${table(8, 'PASS')}${footer}`, `${green}\n${review}${footer}\n${red}`, `${red}\n${green}\n${review}${footer}`]) {
      expect(read(log).mainCiGreen).toBe(false);
    }
  });
  it('rejects a late row with an unknown status word (red-team break)', () => {
    for (const late of ['  unknown           codeql                 security check failed', ' unknown codeql failed', 'FAILED codeql']) {
      const log = `${review}${footer}\n${late}`;
      expect(read(log).error).toMatch(/after the merge-gate footer/);
      expect(excuse(log)).toEqual({ rows: [row], excused: false });
    }
  });
  it('fails closed on a post-footer gate-shaped row with an unrecognised status token (operator send-back)', () => {
    // review-acceptance held, every other gate passing, then the HOLD footer, then a malformed security row.
    for (const late of [' unknown codeql security check failed', 'fail-closed codeql security check failed']) {
      const log = `${review}${footer}\n${late}`;
      expect(read(log).error).toMatch(/after the merge-gate footer/);
      expect(excuse(log)).toEqual({ rows: [row], excused: false });
    }
    // Both the status token and the gate id unrecognised: only the table's own row shape gives it away.
    for (const late of ['  unknown           new-gate               security check failed', '  unknown new-gate failed', `runner diagnostic\n  mystery  future-gate  failed`]) {
      const log = `${review}\n${table(8, 'PASS')}${footer}\n${late}`;
      expect(read(log).error).toMatch(/after the merge-gate footer/);
      expect(excuse(log)).toEqual({ rows: [row], excused: false });
    }
    // Plain diagnostics after the footer stay noise, so the sole review-only HOLD is still excused.
    expect(read(`${review}${footer}\nrunner diagnostic\nPost job cleanup finished`).ok).toBe(false);
    expect(excuse(`${review}${footer}\nrunner diagnostic\nPost job cleanup finished`).excused).toBe(true);
  });
  it('refuses blocking rows moved under a forged other-PR header with padded inventories (round audit)', () => {
    const own = table(7, 'HOLD', { 'review-acceptance': ['hold', 'human-only: x'] });
    const forged = table(8, 'HOLD', { 'test-gaming': ['hold', 'test-gaming suspected'] });
    for (const log of [`${own}\n${forged}${footer}`, `${forged}\n${own}${footer}`]) {
      expect(read(log).error).toMatch(/ambiguous evidence/);
      expect(excuse(log)).toEqual({ rows: [row], excused: false });
    }
  });
  it('rejects late rows even when another PR header sits between the table and the footer', () => {
    const other = table(8, 'PASS');
    const late = '  hold              codeql                 security check failed';
    for (const log of [`${review}\n${other}${footer}\n${late}`, `${review}\n${other}${footer}\nrunner diagnostic\n${late.trim()}`]) {
      expect(read(log).error).toMatch(/after the merge-gate footer/);
      expect(excuse(log)).toEqual({ rows: [row], excused: false });
    }
  });
  it('rejects gate rows after the footer (round 3 audit)', () => {
    const late = '  hold              codeql                 CodeQL failed';
    for (const log of [`${review}${footer}\n${late}`, `${review}${footer}\n\n${late}`, `${review}${footer}\nrunner diagnostic\n${late}`, `${review}${footer}\nrunner diagnostic\n${late.trim()}`, `${review}${footer}\n  hold codeql`, `${review}${footer}\nrunner diagnostic\nhold codeql`, `${review}${footer}\nnote: codeql hold`]) {
      expect(read(log).error).toMatch(/after the merge-gate footer/);
      expect(excuse(log)).toEqual({ rows: [row], excused: false });
    }
  });
  it('rejects a footer that sits between tables (truncated later invocation)', () => {
    const log = `${review}${footer}\nmain CI (ci.yml@main): green\n${review}`;
    expect(read(log).error).toBeTruthy();
    expect(excuse(log)).toEqual({ rows: [row], excused: false });
  });
});
describe('hold classification', () => {
  it('excuses candidacy only', () => expect(classify(verdict().results)).toMatchObject({ excused: true, kind: 'candidacy' }));
  it('keeps test-gaming real', () => expect(classify(verdict(log4965).results)).toMatchObject({ excused: false, kind: 'real' }));
  it.each(['codeql', 'test-gaming'])('never excuses a failing %s alongside review holds and a passing duplicate', id => {
    expect(classify([
      { id, status: 'hold', reason: 'security failed' },
      { id: 'review-acceptance', status: 'hold', reason: 'human-only: x' },
      { id, status: 'pass', reason: 'clear' },
    ])).toMatchObject({ excused: false, kind: 'real', others: [{ id, status: 'hold', reason: 'security failed' }] });
  });
  it.each(['codeql', 'default-base', 'manifest-baseline', 'non-empty-body', 'duplicate-id-on-main', 'couple-whole', 'blocked-by'])('keeps %s real', id => expect(classify([{ id, status: 'hold', reason: 'blocked' }]).excused).toBe(false));
  it('never excuses fail-closed or a current candidate', () => {
    expect(classify([{ id: 'candidate-label', status: 'fail-closed' }]).excused).toBe(false);
    expect(classify(verdict().results, { prLabels: [{ name: 'ready-to-merge' }] }).excused).toBe(false);
  });
  it.each([['labels: labels hold', true], ['ledger unavailable', false]])('ledger authority %s', (reason, excused) => expect(classify([{ id: 'ledger', status: 'hold', reason }]).excused).toBe(excused));
  it.each([[{ frozen: false, publishedAt: '2026-10-12T12:49:46.432Z' }, true], [{ frozen: true }, false], [{ error: 'unreadable' }, false], [{ frozen: false, publishedAt: '2026-10-12T10:00:00Z' }, false]])('stale shared freeze %j', (freeze, excused) => expect(classify(verdict(log5008).results, { freeze, mainCiGreen: true, verdictCompletedAt: '2026-10-12T11:56:08Z' })).toMatchObject({ excused, kind: excused ? 'stale-freeze' : 'real' }));
  it('main CI red is real; combined candidacy + stale freeze is identified', () => {
    const extra = { freeze: { frozen: false, publishedAt: '2026-10-12T12:49:46.432Z' }, mainCiGreen: true, verdictCompletedAt: '2026-10-12T11:56:08Z' };
    expect(classify([{ id: 'red-main-freeze', status: 'hold', reason: 'main is RED' }], extra).excused).toBe(false);
    expect(classify([...verdict().results.filter(r => r.id !== 'red-main-freeze'), ...verdict(log5008).results.filter(r => r.status === 'hold')], extra).kind).toBe('candidacy+stale-freeze');
  });
});
describe('settings and row evidence', () => {
  it('resolves all layers and fails closed on any invalid layer', () => {
    expect(resolveMergeGateHoldSetting({ platform: {}, repo: {}, env: {} })).toEqual({ value: 'on', source: 'standard' });
    expect(resolveMergeGateHoldSetting({ platform: {}, repo: {}, env: { MERGE_GATE_CANDIDACY_HOLD_IS_NOT_CI_FAILURE: 'off' } })).toEqual({ value: 'off', source: 'env' });
    expect(resolveMergeGateHoldSetting({ platform: { mergeGate: { candidacyHoldIsNotCiFailure: 'bad' } }, repo: {}, env: {} })).toMatchObject({ value: 'off', why: expect.stringContaining('invalid') });
    expect(resolveMergeGateHoldSetting({ platform: { mergeGate: { candidacyHoldIsNotCiFailure: 'off' } }, repo: { mergeGate: { candidacyHoldIsNotCiFailure: 'on' } }, env: {} }).source).toBe('repo');
  });
  it.each([{ setting: { value: 'off' } }, { readVerdict: () => ({ error: 'no log' }) }, { headSha: 'b'.repeat(40) }, { prNumber: 5000 }, { readVerdict: () => { throw Error('read failed'); } }])('preserves red on missing authority %j', extra => expect(excuseMergeGateRows([row], opts(extra)).rows).toEqual([row]));
  it('replaces only latest merge-gate and retains other red checks', () => {
    const badTest = { ...green, conclusion: 'FAILURE' };
    const out = excuseMergeGateRows([{ ...row, id: 122 }, row, badTest], opts());
    expect(out.rows).toEqual([{ ...row, conclusion: 'SUCCESS', mergeGateHoldExcused: { kind: 'candidacy', holds: expect.any(Array), jobId: 123 } }, badTest]);
    expect(excuseMergeGateRows([{ ...row, status: 'completed', conclusion: 'failure' }], opts()).rows[0].conclusion).toBe('success');
  });
  it('never reads a superseded failure', () => {
    const readVerdict = vi.fn();
    excuseMergeGateRows([row, { ...row, id: 124, conclusion: 'SUCCESS' }], opts({ readVerdict }));
    expect(readVerdict).not.toHaveBeenCalled();
  });
  it('reads an ANSI-coloured log exactly like its plain form and refuses other escapes', () => {
    const colour = candidacyWithCodeqlHold.replace(/^(  )(hold)(\s+codeql\s)/m, '$1\u001b[31m$2\u001b[0m$3');
    const job = JSON.stringify({ head_sha: sha, completed_at: '2026-10-12T11:56:08Z' });
    const read = log => readMergeGateVerdict({ repo: 'o/r', jobId: Math.random(), prNumber: 4965, cache: new Map(),
      runGh: args => args.at(-1).endsWith('/logs') ? log : job });
    expect(read(colour)).toEqual(read(candidacyWithCodeqlHold));
    expect(read(candidacy + '\u001b]0;x\u0007')).toMatchObject({ error: expect.stringContaining('escape') });
    expect(read(candidacyWithCodeqlHold.replace(/^(  )(hold)(\s+codeql\s)/m, '$1$2$3\u001b[2K'))).toMatchObject({ error: expect.stringContaining('escape') });
  });
  it('reads and caches immutable job evidence with throttled gh', () => {
    const runGh = vi.fn(args => args.at(-1).endsWith("/logs") ? candidacy : JSON.stringify({ head_sha: sha, completed_at: '2026-10-12T11:56:08Z' }));
    const cache = new Map();
    const options = { repo: 'owner/repo', jobId: 123, prNumber: 4965, runGh, cache };
    expect(readMergeGateVerdict(options)).toMatchObject({ num: 4965, head_sha: sha });
    readMergeGateVerdict(options);
    expect(runGh).toHaveBeenCalledTimes(2);
    expect(runGh.mock.calls[0][1].throttle.op).toBe('merge-gate-verdict');
  });
});
const identity = x => x;
function plan({ setting = 'on', draft = false, testRed = false, readVerdict = () => verdict(), ...extra } = {}) {
  return runReconcilePass({ env: { WE_REVIEW_START_AFTER: 'ci-green' }, readPrs: () => [{ number: 4965, headRefOid: sha, headRefName: 'lane/4965-example', baseRefName: 'main', labels: [{ name: 'review:pending' }], comments: [], rowsComplete: true, rowsHead: sha, isDraft: draft, statusCheckRollup: [row, { ...green, conclusion: testRed ? 'FAILURE' : 'SUCCESS' }] }],
    readAgents: () => [], enrich: identity, readRequiredChecks: () => ({ checks: ['test', 'merge-gate'] }), readChecks: () => [row, green],
    readMergeGateVerdict: readVerdict, readFreeze: () => ({ error: 'not needed' }), mergeGateSetting: { value: setting },
    enrichMainRed: prs => ({ prs, mainRedWindows: [] }),
    ...Object.fromEntries(['enrichAlreadyLanded', 'enrichBaseRef', 'enrichSystemFix', 'enrichEscalationBase', 'enrichFixClaims', 'enrichTimeouts', 'enrichReferralHolds', 'enrichLedgerHolds', 'enrichRulings', 'enrichScopeBloat', 'enrichCodeQL', 'enrichMechanicalRound', 'enrichOwedMainRule'].map(k => [k, identity])),
    resolveMainSha: () => null, readPriority: () => null, ...extra });
}
describe('reconcile planner and fresh promotion', () => {
  it('off no longer plans ci-heal for a review-only hold (admission refuses); on owes review', () => {
    expect(plan({ setting: 'off' }).dispatch.some(d => d.kind === 'ci-heal')).toBe(false);
    const after = plan();
    expect(after.dispatch.some(d => d.kind === 'ci-heal')).toBe(false);
    expect(after.dispatch.some(d => d.kind === 'review')).toBe(true);
  });
  it('promotes a candidacy-held draft', () => expect(plan({ draft: true }).dispatch.some(d => d.kind === 'promote-draft')).toBe(true));
  it('keeps real CI failure red (#5020): a failing test check still plans ci-heal', () => expect(plan({ testRed: true }).dispatch.some(d => d.kind === 'ci-heal')).toBe(true));
  it('an unreadable verdict plans no ci-heal and refuses x-merge-gate-unreadable', () => {
    const out = plan({ readVerdict: () => ({ error: 'missing' }) });
    expect(out.dispatch.some(d => d.kind === 'ci-heal')).toBe(false);
    expect(out.refusals.some(r => r.kind === 'x-merge-gate-unreadable')).toBe(true);
  });
  it('does not read freeze for candidacy', () => { const readFreeze = vi.fn(); plan({ readFreeze }); expect(readFreeze).not.toHaveBeenCalled(); });
  it.each([[candidacy, 'green'], [log4965, 'red']])('fresh head read classifies verdict as %s', (log, state) => {
    const readPrLabels = vi.fn(() => ['review:pending']);
    const result = defaultReadHeadCheckState({ repoSlug: 'owner/repo', prNumber: 4965, sha, runGh: () => [row, green].map(r => JSON.stringify(r)).join('\n'), getRequiredChecks: () => ({ checks: ['test', 'merge-gate'] }), readPrLabels, readMergeGateVerdict: () => verdict(log), mergeGateSetting: { value: 'on' } });
    expect(result.state).toBe(state);
    expect(readPrLabels).toHaveBeenCalled();
  });
});

it('reads a shared freeze at most once across a pass', () => {
  const readFreeze = vi.fn(() => ({ frozen: false, publishedAt: '2026-10-12T12:49:46.432Z' }));
  const readPrs = () => [5008, 5009].map(number => ({ number, headRefOid: sha, headRefName: `lane/${number}-example`, baseRefName: 'main', labels: [{ name: 'review:pending' }], comments: [], rowsComplete: true, rowsHead: sha, isDraft: true, statusCheckRollup: [row, green] }));
  const result = plan({ readPrs, readFreeze, readVerdict: ({ prNumber }) => ({ ...verdict(log5008), num: prNumber }) });
  expect(readFreeze).toHaveBeenCalledTimes(1);
  expect(result.dispatch.filter(d => d.kind === 'promote-draft')).toHaveLength(2);
});
it('keeps all PR rows unchanged when the injected excusal step throws', () => {
  // Rows stay red; the separate admission annotation still classes the review-only hold, so no ci-heal is planned.
  const out = plan({ excuseMergeGateHolds: () => { throw Error('unavailable'); } });
  expect(out.dispatch.some(d => d.kind === 'ci-heal')).toBe(false);
  // The PR is still planned (not dropped) and the red check stays red: it is refused as a review-owned hold.
  expect(out.refusals.some(r => r.prNumber === 4965 && r.kind === 'review-hold')).toBe(true);
});
it('uses a rollup detailsUrl job id and case-insensitive head binding', () => {
  const readVerdict = vi.fn(() => ({ ...verdict(), head_sha: sha.toUpperCase() }));
  const input = { name: 'merge-gate', status: 'COMPLETED', conclusion: 'FAILURE', detailsUrl: 'https://github.com/owner/repo/actions/runs/100/job/123' };
  expect(excuseMergeGateRows([input], opts({ readVerdict })).rows[0].conclusion).toBe('SUCCESS');
  expect(readVerdict).toHaveBeenCalledWith(expect.objectContaining({ jobId: 123, prNumber: 4965 }));
});
it('missing labels, job id or completion never authorize excusal', () => {
  expect(excuseMergeGateRows([row], opts({ labels: undefined }))).toMatchObject({ excused: false, reviewHold: true,
    rows: [{ ...row, mergeGateReviewHold: { holds: expect.any(Array), jobId: 123 } }] });
  const noId = { ...row, id: undefined };
  expect(excuseMergeGateRows([noId], opts()).rows).toEqual([noId]);
  const pending = { ...row, status: 'IN_PROGRESS' };
  expect(excuseMergeGateRows([pending], opts()).rows).toEqual([pending]);
});

describe('fast draft promotion merge-gate holds', () => {
  const repo = 'web-everything/web-everything';
  function step(extra = {}) {
    const pr = { number: 4965, state: 'OPEN', isDraft: true, headRefName: 'lane/4965-example',
      headRefOid: sha, baseRefName: 'main', labels: [], isCrossRepository: false,
      comments: [], body: '', statusCheckRollup: [row, green] };
    const readVerdict = extra.readMergeGateVerdict ?? vi.fn(() => verdict());
    const ready = vi.fn();
    const readHeadCheckState = vi.fn(args => defaultReadHeadCheckState({ ...args,
      runGh: () => [row, green].map(r => JSON.stringify(r)).join('\n'),
      getRequiredChecks: () => ({ checks: ['test', 'merge-gate'] }), readPrLabels: () => [],
      readMergeGateVerdict: readVerdict, mergeGateSetting: { value: 'on' } }));
    const result = runDraftPromotionStep({ repos: [repo], listDrafts: () => [pr],
      readHeadCheckState, readPrView: () => pr, readAgents: () => [], readClaim: () => null,
      readRequiredChecks: () => ({ checks: ['test', 'merge-gate'] }), ready, clearAwaiting: vi.fn(),
      readMergeGateVerdict: readVerdict, readFreeze: () => ({ error: 'unused' }), mergeGateSetting: 'on', ...extra });
    return { result, ready, readHeadCheckState, readVerdict, pr };
  }
  it('promotes candidacy-only holds through both fresh readers', () => {
    const out = step();
    expect(out.result.rows[0]).toMatchObject({ action: 'promoted' });
    expect(out.ready).toHaveBeenCalledWith(repo, 4965);
    expect(out.readHeadCheckState).toHaveBeenCalledWith({ repoSlug: repo, sha, prNumber: 4965 });
    expect(out.readVerdict).toHaveBeenCalledTimes(2);
    expect(out.readVerdict).toHaveBeenLastCalledWith({ repo, jobId: 123, prNumber: 4965 });
    expect(out.pr.statusCheckRollup[0].conclusion).toBe('FAILURE');
  });
  it.each(['real', 'unreadable', 'throws', 'off'])('keeps the planner rollup red for %s evidence', kind => {
    const out = step({ readHeadCheckState: () => ({ state: 'green' }),
      mergeGateSetting: kind === 'off' ? 'off' : 'on',
      readMergeGateVerdict: () => {
        if (kind === 'throws') throw Error('offline');
        return kind === 'unreadable' ? { error: 'missing' } : verdict(kind === 'real' ? candidacyWithCodeqlHold : candidacy);
      } });
    expect(out.result.rows[0].action).toBe('skip');
    expect(out.ready).not.toHaveBeenCalled();
  });
  it('keeps a real hold red at the first head read', () => {
    const out = step({ readMergeGateVerdict: () => verdict(candidacyWithCodeqlHold) });
    expect(out.result.rows[0]).toMatchObject({ action: 'skip', why: expect.stringContaining('read red') });
    expect(out.ready).not.toHaveBeenCalled();
  });
});

describe('fresh review CI merge-gate holds', () => {
  const repo = 'owner/repo';
  const rest = { ...row, status: 'completed', conclusion: 'failure', head_sha: sha,
    details_url: 'https://github.com/owner/repo/actions/runs/100/job/123' };
  function gate(extra = {}) {
    // Historical strict-CI fixture: keep its original refusal contract independent of shipped start timing.
    return readReviewCiGate({ policy: { startAfter: 'ci-green', startEarly: 'off' }, repo, pr: 4965, readHead: () => sha, readLabels: () => [],
      readChecks: ({ headSha: rowsHead }) => completeCheckRows([rest, { context: 'legacy', state: 'success' }], rowsHead),
      readRequired: () => ({ source: 'live', checks: ['merge-gate', 'legacy'] }),
      readMergeGateVerdict: () => verdict(), readFreeze: () => ({ error: 'unused' }), mergeGateSetting: 'on', ...extra });
  }
  it('allows candidacy-only REST failures and preserves legacy statuses', () => {
    const readVerdict = vi.fn(() => verdict());
    expect(gate({ readMergeGateVerdict: readVerdict }).allowed).toBe(true);
    expect(readVerdict).toHaveBeenCalledWith({ repo, jobId: 123, prNumber: 4965 });
    expect(rest.conclusion).toBe('failure');
    expect(gate({ readChecks: ({ headSha: rowsHead }) => completeCheckRows([rest, { context: 'legacy', state: 'failure' }], rowsHead) })).toMatchObject({
      allowed: false, affected: [{ name: 'legacy', reason: 'failure' }],
    });
  });
  it('reads head and labels together and uses the final current labels', () => {
    const run = vi.fn()
      .mockReturnValueOnce(JSON.stringify({ headRefOid: sha, labels: [] }))
      .mockReturnValueOnce(JSON.stringify({ headRefOid: sha, labels: [{ name: 'ready-to-merge' }] }));
    expect(gate({ readHead: undefined, readLabels: undefined,
      readHeadAndLabels: args => readReviewHeadAndLabels({ ...args, run }) }).allowed).toBe(false);
    expect(run.mock.calls).toEqual(Array(2).fill([['pr', 'view', '4965', '--repo', repo, '--json', 'headRefOid,labels']]));
    expect(gate({ readHead: undefined, readLabels: undefined,
      readHeadAndLabels: () => ({ headRefOid: sha, labels: [] }) }).allowed).toBe(true);
  });
  it.each([undefined, () => undefined, () => { throw Error('labels unavailable'); }])('preserves red without readable labels', readLabels => {
    expect(gate({ readLabels })).toMatchObject({ allowed: false,
      affected: [{ name: 'merge-gate', reason: 'failure' }] });
  });
  it('excuses cleared freeze evidence and refuses an unreadable freeze', () => {
    const readMergeGateVerdict = () => ({ ...verdict(log5008), num: 4965 });
    expect(gate({ readMergeGateVerdict,
      readFreeze: () => ({ frozen: false, publishedAt: '2026-10-12T12:49:46.432Z' }) }).allowed).toBe(true);
    expect(gate({ readMergeGateVerdict, readFreeze: () => { throw Error('offline'); } })).toMatchObject({
      allowed: false, affected: [{ name: 'merge-gate', reason: 'failure' }],
    });
  });
  it.each([
    'main CI (ci.yml@main): RED since bbbbbbbbb',
    'main CI (ci.yml@main): UNREADABLE — unavailable',
    '',
    'main CI (ci.yml@main): green\nmain CI (ci.yml@main): RED since bbbbbbbbb',
    'main CI (ci.yml@main): green\nmerge-gate: HOLD — held',
  ])('does not let a cleared manual freeze hide absent or red main-CI evidence: %s', diagnostic => {
    const log = log5008.replace('main CI (ci.yml@main): green', diagnostic);
    expect(gate({ readMergeGateVerdict: () => ({ ...verdict(log), num: 4965 }),
      readFreeze: () => ({ frozen: false, publishedAt: '2026-10-12T12:49:46.432Z' }) }))
      .toMatchObject({ allowed: false, affected: [{ name: 'merge-gate', reason: 'failure' }] });
  });
  it('does not borrow a later invocation main-CI diagnostic after the footer', () => {
    const log = `${log5008.replace('main CI (ci.yml@main): green\n', '')}\nmain CI (ci.yml@main): green`;
    expect(gate({ readMergeGateVerdict: () => ({ ...verdict(log), num: 4965 }),
      readFreeze: () => ({ frozen: false, publishedAt: '2026-10-12T12:49:46.432Z' }) }).allowed).toBe(false);
  });
  it.each([
    'main is RED (freeze: main CI red since bbbbbbbbb)',
    'main is RED (freeze: automatic red-main freeze: main CI red)',
    'main is RED (freeze: unknown origin mentioning manual freeze: later)',
  ])('keeps %s red after a newer manual freeze was cleared', reason => {
    const log = log5008.replace(/main is RED.*\n/, `${reason}\n`);
    const readFreeze = vi.fn(() => ({ frozen: false, publishedAt: '2026-10-12T12:49:46.432Z' }));
    expect(gate({ readMergeGateVerdict: () => ({ ...verdict(log), num: 4965 }), readFreeze }))
      .toMatchObject({ allowed: false, affected: [{ name: 'merge-gate', reason: 'failure' }] });
    expect(readFreeze).not.toHaveBeenCalled();
  });
  it.each([
    'merge-gate: HOLD — workflow self-check failed — fail closed: cannot compare workflow with main; held',
    'merge-gate: HOLD — main went RED during this run; held',
    'merge-gate: HOLD — held; unexpected failure',
    'merge-gate: PASS — held',
    '',
    '#5009: HOLD\n  hold candidate-label not a candidate\nmerge-gate: HOLD — workflow self-check failed — fail closed: unavailable; held',
    'merge-gate: HOLD — held\nmerge-gate: HOLD — workflow self-check failed — fail closed: unavailable; held',
  ])('keeps job-level failure or incomplete evidence red: %s', footer => {
    const log = candidacy.replace('merge-gate: HOLD — held', footer);
    expect(gate({ readMergeGateVerdict: () => verdict(log) }))
      .toMatchObject({ allowed: false, affected: [{ name: 'merge-gate', reason: 'failure' }] });
    // Unreadable evidence is refused by admission (x-merge-gate-unreadable), never healed.
    const planned = plan({ readVerdict: () => verdict(log) });
    expect(planned.dispatch.some(d => d.kind === 'ci-heal')).toBe(false);
    expect(planned.refusals.some(r => r.prNumber === 4965 && r.kind === 'x-merge-gate-unreadable')).toBe(true);
    expect(defaultReadHeadCheckState({ repoSlug: repo, prNumber: 4965, sha,
      runGh: () => JSON.stringify(row), getRequiredChecks: () => ({ checks: ['merge-gate'] }),
      readPrLabels: () => [], readMergeGateVerdict: () => verdict(log), mergeGateSetting: { value: 'on' } }).state).toBe('red');
  });
  it('does not excuse a legacy merge-gate status', () => {
    const readMergeGateVerdict = vi.fn(() => verdict());
    expect(gate({ readChecks: ({ headSha: rowsHead }) => completeCheckRows([{ context: 'merge-gate', state: 'failure' },
      { context: 'legacy', state: 'success' }], rowsHead), readMergeGateVerdict })).toMatchObject({
      allowed: false, affected: [{ name: 'merge-gate', reason: 'failure' }],
    });
    expect(readMergeGateVerdict).not.toHaveBeenCalled();
  });
  it.each(['real', 'unreadable', 'throws', 'candidate', 'off'])('refuses %s evidence', kind => {
    const result = gate({ mergeGateSetting: kind === 'off' ? 'off' : 'on',
      readLabels: () => kind === 'candidate' ? [{ name: 'ready-to-merge' }] : [],
      readMergeGateVerdict: () => {
        if (kind === 'throws') throw Error('offline');
        return kind === 'unreadable' ? { error: 'missing' } : verdict(kind === 'real' ? candidacyWithCodeqlHold : candidacy);
      } });
    expect(result).toMatchObject({ allowed: false, reason: 'required-checks-not-successful',
      affected: [{ name: 'merge-gate', reason: 'failure' }] });
  });
});

// PR #6535 round 6: the red-team check is produced by the accepted review, so a fresh head's missing check is
// review work (a candidacy hold), never a CI failure that refuses that same review. A candidate still needs it.
describe('red-team hold is candidacy, not CI repair', () => {
  const freshHead = `#4965: HOLD
  hold              review-acceptance      no review:accepted on the pinned head
  hold              red-team               no red-team check run on head
  pass              codeql                 no failed CodeQL run
merge-gate: HOLD — held`;
  const failed = { name: 'merge-gate', status: 'completed', conclusion: 'failure', head_sha: sha,
    details_url: 'https://github.com/owner/repo/actions/runs/100/job/123' };
  const probe = (extra = {}) => readReviewCiGate({ policy: { startAfter: 'ci-green', startEarly: 'off' }, repo: 'owner/repo', pr: 4965,
    readHead: () => sha, readLabels: () => [], readChecks: ({ headSha: rowsHead }) => completeCheckRows([failed, { name: 'test', status: 'completed', conclusion: 'success', head_sha: sha }], rowsHead),
    readRequired: () => ({ source: 'live', checks: ['test', 'merge-gate'] }),
    readMergeGateVerdict: () => verdict(freshHead), readFreeze: () => ({ error: 'unused' }), mergeGateSetting: 'on', ...extra });
  it('lets the review that produces the red-team check start on a fresh head', () => {
    expect(probe()).toMatchObject({ allowed: true });
  });
  const pendingReason = 'red-team check run in progress or incomplete';
  const pending = freshHead.replace('no red-team check run on head', pendingReason);
  it('excuses the pending red-team hold for a non-candidate so review acceptance can proceed', () => {
    expect(probe({ readMergeGateVerdict: () => verdict(pending) })).toMatchObject({ allowed: true });
    expect(classify([{ id: 'red-team', status: 'hold', reason: pendingReason }]))
      .toMatchObject({ excused: true, kind: 'candidacy' });
  });
  it('keeps the pending red-team hold for a ready-to-merge candidate', () => {
    expect(probe({ readLabels: () => [{ name: 'ready-to-merge' }], readMergeGateVerdict: () => verdict(pending) }))
      .toMatchObject({ allowed: false });
    expect(classify([{ id: 'red-team', status: 'hold', reason: pendingReason }], { prLabels: ['ready-to-merge'] }))
      .toMatchObject({ excused: false, kind: 'real' });
  });
  it('does not defer the pending red-team hold on the PR event leg', () => {
    const results = [{ id: 'red-team', status: 'hold', reason: pendingReason }];
    const input = { num: 4965, ok: false, results, blocking: results };
    expect(deferCandidacyHoldsOnPrEvent(input, { mergeEvent: 'pull_request', setting: 'on' })).toEqual(input);
  });
  it.each(['clear', 'absent'])('allows review acceptance with a %s red-team check', state => {
    const log = state === 'clear'
      ? freshHead.replace('hold              red-team               no red-team check run on head',
        'pass              red-team               red-team check run succeeded on head')
      : freshHead.split('\n').filter(line => !line.includes('red-team')).join('\n');
    expect(probe({ readMergeGateVerdict: () => verdict(log) })).toMatchObject({ allowed: true });
  });
  it('requires the exact pending reason, red-team id and hold status for candidacy', () => {
    expect(isCandidacyHold({ id: 'red-team', status: 'fail-closed', reason: pendingReason })).toBe(false);
    expect(isCandidacyHold({ id: 'codeql', status: 'hold', reason: pendingReason })).toBe(false);
    expect(isCandidacyHold({ id: 'red-team', status: 'hold', reason: `${pendingReason}: unknown` })).toBe(false);
  });
  // Every reason readRedTeamCheckFact / the publication-hold reads can emit besides plain absence or pending (all `ok:false`, so
  // merge-gate-ci renders them `hold`): each is a real hold the review gate must not excuse.
  const realReasons = [
    'red-team check run failed (failure)',
    'WE_APP_ID unset or invalid; configure the WE App repository variable',
    'red-team check runs unreadable: offline',
    'red-team check runs unreadable or incomplete at 100-run bound; operator must inspect full check history',
    'no red-team check run on head for owner/repo#4965: external_id missing or mismatching',
    'red-team head not pinned: no head', 'Unpublished finished red-team round for PR #4965',
  ];
  it.each(realReasons)('keeps a red-team hold for "%s" real, even for a non-candidate', reason => {
    expect(probe({ readMergeGateVerdict: () => verdict(freshHead.replace('no red-team check run on head', reason)) }))
      .toMatchObject({ allowed: false });
    expect(isCandidacyHold({ id: 'red-team', status: 'hold', reason })).toBe(false);
  });
  it('still refuses a candidate, and a fail-closed red-team row stays real', () => {
    expect(probe({ readLabels: () => [{ name: 'ready-to-merge' }] })).toMatchObject({ allowed: false });
    expect(probe({ readMergeGateVerdict: () => verdict(freshHead.replace('hold              red-team', 'fail-closed       red-team')) }))
      .toMatchObject({ allowed: false });
    expect(isCandidacyHold({ id: 'red-team', status: 'hold', reason: 'no red-team check run on head' })).toBe(true);
    expect(isCandidacyHold({ id: 'red-team', status: 'fail-closed', reason: 'no red-team check run on head' })).toBe(false);
  });
  it('never defers a red-team hold on any event: the PR leg is the only red-team gate for a drain-direct merge', () => {
    const results = [{ id: 'red-team', status: 'hold', reason: 'no red-team check run on head' }];
    const input = { num: 4965, ok: false, results, blocking: results };
    for (const mergeEvent of ['pull_request', 'merge_group', undefined]) expect(deferCandidacyHoldsOnPrEvent(input, { mergeEvent, setting: 'on' })).toEqual(input);
  });
});

describe('facts-first review CI merge-gate refusals', () => {
  const repo = 'owner/repo';
  const pr = 4965;
  const readRequired = () => ({ source: 'live', checks: ['merge-gate', 'test'] });
  async function gate(failedCheck, live) {
    // The store's completed-failure contract predates early review; exercise its strict policy explicitly.
    const { readReviewCiGateFactsFirst } = await import('../review-facts.mjs');
    return readReviewCiGateFactsFirst({ policy: { startAfter: 'ci-green', startEarly: 'off' }, repo, pr, live, liveHead: () => sha,
      readRequired, mergeGateSetting: 'on',
      lookup: () => ({ facts: { state: 'open', headSha: sha, labels: ['review:pending'],
        checks: ['merge-gate', 'test'].map(name => ({ name, conclusion: name === failedCheck ? 'failure' : 'success' })),
      } }),
    });
  }
  it('re-reads a failed store merge-gate live so a candidacy hold can be allowed', async () => {
    const allowed = { allowed: true, headSha: sha, reason: 'required-checks-successful' };
    const live = vi.fn(() => allowed);
    expect(await gate('merge-gate', live)).toEqual(allowed);
    expect(live).toHaveBeenCalledTimes(1);
    expect(live).toHaveBeenCalledWith({ repo, pr, readRequired, mergeGateSetting: 'on', policy: { startAfter: 'ci-green', startEarly: 'off' } });
  });
  it('rechecks a completed test failure live because store rows are incomplete', async () => {
    const refusal = { allowed: false, reason: 'required-checks-not-successful', affected: [{ name: 'test', reason: 'failure' }] };
    const live = vi.fn(() => refusal);
    expect(await gate('test', live)).toBe(refusal);
    expect(live).toHaveBeenCalledTimes(1);
  });
});

describe('PR-event candidacy deferral', () => {
  const key = 'prEventCandidacyHoldsPass';
  const envKey = 'MERGE_GATE_PR_EVENT_CANDIDACY_HOLDS_PASS';
  const held = (id, reason = 'pending', status = 'hold') => ({ id, reason, status });
  const pending = () => {
    const results = ['candidate-label', 'producer-certified', 'review-hold-labels', 'review-acceptance'].map(id => held(id));
    results.push(held('ledger', 'labels: labels hold'), held('codeql', 'clear', 'pass'));
    // Real tables list the whole inventory, so the formatted table parses without completion.
    for (const id of GATE_IDS) if (!results.some(r => r.id === id)) results.push(held(id, 'clear', 'pass'));
    return { num: 5011, ok: false, results, blocking: results.filter(r => r.status === 'hold'), clearanceCarry: { retained: true } };
  };
  it.each(['candidate-label', 'producer-certified', 'review-hold-labels', 'review-acceptance', 'ledger'])('recognizes only candidacy holds for %s', id => {
    expect(isCandidacyHold(held(id, 'labels: labels hold'))).toBe(true);
    for (const status of ['pass', 'fail-closed', 'skipped-by-policy']) expect(isCandidacyHold(held(id, 'labels: labels hold', status))).toBe(false);
  });
  it('rejects other ledger authority and other gates', () => {
    expect(isCandidacyHold(held('ledger', 'ledger: pending'))).toBe(false);
    expect(isCandidacyHold(held('test-gaming'))).toBe(false);
    expect(isCandidacyHold(null)).toBe(false);
  });
  it('defers candidacy, preserves metadata and inputs, and produces a parseable PASS', () => {
    const input = pending(), before = structuredClone(input);
    const out = deferCandidacyHoldsOnPrEvent(input, { mergeEvent: 'pull_request', setting: { value: 'on' } });
    expect(out).toMatchObject({ num: 5011, ok: true, blocking: [], clearanceCarry: input.clearanceCarry });
    expect(out.results.slice(0, 5)).toEqual(input.blocking.map(r => ({ ...r, status: 'skipped-by-policy', reason: `candidacy hold deferred to the merge_group run (mergeGate.prEventCandidacyHoldsPass=on): ${r.reason}` })));
    expect(input).toEqual(before);
    expect(rawParse(formatPrResult(out), 5011)).toMatchObject({ ok: true, results: out.results });
  });
  it.each(['merge_group', 'workflow_dispatch', undefined, null, 'PULL_REQUEST', 'pull_request_target'])('leaves event %s unchanged', mergeEvent => {
    const input = pending();
    expect(deferCandidacyHoldsOnPrEvent(input, { mergeEvent, setting: 'on' })).toEqual(input);
  });
  it.each(['off', 'invalid', undefined])('leaves setting %s unchanged', setting => {
    const input = pending();
    expect(deferCandidacyHoldsOnPrEvent(input, { mergeEvent: 'pull_request', setting })).toEqual(input);
  });
  it.each([
    ...['test-gaming', 'manifest-baseline', 'red-main-freeze', 'codeql', 'default-base', 'non-empty-body', 'duplicate-id-on-main', 'couple-whole', 'blocked-by'].map(id => held(id)),
    held('candidate-label', 'unreadable', 'fail-closed'), held('review-acceptance', 'human-only: workflow edit'), held('ledger', 'ledger: blocked'),
  ])('keeps $id / $reason blocking', row => {
    const input = pending(); input.results.push(row); input.blocking.push(row);
    const out = deferCandidacyHoldsOnPrEvent(input, { mergeEvent: 'pull_request', setting: 'on' });
    expect(out.ok).toBe(false); expect(out.blocking).toEqual([row]);
  });
  it('resolves the second key independently across all layers, failing closed', () => {
    const resolve = options => resolveMergeGateHoldSetting({ key, ...options });
    expect(resolve({})).toEqual({ value: 'on', source: 'standard' });
    expect(resolve({ platform: { mergeGate: { [key]: 'off' } } })).toEqual({ value: 'off', source: 'platform' });
    const platform = { mergeGate: { [key]: 'off' } }, repo = { mergeGate: { [key]: 'on' } };
    expect(resolve({ platform, repo })).toEqual({ value: 'on', source: 'repo' });
    expect(resolve({ platform, repo, env: { [envKey]: 'off' } })).toEqual({ value: 'off', source: 'env' });
    for (const layer of ['platform', 'repo', 'env']) {
      expect(resolve({ [layer]: layer === 'env' ? { [envKey]: 'bad' } : { mergeGate: { [key]: 'bad' } } })).toMatchObject({ value: 'off', source: layer });
    }
    expect(resolve({ platform: { mergeGate: { [key]: 'bad' } }, env: { [envKey]: 'on' } }).value).toBe('off');
    expect(resolve({ readErrors: ['unreadable'] }).value).toBe('off');
    expect(resolve({ repo: { mergeGate: { candidacyHoldIsNotCiFailure: 'off' } } })).toEqual({ value: 'on', source: 'standard' });
  });
  it('loads the new key and logs its effective source once', () => {
    const log = vi.fn();
    const options = { key, env: {}, readFile: () => '{}', readDeclared: () => ({ settings: { mergeGate: { [key]: 'off' } } }), log };
    expect(loadMergeGateHoldSetting(options)).toEqual({ value: 'off', source: 'repo' });
    loadMergeGateHoldSetting(options);
    expect(log.mock.calls).toEqual([['merge-gate · mergeGate.prEventCandidacyHoldsPass=off (source: repo)']]);
  });
});


describe('review-hold annotation (card 273, #5157)', () => {
  it('annotates the latest failing row without making CI green', () => {
    const readVerdict = () => ({ num: 4965, head_sha: sha, ok: false, results: [{ id: 'test-gaming', status: 'hold' }] });
    const out = excuseMergeGateRows([row], opts({ readVerdict }));
    expect(out).toEqual({ excused: false, reviewHold: true, rows: [{ ...row, mergeGateReviewHold: { holds: ['test-gaming'], jobId: 123 } }] });
    expect(excuseMergeGateRows([row], opts({ readVerdict, setting: 'off' }))).toEqual({ rows: [row], excused: false });
    const pr = { number: 4965, headRefOid: sha, labels: ['review:human'], statusCheckRollup: [row] };
    expect(excusePrMergeGateHolds([pr], { mergeGateSetting: 'on', readMergeGateVerdict: readVerdict })[0].statusCheckRollup).toEqual(out.rows);
  });
  it('never annotates fail-closed or mixed real failures', () => {
    for (const results of [[{ id: 'test-gaming', status: 'fail-closed' }], [{ id: 'test-gaming', status: 'hold' }, { id: 'red-main-freeze', status: 'hold' }]]) {
      expect(excuseMergeGateRows([row], opts({ readVerdict: () => ({ num: 4965, head_sha: sha, ok: false, results }) }))).toEqual({ rows: [row], excused: false });
    }
  });
});


describe('workflow-edit protection uses PR 7106 job-backed rollup evidence', () => {
  function probe(mutate = () => {}, rows = [workflowRow]) {
    const evidence = workflowEvidence();
    mutate(evidence);
    const runGh = vi.fn(args => args.at(-1).endsWith("/logs") ? evidence.log : JSON.stringify(evidence.job));
    const reader = args => readMergeGateVerdict({ ...args, runGh, cache: new Map() });
    return { out: excusePrMergeGateHolds([{ number: 7106, headRefOid: HEAD,
      labels: ['review:pending'], statusCheckRollup: rows }], {
      repo: 'owner/repo', readMergeGateVerdict: reader, mergeGateSetting: 'on',
    })[0], runGh };
  }
  it('uses the real workflow-edit producer reason in the fixture', () => {
    const hold = workflowEditFact({ pinnedHead: { sha: HEAD }, gatePaths: { files: ['.github/workflows/ci.yml'] } });
    expect(workflowEvidence().log).toContain(`  hold  review-acceptance  ${hold.reason}`);
  });
  it('annotates a workflow-edit hold from the failed evaluator without clearing merge-gate', () => {
    const { out, runGh } = probe();
    expect(out.statusCheckRollup[0]).toMatchObject({ conclusion: 'FAILURE',
      mergeGateReviewHold: { holds: expect.arrayContaining(['workflow-edit-protection']), jobId: 123 } });
    expect(runGh.mock.calls[0][0]).toEqual(['api', 'repos/owner/repo/actions/jobs/123']);
  });
  it('also annotates the table hold without a self-check diagnostic', () => {
    const { out } = probe(e => { e.log = e.log.split('\n').filter(l => !l.startsWith('merge-gate:')).concat('merge-gate: HOLD — held').join('\n'); });
    expect(out.statusCheckRollup[0].mergeGateReviewHold).toBeTruthy();
  });
  it('keeps workflow protection plus test-gaming and missing red-team red without review ownership', () => {
    expect(probe(e => {
      e.log = e.log.replace('pass  test-gaming  ok', 'hold  test-gaming  test-gaming suspected: tests-removed')
        .replace('pass  red-team  ok', 'hold  red-team  no red-team check run on head');
    }).out.statusCheckRollup).toEqual([workflowRow]);
  });
  it.each([
    ['missing', 'no red-team check run on head'],
    ['pending', 'red-team check run in progress or incomplete'],
  ])('keeps review ownership when workflow protection has a %s red-team check', (_name, reason) => {
    const { out } = probe(e => { e.log = e.log.replace('pass  red-team  ok', `hold  red-team  ${reason}`); });
    expect(out.statusCheckRollup[0]).toMatchObject({ conclusion: 'FAILURE',
      mergeGateReviewHold: { holds: expect.arrayContaining(['review-acceptance', 'red-team', 'workflow-edit-protection']), jobId: 123 } });
  });
  it('still routes a real red-team failure plus workflow protection to CI repair', () => {
    expect(probe(e => {
      e.log = e.log.replace('pass  red-team  ok', 'hold  red-team  red-team check failed on head');
    }).out.statusCheckRollup).toEqual([workflowRow]);
  });
  it.each(GATE_IDS.filter(id => id !== 'review-acceptance').flatMap(id =>
    ['hold', 'fail-closed'].map(status => [id, status])))('keeps workflow protection plus %s %s red', (id, status) => {
    expect(probe(e => {
      e.log = e.log.replace(`pass  ${id}  ok`, `${status}  ${id}  additional blocker`);
    }).out.statusCheckRollup).toEqual([workflowRow]);
  });
  it.each([
    [],
    [{ id: 'test-gaming', status: 'hold' }],
    [{ id: 'review-acceptance', status: 'hold', reason: 'awaiting review' }],
    [{ id: 'review-acceptance', status: 'fail-closed', reason: `human-only: the diff at ${HEAD.slice(0, 9)} touches .github/actions/check/action.yml` }],
  ].map(results => ({ results })))('requires the specific singleton workflow-touch hold despite the protection flag ($results)', ({ results }) => {
    const out = excuseMergeGateRows([workflowRow], { prNumber: 7106, headSha: HEAD,
      labels: ['review:pending'], setting: 'on',
      readVerdict: () => ({ num: 7106, head_sha: HEAD, ok: false, workflowEditProtection: true, results }),
    });
    expect(out).toEqual({ rows: [workflowRow], excused: false });
  });
  function selfCheckFailure(e, verdict = 'HOLD') {
    const mismatch = `running workflow .github/workflows/ci.yml at ${HEAD.slice(0, 9)} differs from main's — a PR may not change the gate that judges it`;
    e.log = e.log.replace(/merge-gate: workflow self-check — ok: [^\n]+/,
      `merge-gate: workflow self-check — FAIL: ${mismatch}`)
      .replace('merge-gate: HOLD — held',
        `merge-gate: HOLD — workflow self-check failed — fail closed: ${mismatch}; ${verdict === 'PASS' ? 'all pass' : 'held'}`);
    if (verdict === 'PASS') e.log = e.log.replace('#7106: HOLD', '#7106: PASS')
      .replace(/  hold  review-acceptance  [^\n]+/, '  pass  review-acceptance  accepted');
  }
  it.each(['HOLD', 'PASS'])('keeps self-check FAIL with a %s table red without review ownership', verdict => {
    expect(probe(e => selfCheckFailure(e, verdict)).out.statusCheckRollup).toEqual([workflowRow]);
  });
  it('keeps self-check FAIL red when only src/example.js changed', () => {
    expect(probe(e => {
      selfCheckFailure(e);
      e.log = e.log.replace(/  hold  review-acceptance  [^\n]+/, '  hold  review-acceptance  awaiting review');
    }).out.statusCheckRollup).toEqual([workflowRow]);
  });
  it.each(['before', 'after'])('keeps the table hold red on an extra no-verdict diagnostic %s the log', position => {
    expect(probe(e => {
      const extra = 'merge-gate: no verdict — failing closed';
      e.log = position === 'before' ? `${extra}\n${e.log}` : `${e.log}\n${extra}`;
    }).out.statusCheckRollup).toEqual([workflowRow]);
  });
  it.each([
    ['wrong head', e => { e.job.head_sha = 'b'.repeat(40); }],
    ['unreadable job', e => { e.job = null; }],
    ['wrong job', e => { e.job.name = 'test'; }],
    ['missing steps', e => { delete e.job.steps; }],
    ['other failing step', e => { e.job.steps[0].conclusion = 'failure'; }],
    ['wrong failed step', e => { e.job.steps[1].name = 'Install'; }],
    ['real CI failure', e => { e.log = e.log.replace('pass  codeql  ok', 'hold  codeql  CodeQL failed'); }],
    ['unreadable workflow comparison', e => { e.log = e.log.replace(/merge-gate: workflow self-check — ok: [^\n]+/, 'merge-gate: workflow self-check — FAIL: running workflow could not be compared with main'); }],
    ['truncated table', e => { e.log = e.log.replace(/  pass  codeql  ok\n/, ''); }],
    ['extra footer', e => { e.log += '\nmerge-gate: HOLD — held'; }],
    ['duplicate self-check', e => { e.log = `${e.log.split('\n')[0]}\n${e.log}`; }],
  ])('keeps %s red without review ownership', (_name, mutate) => {
    expect(probe(mutate).out.statusCheckRollup).toEqual([workflowRow]);
  });
  it('keeps a table-only workflow hold red when another job step failed', () => {
    expect(probe(e => { e.log = e.log.split('\n').filter(l => !l.startsWith('merge-gate:'))
      .concat('merge-gate: HOLD — held').join('\n'); e.job.steps[0].conclusion = 'failure';
    }).out.statusCheckRollup).toEqual([workflowRow]);
  });
  it('preserves a separate real CI failure alongside the annotated workflow hold', () => {
    const red = { ...green, conclusion: 'FAILURE' };
    expect(probe(() => {}, [workflowRow, red]).out.statusCheckRollup[1]).toEqual(red);
  });
});


describe('merge-gate CI-heal admission annotation', () => {
  const results = (...holds) => GATE_IDS.map(id => holds.find(r => r.id === id)
    ?? { id, status: 'pass', reason: 'fixture pass' });
  const hold = (id, status = 'hold', reason = 'fixture hold') => ({ id, status, reason });
  const sourcePr = (extra = {}) => ({ number: 4965, headRefOid: sha, labels: ['review:pending'],
    statusCheckRollup: [{ ...row }, { ...green }], ...extra });
  const proof = (rows = results(hold('review-acceptance')), extra = {}) => ({
    num: 4965, head_sha: sha, ok: false, results: rows, ...extra,
  });
  const annotate = (prs, verdict = proof(), extra = {}) => holdClass.annotateMergeGateAdmission(prs, {
    repo: 'owner/repo', mergeGateSetting: { value: 'off' },
    readMergeGateVerdict: () => verdict, ...extra,
  });
  const annotation = prs => prs[0].statusCheckRollup.find(r => r.name === 'merge-gate').mergeGateAdmission;

  it('annotates the class with the excusal setting off', () => {
    for (const value of ['off', 'on']) {
      const reader = vi.fn(() => proof());
      const out = annotate([sourcePr()], undefined, { mergeGateSetting: { value }, readMergeGateVerdict: reader });
      expect(annotation(out)).toEqual({ class: 'review', why: expect.any(String), jobId: 123 });
      expect(reader).toHaveBeenCalledWith(expect.objectContaining({ repo: 'owner/repo', jobId: 123, prNumber: 4965 }));
    }
  });
  it('every early exit (bad job id, missing head, PR or head mismatch, malformed, thrown reader) classes unreadable', () => {
    const cases = [
      { pr: sourcePr({ statusCheckRollup: [{ ...row, id: 'bad' }] }) },
      { pr: sourcePr({ headRefOid: null }) },
      { pr: sourcePr({ number: '4965' }) },
      { verdict: proof(undefined, { num: 999 }) },
      { verdict: proof(undefined, { head_sha: 'b'.repeat(40) }) },
      { verdict: proof(undefined, { head_sha: null }) },
      { verdict: { error: 'unreadable job' } },
      { verdict: proof(undefined, { ok: true }) },
      { verdict: proof(undefined, { ok: undefined }) },
      ...[undefined, null, {}, [], [null], [{ id: 'review-acceptance', status: 'bogus' }]]
        .map(rows => ({ verdict: { ...proof(), results: rows } })),
      { reader: () => { throw new Error('reader failed'); } },
    ];
    for (const c of cases) {
      const out = annotate([c.pr ?? sourcePr()], c.verdict ?? proof(),
        c.reader ? { readMergeGateVerdict: c.reader } : {});
      expect(annotation(out), JSON.stringify(c)).toMatchObject({ class: 'unreadable', why: expect.any(String) });
    }
  });
  it('the annotation never changes conclusion or sets mergeGateReviewHold', () => {
    for (const evidence of [proof(), proof(results(hold('red-main-freeze', 'fail-closed'))),
      proof(results(hold('test-gaming'))), { error: 'unreadable' }]) {
      const input = sourcePr();
      const before = structuredClone(input);
      const out = annotate([input], evidence);
      expect(input).toEqual(before);
      expect(out[0].statusCheckRollup[0].conclusion).toBe('FAILURE');
      expect(out[0].statusCheckRollup[0]).not.toHaveProperty('mergeGateReviewHold');
      expect(out[0].statusCheckRollup[0]).not.toHaveProperty('mergeGateHoldExcused');
      expect(out[0].statusCheckRollup[1]).toEqual(green);
    }
  });
  it.each(['hold', 'fail-closed'])('red-main-freeze (%s) plus only review holds classes main', status => {
    expect(annotation(annotate([sourcePr()], proof(results(hold('red-main-freeze', status),
      hold('review-acceptance')))))).toMatchObject({ class: 'main' });
  });
  it('a main hold plus an extra readable non-review hold classes real', () => {
    expect(annotation(annotate([sourcePr()], proof(results(hold('red-main-freeze'),
      hold('manifest-baseline')))))).toMatchObject({ class: 'real' });
  });
  it('workflow-protection evidence classes review', () => {
    const evidence = workflowEvidence();
    const verdict = readMergeGateVerdict({ repo: 'owner/repo', jobId: 123, prNumber: 7106, cache: new Map(),
      runGh: args => args.some(a => String(a).endsWith('/logs')) ? evidence.log : JSON.stringify(evidence.job) });
    expect(verdict.workflowEditProtection).toBe(true);
    expect(annotation(annotate([sourcePr({ number: 7106, headRefOid: HEAD,
      statusCheckRollup: [workflowRow] })], verdict))).toMatchObject({ class: 'review', jobId: 123 });
  });
  it('workflow hold plus a real hold classes real', () => {
    const workflowHold = hold('review-acceptance', 'hold',
      `human-only: the diff at ${sha.slice(0, 9)} touches .github/workflows/ci.yml — workflow files decide the required checks`);
    const verdict = proof(results(workflowHold, hold('manifest-baseline')), { workflowEditProtection: true });
    expect(annotation(annotate([sourcePr()], verdict))).toMatchObject({ class: 'real' });
  });
  it('annotates only the latest failing merge-gate and adds nothing without a failing merge-gate', () => {
    const older = { ...row, id: 122, completedAt: '2026-11-26T05:00:00Z' };
    const latest = { ...row, completedAt: '2026-11-26T06:00:00Z' };
    const out = annotate([sourcePr({ statusCheckRollup: [older, latest, green] })]);
    expect(out[0].statusCheckRollup[0]).toEqual(older);
    expect(out[0].statusCheckRollup[1].mergeGateAdmission).toMatchObject({ jobId: 123 });
    const reader = vi.fn();
    for (const rows of [[green], [older, { ...latest, conclusion: 'SUCCESS' }]]) {
      const input = [sourcePr({ statusCheckRollup: rows })];
      expect(annotate(input, undefined, { readMergeGateVerdict: reader })).toEqual(input);
    }
    expect(reader).not.toHaveBeenCalled();
  });
  it('annotation never changes conclusion: merge-path predicates are identical with and without the annotation', () => {
    const strip = value => JSON.parse(JSON.stringify(value, (key, v) => key === 'mergeGateAdmission' ? undefined : v));
    for (const evidence of [proof(), proof(results(hold('red-main-freeze', 'fail-closed'))),
      proof(results(hold('test-gaming'))), { error: 'unreadable' }]) {
      const input = sourcePr();
      const annotated = annotate([input], evidence)[0];
      const originalRows = input.statusCheckRollup, annotatedRows = annotated.statusCheckRollup;
      expect(annotatedRows.map(r => r.conclusion)).toEqual(originalRows.map(r => r.conclusion));
      expect(strip(holdClass.latestFailingMergeGate(annotatedRows))).toEqual(holdClass.latestFailingMergeGate(originalRows));
      for (const setting of ['on', 'off']) {
        const options = opts({ setting, readVerdict: () => evidence });
        expect(strip(excuseMergeGateRows(annotatedRows, options))).toEqual(excuseMergeGateRows(originalRows, options));
      }
      expect(reviewHoldGatesOnlyRed(annotatedRows, ['test', 'merge-gate']))
        .toEqual(reviewHoldGatesOnlyRed(originalRows, ['test', 'merge-gate']));
      expect(realRequiredFailures(annotated, ['test', 'merge-gate']))
        .toEqual(realRequiredFailures(input, ['test', 'merge-gate']));
      expect(summarize(annotatedRows, { requiredNames: ['test', 'merge-gate'] }))
        .toEqual(summarize(originalRows, { requiredNames: ['test', 'merge-gate'] }));
    }
  });
});


// Synthetic evidence: each test owns its objects and all readers are injected.
function freezeEvidence() {
  const headSha = 'b'.repeat(40), jobId = 137436063022, runId = 45086083740;
  const detailsUrl = `https://github.com/fixture/repo/actions/runs/${runId}/job/${jobId}`;
  return { headSha, prNumber: 6085,
    row: { name: 'merge-gate', id: jobId, status: 'completed', conclusion: 'failure',
      app: { slug: 'github-actions' }, details_url: detailsUrl },
    ciEntry: { name: 'merge-gate', conclusion: 'failure', detailsUrl },
    job: { name: 'merge-gate', status: 'completed', conclusion: 'failure', head_sha: headSha, run_id: runId,
      steps: [{ name: 'Install', status: 'completed', conclusion: 'success' },
        { name: "Evaluate the drain's merge gates", status: 'completed', conclusion: 'failure' }] },
    run: { id: runId, path: '.github/workflows/merge-gate.yml', event: 'pull_request_target', head_sha: headSha },
    verdict: { num: 6085, head_sha: headSha, ok: false,
      results: [{ id: 'red-main-freeze', status: 'hold', reason: 'main is RED (freeze: main CI red since bb1a87709)' }] } };
}
const freezeNegatives = [
  ['a conclusion cancelled', e => { e.row.conclusion = 'cancelled'; }],
  ['a conclusion uppercase', e => { e.row.conclusion = 'FAILURE'; }],
  ['a app other', e => { e.row.app.slug = 'other'; }],
  ['a app missing', e => { delete e.row.app; }],
  ['a details_url missing', e => { delete e.row.details_url; }],
  ...['no-job', '0', '-1', 'abc', '9007199254740992'].map(id => [`a job id ${id}`, e => {
    e.row.details_url = `https://github.com/fixture/repo/actions/runs/45086083740/${id === 'no-job' ? '' : `job/${id}`}`;
  }]),
  ['a row id differs', e => { e.row.id++; }],
  ['a ciFailures detailsUrl differs', e => { e.ciEntry.detailsUrl += '/other'; }],
  ['b name other', e => { e.job.name = 'other'; }],
  ['b name missing', e => { delete e.job.name; }],
  ['b status in_progress', e => { e.job.status = 'in_progress'; }],
  ...['success', 'cancelled'].map(c => [`b conclusion ${c}`, e => { e.job.conclusion = c; }]),
  ['b head differs', e => { e.job.head_sha = 'c'.repeat(40); }],
  ['b head malformed', e => { e.job.head_sha = 'z'.repeat(40); }],
  ['b head missing', e => { delete e.job.head_sha; }],
  ['b run_id differs', e => { e.job.run_id++; }],
  ['b run_id missing', e => { delete e.job.run_id; }],
  ['b steps missing', e => { delete e.job.steps; }],
  ['b steps empty', e => { e.job.steps = []; }],
  ['b step incomplete', e => { e.job.steps[0].status = 'in_progress'; }],
  ['b step conclusion unknown', e => { e.job.steps[0].conclusion = 'neutral'; }],
  ['b zero failed steps', e => { e.job.steps[1].conclusion = 'success'; }],
  ['b two failed steps', e => { e.job.steps[0].conclusion = 'failure'; }],
  ['b failed Install', e => { e.job.steps[1].name = 'Install'; }],
  ['b duplicate evaluator', e => { e.job.steps[0].name = e.job.steps[1].name; }],
  ['c run error', e => { e.run = { error: 'offline' }; }],
  ['c run id differs', e => { e.run.id++; }],
  ['c path other', e => { e.run.path = '.github/workflows/forged.yml'; }],
  ['c path missing', e => { delete e.run.path; }],
  ...['pull_request', 'merge_group'].map(event => [`c event ${event}`, e => { e.run.event = event; }]),
  ['c head differs', e => { e.run.head_sha = 'c'.repeat(40); }],
  ['c head malformed', e => { e.run.head_sha = 'z'.repeat(40); }],
  ['d verdict error', e => { e.verdict = { error: 'offline' }; }],
  ['d verdict null', e => { e.verdict = null; }],
  ['d num differs', e => { e.verdict.num++; }],
  ['d head differs', e => { e.verdict.head_sha = 'c'.repeat(40); }],
  ['d head malformed', e => { e.verdict.head_sha = 'z'.repeat(40); }],
  ['d ok true', e => { e.verdict.ok = true; }],
  ['d ok missing', e => { delete e.verdict.ok; }],
  ['d workflowEditProtection true', e => { e.verdict.workflowEditProtection = true; }],
  ['d results missing', e => { delete e.verdict.results; }],
  ['d results empty', e => { e.verdict.results = []; }],
  ['d null result', e => { e.verdict.results.push(null); }],
  ['d unknown status', e => { e.verdict.results.push({ id: 'codeql', status: 'unknown' }); }],
  ['d unknown gate id', e => { e.verdict.results.push({ id: 'unknown', status: 'pass' }); }],
  ['d no blocking row', e => { e.verdict.results[0].status = 'pass'; }],
  ['d freeze plus test-gaming', e => { e.verdict.results.push({ id: 'test-gaming', status: 'hold', reason: 'suspected' }); }],
  ['d freeze plus red-team pending', e => { e.verdict.results.push({ id: 'red-team', status: 'hold', reason: 'red-team check run in progress or incomplete' }); }],
  ['d fail-closed freeze', e => { e.verdict.results[0].status = 'fail-closed'; }],
  ['d reason mismatch', e => { e.verdict.results[0].reason = 'no freeze'; }],
  ['b null step', e => { e.job.steps.push(null); }],
  ['c run null', e => { e.run = null; }],
];

describe('freezeOnlyMergeGateHold', () => {
  it('excuses only a proven freeze hold without rewriting evidence', () => {
    const e = freezeEvidence(), before = structuredClone(e);
    expect(holdClass.freezeOnlyMergeGateHold(e)).toEqual({ excused: true, jobId: 137436063022, runId: 45086083740 });
    expect(e).toEqual(before);
  });
  it('accepts case-insensitive 40-hex heads', () => {
    const e = freezeEvidence();
    for (const doc of [e.job, e.run, e.verdict]) doc.head_sha = e.headSha.toUpperCase();
    expect(holdClass.freezeOnlyMergeGateHold(e).excused).toBe(true);
  });
  it.each(freezeNegatives)('keeps merge-gate: %s', (name, mutate) => {
    const e = freezeEvidence(); mutate(e);
    expect(holdClass.freezeOnlyMergeGateHold(e)).toEqual({ excused: false, why: name[0] });
  });
  it.each(['freeze', 'test-gaming', 'missing footer'])('synthetic ANSI log through the real verdict reader: %s', mode => {
    const e = freezeEvidence(), calls = [], cache = new Map(), repo = 'fixture/repo';
    const heldId = mode === 'test-gaming' ? 'test-gaming' : 'red-main-freeze';
    const log = [`#${e.prNumber}: HOLD`, ...GATE_IDS.map(id => id === heldId
      ? `\u001b[31m  hold ${id} ${id === 'red-main-freeze' ? e.verdict.results[0].reason : 'test-gaming suspected'}\u001b[0m`
      : `  pass ${id} fixture`), ...(mode === 'missing footer' ? [] : ['merge-gate: HOLD — held'])].join('\n');
    const runGh = (args, options) => {
      calls.push(args);
      expect(options.timeout).toBe(30_000);
      expect(options.maxBuffer).toBeGreaterThan(0);
      if (args.includes(`repos/${repo}/actions/jobs/${e.row.id}/logs`)) {
        expect(args).toContain('--allow-escape-sequences'); return log;
      }
      expect(args).toEqual(['api', `repos/${repo}/actions/jobs/${e.row.id}`]);
      return JSON.stringify(e.job);
    };
    e.verdict = readMergeGateVerdict({ repo, jobId: e.row.id, prNumber: e.prNumber, cache, runGh });
    e.job = cache.get(`${repo}/${e.row.id}`).job;
    expect(calls).toHaveLength(2);
    expect(holdClass.freezeOnlyMergeGateHold(e).excused).toBe(mode === 'freeze');
    if (mode === 'missing footer') expect(e.verdict.error).toMatch(/missing/);
  });
});
describe('readMergeGateRun', () => {
  it('reads the immutable run with bounded, throttled gh IO', () => {
    const runGh = vi.fn(() => JSON.stringify(freezeEvidence().run));
    expect(holdClass.readMergeGateRun({ repo: 'fixture/repo', runId: 45086083740, runGh })).toEqual(freezeEvidence().run);
    expect(runGh).toHaveBeenCalledWith(['api', 'repos/fixture/repo/actions/runs/45086083740'], expect.objectContaining({
      encoding: 'utf8', timeout: 30_000, maxBuffer: expect.any(Number), throttle: { op: 'merge-gate-run', repo: 'fixture/repo' } }));
  });
  it.each(['unparseable JSON', 'throw', 'null', 'array', 'string'])('returns an error for %s', mode => {
    const runGh = () => { if (mode === 'throw') throw new Error('offline');
      return ({ 'unparseable JSON': '{', null: 'null', array: '[]', string: '"run"' })[mode]; };
    expect(holdClass.readMergeGateRun({ repo: 'fixture/repo', runId: 45086083740, runGh }).error).toBeTruthy();
  });
});

describe('readCurrentMainFreeze', () => {
  let board;
  beforeEach(() => { board = mkdtempSync(join(tmpdir(), 'push-freeze-reader-')); });
  afterEach(() => { rmSync(board, { recursive: true, force: true }); });
  function fixture() {
    const mainSha = 'd'.repeat(40), calls = [];
    const state = { mainSha, freeze: { frozen: false }, main: { runs: [
      { databaseId: 42, headSha: mainSha, status: 'completed', conclusion: 'failure', event: 'push',
        createdAt: '2026-11-29T12:00:00Z', updatedAt: '2026-11-29T12:01:00Z' },
      { databaseId: 41, headSha: 'e'.repeat(40), status: 'completed', conclusion: 'success', event: 'push',
        createdAt: '2026-11-29T11:00:00Z', updatedAt: '2026-11-29T11:01:00Z' },
    ] } };
    const read = () => readCurrentMainFreeze({ repo: 'fixture/repo', board,
      runGh: (args, options) => {
        calls.push(args);
        expect(args).toEqual(['api', 'repos/fixture/repo/git/ref/heads/main']);
        expect(options).toMatchObject({ timeout: 30_000, maxBuffer: 1024 * 1024, throttle: { repo: 'fixture/repo' } });
        if (state.throw) throw new Error('fixture timeout');
        return state.raw ?? JSON.stringify({ object: { sha: state.mainSha } });
      },
      readMain: args => { expect(args.repo).toBe('fixture/repo'); return state.main; },
      readFreeze: args => {
        expect(args).toMatchObject({ board, readsSource: 'api', slug: 'fixture/repo' });
        if (state.move) state.mainSha = 'f'.repeat(40);
        return state.freeze;
      } });
    return { state, calls, read };
  }
  it('reads a live main freeze and rechecks the head with bounded throttled IO', () => {
    const h = fixture();
    expect(h.read()).toEqual({ mainSha: h.state.mainSha, frozen: true, reason: 'main CI red since ddddddddd' });
    expect(h.calls).toHaveLength(2);
  });
  it.each(['throw', 'bad JSON', 'null head', 'malformed head', 'main error', 'missing runs', 'empty runs',
    'pending main', 'wrong main', 'bad run', 'freeze error', 'missing freeze', 'malformed freeze', 'moved head',
    'oversized runs', 'unknown conclusion', 'unknown event', 'malformed run head'])
  ('holds unreadable or ambiguous current main freeze: %s', mode => {
    const h = fixture();
    if (mode === 'throw') h.state.throw = true;
    if (mode === 'bad JSON') h.state.raw = '{';
    if (mode === 'null head') h.state.raw = 'null';
    if (mode === 'malformed head') h.state.mainSha = '?';
    if (mode === 'main error') h.state.main = { error: 'fixture offline' };
    if (mode === 'missing runs') h.state.main = {};
    if (mode === 'empty runs') h.state.main.runs = [];
    if (mode === 'pending main') h.state.main.runs[0].status = 'in_progress';
    if (mode === 'wrong main') h.state.main.runs[0].headSha = 'f'.repeat(40);
    if (mode === 'bad run') h.state.main.runs[0].createdAt = '?';
    if (mode === 'freeze error') h.state.freeze = { error: 'fixture offline' };
    if (mode === 'missing freeze') h.state.freeze = null;
    if (mode === 'malformed freeze') h.state.freeze = { frozen: 'true' };
    if (mode === 'moved head') h.state.move = true;
    if (mode === 'oversized runs') h.state.main.runs = Array.from({ length: 31 }, () => ({ ...h.state.main.runs[0] }));
    if (mode === 'unknown conclusion') h.state.main.runs[0].conclusion = 'neutral';
    if (mode === 'unknown event') h.state.main.runs[0].event = 'pull_request';
    if (mode === 'malformed run head') h.state.main.runs[1].headSha = '?';
    expect(h.read()).toMatchObject({ error: expect.any(String) });
  });
  it('a readable green main is not freeze evidence', () => {
    const h = fixture(); h.state.main.runs[0].conclusion = 'success';
    expect(h.read()).toEqual({ mainSha: h.state.mainSha, frozen: false, reason: null });
  });
});
