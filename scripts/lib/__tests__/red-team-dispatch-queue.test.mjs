
const operatorFixture = await vi.hoisted(async () => {
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const { randomUUID } = await import('node:crypto');
  // Imported readers resolve policy before beforeEach installs the per-test store.
  return { file: join(tmpdir(), `missing-operator-${randomUUID()}.json`) };
});
vi.mock('../operator-override-reader.mjs', async importOriginal => {
  const actual = await importOriginal();
  return { ...actual, readOperatorOverrides: options => {
    const file = options?.file ?? operatorFixture.file;
    if (!file) throw new Error('Test must inject an operator-store file');
    return actual.readOperatorOverrides({ ...options, file });
  } };
});
// Exercise the real reader/cascade with a temporary store via its explicit file seam.
const operatorEnv = file => { operatorFixture.file = file; return {}; };
import { gqlAccount, restAccount } from './helpers/our-account-facts.mjs';
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, writeFileSync, rmSync, readFileSync, renameSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { usePolicyFixture } from '../../conveyor/soak/policy-fixture.mjs';
import { readRedTeamStatus, redTeamStatusDir } from '../drain-red-team-evidence.mjs';
import { planRedTeamOnSkip } from '../review-red-team-on-skip.mjs';
import { CONFIRMED_BREAKS_DEFAULTS, redTeamForHead, redTeamGateMarker, redTeamResultId, sealedBreakKeys } from '../red-team-gate.mjs';
import { OPERATOR_LOGINS } from '../marker-authorship.mjs';
import { sealedRedTeamRerunCandidate, statusSecurityFinding } from '../red-team-run-result.mjs';
import * as redTeamQueue from '../red-team-dispatch-queue.mjs';
import { renderRedTeamComment } from '../../operations/review-extra-seats.mjs';
import { dirname, join } from 'node:path';
import { readOperatorPolicy } from '../policy-cascade.mjs';
import {
  createRedTeamDispatchQueue,
  defaultQueueFile,
  RED_TEAM_QUEUE_MIN_CONCURRENT_CAP,
  RED_TEAM_QUEUE_REVIEW_STARTS_CAP,
  raiseReviewStartsPerTick,
  loadRedTeamQueueFloor,
  applyRedTeamQueueFloor,
  redTeamQueueAdmitCount,
  runWithRedTeamQueue,
} from '../red-team-dispatch-queue.mjs';

let operatorRoot;
beforeEach(() => {
  operatorRoot = mkdtempSync(join(tmpdir(), 'red-team-operator-'));
  operatorFixture.file = join(operatorRoot, 'operator-overrides.json');
});
afterEach(() => rmSync(operatorRoot, { recursive: true, force: true }));

describe('R907 red-team reader retains operator authority under test flags', () => {
  it('applies a restrictive injected minimum with both flags set', () => {
    writeFileSync(operatorFixture.file, JSON.stringify({ 'redTeamQueue.minConcurrent': 0 }));
    const floor = loadRedTeamQueueFloor({
      env: { VITEST: 'true', WE_UNDER_TEST: '1', NODE_ENV: 'test', WE_RED_TEAM_QUEUE_MIN_CONCURRENT: '6' },
      log: vi.fn(),
    });
    expect(floor.minConcurrent).toBe(0);
  });

  it('fails closed for a malformed injected store with both flags set', () => {
    writeFileSync(operatorFixture.file, '{');
    const log = vi.fn();
    const floor = loadRedTeamQueueFloor({
      env: { VITEST: 'true', WE_UNDER_TEST: '1', NODE_ENV: 'test',
        WE_RED_TEAM_QUEUE_MIN_CONCURRENT: '6', WE_RED_TEAM_QUEUE_REVIEW_STARTS_WHILE_IDLE: '4' }, log,
    });
    expect(floor).toEqual({ minConcurrent: 0, idlePct: 10, reviewStartsPerTick: 0, maxProbesPerTick: 6 });
    expect(log.mock.calls.flat().join(' ')).toContain('operator-db-unreadable');
  });
});
const repo = 'example/project';
const otherRepo = 'example/other';
const head = pr => pr.toString(16).padStart(40, '0');
const candidates = prs => prs.map(pr => ({ pr, head: head(pr) }));
const numbers = entries => entries.map(entry => entry.pr);
const capacity = count => ({ lanes: count, remainingStarts: count, budget: { left: count } });
const prefix = 'review-daemon: red-team queue ';

describe('RT-NOT-OWED-Q queue counts every skip', () => {
  const why = 'stored review does not owe a red team';
  const key = `${repo}#1`;
  const codes = ['no-stored-review', 'stored-verdict-not-changes', 'stored-carried', 'stored-basis-missing',
    'stored-basis-other-head', 'accept-label-missing', 'accept-not-proven', 'clear-guard', 'red-team-state-present', 'unknown'];
  function check(fn, { maxAttempts = 3, neighbour = false, legacy = false } = {}) {
    const root = mkdtempSync(join(tmpdir(), 'not-owed-queue-'));
    const file = join(root, 'queue.json'), logs = [];
    const now = () => 2_000_000;
    const open = () => createRedTeamDispatchQueue({ file, now, maxAttempts, reprobeDir: null,
      env: { WE_SHARED_RUNS_DIR: join(root, 'runs') }, log: line => logs.push(line.slice(prefix.length)),
      readLivePr: ({ pr }) => ({ state: 'OPEN', isDraft: false, comments: [], labels: [], headRefOid: head(pr) }),
      readStatus: () => null, readCarry: () => null, readCarriedCheck: () => false,
      readCheckFact: () => ({ ok: false, reason: 'fixture has no check' }) });
    try {
      let queue = open();
      queue.sync(repo, candidates(neighbour ? [1, 2, 3] : [1]));
      if (legacy) {
        const entries = JSON.parse(readFileSync(file, 'utf8'));
        Object.assign(entries[0], { blocked: 'planner-skip', blockedReason: why, attempts: 1 });
        writeFileSync(file, JSON.stringify(entries)); queue = open();
      }
      logs.length = 0;
      const f = { logs, restart: () => { queue = open(); }, entries: () => queue.entries(),
        persisted: () => JSON.parse(readFileSync(file, 'utf8')),
        pass: (row = {}, failure) => {
          // Probe only #1 even when runnable neighbours remain queued.
          expect(queue.admit(repo, 1, { probeKeys: new Set([key]) }).map(e => e.pr)).toEqual([1]);
          queue.settle(repo, { rows: [{ prNumber: 1, action: 'skip', why, reasonCode: 'stored-basis-missing', ...row }],
            ...(failure ? { notStarted: [{ prNumber: 1, ...failure }] } : {}) });
          return JSON.parse(readFileSync(file, 'utf8')).find(e => e.pr === 1);
        } };
      fn(f);
    } finally { rmSync(root, { recursive: true, force: true }); }
  }
  const outcomes = f => f.logs.filter(line => /^(blocked|hold .*attempt|requeue) /.test(line));
  it('diagnosed skip with no same-repo neighbour counts every attempt and requeues at maxAttempts', () => check(f => {
    for (let pass = 1; pass <= 6; pass++) {
      const entry = f.pass();
      expect(entry.attempts).toBe(pass % 3);
      expect(entry.blockedReason).toBe(`${why} [cause=stored-basis-missing]`);
      if (pass === 1) f.restart();
    }
    expect(outcomes(f)).toEqual([
      `blocked ${key}: ${why} [cause=stored-basis-missing]`,
      `hold ${key}: attempt 1/3`, `hold ${key}: attempt 2/3`, `requeue ${key}: ${why} [cause=stored-basis-missing]`,
      `hold ${key}: attempt 1/3`, `hold ${key}: attempt 2/3`, `requeue ${key}: ${why} [cause=stored-basis-missing]`,
    ]);
  }));
  it.each([2, 4])('diagnosed skip with a same-repo neighbour counts and rotates behind it (maxAttempts %s)', maxAttempts => check(f => {
    for (let pass = 1; pass <= maxAttempts * 2; pass++) {
      expect(f.pass().attempts).toBe(pass % maxAttempts);
      expect(numbers(f.persisted())).toEqual(pass < maxAttempts ? [1, 2, 3] : [2, 3, 1]);
      expect(f.logs.filter(line => line.startsWith(`requeue ${key}:`))).toHaveLength(Math.floor(pass / maxAttempts));
      if (pass === 1) f.restart();
    }
    expect(f.logs.filter(line => line.startsWith('blocked '))).toEqual([`blocked ${key}: ${why} [cause=stored-basis-missing]`]);
    expect(f.logs.filter(line => line.startsWith('requeue '))).toEqual(Array(2).fill(`requeue ${key}: ${why} [cause=stored-basis-missing]`));
  }, { maxAttempts, neighbour: true }));
  it('maxAttempts reached on every skip when maxAttempts is 1', () => check(f => {
    for (let pass = 1; pass <= 3; pass++) expect(f.pass().attempts).toBe(0);
    expect(f.logs.filter(line => line.startsWith('requeue '))).toEqual(Array(3).fill(`requeue ${key}: ${why} [cause=stored-basis-missing]`));
    expect(f.logs.filter(line => line.startsWith('blocked '))).toHaveLength(1);
  }, { maxAttempts: 1 }));
  it('changed evidence or code rewrites the block once and still counts', () => check(f => {
    const rows = [
      { reasonEvidence: 'first' }, { reasonEvidence: 'second' },
      { reasonCode: 'accept-not-proven', reasonEvidence: 'second' },
    ];
    rows.forEach((row, index) => {
      const start = f.logs.length;
      expect(f.pass(row).attempts).toBe((index + 1) % 3);
      const notes = f.logs.slice(start);
      expect(notes.filter(line => line.startsWith('blocked '))).toEqual([
        `blocked ${key}: ${why} [cause=${row.reasonCode ?? 'stored-basis-missing'}; ${row.reasonEvidence}]`,
      ]);
      expect(notes.filter(line => /^(hold .*attempt|requeue) /.test(line))).toHaveLength(1);
    });
  }));
  it('unknown cause annotates and counts', () => check(f => {
    for (let pass = 1; pass <= 6; pass++) {
      expect(f.pass({ reasonCode: 'unknown' })).toMatchObject({ attempts: pass % 3, blockedReason: `${why} [cause=unknown]` });
    }
    expect(f.logs.filter(line => line.startsWith('blocked '))).toHaveLength(1);
    expect(f.logs.filter(line => line.startsWith('requeue '))).toEqual(Array(2).fill(`requeue ${key}: ${why} [cause=unknown]`));
  }));
  it.each([undefined, null, 'unrecognized'])('old records without a cause keep legacy behaviour (%s)', reasonCode => check(f => {
    for (let pass = 1; pass <= 6; pass++) expect(f.pass({ reasonCode })).toMatchObject({ attempts: pass % 3, blockedReason: why });
    expect(outcomes(f)).toEqual([`blocked ${key}: ${why}`,
      `hold ${key}: attempt 1/3`, `hold ${key}: attempt 2/3`, `requeue ${key}: ${why}`,
      `hold ${key}: attempt 1/3`, `hold ${key}: attempt 2/3`, `requeue ${key}: ${why}`]);
  }));
  it('persisted pre-change queue entry gains the cause without losing its count', () => check(f => {
    expect(f.pass()).toMatchObject({ attempts: 2, blockedReason: `${why} [cause=stored-basis-missing]` });
    expect(f.pass().attempts).toBe(0);
    expect(outcomes(f)).toEqual([`blocked ${key}: ${why} [cause=stored-basis-missing]`,
      `hold ${key}: attempt 2/3`, `requeue ${key}: ${why} [cause=stored-basis-missing]`]);
  }, { legacy: true }));
  it.each([false, true].flatMap(neighbour => [
    ...codes.map(reasonCode => ({ name: reasonCode, row: { reasonCode } })),
    { name: 'no code', row: { reasonCode: undefined } },
    { name: 'unrecognized', row: { reasonCode: 'unrecognized' } },
    { name: 'unreasoned skip', row: { why: '' } },
    { name: 'non-skip non-runnable', row: { action: 'dispatch' }, failure: { reason: 'review-unfinished', detail: 'unfinished review' } },
    { name: 'capacity', failure: { reason: 'no review capacity left' }, expected: 0 },
  ].map(test => ({ ...test, neighbour }))))('every non-capacity settle outcome increments attempts exactly once: $name, neighbour=$neighbour', test => check(f => {
    expect(f.pass(test.row, test.failure).attempts).toBe(test.expected ?? 1);
  }, test));
  it('bounds evidence at 120 characters and the whole block at 500', () => check(f => {
    const reasonEvidence = `\u0000  needs\n\t human\u202e ${'x'.repeat(200)}`;
    expect(f.pass({ reasonEvidence }).blockedReason).toBe(`${why} [cause=stored-basis-missing; ${`needs human ${'x'.repeat(200)}`.slice(0, 120)}]`);
    expect(f.pass({ why: 'y'.repeat(600), reasonEvidence }).blockedReason).toBe(`${'y'.repeat(465)} [truncated; inspect planner logs]`);
    expect(f.pass({ reasonEvidence: '\n\u0000 ' }).blockedReason).toBe(`${why} [cause=stored-basis-missing]`);
  }));
});

describe('accepted never started hold-cause labels', () => {
  it.each([
    ['non-queued refusal is not labelled capacity', false, null, false, 'not-queued'],
    ['queue entry with a real capacity wait still logs capacity', true, null, false, 'capacity'],
    ['absent-entry-with-unreadable-evidence-keeps-cause', false, null, true, 'evidence-unreadable'],
    ['evidence-unreadable keeps its own cause', true, null, true, 'evidence-unreadable'],
    ['blocked-entry-with-unreadable-evidence-keeps-blocked-cause', true, 'planner-skip', true, 'planner-skip'],
  ])('%s', (_, present, blocked, waiting, expected) => {
    const key = `${repo}#9`, log = vi.fn();
    const queue = { entries: () => present ? [{ key, repo, pr: 9, head: head(9), ...(blocked ? { blocked } : {}) }] : [],
      reconcile: () => new Map(), sync: vi.fn(), admit: () => [], settle: vi.fn(),
      holdCauses: () => new Map(waiting ? [[key, 'evidence-unreadable']] : blocked ? [[key, blocked]] : []) };
    runWithRedTeamQueue({ queue, ...inputs([9]), capacity: capacity(1), floor: { minConcurrent: 0, maxProbesPerTick: 0 },
      readSkipCardOnly: () => false, readNetFiles: () => ({ ok: false }), run: () => ({}), log });
    expect(log.mock.calls.flat().join('\n')).toContain(`${prefix}hold ${key}: ${expected}`);
  });
});


// Sync IO doubles match node:fs semantics without touching the operator's queue.
// No persisted envelope is assumed: restart assertions exercise the public reader.
// maxAttempts is deliberately NOT defaulted here: omitting it exercises the production default (3).
function fixture({ maxAttempts, logger, readLivePr = ({ pr }) => ({ state: 'OPEN', comments: [], headRefOid: head(pr) }), ...recoveryReaders } = {}) {
  const file = join('queue-fixture', 'queue.json');
  const files = new Map();
  const operations = [];
  const logs = [];
  let clock = Date.parse('2026-11-09T12:00:00Z');
  const readFile = vi.fn(path => {
    if (!files.has(path)) throw Object.assign(new Error('missing fixture file'), { code: 'ENOENT' });
    return files.get(path);
  });
  const writeFile = vi.fn((path, data) => {
    operations.push({ type: 'write', path, data: String(data), visible: files.get(file) });
    files.set(path, String(data));
  });
  const rename = vi.fn((from, to) => {
    if (!files.has(from)) throw new Error('rename source missing');
    if (from.endsWith('.tmp')) JSON.parse(files.get(from));
    operations.push({ type: 'rename', from, to, visible: files.get(to) });
    files.set(to, files.get(from));
    files.delete(from);
  });
  const unlink = vi.fn(path => { files.delete(path); });
  const log = logger ?? ((...parts) => logs.push(parts.join(' ')));
  const open = () => createRedTeamDispatchQueue({
    file, readFile, writeFile, rename, unlink, now: () => clock, log, maxAttempts, readLivePr, ...recoveryReaders,
  });
  return {
    file, files, operations, logs, log, readFile, writeFile, rename, unlink, open,
    queue: open(), advance: () => { clock += 1000; },
  };
}

function inputs(prs, extra = {}) {
  return {
    repo,
    plan: { refusals: prs.map(prNumber => ({
      prNumber, kind: 'already-reviewed-head', headSha: head(prNumber),
    })) },
    rawPrs: prs.map(number => ({ number, headRefOid: head(number) })),
    capacity: capacity(2),
    ...extra,
  };
}

function started(options) {
  const prs = options.plan.refusals.filter(row => row.kind === 'already-reviewed-head');
  return {
    rows: prs.map(row => ({ prNumber: row.prNumber, action: 'dispatch' })),
    dispatched: prs.map(row => ({ prNumber: row.prNumber, jobPid: 1000 + row.prNumber })),
    notStarted: [],
  };
}

function refused(pr, reason) {
  return {
    rows: [{ prNumber: pr, action: 'skip', why: reason }],
    dispatched: [], notStarted: [{ prNumber: pr, reason }],
  };
}


const block = async (f, pr) => {
  f.queue.admit(repo, pr);
  await f.queue.settle(repo, refused(pr, 'review-unfinished'));
};

describe('setting-driven red-team queue floor', () => {
  const floorCapacity = count => ({ ...capacity(count), startsCeiling: Infinity });
  const floor = { minConcurrent: 2, idlePct: 10, reviewStartsPerTick: 0 };
  const file = join('queue-fixture', 'settings.json');
  const settings = (minConcurrent = 2, minConcurrentIdlePct = 10) =>
    JSON.stringify({ redTeam: { queue: { minConcurrent, minConcurrentIdlePct } } });
  const load = (text, env = {}) => loadRedTeamQueueFloor({ env, file, readFile: () => text });

  it.each([
    ['missing redTeam', {}],
    ['missing queue', { redTeam: {} }],
    ['missing minimum', { redTeam: { queue: { minConcurrentIdlePct: 10 } } }],
  ])('%s disables the floor without increasing capacity', (_name, configuration) => {
    const configured = load(JSON.stringify(configuration));
    expect(configured).toEqual({ minConcurrent: 0, idlePct: 10, reviewStartsPerTick: 0, maxProbesPerTick: 6 });
    const bound = floorCapacity(1);
    const log = vi.fn();
    applyRedTeamQueueFloor(bound, { floor: configured, cpuIdlePct: 100, log });
    expect(bound).toEqual(floorCapacity(1));
    expect(log).not.toHaveBeenCalled();
  });

  it.each([
    ['missing file threshold', {}],
    ['empty environment threshold', { WE_RED_TEAM_QUEUE_MIN_CONCURRENT_IDLE_PCT: '' }],
    ['blank environment threshold', { WE_RED_TEAM_QUEUE_MIN_CONCURRENT_IDLE_PCT: ' ' }],
    ['nonfinite environment threshold', { WE_RED_TEAM_QUEUE_MIN_CONCURRENT_IDLE_PCT: 'Infinity' }],
  ])('%s defaults to 10 while retaining the configured minimum', (_name, env) => {
    const configured = load(JSON.stringify({ redTeam: { queue: { minConcurrent: 3 } } }), env);
    expect(configured).toEqual({ minConcurrent: 3, idlePct: 10, reviewStartsPerTick: 0, maxProbesPerTick: 6 });
    const bound = floorCapacity(1);
    applyRedTeamQueueFloor(bound, { floor: configured, cpuIdlePct: 9 });
    expect(bound.remainingStarts).toBe(1);
    applyRedTeamQueueFloor(bound, { floor: configured, cpuIdlePct: 10 });
    expect(bound).toEqual({ lanes: 1, startsCeiling: Infinity, remainingStarts: 3, budget: { left: 1 } });
  });

  it.each([
    ['file', settings(99), {}, 6],
    ['environment', settings(1), { WE_RED_TEAM_QUEUE_MIN_CONCURRENT: '99' }, 6],
    ['invalid environment', settings(4), { WE_RED_TEAM_QUEUE_MIN_CONCURRENT: 'bad' }, 0],
    ['valid environment over invalid file minimum', settings('bad'), { WE_RED_TEAM_QUEUE_MIN_CONCURRENT: '3' }, 3],
  ])('%s minimum resolves with a hard cap of six and invalid overrides disable it', (_name, text, env, expected) => {
    const configured = load(text, env);
    expect(configured).toEqual({ minConcurrent: expected, idlePct: 10, reviewStartsPerTick: 0, maxProbesPerTick: 6 });
    const bound = { lanes: 10, startsCeiling: Infinity, remainingStarts: 1, budget: { left: 10 } };
    applyRedTeamQueueFloor(bound, { floor: configured, cpuIdlePct: 100 });
    expect(bound.remainingStarts).toBe(Math.max(1, expected));
    expect(redTeamQueueAdmitCount(bound)).toBe(Math.min(10, Math.max(1, expected)));
  });

  it.each([
    ['zero', 0, 0],
    ['one', 1, 1],
    ['unbounded', Infinity, 2],
    ['absent', undefined, 0],
    ['null', null, 0],
    ['string', '2', 0],
    ['NaN', NaN, 0],
    ['negative', -1, 0],
    ['negative infinity', -Infinity, 0],
  ])('host ceiling %s bounds the floor at idle 100', (_name, startsCeiling, expected) => {
    const bound = { lanes: 4, remainingStarts: 0, budget: { left: 4 } };
    if (startsCeiling !== undefined) bound.startsCeiling = startsCeiling;
    const before = structuredClone(bound);
    const log = vi.fn();
    applyRedTeamQueueFloor(bound, { floor, cpuIdlePct: 100, log });
    expect(bound).toEqual({ ...before, remainingStarts: expected });
    expect(redTeamQueueAdmitCount(bound)).toBe(expected);
    expect(log).toHaveBeenCalledTimes(expected > 0 ? 1 : 0);
  });

  it('loads defaults 6/10 from the real shipped settings file with no environment overrides', () => {
    expect(loadRedTeamQueueFloor({ env: {} })).toEqual({ minConcurrent: 6, idlePct: 10, reviewStartsPerTick: 6, maxProbesPerTick: 6 });
    expect(redTeamQueue.RED_TEAM_QUEUE_MIN_CONCURRENT_MAX).toBe(24);
    expect(redTeamQueue.RED_TEAM_QUEUE_MIN_CONCURRENT_CAP).toBe(6);
  });

  it('environment overrides win over both file settings', () => {
    expect(load(settings(4, 80), {
      WE_RED_TEAM_QUEUE_MIN_CONCURRENT: '1',
      WE_RED_TEAM_QUEUE_MIN_CONCURRENT_IDLE_PCT: '20',
    })).toEqual({ minConcurrent: 1, idlePct: 20, reviewStartsPerTick: 0, maxProbesPerTick: 6 });
  });

  it.each([['file', 99, {}], ['environment', 2, { WE_RED_TEAM_QUEUE_MIN_CONCURRENT: '99' }]])(
    '%s oversized file/env minimum clamps to six and admits only six', async (_source, minimum, env) => {
      const configured = load(settings(minimum), env);
      expect(configured).toEqual({ minConcurrent: 6, idlePct: 10, reviewStartsPerTick: 0, maxProbesPerTick: 6 });
      const bound = { lanes: 10, startsCeiling: Infinity, remainingStarts: 0, budget: { left: 10 } };
      applyRedTeamQueueFloor(bound, { floor: configured, cpuIdlePct: 50, log: vi.fn() });
      expect(redTeamQueueAdmitCount(bound)).toBe(6);
      const f = fixture();
      const run = vi.fn(started);
      await runWithRedTeamQueue({ queue: f.queue, ...inputs([1, 2, 3, 4, 5, 6, 7, 8]),
        capacity: { lanes: 10, startsCeiling: Infinity, remainingStarts: 0, budget: { left: 10 } },
        floor: configured, readCpuIdlePct: () => 50, run, log: f.log });
      expect(run.mock.calls[0][0].plan.refusals.map(row => row.prNumber)).toEqual([1, 2, 3, 4, 5, 6]);
      expect(f.logs.filter(line => line.startsWith(`${prefix}admit `))).toHaveLength(6);
      // Admission logs pin each held head; wrapper logs explain the same capacity hold.
      expect(f.logs.filter(line => line.startsWith(`${prefix}hold `) && line.includes(': capacity ')))
        .toEqual([
          ...[7, 8].map(pr => `${prefix}hold ${repo}#${pr}: capacity 6; head=${head(pr)}`),
          ...[7, 8].map(pr => `${prefix}hold ${repo}#${pr}: capacity (admitted 6 of 6); waiting for a later tick`),
        ]);
    },
  );

  it.each([[38, 2, 1], [10, 2, 1], [5, 1, 2]])(
    'CPU idle %s yields %s admits and %s holds for three queued PRs', async (idle, admits, holds) => {
      const bound = { lanes: 4, startsCeiling: Infinity, remainingStarts: 1, budget: { left: 4 } };
      const budget = bound.budget;
      const log = vi.fn();
      applyRedTeamQueueFloor(bound, { floor, cpuIdlePct: idle, log });
      expect(bound).toEqual({ lanes: 4, startsCeiling: Infinity, remainingStarts: admits, budget: { left: 4 } });
      expect(bound.budget).toBe(budget);
      expect(redTeamQueueAdmitCount(bound)).toBe(admits);
      expect(log).toHaveBeenCalledTimes(idle >= 10 ? 1 : 0);
      if (idle >= 10) expect(log.mock.calls[0].join(' ')).not.toMatch(/[\r\n]/);
      const f = fixture();
      const run = vi.fn(started);
      await runWithRedTeamQueue({ queue: f.queue, ...inputs([1, 2, 3]),
        capacity: { lanes: 4, startsCeiling: Infinity, remainingStarts: 1, budget: { left: 4 } },
        floor, readCpuIdlePct: () => idle, run, log: f.log });
      expect(run.mock.calls[0][0].plan.refusals.map(row => row.prNumber)).toEqual([1, 2, 3].slice(0, admits));
      expect(f.logs.filter(line => line.startsWith(`${prefix}admit `))).toHaveLength(admits);
      const heldPrs = [1, 2, 3].slice(admits);
      expect(heldPrs).toHaveLength(holds);
      expect(f.logs.filter(line => line.startsWith(`${prefix}hold `) && line.includes(': capacity ')))
        .toEqual([
          ...heldPrs.map(pr => `${prefix}hold ${repo}#${pr}: capacity ${admits}; head=${head(pr)}`),
          ...heldPrs.map(pr => `${prefix}hold ${repo}#${pr}: capacity (admitted ${admits} of ${admits}); waiting for a later tick`),
        ]);
    },
  );

  it.each([
    ['string', settings('3'), {}],
    ['negative', settings(-1), {}],
    ['fractional', settings(1.5), {}],
    ['null', settings(null), {}],
    ['NaN JSON', '{"redTeam":{"queue":{"minConcurrent":NaN}}}', {}],
    ['corrupt JSON', '{ truncated', {}],
    ...['bad', '-1', '1.5', 'NaN', 'Infinity', ''].map(value =>
      [`environment ${JSON.stringify(value)}`, settings(4), { WE_RED_TEAM_QUEUE_MIN_CONCURRENT: value }]),
  ])('invalid minimum (%s) disables the floor instead of increasing computed capacity', (_name, text, env) => {
    const configured = load(text, env);
    expect(configured.minConcurrent).toBe(0);
    const bound = { lanes: 4, startsCeiling: Infinity, remainingStarts: 1, budget: { left: 4 } };
    const before = structuredClone(bound);
    const log = vi.fn();
    applyRedTeamQueueFloor(bound, { floor: configured, cpuIdlePct: 100, log });
    expect(bound).toEqual(before);
    expect(redTeamQueueAdmitCount(bound)).toBe(1);
    expect(log).not.toHaveBeenCalled();
  });

  it.each(['ENOENT', 'EACCES'])('%s settings file with no env override disables the floor', code => {
    const configured = loadRedTeamQueueFloor({ env: {}, file, readFile: () => {
      throw Object.assign(new Error('fixture file unavailable'), { code });
    } });
    expect(configured.minConcurrent).toBe(0);
    const bound = floorCapacity(1);
    applyRedTeamQueueFloor(bound, { floor: configured, cpuIdlePct: 100, log: vi.fn() });
    expect(bound).toEqual(floorCapacity(1));
    expect(redTeamQueueAdmitCount(bound)).toBe(1);
  });

  it('zero minimum explicitly disables the floor in both file and environment', () => {
    for (const configured of [load(settings(0)), load(settings(2), { WE_RED_TEAM_QUEUE_MIN_CONCURRENT: '0' })]) {
      expect(configured).toEqual({ minConcurrent: 0, idlePct: 10, reviewStartsPerTick: 0, maxProbesPerTick: 6 });
      const bound = floorCapacity(1);
      applyRedTeamQueueFloor(bound, { floor: configured, cpuIdlePct: 50, log: vi.fn() });
      expect(bound).toEqual(floorCapacity(1));
    }
  });

  it.each(['bad', -1, 101, 1.5, null])('invalid idle threshold %j disables the floor', value => {
    expect(load(settings(2, value))).toEqual({ minConcurrent: 0, idlePct: 10, reviewStartsPerTick: 0, maxProbesPerTick: 6 });
    expect(load(settings(2, 0), { WE_RED_TEAM_QUEUE_MIN_CONCURRENT_IDLE_PCT: String(value) })).toEqual({ minConcurrent: 2, idlePct: 0, reviewStartsPerTick: 0, maxProbesPerTick: 6 });
  });

  it.each([0, 100])('accepts idle threshold boundary %s', idlePct => {
    expect(load(settings(2, idlePct))).toEqual({ minConcurrent: 2, idlePct, reviewStartsPerTick: 0, maxProbesPerTick: 6 });
    expect(load(settings(), { WE_RED_TEAM_QUEUE_MIN_CONCURRENT_IDLE_PCT: String(idlePct) }))
      .toEqual({ minConcurrent: 2, idlePct, reviewStartsPerTick: 0, maxProbesPerTick: 6 });
  });

  it.each([null, undefined, NaN, Infinity, -Infinity, '38', -1])(
    'unreadable or insufficient CPU idle %j leaves capacity unchanged', cpuIdlePct => {
      const bound = floorCapacity(1);
      const log = vi.fn();
      applyRedTeamQueueFloor(bound, { floor, cpuIdlePct, log });
      expect(bound).toEqual(floorCapacity(1));
      expect(log).not.toHaveBeenCalled();
    },
  );

  it.each([undefined, null, NaN, '1'])('unreadable remainingStarts %j is never raised', remainingStarts => {
    const bound = { lanes: 4, startsCeiling: Infinity, remainingStarts, budget: { left: 4 } };
    const before = structuredClone(bound);
    const log = vi.fn();
    applyRedTeamQueueFloor(bound, { floor, cpuIdlePct: 50, log });
    expect(bound).toEqual(before);
    expect(log).not.toHaveBeenCalled();
  });

  it('never lowers an existing higher value and logs only when raising', () => {
    const bound = floorCapacity(3);
    const log = vi.fn();
    applyRedTeamQueueFloor(bound, { floor, cpuIdlePct: 50, log });
    expect(bound).toEqual(floorCapacity(3));
    expect(log).not.toHaveBeenCalled();
    bound.remainingStarts = 1;
    applyRedTeamQueueFloor(bound, { floor, cpuIdlePct: 50, log });
    applyRedTeamQueueFloor(bound, { floor, cpuIdlePct: 50, log });
    expect(log).toHaveBeenCalledOnce();
  });

  it.each([[1, 4], [4, 1]])('floor preserves lanes=%s and budget.left=%s as independent bounds', async (lanes, left) => {
    const bound = { lanes, startsCeiling: Infinity, remainingStarts: 0, budget: { left } };
    const budget = bound.budget;
    applyRedTeamQueueFloor(bound, { floor, cpuIdlePct: 50, log: vi.fn() });
    expect(bound).toEqual({ lanes, startsCeiling: Infinity, remainingStarts: 2, budget: { left } });
    expect(bound.budget).toBe(budget);
    expect(redTeamQueueAdmitCount(bound)).toBe(1);
    const f = fixture();
    const run = vi.fn(started);
    await runWithRedTeamQueue({ queue: f.queue, ...inputs([1, 2, 3]),
      capacity: { lanes, startsCeiling: Infinity, remainingStarts: 0, budget: { left } },
      floor, readCpuIdlePct: () => 50, run, log: f.log });
    expect(run.mock.calls[0][0].plan.refusals.map(row => row.prNumber)).toEqual([1]);
  });

  it.each(['both', 'floor only', 'reader only', 'neither'])(
    'optional floor integration: %s preserves normalization and opt-in behavior', async mode => {
      const f = fixture();
      const run = vi.fn(started);
      const readCpuIdlePct = vi.fn(() => 38);
      const options = {};
      if (mode === 'both' || mode === 'floor only') options.floor = floor;
      if (mode === 'both' || mode === 'reader only') options.readCpuIdlePct = readCpuIdlePct;
      await runWithRedTeamQueue({ queue: f.queue, ...inputs([1, 2, 3]),
        capacity: { lanes: 4.9, startsCeiling: Infinity, remainingStarts: 1.9, budget: { left: 4.9 } },
        ...options, run, log: f.log });
      const received = run.mock.calls[0][0];
      expect(received.capacity).toEqual({ lanes: 4, startsCeiling: Infinity, remainingStarts: mode === 'both' ? 2 : 1, budget: { left: 4 } });
      expect(received.plan.refusals).toHaveLength(mode === 'both' ? 2 : 1);
    },
  );
});

describe('card-only red-team queue bypass', () => {
  it.each(['refusal', 'rawPrs'])('card-only PR with zero capacity is not held and stays in rawPrs/refusals (head from %s)', async source => {
    const f = fixture();
    const number = source === 'refusal' ? 101 : 121;
    const options = inputs([number], { capacity: capacity(0) });
    if (source === 'rawPrs') delete options.plan.refusals[0].headSha;
    else options.rawPrs[0].headRefOid = head(999); // the refusal head takes precedence
    const snapshot = structuredClone(options);
    const readNetFiles = vi.fn(() => ({ ok: true, files: ['backlog/101-card.md'] }));
    const sync = vi.spyOn(f.queue, 'sync');
    const run = vi.fn(() => ({ rows: [], dispatched: [], notStarted: [] }));

    await runWithRedTeamQueue({ queue: f.queue, ...options, readNetFiles, readSkipCardOnly: () => true, run, log: f.log });

    expect(readNetFiles.mock.calls).toEqual([[{ repo, number, headRefOid: head(number) }]]);
    expect(sync.mock.calls).toEqual([[repo, []]]);
    expect(run).toHaveBeenCalledOnce();
    expect(run.mock.calls[0][0].plan.refusals).toEqual(snapshot.plan.refusals);
    expect(run.mock.calls[0][0].rawPrs).toEqual(snapshot.rawPrs);
    expect(options).toEqual(snapshot);
    expect(f.queue.entries()).toEqual([]);
    expect(f.logs.some(line => line.startsWith(`${prefix}hold ${repo}#${number}:`))).toBe(false);
    expect(f.logs.some(line => line.startsWith(prefix)
      && line.includes('card-only') && line.includes(`${repo}#${number}`)
      && line.includes('bypasses red-team queue'))).toBe(true);
  });

  it.each([
    ['skip policy false => card-only PR queues/held normally', () => false],
    ['policy reader throws => queues normally', () => { throw new Error('policy unavailable'); }],
  ])('%s', async (_name, reader) => {
    const f = fixture();
    const options = inputs([125, 126], { capacity: capacity(1) });
    const readNetFiles = vi.fn(() => ({ ok: true, files: ['backlog/125-card.md'] }));
    const readSkipCardOnly = vi.fn(reader);
    const sync = vi.spyOn(f.queue, 'sync');
    const run = vi.fn(started);

    await runWithRedTeamQueue({ queue: f.queue, ...options, readNetFiles, readSkipCardOnly, run, log: f.log });

    expect(readSkipCardOnly).toHaveBeenCalledOnce();
    expect(sync.mock.calls).toEqual([[repo, candidates([125, 126])]]);
    expect(run).toHaveBeenCalledOnce();
    expect(run.mock.calls[0][0].plan.refusals).toEqual([options.plan.refusals[0]]);
    expect(run.mock.calls[0][0].rawPrs).toEqual([options.rawPrs[0]]);
    expect(numbers(f.open().entries())).toEqual([126]);
    expect(f.logs).toContain(`${prefix}hold ${repo}#126: capacity (admitted 1 of 1); waiting for a later tick`);
    expect(f.logs.some(line => line.includes('bypasses red-team queue'))).toBe(false);
  });

  it('policy reader not called when no card-only candidate', async () => {
    const f = fixture();
    const options = inputs([127]);
    const readNetFiles = vi.fn(() => ({ ok: true, files: ['scripts/code.mjs'] }));
    const readSkipCardOnly = vi.fn(() => { throw new Error('policy must not be read'); });
    const run = vi.fn(started);

    await runWithRedTeamQueue({ queue: f.queue, ...options, readNetFiles, readSkipCardOnly, run });

    expect(readNetFiles).toHaveBeenCalledOnce();
    expect(readSkipCardOnly).not.toHaveBeenCalled();
    expect(run).toHaveBeenCalledOnce();
    expect(run.mock.calls[0][0].plan.refusals).toEqual(options.plan.refusals);
    expect(run.mock.calls[0][0].rawPrs).toEqual(options.rawPrs);
    expect(f.open().entries()).toEqual([]);
  });

  it('card-only PR with unreadable capacity is queued and held instead of bypassed or forwarded to run', async () => {
    const f = fixture();
    const options = inputs([122], { capacity: undefined });
    const readNetFiles = vi.fn(() => ({ ok: true, files: ['backlog/122-card.md'] }));
    const sync = vi.spyOn(f.queue, 'sync');
    const run = vi.fn(started);

    await runWithRedTeamQueue({ queue: f.queue, ...options, readNetFiles, readSkipCardOnly: () => true, run, log: f.log });

    expect(readNetFiles.mock.calls).toEqual([[{ repo, number: 122, headRefOid: head(122) }]]);
    expect(sync.mock.calls).toEqual([[repo, candidates([122])]]);
    expect(run).toHaveBeenCalledOnce();
    expect(run.mock.calls[0][0].plan.refusals).toEqual([]);
    expect(run.mock.calls[0][0].rawPrs).toEqual([]);
    expect(numbers(f.open().entries())).toEqual([122]);
    expect(f.logs).toContain(`${prefix}hold ${repo}#122: capacity-unreadable; waiting for a later tick`);
    expect(f.logs.some(line => line.includes('bypasses red-team queue'))).toBe(false);
  });

  it('code PR precedes a card-only PR in refusals passed to run when the card-only PR was first in the plan', async () => {
    const f = fixture();
    const options = inputs([123, 124], { capacity: capacity(1) });
    const snapshot = structuredClone(options.plan.refusals);
    const readNetFiles = vi.fn(({ number }) => ({ ok: true,
      files: number === 123 ? ['backlog/123-card.md'] : ['scripts/code.mjs'],
    }));
    const run = vi.fn(started);

    await runWithRedTeamQueue({ queue: f.queue, ...options, readNetFiles, readSkipCardOnly: () => true, run, log: f.log });

    expect(readNetFiles.mock.calls).toEqual([123, 124].map(number => [{ repo, number, headRefOid: head(number) }]));
    expect(run).toHaveBeenCalledOnce();
    expect(run.mock.calls[0][0].plan.refusals).toEqual([snapshot[1], snapshot[0]]);
    expect(options.plan.refusals).toEqual(snapshot);
  });

  it('mixed card+code files queue normally', async () => {
    const f = fixture();
    const options = inputs([102, 103], { capacity: capacity(1) });
    const readNetFiles = vi.fn(() => ({ ok: true, files: ['backlog/102-card.md', 'scripts/code.mjs'] }));
    const run = vi.fn(started);

    await runWithRedTeamQueue({ queue: f.queue, ...options, readNetFiles, readSkipCardOnly: () => true, run, log: f.log });

    expect(readNetFiles.mock.calls).toEqual([102, 103].map(number => [{ repo, number, headRefOid: head(number) }]));
    expect(run.mock.calls[0][0].plan.refusals).toEqual([options.plan.refusals[0]]);
    expect(run.mock.calls[0][0].rawPrs).toEqual([options.rawPrs[0]]);
    expect(numbers(f.open().entries())).toEqual([103]);
    expect(f.logs).toContain(`${prefix}hold ${repo}#103: capacity (admitted 1 of 1); waiting for a later tick`);
    expect(f.logs.some(line => line.includes('bypasses red-team queue'))).toBe(false);
  });

  it.each([
    ['unreadable ({ok:false})', 104, () => ({ ok: false, files: ['backlog/104-card.md'] })],
    ['throwing reader', 106, () => { throw new Error('git unavailable'); }],
    ['empty files', 108, () => ({ ok: true, files: [] })],
    ['missing files', 110, () => ({ ok: true })],
    ['non-boolean ok', 112, () => ({ ok: 'true', files: ['backlog/112-card.md'] })],
    ['docs-only files', 114, () => ({ ok: true, files: ['docs/guide.md'] })],
  ])('%s queues normally (fail closed)', async (_label, first, reader) => {
    const f = fixture();
    const options = inputs([first, first + 1], { capacity: capacity(1) });
    const readNetFiles = vi.fn(reader);
    const run = vi.fn(started);

    await runWithRedTeamQueue({ queue: f.queue, ...options, readNetFiles, readSkipCardOnly: () => true, run, log: f.log });

    expect(readNetFiles.mock.calls).toEqual([first, first + 1].map(number => [{ repo, number, headRefOid: head(number) }]));
    expect(run.mock.calls[0][0].plan.refusals).toEqual([options.plan.refusals[0]]);
    expect(run.mock.calls[0][0].rawPrs).toEqual([options.rawPrs[0]]);
    expect(numbers(f.open().entries())).toEqual([first + 1]);
    expect(f.logs).toContain(`${prefix}hold ${repo}#${first + 1}: capacity (admitted 1 of 1); waiting for a later tick`);
    expect(f.logs.some(line => line.includes('bypasses red-team queue'))).toBe(false);
  });

  it('card-only does not consume the admitted slot of a code PR (capacity 1)', async () => {
    const f = fixture();
    const options = inputs([116, 117], { capacity: capacity(1) });
    const readNetFiles = vi.fn(({ number }) => ({ ok: true,
      files: number === 116 ? ['backlog/116-card.md'] : ['scripts/code.mjs'],
    }));
    const sync = vi.spyOn(f.queue, 'sync');
    const admit = vi.spyOn(f.queue, 'admit');
    const run = vi.fn(received => ({ rows: [{ prNumber: 116, action: 'clear' }],
      dispatched: received.rawPrs.filter(pr => pr.number === 117).map(pr => ({ prNumber: pr.number, jobPid: 1117 })),
      notStarted: [],
    }));

    await runWithRedTeamQueue({ queue: f.queue, ...options, readNetFiles, readSkipCardOnly: () => true, run, log: f.log });

    expect(sync.mock.calls).toEqual([[repo, candidates([117])]]);
    expect(numbers(admit.mock.results[0].value)).toEqual([117]);
    expect(run.mock.calls[0][0].plan.refusals).toEqual([options.plan.refusals[1], options.plan.refusals[0]]);
    expect(run.mock.calls[0][0].rawPrs).toEqual(options.rawPrs);
    expect(f.queue.entries()).toEqual([]);
    expect(f.logs.some(line => line.startsWith(`${prefix}hold `))).toBe(false);
  });

  it('cache: reader called once for same head across two calls, again for a new head', async () => {
    const f = fixture();
    const readNetFiles = vi.fn(() => ({ ok: true, files: ['backlog/118-card.md'] }));
    const run = vi.fn(() => ({ rows: [], dispatched: [], notStarted: [] }));
    const tick = options => runWithRedTeamQueue({ queue: f.queue, ...options, readNetFiles, readSkipCardOnly: () => true, run, log: f.log });

    await tick(inputs([118]));
    await tick(inputs([118]));
    expect(readNetFiles.mock.calls).toEqual([[{ repo, number: 118, headRefOid: head(118) }]]);

    const changed = inputs([118]);
    changed.plan.refusals[0].headSha = head(119);
    changed.rawPrs[0].headRefOid = head(119);
    await tick(changed);
    expect(readNetFiles).toHaveBeenCalledTimes(2);
    expect(readNetFiles).toHaveBeenLastCalledWith({ repo, number: 118, headRefOid: head(119) });

    await tick(inputs([118], { repo: otherRepo }));
    expect(readNetFiles).toHaveBeenCalledTimes(3);
    expect(readNetFiles).toHaveBeenLastCalledWith({ repo: otherRepo, number: 118, headRefOid: head(118) });
  });

  it('cache cap 256 evicts evidence after 257 identities and re-reads evicted heads', async () => {
    const f = fixture();
    const prs = Array.from({ length: 257 }, (_, index) => 1000 + index);
    const readNetFiles = vi.fn(() => ({ ok: true, files: ['backlog/1000-card.md'] }));
    const run = () => ({ rows: [], dispatched: [], notStarted: [] });

    await runWithRedTeamQueue({ queue: f.queue, ...inputs(prs), readNetFiles, readSkipCardOnly: () => true, run });
    expect(readNetFiles).toHaveBeenCalledTimes(257);
    await runWithRedTeamQueue({ queue: f.queue, ...inputs(prs), readNetFiles, readSkipCardOnly: () => true, run });
    expect(readNetFiles.mock.calls.length).toBeGreaterThan(257);
    expect(readNetFiles.mock.calls.length).toBeLessThanOrEqual(514);
    expect(f.queue.entries()).toEqual([]);
  });

  it('an already-queued entry that turns card-only is dropped from the queue file', async () => {
    const f = fixture();
    await f.queue.sync(repo, candidates([120]));
    await f.queue.sync(otherRepo, candidates([120]));
    expect(numbers(f.open().entries())).toEqual([120, 120]);
    const options = inputs([120], { capacity: capacity(0) });
    const readNetFiles = vi.fn(() => ({ ok: true, files: ['backlog/120-card.md'] }));
    const sync = vi.spyOn(f.queue, 'sync');
    const run = vi.fn(() => ({ rows: [], dispatched: [], notStarted: [] }));

    await runWithRedTeamQueue({ queue: f.queue, ...options, readNetFiles, readSkipCardOnly: () => true, run, log: f.log });

    expect(sync.mock.calls).toEqual([[repo, []]]);
    const persisted = JSON.parse(f.files.get(f.file));
    expect(persisted.map(entry => entry.key)).toEqual([`${otherRepo}#120`]);
    expect(f.open().entries()).toEqual(persisted);
    expect(run.mock.calls[0][0].plan.refusals).toEqual(options.plan.refusals);
    expect(run.mock.calls[0][0].rawPrs).toEqual(options.rawPrs);
    expect(f.logs.some(line => line.startsWith(`${prefix}hold ${repo}#120:`))).toBe(false);
  });
});

describe('FIFO red-team dispatch queue (R752/R785)', () => {
  it('FIFO order under a burst of N owed PRs with capacity 2 over multiple ticks', async () => {
    const f = fixture();
    const pending = [1, 2, 3, 4, 5, 6, 7];
    const batches = [];
    const run = vi.fn(options => {
      batches.push(options.plan.refusals.map(row => row.prNumber));
      return started(options);
    });
    // Later planner order changes must not displace the first-seen FIFO order.
    for (const order of [pending, [7, 6, 5, 4, 3], [7, 6, 5], [7]]) {
      await runWithRedTeamQueue({ queue: f.queue, ...inputs(order), run, log: f.log });
    }
    expect(batches).toEqual([[1, 2], [3, 4], [5, 6], [7]]);
    expect(f.queue.entries()).toEqual([]);
    for (const verb of ['enqueue', 'hold', 'admit', 'remove']) {
      expect(f.logs.some(line => line.startsWith(prefix) && line.includes(verb))).toBe(true);
    }
    expect(f.logs.some(line => line.includes('remove') && /dispatch|start/.test(line))).toBe(true);
  });

  it.each([
    [{ lanes: 2, remainingStarts: 5, budget: { left: 4 } }, 2],
    [{ lanes: 5, remainingStarts: 1, budget: { left: 4 } }, 1],
    [{ lanes: 5, remainingStarts: 4, budget: { left: 2 } }, 2],
    [{ lanes: 2.9, remainingStarts: 8, budget: { left: 9 } }, 2],
    [{ lanes: Infinity, remainingStarts: null, budget: { left: Infinity } }, Infinity],
    [{ lanes: Infinity }, Infinity],
    [{ lanes: 9, remainingStarts: null }, 9],
    [{ lanes: -1, remainingStarts: 9 }, 0],
    [{ lanes: 9, remainingStarts: 0, budget: { left: 9 } }, 0],
    [{ lanes: 9, budget: { left: 0 } }, 0],
  ])('capacity bound never admits more than min(lanes, remainingStarts, budget.left): %j', async (bound, expected) => {
    expect(redTeamQueueAdmitCount(bound)).toBe(expected);
    const f = fixture();
    const run = vi.fn(started);
    await runWithRedTeamQueue({ queue: f.queue, ...inputs([1, 2, 3, 4, 5]), capacity: bound, run });
    expect(run).toHaveBeenCalledOnce();
    // Exhausted but readable capacity passes everything through (the runner refuses before any retry is spent,
    // and worker-free settlement must not wait); unreadable capacity holds all (separate test).
    const passThrough = expected === 0;
    expect(run.mock.calls[0][0].plan.refusals).toHaveLength(passThrough ? 5 : Math.min(5, expected));
  });

  it('exhausted readable capacity still lets worker-free settlement (clear) reach the runner', async () => {
    const f = fixture();
    const run = vi.fn(() => ({ rows: [{ prNumber: 1, action: 'clear' }], dispatched: [], notStarted: [] }));
    await runWithRedTeamQueue({ queue: f.queue, ...inputs([1]), capacity: capacity(0), run, log: f.log });
    expect(run.mock.calls[0][0].plan.refusals.map(row => row.prNumber)).toEqual([1]);
    expect(numbers(f.queue.entries())).toEqual([]);
  });

  it('no retry spend while queued: run never receives held-out PRs', async () => {
    const f = fixture();
    const spentRetries = new Set();
    const run = vi.fn(options => {
      expect(options.plan.refusals.map(row => row.prNumber)).toEqual([1, 2]);
      expect(options.rawPrs.map(row => row.number)).toEqual([1, 2]);
      for (const row of options.plan.refusals) spentRetries.add(row.prNumber);
      return started(options);
    });
    await runWithRedTeamQueue({ queue: f.queue, ...inputs([1, 2, 3, 4]), run });
    expect([...spentRetries]).toEqual([1, 2]);
    expect(numbers(f.queue.entries())).toEqual([3, 4]);
    expect(f.queue.entries().map(entry => entry.attempts)).toEqual([0, 0]);
  });

  it('head change re-enqueues at tail with attempts reset', async () => {
    const f = fixture();
    await f.queue.sync(repo, candidates([1, 2, 3]));
    await f.queue.admit(repo, 1);
    await f.queue.settle(repo, refused(1, 'lane temporarily unavailable'));
    expect(f.queue.entries()[0].attempts).toBe(1);
    f.advance();
    const changedHead = 'f'.repeat(40);
    await f.queue.sync(repo, [{ pr: 1, head: changedHead }, ...candidates([2, 3])]);
    expect(numbers(f.queue.entries())).toEqual([2, 3, 1]);
    expect(f.queue.entries()[2]).toMatchObject({ key: `${repo}#1`, repo, pr: 1, head: changedHead, attempts: 0 });
    expect(f.queue.entries()[2].enqueuedAt).toBeDefined();
    expect(f.open().entries()).toEqual(f.queue.entries());
  });

  it('closed/merged PR absent from plan is removed without disturbing another repo', async () => {
    const f = fixture();
    await f.queue.sync(repo, candidates([1, 2]));
    await f.queue.sync(otherRepo, candidates([1]));
    await runWithRedTeamQueue({ queue: f.queue, ...inputs([2]), capacity: capacity(0), log: f.log,
      run: () => ({ rows: [{ prNumber: 2, action: 'skip', why: 'no review capacity left' }], dispatched: [],
        notStarted: [{ prNumber: 2, reason: 'no review capacity left' }] }) });
    expect(f.queue.entries().map(entry => entry.key)).toEqual([`${repo}#2`, `${otherRepo}#1`]);
    expect(f.logs.some(line => line.startsWith(prefix) && line.includes('remove') && /closed|merged|absent|candidate/.test(line))).toBe(true);
    await f.queue.sync(repo, []);
    expect(f.open().entries().map(entry => entry.key)).toEqual([`${otherRepo}#1`]);
  });

  it('restart persistence: a new queue instance on the same file continues order and attempts', async () => {
    const f = fixture();
    await f.queue.sync(repo, candidates([3, 1, 2]));
    await f.queue.admit(repo, 1);
    await f.queue.settle(repo, refused(3, 'lane busy'));
    const restarted = f.open();
    expect(restarted.entries()).toEqual(f.queue.entries());
    expect(numbers(await restarted.admit(repo, 1))).toEqual([3]);
    expect(restarted.entries()[0].attempts).toBe(1);
    await restarted.settle(repo, {
      rows: [{ prNumber: 3, action: 'dispatch' }], dispatched: [{ prNumber: 3, jobPid: 42 }], notStarted: [],
    });
    expect(numbers(f.open().entries())).toEqual([1, 2]);
  });

  it('persists planner reasons across restart, logs only changes, and clears on unblock', () => {
    const f = fixture();
    f.queue.sync(repo, candidates([1]));
    const skip = why => {
      f.queue.admit(repo, 1);
      f.queue.settle(repo, { rows: [{ prNumber: 1, action: 'skip', why }] });
    };
    skip(undefined);
    expect(f.queue.entries()[0].blocked).toBeUndefined(); // a reasonless skip is never recorded (fail open)
    expect(f.logs.join('\n')).toContain('redteam-skip-unreasoned');
    const why = 'later verdict or hold supersedes acceptance';
    skip(why); skip(why);
    expect(f.open().entries()[0]).toMatchObject({ blocked: 'planner-skip', blockedReason: why });
    expect(f.logs.filter(line => line.includes('blocked ') && line.includes(why))).toHaveLength(1);
    skip('PR reviews unreadable');
    expect(f.open().entries()[0].blockedReason).toBe('PR reviews unreadable');
    f.queue.admit(repo, 1);
    f.queue.settle(repo, { rows: [{ prNumber: 1, action: 'review' }],
      notStarted: [{ prNumber: 1, reason: 'no review capacity left' }] });
    expect(f.open().entries()[0].blocked).toBeUndefined();
    expect(f.open().entries()[0].blockedReason).toBeUndefined();
  });

  it('bounds oversized planner reasons with an operator-visible fallback', () => {
    const f = fixture();
    f.queue.sync(repo, candidates([1])); f.queue.admit(repo, 1);
    f.queue.settle(repo, { rows: [{ prNumber: 1, action: 'skip', why: 'x'.repeat(1000) + '\x1b' }] });
    const reason = f.open().entries()[0].blockedReason;
    expect(reason.length).toBeLessThanOrEqual(500);
    expect(reason).toContain('[truncated; inspect planner logs]');
    expect(reason).not.toMatch(/[\x00-\x1f\x7f-\x9f]/);
  });

  it('planner skip rows (not in notStarted) count as attempts, rotate, and no longer starve the next PR', async () => {
    const f = fixture({ maxAttempts: 2 });
    const reason = 'stale re-dispatch already spent';
    const dispatchedPrs = [];
    const run = options => {
      const rest = options.plan.refusals.filter(row => row.prNumber !== 1);
      const res = started({ plan: { refusals: rest } });
      dispatchedPrs.push(...res.dispatched.map(d => d.prNumber));
      const skipped = options.plan.refusals.some(row => row.prNumber === 1);
      return { rows: [...(skipped ? [{ prNumber: 1, action: 'skip', why: reason }] : []), ...res.rows],
        dispatched: res.dispatched, notStarted: [] };
    };
    for (let tick = 0; tick < 2; tick++) {
      await runWithRedTeamQueue({ queue: f.queue, ...inputs([1, 2]), capacity: capacity(1), run, log: f.log });
    }
    expect(dispatchedPrs).toEqual([2]); // PR2 really dispatched on tick 2 despite capacity 1
    expect(numbers(f.queue.entries())).toEqual([1]);
    expect(f.logs.some(line => line.includes('requeue') && line.includes(reason))).toBe(true);
  });

  it('stuck head skip-and-requeue after K attempts logs reason and lets the rest dispatch', async () => {
    const f = fixture({ maxAttempts: 2 });
    const reason = 'dispatch refused before start: lane busy';
    const received = [];
    const run = options => {
      const pr = options.plan.refusals[0].prNumber;
      received.push(pr);
      return pr === 1 ? refused(1, reason) : started(options);
    };
    await runWithRedTeamQueue({ queue: f.queue, ...inputs([1, 2, 3]), capacity: capacity(1), run, log: f.log });
    expect(f.queue.entries()[0].attempts).toBe(1);
    expect(numbers(f.queue.entries())).toEqual([1, 2, 3]);
    await runWithRedTeamQueue({ queue: f.queue, ...inputs([1, 2, 3]), capacity: capacity(1), run, log: f.log });
    expect(numbers(f.queue.entries())).toEqual([2, 3, 1]);
    expect(f.queue.entries()[2].attempts).toBe(0);
    expect(f.logs.some(line => line.startsWith(prefix) && line.includes('requeue') && line.includes(reason))).toBe(true);
    await runWithRedTeamQueue({ queue: f.queue, ...inputs([1, 2, 3]), capacity: capacity(2), run: options => {
      received.push(...options.plan.refusals.map(row => row.prNumber));
      return started(options);
    } });
    expect(received).toEqual([1, 1, 2, 3]);
    expect(numbers(f.open().entries())).toEqual([1]);
  });

  it('no-capacity notStarted does not increment attempts or move the head', async () => {
    const f = fixture();
    await f.queue.sync(repo, candidates([1, 2]));
    await f.queue.admit(repo, 1);
    await f.queue.settle(repo, refused(1, 'lane busy'));
    const before = f.queue.entries().map(entry => ({ ...entry }));
    for (let tick = 0; tick < 4; tick++) {
      await runWithRedTeamQueue({ queue: f.queue, ...inputs([1, 2]), capacity: capacity(1),
        run: () => refused(1, 'no review capacity left') });
    }
    expect(f.queue.entries()).toEqual(before);
    expect(f.open().entries()).toEqual(before);
  });

  it('corrupt file is preserved for inspection, not overwritten', () => {
    const f = fixture();
    f.files.set(f.file, '{ truncated');
    f.open();
    expect(f.files.has(f.file)).toBe(false);
    expect([...f.files.entries()].some(([name, text]) => name.includes('.corrupt-') && text === '{ truncated')).toBe(true);
    expect(f.logs.some(line => line.startsWith(prefix) && line.includes('preserved'))).toBe(true);
  });

  it.each(['corrupt', 'unreadable'])('%s file => empty queue plus log, never throw', kind => {
    const f = fixture();
    if (kind === 'corrupt') f.files.set(f.file, '{ truncated');
    else f.readFile.mockImplementation(() => { throw Object.assign(new Error('fixture denied'), { code: 'EACCES' }); });
    f.logs.length = 0;
    const restored = f.open();
    expect(restored.entries()).toEqual([]);
    expect(f.logs.some(line => line.startsWith(prefix) && /corrupt|unreadable|read|load|invalid/.test(line))).toBe(true);
  });

  it('atomic write: same-directory temp plus rename, no partial queue file visible', async () => {
    const f = fixture();
    await f.queue.sync(repo, candidates([1]));
    const oldFile = f.files.get(f.file);
    f.operations.length = 0;
    await f.queue.sync(repo, candidates([1, 2]));
    expect(f.operations.length).toBeGreaterThanOrEqual(2);
    expect(f.operations.every(op => op.type !== 'write' || op.path !== f.file)).toBe(true);
    const commits = f.operations.filter(op => op.type === 'rename');
    expect(commits.length).toBeGreaterThan(0);
    for (const commit of commits) {
      expect(commit.to).toBe(f.file);
      expect(commit.from).not.toBe(f.file);
      expect(dirname(commit.from)).toBe(dirname(f.file));
      const write = f.operations.find(op => op.type === 'write' && op.path === commit.from);
      expect(write).toBeDefined();
      expect(() => JSON.parse(write.data)).not.toThrow();
      expect(write.visible).toBe(oldFile);
      expect(commit.visible).toBe(oldFile);
    }
    expect(numbers(f.open().entries())).toEqual([1, 2]);
  });

  it.each([undefined, null, {}, { lanes: NaN }, { lanes: '2' }, { lanes: 2, remainingStarts: NaN }])(
    'missing/invalid capacity => admits 0 and logs a hold: %j', async bound => {
      const f = fixture();
      expect(redTeamQueueAdmitCount(bound)).toBe(0);
      const run = vi.fn(options => {
        expect(options.plan.refusals).toEqual([]);
        expect(options.rawPrs).toEqual([]);
        return { rows: [], dispatched: [], notStarted: [] };
      });
      await runWithRedTeamQueue({ queue: f.queue, ...inputs([1, 2]), capacity: bound, run, log: f.log });
      expect(run).toHaveBeenCalledOnce();
      expect(numbers(f.queue.entries())).toEqual([1, 2]);
      expect(f.logs.some(line => line.startsWith(prefix) && /capacity|hold/.test(line))).toBe(true);
    },
  );

  it('clear, carry and absent (not owed) rows remove only settled PRs', async () => {
    const f = fixture();
    await f.queue.sync(repo, candidates([1, 2, 3, 4]));
    await f.queue.sync(otherRepo, candidates([1]));
    await runWithRedTeamQueue({ queue: f.queue, ...inputs([1, 2, 3, 4]), capacity: capacity(3),
      run: () => ({ rows: [{ prNumber: 1, action: 'clear' }, { prNumber: 2, action: 'carry' }],
        dispatched: [], notStarted: [] }), log: f.log });
    expect(f.queue.entries().map(entry => entry.key)).toEqual([`${repo}#4`, `${otherRepo}#1`]);
    expect(f.logs.filter(line => line.includes('remove'))).toHaveLength(3);
    expect(f.logs.filter(line => line.includes('remove')).every(line => /clear|carry|owed|absent/.test(line))).toBe(true);
  });

  it('passes unrelated rows, headless rows and extra options through without mutating inputs', async () => {
    const f = fixture();
    const options = inputs([1, 2]);
    delete options.plan.refusals[0].headSha; // resolve from rawPr.headRefOid
    const headless = { prNumber: 3, kind: 'already-reviewed-head' };
    const invalidHead = { prNumber: 4, kind: 'already-reviewed-head', headSha: 'unknown' };
    const unrelated = { prNumber: 9, kind: 'other-refusal' };
    options.plan.refusals.push(headless, invalidHead, unrelated);
    options.plan.marker = 'preserve plan metadata';
    options.rawPrs.push({ number: 3 }, { number: 4, headRefOid: 'unknown' }, { number: 9 });
    const snapshot = structuredClone(options);
    const dispatch = vi.fn();
    const run = vi.fn(received => {
      expect(received.plan.refusals).toEqual([options.plan.refusals[0], headless, invalidHead, unrelated]);
      expect(received.rawPrs.map(pr => pr.number)).toEqual([1, 3, 4, 9]);
      expect(received.plan.marker).toBe(options.plan.marker);
      expect(received.capacity).toBe(bound);
      expect(received.dispatch).toBe(dispatch);
      expect(received.paused).toBe(true);
      return { rows: [], dispatched: [], notStarted: [] };
    });
    const bound = capacity(1);
    await runWithRedTeamQueue({ queue: f.queue, ...options, capacity: bound, run, dispatch, paused: true });
    expect(run).toHaveBeenCalledOnce();
    expect(options).toEqual(snapshot);
    expect(numbers(f.queue.entries())).toEqual([2]);
  });

  it('run throws: queue order, attempts and persisted state remain unchanged and error propagates', async () => {
    const f = fixture();
    await f.queue.sync(repo, candidates([1, 2]));
    await f.queue.admit(repo, 1);
    await f.queue.settle(repo, refused(1, 'lane busy'));
    const before = structuredClone(f.queue.entries());
    const persisted = f.files.get(f.file);
    const error = new Error('runner failed');
    let caught;
    try {
      await runWithRedTeamQueue({ queue: f.queue, ...inputs([1, 2]), run: () => { throw error; } });
    } catch (failure) { caught = failure; }
    expect(caught).toBe(error);
    expect(f.queue.entries()).toEqual(before);
    expect(f.files.get(f.file)).toBe(persisted);
    expect(f.open().entries()).toEqual(before);
  });

  it.each(['sync', 'async'])('runner %s failure rolls back reconciliation, sync mutations, admissions and persisted state', async mode => {
    const f = fixture();
    await f.queue.sync(repo, candidates([1, 2, 3]));
    await f.queue.admit(repo, 1);
    const before = structuredClone(f.queue.entries());
    const persisted = new Map(f.files);
    f.operations.length = 0;
    const error = new Error('runner failed after sync mutations');
    const options = inputs([2, 3, 4], { capacity: capacity(1),
      readLivePr: ({ pr }) => ({ state: pr === 1 ? 'MERGED' : 'OPEN', comments: [], headRefOid: pr === 2 ? head(22) : head(pr) }),
    });
    const run = vi.fn(() => {
      // Reconcile evicted PR 1 and re-keyed PR 2; sync appended PR 4 before admission.
      expect(numbers(f.queue.entries())).toEqual([2, 3, 4]);
      expect(f.queue.entries()[0]).toMatchObject({ head: head(22), attempts: 0 });
      if (mode === 'async') return Promise.reject(error);
      throw error;
    });
    let caught;
    try {
      await runWithRedTeamQueue({ queue: f.queue, ...options, run });
    } catch (failure) { caught = failure; }
    expect(caught).toBe(error);
    expect(run).toHaveBeenCalledOnce();
    expect(f.queue.entries()).toEqual(before);
    expect(f.files).toEqual(persisted);
    expect(f.operations).toEqual([]);
    expect(f.open().entries()).toEqual(before);
    // Settlement without another admit must still act on the pre-transaction admission (PR 1),
    // rather than the failed transaction's admission (PR 3).
    await f.queue.settle(repo, {
      rows: [{ prNumber: 1, action: 'clear' }, { prNumber: 3, action: 'clear' }],
      dispatched: [], notStarted: [],
    });
    expect(numbers(f.queue.entries())).toEqual([2, 3]);
    expect(numbers(f.open().entries())).toEqual([2, 3]);
  });

  it('admit is FIFO per repo, supports Infinity and does not dequeue before settlement', async () => {
    const f = fixture();
    await f.queue.sync(repo, candidates([3, 1, 2]));
    await f.queue.sync(otherRepo, candidates([7]));
    const before = structuredClone(f.queue.entries());
    expect(numbers(await f.queue.admit(repo, Infinity))).toEqual([3, 1, 2]);
    expect(numbers(await f.queue.admit(otherRepo, 2))).toEqual([7]);
    expect(await f.queue.admit(repo, 0)).toEqual([]);
    expect(f.queue.entries()).toEqual(before);
  });

  it('omitted maxAttempts rotates on exactly the third failed attempt', async () => {
    const f = fixture();
    const run = options => options.plan.refusals[0].prNumber === 1 ? refused(1, 'lane busy') : started(options);
    const tick = () => runWithRedTeamQueue({ queue: f.queue, ...inputs([1, 2]), capacity: capacity(1), run, log: f.log });
    await tick();
    expect(numbers(f.queue.entries())).toEqual([1, 2]);
    expect(f.queue.entries()[0].attempts).toBe(1);
    await tick();
    expect(numbers(f.queue.entries())).toEqual([1, 2]);
    expect(f.queue.entries()[0].attempts).toBe(2);
    await tick();
    expect(numbers(f.queue.entries())).toEqual([2, 1]);
    expect(f.queue.entries()[1].attempts).toBe(0);
  });

  it('throwing diagnostics do not interrupt queue recovery or settlement', async () => {
    const f = fixture({ logger: () => { throw new Error('logger down'); } });
    f.files.set(f.file, '{ truncated');
    const recovered = f.open();
    expect(recovered.entries()).toEqual([]);
    const run = vi.fn(started);
    const result = await runWithRedTeamQueue({ queue: recovered, ...inputs([1, 2]), capacity: capacity(1), run,
      log: () => { throw new Error('logger down'); } });
    expect(result.dispatched.map(row => row.prNumber)).toEqual([1]);
    expect(numbers(recovered.entries())).toEqual([2]);
    expect(numbers(f.open().entries())).toEqual([2]);
  });

  describe.each([['writeFile'], ['rename']])('persist failure (%s) after a successful run', failing => {
    it.each(['sync', 'async'])('%s runner: result is still returned, failure is only logged', async mode => {
      const f = fixture();
      const outcome = { dispatched: [{ prNumber: 1, jobPid: 1001 }], rows: [{ prNumber: 1, action: 'dispatch' }], notStarted: [] };
      const run = vi.fn(() => {
        // Break persistence only after the runner has started its job (its side effect is done).
        f[failing].mockImplementation(() => { throw Object.assign(new Error('ENOSPC fixture'), { code: 'ENOSPC' }); });
        return mode === 'async' ? Promise.resolve(outcome) : outcome;
      });
      const result = await runWithRedTeamQueue({ queue: f.queue, ...inputs([1, 2]), capacity: capacity(1), run, log: f.log });
      expect(result).toBe(outcome);
      // Memory keeps the settled state so the started PR is not re-offered next tick.
      expect(numbers(f.queue.entries())).toEqual([2]);
      expect(f.logs.some(line => line.startsWith(prefix) && line.includes('persist failed') && line.includes('ENOSPC fixture'))).toBe(true);
      // No orphaned temp file is left behind by the failed write.
      expect([...f.files.keys()].filter(name => name.endsWith('.tmp'))).toEqual([]);
    });

    it('the next tick rewrites the stale file even with no new change, so a restart cannot re-offer a started PR', async () => {
      const f = fixture();
      let broken = true;
      f[failing].mockImplementation((...args) => {
        if (broken) throw new Error('ENOSPC fixture');
        return failing === 'rename' ? undefined : f.files.set(args[0], String(args[1]));
      });
      const outcome = { dispatched: [{ prNumber: 1, jobPid: 1001 }], rows: [{ prNumber: 1, action: 'dispatch' }], notStarted: [] };
      await runWithRedTeamQueue({ queue: f.queue, ...inputs([1, 2]), capacity: capacity(1), run: () => outcome, log: f.log });
      expect(f.files.has(f.file)).toBe(false);
      broken = false;
      if (failing === 'rename') f[failing].mockImplementation((from, to) => { f.files.set(to, f.files.get(from)); f.files.delete(from); });
      // Same candidates minus the started PR: sync/admit/settle change nothing.
      await runWithRedTeamQueue({ queue: f.queue, ...inputs([2]), capacity: capacity(0), run: () => refused(2, 'no review capacity left'), log: f.log });
      expect(numbers(f.open().entries())).toEqual([2]);
    });
  });

  it('defaultQueueFile uses the environment override or the supplied home, never the real home', () => {
    const home = join('fixture-home', 'operator');
    expect(defaultQueueFile({}, home)).toBe(join(home, 'workspace', '.operations', 'red-team-dispatch-queue.json'));
    const override = join('fixture-state', 'custom-queue.json');
    expect(defaultQueueFile({ WE_RED_TEAM_QUEUE_FILE: override }, home)).toBe(override);
  });
  describe('non-runnable head does not consume an admission', () => {
    it('a review-unfinished head is probed each tick but the next runnable PR is admitted in the same tick', async () => {
      const f = fixture();
      await f.queue.sync(repo, candidates([1, 2, 3]));
      await block(f, 1);
      expect(numbers(f.queue.admit(repo, 1))).toEqual([1, 2]);
      expect(f.logs.some(line => line.includes('probe example/project#1'))).toBe(true);
      expect(f.logs.some(line => line.includes('admit example/project#2: capacity 1'))).toBe(true);
      expect(f.logs.some(line => line.includes('hold example/project#3: capacity 1'))).toBe(true);
    });
    it('a planner-skipped head (superseded acceptance) frees its slot for the next runnable PR', async () => {
      const f = fixture();
      await f.queue.sync(repo, candidates([1, 2, 3]));
      f.queue.admit(repo, 1);
      await f.queue.settle(repo, { rows: [{ prNumber: 1, action: 'skip', why: 'later verdict or hold supersedes acceptance' }], dispatched: [], notStarted: [] });
      expect(numbers(f.queue.admit(repo, 1))).toEqual([1, 2]);
    });
    it('keeps FIFO order and the capacity bound among runnable PRs', async () => {
      const f = fixture();
      await f.queue.sync(repo, candidates([1, 2, 3, 4, 5]));
      await block(f, 1);
      expect(numbers(f.queue.admit(repo, 2))).toEqual([1, 2, 3]);
      expect(numbers(f.queue.admit(repo, 0))).toEqual([1]); // a probe uses no slot, so it still runs at zero admission
    });
    it('caps probes at six and rotates heads that stay blocked to the tail after maxAttempts', async () => {
      const f = fixture({ maxAttempts: 2 });
      await f.queue.sync(repo, candidates([1, 2, 3, 4, 5, 6, 7, 8]));
      f.queue.admit(repo, 7);
      const stillBlocked = ids => ({
        rows: ids.map(prNumber => ({ prNumber, action: 'skip', why: 'review-unfinished' })),
        dispatched: [], notStarted: ids.map(prNumber => ({ prNumber, reason: 'review-unfinished' })),
      });
      await f.queue.settle(repo, stillBlocked([1, 2, 3, 4, 5, 6, 7]));
      expect(numbers(f.queue.admit(repo, 1))).toEqual([1, 2, 3, 4, 5, 6, 8]);
      const outcome = stillBlocked([1, 2, 3, 4, 5, 6]);
      // PR 8 was admitted too; report its capacity deferral so it remains runnable.
      outcome.notStarted.push({ prNumber: 8, reason: 'no review capacity left' });
      await f.queue.settle(repo, outcome);
      expect(numbers(f.queue.entries())).toEqual([7, 8, 1, 2, 3, 4, 5, 6]);
    });
    const persistedBlocked = (f, reason, runnable = []) => {
      f.files.set(f.file, JSON.stringify(candidates([1, 2, 3, 4, 5, ...runnable]).map(c => ({
        key: `${repo}#${c.pr}`, repo, pr: c.pr, head: c.head, enqueuedAt: 1, attempts: 0,
        ...(c.pr <= 5 ? { blocked: reason, blockedReason: 'fixture evidence' } : {}),
      }))));
      return f.open();
    };
    it.each(['review-unfinished', 'planner-skip'])('new %s blocks join the tail and preserve turns assigned to probes', reason => {
      const f = fixture();
      const queue = persistedBlocked(f, reason, [6, 7]);
      queue.admit(repo, 2, { maxProbes: 2 });
      const before = queue.entries();
      queue.settle(repo, { rows: [1, 2, 6, 7].map(prNumber => ({ prNumber, action: 'skip', why: reason })),
        notStarted: reason === 'planner-skip' ? [] : [1, 2, 6, 7].map(prNumber => ({ prNumber, reason })) });
      const after = queue.entries();
      const turn = pr => after.find(entry => entry.pr === pr).lastProbeTurn;
      expect(turn(1)).toBe(before.find(entry => entry.pr === 1).lastProbeTurn);
      expect(turn(2)).toBe(before.find(entry => entry.pr === 2).lastProbeTurn);
      expect(turn(6)).toBeGreaterThan(Math.max(...before.map(entry => entry.lastProbeTurn ?? 0)));
      expect(turn(7)).toBeGreaterThan(turn(6));
      expect(f.open().entries()).toEqual(after);
    });
    it('reprobes waiting heads within the rotation bound despite two new planner skips every tick', () => {
      const f = fixture();
      let queue = f.queue;
      const skip = ids => ({ rows: ids.map(prNumber => ({ prNumber, action: 'skip', why: 'later verdict' })) });
      queue.sync(repo, candidates([1, 2, 3, 4]));
      queue.admit(repo, 4);
      queue.settle(repo, skip([1, 2, 3, 4]));
      const lastSeen = new Map();
      const probeBounds = new Map();
      let arrivals = [];
      for (let tick = 1; tick <= 7; tick++) {
        const blockedCount = queue.entries().filter(entry => entry.blocked).length;
        const fresh = tick === 1 ? [] : [2 * tick + 1, 2 * tick + 2];
        const ids = [...numbers(queue.entries()), ...fresh];
        f.logs.length = 0;
        runWithRedTeamQueue({ queue, floor: { maxProbesPerTick: 2 }, ...inputs(ids), log: f.log, run: options => {
          const admitted = options.plan.refusals.map(row => row.prNumber);
          const probed = admitted.filter(pr => !fresh.includes(pr));
          expect(probed).toHaveLength(2);
          expect(admitted.filter(pr => fresh.includes(pr))).toEqual(fresh);
          if (tick === 1) expect(probed).toEqual([1, 2]);
          for (const pr of [1, 2]) {
            if (lastSeen.has(pr)) expect(tick - lastSeen.get(pr)).toBeLessThanOrEqual(probeBounds.get(pr));
            if (probed.includes(pr)) {
              lastSeen.set(pr, tick);
              probeBounds.set(pr, Math.ceil(blockedCount / 2));
            }
          }
          // Arrivals clear when their next probe reaches them; original heads stay blocked.
          return { rows: admitted.map(prNumber => ({ prNumber,
            action: arrivals.includes(prNumber) ? 'clear' : 'skip', why: 'later verdict' })) };
        } });
        expect(f.logs.filter(line => line.startsWith(`${prefix}probe `))).toHaveLength(2);
        arrivals = [...arrivals, ...fresh];
        const before = queue.entries();
        queue = f.open();
        expect(queue.entries()).toEqual(before);
        if (tick === 3) for (const pr of [1, 2]) expect(lastSeen.get(pr)).toBe(3);
      }
      for (const pr of [1, 2]) expect(lastSeen.get(pr)).toBeGreaterThan(3);
    });
    it('a runnable entry with an old turn rejoins the tail when it blocks again', () => {
      const f = fixture();
      const queue = persistedBlocked(f, 'planner-skip');
      queue.admit(repo, 0, { maxProbes: 2 });
      queue.settle(repo, { notStarted: [1, 2].map(prNumber => ({ prNumber, reason: 'temporary start failure' })) });
      queue.admit(repo, 0, { maxProbes: 2 });
      queue.settle(repo, { rows: [3, 4].map(prNumber => ({ prNumber, action: 'skip', why: 'fixture evidence' })) });
      const maxTurn = Math.max(...queue.entries().map(entry => entry.lastProbeTurn ?? 0));
      queue.admit(repo, 1, { allowProbes: false });
      queue.settle(repo, { rows: [{ prNumber: 1, action: 'skip', why: 'fixture evidence' }] });
      expect(queue.entries().find(entry => entry.pr === 1).lastProbeTurn).toBeGreaterThan(maxTurn);
    });
    it('settlement rebases overflowing turns within its repository before appending new blocks', () => {
      const f = fixture();
      const queue = persistedBlocked(f, 'planner-skip', [6, 7]);
      const own = queue.entries().map((entry, index) => entry.pr <= 5
        ? { ...entry, lastProbeTurn: Number.MAX_SAFE_INTEGER - 4 + index } : entry);
      const foreign = { ...own[4], repo: otherRepo, key: `${otherRepo}#5` };
      f.files.set(f.file, JSON.stringify([...own, foreign]));
      const reopened = f.open();
      reopened.admit(repo, 2, { allowProbes: false });
      reopened.settle(repo, { rows: [6, 7].map(prNumber => ({ prNumber, action: 'skip', why: 'fixture evidence' })) });
      expect(reopened.entries().filter(entry => entry.repo === repo).map(entry => entry.lastProbeTurn))
        .toEqual([1, 2, 3, 4, 5, 6, 7]);
      expect(reopened.entries().find(entry => entry.repo === otherRepo)).toEqual(foreign);
      expect(f.open().entries()).toEqual(reopened.entries());
      expect(numbers(reopened.admit(repo, 0, { maxProbes: 2 }))).toEqual([1, 2]);
    });
    it.each(['review-unfinished', 'planner-skip'])('probes all five persisted %s entries within three ticks, capped at two even across restarts', reason => {
      const f = fixture();
      let queue = persistedBlocked(f, reason);
      const turns = [[1, 2], [3, 4], [1, 5]]; // selected entries retain queue order in runner input
      const seen = new Set();
      for (const expected of turns) {
        f.logs.length = 0;
        runWithRedTeamQueue({ queue, floor: { maxProbesPerTick: 2 }, ...inputs([1, 2, 3, 4, 5], { capacity: capacity(4) }), log: f.log,
          run: options => {
            const ids = options.plan.refusals.map(row => row.prNumber);
            expect(ids).toEqual(expected);
            expect(options.rawPrs.map(row => row.number)).toEqual(expected);
            ids.forEach(pr => seen.add(pr));
            return { rows: ids.map(prNumber => ({ prNumber, action: 'skip', why: reason })),
              notStarted: ids.map(prNumber => ({ prNumber, reason })) };
          } });
        expect(f.logs.filter(line => line.startsWith(`${prefix}probe `))).toHaveLength(2);
        expect(f.logs.filter(line => line.includes('capacity') && line.startsWith(`${prefix}hold `))).toEqual([]);
        expect(f.logs.filter(line => line.includes('waiting for a probe turn'))).toHaveLength(6);
        expect(queue.entries()).toHaveLength(5);
        const before = queue.entries();
        queue = f.open();
        expect(queue.entries()).toEqual(before);
      }
      expect([...seen]).toEqual([1, 2, 3, 4, 5]);
    });
    it.each(['review-unfinished', 'planner-skip'])('settles all five persisted %s entries over capped ticks', reason => {
      const f = fixture();
      const queue = persistedBlocked(f, reason);
      const remaining = [[1, 2, 3, 4, 5], [3, 4, 5], [5]];
      const turns = [[1, 2], [3, 4], [5]];
      for (let tick = 0; tick < turns.length; tick++) {
        runWithRedTeamQueue({ queue, floor: { maxProbesPerTick: 2 }, ...inputs(remaining[tick], { capacity: capacity(4) }), log: f.log,
          run: options => {
            expect(options.plan.refusals.map(row => row.prNumber)).toEqual(turns[tick]);
            return { rows: turns[tick].map(prNumber => ({ prNumber, action: 'clear' })) };
          } });
      }
      expect(f.logs.filter(line => line.startsWith(`${prefix}probe `))).toHaveLength(5);
      expect(f.logs.filter(line => line.startsWith(`${prefix}hold `) && !line.includes('waiting for a probe turn'))).toEqual([]);
      expect(queue.entries()).toEqual([]);
      expect(f.open().entries()).toEqual([]);
    });
    it('two probes use no runnable slots and only excess runnable entries log capacity holds', () => {
      const f = fixture();
      const queue = persistedBlocked(f, 'planner-skip', [6, 7]);
      runWithRedTeamQueue({ queue, floor: { maxProbesPerTick: 2 }, ...inputs([1, 2, 3, 4, 5, 6, 7], { capacity: capacity(1) }), log: f.log,
        run: options => {
          expect(options.plan.refusals.map(row => row.prNumber)).toEqual([1, 2, 6]);
          return { rows: [], dispatched: [], notStarted: [] };
        } });
      expect(f.logs.filter(line => line.startsWith(`${prefix}probe `))).toHaveLength(2);
      expect(f.logs.filter(line => line.startsWith(`${prefix}admit `))).toEqual([`${prefix}admit ${repo}#6: capacity 1; head=${head(6)}`]);
      expect(f.logs.filter(line => line.startsWith(`${prefix}hold `))).toEqual([
        ...[3, 4, 5].map(pr => `${prefix}hold ${repo}#${pr}: planner-skip (waiting for a probe turn)`),
        `${prefix}hold ${repo}#7: capacity 1; head=${head(7)}`,
        ...[3, 4, 5].map(pr => `${prefix}hold ${repo}#${pr}: planner-skip (waiting for a probe turn); waiting for a later tick`),
        `${prefix}hold ${repo}#7: capacity (admitted 1 of 1); waiting for a later tick`,
      ]);
    });
    it('the two-probe cap applies independently to each repository', () => {
      const f = fixture();
      const queue = persistedBlocked(f, 'planner-skip');
      const original = queue.entries();
      f.files.set(f.file, JSON.stringify([...original, ...original.map(entry => ({
        ...entry, repo: otherRepo, key: `${otherRepo}#${entry.pr}`,
      }))]));
      const reopened = f.open();
      expect(numbers(reopened.admit(repo, 0, { maxProbes: 2 }))).toEqual([1, 2]);
      expect(numbers(reopened.admit(otherRepo, 0, { maxProbes: 2 }))).toEqual([1, 2]);
      expect(numbers(reopened.admit(repo, 0, { maxProbes: 2 }))).toEqual([3, 4]);
    });
    it('rebases persisted probe turns before overflow while preserving fair order', () => {
      const f = fixture();
      const queue = persistedBlocked(f, 'planner-skip');
      f.files.set(f.file, JSON.stringify(queue.entries().map((entry, index) => ({
        ...entry, lastProbeTurn: Number.MAX_SAFE_INTEGER - 4 + index,
      }))));
      const reopened = f.open();
      expect(numbers(reopened.admit(repo, 0, { maxProbes: 2 }))).toEqual([1, 2]);
      expect(f.open().entries()).toEqual(reopened.entries());
      expect(numbers(reopened.admit(repo, 0, { maxProbes: 2 }))).toEqual([3, 4]);
      expect(numbers(reopened.admit(repo, 0, { maxProbes: 2 }))).toEqual([1, 5]);
    });
    it('disabled probes fail closed for five blocked entries and never log capacity holds', () => {
      const f = fixture();
      const queue = persistedBlocked(f, 'planner-skip');
      expect(queue.admit(repo, 4, { allowProbes: false })).toEqual([]);
      runWithRedTeamQueue({ queue, ...inputs([1, 2, 3, 4, 5], { capacity: undefined }), log: f.log,
        run: options => {
          expect(options.plan.refusals).toEqual([]);
          return { rows: [], dispatched: [], notStarted: [] };
        } });
      expect(f.logs.filter(line => line.startsWith(`${prefix}probe `))).toEqual([]);
      expect(f.logs.filter(line => line.includes('capacity'))).toEqual([]);
      expect(f.logs.filter(line => line.includes('probes disabled'))).toHaveLength(15);
      expect(queue.entries()).toHaveLength(5);
    });
    it('a dispatched blocked head leaves the queue', async () => {
      const f = fixture();
      await f.queue.sync(repo, candidates([1, 2]));
      await block(f, 1);
      f.queue.admit(repo, 1);
      await f.queue.settle(repo, started({ plan: { refusals: [{ prNumber: 1, kind: 'already-reviewed-head' }] } }));
      expect(numbers(f.queue.entries())).not.toContain(1);
    });
    it('an ordinary refusal after a block clears the exemption', async () => {
      const f = fixture();
      await f.queue.sync(repo, candidates([1, 2, 3]));
      await block(f, 1);
      f.queue.admit(repo, 1);
      await f.queue.settle(repo, refused(1, 'lane busy'));
      expect(f.queue.entries()[0].blocked).toBeUndefined();
      expect(numbers(f.queue.admit(repo, 1))).toEqual([1]);
    });
    it('an unrecognized persisted blocked value is corrupt and loads empty', async () => {
      const f = fixture();
      f.files.set(f.file, JSON.stringify(candidates([1, 2, 3]).map(c => ({ key: `${repo}#${c.pr}`, repo, pr: c.pr, head: c.head,
        enqueuedAt: 1, attempts: 0, blocked: 'unrecognized-reason' }))));
      expect(f.open().entries()).toEqual([]);
    });
    it.each([-1, 1.5, '1', null])('invalid persisted probe turn %j is corrupt and loads empty', lastProbeTurn => {
      const f = fixture();
      f.files.set(f.file, JSON.stringify([{ key: `${repo}#1`, repo, pr: 1, head: head(1),
        enqueuedAt: 1, attempts: 0, blocked: 'planner-skip', blockedReason: 'fixture evidence', lastProbeTurn }]));
      expect(f.open().entries()).toEqual([]);
      expect(f.logs.some(line => line.includes('invalid persisted entries'))).toBe(true);
    });
    const planned = async (f, capacityValue) => {
      let seen, cap;
      runWithRedTeamQueue({ ...inputs([1, 2, 3], { capacity: capacityValue }), queue: f.queue,
        run: options => { seen = options.plan.refusals.map(row => row.prNumber); cap = options.capacity; return { rows: [], dispatched: [], notStarted: [] }; } });
      return { seen, cap };
    };
    it('normalizes capacity at intake: 0.5 gives 0 (runner sees 0), 1.7 gives 1', async () => {
      const f = fixture();
      await f.queue.sync(repo, candidates([1, 2, 3]));
      expect((await planned(f, { lanes: 0.5, remainingStarts: 0.5, budget: { left: 0.5 } })).cap).toEqual({ lanes: 0, remainingStarts: 0, budget: { left: 0 } });
      const g = fixture();
      await g.queue.sync(repo, candidates([1, 2, 3]));
      const { seen, cap } = await planned(g, { lanes: 1.7, remainingStarts: 1.7, budget: { left: 1.7 } });
      expect(seen).toEqual([1]);
      expect(cap).toEqual({ lanes: 1, remainingStarts: 1, budget: { left: 1 } });
    });
    it('floors the shared budget in place and never lets a negative figure through', async () => {
      const f = fixture();
      const budget = { left: 0.5 };
      await planned(f, { lanes: 1, remainingStarts: 1, budget });
      expect(budget.left).toBe(0);
      expect((await planned(f, { lanes: -0.5, remainingStarts: 1 })).cap.lanes).toBe(0);
    });
    it('at capacity 0 blocked heads are still probed and rotated, counters stay >= 0', async () => {
      const f = fixture();
      await f.queue.sync(repo, candidates([1, 2]));
      await block(f, 1);
      for (let tick = 0; tick < 3; tick++) {
        let cap;
        runWithRedTeamQueue({ ...inputs([1, 2], { capacity: { lanes: 0.5, remainingStarts: 0.5 } }), queue: f.queue,
          run: options => { cap = options.capacity; const r = refused(1, 'review-unfinished');
            return { rows: [...r.rows, { prNumber: 2, action: 'skip', why: 'no review capacity left' }], dispatched: [],
              notStarted: [...r.notStarted, { prNumber: 2, reason: 'no review capacity left' }] }; } });
        expect(cap.lanes).toBeGreaterThanOrEqual(0);
      }
      expect(numbers(f.queue.entries())).toEqual([2, 1]); // rotated to the tail after maxAttempts
    });
    it('an invalid admission count admits nothing, probes included (fail closed)', async () => {
      const f = fixture();
      await f.queue.sync(repo, candidates([1, 2]));
      await block(f, 1);
      for (const bad of [undefined, NaN, '1']) {
        f.logs.length = 0;
        expect(f.queue.admit(repo, bad)).toEqual([]);
        expect(f.logs).toContain(`${prefix}hold ${repo}#1: review-unfinished (probes disabled)`);
        expect(f.logs.some(line => line.includes(`${repo}#1: capacity`))).toBe(false);
      }
    });
    it('floors the caller capacity object in place so runner decrements reach it', async () => {
      const f = fixture();
      await f.queue.sync(repo, candidates([1]));
      const cap = { lanes: 1.7, remainingStarts: 2.2 };
      runWithRedTeamQueue({ ...inputs([1], { capacity: cap }), queue: f.queue,
        run: options => { expect(options.capacity).toBe(cap); options.capacity.lanes--; return { rows: [], dispatched: [], notStarted: [] }; } });
      expect(cap).toEqual({ lanes: 0, remainingStarts: 2 });
    });
    it('survives a restart', async () => {
      const f = fixture();
      await f.queue.sync(repo, candidates([1, 2]));
      await block(f, 1);
      expect(numbers(f.open().admit(repo, 1))).toEqual([1, 2]);
    });
  });
});

describe('red-team queue floor idle override', () => {
  it('an invalid idle override keeps a valid stricter file threshold instead of loosening to 10', () => {
    const text = JSON.stringify({ redTeam: { queue: { minConcurrent: 2, minConcurrentIdlePct: 80 } } });
    for (const bad of ['bad', '', ' ', 'Infinity', '-1', '101', '1.5']) {
      expect(loadRedTeamQueueFloor({ env: { WE_RED_TEAM_QUEUE_MIN_CONCURRENT_IDLE_PCT: bad }, file: 'x', readFile: () => text }))
        .toEqual({ minConcurrent: 2, idlePct: 80, reviewStartsPerTick: 0, maxProbesPerTick: 6 });
    }
  });
});


describe('idle-only review start allowance', () => {
  const floor = { minConcurrent: 2, idlePct: 10, reviewStartsPerTick: 3 };
  it.each([[10, 3], [100, 3], [9, 2], [NaN, 2], [undefined, 2], ['10', 2]])(
    'idle %s yields allowance %s', (cpuIdlePct, expected) => {
      expect(raiseReviewStartsPerTick(2, { floor, cpuIdlePct })).toBe(expected);
    });
  it.each([Infinity, -Infinity, NaN, 0, -1, undefined, '2', 4])('preserves existing allowance %s', max => {
    expect(raiseReviewStartsPerTick(max, { floor, cpuIdlePct: 100 })).toBe(max);
  });
  it('disabled floor never raises the allowance', () => {
    expect(raiseReviewStartsPerTick(2, { floor: { ...floor, minConcurrent: 0 }, cpuIdlePct: 100 })).toBe(2);
  });
  it.each([undefined, null, '3', -1, 1.5, 99, 3])('loads file review starts %j with fail-closed integer bounds', value => {
    const readFile = () => JSON.stringify({ redTeam: { queue: { reviewStartsPerTickWhileIdle: value } } });
    const expected = Number.isInteger(value) && value >= 0 ? Math.min(value, 6) : 0;
    expect(loadRedTeamQueueFloor({ env: {}, readFile }).reviewStartsPerTick).toBe(expected);
    expect(RED_TEAM_QUEUE_REVIEW_STARTS_CAP).toBe(6);
  });
  it.each([['3', 3], ['99', 6], ['', 0], [' ', 0], ['bad', 0], ['Infinity', 0], ['1.5', 0], ['-1', 0]])(
    'environment review starts %j overrides file with %s', (value, expected) => {
      const log = vi.fn();
      const readFile = () => JSON.stringify({ redTeam: { queue: { reviewStartsPerTickWhileIdle: 4 } } });
      expect(loadRedTeamQueueFloor({ env: { WE_RED_TEAM_QUEUE_REVIEW_STARTS_WHILE_IDLE: value }, readFile, log }).reviewStartsPerTick).toBe(expected);
      expect(log.mock.calls.flat().join(' ')).toContain('env WE_RED_TEAM_QUEUE_REVIEW_STARTS_WHILE_IDLE');
    });
});

describe('raiseReviewStartsPerTick guards', () => {
  const f = { minConcurrent: 2, idlePct: 10, reviewStartsPerTick: 3 };
  it('raises 2 to 3 only while idle, never from 1, never on impossible readings', () => {
    expect(raiseReviewStartsPerTick(2, { floor: f, cpuIdlePct: 50 })).toBe(3);
    expect(raiseReviewStartsPerTick(2, { floor: f, cpuIdlePct: 5 })).toBe(2);
    expect(raiseReviewStartsPerTick(1, { floor: f, cpuIdlePct: 50 })).toBe(1);
    expect(raiseReviewStartsPerTick(2, { floor: f, cpuIdlePct: 101 })).toBe(2);
    expect(raiseReviewStartsPerTick(0, { floor: f, cpuIdlePct: 50 })).toBe(0);
    expect(raiseReviewStartsPerTick(Infinity, { floor: f, cpuIdlePct: 50 })).toBe(Infinity);
  });
});

describe('R878 red-team queue admits up to 4 only within the host ceiling', () => {
  const floor4 = { minConcurrent: 6, idlePct: 10, reviewStartsPerTick: 6 };
  it('idle host with ceiling 4 raises remainingStarts to 4', () => {
    const capacity = { lanes: 9, remainingStarts: 2, startsCeiling: 4 };
    applyRedTeamQueueFloor(capacity, { floor: floor4, cpuIdlePct: 50 });
    expect(capacity.remainingStarts).toBe(4);
  });
  it('host ceiling of 2 (R853 not admitting more) holds the queue at 2', () => {
    const capacity = { lanes: 9, remainingStarts: 2, startsCeiling: 2 };
    applyRedTeamQueueFloor(capacity, { floor: floor4, cpuIdlePct: 50 });
    expect(capacity.remainingStarts).toBe(2);
  });
  it('busy CPU never raises above the existing allowance', () => {
    const capacity = { lanes: 9, remainingStarts: 2, startsCeiling: 4 };
    applyRedTeamQueueFloor(capacity, { floor: floor4, cpuIdlePct: 5 });
    expect(capacity.remainingStarts).toBe(2);
  });
});


describe('operator-db red-team capacity override', () => {
  it.each([0, 9, 16, 24])('loads operator minimum %s above env and logs operator-db', minimum => {
    const dir = mkdtempSync(join(tmpdir(), 'red-team-override-'));
    try {
      const file = join(dir, 'operator-overrides.json');
      writeFileSync(file, JSON.stringify({ 'redTeamQueue.minConcurrent': minimum }));
      const log = vi.fn();
      const floor = loadRedTeamQueueFloor({ env: { ...operatorEnv(file), WE_RED_TEAM_QUEUE_MIN_CONCURRENT: '2' }, log });
      expect(floor.minConcurrent).toBe(minimum);
      expect(log.mock.calls.flat().join(' ')).toMatch(/minConcurrent=.*operator-db/);
      const bound = { lanes: 30, startsCeiling: 10, remainingStarts: 0, budget: { left: 30 } };
      applyRedTeamQueueFloor(bound, { floor, cpuIdlePct: 100 });
      expect(redTeamQueueAdmitCount(bound)).toBe(Math.min(minimum, 10));
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it.each([12, 99])('clamps direct floor input %s to the non-operator cap 6', minimum => {
    const bound = { lanes: 20, startsCeiling: Infinity, remainingStarts: 0, budget: { left: 20 } };
    applyRedTeamQueueFloor(bound, { floor: { minConcurrent: minimum, idlePct: 10 }, cpuIdlePct: 100 });
    expect(redTeamQueueAdmitCount(bound)).toBe(6);
  });
  it('oversized operator input disables capacity raises despite a valid looser env value', () => {
    const dir = mkdtempSync(join(tmpdir(), 'red-team-override-'));
    try {
      const file = join(dir, 'operator-overrides.json'); writeFileSync(file, JSON.stringify({ 'redTeamQueue.minConcurrent': 25 }));
      expect(loadRedTeamQueueFloor({ env: { ...operatorEnv(file), WE_RED_TEAM_QUEUE_MIN_CONCURRENT: '3' } }).minConcurrent).toBe(0);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

it('corrupt operator store disables red-team capacity raises and logs operator-db-unreadable', () => {
  const dir = mkdtempSync(join(tmpdir(), 'red-team-corrupt-'));
  try {
    const file = join(dir, 'operator.json'); writeFileSync(file, '{');
    const log = vi.fn();
    const floor = loadRedTeamQueueFloor({ env: { ...operatorEnv(file),
      WE_RED_TEAM_QUEUE_MIN_CONCURRENT: '12', WE_RED_TEAM_QUEUE_REVIEW_STARTS_WHILE_IDLE: '6' }, log });
    expect(floor).toEqual({ minConcurrent: 0, idlePct: 10, reviewStartsPerTick: 0, maxProbesPerTick: 6 });
    expect(log.mock.calls.flat().join(' ')).toContain('operator-db-unreadable');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});


it('operator minimum 12 reaches 12 while a copied direct input remains capped at 6', () => {
  const dir = mkdtempSync(join(tmpdir(), 'red-team-authority-'));
  try {
    const file = join(dir, 'operator.json');
    writeFileSync(file, JSON.stringify({ 'redTeamQueue.minConcurrent': 12 }));
    const floor = loadRedTeamQueueFloor({ env: { ...operatorEnv(file) } });
    const capacity = () => ({ lanes: 20, startsCeiling: 20, remainingStarts: 0, budget: { left: 20 } });
    const operator = capacity(), direct = capacity();
    applyRedTeamQueueFloor(operator, { floor, cpuIdlePct: 100 });
    applyRedTeamQueueFloor(direct, { floor: { ...floor }, cpuIdlePct: 100 });
    expect(redTeamQueueAdmitCount(operator)).toBe(12);
    expect(redTeamQueueAdmitCount(direct)).toBe(6);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});


it.each([
  ['redTeamQueue.minConcurrent', '1'],
  ['redTeamQueue.minConcurrent', 25],
  ['redTeamQueue.unknownCapacity', 1],
  ['redTeamQueue.minConcurrentIdlePct', 0],
])('R907 malformed %s=%j disables both red-team capacity raises', (key, value) => {
  const dir = mkdtempSync(join(tmpdir(), 'red-team-invalid-'));
  try {
    const file = join(dir, 'operator.json');
    writeFileSync(file, JSON.stringify({ [key]: value }));
    const log = vi.fn();
    const floor = loadRedTeamQueueFloor({ env: { ...operatorEnv(file),
      WE_RED_TEAM_QUEUE_MIN_CONCURRENT: '12', WE_RED_TEAM_QUEUE_REVIEW_STARTS_WHILE_IDLE: '6' }, log });
    expect(floor).toEqual({ minConcurrent: 0, idlePct: 10, reviewStartsPerTick: 0, maxProbesPerTick: 6 });
    const bound = { lanes: 20, startsCeiling: 20, remainingStarts: 0, budget: { left: 20 } };
    applyRedTeamQueueFloor(bound, { floor, cpuIdlePct: 100 });
    expect(redTeamQueueAdmitCount(bound)).toBe(0);
    expect(log.mock.calls.flat().join(' ')).toMatch(/operator-db-(unreadable|invalid)/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

describe('live red-team queue reconciliation', () => {
  const seed = f => {
    f.queue.sync(repo, candidates([1, 2]));
    f.queue.admit(repo, 1);
    f.queue.settle(repo, { rows: [{ prNumber: 1, action: 'skip', why: 'superseded acceptance' }] });
  };
  it.each(['MERGED', 'CLOSED'])('evicts a live %s PR before sync can re-enqueue its stale planner row', state => {
    const readLivePr = vi.fn(({ pr }) => ({ state: pr === 1 ? state : 'OPEN', comments: [], headRefOid: head(pr) }));
    const f = fixture({ readLivePr }); seed(f);
    const run = vi.fn(options => {
      expect(options.plan.refusals.map(row => row.prNumber)).toEqual([2]);
      return refused(2, 'no review capacity left');
    });
    runWithRedTeamQueue({ queue: f.queue, ...inputs([1, 2]), run });
    expect(numbers(f.open().entries())).toEqual([2]);
    expect(f.logs.join(' ')).toContain(`live PR ${state.toLowerCase()}`);
    expect(readLivePr).toHaveBeenCalledTimes(2);
  });
  it.each(['MERGED', 'CLOSED'])('maintenance followed by dispatch never re-enqueues or dispatches a stale %s planner candidate', state => {
    const readLivePr = vi.fn(({ pr }) => ({ state: pr === 1 ? state : 'OPEN', comments: [], headRefOid: head(pr) }));
    const f = fixture({ readLivePr }); seed(f);
    f.queue.reconcile();
    expect(numbers(f.open().entries())).toEqual([2]);
    const afterMaintenance = f.logs.length;
    const run = vi.fn(options => {
      expect(options.plan.refusals.map(row => row.prNumber)).toEqual([2]);
      expect(options.rawPrs.map(pr => pr.number)).toEqual([2]);
      return started(options);
    });
    const result = runWithRedTeamQueue({ queue: f.queue, ...inputs([1, 2]), run });
    expect(run).toHaveBeenCalledOnce();
    expect(result.dispatched.map(row => row.prNumber)).toEqual([2]);
    expect(f.logs.slice(afterMaintenance).some(line => line.includes(`enqueue ${repo}#1`))).toBe(false);
    expect(f.open().entries()).toEqual([]);
  });
  it('re-keys a changed live head in place, resets attempts/block, and defers stale planner evidence', () => {
    const readLivePr = ({ pr }) => ({ state: 'OPEN', comments: [], headRefOid: pr === 1 ? head(100) : head(pr) });
    const f = fixture({ readLivePr }); seed(f);
    runWithRedTeamQueue({ queue: f.queue, ...inputs([1, 2]), run: options => {
      expect(options.plan.refusals.map(row => row.prNumber)).toEqual([2]);
      return refused(2, 'no review capacity left');
    } });
    const entries = f.open().entries();
    expect(numbers(entries)).toEqual([1, 2]);
    expect(entries[0]).toMatchObject({ head: head(100), attempts: 0 });
    expect(entries[0].blocked).toBeUndefined();
    expect(f.logs.join(' ')).toContain('re-key');
  });
  it.each(['null', 'throw', 'incomplete'])('keeps and logs %s live evidence even when absent from candidates', mode => {
    const f = fixture(); seed(f);
    const before = f.queue.entries();
    const readLivePr = () => { if (mode === 'throw') throw new Error('offline'); return mode === 'null' ? null : { state: 'OPEN' }; };
    runWithRedTeamQueue({ queue: f.queue, ...inputs([]), readLivePr, run: () => ({}) });
    expect(f.open().entries()).toEqual(before);
    expect(f.logs.filter(line => line.includes('live PR unreadable'))).toHaveLength(2);
  });
  it.each(['null', 'throw', 'incomplete'])('blocks runnable persisted candidates from dispatch on %s live evidence and keeps them persisted', mode => {
    const f = fixture();
    f.queue.sync(repo, candidates([1, 2]));
    const before = f.open().entries();
    expect(before.every(entry => entry.blocked === undefined)).toBe(true);
    const readLivePr = vi.fn(() => {
      if (mode === 'throw') throw new Error('offline');
      return mode === 'null' ? null : { state: 'OPEN' };
    });
    const run = vi.fn(options => {
      expect(options.plan.refusals).toEqual([]);
      expect(options.rawPrs).toEqual([]);
      return started(options);
    });
    const result = runWithRedTeamQueue({ queue: f.open(), ...inputs([1, 2]), readLivePr, run });
    expect(run).toHaveBeenCalledOnce();
    expect(readLivePr).toHaveBeenCalledTimes(2);
    expect(result.dispatched).toEqual([]);
    expect(f.open().entries()).toEqual(before);
    expect(f.logs.filter(line => line.includes('live PR unreadable'))).toHaveLength(2);
  });
});

// Persist the production queue shape and reopen it, including legacy entries without probe turns.
function savedProbeQueue({ count = 10, turns } = {}) {
  const f = fixture();
  const ids = Array.from({ length: count }, (_, index) => index + 1);
  f.files.set(f.file, JSON.stringify(candidates(ids).map(c => ({
    key: `${repo}#${c.pr}`, repo, pr: c.pr, head: c.head, enqueuedAt: 1, attempts: 0,
    blocked: c.pr % 2 ? 'review-unfinished' : 'planner-skip', blockedReason: 'fixture evidence',
    ...(turns ? { lastProbeTurn: turns(c.pr) } : {}),
  }))));
  f.queue = f.open();
  return f;
}

function probeTick(f, floor) {
  const run = vi.fn(options => ({
    rows: options.plan.refusals.map(row => ({ prNumber: row.prNumber, action: 'skip', why: 'review-unfinished' })),
    dispatched: [],
    notStarted: options.plan.refusals.map(row => ({ prNumber: row.prNumber, reason: 'review-unfinished' })),
  }));
  runWithRedTeamQueue({ queue: f.queue, ...inputs(numbers(f.queue.entries())),
    capacity: capacity(1), floor, log: f.log, run });
  expect(run).toHaveBeenCalledOnce();
  return run.mock.calls[0][0].plan.refusals;
}

function probeFloor(source, value, present = true, log = vi.fn()) {
  const configuration = { redTeam: { queue: source === 'file' && present ? { maxProbesPerTick: value } : {} } };
  const store = join(operatorRoot, 'probe-overrides.json');
  // JSON stores encode non-finite numbers as null. Direct-floor tests below also exercise raw NaN/Infinity.
  writeFileSync(store, JSON.stringify(source === 'operator' && present ? { 'redTeamQueue.maxProbesPerTick': value } : {}));
  return loadRedTeamQueueFloor({ env: operatorEnv(store), file: 'probe-settings.json',
    readFile: () => JSON.stringify(configuration), log });
}

describe('probe cap resolution through queue admission', () => {
  it.each([-1, 2.5, 51, '7', null])('invalid configured cap %s falls back to six actual probes', value => {
    const floor = probeFloor('file', value);
    expect(floor.maxProbesPerTick).toBe(6);
    expect(probeTick(savedProbeQueue(), floor)).toHaveLength(6);
  });

  it.each([[0, 0], [3, 3], [10, 6], [50, 6], ['7', 6]])(
    'unreadable operator store restricts file cap %s to %i actual probes', (cap, expected) => {
      const store = join(operatorRoot, 'probe-cap-fallback-contract.json');
      writeFileSync(store, '{');
      const log = vi.fn();
      const floor = loadRedTeamQueueFloor({ env: operatorEnv(store), file: 'probe-settings.json',
        readFile: () => JSON.stringify({ redTeam: { queue: { maxProbesPerTick: cap } } }), log });
      expect(floor.maxProbesPerTick).toBe(expected);
      expect(probeTick(savedProbeQueue(), floor)).toHaveLength(expected);
      expect(log.mock.calls.flat().join(' ')).toContain('operator-db-unreadable');
      expect(floor.minConcurrent).toBe(0);
      expect(floor.reviewStartsPerTick).toBe(0);
    });

  it.each([
    ['settings-only nondefault', 9, undefined, 9],
    ['lower operator overrides higher settings', 9, 3, 3],
    ['higher operator overrides lower settings', 3, 9, 9],
    ['oversized settings defaults to six', 500, undefined, 6],
    ['operator at hard ceiling overrides settings', 3, 50, 50],
    ['oversized operator uses restrictive fallback', 9, 500, 6],
    ['invalid settings defaults to six', '9', undefined, 6],
    ['invalid operator uses restrictive fallback', 9, '3', 6],
    ['invalid operator retains lower file cap', 3, '9', 3],
    ['invalid operator retains file zero switch', 0, '9', 0],
  ])('%s determines the actual bounded probe count', (_name, fileCap, operatorCap, expected) => {
    const store = join(operatorRoot, 'probe-cap-precedence.json');
    writeFileSync(store, JSON.stringify(operatorCap === undefined ? {} : { 'redTeamQueue.maxProbesPerTick': operatorCap }));
    const floor = loadRedTeamQueueFloor({ env: operatorEnv(store), file: 'probe-settings.json',
      readFile: () => JSON.stringify({ redTeam: { queue: { maxProbesPerTick: fileCap } } }), log: vi.fn() });
    expect(floor.maxProbesPerTick).toBe(expected);
    expect(probeTick(savedProbeQueue({ count: 60 }), floor)).toHaveLength(expected);
  });

  it.each([
    ['settings', 'fails closed to zero actual probes', 0],
    ['operator', 'uses six actual probes', 6],
  ])('unreadable %s %s', (source, _behavior, expected) => {
    const store = join(operatorRoot, 'probe-cap-unreadable.json');
    writeFileSync(store, source === 'operator' ? '{' : '{}');
    const floor = loadRedTeamQueueFloor({ env: operatorEnv(store), file: 'probe-settings.json',
      readFile: () => {
        if (source === 'settings') throw new Error('settings unreadable');
        return JSON.stringify({ redTeam: { queue: { maxProbesPerTick: 9 } } });
      }, log: vi.fn() });
    expect(floor.maxProbesPerTick).toBe(expected);
    expect(probeTick(savedProbeQueue(), floor)).toHaveLength(expected);
  });
});

describe('probe cap setting', () => {
  it.each(['file', 'operator'])('%s setting 10 probes all ten blocked entries in one tick', source => {
    const f = savedProbeQueue();
    const floor = probeFloor(source, 10);
    const rows = probeTick(f, floor);
    expect(rows.map(row => row.prNumber)).toEqual(numbers(f.queue.entries()));
    expect(rows).toHaveLength(10);
    expect(floor.maxProbesPerTick).toBe(10);
  });

  it.each(['file', 'operator'])('%s setting 0 disables probes and retains blocked entries', source => {
    const f = savedProbeQueue();
    const before = f.queue.entries();
    const floor = probeFloor(source, 0);
    expect(floor.maxProbesPerTick).toBe(0);
    expect(probeTick(f, floor)).toEqual([]);
    expect(f.open().entries()).toEqual(before);
  });

  it('setting absent defaults to exactly six probes among ten blocked entries', () => {
    const f = savedProbeQueue();
    const floor = probeFloor('file', undefined, false);
    expect(probeTick(f, floor).map(row => row.prNumber)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(floor.maxProbesPerTick).toBe(6);
  });

  it.each([
    ['file', 'defaults to six', 6],
    ['operator', 'uses restrictive fallback of six', 6],
  ])('%s setting 500 %s', (source, _behavior, expected) => {
    const floor = probeFloor(source, 500);
    const rows = probeTick(savedProbeQueue({ count: 60 }), floor);
    expect(rows).toHaveLength(expected);
    expect(Number.isSafeInteger(floor.maxProbesPerTick)).toBe(true);
    expect(floor.maxProbesPerTick).toBe(expected);
  });

  it('probe order stays least-recently-probed first across persisted ticks', () => {
    const f = savedProbeQueue({ turns: pr => 11 - pr });
    const floor = probeFloor('file', undefined, false);
    expect(probeTick(f, floor).map(row => row.prNumber).sort((a, b) => a - b)).toEqual([5, 6, 7, 8, 9, 10]);
    const advanced = f.open().entries().filter(entry => entry.lastProbeTurn > 10)
      .sort((a, b) => a.lastProbeTurn - b.lastProbeTurn);
    expect(numbers(advanced)).toEqual([10, 9, 8, 7, 6, 5]);
    f.queue = f.open();
    expect(probeTick(f, floor).map(row => row.prNumber).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 9, 10]);
  });
});

describe('settings probe cap availability', () => {
  it.each([
    ['missing redTeam', {}],
    ['missing queue', { redTeam: {} }],
    ['missing key', { redTeam: { queue: {} } }],
  ])('%s defaults to six probes and logs the default source', (_name, configuration) => {
    const log = vi.fn();
    const floor = loadRedTeamQueueFloor({ env: {}, file: 'probe-settings.json',
      readFile: () => JSON.stringify(configuration), log });
    expect(floor.maxProbesPerTick).toBe(6);
    expect(probeTick(savedProbeQueue(), floor)).toHaveLength(6);
    expect(log.mock.calls.flat().join(' ')).toContain('source: default');
  });

  it.each([
    ['ENOENT', () => { throw Object.assign(new Error('missing'), { code: 'ENOENT' }); }],
    ['EACCES', () => { throw Object.assign(new Error('denied'), { code: 'EACCES' }); }],
    ['read throws', () => { throw new Error('read failed'); }],
    ['unparseable', () => '{'],
  ])('%s settings disables probes and logs settings unreadable loudly', (_name, readFile) => {
    const log = vi.fn();
    const floor = loadRedTeamQueueFloor({ env: {}, file: 'probe-settings.json', readFile, log });
    expect(floor.maxProbesPerTick).toBe(0);
    expect(probeTick(savedProbeQueue(), floor)).toHaveLength(0);
    const messages = log.mock.calls.flat().join(' ');
    expect(messages).toContain('probes OFF');
    expect(messages).toContain('settings unreadable');
  });

  it.each([0, 9, 50])('unreadable settings disables probes even with valid operator cap %i', cap => {
    const store = join(operatorRoot, 'probe-settings-unreadable.json');
    writeFileSync(store, JSON.stringify({ 'redTeamQueue.maxProbesPerTick': cap }));
    const log = vi.fn();
    const floor = loadRedTeamQueueFloor({ env: operatorEnv(store), file: 'probe-settings.json',
      readFile: () => { throw new Error('read failed'); }, log });
    expect(floor.maxProbesPerTick).toBe(0);
    expect(probeTick(savedProbeQueue({ count: 60 }), floor)).toHaveLength(0);
    expect(log.mock.calls.flat().join(' ')).toContain('probes OFF');
  });

  it.each([1, 6, 50])('valid settings cap %i supplies that many probes', cap => {
    const log = vi.fn();
    const floor = probeFloor('file', cap, true, log);
    expect(floor.maxProbesPerTick).toBe(cap);
    expect(probeTick(savedProbeQueue({ count: 60 }), floor)).toHaveLength(cap);
    expect(log.mock.calls.flat().join(' ')).toContain('source: scripts/settings/red-team-queue.json');
  });

  it('direct floor oversized or absent cap defaults to six', () => {
    const f = savedProbeQueue({ count: 60 });
    expect(probeTick(f, { maxProbesPerTick: 500 })).toHaveLength(6);
    expect(f.logs.join(' ')).toContain('using default');
    expect(probeTick(savedProbeQueue(), {})).toHaveLength(6);
  });
});

describe('invalid probe cap', () => {
  const invalid = [-1, 2.5, 51, 500, '7', NaN, Infinity, null, true, false, {}, []];
  const invalidSettings = invalid;
  describe.each([
    ['file', 'defaults to six probes', 6],
    ['operator', 'uses restrictive fallback of six probes', 6],
  ])('%s setting', (source, behavior, expected) => {
    it.each(invalidSettings)(`%s ${behavior} and logs loudly`, value => {
      const log = vi.fn();
      const floor = probeFloor(source, value, true, log);
      expect(probeTick(savedProbeQueue(), floor)).toHaveLength(expected);
      expect(floor.maxProbesPerTick).toBe(expected);
      const messages = log.mock.calls.flat().join(' ');
      expect(messages).toContain(`maxProbesPerTick=${expected}`);
      expect(messages).toMatch(/invalid/i);
    });
  });
  it.each(invalid)('raw floor value %s defaults to six probes and logs loudly', value => {
    const f = savedProbeQueue();
    expect(probeTick(f, { maxProbesPerTick: value })).toHaveLength(6);
    expect(f.logs.join(' ')).toContain('using default');
  });
  it.each(invalid)('direct admission value %s defaults to six probes and logs loudly', maxProbes => {
    const f = savedProbeQueue();
    const before = numbers(f.queue.entries());
    expect(f.queue.admit(repo, 0, { maxProbes })).toHaveLength(6);
    expect(numbers(f.open().entries())).toEqual(before);
    expect(f.logs.join(' ')).toContain('using default');
  });
  it.each([undefined, 0, 1, 6, 50])('direct admission value %s uses the default or valid cap', maxProbes => {
    const f = savedProbeQueue({ count: 60 });
    expect(f.queue.admit(repo, 0, { maxProbes })).toHaveLength(maxProbes ?? 6);
  });
  it.each([0, 1, 6, 50])('an unreadable operator store uses the stricter of settings cap %i and six and logs loudly', cap => {
    const store = join(operatorRoot, 'restrictive-probe-store.json');
    writeFileSync(store, '{');
    const log = vi.fn();
    const floor = loadRedTeamQueueFloor({ env: operatorEnv(store), file: 'probe-settings.json',
      readFile: () => JSON.stringify({ redTeam: { queue: { maxProbesPerTick: cap } } }), log });
    expect(floor.maxProbesPerTick).toBe(Math.min(cap, 6));
    expect(probeTick(savedProbeQueue(), floor)).toHaveLength(Math.min(cap, 6));
    expect(log.mock.calls.flat().join(' ')).toMatch(/maxProbesPerTick=\d+ .*operator-db-unreadable.*stricter/);
  });

  it('an unreadable operator store returns null policy and invalid settings use six probes', () => {
    const store = join(operatorRoot, 'unreadable-probe-store.json');
    writeFileSync(store, '{');
    operatorEnv(store);
    expect(readOperatorPolicy('redTeamQueue')).toBeNull();
    const floor = loadRedTeamQueueFloor({ env: {}, file: 'probe-settings.json',
      readFile: () => JSON.stringify({ redTeam: { queue: { maxProbesPerTick: 500 } } }) });
    expect(probeTick(savedProbeQueue(), floor)).toHaveLength(6);
    expect(floor.maxProbesPerTick).toBe(6);
  });
});

describe('decided red-team queue heads', () => {
  const published = {
    readStatus: () => null, readCarry: () => null, readCarriedCheck: () => false,
    readCheckFact: () => ({ ok: true }),
  };
  const result = (pr, rev, blocked = false, login = 'web-everything') => ({
    author: { login, ...gqlAccount(login) },
    body: renderRedTeamComment({ pr, rev, provider: 'codex', model: 'm', recheckStatus: 'ok', foldedVerdict: blocked ? 'changes' : 'accept',
      findings: blocked ? [{ summary: 'Fix required.', category: 'edge-case', impactIfUnfixed: 'broken', file: 'src/example.mjs', line: 1,
        confirmedByRecheck: true }] : [] }),
  });
  describe('RQDL decided hold labels', () => {
    const h1 = '1'.repeat(40), h2 = '2'.repeat(40), h3 = '3'.repeat(40);
    const control = { prNumber: 99, kind: 'review-needed', headSha: head(99), metadata: { source: 'fixture', tags: ['keep'] } };
    const controlPr = { number: 99, headRefOid: head(99), title: 'unmanaged row', labels: [{ name: 'keep' }], metadata: { order: 99 } };
    const entry = (pr, extra = {}) => ({ key: `${repo}#${pr}`, repo, pr, head: head(pr), enqueuedAt: 100, attempts: 0, ...extra });
    const blocked = pr => entry(pr, { blocked: 'planner-skip', blockedReason: 'fixture planner refusal', lastProbeTurn: 1 });
    const hold = (pr, cause) => `${prefix}hold ${repo}#${pr}: ${cause}; waiting for a later tick`;
    const decidedLine = (pr = 1, rev = head(1)) => hold(pr, `decided (red-team result on head ${rev.slice(0, 12)})`);
    const readerNames = ['readLivePr', 'readCarry', 'readStatus', 'readCarriedCheck', 'readCheckFact',
      'readNetFiles', 'readSkipCardOnly', 'readCpuIdlePct'];

    // These two helpers are self-contained so an offline harness can copy them byte for byte.
    function recordReaders(readers) {
      const record = [];
      const wrapped = Object.fromEntries(Object.entries(readers).map(([name, reader]) => [name, (...args) => {
        const call = { name, args: structuredClone(args) };
        record.push(call);
        try {
          const value = reader(...args);
          call.value = structuredClone(value);
          return value;
        } catch (error) {
          call.error = { name: error.name, message: error.message, code: error.code };
          throw error;
        }
      }]));
      return { readers: wrapped, record };
    }
    function replayReaders(record) {
      const remaining = structuredClone(record), misses = [];
      const names = ['readLivePr', 'readCarry', 'readStatus', 'readCarriedCheck', 'readCheckFact',
        'readNetFiles', 'readSkipCardOnly', 'readCpuIdlePct'];
      const readers = Object.fromEntries(names.map(name => [name, (...args) => {
        const index = remaining.findIndex(call => call.name === name && JSON.stringify(call.args) === JSON.stringify(args));
        if (index < 0) {
          misses.push([name, structuredClone(args)]);
          throw Object.assign(new Error(`Missing recorded evidence: ${name}`), { name: 'MissingEvidenceError' });
        }
        const call = remaining.splice(index, 1)[0];
        if (call.error) throw Object.assign(new Error(call.error.message), { name: call.error.name, code: call.error.code });
        return structuredClone(call.value);
      }]));
      return { readers, misses, get completeness() { return misses.length ? 'incomplete' : 'complete'; } };
    }

    function rqdlFixture(mode = 'RQDL1', { startingBytes, readers: injected } = {}) {
      const root = mkdtempSync(join(operatorRoot, 'rqdl-'));
      const file = join(root, 'queue.json');
      const two = mode === 'RQDL5' || mode === 'RQDL10';
      const initial = mode === 'RQDL5' ? [entry(1), entry(2)] : mode === 'RQDL10' ? [blocked(2)]
        : mode === 'RQDL11' ? [blocked(1)] : mode === 'RQDL12' ? [entry(3)] : [];
      writeFileSync(file, startingBytes ?? JSON.stringify(initial));
      const status = { repo, pr: 1, head: head(1), status: 'finished', result: 'ran', retryCount: 1,
        sealedBreaks: sealedBreakKeys([{ category: 'edge-case', impactIfUnfixed: 'broken', file: 'src/example.mjs',
          line: 1, summary: 'Fix required.', confirmedByRecheck: true }]) };
      let currentHead = mode === 'RQDL3' || mode === 'RQDL8' ? h2 : mode === 'RQDL9' ? h1 : head(1);
      const readers = injected ?? {
        ...published,
        readLivePr: ({ pr }) => {
          if (mode === 'RQDL4 live' || (mode === 'RQDL10' && pr === 2)) {
            throw Object.assign(new Error('fixture live unreadable'), { name: 'FixtureReadError', code: 'EACCES' });
          }
          const rev = pr === 1 ? currentHead : head(pr);
          return { number: pr, state: 'OPEN', isDraft: false, headRefOid: rev, labels: [],
            comments: mode === 'RQDL4 comments' ? null
              : mode === 'RQDL3' || mode === 'RQDL5' || (mode === 'RQDL9' && rev === h3) ? []
                : [result(pr, rev, mode === 'RQDL6')] };
        },
        readStatus: () => mode === 'RQDL6' ? status : null,
        readCheckFact: () => mode === 'RQDL6'
          ? { ok: false, reason: 'red-team check run failed (failure)' } : { ok: true },
        readNetFiles: () => ({ ok: false, reason: 'fixture net files unreadable' }),
        readSkipCardOnly: () => false,
        readCpuIdlePct: () => 0,
      };
      const f = fixture({ file, readFile: readFileSync, writeFile: writeFileSync, rename: renameSync, unlink: unlinkSync,
        reprobeDir: null, env: {}, ...readers });
      const real = f.queue;
      // Keep a phantom blocked lookup next to the real queue's decided evidence, through exported APIs only.
      const queue = mode === 'RQDL11' ? { ...real, entries: () => [blocked(1), ...real.entries()] } : real;
      const raw = (two ? [1, 2] : [1]).map(number => ({ number,
        headRefOid: number === 1 && ['RQDL8', 'RQDL9'].includes(mode) ? h1 : head(number),
        title: `fixture PR ${number}`, labels: [], metadata: { order: number, keep: ['all', 'fields'] } }));
      const plan = { dispatch: [], metadata: { source: 'fixture plan' }, refusals: [
        ...raw.map(pr => ({ prNumber: pr.number, kind: 'already-reviewed-head', headSha: pr.headRefOid,
          why: 'fixture accepted', metadata: { source: 'planner', order: pr.number } })), control,
      ] };
      const ticks = [];
      function tick(overrides = {}) {
        const begin = f.logs.length;
        let runArgs;
        runWithRedTeamQueue({ queue, repo, plan, rawPrs: [...raw, controlPr], ...readers, env: {},
          capacity: capacity(mode === 'RQDL5' ? 1 : 2), floor: { minConcurrent: 0, maxProbesPerTick: 0 }, log: f.log,
          run: options => {
            runArgs = structuredClone({ plan: options.plan, rawPrs: options.rawPrs });
            return { rows: options.plan.refusals.filter(row => row.kind === 'already-reviewed-head')
              .map(row => ({ prNumber: row.prNumber, action: 'skip', why: 'no review capacity left' })) };
          }, ...overrides });
        const observation = { logs: f.logs.slice(begin), runArgs, queueBytes: readFileSync(file, 'utf8') };
        ticks.push(observation);
        return observation;
      }
      return { ...f, queue, file, readers, tick, ticks, initialBytes: readFileSync(file, 'utf8'), real,
        moveHead: rev => { currentHead = rev; } };
    }
    const lines = (tick, pr = 1) => tick.logs.filter(line => line.startsWith(`${prefix}hold ${repo}#${pr}:`));
    function scenarioTicks(mode) {
      const f = rqdlFixture(mode);
      f.tick();
      if (mode === 'RQDL7') f.tick();
      if (mode === 'RQDL9') { f.moveHead(h3); f.tick(); }
      return f;
    }

    describe('RTHR admission-held causes', () => {
      const h4 = '4'.repeat(40);
      const superseded = (liveHead = h2, rowHead = head(1)) =>
        `superseded (live head ${liveHead.slice(0, 12)}, row head ${rowHead.slice(0, 12)})`;
      const heldLines = (tick, pr = 1) => lines(tick, pr).filter(line => line.endsWith('; waiting for a later tick'));
      const modes = ['RTHR1', 'RTHR2', 'RTHR3', 'RTHR4', 'RTHR5', 'RTHR6 live', 'RTHR6 comments',
        'RTHR6 blocked', 'RTHR6 attempt', 'RTHR9', 'RTHR10', 'RTHR11', 'RTHR12', 'RTHR13',
        'RTHR14', 'RTHR15', 'RTHR16', 'RTHR17'];

      function rthrFixture(mode) {
        const root = mkdtempSync(join(operatorRoot, 'rthr-')), file = join(root, 'queue.json');
        const lifecycle = ['RTHR11', 'RTHR12', 'RTHR17'].includes(mode);
        const prs = mode === 'RTHR14' ? [1, 2, 3, 4] : ['RTHR15', 'RTHR17'].includes(mode) ? [1, 2, 3]
          : ['RTHR4', 'RTHR5', 'RTHR11', 'RTHR12'].includes(mode) ? [1, 2] : [1];
        const initial = ['RTHR1', 'RTHR6 blocked'].includes(mode) ? [blocked(1)]
          : mode === 'RTHR14' ? [blocked(1), ...prs.slice(1).map(pr => entry(pr))]
            : ['RTHR2', 'RTHR6 live', 'RTHR6 comments', 'RTHR9', 'RTHR10', 'RTHR16'].includes(mode) ? []
              : prs.map(pr => entry(pr));
        writeFileSync(file, JSON.stringify(initial));
        const raw = prs.map(number => ({ number, headRefOid: head(number), title: `fixture PR ${number}`,
          labels: [], metadata: { order: number, keep: ['all', 'fields'] } }));
        const plan = { dispatch: [], metadata: { source: 'fixture plan' }, refusals: [
          ...raw.map(pr => ({ prNumber: pr.number, kind: 'already-reviewed-head', headSha: pr.headRefOid,
            why: 'fixture accepted', metadata: { source: 'planner', order: pr.number } })), control,
        ] };
        const live = new Map(prs.map(pr => [pr, { number: pr, state: 'OPEN', isDraft: false,
          headRefOid: head(pr), labels: [], comments: [] }]));
        if (['RTHR1', 'RTHR2', 'RTHR9', 'RTHR10', 'RTHR16'].includes(mode) || lifecycle) live.get(1).headRefOid = h2;
        if (mode === 'RTHR1') live.get(1).comments = [result(1, h2)];
        if (mode === 'RTHR3') live.get(1).state = 'MERGED';
        if (mode === 'RTHR13') { live.get(1).state = 'CLOSED'; delete live.get(1).headRefOid; }
        if (['RTHR6 comments', 'RTHR6 blocked', 'RTHR16'].includes(mode) || lifecycle) live.get(1).comments = null;
        if (mode === 'RTHR6 live') live.set(1, new Error('fixture live unreadable'));
        const readers = { ...published, readLivePr: ({ pr }) => {
          const value = live.get(pr);
          if (value instanceof Error) throw value;
          return structuredClone(value);
        }, readNetFiles: () => ({ ok: false, reason: 'fixture net files unreadable' }),
        readSkipCardOnly: () => false, readCpuIdlePct: () => 90 };
        const f = fixture({ file, readFile: readFileSync, writeFile: writeFileSync, rename: renameSync,
          unlink: unlinkSync, reprobeDir: null, env: {}, ...readers });
        const real = f.queue;
        const queue = mode === 'RTHR1' ? { ...real, entries: () => [blocked(1), ...real.entries()],
          supersededHolds: () => new Map([[`${repo}#1`, superseded()]]) } : real;
        const ticks = [];
        function tick({ failure, ...overrides } = {}) {
          const begin = f.logs.length;
          let runArgs;
          const capture = () => {
            const observation = { logs: f.logs.slice(begin), runArgs, queueBytes: readFileSync(file, 'utf8') };
            ticks.push(observation);
            return observation;
          };
          try {
            const outcome = runWithRedTeamQueue({ queue, repo, plan, rawPrs: [...raw, controlPr], ...readers,
              env: {}, capacity: mode === 'RTHR5' ? null : mode === 'RTHR15'
                ? { lanes: 6, remainingStarts: 1, budget: { left: 6 }, startsCeiling: 6 } : capacity(mode === 'RTHR14' ? 2 : 1),
              floor: { minConcurrent: mode === 'RTHR15' ? 2 : 0, idlePct: 10,
                maxProbesPerTick: mode === 'RTHR14' ? 1 : 0 }, log: f.log,
              run: options => {
                runArgs = structuredClone({ plan: options.plan, rawPrs: options.rawPrs });
                if (failure === 'sync') throw new Error('fixture runner failed');
                if (failure === 'async') return Promise.reject(new Error('fixture runner failed'));
                return { rows: options.plan.refusals.filter(row => row.kind === 'already-reviewed-head')
                  .map(row => ({ prNumber: row.prNumber, action: 'skip',
                    why: mode === 'RTHR6 attempt' ? 'fixture planner refusal' : 'no review capacity left' })) };
              }, ...overrides });
            return outcome?.then ? outcome.then(capture, error => { capture(); throw error; }) : capture();
          } catch (error) { capture(); throw error; }
        }
        const match = pr => {
          const rev = live.get(pr).headRefOid;
          raw.find(row => row.number === pr).headRefOid = rev;
          plan.refusals.find(row => row.prNumber === pr).headSha = rev;
        };
        return { ...f, queue, real, ticks, live, raw, plan, tick, match };
      }

      async function scenario(mode) {
        const f = rthrFixture(mode);
        f.tick();
        if (mode === 'RTHR9') { f.match(1); f.tick(); }
        if (mode === 'RTHR10') { f.live.set(1, new Error('fixture live unreadable')); f.tick(); }
        if (['RTHR11', 'RTHR12', 'RTHR17'].includes(mode)) {
          f.match(1); f.live.get(1).comments = [];
          f.live.get(2).headRefOid = h4; f.live.get(2).comments = null;
          if (mode === 'RTHR12') await expect(f.tick({ failure: 'async' })).rejects.toThrow('fixture runner failed');
          else expect(() => f.tick({ failure: 'sync' })).toThrow('fixture runner failed');
          f.live.get(2).headRefOid = head(2); f.live.get(2).comments = [];
          if (mode === 'RTHR17') f.live.get(3).headRefOid = h3;
          f.tick();
        }
        return f;
      }

      it('RTHR1 guard: decided replaces blocked and superseded facts', () => {
        expect(heldLines(rthrFixture('RTHR1').tick())).toEqual([decidedLine(1, h2)]);
      });
      it('RTHR2 a superseded planner row logs superseded, not evidence-unreadable', () => {
        const f = rthrFixture('RTHR2');
        expect(heldLines(f.tick())).toEqual([hold(1, superseded())]);
        expect(f.queue.holdCauses()).toEqual(new Map([[`${repo}#1`, superseded()]]));
      });
      it('RTHR3 a merged live PR logs closed (merged)', () => {
        const f = rthrFixture('RTHR3');
        expect(heldLines(f.tick())).toEqual([hold(1, 'closed (merged)')]);
        expect(f.queue.holdCauses()).toEqual(new Map([[`${repo}#1`, 'closed (merged)']]));
      });
      it('RTHR4 readable capacity names the runnable admissions and bound', () => {
        expect(heldLines(rthrFixture('RTHR4').tick(), 2)).toEqual([hold(2, 'capacity (admitted 1 of 1)')]);
      });
      it('RTHR5 unreadable capacity admits nothing and names capacity-unreadable', () => {
        const tick = rthrFixture('RTHR5').tick();
        expect([1, 2].flatMap(pr => heldLines(tick, pr))).toEqual([hold(1, 'capacity-unreadable'), hold(2, 'capacity-unreadable')]);
        expect(tick.runArgs.plan.refusals).toEqual([control]);
        expect(tick.runArgs.rawPrs).toEqual([controlPr]);
      });
      it.each(['live', 'comments', 'blocked'])('RTHR6 guard: unreadable %s retains its cause and block order', source => {
        expect(heldLines(rthrFixture(`RTHR6 ${source}`).tick())).toEqual([
          ...(source === 'blocked' ? [hold(1, 'planner-skip (waiting for a probe turn)')] : []),
          hold(1, 'evidence-unreadable'),
        ]);
      });

      // Captured before implementation on 2cd609fc434d0f3acbf84207b82d87051c26a8b1.
      // Shared literal tables retain every field and the exact persisted file bytes.
      const rthrBaseRefusals = [
        [{"prNumber":99,"kind":"review-needed","headSha":"0000000000000000000000000000000000000063","metadata":{"source":"fixture","tags":["keep"]}}],
        [{"prNumber":1,"kind":"already-reviewed-head","headSha":"0000000000000000000000000000000000000001","why":"fixture accepted","metadata":{"source":"planner","order":1}},{"prNumber":99,"kind":"review-needed","headSha":"0000000000000000000000000000000000000063","metadata":{"source":"fixture","tags":["keep"]}}],
        [{"prNumber":1,"kind":"already-reviewed-head","headSha":"2222222222222222222222222222222222222222","why":"fixture accepted","metadata":{"source":"planner","order":1}},{"prNumber":99,"kind":"review-needed","headSha":"0000000000000000000000000000000000000063","metadata":{"source":"fixture","tags":["keep"]}}],
        [{"prNumber":2,"kind":"already-reviewed-head","headSha":"0000000000000000000000000000000000000002","why":"fixture accepted","metadata":{"source":"planner","order":2}},{"prNumber":99,"kind":"review-needed","headSha":"0000000000000000000000000000000000000063","metadata":{"source":"fixture","tags":["keep"]}}],
        [{"prNumber":1,"kind":"already-reviewed-head","headSha":"0000000000000000000000000000000000000001","why":"fixture accepted","metadata":{"source":"planner","order":1}},{"prNumber":2,"kind":"already-reviewed-head","headSha":"0000000000000000000000000000000000000002","why":"fixture accepted","metadata":{"source":"planner","order":2}},{"prNumber":3,"kind":"already-reviewed-head","headSha":"0000000000000000000000000000000000000003","why":"fixture accepted","metadata":{"source":"planner","order":3}},{"prNumber":99,"kind":"review-needed","headSha":"0000000000000000000000000000000000000063","metadata":{"source":"fixture","tags":["keep"]}}],
        [{"prNumber":1,"kind":"already-reviewed-head","headSha":"0000000000000000000000000000000000000001","why":"fixture accepted","metadata":{"source":"planner","order":1}},{"prNumber":2,"kind":"already-reviewed-head","headSha":"0000000000000000000000000000000000000002","why":"fixture accepted","metadata":{"source":"planner","order":2}},{"prNumber":99,"kind":"review-needed","headSha":"0000000000000000000000000000000000000063","metadata":{"source":"fixture","tags":["keep"]}}],
      ];
      const rthrBasePrs = [
        [{"number":99,"headRefOid":"0000000000000000000000000000000000000063","title":"unmanaged row","labels":[{"name":"keep"}],"metadata":{"order":99}}],
        [{"number":1,"headRefOid":"0000000000000000000000000000000000000001","title":"fixture PR 1","labels":[],"metadata":{"order":1,"keep":["all","fields"]}},{"number":99,"headRefOid":"0000000000000000000000000000000000000063","title":"unmanaged row","labels":[{"name":"keep"}],"metadata":{"order":99}}],
        [{"number":1,"headRefOid":"2222222222222222222222222222222222222222","title":"fixture PR 1","labels":[],"metadata":{"order":1,"keep":["all","fields"]}},{"number":99,"headRefOid":"0000000000000000000000000000000000000063","title":"unmanaged row","labels":[{"name":"keep"}],"metadata":{"order":99}}],
        [{"number":2,"headRefOid":"0000000000000000000000000000000000000002","title":"fixture PR 2","labels":[],"metadata":{"order":2,"keep":["all","fields"]}},{"number":99,"headRefOid":"0000000000000000000000000000000000000063","title":"unmanaged row","labels":[{"name":"keep"}],"metadata":{"order":99}}],
        [{"number":1,"headRefOid":"0000000000000000000000000000000000000001","title":"fixture PR 1","labels":[],"metadata":{"order":1,"keep":["all","fields"]}},{"number":2,"headRefOid":"0000000000000000000000000000000000000002","title":"fixture PR 2","labels":[],"metadata":{"order":2,"keep":["all","fields"]}},{"number":3,"headRefOid":"0000000000000000000000000000000000000003","title":"fixture PR 3","labels":[],"metadata":{"order":3,"keep":["all","fields"]}},{"number":99,"headRefOid":"0000000000000000000000000000000000000063","title":"unmanaged row","labels":[{"name":"keep"}],"metadata":{"order":99}}],
        [{"number":1,"headRefOid":"0000000000000000000000000000000000000001","title":"fixture PR 1","labels":[],"metadata":{"order":1,"keep":["all","fields"]}},{"number":2,"headRefOid":"0000000000000000000000000000000000000002","title":"fixture PR 2","labels":[],"metadata":{"order":2,"keep":["all","fields"]}},{"number":99,"headRefOid":"0000000000000000000000000000000000000063","title":"unmanaged row","labels":[{"name":"keep"}],"metadata":{"order":99}}],
      ];
      const rthrBaseBytes = [
        "[]",
        "[{\"key\":\"example/project#1\",\"repo\":\"example/project\",\"pr\":1,\"head\":\"0000000000000000000000000000000000000001\",\"enqueuedAt\":100,\"attempts\":0},{\"key\":\"example/project#2\",\"repo\":\"example/project\",\"pr\":2,\"head\":\"0000000000000000000000000000000000000002\",\"enqueuedAt\":100,\"attempts\":0}]",
        "[{\"key\":\"example/project#1\",\"repo\":\"example/project\",\"pr\":1,\"head\":\"0000000000000000000000000000000000000001\",\"enqueuedAt\":100,\"attempts\":0,\"blocked\":\"planner-skip\",\"blockedReason\":\"fixture planner refusal\",\"lastProbeTurn\":1}]",
        "[{\"key\":\"example/project#1\",\"repo\":\"example/project\",\"pr\":1,\"head\":\"0000000000000000000000000000000000000001\",\"enqueuedAt\":100,\"attempts\":1,\"lastProbeTurn\":1,\"blocked\":\"planner-skip\",\"blockedReason\":\"fixture planner refusal\"}]",
        "[{\"key\":\"example/project#1\",\"repo\":\"example/project\",\"pr\":1,\"head\":\"2222222222222222222222222222222222222222\",\"enqueuedAt\":1794225600000,\"attempts\":0}]",
        "[{\"key\":\"example/project#1\",\"repo\":\"example/project\",\"pr\":1,\"head\":\"2222222222222222222222222222222222222222\",\"enqueuedAt\":100,\"attempts\":0},{\"key\":\"example/project#2\",\"repo\":\"example/project\",\"pr\":2,\"head\":\"0000000000000000000000000000000000000002\",\"enqueuedAt\":100,\"attempts\":0}]",
        "[{\"key\":\"example/project#1\",\"repo\":\"example/project\",\"pr\":1,\"head\":\"0000000000000000000000000000000000000001\",\"enqueuedAt\":100,\"attempts\":0,\"lastProbeTurn\":2},{\"key\":\"example/project#2\",\"repo\":\"example/project\",\"pr\":2,\"head\":\"0000000000000000000000000000000000000002\",\"enqueuedAt\":100,\"attempts\":0},{\"key\":\"example/project#3\",\"repo\":\"example/project\",\"pr\":3,\"head\":\"0000000000000000000000000000000000000003\",\"enqueuedAt\":100,\"attempts\":0},{\"key\":\"example/project#4\",\"repo\":\"example/project\",\"pr\":4,\"head\":\"0000000000000000000000000000000000000004\",\"enqueuedAt\":100,\"attempts\":0}]",
        "[{\"key\":\"example/project#1\",\"repo\":\"example/project\",\"pr\":1,\"head\":\"0000000000000000000000000000000000000001\",\"enqueuedAt\":100,\"attempts\":0},{\"key\":\"example/project#2\",\"repo\":\"example/project\",\"pr\":2,\"head\":\"0000000000000000000000000000000000000002\",\"enqueuedAt\":100,\"attempts\":0},{\"key\":\"example/project#3\",\"repo\":\"example/project\",\"pr\":3,\"head\":\"0000000000000000000000000000000000000003\",\"enqueuedAt\":100,\"attempts\":0}]",
        "[{\"key\":\"example/project#1\",\"repo\":\"example/project\",\"pr\":1,\"head\":\"2222222222222222222222222222222222222222\",\"enqueuedAt\":100,\"attempts\":0},{\"key\":\"example/project#2\",\"repo\":\"example/project\",\"pr\":2,\"head\":\"0000000000000000000000000000000000000002\",\"enqueuedAt\":100,\"attempts\":0},{\"key\":\"example/project#3\",\"repo\":\"example/project\",\"pr\":3,\"head\":\"0000000000000000000000000000000000000003\",\"enqueuedAt\":100,\"attempts\":0}]",
        "[{\"key\":\"example/project#1\",\"repo\":\"example/project\",\"pr\":1,\"head\":\"2222222222222222222222222222222222222222\",\"enqueuedAt\":100,\"attempts\":0},{\"key\":\"example/project#2\",\"repo\":\"example/project\",\"pr\":2,\"head\":\"0000000000000000000000000000000000000002\",\"enqueuedAt\":100,\"attempts\":0},{\"key\":\"example/project#3\",\"repo\":\"example/project\",\"pr\":3,\"head\":\"3333333333333333333333333333333333333333\",\"enqueuedAt\":100,\"attempts\":0}]",
      ];
      const rthrBaseDiagnostics = [
        ["review-daemon: red-team queue re-key example/project#1: live head changed; position preserved","review-daemon: red-team queue remove example/project#1: red-team result already on head 2222222222222222222222222222222222222222"],
        [],
        ["review-daemon: red-team queue remove example/project#1: live PR merged"],
        ["review-daemon: red-team queue admit example/project#1: capacity 1; head=0000000000000000000000000000000000000001","review-daemon: red-team queue hold example/project#2: capacity 1; head=0000000000000000000000000000000000000002"],
        ["review-daemon: red-team queue hold example/project#1: capacity 0; head=0000000000000000000000000000000000000001","review-daemon: red-team queue hold example/project#2: capacity 0; head=0000000000000000000000000000000000000002"],
        ["review-daemon: red-team queue keep example/project#1: live PR unreadable; admission deferred"],
        ["review-daemon: red-team queue keep example/project#1: red-team verdict evidence unreadable; admission deferred"],
        ["review-daemon: red-team queue admit example/project#1: capacity 1; head=0000000000000000000000000000000000000001","review-daemon: red-team queue blocked example/project#1: fixture planner refusal","review-daemon: red-team queue hold example/project#1: attempt 1/3"],
        ["review-daemon: red-team queue admit example/project#1: capacity 1; head=2222222222222222222222222222222222222222","review-daemon: red-team queue enqueue example/project#1"],
        ["review-daemon: red-team queue keep example/project#1: red-team verdict evidence unreadable; admission deferred","review-daemon: red-team queue admit example/project#2: capacity 1; head=0000000000000000000000000000000000000002","review-daemon: red-team queue re-key example/project#1: live head changed; position preserved"],
        ["review-daemon: red-team queue keep example/project#2: red-team verdict evidence unreadable; admission deferred","review-daemon: red-team queue admit example/project#1: capacity 1; head=2222222222222222222222222222222222222222"],
        ["review-daemon: red-team queue admit example/project#1: capacity 1; head=2222222222222222222222222222222222222222","review-daemon: red-team queue hold example/project#2: capacity 1; head=0000000000000000000000000000000000000002"],
        ["review-daemon: red-team queue remove example/project#1: live PR closed"],
        ["review-daemon: red-team queue probe example/project#1: capacity 2; head=0000000000000000000000000000000000000001","review-daemon: red-team queue admit example/project#2: capacity 2; head=0000000000000000000000000000000000000002","review-daemon: red-team queue admit example/project#3: capacity 2; head=0000000000000000000000000000000000000003","review-daemon: red-team queue hold example/project#4: capacity 2; head=0000000000000000000000000000000000000004","review-daemon: red-team queue advance probe turns for example/project","review-daemon: red-team queue unblocked example/project#1"],
        ["review-daemon: red-team queue floor raises remainingStarts 1 -> 2: CPU idle 90% >= 10%","review-daemon: red-team queue admit example/project#1: capacity 2; head=0000000000000000000000000000000000000001","review-daemon: red-team queue admit example/project#2: capacity 2; head=0000000000000000000000000000000000000002","review-daemon: red-team queue hold example/project#3: capacity 2; head=0000000000000000000000000000000000000003"],
        ["review-daemon: red-team queue keep example/project#1: red-team verdict evidence unreadable; admission deferred","review-daemon: red-team queue admit example/project#2: capacity 1; head=0000000000000000000000000000000000000002","review-daemon: red-team queue hold example/project#3: capacity 1; head=0000000000000000000000000000000000000003","review-daemon: red-team queue re-key example/project#1: live head changed; position preserved"],
        ["review-daemon: red-team queue keep example/project#2: red-team verdict evidence unreadable; admission deferred","review-daemon: red-team queue admit example/project#1: capacity 1; head=2222222222222222222222222222222222222222","review-daemon: red-team queue hold example/project#3: capacity 1; head=0000000000000000000000000000000000000003"],
        ["review-daemon: red-team queue admit example/project#1: capacity 1; head=2222222222222222222222222222222222222222","review-daemon: red-team queue hold example/project#2: capacity 1; head=0000000000000000000000000000000000000002","review-daemon: red-team queue re-key example/project#3: live head changed; position preserved"],
      ];
      const rthrBaseTicks = {
        "RTHR1": [[0,0,0,0]],
        "RTHR2": [[0,0,0,1]],
        "RTHR3": [[0,0,0,2]],
        "RTHR4": [[1,1,1,3]],
        "RTHR5": [[0,0,1,4]],
        "RTHR6 live": [[0,0,0,5]],
        "RTHR6 comments": [[0,0,0,6]],
        "RTHR6 blocked": [[0,0,2,6]],
        "RTHR6 attempt": [[1,1,3,7]],
        "RTHR9": [[0,0,0,1],[2,2,4,8]],
        "RTHR10": [[0,0,0,1],[0,0,0,5]],
        "RTHR11": [[3,3,5,9],[2,2,5,10],[2,2,5,11]],
        "RTHR12": [[3,3,5,9],[2,2,5,10],[2,2,5,11]],
        "RTHR13": [[0,0,0,12]],
        "RTHR14": [[4,4,6,13]],
        "RTHR15": [[5,5,7,14]],
        "RTHR16": [[0,0,0,6]],
        "RTHR17": [[3,3,8,15],[2,2,8,16],[2,2,9,17]],
      };

      it.each(modes)('RTHR7 complete admission inputs and persisted bytes equal the base: %s', async mode => {
        const f = await scenario(mode);
        expect(f.ticks.map(tick => ({ refusals: tick.runArgs.plan.refusals, rawPrs: tick.runArgs.rawPrs,
          queueBytes: tick.queueBytes }))).toEqual(rthrBaseTicks[mode].map(([rows, prs, bytes]) => ({
          refusals: rthrBaseRefusals[rows], rawPrs: rthrBasePrs[prs], queueBytes: rthrBaseBytes[bytes],
        })));
      });

      it('RTHR8 admission-held lines use the closed list; other hold emitters retain their base bytes', async () => {
        const causes = ['decided \\(red-team result on head [a-f0-9]{12}\\)', 'closed \\((?:merged|closed)\\)',
          'superseded \\(live head [a-f0-9]{12}, row head [a-f0-9]{12}\\)', 'evidence-unreadable',
          ...redTeamQueue.BLOCK_REASON_CODES.map(code => `${code}(?: \\((?:waiting for a probe turn|probes disabled)\\))?`),
          'capacity \\(admitted \\d+ of \\d+\\)', 'capacity-unreadable', 'not-queued'];
        const pattern = new RegExp(`^${prefix}hold example/project#\\d+: (?:${causes.join('|')}); waiting for a later tick$`);
        for (const mode of modes) {
          const f = await scenario(mode);
          expect(f.ticks.map(tick => tick.logs.filter(line => !line.endsWith('; waiting for a later tick'))))
            .toEqual(rthrBaseTicks[mode].map(([, , , diagnostics]) => rthrBaseDiagnostics[diagnostics]));
          for (const tick of f.ticks) for (const line of tick.logs.filter(line => line.endsWith('; waiting for a later tick'))) {
            expect(line).toMatch(pattern);
          }
        }
      });
      it.each(['RTHR9', 'RTHR10'])('%s RED: tick 1 names the superseded row', mode => {
        expect(heldLines(rthrFixture(mode).tick())).toEqual([hold(1, superseded())]);
      });
      it('RTHR9 guard: a matching next tick equals a fresh matching tick', () => {
        const f = rthrFixture('RTHR9'); f.tick(); f.match(1);
        const next = f.tick();
        const fresh = rthrFixture('RTHR9'); fresh.match(1);
        expect(heldLines(next)).toEqual(heldLines(fresh.tick()));
        expect(next.logs.join('\n')).not.toContain('superseded');
      });
      it('RTHR9 RED: a matching tick clears supersededHolds', () => {
        const f = rthrFixture('RTHR9'); f.tick(); f.match(1); f.tick();
        expect(f.queue.supersededHolds()).toEqual(new Map());
      });
      it('RTHR10 guard: an unreadable next tick forgets the superseded fact', () => {
        const f = rthrFixture('RTHR10'); f.tick(); f.live.set(1, new Error('fixture live unreadable'));
        expect(heldLines(f.tick())).toEqual([hold(1, 'evidence-unreadable')]);
      });
      it.each([['RTHR11', 'sync'], ['RTHR12', 'async']])('%s RED: %s runner abort restores both diagnostic structures immediately', async (mode, failure) => {
        const f = rthrFixture(mode); f.tick();
        const before = f.queue.supersededHolds(), causes = f.queue.holdCauses();
        expect(before).toEqual(new Map([[`${repo}#1`, superseded()]]));
        f.match(1); f.live.get(1).comments = [];
        f.live.get(2).headRefOid = h4; f.live.get(2).comments = null;
        if (failure === 'sync') expect(() => f.tick({ failure })).toThrow('fixture runner failed');
        else await expect(f.tick({ failure })).rejects.toThrow('fixture runner failed');
        expect(f.queue.supersededHolds()).toEqual(before);
        expect(f.queue.holdCauses()).toEqual(causes);
      });
      it.each(['sync', 'async'])('RTHR11 RTHR12 guard: %s abort leaves no stale cause on a matching retry', async failure => {
        const f = await scenario(failure === 'sync' ? 'RTHR11' : 'RTHR12');
        expect(f.ticks.at(-1).logs.join('\n')).not.toContain('superseded');
      });
      it('RTHR13 a closed live PR without a head names its state', () => {
        expect(heldLines(rthrFixture('RTHR13').tick())).toEqual([hold(1, 'closed (closed)')]);
      });
      it('RTHR14 probes take no place in admitted 2 of 2', () => {
        const tick = rthrFixture('RTHR14').tick();
        expect(tick.runArgs.plan.refusals.map(row => row.prNumber)).toEqual([1, 2, 3, 99]);
        expect(heldLines(tick, 4)).toEqual([hold(4, 'capacity (admitted 2 of 2)')]);
      });
      it('RTHR15 capacity detail uses the floor-adjusted bound of 2', () => {
        expect(heldLines(rthrFixture('RTHR15').tick(), 3)).toEqual([hold(3, 'capacity (admitted 2 of 2)')]);
      });
      it('RTHR16 mismatch and unreadable comments print superseded then evidence-unreadable', () => {
        const f = rthrFixture('RTHR16');
        expect(heldLines(f.tick())).toEqual([hold(1, superseded()), hold(1, 'evidence-unreadable')]);
        expect(f.queue.holdCauses()).toEqual(new Map([[`${repo}#1`, 'evidence-unreadable']]));
        expect(f.queue.supersededHolds()).toEqual(new Map([[`${repo}#1`, superseded()]]));
      });
      it('RTHR17 a committed tick after abort keeps only its own superseded fact', async () => {
        const f = await scenario('RTHR17');
        expect(f.queue.supersededHolds()).toEqual(new Map([[`${repo}#3`, superseded(h3, head(3))]]));
      });
    });

    it('RQDL1 a decided head logs decided, not not-queued', () => {
      const tick = scenarioTicks('RQDL1').ticks[0];
      expect(lines(tick)).toEqual([decidedLine()]);
      expect(tick.logs.join('\n')).not.toContain('#1: not-queued');
    });

    // Captured on d67b7f687b4d0f16ab19a440aebddcb61e522872 before changing the queue.
    it.each(['RQDL1', 'RQDL3', 'RQDL4 live', 'RQDL4 comments', 'RQDL5', 'RQDL6', 'RQDL7', 'RQDL8',
      'RQDL9', 'RQDL10', 'RQDL11', 'RQDL12'])('RQDL2 complete behaviour is identical for %s', mode => {
      const f = scenarioTicks(mode);
      const observations = f.ticks.map(tick => ({ refusals: tick.runArgs.plan.refusals,
        rawPrs: tick.runArgs.rawPrs, queueBytes: tick.queueBytes }));
      const queueBytes = mode === 'RQDL5'
        ? '[{"key":"example/project#1","repo":"example/project","pr":1,"head":"0000000000000000000000000000000000000001","enqueuedAt":100,"attempts":0},{"key":"example/project#2","repo":"example/project","pr":2,"head":"0000000000000000000000000000000000000002","enqueuedAt":100,"attempts":0}]'
        : mode === 'RQDL10'
          ? '[{"key":"example/project#2","repo":"example/project","pr":2,"head":"0000000000000000000000000000000000000002","enqueuedAt":100,"attempts":0,"blocked":"planner-skip","blockedReason":"fixture planner refusal","lastProbeTurn":1}]'
          : '[]';
      const expected = { refusals: mode === 'RQDL5' ? [{ prNumber: 1, kind: 'already-reviewed-head',
        headSha: '0000000000000000000000000000000000000001', why: 'fixture accepted',
        metadata: { source: 'planner', order: 1 } }, control] : [control],
      rawPrs: mode === 'RQDL5' ? [{ number: 1, headRefOid: '0000000000000000000000000000000000000001',
        title: 'fixture PR 1', labels: [], metadata: { order: 1, keep: ['all', 'fields'] } }, controlPr] : [controlPr], queueBytes };
      expect(observations).toEqual(mode === 'RQDL7' || mode === 'RQDL9' ? [expected, expected] : [expected]);
    });

    it('RQDL3 a live head without a settled result retains the base stale-head hold', () => {
      expect(lines(scenarioTicks('RQDL3').ticks[0])).toEqual([hold(1, `superseded (live head ${h2.slice(0, 12)}, row head ${head(1).slice(0, 12)})`)]);
    });
    it.each(['live', 'comments'])('RQDL4 unreadable %s stays evidence-unreadable', source => {
      expect(lines(scenarioTicks(`RQDL4 ${source}`).ticks[0])).toEqual([hold(1, 'evidence-unreadable')]);
    });
    it('RQDL5 a queued unblocked neighbour still logs bare capacity', () => {
      expect(lines(scenarioTicks('RQDL5').ticks[0], 2)).toEqual([
        `${prefix}hold ${repo}#2: capacity 1; head=${head(2)}`, hold(2, 'capacity (admitted 1 of 1)'),
      ]);
    });
    it('RQDL6 a decided failed head with its retry spent logs decided', () => {
      expect(lines(scenarioTicks('RQDL6').ticks[0])).toEqual([decidedLine()]);
    });
    it('RQDL7 exactly one decided line per tick, repeated on the next tick', () => {
      const f = scenarioTicks('RQDL7');
      for (const tick of f.ticks) expect(lines(tick)).toHaveLength(1);
      expect(f.ticks.flatMap(tick => lines(tick))).toEqual([decidedLine(), decidedLine()]);
    });
    it('RQDL8 the detail names the live head, never the planner head', () => {
      expect(h1.slice(0, 12)).not.toBe(h2.slice(0, 12));
      const tick = scenarioTicks('RQDL8').ticks[0];
      expect(lines(tick)).toEqual([decidedLine(1, h2)]);
      expect(lines(tick).join('\n')).not.toContain(h1.slice(0, 12));
    });
    it('RQDL9 decided evidence expires each tick when the live head changes', () => {
      expect(h1.slice(0, 12)).not.toBe(h3.slice(0, 12));
      const tick = scenarioTicks('RQDL9').ticks[1];
      expect(lines(tick)).toEqual([hold(1, `superseded (live head ${h3.slice(0, 12)}, row head ${h1.slice(0, 12)})`)]);
    });
    it('RQDL10 a non-decided key keeps its two independent hold lines in base order', () => {
      const tick = scenarioTicks('RQDL10').ticks[0];
      expect(lines(tick, 2)).toEqual([hold(2, 'planner-skip (waiting for a probe turn)'), hold(2, 'evidence-unreadable')]);
      expect(lines(tick)).toEqual([decidedLine()]);
    });
    it('RQDL11 decided replaces a coexisting blocked cause on an injected real queue', () => {
      const f = scenarioTicks('RQDL11');
      expect(f.real.entries()).toEqual([]);
      expect(f.queue.entries()).toMatchObject([{ blocked: 'planner-skip' }]);
      expect(lines(f.ticks[0])).toEqual([decidedLine()]);
    });
    it('RQDL12 a decided persisted key outside held prints nothing', () => {
      const f = scenarioTicks('RQDL12');
      expect(f.real.entries()).toEqual([]);
      expect(f.ticks[0].queueBytes).toBe('[]');
      expect(lines(f.ticks[0], 3)).toEqual([]);
      expect(f.ticks[0].logs).toContain(`${prefix}remove ${repo}#3: red-team result already on head ${head(3)}`);
      expect(lines(f.ticks[0])).toHaveLength(1);
    });
    it('RQDL13 recorded-only replay reproduces complete inputs, logs and file bytes', () => {
      const f = rqdlFixture();
      const recorded = recordReaders(f.readers);
      const before = f.tick(recorded.readers);
      const replay = replayReaders(recorded.record);
      const fresh = rqdlFixture('RQDL1', { startingBytes: f.initialBytes, readers: replay.readers });
      expect(fresh.tick()).toEqual(before);
      expect(replay.misses).toEqual([]);
      expect(replay.completeness).toBe('complete');
    });
    it('RQDL13 missing check evidence marks the tick incomplete with zero live fallback calls', () => {
      const f = rqdlFixture();
      const spies = Object.fromEntries(readerNames.map(name => [name, vi.fn(f.readers[name])]));
      const recorded = recordReaders(spies);
      f.tick(recorded.readers);
      expect(spies.readCheckFact).toHaveBeenCalledOnce();
      Object.values(spies).forEach(spy => spy.mockClear());
      const record = recorded.record.filter(call => call.name !== 'readCheckFact');
      const replay = replayReaders(record);
      rqdlFixture('RQDL1', { startingBytes: f.initialBytes, readers: replay.readers }).tick();
      expect(replay.misses).toEqual([['readCheckFact', [{ repo, pr: 1, headSha: head(1) }]]]);
      expect(replay.completeness).toBe('incomplete');
      Object.values(spies).forEach(spy => expect(spy).not.toHaveBeenCalled());
    });
    it('RQDL13 a recorded throw replays its name, message and code and retains the unreadable hold', () => {
      const f = rqdlFixture('RQDL4 live');
      const recorded = recordReaders(f.readers);
      const before = f.tick(recorded.readers);
      expect(recorded.record[0].error).toEqual({ name: 'FixtureReadError', message: 'fixture live unreadable', code: 'EACCES' });
      const replay = replayReaders(recorded.record);
      const fresh = rqdlFixture('RQDL4 live', { startingBytes: f.initialBytes, readers: replay.readers });
      expect(fresh.tick()).toEqual(before);
      expect(lines(before)).toEqual([hold(1, 'evidence-unreadable')]);
      expect(replay.misses).toEqual([]);
      let thrown;
      try { replayReaders(recorded.record).readers.readLivePr({ repo, pr: 1 }); } catch (error) { thrown = error; }
      expect(thrown).toMatchObject({ name: 'FixtureReadError', message: 'fixture live unreadable', code: 'EACCES' });
    });
  });
  describe('RTQDH failed heads awaiting a ruled rerun', () => {
    const policy = usePolicyFixture(new Date('2026-12-11T22:00:00Z'));
    const failedCheck = { ok: false, reason: 'red-team check run failed (failure)' };
    function rerunnable(overrides = {}) {
      operatorFixture.file = join(policy.root, 'operator-overrides.json');
      writeFileSync(operatorFixture.file, '{}');
      const comments = [result(1, head(1), true)];
      comments[0].createdAt = '2026-12-11T20:00:00Z';
      const finding = { category: 'edge-case', impactIfUnfixed: 'broken', file: 'src/example.mjs', line: 1,
        summary: 'Fix required.', confirmedByRecheck: true };
      const status = { repo, pr: 1, head: head(1), status: 'finished', result: 'ran',
        sealedBreaks: sealedBreakKeys([finding]) };
      const raw = { number: 1, state: 'OPEN', isDraft: false, headRefOid: head(1), labels: [], comments, reviews: [] };
      const env = { HOME: policy.root, WE_SHARED_RUNS_DIR: join(policy.root, 'runs') };
      const readStatus = vi.fn(() => status);
      const readers = { ...published, readStatus, readCheckFact: () => failedCheck,
        readLivePr: () => raw, ...overrides };
      const f = fixture({ ...readers, file: join(policy.root, 'queue.json'), env, reprobeDir: null });
      return { ...f, raw, status, finding, env, readStatus,
        tick: (run, extra = {}) => runWithRedTeamQueue({ queue: f.queue,
          ...inputs([1], { rawPrs: [raw] }), ...readers, env, log: f.log,
          readNetFiles: () => ({ ok: false, reason: 'fixture code diff' }), readSkipCardOnly: () => false,
          floor: { minConcurrent: 0, maxProbesPerTick: 6 }, run, ...extra }) };
    }
    const keep = options => refused(1, 'no review capacity left');
    const skip = options => ({ rows: options.plan.refusals.map(row => ({ prNumber: row.prNumber,
      action: 'skip', why: failedCheck.reason })) });
    const plannerPrs = run => run.mock.calls[0][0].plan.refusals.map(row => row.prNumber);

    it('RTQDH1 a failed head whose sealed status is a rerun candidate reaches the planner', () => {
      const f = rerunnable(), run = vi.fn(keep);
      expect(sealedRedTeamRerunCandidate(f.status, head(1))).toBe(true);
      expect(statusSecurityFinding(f.status)).toBe(false);
      f.tick(run);
      expect(plannerPrs(run)).toEqual([1]);
      expect(run.mock.calls[0][0].rawPrs).toEqual([f.raw]);
      expect(numbers(f.open().entries())).toEqual([1]);
      expect(f.logs.join('\n')).not.toContain(`hold ${repo}#1: not-queued`);
      expect(f.readStatus).toHaveBeenCalledOnce();
    });

    it('RTQDH2 planner skip becomes a planner-skip block and gets a worker-free probe', () => {
      const f = rerunnable(), run = vi.fn(skip);
      f.tick(run);
      expect(f.open().entries()).toMatchObject([{ pr: 1, blocked: 'planner-skip', blockedReason: failedCheck.reason }]);
      f.tick(run, { capacity: capacity(0) });
      expect(run.mock.calls[1][0].plan.refusals.map(row => row.prNumber)).toEqual([1]);
      expect(f.logs.filter(line => line.includes(`probe ${repo}#1:`))).toHaveLength(1);
      expect(f.queue.entries()[0].lastProbeTurn).toBe(2);
    });

    it('RTQDH3 ruled dispatch removes the entry', () => {
      const f = rerunnable(), run = vi.fn(started);
      const out = f.tick(run);
      expect(plannerPrs(run)).toEqual([1]);
      expect(out.dispatched).toMatchObject([{ prNumber: 1 }]);
      expect(f.open().entries()).toEqual([]);
      expect(f.logs.join('\n')).toContain(`remove ${repo}#1: dispatch started`);
    });

    it.each(['null status', 'spent retry', 'security finding', 'unsealed result', 'another head', 'malformed seal',
      'unreadable findings', 'oversized findings'])('RTQDH4 still decided: %s', mode => {
      const f = rerunnable();
      if (mode === 'spent retry') f.status.retryCount = 1;
      // Keep a valid non-security seal: the status-only security predicate must independently veto the rerun.
      if (mode === 'security finding') f.status.storedFindings = [{ category: 'security', confirmedByRecheck: false }];
      if (mode === 'unsealed result') delete f.status.sealedBreaks;
      if (mode === 'another head') f.status.head = head(2);
      if (mode === 'malformed seal') f.status.sealedBreaks = 'unreadable';
      if (mode === 'unreadable findings') f.status.storedFindings = 'unreadable';
      if (mode === 'oversized findings') f.status.storedFindings = Array(100001).fill({ category: 'edge-case' });
      if (mode === 'null status') f.readStatus.mockReturnValue(null);
      f.queue.sync(repo, candidates([1]));
      const run = vi.fn(keep);
      f.tick(run);
      expect(plannerPrs(run)).toEqual([]);
      expect(run.mock.calls[0][0].rawPrs).toEqual([]);
      expect(f.open().entries()).toEqual([]);
      expect(f.logs.join('\n')).toContain(`remove ${repo}#1: red-team result already on head`);
    });

    it('RTQDH5 unreadable status keeps the failed head available to recovery', () => {
      const f = rerunnable({ readStatus: () => { throw Error('fixture status unreadable'); } });
      const run = vi.fn(keep);
      f.tick(run);
      expect(plannerPrs(run)).toEqual([1]);
      expect(numbers(f.open().entries())).toEqual([1]);
    });

    it.each([true, false])('RTQDH6 success still decided with readable candidate=%s', candidate => {
      const f = rerunnable({ readCheckFact: () => ({ ok: true }) });
      if (!candidate) f.status.retryCount = 1;
      f.queue.sync(repo, candidates([1]));
      const run = vi.fn(keep);
      f.tick(run);
      expect(plannerPrs(run)).toEqual([]);
      expect(f.open().entries()).toEqual([]);
    });

    it.each(['pending label', 'status needs settlement', 'unreadable status', 'unfinished carry', 'unpublished check'])
      ('RTQDH6 success still needs its prerequisites: %s', mode => {
        const readers = { readCheckFact: () => ({ ok: true }) };
        if (mode === 'unfinished carry') readers.readCarry = () => ({ step: 'comment' });
        if (mode === 'unpublished check') readers.readCarriedCheck = () => true;
        const f = rerunnable(readers);
        if (mode === 'pending label') f.raw.labels = ['red-team:pending'];
        if (mode === 'unreadable status') f.readStatus.mockImplementation(() => { throw Error('fixture status unreadable'); });
        if (mode === 'status needs settlement') Object.assign(f.status, { result: 'skipped', skipCardOnly: true,
          loopPayload: { findings: { read: { diffText: 'card diff', netChangedFiles: ['backlog/1.md'], netBasis: { rev: head(1) } } } } });
        f.queue.sync(repo, candidates([1]));
        const run = vi.fn(keep);
        f.tick(run);
        expect(plannerPrs(run)).toEqual([1]);
        expect(numbers(f.open().entries())).toEqual([1]);
      });

    it.each([true, false])('RTQDH7 production reader folds in a surviving retry marker=%s', spent => {
      const f = rerunnable();
      const file = join(redTeamStatusDir(f.env), `${encodeURIComponent(repo)}-1-${head(1)}.json`);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify(f.status));
      expect(f.status).not.toHaveProperty('retryCount');
      if (spent) writeFileSync(`${file}.retry-1`, 'spent');
      const readStatus = key => readRedTeamStatus({ ...key, env: f.env });
      expect(readStatus({ repo, pr: 1, head: head(1) }).retryCount).toBe(spent ? 1 : undefined);
      f.queue.sync(repo, candidates([1]));
      const run = vi.fn(keep);
      f.tick(run, { readStatus });
      expect(plannerPrs(run)).toEqual(spent ? [] : [1]);
      expect(numbers(f.open().entries())).toEqual(spent ? [] : [1]);
    });

    it.each(['released ruling', 'no ruling', 'wrong head', 'wrong break key'])('RTQDH8 real planner: %s', mode => {
      const f = rerunnable();
      const id = redTeamResultId(redTeamForHead(f.raw.comments, 1, head(1)));
      if (mode === 'wrong break key') f.status.sealedBreaks = sealedBreakKeys([{ ...f.finding, line: 2 }]);
      const gate = (outcome, body, at, rev = head(1)) => ({ author: { login: OPERATOR_LOGINS[0], id: restAccount(OPERATOR_LOGINS[0]).id, type: 'User' },
        createdAt: at, body: `${redTeamGateMarker(1, rev, outcome, id)}\n${body}` });
      f.raw.comments.push(gate('round-cap', '- 1 confirmed break(s) NOT sent back: cap (#1).', '2026-12-11T20:01:00Z'));
      if (mode !== 'no ruling') f.raw.comments.push(gate('operator-card',
        '- 1 finding(s) carded by the operator to `we:backlog/1-fixture.md` (#1).',
        '2026-12-11T21:00:00Z', mode === 'wrong head' ? head(2) : head(1)));
      const dispatch = vi.fn(row => ({ prNumber: row.prNumber, mode: row.mode, jobPid: 42 }));
      const out = f.tick(options => {
        const rows = planRedTeamOnSkip({ ...options, refusals: options.plan.refusals,
          setting: { enabled: true, retryCooldownMin: 1 }, lastDispatch: new Map(), now: Date.now(),
          readStandingRuling: () => null, releaseSetting: CONFIRMED_BREAKS_DEFAULTS, operatorRulings: { anyState: false },
          readSeal: () => null, readReviewRuns: () => [], readEvidence: () => { throw Error('unexpected evidence read'); },
          headNeverReviewed: () => false, proveMove: () => ({ ok: false }) });
        return { rows, dispatched: rows.filter(row => row.action === 'dispatch').map(dispatch) };
      });
      if (mode === 'released ruling') {
        expect(out.rows).toMatchObject([{ prNumber: 1, head: head(1), action: 'dispatch', mode: 'fresh', ruledRerun: id }]);
        expect(dispatch).toHaveBeenCalledOnce();
        expect(f.open().entries()).toEqual([]);
      } else {
        expect(out.rows).toMatchObject([{ prNumber: 1, action: 'skip', why: failedCheck.reason }]);
        expect(dispatch).not.toHaveBeenCalled();
        expect(f.open().entries()).toMatchObject([{ pr: 1, blocked: 'planner-skip', blockedReason: failedCheck.reason }]);
      }
    });

    it('RTQDH9 zero capacity queues unblocked heads, then admits and bounds worker-free probe turns', () => {
      const f = rerunnable();
      const prs = Array.from({ length: 8 }, (_, index) => index + 1);
      const readLivePr = ({ pr }) => ({ ...f.raw, number: pr, headRefOid: head(pr), comments: [result(pr, head(pr), true)] });
      const readStatus = ({ pr }) => ({ ...f.status, pr, head: head(pr) });
      const reconcile = () => f.queue.reconcile({ readLivePr, readStatus, candidates: prs.map(pr => ({ repo, pr })) });
      reconcile();
      f.queue.sync(repo, candidates(prs));
      expect(numbers(f.queue.entries())).toEqual(prs);
      expect(f.queue.entries().every(entry => entry.blocked === undefined)).toBe(true);
      expect(f.queue.admit(repo, 0)).toEqual([]);
      expect(f.queue.holdCauses().has(`${repo}#1`)).toBe(false);
      expect(f.logs.join('\n')).toContain(`hold ${repo}#1: capacity 0`);
      expect(f.logs.join('\n')).not.toContain('not-queued');
      expect(numbers(f.queue.admit(repo, 8))).toEqual(prs);
      f.queue.settle(repo, { rows: prs.map(prNumber => ({ prNumber, action: 'skip', why: failedCheck.reason })) });
      expect(f.open().entries().every(entry => entry.blocked === 'planner-skip')).toBe(true);
      const turns = [];
      for (let tick = 0; tick < 3; tick++) {
        reconcile();
        const probes = f.queue.admit(repo, 0, { maxProbes: 6 });
        expect(probes).toHaveLength(6);
        turns.push(numbers(probes));
        f.queue.settle(repo, { rows: probes.map(entry => ({ prNumber: entry.pr, action: 'skip', why: failedCheck.reason })) });
      }
      expect(new Set(turns.flat())).toEqual(new Set(prs));
      expect(f.queue.entries().every(entry => entry.blocked === 'planner-skip')).toBe(true);
    });
  });
  it('forwards per-run recovery readers to reconcile so a fully settled head stays evicted', () => {
    const f = fixture({ readCheckFact: () => ({ ok: false, reason: 'unreadable' }) });
    f.queue.sync(repo, candidates([1]));
    const readCheckFact = vi.fn(() => ({ ok: true }));
    runWithRedTeamQueue({ queue: f.queue, ...inputs([1]), ...published, readCheckFact,
      readLivePr: () => ({ state: 'OPEN', headRefOid: head(1), labels: [], comments: [result(1, head(1))] }),
      run: options => {
        expect(options.plan.refusals).toEqual([]);
        return { rows: [] };
      } });
    expect(readCheckFact).toHaveBeenCalledOnce();
    expect(readCheckFact).toHaveBeenCalledWith({ repo, pr: 1, headSha: head(1) });
    expect(f.open().entries()).toEqual([]);
  });
  it.each([false, true])('evicts a decided head (blocked=%s) and prevents stale planner re-enqueue across restart', blocked => {
    const readLivePr = ({ pr }) => ({ state: 'OPEN', headRefOid: head(pr),
      labels: [], comments: pr === 1 ? [result(pr, head(pr), blocked)] : [] });
    const f = fixture({ readLivePr, ...published,
      readCheckFact: () => blocked ? { ok: false, reason: 'red-team check run failed (failure)' } : { ok: true } });
    f.queue.sync(repo, candidates([1, 2]));
    f.queue.reconcile();
    expect(numbers(f.open().entries())).toEqual([2]);
    expect(f.logs.join(' ')).toContain(`remove ${repo}#1: red-team result already on head ${head(1)}`);
    runWithRedTeamQueue({ queue: f.open(), ...inputs([1, 2]), readLivePr, run: options => {
      expect(options.plan.refusals.map(row => row.prNumber)).toEqual([2]);
      return refused(2, 'no review capacity left');
    } });
    expect(numbers(f.open().entries())).toEqual([2]);
  });
  it.each(['marker-only', 'malformed result', 'missing check', 'unpublished carry', 'unfinished carry',
    'unreadable check', 'unreadable carry', 'unreadable status', 'unreadable outbox', 'pending settlement',
    'missing check reader', 'policy-clear hold', 'card-only settlement'])('keeps %s available to recovery across restart', mode => {
    const comment = result(1, head(1));
    if (mode === 'marker-only') comment.body = `<!-- we:red-team-advisory pr=1 rev=${head(1)} -->`;
    if (mode === 'malformed result') comment.body += '\n1. [**confirmed**] malformed finding';
    if (mode === 'unpublished carry') comment.body =
      `<!-- review-verdict-carried from=${head(2)} to=${head(1)} patch-id=${head(3)} -->\n${comment.body}`;
    const unreadable = () => { throw Error('unreadable'); };
    const readers = { ...published };
    if (mode === 'missing check') readers.readCheckFact = () => ({ ok: false, reason: 'no red-team check run on head' });
    if (mode === 'unreadable check') readers.readCheckFact = () => ({ ok: false, reason: 'check runs unreadable' });
    if (mode === 'missing check reader') readers.readCheckFact = null;
    if (mode === 'policy-clear hold') readers.readCheckFact = () => ({ ok: false,
      reason: 'policy-clear success still under its own publication hold on head' });
    if (mode === 'card-only settlement') readers.readStatus = () => ({
      status: 'finished', head: head(1), skipCardOnly: true, result: { status: 'skipped', policy: 'card-only' },
      loopPayload: { findings: { read: { diffText: 'card diff', netChangedFiles: ['backlog/1.md'], netBasis: { rev: head(1) } } } },
    });
    if (mode === 'unpublished carry') readers.readCarriedCheck = () => true;
    if (mode === 'unfinished carry') readers.readCarry = () => ({ step: 'comment' });
    if (mode === 'unreadable carry') readers.readCarry = unreadable;
    if (mode === 'unreadable status') readers.readStatus = unreadable;
    if (mode === 'unreadable outbox') readers.readCarriedCheck = unreadable;
    const readLivePr = () => ({ state: 'OPEN', headRefOid: head(1),
      labels: mode === 'pending settlement' ? ['red-team:pending'] : [], comments: [comment] });
    const f = fixture({ ...readers, readLivePr });
    f.queue.sync(repo, candidates([1]));
    f.queue.reconcile();
    expect(numbers(f.open().entries())).toEqual([1]);
    runWithRedTeamQueue({ queue: f.open(), ...inputs([1]), run: options => {
      expect(options.plan.refusals.map(row => row.prNumber)).toEqual([1]);
      return refused(1, 'no review capacity left');
    } });
    expect(numbers(f.open().entries())).toEqual([1]);
  });
  it('re-keys a changed head with only an older verdict, preserving FIFO', () => {
    const f = fixture(); f.queue.sync(repo, candidates([1, 2]));
    f.queue.reconcile({ readLivePr: ({ pr }) => ({ state: 'OPEN', headRefOid: head(pr + 10),
      comments: [result(pr, head(pr), true)] }) });
    expect(f.open().entries().map(({ pr, head: rev }) => [pr, rev])).toEqual([[1, head(11)], [2, head(12)]]);
  });
  it('evicts when the new current head is decided even if the persisted entry names an older head', () => {
    const f = fixture(published); f.queue.sync(repo, candidates([1]));
    f.queue.reconcile({ readLivePr: () => ({ state: 'OPEN', labels: [], headRefOid: head(11), comments: [result(1, head(11))] }) });
    expect(f.open().entries()).toEqual([]);
  });
  it.each([null, undefined])('keeps and logs unreadable verdict evidence (%s) through sync', comments => {
    const f = fixture(); f.queue.sync(repo, candidates([1]));
    f.queue.reconcile({ readLivePr: () => ({ state: 'OPEN', headRefOid: head(1), comments }) });
    f.queue.sync(repo, []);
    expect(numbers(f.open().entries())).toEqual([1]);
    expect(f.logs.join(' ')).toContain('red-team verdict evidence unreadable');
    expect(f.queue.admit(repo, 1)).toEqual([]);
  });
  it.each(['no verdict', 'untrusted verdict', 'labels only'])('keeps an owed head with %s', mode => {
    const f = fixture(); f.queue.sync(repo, candidates([1]));
    f.queue.reconcile({ readLivePr: () => ({ state: 'OPEN', headRefOid: head(1),
      labels: mode === 'labels only' ? [{ name: 'red-team:clear' }] : [],
      comments: mode === 'untrusted verdict' ? [result(1, head(1), false, 'mallory')] : [] }) });
    expect(numbers(f.open().entries())).toEqual([1]);
    expect(numbers(f.queue.admit(repo, 1))).toEqual([1]);
  });
  it('does not dispatch a decided card-only head through the bypass', () => {
    const f = fixture({ ...published, readLivePr: () => ({ state: 'OPEN', labels: [], headRefOid: head(1), comments: [result(1, head(1))] }) });
    runWithRedTeamQueue({ queue: f.queue, ...inputs([1]), readNetFiles: () => ({ ok: true, files: ['backlog/1.md'] }),
      readSkipCardOnly: () => true, run: options => {
        expect(options.plan.refusals).toEqual([]);
        return { rows: [] };
      } });
    expect(f.open().entries()).toEqual([]);
  });
});


it('rolls back decided-head eviction and its sync filter when the runner throws', () => {
  const readCheckFact = vi.fn(() => ({ ok: true }));
  const f = fixture({ readStatus: () => null, readCarry: () => null,
    readCarriedCheck: () => false, readCheckFact });
  f.queue.sync(repo, candidates([1]));
  const before = f.open().entries();
  expect(() => runWithRedTeamQueue({ queue: f.queue, ...inputs([1]),
    readLivePr: () => ({ state: 'OPEN', labels: [], headRefOid: head(1), comments: [{
      author: { login: 'web-everything', ...gqlAccount('web-everything') },
      body: renderRedTeamComment({ pr: 1, rev: head(1), provider: 'codex', model: 'm', findings: [], foldedVerdict: 'accept' }),
    }] }),
    run: () => { throw new Error('runner failed'); },
  })).toThrow('runner failed');
  expect(readCheckFact).toHaveBeenCalledOnce();
  expect(f.open().entries()).toEqual(before);
  expect(f.queue.entries()).toEqual(before);
  f.queue.sync(repo, candidates([1]));
  expect(f.queue.entries()).toEqual(before);
  expect(f.logs.some(line => line.includes('red-team result already on head'))).toBe(false);
});


describe('red team keeps reserved review slots', () => {
  it.each([0, 1, 3, 4, 8, 12])('admits up to full raw budget.left=%i, including reserved seats', left => {
    expect(redTeamQueueAdmitCount({ lanes: 20, remainingStarts: 20, budget: { left, reserve: 4 } })).toBe(left);
  });
  it.each([-1, 0, 2, 4])('never exceeds total budget.left=%i despite larger lane and start allowances', left => {
    const starts = redTeamQueueAdmitCount({ lanes: 100, remainingStarts: 100, budget: { left, reserve: 8 } });
    expect(starts).toBe(Math.max(0, left));
  });
});


describe('REDTEAM-STUCK-PENDING', () => {
  it.each([
    ['capacity', undefined, true, false, 'capacity (admitted 1 of 1)'],
    ['planner-skip', 'planner-skip', true, false, 'planner-skip (waiting for a probe turn)'],
    ['review-unfinished', 'review-unfinished', false, false, 'review-unfinished (probes disabled)'],
    ['evidence-unreadable', 'planner-skip', true, true, 'evidence-unreadable'],
  ])('hold cause table: %s', (cause, blocked, readable, unreadable, text) => {
    const f = fixture(); f.queue.sync(repo, candidates([8001, 8002]));
    if (blocked) {
      f.queue.admit(repo, 2);
      f.queue.settle(repo, { rows: [{ prNumber: 8001, action: 'skip', why: 'no review capacity left' },
        { prNumber: 8002, action: 'skip', why: blocked }],
      notStarted: blocked === 'review-unfinished' ? [{ prNumber: 8002, reason: blocked }] : [] });
    }
    runWithRedTeamQueue({ queue: f.queue, ...inputs([8001, 8002]),
      capacity: readable ? capacity(1) : null, floor: { maxProbesPerTick: 0 },
      readLivePr: ({ pr }) => ({ state: 'OPEN', headRefOid: head(pr), comments: unreadable && pr === 8002 ? null : [] }),
      run: () => ({}), log: f.log });
    expect(f.logs).toContain(`${prefix}hold ${repo}#8002: ${text}; waiting for a later tick`);
    expect(f.queue.holdCauses().get(`${repo}#8002`)).toBe(cause === 'capacity' ? undefined : cause);
  });
});

describe('planner-skip re-request through the queue object', () => {
  const head = 'a'.repeat(40);
  const row = (extra = {}) => ({ key: 'o/r#9', repo: 'o/r', pr: 9, head, enqueuedAt: 1, attempts: 0, ...extra });
  const live = ({ pr }) => ({ state: 'OPEN', comments: [], headRefOid: head, number: pr });
  const withDir = run => {
    const dir = mkdtempSync(join(tmpdir(), 'rt-reprobe-'));
    try { run({ dir, file: join(dir, 'q.json'), env: { WE_RED_TEAM_QUEUE_FILE: join(dir, 'q.json') } }); }
    finally { rmSync(dir, { recursive: true, force: true }); }
  };

  it('a requested planner-skip head is unblocked and re-probed', () => withDir(({ file, env }) => {
    const text = JSON.stringify([row({ blocked: 'planner-skip', blockedReason: 'later verdict supersedes', lastProbeTurn: 5 }),
      row({ key: 'o/r#10', pr: 10, head, blocked: 'planner-skip', blockedReason: 'x', lastProbeTurn: 2 })]);
    writeFileSync(file, text);
    const queue = createRedTeamDispatchQueue({ file, readLivePr: live });
    expect(redTeamQueue.requestRedTeamReprobe({ repo: 'o/r', pr: 9, head, env })).toEqual({ requested: true });
    expect(readFileSync(file, 'utf8')).toBe(text); // the requester never writes the queue file
    queue.reconcile({ readLivePr: live });
    // the RUNNING queue object holds the request: front of the probe order, still bounded, not a runnable bypass
    expect(queue.entries().find(e => e.pr === 9)).toMatchObject({ blocked: 'planner-skip', lastProbeTurn: 0, reprobeReason: 'later verdict supersedes' });
    expect(queue.admit('o/r', 0, { maxProbes: 0 })).toEqual([]);
    expect(queue.admit('o/r', 0, { maxProbes: 1 }).map(e => e.pr)).toEqual([9]);
  }));

  it('a second request on the same head is deduped across gate sources, restarts and consumption', () => withDir(({ file, env }) => {
    writeFileSync(file, JSON.stringify([row({ blocked: 'planner-skip', blockedReason: 'r', lastProbeTurn: 1 })]));
    expect(redTeamQueue.requestRedTeamReprobe({ repo: 'o/r', pr: 9, head, env })).toEqual({ requested: true });
    expect(redTeamQueue.requestRedTeamReprobe({ repo: 'o/r', pr: 9, head, env })).toMatchObject({ requested: false, deduped: true });
    createRedTeamDispatchQueue({ file, readLivePr: live }).reconcile({ readLivePr: live }); // consumed
    expect(redTeamQueue.requestRedTeamReprobe({ repo: 'o/r', pr: 9, head, env })).toMatchObject({ requested: false, deduped: true });
    expect(redTeamQueue.requestRedTeamReprobe({ repo: 'o/r', pr: 9, head: 'c'.repeat(40), env })).toEqual({ requested: true });
  }));

  it('a request for a head whose block is not a reasoned planner-skip changes nothing', () => withDir(({ file, env }) => {
    writeFileSync(file, JSON.stringify([row({ blocked: 'review-unfinished', blockedReason: 'review of this head has not finished', lastProbeTurn: 3 })]));
    const queue = createRedTeamDispatchQueue({ file, readLivePr: live });
    redTeamQueue.requestRedTeamReprobe({ repo: 'o/r', pr: 9, head, env });
    queue.reconcile({ readLivePr: live });
    expect(queue.entries()[0]).toMatchObject({ blocked: 'review-unfinished', lastProbeTurn: 3 });
    expect(queue.entries()[0].reprobeReason).toBeUndefined();
  }));
});

describe('a skip cannot exist without a reason (complete mediation)', () => {
  it('the one writer throws without a closed-list code or without evidence', () => {
    const entry = {};
    for (const bad of [undefined, {}, { code: 'planner-skip' }, { code: 'planner-skip', evidence: '  ' }, { evidence: 'why' },
      { code: 'made-up', evidence: 'why' }]) expect(() => redTeamQueue.writeBlock(entry, bad)).toThrow(/reason code/);
    expect(entry.blocked).toBeUndefined();
    expect(redTeamQueue.writeBlock(entry, { code: 'planner-skip', evidence: 'superseded' })).toBe(true);
    expect(entry).toMatchObject({ blocked: 'planner-skip', blockedReason: 'superseded' });
  });

  it('a stored skip with no reason is treated as not skipped and logged redteam-skip-unreasoned', () => {
    const f = fixture();
    f.files.set(f.file, JSON.stringify(candidates([1, 2]).map(c => ({ key: `${repo}#${c.pr}`, repo, pr: c.pr, head: c.head,
      enqueuedAt: 1, attempts: 0, blocked: 'planner-skip', lastProbeTurn: 1 }))));
    const queue = f.open();
    expect(queue.entries().every(entry => entry.blocked === undefined)).toBe(true);
    expect(queue.admit(repo, 2, { maxProbes: 0 }).map(e => e.pr)).toEqual([1, 2]); // runnable, so the red team runs
    expect(f.logs.filter(line => line.includes('redteam-skip-unreasoned'))).toHaveLength(2);
  });
});
