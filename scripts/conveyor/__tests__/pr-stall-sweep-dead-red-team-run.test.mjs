// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import { runStallSweep } from '../pr-stall-sweep.mjs';
import { deadRunFixture } from '../soak/breaks/red-team-dead-speculative-run-never-settled.mjs';
vi.mock('node:os', async original => ({ ...await original(), hostname: () => 'fixture-host' }));
vi.mock('../../lib/pid-alive.mjs', async original => ({ ...await original(), pidNamespace: () => 'fixture-ns', pidStartTime: () => 'fixture-start' }));
beforeEach(() => { vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-30T17:00:00Z')); });
const fixtures = [];
afterEach(() => { vi.restoreAllMocks(); syncBuiltinESMExports(); for (const f of fixtures.splice(0)) f.cleanup(); });
async function fixture() { const f = await deadRunFixture(); fixtures.push(f); return f; }
const state = f => JSON.parse(fs.readFileSync(f.path, 'utf8'));
const settles = f => f.records().filter(r => r.action === 'settle-dead-red-team-run');

it('a dead speculative running status on a non-accepted head is settled to finished/not-owed (#7629 shape)', async () => {
  const f = await fixture();
  await runStallSweep(f.options);
  expect(state(f)).toMatchObject({ head: f.key.head, status: 'finished', result: 'not-owed' });
  expect(settles(f).map(r => r.phase)).toEqual(['intent', 'did']);
});

it.each([
  ['a dead queued status settles', f => f.put({ status: 'queued' })],
  ['PID reuse (alive, pidStart differs) counts as dead and settles', f => {
    f.options.probe.isAlive = () => true; f.options.probe.readPidStart = () => 'another-start'; }],
  ['age exactly 15 min settles', f => f.put({}, 15 * 60_000)],
])('%s', async (_name, change) => {
  const f = await fixture(); change(f); await runStallSweep(f.options);
  expect(state(f)).toMatchObject({ status: 'finished', result: 'not-owed' });
});

const unknown = 'red-team-dead-run-unknown', owed = 'red-team-dead-run-owed';
it.each([
  ['15 min minus 1 ms waits', f => f.put({}, 15 * 60_000 - 1)],
  ['owner alive with matching pidStart waits', f => { f.options.probe.isAlive = () => true; }],
  ['owner probe throws: unknown, waits under 120 min', f => { f.options.probe.isAlive = () => { throw Error('probe unavailable'); }; }],
  ['owner unknown at exactly 120 min raises red-team-dead-run-unknown', f => {
    f.put({}, 120 * 60_000); f.options.probe.isAlive = () => null; }, unknown],
  ['foreign-host record inside the stale window waits', f => f.put({ host: 'foreign' })],
  ...['review-job', 'review-extra-seats', 'fix-run', 'review-loop-cli'].map(kind => [
    `${kind} process for the PR holds`, f => { f.options.readLiveJobs = () => `123 01:00 node scripts/${kind}.mjs --pr=${f.key.pr}`; }]),
  ['a review-job with no --repo holds', f => { f.options.readLiveJobs = () => '123 01:00 node review-job.mjs --pr 7629'; }],
  ['a job line with two --pr flags holds', f => { f.options.readLiveJobs = () => '123 01:00 node fix-run.mjs --pr=7 --pr=8'; }],
  ['ps unreadable holds', f => { f.options.readLiveJobs = () => { throw Error('ps unreadable'); }; }],
  ['review:accepted label raises red-team-dead-run-owed', f => f.row.labels.push('review:accepted'), owed],
  ['review:pending label raises red-team-dead-run-unknown', f => f.row.labels.push('review:pending'), unknown],
  ['stored payload owes a pass raises red-team-dead-run-owed', f => f.put({ loopPayload: { ...f.run, verdict: { verdict: 'accept' } } }), owed],
  ['witness.newest owes a pass raises red-team-dead-run-owed', f => {
    f.options.readWitness = () => ({ newest: { ...f.run, verdict: { verdict: 'accept' } } }); }, owed],
  ['unfinished undecided run raises red-team-dead-run-unknown', f => { f.witness.settleBounds.unfinishedUndecided = true; }, unknown],
  ['capped scan raises red-team-dead-run-unknown', f => { f.options.readWitness = () => ({ ok: false, reason: 'run-scan-capped' }); }, unknown],
  ['unreadBoundaryAt present raises red-team-dead-run-unknown', f => { f.witness.settleBounds.unreadBoundaryAt = 1; }, unknown],
  ['unfinished run on another head raises red-team-dead-run-unknown', f => {
    f.witness.settleBounds.unfinishedHit.run = { ...f.run, findings: { ...f.run.findings, read: { netBasis: { rev: 'b'.repeat(40) } } } }; }, unknown],
  ['witness read throws raises red-team-dead-run-unknown', f => { f.options.readWitness = () => { throw Error('unreadable witness'); }; }, unknown],
  ['systemActions restart-red-team false raises red-team-dead-run-settle-off', f => {
    f.options.settings.value.systemActions = { ...f.options.settings.value.systemActions, 'restart-red-team': false }; }, 'red-team-dead-run-settle-off'],
])('%s', async (_name, change, operator) => {
  const f = await fixture(); change(f); f.options.settleDeadRun = vi.fn();
  await runStallSweep(f.options);
  expect(state(f).status).toBe('running'); expect(f.options.settleDeadRun).not.toHaveBeenCalled();
  if (operator) expect(f.records()).toContainEqual(expect.objectContaining({ phase: 'operator', action: operator }));
});

it.each([
  ['status bytes replaced between assess and execute: would-skip, no write', f => {
    f.options.readPrFacts = () => ({ head: f.key.head, labels: f.row.labels });
    let n = 0; f.options.readLiveJobs = () => { if (++n === 1) f.put({ pid: 54321 }); return ''; };
  }],
  ['a live job appears between assess and execute: would-skip', f => {
    let n = 0; f.options.readLiveJobs = () => ++n === 1 ? '' : '123 01:00 node review-loop-cli.mjs --pr=7629'; }],
  ['review:accepted appears between assess and execute: would-skip', f => {
    f.options.readPrFacts = () => ({ head: f.key.head, labels: ['review:accepted'] }); }],
  ['PR head moved before intent: would-skip', f => { f.options.readPrFacts = () => ({ head: 'b'.repeat(40), labels: f.row.labels }); }],
  ['owner revives between assess and execute: would-skip', f => {
    let n = 0; f.options.probe.isAlive = () => ++n > 1; }],
  ['witness becomes owed at execute: would-skip', f => {
    let n = 0; f.options.readWitness = () => ++n === 1 ? f.witness : ({ newest: { ...f.run, verdict: { verdict: 'accept' } } }); }],
  ['labels unreadable at execute: would-skip', f => { f.options.readPrFacts = () => { throw Error('labels unreadable'); }; }],
])('%s', async (_name, change) => {
  const f = await fixture(); change(f); f.options.settleDeadRun = vi.fn();
  await runStallSweep(f.options);
  expect(f.options.settleDeadRun).not.toHaveBeenCalled();
  expect(settles(f)).toContainEqual(expect.objectContaining({ phase: 'would-skip', held: expect.any(String) }));
});

it('shadow mode logs would-do only', async () => {
  const f = await fixture(); f.options.settings.value.actionModes = { 'restart-red-team': 'shadow' };
  await runStallSweep(f.options); expect(state(f).status).toBe('running');
  expect(settles(f).map(r => r.phase)).toEqual(['would-do']);
  expect(settles(f)[0].key).toMatch(/:shadow$/);
});
it('a shadow would-do does not suppress the later live settle', async () => {
  const f = await fixture(); f.options.settings.value.actionModes = { 'restart-red-team': 'shadow' };
  await runStallSweep(f.options); f.options.settings.value.actionModes = { 'restart-red-team': 'on' };
  await runStallSweep(f.options); expect(state(f).status).toBe('finished');
});
it('a second pass with the same snapshot does not act again', async () => {
  const f = await fixture(); await runStallSweep(f.options); await runStallSweep(f.options);
  expect(settles(f).map(r => r.phase)).toEqual(['intent', 'did']);
});
it('an intent with no did and an unchanged sha raises red-team-dead-run-interrupted, with no retry', async () => {
  const f = await fixture(); f.options.settleDeadRun = vi.fn(() => { throw Error('interrupted'); });
  await runStallSweep(f.options);
  const audit = join(f.dir, '2026-11.jsonl');
  fs.writeFileSync(audit, f.records().filter(r => r.phase !== 'error').map(JSON.stringify).join('\n') + '\n');
  await runStallSweep(f.options);
  expect(f.options.settleDeadRun).toHaveBeenCalledTimes(1);
  expect(f.records()).toContainEqual(expect.objectContaining({ phase: 'operator', action: 'red-team-dead-run-interrupted', reason: expect.stringContaining(':dead-red-team-run:') }));
});
it('a changed sha after an error plans afresh', async () => {
  const f = await fixture(); const settle = f.options.settleDeadRun;
  f.options.settleDeadRun = () => { throw Error('failure'); }; await runStallSweep(f.options);
  f.put({ pid: 54321 }); f.options.settleDeadRun = settle; await runStallSweep(f.options);
  expect(state(f).status).toBe('finished');
});
it.each(['maxActionsPerSweep', 'maxActionsPerHour'])('%s holds the settle', async cap => {
  const f = await fixture(); f.options.settings.value[cap] = 0;
  await runStallSweep(f.options); expect(state(f).status).toBe('running');
  expect(settles(f)).toContainEqual(expect.objectContaining({ phase: 'would-skip' }));
});
it('a prior shadow tooling-card would-do on the prHead does not block the settle', async () => {
  const f = await fixture(), prHead = `${f.key.repo}#${f.key.pr}@${f.key.head}`;
  fs.writeFileSync(join(f.dir, '2026-11.jsonl'), JSON.stringify({ phase: 'would-do', ts: new Date(f.options.now - 1).toISOString(),
    action: 'tooling-card', key: `${prHead}:tooling-card`, prHead }) + '\n');
  await runStallSweep(f.options); expect(state(f).status).toBe('finished');
});
it('unwritable intent refuses the write', async () => {
  const f = await fixture(); f.options.settleDeadRun = vi.fn();
  const append = fs.appendFileSync;
  vi.spyOn(fs, 'appendFileSync').mockImplementation((path, bytes, ...args) => {
    if (String(bytes).includes('"phase":"intent"')) throw Error('unwritable intent');
    return append(path, bytes, ...args);
  });
  syncBuiltinESMExports();
  await runStallSweep(f.options); expect(f.options.settleDeadRun).not.toHaveBeenCalled();
});


it.each(['review-job', 'review-extra-seats', 'fix-run'])('raw liveJobs %s for a fixer row waits', async kind => {
  const f = await fixture(), read = f.options.read;
  f.options.read = () => ({ ...read(), liveJobs: [{ repo: f.key.repo, pr: f.key.pr, kind, source: 'ps' }] });
  f.options.settleDeadRun = vi.fn(); await runStallSweep(f.options);
  expect(f.options.settleDeadRun).not.toHaveBeenCalled(); expect(state(f).status).toBe('running');
});
it('a restart-loop error leaves the settle loop unrun this pass', async () => {
  const f = await fixture(), read = f.options.read;
  const pending = { ...f.row, repo: 'web-everything/web-everything', number: 7630, labels: ['red-team:pending'] };
  f.options.read = () => ({ ...read(), prs: [pending, f.row] });
  f.options.readRedTeamStatus = key => ({ repo: key.repo, pr: key.pr, head: key.head, status: 'running',
    host: 'fixture-host', pidNamespace: 'fixture-ns', pid: 12345, pidStart: 'fixture-start', startedAt: f.row.createdAt });
  f.options.readPrHead = () => f.key.head;
  f.options.abandonStaleRun = () => { throw Error('restart abandonment refused'); };
  f.options.settleDeadRun = vi.fn();
  const out = await runStallSweep(f.options);
  expect(out.incomplete).toBe(true); expect(f.options.settleDeadRun).not.toHaveBeenCalled();
  expect(f.records()).toContainEqual(expect.objectContaining({ action: 'restart-red-team', phase: 'error' }));
});
it('real direct run scan settles a sole decided unfinished review', async () => {
  const f = await fixture(); delete f.options.readReviewRuns;
  await runStallSweep(f.options); expect(state(f).status).toBe('finished');
});
it('real direct run scan holds older changes plus a newer headless undecided review', async () => {
  const f = await fixture(); delete f.options.readReviewRuns;
  const newer = { ...f.run, id: 'review-pr-newer', verdict: null, findings: {},
    stepTimings: [{ step: 'read', stepIndex: 0, startedAt: '2026-11-30T16:30:00Z' }] };
  fs.writeFileSync(join(f.key.env.OPERATION_RUNS_DIR, `${newer.id}.json`), JSON.stringify(newer));
  await runStallSweep(f.options); expect(state(f).status).toBe('running');
  expect(f.records()).toContainEqual(expect.objectContaining({ phase: 'operator', action: unknown }));
});
it.each(['missing', 'malformed', 'capped', 'oversized'])('direct run scan %s holds with an operator fallback', async kind => {
  const f = await fixture(); delete f.options.readReviewRuns;
  const dir = f.key.env.OPERATION_RUNS_DIR;
  if (kind === 'missing') fs.rmSync(dir, { recursive: true });
  if (kind === 'malformed') fs.writeFileSync(join(dir, 'review-pr-extra.json'), '{');
  if (kind === 'capped') for (let n = 0; n < 401; n++) fs.writeFileSync(join(dir, `review-pr-extra-${n}.json`), '{}');
  if (kind === 'oversized') fs.writeFileSync(join(dir, 'review-pr-extra.json'), 'x'.repeat(4 * 1024 * 1024 + 1));
  await runStallSweep(f.options); expect(state(f).status).toBe('running');
  expect(f.records()).toContainEqual(expect.objectContaining({ phase: 'operator', action: unknown, reason: expect.stringContaining('inspect') }));
});
it('an error with unchanged sha raises interrupted and never retries', async () => {
  const f = await fixture(); f.options.settleDeadRun = vi.fn(() => { throw Error('failed'); });
  await runStallSweep(f.options); await runStallSweep(f.options);
  expect(f.options.settleDeadRun).toHaveBeenCalledTimes(1);
  expect(f.records()).toContainEqual(expect.objectContaining({ phase: 'operator', action: 'red-team-dead-run-interrupted' }));
});
