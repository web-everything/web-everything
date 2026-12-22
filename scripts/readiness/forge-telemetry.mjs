#!/usr/bin/env node
import {execFile} from 'node:child_process';
import {realpathSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {parseTelemetry, formatTelemetry} from './forge-exec-run.mjs';
export {parseTelemetry, formatTelemetry};

export async function readForgeTelemetry({host='forge',exec=execFile,signal}={}) {
  if(!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(host))throw new Error('Invalid host');
  const output=await new Promise((resolve,reject)=>{
    const child=exec('ssh',[
    '-o','BatchMode=yes','-o','ConnectTimeout=5',host,
    'sudo -n -u ops /usr/local/libexec/forge-exec-run.mjs telemetry',
  ],{encoding:'utf8',maxBuffer:65536,timeout:8000,signal},(error,stdout,stderr)=>{
    if(!error)return resolve({stdout,stderr});
    // Mark only connection-level failures (ssh exit 255, timeout kill) so the health check may re-read after a ping.
    // Oversized output and remote-command failures stay unmarked and keep failing closed.
    const failure=new Error('forge-unreachable');
    failure.detail=`${error.code===255?'ssh exit 255':error.killed?'ssh timeout':'ssh error '+(error.code??'')}: ${String(stderr||error.message||'').replace(/\s+/g,' ').trim()}`.slice(0,200);
    failure.transport=error.code===255||error.code==='ETIMEDOUT'||(error.killed===true&&error.code==null);
    failure.answered=Number.isInteger(error.code)&&error.code!==255&&!error.killed;
    reject(failure);
  });
    // The command/argv stays legacy-compatible. Old runners ignore the stdin envelope.
    if (child?.stdin) {
      child.stdin.on('error',()=>{}); // an old runner may close stdin before reading it
      child.stdin.end(JSON.stringify({capabilities:{limits:1,deploy:1}}));
    }
  });
  let value;
  try { value=parseTelemetry(output.stdout); }
  catch(error) { error.answered=true; throw error; }
  // Stderr is untrusted remote text. Only the bounded record-name grammar is printable.
  const reports=String(output.stderr??'').split('\n').filter(line=>line.startsWith('forge-exec-run: telemetry-skipped'));
  if(reports.length){
    const match=reports.length===1&&/^forge-exec-run: telemetry-skipped count=([1-9][0-9]*) names=(r-[a-f0-9]{32}\.telemetry(?:,r-[a-f0-9]{32}\.telemetry){0,4})$/.exec(reports[0]);
    process.stderr.write(match&&Number.isSafeInteger(Number(match[1]))
      ? `forge-telemetry: ${host} skipped ${match[1]} unreadable telemetry record(s): ${match[2]}\n`
      : `forge-telemetry: ${host} sent an unreadable skip report\n`);
  }
  return value;
}
/** Quick reachability probe. Never health evidence: a true result only permits one more full telemetry read. Never throws. */
export async function pingForge({host='forge',exec=execFile}={}) {
  try{
    if(!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(host))return false;
    return await new Promise(resolve=>{
      try{
        exec('ssh',['-o','BatchMode=yes','-o','ConnectTimeout=2',host,'true'],{encoding:'utf8',maxBuffer:4096,timeout:3000},error=>resolve(!error));
      }catch{resolve(false);}
    });
  }catch{return false;}
}
export async function main(args,{read=readForgeTelemetry,write=text=>process.stdout.write(text)}={}) {
  let host='forge',json=false;
  const seen=new Set();
  for(const arg of args){
    const key=arg.startsWith('--host=')?'host':arg;
    if(seen.has(key))throw new Error('Duplicate option');seen.add(key);
    if(arg==='--json')json=true;
    else if(arg.startsWith('--host='))host=arg.slice(7);
    else throw new Error('Usage: forge-telemetry.mjs [--json] [--host=forge]');
  }
  if(!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(host))throw new Error('Invalid host');
  const value=parseTelemetry(JSON.stringify(await read({host})));
  const last=value.recent.find(r=>r.code!==null);
  const tail=last?.failureTail?.replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g,'');
  write((json?JSON.stringify(value):formatTelemetry(value,host)+(tail?`\nfailureTail:\n${tail}`:''))+'\n');
}
const cliPath = (()=>{try{return realpathSync(process.argv[1]);}catch{return '';}})();
if(process.argv[1] && cliPath===realpathSync(fileURLToPath(import.meta.url))) {
  main(process.argv.slice(2)).catch(()=>{
    process.stderr.write('forge-telemetry: unavailable or invalid telemetry\n');process.exitCode=1;
  });
}
