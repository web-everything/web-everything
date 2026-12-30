// @vitest-environment node
// The follow-up filings owed: written before the accept, claimed by one, removed only when the card is there. Every
// process here is made up: the start-time and liveness probes are injected.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { buildRoundCardsFilingInput, roundCardsFindingKeys, roundCardsHeadMarker, roundCardsHeldKeys } from '../../lib/review-loop-policy.mjs';
import { parseFilingItems, reduceFilingInput } from '../../lib/card-dedupe.mjs';
import { withReadSink } from '../../lib/review-speculative-red-team.mjs';
import { createFileOutbox, outboxAt, outboxKey } from '../../lib/follow-up-outbox.mjs';
import { createRegistry } from '../registry.mjs';
import { createMemoryRunStore } from '../run-store.mjs';
import { judgeOutcome } from '../cli-adapter.mjs';
import { REVIEW_EFFECTS, reviewPrOperation } from '../review-pr.mjs';
import { createReviewPassPrReader, findFiledRoundCardsCard, runReviewLoopOnce } from '../review-loop-cli.mjs';
import { runLandPreventionCardCli } from '../land-prevention-card.mjs';
import { spawnPreventionLandingJob } from '../../lib/prevention-landing-job.mjs';

const repo = 'web-everything/web-everything', head = 'a'.repeat(40), PLAIN = 'blocks/button/button.ts';
const ident = { repo, pr: 1234, head, part: 'p1' };

let root, dir, processes;
const probes = pid => ({ pid, alive: p => processes.has(p), startOf: p => processes.get(p) ?? null });
const open = (pid = 100) => createFileOutbox(dir, probes(pid));
const records = () => readdirSync(dir).filter(n => n.endsWith('.json')).map(n => JSON.parse(readFileSync(join(dir, n), 'utf8')));

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'follow-up-outbox-'));
  dir = join(root, 'outbox');
  processes = new Map([[100, 'start-a']]);
  mkdirSync(join(root, '.conveyor'), { recursive: true });
  writeFileSync(join(root, '.conveyor', 'run-scorecards.json'), JSON.stringify({ version: 1, records: [] }));
  vi.stubEnv('CONVEYOR_STATE_ROOT', root);
  vi.stubEnv('WE_RED_TEAM_SKIP_NO_WAY_IN', '1');
});
afterEach(() => { vi.unstubAllEnvs(); rmSync(root, { recursive: true, force: true }); });

describe('the claim', () => {
  it('a live claim is never taken over; a dead one is', () => {
    expect(open(100).claim(ident, 'r1').ok).toBe(true);
    processes.set(200, 'start-b');
    expect(open(200).claim(ident, 'r2').ok).toBe(false);
    processes.delete(100);
    expect(open(200).claim(ident, 'r2').ok).toBe(true);
    expect(records()[0]).toMatchObject({ runs: ['r1', 'r2'], tries: 2, claim: { pid: 200, start: 'start-b' } });
  });

  it('a process id used again by another process is a dead claim', () => {
    open(100).claim(ident, 'r1');
    processes.set(100, 'start-later');
    processes.set(200, 'start-b');
    expect(open(200).claim(ident, 'r2').ok).toBe(true);
  });

  it('an unreadable record is named and stays until it is set aside, and the others are still listed', () => {
    open().owe(ident, 'r1');
    const bad = 'b'.repeat(64);
    writeFileSync(join(dir, `${bad}.json`), '{ half');
    const { records: listed, unreadable } = open().list();
    expect(unreadable).toEqual([bad]);
    expect(listed.map(r => r.key)).toEqual([outboxKey(ident)]);
    expect(readdirSync(dir)).toContain(`${bad}.json`);
    open().setAside(bad);
    expect(readdirSync(dir)).toContain(`${bad}.json.unreadable`);
    expect(open().list().unreadable).toEqual([]);
  });
});

const reader = () => ({ pr, repo: r }) => ({
  state: 'OPEN', clearerId: undefined, createdAt: '', comments: [],
  detail: { pr, repo: r, title: 'a change', url: `https://example.invalid/${pr}`, labels: ['review:pending'], humanRequired: false,
    reviewClass: 'pending', disposition: { mode: 'converge', autoLand: false }, escalationReason: [], advisoryComment: null,
    humanComment: null, diffStat: [{ path: PLAIN, additions: 1, deletions: 0 }] },
  headRefName: 'lane/thing', body: 'd', net: { paths: [PLAIN], base: 'abc123', rev: head, scored: true },
  diff: { text: '--- a/x\n+++ b/x\n+one line\n', scored: true },
});
const BLOCKING = { summary: 'one finding', findings: [{ summary: 'the guard is inverted', file: PLAIN, line: 4, disposition: 'blocker',
  impactIfUnfixed: 'degraded', category: 'style' }] };
const CLEAN = { summary: 'nothing blocking', findings: [] };

describe('a claim is fenced by its token', () => {
  const key = outboxKey(ident);
  const stored = () => records()[0];
  /** Process 100 claims and dies; process 200 takes over. */
  const takenOver = () => {
    const first = open(100).claim(ident, 'r1');
    processes.delete(100);
    processes.set(200, 'start-b');
    return { first, second: open(200).claim(ident, 'r2') };
  };

  it('every claim has a token of its own', () => {
    const { first, second } = takenOver();
    expect(first.token).toEqual(expect.any(String));
    expect(second.token).not.toBe(first.token);
    expect(stored().claim.token).toBe(second.token);
  });

  it('a job started for an older claim adopts nothing', () => {
    const { first, second } = takenOver();
    expect(open(42).adopt(key, first.token)).toBe(false);
    expect(stored().claim).toMatchObject({ pid: 200, token: second.token });
    expect(open(43).adopt(key, second.token)).toBe(true);
    expect(stored().claim.pid).toBe(43);
  });

  it('a hand over from an older claim, or to a child whose start time cannot be read, writes nothing', () => {
    const { first, second } = takenOver();
    processes.set(42, 'start-job');
    open(100).handOver(key, 42, first.token);
    expect(stored().claim.pid).toBe(200);
    open(200).handOver(key, 77, second.token);
    expect(stored().claim.pid).toBe(200);
    open(200).handOver(key, 42, second.token);
    expect(stored().claim).toEqual({ pid: 42, start: 'start-job', token: second.token });
  });

  it('a process that does not hold the claim hands nothing over, even with its token', () => {
    const { second } = takenOver();
    processes.set(42, 'start-job');
    const before = stored();
    open(300).handOver(key, 42, second.token);
    expect(stored()).toEqual(before);
  });

  it('only the holder releases', () => {
    const { first, second } = takenOver();
    open(100).release(key, 'x', { token: first.token });
    open(300).release(key, 'x', { token: second.token });
    expect(stored().claim).toMatchObject({ pid: 200 });
    open(200).release(key, 'x', { token: second.token });
    expect(stored().claim).toBeNull();
    open(200).release(key, 'x', { token: second.token, spent: true });
    expect(stored().spent).toBe(false);
  });

  it('a claim written without a token matches a job started without one', () => {
    open().owe(ident, 'r1');
    writeFileSync(join(dir, `${key}.json`), JSON.stringify({ ...stored(), claim: { pid: 100, start: 'start-a' } }));
    expect(open(42).adopt(key)).toBe(true);
  });

  it('a claim without a numeric process id is unreadable', () => {
    open().owe(ident, 'r1');
    writeFileSync(join(dir, `${key}.json`), JSON.stringify({ ...stored(), claim: {} }));
    expect(open().list().unreadable).toEqual([key]);
  });
});

describe('what the outbox promises', () => {
  const key = outboxKey(ident);

  it.each([['stored', null, 'start-a'], ['probed', 'start-a', null]])('an unreadable %s start time keeps a live claim', (_which, saved, probed) => {
    processes.set(100, saved);
    open(100).claim(ident, 'r1');
    processes.set(100, probed);
    processes.set(200, 'start-b');
    expect(open(200).claim(ident, 'r2').ok).toBe(false);
  });

  it('a removed record is never brought back', () => {
    const box = open(100);
    const { token } = box.claim(ident, 'r1');
    box.remove(key);
    box.handOver(key, 100, token);
    box.adopt(key, token);
    box.release(key, 'x', { token });
    box.alerted(key);
    expect(records()).toEqual([]);
  });

  it('records are listed oldest first', () => {
    for (const [part, at] of [['late', '2003'], ['early', '2001'], ['middle', '2002']]) {
      createFileOutbox(dir, { ...probes(100), now: () => at }).owe({ ...ident, part }, 'r1');
    }
    expect(open().list().records.map(r => r.part)).toEqual(['early', 'middle', 'late']);
  });
});

/** One start of the loop over a shared run store and record folder, as process `pid`. */
async function loop({ store, fileItem, pid = 100, id = 'review-pr-o1', resume = null, outbox = open(pid), label, publishNeedsYou = vi.fn(), findHeld = () => [], answer = null, failing = null, first = BLOCKING,
  findFiled = () => null, thread = () => ({ headRefOid: head, comments: [] }), log = () => {}, pr = 1234, extra = {} }) {
  const declaration = reviewPrOperation({ readPr: input => ({ ...reader()(input), ...extra }), minNonClaudeSeats: 0 });
  const registry = createRegistry();
  registry.register(declaration);
  const seen = [];
  let calls = 0;
  const out = await runReviewLoopOnce({ declaration, registry, argv: resume ? [`--resume=${resume}`, ...(answer ? [`--answer=${answer}`] : [])] : [`--pr=${pr}`, `--repo=${repo}`], store,
    outbox, fileItem, publishNeedsYou, appendLearning: vi.fn(), mintRunId: () => id,
    sinks: Object.fromEntries(Object.values(REVIEW_EFFECTS).map(type => [type, async () => {
      if (type === REVIEW_EFFECTS.LABEL && label) await label();
      if (type === failing) throw new Error('not written');
      seen.push(type);
      return { ok: true };
    }])),
    makeJudge: () => async () => judgeOutcome(calls++ === 0 ? first : CLEAN, {}),
    findFiledRoundCards: findFiled, findHeldRoundFindings: findHeld, findFiledPrevention: () => null, readAcceptancePr: thread,
    advisorySettings: () => ({ value: { mode: 'off' } }), recordAdvisoryLoops: () => null, recordAdvisoryRating: () => null,
    advisoryLog: log });
  return { out, seen, publishNeedsYou };
}
const queued = pid => vi.fn(async () => ({ code: 0, lines: [JSON.stringify({ queued: true, handle: `pid:${pid}` })] }));
const filed = () => vi.fn(async () => ({ code: 0, lines: [JSON.stringify({ verdict: { rel: 'backlog/x-1.md' } })] }));
/** A later start that reviews nothing of its own: the same completed or parked run, resumed. */
const restart = (o) => loop({ pid: 300, ...o });

describe('the record through the loop', () => {
  it('stands before the accept is published and goes when the card is there', async () => {
    const atPublication = [];
    const fileItem = filed();
    await loop({ store: createMemoryRunStore(), fileItem, label: () => atPublication.push(records().length) });
    expect(atPublication).toEqual([1]);
    expect(fileItem).toHaveBeenCalledTimes(1);
    expect(records()).toEqual([]);
  });

  it('killed after the record and before the accept: nothing is filed for an accept nobody published, and the record stays', async () => {
    const store = createMemoryRunStore();
    const real = open(100);
    const fileItem = filed();
    // The record is written, then the process dies before the accept is recorded.
    const first = await loop({ store, fileItem, outbox: { ...real, owe: (...a) => { real.owe(...a); throw new Error('killed'); } } });
    expect(first.seen).not.toContain(REVIEW_EFFECTS.LABEL);
    processes = new Map([[300, 'start-c']]);
    // Another request's start leaves it alone: no accept was published.
    const later = open(300);
    expect(records()).toMatchObject([{ claim: null, tries: 0 }]);
    expect(later.list().records).toHaveLength(1);
    expect(fileItem).not.toHaveBeenCalled();
    // The accept comes later: filed once, record gone.
    await restart({ store, fileItem, resume: 'review-pr-o1' });
    expect(fileItem).toHaveBeenCalledTimes(1);
    expect(records()).toEqual([]);
  });

  it('the record of a run whose accept was not published waits untouched through later starts', async () => {
    const store = createMemoryRunStore();
    const real = open(100);
    await loop({ store, fileItem: filed(), outbox: { ...real, owe: (...a) => { real.owe(...a); throw new Error('killed'); } } });
    processes = new Map([[300, 'start-c']]);
    const fileItem = filed();
    const publishNeedsYou = vi.fn();
    for (const id of ['review-pr-o2', 'review-pr-o3', 'review-pr-o4', 'review-pr-o5']) {
      await restart({ store, fileItem, id, first: CLEAN, publishNeedsYou });
    }
    expect(records()).toMatchObject([{ tries: 0, alerted: false, claim: null }]);
    expect(publishNeedsYou).not.toHaveBeenCalled();
    expect(fileItem).not.toHaveBeenCalled();
    await restart({ store, fileItem, resume: 'review-pr-o1' });
    expect(fileItem).toHaveBeenCalledTimes(1);
    expect(records()).toEqual([]);
  });

  it('killed after the accept and before the filing: the next start files it', async () => {
    const store = createMemoryRunStore();
    const died = open(100);
    // The process is gone when the filing would start: the claim is never taken.
    await loop({ store, fileItem: filed(), outbox: { ...died, claim: () => { throw new Error('killed'); } } });
    expect(records()).toHaveLength(1);
    processes = new Map([[300, 'start-c']]);
    const fileItem = filed();
    await restart({ store, fileItem, resume: 'review-pr-o1' });
    expect(fileItem).toHaveBeenCalledTimes(1);
    expect(records()).toEqual([]);
  });

  it('a filing job killed before it reports is found and started again, three times; then one alert and the record stays', async () => {
    const store = createMemoryRunStore();
    processes.set(2001, 'start-job');
    await loop({ store, fileItem: queued(2001) });
    const job = queued(2002);
    const fileItem = vi.fn(input => { processes.set(2002, 'start-job'); return job(input); });
    const publishNeedsYou = vi.fn();
    for (let i = 0; i < 4; i += 1) {
      // Every earlier process, parent and job, is gone by the next start.
      processes = new Map([[300 + i, 'start-c']]);
      await restart({ store, fileItem, pid: 300 + i, resume: 'review-pr-o1', publishNeedsYou });
    }
    expect(fileItem).toHaveBeenCalledTimes(2);
    expect(publishNeedsYou).toHaveBeenCalledTimes(1);
    expect(publishNeedsYou.mock.calls[0][0]).toMatchObject({ repo, pr: 1234, head, kind: 'follow-up-filing-stuck' });
    expect(records()).toHaveLength(1);
  });

  it('two resumes at once start one job', async () => {
    const store = createMemoryRunStore();
    await loop({ store, fileItem: filed(), outbox: { ...open(100), claim: () => { throw new Error('killed'); } } });
    processes = new Map([[300, 'start-c'], [400, 'start-d'], [2001, 'start-job']]);
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    const fileItem = vi.fn(async () => { await gate; return { code: 0, lines: [JSON.stringify({ queued: true, handle: 'pid:2001' })] }; });
    const both = [300, 400].map(pid => loop({ store, fileItem, pid, resume: 'review-pr-o1' }));
    await new Promise(resolve => setTimeout(resolve, 100));
    release();
    await Promise.all(both);
    expect(fileItem).toHaveBeenCalledTimes(1);
  });

  it('a record whose findings another split carded is removed without filing', async () => {
    const store = createMemoryRunStore();
    await loop({ store, fileItem: queued(2001) });
    expect(records()[0].keys).toHaveLength(1);
    processes = new Map([[300, 'start-c']]);
    const fileItem = filed();
    await restart({ store, fileItem, resume: 'review-pr-o1',
      findHeld: () => [{ num: '1', path: 'backlog/1-other.md', queued: false, identities: records()[0]?.keys ?? [] }] });
    expect(fileItem).not.toHaveBeenCalled();
    expect(records()).toEqual([]);
  });

  it('a record that cannot be written stops the accept and the run holds', async () => {
    writeFileSync(dir, 'not a folder');
    const fileItem = filed();
    const { out, seen } = await loop({ store: createMemoryRunStore(), fileItem });
    expect(out.code).toBe(1);
    expect(out.stopped).toBe('confirm');
    expect(out.run.findings.confirm).toBeUndefined();
    expect(seen).not.toContain(REVIEW_EFFECTS.LABEL);
    expect(fileItem).not.toHaveBeenCalled();
    expect(out.lines.join('\n')).toContain('FAILED to record the follow-up card owed');
  });

  it('the job is started with the token of the claim it takes', async () => {
    processes.set(2001, 'start-job');
    const fileItem = queued(2001);
    await loop({ store: createMemoryRunStore(), fileItem });
    expect(records()[0].claim).toEqual({ pid: 2001, start: 'start-job', token: expect.any(String) });
    expect(fileItem.mock.calls[0][0].outboxToken).toBe(records()[0].claim.token);
  });

  it('an explicit accept whose debt cannot be written publishes nothing', async () => {
    const store = createMemoryRunStore();
    writeFileSync(dir, 'not a folder');
    // The first start cannot write the debt either, so the run is parked for an operator's answer.
    await loop({ store, fileItem: filed() });
    const fileItem = filed();
    const { out, seen } = await restart({ store, fileItem, resume: 'review-pr-o1', answer: 'accept' });
    expect(out.code).toBe(1);
    expect(seen).not.toContain(REVIEW_EFFECTS.LABEL);
    expect(fileItem).not.toHaveBeenCalled();
    expect(out.lines.join('\n')).toContain('FAILED to record the follow-up card owed');
  });

  it('a failure on one record does not stop the next one', async () => {
    const store = createMemoryRunStore();
    await loop({ store, fileItem: filed(), outbox: { ...open(100), claim: () => { throw new Error('killed'); } } });
    createFileOutbox(dir, { ...probes(100), now: () => '2000' }).owe({ ...ident, part: 'older' }, 'review-pr-o1');
    processes = new Map([[300, 'start-c']]);
    const real = open(300);
    let calls = 0;
    const live = claim => { calls += 1; if (calls === 1) throw new Error('boom'); return real.live(claim); };
    const fileItem = filed();
    // The start itself resumes a run that owes nothing, so only the recovery can file.
    const done = store.read('review-pr-o1');
    store.write({ ...done, id: 'review-pr-other', verdict: { ...done.verdict, followUps: [] } });
    await restart({ store, fileItem, resume: 'review-pr-other', outbox: { ...real, live } });
    expect(fileItem).toHaveBeenCalledTimes(1);
    expect(records().map(r => r.part)).toEqual(['older']);
  });

  it('an unreadable record is set aside only after its alert was taken', async () => {
    const bad = 'b'.repeat(64);
    mkdirSync(dir, { recursive: true });
    // Made-up values only.
    writeFileSync(join(dir, `${bad}.json`), 'password = "made up value"\ntoken_x=madeupva');
    const failing = vi.fn(() => { throw new Error('feed busy'); });
    await loop({ store: createMemoryRunStore(), fileItem: filed(), publishNeedsYou: failing });
    expect(failing).toHaveBeenCalledTimes(1);
    expect(readdirSync(dir)).toContain(`${bad}.json`);
    const publishNeedsYou = vi.fn();
    for (const id of ['review-pr-o2', 'review-pr-o3']) await loop({ store: createMemoryRunStore(), fileItem: filed(), id, publishNeedsYou });
    expect(publishNeedsYou).toHaveBeenCalledTimes(1);
    expect(publishNeedsYou.mock.calls[0][0]).toMatchObject({ kind: 'follow-up-record-unreadable', head: bad });
    expect(JSON.stringify(publishNeedsYou.mock.calls)).not.toMatch(/made up|madeupva/);
    expect(readdirSync(dir)).toContain(`${bad}.json.unreadable`);
  });

  it('finishing another run\'s filing keeps what that run saved in the meantime', async () => {
    const store = createMemoryRunStore();
    await loop({ store, fileItem: filed(), outbox: { ...open(100), claim: () => { throw new Error('killed'); } } });
    processes = new Map([[300, 'start-c']]);
    const done = store.read('review-pr-o1');
    store.write({ ...done, id: 'review-pr-other', verdict: { ...done.verdict, followUps: [] } });
    const file = filed();
    // The other process saves its run while the card is being filed.
    const fileItem = vi.fn(async input => {
      const run = store.read('review-pr-o1');
      store.write({ ...run, input: { ...run.input, savedMeanwhile: true } });
      return file(input);
    });
    await restart({ store, fileItem, resume: 'review-pr-other' });
    expect(fileItem).toHaveBeenCalledTimes(1);
    expect(store.read('review-pr-o1').input).toMatchObject({ savedMeanwhile: true, roundCardsParts: [expect.objectContaining({ path: 'backlog/x-1.md' })] });
  });

  it('an answer that shows neither a card nor a job leaves a spent record', async () => {
    await loop({ store: createMemoryRunStore(), fileItem: vi.fn(async () => ({ code: 0, lines: ['{}'] })) });
    expect(records()).toMatchObject([{ spent: true }]);
  });

  it.each([
    ['an accept that was recorded and never published files nothing', REVIEW_EFFECTS.LABEL, 0],
    ['an accept published by a run that stopped later is filed for', REVIEW_EFFECTS.LEDGER, 1],
  ])('%s', async (_name, failing, filings) => {
    const store = createMemoryRunStore();
    const { out } = await loop({ store, fileItem: filed(), failing });
    expect(out.stopped).not.toBe('complete');
    expect(store.read('review-pr-o1').findings.confirm).toBe('accept');
    processes = new Map([[300, 'start-c']]);
    // The next start's own review owes nothing, so only the recovery can file.
    const fileItem = filed();
    await restart({ store, fileItem, id: 'review-pr-o2', first: CLEAN });
    expect(fileItem).toHaveBeenCalledTimes(filings);
    expect(records()).toHaveLength(1 - filings);
  });

  it.each([
    ['a request number that is no integer', { pr: '1234' }],
    ['a commit that is neither text nor null', { head: 7 }],
    ['an empty list of keys', { keys: [] }],
    ['keys that are not text', { keys: [1] }],
    ['keys that are not a list', { keys: 'a' }],
  ])('a record with %s is unreadable', (_name, wrong) => {
    open().owe(ident, 'r1');
    writeFileSync(join(dir, `${outboxKey(ident)}.json`), JSON.stringify({ ...records()[0], ...wrong }));
    expect(open().list()).toEqual({ records: [], unreadable: [outboxKey(ident)] });
  });

  it('a record whose runs are all gone gets one alert after three tries', async () => {
    open().owe(ident, 'review-pr-gone');
    const publishNeedsYou = vi.fn();
    const told = [];
    for (let i = 1; i <= 5; i += 1) {
      await loop({ store: createMemoryRunStore(), fileItem: filed(), id: `review-pr-o${i}`, first: CLEAN, publishNeedsYou });
      told.push(publishNeedsYou.mock.calls.length);
    }
    expect(told).toEqual([0, 0, 0, 1, 1]);
    expect(publishNeedsYou.mock.calls[0][0]).toMatchObject({ kind: 'follow-up-filing-stuck' });
  });

  it('two processes that compete for one record get one claim and one try', async () => {
    const source = new URL('../../lib/follow-up-outbox.mjs', import.meta.url).href;
    const script = `import { createFileOutbox } from ${JSON.stringify(source)};
      console.log('ready');
      console.log(createFileOutbox(${JSON.stringify(dir)}).claim(${JSON.stringify(ident)}, 'r').ok);
      // Stays alive, so that its claim is live while the other one asks.
      process.stdin.resume();`;
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, '.lock'), `${process.pid}\n`);
    const children = [1, 2].map(() => spawn(process.execPath, ['--input-type=module', '-e', script], { stdio: ['pipe', 'pipe', 'inherit'] }));
    try {
      const lines = children.map(child => createInterface({ input: child.stdout })[Symbol.asyncIterator]());
      for (const out of lines) expect((await out.next()).value).toBe('ready');
      const answers = lines.map(async out => (await out.next()).value);
      // While the lock is held neither child gets an answer.
      expect(await Promise.race([...answers, new Promise(resolve => setTimeout(resolve, 500, 'blocked'))])).toBe('blocked');
      rmSync(join(dir, '.lock'));
      const got = await Promise.all(answers);
      expect(got.sort()).toEqual(['false', 'true']);
      expect(records()).toMatchObject([{ tries: 1 }]);
    } finally {
      for (const child of children) child.kill();
    }
  });

  it('a failed filing leaves the kind of the failure on the record, never its text', async () => {
    await loop({ store: createMemoryRunStore(), fileItem: vi.fn(async () => ({ code: 1, lines: ['password = "made up value"\ntoken_x=madeupva'] })) });
    expect(records()).toHaveLength(1);
    expect(JSON.stringify(records())).not.toMatch(/made up|madeupva|inverted/);
  });
});

describe('a queued receipt kept before the outbox', () => {
  /** A first start as the old code left it: a queued receipt without the `owed` mark, and no record. */
  const legacy = async () => {
    const store = createMemoryRunStore();
    await loop({ store, fileItem: queued(2001), outbox: createFileOutbox(join(root, 'before'), probes(100)) });
    const run = store.read('review-pr-o1');
    const strip = ({ owed, ...receipt }) => receipt;
    store.write({ ...run, input: { ...run.input, roundCardsFiling: strip(run.input.roundCardsFiling), roundCardsParts: run.input.roundCardsParts.map(strip) } });
    return store;
  };

  it.each([['alive', true, 0], ['dead', false, 1]])('records debt for a legacy queued receipt without an outbox record, job %s', async (_name, alive, filings) => {
    const store = await legacy();
    processes = new Map([[300, 'start-c'], ...(alive ? [[2001, 'start-job']] : [])]);
    const fileItem = filed();
    const atPublication = [];
    await restart({ store, fileItem, id: 'review-pr-o2', label: () => atPublication.push(records().length) });
    expect(atPublication).toEqual([1]);
    expect(fileItem).toHaveBeenCalledTimes(filings);
    expect(records()).toHaveLength(1 - filings);
    if (alive) expect(records()[0]).toMatchObject({ runs: ['review-pr-o2'], claim: { pid: 2001 } });
  });
});

describe('a start that files for an earlier run', () => {
  it.each([['of the same request', 1234], ['of another request', 99]])('never sinks the read of an earlier run %s', async (_name, pr) => {
    const plain = createMemoryRunStore();
    await loop({ store: plain, fileItem: filed(), outbox: { ...open(100), claim: () => { throw new Error('killed'); } } });
    processes = new Map([[300, 'start-c']]);
    const sunk = [];
    const store = withReadSink(plain, '/tmp/sink.json', { request: { pr, repo }, write: (_p, t) => sunk.push(JSON.parse(t)) });
    const fileItem = filed();
    await restart({ store, fileItem, id: 'review-pr-o2', first: CLEAN, pr });
    expect(fileItem).toHaveBeenCalledTimes(1);
    expect(sunk.map(s => [s.runId, Number(s.pr)])).toEqual([['review-pr-o2', pr]]);
    expect(plain.read('review-pr-o1').input.roundCardsParts).toHaveLength(1);
  });
});

describe('a refused claim counts only the job that holds it', () => {
  const extra = { roundBudget: 3, reviewRound: 4 };

  it('a dead job\'s receipt is no card while the replacement has started no job', async () => {
    vi.stubEnv('WE_RED_TEAM_SKIP_NO_WAY_IN', '0');
    const store = createMemoryRunStore();
    processes.set(2001, 'start-job');
    const first = await loop({ store, extra, fileItem: queued(2001), failing: REVIEW_EFFECTS.LABEL });
    expect(first.seen).not.toContain(REVIEW_EFFECTS.LABEL);
    expect(records()).toMatchObject([{ claim: { pid: 2001 } }]);
    // The job dies; another start takes the claim and has not started its job yet.
    processes = new Map([[200, 'start-b'], [300, 'start-c']]);
    let release, entered;
    const gate = new Promise(resolve => { release = resolve; });
    const started = new Promise(resolve => { entered = resolve; });
    const replacement = loop({ store, extra, pid: 200, id: 'review-pr-o2',
      fileItem: vi.fn(async () => { entered(); await gate; return { code: 1, lines: ['lane pool exhausted'] }; }) });
    await started;
    const fileItem = filed();
    const { out, seen } = await loop({ store, extra, pid: 300, id: 'review-pr-o3', fileItem });
    release();
    const other = await replacement;
    expect(out.lines.join('\n')).toContain('another start is filing this card');
    expect(seen).not.toContain(REVIEW_EFFECTS.LABEL);
    expect(fileItem).not.toHaveBeenCalled();
    expect(other.seen).not.toContain(REVIEW_EFFECTS.LABEL);
  });

  it('after an accept, a claim with no started job leaves the card owed, not queued', async () => {
    processes.set(200, 'start-b');
    const real = open(100);
    const fileItem = filed();
    const { out } = await loop({ store: createMemoryRunStore(), fileItem,
      outbox: { ...real, claim: (ident, runId, o) => { open(200).claim(ident, 'r-other'); return real.claim(ident, runId, o); } } });
    expect(fileItem).not.toHaveBeenCalled();
    expect(out.lines.join('\n')).toContain('1 of 1 follow-up cards are still owed');
    expect(records()).toHaveLength(1);
  });
});

describe('a finding dropped as tracked takes its id with it', () => {
  it('the reduced card holds the id of the finding it kept and not of the other', () => {
    const cards = [{ summary: 'first one', file: PLAIN, line: 4 }, { summary: 'second one', file: PLAIN, line: 40 }];
    const keys = roundCardsFindingKeys(cards);
    const input = buildRoundCardsFilingInput({ repo, pr: 1234, head, keys, decision: { rule: 'round-budget', round: 4, k: 3, cards } });
    const items = parseFilingItems(input.digest);
    expect(items).toHaveLength(2);
    const held = digest => roundCardsHeldKeys(`# T\n\n${digest}\n`);
    expect(held(input.digest)).toEqual(keys);
    const reduced = reduceFilingInput(input, [items[1]], [{ item: items[0], card: { id: 'x1y2z3' } }]);
    expect(held(reduced.digest)).toEqual([keys[1]]);
    expect(reduced.digest).not.toContain(keys[0]);
  });
});

describe('an accept that reached GitHub and was not noted', () => {
  const LABELLED = { labels: [{ name: 'review:accepted' }] };
  const stamp = (login, sha = head, live = LABELLED) => () => ({ headRefOid: head, ...live,
    comments: [{ author: { login }, body: `<!-- reviewed-sha: ${sha} -->` }] });
  const merged = oid => stamp('web-everything', head, { state: 'MERGED', headRefOid: oid, labels: [] });
  const unreadable = () => { throw new Error('password = "made up value"\ntoken_x=madeupva'); };

  it.each([
    ['recovers a published accept whose LABEL acknowledgement was not persisted', stamp('web-everything'), 1],
    ['keeps the filing owed when the thread cannot be read', unreadable, 0],
    ['files nothing for an accept the thread does not show', () => ({ headRefOid: head, comments: [] }), 0],
    ['does not take the marker of another account', stamp('mallory'), 0],
    ['does not take the marker of another commit', stamp('web-everything', 'b'.repeat(40)), 0],
    ['does not take a marker alone: the label comes after it', stamp('web-everything', head, { labels: [{ name: 'review:pending' }] }), 0],
    ['does not take a marker whose request shows nothing', stamp('web-everything', head, {}), 0],
    ['takes a marker on a request merged with this head', merged(head), 1],
    ['does not take a marker on a request merged with another head', merged('b'.repeat(40)), 0],
  ])('%s', async (_name, thread, filings) => {
    const store = createMemoryRunStore();
    await loop({ store, fileItem: filed(), failing: REVIEW_EFFECTS.LABEL });
    processes = new Map([[300, 'start-c']]);
    const fileItem = filed();
    const said = [];
    await restart({ store, fileItem, id: 'review-pr-o2', first: CLEAN, thread, log: line => said.push(line) });
    expect(fileItem).toHaveBeenCalledTimes(filings);
    expect(records()).toHaveLength(1 - filings);
    expect(said.join('\n').includes('stays owed')).toBe(thread === unreadable);
    expect(said.join('\n')).not.toMatch(/made up|madeupva/);
  });
});

describe('the acceptance read of the recovery', () => {
  it('asks for state and labels only when the recovery asks', () => {
    const asked = [];
    const exec = vi.fn((_cmd, args) => {
      asked.push(args.at(-1));
      return JSON.stringify(args.at(-1).startsWith('state')
        ? { state: 'MERGED', labels: [{ name: 'a' }], headRefOid: head } : { headRefOid: head, body: 'b', createdAt: 'd' });
    });
    const read = createReviewPassPrReader({ exec, readComments: () => [] });
    const plain = read({ repo, pr: 7 }, { refreshHead: true });
    expect(plain).not.toHaveProperty('state');
    expect(read({ repo, pr: 7 }, { refreshHead: true, acceptState: true }))
      .toMatchObject({ state: 'MERGED', labels: [{ name: 'a' }], headRefOid: head });
    expect(asked).toEqual(['headRefOid,body,createdAt', 'headRefOid,body,createdAt', 'state,labels,headRefOid']);
  });
});

describe('each check on its own', () => {
  const card = text => ({ cards: () => [{ name: '1-card.md', text }] });
  const opening = 'Filed mechanically by the unattended review loop: ';

  it('a run whose accept was not published is named on the record a later accept leans on', async () => {
    const store = createMemoryRunStore();
    const two = { summary: 'two findings', findings: [BLOCKING.findings[0], { ...BLOCKING.findings[0], line: 40 }] };
    await loop({ store, fileItem: filed(), first: two, failing: REVIEW_EFFECTS.LABEL });
    const box = open(100);
    const [record] = box.list().records;
    expect(record.keys).toHaveLength(2);
    processes.set(2001, 'start-job');
    box.handOver(record.key, 2001, box.claim(record, null).token);
    await loop({ store, fileItem: filed(), id: 'review-pr-o2' });
    expect(records()).toMatchObject([{ part: record.part, runs: ['review-pr-o1', 'review-pr-o2'] }]);
  });

  it('the head marker counts only in the opening sentence', () => {
    const text = sha => `# T\n\n${opening}${roundCardsHeadMarker(sha)}.\n\nAlso ${roundCardsHeadMarker(head)}.\n`;
    expect(findFiledRoundCardsCard({ title: 'T' }, { head, ...card(text(head)) })).not.toBeNull();
    expect(findFiledRoundCardsCard({ title: 'T' }, { head, ...card(text('b'.repeat(40))) })).toBeNull();
  });

  it('every finding id must be on the found card', () => {
    const digest = ids => `${opening}x (finding ids \`${ids}\`) was accepted because y.\n1. \`a\` — one\n2. \`b\` — two\n`;
    const find = ids => findFiledRoundCardsCard({ title: 'T', digest: digest('aaaa.0,bbbb.0') }, card(`# T\n\n${digest(ids)}`));
    expect(find('aaaa.0,bbbb.0')).not.toBeNull();
    expect(find('aaaa.0,cccc.0')).toBeNull();
  });

  it('a card that lands while the filing is planned clears the record', async () => {
    let asked = 0;
    // Asked before the accept, then when the parts are planned; the card is there at the filing.
    const findFiled = () => ((asked += 1) > 2 ? { num: '1', path: 'backlog/1-card.md' } : null);
    const fileItem = filed();
    await loop({ store: createMemoryRunStore(), fileItem, findFiled });
    expect(fileItem).not.toHaveBeenCalled();
    expect(records()).toEqual([]);
  });

  it('a landed card clears a record whose tries are used up, without an alert', async () => {
    const store = createMemoryRunStore();
    await loop({ store, fileItem: filed(), outbox: { ...open(100), claim: () => { throw new Error('killed'); } } });
    writeFileSync(join(dir, `${open().list().records[0].key}.json`), JSON.stringify({ ...records()[0], tries: 3 }));
    processes = new Map([[300, 'start-c']]);
    const done = store.read('review-pr-o1');
    store.write({ ...done, id: 'review-pr-other', verdict: { ...done.verdict, followUps: [] } });
    const publishNeedsYou = vi.fn();
    await restart({ store, fileItem: filed(), resume: 'review-pr-other', publishNeedsYou, findFiled: () => ({ num: '1', path: 'backlog/1-card.md' }) });
    expect(publishNeedsYou).not.toHaveBeenCalled();
    expect(records()).toEqual([]);
  });
});

describe('the command', () => {
  it('uses the outbox that outlives the process: a debt left there is found again by the next start', () => {
    const state = join(root, 'daemon-state');
    const box = createFileOutbox(join(state, 'conveyor-state', 'follow-up-outbox'), probes(100));
    box.owe(ident, 'review-pr-gone');
    const command = fileURLToPath(new URL('../review-loop-cli.mjs', import.meta.url));
    // A resume of a run that does not exist: the start finishes what is owed and then stops, with no network.
    const start = () => spawnSync(process.execPath, [command, '--resume=review-pr-missing'],
      { env: { PATH: process.env.PATH, HOME: root, WE_DAEMON_STATE_DIR: state }, encoding: 'utf8', timeout: 60_000 });
    for (const tries of [1, 2]) {
      const out = start();
      expect(box.list().records, out.stderr).toMatchObject([{ tries, runs: ['review-pr-gone'] }]);
    }
  }, 150_000);
});

describe('the filing job', () => {
  const jobArgs = () => {
    let argv;
    const { key, token } = open().claim(ident, 'r1');
    spawnPreventionLandingJob({ title: 't', kind: 'story', size: '2', digest: 'd', scope: 'we:a.ts', queue: 'true', outbox: join(dir, `${key}.json`), outboxToken: token },
      { spawnDetached: args => { argv = args.slice(1); return { pid: 42 }; }, logPathFor: () => 'job.log', resolveSettingsEnv: () => null });
    return argv;
  };
  const run = (land, argv = jobArgs()) => runLandPreventionCardCli(argv,
    { land, publishNeedsYou: vi.fn(), appendLearning: vi.fn(), write: () => {}, writeErr: () => {} });

  it('files nothing when another claim took its record over', async () => {
    const argv = jobArgs();
    processes.delete(100);
    processes.set(200, 'start-b');
    open(200).claim(ident, 'r2');
    const before = records();
    const land = vi.fn(async () => ({ ok: true, step: 'done' }));
    // Made-up values only: what the job was given never reaches what it says.
    const said = [];
    await runLandPreventionCardCli([...argv, '--digest=password = "made up value"\ntoken_x=madeupva'],
      { land, publishNeedsYou: vi.fn(), appendLearning: vi.fn(), write: line => said.push(line), writeErr: line => said.push(line) });
    expect(land).not.toHaveBeenCalled();
    expect(records()).toEqual(before);
    expect(said.join('')).toContain('nothing filed');
    expect(said.join('')).not.toMatch(/made up|madeupva/);
  });

  it('that throws while landing is not tried again', async () => {
    await run(async () => { throw new Error('boom'); });
    expect(records()).toMatchObject([{ spent: true }]);
    expect(open().claim(ident, 'r2')).toMatchObject({ ok: false, spent: true });
  });

  it('that is a dry run leaves the record as it is', async () => {
    const argv = [...jobArgs(), '--dry-run'];
    const before = records();
    const land = vi.fn(async () => ({ ok: true, step: 'done' }));
    await run(land, argv);
    expect(land).toHaveBeenCalledTimes(1);
    expect(records()).toEqual(before);
  });

  it('removes its record when the card is there', async () => {
    await run(async () => ({ ok: true, step: 'done' }));
    expect(records()).toEqual([]);
  });

  it('keeps the record when it failed, with the claim given back', async () => {
    await run(async () => ({ ok: false, step: 'acquire', reason: 'token_x=madeupvalue' }));
    expect(records()).toMatchObject([{ claim: null, spent: false }]);
    expect(JSON.stringify(records())).not.toContain('madeupvalue');
  });

  it('that may have made a card is not repeated', async () => {
    await run(async () => ({ ok: false, step: 'open-pr', reason: 'x', pr: 9 }));
    expect(records()).toMatchObject([{ spent: true }]);
    expect(open().claim(ident, 'r2')).toMatchObject({ ok: false, spent: true });
  });

  it('files nothing for a given path that is no record path', async () => {
    const land = vi.fn(async () => ({ ok: true, step: 'done' }));
    await run(land, [...jobArgs(), `--outbox=${join(dir, 'other.json')}`]);
    expect(land).not.toHaveBeenCalled();
  });

  it('that failed with only a pull request address is not repeated', async () => {
    await run(async () => ({ ok: false, step: 'open-pr', reason: 'x', pr: null, url: 'https://example.invalid/9' }));
    expect(records()).toMatchObject([{ spent: true }]);
  });

  it('without a token cannot take a claim that has one', async () => {
    const argv = jobArgs().filter(a => !a.startsWith('--outbox-token='));
    const before = records();
    expect(open(42).adopt(outboxKey(ident))).toBe(false);
    const land = vi.fn(async () => ({ ok: true, step: 'done' }));
    await run(land, argv);
    expect(land).not.toHaveBeenCalled();
    expect(records()).toEqual(before);
  });

  it('takes only a record path', () => {
    expect(outboxAt(join(dir, 'other.json'))).toBeNull();
    expect(outboxAt('')).toBeNull();
  });
});
