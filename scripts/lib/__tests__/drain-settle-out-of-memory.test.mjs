// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newRunRecord } from '../../operations/run-record.mjs';
import { listRunIds, readRun } from '../../operations/run-store.mjs';
import { readDrainRedTeamEvidence, readRecoveryWitness } from '../drain-red-team-evidence.mjs';

// Recovery's carry fallback constructs a drain read with its default host identity.
vi.mock('node:os', async original => ({ ...await original(), hostname: () => 'fixture-host' }));
vi.mock('../pid-alive.mjs', async original => ({ ...await original(),
  pidNamespace: () => 'fixture-namespace',
  pidStartTime: () => { throw Error('unexpected process probe'); },
}));

const roots = [];
afterEach(() => roots.splice(0).forEach(root => rmSync(root, { recursive: true, force: true })));
const NOW = Date.UTC(2026, 10, 19);
const SCAN_SETTINGS = { file: { runs: { scan: { maxParses: 5000 } } }, platform: {}, env: {} };
const READERS = [['recovery witness', readRecoveryWitness], ['drain evidence', readDrainRedTeamEvidence]];
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'drain-oom-'));
  roots.push(root);
  const runsDir = join(root, 'runs');
  mkdirSync(runsDir);
  return { root, runsDir, repo: 'o/r', pr: 7, head: 'a'.repeat(40), serial: 0,
    env: { WE_SHARED_RUNS_DIR: runsDir, OPERATION_RUNS_DIR: runsDir } };
}
function record(f, { pr = f.pr, repo = f.repo,
  id = `review-pr-pr${pr}-00000000-0000-0000-0000-${String(++f.serial).padStart(12, '0')}`,
  head = f.head, verdict = 'accept', startedAt = 1000 } = {}) {
  const run = newRunRecord({ id, op: 'review-pr', input: { repo, pr } });
  run.findings = { read: { netBasis: { rev: head } } };
  run.verdict = { verdict };
  run.stepTimings = [{ step: 'read', stepIndex: 0, startedAt: new Date(startedAt).toISOString() }];
  return run;
}
const pathOf = (f, id) => join(f.runsDir, `${id}.json`);
function write(f, run) {
  writeFileSync(pathOf(f, run.id), JSON.stringify(run));
  utimesSync(pathOf(f, run.id), NOW / 1000, NOW / 1000);
  return run;
}
const persist = (f, input) => write(f, record(f, input));
const options = (f, extra = {}) => ({ repo: f.repo, pr: f.pr, head: f.head, env: f.env,
  runsDir: f.runsDir, now: NOW, readScorecards: () => [], scanSettings: SCAN_SETTINGS,
  host: 'fixture-host', namespace: 'fixture-namespace',
  isAlive: () => { throw Error('unexpected pid probe'); },
  readPidStart: () => { throw Error('unexpected process probe'); }, warn: () => {}, ...extra });

it('reads a store of other PRs far larger than the heap', () => {
  const f = fixture();
  // 300 MiB of unrelated evidence must fit in a child with a 160 MiB heap.
  for (let i = 0; i < 300; i++) {
    const run = record(f, i % 2 ? { pr: 100 + i } : { repo: 'another/repo' });
    run.findings.read.diff = 'x'.repeat(1024 * 1024);
    write(f, run);
  }
  persist(f, { head: 'b'.repeat(40) }); // No exact-head run: force a complete names scan.
  const moduleUrl = new URL('../drain-red-team-evidence.mjs', import.meta.url).href;
  const script = join(f.root, 'child.mjs');
  writeFileSync(script, `import fs from 'node:fs';
import os from 'node:os';
import { syncBuiltinESMExports } from 'node:module';
fs.readlinkSync = path => {
  if (path === '/proc/self/ns/pid') return 'fixture-namespace';
  throw Error('unexpected readlink: ' + path);
};
os.hostname = () => 'fixture-host';
syncBuiltinESMExports();
const { readRecoveryWitness } = await import(${JSON.stringify(moduleUrl)});
const witness = readRecoveryWitness({ ...${JSON.stringify({ repo: f.repo, pr: f.pr, head: f.head,
    env: f.env, runsDir: f.runsDir, now: NOW, scanSettings: SCAN_SETTINGS })}, readScorecards: () => [] });
process.stdout.write(JSON.stringify({ ok: witness.ok ?? true, seats: witness.seats?.length,
  newest: witness.newest, digest: typeof witness.evidenceSha256 }));
`);
  const child = spawnSync(process.execPath, ['--max-old-space-size=160', script], {
    cwd: f.root, env: { ...f.env, HOME: f.root, TMPDIR: f.root, PATH: '' },
    encoding: 'utf8', timeout: 120_000, maxBuffer: 1024 * 1024,
  });
  expect(child.error).toBeUndefined();
  expect(child.stderr).not.toContain('heap out of memory');
  expect(child.status).toBe(0);
  expect(JSON.parse(child.stdout)).toEqual({ ok: true, seats: 0, newest: null, digest: 'string' });
}, 180_000);

it.each(READERS)('%s refuses when one record of another PR cannot be read, despite an accept', (_name, reader) => {
  const f = fixture();
  persist(f);
  const other = persist(f, { pr: 8 });
  const result = reader(options(f, { read: (id, dir) => {
    if (id === other.id) throw Error('simulated short read');
    return readRun(id, dir);
  } }));
  expect(result).toMatchObject({ ok: false });
  expect(result.loopPayload ?? result.newest ?? null).toBeNull();
});

it.each(READERS)('%s refuses a truncated record and an unreadable identity of another PR', (_name, reader) => {
  for (const damage of [run => JSON.stringify(run).slice(0, 60), run => JSON.stringify({ ...run, input: {} }),
    run => JSON.stringify({ ...run, verdict: {} })]) {
    const f = fixture();
    persist(f);
    const other = persist(f, { pr: 8 });
    writeFileSync(pathOf(f, other.id), damage(other));
    const result = reader(options(f));
    expect(result).toMatchObject({ ok: false });
    expect(result.loopPayload ?? result.newest ?? null).toBeNull();
  }
});

it('a dropped record that changes into this PR rejection during the scan is read again', () => {
  const f = fixture();
  const own = persist(f, { id: 'review-pr-a' });
  const other = persist(f, { pr: 8, id: 'review-pr-b' });
  let changed = false;
  const reads = [];
  const result = readDrainRedTeamEvidence(options(f, { read: (id, dir) => {
    reads.push(id);
    const run = readRun(id, dir);
    if (id === other.id && !changed) {
      changed = true;
      write(f, record(f, { id: other.id, verdict: 'reject', startedAt: 9000 }));
      persist(f, { pr: 9, id: 'review-pr-c' });
    }
    return run;
  } }));
  expect(result.ok).not.toBe(false);
  expect(result.loopPayload?.verdict?.verdict).toBe('reject');
  expect(reads.filter(id => id === other.id)).toHaveLength(2);
  expect(reads.filter(id => id === own.id)).toHaveLength(1);
});

it('a retried scan rereads no unchanged record and still returns this PR payload', () => {
  const f = fixture();
  const own = persist(f, { id: 'review-pr-a' });
  persist(f, { pr: 8, id: 'review-pr-b' });
  let added = false;
  const reads = [];
  const result = readDrainRedTeamEvidence(options(f, { read: (id, dir) => {
    reads.push(id);
    const run = readRun(id, dir);
    if (!added) { added = true; persist(f, { pr: 9, id: 'review-pr-c' }); }
    return run;
  } }));
  expect(result.ok).not.toBe(false);
  expect(result.loopPayload).toEqual(own);
  expect(reads.slice().sort()).toEqual(['review-pr-a', 'review-pr-b', 'review-pr-c']);
});

it('a retried names scan accepts a trimmed record of another PR without a hold', () => {
  const f = fixture();
  const own = persist(f);
  const other = persist(f, { pr: 8 });
  let added = false;
  const reads = [];
  const result = readRecoveryWitness(options(f, { read: (id, dir) => {
    reads.push(id);
    const run = readRun(id, dir);
    if (id === other.id && !added) { added = true; persist(f, { pr: 9 }); }
    return run;
  } }));
  expect(added).toBe(true);
  expect(result.ok).not.toBe(false);
  expect(result.newest).toEqual(own);
  expect(reads.filter(id => id === other.id)).toHaveLength(1);
  expect(new Set(reads).size).toBe(3);
});

it('a cached record that was never validated is still validated', () => {
  const f = fixture();
  const own = persist(f);
  const other = persist(f, { pr: 8 });
  write(f, { ...other, verdict: {} });
  const metadata = statSync(pathOf(f, own.id));
  // A legacy index caches the unindexed record before recordKey rejects its evidence.
  writeFileSync(join(f.root, 'runs-review-index.json'), JSON.stringify({ version: 2,
    entries: { 'o/r#7': [{ id: own.id, mtimeMs: metadata.mtimeMs }] },
    completeness: { keys: ['o/r#7'], completeThroughMtimeMs: NOW, poisons: [], files: [{
      id: own.id, mtimeMs: metadata.mtimeMs,
      identity: [metadata.dev, metadata.ino, metadata.size, metadata.ctimeMs, metadata.birthtimeMs],
    }] },
  }));
  const reads = [];
  const result = readDrainRedTeamEvidence(options(f, {
    list: dir => listRunIds(dir), // Exercise the index/fallback seam rather than the names path.
    read: (id, dir) => { reads.push(id); return readRun(id, dir); },
  }));
  expect(result).toMatchObject({ ok: false, reason: 'scan-capped' });
  expect(reads.filter(id => id === other.id)).toHaveLength(1);
});

it('a trimmed record that changes into bad evidence is validated again', () => {
  const f = fixture();
  persist(f);
  const other = persist(f, { pr: 8 });
  let changed = false;
  const reads = [];
  const result = readDrainRedTeamEvidence(options(f, { read: (id, dir) => {
    reads.push(id);
    const run = readRun(id, dir);
    if (id === other.id && !changed) {
      changed = true;
      write(f, { ...other, verdict: {} });
      persist(f, { pr: 9 });
    }
    return run;
  } }));
  expect(result).toMatchObject({ ok: false, reason: 'scan-capped' });
  expect(reads.filter(id => id === other.id)).toHaveLength(2);
});
