// @vitest-environment node
import { describe, it, expect, afterEach, vi } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { REVIEW_POLICY } from '../lib/review-policy.mjs';
import { initialRoutingPolicy } from '../lib/dispatch-routing-policy-source.mjs';
import { loadCardBatchPolicy } from '../lib/card-batch-policy.mjs';
import { WORKER_RESULT_SCHEMA } from '../operations/worker-result.mjs';
import { classifySubmit, openPrOperation } from '../operations/open-pr.mjs';
import { createOpenPrSinks } from '../operations/open-pr-io.mjs';
import { createRegistry } from '../operations/registry.mjs';
import { createMemoryRunStore, newRunRecord } from '../operations/run-store.mjs';
import { readAuthorship } from '../operations/build-pr-authorship.mjs';
import { runOperationCli } from '../operations/cli-adapter.mjs';

const scripts = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// GitHub's unknown-commit response, confirmed by the PR #7843 reviewer with gh api.
const unknownCommitResponse = readFileSync(join(scripts, '__tests__/fixtures/gh-responses/unknown-commit-check-runs.txt'), 'utf8').trim();
const checkRunsNegativeControls = JSON.parse(readFileSync(join(scripts, '__tests__/fixtures/gh-responses/check-runs-negative-controls.json'), 'utf8'));
const sha = 'a'.repeat(40), hold = 'review-status:draft-withdrawn';
const trusted = { body: '<!-- operator-park -->', author: { login: 'fixture-operator', type: 'User', id: 760299 } };
const row =(number = 7, extra = {}) => ({ number, isDraft: true, state: 'OPEN', ...extra });
const dirs = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

// Mutation probes change only a module loaded by the scratch child's loader, never the working tree.
const sourceGuards = {
  push: "if (gitC(['rev-parse', SRC]) !== refSha) draftRefuse('draft-create-uncertain', 'source head moved before push');",
  create: "if (gitC(['rev-parse', SRC]) !== refSha) draftRefuse('draft-create-uncertain', 'source head moved before create');",
  write: "if (gitC(['rev-parse', SRC]) !== refSha) throw new Error('source head moved');",
};

// All external evidence and writes live in this scratch tree. The CLI and provider are real;
// admissions unrelated to draft-hold use injected ports. Verification posture is explicitly CI-gated.
function fixture(config = {}, { sourceMutation } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'pr-held-')); dirs.push(dir);
  mkdirSync(join(dir, '.git')); writeFileSync(join(dir, 'config.json'), JSON.stringify(config));
  const buildRun = newRunRecord({id:'dispatch-lane-held-fixture',op:'dispatch-lane'});
  buildRun.effects = [{key:'dispatch:0:0',type:'conveyor.dispatch-delivery-agent',stepIndex:0,index:0,
    status:'in-flight',handle:'fixture-worker',payload:{num:'held-fixture',launchKind:'build'},result:null}];
  if (config.builderReceipt) {
    mkdirSync(join(dir,'runs'));
    writeFileSync(join(dir,'runs',buildRun.id+'.json'),JSON.stringify(buildRun));
    if (config.receiptFails) writeFileSync(join(dir,'build-pr-authorship'),'blocked receipt directory');
  }
  writeFileSync(join(dir, 'state.json'), JSON.stringify({ rows: config.rows || [], labels: config.labels || [], comments: config.comments || [], isDraft: true }));
  const trace = join(dir, 'calls.jsonl'); writeFileSync(trace, '');
  const transport = join(dir, 'transport.mjs');
  writeFileSync(transport, `import fs from 'node:fs';
    const dir = ${JSON.stringify(dir)}, hold = ${JSON.stringify(hold)};
    const cfg = JSON.parse(fs.readFileSync(dir+'/config.json'));
    const consumers = cfg.consumerState ? await import('./consumers.mjs') : null;
    let sourceMoved = false, lists = 0;
    const moveSource = () => { sourceMoved = true; fs.appendFileSync(dir+'/calls.jsonl',JSON.stringify(['source-moved'])+'\\n'); };
    const record = a => {
      fs.appendFileSync(dir+'/calls.jsonl',JSON.stringify(a)+'\\n');
      if (a[0] === 'admission' && cfg.sourceMoves === 'write') moveSource();
    };
    export function gh(a) {
      record(['gh',a]); const s = JSON.parse(fs.readFileSync(dir+'/state.json'));
      const save = () => fs.writeFileSync(dir+'/state.json',JSON.stringify(s));
      const changeState = kind => {
        if (!kind) return;
        if (kind === 'closed') s.rows[0].state = 'CLOSED';
        if (kind === 'ready') s.isDraft = false;
        if (kind === 'moved') s.headMoved = true;
        record(['state-changed',kind]); save();
      };
      if(consumers && s.rows.some(r=>r.state==='OPEN')) {
        const proof=consumers.probe(s,cfg.consumerState,dir); record(['boundary',proof]);
        if(cfg.consumerAct && proof.some(p=>p.promoted)) {s.isDraft=false; record(['consumer-ready',['pr','ready','7']]);} save();
      }
      const fail = (msg, details = {}) => { throw Object.assign(new Error(msg),{status:1,stderr:msg,...details}); };
      if (a[0] === 'label') {
        if (a[1] === 'create' && a[2] === 'review:pending') changeState(cfg.afterParkEnsure);
        if (cfg.sourceMoves === 'create' && a[1] === 'create' && a[2] === hold) moveSource();
        if (cfg.labelUnavailable) { if (a[1] === 'create') fail('denied'); return '[]'; }
        return a[1] === 'list' ? JSON.stringify([{name:hold}]) : '';
      }
      if (a[0] === 'api' && (a[1] === 'graphql' || a[1].includes('/comments?'))) {
        if (a.some(arg => arg.includes('nodes(ids:'))) return JSON.stringify({data:{nodes:
          a.filter(arg=>arg.startsWith('ids[]=')).map(arg=>({id:arg.slice(6),author:{__typename:'User',databaseId:cfg.accountId}}))}});
        if (cfg.closeBeforeMarker && s.rows[0]?.state === 'OPEN') {
          s.rows[0].state='CLOSED'; record(['closed',7]); save();
        }
        if(cfg.commentsFail) fail('comments unavailable');
        if(a[1] === 'graphql') return JSON.stringify({data:{repository:{pullRequest:{comments:{totalCount:s.comments.length}}}}});
        return JSON.stringify(s.comments.map((c,i)=>({...c,user:{...(c.user??c.author),
          ...(cfg.accountId && c.id ? {type:'User',id:cfg.accountId} : {})},node_id:'C_'+i})));
      }
      if (a[0] === 'api') {
        if (cfg.unpublished && (!s.published || cfg.commitStillUnavailable)) {
          record(['unpublished-commit-read', a[1]]); fail(cfg.unpublishedError || ${JSON.stringify(unknownCommitResponse)}, cfg.unpublishedFailure);
        }
        if (cfg.unpublished) record(['published-commit-read', a[1]]);
        if (cfg.checkReadFails) fail('checks unavailable');
        const checks = a[1].includes('?filter=all') ? cfg.checks||[] : cfg.latestChecks||cfg.checks||[];
        return a[1].split('?')[0].endsWith('check-runs') ? JSON.stringify([{total_count:checks.length,check_runs:checks}])
          : JSON.stringify([cfg.statuses||[]]);
      }
      if (a[1] === 'list') {
        if (cfg.sourceMoves === 'push' && ++lists === 2) moveSource();
        if (cfg.listFails) fail('list unavailable'); return JSON.stringify(s.rows);
      }
      if (a[1] === 'create') {
        if (cfg.created !== false) { s.rows = [{number:7,isDraft:true,state:cfg.closedAfterCreate?'CLOSED':'OPEN'}];
          s.labels = cfg.missingHold ? [] : [hold]; s.isDraft = true; save(); }
        if (cfg.createError) fail(cfg.createError);
        return Object.hasOwn(cfg,'output') ? cfg.output : 'https://example.invalid/pull/7';
      }
      if (a[1] === 'view') {
        const fields = a[a.indexOf('--json')+1];
        if (fields === 'body' && cfg.bodyReadFails) fail('body view unavailable');
        if (fields === 'body' && cfg.bodyChanges && !s.bodyRead) {
          s.bodyRead = true; save();
        } else if (fields === 'body' && cfg.bodyChanges) changeState(cfg.beforeBodyEdit);
        const finalView = s.parkAttempted && fields.startsWith('isDraft,labels,comments');
        if (cfg.viewFails || (cfg.finalFails && finalView) || (cfg.commentsFail && fields === 'comments')) fail('view unavailable');
        const value = {body:'Describe the fixture change.', state:s.rows.find(r=>r.number===Number(a[2]))?.state,
          headRefOid:cfg.headMoved || s.headMoved?'b'.repeat(40):${JSON.stringify(sha)}, isDraft:s.isDraft,
          labels:s.labels.map(name=>({name})), comments:s.comments};
        if (finalView) {
          if (cfg.finalReady) value.isDraft = false;
          if (cfg.finalMissingHold) value.labels = [];
          if (Object.hasOwn(cfg,'finalState')) value.state = cfg.finalState;
          if (Object.hasOwn(cfg,'finalHead')) value.headRefOid = cfg.finalHead;
        }
        return JSON.stringify(Object.fromEntries(fields.split(',').map(k=>[k,value[k]])));
      }
      if (a[1] === 'comment') {
        if (cfg.markerFails) fail('comment denied');
        s.comments.push({body:'<!-- operator-park -->', author:cfg.untrusted?{login:'outsider'}:{login:'fixture-operator', type:'User', id:760299}});
        changeState(cfg.afterMarker); save(); return '';
      }
      if (a[1] === 'edit') {
        if (a.includes('--body') && cfg.bodyEditFails) fail('body edit denied');
        const label = a[a.indexOf('--add-label')+1];
        if (label === 'review:pending' && cfg.afterFirstParkFailure && !s.parkAttempted) {
          s.parkAttempted=true; changeState(cfg.afterFirstParkFailure); fail('label denied');
        }
        if (label === 'review:pending') { s.parkAttempted=true; save(); }
        if ((cfg.holdAddFails && label === hold) || (cfg.parkFails && label === 'review:pending')) fail('label denied');
        if (a.includes('--add-label')) { if (!s.labels.includes(label)) s.labels.push(label); save(); }
        if (label === 'review:pending' && cfg.closeAfterPark) {s.rows[0].state='CLOSED'; record(['closed',7]); save();}
        if (label === 'review:pending' && cfg.moveHeadAfterPark) {s.headMoved=true; record(['head-moved',7]); save();}
        if (label === 'review:pending' && cfg.readyAfterPark) {s.isDraft=false; record(['readied',7]); save();}
        return '';
      }
      fail('unexpected gh: '+a.join(' '));
    }
    export function git(a) {
      record(['git',a]);
      while (a[0] === '-c') a = a.slice(2);
      if (a[0] === '-C') a = a.slice(2);
      if (a[0] === 'rev-parse') return a.includes('--absolute-git-dir') ? dir+'/.git' : a.includes('--show-toplevel') ? dir
        : sourceMoved && a[1] === 'HEAD' ? 'b'.repeat(40) : ${JSON.stringify(sha)};
      if (a[0] === 'remote') return 'https://github.com/web-everything/web-everything.git';
      if (a[0] === 'merge-base') return ${JSON.stringify(sha)};
      if (a[0] === 'log') return 'docs: fixture change';
      if (a[0] === 'show') throw Error('fixture has no manifest');
      if (a[0] === 'diff') return '';
      if (a[0] === 'push') {
        const s = JSON.parse(fs.readFileSync(dir+'/state.json')); s.published = true;
        fs.writeFileSync(dir+'/state.json',JSON.stringify(s)); return '';
      }
      if (['status','ls-remote','config'].includes(a[0])) return '';
      throw Error('unexpected git: '+a.join(' '));
    }
    export { record };`);
  writeFileSync(join(dir,'consumers.mjs'), `
    import {runDraftPromotionStep} from ${JSON.stringify(pathToFileURL(join(scripts,'conveyor/draft-promotion-loop.mjs')).href)};
    import {runReconcilePromoteDraftDispatch} from ${JSON.stringify(pathToFileURL(join(scripts,'operations/promote-draft-pr-dispatch.mjs')).href)};
    import {requestOwner} from ${JSON.stringify(pathToFileURL(join(scripts,'lib/our-account.mjs')).href)};
    export function probe(s,state,root) {
      const sha=${JSON.stringify(sha)}, repo='web-everything/web-everything';
      const check=(name,conclusion='success',extra={})=>({name,status:'completed',conclusion,...extra});
      const pr={number:7,state:'OPEN',isDraft:s.isDraft,headRefName:'lane/held-fixture',headRefOid:sha,baseRefName:'main',
        labels:s.labels,comments:s.comments,body:'Fixture',isCrossRepository:false,mergeable:'MERGEABLE',mergeStateStatus:'CLEAN',
        author:{login:'app/web-everything',__typename:'Bot',databaseId:332649731},
        statusCheckRollup: state==='red' ? [check('test'),check('review-gate','failure'),check('merge-gate','failure',{mergeGateReviewHold:{holds:['review-gate'],jobId:123}})]
          : state==='green' ? [check('test')] : []};
      const fresh={state,reviewHoldOnly:state==='red'}, proofs=[];
      let loopPromoted=false;
      const loop=runDraftPromotionStep({repos:[repo],listDrafts:()=>[pr],readHeadCheckState:()=>fresh,readPrView:()=>pr,readOwner:()=>requestOwner(pr),
        readAgents:()=>[],readClaim:()=>null,readRequiredChecks:()=>({checks:state==='red'?['test','review-gate','merge-gate']:['test']}),
        mergeGateSetting:{value:'off'},absentNotApplicable:[],readMergeGateVerdict:()=>{throw Error('unexpected merge evidence');},
        readFreeze:()=>{throw Error('unexpected freeze');},ready:()=>{loopPromoted=true;},clearAwaiting:()=>{},now:()=>1800000000000});
      proofs.push({consumer:'loop',promoted:loopPromoted,rows:loop.rows});
      let tickPromoted=false;
      const tick=runReconcilePromoteDraftDispatch({root,repo,resolveProfile:()=>({slug:repo,capabilities:{review:true}}),
        reconcile:()=>({dispatch:pr.isDraft?[{kind:'promote-draft',prNumber:7,headRefOid:sha}]:[],refusals:[]}),
        checkStaleness:()=>({fresh:true,behind:0}),provider:{ready:()=>{tickPromoted=true;}},readPrLabels:()=>s.labels,
        readComments:()=>s.comments,readHeadCheckState:()=>fresh,clearAwaitingCi:()=>{},reviewWhileBaseOpen:false,
        now:()=>1800000000000,shouldYield:()=>false});
      proofs.push({consumer:'tick',promoted:tickPromoted,refusals:tick.refusals});
      return proofs;
    }`);
  const stubs = {
    './operations/canonical-audit-gate.mjs': 'export const checkCanonicalAuditForOpen = () => ({ok:true});',
    './lib/lane-verify.mjs': 'export const readVerifyMarker = () => null; export const verifyGateDecision = () => ({ok:true});',
    './lib/verify-lane-gate.mjs': 'export const initializeVerifierIdentity = () => {}; export const verifyPolicyKey = () => null;',
    './conveyor/fix-procedure.mjs': 'export const pushRefusal = () => null; export const repoKeyForCheckout = () => "we"; export const callerIdentity = () => ({});',
    './lib/approval-record.mjs': 'export const readApprovalRecord = () => null;',
    './lib/pr-size-admission.mjs': `import {record} from ${JSON.stringify(pathToFileURL(transport).href)};
      // The launcher constructs this reader; size admission remains injected here.
      export const createPrDiffStatReader = () => () => {throw Error('unexpected diff-stat read');};
      export const createSizeAdmissionRunner = () => async r => {record(['admission']); return {body:r.body+${JSON.stringify(config.bodyChanges ? '\nSize admission note.' : '')},status:'small'};};`,
    './lib/pr-limit.mjs': 'export const countOpenPrsForRepo = () => ({count:0,limit:100}); export const decideOpenPr = () => ({allowed:true}); export const isBranchAllowedLive = () => false; export const isGlobalOffLive = () => false;',
    './lib/forge-land-provider.mjs': `import {createGhLandProvider as make} from ${JSON.stringify(pathToFileURL(join(scripts,'lib/forge-land-provider.mjs')).href)}; import {gh} from ${JSON.stringify(pathToFileURL(transport).href)}; export const createGhLandProvider = options => make({...options,cwd:${JSON.stringify(dir)},exec:gh});`,
    './operations/build-pr-authorship.mjs': config.builderReceipt
      ? `import {producerBuildContext,checkpointBuildPr as checkpoint} from ${JSON.stringify(pathToFileURL(join(scripts,'operations/build-pr-authorship.mjs')).href)};
        import {record} from ${JSON.stringify(pathToFileURL(transport).href)}; export {producerBuildContext};
        export const checkpointBuildPr = (...args) => {record(['checkpoint']); return checkpoint(...args);};`
      : `import {record} from ${JSON.stringify(pathToFileURL(transport).href)}; export const producerBuildContext = () => null; export const checkpointBuildPr = () => record(['checkpoint']);`,
    './conveyor/infra-blocked.mjs': `import {record} from ${JSON.stringify(pathToFileURL(transport).href)}; export const recordInfraBlockIO = () => record(['infra']); export const originSlugOf = () => 'web-everything/web-everything';`,
    './conveyor/pr-live-owner-lock.mjs': `import {record} from ${JSON.stringify(pathToFileURL(transport).href)}; export const acquireLiveOwnerWatchLock = () => { record(['lock']); return () => record(['unlock']); };`,
  };
  const isolated = {
    ...Object.fromEntries(Object.entries(stubs).filter(([s]) => !['./lib/forge-land-provider.mjs', './conveyor/infra-blocked.mjs', './lib/lane-verify.mjs', './lib/verify-lane-gate.mjs'].includes(s))),
    './lib/lane-verify.mjs': `export const readVerifyMarker=()=>null; export const verifyGateDecision=()=>({ok:true});
      export const resolveVerifyOptions=({flags})=>({requireVerified:!flags['no-require-verified'],breakGlass:false});
      export const readCiCheckRuns=()=>[]; export const readCiWorkflowRuns=()=>[]; export const repoSlugFromRemote=()=> 'web-everything/web-everything';`,
    './lib/verify-lane-gate.mjs': `export const initializeVerifierIdentity=()=>{}; export const verifyPolicyKey=()=>null;
      export const verifyPolicyInputs=()=>({}); export const verifySetting=()=>false; export const verifySettingSource=()=> 'fixture';
      export const laneRelevantChangeSinceForRecord=()=>false;`,
    './lane-drain.mjs': 'export const numberPendingHashes=()=>({}); export const isPostLandTreeDirty=()=>false;',
    './merge-ai-prs.mjs': 'export const computeNetDiffSignals=()=>({}); export const recordParkVerdict=()=>({ok:true});',
    './lib/review-core.mjs': 'export const resolveJuryPlan=()=>({lenses:[]});',
    './readiness/heavy-admission.mjs': 'export const admittedArgv=()=>{throw Error("unexpected heavy effect");};',
    './conveyor/infra-blocked.mjs': `import {record} from ${JSON.stringify(pathToFileURL(transport).href)};
      export const recordInfraBlockIO=()=>record(['infra']); export const originSlugOf=()=> 'web-everything/web-everything';
      export const classifyPrOpenFailure=()=>({infra:true}); export const infraStorePath=()=>${JSON.stringify(join(dir,'infra.json'))};
      export const primaryRootFromClone=()=>null; export const infraHas=()=>false; export const readInfraStore=()=>({});`,
  };
  // Exercise the default provider executor and real read memo, with only the gh binary faked.
  if (config.readMemo) delete stubs['./lib/forge-land-provider.mjs'];
  const loader = join(dir,'loader.mjs'), preload = join(dir,'preload.mjs');
  writeFileSync(loader, `const stubs=${JSON.stringify(stubs)}, isolated=${JSON.stringify(isolated)}; export async function resolve(s,c,n) {
    if(c.parentURL===${JSON.stringify(pathToFileURL(join(scripts,'pr-land.mjs')).href)} && isolated[s]) return {url:'data:text/javascript,'+encodeURIComponent(isolated[s]),shortCircuit:true};
    if(c.parentURL===${JSON.stringify(pathToFileURL(join(scripts,'pr-land.mjs')).href)} && stubs[s])
      return {url:'data:text/javascript,'+encodeURIComponent('export * from '+JSON.stringify(new URL(s,c.parentURL).href)+';'+stubs[s]),shortCircuit:true};
    return n(s,c);
  }
  export async function load(url,context,next) {
    const loaded = await next(url,context);
    const target = ${JSON.stringify(sourceGuards[sourceMutation] || null)};
    if (target && url === ${JSON.stringify(pathToFileURL(join(scripts,'pr-land.mjs')).href)}) {
      const source = loaded.source.toString();
      if (source.split(target).length !== 2) throw Error('source guard mutation target missing or ambiguous');
      return {...loaded,source:source.replace(target,'')};
    }
    return loaded;
  }`);
  writeFileSync(preload, `import fs from 'node:fs'; import os from 'node:os'; import cp from 'node:child_process';
    import {syncBuiltinESMExports,register} from 'node:module'; let ports;
    os.homedir = () => ${JSON.stringify(dir)}; os.hostname = () => 'fixture-host';
    const RealDate=Date; globalThis.Date=class extends RealDate {constructor(...a){super(...(a.length?a:[1800000000000]));} static now(){return 1800000000000;}};
    const read=fs.readFileSync;
    fs.readFileSync=(p,...a)=>String(p).endsWith('review-policy.contract.json') ? ${JSON.stringify(JSON.stringify(REVIEW_POLICY))}
      : String(p).endsWith('worker-result.v1.json') ? ${JSON.stringify(JSON.stringify(WORKER_RESULT_SCHEMA))} : String(p).endsWith('card-batch-policy.json') ? ${JSON.stringify(JSON.stringify(loadCardBatchPolicy()))} : String(p).endsWith('provider-capacity.json') ? '{"providerCapacity":{"providers":[]}}' : String(p).endsWith('dispatch-routing-policy.json') ? ${JSON.stringify(JSON.stringify(initialRoutingPolicy))} : String(p).endsWith('.json') && !String(p).startsWith(${JSON.stringify(dir)}) ? '{}' : read(p,...a);
    const exec=cp.execFileSync;
    cp.execFileSync=(cmd,a,o)=>{if(cmd==='git')return ports.git(a);
      if(${!!config.readMemo} && cmd==='gh')return exec(cmd,a,o);
      if(cmd==='gh' && a.includes('graphql'))return ports.gh(a);
      if(${!!config.readMemo} && cmd==='/bin/ps')return 'fixture-start';
      ports.record([cmd,a]); if(cmd==='node')return ''; throw Error('unexpected process '+cmd);};
    cp.spawnSync=(cmd,a)=>{throw Error('unexpected spawn '+cmd);};
    syncBuiltinESMExports(); register(${JSON.stringify(pathToFileURL(loader).href)}); ports=await import(${JSON.stringify(pathToFileURL(transport).href)});`);
  const memo = join(dir, 'memo');
  if (config.readMemo) {
    mkdirSync(memo);
    writeFileSync(join(dir, 'gh'), `#!${process.execPath}
      import(${JSON.stringify(pathToFileURL(transport).href)}).then(({gh}) => {
        try { process.stdout.write(gh(process.argv.slice(2))); }
        catch (error) { process.stderr.write(error.message); process.exitCode=1; }
      }).catch(error => { console.error(error); process.exitCode=1; });`, {mode:0o700});
  }
  const env = {PATH:config.readMemo ? dir : dirname(process.execPath),HOME:dir,TMPDIR:dir,WE_COORDINATION_ROOT:dir,WE_PLATFORM_PREFERENCES_FILE:join(dir,'prefs.json'),
    ...(config.builderReceipt ? {WE_BUILD_PR_CONTEXT:JSON.stringify({runId:buildRun.id,key:'dispatch:0:0',dir:join(dir,'runs')})} : {}),
    ...(config.readMemo ? {WE_GH_READ_MEMO_DIR:memo,WE_GH_THROTTLE_LOCK_ROOT:join(dir,'locks'),
      WE_GH_THROTTLE_CAP:'4',WE_GH_THROTTLE_POINTS_ALGORITHM:'window',WE_GH_THROTTLE_COST_HEADERS:'0',
      WE_GH_THROTTLE_PERSONAL_ROUTE:'0',WE_GH_THROTTLE_RETRY_MAX_ATTEMPTS:'1'} : {}),
    WE_OPERATOR_LOGINS:'fixture-operator,chalbert',WE_AUTOMATION_LOGINS:'fixture-bot',WE_POLICY_CASCADE_LOG:'0',WE_REVIEW_LEDGER_MODE:'off',WE_MERGE_BREAK_GLASS:'1'};
  const run = (flags = ['--draft','--park=review:pending']) => {
    const args = [`--repo=${dir}`, '--ref=lane/held-fixture', `--sha=${config.sourceMoves ? 'HEAD' : sha}`, '--title=docs: fixture change', '--body=Describe the fixture change.', '--json', '--no-require-verified', ...flags];
    expect(args).toContain('--no-require-verified'); // OPDW29: explicit CI-gated posture
    const child = spawnSync(process.execPath, ['--import',preload,join(scripts,'pr-land.mjs'),...args], {
      cwd:dir,encoding:'utf8',timeout:15000,maxBuffer:1024*1024,
      env,
    });
    expect(child.error,child.stderr).toBeUndefined();
    expect(child.stdout.trim(),child.stderr).not.toBe('');
    const result=JSON.parse(child.stdout.trim().split('\n').at(-1));
    const calls=readFileSync(trace,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
    return {status:child.status,result,calls,stdout:child.stdout,stderr:child.stderr};
  };
  const seedMemo = args => {
    const driver = join(dir, 'seed-memo.mjs');
    writeFileSync(driver, `import {runGhSync} from ${JSON.stringify(pathToFileURL(join(scripts,'lib/gh-throttle.mjs')).href)};
      const args=${JSON.stringify(args)}, opts={cwd:${JSON.stringify(dir)},encoding:'utf8',
        stdio:['ignore','pipe','pipe'],timeout:60000,maxBuffer:4*1024*1024,throttle:{op:null,calibrateHeaders:false}};
      const first=runGhSync(args,opts), second=runGhSync(args,opts);
      if(first!==second)throw Error('seed did not memoize');`);
    const child=spawnSync(process.execPath,['--import',preload,driver],{cwd:dir,env,encoding:'utf8',timeout:15000,maxBuffer:1024*1024});
    expect(child.error,child.stderr).toBeUndefined();
    expect(child.status,child.stderr).toBe(0);
    const entries=readdirSync(memo).map(name=>JSON.parse(readFileSync(join(memo,name),'utf8')));
    expect(entries).toContainEqual(expect.objectContaining({args}));
    const calls=readFileSync(trace,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
    expect(ghCalls({calls}).filter(a=>JSON.stringify(a)===JSON.stringify(args))).toHaveLength(1);
  };
  return {run,dir,seedMemo};
}
const ghCalls = r => r.calls.filter(c=>c[0]==='gh').map(c=>c[1]);
const creates = r => ghCalls(r).filter(a=>a[1]==='create'&&a[0]==='pr');
const writes = r => r.calls.filter(c=>c[0]==='admission'||c[0]==='infra'||(c[0]==='git'&&c[1][0]==='push')||(c[0]==='gh'&&['edit','comment','create','ready'].includes(c[1][1])));
const refused = (r,reason) => {expect(r.status,r.stderr).toBe(3);expect(r.result,JSON.stringify(r.result)).toMatchObject({reason});expect(r.calls.some(c=>c[0]==='infra')).toBe(false);expect(ghCalls(r).some(a=>['ready','merge'].includes(a[1]))).toBe(false);};

describe('local source movement refuses before push, create, and reused-PR writes', () => {
  const cases = [
    ['push', 'draft-create-uncertain', 'source head moved before push', {}],
    ['create', 'draft-create-uncertain', 'source head moved before create', {}],
    ['write', 'draft-hold-not-confirmed', 'source head moved', { rows: [row()] }],
  ];
  const assertMovementRefused = (r, boundary, reason, detail) => {
    refused(r, reason);
    expect(r.result.detail).toContain(detail);
    expect(r.result.draftHold).not.toBe(true);
    const moved = r.calls.findIndex(c => c[0] === 'source-moved');
    expect(moved).toBeGreaterThan(-1);
    expect(writes({ calls: r.calls.slice(moved + 1) })).toEqual([]);
    expect(creates(r)).toEqual([]);
    const pushes = r.calls.filter(c => c[0] === 'git' && c[1][0] === 'push');
    expect(pushes).toHaveLength(boundary === 'push' ? 0 : 1);
    if (pushes.length) expect(pushes[0][1]).toEqual(['push', 'origin', sha + ':refs/heads/lane/held-fixture']);
  };
  it.each(cases)('source moves before %s: refuses with no subsequent guarded mutation', (boundary, reason, detail, config) => {
    const r = fixture({ ...config, sourceMoves: boundary }).run();
    assertMovementRefused(r, boundary, reason, detail);
  });
  it.each(cases)('mutation gate detects a removed %s source-head comparison', (boundary, reason, detail, config) => {
    const r = fixture({ ...config, sourceMoves: boundary }, { sourceMutation: boundary }).run();
    // The same contract must fail when only its corresponding source comparison is removed.
    expect(() => assertMovementRefused(r, boundary, reason, detail)).toThrow();
    const moved = r.calls.findIndex(c => c[0] === 'source-moved');
    expect(moved).toBeGreaterThan(-1);
    const after = { calls: r.calls.slice(moved + 1) };
    // Later guards can still refuse the mutant. Pin the exact mutation this guard had to prevent.
    if (boundary === 'push') expect(after.calls).toContainEqual(['git', ['push', 'origin', sha + ':refs/heads/lane/held-fixture']]);
    if (boundary === 'create') expect(creates(after)).toHaveLength(1);
    if (boundary === 'write') expect(ghCalls(after).some(a => ['edit', 'comment'].includes(a[1]))).toBe(true);
  });
});

describe('held-draft read memo regressions', () => {
  it.each(['checks','statuses'])('OPDW32 held-draft decision reads bypass the read memo: %s complete', field => {
    const f=fixture({readMemo:true});
    const suffix=field==='checks' ? 'check-runs?filter=all' : 'statuses';
    f.seedMemo(['api',`repos/{owner}/{repo}/commits/${sha}/${suffix}`,'--paginate','--slurp']);
    writeFileSync(join(f.dir,'config.json'),JSON.stringify({readMemo:true,[field]:field==='checks'
      ? [{status:'completed',conclusion:'success'}] : [{state:'success'}]}));
    const r=f.run();
    refused(r,'draft-head-checked');
    expect(writes(r)).toEqual([]);
    expect(creates(r)).toEqual([]);
  });

  it('OPDW32 held-draft decision reads bypass the read memo: ready before final view', () => {
    const f=fixture({readMemo:true,rows:[row()],labels:[hold],comments:[trusted],readyAfterPark:true});
    f.seedMemo(['pr','view','7','--json','isDraft,labels,comments,state,headRefOid']);
    const r=f.run();
    refused(r,'draft-hold-not-confirmed');
    expect(r.calls).toContainEqual(['readied',7]);
    expect(r.result.observed.isDraft).toBe(false);
    expect(r.result.draftHold).not.toBe(true);
  });

  it.each(['closed','moved to another head'])('OPDW32b D5a re-reads a PR %s after the memo seed', change => {
    const f=fixture({readMemo:true,rows:[row(7,{isDraft:false})]});
    f.seedMemo(['pr','list','--head','lane/held-fixture','--state','all','--json','number,isDraft,state']);
    const state=JSON.parse(readFileSync(join(f.dir,'state.json'),'utf8'));
    state.rows=change==='closed' ? [row(7,{isDraft:false,state:'CLOSED'})] : [];
    writeFileSync(join(f.dir,'state.json'),JSON.stringify(state));
    writeFileSync(join(f.dir,'config.json'),JSON.stringify({readMemo:true,checks:[{status:'completed',conclusion:'success'}]}));
    const r=f.run();
    refused(r,'draft-head-checked');
    expect(writes(r)).toEqual([]);
    expect(r.result.draftHold).not.toBe(true);
  });
});

describe('held-draft audit regressions', () => {
  it('OPDW35 an older completed check hidden by a queued rerun refuses before writes', () => {
    const queued = {id:2,name:'test',status:'queued'};
    const r=fixture({checks:[{id:1,name:'test',status:'completed',conclusion:'success'},queued],latestChecks:[queued]}).run();
    refused(r,'draft-head-checked');
    expect(r.result.detail).toContain(sha);
    expect(writes(r)).toEqual([]);
    expect(ghCalls(r)).toContainEqual(['api',`repos/{owner}/{repo}/commits/${sha}/check-runs?filter=all`,'--paginate','--slurp']);
  });
  it.each([
    ['create error',{createError:'secondary rate limit'}],
    ['malformed output',{output:''}],
  ])('OPDW36 %s reconciliation requires a durable builder receipt and refuses failed persistence', (_name, outcome) => {
    const f=fixture({...outcome,builderReceipt:true}), r=f.run();
    expect(r.status,r.stderr).toBe(0);
    expect(r.result).toMatchObject({pr:7,draftHold:true});
    expect(readAuthorship(join(f.dir,'build-pr-authorship'))).toEqual([expect.objectContaining({
      repo:'web-everything/web-everything',pr:7,ref:'lane/held-fixture',runId:'dispatch-lane-held-fixture',
      recordedAt:new Date(1800000000000).toISOString(),entry:expect.objectContaining({result:{pr:7}}),
    })]);
    expect(r.calls.filter(c=>c[0]==='checkpoint')).toHaveLength(1);
    expect(creates(r)).toHaveLength(1);
    expect(r.calls.findIndex(c=>c[0]==='checkpoint')).toBeLessThan(r.calls.findIndex(c=>c[0]==='gh' && c[1][1]==='view'));

    const failed=fixture({...outcome,builderReceipt:true,receiptFails:true,missingHold:true}).run();
    refused(failed,'draft-create-uncertain');
    expect(failed.result).toMatchObject({pr:7,observed:{isDraft:true,holdLabel:true,marker:true}});
    expect(failed.result.detail).toContain('builder PR receipt not written:');
    expect(failed.result.draftHold).not.toBe(true);
    expect(failed.calls.filter(c=>c[0]==='checkpoint')).toHaveLength(1);
    expect(ghCalls(failed)).toContainEqual(['pr','edit','7','--add-label',hold]);
    const checkpoint=failed.calls.findIndex(c=>c[0]==='checkpoint');
    expect(ghCalls({...failed,calls:failed.calls.slice(checkpoint+1)}).filter(a=>a[1]==='list')).toEqual([]);
    expect(creates(failed)).toHaveLength(1);
  });
  it('OPDW32 a newly created held draft has exactly one durable builder PR receipt', () => {
    const f=fixture({builderReceipt:true}), r=f.run();
    expect(r.status,r.stderr).toBe(0);
    expect(readAuthorship(join(f.dir,'build-pr-authorship'))).toEqual([expect.objectContaining({
      repo:'web-everything/web-everything',pr:7,ref:'lane/held-fixture',runId:'dispatch-lane-held-fixture',
      recordedAt:new Date(1800000000000).toISOString(),entry:expect.objectContaining({result:{pr:7}}),
    })]);
    expect(r.calls.filter(c=>c[0]==='checkpoint')).toHaveLength(1);
    expect(r.calls.findIndex(c=>c[0]==='checkpoint')).toBeLessThan(r.calls.findIndex(c=>c[0]==='gh' && c[1][1]==='view'));
  });
  it('OPDW32b a failed hold-label repair retains the newly created PR receipt', () => {
    const f=fixture({builderReceipt:true,missingHold:true,holdAddFails:true}), r=f.run();
    refused(r,'draft-hold-not-confirmed');
    expect(readAuthorship(join(f.dir,'build-pr-authorship'))).toEqual([expect.objectContaining({pr:7,ref:'lane/held-fixture'})]);
  });
  it('OPDW32c a failed receipt write repairs the hold before refusing without reconciliation', () => {
    const r=fixture({builderReceipt:true,receiptFails:true,missingHold:true}).run();
    refused(r,'draft-create-uncertain');
    expect(r.result).toMatchObject({pr:7,observed:{isDraft:true,holdLabel:true,marker:true}});
    expect(r.result.detail).toContain('builder PR receipt not written:');
    expect(ghCalls(r)).toContainEqual(['pr','edit','7','--add-label',hold]);
    const checkpoint=r.calls.findIndex(c=>c[0]==='checkpoint');
    expect(checkpoint).toBeGreaterThan(-1);
    expect(ghCalls({...r,calls:r.calls.slice(checkpoint+1)}).filter(a=>a[1]==='list')).toEqual([]);
    expect(creates(r)).toHaveLength(1);
    expect(r.result.draftHold).not.toBe(true);
  });
  it('OPDW33 closing after the park-label write refuses the final confirmation', () => {
    const r=fixture({closeAfterPark:true}).run();
    refused(r,'draft-hold-not-confirmed');
    expect(r.result).toMatchObject({pr:7,observed:{isDraft:true,holdLabel:true,marker:true,state:'CLOSED'}});
    expect(r.result.detail).toContain('CLOSED');
    expect(r.result.draftHold).not.toBe(true);
    expect(r.calls).toContainEqual(['closed',7]);
  });
  it('OPDW33b closing before the marker write stops every subsequent PR write', () => {
    const r=fixture({closeBeforeMarker:true}).run();
    refused(r,'draft-hold-not-confirmed');
    expect(r.result.detail).toContain('PR is not open');
    expect(r.result).toMatchObject({pr:7,observed:{state:'CLOSED'}});
    const closed=r.calls.findIndex(c=>c[0]==='closed');
    expect(closed).toBeGreaterThan(-1);
    expect(writes({...r,calls:r.calls.slice(closed+1)})).toEqual([]);
  });
  it.each(['MERGED',null,'unknown',42])('OPDW33c invalid final PR state %j refuses', finalState => {
    const r=fixture({finalState}).run();
    refused(r,'draft-hold-not-confirmed');
    expect(r.result.pr).toBe(7); expect(r.result.draftHold).not.toBe(true);
  });
  it('OPDW34 a head moved after the park-label write refuses the final confirmation', () => {
    const r=fixture({moveHeadAfterPark:true}).run();
    refused(r,'draft-hold-not-confirmed');
    expect(r.result).toMatchObject({pr:7,observed:{isDraft:true,holdLabel:true,marker:true,state:'OPEN'}});
    expect(r.result.detail).toContain(`head moved to ${'b'.repeat(40)} after the last checked write; admitted head was ${sha}`);
    expect(r.result.draftHold).not.toBe(true);
  });
  it.each([null,'','not-an-oid'])('OPDW34b missing or malformed final head %j refuses', finalHead => {
    const r=fixture({finalHead}).run();
    refused(r,'draft-hold-not-confirmed');
    expect(r.result.pr).toBe(7); expect(r.result.draftHold).not.toBe(true);
  });
});

describe('OPDW real held-draft producer CLI', () => {
  it('OPDW1/19 requests draft + label, confirms marker then final state before success', () => {
    const r=fixture().run(); expect(r.status,r.stderr).toBe(0);
    expect(r.result).toMatchObject({reason:'parked',pr:7,draft:true,draftHold:true,held:true,reviewLabelApplied:true});
    expect(creates(r)).toHaveLength(1); expect(creates(r)[0]).toEqual(expect.arrayContaining(['--draft','--label',hold]));
    const calls=ghCalls(r); expect(calls.at(-1)).toEqual(['pr','view','7','--json','isDraft,labels,comments,state,headRefOid']);
    expect(calls.findIndex(a=>a[1]==='comment')).toBeLessThan(calls.findIndex(a=>a.includes('review:pending')));
    expect(calls.flat()).not.toContain('ready-to-merge');
  });
  it.each([[['--draft']],[['--draft','--label-on-green']],[['--draft','--no-wait']]])('OPDW6 direct non-park refused %j', flags => {
    const r=fixture().run(flags); refused(r,'draft-needs-park');expect(writes(r)).toEqual([]);expect(ghCalls(r)).toEqual([]);
  });
  it('OPDW7 contradictory flags refuse before external IO',()=>{const r=fixture().run(['--draft','--no-draft','--park=review:pending']);refused(r,'draft-conflict');expect(writes(r)).toEqual([]);expect(ghCalls(r)).toEqual([]);});
  it('OPDW2e unavailable label prevents create',()=>{const r=fixture({labelUnavailable:true}).run();refused(r,'draft-hold-label-unavailable');expect(creates(r)).toEqual([]);});
  it.each([['markerFails','draft-park-unconfirmed'],['untrusted','draft-park-unconfirmed'],['finalFails','draft-hold-not-confirmed'],['finalReady','draft-hold-not-confirmed'],['finalMissingHold','draft-hold-not-confirmed']])('OPDW3/4/16/17 %s', (flag,reason)=>{
    const r=fixture({[flag]:true}).run();refused(r,reason);expect(r.result.pr).toBe(7);expect(r.result.observed).toBeTypeOf('object');
    if(flag==='finalReady')expect(r.result.observed.isDraft).toBe(false);
    if(flag==='finalMissingHold')expect(r.result.observed.holdLabel).toBe(false);
    if(flag==='finalFails')expect(r.result.observed.stale).toBe(true);
  });
  it('OPDW16b unread fields stay unknown after a labels-only read',()=>{const r=fixture({commentsFail:true}).run();refused(r,'draft-park-unconfirmed');expect(r.result.observed).toEqual({isDraft:'unknown',holdLabel:true,marker:'unknown',stale:true});});
  it('a draft read with an unreadable comment account fails: refused, and nothing is lifted',()=>{
    const marker={id:'IC_unread_account',body:'<!-- operator-park -->',author:{login:'fixture-operator'}};
    const r=fixture({rows:[row()],labels:[hold],comments:[marker]}).run();
    expect(ghCalls(r).some(a=>a[1]==='graphql')).toBe(true);
    expect(r.status,r.stderr).toBe(3);
    expect(r.result.observed).toMatchObject({stale:true});
    expect(ghCalls(r).filter(a=>['ready','merge','comment'].includes(a[1]))).toEqual([]);
  });
  it.each([760299,1])('counts the operator park by the looked-up account (%s)',accountId=>{
    const marker={id:'IC_park_resolved',body:'<!-- operator-park -->',author:{login:'fixture-operator'}};
    const r=fixture({rows:[row()],labels:[hold],comments:[marker],accountId,untrusted:true}).run();
    expect(ghCalls(r).some(a=>a.some(arg=>arg.includes('nodes(ids:')))).toBe(true);
    expect(r.result.observed.marker).toBe(accountId===760299);
    expect(r.status,JSON.stringify(r.result)).toBe(accountId===760299?0:3);
  });
  it('OPDW16 no successful read reports unknown',()=>{const r=fixture({viewFails:true}).run();refused(r,'draft-hold-not-confirmed');expect(r.result.observed).toBe('unknown');});
  it('OPDW18 park label failure still reports a confirmed held draft',()=>{const r=fixture({parkFails:true}).run();expect(r.status).toBe(0);expect(classifySubmit(r)).toMatchObject({outcome:'opened',labelStep:'missing',draft:true,draftHold:true});});
  it('OPDW9 existing ready refuses without push, label, comment, body or admission writes',()=>{const r=fixture({rows:[row(9,{isDraft:false})]}).run();refused(r,'draft-existing-ready');expect(r.result.pr).toBe(9);expect(writes(r)).toEqual([]);});
  it.each([row(7,{isDraft:null}),row(7,{isDraft:'false'}),{number:7,state:'OPEN'},{number:7,isDraft:true}])('OPDW9b unreadable existing row %j', entry=>{const r=fixture({rows:[entry]}).run();refused(r,'draft-existing-unreadable');expect(writes(r)).toEqual([]);});
  it('OPDW10 existing held draft is idempotent',()=>{const r=fixture({rows:[row()],labels:[hold],comments:[trusted]}).run();expect(r.status,r.stderr).toBe(0);expect(creates(r)).toEqual([]);expect(ghCalls(r).filter(a=>a[1]==='comment')).toEqual([]);});
  it('OPDW11 retry after a failed marker repairs without another create',()=>{
    const f=fixture({markerFails:true});refused(f.run(),'draft-park-unconfirmed');writeFileSync(join(f.dir,'config.json'),'{}');const r=f.run();expect(r.status,r.stderr).toBe(0);expect(creates(r)).toHaveLength(1);
  });
  it('OPDW12/25c possible server create is reconciled once',()=>{const r=fixture({createError:'secondary rate limit'}).run();expect(r.status,r.stderr).toBe(0);expect(creates(r)).toHaveLength(1);expect(ghCalls(r)).toContainEqual(['pr','list','--head','lane/held-fixture','--state','all','--json','number,isDraft,state']);});
  it.each(['bad request','HTTP 502 Bad Gateway','secondary rate limit'])('OPDW20/23/24 create failure is terminal with fallback armed: %s',createError=>{const r=fixture({createError,created:false}).run(['--draft','--park=review:pending','--fallback-git']);refused(r,'draft-create-failed');expect(creates(r)).toHaveLength(1);expect(r.result.resumeHandle).toBeUndefined();expect(r.calls.some(c=>c[0]==='git'&&c[1].includes('merge'))).toBe(false);});
  it('OPDW21b server-created then closed is reported truthfully',()=>{const r=fixture({createError:'502',closedAfterCreate:true}).run();refused(r,'draft-create-failed');expect(r.result.detail).toMatch(/no open PR observed/);expect(r.result.detail).toMatch(/may have been created by this attempt/);expect(r.result.detail).toContain('7');});
  it('OPDW22 ambiguous open PRs refuse without writes',()=>{const r=fixture({rows:[row(8),row(7)]}).run();refused(r,'draft-ambiguous');expect(writes(r)).toEqual([]);});
  it('OPDW22b historical PRs never hide the one open PR',()=>{const r=fixture({rows:[row(8,{state:'CLOSED'}),row(9,{state:'MERGED'}),row(7)],labels:[hold],comments:[trusted]}).run();expect(r.status,r.stderr).toBe(0);expect(r.result.pr).toBe(7);expect(creates(r)).toEqual([]);});
  it('OPDW26 missing create label is immediately repaired',()=>{const r=fixture({missingHold:true}).run();expect(r.status,r.stderr).toBe(0);expect(ghCalls(r)).toContainEqual(['pr','edit','7','--add-label',hold]);});
  it('OPDW26b failed repair reports an unheld PR',()=>{const r=fixture({missingHold:true,holdAddFails:true}).run();refused(r,'draft-hold-not-confirmed');expect(r.result).toMatchObject({pr:7,observed:{holdLabel:false}});expect(r.result.detail).toMatch(/UNHELD/);});
  it.each(['','garbage','https://example.invalid/pull/0','https://example.invalid/pull/abc'])('OPDW30 invalid create output %j reconciles without fallthrough',output=>{const r=fixture({output,created:false}).run();refused(r,'draft-create-failed');expect(creates(r)).toHaveLength(1);});
  it('OPDW30b invalid output reconciles an observed server-created draft',()=>{const r=fixture({output:''}).run();expect(r.status,r.stderr).toBe(0);expect(r.result.draftHold).toBe(true);expect(creates(r)).toHaveLength(1);});
  it.each([[[{status:'completed',conclusion:'success'}]], [[{status:'completed',conclusion:'failure'}]]])('OPDW31/31b already checked head refuses %j',checks=>{const r=fixture({checks}).run();refused(r,'draft-head-checked');expect(writes(r)).toEqual([]);});
  it('OPDW31c failed checks read refuses before writes',()=>{const r=fixture({checkReadFails:true}).run();refused(r,'draft-head-checks-unknown');expect(writes(r)).toEqual([]);});
  it('OPDW31d non-pending commit status refuses',()=>{const r=fixture({statuses:[{state:'success'}]}).run();refused(r,'draft-head-checked');expect(writes(r)).toEqual([]);});
  it('OPDW31e failed existing read refuses before writes',()=>{const r=fixture({listFails:true}).run();refused(r,'draft-create-uncertain');expect(writes(r)).toEqual([]);});
  it('OPDW14/7b ordinary park and no-draft control retain ready create behavior',()=>{const r=fixture().run(['--park=review:pending','--no-draft']);expect(r.status,r.stderr).toBe(0);expect(creates(r)[0]).not.toContain('--draft');expect(creates(r)[0]).not.toContain('--label');expect(r.result.draftHold).toBeUndefined();});
});


describe('OPDW8/27 CLI adapter through engine and real producer', () => {
  it.each([['opened',{}],['object',{markerFails:true}],['unknown',{viewFails:true}]])('OPDW27/27b envelope carries %s evidence',async (kind, config)=>{
    const f=fixture(config), bodyFile=join(f.dir,'body.md');writeFileSync(bodyFile,'Describe the fixture change.');
    const declaration=openPrOperation({parkLabels:['review:pending']});
    const registry=createRegistry();registry.register(declaration);
    vi.useFakeTimers();vi.setSystemTime(1800000000000);
    try {
      const run=await runOperationCli({declaration,registry,store:createMemoryRunStore(),newRunId:()=> 'held-fixture-run',
        argv:['--json','--draft','--ref=lane/held-fixture','--mode=park',`--bodyFile=${bodyFile}`,`--sha=${sha}`,'--title=docs: fixture change'],
        sinks:createOpenPrSinks({run:({argv})=>{expect(argv).toContain('--draft');return classifySubmit(f.run(argv));}})});
      const payload=JSON.parse(run.lines.join('\n'));
      const result=payload.findings.submit.effects[0].result;
      if(kind==='opened')expect(result).toMatchObject({outcome:'opened',draft:true,draftHold:true,pr:7});
      else expect(result).toMatchObject({outcome:'refused',observed:kind==='unknown'?'unknown':expect.objectContaining({holdLabel:true})});
    } finally {vi.useRealTimers();}
  });
});


describe('OPDW5 promotion consumers at every GH boundary',()=>{
  it.each(['unchecked','pending'])('OPDW5a %s stays draft through the unheld window and its repair',consumerState=>{
    const r=fixture({consumerState,consumerAct:true,missingHold:true}).run();expect(r.status,r.stderr).toBe(0);
    const boundaries=r.calls.filter(c=>c[0]==='boundary');expect(boundaries.length).toBeGreaterThan(3);
    for(const [,proofs] of boundaries)expect(proofs.map(p=>p.promoted)).toEqual([false,false]);
  });
  it.each(['green','red'])('OPDW5b/c %s completing after admission exposes the accepted promotion window',consumerState=>{
    const r=fixture({consumerState,consumerAct:true,missingHold:true}).run();refused(r,'draft-hold-not-confirmed');
    expect(r.result.observed.isDraft).toBe(false);
    const proofs=r.calls.filter(c=>c[0]==='boundary').flatMap(c=>c[1]);
    expect(proofs).toContainEqual(expect.objectContaining({consumer:'loop',promoted:true}));
    expect(proofs).toContainEqual(expect.objectContaining({consumer:'tick',promoted:true}));
  });
  it.each(['green','red'])('OPDW5b/c repair can win the %s window before a consumer acts',consumerState=>{
    const r=fixture({consumerState,consumerAct:false,missingHold:true,createError:'create metadata label failed'}).run();expect(r.status,r.stderr).toBe(0);
    expect(r.result.draftHold).toBe(true);
    expect(r.calls.filter(c=>c[0]==='boundary').at(-1)[1].map(p=>p.promoted)).toEqual([false,false]);
  });
  it.each([[[hold],[]],[[],[{...trusted,viewerDidAuthor:true}]]])('OPDW13 label or marker independently stops both consumers', (labels,comments)=>{
    const r=fixture({consumerState:'green',consumerAct:true,rows:[row()],labels,comments}).run();expect(r.status,r.stderr).toBe(0);
    for(const [,proofs] of r.calls.filter(c=>c[0]==='boundary'))expect(proofs.map(p=>p.promoted)).toEqual([false,false]);
  });
});

it('OPDW16 oversized comment evidence refuses with an operator fallback',()=>{
  const comments=Array.from({length:100},(_,i)=>({body:'ordinary '+i,author:{login:'fixture-operator', type:'User', id:760299}}));
  const r=fixture({rows:[row()],labels:[hold],comments}).run();refused(r,'draft-park-unconfirmed');
  expect(r.result.detail).toMatch(/page cap|full thread/);expect(r.result.detail).toMatch(/inspect/);
});

it('OPDW10b a moved PR head stops the marker write inside the lock',()=>{
  const r=fixture({headMoved:true}).run();refused(r,'draft-hold-not-confirmed');
  expect(ghCalls(r).filter(a=>a[1]==='comment')).toEqual([]);
  expect(r.result.detail).toContain('head moved');expect(r.calls).toContainEqual(['lock']);expect(r.calls).toContainEqual(['unlock']);
});
it('OPDW8 dry-run reports the planned held create without claiming a hold',()=>{
  const r=fixture().run(['--draft','--park=review:pending','--dry-run']);expect(r.status,r.stderr).toBe(0);
  expect(r.result.plan.some(line=>line.includes('--draft --label '+hold))).toBe(true);
  expect(r.result.draftHold).toBeUndefined();expect(writes(r)).toEqual([]);
});


describe('exact-head admission after publication', () => {
  it('unpublished head is pushed before exact-head check admission', () => {
    const r = fixture({unpublished:true}).run();
    expect(r.status, JSON.stringify(r.result)).toBe(0);
    expect(r.result).toMatchObject({reason:'parked',draft:true,draftHold:true,pr:7});
    const push = r.calls.findIndex(c => c[0]==='git' && c[1][0]==='push');
    const admission = r.calls.findIndex(c => c[0]==='admission');
    const checked = r.calls.flatMap((c,i) => c[0]==='published-commit-read' ? [i] : []);
    expect(push).toBeGreaterThan(-1);
    expect(checked).toHaveLength(4); // Both endpoints after push, and both again at the create boundary.
    expect(checked.every(i => i > push)).toBe(true);
    expect(checked[1]).toBeLessThan(admission);
    const create = r.calls.findIndex(c => c[0]==='gh' && c[1][0]==='pr' && c[1][1]==='create');
    expect(checked[2]).toBeGreaterThan(admission);
    expect(checked[3]).toBeLessThan(create);
    expect(creates(r)).toHaveLength(1);
    expect(ghCalls(r).filter(a => a[0]==='api' && a[1].includes('/commits/')).every(a => a[1].includes('/'+sha+'/'))).toBe(true);
  });
  it('an unavailable commit after publication still refuses before PR admission or creation', () => {
    const r = fixture({unpublished:true,commitStillUnavailable:true}).run();
    refused(r,'draft-head-checks-unknown');
    expect(writes(r)).toEqual([['git',['push','origin',sha+':refs/heads/lane/held-fixture']]]);
    expect(r.calls.filter(c => c[0]==='unpublished-commit-read')).toHaveLength(2);
  });
  it('an unrelated 422 refuses before publication', () => {
    const r = fixture({unpublished:true,unpublishedError:checkRunsNegativeControls.unrelatedValidation}).run();
    refused(r,'draft-head-checks-unknown');
    expect(writes(r)).toEqual([]);
  });
  it('retains the legacy pre-publication 404 deferral', () => {
    const r = fixture({unpublished:true,unpublishedError:checkRunsNegativeControls.legacyNotFound}).run();
    expect(r.status,r.stderr).toBe(0);
    expect(r.result.draftHold).toBe(true);
    expect(creates(r)).toHaveLength(1);
  });
  it.each([{signal:'SIGTERM'},{status:null},{status:0}])('missing-commit stderr cannot defer an interrupted or indeterminate child: %j', unpublishedFailure => {
    const r = fixture({unpublished:true,unpublishedFailure}).run();
    refused(r,'draft-head-checks-unknown');
    expect(writes(r)).toEqual([]);
  });
});

describe('held-draft body guard wiring on reused PRs', () => {
  const reused = {rows:[row()],labels:[hold],comments:[trusted],bodyChanges:true};
  const bodyEdits = r => ghCalls(r).filter(a => a[1] === 'edit' && a.includes('--body'));
  it('edits a changed size-admission body while the reused draft is still valid', () => {
    const r = fixture(reused).run();
    expect(r.status,r.stderr).toBe(0);
    expect(bodyEdits(r)).toHaveLength(1);
    expect(bodyEdits(r)[0].at(-1)).toContain('Size admission note.');
    expect(creates(r)).toEqual([]);
  });
  it.each(['closed','ready','moved'])('refuses a reused PR %s before the size-admission body edit', beforeBodyEdit => {
    const r = fixture({...reused,beforeBodyEdit}).run();
    refused(r,'draft-hold-not-confirmed');
    expect(r.result.detail).toContain('pre-write state refused');
    expect(r.calls).toContainEqual(['state-changed',beforeBodyEdit]);
    expect(bodyEdits(r)).toEqual([]);
  });
  it.each(['bodyReadFails','bodyEditFails'])('makes %s terminal instead of swallowing body IO failure', flag => {
    const r = fixture({...reused,[flag]:true}).run();
    refused(r,'draft-create-uncertain');
    expect(r.result.detail).toContain('body IO failed:');
    expect(bodyEdits(r)).toHaveLength(flag === 'bodyReadFails' ? 0 : 1);
    expect(ghCalls(r).filter(a => a.includes('--add-label'))).toEqual([]);
  });
});

describe('held-draft park-label guard call sites', () => {
  const parkAdds = r => ghCalls(r).filter(a => a[1] === 'edit' && a.includes('review:pending'));
  it.each(['closed','ready','moved'])('refuses %s after the marker before provisioning the park label', afterMarker => {
    const r = fixture({afterMarker}).run();
    refused(r,'draft-hold-not-confirmed');
    expect(r.calls).toContainEqual(['state-changed',afterMarker]);
    expect(ghCalls(r).filter(a => a[0] === 'label' && a[2] === 'review:pending')).toEqual([]);
    expect(parkAdds(r)).toEqual([]);
  });
  it.each(['closed','ready','moved'])('refuses %s during park-label provisioning before the first add', afterParkEnsure => {
    const r = fixture({afterParkEnsure}).run();
    refused(r,'draft-hold-not-confirmed');
    expect(r.calls).toContainEqual(['state-changed',afterParkEnsure]);
    expect(parkAdds(r)).toEqual([]);
  });
  it.each(['closed','ready','moved'])('rechecks %s after a failed park-label add before retrying', afterFirstParkFailure => {
    const r = fixture({afterFirstParkFailure}).run();
    refused(r,'draft-hold-not-confirmed');
    expect(r.calls).toContainEqual(['state-changed',afterFirstParkFailure]);
    expect(parkAdds(r)).toHaveLength(1);
  });
});
