// @vitest-environment node
import {afterEach, describe, expect, it, vi} from 'vitest';
import source from '../verify-lane.mjs?raw';
import {runInNewContext} from 'node:vm';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import * as admission from '../readiness/heavy-admission.mjs';

const roots=[];
afterEach(() => {for(const r of roots.splice(0))rmSync(r,{recursive:true,force:true});});
async function execute({forgeDispatch=true,env={},stage=false,timeoutMs=1800000}={}) {
  const root=mkdtempSync(join(tmpdir(),'verify-deadline-')); roots.push(root);
  const child=new EventEmitter(); child.pid=12345; child.stdout=new PassThrough(); child.stderr=new PassThrough();
  const options=[]; const stderr=[];
  const spawn=vi.fn(() => child);
  const context={FORCE_LOCAL:false,process:{env,stderr:{write:s=>stderr.push(s)}},currentAdmission:{ok:!forgeDispatch},
    mkdtempSync,join,tmpdir:()=>root,rmSync,REPO:root,ADMISSION_LOCK_ROOT:join(root,'heavy'),
    resolveSignalCancelWaitMs:admission.resolveSignalCancelWaitMs,remoteMarkerRoot:admission.remoteMarkerRoot,
    Date:class extends Date{static now(){return 1800000000000;}},
    createFailureCollector:()=>({push(){},finish:()=>null}),createOutputTail:()=>({push(){},finish:()=>[]}),
    MAX_TIMEOUT_LOG_BYTES:1000,randomBytes:()=>Buffer.from('fixture'),Buffer,spawn,writeAllSync:()=>{},
    ADMISSION_HELD_ENV:'WE_HEAVY_ADMISSION_HELD',FAST_RUN_TIMEOUT_ENV:'WE_HEAVY_FAST_RUN_TIMEOUT_MS',
    GATE_PHASE_MARKER_ENV:'PHASE',SHARD_LOCAL_ENV:'SHARD_LOCAL',SCAN_FILES_ENV:'SCAN_FILES',SCAN_ROOT_ENV:'SCAN_ROOT',
    setTimeout,clearTimeout,SLOT_HEARTBEAT_MS:1000,HEAVY_ADMISSION_MODULE:'unused',ADMISSION_CAP:1,
    startTreeWatchdog:o=>{options.push(o);return {stop:async()=>{},fired:()=>stage,settled:async()=>{},treeKillUnverified:()=>false};},
    readRemoteReport:()=>[],phaseRunLocation:()=>({location:'local'}),treeKillUnverified:false};
  const start=source.indexOf('async function runGate('),end=source.indexOf('// #5141',start);
  const run=runInNewContext(`${source.slice(start,end)};runGate`,context);
  const pending=run('fixture',[],{forgeDispatch,timeout:{ms:timeoutMs,source:'fixture',workers:null}});
  child.emit('close',stage?143:0,null);
  return {result:await pending,env:spawn.mock.calls[0][2].env,kill:options[0].kill,stderr:stderr.join(''),root};
}
describe('verify phase deadline handoff and watchdog',()=>{
  it('a Forge phase receives its absolute stop time and the shared remote marker root',async()=>{
    const r=await execute();
    expect(r.env.WE_VERIFY_PHASE_DEADLINE_MS).toBe(String(1800000000000+1800000-120000));
    expect(r.kill.remoteCancel).toEqual({root:join(r.root,'remote'),graceMs:120000});
    expect(r.stderr).toContain('phase deadline '); expect(r.stderr).toContain('stop stage at -120000ms');
  });
  it('a local phase receives neither, even with an inherited deadline',async()=>{
    const r=await execute({forgeDispatch:false,env:{WE_VERIFY_PHASE_DEADLINE_MS:'old'}});
    expect(r.env).not.toHaveProperty('WE_VERIFY_PHASE_DEADLINE_MS'); expect(r.kill).not.toHaveProperty('remoteCancel');
  });
  it.each([false,true])('E1: an inherited deadline-off value cannot disable either safeguard (env-off=%s)',async proof=>{
    const r=await execute({env:{WE_VERIFY_PHASE_DEADLINE_OFF:'1',...(proof?{WE_VERIFY_PHASE_DEADLINE_ENV_OFF:'1'}:{})}});
    expect(r.env.WE_VERIFY_PHASE_DEADLINE_MS).toBe(String(1800000000000+1800000-120000));
    expect(r.kill.remoteCancel).toEqual({root:join(r.root,'remote'),graceMs:120000});
    expect(r.stderr).toContain('phase deadline '); expect(r.stderr).toContain('stop stage at -120000ms');
  });
  it('E2: an inherited deadline-env-off value cannot suppress the deadline',async()=>{
    const r=await execute({env:{WE_VERIFY_PHASE_DEADLINE_ENV_OFF:'1'}});
    expect(r.env.WE_VERIFY_PHASE_DEADLINE_MS).toBe(String(1800000000000+1800000-120000));
    expect(r.kill.remoteCancel).toEqual({root:join(r.root,'remote'),graceMs:120000});
    expect(r.stderr).toContain('phase deadline '); expect(r.stderr).toContain('stop stage at -120000ms');
  });
  it('E5: a short phase keeps its deadline but skips the signal stage below 35 seconds',async()=>{
    const r=await execute({timeoutMs:100000});
    expect(r.env.WE_VERIFY_PHASE_DEADLINE_MS).toBe(String(1800000000000+100000-25000));
    expect(r.kill).not.toHaveProperty('remoteCancel');
    expect(r.stderr).toContain('signal stage skipped');
  });
  it('stage-one termination preserves the infrastructure timeout instead of a test verdict',async()=>{
    const r=await execute({stage:true}); expect(r.result).toMatchObject({timedOut:true,signal:'SIGKILL'});
    expect(r.stderr).toContain('recorded as a timeout, not a test verdict');
  });
});
