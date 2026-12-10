import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { advance, startRun } from '../engine.mjs';
import { createRegistry, op } from '../registry.mjs';
import { effect } from '../step-kinds.mjs';
import { createMemoryRunStore } from '../run-store.mjs';
import { applyPendingEffects } from '../effect-executor.mjs';
import { createOpenPrSinks, createPrLandRunner } from '../open-pr-io.mjs';
import * as declaration from '../open-pr.mjs';

const sha = 'a'.repeat(40), ref = 'lane/x-1', at = '2026-12-10T17:00:00.000Z';
const trusted = ['web-everything', 'web-everything[bot]'];
const row = (patch = {}) => ({ number: 101, state: 'OPEN', headRefName: ref, headRefOid: sha,
  baseRefName: 'main', isCrossRepository: false, author: { login: 'app/web-everything' },
  url: 'https://example.test/pr/101', labels: [{ name: 'review:pending' }], ...patch });
let cwd;
beforeEach(() => { cwd = mkdtempSync(join(tmpdir(), 'resume-probe-')); vi.useFakeTimers(); vi.setSystemTime(at); });
afterEach(() => { vi.useRealTimers(); rmSync(cwd, { recursive: true, force: true }); });
function fixture(options = {}) {
  const payload = { ref, mode: 'park', argv: [`--ref=${ref}`, `--sha=${sha}`, '--base=main', '--park=review:pending'], ...options.payload };
  const registry = createRegistry();
  registry.register(op('probe', { submit: effect({ effects: () => [{ type: 'open-pr.submit', payload, idempotent: false }] }) }));
  const run = advance(startRun({ op: 'probe', id: 'probe-run', registry }), { registry });
  Object.assign(run.effects[0], { status: 'pending', attempts: 1, error: 'HTTP 504; lane ref is PUSHED; outcome UNKNOWN', ...options.entry });
  const store = createMemoryRunStore(); store.write(run);
  const spawn = vi.fn(() => ({ status: 0, stdout: JSON.stringify({ pr: 777, parked: 'review:pending' }) }));
  const ghList = vi.fn(() => JSON.stringify(options.rows ?? []));
  const gitRead = vi.fn((_cmd, _args, _opts) => `${sha}\trefs/heads/${payload.ref}\n`);
  const repoOf = vi.fn(() => 'web-everything/web-everything');
  const env = { PROBE_FIXTURE: 'yes' };
  const runner = createPrLandRunner({ cwd, env, spawn, ghList, gitRead, repoOf, trusted,
    prePrReview: ({ sha }) => ({ action: 'pass', sha }), canonicalAudit: ({ sha }) => ({ ok: true, sha }),
    prepGate: () => ({ ok: true }), readPrepBody: () => 'body', dupBornAs: () => [],
    loadSettings: () => ({ settings: { mode: 'enforce' } }), git: () => { throw new Error('unexpected git'); },
    ...options.io });
  const sinks = createOpenPrSinks({ run: runner });
  return { run, store, spawn, ghList, gitRead, repoOf, env, runner, sinks,
    apply: () => applyPendingEffects(run, { store, sinks }) };
}
async function refused(f, reason) {
  await expect(f.apply()).rejects.toThrow(reason);
  expect(f.store.read(f.run.id)).toEqual(f.run);
  expect(f.spawn).not.toHaveBeenCalled();
}
it('T1: absence in all states replays once with the original write argv and durable probe', async () => {
  const f = fixture(), out = await f.apply();
  expect(f.spawn).toHaveBeenCalledTimes(1);
  const argv = f.spawn.mock.calls[0][1];
  expect(argv).toContain(`--sha=${sha}`); expect(argv).toContain('--park=review:pending');
  expect(argv).not.toContain('--check'); expect(argv).not.toContain('--dry-run');
  expect(out.run.effects[0]).toMatchObject({ status: 'applied', attempts: 2, result: { pr: 777 },
    resumeProbe: { status: 'failed', note: 'no PR on lane/x-1 in any state; replaying aaaaaaa', at } });
  expect(out.probed).toEqual([{ key: f.run.effects[0].key, status: 'failed', note: 'no PR on lane/x-1 in any state; replaying aaaaaaa' }]);
});
it('T2: adopts exactly one trusted PR, reports applied, and repeated resume does nothing', async () => {
  const f = fixture({ rows: [row()] }), out = await f.apply(), entry = out.run.effects[0];
  expect(f.spawn).not.toHaveBeenCalled();
  expect(entry).toMatchObject({ status: 'applied', attempts: 1, error: null, result: { outcome: 'opened', reason: 'adopted-on-resume', pr: 101 }, resumeProbe: { status: 'applied', at } });
  expect(out.applied).toEqual([entry.key]); expect(out.skipped).toEqual([]);
  expect(out.probed).toEqual([{ key: entry.key, status: 'applied', note: entry.result.detail }]);
  expect(declaration.extractSubmitResult({ findings: { submit: { effects: [entry] } } }).pr).toBe(101);
  const again = await applyPendingEffects(out.run, { store: f.store, sinks: f.sinks });
  expect(again.run).toEqual(out.run); expect(again.probed).toEqual([]); expect(f.ghList).toHaveBeenCalledTimes(1);
});
it('T2b: a missing park label is reported as failed with an operator fix', async () => {
  const out = await fixture({ rows: [row({ labels: [] })] }).apply();
  expect(out.run.effects[0].result).toMatchObject({ labelStep: 'missing', reviewLabel: 'review:pending' });
  expect(declaration.describeSubmit(out.run.effects[0].result)).toMatchObject({ failed: true, line: expect.stringContaining('gh pr edit 101') });
});
it.each(['no-wait', 'label-on-green', 'land'])('T2c: %s adoption defers later steps', async mode => {
  const out = await fixture({ rows: [row()], payload: { mode } }).apply();
  expect(out.run.effects[0].result.labelStep).toBe('deferred');
});
it('T3: two PRs refuse unchanged and name both numbers', async () => {
  const f = fixture({ rows: [row(), row({ number: 102 })] });
  await refused(f, /outcome is UNKNOWN.*Resume probe:.*101.*102/);
});
it('T4: an untrusted author refuses', async () => { await refused(fixture({ rows: [row({ author: { login: 'someone-else' } })] }), /Resume probe:.*someone-else/); });
it.each(['web-everything[bot]', 'WEB-EVERYTHING', 'app/web-everything'])('T4: trusts %s', async login => {
  expect((await fixture({ rows: [row({ author: { login } })] }).apply()).applied).toHaveLength(1);
});
it.each([
  [row({ state: 'CLOSED' })], [row({ state: 'MERGED' })], [row({ isCrossRepository: true })],
  [row({ baseRefName: 'develop' })], [row({ headRefOid: 'b'.repeat(40) })],
  [row(), row({ number: 102, headRefOid: 'b'.repeat(40) })], [row({ state: 'CLOSED', headRefOid: 'b'.repeat(40) })],
])('T5: ambiguous or conflicting rows refuse: %j', async (...rows) => { await refused(fixture({ rows }), /Resume probe:/); });
it.each([null, 'row', [], row({ number: undefined }), row({ number: 0 }), row({ number: '101' }),
  row({ state: 'open' }), row({ headRefOid: 'aaaaaaa' }), row({ author: undefined }), row({ labels: undefined }),
  row({ headRefName: null }), row({ baseRefName: null }), row({ isCrossRepository: undefined }), row({ author: { login: '' } }),
])('T6: malformed row refuses rather than disappearing: %j', async bad => { await refused(fixture({ rows: [bad] }), /Resume probe:.*malformed/); });
it.each([{ ref: 'feature/x' }, { argv: [] }, { argv: ['--sha=aaaaaaa'] }])('T6: invalid payload has zero reads: %j', async payload => {
  const f = fixture({ payload }); await refused(f, /Resume probe:/);
  expect(f.ghList).not.toHaveBeenCalled(); expect(f.gitRead).not.toHaveBeenCalled();
});
it.each([() => { throw new Error('repo unreadable'); }, () => ''])('T6: unavailable repo refuses before gh', async repoOf => {
  const f = fixture({ io: { repoOf } }); await refused(f, /Resume probe:/); expect(f.ghList).not.toHaveBeenCalled();
});
it.each([`--ref=lane/other`, undefined])('T6: argv ref %s must match payload ref before any read', async refArg => {
  const f = fixture({ rows: [row()], payload: { argv: [refArg, `--sha=${sha}`].filter(Boolean) } });
  await refused(f, /Resume probe:.*ref/);
  expect(f.gitRead).not.toHaveBeenCalled(); expect(f.ghList).not.toHaveBeenCalled();
  expect(f.repoOf).not.toHaveBeenCalled();
});
it.each(['--dry-run', '--check'])('T6b: %s never opens a PR and must not probe', async flag => {
  const f = fixture({ rows: [row()], payload: { argv: [`--sha=${sha}`, flag] } });
  await refused(f, /request never opens a PR/); expect(f.ghList).not.toHaveBeenCalled(); expect(f.gitRead).not.toHaveBeenCalled();
});
it.each([
  [() => { throw new Error('HTTP 503'); }, /HTTP 503/], [() => { throw new Error('timeout'); }, /timeout/],
  [() => 'not json', /Resume probe:/], [() => '{}', /not a listing/],
  [() => JSON.stringify(Array.from({ length: 50 }, () => row())), /listing may be truncated/],
])('T7: GitHub errors and incomplete evidence stay refused', async (ghList, reason) => { await refused(fixture({ io: { ghList } }), reason); });
it.each([() => { throw new Error('git unavailable'); }, () => '', () => `${sha}\trefs/heads/${ref}\n${sha}\trefs/heads/${ref}`, () => `${'b'.repeat(40)}\trefs/heads/${ref}`])('T7: unproven remote tip refuses before gh', async gitRead => {
  const f = fixture({ io: { gitRead } }); await refused(f, /Resume probe:/); expect(f.ghList).not.toHaveBeenCalled();
});
it('T7: unavailable credentials refuse before reads', async () => {
  const f = fixture({ io: { env: undefined, resolveEnv: () => { throw new Error('credentials unavailable'); } } });
  await refused(f, /credentials unavailable/); expect(f.gitRead).not.toHaveBeenCalled(); expect(f.ghList).not.toHaveBeenCalled();
});
it('T10: probe scopes listing to the clone repo, head, cwd and credential env', async () => {
  const f = fixture(); await f.apply();
  expect(f.repoOf).toHaveBeenCalledWith(cwd);
  expect(f.gitRead).toHaveBeenCalledWith('git', ['ls-remote', 'origin', `refs/heads/${ref}`], expect.objectContaining({ cwd, env: f.env }));
  expect(f.ghList).toHaveBeenCalledWith(['pr', 'list', '--repo', 'web-everything/web-everything', '--head', ref, '--state', 'all', '--limit', '50', '--json', 'number,state,headRefName,headRefOid,baseRefName,isCrossRepository,author,url,labels'], expect.objectContaining({ cwd, env: f.env, timeout: 60_000, maxBuffer: expect.any(Number) }));
});
it('T10b: git reader receives literal executable, argv and bounded options without a shell', async () => {
  const f = fixture(); await f.apply();
  expect(f.gitRead).toHaveBeenCalledTimes(1);
  expect(f.gitRead).toHaveBeenCalledWith('git', ['ls-remote', 'origin', `refs/heads/${ref}`],
    { cwd, env: f.env, encoding: 'utf8', timeout: 60_000, maxBuffer: 8 * 1024 * 1024 });
});
it.each([undefined, { status: 'maybe' }, { status: 'failed' }, { status: 'failed', note: '' }, { status: 'applied', result: 'x' }, { status: 'applied', result: [] }])('T11: invalid hook answer refuses without mutation: %j', async answer => {
  const f = fixture(); f.sinks['open-pr.submit'] = Object.assign(vi.fn(), { resolveUnknown: vi.fn(() => answer) });
  await refused(f, /outcome is UNKNOWN.*Resume probe:/);
});
it('T11: absent hook preserves exact refusal and thrown reason is bounded', async () => {
  const f = fixture(); f.sinks['open-pr.submit'] = vi.fn();
  const message = `operations: effect ${f.run.effects[0].key} (open-pr.submit) was attempted and its outcome is UNKNOWN — it is not declared idempotent, so replaying it could double-apply. Refusing. Resolve it by hand (mark the entry \`applied\` or \`failed\` on the run record) and re-run.`;
  await expect(f.apply()).rejects.toThrow(message);
  f.sinks['open-pr.submit'].resolveUnknown = () => { throw new Error('x'.repeat(400)); };
  await expect(f.apply()).rejects.toThrow(message + ' Resume probe: ' + 'x'.repeat(300) + '.');
  expect(f.store.read(f.run.id)).toEqual(f.run);
});
it.each([
  { status: 'declared' }, { status: 'failed' }, { status: 'applied' },
  { status: 'refused', error: 'SELF-CLEAR REFUSED', notApplied: true },
  { status: 'pending', idempotent: true }, { status: 'in-flight', handle: 'job-1' },
  { status: 'in-flight', idempotent: true }, { status: 'in-flight', idempotent: false },
])('T11: hook is never called outside unknown non-idempotent pending: %j', async entry => {
  const f = fixture({ entry }), sink = Object.assign(vi.fn(() => ({})), { resolveUnknown: vi.fn() });
  f.sinks['open-pr.submit'] = sink;
  if (entry.status === 'in-flight' && entry.idempotent === false) await expect(f.apply()).rejects.toThrow(/NO handle/);
  else await f.apply();
  expect(sink.resolveUnknown).not.toHaveBeenCalled();
});
it('T11: provablyNotApplied wins over the new hook', async () => {
  const f = fixture(), sink = Object.assign(vi.fn(() => ({})), { provablyNotApplied: () => true, resolveUnknown: vi.fn() });
  f.sinks['open-pr.submit'] = sink; await f.apply(); expect(sink).toHaveBeenCalledTimes(1); expect(sink.resolveUnknown).not.toHaveBeenCalled();
});
it('T12: rehearsal without explicit readers never reads the host', async () => {
  const f = fixture({ io: { ghList: undefined, gitRead: undefined, repoOf: undefined, trusted: undefined } });
  await refused(f, /no probe in rehearsal/);
});
it('T12: legacy UNKNOWN payload needs no infra-blocked store', async () => {
  const pin = '3eca9feb1ce724564447f0caa871c5b3f1d23d09', head = 'lane/lane-provision-private-creds-we-1';
  const f = fixture({ payload: { ref: head, argv: [`--ref=${head}`, `--sha=${pin}`, '--base=main', '--park=review:pending'] },
    io: { gitRead: () => `${pin}\trefs/heads/${head}\n` } });
  const out = await f.apply();
  expect(out.run.effects[0].resumeProbe.note).toBe(`no PR on ${head} in any state; replaying 3eca9fe`);
  expect(f.ghList.mock.calls[0][0]).toContain('web-everything/web-everything');
  expect(f.spawn.mock.calls[0][1]).toEqual(expect.arrayContaining([`--sha=${pin}`, '--base=main', '--park=review:pending']));
});
it('pure decision refuses non-listings and invalid identity before interpreting absence', () => {
  const decide = options => declaration.decideResumeProbe({ rows: [], ref, sha, base: 'main', mode: 'park', parkLabel: 'review:pending', trusted, ...options });
  expect(decide({ rows: {} })).toMatchObject({ status: 'unknown' });
  expect(decide({ ref: 'feature/x' })).toMatchObject({ status: 'unknown' });
  expect(decide({ sha: 'short' })).toMatchObject({ status: 'unknown' });
});
