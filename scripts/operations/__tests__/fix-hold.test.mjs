import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { tmpdir } from 'node:os';
import { createFixHoldSinks } from '../fix-hold-io.mjs';
import { FIX_HOLD_RELEASE_OP, fixHoldReleaseOperation, finishFixHoldRelease } from '../fix-hold.mjs';
import { createRegistry, isReadOnlyOperation } from '../registry.mjs';
import { runOperationCli } from '../cli-adapter.mjs';
import { createMemoryRunStore } from '../run-store.mjs';
import { lockDirFor, makeLockEntry } from '../../readiness/file-locks.mjs';
import { hasFixHoldLabel, resolveFixHoldLabel } from '../../conveyor/fix-loop-ledger.mjs';
import { withRealRepo } from './helpers/real-repo.mjs';

const repo = 'example/fixture', head = 'a'.repeat(40), movedHead = 'b'.repeat(40);
const input = { pr: 42, repo, actor: 'operator@example', reason: 'Ruling authorizes manual release' };
const otherLabels = ['review:human', 'red-team:pending', 'review:changes'];
const labels = names => names.map(name => ({ name }));
const pull = (names = ['hold:fix', ...otherLabels], extra = {}) => ({ state: 'open', head: { sha: head }, labels: labels(names), ...extra });
const deleted = 'HTTP/2.0 200 OK\r\n\r\n[]';
let root;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'fix-hold-'));
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-02T17:00:00Z'));
});
afterEach(() => { vi.useRealTimers(); rmSync(root, { recursive: true, force: true }); });

function fixture(replies = [], options = {}) {
  const pending = [...replies];
  const gh = vi.fn(() => {
    if (!pending.length) throw new Error('unexpected gh call');
    const reply = pending.shift();
    if (reply instanceof Error) throw reply;
    return typeof reply === 'string' ? reply : JSON.stringify(reply);
  });
  const append = vi.fn(async () => true);
  let held = false;
  const lock = vi.fn((_key, action) => {
    expect(held).toBe(false);
    held = true;
    try { return action(); } finally { held = false; }
  });
  const sinks = createFixHoldSinks({ env: {}, gh, append, lock, lockDir: root, hostUser: () => 'fixture-host',
    now: () => new Date('2026-12-02T17:00:00Z'), ...options });
  return { gh, append, lock, sinks, held: () => held,
    run: (value = input) => sinks[FIX_HOLD_RELEASE_OP](value) };
}
const writes = f => f.gh.mock.calls.filter(([args]) => args.includes('DELETE'));
async function cli(f, argv, store = createMemoryRunStore()) {
  const declaration = fixHoldReleaseOperation(), registry = createRegistry();
  registry.register(declaration);
  const outcome = await runOperationCli({ declaration, registry, argv, sinks: f.sinks,
    store, newRunId: () => 'fix-hold-fixture' });
  return { ...outcome, ...finishFixHoldRelease(outcome) };
}
const argv = ['--pr=42', `--repo=${repo}`, `--actor=${input.actor}`, `--reason=${input.reason}`];

describe('fix-hold-release', () => {
  it.each([false, undefined, new Error('audit unavailable')])('intent append failure refuses before any GitHub call (%j)', async failure => {
    const f = fixture();
    f.append.mockImplementationOnce(async () => { if (failure instanceof Error) throw failure; return failure; });
    const outcome = await cli(f, argv);
    expect(outcome.code).toBe(1);
    expect(outcome.run.verdict).toMatchObject({ ok: false, status: 'failed', detail: expect.stringMatching(/intent.*inspect/i) });
    expect(f.gh).not.toHaveBeenCalled();
    expect(f.lock).not.toHaveBeenCalled();
    expect(f.append).toHaveBeenCalledTimes(1);
    expect(f.append.mock.calls[0][0].detail.stage).toBe('intent');
  });

  it.each([
    [false, deleted],
    [false, new Error('restore timed out')],
    [false, 'HTTP/2.0 422 Unprocessable Entity\r\n\r\n{}'],
    [true, deleted],
    [true, new Error('restore timed out')],
  ])('restores every attempted label after a DELETE succeeds remotely then throws (override=%s, restore=%j)', async (override, restoreResponse) => {
    const heldLabels = override ? ['hold:fix', 'hold:fix-x'] : ['hold:fix'];
    const liveLabels = new Set([...heldLabels, ...otherLabels]);
    const f = fixture([], { env: override ? { WE_FIX_HOLD_LABEL: 'hold:fix-x' } : {} });
    const failedRestore = restoreResponse !== deleted;
    f.gh.mockImplementation(args => {
      expect(f.held()).toBe(true);
      if (args.includes('DELETE')) {
        const label = decodeURIComponent(args.at(-1).split('/').at(-1));
        liveLabels.delete(label);
        if (label === heldLabels.at(-1)) throw Object.assign(new Error('ETIMEDOUT'), { code: 'ETIMEDOUT' });
        return deleted;
      }
      if (args.includes('POST')) {
        expect(args).toEqual(['api', '--include', '--method', 'POST', `repos/${repo}/issues/42/labels`,
          ...heldLabels.flatMap(label => ['-f', `labels[]=${label}`])]);
        if (restoreResponse instanceof Error) throw restoreResponse;
        if (!failedRestore) for (const label of heldLabels) liveLabels.add(label);
        return restoreResponse;
      }
      expect(args).toEqual(['api', `repos/${repo}/pulls/42`]);
      return JSON.stringify(pull([...liveLabels]));
    });
    const outcome = await cli(f, argv);
    expect(outcome.code).toBe(1);
    const result = outcome.run.verdict;
    expect(result).toMatchObject({ ok: false, status: failedRestore ? 'unconfirmed' : 'failed',
      labelsAttempted: heldLabels, labelsRemoved: override ? ['hold:fix'] : [] });
    if (failedRestore) {
      expect(result.labelsRestored).toBeUndefined();
      expect(result.detail).toContain(`Re-apply hold labels: ${heldLabels.join(', ')}`);
    } else {
      expect(result.labelsRestored).toEqual(heldLabels);
      for (const label of heldLabels) expect(liveLabels.has(label)).toBe(true);
    }
    expect(f.gh.mock.calls.filter(([args]) => args.includes('POST'))).toHaveLength(1);
    expect(writes(f)).toHaveLength(heldLabels.length);
    expect(f.gh).toHaveBeenCalledTimes(heldLabels.length * 2 + 1);
    expect(f.gh.mock.calls.at(-1)[0]).toContain('POST');
    expect(f.append).toHaveBeenCalledTimes(2);
    expect(f.append.mock.calls.at(-1)[0].detail).toMatchObject({ stage: 'outcome', ...result });
  });

  it.each([
    ['head moved before the second DELETE', [pull(['hold:fix-x'], { head: { sha: movedHead } })], 'head-moved'],
    ['PR closed before the second DELETE', [pull(['hold:fix-x'], { state: 'closed' })], 'not-open'],
    ['PR merged before the second DELETE', [pull(['hold:fix-x'], { state: 'merged' })], 'not-open'],
    ['PR read failed before the second DELETE', [new Error('live read failed')], 'unconfirmed'],
    ['confirmation label read failed', [pull([]), new Error('label read failed')], 'unconfirmed'],
    ['confirmation PR read failed', [pull([]), [], new Error('final PR read failed')], 'unconfirmed'],
  ])('restores already removed holds under the lock before refusing: %s', async (_name, replies, status) => {
    const f = fixture([pull(['hold:fix', 'hold:fix-x']), deleted, ...replies, deleted],
      { env: { WE_FIX_HOLD_LABEL: 'hold:fix-x' } });
    const call = f.gh.getMockImplementation();
    f.gh.mockImplementation((...args) => { expect(f.held()).toBe(true); return call(...args); });
    const outcome = await cli(f, argv);
    expect(outcome.code).toBe(1);
    expect(outcome.run.verdict).toMatchObject({ ok: false, refused: true, status, head,
      labelsRemoved: ['hold:fix'], labelsRestored: ['hold:fix'], detail: expect.stringMatching(/inspect/i) });
    expect(writes(f)).toHaveLength(1);
    expect(f.gh.mock.calls.filter(([args]) => args.includes('POST')).map(([args]) => args)).toEqual([
      ['api', '--include', '--method', 'POST', `repos/${repo}/issues/42/labels`, '-f', 'labels[]=hold:fix'],
    ]);
    expect(f.gh).toHaveBeenCalledTimes(replies.length + 3);
    expect(f.lock).toHaveBeenCalledTimes(1);
    expect(f.append).toHaveBeenCalledTimes(2);
    expect(f.append.mock.calls.at(-1)[0].detail).toEqual({ ...outcome.run.verdict, stage: 'outcome' });
  });

  it.each(['hold:fix', 'hold:fix-x'])('refuses a hold reapplied before the final PR read: %s', async label => {
    const f = fixture([pull(), deleted, labels(otherLabels), pull([label, ...otherLabels]), deleted],
      { env: { WE_FIX_HOLD_LABEL: 'hold:fix-x' } });
    const outcome = await cli(f, argv);
    expect(outcome.code).toBe(1);
    expect(outcome.run.verdict).toMatchObject({ ok: false, status: 'unconfirmed', confirmHead: head,
      labelsRemoved: ['hold:fix'], detail: expect.stringMatching(/hold.*inspect/i) });
    expect(writes(f)).toHaveLength(1);
    expect(f.gh).toHaveBeenCalledTimes(5);
    expect(f.append).toHaveBeenCalledTimes(2);
    expect(f.append.mock.calls.at(-1)[0].detail).toEqual({ ...outcome.run.verdict, stage: 'outcome' });
  });

  it.each([
    ['without an expected head', false, false],
    ['with an expected head', true, false],
    ['with both hold labels', false, true],
  ])('restores removed labels in one POST when the head moves after DELETE (%s)', async (_name, expected, override) => {
    const removed = override ? ['hold:fix', 'hold:fix-x'] : ['hold:fix'];
    const f = fixture([pull([...removed, ...otherLabels]), deleted,
      ...(override ? [pull(['hold:fix-x', ...otherLabels]), deleted] : []),
      labels(otherLabels), pull(otherLabels, { head: { sha: movedHead } }), deleted],
    { env: override ? { WE_FIX_HOLD_LABEL: 'hold:fix-x' } : {} });
    const call = f.gh.getMockImplementation();
    f.gh.mockImplementation((...args) => { expect(f.held()).toBe(true); return call(...args); });
    const outcome = await cli(f, [...argv, ...(expected ? [`--expected-head=${head}`] : [])]);
    expect(outcome.code).toBe(1);
    expect(outcome.run.verdict).toMatchObject({ ok: false, refused: true, status: 'head-moved',
      head, confirmHead: movedHead, labelsRemoved: removed, labelsRestored: removed });
    expect(f.gh.mock.calls.map(([args]) => args)).toEqual([
      ['api', `repos/${repo}/pulls/42`],
      ['api', '--include', '--method', 'DELETE', `repos/${repo}/issues/42/labels/hold%3Afix`],
      ...(override ? [
        ['api', `repos/${repo}/pulls/42`],
        ['api', '--include', '--method', 'DELETE', `repos/${repo}/issues/42/labels/hold%3Afix-x`],
      ] : []),
      ['api', `repos/${repo}/issues/42/labels?per_page=100`],
      ['api', `repos/${repo}/pulls/42`],
      ['api', '--include', '--method', 'POST', `repos/${repo}/issues/42/labels`,
        ...removed.flatMap(label => ['-f', `labels[]=${label}`])],
    ]);
    expect(f.lock).toHaveBeenCalledTimes(1);
    expect(f.append).toHaveBeenCalledTimes(2);
    expect(f.append).toHaveBeenCalledWith({ kind: 'fix-hold-release', repo, pr: 42, detail: { ...outcome.run.verdict, stage: 'outcome' } });
  });

  it.each([
    new Error('restore timed out'), 'HTTP/2.0 422 Unprocessable Entity\r\n\r\n{}', '',
    'HTTP/2.0 200 OK\r\n\r\nHTTP/2.0 200 OK\r\n\r\n[]',
  ])('reports unconfirmed without retry when restoring a moved-head hold fails (%j)', async response => {
    const f = fixture([pull(), deleted, labels(otherLabels),
      pull(otherLabels, { head: { sha: movedHead } }), response]);
    const outcome = await cli(f, argv);
    expect(outcome.code).toBe(1);
    expect(outcome.run.verdict).toMatchObject({ ok: false, refused: true, status: 'unconfirmed', confirmHead: movedHead });
    expect(outcome.run.verdict.detail).toContain('hold:fix');
    expect(outcome.run.verdict.detail).toContain('Inspect the PR before retrying');
    expect(outcome.run.verdict.detail).toMatch(/restore/i);
    expect(outcome.run.verdict.labelsRestored).toBeUndefined();
    expect(f.gh).toHaveBeenCalledTimes(5);
    expect(f.gh.mock.calls.filter(([args]) => args.includes('POST'))).toHaveLength(1);
    expect(f.append).toHaveBeenCalledTimes(2);
  });

  it('names every removed hold when the single restore POST fails with an override', async () => {
    const f = fixture([pull(['hold:fix', 'hold:fix-x']), deleted, pull(['hold:fix-x']), deleted,
      [], pull([], { head: { sha: movedHead } }), new Error('restore timed out')],
    { env: { WE_FIX_HOLD_LABEL: 'hold:fix-x' } });
    const outcome = await cli(f, argv);
    expect(outcome.code).toBe(1);
    expect(outcome.run.verdict).toMatchObject({ ok: false, status: 'unconfirmed', confirmHead: movedHead });
    for (const label of ['hold:fix', 'hold:fix-x']) expect(outcome.run.verdict.detail).toContain(label);
    expect(outcome.run.verdict.detail).toContain('Inspect the PR before retrying');
    expect(f.gh).toHaveBeenCalledTimes(7);
    expect(f.gh.mock.calls.filter(([args]) => args.includes('POST'))).toHaveLength(1);
  });

  it.each(['closed', 'merged'])('restores removed labels when the PR is %s at confirmation', async state => {
    const f = fixture([pull(), deleted, [], pull([], { state }), deleted]);
    const outcome = await cli(f, argv);
    expect(outcome.code).toBe(1);
    expect(outcome.run.verdict).toMatchObject({ ok: false, refused: true, status: 'not-open',
      confirmHead: head, labelsRestored: ['hold:fix'] });
    expect(f.gh.mock.calls.at(-1)[0]).toEqual(['api', '--include', '--method', 'POST',
      `repos/${repo}/issues/42/labels`, '-f', 'labels[]=hold:fix']);
    expect(f.gh).toHaveBeenCalledTimes(5);
    expect(f.append).toHaveBeenCalledTimes(2);
  });

  it.each([null, {}, '{bad json', new Error('confirm timed out'), pull([], { head: { sha: 'short' } })])
  ('refuses unreadable final PR evidence without reporting a release (%j)', async evidence => {
    const f = fixture([pull(), deleted, [], evidence, deleted]);
    const outcome = await cli(f, argv);
    expect(outcome.code).toBe(1);
    expect(outcome.run.verdict).toMatchObject({ ok: false, refused: true, status: 'unconfirmed',
      detail: expect.stringMatching(/inspect/i) });
    expect(outcome.run.verdict.labelsRestored).toEqual(['hold:fix']);
    expect(f.gh).toHaveBeenCalledTimes(5);
    expect(f.gh.mock.calls.filter(([args]) => args.includes('POST')).map(([args]) => args)).toEqual([
      ['api', '--include', '--method', 'POST', `repos/${repo}/issues/42/labels`, '-f', 'labels[]=hold:fix'],
    ]);
    expect(f.append).toHaveBeenCalledTimes(2);
  });

  it('preserves the refusal and saved verdict when answering a completed released run', async () => {
    const f = fixture([pull(), deleted, [], pull([])]), store = createMemoryRunStore();
    const completed = await cli(f, argv, store);
    expect(completed.run.verdict).toMatchObject({ ok: true, status: 'released' });
    f.gh.mockClear();
    const outcome = await cli(f, [`--resume=${completed.run.id}`, '--answer=accept'], store);
    expect(outcome.code).toBe(2);
    expect(outcome.lines.join('\n')).toContain('not awaiting a decision');
    expect(JSON.parse(outcome.lines.at(-1))).toEqual(completed.run.verdict);
    expect(f.gh).not.toHaveBeenCalled();
    expect(f.append).toHaveBeenCalledTimes(2);
  });

  it('records the injected host user separately from the declared actor in the result and event', async () => {
    const hostUser = vi.fn(() => 'fixture-host-user');
    const f = fixture([pull(), deleted, [], pull([])], { hostUser });
    const outcome = await cli(f, argv);
    expect(outcome.code).toBe(0);
    expect(outcome.run.verdict).toMatchObject({ hostUser: 'fixture-host-user', actor: input.actor, confirmHead: head });
    expect(hostUser).toHaveBeenCalledTimes(1);
    expect(f.append).toHaveBeenCalledTimes(2);
    expect(f.append.mock.calls.at(-1)[0].detail.hostUser).toBe('fixture-host-user');
  });

  it.each([
    [{ USER: 'fixture-user', USERNAME: 'fixture-username' }, 'fixture-user'],
    [{ USERNAME: 'fixture-username' }, 'fixture-username'], [{}, 'unknown'],
  ])('host identity failure falls back without refusing the release (%j)', async (env, hostUser) => {
    const f = fixture([pull(), deleted, [], pull([])],
      { env, hostUser: () => { throw new Error('host identity unavailable'); } });
    const outcome = await cli(f, argv);
    expect(outcome.code).toBe(0);
    expect(outcome.run.verdict).toMatchObject({ ok: true, status: 'released', hostUser });
    expect(f.append.mock.calls.at(-1)[0].detail.hostUser).toBe(hostUser);
  });

  it('fix-hold-release removes hold:fix and records the actor and reason', async () => {
    const f = fixture([pull(), deleted, labels(otherLabels), pull(otherLabels)]);
    const outcome = await cli(f, argv);
    expect(outcome.code).toBe(0);
    expect(outcome.run.verdict).toMatchObject({ ok: true, status: 'released', pr: 42, head,
      actor: input.actor, reason: input.reason, source: 'operator', labelsRemoved: ['hold:fix'] });
    expect(writes(f).map(([args]) => args)).toEqual([
      ['api', '--include', '--method', 'DELETE', `repos/${repo}/issues/42/labels/hold%3Afix`],
    ]);
    expect(f.gh.mock.calls.map(([args]) => args)).toEqual([
      ['api', `repos/${repo}/pulls/42`], writes(f)[0][0],
      ['api', `repos/${repo}/issues/42/labels?per_page=100`],
      ['api', `repos/${repo}/pulls/42`],
    ]);
    expect(f.append).toHaveBeenCalledTimes(2);
    expect(f.append.mock.calls.map(([event]) => event.kind)).toEqual(['fix-hold-release', 'fix-hold-release']);
    expect(f.append.mock.calls[0][0]).toEqual({ kind: 'fix-hold-release', repo, pr: 42,
      detail: { stage: 'intent', actor: input.actor, reason: input.reason, hostUser: 'fixture-host',
        source: 'operator', expectedHead: null, holdSet: ['hold:fix'] } });
    expect(f.append.mock.invocationCallOrder[0]).toBeLessThan(f.gh.mock.invocationCallOrder[0]);
    expect(f.append.mock.invocationCallOrder[1]).toBeGreaterThan(f.gh.mock.invocationCallOrder.at(-1));
    expect(f.append).toHaveBeenCalledWith({ kind: 'fix-hold-release', repo, pr: 42, detail: { ...outcome.run.verdict, stage: 'outcome' } });
    expect(isReadOnlyOperation(fixHoldReleaseOperation())).toBe(false);
    for (const [, options] of f.gh.mock.calls) expect(options).toMatchObject({
      timeout: 30_000, maxBuffer: 4 * 1024 * 1024, throttle: { maxAttempts: 1, env: { WE_GH_READ_MEMO_DIR: '' } },
    });
  });

  it.each([
    ['actor', undefined], ['reason', undefined], ['actor', '   '], ['reason', '   '],
    ['actor', 'a'.repeat(81)], ['reason', 'r'.repeat(501)], ['actor', 'two people'],
    ['actor', 'operator\n'], ['reason', 'reason\n'], ['reason', 'a\rb'], ['reason', 'a\tb'],
    ['reason', 'a\x1bb'], ['actor', 'operator/other'],
    ['actor', 'operator\u2028'], ['actor', 'operator\u2029'],
    ['reason', 'release\u2028'], ['reason', 'release\u2029'],
  ])('fix-hold-release refuses a missing, empty or invalid %s before any read (%j)', async (field, value) => {
    const f = fixture();
    const args = argv.filter(arg => !arg.startsWith(`--${field}=`));
    if (value !== undefined) args.push(`--${field}=${value}`);
    const outcome = await cli(f, args);
    expect(outcome.code).toBe(1);
    expect(outcome.lines.join('\n')).toMatch(new RegExp(field));
    expect(f.gh).not.toHaveBeenCalled();
    expect(f.lock).not.toHaveBeenCalled();
    expect(f.append).not.toHaveBeenCalled();
  });

  it('trims the bounded actor and reason before recording them', async () => {
    const f = fixture([pull(), deleted, [], pull([])]);
    expect(await f.run({ ...input, actor: ' operator ', reason: ' release ' }))
      .toMatchObject({ actor: 'operator', reason: 'release', status: 'released' });
  });

  it('fix-hold-release never removes another label', async () => {
    const f = fixture([pull(), deleted, labels(otherLabels), pull(otherLabels)]);
    expect(await f.run()).toMatchObject({ status: 'released', labelsRemoved: ['hold:fix'] });
    expect(writes(f)).toHaveLength(1);
    expect(writes(f)[0][0].at(-1)).toContain('/labels/hold%3Afix');
  });

  it('fix-hold-release honours the WE_FIX_HOLD_LABEL override in addition to hold:fix', async () => {
    const f = fixture([pull(['hold:fix', 'hold:fix-x', ...otherLabels]), deleted,
      pull(['hold:fix-x', ...otherLabels]), deleted, labels(otherLabels), pull(otherLabels)],
    { env: { WE_FIX_HOLD_LABEL: 'hold:fix-x' } });
    expect(await f.run()).toMatchObject({ ok: true, status: 'released', labelsRemoved: ['hold:fix', 'hold:fix-x'] });
    expect(writes(f).map(([args]) => args.at(-1))).toEqual([
      `repos/${repo}/issues/42/labels/hold%3Afix`, `repos/${repo}/issues/42/labels/hold%3Afix-x`,
    ]);
    expect(f.gh.mock.calls[2][0]).toEqual(['api', `repos/${repo}/pulls/42`]);
  });

  it.each([undefined, '', 'hold:fix', 'hold:fix-x'])('gate and release agree on the effective hold label for override %j', async override => {
    const env = override === undefined ? {} : { WE_FIX_HOLD_LABEL: override };
    const effective = override || 'hold:fix';
    expect(resolveFixHoldLabel(env)).toBe(effective);
    expect(hasFixHoldLabel(labels([effective]), env)).toBe(true);
    expect(hasFixHoldLabel([effective], env)).toBe(true);
    expect(hasFixHoldLabel(labels(otherLabels), env)).toBe(false);
    const f = fixture([pull([effective, ...otherLabels]), deleted, labels(otherLabels), pull(otherLabels)], { env });
    expect(await f.run()).toMatchObject({ ok: true, status: 'released', labelsRemoved: [effective] });
    expect(writes(f).map(([args]) => args.at(-1))).toEqual([`repos/${repo}/issues/42/labels/${encodeURIComponent(effective)}`]);
    expect(f.append.mock.calls[0][0].detail.holdSet).toEqual([...new Set(['hold:fix', effective])]);
  });

  it.each(['review:human', 'red-team:pending', 'ready-to-merge', 'hold:fix\n', 'hold:UPPER', ' ', null, false, 0, 42])('refuses invalid hold override %j before IO', async override => {
    const f = fixture([], { env: { WE_FIX_HOLD_LABEL: override } });
    await expect(f.run()).rejects.toThrow(/WE_FIX_HOLD_LABEL/);
    expect(f.gh).not.toHaveBeenCalled();
    expect(f.append).not.toHaveBeenCalled();
  });

  it('deduplicates an override equal to hold:fix', async () => {
    const f = fixture([pull(), deleted, [], pull([])], { env: { WE_FIX_HOLD_LABEL: 'hold:fix' } });
    expect(await f.run()).toMatchObject({ status: 'released', labelsRemoved: ['hold:fix'] });
    expect(writes(f)).toHaveLength(1);
  });

  it('fix-hold-release is a no-op when no hold label is present', async () => {
    const f = fixture([pull(otherLabels)]);
    expect(await f.run()).toMatchObject({ ok: true, status: 'not-held', labelsRemoved: [] });
    expect(writes(f)).toHaveLength(0);
    expect(f.append).toHaveBeenCalledTimes(2);
  });

  it.each(['closed', 'merged'])('fix-hold-release refuses a %s PR', async state => {
    const f = fixture([pull(undefined, { state })]);
    expect(await f.run()).toMatchObject({ ok: false, status: 'not-open', refused: true });
    expect(writes(f)).toHaveLength(0);
    expect(f.append).toHaveBeenCalledTimes(2);
  });

  it.each([
    null, {}, '{bad json', new Error('PR read timed out'),
    pull(undefined, { state: undefined }), pull(undefined, { state: 'unknown' }),
    pull(undefined, { head: undefined }), pull(undefined, { head: { sha: 'short' } }),
    pull(undefined, { labels: null }), pull(undefined, { labels: ['hold:fix'] }),
    pull(undefined, { labels: [{}] }), pull(undefined, { labels: [{ name: '' }] }),
    pull(['hold:fix', 'hold:fix']),
  ])('refuses unreadable or ambiguous PR evidence without a write (%j)', async evidence => {
    const f = fixture([evidence]);
    expect(await f.run()).toMatchObject({ ok: false, refused: true, status: 'failed', detail: expect.stringMatching(/inspect/i) });
    expect(writes(f)).toHaveLength(0);
    expect(f.gh).toHaveBeenCalledTimes(1);
    expect(f.append).toHaveBeenCalledTimes(2);
  });

  it.each([
    labels(['hold:fix']), null, {}, ['hold:fix'], '{bad json', new Error('read-back timed out'),
  ].map(value => [value]))('fix-hold-release reports unconfirmed when read-back retains a hold or is unreadable (%j)', async readback => {
    const readable = Array.isArray(readback) && readback.every(label => typeof label?.name === 'string');
    const f = fixture([pull(), deleted, readback, ...(readable ? [pull([])] : []), deleted]);
    const outcome = await cli(f, argv);
    expect(outcome.code).toBe(1);
    expect(outcome.run.verdict).toMatchObject({ ok: false, status: 'unconfirmed', detail: expect.stringMatching(/inspect/i) });
    expect(writes(f)).toHaveLength(1);
    expect(f.gh).toHaveBeenCalledTimes(readable ? 5 : 4);
    expect(f.gh.mock.calls.filter(([args]) => args.includes('POST'))).toHaveLength(1);
     expect(outcome.run.verdict.labelsRestored).toEqual(['hold:fix']);
    expect(f.append).toHaveBeenCalledTimes(2);
  });

  it('read-back checks the full hold set, including a newly applied override', async () => {
    const f = fixture([pull(), deleted, labels(['hold:fix-x']), pull(['hold:fix-x']), deleted], { env: { WE_FIX_HOLD_LABEL: 'hold:fix-x' } });
    expect(await f.run()).toMatchObject({ ok: false, status: 'unconfirmed' });
    expect(writes(f)).toHaveLength(1);
  });

  it.each([new Error('DELETE timed out'), 'HTTP/2.0 500 Error\r\n\r\n{}', '', 'HTTP/2.0 204 No Content'])('a DELETE error reports failed and writes no success event (%j)', async response => {
    const f = fixture([pull(), response, deleted]);
    expect(await f.run()).toMatchObject({ ok: false, refused: true, status: 'failed' });
    expect(f.gh).toHaveBeenCalledTimes(3);
    expect(writes(f)).toHaveLength(1);
    expect(f.append).toHaveBeenCalledTimes(2);
    expect(f.append.mock.calls.at(-1)[0].detail).toMatchObject({ ok: false, status: 'failed' });
  });

  it('--expected-head mismatch refuses head-moved with no DELETE', async () => {
    const f = fixture([pull()]);
    expect(await f.run({ ...input, 'expected-head': movedHead })).toMatchObject({ ok: false, status: 'head-moved', head });
    expect(writes(f)).toHaveLength(0);
  });

  it('a matching expected head releases through the CLI', async () => {
    const f = fixture([pull(), deleted, [], pull([])]);
    expect((await cli(f, [...argv, `--expected-head=${head}`])).run.verdict.status).toBe('released');
  });

  it.each(['', 'abc', head.toUpperCase(), `${head}\n`, `${head}\r`, `${head}\u2028`, `${head}\u2029`, [head, head], [], null, undefined].map(value => [value]))('a present invalid expected head refuses before any read (%j)', async guard => {
    const f = fixture();
    await expect(f.run({ ...input, 'expected-head': guard })).rejects.toThrow(/expected-head/);
    expect(f.gh).not.toHaveBeenCalled();
    expect(f.append).not.toHaveBeenCalled();
  });

  it('refuses two expected-head CLI values before IO', async () => {
    const f = fixture();
    const outcome = await cli(f, [...argv, `--expected-head=${head}`, `--expected-head=${head}`]);
    expect(outcome.code).toBe(1);
    expect(outcome.lines.join('\n')).toMatch(/expected-head/);
    expect(f.gh).not.toHaveBeenCalled();
    expect(f.append).not.toHaveBeenCalled();
  });

  it.each([false, new Error('audit unavailable')])('outcome append failure adds logWarning and does not change the outcome (%j)', async failure => {
    const f = fixture([pull(), deleted, [], pull([])]);
    f.append.mockResolvedValueOnce(true).mockImplementationOnce(async () => { if (failure instanceof Error) throw failure; return failure; });
    expect(await f.run()).toMatchObject({ ok: true, status: 'released', logWarning: expect.stringMatching(/preserve|inspect/i) });
    expect(f.append).toHaveBeenCalledTimes(2);
  });

  it('holds the same lock for every live read and DELETE', async () => {
    const f = fixture();
    const replies = [pull(), deleted, [], pull([])];
    f.gh.mockImplementation(() => { expect(f.held()).toBe(true); const reply = replies.shift(); return typeof reply === 'string' ? reply : JSON.stringify(reply); });
    expect(await f.run()).toMatchObject({ status: 'released' });
    expect(f.lock).toHaveBeenCalledTimes(1);
  });

  it.each([pull(['hold:fix-x'], { head: { sha: movedHead } }), pull(['hold:fix-x'], { state: 'closed' }), new Error('live read failed')])('re-checks live state before the second DELETE and stops on changed or unreadable evidence (%j)', async latest => {
    const f = fixture([pull(['hold:fix', 'hold:fix-x']), deleted, latest, deleted], { env: { WE_FIX_HOLD_LABEL: 'hold:fix-x' } });
    const result = await f.run();
    expect(result.ok).toBe(false);
    expect(result.labelsRemoved).toEqual(['hold:fix']);
    expect(result.labelsRestored).toEqual(['hold:fix']);
    expect(writes(f)).toHaveLength(1);
    expect(f.gh).toHaveBeenCalledTimes(4);
  });

  it('refuses a busy or unreadable lock without falling through to live IO', async () => {
    const f = fixture([], { lock: () => { throw new Error('lock busy'); } });
    expect(await f.run()).toMatchObject({ ok: false, status: 'failed', detail: expect.stringMatching(/lock.*inspect/i) });
    expect(f.gh).not.toHaveBeenCalled();
    expect(f.append).toHaveBeenCalledTimes(2);
  });

  it('reads the current head after lock admission before deciding whether to write', async () => {
    let live = pull();
    const f = fixture([], { lock: (_key, action) => { live = pull(undefined, { head: { sha: movedHead } }); return action(); } });
    f.gh.mockImplementation(() => JSON.stringify(live));
    expect(await f.run({ ...input, 'expected-head': head })).toMatchObject({ ok: false, status: 'head-moved', head: movedHead });
    expect(writes(f)).toHaveLength(0);
    expect(f.gh).toHaveBeenCalledTimes(1);
  });

  it('uses and cleans the production lock in an injected temp directory', async () => {
    const f = fixture([pull(), deleted, [], pull([])], { lock: undefined });
    expect(await f.run()).toMatchObject({ status: 'released' });
    expect(readdirSync(root)).toEqual([]);
  });

  it('production lock reports unconfirmed when ownership changes before release', async () => {
    const key = `fix-hold-release:${repo}#42`;
    const held = lockDirFor(root, key);
    const replacement = JSON.stringify(makeLockEntry('replacement-owner', key, '2026-12-02T17:00:00.000Z', null,
      { writerToken: 'replacement-token' }));
    const f = fixture([], { lock: undefined });
    const replies = [pull(), deleted, [], pull([])];
    f.gh.mockImplementation(() => {
      const reply = replies.shift();
      if (!replies.length) writeFileSync(join(held, 'lock.json'), replacement);
      return typeof reply === 'string' ? reply : JSON.stringify(reply);
    });
    const result = await f.run();
    expect(result).toMatchObject({ ok: false, refused: true, status: 'unconfirmed', labelsRemoved: ['hold:fix'],
      detail: expect.stringMatching(/lock release unconfirmed; inspect the host lock and PR/) });
    expect(f.gh).toHaveBeenCalledTimes(4);
    expect(f.append.mock.calls.at(-1)[0].detail).toMatchObject({ ...result, stage: 'outcome' });
    expect(readFileSync(join(held, 'lock.json'), 'utf8')).toBe(replacement);
    expect(readdirSync(held)).toEqual(['lock.json']);
  });

  it.each([
    ['production lock refuses unknown ownership without reclaiming', null],
    ['production lock refuses malformed ownership without reclaiming', '{unreadable'],
    ['production lock refuses incomplete ownership without reclaiming', JSON.stringify({ owner: 'other-owner' })],
    ['production lock refuses current ownership without reclaiming', JSON.stringify(makeLockEntry('other-owner',
      `fix-hold-release:${repo}#42`, '2026-12-02T17:00:00.000Z', null, { writerToken: 'other-token' }))],
    ['production lock refuses valid stale ownership without takeover', JSON.stringify(makeLockEntry('other-owner',
      `fix-hold-release:${repo}#42`, '2000-01-01T00:00:00.000Z', null, { writerToken: 'other-token' }))],
  ])('%s', async (_name, contents) => {
    const held = lockDirFor(root, `fix-hold-release:${repo}#42`);
    mkdirSync(held);
    if (contents !== null) writeFileSync(join(held, 'lock.json'), contents);
    const f = fixture([], { lock: undefined });
    expect(await f.run()).toMatchObject({ ok: false, status: 'failed', detail: expect.stringMatching(/lock unavailable.*inspect/i) });
    expect(f.gh).not.toHaveBeenCalled();
    expect(readdirSync(root)).toEqual([basename(held)]);
    expect(readdirSync(held)).toEqual(contents === null ? [] : ['lock.json']);
    if (contents !== null) expect(readFileSync(join(held, 'lock.json'), 'utf8')).toBe(contents);
  });

  it('writes real intent and outcome audit rows and cleans the lock in a disposable fixture', async () => {
    await withRealRepo(async ({ root: repoRoot, head: readHead }) => {
      const observedHead = readHead();
      const eventFile = join(repoRoot, 'audit', 'daemon-events.jsonl');
      const lockDir = join(repoRoot, 'release-locks');
      const replies = [pull(undefined, { head: { sha: observedHead } }), deleted, [], pull([], { head: { sha: observedHead } })];
      const gh = vi.fn(() => {
        expect(readdirSync(lockDir)).toHaveLength(1);
        const reply = replies.shift();
        return typeof reply === 'string' ? reply : JSON.stringify(reply);
      });
      const sinks = createFixHoldSinks({ env: { WE_DAEMON_EVENTS: eventFile }, gh, lockDir, hostUser: () => 'fixture-host',
        now: () => new Date('2026-12-02T17:00:00Z') });
      const result = await sinks[FIX_HOLD_RELEASE_OP]({ ...input, 'expected-head': observedHead });
      expect(result).toMatchObject({ ok: true, status: 'released', head: observedHead });
      expect(gh).toHaveBeenCalledTimes(4);
      const rows = readFileSync(eventFile, 'utf8').trim().split('\n').map(line => JSON.parse(line));
      expect(rows).toEqual([
        { at: '2026-12-02T17:00:00.000Z', kind: 'fix-hold-release', repo, pr: 42,
          detail: { stage: 'intent', actor: input.actor, reason: input.reason, hostUser: 'fixture-host',
            source: 'operator', expectedHead: observedHead, holdSet: ['hold:fix'] } },
        { at: '2026-12-02T17:00:00.000Z', kind: 'fix-hold-release', repo, pr: 42, detail: { ...result, stage: 'outcome' } },
      ]);
      expect(readdirSync(lockDir)).toEqual([]);
    });
  });

  it.each(['initial', 'read-back'])('refuses the label evidence bound with an operator fallback (%s)', async phase => {
    const oversized = labels(Array.from({ length: 100 }, (_, i) => `label-${i}`));
    const f = fixture(phase === 'initial' ? [pull(undefined, { labels: oversized })] : [pull(), deleted, oversized, deleted]);
    expect(await f.run()).toMatchObject({ ok: false, status: phase === 'initial' ? 'failed' : 'unconfirmed',
      detail: expect.stringMatching(/label.*inspect/i) });
    expect(writes(f)).toHaveLength(phase === 'initial' ? 0 : 1);
    if (phase === 'read-back') expect((f.append.mock.calls.at(-1)[0].detail).labelsRestored).toEqual(['hold:fix']);
  });
});
