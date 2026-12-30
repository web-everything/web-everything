// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as store from '../../operations/run-store.mjs';
import * as index from '../review-run-index.mjs';
import { readDrainRedTeamEvidence, readRecoveryWitness } from '../drain-red-team-evidence.mjs';

const roots = [];
afterEach(() => roots.splice(0).forEach(root => rmSync(root, { recursive: true, force: true })));
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'review-run-limits-'));
  roots.push(root);
  const runsDir = join(root, 'runs');
  mkdirSync(runsDir);
  return { root, runsDir, path: `${runsDir}-review-index.json`, repo: 'o/r', pr: 7, head: 'a'.repeat(40),
    env: { WE_SHARED_RUNS_DIR: runsDir, OPERATION_RUNS_DIR: runsDir }, readScorecards: () => [] };
}
function record(f, { id, pr = f.pr, verdict = 'accept', startedAt = 1000 }) {
  const run = store.newRunRecord({ id, op: 'review-pr', input: { repo: f.repo, pr } });
  run.findings = { read: { netBasis: { rev: f.head } } };
  run.verdict = { verdict };
  run.stepTimings = [{ step: 'read', stepIndex: 0, startedAt: new Date(startedAt).toISOString() }];
  return run;
}
const pathOf = (f, id) => join(f.runsDir, `${id}.json`);
/** A record on disk whose index append never happened. */
function place(f, run) {
  writeFileSync(`${pathOf(f, run.id)}.tmp`, JSON.stringify(run));
  renameSync(`${pathOf(f, run.id)}.tmp`, pathOf(f, run.id));
  return run;
}
function marker(f, name) {
  mkdirSync(`${f.path}.poison`, { recursive: true });
  writeFileSync(join(`${f.path}.poison`, name), '');
}
const BUDGET = 5;
const scanSettings = maxParses => ({ file: { runs: { scan: { maxParses } } }, platform: {}, env: {} });
const read = (f, id, dir = f.runsDir) => store.readRun(id, dir);
const readers = {
  drain: (f, extra = {}) => {
    const result = readDrainRedTeamEvidence({ ...f, scanSettings: scanSettings(BUDGET), ...extra });
    return { ok: result.ok !== false, verdict: result.loopPayload?.verdict?.verdict, result };
  },
  recovery: (f, extra = {}) => {
    const result = readRecoveryWitness({ ...f, scanSettings: scanSettings(BUDGET), ...extra });
    return { ok: result.ok !== false, verdict: result.newest?.verdict?.verdict, result };
  },
};
/** 20 records of other PRs, this PR's accept: four times the scan budget. */
function crowded(verifyCount) {
  const f = fixture();
  const others = Array.from({ length: 20 }, (_, i) => place(f, record(f, { id: `review-pr-other-${i + 10}`, pr: 100 + i })));
  place(f, record(f, { id: 'review-pr-own' }));
  const done = index.backfillAllReviewRuns({ runsDir: f.runsDir, maxParsesPerCall: verifyCount });
  expect(done.complete).toBe(verifyCount >= 21);
  return { f, others };
}

describe.each(Object.keys(readers))('the %s reader over the scan budget', reader => {
  describe.each([['finished', 50], ['half-finished', 19]])('with a %s build-up', (_name, verifyCount) => {
    it('accepts while nothing changed (the control for the cases below)', () => {
      const { f } = crowded(verifyCount);
      expect(readers[reader](f)).toMatchObject({ ok: true, verdict: 'accept' });
    });
    it('never accepts after a new rejection of this PR under an open marker', () => {
      const { f } = crowded(verifyCount);
      place(f, record(f, { id: 'review-pr-new', verdict: 'reject', startedAt: 2000 }));
      marker(f, 'lost-append');
      expect(readers[reader](f).verdict).not.toBe('accept');
    });
    it('reads again a record listed for another PR that was rewritten as this PR’s rejection', () => {
      const { f, others } = crowded(verifyCount);
      place(f, record(f, { id: others[0].id, verdict: 'reject', startedAt: 2000 }));
      marker(f, 'lost-append');
      expect(readers[reader](f).verdict).not.toBe('accept');
    });
  });

  it('forgets a left-out record that goes away before the retry', () => {
    const { f, others } = crowded(50);
    let gone = false;
    const answer = readers[reader](f, { read: (id, dir) => {
      const run = read(f, id, dir);
      if (!gone) { gone = true; unlinkSync(pathOf(f, others[3].id)); }
      return run;
    } });
    expect(gone).toBe(true);
    expect(answer).toMatchObject({ ok: true, verdict: 'accept' });
  });

  it('reads every changed left-out record before settling, including a later rejection with its old mtime', () => {
    const f = fixture(), old = new Date(100_000), ownStart = 300_000;
    const others = Array.from({ length: 20 }, (_, i) => place(f, record(f, { id: `review-pr-other-${i + 10}`, pr: 100 + i })));
    for (const other of others) utimesSync(pathOf(f, other.id), old, old);
    const own = place(f, record(f, { id: 'review-pr-own', startedAt: ownStart }));
    utimesSync(pathOf(f, own.id), new Date(400_000), new Date(400_000));
    expect(index.backfillAllReviewRuns({ runsDir: f.runsDir }).complete).toBe(true);
    const readIds = [];
    const answer = readers[reader](f, { read: (id, dir) => {
      const run = read(f, id, dir);
      readIds.push(id);
      if (readIds.length === 1) {
        // The first changed record remains harmless and sorts ahead of the cached accept.
        place(f, record(f, { id: others[0].id, pr: 100, startedAt: ownStart + 60_000 }));
        utimesSync(pathOf(f, others[0].id), new Date(500_000), new Date(500_000));
        place(f, record(f, { id: others[1].id, verdict: 'reject', startedAt: ownStart + 60_000 }));
        utimesSync(pathOf(f, others[1].id), old, old);
      }
      return run;
    } });
    expect(readIds).toEqual([own.id, others[0].id, others[1].id]);
    expect(answer).toMatchObject({ ok: true, verdict: 'reject' });
  });

  it.each([1, 2])('a carried head requires every changed left-out record within the shared budget of %i', budget => {
    const f = fixture(), old = new Date(100_000), sourceHead = f.head;
    const others = Array.from({ length: 20 }, (_, i) => place(f, record(f, { id: `review-pr-other-${i + 10}`, pr: 100 + i })));
    for (const other of others) utimesSync(pathOf(f, other.id), old, old);
    const own = place(f, record(f, { id: 'review-pr-own', startedAt: 300_000 }));
    utimesSync(pathOf(f, own.id), new Date(400_000), new Date(400_000));
    expect(index.backfillAllReviewRuns({ runsDir: f.runsDir }).complete).toBe(true);
    f.head = 'b'.repeat(40);
    const statusDir = join(f.root, 'red-team-status');
    mkdirSync(statusDir);
    writeFileSync(join(statusDir, `${encodeURIComponent(f.repo)}-${f.pr}-${f.head}.json`), JSON.stringify({
      repo: f.repo, pr: f.pr, head: f.head, status: 'finished', result: 'skipped', skipCardOnly: true,
      loopPayload: { carriedFrom: sourceHead },
    }));
    // Control: a settled source panel can answer the carry without reading unchanged other-PR records.
    const settings = scanSettings(budget);
    expect(readers[reader](f, { scanSettings: settings }).ok).toBe(true);
    const readIds = [];
    const answer = readers[reader](f, { scanSettings: settings, warn: () => {}, read: (id, dir) => {
      const run = read(f, id, dir);
      readIds.push(id);
      if (readIds.length === 1) {
        place(f, record(f, { id: others[0].id, verdict: 'reject', startedAt: 360_000 }));
        utimesSync(pathOf(f, others[0].id), old, old);
      }
      return run;
    } });
    if (budget === 1) {
      expect(readIds).toEqual([own.id]);
      expect(answer.result).toMatchObject({ ok: false, reason: 'scan-capped' });
    } else {
      expect(readIds).toEqual([own.id, others[0].id]);
      expect(answer).toMatchObject({ ok: true, verdict: 'reject' });
    }
  });

  // Of two changed records either may be the one that rejects: the retry reads both, in whatever order they come.
  it.each([
    ['reads a left-out record', BUDGET, [0], 0, { ok: true, verdict: 'reject' }],
    ['holds for want of budget on a left-out record', 1, [0], 0, { ok: false }],
    ['reads both left-out records, the first a rejection,', BUDGET, [0, 1], 0, { ok: true, verdict: 'reject' }],
    ['reads both left-out records, the second a rejection,', BUDGET, [0, 1], 1, { ok: true, verdict: 'reject' }],
  ])(
    '%s rewritten during the scan with the old time put back', (_name, budget, changed, rejecting, expected) => {
      const f = fixture(), old = new Date(100_000);
      const others = Array.from({ length: 20 }, (_, i) => place(f, record(f, { id: `review-pr-other-${i + 10}`, pr: 100 + i })));
      for (const other of others) utimesSync(pathOf(f, other.id), old, old);
      place(f, record(f, { id: 'review-pr-own', startedAt: Date.now() }));
      expect(index.backfillAllReviewRuns({ runsDir: f.runsDir }).complete).toBe(true);
      let rewritten = false;
      const readIds = new Set();
      const answer = readers[reader](f, { scanSettings: scanSettings(budget), read: (id, dir) => {
        readIds.add(id);
        const run = read(f, id, dir);
        if (!rewritten) {
          rewritten = true;
          for (const i of changed) {
            const now = i === rejecting ? { verdict: 'reject' } : { pr: 100 + i };
            place(f, record(f, { id: others[i].id, startedAt: Date.now() + 60_000, ...now }));
            utimesSync(pathOf(f, others[i].id), old, old);
          }
        }
        return run;
      } });
      expect(rewritten).toBe(true);
      expect(answer).toMatchObject(expected);
      if (expected.ok) {
        for (const i of changed) expect(readIds.has(others[i].id)).toBe(true);
      }
    });
});

/** Run one reader in a child, so that a read that waits on a pipe fails the test instead of hanging it. */
function inChild(f, call) {
  const source = `import * as index from ${JSON.stringify(new URL('../review-run-index.mjs', import.meta.url).href)};\n`
    + `const [runsDir] = process.argv.slice(1);\nprocess.stdout.write(JSON.stringify(${call}));`;
  return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', source, f.runsDir],
    { encoding: 'utf8', timeout: 15_000, killSignal: 'SIGKILL' }));
}

describe('index files that are not regular files', () => {
  it('does not wait on a pipe in place of the index', () => {
    const f = fixture();
    execFileSync('mkfifo', [f.path]);
    expect(inChild(f, "index.readCompleteReviewRunsForPr(runsDir, 'o/r', 7)")).toBeNull();
  }, 30_000);

  it('does not wait on a pipe in place of a side file', () => {
    const f = fixture();
    writeFileSync(f.path, JSON.stringify({ version: 2, entries: {}, fullReviewRuns: { entries: {}, evicted: [],
      backfill: { version: 3, validationVersion: 1, verified: { digest: 'x' }, verifiedDigest: 'x' } } }));
    execFileSync('mkfifo', [`${f.path}.verified`]);
    expect(inChild(f, "[...index.readVerifiedOtherPrRecords(runsDir, 'o/r', 7, ['review-pr-a'])]")).toEqual([]);
  }, 30_000);
});

it('sees a new marker when more than 1,000 exist already', () => {
  const f = fixture();
  place(f, record(f, { id: 'review-pr-own' }));
  for (let i = 0; i <= 1000; i++) marker(f, `old-${i}`);
  expect(index.backfillAllReviewRuns({ runsDir: f.runsDir }).complete).toBe(true);
  expect(JSON.parse(readFileSync(f.path, 'utf8')).fullReviewRuns.completeness.poisons).toHaveProperty('digest');
  expect(index.readCompleteReviewRunsForPr(f.runsDir, f.repo, f.pr)).toEqual(['review-pr-own']);
  marker(f, 'new');
  expect(index.readCompleteReviewRunsForPr(f.runsDir, f.repo, f.pr)).toBeNull();
}, 60_000);

it('holds on 5,001 unverified records at a scan budget of 5,000', () => {
  const f = fixture();
  place(f, record(f, { id: 'review-pr-own' }));
  for (let i = 0; i < 5000; i++) {
    writeFileSync(pathOf(f, `review-pr-other-${i}`), JSON.stringify(record(f, { id: `review-pr-other-${i}`, pr: 100 })));
  }
  let reads = 0;
  const result = readDrainRedTeamEvidence({ ...f, scanSettings: scanSettings(5000),
    read: (id, dir) => { reads++; return read(f, id, dir); }, warn: () => {} });
  expect(result).toMatchObject({ ok: false, reason: 'scan-capped' });
  expect(reads).toBe(5000);
}, 120_000);
