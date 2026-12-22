// @vitest-environment node
import {afterEach, describe, expect, it, vi} from 'vitest';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, readFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {easternTimestamp} from '../forge-exec-run.mjs';
import proofSource from '../standards-result-proof.mjs?raw';
import remoteSource from '../remote-exec.mjs?raw';
import {runRemote} from '../remote-exec.mjs';
import {resolveAdmissionPolicy, runWithRemoteDecision} from '../heavy-admission.mjs';
import {scanDiffBranchCoverage} from '../../lib/diff-branch-coverage.mjs';
import {TRUST_CHAIN_TIER_FILES} from '../../lib/trust-chain-tier.mjs';

// Real, isolated Git repositories need a bounded budget beyond Vitest's 5s default.
vi.setConfig({testTimeout:30000});

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const roots = [];
afterEach(() => { vi.unstubAllEnvs(); for (const root of roots.splice(0)) rmSync(root,{recursive:true,force:true}); });
const absentLine = (repos = ['fui:', 'plateau:']) => `warn reference-resolution gates: ${repos.join(' / ')} checkout(s) absent — targets in those repos were SKIPPED, not verified (detect-or-skip; a gate that cannot see a target must never report it present).`;
const tier = TRUST_CHAIN_TIER_FILES[0];
const planGaps = detail => `has Test-plan gaps — ${detail}. Classify each case as capability (fails on the base) or preservation (passes on both, naming its mutation proof), and give every design condition a case.`;
const claim = text => `negative claim "${text}" has no Test-plan case — name a Test-plan case that exercises the claim's identifiers`;
const unclassified = text => `case "${text}" is neither a capability (Red today) nor a preservation (GREEN today) case`;
const admissionSeams = {clock:()=>1800000000000,hostOverloaded:()=>false,readCapability:()=>true,appendEvent:async()=>true,
  readTelemetry:async()=>({sampledAtET:easternTimestamp(1800000000000),cores:8,loadPerCore:0.1,memFreePct:90,activeRuns:0,recent:[]})};
const proof = () => import('../standards-result-proof.mjs');
function fixture({runner = runRemote, code = 0, badReceipt = false, rejection, startSibling = false, race, changed = false, failProof = false, base = false} = {}) {
  const root = mkdtempSync(join(process.env.TMPDIR, 'standards-proof-')); roots.push(root);
  const cwd = join(root,'lane'); mkdirSync(cwd);
  const env = {PATH:process.env.PATH, HOME:join(root,'home'), GIT_CONFIG_NOSYSTEM:'1', GIT_CONFIG_GLOBAL:join(root,'no-config')};
  const git = args => {
    const result = spawnSync('git',args,{cwd,env,encoding:'buffer',timeout:10000,maxBuffer:8*1024*1024});
    return {code:result.status,stdout:result.stdout,stderr:result.stderr};
  };
  const checked = (...args) => {const result = git(args); expect(result.code,String(result.stderr)).toBe(0); return String(result.stdout).trim();};
  const write = (path, text) => {mkdirSync(dirname(join(cwd,path)),{recursive:true});writeFileSync(join(cwd,path),text);};
  checked('init','-b','main'); checked('config','user.name','Fixture'); checked('config','user.email','fixture@example.invalid');
  write('package-lock.json','{}'); write(tier,'export const value = 1;\n');
  write('backlog/1-skipped-card.md','A quoted skipped: missing input is card text.');
  checked('add','.'); checked('commit','-m','base');
  const head = checked('rev-parse','HEAD'); checked('update-ref','refs/remotes/origin/main',head);
  // The real producer has no exec seam; isolate its synchronous git calls too.
  for (const key of ['GIT_CONFIG_NOSYSTEM','GIT_CONFIG_GLOBAL','HOME']) vi.stubEnv(key,env[key]);
  const line = scanDiffBranchCoverage(cwd,{base:base ? head : 'HEAD'}).message;
  if (changed) write(tier,'export const value = 2;\n');
  if (startSibling) mkdirSync(join(root,startSibling === true ? 'plateau-app' : startSibling));
  let state, dispatched = 0;
  let lines = [line], streams = ['stdout'];
  const log = vi.fn();
  const exec = vi.fn(async call => {
    if (call.file === 'git') {
      if (failProof && call.args.includes('ls-tree')) return {code:1,stdout:Buffer.alloc(0)};
      // Preserve the client's bound git argv/env while isolating machine configuration.
      const result = spawnSync('git',call.args,{cwd:call.cwd,env:{...call.env,...env},encoding:'buffer',timeout:10000,maxBuffer:8*1024*1024});
      return {code:result.status,stdout:result.stdout,stderr:result.stderr};
    }
    if (call.file === 'rsync') return {code:0,stdout:''};
    if (call.file !== 'ssh') throw new Error('Unexpected executable');
    const op = call.args.at(-1).split(' ').at(-1);
    if (op === 'true') return {code:0,stdout:''};
    if (op === 'bases') return {code:254,stdout:''};
    if (op === 'prepare') {
      state = JSON.parse(call.input); state.run = 'r-' + state.nonce;
      return {code:0,stdout:JSON.stringify({run:state.run,capabilities:{siblings:1,commandClasses:1,gitWorktree:2}})};
    }
    if (op === 'run') {
      dispatched++; state = {...state,...JSON.parse(call.input)};
      if (race === 'disappear') rmSync(join(root,'plateau-app'),{recursive:true});
      if (race === 'appear') mkdirSync(join(root,'plateau-app'));
      for (const stream of streams) for (const text of lines) call.onOutput?.(text + '\n',stream);
      return {code,stdout:'',stderr:''};
    }
    if (op === 'finish') {
      const reply = rejection ? {v:1,nonce:state.nonce,run:state.run,phase:'rejected',reason:rejection,siblings:false,started:false}
        : {v:1,nonce:state.nonce,run:state.run,inputDigest:state.inputDigest,argvDigest:state.argvDigest,lock:state.lock,manifestDigest:badReceipt ? 'bad' : state.manifestDigest,phase:'test',code};
      return {code:0,stdout:JSON.stringify(reply)};
    }
    throw new Error('Unexpected transport operation');
  });
  const options = {cwd,exec,argv:['npm','run','check:standards'],env:base ? {DIFF_COVERAGE_BASE:head} : {},runId:'abcdef-1',clock:()=>1800000000000,log,sshOptions:[],onWarning:vi.fn()};
  return {root,cwd,line,head,options,log,exec,dispatches:()=>dispatched,setLines:(value, sources = ['stdout'])=>{lines=value;streams=sources;},run:()=>runner(options)};
}
const refused = detail => ({mode:'cancelled',terminated:true,code:1,reason:'incomplete-standards-inputs',detail});

describe('snapshot-bound Mesa standards results', () => {
  it('keeps a Mesa standards run whose snapshot has no changed tier file', async () => {
    const f = fixture();
    let observed;
    const result = await runWithRemoteDecision({...admissionSeams,targetExec:async()=>({code:0}),argv:f.options.argv,cwd:f.cwd,env:{},lockRoot:join(f.root,'heavy'),
      policy:resolveAdmissionPolicy({platform:{remote:{enabled:true,mode:'always'}}}),loadPerCore:()=>0,log:f.log,
      remoteExec:async()=>{observed = await f.run(); return observed;}});
    expect(observed).toMatchObject({mode:'remote',code:0});
    expect(result).toMatchObject({handled:true,exitCode:0});
    expect(f.dispatches()).toBe(1);
    expect(existsSync(join(f.root,'heavy','remote-fallbacks.jsonl'))).toBe(false);
    expect(f.log).toHaveBeenCalledWith(expect.stringContaining('standards: 1 line(s) proven from the sent snapshot'));
  });
  it.each(['stdout','stderr','both'])('keeps a full mix of producer lines on %s', async stream => {
    const f = fixture(); f.setLines([f.line,'warn Backlog item "1-skipped-card" has a warning.',
      'warn Backlog item "1-skipped-card" ' + planGaps(claim('skipped: missing input')),absentLine()],stream === 'both' ? ['stdout','stderr'] : [stream]);
    expect(await f.run()).toMatchObject({mode:'remote',code:0});
    expect(f.log).toHaveBeenCalledWith(expect.stringContaining('standards: 4 line(s) proven'));
  });
  it.each(['diff-coverage-base-unavailable','git-head-unavailable'])('keeps the local fallback for %s', async rejection => {
    const f = fixture({rejection});
    expect(await runWithRemoteDecision({...admissionSeams,targetExec:async()=>({code:0}),argv:f.options.argv,cwd:f.cwd,env:{},lockRoot:join(f.root,'heavy'),
      policy:resolveAdmissionPolicy({platform:{remote:{enabled:true,mode:'always'}}}),loadPerCore:()=>0,log:f.log,
      remoteExec:async()=>{const result=await f.run();expect(result).toMatchObject({mode:'not-started',reason:rejection});return result;}})).toEqual({handled:false});
    expect(JSON.parse(readFileSync(join(f.root,'heavy','remote-fallbacks.jsonl'),'utf8').trim())).toMatchObject({reason:rejection});
  });
  it('refuses a changed tier file in the sent tree', async () => {const f=fixture({changed:true});expect(await f.run()).toMatchObject(refused(f.line));});
  it('names the first unproven line after a proven line', async () => {const f=fixture();f.setLines([f.line,'ENOENT: missing input']);expect(await f.run()).toMatchObject(refused('ENOENT: missing input'));});
  it('keeps a red Mesa result with proven lines as code 1', async () => {const f=fixture({code:1});expect(await f.run()).toMatchObject({mode:'remote',code:1});});
  it.each([false,true])('checks the receipt before proving lines (unproven=%s)', async unproven => {
    const f=fixture({badReceipt:true});if(unproven)f.setLines(['ENOENT: missing input']);
    expect(await f.run()).toMatchObject({mode:'unconfirmed',reason:'ambiguous-result'});
    expect(f.exec.mock.calls.some(([call])=>call.args.includes('cat-file'))).toBe(false);
  });
  it('turns a proof read failure into incomplete inputs, never unconfirmed', async () => {const f=fixture({failProof:true});expect(await f.run()).toMatchObject(refused(f.line));});
  it('refuses a sibling that disappears during the run', async () => {const f=fixture({startSibling:true,race:'disappear'});f.setLines([absentLine()]);expect(await f.run()).toMatchObject(refused(absentLine()));});
  it('refuses a lane that has only frontierui, because Mesa gets only part of it', async () => {
    const f=fixture({startSibling:'frontierui'});f.setLines([absentLine(['plateau:'])]);
    expect(await f.run()).toMatchObject(refused(absentLine(['plateau:'])));
  });
  it('refuses a real skip whose words also stand in an old card', async () => {
    const f=fixture();const line='warn Backlog item "1-skipped-card" validation status "skipped: missing input"';f.setLines([line]);
    expect(await f.run()).toMatchObject(refused(line));
  });
  it('uses the captured absence when a sibling appears during the run', async () => {const f=fixture({race:'appear'});f.setLines([absentLine()]);expect(await f.run()).toMatchObject({mode:'remote',code:0});});
  it('keeps a coverage line for the sent DIFF_COVERAGE_BASE commit', async () => {const f=fixture({base:true});expect(await f.run()).toMatchObject({mode:'remote',code:0});});
  it('refuses an overlong output line with a local fallback reason', async () => {const f=fixture();f.setLines(['skipped ' + 'x'.repeat(4096)]);expect(await f.run()).toMatchObject({mode:'cancelled',reason:'incomplete-standards-inputs',detail:expect.stringContaining('exceeds 4096')});});
  it('refuses 501 distinct signal lines even when each has snapshot proof', async () => {
    const f=fixture();f.setLines(Array.from({length:501},(_,i)=>`warn Backlog item "1-skipped-card" warning ${i}`));
    expect(await f.run()).toMatchObject({mode:'cancelled',reason:'incomplete-standards-inputs',detail:expect.stringContaining('500')});
  });
});

function context() {
  const bytes=Buffer.from('tier bytes');
  return {entries:[{path:Buffer.from(tier),sha256:sha(bytes),tracked:true}],head:'a'.repeat(40),absentRepos:Object.freeze(['fui:','plateau:']),
    readBlob:async(_commit,path)=>path===tier ? bytes : null,readSent:async()=>{throw new Error('unexpected card read');}};
}
describe('individual snapshot proofs', () => {
  it.each(['not sent','only sent','unreadable','empty','wrong base','extra words'])('fails closed for coverage: %s', async fault => {
    const {proveStandardsLine}=await proof(); const f=fixture(); const c=context(); let line=f.line;
    if(fault==='not sent') c.readBlob=async(_commit,path)=>Buffer.from(path===tier?'tier bytes':'not sent');
    if(fault==='only sent') c.readBlob=async()=>null;
    if(fault==='unreadable') c.readBlob=async()=>{throw new Error('unreadable');};
    if(fault==='empty'){c.entries=[];c.readBlob=async()=>null;}
    if(fault==='wrong base') c.diffCoverageBase='other';
    if(fault==='extra words') line+=' extra';
    expect(await proveStandardsLine(line,c)).toBe(false);
  });
  it.each(['listing fails','blob fails','confirmed absent'])('distinguishes partial commit evidence: %s', async fault => {
    const {proveStandardsLine,readCommitBlob}=await proof(); const f=fixture();const c=context();
    const missing=TRUST_CHAIN_TIER_FILES[1];
    const exec=vi.fn(async ({args})=> {
      const path=args.at(-1);
      if(args[0]==='ls-tree') {
        if(path===missing && fault==='listing fails')return {code:1,stdout:''};
        if(path===missing && fault==='confirmed absent' || path!==tier && path!==missing)return {code:0,stdout:''};
        return {code:0,stdout:`100644 blob ${(path===missing?'c':'b').repeat(40)}\t${path}\0`};
      }
      return fault==='blob fails' && args.at(-1)==='c'.repeat(40) ? {code:1,stdout:''} : {code:0,stdout:Buffer.from('tier bytes')};
    });
    c.readBlob=(commit,path)=>readCommitBlob({exec,cwd:f.cwd,commit,path});
    expect(await proveStandardsLine(f.line,c)).toBe(fault==='confirmed absent');
  });
  it.each(['symlink','malformed','wrong path'])('refuses unexpected ls-tree entries: %s', async fault=>{
    const {readCommitBlob}=await proof();
    const row=fault==='symlink' ? `120000 blob ${'b'.repeat(40)}\t${tier}\0` : fault==='malformed' ? 'garbage' : `100644 blob ${'b'.repeat(40)}\tother\0`;
    await expect(readCommitBlob({exec:async()=>({code:0,stdout:row}),cwd:'fixture',commit:'HEAD',path:tier})).rejects.toThrow();
  });
  it.each([[['plateau:'],['fui:','plateau:'],false],[['fui:','plateau:'],['fui:','plateau:'],true],[['plateau:'],['plateau:'],false],[['fui:'],['fui:'],false],[[],[],false]])('checks captured sibling folders %j vs %j', async (absent,printed,expected)=>{
    const {proveStandardsLine}=await proof();expect(await proveStandardsLine(absentLine(printed),{...context(),absentRepos:absent})).toBe(expected);
  });
  it('captures unknown on EACCES rather than counting it as absence', async()=>{
    const {captureAbsentRepos,proveStandardsLine}=await proof();
    const stat=vi.fn(async path=>{throw Object.assign(new Error('lookup'),{code:path.endsWith('frontierui')?'ENOENT':'EACCES'});});
    const absentRepos=await captureAbsentRepos('/fixture/lane',stat);
    expect(absentRepos).toBeNull();expect(await proveStandardsLine(absentLine(),{...context(),absentRepos})).toBe(false);
  });
  it('freezes successful sibling capture', async()=>{
    const {captureAbsentRepos}=await proof();const absent=await captureAbsentRepos('/fixture/lane',async()=>{throw Object.assign(new Error('missing'),{code:'ENOENT'});});
    expect(absent).toEqual(['fui:','plateau:']);expect(Object.isFrozen(absent)).toBe(true);
  });
  it.each(['unquoted','unclosed','quoted','two gaps','not in card','unknown','untracked','edited','other producer','words between gaps','words after','no tail'])('checks card evidence: %s', async fault=>{
    const {proveStandardsLine}=await proof();const c=context();const body=Buffer.from('skipped: missing input and ENOENT');
    c.entries=[{path:Buffer.from('backlog/1-card.md'),sha256:sha(body),tracked:fault!=='untracked'}];
    c.readSent=async()=>fault==='edited'?Buffer.from('changed'):body;
    const good=claim('skipped: missing input');
    const rest={unquoted:planGaps('skipped: missing input'),unclosed:planGaps('negative claim "skipped: missing input'),
      'two gaps':planGaps(good+'; '+unclassified('ENOENT')),'not in card':planGaps(claim('skipping some other input')),
      'other producer':'validation status "skipped: missing input"','words between gaps':planGaps(good+'; skipped: missing input; '+unclassified('ENOENT')),
      'words after':planGaps(good)+' skipped: missing input','no tail':'has Test-plan gaps — '+good}[fault] ?? planGaps(good);
    expect(await proveStandardsLine(`warn Backlog item "${fault==='unknown'?'2-other':'1-card'}" ${rest}`,c)).toBe(['quoted','two gaps'].includes(fault));
  });
});

// Static module inputs, transformed only in memory; every executed IO port still
// points at the temporary fixture. No source file or real checkout is mutated.
function replaceOnce(source, before, after) {
  expect(source.split(before)).toHaveLength(2);
  return source.replace(before,after);
}
const moduleUrl = (source, relative) => {
  const url = new URL(relative,import.meta.url);
  const rewritten = source.replace(/(\bfrom\s*|\bimport\s*(?:\(\s*)?)(['"])(\.\.?\/[^'"\n]+)\2/g,
    (_match,prefix,quote,path)=>prefix+quote+new URL(path,url).href+quote)
    .replaceAll('import.meta.url',JSON.stringify(url.href));
  return 'data:text/javascript;base64,' + Buffer.from(rewritten).toString('base64');
};
async function mutatedProof(before,after) {
  return import(/* @vite-ignore */ moduleUrl(replaceOnce(proofSource,before,after),'../standards-result-proof.mjs'));
}
async function mutatedRunner(before,after,proofUrl) {
  let source = before ? replaceOnce(remoteSource,before,after) : remoteSource;
  if(proofUrl) source=source.replace("'./standards-result-proof.mjs'",JSON.stringify(proofUrl));
  return (await import(/* @vite-ignore */ moduleUrl(source,'../remote-exec.mjs'))).runRemote;
}
describe('M1–M12 snapshot proof mutation checks', () => {
  it('M1: K4 detects removing the tier hash comparison', async()=>{
    const proofUrl=moduleUrl(replaceOnce(proofSource,'sha256(blob) !== entry.sha256','false'),'../standards-result-proof.mjs');
    const runner=await mutatedRunner(null,null,proofUrl);const f=fixture({runner,changed:true});
    expect(await f.run()).toMatchObject({mode:'remote'}); // K4 requires cancelled.
  }, 30000);
  it('M2: the empty tier test detects dropping the at-least-one requirement', async()=>{
    const mutant=await mutatedProof('return same > 0;','return true;');const f=fixture();
    expect(await mutant.proveStandardsLine(f.line,{...context(),entries:[],readBlob:async()=>null})).toBe(true);
  });
  it('M3: the not-sent test detects ignoring missing manifest entries', async()=>{
    const mutant=await mutatedProof('if (blob === null && !entry) continue;','if (!entry) continue;');
    const f=fixture();const c=context();c.readBlob=async(_commit,path)=>Buffer.from(path===tier?'tier bytes':'not sent');
    expect(await mutant.proveStandardsLine(f.line,c)).toBe(true);
  });
  it('M4: P2 detects ignoring captured sibling folders', async()=>{
    const mutant=await mutatedProof('const absent = context.absentRepos;',"const absent = ['fui:', 'plateau:'];");
    expect(await mutant.proveStandardsLine(absentLine(),{...context(),absentRepos:['plateau:']})).toBe(true);
  });
  it('M5: P3 missing input detects accepting every tracked card line', async()=>{
    const mutant=await mutatedProof('if (!entry?.tracked) return false;','if (!entry?.tracked) return false; return true;');
    const c=context();c.entries=[{path:Buffer.from('backlog/1-card.md'),tracked:true}];
    expect(await mutant.proveStandardsLine('warn Backlog item "1-card" skipped: missing input',c)).toBe(true);
  });
  it('M6: P3 edited card detects dropping the hash comparison', async()=>{
    const mutant=await mutatedProof('if (sha256(bytes) !== entry.sha256) return false;','');
    const c=context();c.entries=[{path:Buffer.from('backlog/1-card.md'),tracked:true,sha256:sha('old')}];c.readSent=async()=>Buffer.from('skipped: missing input');
    expect(await mutant.proveStandardsLine('warn Backlog item "1-card" '+planGaps(claim('skipped: missing input')),c)).toBe(true);
  });
  it('M7: K5 detects stopping after the first proven line', async()=>{
    const runner=await mutatedRunner('for (const [line, provable] of standardsLines) {','for (const [line, provable] of [...standardsLines].slice(0,1)) {');
    const f=fixture({runner});f.setLines([f.line,'ENOENT: missing input']);expect(await f.run()).toMatchObject({mode:'remote'});
  }, 30000);
  it('M8: K7 detects proving untrusted output before receipt verification', async()=>{
    const receipt="if(!result || !verifyReceipt(text,expected,result.code,receiptCapabilities)) return {mode:'unconfirmed',reason:'ambiguous-result'};";
    let source=replaceOnce(remoteSource,receipt,'');
    source=replaceOnce(source,'// A verified receipt proves it ran remotely.',receipt+'\n      // A verified receipt proves it ran remotely.');
    const runner=(await import(/* @vite-ignore */ moduleUrl(source,'../remote-exec.mjs'))).runRemote;
    const f=fixture({runner,badReceipt:true});f.setLines(['ENOENT: missing input']);expect(await f.run()).toMatchObject({mode:'cancelled'});
  });
  it.each(['listed?.code','blob?.code'])('M9: partial failures detect treating %s failure as absence', async expression=>{
    const mutant=await mutatedProof(`if (${expression} !== 0) throw new Error('${expression==='listed?.code'?'commit listing failed':'commit blob unreadable'}');`,`if (${expression} !== 0) return null;`);
    const f=fixture();const c=context();const missing=TRUST_CHAIN_TIER_FILES[1];
    c.readBlob=async(commit,path)=>path===missing ? mutant.readCommitBlob({exec:async({args})=>({code:args[0]==='ls-tree' && expression==='blob?.code'?0:1,stdout:args[0]==='ls-tree'?`100644 blob ${'b'.repeat(40)}\t${path}\0`:''}),cwd:f.cwd,commit,path}) : context().readBlob(commit,path);
    expect(await mutant.proveStandardsLine(f.line,c)).toBe(true);
  });
  it('M10: K9 detects recapturing siblings after dispatch', async()=>{
    const runner=await mutatedRunner('diffCoverageBase:git?.diffCoverageBase, absentRepos,','diffCoverageBase:git?.diffCoverageBase, absentRepos:await captureAbsentRepos(cwd,path=>fs.stat(path)),');
    const f=fixture({runner,startSibling:true,race:'disappear'});f.setLines([absentLine()]);expect(await f.run()).toMatchObject({mode:'remote'});
  });
  it('M11: another producer detects accepting any line that quotes the card', async()=>{
    const mutant=await mutatedProof('if (!rest) return false;','if (!rest) return body.includes(flat(message.split(\'"\')[1]));');
    const bytes=Buffer.from('skipped: missing input');const c={...context(),entries:[{path:Buffer.from('backlog/1-card.md'),tracked:true,sha256:sha(bytes)}],readSent:async()=>bytes};
    expect(await mutant.proveStandardsLine('warn Backlog item "1-card" validation status "skipped: missing input"',c)).toBe(true);
  });
  it('M13: the not-in-card case detects dropping the card text check', async()=>{
    const mutant=await mutatedProof('!body.includes(flat(gap[1] ?? gap[2] ?? gap[3] ?? gap[4]))','false');
    const bytes=Buffer.from('other text');const c={...context(),entries:[{path:Buffer.from('backlog/1-card.md'),tracked:true,sha256:sha(bytes)}],readSent:async()=>bytes};
    expect(await mutant.proveStandardsLine('warn Backlog item "1-card" '+planGaps(claim('skipped: missing input')),c)).toBe(true);
  });
  it('M14: the only-frontierui run detects accepting a partly absent pair', async()=>{
    const proofUrl=moduleUrl(replaceOnce(proofSource,'absent?.length === SIBLINGS.length','absent?.length'),'../standards-result-proof.mjs');
    const runner=await mutatedRunner(null,null,proofUrl);
    const f=fixture({runner,startSibling:'frontierui'});f.setLines([absentLine(['plateau:'])]);expect(await f.run()).toMatchObject({mode:'remote'});
  }, 30000);
  it('M12: EACCES capture detects treating every lookup error as absent', async()=>{
    const mutant=await mutatedProof("if (error?.code === 'ENOENT') return true;",'return true;');
    const absentRepos=await mutant.captureAbsentRepos('/fixture/lane',async()=>{throw Object.assign(new Error('denied'),{code:'EACCES'});});
    expect(await mutant.proveStandardsLine(absentLine(),{...context(),absentRepos})).toBe(true);
  });
});
