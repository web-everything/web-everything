import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as subject from '../reconcile-fix-dispatch.mjs';
import { PUSH_HOLD_LABELS } from '../../lib/review-hold-model.mjs';
import { FIX_HOLD_LABEL } from '../fix-loop-ledger.mjs';

const ports = vi.hoisted(() => ({ policy: null, stackPlan: null, restackPr: null, external: [], ioActive: false, root: null }));
vi.mock('node:fs', async importOriginal => {
  const actual = await importOriginal();
  const guarded = { ...actual };
  for (const name of ['readFileSync', 'readdirSync', 'statSync', 'lstatSync', 'existsSync', 'openSync', 'writeFileSync', 'mkdirSync']) {
    guarded[name] = (path, ...args) => {
      if (ports.ioActive && !(String(path) === ports.root || String(path).startsWith(`${ports.root}/`))) {
        ports.external.push([name, String(path)]); throw new Error('unexpected filesystem evidence outside fixture');
      }
      return actual[name](path, ...args);
    };
  }
  return guarded;
});
vi.mock('node:child_process', async importOriginal => {
  const actual = await importOriginal();
  const refuse = (...args) => { ports.external.push(args); throw new Error('unexpected external process'); };
  return { ...actual, execFileSync: refuse, execSync: refuse, spawnSync: refuse, spawn: refuse, execFile: refuse, exec: refuse };
});
vi.mock('../../lib/settings-files.mjs', async importOriginal => ({
  ...await importOriginal(), readSettings: () => ({}), readDeclaredSettings: () => ({ settings: {} }),
}));
vi.mock('../../lib/policy-cascade.mjs', async importOriginal => {
  const actual = await importOriginal();
  return { ...actual, readPlatformPreferences: () => ({}), readOperatorPolicy: () => ({}),
    cascadePolicy: (_key, tool, { standard, envValues, valid }) => ({
      ...actual.resolveCascade({ standard, tool, envValues, valid, platform: {}, operatorOverride: {} }), layered: tool ?? {},
    }),
  };
});
vi.mock('../../lib/overlay-conflict-wake.mjs', () => ({ readOverlayConflictWakes: () => new Map() }));
vi.mock('../fix-scope-policy.mjs', async importOriginal => ({
  ...await importOriginal(), resolveFixScopePolicy: () => ports.policy,
  resolveOperatorPriorityPrs: () => ({ prs: new Set() }),
}));
vi.mock('../net-scope.mjs', async importOriginal => ({
  ...await importOriginal(), resolveNetScopeSettings: () => ({ rebaseExempt: false }),
}));
vi.mock('../pr-stack.mjs', async importOriginal => {
  const actual = await importOriginal();
  return { ...actual, applyStackOrder: (...args) => {
    const result = actual.applyStackOrder(...args);
    if (ports.restackPr != null) result.planned.find(e => e.pr === ports.restackPr).restack = { idle: true };
    ports.stackPlan = result.planned;
    return result;
  } };
});

const NOW = Date.parse('2026-11-30T17:00:00Z');
const basePolicy = () => ({ value: { holdMode: 'active-session', overlapGranularity: 'region', regionMarginLines: 20,
  waitForLandingHolder: { enabled: true, holderStates: ['review:accepted', 'in-merge-queue'] },
  priorityBypass: false, stalledAfterMinutes: 60, fastTrackLabels: [] }, sources: {} });
const row = (pr, scope = ['we:a.mjs']) => ({ pr, scope, waitingSince: new Date(NOW - (1000 - pr) * 1000).toISOString() });
const rows = () => [row(526), row(688)];
const clean = () => ({ overlap: true, why: 'changed regions intersect within margin' });
const nonLanding = () => ({ labels: ['review:changes'], baseRefName: 'main' });
const options = extra => ({ now: NOW, maxWaitMinutes: null, rebaseExempt: null, policy: basePolicy(),
  regionOverlap: clean, holderState: nonLanding, pushHeldPrs: new Set([526]), ...extra });
const filter = (extra = {}, planned = rows(), builds = [], fixes = []) =>
  subject.filterFixesByInFlightScope(planned, builds, fixes, options(extra));
const decision = result => result.scopeDecisions.find(d => d.pr === 688 && d.holder === 526);
const unchanged = result => {
  expect(result.planned.map(e => e.pr)).not.toContain(688);
  expect(result.refusals.find(r => r.pr === 688)).toMatchObject({ kind: 'scope-overlap', why: expect.stringMatching(/serializing, retrying next pass$/) });
  expect(decision(result)).toMatchObject({ decision: 'blocked', why: expect.stringMatching(/^overlapping fix already accepted this pass/) });
  expect(result.heldPeersBypassed ?? []).toEqual([]);
};

let root;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'push-held-peer-'));
  vi.spyOn(process, 'cwd').mockReturnValue(root);
  vi.spyOn(Date, 'now').mockReturnValue(NOW);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  ports.root = root; ports.ioActive = false;
  ports.policy = basePolicy(); ports.stackPlan = null; ports.restackPr = null; ports.external = [];
});
afterEach(() => {
  expect(ports.external).toEqual([]);
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

describe('push-held same-pass peer admission', () => {
  it('a push-held peer with clean regions and a non-landing holder does not block its waiter', () => {
    const result = filter();
    expect(result.planned.map(e => e.pr)).toEqual([526, 688]);
    expect(result.heldPeersBypassed).toEqual([526]);
    expect(result.scopeDecisions).toEqual([expect.objectContaining({ pr: 688, holder: 526, decision: 'admitted', rule: 'overlapGranularity',
      why: 'peer #526 held from launch this pass (push hold); regions readable, trial merge clean, holder not near landing — admitted' })]);
  });

  it('the runner removes a passed peer and refuses it once', () => {
    const planned = rows();
    const refusal = { pr: 526, kind: 'push-hold', why: 'held' };
    const held = new Map([[526, refusal]]);
    expect(subject.applyHeldPeerBypass).toBeTypeOf('function');
    const result = subject.applyHeldPeerBypass(planned, [526, 526], held);
    expect(result.planned).toEqual([planned[1]]);
    expect(result.refusals).toEqual([refusal]);
    expect(result.refusals[0]).toBe(refusal);
    const idle = subject.applyHeldPeerBypass(planned, [], held);
    expect(idle.planned).toBe(planned);
    expect(idle.refusals).toEqual([]);
    expect(planned).toEqual(rows());
  });

  it('refuses a bypass with missing pre-read refusal evidence', () => {
    expect(() => subject.applyHeldPeerBypass(rows(), [526], new Map())).toThrow('missing refusal; refusing dispatch pass');
  });

  it.each([
    ['file policy', 'policy', { overlapGranularity: 'file' }, {}],
    ['wait disabled', 'policy', { waitForLandingHolder: { enabled: false } }, {}],
    ['pr lifetime', 'policy', { holdMode: 'pr-lifetime' }, {}],
    ['failed region', 'region unreadable', {}, { regionOverlap: () => ({ overlap: true, failedClosed: true }) }],
    ['throwing region', 'region unreadable', {}, { regionOverlap: () => { throw new Error('region'); } }],
    ['null region', 'region unreadable', {}, { regionOverlap: null }],
    ['null result', 'region unreadable', {}, { regionOverlap: () => null }],
    ['directory', 'region unreadable', {}, {}, ['we:dir/']],
    ['no holder reader', 'holder state unreadable', {}, { holderState: null }],
    ['null holder', 'holder state unreadable', {}, { holderState: () => null }],
    ['throwing holder', 'holder state unreadable', {}, { holderState: () => { throw new Error('holder'); } }],
    ['landing holder state', 'holder landing', {}, { holderState: () => ({ labels: ['review:accepted'], baseRefName: 'main' }) }],
    ['landing holder membership', 'holder landing', {}, { landingHolders: [{ pr: 526, scope: ['we:a.mjs'] }] }],
  ])('kept suffix names the failed condition: %s', (_name, suffix, policy, extra, scope) => {
    const result = filter({ policy: { ...basePolicy(), value: { ...basePolicy().value, ...policy } }, ...extra },
      scope ? [row(526, scope), row(688, scope)] : rows());
    unchanged(result);
    expect(decision(result).why.endsWith(`; push-held peer kept: ${suffix}`)).toBe(true);
  });

  it('the default empty pushHeldPrs preserves the existing block without a suffix', () => {
    const opts = options(); delete opts.pushHeldPrs;
    const result = subject.filterFixesByInFlightScope(rows(), [], [], opts);
    unchanged(result);
    expect(decision(result).why).not.toContain('push-held');
  });
  it('conflict plus landing retains the existing waitForLandingHolder block', () => {
    const result = filter({ regionOverlap: () => ({ overlap: true, conflict: true }),
      holderState: () => ({ labels: ['review:accepted'] }) });
    unchanged(result);
    expect(decision(result).rule).toBe('waitForLandingHolder');
    expect(decision(result).why.endsWith('; push-held peer kept: conflict')).toBe(true);
    expect(result.landingHolds).toMatchObject([{ pr: 688, holder: 526 }]);
  });
  it('conflict plus a non-landing holder uses the existing admission and keeps the peer', () => {
    const result = filter({ regionOverlap: () => ({ overlap: true, conflict: true }) });
    expect(result.planned.map(e => e.pr)).toEqual([526, 688]);
    expect(decision(result)).toMatchObject({ decision: 'admitted', rule: 'waitForLandingHolder', why: expect.stringContaining('holder not near landing') });
    expect(result.heldPeersBypassed ?? []).toEqual([]);
  });
  it('a holderState throw in the existing conflict branch still aborts the filter', () => {
    expect(() => filter({ regionOverlap: () => ({ overlap: true, conflict: true }),
      holderState: () => { throw new Error('holder snapshot failed'); } })).toThrow('holder snapshot failed');
  });
  it('mixed readable intersecting and disjoint regions qualify', () => {
    const result = filter({ regionOverlap: (_e, _c, file) => ({ overlap: file === 'we:a.mjs', why: 'readable clean' }) },
      [row(526, ['we:a.mjs', 'we:b.mjs']), row(688, ['we:a.mjs', 'we:b.mjs'])]);
    expect(result.planned.map(e => e.pr)).toEqual([526, 688]);
    expect(result.heldPeersBypassed).toEqual([526]);
  });
  it('a build claim blocks without a held-peer suffix', () => {
    const result = filter({}, [row(688)], [{ meta: { num: 'build', scope: ['we:a.mjs'] } }]);
    expect(result.planned).toEqual([]);
    expect(result.refusals[0].why).toContain('build #build');
    expect(result.scopeDecisions[0].why).not.toContain('push-held');
    expect(result.heldPeersBypassed ?? []).toEqual([]);
  });
  it('a live fix claim remains a blocker without a held-peer suffix', () => {
    const result = filter({}, [row(688)], [], [{ heartbeatAt: new Date(NOW).toISOString(), meta: { pr: 526, scope: ['we:a.mjs'] } }]);
    expect(result.planned).toEqual([]);
    expect(result.refusals[0].why).toContain('fix PR #526');
    expect(decision(result).why).not.toContain('push-held');
    expect(result.heldPeersBypassed ?? []).toEqual([]);
  });
  it('a planned push-held peer with a live fix claim still blocks its waiter', () => {
    const result = filter({}, rows(), [], [
      { heartbeatAt: new Date(NOW).toISOString(), meta: { pr: 526, scope: ['we:a.mjs'] } },
    ]);
    expect(result.planned.map(e => e.pr)).toEqual([526]);
    expect(result.refusals).toEqual([expect.objectContaining({ pr: 688, kind: 'scope-overlap',
      why: expect.stringContaining('fix PR #526') })]);
    expect(result.scopeDecisions.find(d => d.pr === 688 && d.holder === 526 && d.decision === 'blocked').why)
      .not.toContain('push-held');
    expect(result.heldPeersBypassed).toEqual([]);
  });
  it.each([29, 30])('aging admission remains unchanged with a push-held peer (waited %i minutes)', minutes => {
    const peer = { ...row(526), waitingSince: new Date(NOW - 31 * 60000).toISOString() };
    const waiter = { ...row(688, ['we:a.mjs', 'we:b.mjs']), waitingSince: new Date(NOW - minutes * 60000).toISOString() };
    const claims = [{ heartbeatAt: new Date(NOW).toISOString(), meta: { pr: 900, scope: ['we:b.mjs'] } }];
    const result = filter({ maxWaitMinutes: 30 }, [peer, waiter], [], claims);
    const ordinary = filter({ maxWaitMinutes: 30 }, [waiter], [], claims);
    expect(result.planned.filter(e => e.pr === 688)).toEqual(ordinary.planned);
    expect(result.refusals).toEqual(ordinary.refusals);
    expect(result.agedAdmits).toEqual(ordinary.agedAdmits);
    if (minutes < 30) {
      expect(result.planned.map(e => e.pr)).toEqual([526]);
      expect(result.refusals).toEqual([expect.objectContaining({ pr: 688, kind: 'scope-overlap' })]);
      expect(result.agedAdmits).toBeUndefined();
      expect(result.heldPeersBypassed).toEqual([]);
    } else {
      expect(result.planned.map(e => e.pr)).toEqual([526, 688]);
      expect(result.refusals).toEqual([]);
      expect(result.agedAdmits).toEqual([{ pr: 688, waitedMinutes: 30, maxWaitMinutes: 30, bypassed: ['fix PR #900'] }]);
      expect(result.heldPeersBypassed).toEqual([526]);
    }
    const retained = filter({ maxWaitMinutes: 30, regionOverlap: () => ({ overlap: true, failedClosed: true }) },
      [peer, waiter], [], claims);
    expect(retained.planned.map(e => e.pr)).toEqual([526]);
    expect(retained.refusals).toEqual([expect.objectContaining({ pr: 688, kind: 'scope-overlap' })]);
    expect(retained.agedAdmits).toBeUndefined();
    expect(retained.heldPeersBypassed).toEqual([]);
  });
  it('a waiter blocked by another holder does not remove its candidate peer', () => {
    const result = filter({}, [row(526), row(688, ['we:a.mjs', 'we:b.mjs'])], [],
      [{ heartbeatAt: new Date(NOW).toISOString(), meta: { pr: 900, scope: ['we:b.mjs'] } }]);
    expect(result.planned.map(e => e.pr)).toEqual([526]);
    expect(result.refusals[0].why).toContain('fix PR #900');
    expect(result.heldPeersBypassed ?? []).toEqual([]);
  });
  it('two waiters serialize with each other after passing one held peer', () => {
    const result = filter({}, [...rows(), row(700)]);
    expect(result.planned.map(e => e.pr)).toEqual([526, 688]);
    expect(result.heldPeersBypassed).toEqual([526]);
    expect(result.scopeDecisions.find(d => d.pr === 700 && d.holder === 688)).toMatchObject({ decision: 'blocked', why: 'overlapping fix already accepted this pass' });
  });
});

const held = code => ({ code, reason: 'red-team:pending' });
const inputRow = (prNumber, labels = ['review:changes', 'red-team:pending'], files = ['a.mjs']) => ({
  kind: 'fix', prNumber, headRefName: `fix-branch-${prNumber}`, headRefOid: String(prNumber).padStart(40, '0'), labels, files,
  waitingSince: row(prNumber).waitingSince,
});
function runner({ entries = [inputRow(526), inputRow(688, ['review:changes'])], reader = pr => pr === 526 ? held('hold-label') : null,
  advance = 0, nullReaders = false, regionFiles = ['a.mjs'], mergeConflict = false, ...extra } = {}) {
  let time = NOW;
  const clock = () => time;
  const logs = []; const reads = []; let prereads = [];
  const readPushHold = vi.fn((entry, opts) => {
    reads.push(entry.pr);
    const result = reader(entry.pr, reads.filter(pr => pr === entry.pr).length, entry, opts);
    time += advance;
    return result;
  });
  const dispatch = vi.fn(e => ({ pr: e.pr, lane: e.lane }));
  const resume = vi.fn(() => { throw new Error('unexpected resume'); });
  let result; ports.ioActive = true;
  try { result = subject.runReconcileFixDispatch({ root, repo: 'we', dryRun: false,
    now: clock, clock, stepNow: clock, shouldYield: () => false,
    readPushHold, readPushHoldOptions: { fixture: true },
    stepLog: line => { logs.push(line); if (line.includes('name=push-hold-preread ')) prereads = [...reads]; },
    checkStaleness: () => ({ fresh: true, behind: 0 }), reconcile: () => ({ dispatch: entries, refusals: [] }),
    findItemFn: () => null, loadItems: () => [], fetchItemlessDiffPaths: () => { throw new Error('files already provided'); },
    readPrView: () => { throw new Error('heads already provided'); },
    resolveFallbackScope: () => { throw new Error('unexpected fallback'); },
    listBuildClaims: () => [], listFixClaims: () => [], priorityShadow: null,
    pickFreeLanes: () => [41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56],
    tryResume: resume, tryResumeRound: resume, dispatch,
    prStack: null, prStackSettings: { detect: false, bottomFirst: false, restack: false },
    writeStacks: null, readLaneTips: () => { throw new Error('no restack lane read'); },
    fixSettings: { conflictFixesPerPass: 0, conflictFixExemptPerPass: 0 }, loadLadder: () => [],
    landingBlockedState: { read: () => new Map(), write: () => {} },
    readMainRedPriorityRecord: () => null, postMark: () => {},
    ...(nullReaders ? {} : {
      regionReader: { hunksFor: () => new Map(regionFiles.map(file => [file, [[1, 10]]])), mergeConflicts: () => mergeConflict },
      holderStateReader: { stateFor: nonLanding, landingPrs: () => [] },
    }), ...extra,
  }); } finally { ports.ioActive = false; }
  // The pre-read must never remove a row from the stack/filter input or alter its scope.
  expect(result.scopeRanks.map(e => e.pr).sort((a, b) => a - b)).toEqual(entries.map(e => e.prNumber).sort((a, b) => a - b));
  expect(ports.stackPlan.map(e => e.pr)).toEqual(entries.map(e => e.prNumber));
  expect(ports.stackPlan.map(e => e.overlapScope)).toEqual(entries.map(e => e.files.map(f => `we:${f}`)));
  expect(resume).not.toHaveBeenCalled();
  return { result, dispatch, reads, prereads, logs, readPushHold,
    scopeLogs: console.error.mock.calls.map(args => args.join(' ')) };
}
const peerRefusals = run => run.result.refusals.filter(r => r.pr === 526 && r.kind === 'push-hold');
const passed = run => {
  expect(run.dispatch.mock.calls.map(([e]) => e.pr)).toEqual([688]);
  expect(peerRefusals(run)).toHaveLength(1);
  expect(run.reads).toEqual([526, 688, 688]);
  expect(run.scopeLogs.filter(line => line.includes('PR #688 admitted past #526 — overlapGranularity: peer #526 held from launch this pass'))).toHaveLength(1);
  expect(run.scopeLogs.some(line => line.includes('PR #688 blocked by #526'))).toBe(false);
};

describe('runner push-hold pre-read', () => {
  it.each([...PUSH_HOLD_LABELS, FIX_HOLD_LABEL])('runner: a peer carrying %s is pre-read and passed', label => {
    const run = runner({ entries: [inputRow(526, ['review:changes', label]), inputRow(688, ['review:changes'])] });
    passed(run);
    expect(run.prereads).toEqual([526]);
    expect(run.readPushHold.mock.calls[0][0].repair).toBe(ports.stackPlan[0]);
  });
  it('runner: pre-read carries the planned repair context so an exempt red-team:pending peer remains eligible', () => {
    const entries = [inputRow(526), inputRow(688, ['review:changes'])];
    const gh = vi.fn(args => {
      const entry = entries.find(e => e.prNumber === Number(args[2]));
      return JSON.stringify({ state: 'OPEN', labels: entry.labels.map(name => ({ name })),
        headRefOid: entry.headRefOid, mergeable: 'MERGEABLE', baseRefName: 'main' });
    });
    const holds = [];
    const run = runner({ entries, reader: (_pr, _count, context) => {
      const hold = subject.readLivePushHold(context, { hermetic: false, env: {}, run: gh,
        killFile: join(root, 'fix-dispatch.kill'),
        stat: () => { throw Object.assign(new Error('absent fixture sentinel'), { code: 'ENOENT' }); } });
      holds.push(hold); return hold;
    } });
    expect(run.prereads).toEqual([526]);
    expect(run.readPushHold.mock.calls[0][0].repair).toBe(ports.stackPlan[0]);
    expect(holds).toEqual([null, null, null]);
    expect(gh).toHaveBeenCalledTimes(3);
    expect(run.dispatch.mock.calls.map(([entry]) => entry.pr)).toEqual([526]);
    expect(peerRefusals(run)).toEqual([]);
    expect(run.result.refusals).toEqual([expect.objectContaining({ pr: 688, kind: 'scope-overlap' })]);
    expect(run.scopeLogs.join('\n')).not.toContain('admitted past #526');
  });
  it('runner: a passed peer is refused once and never dispatched; the waiter gets its live read', () => {
    const run = runner(); passed(run);
    expect(run.readPushHold.mock.calls.every(([, opts]) => opts.fixture === true)).toBe(true);
  });
  it('runner: hold clears after pre-read', () => {
    passed(runner({ reader: (pr, count) => pr === 526 && count === 1 ? held('hold-label') : null }));
  });
  it.each([
    ['one shared file unreadable', { regionFiles: ['a.mjs'], entries: [inputRow(526, undefined, ['a.mjs', 'b.mjs']), inputRow(688, ['review:changes'], ['a.mjs', 'b.mjs'])] }],
    ['unknown trial merge', { mergeConflict: null }],
    ["null readers keep today's block", { nullReaders: true }],
  ])('runner: %s', (_name, args) => {
    const run = runner(args);
    expect(run.dispatch).not.toHaveBeenCalled();
    expect(peerRefusals(run)).toHaveLength(1);
    expect(run.reads).toEqual([526, 526]);
    expect(run.scopeLogs.join('\n')).toContain('push-held peer kept: region unreadable');
    expect(run.logs.filter(l => l.includes('name=push-hold-preread '))).toHaveLength(1);
  });
  it.each(['hold-label', 'pr-not-open', null, 'unreadable', 'kill-unreadable', 'fix-dispatch-killed', 'something-new', 'throw'])(
    'runner: each pre-read code: %s', code => {
      const run = runner({ reader: pr => {
        if (pr !== 526 || code == null) return null;
        if (code === 'throw') throw new Error('unreadable');
        return held(code);
      } });
      if (['hold-label', 'pr-not-open'].includes(code)) passed(run);
      else {
        expect(run.dispatch.mock.calls.map(([e]) => e.pr)).toEqual(code == null ? [526] : []);
        expect(run.result.refusals.some(r => r.pr === 688 && r.kind === 'scope-overlap')).toBe(true);
        expect(peerRefusals(run)).toHaveLength(code == null ? 0 : 1);
        expect(run.reads).toEqual(code == null ? [526, 526, 526] : [526, 526]);
      }
    });
  it.each([[10, false, 8], [16, true, 8], [12, true, 6]])('caps pre-reads in planned order (%i rows, alternating %s)', (count, alternating, expected) => {
    const entries = Array.from({ length: count }, (_, i) => inputRow(526 + i,
      alternating && i % 2 ? ['review:changes'] : undefined, [`f${i}.mjs`]));
    const run = runner({ entries, reader: () => held('hold-label') });
    expect(run.prereads).toEqual(entries.filter(e => e.labels.includes('red-team:pending')).slice(0, expected).map(e => e.prNumber));
    expect(run.prereads).toHaveLength(expected);
  });
  it.each([[40000, 2], [60000, 1], [59999, 2]])('stops starting reads at the time budget (%i ms per read)', (advance, count) => {
    const run = runner({ entries: [526, 688, 700].map(pr => inputRow(pr, undefined, [`f${pr}.mjs`])),
      advance, reader: () => held('hold-label') });
    expect(run.prereads).toEqual([526, 688, 700].slice(0, count));
    expect(run.logs.filter(l => l.includes(`budget spent after ${count} reads; ${3 - count} rows kept`))).toHaveLength(1);
  });
  it('does not pre-read restack rows', () => {
    ports.restackPr = 526;
    const run = runner({ entries: [inputRow(526)] });
    expect(run.prereads).toEqual([]);
    expect(run.reads).toEqual([526]);
  });
  it('never reads push holds in a dry run', () => {
    const run = runner({ dryRun: true });
    expect(run.reads).toEqual([]);
    expect(run.dispatch).not.toHaveBeenCalled();
  });
  it('planning pre-reads do not spend the dispatch deadline or defer the first waiter', () => {
    const run = runner({ advance: 30000, deadlineAt: NOW + 1 });
    passed(run);
    expect(run.result.deferred).toEqual([]);
    expect(run.result.handled).toBe(1);
  });
});
