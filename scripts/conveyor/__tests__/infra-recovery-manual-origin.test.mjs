import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, chmodSync, utimesSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as infra from '../infra-blocked.mjs';
import { cliRetryInfraBlocked } from '../../../skills-src/conveyor/build-dispatch-daemon.mjs';
import { assertRuntimeAdmitted, withRuntimeAdmission, withRuntimeAdmissionTick, readRuntimeRecoveryIdentity } from '../../lib/runtime-admission.mjs';
import { retryChild } from '../soak/breaks/infra-recovery-manual-origin.mjs';

const NOW = Date.parse('2026-12-10T16:00:00Z'), SHA = 'a'.repeat(40);
const admission = { assertRuntimeAdmitted, withRuntimeAdmission };
const manual = (extra = {}) => ({ num: 'a-b', ref: 'lane/a-b', sha: SHA, base: 'main', repo: null, body: null,
  firstFailedAt: null, lastAttemptAt: null, origin: 'manual', groupMembers: [],
  cause: 'network', attempt: 1, refusals: 0, nextRetryAt: new Date(NOW).toISOString(), ...extra });
let dir, path;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'manual-origin-')); path = join(dir, 'infra.json'); vi.stubEnv('CONVEYOR_INFRA_FILE', path); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); rmSync(dir, { recursive: true, force: true }); });
const save = rows => writeFileSync(path, JSON.stringify(rows));
const bytes = () => readFileSync(path, 'utf8');
const rows = () => JSON.parse(bytes());
const readIdentity = card => readRuntimeRecoveryIdentity(card, { root: dir });
async function retry(settings, extra = {}) {
  let report;
  await infra.runInfraBlocked(['retry'], { admission, cwd: dir, path, now: () => NOW, readIdentity,
    readContext: () => null, readSettings: () => settings, fetchStatus: async () => ({ reachable: true, indicator: 'none' }),
    readLocalSlug: () => 'fixture/repo', writeReport: text => { report = JSON.parse(text); }, ...extra });
  return report;
}
async function daemon(settings, extra = {}) {
  return withRuntimeAdmissionTick(typeof settings === 'function' ? settings : () => settings, () => cliRetryInfraBlocked({
    env: { CONVEYOR_INFRA_FILE: path }, home: dir, cwd: dir, now: () => 0,
    readEntries: () => infra.readInfraStore(path), readContext: () => null, readIdentity,
    markRefused: (num, reason, options) => infra.markManualRefusalUnderLock(num, reason, { ...options, path, now: NOW }), ...extra }));
}
it('T1 producer markers distinguish unset, empty and dispatch context', () => {
  for (const env of [{}, { WE_BUILD_PR_CONTEXT: '' }]) expect(infra.infraRecordOrigin(env)).toEqual({ origin: 'manual', groupMembers: [] });
  expect(infra.infraRecordOrigin({ WE_BUILD_PR_CONTEXT: 'ctx' })).toEqual({ builderContext: 'ctx' });
});

// Real producer and store, local-only clones; loaders replace unrelated admission/host ports.
function producer(context) {
  const primary = join(dir, 'primary'), lane = join(dir, 'lane'), origin = join(dir, 'origin.git'), bin = join(dir, 'bin');
  mkdirSync(bin); mkdirSync(primary);
  const env = { PATH: `${bin}:/usr/bin:/bin`, HOME: dir, TMPDIR: dir, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
    WE_BUILD_PR_CONTEXT: context, WE_POLICY_CASCADE_LOG: '0', GIT_AUTHOR_DATE: new Date(NOW).toISOString(), GIT_COMMITTER_DATE: new Date(NOW).toISOString() };
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 10_000, maxBuffer: 1024 * 1024 });
  git(primary, 'init', '-b', 'main'); git(primary, 'config', 'user.name', 'Fixture'); git(primary, 'config', 'user.email', 'fixture@example.test');
  writeFileSync(join(primary, 'README.md'), 'fixture'); git(primary, 'add', '.'); git(primary, 'commit', '-m', 'fix: fixture');
  git(dir, 'clone', '--bare', primary, origin); git(primary, 'remote', 'add', 'origin', origin);
  git(dir, 'clone', '--shared', primary, lane); git(lane, 'remote', 'set-url', 'origin', origin);
  const script = fileURLToPath(new URL('../../pr-land.mjs', pathToFileURL(import.meta.filename)));
  const gh = join(bin, 'gh');
  writeFileSync(gh, '#!/bin/sh\nif [ "$1 $2" = "pr create" ]; then echo "HTTP 502 Bad Gateway" >&2; exit 1; fi\necho "[]"\n'); chmodSync(gh, 0o755);
  const stubs = {
    '/operations/canonical-audit-gate.mjs': 'export const checkCanonicalAuditForOpen = () => ({ok:true});',
    '/lib/soak-precheck-at-open.mjs': 'export const soakPrecheckEnabled = () => false;',
    '/lib/pr-limit.mjs': 'export const countOpenPrsForRepo = () => ({count:0,limit:15}); export const isBranchAllowedLive = () => false; export const isGlobalOffLive = () => false;',
    '/lib/pr-size-admission.mjs': 'export const createSizeAdmissionRunner = () => async r => ({body:r.body,status:"small"});',
    '/conveyor/fix-procedure.mjs': 'export const pushRefusal = () => null; export const callerIdentity = () => ({}); export const repoKeyForCheckout = () => "we";',
    '/lib/verify-lane-gate.mjs': 'export const initializeVerifierIdentity = () => {};',
    '/lib/lane-verify.mjs': 'export const readVerifyMarker = () => null; export const verifyGateDecision = () => ({ok:true});',
    '/operations/build-pr-authorship.mjs': 'export const producerBuildContext = () => null;',
    '/lib/gh-throttle.mjs': 'import {execFileSync} from "node:child_process"; export const runGhSync = (args,opts) => execFileSync("gh",args,{...opts,timeout:10000,maxBuffer:1048576});',
  };
  const loader = join(dir, 'loader.mjs'), preload = join(dir, 'preload.mjs');
  writeFileSync(loader, `const stubs=${JSON.stringify(stubs)}; export async function resolve(s,c,next) {
    const k=Object.keys(stubs).find(k=>s.endsWith(k)); if(k && !c.parentURL?.startsWith('data:')) {
      const original=new URL(s,c.parentURL).href;
      return {url:'data:text/javascript,'+encodeURIComponent('export * from '+JSON.stringify(original)+';'+stubs[k]),shortCircuit:true};
    } return next(s,c); }`);
  writeFileSync(preload, `import cp from 'node:child_process'; import {syncBuiltinESMExports,register} from 'node:module'; Date.now=()=>${NOW};
    const exec=cp.execFileSync; cp.execFileSync=(cmd,args,opts)=> {
      if(cmd==='node') return ''; if(cmd!=='git' && cmd!=='gh') throw new Error('unexpected host call '+cmd);
      return exec(cmd,args,{...opts,timeout:10000,maxBuffer:1048576});
    }; syncBuiltinESMExports(); register(${JSON.stringify(pathToFileURL(loader).href)});`);
  const child = spawnSync(process.execPath, ['--import', preload, script, '--ref=lane/t-manual', '--json', '--no-wait', '--no-require-verified',
    '--title=fix: manual fixture', '--body=Fixture recovery'], { cwd: lane, env, encoding: 'utf8', timeout: 60_000, maxBuffer: 2 * 1024 * 1024 });
  expect(child.error).toBeUndefined();
  expect(child.status, child.stderr + child.stdout).toBe(4);
  expect(JSON.parse(child.stdout.trim().split('\n').at(-1))).toMatchObject({ reason: 'blocked-on-infra', recorded: true });
  return JSON.parse(readFileSync(join(primary, '.conveyor/infra-blocked.json'), 'utf8'))[0];
}
it.each(['', 'ctx'])('T1b real pr-land failed-create producer persists context %j', context => {
  const row = producer(context);
  expect(row.num).toBe('t-manual');
  if (context) { expect(row.builderContext).toBe('ctx'); expect(row).not.toHaveProperty('origin'); expect(row).not.toHaveProperty('groupMembers'); }
  else { expect(row).toMatchObject({ origin: 'manual', groupMembers: [] }); expect(row).not.toHaveProperty('builderContext'); }
}, 70_000);
it('T2 store round trip and re-record remove an obsolete manual marker, retaining known groups', () => {
  const first = infra.recordInfraBlock([], manual(), NOW);
  expect(infra.parseInfraStore(infra.serializeInfraStore(first))[0]).toMatchObject({ origin: 'manual', groupMembers: [] });
  const changed = infra.recordInfraBlock(first, { num: 'a-b', ref: 'lane/a-b', sha: 'b'.repeat(40) }, NOW);
  expect(changed[0]).not.toHaveProperty('origin');
  const rebuilt = infra.parseInfraStore(infra.serializeInfraStore(infra.recordInfraBlock(first, manual({ sha: 'b'.repeat(40) }), NOW)))[0];
  expect(infra.infraRecoveryCard(rebuilt)).toBe(rebuilt);
  expect(rebuilt).not.toHaveProperty('builderContext');
  const grouped = infra.recordInfraBlock([manual({ origin: undefined, groupMembers: ['12'] })], manual({ sha: 'b'.repeat(40) }), NOW)[0];
  expect(() => infra.infraRecoveryCard(grouped)).toThrow('unproven infra recovery identity');
});
it('T3 accepts only the complete manual gate-1 proof', () => {
  const entry = manual(); expect(infra.infraRecoveryCard(entry)).toBe(entry);
  for (const extra of [{ builderContext: 'ctx' }, { builderContext: '' }, { groupMembers: undefined }, { groupMembers: null },
    { groupMembers: ['12'] }, { groupMembers: {} }, { ref: 'a-b' }]) {
    expect(() => infra.infraRecoveryCard(manual(extra))).toThrow('unproven infra recovery identity');
  }
});
it.each(['other', 1, null, 'Manual'])('T3b raw origin %j survives parsing and refuses both paths', async origin => {
  save([manual({ num: '12', ref: 'lane/12', origin })]);
  expect(infra.readInfraStore(path)[0].origin).toBe(origin);
  const exec = vi.fn(), before = bytes();
  expect((await daemon({ mode: 'lift' }, { exec })).failed[0].reason).toBe('unproven infra recovery identity');
  expect((await retry({ mode: 'lift' }, { exec })).failed[0].reason).toBe('unproven infra recovery identity');
  expect(bytes()).toBe(before); expect(exec).not.toHaveBeenCalled();
  const legacy = { num: '12', groupMembers: [] }; expect(infra.infraRecoveryCard(legacy)).toBe(legacy);
});
it.each([null, 123])('T3 malformed manual builderContext %j stays present and refuses both paths', async builderContext => {
  save([manual({ builderContext })]); const before = bytes(), exec = vi.fn();
  expect((await daemon({ mode: 'lift' }, { exec })).failed[0].reason).toBe('unproven infra recovery identity');
  expect((await retry({ mode: 'lift' }, { exec })).failed[0].reason).toBe('unproven infra recovery identity');
  expect(bytes()).toBe(before); expect(exec).not.toHaveBeenCalled();
});
it.each(['mismatch', 'unmarked'])('T4/T5 %s refuses both gates without writing or executing', async kind => {
  const entry = manual(kind === 'mismatch' ? { ref: 'lane/a-c' } : { origin: undefined, groupMembers: undefined });
  save([entry]); const before = bytes(), exec = vi.fn();
  expect((await daemon({ mode: 'lift' }, { exec })).failed[0].reason).toBe('unproven infra recovery identity');
  expect((await retry({ mode: 'lift' }, { exec })).failed[0].reason).toBe('unproven infra recovery identity');
  expect(bytes()).toBe(before); expect(exec).not.toHaveBeenCalled();
});
it('T6 daemon to child to pr-land admits manual under lift and pins the recorded sha', async () => {
  save([manual()]); const trace = join(dir, 'exec.jsonl');
  const parent = await daemon({ mode: 'lift' }, { exec: () => retryChild({ root: dir, path, now: NOW, settings: { mode: 'lift' }, sha: SHA, trace }) });
  expect(parent.resumed).toEqual([{ num: 'a-b', pr: 77 }]);
  const calls = readFileSync(trace, 'utf8').trim().split('\n').map(JSON.parse);
  expect(calls.at(-1).args).toEqual(expect.arrayContaining([`--sha=${SHA}`, '--no-require-verified'])); expect(rows()).toEqual([]);
});
it.each([['held', { held: true }], ['only', { only: true, ids: ['a-b'] }]])('T7 %s refuses and counts in child and daemon', async (mode, settings) => {
  const reason = `manual-origin not admitted in ${mode}`, exec = vi.fn(); save([manual()]);
  expect((await retry(settings, { exec })).failed[0]).toMatchObject({ reason, counted: { reason: 'marked' } });
  expect(rows()[0]).toMatchObject({ attempt: 1, refusals: 1, cause: reason, nextRetryAt: new Date(NOW + 300_000).toISOString() });
  save([manual()]); const markRefused = vi.fn((num, why, opts) => infra.markManualRefusalUnderLock(num, why, { ...opts, path, now: NOW }));
  expect((await daemon(settings, { exec, markRefused })).failed[0].reason).toBe(reason);
  expect(markRefused).toHaveBeenCalledTimes(1); expect(rows()[0].refusals).toBe(1); expect(exec).not.toHaveBeenCalled();
  expect((await daemon(settings, { exec })).waiting[0].num).toBe('a-b');
});
it.each([['refusal-cap', { refusals: 12 }], ['attempt-cap', { attempt: 6 }]])('T7 daemon reports the locked %s', async (reason, extra) => {
  save([manual(extra)]); const exec = vi.fn();
  expect((await daemon({ held: true }, { exec })).surfaced[0]).toMatchObject({ num: 'a-b', reason });
  expect(exec).not.toHaveBeenCalled(); expect(infra.deriveInfraByNum(rows(), NOW)['a-b'].capped).toBe(true);
});
it('T7 daemon calls the locked authority despite a waiting snapshot; removed/replaced rows are omitted', async () => {
  const entry = manual({ nextRetryAt: new Date(NOW + 300_000).toISOString() }); save([manual()]);
  const markRefused = vi.fn((num, reason, opts) => infra.markManualRefusalUnderLock(num, reason, { ...opts, path, now: NOW }));
  const report = await daemon({ held: true }, { readEntries: () => [entry], markRefused, exec: vi.fn() });
  expect(report.failed[0].reason).toBe('manual-origin not admitted in held'); expect(markRefused).toHaveBeenCalledTimes(1);
  expect(rows()[0].refusals).toBe(1);
  for (const reason of ['gone', 'replaced']) expect((await daemon({ held: true }, { readEntries: () => [entry], markRefused: () => ({ reason }) })).failed).toEqual([]);
});
it('T8 locked marks preserve other/concurrent entries and charge a due snapshot only once', () => {
  const entry = manual(), other = manual({ num: 'other', ref: 'lane/other' }); save([entry, other]);
  const opts = { path, now: NOW, expect: entry }, reason = 'manual-origin not admitted in held';
  save([...rows(), manual({ num: 'new', ref: 'lane/new' })]);
  expect(infra.markManualRefusalUnderLock('a-b', reason, opts).reason).toBe('marked');
  const before = bytes(); expect(infra.markManualRefusalUnderLock('a-b', reason, opts).reason).toBe('not-due'); expect(bytes()).toBe(before);
  expect(rows().find(e => e.num === 'other')).toEqual(other); expect(rows().find(e => e.num === 'new')).toBeDefined();
  expect(rows()[0].refusals).toBe(1);
});
it.each(['sha', 'origin', 'ref', 'gone'])('T8 locked mark refuses a live %s replacement/removal', kind => {
  const entry = manual(); save(kind === 'gone' ? [] : [manual({ [kind]: kind === 'origin' ? undefined : 'changed' })]); const before = bytes();
  expect(infra.markManualRefusalUnderLock('a-b', 'manual-origin not admitted in held', { path, now: NOW, expect: entry }).reason)
    .toBe(kind === 'gone' ? 'gone' : 'replaced'); expect(bytes()).toBe(before);
});
function holdLock() {
  writeFileSync(`${path}.lock`, 'fixture'); utimesSync(`${path}.lock`, NOW / 1000, NOW / 1000);
  let clock = NOW; vi.spyOn(Date, 'now').mockImplementation(() => (clock += 1000));
}
it('T8 lock contention refuses the write and the daemon reports waiting; throwing marks also wait', async () => {
  save([manual()]); holdLock(); const before = bytes(), exec = vi.fn();
  expect(infra.markManualRefusalUnderLock('a-b', 'held', { path, now: NOW, expect: manual() }).reason).toBe('lock-unavailable');
  expect((await daemon({ held: true }, { exec })).waiting[0].num).toBe('a-b');
  expect((await daemon({ held: true }, { exec, markRefused: () => { throw new Error('IO'); } })).waiting[0].reason).toContain('lock-unavailable');
  expect(bytes()).toBe(before); expect(exec).not.toHaveBeenCalled();
});
it('T8b both launch boundaries reread lift to only and count exactly once', async () => {
  const exec = vi.fn(cmd => cmd === 'git' ? SHA : '{"pr":77}');
  for (const parent of [false, true]) {
    save([manual()]); let reads = 0; const readSettings = () => ++reads === 1 ? { mode: 'lift' } : { only: true, ids: [] };
    const report = parent ? await daemon(readSettings, { exec }) : await retry(null, { exec, readSettings });
    expect(report.failed[0].reason).toBe('manual-origin not admitted in only'); expect(rows()[0].refusals).toBe(1);
  }
  expect(exec.mock.calls.filter(([cmd]) => cmd === 'node')).toEqual([]);
});
async function stamp(args = [], extra = {}) {
  let report;
  const code = await infra.runInfraBlocked(['stamp-manual', '--num=a-b', `--sha=${SHA}`, ...args], { path, cwd: dir, now: () => NOW,
    readLocalSlug: () => 'fixture/repo', exec: () => `${SHA}\trefs/heads/lane/a-b\n`, writeReport: text => { report = JSON.parse(text); }, ...extra });
  return { code, report };
}
const old = extra => { const { origin, groupMembers, ...e } = manual({ attempt: 6, refusals: 12, ...extra }); return e; };
it('T10 stamp-manual stamps and rearms an exactly checked raw entry', async () => {
  save([old()]); expect(await stamp()).toEqual({ code: 0, report: { stamped: true, num: 'a-b' } });
  expect(rows()[0]).toMatchObject({ origin: 'manual', groupMembers: [], attempt: 1, refusals: 0, nextRetryAt: new Date(NOW).toISOString() });
});
it.each([
  ['bad-args', ['--num=']], ['bad-args', ['--sha=']], ['bad-args', [`--sha=${'a'.repeat(39)}`]], ['bad-args', [`--sha=${'z'.repeat(40)}`]],
  ['not-found', [], []], ['ambiguous', [], [old(), old()]], ['store-unreadable', [], {}], ['store-unreadable', [], '{'],
  ...[{ builderContext: 'ctx' }, { builderContext: 123 }, { builderContext: null }].map(e => ['has-builder-context', [], [old(e)]]),
  ...['manual', 'other', null].map(origin => ['already-stamped', [], [{ ...old(), origin }]]),
  ...[[], null].map(groupMembers => ['has-group', [], [{ ...old(), groupMembers }]]),
  ['num-ref-mismatch', [], [old({ ref: 'lane/a-c' })]], ['num-ref-mismatch', [], [old({ ref: 'a-b' })]],
  ['sha-mismatch', [], [old({ sha: 'b'.repeat(40) })]], ['sha-mismatch', [], [old({ sha: SHA.slice(0, 7) })]],
  ['cross-repo', [], [old({ repo: 'other/repo' })]],
])('T10 stamp refuses %s raw evidence %j %j without writing', async (reason, args, entries = [old()]) => {
  if (typeof entries === 'string') writeFileSync(path, entries); else save(entries);
  const before = bytes(); expect(await stamp(args)).toEqual({ code: 1, report: { stamped: false, num: args.includes('--num=') ? '' : 'a-b', reason } }); expect(bytes()).toBe(before);
});
it.each(['throw', 'timeout', '', 'double', 'blank-line', 'hex', 'ref', 'moved', 'locked', 'sha-race', 'context-race', 'origin-race'])('T10 stamp refuses %s after the snapshot', async scenario => {
  save([old()]); let expected = bytes(); const exec = vi.fn(() => {
    if (scenario === 'throw' || scenario === 'timeout') throw Object.assign(new Error('ls-remote'), { signal: scenario === 'timeout' ? 'SIGKILL' : undefined });
    if (scenario === 'locked') holdLock();
    const edits = { 'sha-race': { sha: 'b'.repeat(40) }, 'context-race': { builderContext: 123 }, 'origin-race': { origin: null } };
    if (edits[scenario]) { save([{ ...old(), ...edits[scenario] }]); expected = bytes(); }
    const line = `${SHA}\trefs/heads/lane/a-b\n`;
    return scenario === '' ? '' : scenario === 'double' ? line + line : scenario === 'blank-line' ? line + '\n' : scenario === 'hex' ? line.replace(SHA, 'z'.repeat(40))
      : scenario === 'ref' ? line.replace('lane/a-b', 'lane/other') : scenario === 'moved' ? line.replace(SHA, 'b'.repeat(40)) : line;
  });
  const reason = { moved: 'tip-moved', locked: 'lock-unavailable', 'sha-race': 'sha-mismatch', 'context-race': 'has-builder-context', 'origin-race': 'already-stamped' }[scenario] || 'ls-remote-failed';
  expect((await stamp([], { exec })).report).toEqual({ stamped: false, num: 'a-b', reason }); expect(bytes()).toBe(expected);
});
it.each([[], ['--num=a-b'], [`--sha=${SHA}`], ['--num=a-b', `--sha=${SHA}\n`]].map(args => [args]))('T10 missing/excess arguments %j refuse with no write', async args => {
  save([old()]); const before = bytes(); let report;
  expect(await infra.runInfraBlocked(['stamp-manual', ...args], { path, cwd: dir, now: () => NOW, writeReport: text => { report = JSON.parse(text); } })).toBe(1);
  expect(report).toMatchObject({ stamped: false, reason: 'bad-args' }); expect(bytes()).toBe(before);
});
it.each(['missing', 'malformed', 'ambiguous'])('T8/T10 %s store evidence holds without writing', async kind => {
  if (kind === 'malformed') writeFileSync(path, '{');
  if (kind === 'ambiguous') save([old(), old()]);
  const before = kind === 'missing' ? undefined : bytes();
  expect(infra.markManualRefusalUnderLock('a-b', 'held', { path, now: NOW, expect: manual() }).reason).toBe('lock-unavailable');
  expect((await stamp()).report.reason).toBe(kind === 'ambiguous' ? 'ambiguous' : 'store-unreadable');
  if (before !== undefined) expect(bytes()).toBe(before);
});
it('T10 ls-remote strips GIT_* and bounds cwd, output, time and signal; unreadable local slug refuses', async () => {
  save([old({ repo: 'fixture/repo' })]); vi.stubEnv('GIT_DIR', 'host'); vi.stubEnv('GIT_OTHER', 'host');
  const exec = vi.fn(() => `${SHA}\trefs/heads/lane/a-b\n`); expect((await stamp([], { exec })).code).toBe(0);
  expect(exec.mock.calls[0]).toMatchObject(['git', ['ls-remote', 'origin', 'refs/heads/lane/a-b'], { cwd: dir, timeout: 60_000, maxBuffer: 1024 * 1024, killSignal: 'SIGKILL' }]);
  expect(Object.keys(exec.mock.calls[0][2].env).filter(k => k.startsWith('GIT_'))).toEqual([]);
  save([old({ repo: 'fixture/repo' })]); expect((await stamp([], { readLocalSlug: () => null })).report.reason).toBe('cross-repo');
});
it.each(['unknown', 'only', 'malformed', 'identity'])('T11 non-manual %s admission retains evidence without charging either budget', async kind => {
  const { origin, ...entry } = manual({ num: '12', ref: 'lane/12', groupMembers: kind === 'unknown' ? undefined : [],
    ...(kind === 'identity' ? { builderContext: 'broken' } : {}) });
  save([entry]); const before = bytes(), exec = vi.fn();
  const report = await retry(kind === 'only' ? { only: true, ids: [] } : { held: true }, { exec });
  expect(report.failed[0].admission).toBe(true); expect(bytes()).toBe(before); expect(exec).not.toHaveBeenCalled();
});
it('T12 refusal cap survives lift until declared rearm, then resumes and removes the entry', async () => {
  save([manual()]); let clock = NOW; const exec = vi.fn(cmd => cmd === 'git' ? SHA : '{"pr":77}');
  for (let i = 1; i <= 12; i++, clock += 300_001) { await retry({ held: true }, { exec, now: () => clock }); expect(rows()[0].refusals).toBe(i); }
  expect((await retry({ mode: 'lift' }, { exec, now: () => clock })).surfaced[0].reason).toBe('refusal-cap');
  expect(infra.deriveInfraByNum(rows(), clock)['a-b'].capped).toBe(true); expect(exec).not.toHaveBeenCalled();
  await infra.runInfraBlocked(['rearm', '--num=a-b'], { path, cwd: dir, now: () => clock });
  expect((await retry({ mode: 'lift' }, { exec, now: () => clock })).resumed).toEqual([{ num: 'a-b', pr: 77 }]); expect(rows()).toEqual([]);
});
it('T14 timeout retains the record; an existing head PR returns pr:77 and is removed on replay', async () => {
  save([manual()]); const before = bytes();
  const opened = vi.fn(cmd => cmd === 'git' ? SHA : '{"pr":77}');
  const exec = vi.fn(() => {
    expect(infra.resumeOpen(manual(), { cwd: dir, admission, readIdentity, readSettings: () => ({ mode: 'lift' }), exec: opened })).toMatchObject({ prNumber: 77 });
    throw Object.assign(new Error('opened but killed before removal'), { signal: 'SIGTERM' });
  });
  expect(await daemon({ mode: 'lift' }, { exec })).toMatchObject({ timedOut: true }); expect(bytes()).toBe(before);
  expect(opened.mock.calls.at(-1)[0]).toBe('node');
  // pr-land reuses listOpenByHead's number and every later emit carries Number(prNum), including check-timeout.
  const child = await retry({ mode: 'lift' }, { exec: cmd => cmd === 'git' ? SHA : '{"pr":77,"reason":"opened"}' });
  expect(child.resumed).toEqual([{ num: 'a-b', pr: 77 }]); expect(rows()).toEqual([]);
});
