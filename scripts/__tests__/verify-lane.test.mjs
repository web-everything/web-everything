/**
 * @file scripts/__tests__/verify-lane.test.mjs
 * @repo-scanning-test scope=files
 * @description Behavioral proof of the #2833 verification WRITER (`scripts/verify-lane.mjs`) — the IO half the
 *   pure core (`lane-verify.mjs`) cannot cover. It reproduces the overlapping-runs RACE that finding 1 caught:
 *   two `verify-lane` runs share one clone's marker, and the finish write must never stamp a result for a sha it
 *   did not verify. A slow GREEN run at X must NOT stamp green over a RED record for Y — the exact false-green
 *   this guard exists to kill, reintroduced in the guard's own writer.
 *
 *   Substrate: an ephemeral throwaway `git init` repo under `mkdtemp` (never the shared lane pool; decision
 *   #2274). The "overlapping run" is simulated by a GATE command that overwrites the marker with a red record
 *   for a DIFFERENT sha mid-run — i.e. between this run's start-write and its finish-write, exactly when a real
 *   sibling run B would claim the marker.
 *   Every child verify-lane run that inherits this file's default resolves its admission pool
 *   (`LANE_POOL_ROOT`) to a private, pre-created directory under the test's temp root; fixtures with their own
 *   `LANE_POOL_ROOT` keep that private path and its intended created-or-absent state. No child uses the host
 *   pool, so children never log to or queue on host admission.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, existsSync, chmodSync, readdirSync, renameSync, realpathSync, symlinkSync } from 'node:fs';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { acquireRunnerLease, makeOwner, heartbeatRunnerLease, RUNNER_LEASE_MINUTES } from '../../skills-src/conveyor/runner-lock.mjs';
import { VERIFY_DAEMON_LEASE_KEY } from '../../skills-src/conveyor/verify-daemon.mjs';
import { LEASE_FILENAME } from '../lib/lane-lease.mjs';
import { keepAliveScript } from '../lib/test-keepalive.mjs';
import { pidIdentity } from '../lib/pid-alive.mjs';
// A killed process whose parent died too is adopted by its reaper. On Linux that can be a PR_SET_CHILD_SUBREAPER
// ancestor that reaps only when its own task ends (the Forge runner supervisor), so the corpse stays a zombie and
// `kill(pid, 0)` still succeeds. Dead means gone or zombie; an unreadable probe is not proof of death.
const expectDead = (pid, message) => expect(pidIdentity(pid), message).toMatchObject({ alive: false });
import { admissionLockRoot, slotPath } from '../readiness/heavy-admission.mjs';
import { readLockEntry } from '../readiness/file-locks.mjs';
import { verifyFinishBody } from '../lib/lane-verify.mjs';
import { GATE_STARTED_MARKER, GATE_QUEUED_MARKER } from '../conveyor/verify-dispatch.mjs';
import { CARD_ONLY_SKIP_GATE, shellQuote } from '../lib/verify-lane-gate.mjs';
import { BUDGET_LINE_PREFIX, parseBudgetLine } from '../lib/verify-settings.mjs';
import { resolveOperation } from '../operations/run.mjs';
import { runOperationCli } from '../operations/cli-adapter.mjs';
import { createMemoryRunStore } from '../operations/run-store.mjs';
import * as fallbackLog from '../lib/remote-fallback-log.mjs';
import { canonicalPath } from '../readiness/heavy-admission.mjs';
import reviewPolicyContract from '../lib/review-policy.contract.json';
import dispatchRoutingPolicy from '../lib/dispatch-routing-policy.json';

const VERIFY_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

describe('FALLBACK-LOG-NOISE host fallback log', () => {
  const reason = 'remote.enabled=true (platform); loadPerCore=0.41 <= 0.6';
  const logFile = root => join(root, 'remote-fallbacks.jsonl');
  const rows = root => readFileSync(logFile(root), 'utf8').trim().split('\n').map(JSON.parse);
  const record = options => fallbackLog.recordLocalSlotFallback({
    lockRoot: join(lockRoot, 'fallback-log'), repo: dir, kind: 'files', reason,
    now: () => 0, env: { VITEST: 'true' }, hostRoots: () => [join(lockRoot, 'host')], ...options,
  });
  const roots = options => fallbackLog.hostFallbackLockRoots({
    userInfo: () => ({ homedir: join(lockRoot, 'home') }), homedir: () => join(lockRoot, 'home'),
    moduleRoot: join(lockRoot, 'workspace', '.lanes', 'web-everything', 'lane-9'), ...options,
  });

  // Load production code, but inject every machine boundary for the real CLI children. In particular, no Git
  // call may reach the tooling checkout or siblings, and no settings read may reach the real home/checkout.
  function childEnvironment() {
    const home = join(lockRoot, 'home');
    const bin = join(lockRoot, 'bin');
    const checkout = join(lockRoot, 'workspace', '.lanes', 'web-everything', 'lane-9');
    for (const path of [home, bin, checkout, join(lockRoot, 'tmp')]) mkdirSync(path, { recursive: true });
    const settings = join(lockRoot, 'verify-settings.json');
    writeFileSync(settings, JSON.stringify({ phaseTimeoutMs: 60000, alwaysRunTests: [], retryFailed: 0,
      selection: 'pr', standards: 'always' }));
    const preferences = join(lockRoot, 'build-preferences.json');
    writeFileSync(preferences, JSON.stringify({ build: { finalGate: 'related', finalGateStandards: 'selected' } }));
    for (const [name, contract] of [['review-policy.contract.json', reviewPolicyContract], ['dispatch-routing-policy.json', dispatchRoutingPolicy]])
      writeFileSync(join(lockRoot, name), JSON.stringify(contract));
    const moduleUrl = name => pathToFileURL(join(VERIFY_ROOT, name)).href;
    const logger = moduleUrl('scripts/lib/remote-fallback-log.mjs');
    const admission = moduleUrl('scripts/readiness/heavy-admission.mjs');
    const settingsUrl = moduleUrl('scripts/lib/verify-settings.mjs');
    const loader = join(lockRoot, 'loader.mjs');
    writeFileSync(loader, `export async function load(url, context, next) {
      if (url === ${JSON.stringify(moduleUrl('skills-src/conveyor/verify-daemon.mjs'))}) return {
        format: 'module', shortCircuit: true, source: ${JSON.stringify(`export const VERIFY_DAEMON_LEASE_KEY = ${JSON.stringify(VERIFY_DAEMON_LEASE_KEY)};`)} };
      if (url === ${JSON.stringify(settingsUrl)}) return { format: 'module', shortCircuit: true,
        source: 'export * from ' + ${JSON.stringify(JSON.stringify(settingsUrl + '?original'))} + '; import { loadVerifySettingsFile as load } from ' + ${JSON.stringify(JSON.stringify(settingsUrl + '?original'))} + '; export function loadVerifySettingsFile(path = ' + ${JSON.stringify(JSON.stringify(settings))} + ', options) { return load(path, options); }' };
      const result = await next(url, context);
      if ([${JSON.stringify(logger)}, ${JSON.stringify(admission)}].includes(url)) return { ...result,
        source: String(result.source).replaceAll('import.meta.url', JSON.stringify(${JSON.stringify(pathToFileURL(join(checkout, 'scripts/lib/remote-fallback-log.mjs')).href)})) };
      if (url === ${JSON.stringify(moduleUrl('scripts/lib/verify-lane-gate.mjs'))}) return { ...result,
        source: String(result.source).replace('export function initializeVerifierIdentity(', 'function originalInitializeVerifierIdentity(')
          .replace('const noWholeSuiteOffload = () => false;', 'const noWholeSuiteOffload = () => true;')
          .replace('export function aliasPolicyInputs(', 'function originalAliasPolicyInputs(')
          + '\\nexport const initializeVerifierIdentity = () => ({ sha: "${'a'.repeat(40)}", scriptsClean: false }); export const aliasPolicyInputs = () => [];' };
      if (url === ${JSON.stringify(moduleUrl('scripts/lib/verify-ci-only.mjs'))}) return { ...result,
        source: String(result.source).replace('export function hostSaturation(', 'function originalHostSaturation(')
          + '\\nexport const hostSaturation = () => ({ saturated: false, known: true });' };
      return result;
    }`);
    for (const [name, status] of [['gh', 99], ['pgrep', 1], ['ps', 0], ['launchctl', 1], ['lsof', 0]]) {
      const path = join(bin, name);
      writeFileSync(path, `#!${process.execPath}\nprocess.exit(${status});\n`); chmodSync(path, 0o755);
    }
    // The watchdog captures its own source for a worker. Give that captured source the SAME clock origin;
    // otherwise its real wall clock sees the fixture's deadline in the past and fires before the gate runs.
    const clockSource = `const FixtureDate = Date;
      globalThis.Date = class extends FixtureDate {
        constructor(...args) { super(...(args.length ? args : [Date.now()])); }
        static now() { return 1796472000000 + Math.floor(performance.timeOrigin + performance.now() - ${performance.timeOrigin}); }
      };`;
    const preload = 'data:text/javascript,' + encodeURIComponent(`
      import os from 'node:os'; import fs from 'node:fs'; import cp from 'node:child_process';
      import { register, syncBuiltinESMExports } from 'node:module';
      os.homedir = () => ${JSON.stringify(home)};
      os.userInfo = () => ({ homedir: ${JSON.stringify(home)}, username: 'fixture', uid: 1000, gid: 1000, shell: '/bin/sh' });
      os.hostname = () => 'fixture-host'; os.cpus = () => Array.from({ length: 8 }, () => ({}));
      os.loadavg = () => [0.8, 0.8, 0.8]; os.freemem = () => 16 * 1024 ** 3; os.totalmem = () => 32 * 1024 ** 3;
      ${clockSource}
      const exec = cp.execFileSync;
      cp.execFileSync = (command, args, options = {}) => {
        if (command === 'git') {
          if (args.some(a => ['fetch', 'push', 'ls-remote'].includes(a))) throw new Error('fixture refuses network Git');
          if (args.includes('remote')) return options.encoding ? '' : Buffer.alloc(0);
          if (options.cwd !== ${JSON.stringify(dir)}) throw new Error('fixture refuses external Git cwd: ' + options.cwd);
        }
        return exec(command, args, { timeout: 5000, maxBuffer: 1024 * 1024, ...options });
      };
      const read = fs.readFileSync;
      fs.readFileSync = (path, ...args) => {
        const name = path instanceof URL ? path.pathname : String(path);
        for (const contract of ['review-policy.contract.json', 'dispatch-routing-policy.json'])
          if (name.endsWith('/' + contract)) return read(${JSON.stringify(lockRoot)} + '/' + contract, ...args);
        if (name.endsWith('/tree-watchdog.mjs')) {
          const source = read(path, ...args), captured = ${JSON.stringify(clockSource + '\n')} + source.toString();
          return typeof source === 'string' ? captured : Buffer.from(captured);
        }
        if (!name.startsWith(${JSON.stringify(lockRoot + '/')}) && !name.startsWith(${JSON.stringify(dir + '/')})
            && !/\\.[cm]?js$/.test(name) && !name.includes('/node_modules/'))
          throw Object.assign(new Error('fixture refuses external data: ' + name), { code: 'ENOENT' });
        return read(path, ...args);
      };
      syncBuiltinESMExports(); register(${JSON.stringify(pathToFileURL(loader).href)});
    `);
    const env = { HOME: home, TMPDIR: join(lockRoot, 'tmp'), PATH: `${bin}:${process.env.PATH}`,
      GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', VITEST: 'true', WE_TOOLS_ROOT_REEXEC: checkout,
      WE_COORDINATION_ROOT: join(lockRoot, 'coordination'), WE_BUILD_FINAL_GATE: 'related',
      WE_BUILD_FINAL_GATE_STANDARDS: 'selected', WE_PLATFORM_PREFERENCES_FILE: preferences, NODE_OPTIONS: `--import=${preload}` };
    for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
    return { checkout, env };
  }

  it('normalizeFallbackReason maps decideRemote text to its class', () => {
    for (const [raw, expected] of [[reason, 'local-below-threshold'],
      ['remote.enabled=false (platform)', 'local-remote-disabled'],
      ['remote.enabled=true (platform); load-unreadable', 'local-load-unreadable'],
      ...['raw-command', 'no-checkout-admission-wrapper', 'vitest-related-local-only', 'local-flag',
        'admission-bypass', 'remote-preflight-unreadable', null].map(raw => [raw, raw])]) {
      expect(fallbackLog.normalizeFallbackReason(raw)).toBe(expected);
    }
  });
  it('the eligible-but-local form stays a real fallback', () => {
    for (const raw of ['remote.enabled=true (platform); loadPerCore=0.8 > 0.6', 'remote.enabled=true (platform); mode=always'])
      expect(fallbackLog.normalizeFallbackReason(raw)).toBe(raw);
  });
  it('logged rows carry the class and the raw text as detail', () => {
    expect(record()).toMatchObject({ reason: 'local-below-threshold', detail: reason });
    expect(record({ detail: 'given' })).toMatchObject({ reason: 'local-below-threshold', detail: 'given' });
    expect(rows(join(lockRoot, 'fallback-log'))).toHaveLength(2);
  });
  it('unreadable load stays a real cause in aggregation', () => {
    expect(fallbackLog.summarize([{ reason: 'local-load-unreadable' }, { reason: 'local-below-threshold' }]))
      .toMatchObject({ topReal: { reason: 'local-load-unreadable' }, advisory: 1 });
  });
  it.each([{ VITEST: 'true' }, { WE_UNDER_TEST: '1' }])('under test the logger refuses a host lock root (%j)', env => {
    expect(record({ lockRoot, env, hostRoots: () => [lockRoot] })).toBeNull();
    expect(existsSync(logFile(lockRoot))).toBe(false);
  });
  it('spelling variants still match', () => {
    const link = join(lockRoot, 'link'); const target = join(lockRoot, 'target');
    mkdirSync(target); symlinkSync(target, link);
    for (const path of [link, target + '/']) {
      expect(record({ lockRoot: path, hostRoots: () => [realpathSync(target)] })).toBeNull();
      expect(existsSync(logFile(target))).toBe(false);
    }
  });
  it('outside test the same root is written without discovering roots', () => {
    const hostRoots = vi.fn(() => [lockRoot]);
    expect(record({ lockRoot, env: {}, hostRoots })).not.toBeNull();
    expect(rows(lockRoot)).toHaveLength(1); expect(hostRoots).not.toHaveBeenCalled();
  });
  it('under test a private root is written', () => {
    expect(record()).not.toBeNull(); expect(rows(join(lockRoot, 'fallback-log'))).toHaveLength(1);
  });
  it('hostFallbackLockRoots names the home-derived host pool', () => {
    expect(roots()).toContain(canonicalPath(join(lockRoot, 'home', 'workspace', '.lanes', '.admission', 'heavy')));
  });
  it('hostFallbackLockRoots names the module-derived host pool', () => {
    expect(roots()).toEqual([
      canonicalPath(join(lockRoot, 'home', 'workspace', '.lanes', '.admission', 'heavy')),
      canonicalPath(join(lockRoot, 'workspace', '.lanes', '.admission', 'heavy')),
    ]);
  });
  it('home discovery falls back to homedir when userInfo fails or is empty', () => {
    for (const userInfo of [() => { throw new Error('x'); }, () => ({ homedir: '' })])
      expect(roots({ userInfo })).toHaveLength(2);
  });
  it.each([() => { throw new Error('z'); }, () => null, () => [], () => [''], () => [42]])(
    'root discovery failure never throws and refuses under test (%#)', hostRoots => {
      expect(record({ lockRoot, hostRoots })).toBeNull(); expect(existsSync(logFile(lockRoot))).toBe(false);
    });
  it('an invalid lock root never throws', () => { expect(record({ lockRoot: 42 })).toBeNull(); });
  it('moduleRoot undefined selects the checkout default', () => {
    const { checkout, env } = childEnvironment();
    const code = `import { hostFallbackLockRoots } from ${JSON.stringify(pathToFileURL(join(VERIFY_ROOT, 'scripts/lib/remote-fallback-log.mjs')).href)};
      const options = { userInfo: () => ({ homedir: ${JSON.stringify(env.HOME)} }), homedir: () => ${JSON.stringify(env.HOME)} };
      console.log(JSON.stringify([hostFallbackLockRoots(options), hostFallbackLockRoots({ ...options, moduleRoot: undefined })]));`;
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
      cwd: dir, env, encoding: 'utf8', timeout: 15000, maxBuffer: 1024 * 1024,
    });
    expect(result.error, result.stderr).toBeUndefined(); expect(result.status, result.stderr).toBe(0);
    const expected = [canonicalPath(join(env.HOME, 'workspace', '.lanes', '.admission', 'heavy')),
      canonicalPath(join(checkout, '../../..', '.lanes', '.admission', 'heavy'))];
    expect(JSON.parse(result.stdout)).toEqual([expected, expected]);
  });
  it('an unavailable module checkout is incomplete discovery', () => { expect(roots({ moduleRoot: null })).toBeNull(); });
  it('a failed home source is incomplete discovery', () => {
    expect(roots({ userInfo: () => { throw new Error('x'); }, homedir: () => { throw new Error('y'); } })).toBeNull();
    expect(roots({ userInfo: () => ({ homedir: '' }), homedir: () => '' })).toBeNull();
  });
  it.each(['home', 'module'])('partial %s discovery refuses every row under test', missing => {
    const hostRoots = () => roots(missing === 'home'
      ? { userInfo: () => { throw new Error('x'); }, homedir: () => { throw new Error('y'); } } : { moduleRoot: null });
    expect(record({ lockRoot, hostRoots })).toBeNull(); expect(existsSync(logFile(lockRoot))).toBe(false);
  });
  it('verify-lane children log to the private pool', () => {
    childEnvironment();
    const result = runVerify('true');
    expect(result.code, result.stderr).toBe(0);
    expect(rows(join(lockRoot, 'admission-pool', '.admission', 'heavy')))
      .toContainEqual(expect.objectContaining({ lane: basename(dir), reason: 'raw-command' }));
  });
  it('a remote-disabled phase logs the class with the raw text as detail', () => {
    childEnvironment();
    const f = fixture({ phaseAdmission: '1' }); mkdirSync(join(dir, 'pool'), { recursive: true });
    const result = f.invoke([], { CI: '', WE_HEAVY_ADMISSION_HELD: '', WE_HEAVY_ADMISSION: '' });
    expect(result.stderr).toContain('remote.enabled=false (');
    const logged = rows(join(dir, 'pool', '.admission', 'heavy'));
    expect(logged, result.stderr).toContainEqual(expect.objectContaining({ reason: 'local-remote-disabled', detail: expect.stringMatching(/^remote\.enabled=false \(/) }));
    expect(logged.some(row => row.reason.startsWith('remote.enabled='))).toBe(false);
  });
});

describe('PHASE-BUDGET-1 real CLI', () => {
  function budgetFixture(hang = null, restamp = null) {
    for (const sub of ['bin', 'home', 'tmp', 'scripts']) mkdirSync(join(dir, sub), { recursive: true });
    const settings = join(dir, '.git', 'budget-settings.json');
    writeFileSync(settings, JSON.stringify({ phaseTimeoutMs: 1800000, alwaysRunTests: hang === 'scan' ? ['guard.test.mjs'] : [],
      retryFailed: 0, selection: 'pr', standards: 'always' }));
    const settingsUrl = pathToFileURL(resolve(dirname(fileURLToPath(import.meta.url)), '../lib/verify-settings.mjs')).href;
    const saturationUrl = pathToFileURL(resolve(dirname(fileURLToPath(import.meta.url)), '../lib/verify-ci-only.mjs')).href;
    const admissionUrl = pathToFileURL(resolve(dirname(fileURLToPath(import.meta.url)), '../readiness/heavy-admission.mjs')).href;
    const watchdogUrl = pathToFileURL(resolve(dirname(fileURLToPath(import.meta.url)), '../lib/tree-watchdog.mjs')).href;
    const gateUrl = pathToFileURL(resolve(dirname(fileURLToPath(import.meta.url)), '../lib/verify-lane-gate.mjs')).href;
    const daemonUrl = pathToFileURL(resolve(VERIFY_ROOT, 'skills-src/conveyor/verify-daemon.mjs')).href;
    // Keep the real threaded watchdog, with a process tree consisting only of this fixture's child.
    // Linux's production escape scan reads /proc rather than ps; inject that boundary too.
    const killHelper = `import { readFileSync } from 'node:fs';
      export const ownProcessGroup = () => 900001;
      export function killProcessTree(pid, signal, { afterTree }) {
        const child = JSON.parse(readFileSync(${JSON.stringify(join(dir, 'phase.pid'))}, 'utf8'));
        const kill = p => { try { process.kill(p, signal); } catch (error) { if (error.code !== 'ESRCH') throw error; } };
        if (child.ppid === pid) kill(child.pid);
        kill(pid); afterTree();
      }`;
    const loader = join(dir, '.git', 'budget-loader.mjs');
    writeFileSync(loader, `export async function load(url, context, next) {
      if (url === ${JSON.stringify(daemonUrl)}) return { format: 'module', shortCircuit: true,
        source: ${JSON.stringify(`export const VERIFY_DAEMON_LEASE_KEY = ${JSON.stringify(VERIFY_DAEMON_LEASE_KEY)};`)} };
      if (url === ${JSON.stringify(settingsUrl)}) return { format: 'module', shortCircuit: true, source:
        'export * from ' + ${JSON.stringify(JSON.stringify(settingsUrl + '?original'))} + '; import { loadVerifySettingsFile as load } from ' + ${JSON.stringify(JSON.stringify(settingsUrl + '?original'))} + '; export function loadVerifySettingsFile(path = ' + ${JSON.stringify(JSON.stringify(settings))} + ', options) { return load(path, options); }' };
      const result = await next(url, context);
      if (url === ${JSON.stringify(gateUrl)}) return { ...result, source: String(result.source)
        .replace('const noWholeSuiteOffload = () => false;', 'const noWholeSuiteOffload = () => true;')
        .replace('export function initializeVerifierIdentity(', 'function originalInitializeVerifierIdentity(')
        .replace('export function aliasPolicyInputs(', 'function originalAliasPolicyInputs(')
        + '\\nexport const initializeVerifierIdentity = () => ({ sha: "' + 'a'.repeat(40) + '", scriptsClean: false }); export const aliasPolicyInputs = () => [];' };
      if (url === ${JSON.stringify(watchdogUrl)}) return { ...result, source: String(result.source).replace("readFileSync(helperPath).toString('base64')", ${JSON.stringify(JSON.stringify(Buffer.from(killHelper).toString('base64')))}) };
      if (url === ${JSON.stringify(saturationUrl)}) return { ...result, source: String(result.source).replace('export function hostSaturation(', 'function originalHostSaturation(') + '\\nexport const hostSaturation = () => ({ saturated: false, known: true });' };
      if (url === ${JSON.stringify(admissionUrl)}) {
        let source = String(result.source);
        for (const name of ['acquireSlotBlocking', 'heartbeatOwnedSlot', 'releaseOwnedSlot']) source = source.replace(new RegExp('export (async )?function ' + name + '\\\\('), '$1function original' + name + '(');
        return { ...result, source: source + ${JSON.stringify(`
          export const acquireSlotBlocking = async () => ({ ok: true, slot: 0, waitedMs: 0 });
          export const heartbeatOwnedSlot = () => true;
          export const releaseOwnedSlot = () => { appendFileSync(${JSON.stringify(join(dir, 'releases.txt'))}, 'released\\n'); return true; };
        `)} };
      }
      return result;
    }`);
    const executable = (name, body) => { const p = join(dir, 'bin', name); writeFileSync(p, `#!${process.execPath}\n${body}\n`); chmodSync(p, 0o755); };
    executable('npx', `const fs = require('node:fs'); const args = process.argv.slice(2);
      const phase = args.some(a => a.includes('guard.test.mjs')) ? 'scan' : 'vitest';
      fs.writeFileSync('phase.pid', JSON.stringify({ pid: process.pid, ppid: process.ppid }));
      fs.writeFileSync(phase + '.env', JSON.stringify(process.env));
      if (phase === ${JSON.stringify(hang)}) { console.log('stub-progress-line'); ${keepAliveScript({ anchorPid: process.pid, maxLifetimeMs: 60000 })} }
      else { const report = args.find(a => a.startsWith('--outputFile.json='));
        if (report) fs.writeFileSync(report.slice('--outputFile.json='.length), JSON.stringify({ testResults: [{ name: process.cwd() + '/one.test.mjs', assertionResults: [{ status: 'passed' }] }] })); }
    `);
    executable('ps', `const fs = require('node:fs'); const args = process.argv.slice(2);
      if (args.includes('pgid=')) console.log('900001');
      else if (!args.includes('-E') && fs.existsSync(${JSON.stringify(join(dir, 'phase.pid'))})) {
        const p = JSON.parse(fs.readFileSync(${JSON.stringify(join(dir, 'phase.pid'))}, 'utf8'));
        console.log(p.pid + ' ' + p.ppid + ' 900001'); console.log(p.ppid + ' 1 900001'); }
    `);
    executable('lsof', 'process.exit(0);'); executable('pgrep', 'process.exit(1);'); executable('launchctl', 'process.exit(1);');
    executable('gh', `throw new Error('unexpected fixture gh call');`);
    writeFileSync(join(dir, 'one.test.mjs'), '// inventory fixture\n');
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ scripts: { 'test:unit': 'true' } }));
    writeFileSync(join(dir, 'scripts/check-standards.mjs'), hang === 'standards'
      ? keepAliveScript({ anchorPid: process.pid, maxLifetimeMs: 60000 }) : '// fixture validator\n');
    const preferences = join(dir, '.git', 'preferences.json');
    writeFileSync(preferences, JSON.stringify({ heavyAdmission: { cap: 2, remote: { enabled: false } } }));
    const gitEnv = { PATH: process.env.PATH, HOME: join(dir, 'home'), TMPDIR: join(dir, 'tmp'), GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' };
    const git = args => execFileSync('git', args, { cwd: dir, env: gitEnv, timeout: 5000 });
    git(['add', '.']); git(['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'budget fixture']); git(['branch', 'origin/main']);
    if (hang === 'scan') writeFileSync(join(dir, 'guard.test.mjs'), '// untracked guard, outside tracked inventory\n');
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ scripts: { 'test:unit': 'true' }, changed: true }));
    const preload = 'data:text/javascript,' + encodeURIComponent(`
      import os from 'node:os'; import fs from 'node:fs';
      import { register, syncBuiltinESMExports } from 'node:module';
      os.cpus = () => Array.from({ length: 30 }, () => ({}));
      os.homedir = () => ${JSON.stringify(join(dir, 'home'))};
      os.userInfo = () => ({ homedir: ${JSON.stringify(join(dir, 'home'))}, username: 'fixture', uid: 1000, gid: 1000, shell: '/bin/sh' });
      os.hostname = () => 'fixture-host';
      const read = fs.readFileSync;
      fs.readFileSync = (path, ...args) => {
        const name = path instanceof URL ? path.pathname : String(path);
        if (!name.startsWith(${JSON.stringify(dir + '/')}) && !/\\.[cm]?js$/.test(name)
            && !name.endsWith('.contract.json') && !name.endsWith('/dispatch-routing-policy.json')
            && !name.includes('/node_modules/')) throw Object.assign(new Error('fixture has no external data: ' + name), { code: 'ENOENT' });
        return read(path, ...args);
      };
      syncBuiltinESMExports(); register(${JSON.stringify(pathToFileURL(loader).href)});
      const stderrWrite = process.stderr.write.bind(process.stderr);
      process.stderr.write = (chunk, ...args) => {
        const trigger = ${JSON.stringify(restamp === 'before gate start' ? 'verify-lane: phase timeout ' : restamp === 'at main call' ? '⏱ gate execution starting (suites:' : null)};
        if (trigger && String(chunk).startsWith(trigger)) {
          const marker = ${JSON.stringify(join(dir, '.git', '.lane-verify'))};
          const replacement = JSON.parse(fs.readFileSync(marker, 'utf8'));
          delete replacement.runId;
          replacement.startedAt = '2026-12-02T23:30:00.000Z';
          const text = JSON.stringify(replacement);
          fs.writeFileSync(marker, text);
          fs.writeFileSync(${JSON.stringify(join(dir, 'replacement.json'))}, text);
        }
        return stderrWrite(chunk, ...args);
      };
      const RealDate = Date, clock = () => Math.floor(performance.timeOrigin + performance.now());
      globalThis.Date = class extends RealDate {
        constructor(...args) { super(...(args.length ? args : [clock()])); }
        static now() { return clock(); }
      };
    `);
    return (extra = {}, selected = false) => {
      if (selected) { git(['checkout', '--', 'package.json']); writeFileSync(join(dir, 'one.test.mjs'), '// changed'); }
      const r = spawnSync(process.execPath, [VERIFY_LANE, '--json', ...(restamp ? ['--run-id=old-dispatch'] : [])], { cwd: dir, timeout: 20000, maxBuffer: 1024 * 1024,
        env: { ...gitEnv, PATH: `${join(dir, 'bin')}:${process.env.PATH}`, TMPDIR: join(dir, 'tmp'),
          CONVEYOR_RUNNER_LOCK_ROOT: lockRoot, LANE_POOL_ROOT: join(dir, 'pool'), WE_COORDINATION_ROOT: join(dir, 'coord'),
          WE_PLATFORM_PREFERENCES: preferences, WE_PLATFORM_PREFERENCES_FILE: preferences,
          WE_TOOLS_ROOT_REEXEC: dir, VITEST: 'true',
          WE_BUILD_FINAL_GATE: 'related', WE_BUILD_FINAL_GATE_STANDARDS: 'selected',
          NODE_OPTIONS: `--import=${preload}`, ...extra }, encoding: 'utf8' });
      expect(r.error, r.stderr).toBeUndefined();
      expect(r.stdout.trim(), r.stderr).not.toBe('');
      return { ...r, json: JSON.parse(r.stdout.trim().split('\n').at(-1)) };
    };
  }
  it.each([true, false])('prints one authenticated budget line before the gate starts (nonce=%s)', signed => {
    const run = budgetFixture();
    const r = run(signed ? { WE_VERIFY_MARKER_NONCE: 'ab'.repeat(16) } : {}, true);
    const line = 'verify-lane: vitest phase budget 1800000ms (source=flat; reason=not-full-fallback; tests=-; needMs=-; floorMs=1800000; capMs=7200000; workers=-)' + (signed ? ` [nonce=${'ab'.repeat(16)}]` : '');
    expect(r.stderr.split('\n').filter(l => l.startsWith('verify-lane: vitest phase budget '))).toEqual([line]);
    expect(r.stderr.indexOf(line)).toBeLessThan(r.stderr.indexOf('⏱ gate execution starting'));
  });
  it.each(['before gate start', 'at main call'])('supersedes without a verdict write when an identical request re-stamps the marker %s', stage => {
    const r = budgetFixture(null, stage)();
    expect(r.json, r.stderr).toMatchObject({ status: 'superseded', reason: 'superseded' });
    expect(r.status).toBe(3);
    expect(readFileSync(marker(), 'utf8')).toBe(readFileSync(join(dir, 'replacement.json'), 'utf8'));
    expect(JSON.parse(readFileSync(marker(), 'utf8'))).toMatchObject({ status: 'running' });
    expect(existsSync(join(dir, 'vitest.env'))).toBe(false);
    expect(existsSync(join(dir, '.git', '.lane-verify-deferred'))).toBe(false);
    expect(readFileSync(join(dir, 'releases.txt'), 'utf8')).toBe('released\n');
  });
  it('logs the same capped floor and source that the non-main watchdog enforces', () => {
    const r = budgetFixture('standards')({ WE_VERIFY_PHASE_BUDGET_CAP_MS: '2000' });
    expect(r.json.status, r.stderr).toBe('infrastructure-failure');
    const record = JSON.parse(readFileSync(marker(), 'utf8'));
    expect(record.infrastructure).toMatchObject({ phase: 'standards', ceilingMs: 2000 });
    expect(r.stderr).toContain('verify-lane: phase timeout 2000ms (phaseTimeoutMs, file-capped)');
    expect(r.stderr).toContain('phase exceeded phaseTimeoutMs=2000 (file-capped)');
  }, 25000);
  it.each(['vitest', 'scan', 'standards'])('timeout persists the enforced call budget on the final marker (%s)', phase => {
    const run = budgetFixture(phase);
    const r = run({ WE_VERIFY_PHASE_BUDGET_CAP_MS: '2000', WE_VERIFY_PHASE_BUDGET_PER_TEST_MS: '60000' });
    expect(r.json.status, r.stderr).toBe('infrastructure-failure');
    const record = JSON.parse(readFileSync(marker(), 'utf8'));
    expect(record.phaseBudget).toMatchObject({ source: 'sized-capped' });
    expect(record.infrastructure).toMatchObject({ phase, ceilingMs: 2000, reason: phase === 'vitest' ? 'budget-exceeded' : 'verify-timeout' });
    if (phase === 'vitest') {
      expect(record.infrastructure).toMatchObject({ budgetMs: 2000, needMs: 60000, testCount: 1 });
      expect(record.infrastructure.workersApplied).toBe(record.phaseBudget.workers);
      expect(record.infrastructure.outputTail.join('\n')).toContain('stub-progress-line');
      expect(r.stderr).toContain('killed its process tree'); expect(record.infrastructure).not.toHaveProperty('treeKill');
    } else expect(record.infrastructure).not.toHaveProperty('budgetMs');
  }, 25000);
});

const namedSuitesCommand = `npx vitest run ${JSON.parse(readFileSync(resolve(VERIFY_ROOT, 'scripts/verify-settings.json'), 'utf8')).alwaysRunTests.slice().sort().map(shellQuote).join(' ')} --passWithNoTests`;

// Selection fixtures explicitly opt into the related-selection policy.
beforeEach(() => {
  vi.stubEnv('WE_BUILD_FINAL_GATE', 'related');
  vi.stubEnv('WE_BUILD_FINAL_GATE_STANDARDS', 'selected');
});
afterEach(() => vi.unstubAllEnvs());

const VERIFY_LANE = resolve(VERIFY_ROOT, 'scripts/verify-lane.mjs');
const OTHER_SHA = 'b'.repeat(40); // "Y" — the sha the overlapping run's marker belongs to (never this HEAD)

function seedVerifyServer(root, options = {}) {
  const result = acquireRunnerLease(root, makeOwner('verify-test'), { key: VERIFY_DAEMON_LEASE_KEY, ...options });
  expect(result.ok).toBe(true);
}

let dir;
let lockRoot;
let previousLockRoot;
beforeEach(() => {
  previousLockRoot = process.env.CONVEYOR_RUNNER_LOCK_ROOT;
  lockRoot = mkdtempSync(join(tmpdir(), 'verify-server-'));
  const admissionPool = join(lockRoot, 'admission-pool');
  mkdirSync(admissionPool);
  vi.stubEnv('LANE_POOL_ROOT', admissionPool);
  seedVerifyServer(lockRoot);
  process.env.CONVEYOR_RUNNER_LOCK_ROOT = lockRoot;
  dir = mkdtempSync(join(tmpdir(), 'verify-lane-race-'));
  // Remote routing depends on host load: a long whole-file run pushes load over the host threshold, so child gates
  // would wrap vitest segments in a relative `node scripts/readiness/heavy-admission.mjs` that the temp repo lacks.
  // Pin every child to a remote-disabled preferences file (tests needing their own still override the env).
  const noRemote = join(lockRoot, 'no-remote-preferences.json');
  writeFileSync(noRemote, JSON.stringify({ heavyAdmission: { remote: { enabled: false } } }));
  vi.stubEnv('WE_PLATFORM_PREFERENCES', noRemote);
  execFileSync('git', ['init', '-q'], { cwd: dir });
  execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '--allow-empty', '-qm', 'x'], { cwd: dir });
});
afterEach(() => {
  if (previousLockRoot === undefined) delete process.env.CONVEYOR_RUNNER_LOCK_ROOT;
  else process.env.CONVEYOR_RUNNER_LOCK_ROOT = previousLockRoot;
  rmSync(lockRoot, { recursive: true, force: true });
  rmSync(dir, { recursive: true, force: true });
});

const marker = () => join(dir, '.git', '.lane-verify');
// Keep the real settings loader/validation, but give an empty checkout its own tool policy.
// Production deliberately resolves settings from the verifier root, never the target cwd.
function withoutFixtureGuardsEnv() {
  const settings = join(dir, '.git', 'verify-settings.json');
  writeFileSync(settings, JSON.stringify({
    ...JSON.parse(readFileSync(resolve(VERIFY_ROOT, 'scripts/verify-settings.json'), 'utf8')),
    alwaysRunTests: [],
  }));
  const url = pathToFileURL(resolve(VERIFY_ROOT, 'scripts/lib/verify-settings.mjs')).href;
  const original = JSON.stringify(url + '?fixture-original');
  const source = `export * from ${original}; import { loadVerifySettingsFile as load } from ${original};
export function loadVerifySettingsFile(path = ${JSON.stringify(settings)}, options) { return load(path, options); }`;
  const loader = join(dir, '.git', 'verify-settings-loader.mjs');
  writeFileSync(loader, `export async function load(url, context, next) {
    if (url === ${JSON.stringify(url)}) return { format: 'module', shortCircuit: true, source: ${JSON.stringify(source)} };
    return next(url, context);
  }`);
  const preload = 'data:text/javascript,' + encodeURIComponent(`import { register } from 'node:module'; register(${JSON.stringify(pathToFileURL(loader).href)});`);
  return { NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --import=${preload}`.trim() };
}
/** The env a child verify-lane should see: this test run may itself be inside a verify gate, whose own admission,
 *  selection and standards variables would otherwise leak into the child processes and change what they decide. */
const GATE_ONLY_ENV = /^(WE_HEAVY_|WE_VERIFY_|VERIFY_|WE_BUILD_FINAL_|WE_LOAD_|WE_QUEUE_|WE_REQUIRE_VERIFIED$|WE_LAND_UNVERIFIED$|WE_FORGE_|FORGE_)/;
const gateScrubbedEnv = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !GATE_ONLY_ENV.test(k)));
const headSha = () => execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim();

/** Run verify-lane in the temp repo with a custom gate; return { code, json }. Never throws on non-zero exit. */
function runVerify(gate) {
  try {
    const out = execFileSync('node', [VERIFY_LANE, `--gate=${gate}`, '--json'], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    return { code: 0, json: JSON.parse(out.trim().split('\n').pop()) };
  } catch (e) {
    return { code: e.status ?? null, stderr: String(e.stderr), json: (() => { try { return JSON.parse(String(e.stdout).trim().split('\n').pop()); } catch { return null; } })() };
  }
}

describe('verify-lane writer — overlapping-runs race (#2833 finding 1)', () => {
  it('a slow GREEN run at X refuses to stamp green over a RED record for Y (no false-green)', () => {
    // Gate = a mid-run "overlapping run B" that claims the marker with red-Y, then exits 0 (this run's suites pass).
    const redY = JSON.stringify({ sha: OTHER_SHA, status: 'red', startedAt: '2026-08-02T00:00:00.000Z', finishedAt: '2026-08-02T00:01:00.000Z', suites: 'gate', exitCode: 2 });
    const gateScript = join(dir, 'gate.mjs');
    writeFileSync(gateScript, `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(marker())}, ${JSON.stringify(redY + '\n')});\nprocess.exit(0);\n`);

    const { code, json } = runVerify(`node ${gateScript}`);

    // The finish write is REFUSED (compare-and-set failed: on-disk sha Y ≠ this run's sha X).
    expect(code).toBe(3);
    expect(json?.status).toBe('superseded');

    // The marker on disk is STILL the red record for Y — never overwritten with a green.
    const onDisk = JSON.parse(readFileSync(marker(), 'utf8'));
    expect(onDisk.sha).toBe(OTHER_SHA);
    expect(onDisk.status).toBe('red');
  });

  it('with no overlap, a green run writes a green marker keyed to THIS head (the writer still works)', () => {
    const { code, json } = runVerify('true');
    expect(code).toBe(0);
    expect(json.status).toBe('green');
    expect(existsSync(marker())).toBe(true);
    const onDisk = JSON.parse(readFileSync(marker(), 'utf8'));
    expect(onDisk.sha).toBe(headSha()); // stamped the sha it actually verified
    expect(onDisk.status).toBe('green');
  });

  it('the START write never destroys a terminal GREEN for a FOREIGN sha: it archives it and runs (#2833 finding 4, #3751)', () => {
    // Before this run begins, the marker holds a terminal GREEN for a DIFFERENT sha Y. Finding 4 forbids destroying
    // that result; #3751 keeps it in `.lane-verify.previous` instead of refusing, so this head's verify still runs.
    const greenY = JSON.stringify({ sha: OTHER_SHA, status: 'green', startedAt: '2026-08-02T00:00:00.000Z', finishedAt: '2026-08-02T00:01:00.000Z', suites: 'gate', exitCode: 0 });
    writeFileSync(marker(), greenY + '\n');

    const { code, json } = runVerify('true');

    expect(code).toBe(0);
    expect(json?.status).toBe('green');
    expect(JSON.parse(readFileSync(marker(), 'utf8')).sha).toBe(headSha());
    const kept = JSON.parse(readFileSync(join(dir, '.git', '.lane-verify.previous'), 'utf8'));
    expect(kept.sha).toBe(OTHER_SHA);
    expect(kept.status).toBe('green');
  });
});

describe('verify-lane — hard per-phase timeout (verify-admission, 2026-10-20)', () => {
  it.each(['commonjs', 'module'])('can stop local heartbeat watchdogs during module startup from a %s entry without crashing Node', (inputType) => {
    // Run outside Vitest's process: terminating a worker while its heartbeat import evaluates
    // a top-level await used to abort the entire Node process, not merely reject the worker.
    // Resolve filesystem paths first so Vite cannot turn child imports into HTTP asset URLs.
    const scriptsDir = dirname(dirname(fileURLToPath(import.meta.url)));
    const script = `
(async () => {
const { startTreeWatchdog } = await import(${JSON.stringify(pathToFileURL(join(scriptsDir, 'lib/tree-watchdog.mjs')).href)});
for (let round = 0; round < 24; round++) {
  const watchdog = startTreeWatchdog({
    pid: process.pid, timeoutMs: 60000,
    warn: message => { throw new Error(message); },
    heartbeat: {
      module: ${JSON.stringify(pathToFileURL(join(scriptsDir, 'readiness/heavy-admission.mjs')).href)},
      exportName: 'heartbeatOwnedSlot',
      args: { lockRoot: ${JSON.stringify(join(dir, 'watchdog-pool'))}, cap: 1, owner: 'startup-probe' },
      everyMs: 300000,
    },
  });
  await new Promise(resolve => setTimeout(resolve, 50 + (round % 8) * 25));
  watchdog.stop();
}
console.log('watchdogs stopped');
})().catch(error => { console.error(error); process.exitCode = 1; });
`;
    const result = spawnSync(process.execPath, ['--input-type=' + inputType, '-e', script], {
      encoding: 'utf8', timeout: 20000, maxBuffer: 1024 * 1024,
    });
    expect(result.error, result.stderr).toBeUndefined();
    expect(result.signal, result.stderr).toBeNull();
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toBe('watchdogs stopped\n');
  }, 25000);

  it('non-leader timeout does not sweep unrelated group orphans', () => {
    // Isolate the shared group from Vitest/the agent shell. The supervisor leads it; verify-lane and an
    // unrelated, reparented sleeper share it. Removing the caller's leader guard kills this survivor.
    const supervisor = join(dir, 'shared-group.mjs');
    writeFileSync(supervisor, `import { execFileSync, spawn, spawnSync } from 'node:child_process';
const snapshot = (pid) => execFileSync('ps', ['-o', 'pid=,ppid=,pgid=,stat=', '-p', String(pid)], { encoding: 'utf8' }).trim().split(/\\s+/);
const sleeper = spawnSync(process.execPath, ['-e', "const c = require('node:child_process').spawn('sleep', ['120'], { stdio: 'ignore' }); console.log(c.pid); c.unref();"], { encoding: 'utf8', timeout: 10_000 });
const orphan = Number(sleeper.stdout.trim());
if (sleeper.status !== 0 || !Number.isInteger(orphan) || orphan <= 1) throw new Error('could not start unrelated sleeper');
let verify;
try {
  // Its parent exited, so the reaper adopted it: init, or on Linux the nearest subreaper (Forge's runner supervisor).
  let before;
  const deadline = Date.now() + 10_000;
  do {
    before = snapshot(orphan);
    if (Number(before[1]) !== sleeper.pid) break;
    await new Promise((r) => setTimeout(r, 20));
  } while (Date.now() < deadline);
  const reaper = snapshot(Number(before[1]));
  verify = spawn(process.execPath, [${JSON.stringify(VERIFY_LANE)}, '--gate=sleep 120', '--json'], {
    cwd: ${JSON.stringify(dir)}, detached: false, stdio: ['ignore', 'pipe', 'pipe'],
  });
  const closed = new Promise((resolve, reject) => { verify.once('error', reject); verify.once('close', (code, signal) => resolve({ code, signal })); });
  let stdout = '', stderr = '';
  verify.stdout.on('data', (chunk) => { stdout += chunk; });
  verify.stderr.on('data', (chunk) => { stderr += chunk; });
  const verifier = snapshot(verify.pid);
  const result = await closed;
  let after = null;
  try { process.kill(orphan, 0); after = snapshot(orphan); } catch {}
  console.log(JSON.stringify({ leader: process.pid, spawner: sleeper.pid, before, reaper, verifier, after, ...result, stdout, stderr }));
} finally {
  try { process.kill(orphan, 'SIGKILL'); } catch {}
  if (verify && verify.exitCode === null) { try { verify.kill('SIGKILL'); } catch {} }
}
`);
    const r = spawnSync(process.execPath, [supervisor], {
      cwd: dir, detached: true, encoding: 'utf8', timeout: 60_000,
      env: { ...gateScrubbedEnv(), CONVEYOR_RUNNER_LOCK_ROOT: lockRoot, LANE_POOL_ROOT: join(dir, '.git', 'pool'),
        WE_VERIFY_PHASE_TIMEOUT_MS: '2000' },
    });
    expect(r.error).toBeUndefined();
    expect(r.status, r.stderr).toBe(0);
    const result = JSON.parse(r.stdout.trim());
    // Reparented out of the group, to init or (Linux) a subreaper outside it. Where init reaps (macOS) this is exactly
    // what the leader's ppid-1 orphan sweep targets, so the test proves the leader guard. Under a subreaper (Forge) that
    // sweep never targets it; there the test proves only that no other sweep (env marker, output pipes) kills it.
    expect(Number(result.before[1])).not.toBe(result.spawner);
    expect(Number(result.reaper[0])).toBe(Number(result.before[1]));
    expect(Number(result.reaper[2])).not.toBe(result.leader);
    expect(Number(result.before[2])).toBe(result.leader);
    expect(Number(result.verifier[2])).toBe(result.leader);
    expect(Number(result.verifier[0])).not.toBe(result.leader);
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain('phase exceeded phaseTimeoutMs=2000 (env)');
    expect(JSON.parse(readFileSync(marker(), 'utf8')).infrastructure).toMatchObject({ reason: 'verify-timeout' });
    expect(result.after, 'unrelated orphan must survive the non-leader timeout').not.toBeNull();
    expect(result.after[3]).not.toMatch(/^Z/); // A killed but unreaped zombie is not a survivor.
    expect(result.after.slice(0, 3)).toEqual(result.before.slice(0, 3));
  }, 70_000);

  it('kills a hung gate phase and its whole process tree at phaseTimeoutMs, recording a timeout (never green)', () => {
    // The gate forks a grandchild that would outlive a plain kill of the shell, then hangs (the 8h42m vitest case).
    const pidFile = join(dir, 'grandchild.pid');
    const gateScript = join(dir, 'hang.mjs');
    writeFileSync(gateScript, `import { spawn } from 'node:child_process';\nimport { writeFileSync } from 'node:fs';\nconst g = spawn('sleep', ['120'], { stdio: 'ignore' });\nwriteFileSync(${JSON.stringify(pidFile)}, String(g.pid));\n${keepAliveScript()}\n`);
    const started = Date.now();
    const r = spawnSync('node', [VERIFY_LANE, `--gate=node ${gateScript}`, '--json'], { cwd: dir, encoding: 'utf8', timeout: 60_000,
      env: { ...gateScrubbedEnv(), CONVEYOR_RUNNER_LOCK_ROOT: lockRoot, WE_VERIFY_PHASE_TIMEOUT_MS: '2000' } });
    expect(Date.now() - started).toBeLessThan(45_000);
    expect(r.stderr).toContain('phase timeout 2000ms (phaseTimeoutMs, env)');
    expect(r.stderr).toMatch(/phase exceeded phaseTimeoutMs=2000 \(env\)/);
    const json = JSON.parse(r.stdout.trim().split('\n').pop());
    expect(json.status).not.toBe('green');
    const onDisk = JSON.parse(readFileSync(marker(), 'utf8'));
    expect(onDisk.status).not.toBe('green');
    expect(onDisk.infrastructure).toMatchObject({ reason: 'verify-timeout', ceilingMs: 2000, signal: 'SIGKILL' });
    expect(onDisk.infrastructure.detail).toContain('verify-lane killed the process tree');
    const grandchild = Number(readFileSync(pidFile, 'utf8'));
    expectDead(grandchild);
  }, 70_000);

  it('records the last output lines of a timed-out phase so the next timeout names the running test file', () => {
    const gateScript = join(dir, 'hang-tail.mjs');
    writeFileSync(gateScript, "console.log('RUN scripts/__tests__/the-slow-one.test.mjs'); console.log('token=' + 'Ab3' + 'xY9zQ7wK2mN');\n" + keepAliveScript() + '\n');
    const r = spawnSync('node', [VERIFY_LANE, `--gate=node ${gateScript}`, '--json'], { cwd: dir, encoding: 'utf8', timeout: 60_000,
      env: { ...gateScrubbedEnv(), CONVEYOR_RUNNER_LOCK_ROOT: lockRoot, WE_VERIFY_PHASE_TIMEOUT_MS: '2000' } });
    const onDisk = JSON.parse(readFileSync(marker(), 'utf8'));
    expect(onDisk.infrastructure).toMatchObject({ reason: 'verify-timeout' });
    const tail = onDisk.infrastructure.outputTail;
    expect(Array.isArray(tail) && tail.length <= 200).toBe(true);
    expect(tail.join('\n')).toContain('the-slow-one.test.mjs');
    expect(tail.join('\n')).not.toContain('xY9zQ7wK2mN');
    expect(r.status).not.toBe(0);
  }, 70_000);

  it('also kills a descendant reparented out of the tree that still holds the output pipe (audit finding 1)', () => {
    // The gate double-forks a sleeper (its parent exits at once, so it is reparented to init but keeps stdout open),
    // then hangs. Before: tree discovery missed it and 'close' never fired, so the run outlived its ceiling.
    const pidFile = join(dir, 'orphan.pid');
    const gateScript = join(dir, 'orphan.sh');
    writeFileSync(gateScript, `( sleep 120 & echo $! > ${JSON.stringify(pidFile)} ) ; sleep 120\n`);
    const started = Date.now();
    const r = spawnSync('node', [VERIFY_LANE, `--gate=sh ${gateScript}`, '--json'], { cwd: dir, encoding: 'utf8', timeout: 60_000, detached: true,
      env: { ...gateScrubbedEnv(), CONVEYOR_RUNNER_LOCK_ROOT: lockRoot, WE_VERIFY_PHASE_TIMEOUT_MS: '2000' } });
    expect(Date.now() - started).toBeLessThan(45_000);
    expect(JSON.parse(readFileSync(marker(), 'utf8')).infrastructure).toMatchObject({ reason: 'verify-timeout' });
    const orphan = Number(readFileSync(pidFile, 'utf8'));
    expectDead(orphan);
    expect(r.status).not.toBe(0);
  }, 70_000);

  // PR #5768 red team break 2 — a detached descendant (its own session/group, reparented to init) is in neither the tree
  // nor verify-lane's group. Before: it survived the timeout and admission was released while it ran. It is found by
  // the gate output pipe it inherited, or by the per-phase env marker every gate descendant inherits.
  it.each([
    ['node, inheriting the output pipes', 'node', 'inherit'],
    ['sleep, inheriting the output pipes', 'sleep', 'inherit'],
    ['node, with its stdio ignored (env marker only)', 'node', 'ignore'],
  ])('kills a detached, reparented descendant in its own session: %s', (_label, kind, stdio) => {
    const pidFile = join(dir, 'detached.pid');
    const gateScript = join(dir, 'detach.mjs');
    const [cmd, args] = kind === 'node' ? [process.execPath, ['-e', keepAliveScript()]] : ['sleep', ['120']];
    const mid = `const c = require('node:child_process').spawn(${JSON.stringify(cmd)}, ${JSON.stringify(args)}, { detached: true, stdio: ${JSON.stringify(stdio)} });`
      + ` require('node:fs').writeFileSync(${JSON.stringify(pidFile)}, String(c.pid)); c.unref();`;
    writeFileSync(gateScript, `import { spawn } from 'node:child_process';
const mid = spawn(process.execPath, ['-e', ${JSON.stringify(mid)}], { stdio: 'inherit' });
await new Promise((r) => mid.once('exit', r));
${keepAliveScript()}
`);
    let detached = null;
    try {
      const started = Date.now();
      const r = spawnSync('node', [VERIFY_LANE, `--gate=node ${gateScript}`, '--json'], { cwd: dir, encoding: 'utf8', timeout: 60_000,
        env: { ...gateScrubbedEnv(), CONVEYOR_RUNNER_LOCK_ROOT: lockRoot, WE_VERIFY_PHASE_TIMEOUT_MS: '2000' } });
      expect(Date.now() - started).toBeLessThan(45_000);
      detached = Number(readFileSync(pidFile, 'utf8'));
      expect(r.status).not.toBe(0);
      expect(JSON.parse(readFileSync(marker(), 'utf8')).infrastructure).toMatchObject({ reason: 'verify-timeout' });
      expectDead(detached, 'the detached descendant must not survive the timeout');
    } finally {
      if (detached) { try { process.kill(detached, 'SIGKILL'); } catch { /* gone */ } }
    }
  }, 70_000);

  // PR #5768 red team break 1 — verify-lane forwards gate output synchronously, so a reader that stops reading blocks its
  // event loop. Before: neither the ceiling nor the slot heartbeat ran while blocked. The watchdog runs on its own
  // thread: the ceiling still fires, the heartbeat keeps the slot until then, and stops once the phase is killed.
  it('enforces the ceiling and keeps the slot heartbeat while its own stdout is not being read, then stops refreshing', async () => {
    const pidFile = join(dir, 'chatty.pid');
    const gateScript = join(dir, 'chatty.mjs');
    writeFileSync(gateScript, `import { writeFileSync } from 'node:fs';
writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));
const chunk = 'x'.repeat(64 * 1024);
for (let i = 0; i < 64; i++) process.stdout.write(chunk);
${keepAliveScript()}
`);
    const env = { ...gateScrubbedEnv(), CONVEYOR_RUNNER_LOCK_ROOT: lockRoot, LANE_POOL_ROOT: join(dir, '.git', 'pool'),
      WE_VERIFY_PHASE_TIMEOUT_MS: '4000', WE_VERIFY_SLOT_HEARTBEAT_MS: '1000' };
    const slotLockRoot = admissionLockRoot(dir, env);
    const verify = spawn('node', [VERIFY_LANE, `--gate=node ${gateScript}`, '--json'], { cwd: dir, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    verify.stderr.on('data', (c) => { stderr += c; });
    const closed = new Promise((r) => verify.once('close', (code) => r(code)));
    const pause = (ms) => new Promise((r) => setTimeout(r, ms));
    const heartbeatAt = () => [0, 1, 2, 3, 4, 5, 6, 7].map((i) => readLockEntry(slotLockRoot, slotPath(i))).find((e) => e && e.pid === verify.pid)?.heartbeatAt ?? null;
    // The gate is verify-lane's direct child (the shell execs node), so once killed it stays a zombie until the blocked
    // parent reaps it: dead means gone OR state Z.
    const alive = (pid) => {
      try { process.kill(pid, 0); } catch { return false; }
      const stat = spawnSync('ps', ['-o', 'stat=', '-p', String(pid)], { encoding: 'utf8' }).stdout.trim();
      return stat !== '' && !stat.startsWith('Z');
    };
    let gate = null;
    try {
      for (let i = 0; i < 200 && !existsSync(pidFile); i++) await pause(50);
      gate = Number(readFileSync(pidFile, 'utf8'));
      await pause(100);
      const early = heartbeatAt();
      // Poll for the heartbeat to advance while the gate is still alive instead of sampling one fixed instant: on a
      // loaded coverage shard the watchdog thread can start late, and a single sample at 2.9s then reads the
      // acquire-time value (CI red 34c309b3d). The ceiling (4s) still bounds the poll, so a heartbeat that never
      // runs while stdout is unread still fails; and the gate must still be alive when the advance is seen.
      let beforeCeiling = early;
      let aliveBeforeCeiling = alive(gate);
      for (let i = 0; i < 100 && aliveBeforeCeiling; i++) {
        await pause(50);
        const seen = heartbeatAt();
        aliveBeforeCeiling = alive(gate);
        if (seen && seen !== early && aliveBeforeCeiling) { beforeCeiling = seen; break; }
      }
      // Let the ceiling fire (it is 4s from the gate start), then check the gate was killed while stdout is unread.
      for (let i = 0; i < 120 && alive(gate); i++) await pause(100);
      const aliveWhileBlocked = alive(gate);
      const afterKill = heartbeatAt();
      await pause(1_500);
      const later = heartbeatAt();
      verify.stdout.resume();
      const code = await closed;
      expect(aliveBeforeCeiling).toBe(true);
      expect(aliveWhileBlocked, `the gate must be killed at the ceiling even while stdout is unread\n${stderr}`).toBe(false);
      expect(early).toEqual(expect.any(String));
      expect(Date.parse(beforeCeiling), 'the slot heartbeat must keep running while stdout is unread').toBeGreaterThan(Date.parse(early));
      expect(later, 'the heartbeat must stop once the phase is killed').toBe(afterKill);
      expect(code).not.toBe(0);
      expect(stderr).toContain('phase exceeded phaseTimeoutMs=4000 (env)');
      expect(JSON.parse(readFileSync(marker(), 'utf8')).infrastructure).toMatchObject({ reason: 'verify-timeout' });
    } finally {
      verify.stdout.resume();
      if (verify.exitCode === null) { try { verify.kill('SIGKILL'); } catch { /* gone */ } }
      if (gate) { try { process.kill(gate, 'SIGKILL'); } catch { /* gone */ } }
    }
  }, 70_000);
});

describe('verify-lane — slot heartbeat while the gate runs (verify-admission, 2026-10-20)', () => {
  it('refreshes the held admission slot every slotHeartbeatMs, so a long gate keeps its slot', () => {
    // The gate itself samples the slot verify-lane holds for it: once at start, once after ~2.5 heartbeats.
    // Before: no refresh, so heartbeatAt stayed at acquire time and the lease expired under a long gate.
    const samples = join(dir, 'samples.json');
    const gateScript = join(dir, 'sample.mjs');
    const admissionModule = resolve(VERIFY_ROOT, 'scripts/readiness/heavy-admission.mjs');
    const locksModule = resolve(VERIFY_ROOT, 'scripts/readiness/file-locks.mjs');
    writeFileSync(gateScript, `import { writeFileSync } from 'node:fs';
import { admissionLockRoot, slotPath } from ${JSON.stringify(admissionModule)};
import { readLockEntry } from ${JSON.stringify(locksModule)};
const lockRoot = admissionLockRoot(process.cwd());
const held = () => [0, 1, 2, 3].map((i) => readLockEntry(lockRoot, slotPath(i))).find((e) => e && e.pid === process.ppid);
const first = held();
await new Promise((r) => setTimeout(r, 2_600));
const second = held();
writeFileSync(${JSON.stringify(samples)}, JSON.stringify({ first: first?.heartbeatAt ?? null, second: second?.heartbeatAt ?? null }));
`);
    // Replace the gate shell so process.ppid identifies verify-lane on shells that do not exec the last command.
    const r = spawnSync('node', [VERIFY_LANE, `--gate=exec node ${gateScript}`, '--json'], { cwd: dir, encoding: 'utf8', timeout: 60_000,
      env: { ...gateScrubbedEnv(), CONVEYOR_RUNNER_LOCK_ROOT: lockRoot, LANE_POOL_ROOT: join(dir, '.git', 'pool'),
        WE_VERIFY_SLOT_HEARTBEAT_MS: '1000' } });
    expect(r.stderr).toContain('slot heartbeat every 1000ms (slotHeartbeatMs, env)');
    const { first, second } = JSON.parse(readFileSync(samples, 'utf8'));
    expect(first).toEqual(expect.any(String));
    expect(second).toEqual(expect.any(String));
    expect(Date.parse(second)).toBeGreaterThan(Date.parse(first));
  }, 70_000);
});

describe('verify-lane — card-only diff skips the local gate (skipLocalForCardOnly)', () => {
  const git = (...a) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { cwd: dir, encoding: 'utf8' });
  const verify = (extra = []) => spawnSync('node', [VERIFY_LANE, 'verify', '--json', ...extra], { cwd: dir, encoding: 'utf8', env: { ...gateScrubbedEnv(), CONVEYOR_RUNNER_LOCK_ROOT: lockRoot } });
  const commitFile = (rel) => { mkdirSync(join(dir, rel.split('/').slice(0, -1).join('/')), { recursive: true }); writeFileSync(join(dir, rel), 'x\n'); git('add', '-A'); git('commit', '-qm', rel); };
  it('records a green marker for HEAD without running any gate, for a backlog-only diff', () => {
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    commitFile('backlog/zz1-card.md');
    const r = verify();
    const json = JSON.parse(r.stdout.trim().split('\n').pop());
    expect(json).toMatchObject({ status: 'green', reason: 'card-only-skip' });
    const onDisk = JSON.parse(readFileSync(marker(), 'utf8'));
    expect(onDisk).toMatchObject({ status: 'green', sha: headSha(), skipped: 'card-only' });
  });
  // #xgqwuq5 — a clean-tree default-gate green records HEAD in the green ledger, and the next round's selection on a
  // fixer-only commit is the delta since it (`selection mode: since-last-green`), logged on stderr.
  it('a green records the ledger and the next round selects only the delta since it', () => {
    const ledgerDir = mkdtempSync(join(tmpdir(), 'green-ledger-'));
    try {
      const env = { ...gateScrubbedEnv(), CONVEYOR_RUNNER_LOCK_ROOT: lockRoot, WE_VERIFY_GREEN_LEDGER_DIR: ledgerDir, WE_VERIFY_SELECTION: 'since-last-green' };
      git('update-ref', 'refs/remotes/origin/main', 'HEAD');
      // A REAL default-gate green (code diff, so no card-only skip): a stub `vitest` on the checkout's own
      // node_modules/.bin stands in for the test runner, and `.gitignore` keeps the tree clean (the ledger needs that).
      mkdirSync(join(dir, 'node_modules', '.bin'), { recursive: true });
      writeFileSync(join(dir, 'node_modules', '.bin', 'vitest'), '#!/bin/sh\nexit 0\n');
      chmodSync(join(dir, 'node_modules', '.bin', 'vitest'), 0o755);
      writeFileSync(join(dir, '.gitignore'), 'node_modules/\n');
      commitFile('scripts/lib/zz2-green.mjs');
      const green = headSha();
      const first = spawnSync('node', [VERIFY_LANE, 'verify', '--json'], { cwd: dir, encoding: 'utf8', env });
      expect(JSON.parse(first.stdout.trim().split('\n').pop())).toMatchObject({ status: 'green' });
      expect(JSON.parse(readFileSync(join(ledgerDir, `${green}.json`), 'utf8'))).toMatchObject({ sha: green, status: 'green' });
      commitFile('scripts/lib/zz-fix.mjs');
      const second = spawnSync('node', [VERIFY_LANE, 'request', '--json'], { cwd: dir, encoding: 'utf8', env });
      expect(second.stderr).toContain(`selection mode: since-last-green — delta ${green.slice(0, 8)}..HEAD only`);
      // Commands name selected tests now; inspect the diff selection to prove which sources it covers.
      const preview = (selection) => JSON.parse(execFileSync('node', [VERIFY_LANE, '--dry-run'], {
        cwd: dir, encoding: 'utf8', env: { ...env, WE_VERIFY_SELECTION: selection },
      }));
      expect(preview('since-last-green').decision.changedFiles).toEqual(['scripts/lib/zz-fix.mjs']);
      const prMode = spawnSync('node', [VERIFY_LANE, 'request', '--json'], { cwd: dir, encoding: 'utf8', env: { ...env, WE_VERIFY_SELECTION: 'pr' } });
      expect(prMode.stderr).toContain('selection mode: pr');
      expect(preview('pr').decision.changedFiles).toEqual(['.gitignore', 'scripts/lib/zz-fix.mjs', 'scripts/lib/zz2-green.mjs']);
    } finally { rmSync(ledgerDir, { recursive: true, force: true }); }
  });
  // Review round 1 (finding 2): a card-only skip runs NO gate, so it must never become a "last green" in the ledger.
  it('a card-only skip writes the marker but records nothing in the green ledger', () => {
    const ledgerDir = mkdtempSync(join(tmpdir(), 'green-ledger-'));
    try {
      const env = { ...gateScrubbedEnv(), CONVEYOR_RUNNER_LOCK_ROOT: lockRoot, WE_VERIFY_GREEN_LEDGER_DIR: ledgerDir, WE_VERIFY_SELECTION: 'since-last-green' };
      git('update-ref', 'refs/remotes/origin/main', 'HEAD');
      commitFile('backlog/zz3-card.md');
      const first = spawnSync('node', [VERIFY_LANE, 'verify', '--json'], { cwd: dir, encoding: 'utf8', env });
      expect(JSON.parse(first.stdout.trim().split('\n').pop())).toMatchObject({ status: 'green', reason: 'card-only-skip' });
      expect(JSON.parse(readFileSync(marker(), 'utf8'))).toMatchObject({ skipped: 'card-only' });
      expect(existsSync(join(ledgerDir, `${headSha()}.json`))).toBe(false);
    } finally { rmSync(ledgerDir, { recursive: true, force: true }); }
  });
  // The fix / ci-heal reproduce-and-confirm gate (`gateFor` → `verify-lane run`): a card-only PR is CI-red exactly
  // when CI's full check:standards fails on a card, so a no-op green here would hide the red from the agent that is
  // meant to reproduce it. Only the marker-producing modes may skip.
  it('`run` mode is NOT skipped on a card-only diff: the real gate command is resolved and no skip marker is written', () => {
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    commitFile('backlog/zz1-card.md');
    const r = spawnSync('node', [VERIFY_LANE, 'run', '--json'], { cwd: dir, encoding: 'utf8', timeout: 60_000, env: { ...gateScrubbedEnv(), CONVEYOR_RUNNER_LOCK_ROOT: lockRoot } });
    const out = `${r.stdout}\n${r.stderr}`;
    expect(out).not.toContain('card-only-skip');
    expect(out).not.toContain('local gate skipped');
    expect(out).toContain('check:standards');
    expect(existsSync(marker())).toBe(false);
  });
  it('a diff that also touches code is NOT skipped (no card-only marker)', () => {
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    commitFile('backlog/zz1-card.md');
    commitFile('scripts/other.mjs');
    const r = verify();
    expect(r.stdout).not.toContain('card-only-skip');
    expect(existsSync(marker()) ? JSON.parse(readFileSync(marker(), 'utf8')).skipped : undefined).toBeUndefined();
  });
});

describe('verify-lane — a terminal record for an EARLIER commit of this lane is archived, not a blocker (#3751, #3383)', () => {
  it('a second verify after a new commit starts, runs, and keeps the old record in .lane-verify.previous', () => {
    const first = runVerify('true');
    expect(first.json.status).toBe('green');
    const firstSha = headSha();
    execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '--allow-empty', '-qm', 'next'], { cwd: dir });
    const second = runVerify('true');
    expect(second.code).toBe(0);
    expect(second.json.status).toBe('green');
    expect(JSON.parse(readFileSync(marker(), 'utf8')).sha).toBe(headSha());
    const prev = JSON.parse(readFileSync(join(dir, '.git', '.lane-verify.previous'), 'utf8'));
    expect(prev).toMatchObject({ sha: firstSha, status: 'green' });
  });
});

/**
 * #4296 — THE LIVE BUG, REPRODUCED END TO END: a mid-work merge of `origin/main` that conflicts only on a file
 * OUTSIDE the lane's own touch-set used to invalidate a green marker and force a full re-run, purely because the
 * merge commit's sha differs from the sha the marker was recorded for. The fix keys the marker's validity to what
 * LANE-RELEVANT files changed since it was recorded, not the exact commit — reusing the same changed-file
 * computation `resolveDefaultGate` derives for gate selection. Real `git`, real merge, the real `check` CLI —
 * no fakes — because the whole point is that this survives an ACTUAL merge commit, not a synthetic marker edit.
 */
describe('verify-lane check — #4296 a no-op merge of origin/main (touching only an out-of-lane file) keeps a green marker valid', () => {
  function runBareCheck() {
    const r = spawnSync('node', [VERIFY_LANE, 'check', '--json'], { cwd: dir, encoding: 'utf8' });
    return { code: r.status, json: (() => { try { return JSON.parse(String(r.stdout).trim().split('\n').pop()); } catch { return null; } })() };
  }
  const commit = (msg) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', msg], { cwd: dir });
  const writeAndAdd = (relPath, contents) => {
    mkdirSync(join(dir, relPath.split('/').slice(0, -1).join('/') || '.'), { recursive: true });
    writeFileSync(join(dir, relPath), contents);
    execFileSync('git', ['add', relPath], { cwd: dir });
  };
  // Never hardcode 'main' — beforeEach's `git init` uses whatever this host's git resolves as its default
  // branch name, and this suite must not depend on that.
  const laneBranch = () => execFileSync('git', ['symbolic-ref', '--short', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim();

  it('a merge that touches only a file the lane never edited keeps the green marker for the PRE-merge sha valid', () => {
    const main = laneBranch();
    // Base tree: the two files this scenario needs, committed before either side diverges.
    writeAndAdd('scripts/verify-lane.mjs', 'base\n');
    writeAndAdd('scripts/operations/ci-heal-pr-dispatch.mjs', 'base\n');
    commit('base');
    execFileSync('git', ['branch', 'origin/main'], { cwd: dir }); // stand-in for the remote-tracking ref

    // The LANE's own edit: touches only scripts/verify-lane.mjs.
    writeAndAdd('scripts/verify-lane.mjs', 'lane edit\n');
    commit('lane edit');
    const laneSha = headSha();

    // Record a GREEN marker for the lane's edit, via the REAL CLI.
    const verified = runVerify('true');
    expect(verified.json.status).toBe('green');
    expect(verified.json.sha).toBe(laneSha);

    // Meanwhile, `origin/main` moved on — a change to a file the lane itself never touches.
    execFileSync('git', ['checkout', '-q', 'origin/main'], { cwd: dir });
    writeAndAdd('scripts/operations/ci-heal-pr-dispatch.mjs', 'upstream edit\n');
    commit('upstream edit');
    execFileSync('git', ['checkout', '-q', main], { cwd: dir });

    // The mid-work merge (a real merge commit — auto-clean, the two sides touch different files).
    execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'merge', '--no-edit', '-q', 'origin/main'], { cwd: dir });
    const mergeSha = headSha();
    expect(mergeSha).not.toBe(laneSha); // the marker is now for an EARLIER commit than HEAD

    // THE FIX: `check` (no re-run) still reports green for the NEW head — the merge touched nothing lane-relevant.
    const { code, json } = runBareCheck();
    expect(code).toBe(0);
    expect(json).toMatchObject({ sha: mergeSha, status: 'green', ok: true, reason: 'verified' });
    expect(json.detail).toMatch(/carried forward/);
    expect(json.detail).toMatch(new RegExp(laneSha.slice(0, 8)));

    // The marker on disk is UNCHANGED (still recorded for the pre-merge sha) — this is a read-time carry-forward,
    // never a rewrite, and no suite ran a second time.
    expect(JSON.parse(readFileSync(marker(), 'utf8')).sha).toBe(laneSha);
  });

  it('COUNTER-CASE: a merge that DOES touch a file the lane relies on still forces a re-verify', () => {
    const main = laneBranch();
    writeAndAdd('scripts/verify-lane.mjs', 'base\n');
    commit('base');
    execFileSync('git', ['branch', 'origin/main'], { cwd: dir });

    writeAndAdd('scripts/verify-lane.mjs', 'lane edit\n');
    commit('lane edit');
    const laneSha = headSha();
    expect(runVerify('true').json.status).toBe('green');

    // This time `origin/main` changes the SAME file the lane's own diff already covers.
    execFileSync('git', ['checkout', '-q', 'origin/main'], { cwd: dir });
    writeAndAdd('scripts/verify-lane.mjs', 'base\nupstream addition\n');
    commit('upstream addition to the lane\'s own file');
    execFileSync('git', ['checkout', '-q', main], { cwd: dir });

    // A real conflict (both sides touched the same line region is not required — just the same file) — resolve
    // by taking the lane's own content plus the upstream addition, i.e. a genuine 3-way merge outcome.
    const merge = spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'merge', '--no-edit', '-q', 'origin/main'], { cwd: dir, encoding: 'utf8' });
    if (merge.status !== 0) {
      // Conflict — resolve trivially and complete the merge (still a merge commit whose diff vs the marker's
      // sha touches scripts/verify-lane.mjs, which is exactly what this counter-case needs to prove).
      writeFileSync(join(dir, 'scripts/verify-lane.mjs'), 'lane edit\nupstream addition\n');
      execFileSync('git', ['add', 'scripts/verify-lane.mjs'], { cwd: dir });
      execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '--no-edit', '-q'], { cwd: dir });
    }
    const mergeSha = headSha();
    expect(mergeSha).not.toBe(laneSha);

    const { code, json } = runBareCheck();
    expect(code).toBe(2); // NOT ok — this is not a blanket bypass
    expect(json).toMatchObject({ sha: mergeSha, status: 'absent', reason: 'unverified', ok: false });
  });

  it('#4296 round-1 RED-TEAM FIX, reproduced with real git: a lane REVERT of its own already-verified edit still forces a re-verify', () => {
    // The blocker the red-team found in the FIRST cut of this fix: filtering `changedSinceRecord` against only
    // `diff(base, headSha)` (the CURRENT lane touch-set) missed the case where the lane's OWN later commit
    // reverts one of its own already-verified edits back to `base`'s content while another lane edit remains —
    // the reverted file drops out of `diff(base, headSha)` (it is identical to base again) even though it
    // genuinely changed between the marker's recorded sha and headSha, and that revert itself was never run
    // through the suite. The fix folds in `diff(base, recordSha)` too, so a file relevant at EITHER end stays
    // relevant.
    const main = laneBranch();
    writeAndAdd('scripts/verify-lane.mjs', 'base\n');
    writeAndAdd('scripts/operations/ci-heal-pr-dispatch.mjs', 'base\n');
    commit('base');
    execFileSync('git', ['branch', 'origin/main'], { cwd: dir });

    // The lane edits TWO files.
    writeAndAdd('scripts/verify-lane.mjs', 'lane edit A\n');
    writeAndAdd('scripts/operations/ci-heal-pr-dispatch.mjs', 'lane edit B\n');
    commit('lane edit A+B');
    const laneSha = headSha();
    expect(runVerify('true').json.status).toBe('green');

    // A LATER lane commit reverts A back to base's content, keeping B's edit. No merge involved at all — this
    // is the lane's own work, and origin/main never moves in this scenario.
    writeAndAdd('scripts/verify-lane.mjs', 'base\n');
    commit('revert A back to base');
    const revertSha = headSha();
    expect(revertSha).not.toBe(laneSha);
    void main;

    const { code, json } = runBareCheck();
    expect(code).toBe(2); // the revert of A must still force a re-verify — it was never itself tested
    expect(json).toMatchObject({ sha: revertSha, status: 'absent', reason: 'unverified', ok: false });
  });
});

describe('verify-lane request (#3105) — stamp the marker, run nothing, return immediately', () => {
  function runRequest(gate) {
    try {
      const out = execFileSync('node', [VERIFY_LANE, 'request', `--gate=${gate}`, '--json'], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
      return { code: 0, json: JSON.parse(out.trim().split('\n').pop()) };
    } catch (e) {
      return { code: e.status ?? null, json: (() => { try { return JSON.parse(String(e.stdout).trim().split('\n').pop()); } catch { return null; } })() };
    }
  }

  it('stamps a running marker for HEAD and exits 0 without running the gate', () => {
    // A gate that would fail loudly if ever executed — proves `request` never runs it.
    const { code, json } = runRequest('exit 7');
    expect(code).toBe(0);
    expect(json.status).toBe('requested');
    expect(json.sha).toBe(headSha());

    const onDisk = JSON.parse(readFileSync(marker(), 'utf8'));
    expect(onDisk.status).toBe('running');
    expect(onDisk.sha).toBe(headSha());
    expect(onDisk.finishedAt).toBeNull();
  });

  it('`check` reads a requested marker exactly like an ordinary in-flight running one — no new vocabulary', () => {
    runRequest('true');
    let out;
    try {
      out = execFileSync('node', [VERIFY_LANE, 'check', '--json'], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) {
      out = String(e.stdout);
    }
    const { status, ok, reason } = JSON.parse(out.trim());
    expect(status).toBe('running');
    expect(ok).toBe(false);
    expect(reason).toBe('verify-unfinished');
  });

  it('a plain `verify` run picks up the requested marker and carries it to a terminal green result', () => {
    runRequest('true');
    const after = runVerify('true');
    expect(after.code).toBe(0);
    expect(after.json.status).toBe('green');
  });

  it('archives a foreign TERMINAL marker rather than clobbering it — the same start-write rule `verify` applies', () => {
    writeFileSync(marker(), JSON.stringify({ sha: OTHER_SHA, status: 'green', startedAt: 'x', finishedAt: 'y', suites: 'gate', exitCode: 0 }) + '\n');
    const { code, json } = runRequest('true');
    expect(code).toBe(0);
    expect(json.status).toBe('requested');
    // The foreign terminal record survives, in the archive.
    const kept = JSON.parse(readFileSync(join(dir, '.git', '.lane-verify.previous'), 'utf8'));
    expect(kept.sha).toBe(OTHER_SHA);
    expect(kept.status).toBe('green');
  });
});

describe('verify-lane check --wait= (#4358) — a bounded internal wait, one CLI call per settle', () => {
  /** Run `check --wait=…` (plus any extra args) in the temp repo; returns {code, json, stderr}. Uses `spawnSync`
   *  (not `execFileSync`) specifically so stderr is captured on the SUCCESS path too (a clamp warning prints on
   *  stderr even when the call itself exits 0) — `execFileSync` only surfaces stderr via the thrown error on a
   *  non-zero exit, which would silently drop it here. */
  function runCheckWait(waitArg, extraArgs = []) {
    const r = spawnSync('node', [VERIFY_LANE, 'check', ...(waitArg != null ? [`--wait=${waitArg}`] : []), '--json', ...extraArgs], { cwd: dir, encoding: 'utf8' });
    return {
      code: r.status,
      json: (() => { try { return JSON.parse(String(r.stdout).trim().split('\n').pop()); } catch { return null; } })(),
      stderr: String(r.stderr || ''),
    };
  }

  it('an already-GREEN marker settles on the very first poll — no waiting out the ceiling', () => {
    runVerify('true'); // records a green marker for HEAD
    const { code, json } = runCheckWait(60_000);
    expect(code).toBe(0);
    expect(json).toMatchObject({ status: 'green', ok: true, settled: true });
    expect(json.sha).toBe(headSha());
    expect(json.waited.polls).toBe(1);
  });

  it('a marker that never settles times out at the ceiling — a bounded "still pending", not a hang', () => {
    runRequestOnly(); // stamps `running` and returns — nothing ever finishes it
    const { code, json } = runCheckWait(200); // short real ceiling keeps this test fast
    expect(code).toBe(2);
    expect(json).toMatchObject({ status: 'timeout', reason: 'wait-timeout', ok: false, settled: false });
    expect(json.lastStatus).toBe('running');
    expect(json.waited.ms).toBeGreaterThanOrEqual(200);
  });

  it('warns on stderr when --wait exceeds 170000ms (agent Bash calls over ~180s are backgrounded) but still waits', () => {
    runVerify('true');
    const long = runCheckWait(200_000);
    expect(long.code).toBe(0);
    expect(long.stderr).toMatch(/170000/);
    expect(long.stderr).toMatch(/--wait=150000/);
    const ok = runCheckWait(150_000);
    expect(ok.code).toBe(0);
    expect(ok.stderr).not.toMatch(/170000/);
  });

  it('warns above 170000ms without shortening the actual CLI wait budget', () => {
    runRequestOnly(); // keep the marker running, so the deadline must be consumed
    const preload = `
      let now = Date.now();
      Date.now = () => now;
      const timer = globalThis.setTimeout;
      globalThis.setTimeout = (callback, ms, ...args) => {
        now += ms;
        return timer(callback, 0, ...args);
      };`;
    const child = spawnSync(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(preload)}`,
      VERIFY_LANE, 'check', '--wait=200000', '--json'], {
      cwd: dir, encoding: 'utf8', timeout: 10000, maxBuffer: 1024 * 1024,
    });
    expect(child.error).toBeUndefined();
    expect(child.status, child.stderr).toBe(2);
    expect(child.stderr).toContain('exceeds 170000 ms');
    expect(child.stderr).toContain('--wait=150000');
    expect(child.stderr).not.toContain('clamped');
    const result = JSON.parse(child.stdout);
    expect(result).toMatchObject({ status: 'timeout', lastStatus: 'running', settled: false,
      waited: { ms: 200000 } });
  });

  it('rejects a non-positive/non-numeric --wait as a usage error (exit 3), never a silent 0ms wait', () => {
    for (const bad of ['0', '-5', 'nope']) {
      const { code, json } = runCheckWait(bad);
      expect(code, bad).toBe(3);
      expect(json?.reason, bad).toBe('bad-wait');
    }
  });

  it('rejects a BARE --wait (no =<ms>) as a usage error too — never the silent ~1ms wait Number(true) would give', () => {
    // #4358 — the arg parser turns a bare `--wait` into the boolean `true`, and `Number(true) === 1` would
    // otherwise sail past the finite/positive check and run a real (near-instant) wait instead of flagging the
    // likely typo.
    const r = spawnSync('node', [VERIFY_LANE, 'check', '--wait', '--json'], { cwd: dir, encoding: 'utf8' });
    expect(r.status).toBe(3);
    const json = JSON.parse(String(r.stdout).trim().split('\n').pop());
    expect(json.reason).toBe('bad-wait');
  });

  it('clamps an outsized --wait to the safe ceiling (warns on stderr) rather than blocking for the full ask', () => {
    runVerify('true'); // already green — settles on poll 1, so this proves the CLAMP fires, not a long wait
    const { code, json, stderr } = runCheckWait(10_000_000);
    expect(code).toBe(0);
    expect(json.status).toBe('green');
    expect(stderr).toMatch(/clamped/);
  });

  it('the CLI passes the CLAMPED ceiling to waitForVerifySettle, not the raw --wait= it was given', () => {
    // #4358 — the stderr-warning test above proves a warning PRINTS, not that the value actually handed to the
    // wait core is the clamped one. `resolveWaitCeilingMs` is unit-tested in isolation (lane-verify.test.mjs);
    // this pins the WIRING at the one call site that matters, by source inspection — a live 90s-vs-10,000,000ms
    // timing race would prove the same thing far more slowly.
    const src = readFileSync(VERIFY_LANE, 'utf8');
    const waitCallBlock = src.slice(src.indexOf('await waitForVerifySettle({'), src.indexOf('await waitForVerifySettle({') + 300);
    expect(waitCallBlock).toMatch(/\bceilingMs\b/);
    expect(waitCallBlock).not.toMatch(/\brequestedMs\b/);
    // and ceilingMs itself is assigned from the clamp helper, not a bare `Math.min` re-derived at the call site.
    expect(src).toMatch(/const ceilingMs = resolveWaitCeilingMs\(requestedMs\);/);
  });

  it('the DEFAULT posture (no --require-verified flag at all, exactly the brief\'s own example) already requires verification', () => {
    // #4358 — #3321 flipped the bare default to requireVerified:true, so the brief's plain `check --wait=…`
    // example (no flag) needs no `--require-verified` to get a fast, honest `absent` for a forgotten `request` —
    // it is NOT the permissive `untracked`/ok:true path, which needs an EXPLICIT opt-out this example never gives.
    const { code, json } = runCheckWait(500); // no --require-verified, no WE_REQUIRE_VERIFIED env — the bare default
    expect(code).toBe(2);
    expect(json).toMatchObject({ status: 'absent', reason: 'unverified', ok: false, settled: false });
  });

  it('bare `check` (no --wait) is completely unchanged — one fast, non-blocking read', () => {
    runRequestOnly();
    const { code, json } = runCheckWait(null);
    expect(code).toBe(2);
    expect(json.status).toBe('running');
    expect(json.waited).toBeUndefined(); // the non-wait path never adds wait bookkeeping
  });

  /**
   * #4412 — a polling tool must be integration-tested while its target changes AFTER the loop starts. Runs the real
   * CLI with real timers and real marker reads. The writer is synchronized to the wait's first 2000ms sleep (a
   * child-only preload wraps setTimeout, delegates to the real one, and reports over IPC) — never a guessed delay,
   * so a too-early marker update cannot turn this into a first-poll pass (asserted via `polls > 1` too).
   */
  it.each([
    ['green', 0, 0],
    ['red', 1, 2],
  ])('a running marker that turns %s AFTER the CLI wait began settles it (real timers, real marker reads)', async (terminal, gateExit, cliExit) => {
    runRequestOnly();
    const sha = headSha();
    const preloadDir = mkdtempSync(join(tmpdir(), 'verify-wait-preload-'));
    const preload = join(preloadDir, 'first-sleep.cjs');
    writeFileSync(preload, [
      'const real = global.setTimeout; let sent = false;',
      'global.setTimeout = function (fn, ms, ...a) {',
      "  if (!sent && ms === 2000 && process.send) { sent = true; process.send({ firstSleep: true }); }",
      '  return real.call(this, fn, ms, ...a);',
      '};',
    ].join('\n'));
    // The child must see the strict defaults: no opt-out and no break-glass.
    const env = { ...gateScrubbedEnv() };
    delete env.WE_REQUIRE_VERIFIED;
    delete env.WE_LAND_UNVERIFIED;
    const child = spawn('node', ['--require', preload, VERIFY_LANE, 'check', '--wait=60000', '--json'], {
      cwd: dir, env, stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    // 'close', not 'exit': it fires only after the piped stdout/stderr are fully drained, so the JSON verdict is never truncated.
    const exited = new Promise((res) => child.once('close', (code) => res(code)));
    const timeout = (ms, what) => new Promise((_, rej) => setTimeout(() => rej(new Error(`${what} timed out after ${ms}ms; stdout=${stdout} stderr=${stderr}`)), ms).unref());
    try {
      await Promise.race([
        new Promise((res) => child.once('message', (m) => { if (m?.firstSleep) res(); })),
        exited.then((code) => { throw new Error(`CLI exited (${code}) before its first sleep; stdout=${stdout} stderr=${stderr}`); }),
        timeout(20_000, 'first-sleep handshake'),
      ]);
      const running = JSON.parse(readFileSync(marker(), 'utf8'));
      expect(running.status).toBe('running');
      const tmp = `${marker()}.writer.tmp`;
      writeFileSync(tmp, JSON.stringify(verifyFinishBody(running, { finishedAt: new Date().toISOString(), exitCode: gateExit })) + '\n');
      renameSync(tmp, marker()); // atomic — never a torn read that parses as a spurious corrupt verdict
      const code = await Promise.race([exited, timeout(30_000, 'CLI completion')]);
      const json = JSON.parse(stdout.trim().split('\n').pop());
      expect(code).toBe(cliExit);
      expect(json).toMatchObject({ status: terminal, settled: true, ok: terminal === 'green', sha });
      expect(json.waited.polls).toBeGreaterThan(1);
    } finally {
      if (child.exitCode === null) child.kill('SIGKILL');
      await exited; // reap before fixture cleanup
      rmSync(preloadDir, { recursive: true, force: true });
    }
  }, 60_000);

  /** `request` with a gate that would never actually run (a plain no-op if it did) — a plain in-flight
   *  `running` marker for HEAD that nothing here ever finishes. */
  function runRequestOnly() {
    execFileSync('node', [VERIFY_LANE, 'request', '--gate=true', '--json'], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  }
});

/**
 * #4473 — THE LIVE BUG, REPRODUCED END TO END: `request`/bare `verify` used to overwrite an already-accurate
 * terminal marker with a fresh `running` one on EVERY call, even when nothing the gate looks at had changed
 * since that marker was recorded — the exact "same lane+sha verified repeatedly" waste this item's transcript
 * evidence measured (a worker re-`request`s after each uncommitted edit while HEAD never moves). The fix adds a
 * working-tree content hash (`computeWorkingTreeHash`) alongside `sha` AND the gate command (`suites`) as the
 * cache-hit key, and restricts the cache hit to a GREEN record only (never red — see the dedicated describe
 * block below): real `git`, the real CLI — this describe block needs a real `origin/main` ref (the outer
 * suite's bare temp repo has none) so the hash's own merge-base lookup can resolve.
 */
describe('verify-lane request/verify — a cache hit on an UNCHANGED working tree skips re-verifying (#4473)', () => {
  beforeEach(() => {
    execFileSync('git', ['branch', 'origin/main'], { cwd: dir });
  });

  function runRequest(gate) {
    try {
      const out = execFileSync('node', [VERIFY_LANE, 'request', `--gate=${gate}`, '--json'], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
      return { code: 0, json: JSON.parse(out.trim().split('\n').pop()) };
    } catch (e) {
      return { code: e.status ?? null, json: (() => { try { return JSON.parse(String(e.stdout).trim().split('\n').pop()); } catch { return null; } })() };
    }
  }

  it('`request` on an unchanged tree, SAME gate, after an existing GREEN marker leaves the marker untouched and reports it cached', () => {
    const first = runVerify('true');
    expect(first.json.status).toBe('green');
    const beforeOnDisk = readFileSync(marker(), 'utf8');

    // Same gate command ('true') as the one that produced the green — this is the genuine cache-hit case.
    const { code, json } = runRequest('true');
    expect(code).toBe(0);
    expect(json.status).toBe('cached');
    expect(json.sha).toBe(headSha());

    expect(readFileSync(marker(), 'utf8')).toBe(beforeOnDisk); // byte-identical — never rewritten to `running`
  });

  it('with a nested repository held, a change inside it is run again and no tree hash is recorded', () => {
    const held = join(dir, 'held');
    mkdirSync(held, { recursive: true });
    const inner = (args) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { cwd: held, stdio: 'ignore' });
    inner(['init', '-q']);
    writeFileSync(join(held, 'inner.txt'), 'one\n');
    inner(['add', 'inner.txt']);
    inner(['commit', '-qm', 'inner']);
    execFileSync('git', ['add', 'held'], { cwd: dir, stdio: 'ignore' });
    execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'holds one'], { cwd: dir, stdio: 'ignore' });

    expect(runVerify('true').json.status).toBe('green');
    expect(JSON.parse(readFileSync(marker(), 'utf8')).treeHash ?? null).toBeNull();
    writeFileSync(join(held, 'inner.txt'), 'changed\n');
    expect(runRequest('true').json.status).toBe('requested');
  });

  it('a legacy green without the executed command requires a fresh run', () => {
    expect(runVerify('true').json.status).toBe('green');
    const legacy = JSON.parse(readFileSync(marker(), 'utf8'));
    delete legacy.executedGate;
    writeFileSync(marker(), JSON.stringify(legacy));
    expect(runRequest('true').json.status).toBe('requested');
    expect(JSON.parse(readFileSync(marker(), 'utf8')).status).toBe('running');
  });

  // #4473 review findings 2/3 — the cache key must include the GATE COMMAND, not just sha+treeHash. A green
  // recorded under a weaker/narrower `--gate=` (e.g. `true`) must never satisfy a LATER request for a different
  // gate on the same unchanged tree: that would silently skip the real verification the caller actually asked
  // for (a false green for the stronger gate).
  it('`request` on an unchanged tree but a DIFFERENT gate than the recorded green does NOT serve that green from cache — forces a fresh run', () => {
    expect(runVerify('true').json.status).toBe('green'); // green recorded under the weak gate `true`

    const { code, json } = runRequest('exit 7'); // a different, stronger gate on the SAME unchanged tree
    expect(code).toBe(0);
    expect(json.status).toBe('requested'); // NOT `cached` — the differing gate command misses the cache key
    const onDisk = JSON.parse(readFileSync(marker(), 'utf8'));
    expect(onDisk.status).toBe('running'); // re-stamped for a real re-run, exactly as before this fix existed
    expect(onDisk.suites).toBe('exit 7');
  });

  // converge round 1 (v3), claim-accuracy — the `preStart.sha === headSha` clause is asserted in the design
  // prose ("`headSha` alone is NOT safe... only fires when sha, treeHash and gate all match") but no prior test
  // isolated it: every other test in this block keeps HEAD fixed, so deleting that clause would still pass them
  // all. A new empty commit changes `headSha` while leaving the WORKING TREE'S CONTENT identical (`git commit
  // --allow-empty` writes no file), so `treeHash` recomputes to the exact same value — isolating the sha check
  // specifically.
  it('`request` on an IDENTICAL working tree but a DIFFERENT headSha (an empty commit) does NOT serve the old green from cache', () => {
    expect(runVerify('true').json.status).toBe('green');
    const firstSha = headSha();

    execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '--allow-empty', '-qm', 'no tree change'], { cwd: dir });
    expect(headSha()).not.toBe(firstSha); // sha moved...
    // ...but the tracked+untracked tree content is byte-identical, so treeHash alone would (wrongly) match.

    const { code, json } = runRequest('true'); // same gate, same tree content, DIFFERENT sha
    expect(code).toBe(0);
    expect(json.status).toBe('requested'); // NOT `cached` — sha mismatch alone forces a fresh run
    expect(json.sha).toBe(headSha());
    const onDisk = JSON.parse(readFileSync(marker(), 'utf8'));
    expect(onDisk.status).toBe('running');
    expect(onDisk.sha).toBe(headSha());
  });

  it('`request` on a tree that changed (an uncommitted edit) since that green STILL overwrites to `running` (safety preserved)', () => {
    expect(runVerify('true').json.status).toBe('green');

    writeFileSync(join(dir, 'scratch.txt'), 'an uncommitted edit\n'); // HEAD unchanged, tree changed

    const { code, json } = runRequest('true');
    expect(code).toBe(0);
    expect(json.status).toBe('requested');
    const onDisk = JSON.parse(readFileSync(marker(), 'utf8'));
    expect(onDisk.status).toBe('running');
    expect(onDisk.sha).toBe(headSha());
  });

  it('bare `verify` on an unchanged tree, same gate, exits green from the cached record WITHOUT invoking the gate at all', () => {
    // The spy script + its ran-marker live OUTSIDE `dir` (a sibling temp dir) — writing them INSIDE the repo
    // would itself be a new untracked file, changing the working-tree hash and masking the very fast path this
    // test means to prove (that trap is exactly what the first cut of this test fell into).
    const spyDir = mkdtempSync(join(tmpdir(), 'verify-lane-spy-'));
    try {
      const ranMarker = join(spyDir, 'gate-ran.txt');
      const gateScript = join(spyDir, 'spy.mjs');
      writeFileSync(gateScript, `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(ranMarker)}, 'ran');\nprocess.exit(0);\n`);
      const gateCmd = `node ${gateScript}`;

      const first = runVerify(gateCmd); // records green, and legitimately runs the gate once
      expect(first.json.status).toBe('green');
      expect(existsSync(ranMarker)).toBe(true);
      rmSync(ranMarker); // reset the spy so the second call below proves the gate did NOT run again

      const second = runVerify(gateCmd); // identical gate command to the one that produced the green
      expect(second.code).toBe(0);
      expect(second.json.status).toBe('green');
      expect(second.json.reason).toBe('cached');
      expect(existsSync(ranMarker)).toBe(false); // the gate command never executed the SECOND time
    } finally {
      rmSync(spyDir, { recursive: true, force: true });
    }
  });

  it('bare `verify` on a changed tree still runs the gate for real', () => {
    expect(runVerify('true').json.status).toBe('green');
    writeFileSync(join(dir, 'scratch.txt'), 'an uncommitted edit\n');

    const spyDir = mkdtempSync(join(tmpdir(), 'verify-lane-spy-'));
    try {
      const ranMarker = join(spyDir, 'gate-ran-2.txt');
      const gateScript = join(spyDir, 'spy2.mjs');
      writeFileSync(gateScript, `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(ranMarker)}, 'ran');\nprocess.exit(0);\n`);

      const second = runVerify(`node ${gateScript}`);
      expect(second.code).toBe(0);
      expect(second.json.status).toBe('green');
      expect(existsSync(ranMarker)).toBe(true); // the gate DID execute
    } finally {
      rmSync(spyDir, { recursive: true, force: true });
    }
  });
});

/**
 * #4473 review finding 1 — a RED record must NEVER be served from cache. Reds are frequently non-code (host
 * contention, a flaky test — this very item's own card logged three such reds live), and before this fix a bare
 * re-`request`/`verify` on an unchanged tree always re-ran the gate, which is exactly how a worker clears a
 * flaky red: touch nothing, ask again. If a red were cache-hit, that red would become STICKY — stuck at exit 2
 * until a file is touched or `reset` is run — strictly worse than the redundant-rerun problem this item set out
 * to fix. These tests prove the fast path never engages for a red marker, on the SAME gate and an UNCHANGED
 * tree — the exact conditions that would otherwise be a cache hit for green.
 */
describe('verify-lane request/verify — a RED marker is NEVER cache-hit, even on an unchanged tree with the same gate (#4473 finding 1)', () => {
  beforeEach(() => {
    execFileSync('git', ['branch', 'origin/main'], { cwd: dir });
  });

  function runRequest(gate) {
    try {
      const out = execFileSync('node', [VERIFY_LANE, 'request', `--gate=${gate}`, '--json'], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
      return { code: 0, json: JSON.parse(out.trim().split('\n').pop()) };
    } catch (e) {
      return { code: e.status ?? null, json: (() => { try { return JSON.parse(String(e.stdout).trim().split('\n').pop()); } catch { return null; } })() };
    }
  }

  it('`request` after a RED marker on an unchanged tree re-stamps `running` instead of returning the red from cache', () => {
    const first = runVerify('exit 2');
    expect(first.json.status).toBe('red');
    expect(first.code).toBe(2);

    // Unchanged tree, SAME gate command — this is exactly the shape that IS a cache hit for green.
    const { code, json } = runRequest('exit 2');
    expect(code).toBe(0);
    expect(json.status).toBe('requested'); // never `cached` for a red
    const onDisk = JSON.parse(readFileSync(marker(), 'utf8'));
    expect(onDisk.status).toBe('running'); // re-stamped, so verify-dispatch.mjs actually re-dispatches
  });

  it('bare `verify` after a RED marker on an unchanged tree actually RE-EXECUTES the gate (a flaky red can clear on retry)', () => {
    expect(runVerify('exit 2').json.status).toBe('red');

    // Same gate command this time exits 0 — simulating the flake clearing on an untouched retry. If the red were
    // wrongly cache-hit, this would report `red` again from the stale record without ever running the command.
    const spyDir = mkdtempSync(join(tmpdir(), 'verify-lane-spy-'));
    try {
      const ranMarker = join(spyDir, 'gate-ran-red.txt');
      const gateScript = join(spyDir, 'spy-red.mjs');
      writeFileSync(gateScript, `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(ranMarker)}, 'ran');\nprocess.exit(0);\n`);

      const second = runVerify(`node ${gateScript}`);
      expect(existsSync(ranMarker)).toBe(true); // the gate WAS actually invoked — never served from cache
      expect(second.json.status).toBe('green'); // and its real (fresh) result is what gets reported
    } finally {
      rmSync(spyDir, { recursive: true, force: true });
    }
  });
});

/**
 * #4473 review round 2 (PR #2982) — the cache KEY must describe the tree the gate actually ran on, and must see
 * every property of an untracked file the gate can observe:
 *  - an OVERLAPPING `request` (a worker edits + re-requests while the daemon's `verify` is mid-gate) rewrites the
 *    shared marker with a NEWER tree's hash; the finish write must never inherit that hash onto its green, or the
 *    worker's next `request` is served a cached green for a tree that was never verified;
 *  - an untracked executable that loses its execute bit (same content, same `hash-object`) must invalidate the key;
 *  - an untracked path `git` would C-quote (non-ASCII) must still hash, not fail closed and disable the cache.
 */
describe('verify-lane — the cache key is bound to the tree THIS run verified (#4473 review round 2)', () => {
  beforeEach(() => {
    execFileSync('git', ['branch', 'origin/main'], { cwd: dir });
  });

  function runRequest(gate) {
    try {
      const out = execFileSync('node', [VERIFY_LANE, 'request', `--gate=${gate}`, '--json'], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
      return { code: 0, json: JSON.parse(out.trim().split('\n').pop()) };
    } catch (e) {
      return { code: e.status ?? null, json: (() => { try { return JSON.parse(String(e.stdout).trim().split('\n').pop()); } catch { return null; } })() };
    }
  }

  it('an overlapping `request` on an edited tree mid-gate never lets the finish write record green for that newer tree', () => {
    const spyDir = mkdtempSync(join(tmpdir(), 'verify-lane-spy-'));
    try {
      // The gate itself plays the worker: mid-run it edits the tree (a new untracked file) and re-`request`s with
      // the SAME gate command — which re-stamps the shared marker `running` with the NEWER tree's hash.
      const gateScript = join(spyDir, 'overlap.mjs');
      const gateCmd = `node ${gateScript}`;
      writeFileSync(gateScript, [
        "import { writeFileSync } from 'node:fs';",
        "import { execFileSync } from 'node:child_process';",
        `writeFileSync(${JSON.stringify(join(dir, 'edited-mid-gate.txt'))}, 'never verified\\n');`,
        `execFileSync('node', [${JSON.stringify(VERIFY_LANE)}, 'request', ${JSON.stringify(`--gate=${gateCmd}`)}, '--json'], { cwd: ${JSON.stringify(dir)}, stdio: 'ignore' });`,
        'process.exit(0);',
        '',
      ].join('\n'));

      expect(runVerify(gateCmd).json.status).toBe('green');

      // The worker's next `request` on the (unchanged since) edited tree must NOT be answered from cache.
      const { code, json } = runRequest(gateCmd);
      expect(code).toBe(0);
      expect(json.status).toBe('requested');
      expect(JSON.parse(readFileSync(marker(), 'utf8')).status).toBe('running');
    } finally {
      rmSync(spyDir, { recursive: true, force: true });
    }
  });

  it('overlapping requests with different gates cannot relabel a completed green (PR #2982 round-2 review)', () => {
    const spyDir = mkdtempSync(join(tmpdir(), 'verify-lane-spy-'));
    try {
      // The STRONGER gate fails for real; the weaker one passes, and mid-run re-`request`s the stronger gate on the
      // SAME unchanged tree — re-stamping the shared marker `running` with suites = the stronger command.
      const strongScript = join(spyDir, 'strong.mjs');
      writeFileSync(strongScript, 'process.exit(1);\n');
      const strongCmd = `node ${strongScript}`;
      const weakScript = join(spyDir, 'weak.mjs');
      const weakCmd = `node ${weakScript}`;
      writeFileSync(weakScript, [
        "import { execFileSync } from 'node:child_process';",
        `execFileSync('node', [${JSON.stringify(VERIFY_LANE)}, 'request', ${JSON.stringify(`--gate=${strongCmd}`)}, '--json'], { cwd: ${JSON.stringify(dir)}, stdio: 'ignore' });`,
        'process.exit(0);',
        '',
      ].join('\n'));

      expect(runVerify(weakCmd).json.status).toBe('green');
      // The finished marker names the gate that actually ran, never the overlapping request's.
      expect(JSON.parse(readFileSync(marker(), 'utf8')).suites).toBe(weakCmd);

      const { code, json } = runRequest(strongCmd);
      expect(code).toBe(0);
      expect(json.status).toBe('requested');
    } finally {
      rmSync(spyDir, { recursive: true, force: true });
    }
  });

  it('a tree edited while the gate runs records no tree hash, so reverting to the start-of-run tree afterwards is not served from cache', () => {
    const spyDir = mkdtempSync(join(tmpdir(), 'verify-lane-spy-'));
    try {
      // The gate itself plays the worker editing mid-run (the same effect as an edit during the admission wait:
      // the tree the gate saw is not the tree hashed at start). It does NOT re-request.
      const edited = join(dir, 'edited-mid-gate.txt');
      const gateScript = join(spyDir, 'edit.mjs');
      const gateCmd = `node ${gateScript}`;
      writeFileSync(gateScript, `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(edited)}, 'x\\n');\nprocess.exit(0);\n`);

      expect(runVerify(gateCmd).json.status).toBe('green');
      expect(JSON.parse(readFileSync(marker(), 'utf8')).treeHash).toBeNull();

      rmSync(edited); // back to the start-of-run tree
      const { code, json } = runRequest(gateCmd);
      expect(code).toBe(0);
      expect(json.status).toBe('requested');
    } finally {
      rmSync(spyDir, { recursive: true, force: true });
    }
  });

  it('an untracked executable that loses its execute bit (same content) invalidates the cached green — the gate re-runs and fails', () => {
    const tool = join(dir, 'tool.sh');
    writeFileSync(tool, '#!/bin/sh\nexit 0\n');
    chmodSync(tool, 0o755);
    expect(runVerify('./tool.sh').json.status).toBe('green');

    chmodSync(tool, 0o644); // content (and `git hash-object`) unchanged — only the mode moved

    const second = runVerify('./tool.sh');
    expect(second.json.reason).not.toBe('cached');
    expect(second.json.status).toBe('red'); // the gate really ran, and a non-executable tool.sh really fails
  });

  it('an untracked file with a non-ASCII name (C-quoted by `git ls-files`) still hashes, so an unchanged tree IS a cache hit', () => {
    writeFileSync(join(dir, 'café.txt'), 'accented\n');
    expect(runVerify('true').json.status).toBe('green');

    const { code, json } = runRequest('true');
    expect(code).toBe(0);
    expect(json.status).toBe('cached');
  });
});

/**
 * #4473 review finding 5 — the fail-closed guarantee (`currentTreeHash != null`, so an unresolvable hash never
 * matches) needs a BEHAVIORAL proof, not only the source-text regex that used to be the only guard. This describe
 * block deliberately does NOT create an `origin/main` ref (unlike the two describe blocks above) — the outer
 * `beforeEach` only leaves a bare one-commit repo — so `computeWorkingTreeHash`'s own merge-base lookup has
 * nothing to resolve and returns `null`, and the cache-hit guard must never treat that as a match.
 */
describe('verify-lane verify — with no computable origin/main ref, the tree hash is unknown and the cache is fail-closed (#4473 finding 5)', () => {
  it('a repeat `verify` with the SAME gate command on an otherwise-unchanged tree still re-runs the gate for real', () => {
    // converge round 2 (claim-accuracy) — the first cut of this test used a DIFFERENT gate command for the
    // second call, so `preStart.suites === GATE` alone already forced the re-run: the test passed even with
    // `currentTreeHash != null` deleted, proving nothing about the null-hash guard specifically. Both calls now
    // use the SAME spy script, isolating exactly the one thing this test claims to defend.
    const spyDir = mkdtempSync(join(tmpdir(), 'verify-lane-spy-'));
    try {
      const ranMarker = join(spyDir, 'gate-ran-noref.txt');
      const gateScript = join(spyDir, 'spy-noref.mjs');
      writeFileSync(gateScript, `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(ranMarker)}, 'ran');\nprocess.exit(0);\n`);
      const gateCmd = `node ${gateScript}`;

      const first = runVerify(gateCmd);
      expect(first.json.status).toBe('green');
      expect(existsSync(ranMarker)).toBe(true);
      rmSync(ranMarker); // reset the spy so the second call proves a REAL re-execution, not a leftover file

      const second = runVerify(gateCmd); // identical gate command — only the missing origin/main ref differs
      expect(second.code).toBe(0);
      expect(second.json.status).toBe('green');
      expect(second.json.reason).not.toBe('cached'); // a null tree hash must never satisfy the cache-hit guard
      expect(existsSync(ranMarker)).toBe(true); // the gate DID execute AGAIN — no false cache hit from a null hash
    } finally {
      rmSync(spyDir, { recursive: true, force: true });
    }
  });
});

describe('verify-lane reset (x4jcqm4) — clearing a stale marker without a lease to protect', () => {
  const leaseFile = () => join(dir, '.git', '.lane-lease');
  function runReset(env = {}) {
    try {
      const out = execFileSync('node', [VERIFY_LANE, 'reset', '--json'], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...gateScrubbedEnv(), ...env } });
      return { code: 0, json: JSON.parse(out.trim().split('\n').pop()) };
    } catch (e) {
      return { code: e.status ?? null, json: (() => { try { return JSON.parse(String(e.stdout).trim().split('\n').pop()); } catch { return null; } })() };
    }
  }

  it('clears a terminal marker for a foreign sha when the lane holds no lease', () => {
    writeFileSync(marker(), JSON.stringify({ sha: OTHER_SHA, status: 'red', startedAt: 'x', finishedAt: 'y', suites: 'gate', exitCode: 1 }) + '\n');

    const { code, json } = runReset();

    expect(code).toBe(0);
    expect(json.status).toBe('reset');
    expect(existsSync(marker())).toBe(false);
    // and a fresh verify now starts cleanly instead of refusing as superseded
    const after = runVerify('true');
    expect(after.code).toBe(0);
    expect(after.json.status).toBe('green');
  });

  it('is a no-op, not an error, when there is no marker to clear', () => {
    const { code, json } = runReset();
    expect(code).toBe(0);
    expect(json.status).toBe('noop');
  });

  it('refuses when the lane holds a LIVE lease, leaving the marker intact', () => {
    writeFileSync(marker(), JSON.stringify({ sha: OTHER_SHA, status: 'red', startedAt: 'x', finishedAt: 'y', suites: 'gate', exitCode: 1 }) + '\n');
    writeFileSync(leaseFile(), JSON.stringify({ session: 'someone', acquiredAt: new Date().toISOString(), ttlMinutes: 240 }) + '\n');

    const { code, json } = runReset();

    expect(code).toBe(3);
    expect(json?.status).toBe('refused');
    expect(existsSync(marker())).toBe(true);
  });

  it('refuses when the lane holds a LIVE FOREIGN lease (ownerSession set, does not match caller)', () => {
    writeFileSync(marker(), JSON.stringify({ sha: OTHER_SHA, status: 'red', startedAt: 'x', finishedAt: 'y', suites: 'gate', exitCode: 1 }) + '\n');
    writeFileSync(leaseFile(), JSON.stringify({ session: 'someone', ownerSession: 'sess-OTHER', acquiredAt: new Date().toISOString(), ttlMinutes: 240 }) + '\n');

    const { code, json } = runReset({ CLAUDE_CODE_SESSION_ID: 'sess-ME' });

    expect(code).toBe(3);
    expect(json?.status).toBe('refused');
    expect(existsSync(marker())).toBe(true);
  });

  it('clears the marker when the lane holds a LIVE lease CONFIRMED as the caller\'s own (#3378)', () => {
    writeFileSync(marker(), JSON.stringify({ sha: OTHER_SHA, status: 'red', startedAt: 'x', finishedAt: 'y', suites: 'gate', exitCode: 1 }) + '\n');
    writeFileSync(leaseFile(), JSON.stringify({ session: 'me', ownerSession: 'sess-ME', acquiredAt: new Date().toISOString(), ttlMinutes: 240 }) + '\n');

    const { code, json } = runReset({ CLAUDE_CODE_SESSION_ID: 'sess-ME' });

    expect(code).toBe(0);
    expect(json.status).toBe('reset');
    expect(existsSync(marker())).toBe(false);
    // the lease itself is untouched — reset only clears the verify marker, never the lease
    expect(existsSync(leaseFile())).toBe(true);
  });

  it('clears the marker when the lane holds only a STALE (expired) lease', () => {
    writeFileSync(marker(), JSON.stringify({ sha: OTHER_SHA, status: 'red', startedAt: 'x', finishedAt: 'y', suites: 'gate', exitCode: 1 }) + '\n');
    writeFileSync(leaseFile(), JSON.stringify({ session: 'someone', acquiredAt: '2000-01-01T00:00:00.000Z', ttlMinutes: 240 }) + '\n');

    const { code, json } = runReset();

    expect(code).toBe(0);
    expect(json.status).toBe('reset');
    expect(existsSync(marker())).toBe(false);
  });

  // #3378 review rounds 2-4 — a bare ownerSession match is not proof of "mine" in two documented topologies:
  // a dispatcher/worker split (`workerSession`), and sibling lanes that share one `ownerSession` by
  // construction (`workflowLane` / conveyor dispatch). Both must still refuse.
  it('refuses when ownerSession matches the caller but a DIFFERENT session has ADOPTED the lane (dispatcher vs. worker)', () => {
    writeFileSync(marker(), JSON.stringify({ sha: OTHER_SHA, status: 'red', startedAt: 'x', finishedAt: 'y', suites: 'gate', exitCode: 1 }) + '\n');
    writeFileSync(leaseFile(), JSON.stringify({ session: 'dispatcher', ownerSession: 'sess-DISPATCHER', workerSession: 'sess-WORKER', acquiredAt: new Date().toISOString(), ttlMinutes: 240 }) + '\n');

    // The DISPATCHER's own session id matches ownerSession, but a different session has declared occupancy.
    const { code, json } = runReset({ CLAUDE_CODE_SESSION_ID: 'sess-DISPATCHER' });

    expect(code).toBe(3);
    expect(json?.status).toBe('refused');
    expect(existsSync(marker())).toBe(true);
  });

  it('clears the marker for the ADOPTING WORKER even though ownerSession belongs to the dispatcher', () => {
    writeFileSync(marker(), JSON.stringify({ sha: OTHER_SHA, status: 'red', startedAt: 'x', finishedAt: 'y', suites: 'gate', exitCode: 1 }) + '\n');
    writeFileSync(leaseFile(), JSON.stringify({ session: 'dispatcher', ownerSession: 'sess-DISPATCHER', workerSession: 'sess-WORKER', acquiredAt: new Date().toISOString(), ttlMinutes: 240 }) + '\n');

    const { code, json } = runReset({ CLAUDE_CODE_SESSION_ID: 'sess-WORKER' });

    expect(code).toBe(0);
    expect(json.status).toBe('reset');
    expect(existsSync(marker())).toBe(false);
  });

  it('refuses when ownerSession matches the caller but a SIBLING lane (elsewhere in the pool) shares that ownerSession (CONTESTED)', () => {
    const poolRoot = mkdtempSync(join(tmpdir(), 'verify-lane-pool-'));
    try {
      const siblingLeaseFile = join(poolRoot, 'some-pool', 'lane-9', '.git', LEASE_FILENAME);
      mkdirSync(join(poolRoot, 'some-pool', 'lane-9', '.git'), { recursive: true });
      writeFileSync(siblingLeaseFile, JSON.stringify({ session: 'sibling', ownerSession: 'sess-SHARED', workflowLane: true, acquiredAt: new Date().toISOString(), ttlMinutes: 240 }) + '\n');

      writeFileSync(marker(), JSON.stringify({ sha: OTHER_SHA, status: 'red', startedAt: 'x', finishedAt: 'y', suites: 'gate', exitCode: 1 }) + '\n');
      writeFileSync(leaseFile(), JSON.stringify({ session: 'me', ownerSession: 'sess-SHARED', workflowLane: true, acquiredAt: new Date().toISOString(), ttlMinutes: 240 }) + '\n');

      const { code, json } = runReset({ CLAUDE_CODE_SESSION_ID: 'sess-SHARED', LANE_POOL_ROOT: poolRoot });

      expect(code).toBe(3);
      expect(json?.status).toBe('refused');
      expect(existsSync(marker())).toBe(true);
    } finally {
      rmSync(poolRoot, { recursive: true, force: true });
    }
  });

  it('clears the marker when ownerSession matches and NO sibling lane shares it (uncontested, the ordinary case is unchanged)', () => {
    const poolRoot = mkdtempSync(join(tmpdir(), 'verify-lane-pool-'));
    try {
      writeFileSync(marker(), JSON.stringify({ sha: OTHER_SHA, status: 'red', startedAt: 'x', finishedAt: 'y', suites: 'gate', exitCode: 1 }) + '\n');
      writeFileSync(leaseFile(), JSON.stringify({ session: 'me', ownerSession: 'sess-SOLO', acquiredAt: new Date().toISOString(), ttlMinutes: 240 }) + '\n');

      const { code, json } = runReset({ CLAUDE_CODE_SESSION_ID: 'sess-SOLO', LANE_POOL_ROOT: poolRoot });

      expect(code).toBe(0);
      expect(json.status).toBe('reset');
      expect(existsSync(marker())).toBe(false);
    } finally {
      rmSync(poolRoot, { recursive: true, force: true });
    }
  });
});

describe('red diagnostics transport', () => {
  const gate = `printf ' FAIL  example.test.ts > outer > broken\n'; exit 1`;
  function invoke(args) {
    const result = spawnSync('node', [VERIFY_LANE, ...args, '--json'], { cwd: dir, encoding: 'utf8' });
    return { code: result.status, json: JSON.parse(result.stdout.trim().split('\n').at(-1)), stdout: result.stdout, stderr: result.stderr };
  }
  it.each([['marker', []], ['run', ['run']]])('exit 75 without FAIL output is unsettled through the real collector: %s', (_label, mode) => {
    for (const gate of ['exit 75', "printf 'verify-shards: UNSETTLED\\n'; exit 75"]) {
      const result = invoke([...mode, `--gate=${gate}`]);
      expect(result.code).toBe(3);
      expect(result.stderr).not.toContain('confirming on Forge');
      expect(result.stderr).not.toContain('confirming locally');
      expect(JSON.stringify(result.json.ranOn ?? {})).not.toContain('remoteRedConfirmed');
      expect(result.json).toMatchObject({ status: 'infrastructure-failure', exitCode: 75,
        infrastructure: { reason: 'verify-unsettled' } });
      if (!mode.length) {
        expect(JSON.parse(readFileSync(marker(), 'utf8'))).toMatchObject({ status: 'infrastructure-failure',
          infrastructure: { reason: 'verify-unsettled' } });
        expect(invoke(['check']).json).toMatchObject({ status: 'infrastructure-failure', reason: 'verify-unsettled' });
      }
    }
  });
  it.each([['marker', []], ['run', ['run']]])('exit 75 with recorded failures stays red with details: %s', (_label, mode) => {
    const result = invoke([...mode, `--gate=printf ' FAIL  example.test.ts > outer > broken\\n'; exit 75`]);
    expect(result.code).toBe(2);
    expect(result.stderr).not.toContain('confirming on Forge');
    expect(result.stderr).not.toContain('confirming locally');
    expect(JSON.stringify(result.json.ranOn ?? {})).not.toContain('remoteRedConfirmed');
    expect(result.json).toMatchObject({ status: 'red', exitCode: 75,
      failureDetails: { tests: [{ file: 'example.test.ts', name: 'outer > broken' }] } });
    expect(result.json.infrastructure).toBeUndefined();
    if (!mode.length) {
      const record = JSON.parse(readFileSync(marker(), 'utf8'));
      expect(record).toMatchObject({ status: 'red', exitCode: 75, failureDetails: result.json.failureDetails });
      expect(record.infrastructure).toBeUndefined();
    }
  });
  it('streams the evidence and round trips marker, check and wait; green clears', () => {
    const ran = invoke([`--gate=${gate}`]);
    expect(ran.code).toBe(2);
    expect(ran.stdout).toContain(' FAIL  example.test.ts');
    const disk = JSON.parse(readFileSync(marker(), 'utf8'));
    expect(ran.json.failureDetails).toEqual(disk.failureDetails);
    expect(disk.failureDetails.tests).toEqual([{ file: 'example.test.ts', name: 'outer > broken' }]);
    for (const args of [['check'], ['check', '--wait=100']]) {
      expect(invoke(args).json.failureDetails).toEqual(disk.failureDetails);
    }
    expect(invoke([`--gate=printf ' FAIL  example.test.ts > fake\\n'`]).json.failureDetails).toBeUndefined();
    expect(JSON.parse(readFileSync(marker(), 'utf8')).failureDetails).toBeUndefined();
  });
  it('marker-free run returns its own diagnostics without writing a marker', () => {
    const result = invoke(['run', `--gate=${gate}`]);
    expect(result.code).toBe(2);
    expect(result.json.failureDetails.tests[0].name).toBe('outer > broken');
    expect(existsSync(marker())).toBe(false);
  });
});

it('--run-id is stamped into the running marker the gate sees (dispatcher run identity)', () => {
  const seen = join(dir, 'seen-marker.json');
  const out = execFileSync('node', [VERIFY_LANE, `--gate=cp ${marker()} ${seen}`, '--run-id=run-abc', '--json'], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  expect(JSON.parse(out.trim().split('\n').pop()).status).toBe('green');
  expect(JSON.parse(readFileSync(seen, 'utf8'))).toMatchObject({ status: 'running', runId: 'run-abc' });
});

describe('fix-3311: killed gates are infrastructure failures', () => {
  it.each(['exit 137', 'kill -KILL $$'])('records %s without fabricating a test failure or an OOM cause', (gate) => {
    const { code, json } = runVerify(gate);
    expect(code).toBe(3);
    expect(json).toMatchObject({ status: 'infrastructure-failure', reason: 'verify-signal' });
    expect(json.detail).toContain('SIGKILL');
    expect(json.detail).toContain('sender/cause unknown');
    const record = JSON.parse(readFileSync(marker(), 'utf8'));
    expect(record.status).toBe('infrastructure-failure');
    expect(record.infrastructure.signal).toBe('SIGKILL');
  });
});

describe('request with an explicit --gate when the default selection is blocked', () => {
  const blockDefault = () => {
    execFileSync('git', ['branch', 'origin/main'], { cwd: dir });
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ scripts: { 'test:unit': 'echo must-not-run' } }));
  };
  const request = (gate) => spawnSync('node', [VERIFY_LANE, 'request', `--gate=${gate}`, '--json'], { cwd: dir, encoding: 'utf8' });

  it.each(['true', 'exit 0', 'npx vitest related src/a.test.ts --run || true', 'npx vitest related --run',
    'npx vitest related ghost.ts --run --passWithNoTests'])(
    'refuses weak gate %j and records no marker', (gate) => {
      blockDefault();
      const r = request(gate);
      expect(r.status).toBe(3);
      expect(JSON.parse(r.stdout)).toMatchObject({ status: 'gate-refused', reason: 'explicit-gate-not-affected-test' });
      expect(existsSync(marker())).toBe(false);
    });

  it('accepts an affected-test gate and stamps the request', () => {
    blockDefault();
    const r = request('npx vitest run src/a.test.ts');
    expect(r.status).toBe(0);
    expect(JSON.parse(r.stdout)).toMatchObject({ status: 'requested' });
    expect(JSON.parse(readFileSync(marker(), 'utf8'))).toMatchObject({ status: 'running', suites: 'npx vitest run src/a.test.ts' });
  });

  it('refuses an affected-test gate rewritten to include --passWithNoTests and records no marker', () => {
    blockDefault();
    const r = request('npx vitest related src/a.test.ts --run');
    expect(r.stderr).toContain('explicit related gate capped');
    expect(r.status).toBe(3);
    expect(JSON.parse(r.stdout)).toMatchObject({ status: 'gate-refused', reason: 'explicit-gate-not-affected-test',
      detail: expect.stringContaining('--passWithNoTests') });
    expect(existsSync(marker())).toBe(false);
  });

  it('a dispatcher child (--run-id) re-checks at run time: a gate accepted for a docs-only diff does not run once the tree reaches package.json', () => {
    execFileSync('git', ['branch', 'origin/main'], { cwd: dir });
    writeFileSync(join(dir, 'notes.md'), 'docs-only: `true` is accepted at request time\n');
    expect(request('true').status).toBe(0);
    // The agent now edits a dependency file; the dispatcher's child must refuse instead of recording a green.
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ scripts: { 'test:unit': 'echo must-not-run' } }));
    const r = spawnSync('node', [VERIFY_LANE, '--gate=true', '--run-id=run-x', '--json'], { cwd: dir, encoding: 'utf8' });
    expect(r.status).toBe(3);
    expect(JSON.parse(r.stdout)).toMatchObject({ status: 'gate-refused', reason: 'explicit-gate-not-affected-test', redCause: 'refused', redCauseFiles: [] });
    // Terminal red — not left `running`, so the dispatcher does not re-spawn the same refusal every sweep.
    expect(JSON.parse(readFileSync(marker(), 'utf8'))).toMatchObject({ status: 'red', exitCode: 3, redCause: 'refused' });
  });

  it('leaves an explicit gate alone when the default selection is NOT blocked (pre-existing capability)', () => {
    execFileSync('git', ['branch', 'origin/main'], { cwd: dir });
    writeFileSync(join(dir, 'notes.md'), 'a docs-only change selects (not blocks) the default gate\n');
    const r = request('true');
    expect(r.status).toBe(0);
    expect(JSON.parse(r.stdout)).toMatchObject({ status: 'requested' });
  });
});

describe('selection-bound gate hints', () => {
  const testFile = 'src/repos/create.test.ts';
  const prepText = (command = `npx vitest run ${testFile}`) => `# REPOS-CREATE\n\n## Scope\n- plateau-app:package.json\n- plateau-app:${testFile}\n\n## Acceptance\n1. **Tier-1 named failing regression test:** create a repository.\n   File: plateau-app:${testFile}.\n   Command (from plateau-app): \`${command}\`.\n2. Other acceptance.\n`;
  function setup(text = prepText()) {
    execFileSync('git', ['branch', 'origin/main'], { cwd: dir });
    execFileSync('git', ['checkout', '-qb', 'lane/repos-create'], { cwd: dir });
    execFileSync('git', ['remote', 'add', 'origin', 'https://github.com/plateauapp/plateau-app.git'], { cwd: dir });
    mkdirSync(join(dir, 'src/repos'), { recursive: true });
    writeFileSync(join(dir, testFile), '// the proposed Tier-1 test\n');
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ scripts: { test: 'vitest run' } }));
    const designs = join(dir, 'workspace/.operations/handoff/designs');
    mkdirSync(designs, { recursive: true });
    if (text !== null) writeFileSync(join(designs, 'repos-create-prep-2026-11-26.md'), text);
    return designs;
  }
  function refusal(json = true) {
    const r = spawnSync(process.execPath, [VERIFY_LANE, 'request', ...(json ? ['--json'] : [])], {
      cwd: dir, env: { ...process.env, HOME: dir, WE_DIFF_TEST_SELECTION: '0' },
      encoding: 'utf8', timeout: 10000, maxBuffer: 1024 * 1024,
    });
    expect(r.error).toBeUndefined();
    expect(r.status, r.stderr).toBe(3);
    expect(existsSync(marker())).toBe(false);
    return r;
  }
  async function format(raw, json) {
    const spawnHome = vi.fn(() => raw);
    const { declaration, registry, sinks, finish } = resolveOperation('verify', { verifyIO: { spawn: spawnHome } });
    const outcome = await runOperationCli({ declaration, registry, sinks,
      argv: [`--checkout=${dir}`, ...(json ? ['--json'] : [])],
      store: createMemoryRunStore(), newRunId: () => 'verify-hint-replay',
    });
    expect(spawnHome).toHaveBeenCalledTimes(1);
    expect(spawnHome.mock.calls[0][1]).toEqual([VERIFY_LANE, `--repo=${dir}`, '--json']);
    const formatted = finish ? finish({ ...outcome, json }) : outcome;
    expect(formatted.code).toBe(3);
    return formatted.lines.join('\n');
  }
  it('local-selection-bound output says supply --gate and suggests the matching prep tier-1 file', async () => {
    setup();
    const raw = refusal();
    const result = JSON.parse(raw.stdout);
    expect(result.detail).toContain('supply --gate');
    expect(result.hint).toMatchObject({ reason: 'prep-tier-1', testFile, argv: ['npx', 'vitest', 'run', testFile] });
    expect(refusal(false).stderr).toContain(`--gate="npx vitest run ${testFile}"`);
    for (const json of [false, true]) {
      const output = await format(raw, json);
      expect(output).toContain('local-selection-bound');
      expect(output).toContain('WE_DIFF_TEST_SELECTION=0');
      expect(output).toContain('supply --gate');
      expect(output).toContain(testFile);
    }
  });
  it('a suggested prep gate preserves exit 3 and refused status', async () => {
    setup();
    const raw = refusal();
    expect(JSON.parse(raw.stdout)).toMatchObject({ status: 'selection-required', ok: false,
      reason: 'local-selection-bound', redCause: 'refused', exitCode: 3,
      hint: { reason: 'prep-tier-1', testFile } });
    const output = JSON.parse(await format(raw, true));
    expect(output.verdict).toMatchObject({ ok: false, status: 'refused', exitCode: 3,
      reason: 'local-selection-bound', redCause: 'refused', passed: 0, unrun: 1 });
    expect(output.verdict.checks[0].outcome).toBe('unrun');
    expect(await format(raw, false)).not.toContain('verified green');
    expect(existsSync(marker())).toBe(false);
  });
  it.each(['stdout', 'stderr', 'both'])('malicious prep gate text never executes while rendering a hint (%s)', async channel => {
    setup();
    const sideEffect = join(dir, 'executed');
    const bad = [`npx vitest run ${testFile}; touch ${sideEffect}`, `npx vitest run $(touch ${sideEffect})`,
      `npx vitest run \`touch ${sideEffect}\``, `npx vitest run ${testFile}\u001b[2J`,
      `npx vitest run ${testFile}\u202e`, `npx vitest run ${testFile}\nnode -e 'process.exit(0)'`];
    for (const command of bad) {
      writeFileSync(join(dir, 'workspace/.operations/handoff/designs/repos-create-prep-2026-11-26.md'), prepText(command));
      const raw = refusal();
      expect(JSON.parse(raw.stdout).hint.argv).toBeUndefined();
      expect(JSON.parse(raw.stdout).hint.reason).toBe('prep-invalid');
      const replay = { status: 3, stdout: channel === 'stderr' ? '' : raw.stdout,
        stderr: channel === 'stdout' ? '' : raw.stdout };
      for (const json of [false, true]) {
        const output = await format(replay, json);
        expect(output).toContain('supply --gate');
        expect(output).not.toContain(sideEffect);
        expect(output).not.toContain('\u001b');
      }
      expect(existsSync(sideEffect)).toBe(false);
    }
  });
  it.each(['missing', 'ambiguous', 'sibling', 'invalid'])('missing ambiguous or invalid prep gates produce only a generic explicit-gate hint (%s)', async kind => {
    const designs = setup(kind === 'missing' ? null : kind === 'sibling'
      ? prepText().replaceAll('plateau-app:', 'we:') : kind === 'invalid'
        ? prepText('npx vitest run ../frontierui/escape.test.ts') : prepText());
    if (kind === 'ambiguous') writeFileSync(join(designs, 'repos-create-prep-2026-11-25.md'), prepText());
    const raw = refusal();
    const result = JSON.parse(raw.stdout);
    expect(result.detail).toContain('supply --gate');
    expect(result.hint.argv).toBeUndefined();
    expect(result.hint.reason).toBe({ missing: 'prep-missing', ambiguous: 'prep-ambiguous',
      sibling: 'prep-invalid', invalid: 'prep-invalid' }[kind]);
    expect(result).toMatchObject({ ok: false, redCause: 'refused', exitCode: 3 });
    expect(JSON.parse(await format(raw, true)).verdict.status).toBe('refused');
    expect(existsSync(marker())).toBe(false);
  });
});

it('an opted-out default request refuses before stamping a runnable marker', () => {
  vi.stubEnv('WE_DIFF_TEST_SELECTION', '0');
  execFileSync('git', ['branch', 'origin/main'], { cwd: dir });
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ scripts: { 'test:unit': 'echo must-not-run' } }));
  const r = spawnSync('node', [VERIFY_LANE, 'request', '--json'], { cwd: dir, encoding: 'utf8' });
  expect(r.status).toBe(3);
  expect(JSON.parse(r.stdout)).toMatchObject({ status: 'selection-required', reason: 'local-selection-bound' });
  expect(existsSync(marker())).toBe(false);
});

function fixture({ edited = false, mixed = false, retryExit = 0, standardsExit = 0, truncated = false, tooMany = false, live = false, phaseAdmission, scan = false, scanExit = 0, importsSource = false, guard = false, guardExit = 0, guardExcluded = false, guardReport = true, guardEntry = { assertionResults: [{ status: guardExit ? 'failed' : 'passed' }] }, liveGuard = null, retrySkipped = false, passingNamesake = false, outputLines = 148 } = {}) {
    const files = (truncated || tooMany) ? Array.from({ length: truncated ? 21 : 4 }, (_, i) => `untouched-${i}.test.mjs`) : ['untouched-a.test.mjs', 'untouched-b.test.mjs'];
    // No trailing newline: a gate may end its stderr mid-line, and dispatch's markers must still start a line.
    const stderr = files.map((f, i) => ` FAIL  ${f} > case ${i}\n${mixed && i === 1 ? 'AssertionError: wrong value' : 'Error: Test timed out in 5000ms.'}\n`).join('').trimEnd();
    const stdout = ` Test Files  ${files.length} failed\n Tests  ${files.length} failed\n Duration  5.1s\n`;
    mkdirSync(join(dir, 'bin'));
    writeFileSync(join(dir, 'source.mjs'), 'export const x = 1;\n');
    // 75b — a repo-scanning test (#3887) the default gate runs as its own phase for a changed source file.
    const scanTest = 'scripts/lib/__tests__/review-policy.conformance.test.mjs';
    if (scan) { mkdirSync(join(dir, 'scripts/lib/__tests__'), { recursive: true }); writeFileSync(join(dir, scanTest), '// scanner\n'); }
    for (const file of files) writeFileSync(join(dir, file), live ? `
import './source.mjs';
import { it } from ${JSON.stringify(resolve(VERIFY_ROOT, 'node_modules/vitest/dist/index.js'))};
import { existsSync, writeFileSync } from 'node:fs';
it('first attempt times out', async () => {
  const attempt = ${JSON.stringify(file + '.attempt')};
  if (existsSync(attempt)) return;
  writeFileSync(attempt, 'attempted');
  await new Promise(() => {});
}, 40);
` : importsSource ? "import './source.mjs';\n" : '// source.mjs fixture (literal reference, no import)\n');
    if (guard) writeFileSync(join(dir, 'guard.test.mjs'), liveGuard ?? '// repo-wide guard\n');
    // A second declared guard the stub vitest "excludes by config": it is dropped from the executed-file report
    // while the other guard passes — the run still exits 0.
    if (guardExcluded) writeFileSync(join(dir, 'excluded.test.mjs'), '// guard vitest config excludes\n');
    mkdirSync(join(dir, 'tmp'));
    if (live || liveGuard !== null) writeFileSync(join(dir, 'vitest.config.mjs'), 'export default { test: { environment: "node", include: ["*.test.mjs"] } };\n');
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ type: 'module', scripts: { 'test:unit': 'node scripts/readiness/heavy-admission.mjs run -- vitest run', 'check:standards': 'true' } }));
    const admissionModule = resolve(VERIFY_ROOT, 'scripts/readiness/heavy-admission.mjs');
    // Stub commands exit immediately too; drain their pipe writes before exiting.
    const fake = `#!/usr/bin/env node
import { appendFileSync, writeFileSync } from 'node:fs';
import { admissionLockRoot, heldSlots } from ${JSON.stringify(admissionModule)};
import { writeAllSync } from ${JSON.stringify(resolve(VERIFY_ROOT, 'scripts/lib/write-all-sync.mjs'))};
const args = process.argv.slice(2);
const held = heldSlots({ lockRoot: admissionLockRoot(process.cwd()), cap: 1, fastSlots: 1 });
appendFileSync('calls.jsonl', JSON.stringify({ args, held, inherited: process.env.WE_HEAVY_ADMISSION_HELD, nonce: process.env.WE_VERIFY_MARKER_NONCE ?? null, scanFiles: process.env.VERIFY_SCAN_FILES ?? null, scanRoot: process.env.VERIFY_SCAN_ROOT ?? null }) + '\\n');
if (args[0] === 'vitest' && (${live} || (${liveGuard !== null} && args.includes('guard.test.mjs')))) {
  const { spawnSync } = await import('node:child_process');
  const result = spawnSync(process.execPath, [${JSON.stringify(resolve(VERIFY_ROOT, 'node_modules/vitest/vitest.mjs'))}, ...args.slice(1), ...(!args.includes('--maxWorkers=1') ? ['--maxWorkers=1', '--minWorkers=1'] : [])], { stdio: 'inherit', timeout: 20000, killSignal: 'SIGKILL' });
  if (result.error) throw result.error;
  if (result.signal) throw new Error('live Vitest terminated: ' + result.signal);
  if (!Number.isInteger(result.status)) throw new Error('live Vitest returned no exit status');
  process.exit(result.status);
}
if (args[0] === 'vitest' && args.includes('--reporter=json') && args.includes('--maxWorkers=1')) {
  const files = args.filter(a => a.startsWith('./') && a.endsWith('.test.mjs')).map(a => a.slice(2));
  const report = args.find(a => a.startsWith('--outputFile.json='));
  writeFileSync(report.slice('--outputFile.json='.length), JSON.stringify({ testResults: files.map(file => ({
    name: process.cwd() + '/' + file, status: 'passed', assertionResults: [{ fullName: file.includes('conformance') ? 'scans changed files' : file === 'guard.test.mjs' ? 'repo-wide guard' : 'case ' + ${JSON.stringify(files)}.indexOf(file), status: ${retryExit} ? 'failed' : ${retrySkipped} ? 'pending' : 'passed' }, ...(${passingNamesake} ? [{ fullName: 'case ' + ${JSON.stringify(files)}.indexOf(file), status: 'passed' }] : [])]
  })) }));
  if (${retryExit}) {
    writeAllSync(2, ${JSON.stringify(stderr)});
    writeAllSync(1, ${JSON.stringify(stdout)});
  }
  process.exit(${retryExit});
}
if ((args[0] === 'vitest' && args[1] === 'run' && args.includes('--passWithNoTests')) || (args[0] === 'run' && args[1] === 'test:unit') || (args[0] === 'vitest' && args[1] === 'run' && args.slice(2).every(a => a.startsWith('--')))) {
  writeAllSync(1, 'passed file\\n'.repeat(${outputLines}));
  writeAllSync(2, ${JSON.stringify(stderr)});
  writeAllSync(1, ${JSON.stringify(stdout)});
  process.exit(1);
}
if (args[0] === 'vitest' && args.some(a => a.includes('conformance'))) {
  if (${scanExit}) {
    writeAllSync(2, ' FAIL  scripts/lib/__tests__/review-policy.conformance.test.mjs > scans changed files\\nAssertionError: scanner found invalid policy\\n');
    writeAllSync(1, ' Test Files  1 failed\\n Tests  1 failed\\n Duration  1.0s\\n');
  }
  process.exit(${scanExit});
}
if (args[0] === 'vitest' && args.some(a => a.includes('guard.test'))) {
  if (${guardExit}) {
    writeAllSync(2, ' FAIL  guard.test.mjs > repo-wide guard\\nAssertionError: guard rejected change\\n');
    writeAllSync(1, ' Test Files  1 failed\\n Tests  1 failed\\n Duration  1.0s\\n');
  }
  const report = args.find(a => a.startsWith('--outputFile.json='));
  if (report && ${guardReport !== false}) {
    const names = args.filter(a => a.endsWith('.test.mjs') && !a.includes('excluded')).map(a => process.cwd() + '/' + a);
    writeFileSync(report.slice('--outputFile.json='.length), ${typeof guardReport === 'string' ? JSON.stringify(guardReport) : `JSON.stringify({ testResults: names.map(name => ({ name, status: ${guardExit} ? 'failed' : 'passed', ...${JSON.stringify(guardEntry)} })) })`});
  }
  process.exit(${guardExit});
}
if (args[0] === 'vitest') process.exit(${retryExit});
if (${standardsExit}) writeAllSync(1, '  error  invisible-characters: U+200B in source.mjs\\n');
process.exit(${standardsExit});
`;
    for (const name of ['npx', 'npm']) {
      writeFileSync(join(dir, 'bin', name), fake); chmodSync(join(dir, 'bin', name), 0o755);
    }
    // Pin the local slot layout instead of inheriting host admission preferences.
    const preferences = join(dir, 'admission-preferences.json');
    writeFileSync(preferences, JSON.stringify({ heavyAdmission: {
      cap: 1, fastSlots: 1, fastScale: { maxSlots: 1 }, remote: { enabled: false },
    } }));
    // Keep fixture infrastructure out of the change's own edited set.
    writeFileSync(join(dir, '.gitignore'), 'calls.jsonl\npool/\ncoordination/\n*.attempt\n');
    execFileSync('git', ['add', '.'], { cwd: dir });
    execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'baseline'], { cwd: dir });
    execFileSync('git', ['branch', 'origin/main'], { cwd: dir });
    writeFileSync(join(dir, edited ? files[0] : 'source.mjs'), '// changed\n');
    const env = { ...gateScrubbedEnv(), WE_VERIFY_RETRY_FAILED: '0', WE_COORDINATION_ROOT: join(dir, 'coordination'), PATH: `${join(dir, 'bin')}:${process.env.PATH}`, LANE_POOL_ROOT: join(dir, 'pool'), WE_PLATFORM_PREFERENCES: preferences, WE_HEAVY_ADMISSION_CAP: '1', WE_VERIFY_PHASE_ADMISSION: phaseAdmission, WE_VERIFY_STANDARDS: 'always', TMPDIR: join(dir, 'tmp'), ...(guard ? { WE_VERIFY_ALWAYS_RUN_TESTS: guardExcluded ? 'guard.test.mjs,excluded.test.mjs' : 'guard.test.mjs' } : {}) };
    function invoke(args = [], extraEnv = {}) {
      const result = spawnSync('node', [VERIFY_LANE, ...args, '--json'], { cwd: dir, env: { ...env, ...extraEnv }, encoding: 'utf8' });
      expect(result.error, result.stderr).toBeUndefined();
      expect(result.signal, result.stderr).toBeNull();
      const terminal = result.stdout.trim().split('\n').at(-1);
      let json;
      try { json = JSON.parse(terminal); } catch { /* the assertion below reports the full child diagnostics */ }
      expect(json, `missing verification verdict (exit ${result.status}): ${result.stdout}\n${result.stderr}`).toHaveProperty('sha', headSha());
      return { code: result.status, json, stdout: result.stdout, stderr: result.stderr };
    }
    return { files, invoke, calls: () => readFileSync(join(dir, 'calls.jsonl'), 'utf8').trim().split('\n').map(JSON.parse) };
  }

describe('local timeout-only retry under admission', () => {
  it('retryFailed: an edited flaky file becomes green-with-flakes, persists audit, and logs host telemetry', () => {
    const f = fixture({ edited: true, mixed: true });
    const r = f.invoke([], { WE_VERIFY_RETRY_FAILED: '1' });
    expect(r.code, r.stderr).toBe(0);
    expect(r.stderr).toContain('green-with-flakes');
    const flakes = f.files.map(file => ({ file, phase: 'vitest' }));
    expect(r.json).toMatchObject({ status: 'green', isolatedRetry: 'flaky-retried-green', flakes });
    expect(JSON.parse(readFileSync(marker(), 'utf8'))).toMatchObject({ status: 'green', flakes });
    expect(f.invoke(['check']).json).toMatchObject({ flakes });
    const rows = readFileSync(join(dir, 'coordination/.operations/test-flakes.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ file: f.files[0], test: 'case 0', sha: headSha(), host: expect.any(String), load: expect.any(Number), at: expect.any(String) });
    expect(f.calls()[1].held).toHaveLength(1);
    expect(f.calls()[1].args).toEqual(expect.arrayContaining(['--maxWorkers=1', '--testTimeout=15000', ...f.files.map(file => `./${file}`)]));
  });

  it.each([
    ['vitest', {}], ['scan', { scan: true, scanExit: 1 }], ['guard', { guard: true, guardExit: 1 }],
  ])('isolatedRetry=off disables retryFailed in %s', (phase, options) => {
    const f = fixture(options);
    const r = f.invoke([], { WE_VERIFY_RETRY_FAILED: '1', WE_VERIFY_ISOLATED_RETRY: 'off' });
    expect(r.json.status).toBe('red');
    expect(r.json.phases.outcomes[phase].result).toBe('fail');
    expect(f.calls().some(c => c.args.includes('--maxWorkers=1'))).toBe(false);
  });

  it.each([
    ['vitest', { mixed: true }], ['scan', { scan: true, scanExit: 1 }], ['guard', { guard: true, guardExit: 1 }],
  ])('isolatedRetry=timeouts refuses retryFailed assertion failures in %s', (phase, options) => {
    const f = fixture(options);
    const r = f.invoke([], { WE_VERIFY_RETRY_FAILED: '1', WE_VERIFY_ISOLATED_RETRY: 'timeouts' });
    expect(r.json.status).toBe('red');
    expect(r.json.phases.outcomes[phase].result).toBe('fail');
    expect(f.calls().filter(c => c.args.includes('--maxWorkers=1'))).toHaveLength(phase === 'vitest' ? 0 : 1);
  });

  it('isolatedRetry=timeouts permits retryFailed timeout recovery in edited files', () => {
    const f = fixture({ edited: true });
    const r = f.invoke([], { WE_VERIFY_RETRY_FAILED: '1', WE_VERIFY_ISOLATED_RETRY: 'timeouts' });
    expect(r.json).toMatchObject({ status: 'green', isolatedRetry: 'flaky-retried-green' });
    expect(f.calls().filter(c => c.args.includes('--maxWorkers=1'))).toHaveLength(1);
  });

  it.each([['vitest', {}], ['scan', { scan: true, scanExit: 1 }], ['guard', { guard: true, guardExit: 1 }]])(
    'retryFailed recovers %s using only its failed files', (phase, options) => {
      const f = fixture(options);
      const r = f.invoke([], { WE_VERIFY_RETRY_FAILED: '1' });
      expect(r.code, r.stderr).toBe(0);
      expect(r.json.flakes.some(f => f.phase === phase)).toBe(true);
      expect(r.json.phases.outcomes[phase].result).toBe('pass');
      if (phase === 'scan') {
        expect(r.stderr).toContain('review-policy.conformance.test.mjs > scans changed files: AssertionError: scanner found invalid policy');
        expect(f.calls().filter(c => c.args.includes('--maxWorkers=1')).at(-1).args.filter(a => a.startsWith('./'))).toEqual(['./scripts/lib/__tests__/review-policy.conformance.test.mjs']);
      }
    });

  it('retryFailed recovers the recognized full-unit default and still runs standards', () => {
    const f = fixture({ edited: true });
    const r = f.invoke([], { WE_VERIFY_RETRY_FAILED: '1', WE_BUILD_FINAL_GATE: 'full' });
    expect(r.code, r.stderr).toBe(0);
    expect(r.json).toMatchObject({ status: 'green', isolatedRetry: 'flaky-retried-green' });
    expect(f.calls()[0].args).toEqual(['run', 'test:unit', '--', '--reporter=default', '--reporter=json',
      expect.stringMatching(/^--outputFile\.json=.+\/verify-test-count-[^/]+\/results\.json$/)]);
    expect(f.calls().at(-1).args).toEqual(['run', 'check:standards']);
  });

  function idleFallbackEnv({ timeout = false, standardsExit = 0, scripts = { 'test:unit': 'true' }, offload = true } = {}) {
    const saturationUrl = pathToFileURL(resolve(VERIFY_ROOT, 'scripts/lib/verify-ci-only.mjs')).href;
    const gateUrl = pathToFileURL(resolve(VERIFY_ROOT, 'scripts/lib/verify-lane-gate.mjs')).href;
    const admissionUrl = pathToFileURL(resolve(VERIFY_ROOT, 'scripts/readiness/heavy-admission.mjs')).href;
    const loader = join(dir, 'fallback-loader.mjs');
    writeFileSync(loader, `
export async function load(url, context, nextLoad) {
  const result = await nextLoad(url, context);
  if (${offload} && url === ${JSON.stringify(gateUrl)}) return { ...result,
    source: String(result.source).replace('const noWholeSuiteOffload = () => false;', 'const noWholeSuiteOffload = () => true;') };
  if (url === ${JSON.stringify(saturationUrl)}) return { ...result,
    source: String(result.source).replace('export function hostSaturation(', 'function originalHostSaturation(')
      + '\\nexport const hostSaturation = () => ({ saturated: false, known: true });' };
  if (${timeout} && url === ${JSON.stringify(admissionUrl)}) return { ...result,
    source: String(result.source).replace('export async function acquireSlotBlocking(', 'async function originalAcquireSlotBlocking(')
      + '\\nexport const acquireSlotBlocking = async () => ({ ok: false, timedOut: true, waitedMs: 1 });' };
  return result;
}
`);
    const preload = 'data:text/javascript,' + encodeURIComponent(`import { register } from 'node:module'; register(${JSON.stringify(pathToFileURL(loader).href)});`);
    // Force a broad diff and make direct standards execution observable.
    mkdirSync(join(dir, 'scripts'), { recursive: true });
    writeFileSync(join(dir, 'scripts/check-standards.mjs'), "import { appendFileSync } from 'node:fs'; appendFileSync('calls.jsonl', JSON.stringify({ args: ['direct-standards'], scanFiles: process.env.VERIFY_SCAN_FILES ?? null, scanRoot: process.env.VERIFY_SCAN_ROOT ?? null }) + '\\n');\n"
      + (standardsExit ? "console.log('  error  invisible-characters: U+200B in source.mjs');\n" : '')
      + `process.exit(${standardsExit});\n`);
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ type: 'module', scripts }));
    return { NODE_OPTIONS: `--import=${preload}`, WE_VERIFY_ALWAYS_RUN_TESTS: 'guard.test.mjs,excluded.test.mjs',
      WE_VERIFY_RUN_ALL_PHASES: '1' };
  }

  function noOffloadFixture() {
    const home = join(dir, 'home');
    mkdirSync(home);
    vi.stubEnv('HOME', home);
    vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
    vi.stubEnv('GIT_CONFIG_GLOBAL', '/dev/null');
    const f = fixture();
    for (const [name, code] of [['gh', 99], ['pgrep', 1], ['ps', 0], ['launchctl', 1], ['lsof', 0]]) {
      const path = join(dir, 'bin', name);
      writeFileSync(path, `#!${process.execPath}\nprocess.exit(${code});\n`, { mode: 0o755 });
    }
    const settings = join(dir, 'verify-settings.json');
    writeFileSync(settings, JSON.stringify({ selection: 'pr', alwaysRunTests: [] }));
    writeFileSync(join(dir, 'review-policy.contract.json'), JSON.stringify(reviewPolicyContract));
    writeFileSync(join(dir, 'dispatch-routing-policy.json'), JSON.stringify(dispatchRoutingPolicy));
    const moduleUrl = path => pathToFileURL(resolve(VERIFY_ROOT, path)).href;
    const settingsUrl = moduleUrl('scripts/lib/verify-settings.mjs');
    const loader = join(dir, 'no-offload-loader.mjs');
    writeFileSync(loader, `export async function load(url, context, next) {
      if (url === ${JSON.stringify(moduleUrl('skills-src/conveyor/verify-daemon.mjs'))}) return {
        format: 'module', shortCircuit: true, source: ${JSON.stringify(`export const VERIFY_DAEMON_LEASE_KEY = ${JSON.stringify(VERIFY_DAEMON_LEASE_KEY)};`)} };
      if (url === ${JSON.stringify(settingsUrl)}) return { format: 'module', shortCircuit: true,
        source: 'export * from ' + ${JSON.stringify(JSON.stringify(settingsUrl + '?original'))} + '; import { loadVerifySettingsFile as load } from ' + ${JSON.stringify(JSON.stringify(settingsUrl + '?original'))} + '; export function loadVerifySettingsFile(path = ' + ${JSON.stringify(JSON.stringify(settings))} + ', options) { return load(path, options); }' };
      const result = await next(url, context);
      if (url === ${JSON.stringify(moduleUrl('scripts/lib/verify-lane-gate.mjs'))}) return { ...result,
        source: String(result.source).replace('export function initializeVerifierIdentity(', 'function originalInitializeVerifierIdentity(')
          .replace('export function aliasPolicyInputs(', 'function originalAliasPolicyInputs(')
          + '\\nexport const initializeVerifierIdentity = () => ({ sha: "${'a'.repeat(40)}", scriptsClean: false }); export const aliasPolicyInputs = () => [];' };
      return result;
    }`);
    const preload = 'data:text/javascript,' + encodeURIComponent(`
      import os from 'node:os'; import fs from 'node:fs'; import cp from 'node:child_process';
      import { register, syncBuiltinESMExports } from 'node:module';
      os.homedir = () => ${JSON.stringify(home)};
      os.userInfo = () => ({ homedir: ${JSON.stringify(home)}, username: 'fixture', uid: 1000, gid: 1000, shell: '/bin/sh' });
      os.hostname = () => 'fixture-host'; os.cpus = () => Array.from({ length: 8 }, () => ({}));
      os.loadavg = () => [0, 0, 0]; os.freemem = () => 16 * 1024 ** 3; os.totalmem = () => 32 * 1024 ** 3;
      const RealDate = Date;
      globalThis.Date = class extends RealDate { constructor(...args) { super(...(args.length ? args : [1797109200000])); } static now() { return 1797109200000; } };
      const exec = cp.execFileSync;
      cp.execFileSync = (command, args, options = {}) => {
        if (command === 'git') {
          if (args.some(arg => ['fetch', 'push', 'ls-remote'].includes(arg))) throw new Error('fixture refuses network git');
          if (args.includes('remote')) return options.encoding ? '' : Buffer.alloc(0);
          if (options.cwd !== ${JSON.stringify(dir)}) throw new Error('fixture refuses external git cwd');
        }
        return exec(command, args, { ...options, timeout: 5000, maxBuffer: 1024 * 1024 });
      };
      const read = fs.readFileSync;
      fs.readFileSync = (path, ...args) => {
        const name = path instanceof URL ? path.pathname : String(path);
        for (const contract of ['review-policy.contract.json', 'dispatch-routing-policy.json'])
          if (name.endsWith('/' + contract)) return read(${JSON.stringify(dir)} + '/' + contract, ...args);
        if (!name.startsWith(${JSON.stringify(dir + '/')}) && !name.startsWith(${JSON.stringify(lockRoot + '/')})
            && !/\\.[cm]?js$/.test(name) && !name.includes('/node_modules/'))
          throw Object.assign(new Error('fixture refuses external data: ' + name), { code: 'ENOENT' });
        return read(path, ...args);
      };
      syncBuiltinESMExports(); register(${JSON.stringify(pathToFileURL(loader).href)});
    `);
    const env = idleFallbackEnv({ offload: false });
    writeFileSync(join(dir, 'calls.jsonl'), '');
    return { ...f, env: { ...env, NODE_OPTIONS: `${env.NODE_OPTIONS} --import=${preload}` } };
  }

  it.each([['L1', []], ['L2', ['--local']]])('%s: unavailable offload refuses before any local phase (%j)', (_name, args) => {
    const f = noOffloadFixture();
    const r = f.invoke(args, f.env);
    expect(r.code, r.stderr).toBe(3);
    expect(r.json).toMatchObject({ status: 'selection-required', reason: 'local-selection-bound' });
    expect(r.json.detail).toContain('whole-suite-offload-unavailable');
    expect(readFileSync(join(dir, 'calls.jsonl'), 'utf8')).toBe('');
    const fallbackLog = join(admissionLockRoot(dir, { LANE_POOL_ROOT: join(dir, 'pool') }, { ownCheckout: dir }), 'remote-fallbacks.jsonl');
    const rows = existsSync(fallbackLog) ? readFileSync(fallbackLog, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : [];
    expect(rows.filter(row => row.reason === 'raw-command')).toEqual([]);
    expect(readdirSync(join(dir, 'tmp')).filter(name => name.startsWith('verify-test-count-'))).toEqual([]);
  });

  it('L3: dispatched old fallback becomes terminal red without starting a phase', () => {
    const f = noOffloadFixture();
    const r = f.invoke(['--run-id=vcnr-child', '--gate=npx vitest run && node scripts/check-standards.mjs'], f.env);
    expect(r.code, r.stderr).toBe(3);
    expect(JSON.parse(readFileSync(marker(), 'utf8'))).toMatchObject({ status: 'red', exitCode: 3, redCause: 'refused' });
    expect(readFileSync(join(dir, 'calls.jsonl'), 'utf8')).toBe('');
  });

  it('negative: idle fallback refuses a green guard report missing a declared file', () => {
    const f = fixture({ guard: true, guardExcluded: true });
    const npx = join(dir, 'bin/npx');
    writeFileSync(npx, readFileSync(npx, 'utf8').replace(
      "(args[0] === 'vitest' && args[1] === 'run' && args.slice(2).every(a => a.startsWith('--')))", 'false'));
    const r = f.invoke([], idleFallbackEnv());
    expect(r.json.status, r.stderr).toBe('red');
    expect(r.json.phases.alwaysRun).toMatchObject({ executed: true, ran: ['guard.test.mjs'],
      missing: ['excluded.test.mjs'], result: 'failed' });
    expect(r.stderr).toContain('FAIL always-run guard');
    expect(f.calls()[0].held).toHaveLength(1);
  });

  it('negative: idle fallback refuses admission timeout before any unslotted command', () => {
    const f = fixture({ guard: true, guardExcluded: true });
    const r = spawnSync('node', [VERIFY_LANE, '--json'], { cwd: dir,
      env: { ...gateScrubbedEnv(), PATH: `${join(dir, 'bin')}:${process.env.PATH}`,
        LANE_POOL_ROOT: join(dir, 'pool'), WE_VERIFY_RETRY_FAILED: '0',
        ...idleFallbackEnv({ timeout: true }) }, encoding: 'utf8' });
    expect(r.status, r.stderr).not.toBe(0);
    expect(r.stderr).toMatch(/full fallback.*admission.*timed out/i);
    expect(existsSync(join(dir, 'calls.jsonl'))).toBe(false);
  });

  it('never inherits the parent scan scope into the vitest, guard or standards phases', () => {
    const f = fixture({ guard: true });
    const pollutedRoot = mkdtempSync(join(tmpdir(), 'verify-scan-root-'));
    const r = f.invoke([], { ...idleFallbackEnv(), VERIFY_SCAN_FILES: '[]', VERIFY_SCAN_ROOT: pollutedRoot });
    const calls = f.calls();
    expect(calls.length).toBeGreaterThanOrEqual(2);
    for (const call of calls) expect(call, JSON.stringify(call.args)).toMatchObject({ scanFiles: null, scanRoot: null });
  });

  it('the scan phase gets only its inline scan scope, never the parent scan root', () => {
    const f = fixture({ scan: true });
    const pollutedRoot = mkdtempSync(join(tmpdir(), 'verify-scan-root-'));
    const r = f.invoke([], { VERIFY_SCAN_FILES: '["polluted.mjs"]', VERIFY_SCAN_ROOT: pollutedRoot });
    const calls = f.calls();
    const scanCalls = calls.filter(call => call.args.some(a => a.includes('conformance')));
    expect(scanCalls.length, r.stderr).toBeGreaterThan(0);
    for (const call of scanCalls) {
      expect(call.scanFiles).not.toBeNull();
      expect(call.scanFiles).not.toBe('["polluted.mjs"]');
      expect(call.scanRoot).toBeNull();
    }
    for (const call of calls.filter(c => !scanCalls.includes(c))) expect(call).toMatchObject({ scanFiles: null, scanRoot: null });
  });

  it.each(['test:unit', 'test'])('idle-host full fallback runs standards after a red %s with retries off', script => {
    const f = fixture({ standardsExit: 1 });
    const fallback = idleFallbackEnv({ standardsExit: 1, scripts: { [script]: 'true' } });
    // This scenario tests standards after a full-unit red, with no named guard phase.
    delete fallback.WE_VERIFY_ALWAYS_RUN_TESTS;
    const r = f.invoke([], { ...fallback,
      NODE_OPTIONS: `${fallback.NODE_OPTIONS} ${withoutFixtureGuardsEnv().NODE_OPTIONS}` });
    expect(r.code, r.stderr).toBe(2);
    expect(f.calls().map(call => call.args)).toEqual([
      ['vitest', 'run', '--reporter=default', '--reporter=json',
        expect.stringMatching(/^--outputFile\.json=.+\/verify-test-count-[^/]+\/results\.json$/)], ['direct-standards'],
    ]);
    expect(f.calls()[0].held).toHaveLength(1);
    expect(r.json.phases.outcomes).toMatchObject({ vitest: { result: 'fail' },
      standards: { result: 'fail', reason: 'invisible-characters' } });
  });

  it('retryFailed never clears a standards red after full-unit flake recovery', () => {
    const f = fixture({ standardsExit: 1 });
    const r = f.invoke([], { WE_VERIFY_RETRY_FAILED: '1', WE_BUILD_FINAL_GATE: 'full' });
    expect(r.json.status).toBe('red');
    expect(r.json.phases.outcomes.standards.result).toBe('fail');
  });

  it('retryFailed accepts a real Vitest execution report after flaky timeout recovery', () => {
    const f = fixture({ live: true });
    const r = f.invoke([], { WE_VERIFY_RETRY_FAILED: '1' });
    expect(r.code, r.stderr).toBe(0);
    expect(r.json.flakes).toHaveLength(2);
  }, 15000);

  it('retryFailed cannot clear a red guard whose original inventory omitted another declared guard', () => {
    const f = fixture({ guard: true, guardExit: 1, guardExcluded: true });
    const r = f.invoke([], { WE_VERIFY_RETRY_FAILED: '1' });
    expect(r.json.status).toBe('red');
    expect(r.json.phases.alwaysRun.missing).toEqual(['excluded.test.mjs']);
    expect(f.calls().filter(c => c.args.includes('./guard.test.mjs'))).toHaveLength(0);
  });

  it('retryFailed leaves more than three failed files red and names the operator fallback', () => {
    const f = fixture({ tooMany: true });
    const r = f.invoke([], { WE_VERIFY_RETRY_FAILED: '1' });
    expect(r.json.status).toBe('red');
    expect(r.stderr).toContain('within the three-file cap; fix the failures or run a fresh verify');
    expect(f.calls().some(c => c.args.includes('--maxWorkers=1'))).toBe(false);
  });

  it('retryFailed keeps consistently failing files red after exactly N isolated attempts', () => {
    const f = fixture({ edited: true, retryExit: 1 });
    const r = f.invoke([], { WE_VERIFY_RETRY_FAILED: '2' });
    expect(r.json).toMatchObject({ status: 'red', isolatedRetry: 'still-red' });
    expect(f.calls().filter(c => c.args.includes('--maxWorkers=1'))).toHaveLength(2);
    expect(existsSync(join(dir, 'coordination/.operations/test-flakes.jsonl'))).toBe(false);
  });

  it('retryFailed refuses a nominal green whose failing assertions were skipped', () => {
    const f = fixture({ edited: true, retrySkipped: true });
    const r = f.invoke([], { WE_VERIFY_RETRY_FAILED: '1' });
    expect(r.json).toMatchObject({ status: 'red', isolatedRetry: 'still-red' });
    expect(r.json.flakes).toBeUndefined();
  });

  it('retryFailed keeps a skipped original plus a passing namesake red', () => {
    const f = fixture({ edited: true, retrySkipped: true, passingNamesake: true });
    const r = f.invoke([], { WE_VERIFY_RETRY_FAILED: '1' });
    expect(r.json).toMatchObject({ status: 'red', isolatedRetry: 'still-red' });
    expect(r.json.flakes).toBeUndefined();
  });

  it('drains phase output larger than a pipe buffer before the terminal JSON verdict', () => {
    const outputLines = 24000;
    const f = fixture({ outputLines });
    const result = f.invoke();
    expect(result.code, result.stderr).toBe(0);
    expect(result.json).toMatchObject({ status: 'green', retriedTimeouts: f.files });
    expect(result.stdout.split('passed file\n')).toHaveLength(outputLines + 1);
    expect(f.calls()).toHaveLength(3);
  });

  // #verify-phase-admission — real slots across the related run, retry, and standards.
  it.each([undefined, '0'])('records phase admission or the opt-out (%s)', phaseAdmission => {
    const f = fixture({ phaseAdmission });
    const result = f.invoke();
    expect(result.code).toBe(0);
    const phases = JSON.parse(readFileSync(marker(), 'utf8')).phases;
    expect(phases.admissionMode).toBe(phaseAdmission === '0' ? 'gate' : 'phase');
    const calls = f.calls();
    expect(calls).toHaveLength(3);
    // Dispatch's contract: every wait AFTER the one-shot started marker is announced (queued → started again),
    // so it is charged to the queue ceiling, never the gate ceiling. The opt-out never waits after the marker.
    const markerLines = result.stderr.split('\n').flatMap(line => line.startsWith(`⏳ ${GATE_QUEUED_MARKER}`) ? ['queued']
      : line.startsWith(`⏱ ${GATE_STARTED_MARKER}`) ? ['started'] : []);
    expect(markerLines).toEqual(phaseAdmission === '0' ? ['started'] : ['started', 'queued', 'started', 'queued', 'started']);
    for (const call of calls) {
      expect(call.held).toHaveLength(1);
      expect(call.inherited).toBe('1');
    }
    if (phaseAdmission === '0') {
      expect(phases.admissionPhases).toBeNull();
      expect(calls.map(call => call.held[0])).toEqual(Array(3).fill(calls[0].held[0]));
    } else {
      expect(phases.admissionPhases).toMatchObject({
        vitest: { kind: 'files', lane: 'fast', waitedMs: expect.any(Number), timedOut: false },
        standards: { kind: 'standards', lane: 'fast', waitedMs: expect.any(Number), timedOut: false },
      });
      expect(phases.admissionWaitMs).toBe(phases.admissionPhases.vitest.waitedMs + phases.admissionPhases.standards.waitedMs);
    }
  });

  // #5189 — dispatcher's per-run nonce: echoed on the later queue/started markers, never visible to a gate command.
  it('echoes WE_VERIFY_MARKER_NONCE on later markers and hides it from gate commands', () => {
    const nonce = 'abcdef0123456789abcdef0123456789';
    const f = fixture();
    const result = f.invoke([], { WE_VERIFY_MARKER_NONCE: nonce });
    expect(result.code).toBe(0);
    const lines = result.stderr.split('\n');
    const later = lines.filter(line => line.startsWith(`⏳ ${GATE_QUEUED_MARKER}`) || line.startsWith(`⏱ ${GATE_STARTED_MARKER} (phase:`));
    expect(later).toHaveLength(4);
    for (const line of later) expect(line.endsWith(` [nonce=${nonce}]`)).toBe(true);
    // The phase-budget receipt is also authenticated; no other output may expose the nonce.
    const budgets = lines.filter(line => line.startsWith(BUDGET_LINE_PREFIX));
    expect(budgets).toHaveLength(1);
    expect(budgets[0].endsWith(` [nonce=${nonce}]`)).toBe(true);
    expect(parseBudgetLine(budgets[0] + '\n', ` [nonce=${nonce}]`)).not.toBeNull();
    expect(parseBudgetLine(budgets[0] + '\n', ' [nonce=wrong]')).toBeNull();
    expect(lines.filter(line => line.includes(nonce)).length).toBe(later.length + budgets.length);
    for (const call of f.calls()) expect(call.nonce).toBeNull();
  });

  it('emits unsuffixed markers when no nonce is set (verify-lane run directly)', () => {
    const f = fixture();
    const result = f.invoke();
    expect(result.stderr).not.toContain('[nonce=');
    for (const call of f.calls()) expect(call.nonce).toBeNull();
  });

  it('retries only failed files once with one worker, then runs standards and records why', () => {
    const f = fixture();
    // Exercise request → dispatcher --gate replay, the production path.
    expect(f.invoke(['request']).code).toBe(0);
    const gate = JSON.parse(readFileSync(marker(), 'utf8')).suites;
    const result = f.invoke([`--gate=${gate}`, '--run-id=retry-proof']);
    expect(result.code).toBe(0);
    expect(result.json, result.stdout + result.stderr).toMatchObject({ status: 'green', retriedTimeouts: f.files });
    expect(result.json.detail).toContain('failures only in untouched files');
    expect(result.json.detail).toContain('flaky-outside-diff');
    expect(JSON.parse(readFileSync(marker(), 'utf8'))).toMatchObject({ status: 'green', retriedTimeouts: f.files, isolatedRetry: 'flaky-outside-diff' });
    const calls = f.calls();
    expect(calls).toHaveLength(3);
    expect(calls[1].args).toEqual(['vitest', 'run', '--maxWorkers=1', '--minWorkers=1', '--no-file-parallelism', '--testTimeout=15000', '--hookTimeout=30000', ...f.files.map(f => `./${f}`)]);
    expect(calls[2].args.slice(0, 2)).toEqual(['run', 'check:standards']);
    for (const call of calls) {
      expect(call.held).toHaveLength(1);
      expect(call.inherited).toBe('1');
      expect(call.held[0].pid).toBe(calls[0].held[0].pid);
    }
    for (const args of [['check'], ['check', '--wait=100'], []]) {
      const read = f.invoke(args);
      expect(read.json.retriedTimeouts).toEqual(f.files);
      expect(read.json.detail).toContain('Retried once serially');
    }
    expect(f.calls()).toHaveLength(3);
  });

  // The daemon owns WE_VERIFY_STANDARDS (its plist sets it); the requesting agent's environment usually does not.
  // A gate stamped under the agent's policy must still run under the daemon's, not fall back to the opaque path.
  it.each([
    ['auto', 'a code-only diff skips standards', 2, false],
    ['ci-only', 'ci-only skips standards', 2, false],
    ['always', 'the same policy runs standards as stamped', 3, true],
  ])('applies the dispatching daemon\'s standards policy to a gate stamped under another (%s: %s)', (policy, _, callCount, ranStandards) => {
    const f = fixture();
    expect(f.invoke(['request']).code).toBe(0); // agent environment: no policy ⇒ 'always'
    const stamped = JSON.parse(readFileSync(marker(), 'utf8')).suites;
    expect(stamped).toContain('check:standards');
    const result = f.invoke([`--gate=${stamped}`, '--run-id=policy-mismatch'], { WE_VERIFY_STANDARDS: policy });
    expect(result.code, result.stdout + result.stderr).toBe(0);
    const calls = f.calls();
    expect(calls).toHaveLength(callCount);
    expect(calls.some(call => call.args[0] === 'run' && call.args[1] === 'check:standards')).toBe(ranStandards);
    const finished = JSON.parse(readFileSync(marker(), 'utf8'));
    expect(finished.phases.admissionMode).toBe('phase');
    expect(finished.suites).toBe(stamped); // the marker still names the requested gate
  });

  // Item 59 (b) — the daemon's policy must also govern a recognized default gate whose test half is NOT
  // `vitest related` (a checkout with only `npm test`): before, the stamped GATE ran verbatim, so the REQUESTER's
  // policy ran check:standards.
  it('applies the daemon\'s ci-only policy to a stamped always-policy default gate with a non-related test half (item 59)', () => {
    const f = fixture();
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ type: 'module', scripts: { test: 'vitest run', 'check:standards': 'true' } }));
    execFileSync('git', ['add', 'package.json'], { cwd: dir });
    execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'scripts'], { cwd: dir });
    execFileSync('git', ['branch', '-f', 'origin/main'], { cwd: dir });
    const req = f.invoke(['request']);
    expect(req.code, req.stdout + req.stderr).toBe(0); // always
    const stamped = JSON.parse(readFileSync(marker(), 'utf8')).suites;
    expect(stamped).toContain('npx vitest run ');
    expect(stamped).not.toContain('npm test');
    expect(stamped).toContain('check:standards');
    const result = f.invoke([`--gate=${stamped}`, '--run-id=full-policy'], { WE_VERIFY_STANDARDS: 'ci-only' });
    expect(result.code, result.stdout + result.stderr).toBe(0);
    expect(f.calls().some(call => call.args[0] === 'run' && call.args[1] === 'check:standards')).toBe(false);
    expect(JSON.parse(readFileSync(marker(), 'utf8')).suites).toBe(stamped);
  });

  // #66 (coroner-2, 2026-10-05) — a lane on an older base (no settings file) or a session without the daemon's env
  // stamps its default gate under DIFFERENT selection settings than the daemon child. Only the standards policy was
  // varied, so the stamped command went unrecognized and the run fell back to whole-gate admission
  // (`admissionMode: gate`, `relatedMode: null`): 16-21 min instead of 3-5.
  it.each([
    ['timeout factor', { WE_VERIFY_TEST_TIMEOUT_FACTOR: '1' }, {}],
    ['related mode + timeout factor', { WE_VERIFY_RELATED: 'all', WE_VERIFY_TEST_TIMEOUT_FACTOR: '2' }, { WE_VERIFY_RELATED: 'import-only' }],
  ])('recognizes a default gate stamped under another %s and keeps phase admission (#66)', (_, requesterEnv, daemonEnv) => {
    const f = fixture();
    expect(f.invoke(['request'], requesterEnv).code).toBe(0);
    const stamped = JSON.parse(readFileSync(marker(), 'utf8')).suites;
    const result = f.invoke([`--gate=${stamped}`, '--run-id=settings-drift'], daemonEnv);
    expect(result.code, result.stdout + result.stderr).toBe(0);
    const finished = JSON.parse(readFileSync(marker(), 'utf8'));
    expect(finished.phases.admissionMode).toBe('phase');
    expect(finished.phases.relatedMode).not.toBeNull(); // the selected path, not the opaque whole-gate one
    expect(finished.phases.admissionFallback).toBeUndefined();
    expect(finished.suites).toBe(stamped);
    // The requester's own selection ran — the same vitest command it stamped, never a weaker one.
    const first = f.calls()[0].args;
    expect(first.slice(0, 2)).toEqual(['vitest', 'run']);
    expect(first.some(a => a.startsWith('--testTimeout'))).toBe(stamped.includes('--testTimeout'));
    expect(result.stderr).not.toContain('whole-gate admission');
  });

  // PR #7323 red team — a request stamped before the related cap carries the old default `vitest related … --run
  // --passWithNoTests --testTimeout --hookTimeout`; its dispatched child must run it capped, never record gate-refused.
  it('a dispatched child converts a previously stamped default related gate instead of refusing it', () => {
    const f = fixture({ importsSource: true });
    const stamped = 'npx vitest related source.mjs --run --passWithNoTests --testTimeout=15000 --hookTimeout=30000 && npm run check:standards';
    const result = f.invoke([`--gate=${stamped}`, '--run-id=legacy-default']);
    expect(result.json?.status, result.stdout + result.stderr).not.toBe('gate-refused');
    expect(JSON.parse(readFileSync(marker(), 'utf8')).redCause).not.toBe('refused');
    const first = f.calls()[0].args;
    expect(first.slice(0, 2)).toEqual(['vitest', 'run']);
    expect(first).toEqual(expect.arrayContaining(['--testTimeout=15000', '--hookTimeout=30000', ...f.files]));
    expect(first).not.toContain('related');
  });

  it('says so, and records why, when a dispatched default-shaped gate still falls back to whole-gate admission (#66)', () => {
    const f = fixture();
    const result = f.invoke(['--gate=npx vitest run untouched-a.test.mjs --someOtherFlag', '--run-id=unknown-shape']);
    expect(result.stderr).toContain('⚠ verify-lane: whole-gate admission');
    const finished = JSON.parse(readFileSync(marker(), 'utf8'));
    expect(finished.phases.admissionMode).toBe('gate');
    expect(finished.phases.admissionFallback).toMatch(/not this checkout's default selection/);
  });

  it('matchRequestVariants off keeps the old standards-only matching (declared setting)', () => {
    const f = fixture();
    expect(f.invoke(['request'], { WE_VERIFY_TEST_TIMEOUT_FACTOR: '1' }).code).toBe(0);
    const stamped = JSON.parse(readFileSync(marker(), 'utf8')).suites;
    f.invoke([`--gate=${stamped}`, '--run-id=variants-off'], { WE_VERIFY_MATCH_REQUEST_VARIANTS: '0' });
    expect(JSON.parse(readFileSync(marker(), 'utf8')).phases.admissionMode).toBe('gate');
  });

  it('never re-derives an arbitrary --gate under the daemon policy', () => {
    const f = fixture();
    const result = f.invoke(['--gate=npm run check:standards && true', '--run-id=arbitrary'], { WE_VERIFY_STANDARDS: 'auto' });
    expect(result.code, result.stdout + result.stderr).toBe(0);
    expect(JSON.parse(readFileSync(marker(), 'utf8')).phases.admissionMode).toBe('gate');
  });

  it('recovers actual Vitest timeouts using the installed reporter and single-worker flags', () => {
    const f = fixture({ live: true });
    const result = f.invoke();
    expect(result.json, result.stdout + result.stderr).toMatchObject({ status: 'green', retriedTimeouts: f.files });
    expect(f.calls()).toHaveLength(3);
  }, 15000);

  // 75b — every red case still runs check:standards (the last call): a red test phase never skips it.
  it.each([
    ['an edited failing file', { edited: true }, 2, false],
    ['mixed failures under the timeouts-only setting', { mixed: true, env: { WE_VERIFY_ISOLATED_RETRY: 'timeouts' } }, 2, false],
    ['a second failure alone', { retryExit: 1 }, 3, true],
    ['truncated failure identities', { truncated: true }, 2, false],
    ['standards failing after recovery', { standardsExit: 1 }, 3, true],
  ])('keeps red for %s', (_, { env, ...options }, count, retried) => {
    const f = fixture(options);
    const result = f.invoke([], env);
    expect(result.code).toBe(2);
    expect(result.json.status).toBe('red');
    expect(JSON.parse(readFileSync(marker(), 'utf8')).status).toBe('red');
    const calls = f.calls();
    expect(calls).toHaveLength(count);
    expect(calls.at(-1).args.slice(0, 2)).toEqual(['run', 'check:standards']);
    if (!retried) expect(result.json.retriedTimeouts).toBeUndefined();
    else expect(result.json.retriedTimeouts).toEqual(f.files);
    if (options.retryExit) expect(result.json.isolatedRetry).toBe('still-red');
  });

  // 75c (1) — #3990's "303 ms vs 250 ms": an ASSERTION failure outside the diff used to disable the retry entirely.
  it('an out-of-diff failure that passes alone is green, recorded flaky-outside-diff', () => {
    const f = fixture({ mixed: true });
    const result = f.invoke();
    expect(result.code, result.stdout + result.stderr).toBe(0);
    const expected = { status: 'green', isolatedRetry: 'flaky-outside-diff',
      retriedFailures: [{ file: f.files[0], kind: 'timeout' }, { file: f.files[1], kind: 'assertion' }] };
    expect(result.json).toMatchObject(expected);
    expect(JSON.parse(readFileSync(marker(), 'utf8'))).toMatchObject(expected);
    expect(result.json.detail).toContain('flaky-outside-diff');
    // The retry carries the gate's scaled timeouts (factor 3 default), else it falls back to vitest's 5 s and flakes again.
    expect(f.calls()[1].args).toEqual(['vitest', 'run', '--maxWorkers=1', '--minWorkers=1', '--no-file-parallelism', '--testTimeout=15000', '--hookTimeout=30000', ...f.files.map(file => `./${file}`)]);
    const read = f.invoke(['check']);
    expect(read.json).toMatchObject({ isolatedRetry: 'flaky-outside-diff' });
  });

  // 75c (2) — a failure in a file the change edited is never re-run away.
  it('an in-diff failure is red with no isolated re-run', () => {
    const f = fixture({ edited: true, mixed: true });
    const result = f.invoke();
    expect(result.code).toBe(2);
    expect(result.json.status).toBe('red');
    expect(result.json.retriedFailures).toBeUndefined();
    expect(result.json.isolatedRetry).toBeUndefined();
    expect(f.calls().some(call => call.args.includes('--maxWorkers=1'))).toBe(false);
  });

  // 75b (3) — #3990 round 1: a red vitest half skipped repo-scan and standards, hiding a literal U+200B.
  it('red vitest phase still runs scan and standards', () => {
    const f = fixture({ edited: true, scan: true, scanExit: 1, standardsExit: 1 });
    const result = f.invoke();
    expect(result.code).toBe(2);
    const calls = f.calls();
    expect(calls.map(call => call.args.slice(0, 2))).toEqual([['vitest', 'run'], ['vitest', 'run'], ['run', 'check:standards']]);
    expect(calls[1].args.some(a => a.includes('review-policy.conformance'))).toBe(true);
    const finished = JSON.parse(readFileSync(marker(), 'utf8'));
    expect(finished.status).toBe('red');
    expect(finished.exitCode).toBe(1); // the FIRST red phase decides the verdict
    expect(finished.phases.outcomes).toMatchObject({ vitest: { result: 'fail' }, scan: { result: 'fail' },
      standards: { result: 'fail', reason: 'invisible-characters' } });
    expect(finished.failureDetails.tests.map(t => t.file)).toEqual(expect.arrayContaining([f.files[0], 'scripts/lib/__tests__/review-policy.conformance.test.mjs']));
    expect(finished.failureDetails.summary).toContain('invisible-characters');
    expect(result.json.failureDetails.summary).toContain('[vitest]');
  });

  it('runAllPhases off keeps the old stop-at-first-red behaviour (declared setting)', () => {
    const f = fixture({ edited: true, standardsExit: 1 });
    const result = f.invoke([], { WE_VERIFY_RUN_ALL_PHASES: '0' });
    expect(result.code).toBe(2);
    expect(f.calls()).toHaveLength(1);
    expect(JSON.parse(readFileSync(marker(), 'utf8')).phases.outcomes.standards.result).toBe('skipped');
  });

  it('a killed test phase stops the gate: no scan or standards after an infrastructure failure', () => {
    const f = fixture({ scan: true });
    // The related run dies by signal; nothing after it may run.
    writeFileSync(join(dir, 'bin', 'npx'), `#!/bin/sh\necho '{"args":["killed"]}' >> calls.jsonl\nkill -KILL $$\n`);
    const result = f.invoke();
    expect(result.code).toBe(3);
    expect(f.calls()).toHaveLength(1);
    // item 99 — the infrastructure branch carries the cause too, in the marker and the output (verify mode and `run`).
    expect(result.json).toMatchObject({ status: 'infrastructure-failure', redCause: 'killed-superseded', redCauseFiles: [] });
    expect(JSON.parse(readFileSync(marker(), 'utf8'))).toMatchObject({ redCause: 'killed-superseded', redCauseFiles: [] });
    expect(f.invoke(['run']).json).toMatchObject({ status: 'infrastructure-failure', redCause: 'killed-superseded' });
  });

  // item 99 — the always-run guard set is wired into the runner independent of the related selection.
  describe('always-run guard tests', () => {
    it.each([
      ['zero assertions', { assertionResults: [] }],
      ['omitted assertions', {}],
      ['malformed assertions', { assertionResults: 'passed' }],
      ['skipped', { assertionResults: [{ status: 'skipped' }] }],
      ['pending', { assertionResults: [{ status: 'pending' }] }],
      ['todo', { assertionResults: [{ status: 'todo' }] }],
      ['unknown', { assertionResults: [{ status: 'running' }] }],
    ])('a nominally green guard with %s writes a red marker with missing execution', (_, guardEntry) => {
      const f = fixture({ guard: true, guardEntry });
      const result = f.invoke();
      expect(result.code, result.stdout + result.stderr).toBe(2);
      expect(result.json).toMatchObject({ status: 'red', redCause: 'scan', redCauseFiles: ['guard.test.mjs'] });
      expect(f.invoke(['check']).json).toMatchObject({ status: 'red', ok: false });
      const finished = JSON.parse(readFileSync(marker(), 'utf8'));
      expect(finished).toMatchObject({ status: 'red', exitCode: 1 });
      expect(finished.phases.alwaysRun).toMatchObject({ ran: [], missing: ['guard.test.mjs'], result: 'failed' });
      expect(finished.phases.outcomes.guard).toMatchObject({ result: 'fail', reason: 'guard.test.mjs' });
      expect(result.stderr).toContain('did not execute these declared guard files');
      expect(result.stderr).not.toContain('no readable executed-file report');
      expect(result.stderr).toContain('Restore an executable guard and rerun verify-lane');
    });

    it.each([false, 'not json', '{}', '{"testResults":null}'])('an unreadable inventory (%s) refuses the guard and preserves the report-availability diagnosis', guardReport => {
      const f = fixture({ guard: true, guardReport });
      const result = f.invoke();
      expect(result.code, result.stdout + result.stderr).toBe(2);
      expect(result.json.status).toBe('red');
      expect(f.invoke(['check']).json).toMatchObject({ status: 'red', ok: false });
      const finished = JSON.parse(readFileSync(marker(), 'utf8'));
      expect(finished.status).toBe('red');
      expect(finished.phases.alwaysRun).toMatchObject({ ran: [], missing: ['guard.test.mjs'], result: 'failed' });
      expect(result.stderr).toContain('no readable executed-file report');
      expect(result.stderr).toContain('Restore an executable guard and rerun verify-lane');
    });

    it('a failed assertion counts as executed while verification remains failed', () => {
      const f = fixture({ guard: true, guardExit: 1 });
      const result = f.invoke();
      expect(result.code, result.stdout + result.stderr).toBe(2);
      expect(result.json.status).toBe('red');
      expect(f.invoke(['check']).json).toMatchObject({ status: 'red', ok: false });
      expect(result.json.phases.alwaysRun).toMatchObject({ ran: ['guard.test.mjs'], missing: [], result: 'failed' });
      expect(result.json.phases.outcomes.guard.result).toBe('fail');
      const finished = JSON.parse(readFileSync(marker(), 'utf8'));
      expect(finished).toMatchObject({ status: 'red', exitCode: 1 });
      expect(finished.phases.alwaysRun).toMatchObject({ ran: ['guard.test.mjs'], missing: [], result: 'failed' });
      expect(result.stderr).toContain('AssertionError: guard rejected change');
      expect(result.stdout).toContain('Tests  1 failed');
      expect(result.json.failureDetails.tests).toContainEqual(expect.objectContaining({ file: 'guard.test.mjs', name: 'repo-wide guard' }));
    });

    it.each([
      ['empty file', '', false, false],
      ['skipped-only', "it.skip('guard', () => { expect(true).toBe(true); });", false, false],
      ['one passing assertion', "it('guard', () => { expect(true).toBe(true); });", true, true],
      ['one failing assertion', "it('guard', () => { expect(true).toBe(false); });", true, false],
    ])('actual Vitest JSON for %s flows through the guard consumer and terminal marker', (_, source, executed, green) => {
      const liveGuard = source ? `import { it, expect } from ${JSON.stringify(resolve(VERIFY_ROOT, 'node_modules/vitest/dist/index.js'))};\n${source}\n` : '';
      const f = fixture({ guard: true, liveGuard });
      const result = f.invoke();
      expect(result.code, result.stdout + result.stderr).toBe(green ? 0 : 2);
      expect(result.json.status).toBe(green ? 'green' : 'red');
      expect(f.invoke(['check']).json).toMatchObject({ status: green ? 'green' : 'red', ok: green });
      const coverage = { ran: executed ? ['guard.test.mjs'] : [], missing: executed ? [] : ['guard.test.mjs'], result: green ? 'passed' : 'failed' };
      expect(result.json.phases.alwaysRun).toMatchObject(coverage);
      const finished = JSON.parse(readFileSync(marker(), 'utf8'));
      expect(finished.status).toBe(green ? 'green' : 'red');
      expect(finished.phases.alwaysRun).toMatchObject(coverage);
      expect(result.stdout).toContain('JSON report written to');
    }, 30000);

    it('runs the declared guard though the related selection did not pick it, and a red guard turns the gate red as a `scan` cause', () => {
      const f = fixture({ guard: true, guardExit: 1 });
      const result = f.invoke();
      expect(result.code, result.stdout + result.stderr).toBe(2);
      const calls = f.calls();
      expect(calls.map(c => c.args.slice(0, 2))).toEqual([['vitest', 'run'], ['vitest', 'run'], ['vitest', 'run'], ['run', 'check:standards']]);
      expect(calls[2].args[2]).toBe('guard.test.mjs');
      expect(result.json).toMatchObject({ status: 'red', redCause: 'scan', redCauseFiles: ['guard.test.mjs'] });
      const finished = JSON.parse(readFileSync(marker(), 'utf8'));
      expect(finished).toMatchObject({ status: 'red', redCause: 'scan', redCauseFiles: ['guard.test.mjs'] });
      expect(finished.phases.alwaysRun).toMatchObject({ planned: ['guard.test.mjs'], ran: ['guard.test.mjs'], executed: true, result: 'failed' });
      // `check` — what the harness reads — carries the cause as well.
      expect(f.invoke(['check']).json).toMatchObject({ redCause: 'scan', redCauseFiles: ['guard.test.mjs'] });
    });
    it('a passing guard keeps the gate green and is recorded as executed', () => {
      const f = fixture({ guard: true });
      const result = f.invoke();
      expect(result.code, result.stdout + result.stderr).toBe(0);
      expect(f.calls().some(c => c.args[2] === 'guard.test.mjs')).toBe(true);
      expect(JSON.parse(readFileSync(marker(), 'utf8')).phases.alwaysRun).toMatchObject({ ran: ['guard.test.mjs'], executed: true, result: 'passed' });
    });
    // Review finding (#4163, codex-correctness): vitest treats file arguments as filters, so one config-excluded guard
    // is dropped silently while the other still passes and the combined run exits 0.
    it('one included + one vitest-excluded guard: the gate is RED, the excluded guard is named, and `ran` lists only what executed', () => {
      const f = fixture({ guard: true, guardExcluded: true });
      const result = f.invoke();
      expect(result.code, result.stdout + result.stderr).toBe(2);
      expect(result.json).toMatchObject({ status: 'red', redCause: 'scan', redCauseFiles: ['excluded.test.mjs'] });
      const finished = JSON.parse(readFileSync(marker(), 'utf8'));
      expect(finished.phases.alwaysRun).toMatchObject({ planned: ['guard.test.mjs', 'excluded.test.mjs'], ran: ['guard.test.mjs'], missing: ['excluded.test.mjs'], executed: true, result: 'failed' });
      expect(finished.phases.outcomes.guard).toMatchObject({ result: 'fail', reason: 'excluded.test.mjs' });
      expect(result.stderr).toContain('did not execute these declared guard files');
    });
    it('a guard run that leaves no executed-file report proves nothing: red, every guard missing', () => {
      const f = fixture({ guard: true, guardReport: false });
      const result = f.invoke();
      expect(result.code, result.stdout + result.stderr).toBe(2);
      expect(result.json).toMatchObject({ status: 'red', redCause: 'scan', redCauseFiles: ['guard.test.mjs'] });
      expect(JSON.parse(readFileSync(marker(), 'utf8')).phases.alwaysRun).toMatchObject({ ran: [], missing: ['guard.test.mjs'], result: 'failed' });
    });
    it('a RED guard with no report does not claim its files ran', () => {
      const f = fixture({ guard: true, guardExit: 1, guardReport: false });
      expect(f.invoke().code).toBe(2);
      expect(JSON.parse(readFileSync(marker(), 'utf8')).phases.alwaysRun).toMatchObject({ ran: [], missing: ['guard.test.mjs'], result: 'failed' });
    });
    it.each([{ guard: true }, { guard: true, guardExit: 1 }])('the guard report directory is removed whether the gate was green or red (%j)', (options) => {
      fixture(options).invoke();
      expect(readdirSync(join(dir, 'tmp'))).toEqual([]);
    });
    // Review finding (#4163, correctness): the guard shared the `scan` outcome key and overwrote a red scanner.
    it('a green guard after a red scanner leaves the scanner\'s `scan` outcome failed and gets its own `guard` outcome', () => {
      const f = fixture({ guard: true, scan: true, scanExit: 1 });
      const result = f.invoke();
      expect(result.code, result.stdout + result.stderr).toBe(2);
      expect(result.json).toMatchObject({ status: 'red', redCause: 'scan' });
      const { outcomes } = JSON.parse(readFileSync(marker(), 'utf8')).phases;
      expect(outcomes.scan).toMatchObject({ result: 'fail', reason: 'scripts/lib/__tests__/review-policy.conformance.test.mjs' });
      expect(outcomes.guard).toEqual({ result: 'pass' });
      expect(result.stderr).toContain('scan=fail(');
    });
    it('when an earlier red stops the gate the guard is NOT claimed as run', () => {
      const f = fixture({ guard: true, edited: true });
      const result = f.invoke([], { WE_VERIFY_RUN_ALL_PHASES: '0' });
      expect(result.code).toBe(2);
      expect(f.calls().some(c => c.args[2] === 'guard.test.mjs')).toBe(false);
      expect(JSON.parse(readFileSync(marker(), 'utf8')).phases.alwaysRun).toMatchObject({ planned: ['guard.test.mjs'], ran: [], executed: false, result: null });
    });
  });

  // item 99 — the cause on the verdict: a source-only edit that breaks its own untouched test is the change's own regression.
  describe('redCause on a red gate', () => {
    it('in-diff-failure: the untouched test imports the changed source and stays red alone', () => {
      const f = fixture({ importsSource: true, retryExit: 1 });
      const result = f.invoke();
      expect(result.code).toBe(2);
      expect(result.json).toMatchObject({ isolatedRetry: 'still-red', redCause: 'in-diff-failure', redCauseFiles: f.files });
      expect(JSON.parse(readFileSync(marker(), 'utf8'))).toMatchObject({ redCause: 'in-diff-failure', redCauseFiles: f.files });
    });
    it('out-of-diff-still-red: the failing test never reaches the changed source', () => {
      const f = fixture({ retryExit: 1 });
      const result = f.invoke();
      expect(result.code).toBe(2);
      expect(result.json).toMatchObject({ redCause: 'out-of-diff-still-red', redCauseFiles: f.files });
    });
    it('`check` never attaches the cause of a marker that belongs to another commit', () => {
      const f = fixture({ importsSource: true, retryExit: 1 });
      expect(f.invoke().code).toBe(2);
      const record = JSON.parse(readFileSync(marker(), 'utf8'));
      writeFileSync(marker(), JSON.stringify({ ...record, sha: OTHER_SHA }) + '\n');
      expect(f.invoke(['check']).json.redCause).toBeUndefined();
    });
    it('run mode reports it too', () => {
      const f = fixture({ importsSource: true, retryExit: 1 });
      expect(f.invoke(['run']).json).toMatchObject({ status: 'red', redCause: 'in-diff-failure' });
    });
  });
});


describe('verify-lane request refuses fast when no verify daemon is alive (#4161)', () => {
  function request() {
    const result = spawnSync(process.execPath, [VERIFY_LANE, 'request', '--gate=true', '--json'], {
      // 20 s like the other spawned-CLI tests here: a 2 s cap timed out under host load (load avg ~60, #xgqwuq5),
      // and "fast" only has to prove the refusal never waits on a daemon tick.
      cwd: dir, encoding: 'utf8', timeout: 20000,
    });
    expect(result.error).toBeUndefined();
    return { code: result.status, json: JSON.parse(result.stdout.trim()) };
  }
  function expectRefusal(reason) {
    const { code, json } = request();
    expect(code).toBe(3);
    expect(json).toMatchObject({ status: 'no-server', reason: 'verify-daemon-not-alive', ok: false, sha: headSha() });
    expect(json.detail).toContain(reason);
    expect(json.detail).toContain(VERIFY_DAEMON_LEASE_KEY);
    expect(json.detail).toContain('launchctl kickstart');
    expect(json.detail).toContain('no marker was written');
    expect(existsSync(marker())).toBe(false);
  }
  it('request with no verify-daemon lease exits 3 and writes no marker', () => {
    rmSync(lockRoot, { recursive: true, force: true });
    expectRefusal('no-lease');
  });
  it('request with a stale verify-daemon lease is refused the same way', () => {
    const nowMs = Date.now() - (RUNNER_LEASE_MINUTES + 1) * 60_000;
    heartbeatRunnerLease(lockRoot, makeOwner('verify-test'), { key: VERIFY_DAEMON_LEASE_KEY, nowMs });
    expectRefusal('stale-lease');
  });
  it('request with a fresh lease whose same-host holder exited is refused', () => {
    rmSync(lockRoot, { recursive: true, force: true });
    const child = spawnSync(process.execPath, ['-e', ''], { encoding: 'utf8' });
    seedVerifyServer(lockRoot, { pid: child.pid });
    expectRefusal('holder-dead');
  });
  it('request on an unchanged tree with a cached green still returns cached with no daemon alive', () => {
    execFileSync('git', ['branch', 'origin/main'], { cwd: dir });
    expect(runVerify('true').json.status).toBe('green');
    const before = readFileSync(marker(), 'utf8');
    rmSync(lockRoot, { recursive: true, force: true });
    expect(request()).toMatchObject({ code: 0, json: { status: 'cached' } });
    expect(readFileSync(marker(), 'utf8')).toBe(before);
  });
  it('request with a live verify-daemon lease still stamps running', () => {
    expect(request()).toMatchObject({ code: 0, json: { status: 'requested' } });
    expect(JSON.parse(readFileSync(marker(), 'utf8')).status).toBe('running');
  });
});


describe('verify phase telemetry (#5141)', () => {
  let previousPoolRoot;
  beforeEach(() => {
    previousPoolRoot = process.env.LANE_POOL_ROOT;
    process.env.LANE_POOL_ROOT = join(dir, '.git', 'pool');
  });
  afterEach(() => {
    if (previousPoolRoot === undefined) delete process.env.LANE_POOL_ROOT;
    else process.env.LANE_POOL_ROOT = previousPoolRoot;
  });
  const explicitPhases = { admissionWaitMs: expect.any(Number), gateMs: expect.any(Number), executedTests: null,
    vitestMs: null, scanMs: null, standardsMs: null, targetFileCount: null, changedFileCount: null,
    importGraphTargetCount: null, literalReferenceTargetCount: null, relatedMode: null, testTimeoutFactor: null, standardsPolicy: null, settingsSource: null, admissionMode: 'gate', admissionPhases: null, selection: null,
    outcomes: { vitest: { result: 'skipped' }, scan: { result: 'skipped' }, standards: { result: 'skipped' } } };
  function invoke(args) {
    const result = spawnSync('node', [VERIFY_LANE, ...args, '--json'], { cwd: dir, encoding: 'utf8' });
    return { code: result.status, json: JSON.parse(result.stdout.trim().split('\n').at(-1)), stderr: result.stderr };
  }
  it.each([['true', 0], ['false', 2], ['exit 137', 3]])('records and emits phases for %s', (gate, code) => {
    const result = runVerify(gate);
    expect(result.code).toBe(code);
    const record = JSON.parse(readFileSync(marker(), 'utf8'));
    expect(record.phases).toEqual(explicitPhases);
    expect(result.json.phases).toEqual(record.phases);
    for (const args of [['check'], ['check', '--wait=100']]) {
      expect(invoke(args).json.phases).toEqual(record.phases);
    }
  });
  it('preserves phases on cached verify and request results', () => {
    execFileSync('git', ['branch', 'origin/main'], { cwd: dir });
    const first = runVerify('true');
    expect(first.json.phases).toEqual(explicitPhases);
    for (const args of [['--gate=true'], ['request', '--gate=true']]) {
      expect(invoke(args).json).toMatchObject({ reason: 'cached', phases: first.json.phases });
    }
  });
  it.each([['true', 0], ['false', 2], ['exit 137', 3]])('emits run phases and one timing line for %s without a marker', (gate, code) => {
    const result = invoke(['run', `--gate=${gate}`]);
    expect(result.code).toBe(code);
    expect(result.json.phases).toEqual(explicitPhases);
    expect(result.stderr.match(/⏱ phaseMs /g)).toHaveLength(1);
    expect(result.stderr).toContain('⏱ gate execution starting');
    expect(existsSync(marker())).toBe(false);
  });
  it.each([null, { corrupt: true, phases: {} }, { phases: null }, { phases: [] }, { phases: 4 }])(
    'omits phases from check for absent, corrupt, or invalid telemetry: %j', (record) => {
      if (record) writeFileSync(marker(), JSON.stringify(record));
      for (const args of [['check'], ['check', '--wait=100']]) {
        expect(invoke(args).json).not.toHaveProperty('phases');
      }
    });
});

describe('item 98 — --help prints usage without running the gate', () => {
  for (const flag of ['--help', '-h']) {
    it(`${flag} exits 0 with usage and writes no marker`, () => {
      const r = spawnSync('node', [VERIFY_LANE, flag, `--repo=${dir}`], { encoding: 'utf8', timeout: 20000 });
      expect(r.status).toBe(0);
      expect(r.stdout).toMatch(/Usage: node scripts\/verify-lane\.mjs/);
      expect(existsSync(join(dir, '.git', '.lane-verify'))).toBe(false);
    });

    // Help must not depend on repository discovery: a nonexistent --repo (or a cwd outside any repo) still prints usage.
    it(`${flag} exits 0 with usage even for a nonexistent repository path`, () => {
      const missing = join(dir, 'does-not-exist');
      const r = spawnSync('node', [VERIFY_LANE, flag, `--repo=${missing}`], { encoding: 'utf8', timeout: 20000 });
      expect(r.status).toBe(0);
      expect(r.stdout).toMatch(/Usage: node scripts\/verify-lane\.mjs/);
      expect(existsSync(missing)).toBe(false);
    });

    it(`${flag} also wins over a subcommand and prints usage outside any git repository`, () => {
      const r = spawnSync('node', [VERIFY_LANE, 'request', flag], { cwd: tmpdir(), encoding: 'utf8', timeout: 20000 });
      expect(r.status).toBe(0);
      expect(r.stdout).toMatch(/Usage: node scripts\/verify-lane\.mjs/);
    });
  }
});

describe('status leaves markers and registrations byte-identical', () => {
  let scratch, home, bin, gateLog, gitLog, env, digest, stat, readLink, originalPath, delimiter;
  function childEnv() {
    const child = { ...gateScrubbedEnv(), WE_TOOLS_ROOT: VERIFY_ROOT, HOME: home,
      PATH: bin + delimiter + originalPath, CONVEYOR_RUNNER_LOCK_ROOT: lockRoot,
      LANE_POOL_ROOT: process.env.LANE_POOL_ROOT };
    for (const key of ['WE_LAND_UNVERIFIED', 'WE_REQUIRE_VERIFIED', 'NODE_OPTIONS', 'WE_TOOLS_ROOT_REEXEC']) delete child[key];
    return child;
  }
  const readLog = file => readFileSync(file, 'utf8');
  const stderrMessage = result => result.stderr.replace(/^\(node:\d+\)(?= \[DEP0040\])/gm, '(node:pid)');
  const lastJson = result => JSON.parse(result.stdout.trim().split('\n').pop());
  const seedRed = () => writeFileSync(marker(), JSON.stringify({ sha: headSha(), status: 'red',
    startedAt: '2026-01-01T00:00:00.000Z', finishedAt: '2026-01-01T00:01:00.000Z', suites: 'fixture', exitCode: 2 }) + '\n');
  function snap() {
    const entries = {};
    function walk(root, rel = '') {
      for (const name of readdirSync(join(root, rel)).sort()) {
        const file = join(root, rel, name), key = join(root, rel, name), info = stat(file);
        if (info.isDirectory()) { entries[key] = 'directory'; walk(root, join(rel, name)); }
        else if (info.isSymbolicLink()) entries[key] = digest(readLink(file));
        else if (info.isFile()) entries[key] = digest(readFileSync(file));
        else throw new Error(`unsupported snapshot entry: ${file}`);
      }
    }
    for (const root of [dir, home, lockRoot]) walk(root);
    return entries;
  }
  function invoke(args, cwd = dir) {
    env = childEnv();
    expect(env).not.toHaveProperty('NODE_OPTIONS');
    const result = spawnSync('node', [VERIFY_LANE, ...args, `--repo=${dir}`], {
      cwd, env, encoding: 'utf8', timeout: 60000, killSignal: 'SIGKILL', maxBuffer: 1024 * 1024,
    });
    expect(result.error, `spawn infrastructure: ${result.stderr}`).toBeUndefined();
    expect(result.signal, `spawn infrastructure: ${result.stderr}`).toBeNull();
    expect(result.stderr).not.toContain('[tools-root] running');
    const provenance = Object.keys(snap()).filter(file => basename(file) === 'tools-root-last.json');
    expect(provenance).toEqual([]);
    return result;
  }
  function expectReadOnly(before, ...results) {
    for (const result of results) expect(result.stderr).not.toContain('⏱ gate execution starting');
    expect(readLog(gateLog)).toBe('');
    expect(snap()).toEqual(before);
  }
  beforeEach(async () => {
    const { createHash } = await import('node:crypto');
    const fs = await import('node:fs');
    ({ delimiter } = await import('node:path'));
    digest = value => createHash('sha256').update(value).digest('hex');
    stat = fs.lstatSync; readLink = fs.readlinkSync;
    scratch = mkdtempSync(join(tmpdir(), 'vl-'));
    home = join(scratch, 'home'); bin = join(scratch, 'bin');
    for (const path of [home, bin, join(scratch, 'cwd')]) mkdirSync(path);
    gateLog = join(scratch, 'gate.log'); gitLog = join(scratch, 'git.log');
    for (const file of [gateLog, gitLog]) writeFileSync(file, '');
    originalPath = process.env.PATH;
    const realGit = originalPath.split(delimiter).map(part => join(part, 'git')).find(file => {
      try { fs.accessSync(file, fs.constants.X_OK); return true; }
      catch (error) { if (error.code === 'ENOENT' || error.code === 'EACCES') return false; throw error; }
    });
    expect(realGit).toBeTruthy();
    const sha = headSha();
    const shim = (name, source) => {
      const file = join(bin, name);
      writeFileSync(file, `#!${process.execPath}\n${source}\n`); chmodSync(file, 0o755);
    };
    for (const name of ['npx', 'vitest', 'gh', 'pgrep', 'ps', 'launchctl']) shim(name,
      `require('node:fs').appendFileSync(${JSON.stringify(gateLog)}, ${JSON.stringify(name + '\n')}); process.exit(1);`);
    // Git may read only the fixture. Tooling identity is injected, and remotes/process probes never reach the host.
    shim('git', `const fs = require('node:fs'), path = require('node:path');
const args = process.argv.slice(2); let cwd = process.cwd();
for (let i = 0; i < args.length; i++) if (args[i] === '-C') cwd = path.resolve(cwd, args[++i]);
fs.appendFileSync(${JSON.stringify(gitLog)}, JSON.stringify({ cwd, args }) + '\\n');
if (fs.realpathSync(cwd) === ${JSON.stringify(realpathSync(VERIFY_ROOT))}) {
  if (args.includes('rev-parse') && args.includes('HEAD')) { console.log(${JSON.stringify(sha)}); process.exit(0); }
  if (args.includes('status') || args.includes('ls-files')) process.exit(0);
  process.exit(1);
}
const root = ${JSON.stringify(realpathSync(dir))};
if (fs.realpathSync(cwd) !== root) process.exit(128);
if (args.includes('remote') || args.includes('fetch') || args.includes('push') || args.some(arg => /https?:|ssh:/.test(arg))) process.exit(1);
const child = require('node:child_process').spawnSync(${JSON.stringify(realGit)}, args,
  { cwd, env: process.env, stdio: 'inherit', timeout: 5000, killSignal: 'SIGKILL' });
if (child.error || child.signal) process.exit(99);
process.exit(child.status);`);
    env = childEnv();
    // A local base ref makes default-gate previews deterministic without a remote read.
    execFileSync(realGit, ['update-ref', 'refs/remotes/origin/main', sha], { cwd: dir, env, timeout: 5000 });
  });
  afterEach(() => { if (scratch) rmSync(scratch, { recursive: true, force: true }); });

  it('T0: the resolved verify-request signal store lies inside a snapshot root', () => {
    const url = pathToFileURL(resolve(VERIFY_ROOT, 'scripts/lib/fix-handoff.mjs')).href;
    const result = spawnSync('node', ['--input-type=module', '-e',
      `import { verifyHandoffDir } from ${JSON.stringify(url)}; console.log(verifyHandoffDir());`],
    { cwd: join(scratch, 'cwd'), env, encoding: 'utf8', timeout: 60000, killSignal: 'SIGKILL' });
    expect(result.error).toBeUndefined(); expect(result.signal).toBeNull(); expect(result.status).toBe(0);
    const signalDir = result.stdout.trim();
    expect([dir, home, lockRoot].some(root => signalDir.startsWith(root + '/'))).toBe(true);
  });

  for (const seeded of [false, true]) for (const required of [false, true]) {
    it(`T1a: status matches check (${seeded ? 'red' : 'absent'}, require-verified=${required})`, () => {
      if (seeded) seedRed();
      const before = snap(), flags = ['--json', ...(required ? ['--require-verified'] : [])];
      const check = invoke(['check', ...flags]);
      expect(check.status).toBe(2);
      expect(lastJson(check)).toMatchObject(seeded ? { status: 'red', reason: 'verify-red' } : { status: 'absent', reason: 'unverified' });
      const status = invoke(['status', ...flags]);
      expect(status.status).toBe(check.status); expect(lastJson(status)).toEqual(lastJson(check));
      expectReadOnly(before, check, status);
    });
  }
  it('T1a: plain status matches plain check', () => {
    seedRed(); const before = snap(), check = invoke(['check']), status = invoke(['status']);
    expect(status.status).toBe(check.status); expect(status.stdout).toBe(check.stdout); expect(stderrMessage(status)).toBe(stderrMessage(check));
    expectReadOnly(before, check, status);
  });
  for (const flag of ['--wait=50', '--wait', '--wait=abc']) {
    it(`T1b: status matches check with ${flag}`, () => {
      seedRed(); const before = snap(), check = invoke(['check', flag, '--json']), status = invoke(['status', flag, '--json']);
      expect(check.status).toBe(flag === '--wait=50' ? 2 : 3);
      expect(lastJson(check).reason).toBe(flag === '--wait=50' ? 'verify-red' : 'bad-wait');
      expect(status.status).toBe(check.status);
      if (flag === '--wait=50') {
        // Separate CLI processes have separate clocks; elapsed telemetry is not the verdict or message.
        const { waited: checkWait, ...checkVerdict } = lastJson(check);
        const { waited: statusWait, ...statusVerdict } = lastJson(status);
        for (const waited of [checkWait, statusWait]) {
          expect(waited).toEqual({ ms: expect.any(Number), polls: 1 });
          expect(Number.isSafeInteger(waited.ms)).toBe(true); expect(waited.ms).toBeGreaterThanOrEqual(0);
        }
        expect(statusVerdict).toEqual(checkVerdict);
      } else expect(status.stdout).toBe(check.stdout);
      expect(stderrMessage(status)).toBe(stderrMessage(check));
      expectReadOnly(before, check, status);
    });
  }
  for (const seeded of [false, true]) for (const flags of [['--json'], [], ['--dry-run', '--json']]) {
    it(`T1c: bogus refuses before writes (${seeded ? 'red' : 'absent'}, ${flags.join(' ') || 'plain'})`, () => {
      if (seeded) seedRed();
      const before = snap(), result = invoke(['bogus', ...flags]);
      expect(result.status).toBe(3);
      const detail = 'unknown subcommand "bogus"; use check (or status) for a read-only verdict';
      if (flags.includes('--json')) expect(result.stdout).toBe(JSON.stringify({ status: 'error', reason: 'unknown-subcommand', detail }) + '\n');
      else { expect(result.stdout).toBe(''); expect(result.stderr).toContain(`verify-lane: ${detail}\n`); }
      expectReadOnly(before, result);
    });
  }
  it('T1d: unknown-subcommand refusal follows parsing and precedes REPO resolution', async () => {
    const { scopedScanFiles, scanRoot } = await import('../lib/repo-scan-tests.mjs');
    for (const file of scopedScanFiles(['scripts/verify-lane.mjs'])) {
      const source = readFileSync(resolve(scanRoot(VERIFY_ROOT), file), 'utf8');
      const loop = source.indexOf('for (const a of process.argv.slice(2))');
      const parsed = source.indexOf('\n}', loop) + 2;
      const guard = source.indexOf("'unknown-subcommand'");
      expect(loop).toBeGreaterThan(0); expect(parsed).toBeGreaterThan(loop);
      expect(guard).toBeGreaterThan(parsed); expect(guard).toBeLessThan(source.indexOf('const REPO ='));
    }
  });
  for (const flag of ['--help', '-h']) {
    it(`T1e: ${flag} wins over bogus and advertises check|status`, () => {
      seedRed(); const before = snap(), result = invoke(['bogus', flag]);
      expect(result.status).toBe(0); expect(result.stdout).toContain('check|status'); expectReadOnly(before, result);
    });
  }
  it('T1f: dry-run retains precedence for status and check', () => {
    seedRed(); const before = snap(), check = invoke(['check', '--dry-run', '--json']), status = invoke(['status', '--dry-run', '--json']);
    expect(check.status).toBe(0); expect(status.status).toBe(check.status); expect(status.stdout).toBe(check.stdout);
    expectReadOnly(before, check, status);
  });
  it('T1g: bogus from an empty cwd never reads the target repo through git', () => {
    seedRed(); const before = snap(), result = invoke(['bogus', '--json'], join(scratch, 'cwd'));
    const calls = readLog(gitLog).trim().split('\n').filter(Boolean).map(JSON.parse);
    const root = realpathSync(dir);
    expect(calls.length).toBeGreaterThan(0); // tooling identity proves the witness is connected
    expect(calls.filter(call => call.cwd === root || call.cwd.startsWith(root + '/')
      || call.args.some(arg => arg.includes(dir) || arg.includes(root)))).toEqual([]);
    expect(result.status).toBe(3); expect(lastJson(result).reason).toBe('unknown-subcommand'); expectReadOnly(before, result);
  });
  it('T2: no positional still means verify', () => {
    const before = snap(), explicit = invoke(['verify', '--dry-run', '--json']), implicit = invoke(['--dry-run', '--json']);
    expect(explicit.status).toBe(0); expect(implicit.status).toBe(explicit.status); expect(implicit.stdout).toBe(explicit.stdout);
    expect(implicit.stdout + implicit.stderr).not.toContain('unknown-subcommand'); expectReadOnly(before, explicit, implicit);
  });
  it('preload exclusion: inherited NODE_OPTIONS never reaches status', () => {
    const log = join(scratch, 'preload.log'), preload = join(scratch, 'preload.cjs');
    writeFileSync(log, ''); writeFileSync(preload, `require('node:fs').appendFileSync(${JSON.stringify(log)}, 'loaded');`);
    vi.stubEnv('NODE_OPTIONS', `--require=${preload}`);
    seedRed(); const before = snap(), result = invoke(['status', '--json']);
    expect(result.status).toBe(2); expect(readLog(log)).toBe(''); expectReadOnly(before, result);
  });
});

describe('build finalGateStandards preview', () => {
  beforeEach(() => {
    const preferences = join(dir, '.git', 'platform-preferences.json');
    writeFileSync(preferences, '{}');
    vi.stubEnv('WE_PLATFORM_PREFERENCES_FILE', preferences);
  });
  const git = (...args) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { cwd: dir, encoding: 'utf8' });
  function seed() {
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ scripts: {
      'test:unit': 'exit 99', 'check:standards': 'exit 99',
    } }));
    git('add', '-A'); git('commit', '-qm', 'scripts');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  }
  function change(path) {
    mkdirSync(join(dir, path.split('/').slice(0, -1).join('/')), { recursive: true });
    writeFileSync(join(dir, path), 'fixture\n');
    if (path === 'scripts/example.mjs') writeFileSync(join(dir, 'scripts/example.test.mjs'), "import './example.mjs';\n");
  }
  function preview(finalGate, standards, extra = {}) {
    const env = { ...gateScrubbedEnv(), WE_BUILD_FINAL_GATE: finalGate,
      WE_VERIFY_STANDARDS: 'auto', WE_VERIFY_SKIP_LOCAL_FOR_CARD_ONLY: '1',
      WE_VERIFY_SELECTION: 'pr', ...extra };
    if (finalGate === undefined) delete env.WE_BUILD_FINAL_GATE;
    if (standards === undefined) delete env.WE_BUILD_FINAL_GATE_STANDARDS;
    else env.WE_BUILD_FINAL_GATE_STANDARDS = standards;
    const result = spawnSync('node', [VERIFY_LANE, '--dry-run'], { cwd: dir, env, encoding: 'utf8', timeout: 20_000 });
    expect(result.status, result.stderr).toBe(0);
    expect(existsSync(marker())).toBe(false);
    expect(existsSync(join(dir, '.git', '.lane-verify.previous'))).toBe(false);
    return JSON.parse(result.stdout);
  }
  it('standard-default full source yields related tests and a downgrade reason', () => {
    seed(); change('scripts/example.mjs');
    const gate = preview(undefined, 'always');
    expect(gate.command).toContain('npx vitest run ');
    expect(gate.command).not.toContain('npm run test:unit');
    expect(gate.reasons.join(' ')).toMatch(/full.*standard.*related/);
  });
  it('explicit full without test:unit yields related tests, never npm test', () => {
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ scripts: { test: 'exit 99' } }));
    git('add', '-A'); git('commit', '-qm', 'test-only checkout');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    change('scripts/example.mjs');
    const gate = preview('full', 'always');
    expect(gate.command).toContain('npx vitest run ');
    expect(gate.command).not.toMatch(/npm (test|run test:unit)/);
  });
  it.each(['always', 'selected'])('full is unchanged with %s', (standards) => {
    seed(); change('scripts/example.mjs');
    expect(preview('full', standards).command).toBe('npm run test:unit && npm run check:standards');
  });
  it.each([
    ['always', 'scripts/example.mjs'], ['always', 'backlog/123-card.md'],
    ['selected', 'scripts/example.mjs'], ['selected', 'backlog/123-card.md'],
  ])('related with %s on %s', (standards, path) => {
    seed(); change(path);
    const gate = preview('related', standards);
    if (standards === 'always') {
      expect(gate.command).toContain('npm run check:standards');
      if (path.startsWith('scripts/')) expect(gate.command).toContain("vitest run 'scripts/example.test.mjs' --passWithNoTests");
      else expect(gate.command).toContain(namedSuitesCommand);
      expect(gate.command).not.toContain('local gate skipped');
      expect(gate.decision.mode).toBe('shrink');
      expect(gate.standards).toMatchObject({ policy: 'always', run: true, source: 'build.finalGateStandards (env)' });
      if (path.startsWith('scripts/')) expect(gate.command).toContain('--local --files=');
    } else if (path.startsWith('backlog/')) {
      expect(gate.decision.mode).toBe('card-only-skip');
      expect(gate.command).toContain('local gate skipped');
    } else {
      expect(gate.command).not.toContain('check:standards');
      expect(gate.standards).toMatchObject({ policy: 'auto', run: false });
    }
    expect(gate.reasons.join(' ')).toContain(`build.finalGateStandards=${standards} (env)`);
  });
  it('defaults to always and reports the standard source', () => {
    seed(); change('backlog/123-card.md');
    const gate = preview('related');
    expect(gate.command).toContain('npm run check:standards');
    expect(gate.standards.source).toBe('build.finalGateStandards (standard)');
  });
  it('keeps standards when deletion leaves no related-test target', () => {
    seed(); change('backlog/123-card.md');
    git('add', '-A'); git('commit', '-qm', 'card');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    rmSync(join(dir, 'backlog/123-card.md'));
    const gate = preview('related', 'always');
    expect(gate.command).toContain('npm run check:standards');
    expect(gate.decision.targets).toEqual([]);
    expect(gate.decision.mode).toBe('shrink');
  });
  it.each(['scripts/fix.mjs', 'backlog/123-card.md'])('since-last-green keeps standards for %s', (path) => {
    seed(); change('scripts/first.mjs');
    git('add', '-A'); git('commit', '-qm', 'first change');
    const green = headSha();
    const ledgerDir = join(dir, '.git', 'preview-ledger');
    mkdirSync(ledgerDir);
    writeFileSync(join(ledgerDir, `${green}.json`), JSON.stringify({ sha: green, status: 'green' }));
    change(path);
    // The ledger selection requires a strict ancestor of HEAD, not a green at HEAD itself.
    git('add', '-A'); git('commit', '-qm', 'fix after green');
    const gate = preview('related', 'always', { WE_VERIFY_SELECTION: 'since-last-green', WE_VERIFY_GREEN_LEDGER_DIR: ledgerDir });
    expect(gate.decision.selectionMode).toMatchObject({ mode: 'since-last-green', base: green });
    expect(gate.command).toContain('npm run check:standards');
    expect(gate.decision.mode).toBe('shrink');
    expect(gate.standards).toMatchObject({ policy: 'always', run: true });
    expect(gate.decision.changedFiles).toEqual([path]);
  });
});

describe('full build gate default', () => {
  beforeEach(() => {
    const preferences = join(dir, '.git', 'platform-preferences.json');
    writeFileSync(preferences, '{}');
    vi.stubEnv('WE_PLATFORM_PREFERENCES_FILE', preferences);
  });
  it('standard full with selection opted out fails closed instead of running the whole suite', () => {
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ scripts: {
      'test:unit': `node -e "require('fs').writeFileSync('whole-unit-ran', 'yes')"`,
      'check:standards': 'exit 0',
    } }));
    const env = { ...gateScrubbedEnv(), WE_DIFF_TEST_SELECTION: '0' };
    delete env.WE_BUILD_FINAL_GATE;
    const r = spawnSync('node', [VERIFY_LANE, 'run', '--json'], { cwd: dir, encoding: 'utf8', env, timeout: 60_000 });
    expect(r.status, r.stderr).toBe(3);
    expect(r.stderr).toContain('finalGate="full" (standard)');
    expect(existsSync(join(dir, 'whole-unit-ran'))).toBe(false);
    expect(JSON.parse(r.stdout).status).toBe('selection-required');
  });

  // On a known narrow diff only explicit full replaces selection; an explicit --gate still wins.
  it.each([
    ['full', true], ['related', false], ['none', false],
  ])('finalGate=%s on a known docs diff runs the whole unit tier only when full', (finalGate, wholeUnit) => {
    const scripts = {
      'test:unit': `node -e "require('fs').writeFileSync('whole-unit-ran', 'yes')"`,
      'check:standards': `node -e "require('fs').writeFileSync('standards-ran', 'yes')" --`,
    };
    // Commit the package script fixture into the base; only notes.md belongs to the selection.
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ scripts }));
    execFileSync('git', ['add', 'package.json'], { cwd: dir });
    execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'script fixture'], { cwd: dir });
    execFileSync('git', ['branch', 'origin/main'], { cwd: dir });
    writeFileSync(join(dir, 'notes.md'), 'known narrow diff\n');
    // This empty fixture checkout has no repo-wide guard suites.
    const env = { ...gateScrubbedEnv(), ...withoutFixtureGuardsEnv(), WE_BUILD_FINAL_GATE: finalGate };
    const r = spawnSync('node', [VERIFY_LANE, 'run', '--json'], { cwd: dir, encoding: 'utf8', env, timeout: 60_000 });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stderr).toContain(`finalGate="${finalGate}" (env)`);
    expect(existsSync(join(dir, 'whole-unit-ran'))).toBe(wholeUnit);
    const explicit = spawnSync('node', [VERIFY_LANE, 'run', '--json', '--gate=npm run check:standards'], { cwd: dir, encoding: 'utf8', env, timeout: 60_000 });
    expect(explicit.status, explicit.stderr).toBe(0);
    expect(existsSync(join(dir, 'whole-unit-ran'))).toBe(wholeUnit);
  });

  // The full gate is still the DEFAULT gate: its green feeds the ledger, and the marker keeps the diff's changed files.
  it('a default verify under finalGate=full records the green ledger and the changed files, and is not an explicit gate', () => {
    const git = (...a) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { cwd: dir, encoding: 'utf8' });
    const ledgerDir = mkdtempSync(join(tmpdir(), 'green-ledger-'));
    try {
      git('update-ref', 'refs/remotes/origin/main', 'HEAD');
      writeFileSync(join(dir, 'package.json'), JSON.stringify({ scripts: {
        'test:unit': `node -e "require('fs').writeFileSync('whole-unit-ran', 'yes')"`,
        'check:standards': `node -e "require('fs').writeFileSync('standards-ran', 'yes')"`,
      } }));
      writeFileSync(join(dir, '.gitignore'), 'whole-unit-ran\nstandards-ran\n');
      mkdirSync(join(dir, 'scripts', 'lib'), { recursive: true });
      writeFileSync(join(dir, 'scripts', 'lib', 'zz-full.mjs'), 'export {};\n');
      git('add', '-A'); git('commit', '-qm', 'full gate fixture');
      const env = { ...gateScrubbedEnv(), CONVEYOR_RUNNER_LOCK_ROOT: lockRoot, WE_VERIFY_GREEN_LEDGER_DIR: ledgerDir, WE_BUILD_FINAL_GATE: 'full' };
      delete env.WE_BUILD_FINAL_GATE_STANDARDS;
      const r = spawnSync('node', [VERIFY_LANE, 'verify', '--json'], { cwd: dir, encoding: 'utf8', env, timeout: 60_000 });
      expect(JSON.parse(r.stdout.trim().split('\n').pop()), r.stderr).toMatchObject({ status: 'green' });
      expect(readFileSync(join(dir, 'whole-unit-ran'), 'utf8')).toBe('yes');
      const onDisk = JSON.parse(readFileSync(marker(), 'utf8'));
      expect(onDisk).toMatchObject({ status: 'green', sha: headSha(), suites: 'npm run test:unit && npm run check:standards' });
      expect(onDisk.phases.changedFileCount).toBe(3);
      expect(r.stderr).toContain('build.finalGate=full');
      expect(r.stderr).not.toContain('mode=explicit');
      expect(JSON.parse(readFileSync(join(ledgerDir, `${headSha()}.json`), 'utf8'))).toMatchObject({ status: 'green', suites: onDisk.suites });
      // The dispatched child receives that same command back via --gate: still the default gate, not an explicit one.
      const child = spawnSync('node', [VERIFY_LANE, 'verify', '--json', '--run-id=full-child', `--gate=${onDisk.suites}`], { cwd: dir, encoding: 'utf8', env, timeout: 60_000 });
      expect(JSON.parse(child.stdout.trim().split('\n').pop()), child.stderr).toMatchObject({ status: 'green' });
      expect(child.stderr).toMatch(/selection @ \w+ mode=full reason="build\.finalGate=full[^\n]* files=3/);
      expect(child.stderr).not.toContain('mode=explicit');
      expect(child.stderr).not.toContain('whole-gate admission');
    } finally { rmSync(ledgerDir, { recursive: true, force: true }); }
  });

  // The requester and the dispatched child can resolve different finalGate settings (own env, older lane base).
  it.each([['related', 'full', /mode=pr /], ['full', 'related', /mode=full /]])(
    'a child under finalGate=%2$s recognizes a default gate stamped under %1$s', (requester, child, mode) => {
      const git = (...a) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { cwd: dir, encoding: 'utf8' });
      writeFileSync(join(dir, 'package.json'), JSON.stringify({ scripts: { 'test:unit': 'exit 0', 'check:standards': 'exit 0' } })); // base commit carries it; an explicit full needs a real test:unit script
      git('add', 'package.json'); git('commit', '-qm', 'base scripts');
      git('update-ref', 'refs/remotes/origin/main', 'HEAD');
      mkdirSync(join(dir, 'node_modules', '.bin'), { recursive: true });
      writeFileSync(join(dir, 'node_modules', '.bin', 'vitest'), '#!/bin/sh\nexit 0\n');
      chmodSync(join(dir, 'node_modules', '.bin', 'vitest'), 0o755);
      writeFileSync(join(dir, '.gitignore'), 'node_modules/\n');
      mkdirSync(join(dir, 'scripts', 'lib'), { recursive: true });
      writeFileSync(join(dir, 'scripts', 'lib', 'zz-cross.mjs'), 'export {};\n');
      git('add', '-A'); git('commit', '-qm', 'cross-policy fixture');
      const env = (finalGate) => ({ ...gateScrubbedEnv(), CONVEYOR_RUNNER_LOCK_ROOT: lockRoot, WE_BUILD_FINAL_GATE: finalGate });
      const request = spawnSync('node', [VERIFY_LANE, 'request', '--json'], { cwd: dir, encoding: 'utf8', env: env(requester), timeout: 60_000 });
      const suites = JSON.parse(readFileSync(marker(), 'utf8')).suites;
      expect(suites, request.stderr).toBeTruthy();
      const run = spawnSync('node', [VERIFY_LANE, 'verify', '--json', '--run-id=cross-child', `--gate=${suites}`], { cwd: dir, encoding: 'utf8', env: env(child), timeout: 60_000 });
      expect(run.stderr).toMatch(new RegExp(`selection @ \\w+ ${mode.source}`));
      expect(run.stderr).not.toContain('mode=explicit');
      expect(run.stderr).not.toContain('whole-gate admission');
    });

  // PR #6769 send-back (judge sweep): a full gate stamped under an explicit finalGate=full, dispatched to a child under
  // `related` whose default selection is BLOCKED (a dependency-file diff), was refused (exit 3) before the cross-policy
  // recognition could see it is the requester's default gate. It must be recognized and run, never gate-refused.
  // Red-team round 3: a child with WE_BUILD_FINAL_GATE UNSET resolves the standard `full`, which runs related selection
  // (only a tool/env full is the whole tier). Recognition keyed on the setting's VALUE probed "full" (standard, i.e.
  // related) and explicit related, never an explicit full, so the stamped full gate was refused there too.
  function expectStampedFullGateRuns(childGate) {
    const git = (...a) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { cwd: dir, encoding: 'utf8' });
    const scripts = { 'test:unit': `node -e "require('fs').writeFileSync('whole-unit-ran', 'yes')"`, 'check:standards': 'exit 0' };
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ scripts }));
    writeFileSync(join(dir, '.gitignore'), 'whole-unit-ran\n');
    git('add', '-A'); git('commit', '-qm', 'base scripts');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    // A dependency-file change: the related default selection is blocked for this diff.
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ scripts, description: 'dependency-surface change' }));
    git('add', 'package.json'); git('commit', '-qm', 'touch package.json');
    const env = (finalGate) => {
      const e = { ...gateScrubbedEnv(), CONVEYOR_RUNNER_LOCK_ROOT: lockRoot, WE_BUILD_FINAL_GATE: finalGate, WE_DIFF_TEST_SELECTION: '0' };
      if (finalGate === null) delete e.WE_BUILD_FINAL_GATE;
      return e;
    };
    const blocked = spawnSync('node', [VERIFY_LANE, 'request', '--json'], { cwd: dir, encoding: 'utf8', env: env(childGate), timeout: 60_000 });
    expect(JSON.parse(blocked.stdout.trim().split('\n').pop()), blocked.stderr).toMatchObject({ status: 'selection-required' });
    const request = spawnSync('node', [VERIFY_LANE, 'request', '--json'], { cwd: dir, encoding: 'utf8', env: env('full'), timeout: 60_000 });
    const suites = JSON.parse(readFileSync(marker(), 'utf8')).suites;
    expect(suites, request.stderr).toBe('npm run test:unit && npm run check:standards');
    const run = spawnSync('node', [VERIFY_LANE, 'verify', '--json', '--run-id=full-under-related', `--gate=${suites}`], { cwd: dir, encoding: 'utf8', env: env(childGate), timeout: 60_000 });
    const result = JSON.parse(run.stdout.trim().split('\n').pop());
    expect(result.status, run.stderr).not.toBe('gate-refused');
    expect(result, run.stderr).toMatchObject({ status: 'green' });
    expect(readFileSync(join(dir, 'whole-unit-ran'), 'utf8')).toBe('yes');
    expect(run.stderr).toMatch(/selection @ \w+ mode=full /);
    expect(run.stderr).not.toContain('mode=explicit');
  }

  it('a full gate stamped under finalGate=full runs in a related child whose default selection is blocked', () => {
    expectStampedFullGateRuns('related');
  });

  it('a full gate stamped under finalGate=full runs in a standard (unset) child whose default selection is blocked', () => {
    expectStampedFullGateRuns(null);
  });

  // #5831 red team: a gate stamped under finalGateStandards=selected omits standards (or, on a card-only diff, is the
  // skip echo). A child under `always` — or one with the card-only skip off — must still recognize it as the default
  // gate and run it under its own policy, never the stamped command as-is.
  it.each([
    ['selected', 'always', 'scripts/lib/zz-std.mjs', '1', true, false], ['selected', 'always', 'backlog/123-card.md', '1', true, false],
    ['selected', 'always', 'backlog/123-card.md', '0', true, false], ['selected', 'selected', 'backlog/123-card.md', '0', true, false],
    ['always', 'selected', 'scripts/lib/zz-std.mjs', '1', false, false],
    ['selected', 'always', 'scripts/lib/zz-std.mjs', '1', true, true],
  ])(
    'a child under finalGateStandards=%2$s runs its own standards policy for a gate stamped under %1$s (%3$s, child skip=%4$s, requester verified=%6$s)', (requester, child, path, childSkip, standardsRun, requesterVerified = false) => {
      const git = (...a) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { cwd: dir, encoding: 'utf8' });
      git('update-ref', 'refs/remotes/origin/main', 'HEAD');
      mkdirSync(join(dir, 'node_modules', '.bin'), { recursive: true });
      writeFileSync(join(dir, 'node_modules', '.bin', 'vitest'), '#!/bin/sh\nexit 0\n');
      chmodSync(join(dir, 'node_modules', '.bin', 'vitest'), 0o755);
      writeFileSync(join(dir, 'mark-standards.cjs'), "require('fs').writeFileSync('standards-ran', 'yes');\n");
      writeFileSync(join(dir, 'package.json'), JSON.stringify({ scripts: { 'test:unit': 'exit 0', 'check:standards': 'node mark-standards.cjs' } }));
      writeFileSync(join(dir, '.gitignore'), 'node_modules/\nstandards-ran\n');
      git('add', '-A'); git('commit', '-qm', 'standards fixture');
      git('update-ref', 'refs/remotes/origin/main', 'HEAD');
      mkdirSync(join(dir, path.split('/').slice(0, -1).join('/')), { recursive: true });
      writeFileSync(join(dir, path), 'export {};\n');
      git('add', '-A'); git('commit', '-qm', 'standards policy fixture');
      const env = (standards, skip) => ({ ...gateScrubbedEnv(), CONVEYOR_RUNNER_LOCK_ROOT: lockRoot, WE_BUILD_FINAL_GATE: 'related',
        WE_BUILD_FINAL_GATE_STANDARDS: standards, WE_VERIFY_STANDARDS: 'auto', WE_VERIFY_SKIP_LOCAL_FOR_CARD_ONLY: skip, WE_VERIFY_SELECTION: 'pr' });
      const request = spawnSync('node', [VERIFY_LANE, 'request', '--json'], { cwd: dir, encoding: 'utf8', env: env(requester, '1'), timeout: 60_000 });
      expect(request.status, request.stderr).toBe(0);
      const suites = JSON.parse(readFileSync(marker(), 'utf8')).suites;
      expect(suites, request.stderr).toBeTruthy();
      if (requester === 'selected' && path.startsWith('backlog/')) {
        expect(suites).toBe(CARD_ONLY_SKIP_GATE);
      } else {
        expect(suites.startsWith(namedSuitesCommand)).toBe(true);
      }
      // The skip echo mentions check:standards; only an npm command executes it.
      expect(suites.includes('npm run check:standards')).toBe(requester === 'always');
      if (requesterVerified) {
        // A completed code-only selection can also leave a green for the same stamp without running standards.
        const warm = spawnSync('node', [VERIFY_LANE, 'verify', '--json', '--run-id=requester-child', `--gate=${suites}`], { cwd: dir, encoding: 'utf8', env: env(requester, '1'), timeout: 60_000 });
        expect(JSON.parse(warm.stdout.trim().split('\n').pop()), warm.stderr).toMatchObject({ status: 'green' });
        expect(existsSync(join(dir, 'standards-ran'))).toBe(false);
      }
      const run = spawnSync('node', [VERIFY_LANE, 'verify', '--json', '--run-id=standards-child', `--gate=${suites}`], { cwd: dir, encoding: 'utf8', env: env(child, childSkip), timeout: 60_000 });
      expect(run.stderr).not.toContain('mode=explicit');
      expect(run.stderr).not.toContain('whole-gate admission');
      const verdict = JSON.parse(run.stdout.trim().split('\n').pop());
      expect(verdict, run.stderr).toMatchObject({ status: 'green' });
      expect(verdict.reason).not.toBe('card-only-skip');
      expect(verdict.reason).not.toBe('cached');
      expect(existsSync(join(dir, 'standards-ran'))).toBe(standardsRun);
      // The completed child plan is reusable, even when its command differs from the requester's stamp.
      const repeat = spawnSync('node', [VERIFY_LANE, 'verify', '--json', '--run-id=standards-repeat', `--gate=${suites}`], { cwd: dir, encoding: 'utf8', env: env(child, childSkip), timeout: 60_000 });
      expect(JSON.parse(repeat.stdout.trim().split('\n').pop()), repeat.stderr).toMatchObject({ status: 'green', reason: 'cached' });
      if (requester === 'always' && child === 'selected') {
        // Returning to the stronger stamped policy must not reuse the child's narrower execution.
        const restored = spawnSync('node', [VERIFY_LANE, 'verify', '--json', '--run-id=standards-restored', `--gate=${suites}`], { cwd: dir, encoding: 'utf8', env: env(requester, '1'), timeout: 60_000 });
        const restoredVerdict = JSON.parse(restored.stdout.trim().split('\n').pop());
        expect(restoredVerdict, restored.stderr).toMatchObject({ status: 'green' });
        expect(restoredVerdict.reason).not.toBe('cached');
        expect(existsSync(join(dir, 'standards-ran'))).toBe(true);
      }
    });
});

describe('verify-lane — the deferred-to-ci record follows the terminal verdict (R893, PR #6674 round 2)', () => {
  const deferredFile = () => join(dir, '.git', '.lane-verify-deferred');
  const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
  function runReset() {
    try {
      const out = execFileSync('node', [VERIFY_LANE, 'reset', '--json'], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
      return JSON.parse(out.trim().split('\n').pop());
    } catch (e) { return JSON.parse(String(e.stdout).trim().split('\n').pop()); }
  }
  const killedGate = `node -e 'process.kill(process.pid, "SIGKILL")'`;

  it('a signal-killed gate writes infrastructure-failure AND the deferred record for HEAD; a later green clears it', () => {
    const killed = runVerify(killedGate);
    expect(killed.json.status).toBe('infrastructure-failure');
    expect(readJson(marker())).toMatchObject({ sha: headSha(), status: 'infrastructure-failure' });
    expect(readJson(deferredFile())).toMatchObject({ status: 'deferred-to-ci', sha: headSha(), reason: 'verify-signal' });

    expect(runVerify('true').json.status).toBe('green');
    expect(existsSync(deferredFile())).toBe(false);
  });

  it('reset removes the deferred record with the marker', () => {
    runVerify(killedGate);
    expect(existsSync(deferredFile())).toBe(true);
    expect(runReset().status).toBe('reset');
    expect(existsSync(marker())).toBe(false);
    expect(existsSync(deferredFile())).toBe(false);
  });

  it('reset with no marker (a manual rm) still removes an orphaned deferred record', () => {
    runVerify(killedGate);
    rmSync(marker());
    expect(runReset().status).toBe('noop');
    expect(existsSync(deferredFile())).toBe(false);
  });
});


describe('R913 build gate opt-in provenance', () => {
  it.each(['tool', 'env'])('explicit %s full keeps the whole unit gate', source => {
    const src = readFileSync(VERIFY_LANE, 'utf8');
    const body = src.slice(src.indexOf('function resolveBuildDefaultGate(env) {'), src.indexOf('// Preview resolves the same default'));
    const resolve = new Function('resolveBuildPolicy', 'readCheckoutScripts', 'localChangedSet', 'git',
      body + '; return resolveBuildDefaultGate({});');
    const gate = resolve(() => ({ finalGate: 'full', sources: { finalGate: source } }),
      () => ['test:unit', 'check:standards'], () => ({ changedFiles: ['scripts/x.mjs'], untrackedFiles: [] }), () => '');
    expect(gate.command).toBe('npm run test:unit && npm run check:standards');
  });
});
