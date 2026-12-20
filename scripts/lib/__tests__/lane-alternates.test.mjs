import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readFileSync, existsSync, symlinkSync, realpathSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { canonicalRepoSlug, sameRepoUrl, ensureLaneAlternates, poolNameFromLanePath, findPrimaryForPool, constellationOwners } from '../lane-alternates.mjs';
import { CONSTELLATION_REPOS, PENDING_REPOS } from '../constellation-repos.mjs';
import { boundedGitCommand } from '../git-bounded.mjs';
import { keepAliveScript } from '../test-keepalive.mjs';

let root;
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'lane-alt-')); });
afterEach(() => { rmSync(root, { recursive: true, force: true }); });
const mkRepo = (dir) => { mkdirSync(join(dir, '.git', 'objects'), { recursive: true }); return dir; };

describe('canonical origin match', () => {
  it('treats the chalbert redirect, the org URL, https and ssh as one repo', () => {
    expect(sameRepoUrl('git@github.com:chalbert/web-everything.git', 'git@github.com:web-everything/web-everything.git')).toBe(true);
    expect(sameRepoUrl('https://github.com/chalbert/web-everything', 'git@github.com:web-everything/web-everything.git')).toBe(true);
    expect(canonicalRepoSlug('git@github.com:chalbert/web-everything.git')).toBe('github.com/web-everything/web-everything');
  });
  it('keeps different repos apart', () => {
    expect(sameRepoUrl('git@github.com:chalbert/web-everything.git', 'git@github.com:chalbert/plateau-app.git')).toBe(false);
    expect(sameRepoUrl('git@github.com:other/web-everything.git', 'git@github.com:web-everything/web-everything.git')).toBe(false);
  });
});

describe('ensureLaneAlternates', () => {
  it('writes alternates for a lane that has none, and leaves objects alone', () => {
    const primary = mkRepo(join(root, 'primary')), lane = mkRepo(join(root, 'lane-1'));
    writeFileSync(join(lane, '.git', 'objects', 'keep'), 'x');
    const r = ensureLaneAlternates({ laneDir: lane, referencePath: primary, laneOrigin: 'git@github.com:chalbert/web-everything.git', referenceOrigin: 'git@github.com:web-everything/web-everything.git' });
    expect(r.status).toBe('added');
    expect(readFileSync(join(lane, '.git', 'objects', 'info', 'alternates'), 'utf8').trim()).toBe(realpathSync(join(primary, '.git', 'objects')));
    expect(existsSync(join(lane, '.git', 'objects', 'keep'))).toBe(true);
  });
  it('keeps an existing alternate and never switches it', () => {
    const primary = mkRepo(join(root, 'primary')), lane = mkRepo(join(root, 'lane-1'));
    mkdirSync(join(lane, '.git', 'objects', 'info'), { recursive: true });
    writeFileSync(join(lane, '.git', 'objects', 'info', 'alternates'), '/some/other/objects\n');
    expect(ensureLaneAlternates({ laneDir: lane, referencePath: primary }).status).toBe('present');
    expect(readFileSync(join(lane, '.git', 'objects', 'info', 'alternates'), 'utf8')).toBe('/some/other/objects\n');
  });
  it('refuses a reference of a different repository or a missing store', () => {
    const primary = mkRepo(join(root, 'primary')), lane = mkRepo(join(root, 'lane-1'));
    expect(ensureLaneAlternates({ laneDir: lane, referencePath: primary, laneOrigin: 'git@github.com:chalbert/plateau-app.git', referenceOrigin: 'git@github.com:web-everything/web-everything.git' }).status).toBe('skipped');
    expect(ensureLaneAlternates({ laneDir: lane, referencePath: join(root, 'nope') }).status).toBe('skipped');
    expect(existsSync(join(lane, '.git', 'objects', 'info', 'alternates'))).toBe(false);
  });
});

describe('primary lookup for a release run from inside a lane', () => {
  it('reads the pool name from the lane path and finds the workspace checkout by repo name', () => {
    expect(poolNameFromLanePath('/w/.lanes/web-everything/lane-46/scripts')).toBe('web-everything');
    const ws = join(root, 'ws');
    mkRepo(join(ws, 'webeverything')); mkRepo(join(ws, 'other'));
    mkdirSync(join(ws, 'plain'), { recursive: true });
    const origins = { webeverything: 'git@github.com:chalbert/web-everything.git', other: 'git@github.com:x/other.git' };
    const found = findPrimaryForPool({ workspaceDir: ws, poolName: 'web-everything', readOrigin: (d) => origins[d.split('/').pop()] ?? null });
    expect(found.path).toBe(join(ws, 'webeverything'));
    expect(findPrimaryForPool({ workspaceDir: ws, poolName: 'missing', readOrigin: () => null })).toBeNull();
  });
});

describe('git-bounded', () => {
  it('kills the whole process group on timeout, including grandchildren', () => {
    const marker = join(root, 'grandchild.pid');
    const script = `sleep 300 & echo $! > ${marker}; wait`;
    const cmd = boundedGitCommand([], 1000);
    const res = spawnSync(process.execPath, [cmd.args[0], '--timeout-ms=1000', '--', 'sh', '-c', script], { encoding: 'utf8' });
    expect(res.status).toBe(124);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 800); // the reaper fires 300ms after the leader exits
    const pid = Number(readFileSync(marker, 'utf8').trim());
    let alive = true;
    try { process.kill(pid, 0); } catch { alive = false; }
    expect(alive).toBe(false);
  });
  it('passes through the exit status of a fast command', () => {
    const cmd = boundedGitCommand([], 5000);
    expect(spawnSync(process.execPath, [cmd.args[0], '--timeout-ms=5000', '--', 'sh', '-c', 'exit 3']).status).toBe(3);
  });
  it.each(['timeout', 'completion'])('reaps descendants after %s without shell tools on PATH', async (mode) => {
    const marker = join(root, 'shell-free.pids');
    const keepAlive = { anchorPid: process.pid, maxLifetimeMs: 15000 };
    const script = keepAliveScript({ ...keepAlive, prelude: `
      const { spawn } = require('node:child_process');
      const { writeFileSync } = require('node:fs');
      const child = spawn(process.execPath, ['-e', ${JSON.stringify(keepAliveScript(keepAlive))}], { stdio: 'inherit' });
      writeFileSync(${JSON.stringify(marker)}, JSON.stringify([process.pid, child.pid]));
    `, postlude: mode === 'completion' ? 'process.exit(7);' : '' });
    const cmd = boundedGitCommand([], 2000);
    let pids = [];
    const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
    try {
      const result = spawnSync(process.execPath, [cmd.args[0], '--timeout-ms=2000', '--', process.execPath, '-e', script], {
        stdio: 'ignore', timeout: 8000, killSignal: 'SIGKILL',
        env: { ...process.env, PATH: join(root, 'no-shell-tools') },
      });
      // Read before assertions so failed runs can clean up both recorded descendants too.
      pids = JSON.parse(readFileSync(marker, 'utf8'));
      expect(result.error).toBeUndefined();
      expect(result.status).toBe(mode === 'timeout' ? 124 : 7);
      for (let i = 0; i < 50 && pids.some(alive); i++) await new Promise(r => setTimeout(r, 100));
      expect(pids.map(alive)).toEqual([false, false]);
    } finally {
      for (const pid of pids) { try { process.kill(pid, 'SIGKILL'); } catch { /* already reaped */ } }
    }
  }, 15000);
});

describe('hardening', () => {
  it('does not treat another host or an unrelated chalbert repo as the same', () => {
    expect(sameRepoUrl('git@evil.example:web-everything/web-everything.git', 'git@github.com:web-everything/web-everything.git')).toBe(false);
    expect(canonicalRepoSlug('git@github.com:chalbert/plateau-app.git')).toBe('github.com/chalbert/plateau-app');
  });
  it('never writes through a symlinked alternates path', () => {
    const primary = mkRepo(join(root, 'primary')), lane = mkRepo(join(root, 'lane-1'));
    const outside = join(root, 'outside'); mkdirSync(outside);
    mkdirSync(join(lane, '.git', 'objects', 'info'), { recursive: true });
    symlinkSync(join(outside, 'x'), join(lane, '.git', 'objects', 'info', 'alternates'));
    expect(ensureLaneAlternates({ laneDir: lane, referencePath: primary }).status).toBe('skipped');
    expect(existsSync(join(outside, 'x'))).toBe(false);
  });
  it('never promotes a symlinked or wrong-owner checkout to primary', () => {
    const ws = join(root, 'ws'); mkdirSync(ws);
    const lane = mkRepo(join(root, '.lanes', 'web-everything', 'lane-3'));
    symlinkSync(lane, join(ws, 'sneaky'));
    mkRepo(join(ws, 'fork'));
    const origins = { sneaky: 'git@github.com:chalbert/web-everything.git', fork: 'git@evil.example:chalbert/web-everything.git' };
    expect(findPrimaryForPool({ workspaceDir: ws, poolName: 'web-everything', readOrigin: (d) => origins[d.split('/').pop()] })).toBeNull();
  });
});

describe('review round 2', () => {
  it('refuses a lane directory that is itself a symlink and a primary with a commondir', () => {
    const primary = mkRepo(join(root, 'primary')), real = mkRepo(join(root, 'real-lane'));
    symlinkSync(real, join(root, 'lane-9'));
    expect(ensureLaneAlternates({ laneDir: join(root, 'lane-9'), referencePath: primary }).status).toBe('skipped');
    const ws = join(root, 'ws'); mkdirSync(ws);
    mkRepo(join(ws, 'wt')); writeFileSync(join(ws, 'wt', '.git', 'commondir'), '../x');
    expect(findPrimaryForPool({ workspaceDir: ws, poolName: 'web-everything', readOrigin: () => 'git@github.com:chalbert/web-everything.git' })).toBeNull();
  });
  it('fills an existing EMPTY alternates file without truncating, and refuses a reference under .lanes', () => {
    const primary = mkRepo(join(root, 'primary')), lane = mkRepo(join(root, 'lane-1'));
    mkdirSync(join(lane, '.git', 'objects', 'info'), { recursive: true });
    writeFileSync(join(lane, '.git', 'objects', 'info', 'alternates'), '');
    expect(ensureLaneAlternates({ laneDir: lane, referencePath: primary }).status).toBe('added');
    const other = mkRepo(join(root, '.lanes', 'p', 'lane-2')), lane3 = mkRepo(join(root, 'lane-3'));
    expect(ensureLaneAlternates({ laneDir: lane3, referencePath: other }).status).toBe('skipped');
  });
});

it('refuses a reference whose .git/objects is a symlink into a lane', () => {
  const lane = mkRepo(join(root, 'lane-1')), victim = mkRepo(join(root, '.lanes', 'p', 'lane-2'));
  const ref = join(root, 'ref'); mkdirSync(join(ref, '.git'), { recursive: true });
  symlinkSync(join(victim, '.git', 'objects'), join(ref, '.git', 'objects'));
  expect(ensureLaneAlternates({ laneDir: lane, referencePath: ref }).status).toBe('skipped');
});

describe('git-bounded survives a SIGKILL of its supervisor', () => {
  it('kills the grandchild group when the supervisor itself is killed', async () => {
    const marker = join(root, 'gc2.pid');
    const cmd = boundedGitCommand([], 60000);
    const { spawn } = await import('node:child_process');
    const sup = spawn(process.execPath, [cmd.args[0], '--timeout-ms=60000', '--', 'sh', '-c', `sleep 300 & echo $! > ${marker}; wait`], { stdio: 'ignore' });
    for (let i = 0; i < 50 && !existsSync(marker); i++) await new Promise((r) => setTimeout(r, 100));
    const pid = Number(readFileSync(marker, 'utf8').trim());
    process.kill(sup.pid, 'SIGKILL');
    await new Promise((r) => setTimeout(r, 2500));
    let alive = true;
    try { process.kill(pid, 0); } catch { alive = false; }
    expect(alive).toBe(false);
  });
});

it('only network URLs have a slug: file:// and bare paths never read as GitHub', () => {
  expect(canonicalRepoSlug('file://github.com/chalbert/web-everything.git')).toBeNull();
  expect(canonicalRepoSlug('github.com/chalbert/web-everything.git')).toBeNull();
  expect(canonicalRepoSlug('/local/chalbert/web-everything')).toBeNull();
  expect(canonicalRepoSlug('https://github.com/chalbert/web-everything')).toBe('github.com/web-everything/web-everything');
  expect(canonicalRepoSlug('ssh://git@github.com/chalbert/web-everything.git')).toBe('github.com/web-everything/web-everything');
});


describe('constellation primary owners', () => {
  function fixture(origin, poolName = 'plateau-app', options = {}) {
    const ws = join(root, 'lane-alt-owner');
    const candidate = mkRepo(join(ws, poolName));
    const origins = new Map([[candidate, origin]]);
    return { candidate, result: findPrimaryForPool({ workspaceDir: ws, poolName,
      readOrigin: (dir) => origins.get(dir) ?? null, ...options }) };
  }

  it.each([
    ['A1 finds the plateau-app checkout under its own owner', 'https://github.com/plateauapp/plateau-app.git'],
    ['A2 finds the plateau-app checkout with an scp origin', ['git', 'github.com:plateauapp/plateau-app.git'].join('@')],
    ['A8b preserves case parity for PlateauApp', 'https://github.com/PlateauApp/plateau-app.git'],
  ])('%s', (_name, origin) => {
    const { candidate, result } = fixture(origin);
    expect(result).toEqual({ path: candidate, origin });
  });

  it.each([
    ['A3 keeps the web-everything owner', 'web-everything/web-everything'],
    ['A3 keeps the chalbert owner', 'chalbert/web-everything'],
    ['A3 accepts another repo under a legacy owner', 'web-everything/other'],
    ['A8a preserves case parity for Web-Everything', 'Web-Everything/web-everything'],
  ])('%s', (_name, slug) => {
    const origin = `https://github.com/${slug}.git`;
    const { candidate, result } = fixture(origin, slug.split('/')[1]);
    expect(result).toEqual({ path: candidate, origin });
  });

  it('A4 refuses an unknown owner', () => {
    expect(fixture('https://github.com/someone-else/plateau-app.git').result).toBeNull();
  });
  it('A5 refuses a different repo even with an accepted owner', () => {
    expect(fixture('https://github.com/plateauapp/other-repo.git', 'plateau-app',
      { expectedOwners: ['plateauapp'] }).result).toBeNull();
  });
  it('A6 explicit owners replace the default', () => {
    expect(fixture('https://github.com/plateauapp/plateau-app.git', 'plateau-app',
      { expectedOwners: ['web-everything'] }).result).toBeNull();
  });
  it('A7 derives sorted unique lower-case owners and excludes pending-only owners', () => {
    expect(constellationOwners({ a: { slug: 'Org-One/x' }, b: { slug: 'org-two/y' }, c: { slug: 'org-two/z' } }))
      .toEqual(['chalbert', 'org-one', 'org-two', 'web-everything']);
    const owners = constellationOwners();
    const registered = Object.values(CONSTELLATION_REPOS).map(({ slug }) => slug.split('/')[0].toLowerCase());
    for (const owner of registered) expect(owners).toContain(owner);
    for (const { slug } of Object.values(PENDING_REPOS)) {
      const owner = slug.split('/')[0].toLowerCase();
      if (![...registered, 'chalbert', 'web-everything'].includes(owner)) expect(owners).not.toContain(owner);
    }
  });
  it('A9 refuses another host even when owner and repo match', () => {
    expect(fixture('https://gitlab.com/plateauapp/plateau-app.git', 'plateau-app',
      { expectedOwners: ['plateauapp'] }).result).toBeNull();
  });
  it.each(Object.values(CONSTELLATION_REPOS).map(({ slug }) => [slug]))('A10 wires default discovery for %s', (slug) => {
    const origin = `https://github.com/${slug}.git`;
    const { candidate, result } = fixture(origin, slug.split('/')[1]);
    expect(result).toEqual({ path: candidate, origin });
  });
});
