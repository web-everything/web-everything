// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { advance, startRun } from '../engine.mjs';
import { createRegistry, op } from '../registry.mjs';
import { effect } from '../step-kinds.mjs';
import { applyPendingEffects } from '../effect-executor.mjs';
import { createMemoryRunStore } from '../run-store.mjs';
import * as pure from '../open-pr.mjs';
import { createOpenPrSinks, createPrLandRunner } from '../open-pr-io.mjs';
import { findRawPushes } from '../../lib/push-gate-lint.mjs';

it('pins the resume Git command and rejects a same-count mutating replacement', () => {
  const filename = 'scripts/operations/open-pr-io.mjs';
  const source = readFileSync(new URL('../open-pr-io.mjs', import.meta.url), 'utf8');
  const entry = JSON.parse(readFileSync(new URL('../../push-gate-allowlist.json', import.meta.url), 'utf8')).entries[filename];
  expect(entry.commands).toEqual([['ls-remote']]);
  expect(findRawPushes(source, filename, entry.commands)).toHaveLength(entry.sites);
  const mutated = source.replace(/execFileSync\('git', (?:args|\['ls-remote', 'origin', args\[2\]\])/, "execFileSync('git', ['update-ref', 'refs/heads/victim', args[2]]");
  expect(mutated).not.toBe(source);
  expect(findRawPushes(mutated, filename)).toHaveLength(entry.sites);
  expect(() => findRawPushes(mutated, filename, entry.commands)).toThrow(/not pinned/);
});

const sha = 'a'.repeat(40), ref = 'lane/x-1', repo = 'web-everything/web-everything';
const now = Date.parse('2026-12-10T18:00:00.000Z');
let cwd;
beforeEach(() => { cwd = mkdtempSync(join(tmpdir(), 'resume-probe-')); vi.useFakeTimers(); vi.setSystemTime(now); });
afterEach(() => { vi.useRealTimers(); rmSync(cwd, { recursive: true, force: true }); });
const row = (over = {}) => ({ number: 101, state: 'OPEN', headRefName: ref, headRefOid: sha,
  baseRefName: 'main', isCrossRepository: false, author: { login: 'app/web-everything' },
  url: 'https://example.invalid/pr/101', labels: [{ name: 'review:pending' }], ...over });
function fixture(options = {}, patch = {}, count = 1) {
  const payload = { ref, mode: 'park', argv: [`--ref=${ref}`, '--base=main', `--sha=${sha}`,
    '--park=review:pending', `--body-file=${join(cwd, 'body.md')}`] };
  const registry = createRegistry();
  registry.register(op('probe-fixture', { submit: effect({ effects: () => Array.from({ length: count }, () =>
    ({ type: 'open-pr.submit', idempotent: false, payload })) }) }));
  const run = advance(startRun({ op: 'probe-fixture', id: 'probe-fixture', registry }), { registry });
  run.effects = run.effects.map(e => ({ ...e, status: 'pending', attempts: 1, error: 'HTTP 504; ref is PUSHED',
    lastAttemptAt: new Date(now - 16 * 60_000).toISOString(), ...patch }));
  const spawn = vi.fn(() => ({ status: 0, stdout: JSON.stringify({ outcome: 'opened', pr: 777 }) }));
  const ghList = vi.fn(args => args[0] === 'repo' ? repo : '[]');
  const gitRead = vi.fn(() => `${sha}\trefs/heads/${ref}\n`);
  const repoOf = vi.fn(() => repo), env = { GH_REPO: repo };
  const runner = createPrLandRunner({ spawn, cwd, env, ghList, gitRead, repoOf, now: () => now,
    prePrReview: ({ sha }) => ({ action: 'pass', sha }), canonicalAudit: ({ sha }) => ({ ok: true, sha }),
    prepGate: () => ({ ok: true }), readPrepBody: () => 'body', dupBornAs: () => [],
    loadSettings: () => ({ settings: { mode: 'enforce' } }), git: () => { throw new Error('unexpected git'); }, ...options });
  const memory = createMemoryRunStore(); memory.write(run);
  const store = { ...memory, write: vi.fn(memory.write) };
  const sinks = createOpenPrSinks({ run: runner });
  return { run, store, spawn, ghList, gitRead, repoOf, env, runner, sinks,
    apply: () => applyPendingEffects(run, { sinks, store }) };
}
async function refuses(f, reason = /outcome is UNKNOWN.*Resume probe:/s) {
  const before = structuredClone(f.run);
  await expect(f.apply()).rejects.toThrow(reason);
  expect(f.run).toEqual(before); expect(f.store.read(f.run.id)).toEqual(before);
  expect(f.store.write).not.toHaveBeenCalled(); expect(f.spawn).not.toHaveBeenCalled();
}
it('refuses repo and remote overrides before reads, preserving UNKNOWN and the record', async () => {
  for (const override of [['--repo=../other'], ['--repo', '../other'], ['--remote=other'], ['--remote', 'other'],
    ['--repo='], ['--remote='], ['--repo=' + cwd], ['--remote=origin']]) {
    const f = fixture();
    f.run.effects[0].payload.argv.push(...override);
    f.store.write(f.run); f.store.write.mockClear();
    await refuses(f, /replay target override.*resolve by hand/);
    expect(f.repoOf).not.toHaveBeenCalled(); expect(f.gitRead).not.toHaveBeenCalled();
    expect(f.ghList).not.toHaveBeenCalled();
  }
});
it('T1 replays only proven absence, retaining probe evidence and exact write argv', async () => {
  const f = fixture(), out = await f.apply(), entry = out.run.effects[0];
  expect(f.spawn).toHaveBeenCalledTimes(1);
  expect(f.spawn.mock.calls[0][1]).toEqual(expect.arrayContaining([`--sha=${sha}`, '--park=review:pending']));
  expect(f.spawn.mock.calls[0][1]).not.toEqual(expect.arrayContaining(['--check']));
  expect(f.spawn.mock.calls[0][1]).not.toContain('--dry-run');
  expect(entry).toMatchObject({ status: 'applied', attempts: 2, result: { pr: 777 },
    resumeProbe: { status: 'failed', note: `no PR on ${ref} in any state; replaying aaaaaaa` } });
  expect(out.probed).toEqual([{ key: entry.key, status: 'failed', note: entry.resumeProbe.note }]);
});
it.each([
  ['T2 open trusted', [row()]], ['T2b missing label', [row({ labels: [] })]],
  ...['no-wait', 'label-on-green', 'land'].map(mode => [`T2c ${mode}`, [row()], mode]),
  ['T3 two PRs', [row(), row({ number: 102 })]],
  ...['someone-else', 'web-everything[bot]', 'WEB-EVERYTHING'].map(login => ['T4 ' + login, [row({ author: { login } })]]),
  ...[{ state: 'CLOSED' }, { state: 'MERGED' }, { isCrossRepository: true }, { baseRefName: 'develop' },
    { headRefOid: 'b'.repeat(40) }, { state: 'CLOSED', headRefOid: 'b'.repeat(40) }].map(over => ['T5 ' + JSON.stringify(over), [row(over)]]),
  ['T5 mixed sha', [row(), row({ headRefOid: 'b'.repeat(40) })]],
  ...[null, 'row', [], row({ number: undefined }), row({ number: 0 }), row({ number: '101' }), row({ state: 'open' }),
    row({ headRefOid: 'aaaaaaa' }), row({ author: undefined }), row({ labels: undefined }),
    row({ headRefName: 'lane/other' })].map(r => ['T6 malformed/off-head ' + JSON.stringify(r), [r]]),
])('%s refuses every existing or malformed row without writes', async (_name, rows, mode) => {
  const f = fixture({ ghList: args => args[0] === 'repo' ? repo : JSON.stringify(rows) });
  if (mode) f.run.effects[0].payload.mode = mode;
  f.store.write(f.run); f.store.write.mockClear();
  await refuses(f);
});
it.each(['--dry-run', '--check', '--sha=aaaaaaa', 'missing-sha', 'feature/x', 'lane/x\n'])('T6/T6b rejects payload %s before reads', async flag => {
  const f = fixture(), e = f.run.effects[0];
  if (flag.startsWith('--sha') || flag === 'missing-sha') e.payload.argv = e.payload.argv.filter(a => !a.startsWith('--sha='));
  if (flag !== 'missing-sha') e.payload.argv.push(flag);
  if (flag.includes('/')) e.payload.ref = flag;
  f.store.write(f.run); f.store.write.mockClear();
  await refuses(f, flag === '--check' || flag === '--dry-run' ? /request never opens a PR/ : undefined);
  expect(f.gitRead).not.toHaveBeenCalled(); expect(f.ghList).not.toHaveBeenCalled();
});
it.each([
  ['mismatched ref', ['--ref=lane/other'], [`--sha=${sha}`]],
  ['missing ref', [], [`--sha=${sha}`]],
  ['duplicate ref', [`--ref=${ref}`, `--ref=${ref}`], [`--sha=${sha}`]],
  ['conflicting ref', [`--ref=${ref}`, '--ref=lane/other'], [`--sha=${sha}`]],
  ['bare ref', [`--ref=${ref}`, '--ref', 'lane/other'], [`--sha=${sha}`]],
  ['missing sha', [`--ref=${ref}`], []],
  ['duplicate sha', [`--ref=${ref}`], [`--sha=${sha}`, `--sha=${sha}`]],
  ['conflicting sha', [`--ref=${ref}`], [`--sha=${sha}`, `--sha=${'b'.repeat(40)}`]],
  ['bare sha', [`--ref=${ref}`], [`--sha=${sha}`, '--sha', 'b'.repeat(40)]],
])('T6 target binding: %s refuses before reads or writes', async (_name, refs, shas) => {
  const f = fixture(), entry = f.run.effects[0];
  entry.payload.argv = [...entry.payload.argv.filter(a => !a.startsWith('--ref=') && !a.startsWith('--sha=')), ...refs, ...shas];
  f.store.write(f.run); f.store.write.mockClear();
  await refuses(f, /ambiguous or mismatched replay target; resolve by hand/);
  expect(f.repoOf).not.toHaveBeenCalled(); expect(f.gitRead).not.toHaveBeenCalled();
  expect(f.ghList).not.toHaveBeenCalled();
});
it.each([
  { ghList: () => { throw new Error('HTTP 503'); } }, { ghList: () => { throw new Error('timeout'); } },
  ...['not json', '{}', JSON.stringify(Array.from({ length: 50 }, () => row()))].map(text => ({ ghList: args => args[0] === 'repo' ? repo : text })),
  { gitRead: () => { throw new Error('git failed'); } }, ...['', `${sha}\trefs/heads/${ref}\n`.repeat(2),
    `${'b'.repeat(40)}\trefs/heads/${ref}\n`].map(text => ({ gitRead: () => text })),
  { repoOf: () => '' }, { repoOf: () => { throw new Error('repo failed'); } },
  { env: undefined, resolveEnv: () => { throw new Error('credentials failed'); } },
])('T7 probe errors and incomplete evidence fail closed %#', async options => { await refuses(fixture(options)); });
it('T10 uses exact bounded repo-view and listing argv, cwd and credential env', async () => {
  const f = fixture(); await f.apply();
  const opts = { cwd, env: f.env, timeout: 60_000, encoding: 'utf8', maxBuffer: 1024 * 1024 };
  expect(f.ghList.mock.calls).toEqual([
    [['repo', 'view', '--json', 'nameWithOwner', '-q', '.nameWithOwner'], opts],
    [['pr', 'list', '--repo', repo, '--head', ref, '--state', 'all', '--limit', '50', '--json',
      'number,state,headRefName,headRefOid,baseRefName,isCrossRepository,author,url,labels'], opts],
  ]);
  expect(f.gitRead).toHaveBeenCalledWith(['ls-remote', 'origin', `refs/heads/${ref}`], opts);
  expect(f.repoOf).toHaveBeenCalledWith(cwd);
});
it.each([undefined, { status: 'maybe' }, { status: 'failed' }, { status: 'failed', note: '' },
  { status: 'applied', result: 'x' }, { status: 'applied', result: [] }, new Error('probe threw')])('T11 invalid hook answer refuses unchanged %#', async answer => {
  const f = fixture(); f.sinks['open-pr.submit'].resolveUnknown = () => { if (answer instanceof Error) throw answer; return answer; };
  await refuses(f);
});
it('T11 no hook preserves the original refusal text; hook reasons are bounded', async () => {
  const f = fixture(); delete f.sinks['open-pr.submit'].resolveUnknown;
  await refuses(f, /and re-run\.$/);
  f.sinks['open-pr.submit'].resolveUnknown = () => ({ reason: 'x'.repeat(500) });
  await refuses(f, new RegExp('Resume probe: ' + 'x'.repeat(300) + '\\.$'));
});
it('T11 executor supports applied proof without calling the sink', async () => {
  const f = fixture(), sink = vi.fn();
  sink.resolveUnknown = vi.fn(() => ({ status: 'applied', result: { pr: 101, detail: 'proved' } }));
  f.run.effects[0].type = 't.x'; f.sinks['t.x'] = sink;
  const out = await f.apply(); expect(sink).not.toHaveBeenCalled();
  expect(out.applied).toEqual([f.run.effects[0].key]); expect(out.skipped).toEqual([]);
  expect(out.run.effects[0]).toMatchObject({ status: 'applied', error: null, resumeProbe: { status: 'applied', note: 'proved' } });
  expect(sink.resolveUnknown).toHaveBeenCalledWith(f.run.effects[0], { key: f.run.effects[0].key, runId: f.run.id, type: 't.x' });
});
it.each(['idempotent', 'proven', 'declared', 'failed', 'applied', 'refused', 'in-flight', 'lost', 'lost-idempotent'])('T11 excludes %s from probing', async kind => {
  const f = fixture(), e = f.run.effects[0], sink = vi.fn(() => ({})); sink.resolveUnknown = vi.fn();
  f.sinks[e.type] = sink;
  if (kind === 'proven') sink.provablyNotApplied = () => true;
  else if (kind === 'idempotent') e.idempotent = true;
  else if (kind.startsWith('lost') || kind === 'in-flight') { e.status = 'in-flight'; e.handle = kind === 'in-flight' ? 'worker' : null; e.idempotent = kind === 'lost-idempotent'; }
  else { e.status = kind; if (kind === 'refused') e.error = 'SELF-CLEAR REFUSED'; }
  await f.apply().catch(() => {}); expect(sink.resolveUnknown).not.toHaveBeenCalled();
});
it.each(['failed', 'applied'])('T11c later refusal prevents all staged %s probe writes', async status => {
  const f = fixture({}, {}, 2), sink = vi.fn();
  f.run.effects[0].type = 't.x'; f.sinks['t.x'] = sink;
  sink.resolveUnknown = vi.fn(() => ({ status, note: 'absence', result: { detail: 'proof' } }));
  delete f.sinks['open-pr.submit'].resolveUnknown;
  f.store.write(f.run); f.store.write.mockClear();
  await refuses(f, /outcome is UNKNOWN/);
  expect(sink.resolveUnknown).toHaveBeenCalledTimes(1);
});
it('T12 rehearsal without readers refuses without touching the host', async () => {
  const f = fixture({ ghList: undefined, gitRead: undefined, repoOf: undefined });
  await refuses(f, /no probe in rehearsal/);
});
it('T12 historical payload probes its exact ref and sha without an infra store', async () => {
  const historicalRef = 'lane/lane-provision-private-creds-we-1', historicalSha = '3eca9feb1ce724564447f0caa871c5b3f1d23d09';
  const f = fixture({ gitRead: () => `${historicalSha}\trefs/heads/${historicalRef}\n` });
  f.run.effects[0].payload = { ref: historicalRef, mode: 'park', argv: [`--ref=${historicalRef}`, '--base=main', `--sha=${historicalSha}`, '--park=review:pending'] };
  const answer = await f.runner.probeUnknown(f.run.effects[0]);
  expect(answer).toEqual({ status: 'failed', note: `no PR on ${historicalRef} in any state; replaying 3eca9fe` });
  expect(f.ghList.mock.calls[1][0]).toContain(historicalRef);
});
it.each([null, '', '   '])('T13 unfinished attempt refuses before reads (%s)', async error => {
  const f = fixture({}, { error }); await refuses(f, /attempt not proven finished/);
  expect(f.gitRead).not.toHaveBeenCalled(); expect(f.ghList).not.toHaveBeenCalled();
});
it.each([undefined, 'invalid', new Date(now - 5 * 60_000).toISOString(), new Date(now + 60_000).toISOString()])('T13b unsettled attempt refuses before reads (%s)', async lastAttemptAt => {
  const f = fixture({}, { lastAttemptAt }); await refuses(f, /attempt not settled/);
  expect(f.gitRead).not.toHaveBeenCalled(); expect(f.ghList).not.toHaveBeenCalled();
});
it.each(['other/repo', '', new Error('gh failed')])('T14 target repo mismatch refuses with no listing (%s)', async answer => {
  const ghList = vi.fn(() => { if (answer instanceof Error) throw answer; return answer; });
  await refuses(fixture({ ghList }), /gh target repo differs from origin; resolve by hand/);
  expect(ghList).toHaveBeenCalledTimes(1);
});
it('pure decision refuses non-listings and full pages with operator fallback', () => {
  expect(pure.decideResumeProbe({ rows: {}, ref, sha })).toMatchObject({ status: 'unknown', reason: expect.stringContaining('not a listing') });
  expect(pure.decideResumeProbe({ rows: Array(50).fill(row()), ref, sha })).toMatchObject({ status: 'unknown', reason: expect.stringMatching(/truncated.*resolve by hand/) });
});
