// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs, { mkdtempSync, readFileSync, writeFileSync, rmSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { createMqFailureLedger } from '../mq-failure-ledger.mjs';
import { summarizeFastDrain as summarize } from '../enqueue-on-event.mjs';
const H = 'a'.repeat(40), H2 = 'c'.repeat(40), M = 'b'.repeat(40), M2 = 'd'.repeat(40), M3 = 'e'.repeat(40);
const repo = 'fixture/refresh', pr = 7747, now = Date.parse('2026-12-10T20:00:00Z');
const headKey = (head = H, num = pr) => `${repo}#${num}@${head}`;
let safety, route, root;
beforeEach(async () => {
  root = mkdtempSync(join(process.env.TMPDIR, 'refresh-per-main-'));
  vi.spyOn(process, 'cwd').mockReturnValue(root);
  vi.stubEnv('WE_UNDER_TEST', '1'); vi.stubEnv('WE_GH_READ_MEMO_DIR', join(root, 'memo'));
  vi.resetModules();
  const policy = await import('../policy-cascade.mjs'), settings = await import('../settings-files.mjs');
  vi.spyOn(settings, 'readSettings').mockReturnValue({ drain: {} });
  vi.spyOn(policy, 'cascadePolicy').mockImplementation((_name, _tool, opts) => ({ value: { ...opts.standard }, sources: {}, invalid: [] }));
  safety = await import('../drain-queue-safety.mjs');
  route = (await import('../drain-mq-failure-recovery-io.mjs')).routeMqFailureOnHold;
  vi.useFakeTimers(); vi.setSystemTime(now);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.useRealTimers(); rmSync(root, { recursive: true, force: true }); });
function world(seed = [headKey()]) {
  const path = join(root, 'state.json'); if (seed !== null) writeFileSync(path, JSON.stringify(seed));
  const f = { path, head: H, pr, base: 'main', tip: M, behind: 3, calls: [], log: [], unexpected: [],
    live: {}, labels: ['ready-to-merge'], baseReads: 0, tipReads: 0, allowed: () => true };
  f.store = safety.createMqSameHeadRefreshStore({ path });
  f.events = () => [{ __typename: 'RemovedFromMergeQueueEvent', reason: f.routeMode ? 'failed_checks' : 'ci_failure',
    createdAt: '2026-12-10T18:00:00Z', beforeCommit: { oid: M3, parents: { nodes: [{ oid: M }, { oid: f.head }] } } }];
  const result = value => { if (value instanceof Error) throw value; return typeof value === 'string' ? value : JSON.stringify(value); };
  f.exec = (file, args, opts) => {
    f.calls.push(args); expect(file).toBe('gh'); expect(opts.timeout).toBeGreaterThan(0); expect(opts.maxBuffer).toBeGreaterThan(0);
    expect(opts.env.WE_GH_READ_MEMO_DIR).toBeUndefined(); expect(opts.throttle.env.WE_GH_READ_MEMO_DIR).toBeUndefined();
    if (args.some(a => a.includes('isInMergeQueue'))) return result({ data: { repository: { pullRequest: { headRefOid: f.head, isInMergeQueue: false } } } });
    if (args.some(a => a.includes('timelineItems'))) return result({ data: { repository: { pullRequest: { timelineItems: { nodes: f.events(), pageInfo: { hasPreviousPage: false } } } } } });
    if (args.includes('mergeStateStatus,headRefOid,statusCheckRollup')) return result({ headRefOid: f.head, mergeStateStatus: 'CLEAN',
      statusCheckRollup: [{ status: 'COMPLETED', conclusion: 'SUCCESS' }], ...f.live });
    if (args.includes('labels,headRefOid')) return result(f.labelReply ?? { headRefOid: f.head, labels: f.labels });
    if (args.includes('mergeStateStatus,headRefOid')) return result({ headRefOid: f.head, mergeStateStatus: 'CLEAN' });
    if (args.includes('baseRefName,headRefOid')) {
      const n = ++f.baseReads; return result(f.baseReply?.(n) ?? { headRefOid: f.head, baseRefName: f.base });
    }
    if (args.some(a => a.startsWith(`repos/${repo}/branches/`))) return result(f.tipReply?.(++f.tipReads) ?? f.tip);
    if (args.some(a => a.startsWith(`repos/${repo}/compare/`))) return result(f.compareReply ?? { status: 'behind', behind_by: f.behind });
    if (args.includes('PUT')) { if (f.putError) throw f.putError; return '{}'; }
    if (args.some(a => a.includes('/check-runs'))) return result({ total_count: 1, check_runs: [{ id: 1, name: 'unit',
      status: 'completed', conclusion: 'failure', started_at: '2026-12-10T18:00:00Z', completed_at: '2026-12-10T18:01:00Z',
      head_sha: M3, details_url: `https://github.com/${repo}/actions/runs/800/job/31` }] });
    if (args.some(a => a.includes('/actions/jobs/31/logs'))) return 'FAIL tests/widget.test.mjs > retains state\nAssertionError: expected true\n';
    if (args.some(a => a.includes('/actions/workflows/ci.yml/runs?'))) return result({ total_count: 0, workflow_runs: [] });
    f.unexpected.push(args); throw new Error(`Unexpected fixture IO: ${args.join(' ')}`);
  };
  f.run = (extra = {}) => safety.mqSameHeadGuard({ repo, pr: f.pr, head: f.head, exec: f.exec, log: l => f.log.push(l),
    bindingLog: () => {}, now, dryRun: false, readFreeze: () => ({ frozen: false }), quarantine: { readList: () => ({ ok: false }), now: () => now },
    refresh: { store: f.store, allow: () => f.allowed() }, routeFirstFailure: f.routeMode ?? false, ...extra });
  let state = {};
  f.ledger = createMqFailureLedger({ io: { atomicUpdate(update) { const next = update(structuredClone(state)); state = next.state; return next.result; } } });
  f.io = { ledger: f.ledger, readTimeline: async () => ({ nodes: f.events(), hasPreviousPage: false }),
    readPr: async () => ({ headRefOid: f.head, mergeStateStatus: 'CLEAN', baseRefName: 'main', state: 'OPEN', isDraft: false }),
    readLabels: async () => ({ head: f.head, complete: true, labels: f.labels }),
    collectEvidence: async () => f.evidence ?? ({ failedJobs: [], assertions: [], testFiles: [], complete: true }),
    postComment: async () => { throw new Error('Unexpected publication'); }, addLabel: async () => { throw new Error('Unexpected publication'); } };
  f.exit = guard => route({ repo, pr: f.pr, head: f.head, guard, io: f.io, authorize: () => true, dryRun: false, now, log: l => f.log.push(l) });
  f.puts = () => f.calls.filter(a => a.includes('PUT'));
  // Rollback/cap families count claims, excluding timestamp metadata; T13 checks the raw ledger.
  f.keys = () => JSON.parse(readFileSync(path, 'utf8')).filter(key => !key.includes('~'));
  f.refused = reason => { const before = readFileSync(path, 'utf8'); f.run(); expect(f.puts()).toEqual([]);
    expect(readFileSync(path, 'utf8')).toBe(before); expect(f.log.join('\n')).toContain(`skipped (${reason})`); expect(f.unexpected).toEqual([]); };
  return f;
}
describe('DRAIN-MQ-REFRESH-PER-MAIN', () => {
  it('T1 #7747 decline reclaims a spent head through its owned route slot', async () => {
    const f = world(); f.routeMode = true; await f.ledger.claim({ repo, pr, head: H, kind: 'route' });
    const guard = f.run(); f.log = []; await f.exit(guard);
    expect(f.puts()).toEqual([['api', '-X', 'PUT', `repos/${repo}/pulls/7747/update-branch`, '-f', `expected_head_sha=${H}`]]);
    expect(f.keys()).toEqual([headKey(), `${headKey()}^${M}`]);
    const lines = f.log.join('\n'); expect(lines).toMatch(/route declined at this head; main refresh offered[\s\S]*route slot already owned; re-claim at a new base[\s\S]*update-branch requested \(re-claim at base/);
    expect(lines).toContain(`update-branch requested (re-claim at base ${M})`); expect(f.unexpected).toEqual([]);
  });
  it.each([M, M2])('T2 one re-claim per head even if the later base is %s', tip => {
    const f = world(); f.run(); f.tip = tip; f.run(); expect(f.puts()).toHaveLength(1);
    expect(f.log.join('\n')).toContain('skipped (already requested)');
  });
  it('T2 three re-claims across heads cap the PR; a new head still gets its first claim', () => {
    const f = world([H, H2, M2, M3].map(h => headKey(h)));
    for (const h of [H, H2, M2, M3]) { f.head = h; f.run(); }
    expect(f.puts()).toHaveLength(3); expect(f.log.join('\n')).toContain('already requested; re-claim cap reached (3 per PR)');
    f.head = 'f'.repeat(40); f.run(); expect(f.puts()).toHaveLength(4);
  });
  it('T2 a new head can first claim and then reclaim at a later base', () => {
    const f = world(); f.run(); f.head = H2; f.run(); f.tip = M2; f.run({ now: now + 61 * 60_000 }); expect(f.puts()).toHaveLength(3);
    expect(f.keys()).toEqual([headKey(), `${headKey()}^${M}`, headKey(H2), `${headKey(H2)}^${M2}`]);
  });
  it('T2 refused PUT spends the re-claim even when main later moves', () => {
    const f = world(); f.putError = new Error('HTTP 422'); f.run(); f.tip = M2; f.run();
    expect(f.puts()).toHaveLength(1); expect(f.log.join('\n')).toContain(`update-branch refused (HTTP 422); re-claim at base ${M} spent`);
  });
  it.each([
    ['missing branch', f => f.baseReply = () => ({ headRefOid: H }), 'base unreadable'],
    ...['../x', '-x', '/x', 'x'.repeat(201)].map(base => [base, f => f.base = base, 'base unreadable']),
    ['bad JSON', f => f.baseReply = () => '{', 'base unreadable'],
    ['missing head', f => f.baseReply = () => ({ baseRefName: 'main' }), 'base unreadable'],
    ['branch throws', f => f.tipReply = () => new Error('timeout'), 'base unreadable'],
    ['branch invalid', f => f.tip = 'zz', 'base unreadable'],
    ['compare throws', f => f.compareReply = new Error('timeout'), 'base comparison unreadable'],
    ['compare bad JSON', f => f.compareReply = '{', 'base comparison unreadable'],
    ...[-1, '3', undefined, 1.5, 2 ** 53].map(n => [`behind ${n}`, f => f.compareReply = { behind_by: n }, 'base comparison unreadable']),
  ])('T3 unreadable base refuses without spending: %s', (_name, setup, reason) => {
    const f = world(); setup(f); f.refused(`already requested; ${reason}`);
  });
  it.each([
    ['already contained', f => f.behind = 0, 'already requested'],
    ['retarget', f => f.baseReply = n => ({ headRefOid: H, baseRefName: n === 1 ? 'main' : 'release' }), 'already requested; base changed'],
    ['tip moved', f => f.tipReply = n => n === 1 ? M : M2, 'already requested; base moved'],
    ['second tip throws', f => f.tipReply = n => n === 1 ? M : new Error('offline'), 'already requested; base unreadable'],
    ['second tip invalid', f => f.tipReply = n => n === 1 ? M : 'zz', 'already requested; base unreadable'],
    ...[undefined, '../x'].map(base => [`second branch ${base}`, f => f.baseReply = n => ({ headRefOid: H, baseRefName: n === 1 ? 'main' : base }), 'already requested; base changed']),
    ['second head moved', f => f.baseReply = n => ({ headRefOid: n === 1 ? H : H2, baseRefName: 'main' }), 'head moved'],
  ])('T4 refuses an unnecessary or raced refresh: %s', (_name, setup, reason) => { const f = world(); setup(f); f.refused(reason); });
  it.each(['head', 'PR'])('T5 %s cap is rechecked inside the real lock after the last caller read', cap => {
    const prior = cap === 'PR' ? [`${headKey(H2)}^${M}`, `${headKey(M2)}^${M}`] : [];
    const f = world([headKey(), ...prior]), other = safety.createMqSameHeadRefreshStore({ path: f.path });
    const competitor = `${headKey(cap === 'head' ? H : M3)}^${M3}`;
    // Interleave at acquisition, AFTER every eligibility/base/label read. No production test hook.
    const open = fs.openSync; let interleaved = false;
    vi.spyOn(fs, 'openSync').mockImplementation((path, ...args) => {
      if (path === `${f.path}.lock` && !interleaved) { interleaved = true; expect(other.claim(competitor)).toBe(true); }
      return open(path, ...args);
    });
    f.run(); expect(interleaved).toBe(true); expect(f.puts()).toEqual([]); expect(f.keys()).toEqual([headKey(), ...prior, competitor]);
    expect(f.log.join('\n')).toContain('already requested; re-claim cap reached');
    expect(f.store.claim(`${headKey()}^${M2}`, { rearm: { headKey: headKey(), prPrefix: `${repo}#${pr}@`, perPr: 3 } })).toBe('capped');
  });
  it.each(['head', 'PR'])('T5 %s competitor during allow cannot pass the cap', cap => {
    const f = world([headKey(), ...(cap === 'PR' ? [`${headKey(H2)}^${M}`, `${headKey(M2)}^${M}`] : [])]);
    f.allowed = () => { expect(safety.createMqSameHeadRefreshStore({ path: f.path }).claim(`${headKey(cap === 'head' ? H : M3)}^${M3}`)).toBe(true); return true; };
    f.run(); expect(f.puts()).toEqual([]); expect(f.log.join('\n')).toContain('already requested; re-claim cap reached');
  });
  it('T5 held lock refuses rather than spending a re-claim', () => {
    const f = world(); writeFileSync(`${f.path}.lock`, 'fixture lock'); utimesSync(`${f.path}.lock`, now / 1000, now / 1000);
    f.refused('state unavailable; inspect shared refresh ledger and lock before retrying');
  });
  it('T6 head and PR isolation preserve first claims', () => {
    const f = world([headKey(), `${headKey()}^${M}`]); f.head = H2; f.run(); f.head = H; f.pr = 7748; f.run();
    expect(f.puts()).toHaveLength(2); expect(f.keys()).toContain(headKey(H2)); expect(f.keys()).toContain(headKey(H, 7748));
  });
  it.each([
    ['initial head', f => f.baseReply = () => ({ headRefOid: H2, baseRefName: 'main' }), 'head moved'],
    ['rollup head', f => f.live.headRefOid = H2, 'head moved'],
    ['not clean', f => f.live.mergeStateStatus = 'DIRTY', 'not CLEAN'],
    ['checks', f => f.live.statusCheckRollup = [], 'checks not green'],
    ['allow false', f => f.allowed = () => false, 'authorization refused or unreadable; inspect red-team evidence and workflow/human approval before retrying'],
    ['allow throws', f => f.allowed = () => { throw new Error('offline'); }, 'authorization refused or unreadable; inspect red-team evidence and workflow/human approval before retrying'],
    ...['review:changes', 'red-team:pending'].map(label => [label, f => f.labels = [label], 'blocking label']),
    ['labels unreadable', f => f.labelReply = new Error('offline'), 'labels unreadable'],
    ['label head', f => f.labelReply = { headRefOid: H2, labels: [] }, 'head moved'],
  ])('T7 existing gate still refuses on re-claim: %s', (_name, setup, reason) => { const f = world(); setup(f); f.refused(reason); });
  it('T7 CLEAN route candidate is offered before any base read', () => {
    const f = world(); f.routeMode = true; expect(f.run().routeOffered).toBe(true); expect(f.baseReads).toBe(0); expect(f.puts()).toEqual([]);
  });
  it('T7 active rerun still defers the re-claim', async () => {
    const f = world(); f.routeMode = true; const guard = f.run();
    // A newly visible active attempt remains deferred.
    const exec = f.exec; f.exec = (file, args, opts) => args.some(a => a.includes('/check-runs'))
      ? JSON.stringify({ total_count: 1, check_runs: [{ id: 1, name: 'unit', head_sha: M3, status: 'in_progress', conclusion: null, started_at: '2026-12-10T19:59:00Z' }] }) : exec(file, args, opts);
    const before = readFileSync(f.path, 'utf8'); await f.exit(f.run()); expect(f.puts()).toEqual([]); expect(readFileSync(f.path, 'utf8')).toBe(before);
    expect(f.log.join('\n')).toContain('rerun in flight; refresh deferred'); expect(guard.hold).toBe(true);
  });
  it.each(['{', '{}', '[1]'])('T8 malformed ledger %s refuses first and repeat claims', text => {
    const f = world(); writeFileSync(f.path, text); f.refused('state unavailable; inspect shared refresh ledger and lock before retrying');
    expect(() => f.store.claim(headKey())).toThrow();
  });
  it('T8 missing ledger permits the unchanged first claim', () => { const f = world(null); f.run(); expect(f.keys()).toEqual([headKey()]); expect(f.puts()).toHaveLength(1); });
  it('T9 retry detail decodes and catch-up reports the code', () => {
    const line = 'mq-same-head-failed: #7747 head cd5288873cfdd764b3d14d544aa88c0f3e375a13 — failed_checks; rerun pending or incomplete; operator must inspect failed jobs before retrying; main run 1';
    expect(safety.mqSameHeadHoldCode(line)).toBe('failed-checks');
    expect(safety.mqSameHeadHoldCode('mq-same-head-failed: #7747 head H — failed_checks (3 removals on this head); operator must inspect history and enqueue manually; rerun pending or incomplete; operator must inspect failed jobs before retrying; main run 1')).toBe('failed-checks-cap');
    expect(summarize({ enqueueOutcomes: [{ num: pr, outcome: 'not-enqueued', kind: 'mq-same-head-failed', reason: line }] }, pr)).toBe('not enqueued: mq-same-head-failed: failed-checks');
    // Bare merge_conflict has no pattern. Use removal-other-failure's ci_failure instead.
    const ambiguous = 'mq-same-head-failed: #1 head H — failed_checks; x — ci_failure; y';
    expect(safety.mqSameHeadHoldCode(ambiguous.slice(0, ambiguous.indexOf('; ')))).toBe('failed-checks');
    expect(safety.mqSameHeadHoldCode(ambiguous.slice(0, ambiguous.lastIndexOf('; ')))).toBe('removal-other-failure');
    expect(safety.mqSameHeadHoldCode(ambiguous)).toBe('unclassified');
    for (const value of ['free text', 'mq-same-head-retry: #1 — failed_checks']) expect(safety.mqSameHeadHoldCode(value)).toBe('unclassified');
  });
  it.each([true, false, 'throw', undefined])('T11 rearm slot answer %s preserves the hold and authorizes only readable slots', async answer => {
    const f = world(); f.routeMode = true; const refresh = vi.fn(({ phase }) => phase === 'check' ? 'rearm' : undefined);
    f.io.ledger = { claim: async () => { if (answer === 'throw') throw new Error('offline'); return answer === undefined ? {} : { claimed: answer }; } };
    await f.exit({ hold: true, line: 'mq-same-head-failed: #7747 head H — failed_checks', refreshAfterDecline: refresh });
    expect(refresh.mock.calls.map(([args]) => args.phase)).toEqual(typeof answer === 'boolean' ? ['check', 'write'] : ['check']);
    if (typeof answer !== 'boolean') expect(f.log.join('\n')).toContain('route slot unreadable; hold retained');
  });
  it('T11 ready still refuses an owned slot; real evidence never checks refresh', async () => {
    const f = world(); f.routeMode = true; await f.ledger.claim({ repo, pr, head: H, kind: 'route' });
    const refresh = vi.fn(() => 'ready'), guard = { hold: true, line: 'mq-same-head-failed: #7747 head H — failed_checks', refreshAfterDecline: refresh };
    await f.exit(guard); expect(refresh).toHaveBeenCalledTimes(1); expect(f.log.join('\n')).toContain('route slot already owned; no refresh');
    refresh.mockClear(); f.evidence = { failedJobs: ['unit'], assertions: ['FAIL tests/widget.test.mjs > retains state'], testFiles: ['tests/widget.test.mjs'], complete: true };
    await f.exit(guard); expect(refresh).not.toHaveBeenCalled(); expect(f.puts()).toEqual([]);
  });
  it('T11 owned rearm refuses incomplete evidence before the write phase', async () => {
    const f = world(); f.routeMode = true; f.evidence = { complete: false };
    await f.ledger.claim({ repo, pr, head: H, kind: 'route' });
    const guard = f.run(), refresh = vi.fn(guard.refreshAfterDecline);
    await f.exit({ ...guard, refreshAfterDecline: refresh });
    expect(refresh.mock.calls.map(([args]) => args.phase)).toEqual(['check']);
    expect(f.puts()).toEqual([]);
    expect(f.log.join('\n')).toContain('route slot already owned; evidence incomplete; no refresh');
  });
  it('T11 owned rearm refuses a recovery label appearing after the route claim', async () => {
    const f = world(); f.routeMode = true; f.evidence = { complete: true };
    await f.ledger.claim({ repo, pr, head: H, kind: 'route' });
    const guard = f.run(), refresh = vi.fn(guard.refreshAfterDecline), claim = f.ledger.claim;
    f.ledger.claim = async args => { const result = await claim(args); f.labels.push('mq-failure-recovery'); return result; };
    await f.exit({ ...guard, refreshAfterDecline: refresh });
    expect(refresh.mock.calls.map(([args]) => args.phase)).toEqual(['check']);
    expect(f.puts()).toEqual([]);
    expect(f.log.join('\n')).toContain('MQ recovery evidence or IO unavailable; operator inspection required');
  });
  it('T13 first accepted request settles for 60 minutes before one re-claim', () => {
    const f = world([]); f.run();
    f.run({ now: now + 5 * 60_000 });
    expect(f.puts()).toHaveLength(1);
    expect(f.log.join('\n')).toContain('already requested; first request settling');
    expect(JSON.parse(readFileSync(f.path, 'utf8'))).toEqual([headKey(), `${headKey()}~${Math.floor(now / 60_000)}`]);
    f.run({ now: now + 61 * 60_000 }); expect(f.puts()).toHaveLength(2);
    f.run({ now: now + 122 * 60_000 }); expect(f.puts()).toHaveLength(2);
  });
  it.each([['x'], ['1', '2'], ['1', '1']].map(minutes => [minutes]))('T13 malformed or duplicate first-claim sidecar %j holds', minutes => {
    const f = world([headKey(), ...minutes.map(minute => `${headKey()}~${minute}`)]);
    f.refused('state unavailable; inspect shared refresh ledger and lock before retrying');
  });
  it('T13 settling is rechecked under the claim lock', () => {
    const f = world(), open = fs.openSync; let interleaved = false;
    vi.spyOn(fs, 'openSync').mockImplementation((path, ...args) => {
      if (path === `${f.path}.lock` && !interleaved) {
        interleaved = true; writeFileSync(f.path, JSON.stringify([headKey(), `${headKey()}~${Math.floor(now / 60_000)}`]));
      }
      return open(path, ...args);
    });
    f.run(); expect(interleaved).toBe(true); expect(f.puts()).toEqual([]);
    expect(f.log.join('\n')).toContain('already requested; first request settling');
  });
  it('T13 sidecars consume neither the head nor PR re-claim cap', () => {
    const f = world([headKey(), ...[H, H2, M2, M3].map(h => `${headKey(h)}~${Math.floor(now / 60_000) - 61}`)]);
    f.run(); expect(f.puts()).toHaveLength(1);
    expect(JSON.parse(readFileSync(f.path, 'utf8'))).toContain(`${headKey()}^${M}`);
  });
  it('T12 first claim argv and log are byte-equivalent, without base reads', () => {
    const f = world([]); f.run();
    expect(f.calls.slice(2)).toEqual([
      ['pr', 'view', '7747', '--repo', repo, '--json', 'mergeStateStatus,headRefOid,statusCheckRollup'],
      ['pr', 'view', '7747', '--repo', repo, '--json', 'labels,headRefOid'],
      ['api', '-X', 'PUT', `repos/${repo}/pulls/7747/update-branch`, '-f', `expected_head_sha=${H}`],
    ]);
    expect(f.log).toEqual([`mq-same-head-failed: #7747 head ${H} — ci_failure`, `mq-same-head-refresh: #7747 head ${H} — update-branch requested`]);
  });
});
