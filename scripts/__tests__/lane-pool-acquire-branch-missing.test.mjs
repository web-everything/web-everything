/** Fixed-source integration test: extracts named Git readers and probes; all runtime state is private. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { laneGitHardeningEnv, scrubGitRepoEnv } from '../lib/lane-git-hardening.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const script = join(repoRoot, 'scripts/lane-pool.mjs');
const realGit = execFileSync('which', ['git'], { encoding: 'utf8', timeout: 5000 }).trim();
const now = Date.parse('2026-11-30T12:00:00.000Z');
const sha = 'a'.repeat(40);

describe('acquire with an unpinned integration branch', () => {
  let root, origin, reference, pool, poolDir, lanes, env, log, hostLog;
  const git = (args, cwd = reference) => execFileSync(realGit,
    ['-c', 'commit.gpgsign=false', '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', ...args],
    { cwd, env, encoding: 'utf8', timeout: 10000, maxBuffer: 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  function run(command, args = [], { reap = false, cwd = root, ...extraEnv } = {}) {
    const result = spawnSync(process.execPath, [script, command, `--origin=${origin}`, `--repo=${reference}`,
      `--reference=${reference}`, '--name=branch-test', '--no-install', ...(reap ? [] : ['--no-reap']),
      '--session=branch-test', ...args], {
      cwd, env: { ...env, ...extraEnv }, encoding: 'utf8', timeout: 30000, maxBuffer: 2 * 1024 * 1024,
    });
    expect(result.error).toBeUndefined();
    return result;
  }
  function gitShim(body = '') {
    const bin = join(root, 'bin');
    writeFileSync(join(bin, 'git'), `#!${process.execPath}\n` +
      "const fs = require('node:fs'), cp = require('node:child_process'); const args = process.argv.slice(2);\n" +
      `fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({args, cwd: process.cwd()}) + '\\n');\n` +
      body + '\n' +
      `const r = cp.spawnSync(${JSON.stringify(realGit)}, args, { stdio: 'inherit', timeout: 10000 });\n` +
      'if (r.error) throw r.error; process.exit(r.status ?? 1);\n');
    chmodSync(join(bin, 'git'), 0o755);
  }
  const calls = () => existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : [];
  const remoteCalls = () => calls().filter(c => c.args.includes('ls-remote'));
  function snapshot() {
    const files = ['.lane-journal.jsonl', '.list-acquirable-cache.json', '.free-lanes.json',
      ...lanes.flatMap((_, i) => [`lane-${i + 1}/.git/.lane-lease`, `lane-${i + 1}/.git/lane-history.jsonl`])];
    return Object.fromEntries(files.map(file => [file, existsSync(join(poolDir, file)) ? readFileSync(join(poolDir, file)) : null]));
  }
  function untouched(before, { laneCwd = false } = {}) {
    expect(snapshot()).toEqual(before);
    expect(existsSync(join(lanes[0], '.git', '.lane-lease'))).toBe(false);
    expect(readdirSync(poolDir).filter(name => /^lane-\d+$/.test(name)).sort()).toEqual(['lane-1', 'lane-2']);
    // The one startup cwd discovery is the documented pre-dispatch exception.
    const laneCalls = calls().filter(c => c.cwd === pool || c.cwd.startsWith(pool + sep));
    expect(laneCalls).toEqual(laneCwd ? [expect.objectContaining({ args: expect.arrayContaining(['rev-parse', '--show-toplevel']) })] : []);
    expect(readFileSync(hostLog, 'utf8')).toBe('');
  }
  const acquire = (args = [], options) => run('acquire', ['--branch=lane/missing', '--wait-ms=0', '--json', ...args], options);

  beforeEach(({ task }) => {
    root = mkdtempSync(join(tmpdir(), 'lane-branch-missing-'));
    origin = join(root, 'origin.git'); reference = join(root, 'reference'); pool = join(root, '.lanes');
    poolDir = join(pool, 'branch-test'); lanes = [1, 2].map(n => join(poolDir, `lane-${n}`));
    log = join(root, 'git.jsonl'); hostLog = join(root, 'host.jsonl');
    const home = join(root, 'home'), bin = join(root, 'bin'), temp = join(root, 'tmp');
    for (const dir of [home, bin, temp]) mkdirSync(dir);
    writeFileSync(hostLog, '');
    for (const tool of ['gh', 'pgrep', 'ps', 'launchctl']) {
      writeFileSync(join(bin, tool), `#!${process.execPath}\nrequire('node:fs').appendFileSync(${JSON.stringify(hostLog)}, ${JSON.stringify(tool)} + '\\n'); process.exit(1);\n`);
      chmodSync(join(bin, tool), 0o755);
    }
    const clock = join(root, 'clock.cjs');
    writeFileSync(clock, `const RealDate = Date; global.Date = class extends RealDate { constructor(...args) { super(...(args.length ? args : [${now}])); } static now() { return ${now}; } };\n`);
    env = { PATH: `${bin}:${process.env.PATH}`, HOME: home, XDG_CONFIG_HOME: home, TMPDIR: temp,
      NODE_OPTIONS: `--require=${clock}`, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_SYSTEM: '/dev/null', GIT_TERMINAL_PROMPT: '0', GIT_AUTHOR_DATE: new Date(now).toISOString(),
      GIT_COMMITTER_DATE: new Date(now).toISOString(), LANE_POOL_ROOT: pool, LANE_POOL_AUTO_RECOVER: '0',
      LANE_POOL_ACQUIRE_DEFAULT_WAIT_MS: '0', CLAUDE_CODE_SESSION_ID: 'branch-test',
      WE_CONVEYOR_ROOT: join(root, 'conveyor'), WE_GH_CALLER: 'lane-branch-test' };
    git(['init', '--quiet', '--bare', '--initial-branch=main', origin], root);
    git(['clone', '--quiet', origin, reference], root);
    writeFileSync(join(reference, 'file.txt'), 'initial');
    git(['add', '.']); git(['commit', '--quiet', '-m', 'initial']);
    git(['push', '--quiet', origin, 'HEAD:main']);
    if (task.name === 'a pushed PR branch still acquires without --at (fixround-on-pr shape)') {
      writeFileSync(join(reference, 'file.txt'), 'PR head'); git(['commit', '--quiet', '-am', 'PR head']);
      git(['push', '--quiet', origin, 'HEAD:lane/pr-head']);
    }
    const provision = run('provision', ['--count=2']);
    expect(provision.status, provision.stderr).toBe(0);
    writeFileSync(join(lanes[1], '.git', '.lane-lease'), JSON.stringify({ session: 'foreign', holder: 'foreign-holder',
      acquiredAt: new Date(now).toISOString(), ttlMinutes: 180, ownerSession: 'foreign', purpose: 'foreign' }));
    gitShim();
  }, 30000);
  afterEach(() => { if (root) rmSync(root, { recursive: true, force: true }); });

  it.each([[false, []], [true, []], [false, ['--lane=1']], [true, ['--lane=1']]])(
    'unknown --branch is refused once, before any lane is probed (reap=%s, selection=%j)', (reap, args) => {
      const before = snapshot(), result = acquire(args, { reap });
      expect(result.status, result.stderr).toBe(1);
      expect(result.stderr.match(/origin has no branch lane\/missing/g)).toHaveLength(1);
      expect(result.stderr).toContain('git checkout -b lane/missing');
      expect(result.stderr).not.toMatch(/eligibility probe failed|--at=|grow|recover/);
      expect(remoteCalls()).toHaveLength(2);
      expect(remoteCalls()[0].args).toContain('--get-url'); // config only, no transport
      expect(remoteCalls()[1].args.at(-1)).toBe('refs/heads/lane/missing');
      untouched(before);
    }, 30000,
  );
  it('a pushed PR branch still acquires without --at (fixround-on-pr shape)', () => {
    const tip = git(['rev-parse', 'refs/heads/lane/pr-head'], origin);
    const result = run('acquire', ['--branch=lane/pr-head', '--purpose=fixround-1', '--wait-ms=0', '--json']);
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({ branch: 'lane/pr-head' });
    expect(git(['rev-parse', 'HEAD'], lanes[0])).toBe(tip);
  }, 30000);
  it('a tail-matching branch is not the requested branch', () => {
    git(['push', '--quiet', origin, 'HEAD:team/lane/missing']);
    const before = snapshot(), result = acquire();
    expect(result.status, result.stderr).toBe(1);
    expect(result.stderr).toContain('origin has no branch lane/missing');
    untouched(before);
  });
  it('a pushed branch with trailing Unicode whitespace acquires with its exact name', () => {
    const branch = 'lane/target\u00a0';
    git(['check-ref-format', `refs/heads/${branch}`]);
    git(['push', '--quiet', origin, `HEAD:refs/heads/${branch}`]);
    const result = run('acquire', [`--branch=${branch}`, '--lane=1', '--wait-ms=0', '--json']);
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({ branch });
    const actual = execFileSync(realGit, ['symbolic-ref', '--short', 'HEAD'],
      { cwd: lanes[0], env, encoding: 'utf8', timeout: 5000 });
    expect(actual).toBe(`${branch}\n`);
  }, 30000);
  it.each(['--branch=lane/../bad', '--branch', '--branch='])(
    'invalid name %s is refused before ls-remote', branch => {
      const before = snapshot(), result = acquire([branch]);
      expect(result.status, result.stderr).toBe(1);
      expect(result.stderr).toContain('--branch requires a valid branch name');
      expect(remoteCalls()).toEqual([]);
      untouched(before);
    },
  );
  it('ls-remote failure refuses with nothing touched', () => {
    gitShim("if (args.includes('ls-remote') && args.includes('--heads')) process.exit(128);");
    const before = snapshot(), result = acquire([], { reap: true });
    expect(result.status, result.stderr).toBe(1);
    expect(result.stderr).toContain('could not check origin for lane/missing (ls-remote failed); nothing was touched, retry');
    expect(remoteCalls()).toHaveLength(2);
    expect(remoteCalls()[0].args).toContain('--get-url');
    expect(remoteCalls()[1].args).toContain('--heads');
    untouched(before);
  });
  it('expect-holder mismatch keeps precedence and never probes origin', () => {
    const before = snapshot(), result = acquire(['--lane=2', '--expect-holder=wrong']);
    expect(result.status, result.stderr).toBe(1);
    expect(result.stderr).toContain('expected lease holder wrong, found foreign-holder');
    expect(remoteCalls()).toEqual([]);
    untouched(before);
  });
  it('a caller inside a lane never runs the new checks inside a lane', () => {
    const before = snapshot(), result = acquire([], { cwd: lanes[0] });
    expect(result.status, result.stderr).toBe(1);
    expect(result.stderr).toContain('origin has no branch lane/missing');
    untouched(before, { laneCwd: true });
  });
  it('the --at missing-branch refusal keeps its existing path and wording', () => {
    const result = acquire([`--at=${git(['rev-parse', 'HEAD'])}`, '--lane=1']);
    expect(result.status, result.stderr).toBe(1);
    expect(result.stderr).not.toContain('origin has no branch');
    expect(remoteCalls().filter(c => c.args.includes('refs/heads/lane/missing'))).toEqual([]);
    expect(existsSync(join(lanes[0], '.git', '.lane-lease'))).toBe(false);
  });
  it('no --branch still acquires with no extra branch ls-remote', () => {
    const result = run('acquire', ['--lane=1', '--wait-ms=0', '--json']);
    expect(result.status, result.stderr).toBe(0);
    expect(remoteCalls().filter(c => c.args.some(a => a.startsWith('refs/heads/')))).toEqual([]);
  }, 30000);
  it.each([[[]], [['--lane=1']]])('explicit main keeps acquire network-free before its ordinary fetch (%j)', selection => {
    // A fresh main tip must still be fetched even though the branch preflight is skipped.
    writeFileSync(join(reference, 'file.txt'), 'advanced main');
    git(['commit', '--quiet', '-am', 'advance main']);
    git(['push', '--quiet', origin, 'HEAD:main']);
    const tip = git(['rev-parse', 'HEAD']);
    // Fail any accidental preflight, rather than relying on a fast local ls-remote.
    gitShim("if (args.includes('ls-remote')) process.exit(128);");
    const result = run('acquire', ['--branch=main', '--no-free-list', '--no-cache', '--wait-ms=0', '--json', ...selection]);
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({ lane: 1, branch: 'main' });
    expect(git(['rev-parse', 'HEAD'], lanes[0])).toBe(tip);
    expect(remoteCalls()).toEqual([]);
    expect(calls().some(c => c.cwd === lanes[0] && c.args.includes('fetch') && c.args.includes('origin'))).toBe(true);
    expect(calls().filter(c => c.args.includes('check-ref-format'))).toEqual([]);
  }, 30000);
  it('explicit main still refuses a failed ordinary fetch and rolls back the lease', () => {
    const tip = git(['rev-parse', 'HEAD'], lanes[0]);
    gitShim("if (args.includes('fetch')) process.exit(128);");
    const result = run('acquire', ['--branch=main', '--lane=1', '--wait-ms=0', '--json']);
    expect(result.status, result.stderr).toBe(1);
    expect(remoteCalls()).toEqual([]);
    expect(existsSync(join(lanes[0], '.git', '.lane-lease'))).toBe(false);
    expect(git(['rev-parse', 'HEAD'], lanes[0])).toBe(tip);
    expect(calls().some(c => c.args.includes('checkout') || c.args.includes('clean'))).toBe(false);
  }, 30000);
});

describe('branch probe isolates lane config', () => {
  function harness({ output = `${sha}\trefs/heads/lane/target`, isolationFails = false, throws = false } = {}) {
    const source = /function liveRemoteBranchProbe\([^]*?\n\}/.exec(readFileSync(script, 'utf8'))?.[0];
    expect(source, 'the standalone branch probe must exist').toBeTypeOf('string');
    const calls = [], removed = [];
    const inherited = { GIT_DIR: '/fixture/lane/.git', GIT_COMMON_DIR: '/fixture/lane/.git', GIT_WORK_TREE: '/fixture/lane',
      GIT_CONFIG: '/fixture/lane/config', GIT_CONFIG_PARAMETERS: "'protocol.allow=always'", GIT_ALLOW_PROTOCOL: 'ext:file:http',
      GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'protocol.ext.allow', GIT_CONFIG_VALUE_0: 'always' };
    const probe = new Function('tryGit', 'mkdtempSync', 'tmpdir', 'join', 'dirname', 'rmSync', 'laneGitHardeningEnv', 'process', 'resolve', 'scrubGitRepoEnv', 'isAbsolute',
      `${source}; return liveRemoteBranchProbe;`)(
      (...args) => { calls.push(args); if (throws) throw Error('timed out'); return args[0].includes('--get-url') ? args[0].at(-1) : output; },
      () => { if (isolationFails) throw Error('unreadable temp root'); return '/fixture/probe'; },
      () => '/fixture', join, dirname, (dir, options) => removed.push([dir, options]), laneGitHardeningEnv,
      { env: inherited, cwd: () => '/fixture/caller' }, path => resolve('/fixture/caller', path), scrubGitRepoEnv, isAbsolute,
    );
    return { probe, calls, removed, inherited };
  }
  it.each(['https://example.invalid/repo.git', 'git@example.invalid:repo.git', '/fixture/origin.git', 'file:///fixture/origin.git', './origin.git'])(
    'pins argv, transport, scrub, timeout and cleanup for %s', originUrl => {
      const h = harness();
      expect(h.probe({ originUrl }, 'lane/target')).toEqual({ ok: true, exists: true });
      expect(h.calls).toHaveLength(2);
      expect(h.calls[0][0]).toEqual(['ls-remote', '--get-url', '--', originUrl]);
      const [args, cwd, options] = h.calls[1];
      const remote = originUrl.startsWith('.') ? '/fixture/caller/origin.git' : originUrl;
      expect(args).toEqual(['ls-remote', '--heads', '--', remote, 'refs/heads/lane/target']);
      expect(cwd).toBe('/fixture/probe'); expect(options.timeout).toBe(20000);
      for (const key of Object.keys(h.inherited).filter(k => k !== 'GIT_ALLOW_PROTOCOL' && !k.startsWith('GIT_CONFIG_'))) expect(options.env[key]).toBeUndefined();
      expect(options.env.GIT_CONFIG_PARAMETERS).toBeUndefined();
      const config = Object.fromEntries(Array.from({ length: Number(options.env.GIT_CONFIG_COUNT) }, (_, i) => [options.env[`GIT_CONFIG_KEY_${i}`], options.env[`GIT_CONFIG_VALUE_${i}`]]));
      expect(config['protocol.ext.allow']).toBeUndefined();
      expect(config['protocol.allow']).toBe('never');
      for (const protocol of ['https', 'http', 'git', 'ssh']) expect(config[`protocol.${protocol}.allow`]).toBe('always');
      const local = remote.startsWith('/') || remote.startsWith('file://');
      expect(options.env.GIT_ALLOW_PROTOCOL).toBe(`https:http:git:ssh${local ? ':file' : ''}`);
      expect(config['protocol.file.allow']).toBe(local ? 'always' : undefined);
      expect(options.env.GIT_CEILING_DIRECTORIES).toBe('/fixture');
      expect(h.removed).toEqual([['/fixture/probe', { recursive: true, force: true }]]);
    },
  );
  it.each([null, 'not a ref listing', `invalid\trefs/heads/lane/target`, `${sha}\trefs/heads/lane/target\n${'b'.repeat(40)}\trefs/heads/lane/target`])(
    'unreadable, malformed or ambiguous output %j fails closed and cleans up', output => {
      const h = harness({ output });
      expect(h.probe({ originUrl: '/fixture/origin.git' }, 'lane/target')).toEqual({ ok: false, exists: false });
      expect(h.removed).toHaveLength(1);
    },
  );
  it.each(['', `${sha}\trefs/heads/team/lane/target`])('requires an exact ref column (%j)', output => {
    const h = harness({ output });
    expect(h.probe({ originUrl: '/fixture/origin.git' }, 'lane/target')).toEqual({ ok: true, exists: false });
  });
  it('recognizes the exact ref when a valid Git name contains Unicode whitespace', () => {
    const branch = 'lane/nonbreaking\u00a0space';
    const h = harness({ output: `${sha}\trefs/heads/${branch}` });
    expect(h.probe({ originUrl: '/fixture/origin.git' }, branch)).toEqual({ ok: true, exists: true });
  });
  it('a timeout fails closed and removes the probe directory', () => {
    const h = harness({ throws: true });
    expect(h.probe({ originUrl: '/fixture/origin.git' }, 'lane/target')).toEqual({ ok: false, exists: false });
    expect(h.removed).toHaveLength(1);
  });
  it('isolation failure returns not ok with no git call', () => {
    const h = harness({ isolationFails: true });
    expect(h.probe({ originUrl: '/fixture/origin.git' }, 'lane/target')).toEqual({ ok: false, exists: false });
    expect(h.calls).toEqual([]); expect(h.removed).toEqual([]);
  });
  it('no origin URL fails closed without git or temp work', () => {
    const h = harness();
    expect(h.probe({}, 'lane/target')).toEqual({ ok: false, exists: false });
    expect(h.calls).toEqual([]); expect(h.removed).toEqual([]);
  });
});

describe('branch probe through the production Git wrappers', () => {
  const whitespace = ['\u00a0', '\u1680', '\u2000', '\u2001', '\u2002', '\u2003', '\u2004',
    '\u2005', '\u2006', '\u2007', '\u2008', '\u2009', '\u200a', '\u2028', '\u2029', '\u202f', '\u205f', '\u3000', '\ufeff'];
  function harness(output) {
    const source = readFileSync(script, 'utf8');
    const wrappers = source.slice(source.indexOf('const git = '), source.indexOf('\nconst { cleanIgnoredBuildOutput }'));
    const probe = /function liveRemoteBranchProbe\([^]*?\n\}/.exec(source)?.[0];
    return new Function('readGit', 'execRead', 'laneTransportArgs', 'defaultGitTimeoutOpt', 'readOnlyGitEnv',
      'scanTimeoutOpt', 'BOUNDED_NETWORK_GIT', 'boundedGitCommand', 'BOUNDED_GIT_GRACE_MS',
      'mkdtempSync', 'tmpdir', 'join', 'dirname', 'rmSync', 'laneGitHardeningEnv', 'process', 'resolve', 'scrubGitRepoEnv', 'isAbsolute', 'refuseForeignGitDir', 'laneReadArgs',
      `${wrappers}\n${probe}\nreturn { git, probe: liveRemoteBranchProbe };`)(
      () => output, (_file, args) => args.includes('--get-url') ? args.at(-1) + '\n' : output,
      args => args, () => ({ timeout: 5000 }), () => ({}), () => ({}),
      new Set(['ls-remote']), args => ({ file: 'fixture-git', args }), 1000,
      () => '/fixture/probe', () => '/fixture', join, dirname, () => {}, laneGitHardeningEnv,
      { env: {} }, resolve, scrubGitRepoEnv, isAbsolute, () => {}, args => args,
    );
  }
  it.each(whitespace)('preserves valid trailing Unicode whitespace %j through tryGit and the remote probe', suffix => {
    const branch = `lane/target${suffix}`;
    const h = harness(`${sha}\trefs/heads/${branch}\n`);
    expect(h.probe({ originUrl: '/fixture/origin.git' }, branch)).toEqual({ ok: true, exists: true });
  });
  it.each(['symbolic-ref', 'ls-remote'])('preserves data whitespace and removes only the final line terminator for %s', command => {
    for (const ending of ['', '\n', '\r\n']) {
      const value = '\u00a0lane/target\u2003';
      expect(harness(value + ending).git([command], '/fixture')).toBe(value);
    }
  });
  it('fingerprints the exact HEAD ref and its tip when its name ends in Unicode whitespace', () => {
    const source = /function laneVerdictFingerprint\([^]*?\n\}/.exec(readFileSync(script, 'utf8'))?.[0];
    expect(source).toBeTypeOf('string');
    const branch = 'lane/target\u00a0';
    const files = new Map([
      ['/fixture/.git/HEAD', `ref: refs/heads/${branch}\n`],
      [`/fixture/.git/refs/heads/${branch}`, `${sha}\n`],
      [`/fixture/.git/refs/remotes/origin/${branch}`, `${sha}\n`],
    ]);
    const fingerprint = new Function('readFileSync', 'statSync', 'join', 'LEASE_FILENAME',
      `${source}; return laneVerdictFingerprint;`)(path => {
      if (!files.has(path)) throw Error('missing ref');
      return files.get(path);
    }, () => ({ mtimeMs: 1, size: 1 }), join, '.lane-lease');
    expect(fingerprint('/fixture', branch)).toBe(`ref: refs/heads/${branch}|${sha}|${sha}|1:1|1:1|1:1`);
  });
});
