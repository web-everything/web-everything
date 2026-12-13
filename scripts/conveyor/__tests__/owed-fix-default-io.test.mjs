// @vitest-environment node
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import source from '../owed-fix-recovery.mjs?raw';
import passSource from '../reconcile-pass.mjs?raw';

const fixture = await vi.hoisted(async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  return { root: fs.mkdtempSync(path.join(os.tmpdir(), 'owed-fix-')), host: 'fixture-host' };
});
vi.mock('node:os', async original => ({ ...await original(),
  homedir: () => fixture.root, hostname: () => fixture.host,
}));
vi.mock('node:fs', async original => {
  const actual = await original(); const sandbox = { ...actual };
  const contract = (await import('../../lib/review-policy.contract.json?raw')).default;
  const routing = (await import('../../lib/dispatch-routing-policy.json?raw')).default;
  const capacity = (await import('../../settings/provider-capacity.json?raw')).default;
  const batch = (await import('../../lib/card-batch-policy.json?raw')).default;
  const swept = (await import('../../lib/swept-repos.json?raw')).default;
  const worker = (await import('../../../schemas/worker-result.v1.json?raw')).default;
  for (const name of ['readFileSync', 'statSync', 'readdirSync', 'existsSync']) sandbox[name] = (file, ...args) => {
    if (name === 'readFileSync' && String(file).endsWith('/review-policy.contract.json')) return contract;
    if (name === 'readFileSync' && String(file).endsWith('/dispatch-routing-policy.json')) return routing;
    if (name === 'readFileSync' && String(file).endsWith('/provider-capacity.json')) return capacity;
    if (name === 'readFileSync' && String(file).endsWith('/card-batch-policy.json')) return batch;
    if (name === 'readFileSync' && String(file).endsWith('/swept-repos.json')) return swept;
    if (name === 'readFileSync' && String(file).endsWith('/worker-result.v1.json')) return worker;
    if (name === 'existsSync' && !String(file).startsWith(fixture.root + '/')) return false;
    // Unexercised dependency digests receive synthetic bytes, never host source.
    if (name === 'readFileSync' && String(file).endsWith('.mjs') && !String(file).startsWith(fixture.root + '/')) return 'fixture dependency source';
    if (!String(file).startsWith(fixture.root + '/')) throw Object.assign(new Error('outside fixture'), { code: 'EACCES' });
    return actual[name](file, ...args);
  };
  return { ...sandbox, default: sandbox };
});
vi.mock('node:child_process', async original => {
  const actual = await original();
  return { ...actual, ...Object.fromEntries(['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']
    .map(name => [name, vi.fn(() => { throw new Error(`forbidden subprocess: ${name}`); })])) };
});
vi.mock('../../lib/review-timing-settings.mjs', () => ({ resolveTimingPolicy: () => ({ review: {}, fix: {} }) }));
vi.mock('../../lib/renamed-pr-refresh.mjs', async original => ({ ...await original(), resolveRefreshSettings: () => ({}) }));
import { detectOwedWithoutFixer, owedRowsFromSnapshot, runOwedFixShadow, defaultOwedFixIo,
  kill0Probe, shadowRow } from '../owed-fix-recovery.mjs';
import { runReconcilePass } from '../reconcile-pass.mjs';

const now = Date.parse('2026-12-12T22:00:00Z');
const head = 'a'.repeat(40);
const key = (repo = 'we', pr = 7336) => [repo, pr].join('#');
const entry = (extra = {}) => ({ stage: 'fix', cls: 'unhandled', head,
  stageSince: new Date(now - 1800000).toISOString(), ...extra });
const snapshot = (prs = { [key()]: entry() }, extra = {}) => ({ generatedAt: new Date(now).toISOString(),
  stale: false, covered: Object.keys(prs).length, total: Object.keys(prs).length, prs, ...extra });
const pr = (number = 7336) => ({ number, headRefOid: head, headRefName: `lane/fixture-${number}`,
  baseRefName: 'main', labels: [], comments: [], files: [], body: '',
  rowsComplete: true, rowsHead: head, statusCheckRollup: [{ name: 'test', status: 'COMPLETED', conclusion: 'SUCCESS', headSha: head }] });
const ioFor = (value = snapshot()) => ({ clock: () => now,
  readSnapshot: vi.fn(() => value), liveFixer: vi.fn(() => 'none') });
const setting = value => () => ({ value, source: 'fixture' });
function passOptions(rows = [pr()], calls = []) {
  const spy = (name, fn) => (...args) => { calls.push([name, JSON.parse(JSON.stringify(args, (_key, value) => typeof value === 'function' ? 'fixture-function' : value))]); return fn(...args); };
  const options = { repo: 'we', now, env: {}, readOnly: false, trace: null,
    stepNow: () => now, stepLog: () => {}, readPrs: spy('readPrs', () => rows),
    readAgents: spy('readAgents', () => []), enrich: spy('enrich', x => x),
    readRequiredChecks: spy('readRequiredChecks', () => ({ checks: ['test'], source: 'fixture' })),
    readChecks: spy('readChecks', () => { throw new Error('unexpected hydration'); }),
    resolveMainSha: spy('resolveMainSha', () => null), readPriority: spy('readPriority', () => null),
    loadLadder: spy('loadLadder', () => ({ humanAt: 3 })), loadFixSettings: spy('loadFixSettings', () => ({})),
    loadOwedCiRerunSettings: setting({ rerun: false, maxRerunsPerHead: 0 }), loadStaleCiRerunSetting: setting(false),
    loadStandDownHoldsAcrossHeads: setting(true), loadTakeoverBudget: setting(0), loadOperatorRulingRounds: setting(0),
    loadRoundExtensionAnchorSetting: setting('head'), loadReviewSettings: () => ({}), loadPrOwnership: () => ({}),
    loadMechanicalRoundsSetting: setting(true),
    enrichMainRed: spy('enrichMainRed', prs => ({ prs, mainRedWindows: [], mainLatestCheckRuns: [] })),
  };
  for (const name of ['excuseMergeGateHolds', 'annotateMergeGateAdmission', 'enrichAlreadyLanded', 'enrichBaseRef',
    'enrichConflictDisposition', 'enrichSystemFix', 'enrichEscalationBase', 'enrichFixClaims', 'enrichTimeouts',
    'enrichReferralHolds', 'enrichReferralAutoResolve', 'enrichLedgerHolds', 'enrichRulings', 'enrichScopeBloat',
    'enrichCodeQL', 'enrichStandingRulingGrants', 'enrichStandDownAutoProceed', 'enrichMechanicalRound', 'enrichOwedMainRule']) {
    options[name] = spy(name, x => x);
  }
  return options;
}
beforeEach(() => { vi.spyOn(process, 'cwd').mockReturnValue(fixture.root); vi.spyOn(console, 'error').mockImplementation(() => {}); vi.stubGlobal('fetch', vi.fn(() => { throw new Error('forbidden network'); })); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
afterAll(() => fs.rmSync(fixture.root, { recursive: true, force: true }));

it('T1 owed 30 min at current head with no live fixer is detected in shadow and changes no pass effect', () => {
  const io = ioFor();
  const rows = owedRowsFromSnapshot(snapshot(), () => head, now).rows;
  expect(detectOwedWithoutFixer(rows, { now, liveFixer: io.liveFixer, clock: io.clock }).detected).toHaveLength(1);
  const lines = [];
  const options = passOptions();
  const baseline = runReconcilePass(options);
  const observed = runReconcilePass({ ...options, owedFixIo: io, stepLog: line => { if (line.startsWith('owed-fix-shadow:')) lines.push(line); } });
  expect(observed).toEqual(baseline);
  expect(lines).toEqual([expect.stringContaining(`we#7336${'@'}${head.slice(0, 7)} age=30m`)]);
  expect(lines[0]).toContain('status=ok');
  expect(lines[0]).toContain('snap=0m');
});

const mapped = (prs, headOf = () => head) => owedRowsFromSnapshot(snapshot(prs), headOf, now).rows;
const detect = (prs, extra = {}, headOf) => detectOwedWithoutFixer(mapped(prs, headOf),
  { now, clock: () => now, liveFixer: () => 'none', ...extra });
const reason = (value, expected, headOf) => {
  const result = detect({ [key()]: value }, {}, headOf);
  expect(result.detected).toEqual([]);
  expect(result.skipped.map(row => row.reason)).toEqual([expected]);
};
it('T2 1799999ms is young and produces only the first status line', () => {
  const prs = { [key()]: entry({ stageSince: new Date(now - 1799999).toISOString() }) };
  reason(prs[key()], 'young');
  const lines = [];
  runOwedFixShadow({ repo: 'we', prs: [pr()], now }, ioFor(snapshot(prs)), line => lines.push(line));
  expect(lines).toEqual([expect.stringContaining('status=ok detected=0')]);
});
it('T3 moved and unknown heads refuse detection', () => {
  reason(entry(), 'head-moved', () => 'b'.repeat(40));
  reason(entry(), 'head-unknown', () => null);
});
it.each(['review', 'queue', 'red-team'])('T4 %s is not owed', stage => reason(entry({ stage }), 'not-owed'));
it('T4 unknown repo short refuses while pa maps through the registry', () => {
  expect(detect({ [key('zz')]: entry() }).skipped[0].reason).toBe('repo-unmapped');
  expect(detect({ [key('pa')]: entry() }).detected[0].repo).toBe('plateau-app');
});
it.each([undefined, null, 3, 'bad-date'])('T5 missing or invalid owed timestamp %s refuses', stageSince => reason(entry({ stageSince }), 'no-owed-since'));
it('T5 future debt is young', () => reason(entry({ stageSince: new Date(now + 1).toISOString() }), 'young'));
it('T6 live, unknown, throwing and malformed liveness never detect; later rows continue', () => {
  const result = detect(Object.fromEntries([1, 2, 3, 4, 5].map(n => [key('we', n), entry()])), {
    liveFixer: ({ pr }) => { if (pr === 3) throw new Error('probe'); return ({ 1: 'live', 2: 'unknown', 4: null, 5: 'none' })[pr]; },
  });
  expect(result.detected.map(row => row.pr)).toEqual([5]);
  expect(result.skipped.map(row => row.reason)).toEqual(['fixer-live', 'liveness-unknown', 'liveness-error', 'liveness-unknown']);
  expect(shadowRow({ ...result, status: 'ok', now, generatedAt: now })).toContain('unknown=3');
});

function claimTree() {
  const root = fs.mkdtempSync(path.join(fixture.root, 'claims-'));
  const claimsDir = path.join(root, 'claims');
  fs.mkdirSync(claimsDir);
  const write = (claim, name = 'one') => {
    const dir = path.join(claimsDir, name);
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'lock.json');
    fs.writeFileSync(file, typeof claim === 'string' ? claim : JSON.stringify(claim));
    return file;
  };
  return { root, claimsDir, write };
}
const claim = (kind = 'fix', meta = {}, extra = {}) => ({ pid: 456, heartbeatAt: new Date(now).toISOString(),
  meta: { repo: 'we', pr: 7336, kind, host: fixture.host, runnerPid: 123,
    runnerStart: 'fixture-start', runnerArgv: 'fixture-runner', ...meta }, ...extra });
const live = { alive: true, identity: 'match' };
const dead = { alive: false, identity: 'unverified' };
function verdict(tree, probe = () => dead, extra = {}, request = {}) {
  return defaultOwedFixIo({ snapshotPath: path.join(tree.root, 'snapshot.json'), claimsDir: tree.claimsDir,
    probe, clock: () => now, ...extra }).liveFixer({ repo: 'we', pr: 7336, now, pass: {}, ...request });
}
describe.each(['fix', 'ci-heal'])('T7 %s claim liveness', kind => {
  it.each([
    ['verified live', {}, {}, live, 'live'],
    ['unverified live', {}, {}, { alive: true, identity: 'unverified' }, 'live'],
    ['no recorded identity remains live', { runnerStart: null, runnerArgv: null }, {}, { alive: true, identity: 'mismatch' }, 'live'],
    ['dead runner', {}, {}, dead, 'none'],
    ['reused pid', {}, {}, { alive: true, identity: 'mismatch' }, 'none'],
    ['unknown probe', {}, {}, { alive: null, identity: 'unverified' }, 'unknown'],
    ['malformed probe', {}, {}, {}, 'unknown'],
    ['foreign host', { host: 'foreign-host' }, {}, live, 'unknown'],
    ['missing host', { host: undefined }, {}, live, 'unknown'],
    ['startup live dispatcher', { runnerPid: undefined }, {}, live, 'live'],
    ['startup dead fresh dispatcher', { runnerPid: undefined }, {}, dead, 'unknown'],
    ['startup dead old dispatcher', { runnerPid: undefined }, { heartbeatAt: new Date(now - 900000).toISOString() }, dead, 'none'],
    ['startup dead invalid heartbeat', { runnerPid: undefined }, { heartbeatAt: 'bad' }, dead, 'none'],
    ['other PR', { pr: 7337 }, {}, live, 'none'],
    ['other repo same PR', { repo: 'frontierui' }, {}, live, 'none'],
    ['unknown repo', { repo: 'unknown' }, {}, live, 'unknown'],
    ['missing repo', { repo: undefined }, {}, live, 'unknown'],
    ['missing PR', { pr: undefined }, {}, live, 'unknown'],
  ])('%s', (_name, meta, extra, probeResult, expected) => {
    const tree = claimTree(); tree.write(claim(kind, meta, extra));
    expect(verdict(tree, () => probeResult)).toBe(expected);
  });
  it.each([0, -5, 1, 1.5, '123', null])('unsafe runner pid %s never reaches probe', runnerPid => {
    const tree = claimTree(); tree.write(claim(kind, { runnerPid })); const probe = vi.fn(() => dead);
    expect(verdict(tree, probe)).toBe('unknown'); expect(probe).not.toHaveBeenCalled();
  });
  it('probe exceptions are unknown', () => {
    const tree = claimTree(); tree.write(claim(kind));
    expect(verdict(tree, () => { throw new Error('probe'); })).toBe('unknown');
  });
});
it('T7 absent directory is none; directory read errors are unknown', () => {
  const tree = claimTree(); fs.rmdirSync(tree.claimsDir);
  expect(verdict(tree)).toBe('none');
  vi.spyOn(fs, 'readdirSync').mockImplementation(() => { throw Object.assign(new Error('denied'), { code: 'EACCES' }); });
  expect(verdict(tree)).toBe('unknown');
});
it.each(['{bad', 'x'.repeat(65537), { meta: {} }])('T7 unattributable claim refuses every row', value => {
  const tree = claimTree(); tree.write(value);
  expect(verdict(tree)).toBe('unknown'); expect(verdict(tree, undefined, {}, { pr: 2 })).toBe('unknown');
});
it('T7 missing and unreadable lock files refuse', () => {
  const tree = claimTree(); const file = tree.write(claim()); fs.unlinkSync(file);
  expect(verdict(tree)).toBe('unknown');
  tree.write(claim());
  const read = fs.readFileSync;
  vi.spyOn(fs, 'readFileSync').mockImplementation((file, ...args) => {
    if (String(file).endsWith('lock.json')) throw Object.assign(new Error('denied'), { code: 'EACCES' });
    return read(file, ...args);
  });
  vi.spyOn(fs, 'readSync').mockImplementation(() => { throw Object.assign(new Error('denied'), { code: 'EACCES' }); });
  expect(verdict(tree)).toBe('unknown');
});
it('T7 501 claims refuse with no claim reads; mid-scan clock exhaustion refuses every row', () => {
  const tree = claimTree();
  for (let n = 0; n < 501; n++) fs.mkdirSync(path.join(tree.claimsDir, String(n)));
  expect(verdict(tree)).toBe('unknown');
  const second = claimTree(); second.write(claim(), 'a'); second.write(claim(), 'b');
  const clock = vi.fn().mockReturnValueOnce(now).mockReturnValueOnce(now).mockReturnValue(now + 251);
  const io = defaultOwedFixIo({ claimsDir: second.claimsDir, probe: () => dead, clock }); const pass = {};
  expect(io.liveFixer({ repo: 'we', pr: 7336, now, pass })).toBe('unknown');
  expect(io.liveFixer({ repo: 'we', pr: 7337, now, pass })).toBe('unknown');
});
it.each([['we', 'we'], ['frontierui', 'fui'], ['web-everything/web-everything', 'we']])('T7 claim repo %s matches snapshot %s', (repo, short) => {
  const tree = claimTree(); tree.write(claim('fix', { repo }));
  const io = defaultOwedFixIo({ claimsDir: tree.claimsDir, probe: () => live, clock: () => now,
    snapshotPath: path.join(tree.root, 'snap.json') });
  fs.writeFileSync(path.join(tree.root, 'snap.json'), JSON.stringify(snapshot({ [key(short)]: entry() })));
  expect(runOwedFixShadow({ repo, prs: [pr()], now }, io, () => {}).skipped[0].reason).toBe('fixer-live');
});
it('T7 one claim index per invocation, including invocations at identical now', () => {
  const tree = claimTree(); const io = defaultOwedFixIo({ claimsDir: tree.claimsDir, probe: () => dead, clock: () => now });
  io.readSnapshot = () => snapshot({ [key('we', 1)]: entry(), [key('we', 2)]: entry() });
  const spy = vi.spyOn(fs, 'readdirSync'); const input = { repo: 'we', prs: [pr(1), pr(2)], now };
  runOwedFixShadow(input, io, () => {}); expect(spy).toHaveBeenCalledTimes(1);
  runOwedFixShadow(input, io, () => {}); expect(spy).toHaveBeenCalledTimes(2);
});
it.each([true, [7336], {}])('T7 malformed PR attribution %s makes every row unknown', value => {
  const tree = claimTree(); tree.write(claim('fix', { pr: value }));
  expect(verdict(tree)).toBe('unknown');
});
it('T7 a live claim takes precedence over another matching unknown claim, including unknown kinds', () => {
  const tree = claimTree(); tree.write(claim('fix', { host: 'foreign-host' }), 'foreign');
  tree.write(claim('unrecognised'), 'local'); expect(verdict(tree, () => live)).toBe('live');
});
it('T7 kill0Probe keeps EPERM alive, ESRCH dead and unexpected errors unknown', () => {
  const kill = vi.spyOn(process, 'kill');
  for (const [code, alive] of [['EPERM', true], ['ESRCH', false], ['EINVAL', null]]) {
    kill.mockImplementation(() => { throw Object.assign(new Error(code), { code }); });
    expect(kill0Probe(123)).toEqual({ alive, identity: 'unverified' });
  }
  kill.mockImplementation(() => true); expect(kill0Probe(123).alive).toBe(true);
  expect(kill).toHaveBeenLastCalledWith(123, 0);
  const tree = claimTree(); tree.write(claim()); expect(verdict(tree, kill0Probe)).toBe('live');
});
it('T8 default IO cannot start a subprocess or network call', async () => {
  const cp = await import('node:child_process'); const tree = claimTree(); tree.write(claim());
  expect(verdict(tree, () => live)).toBe('live');
  for (const name of ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']) expect(cp[name]).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});
const freeze = x => { if (x && typeof x === 'object') { Object.values(x).forEach(freeze); Object.freeze(x); } return x; };
it('T9 frozen planner readers, effects and serialized results are identical absent, detecting and throwing', () => {
  const input = freeze([pr(1), pr(2)]); const outputs = []; const histories = [];
  const findings = ioFor(snapshot({ [key('we', 1)]: entry(), [key('we', 2)]: entry() }));
  const throwing = ioFor(); throwing.readSnapshot.mockImplementation(() => { throw new Error('fixture'); });
  for (const owedFixIo of [undefined, findings, throwing]) {
    const history = []; const lines = []; const options = freeze(passOptions(input, history));
    outputs.push(JSON.stringify(runReconcilePass({ ...options, owedFixIo, stepLog: line => { if (line.startsWith('owed-fix-shadow:')) lines.push(line); } })));
    histories.push(history);
    expect(lines).toHaveLength(owedFixIo ? 1 : 0);
    if (owedFixIo === findings) { expect(lines[0]).toContain('detected=2'); expect(findings.liveFixer).toHaveBeenCalledTimes(2); }
    if (owedFixIo === throwing) expect(lines).toEqual(['owed-fix-shadow: error Error']);
  }
  expect(new Set(outputs).size).toBe(1); expect(histories[1]).toEqual(histories[0]); expect(histories[2]).toEqual(histories[0]);
  expect(findings.readSnapshot).toHaveBeenCalledTimes(1); expect(throwing.readSnapshot).toHaveBeenCalledTimes(1);
  expect(throwing.liveFixer).not.toHaveBeenCalled();
});
it('T10 repo then numeric ordering gives a byte-stable line', () => {
  const prs = Object.fromEntries([100, 99].map(n => [key('we', n), entry()]));
  prs[key('fui', 2)] = entry(); const first = detect(prs); const second = detect(Object.fromEntries(Object.entries(prs).reverse()));
  expect(first.detected.map(r => [r.repo, r.pr])).toEqual([['frontierui', 2], ['we', 99], ['we', 100]]);
  expect(shadowRow({ ...first, status: 'ok', now, generatedAt: now })).toBe(shadowRow({ ...second, status: 'ok', now, generatedAt: now }));
});
it('T11 spent soft budget skips liveness while preserving in-memory reasons and creates no timers', () => {
  vi.useFakeTimers();
  try {
    let time = now; const liveFixer = vi.fn(() => 'none');
    const result = detect({ [key('we', 1)]: entry(), [key('we', 2)]: entry({ stage: 'review' }) }, { clock: () => (time += 300), liveFixer });
    expect(result.skipped.map(r => r.reason)).toEqual(['budget-exceeded', 'not-owed']);
    expect(liveFixer).not.toHaveBeenCalled(); expect(vi.getTimerCount()).toBe(0);
  } finally { vi.useRealTimers(); }
});
it('T12 exactly 200 evaluate; 201 reverse rows sort before truncation with a named capped reason', () => {
  const prs = Object.fromEntries(Array.from({ length: 200 }, (_, n) => [key('we', n + 1), entry()]));
  expect(detect(prs).detected).toHaveLength(200); expect(detect(prs).capped).toBe(0);
  prs[key('we', 201)] = entry({ stage: 'review' }); const result = detect(Object.fromEntries(Object.entries(prs).reverse()));
  expect(result.detected).toHaveLength(200); expect(result.capped).toBe(1);
  expect(result.skipped).toEqual([expect.objectContaining({ pr: 201, reason: 'budget-exceeded' })]);
  expect(shadowRow({ ...result, status: 'ok', now, generatedAt: now })).toContain('capped=1');
});
it('T13 quiet status memo is per IO and detects on every invocation', () => {
  const io = ioFor(snapshot({})); const input = { repo: 'we', prs: [pr()], now };
  const lines = []; const run = () => { lines.length = 0; runOwedFixShadow(input, io, line => lines.push(line)); return [...lines]; };
  expect(run()).toEqual([expect.stringContaining('status=ok detected=0')]); expect(run()).toEqual([]);
  io.readSnapshot.mockReturnValue(undefined);
  expect(run()).toEqual([expect.stringContaining('status=snapshot-unreadable')]); expect(run()).toEqual([]);
  io.readSnapshot.mockReturnValue(snapshot()); expect(run()).toEqual([expect.stringContaining('detected=1')]);
  expect(run()).toEqual([expect.stringContaining('detected=1')]);
  const separate = []; runOwedFixShadow(input, ioFor(snapshot({})), line => separate.push(line)); expect(separate).toHaveLength(1);
});
it('T14 a complete default-IO run performs zero filesystem writes, including promise APIs', () => {
  const tree = claimTree(); const file = path.join(tree.root, 'snap.json'); fs.writeFileSync(file, JSON.stringify(snapshot()));
  tree.write(claim());
  const spies = [];
  for (const name of ['writeFile', 'appendFile', 'rename', 'mkdir', 'rm', 'unlink']) {
    spies.push(vi.spyOn(fs, `${name}Sync`)); spies.push(vi.spyOn(fs.promises, name));
  }
  const open = fs.openSync; const writeOpen = vi.fn();
  vi.spyOn(fs, 'openSync').mockImplementation((file, flags, ...args) => {
    if (flags !== 'r') writeOpen(file, flags); return open(file, flags, ...args);
  });
  const promiseOpen = vi.spyOn(fs.promises, 'open');
  runOwedFixShadow({ repo: 'we', prs: [pr()], now }, defaultOwedFixIo({ snapshotPath: file, claimsDir: tree.claimsDir,
    clock: () => now, probe: () => dead }), () => {});
  for (const spy of [...spies, writeOpen, promiseOpen]) expect(spy).not.toHaveBeenCalled();
});
it.each([Object.assign(new Error('bad'), { code: 'EIO' }), new TypeError('bad'), 'bad', null])('T15 protected error logging uses code then name then unknown (%s)', error => {
  const io = ioFor(); io.readSnapshot.mockImplementation(() => { throw error; });
  const lines = []; const options = passOptions(); const baseline = runReconcilePass(options);
  expect(runReconcilePass({ ...options, owedFixIo: io, stepLog: line => { if (line.startsWith('owed-fix-shadow:')) lines.push(line); } })).toEqual(baseline);
  expect(lines).toEqual([`owed-fix-shadow: error ${error?.code ?? error?.name ?? 'unknown'}`]);
  for (const value of [io, ioFor()]) expect(runReconcilePass({ ...options, owedFixIo: value,
    stepLog: () => { throw new Error('logger'); } })).toEqual(baseline);
});
it('T16 missing, malformed and oversized snapshot files are unreadable', () => {
  const tree = claimTree(); const file = path.join(tree.root, 'snap.json');
  const io = defaultOwedFixIo({ snapshotPath: file, claimsDir: tree.claimsDir, clock: () => now });
  for (const content of [undefined, '{bad', 'x'.repeat(1048577)]) {
    if (content !== undefined) fs.writeFileSync(file, content);
    expect(owedRowsFromSnapshot(io.readSnapshot(), () => head, now)).toMatchObject({ status: 'snapshot-unreadable', rows: [] });
  }
});
it.each([['snapshot', 1048576], ['claim', 65536]])('T16 %s growth after stat reads at most maxBytes plus one and refuses oversized evidence', (kind, maxBytes) => {
  const tree = claimTree();
  const file = kind === 'claim' ? tree.write(claim()) : path.join(tree.root, 'snap.json');
  if (kind === 'snapshot') fs.writeFileSync(file, JSON.stringify(snapshot()));
  const stat = fs.statSync;
  let grew = false;
  vi.spyOn(fs, 'statSync').mockImplementation((target, ...args) => {
    const result = stat(target, ...args);
    if (target === file && !grew) {
      expect(result.size).toBeLessThan(maxBytes);
      fs.appendFileSync(file, ' '.repeat(maxBytes * 2));
      grew = true;
    }
    return result;
  });
  const unbounded = vi.spyOn(fs, 'readFileSync');
  const reads = vi.spyOn(fs, 'readSync');
  const closes = vi.spyOn(fs, 'closeSync');
  const io = defaultOwedFixIo({ snapshotPath: file, claimsDir: tree.claimsDir, clock: () => now, probe: () => dead });
  const lines = [];
  if (kind === 'snapshot') {
    const result = runOwedFixShadow({ repo: 'we', prs: [pr()], now }, io, line => lines.push(line));
    expect(result).toMatchObject({ status: 'snapshot-unreadable', detected: [] });
    expect(lines[0]).toContain('status=snapshot-unreadable');
  } else {
    io.readSnapshot = () => snapshot();
    const result = runOwedFixShadow({ repo: 'we', prs: [pr()], now }, io, line => lines.push(line));
    expect(result.detected).toEqual([]);
    expect(result.skipped[0].reason).toBe('liveness-unknown');
    expect(lines[0]).toContain('unknown=1');
  }
  expect(grew).toBe(true);
  expect(reads.mock.calls.length).toBeGreaterThan(0);
  for (const [fd, buffer, offset, length, position] of reads.mock.calls) {
    expect(buffer.byteLength).toBe(maxBytes + 1);
    expect(offset).toBeGreaterThanOrEqual(0);
    expect(length).toBe(maxBytes + 1 - offset);
    expect(position).toBe(offset);
    expect(closes).toHaveBeenCalledWith(fd);
  }
  expect(reads.mock.results.reduce((total, result) => total + result.value, 0)).toBe(maxBytes + 1);
  expect(unbounded).not.toHaveBeenCalled();
});
it('T16 bounded evidence read closes its descriptor when reading fails', () => {
  const tree = claimTree(); const file = path.join(tree.root, 'snap.json');
  fs.writeFileSync(file, JSON.stringify(snapshot()));
  const opens = vi.spyOn(fs, 'openSync'); const closes = vi.spyOn(fs, 'closeSync');
  const read = vi.spyOn(fs, 'readSync').mockImplementation(() => { throw Object.assign(new Error('denied'), { code: 'EACCES' }); });
  const io = defaultOwedFixIo({ snapshotPath: file, claimsDir: tree.claimsDir, clock: () => now });
  expect(io.readSnapshot()).toBeUndefined();
  expect(read).toHaveBeenCalledTimes(1);
  expect(opens).toHaveBeenCalledWith(file, 'r');
  expect(closes).toHaveBeenCalledWith(opens.mock.results[0].value);
});
it.each([['snapshot', 1048576], ['claim', 65536]])('T16 %s partial reads consume complete evidence within the capped buffer', (kind, maxBytes) => {
  const tree = claimTree(); const value = kind === 'claim' ? claim() : snapshot();
  const file = kind === 'claim' ? tree.write(value) : path.join(tree.root, 'snap.json');
  if (kind === 'snapshot') fs.writeFileSync(file, JSON.stringify(value));
  const read = fs.readSync;
  const reads = vi.spyOn(fs, 'readSync').mockImplementation((fd, buffer, offset, length, position) =>
    read(fd, buffer, offset, Math.min(length, 17), position));
  const io = defaultOwedFixIo({ snapshotPath: file, claimsDir: tree.claimsDir, clock: () => now, probe: () => dead });
  if (kind === 'snapshot') expect(io.readSnapshot()).toEqual(value);
  else expect(io.liveFixer({ repo: 'we', pr: 7336, now, pass: {} })).toBe('none');
  expect(reads.mock.calls.length).toBeGreaterThan(1);
  for (const [, buffer, offset, length, position] of reads.mock.calls) {
    expect(buffer.byteLength).toBe(maxBytes + 1);
    expect(length).toBe(maxBytes + 1 - offset);
    expect(position).toBe(offset);
  }
  expect(reads.mock.results.reduce((total, result) => total + result.value, 0)).toBe(Buffer.byteLength(JSON.stringify(value)));
});
const invalidSnapshots = [null, [], ...[undefined, null, []].map(prs => snapshot({}, { prs })),
  ...['covered', 'total'].flatMap(field => [undefined, -1, 1.5, '7', NaN, 2 ** 53].map(value => snapshot({}, { [field]: value }))),
  snapshot({}, { covered: undefined, total: undefined }), ...[undefined, 123, 'bad'].map(generatedAt => snapshot({}, { generatedAt }))];
it.each(invalidSnapshots.map((value, n) => [n, value]))('T16 invalid snapshot case %s fails closed', (_n, value) => {
  expect(owedRowsFromSnapshot(value, () => head, now)).toMatchObject({ status: 'snapshot-invalid', rows: [] });
  const lines = []; runOwedFixShadow({ repo: 'we', prs: [pr()], now }, ioFor(value), line => lines.push(line));
  expect(lines[0]).toContain('status=snapshot-invalid');
});
it.each([{ stale: true }, { stale: undefined }, { covered: 0, total: 1 },
  { generatedAt: new Date(now - 1800001).toISOString() }, { generatedAt: new Date(now + 1).toISOString() }])('T16 stale snapshot %s refuses', extra => {
  expect(owedRowsFromSnapshot(snapshot({}, extra), () => head, now)).toMatchObject({ status: 'snapshot-stale', rows: [] });
});
it.each([['bad', entry()], [key('we', 0), entry()], [key('we', -1), entry()], [key(), null],
  [key(), 'bad'], [key(), entry({ head: 'bad' })]])('T16 malformed row %s refuses', (id, value) => {
  expect(detect({ [id]: value }).skipped[0].reason).toBe('row-malformed');
});
it.each(['healthy', 'stuck'])('T16 checker class %s refuses', cls => reason(entry({ cls }), 'checker-handled'));
it('T17 pass IO is strictly opt-in', () => {
  const io = ioFor(); const options = passOptions(); runReconcilePass(options);
  expect(io.readSnapshot).not.toHaveBeenCalled();
  runReconcilePass({ ...options, owedFixIo: io }); expect(io.readSnapshot).toHaveBeenCalledTimes(1);
});
it.each([20, 29])('T18 publication age %sm still detects the documented claimless-handler false positive', minutes => {
  const tree = claimTree(); const file = path.join(tree.root, 'snap.json');
  fs.writeFileSync(file, JSON.stringify(snapshot(undefined, { generatedAt: new Date(now - minutes * 60000).toISOString() })));
  const lines = []; const result = runOwedFixShadow({ repo: 'we', prs: [pr()], now }, defaultOwedFixIo({ snapshotPath: file,
    claimsDir: tree.claimsDir, clock: () => now, probe: () => dead }), line => lines.push(line));
  expect(result.detected).toHaveLength(1); expect(lines[0]).toContain(`snap=${minutes}m`);
});

// Source text is supplied by Vite, then scanned in a temporary tree; no checkout/cwd traversal.
it('T8 T14 T17 imported source contracts exclude actions, subprocesses and CLI opt-in', () => {
  const sources = { 'scripts/conveyor/owed-fix-recovery.mjs': source, 'scripts/conveyor/reconcile-pass.mjs': passSource };
  // Static raw imports make these contracts visible to Vitest's related-test selection.
  for (const [file, text] of Object.entries(sources)) {
    if (file.endsWith('owed-fix-recovery.mjs')) {
      const imports = [...text.matchAll(/from\s+['"]([^'"]+)['"]/g)].map(match => match[1]);
      expect(imports.join('\n')).not.toMatch(/(?:child_process|pid-alive\.mjs|reconcile-fix-dispatch\.mjs|fix-dispatch-claim\.mjs|ci-heal-pr-dispatch\.mjs|fix-claim-store\.mjs)/);
      expect(text.match(/process\.kill\(/g)).toHaveLength(1);
      expect(text).toMatch(/process\.kill\(pid, 0\)/); expect(text).not.toMatch(/console\.|process\.(?:stdout|stderr)/);
    } else {
      const cli = text.slice(text.indexOf('const IS_CLI ='), text.indexOf('/** xng7q1p:'));
      expect(cli).not.toContain('owedFixIo');
      expect(cli).toContain('result = runReconcilePass({');
      expect(createHash('sha256').update(cli).digest('hex')).toBe('c6677ec76b91443d75ab52b1b09f1e4f20242469c080902076c55e5112bc562e');
    }
  }
});
