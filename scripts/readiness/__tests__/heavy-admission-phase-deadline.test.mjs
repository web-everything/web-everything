// @vitest-environment node
import {afterEach, describe, expect, it, vi} from 'vitest';
import {existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import * as admission from '../heavy-admission.mjs';
import {easternTimestamp} from '../forge-exec-run.mjs';
import {runRemote} from '../remote-exec.mjs';
import {bindingEvidence, gitArgs} from './fixtures/forge-bound-git.mjs';
import {createHash} from 'node:crypto';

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
  it('seed durations from the real ledger reader retain the ten minute reserve and refuse short dispatches', async () => {
    begin();
    for (const [kind, argv] of [['standards',['npm','run','check:standards']], ['files',['npx','vitest','run','fixture.test.mjs']]]) {
      for (const samples of [0, 2]) {
        const f = fixture({argv, deadlineAt:epoch+900000, readMinutes:admission.readStandardMinutes});
        for (let n = 0; n < samples; n++) admission.recordHoldDuration({lockRoot:f.lockRoot, kind, ms:60000});
        expect(admission.readStandardMinutes(f.lockRoot).source[kind]).toEqual({from:'seed', samples});
        expect(await admission.runWithRemoteDecision(f)).toEqual({handled:false});
        expect(f.remoteExec).not.toHaveBeenCalled();
        expect(markers(f)).toEqual([]);
        expect(f.log).toHaveBeenCalledWith(expect.stringContaining('phase-deadline-near'));
        expect(readFileSync(join(f.lockRoot,'remote-fallbacks.jsonl'),'utf8')).toContain('phase-deadline-near');
        f.deadlineAt = epoch+1800000;
        await admission.runWithRemoteDecision(f);
        expect(f.log).toHaveBeenCalledWith(expect.stringContaining('remote timeout 1080000 (phase deadline'));
        expect(f.log).toHaveBeenCalledWith(expect.stringContaining('localReserve 600000 default'));
      }
    }
  });
  it.each(['-1','0.5','3600001','0','3600000'])('E3: reserve env %s cannot change the rolling reserve', async value => {
    begin(); const f = fixture({env:{WE_HEAVY_PHASE_LOCAL_RESERVE_MS:value}});
    await admission.runWithRemoteDecision(f);
    expect(f.log).toHaveBeenCalledWith(expect.stringContaining('localReserve 360000 rolling'));
    expect(f.log).toHaveBeenCalledWith(expect.stringContaining('remote timeout 1320000 (phase deadline'));
  });
  it.each(['0','3600000'])('E3: reserve env %s cannot change the default or permit a short dispatch', async value => {
    begin(); const f = fixture({env:{WE_HEAVY_PHASE_LOCAL_RESERVE_MS:value},deadlineAt:epoch+900000,
      readMinutes:() => ({minutes:{},source:{}})});
    expect(await admission.runWithRemoteDecision(f)).toEqual({handled:false});
    expect(f.remoteExec).not.toHaveBeenCalled(); expect(markers(f)).toEqual([]);
    expect(f.log).toHaveBeenCalledWith(expect.stringContaining('phase-deadline-near'));
    expect(readFileSync(join(f.lockRoot,'remote-fallbacks.jsonl'),'utf8')).toContain('phase-deadline-near');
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
  it.each(['bad','1.5','','9007199254740992',String(epoch-1),String(epoch),'0'])('E4: malformed or expired deadline %s records local refusal without dispatch', async raw => {
    begin();
    const env = {WE_FORGE_GATE_DISPATCH:'1',WE_VERIFY_PHASE_DEADLINE_MS:raw}; const log = vi.fn();
    const handoff = admission.consumePhaseDeadline(env,{clock:() => epoch,log});
    const reason = /^\d+$/.test(raw) && Number.isSafeInteger(Number(raw)) ? 'phase-deadline-near' : 'phase-deadline-invalid';
    const f = fixture({...handoff,env,log,targetExec:vi.fn()});
    expect(await admission.runWithRemoteDecision(f)).toEqual({handled:false});
    expect(env).toEqual({}); expect(f.remoteExec).not.toHaveBeenCalled(); expect(f.targetExec).not.toHaveBeenCalled();
    expect(markers(f)).toEqual([]); expect(log).toHaveBeenCalledWith(expect.stringContaining(reason));
    expect(readFileSync(join(f.lockRoot,'remote-fallbacks.jsonl'),'utf8')).toContain(reason);
  });
  it('a missing deadline preserves ordinary remote admission', async () => {
    begin(); const env = {WE_FORGE_GATE_DISPATCH:'1'};
    const f = fixture({env,...admission.consumePhaseDeadline(env,{clock:() => epoch,log:vi.fn()})});
    expect(await admission.runWithRemoteDecision(f)).toMatchObject({handled:true,exitCode:0});
    expect(f.remoteExec).toHaveBeenCalledTimes(1); expect(env).toEqual({});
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
    begin(); const f = fixture({env:{WE_HEAVY_SIGNAL_CANCEL_WAIT_MS:'50'},deadlineAt:epoch+1200100,
      readMinutes:() => ({minutes:{},source:{}})});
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
  it.each([1,254])('E6: a run-bound non-zero verdict %i during deadline cancellation remains the phase result', async code => {
    const answer = {mode:'remote',code,run:RUN};
    const {f,result} = await cancelCase(answer);
    expect(result).toEqual({handled:true,exitCode:code,remoteResult:answer});
    expect(markers(f)).toEqual([]);
    expect(f.log).not.toHaveBeenCalledWith(expect.stringContaining('falling back to local admission'));
  });
  it('the built-in executor preserves a verified red finish receipt when cancellation changes the SSH exit code', async () => {
    begin();
    const f = fixture({argv:['npm','run','test:unit','--','fixture.test.mjs'],
      env:{WE_HEAVY_SIGNAL_CANCEL_WAIT_MS:'50'}, deadlineAt:epoch+1200100,
      readMinutes:() => ({minutes:{},source:{}})});
    writeFileSync(join(f.cwd,'package-lock.json'), '{"lockfileVersion":3,"packages":{}}\n');
    writeFileSync(join(f.cwd,'fixture.test.mjs'), 'fixture');
    let request, sshSignal, entered;
    const running = new Promise(resolve => { entered = resolve; });
    const exec = vi.fn(async call => {
      if (call.file === 'git') {
        const binding = bindingEvidence(call); if (binding) return binding;
        const args = gitArgs(call);
        if (args.join(' ') === 'rev-parse HEAD') return {code:0, stdout:Buffer.from('a'.repeat(40)+'\n')};
        if (args.includes('-i')) return {code:0, stdout:Buffer.alloc(0)};
        const files = ['package-lock.json','fixture.test.mjs'];
        const records = args.includes('--stage') ? files.map(name => {
          const content = readFileSync(join(f.cwd,name));
          const oid = createHash('sha1').update(`blob ${content.length}\0`).update(content).digest('hex');
          return `100644 ${oid} 0\t${name}`;
        }) : files;
        return {code:0, stdout:Buffer.from(records.join('\0')+'\0')};
      }
      if (call.file === 'rsync') return {code:0};
      if (call.file === 'ssh') {
        const command = call.args.at(-1);
        if (command === 'true') return {code:0};
        if (command.endsWith(' bases')) return {code:254, stdout:''};
        if (command.endsWith(' prepare')) {
          const {nonce} = JSON.parse(call.input);
          return {code:0, stdout:JSON.stringify({run:'r-'+nonce, capabilities:{commandClasses:1,gitWorktree:2}})};
        }
        if (command.endsWith(' run')) {
          request = JSON.parse(call.input); sshSignal = call.signal; entered();
          return new Promise(resolve => call.signal.addEventListener('abort', () => resolve({code:143,stdout:''}), {once:true}));
        }
        if (command.endsWith(' finish')) {
          expect(JSON.parse(call.input)).toEqual({nonce:request.nonce,run:request.run,cancel:true});
          const {v,nonce,run,inputDigest,argvDigest,lock,manifestDigest} = request;
          return {code:0, stdout:JSON.stringify({v,nonce,run,inputDigest,argvDigest,lock,manifestDigest,phase:'test',code:1})};
        }
      }
      throw Error(`Unexpected transport call: ${call.file} ${call.args.join(' ')}`);
    });
    let remoteResult;
    f.remoteExec = admission.createRemoteExec({policy:f.policy, importClient:async () => ({runRemote:async options => {
      remoteResult = await runRemote({...options,exec,listFiles:async () => ['package-lock.json','fixture.test.mjs'],log:vi.fn()});
      return remoteResult;
    }})});
    const {run} = await start(f);
    await running;
    expect(markers(f)).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(570050);
    expect(sshSignal.aborted).toBe(true);
    expect(await run).toMatchObject({handled:true,exitCode:1,remoteResult:{mode:'remote',code:1,run:request.run}});
    expect(remoteResult).toMatchObject({mode:'remote',code:1,run:request.run});
    expect(markers(f)).toEqual([]);
    expect(f.log).not.toHaveBeenCalledWith(expect.stringContaining('falling back to local admission'));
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
