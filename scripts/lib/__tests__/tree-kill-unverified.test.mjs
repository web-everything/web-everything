import { afterEach, describe, expect, it } from 'vitest';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { killProcessTree } from '../bounded-child.mjs';
import * as watchdogModule from '../tree-watchdog.mjs';
import { executeShard } from '../verify-shard-run.mjs';
import { keepAliveScript } from '../test-keepalive.mjs';

const scripts = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const watchdogUrl = pathToFileURL(join(scripts, 'lib/tree-watchdog.mjs')).href;
const roots = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

function fixture(mode = 'unreadable') {
  const root = mkdtempSync(join(tmpdir(), 'tree-kill-unverified-'));
  roots.push(root);
  for (const dir of ['bin', 'home', '.git', 'tmp']) mkdirSync(join(root, dir));
  const executable = (name, source) => {
    const path = join(root, 'bin', name);
    writeFileSync(path, `#!${process.execPath}\n${source}\n`);
    chmodSync(path, 0o755);
  };
  // These shims never inspect the host's processes, Git state, daemons or network.
  executable('ps', `
    const args = process.argv.slice(2);
    if (${JSON.stringify(mode)} === 'unreadable' || (${JSON.stringify(mode)} === 'late' && args.includes('-E'))) process.exit(1);
    if (args.includes('pgid=')) console.log('900001');
    else if (!args.includes('-E')) {
      const fs = require('node:fs');
      for (const name of ['gate.pid', 'root.pid', 'grandchild.pid']) {
        const p = ${JSON.stringify(root)} + '/' + name;
        if (fs.existsSync(p)) console.log(fs.readFileSync(p, 'utf8').trim() + ' 1 900001');
      }
      console.log('900001 1 900001');
    }
  `);
  executable('lsof', 'process.exit(1);'); // Outside this slice: lsof nonzero alone is not unverified.
  for (const name of ['gh', 'pgrep', 'launchctl']) executable(name, `throw new Error('unexpected ${name} call');`);
  executable('git', `
    const fs = require('node:fs');
    const args = process.argv.slice(2);
    while (['-c', '-C'].includes(args[0])) args.splice(0, 2);
    const command = args.shift();
    if (command === 'rev-parse') {
      console.log(args.includes('--absolute-git-dir') ? ${JSON.stringify(join(root, '.git'))}
        : args.includes('--show-toplevel') ? ${JSON.stringify(root)} : 'a'.repeat(40));
    } else if (command === 'merge-base') console.log('a'.repeat(40));
    else if (command === 'symbolic-ref' || command === 'branch') console.log('lane-fixture');
    else if (['status', 'diff', 'ls-files', 'log', 'show', 'rev-list'].includes(command)) {}
    else if (command === 'config' || command === 'remote') process.exit(1);
    else {
      fs.appendFileSync(${JSON.stringify(join(root, 'unexpected-git'))}, JSON.stringify([command, ...args]) + '\\n');
      process.exit(99);
    }
  `);
  writeFileSync(join(root, 'prefs.json'), JSON.stringify({ heavyAdmission: { remote: { enabled: false } } }));
  const env = {
    PATH: join(root, 'bin'), HOME: join(root, 'home'), TMPDIR: join(root, 'tmp'),
    WE_TOOLS_ROOT_REEXEC: root, WE_COORDINATION_ROOT: join(root, 'coord'),
    LANE_POOL_ROOT: join(root, 'pool'), CONVEYOR_RUNNER_LOCK_ROOT: join(root, 'locks'),
    WE_PLATFORM_PREFERENCES: join(root, 'prefs.json'), WE_PLATFORM_PREFERENCES_FILE: join(root, 'prefs.json'),
    WE_HEAVY_ADMISSION_CAP: '1', WE_VERIFY_PHASE_TIMEOUT_MS: '1000', WE_TELEMETRY: '0',
    WE_VERIFY_RETRY_FAILED: '0', WE_VERIFY_ISOLATED_RETRY: 'off', WE_VERIFY_REVERT_RED: 'off',
  };
  // Redirect the tool settings IO, preserving the real validation/cascade. No checkout policy is read.
  const settingsUrl = pathToFileURL(join(scripts, 'lib/verify-settings.mjs')).href;
  const original = JSON.stringify(settingsUrl + '?fixture-original');
  writeFileSync(join(root, 'verify-settings.json'), '{}');
  const replacement = `export * from ${original}; import { loadVerifySettingsFile as load } from ${original};
    export function loadVerifySettingsFile(path = ${JSON.stringify(join(root, 'verify-settings.json'))}, options) { return load(path, options); }`;
  writeFileSync(join(root, 'loader.mjs'), `export async function load(url, context, next) {
    if (url === ${JSON.stringify(pathToFileURL(resolve(scripts, '../skills-src/conveyor/verify-daemon.mjs')).href)})
      return { format: 'module', shortCircuit: true, source: "export const VERIFY_DAEMON_LEASE_KEY = 'fixture-daemon';" };
    if (url === ${JSON.stringify(settingsUrl)}) return { format: 'module', shortCircuit: true, source: ${JSON.stringify(replacement)} };
    return next(url, context);
  }`);
  writeFileSync(join(root, 'preload.mjs'), `
    import { register, syncBuiltinESMExports } from 'node:module';
    import os from 'node:os';
    import fs from 'node:fs';
    os.userInfo = () => ({ homedir: ${JSON.stringify(join(root, 'home'))}, username: 'fixture', uid: 1000, gid: 1000, shell: '/bin/sh' });
    os.homedir = () => ${JSON.stringify(join(root, 'home'))};
    const readdir = fs.readdirSync;
    fs.readdirSync = (path, ...args) => String(path) === '/proc' ? [] : readdir(path, ...args);
    const read = fs.readFileSync;
    fs.readFileSync = (path, ...args) => {
      const name = path instanceof URL ? path.pathname : String(path);
      // Fixed module resources are program inputs; mutable tool/host settings and checkout state are not.
      if (!name.startsWith(${JSON.stringify(root + '/')}) && !/\\.[cm]?js$/.test(name)
        && !name.endsWith('.contract.json') && !name.endsWith('/dispatch-routing-policy.json')
        && !name.includes('/node_modules/')) {
        throw Object.assign(new Error('fixture has no external data: ' + name), { code: 'ENOENT' });
      }
      return read(path, ...args);
    };
    syncBuiltinESMExports();
    register(${JSON.stringify(pathToFileURL(join(root, 'loader.mjs')).href)});
    // Keep the injected monotonic clock in the native worker's epoch: its eval entry has a separate realm.
    const RealDate = Date, clock = () => Math.floor(performance.timeOrigin + performance.now());
    globalThis.Date = class extends RealDate {
      constructor(...args) { super(...(args.length ? args : [clock()])); }
      static now() { return clock(); }
    };
  `);
  const run = args => {
    const result = spawnSync(process.execPath, ['--import', pathToFileURL(join(root, 'preload.mjs')).href, ...args],
      { cwd: root, env, encoding: 'utf8', timeout: 20_000, maxBuffer: 2 << 20 });
    expect(existsSync(join(root, 'unexpected-git')) && readFileSync(join(root, 'unexpected-git'), 'utf8')).toBe(false);
    expect(result.error, result.stderr).toBeUndefined();
    expect(result.signal, result.stderr).toBeNull();
    return result;
  };
  return { root, run };
}

function killFixture(options = {}) {
  const sent = [], unreadable = [];
  const result = killProcessTree(10, 'SIGKILL', {
    selfPid: 50, listProcesses: () => '10 50 77\n11 10 77',
    listMarked: () => [], listPeerHolders: () => [],
    kill: (pid, signal) => sent.push([pid, signal]),
    onUnreadable: (stage, error) => unreadable.push([stage, error]), ...options,
  });
  return { sent, unreadable, result };
}

describe('process listing evidence', () => {
  it.each(['throws', 'blank'])('tree listing that %s is reported', mode => {
    const error = new Error('ps EPERM');
    const f = killFixture({ listProcesses: () => { if (mode === 'throws') throw error; return ' \n'; } });
    expect(f.unreadable).toEqual([['tree', mode === 'throws' ? error : expect.any(Error)]]);
    expect(f.sent).toEqual([[10, 'SIGKILL']]);
    expect(f.result).toEqual([10]);
  });
  it('marked-sweep failure alone is reported', () => {
    const error = new Error('ps -E EPERM');
    const f = killFixture({ marker: 'RUN=test', listMarked: () => { throw error; } });
    expect(f.unreadable).toEqual([['marked', error]]);
    expect(f.result).toEqual([11, 10]);
  });
  it('readable listings and a throwing callback preserve kills', () => {
    expect(killFixture({ marker: 'RUN=test' })).toMatchObject({ result: [11, 10], unreadable: [] });
    const f = killFixture({ listProcesses: () => '', onUnreadable: () => { throw Error('observer'); } });
    expect(f.result).toEqual([10]);
  });
  it('lsof failure alone stays outside the unreadable ps contract', () => {
    expect(killFixture({ outputFds: [3], listPeerHolders: () => { throw Error('lsof'); } }))
      .toMatchObject({ result: [11, 10], unreadable: [] });
  });
  it('readable non-leader group is verified', () => {
    const flag = new Int32Array(new SharedArrayBuffer(8));
    watchdogModule.fireTreeKill({ pid: 10, flag, kill: { orphansOfOwnGroup: true }, selfPid: 50, ownGroup: () => 77,
      killTree: (_pid, _signal, options) => { expect(options.orphansOfGroup).toBeNull(); } });
    expect([...flag]).toEqual([2, 0]);
  });
  it('null own group marks unverified, one-word flag does not throw', () => {
    for (const words of [2, 1]) {
      const flag = new Int32Array(new SharedArrayBuffer(words * 4));
      watchdogModule.fireTreeKill({ pid: 10, flag, kill: { orphansOfOwnGroup: true }, ownGroup: () => null,
        killTree: () => {} });
      expect([...flag]).toEqual(words === 2 ? [2, 1] : [2]);
    }
  });
  it('late unreadable callback sets the second word without changing kill completion', () => {
    const flag = new Int32Array(new SharedArrayBuffer(8));
    watchdogModule.fireTreeKill({ pid: 10, flag, kill: {}, killTree: (_pid, _signal, options) => {
      options.afterTree();
      options.onUnreadable('marked', Error('late ps failure'));
    } });
    expect([...flag]).toEqual([2, 1]);
  });
});

function runWatchdog(mode, fallback = false) {
  const f = fixture(mode);
  try { return f.run(['--input-type=module', '-e', `
    import { spawn } from 'node:child_process';
    import { writeFileSync } from 'node:fs';
    import { startTreeWatchdog } from ${JSON.stringify(watchdogUrl)};
    const root = spawn(process.execPath, ['-e', ${JSON.stringify(keepAliveScript({ anchorPid: process.pid, maxLifetimeMs: 60000 }))}], { stdio: 'ignore' });
    writeFileSync('root.pid', String(root.pid));
    let watchdog;
    try {
      const fired = new Promise(resolve => {
        watchdog = startTreeWatchdog({ pid: root.pid, timeoutMs: 100, onFire: resolve,
          ${fallback ? 'moduleUrl: null,' : ''} warn: m => console.error(m) });
      });
      await fired; await watchdog.settled();
      console.log(JSON.stringify({ fired: watchdog.fired(), unverified: watchdog.treeKillUnverified() }));
    } finally {
      try { process.kill(root.pid, 'SIGKILL'); } catch (e) { if (e.code !== 'ESRCH') throw e; }
      await watchdog?.stop();
    }
  `]); } finally { killRecordedPid(f.root, 'root.pid'); }
}

function killRecordedPid(root, file) {
  const path = join(root, file);
  if (!existsSync(path)) return;
  const pid = Number(readFileSync(path, 'utf8'));
  if (!Number.isSafeInteger(pid) || pid <= 1) throw Error('invalid fixture pid');
  try { process.kill(pid, 'SIGKILL'); }
  catch (error) { if (error.code !== 'ESRCH') throw error; }
}

describe('watchdog evidence', () => {
  it('an unreadable process list marks the tree kill unverified', () => {
    const result = runWatchdog('unreadable');
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({ fired: true, unverified: true });
  });
  it('readable fake ps stays verified', () => {
    const result = runWatchdog('readable');
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({ fired: true, unverified: false });
  });
  it('main-thread fallback reports unverified', () => {
    const result = runWatchdog('unreadable', true);
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({ fired: true, unverified: true });
  });
  it('armed and cancelled watchdogs are not unverified', async () => {
    const watchdog = watchdogModule.startTreeWatchdog({ pid: 10, timeoutMs: 60000, moduleUrl: null, warn: () => {} });
    try { expect(watchdog.treeKillUnverified()).toBe(false); }
    finally { await watchdog.stop(); }
    await watchdog.settled();
    expect(watchdog.treeKillUnverified()).toBe(false);
  });
  it('a fired worker that exits before completion is unverified after settlement', () => {
    const f = fixture('readable');
    const moduleUrl = 'data:text/javascript,' + encodeURIComponent(`export function runTreeWatchdog({ flag }, port) {
      Atomics.store(flag, 0, 1); port.postMessage('fired'); port.close();
    }`);
    const result = f.run(['--input-type=module', '-e', `
      import { startTreeWatchdog } from ${JSON.stringify(watchdogUrl)};
      let hold;
      const deadline = new Promise((_, reject) => {
        hold = setTimeout(() => reject(new Error('fixture watchdog did not fire within 10000ms')), 10000);
      });
      let watchdog;
      try {
        await Promise.race([deadline, new Promise(resolve => { watchdog = startTreeWatchdog({ pid: 10, timeoutMs: 100,
          moduleUrl: ${JSON.stringify(moduleUrl)}, onFire: resolve }); })]);
        await watchdog.settled(); console.log(watchdog.treeKillUnverified());
      } finally { clearTimeout(hold); await watchdog?.stop(); }
    `]);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout.trim()).toBe('true');
  });
});

describe('infrastructure record', () => {
  it('record helper marks a timeout', () => {
    const input = Object.freeze({ reason: 'verify-timeout', phase: 'gate', ceilingMs: 1000, signal: 'SIGKILL',
      detail: 'old', outputTail: { stdout: ['gate output'] } });
    expect(watchdogModule.markTreeKillUnverified(input)).toEqual({ ...input, treeKill: 'unverified',
      detail: 'verification infrastructure failure: tree kill UNVERIFIED after the 1000ms gate-phase ceiling; the process list could not be read in full, so descendants may still be running; no test verdict. Check for leftover processes before retrying.' });
  });
  it.each(['verify-signal', 'verify-unsettled'])('record helper leaves a %s record unchanged', reason => {
    const input = Object.freeze({ reason, detail: 'unchanged' });
    expect(watchdogModule.markTreeKillUnverified(input)).toBe(input);
  });
  it('record helper leaves null unchanged', () => { expect(watchdogModule.markTreeKillUnverified(null)).toBeNull(); });
});

function runVerify(mode) {
  const f = fixture(mode);
  writeFileSync(join(f.root, 'hang.mjs'), keepAliveScript({ anchorPid: process.pid, maxLifetimeMs: 60000, prelude: `
    import { writeFileSync } from 'node:fs';
    writeFileSync('gate.pid', String(process.pid));
    console.log('gate output');
  ` }));
  try {
    const result = f.run([join(scripts, 'verify-lane.mjs'), `--gate=exec ${process.execPath} hang.mjs`, '--json', '--local']);
    expect(result.status, result.stderr + result.stdout).toBe(3);
    const json = JSON.parse(result.stdout.trim().split('\n').pop());
    const marker = JSON.parse(readFileSync(join(f.root, '.git/.lane-verify'), 'utf8'));
    expect(json.status).toBe('infrastructure-failure');
    expect(json.infrastructure.reason).toBe('verify-timeout');
    expect(marker.infrastructure).toEqual(json.infrastructure);
    expect(json.infrastructure.outputTail).toBeDefined();
    return { ...result, json, marker };
  } finally {
    killRecordedPid(f.root, 'gate.pid');
  }
}

describe('verify-lane outcome', () => {
  it('verify-lane records an unverified kill', () => {
    const result = runVerify('unreadable');
    expect(result.json.infrastructure.treeKill).toBe('unverified');
    expect(result.stderr).toMatch(/phase exceeded phaseTimeoutMs=1000 \(env\) — stopping its process tree/);
    expect(result.stderr.match(/tree kill UNVERIFIED/g)).toHaveLength(1);
    expect(result.stderr.indexOf('stopping its process tree')).toBeLessThan(result.stderr.indexOf('tree kill UNVERIFIED'));
    expect(result.stderr).not.toContain('killed its process tree');
  });
  it('verify-lane readable control', () => {
    const result = runVerify('readable');
    expect(result.json.infrastructure).not.toHaveProperty('treeKill');
    expect(result.json.infrastructure.detail).toContain('verify-lane killed the process tree');
    expect(result.stderr.match(/killed its process tree/g)).toHaveLength(1);
    expect(result.stderr).not.toContain('UNVERIFIED');
  });
  it.skipIf(process.platform !== 'darwin')('verify-lane reports a late sweep failure', () => {
    const result = runVerify('late');
    expect(result.json.infrastructure.treeKill).toBe('unverified');
    expect(result.stderr.match(/tree kill UNVERIFIED/g)).toHaveLength(1);
    expect(result.stderr).not.toContain('killed its process tree');
  });
});

describe('shard outcome', () => {
  it.each([true, false, undefined])('executeShard warns once only when unverified is %s', async unverified => {
    const f = fixture();
    const child = new EventEmitter();
    child.pid = 10; child.stdout = new EventEmitter(); child.stderr = new EventEmitter();
    const logs = [], order = [];
    let fire;
    const pending = executeShard({ command: 'fixture', args: [], cwd: f.root, env: {}, timeoutMs: 100,
      prefix: '[shard] ', log: line => logs.push(line) }, {
      spawn: () => child,
      startWatchdog: options => { fire = options.onFire; return {
        fired: () => true, settled: async () => { order.push('settled'); }, stop: async () => { order.push('stop'); },
        ...(unverified === undefined ? {} : { treeKillUnverified: () => { order.push('accessor'); return unverified; } }),
      }; },
    });
    fire(); child.emit('close', null, 'SIGKILL');
    expect(await pending).toEqual({ exitCode: 124, timedOut: true });
    if (unverified) {
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatch(/^\[shard\] .*tree kill UNVERIFIED.*descendants may still be running/);
    } else expect(logs).toEqual([]);
    if (unverified !== undefined) expect(order.indexOf('settled')).toBeLessThan(order.indexOf('accessor'));
  });
});


it('PHASE-BUDGET-1 an unverified tree kill tags budget-exceeded too', () => {
  const infrastructure={reason:'budget-exceeded',phase:'vitest',ceilingMs:2000,budgetMs:2000,needMs:60000,testCount:1,workers:null,workersApplied:null,detail:'x'};
  expect(watchdogModule.markTreeKillUnverified(infrastructure)).toEqual({...infrastructure,treeKill:'unverified',
    detail:'verification infrastructure failure: tree kill UNVERIFIED after the 2000ms sized vitest budget (1 tests); the process list could not be read in full, so descendants may still be running; no test verdict. Check for leftover processes before retrying.'});
  const signal={reason:'verify-signal'};
  expect(watchdogModule.markTreeKillUnverified(signal)).toBe(signal);
});


function sizedCliFixture({phase='vitest',nonce=true,full=true}={}) {
  const f=fixture('readable'), {root}=f;
  // All mutable inputs, process probes, settings and identity are fixture-owned.
  const git=join(root,'bin/git');
  let gitSource=readFileSync(git,'utf8');
  gitSource=gitSource.replace("else if (['status', 'diff', 'ls-files', 'log', 'show', 'rev-list'].includes(command)) {}",
    `else if(command==='ls-files' && args.includes('--cached')) process.stdout.write('a.test.mjs\\0');
     else if(command==='diff' && !args.includes('--diff-filter=D')) console.log(${JSON.stringify(full?'package.json':'source.mjs')});
     else if (['status', 'diff', 'ls-files', 'log', 'show', 'rev-list'].includes(command)) {}`);
  writeFileSync(git,gitSource);
  writeFileSync(join(root,'verify-settings.json'),JSON.stringify({phaseTimeoutMs:1800000,phaseBudgetPerTestMs:full?60000:3000,
    phaseBudgetCapMs:full?2000:7200000,selection:'pr',relatedMode:'import-only',alwaysRunTests:phase==='scan'?['guard.test.mjs']:[],
    phaseAdmission:true,retryFailed:0,isolatedRetry:'off',revertRed:'off'}));
  const saturationUrl=pathToFileURL(join(scripts,'lib/verify-ci-only.mjs')).href;
  const admissionUrl=pathToFileURL(join(scripts,'readiness/heavy-admission.mjs')).href;
  const original=join(root,'loader.mjs');
  const prior=readFileSync(original,'utf8').replace('export async function load(', 'async function originalLoad(');
  writeFileSync(original,prior+`
    export async function load(url,context,next) {
      const result=await originalLoad(url,context,next);
      if(url===${JSON.stringify(saturationUrl)}) return {...result,source:String(result.source).replace('export function hostSaturation(','function realHostSaturation(')
        +'\\nexport const hostSaturation=()=>({known:true,saturated:false});'};
      if(url===${JSON.stringify(admissionUrl)}) return {...result,source:String(result.source)
        .replace('export async function acquireSlotBlocking(','async function realAcquireSlotBlocking(')
        .replace('export function heartbeatOwnedSlot(','function realHeartbeatOwnedSlot(')
        .replace('export function releaseOwnedSlot(','function realReleaseOwnedSlot(')
        +'\\nexport const acquireSlotBlocking=async()=>({ok:true,slot:0,waitedMs:0});export const heartbeatOwnedSlot=()=>{};export const releaseOwnedSlot=()=>{};'};
      return result;
    }`);
  const preload=join(root,'preload.mjs');
  writeFileSync(preload,readFileSync(preload,'utf8')+`
    os.cpus=()=>Array.from({length:30},()=>({}));os.loadavg=()=>[0,0,0];syncBuiltinESMExports();
    delete process.env.WE_VERIFY_PHASE_TIMEOUT_MS;
    process.env.WE_HEAVY_ADMISSION_CAP='2';
    ${nonce?"process.env.WE_VERIFY_MARKER_NONCE='ab'.repeat(16);":''}
  `);
  writeFileSync(join(root,'bin/node'),`#!/bin/sh\nexec '${process.execPath.replaceAll("'","'\"'\"'")}' \"$@\"\n`,{mode:0o755});
  mkdirSync(join(root,'scripts'));
  writeFileSync(join(root,'package.json'),JSON.stringify({scripts:{'test:unit':'true','check:standards':'true'}}));
  writeFileSync(join(root,'guard.test.mjs'),'// fixture guard');
  writeFileSync(join(root,'source.mjs'),'// fixture source');
  const hang=keepAliveScript({anchorPid:process.pid,maxLifetimeMs:10000,prelude:"import {writeFileSync} from 'node:fs';writeFileSync('gate.pid',String(process.pid));console.log('stub-progress-line');"});
  writeFileSync(join(root,'scripts/check-standards.mjs'),phase==='standards'?hang:'// fixture validator');
  writeFileSync(join(root,'bin/npx'),`#!${process.execPath}\nconst {writeFileSync}=require('node:fs');writeFileSync('gate.pid',String(process.pid));
    const args=process.argv.slice(2);const guard=args.includes('guard.test.mjs');
    if(${full} && ((guard && ${JSON.stringify(phase)}==='scan') || (!guard && ${JSON.stringify(phase)}==='vitest'))) {
      ${keepAliveScript({anchorPid:process.pid,maxLifetimeMs:10000,prelude:"console.log('stub-progress-line');"})}
    } else {
      const out=args.find(a=>a.startsWith('--outputFile.json='));
      if(out)writeFileSync(out.slice('--outputFile.json='.length),JSON.stringify({testResults:[{name:process.cwd()+'/guard.test.mjs',assertionResults:[{status:'passed'}]}]}));
    }
  `,{mode:0o755});
  return f;
}
it.each(['vitest','scan','standards'])('PHASE-BUDGET-1 real CLI persists the timed-out %s call budget',phase=>{
  const f=sizedCliFixture({phase});
  const result=f.run([join(scripts,'verify-lane.mjs'),'--json']);
  expect(existsSync(join(f.root,'.git/.lane-verify')),result.stdout+'\n'+result.stderr).toBe(true);
  const marker=JSON.parse(readFileSync(join(f.root,'.git/.lane-verify'),'utf8'));
  expect(marker.phaseBudget).toMatchObject({source:'sized-capped',ms:2000,workers:15});
  expect(marker.infrastructure,result.stdout+'\n'+result.stderr).toMatchObject({reason:phase==='vitest'?'budget-exceeded':'verify-timeout',phase,ceilingMs:2000});
  if(phase==='vitest') {
    expect(marker.infrastructure).toMatchObject({budgetMs:2000,needMs:60000,testCount:1,workers:15,workersApplied:15});
    expect(marker.infrastructure.outputTail).toContain('stub-progress-line');
  } else expect(marker.infrastructure).not.toHaveProperty('budgetMs');
  expect(result.stderr).toContain('killed its process tree');expect(marker.infrastructure).not.toHaveProperty('treeKill');
},15000);
it.each([true,false])('PHASE-BUDGET-1 real CLI announces one budget before the marker nonce=%s',nonce=>{
  const f=sizedCliFixture({phase:'none',nonce,full:false});
  const result=f.run([join(scripts,'verify-lane.mjs'),'--json']);
  const line='verify-lane: vitest phase budget 1800000ms (source=flat; reason=not-full-fallback; tests=-; needMs=-; floorMs=1800000; capMs=7200000; workers=-)'+(nonce?' [nonce='+ 'ab'.repeat(16)+']':'');
  expect(result.stderr.split('\n').filter(l=>l.startsWith('verify-lane: vitest phase budget '))).toEqual([line]);
  expect(result.stderr.indexOf(line)).toBeLessThan(result.stderr.indexOf('⏱ gate execution starting'));
});
