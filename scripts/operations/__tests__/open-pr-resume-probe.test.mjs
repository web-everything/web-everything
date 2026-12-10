// Fixed-source contract test: imported text is checked in a temporary tree.
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { applyPendingEffects } from '../effect-executor.mjs';
import { createMemoryRunStore, newRunRecord } from '../run-store.mjs';
import { createPrLandRunner, createOpenPrSinks, OPEN_PR_TIMEOUT_MS } from '../open-pr-io.mjs';
import * as openPr from '../open-pr.mjs';
import source from '../open-pr-io.mjs?raw';
import allowlist from '../../push-gate-allowlist.json';
import { findRawPushes } from '../../lib/push-gate-lint.mjs';
import { findSearchBackedGhListCalls } from '../../lib/no-search-backed-pr-list.mjs';

const NOW = Date.parse('2026-12-10T18:00:00.000Z'), SHA = 'a'.repeat(40), REF = 'lane/x-1';
const REPO = 'web-everything/web-everything', SETTLE = OPEN_PR_TIMEOUT_MS + 15 * 60_000;
const REMOTES = `origin\tgit@github.com:chalbert/web-everything.git (fetch)\norigin\tgit@github.com:chalbert/web-everything.git (push)\n`;
const repoAnswer = argv => argv.includes('--repo') ? `https://github.com/${REPO}` : REPO;
const row = (patch = {}) => ({ number: 101, state: 'OPEN', headRefName: REF, headRefOid: SHA,
  baseRefName: 'main', isCrossRepository: false, author: { login: 'app/web-everything' },
  url: 'https://example.invalid/pr/101', labels: [{ name: 'review:pending' }], ...patch });
const infra = (patch = {}) => ({ num: 'x-1', ref: REF, sha: SHA, base: 'main', repo: REPO, ...patch });
let root;
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'resume-probe-')); vi.useFakeTimers(); vi.setSystemTime(NOW); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); rmSync(root, { recursive: true, force: true }); });
function fixture(opts = {}, patch = {}) {
  const calls = { spawn: [], gh: [], git: [], infra: [], repo: [] };
  const run = newRunRecord({ id: 'resume-fixture', op: 'open-pr' });
  run.pending = { kind: 'effect', stepIndex: 0, step: 'submit' };
  run.effects = [{ key: run.id + '#0#0', type: 'open-pr.submit', stepIndex: 0, step: 'submit', index: 0,
    idempotent: false, status: 'pending', attempts: 1, error: 'open-pr: pr-land did not report a result — blocked-on-infra',
    lastAttemptAt: new Date(NOW - 60 * 60_000).toISOString(), payload: { ref: REF, mode: 'park',
      argv: [`--ref=${REF}`, '--base=main', `--sha=${SHA}`, '--park=review:pending', `--body-file=${join(root, 'body.md')}`] }, ...patch }];
  const runner = createPrLandRunner({ cwd: root, env: {}, now: () => NOW,
    spawn: (...args) => { calls.spawn.push(args); return { status: 0, stdout: JSON.stringify({ reason: 'parked', pr: 777 }) }; },
    ghList: (argv, io) => { calls.gh.push({ argv, io }); return argv[0] === 'repo' ? repoAnswer(argv) : JSON.stringify(opts.rows ?? []); },
    gitRead: (cmd, argv, io) => { calls.git.push({ cmd, argv, io }); return argv[0] === 'remote' ? REMOTES : `${SHA}\trefs/heads/${REF}\n`; },
    infraRead: (...args) => { calls.infra.push(args); return [infra()]; },
    repoOf: cwd => { calls.repo.push(cwd); return REPO; },
    prePrReview: ({ sha }) => ({ action: 'pass', sha }), canonicalAudit: ({ sha }) => ({ ok: true, sha }),
    loadSettings: () => ({ settings: { mode: 'enforce' } }), prepGate: () => ({ ok: true }),
    readPrepBody: () => 'body', dupBornAs: () => [], git: () => { throw new Error('unexpected git gate'); }, ...opts });
  const store = createMemoryRunStore(); store.write(run);
  const sinks = createOpenPrSinks({ run: runner });
  return { run, store, sinks, runner, calls, entry: run.effects[0], apply: () => applyPendingEffects(run, { store, sinks }) };
}
async function refused(f, reason = /Resume probe:/) {
  const before = f.store.read(f.run.id), original = structuredClone(f.run);
  await expect(f.apply()).rejects.toThrow(reason);
  expect(f.store.read(f.run.id)).toEqual(before); expect(f.run).toEqual(original); expect(f.calls.spawn).toEqual([]);
}
function noReads(f) { expect([f.calls.git, f.calls.gh, f.calls.infra, f.calls.repo]).toEqual([[], [], [], []]); }
const throws = message => () => { throw new Error(message); };
it('T1 zero rows replays once, with the original write argv and durable probe evidence', async () => {
  const f = fixture(), out = await f.apply();
  expect(f.calls.spawn).toHaveLength(1);
  expect(f.calls.spawn[0][1]).toEqual(expect.arrayContaining([`--sha=${SHA}`, '--park=review:pending']));
  expect(f.calls.spawn[0][1]).not.toEqual(expect.arrayContaining(['--check']));
  expect(f.calls.spawn[0][1]).not.toContain('--dry-run');
  const note = 'no PR on lane/x-1 in any state; replaying aaaaaaa';
  expect(out.run.effects[0]).toMatchObject({ status: 'applied', attempts: 2, result: { pr: 777 },
    resumeProbe: { status: 'failed', note, at: new Date(NOW).toISOString() } });
  expect(out.probed).toEqual([{ key: f.entry.key, status: 'failed', note }]);
  const again = await applyPendingEffects(out.run, { store: f.store, sinks: f.sinks });
  expect(again.probed).toEqual([]); expect(f.calls.spawn).toHaveLength(1);
});
it.each(['park', 'no-wait', 'label-on-green', 'land'])('T2/T2b/T2c existing PR refuses in %s mode', async mode => {
  for (const labels of [[], [{ name: 'review:pending' }]]) await refused(fixture({ rows: [row({ labels })] },
    { payload: { ...fixture().entry.payload, mode } }), /Resume probe:.*101/);
});
it('T3 two PRs names both and refuses', async () => refused(fixture({ rows: [row(), row({ number: 102 })] }), /Resume probe:.*101.*102/));
it.each(['someone-else', 'web-everything[bot]', 'WEB-EVERYTHING', 'app/web-everything'])('T4 any author refuses: %s', async login =>
  refused(fixture({ rows: [row({ author: { login } })] }), /Resume probe:.*101/));
it.each([{ state: 'CLOSED' }, { state: 'MERGED' }, { isCrossRepository: true }, { baseRefName: 'develop' },
  { headRefOid: 'b'.repeat(40) }, { state: 'CLOSED', headRefOid: 'b'.repeat(40) }])('T5 existing history refuses %j', async patch => {
  await refused(fixture({ rows: [row(patch)] }));
  await refused(fixture({ rows: [row(patch), row({ number: 102 })] }));
});
it.each([null, 'row', [], row({ number: undefined }), row({ number: 0 }), row({ number: '101' }), row({ state: 'open' }),
  row({ headRefOid: 'aaaaaaa' }), row({ author: undefined }), row({ labels: undefined }), row({ headRefName: 'lane/other' })].map(value => [value]))(
  'T6 malformed or off-head row refuses %j', async bad => {
    expect(openPr.decideResumeProbe({ rows: [bad], ref: REF, sha: SHA }).status).toBe('unknown');
    await refused(fixture({ rows: [bad] }));
  });
it.each([{ ref: 'feature/x' }, { argv: [] }, { argv: ['--sha=aaaaaaa'] }, { argv: null }])('T6 invalid payload has zero reads %j', async patch => {
  const f = fixture(); Object.assign(f.entry.payload, patch); f.store.write(f.run); await refused(f); noReads(f);
});
it.each([throws('origin unreadable'), () => ''])('T6 missing repo refuses before gh', async repoOf => {
  const f = fixture({ repoOf }); await refused(f); expect(f.calls.gh).toEqual([]);
});
it.each(['--dry-run', '--check'])('T6b %s refuses before reads', async flag => {
  const f = fixture({ rows: [row()] }); f.entry.payload.argv.push(flag); f.store.write(f.run);
  await refused(f, /request never opens a PR/); noReads(f);
});
it.each([throws('HTTP 503'), throws('timeout'), () => 'not json', () => '{}', () => JSON.stringify(Array(50).fill(row()))])(
  'T7 gh errors and incomplete listings refuse', async reader => {
    const read = vi.fn(reader), f = fixture({ ghList: (args) => args[0] === 'repo' ? repoAnswer(args) : read() });
    await refused(f); expect(read).toHaveBeenCalledOnce();
  });
it('T7 full page refuses as possibly truncated', () => expect(openPr.decideResumeProbe({ rows: Array(50).fill(row()), ref: REF, sha: SHA }).reason).toMatch(/truncated/));
it.each([throws('ls-remote timeout'), () => '', () => `${SHA}\trefs/heads/${REF}\n${SHA}\trefs/heads/${REF}`,
  () => `${'b'.repeat(40)}\trefs/heads/${REF}`, () => `${SHA}\trefs/heads/lane/other`])('T7 remote-tip failures refuse before gh', async gitRead => {
  const f = fixture({ gitRead }); await refused(f); expect(f.calls.gh).toEqual([]);
});
it('T7 credential resolution failure refuses', async () => refused(fixture({ env: undefined, resolveEnv: throws('credential unavailable') })));
it.each([[], [infra({ repo: null })], [infra({ repo: 'other/repo' })], [infra(), infra()], [infra({ repo: 7 })], {}, 'bad'].map(value => [value])) (
  'T9 raw attempt repo evidence refuses %j', async raw => {
    const f = fixture({ infraRead: () => raw }); await refused(f, /attempt repo not proven/); expect(f.calls.gh).toEqual([]);
  });
it('T9 infra read failure refuses before gh', async () => {
  const f = fixture({ infraRead: throws('infra denied') }); await refused(f, /attempt repo not proven/); expect(f.calls.gh).toEqual([]);
});
it.each(['array', 'blocked', 'duplicate', 'object', 'string', 'malformed', 'missing'])('T9 production raw reader: %s', kind => {
  const path = join(root, 'infra.json'); vi.stubEnv('CONVEYOR_INFRA_FILE', ` ${path} `);
  const values = { array: [infra()], blocked: { blocked: [infra()] }, duplicate: [infra(), infra()], object: {}, string: 'bad' };
  if (kind !== 'missing') writeFileSync(path, kind === 'malformed' ? '{' : JSON.stringify(values[kind]));
  const f = fixture({ spawn: spawnSync, infraRead: undefined });
  expect(f.runner.probeUnknown(f.entry).status).toBe(['array', 'blocked'].includes(kind) ? 'failed' : 'unknown');
  expect(f.calls.gh).toHaveLength(['array', 'blocked'].includes(kind) ? 3 : 0);
});
it.each([false, true])('T9 default store path uses temp primary; lane=%s', lane => {
  vi.stubEnv('CONVEYOR_INFRA_FILE', ''); const primary = join(root, 'primary'); mkdirSync(join(primary, '.conveyor'), { recursive: true });
  writeFileSync(join(primary, '.conveyor/infra-blocked.json'), JSON.stringify([infra()]));
  const cwd = lane ? join(root, 'lane-1') : primary;
  if (lane) { mkdirSync(join(cwd, '.git/objects/info'), { recursive: true }); writeFileSync(join(cwd, '.git/objects/info/alternates'), join(primary, '.git/objects') + '\n'); }
  const f = fixture({ cwd, spawn: spawnSync, infraRead: undefined }); expect(f.runner.probeUnknown(f.entry).status).toBe('failed');
});
it('T10 probe argv, cwd, env and bounds match the runner', async () => {
  const env = { GH_REPO: REPO }, f = fixture({ env }); await f.apply();
  expect(f.calls.repo).toEqual([root]);
  const io = expect.objectContaining({ cwd: root, env, timeout: 60_000, maxBuffer: expect.any(Number) });
  expect(f.calls.git).toEqual([{ cmd: 'git', argv: ['ls-remote', 'origin', `refs/heads/${REF}`], io },
    { cmd: 'git', argv: ['remote', '-v'], io }]);
  expect(f.calls.gh.map(x => x.argv)).toEqual([['repo', 'view', '--json', 'nameWithOwner', '-q', '.nameWithOwner'],
    ['repo', 'view', '--repo', REPO, '--json', 'url', '-q', '.url'],
    ['pr', 'list', '--repo', REPO, '--head', REF, '--state', 'all', '--limit', '50', '--json', 'number,state,headRefName,headRefOid,baseRefName,isCrossRepository,author,url,labels']]);
  for (const call of f.calls.gh) expect(call.io).toMatchObject({ cwd: root, env, timeout: 60_000, maxBuffer: expect.any(Number) });
});
it.each([undefined, { status: 'maybe' }, { status: 'failed' }, { status: 'failed', note: '' },
  { status: 'applied', result: 'x' }, { status: 'applied', result: {} }, new Error('probe exploded')])('T11 invalid answers refuse unchanged %j', async answer => {
  const f = fixture(); f.sinks['open-pr.submit'].resolveUnknown = () => { if (answer instanceof Error) throw answer; return answer; };
  await refused(f, answer?.status === 'applied' ? /applied answers are not accepted in slice .1/ : /Resume probe:/);
});
it('T11 no hook preserves the original refusal; reasons are bounded', async () => {
  const f = fixture(); delete f.sinks['open-pr.submit'].resolveUnknown;
  await refused(f, /and re-run\.$/);
  f.sinks['open-pr.submit'].resolveUnknown = () => ({ reason: 'x'.repeat(500) });
  await expect(f.apply()).rejects.toThrow('Resume probe: ' + 'x'.repeat(300) + '.');
});
it.each([{ idempotent: true }, { status: 'declared' }, { status: 'failed' }, { status: 'applied' },
  { status: 'in-flight', handle: 'session' }, { status: 'in-flight', handle: null }, { status: 'in-flight', handle: null, idempotent: true },
  { status: 'refused', error: 'SELF-CLEAR REFUSED' }])('T11 hook is never used for %j', async patch => {
  const f = fixture({}, patch), probe = vi.fn(throws('must not probe')); f.sinks['open-pr.submit'].resolveUnknown = probe;
  if (patch.status === 'in-flight' && patch.handle === null && !patch.idempotent) await expect(f.apply()).rejects.toThrow(/NO handle/);
  else expect((await f.apply()).probed).toEqual([]);
  expect(probe).not.toHaveBeenCalled();
});
it('T11 provablyNotApplied wins and receives the entry; probe receives context otherwise', async () => {
  const f = fixture(), sink = f.sinks['open-pr.submit'], probe = vi.fn(() => ({ status: 'failed', note: 'certain' }));
  sink.resolveUnknown = probe; sink.provablyNotApplied = vi.fn(() => true); expect((await f.apply()).probed).toEqual([]);
  expect(probe).not.toHaveBeenCalled(); expect(sink.provablyNotApplied).toHaveBeenCalledWith(f.entry);
  const g = fixture(); g.sinks['open-pr.submit'].resolveUnknown = probe; await g.apply();
  expect(probe).toHaveBeenCalledWith(g.entry, { key: g.entry.key, runId: g.run.id, type: g.entry.type });
});
it('T11c later refusal leaves the whole batch unchanged with zero store writes', async () => {
  const f = fixture(); f.run.effects.push({ ...f.entry, key: 'second', index: 1, type: 't.x' }); f.store.write(f.run);
  f.sinks['t.x'] = vi.fn(); const write = vi.spyOn(f.store, 'write'); await refused(f, /second.*UNKNOWN/); expect(write).not.toHaveBeenCalled();
});
it('T12 rehearsal missing readers refuses', async () => {
  for (const key of ['ghList', 'gitRead', 'repoOf', 'infraRead']) await refused(fixture({ [key]: undefined }), /no probe in rehearsal/);
});
it('T12 historical live payload replays using fixture-only evidence', async () => {
  const ref = 'lane/lane-provision-private-creds-we-1', sha = '3eca9feb1ce724564447f0caa871c5b3f1d23d09', f = fixture({
    gitRead: (_cmd, argv) => argv[0] === 'remote' ? REMOTES : `${sha}\trefs/heads/${ref}`, infraRead: () => [infra({ num: 'lane-provision-private-creds-we-1', ref, sha })] });
  f.entry.payload.ref = ref; f.entry.payload.argv = f.entry.payload.argv.map(x => x.startsWith('--sha=') ? `--sha=${sha}` : x.startsWith('--ref=') ? `--ref=${ref}` : x);
  f.store.write(f.run); expect((await f.apply()).run.effects[0].result.pr).toBe(777);
});
it.each([null, '', '   ', undefined])('T13 unfinished attempt %j refuses before reads', async error => {
  const f = fixture({}, { error }); await refused(f, /attempt not proven finished/); noReads(f);
});
it.each([SETTLE - 1, 31 * 60_000, 5 * 60_000, -1, null, 'invalid', '2026-12-10'])('T13b unsettled timestamp %s refuses before reads', async age => {
  const f = fixture({}, { lastAttemptAt: typeof age === 'number' ? new Date(NOW - age).toISOString() : age });
  await refused(f, /attempt not settled/); noReads(f);
});
it('T13b exact settle threshold is allowed', async () => {
  const f = fixture({}, { lastAttemptAt: new Date(NOW - SETTLE).toISOString() }); expect((await f.apply()).run.effects[0].attempts).toBe(2);
});
it('F2 elapsed time never settles an interrupted or unconfirmed submit, including a nested remote timeout', async () => {
  for (const child of [
    { error: new Error('spawnSync ETIMEDOUT') },
    { status: null, signal: 'SIGTERM', stdout: JSON.stringify({ reason: 'blocked-on-infra' }) },
    { status: 1, stdout: 'unfinished output' },
    { status: 4, stdout: JSON.stringify({ reason: 'blocked-on-infra', detail: 'HTTP 504 Gateway Timeout' }) },
    { status: 4, stdout: JSON.stringify({ reason: 'blocked-on-infra', detail: 'gh killed by SIGKILL' }) },
    { status: 4, stdout: JSON.stringify({ reason: 'unrecognized-failure' }) },
  ]) {
    const spawn = vi.fn(() => child), f = fixture({ spawn });
    let error;
    try { await f.sinks['open-pr.submit'](f.entry.payload); } catch (e) { error = e.message; }
    expect(error).toEqual(expect.any(String));
    f.entry.error = error; f.entry.lastAttemptAt = new Date(NOW - 7 * 24 * 60 * 60_000).toISOString();
    f.store.write(f.run); spawn.mockClear();
    await refused(f, /attempt not proven finished/); noReads(f); expect(spawn).not.toHaveBeenCalled();
  }
});
it('F3 same repo slug on different git and gh hosts never authorizes replay', async () => {
  const probe = ({ fetch, push = fetch, url, remoteError = false, urlError = false }) => fixture({
    gitRead: (_cmd, argv) => {
      if (argv[0] === 'ls-remote') return `${SHA}\trefs/heads/${REF}\n`;
      expect(argv).toEqual(['remote', '-v']);
      if (remoteError) throw new Error('remote unreadable');
      return `origin\t${fetch} (fetch)\norigin\t${push} (push)\n`;
    },
    ghList: argv => {
      if (argv[0] === 'pr') return '[]';
      if (!argv.includes('--repo')) return REPO;
      expect(argv).toEqual(['repo', 'view', '--repo', REPO, '--json', 'url', '-q', '.url']);
      if (urlError) throw new Error('target URL unreadable');
      return url;
    },
  });
  for (const target of [
    { fetch: `https://git.example/${REPO}.git`, url: `https://github.com/${REPO}` },
    { fetch: `git@github.com:${REPO}.git`, push: `git@git.example:${REPO}.git`, url: `https://github.com/${REPO}` },
    { fetch: `ssh://git@github.com/${REPO}.git`, url: `https://git.example/${REPO}` },
    { fetch: '', url: `https://github.com/${REPO}` },
    { fetch: `https://github.com/${REPO}.git`, url: '' },
    { remoteError: true }, { fetch: `https://github.com/${REPO}.git`, urlError: true },
  ]) await refused(probe(target), /target.*not proven|target.*differ|remote unreadable/);
  for (const host of ['github.com', 'git.example']) {
    const f = probe({ fetch: `git@${host}:chalbert/web-everything.git`, url: `https://${host}/${REPO}` });
    expect((await f.apply()).run.effects[0]).toMatchObject({ attempts: 2, status: 'applied', result: { pr: 777 } });
    expect(f.calls.spawn).toHaveLength(1);
  }
});
it.each([() => 'other/repo', () => '', throws('repo view failed')])('T14 gh repo mismatch refuses without listing', async reader => {
  let lists = 0; const f = fixture({ ghList: args => { if (args[0] === 'pr') lists++; return reader(); } });
  await refused(f, /gh target repo differs from origin/); expect(lists).toBe(0);
});
it('T15(i) crash at attempt write persists nothing; restart probes fresh rows', async () => {
  const f = fixture(), before = f.store.read(f.run.id), write = f.store.write, seen = [];
  f.store.write = record => { seen.push(structuredClone(record)); if (record.effects[0].attempts === 2) throw new Error('crash at attempt write'); return write(record); };
  await expect(f.apply()).rejects.toThrow('crash at attempt write'); expect(seen).toHaveLength(1);
  expect(seen[0].effects[0]).toMatchObject({ status: 'pending', error: null, attempts: 2, resumeProbe: { status: 'failed' } });
  expect(f.store.read(f.run.id)).toEqual(before); expect(f.calls.spawn).toEqual([]);
  const closed = fixture({ rows: [row({ state: 'CLOSED' })] }); closed.run = before;
  await expect(applyPendingEffects(before, { store: f.store, sinks: closed.sinks })).rejects.toThrow(/Resume probe:/);
  expect(closed.calls.spawn).toEqual([]); f.store.write = write;
  expect((await applyPendingEffects(before, { store: f.store, sinks: f.sinks })).applied).toEqual([f.entry.key]); expect(f.calls.spawn).toHaveLength(1);
});
it('T15(ii) crash after attempt write permanently refuses with zero reads', async () => {
  const f = fixture({}, { attempts: 2, error: null, resumeProbe: { status: 'failed', note: 'old', at: new Date(NOW).toISOString() } });
  await refused(f, /attempt not proven finished/); noReads(f);
});
it('T16 pins both remote-tip sites and rejects dynamic push substitutions at every git read', () => {
  const file = 'scripts/operations/open-pr-io.mjs';
  const path = join(root, 'open-pr-io.mjs'); writeFileSync(path, source); const text = readFileSync(path, 'utf8');
  const pin = allowlist.entries[file]; expect(pin).toMatchObject({ sites: 2, commands: [['ls-remote']] });
  expect(findRawPushes(text, file, pin.commands)).toHaveLength(2); expect(findSearchBackedGhListCalls(text)).toEqual([]);
  for (const needle of ["['ls-remote',", "['remote', '-v'"]) {
    for (const index of [text.indexOf(needle), text.lastIndexOf(needle)]) {
      expect(index).toBeGreaterThan(-1);
      const mutant = text.slice(0, index) + text.slice(index).replace(needle, "[String.fromCharCode(112,117,115,104),");
      expect(findRawPushes(mutant, file)).toHaveLength(needle === "['ls-remote'," ? 2 : 3);
      expect(() => findRawPushes(mutant, file, pin.commands)).toThrow(/not pinned/);
    }
  }
});
