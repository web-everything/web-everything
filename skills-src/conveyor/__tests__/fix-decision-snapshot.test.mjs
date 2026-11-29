import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { buildFixDecisionSnapshot } from '../fix-decision-snapshot.mjs';
import { buildCliDaemonEffects, resolveDecisionSnapshotPath, resolveFixPassBudgets, runDaemonLoop, runTickAllRepos } from '../reconcile-fix-dispatch-daemon.mjs';
import { writeJsonAtomic } from '../../../scripts/lib/atomic-json-file.mjs';
import * as borrow from '../../../scripts/lib/fix-slot-borrow.mjs';
import * as chain from '../../../scripts/lib/fix-executor-chain.mjs';
import * as routing from '../../../scripts/lib/ai-routing.mjs';
import * as review from '../../../scripts/lib/review-settings.mjs';
import * as safety from '../../../scripts/conveyor/repeated-finding-reset.mjs';
import * as verdict from '../../../scripts/conveyor/ci-heal-verdict-recheck.mjs';
import * as recovery from '../../../scripts/conveyor/ci-red-recovery-watch.mjs';
import * as children from 'node:child_process';
import * as fs from 'node:fs';

vi.mock('../../../scripts/lib/daemon-heap-log.mjs', () => ({ logDaemonHeap: () => {} }));
vi.mock('node:fs', async original => {
  const fs = await original();
  return { ...fs, readFileSync: vi.fn(fs.readFileSync) };
});
vi.mock('node:child_process', async original => {
  const children = await original();
  return { ...children, execFileSync: vi.fn(children.execFileSync) };
});
const { readFileSync: readFixture } = await vi.importActual('node:fs');

const slugs = { a: 'owner/alpha', b: 'owner/beta' };
const phases = ['fix', 'ciHeal', 'hungCi', 'mainRedRebase', 'missingRun', 'promoteDraft', 'notes'];
const fanout = (repos = ['a']) => ({ repos: repos.map(repo => ({ repo, result: {} })), dispatched: [], refusals: [], reconcileRefusals: [] });
function fixture(repos = ['a']) {
  const decisionPhases = Object.fromEntries(phases.map(p => [p, fanout(repos)]));
  return { repos: decisionPhases.fix.repos, decisionPhases, decisionDiscovery: { required: false, repos: [] },
    ciHeal: decisionPhases.ciHeal, dispatched: [], refusals: [], reconcileRefusals: [], notes: [],
    autoRoundGrants: [], authPaused: false, passMs: 20, budgets: {}, phasePrCounts: {} };
}
const options = () => ({ repoSlugs: slugs, intervalMs: 100, now: () => 1234567890000, uuid: randomUUID, informationalKinds: ['informational'] });
const build = (f = fixture(), extra = {}) => buildFixDecisionSnapshot(f, { ...options(), ...extra });
const rank = (pr, extra = {}) => ({ pr, rank: 1, score: 3, ...extra });
const launch = (pr, extra = {}) => ({ repo: 'a', pr, agentId: `agent-${pr}`, sessionId: `session-${pr}`, ...extra });
const refuse = (prNumber, extra = {}) => ({ repo: 'a', prNumber, kind: 'held', why: 'unknown claim', ...extra });
const note = (prNumber, extra = {}) => ({ repo: 'a', prNumber, kind: 'ruling-dispute', text: 'operator decision needed', ...extra });
function ranked(n, repos = ['a']) {
  const f = fixture(repos);
  f.repos[0].result.scopeRanks = Array.from({ length: n }, (_, i) => rank(i + 1));
  return f;
}
const roots = [];
const temp = () => { const p = mkdtempSync(join(tmpdir(), 'decision-snapshot-')); roots.push(p); return p; };
afterEach(() => { for (const p of roots.splice(0)) rmSync(p, { recursive: true, force: true }); vi.restoreAllMocks(); });

describe('launch-evidence', () => {
  it('confirms fix, inline healing and resume; merged mechanical actions never launch', () => {
    const f = fixture();
    f.decisionPhases.fix.dispatched = [launch(1), launch(2, { agentId: undefined, resumed: true })];
    f.ciHeal.dispatched = [launch(3)];
    f.dispatched = [launch(4, { kind: 'rebase', ok: false })];
    expect(build(f).record.prs.map(p => [p.pr, p.dispatched])).toEqual([[1, true], [2, true], [3, true]]);
  });
  it.each([
    { agentId: undefined }, { agentId: 'session-1' }, { claim: { ok: false } }, { held: true },
    { launched: 'unverified' }, { kind: 'ci-heal-salvage' }, { ok: false }, { error: 'failed' },
    { refused: true }, { failed: true }, { status: 'held' }, { outcome: 'error' },
    { agentId: 'refused:busy' }, { agentId: '', resumed: true, sessionId: 'refused:busy' },
  ])('rejects unconfirmed or failed launch %j', extra => {
    const f = fixture(); f.decisionPhases.fix.dispatched = [launch(1, extra)];
    expect(build(f).record.prs[0].dispatched).toBe(false);
  });
  it('ranked-but-refused is observed once, never admitted, and keeps queued null', () => {
    const f = ranked(1); f.refusals = [refuse(1)];
    const { record, counts } = build(f);
    expect(record.complete).toBe(true);
    expect(record.prs[0]).toMatchObject({ queued: null, dispatched: false, refusals: [{ layer: 'dispatch' }] });
    expect(counts.observedRanks).toMatchObject({ raw: 1, deduplicated: 1 });
    expect(counts.admittedQueues).toEqual({ raw: 0, deduplicated: 0, retained: 0 });
  });
  it('keeps conflicting refusal and ask evidence beside a confirmed launch', () => {
    const f = ranked(1); f.decisionPhases.fix.dispatched = [launch(1)]; f.refusals = [refuse(1)]; f.notes = [note(1)];
    expect(build(f).record.prs[0]).toMatchObject({ dispatched: true, refusals: [{ layer: 'dispatch', kind: 'held', why: 'unknown claim' }], operatorAsks: [{ kind: 'ruling-dispute' }] });
  });
  it('requires affirmative pending admission and rejects conflicting rank/score evidence', () => {
    const f = ranked(1); f.repos[0].result.pendingFixQueue = [rank(1)];
    expect(build(f).record.prs[0].queued).toEqual({ rank: 1, score: 3 });
    f.repos[0].result.scopeRanks.push(rank(1, { score: 4 }));
    expect(build(f).record).toMatchObject({ complete: false, prs: [{ queued: null }] });
  });
  it('joins same-tick raw, deduplicated and retained counts across the full untruncated union', () => {
    const f = ranked(1); f.repos[0].result.scopeRanks.push(rank(1));
    f.repos[0].result.pendingFixQueue = [rank(1), rank(1)];
    f.decisionPhases.fix.dispatched = [launch(1), launch(1)]; f.ciHeal.dispatched = [launch(2)];
    f.refusals = [refuse(1), refuse(1)]; f.reconcileRefusals = [refuse(1)]; f.notes = [note(1), note(1)];
    const { record, counts } = build(f);
    expect(record.complete).toBe(true); expect(record.prs.length).toBe(counts.union); expect(counts.union).toBe(2);
    expect(counts.observedRanks).toEqual({ raw: 2, deduplicated: 1 });
    for (const category of ['admittedQueues', 'qualifyingLaunches', 'dispatchRefusals', 'reconcileRefusals', 'operatorAsks']) {
      expect(counts[category].retained).toBe(counts[category].deduplicated);
      expect(counts[category].deduplicated).toBeLessThanOrEqual(counts[category].raw);
    }
  });
  it('a pending-queue entry without any ranked observation is unknown and does not invent a PR', () => {
    const f = fixture(); f.repos[0].result.pendingFixQueue = [rank(1)];
    expect(build(f).record).toMatchObject({ complete: false, prs: [] });
  });
});

describe('ask-classification', () => {
  it('retains a stuck grant escalation despite earlier round-cap suppression', () => {
    for (const action of ['granted', 'already-granted', 'deferred']) {
      const f = fixture();
      f.notes = [note(1, { kind: 'round-cap-exhausted' })];
      const stuck = { repo: 'owner/alpha', prNumber: 1, action: 'stuck', why: 'auto-grant did not free a round — a person must check' };
      f.autoRoundGrants = [{ repo: 'a', prNumber: 1, action }, stuck, { ...stuck }];
      const { record, counts } = build(f);
      expect(record.complete).toBe(true);
      expect(record.prs).toHaveLength(1);
      expect(record.prs[0]).toMatchObject({ repo: 'owner/alpha', pr: 1, dispatched: false, queued: null,
        operatorAsks: [{ kind: 'at-round-limit', text: stuck.why, headline: 'needs your decision: at-round-limit' }] });
      expect(record.prs[0].operatorAsks).toHaveLength(1);
      expect(counts.operatorAsks).toEqual({ raw: 2, deduplicated: 1, retained: 1 });
      stuck.why = 'x'.repeat(501);
      f.autoRoundGrants = [stuck];
      expect(build(f).record.complete).toBe(false);
      expect(build(f).record.prs[0].operatorAsks[0].text).toHaveLength(500);
    }
  });
  it('moot escalation creates neither an ask nor an ask-only PR row; escalation remains actionable', () => {
    const f = fixture(); f.notes = [note(1, { kind: 'ci-heal-escalation-moot' }), note(2, { kind: 'ci-heal-escalated' }),
      note(3, { kind: 'informational' }), note(4, { kind: 'review-label-missing' }), note(5, { kind: 'referral-hold-auto-resolved' })];
    expect(build(f).record.prs.map(p => p.pr)).toEqual([2]);
    expect(build(f).record.prs[0].operatorAsks[0].headline).toBe('needs your decision: ci-heal-escalated');
  });
  it.each(['granted', 'already-granted', 'deferred'])('excludes only matching round caps for %s', action => {
    const f = fixture(['a', 'b']); f.notes = [note(1, { kind: 'round-cap-exhausted' }), note(2, { kind: 'round-cap-exhausted' }), note(1, { repo: 'b' }), note(1)];
    f.autoRoundGrants = [{ repo: 'owner/alpha', prNumber: 1, action }];
    const { record } = build(f);
    expect(record.prs).toHaveLength(3);
    expect(record.prs.find(p => p.repo === 'owner/alpha' && p.pr === 1).operatorAsks.map(a => a.kind)).toEqual(['ruling-dispute']);
  });
});

describe('phase-completeness', () => {
  it('fails closed on main-red-rebase discoveryDeferred PRs and names them without losing observations', () => {
    const f = ranked(1, ['a', 'b']);
    f.decisionPhases.fix.dispatched = [launch(1)];
    f.decisionPhases.mainRedRebase.repos[0].result.discoveryDeferred = [42];
    const { record } = build(f, { uuid: () => '00000000-0000-4000-8000-000000000001' });
    expect(record.complete).toBe(false);
    expect(record.repos).toEqual([
      { repo: 'owner/alpha', ok: false, error: expect.stringContaining('discoveryDeferred') },
      { repo: 'owner/beta', ok: true },
    ]);
    expect(record.repos[0].error).toContain('42');
    expect(record.prs).toMatchObject([{ repo: 'owner/alpha', pr: 1, dispatched: true }]);
  });
  it.each(['discoveryDeferred', 'deferred', 'budgetSkipped', 'skipped'])('marks a repository incomplete and names PRs in %s lists', key => {
    for (const phase of phases) {
      const f = fixture();
      f.decisionPhases[phase].repos[0].result[key] = [42];
      const { record } = build(f, { uuid: () => '00000000-0000-4000-8000-000000000001' });
      expect(record.complete, phase).toBe(false);
      expect(record.repos[0], phase).toMatchObject({ ok: false, error: expect.stringContaining(key) });
      expect(record.repos[0].error, phase).toContain('42');
    }
  });
  it.each(['discoveryDeferred', 'deferred', 'budgetSkipped', 'skipped'])('fails closed on malformed %s fields', key => {
    for (const value of [undefined, null, true, 42, '42', {}, { length: 0 }]) {
      const f = fixture();
      f.decisionPhases.mainRedRebase.repos[0].result[key] = value;
      const { record } = build(f, { uuid: () => '00000000-0000-4000-8000-000000000001' });
      expect(record.complete, `${key}=${JSON.stringify(value)}`).toBe(false);
      expect(record.repos[0]).toMatchObject({ ok: false, error: expect.stringContaining(key) });
    }
  });
  it.each(['discoveryDeferred', 'deferred', 'budgetSkipped', 'skipped'])('accepts explicitly empty %s lists', key => {
    const f = fixture();
    f.decisionPhases.mainRedRebase.repos[0].result[key] = [];
    expect(build(f, { uuid: () => '00000000-0000-4000-8000-000000000001' }).record)
      .toMatchObject({ complete: true, repos: [{ repo: 'owner/alpha', ok: true }] });
  });
  it('fails closed on deferred discovery in fix and CI-heal without losing observations', () => {
    for (const phase of ['fix', 'ciHeal']) {
      for (const readDeferred of ['PR discovery unavailable', '', null, false]) {
        const f = ranked(1);
        f.decisionPhases[phase].repos[0].result.readDeferred = readDeferred;
        const { record } = build(f);
        expect(record).toMatchObject({ complete: false, repos: [{ repo: 'owner/alpha', ok: false }], prs: [{ pr: 1 }] });
        expect(record.repos[0].error).toContain('discovery');
      }
    }
  });
  it('fails closed on failed deferred or unreadable nested mechanical actions in every non-fix phase', () => {
    for (const phase of phases.filter(p => p !== 'fix')) {
      const f = ranked(1);
      f.decisionPhases[phase].repos[0].result.applied = [{ prNumber: 2, action: 'cancel-rerun', ok: true }];
      expect(build(f).record).toMatchObject({ complete: true, repos: [{ ok: true }], prs: [{ pr: 1, dispatched: false }] });
      for (const applied of [
        [{ prNumber: 2, action: 'cancel-failed', ok: false, error: 'cancel denied' }],
        [{ prNumber: 2, action: 'deferred', ok: false, deferred: true }],
        [{ prNumber: 2, ok: true, deferred: true }], [{ prNumber: 2 }], [null], null, {},
      ]) {
        f.decisionPhases[phase].repos[0].result.applied = applied;
        const { record } = build(f);
        expect(record).toMatchObject({ complete: false, repos: [{ ok: false }], prs: [{ pr: 1, dispatched: false }] });
        expect(record.prs).toHaveLength(1);
        expect(record.repos[0].error).toContain('applied');
      }
    }
  });
  it('successful empty work is complete with healthy participating repositories', () => {
    expect(build().record).toMatchObject({ complete: true, repos: [{ repo: 'owner/alpha', ok: true }], prs: [] });
  });
  it.each(phases)('failed or omitted %s invalidates an otherwise successful launch', phase => {
    const f = fixture(); f.decisionPhases.fix.dispatched = [launch(1)];
    f.decisionPhases[phase].repos[0] = { repo: 'a', error: 'phase failed' };
    expect(build(f).record).toMatchObject({ complete: false, repos: [{ ok: false }] });
    delete f.decisionPhases[phase];
    expect(build(f).record).toMatchObject({ complete: false, repos: [{ ok: false }] });
  });
  it.each([
    ['inlineDisabled', true], ['skipped', 'busy'], ['authPaused', true], ['yieldedForAdoption', true],
    ['deferred', [2]], ['deadlineSkipped', true], ['budgetSkipped', ['a']], ['independentlyRunning', true],
  ])('holds on %s even without a cursor', (key, value) => {
    const f = fixture(); f.ciHeal[key] = value;
    expect(build(f).record.complete).toBe(false);
  });
  it.each(phases)('propagates deferred/deadline/adoption evidence inside %s repo results', phase => {
    for (const evidence of [{ deferred: [1] }, { deadlineSkipped: true }, { yieldedForAdoption: true }, { discoveryIncomplete: true }]) {
      const f = fixture(); Object.assign(f.decisionPhases[phase].repos[0].result, evidence);
      expect(build(f).record.complete).toBe(false);
    }
  });
  it('retains observations on discovery failure, unverified empty work, repo-tagged and unidentified errors', () => {
    const f = ranked(1); f.decisionDiscovery = { required: true, repos: [{ repo: 'a', ok: false, error: 'discovery unreadable' }] };
    expect(build(f).record).toMatchObject({ complete: false, repos: [{ ok: false }], prs: [{ pr: 1 }] });
    f.decisionDiscovery.repos = []; expect(build(f).record.complete).toBe(false);
    f.refusals = [refuse(null, { kind: 'tick-failed' })]; expect(build(f).record.repos[0].ok).toBe(false);
    f.refusals = [refuse(null, { kind: 'tick-failed', repo: undefined })];
    expect(build(f).record).toMatchObject({ complete: false, repos: [{ repo: 'owner/alpha' }] });
  });
  it('budget hits, global adoption yield and auth pause invalidate completeness', () => {
    for (const extra of [{ budgets: { fix: { hit: true, skipped: [] } } }, { yieldedForAdoption: true }, { authPaused: true }]) {
      expect(build(Object.assign(fixture(), extra)).record.complete).toBe(false);
    }
  });
  it('phase-level errors, malformed omission flags and missing inline indicators fail closed', () => {
    for (const extra of [{ error: 'phase unreadable' }, { ok: false }, { deadlineSkipped: 'false' }, { inlineDisabled: null }, { skipped: 0 }, { error: '' }]) {
      const f = fixture(); Object.assign(f.ciHeal, extra);
      expect(build(f).record.complete).toBe(false);
    }
  });
  it('repo-tagged phase failures and tick-failed refusals with a PR still invalidate repository health', () => {
    const f = fixture(); Object.assign(f.ciHeal, { repo: 'a', error: 'unreadable phase' });
    expect(build(f).record).toMatchObject({ complete: false, repos: [{ ok: false }] });
    delete f.ciHeal.error;
    f.refusals = [refuse(1, { kind: 'tick-failed' })];
    expect(build(f).record).toMatchObject({ complete: false, repos: [{ ok: false }], prs: [{ pr: 1 }] });
  });
});

describe('identity-and-merge', () => {
  it('keeps equal PR numbers in different repos distinct, merges aliases and sorts distinct evidence', () => {
    const f = fixture(['a', 'b']); f.refusals = [refuse(1), refuse(1, { repo: 'OWNER/ALPHA', kind: 'a' }), refuse(1), refuse(1, { repo: 'b' })];
    const { record, counts } = build(f);
    expect(record.prs).toHaveLength(2); expect(record.prs[0].refusals.map(r => r.kind)).toEqual(['a', 'held']);
    expect(counts.dispatchRefusals).toEqual({ raw: 4, deduplicated: 3, retained: 3 });
    expect(counts.union).toBe(2);
  });
  it.each([{ repo: 'unknown' }, { repo: 'bad/slug/extra' }, { prNumber: 0 }, { prNumber: '1' }, { prNumber: -1 }, { prNumber: 1.5 }])('invalid identity fails closed: %j', extra => {
    const f = fixture(); f.refusals = [refuse(1, extra)]; expect(build(f).record.complete).toBe(false);
  });
  it('a ranked row contradicting its containing repository fails closed', () => {
    const f = ranked(1, ['a', 'b']); f.repos[0].result.scopeRanks[0].repo = 'b';
    expect(build(f).record).toMatchObject({ complete: false, prs: [] });
  });
  it('compares canonical identities for contained ranks and pending admissions', () => {
    const f = ranked(1); f.repos[0].result.scopeRanks[0].repo = 'OWNER/ALPHA';
    f.repos[0].result.pendingFixQueue = [rank(1, { repo: 'owner/alpha' })];
    expect(build(f).record).toMatchObject({ complete: true, prs: [{ repo: 'owner/alpha', pr: 1, queued: { rank: 1, score: 3 } }] });
  });
  it('a pending admission contradicting its containing repository cannot enter another PR row', () => {
    const f = ranked(1, ['b', 'a']); f.repos[1].result.scopeRanks = [rank(1)];
    f.repos[1].result.pendingFixQueue = [rank(1, { repo: 'b' })];
    expect(build(f).record).toMatchObject({ complete: false, prs: [{ queued: null }, { queued: null }] });
  });
  it('validates wire types and integer milliseconds, and UUIDs differ across process lifetimes', () => {
    const one = build().record, two = build().record;
    expect(one.tickId).toMatch(/^[0-9a-f-]{36}$/); expect(one.tickId).not.toBe(two.tickId);
    expect(one).toMatchObject({ version: 1, completedAt: 1234567890000, staleAfterMs: 320, complete: true });
    for (const passMs of [undefined, null, -1, Infinity, NaN, '20', 1.5, Number.MAX_SAFE_INTEGER, Symbol('invalid')]) {
      expect(build({ ...fixture(), passMs }).record).toMatchObject({ complete: false, staleAfterMs: 0 });
    }
    for (const intervalMs of [-1, Infinity, '100', 1.5]) expect(build(fixture(), { intervalMs }).record.complete).toBe(false);
    expect(build(fixture(), { now: () => NaN }).record).toMatchObject({ complete: false, completedAt: 0 });
  });
});

describe('bounds-and-encoding', () => {
  it.each([500, 501])('bounds %i ranked PRs deterministically', n => {
    const f = ranked(n), out = build(f); expect(out.record.prs).toHaveLength(Math.min(n, 500));
    expect(out.record.complete).toBe(n === 500); expect(out.counts.union).toBe(n);
    f.repos[0].result.scopeRanks.reverse(); expect(build(f).record.prs).toEqual(out.record.prs);
  });
  it.each([100, 101])('bounds %i repositories', n => {
    const repoSlugs = Object.fromEntries(Array.from({ length: n }, (_, i) => [`r${i}`, `owner/r${i}`]));
    const out = build(fixture(Object.keys(repoSlugs)), { repoSlugs });
    expect(out.record.repos).toHaveLength(Math.min(n, 100)); expect(out.record.complete).toBe(n === 100);
  });
  it.each([500, 501])('bounds the repository slug at %i code points without inventing a clipped identity', n => {
    const slug = `o/${'a'.repeat(n - 2)}`;
    const { record } = build(fixture(), { repoSlugs: { a: slug } });
    expect(record.complete).toBe(n === 500);
    expect(record.repos).toEqual(n === 500 ? [{ repo: slug, ok: true }] : []);
  });
  it.each([32, 33])('bounds %i asks and refusals after deduplication', n => {
    const f = fixture(); f.refusals = Array.from({ length: n }, (_, i) => refuse(1, { why: `why ${i}` }));
    f.notes = Array.from({ length: n }, (_, i) => note(1, { text: `ask ${i}` }));
    const { record } = build(f); expect(record.prs[0].refusals).toHaveLength(Math.min(n, 32));
    expect(record.prs[0].operatorAsks).toHaveLength(Math.min(n, 32)); expect(record.complete).toBe(n === 32);
  });
  it.each([500, 501])('bounds %i Unicode code points for kinds, text, why, headline and repository error', n => {
    const f = fixture(), value = '😀'.repeat(n);
    f.refusals = [refuse(1, { kind: value, why: value })]; f.notes = [note(1, { kind: value, text: value })];
    const { record } = build(f, { headline: () => value });
    for (const text of [record.prs[0].refusals[0].kind, record.prs[0].refusals[0].why, record.prs[0].operatorAsks[0].kind, record.prs[0].operatorAsks[0].text, record.prs[0].operatorAsks[0].headline]) expect([...text]).toHaveLength(Math.min(n, 500));
    expect(record.complete).toBe(n === 500);
    f.decisionPhases.notes.repos[0].error = value;
    expect([...build(f).record.repos[0].error]).toHaveLength(Math.min(n, 500));
  });
  it('counts distinct evidence before truncating colliding strings', () => {
    const f = fixture(); f.notes = ['a', 'b'].map(suffix => note(1, { text: 'x'.repeat(500) + suffix }));
    const out = build(f);
    expect(out.counts.operatorAsks).toEqual({ raw: 2, deduplicated: 2, retained: 1 });
    expect(out.record.complete).toBe(false);
  });
  it('caps actual pretty UTF-8 bytes including newline, dropping PRs before repositories', () => {
    const f = ranked(500);
    f.notes = Array.from({ length: 500 }, (_, i) => note(i + 1, { text: '😀'.repeat(500) }));
    f.refusals = Array.from({ length: 500 }, (_, i) => refuse(i + 1, { why: '😀'.repeat(500) }));
    const { record, counts } = build(f);
    expect(Buffer.byteLength(`${JSON.stringify(record, null, 2)}\n`, 'utf8')).toBeLessThanOrEqual(1024 * 1024);
    expect(record.complete).toBe(false); expect(record.prs.length).toBeLessThan(500);
    expect(record.repos).toHaveLength(1); expect(record.prs.length).toBeGreaterThan(0);
    expect(counts.operatorAsks.retained).toBe(record.prs.length);
  });
});

// Run the real phase composition with every external effect/settings source replaced.
// Unexpected filesystem reads and child processes are observable failures, never live fallbacks.
function tickFixture(extra = {}) {
  vi.spyOn(borrow, 'resolveFixExecutorSetting').mockReturnValue({ value: 'claude', source: 'fixture' });
  vi.spyOn(chain, 'resolveRepairExecutorChains').mockReturnValue({ fix: {}, 'ci-heal': {} });
  vi.spyOn(routing, 'resolveAiRouting').mockReturnValue({ value: {} });
  vi.spyOn(routing, 'aiRoutingInputs').mockReturnValue({});
  vi.spyOn(review, 'resolveReviewSettings').mockReturnValue({ rulingResolvesStandDown: false });
  vi.spyOn(review, 'resolveReviewSettingSource').mockReturnValue('fixture');
  vi.spyOn(safety, 'resolveFixSafety').mockReturnValue({ value: { alertAtRoundCap: false }, sources: { alertAtRoundCap: 'fixture' } });
  vi.spyOn(verdict, 'resolveCiHealVerdictSettings').mockReturnValue({ voidNeedsHumanWhenCiGreen: false });
  vi.spyOn(recovery, 'resolveApplyBudgetMs').mockReturnValue(1000);
  const quiet = () => ({ dispatched: [], refusals: [], applied: [], notes: [], rows: [] });
  const passBudgets = resolveFixPassBudgets({ env: {}, file: {} });
  const unexpectedReads = [], unexpectedCommands = [];
  vi.spyOn(fs, 'readFileSync').mockImplementation(path => { unexpectedReads.push(String(path)); throw new Error('unexpected host read'); });
  vi.spyOn(children, 'execFileSync').mockImplementation(command => { unexpectedCommands.push(command); throw new Error('unexpected host command'); });
  const input = {
    repos: ['a'], allowStandDownAutoProceed: false, authGateOverride: () => ({ paused: false, reason: null }),
    fixSettings: { skipEmptySteps: false }, reuseReconcilePlan: false, now: () => 1000,
    passBudgets, budgetRotation: {}, prCursors: {}, orphanSettled: new Map(), orphanGuardTick: null, listBouncedPrs: () => [],
    fixTick: quiet, ciHealTick: quiet, hungCiTick: quiet, mainRedRebaseTick: quiet, missingRunTick: quiet,
    promoteDraftTick: quiet, notesTick: quiet, supersedeTick: quiet, awaitVerifyTick: quiet, stuckFixerTick: quiet,
    ...extra,
  };
  return { input, unexpectedReads, unexpectedCommands };
}

describe('phase-completeness through real tick and real daemon loop', () => {
  it.each([
    {}, { ciHealInline: false }, { ciHealLock: true, withCiHealLock: async () => ({ skipped: 'busy' }) },
    { fixSettings: { skipEmptySteps: true }, readPrs: () => { throw new Error('discovery denied'); } },
    { fixSettings: { skipEmptySteps: true }, readPrs: () => [] },
    { fixTick: () => ({ dispatched: [], refusals: [], deferred: [1] }) },
    { fixTick: () => ({ dispatched: [], refusals: [], deadlineSkipped: true }) },
    { promoteDraftTick: () => { throw new Error('promote failed'); } },
    { adoptYieldProbe: () => true }, { authGateOverride: () => ({ paused: true, reason: 'auth unavailable' }) },
  ])('propagates omissions from actual tick composition: %j', async extra => {
    const path = join(temp(), 'decisions.json'), e = effects(path), t = tickFixture(extra);
    await runDaemonLoop({ ...e, tickOnce: () => runTickAllRepos(t.input), maxTicks: 1 });
    const record = JSON.parse(readFixture(path, 'utf8'));
    expect(record.complete).toBe(Object.keys(extra).length === 0);
    expect(t.unexpectedReads).toEqual([]); expect(t.unexpectedCommands).toEqual([]);
    if (extra.ciHealInline === false) expect((await runTickAllRepos(t.input)).ciHeal.inlineDisabled).toBe(true);
  });
});

function effects(path, extra = {}) {
  const lines = [];
  const e = buildCliDaemonEffects({ owner: 'fixture-owner', intervalMs: 100, log: { error: line => lines.push(line) },
    handoffDir: temp(), decisionSnapshot: { path, ...options(), ...extra } });
  return { ...e, lines, sleep: async () => {}, heartbeat: () => true };
}

describe('persistence-and-cwd / skip-and-error-no-write', () => {
  it('resolves default to injected daemon checkout from a different cwd', () => {
    const root = temp(), cwd = temp();
    expect(resolveDecisionSnapshotPath({ repoRoot: root, cwd })).toBe(resolve(root, '.conveyor/fix-dispatch-decisions.json'));
    // This also runs under the mandated temporary cwd: computing a module-relative path reads no checkout data.
    expect(resolveDecisionSnapshotPath()).toBe(resolve(fileURLToPath(import.meta.url), '..', '..', '..', '..', '.conveyor/fix-dispatch-decisions.json'));
  });
  it('reproduces 501-observation truncation through the real effects factory with injected observations', () => {
    const path = join(temp(), 'decisions.json'), lines = [];
    const e = buildCliDaemonEffects({ owner: 'fixture-owner', handoffDir: temp(), intervalMs: 100,
      log: { error: line => lines.push(line) }, tickObservations: () => ranked(501),
      decisionSnapshot: { path, ...options() } });
    e.onTick(fixture());
    const record = JSON.parse(readFileSync(path, 'utf8'));
    expect(record.complete).toBe(false); expect(record.prs).toHaveLength(500);
    const completion = lines.find(l => l.includes(`completed tickId=${record.tickId}`));
    expect(completion).toContain('"observedRanks":{"raw":501,"deduplicated":501}');
    expect(completion).toContain('"retainedPrs":500'); expect(completion).toContain('"union":501');
  });
  it('writes synchronously after existing logs, creates parents, atomically replaces and logs the same tick counts', () => {
    const path = join(temp(), 'missing', 'decisions.json');
    const e = effects(path, { write: (p, r) => {
      expect(e.lines.at(-1)).toContain('tagged review-status:fixing at dispatch');
      writeJsonAtomic(p, r);
    } });
    const f = ranked(1); f.reconcileRefusals = [refuse(1)];
    const statusTags = [{ repo: 'a', pr: 1, changed: true, label: 'review-status:fixing' }];
    f.statusTags = statusTags; e.onTick(f);
    const first = JSON.parse(readFileSync(path, 'utf8')); expect(first.version).toBe(1);
    const overflow = ranked(501); overflow.statusTags = statusTags;
    e.onTick(overflow); const second = JSON.parse(readFileSync(path, 'utf8'));
    expect(second.tickId).not.toBe(first.tickId); expect(second.prs).toHaveLength(500); expect(second.complete).toBe(false);
    const line = e.lines.find(line => line.includes('decision-snapshot completed') && line.includes(second.tickId));
    expect(line).toContain('"observedRanks":{"raw":501,"deduplicated":501}');
    expect(line).toContain('"admittedQueues":{"raw":0,"deduplicated":0,"retained":0}'); expect(line).toContain('"union":501');
    expect(readdirSync(join(path, '..'))).toEqual(['decisions.json']);
    const restarted = effects(path); restarted.onTick(fixture());
    expect(JSON.parse(readFileSync(path, 'utf8')).tickId).not.toBe(second.tickId);
  });
  it('rename failure cleans temporary files, preserves the last record and logs one diagnostic per tick without rejecting the loop', async () => {
    const root = temp(), path = join(root, 'decisions.json'); writeFileSync(path, 'previous');
    const e = effects(path, { write: (p, r) => writeJsonAtomic(p, r, { renameSyncFn: () => { throw new Error('rename denied'); } }) });
    const out = await runDaemonLoop({ ...e, tickOnce: () => fixture(), maxTicks: 2 });
    expect(out.ticks).toBe(2); expect(e.lines.filter(l => l.includes('decision-snapshot write failed'))).toHaveLength(2);
    expect(readFileSync(path, 'utf8')).toBe('previous'); expect(readdirSync(root)).toEqual(['decisions.json']);
  });
  it.each(['mkdir', 'build'])('contains synchronous %s failure inside onTick', which => {
    const path = join(temp(), 'decisions.json');
    const e = effects(path, which === 'mkdir' ? { mkdir: () => { throw new Error('mkdir denied'); } } : { now: () => { throw new Error('clock failed'); } });
    expect(() => e.onTick(fixture())).not.toThrow();
    expect(e.lines.filter(l => l.includes('decision-snapshot write failed'))).toHaveLength(1);
  });
  it('skipped ticks and onTickError preserve positive-write control, including through real loop', async () => {
    const path = join(temp(), 'decisions.json'), e = effects(path); e.onTick(fixture());
    const first = readFileSync(path, 'utf8'); e.onTick({ skipped: true, reason: 'writer-active' });
    await runDaemonLoop({ ...e, tickOnce: () => { throw new Error('tick unavailable'); }, maxTicks: 1 });
    expect(readFileSync(path, 'utf8')).toBe(first);
  });
  it('default VITEST path never invokes IO, paired with an explicit positive-write control', () => {
    const write = vi.fn(), mkdir = vi.fn(); const root = temp();
    const e = effects(undefined, { write, mkdir, repoRoot: root }); e.onTick(fixture());
    expect(write).not.toHaveBeenCalled(); expect(mkdir).not.toHaveBeenCalled();
    const control = effects(join(root, 'control.json')); control.onTick(fixture());
    expect(JSON.parse(readFileSync(join(root, 'control.json'), 'utf8')).complete).toBe(true);
  });
});
