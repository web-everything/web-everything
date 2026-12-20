// @vitest-environment node
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as coroner from '../coroner-extract.mjs';

const since = '2026-12-09T15:00:00.000Z', until = '2026-12-09T18:00:00.000Z';
const window = { since, until };
let root, env;
const write = (file, text) => { fs.mkdirSync(dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
const workers = (lines) => write(join(env.WE_CORONER_HANDOFF, 'state/workers.txt'), lines.join('\n') + '\n');
const events = (rows) => write(join(env.WE_CORONER_HANDOFF, 'state/build-events.jsonl'), rows.map(x => typeof x === 'string' ? x : JSON.stringify(x)).join('\n') + '\n');
const row = (step = 'R-STEP', exit = 0, verdict = 'PASS', ts = '2026-12-09T16:00:00Z', slug = 'r-1') => ({ ts, step, exit, verdict, slug });
const parse = (line, end = until) => coroner.parseWorkersLine(line, { until: end });
const fold = (lines, rows = [], win = window) => coroner.supervisionMetrics({
  workers: lines.map((line, index) => ({ ...parse(line, win.until), file: 0, index })),
  events: rows.map((x, index) => ({ at: x.ts, observations: [{ kind: 'build', ...x }], file: 1, index })), window: win,
});
const run = (args = [], io = fs) => coroner.runCoroner(['--supervision', `--since=${since}`, `--until=${until}`, '--json', '--no-save', ...args], { env, home: root, now: until, io });
const weekly = (end, args = []) => coroner.runCoroner(['--weekly', `--until=${end}`, '--json', '--no-save', ...args], { env, home: root, now: until });
beforeEach(() => {
  root = fs.mkdtempSync(join(tmpdir(), 'coroner-supervision-'));
  env = Object.fromEntries(['HANDOFF', 'JOBS', 'JOBS_ARCHIVE', 'PROJECTS', 'DAEMON_DIR', 'VERIFY_LOG', 'ADMISSION', 'LANES', 'STATE', 'COORD', 'BACKLOG', 'LAUNCH_AGENTS', 'RECEIPTS'].map(key => [`WE_CORONER_${key}`, join(root, key.toLowerCase())]));
  Object.assign(env, { WE_CORONER_NO_CI: '1', WE_CORONER_NO_EXECUTORS: '1', WE_CORONER_NO_ROUNDS: '1' });
});
afterEach(() => { vi.restoreAllMocks(); fs.rmSync(root, { recursive: true, force: true }); });

it('T1 converts winter and summer ET stamps and parses dispatch fields', () => {
  expect(parse('12-09 22:58 ET X-STEP (x-step) dispatched by approve-dispatch pid 1 [exit:X-STEP]: r', '2026-12-10T12:00:00Z')).toEqual({ at: '2026-12-10T03:58:00.000Z', observations: [{ kind: 'dispatch', step: 'X-STEP', slug: 'x-step', pid: 1 }] });
  expect(parse('07-01 10:00 ET prose', '2026-07-02T00:00:00Z').at).toBe('2026-07-01T14:00:00.000Z');
});
it('T2 rejects nonexistent and invalid stamps and chooses the earlier autumn fold', () => {
  const end = '2026-12-01T00:00:00Z';
  for (const [line, at] of [['03-08 01:59', '2026-03-08T06:59:00.000Z'], ['03-08 03:00', '2026-03-08T07:00:00.000Z'], ['11-01 01:30', '2026-11-01T05:30:00.000Z'], ['11-01 02:30', '2026-11-01T07:30:00.000Z']]) expect(parse(`${line} ET prose`, end).at).toBe(at);
  for (const line of ['03-08 02:30', '02-30 10:00', '13-01 10:00', '12-09 24:00']) expect(parse(`${line} ET prose`, end)).toBeNull();
  workers(['03-08 02:30 ET prose']);
  expect(run().metrics.sources.workers.unparsed).toBe(1);
});
it('T3 resolves year boundaries and ignores the second stamp', () => {
  for (const [line, end, at] of [
    ['12-31 23:00', '2027-01-01T12:00:00Z', '2027-01-01T04:00:00.000Z'],
    ['01-01 00:30', '2026-12-31T12:00:00Z', '2026-01-01T05:30:00.000Z'],
    ['12-31 10:00', '2026-12-30T12:00:00Z', '2025-12-31T15:00:00.000Z'],
  ]) expect(parse(`${line} ET prose`, end).at).toBe(at);
  expect(parse('12-09 17:50 ET 17:52 ET START 0a1b2c3d X-STEP go', '2026-12-10T05:00:00Z')).toEqual({ at: '2026-12-09T22:50:00.000Z', observations: [{ kind: 'start', agent: '0a1b2c3d', step: 'X-STEP' }] });
});
it('T4 parses ordered kinds and exposes format drift', () => {
  expect(parse('12-09 10:00 ET START codex-handoff-build pid 7 X-STEP').observations).toEqual([{ kind: 'start', pid: 7, step: 'X-STEP' }]);
  expect(parse('12-09 10:01 ET END 0a1b2c3d X-STEP STOPPED').observations[0]).toMatchObject({ kind: 'end', failed: true });
  expect(parse('12-09 10:02 ET RESUME 0a1b2c3d X-STEP').observations[0].kind).toBe('resume');
  expect(parse('12-09 10:03 ET #7 MERGED queued Q-STEP rank 3 (needs prep)').observations.map(x => x.kind)).toEqual(['merge', 'queued', 'prep-owed']);
  workers(['12-09 10:00 ET X-STEP dispatched by approve-dispatch with no pid', '12-09 10:00 ET START malformed', 'ordinary prose', '12-09 10:00 ET ordinary prose']);
  expect(run().metrics.sources.workers).toMatchObject({ driftSuspect: 2, unparsed: 1 });
});
it('T5 folds prep cycles, exact tokens, duplicate owed lines and lookback', () => {
  const m = fold(['12-09 10:00 ET Y-STEP rank 3 (needs prep)', '12-09 10:20 ET Y-STEP rank 3 (needs prep)', '12-09 10:30 ET prep author 0a1b2c3d started for Y-STEP', '12-09 11:00 ET Prep backfill owed: A-ONE.S1, B-TWO (no prep).', '12-09 11:30 ET prep author 0a1b2c3d started for A-ONE.S1X']);
  expect(m.prepWaits.closed).toEqual([{ step: 'Y-STEP', owedAt: since, startAt: '2026-12-09T15:30:00.000Z', minutes: 30 }]);
  expect(m.prepWaits.open.map(({ step, ageMinutes }) => ({ step, ageMinutes }))).toEqual([{ step: 'A-ONE.S1', ageMinutes: 120 }, { step: 'B-TWO', ageMinutes: 120 }]);
  expect(fold(['12-07 10:00 ET Y-STEP (needs prep)', '12-09 10:30 ET deep prep for Y-STEP']).prepWaits.closed[0].minutes).toBe(2910);
  expect(fold(['12-09 10:00 ET Y-STEP (prep owed)', '12-09 10:20 ET Y-STEP (prep owed)', '12-09 10:40 ET deep prep for Y-STEP']).prepWaits.closed[0].minutes).toBe(40);
  const cycles = fold(['12-09 10:00 ET Y-STEP (needs prep)', '12-09 10:10 ET deep prep for Y-STEP', '12-09 11:00 ET Y-STEP (needs prep)', '12-09 11:30 ET deep prep for Y-STEP']).prepWaits;
  expect(cycles.closed.map(x => x.minutes)).toEqual([10, 30]);
  expect(cycles).toMatchObject({ medianMinutes: 20, maxMinutes: 30 });
});
it('T5 preserves source positions under permutations, same-line and boundary cases', () => {
  const lines = ['12-09 10:00 ET Y-STEP (needs prep)', '12-09 10:00 ET deep prep for Y-STEP', '12-09 11:00 ET Y-STEP (needs prep) deep prep for Y-STEP'];
  const records = lines.map((line, index) => ({ ...parse(line), file: 0, index }));
  const metrics = workers => coroner.supervisionMetrics({ workers, events: [], window });
  expect(metrics(records).prepWaits.closed[0].minutes).toBe(0);
  expect(metrics(records).prepWaits.open[0].ageMinutes).toBe(120);
  expect(metrics([records[2], records[0], records[1]])).toEqual(metrics(records));
  expect(metrics([...records].reverse())).toEqual(metrics(records));
  expect(fold([lines[1], lines[0]]).prepWaits.closed).toEqual([]);
  expect(fold(['12-09 12:59 ET Y-STEP (needs prep)', '12-09 13:00 ET deep prep for Y-STEP']).prepWaits.open[0].ageMinutes).toBe(1);
  expect(fold(['12-09 12:58 ET Y-STEP (needs prep)', '12-09 12:59 ET deep prep for Y-STEP']).prepWaits.closed[0].minutes).toBe(1);
  expect(fold(['12-09 11:00 ET A-ONE.S1 (needs prep)', '12-09 11:10 ET deep prep for A-ONE.S1.R1']).prepWaits.closed).toEqual([]);
});
it('T6 classifies recorded outcomes, skips malformed rows and counts unrecorded dispatches', () => {
  events([row(), row('P-ONE', 0, 'PARKED'), row('P-TWO', 8, 'PARKED'), row('F-ONE', 8), row('F-TWO', 12), row('OLD', 0, 'PASS', '2026-12-08T16:00:00Z'), row('LATE', 0, 'PASS', until), 'bad json', { ts: 'bad', step: 'BAD' }, { ts: since }, 'null', '[]']);
  expect(run().metrics.supervision.builds).toMatchObject({ total: 5, ok: 1, parked: 2, failed: 2, steps: 5, byExit: { '0': 2, '8': 2, '12': 1 } });
  expect(run().metrics.sources.buildEvents.skipped).toBe(5);
  workers(['12-09 10:00 ET U-STEP (u-1) dispatched by approve-dispatch pid 1', '12-09 10:01 ET V-STEP (v-1) dispatched by approve-dispatch pid 2']);
  events([row('V-STEP', 0, 'PASS', '2026-12-09T16:00:00Z', 'v-1')]);
  expect(run().metrics.supervision.builds).toMatchObject({ dispatches: 2, unrecorded: 1 });
});
it('T6 skips build rows without a non-empty string slug instead of inventing attempt identities', () => {
  events([row(), ...[undefined, null, '', 7, {}].map(slug => ({ ...row(), slug }))]);
  const { metrics } = run();
  expect(metrics.sources.buildEvents.skipped).toBe(5);
  expect(metrics.supervision.builds).toMatchObject({ total: 1, ok: 1, steps: 1 });
  expect(metrics.supervision.rework).toEqual({ steps: 1, reworked: 0, pct: 0 });
});
const malformedBase = () => ({ ts: '2026-12-09T16:00:00Z', step: 'R-STEP', slug: 'r-1', exit: 8, verdict: null, pr: null, lane: '1' });
const collectBuilds = (rows, lines = []) => {
  events(rows); workers(lines);
  const input = coroner.collectSupervisionInputs(window, { env, home: root });
  return { sources: input.sources, metrics: coroner.supervisionMetrics({ ...input, window }) };
};
it('MB1 malformed build outcomes are skipped, not counted', () => {
  const missing = malformedBase(); delete missing.exit;
  const { sources, metrics } = collectBuilds([
    ...['0', null, 1.5, true].map(exit => ({ ...malformedBase(), exit })), missing,
    { ...malformedBase(), verdict: 3 },
  ]);
  expect(metrics.builds).toEqual({ total: 0, ok: 0, parked: 0, failed: 0, byExit: {}, steps: 0, dispatches: 0, unrecorded: 0 });
  expect(sources.buildEvents.skipped).toBe(6);
  expect(metrics.rework).toEqual({ steps: 0, reworked: 0, pct: null });
});
it.each([
  { exit: '8', verdict: null }, { exit: null, verdict: 'PARKED' },
])('MB2 a malformed row opens no owner wait: %j', outcome => {
  const { metrics } = collectBuilds([{ ...malformedBase(), ...outcome, ts: '2026-12-09T17:59:00Z' }]);
  expect(metrics.ownerWaits.open).toEqual([]);
  expect(metrics.builds.parked).toBe(0);
});
it('MB3 valid outcomes unchanged', () => {
  const absent = { ...malformedBase(), exit: 0 }; delete absent.verdict;
  const rows = [
    { exit: 0, verdict: null }, { exit: 8, verdict: null },
    { exit: 8, verdict: 'PARKED' }, { exit: 0, verdict: 'PARKED' },
    { exit: 10, verdict: 'WEAKENED' }, absent,
  ].map((outcome, index) => ({ ...malformedBase(), ...outcome, ts: `2026-12-09T16:0${index}:00Z` }));
  delete rows[5].verdict;
  const { sources, metrics } = collectBuilds(rows);
  expect(metrics.builds).toMatchObject({ ok: 2, parked: 2, failed: 2, total: 6, byExit: { '0': 3, '8': 2, '10': 1 } });
  expect(sources.buildEvents.skipped).toBe(0);
  expect(metrics.ownerWaits.open).toEqual([{ step: 'R-STEP', owedAt: '2026-12-09T16:01:00.000Z', ageMinutes: 119 }]);
});
it('MB4 a malformed row does not record its dispatch', () => {
  const lines = ['12-09 10:00 ET R-STEP (r-1) dispatched by approve-dispatch pid 9'];
  expect(collectBuilds([{ ...malformedBase(), exit: '0' }], lines).metrics.builds).toMatchObject({ dispatches: 1, unrecorded: 1 });
  expect(collectBuilds([{ ...malformedBase(), exit: 0 }], lines).metrics.builds).toMatchObject({ dispatches: 1, unrecorded: 0 });
});
it('MB5 skipped rows leave oldestAt and coverage alone', () => {
  const { sources } = collectBuilds([malformedBase(), { ...malformedBase(), exit: '8', ts: '2026-12-09T15:30:00Z' }]);
  expect(sources.buildEvents).toMatchObject({ oldestAt: '2026-12-09T16:00:00.000Z', skipped: 1, coverage: 'full' });
});
it('MB6a a lower-case verdict string is kept', () => {
  const { sources, metrics } = collectBuilds([{ ...malformedBase(), verdict: 'parked' }]);
  expect(metrics.builds).toMatchObject({ total: 1, failed: 1, parked: 0 });
  expect(sources.buildEvents.skipped).toBe(0);
});
it('MB6b a non-string verdict is skipped', () => {
  const { sources, metrics } = collectBuilds([{ ...malformedBase(), verdict: ['PARKED'] }]);
  expect(metrics.builds.total).toBe(0);
  expect(sources.buildEvents.skipped).toBe(1);
});
it('T13 rejects --out without a supervision mode before accessing files or advancing the cursor', () => {
  write(env.WE_CORONER_STATE, 'original cursor bytes');
  const out = join(root, 'report.md');
  const io = Object.fromEntries(Object.keys(fs).map(key => [key, typeof fs[key] === 'function'
    ? vi.fn(() => { throw new Error('unexpected filesystem access'); }) : fs[key]]));
  expect(() => coroner.runCoroner([`--since=${since}`, `--until=${until}`, `--out=${out}`], {
    env, home: root, now: until, io, gh: vi.fn(() => { throw new Error('unexpected GitHub access'); }),
  })).toThrow(/usage/i);
  for (const method of Object.values(io)) if (vi.isMockFunction(method)) expect(method).not.toHaveBeenCalled();
  expect(fs.readFileSync(env.WE_CORONER_STATE, 'utf8')).toBe('original cursor bytes');
  expect(fs.existsSync(out)).toBe(false);
});
it('T7 joins attempts, associates same-minute pid starts and deduplicates owner failures', () => {
  const dispatch = '12-09 10:00 ET R-STEP (r-1) dispatched by approve-dispatch pid 9';
  expect(fold([dispatch, '12-09 10:00 ET START codex-handoff-build pid 9 R-STEP'], [row()]).rework).toEqual({ steps: 1, reworked: 0, pct: 0 });
  expect(fold([dispatch, '12-09 10:01 ET R-STEP (r-2) dispatched by approve-dispatch pid 10']).rework).toEqual({ steps: 1, reworked: 1, pct: 100 });
  const m = fold(['12-09 10:05 ET END 0a1b2c3d R-STEP STOPPED', '12-09 10:45 ET RESUME 0a1b2c3d R-STEP'], [row('R-STEP', 8, 'FAIL', since), row('R-STEP', 8, 'FAIL', '2026-12-09T15:10:00Z')]);
  expect(m.ownerWaits.closed.map(x => x.minutes)).toEqual([45]);
  expect(fold([], [row('R-STEP', 8, 'FAIL', '2026-12-09T17:59:00Z')]).ownerWaits.open[0].ageMinutes).toBe(1);
  expect(fold([]).rework.pct).toBeNull();
});
it('T7 dispatch plus an agent START counts as rework', () => {
  expect(fold(['12-09 10:00 ET R-STEP (r-1) dispatched by approve-dispatch pid 9', '12-09 10:01 ET START 0a1b2c3d R-STEP']).rework).toEqual({ steps: 1, reworked: 1, pct: 100 });
});
it('T7 keeps dispatch/build and agent START/END as separate attempts', () => {
  const lines = ['12-09 10:00 ET R-STEP (r-1) dispatched by approve-dispatch pid 9', '12-09 10:00 ET START 0a1b2c3d R-STEP', '12-09 10:30 ET END 0a1b2c3d R-STEP'];
  expect(fold(lines, [row()]).rework).toEqual({ steps: 1, reworked: 1, pct: 100 });
  const records = lines.map((line, index) => ({ ...parse(line), file: 0, index }));
  const build = { at: '2026-12-09T16:00:00Z', file: 1, index: 0, observations: [{ kind: 'build', ...row() }] };
  expect(coroner.supervisionMetrics({ workers: [...records].reverse(), events: [build], window }).rework).toEqual({ steps: 1, reworked: 1, pct: 100 });
});
it('T7 separate agent identities preserve dispatch retries and old-agent resumes', () => {
  const lines = ['12-09 10:00 ET R-STEP (r-1) dispatched by approve-dispatch pid 9', '12-09 10:00 ET START 0a1b2c3d R-STEP', '12-09 10:20 ET R-STEP (r-2) dispatched by approve-dispatch pid 10', '12-09 10:21 ET START 1a2b3c4d R-STEP', '12-09 10:22 ET RESUME 0a1b2c3d R-STEP', '12-09 10:23 ET END 0a1b2c3d R-STEP'];
  expect(fold(lines, [row(), row('R-STEP', 0, 'PASS', '2026-12-09T16:30:00Z', 'r-2')]).rework).toEqual({ steps: 1, reworked: 1, pct: 100 });
});
it('T7 keeps different agents as distinct attempts', () => {
  expect(fold(['12-09 10:00 ET R-STEP (r-1) dispatched by approve-dispatch pid 9', '12-09 10:00 ET START 0a1b2c3d R-STEP', '12-09 10:20 ET START 1a2b3c4d R-STEP'], [row()]).rework).toEqual({ steps: 1, reworked: 1, pct: 100 });
  expect(fold(['12-09 10:00 ET START 0a1b2c3d R-STEP', '12-09 10:20 ET START 1a2b3c4d R-STEP']).rework).toEqual({ steps: 1, reworked: 1, pct: 100 });
});
it('T7 keeps window agent lifecycles separate from lookback dispatches and other steps', () => {
  expect(fold(['12-09 09:59 ET R-STEP (r-1) dispatched by approve-dispatch pid 9', '12-09 10:00 ET START 0a1b2c3d R-STEP', '12-09 10:30 ET END 0a1b2c3d R-STEP'], [row()]).rework).toEqual({ steps: 1, reworked: 1, pct: 100 });
  expect(fold(['12-09 10:00 ET R-STEP (r-1) dispatched by approve-dispatch pid 9', '12-09 10:00 ET START 0a1b2c3d S-STEP']).rework).toEqual({ steps: 2, reworked: 0, pct: 0 });
});
it('T8 computes capacity, rejects zero caps, deduplicates merges and matches queued plans', () => {
  const lines = ['12-09 10:00 ET ROUND: N=12, live build 1', '12-09 10:01 ET ROUND: N=12; live builds 4', '12-09 10:02 ET ROUND: no dispatch', '12-09 10:03 ET ROUND: N=0, live build 0', '12-09 10:04 ET #7 MERGED #7 MERGED queued Z-STEP rank 3'];
  const m = fold(lines, [row('Z-STEP')]);
  expect(m.capacity).toEqual({ samples: 2, meanLivePct: 20.8, peakLive: 4, unparsed: 1, zeroCap: 1 });
  expect(m.merges).toEqual({ prs: [7], count: 1 });
  expect(m.plan).toEqual({ queued: ['Z-STEP'], built: 1, pct: 100 });
  expect(fold([lines[3]]).capacity).toMatchObject({ samples: 0, meanLivePct: null, peakLive: null });
  expect(fold([]).plan.pct).toBeNull();
  expect(fold(['12-09 12:00 ET queued Z-STEP rank 3'], [row('Z-STEP')]).plan.built).toBe(0);
});
it('T8 aggregates 150000 capacity samples below the default read limit', () => {
  const text = '12-09 10:00 ET ROUND: N=2, live build 1\n'.repeat(150000);
  expect(Buffer.byteLength(text)).toBeLessThan(8388608);
  write(join(env.WE_CORONER_HANDOFF, 'state/workers.txt'), text);
  // Native Node's stack limit differs from Vitest's worker-thread stack limit.
  const report = JSON.parse(execFileSync(process.execPath, [fileURLToPath(new URL('../coroner-extract.mjs', import.meta.url)), '--supervision', `--since=${since}`, `--until=${until}`, '--json', '--no-save'], { env, encoding: 'utf8', timeout: 60000 }));
  expect(report.sources.workers.truncated).toBe(false);
  expect(report.supervision.capacity).toEqual({ samples: 150000, meanLivePct: 50, peakLive: 1, unparsed: 0, zeroCap: 0 });
}, 60000);
it('T9 writes exclusively through mkdir, exclusive temp write, rename and preserves cursor', () => {
  const out = join(root, 'nested/r.md'), calls = [];
  write(env.WE_CORONER_STATE, 'cursor bytes');
  const io = { ...fs, mkdirSync: (...args) => { calls.push(['mkdir', ...args]); return fs.mkdirSync(...args); }, writeFileSync: (...args) => { calls.push(['write', ...args]); return fs.writeFileSync(...args); }, renameSync: (...args) => { calls.push(['rename', ...args]); return fs.renameSync(...args); } };
  const saved = args => coroner.runCoroner(['--supervision', `--since=${since}`, `--until=${until}`, `--out=${out}`, ...args], { env, home: root, now: until, io });
  saved([]);
  expect(calls[0]).toEqual(['mkdir', dirname(out), { recursive: true }]);
  expect(calls[1][0]).toBe('write'); expect(calls[1][1]).toMatch(/r\.md\.[\da-f-]+\.tmp$/); expect(calls[1][3]).toEqual({ flag: 'wx' });
  expect(calls[2]).toEqual(['rename', calls[1][1], out]);
  const original = fs.readFileSync(out, 'utf8'); workers(['12-09 10:00 ET #7 MERGED']); saved([]);
  expect(fs.readFileSync(out, 'utf8')).not.toBe(original);
  expect(fs.readFileSync(env.WE_CORONER_STATE, 'utf8')).toBe('cursor bytes');
  for (const method of ['renameSync', 'writeFileSync']) {
    write(out, 'old report');
    const spy = vi.spyOn(io, method).mockImplementation(() => { throw Error('injected failure'); });
    expect(() => saved([])).toThrow('injected failure'); spy.mockRestore();
    expect(fs.readFileSync(out, 'utf8')).toBe('old report');
    expect(fs.readdirSync(dirname(out))).toEqual(['r.md']);
  }
});
it('T10 emits JSON, markdown sections and default reports; no-save leaves no report', () => {
  const m = run();
  expect(Object.keys(JSON.parse(m.output))).toEqual(['mode', 'window', 'supervision', 'days', 'sources']);
  expect(m.metrics.days).toEqual([]); expect(m.metrics.forecast).toBeUndefined();
  expect(m.metrics.supervision.forecast).toEqual({ status: 'no-source' });
  expect(fs.existsSync(env.WE_CORONER_HANDOFF)).toBe(false);
  const saved = coroner.runCoroner(['--supervision', `--until=${until}`], { env, home: root, now: until });
  expect(saved.metrics.window.since).toBe('2026-12-08T18:00:00.000Z');
  expect(fs.readFileSync(join(env.WE_CORONER_HANDOFF, 'state/coroner-extract-latest.md'), 'utf8')).toBe(saved.output);
  const headings = [...saved.output.matchAll(/^## (.+)$/gm)].map(x => x[1]);
  expect(headings).toEqual(['Builds', 'Prep waits', 'Owner waits', 'Rework', 'Capacity', 'Merges', 'Plan vs actual', 'Forecast vs actual', 'Sources']);
  coroner.runCoroner(['--weekly', `--until=${until}`], { env, home: root, now: until });
  expect(fs.existsSync(join(env.WE_CORONER_HANDOFF, 'state/coroner-weekly-latest.md'))).toBe(true);
});
it('T11 keeps default metric key order and never accesses handoff paths', () => {
  const io = { ...fs };
  for (const key of ['openSync', 'statSync', 'readdirSync', 'readFileSync', 'mkdirSync', 'writeFileSync', 'renameSync']) io[key] = (...args) => {
    expect(String(args[0]).startsWith(env.WE_CORONER_HANDOFF)).toBe(false); return fs[key](...args);
  };
  const { metrics } = coroner.runCoroner([`--since=${since}`, `--until=${until}`, '--json', '--no-save'], { env, home: root, now: until, io });
  expect(Object.keys(metrics)).toEqual(['window', 'errorRates', 'frictions', 'buildOutcomes', 'sessions', 'gate', 'admission', 'denials', 'loops', 'verifyDaemon', 'topPrs', 'refusalByPr', 'refusalReasons', 'truncation', 'sources']);
});
it('T12 uses seven ET calendar days with exclusive midnight, DST lengths and partial last day', () => {
  const noon = weekly('2026-12-10T17:00:00Z').metrics;
  expect(noon.days.map(x => x.day)).toEqual(['2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10']);
  expect(noon.days[6]).toMatchObject({ partial: true, until: '2026-12-10T17:00:00.000Z' });
  events([row('R-STEP', 0, 'PASS', '2026-12-09T04:59:00Z')]);
  const midnight = weekly('2026-12-10T05:00:00Z').metrics;
  expect(midnight.days[6]).toMatchObject({ day: '2026-12-09', partial: false });
  expect(midnight.days.find(x => x.day === '2026-12-08').builds.total).toBe(1);
  for (const [end, day, hours] of [['2026-03-10T04:00:00Z', '2026-03-08', 23], ['2026-11-03T05:00:00Z', '2026-11-01', 25]]) {
    const d = weekly(end).metrics.days.find(x => x.day === day);
    expect((Date.parse(d.until) - Date.parse(d.since)) / 3600000).toBe(hours);
  }
  expect(() => weekly(until, [`--since=${since}`])).toThrow(/usage/i);
});
it('T13 handles missing evidence, rejects invalid modes and warns on bounded partial tails', () => {
  const empty = run().metrics;
  expect(empty.sources.workers).toMatchObject({ found: false, lines: 0 }); expect(empty.sources.buildEvents).toMatchObject({ found: false, lines: 0 });
  expect(empty.supervision.builds.total).toBe(0);
  for (const args of [['--weekly'], ['--since=last']]) expect(() => run(args)).toThrow(/usage/i);
  expect(() => run(['--until=bad'])).toThrow(/valid ISO/);
  expect(() => run(['--since=2027-01-01T00:00:00Z'])).toThrow(/valid ISO/);
  workers(['12-01 10:00 ET old', ...Array(20).fill('12-09 10:00 ET ROUND: N=2, live build 1')]);
  events([row('OLD', 0, 'PASS', '2026-12-01T15:00:00Z'), ...Array(20).fill(row())]);
  env.WE_CORONER_WORKERS_TAIL = '160'; env.WE_CORONER_BUILD_EVENTS_TAIL = '250';
  const m = run();
  for (const source of ['workers', 'buildEvents']) expect(m.metrics.sources[source]).toMatchObject({ truncated: true, coverage: 'partial' });
  const md = coroner.runCoroner(['--supervision', `--since=${since}`, `--until=${until}`, '--no-save'], { env, home: root, now: until }).output;
  expect(md.split('\n').slice(1, 5).join('\n')).toMatch(/WARNING.*partial/);
  expect(m.metrics.sources.workers.oldestAt).toBe('2026-12-09T15:00:00.000Z');
});
