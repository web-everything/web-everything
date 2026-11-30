// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readStatusSnapshot, deadRunOwed, planDeadRedTeamRun, settleDeadRedTeamRun } from '../red-team-dead-run-settle.mjs';
import { readRecoveryWitness, recordRedTeamStatus } from '../drain-red-team-evidence.mjs';
import { deadRunFixture } from '../../conveyor/soak/breaks/red-team-dead-speculative-run-never-settled.mjs';
vi.mock('node:os', async original => ({ ...await original(), hostname: () => 'fixture-host' }));
vi.mock('../pid-alive.mjs', async original => ({ ...await original(), pidNamespace: () => 'fixture-ns', pidStartTime: () => 'fixture-start' }));
beforeEach(() => { vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-30T17:00:00Z')); });
const roots = [];
afterEach(() => { vi.restoreAllMocks(); syncBuiltinESMExports(); for (const f of roots.splice(0)) f.cleanup(); });
async function fixture() { const f = await deadRunFixture(); roots.push(f); return f; }
const now = Date.parse('2026-11-30T17:00:00Z'), head = 'a'.repeat(40);
const run = { op: 'review-pr', id: 'review-pr-fixture', input: { repo: 'fixture/project', pr: 7629 }, verdict: { verdict: 'changes' },
  findings: { read: { netBasis: { rev: head } }, confirm: 'changes' }, pending: { kind: 'effect' }, effects: [],
  stepTimings: [{ step: 'read', startedAt: '2026-11-30T15:00:00Z' }] };
const snapshot = { parsed: { repo: 'fixture/project', pr: 7629, head, status: 'running', loopPayload: run }, statusAt: now - 90 * 60_000 };
const base = () => ({ snapshot, ownerAlive: false, liveJobs: [], psText: '123 00:00 ps -axo pid,etime,command', labels: [], owed: { owed: false }, nowMs: now });
it.each([
  ['snapshot missing', { snapshot: undefined }], ['snapshot unreadable', { snapshot: { unreadable: 'missing' } }],
  ['statusAt not finite', { snapshot: { ...snapshot, statusAt: NaN } }], ['statusAt in future', { snapshot: { ...snapshot, statusAt: now + 1 } }],
  ['now not finite', { nowMs: NaN }], ['grace not positive', { graceMs: 0 }], ['grace fractional', { graceMs: 0.5 }],
  ['stale not positive', { staleRunMs: 0 }], ['stale fractional', { staleRunMs: 0.5 }],
  ['owner invalid', { ownerAlive: 'false' }], ['jobs missing', { liveJobs: null }],
  ['owed missing waits', { owed: undefined }], ['owed {} waits', { owed: {} }], ["owed 'false' string waits", { owed: { owed: 'false' } }],
  ['ps unreadable', { psText: undefined }], ['ps oversized', { psText: 'x'.repeat(4 * 1024 * 1024 + 1) }],
])('%s', (_name, patch) => {
  expect(planDeadRedTeamRun({ ...base(), ...patch })).toMatchObject({ kind: 'wait', reason: expect.stringMatching(/unreadable|inspect/) });
});
it.each([
  ['terminal', { snapshot: { ...snapshot, parsed: { ...snapshot.parsed, status: 'finished' } } }, 'none'],
  ['live job', { liveJobs: [{ repo: 'fixture/project', pr: 7629, kind: 'review-job' }] }, 'wait'],
  ['live owner', { ownerAlive: true }, 'wait'], ['grace', { snapshot: { ...snapshot, statusAt: now - 899999 } }, 'wait'],
  ['unknown not stale', { ownerAlive: null }, 'wait'],
  ['unknown stale', { ownerAlive: null, snapshot: { ...snapshot, statusAt: now - 7200000 } }, 'red-team-dead-run-unknown'],
  ['owed', { owed: { owed: true } }, 'red-team-dead-run-owed'],
  ['proof unknown', { owed: { owed: null } }, 'red-team-dead-run-unknown'], ['dead non owed', {}, 'settle'],
])('planner row: %s', (_name, patch, kind) => expect(planDeadRedTeamRun({ ...base(), ...patch }).kind).toBe(kind));
it.each(['review-job', 'review-extra-seats', 'review-loop-cli', 'fix-run', 'ci-heal', 'deliver-item-run', 'red-team-gate-apply'])(
  '%s for this PR holds even with another repo', script => {
    expect(planDeadRedTeamRun({ ...base(), psText: `123 01:00 node ${script}.mjs --repo=other/repo --pr 7629` }).kind).toBe('wait');
  });
it.each(['', '--pr=oops', '--pr=1 --pr=2', '--pr', '--pr=0'])('ambiguous process identity holds: %s', flags => {
  expect(planDeadRedTeamRun({ ...base(), psText: `123 01:00 node review-job.mjs ${flags}` }).kind).toBe('wait');
});
it('a clearly identified job for another PR permits settle', () => {
  expect(planDeadRedTeamRun({ ...base(), psText: '123 01:00 node fix-run.mjs --pr=7' }).kind).toBe('settle');
});
const unfinished = () => ({ ok: false, reason: 'review-unfinished', settleBounds: {
  unfinishedUndecided: false, unfinishedHit: { id: run.id, run } } });
it.each([
  ['finished changes', { newest: run }, [], false], ['accepted label', {}, ['review:accepted'], true],
  ['pending label', { newest: run }, ['review:pending'], null], ['missing run', {}, [], null],
  ['read failed', { ok: false, reason: 'unreadable' }, [], null], ['capped', { ok: false, reason: 'run-scan-capped' }, [], null],
  ['decided unfinished with full scan', unfinished(), [], false],
  ['different head', { newest: { ...run, findings: { read: { netBasis: { rev: 'b'.repeat(40) } } } } }, [], null],
  ['witness accept', { newest: { ...run, verdict: { verdict: 'accept' } } }, [], true],
])('owed proof: %s', (_name, witness, labels, owed) => {
  expect(deadRunOwed({ snapshot, witness, head, labels, runs: [run] }).owed).toBe(owed);
});
it('unfinished proof requires a complete direct run scan', () => {
  expect(deadRunOwed({ snapshot, witness: unfinished(), head, labels: [] }).owed).toBeNull();
});
it.each([
  ['newer headless', { ...run, id: 'review-pr-newer', verdict: null, findings: {}, stepTimings: [{ step: 'read', startedAt: '2026-11-30T16:00:00Z' }] }],
  ['other unfinished', { ...run, id: 'review-pr-other' }],
  ['unknown start', { ...run, id: 'review-pr-other', pending: null, stepTimings: [] }],
])('direct run scan refuses %s', (_name, other) => {
  expect(deadRunOwed({ snapshot, witness: unfinished(), head, labels: [], runs: [run, other] }).owed).toBeNull();
});
it('readStatusSnapshot binds bytes, digest and same-descriptor mtime', async () => {
  const f = await fixture(), s = readStatusSnapshot(f.key), bytes = fs.readFileSync(f.path);
  expect(s.bytes).toEqual(bytes); expect(s.sha256).toBe(createHash('sha256').update(bytes).digest('hex'));
  expect(s.statusAt).toBe(fs.statSync(f.path).mtimeMs); expect(s.parsed).toEqual(f.status);
});
it('snapshot missing is no status', async () => {
  const f = await fixture(); fs.unlinkSync(f.path);
  expect(readStatusSnapshot(f.key)).toBeNull();
});
it('snapshot open permission failure remains unreadable', async () => {
  const f = await fixture();
  vi.spyOn(fs, 'openSync').mockImplementation(() => { throw Object.assign(Error('permission denied'), { code: 'EACCES' }); });
  syncBuiltinESMExports();
  expect(readStatusSnapshot(f.key)).toEqual({ unreadable: expect.stringContaining('permission denied') });
});
it.each(['ENOENT', 'EIO'])('snapshot descriptor read error %s remains unreadable', async code => {
  const f = await fixture();
  vi.spyOn(fs, 'readSync').mockImplementation(() => { throw Object.assign(Error('descriptor read failed'), { code }); });
  const close = vi.spyOn(fs, 'closeSync');
  syncBuiltinESMExports();
  expect(readStatusSnapshot(f.key)).toEqual({ unreadable: expect.stringContaining('descriptor read failed') });
  expect(close).toHaveBeenCalledTimes(1);
});
async function snapshotGrowth(readSnapshot) {
  const f = await fixture(), maxBytes = 4 * 1024 * 1024;
  const initialSize = fs.statSync(f.path).size;
  const stat = fs.fstatSync, read = fs.readSync;
  const ranges = [];
  let grew = false, consumed = 0;
  vi.spyOn(fs, 'fstatSync').mockImplementation(fd => {
    const before = stat(fd);
    if (!grew) { grew = true; fs.appendFileSync(f.path, 'x'.repeat(maxBytes + 1)); }
    return before;
  });
  const reads = vi.spyOn(fs, 'readSync').mockImplementation((fd, buffer, offset, length, position) => {
    ranges.push({ position, length });
    const n = read(fd, buffer, offset, consumed === 0 ? Math.min(7, length) : length, position);
    consumed += n;
    return n;
  });
  const unbounded = vi.spyOn(fs, 'readFileSync');
  syncBuiltinESMExports();
  expect(readSnapshot(f.key)).toEqual({ unreadable: expect.any(String) });
  expect(unbounded).not.toHaveBeenCalled();
  expect(reads).toHaveBeenCalled();
  expect(ranges.every(({ position, length }) => position + length <= maxBytes + 1)).toBe(true);
  expect(ranges.every(({ position, length }) => position + length <= initialSize + 1)).toBe(true);
  expect(consumed).toBeGreaterThan(initialSize);
  expect(consumed).toBeLessThanOrEqual(maxBytes + 1);
  expect(consumed).toBeLessThanOrEqual(initialSize + 1);
}
it('snapshot growth never reads beyond admitted size plus one or MAX_BYTES plus one', async () => {
  await snapshotGrowth(readStatusSnapshot);
});
it('mutation proof: allocating MAX_BYTES plus one violates the admitted-size growth bound', async () => {
  const sourceUrl = pathToFileURL(join(fileURLToPath(new URL('..', import.meta.url)), 'red-team-dead-run-settle.mjs'));
  const source = fs.readFileSync(sourceUrl, 'utf8');
  const allocation = 'Buffer.allocUnsafe(before.size + 1)';
  expect(source.split(allocation)).toHaveLength(2);
  const changed = source.replace(allocation, 'Buffer.allocUnsafe(MAX_BYTES + 1)')
    .replace(/(\bfrom\s*)(['"])(\.\.?\/[^'"\n]+)\2/g,
      (_match, prefix, quote, path) => prefix + quote + new URL(path, sourceUrl).href + quote);
  const mutant = await import(/* @vite-ignore */ 'data:text/javascript;base64,' + Buffer.from(changed).toString('base64'));
  await expect(snapshotGrowth(mutant.readStatusSnapshot)).rejects.toThrow();
});
it.each([
  ['malformed', f => fs.writeFileSync(f.path, '{')],
  ['identity', f => f.put({ repo: 'other/repo' })], ['vocabulary', f => f.put({ status: 'safe' })],
  ['owner shape', f => f.put({ pid: -1 })], ['payload head missing', f => f.put({ loopPayload: {} })],
  ['payload head different', f => f.put({ loopPayload: { findings: { read: { netBasis: { rev: 'b'.repeat(40) } } } } })],
  ['oversized', f => fs.writeFileSync(f.path, 'x'.repeat(4 * 1024 * 1024 + 1))],
])('snapshot %s is unreadable', async (_name, change) => {
  const f = await fixture(); change(f); expect(readStatusSnapshot(f.key)).toEqual({ unreadable: expect.any(String) });
});
it.each(['missing', 'differs'])('snapshot payload head %s: settle refuses before record; no status or .unpublished file is created', async kind => {
  const f = await fixture(), s = readStatusSnapshot(f.key);
  s.parsed.loopPayload = kind === 'missing' ? {} : { findings: { read: { netBasis: { rev: 'b'.repeat(40) } } } };
  fs.unlinkSync(f.path); const record = vi.fn();
  expect(() => settleDeadRedTeamRun({ ...f.key, snapshot: s, record })).toThrow();
  expect(record).not.toHaveBeenCalled(); expect(fs.readdirSync(join(f.root, 'red-team-status'))).toEqual([]);
});
it('sha mismatch throws raw recovery writer changed', async () => {
  const f = await fixture(), s = readStatusSnapshot(f.key); f.put({ pid: 54321 });
  expect(() => settleDeadRedTeamRun({ ...f.key, snapshot: s })).toThrow('raw recovery writer changed');
});
it('published:false is reported without retrying', async () => {
  const f = await fixture(), s = readStatusSnapshot(f.key), record = vi.fn(() => ({ published: false }));
  expect(settleDeadRedTeamRun({ ...f.key, snapshot: s, record,
    readSnapshot: () => ({ ...s, parsed: { ...s.parsed, status: 'finished', result: 'not-owed' } }) })).toEqual({ published: false });
  expect(record).toHaveBeenCalledTimes(1);
  expect(record).toHaveBeenCalledWith(expect.objectContaining({ loopPayload: s.parsed.loopPayload, status: 'finished', result: 'not-owed' }),
    { env: f.key.env, expectedSha256: s.sha256 });
});
it('failed settlement publication retains the unpublished hold', async () => {
  const f = await fixture();
  fs.writeFileSync(`${f.path}.unpublished`, JSON.stringify({ status: 'running', remoteHold: true }));
  const post = vi.fn(() => { throw Error('fixture check publication unavailable'); });
  const outcome = settleDeadRedTeamRun({ ...f.key, snapshot: readStatusSnapshot(f.key),
    record: (input, options) => recordRedTeamStatus(input, {
      ...options, appWriterProbe: () => ({ ok: true }), postCheckRun: post,
      postPublicationHold: () => ({ ok: true }), comments: [], log: () => {},
      gh: () => JSON.stringify({ headRefOid: f.key.head, labels: f.row.labels }),
    }) });
  expect(outcome).toEqual({ published: false });
  expect(post).toHaveBeenCalled();
  expect(readStatusSnapshot(f.key).parsed).toMatchObject({ status: 'finished', result: 'not-owed' });
  fs.utimesSync(f.path, now / 1000, now / 1000);
  const hold = () => JSON.parse(fs.readFileSync(`${f.path}.unpublished`, 'utf8'));
  expect(hold()).toMatchObject({ remoteHold: true });
  const { runStallSweep } = await import('../../conveyor/pr-stall-sweep.mjs');
  f.options.settleDeadRun = vi.fn();
  await runStallSweep(f.options);
  expect(f.options.settleDeadRun).not.toHaveBeenCalled();
  expect(hold()).toMatchObject({ remoteHold: true });
});
it('a post-write re-read that is not finished/not-owed throws settle not confirmed', async () => {
  const f = await fixture(), s = readStatusSnapshot(f.key);
  expect(() => settleDeadRedTeamRun({ ...f.key, snapshot: s, record: () => ({ published: true }), readSnapshot: () => s })).toThrow('settle not confirmed');
});
it.each([false, true])('real readRecoveryWitness %s decided changes run gives owed:false', async unfinishedRun => {
  const f = await fixture(), r = { ...f.run, pending: unfinishedRun ? f.run.pending : null };
  fs.writeFileSync(join(f.key.env.OPERATION_RUNS_DIR, `${r.id}.json`), JSON.stringify(r));
  const witness = readRecoveryWitness({ ...f.key, now, scanSettings: { file: {}, platform: {}, env: {}, log: () => {} }, readScorecards: () => [] });
  if (unfinishedRun) expect(witness).toMatchObject({ ok: false, reason: 'review-unfinished' });
  else expect(witness.newest).toMatchObject({ verdict: { verdict: 'changes' } });
  expect(deadRunOwed({ snapshot: readStatusSnapshot(f.key), witness, head: f.key.head, labels: [], runs: [r] }).owed).toBe(false);
});
it('older unfinished changes plus a newer headless undecided review never settles', async () => {
  const f = await fixture(), newer = { ...f.run, id: 'review-pr-newer', verdict: null, findings: {},
    stepTimings: [{ step: 'read', stepIndex: 0, startedAt: '2026-11-30T16:00:00Z' }] };
  fs.writeFileSync(join(f.key.env.OPERATION_RUNS_DIR, `${newer.id}.json`), JSON.stringify(newer));
  const witness = readRecoveryWitness({ ...f.key, now, scanSettings: { file: {}, platform: {}, env: {}, log: () => {} }, readScorecards: () => [] });
  expect(deadRunOwed({ snapshot: readStatusSnapshot(f.key), witness, head: f.key.head, labels: [], runs: [f.run, newer] }).owed).toBeNull();
});

it('a real unfinished-review exception awaiting human confirmation cannot prove not-owed', async () => {
  const f = await fixture(), r = { ...f.run, verdict: { verdict: 'needs-human' },
    findings: { read: f.run.findings.read }, pending: { kind: 'confirm', step: 'confirm', stepIndex: 1 }, effects: [] };
  const path = join(f.key.env.OPERATION_RUNS_DIR, `${r.id}.json`);
  fs.writeFileSync(path, JSON.stringify(r));
  fs.utimesSync(path, (now - 90 * 60_000) / 1000, (now - 90 * 60_000) / 1000);
  const witness = readRecoveryWitness({ ...f.key, now, scanSettings: { file: {}, platform: {}, env: {}, log: () => {} }, readScorecards: () => [] });
  expect(witness).toMatchObject({ unfinishedReviewException: true, newest: { pending: { kind: 'confirm' }, verdict: { verdict: 'needs-human' } } });
  const proof = candidate => deadRunOwed({ snapshot: readStatusSnapshot(f.key), witness: candidate, head: f.key.head, labels: [] });
  expect(proof(witness)).toMatchObject({ owed: null, why: expect.stringContaining('operator must inspect') });
  expect(proof({ ...witness, unfinishedReviewException: false }).owed).toBeNull();
  expect(proof({ ...witness, newest: { ...r, pending: null } }).owed).toBeNull();
});

it('malformed raw ps output holds instead of proving no process', () => {
  expect(planDeadRedTeamRun({ ...base(), psText: 'not a process table' })).toMatchObject({ kind: 'wait', reason: expect.stringContaining('unreadable') });
});
it('a missing confirm in the unfinished run gives unknown', () => {
  const witness = unfinished(); witness.settleBounds.unfinishedHit = { id: run.id,
    run: { ...run, findings: { read: run.findings.read } } };
  expect(deadRunOwed({ snapshot, witness, head, labels: [], runs: [witness.settleBounds.unfinishedHit.run] }).owed).toBeNull();
});

it.each(['garbage', '', 'CHANGES'])('an unknown newest verdict %j is no proof of not-owed', verdict => {
  const newest = { ...run, verdict: { verdict } };
  expect(deadRunOwed({ snapshot, witness: { newest }, head, labels: [] }).owed).toBeNull();
});
it.each(['verdict', 'confirm'])('an unknown unfinished %s is no proof of not-owed', field => {
  const invalid = { ...run, verdict: { ...run.verdict }, findings: { ...run.findings } };
  if (field === 'verdict') invalid.verdict.verdict = 'garbage';
  else invalid.findings.confirm = 'garbage';
  const witness = unfinished(); witness.settleBounds.unfinishedHit = { id: invalid.id, run: invalid };
  expect(deadRunOwed({ snapshot, witness, head, labels: [], runs: [invalid] }).owed).toBeNull();
});
it.each(['', ' \n\t', ' PID ELAPSED COMMAND\n'])('ps without a process row %j cannot prove absence', psText => {
  expect(planDeadRedTeamRun({ ...base(), psText })).toMatchObject({ kind: 'wait', reason: expect.stringMatching(/ps.*unreadable|process.*inspect/) });
});
