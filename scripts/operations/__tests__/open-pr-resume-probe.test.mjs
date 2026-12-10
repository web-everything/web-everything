import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { advance, startRun } from '../engine.mjs';
import { createRegistry, op } from '../registry.mjs';
import { effect } from '../step-kinds.mjs';
import { applyPendingEffects } from '../effect-executor.mjs';
import { createMemoryRunStore } from '../run-store.mjs';
import { createPrLandRunner, createOpenPrSinks } from '../open-pr-io.mjs';
import * as openPr from '../open-pr.mjs';
import { findRawPushes } from '../../lib/push-gate-lint.mjs';

const sha = 'a'.repeat(40), ref = 'lane/x-1';
const row = { number: 101, state: 'OPEN', headRefName: ref, headRefOid: sha, baseRefName: 'main',
  isCrossRepository: false, author: { login: 'app/web-everything' }, url: 'https://example.test/pr/101', labels: [{ name: 'review:pending' }] };
let cwd;
beforeEach(() => { cwd = mkdtempSync(join(tmpdir(), 'resume-probe-')); vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-10T17:00:00Z')); });
afterEach(() => { vi.useRealTimers(); rmSync(cwd, { recursive: true, force: true }); });
function fixture(options = {}, patch = {}, type = 'open-pr.submit') {
  const argv = [`--ref=${ref}`, `--sha=${sha}`, '--base=main', '--park=review:pending', '--body-file=body.md'];
  const registry = createRegistry();
  registry.register(op('probe-fixture', { go: effect({ effects: () => [{ type, payload: { ref, argv }, idempotent: false }] }) }));
  const run = advance(startRun({ op: 'probe-fixture', id: 'probe-run', registry }), { registry });
  Object.assign(run.effects[0], { status: 'pending', attempts: 1, lastAttemptAt: '2026-12-10T16:45:00.000Z', error: 'HTTP 504 Gateway Timeout; lane ref is PUSHED', ...patch });
  const store = createMemoryRunStore(); store.write(run);
  const spawn = vi.fn(() => ({ status: 0, stdout: JSON.stringify({ reason: 'parked', pr: 777, reviewLabelApplied: true }) }));
  const { ghList: listing = () => '[]', ...runnerOptions } = options;
  const ghList = Object.hasOwn(options, 'ghList') && options.ghList === undefined ? undefined : vi.fn((args, opts) => args[0] === 'repo'
    ? 'web-everything/web-everything' : listing(args, opts));
  const gitRead = vi.fn(() => `${sha}\trefs/heads/${ref}\n`);
  const repoOf = vi.fn(() => 'web-everything/web-everything');
  const env = { PATH: 'fixture-path', GH_REPO: 'web-everything/web-everything' };
  const runner = createPrLandRunner({ cwd, env, spawn, ghList, gitRead, repoOf, now: () => Date.parse('2026-12-10T17:00:00Z'),
    prePrReview: ({ sha }) => ({ action: 'pass', sha }), canonicalAudit: ({ sha }) => ({ ok: true, sha }),
    loadSettings: () => ({ settings: { mode: 'enforce' } }), prepGate: () => ({ ok: true }),
    readPrepBody: () => 'body', dupBornAs: () => [], git: () => { throw new Error('unexpected git'); }, ...runnerOptions });
  return { run, store, spawn, ghList, gitRead, repoOf, env, runner,
    apply: () => applyPendingEffects(run, { store, sinks: createOpenPrSinks({ run: runner }) }) };
}
async function refuses(f, reason = /Resume probe:/) {
  const before = f.store.read(f.run.id);
  await expect(f.apply()).rejects.toThrow(reason);
  expect(f.store.read(f.run.id)).toEqual(before);
  expect(f.spawn).not.toHaveBeenCalled();
}
it('refuses unbound executed ref or repository before reading evidence or replaying', async () => {
  const valid = [`--ref=${ref}`, `--sha=${sha}`];
  const cases = [
    [`--ref=lane/other`, `--sha=${sha}`],
    [`--sha=${sha}`],
    [...valid, '--ref=lane/other'],
    [...valid, '--ref'],
    [...valid, '--repo=other-checkout'],
    [...valid, '--repo'],
    [...valid, '--remote=other'],
    [...valid, '--remote'],
    [...valid, '--sha'],
  ];
  for (const argv of cases) {
    const f = fixture({}, { payload: { ref, argv } });
    await refuses(f);
    expect(f.gitRead).not.toHaveBeenCalled();
    expect(f.ghList).not.toHaveBeenCalled();
    expect(f.repoOf).not.toHaveBeenCalled();
  }
});
it('pins resume Git command identity and rejects same-count push substitutions', () => {
  const file = 'scripts/operations/open-pr-io.mjs';
  const here = dirname(fileURLToPath(import.meta.url));
  const source = readFileSync(join(here, '../open-pr-io.mjs'), 'utf8');
  const entry = JSON.parse(readFileSync(join(here, '../../push-gate-allowlist.json'), 'utf8')).entries[file];
  expect(findRawPushes(source, file, entry.commands)).toHaveLength(entry.sites);
  const mutant = source.replace("['ls-remote', 'origin',", "['push', 'origin',");
  expect(mutant).not.toBe(source);
  expect(findRawPushes(mutant, file)).toHaveLength(entry.sites);
  expect(() => findRawPushes(mutant, file, entry.commands)).toThrow(/command.*not pinned/);
  expect(entry.commands).toEqual([['ls-remote']]);
});
it('T1 proves absence and replays exactly once, retaining the probe evidence', async () => {
  const f = fixture(); const out = await f.apply();
  expect(f.spawn).toHaveBeenCalledTimes(1);
  const argv = f.spawn.mock.calls[0][1];
  expect(argv).toEqual(expect.arrayContaining([`--sha=${sha}`, '--park=review:pending']));
  expect(argv).not.toContain('--check'); expect(argv).not.toContain('--dry-run');
  const note = 'no PR on lane/x-1 in any state; replaying aaaaaaa';
  expect(out.run.effects[0]).toMatchObject({ status: 'applied', attempts: 2, result: { pr: 777 },
    resumeProbe: { status: 'failed', note, at: '2026-12-10T17:00:00.000Z' } });
  expect(out.probed).toEqual([{ key: f.run.effects[0].key, status: 'failed', note }]);
});
it.each([
  ['T2 labelled', row], ['T2b unlabelled', { ...row, labels: [] }],
  ...['no-wait', 'label-on-green', 'land'].map(mode => [`T2c ${mode}`, { ...row, mode }]),
  ['T3 multiple', [row, { ...row, number: 102 }]],
  ...['someone-else', 'web-everything[bot]', 'WEB-EVERYTHING'].map(login => [`T4 ${login}`, { ...row, author: { login } }]),
  ...['CLOSED', 'MERGED'].map(state => [`T5 ${state}`, { ...row, state }]),
  ['T5 cross repo', { ...row, isCrossRepository: true }], ['T5 base', { ...row, baseRefName: 'develop' }],
  ['T5 other sha', { ...row, headRefOid: 'b'.repeat(40) }],
  ['T5 mixed sha', [row, { ...row, number: 102, headRefOid: 'b'.repeat(40) }]],
  ['T5 closed advanced', { ...row, state: 'CLOSED', headRefOid: 'b'.repeat(40) }],
  ['T6 off-head', { ...row, headRefName: 'lane/other' }],
  ...[null, 'bad', [], { ...row, number: undefined }, { ...row, number: 0 }, { ...row, number: '101' },
    { ...row, state: 'open' }, { ...row, headRefOid: 'aaaaaaa' }, { ...row, author: undefined },
    { ...row, labels: undefined }].map((r, i) => [`T6 malformed ${i}`, r]),
])('%s refuses every existing or malformed row unchanged', async (_name, rows) => {
  await refuses(fixture({ ghList: () => JSON.stringify(Array.isArray(rows) && rows.length ? rows : [rows]) }));
});
it.each(['feature/x', 'lane/', 'lane/x..y', 'lane/x*', 'lane/x\nother', 'lane/x.lock'])('T6 invalid ref %j reads nothing', async badRef => {
  const f = fixture({}, { payload: { ref: badRef, argv: [`--ref=${badRef}`, `--sha=${sha}`] } });
  await refuses(f); expect(f.gitRead).not.toHaveBeenCalled(); expect(f.ghList).not.toHaveBeenCalled();
});
it.each([[[]], [['--sha=aaaaaaa']]])('T6 incomplete sha reads nothing %j', async args => {
  const f = fixture({}, { payload: { ref, argv: [`--ref=${ref}`, ...args] } });
  await refuses(f); expect(f.gitRead).not.toHaveBeenCalled(); expect(f.ghList).not.toHaveBeenCalled();
});
it.each(['--dry-run', '--check'])('T6b %s never opens a PR', async flag => {
  const f = fixture(); f.run.effects[0].payload.argv.push(flag); f.store.write(f.run);
  await refuses(f, /request never opens a PR/); expect(f.gitRead).not.toHaveBeenCalled(); expect(f.ghList).not.toHaveBeenCalled();
});
it.each([() => '', () => { throw new Error('repo unavailable'); }])('T6 repo missing refuses before gh', async repoOf => {
  const f = fixture({ repoOf }); await refuses(f); expect(f.ghList).not.toHaveBeenCalled();
});
it.each([
  ['HTTP 503', { ghList: () => { throw new Error('HTTP 503'); } }],
  ['timeout', { ghList: () => { throw new Error('timeout'); } }],
  ['JSON', { ghList: () => 'not json' }], ['not a listing', { ghList: () => '{}' }],
  ['truncated', { ghList: () => JSON.stringify(Array(50).fill(row)) }],
  ['git error', { gitRead: () => { throw new Error('git error'); } }],
  ...['', `${sha} refs/heads/${ref}\n${sha} refs/heads/${ref}`, `${'b'.repeat(40)} refs/heads/${ref}`,
    `${sha} refs/heads/lane/other`].map(s => ['remote tip', { gitRead: () => s }]),
  ['credentials', { env: undefined, resolveEnv: () => { throw new Error('credentials'); } }],
])('T7 %s stays unknown', async (reason, opts) => { await refuses(fixture(opts), new RegExp(reason)); });
it('T10 uses the clone repo, exact non-search argv, cwd and credential env', async () => {
  const f = fixture(); await f.apply();
  expect(f.repoOf).toHaveBeenCalledWith(cwd);
  expect(f.ghList).toHaveBeenNthCalledWith(1, ['repo', 'view', '--json', 'nameWithOwner', '-q', '.nameWithOwner'],
    expect.objectContaining({ cwd, env: f.env, timeout: 60_000 }));
  expect(f.gitRead).toHaveBeenCalledWith('git', ['ls-remote', 'origin', `refs/heads/${ref}`], expect.objectContaining({ cwd, env: f.env, timeout: 60_000, maxBuffer: 1024 * 1024 }));
  expect(f.ghList).toHaveBeenCalledWith(['pr', 'list', '--repo', 'web-everything/web-everything', '--head', ref,
    '--state', 'all', '--limit', '50', '--json', 'number,state,headRefName,headRefOid,baseRefName,isCrossRepository,author,url,labels'],
  expect.objectContaining({ cwd, env: f.env, timeout: 60_000 }));
});
it('T12 rehearsal never falls through to host readers', async () => {
  await refuses(fixture({ ghList: undefined, gitRead: undefined, repoOf: undefined }), /no probe in rehearsal/);
});
it('T12 historical payload needs no infra store', async () => {
  const historicalRef = 'lane/lane-provision-private-creds-we-1', historicalSha = '3eca9feb1ce724564447f0caa871c5b3f1d23d09';
  const f = fixture({ gitRead: () => `${historicalSha} refs/heads/${historicalRef}` },
    { payload: { ref: historicalRef, argv: [`--ref=${historicalRef}`, `--sha=${historicalSha}`, '--base=main', '--park=review:pending', '--body-file=body.md'] } });
  const out = await f.apply(); expect(out.run.effects[0].resumeProbe.note).toContain('replaying 3eca9fe');
  expect(f.ghList.mock.calls.find(([args]) => args[0] === 'pr')[0]).toContain(historicalRef);
});
it.each([null, '', '   '])('T13 unfinished attempt %j makes zero reads', async error => {
  const f = fixture({}, { error }); await refuses(f, /attempt not proven finished/);
  expect(f.gitRead).not.toHaveBeenCalled(); expect(f.ghList).not.toHaveBeenCalled(); expect(f.repoOf).not.toHaveBeenCalled();
});
it.each([undefined, null, '', 'invalid', '2026-12-10', '2026-12-10T16:55:00Z', '2026-12-10T17:01:00Z'])('T13b unsettled attempt %j refuses with zero reads', async lastAttemptAt => {
  const f = fixture({}, { lastAttemptAt });
  await refuses(f, /attempt not settled/);
  expect(f.gitRead).not.toHaveBeenCalled(); expect(f.ghList).not.toHaveBeenCalled(); expect(f.repoOf).not.toHaveBeenCalled();
});
it.each(['other/repo', '', 'throws'])('T14 gh target %j refuses before listing', async answer => {
  const f = fixture();
  f.ghList.mockImplementation(args => {
    if (args[0] !== 'repo') return '[]';
    if (answer === 'throws') throw new Error('repo view failed');
    return answer;
  });
  await refuses(f, /gh target repo differs from origin; resolve by hand/);
  expect(f.ghList).toHaveBeenCalledTimes(1);
  expect(f.ghList.mock.calls[0][0][0]).toBe('repo');
});
it('pure decision exposes only absence as replayable', () => {
  expect(openPr.decideResumeProbe({ rows: [], ref, sha })).toMatchObject({ status: 'failed' });
  expect(openPr.decideResumeProbe({ rows: [row], ref, sha })).toMatchObject({ status: 'unknown' });
});
it.each([undefined, { status: 'maybe' }, { status: 'failed' }, { status: 'failed', note: '' },
  { status: 'applied', result: 'x' }, { status: 'applied', result: [] }, { status: 'applied', result: null },
  new Error('probe error')])('T11 invalid answer %j preserves the record', async answer => {
  const f = fixture({}, {}, 't.x'); const before = f.store.read(f.run.id);
  const sink = vi.fn(); sink.resolveUnknown = () => { if (answer instanceof Error) throw answer; return answer; };
  await expect(applyPendingEffects(f.run, { store: f.store, sinks: { 't.x': sink } })).rejects.toThrow(/Resume probe:/);
  expect(f.store.read(f.run.id)).toEqual(before); expect(sink).not.toHaveBeenCalled();
});
it('T11 absent hook preserves exact refusal and caps appended reasons', async () => {
  const f = fixture({}, {}, 't.x'), sink = vi.fn();
  let original; try { await applyPendingEffects(f.run, { store: f.store, sinks: { 't.x': sink } }); } catch (e) { original = e.message; }
  expect(original).toBe(`operations: effect ${f.run.effects[0].key} (t.x) was attempted and its outcome is UNKNOWN — it is not declared idempotent, so replaying it could double-apply. Refusing. Resolve it by hand (mark the entry \`applied\` or \`failed\` on the run record) and re-run.`);
  sink.resolveUnknown = () => ({ status: 'unknown', reason: 'x'.repeat(400) });
  await expect(applyPendingEffects(f.run, { store: f.store, sinks: { 't.x': sink } })).rejects.toThrow(original + ' Resume probe: ' + 'x'.repeat(300) + '.');
});
it('T11 applied hook settles without invoking sink and reports applied, not skipped', async () => {
  const f = fixture({}, {}, 't.x'), sink = vi.fn();
  sink.resolveUnknown = vi.fn(() => ({ status: 'applied', result: { pr: 101, detail: 'proven' } }));
  const out = await applyPendingEffects(f.run, { store: f.store, sinks: { 't.x': sink } });
  const key = f.run.effects[0].key;
  expect(sink.resolveUnknown).toHaveBeenCalledWith(f.run.effects[0], { key, runId: f.run.id, type: 't.x' });
  expect(sink).not.toHaveBeenCalled(); expect(out.applied).toEqual([key]); expect(out.skipped).toEqual([]);
  expect(out.probed).toEqual([{ key, status: 'applied', note: 'proven' }]);
  expect(out.run.effects[0]).toMatchObject({ status: 'applied', error: null, result: { pr: 101 }, resumeProbe: { status: 'applied', note: 'proven' } });
});
it.each([
  { status: 'declared' }, { status: 'failed' }, { status: 'applied' }, { status: 'refused', error: 'SELF-CLEAR REFUSED' },
  { status: 'pending', idempotent: true }, { status: 'in-flight', dispatch: true, handle: 'job:123' },
  { status: 'in-flight', dispatch: true, handle: null }, { status: 'in-flight', dispatch: true, handle: null, idempotent: true },
  { status: 'pending', proven: true },
])('T11 excluded entry %j never probes', async ({ proven, ...patch }) => {
  const f = fixture({}, patch, 't.x'), sink = vi.fn(() => ({ ok: true })); sink.resolveUnknown = vi.fn();
  if (proven) sink.provablyNotApplied = () => true;
  try { await applyPendingEffects(f.run, { store: f.store, sinks: { 't.x': sink } }); }
  catch (e) { expect(patch.status).toBe('in-flight'); expect(e.message).toContain('NO handle'); }
  expect(sink.resolveUnknown).not.toHaveBeenCalled();
});
