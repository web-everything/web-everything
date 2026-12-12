import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { entryPath, referentPath, fenceContext, liveWriteTarget, fixtureRootValue, fenceNodeOptions, installLiveWriteFence, WRITE_OPS } from '../live-write-fence.mjs';
import { buildGuardContext, classifyFsPath } from '../hermetic-tests.mjs';
import { setupHermeticTestFile } from '../hermetic-tests-vitest.mjs';
import fenceSource from '../live-write-fence.mjs?raw';
import setupSource from '../../../vitest.setup.ts?raw';
import hermeticVitestSource from '../hermetic-tests-vitest.mjs?raw';
import bunPreloadSource from '../../../bun-test.preload.ts?raw';
import settingsSource from '../../hermetic-tests.settings.json?raw';

// Source inputs only; all mutable evidence, cwd, home, roots and settings are fixture-owned.
const sourceRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const seeded = 'one\ntwo\nthree\n';
let box, home, pool, outside, log, bootstrap, env;
const settingsFor = (h) => ({
  liveSuite: { tests: [], schedule: { cron: '0 * * * *', intervalHours: 1 } },
  guardedRoots: [{ id: 'lane-pool', path: '~/workspace/.lanes' }],
  siblingRepos: ['sibling'], primaryCheckout: join(h, 'primary'),
  fixtureRootEnv: { LANE_POOL_ROOT: 'lanes' },
});
const fixtureContext = (extraRoots = '') => fenceContext({ realHome: home, repoRoot: join(home, 'workspace', '.lanes', 'lane-fixture'), settings: settingsFor(home), extraRoots });
beforeEach(() => {
  box = fs.realpathSync(fs.mkdtempSync(join(os.tmpdir(), 'live-write-fence-')));
  home = join(box, 'home'); pool = join(box, 'pool'); outside = join(box, 'outside');
  fs.mkdirSync(join(pool, '.admission', 'heavy'), { recursive: true }); fs.mkdirSync(outside);
  log = join(pool, '.admission', 'heavy', 'remote-fallbacks.jsonl'); fs.writeFileSync(log, seeded);
  fs.writeFileSync(join(outside, 'f'), 'outside');
  bootstrap = join(box, 'home-preload.mjs');
  fs.writeFileSync(bootstrap, `import os from 'node:os'; import {syncBuiltinESMExports} from 'node:module'; os.userInfo=()=>({homedir:${JSON.stringify(home)}}); os.homedir=()=>${JSON.stringify(home)}; syncBuiltinESMExports();`);
  env = { PATH: dirname(process.execPath), TMPDIR: box, HOME: home, VITEST: 'true', WE_TEST_HERMETIC: '1', LIVE_FENCE_EXTRA_ROOTS: pool,
    WE_HERMETIC_VIOLATIONS_DIR: join(box, 'violations'), WE_HERMETIC_TEST_ID: 'probe',
    NODE_OPTIONS: fenceNodeOptions(`--import=${pathToFileURL(bootstrap).href}`) };
});
afterEach(() => fs.rmSync(box, { recursive: true, force: true }));
function child(code, overrides = {}) {
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', `import fs from 'node:fs'; import assert from 'node:assert/strict'; const S=${JSON.stringify(pool)}, T=${JSON.stringify(outside)}, L=${JSON.stringify(log)}; ${code}`],
    { cwd: outside, env: { ...env, ...overrides }, timeout: 15_000, maxBuffer: 1024 * 1024, encoding: 'utf8' });
  if (result.error) throw result.error;
  return result;
}
function rows(dir = env.WE_HERMETIC_VIOLATIONS_DIR) { return fs.readFileSync(join(dir, 'violations.tsv'), 'utf8').trim().split('\n'); }
function unchanged() { expect(fs.readFileSync(log, 'utf8')).toBe(seeded); }
function refused(code, name) {
  fs.rmSync(env.WE_HERMETIC_VIOLATIONS_DIR, { recursive: true, force: true });
  const r = child(code); expect(r.status, r.stderr).not.toBe(0); expect(r.stderr).toContain('EHERMETIC');
  expect(rows()).toHaveLength(1); expect(rows()[0]).toContain(`probe\tfs.${name}\t`); unchanged();
}

it('F1 live write from a test child fails', () => {
  refused("fs.mkdirSync(S+'/.fence-probe')", 'mkdirSync'); expect(fs.existsSync(join(pool, '.fence-probe'))).toBe(false);
  refused("fs.appendFileSync(L, 'bad\\n')", 'appendFileSync');
});
it('F1b missing or unwritable recorder still refuses and exits 1 with the row on stderr', () => {
  for (const dir of [undefined, join(outside, 'f')]) {
    const r = child("try { fs.appendFileSync(L, 'bad') } catch {}", { WE_HERMETIC_VIOLATIONS_DIR: dir });
    expect(r.status, r.stderr).toBe(1); expect(r.stderr).toContain('probe\tfs.appendFileSync\t'); unchanged();
  }
});
it('F1d debt is derived from fixture settings; control fails in its own afterEach without changing the outer guard', () => {
  const saved = { ...process.env }, guardedRead = fs.readFileSync;
  const outerGuard = fs[Symbol.for('we.hermetic.guard')], outerContext = outerGuard.ctx, outerSink = outerGuard.onViolation;
  try {
    for (const debt of [true, false]) {
      const repo = join(box, `repo-${debt}`), testFile = 'scripts/__fixtures__/fence-debt-probe.test.mjs';
      fs.mkdirSync(join(repo, 'scripts', '__fixtures__'), { recursive: true }); fs.writeFileSync(join(repo, testFile), '');
      fs.writeFileSync(join(repo, 'scripts', 'hermetic-tests.settings.json'), JSON.stringify({ ...settingsFor(home), hermeticDebt: { files: debt ? [{ file: testFile, reason: 'fixture debt for child fence lifecycle' }] : [] } }));
      const hooks = {}, dir = join(box, `harness-${debt}`);
      setupHermeticTestFile({ repoRoot: repo, ambient: {}, violationsDir: dir,
        beforeEach: f => { hooks.before = f; }, afterEach: f => { hooks.after = f; }, afterAll: f => { hooks.end = f; },
        expect: { getState: () => ({ testPath: join(repo, testFile), currentTestName: 'debt probe' }) }, guardFs: { fs: {}, fsPromises: {}, fetchHost: null } });
      hooks.before();
      const id = process.env.WE_HERMETIC_TEST_ID;
      expect(fs.existsSync(dir)).toBe(false);
      const r = child("try { fs.appendFileSync(L, 'bad') } catch {}", { WE_HERMETIC_VIOLATIONS_DIR: dir, WE_HERMETIC_TEST_ID: id });
      expect(r.status, r.stderr).toBe(0); expect(rows(dir)[0].split('\t')[0]).toBe(id); unchanged();
      if (debt) expect(hooks.after).not.toThrow(); else expect(hooks.after).toThrow('live GitHub/backlog access in test');
      hooks.end(); expect(fs.readFileSync).toBe(guardedRead); expect(outerGuard.ctx).toBe(outerContext); expect(outerGuard.onViolation).toBe(outerSink);
    }
  } finally {
    for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
    Object.assign(process.env, saved);
  }
});
it('F2 temp root honored by entry and referent, including dangling and intermediate links', () => {
  const ctx = fixtureContext(), live = join(home, 'workspace', '.lanes'), privatePath = join(box, 'private');
  fs.mkdirSync(live, { recursive: true }); fs.symlinkSync(live, join(outside, 'pl'));
  fs.symlinkSync(join(live, 'missing'), join(outside, 'dangling')); fs.symlinkSync(join(live, 'sub'), join(outside, 'sub'));
  for (const inherited of [undefined, live, live+'/', join(outside, 'pl'), join(outside, 'pl', 'x'), join(outside, 'sub'), join(outside, 'dangling')]) {
    expect(fixtureRootValue({ inherited, privatePath, ctx })).toBe(privatePath);
  }
  expect(fixtureRootValue({ inherited: pool, privatePath, ctx })).toBe(pool);
  expect(liveWriteTarget(pool, ctx, 'content')).toBeNull();
});
it('F3 checkout, siblings and temp exempt; other lane and admission state fenced', () => {
  const ctx = fixtureContext(), root = join(home, 'workspace', '.lanes');
  for (const p of [ctx.repo, join(root, 'sibling', 'x'), box]) expect(liveWriteTarget(p, ctx, 'content')).toBeNull();
  for (const p of [join(root, 'lane-other', 'x'), join(root, '.admission', 'heavy', 'x')]) expect(liveWriteTarget(p, ctx, 'content')?.id).toBe('lane-pool');
});
it('F3b exemptions are write-specific and canonical', () => {
  const ctx = fixtureContext(), root = ctx.roots[0].path;
  fs.mkdirSync(root, { recursive: true }); fs.symlinkSync(root, join(outside, 'alias'));
  for (const p of [join(root, 'lane-other', 'node_modules', 'x'), join(outside, 'alias', 'x')]) expect(liveWriteTarget(p, ctx, 'content')).toBeTruthy();
  expect(liveWriteTarget(join(ctx.repo, 'node_modules', 'x'), ctx, 'content')).toBeNull();
  const aliasHome = join(box, 'alias-home'); fs.mkdirSync(join(aliasHome, 'workspace'), { recursive: true }); fs.symlinkSync(pool, join(aliasHome, 'workspace', '.lanes'));
  expect(liveWriteTarget(log, fenceContext({ realHome: aliasHome, repoRoot: ctx.repo, settings: settingsFor(aliasHome) }), 'content')).toBeTruthy();
});
it('F3c directory entries, content, metadata, rename and hard links use their own path forms', () => {
  fs.symlinkSync(join(outside, 'f'), join(pool, 'ln'));
  for (const [name, code] of [['unlinkSync', "fs.unlinkSync(S+'/ln')"], ['rmSync', "fs.rmSync(S+'/ln')"], ['renameSync', "fs.renameSync(S+'/ln', T+'/x')"], ['lchownSync', "fs.lchownSync(S+'/ln', 0, 0)"], ['writeFileSync', "fs.writeFileSync(S+'/ln','bad')"]]) refused(code, name);
  expect(fs.lstatSync(join(pool, 'ln')).isSymbolicLink()).toBe(true); expect(fs.readFileSync(join(outside, 'f'), 'utf8')).toBe('outside');
  expect(child("fs.linkSync(S+'/ln',T+'/outside-link')").status).toBe(0);
  fs.symlinkSync(log, join(outside, 'ln')); const mode = fs.statSync(log).mode;
  for (const [name, arg] of [['writeFileSync', "'bad'"], ['appendFileSync', "'bad'"], ['truncateSync', '0'], ['chmodSync', '0o600']]) refused(`fs.${name}(T+'/ln',${arg})`, name);
  expect(fs.statSync(log).mode).toBe(mode);
  expect(child("fs.renameSync(T+'/ln', T+'/y'); fs.unlinkSync(T+'/y')").status).toBe(0); unchanged();
  refused("fs.linkSync(L,T+'/hl')", 'linkSync'); refused("fs.linkSync(T+'/f',S+'/hl')", 'linkSync');
});
it('F3d dangling final and intermediate symlinks refuse all channels; unresolved paths fail closed', () => {
  fs.symlinkSync(join(pool, 'not-yet-created'), join(outside, 'dl'));
  const writes = ["fs.writeFileSync(T+'/dl','x')", "fs.appendFileSync(T+'/dl','x')", "fs.openSync(T+'/dl','w')", "fs.openSync(T+'/dl',fs.constants.O_WRONLY|fs.constants.O_CREAT)", "fs.copyFileSync(T+'/f',T+'/dl')"];
  for (const code of writes) { refused(code, code.match(/fs\.(\w+)/)[1]); expect(rows()[0]).toContain('(lane-pool)'); }
  const r = child(`for (const name of ['writeFile','open']) {
    let called=false; assert.throws(()=>fs[name](T+'/dl',name==='open'?'w':'x',()=>{called=true}), {code:'EHERMETIC'}); assert.equal(called,false);
    const p=fs.promises[name](T+'/dl',name==='open'?'w':'x'); assert.ok(p instanceof Promise); await assert.rejects(p,{code:'EHERMETIC'});
  } let stream; assert.throws(()=>{stream=fs.createWriteStream(T+'/dl')},{code:'EHERMETIC'}); assert.equal(stream,undefined);`);
  expect(r.status, r.stderr).toBe(0); expect(fs.existsSync(join(pool, 'not-yet-created'))).toBe(false);
  fs.symlinkSync(join(outside, 'b'), join(outside, 'a')); fs.symlinkSync(join(pool, 'missing2'), join(outside, 'b'));
  refused("fs.writeFileSync(T+'/a','x')", 'writeFileSync'); expect(fs.existsSync(join(pool, 'missing2'))).toBe(false);
  fs.symlinkSync(join(pool, 'new-dir'), join(outside, 'dd'));
  refused("fs.mkdirSync(T+'/dd/x',{recursive:true})", 'mkdirSync'); refused("fs.writeFileSync(T+'/dd/x','x')", 'writeFileSync'); expect(fs.existsSync(join(pool, 'new-dir'))).toBe(false);
  expect(child("fs.unlinkSync(T+'/dl')").status).toBe(0);
  fs.symlinkSync('loop2', join(outside, 'loop1')); fs.symlinkSync('loop1', join(outside, 'loop2'));
  refused("fs.writeFileSync(T+'/loop1','x')", 'writeFileSync'); expect(rows()[0]).toContain('(unresolved)');
  expect(entryPath(join(outside, 'loop1'))).toBe(join(outside, 'loop1')); expect(referentPath(join(outside, 'loop1'))).toBeNull();
});
it('redirects account-derived policy reads in children to the injected test home', () => {
  const r = child("const os = await import('node:os'); assert.equal(os.userInfo().homedir, process.env.WE_TEST_ACCOUNT_HOME)",
    { WE_TEST_ACCOUNT_HOME: outside });
  expect(r.status, r.stderr).toBe(0);
});
it('F4 inactive outside test; F8 preload-side opt-out, unset means on', () => {
  const fn = () => 'native', stub = { appendFileSync: fn }, promises = { appendFile: fn };
  expect(installLiveWriteFence({ env: {}, fs: stub, fsPromises: promises })).toBeNull(); expect(stub.appendFileSync).toBe(fn); expect(promises.appendFile).toBe(fn);
  // Serialized child environment is detector fixture data, not a worker opt-out.
  for (const override of [{ VITEST: undefined, WE_UNDER_TEST: undefined }, JSON.parse('{"WE_TEST_HERMETIC":"0"}')]) {
    const r = child("assert.equal(fs.appendFileSync.name,'appendFileSync'); fs.appendFileSync(T+'/f','ok')", override); expect(r.status, r.stderr).toBe(0);
  }
  const r = child("fs.appendFileSync(L,'bad')", { WE_TEST_HERMETIC: undefined }); expect(r.stderr).toContain('EHERMETIC'); unchanged();
});
it('F5 report and debt never permit the write', () => {
  for (const extra of [{}, { WE_HERMETIC_MODE: 'report' }, { WE_HERMETIC_DEBT: '1' }]) {
    let calls = 0; const seen = [], stub = { appendFileSync: () => { calls++; } };
    installLiveWriteFence({ fs: stub, fsPromises: {}, env: { VITEST: 'true', ...extra }, ctx: fixtureContext(pool), record: v => seen.push(v) });
    expect(() => stub.appendFileSync(log, 'bad')).toThrow(expect.objectContaining({ code: 'EHERMETIC' })); expect(calls).toBe(0); expect(seen).toHaveLength(1);
  }
});
it('F6 NODE_OPTIONS is idempotent, quote-safe, exactly removable, and percent-encodes spaces', () => {
  const original = '--require="/fixture with spaces/a.cjs" --max-old-space-size=4096', token = fenceNodeOptions('');
  expect(fenceNodeOptions(fenceNodeOptions(original))).toBe(fenceNodeOptions(original)); expect(fenceNodeOptions(original)).toBe(original+' '+token);
  expect(fenceNodeOptions(original, { enabled: false })).toBe(original);
  expect(fenceNodeOptions(original+' '+token, { enabled: false })).toBe(original);
  expect(fenceNodeOptions('--trace-warnings '+token+' --no-warnings', { enabled: false })).toBe('--trace-warnings  --no-warnings');
  const quoted = `--require="/fixture ${token} path.cjs"`;
  expect(fenceNodeOptions(quoted)).toBe(quoted+' '+token);
  expect(fenceNodeOptions(quoted, { enabled: false })).toBe(quoted);
  // Copy this module to a spaced checkout while keeping its imports pointed at the shipped implementations.
  const dest = join(outside, 'checkout with spaces'); fs.mkdirSync(dest);
  const source = fenceSource.replace(/from '(\.\/[^']+)'/g, (_, p) => `from '${pathToFileURL(resolve(sourceRoot, 'scripts/lib', p)).href}'`);
  fs.writeFileSync(join(dest, 'live-write-fence.mjs'), source); fs.writeFileSync(join(dest, 'live-write-fence-preload.mjs'), "import {installLiveWriteFence} from './live-write-fence.mjs'; installLiveWriteFence();");
  const r = child(`const m=await import(${JSON.stringify(pathToFileURL(join(dest, 'live-write-fence.mjs')).href)}); const options=m.fenceNodeOptions(''); assert.ok(options.includes('checkout%20with%20spaces')); const {spawnSync}=await import('node:child_process'); const p=spawnSync(process.execPath,['-e',"require('fs').appendFileSync(process.env.LOG,'bad')"],{env:{...process.env,LOG:L,NODE_OPTIONS:${JSON.stringify(`--import=${pathToFileURL(bootstrap).href}`)}+' '+options},encoding:'utf8',timeout:10000,maxBuffer:1048576}); assert.ifError(p.error); assert.notEqual(p.status,0); assert.match(p.stderr,/EHERMETIC/);`);
  expect(r.status, r.stderr).toBe(0); unchanged();
});
it('recursive cp refuses guarded destination descendants', () => {
  fs.mkdirSync(join(outside, 'src', 'nested'), { recursive: true });
  fs.writeFileSync(join(outside, 'src', 'nested', 'file'), 'overwrite');
  fs.mkdirSync(join(outside, 'dest'));
  fs.symlinkSync(pool, join(outside, 'dest', 'nested'));
  fs.writeFileSync(join(pool, 'file'), seeded);
  for (const [name, code] of [
    ['cpSync', "fs.cpSync(T+'/src',T+'/dest',{recursive:true,dereference:true})"],
    ['cp', "await new Promise((resolve,reject)=>fs.cp(T+'/src',T+'/dest',{recursive:true,dereference:true},error=>error?reject(error):resolve()))"],
    ['cp', "await fs.promises.cp(T+'/src',T+'/dest',{recursive:true,dereference:true})"],
  ]) {
    refused(code, name);
    expect(fs.readFileSync(join(pool, 'file'), 'utf8')).toBe(seeded);
  }
});
it('recursive cp preserves sync and async caller filters for private destinations', () => {
  fs.mkdirSync(join(outside, 'src'));
  fs.writeFileSync(join(outside, 'src', 'keep'), 'copied');
  fs.writeFileSync(join(outside, 'src', 'skip'), 'excluded');
  const r = child(`
    const seen=[];
    fs.cpSync(T+'/src',T+'/sync',{recursive:true,filter:(s,d)=>{seen.push(d);return !s.endsWith('/skip')}});
    await fs.promises.cp(T+'/src',T+'/promise',{recursive:true,filter:async(s,d)=>{seen.push(d);return !s.endsWith('/skip')}});
    await new Promise((resolve,reject)=>fs.cp(T+'/src',T+'/callback',{recursive:true,filter:async(s,d)=>{seen.push(d);return !s.endsWith('/skip')}},error=>error?reject(error):resolve()));
    for(const dest of ['sync','promise','callback']) {
      assert.equal(fs.readFileSync(T+'/'+dest+'/keep','utf8'),'copied');
      assert.equal(fs.existsSync(T+'/'+dest+'/skip'),false);
      assert.ok(seen.includes(T+'/'+dest+'/skip'));
    }
  `);
  expect(r.status, r.stderr).toBe(0); unchanged();
});
it('F9 write-surface matrix refuses every path write in its specified channel; read-only handles cannot write content', () => {
  const r = child(`
    const cases={writeFile:[L,'x'],appendFile:[L,'x'],mkdir:[S+'/new'],mkdtemp:[S+'/prefix'],rm:[L],rmdir:[S],unlink:[L],truncate:[L,0],rename:[L,T+'/moved'],copyFile:[T+'/f',S+'/copy'],cp:[T+'/f',S+'/copy'],symlink:[T+'/f',S+'/sym'],link:[L,T+'/hard'],chmod:[L,0o600],chown:[L,0,0],utimes:[L,0,0],lchmod:[L,0o600],lchown:[L,0,0],lutimes:[L,0,0]};
    for(const [name,args] of Object.entries(cases)) {
      if(typeof fs[name+'Sync']==='function') assert.throws(()=>fs[name+'Sync'](...args),{code:'EHERMETIC'});
      if(typeof fs[name]==='function') { let called=false; assert.throws(()=>fs[name](...args,()=>{called=true}),{code:'EHERMETIC'}); assert.equal(called,false); }
      if(typeof fs.promises[name]==='function') { const p=fs.promises[name](...args); assert.ok(p instanceof Promise); await assert.rejects(p,{code:'EHERMETIC'}); }
    }
    for(const flags of ['w','a','r+',fs.constants.O_WRONLY|fs.constants.O_CREAT]) {
      assert.throws(()=>fs.openSync(L,flags),{code:'EHERMETIC'});
      let called=false; assert.throws(()=>fs.open(L,flags,()=>{called=true}),{code:'EHERMETIC'}); assert.equal(called,false);
      await assert.rejects(fs.promises.open(L,flags),{code:'EHERMETIC'});
    }
    assert.throws(()=>fs.renameSync(T+'/f',S+'/dest'),{code:'EHERMETIC'}); assert.throws(()=>fs.linkSync(T+'/f',S+'/hard'),{code:'EHERMETIC'});
    assert.throws(()=>fs.createWriteStream(L),{code:'EHERMETIC'});
    fs.closeSync(fs.openSync(L,'r')); const handle=await fs.promises.open(L,'r'); await assert.rejects(handle.write('bad')); await handle.close();
    console.log(JSON.stringify(Object.keys(cases)));`);
  expect(r.status, r.stderr).toBe(0); unchanged();
  const names = JSON.parse(r.stdout.trim()); expect(new Set(WRITE_OPS)).toEqual(new Set([...names, 'open']));
  const recorded = rows();
  expect(recorded).toHaveLength(names.reduce((n, name) => n + ['Sync', ''].filter(suffix => typeof fs[name+suffix] === 'function').length + Number(typeof fs.promises[name] === 'function'), 15));
  for (const name of names) { if (typeof fs[name+'Sync'] === 'function') expect(recorded.some(row => row.includes(`\tfs.${name}Sync\t`))).toBe(true); }
});
it('F10 extra roots are additive only and never add exemptions', () => {
  const base = fixtureContext(), ctx = fixtureContext(pool);
  expect(ctx.exempt).toEqual(buildGuardContext({ home, repoRoot: ctx.repo, settings: settingsFor(home) }).exempt);
  expect(liveWriteTarget(join(home, 'workspace', '.lanes', 'x'), ctx, 'content')).toBeTruthy();
  expect(liveWriteTarget(join(pool, 'x'), ctx, 'content')).toBeTruthy();
  expect(liveWriteTarget(ctx.repo, fixtureContext(ctx.repo), 'content')).toBeNull();
  for (const extraRoots of ['', ':', 'relative']) expect(fixtureContext(extraRoots).roots).toEqual(base.roots);
});

// Run the real setup in a fixture checkout with a fixture account database, never the host home or checkout.
function nested({ mode, ci, off = false, sandbox = true, inherited, inheritedFence = false, kind = 'swallow', setupEdit = s => s } = {}) {
  const repo = join(box, 'nested'); fs.mkdirSync(join(repo, 'scripts'), { recursive: true });
  fs.mkdirSync(join(home, 'workspace', '.lanes'), { recursive: true });
  const source = setupEdit(setupSource).replace(/from '(\.\/scripts\/[^']+)'/g, (_, p) => `from '${pathToFileURL(resolve(sourceRoot, p)).href}'`);
  fs.writeFileSync(join(repo, 'setup.ts'), source);
  fs.writeFileSync(join(repo, 'scripts', 'hermetic-tests.settings.json'), JSON.stringify(settingsFor(home)));
  const probe = join(repo, 'probe.test.mjs');
  const code = kind === 'bootstrap' ? `
    expect(process.env.LANE_POOL_ROOT).not.toBe(${JSON.stringify(inherited)});
    expect(process.env.LANE_POOL_ROOT).toContain('we-test-'); expect(process.env.LANE_POOL_ROOT.endsWith('/lanes')).toBe(true);
    const c=spawnSync(process.execPath,['-e',"const fs=require('fs'),p=require('path');console.log(process.env.LANE_POOL_ROOT);const f=p.join(process.env.LANE_POOL_ROOT,'.admission/heavy/remote-fallbacks.jsonl');fs.mkdirSync(p.dirname(f),{recursive:true});fs.appendFileSync(f,'row\\\\n')"],{env:process.env,cwd:${JSON.stringify(outside)},encoding:'utf8',timeout:10000,maxBuffer:1048576}); expect(c.error).toBeUndefined(); expect(c.status,c.stderr).toBe(0);expect(c.stdout.trim()).toBe(process.env.LANE_POOL_ROOT);
    const f=join(process.env.LANE_POOL_ROOT,'.admission/heavy/remote-fallbacks.jsonl');expect(readFileSync(f,'utf8')).toBe('row\\n');console.log('EVIDENCE private-pool rows=1 path='+process.env.LANE_POOL_ROOT);` : off ? `
    expect(process.env.WE_TEST_HERMETIC).toBe('0'); ${sandbox ? "expect(process.env.WE_HERMETIC_DEBT).toBeUndefined();" : ''}
    expect(process.env.NODE_OPTIONS).toBe(${JSON.stringify(`--import=${pathToFileURL(bootstrap).href} --max-old-space-size=4096`)});
    const c=spawnSync(process.execPath,['-e',"const fs=require('fs');console.log(process.env.WE_TEST_HERMETIC,fs.appendFileSync.name);fs.appendFileSync(process.env.FENCE_LOG,'ok')"],{env:process.env,cwd:${JSON.stringify(outside)},encoding:'utf8',timeout:10000,maxBuffer:1048576});expect(c.error).toBeUndefined();expect(c.status,c.stderr).toBe(0);expect(c.stdout.trim()).toBe('0 appendFileSync');` : `
    expect(existsSync(process.env.WE_HERMETIC_VIOLATIONS_DIR)).toBe(false);
    const c=spawnSync(process.execPath,['-e',"try{require('fs').appendFileSync(process.env.FENCE_LOG,'bad')}catch{}"],{env:process.env,cwd:${JSON.stringify(outside)},encoding:'utf8',timeout:10000,maxBuffer:1048576});expect(c.error).toBeUndefined();expect(c.status,c.stderr).toBe(0);
    const row=readFileSync(join(process.env.WE_HERMETIC_VIOLATIONS_DIR,'violations.tsv'),'utf8');expect(row.split('\\t')[0]).toBe(process.env.WE_HERMETIC_TEST_ID);writeFileSync(${JSON.stringify(join(box, 'nested-row'))},row);`;
  fs.writeFileSync(probe, `import {it,expect} from ${JSON.stringify(pathToFileURL(join(sourceRoot, 'node_modules/vitest/dist/index.js')).href)};import {spawnSync} from 'node:child_process';import {readFileSync,writeFileSync,existsSync} from 'node:fs';import {join} from 'node:path';it('${kind} probe',()=>{${code}});`);
  const config = join(repo, 'config.mjs');
  fs.writeFileSync(config, `export default {test:{environment:'node',include:[${JSON.stringify(probe)}],setupFiles:[${JSON.stringify(join(repo, 'setup.ts'))}],env:{WE_TEST_HERMETIC:'${off ? '0' : '1'}',WE_TEST_SANDBOX:'${sandbox ? '1' : '0'}'},pool:'forks',poolOptions:{forks:{singleFork:true}},testTimeout:120000}};`);
  const nestedEnv = { ...env, NODE_OPTIONS: `--import=${pathToFileURL(bootstrap).href} --max-old-space-size=4096`, WE_HERMETIC_VIOLATIONS_DIR: undefined, WE_HERMETIC_TEST_ID: undefined,
    FENCE_LOG: log, LANE_POOL_ROOT: inherited, WE_HERMETIC_MODE: mode, WE_HERMETIC_DEBT: 'fence-off-marker', CI: ci === 'CI' ? '1' : undefined, GITHUB_ACTIONS: ci === 'GITHUB_ACTIONS' ? 'true' : undefined };
  if (inheritedFence) nestedEnv.NODE_OPTIONS = fenceNodeOptions(nestedEnv.NODE_OPTIONS);
  const result = spawnSync(process.execPath, [join(sourceRoot, 'node_modules/vitest/vitest.mjs'), 'run', '--config', config, '--root', repo, probe, '-t', `${kind} probe`], { cwd: outside, env: nestedEnv, timeout: 120_000, maxBuffer: 2 * 1024 * 1024, encoding: 'utf8' });
  if (result.error) throw result.error;
  return { ...result, output: result.stdout+result.stderr };
}
it('F1b swallowed child refusal fails the intended test in afterEach', () => {
  const r = nested(); expect(r.status, r.output).not.toBe(0); expect(r.output).toContain('live GitHub/backlog access in test'); expect(r.output).toContain('swallow probe'); expect(r.output).not.toContain('outside any single test'); expect(fs.readFileSync(join(box, 'nested-row'), 'utf8')).toContain('\tfs.appendFileSync\t'); unchanged();
}, 120_000);
it('F1c report mode records and refuses without failing the test', () => {
  const r = nested({ mode: 'report' }); expect(r.status, r.output).toBe(0); expect(fs.readFileSync(join(box, 'nested-row'), 'utf8')).toContain('\tfs.appendFileSync\t'); unchanged();
}, 120_000);
it.each(['CI', 'GITHUB_ACTIONS'])('F8 %s enforces even when report requested', ci => {
  const r = nested({ mode: 'report', ci }); expect(r.status, r.output).not.toBe(0); expect(r.output).toContain('live GitHub/backlog access in test'); unchanged();
}, 120_000);
it.each([false, true])('F8 hermetic off writes back only its decision and removes inherited preload=%s', inheritedFence => {
  const r = nested({ off: true, inheritedFence }); expect(r.status, r.output).toBe(0); expect(fs.readFileSync(log, 'utf8')).toBe(seeded+'ok');
}, 120_000);
it('F8 live-suite shape removes inherited preload with sandbox off', () => {
  const r = nested({ off: true, sandbox: false, inheritedFence: true }); expect(r.status, r.output).toBe(0);
}, 120_000);
it.each(['root', 'missing', 'dangling'])('F7/F7b bootstrap replaces %s live root without harness violations', shape => {
  const root = join(home, 'workspace', '.lanes'); let inherited = shape === 'root' ? root : join(root, 'fence-missing', 'x');
  if (shape === 'dangling') { fs.symlinkSync(join(root, 'fence-missing'), join(outside, 'pl')); inherited = join(outside, 'pl'); }
  const r = nested({ inherited, kind: 'bootstrap' }); expect(r.status, r.output).toBe(0); expect(r.output).toContain('EVIDENCE private-pool rows=1 path='); expect(r.output).not.toContain('live GitHub/backlog access in test');
}, 120_000);
it('F11 Bun inherits the shared setup; settings document the bounded fence', () => {
  for (const [file, source] of [['bun-test.preload.ts', bunPreloadSource], ['scripts/hermetic-tests.settings.json', settingsSource]]) {
    if (file.endsWith('.ts')) { expect(source).toContain("import('./vitest.setup.ts')"); expect(source).not.toContain('fixtureRootEnv'); }
    else expect(JSON.parse(source).fixtureRootEnv.$comment).toContain('live-write-fence.mjs');
  }
});

it('F3d resolution bounds refuse 41 symlink hops and unknown roots with a named fixture remedy', () => {
  for (let n = 40; n >= 0; n--) fs.symlinkSync(n === 40 ? join(pool, 'missing') : `hop-${n+1}`, join(outside, `hop-${n}`));
  expect(referentPath(join(outside, 'hop-1'))).toBe(join(pool, 'missing'));
  expect(referentPath(join(outside, 'hop-0'))).toBeNull();
  refused("fs.writeFileSync(T+'/hop-0','bad')", 'writeFileSync'); expect(rows()[0]).toContain('(unresolved)');
  const h = join(box, 'unresolved-home'); fs.mkdirSync(join(h, 'workspace'), { recursive: true }); fs.symlinkSync('.lanes', join(h, 'workspace', '.lanes'));
  expect(() => fenceContext({ realHome: h, repoRoot: outside, settings: settingsFor(h) })).toThrow('unresolved-root');
  expect(() => fenceContext({ realHome: h, repoRoot: outside, settings: settingsFor(h) })).toThrow('inject a readable fixture root'); unchanged();
});
it('recursive mkdir refuses missing-parent backtracking into a live symlink', () => {
  fs.symlinkSync(pool, join(outside, 'link'));
  // Keep the raw traversal: path.join would erase the missing component before the probe.
  const path = outside + '/missing/../link/new';
  expect(referentPath(path)).toBeNull();
  expect(entryPath(path)).toBeNull();
  for (const [name, code] of [
    ['mkdirSync', "fs.mkdirSync(T+'/missing/../link/new',{recursive:true})"],
    ['mkdir', "fs.mkdir(T+'/missing/../link/new',{recursive:true},()=>{})"],
    ['mkdir', "await fs.promises.mkdir(T+'/missing/../link/new',{recursive:true})"],
  ]) {
    refused(code, name);
    expect(rows()[0]).toContain('(unresolved)');
    expect(fs.existsSync(join(pool, 'new'))).toBe(false);
    expect(fs.existsSync(join(outside, 'missing'))).toBe(false);
  }
});
it('F3c a trailing separator follows the preceding symlink as an intermediate component', () => {
  fs.symlinkSync(pool, join(outside, 'pool-link'));
  expect(entryPath(join(outside, 'pool-link')+'/')).toBe(pool);
});
it.skipIf(!process.env.FENCE_BOOTSTRAP_PROBE)('F7 admitted bootstrap live proof writes only its private pool', () => {
  const root = process.env.LANE_POOL_ROOT;
  expect(root).not.toBe(process.env.FENCE_EXPECT_INHERITED);
  expect(root.startsWith(dirname(process.env.WE_HERMETIC_VIOLATIONS_DIR)+'/')).toBe(true);
  const r = child("const p=process.env.LANE_POOL_ROOT+'/.admission/heavy/remote-fallbacks.jsonl'; fs.mkdirSync(p.slice(0,p.lastIndexOf('/')),{recursive:true});fs.appendFileSync(p,'row\\n');console.log(process.env.LANE_POOL_ROOT)", { LANE_POOL_ROOT: root });
  expect(r.status, r.stderr).toBe(0); expect(r.stdout.trim()).toBe(root);
  expect(fs.readFileSync(join(root, '.admission/heavy/remote-fallbacks.jsonl'), 'utf8')).toBe('row\n');
  console.log(`EVIDENCE private-pool rows=1 path=${root}`);
});

const fenceMutants = [
  ['F4 drop under-test check', '!isUnderTest(env) || ', '', "const original=stub.appendFileSync; install({}); assert.equal(stub.appendFileSync,original);"],
  ['F8 drop hermetic check', ' || !isHermetic(env)', '', "const original=stub.appendFileSync; install({VITEST:'true',WE_TEST_HERMETIC:'0'});assert.equal(stub.appendFileSync,original);"],
  ['F9 skip rename destination', "[[args[0], 'entry'], [args[1], 'entry']]", "[[args[0], 'entry']]", "install(); assert.throws(()=>stub.renameSync(T+'/f',S+'/new'),{code:'EHERMETIC'});"],
  ['F9 skip numeric flags', "typeof flags === 'number' ? Boolean", "typeof flags === 'number' ? false && Boolean", "install();assert.throws(()=>stub.openSync(L,fs.constants.O_WRONLY|fs.constants.O_CREAT),{code:'EHERMETIC'});"],
  ['F9 skip promise wrappers', '[fsPromises, op, true]', '[{}, op, true]', "install();await assert.rejects(stubP.appendFile(L,'bad'),{code:'EHERMETIC'});"],
  ['F9 skip link wrappers', "[...WRITE_OPS, 'createWriteStream']", "[...WRITE_OPS.filter(op=>op!=='link'), 'createWriteStream']", "install();assert.throws(()=>stub.linkSync(L,T+'/new'),{code:'EHERMETIC'});"],
  ['F9 skip metadata wrappers', "[...WRITE_OPS, 'createWriteStream']", "[...WRITE_OPS.filter(op=>!['chmod','chown','utimes','lchmod','lchown','lutimes'].includes(op)), 'createWriteStream']", "install();assert.throws(()=>stub.chmodSync(L,0o600),{code:'EHERMETIC'});"],
  ['F3c resolve final entry symlink', 'const parent = walk(dirname(abs), options);', 'return walk(abs, options); const parent = walk(dirname(abs), options);', "install();assert.throws(()=>stub.unlinkSync(S+'/out-link'),{code:'EHERMETIC'});"],
  ['F3b content checks entry only', "kind === 'entry' ? []", 'true ? []', "install();assert.throws(()=>stub.writeFileSync(T+'/in-link','bad'),{code:'EHERMETIC'});"],
  ['F3d dangling referent falls back to entry', '=> walk(p, options);', '=> nodeFs.existsSync(p) ? walk(p, options) : entryPath(p, options);', "install();assert.throws(()=>stub.writeFileSync(T+'/dangling','bad'),{code:'EHERMETIC'});"],
  ['F3d ignores dangling intermediate symlink', 'const target = nodeFs.readlinkSync(prefix);', 'if (!nodeFs.existsSync(prefix)) return prefix; const target = nodeFs.readlinkSync(prefix);', "install();assert.throws(()=>stub.mkdirSync(T+'/intermediate/x'),{code:'EHERMETIC'});"],
  ['F3d unresolved becomes outside', "if (p === null) return { id: 'unresolved' };", 'if (p === null) continue;', "install();assert.throws(()=>stub.writeFileSync(T+'/loop','bad'),{code:'EHERMETIC'});"],
  ['F1b drop recording mkdir', 'mkdir(env.WE_HERMETIC_VIOLATIONS_DIR, { recursive: true })', 'undefined', 'recorder();'],
  ['F1b drop recording append', "append(join(env.WE_HERMETIC_VIOLATIONS_DIR, 'violations.tsv'), line)", 'undefined', 'recorder();'],
  ['F1b override test id', "clean(env.WE_HERMETIC_TEST_ID || 'unattributed')", "'wrong-test'", 'recorder();'],
  ['F2 keep live inherited root', "inherited === undefined || liveWriteTarget(inherited, ctx, 'content')", 'inherited === undefined', "assert.equal(m.fixtureRootValue({inherited:S,privatePath:T,ctx}),T);"],
  ['F2 root classification entry only', "liveWriteTarget(inherited, ctx, 'content')", "liveWriteTarget(inherited, ctx, 'entry')", "assert.equal(m.fixtureRootValue({inherited:T+'/in-link',privatePath:T,ctx}),T);"],
  ['F3 drop checkout exemption', 'if ([...ctx.exempt,', 'if (false && [...ctx.exempt,', "assert.equal(m.liveWriteTarget(ctx.repo+'/x',ctx,'content'),null);"],
  ['F3b node_modules exemption', "if (typeof path === 'number' || path == null) return null;", "if (typeof path === 'number' || path == null || String(path).includes('/node_modules/')) return null;", "assert.ok(m.liveWriteTarget(S+'/node_modules/x',ctx,'content'));"],
  ['F5 report permits writes', 'if (!isUnderTest(env) || !isHermetic(env))', "if (!isUnderTest(env) || !isHermetic(env) || env.WE_HERMETIC_MODE==='report')", "install({VITEST:'true',WE_HERMETIC_MODE:'report'});assert.throws(()=>stub.appendFileSync(L,'bad'),{code:'EHERMETIC'});"],
  ['F10 extras replace real roots', '[...ctx.roots.filter(r => ids.includes(r.id)),', '[...[],', "assert.ok(m.liveWriteTarget("+"JSON_HOME"+"+'/workspace/.lanes/x',ctx,'content'));"],
  ['F6 append is not idempotent', 'return matches.length ? value :', 'return false ? value :', "assert.equal(m.fenceNodeOptions(m.fenceNodeOptions('')),m.fenceNodeOptions(''));"],
  ['F6 removal touches other bytes', 'return value;', 'return value.trim();', "assert.equal(m.fenceNodeOptions(' --trace-warnings ',{enabled:false}),' --trace-warnings ');"],
  ['F9 stream refuses only after returning', 'if (op === \'open\' &&', "if (op === 'createWriteStream') return; if (op === 'open' &&", "install();assert.throws(()=>stub.createWriteStream(L),{code:'EHERMETIC'});"],
];
it.each(fenceMutants)('mutant %s is killed against a scratch pool', (_name, from, to, assertion) => {
  const source = fenceSource; expect(source).toContain(from);
  fs.symlinkSync(join(outside, 'f'), join(pool, 'out-link')); fs.symlinkSync(log, join(outside, 'in-link'));
  fs.symlinkSync(join(pool, 'missing'), join(outside, 'dangling')); fs.symlinkSync(join(pool, 'missing-dir'), join(outside, 'intermediate')); fs.symlinkSync('loop', join(outside, 'loop'));
  for (const [label, text, expected] of [['baseline', source, 0], ['mutant', source.replace(from, to), 1]]) {
    const file = join(outside, `${label}.mjs`);
    fs.writeFileSync(file, text.replace(/from '(\.\/[^']+)'/g, (_, p) => `from '${pathToFileURL(resolve(sourceRoot, 'scripts/lib', p)).href}'`));
    const r = child(`const m=await import(${JSON.stringify(pathToFileURL(file).href)});
      const ctx=m.fenceContext({realHome:${JSON.stringify(home)},repoRoot:${JSON.stringify(join(home, 'workspace/.lanes/lane-fixture'))},settings:${JSON.stringify(settingsFor(home))},extraRoots:S});
      const stub=Object.fromEntries([...m.WRITE_OPS,'createWriteStream'].flatMap(op=>[[op,()=>0],[op+'Sync',()=>0]])),stubP=Object.fromEntries(m.WRITE_OPS.map(op=>[op,async()=>0]));
      function install(env={VITEST:'true'}) {m.installLiveWriteFence({fs:stub,fsPromises:stubP,ctx,env,record:()=>{}})}
      function recorder(){const calls=[];stub.mkdirSync=()=>calls.push('mkdir');stub.appendFileSync=(_p,line)=>calls.push(line);m.installLiveWriteFence({fs:stub,fsPromises:stubP,ctx,env:{VITEST:'true',WE_HERMETIC_TEST_ID:'probe',WE_HERMETIC_VIOLATIONS_DIR:T+'/viol'}});assert.throws(()=>stub.writeFileSync(L,'bad'),{code:'EHERMETIC'});assert.equal(calls.length,2);assert.equal(calls[0],'mkdir');assert.match(calls[1],/^probe\\tfs.writeFileSync\\t/)}
      ${assertion.replace('JSON_HOME', JSON.stringify(home))}`, { NODE_OPTIONS: `--import=${pathToFileURL(bootstrap).href}` });
    expect(r.status, label+' '+r.stderr).toBe(expected);
    if (expected) expect(r.stderr).toContain('AssertionError'); unchanged();
  }
});

const offRemoval = 'process.env.NODE_OPTIONS = fenceNodeOptions(process.env.NODE_OPTIONS, { enabled: false });';
const setupMutants = [
  ['F8 appends when off', s => s.replace(offRemoval, 'process.env.NODE_OPTIONS = fenceNodeOptions(process.env.NODE_OPTIONS);'), { off: true }],
  ['F8 keeps inherited preload', s => s.replace(offRemoval, ''), { off: true, inheritedFence: true }],
  ['F8 leaves hermetic decision stripped', s => s.replace("process.env[HERMETIC_ENV] = '0';", ''), { off: true }],
  ['F8 restores every stripped key', s => s.replace("process.env[HERMETIC_ENV] = '0';", "Object.assign(process.env, ambientEnv); process.env[HERMETIC_ENV] = '0';"), { off: true }],
  ['F7 reads home after patch', s => s.replace('const REAL_HOME = realUserInfo().homedir;', '').replace('syncBuiltinESMExports();', 'syncBuiltinESMExports(); const REAL_HOME = os.userInfo().homedir;'), { kind: 'bootstrap' }],
  ['F7b ignores stop', s => s.replace('settings: hermeticSettings, stop', 'settings: hermeticSettings'), { kind: 'bootstrap' }],
  ['F8 live-suite retains preload', s => s.replace(offRemoval, ''), { off: true, sandbox: false, inheritedFence: true }],
];
it.each(setupMutants)('mutant %s is killed by the fixture bootstrap probe', (_name, setupEdit, options) => {
  const inherited = join(home, 'workspace', '.lanes', 'fence-missing', 'x');
  const original = setupSource; expect(setupEdit(original)).not.toBe(original);
  const r = nested({ ...options, inherited, setupEdit }); expect(r.status, r.output).not.toBe(0);
  expect(r.output).toMatch(/AssertionError|unresolved-root|live GitHub\/backlog access in test/);
}, 120_000);

it.each([
  ['debt from env', 'inDebt = debtFiles.has(file);', 'inDebt = Boolean(process.env.WE_HERMETIC_DEBT);'],
  ['debt ignored', 'inDebt = debtFiles.has(file);', 'inDebt = false;'],
  ['debt applied without settings', 'inDebt = debtFiles.has(file);', 'inDebt = true;'],
  ['guardFs stubs omitted', 'fs: guardFs.fs, fsPromises: guardFs.fsPromises, fetchHost: guardFs.fetchHost,', 'fs, fsPromises, fetchHost: globalThis,'],
])('F1d mutant %s is killed by debt/control and outer guard state checks', (_name, from, to) => {
  const source = hermeticVitestSource; expect(source).toContain(from);
  for (const [label, text, expected] of [['baseline', source, 0], ['mutant', source.replace(from, to), 1]]) {
    const file = join(outside, `harness-${label}.mjs`);
    fs.writeFileSync(file, text.replace(/from '(\.\/[^']+)'/g, (_, p) => `from '${pathToFileURL(resolve(sourceRoot, 'scripts/lib', p)).href}'`));
    const r = child(`const h=await import(${JSON.stringify(pathToFileURL(file).href)});
      const {installHermeticGuards}=await import(${JSON.stringify(pathToFileURL(join(sourceRoot, 'scripts/lib/hermetic-tests.mjs')).href)});
      const {syncBuiltinESMExports}=await import('node:module'),{spawnSync}=await import('node:child_process');
      const outerCtx={roots:[],exempt:[]}; const outer=installHermeticGuards({fs,fsPromises:fs.promises,fetchHost:null,syncBuiltinESMExports,state:{ctx:outerCtx,enabled:true,enforce:true,onViolation:()=>{}}});
      for(const debt of [true,false]) {
        const repo=T+'/'+${JSON.stringify(label)}+'-'+debt, testFile='scripts/__fixtures__/fence-debt-probe.test.mjs';fs.mkdirSync(repo+'/scripts/__fixtures__',{recursive:true});fs.writeFileSync(repo+'/'+testFile,'');
        fs.writeFileSync(repo+'/scripts/hermetic-tests.settings.json',JSON.stringify({...${JSON.stringify(settingsFor(home))},hermeticDebt:{files:debt?[{file:testFile,reason:'temporary debt to prove the lifecycle'}]:[]}}));
        const hooks={},dir=repo+'/viol';h.setupHermeticTestFile({repoRoot:repo,ambient:{},violationsDir:dir,guardFs:{fs:{},fsPromises:{},fetchHost:null},beforeEach:f=>hooks.before=f,afterEach:f=>hooks.after=f,afterAll:f=>hooks.end=f,expect:{getState:()=>({testPath:repo+'/'+testFile,currentTestName:'debt probe'})}});
        assert.equal(outer.ctx,outerCtx);hooks.before();
        const c=spawnSync(process.execPath,['-e',"try{require('fs').appendFileSync(process.env.FENCE_LOG,'bad')}catch{}"],{cwd:T,env:{...process.env,FENCE_LOG:L,NODE_OPTIONS:${JSON.stringify(env.NODE_OPTIONS)}},encoding:'utf8',timeout:10000,maxBuffer:1048576});assert.ifError(c.error);assert.equal(c.status,0,c.stderr);
        assert.equal(fs.readFileSync(dir+'/violations.tsv','utf8').split('\\t')[0],process.env.WE_HERMETIC_TEST_ID);
        if(debt)assert.doesNotThrow(hooks.after);else assert.throws(hooks.after,/live GitHub\\/backlog access in test/);hooks.end();
      }`, { NODE_OPTIONS: `--import=${pathToFileURL(bootstrap).href}` });
    expect(r.status, label+' '+r.stderr).toBe(expected); if (expected) expect(r.stderr).toContain('AssertionError'); unchanged();
  }
});
