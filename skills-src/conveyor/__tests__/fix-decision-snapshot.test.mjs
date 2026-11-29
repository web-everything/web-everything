import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { decisionOutcome, isConfirmedLaunch } from '../../../scripts/lib/decision-outcome.mjs';
import { buildFixDecisionSnapshot } from '../fix-decision-snapshot.mjs';
import { buildCliDaemonEffects, createReconcilePlanCache, defaultReadNotesForRepo,
  resolveDecisionSnapshotPath, resolveFixPassBudgets, runDaemonLoop, runReconcileNotesAllRepos, runTickAllRepos } from '../reconcile-fix-dispatch-daemon.mjs';
import { runReconcileFixDispatch } from '../../../scripts/conveyor/reconcile-fix-dispatch.mjs';
import { runReconcileCiHealDispatch, resetCiHealFlushDeadlineState } from '../../../scripts/operations/ci-heal-pr-dispatch.mjs';
import { writeJsonAtomic } from '../../../scripts/lib/atomic-json-file.mjs';
import * as borrow from '../../../scripts/lib/fix-slot-borrow.mjs';
import * as chain from '../../../scripts/lib/fix-executor-chain.mjs';
import * as routing from '../../../scripts/lib/ai-routing.mjs';
import * as review from '../../../scripts/lib/review-settings.mjs';
import * as safety from '../../../scripts/conveyor/repeated-finding-reset.mjs';
import * as verdict from '../../../scripts/conveyor/ci-heal-verdict-recheck.mjs';
import * as recovery from '../../../scripts/conveyor/ci-red-recovery-watch.mjs';
import * as planner from '../../../scripts/conveyor/reconcile-pass.mjs';
import * as fixDispatch from '../../../scripts/conveyor/reconcile-fix-dispatch.mjs';
import * as healDispatch from '../../../scripts/operations/ci-heal-pr-dispatch.mjs';
import * as facts from '../../../scripts/lib/fix-facts.mjs';
import * as heavy from '../../../scripts/readiness/heavy-admission.mjs';
import * as resources from '../../../scripts/lib/resource-gate.mjs';
import * as reclaim from '../../../scripts/conveyor/fixer-stuck-reclaim.mjs';
import deferredNotesBreak from '../../../scripts/conveyor/soak/breaks/deferred-notes-read-fabricates-note.mjs';

vi.mock('../../../scripts/lib/daemon-heap-log.mjs', () => ({ logDaemonHeap: () => {} }));
vi.mock('node:fs', async original => ({ ...await original(), readFileSync: vi.fn((...args) => { throw new Error(`unexpected read ${args[0]}`); }) }));
vi.mock('node:child_process', async original => ({ ...await original(), execFileSync: vi.fn(() => { throw new Error('unexpected host command'); }) }));
vi.mock('../../../scripts/conveyor/reconcile-pass.mjs', async original => ({ ...await original(), defaultReadPrs: vi.fn(() => { throw new Error('unexpected PR read'); }) }));
const actualFs = await vi.importActual('node:fs');
const WE = 'web-everything/web-everything', FUI = 'frontier-ui/frontierui';
const roots = [], records = [];
const temp = () => { const root = mkdtempSync(join(tmpdir(), 'decision-fixture-')); roots.push(root); return root; };
const outcome = (phase, extra = {}) => decisionOutcome({ phase, complete: true, reasons: [], dispatched: [], refusals: [], reconcileRefusals: [], notes: [], ...extra });
function fixture(repos = [WE]) {
  return { decisionTick: { v: 1, passMs: 20, declared: repos, reasons: [], repos: repos.map(repo => ({ repo, reasons: [] })) },
    decisionPhases: Object.fromEntries([['fix', 'fix'], ['ciHeal', 'ci-heal'], ['notes', 'notes']].map(([slot, phase]) => [slot, repos.map(repo => ({ repo, decision: outcome(phase) }))])) };
}
const options = () => ({ declaredRepos: [WE], intervalMs: 100, now: () => 1234567890000, uuid: () => '12345678-1234-4321-8321-123456789abc' });
const build = (input = fixture(), extra = {}) => { const out = buildFixDecisionSnapshot(input, { ...options(), ...extra }); records.push(out.record); return out; };
const launched = (extra = {}) => ({ pr: 1, agentId: 'worker', sessionId: 'session', ...extra });
const refusal = (extra = {}) => ({ pr: 1, kind: 'held', why: 'busy', ...extra });
const note = (extra = {}) => ({ prNumber: 1, kind: 'round-cap-exhausted', text: 'needs a person', ...extra });
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(borrow, 'resolveFixExecutorSetting').mockReturnValue({ value: 'claude', source: 'fixture' });
  vi.spyOn(chain, 'resolveRepairExecutorChains').mockReturnValue({ fix: {}, 'ci-heal': {} });
  vi.spyOn(routing, 'resolveAiRouting').mockReturnValue({ value: {} });
  vi.spyOn(routing, 'aiRoutingInputs').mockReturnValue({});
  vi.spyOn(review, 'resolveReviewSettings').mockReturnValue({ rulingResolvesStandDown: false });
  vi.spyOn(review, 'resolveReviewSettingSource').mockReturnValue('fixture');
  vi.spyOn(safety, 'resolveFixSafety').mockReturnValue({ value: { alertAtRoundCap: false }, sources: { alertAtRoundCap: 'fixture' } });
  vi.spyOn(verdict, 'resolveCiHealVerdictSettings').mockReturnValue({ voidNeedsHumanWhenCiGreen: false });
  vi.spyOn(recovery, 'resolveApplyBudgetMs').mockReturnValue(1000);
});
afterEach(() => {
  for (const record of records.splice(0)) {
    expect(record.complete).toBe(record.reasons.length === 0);
    expect(record.complete).toBe(record.repos.length > 0 && record.repos.every(repo => repo.ok));
  }
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  resetCiHealFlushDeadlineState(); vi.restoreAllMocks();
});

describe('typed outcomes', () => {
  it.each([
    [launched(), true, undefined], [launched({ agentId: 'session' }), false, undefined],
    [launched({ agentId: '  refused:busy' }), false, undefined],
    [launched({ agentId: null, resumed: true }), true, undefined],
    [launched({ agentId: null, resumed: true, sessionId: '  refused:busy' }), false, undefined],
    [launched({ agentId: null, resumed: true, sessionId: '' }), false, undefined],
    [launched({ pr: 0 }), false, 'malformed-launch pr'],
    ...['held', 'refused', 'failed', 'error', 'ok', 'claim'].map(key => [launched({ [key]: null }), false, `malformed-launch pr=1 ${key}`]),
    [launched({ kind: 'ci-heal-salvage' }), false, undefined],
    ...['ci-timeout-rerun', 'timeout-retry-needs-human'].flatMap(kind => [
      [launched({ kind, status: 'requested' }), false, undefined], [launched({ kind }), false, 'malformed-launch status']]),
    ...['status', 'outcome'].flatMap(key => ['failed', 'held', 'refused', 'error'].map(value => [launched({ [key]: value }), false, 'failed-launch'])),
    [launched({ status: 'requested' }), false, 'malformed-launch'],
    [launched({ launched: 'unverified' }), false, undefined], [launched({ launched: true }), false, 'malformed-launch'],
    [{ pr: 1, sessionId: 's' }, false, undefined], [{ pr: 1, agentId: 's' }, true, undefined],
  ])('isConfirmedLaunch %j', (row, confirmed, reason) => { expect(isConfirmedLaunch(row)).toEqual({ confirmed, ...(reason ? { reason } : {}) }); });
  it.each([null, [], {}, 42])('note-text-table %j', text => {
    expect(outcome('notes', { notes: [note({ text })] })).toMatchObject({ complete: false, reasons: ['malformed-note 0 text'], notes: [{ pr: 1, text: '(malformed text)' }] });
  });
  it('refusal-layers-retained', () => { expect(outcome('fix', { refusals: [refusal()], reconcileRefusals: [refusal()] }).refusals.map(row => row.layer)).toEqual(['dispatch', 'reconcile']); });
  it.each([{ pr: 1, prNumber: 2, kind: 'held' }, { pr: -1, kind: 'held' }, { pr: 1, kind: ' ' }, { pr: 1, kind: 'held', why: null }])('malformed refusals fail closed %j', row => {
    expect(outcome('fix', { refusals: [row] })).toMatchObject({ complete: false, reasons: ['malformed-refusal 0'] });
  });
  it('repo refusal and missing text remain evidence', () => {
    expect(outcome('fix', { refusals: [{ pr: null, kind: 'held' }] })).toMatchObject({ complete: false, reasons: ['repo-refusal held'] });
    expect(outcome('notes', { notes: [{ prNumber: 1, kind: 'ask' }] }).notes[0].text).toBe('(no text recorded)');
    expect(outcome('fix', { refusals: [{ pr: 1, kind: 'held' }] }).refusals[0].why).toBe('(no reason recorded)');
  });
  it.each([null, 'message', { prNumber: 0, kind: 'ask' }, { prNumber: 1, kind: ' ' }])('malformed note is dropped: %j', row => {
    expect(outcome('notes', { notes: [row] })).toMatchObject({ complete: false, reasons: ['malformed-note 0'], notes: [] });
  });
  it('payload-cannot-flip', () => {
    const input = { phase: 'fix', complete: true, dispatched: [launched()], refusals: [refusal()], notes: [note()] };
    expect(decisionOutcome({ ...input, ok: false, launches: [999], decision: null })).toEqual(decisionOutcome(input));
    expect(outcome('fix', { dispatched: [launched({ payload: { ok: false } })] }).launches).toEqual([1]);
  });
  it('failure status wins over any other status value', () => {
    expect(isConfirmedLaunch(launched({ status: 'requested', outcome: 'failed' }))).toEqual({ confirmed: false, reason: 'failed-launch' });
  });
});

describe('snapshot schema and precedence', () => {
  it('reads only typed evidence; garbage budgets leave the record unchanged', () => {
    const input = fixture(); expect(build({ ...input, budgets: 'garbage', dispatched: [launched()], notes: [note()] }).record).toEqual(build(input).record);
  });
  it.each([
    ['extra tick key', input => { input.decisionTick.extra = true; }, 'malformed-outcome decisionTick'],
    ['missing tick repo', input => { input.decisionTick.repos = []; }, `missing-outcome decisionTick ${WE}`],
    ['duplicate tick repo', input => { input.decisionTick.repos.push(input.decisionTick.repos[0]); }, 'contradictory decisionTick.repos'],
    ['disagreed declared', input => { input.decisionTick.declared = [FUI]; }, 'contradictory decisionTick.declared'],
    ['missing decision', input => { input.decisionPhases.fix = []; }, 'missing-outcome'],
    ['wrong slot', input => { input.decisionPhases.fix[0].decision.phase = 'ci-heal'; }, 'misplaced-outcome'],
    ['duplicate decision', input => { input.decisionPhases.fix.push(input.decisionPhases.fix[0]); }, 'contradictory'],
    ['null notes', input => { input.decisionPhases.notes[0].decision.notes = null; }, 'malformed-outcome'],
  ])('%s refuses completeness', (_name, mutate, reason) => {
    const input = fixture(); mutate(input); const { record } = build(input); expect(record.complete).toBe(false); expect(record.reasons.join(';')).toContain(reason);
  });
  it('undeclared-repo outcome is dropped', () => {
    const input = fixture(); input.decisionPhases.fix.push({ repo: FUI, decision: outcome('fix', { dispatched: [launched()] }) });
    const { record } = build(input); expect(record.prs).toEqual([]); expect(record.reasons.join(';')).toContain('undeclared-repo');
  });
  it.each([undefined, [], ['invalid'], [WE, 'invalid'], [WE, WE], ['longshore']])('declaredRepos %j fails closed', declaredRepos => { expect(build(fixture(), { declaredRepos }).record.complete).toBe(false); });
  it('keeps exact precedence records for launch plus held refusal or note', () => {
    for (const extra of [{ refusals: [refusal()] }, { notes: [note()] }]) {
      const input = fixture(); input.decisionPhases.fix[0].decision = outcome('fix', { dispatched: [launched()], ...extra });
      const row = build(input).record.prs[0];
      expect(row).toEqual({ repo: WE, pr: 1, dispatched: true, queued: null,
        refusals: extra.refusals ? [{ layer: 'dispatch', kind: 'held', why: 'busy' }] : [],
        operatorAsks: extra.notes ? [{ kind: 'round-cap-exhausted', text: 'needs a person' }] : [] });
    }
  });
  it.each(['granted', 'already-granted', 'deferred'])('a round-cap note persists whatever grant %s', action => {
    const input = fixture(); input.autoRoundGrants = [{ prNumber: 1, action }]; input.decisionPhases.notes[0].decision = outcome('notes', { notes: [note()] });
    expect(build(input).record.prs[0].operatorAsks).toEqual([{ kind: 'round-cap-exhausted', text: 'needs a person' }]);
  });
  it.each([32, 33])('caps %i reasons', n => {
    const input = fixture(); input.decisionTick.reasons = Array.from({ length: n }, (_, i) => `unverified ${String(i).padStart(2, '0')}`);
    const { record } = build(input); expect(record.reasons).toHaveLength(32); expect(record.reasons.includes('truncated reasons')).toBe(n > 32); expect(record.repos[0].ok).toBe(false);
  });
  it.each([500, 501])('bounds %i Unicode code points', n => {
    const input = fixture(); input.decisionPhases.notes[0].decision = outcome('notes', { notes: [note({ text: '😀'.repeat(n) })] });
    const { record } = build(input); expect([...record.prs[0].operatorAsks[0].text]).toHaveLength(Math.min(500, n)); expect(record.complete).toBe(n === 500);
  });
  it('counts before clipping colliding evidence', () => {
    const input = fixture(); input.decisionPhases.notes[0].decision = outcome('notes', { notes: ['a', 'b'].map(suffix => note({ text: 'x'.repeat(500) + suffix })) });
    expect(build(input).counts.operatorAsks).toEqual({ raw: 2, deduplicated: 2, retained: 1 });
  });
  it.each([500, 501])('bounds a %i-code-point reason', n => {
    const input = fixture(); input.decisionTick.reasons = ['😀'.repeat(n)]; const { record } = build(input);
    expect(record.reasons.every(reason => [...reason].length <= 500)).toBe(true); expect(record.reasons.includes('truncated string')).toBe(n > 500);
  });
  it('joins raw, deduplicated and retained counts without losing evidence', () => {
    const input = fixture(); input.decisionPhases.fix[0].decision = outcome('fix', { dispatched: [launched(), launched()], refusals: [refusal(), refusal()], reconcileRefusals: [refusal(), refusal()], notes: [note(), note()] });
    const { counts } = build(input);
    for (const key of ['qualifyingLaunches', 'dispatchRefusals', 'reconcileRefusals', 'operatorAsks']) expect(counts[key]).toEqual({ raw: 2, deduplicated: 1, retained: 1 });
  });
  it.each([500, 501])('bounds %i PRs deterministically', n => {
    const input = fixture(); input.decisionPhases.fix[0].decision = outcome('fix', { dispatched: Array.from({ length: n }, (_, i) => launched({ pr: i + 1 })) });
    const { record, counts } = build(input); expect(record.prs).toHaveLength(Math.min(n, 500)); expect(record.complete).toBe(n === 500); expect(counts.union).toBe(n);
    if (n > 500) expect(record.repos.every(repo => !repo.ok)).toBe(true);
  });
  it('caps pretty UTF-8 bytes and makes every repo incomplete', () => {
    const input = fixture([WE, FUI]); input.decisionPhases.notes[0].decision = outcome('notes', { notes: Array.from({ length: 500 }, (_, i) => note({ prNumber: i + 1, text: '😀'.repeat(500) })) });
    const { record } = build(input, { declaredRepos: [WE, FUI] }); expect(Buffer.byteLength(`${JSON.stringify(record, null, 2)}\n`)).toBeLessThanOrEqual(1024 * 1024); expect(record.prs.length).toBeLessThan(500); expect(record.repos.every(repo => !repo.ok)).toBe(true);
  });
  it.each([32, 33])('bounds %i asks and refusals after deduplication', n => {
    const input = fixture(); input.decisionPhases.fix[0].decision = outcome('fix', {
      refusals: Array.from({ length: n }, (_, i) => refusal({ why: `why ${i}` })),
      notes: Array.from({ length: n }, (_, i) => note({ text: `ask ${i}` })),
    });
    const { record } = build(input); expect(record.prs[0].refusals).toHaveLength(Math.min(n, 32)); expect(record.prs[0].operatorAsks).toHaveLength(Math.min(n, 32)); expect(record.complete).toBe(n === 32);
  });
  it('tick-level reasons invalidate every repository while local reasons stay local', () => {
    const input = fixture([WE, FUI]); input.decisionTick.repos[0].reasons = ['orphan-guard-held pr=1'];
    expect(build(input, { declaredRepos: [WE, FUI] }).record.repos.find(row => row.repo === FUI).ok).toBe(true);
    input.decisionTick.reasons = ['yielded-for-adoption']; expect(build(input, { declaredRepos: [WE, FUI] }).record.repos.every(row => !row.ok && row.error.includes('yielded-for-adoption'))).toBe(true);
  });
});

function fixOptions(extra = {}) {
  return { root: temp(), repo: WE, now: 1000, clock: () => 1000, stepNow: () => 1000, stepLog() {},
    checkStaleness: () => ({ fresh: true, behind: 0 }), reconcile: () => ({ dispatch: [], refusals: [], notes: [] }),
    loadItems: () => [], listBuildClaims: () => [], listFixClaims: () => [], pickFreeLanes: () => [2],
    resolveProfile: () => ({ capabilities: { fix: true, ciHeal: true }, lanePoolRepo: '.' }),
    priorityShadow: null, tryResumeRound: null, tryResume: () => null, netScope: null, prStack: null,
    readPushHold: () => null, readPrComments: () => [], fetchItemlessDiffPaths: () => ['scripts/example.mjs'],
    findItemFn: () => ({ num: '9001', scope: ['we:scripts/example.mjs'] }), fixSettings: {}, ...extra };
}
function healOptions(extra = {}) {
  const root = temp();
  return { root, repo: WE, now: () => 1000, unsupportedPath: join(root, 'unsupported.json'),
    checkStaleness: () => ({ fresh: true, behind: 0 }), reconcile: () => ({ dispatch: [], refusals: [] }),
    resolveProfile: () => ({ capabilities: { fix: true, ciHeal: true }, lanePoolRepo: '.' }),
    pollAttempts: () => [], flushOwed: () => ({}), flushTimeouts: async () => [], expireLost: () => [],
    fixConfig: {}, currentBuild: () => 'fixture', timeoutHold: () => null,
    fixLoop: { killed: () => false, readRows: () => [], append: () => {}, readSessionLog: () => '', currentBuild: () => 'fixture' },
    resolveWorkUnit: () => ({ itemNum: null, scope: [] }), pickFreeLanes: () => [2], ...extra };
}
function tickOptions(extra = {}) {
  const quiet = () => ({ dispatched: [], refusals: [], reconcileRefusalDetails: [], applied: [], notes: [], rows: [] });
  return { repos: [WE], now: () => 1000, log() {}, allowStandDownAutoProceed: false,
    authGateOverride: () => ({ paused: false }), fixSettings: { skipEmptySteps: false }, reuseReconcilePlan: false,
    passBudgets: resolveFixPassBudgets({ env: {}, file: {} }), budgetRotation: {}, prCursors: {}, orphanSettled: new Map(),
    orphanGuardTick: null, listBouncedPrs: () => [], fixTick: () => ({ ...quiet(), decision: outcome('fix') }),
    ciHealTick: () => ({ ...quiet(), decision: outcome('ci-heal') }), hungCiTick: quiet,
    mainRedRebaseTick: quiet, missingRunTick: quiet, promoteDraftTick: quiet, notesTick: quiet,
    supersedeTick: quiet, awaitVerifyTick: quiet, stuckFixerTick: quiet, ...extra };
}
describe('producer and daemon composition', () => {
  it('deferred-fix-emits-incomplete-decision-without-throw', () => {
    const result = runReconcileFixDispatch(fixOptions({ reconcile: () => ({ deferred: true, message: 'budget' }) }));
    expect(result.decision).toMatchObject({ complete: false, reasons: ['deferred fix read'], refusals: [] });
  });
  it.each([{ ok: null }, { claim: { ok: null } }])('real fix rejects malformed dispatch %j', extra => {
    const result = runReconcileFixDispatch(fixOptions({ reconcile: () => ({ dispatch: [{ kind: 'fix', prNumber: 1, headRefName: 'lane/9001-fixture', files: ['scripts/example.mjs'] }], refusals: [] }), dispatch: () => launched(extra) }));
    expect(result.dispatched).toHaveLength(1); expect(result.decision.complete).toBe(false); expect(result.decision.reasons.join(';')).toContain('malformed-launch'); expect(result.decision.launches).toEqual([]);
    const input = fixture(); input.decisionPhases.fix[0].decision = result.decision; input.decisionPhases.notes[0].decision = outcome('notes', { notes: [note()] });
    expect(build(input).record).toMatchObject({ complete: false, prs: [{ dispatched: false }] });
  });
  it('ci-heal-refused-result-not-launch', async () => {
    const result = await runReconcileCiHealDispatch(healOptions({ reconcile: () => ({ dispatch: [{ kind: 'ci-heal', admission: { admitted: true }, prNumber: 1, headRefName: 'lane/9001-fixture' }], refusals: [] }), dispatch: async () => launched({ refused: true }) }));
    expect(result.dispatched).toHaveLength(1); expect(result.decision).toMatchObject({ complete: false, reasons: ['malformed-launch pr=1 refused'], launches: [] });
  });
  it('real producers over empty work are complete without host IO', async () => {
    const input = tickOptions({ fixTick: options => runReconcileFixDispatch(fixOptions(options)), ciHealTick: options => runReconcileCiHealDispatch(healOptions(options)) });
    // Replace the fan-out options after building fixture ports, preserving only its repo/deadline/clock.
    input.fixTick = ({ repo, deadlineAt }) => runReconcileFixDispatch(fixOptions({ repo, deadlineAt }));
    input.ciHealTick = ({ repo, deadlineAt }) => runReconcileCiHealDispatch(healOptions({ repo, deadlineAt }));
    expect(build(await runTickAllRepos(input)).record.complete).toBe(true);
  });
  it('real fix launch with no earlier acted-on PR is complete and dispatched', async () => {
    const result = await runTickAllRepos(tickOptions({ fixTick: () => runReconcileFixDispatch(fixOptions({ reconcile: () => ({ dispatch: [{ kind: 'fix', prNumber: 1, headRefName: 'lane/9001-fixture', files: ['scripts/example.mjs'] }], refusals: [] }), dispatch: () => launched() })) }));
    const { record } = build(result); expect(record.complete).toBe(true); expect(record.prs[0].dispatched).toBe(true);
  });
  it.each(['refusals', 'reconcileRefusalDetails'])('later-phase-refusal-vetoes-earlier-launch %s', key => {
    return runTickAllRepos(tickOptions({ fixTick: () => ({ dispatched: [launched()], refusals: [], decision: outcome('fix', { dispatched: [launched()] }) }), promoteDraftTick: () => ({ dispatched: [], refusals: [], [key]: [refusal()] }) })).then(result => {
      const { record } = build(result); expect(record.repos[0].ok).toBe(false); expect(record.reasons.join(';')).toContain('excluded-phase-refusal promote-draft');
    });
  });
  it('deferred counts from an excluded phase invalidate the tick', async () => {
    const result = await runTickAllRepos(tickOptions({ promoteDraftTick: () => ({ dispatched: [], refusals: [], deferred: [1] }) }));
    expect(result.decisionTick.reasons).toContain('deferred promote-draft'); expect(build(result).record.complete).toBe(false);
  });
  it.each([
    ['auth-paused', { authGateOverride: () => ({ paused: true }) }, 'fix'],
    ['inline-disabled', { ciHealInline: false }, 'ciHeal'],
    ['ci-heal-busy', { ciHealLock: true, withCiHealLock: async () => ({ skipped: 'busy' }) }, 'ciHeal'],
  ])('placeholder %s', async (reason, extra, slot) => {
    const result = await runTickAllRepos(tickOptions(extra)); expect(result.decisionPhases[slot][0].decision.reasons).toContain(reason); expect(build(result).record.complete).toBe(false);
  });
  it('supersede isolation retains declared repos with blocked placeholders', async () => {
    const result = await runTickAllRepos(tickOptions({ repos: [WE, FUI], supersedeTick: ({ repo }) => ({ repo, blocked: repo === FUI, holds: [] }) }));
    const { record } = build(result, { declaredRepos: [WE, FUI] }); expect(record.repos.find(repo => repo.repo === WE).ok).toBe(true); expect(record.repos.find(repo => repo.repo === FUI).error).toContain('supersede-blocked');
  });
  it('stuck-grant-persists-as-ask', () => {
    const result = runReconcileNotesAllRepos({ repos: [WE], now: () => 1000, dryRun: false,
      tick: () => ({ notes: [], prsByNumber: new Map([[1, { number: 1 }]]) }),
      safety: { value: { alertAtRoundCap: true }, sources: { alertAtRoundCap: 'fixture' } },
      stuckAfterGrant: () => 'still capped', publish: () => ({ ok: true }) });
    expect(result.decisions[0].decision.notes).toEqual([{ pr: 1, kind: 'at-round-limit', text: 'still capped' }]);
  });
  it('placeholder budget-skipped', async () => {
    let time = 1000; const input = tickOptions({ now: () => (time += 2) }); input.passBudgets.fixMs.value = 1;
    const result = await runTickAllRepos(input); expect(result.decisionPhases.fix[0].decision.reasons).toContain('budget-skipped'); expect(build(result).record.complete).toBe(false);
  });
  it('placeholder notes-deadline before repo discovery', async () => {
    let time = 1000; const input = tickOptions({ now: () => ++time }); input.passBudgets.notesMs.value = 2;
    const result = await runTickAllRepos(input); expect(result.decisionPhases.notes[0]?.decision.reasons).toContain('notes-deadline'); expect(build(result).record.complete).toBe(false);
  });
  it.each(['held', 'unknown'])('excluded-phase holds veto every repo when unassociated: %s', async action => {
    const result = await runTickAllRepos(tickOptions({ repos: [WE, FUI], awaitVerifyTick: () => ({ rows: action === 'held' ? [{ decision: 'hold' }] : [], holds: action === 'unknown' ? [{ repo: 'unknown' }] : [] }) }));
    const { record } = build(result, { declaredRepos: [WE, FUI] }); expect(record.repos.every(row => !row.ok)).toBe(true); expect(record.reasons.join(';')).toContain('excluded-phase-hold await-verify');
  });
  function orphanFixture(extra = {}) {
    vi.spyOn(facts, 'warmFixFacts').mockResolvedValue({}); vi.spyOn(facts, 'takeFixReadStats').mockReturnValue({});
    vi.spyOn(heavy, 'resolveLiveQueueBaseline').mockReturnValue({ bypassed: 'fixture' });
    vi.spyOn(resources, 'createResourceFixThrottle').mockReturnValue({ tryAdmit: () => ({ admit: true }) });
    vi.spyOn(reclaim, 'runFixerStuckReclaimPass').mockResolvedValue({ rows: [] });
    vi.spyOn(fixDispatch, 'runReconcileFixDispatch').mockReturnValue({ dispatched: [], refusals: [], decision: outcome('fix') });
    vi.spyOn(healDispatch, 'runReconcileCiHealDispatch').mockResolvedValue({ dispatched: [launched()], refusals: [], decision: outcome('ci-heal', { dispatched: [launched()] }) });
    return tickOptions({ fixTick: undefined, ciHealTick: undefined, stuckFixerTick: undefined, rulingStandDownTick: () => ({ rows: [] }),
      orphanGuardTick: async ({ repos }) => { for (const repo of repos) expect(repo.slug).toBe(WE); return { rows: [{ repo: WE, pr: 1, decision: 'none', result: 'live-owner' }] }; }, ...extra });
  }
  it('orphan-held-ci-heal-launch-retains-refusal', async () => {
    const result = await runTickAllRepos(orphanFixture()); const { record } = build(result);
    expect(record.reasons.join(';')).toContain('orphan-guard-held pr=1'); expect(record.repos[0].ok).toBe(false); expect(record.complete).toBe(false);
    expect(record.prs[0]).toMatchObject({ dispatched: true, refusals: [{ layer: 'dispatch', kind: 'orphan-guard-deferred' }] });
  });
  it('placeholder orphan-guard-deferred', async () => {
    const result = await runTickAllRepos(orphanFixture({ orphanGuardTick: async () => { throw new Error('unknown'); } }));
    expect(result.decisionPhases.fix[0].decision.reasons).toContain('orphan-guard-deferred'); expect(build(result).record.complete).toBe(false);
  });
});

describe('notes read validity', () => {
  it('deferred-plan-real-notes-and-cache-do-not-post', () => {
    const report = deferredNotesBreak.run(); expect(report.violations).toEqual([]);
    for (const observation of report.observations) {
      expect(observation).toMatchObject({ notes: [], posts: 0, parks: 0, readUnverified: 'deferred: author lookup throttled', decision: { complete: false } });
    }
  });
  it.each([null, Object.assign([], { discoveryIncomplete: true }), Object.assign([], { sampled: true }), [{ number: 1, readFailed: true }], [{ number: 1, deferred: true }], [{ number: 1, outcome: 'read-failed' }]])('notes-partial-read-is-incomplete %j', rows => {
    const result = defaultReadNotesForRepo({ repo: WE, readPrs: () => rows, reconcile: input => { input.readPrs({}); return { notes: [] }; } }); expect(result.readUnverified).toBeTruthy();
  });
  it.each(['hit', 'miss'])('cache-filtered-notes-are-incomplete %s', path => {
    for (const cause of ['touched', 'fingerprint', 'claim', 'all']) {
      let fingerprints = new Map([[1, 'a']]), claims = new Set();
      const cache = createReconcilePlanCache({ now: () => 1000, log() {}, readFingerprints: () => fingerprints, readClaims: () => claims,
        reconcile: () => ({ dispatch: [], notes: [note()] }) });
      if (path === 'hit') cache.reconcile({ repo: WE });
      if (cause === 'touched' || path === 'miss') cache.markTouched({ dispatched: [{ repo: WE, pr: 1 }] });
      if (cause === 'fingerprint') fingerprints = new Map([[1, 'b']]);
      if (cause === 'claim') claims = new Set(['fix:1']);
      if (cause === 'all') fingerprints = new Map([[1, 'a'], ['main-ci-state', 'changed']]);
      if (path === 'miss') cache.reconcile({ repo: WE });
      const result = cache.notes(WE); expect(result.readUnverified, cause).toBeTruthy();
    }
  });
  it('unfiltered-plan-shape-unchanged', () => {
    const plan = { dispatch: [], notes: [] };
    const cache = createReconcilePlanCache({ now: () => 1000, log() {}, readFingerprints: () => new Map(), readClaims: () => new Set(), reconcile: () => plan });
    expect(cache.reconcile({ repo: WE })).toEqual(plan); expect(plan).not.toHaveProperty('filteredPrs'); expect(plan).not.toHaveProperty('readPartial');
  });
  it.each([null, {}, 'missing'])('malformed notes list cannot become a complete empty read: %j', notes => {
    const read = defaultReadNotesForRepo({ repo: WE, readPrs: () => [], reconcile: input => { input.readPrs({}); return { notes }; } });
    expect(read.readUnverified).toBeTruthy();
  });
  it.each([null, {}, false])('missing notes result remains unknown: %j', result => {
    const out = runReconcileNotesAllRepos({ repos: [WE], tick: () => result, now: () => 1000, dryRun: true });
    expect(out.decisions[0].decision.complete).toBe(false);
  });
  it.each([Object.assign([], { discoveryIncomplete: true }), Object.assign([], { sampled: true }), [{ number: 1, 'read-failed': true }]])('partial cache read cannot be certified by later hydration %j', rows => {
    vi.mocked(planner.defaultReadPrs).mockReturnValue(rows);
    const cache = createReconcilePlanCache({ now: () => 1000, log() {}, readFingerprints: () => new Map(), readClaims: () => new Set(),
      reconcile: input => { input.readPrs({}); input.enrichCodeQL([], {}); return { dispatch: [], notes: [] }; } });
    expect(cache.reconcile({ repo: WE }).readPartial).toBe(true); expect(cache.notes(WE).readUnverified).toBeTruthy();
  });
  it('a partial or filtered notes outcome vetoes an otherwise confirmed launch', async () => {
    const result = await runTickAllRepos(tickOptions({ notesTick: () => ({ notes: [], readUnverified: 'filtered' }),
      fixTick: () => ({ dispatched: [launched()], refusals: [], decision: outcome('fix', { dispatched: [launched()] }) }) }));
    expect(build(result).record).toMatchObject({ complete: false, repos: [{ ok: false }], prs: [{ dispatched: true }] });
  });
});

describe('persistence and no-write', () => {
  const effects = (path, extra = {}) => {
    const lines = []; const e = buildCliDaemonEffects({ owner: 'fixture', handoffDir: temp(), log: { error: line => lines.push(line) }, intervalMs: 100, decisionSnapshot: { ...options(), path, ...extra } }); return { ...e, lines };
  };
  it('resolves snapshot against injected checkout independently of cwd', () => { const root = temp(); expect(resolveDecisionSnapshotPath({ repoRoot: root, cwd: temp() })).toBe(join(root, '.conveyor/fix-dispatch-decisions.json')); });
  it('atomically replaces, creates parents and logs matching tick counts', () => {
    const path = join(temp(), 'parent', 'decisions.json'), e = effects(path); e.onTick(fixture());
    const record = JSON.parse(actualFs.readFileSync(path, 'utf8')); expect(record.complete).toBe(true); expect(e.lines.at(-1)).toContain(`completed tickId=${record.tickId}`); expect(readdirSync(join(path, '..'))).toEqual(['decisions.json']);
    const input = fixture(); input.decisionTick.reasons = ['auth-paused']; e.onTick(input);
    expect(JSON.parse(actualFs.readFileSync(path, 'utf8'))).toMatchObject({ complete: false, reasons: ['auth-paused'] });
    const restarted = effects(path); restarted.onTick(fixture()); expect(JSON.parse(actualFs.readFileSync(path, 'utf8')).complete).toBe(true);
  });
  it('501-row real effects run records truncation and matching counts', () => {
    const path = join(temp(), 'decisions.json'), e = effects(path), input = fixture(); input.decisionPhases.fix[0].decision = outcome('fix', { dispatched: Array.from({ length: 501 }, (_, i) => launched({ pr: i + 1 })) }); e.onTick(input);
    const record = JSON.parse(actualFs.readFileSync(path, 'utf8')); expect(record.prs).toHaveLength(500); expect(record.complete).toBe(false); expect(e.lines.at(-1)).toContain('"union":501');
  });
  it('rename failure retains previous file and cleans temporary files', () => {
    const path = join(temp(), 'decisions.json'); writeFileSync(path, 'previous'); const e = effects(path, { write: (p, record) => writeJsonAtomic(p, record, { readFileSyncFn: actualFs.readFileSync, renameSyncFn: () => { throw new Error('rename denied'); } }) }); e.onTick(fixture());
    expect(actualFs.readFileSync(path, 'utf8')).toBe('previous'); expect(e.lines.at(-1)).toContain('decision-snapshot write failed'); expect(readdirSync(join(path, '..'))).toEqual(['decisions.json']);
  });
  it('skipped ticks and tick errors preserve file', async () => {
    const path = join(temp(), 'decisions.json'), e = effects(path); e.onTick(fixture()); const first = actualFs.readFileSync(path, 'utf8'); e.onTick({ skipped: true });
    await runDaemonLoop({ ...e, tickOnce: () => { throw new Error('unavailable'); }, heartbeat: () => true, sleep: async () => {}, maxTicks: 1 }); expect(actualFs.readFileSync(path, 'utf8')).toBe(first);
  });
  it('VITEST default never writes without an explicit path', () => { const write = vi.fn(), mkdir = vi.fn(); effects(undefined, { write, mkdir, repoRoot: temp() }).onTick(fixture()); expect(write).not.toHaveBeenCalled(); expect(mkdir).not.toHaveBeenCalled(); });
  it.each(['mkdir', 'build'])('contains %s failure and preserves prior evidence', which => {
    const path = join(temp(), 'decisions.json'); writeFileSync(path, 'previous');
    const e = effects(path, which === 'mkdir' ? { mkdir: () => { throw new Error('mkdir denied'); } } : { now: () => { throw new Error('clock unavailable'); } });
    expect(() => e.onTick(fixture())).not.toThrow(); expect(e.lines.at(-1)).toContain('decision-snapshot write failed'); expect(actualFs.readFileSync(path, 'utf8')).toBe('previous');
  });
});
