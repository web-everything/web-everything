import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, unlinkSync, chmodSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as infra from '../infra-blocked.mjs';
import * as runtime from '../../lib/runtime-admission.mjs';
import { cliDispatchDetached, cliRetryInfraBlocked } from '../../../skills-src/conveyor/build-dispatch-daemon.mjs';

vi.mock('../../lib/dispatch-routing-policy-io.mjs', () => ({ routingPolicyEnv: () => ({}), resolveOperationRoute: vi.fn() }));
const sha = 'a'.repeat(40), now = Date.parse('2026-12-10T12:00:00Z');
let root, path;
const row = (extra = {}) => ({ num: 't-manual', ref: 'lane/t-manual', sha, origin: 'manual', groupMembers: [],
  cause: 'network', attempt: 1, refusals: 0, nextRetryAt: new Date(now - 1).toISOString(), ...extra });
const save = entries => writeFileSync(path, JSON.stringify(entries));
const load = () => JSON.parse(readFileSync(path, 'utf8'));
const readIdentity = card => runtime.readRuntimeRecoveryIdentity(card, { root });
const admission = { assertRuntimeAdmitted: runtime.assertRuntimeAdmitted, withRuntimeAdmission: runtime.withRuntimeAdmission };
const ports = (readSettings = () => ({ mode: 'lift' }), exec = vi.fn(cmd => cmd === 'git' ? sha : '{"pr":77}')) => ({
  admission, cwd: root, readSettings, readIdentity, readContext: () => null, exec,
  fetchStatus: async () => ({ reachable: true, indicator: 'none' }), readLocalSlug: () => null,
});
async function retry(options = {}) {
  let report;
  await infra.runInfraBlocked(['retry'], { ...ports(), ...options, writeReport: text => { report = JSON.parse(text); } });
  return report;
}
async function daemon(readSettings, options = {}) {
  return runtime.withRuntimeAdmissionTick(readSettings, () => cliRetryInfraBlocked({
    env: { CONVEYOR_INFRA_FILE: path, WE_MANUAL_BUILD: '1' }, home: root, now: () => 0,
    readEntries: () => infra.readInfraStore(path), readIdentity, readContext: () => null, ...options,
  }));
}
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'manual-origin-')); path = join(root, 'infra.json');
  vi.stubEnv('CONVEYOR_INFRA_FILE', path); vi.stubEnv('TMPDIR', root);
  vi.spyOn(Date, 'now').mockReturnValue(now);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); rmSync(root, { recursive: true, force: true }); });

it('T1 requires the explicit manual flag, with dispatch context taking precedence', () => {
  for (const env of [{}, { WE_BUILD_PR_CONTEXT: '' }, { WE_MANUAL_BUILD: '0' }]) expect(infra.infraRecordOrigin(env)).toEqual({});
  for (const context of [undefined, '']) expect(infra.infraRecordOrigin({ WE_MANUAL_BUILD: '1', WE_BUILD_PR_CONTEXT: context })).toEqual({ origin: 'manual', groupMembers: [] });
  expect(infra.infraRecordOrigin({ WE_MANUAL_BUILD: '1', WE_BUILD_PR_CONTEXT: 'ctx' })).toEqual({ builderContext: 'ctx' });
  expect(infra.infraRecordOrigin({ WE_BUILD_PR_CONTEXT: 'ctx' })).toEqual({ builderContext: 'ctx' });
});
it('T2/T2c re-records preserve provenance exactly; a manual call never converts a historical row', () => {
  const fresh = infra.recordInfraBlock([], row(), now);
  expect(infra.parseInfraStore(infra.serializeInfraStore(fresh))[0]).toMatchObject({ origin: 'manual', groupMembers: [] });
  for (const existing of [row(), row({ origin: 'other', num: '12' }), { num: 'old', ref: 'lane/old', sha, builderContext: 'ctx' }]) {
    const [next] = infra.recordInfraBlock([existing], { ...row(), num: existing.num, ref: existing.ref, sha: 'b'.repeat(40) }, now);
    for (const key of ['origin', 'builderContext', 'groupMembers']) {
      expect(Object.hasOwn(next, key)).toBe(Object.hasOwn(existing, key)); expect(next[key]).toEqual(existing[key]);
    }
    if (existing.origin === 'manual') expect(infra.infraRecoveryCard(next)).toEqual(next);
    if (existing.num === 'old') {
      expect(next.sha).toBe(existing.sha);
      expect(() => readIdentity(next)).toThrow('invalid recovery identity');
    }
  }
  const [updated] = infra.recordInfraBlock([{ num: '12', ref: 'lane/12', sha, builderContext: 'old' }],
    { num: '12', ref: 'lane/12', sha: 'b'.repeat(40), builderContext: 'new', groupMembers: ['13'] }, now);
  expect(updated.builderContext).toBe('new'); expect(updated.groupMembers).toEqual(['13']);
});
it.each([{ builderContext: 'ctx', groupMembers: null }, { builderContext: null }])('T2e historical re-records retain the incoming unproven evidence %j', incoming => {
  const existing = { num: '12', ref: 'lane/12', sha, builderContext: 'ctx' };
  const readContext = () => ({ entry: { payload: { num: '12' } } });
  expect(infra.infraRecoveryCard(existing, { readContext }).num).toBe('12');
  const [next] = infra.recordInfraBlock([existing], { num: existing.num, ref: existing.ref, sha: 'b'.repeat(40), ...incoming }, now);
  expect(next).not.toHaveProperty('origin');
  for (const key of Object.keys(incoming)) expect(next).toHaveProperty(key, incoming[key]);
  expect(() => infra.infraRecoveryCard(next, { readContext })).toThrow('unproven infra recovery identity');
});
it('regression F1: a replacement SHA without context cannot reuse historical dispatch evidence', async () => {
  const existing = { num: '12', ref: 'lane/12', sha, builderContext: 'old-dispatch' };
  const readContext = vi.fn(() => ({ entry: { payload: { num: '12' } } }));
  expect(infra.infraRecoveryCard(existing, { readContext }).num).toBe('12'); readContext.mockClear();
  const [next] = infra.recordInfraBlock([existing], { num: '12', ref: 'lane/12', sha: 'b'.repeat(40) }, now - infra.backoffMs(1) - 1);
  expect(next.sha).toBe('b'.repeat(40)); expect(next.builderContext).toBeNull();
  expect(existing.builderContext).toBe('old-dispatch'); expect(existing.sha).toBe(sha);
  const [persisted] = infra.parseInfraStore(infra.serializeInfraStore([next]));
  save([persisted]); const before = readFileSync(path, 'utf8'), exec = vi.fn();
  expect(infra.resumeOpen(persisted, { ...ports(undefined, exec), readContext })).toMatchObject({ refused: true, admission: true, reason: 'unproven infra recovery identity' });
  expect((await daemon(() => ({ mode: 'lift' }), { exec, readContext })).failed[0].reason).toBe('unproven infra recovery identity');
  expect((await retry({ exec, readContext })).failed[0].reason).toBe('unproven infra recovery identity');
  expect(readContext).not.toHaveBeenCalled(); expect(exec).not.toHaveBeenCalled();
  expect(readFileSync(path, 'utf8')).toBe(before);
  const inherited = Object.assign(Object.create({ builderContext: 'old-dispatch' }), { num: '12', ref: 'lane/12', sha: next.sha });
  const [unproven] = infra.recordInfraBlock([existing], inherited, now);
  expect(unproven.builderContext).toBeNull();
  expect(() => infra.infraRecoveryCard(unproven, { readContext })).toThrow('unproven infra recovery identity');
});
it('regression F2: newly supplied members survive historical re-records and each require admission', async () => {
  const existing = { num: '12', ref: 'lane/12', sha, builderContext: 'dispatch' };
  const incoming = { num: '12', ref: 'lane/12', sha: 'b'.repeat(40), builderContext: 'dispatch', groupMembers: ['13'] };
  const [next] = infra.recordInfraBlock([existing], incoming, now - infra.backoffMs(1) - 1);
  expect(next.groupMembers).toEqual(['13']); expect(next.sha).toBe(incoming.sha);
  expect(existing).not.toHaveProperty('groupMembers'); expect(incoming.groupMembers).toEqual(['13']);
  const [persisted] = infra.parseInfraStore(infra.serializeInfraStore([next]));
  save([persisted]); const before = readFileSync(path, 'utf8'), exec = vi.fn();
  const readContext = () => ({ entry: { payload: { num: '12' } } });
  const readSettings = () => ({ only: true, ids: ['12'] });
  const identity = vi.fn(readIdentity);
  expect(infra.resumeOpen(persisted, { ...ports(readSettings, exec), readContext, readIdentity: identity }))
    .toMatchObject({ refused: true, admission: true, reason: 'runtime admission refused group' });
  expect((await daemon(readSettings, { exec, readContext, readIdentity: identity })).failed[0].reason).toBe('runtime admission refused group');
  expect((await retry({ exec, readContext, readSettings, readIdentity: identity })).failed[0].reason).toBe('runtime admission refused group');
  expect(identity.mock.calls.some(([card]) => card.num === '13')).toBe(true);
  expect(exec).not.toHaveBeenCalled(); expect(readFileSync(path, 'utf8')).toBe(before);
});
it('regression F3: manual re-records retain contradictory context and membership and refuse recovery', async () => {
  for (const incoming of [{ builderContext: 'dispatch' }, { builderContext: null }, { builderContext: undefined },
    { groupMembers: ['13'] }, { groupMembers: null }, { builderContext: 'dispatch', groupMembers: ['13'] }]) {
    const existing = row();
    const [next] = infra.recordInfraBlock([existing], { num: existing.num, ref: existing.ref, sha: 'b'.repeat(40), ...incoming }, now - infra.backoffMs(1) - 1);
    expect(next).toMatchObject({ origin: 'manual', sha: 'b'.repeat(40) });
    if (Object.hasOwn(incoming, 'builderContext')) expect(next).toHaveProperty('builderContext');
    if (Object.hasOwn(incoming, 'groupMembers')) expect(next.groupMembers).toEqual(incoming.groupMembers);
    expect(existing).toEqual(row());
    expect(() => infra.infraRecoveryCard(next)).toThrow('unproven infra recovery identity');
    const [persisted] = infra.parseInfraStore(infra.serializeInfraStore([next]));
    expect(() => infra.infraRecoveryCard(persisted)).toThrow('unproven infra recovery identity');
    save([persisted]); const before = readFileSync(path, 'utf8'), exec = vi.fn();
    expect(infra.resumeOpen(persisted, ports(undefined, exec))).toMatchObject({ refused: true, admission: true, reason: 'unproven infra recovery identity' });
    expect((await daemon(() => ({ mode: 'lift' }), { exec })).failed[0].reason).toBe('unproven infra recovery identity');
    expect((await retry({ exec })).failed[0].reason).toBe('unproven infra recovery identity');
    expect(exec).not.toHaveBeenCalled(); expect(readFileSync(path, 'utf8')).toBe(before);
  }
});
it.each([{ builderContext: null }, { builderContext: 5 }, { groupMembers: null }])('T2f recording preserves gate 1 refusal for raw manual evidence %j', extra => {
  const input = row(extra);
  expect(() => infra.infraRecoveryCard(input)).toThrow('unproven infra recovery identity');
  const [recorded] = infra.recordInfraBlock([], input, now);
  for (const key of ['origin', 'builderContext', 'groupMembers']) {
    expect(Object.hasOwn(recorded, key)).toBe(Object.hasOwn(input, key));
    expect(recorded[key]).toEqual(input[key]);
  }
  expect(() => infra.infraRecoveryCard(recorded)).toThrow('unproven infra recovery identity');
  const [persisted] = infra.parseInfraStore(infra.serializeInfraStore([recorded]));
  expect(() => infra.infraRecoveryCard(persisted)).toThrow('unproven infra recovery identity');
});
it('T2f preserves own undefined provenance keys and leaves omitted keys absent', () => {
  const [explicit] = infra.recordInfraBlock([], row({ origin: undefined, builderContext: undefined, groupMembers: undefined }), now);
  const [omitted] = infra.recordInfraBlock([], { num: '12', ref: 'lane/12', sha }, now);
  for (const key of ['origin', 'builderContext', 'groupMembers']) {
    expect(Object.hasOwn(explicit, key)).toBe(true); expect(explicit[key]).toBeUndefined();
    expect(Object.hasOwn(omitted, key)).toBe(false);
  }
});
it.each(['other', 1, null, 'Manual'])('T2d/T3b preserves invalid origin %j and refuses both paths without writes or exec', async origin => {
  // Record far enough before the injected clock for the CLI retry to reach its identity gate.
  const [entry] = infra.parseInfraStore(infra.serializeInfraStore(infra.recordInfraBlock([], row({ origin, num: '12', ref: 'lane/12' }), now - infra.backoffMs(1) - 1)));
  expect(entry).toHaveProperty('origin', origin); save([entry]); const before = readFileSync(path, 'utf8'); const exec = vi.fn();
  expect(() => infra.infraRecoveryCard(entry)).toThrow('unproven infra recovery identity');
  expect(infra.resumeOpen(entry, ports(undefined, exec))).toMatchObject({ admission: true, reason: 'unproven infra recovery identity' });
  expect((await daemon(() => ({ mode: 'lift' }), { exec })).failed[0].reason).toBe('unproven infra recovery identity');
  expect((await retry({ exec })).failed[0].reason).toBe('unproven infra recovery identity');
  expect(exec).not.toHaveBeenCalled(); expect(readFileSync(path, 'utf8')).toBe(before);
});
it.each([{ builderContext: '' }, { builderContext: null }, { groupMembers: undefined }, { groupMembers: null },
  { groupMembers: ['1'] }, { groupMembers: {} }, { ref: 't-manual' }, { ref: 'lane/other' }])('T3/T4 gate 1 refuses malformed manual evidence %j', async extra => {
  const entry = row(extra), exec = vi.fn(); save([entry]);
  expect(() => infra.infraRecoveryCard(entry)).toThrow('unproven infra recovery identity');
  expect(infra.resumeOpen(entry, ports(undefined, exec))).toMatchObject({ admission: true });
  expect((await daemon(() => ({ mode: 'lift' }), { exec })).failed[0].reason).toBe('unproven infra recovery identity');
  expect(exec).not.toHaveBeenCalled();
});
it('T3/T5 accepts the complete marker unchanged and leaves unmarked history unproven', async () => {
  const entry = row(); expect(infra.infraRecoveryCard(entry)).toBe(entry);
  delete entry.origin; delete entry.groupMembers; save([entry]); const before = readFileSync(path, 'utf8'), exec = vi.fn();
  expect((await retry({ exec })).failed[0].admission).toBe(true);
  expect((await daemon(() => ({ mode: 'lift' }), { exec })).failed[0].reason).toBe('unproven infra recovery identity');
  expect(readFileSync(path, 'utf8')).toBe(before); expect(exec).not.toHaveBeenCalled();
  expect(infra.infraRecoveryCard({ num: '12', groupMembers: [] })).toEqual({ num: '12', groupMembers: [] });
});
it('T1d strips manual flag from dispatch and infra-retry children even when inherited', async () => {
  vi.stubEnv('WE_MANUAL_BUILD', '1');
  const spawn = vi.fn(() => ({ pid: 123, unref() {} }));
  cliDispatchDetached({ num: '12' }, { root: join(root, 'launches'), readBase: () => sha, spawn });
  expect(spawn).toHaveBeenCalledOnce(); expect(spawn.mock.calls[0][2].env).not.toHaveProperty('WE_MANUAL_BUILD');
  save([row()]); const exec = vi.fn(() => '{}'); await daemon(() => ({ mode: 'lift' }), { exec });
  expect(exec).toHaveBeenCalledOnce(); expect(exec.mock.calls[0][2].env).not.toHaveProperty('WE_MANUAL_BUILD');
});
it.each([{ held: true }, { only: true, ids: ['t-manual'] }])('T7 manual refusal is counted on both paths: %j', async settings => {
  const reason = `manual-origin not admitted in ${settings.held ? 'held' : 'only'}`, exec = vi.fn(); save([row()]);
  expect((await retry({ readSettings: () => settings, exec })).failed[0]).toMatchObject({ reason, counted: { reason: 'marked' } });
  expect(load()[0]).toMatchObject({ refusals: 1, cause: reason, nextRetryAt: new Date(now + 300_000).toISOString() });
  save([row()]); expect((await daemon(() => settings, { exec })).failed[0].reason).toBe(reason);
  expect(load()[0].refusals).toBe(1); expect(exec).not.toHaveBeenCalled();
  expect((await daemon(() => settings, { exec })).waiting).toHaveLength(1); expect(load()[0].refusals).toBe(1);
});
it.each(['refusal-cap', 'attempt-cap'])('T7 daemon surfaces the locked cap reason %s without snapshot eligibility', async reason => {
  save([row({ refusals: reason === 'refusal-cap' ? 12 : 0, attempt: reason === 'attempt-cap' ? 6 : 1 })]);
  const markRefused = vi.fn((num, why, opts) => infra.markManualRefusalUnderLock(num, why, opts));
  const report = await daemon(() => ({ held: true }), { markRefused, exec: vi.fn() });
  expect(markRefused).toHaveBeenCalledOnce(); expect(report.surfaced[0].reason).toBe(reason);
});
it('T7b defers a manual refusal when only four seconds remain in the pass', async () => {
  save([row()]); const before = readFileSync(path, 'utf8');
  let elapsed = 0;
  const markRefused = vi.fn((num, reason, options) => infra.markManualRefusalUnderLock(num, reason, options));
  const exec = vi.fn();
  const report = await daemon(() => { elapsed = 56_000; return { held: true }; }, {
    now: () => elapsed, timeoutMs: 60_000, markRefused, exec,
  });
  expect(markRefused).not.toHaveBeenCalled(); expect(exec).not.toHaveBeenCalled();
  expect(report.waiting).toEqual([{ num: 't-manual', reason: 'deadline', waitSec: 0 }]);
  expect(report.failed).toEqual([]); expect(report.surfaced).toEqual([]);
  expect(readFileSync(path, 'utf8')).toBe(before);
});
it('T8 locked refusals preserve other entries, concurrent additions, due time and replaced/gone rows', () => {
  const entry = row(), options = { expect: entry, now, path }, mark = () => infra.markManualRefusalUnderLock(entry.num, 'manual-origin not admitted in held', options);
  const other = row({ num: 'other', ref: 'lane/other' }); save([entry, other]);
  expect(mark().reason).toBe('marked'); expect(load()[1]).toEqual(other);
  expect(mark().reason).toBe('not-due'); expect(load()[0].refusals).toBe(1);
  for (const changed of [{ sha: 'b'.repeat(40) }, { origin: undefined }]) {
    save([row(changed), other]); const before = readFileSync(path, 'utf8');
    expect(mark().reason).toBe('replaced'); expect(readFileSync(path, 'utf8')).toBe(before);
  }
  save([other]); expect(mark().reason).toBe('gone'); expect(load()).toEqual([other]);
});
it.each([{ builderContext: 'x' }, { groupMembers: null }])('T8c locked refusal rechecks live gate 1 evidence %j', changed => {
  const snapshot = row(); save([{ ...snapshot, ...changed }]);
  const before = readFileSync(path, 'utf8');
  expect(infra.markManualRefusalUnderLock(snapshot.num, 'manual-origin not admitted in held', {
    expect: snapshot, now, path,
  })).toEqual({ reason: 'replaced' });
  expect(load()[0].refusals).toBe(0); expect(readFileSync(path, 'utf8')).toBe(before);
});
it('T8 refuses lock contention and malformed store without an unlocked write; daemon reports waiting', async () => {
  save([row()]); const before = readFileSync(path, 'utf8'); writeFileSync(path + '.lock', 'fixture');
  let clock = now; vi.spyOn(Date, 'now').mockImplementation(() => clock += 1000);
  expect(infra.markManualRefusalUnderLock('t-manual', 'manual-origin not admitted in held', { expect: row(), now, path }).reason).toBe('lock-unavailable');
  expect((await daemon(() => ({ held: true }), { exec: vi.fn() })).waiting).toHaveLength(1);
  expect(readFileSync(path, 'utf8')).toBe(before); unlinkSync(path + '.lock');
  writeFileSync(path, '{'); expect(infra.markManualRefusalUnderLock('t-manual', 'held', { expect: row(), now, path }).reason).toBe('lock-unavailable');
  expect(readFileSync(path, 'utf8')).toBe('{');
});
it('T8b rechecks settings at the launch boundary and counts exactly once on both paths', async () => {
  for (const parent of [false, true]) {
    save([row()]); let reads = 0; const readSettings = () => ++reads === 1 ? { mode: 'lift' } : { only: true, ids: [] }, exec = vi.fn(cmd => cmd === 'git' ? sha : '{}');
    const report = parent ? await daemon(readSettings, { exec }) : await retry({ readSettings, exec });
    expect(report.failed[0].reason).toBe('manual-origin not admitted in only'); expect(load()[0].refusals).toBe(1);
    expect(exec.mock.calls.filter(([cmd]) => cmd === 'node')).toHaveLength(0);
  }
});
it('T12 twelve held refusals cap recovery across lift until explicit rearm', async () => {
  save([row()]); let clock = now; vi.spyOn(Date, 'now').mockImplementation(() => clock);
  for (let i = 0; i < 12; i++) { await retry({ readSettings: () => ({ held: true }) }); clock += 300_001; }
  expect(load()[0].refusals).toBe(12); expect(infra.deriveInfraByNum(load(), clock)['t-manual'].capped).toBe(true);
  expect((await retry()).surfaced[0].reason).toBe('refusal-cap');
  const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  await infra.runInfraBlocked(['rearm', '--num=t-manual']); output.mockRestore();
  expect((await retry()).resumed).toEqual([{ num: 't-manual', pr: 77 }]); expect(load()).toEqual([]);
});
it('T14 child timeout retains evidence; existing-head pr-land lookup returns PR 77 and clears it', async () => {
  save([row()]); const before = readFileSync(path, 'utf8');
  const timed = await daemon(() => ({ mode: 'lift' }), { exec: () => { throw Object.assign(new Error('child timeout after create'), { signal: 'SIGTERM' }); } });
  expect(timed.timedOut).toBe(true); expect(readFileSync(path, 'utf8')).toBe(before);
  const child = await retry(); const report = await daemon(() => ({ mode: 'lift' }), { readEntries: () => [row()], exec: () => JSON.stringify(child) });
  expect(report.resumed).toEqual([{ num: 't-manual', pr: 77 }]); expect(load()).toEqual([]);
});

// T1b executes the actual producer and store writer. All external gates and Git are fixture ports.
function producer(context) {
  const scripts = resolve(dirname(fileURLToPath(import.meta.url)), '../..'), primary = join(root, 'primary'), lane = join(root, 'lane');
  const env = { PATH: `${root}:/usr/bin:/bin`, HOME: root, TMPDIR: root, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
    WE_MANUAL_BUILD: '1', WE_BUILD_PR_CONTEXT: context, WE_COORDINATION_ROOT: join(root, 'coord'), WE_GH_THROTTLE_LOCK_ROOT: join(root, 'gh-lock'), WE_POLICY_CASCADE_LOG: '0' };
  for (const args of [['init', primary], ['init', '--bare', join(root, 'origin.git')], ['clone', '--shared', primary, lane]]) {
    const result = spawnSync('git', args, { env, encoding: 'utf8', timeout: 5000, maxBuffer: 1024 * 1024 });
    if (result.status !== 0) throw new Error(result.stderr);
  }
  mkdirSync(join(lane, '.git/objects/info'), { recursive: true });
  writeFileSync(join(lane, '.git/objects/info/alternates'), join(primary, '.git/objects') + '\n');
  writeFileSync(join(root, 'gh'), '#!/bin/sh\nif [ "$1 $2" = "pr create" ]; then echo "HTTP 502 Bad Gateway" >&2; exit 1; fi\necho "[]"\n'); chmodSync(join(root, 'gh'), 0o755);
  const stubs = {
    './operations/canonical-audit-gate.mjs': 'export const checkCanonicalAuditForOpen = () => ({ok:true});',
    './operations/build-pr-authorship.mjs': 'export const producerBuildContext = () => null;',
    './lib/lane-verify.mjs': 'export const verifyGateDecision = () => ({ok:true});',
    './lib/soak-precheck-at-open.mjs': 'export const soakPrecheckEnabled = () => false;',
    './lib/pr-limit.mjs': 'export const countOpenPrsForRepo = () => ({count:0,limit:15}); export const isBranchAllowedLive = () => false; export const isGlobalOffLive = () => false;',
    './lib/pr-size-admission.mjs': 'export const createSizeAdmissionRunner = () => async r => ({body:r.body,status:"small"});',
    './conveyor/fix-procedure.mjs': 'export const pushRefusal = () => null; export const repoKeyForCheckout = () => "we";',
  };
  const loader = join(root, 'loader.mjs'); writeFileSync(loader, `const stubs=${JSON.stringify(stubs)}, parent=${JSON.stringify(pathToFileURL(join(scripts, 'pr-land.mjs')).href)};
    export async function resolve(s,c,next) { if(c.parentURL===parent && stubs[s]) return {url:'data:text/javascript,'+encodeURIComponent('export * from '+JSON.stringify(new URL(s,c.parentURL).href)+';'+stubs[s]),shortCircuit:true}; return next(s,c); }`);
  const preload = join(root, 'preload.mjs'); writeFileSync(preload, `import cp from 'node:child_process'; import {register,syncBuiltinESMExports} from 'node:module';
    const real=cp.execFileSync; cp.execFileSync=(cmd,args,opts)=>{ if(cmd==='gh') return real(cmd,args,opts); if(cmd==='node') return ''; if(cmd!=='git') throw Error('unexpected '+cmd);
      if(args[0]==='rev-parse') return args.includes('--absolute-git-dir')?${JSON.stringify(join(lane, '.git'))}:${JSON.stringify(sha)};
      if(args[0]==='remote') return 'https://github.com/example/fixture.git'; if(args[0]==='show') throw Error('missing fixture object'); return ''; };
    syncBuiltinESMExports(); register(${JSON.stringify(pathToFileURL(loader).href)});`);
  const child = spawnSync(process.execPath, ['--import', preload, join(scripts, 'pr-land.mjs'), `--repo=${lane}`, '--ref=lane/t-manual', '--title=fix: manual recovery', '--body=Fixture recovery', '--no-wait', '--json'],
    { cwd: lane, env, encoding: 'utf8', timeout: 60_000, maxBuffer: 2 * 1024 * 1024 });
  const result = JSON.parse(child.stdout.trim().split('\n').at(-1) || JSON.stringify({ stderr: child.stderr }));
  return { child, result, file: join(primary, '.conveyor/infra-blocked.json') };
}
it.each(['', 'ctx'])('T1b real producer records fake 502 in the temp primary (context=%s)', context => {
  const { child, result, file } = producer(context);
  expect(result, child.stderr).toMatchObject({ reason: 'blocked-on-infra', recorded: true }); expect(child.status).toBe(4);
  const [entry] = JSON.parse(readFileSync(file, 'utf8'));
  expect(entry).toMatchObject(context ? { builderContext: 'ctx' } : { num: 't-manual', origin: 'manual', groupMembers: [] });
  expect(entry).not.toHaveProperty(context ? 'origin' : 'builderContext');
});
