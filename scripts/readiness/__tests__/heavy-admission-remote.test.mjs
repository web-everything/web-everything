// @vitest-environment node
/** Contract tests for the pending remote admission exports; all execution and load IO is injected. */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { execSync, spawnSync } from 'node:child_process';
import { readdirSync, mkdtempSync, mkdirSync, chmodSync, writeFileSync, existsSync, rmSync, readFileSync, utimesSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { main, decideRemote, runWithRemoteDecision, adaptLegacyRemoteResult, resolveAdmissionPolicy, loadAdmissionPolicy, formatAdmissionPolicy, heldSlots, shellQuoteWord, DEFAULT_ADMISSION_CEILING_MS, DEFAULT_FAST_RUN_TIMEOUT_MS, resolveTimeoutCancelAckWaitMs, resolveTimeoutCancelDeliveryWaitMs } from '../heavy-admission.mjs';
import { remoteHealthFile } from '../forge-remote-health.mjs';
import { DEFAULT_REMOTE_HOSTS } from '../remote-target.mjs';
import { easternTimestamp } from '../forge-exec-run.mjs';
import { heldTombstone } from '../forge-slot-markers.mjs';
import { runRemote } from '../remote-exec.mjs';
import { bindingEvidence } from './fixtures/forge-bound-git.mjs';
import { execContainerized } from '../../lib/container-exec.mjs';
import { LEASE_FILENAME } from '../../lib/lane-lease.mjs';
import { createRunFinisher } from '../forge-run-finish.mjs';
import { buildMarkerTags, HOLD_SESSION_ENV } from '../heavy-admission.mjs'; // marker tag builder round-trip (R1012)
import { markerContent, createMarkerReaper } from '../forge-slot-markers.mjs';

vi.mock('../forge-slot-markers.mjs', async original => {
  const actual = await original();
  return {...actual, heldTombstone:vi.fn(actual.heldTombstone), createMarkerReaper:vi.fn(actual.createMarkerReaper)};
});

vi.mock('../forge-run-finish.mjs', () => ({createRunFinisher: vi.fn(() => vi.fn(async () => ({finished: true})))}));

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal();
  return {...actual, mkdtempSync:vi.fn(actual.mkdtempSync), writeFileSync:vi.fn(actual.writeFileSync)};
});
vi.mock('node:child_process', async (importOriginal) => ({
  ...await importOriginal(), execSync: vi.fn(),
}));
vi.mock('../../lib/host-load.mjs', async (importOriginal) => ({
  ...await importOriginal(), hostLoadAdmission: vi.fn(() => ({ admitted: true })),
}));
vi.mock('../../lib/container-exec.mjs', async (importOriginal) => ({
  ...await importOriginal(), execContainerized: vi.fn(),
  containerCliAvailable: vi.fn(() => true), containerImageAvailable: vi.fn(() => true),
}));

// Keep this a selected run: the shell-looking text is a test-name value, not an unknown positional filter.
const argv = ['npm', 'run', 'test:unit', '--', 'a file.test.mjs', '-t', '$(must-stay-literal)'];
const remoteDefaults = { hosts:DEFAULT_REMOTE_HOSTS, enabled: true, mode: 'above-threshold', loadPerCoreThreshold: 3, clientPath: null, manifest: 'legacy',
  slotUnitsByKind:{FULL:"auto",soak:"auto",standards:"auto"},elasticSlots:{enabled:true},autoSlotUnits:3,
  maxConcurrent:8, backoffMs:120000, backoffFailures:3, maxLoadPerCore:0.8, minFreeRamPct:15, stuckMinSlots:2, stuckAgeMs:600000, stuckSignalEveryMs:600000, busyWaitMs:600000, busyBackoffMs:45000, transport:'rsync', bundle:{ mainMaxAgeMin:10 } };
const testRoots=[];
afterEach(()=>{for(const root of testRoots.splice(0))rmSync(root,{recursive:true,force:true});});
const healthyRead=async()=>({sampledAtET:(await import('../forge-exec-run.mjs')).easternTimestamp(Date.now()),
  cores:8,loadPerCore:0.1,memFreePct:90,activeRuns:0,recent:[]});
const policyFor = (remote = {}) => resolveAdmissionPolicy({
  platform: { remote: { ...remoteDefaults, enabled: true, ...remote } },
});

function expectDecision(result, remote) {
  expect(result).toEqual({ remote, reason: expect.any(String) });
  expect(result.reason.trim()).not.toBe('');
}

describe('remote enablement fails closed', () => {
  const malformed = ['false', 'true', '', ' false ', 0, 1, null, [], {}];
  it.each(['platform', 'tool'].flatMap(layer => malformed.map(value => [layer, value])))(
    'invalid %s remote.enabled=%j disables dispatch', async (layer, enabled) => {
      const f = fixture();
      const env = { LANE_POOL_ROOT: join(f.lockRoot, 'private') };
      f.policy = resolveAdmissionPolicy({
        platform: { remote: { enabled: true, mode: 'always', ...(layer === 'platform' ? { enabled } : {}) } },
        ...(layer === 'tool' ? { tool: { remote: { enabled } } } : {}), env,
      });
      expect(f.policy.settings.remote.enabled).toBe(false);
      expect(f.policy.remoteEnabledFailClosed).toBe(true);
      expect(f.policy.invalid).toContain(`${layer}.remote.enabled=${JSON.stringify(enabled)}`);
      expect(f.policy.sources['remote.enabled']).toBe(`${layer} (invalid remote.enabled; local execution required)`);
      expect(formatAdmissionPolicy(f.policy)).toContain('invalid remote.enabled; local execution required');
      expectDecision(decideRemote({ ...f, env, loadPerCore: 10 }), false);
      f.targetExec = vi.fn();
      expect(await runWithRemoteDecision({ ...f, env })).toEqual({ handled: false });
      expect(f.targetExec).not.toHaveBeenCalled();
      expect(f.remoteExec).not.toHaveBeenCalled();
      expect(f.log).toHaveBeenCalledWith(expect.stringContaining('local (remote.enabled=false'));
    });

  it.each(malformed.map(value => [value]))('private tool enablement cannot undo invalid platform remote.enabled=%j', enabled => {
    const f = fixture();
    const policy = resolveAdmissionPolicy({ platform: { remote: { enabled, mode: 'always' } },
      tool: { remote: { enabled: true } }, env: { LANE_POOL_ROOT: join(f.lockRoot, 'private') } });
    expect(policy.settings.remote.enabled).toBe(false);
    expect(policy.sources['remote.enabled']).toBe('platform (invalid remote.enabled; local execution required)');
  });

  it.each(malformed.map(value => [value]))('shared pools ignore malformed tool enablement %j', enabled => {
    const policy = resolveAdmissionPolicy({ tool: { remote: { enabled } }, env: {} });
    expect(policy.settings.remote.enabled).toBe(true);
    expect(policy.sources['remote.enabled']).toBe('standard');
    expect(policy.invalid).toEqual([]);
    expect(policy.ignored).toContainEqual(expect.stringContaining('tool.remote.enabled='));
  });

  it.each(malformed.map(value => [value]))('loaded platform remote.enabled=%j cannot ship a checkout', async enabled => {
    const f = fixture();
    const home = join(f.lockRoot, 'home');
    mkdirSync(join(home, '.claude'), { recursive: true });
    writeFileSync(join(home, '.claude', 'platform-preferences.json'),
      JSON.stringify({ heavyAdmission: { remote: { enabled, mode: 'always' } } }));
    f.policy = loadAdmissionPolicy({ home, repoRoot: f.lockRoot, env: {} });
    expect(f.policy.settings.remote.enabled).toBe(false);
    expect(f.policy.sources['remote.enabled']).toBe('platform (invalid remote.enabled; local execution required)');
    f.targetExec = vi.fn();
    expect(await runWithRemoteDecision(f)).toEqual({ handled: false });
    expect(f.targetExec).not.toHaveBeenCalled();
    expect(f.remoteExec).not.toHaveBeenCalled();
  });

  it('an empty home requires local execution despite the enabled resolver default', () => {
    const f = fixture();
    const policy = loadAdmissionPolicy({ home: join(f.lockRoot, 'empty-home'), repoRoot: f.lockRoot, env: {} });
    expect(resolveAdmissionPolicy({}).settings.remote.enabled).toBe(true);
    expect(policy.settings.remote.enabled).toBe(false);
    expect(policy.sources['remote.enabled']).toBe('platform (canonical remote.manifest unavailable; local execution required)');
  });
});

function fixture({ remote = {}, load = 4, result = { mode: 'remote', code: 0 } } = {}) {
  const root=mkdtempSync(join(process.env.TMPDIR,'admission-remote-'));testRoots.push(root);
  return {lockRoot:join(root,'heavy'),targetExec:async()=>({code:0}), readTelemetry:healthyRead,
    argv: [...argv], policy: policyFor(remote), cwd: 'fixture-checkout',
    loadPerCore: vi.fn(() => load), remoteExec: vi.fn(async () => result), log: vi.fn(),
  };
}

// New dispatch guarantees use only a temp checkout and injected host/time/IO evidence.
function dispatchFixture() {
  const cwd=mkdtempSync(join(process.env.TMPDIR,'dispatch-log-'));testRoots.push(cwd);
  writeFileSync(join(cwd,'a.test.mjs'),'export {};\n');
  let now=Date.parse('2026-11-26T20:00:00-05:00');
  return {cwd,lockRoot:join(cwd,'heavy'),env:{NODE_ENV:'test'},
    argv:['npm','run','test:unit','--','a.test.mjs'],policy:policyFor({mode:'always',maxConcurrent:1}),
    clock:()=>now,loadPerCore:()=>100,hostOverloaded:()=>false,
    sleep:vi.fn(async ms=>{now+=ms;}),targetExec:vi.fn(async()=>({code:0})),
    readCapability:vi.fn(()=>true),readTelemetry:vi.fn(async()=>({sampledAtET:easternTimestamp(now),
      cores:8,loadPerCore:0.1,memFreePct:90,activeRuns:0,recent:[]})),
    remoteExec:vi.fn(async()=>({mode:'remote',code:0})),log:vi.fn()};
}
const locationLines = log => log.mock.calls.flat().filter(line=>line.includes('location=remote'));

describe('timeout cancellation delivery', () => {
  it('rejects a malformed in-memory run identity despite a matching late command result', async () => {
    vi.useFakeTimers();
    try {
      const f=dispatchFixture(), run='r-'+'a'.repeat(32)+'\n';
      f.clock=()=>Date.now(); f.readTelemetry=healthyRead;
      f.env={NODE_ENV:'test',WE_HEAVY_TIMEOUT_CANCEL_WAIT_MS:'20',WE_HEAVY_TIMEOUT_CANCEL_DELIVERY_WAIT_MS:'10',WE_HEAVY_TIMEOUT_CANCEL_ACK_WAIT_MS:'10'};
      let ready;
      const started=new Promise(resolve=>{ready=resolve;});
      f.remoteExec.mockImplementation(({onRun,signal})=>new Promise(resolve=>{
        onRun(run);
        signal.addEventListener('abort',()=>setTimeout(()=>resolve({mode:'remote',run,code:0}),1),{once:true});
        ready();
      }));
      const pending=runWithRemoteDecision({...f,timeoutMs:10});
      await started;
      // Admission's capability probe precedes dispatch; no command may follow it locally.
      expect(f.targetExec).toHaveBeenCalledTimes(1);
      expect(f.targetExec).toHaveBeenCalledWith(expect.objectContaining({file:'ssh',args:expect.arrayContaining(['test -x /usr/local/libexec/forge-exec-run.mjs'])}));
      f.targetExec.mockClear();
      await vi.advanceTimersByTimeAsync(100);
      expect(await pending).toEqual({handled:true,exitCode:124});
      const marker=join(f.cwd,'remote','slot-0.unconfirmed');
      expect(existsSync(marker)).toBe(true);
      expect(existsSync(marker+'.run')).toBe(false);
      expect(f.targetExec).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
    } finally {vi.useRealTimers();}
  });

  it('refuses a dispatch after the delivery deadline before its expired timer runs', async () => {
    vi.useFakeTimers();
    try {
      const f=dispatchFixture(),run='r-'+'a'.repeat(32);
      let now=Date.now(),ready;
      f.clock=()=>now; f.readTelemetry=healthyRead;
      f.env={NODE_ENV:'test',WE_HEAVY_TIMEOUT_CANCEL_WAIT_MS:'20',WE_HEAVY_TIMEOUT_CANCEL_DELIVERY_WAIT_MS:'30',WE_HEAVY_TIMEOUT_CANCEL_ACK_WAIT_MS:'10'};
      const started=new Promise(resolve=>{ready=resolve;});
      f.remoteExec.mockImplementation(({onRun,cancelSignal,onCancelDispatched})=>new Promise(resolve=>{
        onRun(run);
        cancelSignal.addEventListener('abort',()=>{
          // Dispatch arrives after expiry while the delivery timer has not run.
          now+=31;
          onCancelDispatched();
          resolve({mode:'cancelled',terminated:true});
        },{once:true});
        ready();
      }));
      const pending=runWithRemoteDecision({...f,timeoutMs:10});
      await started;
      // Admission's capability probe precedes dispatch; no command may follow it locally.
      expect(f.targetExec).toHaveBeenCalledTimes(1);
      expect(f.targetExec).toHaveBeenCalledWith(expect.objectContaining({file:'ssh',args:expect.arrayContaining(['test -x /usr/local/libexec/forge-exec-run.mjs'])}));
      f.targetExec.mockClear();
      await vi.advanceTimersByTimeAsync(100);
      expect(await pending).toEqual({handled:true,exitCode:124});
      expect(existsSync(join(f.cwd,'remote','slot-0.unconfirmed'))).toBe(true);
      expect(f.targetExec).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
    } finally {vi.useRealTimers();}
  });

  it('refuses an already-settled receipt observed after the absolute acknowledgement deadline', async () => {
    vi.useFakeTimers();
    try {
      const f=dispatchFixture(),run='r-'+'a'.repeat(32);
      let now=Date.now(),ready;
      f.clock=()=>now; f.readTelemetry=healthyRead;
      f.env={NODE_ENV:'test',WE_HEAVY_TIMEOUT_CANCEL_WAIT_MS:'20',WE_HEAVY_TIMEOUT_CANCEL_DELIVERY_WAIT_MS:'30',WE_HEAVY_TIMEOUT_CANCEL_ACK_WAIT_MS:'10'};
      const started=new Promise(resolve=>{ready=resolve;});
      f.remoteExec.mockImplementation(({onRun,cancelSignal,onCancelDispatched})=>new Promise(resolve=>{
        onRun(run);
        cancelSignal.addEventListener('abort',()=>{
          onCancelDispatched();
          // Model a stalled event loop: evidence settles before the expired timer can run.
          now+=11;
          resolve({mode:'cancelled',terminated:true});
        },{once:true});
        ready();
      }));
      const pending=runWithRemoteDecision({...f,timeoutMs:10});
      await started;
      // Admission's capability probe precedes dispatch; no command may follow it locally.
      expect(f.targetExec).toHaveBeenCalledTimes(1);
      expect(f.targetExec).toHaveBeenCalledWith(expect.objectContaining({file:'ssh',args:expect.arrayContaining(['test -x /usr/local/libexec/forge-exec-run.mjs'])}));
      f.targetExec.mockClear();
      await vi.advanceTimersByTimeAsync(100);
      expect(await pending).toEqual({handled:true,exitCode:124});
      expect(existsSync(join(f.cwd,'remote','slot-0.unconfirmed'))).toBe(true);
      expect(f.targetExec).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
    } finally {vi.useRealTimers();}
  });

  it.each([
    ['sample exactly at probe start',0,0,0,'complete',false],
    ['sample before current probe',-1,0,0,'complete',false],
    ['sample one ms after probe',1,0,0,'complete',true],
    ['age minus 60000',1,-60000,0,'complete',true],
    ['age minus 60001',1,-60001,0,'complete',false],
    ['age 30000',1,30000,0,'complete',true],
    ['age 30001',1,30001,0,'complete',false],
    ['ordinary zero while active',1,0,0,'active',true],
    ['ordinary failure while active',1,0,1,'active',true],
    ['ordinary 137 while active',1,0,137,'active',true],
    ['ordinary zero with incomplete evidence',1,0,0,'incomplete',true],
    ['97 while explicitly active',1,0,97,'active',false],
    ['254 while explicitly active',1,0,254,'active',false],
    ['97 with incomplete evidence',1,0,97,'incomplete',false],
    ['254 with incomplete evidence',1,0,254,'incomplete',false],
    ['97 absent while another run is active',1,0,97,'other active',true],
    ['254 absent while another run is active',1,0,254,'other active',true],
    ['duplicate recent entries',1,0,0,'duplicate',false],
    ['malformed recent entry',1,0,0,'malformed',false],
    ['inconsistent active listing',1,0,0,'inconsistent',false],
    ['another run',1,0,0,'wrong run',false],
  ])('telemetry confirmation: %s',async (_name,offset,age,code,evidence,confirmed)=>{
    const f=dispatchFixture(),run='r-'+'a'.repeat(32),other='r-'+'b'.repeat(32);
    let now=Date.parse('2026-11-26T20:00:00-05:00'),dispatched=false;
    const startedAtET=new Date(now-1000).toISOString();
    f.clock=()=>now;
    f.readTelemetry=async()=>{
      if (!dispatched) return {sampledAtET:easternTimestamp(now),cores:8,loadPerCore:0.1,memFreePct:90,activeRuns:0,recent:[]};
      const sampledAt=now+offset;
      now=sampledAt+age;
      const entry={runId:evidence==='wrong run'?other:run,startedAtET,code};
      return {sampledAtET:new Date(sampledAt).toISOString(),
        activeRuns:['active','incomplete','other active','inconsistent'].includes(evidence)?1:0,
        ...(['active','other active','inconsistent'].includes(evidence)?{activeRunIds:evidence==='active'?[run]:evidence==='other active'?[other]:[]}:{}),
        recent:evidence==='duplicate'?[entry,entry]:evidence==='malformed'?[{...entry,code:'0'}]:[entry]};
    };
    f.remoteExec.mockImplementation(async({onRun})=>{dispatched=true;onRun(run);return {mode:'unconfirmed'};});
    expect(await runWithRemoteDecision(f)).toEqual(confirmed?{handled:false}:{handled:true,exitCode:124});
    expect(existsSync(join(f.cwd,'remote','slot-0.unconfirmed'))).toBe(!confirmed);
  });

  it('a real child writes cancel finish before wrapper exit 124 with ack wait zero', () => {
    const f=dispatchFixture(), events=join(f.cwd,'events.jsonl'), shim=join(f.cwd,'ssh-shim.mjs');
    writeFileSync(shim, `import {appendFileSync} from 'node:fs';
      let text=''; for await (const chunk of process.stdin) text+=chunk;
      JSON.parse(text);
      process.exit(1);`);
    const script=join(f.cwd,'wrapper.mjs');
    writeFileSync(script, `import {appendFileSync} from 'node:fs';
      import {runWithRemoteDecision,resolveAdmissionPolicy} from ${JSON.stringify(new URL('../heavy-admission.mjs',import.meta.url).href)};
      import {defaultExec} from ${JSON.stringify(new URL('../remote-exec.mjs',import.meta.url).href)};
      import {easternTimestamp} from ${JSON.stringify(new URL('../forge-exec-run.mjs',import.meta.url).href)};
      const root=${JSON.stringify(f.cwd)},events=${JSON.stringify(events)};
      const env={NODE_ENV:'test',WE_HEAVY_TIMEOUT_CANCEL_WAIT_MS:'0',WE_HEAVY_TIMEOUT_CANCEL_DELIVERY_WAIT_MS:'1000',WE_HEAVY_TIMEOUT_CANCEL_ACK_WAIT_MS:'0'};
      const now=Date.parse('2026-12-01T20:00:00Z');
      const result=await runWithRemoteDecision({cwd:root,lockRoot:root+'/heavy',env,clock:()=>now,timeoutMs:5,
        argv:['npx','vitest','run','fixture.test.mjs'],policy:resolveAdmissionPolicy({platform:{remote:{enabled:true,mode:'always',maxConcurrent:1}}}),
        hostOverloaded:()=>false,loadPerCore:()=>0,targetExec:async()=>({code:0}),readCapability:()=>true,log:()=>{},
        readTelemetry:async()=>({sampledAtET:easternTimestamp(now),cores:8,loadPerCore:0.1,memFreePct:90,activeRuns:0,recent:[]}),
        remoteExec:({onRun,cancelSignal,onCancelDispatched})=>new Promise(resolve=>{
          onRun('r-'+'e'.repeat(32));
          cancelSignal.addEventListener('abort',()=>{
            defaultExec({file:process.execPath,args:[${JSON.stringify(shim)}],cwd:root,input:JSON.stringify({cancel:true}),
              onInputWritten:()=>{appendFileSync(events,JSON.stringify({dispatch:true,cancel:true})+'\\n');onCancelDispatched();}}).then(()=>resolve({mode:'unconfirmed'}));
          },{once:true});
        })});
      appendFileSync(events,JSON.stringify({exit:result.exitCode})+'\\n');
      process.exit(result.exitCode);`);
    const result=spawnSync(process.execPath,[script],{cwd:f.cwd,encoding:'utf8',timeout:5000,maxBuffer:65536});
    expect(result.status,result.stderr).toBe(124);
    expect(readFileSync(events,'utf8').trim().split('\n').map(JSON.parse)).toEqual([{dispatch:true,cancel:true},{exit:124}]);
    expect(existsSync(join(f.cwd,'remote','slot-0.unconfirmed'))).toBe(true);
  });

  it.each([5,35])('retained cancellation is used only after timeout during grace: settlement at %i ms', async settleAt=>{
    vi.useFakeTimers();
    try {
      const f=dispatchFixture(); f.clock=()=>Date.now(); f.readTelemetry=healthyRead;
      f.env={NODE_ENV:'test',WE_HEAVY_TIMEOUT_CANCEL_WAIT_MS:'20',WE_HEAVY_TIMEOUT_CANCEL_DELIVERY_WAIT_MS:'100',WE_HEAVY_TIMEOUT_CANCEL_ACK_WAIT_MS:'100'};
      let ready;
      const started=new Promise(resolve=>{ready=resolve;});
      const retry=vi.fn();
      f.remoteExec.mockImplementation(({onRun,onRetryCancel,onCancelDispatched,cancelSignal})=>new Promise(resolve=>{
        onRun('r-'+'d'.repeat(32));
        setTimeout(()=>{
          retry.mockImplementation(async()=>{
            expect(cancelSignal.aborted).toBe(true);
            onCancelDispatched();
            return {mode:'cancelled',terminated:true};
          });
          onRetryCancel(retry);
          resolve({mode:'unconfirmed',reason:'ambiguous-result'});
        },settleAt);
        ready();
      }));
      const pending=runWithRemoteDecision({...f,timeoutMs:30});
      await started;
      await vi.advanceTimersByTimeAsync(250);
      expect(await pending).toEqual(settleAt===5?{handled:true,exitCode:124}:{handled:false});
      expect(retry).toHaveBeenCalledTimes(settleAt===5?0:1);
      expect(vi.getTimerCount()).toBe(0);
    } finally {vi.useRealTimers();}
  });

  it.each(['delivery','ack'])('a second signal during the %s window stops waiting and keeps the marker',async stage=>{
    vi.useFakeTimers();
    try {
      const f=dispatchFixture(); f.clock=()=>Date.now(); f.readTelemetry=healthyRead;
      f.env={NODE_ENV:'test',WE_HEAVY_TIMEOUT_CANCEL_WAIT_MS:'20',WE_HEAVY_TIMEOUT_CANCEL_DELIVERY_WAIT_MS:'100',WE_HEAVY_TIMEOUT_CANCEL_ACK_WAIT_MS:'100',WE_HEAVY_SIGNAL_CANCEL_WAIT_MS:'1000'};
      let ready;
      const started=new Promise(resolve=>{ready=resolve;});
      f.remoteExec.mockImplementation(({cancelSignal,onCancelDispatched})=>new Promise(()=>{
        cancelSignal.addEventListener('abort',()=>{if(stage==='ack')onCancelDispatched();},{once:true});ready();
      }));
      const pending=runWithRemoteDecision({...f,timeoutMs:10});
      await started; await vi.advanceTimersByTimeAsync(40);
      process.emit('SIGTERM');
      await vi.advanceTimersByTimeAsync(1);
      process.emit('SIGINT');
      expect(await pending).toEqual({handled:true,exitCode:143,signal:'SIGTERM'});
      expect(existsSync(join(f.cwd,'remote','slot-0.unconfirmed'))).toBe(true);
      expect(vi.getTimerCount()).toBe(0);
    } finally {vi.useRealTimers();}
  });

  it.each([undefined, '', ' ', '-1', '1.5', 'NaN', 'bad', '0', '999999'])('bounds acknowledgement and delivery setting %s', raw => {
    const env={WE_HEAVY_TIMEOUT_CANCEL_ACK_WAIT_MS:raw,WE_HEAVY_TIMEOUT_CANCEL_DELIVERY_WAIT_MS:raw};
    expect(resolveTimeoutCancelAckWaitMs(env)).toBe(raw==='0'?0:raw==='999999'?300000:60000);
    expect(resolveTimeoutCancelDeliveryWaitMs(env)).toBe(raw==='0'?0:raw==='999999'?60000:15000);
  });

  it.each([
    ['receipt without dispatch at 14900',null,14900,'cancelled',false],
    ['pending finish at delivery deadline',null,null,'cancelled',true],
    ['receipt after delivery deadline',null,15001,'cancelled',true],
    ['dispatch at 5000, receipt at 20000',5000,20000,'cancelled',false],
    ['receipt immediately after ack deadline',5000,65001,'cancelled',true],
    ['late command result after cancel',5000,20000,'remote',false],
    ['confirmed non-start',null,100,'not-started',false],
    ['runner cleanup taking 40 seconds',0,40000,'cancelled',false],
  ])('%s', async (_name, dispatchDelay, receiptDelay, mode, kept)=>{
    vi.useFakeTimers();
    try {
      const f=dispatchFixture(), run='r-'+'c'.repeat(32);
      f.clock=()=>Date.now(); f.readTelemetry=healthyRead;
      f.env={NODE_ENV:'test',WE_HEAVY_TIMEOUT_CANCEL_WAIT_MS:'20',WE_HEAVY_TIMEOUT_CANCEL_DELIVERY_WAIT_MS:'15000',WE_HEAVY_TIMEOUT_CANCEL_ACK_WAIT_MS:'60000'};
      let ready;
      const started=new Promise(resolve=>{ready=resolve;});
      f.remoteExec.mockImplementation(({onRun,cancelSignal,onCancelDispatched})=>new Promise(resolve=>{
        onRun(run);
        cancelSignal.addEventListener('abort',()=>{
          if (dispatchDelay!==null) setTimeout(onCancelDispatched,dispatchDelay);
          if (receiptDelay!==null) setTimeout(()=>resolve(mode==='remote'?{mode,run,code:123}:{mode,terminated:true}),receiptDelay);
        },{once:true});
        ready();
      }));
      const pending=runWithRemoteDecision({...f,timeoutMs:10});
      await Promise.race([started,pending.then(result=>{throw new Error(JSON.stringify({result,logs:f.log.mock.calls}));})]);
      await vi.advanceTimersByTimeAsync(70050);
      expect(await pending).toEqual(kept?{handled:true,exitCode:124}:mode==='remote'?{handled:true,exitCode:123,remoteResult:{mode,run,code:123}}:{handled:false});
      expect(existsSync(join(f.cwd,'remote','slot-0.unconfirmed'))).toBe(kept);
      expect(vi.getTimerCount()).toBe(0);
    } finally {vi.useRealTimers();}
  });

  it.each([true, false])('a remote timeout sends cancel after grace; acknowledged=%s', async acknowledged => {
    vi.useFakeTimers();
    try {
      const f = dispatchFixture();
      f.clock = () => Date.now();
      f.readTelemetry = healthyRead;
      f.env = {NODE_ENV:'test', WE_HEAVY_TIMEOUT_CANCEL_WAIT_MS:'20',
        WE_HEAVY_TIMEOUT_CANCEL_DELIVERY_WAIT_MS:'30', WE_HEAVY_TIMEOUT_CANCEL_ACK_WAIT_MS:'40'};
      const cancelled = vi.fn();
      let ready;
      const started = new Promise(resolve => {ready=resolve;});
      f.remoteExec.mockImplementation(({onRun, cancelSignal, onCancelDispatched}) => new Promise(resolve => {
        onRun('r-' + 'a'.repeat(32), {nonce:'b'.repeat(32),slot:'forge-exec-1'});
        ready();
        cancelSignal.addEventListener('abort', () => {
          cancelled();
          onCancelDispatched?.();
          if (acknowledged) resolve({mode:'cancelled',terminated:true});
        }, {once:true});
      }));
      const pending = runWithRemoteDecision({...f,timeoutMs:10});
      await Promise.race([started,pending.then(result=>{throw new Error(JSON.stringify({result,logs:f.log.mock.calls}));})]);
      await vi.advanceTimersByTimeAsync(29);
      expect(cancelled).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(101);
      expect(cancelled).toHaveBeenCalledTimes(1);
      expect(await pending).toEqual(acknowledged ? {handled:false} : {handled:true,exitCode:124});
      expect(existsSync(join(f.cwd,'remote','slot-0.unconfirmed'))).toBe(!acknowledged);
      expect(vi.getTimerCount()).toBe(0);
    } finally {vi.useRealTimers();}
  });
});

describe('remote dispatch location', () => {
  it('location=remote host=mesa-01 is logged exactly once, before remoteExec', async () => {
    const f=dispatchFixture(),events=[];
    f.log.mockImplementation(line=>events.push(line));
    f.remoteExec.mockImplementation(async()=>{
      events.push('dispatch');
      expect(existsSync(join(f.cwd,'remote','slot-0.unconfirmed'))).toBe(true);
      return {mode:'remote',code:0};
    });
    expect(await runWithRemoteDecision(f)).toMatchObject({handled:true,exitCode:0});
    expect(f.remoteExec).toHaveBeenCalledTimes(1);
    expect(locationLines(f.log)).toEqual(['heavy-admission: location=remote host=mesa-01\n']);
    expect(events[events.indexOf('dispatch')-1]).toBe(locationLines(f.log)[0]);
    expect(f.targetExec).toHaveBeenCalledTimes(1);
  });
  it('busy-wait re-dispatch keeps one location=remote line', async () => {
    const f=dispatchFixture();
    f.remoteExec.mockResolvedValueOnce({mode:'not-started',terminated:true,reason:'forge-busy'});
    expect(await runWithRemoteDecision(f)).toMatchObject({handled:true,exitCode:0});
    expect(f.remoteExec).toHaveBeenCalledTimes(2);
    expect(locationLines(f.log)).toEqual(['heavy-admission: location=remote host=mesa-01\n']);
  });
  it.each(['health refusal','remote-slot-unreadable','remote-full','remote-slot-held',
    'marker-unwritable','confined-local','no-healthy-remote'])(
    'no location=remote line on %s', async scenario => {
      const f=dispatchFixture(),remoteRoot=join(f.cwd,'remote');
      mkdirSync(remoteRoot);
      const actualFs=await vi.importActual('node:fs');
      let restore=()=>{};
      let reason=scenario;
      if(scenario==='health refusal') {f.readTelemetry.mockResolvedValue(null);reason='forge-unreachable';}
      if(scenario==='remote-slot-unreadable') f.policy.settings.remote.maxConcurrent=0;
      if(scenario==='remote-full') writeFileSync(join(remoteRoot,'slot-0.unconfirmed'),'{}');
      if(scenario==='remote-slot-held') {
        const actual=await vi.importActual('../forge-slot-markers.mjs');
        vi.mocked(heldTombstone).mockReturnValue(true);
        restore=()=>vi.mocked(heldTombstone).mockImplementation(actual.heldTombstone);
      }
      if(scenario==='marker-unwritable') {
        const actual=actualFs.writeFileSync;
        vi.mocked(writeFileSync).mockImplementation((file,...args)=>{
          if(String(file).endsWith('.unconfirmed')) throw Object.assign(new Error('fixture denied'),{code:'EACCES'});
          return actual(file,...args);
        });
        restore=()=>vi.mocked(writeFileSync).mockImplementation(actual);
        reason='remote-execution-marker-unwritable';
      }
      if(scenario==='confined-local') {
        vi.mocked(mkdtempSync).mockImplementation(()=>{throw Object.assign(new Error('fixture denied'),{code:'EACCES'});});
        restore=()=>vi.mocked(mkdtempSync).mockImplementation(actualFs.mkdtempSync);
      }
      if(scenario==='no-healthy-remote') {
        f.policy=policyFor({mode:'always',hosts:[{alias:'custom-runner',root:'/srv/forge-exec'}]});
        f.targetExec.mockResolvedValue({code:255});
      }
      try {
        expect(await runWithRemoteDecision(f)).toEqual({handled:false});
        expect(f.remoteExec).not.toHaveBeenCalled();
        expect(locationLines(f.log)).toEqual([]);
        expect(f.log.mock.calls.flat().join('')).toContain(reason);
      } finally {restore();}
    });
});

function expectLines(log, count, direction) {
  expect(log).toHaveBeenCalledTimes(count);
  for (const call of log.mock.calls) {
    expect(call).toHaveLength(1);
    expect(typeof call[0]).toBe('string');
    expect(call[0].trim()).not.toBe('');
  }
  expect(log.mock.calls[0][0]).toMatch(new RegExp(direction, 'i'));
}

describe('remote slot recovery across target switches', () => {
  it.each(['forge', 'retired-runner'])('reclaims all dead-client %s markers after Mesa becomes preferred', async previousHost => {
    const {easternTimestamp} = await import('../forge-exec-run.mjs');
    const f = fixture({remote: {mode: 'always', hosts: [{alias: 'mesa-01', root: '/srv/forge-exec'}]}});
    const remoteRoot = join(f.lockRoot, '..', 'remote');
    mkdirSync(remoteRoot, {recursive: true});
    const base = Date.now();
    let now = base;
    f.clock = () => (now += 10_000);
    f.targetExec = vi.fn(async () => ({code: 0}));
    f.hostOverloaded = () => true;
    f.sleep = vi.fn(async () => {});
    f.timeoutMs = 600_000;
    const reads = [];
    f.readTelemetry = async ({host}) => {
      reads.push(host);
      return {sampledAtET: easternTimestamp(now), cores: 8, loadPerCore: 0.1,
        memFreePct: 90, activeRuns: 0, recent: []};
    };
    for (let slot = 0; slot < 8; slot++) {
      const file = join(remoteRoot, `slot-${slot}.unconfirmed`);
      writeFileSync(file, markerContent({owner: `dead-${slot}`, pid: 2147483647,
        nowMs: base - 600_000, host: previousHost, run: 'r-' + String(slot).repeat(32)}));
      utimesSync(file, (base - 600_000) / 1000, (base - 600_000) / 1000);
    }
    expect(await runWithRemoteDecision(f)).toMatchObject({handled: true, exitCode: 0});
    expect(reads).toContain(previousHost);
    expect(f.remoteExec).toHaveBeenCalledTimes(1);
    expect(f.remoteExec.mock.calls[0][0].host).toBe('mesa-01');
    expect(readdirSync(remoteRoot).filter(name => name.endsWith('.unconfirmed'))).toEqual([]);
  });

  it.each(['live', 'running', 'unreachable', 'unbound', 'invalid-host', 'malformed'])(
    'recovers a mixed pool while retaining %s markers despite idle Mesa telemetry', async protection => {
      const {easternTimestamp} = await import('../forge-exec-run.mjs');
      const f = fixture({remote: {mode: 'always', hosts: [{alias: 'mesa-01', root: '/srv/forge-exec'}]}});
      const root = join(f.lockRoot, '..', 'remote'), now = Date.now();
      mkdirSync(root, {recursive: true});
      f.clock = () => now;
      f.targetExec = vi.fn(async () => ({code: 0}));
      const reads = [];
      f.readTelemetry = async ({host}) => {
        reads.push(host);
        if (host === 'forge' && protection === 'unreachable') throw new Error('fixture unavailable');
        const activeRunIds = host === 'forge' && protection === 'running'
          ? Array.from({length: 4}, (_, slot) => 'r-' + String(slot).repeat(32)) : [];
        return {sampledAtET: easternTimestamp(now), cores: 8, loadPerCore: 0.1, memFreePct: 90,
          activeRuns: activeRunIds.length, activeRunIds, recent: []};
      };
      for (let slot = 0; slot < 8; slot++) {
        const file = join(root, `slot-${slot}.unconfirmed`), protectedSlot = slot < 4;
        const host = protectedSlot ? protection === 'unbound' ? undefined
          : protection === 'invalid-host' ? '--bad\nhost' : 'forge' : 'retired-runner';
        writeFileSync(file, protectedSlot && protection === 'malformed' ? '{broken'
          : markerContent({owner: `dead-${slot}`, pid: protectedSlot && protection === 'live' ? process.pid : 2147483647,
            nowMs: now - 600_000, host, run: 'r-' + String(slot).repeat(32)}));
        utimesSync(file, (now - 600_000) / 1000, (now - 600_000) / 1000);
        const st = statSync(file);
        writeFileSync(file + '.dead', JSON.stringify({key: `slot-${slot}.unconfirmed:${st.ino}:${st.mtimeMs}`, at: now - 120_000}));
      }
      expect(await runWithRemoteDecision(f)).toMatchObject({handled: true, exitCode: 0});
      expect(f.remoteExec).toHaveBeenCalledTimes(1);
      expect(readdirSync(root).filter(name => name.endsWith('.unconfirmed')).sort())
        .toEqual([0, 1, 2, 3].map(slot => `slot-${slot}.unconfirmed`));
      expect(reads).toContain('retired-runner');
      expect(reads).not.toContain('--bad\nhost');
      if (['live', 'unbound', 'invalid-host', 'malformed'].includes(protection)) expect(reads).not.toContain('forge');
    },
  );

  it('finishes a settled Forge run on Forge when Mesa owns the new dispatch', async () => {
    const {easternTimestamp} = await import('../forge-exec-run.mjs');
    const f = fixture({remote: {mode: 'always', maxConcurrent: 1, hosts: [{alias: 'mesa-01', root: '/srv/forge-exec'}]}});
    const root = join(f.lockRoot, '..', 'remote'), now = Date.now(), run = 'r-' + 'b'.repeat(32), nonce = 'e'.repeat(32);
    mkdirSync(root, {recursive: true});
    const file = join(root, 'slot-0.unconfirmed');
    writeFileSync(file, markerContent({owner: 'dead', pid: 2147483647, nowMs: now - 600_000, host: 'forge', run}));
    utimesSync(file, (now - 600_000) / 1000, (now - 600_000) / 1000);
    const st = statSync(file);
    writeFileSync(file + '.dead', JSON.stringify({key: `slot-0.unconfirmed:${st.ino}:${st.mtimeMs}`, at: now - 120_000}));
    writeFileSync(file + '.run', JSON.stringify({owner: 'dead', run, nonce, slot: 'forge-exec-2'}));
    f.clock = () => now;
    f.targetExec = vi.fn(async () => ({code: 0}));
    f.readTelemetry = async ({host}) => ({sampledAtET: easternTimestamp(now), cores: 8, loadPerCore: 0.1, memFreePct: 90,
      activeRuns: host === 'forge' ? 1 : 0, activeRunIds: host === 'forge' ? [run] : [],
      recent: host === 'forge' ? [{runId: run, code: 97, startedAtET: easternTimestamp(now - 500_000), stageMs: {install: 0, run: 0}}] : []});
    const finish = vi.fn(async () => ({finished: true}));
    const mesaFinish = vi.fn(async () => ({finished: true}));
    vi.mocked(createRunFinisher).mockReturnValueOnce(mesaFinish).mockReturnValueOnce(finish);
    expect(await runWithRemoteDecision(f)).toMatchObject({handled: true, exitCode: 0});
    expect(createRunFinisher).toHaveBeenLastCalledWith({host: 'forge'});
    expect(finish).toHaveBeenCalledWith({run, nonce});
    expect(mesaFinish).not.toHaveBeenCalled();
    expect(f.remoteExec.mock.calls[0][0].host).toBe('mesa-01');
  });
});

function expectFallback(log, reason) {
  expectLines(log, 3, 'remote');
  expect(log.mock.calls[2][0]).toMatch(/fallback/i);
  if (reason) expect(log.mock.calls[2][0]).toContain(reason);
  else expect(log.mock.calls[2][0].replace(/fallback/gi, '').replace(/[^a-z0-9]/gi, '')).not.toBe('');
}

describe('R1017 remote marker provenance and nonce plumbing', () => {
  function multiUnitFixture() {
    const f = fixture({remote: {mode: 'always', slotUnitsByKind: {FULL: 2, soak: 'auto', standards: 'auto'}}});
    f.cwd = mkdtempSync(join(process.env.TMPDIR, 'marker-provenance-')); testRoots.push(f.cwd);
    f.argv = ['npm', 'run', 'test:unit'];
    f.env = {WE_HEAVY_SESSION: 'fixture-session', WE_HEAVY_SIGNAL_CANCEL_WAIT_MS: '200'};
    mkdirSync(join(f.cwd, '.git'));
    writeFileSync(join(f.cwd, '.git', LEASE_FILENAME), JSON.stringify({lane: 14, session: 'lease-session', pr: 1017}));
    return {...f, remoteRoot: join(f.lockRoot, '..', 'remote')};
  }
  it.each([undefined, 'forge-exec', 'forge-exec-2'])('persists nonce, slot %s and trace tags for the primary and every extra unit marker, then removes sidecars', async slot => {
    const f = multiUnitFixture(), nonce = 'a'.repeat(32), run = 'r-' + 'b'.repeat(32);
    let files;
    f.remoteExec = vi.fn(async options => {
      options.onRun(run, {nonce, slot});
      files = readdirSync(f.remoteRoot).filter(name => name.endsWith('.unconfirmed'));
      expect(files).toHaveLength(2);
      for (const name of files) {
        const file = join(f.remoteRoot, name), marker = JSON.parse(readFileSync(file, 'utf8'));
        expect(marker).toMatchObject({pid: process.pid, caller: {kind: 'FULL', session: 'fixture-session', ppid: process.ppid, cmd: 'npm'}, lane: 14, pr: 1017});
        expect(JSON.parse(readFileSync(file + '.run', 'utf8'))).toEqual({owner: marker.owner, run, nonce, ...(slot !== undefined ? {slot} : {})});
        expect(statSync(file + '.run').mode & 0o777).toBe(0o600);
      }
      return {mode: 'remote', code: 0};
    });
    expect(await runWithRemoteDecision(f)).toMatchObject({handled: true, exitCode: 0});
    for (const name of files) {
      expect(existsSync(join(f.remoteRoot, name))).toBe(false);
      expect(existsSync(join(f.remoteRoot, name + '.run'))).toBe(false);
    }
  });
  it.each(['SIGTERM', 'SIGINT', 'SIGHUP'])('writes synchronous .exit evidence for every outstanding marker on %s', async signal => {
    const f = multiUnitFixture();
    f.remoteExec = vi.fn(async () => {
      process.emit(signal);
      const files = readdirSync(f.remoteRoot).filter(name => name.endsWith('.unconfirmed'));
      expect(files).toHaveLength(2);
      for (const name of files) {
        const marker = JSON.parse(readFileSync(join(f.remoteRoot, name), 'utf8'));
        expect(JSON.parse(readFileSync(join(f.remoteRoot, name + '.exit'), 'utf8'))).toMatchObject({owner: marker.owner, signal, code: expect.any(Number), at: expect.any(Number)});
      }
      return {mode: 'unconfirmed'};
    });
    expect(await runWithRemoteDecision(f)).toMatchObject({handled: true, signal});
    expect(readdirSync(f.remoteRoot).filter(name => name.endsWith('.exit'))).toHaveLength(2);
  });
  it('uses PR environment provenance when no lease PR is known and omits unknown lane', async () => {
    const f = fixture();
    f.env = {PR_NUMBER: '1017'};
    f.remoteExec = vi.fn(async () => {
      const marker = JSON.parse(readFileSync(join(f.lockRoot, '..', 'remote', 'slot-0.unconfirmed'), 'utf8'));
      expect(marker.pr).toBe(1017);
      expect(marker).not.toHaveProperty('lane');
      expect(marker.caller).not.toHaveProperty('session');
      return {mode: 'remote', code: 0};
    });
    expect(await runWithRemoteDecision(f)).toMatchObject({handled: true, exitCode: 0});
  });
  it('wires the finish transport into admission reaping for an old cancelled active run', async () => {
    const f = fixture({remote: {maxConcurrent: 1}}), root = join(f.lockRoot, '..', 'remote'), run = 'r-' + 'c'.repeat(32), nonce = 'd'.repeat(32);
    const {easternTimestamp} = await import('../forge-exec-run.mjs');
    const {createMarkerReaper: realCreateMarkerReaper} = await vi.importActual('../forge-slot-markers.mjs');
    // This wiring case owns a Forge marker; target-switch recovery is covered separately.
    f.host = 'forge';
    f.cwd = join(f.lockRoot, '..');
    f.env = {NODE_ENV: 'test'};
    f.hostOverloaded = () => false;
    let now = Date.parse('2026-11-26T20:00:00-05:00');
    f.clock = () => now;
    f.sleep = vi.fn(async () => { now += 10_000; });
    const deadPid = 424242;
    vi.mocked(createMarkerReaper).mockImplementationOnce(options => realCreateMarkerReaper({
      ...options, liveness: pid => pid === deadPid ? 'dead' : 'unknown',
    }));
    mkdirSync(root, {recursive: true});
    const file = join(root, 'slot-0.unconfirmed');
    writeFileSync(file, JSON.stringify({v: 1, host: 'forge', owner: 'dead', pid: deadPid, at: now - 600_000}));
    utimesSync(file, (now - 600_000) / 1000, (now - 600_000) / 1000);
    const st = statSync(file);
    writeFileSync(file + '.run', JSON.stringify({owner: 'dead', run, nonce, slot: 'forge-exec-2'}));
    writeFileSync(file + '.dead', JSON.stringify({key: `slot-0.unconfirmed:${st.ino}:${st.mtimeMs}`, at: now - 120_000}));
    f.readTelemetry = async () => ({cores: 8, loadPerCore: 0.1, memFreePct: 90, sampledAtET: easternTimestamp(now), activeRuns: 1, activeRunIds: [run],
      recent: [{runId: run, code: f.sleep.mock.calls.length ? 97 : null, startedAtET: easternTimestamp(now - 500_000), stageMs: {install: 0, run: 0}}]});
    const finish = vi.fn(async () => ({finished: true}));
    vi.mocked(createRunFinisher).mockReturnValueOnce(finish);
    expect(await runWithRemoteDecision(f)).toMatchObject({handled: true, exitCode: 0});
    expect(createRunFinisher).toHaveBeenLastCalledWith({host: 'forge'});
    expect(finish).toHaveBeenCalledTimes(1);
    expect(finish).toHaveBeenCalledWith({run, nonce});
    expect(f.log.mock.calls.some(([line]) => line.includes("finished on owner's behalf"))).toBe(true);
    expect(f.sleep).toHaveBeenCalledTimes(1);
    expect(f.remoteExec).toHaveBeenCalledTimes(1);
  });
});

describe('remote admission policy', () => {
  it.each([
    'invalid-diff-coverage-base',
    'diff-coverage-base-unavailable',
    'coverage-report-not-portable',
  ])('runs locally after the adapter confirms pre-execution coverage fallback %s', async (reason) => {
    const root = mkdtempSync(join(process.env.TMPDIR, 'coverage-fallback-'));
    testRoots.push(root);
    const pool = join(root, 'pool');
    const lockRoot = join(pool, '.admission', 'heavy');
    const remoteRoot = join(pool, '.admission', 'remote');
    mkdirSync(pool);
    mkdirSync(join(root, '.claude'));
    const preferences = join(root, '.claude', 'platform-preferences.json');
    writeFileSync(preferences, JSON.stringify({ heavyAdmission: {
      remote: { enabled: true, mode: 'always' }, fastScale: { maxSlots: 1 },
    } }));
    const exited = new Error('test exit');
    const exit = vi.spyOn(process, 'exit').mockImplementation(() => { throw exited; });
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    for (const [key, value] of Object.entries({ LANE_POOL_ROOT: pool, WE_PLATFORM_PREFERENCES: preferences,
      CI: '', WE_HEAVY_ADMISSION: 'on', WE_HEAVY_ADMISSION_HELD: '', WE_FORGE_GATE_DISPATCH: '',
      WE_HEAVY_ADMISSION_CONTAINER: '', WE_HEAVY_ADMISSION_CONTAINER_NODE_MODULES: '',
      WE_HEAVY_ADMISSION_RUN_WAIT_MS: '0', WE_VERIFY_REMOTE_REPORT: join(root, 'verify-report.jsonl') })) vi.stubEnv(key, value);
    const remoteExec = vi.fn(async () => adaptLegacyRemoteResult({ mode: 'fallback', reason }));
    vi.mocked(execSync).mockImplementation(() => {
      expect(heldSlots({ lockRoot, cap: 2, fastSlots: 1 })).toHaveLength(1);
      expect(heldSlots({ lockRoot: remoteRoot, cap: 8 })).toHaveLength(0);
      expect(existsSync(join(remoteRoot, 'slot-0.unconfirmed'))).toBe(false);
      throw Object.assign(new Error('local command exit'), { status: 17 });
    });
    try {
      await expect(main(['run', `--repo=${root}`, '--', ...argv], { home: root, remoteExec, targetExec:async()=>({code:0}), readTelemetry: healthyRead }))
        .rejects.toBe(exited);
      expect(remoteExec).toHaveBeenCalledTimes(1);
      expect(execSync).toHaveBeenCalledTimes(1);
      expect(execSync).toHaveBeenCalledWith(argv.map(shellQuoteWord).join(' '), expect.objectContaining({
        cwd: root, env: expect.objectContaining({ WE_HEAVY_ADMISSION_HELD: '1' }),
      }));
      expect(exit).toHaveBeenCalledWith(17);
      expect(JSON.parse(readFileSync(join(root, 'verify-report.jsonl'), 'utf8'))).toEqual({ location: 'local-fallback', exitCode: 17 });
      expect(stderr).toHaveBeenCalledWith(expect.stringContaining(`fallback: ${reason}`));
      expect(heldSlots({ lockRoot, cap: 2, fastSlots: 1 })).toHaveLength(0);
    } finally {
      vi.mocked(execSync).mockReset(); exit.mockRestore(); stderr.mockRestore(); vi.unstubAllEnvs();
    }
  });

  it.each([
    ['unsupported standards', ['npm','run','check:standards','--','--unknown']],
    ['serial retry local-only by design', ['npx','vitest','run','scripts/example.test.mjs','--maxWorkers=1','--minWorkers=1','--no-file-parallelism']],
  ])('runs %s locally with a reason and no remote staging',async(_name,command)=>{
    const root=mkdtempSync(join(process.env.TMPDIR,'standards-fallback-')),pool=join(root,'pool');mkdirSync(pool);
    mkdirSync(join(root,'.claude'));
    const preferences=join(root,'.claude','platform-preferences.json');
    writeFileSync(preferences,JSON.stringify({heavyAdmission:{remote:{enabled:true,mode:'always'}}}));
    const exited=new Error('test exit'),transport=vi.fn(),stage=vi.fn();
    const exit=vi.spyOn(process,'exit').mockImplementation(()=>{throw exited;});
    const stderr=vi.spyOn(process.stderr,'write').mockImplementation(()=>true);
    for(const [key,value] of Object.entries({LANE_POOL_ROOT:pool,WE_PLATFORM_PREFERENCES:preferences,
      CI:'',WE_HEAVY_ADMISSION:'on',WE_HEAVY_ADMISSION_HELD:'1',WE_FORGE_GATE_DISPATCH:'1',
      WE_HEAVY_ADMISSION_CONTAINER:'',WE_HEAVY_ADMISSION_CONTAINER_NODE_MODULES:'',
      WE_VERIFY_REMOTE_REPORT:join(root,'verify-report.jsonl')}))vi.stubEnv(key,value);
    vi.mocked(execSync).mockImplementation(()=>{throw Object.assign(new Error('local command exit'),{status:17});});
    try {
      await expect(main(['run',`--repo=${root}`,'--',...command],{
        home:root, targetExec:async()=>({code:0}), readTelemetry:healthyRead,
        remoteExec:async options=>adaptLegacyRemoteResult(await runRemote({...options,exec:transport,fs:{mkdtemp:stage}})),
      })).rejects.toBe(exited);
      expect(execSync).toHaveBeenCalledTimes(1);
      expect(execSync).toHaveBeenCalledWith(command.map(shellQuoteWord).join(' '),expect.objectContaining({cwd:root}));
      expect(exit).toHaveBeenCalledWith(17);
      expect(JSON.parse(readFileSync(join(root, 'verify-report.jsonl'), 'utf8'))).toEqual({ location: 'local-fallback', exitCode: 17 });
      expect(stderr).toHaveBeenCalledWith(expect.stringContaining('command-not-allowed'));
      expect(stderr).toHaveBeenCalledWith(expect.stringContaining('falling back to local admission'));
      expect(vi.mocked(execSync).mock.calls[0][1].env).not.toHaveProperty('WE_FORGE_GATE_DISPATCH');
      expect(transport).not.toHaveBeenCalled();expect(stage).not.toHaveBeenCalled();
    }finally{
      vi.mocked(execSync).mockReset();exit.mockRestore();stderr.mockRestore();vi.unstubAllEnvs();
      rmSync(root,{recursive:true,force:true});
    }
  });
  it('ignores conflicting tool remote settings on the shared pool', () => {
    const remote = { enabled: true, mode: 'always', loadPerCoreThreshold: 5, clientPath: null };
    const policy = resolveAdmissionPolicy({
      platform: { remote }, tool: { remote: { enabled: false, mode: 'above-threshold', loadPerCoreThreshold: 99, clientPath: 'ignored' } }, env: {},
    });
    expect(policy.settings.remote).toEqual({...remoteDefaults,...remote});
    for (const leaf of Object.keys(remote)) {
      expect(policy.sources[`remote.${leaf}`]).toBe('platform');
      expect(policy.ignored).toContainEqual(expect.stringContaining(`tool.remote.${leaf}=`));
    }
  });

  it.each([
    {env:{},command:argv,expected:argv},
    {env:{WE_HEAVY_ADMISSION_HELD:'1',WE_FORGE_GATE_DISPATCH:'1'},command:argv,expected:argv},
    {env:{WE_HEAVY_ADMISSION_HELD:'1',WE_FORGE_GATE_DISPATCH:'1'},command:['node','scripts/check-standards.mjs','--local','--files=a.mjs'],expected:['npm','run','check:standards','--','--local','--files=a.mjs']},
    // Forge accepts the gate options (R314): the remote argv carries them unchanged.
    {env:{WE_HEAVY_ADMISSION_HELD:'1',WE_FORGE_GATE_DISPATCH:'1'},command:['vitest','run','a.test.mjs','--reporter=dot','--passWithNoTests','--testTimeout=15000','--hookTimeout=30000'],expected:['npm','run','test:unit','--','a.test.mjs','--reporter=dot','--passWithNoTests','--testTimeout=15000','--hookTimeout=30000']},
    {env:{WE_HEAVY_ADMISSION_HELD:'1',WE_FORGE_GATE_DISPATCH:'1'},command:['vitest','run','a.test.mjs','--testTimeout=15000','--testTimeout=15000'],expected:['npm','run','test:unit','--','a.test.mjs','--testTimeout=15000','--testTimeout=15000']},
    {env:{WE_HEAVY_ADMISSION_HELD:'1',WE_FORGE_GATE_DISPATCH:'1'},command:['vitest','run','--config','vitest.integration.config.ts','a.test.mjs','--passWithNoTests'],expected:['npm','run','test:integration:vitest','--','a.test.mjs','--passWithNoTests']},
    {env:{},command:['vitest','run','a.test.mjs','--passWithNoTests'],expected:['npm','run','test:unit','--','a.test.mjs','--passWithNoTests']},
    {env:{},command:['vitest','run','--config','vitest.integration.config.ts','a.test.mjs'],expected:['npm','run','test:integration:vitest','--','a.test.mjs']},
    {env:{},command:['vitest','run','--config','vitest.integration.config.ts'],expected:['npm','run','test:integration:vitest']},
    {env:{},command:['vitest','run','--coverage','a.test.mjs'],expected:['npm','run','test:coverage','--','a.test.mjs']},
    {env:{},command:['vitest','run','--coverage'],expected:['npm','run','test:coverage']},
    {env:{},command:['vitest','run','a.test.mjs'],expected:['npm','run','test:unit','--','a.test.mjs']},
    {env:{},command:['vitest','run'],expected:['npm','run','test:unit']},
    {env:{},command:['vitest','list'],expected:['vitest','list']},
  ])('main run dispatches a direct command or explicitly designated Mac verify gate remotely: %j', async ({env:gateEnv,command,expected}) => {
    const root = mkdtempSync(join(tmpdir(), 'remote-main-'));
    const pool = join(root, 'pool');
    mkdirSync(pool);
    mkdirSync(join(root, '.claude'));
    const prefs = join(root, '.claude', 'platform-preferences.json');
    writeFileSync(prefs, JSON.stringify({ heavyAdmission: { remote: { enabled: true, mode: 'always' } } }));
    const exited = new Error('test exit');
    const exit = vi.spyOn(process, 'exit').mockImplementation(() => { throw exited; });
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    for (const [key, value] of Object.entries({ LANE_POOL_ROOT: pool, WE_PLATFORM_PREFERENCES: prefs,
      CI: '', WE_HEAVY_ADMISSION: 'on', WE_HEAVY_ADMISSION_HELD: '', WE_HEAVY_ADMISSION_CONTAINER: '', WE_HEAVY_ADMISSION_CONTAINER_NODE_MODULES: '', WE_VERIFY_REMOTE_REPORT: join(root, 'verify-report.jsonl'),...gateEnv })) vi.stubEnv(key, value);
    try {
      const remoteExec = vi.fn(async () => ({ mode: 'remote', code: 23, run: 'run-123456' }));
      await expect(main(['run', `--repo=${root}`, '--', ...command], { home: root, remoteExec, targetExec:async()=>({code:0}), readTelemetry:healthyRead })).rejects.toBe(exited);
      expect(remoteExec).toHaveBeenCalledWith(expect.objectContaining({ argv:expected, cwd: root, signal: expect.any(AbortSignal) }));
      expect(exit).toHaveBeenCalledWith(23);
      expect(JSON.parse(readFileSync(join(root, 'verify-report.jsonl'), 'utf8'))).toEqual({ location: 'remote', receiptId: 'run-123456', exitCode: 23 });
      // R501: a remote success leaves only the forgeShare record and its admission-wait row in the heavy root
      expect(existsSync(join(pool, '.admission','heavy','slot-0'))).toBe(false);
      expect(readdirSync(join(pool, '.admission','heavy')).sort()).toEqual(['remote-runs.jsonl', 'waits.jsonl']);
      expect(heldSlots({lockRoot:join(pool,'.admission','remote'),cap:8})).toHaveLength(0);
    } finally { exit.mockRestore(); stderr.mockRestore(); vi.unstubAllEnvs(); rmSync(root, { recursive: true, force: true }); }
  });
  it('defaults to enabled, above-threshold, threshold 3, with standard sources', () => {
    const policy = resolveAdmissionPolicy({});
    expect(policy.settings.remote).toEqual(remoteDefaults);
    expect(policy.sources).toMatchObject({
      'remote.enabled': 'standard',
      'remote.mode': 'standard',
      'remote.loadPerCoreThreshold': 'standard',
    });
    expect(policy.invalid).toEqual([]);
  });

  it.each([
    ['CI with Forge gate handoff', {CI:'true',WE_HEAVY_ADMISSION_HELD:'1',WE_FORGE_GATE_DISPATCH:'1'}, [], true, false, true],
    ['admission off with Forge gate handoff', {WE_HEAVY_ADMISSION:'off',WE_HEAVY_ADMISSION_HELD:'1',WE_FORGE_GATE_DISPATCH:'1'}, [], true, false, true],
    ['CI bypass without Forge gate handoff', { CI: 'true' }, [], true, false, false],
    ['WE_HEAVY_ADMISSION=off bypass', { WE_HEAVY_ADMISSION: 'off' }, [], true, false, false],
    ['--container', {}, ['--container'], true, true, false],
    ['WE_HEAVY_ADMISSION_HELD=1', { WE_HEAVY_ADMISSION_HELD: '1' }, [], true, false, false],
    ['WE_HEAVY_ADMISSION_HELD set to another truthy value', { WE_HEAVY_ADMISSION_HELD: 'true' }, [], true, true, false],
    ['platform remote.enabled=false', {}, [], false, true, false],
    ['remote.* env vars cannot enable remote', {
      'remote.enabled': 'true', 'remote.mode': 'always',
      WE_HEAVY_ADMISSION_REMOTE_ENABLED: 'true', WE_HEAVY_ADMISSION_REMOTE_MODE: 'always',
    }, [], false, true, false],
  ])('main run keeps %s local with the expected slot and execution report', async (_name, env, flags, enableRemote, acquiresSlot, reportsLocalCompletion) => {
    const root = mkdtempSync(join(tmpdir(), 'remote-main-local-'));
    const pool = join(root, 'pool');
    const lockRoot = join(pool, '.admission', 'heavy');
    mkdirSync(pool);
    mkdirSync(join(root, '.claude'));
    const prefs = join(root, '.claude', 'platform-preferences.json');
    writeFileSync(prefs, JSON.stringify({ heavyAdmission: {
      remote: enableRemote ? { enabled: true, mode: 'always' } : {enabled:false},
      fastScale: { maxSlots: 1 },
    } }));
    const exited = new Error('test exit');
    const exit = vi.spyOn(process, 'exit').mockImplementation(() => { throw exited; });
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    for (const [key, value] of Object.entries({ LANE_POOL_ROOT: pool, WE_PLATFORM_PREFERENCES: prefs,
      CI: '', WE_HEAVY_ADMISSION: 'on', WE_HEAVY_ADMISSION_HELD: '', WE_FORGE_GATE_DISPATCH: '', WE_HEAVY_ADMISSION_CONTAINER: '',
      WE_HEAVY_ADMISSION_CONTAINER_NODE_MODULES: '', WE_HEAVY_ADMISSION_RUN_WAIT_MS: '0', WE_VERIFY_REMOTE_REPORT: join(root, 'verify-report.jsonl'), ...env })) vi.stubEnv(key, value);
    const localExec = flags.includes('--container') ? execContainerized : execSync;
    vi.mocked(localExec).mockImplementation(() => {
      expect(heldSlots({ lockRoot, cap: 2, fastSlots: 1 })).toHaveLength(acquiresSlot ? 1 : 0);
      throw Object.assign(new Error('local command exit'), { status: 17 });
    });
    try {
      const remoteExec = vi.fn(async () => ({ mode: 'remote', code: 23, run: 'run-123456' }));
      await expect(main(['run', `--repo=${root}`, ...flags, '--', ...argv], { home: root, remoteExec, targetExec:async()=>({code:0}), readTelemetry:healthyRead })).rejects.toBe(exited);
      expect(remoteExec).not.toHaveBeenCalled();
      expect(localExec).toHaveBeenCalledTimes(1);
      expect(localExec).toHaveBeenCalledWith(argv.map(shellQuoteWord).join(' '), expect.objectContaining({
        cwd: root, env: expect.objectContaining({ WE_HEAVY_ADMISSION_HELD: '1' }),
      }));
      expect(localExec.mock.calls[0][1].env).not.toHaveProperty('WE_FORGE_GATE_DISPATCH');
      expect(exit).toHaveBeenCalledWith(17);
      // A consumed Forge handoff must preserve the first local verdict even on a bypass.
      if (reportsLocalCompletion) {
        expect(JSON.parse(readFileSync(join(root, 'verify-report.jsonl'), 'utf8')))
          .toEqual({ location: 'local-fallback', exitCode: 17 });
      } else {
        expect(existsSync(join(root, 'verify-report.jsonl'))).toBe(false);
      }
      expect(heldSlots({ lockRoot, cap: 2, fastSlots: 1 })).toHaveLength(0);
      if (!enableRemote) expect(stderr).toHaveBeenCalledWith(expect.stringContaining('remote.enabled=false (platform)'));
    } finally {
      vi.mocked(execSync).mockReset(); vi.mocked(execContainerized).mockReset();
      exit.mockRestore(); stderr.mockRestore(); vi.unstubAllEnvs(); rmSync(root, { recursive: true, force: true });
    }
  });
  it('resolves valid platform remote settings and their provenance', () => {
    const remote = { enabled: true, mode: 'always', loadPerCoreThreshold: 5, clientPath: null };
    const policy = policyFor(remote);
    expect(policy.settings.remote).toEqual({...remoteDefaults,...remote});
    expect(policy.sources).toMatchObject({
      'remote.enabled': 'platform',
      'remote.mode': 'platform',
      'remote.loadPerCoreThreshold': 'platform',
    });
    expect(policy.invalid).toEqual([]);
  });

  it('rejects bogus mode and negative threshold into invalid and keeps defaults', () => {
    const policy = resolveAdmissionPolicy({
      platform: { remote: { mode: 'bogus', loadPerCoreThreshold: -1 } },
    });
    expect(policy.settings.remote).toEqual(remoteDefaults);
    expect(policy.sources).toMatchObject({
      'remote.mode': 'standard', 'remote.loadPerCoreThreshold': 'standard',
    });
    expect(policy.invalid).toEqual(expect.arrayContaining([
      expect.stringContaining('platform.remote.mode'),
      expect.stringContaining('platform.remote.loadPerCoreThreshold'),
    ]));
  });
});

describe('decideRemote', () => {
  it.each([
    ['below threshold -> local', {}, 2.9, false],
    ['at threshold -> local', {}, 3, false],
    ['above -> remote', {}, 3.1, true],
    ['disabled -> local', { enabled: false }, 100, false],
    ['disabled always -> local', { enabled: false, mode: 'always' }, 100, false],
    ['always -> remote', { mode: 'always' }, 0, true],
    ['custom threshold below -> local', { loadPerCoreThreshold: 5 }, 4, false],
    ['custom threshold above -> remote', { loadPerCoreThreshold: 1 }, 2, true],
  ])('%s', (_name, remote, loadPerCore, expected) => {
    expectDecision(decideRemote({ policy: policyFor(remote), loadPerCore, argv }), expected);
  });

  it.each([NaN, Infinity, -Infinity, undefined, null, '4', {}, []])(
    'unreadable load %j -> local with load-unreadable reason', (loadPerCore) => {
      const result = decideRemote({ policy: policyFor(), loadPerCore, argv });
      expectDecision(result, false);
      expect(result.reason).toContain('load-unreadable');
    },
  );
});

describe('adaptLegacyRemoteResult', () => {
  it.each([
    'command-not-allowed',
    'invalid-parameters',
    'forge-unreachable',
    'copy-failed',
    'ignored-test-file',
    'invalid-diff-coverage-base',
    'diff-coverage-base-unavailable',
    'coverage-report-not-portable',
    'unsupported-sibling-dependency',
    'sibling-missing',
    'sibling-not-git',
    'sibling-dirty',
    'sibling-unsafe',
  ])('maps %s to a confirmed non-start only at the adapter boundary', async (reason) => {
    const legacy = { mode: 'fallback', reason };
    const adapted = adaptLegacyRemoteResult(legacy);
    expect(adapted).toEqual({ mode: 'not-started', terminated: true, reason });
    expect(legacy).toEqual({ mode: 'fallback', reason });
    expect(await runWithRemoteDecision(fixture({ result: adapted }))).toEqual({ handled: false });
    expect(await runWithRemoteDecision(fixture({ result: legacy }))).toEqual({ handled: true, exitCode: 124 });
  });

  it.each(['ambiguous-result', 'unknown-reason', 'requires-git-worktree', undefined])('preserves unsafe fallback reason %s and refuses local rerun', async (reason) => {
    const legacy = { mode: 'fallback', reason };
    expect(adaptLegacyRemoteResult(legacy)).toBe(legacy);
    expect(await runWithRemoteDecision(fixture({ result: adaptLegacyRemoteResult(legacy) })))
      .toEqual({ handled: true, exitCode: 124 });
  });

  it('passes remote completion through unchanged', () => {
    const result = { mode: 'remote', code: 23 };
    expect(adaptLegacyRemoteResult(result)).toBe(result);
  });

  it.each([null, undefined, { mode: 'unknown', reason: 'command-not-allowed' }])('passes malformed results through unchanged: %j', (result) => {
    expect(adaptLegacyRemoteResult(result)).toBe(result);
  });

  it('uses the adapter in the default remote executor for an ineligible command', async () => {
    const f = fixture({});
    expect(await runWithRemoteDecision({ ...f, argv: ['node', 'ineligible.mjs'], remoteExec: undefined }))
      .toEqual({ handled: false });
    expectLines(f.log,4,'remote');
    expect(f.log.mock.calls[2][0]).toMatch(/heavy-admission: client .* sha256=[a-f0-9]{64}/);
    expect(f.log.mock.calls[3][0]).toContain('command-not-allowed');
  });
});

describe('runWithRemoteDecision', () => {
  it('remote is enabled by default above the load threshold and dispatches mesa-01', async () => {
    const f = dispatchFixture();
    expect(await runWithRemoteDecision({ ...f, policy: resolveAdmissionPolicy({}) })).toMatchObject({ handled: true, exitCode: 0 });
    expect(f.remoteExec).toHaveBeenCalledTimes(1);
    expect(f.remoteExec).toHaveBeenCalledWith(expect.objectContaining({host:'mesa-01'}));
  });
  it.each([
    ['below threshold -> local', {}, 2.9],
    ['at threshold -> local', {}, 3],
    ['disabled -> local', { enabled: false }, 100],
    ['unreadable load -> local', {}, NaN],
  ])('%s without calling remoteExec', async (_name, remote, load) => {
    const f = fixture({ remote, load });
    expect(await runWithRemoteDecision(f)).toEqual({ handled: false });
    expect(f.remoteExec).not.toHaveBeenCalled();
    expectLines(f.log, 1, 'local');
    if (Number.isNaN(load)) expect(f.log.mock.calls[0][0]).toContain('load-unreadable');
  });

  it.each([
    ['above -> remote', {}, 4, 0],
    ['always -> remote', { mode: 'always' }, 0, 0],
    ['nonzero remote code stays handled', {}, 4, 7],
  ])('%s and passes the exact argv and cwd through', async (_name, remote, load, code) => {
    const f = fixture({ remote, load, result: { mode: 'remote', code } });
    const originalArgv = [...f.argv];
    expect(await runWithRemoteDecision(f)).toEqual({ handled: true, exitCode: code, remoteResult: { mode: 'remote', code } });
    expect(f.loadPerCore).toHaveBeenCalledTimes(1);
    expect(f.remoteExec).toHaveBeenCalledTimes(1);
    expect(f.remoteExec).toHaveBeenCalledWith(expect.objectContaining({ argv: originalArgv, cwd: f.cwd }));
    expect(f.remoteExec.mock.calls[0][0].argv).toBe(f.argv);
    expect(f.argv).toEqual(originalArgv);
    expectLines(f.log, 2, 'remote');
  });

  it('keeps an opaque positional filter FULL while passing its literal argv unchanged', async () => {
    const f = fixture();
    f.argv = ['npm', 'run', 'test:unit', '--', 'a file.test.mjs', '$(must-stay-literal)'];
    const originalArgv = [...f.argv];
    const remoteRoot = join(f.lockRoot, '..', 'remote');
    f.remoteExec.mockImplementation(async ({ argv, slotUnits }) => {
      expect(argv).toBe(f.argv);
      expect(argv).toEqual(originalArgv);
      expect(slotUnits).toBe(3);
      expect(readdirSync(remoteRoot).filter(n => n.endsWith('.unconfirmed')).sort())
        .toEqual(['slot-0.unconfirmed', 'slot-1.unconfirmed', 'slot-2.unconfirmed']);
      return { mode: 'remote', code: 0 };
    });
    expect(await runWithRemoteDecision(f)).toMatchObject({ handled: true, exitCode: 0 });
    expect(f.remoteExec).toHaveBeenCalledTimes(1);
    expect(f.argv).toEqual(originalArgv);
    expectLines(f.log, 3, 'remote');
    expect(f.log.mock.calls[1][0]).toContain('remote.slotUnits=3');
    expect(readdirSync(remoteRoot).filter(n => n.endsWith('.unconfirmed'))).toEqual([]);
    expect(heldSlots({ lockRoot: remoteRoot, cap: 8 })).toEqual([]);
  });

  it.each([0, 254])('accepts remote completion at valid exit boundary %s', async code => {
    expect(await runWithRemoteDecision(fixture({result:{mode:'remote', code}})))
      .toEqual({handled:true, exitCode:code, remoteResult: { mode: 'remote', code }});
  });

  it.each([-1, 255, 999, 1.5, NaN, Infinity, '0', undefined])
  ('refuses local rerun for invalid remote exit code %s', async code => {
    const f = fixture({result:{mode:'remote', code}});
    expect(await runWithRemoteDecision(f)).toEqual({handled:true, exitCode:124});
    expect(f.log).toHaveBeenCalledWith(expect.stringContaining('refusing local rerun'));
  });

  it.each([undefined, true])('legacy fallback refuses local rerun even with terminated=%s', async (terminated) => {
    const reason = 'remote receipt unavailable';
    const f = fixture({ result: { mode: 'fallback', reason, terminated } });
    expect(await runWithRemoteDecision(f)).toEqual({ handled: true, exitCode: 124 });
    expect(f.remoteExec).toHaveBeenCalledTimes(1);
    expect(f.log.mock.calls[2][0]).toContain(reason);
    expect(f.log.mock.calls[2][0]).toContain('refusing local rerun');
  });

  it.each(['not-started','cancelled'].flatMap(mode=>
    ['copy-failed'].map(reason=>[mode,reason])))
  ('records exactly one structured fallback for %s / %s', async (mode, reason) => {
    const f = fixture({result:{mode,terminated:true,reason,detail:'fixture-file.mjs'}});
    const now = Date.now();
    expect(await runWithRemoteDecision({...f,env:{},clock:()=>now})).toEqual({handled:false});
    const lines = readFileSync(join(f.lockRoot,'remote-fallbacks.jsonl'),'utf8').trim().split('\n');
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0])).toEqual({ts:new Date(now).toISOString(),reason,
      detail:'fixture-file.mjs',lane:'fixture-checkout',kind:'files',
      pid:process.pid,ppid:process.ppid,sandbox:null});
  });

  it.each(['EPERM', 'EACCES', 'EROFS'])('falls back confined-local on probe %s before health or remote dispatch', async code => {
    const f = fixture();
    const remoteRoot = join(f.lockRoot, '..', 'remote');
    const readTelemetry = vi.fn(healthyRead);
    vi.mocked(mkdtempSync).mockImplementationOnce(() => {throw Object.assign(new Error('denied'), {code});});
    expect(await runWithRemoteDecision({...f, readTelemetry, env:{}})).toEqual({handled:false});
    expect(readTelemetry).not.toHaveBeenCalled();
    expect(f.remoteExec).not.toHaveBeenCalled();
    expect(readdirSync(remoteRoot)).toEqual([]);
    expect(f.log).toHaveBeenLastCalledWith(expect.stringContaining('(confined-local)'));
    const row = JSON.parse(readFileSync(join(f.lockRoot, 'remote-fallbacks.jsonl'), 'utf8').trim());
    expect(row).toMatchObject({reason:'confined-local', detail:`${code} remote`,
      pid:process.pid, ppid:process.ppid, sandbox:null});
  });

  it.each(['EPERM','EACCES','EROFS'])('custom list: confinement %s falls back confined-local before any breaker, probe or telemetry', async code => {
    const f=fixture({remote:{mode:'always',manifest:'legacy',hosts:[
      {alias:'mesa-01',root:'/srv/forge-exec'},{alias:'forge',root:'/srv/forge-exec'}]}});
    const cwd=join(f.lockRoot,'..'),remoteRoot=join(cwd,'remote');
    const now=Date.parse('2026-11-26T20:00:00-05:00');
    const targetExec=vi.fn(async()=>({code:0})),readTelemetry=vi.fn(healthyRead),readCapability=vi.fn(()=>true),onDecision=vi.fn();
    vi.mocked(mkdtempSync).mockImplementationOnce(()=>{throw Object.assign(new Error('denied'),{code});});
    expect(await runWithRemoteDecision({...f,cwd,clock:()=>now,env:{},hostOverloaded:()=>false,
      targetExec,readTelemetry,readCapability,onDecision})).toEqual({handled:false});
    expect(targetExec).not.toHaveBeenCalled();
    expect(readTelemetry).not.toHaveBeenCalled();
    expect(readCapability).not.toHaveBeenCalled();
    expect(f.remoteExec).not.toHaveBeenCalled();
    expect(readdirSync(remoteRoot)).toEqual([]);
    expect(onDecision).toHaveBeenCalledTimes(1); expect(onDecision).toHaveBeenCalledWith(expect.objectContaining({remote:true}));
    expect(f.log).toHaveBeenLastCalledWith(expect.stringContaining('(confined-local)'));
    const rows=readFileSync(join(f.lockRoot,'remote-fallbacks.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
    expect(rows).toEqual([expect.objectContaining({reason:'confined-local',detail:`${code} remote`})]);
  });

  it('lets a non-permission probe error fall through to normal remote health and execution', async () => {
    const f = fixture();
    const readTelemetry = vi.fn(healthyRead);
    vi.mocked(mkdtempSync).mockImplementationOnce(() => {throw Object.assign(new Error('race'), {code:'ENOENT'});});
    expect(await runWithRemoteDecision({...f, readTelemetry})).toEqual({handled:true, exitCode:0,
      remoteResult:{mode:'remote', code:0}});
    expect(readTelemetry).toHaveBeenCalledTimes(1);
    expect(f.remoteExec).toHaveBeenCalledTimes(1);
    expect(readdirSync(join(f.lockRoot, '..', 'remote')).some(name => name.startsWith('.write-probe-'))).toBe(false);
  });

  it.skipIf(process.getuid?.() === 0).each([false, true])(
    'falls back confined-local without dispatch or health writes for an unwritable remote root (existing health: %s)',
    async existingHealth => {
      const f = fixture();
      const remoteRoot = join(f.lockRoot, '..', 'remote');
      const { remoteHealthFile } = await import('../forge-remote-health.mjs');
      const healthFile = remoteHealthFile(remoteRoot);
      const original = 'existing health evidence must remain byte-identical\n';
      mkdirSync(remoteRoot, { recursive: true });
      if (existingHealth) writeFileSync(healthFile, original);
      const before = readdirSync(remoteRoot);
      const readTelemetry = vi.fn(healthyRead);
      chmodSync(remoteRoot, 0o500);
      try {
        expect(await runWithRemoteDecision({...f, readTelemetry, env:{CODEX_SANDBOX:'seatbelt'}}))
          .toEqual({handled:false});
        expect(f.remoteExec).not.toHaveBeenCalled();
        expect(readTelemetry).not.toHaveBeenCalled();
        expect(readdirSync(remoteRoot)).toEqual(before);
        if (existingHealth) expect(readFileSync(healthFile, 'utf8')).toBe(original);
        else expect(existsSync(healthFile)).toBe(false);
        expect(f.log).toHaveBeenLastCalledWith(expect.stringContaining('(confined-local)'));
        const rows = readFileSync(join(f.lockRoot, 'remote-fallbacks.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({reason:'confined-local', detail:expect.stringMatching(/^(EPERM|EACCES|EROFS) remote$/),
          lane:'fixture-checkout', pid:process.pid, ppid:process.ppid, sandbox:{CODEX_SANDBOX:'seatbelt'}});
      } finally {
        chmodSync(remoteRoot, 0o700);
      }
    },
  );

  it('bounds and sanitizes only the named sandbox evidence, including oversized input', async () => {
    const f = fixture({result:{mode:'not-started',terminated:true,reason:'copy-failed'}});
    const env = {CODEX_SANDBOX:'seatbelt\n\x1b' + 'x'.repeat(1000),
      CODEX_SANDBOX_NETWORK_DISABLED:'1', SANDBOX_RUNTIME:'runtime\u2028name', SECRET:'must not appear'};
    expect(await runWithRemoteDecision({...f, env})).toEqual({handled:false});
    const row = JSON.parse(readFileSync(join(f.lockRoot, 'remote-fallbacks.jsonl'), 'utf8').trim());
    expect(row.sandbox).toEqual({CODEX_SANDBOX:('seatbelt??' + 'x'.repeat(1000)).slice(0,256),
      CODEX_SANDBOX_NETWORK_DISABLED:'1', SANDBOX_RUNTIME:'runtime?name'});
    expect(row).toMatchObject({pid:process.pid, ppid:process.ppid});
  });

  it('records health refusals without dispatching remotely', async () => {
    const f = fixture();
    expect(await runWithRemoteDecision({...f,readTelemetry:async()=>null})).toEqual({handled:false});
    expect(f.remoteExec).not.toHaveBeenCalled();
    const rows = readFileSync(join(f.lockRoot,'remote-fallbacks.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({reason:expect.any(String),detail:expect.any(String),lane:'fixture-checkout',kind:'files'});
  });

  it('bounds fallback log growth and tolerates an unwritable log', async () => {
    const f = fixture({result:{mode:'not-started',terminated:true,reason:'copy-failed',detail:'x'.repeat(20000)}});
    mkdirSync(f.lockRoot,{recursive:true});
    const file = join(f.lockRoot,'remote-fallbacks.jsonl');
    writeFileSync(file,'x'.repeat(2*1024*1024));
    expect(await runWithRemoteDecision(f)).toEqual({handled:false});
    expect(statSync(file).size).toBeLessThanOrEqual(1024*1024);
    const last = JSON.parse(readFileSync(file,'utf8').trim().split('\n').at(-1));
    expect(last.detail.length).toBeLessThanOrEqual(4096);
    rmSync(file); mkdirSync(file);
    expect(await runWithRemoteDecision(f)).toEqual({handled:false});
  });

  it.each(['not-started', 'cancelled'])('%s with terminated=true falls back to local admission', async (mode) => {
    const reason = 'remote termination confirmed';
    const f = fixture({ result: { mode, terminated: true, reason } });
    expect(await runWithRemoteDecision(f)).toEqual({ handled: false });
    expect(f.remoteExec).toHaveBeenCalledTimes(1);
    expectFallback(f.log, reason);
  });

  it.each([
    ['fixtures/link','fixtures/link'],
    ['fixtures/unsafe\n\x1b\tlink','fixtures/unsafe???link'],
    ['x'.repeat(100),'x'.repeat(80)],
  ])('logs the sanitized and bounded refusal detail %j before local admission', async (detail,display) => {
    const f=fixture({result:{mode:'not-started',terminated:true,reason:'unshipped-symlink',detail}});
    expect(await runWithRemoteDecision(f)).toEqual({handled:false});
    expect(f.remoteExec).toHaveBeenCalledTimes(1);
    expect(f.log).toHaveBeenLastCalledWith(`heavy-admission: remote failed (fallback: unshipped-symlink (${display})) - falling back to local admission\n`);
  });

  it.each(['ignored-test-file', 'future-client-prelaunch-refusal'])('runs locally for confirmed non-start with arbitrary reason %s', async reason => {
    const f = fixture({result:{mode:'not-started', terminated:true, reason}});
    expect(await runWithRemoteDecision(f)).toEqual({handled:false});
    expect(f.remoteExec).toHaveBeenCalledTimes(1);
    expectFallback(f.log, reason);
    expect(f.log.mock.calls.some(([line]) => line.includes('exit 124'))).toBe(false);
  });

  // PR 6589 red team: a confirmed copy-failed non-start that lands just before the run timeout must not be lost to a
  // slow post-copy health refresh racing that timeout. No health read may follow the execution; the marker and the
  // reservation are released and local fallback is permitted.
  it('keeps a confirmed copy-failed termination when it lands near the run timeout (no post-copy health read)', async () => {
    const f = fixture();
    const remoteRoot = join(f.lockRoot, '..', 'remote');
    let now = Date.now();
    let execDone = false;
    let readsAfterExec = 0;
    f.readTelemetry = async () => {
      if (execDone) { readsAfterExec++; await new Promise(resolve => setTimeout(resolve, 1500)); }
      return healthyRead();
    };
    f.remoteExec = vi.fn(async () => {
      await new Promise(resolve => setTimeout(resolve, 1200));
      now += 10_050; // past the 10 s health cache, so any post-copy refresh would read Forge again
      execDone = true;
      return { mode: 'not-started', terminated: true, reason: 'copy-failed' };
    });
    const outcome = await runWithRemoteDecision({ ...f, clock: () => now, timeoutMs: 2000 });
    expect(outcome).toEqual({ handled: false });
    expect(f.remoteExec).toHaveBeenCalledTimes(1);
    expect(readsAfterExec).toBe(0);
    expect(existsSync(join(remoteRoot, 'slot-0.unconfirmed'))).toBe(false);
    expect(heldSlots({ lockRoot: remoteRoot, cap: 8 })).toHaveLength(0);
    expect(f.log.mock.calls.some(([line]) => line.includes('exit 124') || line.includes('unconfirmed'))).toBe(false);
    const rows = readFileSync(join(f.lockRoot, 'remote-fallbacks.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ reason: 'copy-failed' });
  }, 15_000);

  describe.each(['not-started', 'cancelled'])('%s', (mode) => {
    it.each([undefined, false, 1, 'true'])('without terminated=true refuses local rerun: %s', async (terminated) => {
      const f = fixture({ result: { mode, terminated } });
      expect(await runWithRemoteDecision(f)).toEqual({ handled: true, exitCode: 124 });
      expect(f.remoteExec).toHaveBeenCalledTimes(1);
      expect(f.log.mock.calls[2][0]).toContain('refusing local rerun');
    });
  });

  describe.each(['ssh disconnect', 'invalid receipt', 'run throws', 'finish throws'])('%s', (scenario) => {
    it('ambiguous runRemote receipt refuses local rerun', async () => {
      const cwd = mkdtempSync(join(tmpdir(), 'remote-ambiguous-'));
      const files = ['package-lock.json', 'a.test.mjs'];
      writeFileSync(join(cwd, files[0]), '{"lockfileVersion":3,"packages":{}}\n');
      writeFileSync(join(cwd, files[1]), 'fixture');
      let request;
      const actions = [];
      const exec = vi.fn(async (call) => {
        const binding = bindingEvidence(call);
        if (binding) return binding;
        if (call.file === 'git' && call.args.includes('-i')) return { code: 0, stdout: Buffer.alloc(0) };
        if (call.file === 'git' && call.args.includes('--stage')) return { code: 0, stdout: Buffer.alloc(0) };
        if (call.file === 'rsync') return { code: 0, stdout: '' };
        if (call.file === 'ssh') {
          const action = call.args.at(-1).split(' ').at(-1);
          actions.push(action);
          if (action === 'true') return { code: 0, stdout: '' };
          if (action === 'bases') return { code: 254, stdout: '' };
          if (action === 'prepare') return { code: 0, stdout: JSON.stringify({ run: 'r-' + JSON.parse(call.input).nonce }) };
          if (action === 'run') {
            request = JSON.parse(call.input);
            if (scenario === 'run throws') throw new Error('run transport lost');
            return { code: scenario === 'ssh disconnect' ? 255 : 0, stdout: '' };
          }
          if (action === 'finish') {
            if (scenario === 'finish throws') throw new Error('finish transport lost');
            if (scenario !== 'invalid receipt') return { code: 255, stdout: '' };
            const { v, nonce, run, inputDigest, argvDigest, lock, manifestDigest } = request;
            // Otherwise valid receipt, but its exit status disagrees with the run.
            return { code: 0, stdout: JSON.stringify({ v, nonce, run, inputDigest, argvDigest, lock, manifestDigest, phase: 'test', code: 7 }) };
          }
        }
        throw new Error(`Unexpected exec call: ${call.file}`);
      });
      const local = vi.fn();
      const log = vi.fn();
      try {
        const result = await runWithRemoteDecision({
          argv: ['npm', 'run', 'test:unit', '--', 'a.test.mjs'], cwd, env: {},
          lockRoot:join(cwd,'heavy'),targetExec:async()=>({code:0}), readTelemetry:healthyRead,
          policy: policyFor({ mode: 'always' }), loadPerCore: () => 0, log,
          remoteExec: (options) => runRemote({ ...options, exec, listFiles: async () => files }),
        });
        if (!result.handled) local();
        expect(actions).toEqual(['true', 'bases', 'prepare', 'run', 'finish']);
        expect(actions.filter(action=>action==='run')).toHaveLength(1);
        expect(locationLines(log)).toHaveLength(1);
        expect(result).toEqual({ handled: true, exitCode: 124 });
        expect(local).not.toHaveBeenCalled();
        expect(log.mock.calls[3][0]).toContain('ambiguous-result');
        expect(log.mock.calls[3][0]).toContain('refusing local rerun');
      } finally { rmSync(cwd, { recursive: true, force: true }); }
    });
  });
  it('remoteExec throws -> refuses local rerun with the error reason', async () => {
    const f = fixture();
    f.remoteExec.mockRejectedValue(new Error('injected transport failure'));
    expect(await runWithRemoteDecision(f)).toEqual({ handled: true, exitCode: 124 });
    expect(f.remoteExec).toHaveBeenCalledTimes(1);
    expect(locationLines(f.log)).toHaveLength(1);
    expect(f.log.mock.calls[2][0]).toContain('injected transport failure');
    expect(f.log.mock.calls[2][0]).toContain('refusing local rerun');
  });

  it('a remoteExec pending until confirmed cancellation times out and falls back to local admission', async () => {
    const f = fixture();
    f.remoteExec.mockImplementation(({ signal }) => new Promise((resolve) => {
      signal.addEventListener('abort', () => resolve({ mode: 'cancelled', terminated: true }), { once: true });
    }));
    expect(await runWithRemoteDecision({ ...f, timeoutMs: 20 })).toEqual({ handled: false });
    expect(f.remoteExec).toHaveBeenCalledTimes(1);
    expectLines(f.log, 4, 'remote');
    expect(f.log.mock.calls[3][0]).toBe('heavy-admission: remote failed (remote-timeout) - falling back to local admission\n');
  });

  it.each([
    ['cancelled', 5000], ['cancelled', 18000],
    ['telemetry', 5000], ['telemetry', 18000], ['remote', 5000], ['remote', 18000], ['remote', 60000], ['remote', 170000], ['cancelled', 60000], ['remote-telemetry', 5000], ['inflight', 180000],
  ])('files timeout waits for %s after %i ms without releasing a live run', async (completion, delay) => {
    vi.useFakeTimers();
    try {
      const f = fixture();
      const run = 'r-' + 'd'.repeat(32);
      const startedAt = Date.now(), timeoutMs = DEFAULT_FAST_RUN_TIMEOUT_MS;
      let dispatched = false;
      f.readTelemetry = vi.fn(async () => {
        if (!dispatched) return healthyRead();
        vi.setSystemTime(Date.now() + 1); // fresh sample strictly after this probe began
        return {sampledAtET: new Date().toISOString(), activeRuns: 1, activeRunIds: [run],
          recent: [{runId: run, startedAtET: new Date(startedAt).toISOString(),
            code: ['telemetry', 'remote-telemetry'].includes(completion) && Date.now() >= startedAt + timeoutMs + delay ? 0 : null}]};
      });
      f.remoteExec.mockImplementation(({onRun, signal}) => new Promise(resolve => {
        dispatched = true;
        onRun(run);
        if (completion === 'cancelled' || completion.startsWith('remote')) signal.addEventListener('abort', () => {
          setTimeout(() => resolve(completion.startsWith('remote') ? {mode: 'remote', code: 0, run}
            : {mode: 'cancelled', terminated: true}), delay);
        }, {once: true});
      }));
      const pending = runWithRemoteDecision(f);
      await vi.advanceTimersByTimeAsync(timeoutMs + 4000);
      const remoteRoot = join(f.lockRoot, '..', 'remote'), marker = join(remoteRoot, 'slot-0.unconfirmed');
      const content = JSON.parse(readFileSync(marker, 'utf8'));
      expect(content).toMatchObject({v: 1, note: 'remote termination unconfirmed', host: DEFAULT_REMOTE_HOSTS[0].alias, pid: process.pid});
      expect(content.owner).toMatch(/^remote-\d+-[0-9a-f]+$/);
      expect(JSON.parse(readFileSync(marker + '.run', 'utf8'))).toEqual({owner: content.owner, run});
      expect(heldSlots({lockRoot: remoteRoot, cap: 8})).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(Math.max(28_000, delay - 4000) + 15000);
      const kept = completion === 'inflight';
      expect(await pending).toEqual(kept ? {handled: true, exitCode: 124}
        : completion.startsWith('remote') ? {handled: true, exitCode: 0, remoteResult: {mode: 'remote', code: 0, run}}
          : {handled: false});
      expect(existsSync(marker)).toBe(kept);
      expect(existsSync(marker + '.run')).toBe(kept);
      expect(heldSlots({lockRoot: remoteRoot, cap: 8})).toHaveLength(kept ? 1 : 0);
      expect(f.readTelemetry.mock.calls.length).toBeGreaterThan(2);
      if (!kept && !completion.startsWith('remote')) expect(JSON.parse(readFileSync(join(f.lockRoot, 'remote-fallbacks.jsonl'), 'utf8')))
        .toMatchObject({reason: 'remote-timeout'});
      expect(vi.getTimerCount()).toBe(0);
    } finally { vi.useRealTimers(); }
  });

  it.each([
    [undefined, 180000], ['invalid', 180000], ['-1', 180000], ['1.5', 180000], ['999999', 300000], ['0', 0], ['6000', 6000],
  ])('bounds timeout cancel-wait setting %s to %i ms and retains unknown execution', async (setting, waitMs) => {
    vi.useFakeTimers();
    try {
      const f = fixture();
      f.remoteExec.mockImplementation(() => new Promise(() => {}));
      const pending = runWithRemoteDecision({...f, timeoutMs: 20,
        env: {WE_HEAVY_TIMEOUT_CANCEL_DELIVERY_WAIT_MS:'0', WE_HEAVY_TIMEOUT_CANCEL_ACK_WAIT_MS:'0', ...(setting === undefined ? {} : {WE_HEAVY_TIMEOUT_CANCEL_WAIT_MS: setting})}});
      await vi.advanceTimersByTimeAsync(20);
      expect(f.log.mock.calls.some(([line]) => line === `heavy-admission: remote timeout; waiting up to ${waitMs}ms for confirmed cancellation (${setting === undefined ? 'default' : 'WE_HEAVY_TIMEOUT_CANCEL_WAIT_MS'})\n`)).toBe(true);
      if (waitMs) {
        await vi.advanceTimersByTimeAsync(waitMs - 1);
        expect(f.log.mock.calls.some(([line]) => line.includes('exit 124'))).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
      } else await vi.advanceTimersByTimeAsync(1); // fake timers schedule a nested zero delay on the next tick
      await vi.advanceTimersByTimeAsync(2);
      expect(await pending).toEqual({handled: true, exitCode: 124});
      expect(existsSync(join(f.lockRoot, '..', 'remote', 'slot-0.unconfirmed'))).toBe(true);
      expect(vi.getTimerCount()).toBe(0);
    } finally { vi.useRealTimers(); }
  });

  it.each([true, false])('client signal wins during timeout cancel-wait with confirmed cancellation=%s', async confirmed => {
    vi.useFakeTimers();
    try {
      const f = fixture();
      f.remoteExec.mockImplementation(({onRun, cancelSignal}) => new Promise(resolve => {
        onRun('r-' + 'e'.repeat(32));
        if (confirmed) cancelSignal.addEventListener('abort', () => resolve({mode: 'cancelled', terminated: true}), {once: true});
      }));
      const pending = runWithRemoteDecision({...f, timeoutMs: 20,
        env: {WE_HEAVY_SIGNAL_CANCEL_WAIT_MS: '1000'}});
      await vi.advanceTimersByTimeAsync(5020);
      process.emit('SIGTERM');
      await vi.advanceTimersByTimeAsync(1000);
      expect(await pending).toEqual({handled: true, exitCode: 143, signal: 'SIGTERM'});
      const marker = join(f.lockRoot, '..', 'remote', 'slot-0.unconfirmed');
      expect(existsSync(marker)).toBe(!confirmed);
      expect(existsSync(marker + '.run')).toBe(!confirmed);
      expect(vi.getTimerCount()).toBe(0);
    } finally { vi.useRealTimers(); }
  });

  it('confirms active remote execution has stopped before local execution starts', async () => {
    vi.useFakeTimers();
    try {
      const f = fixture();
      const events = [];
      let active = false;
      let confirmTermination;
      f.remoteExec.mockImplementation(({ signal }) => new Promise((resolve) => {
        active = true;
        events.push('remote started');
        signal.addEventListener('abort', () => events.push('abort requested'), { once: true });
        confirmTermination = () => {
          active = false;
          events.push('remote stopped');
          resolve({ mode: 'cancelled', terminated: true });
        };
      }));
      const local = vi.fn(() => {
        expect(active).toBe(false);
        events.push('local started');
      });
      const pending = runWithRemoteDecision({ ...f, timeoutMs: 20 }).then((result) => {
        if (!result.handled) local();
        return result;
      });
      await vi.advanceTimersByTimeAsync(20);
      expect(active).toBe(true);
      expect(events).toEqual(['remote started', 'abort requested']);
      expect(local).not.toHaveBeenCalled();
      confirmTermination();
      expect(await pending).toEqual({ handled: false });
      expect(local).toHaveBeenCalledTimes(1);
      expect(events).toEqual(['remote started', 'abort requested', 'remote stopped', 'local started']);
      expect(vi.getTimerCount()).toBe(0);
    } finally { vi.useRealTimers(); }
  });

  it.each([0, 1, 254])('returns a late verified remote result with code %i for this dispatch after timeout', async code => {
    vi.useFakeTimers();
    try {
      const f = fixture();
      const run = 'r-' + 'a'.repeat(32);
      const answer = {mode: 'remote', code, run};
      f.remoteExec.mockImplementation(({onRun, signal}) => new Promise(resolve => {
        onRun(run);
        signal.addEventListener('abort', () => setTimeout(() => resolve(answer), 100), {once: true});
      }));
      const pending = runWithRemoteDecision({...f, timeoutMs: 20});
      await vi.advanceTimersByTimeAsync(20);
      const remoteRoot = join(f.lockRoot, '..', 'remote'), marker = join(remoteRoot, 'slot-0.unconfirmed');
      expect(existsSync(marker)).toBe(true);
      expect(existsSync(marker + '.run')).toBe(true);
      expect(heldSlots({lockRoot: remoteRoot, cap: 8})).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(100);
      expect(await pending).toEqual({handled: true, exitCode: code, remoteResult: answer});
      expect(existsSync(marker)).toBe(false);
      expect(existsSync(marker + '.run')).toBe(false);
      expect(heldSlots({lockRoot: remoteRoot, cap: 8})).toHaveLength(0);
      expect(existsSync(join(f.lockRoot, 'remote-fallbacks.jsonl'))).toBe(false);
      expect(vi.getTimerCount()).toBe(0);
    } finally { vi.useRealTimers(); }
  });

  it.each([
    ['mismatched run', {code: 0, run: 'r-' + 'b'.repeat(32)}, true],
    ['missing run', {code: 0}, true],
    ['non-string run', {code: 0, run: 1}, true],
    ['unrecorded run', {code: 0, run: 'r-' + 'a'.repeat(32)}, false],
    ['negative code', {code: -1, run: 'r-' + 'a'.repeat(32)}, true],
    ['out-of-range code', {code: 255, run: 'r-' + 'a'.repeat(32)}, true],
    ['fractional code', {code: 0.5, run: 'r-' + 'a'.repeat(32)}, true],
  ])('discards a late remote result with %s and continues telemetry until the deadline', async (_label, fields, recorded) => {
    vi.useFakeTimers();
    try {
      const f = fixture();
      f.readTelemetry = vi.fn(healthyRead);
      f.remoteExec.mockImplementation(({onRun, signal}) => new Promise(resolve => {
        if (recorded) onRun('r-' + 'a'.repeat(32));
        signal.addEventListener('abort', () => setTimeout(() => resolve({mode: 'remote', ...fields}), 100), {once: true});
      }));
      let settled = false;
      const pending = runWithRemoteDecision({...f, timeoutMs: 20}).then(result => { settled = true; return result; });
      await vi.advanceTimersByTimeAsync(120);
      const probes = f.readTelemetry.mock.calls.length;
      await vi.advanceTimersByTimeAsync(4000);
      expect(settled).toBe(false);
      if (recorded) expect(f.readTelemetry.mock.calls.length).toBeGreaterThan(probes);
      await vi.advanceTimersByTimeAsync(190_901);
      expect(await pending).toEqual({handled: true, exitCode: 124});
      const remoteRoot = join(f.lockRoot, '..', 'remote'), marker = join(remoteRoot, 'slot-0.unconfirmed');
      expect(existsSync(marker)).toBe(true);
      expect(existsSync(marker + '.run')).toBe(recorded);
      expect(heldSlots({lockRoot: remoteRoot, cap: 8})).toHaveLength(1);
      expect(vi.getTimerCount()).toBe(0);
    } finally { vi.useRealTimers(); }
  });

  it.each(['never resolves', 'missing acknowledgement', 'false acknowledgement', 'not-started acknowledgement', 'legacy fallback', 'rejection'])(
    'refuses a local rerun after timeout when remote termination is uncertain: %s', async (outcome) => {
      vi.useFakeTimers();
      try {
        const f = fixture();
        let signal;
        f.remoteExec.mockImplementation((options) => new Promise((resolve, reject) => {
          signal = options.signal;
          signal.addEventListener('abort', () => {
            if (outcome === 'missing acknowledgement') resolve({ mode: 'cancelled' });
            if (outcome === 'false acknowledgement') resolve({ mode: 'cancelled', terminated: false });
            if (outcome === 'not-started acknowledgement') resolve({ mode: 'not-started', terminated: true });
            if (outcome === 'legacy fallback') resolve({ mode: 'fallback', terminated: true });
            if (outcome === 'rejection') reject(new Error('transport closed'));
          }, { once: true });
        }));
        const local = vi.fn();
        const pending = runWithRemoteDecision({ ...f, timeoutMs: 20 }).then((result) => {
          if (!result.handled) local();
          return result;
        });
        await vi.advanceTimersByTimeAsync(195_021);
        expect(await pending).toEqual(outcome==='not-started acknowledgement'?{handled:false}:{ handled: true, exitCode: 124 });
        expect(signal.aborted).toBe(true);
        expect(local).toHaveBeenCalledTimes(outcome==='not-started acknowledgement'?1:0);
        if (outcome==='not-started acknowledgement') {
          expectLines(f.log,4,'remote');
          expect(f.log.mock.calls[3][0]).toContain('falling back to local admission');
        } else {
          expectLines(f.log,7,'remote');
          expect(f.log.mock.calls[6][0]).toContain('remote-timeout');
          expect(f.log.mock.calls[6][0]).toContain('termination unconfirmed; refusing local rerun');
          expect(f.log.mock.calls[6][0]).toContain('Confirm remote termination before retrying');
        }
        expect(vi.getTimerCount()).toBe(0);
      } finally { vi.useRealTimers(); }
    },
  );

  describe('fresh telemetry confirms termination without a verified receipt', () => {
    const run = 'r-' + 'a'.repeat(32);
    const otherRun = 'r-' + 'b'.repeat(32);
    it('does not reuse a prior attempt run ID when a busy retry fails before reporting its own ID', async () => {
      const f = fixture({remote: {busyWaitMs: 2000, busyBackoffMs: 1000}});
      f.sleep = async () => {};
      f.remoteExec.mockImplementationOnce(async ({onRun}) => {
        onRun(run);
        return {mode: 'not-started', terminated: true, reason: 'forge-busy'};
      }).mockRejectedValueOnce(new Error('retry lost'));
      f.readTelemetry = vi.fn(healthyRead);
      expect(await runWithRemoteDecision(f)).toEqual({handled: true, exitCode: 124});
      expect(f.remoteExec).toHaveBeenCalledTimes(2);
      expect(f.readTelemetry).toHaveBeenCalledTimes(1);
      expect(existsSync(join(f.lockRoot, '..', 'remote', 'slot-0.unconfirmed'))).toBe(true);
      expect(f.log.mock.calls.map(([line]) => line).join('')).toContain('retry lost');
    });
    const cases = [
      ['finished', false], ['inflight', true], ['supervisor 97', true], ['supervisor 254', true],
      ['unreadable', true], ['missing', true], ['stale', true], ['predates failure', true],
      ['future', true], ['absent', true], ['malformed', true], ['stalled', true], ['no run id', true],
    ];
    it.each(['timeout', 'unconfirmed', 'throw', 'synchronous throw'].flatMap(outcome =>
      cases.map(([evidence, refuses]) => ({outcome, evidence, refuses}))))(
      '$outcome with $evidence telemetry retains quarantine=$refuses', async ({outcome, evidence, refuses}) => {
        vi.useFakeTimers();
        try {
          const f = fixture();
          const initialAt = Date.now();
          let dispatched = false;
          f.readTelemetry = vi.fn(async () => {
            if (!dispatched) return healthyRead();
            if (evidence === 'unreadable') throw new Error('telemetry unreadable');
            if (evidence === 'missing') return null;
            if (evidence === 'stalled') return new Promise(() => {});
            // The probe samples after the client gives up, even when fake timers share a millisecond.
            vi.setSystemTime(Date.now() + 1);
            const sampledAt = evidence === 'stale' ? Date.now() - 30_001
              : evidence === 'predates failure' ? initialAt : evidence === 'future' ? Date.now() + 60_001 : Date.now();
            return {sampledAtET: new Date(sampledAt).toISOString(), activeRuns: 2, activeRunIds: [run, otherRun],
              recent: [
                {runId: otherRun, startedAtET: new Date(initialAt).toISOString(), code: null},
                ...(evidence === 'absent' ? [] : [{runId: run, startedAtET: new Date(initialAt).toISOString(),
                  code: evidence === 'inflight' ? null : evidence === 'supervisor 97' ? 97 : evidence === 'supervisor 254' ? 254 : 0}]),
              ], ...(evidence === 'malformed' ? {activeRuns: 3} : {})};
          });
          f.remoteExec.mockImplementation(({onRun}) => {
            dispatched = true;
            if (evidence !== 'no run id') onRun(run);
            if (outcome === 'timeout') return new Promise(() => {});
            if (outcome === 'throw') return Promise.reject(new Error('transport lost'));
            if (outcome === 'synchronous throw') throw new Error('transport lost');
            return Promise.resolve({mode: 'unconfirmed', reason: 'receipt unavailable'});
          });
          const remoteRoot = join(f.lockRoot, '..', 'remote');
          const marker = join(remoteRoot, 'slot-0.unconfirmed');
          const local = vi.fn(() => {
            expect(existsSync(marker)).toBe(false);
            expect(existsSync(marker + '.run')).toBe(false);
            expect(heldSlots({lockRoot: remoteRoot, cap: 8})).toHaveLength(0);
          });
          const pending = runWithRemoteDecision({...f, env: {WE_HEAVY_TIMEOUT_CANCEL_WAIT_MS: '1000',WE_HEAVY_TIMEOUT_CANCEL_DELIVERY_WAIT_MS:'0',WE_HEAVY_TIMEOUT_CANCEL_ACK_WAIT_MS:'0'}, timeoutMs: 20}).then(result => {
            if (!result.handled) local();
            return result;
          });
          await vi.advanceTimersByTimeAsync(2025);
          expect(await pending).toEqual(refuses ? {handled: true, exitCode: 124} : {handled: false});
          expect(f.remoteExec).toHaveBeenCalledTimes(1);
          expect(f.readTelemetry).toHaveBeenCalledTimes(evidence === 'no run id' ? 1 : 2);
          expect(existsSync(marker)).toBe(refuses);
          expect(local).toHaveBeenCalledTimes(refuses ? 0 : 1);
          const logs = f.log.mock.calls.map(([line]) => line).join('');
          if (refuses) expect(logs).toContain('termination unconfirmed; refusing local rerun (exit 124)');
          else {
            expect(logs).toContain('termination confirmed without a verified receipt');
            expect(logs).toContain('falling back to local admission');
            expect(logs).not.toContain('exit 124');
            const reason = outcome === 'timeout' ? 'remote-timeout' : outcome === 'unconfirmed' ? 'receipt unavailable' : 'transport lost';
            expect(JSON.parse(readFileSync(join(f.lockRoot, 'remote-fallbacks.jsonl'), 'utf8'))).toMatchObject({reason});
            const health = JSON.parse(readFileSync(remoteHealthFile(remoteRoot, DEFAULT_REMOTE_HOSTS[0].alias), 'utf8'));
            expect(health).toMatchObject({failures: 0, backoffUntil: 0});
          }
          expect(vi.getTimerCount()).toBe(0);
        } finally { vi.useRealTimers(); }
      },
    );
  });

  it.each([
    ['default ceiling without env', undefined, ['npm', 'run', 'build'], DEFAULT_ADMISSION_CEILING_MS],
    ['ceiling from env', { WE_HEAVY_ADMISSION_CEILING_MS: '1234' }, ['npm', 'run', 'build'], 1234],
    ['default fast-run timeout', undefined, ['npx', 'vitest', 'run', 'one.test.mjs'], DEFAULT_FAST_RUN_TIMEOUT_MS],
    ['fast-run timeout from env', { WE_HEAVY_ADMISSION_CEILING_MS: '1234', WE_HEAVY_ADMISSION_FAST_RUN_TIMEOUT_MS: '2345' }, ['npx', 'vitest', 'run', 'one.test.mjs'], 2345],
  ])('uses %s', async (_name, env, commandArgv, expectedMs) => {
    const setTimer = vi.spyOn(globalThis, 'setTimeout');
    try {
      const f = fixture();
      expect(await runWithRemoteDecision({ ...f, env, argv: commandArgv })).toEqual({ handled: true, exitCode: 0, remoteResult: expect.objectContaining({ mode: 'remote', code: 0 }) });
      expect(setTimer).toHaveBeenCalledTimes(1);
      expect(setTimer).toHaveBeenCalledWith(expect.any(Function), expectedMs);
    } finally { setTimer.mockRestore(); }
  });

  it.each(['success', 'fallback', 'rejection', 'synchronous throw', 'timeout'])(
    'clears the deadline timer after remote %s', async (outcome) => {
      vi.useFakeTimers();
      try {
        const f = fixture();
        if (outcome === 'fallback') f.remoteExec.mockResolvedValue({ mode: 'fallback', reason: 'unavailable' });
        if (outcome === 'rejection') f.remoteExec.mockRejectedValue(new Error('unavailable'));
        if (outcome === 'synchronous throw') f.remoteExec.mockImplementation(() => { throw new Error('unavailable'); });
        if (outcome === 'timeout') f.remoteExec.mockImplementation(() => new Promise(() => {}));
        const pending = runWithRemoteDecision({ ...f, timeoutMs: 20 });
        if (outcome === 'timeout') await vi.advanceTimersByTimeAsync(195_021);
        const expected = outcome === 'success' ? { handled: true, exitCode: 0, remoteResult: expect.objectContaining({ mode: 'remote', code: 0 }) } : { handled: true, exitCode: 124 };
        expect(await pending).toEqual(expected);
        expect(vi.getTimerCount()).toBe(0);
      } finally { vi.useRealTimers(); }
    },
  );

  it.each([
    { mode: 'remote' },
    { mode: 'remote', code: undefined },
    { mode: 'remote', code: null },
    { mode: 'remote', code: '0' },
    { mode: 'remote', code: NaN },
    { mode: 'remote', code: Infinity },
    { mode: 'remote', code: -Infinity },
    { mode: 'remote', code: 0.5 },
    { mode: 'unknown', code: 0 },
    { code: 0 },
    {}, null, undefined, 0, 'remote',
    { mode: 'uncertain', reason: 'ambiguous-result', terminated: false },
  ].map((result) => [result]))('refuses local rerun on malformed or non-integer remote result %j', async (result) => {
    const f = fixture();
    f.remoteExec.mockResolvedValue(result);
    expect(await runWithRemoteDecision(f)).toEqual({ handled: true, exitCode: 124 });
    expect(f.remoteExec).toHaveBeenCalledTimes(1);
    expectLines(f.log, 3, 'remote');
    expect(f.log.mock.calls[2][0]).toContain('refusing local rerun');
  });
});


it('carries stage timings through legacy pre-execution adaptation without changing the decision', () => {
  const timings=[{stage:'total',startedAtET:'2026-01-01T07:00:00.000-05:00',ms:12}];
  expect(adaptLegacyRemoteResult({mode:'fallback',reason:'copy-failed',timings}))
    .toEqual({mode:'not-started',terminated:true,reason:'copy-failed',timings});
});

// 7579: an overloaded host must not turn a full-but-healthy Forge into a local deferral.
describe('host overload routes to Forge instead of deferring (7579)', () => {
  async function overloadFixture({ overloaded = true, freeAtMs = 60_000, remote = { mode: 'always', maxConcurrent: 1 }, health = true } = {}) {
    const { easternTimestamp } = await import('../forge-exec-run.mjs');
    const f = fixture({ remote });
    const remoteRoot = join(f.lockRoot, '..', 'remote');
    mkdirSync(remoteRoot, { recursive: true });
    const marker = join(remoteRoot, 'slot-0.unconfirmed');
    // A structured marker owned by this live process must keep its slot quarantined.
    writeFileSync(marker, JSON.stringify({ v: 1, host: 'forge', owner: 'live', pid: process.pid, at: Date.now() }) + '\n');
    const base = Date.now();
    let t = base;
    f.clock = () => (t += 10_000);
    f.readTelemetry = async () => (health ? { sampledAtET: easternTimestamp(t), cores: 8, loadPerCore: 0.1, memFreePct: 90, activeRuns: 0, recent: [] } : null);
    f.sleep = vi.fn(async () => { if (freeAtMs !== null && t - base >= freeAtMs && existsSync(marker)) rmSync(marker); });
    f.hostOverloaded = vi.fn(() => overloaded);
    f.timeoutMs = 600_000;
    return f;
  }

  it('[A1] waits for the Forge slot and runs remotely when the host is overloaded', async () => {
    const f = await overloadFixture();
    expect(await runWithRemoteDecision(f)).toMatchObject({ handled: true, exitCode: 0, remoteResult: { mode: 'remote', code: 0 } });
    expect(f.remoteExec).toHaveBeenCalledTimes(1);
    expect(f.log.mock.calls.map(c => c[0]).join('')).toContain('waiting for a remote slot instead of deferring locally');
  });

  it('records the Forge run id into the execution marker once the client reports it', async () => {
    const f = await overloadFixture({ overloaded: false, freeAtMs: null });
    const remoteRoot = join(f.lockRoot, '..', 'remote');
    rmSync(join(remoteRoot, 'slot-0.unconfirmed'));
    let seen;
    f.remoteExec = vi.fn(async options => {
      options.onRun('r-' + 'a'.repeat(32));
      seen = JSON.parse(readFileSync(join(remoteRoot, 'slot-0.unconfirmed.run'), 'utf8'));
      return { mode: 'remote', code: 0 };
    });
    expect(await runWithRemoteDecision(f)).toMatchObject({ handled: true, exitCode: 0 });
    expect(seen.run).toBe('r-' + 'a'.repeat(32));
    expect(seen.owner).toBeTruthy();
  });

  it('reaps a dead client\'s stale marker and runs on the idle Forge instead of remote-full (perf10)', async () => {
    const f = await overloadFixture({ overloaded: false, freeAtMs: null });
    const marker = join(f.lockRoot, '..', 'remote', 'slot-0.unconfirmed');
    const child = spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))']);
    writeFileSync(marker, JSON.stringify({ v: 1, host: 'forge', owner: 'dead', pid: Number(child.stdout.toString()), at: 1 }) + '\n');
    const old = (Date.now() - 3_600_000) / 1000; utimesSync(marker, old, old);
    // An earlier client already saw this exact marker's owner dead long ago (the persisted stamp).
    const st = statSync(marker);
    writeFileSync(marker + '.dead', JSON.stringify({ key: `slot-0.unconfirmed:${st.ino}:${st.mtimeMs}`, at: Date.now() - 600_000 }));
    expect(await runWithRemoteDecision(f)).toMatchObject({ handled: true, exitCode: 0 });
    expect(f.remoteExec).toHaveBeenCalledTimes(1);
    expect(f.log.mock.calls.map(c => c[0]).join('')).toContain('reaped stale remote slot marker');
  });

  it('never reaps a live client\'s marker while Forge is idle', async () => {
    const f = await overloadFixture({ overloaded: false, freeAtMs: null });
    const marker = join(f.lockRoot, '..', 'remote', 'slot-0.unconfirmed');
    writeFileSync(marker, JSON.stringify({ v: 1, host: 'forge', owner: 'live', pid: process.pid, at: 1 }) + '\n');
    const old = (Date.now() - 3_600_000) / 1000; utimesSync(marker, old, old);
    expect(await runWithRemoteDecision(f)).toEqual({ handled: false });
    expect(existsSync(marker)).toBe(true);
    expect(f.remoteExec).not.toHaveBeenCalled();
  });
  it.each(['legacy', 97, 254])('does not dispatch into a quarantined slot after %s leaves remote work unconfirmed', async failure => {
    const f = await overloadFixture({overloaded: false, freeAtMs: null});
    const marker = join(f.lockRoot, '..', 'remote', 'slot-0.unconfirmed');
    const run = 'r-' + 'a'.repeat(32);
    const child = spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))']);
    expect(child.status).toBe(0);
    writeFileSync(marker, failure === 'legacy' ? 'remote termination unconfirmed\n'
      : JSON.stringify({v: 1, host: 'forge', owner: 'dead', pid: Number(child.stdout.toString()), at: 1, run}));
    const old = (Date.now() - 3_600_000) / 1000; utimesSync(marker, old, old);
    const st = statSync(marker);
    writeFileSync(marker + '.dead', JSON.stringify({key: `slot-0.unconfirmed:${st.ino}:${st.mtimeMs}`, at: Date.now() - 600_000}));
    const health = f.readTelemetry;
    f.readTelemetry = async () => {
      const telemetry = await health();
      return {...telemetry, activeRuns: 1, recent: [{runId: run, startedAtET: telemetry.sampledAtET,
        stageMs: {install: 0, run: 0}, code: failure === 'legacy' ? null : failure}]};
    };
    expect(await runWithRemoteDecision(f)).toEqual({handled: false});
    expect(f.remoteExec).not.toHaveBeenCalled();
    expect(existsSync(marker)).toBe(true);
    expect(f.log.mock.calls.map(c => c[0]).join('')).toContain('remote-full (30s wait exhausted)');
  });
  it('reaps stale markers before acquiring an available slot', async () => {
    const f = await overloadFixture({overloaded: false, freeAtMs: null, remote: {mode: 'always', maxConcurrent: 2}});
    const root = join(f.lockRoot, '..', 'remote'), marker = join(root, 'slot-0.unconfirmed');
    const child = spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))']);
    expect(child.status).toBe(0);
    writeFileSync(marker, JSON.stringify({v: 1, host: 'forge', owner: 'dead', pid: Number(child.stdout.toString()), at: 1}));
    const old = (Date.now() - 3_600_000) / 1000; utimesSync(marker, old, old);
    const st = statSync(marker);
    writeFileSync(marker + '.dead', JSON.stringify({key: `slot-0.unconfirmed:${st.ino}:${st.mtimeMs}`, at: Date.now() - 600_000}));
    // Retain the next execution's marker, so cleanup after completion cannot hide the acquisition order.
    f.remoteExec.mockResolvedValue({mode: 'unconfirmed', reason: 'ambiguous-result'});
    expect(await runWithRemoteDecision(f)).toMatchObject({handled: true, exitCode: 124});
    expect(f.remoteExec).toHaveBeenCalledTimes(1);
    expect(f.sleep).not.toHaveBeenCalled();
    expect(f.log.mock.calls.map(c => c[0]).join('')).toContain('reaped stale remote slot marker(s) slot-0.unconfirmed');
    const replacement = JSON.parse(readFileSync(marker, 'utf8'));
    expect(replacement.owner).not.toBe('dead');
    expect(replacement.pid).toBe(process.pid);
    expect(existsSync(join(root, 'slot-1.unconfirmed'))).toBe(false);
  });

  it('keeps the 30s remote-full fallback when the host is not overloaded', async () => {
    const f = await overloadFixture({ overloaded: false });
    expect(await runWithRemoteDecision(f)).toEqual({ handled: false });
    expect(f.remoteExec).not.toHaveBeenCalled();
    expect(f.log.mock.calls.map(c => c[0]).join('')).toContain('remote-full (30s wait exhausted)');
  });

  it('treats a throwing overload check as not overloaded (today\'s fallback)', async () => {
    const f = await overloadFixture();
    f.hostOverloaded = vi.fn(() => { throw new Error('boom'); });
    expect(await runWithRemoteDecision(f)).toEqual({ handled: false });
    expect(f.remoteExec).not.toHaveBeenCalled();
  });

  it('never exceeds maxConcurrent: a slot that never frees falls back at the run timeout', async () => {
    const f = await overloadFixture({ freeAtMs: null });
    f.timeoutMs = 120_000;
    expect(await runWithRemoteDecision(f)).toEqual({ handled: false });
    expect(f.remoteExec).not.toHaveBeenCalled();
    expect(f.log.mock.calls.map(c => c[0]).join('')).toContain('host overloaded; ');
  });

  it('never takes a slot that frees only after the run timeout', async () => {
    const f = await overloadFixture({ freeAtMs: null });
    f.timeoutMs = 120_000;
    const marker = join(f.lockRoot, '..', 'remote', 'slot-0.unconfirmed');
    // Once the overload wait has begun, the slot frees during a sleep that also passes the run timeout.
    const tick = f.clock; let offset = 0;
    f.clock = () => tick() + offset;
    const { easternTimestamp } = await import('../forge-exec-run.mjs');
    let now = Date.now();
    const clock = f.clock; f.clock = () => (now = clock());
    // Forge stays healthy on the shifted clock, so only the timeout can refuse the late slot.
    f.readTelemetry = async () => ({ sampledAtET: easternTimestamp(now), cores: 8, loadPerCore: 0.1, memFreePct: 90, activeRuns: 0, recent: [] });
    f.sleep = vi.fn(async () => {
      if (f.log.mock.calls.some(c => /waiting for a remote slot/.test(c[0])) && existsSync(marker)) { rmSync(marker); offset = f.timeoutMs; }
    });
    expect(await runWithRemoteDecision(f)).toEqual({ handled: false });
    expect(f.remoteExec).not.toHaveBeenCalled();
  });

  it('falls back locally when Forge health turns unreadable while waiting', async () => {
    const f = await overloadFixture({ freeAtMs: null });
    let reads = 0;
    const healthy = f.readTelemetry;
    f.readTelemetry = async () => (++reads === 1 ? healthy() : null);
    expect(await runWithRemoteDecision(f)).toEqual({ handled: false });
    expect(f.remoteExec).not.toHaveBeenCalled();
    expect(f.log.mock.calls.map(c => c[0]).join('')).toMatch(/remote unavailable \((forge-unreachable|backoff)/);
  });

  it('above-threshold mode routes an overloaded host remote even below the threshold', async () => {
    const f = fixture({ remote: { mode: 'above-threshold', loadPerCoreThreshold: 3 }, load: 1 });
    f.hostOverloaded = vi.fn(() => true);
    const onDecision = vi.fn();
    expect(await runWithRemoteDecision({ ...f, onDecision })).toMatchObject({ handled: true, exitCode: 0 });
    expect(onDecision).toHaveBeenCalledWith({ remote: true, reason: expect.stringContaining('host overloaded') });
  });

  it('above-threshold mode stays local when load is unreadable or remote is disabled', async () => {
    const unreadable = fixture({ remote: { mode: 'above-threshold' } });
    unreadable.loadPerCore = () => { throw new Error('no load'); };
    unreadable.hostOverloaded = vi.fn(() => true);
    expect(await runWithRemoteDecision(unreadable)).toEqual({ handled: false });
    const disabled = fixture({ remote: { enabled: false, mode: 'above-threshold' }, load: 1 });
    disabled.hostOverloaded = vi.fn(() => true);
    expect(await runWithRemoteDecision(disabled)).toEqual({ handled: false });
    expect(unreadable.remoteExec).not.toHaveBeenCalled();
    expect(disabled.remoteExec).not.toHaveBeenCalled();
  });
});

describe('hostOverloadedForRemote (7579)', () => {
  it('is true only for a definite refusal', async () => {
    const { hostOverloadedForRemote } = await import('../heavy-admission.mjs');
    expect(hostOverloadedForRemote({}, () => ({ admitted: false, reason: 'host load 84.00/12=7.00; host.maxLoadPerCore=2 (standard)' }))).toBe(true);
    expect(hostOverloadedForRemote({}, () => ({ admitted: true, reason: 'ok' }))).toBe(false);
    expect(hostOverloadedForRemote({}, () => ({ admitted: false, reason: 'host load unknown: x' }))).toBe(false);
    expect(hostOverloadedForRemote({}, () => ({ admitted: false, reason: 'host memory unknown: x' }))).toBe(false);
    expect(hostOverloadedForRemote({ WE_HEAVY_ADMISSION_HELD: '1' }, () => ({ admitted: false, reason: 'host load 9/1' }))).toBe(false);
    expect(hostOverloadedForRemote({}, () => ({ admitted: false, reason: 'host memory headroom 300MB (free+swap); host.minMemoryHeadroomMb=512 (platform); source=vm_stat+swap' }))).toBe(true);
    expect(hostOverloadedForRemote({}, () => ({ admitted: false, reason: 'host memory pressure warn; reclaimable headroom 100MB; host.minMemoryHeadroomMb=512' }))).toBe(true);
    // cpu-mem capacity verdicts cannot tell low from unknown capacity: never an overload for routing.
    expect(hostOverloadedForRemote({}, () => ({ admitted: false, reason: 'host capacity: unknown; host.capacitySignal=cpu-mem (platform)' }))).toBe(false);
    expect(hostOverloadedForRemote({}, () => ({ admitted: false, reason: 'host capacity: cpu idle 5%; host.capacitySignal=cpu-mem (platform)' }))).toBe(false);
    expect(hostOverloadedForRemote({}, () => ({ admitted: false }))).toBe(false);
  });
});


it.each([false,true])('R857 credential warnings reach the fallbacks log without changing a remote result (unwritable: %s)',async unwritable=>{
  const f=fixture(),file=join(f.lockRoot,'remote-fallbacks.jsonl');
  if(unwritable)mkdirSync(file,{recursive:true});
  f.remoteExec=vi.fn(async({onWarning})=>{
    expect(()=>onWarning('credential-warn','notes.md: high-entropy-key')).not.toThrow();
    return {mode:'remote',code:0};
  });
  expect(await runWithRemoteDecision(f)).toEqual({handled:true,exitCode:0,remoteResult:{mode:"remote",code:0}});
  expect(f.remoteExec).toHaveBeenCalledTimes(1);
  if(!unwritable) {
    const rows=readFileSync(file,'utf8').trim().split('\n').map(JSON.parse);
    expect(rows).toEqual([expect.objectContaining({reason:'credential-warn',detail:'notes.md: high-entropy-key'})]);
  }
});

describe('R1012 marker tags from the real builder stay readable at boundary values', () => {
  const NOW = Date.parse('2026-11-17T12:00:00-05:00');
  const idle = async () => ({sampledAtET: new Date(NOW + 120_000).toISOString().replace('Z', '+00:00'), activeRuns: 0, recent: []});
  it.each([
    ['ppid 0 (parent outside the PID namespace)', {ppid: 0}, {ppid: 0}],
    ['ppid 1', {ppid: 1}, {ppid: 1}],
    ['negative ppid', {ppid: -1}, {}],
    ['non-integer ppid', {ppid: Number.NaN}, {}],
    ['empty session', {ppid: 0, env: {[HOLD_SESSION_ENV]: ''}}, {ppid: 0}],
    ['blank session', {ppid: 0, env: {[HOLD_SESSION_ENV]: '   '}}, {ppid: 0}],
    ['overlong session', {ppid: 0, env: {[HOLD_SESSION_ENV]: 's'.repeat(500)}}, {session: 's'.repeat(200), ppid: 0}],
    ['control-char session', {ppid: 0, env: {[HOLD_SESSION_ENV]: 'a\nb'}}, {ppid: 0}],
    ['path and spaced command', {ppid: 0, argv: ['/usr/bin/npm run x']}, {ppid: 0, cmd: 'npm'}],
    ['bare slash command', {ppid: 0, argv: ['/']}, {ppid: 0}],
    ['overlong command', {ppid: 0, argv: ['c'.repeat(90)]}, {ppid: 0, cmd: 'c'.repeat(40)}],
  ])('%s: the marker round-trips and a dead owner on idle Forge is released', async (_name, {ppid, env = {}, argv = []}, caller) => {
    const root = mkdtempSync(join(tmpdir(), 'marker-tags-')); testRoots.push(root);
    const file = join(root, 'slot-0.unconfirmed');
    const tags = buildMarkerTags({kind: 'files', env, lease: null, argv, ppid});
    writeFileSync(file, markerContent({owner: 'o', pid: 111, nowMs: NOW - 600_000, host: 'forge', ...tags}));
    utimesSync(file, (NOW - 600_000) / 1000, (NOW - 600_000) / 1000);
    expect(JSON.parse(readFileSync(file, 'utf8')).caller).toEqual({kind: 'files', ...caller});
    const logs = [];
    const reaper = createMarkerReaper({root, host: 'forge', clock: () => NOW, liveness: () => 'dead', log: line => logs.push(line)});
    expect(await reaper.step(idle)).toEqual(['slot-0.unconfirmed']);
    expect(existsSync(file)).toBe(false);
    expect(logs.some(line => line.includes('released unconfirmed') && line.includes(JSON.stringify({kind: 'files', ...caller})))).toBe(true);
  });
});
