// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import * as cp from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as guard from '../../lib/daemon-host-guard.mjs';
import { keepAliveScript } from '../../lib/test-keepalive.mjs';
import { ghThrottleLockRoot, ghThrottleLogPath } from '../../lib/gh-throttle.mjs';
import { ghExecOptions } from '../../lib/gh-throttle-holders.mjs';
import { sharedRunsDir } from '../run-store.mjs';
import { resolveCallsDir } from '../call-log-store.mjs';
import routingPolicy from '../../lib/dispatch-routing-policy.json';
import capacityPolicy from '../../settings/provider-capacity.json';
import reviewPolicy from '../../lib/review-policy.contract.json';
import precedentSeeds from '../../review-precedents.seeds.json';
import sweptRepos from '../../lib/swept-repos.json';
import cardBatchPolicy from '../../lib/card-batch-policy.json';
import workerResultSchema from '../../../schemas/worker-result.v1.json';
import { collectHostGateDryrun, hostGateDryrunOperation, finishHostGateDryrun, prepareHostGateDryrun } from '../daemon-host-gate-dryrun.mjs';
import { findRawPushes } from '../../lib/push-gate-lint.mjs';
import pushGateAllowlist from '../../push-gate-allowlist.json';

vi.mock('node:child_process', async original => ({ ...await original() }));
vi.mock('node:fs', async original => ({ ...await original() }));
const realExec = (await vi.importActual('node:child_process')).execFileSync;
const ME = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const SHA = 'a'.repeat(40), NOW = 1_800_000_000_000;
const roots = [];
const error = (status, stdout = '', stderr = '') => Object.assign(new Error(stderr || 'fixture failure'), { status, stdout, stderr });
const b64 = text => Buffer.from(text).toString('base64');
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); roots.splice(0).forEach(root => fs.rmSync(root, { recursive: true, force: true })); });
function temp() { const root = fs.mkdtempSync(path.join(tmpdir(), 'host-dryrun-')); roots.push(root); return root; }
// Frozen legacy contract fixture; no import or discovery of a live pinned clone.
function pinned(host = 'studio') {
  return {
    getThisHost: () => host,
    async readOwnerRemote({ ghApi }) {
      await ghApi('repos/web-everything/web-everything/git/ref/heads/daemon-host-owner');
      const reply = await ghApi('repos/web-everything/web-everything/contents/host?ref=daemon-host-owner');
      const owner = Buffer.from(reply.body.content, 'base64').toString().trim();
      return !owner ? { status: 'unset' } : /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(owner)
        ? { status: 'ok', owner } : { status: 'error' };
    },
    decideHostRole: ({ thisHost, owner }) => owner === thisHost
      ? { role: 'active', reason: 'fresh-owner-is-this-host' }
      : { role: 'standby', reason: owner === '' ? 'owner-unset' : owner == null ? 'start-requires-fresh-read' : 'owner-is-other-host' },
  };
}
function fixture(options = {}) {
  const root = temp(), home = path.join(root, 'home'), repoRoot = path.join(root, 'repo');
  const agents = path.join(home, 'Library', 'LaunchAgents');
  fs.mkdirSync(agents, { recursive: true }); fs.mkdirSync(path.join(home, '.claude')); fs.mkdirSync(repoRoot);
  if (!options.unprovisioned) fs.writeFileSync(path.join(home, '.claude/host-id'), ME + '\n', { mode: 0o600 });
  const specs = options.specs ?? [{ label: 'com.we.children', pid: 10, children: '11\n12\n' }, { label: 'com.we.alone', pid: 20, children: '' }];
  specs.forEach((s, i) => fs.writeFileSync(path.join(agents, s.file ?? `gate-${i}.plist`), s.binary ? Buffer.from('bplist00') : '<plist/>'));
  const env = { HOME: home, PATH: '', WE_GH_THROTTLE_LOCK_ROOT: path.join(root, 'gh') };
  const ledgerPath = ghThrottleLogPath(ghThrottleLockRoot(undefined, env));
  fs.mkdirSync(path.dirname(ledgerPath), { recursive: true }); fs.writeFileSync(ledgerPath, '');
  const body = { type: 'file', encoding: 'base64', content: b64(options.record ?? 'studio\n'), sha: SHA, ...options.body };
  const calls = [], psReads = new Map();
  vi.spyOn(cp, 'execFileSync').mockImplementation((tool, args, opts) => {
    if (tool !== 'scutil') throw new Error(`unexpected main subprocess ${tool}`);
    if (options.scutilError) throw options.scutilError;
    expect(opts).toMatchObject({ maxBuffer: 1048576, killSignal: 'SIGKILL' });
    return options.hostName ?? 'studio';
  });
  const io = { fs, path, guard, home, repoRoot, env, uid: 501, now: () => NOW, nonce: () => 'fixture-nonce',
    slug: 'web-everything/web-everything', ledgerPath: () => ledgerPath, loadPinned: async () => pinned(options.pinnedHost), warnings: [],
    exec(tool, args, opts) {
      calls.push({ tool, args, opts });
      const override = options.exec?.(tool, args, opts, { ledgerPath, home, repoRoot });
      if (override !== undefined) return override;
      if (tool === 'git') return args.includes('--porcelain') ? '' : SHA;
      if (tool === 'gh') { if (options.ghError) throw options.ghError; return options.ghRaw ?? JSON.stringify(body); }
      if (tool === 'plutil') {
        const s = specs.find((s, i) => path.basename(args.at(-1)) === (s.file ?? `gate-${i}.plist`));
        const key = args[1];
        if (s.plistError) throw s.plistError;
        if (key === 'Label') { if (s.noLabel) throw error(1, '', 'No value at that key path or invalid key path: Label\n'); return s.label; }
        if (s.noArgs) throw error(1, '', 'No value at that key path or invalid key path: ProgramArguments\n');
        return JSON.stringify(s.args ?? ['/usr/bin/node', '/fixture/daemon-host-gate.mjs']);
      }
      const s = specs.find(s => tool === 'launchctl' ? args.at(-1).endsWith('/' + s.label) : String(s.pid) === args.at(-1));
      if (!s) throw new Error(`unexpected ${tool} ${args}`);
      if (tool === 'launchctl') { if (s.launchError) throw s.launchError; return s.launchOutput ?? (s.pid ? `state = running\n\tpid = ${s.pid}\n` : 'state = waiting\n'); }
      if (tool === 'pgrep') { if (s.pgrepError) throw s.pgrepError; if (!s.children) throw error(1); return s.children; }
      if (tool === 'ps') {
        const index = psReads.get(s.pid) ?? 0; psReads.set(s.pid, index + 1);
        const out = s.ps?.[index]; if (out instanceof Error) throw out;
        return out ?? `${s.pid} 1 Thu Nov 26 10:59:00 2026\n`;
      }
      throw new Error(`unexpected subprocess ${tool}`);
    },
  };
  return { io, root, home, agents, repoRoot, ledgerPath, calls, specs, run: extra => collectHostGateDryrun(io, extra) };
}
function decisions(report, column = 'main') { return report.gates.map(g => g.live[column].decision); }
function kinds(report) { return report.errors.map(e => e.kind); }
function snapshot(root) {
  const out = {};
  function visit(dir) { for (const name of fs.readdirSync(dir).sort()) { const file = path.join(dir, name), s = fs.lstatSync(file); if (s.isDirectory()) visit(file); else out[path.relative(root, file)] = [s.mode, s.isSymbolicLink() ? fs.readlinkSync(file) : fs.readFileSync(file).toString('base64')]; } }
  visit(root); return out;
}

// The real entrypoint loads normally. Runtime data paths and host IO are injected
// before import; executable source reads stay real for both Node and source digests.
function entrypoint(options = {}) {
  const sourceRoot = fileURLToPath(new URL('../../../', import.meta.url));
  const f = fixture({ ...options, specs: [{ label: 'com.we.fixture' }] }), bin = path.join(f.root, 'bin'), audit = path.join(f.root, 'audit.jsonl');
  fs.mkdirSync(bin); fs.mkdirSync(path.join(f.repoRoot, '.git'));
  fs.writeFileSync(path.join(f.repoRoot, 'package.json'), '{"type":"module"}');
  fs.mkdirSync(path.join(f.repoRoot, 'scripts/operations'), { recursive: true });
  for (const [file, value] of Object.entries({ 'lib/dispatch-routing-policy.json': routingPolicy, 'settings/provider-capacity.json': capacityPolicy,
    'lib/review-policy.contract.json': reviewPolicy, 'review-precedents.seeds.json': precedentSeeds, 'lib/swept-repos.json': sweptRepos, 'lib/card-batch-policy.json': cardBatchPolicy })) {
    const target = path.join(f.repoRoot, 'scripts', file); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, JSON.stringify(value));
  }
  fs.writeFileSync(path.join(f.repoRoot, 'fixture.txt'), 'repository fixture');
  fs.mkdirSync(path.join(f.repoRoot, 'schemas')); fs.writeFileSync(path.join(f.repoRoot, 'schemas/worker-result.v1.json'), JSON.stringify(workerResultSchema));
  fs.writeFileSync(path.join(f.repoRoot, '.git/FETCH_HEAD'), 'fixture-fetch');
  fs.writeFileSync(path.join(f.repoRoot, '.git/operation-runner-freshness.json'), JSON.stringify({ remote: 'fixture-origin', ref: SHA, time: 1 }));
  const pinnedFile = path.join(f.home, 'workspace/.daemon-host-gate/scripts/lib/daemon-host-guard.mjs');
  fs.mkdirSync(path.dirname(pinnedFile), { recursive: true });
  fs.writeFileSync(pinnedFile, `const legacy=(${pinned.toString()})('studio'); export const {getThisHost,readOwnerRemote,decideHostRole}=legacy;`);
  fs.writeFileSync(path.join(f.home, 'workspace/.daemon-host-gate/package.json'), '{"type":"module"}');
  const tool = `#!${process.execPath}
import fs from 'node:fs'; import path from 'node:path';
const args=process.argv.slice(2),name=path.basename(process.argv[1]),root=process.env.FIXTURE_REPO;
fs.appendFileSync(process.env.FIXTURE_AUDIT,JSON.stringify({name,args,env:{GH_CALLER:process.env.GH_CALLER,WE_GH_JSON_RETRIES:process.env.WE_GH_JSON_RETRIES,WE_GH_THROTTLE_RETRY_MAX_ATTEMPTS:process.env.WE_GH_THROTTLE_RETRY_MAX_ATTEMPTS}})+'\\n');
if(name==='git') {if(args.includes('fetch')) throw Error('unexpected fetch');
 if(args.includes('--show-toplevel')) console.log(root); else if(args.includes('--absolute-git-dir')) console.log(root+'/.git');
 else if(args.includes('--count')) console.log('3'); else if(args.includes('--porcelain')) {} else if(args.includes('get-url')) console.log('fixture-origin'); else console.log('${SHA}');
} else if(name==='plutil') {if(args[1]==='Label') console.log('com.we.fixture');else console.log(JSON.stringify(['node','/fixture/daemon-host-gate.mjs']));
} else if(name==='launchctl') console.log('state = waiting'); else if(name==='scutil') console.log('studio');
else throw Error('unexpected process '+name);
`;
  fs.writeFileSync(path.join(bin, 'package.json'), '{"type":"module"}');
  for (const name of ['git', 'plutil', 'launchctl', 'scutil', 'ps', 'pgrep', 'gh']) fs.writeFileSync(path.join(bin, name), tool, { mode: 0o700 });
  const preload = path.join(f.root, 'preload.mjs');
  fs.writeFileSync(preload, `import cp from 'node:child_process'; import fs from 'node:fs'; import url from 'node:url'; import os from 'node:os'; import {syncBuiltinESMExports} from 'node:module';
const exec=cp.execFileSync; Date.now=()=>${NOW};
process.getuid=()=>Number(process.env.FIXTURE_UID); os.homedir=()=>process.env.HOME; os.hostname=()=> 'fixture-host';
os.userInfo=()=>({username:'fixture',uid:process.getuid(),gid:process.getuid(),homedir:process.env.HOME,shell:'/fixture/shell'});
Error.prototype.toJSON=function(){return {message:this.message,stack:this.stack};};
const toPath=url.fileURLToPath,read=fs.readFileSync,write=fs.writeSync;
const sourceRoot=${JSON.stringify(sourceRoot)},fixtureRoot=process.env.FIXTURE_REPO;
const localPath=p=>{const value=p instanceof URL?toPath(p):p;return typeof value==='string'&&value.startsWith(sourceRoot)?fixtureRoot+'/'+value.slice(sourceRoot.length):p;};
url.fileURLToPath=(...args)=>localPath(toPath(...args));
fs.readFileSync=(p,...args)=>{const value=p instanceof URL?toPath(p):p;return read(typeof value==='string'&&(/\\.(?:mjs|cjs|js)$/.test(value)||value.includes('/node_modules/'))?p:localPath(p),...args);};
let freshnessThrown=false;
fs.writeSync=(fd,...args)=>{if(fd===2&&process.env.FIXTURE_FAULT==='freshness'&&!freshnessThrown){freshnessThrown=true;throw Error('injected freshness exception');}return write(fd,...args);};
cp.execFileSync=(name,args,opts)=>{if(name!=='gh')return exec(name,args,opts);
fs.appendFileSync(process.env.FIXTURE_AUDIT,JSON.stringify({name,args,opts})+'\\n');
if(process.env.FIXTURE_FAULT==='timeout')throw Object.assign(Error('timeout'),{code:'ETIMEDOUT',signal:'SIGKILL'});
if(process.env.FIXTURE_FAULT==='status')throw Object.assign(Error('HTTP 403'),{status:1,stderr:'HTTP 403'});
if(process.env.FIXTURE_FAULT==='exec')throw Object.assign(Error('exec failed'),{code:'ENOENT'});
if(process.env.FIXTURE_FAULT==='body')return 'not json';
return JSON.stringify({type:'file',encoding:'base64',sha:'${SHA}',content:'${b64('studio\n')}'});};
process.kill=()=>{fs.appendFileSync(process.env.FIXTURE_AUDIT,'{"signal":true}\\n');throw Error('operation initiated a signal');}; syncBuiltinESMExports();
${options.unintendedWrite ? "fs.writeFileSync(process.env.FIXTURE_REPO+'/unexpected.json','{}');" : ''}`);
  const before = { repo: snapshot(f.repoRoot), home: snapshot(f.home) };
  const runUrl = new URL('../run.mjs', import.meta.url).href;
  const launch = `process.argv=[process.execPath,${JSON.stringify(path.join(f.repoRoot, 'scripts/operations/run.mjs'))},'daemon-host-gate-dryrun','--json'];await import(${JSON.stringify(runUrl)});`;
  const result = cp.spawnSync(process.execPath, ['--import', preload, '--input-type=module', '-e', launch], {
    cwd: f.root, encoding: 'utf8', timeout: 15000, maxBuffer: 1048576,
    env: { HOME: f.home, TMPDIR: f.root, PATH: bin, FIXTURE_REPO: f.repoRoot, FIXTURE_UID: String(fs.statSync(f.home).uid), FIXTURE_AUDIT: audit, FIXTURE_FAULT: options.freshnessException ? 'freshness' : options.fault ?? '',
      LANE_POOL_ROOT: path.join(f.root, 'lanes'), WE_COORDINATION_ROOT: path.join(f.root, 'coord'), WE_SHARED_RUNS_DIR: path.join(f.root, 'runs'),
      OPERATION_CALLS_DIR: path.join(f.root, 'calls'), WE_GH_THROTTLE_LOCK_ROOT: path.dirname(f.ledgerPath) },
  });
  expect(result.error, result.stderr).toBeUndefined();
  const after = { repo: snapshot(f.repoRoot), home: snapshot(f.home) };
  return { ...f, result, before, after, audit: fs.existsSync(audit) ? fs.readFileSync(audit, 'utf8').trim().split('\n').map(line => JSON.parse(line)) : [] };
}

describe('decisions and precedence', () => {
  it('with the live bare studio record and a valid host-id, main code reports revoke-possible for a gate with children and standby for a gate without, and names the fix', async () => {
    const f = fixture(), r = await f.run();
    expect(r.complete).toBe(true); expect(decisions(r)).toEqual(['revoke-possible', 'standby']);
    expect(r.gates[0].live.main.reason).toBe('owner-alias-ambiguous');
    expect(r.fix).toEqual([{ form: 'bindings', bytesB64: b64(`studio\nstudio=${ME}`), requiresProvisioning: false, note: expect.any(String) }]);
    expect(r.gates[0].candidates[0]).toMatchObject({ form: 'bindings', main: { decision: 'owner' }, pinned: { decision: 'revoke-possible-conditional-600s' } });
  });
  it('exception E2: an active result is owner for a has-children gate', async () => {
    expect(decisions(await fixture({ record: ME }).run())).toEqual(['owner', 'owner']);
  });
  it.each(['studio\n', ME, OTHER, ''])('decision matrix: has-children, no-children and loaded-idle × active/non-active × live, bindings and bare candidates, in both the main and pinned columns (%j)', async record => {
    const f = fixture({ record, specs: [{ label: 'com.we.child', pid: 10, children: '11\n' }, { label: 'com.we.alone', pid: 20 }, { label: 'com.we.idle' }] });
    const r = await f.run({ candidates: 'bindings,uuid' });
    expect(decisions(r)).toEqual(record === ME ? ['owner', 'owner', 'owner'] : ['revoke-possible', 'standby', 'standby']);
    expect(decisions(r, 'pinned')).toEqual(record === 'studio\n' ? ['owner', 'owner', 'owner'] : ['revoke-possible-next-poll', 'standby', 'standby']);
    for (const g of r.gates) {
      expect(g.candidates.map(c => c.main.decision)).toEqual(['owner', 'owner']);
      expect(g.candidates.map(c => c.pinned.decision)).toEqual(g.state === 'has-children'
        ? ['revoke-possible-conditional-600s', 'revoke-possible-next-poll'] : ['standby', 'standby']);
    }
  });
  it('precedence intersections: not-loaded is no-gate under unprovisioned host-id, a gh-* error and pinned-import; vanished/unknown is unknown under an active result; unprovisioned host-id with a has-children gate is main unknown and pinned per matrix', async () => {
    const f = fixture({ unprovisioned: true, ghError: error(1), specs: [{ label: 'com.we.off', launchError: error(113) }] });
    f.io.loadPinned = async () => { throw new Error('missing pinned'); };
    const r = await f.run(); expect(decisions(r)).toEqual(['no-gate']); expect(decisions(r, 'pinned')).toEqual(['no-gate']);
    expect(kinds(r)).toEqual(expect.arrayContaining(['pinned-import', 'gh-exec']));
    const vanished = await fixture({ record: ME, specs: [{ label: 'com.we.gone', pid: 10, ps: [error(1)] }, { label: 'com.we.bad', pid: 20, ps: ['bad'] }] }).run();
    expect(decisions(vanished)).toEqual(['unknown', 'unknown']);
    const unprovisioned = await fixture({ unprovisioned: true }).run();
    expect(decisions(unprovisioned)).toEqual(['unknown', 'unknown']); expect(decisions(unprovisioned, 'pinned')).toEqual(['owner', 'owner']);
  });
});
describe('identity and record content', () => {
  it('pinned comparison uses legacy identity independently of main host-id', async () => {
    const r = await fixture({ pinnedHost: 'elsewhere' }).run(); expect(r.pinnedHost).toBe('elsewhere');
    expect(decisions(r, 'pinned')).toEqual(['revoke-possible-next-poll', 'standby']);
  });
  it('coincident identity: a pinnedHost equal to host-id makes the bare UUID owner on both', async () => {
    const r = await fixture({ pinnedHost: ME }).run({ candidates: 'bindings,uuid' });
    expect(r.gates[0].candidates[1]).toMatchObject({ main: { decision: 'owner' }, pinned: { decision: 'owner' } });
  });
  it('unprovisioned host-id: complete:true, no candidates, null fix bytes', async () => {
    const r = await fixture({ unprovisioned: true }).run(); expect(r).toMatchObject({ complete: true, hostId: { state: 'unprovisioned' } });
    expect(r.gates.every(g => g.candidates.length === 0)).toBe(true); expect(r.fix[0]).toMatchObject({ bytesB64: null, requiresProvisioning: true });
  });
  it.each(['symlink', 'directory', 'mode', 'owner', 'uuid'])('symlink, non-regular file, mode 0644, wrong owner and invalid UUID host-id each give invalid-or-unreadable with no write under HOME (%s)', async kind => {
    const f = fixture(), file = path.join(f.home, '.claude/host-id');
    if (kind === 'symlink') { fs.renameSync(file, file + '.target'); fs.symlinkSync(file + '.target', file); }
    if (kind === 'directory') { fs.unlinkSync(file); fs.mkdirSync(file); }
    if (kind === 'mode') fs.chmodSync(file, 0o644);
    if (kind === 'uuid') fs.writeFileSync(file, 'invalid');
    if (kind === 'owner') { const original = fs.fstatSync; vi.spyOn(fs, 'fstatSync').mockImplementation(fd => Object.assign(original(fd), { uid: Number.MAX_SAFE_INTEGER })); }
    const before = snapshot(f.home), r = await f.run();
    expect(r.hostId.state).toBe('invalid-or-unreadable'); expect(r.complete).toBe(true); expect(snapshot(f.home)).toEqual(before);
    expect(r.gates.every(g => !g.candidates.length)).toBe(true);
  });
  it('a non-ENOENT lstat error is host-id-lookup and complete:false', async () => {
    const f = fixture(); f.io.fs = { ...fs, lstatSync: () => { throw Object.assign(new Error('denied'), { code: 'EACCES' }); } };
    const r = await f.run(); expect(kinds(r)).toContain('host-id-lookup'); expect(r.complete).toBe(false);
  });
  it.each([['', 'owner-unset'], ['bad\0record', 'owner-unreadable'], [OTHER, 'owner-is-other-host'], [`studio\nstudio=${OTHER}`, 'owner-is-other-host']])('record %j yields %s', async (record, reason) => {
    expect((await fixture({ record }).run()).gates[0].live.main.reason).toBe(reason);
  });
  it.each([['studio', null, 'fresh-owner-is-this-host'], ['other', null, 'owner-is-other-host'], ['studio', error(1), 'host-identity-unknown']])('bindings with HostName %s / failure %j gives %s', async (hostName, scutilError, reason) => {
    const r = await fixture({ record: `studio\nstudio=${ME}`, hostName, scutilError }).run(); expect(r.gates[0].live.main.reason).toBe(reason);
  });
});
describe('inventory', () => {
  const idleLayout = (state = 'not running') => [
    'gui/501/com.we.gate = {',
    ...(state ? [`\tstate = ${state}`] : []),
    '\truns = 467',
    '\tlast exit code = 0',
    '\tresource coalition = {',
    '\t\tid = 123',
    '\t\tstate = active',
    '\t}',
    '\tjetsam coalition = {',
    '\t\tid = 456',
    '\t\tstate = active',
    '\t}',
    '\trun interval = 1200 seconds',
    '\tjob state = exited',
    '\tproperties = runatload | inferred program',
    '}',
    '',
  ].join('\n');
  async function expectIdle(launchOutput) {
    const f = fixture({ specs: [{ label: 'com.we.gate', launchOutput }] }), r = await f.run();
    expect(r.complete).toBe(true); expect(kinds(r)).toEqual([]);
    expect(r.gates[0]).toMatchObject({ state: 'loaded-idle', gatePid: null, childCount: null,
      live: { main: { decision: 'standby' }, pinned: { decision: 'owner' } } });
    expect(finishHostGateDryrun({ run: { verdict: r }, code: 0 }).code).toBe(0);
    expect(f.calls.some(call => ['ps', 'pgrep'].includes(call.tool))).toBe(false);
  }
  async function expectAmbiguous(launchOutput) {
    const r = await fixture({ specs: [{ label: 'com.we.gate', launchOutput }] }).run({ candidates: 'bindings,uuid' });
    expect(r.complete).toBe(false);
    expect(r.errors).toContainEqual({ kind: 'launchctl-failed', label: 'com.we.gate', detail: expect.stringContaining('inspect launchctl output manually') });
    expect(r.gates[0]).toMatchObject({ state: 'unknown', gatePid: null, childCount: null,
      live: { main: { decision: 'unknown' }, pinned: { decision: 'unknown' } } });
    expect(r.gates[0].candidates).toHaveLength(2);
    for (const candidate of r.gates[0].candidates) expect(candidate).toMatchObject({ main: { decision: 'unknown' }, pinned: { decision: 'unknown' } });
    expect(finishHostGateDryrun({ run: { verdict: r }, code: 0 }).code).toBe(2);
  }
  it('a loaded periodic job with no PID, one service-level state = not running and coalition state = active lines is loaded-idle', async () => {
    await expectIdle(idleLayout());
  });
  it('the same layout with service-level state = waiting is loaded-idle', async () => {
    await expectIdle(idleLayout('waiting'));
  });
  it('flat output keeps its current meaning with coalition blocks and no outer service block', async () => {
    await expectIdle(idleLayout().split('\n').slice(1, -2).join('\n') + '\n');
  });
  it.each(['other', 'resource coalition extra', 'jetsam coalition extra'])('a state line inside a block other than the two coalition blocks is launchctl-failed (%s)', async block => {
    await expectAmbiguous(idleLayout().replace('resource coalition = {', `${block} = {`));
  });
  it('a state line nested two levels deep is launchctl-failed', async () => {
    await expectAmbiguous(idleLayout().replace('\t\tstate = active', '\t\tjetsam coalition = {\n\t\t\tstate = active\n\t\t}'));
  });
  it('coalition state lines with no service-level state line are launchctl-failed', async () => {
    await expectAmbiguous(idleLayout(''));
  });
  it.each(['waiting', 'not running'])('two service-level state lines with coalition blocks are launchctl-failed (%s)', async state => {
    await expectAmbiguous(idleLayout().replace('\truns = 467', `\tstate = ${state}\n\truns = 467`));
  });
  it('a block-opening state field cannot bypass service-level state validation', async () => {
    await expectAmbiguous('state = waiting\nstate = {\n}\n');
    await expectAmbiguous(idleLayout().replace('\truns = 467', '\tstate = {\n\t}\n\truns = 467'));
  });
  it('unrecognized brace lines and malformed closing lines are launchctl-failed', async () => {
    for (const launchOutput of [
      'state = waiting\nresource coalition = {\nstate = active\n{\n}\n',
      'state = waiting\n} garbage\n',
      'state = waiting\nresource coalition = {\nstate = active\n} garbage\n}\n',
      'state = waiting\nresource coalition = {\nstate = active\n{ garbage\n}\n',
      'state = waiting\nresource coalition = {\nstate = active\n} {\n}\n',
      'state = waiting\nresource { coalition = {\n}\n',
      'state = waiting\nresource coalition = { trailing\n',
      'state = waiting\nresource coalition = {{\n',
    ]) {
      await expectAmbiguous(launchOutput);
      await expectAmbiguous(`gui/501/com.we.gate = {\n${launchOutput}}\n`);
    }
  });
  it.each(['running', 'spawn scheduled', 'exited', 'unknown', 'waiting trailing garbage', 'not running trailing garbage'])('service-level state = %s with coalition blocks and no pid is launchctl-failed', async state => {
    await expectAmbiguous(idleLayout(state));
  });
  it.each([
    ['unclosed outer block', idleLayout().slice(0, -2)],
    ['unclosed nested block', 'state = waiting\nresource coalition = {\n'],
    ['extra closing brace', idleLayout() + '}\n'],
    ['extra flat closing brace', 'state = waiting\n}\n'],
    ['text after the outer block', idleLayout() + 'trailing text\n'],
    ['text after a simple outer block', 'gui/501/com.we.gate = {\n\tstate = waiting\n}\ntrailing text\n'],
    ['a second outer block', 'gui/501/com.we.gate = {\n\tstate = waiting\n}\nother = {\n}\n'],
  ])('an unclosed block, an extra closing brace, or text after the outer block is launchctl-failed (%s)', async (_name, launchOutput) => {
    await expectAmbiguous(launchOutput);
  });
  it('refuses malformed launchctl output without a PID instead of predicting standby', async () => {
    for (const launchOutput of ['', 'garbage\n', 'state = running\n', 'state = unknown\n', 'state = waiting\nstate = running\n', 'state = waiting\nstate = waiting\n', 'state = waiting trailing garbage\n']) {
      const r = await fixture({ specs: [{ label: 'com.we.gate', launchOutput }] }).run({ candidates: 'bindings,uuid' });
      expect(r.complete, launchOutput).toBe(false);
      expect(r.errors).toContainEqual({ kind: 'launchctl-failed', label: 'com.we.gate', detail: expect.any(String) });
      expect(r.gates[0]).toMatchObject({ state: 'unknown', gatePid: null, childCount: null, live: { main: { decision: 'unknown' }, pinned: { decision: 'unknown' } } });
      expect(r.gates[0].candidates).toHaveLength(2);
      for (const candidate of r.gates[0].candidates) expect(candidate).toMatchObject({ main: { decision: 'unknown' }, pinned: { decision: 'unknown' } });
      expect(finishHostGateDryrun({ run: { verdict: r }, code: 0 }).code).toBe(2);
    }
    for (const state of ['waiting', 'not running']) {
      const r = await fixture({ specs: [{ label: 'com.we.gate', launchOutput: `state = ${state}\n` }] }).run();
      expect(r.complete).toBe(true); expect(r.gates[0].state).toBe('loaded-idle');
      expect(r.gates[0].live).toMatchObject({ main: { decision: 'standby' }, pinned: { decision: 'owner' } });
    }
  });
  it.each([[error(113), undefined, 'not-loaded', null], [error(1), undefined, 'unknown', 'launchctl-failed'], [null, 'pid = nope', 'unknown', 'launchctl-failed'], [null, 'pid = 0', 'unknown', 'launchctl-failed'], [null, 'pid = 10\npid = 11', 'unknown', 'launchctl-failed']])('launchctl exit 113 is not-loaded; another exit or a malformed pid line is launchctl-failed (%j %j)', async (launchError, launchOutput, state, kind) => {
    const r = await fixture({ specs: [{ label: 'com.we.gate', pid: 10, launchError, launchOutput }] }).run();
    expect(r.gates[0].state).toBe(state); expect(kinds(r)).toEqual(kind ? [kind] : []);
  });
  it.each([[error(1), undefined, 'gate-vanished'], [error(2), undefined, 'ps-failed'], ['bad', undefined, 'ps-failed'], [undefined, error(1), 'gate-vanished'], [undefined, '10 1 Thu Nov 26 11:00:00 2026', 'gate-vanished'], [undefined, error(2), 'ps-failed'], [undefined, 'bad', 'ps-failed'], [error(1, 'bad'), undefined, 'ps-failed']])('P1 and P2 outcomes, and ps-failed precedence over vanished (%j, %j)', async (p1, p2, kind) => {
    const r = await fixture({ specs: [{ label: 'com.we.gate', pid: 10, ps: [p1, p2] }] }).run(); expect(kinds(r)).toContain(kind); expect(r.complete).toBe(false);
  });
  it('P2 later than 2 s is ps-failed even when the process vanished', async () => {
    const f = fixture({ specs: [{ label: 'com.we.gate', pid: 10, ps: [undefined, error(1)] }] });
    let clock = NOW; f.io.now = () => clock;
    const original = f.io.exec; f.io.exec = (...args) => { if (args[0] === 'ps' && f.calls.some(c => c.tool === 'pgrep')) clock += 2001; return original(...args); };
    expect(kinds(await f.run())).toContain('ps-failed');
  });
  it.each(['11\n', '11\n12\n', '12\n'])('helper-only, daemon-plus-helper and daemon-only children all map to has-children (%j)', async children => {
    const r = await fixture({ specs: [{ label: 'com.we.gate', pid: 10, children }] }).run();
    expect(r.gates[0]).toMatchObject({ state: 'has-children', childCount: children.trim().split('\n').length });
  });
  it.each([[{ pgrepError: error(2) }, 'pgrep-failed'], [{ plistError: error(1, '', 'Property List error') }, 'plist-unreadable'], [{ args: {} }, 'plist-unparsable'], [{ args: [1] }, 'plist-unparsable'], [{ noLabel: true }, 'plist-unparsable']])('inventory invalid evidence %j gives %s, complete:false and exit 2', async (spec, kind) => {
    const r = await fixture({ specs: [{ label: 'com.we.gate', pid: 10, ...spec }] }).run();
    expect(kinds(r)).toContain(kind); expect(r.complete).toBe(false); expect(finishHostGateDryrun({ run: { verdict: r }, code: 0 }).code).toBe(2);
  });
  it('an unreadable LaunchAgents dir gives launchagents-unreadable', async () => {
    const f = fixture(); f.io.fs = { ...fs, readdirSync: () => { throw error(1); } };
    expect(kinds(await f.run())).toContain('launchagents-unreadable');
  });
  it('oversized LaunchAgents inventory refuses with an operator fallback', async () => {
    const f = fixture(); f.io.fs = { ...fs, readdirSync: () => Array.from({ length: 4097 }, (_, i) => `${i}.plist`) };
    const r = await f.run(); expect(r.complete).toBe(false); expect(r.gates).toEqual([]);
    expect(r.errors).toContainEqual({ kind: 'launchagents-unreadable', label: null, detail: expect.stringContaining('inspect LaunchAgents manually') });
  });
  it('discovery matches the basename exactly: daemon-host-gateXmjs and daemon-host-gate.mjs.bak are not gates', async () => {
    const r = await fixture({ specs: ['daemon-host-gateXmjs', 'daemon-host-gate.mjs.bak'].map((name, i) => ({ label: 'com.we.fake' + i, args: [name] })) }).run(); expect(r.gates).toEqual([]);
  });
  it('only the confirmed missing-key diagnostic means not-a-gate', async () => {
    const missing = await fixture({ specs: [{ label: 'com.we.none', noArgs: true }] }).run(); expect(missing.gates).toEqual([]); expect(missing.complete).toBe(true);
    const bad = await fixture({ specs: [{ label: 'com.we.none', plistError: error(1, '', 'unknown missing key') }] }).run(); expect(kinds(bad)).toContain('plist-unreadable');
  });
  it('a binary plist is read; a filename/Label mismatch reports labelFile; an excluded prefix and a duplicate Label are handled', async () => {
    const r = await fixture({ specs: [{ label: 'com.plateau.gate', file: 'different.plist', binary: true }, { label: 'com.other.excluded' }, { label: 'com.plateau.gate' }] }).run();
    expect(r.gates[0]).toMatchObject({ label: 'com.plateau.gate', labelFile: 'different.plist' }); expect(r.gates).toHaveLength(2); expect(kinds(r)).toContain('duplicate-label');
    expect(decisions(r)).toEqual(['unknown', 'unknown']);
  });
});
describe('gh and existing timeouts', () => {
  it.each([[error(1, '', 'HTTP 403'), undefined, 'gh-status'], [null, 'not json', 'gh-body'], [Object.assign(error(null), { code: 'ETIMEDOUT', signal: 'SIGKILL' }), undefined, 'gh-timeout'], [error(1), undefined, 'gh-exec']])('recorder preserves raw execution evidence (%j %j → %s)', async (ghError, ghRaw, kind) => {
    const r = await fixture({ ghError, ghRaw }).run(); expect(kinds(r)).toContain(kind); expect(r.gh.raw.kind).toBe(ghError ? 'threw' : 'returned');
    expect(r.record).toMatchObject({ blobSha: null, bytesB64: null, version: null }); expect(decisions(r)).toEqual(['unknown', 'unknown']);
  });
  it.each([[{ type: 'dir' }, 'gh-body'], [{ encoding: 'utf8' }, 'gh-body'], [{ content: 'Zh==' }, 'gh-content'], [{ content: '***' }, 'gh-content'], [{ sha: null }, 'gh-sha'], [{ sha: 'x'.repeat(40) }, 'gh-sha'], [{ content: 'a'.repeat(1025) }, 'gh-body']])('wrong body %j gives %s', async (body, kind) => { expect(kinds(await fixture({ body }).run())).toContain(kind); });
  it('pinned import failure is pinned-import', async () => {
    const f = fixture({ record: ME }); f.io.loadPinned = async () => { throw new Error('fixture missing'); };
    const r = await f.run(); expect(kinds(r)).toContain('pinned-import'); expect(decisions(r)).toEqual(['owner', 'owner']); expect(decisions(r, 'pinned')).toEqual(['unknown', 'unknown']);
  });
  it('gh is invoked with the nonce caller, WE_GH_THROTTLE_RETRY_MAX_ATTEMPTS=1, WE_GH_JSON_RETRIES=0 and timeoutMs 15000 from the CLI', async () => {
    const f = fixture(); await f.run(); const calls = f.calls.filter(c => c.tool === 'gh'); expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ args: ['api', '--hostname', 'github.com', 'repos/web-everything/web-everything/contents/host?ref=daemon-host-owner'], opts: { timeout: 15000, env: { GH_CALLER: 'daemon-host-gate-dryrun:fixture-nonce', WE_GH_THROTTLE_RETRY_MAX_ATTEMPTS: '1', WE_GH_JSON_RETRIES: '0', GH_HOST: 'github.com' } } });
    expect(f.calls.filter(c => c.tool === 'git').every(c => c.args[0] === '--no-optional-locks' && c.opts.cwd === f.repoRoot)).toBe(true);
  });
  it('gh child timeout: with the function API at timeoutMs 200, Node kills the child and the op reports gh-timeout; the op initiates no signal', async () => {
    const f = fixture(), fixtureExec = f.io.exec;
    f.io.exec = (tool, args, opts) => tool === 'gh' ? realExec(process.execPath, ['-e', keepAliveScript({ anchorPid: process.pid, maxLifetimeMs: 5000 })], opts) : fixtureExec(tool, args, opts);
    expect(kinds(await f.run({ timeoutMs: 200 }))).toContain('gh-timeout');
  });
  it('main scutil timeout yields host-identity-unknown; the op initiates no signal', async () => {
    const f = fixture({ record: `studio\nstudio=${ME}` });
    vi.mocked(cp.execFileSync).mockImplementation((tool, args, opts) => realExec(process.execPath, ['-e', keepAliveScript({ anchorPid: process.pid, maxLifetimeMs: 5000 })], { ...opts, timeout: 50 }));
    expect((await f.run()).gates[0].live.main.reason).toBe('host-identity-unknown');
  });
  it('shim hold timeout: with maxHoldSeconds 1, the shim SIGTERMs its descendant and the op reports gh-exec or gh-timeout', async () => {
    const f = fixture(), original = f.io.exec;
    f.io.exec = (tool, args, opts) => tool === 'gh' ? realExec(process.execPath, ['-e', keepAliveScript({ anchorPid: process.pid, maxLifetimeMs: 5000 })], ghExecOptions({}, ['api'], { maxHoldSeconds: 1 })) : original(tool, args, opts);
    const r = await f.run(); expect(kinds(r).some(k => ['gh-exec', 'gh-timeout'].includes(k))).toBe(true); expect(r.gh.raw.signal).toBe('SIGTERM');
  });
});

describe('ledger', () => {
  it('exception E1: ledger-unreadable leaves the report complete', async () => {
    const f = fixture(); fs.unlinkSync(f.ledgerPath); const r = await f.run(); expect(r).toMatchObject({ complete: true, observed: null }); expect(kinds(r)).toContain('ledger-unreadable');
  });
  it('oversized ledger uses E1 and names manual inspection as the fallback', async () => {
    const f = fixture(); f.io.fs = { ...fs, statSync: file => file === f.ledgerPath ? { size: 17 * 1024 * 1024 } : fs.statSync(file) };
    const r = await f.run(); expect(r).toMatchObject({ complete: true, observed: null });
    expect(r.errors).toContainEqual({ kind: 'ledger-unreadable', label: null, detail: expect.stringContaining('inspect rotated ledger manually') });
  });
  it('ledger path honours the ghThrottleLockRoot overrides', async () => {
    const f = fixture(); expect((await f.run()).observed.ledgerFilesRead).toEqual([f.ledgerPath]);
    expect(ghThrottleLogPath(ghThrottleLockRoot(undefined, { HOME: f.home, LANE_POOL_ROOT: f.root }))).toContain(f.root);
  });
  it('malformed ledger lines are counted; a concurrent run’s lines carrying another nonce are not matched; a line written after finishedAt is not counted (cutoff)', async () => {
    const f = fixture();
    fs.writeFileSync(f.ledgerPath, ['bad', {}, { ts: NOW, caller: 'other', outcome: 'ok' }, { ts: NOW, caller: 'daemon-host-gate-dryrun:fixture-nonce', outcome: 'ok' }, { ts: NOW + 1, caller: 'daemon-host-gate-dryrun:fixture-nonce', outcome: 'late' }].map(x => typeof x === 'string' ? x : JSON.stringify(x)).join('\n') + '\n');
    expect((await f.run()).observed).toMatchObject({ matchingLedgerLines: 1, malformedLines: 2, byOutcome: { ok: 1 }, cutoff: NOW });
  });
  it('rotation inside the window reads .1 and the current file', async () => {
    const f = fixture(), line = JSON.stringify({ ts: NOW, caller: 'daemon-host-gate-dryrun:fixture-nonce', outcome: 'ok' }) + '\n';
    fs.writeFileSync(f.ledgerPath, line);
    const original = f.io.exec; f.io.exec = (...args) => { if (args[0] === 'gh') { fs.renameSync(f.ledgerPath, f.ledgerPath + '.1'); fs.utimesSync(f.ledgerPath + '.1', NOW / 1000, NOW / 1000); fs.writeFileSync(f.ledgerPath, line); } return original(...args); };
    const r = await f.run(); expect(r.observed.matchingLedgerLines).toBe(2); expect(r.observed.ledgerFilesRead).toEqual([f.ledgerPath + '.1', f.ledgerPath]);
  });
  it('rotation uses rename time when old ledger content predates the run', async () => {
    const f = fixture(); fs.writeFileSync(f.ledgerPath, 'old malformed line\n');
    f.io.fs = { ...fs, statSync: file => {
      const stat = fs.statSync(file); return file === f.ledgerPath + '.1' ? Object.assign(stat, { mtimeMs: NOW - 1, ctimeMs: NOW }) : stat;
    } };
    const original = f.io.exec; f.io.exec = (...args) => {
      if (args[0] === 'gh') {
        fs.renameSync(f.ledgerPath, f.ledgerPath + '.1');
        fs.writeFileSync(f.ledgerPath, JSON.stringify({ ts: NOW, caller: 'daemon-host-gate-dryrun:fixture-nonce', outcome: 'ok' }) + '\n');
      }
      return original(...args);
    };
    expect((await f.run()).observed).toMatchObject({ ledgerFilesRead: [f.ledgerPath + '.1', f.ledgerPath], malformedLines: 1, matchingLedgerLines: 1 });
  });
  it('a double rotation inside the window loses lines and the observation does not claim completeness', async () => {
    const f = fixture(), line = JSON.stringify({ ts: NOW, caller: 'daemon-host-gate-dryrun:fixture-nonce', outcome: 'ok' }) + '\n';
    fs.writeFileSync(f.ledgerPath, line);
    const original = f.io.exec; f.io.exec = (...args) => { if (args[0] === 'gh') { fs.renameSync(f.ledgerPath, f.ledgerPath + '.1'); fs.writeFileSync(f.ledgerPath, line); fs.renameSync(f.ledgerPath, f.ledgerPath + '.1'); fs.utimesSync(f.ledgerPath + '.1', NOW / 1000, NOW / 1000); fs.writeFileSync(f.ledgerPath, line); } return original(...args); };
    const r = await f.run(); expect(r.observed.matchingLedgerLines).toBe(2); expect(r.notPredicted.join(' ')).toMatch(/network attempts/); expect(r.observed).not.toHaveProperty('complete');
  });
});

describe('runner wiring and snapshot procedure', () => {
  it('pins diagnostic Git commands and refuses same-count raw push substitutions', () => {
    const file = 'scripts/operations/daemon-host-gate-dryrun.mjs', entry = pushGateAllowlist.entries[file];
    const source = collectHostGateDryrun.toString();
    expect(findRawPushes(source, file, entry.commands)).toHaveLength(entry.sites);
    const calls = [...source.matchAll(/exec\('git', \[[^\]]+\]/g)];
    expect(calls.length).toBeGreaterThan(0);
    for (const call of calls) {
      const replaced = source.slice(0, call.index) + "exec('git', ['push', branch]" + source.slice(call.index + call[0].length);
      expect(findRawPushes(replaced, file)).toHaveLength(entry.sites);
      expect(() => findRawPushes(replaced, file, entry.commands)).toThrow(/command.*not pinned/);
    }
    expect(entry.commands).toEqual([['rev-parse'], ['status', '--porcelain']]);
  });
  it('keeps real Git status read-only under executable checkout fsmonitor and inherited Git environment', async () => {
    const f = fixture(), marker = path.join(f.root, 'fsmonitor-write'), trace = path.join(f.root, 'git-trace');
    const cleanEnv = { HOME: f.home, PATH: process.env.PATH, TMPDIR: tmpdir(), GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' };
    const git = (args, opts = {}) => realExec('git', args, { cwd: f.repoRoot, encoding: 'utf8', timeout: 5000, maxBuffer: 1048576, env: cleanEnv, ...opts });
    git(['init', '--quiet', '--template=']);
    fs.writeFileSync(path.join(f.repoRoot, 'tracked'), 'original\n'); git(['add', 'tracked']);
    const tree = git(['write-tree']).trim();
    const sha = git(['hash-object', '-t', 'commit', '-w', '--stdin'], { input: `tree ${tree}\nauthor Fixture <fixture@example.invalid> 1 +0000\ncommitter Fixture <fixture@example.invalid> 1 +0000\n\nfixture\n` }).trim();
    git(['update-ref', 'HEAD', sha]);
    const hook = path.join(f.root, 'fsmonitor');
    fs.writeFileSync(hook, `#!${process.execPath}\nrequire('node:fs').writeFileSync(${JSON.stringify(marker)}, 'invoked'); process.stdout.write('token\\0');\n`, { mode: 0o700 });
    git(['config', 'core.fsmonitor', hook]);
    // Negative control: optional-lock suppression alone still executes the hook.
    git(['--no-optional-locks', 'status', '--porcelain']);
    expect(fs.readFileSync(marker, 'utf8')).toBe('invoked'); fs.unlinkSync(marker);
    const original = f.io.exec;
    f.io.exec = (tool, args, opts) => tool === 'git' ? realExec(tool, args, opts) : original(tool, args, opts);
    Object.assign(f.io.env, cleanEnv, { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'core.fsmonitor', GIT_CONFIG_VALUE_0: hook,
      GIT_CONFIG_PARAMETERS: `'core.fsmonitor=${hook}'`, GIT_TRACE: trace, GIT_TRACE2_EVENT: trace + '.json', GIT_OPTIONAL_LOCKS: '1' });
    const before = snapshot(f.root), inherited = { ...f.io.env };
    const clean = await f.run();
    expect(fs.existsSync(marker)).toBe(false); expect(fs.existsSync(trace)).toBe(false); expect(fs.existsSync(trace + '.json')).toBe(false);
    expect(snapshot(f.root)).toEqual(before); expect(f.io.env).toEqual(inherited);
    expect(clean).toMatchObject({ mainSha: sha, mainDirty: false, complete: true });
    fs.writeFileSync(path.join(f.repoRoot, 'tracked'), 'changed\n');
    const dirtyBefore = snapshot(f.root), dirty = await f.run();
    expect(dirty).toMatchObject({ mainSha: sha, mainDirty: true, complete: true }); expect(snapshot(f.root)).toEqual(dirtyBefore);
  });
  it('the synchronous engine refuses unprepared or mismatched snapshots, and a failed preparation clears previous evidence', async () => {
    let fail = false;
    const f = fixture({ exec: tool => { if (fail && tool === 'git') throw new Error('git evidence refused'); } });
    const declaration = hostGateDryrunOperation(f.io), read = candidates => declaration.steps[0].step.fn({ input: { candidates } });
    expect(() => read('bindings')).toThrow(/snapshot not prepared/);
    await prepareHostGateDryrun(declaration, { candidates: 'bindings' });
    expect(read('bindings')).toMatchObject({ schema: 1, complete: true }); expect(read('bindings')).not.toBeInstanceOf(Promise);
    expect(() => read('bindings,uuid')).toThrow(/snapshot not prepared/);
    fail = true; await expect(prepareHostGateDryrun(declaration, { candidates: 'bindings' })).rejects.toThrow('git evidence refused');
    expect(() => read('bindings')).toThrow(/snapshot not prepared/);
  });
  it('an unreadable or backwards clock refuses with an operator fallback', async () => {
    const f = fixture(); f.io.now = () => NaN;
    await expect(f.run()).rejects.toThrow(/clock.*inspect/); expect(f.calls).toEqual([]);
    const backwards = fixture({ specs: [] }); let first = true;
    backwards.io.now = () => { const value = first ? NOW : NOW - 1; first = false; return value; };
    await expect(backwards.run()).rejects.toThrow(/clock.*inspect/);
  });
  it('production entrypoint prints the exact JSON (schema, gates[].live.main/pinned, errors[], warnings[], gh.raw) and exits 0/2', async () => {
    const f = fixture(), r = await f.run();
    expect(Object.keys(r).sort()).toEqual(['schema', 'nonce', 'startedAt', 'finishedAt', 'elapsedMs', 'complete', 'errors', 'warnings', 'mainSha', 'mainDirty', 'hostId', 'pinnedHost', 'record', 'gh', 'gates', 'fix', 'observed', 'notPredicted'].sort());
    expect(finishHostGateDryrun({ run: { verdict: r }, code: 0, json: true })).toEqual({ code: 0, lines: [JSON.stringify(r)] });
    expect(hostGateDryrunOperation(f.io).steps.every(s => s.step.kind === 'compute')).toBe(true);
  });
  it('production entrypoint with an expired freshness cache does no fetch and writes no cache; run.mjs lists the op under zeroWrites and the memory store', () => {
    const f = entrypoint(); expect(f.result.status, f.result.stderr + f.result.stdout).toBe(0);
    const r = JSON.parse(f.result.stdout); expect(r.schema).toBe(1); expect(r.complete).toBe(true);
    expect(r.hostId.state).toBe('ok'); expect(r.gates[0].live).toMatchObject({ main: { decision: 'standby' }, pinned: { decision: 'owner' } });
    expect(r.gates[0].candidates[0].main.decision).toBe('owner');
    expect(r.warnings).toEqual([expect.stringContaining('fetch cache unavailable or expired; read-only inspection did not fetch')]);
    expect(f.result.stderr).toContain(r.warnings[0]); expect(f.audit.some(row => row.name === 'git' && row.args.includes('fetch'))).toBe(false);
    expect(f.audit.some(row => row.signal)).toBe(false); expect(f.before).toEqual(f.after);
    expect(fs.existsSync(path.join(f.root, 'runs'))).toBe(false); expect(fs.existsSync(path.join(f.root, 'calls'))).toBe(false);
  });
  it('production entrypoint leaves a temp HOME and the repo tree byte-identical, including .git metadata, and catches an injected unintended write that carries no marker', () => {
    const f = entrypoint({ unintendedWrite: true }); expect(f.result.status, f.result.stderr + f.result.stdout).toBe(0);
    expect(() => expect(f.after).toEqual(f.before)).toThrow(); expect(fs.readFileSync(path.join(f.repoRoot, 'unexpected.json'), 'utf8')).toBe('{}');
  });
  it.each([['status', 'gh-status'], ['body', 'gh-body'], ['timeout', 'gh-timeout'], ['exec', 'gh-exec']])('recorder preserves raw execution evidence through the production entrypoint (%s)', (fault, kind) => {
    const f = entrypoint({ fault }); expect(f.result.status, f.result.stderr + f.result.stdout).toBe(2);
    const r = JSON.parse(f.result.stdout); expect(kinds(r)).toContain(kind); expect(r.gh.raw.kind).toBe(fault === 'body' ? 'returned' : 'threw');
    expect(r.gates[0].live.main.decision).toBe('unknown'); expect(r.warnings).toHaveLength(1); expect(f.after).toEqual(f.before);
    const gh = f.audit.find(row => row.name === 'gh'); expect(gh.opts).toMatchObject({ timeout: 15000, env: { GH_CALLER: `daemon-host-gate-dryrun:${r.nonce}`, WE_GH_JSON_RETRIES: '0', WE_GH_THROTTLE_RETRY_MAX_ATTEMPTS: '1' } });
  });
  it('a stale or uncertain freshness result is a warning in warnings[] with exit 0/2 unchanged; a freshness exception exits 1', () => {
    const f = entrypoint({ freshnessException: true }); expect(f.result.status).toBe(1); expect(f.result.stderr).toContain('injected freshness exception'); expect(f.after).toEqual(f.before);
    expect(f.audit.some(row => row.name === 'gh')).toBe(false);
  });
  it('the snapshot resolver mirrors resolveRunsDir without migration: OPERATION_RUNS_DIR, then WE_SHARED_RUNS_DIR, then dirname(coordination root)/runs; calls via resolveCallsDir', () => {
    const root = temp(); vi.stubEnv('OPERATION_CALLS_DIR', path.join(root, 'calls'));
    expect(resolveCallsDir()).toBe(path.join(root, 'calls'));
    expect(sharedRunsDir({ WE_SHARED_RUNS_DIR: path.join(root, 'shared') })).toBe(path.join(root, 'shared'));
    expect(sharedRunsDir({ WE_COORDINATION_ROOT: path.join(root, 'coord') })).toBe(path.join(root, 'runs'));
    const resolveSnapshotRuns = env => env.OPERATION_RUNS_DIR?.trim() ? path.resolve(env.OPERATION_RUNS_DIR.trim()) : sharedRunsDir(env);
    expect(resolveSnapshotRuns({ OPERATION_RUNS_DIR: path.join(root, 'explicit'), WE_SHARED_RUNS_DIR: path.join(root, 'other') })).toBe(path.join(root, 'explicit'));
    const before = snapshot(root); fs.mkdirSync(path.join(root, 'runs')); fs.writeFileSync(path.join(root, 'runs', 'negative-control.json'), '{}');
    expect(() => expect(snapshot(root)).toEqual(before)).toThrow();
  });
});
