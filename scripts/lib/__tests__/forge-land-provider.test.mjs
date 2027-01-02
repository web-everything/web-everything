/**
 * @file forge-land-provider.test.mjs — the land arc's forge port (#3585).
 *
 * Same two properties `review-label-provider.test.mjs` splits, for the same reason:
 *   1. THE ADAPTER IS FAITHFUL — the argv `gh` receives is byte-identical to what `pr-land.mjs`'s `ghC`
 *      executed inline before the port existed. Asserted here, against literals.
 *   2. THE CALLER'S ORDERING/GUARDS are `pr-land.mjs`'s own property, pinned in `pr-land.test.mjs` against the
 *      pure decision functions (`decideHoldReadyStrip`, `pollVerdict`, …) — not re-asserted here.
 */

import { describe, it, expect, vi } from 'vitest';
import * as ghThrottle from '../gh-throttle.mjs';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { REVIEW_POLICY } from '../review-policy.mjs';
import { GH_ARGV, createGhLandProvider, mergeMethodFlag, buildCreateArgs, buildMergeArgs, buildAddLabelArgs } from '../forge-land-provider.mjs';

describe('GH_ARGV is byte-identical to the pre-port inline calls', () => {
  it('finds an existing open PR by head', () => {
    expect(GH_ARGV.listOpenByHead('lane/2153-x'))
      .toEqual(['pr', 'list', '--head', 'lane/2153-x', '--state', 'open', '--json', 'number']);
  });

  it('reads a PR with whatever --json field list the caller asks for', () => {
    expect(GH_ARGV.viewPr(7, 'body')).toEqual(['pr', 'view', '7', '--json', 'body']);
    expect(GH_ARGV.viewPr(7, 'labels')).toEqual(['pr', 'view', '7', '--json', 'labels']);
    expect(GH_ARGV.viewPr(7, 'mergeable,mergeStateStatus')).toEqual(['pr', 'view', '7', '--json', 'mergeable,mergeStateStatus']);
  });

  it('edits the body with --body, never --body-file', () => {
    expect(GH_ARGV.editBody(7, 'new body')).toEqual(['pr', 'edit', '7', '--body', 'new body']);
  });

  it('removes one label', () => {
    expect(GH_ARGV.removeLabel(7, 'ready-to-merge')).toEqual(['pr', 'edit', '7', '--remove-label', 'ready-to-merge']);
  });

  it.each(['ready-to-merge', 'Ready: v1.2_/ok-0', '0'])('preserves the plain ASCII label %j', label => {
    expect(buildCreateArgs({ base: 'main', head: 'lane/fixture', labels: [label] }).at(-1)).toBe(label);
    expect(buildAddLabelArgs({ pr: 7, label }).at(-1)).toBe(label);
    expect(GH_ARGV.removeLabel(7, label).at(-1)).toBe(label);
  });

  it.each(['one,two', '"one"', "'one'", 'one\ntwo', 'one\rtwo', 'one\u2028two', 'one\u2029two',
    'review:changeſ', 'review:blocKed', 'réady', 'ｒeady', 'go\u200b', 'go\t', 'go\0', 'go\n',
    '`go`', '--go', '../go', ' go'])('refuses a non-plain label %j at every edit boundary', label => {
    expect(() => buildCreateArgs({ base: 'main', head: 'lane/fixture', labels: [label] })).toThrow(/one plain label/);
    expect(() => buildAddLabelArgs({ pr: 7, label })).toThrow(/one plain label/);
    expect(() => GH_ARGV.removeLabel(7, label)).toThrow(/one plain label/);
    const exec = vi.fn();
    const provider = createGhLandProvider({ exec });
    expect(() => provider.addLabel(7, label)).toThrow(/one plain label/);
    expect(() => provider.removeLabel(7, label)).toThrow(/one plain label/);
    expect(exec).not.toHaveBeenCalled();
  });

  it('creates a label WITHOUT --force — pr-land recreates best-effort, never force-updates', () => {
    expect(GH_ARGV.labelCreate('ready-to-merge', { color: '0E8A16', description: 'go' }))
      .toEqual(['label', 'create', 'ready-to-merge', '--color', '0E8A16', '--description', 'go']);
  });

  it('reads the required checks only', () => {
    expect(GH_ARGV.requiredChecks(7)).toEqual(['pr', 'checks', '7', '--required', '--json', 'state,bucket']);
  });

  it('clamps the ruling-needed description to GitHub’s limit', () => {
    const description = 'AI review parked with confirmed findings that need an operator ruling on the current head (auto-managed)';
    const argv = GH_ARGV.labelCreate('advisory:ruling-needed', { color: 'ededed', description });
    const value = argv[argv.indexOf('--description') + 1];
    expect(value.length).toBeLessThanOrEqual(100);
    expect(value.endsWith('…')).toBe(true);
    expect(value).toBe(description.slice(0, 99) + '…');
  });

  it('re-exports the pre-existing pure builders unchanged', () => {
    expect(mergeMethodFlag('squash')).toBe('--squash');
    expect(buildCreateArgs({ base: 'main', head: 'lane/2153-x' })).toEqual(['pr', 'create', '--base', 'main', '--head', 'lane/2153-x', '--fill']);
    expect(buildMergeArgs({ pr: 4, method: 'merge' })).toEqual(['pr', 'merge', '4', '--merge', '--delete-branch']);
    expect(buildAddLabelArgs({ pr: 60, label: 'ready-to-merge' })).toEqual(['pr', 'edit', '60', '--add-label', 'ready-to-merge']);
  });

  // draft-first PRs (operator-approved 2026-09-27)
  it('buildCreateArgs appends --draft only when draft is explicitly true', () => {
    expect(buildCreateArgs({ base: 'main', head: 'lane/2153-x', draft: true }))
      .toEqual(['pr', 'create', '--base', 'main', '--head', 'lane/2153-x', '--fill', '--draft']);
    expect(buildCreateArgs({ base: 'main', head: 'lane/2153-x', draft: false }))
      .toEqual(['pr', 'create', '--base', 'main', '--head', 'lane/2153-x', '--fill']);
    expect(buildCreateArgs({ base: 'main', head: 'lane/2153-x' }))
      .toEqual(['pr', 'create', '--base', 'main', '--head', 'lane/2153-x', '--fill']);
  });

  it('buildCreateArgs never emits a "--draft=..." valued flag — only the bare presence flag', () => {
    const args = buildCreateArgs({ base: 'main', head: 'lane/2153-x', title: 't', body: 'b', draft: true });
    expect(args).toEqual(['pr', 'create', '--base', 'main', '--head', 'lane/2153-x', '--title', 't', '--body', 'b', '--draft']);
    expect(args.some((a) => a.startsWith('--draft='))).toBe(false);
  });
});

describe('the gh adapter', () => {
  it('default executor leaves timeouts to the operator hold policy for create, edit, and label calls', () => {
    const run = vi.spyOn(ghThrottle, 'runGhSync').mockReturnValue('[]');
    try {
      const provider = createGhLandProvider({ cwd: '/fixture' });
      provider.create({ base: 'main', head: 'lane/control' });
      provider.editBody(7, 'updated');
      provider.addLabel(7, 'fixture-label');
      provider.ensureLabel('fixture-label', { color: 'ededed', description: 'fixture' });
      provider.createHeld({ base: 'main', head: 'lane/held', draft: true });
      expect(run).toHaveBeenCalledTimes(5);
      for (const [, options] of run.mock.calls) {
        expect(options).not.toHaveProperty('timeout');
        expect(options).not.toHaveProperty('killSignal');
      }
      expect(run.mock.calls[4][1].throttle.maxAttempts).toBe(1);
    } finally { run.mockRestore(); }
  });

  it('tells gh the bound repository, read at each call, and nothing when there is none', () => {
    const run = vi.spyOn(ghThrottle, 'runGhSync').mockReturnValue('[]');
    try {
      let bound = null;
      const provider = createGhLandProvider({ cwd: '/fixture', repo: () => bound });
      provider.removeLabel(7, 'one');
      bound = 'made-up/repo';
      provider.removeLabel(7, 'two');
      expect(run.mock.calls[0][1]).not.toHaveProperty('env');
      expect(run.mock.calls[1][1].env.GH_REPO).toBe('made-up/repo');
    } finally { run.mockRestore(); }
  });

  it('shells the exact argv GH_ARGV builds for each named op', () => {
    const seen = [];
    const p = createGhLandProvider({ cwd: '/repo', exec: (args) => { seen.push(args); return '[]'; } });
    p.listOpenByHead('lane/2153-x');
    p.viewPr(7, 'body');
    p.editBody(7, 'x');
    p.removeLabel(7, 'ready-to-merge');
    p.ensureLabel('ready-to-merge', { color: '0E8A16', description: 'go' });
    p.requiredChecks(7);
    expect(seen).toEqual([
      GH_ARGV.listOpenByHead('lane/2153-x'),
      GH_ARGV.viewPr(7, 'body'),
      GH_ARGV.editBody(7, 'x'),
      GH_ARGV.removeLabel(7, 'ready-to-merge'),
      GH_ARGV.labelCreate('ready-to-merge', { color: '0E8A16', description: 'go' }),
      GH_ARGV.requiredChecks(7),
    ]);
  });

  it('create builds argv via buildCreateArgs and returns whatever exec hands back', () => {
    // exec is the trim boundary (the default exec trims, matching ghC before this port existed) — create()
    // itself does no further processing, so a stub exec's raw return passes straight through.
    const seen = [];
    const p = createGhLandProvider({ cwd: '/repo', exec: (args) => { seen.push(args); return 'https://github.com/o/n/pull/42'; } });
    expect(p.create({ base: 'main', head: 'lane/2153-x' })).toBe('https://github.com/o/n/pull/42');
    expect(seen).toEqual([buildCreateArgs({ base: 'main', head: 'lane/2153-x' })]);
  });

  it('listOpenByHead / viewPr / requiredChecks parse the JSON they get back', () => {
    const p = createGhLandProvider({ cwd: '/repo', exec: () => JSON.stringify([{ number: 9 }]) });
    expect(p.listOpenByHead('lane/x')).toEqual([{ number: 9 }]);
    expect(p.requiredChecks(9)).toEqual([{ number: 9 }]);
  });

  it('viewPr returns the parsed object as-is, for the caller to pick its own field', () => {
    const p = createGhLandProvider({ cwd: '/repo', exec: () => JSON.stringify({ body: 'hello' }) });
    expect(p.viewPr(9, 'body')).toEqual({ body: 'hello' });
  });

  it('addLabel is a no-op given a null label or PR (the --no-label / no-PR guard, via buildAddLabelArgs)', () => {
    let called = false;
    const p = createGhLandProvider({ cwd: '/repo', exec: () => { called = true; return ''; } });
    expect(p.addLabel(60, null)).toBe(null);
    expect(p.addLabel(null, 'ready-to-merge')).toBe(null);
    expect(called).toBe(false);
  });

  it('addLabel builds argv via buildAddLabelArgs from (pr, label)', () => {
    const seen = [];
    const p = createGhLandProvider({ cwd: '/repo', exec: (args) => { seen.push(args); return ''; } });
    p.addLabel(60, 'ready-to-merge');
    expect(seen).toEqual([buildAddLabelArgs({ pr: 60, label: 'ready-to-merge' })]);
  });

  it('#3383: create() opts the exec call into header self-calibration; every other method does not', () => {
    const seenCallOpts = [];
    const p = createGhLandProvider({ cwd: '/repo', exec: (args, callOpts) => { seenCallOpts.push(callOpts); return '[]'; } });
    p.create({ base: 'main', head: 'lane/2153-x' });
    expect(seenCallOpts[0]).toEqual({ throttle: { op: 'pr-create', calibrateHeaders: true } });

    p.listOpenByHead('lane/x');
    p.viewPr(7, 'body');
    p.editBody(7, 'x');
    p.removeLabel(7, 'l');
    p.ensureLabel('l', { color: 'c', description: 'd' });
    p.requiredChecks(7);
    p.addLabel(60, 'ready-to-merge');
    // every OTHER method calls exec with just the one argument — no second (throttle) argument at all.
    expect(seenCallOpts.slice(1)).toEqual([undefined, undefined, undefined, undefined, undefined, undefined, undefined]);
  });

  it('never adds a --repo flag — pr-land relies on gh inferring the repo from cwd, unlike review-label-provider', () => {
    expect(GH_ARGV.listOpenByHead('lane/x')).not.toContain('--repo');
    expect(GH_ARGV.viewPr(7, 'body')).not.toContain('--repo');
    expect(GH_ARGV.editBody(7, 'x')).not.toContain('--repo');
    expect(GH_ARGV.removeLabel(7, 'l')).not.toContain('--repo');
    expect(GH_ARGV.labelCreate('l', { color: 'c', description: 'd' })).not.toContain('--repo');
    expect(GH_ARGV.requiredChecks(7)).not.toContain('--repo');
  });
});

describe('producer review holds remove stale readiness atomically', () => {
  it.each(['review:pending', 'review:human', 'review:changes'])('%s strips old-head readiness in the hold write', label => {
    const calls = [];
    const provider = createGhLandProvider({ exec: args => {
      calls.push(args);
      return args[1] === 'view' ? JSON.stringify({ labels: [{ name: 'ready-to-merge' }] }) : '';
    } });
    provider.addLabel(60, label);
    expect(calls).toEqual([
      ['pr', 'view', '60', '--json', 'labels'],
      ['pr', 'edit', '60', '--add-label', label, '--remove-label', 'ready-to-merge'],
    ]);
  });
});


describe('OPDW held-draft provider', () => {
  const opts = { color: 'ededed', description: 'Operator promotion hold' };
  it('OPDW1 requests the promotion hold in the create argv', () => {
    expect(buildCreateArgs({ base: 'main', head: 'lane/held', draft: true, labels: ['review-status:draft-withdrawn'] }))
      .toEqual(['pr', 'create', '--base', 'main', '--head', 'lane/held', '--fill', '--draft', '--label', 'review-status:draft-withdrawn']);
  });
  it.each(['absent', 'exists', 'concurrent'])('OPDW2a/b/c label %s can be ensured', state => {
    const calls = [];
    const p = createGhLandProvider({ cwd: '/fixture', exec: args => {
      calls.push(args);
      if (args[1] === 'create' && state !== 'absent') throw new Error('already exists');
      return args[1] === 'list' ? '[{"name":"hold"}]' : '';
    } });
    expect(() => p.ensureHoldLabel('hold', opts)).not.toThrow();
    expect(calls[0]).toEqual(['label', 'create', 'hold', '--color', 'ededed', '--description', opts.description]);
    if (state !== 'absent') expect(calls[1]).toEqual(['label', 'list', '--search', 'hold', '--json', 'name']);
  });
  it.each(['[]', '[{"name":"hold-other"}]', 'null', 'garbage'])('OPDW2d unavailable label fails closed: %s', output => {
    const p = createGhLandProvider({ cwd: '/fixture', exec: args => {
      if (args[1] === 'create') throw new Error('denied');
      return output;
    } });
    expect(() => p.ensureHoldLabel('hold', opts)).toThrowError(expect.objectContaining({ code: 'draft-hold-label-unavailable' }));
  });
  it('OPDW25 createHeld sets the one-attempt ceiling, ordinary create keeps its options', () => {
    const calls = [];
    const p = createGhLandProvider({ cwd: '/fixture', exec: (args, options) => { calls.push(options); return ''; } });
    p.createHeld({ base: 'main', head: 'lane/held', draft: true });
    p.create({ base: 'main', head: 'lane/control' });
    expect(calls).toEqual([{ throttle: { op: 'pr-create', calibrateHeaders: true, maxAttempts: 1 } },
      { throttle: { op: 'pr-create', calibrateHeaders: true } }]);
  });
  it.each(['open', 'all'])('OPDW28 listByHead exact argv %s', state => {
    const calls = [];
    const p = createGhLandProvider({ cwd: '/fixture', exec: args => { calls.push(args); return '[]'; } });
    expect(p.listByHead('lane/held', { state })).toEqual([]);
    expect(calls).toEqual([['pr', 'list', '--head', 'lane/held', '--state', state, '--json', 'number,isDraft,state']]);
  });
  it('OPDW31 reads complete check-runs and statuses for the exact head', () => {
    const sha = 'a'.repeat(40), calls = [];
    const p = createGhLandProvider({ cwd: '/fixture', exec: args => {
      calls.push(args);
      return args[1].split('?')[0].endsWith('check-runs') ? '[{"total_count":0,"check_runs":[]}]' : '[[]]';
    } });
    expect(p.headChecks(sha)).toEqual({ checkRuns: [], statuses: [] });
    expect(calls).toEqual([
      ['api', `repos/{owner}/{repo}/commits/${sha}/check-runs?filter=all`, '--paginate', '--slurp'],
      ['api', `repos/{owner}/{repo}/commits/${sha}/statuses`, '--paginate', '--slurp'],
    ]);
  });
  it.each(['[]', '[{"total_count":1,"check_runs":[]}]', '[{"total_count":0}]'])('OPDW31c partial checks refuse %s', output => {
    const p = createGhLandProvider({ cwd: '/fixture', exec: () => output });
    expect(() => p.headChecks('a'.repeat(40))).toThrow();
  });
});


describe('OPDW25 whole provider/outer throttle/shim chain', () => {
  it.each([['createHeld', 1], ['create', 2]])('OPDW25/25b %s executes %i underlying creates', (method, count) => {
    const dir = mkdtempSync(join(tmpdir(), 'held-replay-'));
    const source = resolve(dirname(fileURLToPath(import.meta.url)), '..');
    const preload = join(dir, 'preload.mjs'), binary = join(dir, 'real-gh'), shim = join(dir, 'gh');
    writeFileSync(preload, `import fs from 'node:fs'; import os from 'node:os'; import cp from 'node:child_process'; import {syncBuiltinESMExports} from 'node:module';
      const read = fs.readFileSync; os.homedir = () => ${JSON.stringify(dir)};
      fs.readFileSync = (p, ...a) => String(p).endsWith('review-policy.contract.json') ? ${JSON.stringify(JSON.stringify(REVIEW_POLICY))} : String(p).endsWith('.json') && !String(p).startsWith(${JSON.stringify(dir)}) ? '{}' : read(p, ...a);
      Date.now = () => 1800000000000; os.hostname = () => 'fixture-host';
      const exec = cp.execFileSync, spawn = cp.spawnSync;
      cp.execFileSync = (cmd, args, opts) => {
        if (cmd === 'gh') return exec(cmd,args,opts);
        if (/ps$/.test(cmd)) return 'fixture-start';
        throw Error('unexpected external process: '+cmd);
      };
      cp.spawnSync = (cmd,args,opts) => {
        if (cmd === ${JSON.stringify(binary)} || cmd === ${JSON.stringify(process.execPath)}) return spawn(cmd,args,opts);
        throw Error('unexpected external spawn: '+cmd);
      };
      syncBuiltinESMExports();`);
    writeFileSync(binary, `#!${process.execPath}
      const fs = require('node:fs'); const path = ${JSON.stringify(join(dir, 'calls'))};
      const n = fs.existsSync(path) ? Number(fs.readFileSync(path)) : 0; fs.writeFileSync(path, String(n+1));
      if (!n) { process.stderr.write('secondary rate limit'); process.exit(1); }
      console.log('https://example.invalid/pull/7');`, { mode: 0o700 });
    writeFileSync(shim, `#!${process.execPath}
      require('node:child_process').spawnSync(${JSON.stringify(process.execPath)}, ['--import', ${JSON.stringify(preload)},
      ${JSON.stringify(join(source, 'gh-throttle.mjs'))}, ...process.argv.slice(2)], {stdio:'inherit'}).status === 0 || process.exit(1);`, { mode: 0o700 });
    const driver = join(dir, 'driver.mjs');
    writeFileSync(driver, `import {createGhLandProvider} from ${JSON.stringify(pathToFileURL(join(source, 'forge-land-provider.mjs')).href)};
      try { createGhLandProvider({cwd: process.cwd()})[${JSON.stringify(method)}]({base:'main',head:'lane/fixture',draft:true}); } catch(e) { console.error(e.message); }`);
    try {
      const child = spawnSync(process.execPath, ['--import', preload, driver], { cwd: dir, encoding: 'utf8', timeout: 15000, maxBuffer: 1024*1024,
        env: { PATH: dir, HOME: dir, TMPDIR: dir, WE_COORDINATION_ROOT: dir, WE_PLATFORM_PREFERENCES_FILE: join(dir,'prefs.json'),
          WE_GH_THROTTLE_GH_BIN: binary, WE_GH_THROTTLE_LOCK_ROOT: join(dir, 'locks'), WE_GH_THROTTLE_CAP: '4',
          WE_GH_THROTTLE_POINTS_ALGORITHM: 'window', WE_GH_THROTTLE_RETRY_MAX_ATTEMPTS: '2',
          WE_GH_THROTTLE_RETRY_BASE_MS: '1', WE_GH_THROTTLE_RETRY_CAP_MS: '1', WE_GH_THROTTLE_COST_HEADERS: '0', WE_POLICY_CASCADE_LOG: '0' } });
      expect(child.error, child.stderr).toBeUndefined();
      expect(child.status, child.stderr).toBe(0);
      expect(Number(readFileSync(join(dir,'calls'), 'utf8')), child.stderr).toBe(count);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

it('OPDW32 held-draft reads request fresh evidence while ordinary reads keep their options', () => {
  const calls=[];
  const provider=createGhLandProvider({cwd:'/fixture',exec:(args,opts)=>{
    calls.push({args,opts});
    if(args[1]?.includes('check-runs'))return '[{"total_count":0,"check_runs":[]}]';
    if(args[1]?.endsWith('/statuses'))return '[[]]';
    if(args[1]==='graphql')return JSON.stringify({data:{repository:{pullRequest:{comments:{totalCount:0}}}}});
    return '[]';
  }});
  provider.listByHead('lane/fixture',{state:'open'});
  provider.listByHead('lane/fixture',{state:'all'});
  provider.headChecks('a'.repeat(40));
  provider.readParkComments(7,{repo:'fixture/repo'});
  provider.viewPr(7,'labels',{fresh:true});
  provider.viewPr(7,'isDraft,labels,comments,state,headRefOid',{fresh:true});
  expect(calls.map(c=>c.opts)).toEqual(Array.from({length:8},()=>({throttle:{noMemo:true}})));
  calls.length=0;
  provider.viewPr(7,'labels');
  provider.viewPr(7,'labels',{fresh:false});
  provider.listOpenByHead('lane/fixture');
  provider.requiredChecks(7);
  provider.addLabel(7,'fixture-label');
  expect(calls.map(c=>c.opts)).toEqual([undefined,undefined,undefined,undefined,undefined]);
});


describe('OPDW4 complete park-marker evidence',()=>{
  it('reads and counts the full trusted thread through the shared paged reader',()=>{
    const calls=[];
    const p=createGhLandProvider({cwd:'/fixture',exec:a=>{
      calls.push(a);
      if(a[1]==='graphql')return JSON.stringify({data:{repository:{pullRequest:{comments:{totalCount:1}}}}});
      return JSON.stringify([{node_id:'C_1',body:'<!-- operator-park -->',user:{login:'fixture-operator'}}]);
    }});
    expect(p.readParkComments(7,{repo:'fixture/repo'})).toEqual([expect.objectContaining({id:'C_1'})]);
    expect(calls[0]).toEqual(['api','repos/fixture/repo/issues/7/comments?per_page=100&page=1']);
    expect(calls).toHaveLength(2);
  });
  it('refuses a capped thread so the operator must inspect its complete evidence',()=>{
    const p=createGhLandProvider({cwd:'/fixture',exec:()=>JSON.stringify(Array.from({length:100},(_,i)=>({node_id:'C_'+i,body:'text',user:{login:'fixture-operator'}})))});
    expect(()=>p.readParkComments(7,{repo:'fixture/repo',maxPages:1})).toThrow(/page cap/);
  });
});


describe('OPDW10 body IO uses the held-draft action boundary',()=>{
  it('checks live state before every body edit, including backfill helpers',()=>{
    const calls=[];
    const p=createGhLandProvider({cwd:'/fixture',beforeBodyWrite:pr=>calls.push(['check',pr]),exec:a=>{calls.push(a);return '';}});
    p.editBody(7,'updated');
    expect(calls).toEqual([['check',7],['pr','edit','7','--body','updated']]);
  });
  it('body read failure reaches the terminal caller handler before a legacy best-effort catch',()=>{
    const terminal=new Error('terminal refusal');
    const p=createGhLandProvider({cwd:'/fixture',onBodyError:(pr,error)=>{expect(pr).toBe(7);expect(error.message).toBe('unreadable');throw terminal;},exec:()=>{throw Error('unreadable');}});
    expect(()=>p.viewPr(7,'body')).toThrow(terminal);
  });
});
