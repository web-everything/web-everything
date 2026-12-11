import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, utimesSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as infra from '../infra-blocked.mjs';
import * as runtime from '../../lib/runtime-admission.mjs';
import { cliDispatch, cliRetryInfraBlocked } from '../../../skills-src/conveyor/build-dispatch-daemon.mjs';

vi.mock('../../lib/dispatch-routing-policy-io.mjs', () => ({ routingPolicyEnv: () => ({}), resolveOperationRoute: vi.fn() }));
const NOW = Date.parse('2026-12-10T20:00:00Z'), sha = 'a'.repeat(40);
const lift = { mode: 'lift' }, admission = runtime;
let dir, path;
const manual = (extra = {}) => ({ num: 'test-manual', ref: 'lane/test-manual', sha, origin: 'manual', groupMembers: [], attempt: 1, refusals: 0, nextRetryAt: new Date(NOW - 1).toISOString(), ...extra });
const save = rows => writeFileSync(path, JSON.stringify(rows));
const bytes = () => readFileSync(path, 'utf8');
const readIdentity = card => runtime.readRuntimeRecoveryIdentity(card, { root: dir });
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'manual-origin-')); path = join(dir, 'infra.json');
  vi.spyOn(Date, 'now').mockReturnValue(NOW);
  vi.stubEnv('CONVEYOR_INFRA_FILE', path); vi.stubEnv('TMPDIR', dir);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); rmSync(dir, { recursive: true, force: true }); });
async function retry(settings = lift, extra = {}) {
  let report;
  await infra.runInfraBlocked(['retry', '--max-auto-rearms=0'], { admission, path, cwd: dir, now: Date.now, readIdentity,
    readSettings: () => settings, readLocalSlug: () => null, fetchStatus: async () => ({ reachable: true, indicator: 'none' }),
    exec: command => command === 'git' ? sha : '{"pr":77}', writeReport: text => { report = JSON.parse(text); }, ...extra });
  return report;
}
const tick = (settings, extra = {}) => runtime.withRuntimeAdmissionTick(() => settings, () => cliRetryInfraBlocked({
  env: { CONVEYOR_INFRA_FILE: path }, home: dir, now: () => 0, readIdentity, ...extra,
}));
it('T1 requires the explicit manual flag; dispatch context always wins', () => {
  for (const env of [{}, { WE_BUILD_PR_CONTEXT: '' }, { WE_MANUAL_BUILD: 'true' }]) expect(infra.infraRecordOrigin(env)).toEqual({});
  expect(infra.infraRecordOrigin({ WE_MANUAL_BUILD: '1' })).toEqual({ origin: 'manual', groupMembers: [] });
  expect(infra.infraRecordOrigin({ WE_MANUAL_BUILD: '1', WE_BUILD_PR_CONTEXT: '' })).toEqual({ origin: 'manual', groupMembers: [] });
  expect(infra.infraRecordOrigin({ WE_MANUAL_BUILD: '1', WE_BUILD_PR_CONTEXT: 'ctx' })).toEqual({ builderContext: 'ctx' });
});
// Real producer; only the forge and independent pre-open gates are substituted. All Git calls are injected.
function producer(env) {
  const lane = join(dir, 'lane'), primary = join(dir, 'primary');
  mkdirSync(join(lane, '.git/objects/info'), { recursive: true });
  mkdirSync(join(primary, '.git/objects'), { recursive: true });
  writeFileSync(join(lane, '.git/objects/info/alternates'), join(primary, '.git/objects'));
  const script = resolve(dirname(fileURLToPath(import.meta.url)), '../../pr-land.mjs');
  const stubs = {
    './operations/canonical-audit-gate.mjs': 'export const checkCanonicalAuditForOpen = () => ({ok:true});',
    './lib/lane-verify.mjs': 'export const readVerifyMarker = () => null; export const verifyGateDecision = () => ({ok:true});',
    './lib/soak-precheck-at-open.mjs': 'export const soakPrecheckEnabled = () => true; export const soakPrecheckAtOpen = () => ({ok:true});',
    './lib/pr-limit.mjs': 'export const countOpenPrsForRepo = () => ({count:0,limit:15});',
    './lib/pr-size-admission.mjs': 'export const createSizeAdmissionRunner = () => async r => ({body:r.body,status:"small"});',
    './conveyor/fix-procedure.mjs': 'export const pushRefusal = () => null; export const repoKeyForCheckout = () => "we";',
    './operations/build-pr-authorship.mjs': 'export const producerBuildContext = () => null; export const checkpointBuildPr = () => ({ok:true});',
    './lib/forge-land-provider.mjs': `export const createGhLandProvider = () => ({listOpenByHead:()=>[],create:()=>{
      const e=new Error('HTTP 502 Bad Gateway'); e.stderr='HTTP 502 Bad Gateway'; throw e; }});`,
  };
  const loader = join(dir, 'loader.mjs'), preload = join(dir, 'preload.mjs');
  writeFileSync(loader, `const stubs=${JSON.stringify(stubs)}; export async function resolve(s,c,next){
    if(c.parentURL===${JSON.stringify(pathToFileURL(script).href)} && stubs[s]) return {url:'data:text/javascript,'+
      encodeURIComponent('export * from '+JSON.stringify(new URL(s,c.parentURL).href)+';'+stubs[s]),shortCircuit:true};
    return next(s,c); }`);
  writeFileSync(preload, `import cp from 'node:child_process'; import {syncBuiltinESMExports,register} from 'node:module';
    cp.execFileSync=(cmd,args)=>{if(cmd==='node')return ''; if(cmd!=='git')throw Error('unported '+cmd);
      if(args[0]==='rev-parse')return args.includes('--absolute-git-dir')?${JSON.stringify(join(lane, '.git'))}:${JSON.stringify(sha)};
      if(args[0]==='remote')return 'https://github.com/fixture/fixture.git';
      if(args[0]==='diff')return args.includes('--name-status')?'M\\0blocks/example.ts\\0':'blocks/example.ts';
      if(args[0]==='show')throw Error('missing fixture'); if(args[0]==='log')return 'fix: fixture'; return '';};
    syncBuiltinESMExports(); register(${JSON.stringify(pathToFileURL(loader).href)});`);
  const child = spawnSync(process.execPath, ['--import', preload, script, `--repo=${lane}`, '--ref=lane/t-manual',
    '--title=fix: fixture', '--body=Fixture', '--no-wait', '--json'], { cwd: lane,
    env: { PATH: process.env.PATH, HOME: dir, TMPDIR: dir, WE_POLICY_CASCADE_LOG: '0', ...env },
    encoding: 'utf8', timeout: 60_000, maxBuffer: 2 * 1024 * 1024 });
  expect(child.error).toBeUndefined();
  expect(child.status, child.stderr + child.stdout).toBe(4);
  expect(JSON.parse(child.stdout.trim().split('\n').at(-1))).toMatchObject({ reason: 'blocked-on-infra', recorded: true });
  return infra.readInfraStore(join(primary, '.conveyor/infra-blocked.json'))[0];
}
it.each([false, true])('T1b real pr-land records the failed open, context=%s', context => {
  const row = producer({ WE_MANUAL_BUILD: '1', WE_BUILD_PR_CONTEXT: context ? 'ctx' : '' });
  expect(row).toMatchObject(context ? { builderContext: 'ctx' } : { num: 't-manual', origin: 'manual', groupMembers: [] });
  expect(Object.hasOwn(row, context ? 'origin' : 'builderContext')).toBe(false);
}, 65_000);
it('T1d daemon dispatch and retry strip an inherited manual flag', async () => {
  vi.stubEnv('WE_MANUAL_BUILD', '1');
  const dispatch = vi.fn(() => '{"dispatching":true}');
  cliDispatch({ num: '12' }, { exec: dispatch, readBase: () => sha, cwd: dir });
  expect(dispatch.mock.calls[0][2].env).not.toHaveProperty('WE_MANUAL_BUILD');
  const exec = vi.fn(() => '{}'); save([manual()]);
  await tick(lift, { env: { CONVEYOR_INFRA_FILE: path, WE_MANUAL_BUILD: '1' }, exec });
  expect(exec).toHaveBeenCalledOnce(); expect(exec.mock.calls[0][2].env).not.toHaveProperty('WE_MANUAL_BUILD');
});
it('T2 round trips manual and every present invalid origin', () => {
  for (const origin of ['manual', 'other', 1, null]) {
    const row = infra.recordInfraBlock([], manual({ origin }), NOW)[0];
    expect(infra.parseInfraStore(infra.serializeInfraStore([row]))[0]).toMatchObject({ origin, groupMembers: [] });
  }
});
it.each([{}, { origin: 'other' }, { origin: 'manual', builderContext: 'x', groupMembers: [] }, { origin: 'manual', groupMembers: null }])('T2g new sha supersedes manual provenance for call %j', call => {
  const row = infra.recordInfraBlock([manual()], { num: 'test-manual', ref: 'lane/test-manual', sha: 'b'.repeat(40), ...call }, NOW)[0];
  expect(row.origin).toBe('superseded'); expect(row.groupMembers).toEqual([]);
  expect(() => infra.infraRecoveryCard(row)).toThrow('unproven infra recovery identity');
});
it('T2b/e legacy new-sha context and group expressions stay unchanged; manual calls cannot convert them', () => {
  const legacy = { num: '12', ref: 'lane/12', sha, builderContext: 'ctx', groupMembers: ['13'] };
  const rerecord = call => infra.recordInfraBlock([legacy], { ...legacy, sha: 'b'.repeat(40), ...call }, NOW)[0];
  expect(rerecord({ origin: 'manual', groupMembers: [] })).not.toHaveProperty('origin');
  expect(rerecord({ groupMembers: null }).groupMembers).toBeNull();
  expect(rerecord({ builderContext: null }).builderContext).toBeNull();
  expect(() => infra.infraRecoveryCard(rerecord({ groupMembers: null }))).toThrow();
  const contextOnly = { ...legacy }; delete contextOnly.groupMembers;
  const lost = infra.recordInfraBlock([contextOnly], { ...contextOnly, sha: 'b'.repeat(40), builderContext: null }, NOW)[0];
  expect(() => infra.infraRecoveryCard(infra.parseInfraStore(infra.serializeInfraStore([lost]))[0])).toThrow();
  const row = infra.recordInfraBlock([manual()], manual({ sha: 'b'.repeat(40) }), NOW)[0];
  expect(infra.infraRecoveryCard(row)).toBe(row);
});
it.each([{ builderContext: null }, { builderContext: 5 }, { groupMembers: null }, { builderContext: undefined }, { groupMembers: undefined }])('T2f/h recording and persistence never change a refusal: %j', async fields => {
  const input = manual(fields); expect(() => infra.infraRecoveryCard(input)).toThrow();
  const memory = infra.recordInfraBlock([], input, NOW)[0];
  expect(() => infra.infraRecoveryCard(memory)).toThrow();
  infra.recordInfraBlockIO(input, { path, now: NOW });
  const row = infra.readInfraStore(path)[0];
  expect(() => infra.infraRecoveryCard(row)).toThrow();
  expect(() => readIdentity(row)).toThrow();
  const exec = vi.fn(); await tick(lift, { exec }); expect(exec).not.toHaveBeenCalled();
});
it.each([{ builderContext: 'x' }, { groupMembers: undefined }, { groupMembers: null }, { groupMembers: ['1'] }, { groupMembers: {} }, { ref: 'a-b' }, { ref: 'lane/wrong' }, { origin: 'other' }, { origin: null }, { origin: 'Manual' }])('T3/4 both recovery paths refuse malformed proof %j without writing', async fields => {
  const row = manual(fields), exec = vi.fn(); save([row]); const before = bytes();
  expect(() => infra.infraRecoveryCard(row)).toThrow('unproven infra recovery identity');
  expect((await tick(lift, { exec })).failed).toHaveLength(1);
  expect((await retry(lift, { exec })).failed[0]).toMatchObject({ admission: true });
  expect(exec).not.toHaveBeenCalled(); expect(bytes()).toBe(before);
});
it('T2d invalid origin survives a fresh numeric record and refuses both paths', async () => {
  const row = infra.recordInfraBlock([], manual({ num: '12', ref: 'lane/12', origin: 'other' }), NOW - 60_000)[0];
  expect(row.origin).toBe('other'); save([row]); const before = bytes(), exec = vi.fn();
  await tick(lift, { exec }); await retry(lift, { exec });
  expect(exec).not.toHaveBeenCalled(); expect(bytes()).toBe(before);
});
it('T5 unmarked historical record stays unproven; explicit legacy empty group stays accepted', async () => {
  const row = manual(); delete row.origin; delete row.groupMembers; save([row]); const before = bytes(), exec = vi.fn();
  await tick(lift, { exec }); await retry(lift, { exec });
  expect(bytes()).toBe(before); expect(exec).not.toHaveBeenCalled();
  const legacy = { num: '12', groupMembers: [] }; expect(infra.infraRecoveryCard(legacy)).toBe(legacy);
});
it.each([{ held: true }, { only: true, ids: [] }])('T11 non-manual admission holds retain the store byte for byte: %j', async settings => {
  const row = manual({ num: '12', ref: 'lane/12' }); delete row.origin;
  save([row]); const before = bytes(), exec = vi.fn();
  expect((await retry(settings, { exec })).failed[0].admission).toBe(true);
  await tick(settings, { exec }); expect(bytes()).toBe(before); expect(exec).not.toHaveBeenCalled();
});
it('T6 lift traverses parent, child and sha pin; T14 existing PR number clears a previous timeout', async () => {
  save([manual()]); const before = bytes();
  const timeout = await tick(lift, { exec: () => { throw Object.assign(Error('opened PR 77 then timed out'), { signal: 'SIGTERM' }); } });
  expect(timeout.timedOut).toBe(true); expect(bytes()).toBe(before);
  const exec = vi.fn(command => command === 'git' ? sha : '{"pr":77}');
  let child;
  await tick(lift, { exec: () => { child = retry(lift, { exec }); return '{}'; } });
  expect((await child).resumed).toEqual([{ num: 'test-manual', pr: 77 }]);
  expect(exec.mock.calls.find(([command]) => command === 'node')[1]).toEqual(expect.arrayContaining([`--sha=${sha}`, '--no-require-verified']));
  expect(infra.readInfraStore(path)).toEqual([]);
});
it.each([{ held: true }, { only: true, ids: ['test-manual'] }])('T7 refuses and counts held/only %j on both paths', async settings => {
  const reason = `manual-origin not admitted in ${settings.only ? 'only' : 'held'}`, exec = vi.fn();
  save([manual()]); const report = await retry(settings, { exec });
  expect(report.failed[0]).toMatchObject({ reason, counted: { status: 'marked' } });
  expect(infra.readInfraStore(path)[0]).toMatchObject({ refusals: 1, cause: reason, nextRetryAt: new Date(NOW + 300_000).toISOString() });
  save([manual()]); const markRefused = vi.fn((num, why, opts) => infra.markManualRefusalUnderLock(num, why, { ...opts, path }));
  expect((await tick(settings, { exec, markRefused })).failed[0]).toMatchObject({ reason });
  expect(markRefused).toHaveBeenCalledOnce(); expect(exec).not.toHaveBeenCalled();
  expect((await tick(settings, { exec })).waiting[0].reason).toBe('not-due');
});
it.each(['not-due', 'lock-unavailable', 'capped', 'gone', 'replaced'])('T7 daemon maps the locked result %s, with no snapshot eligibility check', async status => {
  save([manual({ refusals: 12 })]); const markRefused = vi.fn(() => ({ status, reason: 'attempt-cap' }));
  const report = await tick({ held: true }, { markRefused, exec: vi.fn() });
  expect(markRefused).toHaveBeenCalledOnce();
  expect(report[status === 'capped' ? 'surfaced' : 'waiting']).toHaveLength(['gone', 'replaced'].includes(status) ? 0 : 1);
  if (status === 'capped') expect(report.surfaced[0].reason).toBe('attempt-cap');
});
it('T7 unreadable settings retain and count the valid manual proof', async () => {
  save([manual()]); const exec = vi.fn();
  const report = await retry(lift, { exec, readSettings: () => { throw Error('settings unreadable'); } });
  expect(report.failed[0]).toMatchObject({ reason: 'manual-origin not admitted in held', counted: { status: 'marked' } });
  expect(exec).not.toHaveBeenCalled(); expect(infra.readInfraStore(path)[0].refusals).toBe(1);
});
it('T7b deadline leaves four seconds: defer instead of waiting for a lock', async () => {
  save([manual()]); const markRefused = vi.fn(), times = [0, 0, 56_000];
  const report = await tick({ held: true }, { now: () => times.shift() ?? 56_000, markRefused, exec: vi.fn() });
  expect(markRefused).not.toHaveBeenCalled(); expect(report.waiting).toEqual([{ num: 'test-manual', reason: 'deadline', waitSec: 0 }]);
});
it('T8 locked live eligibility counts once and preserves concurrent additions', () => {
  const row = manual(), other = manual({ num: 'other', ref: 'lane/other' }); save([row, other]);
  const opts = { path, now: NOW, expect: row };
  expect(infra.markManualRefusalUnderLock(row.num, 'manual-origin not admitted in only', opts).status).toBe('marked');
  expect(infra.markManualRefusalUnderLock(row.num, 'same snapshot', opts).status).toBe('not-due');
  expect(infra.readInfraStore(path)[0].refusals).toBe(1);
  expect(infra.readInfraStore(path)[1]).toEqual(infra.parseInfraStore(JSON.stringify([other]))[0]);
});
it('T8 counting a manual refusal preserves unrelated duplicate rows and all their evidence', () => {
  const row = manual({ refusals: 2 });
  const first = { num: '409', ref: 'lane/409', builderContext: 'dispatch-one', groupMembers: ['409', '410'], refusals: 4, attempt: 2 };
  const duplicate = { num: '#0409', ref: 'lane/409-other', builderContext: 'dispatch-two', groupMembers: ['411'], refusals: 9, attempt: 3, evidence: { retained: true } };
  save([first, row, duplicate]);
  const reason = 'manual-origin not admitted in only';
  expect(infra.markManualRefusalUnderLock(row.num, reason, { path, now: NOW, expect: row }).status).toBe('marked');
  expect(JSON.parse(bytes())).toEqual([first, {
    ...row, cause: reason, refusals: 3,
    lastAttemptAt: new Date(NOW).toISOString(), nextRetryAt: new Date(NOW + 300_000).toISOString(),
  }, duplicate]);
});
it.each([{ sha: 'b'.repeat(40) }, { origin: undefined }, { builderContext: 'x' }, { groupMembers: null }])('T8/c changed live proof %j is replaced, byte unchanged', fields => {
  const row = manual(); save([manual(fields)]); const before = bytes();
  expect(infra.markManualRefusalUnderLock(row.num, 'held', { path, now: NOW, expect: row }).status).toBe('replaced');
  expect(bytes()).toBe(before);
});
it('T8 missing, ambiguous, malformed and contended stores refuse without writing', () => {
  const opts = { path, now: NOW, expect: manual(), timeoutMs: 0 };
  expect(infra.markManualRefusalUnderLock('test-manual', 'held', opts).status).toBe('lock-unavailable');
  save([]); expect(infra.markManualRefusalUnderLock('test-manual', 'held', opts).status).toBe('gone');
  for (const text of ['bad json', '{}', ' '.repeat(1024 * 1024 + 1), JSON.stringify([manual(), manual()])]) {
    writeFileSync(path, text); expect(infra.markManualRefusalUnderLock('test-manual', 'held', opts).status).toBe('lock-unavailable'); expect(bytes()).toBe(text);
  }
  save([manual()]); const before = bytes(); writeFileSync(`${path}.lock`, 'fixture holder'); utimesSync(`${path}.lock`, NOW / 1000, NOW / 1000);
  let time = Date.now(); vi.mocked(Date.now).mockImplementation(() => ++time);
  expect(infra.markManualRefusalUnderLock('test-manual', 'held', opts).status).toBe('lock-unavailable'); expect(bytes()).toBe(before);
});
it('T8 oversized stores hold with an operator-visible repair fallback', () => {
  writeFileSync(path, ' '.repeat(1024 * 1024 + 1)); const before = bytes();
  expect(infra.markManualRefusalUnderLock('test-manual', 'held', { path, now: NOW, expect: manual() }))
    .toMatchObject({ status: 'lock-unavailable', reason: 'store-oversized', detail: expect.stringContaining('repair') });
  expect(bytes()).toBe(before);
});
it('T8b settings change at both launch boundaries refuses and counts exactly once', async () => {
  for (const parent of [false, true]) {
    save([manual()]); let reads = 0; const exec = vi.fn(() => sha);
    const settings = () => ++reads === 1 ? lift : { only: true, ids: [] };
    const report = parent ? await runtime.withRuntimeAdmissionTick(settings, () => cliRetryInfraBlocked({ env: { CONVEYOR_INFRA_FILE: path }, home: dir, now: () => 0, readIdentity, exec }))
      : await retry(lift, { readSettings: settings, exec });
    expect(report.failed[0].reason).toBe('manual-origin not admitted in only');
    expect(exec.mock.calls.some(([cmd]) => cmd === 'node')).toBe(false); expect(infra.readInfraStore(path)[0].refusals).toBe(1);
  }
});
it('T12 twelve refusals cap until explicit rearm; lift never automatically rearms refusal-cap', async () => {
  save([manual()]);
  for (let n = 0; n < 12; n++) { vi.mocked(Date.now).mockReturnValue(NOW + n * 300_001); await retry({ held: true }, { now: Date.now }); }
  expect((await retry()).surfaced[0].reason).toBe('refusal-cap');
  expect((await tick({ held: true }, { exec: vi.fn() })).surfaced[0].reason).toBe('refusal-cap');
  expect(infra.deriveInfraByNum(infra.readInfraStore(path), Date.now())['test-manual'].capped).toBe(true);
  await infra.runInfraBlocked(['rearm', '--num=test-manual'], { path, now: Date.now });
  expect((await retry()).resumed).toEqual([{ num: 'test-manual', pr: 77 }]);
});
