// @vitest-environment node
import {it, expect, vi, afterEach} from 'vitest';
import {mkdtempSync, writeFileSync, readFileSync, rmSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {EventEmitter, once} from 'node:events';
import {PassThrough, Writable} from 'node:stream';
import {keepAliveScript} from '../../lib/test-keepalive.mjs';
import {bindingEvidence, gitArgs} from './fixtures/forge-bound-git.mjs';
import {runRemote, defaultExec} from '../remote-exec.mjs';
const {spawn}=vi.hoisted(()=>({spawn:vi.fn()}));
vi.mock('node:child_process',async original=>({...await original(),spawn}));
const roots=[];
afterEach(()=>{vi.useRealTimers();spawn.mockReset();for(const root of roots.splice(0))rmSync(root,{recursive:true,force:true});});
const command=o=>o.file==='ssh'?o.args.at(-1).split(' ').at(-1):o.file;
function childProcess(timeout){
  const child=new EventEmitter();child.stdout=new PassThrough();child.stderr=new PassThrough();child.stdin=new Writable({write(c,e,cb){cb();}});
  let timer;
  child.kill=vi.fn(signal=>{clearTimeout(timer);queueMicrotask(()=>child.emit('close',null,signal));});
  if(timeout)timer=setTimeout(()=>child.kill('SIGKILL'),timeout);
  return child;
}
function fixture({code=0,bad,kind='unit',ended=true}={}) {
  const cwd=mkdtempSync(join(process.env.TMPDIR,'ended-signal-'));roots.push(cwd);
  writeFileSync(join(cwd,'package-lock.json'),'{"lockfileVersion":3,"packages":{}}\n');writeFileSync(join(cwd,'a.test.mjs'),'export {};');
  const controller=new AbortController();let state;
  const f={sshOptions:[],cwd,env:{NODE_ENV:'test'},clock:()=>Date.parse('2026-12-14T12:00:00Z'),runId:'test-ended01',disableDelta:true,
    argv:kind==='standards'?['npm','run','check:standards']:kind==='guard'?['npx','vitest','run','a.test.mjs','--reporter=default','--reporter=json',`--outputFile.json=${join(cwd,'report.json')}`]:['npm','run','test:unit','--','a.test.mjs'],
    listFiles:async()=>['package-lock.json','a.test.mjs'],endedSignal:ended?controller.signal:undefined,controller,log:vi.fn()};
  f.run=async o=>{if(ended)controller.abort();return {code:ended?143:code,stdout:''};};
  f.finish=async()=>({code:0,stdout:JSON.stringify({v:1,nonce:state.nonce,run:state.run,inputDigest:state.inputDigest,argvDigest:state.argvDigest,
    lock:state.lock,manifestDigest:state.manifestDigest,phase:'test',code,...(bad==='nonce'?{nonce:'b'.repeat(32)}:bad==='run'?{run:'r-'+'b'.repeat(32)}:{})})});
  f.exec=vi.fn(async o=>{
    if(o.file==='git'){
      const bound=bindingEvidence(o);if(bound)return bound;
      if(o.args.includes('-i'))return {code:0,stdout:Buffer.alloc(0)};
      if(gitArgs(o)[0]==='check-ignore')return {code:1,stdout:Buffer.alloc(0)};
      if(gitArgs(o).join(' ')==='rev-parse HEAD')return {code:0,stdout:'a'.repeat(40)+'\n'};
      const files=['package-lock.json','a.test.mjs'];
      return {code:0,stdout:Buffer.from((o.args.includes('--stage')?files.map(name=>{const content=readFileSync(join(cwd,name));return `100644 ${createHash('sha1').update(`blob ${content.length}\0`).update(content).digest('hex')} 0\t${name}`;}):files).join('\0')+'\0')};
    }
    if(o.file==='rsync')return {code:0,stdout:''};
    const cmd=command(o);
    if(cmd==='true')return {code:0,stdout:''};
    if(cmd==='prepare'){state=JSON.parse(o.input);state.run='r-'+state.nonce;return {code:0,stdout:JSON.stringify({run:state.run,capabilities:{siblings:1,commandClasses:1,gitWorktree:2}})};}
    if(cmd==='run'){state={...state,...JSON.parse(o.input)};return f.run(o);}
    if(cmd==='finish')return f.finish(o);
    throw new Error('Unexpected fixture IO '+cmd);
  });
  return f;
}
it.each([0,3])('E1 stops local ssh without cancel and accepts verified receipt code %i',async code=>{
  const f=fixture({code});let child;
  spawn.mockImplementation(()=>child=childProcess());
  f.run=o=>{const pending=defaultExec(o);f.controller.abort();return pending;};
  const result=await runRemote(f);expect(result).toMatchObject({mode:'remote',code,endedBy:'mesa-finished'});
  expect(child.kill).toHaveBeenCalledWith('SIGTERM');
  const finish=f.exec.mock.calls.map(([o])=>o).find(o=>command(o)==='finish');expect(JSON.parse(finish.input)).not.toHaveProperty('cancel');expect(finish.timeout).toBe(30000);
});
it.each(['nonce','run'])('E2 refuses mismatching receipt %s',async bad=>{expect(await runRemote(fixture({bad}))).toMatchObject({mode:'unconfirmed',reason:'ambiguous-result'});});
it('E3 finish after an ended stream has a 30 second process bound',async()=>{
  const f=fixture();let child,started;
  const ready=new Promise(resolve=>started=resolve);
  f.finish=o=>{vi.useFakeTimers();spawn.mockImplementation((file,args,opts)=>child=childProcess(opts.timeout));const result=defaultExec(o);started();return result;};
  const result=runRemote(f);await ready;await vi.advanceTimersByTimeAsync(30000);
  expect(child.kill).toHaveBeenCalledWith('SIGKILL');expect(await result).toMatchObject({mode:'unconfirmed'});
});
it.skipIf(process.platform==='win32')('E8 watchdog bounds an in-flight real finish and kills its process group before reporting',async()=>{
  const f=fixture({ended:false});f.endedSignal=f.controller.signal;
  const {spawn:realSpawn}=await vi.importActual('node:child_process');
  const kill=vi.spyOn(process,'kill');
  let child,descendant,started,settled=false;
  const ready=new Promise(resolve=>started=resolve);
  f.finish=o=>{
    vi.useFakeTimers();
    spawn.mockImplementation((file,args,opts)=>{
      child=realSpawn(process.execPath,['-e',keepAliveScript({prelude:`
        const {spawn}=require('node:child_process');
        const descendant=spawn(process.execPath,['-e',${JSON.stringify(keepAliveScript())}],{stdio:'inherit'});
        descendant.on('spawn',()=>process.stdout.write(JSON.stringify({pid:descendant.pid})+'\\n'));
      `})],opts);
      child.stdout.once('data',chunk=>{descendant=JSON.parse(String(chunk)).pid;started();});
      return child;
    });
    return defaultExec(o);
  };
  const result=runRemote(f).then(value=>{settled=true;return value;});
  try {
    await ready;
    await vi.advanceTimersByTimeAsync(40000);
    expect(settled).toBe(false); // A normal finish has no new lifetime limit.
    f.controller.abort();
    await vi.advanceTimersByTimeAsync(29999);
    expect(settled).toBe(false);expect(()=>process.kill(child.pid,0)).not.toThrow();
    const closed=once(child,'close');
    await vi.advanceTimersByTimeAsync(1);
    // Assert before awaiting close so the broken implementation fails without hanging.
    expect(kill).toHaveBeenCalledWith(-child.pid,'SIGKILL');
    await closed;
    expect(await result).toMatchObject({mode:'unconfirmed',reason:'ambiguous-result'});
    expect(()=>process.kill(child.pid,0)).toThrow();
    // close waits for the inherited stdout/stderr pipes held by the descendant.
    expect(child.stdout.readableEnded).toBe(true);
  } finally {
    if(child){try{process.kill(-child.pid,'SIGKILL');}catch{}child.kill('SIGKILL');}
    if(descendant){try{process.kill(descendant,'SIGKILL');}catch{}}
    kill.mockRestore();
  }
});
it.each([false,true])('E9 finish waits for close after the watchdog kill, already ended=%s',async ended=>{
  const f=fixture({ended});f.endedSignal=f.controller.signal;
  let child,started,settled=false;
  const ready=new Promise(resolve=>started=resolve);
  f.finish=o=>{
    vi.useFakeTimers();
    spawn.mockImplementation(()=>{child=childProcess();child.kill=vi.fn();return child;});
    const pending=defaultExec(o);started();return pending;
  };
  const result=runRemote(f).then(value=>{settled=true;return value;});
  await ready;f.controller.abort();await vi.advanceTimersByTimeAsync(30000);
  expect(child.kill).toHaveBeenCalledWith('SIGKILL');expect(settled).toBe(false);
  child.emit('close',null,'SIGKILL');
  expect(await result).toMatchObject({mode:'unconfirmed',reason:'ambiguous-result'});
  expect(vi.getTimerCount()).toBe(0);
});
it('E4 absent ended signal keeps run and finish protocol payloads',async()=>{
  const f=fixture({ended:false});expect(await runRemote(f)).toMatchObject({mode:'remote',code:0});
  const calls=f.exec.mock.calls.map(([o])=>o),run=calls.find(o=>command(o)==='run'),finish=calls.find(o=>command(o)==='finish');
  const payload=JSON.parse(run.input);expect(Object.keys(payload).sort()).toEqual(['argv','argvDigest','env','inputDigest','lock','manifest','manifestDigest','nonce','run','v']);
  expect(run.args).toEqual(['--','forge','sudo -n -u ops /usr/local/libexec/forge-exec-run.mjs run']);
  expect(finish.input).toBe(JSON.stringify({nonce:payload.nonce,run:payload.run}));expect(run.endedSignal).toBeUndefined();
});
it.each([false,true])('E7 slow normal finish preserves the verdict with ended signal present=%s',async present=>{
  const f=fixture({ended:false});
  if(present)f.endedSignal=f.controller.signal;
  let started;const ready=new Promise(resolve=>started=resolve);
  const finish=f.finish;let child;
  f.finish=o=>{
    vi.useFakeTimers();
    spawn.mockImplementation((file,args,opts)=>{
      child=childProcess(opts.timeout);
      setTimeout(async()=>{child.stdout.end((await finish(o)).stdout);child.emit('close',0,null);},40000);
      return child;
    });
    const pending=defaultExec(o);started();return pending;
  };
  const result=runRemote(f);await ready;await vi.advanceTimersByTimeAsync(40000);
  expect(await result).toMatchObject({mode:'remote',code:0});expect(child.kill).not.toHaveBeenCalled();
  f.controller.abort();await vi.advanceTimersByTimeAsync(30000);
  expect(child.kill).not.toHaveBeenCalled();expect(vi.getTimerCount()).toBe(0);
});
it.each(['standards','guard'].flatMap(kind=>[0,1].map(code=>[kind,code])))('E5 %s ended output code %i cannot provide an unverified green',async(kind,code)=>{
  expect(await runRemote(fixture({kind,code}))).toMatchObject(code===0?{mode:'cancelled',terminated:true,reason:'ended-stream-output-unverified'}:{mode:'remote',code:1});
});
it.each(['ENOENT: missing inputs','checker skipped: missing inputs'].flatMap(line=>
  ['stdout','stderr','both'].flatMap(stream=>[false,true].map(newline=>[line,stream,newline]))
))('E5 ended red standards reruns incomplete output: %s, %s, newline=%s',async(line,stream,newline)=>{
  const f=fixture({kind:'standards',code:1});
  f.run=async o=>{
    if(stream!=='stderr')o.onOutput(line+(newline?'\n':''),'stdout');
    if(stream!=='stdout')o.onOutput(line+(newline?'\n':''),'stderr');
    f.controller.abort();
    return {code:143,stdout:''};
  };
  expect(await runRemote(f)).toMatchObject({mode:'cancelled',terminated:true,code:1,reason:'incomplete-standards-inputs',detail:line});
});
it('E6 cancellation finish is unbounded by the new finish timeout',async()=>{
  const f=fixture();const cancel=new AbortController();f.cancelSignal=cancel.signal;
  f.run=async()=>{f.controller.abort();cancel.abort();return {code:143,stdout:''};};
  let started,finishOptions;const ready=new Promise(resolve=>started=resolve);
  const finish=f.finish;f.finish=o=>{finishOptions=o;vi.useFakeTimers();started();return new Promise(resolve=>setTimeout(async()=>resolve(await finish(o)),40000));};
  const result=runRemote(f);await ready;
  expect(f.endedSignal.aborted).toBe(true);expect(JSON.parse(finishOptions.input).cancel).toBe(true);
  expect(finishOptions.timeout).toBeUndefined();expect(finishOptions.timeoutSignal).toBeUndefined();
  await vi.advanceTimersByTimeAsync(40000);expect(await result).toMatchObject({mode:'cancelled',terminated:true});
});
