// @vitest-environment node
// The follow-up filings owed: written before the accept, claimed by one, removed only when the card is there. Every
// process here is made up: the start-time and liveness probes are injected.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFileOutbox, outboxAt, outboxKey } from '../../lib/follow-up-outbox.mjs';
import { createRegistry } from '../registry.mjs';
import { createMemoryRunStore } from '../run-store.mjs';
import { judgeOutcome } from '../cli-adapter.mjs';
import { REVIEW_EFFECTS, reviewPrOperation } from '../review-pr.mjs';
import { runReviewLoopOnce } from '../review-loop-cli.mjs';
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

  it('an unreadable record is set aside and named, and the others are still listed', () => {
    open().owe(ident, 'r1');
    const bad = 'b'.repeat(64);
    writeFileSync(join(dir, `${bad}.json`), '{ half');
    const { records: listed, unreadable } = open().list();
    expect(unreadable).toEqual([bad]);
    expect(listed.map(r => r.key)).toEqual([outboxKey(ident)]);
    expect(readdirSync(dir)).toContain(`${bad}.json.unreadable`);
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

/** One start of the loop over a shared run store and record folder, as process `pid`. */
async function loop({ store, fileItem, pid = 100, id = 'review-pr-o1', resume = null, outbox = open(pid), label, publishNeedsYou = vi.fn(), findHeld = () => [] }) {
  const declaration = reviewPrOperation({ readPr: reader(), minNonClaudeSeats: 0 });
  const registry = createRegistry();
  registry.register(declaration);
  const seen = [];
  let calls = 0;
  const out = await runReviewLoopOnce({ declaration, registry, argv: resume ? [`--resume=${resume}`] : ['--pr=1234', `--repo=${repo}`], store,
    outbox, fileItem, publishNeedsYou, appendLearning: vi.fn(), mintRunId: () => id,
    sinks: Object.fromEntries(Object.values(REVIEW_EFFECTS).map(type => [type, async () => {
      if (type === REVIEW_EFFECTS.LABEL && label) await label();
      seen.push(type);
      return { ok: true };
    }])),
    makeJudge: () => async () => judgeOutcome(calls++ === 0 ? BLOCKING : CLEAN, {}),
    findFiledRoundCards: () => null, findHeldRoundFindings: findHeld, findFiledPrevention: () => null, readAcceptancePr: () => ({ headRefOid: head, comments: [] }),
    advisorySettings: () => ({ value: { mode: 'off' } }), recordAdvisoryLoops: () => null, recordAdvisoryRating: () => null,
    advisoryLog: () => {} });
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
    await loop({ store, fileItem: queued(2001) });
    processes.set(300, 'start-c');
    const fileItem = queued(2002);
    const publishNeedsYou = vi.fn();
    for (let i = 0; i < 4; i += 1) await restart({ store, fileItem, resume: 'review-pr-o1', publishNeedsYou });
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
    processes.set(300, 'start-c');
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

  it('a failed filing leaves the kind of the failure on the record, never its text', async () => {
    await loop({ store: createMemoryRunStore(), fileItem: vi.fn(async () => ({ code: 1, lines: ['password = "made up value"\ntoken_x=madeupva'] })) });
    expect(records()).toHaveLength(1);
    expect(JSON.stringify(records())).not.toMatch(/made up|madeupva|inverted/);
  });
});

describe('the filing job', () => {
  const jobArgs = async () => {
    let argv;
    const path = join(dir, `${open().owe(ident, 'r1')}.json`);
    spawnPreventionLandingJob({ title: 't', kind: 'story', size: '2', digest: 'd', scope: 'we:a.ts', queue: 'true', outbox: path },
      { spawnDetached: args => { argv = args.slice(1); return { pid: 42 }; }, logPathFor: () => 'job.log', resolveSettingsEnv: () => null });
    return argv;
  };
  const run = async land => runLandPreventionCardCli(await jobArgs(),
    { land, publishNeedsYou: vi.fn(), appendLearning: vi.fn(), write: () => {}, writeErr: () => {} });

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

  it('takes only a record path', () => {
    expect(outboxAt(join(dir, 'other.json'))).toBeNull();
    expect(outboxAt('')).toBeNull();
  });
});
