import { describe, expect, it, vi } from 'vitest';
import { planDelegatedRoundExtension, extendRoundsDelegatedOperation, DELEGATED_ROUND_EXTENSION_EFFECT } from '../extend-rounds-delegated.mjs';
import { createExtendRoundsDelegatedReader, createExtendRoundsDelegatedSinks } from '../extend-rounds-delegated-io.mjs';
import { exitContinueLedger } from '../../conveyor/standing-ruling-mark.mjs';
import { buildRoundExtensionComment } from '../../conveyor/round-extension-mark.mjs';
import { readExitRulingPrs, resolveExitRulingsPath, readExitRulingsText } from '../judge-sweep-exit-rulings.mjs';
import { buildCliSpec, runOperationCli } from '../cli-adapter.mjs';
import { createRegistry, validateInput } from '../registry.mjs';
import { createMemoryRunStore } from '../run-store.mjs';
import { OPERATIONS, resolveOperation } from '../run.mjs';
import { OPERATIONS as BINDINGS } from '../operation-bindings.mjs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

vi.mock('../../lib/gh-throttle.mjs', async importOriginal => ({ ...await importOriginal(), execFileSyncThrottled: () => { throw new Error('unexpected external IO'); }, runGhSync: () => { throw new Error('unexpected external IO'); } }));
const WE = 'web-everything/web-everything', H = 'a'.repeat(40), pr = 12, setAt = '2026-12-05 10:00 ET';
const input = { pr, head: H, setAt };
const value = `CONTINUE head=${H} repo=${WE} é 😀\u2028next\nline  `;
const row = (v = value, at = setAt) => JSON.stringify({ key: 'review.loop.exit.pr12', setAt: at, new: { value: v } });
const base = (over = {}) => ({ state: 'OPEN', headRefOid: H, comments: [], ruling: { ok: true, id: `${WE}#9000`, author: 'chalbert' },
  ledger: exitContinueLedger(row(), { pr }), uneditedComments: ['IC_1'], headsOfPr: [H], now: '2026-12-05T15:01:00Z', ...over });
const comment = body => ({ id: 'IC_1', body, author: { login: 'web-everything[bot]' }, createdAt: '2026-12-05T15:01:00Z' });
const manual = (by, number = pr) => ({ author: { login: 'chalbert' }, body: buildRoundExtensionComment({ repo: WE, pr: number, by, actor: 'chalbert', channel: 'console', reason: 'r', at: '2026-12-05T15:00:00Z' }) });
function harness(over = {}) {
  let live = base(); let locked = false;
  const read = vi.fn(() => { expect(locked).toBe(true); return { ...live, comments: [...live.comments] }; });
  const post = vi.fn((_repo, _pr, body) => { expect(locked).toBe(true); live.comments.push(comment(body)); });
  const regate = vi.fn(() => ({ status: 'applied' }));
  const lock = vi.fn(async (_pr, fn) => { locked = true; try { return await fn(() => locked); } finally { locked = false; } });
  const sinks = createExtendRoundsDelegatedSinks({ readContext: read, post, regate, withLock: lock,
    readViewerLogin: () => 'web-everything[bot]', ...over });
  return { read, post, regate, lock, get live() { return live; }, set live(v) { live = v; }, sink: sinks[DELEGATED_ROUND_EXTENSION_EFFECT] };
}

describe('delegated planner and replay', () => {
  it('copies the exact Unicode/multiline reason into the body', () => {
    const p = planDelegatedRoundExtension(base(), input);
    expect(p.record).toMatchObject({ repo: WE, pr, head: H, by: 1, delegate: 'orchestrator', actor: 'chalbert', reason: value });
    expect(JSON.parse(/^<!-- round-extension: (.+) -->$/m.exec(p.body)[1]).reason).toBe(value);
  });
  it('lists every failed item in a single refusal', () => {
    let message;
    try { planDelegatedRoundExtension(base({ state: 'CLOSED', ruling: null, ledger: { ok: false }, comments: [manual(5, -1), manual(5, -1)] }), { pr: -1, head: 'bad', setAt: 'wrong' }); }
    catch (e) { message = e.message; }
    for (const expected of ['pr', '40-hex', 'OPEN', 'live head', 'no verified exit-continue standing ruling', 'ledger', 'authoritative row is not grantable', 'setAt', 'head', '10']) expect(message).toContain(expected);
  });
  it.each(['lifetime', 'ten ceiling', 'later CONTINUE'])('replay comes before capacity and body comparison: %s', kind => {
    const p = planDelegatedRoundExtension(base(), input);
    const live = base({ comments: [comment(p.body), ...(kind === 'ten ceiling' ? [manual(5), manual(4)] : [])] });
    if (kind === 'later CONTINUE') live.ledger = exitContinueLedger(`${row()}\n${row(`${value} later`, '2026-12-05 11:00 ET')}`, { pr });
    expect(planDelegatedRoundExtension(live, input)).toEqual({ alreadyGranted: true });
  });
  it('refuses an uncounted replay, including a revoked ruling and a later other row', () => {
    const p = planDelegatedRoundExtension(base(), input);
    for (const over of [{ ruling: null }, { uneditedComments: [] }, { ledger: exitContinueLedger(`${row()}\n${row('ABANDON')}`, { pr }) }]) {
      expect(() => planDelegatedRoundExtension(base({ comments: [comment(p.body)], ...over }), input)).toThrow('existing grant record is not counted');
    }
  });
  it('lifetime delegated grant already used after revoke/new CONTINUE, even if the first record was deleted', () => {
    const ledger = exitContinueLedger(`${row()}\n${row('ABANDON')}\n${row(`${value} later`, '2026-12-05 11:00 ET')}`, { pr });
    expect(() => planDelegatedRoundExtension(base({ ledger }), { ...input, setAt: '2026-12-05 11:00 ET' })).toThrow('lifetime delegated grant already used');
  });
  it.each(['2026-12-06T16:00:00Z', 'invalid', '2026-12-05T14:54:59Z'])('refuses an expired, unreadable or future clock: %s', now => {
    expect(() => planDelegatedRoundExtension(base({ now }), input)).toThrow(/CONTINUE row older than 24 h|clock|window/);
  });
  it('refuses malformed or incomplete evidence instead of treating missing comments as empty', () => {
    for (const over of [{ comments: null }, { headsOfPr: null }, { uneditedComments: null }, { ruling: {} }]) expect(() => planDelegatedRoundExtension(base(over), input)).toThrow();
  });
});

describe('sink rechecks inside the lock and proves the write', () => {
  it.each(['chalbert', 'outsider', ''])('refuses viewer %s before posting', async viewer => {
    const h = harness({ readViewerLogin: () => viewer });
    await expect(h.sink(planDelegatedRoundExtension(base(), input))).rejects.toThrow(/automation/);
    expect(h.post).not.toHaveBeenCalled();
  });
  it.each(['ruling revoked', 'head moved', 'later row'])('refuses changed evidence at sink time: %s', async why => {
    const h = harness(), plan = planDelegatedRoundExtension(base(), input);
    h.live = base(why === 'ruling revoked' ? { ruling: null } : why === 'head moved' ? { headRefOid: 'b'.repeat(40) } : { ledger: exitContinueLedger(`${row()}\n${row('ABANDON')}`, { pr }) });
    await expect(h.sink(plan)).rejects.toThrow(); expect(h.post).not.toHaveBeenCalled();
  });
  it('posts, proves +1, and a crash/replay retries regate without another post', async () => {
    const h = harness(), plan = planDelegatedRoundExtension(base(), input);
    expect(await h.sink(plan)).toMatchObject({ granted: 1, total: 1, redTeamGate: { status: 'applied' } });
    expect(await h.sink(plan)).toMatchObject({ alreadyGranted: true });
    expect(h.post).toHaveBeenCalledTimes(1); expect(h.regate).toHaveBeenCalledTimes(2);
  });
  it('lost acknowledgement proceeds only after a counted replay', async () => {
    const h = harness(), plan = planDelegatedRoundExtension(base(), input);
    h.post.mockImplementation((_r, _n, body) => { h.live.comments.push(comment(body)); throw new Error('ack lost'); });
    expect(await h.sink(plan)).toMatchObject({ granted: 1 }); expect(h.regate).toHaveBeenCalledOnce();
  });
  it('failed post with no counted record rethrows and never regates', async () => {
    const h = harness(); h.post.mockImplementation(() => { throw new Error('post failed'); });
    await expect(h.sink(planDelegatedRoundExtension(base(), input))).rejects.toThrow('post failed'); expect(h.regate).not.toHaveBeenCalled();
  });
  it('uncounted read-back throws and leaves the comment for replay classification', async () => {
    const h = harness(); h.post.mockImplementation((_r, _n, body) => { h.live.comments.push(comment(body)); h.live.uneditedComments = []; });
    await expect(h.sink(planDelegatedRoundExtension(base(), input))).rejects.toThrow(/prove/);
    expect(h.live.comments).toHaveLength(1); expect(h.regate).not.toHaveBeenCalled();
  });
  it('regate failure is reported and a rerun retries it', async () => {
    const h = harness(), plan = planDelegatedRoundExtension(base(), input);
    h.regate.mockImplementationOnce(() => { throw new Error('gate failed'); });
    expect(await h.sink(plan)).toMatchObject({ redTeamGate: { status: 'error', reason: 'gate failed' } });
    expect(await h.sink(plan)).toMatchObject({ alreadyGranted: true, redTeamGate: { status: 'applied' } });
    expect(h.post).toHaveBeenCalledTimes(1);
  });
  it('refuses a tampered body before posting', async () => {
    const h = harness(), p = planDelegatedRoundExtension(base(), input);
    await expect(h.sink({ ...p, body: p.body + 'tamper' })).rejects.toThrow(/body/); expect(h.post).not.toHaveBeenCalled();
  });
});

describe('declaration and complete IO', () => {
  it('registers through run.mjs, has no repo input and makes no IO in a bare factory', () => {
    expect(OPERATIONS['extend-rounds-delegated']).toBe(BINDINGS['extend-rounds-delegated']);
    const entry = resolveOperation('extend-rounds-delegated');
    expect(entry).toBeTruthy();
    const { declaration } = OPERATIONS['extend-rounds-delegated']();
    expect(Object.keys(declaration.input)).toEqual(['pr', 'head', 'setAt', 'preview']);
    expect(JSON.stringify(buildCliSpec(declaration))).toContain('setAt');
    expect(validateInput(declaration.input, {}).ok).toBe(false);
  });
  it('preview emits no effect; real declaration reaches the sink using fake IO', async () => {
    const h = harness(), root = mkdtempSync(join(tmpdir(), 'delegated-cli-'));
    try {
      const declaration = extendRoundsDelegatedOperation({ readExtensionContext: () => base() });
      const sinks = { [DELEGATED_ROUND_EXTENSION_EFFECT]: h.sink };
      const registry = createRegistry(); registry.register(declaration);
      const run = preview => runOperationCli({ declaration, argv: [`--pr=${pr}`, `--head=${H}`, `--setAt=${setAt}`, `--preview=${preview}`],
        store: createMemoryRunStore(), sinks, newRunId: () => `fixture-${preview}`, callLog: () => {}, registry });
      await run(true); expect(h.post).not.toHaveBeenCalled();
      const real = await run(false); expect(real.code, JSON.stringify(real)).toBe(0); expect(h.post).toHaveBeenCalledOnce();
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
  it('complete comments, ruling, ledger, edit history and proven heads are read through injected readers', () => {
    const readComments = vi.fn(() => []), gh = vi.fn(() => JSON.stringify({ state: 'OPEN', headRefOid: H }));
    const reader = createExtendRoundsDelegatedReader({ gh, readComments, readRuling: () => base().ruling, readLedger: () => base().ledger,
      unedited: () => [], belongs: () => true, now: () => base().now });
    expect(reader(input)).toMatchObject({ state: 'OPEN', headRefOid: H, ruling: base().ruling, ledger: base().ledger });
    expect(readComments).toHaveBeenCalledWith(pr, expect.objectContaining({ repo: WE, exec: expect.any(Function) }));
    expect(gh).toHaveBeenCalledOnce();
    expect(() => createExtendRoundsDelegatedReader({ gh, readComments: () => null })(input)).toThrow(/comments/);
  });
});

describe('exit-ruling path extraction preserves existing errors', () => {
  it('uses configured and default paths without host IO', () => {
    const root = mkdtempSync(join(tmpdir(), 'exit-path-'));
    try {
      const configured = join(root, 'ledger.jsonl');
      expect(resolveExitRulingsPath({ readFile: () => JSON.stringify({ judgeSweepStall: { exitRulingsPath: configured } }) })).toEqual({ path: configured, errors: [] });
      const missing = () => { throw Object.assign(new Error('absent'), { code: 'ENOENT' }); };
      expect(resolveExitRulingsPath({ readFile: missing, home: () => root })).toEqual({ path: join(root, 'workspace/.operations/handoff/rulings-history.jsonl'), errors: [] });
      expect(readExitRulingPrs({ path: configured, readFile: () => row() })).toEqual({ prs: new Set([pr]), errors: [] });
      expect(readExitRulingsText({ path: configured, readFile: () => row() })).toEqual({ text: row(), errors: [] });
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
  it.each([
    [() => '{bad', 'exit rulings settings invalid'], [() => '{}', 'exit rulings settings invalid'],
    [() => { throw new Error('denied'); }, 'exit rulings settings unreadable'],
  ])('fails closed on invalid/unreadable settings', (readFile, error) => {
    expect(resolveExitRulingsPath({ readFile })).toEqual({ errors: [error] });
    expect(readExitRulingPrs({ readFile })).toEqual({ prs: new Set(), errors: [error] });
  });
  it('unreadable ledger keeps the old error', () => {
    const readFile = () => { throw new Error('denied'); };
    expect(readExitRulingsText({ path: 'fixture-ledger', readFile })).toEqual({ errors: ['exit rulings unreadable'] });
    expect(readExitRulingPrs({ path: 'fixture-ledger', readFile })).toEqual({ prs: new Set(), errors: ['exit rulings unreadable'] });
  });
});
