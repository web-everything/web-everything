// @vitest-environment node
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readLivePushHold, runReconcileFixDispatch } from '../reconcile-fix-dispatch.mjs';
import { FIX_HOLD_LABEL } from '../fix-loop-ledger.mjs';
import { createHolderStateReader } from '../fix-scope-policy.mjs';

// Exercise the real policy cascade without consulting checkout or operator settings.
vi.mock('../../lib/settings-files.mjs', async importOriginal => ({
  ...await importOriginal(), readSettings: () => ({}),
  readDeclaredSettings: () => ({ settings: {}, errors: [], tainted: [], duplicates: [] }),
}));
vi.mock('../../lib/policy-cascade.mjs', async importOriginal => {
  const original = await importOriginal();
  return { ...original, readPlatformPreferences: () => ({ prefs: {}, errors: [] }),
    platformPreference: () => undefined,
    cascadePolicy: (policy, tool, options = {}) => original.cascadePolicy(policy, tool,
      { ...options, platform: options.platform ?? {}, operatorOverride: null }),
  };
});

const epoch = Date.parse('2026-11-30T16:00:00Z');
const hold = (code = 'hold-label') => ({ code, reason: 'fixture hold' });
const row = (prNumber, labels, file = 'scripts/shared.mjs', older = false) => ({
  kind: 'fix', prNumber, headRefName: `lane/fixture-${prNumber}`, headRefOid: 'a'.repeat(40),
  labels, file, waitingSince: new Date(epoch - (older ? 60000 : 30000)).toISOString(),
});
const pair = () => [row(526, ['review:changes', 'red-team:pending'], undefined, true),
  row(688, ['review:changes'])];
const groups = count => Array.from({ length: count }, (_, i) => [
  row(526 + i, ['review:changes', 'red-team:pending'], `scripts/shared-${i}.mjs`, true),
  row(688 + i, ['review:changes'], `scripts/shared-${i}.mjs`),
]).flat();

describe('LANDING-HOLDER-PREREAD', () => {
  let root;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'fix-hold-preread-'));
    vi.spyOn(process, 'cwd').mockReturnValue(root);
    vi.useFakeTimers();
    vi.setSystemTime(epoch);
    vi.stubEnv('WE_FIX_SCOPE_OVERLAP_GRANULARITY', 'region');
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  });

  function run({ rows = pair(), reader = ({ pr }) => pr === 526 ? hold() : null, ...options } = {}) {
    const events = [];
    const lines = [];
    const record = line => { lines.push(line); events.push({ line }); };
    vi.spyOn(console, 'error').mockImplementation(record);
    const readPushHold = vi.fn((args, opts) => {
      events.push({ read: args.pr });
      return reader(args, opts);
    });
    const dispatch = vi.fn(entry => ({ pr: entry.pr, sessionId: `fixture-${entry.pr}` }));
    const readPushHoldOptions = { env: {}, killFile: join(root, 'kill') };
    const result = runReconcileFixDispatch({
      root, repo: 'we', dryRun: false, now: epoch, clock: () => epoch, stepNow: () => epoch, stepLog: record,
      reconcile: () => ({ dispatch: rows, refusals: [] }), dispatch, readPushHold, readPushHoldOptions,
      checkStaleness: () => ({ fresh: true, behind: 0 }),
      findItemFn: () => null, loadItems: () => [],
      fetchItemlessDiffPaths: pr => [rows.find(r => r.prNumber === pr).file],
      resolveFallbackScope: () => { throw new Error('unexpected fallback scope read'); },
      readPrView: () => { throw new Error('unexpected PR view read'); },
      readLaneTips: () => new Map(), readMainRedPriorityRecord: () => null,
      listFixClaims: () => [], listBuildClaims: () => [],
      pickFreeLanes: () => rows.map((_, i) => i + 1),
      tryResume: () => ({ resumed: false, resumeAttempt: null }), tryResumeRound: null,
      postMark: () => {}, priorityShadow: null, netScope: null, prStack: null,
      prStackSettings: { detect: false, bottomFirst: false, restack: false },
      fixSettings: { conflictFixesPerPass: 0, conflictFixExemptPerPass: 0 },
      landingBlockedState: { read: () => new Map(), write: () => {} },
      holderStateReader: createHolderStateReader({ repo: 'fixture/project', exec: () => JSON.stringify({
        data: { repository: { pullRequests: {
          pageInfo: { hasNextPage: false },
          nodes: rows.map(r => ({ number: r.prNumber, headRefOid: r.headRefOid, baseRefName: 'main',
            isInMergeQueue: false, labels: { nodes: r.labels.map(name => ({ name })) } })),
        } } },
      }) }),
      ...options,
    });
    const filterIndex = events.findIndex(e => e.line?.includes('fix-step name=scope-filter '));
    const prereads = events.slice(0, filterIndex).filter(e => 'read' in e).map(e => e.read);
    return { result, dispatch, readPushHold, readPushHoldOptions, lines, prereads };
  }

  const refused = (r, pr) => r.result.refusals.filter(x => x.pr === pr && x.kind === 'push-hold');
  const callsFor = (r, pr) => r.readPushHold.mock.calls.filter(([args]) => args.pr === pr);
  function expectReleased(r, code = 'hold-label') {
    expect(r.dispatch.mock.calls.map(([entry]) => entry.pr)).toEqual([688]);
    expect(r.lines.some(line => line.includes('fix-scope PR #688 blocked by #526'))).toBe(false);
    expect(refused(r, 526)).toEqual([{ pr: 526, kind: 'push-hold',
      why: expect.stringContaining(`PR #526 not launched: ${code} (`) }]);
    expect(callsFor(r, 526)).toHaveLength(1);
    expect(r.prereads).toEqual([526]);
  }
  function expectBlocked(r, holder = 526, waiter = 688) {
    expect(r.dispatch.mock.calls.some(([entry]) => entry.pr === waiter)).toBe(false);
    expect(r.result.refusals).toContainEqual(expect.objectContaining({ pr: waiter, kind: 'scope-overlap',
      why: expect.stringContaining(`fix PR #${holder}`) }));
  }
  function realReader(labels, viewOverrides = {}) {
    const fakeGh = vi.fn(args => {
      expect(args.slice(0, 2)).toEqual(['pr', 'view']);
      const pr = Number(args[2]);
      expect([526, 688]).toContain(pr);
      return JSON.stringify({ state: 'OPEN',
        labels: (pr === 526 ? labels : ['review:changes']).map(name => ({ name })),
        ...(pr === 526 ? viewOverrides : {}),
      });
    });
    return (args, opts) => readLivePushHold(args, { ...opts, hermetic: false, run: fakeGh,
      stat: file => {
        expect(file).toBe(join(root, 'kill'));
        throw Object.assign(new Error('fixture absent'), { code: 'ENOENT' });
      },
    });
  }

  it('a held row refused at pre-read does not block its waiter', () => expectReleased(run()));
  it('pr-lifetime keeps a held PR reserving scope for an overlapping waiter', () => {
    vi.stubEnv('WE_FIX_SCOPE_HOLD_MODE', 'pr-lifetime');
    const r = run();
    expectBlocked(r);
    expect(r.dispatch).not.toHaveBeenCalled();
    expect(refused(r, 526)).toHaveLength(1);
  });
  it.each(['throws', 'malformed', 'partial', 'missing holder'])(
    'an unreadable holder-state snapshot keeps the overlapping waiter held: %s', evidence => {
      const holderStateReader = createHolderStateReader({ repo: 'fixture/project', exec: () => {
        if (evidence === 'throws') throw new Error('fixture snapshot timeout');
        if (evidence === 'malformed') return '{';
        return JSON.stringify({ data: { repository: { pullRequests: {
          nodes: [], pageInfo: { hasNextPage: evidence === 'partial' },
        } } } });
      } });
      const r = run({ holderStateReader });
      expectBlocked(r);
      expect(r.dispatch).not.toHaveBeenCalled();
      expect(refused(r, 526)).toHaveLength(1);
      expect(r.lines).toContainEqual(expect.stringContaining('unreadable holder state'));
    },
  );
  it('a readable snapshot of held #7526 away from landing releases #7688 in the default hold mode', () => {
    const rows = [row(7526, ['review:changes', 'red-team:pending', 'status:at-round-limit'], undefined, true),
      row(7688, ['review:changes'])];
    const r = run({ rows, reader: ({ pr }) => pr === 7526 ? hold() : null });
    expect(r.dispatch.mock.calls.map(([entry]) => entry.pr)).toEqual([7688]);
    expect(r.result.refusals.filter(x => x.kind === 'scope-overlap')).toEqual([]);
    expect(refused(r, 7526)).toHaveLength(1);
    expect(callsFor(r, 7526)).toHaveLength(1);
  });
  it('pr-not-open at pre-read also drops the row', () => {
    expectReleased(run({ reader: ({ pr }) => pr === 526 ? hold('pr-not-open') : null }), 'pr-not-open');
  });
  it('real reader: red-team:pending at its round limit is a hold', () => {
    expectReleased(run({ reader: realReader(['review:changes', 'red-team:pending', 'status:at-round-limit']) }));
  });
  it('fix-hold label is pre-read and drops the row', () => {
    const rows = pair();
    rows[0].labels = ['review:changes', FIX_HOLD_LABEL];
    expectReleased(run({ rows, reader: realReader(rows[0].labels) }));
  });
  it('only the first 8 eligible rows are pre-read', () => {
    const r = run({ rows: groups(10), reader: ({ pr }) => pr < 600 ? hold() : null });
    expect(r.prereads).toEqual(Array.from({ length: 8 }, (_, i) => 526 + i));
    expect(r.dispatch.mock.calls.map(([entry]) => entry.pr)).toEqual(Array.from({ length: 8 }, (_, i) => 688 + i));
    for (let i = 0; i < 10; i++) {
      expect(callsFor(r, 526 + i)).toHaveLength(1);
      expect(refused(r, 526 + i)).toHaveLength(1);
      if (i >= 8) expectBlocked(r, 526 + i, 688 + i);
    }
  });
  it('start budget: no read starts after 60 s', () => {
    let time = epoch;
    const r = run({ rows: groups(3), stepNow: () => time,
      reader: ({ pr }) => { time += 40000; return pr < 600 ? hold() : null; } });
    expect(r.prereads).toEqual([526, 527]);
    expect(r.lines).toContain('reconcile-fix-dispatch: push-hold-preread budget spent after 2 reads; 1 rows kept');
    expect(r.lines.filter(line => line.includes('fix-step name=push-hold-preread '))).toEqual([
      `reconcile-fix-dispatch: fix-step name=push-hold-preread ms=80000 startedAt=${new Date(epoch).toISOString()}`,
    ]);
    expectBlocked(r, 528, 690);
    expect(callsFor(r, 528)).toHaveLength(1);
    expect(refused(r, 528)).toHaveLength(1);
  });
  it.each([[60000, [526]], [59999, [526, 527]]])(
    'start budget boundary: %i ms before the second read', (elapsed, expected) => {
      let time = 0;
      const r = run({ rows: groups(2), stepNow: () => time,
        reader: ({ pr }) => { time = elapsed; return pr < 600 ? hold() : null; } });
      expect(r.prereads).toEqual(expected);
      const spent = r.lines.filter(line => line.includes('push-hold-preread budget spent'));
      if (elapsed === 60000) {
        expect(spent).toEqual(['reconcile-fix-dispatch: push-hold-preread budget spent after 1 reads; 1 rows kept']);
        expectBlocked(r, 527, 689);
      } else expect(spent).toEqual([]);
    },
  );
  it('ineligible rows do not use the 8-read allowance', () => {
    const held = groups(8).filter(r => r.prNumber < 600);
    const rows = held.flatMap((r, i) => i < 4 ? [r, row(900 + i, ['review:changes'], `scripts/plain-${i}.mjs`)] : [r]);
    const r = run({ rows, reader: ({ pr }) => pr < 600 ? hold() : null });
    expect(rows).toHaveLength(12);
    expect(r.prereads).toEqual(held.map(r => r.prNumber));
  });
  it('deadline slide with one shared clock', () => {
    let time = epoch;
    const r = run({ rows: groups(2), now: () => time, clock: () => time, stepNow: () => time,
      deadlineAt: epoch + 1000,
      reader: ({ pr }) => { if (pr < 600) time += 30000; return pr < 600 ? hold() : null; } });
    expect(r.prereads).toEqual([526, 527]);
    expect(r.result.deferred).toEqual([]);
    expect(r.dispatch.mock.calls.map(([entry]) => entry.pr)).toEqual([688, 689]);
  });
  it.each(['unreadable', 'kill-unreadable', 'fix-dispatch-killed', 'something-new', 'throw', 'malformed'])(
    'unreadable or kill at pre-read keeps the row reserving scope: %s', code => {
      const r = run({ reader: () => {
        if (code === 'throw') throw new Error('fixture timeout');
        return code === 'malformed' ? {} : hold(code);
      } });
      expectBlocked(r);
      expect(r.lines).toContainEqual(expect.stringContaining('overlapping fix already accepted this pass'));
      expect(refused(r, 526)).toHaveLength(1);
      expect(r.dispatch).not.toHaveBeenCalled();
    },
  );
  it('clear at pre-read, held at launch: one refusal', () => {
    let reads = 0;
    const r = run({ reader: ({ pr }) => pr === 526 && ++reads > 1 ? hold() : null });
    expectBlocked(r);
    expect(refused(r, 526)).toHaveLength(1);
    expect(callsFor(r, 526)).toHaveLength(2);
    expect(r.dispatch).not.toHaveBeenCalled();
  });
  it('real reader: an exempt owed repair stays planned', () => {
    const rows = pair();
    rows[0].labels = ['review:changes', 'red-team:blocked'];
    const r = run({ rows, reader: realReader(rows[0].labels) });
    expectBlocked(r);
    expect(r.dispatch.mock.calls.map(([entry]) => entry.pr)).toEqual([526]);
    expect(refused(r, 526)).toEqual([]);
    expect(r.prereads).toEqual([526]);
    expect(callsFor(r, 526)).toHaveLength(3); // pre-read, admission, post-lane launch read
    for (const [args, opts] of callsFor(r, 526)) {
      expect(args.repair).toMatchObject({ pr: 526, labels: rows[0].labels });
      expect(opts).toBe(r.readPushHoldOptions);
    }
  });
  it('rows without a hold label are not pre-read', () => {
    const rows = pair();
    rows[0].labels = ['review:changes'];
    const r = run({ rows });
    expect(r.prereads).toEqual([]);
    expect(callsFor(r, 526)).toHaveLength(1);
    expect(refused(r, 526)).toHaveLength(1);
    expectBlocked(r);
  });
  it('restack rows are not pre-read', () => {
    const r = run({ prStackSettings: { detect: true, bottomFirst: false, restack: true, restackMaxRounds: 3 },
      prStack: () => ({ pairs: [{ top: 526, bottom: 99, bottomOpen: true, bottomRef: 'lane/fixture-base',
        bottomHead: 'b'.repeat(40), inSync: false }] }),
    });
    expect(r.prereads).toEqual([]);
    expect(callsFor(r, 526)).toHaveLength(1);
    expect(refused(r, 526)).toHaveLength(1);
    expect(callsFor(r, 526)[0][0].repair.restack).toMatchObject({ bottomPr: 99 });
  });
  it('a dropped row with a live fix claim still blocks', () => {
    const r = run({ listFixClaims: () => [{ heartbeatAt: new Date(epoch).toISOString(),
      meta: { repo: 'we', pr: 526, scope: ['we:scripts/shared.mjs'] } }] });
    expect(r.prereads).toEqual([526]);
    expect(refused(r, 526)).toHaveLength(1);
    expect(callsFor(r, 526)).toHaveLength(1);
    expectBlocked(r);
    expect(r.dispatch).not.toHaveBeenCalled();
    expect(r.lines.some(line => line.includes('overlapping fix already accepted this pass'))).toBe(false);
  });
  it.each([false, true])('dry run does no pre-read (shared file: %s)', shared => {
    const rows = pair();
    if (!shared) rows[1].file = 'scripts/disjoint.mjs';
    const r = run({ rows, dryRun: true });
    expect(r.readPushHold).not.toHaveBeenCalled();
    expect(r.dispatch).not.toHaveBeenCalled();
    expect(r.prereads).toEqual([]);
    if (shared) expectBlocked(r);
    expect(r.result.refusals.map(x => x.kind).sort()).toEqual(shared ? ['dry-run', 'scope-overlap'] : ['dry-run', 'dry-run']);
  });
});
