// @vitest-environment node
import {it, expect, vi, afterEach} from 'vitest';
import {mkdtempSync, writeFileSync, mkdirSync, rmSync, existsSync, readFileSync, unlinkSync} from 'node:fs';
import {join} from 'node:path';
import * as admission from '../heavy-admission.mjs';
import {createMarkerReaper} from '../forge-slot-markers.mjs';
import {easternTimestamp, formatTelemetry, parseTelemetry} from '../forge-exec-run.mjs';
vi.mock('../forge-slot-markers.mjs', async original => ({...await original(), createMarkerReaper:vi.fn(()=>({step:async()=>[]}))}));
vi.mock('../forge-run-finish.mjs',()=>({createRunFinisher:()=>vi.fn()}));
const roots=[];
afterEach(()=>{for(const root of roots.splice(0))rmSync(root,{recursive:true,force:true});vi.restoreAllMocks();createMarkerReaper.mockImplementation(()=>({step:async()=>[]}));});
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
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
    env:{NODE_ENV:'test',WE_HEAVY_REMOTE_RECORD_MARGIN_MS:'30',WE_HEAVY_TIMEOUT_CANCEL_WAIT_MS:'30',
      WE_HEAVY_REMOTE_WATCHDOG_POLL_MS:'20',WE_HEAVY_REMOTE_WATCHDOG_GRACE_MS:'50',WE_HEAVY_REMOTE_WATCHDOG_SETTLE_MS:'100'},
    argv:['npm','run','test:unit','--','a.test.mjs'],timeoutMs:450,
    policy:admission.resolveAdmissionPolicy({platform:{remote:{enabled:true,mode:'always',manifest:'legacy',maxConcurrent:1}}}),
    loadPerCore:()=>1,hostOverloaded:()=>false,readCapability:()=>true,targetExec:vi.fn(async()=>({code:0})),log:vi.fn()};
  f.readTelemetry=vi.fn(async()=>f.options?sample():{...sample(),recent:[]});
  f.remoteExec=vi.fn(options=>{f.options=options;options.onRun('r-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',{nonce:'a'.repeat(32)});
    return new Promise(resolve=>options.endedSignal?.addEventListener('abort',()=>resolve({mode:'remote',code:0,run:'r-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'}),{once:true}));});
  return f;
}
const marker=f=>join(f.cwd,'remote','slot-0.unconfirmed');
const noEnd=async f=>{expect(await admission.runWithRemoteDecision(f)).toEqual({handled:true,exitCode:124});expect(f.options?.endedSignal?.aborted).not.toBe(true);};
it.each([0,1])('W1/W1b hung stream keeps receipt verdict %i and releases marker',async code=>{
  const f=fixture();f.remoteExec=vi.fn(o=>{f.options=o;o.onRun('r-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',{nonce:'a'.repeat(32)});return new Promise(resolve=>o.endedSignal?.addEventListener('abort',()=>resolve({mode:'remote',code,run:'r-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'})));});
  const start=performance.now();expect(await admission.runWithRemoteDecision(f)).toMatchObject({handled:true,exitCode:code});
  expect(performance.now()-start).toBeLessThan(370);expect(existsSync(marker(f))).toBe(false);
  expect(f.log.mock.calls.flat().filter(s=>s.includes('client stream still open'))).toHaveLength(1);
});
it('W2 ignored ended signal has a settle bound and confirmed local fallback',async()=>{
  const f=fixture();f.remoteExec=vi.fn(o=>{f.options=o;o.onRun('r-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');return new Promise(()=>{});});
  expect(await admission.runWithRemoteDecision(f)).toEqual({handled:false});expect(existsSync(marker(f))).toBe(false);
  expect(readFileSync(join(f.lockRoot,'remote-fallbacks.jsonl'),'utf8')).toContain('remote-finished-client-hung');
});
it('W3 missing telemetry falls back to whole-life deadline',async()=>{
  const f=fixture(),read=f.readTelemetry;f.readTelemetry=vi.fn(()=>f.options?Promise.reject(new Error('offline')):read());
  const start=performance.now();await noEnd(f);expect(performance.now()-start).toBeLessThan(f.timeoutMs);
});
it.each(['before-identification','old','future'])('W4 ignores %s telemetry',async scenario=>{
  const f=fixture(),read=f.readTelemetry;
  f.readTelemetry=vi.fn(()=>f.options?f.sample('r-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',0,scenario==='old'?31000:scenario==='future'?-61000:500):read());await noEnd(f);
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
  expect(await admission.runWithRemoteDecision(f)).toMatchObject({exitCode:0});expect(f.options.endedSignal?.aborted).not.toBe(true);
  const calls=f.readTelemetry.mock.calls.length;await pause(80);expect(f.readTelemetry).toHaveBeenCalledTimes(calls);
});
function hold(f){mkdirSync(join(f.cwd,'remote'),{recursive:true});writeFileSync(marker(f),JSON.stringify({owner:'fake-live-owner',pid:123,host:'forge'}));}
it('W9 slot wait spends the entry budget, not a new dispatch budget',async()=>{
  const f=fixture();f.timeoutMs=2000;Object.assign(f.env,{WE_HEAVY_REMOTE_RECORD_MARGIN_MS:'100',WE_HEAVY_TIMEOUT_CANCEL_WAIT_MS:'200',WE_HEAVY_REMOTE_WATCHDOG:'off'});hold(f);
  f.sleep=async()=>{await pause(600);unlinkSync(marker(f));};const start=performance.now();await noEnd(f);
  expect(performance.now()-start).toBeGreaterThan(1650);expect(performance.now()-start).toBeLessThan(2000);
});
it.each(['held','reaper-hung','sleep-hung','health-hung'])('W13 %s exhausts budget without dispatch',async scenario=>{
  const f=fixture();f.timeoutMs=500;hold(f);
  if(scenario==='reaper-hung')createMarkerReaper.mockImplementation(()=>({step:()=>new Promise(()=>{})}));
  if(scenario==='sleep-hung')f.sleep=()=>new Promise(()=>{});
  if(scenario==='health-hung')f.readTelemetry=()=>new Promise(()=>{});
  const start=performance.now();expect(await admission.runWithRemoteDecision(f)).toEqual({handled:false});
  expect(performance.now()-start).toBeLessThan(500);expect(f.remoteExec).not.toHaveBeenCalled();
  expect(readFileSync(join(f.lockRoot,'remote-fallbacks.jsonl'),'utf8')).toContain('remote-budget-exhausted');
});
it('W9 a slot wait longer than the remaining budget never dispatches',async()=>{
  const f=fixture();f.timeoutMs=2000;
  Object.assign(f.env,{WE_HEAVY_REMOTE_RECORD_MARGIN_MS:'100',WE_HEAVY_TIMEOUT_CANCEL_WAIT_MS:'200'});hold(f);
  f.sleep=async()=>{await pause(1800);if(existsSync(marker(f)))unlinkSync(marker(f));};
  expect(await admission.runWithRemoteDecision(f)).toEqual({handled:false});expect(f.remoteExec).not.toHaveBeenCalled();
  expect(readFileSync(join(f.lockRoot,'remote-fallbacks.jsonl'),'utf8')).toContain('remote-budget-exhausted');
});
it('W12 verify handoff caps every kind with the caller budget',()=>{
  const env={WE_HEAVY_ADMISSION_FAST_RUN_TIMEOUT_MS:'3000'};
  expect(admission.resolveRemoteTimeoutMs({command:'npm run check:standards',env,forgeGate:true,ceilingMs:7200000})).toBe(3000);
  expect(admission.resolveRemoteTimeoutMs({command:'npm run check:standards',env,forgeGate:false,ceilingMs:7200000})).toBe(7200000);
});
it('W14 keeps first finished evidence when subsequent telemetry fails',async()=>{
  const f=fixture();let accepted=false;const read=f.readTelemetry;
  f.readTelemetry=vi.fn(()=>{if(!f.options)return read();if(accepted)throw new Error('offline');accepted=true;return f.sample();});
  f.remoteExec=vi.fn(o=>{f.options=o;o.onRun('r-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');return new Promise(resolve=>o.endedSignal?.addEventListener('abort',()=>resolve({mode:'unconfirmed',reason:'ambiguous-result'})));});
  expect(await admission.runWithRemoteDecision(f)).toEqual({handled:false});expect(existsSync(marker(f))).toBe(false);
});
it('W10 client signal during grace cancels normally and stops polling',async()=>{
  const f=fixture();f.remoteExec=vi.fn(o=>{f.options=o;o.onRun('r-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');setTimeout(()=>process.emit('SIGTERM'),40);return new Promise(resolve=>o.cancelSignal.addEventListener('abort',()=>resolve({mode:'cancelled',terminated:true})));});
  expect(await admission.runWithRemoteDecision(f)).toMatchObject({exitCode:143});expect(f.options.endedSignal?.aborted).not.toBe(true);
  const calls=f.readTelemetry.mock.calls.length;await pause(80);expect(f.readTelemetry).toHaveBeenCalledTimes(calls);
});
it('W11 watchdog off retains the deadline fallback',async()=>{const f=fixture();f.env.WE_HEAVY_REMOTE_WATCHDOG='off';await noEnd(f);});
