import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, unlinkSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';
import * as infra from '../infra-blocked.mjs';
import { cliDispatch, cliRetryInfraBlocked } from '../../../skills-src/conveyor/build-dispatch-daemon.mjs';
import { assertRuntimeAdmitted, withRuntimeAdmission, withRuntimeAdmissionTick, readRuntimeRecoveryIdentity } from '../../lib/runtime-admission.mjs';

const sourceRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const admission = { assertRuntimeAdmitted, withRuntimeAdmission };
const instant = Date.parse('2026-12-10T18:00:00Z'), sha = 'a'.repeat(40);
const manual = () => ({ num: 't-manual', ref: 'lane/t-manual', sha, origin: 'manual', groupMembers: [],
  cause: 'network', attempt: 1, refusals: 0, nextRetryAt: new Date(instant - 1).toISOString() });
let root, path;
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'manual-origin-')); path = join(root, 'infra.json'); vi.spyOn(Date, 'now').mockReturnValue(instant); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); rmSync(root, { recursive: true, force: true }); });
const store = () => JSON.parse(readFileSync(path, 'utf8'));
const save = entries => writeFileSync(path, JSON.stringify(entries));
const identity = card => readRuntimeRecoveryIdentity(card, { root });
function ports(extra = {}) {
  return { admission, path, cwd: root, env: {}, now: () => instant, readIdentity: identity,
    readContext: () => { throw Error('unexpected dispatch context'); }, readSettings: () => ({ mode: 'lift' }),
    readLocalSlug: () => null, fetchStatus: async () => ({ reachable: false }),
    exec: vi.fn(command => command === 'git' ? sha : '{"pr":77}'), ...extra };
}
async function retry(extra = {}, flags = ['--max-auto-rearms=0']) {
  if (extra.now) vi.spyOn(Date, 'now').mockImplementation(extra.now);
  let report;
  await infra.runInfraBlocked(['retry', ...flags], ports({ writeReport: text => { report = JSON.parse(text); }, ...extra }));
  return report;
}
async function daemon(extra = {}) {
  const options = { env: { CONVEYOR_INFRA_FILE: path, WE_MANUAL_BUILD: '1' }, home: root, cwd: root,
    now: () => 0, wallNow: () => instant, readEntries: () => store(), readIdentity: identity,
    readContext: () => null, ...extra };
  return withRuntimeAdmissionTick(extra.readSettings ?? (() => ({ mode: 'lift' })), () => cliRetryInfraBlocked(options));
}

it('T1 manual origin requires the explicit flag and no dispatch context', () => {
  for (const env of [{}, { WE_BUILD_PR_CONTEXT: '' }, { WE_MANUAL_BUILD: '0' }]) expect(infra.infraRecordOrigin(env)).toEqual({});
  for (const context of [undefined, '']) expect(infra.infraRecordOrigin({ WE_MANUAL_BUILD: '1', WE_BUILD_PR_CONTEXT: context }))
    .toEqual({ origin: 'manual', groupMembers: [] });
  for (const flag of [undefined, '1']) expect(infra.infraRecordOrigin({ WE_MANUAL_BUILD: flag, WE_BUILD_PR_CONTEXT: 'ctx' }))
    .toEqual({ builderContext: 'ctx' });
});

// T1b: real CLI, local clone/alternates, fake external gates and a PATH gh returning 502.
it.each(['', 'ctx'])('T1b real pr-land failed-open producer, context=%j', context => {
  const primary = join(root, 'primary'), bare = join(root, 'origin.git'), lane = join(root, 'lane'), bin = join(root, 'bin');
  mkdirSync(primary); mkdirSync(bin);
  const env = { PATH: `${bin}:/usr/bin:/bin`, HOME: root, TMPDIR: root, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_AUTHOR_NAME: 'fixture', GIT_AUTHOR_EMAIL: 'fixture@example.test', GIT_COMMITTER_NAME: 'fixture', GIT_COMMITTER_EMAIL: 'fixture@example.test',
    WE_MANUAL_BUILD: '1', WE_BUILD_PR_CONTEXT: context, WE_POLICY_CASCADE_LOG: '0', WE_SHARED_RUNS_DIR: join(root, 'runs') };
  const git = (cwd, args) => execFileSync('git', args, { cwd, env, encoding: 'utf8', timeout: 5000, maxBuffer: 1024 * 1024 });
  git(primary, ['init', '-b', 'main']); git(primary, ['-c', 'core.hooksPath=/dev/null', 'commit', '--allow-empty', '-m', 'fix: fixture']);
  git(root, ['clone', '--bare', primary, bare]); git(root, ['clone', '--reference', primary, bare, lane]);
  writeFileSync(join(bin, 'gh'), '#!/bin/sh\nprintf "HTTP 502 Bad Gateway\\n" >&2\nexit 1\n', { mode: 0o755 });
  const stubs = {
    './operations/canonical-audit-gate.mjs': 'export const checkCanonicalAuditForOpen = () => ({ok:true});',
    './operations/build-pr-authorship.mjs': 'export const producerBuildContext = () => null;',
    './lib/lane-verify.mjs': 'export const readVerifyMarker = () => null; export const verifyGateDecision = () => ({ok:true});',
    './lib/verify-lane-gate.mjs': 'export const initializeVerifierIdentity = () => {};',
    './lib/review-independence.mjs': 'export const currentActorId = () => null;',
    './lib/soak-precheck-at-open.mjs': 'export const soakPrecheckEnabled = () => false;',
    './lib/pr-limit.mjs': 'export const countOpenPrsForRepo = () => ({count:0,limit:15}); export const isBranchAllowedLive = () => false; export const isGlobalOffLive = () => false;',
    './conveyor/fix-procedure.mjs': 'export const pushRefusal = () => null; export const repoKeyForCheckout = () => "we";',
    './lib/pr-size-admission.mjs': 'export const createSizeAdmissionRunner = () => async r => ({body:r.body,status:"small"});',
    './lib/forge-land-provider.mjs': 'import {execFileSync} from "node:child_process"; export const createGhLandProvider = () => ({listOpenByHead:()=>[],create:()=>execFileSync("gh",["pr","create"],{encoding:"utf8",timeout:5000,maxBuffer:1048576})});',
  };
  const loader = join(root, 'loader.mjs'), preload = join(root, 'preload.mjs');
  writeFileSync(loader, `const stubs=${JSON.stringify(stubs)}; export async function resolve(s,c,next){if(c.parentURL===${JSON.stringify(pathToFileURL(join(sourceRoot, 'scripts/pr-land.mjs')).href)}&&stubs[s])return {url:'data:text/javascript,'+encodeURIComponent('export * from '+JSON.stringify(new URL(s,c.parentURL).href)+';'+stubs[s]),shortCircuit:true}; return next(s,c);}`);
  writeFileSync(preload, `import cp from 'node:child_process'; import {register,syncBuiltinESMExports} from 'node:module'; Date.now=()=>${instant}; const real=cp.execFileSync; cp.execFileSync=(cmd,args,opts)=>{if(cmd==='node'||(cmd==='git'&&['push','fetch'].includes(args[0])))return ''; if(cmd==='git'&&args[0]==='remote')return 'https://github.com/fixture/repo.git'; return real(cmd,args,opts);};syncBuiltinESMExports();register(${JSON.stringify(pathToFileURL(loader).href)});`);
  const child = spawnSync(process.execPath, ['--import', preload, join(sourceRoot, 'scripts/pr-land.mjs'), '--ref=lane/t-manual',
    '--title=fix: fixture', '--body=Fixture description', '--no-wait', '--json'], { cwd: lane, env, encoding: 'utf8', timeout: 60_000, maxBuffer: 2 * 1024 * 1024 });
  expect(child.error).toBeUndefined();
  expect(child.status, child.stderr + child.stdout).toBe(4);
  expect(JSON.parse(child.stdout.trim().split('\n').at(-1))).toMatchObject({ reason: 'blocked-on-infra', recorded: true });
  const [entry] = JSON.parse(readFileSync(join(primary, '.conveyor/infra-blocked.json'), 'utf8'));
  expect(entry).toMatchObject(context ? { num: 't-manual', builderContext: context } : { num: 't-manual', origin: 'manual', groupMembers: [] });
  expect(Object.hasOwn(entry, context ? 'origin' : 'builderContext')).toBe(false);
}, 70_000);

it('T1d daemon dispatch and retry children strip the manual flag', async () => {
  const parent = { WE_MANUAL_BUILD: '1' };
  const exec = vi.fn(() => JSON.stringify({ verdict: { dispatching: true },
    effects: [{ type: 'conveyor.dispatch-delivery-agent', status: 'in-flight', handle: 'pid:123' }] }));
  const dispatch = cliDispatch({ num: '12' }, { exec, env: parent, cwd: root, readBase: () => sha, policyEnv: () => ({}) });
  expect(dispatch.dispatching).toBe(true);
  expect(exec.mock.calls[0][2].env).not.toHaveProperty('WE_MANUAL_BUILD');
  save([manual()]);
  const child = vi.fn(() => '{"resumed":[]}');
  await daemon({ exec: child });
  expect(child).toHaveBeenCalledOnce();
  expect(child.mock.calls[0][2].env).not.toHaveProperty('WE_MANUAL_BUILD');
  expect(parent.WE_MANUAL_BUILD).toBe('1');
});

it('T2 round trip and re-record preserve only proven manual lineage', () => {
  const row = infra.recordInfraBlock([], manual(), instant);
  expect(infra.parseInfraStore(infra.serializeInfraStore(row))[0]).toMatchObject({ origin: 'manual', groupMembers: [] });
  const rebuilt = infra.recordInfraBlock(row, { ...manual(), sha: 'b'.repeat(40) }, instant);
  expect(rebuilt[0].origin).toBe('manual');
  const { origin, ...unmarked } = manual();
  expect(infra.recordInfraBlock(row, { ...unmarked, sha: 'b'.repeat(40) }, instant)[0].origin).toBeUndefined();
  const historical = [{ ...unmarked, builderContext: 'ctx' }];
  const attempted = infra.recordInfraBlock(historical, { ...manual(), sha: 'b'.repeat(40) }, instant)[0];
  expect(attempted.origin).toBeUndefined();
  expect(() => identity(attempted)).toThrow('invalid recovery identity');
});
it('T2a SHA re-record cannot erase a manual row’s prior builder context', async () => {
  const row = { ...manual(), builderContext: 'ctx' };
  expect(() => infra.infraRecoveryCard(row)).toThrow('unproven infra recovery identity');
  save([row]);
  infra.recordInfraBlockIO({ ...manual(), sha: 'b'.repeat(40) }, { path, now: instant });
  const [recorded] = infra.readInfraStore(path);
  expect(() => infra.infraRecoveryCard(recorded)).toThrow('unproven infra recovery identity');
  expect(recorded).toHaveProperty('builderContext', 'ctx');
  const before = readFileSync(path, 'utf8'), exec = vi.fn();
  await retry({ exec });
  await daemon({ exec });
  expect(exec).not.toHaveBeenCalled();
  expect(readFileSync(path, 'utf8')).toBe(before);
});

it('T2b SHA re-record cannot turn an unknown origin into legacy recovery', async () => {
  const row = { ...manual(), num: '12', ref: 'lane/12', origin: 'other' };
  expect(() => infra.infraRecoveryCard(row)).toThrow('unproven infra recovery identity');
  save([row]);
  infra.recordInfraBlockIO({ num: row.num, ref: row.ref, sha: 'b'.repeat(40), groupMembers: [] }, { path, now: instant });
  const [recorded] = infra.readInfraStore(path);
  expect(() => infra.infraRecoveryCard(recorded)).toThrow('unproven infra recovery identity');
  expect(recorded).toMatchObject({ origin: 'other', sha: 'b'.repeat(40) });
  const before = readFileSync(path, 'utf8'), exec = vi.fn();
  await retry({ exec });
  await daemon({ exec });
  expect(exec).not.toHaveBeenCalled();
  expect(readFileSync(path, 'utf8')).toBe(before);
});

it('T3 gate 1 returns a proven manual row unchanged', () => { const row = manual(); expect(infra.infraRecoveryCard(row)).toBe(row); });
it.each([{ builderContext: 'ctx' }, { builderContext: null }, { groupMembers: undefined }, { groupMembers: null },
  { groupMembers: ['1'] }, { groupMembers: {} }, { ref: 't-manual' }, { ref: 'lane/other' }])('T3/T4 malformed manual identity refuses both paths: %j', async patch => {
  const row = { ...manual(), ...patch }; save([row]); const before = readFileSync(path, 'utf8'), exec = vi.fn();
  expect(() => infra.infraRecoveryCard(row)).toThrow('unproven infra recovery identity');
  expect(infra.resumeOpen(row, ports({ exec }))).toMatchObject({ admission: true, refused: true });
  expect((await daemon({ exec, readEntries: () => [row] })).failed[0].reason).toBe('unproven infra recovery identity');
  expect(exec).not.toHaveBeenCalled(); expect(readFileSync(path, 'utf8')).toBe(before);
});
it.each(['other', 1, null, 'Manual'])('T3b parse preserves and both gates refuse present origin %j', async origin => {
  const [row] = infra.parseInfraStore(JSON.stringify([{ ...manual(), num: '12', ref: 'lane/12', origin }]));
  expect(row.origin).toBe(origin); const exec = vi.fn();
  expect(infra.resumeOpen(row, ports({ exec }))).toMatchObject({ reason: 'unproven infra recovery identity' });
  expect((await daemon({ exec, readEntries: () => [row] })).failed[0].reason).toBe('unproven infra recovery identity');
  expect(exec).not.toHaveBeenCalled();
});
it.each([null, 123])('T3 raw manual context evidence survives parsing and refuses: %j', builderContext => {
  const [row] = infra.parseInfraStore(JSON.stringify([{ ...manual(), builderContext }]));
  expect(row).toHaveProperty('builderContext', builderContext);
  expect(() => infra.infraRecoveryCard(row)).toThrow('unproven infra recovery identity');
});
it('T5 unmarked old rows stay unproven and byte unchanged', async () => {
  const { origin, groupMembers, ...row } = manual(); save([row]); const before = readFileSync(path, 'utf8'), exec = vi.fn();
  expect((await retry({ exec })).failed[0].reason).toBe('unproven infra recovery identity');
  expect((await daemon({ exec })).failed[0].reason).toBe('unproven infra recovery identity');
  expect(readFileSync(path, 'utf8')).toBe(before); expect(exec).not.toHaveBeenCalled();
  const legacy = { num: '12', groupMembers: [] }; expect(infra.infraRecoveryCard(legacy)).toBe(legacy);
});
it.each([{ held: true }, { only: true, ids: [] }])('T11 non-manual admission holds preserve store bytes: %j', async settings => {
  const { origin, ...row } = manual(); save([{ ...row, num: '12', ref: 'lane/12' }]);
  const before = readFileSync(path, 'utf8'), exec = vi.fn();
  const report = await retry({ exec, readSettings: () => settings });
  expect(report.failed[0].admission).toBe(true); expect(report.failed[0]).not.toHaveProperty('counted');
  expect(readFileSync(path, 'utf8')).toBe(before); expect(exec).not.toHaveBeenCalled();
});
it('T6 unrestricted daemon to child to pr-land resumes with the pinned sha', async () => {
  save([manual()]); const child = join(root, 'child.mjs'), trace = join(root, 'args.json');
  writeFileSync(child, `import {writeFileSync} from 'node:fs';
    import {runInfraBlocked} from ${JSON.stringify(pathToFileURL(join(sourceRoot, 'scripts/conveyor/infra-blocked.mjs')).href)};
    import * as runtime from ${JSON.stringify(pathToFileURL(join(sourceRoot, 'scripts/lib/runtime-admission.mjs')).href)};
    Date.now=()=>${instant}; await runInfraBlocked(['retry','--num=t-manual'], {path:${JSON.stringify(path)},cwd:${JSON.stringify(root)},env:{},now:()=>${instant},
      admission:runtime,readIdentity:c=>runtime.readRuntimeRecoveryIdentity(c,{root:${JSON.stringify(root)}}),readSettings:()=>({mode:'lift'}),
      fetchStatus:async()=>({reachable:false}),readLocalSlug:()=>null,exec:(cmd,args)=>{if(cmd==='git')return ${JSON.stringify(sha)};
      writeFileSync(${JSON.stringify(trace)},JSON.stringify(args));return '{"pr":77}';}});`);
  const parent = await daemon({ exec: (_cmd, args, options) => {
    expect(args.at(-1)).toBe('--num=t-manual'); expect(options.cwd).toBe(root);
    const result = spawnSync(process.execPath, [child], { cwd: root, env: { PATH: '/usr/bin:/bin', HOME: root, TMPDIR: root },
      encoding: 'utf8', timeout: 10_000, maxBuffer: 1024 * 1024 });
    expect(result.status, result.stderr).toBe(0); return result.stdout;
  } });
  expect(parent.resumed).toEqual([{ num: 't-manual', pr: 77 }]); expect(store()).toEqual([]);
  const args = JSON.parse(readFileSync(trace, 'utf8'));
  expect(args).toContain(`--sha=${sha}`); expect(args).toContain('--no-require-verified');
});
it.each([{ held: true }, { only: true, ids: ['t-manual'] }])('T7 manual refusal counted once with fixed interval: %j', async settings => {
  save([manual()]); const exec = vi.fn(), reason = `manual-origin not admitted in ${settings.held ? 'held' : 'only'}`;
  expect((await retry({ exec, readSettings: () => settings })).failed[0]).toMatchObject({ reason, counted: { status: 'marked' } });
  expect(store()[0]).toMatchObject({ refusals: 1, attempt: 1, cause: reason, nextRetryAt: new Date(instant + 300_000).toISOString() });
  save([manual()]);
  const markRefused = vi.fn((...args) => infra.markManualRefusalUnderLock(...args));
  expect((await daemon({ exec, readSettings: () => settings, markRefused })).failed[0].reason).toBe(reason);
  expect(markRefused).toHaveBeenCalledOnce(); expect(store()[0].refusals).toBe(1); expect(exec).not.toHaveBeenCalled();
  expect((await daemon({ exec, readSettings: () => settings })).waiting).toHaveLength(1);
});
it('T8 locked accounting isolates concurrent entries and refuses stale snapshots', () => {
  save([manual(), { ...manual(), num: 'other', ref: 'lane/other' }]);
  const other = store()[1], expectHandle = { ref: manual().ref, sha };
  const mark = () => infra.markManualRefusalUnderLock('t-manual', 'manual-origin not admitted in held', { path, now: instant, expect: expectHandle });
  expect(mark().status).toBe('marked'); expect(mark().status).toBe('not-due'); expect(store()[0].refusals).toBe(1); expect(store()[1]).toEqual(other);
  for (const patch of [{ sha: 'b'.repeat(40) }, { origin: undefined }, { ref: 'lane/new' }]) {
    save([{ ...manual(), ...patch }, other]); const before = readFileSync(path, 'utf8');
    expect(mark().status).toBe('replaced'); expect(readFileSync(path, 'utf8')).toBe(before);
  }
  save([other]); expect(mark().status).toBe('gone');
});
it('T8 contention and unreadable evidence never write without a required lock', () => {
  save([manual()]); const before = readFileSync(path, 'utf8'); writeFileSync(path + '.lock', 'held'); utimesSync(path + '.lock', new Date(instant), new Date(instant));
  let clock = instant; vi.spyOn(Date, 'now').mockImplementation(() => clock++);
  expect(infra.markManualRefusalUnderLock('t-manual', 'held', { path, now: instant, expect: manual(), lockOptions: { timeoutMs: 0 } }).status).toBe('lock-unavailable');
  expect(readFileSync(path, 'utf8')).toBe(before); unlinkSync(path + '.lock');
  for (const raw of ['{', '{}', JSON.stringify([manual(), manual()]), JSON.stringify([{ ...manual(), body: 'x'.repeat(1024 * 1024) }])]) {
    writeFileSync(path, raw);
    expect(infra.markManualRefusalUnderLock('t-manual', 'held', { path, now: instant, expect: manual() }).status).toBe('lock-unavailable');
    expect(readFileSync(path, 'utf8')).toBe(raw);
  }
});
it('T8 a concurrent append survives the locked mark and cap reasons come from live state', async () => {
  save([manual()]); const other = { ...manual(), num: 'new', ref: 'lane/new' };
  const result = await daemon({ readSettings: () => ({ held: true }), markRefused: (...args) => {
    save([...store(), other]); return infra.markManualRefusalUnderLock(...args);
  } });
  expect(result.failed).toHaveLength(1); expect(store()[1]).toEqual(other);
  save([{ ...manual(), refusals: 12 }]);
  expect((await daemon({ readSettings: () => ({ held: true }) })).surfaced[0].reason).toBe('refusal-cap');
});
it.each(['refusal-cap', 'attempt-cap', 'lock-unavailable', 'gone', 'replaced'])('T7 daemon maps locked result %s without snapshot eligibility', async reason => {
  save([manual()]); const capped = reason.endsWith('cap');
  const markRefused = vi.fn(() => ({ status: capped ? 'capped' : reason, reason })), exec = vi.fn();
  const report = await daemon({ readSettings: () => ({ held: true }), markRefused, exec });
  expect(markRefused).toHaveBeenCalledOnce(); expect(exec).not.toHaveBeenCalled();
  if (capped) expect(report.surfaced[0].reason).toBe(reason);
  else if (reason === 'lock-unavailable') expect(report.waiting).toHaveLength(1);
  else expect(report.failed.concat(report.waiting, report.surfaced)).toEqual([]);
});
it.each(['child', 'daemon'])('T8b settings revoke at the %s launch boundary and count once', async boundary => {
  save([manual()]); let reads = 0;
  const readSettings = () => ++reads === 1 ? { mode: 'lift' } : { only: true, ids: [] };
  const exec = vi.fn(command => { expect(command).toBe('git'); return sha; });
  const report = boundary === 'child' ? await retry({ exec, readSettings }) : await daemon({ exec, readSettings });
  expect(report.failed[0].reason).toBe('manual-origin not admitted in only'); expect(store()[0].refusals).toBe(1);
  expect(exec.mock.calls.some(([cmd]) => cmd === 'node')).toBe(false);
});
it('T12 refusal cap survives lift until explicit rearm then resumes', async () => {
  save([manual()]); let clock = instant;
  for (let count = 1; count <= 12; count++, clock += 300_001) {
    await retry({ now: () => clock, readSettings: () => ({ held: true }) }); expect(store()[0].refusals).toBe(count);
  }
  expect(infra.deriveInfraByNum(store(), clock)['t-manual'].capped).toBe(true);
  expect((await retry({ now: () => clock }, ['--max-auto-rearms=2'])).surfaced[0].reason).toBe('refusal-cap');
  vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
  await infra.runInfraBlocked(['rearm', '--num=t-manual'], ports({ now: () => clock }));
  expect((await retry({ now: () => clock + 1 })).resumed).toEqual([{ num: 't-manual', pr: 77 }]); expect(store()).toEqual([]);
});
it('T14 timed-out daemon retains record; existing PR number resumes without attempt spending', async () => {
  save([manual()]); const before = readFileSync(path, 'utf8');
  let livePr = null;
  expect((await daemon({ exec: () => { livePr = 77; throw Object.assign(Error('child timeout after PR opened'), { signal: 'SIGTERM' }); } })).timedOut).toBe(true);
  expect(livePr).toBe(77);
  expect(readFileSync(path, 'utf8')).toBe(before);
  const report = await retry({ exec: command => command === 'git' ? sha : JSON.stringify({ pr: livePr, reason: 'opened' }) });
  expect(report.resumed).toEqual([{ num: 't-manual', pr: 77 }]); expect(store()).toEqual([]);
});
