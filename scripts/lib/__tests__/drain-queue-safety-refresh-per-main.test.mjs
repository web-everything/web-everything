// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createMqFailureLedger } from '../mq-failure-ledger.mjs';

const H = 'a'.repeat(40), H2 = 'b'.repeat(40), M = 'c'.repeat(40), M2 = 'd'.repeat(40);
const T = Date.parse('2026-12-10T12:00:00Z'), MIN = 60_000, repo = 'fixture/refresh', pr = 7747;
const key = (head = H, number = pr) => `${repo}#${number}@${head}`;
const stamp = (head = H, at = T - 61 * MIN) => `${key(head)}~${Math.floor(at / MIN)}`;
let root, safety, routeIo, worlds;
beforeEach(async () => {
  root = mkdtempSync(join(process.env.TMPDIR, 'refresh-per-main-')); worlds = [];
  vi.spyOn(process, 'cwd').mockReturnValue(root); vi.stubEnv('WE_UNDER_TEST', '1');
  vi.stubEnv('WE_GH_READ_MEMO_DIR', join(root, 'memo')); vi.useFakeTimers(); vi.setSystemTime(T);
  vi.resetModules();
  const policy = await import('../policy-cascade.mjs'), settings = await import('../settings-files.mjs');
  vi.spyOn(settings, 'readSettings').mockReturnValue({ drain: {} });
  vi.spyOn(policy, 'cascadePolicy').mockImplementation((_name, _tool, options) =>
    ({ value: { ...options.standard }, sources: {}, invalid: [] }));
  safety = await import('../drain-queue-safety.mjs'); routeIo = await import('../drain-mq-failure-recovery-io.mjs');
});
afterEach(() => {
  try { for (const f of worlds) expect(f.unexpected).toEqual([]); }
  finally { vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.useRealTimers(); rmSync(root, { recursive: true, force: true }); }
});
function world(keys = [key(), stamp()]) {
  const path = join(root, `ledger-${worlds.length}.json`);
  if (keys !== null) writeFileSync(path, JSON.stringify(keys));
  let state = {};
  const f = { path, head: H, number: pr, base: M, baseName: 'main', behind: 3, now: T,
    labels: ['ready-to-merge'], mergeState: 'CLEAN', check: 'SUCCESS', calls: [], unexpected: [], log: vi.fn(),
    evidence: { complete: true, failedJobs: [], assertions: [], testFiles: [] }, allow: vi.fn(() => true) };
  f.store = safety.createMqSameHeadRefreshStore({ path });
  f.ledger = createMqFailureLedger({ io: { atomicUpdate(update) {
    const next = update(structuredClone(state)); state = next.state; return next.result;
  } } });
  f.events = () => [{ __typename: 'RemovedFromMergeQueueEvent', reason: 'failed_checks',
    createdAt: new Date(T - 120 * MIN).toISOString(), beforeCommit: { oid: M2, parents: { nodes: [{ oid: M }, { oid: f.head }] } } }];
  const answer = (value, fallback) => {
    if (value instanceof Error) throw value;
    return value === undefined ? JSON.stringify(fallback) : typeof value === 'string' ? value : JSON.stringify(value);
  };
  f.exec = vi.fn((file, args, options) => {
    f.calls.push(args); expect(file).toBe('gh');
    expect(options.timeout).toBeGreaterThan(0); expect(options.maxBuffer).toBeGreaterThan(0);
    expect(options.env.WE_GH_READ_MEMO_DIR).toBeUndefined(); expect(options.throttle.env.WE_GH_READ_MEMO_DIR).toBeUndefined();
    const endpoint = args.find(a => a.startsWith(`repos/${repo}/`)) ?? '';
    if (args.includes('PUT')) return answer(f.put, {});
    if (args.includes('POST')) return '';
    if (args.includes('baseRefName,headRefOid')) return answer(f.baseReads?.shift(), { baseRefName: f.baseName, headRefOid: f.head });
    if (endpoint.includes('/branches/')) return answer(f.branchReads?.shift(), f.base).replaceAll('"', '');
    if (endpoint.includes('/compare/')) return answer(f.comparison, { status: 'behind', behind_by: f.behind });
    if (args.some(a => a.includes('isInMergeQueue'))) return JSON.stringify({ data: { repository: { pullRequest: { headRefOid: f.head, isInMergeQueue: false } } } });
    if (args.some(a => a.includes('timelineItems'))) return JSON.stringify({ data: { repository: { pullRequest: { timelineItems: { nodes: f.events(), pageInfo: { hasPreviousPage: false } } } } } });
    if (args.includes('mergeStateStatus,headRefOid,statusCheckRollup')) return answer(f.live, { headRefOid: f.head, mergeStateStatus: f.mergeState, statusCheckRollup: [{ status: 'COMPLETED', conclusion: f.check }] });
    if (args.includes('labels,headRefOid')) return answer(f.labelRead, { headRefOid: f.head, labels: f.labels });
    if (args.includes('mergeStateStatus,headRefOid')) return JSON.stringify({ headRefOid: f.head, mergeStateStatus: f.mergeState });
    if (endpoint.includes('/check-runs')) return JSON.stringify({ total_count: f.history?.length ?? 0, check_runs: f.history ?? [] });
    if (/\/actions\/jobs\/\d+\/logs$/.test(endpoint)) return 'AssertionError: fixture failure';
    if (endpoint.includes('/actions/workflows/ci.yml/runs?')) return JSON.stringify({ total_count: 0, workflow_runs: [] });
    f.unexpected.push(args); throw new Error('Unexpected fixture IO');
  });
  f.guard = (routeFirstFailure = true) => safety.mqSameHeadGuard({ repo, pr: f.number, head: f.head,
    exec: f.exec, log: f.log, bindingLog: () => {}, now: f.now, dryRun: false, routeFirstFailure,
    readFreeze: () => ({ frozen: false }), quarantine: { readList: () => ({ ok: false }), now: () => f.now },
    refresh: { store: f.store, allow: () => f.allow() } });
  f.io = { ledger: f.ledger, readTimeline: async () => ({ nodes: f.events(), hasPreviousPage: false }),
    readPr: async () => ({ headRefOid: f.head, mergeStateStatus: f.mergeState, baseRefName: 'main', state: 'OPEN', isDraft: false }),
    readLabels: async () => ({ complete: true, head: f.head, labels: f.labels }), collectEvidence: async () => f.evidence,
    postComment: vi.fn(), addLabel: vi.fn() };
  f.route = (guard = f.guard()) => routeIo.routeMqFailureOnHold({ repo, pr: f.number, head: f.head, guard,
    io: f.io, authorize: () => true, dryRun: false, log: f.log, now: f.now });
  f.puts = () => f.calls.filter(a => a.includes('PUT')); f.lines = () => f.log.mock.calls.map(([s]) => s);
  f.bytes = () => readFileSync(path, 'utf8'); f.beforeBytes = keys === null ? null : f.bytes(); worlds.push(f); return f;
}
function refused(f, reason, before = f.beforeBytes) {
  expect(f.puts()).toHaveLength(0); expect(f.bytes()).toBe(before);
  expect(f.lines().some(s => s.includes(reason))).toBe(true);
}
it('T1: #7747 re-claims through an owned route slot at the live base, retaining the hold', async () => {
  const f = world(); await f.ledger.claim({ repo, pr, head: H, kind: 'route' });
  await f.route(); expect(f.puts()).toEqual([['api', '-X', 'PUT', `repos/${repo}/pulls/${pr}/update-branch`, '-f', `expected_head_sha=${H}`]]);
  expect(JSON.parse(f.bytes())).toContain(`${key()}^${M}`);
  expect(f.lines().filter(s => /route declined|slot already owned|update-branch requested/.test(s))).toEqual([
    `mq-failure-recovery: #${pr} route declined at this head; main refresh offered`,
    `mq-failure-recovery: #${pr} route slot already owned; re-claim at a new base`,
    `mq-same-head-refresh: #${pr} head ${H} — update-branch requested (re-claim at base ${M})`]);
});
it('T2: each head gets one re-claim, even after refusal or a later base', () => {
  const f = world(); f.put = new Error('HTTP 422'); f.guard(false); f.base = M2; f.guard(false);
  expect(f.puts()).toHaveLength(1); expect(f.lines()).toContain(`mq-same-head-refresh: #${pr} head ${H} — update-branch refused (HTTP 422); re-claim at base ${M} spent`);
  expect(f.lines().some(s => s.endsWith('skipped (already requested)'))).toBe(true);
});
it('T2: three re-claims across heads exhaust the PR cap; sidecars do not count', () => {
  const heads = [H, H2, 'e'.repeat(40), 'f'.repeat(40)], f = world(heads.flatMap(h => [key(h), stamp(h)]));
  for (const h of heads) { f.head = h; f.guard(false); }
  expect(f.puts()).toHaveLength(3); expect(f.lines().some(s => s.includes('re-claim cap reached (3 per PR)'))).toBe(true);
});
const badBase = [undefined, '../x', '-x', '/x', 'a'.repeat(201)];
it.each([
  ...badBase.map(name => ['base unreadable', f => { f.baseReads = [{ headRefOid: H, baseRefName: name }]; }]),
  ...['not json', {}, new Error('timeout')].map(value => ['base unreadable', f => { f.baseReads = [value]; }]),
  ...['zz', new Error('timeout')].map(value => ['base unreadable', f => { f.branchReads = [value]; }]),
  ...[-1, '3', undefined, 1.5, 2 ** 53].map(behind_by => ['base comparison unreadable', f => { f.comparison = { behind_by }; }]),
  ['base comparison unreadable', f => { f.comparison = new Error('timeout'); }],
])('T3: invalid base evidence refuses: %s (%#)', (reason, setup) => { const f = world(); setup(f); f.guard(false); refused(f, reason); });
it.each([
  ['already requested)', f => { f.behind = 0; }],
  ['base changed', f => { f.baseReads = [undefined, { headRefOid: H, baseRefName: 'release' }]; }],
  ...badBase.map(name => ['base changed', f => { f.baseReads = [undefined, { headRefOid: H, baseRefName: name }]; }]),
  ['base moved', f => { f.branchReads = [M, M2]; }],
  ...['zz', new Error('timeout')].map(value => ['base unreadable', f => { f.branchReads = [M, value]; }]),
  ['head moved', f => { f.baseReads = [undefined, { headRefOid: H2, baseRefName: 'main' }]; }],
])('T4: up-to-date or changed second base read refuses: %s (%#)', (reason, setup) => { const f = world(); setup(f); f.guard(false); refused(f, reason); });
it.each(['head', 'PR'])('T5: %s cap is checked under lock after a competitor wins during allow', mode => {
  const others = ['e'.repeat(40), 'f'.repeat(40)], f = world([key(), stamp(), ...(mode === 'PR' ? others.map(h => `${key(h)}^${M}`) : [])]);
  const competing = mode === 'head' ? `${key()}^${M2}` : `${key(H2)}^${M2}`, other = safety.createMqSameHeadRefreshStore({ path: f.path });
  const claim = f.store.claim.bind(f.store); let result;
  f.allow.mockImplementation(() => { f.store.claim = (...args) => { expect(other.claim(competing)).toBe(true); result = claim(...args); return result; }; return true; });
  f.guard(false); expect(result).toBe('capped'); expect(f.puts()).toHaveLength(0); expect(JSON.parse(f.bytes())).not.toContain(`${key()}^${M}`);
});
it('T5: lock contention fails closed without probing host processes', () => {
  const f = world(); writeFileSync(`${f.path}.lock`, `${process.pid}\n`); f.guard(false); refused(f, 'state unavailable');
});
it('T6: a new head and another PR keep their first claims, then the new head can re-claim', () => {
  const f = world([key(), stamp(), `${key()}^${M}`]); f.head = H2; f.guard(false);
  f.now += 61 * MIN; f.base = M2; f.guard(false); f.number++; f.head = H; f.guard(false);
  expect(f.puts()).toHaveLength(3); expect(JSON.parse(f.bytes())).toEqual(expect.arrayContaining([key(H2), `${key(H2)}^${M2}`, key(H, pr + 1)]));
});
it.each([
  ['head moved', f => { f.baseReads = [{ headRefOid: H2, baseRefName: 'main' }]; }],
  ['head moved', f => { f.live = { headRefOid: H2 }; }], ['not CLEAN', f => { f.mergeState = 'DIRTY'; }],
  ['checks not green', f => { f.check = 'FAILURE'; }],
  ...[false, new Error('unreadable')].map(value => ['authorization refused', f => { f.allow.mockImplementation(() => { if (value instanceof Error) throw value; return value; }); }]),
  ...['review:changes', 'red-team:pending'].map(label => ['blocking label', f => { f.labels.push(label); }]),
  ['labels unreadable', f => { f.labelRead = new Error('unreadable'); }], ['head moved', f => { f.labelRead = { headRefOid: H2 }; }],
])('T7: existing re-claim gate refuses: %s (%#)', (reason, setup) => { const f = world(); setup(f); f.guard(false); refused(f, reason); });
it('T7: CLEAN route candidate returns before reading any base evidence', () => {
  const f = world(); expect(f.guard().routeOffered).toBe(true); expect(f.calls.some(a => a.includes('baseRefName,headRefOid'))).toBe(false);
});
it('T7: a rerun requested in this pass defers the re-claim without spending it', () => {
  const f = world(); f.history = [{ id: 31, name: 'unit', head_sha: M2, status: 'completed', conclusion: 'failure',
    started_at: new Date(T - 122 * MIN).toISOString(), completed_at: new Date(T - 121 * MIN).toISOString(),
    details_url: `https://github.com/${repo}/actions/runs/800/job/31` }];
  f.guard(false); expect(f.calls.filter(a => a.includes('POST'))).toHaveLength(1); refused(f, 'rerun in flight; refresh deferred');
});
it.each([false, true].flatMap(spent => ['{}', 'invalid'].map(text => [spent, text])))(
  'T8: missing ledger permits first claim; malformed ledger refuses (spent=%s, %s)', (spent, text) => {
  const f = world(null); f.guard(false); expect(f.puts()).toHaveLength(1);
  const g = world(spent ? [key(), stamp()] : []); writeFileSync(g.path, text); g.guard(false); refused(g, 'state unavailable', text);
});
it('T9: retry suffix decodes unique prefixes, preserves cap detail and catch-up summary, and rejects ambiguity', async () => {
  const { summarizeFastDrain } = await import('../enqueue-on-event.mjs');
  const line = 'mq-same-head-failed: #7747 head cd5288873cfdd764b3d14d544aa88c0f3e375a13 — failed_checks; rerun pending or incomplete; operator must inspect failed jobs before retrying; main run 1';
  expect(safety.mqSameHeadHoldCode(line)).toBe('failed-checks');
  expect(safety.mqSameHeadHoldCode(`mq-same-head-failed: #7747 head ${H} — failed_checks (3 removals on this head); operator must inspect history and enqueue manually; rerun pending or incomplete`)).toBe('failed-checks-cap');
  expect(summarizeFastDrain({ enqueueOutcomes: [{ num: pr, outcome: 'not-enqueued', kind: 'mq-same-head-failed', reason: line }] }, pr)).toBe('not enqueued: mq-same-head-failed: failed-checks');
  // These two prefixes match failed-checks and merge-conflict-not-clean respectively.
  const first = `mq-same-head-failed: #1 head ${H} — failed_checks`, second = `${first}; x — merge_conflict removal and the PR is not CLEAN (DIRTY); not re-enqueuing`;
  expect(safety.mqSameHeadHoldCode(first)).toBe('failed-checks'); expect(safety.mqSameHeadHoldCode(second)).toBe('merge-conflict-not-clean');
  for (const text of [`${second}; y`, 'free text', 'mq-same-head-retry: #1']) expect(safety.mqSameHeadHoldCode(text)).toBe('unclassified');
});
it.each(['won', 'owned', 'throw', 'unknown', 'incomplete', 'incomplete-won', 'label', 'real', 'ready-owned'])(
  'T11: decline exit re-claim route slot and evidence: %s', async mode => {
    const f = world(mode === 'ready-owned' ? [] : [key(), stamp()]), guard = f.guard();
    const refresh = vi.fn(guard.refreshAfterDecline);
    const offered = { ...guard, refreshAfterDecline: refresh };
    if (mode.startsWith('incomplete')) f.evidence.complete = false;
    if (mode === 'real') f.evidence = { complete: true, failedJobs: ['unit'], assertions: ['AssertionError: failed'], testFiles: ['tests/unit.test.mjs'] };
    if (mode === 'label') f.io.readLabels = async () => ({ complete: true, head: H, labels: ['mq-failure-recovery'] });
    const claim = vi.fn(async () => { if (mode === 'throw') throw new Error('unreadable'); return mode === 'unknown' ? {} : { claimed: ['won', 'incomplete-won', 'real'].includes(mode) }; }); f.io.ledger = { claim };
    await f.route(offered);
    expect(f.puts()).toHaveLength(['won', 'owned'].includes(mode) ? 1 : 0);
    if (mode.startsWith('incomplete')) { expect(claim).not.toHaveBeenCalled(); expect(f.lines().some(s => s.includes('re-claim needs complete evidence; no refresh'))).toBe(true); }
    if (mode === 'real') expect(refresh).not.toHaveBeenCalled();
    if (['throw', 'unknown'].includes(mode)) expect(f.lines().some(s => s.includes('route slot unreadable; hold retained'))).toBe(true);
    if (mode === 'ready-owned') expect(f.lines().some(s => s.includes('route slot already owned; no refresh'))).toBe(true);
  });
it('T12: first-claim refresh calls and log are byte-equivalent and have no base reads', () => {
  const f = world([]), guard = f.guard(); f.calls.length = 0; f.log.mockClear();
  guard.refreshAfterDecline({ now: T, phase: 'write' });
  expect(f.calls).toEqual([
    ['pr', 'view', '7747', '--repo', repo, '--json', 'mergeStateStatus,headRefOid,statusCheckRollup'],
    ['pr', 'view', '7747', '--repo', repo, '--json', 'labels,headRefOid'],
    ['api', '-X', 'PUT', `repos/${repo}/pulls/7747/update-branch`, '-f', `expected_head_sha=${H}`],
  ]); expect(f.lines()).toEqual([`mq-same-head-refresh: #7747 head ${H} — update-branch requested`]);
});
it('T13: a new first claim settles for 60 minutes, then permits one re-claim', () => {
  const f = world([]); f.guard(false); expect(JSON.parse(f.bytes())).toContain(stamp(H, T));
  f.now += 5 * MIN; f.guard(false); expect(f.puts()).toHaveLength(1); expect(f.lines().some(s => s.includes('first request settling'))).toBe(true);
  f.now = T + 61 * MIN; f.guard(false); expect(f.puts()).toHaveLength(2);
});
it('T13b: legacy head stamps and settles before a re-claim', () => {
  const f = world([key()]); f.guard(false); expect(f.puts()).toHaveLength(0); expect(JSON.parse(f.bytes())).toContain(stamp(H, T));
  f.now += 61 * MIN; f.guard(false); expect(f.puts()).toHaveLength(1);
});
it.each(['malformed', 'duplicate', 'identical duplicates', 'stamp throw', 'stamp ambiguous'])('T13b: unreadable settle evidence refuses: %s', mode => {
  const f = world([key(), ...(mode === 'malformed' ? [`${key()}~x`] : mode === 'duplicate' ? [stamp(), stamp(H, T)] : mode === 'identical duplicates' ? [stamp(), stamp()] : [])]);
  if (mode === 'stamp throw') f.store.stamp = () => { throw new Error('write refused'); };
  if (mode === 'stamp ambiguous') f.store.stamp = () => null;
  f.guard(false); refused(f, 'state unavailable');
});
it('T13: the store re-checks settling under lock and excludes all minute sidecars from caps', () => {
  const f = world([key(), stamp(H, T), `${key()}^${M2}~0`]), options = { headKey: key(), prPrefix: `${repo}#${pr}@`, perPr: 3 };
  expect(f.store.claim(`${key()}^${M}`, { at: T + 5 * MIN, rearm: options })).toBe('settling');
  expect(f.bytes()).toBe(f.beforeBytes);
  expect(f.store.claim(`${key()}^${M}`, { at: T + 61 * MIN, rearm: options })).toBe(true);
});
