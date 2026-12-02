/** Loaded Forge can publish its confirmed result a minute after the client timeout. */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, existsSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO_ROOT = resolve(fileURLToPath(import.meta.url), '../../../../..');

// Run in a subprocess so the behavioral fix probe is synchronous for the shared break registry,
// and its virtual timers cannot affect another scenario. No source-text/version heuristic.
export function probeTimeoutCancelWait(root = REPO_ROOT, waitMs) {
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import { runTimeoutCancelWaitCase } from ${JSON.stringify(import.meta.url)};
    console.log(JSON.stringify(await runTimeoutCancelWaitCase(${JSON.stringify(root)}, ${JSON.stringify(waitMs)})));
  `], {encoding:'utf8', timeout:10000, maxBuffer:65536});
  if (child.error || child.status !== 0) return {violations:['timeout probe failed'], detail:child.error?.message ?? child.stderr};
  try { return JSON.parse(child.stdout); }
  catch { return {violations:['timeout probe returned unreadable evidence']}; }
}

export async function runTimeoutCancelWaitCase(root, waitMs) {
  const { mock } = await import('node:test');
  const { runWithRemoteDecision, resolveAdmissionPolicy } = await import(pathToFileURL(join(root,'scripts/readiness/heavy-admission.mjs')));
  const { easternTimestamp } = await import(pathToFileURL(join(root,'scripts/readiness/forge-exec-run.mjs')));
  const scratch = mkdtempSync(join(process.env.TMPDIR, 'soak-forge-cancel-wait-'));
  const turn = () => new Promise(setImmediate);
  const run = 'r-' + 'd'.repeat(32), code = 7;
  let dispatched, aborted = false;
  const ready = new Promise(resolve => { dispatched = resolve; });
  mock.timers.enable({apis:['Date','setTimeout'], now:Date.now()});
  try {
    const pending = runWithRemoteDecision({
      argv:['npx','vitest','run','fixture.test.mjs'], cwd:scratch, lockRoot:join(scratch,'heavy'),
      env:{WE_HEAVY_TIMEOUT_CANCEL_DELIVERY_WAIT_MS:'0',WE_HEAVY_TIMEOUT_CANCEL_ACK_WAIT_MS:'0',...(waitMs === undefined ? {} : {WE_HEAVY_TIMEOUT_CANCEL_WAIT_MS:String(waitMs)})}, timeoutMs:20,
      policy:resolveAdmissionPolicy({platform:{remote:{enabled:true,mode:'always',maxConcurrent:1}}}),
      hostOverloaded:() => false, loadPerCore:() => 0, log:() => {},
      // Default targets now require readiness discovery; keep this timeout scenario hermetic.
      targetExec:async () => ({code:0}),
      readTelemetry:async () => ({sampledAtET:easternTimestamp(Date.now()),cores:8,loadPerCore:0.1,
        memFreePct:90,activeRuns:0,recent:[]}),
      remoteExec:({onRun,signal}) => new Promise(resolve => {
        onRun(run);
        signal.addEventListener('abort', () => {
          aborted = true;
          setTimeout(() => resolve({mode:'remote',code,run}), 60000);
        }, {once:true});
        dispatched();
      }),
    });
    // Admission has finished all async setup before advancing the run timeout.
    await ready;
    await turn();
    mock.timers.tick(20);
    await turn();
    const marker = join(scratch,'remote','slot-0.unconfirmed');
    const heldDuringCancel = existsSync(marker) && existsSync(marker+'.run');
    if (waitMs !== undefined && waitMs < 60000) {
      mock.timers.tick(waitMs); await turn();
      mock.timers.tick(1); await turn();
      mock.timers.tick(60000-waitMs); await turn();
    } else {mock.timers.tick(60000); await turn();}
    const result = await pending;
    const violations = [];
    if (!aborted || !heldDuringCancel) violations.push('timeout did not retain the in-flight slot');
    if (result.exitCode !== code || result.remoteResult?.run !== run) violations.push('late confirmed result lost: '+JSON.stringify(result));
    if (existsSync(marker) || existsSync(marker+'.run')) violations.push('confirmed execution still holds its slot');
    return {violations,exitCode:result.exitCode,heldDuringCancel};
  } finally {
    mock.timers.reset();
    rmSync(scratch,{recursive:true,force:true});
  }
}

export function probeTimeoutCancelSent(root = REPO_ROOT) {
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import { runTimeoutCancelSentCase } from ${JSON.stringify(import.meta.url)};
    console.log(JSON.stringify(await runTimeoutCancelSentCase(${JSON.stringify(root)})));
  `], {encoding:'utf8',timeout:10000,maxBuffer:65536});
  if (child.error || child.status !== 0) return {violations:['cancel probe failed'],detail:child.error?.message ?? child.stderr};
  try {return JSON.parse(child.stdout);} catch {return {violations:['cancel probe returned unreadable evidence']};}
}

export async function runTimeoutCancelSentCase(root) {
  const {easternTimestamp} = await import(pathToFileURL(join(root,'scripts/readiness/forge-exec-run.mjs')));
  const {mock} = await import('node:test');
  const {runWithRemoteDecision,resolveAdmissionPolicy} = await import(pathToFileURL(join(root,'scripts/readiness/heavy-admission.mjs')));
  const scratch = mkdtempSync(join(process.env.TMPDIR,'soak-forge-cancel-sent-'));
  const turn = () => new Promise(setImmediate);
  const run = 'r-'+'e'.repeat(32);
  const logs=[];
  let ready, receipt, cancelSent=false, heldAtDispatch=false;
  const started = new Promise(resolve => {ready=resolve;});
  mock.timers.enable({apis:['Date','setTimeout'],now:Date.parse('2026-12-01T20:00:00Z')});
  const marker = join(scratch,'remote','slot-0.unconfirmed');
  try {
    const pending = runWithRemoteDecision({cwd:scratch,lockRoot:join(scratch,'heavy'),
      argv:['npx','vitest','run','fixture.test.mjs'],clock:()=>Date.now(),timeoutMs:20,
      env:{WE_HEAVY_TIMEOUT_CANCEL_WAIT_MS:'30',WE_HEAVY_TIMEOUT_CANCEL_DELIVERY_WAIT_MS:'100',WE_HEAVY_TIMEOUT_CANCEL_ACK_WAIT_MS:'60000'},
      policy:resolveAdmissionPolicy({platform:{remote:{enabled:true,mode:'always',maxConcurrent:1}}}),
      hostOverloaded:()=>false,loadPerCore:()=>0,targetExec:async()=>({code:0}),readCapability:()=>true,log:line=>logs.push(line),
      readTelemetry:async()=>({sampledAtET:easternTimestamp(Date.now()),cores:8,loadPerCore:0.1,memFreePct:90,activeRuns:0,recent:[]}),
      remoteExec:({onRun,cancelSignal,onCancelDispatched})=>new Promise(resolve=>{
        receipt=resolve;
        onRun(run,{nonce:'a'.repeat(32),slot:'forge-exec-1'});
        cancelSignal.addEventListener('abort',()=>{
          cancelSent=true;
          heldAtDispatch=existsSync(marker)&&existsSync(marker+'.run');
          onCancelDispatched();
        },{once:true});
        ready();
      }),
    });
    await Promise.race([started,pending.then(result=>{throw new Error('cancel probe never dispatched: '+JSON.stringify({result,logs}));})]); await turn();
    mock.timers.tick(20); await turn();
    mock.timers.tick(31); await turn();
    const heldBeforeReceipt=existsSync(marker)&&existsSync(marker+'.run');
    receipt({mode:'cancelled',terminated:true});
    const result=await pending;
    const markerClearedOnlyAfterReceipt=heldAtDispatch&&heldBeforeReceipt&&!existsSync(marker)&&!existsSync(marker+'.run');
    const violations=[];
    if (!cancelSent) violations.push('timeout never sent cancel');
    if (!markerClearedOnlyAfterReceipt || result.handled!==false) violations.push('marker lifecycle lacks verified termination');
    return {cancelSent,markerClearedOnlyAfterReceipt,violations};
  } finally {mock.timers.reset();rmSync(scratch,{recursive:true,force:true});}
}

export default {
  id:'forge-timeout-cancel-wait-too-short',
  title:'a Forge result confirmed 60 seconds after timeout releases the slot and returns its exit code',
  card:'Forge exit 124 / unconfirmed slots, 2026-11-18',
  fixedBy:{sha:'HEAD',where:'working tree',paths:['scripts/readiness/heavy-admission.mjs']},
  fixPresent(root) { return probeTimeoutCancelWait(root).violations.length === 0; },
  async run() { return probeTimeoutCancelWait(); },
  judge:report => report.violations,
};
