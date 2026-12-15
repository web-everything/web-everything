// @vitest-environment node
import {afterEach, describe, expect, it, vi} from 'vitest';
import {existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import * as admission from '../heavy-admission.mjs';
import {easternTimestamp} from '../forge-exec-run.mjs';

const roots = [];
const RUN = 'r-' + 'a'.repeat(32);
const epoch = Date.parse('2026-12-07T12:00:00Z');
afterEach(() => { vi.useRealTimers(); for (const root of roots.splice(0)) rmSync(root, {recursive:true, force:true}); });
function fixture(extra = {}) {
  const cwd = mkdtempSync(join(tmpdir(), 'phase-deadline-')); roots.push(cwd);
  return {cwd, lockRoot:join(cwd, 'heavy'), env:{}, clock:() => Date.now(),
    argv:['npx','vitest','run','fixture.test.mjs'], loadPerCore:() => 0, hostOverloaded:() => false,
    policy:admission.resolveAdmissionPolicy({platform:{remote:{enabled:true, mode:'always', maxConcurrent:1}}}),
    targetExec:async () => ({code:0}), readCapability:() => true,
    readTelemetry:async () => ({sampledAtET:easternTimestamp(Date.now()), cores:8, loadPerCore:0.1, memFreePct:90, activeRuns:0, recent:[]}),
    readMinutes:() => ({minutes:{files:4}, source:{files:{from:'rolling', samples:10}}}),
    remoteExec:vi.fn(async () => ({mode:'remote', code:0})), timeoutMs:7200000,
    deadlineAt:epoch + 1800000, log:vi.fn(), ...extra};
}
const markers = f => existsSync(join(f.cwd,'remote')) ? readdirSync(join(f.cwd,'remote')).filter(n => /^slot-\d+\.unconfirmed$/.test(n)) : [];
async function start(f) {
  let ready;
  const dispatched = new Promise(r => { ready = r; });
  const execute = f.remoteExec;
  f.remoteExec = vi.fn(o => { ready(o); return execute(o); });
  const run = admission.runWithRemoteDecision(f);
  return {run, options:await Promise.race([dispatched,run.then(result => {throw Error(`fixture did not dispatch: ${JSON.stringify(result)}`);})])};
}
function begin() { vi.useFakeTimers(); vi.setSystemTime(epoch); }
describe('verify phase remote budget', () => {
  it('reserves 1.5 times rolling local duration and cancel time before bounding execution', async () => {
    begin(); const f = fixture(); await admission.runWithRemoteDecision(f);
    expect(f.log).toHaveBeenCalledWith(expect.stringContaining('remote timeout 1320000 (phase deadline'));
    expect(f.log).toHaveBeenCalledWith(expect.stringContaining('localReserve 360000 rolling'));
  });
  it('an original shorter timeout stays unbound and uses the existing timeout grace', async () => {
    begin(); const f = fixture({timeoutMs:20, env:{WE_HEAVY_TIMEOUT_CANCEL_WAIT_MS:'0'},
      remoteExec:({signal,cancelSignal}) => new Promise(resolve => signal.addEventListener('abort', () => {
        expect(cancelSignal.aborted).toBe(false); resolve({mode:'cancelled',terminated:true});
      }))});
    const {run} = await start(f); await vi.advanceTimersByTimeAsync(20);
    expect(await run).toEqual({handled:false});
    expect(f.log).toHaveBeenCalledWith(expect.stringContaining('remote timeout; waiting'));
  });
  it('a budget below five minutes falls back with a recorded reason and writes no marker', async () => {
    begin(); const f = fixture({deadlineAt:epoch+600000});
    expect(await admission.runWithRemoteDecision(f)).toEqual({handled:false});
    expect(f.remoteExec).not.toHaveBeenCalled(); expect(markers(f)).toEqual([]);
    expect(readFileSync(join(f.lockRoot,'remote-fallbacks.jsonl'),'utf8')).toContain('phase-deadline-near');
  });
  it('missing kind durations use the logged ten minute default', async () => {
    begin(); const f = fixture({readMinutes:() => ({minutes:{},source:{}})});
    await admission.runWithRemoteDecision(f);
    expect(f.log).toHaveBeenCalledWith(expect.stringContaining('localReserve 600000 default'));
  });
  it.each(['-1','0.5','3600001'])('ignores and logs an invalid reserve override %s', async value => {
    begin(); const f = fixture({env:{WE_HEAVY_PHASE_LOCAL_RESERVE_MS:value}});
    await admission.runWithRemoteDecision(f);
    expect(f.log).toHaveBeenCalledWith(expect.stringContaining('localReserve 360000 rolling'));
    expect(f.log).toHaveBeenCalledWith(expect.stringContaining('invalid WE_HEAVY_PHASE_LOCAL_RESERVE_MS'));
  });
  it.each(['0','3600000'])('accepts the bounded integer reserve override %s', async value => {
    begin(); const f = fixture({env:{WE_HEAVY_PHASE_LOCAL_RESERVE_MS:value},deadlineAt:epoch+7200000});
    await admission.runWithRemoteDecision(f);
    expect(f.log).toHaveBeenCalledWith(expect.stringContaining(`localReserve ${value} env`));
  });
  it.each([[180000,1140000],[1100000,null]])('rechecks the absolute deadline after a %ims slot wait', async (wait, budget) => {
    begin(); const f = fixture(); const remoteRoot = join(f.cwd,'remote'); mkdirSync(remoteRoot,{recursive:true});
    writeFileSync(join(remoteRoot,'slot-0.unconfirmed'), '{}');
    f.sleep = async () => { vi.setSystemTime(epoch+wait); rmSync(join(remoteRoot,'slot-0.unconfirmed')); };
    await admission.runWithRemoteDecision(f);
    if (budget === null) {
      expect(f.remoteExec).not.toHaveBeenCalled(); expect(markers(f)).toEqual([]);
      expect(f.log).toHaveBeenCalledWith(expect.stringContaining('phase-deadline-near'));
    } else expect(f.log).toHaveBeenCalledWith(expect.stringContaining(`remote timeout ${budget} (phase deadline`));
  });
  it('rechecks after a confirmed Forge-busy wait before redispatch', async () => {
    begin(); const f = fixture({policy:admission.resolveAdmissionPolicy({platform:{remote:{enabled:true,mode:'always',maxConcurrent:1,busyWaitMs:1800000,busyBackoffMs:1000}}})});
    f.remoteExec.mockResolvedValueOnce({mode:'not-started',terminated:true,reason:'forge-busy'});
    f.sleep = async () => { vi.setSystemTime(epoch+1200000); };
    expect(await admission.runWithRemoteDecision(f)).toEqual({handled:false});
    expect(f.remoteExec).toHaveBeenCalledTimes(1); expect(markers(f)).toEqual([]);
    expect(f.log).toHaveBeenCalledWith(expect.stringContaining('phase-deadline-near'));
  });
  it('shortens the execution timer after a Forge-busy wait that still leaves five minutes', async () => {
    begin(); const f = fixture({policy:admission.resolveAdmissionPolicy({platform:{remote:{enabled:true,mode:'always',maxConcurrent:1,busyWaitMs:1800000,busyBackoffMs:1000}}})});
    f.remoteExec.mockResolvedValueOnce({mode:'not-started',terminated:true,reason:'forge-busy'});
    f.sleep = async () => { vi.setSystemTime(epoch+180000); };
    await admission.runWithRemoteDecision(f);
    expect(f.remoteExec).toHaveBeenCalledTimes(2);
    expect(f.log).toHaveBeenCalledWith(expect.stringContaining('remote timeout 1140000 (phase deadline'));
  });
  it('preserves a shorter original run ceiling across Forge-busy waits', async () => {
    begin(); const f = fixture({timeoutMs:600000,env:{WE_HEAVY_TIMEOUT_CANCEL_WAIT_MS:'0'},
      policy:admission.resolveAdmissionPolicy({platform:{remote:{enabled:true,mode:'always',maxConcurrent:1,busyWaitMs:1800000,busyBackoffMs:1000}}})});
    f.remoteExec.mockResolvedValueOnce({mode:'not-started',terminated:true,reason:'forge-busy'});
    f.sleep = async () => { vi.setSystemTime(epoch+180000); };
    let ready; const dispatched=new Promise(resolve => {ready=resolve;});
    f.remoteExec.mockImplementationOnce(({signal,cancelSignal}) => { ready(); return new Promise(resolve => signal.addEventListener('abort',() => {
      expect(cancelSignal.aborted).toBe(false); resolve({mode:'cancelled',terminated:true});
    })); });
    const run=admission.runWithRemoteDecision(f);
    await dispatched;
    expect(f.remoteExec).toHaveBeenCalledTimes(2);
    expect(f.log).toHaveBeenCalledWith(expect.stringContaining('remote timeout 420000 (phase deadline'));
    await vi.advanceTimersByTimeAsync(420000);
    expect(await run).toEqual({handled:false});
  });
});
describe('one-use verify deadline handoff', () => {
  it.each([undefined,'0','1'])('consumes and deletes deadline and dispatch env (dispatch=%s)', flag => {
    const env = {WE_VERIFY_PHASE_DEADLINE_MS:String(epoch+600000), ...(flag ? {WE_FORGE_GATE_DISPATCH:flag} : {})};
    const result = admission.consumePhaseDeadline(env,{clock:() => epoch,log:vi.fn()});
    expect(result).toEqual({forgeGate:flag==='1',deadlineAt:flag==='1'?epoch+600000:null});
    expect(env).toEqual({});
  });
  it.each(['bad','1.5',String(epoch-1),'9007199254740992'])('logs and ignores malformed or expired deadline %s', raw => {
    const env = {WE_FORGE_GATE_DISPATCH:'1',WE_VERIFY_PHASE_DEADLINE_MS:raw}; const log = vi.fn();
    expect(admission.consumePhaseDeadline(env,{clock:() => epoch,log}).deadlineAt).toBeNull();
    expect(env).toEqual({}); expect(log).toHaveBeenCalledWith(expect.stringContaining('invalid or past phase deadline'));
  });
  it('does not forward the consumed deadline to remote execution', async () => {
    begin(); const env = {WE_FORGE_GATE_DISPATCH:'1',WE_VERIFY_PHASE_DEADLINE_MS:String(epoch+1800000)};
    const f = fixture({env,...admission.consumePhaseDeadline(env,{clock:() => epoch,log:vi.fn()})});
    await admission.runWithRemoteDecision(f);
    expect(f.remoteExec.mock.calls[0][0].env).toEqual({});
  });
});
describe('deadline-bound cancellation', () => {
  async function cancelCase(answer, {signal = false, telemetry = false} = {}) {
    begin(); const f = fixture({env:{WE_HEAVY_SIGNAL_CANCEL_WAIT_MS:'50'},deadlineAt:epoch+600100,
      readMinutes:() => ({minutes:{},source:{}})});
    f.env.WE_HEAVY_PHASE_LOCAL_RESERVE_MS='0';
    f.remoteExec = ({cancelSignal,onRun}) => { onRun(RUN); return new Promise(resolve => {
      cancelSignal.addEventListener('abort', () => { if (signal) process.emit('SIGTERM'); if (answer) resolve(answer); });
    }); };
    if (telemetry) f.readTelemetry = async () => ({sampledAtET:easternTimestamp(Date.now()+1000),cores:8,loadPerCore:0.1,memFreePct:90,activeRuns:0,recent:[{runId:RUN,startedAtET:easternTimestamp(epoch),stageMs:{install:0,run:0},code:0}]});
    const {run,options} = await start(f);
    expect(markers(f)).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(570050);
    expect(options.cancelSignal.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(51);
    return {f,result:await run};
  }
  it.each([{mode:'cancelled',terminated:true},{mode:'remote',code:0,run:RUN}])('confirms termination but always falls back locally for %j', async answer => {
    const {f,result} = await cancelCase(answer);
    expect(result).toEqual({handled:false}); expect(markers(f)).toEqual([]);
    expect(f.log).toHaveBeenCalledWith(expect.stringContaining('remote phase deadline; cancelling remote run'));
    expect(f.log).toHaveBeenCalledWith(expect.stringContaining('remote failed (fallback: remote-deadline) - falling back to local admission'));
  });
  it.each([null,{mode:'remote',code:0},{mode:'remote',code:0,run:'other-run'},{mode:'cancelled',terminated:false}])('refuses unconfirmed or unbound cancellation %j and retains markers', async answer => {
    const {f,result} = await cancelCase(answer);
    expect(result).toEqual({handled:true,exitCode:124}); expect(markers(f)).toHaveLength(1);
  });
  it('a client signal during the deadline cancel wins with exit 143', async () => {
    const {f,result} = await cancelCase({mode:'cancelled',terminated:true},{signal:true});
    expect(result).toMatchObject({handled:true,exitCode:143,signal:'SIGTERM'}); expect(markers(f)).toEqual([]);
  });
  it('fresh settled telemetry confirms termination when cancellation has no receipt', async () => {
    const {f,result} = await cancelCase(null,{telemetry:true});
    expect(result).toEqual({handled:false}); expect(markers(f)).toEqual([]);
    expect(f.log).toHaveBeenCalledWith(expect.stringContaining('finished per fresh telemetry'));
  });
});
