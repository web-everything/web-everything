// @vitest-environment node
import {it, expect, vi, beforeEach, afterEach} from 'vitest';
import {mkdtempSync, writeFileSync, mkdirSync, rmSync, existsSync, readFileSync, unlinkSync} from 'node:fs';
import {join} from 'node:path';
import * as admission from '../heavy-admission.mjs';
import {createMarkerReaper} from '../forge-slot-markers.mjs';
import {easternTimestamp, formatTelemetry, parseTelemetry} from '../forge-exec-run.mjs';
// Load the lazy admission dependency before starting virtual deadlines.
import '../forge-remote-health.mjs';
vi.mock('../forge-slot-markers.mjs', async original => ({...await original(), createMarkerReaper:vi.fn(()=>({step:async()=>[]}))}));
vi.mock('../forge-run-finish.mjs',()=>({createRunFinisher:()=>vi.fn()}));
const roots=[];
beforeEach(()=>vi.useFakeTimers({toFake:['Date','performance','setTimeout','clearTimeout','setInterval','clearInterval']}));
afterEach(()=>{vi.useRealTimers();for(const root of roots.splice(0))rmSync(root,{recursive:true,force:true});vi.restoreAllMocks();createMarkerReaper.mockImplementation(()=>({step:async()=>[]}));});
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function run(f, advanceMs=f.timeoutMs) {
  const pending=admission.runWithRemoteDecision(f).then(result=>{f.settledAt=performance.now();return result;});
  await vi.dynamicImportSettled();
  await vi.advanceTimersByTimeAsync(advanceMs);
  return pending;
}
function fixture() {
  const cwd=mkdtempSync(join(process.env.TMPDIR,'watchdog-')); roots.push(cwd);
  writeFileSync(join(cwd,'a.test.mjs'),'export {};');
  const epoch=Date.parse('2026-12-14T12:00:00Z'),start=performance.now();
  const clock=()=>epoch+Math.floor(performance.now()-start);
  const sample=(run='r-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',code=0,age=0,activeRuns=0)=>{
    const data={sampledAtET:easternTimestamp(clock()-age),cores:8,loadPerCore:0.1,memFreePct:90,activeRuns,
      recent:[{runId:run,code,startedAtET:easternTimestamp(epoch-1000),stageMs:{install:0,run:1}}]};
    formatTelemetry(data);return parseTelemetry(JSON.stringify(data));
  };
  const f={sshOptions:[],cwd,lockRoot:join(cwd,'heavy'),clock,sample,host:'forge',
    env:{NODE_ENV:'test',WE_FORGE_GATE_DISPATCH:'1',WE_HEAVY_REMOTE_RECORD_MARGIN_MS:'30',WE_HEAVY_TIMEOUT_CANCEL_WAIT_MS:'30',
      WE_HEAVY_REMOTE_WATCHDOG_POLL_MS:'20',WE_HEAVY_REMOTE_WATCHDOG_GRACE_MS:'50',WE_HEAVY_REMOTE_WATCHDOG_SETTLE_MS:'100'},
    argv:['npm','run','test:unit','--','a.test.mjs'],timeoutMs:450,
    policy:admission.resolveAdmissionPolicy({platform:{remote:{enabled:true,mode:'always',manifest:'legacy',maxConcurrent:1}}}),
    loadPerCore:()=>1,hostOverloaded:()=>false,readCapability:()=>true,targetExec:vi.fn(async()=>({code:0})),log:vi.fn()};
  f.readTelemetry=vi.fn(async()=>f.options?sample():{...sample(),recent:[]});
  f.remoteExec=vi.fn(options=>{f.options=options;f.identifiedAt=clock();options.onRun('r-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',{nonce:'a'.repeat(32)});
    return new Promise(resolve=>options.endedSignal?.addEventListener('abort',()=>resolve({mode:'remote',code:0,run:'r-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'}),{once:true}));});
  return f;
}
const marker=f=>join(f.cwd,'remote','slot-0.unconfirmed');
const noEnd=async f=>{expect(await run(f)).toEqual({handled:true,exitCode:124});expect(f.options?.endedSignal?.aborted).not.toBe(true);expect(vi.getTimerCount()).toBe(0);};
it.each([0,1])('W1/W1b hung stream keeps receipt verdict %i and releases marker',async code=>{
  const f=fixture();f.remoteExec=vi.fn(o=>{f.options=o;o.onRun('r-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',{nonce:'a'.repeat(32)});return new Promise(resolve=>o.endedSignal?.addEventListener('abort',()=>resolve({mode:'remote',code,run:'r-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'})));});
  const start=performance.now();expect(await run(f)).toMatchObject({handled:true,exitCode:code});
  expect(f.settledAt-start).toBe(70);expect(existsSync(marker(f))).toBe(false);
  expect(f.log.mock.calls.flat().filter(s=>s.includes('client stream still open'))).toHaveLength(1);
});
it('W2 ignored ended signal has a settle bound and retains the marker until transport settles',async()=>{
  const f=fixture();f.remoteExec=vi.fn(o=>{f.options=o;o.onRun('r-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');return new Promise(()=>{});});
  const start=performance.now();
  expect(await run(f)).toEqual({handled:true,exitCode:124});expect(existsSync(marker(f))).toBe(true);
  expect(f.settledAt-start).toBe(170); // 20 ms poll + 50 ms grace + 100 ms settle.
  expect(f.log.mock.calls.flat().join('')).toContain('termination unconfirmed');
});
it('W3 missing telemetry falls back to whole-life deadline',async()=>{
  const f=fixture(),read=f.readTelemetry;f.readTelemetry=vi.fn(()=>f.options?Promise.reject(new Error('offline')):read());
  const start=performance.now();await noEnd(f);expect(f.settledAt-start).toBe(420);
});
it.each(['before-identification','at-identification','old','future'])('W4 ignores %s telemetry',async scenario=>{
  const f=fixture(),read=f.readTelemetry,observed=[];
  // The stale sample must be AFTER identification so only the age bound rejects it.
  if(scenario==='old'){f.timeoutMs=120000;f.env.WE_HEAVY_REMOTE_WATCHDOG_POLL_MS='40000';}
  f.readTelemetry=vi.fn(()=>{
    if(!f.options)return read();
    const age=scenario==='old'?31000:scenario==='future'?-61000:scenario==='at-identification'?f.clock()-f.identifiedAt:500;
    const telemetry=f.sample('r-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',0,age);
    observed.push({sampledAt:Date.parse(telemetry.sampledAtET),at:f.clock()});
    return telemetry;
  });await noEnd(f);
  if(scenario==='old'){
    expect(observed.length).toBeGreaterThan(0);
    for(const sample of observed){expect(sample.sampledAt).toBeGreaterThan(f.identifiedAt);expect(sample.at-sample.sampledAt).toBe(31000);}
  }
});
it.each([30000,-60000])('W4 accepts the inclusive freshness boundary age=%i',async age=>{
  const f=fixture(),read=f.readTelemetry;
  f.timeoutMs=120000;f.env.WE_HEAVY_REMOTE_WATCHDOG_POLL_MS='40000';
  f.readTelemetry=vi.fn(()=>f.options?f.sample('r-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',0,age):read());
  expect(await run(f)).toMatchObject({handled:true,exitCode:0});
  expect(f.options.endedSignal.aborted).toBe(true);expect(existsSync(marker(f))).toBe(false);
});
it('W5 never polls without an identified run',async()=>{
  const f=fixture();f.remoteExec=vi.fn(o=>{f.options=o;return new Promise(()=>{});});await noEnd(f);
  // Initial admission is the only telemetry read; the timeout confirmation also requires a run id.
  expect(f.readTelemetry).toHaveBeenCalledTimes(1);
});
it.each(['other-run','inflight','idle','unknown'])('W6/W7 ignores %s evidence',async scenario=>{
  const f=fixture(),read=f.readTelemetry;
  f.readTelemetry=vi.fn(()=>!f.options?read():scenario==='unknown'?null:f.sample(scenario==='other-run'?'r-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb':'r-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',scenario==='other-run'?0:null,0,scenario==='idle'?0:1));await noEnd(f);
});
it('W8 settling inside grace stops polling and clears timers',async()=>{
  const f=fixture();f.remoteExec=vi.fn(async o=>{f.options=o;o.onRun('r-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');await pause(40);return {mode:'remote',code:0};});
  expect(await run(f)).toMatchObject({exitCode:0});expect(f.options.endedSignal?.aborted).not.toBe(true);
  const calls=f.readTelemetry.mock.calls.length;await vi.advanceTimersByTimeAsync(80);expect(f.readTelemetry).toHaveBeenCalledTimes(calls);expect(vi.getTimerCount()).toBe(0);
});
function hold(f){mkdirSync(join(f.cwd,'remote'),{recursive:true});writeFileSync(marker(f),JSON.stringify({owner:'fake-live-owner',pid:123,host:'forge'}));}
it('W9 slot wait spends the entry budget, not a new dispatch budget',async()=>{
  const f=fixture();f.timeoutMs=2000;Object.assign(f.env,{WE_HEAVY_REMOTE_RECORD_MARGIN_MS:'100',WE_HEAVY_TIMEOUT_CANCEL_WAIT_MS:'200',WE_HEAVY_REMOTE_WATCHDOG:'off'});hold(f);
  f.sleep=async()=>{await pause(600);unlinkSync(marker(f));};const start=performance.now();await noEnd(f);
  expect(f.settledAt-start).toBe(1900);
});
it('ordinary slot wait preserves 480s from dispatch and the full 180s cancellation allowance',async()=>{
  const f=fixture();f.timeoutMs=480000;delete f.env.WE_FORGE_GATE_DISPATCH;delete f.env.WE_HEAVY_TIMEOUT_CANCEL_WAIT_MS;
  f.env.WE_HEAVY_REMOTE_WATCHDOG='off';hold(f);
  f.sleep=async()=>{await pause(600);unlinkSync(marker(f));};
  f.remoteExec=vi.fn(o=>{f.options=o;o.onRun('r-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');return new Promise(()=>{});});
  let settled=false;
  const pending=admission.runWithRemoteDecision(f).then(result=>{settled=true;return result;});
  await vi.dynamicImportSettled();
  await vi.advanceTimersByTimeAsync(600);
  expect(f.remoteExec).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(479999);expect(f.options.signal.aborted).toBe(false);
  await vi.advanceTimersByTimeAsync(1);expect(f.options.signal.aborted).toBe(true);
  await vi.advanceTimersByTimeAsync(179999);expect(settled).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  expect(await pending).toEqual({handled:true,exitCode:124});expect(existsSync(marker(f))).toBe(true);expect(vi.getTimerCount()).toBe(0);
});
it.each(['held','reaper-hung','sleep-hung','health-hung'])('W13 %s exhausts budget without dispatch',async scenario=>{
  const f=fixture();f.timeoutMs=500;hold(f);
  if(scenario==='reaper-hung')createMarkerReaper.mockImplementation(()=>({step:()=>new Promise(()=>{})}));
  if(scenario==='sleep-hung')f.sleep=()=>new Promise(()=>{});
  if(scenario==='health-hung')f.readTelemetry=()=>new Promise(()=>{});
  const start=performance.now();expect(await run(f)).toEqual({handled:false});
  expect(f.settledAt-start).toBe(440);expect(f.remoteExec).not.toHaveBeenCalled();
  expect(readFileSync(join(f.lockRoot,'remote-fallbacks.jsonl'),'utf8')).toContain('remote-budget-exhausted');
});
it('W9 a slot wait longer than the remaining budget never dispatches',async()=>{
  const f=fixture();f.timeoutMs=2000;
  Object.assign(f.env,{WE_HEAVY_REMOTE_RECORD_MARGIN_MS:'100',WE_HEAVY_TIMEOUT_CANCEL_WAIT_MS:'200'});hold(f);
  f.sleep=async()=>{await pause(1800);if(existsSync(marker(f)))unlinkSync(marker(f));};
  expect(await run(f)).toEqual({handled:false});expect(f.remoteExec).not.toHaveBeenCalled();
  expect(readFileSync(join(f.lockRoot,'remote-fallbacks.jsonl'),'utf8')).toContain('remote-budget-exhausted');
});
it('W9 health recheck resolving at the budget edge never dispatches and releases its marker',async()=>{
  const f=fixture();f.timeoutMs=12000;hold(f);
  const clock=f.clock,start=clock();let elapsedDuringHealth=0;
  f.clock=()=>clock()+elapsedDuringHealth;
  f.sleep=async()=>{await pause(10000);unlinkSync(marker(f));};
  const read=f.readTelemetry;
  f.readTelemetry=vi.fn(()=>{
    if(f.readTelemetry.mock.calls.length===2){
      // Synchronous health work reaches the deadline before its budget timer gets a turn.
      elapsedDuringHealth=1940;
      expect(f.clock()-start).toBe(11940); // 12000 - 30 cancellation - 30 recording.
    }
    return read();
  });
  expect(await run(f)).toEqual({handled:false});
  expect(f.readTelemetry).toHaveBeenCalledTimes(2);
  expect(f.remoteExec).not.toHaveBeenCalled();expect(existsSync(marker(f))).toBe(false);
  expect(admission.heldSlots({lockRoot:join(f.cwd,'remote'),cap:1})).toHaveLength(0);
  expect(readFileSync(join(f.lockRoot,'remote-fallbacks.jsonl'),'utf8')).toContain('remote-budget-exhausted');
  expect(vi.getTimerCount()).toBe(0);
});
it('W12 verify handoff caps every kind with the caller budget',()=>{
  const env={WE_HEAVY_ADMISSION_FAST_RUN_TIMEOUT_MS:'3000'};
  expect(admission.resolveRemoteTimeoutMs({command:'npm run check:standards',env,forgeGate:true,ceilingMs:7200000})).toBe(3000);
  expect(admission.resolveRemoteTimeoutMs({command:'npm run check:standards',env,forgeGate:false,ceilingMs:7200000})).toBe(7200000);
});
it('W14 keeps the marker when only pre-failure finished evidence exists and subsequent telemetry fails',async()=>{
  const f=fixture();let accepted=false;const read=f.readTelemetry;
  f.readTelemetry=vi.fn(()=>{if(!f.options)return read();if(accepted)throw new Error('offline');accepted=true;return f.sample();});
  f.remoteExec=vi.fn(o=>{f.options=o;o.onRun('r-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');return new Promise(resolve=>o.endedSignal?.addEventListener('abort',()=>resolve({mode:'unconfirmed',reason:'ambiguous-result'})));});
  expect(await run(f)).toEqual({handled:true,exitCode:124});expect(existsSync(marker(f))).toBe(true);
});
it('W14 deadline during grace keeps the marker when telemetry goes offline and the executor never settles',async()=>{
  const f=fixture(),read=f.readTelemetry;
  f.timeoutMs=2000;
  Object.assign(f.env,{WE_HEAVY_REMOTE_RECORD_MARGIN_MS:'100',WE_HEAVY_TIMEOUT_CANCEL_WAIT_MS:'200',WE_HEAVY_REMOTE_WATCHDOG_GRACE_MS:'60000'});
  let accepted=false;
  f.readTelemetry=vi.fn(()=>{
    if(!f.options)return read();
    if(accepted)throw new Error('offline');
    accepted=true;return f.sample();
  });
  f.remoteExec=vi.fn(o=>{f.options=o;o.onRun('r-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');return new Promise(()=>{});});
  const start=performance.now();
  expect(await run(f)).toEqual({handled:true,exitCode:124});
  expect(accepted).toBe(true);expect(f.readTelemetry.mock.calls.length).toBeGreaterThanOrEqual(3);
  expect(f.settledAt-start).toBe(1900); // Deadline at 1700 ms, then the 200 ms cancel wait, inside the 60 s grace.
  expect(existsSync(marker(f))).toBe(true);
  expect(f.options.signal.aborted).toBe(true);expect(f.options.endedSignal.aborted).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
});
it('W14 finished evidence for an earlier run cannot confirm a newly identified run',async()=>{
  const f=fixture(),first='r-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',second='r-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
  f.remoteExec=vi.fn(o=>{
    f.options=o;o.onRun(first);
    // First-run evidence is accepted at 20 ms, then the client identifies a different run during grace.
    setTimeout(()=>o.onRun(second),40);
    return new Promise(resolve=>setTimeout(()=>resolve({mode:'unconfirmed',reason:'ambiguous-result'}),80));
  });
  const start=performance.now();
  expect(await run(f)).toEqual({handled:true,exitCode:124});
  expect(f.options.endedSignal.aborted).toBe(false);expect(f.settledAt-start).toBe(80);
  expect(existsSync(marker(f))).toBe(true);
  expect(JSON.parse(readFileSync(marker(f)+'.run','utf8')).run).toBe(second);
  expect(f.log.mock.calls.flat().join('')).not.toContain('termination confirmed without a verified receipt');
});
it('W14 a run change during the probe discards evidence immediately and keeps polling',async()=>{
  const f=fixture(),first='r-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',second='r-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
  const read=f.readTelemetry;let probed=false;
  f.readTelemetry=vi.fn(async()=>{
    if(!f.options)return read();
    if(!probed){probed=true;await pause(20);}
    return f.sample(first);
  });
  f.remoteExec=vi.fn(o=>{
    f.options=o;o.onRun(first);
    setTimeout(()=>o.onRun(second),30);
    return new Promise(()=>{});
  });
  const pending=admission.runWithRemoteDecision(f);
  await vi.dynamicImportSettled();await vi.advanceTimersByTimeAsync(60);
  // Admission + old-run probe (20–40 ms) + new-run poll (60 ms).
  // Reject at the probe boundary, without spending grace on invalid evidence.
  expect(f.readTelemetry).toHaveBeenCalledTimes(3);
  expect(f.options.endedSignal.aborted).toBe(false);
  await vi.advanceTimersByTimeAsync(f.timeoutMs);
  expect(await pending).toEqual({handled:true,exitCode:124});
  expect(f.options.endedSignal.aborted).toBe(false);expect(existsSync(marker(f))).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
});
it('W14 a run change during grace can still finish from its own fresh evidence',async()=>{
  const f=fixture(),first='r-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',second='r-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
  const read=f.readTelemetry;
  f.readTelemetry=vi.fn(()=>f.options?f.sample(f.clock()-f.identifiedAt<90?first:second):read());
  f.remoteExec=vi.fn(o=>{
    f.options=o;f.identifiedAt=f.clock();o.onRun(first);
    setTimeout(()=>o.onRun(second),40);
    return new Promise(resolve=>o.endedSignal.addEventListener('abort',()=>resolve({mode:'remote',code:3,run:second})));
  });
  const start=performance.now();
  expect(await run(f)).toMatchObject({handled:true,exitCode:3});
  expect(f.settledAt-start).toBe(160); // Identity observed at 90; fresh sample at 110 + 50 grace.
  expect(f.log.mock.calls.flat().join('')).not.toContain(`remote run ${first} finished per Mesa`);
  expect(existsSync(marker(f))).toBe(false);expect(vi.getTimerCount()).toBe(0);
});
it('W14 a run change during settlement cannot inherit the earlier run settle deadline',async()=>{
  const f=fixture(),first='r-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',second='r-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
  f.remoteExec=vi.fn(o=>{
    f.options=o;o.onRun(first);
    setTimeout(()=>o.onRun(second),90);
    return new Promise(resolve=>setTimeout(()=>resolve({mode:'remote',code:3,run:second}),250));
  });
  const start=performance.now();
  expect(await run(f)).toMatchObject({handled:true,exitCode:3});
  expect(f.settledAt-start).toBe(250);expect(existsSync(marker(f))).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
});
it('W10 client signal during grace cancels normally and stops polling',async()=>{
  const f=fixture();f.remoteExec=vi.fn(o=>{f.options=o;o.onRun('r-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');setTimeout(()=>process.emit('SIGTERM'),40);return new Promise(resolve=>o.cancelSignal.addEventListener('abort',()=>resolve({mode:'cancelled',terminated:true})));});
  expect(await run(f)).toMatchObject({exitCode:143});expect(f.options.endedSignal?.aborted).not.toBe(true);
  const calls=f.readTelemetry.mock.calls.length;await vi.advanceTimersByTimeAsync(80);expect(f.readTelemetry).toHaveBeenCalledTimes(calls);expect(vi.getTimerCount()).toBe(0);
});
it('W11 watchdog off retains the deadline fallback',async()=>{const f=fixture();f.env.WE_HEAVY_REMOTE_WATCHDOG='off';await noEnd(f);});
