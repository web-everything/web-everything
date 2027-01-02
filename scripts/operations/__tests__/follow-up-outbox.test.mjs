// @vitest-environment node
// The follow-up filings owed: written before the accept, claimed by one, removed only when the card is there. Every
// process here is made up: the start-time and liveness probes are injected.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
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
import { createCliRunStore, createReviewPassPrReader, findFiledRoundCardsCard, runReviewLoopOnce } from '../review-loop-cli.mjs';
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
    expect(stored().claim).toEqual({ pid: 42, start: 'start-job', token: second.token, at: expect.any(String) });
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
  findFiled = () => null, thread = () => ({ headRefOid: head, comments: [] }), log = () => {}, pr = 1234, extra = {}, readResumePr, acceptPolicy }) {
  const declaration = reviewPrOperation({ readPr: input => ({ ...reader()(input), ...extra }), minNonClaudeSeats: 0 });
  const registry = createRegistry();
  registry.register(declaration);
  const seen = [];
  let calls = 0;
  const out = await runReviewLoopOnce({ declaration, registry, argv: resume ? [`--resume=${resume}`, ...(answer ? [`--answer=${answer}`] : [])] : [`--pr=${pr}`, `--repo=${repo}`], store,
    outbox, fileItem, publishNeedsYou, ...(acceptPolicy ? { acceptPolicy } : {}), appendLearning: vi.fn(), mintRunId: () => id,
    sinks: Object.fromEntries(Object.values(REVIEW_EFFECTS).map(type => [type, async () => {
      if (type === REVIEW_EFFECTS.LABEL && label) await label();
      if (type === failing) throw new Error('not written');
      seen.push(type);
      return { ok: true };
    }])),
    makeJudge: () => async () => judgeOutcome(calls++ === 0 ? first : CLEAN, {}),
    findFiledRoundCards: findFiled, findHeldRoundFindings: findHeld, findFiledPrevention: () => null, ...(thread ? { readAcceptancePr: thread } : { readResumePr }),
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
    const { keys } = records()[0];
    await restart({ store, fileItem, resume: 'review-pr-o1',
      findHeld: () => [{ num: '1', path: 'backlog/1-other.md', queued: false, identities: keys }] });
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
    expect(records()[0].claim).toEqual({ pid: 2001, start: 'start-job', token: expect.any(String), at: expect.any(String) });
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
    expect(store.read('review-pr-o1').input.savedMeanwhile).toBe(true);
    expect(open().kept('review-pr-o1')).toEqual([expect.objectContaining({ path: 'backlog/x-1.md' })]);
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
    // The older code kept the receipts of the parts on the run.
    const parts = createFileOutbox(join(root, 'before'), probes(100)).kept('review-pr-o1');
    store.write({ ...run, input: { ...run.input, roundCardsFiling: strip(run.input.roundCardsFiling), roundCardsParts: parts.map(strip) } });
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
    expect(open().kept('review-pr-o1')).toHaveLength(1);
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

  /** A job for two findings dies; `pid` takes the claim and has started no job yet while `during` runs. */
  const whileReplacing = async (pid, during) => {
    vi.stubEnv('WE_RED_TEAM_SKIP_NO_WAY_IN', '0');
    const store = createMemoryRunStore();
    const two = { summary: 'two findings', findings: [BLOCKING.findings[0], { ...BLOCKING.findings[0], line: 40 }] };
    processes.set(2001, 'start-job');
    await loop({ store, extra, first: two, fileItem: queued(2001), failing: REVIEW_EFFECTS.LABEL });
    processes = new Map([[pid, 'start-b'], [300, 'start-c']]);
    let release, entered;
    const gate = new Promise(resolve => { release = resolve; });
    const started = new Promise(resolve => { entered = resolve; });
    const replacement = loop({ store, extra, first: two, pid, id: 'review-pr-o2',
      fileItem: vi.fn(async () => { entered(); await gate; return { code: 1, lines: ['lane pool exhausted'] }; }) });
    await started;
    const got = await during(store);
    release();
    await replacement;
    return got;
  };

  it('a dead job\'s receipt covers no part of a smaller set while the replacement has started no job', async () => {
    const fileItem = vi.fn(async () => ({ code: 1, lines: ['lane pool exhausted'] }));
    const { seen } = await whileReplacing(200, store => loop({ store, extra, pid: 300, id: 'review-pr-o3', fileItem }));
    expect(seen).not.toContain(REVIEW_EFFECTS.LABEL);
  });

  it('a process number used again by the replacement does not revive the dead job\'s receipt', async () => {
    const fileItem = filed();
    const { seen, out } = await whileReplacing(2001, store => loop({ store, extra, pid: 300, id: 'review-pr-o3', fileItem,
      first: { summary: 'two findings', findings: [BLOCKING.findings[0], { ...BLOCKING.findings[0], line: 40 }] } }));
    expect(out.lines.join('\n')).toContain('another start is filing this card');
    expect(seen).not.toContain(REVIEW_EFFECTS.LABEL);
  });

  it('a queued card whose job is not at work is no card to accept on', async () => {
    vi.stubEnv('WE_RED_TEAM_SKIP_NO_WAY_IN', '0');
    const { seen } = await loop({ store: createMemoryRunStore(), extra, fileItem: queued(2001) });
    expect(seen).not.toContain(REVIEW_EFFECTS.LABEL);
  });

  it('a job that has already finished with its card is one', async () => {
    vi.stubEnv('WE_RED_TEAM_SKIP_NO_WAY_IN', '0');
    const fileItem = vi.fn(async (input) => {
      const at = outboxAt(input.outbox, probes(2001));
      at.outbox.adopt(at.key, input.outboxToken);
      at.outbox.carded(at.key, { path: 'backlog/x-1.md', token: input.outboxToken });
      return { code: 0, lines: [JSON.stringify({ queued: true, handle: 'pid:2001' })] };
    });
    const { seen } = await loop({ store: createMemoryRunStore(), extra, fileItem });
    expect(seen).toContain(REVIEW_EFFECTS.LABEL);
  });

  it.each([['after the accept', {}], ['before the accept', extra]])('what was saved on the run during a filing %s is kept', async (_name, more) => {
    vi.stubEnv('WE_RED_TEAM_SKIP_NO_WAY_IN', more === extra ? '0' : '1');
    const store = createMemoryRunStore();
    const fileItem = vi.fn(async () => {
      const run = store.read('review-pr-o1');
      store.write({ ...run, input: { ...run.input, savedMeanwhile: true } });
      return { code: 0, lines: [JSON.stringify({ verdict: { rel: 'backlog/x-1.md' } })] };
    });
    await loop({ store, extra: more, fileItem });
    expect(fileItem).toHaveBeenCalledTimes(1);
    expect(store.read('review-pr-o1').input.savedMeanwhile).toBe(true);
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

describe('two starts left a receipt for the same findings', () => {
  it('the receipt of the job that holds the claim counts, not the dead one found first', async () => {
    vi.stubEnv('WE_RED_TEAM_SKIP_NO_WAY_IN', '0');
    const extra = { roundBudget: 3, reviewRound: 4 };
    const store = createMemoryRunStore();
    processes.set(2001, 'start-job');
    await loop({ store, extra, fileItem: queued(2001), failing: REVIEW_EFFECTS.LABEL });
    processes = new Map([[200, 'start-b'], [2002, 'start-job2']]);
    await loop({ store, extra, pid: 200, id: 'review-pr-o2', fileItem: queued(2002), failing: REVIEW_EFFECTS.LABEL });
    expect(records()).toMatchObject([{ claim: { pid: 2002 } }]);
    processes = new Map([[300, 'start-c'], [2002, 'start-job2']]);
    const fileItem = filed();
    const { out, seen } = await loop({ store, extra, pid: 300, id: 'review-pr-o3', fileItem });
    expect(out.lines.join('\n')).not.toContain('another start is filing this card');
    expect(seen).toContain(REVIEW_EFFECTS.LABEL);
    expect(fileItem).not.toHaveBeenCalled();
  });
});

describe('a debt over several findings is never paid by some of them', () => {
  const two = { summary: 'two findings', findings: [BLOCKING.findings[0], { ...BLOCKING.findings[0], line: 40 }] };
  /** One record over A and B, named by two later runs that each raised only one of them. */
  const split = async (runs, marks = {}) => {
    const store = createMemoryRunStore();
    await loop({ store, fileItem: filed(), first: two, outbox: { ...open(100), claim: () => { throw new Error('killed'); } } });
    const done = store.read('review-pr-o1');
    const [{ key, ...record }] = open().list().records;
    const only = (id, i) => store.write({ ...done, id, verdict: { ...done.verdict, followUps: [done.verdict.followUps[i]] } });
    only('review-pr-a', 0);
    only('review-pr-b', 1);
    store.write({ ...done, id: 'review-pr-other', verdict: { ...done.verdict, followUps: [] } });
    writeFileSync(join(dir, `${key}.json`), JSON.stringify({ ...record, runs, ...marks }));
    processes = new Map([[300, 'start-c']]);
    return { store, keys: record.keys };
  };

  it('a debt that was given up stays given up under its new name', async () => {
    const { store, keys } = await split(['review-pr-a', 'review-pr-gone'], { tries: 3, spent: true });
    const fileItem = filed();
    const publishNeedsYou = vi.fn();
    for (let i = 0; i < 3; i += 1) await restart({ store, fileItem, resume: 'review-pr-other', publishNeedsYou });
    expect(fileItem).not.toHaveBeenCalled();
    // One alert for each of the two debts it became, however many starts follow.
    expect(publishNeedsYou).toHaveBeenCalledTimes(2);
    expect(records().map(r => [r.keys, r.spent, r.tries]).sort()).toEqual([[[keys[0]], true, 3], [[keys[1]], true, 3]].sort());
  });

  it('a debt that no run can rebuild takes its marks along into the record that already stands for it', async () => {
    const { store } = await split(['review-pr-gone']);
    const [{ key, ...before }] = open().list().records;
    const refused = vi.fn(() => { throw new Error('not taken'); });
    // Written first without marks: the record of what no run can rebuild.
    open(300).owe({ ...ident, part: `${before.part}~${before.keys.join(',')}`, keys: before.keys }, 'review-pr-gone');
    writeFileSync(join(dir, `${key}.json`), JSON.stringify({ ...before, runs: ['review-pr-gone', 'review-pr-other'], tries: 3, spent: true }));
    const fileItem = filed();
    await restart({ store, fileItem, resume: 'review-pr-other', publishNeedsYou: refused });
    expect(fileItem).not.toHaveBeenCalled();
    expect(records()).toMatchObject([{ part: `${before.part}~${before.keys.join(',')}`, spent: true, tries: 3, runs: ['review-pr-gone', 'review-pr-other'] }]);
  });

  it('a debt that joins one with its tries used up is not tried again', async () => {
    const { store } = await split(['review-pr-a', 'review-pr-gone'], { tries: 3 });
    const [{ key, ...before }] = open().list().records;
    const publishNeedsYou = vi.fn();
    await restart({ store, fileItem: filed(), resume: 'review-pr-other', publishNeedsYou: vi.fn(() => { throw new Error('not taken'); }) });
    expect(records()).toHaveLength(2);
    // The old debt again, with no try yet, beside the two used up ones.
    writeFileSync(join(dir, `${key}.json`), JSON.stringify({ ...before, tries: 0 }));
    const fileItem = filed();
    // The claim of a debt from a used-up round budget has no limit of its own, so it must not come to one.
    const real = open(300);
    const claim = vi.fn((ident, runId) => real.claim(ident, runId));
    for (let i = 0; i < 3; i += 1) await restart({ store, fileItem, resume: 'review-pr-other', publishNeedsYou, outbox: { ...real, claim } });
    expect(claim).not.toHaveBeenCalled();
    expect(fileItem).not.toHaveBeenCalled();
    expect(publishNeedsYou).toHaveBeenCalledTimes(2);
    expect(records().map(r => r.tries)).toEqual([3, 3]);
  });

  it('a debt with its tries used up that joins one still to come in the same start is not tried there', async () => {
    const { store } = await split(['review-pr-a', 'review-pr-gone'], { tries: 3 });
    const [{ key, ...before }] = open().list().records;
    await restart({ store, fileItem: filed(), resume: 'review-pr-other', publishNeedsYou: vi.fn(() => { throw new Error('not taken'); }) });
    // The two debts it became, with no try yet and younger, and the used up one again: its turn is first.
    for (const { key: name, ...r } of open().list().records) {
      writeFileSync(join(dir, `${name}.json`), JSON.stringify({ ...r, tries: 0, at: new Date(Date.parse(before.at) + 1000).toISOString() }));
    }
    writeFileSync(join(dir, `${key}.json`), JSON.stringify(before));
    rmSync(join(dir, 'look.cursor'), { force: true });
    const fileItem = filed();
    const real = open(300);
    const claim = vi.fn((ident, runId) => real.claim(ident, runId));
    await restart({ store, fileItem, resume: 'review-pr-other', publishNeedsYou: vi.fn(), outbox: { ...real, claim } });
    expect(claim).not.toHaveBeenCalled();
    expect(fileItem).not.toHaveBeenCalled();
    expect(records().map(r => r.tries)).toEqual([3, 3]);
  });

  it('findings that need several cards by now all get one, a card at each start', async () => {
    const { store } = await split(['review-pr-a']);
    const [{ key, ...record }] = open().list().records;
    const done = store.read('review-pr-a');
    const long = Array.from({ length: 60 }, (_, i) => ({ ...done.verdict.followUps[0], line: 100 + i, summary: `${i} ${'long words '.repeat(28)}` }));
    store.write({ ...done, verdict: { ...done.verdict, followUps: long.slice(0, 30) } });
    store.write({ ...done, id: 'review-pr-b', verdict: { ...done.verdict, followUps: long.slice(30) } });
    const keys = roundCardsFindingKeys(long);
    writeFileSync(join(dir, `${key}.json`), JSON.stringify({ ...record, runs: ['review-pr-a', 'review-pr-b'], keys }));
    const fileItem = filed();
    await recover(store, fileItem);
    expect(fileItem).toHaveBeenCalledTimes(1);
    expect(records().length).toBeGreaterThan(0);
    for (let i = 0; i < 20 && records().length; i += 1) await recover(store, fileItem);
    expect(records()).toEqual([]);
    expect(heldBy(fileItem).flat().sort()).toEqual([...keys].sort());
  });

  it.each([
    ['moving the debt', 'review-pr-gone', (take) => ({ findHeld: () => { take(); return []; } })],
    ['removing it as paid', 'review-pr-b', (take, keys) => ({ findHeld: () => { take(); return [{ identities: keys, queued: false, path: 'backlog/1-a.md' }]; } })],
    ['removing it for a landed card', 'review-pr-b', (take) => ({ findFiled: () => { take(); return { num: '1', path: 'backlog/1-a.md' }; } })],
  ])('a record another start claims after the look is left alone: %s', async (_name, second, hooks) => {
    const { store, keys } = await split(['review-pr-a', second]);
    const { part } = records()[0];
    processes.set(200, 'start-b');
    const take = () => { open(200).claim({ ...ident, part, keys }, null); };
    const fileItem = filed();
    await recover(store, fileItem, hooks(take, keys));
    expect(fileItem).not.toHaveBeenCalled();
    expect(records()).toMatchObject([{ part, claim: { pid: 200 } }]);
  });

  it.each([
    ['cannot be read', () => { throw new Error('disk'); }],
    ['is not there any more', () => null],
  ])('a run that %s after the filing is no run to accept on', async (_name, after) => {
    vi.stubEnv('WE_RED_TEAM_SKIP_NO_WAY_IN', '0');
    const real = createMemoryRunStore();
    let gone = false;
    const store = { ...real, read: id => (gone ? after() : real.read(id)) };
    const fileItem = vi.fn(async () => { gone = true; return { code: 0, lines: [JSON.stringify({ verdict: { rel: 'backlog/x-1.md' } })] }; });
    const { out, seen } = await loop({ store, extra: { roundBudget: 3, reviewRound: 4 }, fileItem });
    expect(fileItem).toHaveBeenCalledTimes(1);
    expect(seen).not.toContain(REVIEW_EFFECTS.LABEL);
    expect(out.code).toBe(1);
  });
  const heldBy = fileItem => fileItem.mock.calls.map(([input]) => roundCardsHeldKeys(`# T\n\n${input.digest}\n`));
  const recover = (store, fileItem, o) => restart({ store, fileItem, resume: 'review-pr-other', ...o });

  it('each finding is taken from a run that has it', async () => {
    const { store, keys } = await split(['review-pr-a', 'review-pr-b']);
    const fileItem = filed();
    await recover(store, fileItem);
    expect(heldBy(fileItem)).toEqual([keys]);
    expect(records()).toEqual([]);
  });

  it('findings put together from several runs borrow a cited place from the other findings of those runs', async () => {
    const { store } = await split(['review-pr-a', 'review-pr-b']);
    const [{ key, ...record }] = open().list().records;
    const done = store.read('review-pr-a');
    const [cited] = done.verdict.followUps;
    const bare = ['no place one', 'no place two'].map((summary) => ({ ...cited, file: null, line: null, summary }));
    const other = { ...cited, file: 'scripts/scope.mjs', line: 7, summary: 'another finding' };
    store.write({ ...done, verdict: { ...done.verdict, followUps: [bare[0], other] } });
    store.write({ ...done, id: 'review-pr-b', verdict: { ...done.verdict, followUps: [bare[1], other] } });
    const keys = bare.map((f) => roundCardsFindingKeys([f])[0]);
    writeFileSync(join(dir, `${key}.json`), JSON.stringify({ ...record, keys }));
    const fileItem = filed();
    await recover(store, fileItem);
    expect(fileItem.mock.calls.map(([input]) => input.scope)).toEqual(['we:scripts/scope.mjs']);
    // Only the place is borrowed: the other finding is on no line and in no list of this card.
    expect(fileItem.mock.calls[0][0].digest).not.toContain('another finding');
    expect(heldBy(fileItem).flat().sort()).toEqual([...keys].sort());
    expect(records()).toEqual([]);
  });

  it('a finding no run can rebuild keeps a record of its own', async () => {
    const { store, keys } = await split(['review-pr-a', 'review-pr-gone']);
    const fileItem = filed();
    await recover(store, fileItem);
    expect(heldBy(fileItem)).toEqual([[keys[0]]]);
    expect(records().map(r => r.keys)).toEqual([[keys[1]]]);
    await recover(store, fileItem, { pid: 300 });
    expect(fileItem).toHaveBeenCalledTimes(1);
    expect(records().map(r => r.keys)).toEqual([[keys[1]]]);
  });

  it('the card of the findings that can be rebuilt is not filed under the name of the whole set', async () => {
    const { store, keys } = await split(['review-pr-a', 'review-pr-gone']);
    const whole = records()[0].part;
    processes.set(2001, 'start-job');
    await recover(store, queued(2001));
    expect(records().find(r => r.keys.includes(keys[0])).part).not.toBe(whole);
    expect(records()).toHaveLength(2);
  });

  it('once the rest is on a card, the first record goes and only the one for the lacking finding stays', async () => {
    const { store, keys } = await split(['review-pr-a', 'review-pr-gone']);
    const fileItem = queued(2001);
    processes.set(2001, 'start-job');
    await recover(store, fileItem);
    processes = new Map([[300, 'start-c']]);
    await recover(store, fileItem, { findHeld: () => [{ num: '1', path: 'backlog/1-a.md', queued: false, identities: [keys[0]] }] });
    expect(fileItem).toHaveBeenCalledTimes(1);
    expect(records().map(r => r.keys)).toEqual([[keys[1]]]);
  });
});

describe('a receipt is an entry of its own', () => {
  it('filing for an earlier run writes no run, so it can overwrite nothing', async () => {
    const plain = createMemoryRunStore();
    await loop({ store: plain, fileItem: filed(), outbox: { ...open(100), claim: () => { throw new Error('killed'); } } });
    const done = plain.read('review-pr-o1');
    plain.write({ ...done, id: 'review-pr-other', verdict: { ...done.verdict, followUps: [] } });
    processes = new Map([[300, 'start-c']]);
    const written = [];
    const store = { ...plain, write: run => { written.push(run.id); return plain.write(run); } };
    await restart({ store, fileItem: filed(), resume: 'review-pr-other' });
    expect(written).not.toContain('review-pr-o1');
    expect(open().kept('review-pr-o1')).toHaveLength(1);
  });

  it('a stop between the receipt and the record files nothing twice', async () => {
    const store = createMemoryRunStore();
    const fileItem = filed();
    await loop({ store, fileItem, outbox: { ...open(100), remove: () => { throw new Error('killed'); } } });
    expect(records()).toHaveLength(1);
    processes = new Map([[300, 'start-c']]);
    await restart({ store, fileItem, resume: 'review-pr-o1' });
    expect(fileItem).toHaveBeenCalledTimes(1);
    expect(records()).toEqual([]);
  });

  it('two writers of one run keep both receipts', () => {
    open(100).keep('r1', { at: '1', fingerprint: 'a' });
    open(200).keep('r1', { at: '2', fingerprint: 'b' });
    expect(open().kept('r1').map(r => r.fingerprint)).toEqual(['a', 'b']);
    expect(open().kept('r2')).toEqual([]);
    expect(open().list()).toEqual({ records: [], unreadable: [] });
  });
});

describe('the command\'s own run store', () => {
  it('sinks only the read of the request named by --pr and --repo', () => {
    const sinkPath = join(root, 'sink.json');
    const store = createCliRunStore(['--pr=1234', `--repo=${repo}`], { base: { write: () => {} }, sinkPath });
    const run = (id, pr, of = repo) => ({ id, input: { pr, repo: of }, findings: { read: {} } });
    store.write(run('review-pr-x', 99));
    store.write(run('review-pr-y', 1234, 'another/repo'));
    store.write(run('review-pr-z', 1234));
    expect(JSON.parse(readFileSync(sinkPath, 'utf8')).runId).toBe('review-pr-z');
  });
});

describe('a finding dropped as tracked takes its id with it', () => {
  it('two findings kept in the other order keep ids and lines in that order', () => {
    const cards = ['first one', 'second one', 'third one'].map((summary, i) => ({ summary, file: PLAIN, line: 4 + 40 * i }));
    const keys = roundCardsFindingKeys(cards);
    const input = buildRoundCardsFilingInput({ repo, pr: 1234, head, keys, decision: { rule: 'round-budget', round: 4, k: 3, cards } });
    const items = parseFilingItems(input.digest);
    const reduced = reduceFilingInput(input, [items[2], items[1]], [{ item: items[0], card: { id: 'x1y2z3' } }]);
    expect(roundCardsHeldKeys(`# T\n\n${reduced.digest}\n`)).toEqual([keys[2], keys[1]]);
    expect(parseFilingItems(reduced.digest).map(it => it.raw.match(/(first|second|third) one/)[1])).toEqual(['third', 'second']);
  });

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
    ['does not take the label of a later head, request open', stamp('web-everything', head, { ...LABELLED, state: 'OPEN', headRefOid: 'b'.repeat(40) }), 0],
    ['does not take the label of a later head, request merged', stamp('web-everything', head, { ...LABELLED, state: 'MERGED', headRefOid: 'b'.repeat(40) }), 0],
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

describe('the acceptance read, live', () => {
  it('asks GitHub each time and answers with what stands now', () => {
    let live = { state: 'OPEN', labels: [], headRefOid: head };
    const queries = [];
    const exec = vi.fn((_cmd, args) => {
      if (!args.at(-1).startsWith('state')) return JSON.stringify({ headRefOid: head, body: 'b', createdAt: 'd' });
      queries.push(args);
      return JSON.stringify(live);
    });
    const read = createReviewPassPrReader({ exec, readComments: () => [] });
    const ask = () => read({ repo, pr: 7 }, { refreshHead: true, acceptState: true });
    expect(ask()).toMatchObject(live);
    live = { state: 'MERGED', labels: [{ name: 'review:accepted' }], headRefOid: 'b'.repeat(40) };
    expect(ask()).toMatchObject(live);
    expect(queries).toHaveLength(2);
  });

  it('the recovery asks the loop\'s own reader for state and labels', async () => {
    const store = createMemoryRunStore();
    await loop({ store, fileItem: filed(), failing: REVIEW_EFFECTS.LABEL });
    processes = new Map([[300, 'start-c']]);
    const fileItem = filed();
    const readResumePr = vi.fn(() => ({ headRefOid: head, labels: [{ name: 'review:accepted' }],
      comments: [{ author: { login: 'web-everything' }, body: `<!-- reviewed-sha: ${head} -->` }] }));
    await restart({ store, fileItem, id: 'review-pr-o2', first: CLEAN, thread: null, readResumePr });
    expect(readResumePr).toHaveBeenCalledWith(expect.objectContaining({ pr: 1234 }), { acceptState: true, refreshHead: true });
    expect(fileItem).toHaveBeenCalledTimes(1);
    expect(records()).toEqual([]);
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
    const second = filed();
    await loop({ store, fileItem: second, id: 'review-pr-o2' });
    expect(records().find(r => r.part === record.part).runs).toEqual(['review-pr-o1', 'review-pr-o2']);
    // The job holds that finding, so the later run starts no second filing of it; its own debt waits, unclaimed.
    expect(second).not.toHaveBeenCalled();
    expect(records().filter(r => r.part !== record.part)).toMatchObject([{ claim: null, runs: ['review-pr-o2'] }]);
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

describe('the length of the recovery', () => {
  const stored = (part) => records().find(r => r.part === part);
  /** An accept that stands on the run only: the label never applied, so the thread must be asked. */
  const unpublished = async (store) => {
    await loop({ store, fileItem: filed(), failing: REVIEW_EFFECTS.LABEL });
    processes = new Map([[300, 'start-c']]);
  };

  it('reads the acceptance of one request and commit once per start', async () => {
    const store = createMemoryRunStore();
    await unpublished(store);
    for (const part of ['p2', 'p3']) open(300).owe({ ...ident, part }, 'review-pr-o1');
    const thread = vi.fn((_input, o) => ({ headRefOid: head, comments: [], asked: Boolean(o?.acceptState) }));
    await restart({ store, fileItem: filed(), id: 'review-pr-o2', first: CLEAN, thread });
    expect(thread.mock.calls.filter(([, o]) => o?.acceptState)).toHaveLength(1);
    expect(records()).toHaveLength(3);
  });

  it('looks at a bounded number of records per start, and later ones get their turn', async () => {
    for (let i = 0; i < 25; i += 1) {
      createFileOutbox(dir, { ...probes(100), now: () => new Date(Date.UTC(2001, 0, 1, 0, i)).toISOString() })
        .owe({ ...ident, part: `p${i}` }, 'review-pr-gone');
    }
    const tried = () => Array.from({ length: 25 }, (_, i) => stored(`p${i}`).tries);
    const store = createMemoryRunStore();
    const start = (n) => loop({ store, fileItem: filed(), id: `review-pr-l${n}`, first: CLEAN, pid: 100 });
    await start(1);
    expect(tried()).toEqual([...Array(10).fill(1), ...Array(15).fill(0)]);
    await start(2);
    expect(tried()).toEqual([...Array(20).fill(1), ...Array(5).fill(0)]);
    await start(3);
    expect(tried()).toEqual([...Array(5).fill(2), ...Array(20).fill(1)]);
  });
});

describe('a filing that has been running for more than six hours', () => {
  it('tells a person once and is not filed again', async () => {
    const store = createMemoryRunStore();
    processes.set(2001, 'start-job');
    await loop({ store, fileItem: queued(2001) });
    const [record] = records();
    const file = join(dir, `${outboxKey({ repo, pr: 1234, head, part: record.part })}.json`);
    expect(record.claim.at).toEqual(expect.any(String));
    writeFileSync(file, JSON.stringify({ ...record, claim: { ...record.claim, at: new Date(Date.now() - 7 * 3600_000).toISOString() } }));
    processes = new Map([[2001, 'start-job'], [300, 'start-c']]);
    const fileItem = filed();
    const publishNeedsYou = vi.fn();
    for (const id of ['review-pr-o2', 'review-pr-o3']) await restart({ store, fileItem, id, first: CLEAN, publishNeedsYou });
    expect(fileItem).not.toHaveBeenCalled();
    expect(publishNeedsYou).toHaveBeenCalledTimes(1);
    expect(publishNeedsYou.mock.calls[0][0]).toMatchObject({ repo, pr: 1234, head, kind: 'follow-up-filing-stuck' });
  });

  it('a claim from before claims had a time counts from its record', async () => {
    const store = createMemoryRunStore();
    processes.set(2001, 'start-job');
    await loop({ store, fileItem: queued(2001) });
    const [record] = records();
    const { at: _none, ...claim } = record.claim;
    const file = join(dir, `${outboxKey({ repo, pr: 1234, head, part: record.part })}.json`);
    writeFileSync(file, JSON.stringify({ ...record, claim, at: new Date(Date.now() - 7 * 3600_000).toISOString() }));
    processes = new Map([[2001, 'start-job'], [300, 'start-c']]);
    const fileItem = filed();
    const publishNeedsYou = vi.fn();
    for (const id of ['review-pr-o2', 'review-pr-o3']) await restart({ store, fileItem, id, first: CLEAN, publishNeedsYou });
    expect(fileItem).not.toHaveBeenCalled();
    expect(publishNeedsYou).toHaveBeenCalledTimes(1);
  });
});

describe('a record that overlaps only part of another debt', () => {
  const two = { summary: 'two findings', findings: [BLOCKING.findings[0], { ...BLOCKING.findings[0], line: 40 }] };
  /** A published accept of two findings whose filing never started. */
  const owedBoth = async (store) => {
    await loop({ store, fileItem: filed(), first: two, outbox: { ...open(100), claim: () => { throw new Error('killed'); } } });
    expect(records()[0].keys).toHaveLength(2);
    return records()[0].keys;
  };

  it('waits while another live record is filing one of its findings', async () => {
    const store = createMemoryRunStore();
    const [first] = await owedBoth(store);
    processes = new Map([[300, 'start-c'], [2001, 'start-job']]);
    const box = open(300);
    const claim = box.claim({ ...ident, part: 'other', keys: [first] }, null);
    box.handOver(claim.key, 2001, claim.token);
    const fileItem = filed();
    await restart({ store, fileItem, id: 'review-pr-o2', first: CLEAN });
    expect(fileItem).not.toHaveBeenCalled();
    expect(records()).toHaveLength(2);
  });

  it('files only the rest once the other job has finished with its card', async () => {
    const store = createMemoryRunStore();
    const keys = await owedBoth(store);
    processes = new Map([[300, 'start-c']]);
    // The other job ends: its card is on the way to this checkout, and its record is gone.
    const box = open(300);
    const other = box.claim({ ...ident, part: 'other', keys: [keys[0]] }, 'review-pr-o1');
    box.carded(other.key, { path: 'backlog/7-other.md', token: other.token });
    const fileItem = filed();
    await restart({ store, fileItem, id: 'review-pr-o2', first: CLEAN });
    expect(fileItem).toHaveBeenCalledTimes(1);
    const [[{ title, digest }]] = fileItem.mock.calls;
    expect(roundCardsHeldKeys(`# ${title}\n\n${digest}`)).toEqual([keys[1]]);
  });
});

describe('receipts that nothing can ask for any more', () => {
  const receipts = () => join(dir, 'receipts');
  const all = () => {
    try { return readdirSync(receipts(), { recursive: true }).filter(n => String(n).endsWith('.json')); } catch { return []; }
  };
  const age = (days) => {
    for (const n of readdirSync(receipts(), { recursive: true })) {
      const when = new Date(Date.now() - days * 86_400_000);
      utimesSync(join(receipts(), String(n)), when, when);
    }
  };

  it('are removed by age, and only the files the outbox wrote', () => {
    const box = open(100);
    box.keep('review-pr-gone', { at: 'x' });
    const [group] = readdirSync(receipts());
    writeFileSync(join(receipts(), group, 'notes.json'), '{}');
    writeFileSync(join(receipts(), 'stray.json'), '{}');
    age(100);
    box.keep('review-pr-new', { at: 'y' });
    box.pruneReceipts([]);
    expect(all()).toHaveLength(3);
    expect(all()).toContain(join(group, 'notes.json'));
    expect(all()).toContain('stray.json');
    // What is left there is the file it did not write, and it is not read back.
    expect(box.kept('review-pr-gone')).toEqual([]);
    expect(box.kept('review-pr-new')).toEqual([{ at: 'y' }]);
  });

  it('stay while they are young, or while a record names their run', () => {
    const box = open(100);
    box.keep('review-pr-young', { at: 'x' });
    age(80);
    box.pruneReceipts([]);
    expect(all()).toHaveLength(1);
    age(100);
    box.pruneReceipts(['review-pr-young']);
    expect(all()).toHaveLength(1);
  });

  it('are removed by a start of the loop', async () => {
    open(100).keep('review-pr-gone', { at: 'x' });
    age(100);
    await loop({ store: createMemoryRunStore(), fileItem: filed(), first: CLEAN });
    expect(all()).toEqual([]);
  });
});

describe('the backlog before the accept', () => {
  it('is read afresh after the old filings are finished', async () => {
    const store = createMemoryRunStore();
    await loop({ store, fileItem: filed(), outbox: { ...open(100), claim: () => { throw new Error('killed'); } } });
    processes = new Map([[300, 'start-c']]);
    const seen = [];
    const findFiled = (_input, o) => { seen.push(o.cards()); return null; };
    await restart({ store, fileItem: filed(), id: 'review-pr-o2', findFiled });
    expect(seen.length).toBeGreaterThan(1);
    expect(seen.at(-1)).not.toBe(seen[0]);
  });
});

describe('the command', () => {
  it('uses the outbox that outlives the process: a debt left there is found again by the next start', () => {
    const state = join(root, 'daemon-state');
    const box = createFileOutbox(join(state, 'conveyor-state', 'follow-up-outbox'), probes(100));
    box.owe(ident, 'review-pr-gone');
    const command = fileURLToPath(new URL('../review-loop-cli.mjs', import.meta.url));
    // A resume of another operation's run on one of our requests: the start asks a stand-in for GitHub whose request it
    // is, finishes what is owed and then stops, with no network.
    const runs = join(root, 'runs');
    const bin = join(root, 'bin');
    for (const folder of [runs, bin]) mkdirSync(folder, { recursive: true });
    writeFileSync(join(runs, 'other-op-run.json'), JSON.stringify({ v: 1, id: 'other-op-run', op: 'other-op',
      input: { repo: 'web-everything/web-everything', pr: 7 }, cursor: 0, findings: {}, effects: [], pending: null }));
    const pull = { user: { id: 332649731, type: 'Bot' }, head: { repo: { full_name: 'o/r' } }, base: { repo: { full_name: 'o/r' } } };
    writeFileSync(join(bin, 'gh'), `#!/bin/sh\necho '${JSON.stringify(pull)}'\n`, { mode: 0o755 });
    const start = () => spawnSync(process.execPath, [command, '--resume=other-op-run'],
      { env: { PATH: `${bin}:${process.env.PATH}`, HOME: root, WE_DAEMON_STATE_DIR: state, OPERATION_RUNS_DIR: runs }, encoding: 'utf8', timeout: 60_000 });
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

  it('leaves the runs the receipt of its card, under the claim it held', async () => {
    const argv = jobArgs();
    const { token } = records()[0].claim;
    await run(async () => ({ ok: true, step: 'done', num: '7', rel: 'backlog/7-x.md' }), argv);
    expect(open().kept('r1')).toMatchObject([{ path: 'backlog/7-x.md', queued: false, claim: token }]);
    expect(records()).toEqual([]);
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

describe('a queued card and the accept that leans on it', () => {
  const extra = { roundBudget: 3, reviewRound: 4 };
  const strict = () => vi.stubEnv('WE_RED_TEAM_SKIP_NO_WAY_IN', '0');
  const off = { value: { unattendedAcceptRequiresCleanReferrals: false } };

  it('is checked also with the referral setting off', async () => {
    strict();
    const { seen } = await loop({ store: createMemoryRunStore(), extra, fileItem: queued(2001), acceptPolicy: off });
    expect(seen).not.toContain(REVIEW_EFFECTS.LABEL);
  });

  it('is checked again after the live reads', async () => {
    strict();
    processes.set(2001, 'start-job');
    const { seen } = await loop({ store: createMemoryRunStore(), extra, fileItem: queued(2001),
      thread: () => { processes.delete(2001); return { headRefOid: head, comments: [] }; } });
    expect(seen).not.toContain(REVIEW_EFFECTS.LABEL);
  });

  it('counts a job that ended with every finding already recorded', async () => {
    strict();
    const fileItem = vi.fn(async (input) => {
      const at = outboxAt(input.outbox, probes(2001));
      at.outbox.adopt(at.key, input.outboxToken);
      at.outbox.carded(at.key, { token: input.outboxToken, mentioned: true });
      return { code: 0, lines: [JSON.stringify({ queued: true, handle: 'pid:2001' })] };
    });
    const { seen } = await loop({ store: createMemoryRunStore(), extra, fileItem });
    expect(seen).toContain(REVIEW_EFFECTS.LABEL);
  });
});

describe('one job for each finding', () => {
  it('the claim is refused while a live claim holds one of the findings under another part', () => {
    processes.set(200, 'start-b');
    expect(open(100).claim({ ...ident, part: 'a', keys: ['k1', 'k2'] }, 'r1').ok).toBe(true);
    expect(open(200).claim({ ...ident, part: 'b', keys: ['k2'] }, 'r2').ok).toBe(false);
    expect(open(200).claim({ ...ident, part: 'c', keys: ['k3'] }, 'r2').ok).toBe(true);
    processes.delete(100);
    expect(open(200).claim({ ...ident, part: 'b', keys: ['k2'] }, 'r2').ok).toBe(true);
  });

  it('a job that no longer holds its claim writes no receipt and removes nothing', () => {
    const first = open(100).claim(ident, 'r1');
    processes.delete(100);
    processes.set(200, 'start-b');
    open(200).claim(ident, 'r2');
    open(100).carded(first.key, { path: 'backlog/x-1.md', token: first.token });
    expect(records()).toHaveLength(1);
    expect(open().kept('r1')).toEqual([]);
  });
});

describe('what is read back as a receipt', () => {
  it('only a file the outbox wrote, unchanged and in the form of a receipt', () => {
    const box = open(100);
    box.keep('r1', { at: '1', fingerprint: 'a', path: 'backlog/1-a.md' });
    const [group] = readdirSync(join(dir, 'receipts'));
    const at = name => join(dir, 'receipts', group, name);
    writeFileSync(at('notes.json'), 'null');
    writeFileSync(at(`${'0'.repeat(64)}.json`), JSON.stringify({ at: '2', fingerprint: 'b', path: 'backlog/2-b.md' }));
    box.keep('r1', null);
    box.keep('r1', { at: 3, path: 7 });
    expect(box.kept('r1').map(r => r.fingerprint)).toEqual(['a']);
  });

  it('is not written back onto the run', async () => {
    vi.stubEnv('WE_RED_TEAM_SKIP_NO_WAY_IN', '0');
    const store = createMemoryRunStore();
    await loop({ store, extra: { roundBudget: 3, reviewRound: 4 }, fileItem: filed() });
    expect(open().kept('review-pr-o1')).toHaveLength(1);
    expect(store.read('review-pr-o1').input.roundCardsParts ?? []).toEqual([]);
  });

  it('is looked for only beside runs of the same request', async () => {
    vi.stubEnv('WE_RED_TEAM_SKIP_NO_WAY_IN', '0');
    const store = createMemoryRunStore();
    await loop({ store, extra: { roundBudget: 3, reviewRound: 4 }, fileItem: filed(), pr: 999, id: 'review-pr-else' });
    const box = open(100);
    const asked = [];
    await loop({ store, extra: { roundBudget: 3, reviewRound: 4 }, fileItem: filed(),
      outbox: { ...box, kept: (id) => { asked.push(id); return box.kept(id); } } });
    expect(asked).toContain('review-pr-o1');
    expect(asked).not.toContain('review-pr-else');
  });
});
