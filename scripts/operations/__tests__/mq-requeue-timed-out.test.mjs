// @vitest-environment node
// S1 pure declaration contract. S2 owns transport validation, terminal IO and sink races.
import { describe, expect, it, vi } from 'vitest';
vi.mock('../../lib/marker-authorship.mjs', async (original) => ({
  ...await original(), OPERATOR_LOGINS: ['chalbert', 'another-operator'],
}));
import {
  MQ_REQUEUE_OP, MQ_REQUEUE_EFFECT, MQ_REQUEUE_MARKER, MQ_REQUEUE_CAP,
  evaluateTimedOutHistory, evaluateRequeueGates, planMqRequeue, sameAuthorization,
  neutralizeText, buildRequeueComment, renderRequeueVerdict, finishRequeueOutcome, mqRequeueOperation,
} from '../mq-requeue-timed-out.mjs';
import { evaluateLandGates } from '../land-human-only.mjs';
import { REVIEW_AUTH_FLOOR } from '../../lib/protected-path-floor.mjs';

const repo = 'o/r';
const head = '65bc0560' + 'a'.repeat(32);
const entry = '9a49e123' + 'b'.repeat(32);
const otherHead = 'c'.repeat(40);
const otherEntry = 'd'.repeat(40);
const thirdEntry = 'e'.repeat(40);
const removal = (reason = 'checks_timed_out', bound = head, oid = entry) => ({
  __typename: 'RemovedFromMergeQueueEvent', reason, createdAt: '2026-12-09T20:00:00Z',
  beforeCommit: { oid, parents: { nodes: [{ oid: 'f'.repeat(40) }, { oid: bound }] } },
});
const add = () => ({ __typename: 'AddedToMergeQueueEvent', createdAt: '2026-12-09T20:01:00Z' });
const timeline = (...nodes) => ({ nodes, hasPreviousPage: false });
const read = (over = {}) => ({
  source: { head: otherHead, dirty: false, paths: [] },
  repo, number: 7526, head, defaultBranch: 'main', nodeId: 'PR_7526',
  pr: { state: 'OPEN', isDraft: false, baseRefName: 'main', mergeable: 'MERGEABLE', mergeStateStatus: 'UNSTABLE' },
  operatorLogin: 'chalbert', credentialError: null, inMergeQueue: false, queueError: null,
  surface: { hold: false, humanOnly: false, paths: [] }, labelPresent: true, labels: ['ready-to-merge'],
  gateRows: [{ id: 'candidate-label', status: 'pass', reason: 'ok' },
    { id: 'mergeable', status: 'queue', reason: 'queue-owned' },
    { id: 'pass-cap', status: 'enqueue', reason: 'enqueue-owned' }], gateRowsError: null,
  requiredChecks: { names: ['merge-gate', 'test'], allowed: true, affected: [] },
  timeline: timeline(removal()), runs: { [entry]: { state: 'read', rows: [] } },
  redTeam: { checkOk: true, publicationHold: null, holdReason: null },
  cardGroup: { unreadable: false, hold: null }, bornAs: { ok: true }, planToken: 'process-local-token',
  ...over,
});
const input = (over = {}) => ({ repo, pr: 7526, actor: 'chalbert', channel: 'terminal',
  reason: 'Re-queue the timed-out entry after inspection', 'dry-run': false, ...over });
const plan = (over = {}, instruction = {}) => planMqRequeue(read(over), input(instruction));
const history = (...nodes) => evaluateTimedOutHistory({ timeline: timeline(...nodes), head, pr: 7526 });
const gateIds = ['source-tree', 'operator-credential', 'merge-queue-state', 'open-on-default-branch', 'drain-gates',
  'required-checks-green', 'not-conflicting', 'no-policy-skips', 'not-human-only-surface', 'ready-to-merge-present',
  'label-holds', 'not-queued', 'timeline', 'merge-group-runs', 'red-team-admission', 'card-group', 'bornas-identity', 'cap'];

// Check both the row and the thrown diagnostic: forcing any individual gate ok must fail its named test.
function refuses(over, id) {
  const r = read(over);
  const rows = evaluateRequeueGates(r);
  expect(rows.find((g) => g.id === id)).toMatchObject({ id, ok: false, detail: expect.any(String) });
  const failed = rows.filter((g) => !g.ok);
  expect(failed.length).toBeGreaterThan(0);
  expect(() => planMqRequeue(r, input())).toThrow(
    `mq-requeue-timed-out refuses ${repo}#7526 at ${head.slice(0, 9)}:\n`
      + failed.map((g) => `  ✗ ${g.id}: ${g.detail}`).join('\n'));
}

describe('mq-requeue-timed-out — S1 plan and independent gate refusals', () => {
  it('R1 #7526 UNSTABLE passes with zero runs, four pinned steps and cap 1/2', () => {
    expect([MQ_REQUEUE_OP, MQ_REQUEUE_EFFECT, MQ_REQUEUE_MARKER, MQ_REQUEUE_CAP]).toEqual([
      'mq-requeue-timed-out', 'github.mq-requeue-timed-out', '<!-- mq-requeue-timed-out -->', 2]);
    const v = plan();
    expect(v).toMatchObject({ repo, pr: 7526, head, actor: 'chalbert', operatorLogin: 'chalbert',
      channel: input().channel, reason: input().reason, dryRun: false, cap: 1, entries: [entry],
      planToken: 'process-local-token', summary: expect.any(String) });
    expect(v.gates.map((g) => g.id)).toEqual(gateIds);
    expect(v.gates.every((g) => g.ok === true && typeof g.detail === 'string')).toBe(true);
    expect(v.plan).toEqual([`confirm 7526 ${head.slice(0, 12)} on the terminal`,
      `enqueue ${repo}#7526 expectedHeadOid=${head} as chalbert`, 'verify isInMergeQueue',
      'comment on the PR (marker, cap 1/2)']);
  });
  it('reuses the six land-reader rows unchanged and in order', () => {
    const r = read();
    expect(evaluateRequeueGates(r).slice(1, 7)).toEqual([
      'operator-credential', 'merge-queue-state', 'open-on-default-branch',
      'drain-gates', 'required-checks-green', 'not-conflicting',
    ]
      .map((id) => evaluateLandGates(r).find((g) => g.id === id)));
  });
  it('R2 rejects a non-operator actor (M10)', () => {
    expect(() => plan({}, { actor: 'someone-else' })).toThrow(/registered operator login/);
  });
  it('R3 binds an allowlisted actor to the resolved credential (M11)', () => {
    expect(() => plan({ operatorLogin: 'another-operator' })).toThrow(/operator-credential:.*actor.*credential/i);
  });
  it.each([
    ['missing', { operatorLogin: null, credentialError: 'no stored login' }],
    ['not an operator', { operatorLogin: null }],
    ['read failed', { credentialError: 'credential read failed' }],
  ])('R4 operator-credential refuses %s (M3)', (_name, over) => refuses(over, 'operator-credential'));
  it.each(['', '  ', '\n'])('R5 refuses blank reason %j (M12)', (reason) => {
    expect(() => plan({}, { reason })).toThrow(/--reason is required/);
  });
  it.each(['a\nb', 'a\rb', '', '  '])('R6 refuses channel %j (M13)', (channel) => {
    expect(() => plan({}, { channel })).toThrow(/--channel is required.*one line/);
  });
  it.each([
    ['closed', { state: 'CLOSED' }], ['draft', { isDraft: true }], ['non-default base', { baseRefName: 'release' }],
  ])('R7 open-on-default-branch refuses %s (M16)', (_name, pr) =>
    refuses({ pr: { ...read().pr, ...pr } }, 'open-on-default-branch'));
  it('R8 merge-queue-state refuses unreadable state (M15)', () =>
    refuses({ queueError: 'snapshot unreadable' }, 'merge-queue-state'));
  it('R9 not-queued refuses already queued instead of a successful no-op (M22)', () =>
    refuses({ inMergeQueue: true }, 'not-queued'));
  it.each([
    ['hold', { gateRows: [{ id: 'ledger', status: 'hold', reason: 'blocked' }] }],
    ['fail-closed', { gateRows: [{ id: 'ledger', status: 'fail-closed', reason: 'unreadable' }] }],
    ['unreadable', { gateRows: null, gateRowsError: 'read failed' }],
  ])('R10 drain-gates refuses %s (M17)', (_name, over) => refuses(over, 'drain-gates'));
  it('R37 a terminal escape in a drain gate detail is stripped from the thrown refusal (M69)', () => {
    let message = '';
    try { plan({ gateRows: [{ id: 'ledger', status: 'hold', reason: 'bad\u001b[2Jwipe\u009b\u0007' }] }); } catch (e) { message = e.message; }
    expect(message).toMatch(/✗ drain-gates: .*ledger hold: bad/);
    expect(message).not.toMatch(/[\u001b\u009b\u0007]/);
  });
  it.each([
    ['red', { names: ['test'], allowed: false, affected: [{ name: 'test', reason: 'failure' }] }],
    ['pending', { names: ['test'], allowed: false, affected: [{ name: 'test', reason: 'pending' }] }],
    ['set missing', { names: null, allowed: false, affected: [] }],
  ])('R11 required-checks-green refuses %s (M5)', (_name, requiredChecks) =>
    refuses({ requiredChecks }, 'required-checks-green'));
  it.each(['', 'a'.repeat(39), head.toUpperCase()])('R12 refuses non-lowercase-40-hex head %j (M14)', (badHead) => {
    expect(() => plan({ head: badHead })).toThrow(/head/i);
  });
  it.each([
    ['CONFLICTING', { mergeable: 'CONFLICTING' }], ['DIRTY', { mergeStateStatus: 'DIRTY' }],
    ['UNKNOWN', { mergeStateStatus: 'UNKNOWN' }],
  ])('R13 not-conflicting refuses %s (M18)', (_name, pr) =>
    refuses({ pr: { ...read().pr, ...pr } }, 'not-conflicting'));
  it.each([
    ['workflow', { hold: true, humanOnly: true, paths: ['.github/workflows/test.yml'] }],
    ['action', { hold: true, humanOnly: true, paths: ['.github/actions/test/action.yml'] }],
    ['unreadable', { hold: true, humanOnly: false, error: 'change list unreadable' }],
  ])('R14 not-human-only-surface refuses %s (M19)', (_name, surface) => {
    refuses({ surface }, 'not-human-only-surface');
    expect(evaluateRequeueGates(read({ surface })).find((g) => g.id === 'not-human-only-surface').detail)
      .toMatch(surface.error ? /unreadable/ : /land-human-only/);
  });
  it('R15 ready-to-merge-present refuses absent label even if drain would add it (M20)', () =>
    refuses({ labelPresent: false, labelDecision: { label: true } }, 'ready-to-merge-present'));
  it.each(['review:changes', 'red-team:blocked'])('R16 label-holds refuses %s (M21)', (label) =>
    refuses({ labels: ['ready-to-merge', label] }, 'label-holds'));
  it('label-holds fails closed on unreadable labels', () => refuses({ labels: null }, 'label-holds'));
});

describe('mq-requeue-timed-out — bound history', () => {
  it.each([
    ['error', { error: 'timeline failed' }], ['truncated', { nodes: [removal()], hasPreviousPage: true }],
    ['null node', timeline(removal(), null)], ['unknown node', timeline(removal(), { __typename: 'MysteryEvent' })],
    ['missing nodes', { hasPreviousPage: false }],
  ])('R17 timeline refuses %s (M23)', (_name, value) => refuses({ timeline: value }, 'timeline'));
  it.each(['failed_checks', 'ci_failure', 'branch_protection_failure', 'invalid_merge_commit', 'foo', ''])
  ('R18 timeline refuses same-head reason %j next to a timeout (M7)', (reason) => {
    refuses({ timeline: timeline(removal(), removal(reason)) }, 'timeline');
    expect(history(removal(), removal(reason)).detail).toContain(JSON.stringify(reason));
  });
  it('removal diagnostics normalize and JSON-quote reasons cut to 40 characters', () => {
    const reason = ' X"\n' + 'Z'.repeat(60);
    expect(history(removal(), removal(reason)).detail).toContain(JSON.stringify(reason.trim().toLowerCase().slice(0, 40)));
  });
  it('R19 timeline refuses unbound non-manual removal (M24)', () => {
    const unbound = { ...removal('merge_conflict'), beforeCommit: null };
    refuses({ timeline: timeline(removal(), unbound) }, 'timeline');
  });
  it('R20 timeline ignores older-head timeouts and requires a current-head timeout (M6)', () => {
    refuses({ timeline: timeline(removal('checks_timed_out', otherHead)) }, 'timeline');
    expect(history(removal('checks_timed_out', otherHead)).detail).toContain(`no checks_timed_out removal bound to ${head.slice(0, 12)}`);
  });
  it('binds to the second parent rather than the first', () => {
    const wrong = removal('checks_timed_out', otherHead);
    wrong.beforeCommit.parents.nodes[0].oid = head;
    refuses({ timeline: timeline(wrong) }, 'timeline');
  });
  it('normalizes removal reasons and bound parent oids', () => {
    expect(history(removal(' CHECKS_TIMED_OUT ', head.toUpperCase()))).toMatchObject({ ok: true, adds: 0, cap: 1, entries: [entry] });
  });
  it.each(['manual', 'merged', 'merge_conflict'])('permits same-head %s alongside a timeout', (reason) => {
    expect(history(removal(), removal(reason)).ok).toBe(true);
  });
  it('ignores older-head failures, permits unbound manual and skips force-push nodes', () => {
    expect(history({ ...removal('manual'), beforeCommit: null }, removal('failed_checks', otherHead),
      removal(), { __typename: 'HeadRefForcePushedEvent' }).ok).toBe(true);
  });
  it('R21 one add after FIRST timeout passes at cap 2/2 (M8)', () => {
    const t = timeline(add(), removal(), add(), removal('checks_timed_out', head, otherEntry));
    const v = plan({ timeline: t, runs: { ...read().runs, [otherEntry]: { state: 'read', rows: [] } } });
    expect(v.cap).toBe(2);
    expect(v.plan[3]).toContain('cap 2/2');
    expect(evaluateTimedOutHistory({ timeline: t, head, pr: 7526 })).toMatchObject({ ok: true, adds: 1, cap: 2 });
  });
  it('R21 cap refuses two adds even with a newer timeout (third use; M8)', () => {
    const t = timeline(removal(), add(), removal(), add(), removal());
    refuses({ timeline: t }, 'cap');
    expect(evaluateTimedOutHistory({ timeline: t, head, pr: 7526 })).toMatchObject({ ok: false, adds: 2 });
    expect(evaluateTimedOutHistory({ timeline: t, head, pr: 7526 }).detail).toContain('cap reached: 2/2');
  });
  it('R22 timeline refuses a newest add despite an unused cap (M25)', () =>
    refuses({ timeline: timeline(removal(), add(), { __typename: 'HeadRefForcePushedEvent' }) }, 'timeline'));
  it.each(['', 'a'.repeat(39), null])('timeline refuses malformed entry oid %j', (oid) =>
    refuses({ timeline: timeline(removal('checks_timed_out', head, oid)) }, 'timeline'));
  it('R32 timeline refuses three entries with only one add; operator must inspect history (M29)', () => {
    const t = timeline(removal(), add(), removal('checks_timed_out', head, otherEntry), removal('checks_timed_out', head, thirdEntry));
    refuses({ timeline: t }, 'timeline');
    expect(evaluateTimedOutHistory({ timeline: t, head, pr: 7526 }).ok).toBe(false);
  });
});

describe('mq-requeue-timed-out — merge-group run evidence', () => {
  // R23 wire validation is S2's job. Each rejected response reaches S1 as exactly this unreadable state.
  it.each(['total_count mismatch', 'duplicate id', 'event: push', 'wrong head_sha', 'head_branch: pr-75260-'])
  ('R23 merge-group-runs refuses unreadable list: %s (M26/M27 reader handoff)', () =>
    refuses({ runs: { [entry]: { state: 'unreadable' } } }, 'merge-group-runs'));
  it('merge-group-runs refuses a missing entry read', () => refuses({ runs: {} }, 'merge-group-runs'));
  it.each([
    ['failure', { status: 'completed', conclusion: 'failure' }],
    ['cancelled', { status: 'completed', conclusion: 'cancelled' }],
    ['timed_out', { status: 'completed', conclusion: 'timed_out' }],
    ['in_progress', { status: 'in_progress', conclusion: null }],
    ['startup_failure', { status: 'completed', conclusion: 'startup_failure' }],
    ['action_required', { status: 'completed', conclusion: 'action_required' }],
    ['stale', { status: 'completed', conclusion: 'stale' }],
    ['missing conclusion', { status: 'completed' }],
    ['running despite success conclusion', { status: 'in_progress', conclusion: 'success' }],
  ])('R24 merge-group-runs refuses %s (M28)', (_name, row) =>
    refuses({ runs: { [entry]: { state: 'read', rows: [row] } } }, 'merge-group-runs'));
  it.each(['success', 'skipped', 'neutral'])('accepts completed %s', (conclusion) => {
    expect(plan({ runs: { [entry]: { state: 'read', rows: [{ status: 'completed', conclusion }] } } }).gates.every((g) => g.ok)).toBe(true);
  });
  it('checks every entry instead of only the first', () => {
    refuses({ timeline: timeline(removal(), removal('checks_timed_out', head, otherEntry)),
      runs: { ...read().runs, [otherEntry]: { state: 'unreadable' } } }, 'merge-group-runs');
  });
  it('prints unknown conclusions as other rather than untrusted run text', () => {
    const rows = evaluateRequeueGates(read({ runs: { [entry]: { state: 'read', rows: [
      { status: 'completed', conclusion: 'UNTRUSTED_CONCLUSION' }, { status: 'completed', conclusion: 'failure' },
    ] } } }));
    const detail = rows.find((g) => g.id === 'merge-group-runs').detail;
    expect(detail).toMatch(/other/);
    expect(detail).toMatch(/failure/);
    expect(detail).not.toContain('UNTRUSTED_CONCLUSION');
  });
});

describe('mq-requeue-timed-out — drain admission parity', () => {
  it.each([
    ['check fact not ok', { checkOk: false }], ['publication hold', { publicationHold: 'same-head publication held' }],
    ['confirmed-break comment with green check', { holdReason: 'confirmed-break on this head' }],
    ['read threw', { holdReason: undefined }],
  ])('R28 red-team-admission refuses %s (M31)', (_name, redTeam) =>
    refuses({ redTeam: { ...read().redTeam, ...redTeam } }, 'red-team-admission'));
  it('R29 red-team-admission refuses failed fact despite a drain-scan passing row (M31)', () => {
    refuses({ gateRows: [{ id: 'red-team', status: 'pass', reason: 'redTeamGate.source=drain-scan' }],
      redTeam: { ...read().redTeam, checkOk: false } }, 'red-team-admission');
  });
  it.each([
    ['hold', { unreadable: false, hold: 'open card-group reservation' }], ['state unreadable', { unreadable: true, hold: null }],
  ])('R30 card-group refuses %s (M32)', (_name, cardGroup) => refuses({ cardGroup }, 'card-group'));
  it.each([
    ['collision', { ok: false }], ['error', { ok: false, error: 'identity read failed' }],
    ['error alongside ok', { ok: true, error: 'incomplete identity read' }],
  ])('R31 bornas-identity refuses %s (M33)', (_name, bornAs) => refuses({ bornAs }, 'bornas-identity'));
  it.each([
    ['red-team-admission', { redTeam: undefined }], ['card-group', { cardGroup: undefined }],
    ['bornas-identity', { bornAs: undefined }],
  ])('%s refuses missing admission facts', (id, over) => refuses(over, id));
});

describe('mq-requeue-timed-out — authorization, declaration and output', () => {
  it.each([
    ['repo', { repo: 'other/repo' }], ['pr', { pr: 7527 }], ['head', { head: otherHead }],
    ['actor', { actor: 'another-operator' }], ['operator login', { operatorLogin: 'another-operator' }],
    ['cap', { cap: 2 }], ['failed fresh gate', { gates: [{ id: 'label-holds', ok: false, detail: 'held' }] }],
  ])('R33 sameAuthorization refuses changed %s', (_name, over) => {
    const saved = plan();
    expect(sameAuthorization(saved, { ...saved, ...over })).toBe(false);
  });
  it('sameAuthorization accepts identical authorized plans despite a new process-local token', () => {
    const saved = plan();
    expect(sameAuthorization(saved, { ...saved, planToken: 'fresh-token' })).toBe(true);
  });
  it.each(gateIds)('sameAuthorization checks fresh %s even after earlier passing rows', (id) => {
    const saved = plan();
    expect(sameAuthorization(saved, { ...saved, gates: saved.gates.map((g) => g.id === id ? { ...g, ok: false } : g) })).toBe(false);
  });
  it('R25 dry-run declares zero effects; live declares exactly one non-idempotent effect (M30)', () => {
    const reader = vi.fn(() => read());
    const op = mqRequeueOperation({ readRequeueContext: reader });
    expect(op.steps.map(({ name, step }) => [name, step.kind])).toEqual([
      ['read', 'compute'], ['plan', 'compute'], ['write', 'effect']]);
    const steps = Object.fromEntries(op.steps.map(({ name, step }) => [name, step]));
    expect(steps.read.fn({ input: input() })).toEqual(read());
    expect(reader).toHaveBeenCalledTimes(1);
    expect(reader).toHaveBeenCalledWith({ repo, pr: 7526, actor: 'chalbert' });
    const v = steps.plan.fn({ input: input(), findings: { read: read() } });
    expect(v).toEqual(plan());
    expect(steps.write.effects({ verdict: plan({}, { 'dry-run': true }) })).toEqual([]);
    expect(steps.write.effects({ verdict: v })).toEqual([
      { type: MQ_REQUEUE_EFFECT, idempotent: false, payload: { verdict: v } },
    ]);
  });
  it('requires an injected reader rather than defaulting to live IO', () => {
    expect(() => mqRequeueOperation()).toThrow(/readRequeueContext/);
  });
  it('R26 comment records marker, actor, credential, instruction, head, entry and run count', () => {
    const body = buildRequeueComment(plan(), { queued: true });
    expect(body.split('\n')[0]).toBe(MQ_REQUEUE_MARKER);
    for (const value of ['chalbert', input().channel, input().reason, head, entry.slice(0, 12), '1/2']) expect(body).toContain(value);
    expect(body).toMatch(/0\s+(?:merge-group\s+)?runs|runs\s*[:=]\s*0/i);
    expect(body).toMatch(/(?:15:00|3:00).*\b(?:ET|EST)\b/);
    expect(body).toMatch(/queued/);
  });
  it('renderRequeueVerdict prints every gate, all four plan steps and cap', () => {
    const v = plan();
    const lines = renderRequeueVerdict(v);
    expect(Array.isArray(lines)).toBe(true);
    for (const g of v.gates) expect(lines).toContain(`  ✓ ${g.id}: ${g.detail}`);
    for (const step of v.plan) expect(lines.join('\n')).toContain(step);
    expect(lines.join('\n')).toContain('1/2');
  });
  it('finishRequeueOutcome prints the dry-run verdict and says nothing was written', () => {
    const v = plan({}, { 'dry-run': true });
    const out = finishRequeueOutcome({ run: { verdict: v, effects: [] }, code: 0, lines: ['finished'] });
    expect(out.code).toBe(0);
    const text = out.lines.join('\n');
    for (const g of v.gates) expect(text).toContain(`✓ ${g.id}: ${g.detail}`);
    expect(text).toMatch(/nothing (?:was )?written/i);
    expect(text).toContain('finished');
  });
  it('REVIEW_AUTH_FLOOR protects the operation and its IO/CLI halves', () => {
    expect(REVIEW_AUTH_FLOOR).toContain('scripts/operations/mq-requeue-timed-out*');
  });
  it('R33 sameAuthorization binds sourceHead (M64)', () => {
    const saved = plan();
    expect(saved.sourceHead).toBe(otherHead);
    expect(sameAuthorization(saved, { ...saved, sourceHead: thirdEntry })).toBe(false);
  });
  it.each([
    ['dirty', { head: otherHead, dirty: true, paths: ['a.mjs'] }],
    ['unreadable', { error: 'source tree unreadable; inspect the checkout and re-run' }],
    ['bad head', { head: 'a'.repeat(39), dirty: false }],
    ['uppercase head', { head: otherHead.toUpperCase(), dirty: false }],
    ['missing', undefined],
  ])('R34 source-tree refuses %s (M48)', (_name, source) => refuses({ source }, 'source-tree'));
  it('R34 source-tree prints the full checkout HEAD and clean or dirty path count', () => {
    expect(plan().gates[0]).toEqual({ id: 'source-tree', ok: true, detail: `${otherHead} clean` });
    const source = { head: otherHead, dirty: true, paths: ['a.mjs', 'b.mjs'] };
    expect(evaluateRequeueGates(read({ source }))[0].detail).toBe(`${otherHead} dirty (2 paths)`);
    refuses({ source: { ...source, dirty: false, error: 'source read failed' } }, 'source-tree');
  });
  it('R35 no-policy-skips refuses a skipped drain gate and names it (M49)', () => {
    const over = { gateRows: [{ id: 'ledger', status: 'skipped-by-policy', reason: 'drain-direct' }] };
    refuses(over, 'no-policy-skips');
    expect(evaluateRequeueGates(read(over)).find(g => g.id === 'no-policy-skips').detail).toContain('ledger');
  });
  it('R36 timeline refuses an uppercase entry commit (M55)', () => {
    refuses({ timeline: timeline(removal('checks_timed_out', head, entry.toUpperCase())) }, 'timeline');
  });
  it.each(['\u001b[2J', '\u001b]0;title\u0007', '\u001b]0;title\u001b\\', '\u001b7', '\u009b31m', '\r', '\n  ✓ forged: pass'])
  ('R37 terminal rendering and refusal keep each gate on one line: %j (M61/M69)', hostile => {
    const v = plan();
    const detail = `before${hostile}after`;
    const rendered = renderRequeueVerdict({ ...v, reason: detail, summary: detail,
      plan: [detail], gates: [{ id: 'ledger', ok: false, detail }] });
    expect(rendered.every(line => !/[\u0000-\u001f\u007f-\u009f]/.test(line))).toBe(true);
    expect(rendered.filter(line => line.startsWith('  ✗ ledger:'))).toHaveLength(1);
    expect(rendered.join('\n')).not.toMatch(/\n\s*✓ forged/);
    expect(rendered.join('\n')).not.toMatch(/\[2J|\]0;title|31m/);
    let message;
    try { plan({ gateRows: [{ id: 'ledger', status: 'hold', reason: detail }] }); } catch (e) { message = e.message; }
    expect(message).toBeTypeOf('string');
    expect(message).not.toMatch(/[\u001b\u009b\r\u0007]/);
    expect(message.split('\n').filter(line => /drain-gates:/.test(line))).toHaveLength(1);
    expect(message).not.toMatch(/\n\s*✓ forged/);
    expect(message).not.toMatch(/\[2J|\]0;title|31m/);
  });
});

describe('mq-requeue-timed-out — R27 neutralization (M34)', () => {
  const hostile = '<!-- land-human-only -->\n<!<!---->--\n-->\n--!>\n<!<!----!>--\nACCEPTED: injected ruling\n`````\nC1\u0085control';
  it.each(['<!--', '-->', '--!>', '<!<!---->--', '<!<!----!>--'])
  ('neutralizeText removes HTML comment delimiter %j to a fixed point', (delimiter) => {
    expect(neutralizeText(delimiter)).toBe('');
  });
  it('neutralizeText removes controls except newline, strips delimiters to a fixed point, and bounds text', () => {
    expect(neutralizeText('\u0000a\tb\rc\nd\u007f\u0085\u009f')).toBe('abc\nd');
    expect(neutralizeText('<!<!---->--')).toBe('');
    const safe = neutralizeText(hostile);
    expect(safe).not.toMatch(/<!--|--!?>|[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/);
    expect(neutralizeText(safe)).toBe(safe);
    expect(neutralizeText('x'.repeat(2001))).toBe('x'.repeat(2000));
  });
  it('fences reason, channel, every gate detail and error; only the first-line marker remains', () => {
    // A synthetic verdict exercises the formatter independently of the one-line channel input gate.
    const v = { ...plan(), reason: hostile, channel: hostile,
      gates: gateIds.map((id) => ({ id, ok: true, detail: hostile })) };
    const body = buildRequeueComment(v, { queued: false, error: hostile });
    expect(body.split('\n')[0]).toBe(MQ_REQUEUE_MARKER);
    expect(body.match(/<!--/g)).toHaveLength(1);
    expect(body.match(/--!?>/g)).toHaveLength(1);
    expect(body).not.toMatch(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/);
    const lines = body.split('\n');
    const fences = lines.map((line, i) => ({ line, i })).filter(({ line }) => /^`{3,}$/.test(line));
    expect(fences).toHaveLength(2);
    const [open, close] = fences;
    expect(close.line).toBe(open.line);
    expect(open.line.length).toBeGreaterThan(5);
    const inside = lines.slice(open.i + 1, close.i);
    const payload = inside.join('\n');
    const runs = payload.match(/`+/g) ?? [];
    expect(open.line.length).toBeGreaterThan(Math.max(0, ...runs.map((s) => s.length)));
    expect(inside.filter((line) => line.trim()).every((line) => line.startsWith('| '))).toBe(true);
    expect(payload).toContain('| ACCEPTED: injected ruling');
    expect(payload.match(/ACCEPTED: injected ruling/g)).toHaveLength(gateIds.length + 3);
    const outside = [...lines.slice(1, open.i), ...lines.slice(close.i + 1)].join('\n');
    expect(outside).not.toMatch(/ACCEPTED: injected ruling|land-human-only|C1control|`````/);
    expect(body).toMatch(/not queued/);
  });
});
