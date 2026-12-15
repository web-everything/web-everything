// @vitest-environment node
import {afterEach, describe, expect, it, vi} from 'vitest';
import {mkdtempSync, readFileSync, existsSync, writeFileSync, rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {spawn} from 'node:child_process';
import {once, EventEmitter} from 'node:events';
import * as watchdog from '../tree-watchdog.mjs';

const roots = [], children = [];
afterEach(async () => {
  vi.useRealTimers();
  for (const child of children.splice(0)) if (child.exitCode === null && child.signalCode === null) { const exit = once(child,'exit'); child.kill('SIGKILL'); await exit; }
  for (const root of roots.splice(0)) rmSync(root,{recursive:true,force:true});
});
function root() { const r = mkdtempSync(join(tmpdir(),'watchdog-cancel-')); roots.push(r); return r; }
const mark = (r,n,pid) => writeFileSync(join(r,`slot-${n}.unconfirmed`),JSON.stringify({pid}));
function stageFixture(extra = {}) {
  const r = root(); const sent = []; const flag = new Int32Array(new SharedArrayBuffer(8));
  mark(r,0,11); mark(r,1,11); mark(r,2,11); mark(r,3,90); mark(r,4,80);
  writeFileSync(join(r,'slot-5.unconfirmed'),'malformed'); writeFileSync(join(r,'not-a-marker'),JSON.stringify({pid:11}));
  return {args:{pid:10,kill:{marker:'PHASE=exact',remoteCancel:{root:r,graceMs:200}},flag},sent,
    io:{listProcesses:() => '10 1 10\n11 10 10\n80 1 80\n90 1 90',listMarked:() => [80],
      sendSignal:(pid,sig) => sent.push([pid,sig]), ...extra}};
}
describe('remote wrapper signal selection', () => {
  it('claims before signalling, deduplicates three markers and includes exact marked escapes only', () => {
    const f = stageFixture();
    f.io.sendSignal = (pid,sig) => { expect(f.args.flag[0]).toBe(3); f.sent.push([pid,sig]); };
    const result = watchdog.signalRemoteWrappers(f.args,f.io);
    expect(f.sent).toEqual([[11,'SIGTERM'],[80,'SIGTERM']]);
    expect(result.pids).toEqual([11,80]);
    expect(result.markers).toEqual(['slot-0.unconfirmed','slot-1.unconfirmed','slot-2.unconfirmed','slot-4.unconfirmed']);
  });
  it('a stopped watchdog claims nothing and never lists or signals', () => {
    const f = stageFixture({listProcesses:vi.fn()}); f.args.flag[0] = -1;
    expect(watchdog.signalRemoteWrappers(f.args,f.io)).toBeNull();
    expect(f.io.listProcesses).not.toHaveBeenCalled(); expect(f.sent).toEqual([]);
  });
  it.each(['throws','blank','malformed','oversized'])('skips unsafe process evidence (%s) but retains stage two', kind => {
    const f = stageFixture({listProcesses:() => { if (kind==='throws') throw Error('denied'); return kind==='blank'?'':kind==='malformed'?'unreadable':'x'.repeat(1048577); }});
    expect(watchdog.signalRemoteWrappers(f.args,f.io).pids).toEqual([]);
    expect(f.sent).toEqual([]); expect(f.args.flag[0]).toBe(3);
  });
  it('an unreadable marker root signals nobody and still claims the kill', () => {
    const f = stageFixture(); f.args.kill.remoteCancel.root=join(root(),'missing');
    expect(watchdog.signalRemoteWrappers(f.args,f.io).pids).toEqual([]); expect(f.args.flag[0]).toBe(3);
  });
  it('oversized markers are skipped and logged with the hard-kill fallback', () => {
    const f = stageFixture(); writeFileSync(join(f.args.kill.remoteCancel.root,'slot-0.unconfirmed'),' '.repeat(65537));
    const result = watchdog.signalRemoteWrappers(f.args,f.io);
    expect(result.markers).not.toContain('slot-0.unconfirmed'); expect(result.skipped).toContainEqual(expect.objectContaining({reason:'marker-unreadable'}));
  });
});
describe('signal-stage scheduling', () => {
  it.each([true,false])('stage two survives a stop race after immediate wrapper exit (remoteCancel=%s)', async enabled => {
    vi.useFakeTimers(); vi.setSystemTime(10000);
    const flag = new Int32Array(new SharedArrayBuffer(8)); const port = new EventEmitter(); port.postMessage=vi.fn();
    const fire = vi.fn(({flag}) => { expect(flag[0]).toBe(enabled?3:0); flag[0]=2; });
    const f = stageFixture(); f.args.flag=flag;
    const kill = enabled?f.args.kill:{};
    const run = watchdog.runTreeWatchdog({pid:10,deadline:11000,kill,flag},port,
      {...f.io,fire,now:() => Date.now(),isAlive:() => false,exit:() => {},sendSignal:() => { Atomics.compareExchange(flag,0,0,-1); port.emit('message','stop'); }});
    await vi.advanceTimersByTimeAsync(enabled?800:999);
    if (enabled) { expect(fire).toHaveBeenCalledTimes(1); expect(flag[0]).toBe(2); }
    else { expect(fire).not.toHaveBeenCalled(); await vi.advanceTimersByTimeAsync(1); expect(fire).toHaveBeenCalledTimes(1); }
    await run;
  });
  it('an ignoring wrapper gets no extra time beyond the original deadline', async () => {
    vi.useFakeTimers(); vi.setSystemTime(10000);
    const f = stageFixture(); const fire = vi.fn(({flag}) => { flag[0]=2; });
    const port = new EventEmitter(); port.postMessage=vi.fn();
    await watchdog.runTreeWatchdog({...f.args,deadline:11000},port,{...f.io,fire,now:() => Date.now(),isAlive:() => true,exit:() => {}});
    await vi.advanceTimersByTimeAsync(800); expect(f.sent).toHaveLength(2); expect(fire).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200); expect(fire).toHaveBeenCalledTimes(1);
  });
});
describe('worker failure while stage three owns the kill', () => {
  it.each([['throw',false],['throw',true],['exit',false]])('%s after claim (stop=%s) still kills and settles after sweeps', async (mode,stop) => {
    const r = root(); const child = spawn(process.execPath,['-e','setTimeout(()=>process.exit(99),4000)'],{cwd:r,env:{},stdio:'ignore'}); children.push(child);
    await once(child,'spawn');
    const module = join(r,'worker.mjs');
    writeFileSync(module,`export function runTreeWatchdog({flag},port) {
      Atomics.compareExchange(flag,0,0,3); port.postMessage({type:'stage1',pids:[],markers:[]});
      setTimeout(() => { ${mode==='throw'?"throw Error('stage-crash')":"process.exit(0)"}; },100);
    }`);
    const warning = vi.fn(); const swept = []; let stopped; let stage;
    const stageSeen = new Promise(r => { stage=r; });
    const exited = once(child,'exit');
    const w = watchdog.startTreeWatchdog({pid:child.pid,timeoutMs:3000,moduleUrl:pathToFileURL(module).href,clock:Date.now,
      warn:warning,onStage1:() => { if (stop) stopped=w.stop(); stage(); },
      killTree:(pid,sig,{afterTree}) => { process.kill(pid,sig); afterTree(); swept.push('escape-sweep'); }});
    try {
      await stageSeen;
      expect(w.fired()).toBe(true);
      await w.settled(2000);
      expect(swept).toEqual(['escape-sweep']);
      expect(await exited).toEqual([null,'SIGKILL']);
      expect(warning).toHaveBeenCalledWith(expect.stringContaining('signal stage'));
      await stopped;
    } finally { await w.stop(); }
  },5000);
  it('a real wrapper removes its marker on the sole SIGTERM before the final sweep', async () => {
    const r = root(); const marker=join(r,'slot-0.unconfirmed');
    const child = spawn(process.execPath,['-e',`const fs=require('node:fs');const file=${JSON.stringify(marker)};
      fs.writeFileSync(file,JSON.stringify({pid:process.pid}));process.on('SIGTERM',()=>{fs.unlinkSync(file);process.exit(143)});
      process.stdout.write('ready');setTimeout(()=>process.exit(99),4000);`],{cwd:r,env:{},stdio:['ignore','pipe','ignore']}); children.push(child);
    await once(child.stdout,'data'); const exited=once(child,'exit');
    const module=join(r,'worker.mjs'); const sweptFile=join(r,'swept');
    // The fixture provides a complete synthetic listing: no ps, host env or unrelated process can be read.
    writeFileSync(module,`import {runTreeWatchdog as supervise} from ${JSON.stringify(new URL('../tree-watchdog.mjs',import.meta.url).href)};
      import {existsSync,writeFileSync} from 'node:fs';
      export function runTreeWatchdog(data,port){return supervise(data,port,{
        listProcesses:()=>${JSON.stringify(child.pid + ' 10 10' + String.fromCharCode(10) + '10 1 10')},listMarked:()=>[],
        isAlive:()=>existsSync(${JSON.stringify(marker)}),
        fire:({flag})=>{if(existsSync(${JSON.stringify(marker)}))throw Error('marker still present');writeFileSync(${JSON.stringify(sweptFile)},'swept');Atomics.store(flag,0,2)}
      })}`);
    const w=watchdog.startTreeWatchdog({pid:10,timeoutMs:2000,kill:{remoteCancel:{root:r,graceMs:1200}},moduleUrl:pathToFileURL(module).href,clock:Date.now});
    try { expect(await exited).toEqual([143,null]); await w.stop(); await w.settled(); expect(w.fired()).toBe(true); expect(existsSync(marker)).toBe(false); expect(readFileSync(sweptFile,'utf8')).toBe('swept'); }
    finally { await w.stop(); }
  },6000);
});
