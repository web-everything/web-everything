#!/usr/bin/env node
import '../lib/tools-root-guard.mjs';
import { spawn } from 'node:child_process';
import * as filesystem from 'node:fs/promises';
import { constants, mkdirSync, lstatSync, realpathSync, appendFileSync } from 'node:fs';
import { join, resolve, relative, isAbsolute, win32, basename } from 'node:path';
import { tmpdir, homedir } from 'node:os';
import { randomBytes, createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { types } from 'node:util';
import { allowedCommand, allowedEnv, normalizeScanFilesValue, digestInput, digestArgv, digestLock, isTestFile, validateTestNames, pathParts, bytePath, splitPaths, manifestWire, digestManifest, readManifestFile, SIBLING_PATHS, siblingShas, sameSiblingShas } from './forge-exec-run.mjs';

import {trackedTree, validateTrackedFile, logManifestVerdict, FORGE_MANIFEST_FILE_CAP, FORGE_MANIFEST_TOTAL_CAP, FORGE_MANIFEST_SIZE_EXCEPTIONS} from './forge-manifest-tracked.mjs';
export {FORGE_MANIFEST_SIZE_EXCEPTIONS, FORGE_MANIFEST_BINARY_EXTENSIONS} from './forge-manifest-tracked.mjs';

import {validRemoteHosts} from './remote-target.mjs';
import {CAUSE_WORDS,CAUSE_STEPS,CAUSE_CODES,errorCode,TOKENISH,keptName} from './heavy-admission.mjs';
import {BASE_RETENTION} from './forge-exec-bases.mjs';
import {resolveTransport,runnerSupportsBundle,planBundle,mainFreshness,bundleEvidence,makeBundleDirectory,removeBundleDirectory} from './remote-git-bundle.mjs';
import {routeNeedsGit,selectionUnproven} from './needs-git-route.mjs';
import {writeJsonAtomic} from '../lib/atomic-json-file.mjs';
import {SKIP_REASON, SECTION_INPUTS, DYNAMIC_SECTIONS, createSectionGate} from '../lib/standards-sections.mjs';

const LIMIT = 4 * 1024 * 1024;
// The ServerAlive pair ends a silently dead connection after about a minute instead of the run's own time limit.
const SSH_OPTIONS = ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', '-o', 'ServerAliveInterval=15', '-o', 'ServerAliveCountMax=4'];
// @test-only-export-ok: exercise private-directory refusal without touching user state.
export function connectionOptions({directory=join(homedir(),'.forge-cm'),fs={mkdirSync,lstatSync},env=process.env}={}) {
  // Sandboxes can allow SSH while refusing a local multiplexing socket.
  // Disable sharing explicitly, before creating or inspecting its directory.
  if(env.CODEX_SANDBOX||env.CODEX_SANDBOX_NETWORK_DISABLED||env.SANDBOX_RUNTIME)
    return [...SSH_OPTIONS,'-o','ControlMaster=no','-o','ControlPath=none'];
  try {
    // %C expands to 40 hex bytes. Keep below even the smaller Unix socket limit.
    if(Buffer.byteLength(join(directory,'x'.repeat(40)))>100)return [...SSH_OPTIONS];
    fs.mkdirSync(directory,{mode:0o700});
  } catch(error) {if(error.code!=='EEXIST')return [...SSH_OPTIONS];}
  try {
    const st=fs.lstatSync(directory);
    if(!st.isDirectory()||st.isSymbolicLink()||(st.mode&0o777)!==0o700||st.uid!==process.getuid())return [...SSH_OPTIONS];
    return [...SSH_OPTIONS,'-o','ControlMaster=auto','-o','ControlPersist=60s','-o',`ControlPath=${join(directory,'%C')}`];
  } catch {return [...SSH_OPTIONS];}
}
const noTiming=()=>()=>{};
// Leaf checks are independent, so they run in a bounded pool. Results keep input
// order; after a failure no new leaf starts and the lowest failing index is
// thrown. Every earlier leaf has already started, so this is the error a serial
// loop would have thrown first.
const MANIFEST_CONCURRENCY=16;
async function orderedPool(items,limit,work) {
  const results=new Array(items.length),failures=[];
  let next=0;
  const worker=async()=>{
    while(!failures.length&&next<items.length) {
      const index=next++;
      try {results[index]=await work(items[index],index);}catch(error) {failures.push([index,error]);}
    }
  };
  await Promise.all(Array.from({length:Math.min(limit,items.length)},worker));
  if(failures.length)throw failures.sort((a,b)=>a[0]-b[0])[0][1];
  return results;
}
// Substages accumulate repeated hashing calls without one timing record per file.
// Overlapping (concurrent) intervals of one stage count once, as wall time.
function substageTimer(clock) {
  const values=new Map(),active=new Map();
  return {values,begin(stage) {
    const open=active.get(stage)??{count:0,at:0};
    if(!open.count++)open.at=clock();
    active.set(stage,open);
    let closed=false;
    return ()=>{
      if(closed)return;closed=true;
      if(!--open.count)values.set(stage,(values.get(stage)??0)+Math.max(0,clock()-open.at));
    };
  }};
}
async function timed(begin,stage,work) {
  const done=begin(stage);try{return await work();}finally{done();}
}
const ignoredInventory=(cwd,exec)=>exec({file:'git',args:['ls-files','-o','-i','--exclude-standard','-z'],cwd});
const quote = (value) => `'${String(value).replaceAll("'", "'\\''")}'`;
const newRunId = () => `${new Date().toISOString().replace(/[^0-9tz]/gi, '').toLowerCase()}-${randomBytes(4).toString('hex')}`;

export function isAllowedCommand(argv) {
  // Only task arguments may follow the script name; npm options can skip or replace execution.
  return allowedCommand(argv);
}

/**
 * Rewrite two exact, equivalent spellings of a test command to the canonical shape the (unchanged) allowlist accepts:
 * bare `vitest run|related ...` -> `npx vitest ...`, and `node scripts/check-standards.mjs [--local] [--files=..]`
 * -> `npm run check:standards -- ...`. Anything else (other args, other scripts, node -e, AI/credentialed commands)
 * passes through untouched and stays refused by allowedCommand.
 */
function canonicalTestArgv(argv) {
  if (!Array.isArray(argv) || !argv.every(arg => typeof arg === 'string')) return argv;
  if (argv[0] === 'vitest' && ['run', 'related'].includes(argv[1])) return ['npx', ...argv];
  if (argv[0] === 'node' && argv[1] === 'scripts/check-standards.mjs' && argv.length > 2
    && argv.slice(2).every(arg => arg === '--local' || /^--files=[^\x00-\x1f]+$/.test(arg))) {
    return ['npm', 'run', 'check:standards', '--', ...argv.slice(2)];
  }
  return argv;
}

/** Strip leading ./ from Vitest file arguments without changing execution policy. */
// The always-run guard asks for vitest's json report at an absolute LOCAL path. Forge only accepts a work-relative
// path and never sends files back, so the client strips the path, lets the json reporter print to stdout, and
// writes the (path-remapped) report locally itself.
export function splitGuardReport(argv) {
  if (!Array.isArray(argv) || argv[0] !== 'npx' || argv[1] !== 'vitest' || argv[2] !== 'run'
    || !argv.includes('--reporter=json') || argv.includes('--config')) return { argv };
  const reports = argv.filter(arg => typeof arg === 'string' && arg.startsWith('--outputFile'));
  if (reports.length !== 1 || !reports[0].startsWith('--outputFile.json=')) return { argv };
  const outputFile = reports[0].slice('--outputFile.json='.length);
  if (!isAbsolute(outputFile) || outputFile.includes('\0') || outputFile.split('/').includes('..')) return { argv };
  return { argv: argv.filter(arg => arg !== reports[0]), outputFile };
}
// Fail closed: null unless the last JSON blob in stdout is a vitest report with a testResults array.
// Re-attach the report destination that splitGuardReport removed, so a delta-to-full retry still writes it.
export function withGuardReport(argv, outputFile) {
  return outputFile ? [...argv, `--outputFile.json=${outputFile}`] : argv;
}
// remoteRoot is the Forge run work root; only remoteRoot + '/' + file is credited (no suffix match, fail closed without it).
export function parseGuardReport(stdout, files, cwd, remoteRoot) {
  try {
    const text = Buffer.isBuffer(stdout) ? stdout.toString('utf8') : String(stdout ?? '');
    const starts = [...text.matchAll(/\{\s*"numTotalTestSuites"/g)];
    if (!starts.length) return null;
    const tail = text.slice(starts.at(-1).index);
    let report;
    try { report = JSON.parse(tail); } catch { report = JSON.parse(tail.slice(0, tail.lastIndexOf('}') + 1)); }
    if (!report || !Array.isArray(report.testResults)) return null;
    for (const entry of report.testResults) {
      const name = String(entry?.name ?? '');
      const file = files.find(f => name === f || (remoteRoot && name === `${remoteRoot}/${f}`));
      if (file) entry.name = join(cwd, file);
    }
    return JSON.stringify(report);
  } catch { return null; }
}

export const GUARD_REPORT_MAX_BYTES = 16 * 1024 * 1024;
// Collects the run's stdout for the json report. Past the cap nothing more is kept and `bytes` stays over it,
// so finalizeGuardReport treats the report as unavailable (fail closed).
export function createGuardCollector() {
  const state = { chunks: [], bytes: 0 };
  state.collect = (chunk, stream) => { if (stream === 'stdout' && (state.bytes += chunk.length) <= GUARD_REPORT_MAX_BYTES) state.chunks.push(Buffer.from(chunk)); };
  return state;
}
// After a verified remote run: write the remapped report locally. Returns null to keep the run's verdict, or a
// terminal result when a GREEN run has no usable report (the caller reruns locally). A red run keeps its verdict:
// verify-lane treats a missing report as unavailable, never green. A symlink destination is never written through.
export async function finalizeGuardReport({ outputFile, chunks, bytes, code, files, cwd, remoteRoot, fs = filesystem }) {
  if (!outputFile) return null;
  const reportText = bytes <= GUARD_REPORT_MAX_BYTES ? parseGuardReport(Buffer.concat(chunks), files, cwd, remoteRoot) : null;
  let written = false;
  if (reportText !== null) {
    try {
      const existing = await fs.lstat(outputFile).catch(() => null);
      if (!existing?.isSymbolicLink()) { await fs.writeFile(outputFile, reportText, { mode: 0o600 }); written = true; }
    } catch { /* unwritable report stays missing */ }
  }
  return !written && code === 0 ? { mode: 'cancelled', terminated: true, code: 1, reason: 'guard-report-unavailable' } : null;
}

export function normalizeRemoteArgv(argv) {
  argv = canonicalTestArgv(argv);
  if (!Array.isArray(argv) || !argv.every(arg => typeof arg === 'string')
    || argv[0] !== 'npx' || argv[1] !== 'vitest' || !['run', 'related'].includes(argv[2])) return argv;
  const normalized = argv.slice(0, 3);
  for (let i = 3; i < argv.length; i++) {
    const arg = argv[i];
    // These two-token options take values, not positional file filters.
    if (arg === '-t' || arg === '--config') {
      normalized.push(arg);
      if (++i < argv.length) normalized.push(argv[i]);
    } else {
      // A positional path must never become an option when its prefix is removed.
      normalized.push(arg.startsWith('./') && !arg.slice(2).startsWith('-') ? arg.slice(2) : arg);
    }
  }
  return normalized;
}

export function filterEnv(env = {}) {
  if (Object.hasOwn(env, 'DIFF_COVERAGE_BASE') && !allowedEnv({DIFF_COVERAGE_BASE:env.DIFF_COVERAGE_BASE}))
    throw Object.assign(new Error('Invalid DIFF_COVERAGE_BASE: use local fallback'), {code:'invalid-diff-coverage-base'});
  // A dropped scan list would widen the remote scan; refuse it so the run stays local instead.
  if (Object.hasOwn(env, 'VERIFY_SCAN_FILES') && !allowedEnv({VERIFY_SCAN_FILES:env.VERIFY_SCAN_FILES}))
    throw Object.assign(new Error('Invalid VERIFY_SCAN_FILES: use local fallback'), {code:'invalid-scan-files'});
  return Object.fromEntries(Object.entries(env).filter(([key,value]) => allowedEnv({[key]:value}))
    .map(([key,value]) => [key,key === 'VERIFY_SCAN_FILES' ? normalizeScanFilesValue(value) : value]));
}

// Project only verified report bytes; the staged manifest is rehashed below.
function portableCoverage(bytes, cwd) {
  try {
    const report = JSON.parse(bytes.toString('utf8'));
    if (!report || typeof report !== 'object' || Array.isArray(report)) throw new Error('Invalid report');
    const portable = Object.create(null);
    for (const [key, value] of Object.entries(report)) {
      const path = isAbsolute(key) ? relative(cwd, key) : key;
      if (win32.isAbsolute(key) && !isAbsolute(key) || !path || path === '..' || path.startsWith('../')
        || isAbsolute(path) || Object.hasOwn(portable, path)) throw new Error('Unsafe coverage path');
      portable[path] = value;
    }
    return Buffer.from(JSON.stringify(portable));
  } catch {
    throw Object.assign(new Error('Coverage report is not portable; use local fallback'), {code:'coverage-report-not-portable'});
  }
}

export function validateRunId(id) {
  return typeof id === 'string' && /^[a-z0-9][a-z0-9-]{5,63}$/.test(id);
}

// Captures have a hard byte limit; streamed command output is inherited verbatim.
// @test-only-export-ok: the capture boundary suite exercises this process adapter directly.
export function defaultExec({ file, args, cwd, input, inherit = false, onOutput, sshOptions, env, signal, timeout }) {
  return new Promise((resolve, reject) => {
    const child = spawn(file, file === 'ssh' ? [...(sshOptions??connectionOptions()), ...args] : args, {
      cwd, env, timeout, killSignal: 'SIGKILL', stdio: [input === undefined ? 'inherit' : 'pipe', inherit && !onOutput ? 'inherit' : 'pipe', inherit && !onOutput ? 'inherit' : 'pipe'],
    });
    const stdout = [];
    // The end of stderr is kept only to recognise the cause of a failed command; its text is never printed from here.
    let stderrTail = Buffer.alloc(0);
    let bytes = 0;
    let exceeded = false;
    for (const stream of [child.stdout, child.stderr]) {
      stream?.on('data', (chunk) => {
        if (onOutput) onOutput(chunk, stream === child.stdout ? 'stdout' : 'stderr');
        if (inherit) {
          const output = stream === child.stdout ? process.stdout : process.stderr;
          if (!output.write(chunk)) { stream.pause(); output.once('drain',()=>stream.resume()); }
          return;
        }
        bytes += chunk.length;
        if (bytes > LIMIT) { exceeded = true; child.kill('SIGKILL'); return; }
        if (stream === child.stdout) stdout.push(chunk);
        else stderrTail = Buffer.concat([stderrTail, chunk]).subarray(-4096);
      });
    }
    // x40a9dk: an aborted client stops the local ssh; the Forge side is then ended by the protected finish.
    const stop = () => { child.kill('SIGTERM'); };
    if (signal) { if (signal.aborted) stop(); else { signal.addEventListener('abort', stop, { once: true }); child.once('close', () => signal.removeEventListener('abort', stop)); } }
    child.on('error', reject);
    child.on('close', (code, exitSignal) => exceeded ? reject(new Error('Captured output limit exceeded'))
      : timeout && exitSignal ? reject(new Error(`Execution terminated: ${exitSignal}`))
      : resolve({ code: code ?? 1, stdout: Buffer.concat(stdout), ...(code !== 0 && stderrTail.length ? { stderr: stderrTail } : {}) }));
    if (input !== undefined) {
      child.stdin.on('error', () => {}); // A failed SSH may close stdin before reading.
      child.stdin.end(input);
    }
  });
}

// A binding is scoped to one real worktree; sibling calls receive their own binding.
const gitBinding=Symbol('gitBinding');
export async function bindGit({cwd=process.cwd(),env=process.env,exec=defaultExec}={}) {
  if(exec[gitBinding]?.cwd===cwd)return exec;
  const raw=exec[gitBinding]?.raw??exec;
  const cleanEnv=Object.fromEntries(Object.entries(env).filter(([key])=>!key.startsWith('GIT_')));
  const unbound=()=>Object.assign(new Error('unbound-worktree: use local fallback'),{code:'unbound-worktree'});
  let top,dir;
  try {
    const result=await raw({file:'git',args:['rev-parse','--show-toplevel','--absolute-git-dir'],cwd,env:cleanEnv});
    if(result.code!==0)throw unbound();
    const lines=protocolText(result.stdout,LIMIT).trimEnd().split('\n');
    if(lines.length!==2||!lines.every(isAbsolute))throw unbound();
    [top,dir]=lines;
    if(await filesystem.realpath(top)!==await filesystem.realpath(cwd))throw unbound();
    dir=await filesystem.realpath(dir);
  } catch {throw unbound();}
  const prefix=[`--git-dir=${dir}`,`--work-tree=${top}`,'-c','core.fsmonitor=false'];
  const bound=async call=>{
    if(call.file!=='git')return raw(call);
    call={...call,cwd:call.cwd??cwd};
    if(call.cwd!==cwd)return (await bindGit({cwd:call.cwd,env:cleanEnv,exec:raw}))(call);
    return raw({...call,args:[...prefix,...call.args],env:cleanEnv});
  };
  bound[gitBinding]={cwd,dir,raw,prefix,env:cleanEnv,default:raw===defaultExec};
  return bound;
}
// Keep nanoseconds for reuse comparisons; Number millisecond timestamps lose bits.
async function inventoryStat(fs,path) {
  const st=await fs.lstat(path,{bigint:true});
  if(typeof st.size!=='bigint')return st;
  return Object.assign(Object.create(st),Object.fromEntries(['dev','ino','size','mode'].map(key=>[key,Number(st[key])])),
    Object.fromEntries(['isFile','isDirectory','isSymbolicLink'].map(key=>[key,st[key].bind(st)])));
}
const timestampSeconds=(st,key)=>typeof st[key+'Ns']==='bigint'
  ? Number(st[key+'Ns']/1000000000n)+Number(st[key+'Ns']%1000000000n)/1e9 : st[key+'Ms']/1000;

export { isTestFile };
// One outstanding request, bounded framing and a deadline keep a broken Git
// process from authorizing partial evidence or hanging delta admission.
export function createGitBlobReader({cwd, binding, timeoutMs=10000}={}) {
  if(!binding?.[gitBinding]||binding[gitBinding].cwd!==cwd)throw new Error('unbound-worktree');
  const child=spawn('git',[...binding[gitBinding].prefix,'cat-file','--batch'],{cwd,env:binding[gitBinding].env,stdio:['pipe','pipe','pipe']});
  let pending, buffer=Buffer.alloc(0), failure, closing=false, closed=false, stderrBytes=0;
  let resolveClosed;
  const completion=new Promise(resolve=>{resolveClosed=resolve;});
  function fail(reason) {
    failure ??= new Error(`Base blob ${reason}; use full ship`);
    if(pending){clearTimeout(pending.timer);const reject=pending.reject;pending=undefined;reject(failure);}
    buffer=Buffer.alloc(0);
    if(!closed)child.kill('SIGKILL');
    resolveClosed();
  }
  child.on('error',()=>{fail('process failed');closed=true;resolveClosed();});
  child.on('close',code=>{closed=true;if(pending||(!closing&&!failure)||code&&!failure)fail('process closed');resolveClosed();});
  child.stdin.on('error',()=>fail('request failed'));
  child.stdout.on('end',()=>{if(pending)fail('truncated');});
  child.stderr.on('data',chunk=>{stderrBytes+=chunk.length;if(stderrBytes>LIMIT)fail('stderr limit exceeded');});
  child.stdout.on('data',chunk=>{
    if(failure)return;
    if(!pending){fail('unsolicited output');return;}
    if(buffer.length+chunk.length>LIMIT+161){fail('frame limit exceeded');return;}
    buffer=Buffer.concat([buffer,chunk]);
    if(pending.size===undefined) {
      const newline=buffer.indexOf(10);
      if(newline<0){if(buffer.length>160)fail('header too large');return;}
      const match=/^([a-f0-9]{40}(?:[a-f0-9]{24})?) blob (0|[1-9][0-9]*)$/.exec(buffer.subarray(0,newline).toString('latin1'));
      if(newline>160||!match||match[1]!==pending.oid||!Number.isSafeInteger(Number(match[2]))||Number(match[2])>LIMIT){fail('invalid header');return;}
      pending.size=Number(match[2]);buffer=buffer.subarray(newline+1);
    }
    if(buffer.length<pending.size+1)return;
    if(buffer.length!==pending.size+1||buffer[pending.size]!==10){fail('invalid terminator');return;}
    const content=Buffer.from(buffer.subarray(0,pending.size)),resolve=pending.resolve;
    clearTimeout(pending.timer);pending=undefined;buffer=Buffer.alloc(0);resolve(content);
  });
  return {
    read(oid) {
      if(failure||closing||closed||pending||typeof oid!=='string'||!/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(oid))
        return Promise.reject(failure??new Error('Invalid or overlapping blob request; use full ship'));
      return new Promise((resolve,reject)=>{
        pending={oid,resolve,reject,timer:setTimeout(()=>fail('deadline exceeded'),timeoutMs)};
        child.stdin.write(oid+'\n');
      });
    },
    async close() {
      if(!closing){closing=true;if(pending)fail('closed during request');else if(!failure&&!closed)child.stdin.end();}
      const timer=setTimeout(()=>fail('close deadline exceeded'),timeoutMs);
      try{await completion;if(failure)throw failure;}finally{clearTimeout(timer);}
    },
  };
}
import {classifyManifestPath, credentialContentFinding, warnCredential, sourceExtension, manifestEntry, decodeManifest, parseGitTree, parseGitStatus, nulPaths} from './forge-exec-manifest.mjs';

// Project index-tracked directory links into regular leaves. The wire protocol
// rejects symlinks, so neither rsync nor the worker ever follows a client link.
const underPath=(path,prefix)=>path.subarray(0,prefix.length).equals(prefix);
const directoryPrefix=path=>Buffer.concat([path,Buffer.from('/')]);
async function verifyTrackedLink(cwd, {linkPath,linkOid:oid,targetPath}, fs) {
  const parts=pathParts(linkPath);
  let absolute=Buffer.from(cwd);
  for(const part of [null,...parts.slice(0,-1)]) {
    if(part)absolute=bytePath(absolute,part);
    const parent=await fs.lstat(absolute);
    if(parent.isSymbolicLink()||!parent.isDirectory())throw manifestRefusal('unshipped-symlink',absolute.subarray(Buffer.byteLength(cwd)+1));
  }
  const link=bytePath(cwd,linkPath);
  if(!(await fs.lstat(link)).isSymbolicLink())throw manifestRefusal('unshipped-symlink',linkPath);
  const target = await fs.readlink(link, {encoding:'buffer'});
  if (!oid || !/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(oid)
    || createHash(oid.length === 64 ? 'sha256' : 'sha1').update(`blob ${target.length}\0`).update(target).digest('hex') !== oid)
    throw manifestRefusal('unshipped-symlink',linkPath);
  // Resolve POSIX link bytes without decoding opaque Git filenames or following
  // another link. Any step outside the repository refuses the whole snapshot.
  if(!target.length||target.some(b=>b===0||b===10||b===13))throw manifestRefusal('unshipped-symlink',linkPath);
  const rootPrefix=directoryPrefix(Buffer.from(cwd));
  if(target[0]===47&&!underPath(target,rootPrefix))throw manifestRefusal('unshipped-symlink',linkPath);
  const relativeTarget=target[0]===47?target.subarray(rootPrefix.length):target;
  const resolved=target[0]===47?[]:parts.slice(0,-1);
  let start=0;
  for(let i=0;i<=relativeTarget.length;i++)if(i===relativeTarget.length||relativeTarget[i]===47) {
    const part=relativeTarget.subarray(start,i);start=i+1;
    if(!part.length||part.equals(Buffer.from('.')))continue;
    if(part.equals(Buffer.from('..'))) {
      if(!resolved.length)throw manifestRefusal('unshipped-symlink',linkPath);
      resolved.pop();
    } else {
      resolved.push(part);
      const path=Buffer.concat(resolved.flatMap((part,i)=>i?[Buffer.from('/'),part]:[part]));
      const st=await fs.lstat(bytePath(cwd,path));
      if(st.isSymbolicLink()||!st.isDirectory())throw manifestRefusal('unshipped-symlink',path);
    }
  }
  const source=Buffer.concat(resolved.flatMap((part,i)=>i?[Buffer.from('/'),part]:[part]));
  if(!source.length||underPath(linkPath,directoryPrefix(source))||(targetPath&&!source.equals(targetPath)))
    throw manifestRefusal('unshipped-symlink',linkPath);
  absolute=Buffer.from(cwd);
  for(const part of pathParts(source)) {
    absolute=bytePath(absolute,part);
    const st=await fs.lstat(absolute);
    if(st.isSymbolicLink()||!st.isDirectory())throw manifestRefusal('unshipped-symlink',absolute.subarray(Buffer.byteLength(cwd)+1));
  }
  return source;
}

const manifestRefusal=(code,path)=>Object.assign(new Error(`${code}: use local fallback`),{
  code,manifestPath:Buffer.from(path),detail:(Buffer.isBuffer(path)?path.toString('utf8'):String(path)).replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]/g,'?')||'.',
});
// Walk independently of Git's inventory. Never follow a directory link.
async function crossCheckManifest({cwd,fs,entries,identities,indexBlobs,trackedLinks,ignoredPaths,exec,head,rootInfo,scoped}) {
  const shipped=new Map(entries.map(entry=>[entry.path.toString('hex'),entry]));
  const walked=new Map();
  let count=0,bytes=0;
  async function walk(directory,prefix=Buffer.alloc(0)) {
    const before=await fs.lstat(directory);
    if(!before.isDirectory()||before.isSymbolicLink())throw manifestRefusal('manifest-worktree-mismatch',prefix);
    const names=await fs.readdir(directory,{encoding:'buffer'});
    if(names.length>100000-count)throw manifestRefusal('manifest-walk-limit',prefix);
    for(const name of names) {
      if(name.equals(Buffer.from('.git'))||name.equals(Buffer.from('node_modules')))continue;
      const path=prefix.length?bytePath(prefix,name):name;
      if(++count>100000||(bytes+=path.length+1)>LIMIT)throw manifestRefusal('manifest-walk-limit',path);
      const absolute=bytePath(cwd,path),st=await inventoryStat(fs,absolute),key=path.toString('hex');
      walked.set(key,st);
      // (b) Only verified index links may project regular source leaves.
      const link=trackedLinks.get(key);
      if(st.isSymbolicLink()||link) {
        if(!link)throw manifestRefusal('unshipped-symlink',path);
        try {await verifyTrackedLink(cwd,link,fs);}catch(error) {throw manifestRefusal('unshipped-symlink',error.detail??link.linkPath);}
        continue;
      }
      if(st.isDirectory())await walk(absolute,path);
      else if(st.isFile()) {
        // (a) Discovery excludes entry points, not imports. Every test-shaped
        // leaf must ship, even when Git ignores it or Vitest does not list it.
        if(isTestFile(path)&&!shipped.has(key))throw manifestRefusal('unshipped-test-file',path);
        // Ignored leaves may become tests or excluded paths through directory
        // aliases. Follow projections transitively, sharing the walk's limits.
        if(!shipped.has(key)&&ignoredPaths.has(key)&&!classifyManifestPath(path).excluded) {
          const aliases=[path],seen=new Set([key]);
          for(const alias of aliases)for(const link of trackedLinks.values())if(underPath(alias,link.sourcePrefix)) {
            const projected=Buffer.concat([directoryPrefix(link.linkPath),alias.subarray(link.sourcePrefix.length)]);
            const projectedKey=projected.toString('hex');
            if(seen.has(projectedKey))continue;
            if(++count>100000||(bytes+=projected.length+1)>LIMIT)throw manifestRefusal('manifest-walk-limit',projected);
            const policy=classifyManifestPath(projected);
            // Ignored runtime data may be excluded solely by the tracked link's prefix.
            if(isTestFile(projected)||policy.excluded&&(sourceExtension.test(policy.names.at(-1))
              ||classifyManifestPath(projected.subarray(directoryPrefix(link.linkPath).length)).excluded))throw manifestRefusal('unshipped-symlink',link.linkPath);
            seen.add(projectedKey);aliases.push(projected);
          }
          continue;
        }
        for(const link of trackedLinks.values())if(underPath(path,link.sourcePrefix)) {
          const projection=shipped.get(Buffer.concat([directoryPrefix(link.linkPath),path.subarray(link.sourcePrefix.length)]).toString('hex'));
          const source=shipped.get(key);
          if(!source||!projection||projection.sha256!==source.sha256
            ||!projection.sourcePath?.equals(path))throw manifestRefusal('unshipped-symlink',link.linkPath);
        }
      } else throw manifestRefusal('manifest-worktree-mismatch',path);
    }
    const after=await fs.lstat(directory);
    if(!after.isDirectory()||after.isSymbolicLink()||before.dev!==after.dev||before.ino!==after.ino)
      throw manifestRefusal('manifest-worktree-mismatch',prefix);
  }
  // Sibling manifests deliberately cover only these contract roots.
  if(scoped) {
    for(const root of Object.values(SIBLING_PATHS).map(path=>Buffer.from(path.slice('../frontierui/'.length))))
      await walk(bytePath(cwd,root),root);
  } else await walk(Buffer.from(cwd));
  // (c) Match every shipped source to the identity captured before hashing/reuse.
  for(const entry of entries) {
    const path=entry.sourcePath??entry.path,key=path.toString('hex');
    const actual=walked.get(key),expected=identities.get(key);
    if(!actual?.isFile()||!expected||actual.dev!==expected.dev||actual.ino!==expected.ino)
      throw manifestRefusal('manifest-worktree-mismatch',entry.path);
  }
  const rootAfter=await fs.lstat(Buffer.from(cwd));
  if(!rootAfter.isDirectory()||rootAfter.isSymbolicLink()||rootInfo.dev!==rootAfter.dev||rootInfo.ino!==rootAfter.ino)
    throw manifestRefusal('manifest-worktree-mismatch','.');
  // (d) Missing tracked leaves require explicit deletion evidence.
  const missing=[...indexBlobs.keys()].map(key=>Buffer.from(key,'base64')).filter(path=>
    !walked.has(path.toString('hex'))&&!pathParts(path).some(p=>p.equals(Buffer.from('.git'))||p.equals(Buffer.from('node_modules')))
    &&(!scoped||Object.values(SIBLING_PATHS).some(root=>path.toString().startsWith(root.slice('../frontierui/'.length)+'/'))));
  if(missing.length) {
    const result=await exec({file:'git',args:['diff','--no-ext-diff','--no-textconv','--name-status','-z','--no-renames',head??'HEAD','--'],cwd});
    if(result.code!==0)throw manifestRefusal('manifest-worktree-mismatch',missing[0]);
    const fields=splitPaths(result.stdout),deleted=new Set();
    for(let i=0;i<fields.length;i+=2) {
      if(!fields[i+1]||!/^[ACDMTUXB]$/.test(fields[i].toString()))throw manifestRefusal('manifest-worktree-mismatch',fields[i+1]??missing[0]);
      if(fields[i].equals(Buffer.from('D')))deleted.add(fields[i+1].toString('hex'));
    }
    const undeleted=missing.find(path=>!deleted.has(path.toString('hex')));
    if(undeleted)throw manifestRefusal('manifest-worktree-mismatch',undeleted);
  }
}

// Sibling paths a Vitest config reads through the shared `SIBLING_PATHS` map. A literal known key (dot or bracket form,
// any quote, no `${` hole) names one path; any other use (computed or interpolated key, destructuring, spread, Object.values) cannot be narrowed, so
// it names every sibling path, as does a bare `frontierui` word (a path built by concatenation) and the import or
// rename of the binding itself (`import { SIBLING_PATHS as P }`). Fails toward shipping the sibling; an unknown literal
// key resolves to undefined: none. One linear pass: no import-statement stripping, so a comment cannot hide a use.
const SIBLING_REFERENCE=/\bSIBLING_PATHS\b(?:\s*\??\.\s*([A-Za-z_$][\w$]*)|\s*\[\s*(["'`])([^"'`\\]*)\2\s*\])?|(?<![@\w$])frontierui\b/g;
// A relative module the config imports, re-exports or loads (`from './x'`, `import('./x')`, `require('./x')`,
// `new URL('./x', import.meta.url)`) is not scanned, so a sibling use inside it is invisible here. Unresolvable, so it
// names every sibling path; only a side-effect-only import of the data-only SIBLING_PATHS module holds none. Any quoted `./` or
// `../` string counts, whatever loads it. One linear pass over a single-character-class body.
const RELATIVE_MODULE=/(["'`])(\.{1,2}\/[^"'`\n]*)\1/g;
// A module load the scan cannot read: a non-literal `import(x)` / `require(x)`, `import.meta.resolve(`, or `createRequire`.
const OPAQUE_LOAD=/\b(?:import|require)\s*\(\s*(?!["'`])|\bimport\.meta\.resolve\b|\bcreateRequire\b/;
// A literal specifier in a load position: `from 'x'`, `import 'x'`, `import('x')`, `require('x')`.
const LOAD_SPECIFIER=/(?:\bfrom|\bimport|\brequire\s*\(|\bimport\s*\()\s*(["'`])([^"'`\n]*)\1/g;
// Only these never load a sibling-bearing config module: a `node:` builtin or a bare package name (`vitest/config`).
// `.`, `..`, `#subpath` imports and `@/` or `~/` aliases are not bare, so they stay unresolved and keep the sibling.
const SAFE_SPECIFIER=/^node:[\w/]+$|^(?:@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*(?:\/[\w.-]+)*$/i;
// Exempt individual side-effect imports, never the module name everywhere: namespace bindings, re-exports and
// dynamic loads can expose paths through aliases or computed members that this scan cannot resolve. Keep the
// original source intact so import-looking comments cannot hide other references. Only standalone import
// lines qualify; ambiguous formatting stays required (including an `import` word in a trailing comment).
const DATA_ONLY_IMPORT=/^[\t ]*import[\t ]*(["'])((?:[^"'`\\\r\n\u2028\u2029]*\/)?forge-exec-siblings\.mjs)\1/gm;
// Text matches can establish a dependency, but their absence cannot establish independence:
// `resolve(root, parent, repo)` need not contain any recognizable sibling text. Only this small
// static subset proves that omitting siblings is safe. Everything else requires ALL exempt roots.
// Never execute the config or chase variable values. Bound parsing and recursion; exceeding either
// bound (or an unavailable parser) retains siblings through the ordinary inventory/refusal path.
async function staticallySiblingFree(config) {
  if(config.length>64*1024)return false;
  try {
    const {default:ts}=await import('typescript');
    const tree=ts.createSourceFile('vitest.shared.ts',config,ts.ScriptTarget.Latest,false,ts.ScriptKind.TS);
    if(tree.parseDiagnostics.length)return false;
    const imports=new Map();
    for(const statement of tree.statements) {
      if(!ts.isImportDeclaration(statement))continue;
      const bindings=statement.importClause?.namedBindings;
      if(bindings&&ts.isNamedImports(bindings))for(const binding of bindings.elements)
        imports.set(binding.name.text,`${statement.moduleSpecifier.text}:${(binding.propertyName??binding.name).text}`);
    }
    const protectedBindings=new Set(['SIBLING_PATHS',...imports.keys()]);
    const identifier=(node,name)=>node&&ts.isIdentifier(node)&&node.text===name;
    const literal=node=>node&&ts.isStringLiteralLike(node);
    const unknownSiblingKey=node=>{
      if(!node||!identifier(node.expression,'SIBLING_PATHS'))return false;
      const key=ts.isPropertyAccessExpression(node)?node.name.text:
        ts.isElementAccessExpression(node)&&literal(node.argumentExpression)?node.argumentExpression.text:undefined;
      return key!==undefined&&!Object.hasOwn(SIBLING_PATHS,key);
    };
    // The existing config-root idiom resolves only this file's own directory. All other calls,
    // including path builders with variable arguments or aliased/namespace callees, stay opaque.
    const ownDirectory=node=>{
      if(!ts.isCallExpression(node)||node.questionDotToken||node.arguments.length!==1
        ||imports.get(node.expression.text)!=='node:path:dirname')return false;
      const inner=node.arguments[0];
      if(!ts.isCallExpression(inner)||inner.questionDotToken||inner.arguments.length!==1
        ||imports.get(inner.expression.text)!=='node:url:fileURLToPath')return false;
      const url=inner.arguments[0];
      return ts.isPropertyAccessExpression(url)&&url.name.text==='url'
        &&ts.isMetaProperty(url.expression)&&url.expression.keywordToken===ts.SyntaxKind.ImportKeyword
        &&url.expression.name.text==='meta';
    };
    const staticNode=(node,depth=0)=>{
      if(!node||depth>64)return false;
      const child=value=>staticNode(value,depth+1);
      if(literal(node))return !/^\.{1,2}(?:[\\/]|$)/.test(node.text)&&!/(?<![@\w$])frontierui\b/.test(node.text);
      if(ts.isNumericLiteral(node)||[ts.SyntaxKind.TrueKeyword,ts.SyntaxKind.FalseKeyword,ts.SyntaxKind.NullKeyword].includes(node.kind))return true;
      if(ts.isSourceFile(node))return node.statements.every(child);
      if(ts.isEmptyStatement(node))return true;
      if(ts.isImportDeclaration(node))return literal(node.moduleSpecifier)&&!node.attributes
        &&(SAFE_SPECIFIER.test(node.moduleSpecifier.text)||(!node.importClause&&/(?:^|\/)forge-exec-siblings\.mjs$/.test(node.moduleSpecifier.text)));
      if(ts.isVariableStatement(node))return (node.declarationList.flags&ts.NodeFlags.Const)!==0
        &&node.declarationList.declarations.every(declaration=>ts.isIdentifier(declaration.name)
          &&!protectedBindings.has(declaration.name.text)&&child(declaration.initializer));
      if(ts.isExportAssignment(node)||ts.isExpressionStatement(node)||ts.isParenthesizedExpression(node)
        ||ts.isAsExpression(node)||ts.isTypeAssertionExpression(node)||ts.isSatisfiesExpression(node))return child(node.expression);
      if(ts.isObjectLiteralExpression(node))return node.properties.every(property=>ts.isPropertyAssignment(property)
        &&(ts.isIdentifier(property.name)||literal(property.name)||ts.isNumericLiteral(property.name))&&child(property.initializer));
      if(ts.isArrayLiteralExpression(node))return node.elements.every(child);
      if(unknownSiblingKey(node))return true;
      if(ts.isCallExpression(node)) {
        if(ownDirectory(node))return true;
        // Preserve the known-undefined map-key case; it names no sibling. No variable target is
        // accepted here, and extra arguments, spreads and computed keys cannot use this exemption.
        return !node.questionDotToken&&identifier(node.expression,'resolve')
          &&(!imports.has('resolve')||imports.get('resolve')==='node:path:resolve')
          &&node.arguments.length===2&&identifier(node.arguments[0],'repoRoot')&&unknownSiblingKey(node.arguments[1]);
      }
      return false;
    };
    return staticNode(tree);
  } catch {return false;}
}
async function siblingPathReferences(config){
  const paths=new Set();
  const dataOnlyImports=new Set([...config.matchAll(DATA_ONLY_IMPORT)]
    .map(match=>match.index+match[0].indexOf(match[1])));
  const unresolved=OPAQUE_LOAD.test(config)||[...config.matchAll(LOAD_SPECIFIER)]
    .some(match=>!SAFE_SPECIFIER.test(match[2])&&!dataOnlyImports.has(match.index+match[0].indexOf(match[1])));
  if(unresolved)for(const path of Object.values(SIBLING_PATHS))paths.add(path);
  for(const match of config.matchAll(RELATIVE_MODULE))
    if(!dataOnlyImports.has(match.index))for(const path of Object.values(SIBLING_PATHS))paths.add(path);
  for(const [,dotKey,,bracketKey] of config.matchAll(SIBLING_REFERENCE)){
    // A template literal with a `${…}` hole (`SIBLING_PATHS[`${name}`]`, `[`web${x}`]`) is a computed key, not a literal one.
    const key=bracketKey!==undefined&&bracketKey.includes('${')?undefined:dotKey??bracketKey;
    if(key===undefined)for(const path of Object.values(SIBLING_PATHS))paths.add(path);
    else if(Object.hasOwn(SIBLING_PATHS,key))paths.add(SIBLING_PATHS[key]);
  }
  if(!paths.size&&!await staticallySiblingFree(config))for(const path of Object.values(SIBLING_PATHS))paths.add(path);
  return [...paths];
}

export async function buildManifest(options = {}) {
  const {manifestMode = 'legacy', trackedOnly = false, env = process.env, shadow = false} = options;
  // Sibling snapshots retain their established index-based contract and do not shadow.
  if (trackedOnly) return buildManifestInventory(options);
  let head = options.head;
  const tracked = () => buildManifestInventory({...options, manifestMode:'tracked',
    onTrackedHead:value=>{head=value;}});
  if (manifestMode === 'tracked') {
    try { return await tracked(); }
    catch (error) { await logManifestVerdict({env,mode:'tracked',error,head}); throw error; }
  }
  if (manifestMode !== 'legacy') throw manifestRefusal('mode','.');
  // Never let an unavailable Git probe, shadow verdict or telemetry write change legacy output/refusals.
  try { return await buildManifestInventory(options); }
  finally {
    if (shadow) {
      let error;
      try { await buildManifestInventory({...options,manifestMode:'tracked',reuse:undefined,
        beginSub:noTiming,onWarning:()=>{},onTrackedHead:value=>{head=value;}}); }
      catch (failure) { error=failure; }
      await logManifestVerdict({env,mode:'legacy',error,head});
    }
  }
}

async function buildManifestInventory({cwd = process.cwd(), exec = defaultExec, fs = filesystem, listFiles, trackedOnly = false, head, reuse, env=process.env, beginSub=noTiming, onWarning,
  manifestMode = 'legacy', sizeExceptions = FORGE_MANIFEST_SIZE_EXCEPTIONS, totalCap = FORGE_MANIFEST_TOTAL_CAP, byteBudget = {bytes:0}, onTrackedHead} = {}) {
  exec=await bindGit({cwd,env,exec});
  if(head!==undefined&&!/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(head))throw new Error('Invalid Git HEAD');
  const trackedMode = manifestMode === 'tracked' && !trackedOnly;
  const tree = trackedMode ? await trackedTree({cwd,exec,head,refuse:manifestRefusal,onHead:onTrackedHead}) : undefined;
  const validationTree = tree ?? (manifestMode === 'tracked' && trackedOnly
    ? await trackedTree({cwd,exec,head,refuse:manifestRefusal,trackedOnly:true}) : undefined);
  if (tree) head=tree.head;
  // Neither Git ignores nor Vitest discovery prove that a file is unused:
  // selected tests can import excluded tests, directly or through helpers.
  // Until dependency inclusion is established, retain local fallback.
  const ignored = await timed(beginSub,'ignored-file-listing',()=>ignoredInventory(cwd,exec));
  if (ignored.code !== 0 || !Buffer.isBuffer(ignored.stdout)) throw new Error('Ignored byte inventory unavailable');
  const ignoredPaths = splitPaths(ignored.stdout);
  for (const path of ignoredPaths) {
    if (pathParts(path).slice(0,-1).some(part => part.equals(Buffer.from('node_modules')) || part.equals(Buffer.from('.git')))) continue;
    if (isTestFile(path)) {
      const refusal=manifestRefusal('ignored-test-file',path);
      throw Object.assign(refusal,{message:`Ignored test ${refusal.detail}: use local fallback`});
    }
  }
  const walkDone=beginSub('inventory-walk');
  let files;
  if (tree) {
    files=[...tree.entries.values()].map(entry=>entry.path);
  } else if (listFiles) {
    const names = await listFiles(cwd);
    if (!Array.isArray(names) || names.some(name => !Buffer.isBuffer(name) && typeof name !== 'string')) throw new Error('Invalid inventory');
    files = names.map(name => Buffer.from(name));
  } else {
    const result = await exec({file:'git',args:['ls-files','-co','--exclude-standard','-z'],cwd});
    if (result.code !== 0 || !Buffer.isBuffer(result.stdout)) throw new Error('Byte inventory unavailable');
    files = splitPaths(result.stdout);
  }
  // Legacy retains its ignored coverage input. Tracked mode never transports coverage.
  if (!trackedOnly && !trackedMode) files.push(...ignoredPaths.filter(path => path.equals(Buffer.from('coverage/coverage-final.json'))));
  // Index evidence still rejects unsupported gitlinks, including injected inventories.
  const stage = await exec({file:'git',args:['ls-files','--stage','-z'],cwd});
  if (stage.code !== 0 || !Buffer.isBuffer(stage.stdout) || stage.stdout.length > LIMIT
    || (stage.stdout.length && stage.stdout.at(-1) !== 0)) throw new Error('Git index unavailable');
  const indexBlobs = new Map(), indexLinks = new Map();
  let start = 0;
  for (let i = 0; i < stage.stdout.length; i++) if (stage.stdout[i] === 0) {
    const record = stage.stdout.subarray(start,i), tab = record.indexOf(9);
    if (tab < 0 || !/^[0-7]{6} [a-f0-9]{40,64} [0-3]$/.test(record.subarray(0,tab).toString('latin1'))) throw new Error('Invalid git index record');
    pathParts(record.subarray(tab+1));
    // Gitlinks cannot be transported as directory leaves. Until recursive
    // submodule inventories are supported, use real local heavy admission.
    if (record.subarray(0,6).equals(Buffer.from('160000'))) throw new Error('gitlink-unsupported: use local fallback');
    const key = record.subarray(tab+1).toString('base64');
    const [, oid, indexStage] = record.subarray(0,tab).toString('ascii').split(' ');
    indexBlobs.set(key, indexStage === '0' && !indexBlobs.has(key) ? oid : null);
    if (record.subarray(0,6).equals(Buffer.from('120000'))) indexLinks.set(key,indexBlobs.get(key));
    start = i + 1;
  }
  if (tree) for (const key of indexBlobs.keys())
    if (!Buffer.from(key,'base64').equals(Buffer.from('coverage/coverage-final.json'))
      && !tree.entries.has(key)) throw manifestRefusal('untracked',Buffer.from(key,'base64'));
  // The runner restores HEAD symlinks into its index and cannot prove from the
  // manifest that the client still has them: a link deleted, retargeted or turned
  // into a file here (staged or not) can leave an identical-looking projection.
  // So refuse remote use when the client index differs from HEAD at any HEAD link.
  if(head!==undefined) {
    const changed=await exec({file:'git',args:['diff-index','--cached','--raw','-z','--no-renames',head,'--'],cwd});
    if(changed.code!==0||!Buffer.isBuffer(changed.stdout)||changed.stdout.length>LIMIT
      ||(changed.stdout.length&&changed.stdout.at(-1)!==0))throw manifestRefusal('head-symlink-changed','HEAD links unreadable');
    const fields=splitPaths(changed.stdout);
    if(fields.length%2)throw manifestRefusal('head-symlink-changed','HEAD links unreadable');
    for(let i=0;i<fields.length;i+=2) {
      const meta=fields[i].toString('latin1').match(/^:([0-7]{6}) ([0-7]{6}) [a-f0-9]{40,64} [a-f0-9]{40,64} [ACDMTUXB]$/);
      if(!meta)throw manifestRefusal('head-symlink-changed','HEAD links unreadable');
      if(meta[1]==='120000')throw manifestRefusal('head-symlink-changed',fields[i+1]);
    }
  }
  if (tree) for (const [key,oid] of indexLinks) {
    const entry=tree.entries.get(key);
    if(entry?.mode!=='120000' || entry.oid!==oid)throw manifestRefusal('dirty',Buffer.from(key,'base64'));
  }
  const trackedLinks=new Map();
  for(const key of indexLinks.keys()) {
    const link={linkPath:Buffer.from(key,'base64'),linkOid:indexBlobs.get(key)};
    try {link.targetPath=await verifyTrackedLink(cwd,link,fs);}catch(error) {throw manifestRefusal('unshipped-symlink',error.detail??link.linkPath);}
    link.sourcePrefix=directoryPrefix(link.targetPath);
    const targets=[...indexBlobs.keys()].filter(key=>underPath(Buffer.from(key,'base64'),link.sourcePrefix));
    if(!targets.some(key=>indexBlobs.get(key)))throw manifestRefusal('unshipped-symlink',link.linkPath);
    trackedLinks.set(link.linkPath.toString('hex'),link);
    // An injected inventory cannot omit a tracked link or its target corpus.
    files.push(link.linkPath,...targets.map(key=>Buffer.from(key,'base64')));
  }
  // Read public evidence once, only when a credential-named source needs it.
  // Missing, oversized, truncated or malformed evidence leaves the local fallback.
  // Parallel leaves share one load: no caller may observe a partially loaded map.
  // Public evidence = origin/main's tree, plus the branch's merge-base with origin/main (R907):
  // a blob the branch left untouched since it forked from main was already published there.
  const publicTrees = new Map();
  async function loadPublicTree(ref) {
    const blobs = new Map();
    try {
      const tree = await exec({file:'git',args:['ls-tree','-r','-z',ref],cwd});
      if (tree.code !== 0 || !Buffer.isBuffer(tree.stdout) || tree.stdout.length > LIMIT
        || (tree.stdout.length && tree.stdout.at(-1) !== 0)) throw new Error('Public tree unavailable');
      let offset = 0;
      for (let i = 0; i < tree.stdout.length; i++) if (tree.stdout[i] === 0) {
        const record = tree.stdout.subarray(offset,i), tab = record.indexOf(9);
        const header = record.subarray(0,tab).toString('latin1');
        if (tab < 0 || !/^[0-7]{6} (?:blob|commit) [a-f0-9]{40,64}$/.test(header)) throw new Error('Invalid public tree');
        const path = record.subarray(tab+1);
        pathParts(path);
        const pathKey = path.toString('base64');
        if (blobs.has(pathKey)) throw new Error('Duplicate public path');
        const [mode, type, oid] = header.split(' ');
        blobs.set(pathKey, /^100(?:644|755)$/.test(mode) && type === 'blob' ? oid : null);
        offset = i + 1;
      }
    } catch { blobs.clear(); }
    return blobs;
  }
  const publicTree = ref => publicTrees.get(ref) ?? publicTrees.set(ref, loadPublicTree(ref)).get(ref);
  async function publicBlob(key, indexedOid) {
    const main = (await publicTree('origin/main')).get(key);
    if (main && main === indexedOid) return main;
    // Merge-base counts only when the branch's index still holds that exact blob (untouched by the branch).
    mergeBaseRef ??= (async () => {
      const base = await exec({file:'git',args:['merge-base','HEAD','origin/main'],cwd});
      const sha = base.code === 0 && Buffer.isBuffer(base.stdout) ? base.stdout.toString('latin1').trim() : '';
      return /^[a-f0-9]{40,64}$/.test(sha) ? sha : '';
    })();
    const sha = await mergeBaseRef;
    if (!sha) return main;
    const old = (await publicTree(sha)).get(key);
    return old && old === indexedOid ? old : main;
  }
  let mergeBaseRef;
  const excludedSource = (path,rule) => Object.assign(new Error('Excluded source: use local fallback'), {code:'excluded-source-file',detail:`${Buffer.isBuffer(path)?path.toString('utf8'):String(path)}: ${rule}`});
  files.sort(Buffer.compare);
  files = files.filter((path,i) => !i || !path.equals(files[i-1]));
  if (files.reduce((size,path) => size + path.length + 3,0) > LIMIT) throw new Error('Inventory limit exceeded; use local fallback');
  validateTestNames(files);
  const rootInfo = await fs.lstat(Buffer.from(cwd));
  if (rootInfo.isSymbolicLink() || !rootInfo.isDirectory()) throw new Error('Invalid inventory root');
  const entries = [], excluded = [], identities = new Map();
  // Deletion evidence is loaded once; each caller reports its own path.
  let deletedLoad;
  const deletedWorktreePaths=()=>deletedLoad ??= (async()=>{
    const deleted=await exec({file:'git',args:['diff','--no-ext-diff','--no-textconv','--name-status','-z','--no-renames',head??'HEAD','--'],cwd});
    if(deleted.code!==0)throw new Error('deletion evidence unavailable');
    const fields=splitPaths(deleted.stdout),paths=new Set();
    for(let i=0;i<fields.length;i+=2) {
      if(!/^[ACDMTUXB]$/.test(fields[i].toString())||!fields[i+1])throw new Error('invalid deletion evidence');
      if(fields[i].equals(Buffer.from('D')))paths.add(fields[i+1].toString('hex'));
    }
    return paths;
  })();
  // Each leaf runs the same per-leaf checks; leaves run concurrently and their
  // results are reassembled in inventory order (see orderedPool).
  let admittedBytes=0;
  const admittedSizes=new Map();
  const leaves = await orderedPool(files, MANIFEST_CONCURRENCY, async path => {
    if (manifestMode === 'tracked' && path.equals(Buffer.from('coverage/coverage-final.json'))) return {excluded:path};
    if (trackedLinks.has(path.toString('hex'))) return;
    const {parts,names,excluded:excludedByPolicy,credentialSource}=classifyManifestPath(path);
    let publicOid;
    if (credentialSource && !names.includes('node_modules')) {
      const key = path.toString('base64');
      const indexedOid = indexBlobs.get(key);
      publicOid = await publicBlob(key, indexedOid);
      if (!indexedOid || indexedOid !== publicOid) {
        // Not tracked-and-identical to origin/main: never ships. Source files
        // refuse the manifest (local fallback); other types stay excluded as before.
        if (sourceExtension.test(names.at(-1))) throw excludedSource(path,'credential-named-not-identical-to-main');
        publicOid = undefined;
      }
    }
    if ((excludedByPolicy && !publicOid) || names.includes('node_modules')) {
      const excludedTest = isTestFile(path) || /\.(test|spec)\./.test(parts.at(-1).toString('latin1'));
      if (!names.includes('node_modules') && excludedByPolicy && excludedTest && /\.(?:mjs|js|ts|tsx|jsx|css|md|html)$/.test(names.at(-1))) {
        throw excludedSource(path,'excluded-policy-test');
      }
      if (excludedTest) throw new Error('Excluded test: use local fallback');
      return {excluded:path};
    }
    if(!trackedMode && !listFiles && !trackedOnly && indexBlobs.has(path.toString('base64'))) {
      const missing=await fs.lstat(bytePath(cwd,path)).then(()=>false,error=>{if(error.code==='ENOENT')return true;throw error;});
      if(missing) {
        let deleted;
        try {deleted=await deletedWorktreePaths();}catch {throw manifestRefusal('manifest-worktree-mismatch',path);}
        if(!deleted.has(path.toString('hex')))throw manifestRefusal('manifest-worktree-mismatch',path);
        return;
      }
    }
    let absolute = Buffer.from(cwd), st;
    for (const [i,part] of parts.entries()) {
      absolute = bytePath(absolute,part);
      try { st = await inventoryStat(fs,absolute); }
      catch(error) { if(tree)throw manifestRefusal('dirty',path); throw error; }
      if (st.isSymbolicLink()) throw manifestRefusal('unshipped-symlink',absolute.subarray(Buffer.byteLength(cwd)+1));
      if (i === parts.length-1 ? !st.isFile() : !st.isDirectory()) throw tree ? manifestRefusal('dirty',path) : new Error('Unsafe inventory component');
    }
    identities.set(path.toString('hex'),st);
    const previous=!trackedMode && !trackedOnly && !credentialSource && reuse?.get(path.toString('hex'));
    const executable=!!(st.mode & 0o111), tracked=indexBlobs.has(path.toString('base64'));
    const stable=previous?.stat && ['dev','ino','size','mode','mtimeNs','ctimeNs','mtimeMs','ctimeMs'].every(key=>st[key]===previous.stat[key]);
    if(previous && stable && st.size===previous.size && executable===previous.executable)
      return {entry:{path,sha256:previous.sha256,executable,tracked}};
    const hashDone=beginSub('hashing');
    if (manifestMode === 'tracked') {
      const oid=validationTree ? validationTree.entries.get(path.toString('base64'))?.oid : indexBlobs.get(path.toString('base64'));
      if (st.size>FORGE_MANIFEST_FILE_CAP && !sizeExceptions.some(exception=>Buffer.from(exception.path).equals(path)&&exception.oid===oid))
        throw manifestRefusal('oversize',path);
    }
    const content = await readManifestFile(absolute,st,fs);
    if (validationTree) {
      validateTrackedFile({path,content,st,tree:validationTree,refuse:manifestRefusal,sizeExceptions});
    }
    if (manifestMode === 'tracked') {
      admittedBytes+=content.length;
      admittedSizes.set(path.toString('hex'),content.length);
      if (byteBudget.bytes+admittedBytes>totalCap) throw manifestRefusal('total-oversize',path);
    }
    if (publicOid || trackedOnly) {
      publicOid ??= indexBlobs.get(path.toString('base64'));
      if (!publicOid) throw new Error('Sibling index unavailable');
      // Index equality alone must not authorize private, unstaged working bytes.
      const oid = createHash(publicOid.length === 64 ? 'sha256' : 'sha1')
        .update(`blob ${content.length}\0`).update(content).digest('hex');
      if (oid !== publicOid) throw excludedSource(path,'credential-named-content-differs-from-main');
    }
    hashDone();
    // Match warm export: pattern-spelling public files stay excluded without
    // aborting unrelated work. The public worktree identity check above still
    // refuses private edits; manifestEntry remains a fail-closed leaf guard.
    if(credentialSource&&credentialContentFinding(path,content))return {excluded:path};
    return {entry:manifestEntry(path,content,!!(st.mode & 0o111),indexBlobs.has(path.toString('base64')),onWarning)};
  });
  for (const leaf of leaves) {
    if (leaf?.entry) entries.push(leaf.entry);
    else if (leaf?.excluded) excluded.push(leaf.excluded);
  }
  const sourceEntries=[...entries],projected=new Map(),projecting=new Set();
  let projectionCount=entries.length,projectionBytes=entries.reduce((size,entry)=>size+entry.path.length+1,0);
  function project(link) {
    const key=link.linkPath.toString('hex');
    if(projected.has(key))return projected.get(key);
    if(projecting.has(key))throw manifestRefusal('unshipped-symlink',link.linkPath);
    projecting.add(key);
    if (excluded.some(path=>underPath(path,link.sourcePrefix)))
      throw manifestRefusal('unshipped-symlink',link.linkPath);
    const targets = sourceEntries.filter(entry=>underPath(entry.path,link.sourcePrefix));
    for(const nested of trackedLinks.values())if(underPath(nested.linkPath,link.sourcePrefix))targets.push(...project(nested));
    if (!targets.length) throw manifestRefusal('unshipped-symlink',link.linkPath);
    const leaves=[];
    for (const entry of targets) {
      const path=Buffer.concat([directoryPrefix(link.linkPath),entry.path.subarray(link.sourcePrefix.length)]);
      if (manifestMode === 'tracked' && path.equals(Buffer.from('coverage/coverage-final.json'))) continue;
      // Only the established Claude bridges may bypass their dot-directory prefix;
      // their remaining components and all other aliases obey the normal policy.
      const bridge=['.claude/skills/','.claude/agent-memory/'].find(prefix=>path.subarray(0,prefix.length).equals(Buffer.from(prefix)));
      const policy=classifyManifestPath(bridge?path.subarray(bridge.length):path);
      const sourcePath=entry.sourcePath??entry.path,sourcePolicy=classifyManifestPath(sourcePath);
      // Preserve the established memory bridge's exact image of verified regular
      // sources. Credential-named source entries already passed public-blob identity
      // and content checks above. Nested links and other alias roots never qualify.
      const verifiedMemory=link.linkPath.equals(Buffer.from('.claude/agent-memory'))
        &&link.targetPath.equals(Buffer.from('agent-memory-src'))
        &&entry.tracked&&!entry.sourcePath&&!entry.links?.length
        &&policy.credentialSource&&sourcePolicy.credentialSource;
      // Source flags still count: a credential-named real directory behind another
      // bridge cannot launder them away, even when the alias suffix looks clean.
      if(((policy.excluded||sourcePolicy.excluded)&&!verifiedMemory)||policy.names.includes('node_modules'))throw manifestRefusal('unshipped-symlink',link.linkPath);
      if(++projectionCount>100000||(projectionBytes+=path.length+1)>LIMIT)throw manifestRefusal('manifest-walk-limit',path);
      leaves.push({...entry,path,tracked:false,sourcePath:entry.sourcePath??entry.path,links:[link,...(entry.links??[])]});
    }
    projecting.delete(key);projected.set(key,leaves);
    return leaves;
  }
  for(const link of trackedLinks.values())entries.push(...project(link));
  if (manifestMode === 'tracked') {
    const total=entries.reduce((sum,entry)=>sum+(admittedSizes.get((entry.sourcePath??entry.path).toString('hex'))??0),0);
    if(byteBudget.bytes+total>totalCap)throw manifestRefusal('total-oversize','.');
    byteBudget.bytes+=total;
  }
  if(trackedLinks.size) {
    entries.sort((a,b)=>Buffer.compare(a.path,b.path));
    validateTestNames(entries.map(entry=>entry.path));
  }
  walkDone(); // Includes hashing; the separate hashing counter identifies its share.
  let siblings;
  if (!trackedOnly && entries.some(entry => entry.path.equals(Buffer.from('vitest.shared.ts')))) {
    let siblingStage = 'config';
    try {
      const config = await fs.readFile(join(cwd,'vitest.shared.ts'),'utf8');
      if (createHash('sha256').update(config).digest('hex') !== entries.find(entry => entry.path.equals(Buffer.from('vitest.shared.ts'))).sha256)
        throw new Error('Config changed during inventory');
      const dependencies = [...config.matchAll(/["'`]((?:\.\.\/)[^"'`]+)["'`]/g)].map(match => match[1]);
      dependencies.push(...await siblingPathReferences(config));
      if (dependencies.some(path => !Object.values(SIBLING_PATHS).includes(path)))
        throw Object.assign(new Error('Unsupported sibling dependency'),{code:'unsupported-sibling-dependency'});
      const siblingRoot = resolve(cwd,'../frontierui');
      // An absent optional sibling is empty; every other inventory failure stays closed.
      siblingStage = 'lstat';
      const present = dependencies.length && await fs.lstat(siblingRoot).then(() => true, error => {
        if (error.code === 'ENOENT') return false;
        throw error;
      });
      if (present) {
        // Tracked validation reports HEAD byte/mode mismatches as dirty before
        // the final status check; legacy retains its original early status check.
        siblingStage = 'check';
        const checked = await checkSibling(siblingRoot,exec,fs,{checkClean:manifestMode !== 'tracked'});
        siblingStage = 'ls-files';
        const result = await exec({file:'git',args:['ls-files','-z','--',...Object.values(SIBLING_PATHS).map(path => path.slice('../frontierui/'.length))],cwd:siblingRoot});
        if (result.code !== 0) throw Object.assign(new Error('Sibling inventory unavailable'),{siblingGit:'ls-files',gitExit:result.code});
        siblingStage = 'prefix';
        const files = splitPaths(result.stdout);
        const prefixes = Object.values(SIBLING_PATHS).map(path => Buffer.from(path.slice('../frontierui/'.length)+'/'));
        if (files.some(path => !prefixes.some(prefix => path.subarray(0,prefix.length).equals(prefix)))) throw new Error('Unsupported sibling inventory');
        const siblingDone=beginSub('sibling-inventory');
        siblingStage = 'snapshot';
        const snapshot = await buildManifest({cwd:siblingRoot,exec,fs,listFiles:async()=>files,trackedOnly:true,onWarning,
          ...(manifestMode === 'tracked' ? {manifestMode,env,sizeExceptions,totalCap,byteBudget,head:checked.sha} : {})});
        siblingDone();
        siblingStage = 'recheck';
        if (!sameSiblingEvidence(await checkSibling(siblingRoot,exec,fs),checked)) throw new Error('Sibling HEAD changed');
        siblings = {frontierui:{sha:checked.sha,roots:checked.roots,entries:snapshot.entries,excluded:snapshot.excluded}};
      }
    } catch (error) {
      error.siblingCause = siblingCause(siblingStage, error);
      if(typeof error.path==='string'){const rel=relative(resolve(cwd,'../frontierui'),Buffer.isBuffer(error.path)?error.path.toString('utf8'):error.path);if(rel&&!rel.startsWith('..'))error.siblingPath=rel;}
      error.code = ['unsupported-sibling-dependency','excluded-source-file','ignored-test-file',
        ...(manifestMode === 'tracked' ? ['dirty','oversize','total-oversize','binary-type'] : [])].includes(error.code) ? error.code : 'sibling-inventory-failed';
      throw error;
    }
  }
  try {await timed(beginSub,'cross-check',()=>crossCheckManifest({cwd,fs,entries,identities,indexBlobs,trackedLinks,
    ignoredPaths:new Set(ignoredPaths.map(path=>path.toString('hex'))),exec,head,rootInfo,scoped:trackedOnly&&!!listFiles}));}
  catch(error) {throw error.code?.startsWith('manifest-')||['unshipped-test-file','unshipped-symlink'].includes(error.code)
    ? error : manifestRefusal('manifest-worktree-mismatch',error.detail??(error.path?relative(cwd,Buffer.isBuffer(error.path)?error.path.toString('utf8'):error.path):'.'));}
  const manifest = {entries,excluded,...(siblings ? {siblings} : {})};
  const wire = manifestWire(manifest);
  if (Buffer.byteLength(JSON.stringify(wire)) > LIMIT - 16384) throw new Error('Manifest wire limit exceeded; use local fallback');
  return {...manifest,manifestDigest:digestManifest(wire)};
}

// Bound discovery work to at most four Git calls per advertised base. Missing
// ranking evidence retains advertised (newest-first) order as the safe tie-break.
export async function rankBases({cwd=process.cwd(),exec=defaultExec,env=process.env,bases}={}) {
  exec=await bindGit({cwd,env,exec});
  if(!Array.isArray(bases)||bases.length>BASE_RETENTION)return [];
  if(bases.some(base=>!base||!/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(base.sha)||!/^[a-f0-9]{64}$/.test(base.manifestDigest)))return [];
  const ranked=[];
  for(const [index,base] of bases.entries()) {
    try {
      if((await exec({file:'git',args:['cat-file','-e',base.sha+'^{commit}'],cwd})).code!==0)continue;
      const ancestor=(await exec({file:'git',args:['merge-base','--is-ancestor',base.sha,'HEAD'],cwd})).code===0;
      let distance=Infinity;
      try {
        const result=await exec({file:'git',args:ancestor?['rev-list','--count',base.sha+'..HEAD']:['diff','--name-only','-z',base.sha,'HEAD','--'],cwd});
        const bytes=ancestor?protocolText(result.stdout,128):result.stdout;
        if(!ancestor&&(!Buffer.isBuffer(bytes)||bytes.length>LIMIT))throw new Error('Base diff bound exceeded');
        if(result.code===0) {
          if(ancestor&&/^\d+\s*$/.test(bytes)&&Number.isSafeInteger(Number(bytes)))distance=Number(bytes);
          else if(!ancestor&&(bytes.length===0||bytes.at(-1)===0))distance=bytes.reduce((n,b)=>n+Number(b===0),0);
        }
      }catch { /* Unknown distance retains newest local order. */ }
      ranked.push({base,index,ancestor,distance});
    }catch { /* Unavailable local commit: try the remaining advertised bases. */ }
  }
  return ranked.sort((a,b)=>Number(b.ancestor)-Number(a.ancestor)||a.distance-b.distance||a.index-b.index).map(r=>r.base);
}
export async function selectBase(options={}) {return (await rankBases(options))[0]??null;}
const manifestFailure=error=>String(error?.message??error??'Base evidence unavailable').replace(/[\x00-\x1f\x7f-\x9f]/g,' ').slice(0,200)||'Base evidence unavailable';
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
/** Why a step failed: `code: [step] [exit n] word`, every part from the fixed lists in heavy-admission.mjs. */
export function safeErrorDetail(error) {
  const code=CAUSE_CODES.has(error?.code)?error.code:errorCode(error);
  const seen=[error?.code,error?.message??error,error?.detail,error?.stderr].map(part=>String(part??'')).join('\n');
  const word=error?.name==='SyntaxError'?'unreadable-reply':CAUSE_WORDS.find(([,pattern])=>pattern.test(seen))?.[0]??'unknown';
  const step=CAUSE_STEPS.has(error?.step)?error.step:undefined;
  const exit=Number.isInteger(error?.exitCode)?`exit ${error.exitCode}`:undefined;
  return `${code}: ${[step,exit,word].filter(Boolean).join(' ')}`;
}
const commandFailure=(step,message,result)=>Object.assign(new Error(message),{step,exitCode:result.code,stderr:result.stderr});
export async function buildDeltaManifest({cwd=process.cwd(),exec=defaultExec,fs=filesystem,base,head,env=process.env,beginSub=noTiming,onWarning,shadow=false}={}) {
  exec=await bindGit({cwd,env,exec});
  if(!base || digestManifest(base.manifest)!==base.manifestDigest)throw new Error('Base manifest digest mismatch');
  const snapshot=decodeManifest(base.manifest);
  const git=async (args,input)=>{const result=await timed(beginSub,args[0]==='cat-file'?'base-blob-verification':'git-evidence',()=>exec({file:'git',args,cwd,...(input===undefined?{}:{input})}));if(result.code!==0||!Buffer.isBuffer(result.stdout)||result.stdout.length>LIMIT)throw new Error('Delta git evidence unavailable; use full ship');return result.stdout;};
  const baseEntries=new Map(snapshot.entries.map(entry=>[entry.path.toString('hex'),entry]));
  let blobs=new Map(),reuse,changed,manifestMode='full-scan',manifestReason;
  try {
    // Git cleanliness is byte evidence only with conservative stat checks and
    // no fsmonitor. Missing/invalid config evidence must also disable reuse.
    manifestReason='unsafe stat config or unavailable config evidence';
    const config=async args=>{
      const result=await timed(beginSub,'git-evidence',()=>exec({file:'git',args:['config',...args],cwd}));
      if(![0,1].includes(result.code)||!Buffer.isBuffer(result.stdout)||result.stdout.length>LIMIT
        ||(result.code===1?result.stdout.length:!result.stdout.length))throw new Error('Invalid Git stat config evidence');
      return result.code===1?undefined:result.stdout;
    };
    const settings=new Map();
    const records=(await config(['-z','--get-regexp','^core\\.(trustctime|checkstat|fsmonitor|untrackedcache|splitindex)$']))??Buffer.alloc(0);
    if(records.length&&records.at(-1)!==0)throw new Error('Incomplete Git stat config');
    for(const record of records.toString('utf8').split('\0').slice(0,-1)) {
      const newline=record.indexOf('\n'),key=newline<0?record:record.slice(0,newline);
      if(!/^core\.(trustctime|checkstat|fsmonitor|untrackedcache|splitindex)$/.test(key))throw new Error('Invalid Git stat config key');
      if(key==='core.fsmonitor'&&!/^(false|no|off|0)$/i.test(newline<0?'':record.slice(newline+1)))
        throw new Error('Unsafe Git stat config');
      settings.set(key,newline<0?'':record.slice(newline+1));
    }
    // Let Git normalize boolean spellings (including bare keys and numbers);
    // core.trustctime defaults to true only when the key is absent.
    const trustctime=await config(['--type=bool','--get','core.trustctime']);
    if(trustctime!==undefined&&!['true\n','false\n'].includes(trustctime.toString()))throw new Error('Invalid Git trustctime');
    if(settings.has('core.trustctime')!==(trustctime!==undefined))throw new Error('Incomplete Git trustctime');
    if(trustctime?.toString()==='false\n'
      ||(settings.has('core.checkstat')&&settings.get('core.checkstat').toLowerCase()!=='default')
      ||(settings.has('core.fsmonitor')&&!/^(false|no|off|0)$/i.test(settings.get('core.fsmonitor'))))throw new Error('Unsafe Git stat config');
    manifestReason=undefined;
    if(typeof base.sha!=='string'||!/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(base.sha))throw new Error('invalid base sha');
    const tree=parseGitTree(await git(['ls-tree','-r','-l','-z',base.sha]),{sizes:true,links:true});
    blobs=new Map(tree.filter(entry=>!entry.symlink).map(entry=>[entry.path.toString('hex'),entry]));
    // Capture metadata before Git evidence; a subsequent write invalidates reuse.
    const stats=new Map();
    await timed(beginSub,'lstat-pass',async()=>{
      let next=0;
      const workers=Array.from({length:Math.min(16,snapshot.entries.length)},async()=>{
        while(next<snapshot.entries.length) {
          const entry=snapshot.entries[next++];
          try {stats.set(entry.path.toString('hex'),await inventoryStat(fs,bytePath(cwd,entry.path)));}
          catch(error){if(error.code!=='ENOENT')throw error;}
        }
      });
      // Drain all workers even on error; never start Git evidence with stats in flight.
      const results=await Promise.allSettled(workers);
      const failed=results.find(result=>result.status==='rejected');
      if(failed)throw failed.reason;
    });
    // Status, flags and attributes remain after the entire capture barrier.
    // Speculating these reads before lstat could authorize stale clean evidence.
    changed=new Set([
      ...splitPaths(await git(['diff','--no-ext-diff','--no-textconv','--name-only','-z','--no-renames',base.sha,head??'HEAD','--'])),
      ...parseGitStatus(await git(['status','--porcelain=v1','-z','--untracked-files=all'])),
    ].map(path=>path.toString('hex')));
    // Filters/encodings and index flags can hide byte changes from status.
    // Such leaves need ordinary hashing, even if their normalized Git blob is clean.
    // -a lists only attributes that are set, keeping output small on large trees.
    const attributes=splitPaths(await git(['check-attr','-a','-z','--stdin'],nulPaths(snapshot.entries.map(entry=>entry.path))));
    if(attributes.length%3)throw new Error('Incomplete Git attributes');
    const sensitive=new Set(['filter','working-tree-encoding','ident','text','eol']);
    for(let i=0;i<attributes.length;i+=3) {
      // A driver may literally be named 'unset'/'set'; any listed attribute is treated as active.
      if(sensitive.has(attributes[i+1].toString('latin1')))changed.add(attributes[i].toString('hex'));
    }
    for(const record of splitPaths(await git(['ls-files','-f','-v','-z']))) {
      if(record.length<3||record[1]!==32)throw new Error('Invalid Git index flags');
      if(record[0]===83 || (record[0]>=97 && record[0]<=122))changed.add(record.subarray(2).toString('hex'));
    }
    reuse=new Map();
    const blobHashes=new Map();
    let reader;
    try {
      for(const entry of snapshot.entries) {
        const key=entry.path.toString('hex'),blob=blobs.get(key),stat=stats.get(key);
        if(changed.has(key) || !blob || !stat || blob.size!==stat.size || blob.size>LIMIT
          || classifyManifestPath(entry.path).credentialSource)continue;
        // Git cleanliness binds the worktree to the Git blob, not to arbitrary
        // warm snapshot bytes. Prove that the snapshot hash names those bytes.
        if(!blobHashes.has(blob.oid)) {
          if(exec[gitBinding]?.default)reader ??= createGitBlobReader({cwd,binding:exec});
          const content=reader ? await timed(beginSub,'base-blob-verification',()=>reader.read(blob.oid)) : await git(['cat-file','blob',blob.oid]);
          const oid=createHash(blob.oid.length===64?'sha256':'sha1')
            .update(`blob ${content.length}\0`).update(content).digest('hex');
          if(content.length!==blob.size || oid!==blob.oid)throw new Error('Invalid base blob evidence');
          blobHashes.set(blob.oid,createHash('sha256').update(content).digest('hex'));
        }
        if(blobHashes.get(blob.oid)!==entry.sha256)continue;
        reuse.set(key,{...entry,size:blob.size,stat});
      }
    } finally {await reader?.close();}
    manifestMode='git-delta';
  } catch {manifestReason ??='base or git evidence unavailable';reuse=undefined;}
  const manifest=await buildManifest({cwd,exec,fs,head,reuse,env,beginSub,onWarning,shadow});
  // Transfer decisions still compare the complete manifest, including fresh modes.
  const final=new Set(manifest.entries.map(e=>e.path.toString('hex')));
  const deltaPaths=manifest.entries.filter(entry=>{
    const previous=baseEntries.get(entry.path.toString('hex'));
    return entry.sourcePath || !previous || previous.sha256!==entry.sha256 || previous.executable!==entry.executable;
  }).map(e=>e.path).sort(Buffer.compare);
  const deletions=snapshot.entries.filter(e=>!final.has(e.path.toString('hex'))).map(e=>e.path);
  const sources=new Map(manifest.entries.map(entry=>[entry.path.toString('hex'),entry.sourcePath??entry.path]));
  let deltaBytes=0;for(const path of deltaPaths)deltaBytes+=(await fs.lstat(bytePath(cwd,sources.get(path.toString('hex'))))).size;
  return {...manifest,manifestMode,...(manifestReason?{manifestReason}:{}),changedCount:changed?.size??0,baseCount:snapshot.entries.length,deltaPaths,deletions,deltaBytes,baseSha:base.sha,baseManifestDigest:base.manifestDigest,baseBlobs:blobs};
}
// Reproduce the legacy length-prefixed input binding without staging base
// files: unchanged content is read from local Git objects, delta from staging.
async function digestDeltaInput(delta,stage,cwd,exec) {
  exec=await bindGit({cwd,exec});
  const reader=exec[gitBinding]?.default?createGitBlobReader({cwd,binding:exec}):null;
  const changed=new Set(delta.deltaPaths.map(p=>p.toString('hex'))),hash=createHash('sha256'),nodes=new Map();
  const field=data=>{const b=Buffer.from(data);hash.update(String(b.length)+':');hash.update(b);};
  for(const entry of delta.entries){nodes.set(entry.path.toString('hex'),entry);for(let i=0;i<entry.path.length;i++)if(entry.path[i]===47){const path=entry.path.subarray(0,i);nodes.set(path.toString('hex'),{path,directory:true});}}
  const directories=new Map();
  for(const entry of nodes.values()) {
    const slash=entry.path.lastIndexOf(47),parent=entry.path.subarray(0,slash<0?0:slash).toString('hex');
    if(!directories.has(parent))directories.set(parent,[]);
    directories.get(parent).push(entry);
  }
  const walk=async prefix=>{
    const children=(directories.get(prefix.toString('hex'))??[]).sort((a,b)=>Buffer.compare(a.path,b.path));
    for(const entry of children){field(entry.path);if(entry.directory){field('dir');await walk(entry.path);continue;}
      let content;
      if(changed.has(entry.path.toString('hex')))content=await filesystem.readFile(bytePath(stage,entry.path));
      else {const blob=delta.baseBlobs.get(entry.path.toString('hex'));if(reader)content=await reader.read(blob.oid);else {const result=await exec({file:'git',args:['cat-file','blob',blob.oid],cwd});if(result.code!==0||!Buffer.isBuffer(result.stdout)||result.stdout.length>LIMIT)throw new Error('Base blob unavailable; use full ship');content=result.stdout;}}
      if(createHash('sha256').update(content).digest('hex')!==entry.sha256)throw new Error('Base content differs from manifest');
      field('file');field(entry.executable?'73':'0');field(String(content.length));hash.update(content);
    }
  };
  try{await walk(Buffer.alloc(0));return hash.digest('hex');}finally{await reader?.close();}
}

// All sibling evidence is local Git evidence; never ask Forge to resolve a revision.
async function checkSibling(root, exec, fs, {checkClean = true} = {}) {
  exec=await bindGit({cwd:root,exec});
  const roots = [];
  for (const path of [root,...Object.values(SIBLING_PATHS).map(path => resolve(root,'..',path.slice(3)))]) {
    const info = await fs.lstat(path);
    if (info.isSymbolicLink() || !info.isDirectory()) throw new Error('Unsafe or missing sibling directory');
    roots.push({dev:info.dev,ino:info.ino});
  }
  const git = async args => {
    const result = await exec({file:'git',args,cwd:root});
    if (result.code !== 0) throw Object.assign(new Error('Sibling Git evidence unavailable'),{siblingGit:args[0],gitExit:result.code});
    return protocolText(result.stdout,LIMIT);
  };
  if (await fs.realpath(root) !== (await git(['rev-parse','--show-toplevel'])).trim()) throw new Error('Unresolvable sibling worktree');
  const sha = (await git(['rev-parse','HEAD'])).trim();
  if (!/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(sha)) throw new Error('Invalid sibling HEAD');
  if (checkClean && (await git(['status','--porcelain=v1','-z','--untracked-files=normal','--',...Object.values(SIBLING_PATHS).map(path => path.slice('../frontierui/'.length))])).length) throw new Error('Dirty sibling worktree');
  return {sha,roots};
}
const sameSiblingEvidence = (actual, expected) => actual.sha === expected.sha && JSON.stringify(actual.roots) === JSON.stringify(expected.roots);

// Only protocol JSON is decoded, never inventory bytes.
function protocolText(stdout, limit) {
  if ((!Buffer.isBuffer(stdout) && typeof stdout !== 'string') || Buffer.byteLength(stdout) > limit) throw new Error('Invalid protocol output');
  if (Buffer.isBuffer(stdout)) {
    const text = stdout.toString('utf8');
    if (!Buffer.from(text).equals(stdout)) throw new Error('Invalid protocol UTF-8');
    return text;
  }
  return stdout;
}

export function easternTimestamp(ms) {
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23',timeZoneName:'longOffset'}).formatToParts(new Date(ms)).map(p=>[p.type,p.value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}.${String(new Date(ms).getUTCMilliseconds()).padStart(3,'0')}${parts.timeZoneName.replace('GMT','')}`;
}
const stageDirectoryIn=(fs,root,rootMode,dirMode)=>async path=>{
  const mode = path === root ? rootMode : dirMode;
  await fs.mkdir(path,{recursive:true,mode});
  await fs.chmod(path,mode);
  const st = await fs.lstat(path);
  if (!st.isDirectory() || st.isSymbolicLink() || (st.mode & 0o7777) !== mode)
    throw new Error('Invalid staging directory mode');
};
// Copy manifest leaves into a private stage, re-hashing every staged byte.
async function stageSnapshot({fs,stageDirectory,source:sourceRoot,destination:destinationRoot,entries,onStaged}) {
  await stageDirectory(destinationRoot);
  const rootInfo = await fs.lstat(sourceRoot);
  if (rootInfo.isSymbolicLink() || !rootInfo.isDirectory()) throw new Error('Unsafe staging root');
  for (const entry of entries) {
    const parts = pathParts(entry.path);
    let source = Buffer.from(sourceRoot), destination = Buffer.from(destinationRoot);
    if (entry.sourcePath)for(const link of entry.links)await verifyTrackedLink(sourceRoot,link,fs);
    const sourceParts = pathParts(entry.sourcePath ?? entry.path);
    for (const [i, part] of sourceParts.entries()) {
      source = bytePath(source, part);
      const st = await fs.lstat(source);
      if (st.isSymbolicLink() || (i === sourceParts.length - 1 ? !st.isFile() : !st.isDirectory())) throw new Error('Unsafe staging source');
    }
    for (const [i, part] of parts.entries()) {
      destination = bytePath(destination, part);
      if (i < parts.length - 1) await stageDirectory(destination);
    }
    // Pin the leaf and reject special files before reading; NONBLOCK also
    // prevents a raced-in FIFO from hanging admission before fstat.
    const fd = await fs.open(source, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    let sourceStamp;
    try {
      const st = await fd.stat({bigint:true});
      sourceStamp = st;
      if (!st.isFile() || !!(st.mode & 0o111n) !== entry.executable) throw new Error('Invalid staging source');
      const mode = entry.executable ? 0o755 : 0o644;
      await fs.writeFile(destination, await fd.readFile(), {flag:'wx', mode});
      await fs.chmod(destination, mode);
      await fs.utimes(destination, timestampSeconds(st,'atime'), timestampSeconds(st,'mtime'));
      const staged = await fs.lstat(destination);
      if (!staged.isFile() || staged.isSymbolicLink() || (staged.mode & 0o7777) !== mode)
        throw new Error('Invalid staging file mode');
    } finally {await fd.close();}
    // Node has no openat: an ancestor can race the leaf open. Re-hashing
    // every staged byte against the verified public-content manifest
    // confines swaps to identical bytes or not-started, before any rsync.
    const stagedContent=await fs.readFile(destination);
    const hash = createHash('sha256').update(stagedContent).digest('hex');
    if (hash !== entry.sha256) throw new Error('Staged bytes differ from manifest');
    await onStaged?.(entry,destination,stagedContent,sourceStamp);
  }
  const after = await fs.lstat(sourceRoot);
  if (after.isSymbolicLink() || after.ino !== rootInfo.ino || after.dev !== rootInfo.dev) throw new Error('Staging root swapped');
}

// Shared by the run and presync: one base selection and one delta manifest
// builder, so both apply identical exclusion and walk checks.
async function discoverDelta({cwd,exec,fs,env,host,discovery,fetchBaseManifest,head,beginSub=noTiming,onWarning,shadow=false}) {
  const gitDir=exec[gitBinding]?.dir;
  if(discovery.code!==0)throw new Error('No base capabilities');
  const caps=JSON.parse(protocolText(discovery.stdout,8192));
  if(caps.delta!==1)throw new Error('Delta unavailable');
  const candidates=await rankBases({cwd,exec,bases:caps.bases});
  if(!candidates.length)throw new Error('No local ready base');
  let selected,lastError;
  for(const base of candidates) {
    // A locally cached base manifest is used only when it hashes to the digest
    // Forge advertised in this run's fresh base discovery.
    const cached=gitDir?await readCachedBaseManifest(gitDir,host,base.manifestDigest,fs):undefined;
    if(cached){selected={...base,manifest:cached};break;}
    for(let attempt=0;attempt<2;attempt++) {
      try {
        const response=await fetchBaseManifest(base.sha);
        if(response.code!==0)throw new Error('Base manifest unavailable');
        const wire=JSON.parse(protocolText(response.stdout,LIMIT));
        if(digestManifest(wire)!==base.manifestDigest)throw new Error('Base manifest digest mismatch');
        decodeManifest(wire);
        selected={...base,manifest:wire};
        if(gitDir)try{writeJsonAtomic(join(gitDir,PRESYNC_BASE),{v:1,host,manifestDigest:base.manifestDigest,wire},{mode:0o600});}catch { /* cache is advisory */ }
        break;
      }catch(error){lastError=error;if(attempt===0)await delay(300);}
    }
    if(selected)break;
  }
  if(!selected)throw lastError;
  return buildDeltaManifest({cwd,exec,fs,base:selected,head,env,beginSub,onWarning,shadow});
}

// Presync (card 7515): ship a lane's delta leaves to a per-lane Forge cache
// ahead of the run. The run passes the cache only as an rsync --copy-dest
// basis, so nothing about what is trusted changes: rsync reuses a cached leaf
// only on a checksum match and Forge re-verifies every assembled byte.
const PRESYNC_STATE='forge-presync.json';
const PRESYNC_LOCK='forge-presync.lock';
const PRESYNC_BASE='forge-presync-base.json';
// @test-only-export-ok: tests prove a stale or tampered cache is never used.
export async function readCachedBaseManifest(gitDir,host,manifestDigest,fs=filesystem) {
  try {
    const path=join(gitDir,PRESYNC_BASE),st=await fs.lstat(path);
    if(!st.isFile()||st.size>2*LIMIT+4096)return undefined;
    const record=JSON.parse(await fs.readFile(path,'utf8'));
    if(!record||record.v!==1||record.host!==host||record.manifestDigest!==manifestDigest)return undefined;
    if(digestManifest(record.wire)!==manifestDigest)return undefined;
    decodeManifest(record.wire);
    return record.wire;
  } catch {return undefined;}
}
const PRESYNC_MAX_FILES=20000;
const presyncKeyPattern=/^[a-f0-9]{32}$/;
// @test-only-export-ok: tests read the lane state the run trusts.
export async function readPresyncState(gitDir,fs=filesystem) {
  try {
    const st=await fs.lstat(join(gitDir,PRESYNC_STATE));
    if(!st.isFile()||st.size>LIMIT)return null;
    const state=JSON.parse(await fs.readFile(join(gitDir,PRESYNC_STATE),'utf8'));
    if(!state||state.v!==1||typeof state.host!=='string'||!presyncKeyPattern.test(state.key))return null;
    return state;
  } catch {return null;}
}
async function matchPresync({exec,fs,host,delta,entries}) {
  try {
    const gitDir=exec[gitBinding]?.dir;
    if(!gitDir)return undefined;
    const state=await readPresyncState(gitDir,fs);
    // A cache synced against another base, host or file set is never offered.
    if(!state||state.host!==host||state.baseManifestDigest!==delta.baseManifestDigest||!state.files||typeof state.files!=='object')return undefined;
    let count=0,bytes=0;
    for(const entry of entries)if(Object.hasOwn(state.files,entry.path.toString('hex'))&&state.files[entry.path.toString('hex')]?.sha256===entry.sha256){count++;bytes+=state.files[entry.path.toString('hex')].size;}
    return {key:state.key,count,bytes};
  } catch {return undefined;}
}
const presyncEnv=env=>Object.fromEntries(['PATH','HOME','SSH_AUTH_SOCK'].filter(key=>typeof env[key]==='string').map(key=>[key,env[key]]));
async function acquirePresyncLock(path,fs) {
  for(let attempt=0;attempt<2;attempt++) {
    try {const handle=await fs.open(path,'wx',0o600);try{await handle.writeFile(`${process.pid}\n`);}finally{await handle.close();}return true;}
    catch(error) {
      if(error.code!=='EEXIST')throw error;
      const pid=Number((await fs.readFile(path,'utf8').catch(()=>'')).trim());
      let alive=true;
      try{if(Number.isSafeInteger(pid)&&pid>0)process.kill(pid,0);else alive=false;}catch(e){alive=e.code==='EPERM';}
      if(alive)return false;
      await fs.rm(path,{force:true});
    }
  }
  return false;
}
// One presync round. Every failure is recorded in the lane state and never
// thrown: a run must behave exactly as without presync.
export async function presync({cwd=process.cwd(),host='forge',root='/srv/forge-exec',exec=defaultExec,fs=filesystem,sshOptions,env=process.env,clock=Date.now,home}={}) {
  const {loadAdmissionPolicy} = await import('./heavy-admission.mjs');
  const policy = loadAdmissionPolicy({env,checkoutRoot:cwd,home});
  if (policy.manifestFailClosed || policy.settings.remote.manifest !== 'legacy')
    return {status:'skipped',reason:policy.manifestFailClosed ? policy.sources['remote.enabled'] : 'tracked-manifest'};
  if(!validRemoteHosts([{alias:host,root}]))return {status:'failed',reason:'invalid-host'};
  try {exec=await bindGit({cwd,env,exec});}catch {return {status:'failed',reason:'unbound-worktree'};}
  const gitDir=exec[gitBinding].dir;
  sshOptions ??= connectionOptions();
  const lock=join(gitDir,PRESYNC_LOCK);
  if(!await acquirePresyncLock(lock,fs).catch(()=>false))return {status:'busy'};
  let staging;
  const previous=await readPresyncState(gitDir,fs);
  const key=previous?.host===host?previous.key:randomBytes(16).toString('hex');
  const record=state=>writeJsonAtomic(join(gitDir,PRESYNC_STATE),{v:1,host,key,atET:easternTimestamp(clock()),...state},{mode:0o600});
  try {
    const ssh=(command,request)=>exec({file:'ssh',args:['--',host,`sudo -n -u ops /usr/local/libexec/forge-exec-run.mjs ${command}`],input:JSON.stringify(request),cwd,sshOptions});
    const delta=await discoverDelta({cwd,exec,fs,env,host,discovery:await ssh('bases',{}),fetchBaseManifest:sha=>ssh('base-manifest',{sha})});
    // Never ship a full tree or coverage in the background. Sibling trees are
    // left to the run's own transfer (a Follow-up).
    if(delta.manifestMode==='full-scan'){record({skipped:'full-scan'});return {status:'skipped',reason:'full-scan'};}
    const keys=new Set(delta.deltaPaths.map(path=>path.toString('hex')));
    const entries=delta.entries.filter(entry=>keys.has(entry.path.toString('hex')));
    if(entries.some(entry=>entry.path.equals(Buffer.from('coverage/coverage-final.json')))){record({skipped:'coverage'});return {status:'skipped',reason:'coverage'};}
    if(entries.length>PRESYNC_MAX_FILES){record({skipped:'too-many-files'});return {status:'skipped',reason:'too-many-files'};}
    staging=await fs.mkdtemp(join(tmpdir(),'forge-presync-'));
    // Slot users traverse but cannot list the cache; files stay readable.
    const files={};
    await stageSnapshot({fs,stageDirectory:stageDirectoryIn(fs,staging,0o711,0o711),source:cwd,destination:staging,entries,
      onStaged:(entry,destination,content)=>{files[entry.path.toString('hex')]={sha256:entry.sha256,size:content.length};}});
    const ready=await exec({file:'ssh',args:['--',host,`umask 077 && mkdir -p -m 0711 ${root}/presync && test -d ${root}/presync && test ! -L ${root}/presync && test -O ${root}/presync`],cwd,sshOptions});
    if(ready.code!==0)throw new Error('Presync cache unavailable');
    const copied=await exec({file:'rsync',args:['-a','--delete','--no-links','--safe-links','-e',`ssh ${sshOptions.map(quote).join(' ')}`,
      './',`${host}:${root}/presync/${key}/`],cwd:staging});
    if(copied.code!==0)throw new Error('Presync copy failed');
    record({baseSha:delta.baseSha,baseManifestDigest:delta.baseManifestDigest,files});
    return {status:'synced',count:entries.length,bytes:Object.values(files).reduce((n,f)=>n+f.size,0)};
  } catch(error) {
    try{record({error:manifestFailure(error)});}catch { /* state is advisory */ }
    return {status:'failed',reason:manifestFailure(error)};
  } finally {
    if(staging)await fs.rm(staging,{recursive:true,force:true}).catch(()=>{});
    await fs.rm(lock,{force:true}).catch(()=>{});
  }
}
// The run starts the next presync detached with a minimal env; it never waits.
export function spawnPresync({cwd,host,root='/srv/forge-exec',env=process.env,spawnFn=spawn}={}) {
  try {
    const child=spawnFn(process.execPath,[fileURLToPath(import.meta.url),'presync',`--host=${host}`,...(root==='/srv/forge-exec'?[]:[`--root=${root}`])],{cwd,env:presyncEnv(env),detached:true,stdio:'ignore'});
    child.on?.('error',()=>{});child.unref?.();
  } catch { /* presync is best effort */ }
}

/** One `location=local reason=…` line per local-fallback result; control and line/paragraph separators are stripped so a reason can never forge extra log lines. */
export function logLocalLocation(result,log) {
  if((result?.mode==='not-started'||result?.mode==='fallback')&&result.reason) {
    const reason=String(result.reason).replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu,'');
    (log??(text=>process.stderr.write(text)))(`location=local reason=${reason}\n`);
  }
}

export async function runRemote(options={}) {
  // Decide from the original caller options, before bindGit wraps the executor.
  // Carry this decision through retries; injected IO retains its legacy call sequence.
  const shadow=options.exec===undefined && options.fs===undefined && options.listFiles===undefined
    && (options.env??process.env).FORGE_MANIFEST_SHADOW!=='0';
  const clock=options.clock??Date.now,timings=[],start=clock();
  const pending=new Map();
  const begin=stage=>{
    const at=clock(),item={stage,startedAtET:easternTimestamp(at),ms:0};
    timings.push(item);pending.set(item,at);
    return extra=>{pending.delete(item);Object.assign(item,{ms:Math.max(0,Math.round(clock()-at)),...extra});};
  };
  // A caller that has to report a run it stops waiting for (killed, timed out) reads the steps so far from here.
  options.onTimings?.(()=>timings.map(item=>pending.has(item)?{...item,ms:Math.max(0,Math.round(clock()-pending.get(item)))}:{...item}));
  const result=await executeRemote({...options,shadow,clock,timings,begin});
  logLocalLocation(result,options.log);
  for(const [item,at] of pending)item.ms=Math.max(0,Math.round(clock()-at));
  timings.push({stage:'total',startedAtET:easternTimestamp(start),ms:Math.max(0,Math.round(clock()-start))});
  // Only the real transport presyncs; injected transports opt in explicitly.
  const after=options.spawnPresync??(options.exec===undefined?spawnPresync:null);
  if(after&&result.mode==='remote'&&timings.some(t=>t.stage==='rsync'&&t.shipMode==='delta'))after({cwd:options.cwd??process.cwd(),host:options.host??'forge',root:options.root??'/srv/forge-exec',env:options.env??process.env});
  return {...result,timings};
}


const DETAIL_MAX=200, DETAIL_FINDING=/^[A-Za-z0-9_-]+$/;
const SIBLING_STAGE=/^(config|lstat|check|ls-files|prefix|snapshot|recheck|unknown)(?![\s\S])/;
const validSiblingCause=value=>typeof value==='string'&&value.length<=150&&/^(config|lstat|check|ls-files|prefix|snapshot|recheck|unknown)(:[A-Za-z0-9-]+)*(?![\s\S])/.test(value)&&!TOKENISH.test(value);
const SIBLING_MESSAGES=new Map([
  ['Config changed during inventory','config-changed'], ['Unsupported sibling dependency','unsupported-dependency'],
  ['Sibling inventory unavailable','ls-files-failed'], ['Unsupported sibling inventory','unsupported-inventory'],
  ['Sibling HEAD changed','head-changed'], ['Unsafe or missing sibling directory','unsafe-dir'],
  ['Sibling Git evidence unavailable','git-failed'], ['Unresolvable sibling worktree','toplevel-mismatch'],
  ['Invalid sibling HEAD','bad-head'], ['Dirty sibling worktree','dirty-sibling-worktree'],
  ['unbound-worktree: use local fallback','unbound-worktree'], ['Invalid protocol output','protocol-output'],
  ['Invalid protocol UTF-8','protocol-utf8'], ['Captured output limit exceeded','output-cap'],
  ['Invalid manifest inventory framing','inventory-framing'], ['Unsafe manifest path','unsafe-path'],
  ['Unsafe manifest path component','unsafe-path-component'], ['Invalid git tree','git-tree'],
  ['Unsupported git tree mode','git-tree-mode'], ['Invalid git blob size','git-blob-size'], ['Invalid git status','git-status-parse'],
]);
export function siblingCause(stage,error){
  stage=typeof stage==='string'&&SIBLING_STAGE.test(stage)?stage:'unknown';
  try{
    if(!error||typeof error!=='object')return stage;
    const parts=[stage], {siblingGit,gitExit,message,code,syscall,name}=error;
    if(['rev-parse','status','ls-files'].includes(siblingGit))parts.push(`git-${siblingGit}`);
    if(Number.isInteger(gitExit)&&gitExit>=0&&gitExit<=255)parts.push(`exit-${gitExit}`);
    const signal=typeof message==='string'&&message.startsWith('Execution terminated: ')?message.slice(22):undefined;
    parts.push('msg-'+(SIBLING_MESSAGES.get(message)??(signal!==undefined?(/^SIG[A-Z0-9]{1,10}(?![\s\S])/.test(signal)?`terminated-${signal}`:'terminated'):'other')));
    if(typeof code==='string'&&/^(E[A-Z0-9]{1,20}|[a-z][a-z0-9-]{1,40})(?![\s\S])/.test(code))parts.push(`code-${code}`);
    if(typeof syscall==='string'&&/^[a-z]{2,16}(?![\s\S])/.test(syscall))parts.push(`syscall-${syscall}`);
    if(name!==undefined&&name!=='Error')parts.push('class-'+(['TypeError','RangeError','SyntaxError','ReferenceError','AggregateError'].includes(name)?name:'other'));
    const label=parts.join(':');
    return validSiblingCause(label)?label:stage;
  }catch{return stage;}
}
const DETAIL_BINARIES=new Set(['npm','npx','node','git','vitest','tsc','sh','bash','rsync','ssh','curl','python','python3']);
function safePathDetail(path){
  return keptName(path)?path:undefined;
}
// A warning is `name: rule`; both are judged by the shared rule.
function keptWarning(detail){
  const [name,rule,...more]=String(detail).split(': ');
  return !more.length&&keptName(name)&&(rule===undefined||keptName(rule));
}
const keptRule=rule=>DETAIL_FINDING.test(rule)&&rule.length<=60&&keptName(rule);
/** Safe fallback detail: repo-relative path (+ finding name) or a fixed binary name only; never content or a matched value. */
export function safeFallbackDetail(kind,raw,cause){
  let out;
  if(kind==='bundle-credential-hit'){
    const at=typeof raw==='string'?raw.lastIndexOf(': '):-1;
    const path=at>0?safePathDetail(raw.slice(0,at)):undefined, finding=at>0?raw.slice(at+2):'';
    if(path&&keptRule(finding))out=`${path}: ${finding}`;
  }else if(kind==='sibling-inventory-failed'){
    out=safePathDetail(raw);
    if(validSiblingCause(cause))return out&&out.length+7+cause.length<=DETAIL_MAX?`${out} cause=${cause}`:`cause=${cause}`;
  }
  else if(kind==='excluded-source-file'){
    const at=typeof raw==='string'?raw.lastIndexOf(': '):-1;
    const path=at>0?safePathDetail(raw.slice(0,at)):undefined, rule=at>0?raw.slice(at+2):'';
    if(path&&keptRule(rule))out=`${path}: ${rule}`;
  }
  else if(kind==='command-not-allowed'){
    const first=Array.isArray(raw)&&typeof raw[0]==='string'?raw[0]:'';
    return DETAIL_BINARIES.has(first)?first:'other';
  }
  return out&&out.length<=DETAIL_MAX?out:'unavailable';
}

/** R807: fail closed. A scan that throws is treated as git-needing, so the run needs an affirmed bundle or falls back local. */
export function detectTestNeedsGit({argv,cwd,route=routeNeedsGit,unproven=selectionUnproven}){
  try{return route({argv,cwd}).local===true||unproven({argv,cwd})===true;}catch{return true;}
}

/** What a warning callback or sink returns: only a native promise is watched, for its rejection. No other `then` is
 * called, because what it hands on cannot be watched; `failed` is run for such an answer instead. */
function watchNativeOnly(answer,failed){
  if(types.isPromise(answer)){
    // The built-in `then` asks the promise for its constructor; the answer must not decide that. It asks during the
    // call, so the promise gets its own property back afterwards: it belongs to the callback.
    const own=Reflect.getOwnPropertyDescriptor(answer,'constructor');
    const set=Reflect.defineProperty(answer,'constructor',own?{value:Promise}:{value:Promise,configurable:true});
    try {Promise.prototype.then.call(answer,undefined,failed);}
    finally {
      if(set&&own)Reflect.defineProperty(answer,'constructor',own);
      else if(set)Reflect.deleteProperty(answer,'constructor');
    }
  } else if(typeof answer?.then==='function')failed(new Error('answer not followed'));
}

async function executeRemote({ warningSink, argv, cwd = process.cwd(), env = process.env, runId = newRunId(), host = 'forge', root = '/srv/forge-exec', exec = defaultExec, listFiles, fs = filesystem, clock, timings, begin, disableDelta=false, sshOptions, cancelSignal, onRun, slotUnits = 1, transport, manifestMode = 'legacy', shadow = false, onCapabilities, onWarning, bundleMainMaxAgeMs = 600000, log = text=>process.stderr.write(text) } = {}) {
  let warningCount=0;
  // The credential-warn log is what a later re-tightening reads: never drop a warning silently. With no callback,
  // or when the callback throws, append it to remote-fallbacks.jsonl; a failed write is logged, never fatal.
  // A callback may keep less: heavy-admission's row names the file only, not the rule.
  const sink=warningSink??((reason,detail)=>import('./heavy-admission.mjs').then(({admissionLockRoot})=>{
    const root=admissionLockRoot(cwd,env),bound=v=>String(v).replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]/g,'?').slice(0,4096);
    mkdirSync(root,{recursive:true});
    appendFileSync(join(root,'remote-fallbacks.jsonl'),JSON.stringify({ts:new Date().toISOString(),reason:bound(reason),detail:keptWarning(detail)?bound(detail):'unavailable',lane:basename(cwd),kind:'credential-warn'})+'\n','utf8');
  }));
  const reportWarning=(reason,detail)=>{
    if(warningCount++>=20)return;
    const record=()=>{
      const unsaved=error=>{try{log(`remote-exec: could not record ${reason}: ${errorCode(error)}\n`);}catch{ /* logging only */ }};
      try {watchNativeOnly(sink(reason,detail),unsaved);}
      catch(error) {unsaved(error);}
    };
    // The callback may be synchronous or asynchronous; its failure is handled once.
    let handled=false;
    const failed=error=>{
      if(handled)return;
      handled=true;
      try{log(`remote-exec: onWarning callback failed (${errorCode(error)}); recording the warning in remote-fallbacks.jsonl\n`);}catch{ /* logging only */ }
      record();
    };
    if(!onWarning){record();return;}
    try {
      const done=onWarning(reason,detail);
      // No caller needs the answer, so it is not followed.
      watchNativeOnly(done,failed);
    } catch(error) {failed(error);}
  };
  const fallback = (reason, detail) => ({ mode: 'not-started', terminated: true, reason, detail });
  if (!validRemoteHosts([{alias:host,root}]))
    return fallback(root === '/srv/forge-exec' ? 'invalid-parameters' : 'invalid-target');
  if (!Number.isSafeInteger(slotUnits) || slotUnits < 1 || slotUnits > 256) return fallback('invalid-slot-units');
  const guardSplit = splitGuardReport(argv);
  const guardOutputFile = guardSplit.outputFile;
  argv = normalizeRemoteArgv(guardSplit.argv);
  if (!isAllowedCommand(argv)) return fallback('command-not-allowed',safeFallbackDetail('command-not-allowed',argv));
  const guardCollector = createGuardCollector();
  const {collect:collectGuard} = guardCollector;
  let executionEnv;
  try { executionEnv = filterEnv(env); } catch (error) { return fallback(error.code); }
  const bundleRequested=resolveTransport(transport)==='git-bundle';
  // Git history is outside the tracked leaf manifest, even when its tip is clean.
  const bundleTransport=manifestMode === 'legacy' && bundleRequested;
  const standardsNeedGit=argv[2]==='check:standards'||Object.hasOwn(executionEnv,'DIFF_COVERAGE_BASE');
  // Legacy bundles provide a real worktree. Tracked runs must keep Git-dependent tests local.
  const testNeedsGit=!standardsNeedGit && (bundleRequested || manifestMode === 'tracked')
    && detectTestNeedsGit({argv,cwd});
  if (manifestMode === 'tracked' && testNeedsGit) {
    const error=manifestRefusal('bundle-local','.');
    await logManifestVerdict({env,mode:manifestMode,error});
    return fallback(error.code,error.detail);
  }
  const needsGit=standardsNeedGit||testNeedsGit;
  let bundleDirectory;
  if (!validateRunId(runId)) return fallback('invalid-parameters');
  try {exec=await bindGit({cwd,env,exec});}catch(error){return fallback(error.code??'unbound-worktree');}
  sshOptions ??= connectionOptions();
  const start=work=>Promise.resolve().then(work);
  const initial=await Promise.allSettled([
    start(()=>exec({file:'ssh',args:['--',host,'true'],cwd,sshOptions})),
    start(()=>needsGit?exec({file:'git',args:['rev-parse','HEAD'],cwd}):undefined),
    start(()=>disableDelta?undefined:exec({file:'ssh',args:['--',host,'sudo -n -u ops /usr/local/libexec/forge-exec-run.mjs bases'],input:'{}',cwd,sshOptions})),
  ]);
  // All speculative children are drained and all rejections observed before fallback.
  if(initial[0].status==='rejected'||initial[0].value.code!==0||initial[1].status==='rejected')return fallback('forge-unreachable');
  const unwrap=result=>{if(result.status==='rejected')throw result.reason;return result.value;};
  // x40a9dk: only the client-kill `cancelSignal` cancels the run; the timeout `signal` never does.
  const cancel = { signal: cancelSignal ?? new AbortController().signal };
  const nonce = randomBytes(16).toString('hex');
  const tails = {stdout:'',stderr:''};
  const standardsFilesArg = argv.find(arg => arg.startsWith('--files='));
  const standardsFiles = standardsFilesArg
    ? standardsFilesArg.split('=').slice(1).join('=').split(/[\s,]+/).map(file => file.trim()).filter(Boolean)
    : [];
  let incompleteStandards;
  const inspectStandardsLine = line => {
    // A whole-line summary is only a candidate: explicit argv scope and the
    // local gate must independently agree. Remote backlog links only widen scope,
    // so a local would-run always contradicts a remote skip. Dynamic inputs
    // cannot be verified here, so their sections never qualify for the exemption.
    const plain = line.replace(/\x1b\[[0-9;]*m/g, '').trim();
    const prefix = `local ${SKIP_REASON}: `;
    let benign = false;
    if (plain.startsWith(prefix) && argv.includes('--local') && standardsFiles.length) {
      try {
        // bindGit above verifies cwd is the repository root.
        const gate = createSectionGate({scoped:true, touched:standardsFiles, root:cwd});
        benign = plain.slice(prefix.length).split(', ').every(id =>
          Object.hasOwn(SECTION_INPUTS, id) && !DYNAMIC_SECTIONS.has(id) && gate.shouldRun(id) === false);
      } catch { /* incomplete local evidence requires fallback */ }
    }
    // ANSI suffixes such as "2m" must not mask the word boundary before "skipped".
    const evidence = benign ? '' : plain;
    if (/\bskipp(?:ing|ed)\b|\bno-scope\b|\bENOENT\b|no changed tier lines; nothing to attribute/i.test(evidence))
      incompleteStandards ??= line;
  };
  const observeStandards = (chunk, stream = 'stdout') => {
    const text = tails[stream] + String(chunk);
    const lines = text.split('\n');
    tails[stream] = lines.pop();
    for (const line of lines) {
      if (line.length > 4096) incompleteStandards ??= `standards output line exceeds 4096 characters: ${line.slice(0, 4000)}`;
      else inspectStandardsLine(line);
    }
    // An unbounded/unknown line is incomplete evidence, never a remote green.
    if (tails[stream].length > 4096) {
      incompleteStandards ??= `standards output line exceeds 4096 characters: ${tails[stream].slice(0, 4000)}`;
      tails[stream] = '';
    }
  };
  const ssh = (command, request, inherit = false) => exec({file:'ssh',
    args:['--',host, `sudo -n -u ops /usr/local/libexec/forge-exec-run.mjs ${command}`],
    input:JSON.stringify(request), cwd, inherit, sshOptions,
    ...(command === 'run' ? {signal: cancel.signal} : {}),
    ...(command === 'run' && argv[2] === 'check:standards' ? {onOutput:observeStandards} : {}),
    ...(command === 'run' && guardOutputFile ? {onOutput:collectGuard} : {})});
  let run;
  let guardRemoteRoot;
  let staging;
  let finished = false;
  const finish = async () => {
    if (!run || finished) return null;
    finished = true;
    const done=begin('finish-receipt');
    try{return await ssh('finish', {nonce,run,...(cancel.signal.aborted?{cancel:true}:{})});}finally{done();}
  };
  try {
    let receiptCapabilities, expected, expectedManifest, delta, transferBytes=0, transferCount=0, bundlePlan;
    try {
      const manifestDone=begin('manifest-build');
      const substages=substageTimer(clock),beginSub=stage=>substages.begin(stage);
      let manifest, manifestReason='no usable warm base';
      let logicalHead;
      if(needsGit){
        const evidence=unwrap(initial[1]);
        logicalHead=protocolText(evidence.stdout,128).trim();
        if(evidence.code!==0||!/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(logicalHead))throw new Error('Missing Git evidence');
      }
      // These commands consume the local coverage report; no coverage bytes may cross the tracked boundary.
      if (manifestMode === 'tracked' && standardsNeedGit) {
        const error=manifestRefusal('coverage-local',Buffer.from('coverage/coverage-final.json'));
        await logManifestVerdict({env,mode:manifestMode,error,head:logicalHead});
        throw error;
      }
      if (Object.hasOwn(executionEnv,'DIFF_COVERAGE_BASE')) {
        try {
          const evidence=await exec({file:'git',args:['rev-parse','--verify','--end-of-options',executionEnv.DIFF_COVERAGE_BASE+'^{commit}'],cwd});
          const sha=protocolText(evidence.stdout,128).trim();
          if(evidence.code!==0||!/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(sha))throw new Error('Invalid coverage base SHA');
          executionEnv=filterEnv({...executionEnv,DIFF_COVERAGE_BASE:sha});
        } catch {throw Object.assign(new Error('Coverage base unavailable; use local fallback'),{code:'diff-coverage-base-unavailable'});}
      }
      // Discovery is read-only. Older separately installed wrappers reject this
      // subcommand; their full-ship path retains its existing admission order.
      try {
        if(disableDelta || manifestMode === 'tracked')throw new Error('Full ship selected');
        delta=await discoverDelta({cwd,exec,fs,env,host,discovery:unwrap(initial[2]),fetchBaseManifest:sha=>ssh('base-manifest',{sha}),head:logicalHead,beginSub,onWarning:reportWarning,shadow});
        // Warm-leaf assembly recreates mtimes; coverage freshness needs full ship.
        if (delta.entries.some(entry => entry.path.equals(Buffer.from('coverage/coverage-final.json')))) throw new Error('Coverage inputs require full ship');
        manifest=delta;
        if(delta.manifestMode==='full-scan'){manifestReason=manifestFailure(delta.manifestReason);delta=undefined;}
      } catch(error) {manifestReason=manifestFailure(error);delta=undefined;}

      manifest ??= await buildManifest({cwd,exec,listFiles,fs,head:logicalHead,env,beginSub,onWarning:reportWarning,manifestMode,shadow});
      log(`manifest: ${delta ? `git-delta (${delta.changedCount} changed of ${delta.baseCount})` : `full-scan (${manifestReason})`}\n`);
      manifestDone({...(!delta?{manifestReason}:{}),substages:[...substages.values].map(([stage,ms])=>({stage,ms:Math.round(ms)}))});
      // Scanners may skip nonexistent paths. Require the entire requested scope
      // in the final snapshot, including warm-base leaves, before remote admission.
      if (Object.hasOwn(executionEnv, 'VERIFY_SCAN_FILES')) {
        const shipped = new Set(manifest.entries.map(entry => entry.path.toString('hex')));
        const missing = JSON.parse(executionEnv.VERIFY_SCAN_FILES).find(path => !shipped.has(Buffer.from(path).toString('hex')));
        if (missing !== undefined) return fallback('unshipped-scan-file', missing);
      }
      const selected = (delta ? delta.deltaPaths : manifest.entries.map(entry => entry.path));
      const selectedKeys=new Set(selected.map(path=>path.toString('hex')));
      const stageDone=begin('mac-stage-and-rehash');
      let workStage;
      try {
        staging = await fs.mkdtemp(join(tmpdir(), 'forge-exec-stage-'));
        workStage = manifest.siblings ? join(staging,'work') : staging;
        const stageDirectory = stageDirectoryIn(fs,staging,0o700,0o755);
        await stageDirectory(staging);
        const snapshots = [{source:cwd,destination:workStage,entries:manifest.entries.filter(entry=>selectedKeys.has(entry.path.toString('hex')))}];
        if (manifest.siblings) snapshots.push({source:resolve(cwd,'../frontierui'),destination:join(staging,'frontierui'),entries:manifest.siblings.frontierui.entries});
        for (const snapshot of snapshots) await stageSnapshot({fs,stageDirectory,...snapshot,onStaged:async(entry,destination,stagedContent,sourceStamp)=>{
          transferBytes+=stagedContent.length;transferCount++;
          if (snapshot.source === cwd && entry.path.equals(Buffer.from('coverage/coverage-final.json'))) {
            const portable=portableCoverage(stagedContent,cwd);
            await fs.writeFile(destination,portable);
            // Reuse the pinned source stamp: a second timestamp round trip can
            // truncate another microsecond and make fresh coverage look stale.
            await fs.utimes(destination,timestampSeconds(sourceStamp,'atime'),timestampSeconds(sourceStamp,'mtime'));
            transferBytes+=portable.length-stagedContent.length;
            entry.sha256=createHash('sha256').update(portable).digest('hex');
          }
        }});
        if (manifest.siblings && !sameSiblingEvidence(await checkSibling(resolve(cwd,'../frontierui'),exec,fs),manifest.siblings.frontierui))
          throw new Error('Sibling HEAD changed');
      } catch(error) {
        if(error.code==='coverage-report-not-portable')throw error;
        if(delta)throw error;
        return {mode:'not-started', terminated:true, reason:'snapshot-staging-failed'};
      }
      // Anchor comment-like and option-like names for both rsync implementations.
      const inventory = Buffer.concat(selected.flatMap(path => [Buffer.from('./'),path,Buffer.from([0])]));
      if(needsGit){
        const current=await exec({file:'git',args:['rev-parse','HEAD'],cwd});
        if(current.code!==0||protocolText(current.stdout,128).trim()!==logicalHead)throw new Error('Git HEAD changed during snapshot; use local fallback');
      }
      const wire = {...manifestWire(manifest),...(needsGit?{git:{head:logicalHead,...(executionEnv.DIFF_COVERAGE_BASE?{diffCoverageBase:executionEnv.DIFF_COVERAGE_BASE}:{})}}:{})};
      const wireDigest=digestManifest(wire);
      // Preserve local lockfile-precedence admission even when an injected
      // inventory omits shrinkwrap; only the staged digest is transmitted.
      await digestLock(cwd);
      const lock = delta ? await digestLock(cwd) : await digestLock(workStage);
      // Reject incomplete or linked input before transmitting any file bytes.
      const inputDigest = delta ? await digestDeltaInput(delta,workStage,cwd,exec) : await digestInput(workStage, selected);
      stageDone();
      const prepareDone=begin('forge-prepare');
      const prepared = await ssh('prepare',{nonce,label:runId,capabilities:{taskPressure:1,throttle:1},...(slotUnits > 1 ? {slotUnits} : {}),...(bundleTransport?{gitBundle:true}:{}),...(delta ? {baseSha:delta.baseSha,baseManifestDigest:delta.baseManifestDigest}:{}),...(manifest.siblings ? {siblings:true} : {})});
      prepareDone();
      if(prepared.code !== 0) {
        // Prepare precedes every byte transfer and cannot have started work.
        try {if(protocolText(prepared.stdout,4096).trim()===JSON.stringify({reason:'forge-busy'}))return {mode:'not-started',terminated:true,reason:'forge-busy'};}catch { /* malformed prepare stays a safe pre-transfer failure */ }
        throw commandFailure('prepare','Prepare failed', prepared);
      }
      const preparation = JSON.parse(protocolText(prepared.stdout,4096));
      receiptCapabilities = preparation.receiptCapabilities;
      run = preparation.run;
      if(typeof run !== 'string' || !/^r-[a-f0-9]{32}$/.test(run)) {run=undefined; throw new Error('Invalid server run');}
      // Tell the admission wrapper which Forge run this client now owns, so a stale slot marker can be judged per run.
      try {onRun?.(run, {nonce, slot:typeof preparation.slot === 'string' ? preparation.slot : undefined});} catch { /* advisory only */ }
      const slot=preparation.slot??'forge-exec';
      if(slot!=='forge-exec'&&(!/^forge-exec-[1-9]\d*$/.test(slot)||!Array.isArray(preparation.capabilities?.workers)||!preparation.capabilities.workers.includes(slot)))throw new Error('Invalid server slot');
      const runRoot=slot==='forge-exec'?root:root+'/'+slot.replace('forge-exec-','slot-');
      guardRemoteRoot=`${runRoot}/${run}/work`;
      if(bundleTransport)try{onCapabilities?.(preparation.capabilities);}catch{ /* advisory routing cache only */ }
      if(needsGit&&preparation.capabilities?.gitWorktree!==2)return {mode:'not-started',terminated:true,reason:'forge-runner-too-old'};
      // An old runner is never fed a bundle: check:standards keeps the GitHub-fetch path, a git-spawning test stays local.
      let useBundle=bundleTransport&&needsGit&&runnerSupportsBundle(preparation.capabilities);
      // R559: bundle mode needs a recently fetched public main on the mirror and a credential-clean range. Either
      // failure falls back: check:standards keeps the rsync/GitHub-fetch path, a git-spawning test stays local.
      let bundleRefusal,bundleDetail;
      if(useBundle&&mainFreshness(preparation.capabilities,bundleMainMaxAgeMs)!=='fresh')bundleRefusal='bundle-main-stale';
      if(useBundle&&!bundleRefusal){
        const planDone=begin('git-bundle-plan');
        bundleDirectory=await makeBundleDirectory();
        // planBundle reports its own code only; keep which git call failed and how, for the refusal's detail.
        let gitFailure;
        const bundleExec=async call=>{
          if(call.args.includes('-d'))return exec(call); // removing the temporary ref is never the step that failed
          const name=`git ${call.args.find(arg=>!arg.startsWith('-'))}`;
          try{
            const result=await exec(call);
            // A missing runner base makes `cat-file -e` and `fetch` fail as a normal step.
            if(result.code!==0&&!call.args.includes('-e')&&!call.args.includes('fetch'))
              gitFailure={step:name,exitCode:result.code,stderr:result.stderr};
            else if(result.code===0)gitFailure=undefined;
            return result;
          }catch(error){gitFailure={step:name,message:error?.message};throw error;}
        };
        try{
          bundlePlan=await planBundle({cwd,head:logicalHead,runnerBase:preparation.capabilities.gitBundleBase,exec:bundleExec,directory:bundleDirectory});
          for(const warning of bundlePlan.warnings.slice(0,20))warnCredential(reportWarning,warning.path,warning.finding);
        }
        catch(error){
          bundleRefusal=['bundle-credential-hit','bundle-credential-scan-too-large'].includes(error.code)?error.code:'git-bundle-failed';
          bundleDetail=bundleRefusal==='bundle-credential-hit'?safeFallbackDetail(bundleRefusal,error.detail)
            :bundleRefusal==='git-bundle-failed'?safeErrorDetail(gitFailure?{...gitFailure,code:error.code}:error):undefined;
          // Never planBundle's own detail: it can carry raw stderr. A credential hit prints the file only.
          const printed=bundleRefusal==='bundle-credential-hit'?bundleDetail.split(': ',1)[0]:bundleDetail;
          log(`bundle: refused (${bundleRefusal}${printed?': '+printed:''}); falling back\n`);
        }
        planDone({shipMode:bundlePlan?.mode??'refused'});
      }
      if(bundleRefusal){useBundle=false;bundlePlan=undefined;}
      if(testNeedsGit&&!useBundle)return {mode:'not-started',terminated:true,reason:bundleRefusal??'forge-runner-too-old',...(bundleDetail?{detail:bundleDetail}:{})};
      // forge-exec-run.mjs is separately installed by forge-setup.sh. Redeploy
      // that fixed wrapper before siblings can run; old runners stay local.
      if (manifest.siblings && preparation.capabilities?.siblings !== 1)
        return {mode:'not-started',terminated:true,reason:'forge-runner-too-old'};
      if (!(argv[0] === 'npm' && argv[2] === 'test:unit') && preparation.capabilities?.commandClasses !== 1)
        return {mode:'not-started',terminated:true,reason:'forge-runner-too-old'};
      if(delta && (preparation.capabilities?.delta!==1 || !preparation.capabilities.bases?.some(base=>base.sha===delta.baseSha && base.manifestDigest===delta.baseManifestDigest)))throw new Error('Base changed during prepare');
      const rsyncDone=begin('rsync');
      // Transfer only staged leaves, retaining non-recursive rsync safeguards.
      // prepare creates a fresh work tree; deletion is unnecessary and requires
      // directory transfer on older rsync implementations. Normalize directory
      // attributes (including './') so the private 0700 staging root cannot
      // close the pre-created Forge work directory to the ops runner. Staging
      // already normalizes every mode; additive directory access avoids Apple
      // openrsync's '=' parser corrupting file permission masks.
      // Presynced bytes are only an rsync basis: the receiver reuses a cached
      // leaf only when its checksum matches, and Forge still verifies the
      // assembled tree against the sha256 manifest before anything runs.
      const presynced=delta?await matchPresync({exec,fs,host,delta,entries:manifest.entries.filter(entry=>selectedKeys.has(entry.path.toString('hex')))}):undefined;
      const copied = await exec({file:'rsync',args:['-a','--chmod=Da+rx','--no-recursive','--no-dirs','--no-links','--safe-links','--exclude=.exit-code',
        ...(presynced?.count?['--checksum',`--copy-dest=${root}/presync/${presynced.key}/`]:[]),
        '--from0','--files-from=-',`--rsync-path=sudo -u ${slot} rsync`,'-e',`ssh ${sshOptions.map(quote).join(' ')}`,
        './',`${host}:${runRoot}/${run}/work/`],cwd:workStage,input:inventory});
      if(copied.code !== 0) throw commandFailure('copy','Copy failed', copied);
      if(bundlePlan){
        const bundleDone=begin('git-bundle');
        if(bundlePlan.mode!=='none'){
          const sent=await exec({file:'rsync',args:['-a','--chmod=Fa+r','--no-links','--safe-links',`--rsync-path=sudo -u ${slot} rsync`,'-e',`ssh ${sshOptions.map(quote).join(' ')}`,
            bundlePlan.file,`${host}:${runRoot}/${run}/bundle/git.bundle`],cwd:bundleDirectory});
          if(sent.code!==0)throw Object.assign(new Error('Bundle copy failed'),{code:'git-bundle-failed',detail:'bundle-copy-failed'});
        }
        // The tip must still be the one that was bundled.
        const after=await exec({file:'git',args:['rev-parse','HEAD'],cwd});
        if(after.code!==0||protocolText(after.stdout,128).trim()!==logicalHead)throw new Error('Git HEAD changed during snapshot; use local fallback');
        bundleDone({shipMode:bundlePlan.mode,bytesSent:bundlePlan.bytes??0});
      }
      if (manifest.siblings) {
        const inventory = Buffer.concat(manifest.siblings.frontierui.entries.flatMap(entry => [Buffer.from('./'),entry.path,Buffer.from([0])]));
        const siblingsCopied = await exec({file:'rsync',args:['-a','--chmod=Da+rx','--no-recursive','--no-dirs','--no-links','--safe-links','--exclude=.exit-code',
          '--from0','--files-from=-',`--rsync-path=sudo -u ${slot} rsync`,'-e',`ssh ${sshOptions.map(quote).join(' ')}`,
          './',`${host}:${runRoot}/${run}/frontierui/`],cwd:join(staging,'frontierui'),input:inventory});
        if (siblingsCopied.code !== 0) throw commandFailure('sibling-copy','Sibling copy failed', siblingsCopied);
      }
      rsyncDone({shipMode:delta?'delta':'full',fileCount:transferCount,bytesSent:transferBytes,deltaFileCount:delta?selected.length:0,deltaBytes:delta?delta.deltaBytes:0,...(delta?{presyncClaimed:{count:presynced?.count??0,bytes:presynced?.bytes??0}}:{})});
      expected = {v:1,nonce,run,inputDigest,argvDigest:digestArgv(argv),lock,manifestDigest:wireDigest,...(manifest.siblings ? {siblingShas:siblingShas(wire)} : {})};
      expectedManifest = wire;
    } catch (error) {
      if(delta) {
        await finish();
        if(staging){await fs.rm(staging,{recursive:true,force:true});staging=undefined;}
        return executeRemote({argv:withGuardReport(argv,guardOutputFile),cwd,env,runId,host,root,exec,listFiles,fs,clock,timings,begin,disableDelta:true,sshOptions,cancelSignal,onRun,slotUnits,transport,manifestMode,shadow,onCapabilities,onWarning:reportWarning,bundleMainMaxAgeMs,log});
      }
      if (error.code === 'sibling-inventory-failed') return {mode:'not-started',terminated:true,reason:error.code,detail:safeFallbackDetail(error.code,error.siblingPath,error.siblingCause)};
      if (error.code === 'unsupported-sibling-dependency') return fallback(error.code);
      if (error.code === 'git-bundle-failed') return fallback(error.code,error.detail);
      if (['coverage-report-not-portable','diff-coverage-base-unavailable'].includes(error.code)) return fallback(error.code);
      if (error.code === 'excluded-source-file') return {mode:'not-started', terminated:true, reason:error.code, detail:safeFallbackDetail(error.code,error.detail)};
      if (['untracked','dirty','oversize','total-oversize','binary-type','mode','coverage-local','gitlink-unsupported','ignored-test-file','unshipped-test-file','unshipped-symlink','head-symlink-changed','manifest-worktree-mismatch','manifest-walk-limit','unbound-worktree'].includes(error.code)) return fallback(error.code,error.detail);
      return fallback('copy-failed',safeErrorDetail(error));
    }
    try {
      const runAt=clock(),runDone=begin('forge-run');
      let result;
      try {
        if (!cancel.signal.aborted) result = await ssh('run',{...expected,manifest:expectedManifest,argv,env:executionEnv,...(delta ? {baseSha:delta.baseSha,baseManifestDigest:delta.baseManifestDigest,deletions:nulPaths(delta.deletions).toString('base64')}: {}),...(bundlePlan?{bundle:{...bundleEvidence(bundlePlan),maxMainAgeMs:bundleMainMaxAgeMs}}:{})},true);
      } catch { /* Only a protected finish response can resolve lost run output. */ }
      finally {runDone();}
      const receipt = await finish();
      if(!receipt || receipt.code!==0) return {mode:'unconfirmed',reason:'ambiguous-result'};
      const text = protocolText(receipt.stdout,4096);
      const reply = JSON.parse(text);
      // Only the fixed wrapper's protected prepared state can certify no execution.
      if (reply && (Object.keys(reply).sort().join(',') === 'nonce,phase,reason,run,siblings,started,v' || (delta && reply.delta===true && Object.keys(reply).sort().join(',') === 'delta,nonce,phase,reason,run,siblings,started,v'))
        && reply.v === 1 && reply.nonce === nonce && reply.run === run
        && reply.phase === 'rejected' && ['snapshot-rejected','forge-busy','git-head-unavailable','diff-coverage-base-unavailable'].includes(reply.reason)
        && (!['git-head-unavailable','diff-coverage-base-unavailable'].includes(reply.reason)||needsGit)
        && (reply.reason === 'forge-busy' || (needsGit && ['git-head-unavailable','diff-coverage-base-unavailable'].includes(reply.reason) && reply.siblings===!!expectedManifest.siblings) || reply.siblings === true || (delta && reply.delta===true && reply.siblings===!!expectedManifest.siblings)) && reply.started === false)
      {
        if(reply.reason === 'forge-busy')return {mode:'not-started',terminated:true,reason:'forge-busy'};
        if(needsGit&&reply.reason==='git-head-unavailable')return {mode:'not-started',terminated:true,reason:'git-head-unavailable'};
        if(needsGit&&reply.reason==='diff-coverage-base-unavailable')return {mode:'not-started',terminated:true,reason:reply.reason};
        if(delta && reply.delta===true) {
          // finish consumed protected prepared state and proved started=false.
          // A fresh full prepare is safe once; disableDelta bounds the retry.
          if(staging){await fs.rm(staging,{recursive:true,force:true});staging=undefined;}
          const retried=await executeRemote({argv:withGuardReport(argv,guardOutputFile),cwd,env,runId,host,root,exec,listFiles,fs,clock,timings,begin,disableDelta:true,sshOptions,cancelSignal,onRun,slotUnits,transport,manifestMode,shadow,onCapabilities,onWarning:reportWarning,bundleMainMaxAgeMs,log});
          for(const timing of timings)if(timing.stage==='rsync')timing.shipMode='delta-then-full';
          return retried;
        }
        return {mode:'not-started',terminated:true,reason:'forge-rejected:'+reply.reason};
      }
      // x40a9dk: a cancelled client is terminated only when the protected finish succeeded (it reaps the worker
      // UID and removes the run), answering either a matching receipt or the null of a run killed before one.
      if(cancel.signal.aborted && !(result && verifyReceipt(text,expected,result.code,receiptCapabilities))) {
        return (reply && reply.cancelAck === true && reply.v === 1 && reply.nonce === nonce && reply.run === run) || (reply && verifyReceipt(text,expected,reply.code,receiptCapabilities)) ? {mode:'cancelled',terminated:true,reason:'client-signal'} : {mode:'unconfirmed',reason:'ambiguous-result'};
      }
      if(!result || !verifyReceipt(text,expected,result.code,receiptCapabilities)) return {mode:'unconfirmed',reason:'ambiguous-result'};
      if (argv[2] === 'check:standards') {
        for (const stream of ['stdout', 'stderr']) {
          inspectStandardsLine(tails[stream]);
          tails[stream] = '';
        }
        observeStandards(result.stdout ?? '', 'stdout');
        observeStandards(result.stderr ?? '', 'stderr');
        for (const stream of ['stdout', 'stderr']) inspectStandardsLine(tails[stream]);
        // Only a matching protected receipt proves it is safe to rerun locally.
        if (incompleteStandards !== undefined) return {mode:'cancelled',terminated:true,code:1,reason:'incomplete-standards-inputs',detail:incompleteStandards};
      }
      // A verified receipt proves it ran remotely. Without a usable report on a green run, rerun locally;
      // a red run keeps its verdict (verify-lane treats a missing report as unavailable, never green).
      const guardUnavailable = await finalizeGuardReport({outputFile:guardOutputFile,chunks:guardCollector.chunks,bytes:guardCollector.bytes,code:result.code,
        files:argv.slice(3).filter(arg => !arg.startsWith('-')),cwd,remoteRoot:guardRemoteRoot,fs});
      if (guardUnavailable) return guardUnavailable;
      if(reply.timings) {
        timings.splice(timings.findLastIndex(t=>t.stage==='forge-run'),1);
        const index=timings.findLastIndex(t=>t.stage==='finish-receipt');
        timings.splice(index,0,{stage:'forge-install',startedAtET:easternTimestamp(runAt),ms:reply.timings.installMs},{stage:'forge-run',startedAtET:easternTimestamp(runAt+reply.timings.installMs),ms:reply.timings.runMs});
      }
      return {mode:'remote',code:result.code,run,...(reply.resources ? {resources:reply.resources,slotUnits} : {}),...(reply.timings ? {runMs:reply.timings.runMs} : {})};
    } catch {return {mode:'unconfirmed',reason:'ambiguous-result'};}
  } finally {
    try {await finish();} catch { /* Pruning is the cleanup backstop; never retry execution. */ }
    finally {await removeBundleDirectory(bundleDirectory).catch(()=>{});if (staging) await fs.rm(staging, {recursive:true, force:true});}
  }
}

export function verifyReceipt(text, expected, code, receiptCapabilities) {
  try {
    const receipt=JSON.parse(text);
    const resourceKeys=['cpuUsec','memoryPeakBytes','oomKills'];
    const throttleKeys=receiptCapabilities?.throttle===1 ? ['nrThrottled','throttledUsec'] : [];
    const taskFields=['processCount','tasksMax','tasksNear','tasksNote'];
    const presentTasks=taskFields.filter(key=>Object.hasOwn(receipt,key));
    // This diagnostic is optional for old runners, but a partial or inconsistent note is not evidence.
    const validTasks=presentTasks.length===0 || (presentTasks.length===taskFields.length
      && Number.isSafeInteger(receipt.processCount) && receipt.processCount>=0
      && Number.isSafeInteger(receipt.tasksMax) && receipt.tasksMax>0
      && receipt.tasksNear===true && BigInt(receipt.processCount)*5n>BigInt(receipt.tasksMax)*4n
      && typeof receipt.tasksNote==='string' && receipt.tasksNote.trim().length>0 && receipt.tasksNote.length<=256
      && !/[\x00-\x1f\x7f-\x9f]/.test(receipt.tasksNote));
    return receipt && validTasks && typeof expected?.manifestDigest === 'string' && /^[a-f0-9]{64}$/.test(expected.manifestDigest)
      && Object.keys(receipt).filter(key=>key!=='timings'&&key!=='resources'&&!taskFields.includes(key)).sort().join(',') === (expected.siblingShas ? 'argvDigest,code,inputDigest,lock,manifestDigest,nonce,phase,run,siblingShas,v' : 'argvDigest,code,inputDigest,lock,manifestDigest,nonce,phase,run,v')
      && (!Object.hasOwn(receipt,'resources') && !throttleKeys.length || (receipt.resources && !Array.isArray(receipt.resources)
        && [throttleKeys.length ? resourceKeys.concat(throttleKeys,'slotCpus').sort().join(',') : resourceKeys.concat('slotCpus').sort().join(',')].includes(Object.keys(receipt.resources).sort().join(','))
        && resourceKeys.concat(throttleKeys.filter(key=>Object.hasOwn(receipt.resources,key))).every(key=>receipt.resources[key]===null || Number.isSafeInteger(receipt.resources[key])&&receipt.resources[key]>=0)
        && Number.isSafeInteger(receipt.resources.slotCpus)&&receipt.resources.slotCpus>=1))
      && (!Object.hasOwn(receipt,'timings') || (!!receipt.timings && Object.keys(receipt.timings).sort().join(',')==='installMs,runMs' && [receipt.timings.installMs,receipt.timings.runMs].every(ms=>Number.isSafeInteger(ms)&&ms>=0)))
      && Object.entries(expected).every(([key,value])=>key === 'siblingShas' ? sameSiblingShas(receipt[key],value) : receipt[key]===value)
      && receipt.phase==='test' && Number.isInteger(code) && code>=0 && code<255 && receipt.code===code;
  } catch {return false;}
}

/** Explicit remote CLI request; the shared decision contract owns safe local admission. */
export async function main(options = {}) {
  const remoteArgv = normalizeRemoteArgv(options.argv);
  if (!isAllowedCommand(normalizeRemoteArgv(splitGuardReport(options.argv).argv))) throw new Error('command-not-allowed: use npm run <allowed-task> -- <task-args>');
  // Import at invocation time: heavy-admission's default executor imports us.
  const { runWithRemoteDecision, loadAdmissionPolicy, adaptLegacyRemoteResult } = await import('./heavy-admission.mjs');
  const loaded = loadAdmissionPolicy({env:options.env,checkoutRoot:options.cwd,home:options.home});
  const policy = {...loaded,settings:{...loaded.settings,remote:{...loaded.settings.remote}},sources:{...loaded.sources}};
  if (!loaded.manifestFailClosed && !loaded.remoteEnabledFailClosed) {
    Object.assign(policy.settings.remote,{enabled:true,mode:'always'});
    policy.sources['remote.enabled'] = 'explicit remote CLI request';
    policy.sources['remote.mode'] = 'explicit remote CLI request';
  }
  let capturedTimings;
  const remoteExecutor=options.remoteExec ?? (async decisionOptions=>adaptLegacyRemoteResult(await runRemote({...options,...decisionOptions})));
  const result = await runWithRemoteDecision({
    argv:options.argv, cwd:options.cwd, env:options.env, policy,
    timeoutMs:options.timeoutMs, log:options.log, targetExec:options.targetExec,
    host:options.host, readTelemetry:options.readTelemetry, lockRoot:options.lockRoot, clock:options.clock,
    remoteExec:async decisionOptions=>{const value=await remoteExecutor({...decisionOptions,argv:remoteArgv});capturedTimings=value?.timings;return value;},
  });
  if(capturedTimings?.length)(options.stderr??(text=>process.stderr.write(text)))(['forge stages (Eastern) | ms | transfer',...capturedTimings.map(t=>`${t.stage} ${t.startedAtET} | ${t.ms}${t.shipMode ? ` | ${t.shipMode} ${t.fileCount} files ${t.bytesSent} bytes${t.presyncClaimed?` presynced ${t.presyncClaimed.count} files ${t.presyncClaimed.bytes} bytes`:''}`:''}${t.substages?.length ? `\n${t.substages.map(s=>`  ${s.stage} | ${s.ms}`).join('\n')}`:''}`)].join('\n')+'\n');
  if (result.handled) return result.exitCode;
  const local = options.local ?? (async (argv) => (await defaultExec({ file: process.execPath,
    args: ['scripts/readiness/heavy-admission.mjs', 'run', '--wait-ms=600000', '--', ...argv], cwd: options.cwd, inherit: true })).code);
  return local(options.argv);
}

/** Without --host, heavy-admission owns host selection unchanged:
 * the built-in list (including an identically configured list) checks mesa-01
 * at /srv/forge-exec; an explicit host replaces that alias only on this list.
 * Any other configured list is walked in order, ignoring an explicit host and
 * skipping open/unreadable breakers, failed SSH probes and failed health admits.
 * If no target is healthy, execution falls back to local admission.
 */
export function parseArgs(args) {
  const separator = args.indexOf('--');
  if (separator < 0 || separator === args.length - 1) throw new Error('Usage: remote-exec.mjs [--host=<alias>] [--run-id=<id>] -- <command...>');
  const options = { runId: newRunId(), argv: args.slice(separator + 1) };
  for (const arg of args.slice(0, separator)) {
    if (arg.startsWith('--host=')) options.host = arg.slice(7);
    else if (arg.startsWith('--run-id=')) options.runId = arg.slice(9);
    else throw new Error('Unknown remote-exec option');
  }
  if (!validateRunId(options.runId) || (options.host !== undefined && !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(options.host))) throw new Error('Invalid host or run id');
  return options;
}

export function parsePresyncArgs(args) {
  const options = {host:'forge', root:'/srv/forge-exec'}, seen = new Set();
  for (const arg of args) {
    const key = arg.startsWith('--host=') ? 'host' : arg.startsWith('--root=') ? 'root' : null;
    if (!key) throw new Error('Unknown presync option');
    if (seen.has(key)) throw new Error('Duplicate presync option');
    seen.add(key);
    options[key] = arg.slice(arg.indexOf('=') + 1);
  }
  return options;
}

const cliPath = (() => { try { return realpathSync(process.argv[1]); } catch { return ''; } })();
if (process.argv[1] && cliPath === realpathSync(fileURLToPath(import.meta.url))) {
  (async () => {
  try {
    if(process.argv[2]==='presync'){
      const {host,root}=parsePresyncArgs(process.argv.slice(3));
      const result=await presync({host,root});
      process.stderr.write(`presync: ${JSON.stringify(result)}\n`);
      process.exitCode=result.status==='failed'?1:0;
    } else process.exitCode = await main(parseArgs(process.argv.slice(2)));
  }
  catch (error) { process.stderr.write(`remote-exec: ${error.message}\n`); process.exitCode = 1; }
  })();
}
