// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as mq from '../drain-queue-safety.mjs';
import { summarizeFastDrain, fastDrainOutcome } from '../enqueue-on-event.mjs';

vi.mock('../policy-cascade.mjs', async importOriginal => {
  const actual = await importOriginal();
  return { ...actual, cascadePolicy: (_name, tool, options) => ({
    ...actual.resolveCascade({ ...options, tool, platform: {}, operatorOverride: {}, envValues: {} }), layered: {},
  }), platformPreference: () => undefined };
});
vi.mock('../settings-files.mjs', async importOriginal => ({
  ...await importOriginal(), readSettings: () => ({}), readDeclaredSettings: () => ({}),
}));
const repo = 'fixture/drain', pr = 7747;
const H = 'a'.repeat(40), O = 'b'.repeat(40), M = 'c'.repeat(40), B = 'd'.repeat(40);
const now = Date.parse('2026-11-01T14:00:00Z');
const timeline = (...nodes) => ({ nodes, hasPreviousPage: false });
const removal = (reason = 'failed_checks', tested = H, oid = M) => ({
  __typename: 'RemovedFromMergeQueueEvent', reason, createdAt: '2026-11-01T13:45:00Z',
  beforeCommit: { oid, parents: { nodes: [{ oid: B }, ...(tested ? [{ oid: tested }] : [])] } },
});
const added = { __typename: 'AddedToMergeQueueEvent' };
const unboundText = 'no commit binding for merge-queue removal; operator must inspect history and enqueue manually';
const operator = '; operator must inspect history and enqueue manually';
const holdLine = (text, head = H, num = pr) => `mq-same-head-failed: #${num} head ${head ?? ''} — ${text}`;
const body = (nodes, errors) => ({ data: { repository: { pullRequest: { timelineItems: {
  nodes, pageInfo: { hasPreviousPage: false },
} } } }, ...(errors === undefined ? {} : { errors }) });
const bindingPath = ['repository', 'pullRequest', 'timelineItems', 'nodes', 0, 'beforeCommit', 'parents'];
const thrown = stdout => Object.assign(new Error('fixture read refused'), { status: 1, stdout });
function fixture(nodes, { rest = {}, answer = body(nodes), mergeState = 'CLEAN', infra = false, head = H } = {}) {
  const log = vi.fn(), calls = [];
  const table = new Map(Object.entries(rest).map(([oid, value]) => [`repos/${repo}/git/commits/${oid}`, value]));
  const exec = vi.fn((file, args, opts) => {
    calls.push({ file, args, opts });
    if (file !== 'gh') throw new Error('unexpected non-gh IO');
    let value;
    if (args.some(a => a.includes('isInMergeQueue'))) value = { data: { repository: { pullRequest: { isInMergeQueue: false, headRefOid: head } } } };
    else if (args.some(a => a.includes('timelineItems'))) value = answer;
    else if (args.includes('mergeStateStatus,headRefOid')) value = { headRefOid: head, mergeStateStatus: mergeState };
    else if (table.has(args[1])) value = table.get(args[1]);
    else if (infra && args[1]?.includes(`/commits/${M}/check-runs?`)) value = { total_count: 1, check_runs: [{ id: 21, name: 'build-linux', status: 'completed', conclusion: 'timed_out', output: { title: '', summary: '' } }] };
    else if (infra && args[1]?.includes('/actions/workflows/ci.yml/runs?')) value = { total_count: 1, workflow_runs: [{ id: 102, conclusion: 'success', status: 'completed', path: '.github/workflows/ci.yml', head_branch: 'main', event: 'push', created_at: '2026-11-01T13:20:00Z', updated_at: '2026-11-01T13:30:00Z' }] };
    else throw new Error(`unexpected fixture read: ${args.join(' ')}`);
    if (value instanceof Error) throw value;
    return typeof value === 'string' ? value : JSON.stringify(value);
  });
  return { exec, log, calls, guard: () => mq.mqSameHeadGuard({ repo, pr, head, exec, log, bindingLog: log, now,
    quarantine: { readList: null }, readFreeze: () => ({ frozen: false }) }),
    reads: () => calls.filter(c => c.args[1]?.startsWith(`repos/${repo}/git/commits/`)),
    bindings: () => log.mock.calls.map(([line]) => line).filter(line => line.startsWith('mq-same-head-binding:')) };
}
const parents = (tested = O, oid = M) => ({ sha: oid, parents: [{ sha: B }, { sha: tested }] });
const decide = (nodes, extra = {}) => mq.decideMqSameHead({ pr, head: H, timeline: timeline(...nodes), ...extra });

describe('same-head stale removal binding (injected GitHub and policy; memory-only fixtures)', () => {
  beforeEach(() => { vi.stubEnv('WE_UNDER_TEST', '1'); vi.useFakeTimers(); vi.setSystemTime(now); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

  it('T1 releases #7747 only on affirmative REST evidence of another head, logging full oids', () => {
    const event = removal('failed_checks', null), f = fixture([event], { rest: { [M]: parents() } });
    expect(f.guard()).toEqual({ hold: false, line: null });
    expect(f.reads()).toHaveLength(1);
    expect(f.reads()[0].args).toEqual(['api', `repos/${repo}/git/commits/${M}`]);
    expect(f.reads()[0].opts).toMatchObject({ timeout: 60000, maxBuffer: 4 * 1024 * 1024 });
    expect(f.bindings()).toEqual([`mq-same-head-binding: #${pr} head ${H} hold=no code=none removals=${M}:${O}:rest:failed_checks`]);
    expect(event.beforeCommit.parents.nodes).toEqual([{ oid: B }]);
  });
  it.each(['string', 'buffer', 'success'])('T2a narrowly accepts a partial binding error (%s) and holds unbound', transport => {
    const answer = body([removal()], [{ path: bindingPath }]);
    const stdout = transport === 'buffer' ? Buffer.from(JSON.stringify(answer)) : JSON.stringify(answer);
    const f = fixture([], { answer: transport === 'success' ? answer : thrown(stdout) });
    expect(mq.readMqTimeline({ repo, pr, exec: f.exec })).toEqual(timeline({ ...removal(), beforeCommit: null, bindingError: true }));
    expect(f.guard().line).toBe(holdLine(unboundText));
    expect(f.guard().code).toBe('removal-unbound');
    expect(f.reads()).toHaveLength(0);
    expect(f.bindings()[0]).toBe(`mq-same-head-binding: #${pr} head ${H} hold=yes code=removal-unbound removals=none:unbound:none:failed_checks`);
  });
  it.each([
    ['merge_conflict', 'removal-unbound', unboundText],
    ['manual', undefined, null],
    ['ci_setup_dead', 'removal-reason-unknown', 'unknown removal reason "ci_setup_dead"; held until classified (event mq-removal-reason-unknown)'],
  ])('T2a+ partial beforeCommit error preserves reason precedence for %s with a CLEAN PR', (reason, code, text) => {
    const f = fixture([], { answer: thrown(JSON.stringify(body([removal(reason)], [{ path: bindingPath }]))), mergeState: 'CLEAN' });
    expect(mq.readMqTimeline({ repo, pr, exec: f.exec })).toEqual(timeline({ ...removal(reason), beforeCommit: null, bindingError: true }));
    const result = f.guard();
    expect(result).toEqual({ hold: code !== undefined, line: text === null ? null : holdLine(text) });
    expect(result.code).toBe(code);
    expect(f.reads()).toHaveLength(0);
  });
  it.each([undefined, []])('T2b+ exit-1 timeline without nonempty GraphQL errors (%j) stays unreadable', errors => {
    const f = fixture([], { answer: thrown(JSON.stringify(body([removal()], errors))) });
    expect(mq.readMqTimeline({ repo, pr, exec: f.exec })).toEqual({ error: 'unreadable merge-queue timeline' });
    const result = f.guard();
    expect(result.line).toBe(holdLine('unreadable merge-queue timeline; inspect timeline before retrying'));
    expect(result.code).toBe('timeline-unreadable');
    expect(f.reads()).toHaveLength(0);
  });
  const badAnswers = [
    body([removal()], [{ path: ['repository', 'pullRequest'] }]), body([removal()], [{}]),
    ...[5, '0', -1, 0.5].map(i => body([removal()], [{ path: [...bindingPath.slice(0, 4), i, 'beforeCommit'] }])),
    ...[null, added].map(node => body([node], [{ path: bindingPath }])),
    body([removal()], [{ path: bindingPath }, { path: ['repository'] }]),
    body([removal()], {}), body([removal()], []), body([removal()], Array(101).fill({ path: bindingPath })),
    ...[undefined, { hasPreviousPage: 'no' }].map(pageInfo => ({ data: { repository: { pullRequest: { timelineItems: { nodes: [removal()], pageInfo } } } }, errors: [{ path: bindingPath }] })),
  ];
  it.each(badAnswers.map((answer, i) => [i, answer]))('T2b malformed partial evidence %s stays unreadable', (_i, answer) => {
    const f = fixture([], { answer: thrown(JSON.stringify(answer)) });
    expect(mq.readMqTimeline({ repo, pr, exec: f.exec })).toHaveProperty('error');
    expect(f.guard().line).toBe(holdLine('unreadable merge-queue timeline; inspect timeline before retrying'));
    expect(f.reads()).toHaveLength(0);
  });
  it.each(['not json', '', 'x'.repeat(4 * 1024 * 1024 + 1), Buffer.alloc(4 * 1024 * 1024 + 1), undefined])('T2b invalid thrown stdout %# stays unreadable', stdout => {
    const f = fixture([], { answer: thrown(stdout) });
    expect(mq.readMqTimeline({ repo, pr, exec: f.exec })).toHaveProperty('error');
    expect(f.guard().hold).toBe(true);
  });
  it.each([{ status: null, signal: 'SIGTERM' }, { status: 1, signal: 'SIGTERM' }, { status: 2 }])('T2b timed-out or non-GraphQL failure %# refuses even complete stdout', failure => {
    const f = fixture([], { answer: Object.assign(thrown(JSON.stringify(body([]))), failure) });
    expect(mq.readMqTimeline({ repo, pr, exec: f.exec })).toHaveProperty('error');
    expect(f.guard().hold).toBe(true);
  });
  it('T3 binds before judging unknown reasons; same-head and unknown binding retain the literal hold', () => {
    expect(decide([removal('ci_setup_dead', O)])).toEqual({ hold: false, line: null });
    for (const tested of [H, null]) {
      const f = fixture([removal('ci_setup_dead', tested)], { rest: { [M]: thrown() } });
      expect(f.guard().line).toBe(holdLine('unknown removal reason "ci_setup_dead"; held until classified (event mq-removal-reason-unknown)'));
    }
  });
  it('T4a old conflicts neither count nor read merge state; T4b same-head conflicts still hold', () => {
    const f = fixture(Array.from({ length: 3 }, () => removal('merge_conflict', O)));
    expect(f.guard().hold).toBe(false);
    expect(f.calls.some(c => c.args.includes('mergeStateStatus,headRefOid'))).toBe(false);
    expect(decide(Array.from({ length: 3 }, () => removal('merge_conflict'))).line).toBe(holdLine(`repeated merge_conflict ejection (3 times)${operator}`));
    expect(fixture([removal('merge_conflict')], { mergeState: 'BLOCKED' }).guard().line).toBe(holdLine('merge_conflict removal and the PR is not CLEAN (BLOCKED); not re-enqueuing'));
  });
  const inconclusive = [thrown(), 'not json', parents(O, O), { sha: M, parents: [{ sha: O }] },
    { sha: M, parents: [{ sha: B }, { sha: O }, { sha: H }] }, parents('zz'), { sha: M, parents: [{ sha: 'zz' }, { sha: O }] }];
  it.each(inconclusive.map((answer, i) => [i, answer]))('T5/T9/T11 inconclusive REST binding %s preserves the literal hold', (_i, answer) => {
    const event = removal('failed_checks', null), f = fixture([event], { rest: { [M]: answer } });
    expect(f.guard().line).toBe(holdLine(unboundText));
    expect(decide([event]).line).toBe(holdLine(unboundText));
  });
  it('T5 null beforeCommit stays unbound without any REST read', () => {
    const f = fixture([{ ...removal(), beforeCommit: null }]);
    expect(f.guard().line).toBe(holdLine(unboundText)); expect(f.reads()).toHaveLength(0);
  });
  it.each([true, false])('T6/T9/T11 one bound timeline reaches retry readers and confirmation (infra=%s)', infra => {
    const normal = fixture([removal()], { infra }).guard();
    const restored = fixture([removal('failed_checks', null)], { infra, rest: { [M]: parents(H) } }).guard();
    for (const key of ['hold', 'line', 'cause', 'routeOffered']) expect(restored[key]).toEqual(normal[key]);
    expect(normal.line).toBe(infra ? `mq-same-head-retry: #${pr} head ${H} — failed_checks infra retry 1/2 (main green, PR CLEAN, infra); main run 102; failed check(s): build-linux` : holdLine('failed_checks'));
    const pushed = { __typename: 'HeadRefForcePushedEvent', beforeCommit: { oid: H }, afterCommit: { oid: O } };
    expect(decide([removal(), pushed, { ...pushed, afterCommit: { oid: H } }]).line).toBe(holdLine('failed_checks'));
  });
  it('T7 lazy reads, duplicate M de-duplication, and the ten-commit limit all fail closed', () => {
    for (const nodes of [[removal('ci_failure', O)], [removal('manual', null), removal('merged', null)]]) {
      const f = fixture(nodes); f.guard(); expect(f.reads()).toHaveLength(0);
    }
    const duplicate = fixture([removal('failed_checks', null), removal('failed_checks', null)], { rest: { [M]: parents() } });
    expect(duplicate.guard().hold).toBe(false); expect(duplicate.reads()).toHaveLength(1);
    const ids = Array.from({ length: 11 }, (_, i) => (i + 1).toString(16).padStart(40, '0'));
    const f = fixture(ids.map(id => removal('failed_checks', null, id)), { rest: Object.fromEntries(ids.map(id => [id, parents(O, id)])) });
    expect(f.guard().line).toBe(holdLine(unboundText)); expect(f.reads()).toHaveLength(10);
    expect(f.bindings()).toEqual([`mq-same-head-binding: #${pr} head ${H} hold=yes code=removal-unbound removals=${ids.map((id, i) => `${id}:${i < 10 ? O : 'unbound'}:${i < 10 ? 'rest' : 'none'}:failed_checks`).join(',')}`]);
  });
  it.each([
    ['infra', 'failed_checks infra retry 1/2 (main green, PR CLEAN, infra)'],
    ['rerun-green', 'failed_checks infra retry 1/2 (main green, PR CLEAN, rerun-green — rerun-confirmed flake)'],
    ['quarantined', 'failed_checks quarantine retry 1/1 (every failing test quarantined, PR CLEAN)'],
  ])('T8 same-head %s preserves the literal retry text', (infra, reason) => {
    expect(decide([removal()], { retryEvidence: { infra, mainGreen: true, mergeState: 'CLEAN' } }).line).toBe(`mq-same-head-retry: #${pr} head ${H} — ${reason}`);
  });
  it('T10 logs at most twenty sanitized entries and no line for manual-only history', () => {
    const f = fixture(Array.from({ length: 25 }, () => removal('ci_\u0000dead', O)));
    expect(f.guard().hold).toBe(false);
    expect(f.bindings()).toEqual([`mq-same-head-binding: #${pr} head ${H} hold=no code=none removals=${Array(20).fill(`${M}:${O}:timeline:ci_ dead`).join(',')},+5 more`]);
    const manual = fixture([removal('manual')]); manual.guard(); expect(manual.bindings()).toEqual([]);
  });
  it('T12 all twenty-two hold sites have distinct non-enumerable codes and unchanged decodable text', () => {
    const cases = [
      ['head-invalid', 'missing or invalid head', [], { head: undefined }],
      ['timeline-unreadable', 'unreadable merge-queue timeline; inspect timeline before retrying', [], { timeline: {} }],
      ['timeline-truncated', 'incomplete timeline at 100-event cap; operator must inspect full history before retrying', [], { timeline: { nodes: [], hasPreviousPage: true } }],
      ['event-unreadable', 'unreadable merge-queue event', [null]],
      ['removal-reason-unknown', 'unknown removal reason "new"; held until classified (event mq-removal-reason-unknown)', [removal('new')]],
      ['removal-unbound', unboundText, [removal('failed_checks', null)]],
      ['removal-other-failure', 'ci_failure', [removal('ci_failure')]],
      ['cancel-bound-invalid', `invalid cancellation retry bound${operator}`, [], { retryEvidence: { infra: 'cancelled-regroup', mqCancelledRetryMax: 3 } }],
      ['cancel-retries-spent', `failed_checks (cancelled/regroup retries already spent: 2/2)${operator}`, [removal(), added, added], { retryEvidence: { infra: 'cancelled-regroup' } }],
      ['failed-checks-cap', `failed_checks (3 removals on this head)${operator}`, [removal(), removal(), removal()]],
      ['infra-retries-spent', `failed_checks (the two infrastructure retries were already spent)${operator}`, [removal(), added, added]],
      ['exact-test-missing', `failed_checks (exact-test proof missing, unreadable or incomplete)${operator}`, [removal(), added, removal()]],
      ['requeued-without-evidence', `failed_checks (re-queued after the failed removal without retry evidence)${operator}`, [removal(), added]],
      ['failed-checks', 'failed_checks', [removal()]],
      ['merge-conflict-repeated', `repeated merge_conflict ejection (3 times)${operator}`, Array(3).fill(removal('merge_conflict'))],
      ['merge-conflict-not-clean', 'merge_conflict removal and the PR is not CLEAN (unknown); not re-enqueuing', [removal('merge_conflict')]],
    ];
    const codes = [];
    const timedOut = (over = {}) => ({ history: { ok: true, entries: [M], adds: 0, cap: 1 },
      runs: { [M]: { state: 'read', rows: [] } }, mergeState: 'CLEAN', mainGreen: true, ...over });
    for (const [code, evidence] of [
      ['timed-out-history', timedOut({ history: { ok: false, detail: 'cap reached: 2/2 re-queues on this head; operator must inspect history' } })],
      ['timed-out-run-evidence', timedOut({ runs: {} })],
      ['timed-out-not-clean', timedOut({ mergeState: 'UNSTABLE' })],
      ['timed-out-main-not-green', timedOut({ mainGreen: false })],
      ['timed-out-release-held', timedOut()],
    ]) {
      const result = decide([removal('checks_timed_out')], { retryEvidence: { timedOut: evidence }, mergeState: evidence.mergeState });
      expect(result.hold).toBe(true); expect(result.code).toBe(code);
      if (code === 'timed-out-release-held') expect(result.line).toBe(holdLine('checks_timed_out retry gates passed; release not yet authorized'));
      expect(Object.keys(result)).toEqual(['hold', 'line']);
      expect(mq.mqSameHeadHoldCode(result.line)).toBe(code);
      codes.push(result.code);
    }
    for (const [code, reason, nodes, extra] of cases) {
      const result = decide(nodes, extra); codes.push(result.code);
      expect(result.line).toBe(holdLine(reason, code === 'head-invalid' ? '' : H));
      expect(result.code).toBe(code); expect(Object.keys(result)).toEqual(['hold', 'line']);
      expect(mq.mqSameHeadHoldCode(result.line)).toBe(code);
    }
    const queue = fixture([], { head: 'bad' }).guard(); codes.push(queue.code);
    expect(queue.line).toBe(holdLine('unreadable or mismatched live merge-queue state; inspect queue before retrying', 'bad'));
    expect(mq.mqSameHeadHoldCode(queue.line)).toBe('queue-state-unreadable');
    expect(new Set(codes).size).toBe(22); expect([...mq.MQ_SAME_HEAD_HOLD_CODES].sort()).toEqual(codes.sort());
    expect(Object.isFrozen(mq.MQ_SAME_HEAD_HOLD_CODES)).toBe(true);
    for (const head of ['ab cd', 'a\u0000b', '']) {
      const result = decide([], { head });
      expect(result.line).toBe(holdLine('missing or invalid head', head.replace('\u0000', ' ')));
      expect(mq.mqSameHeadHoldCode(result.line)).toBe('head-invalid');
    }
    for (const line of ['free text', '', holdLine('unknown remainder'), holdLine('failed_checks trailing child text')]) expect(mq.mqSameHeadHoldCode(line)).toBe('unclassified');
  });
  it('T13 catch-up prints only a closed code, preserving other kinds and outcome classification', () => {
    for (const [kind, reason, suffix] of [['mq-same-head-failed', holdLine(unboundText), ' removal-unbound'],
      ['mq-same-head-failed', '<script>rm -rf', ' unclassified'], ['mq-same-head-failed', undefined, ' unclassified'], ['red-team-pending', 'secret child text', '']]) {
      const summary = summarizeFastDrain({ enqueueOutcomes: [{ num: pr, outcome: 'not-enqueued', kind, reason }] }, pr);
      expect(summary).toBe(`not enqueued: ${kind}:${suffix}`);
      expect(fastDrainOutcome({ summary })).toBe('not-enqueued');
    }
  });
});
