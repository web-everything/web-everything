/**
 * @file lane-pool-config-steers.test.mjs — a lane's own settings do not decide which work tree is written or where a
 * fetch goes. Real git in made-up repositories.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawnSync, execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync, mkdirSync, symlinkSync, utimesSync, readdirSync, renameSync, appendFileSync, lstatSync, truncateSync, linkSync, statSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { originDrift, namesLanePrograms, nestedRepositoryState, surelyHoldsNoRepository, laneReadArgs, laneGitHardeningEnv, hardenLaneGitArgs } from '../lib/lane-git-hardening.mjs';
import { cleanLaneLitter } from '../lib/lane-litter.mjs';
import { computeWorkingTreeHash } from '../lib/verify-lane-gate.mjs';
import { createHash } from 'node:crypto';
import { snapshotWorkTree } from '../lib/lane-salvage.mjs';
import { LANE_DEFAULT_FETCH, LANE_OPS_NEGATIVE_FETCH } from '../lib/lane-git-diet.mjs';
import { withGhStub } from './fixtures/shared-git-fixture.mjs';
import { defaultReadPorcelain } from '../conveyor/lane-pool-health-watch.mjs';
import { laneQuietSincePr } from '../conveyor/lease-reaper.mjs';
import { salvageLaneCards } from '../lib/lane-card-salvage.mjs';

const POOL_SCRIPT = resolve(process.cwd(), 'scripts/lane-pool.mjs');
const git = (args, cwd) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const who = ['-c', 'user.email=t@t.com', '-c', 'user.name=t'];

let base; let originDir; let referenceDir; let env; let one; let two;
const poolArgs = () => [`--origin=${originDir}`, `--reference=${referenceDir}`, '--name=steerpool', '--branch=main', '--no-install'];
const run = (args) => {
  const r = spawnSync('node', [POOL_SCRIPT, ...args, ...poolArgs()], { encoding: 'utf8', cwd: referenceDir, env, timeout: 30_000, killSignal: 'SIGKILL' });
  return { code: r.status ?? 1, text: `${r.stdout || ''}${r.stderr || ''}` };
};
const commit = (dir, name) => {
  writeFileSync(join(dir, name), `${name}\n`);
  git(['add', name], dir);
  git([...who, 'commit', '--quiet', '-m', name], dir);
  return git(['rev-parse', 'HEAD'], dir);
};

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'lane-pool-config-steers-'));
  originDir = join(base, 'origin.git');
  referenceDir = join(base, 'reference');
  git(['init', '--quiet', '--bare', '--initial-branch=main', originDir]);
  git(['clone', '--quiet', originDir, referenceDir]);
  commit(referenceDir, 'file.txt');
  git(['push', '--quiet', 'origin', 'main'], referenceDir);
  mkdirSync(join(base, 'bin'));
  writeFileSync(join(base, 'bin', 'claude'), '#!/bin/sh\necho "[]"\n', { mode: 0o755 });
  writeFileSync(join(base, 'bin', 'lsof'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  env = withGhStub({ ...process.env, LANE_POOL_ROOT: join(base, 'pool'), HOME: base, PATH: `${join(base, 'bin')}:${process.env.PATH}` });
  expect(run(['provision', '--count=2']).code).toBe(0);
  one = join(base, 'pool', 'steerpool', 'lane-1');
  two = join(base, 'pool', 'steerpool', 'lane-2');
});
afterEach(() => { rmSync(base, { recursive: true, force: true }); });

describe('remove with a linked git folder', () => {
  it.each([false, true])('remove --discard=%s leaves the linked repository unchanged', (discard) => {
    const head = git(['rev-parse', 'HEAD'], one);
    writeFileSync(join(one, 'file.txt'), 'only in the linked repository\n');
    const index = readFileSync(join(one, '.git', 'index'));
    rmSync(join(two, '.git'), { recursive: true });
    symlinkSync(join(one, '.git'), join(two, '.git'));
    const r = run(['remove', '--lane=2', ...(discard ? ['--discard'] : [])]);
    expect(existsSync(two), r.text).toBe(!discard);
    if (!discard) expect(r.text).toContain('unsaved or unpushed work in it cannot be checked');
    expect(readFileSync(join(one, 'file.txt'), 'utf8')).toBe('only in the linked repository\n');
    expect(readFileSync(join(one, '.git', 'index'))).toEqual(index);
    expect(git(['rev-parse', 'HEAD'], one)).toBe(head);
  });
});

describe('a lane whose settings name another work tree', () => {
  it.each([
    ['refresh', ['refresh', '--lane=2']],
    ['refresh --force', ['refresh', '--lane=2', '--force']],
    ['provision --force', ['provision', '--count=2', '--force']],
    ['acquire --force', ['acquire', '--lane=2', '--force', '--session=second']],
  ])('%s touches neither lane', (_name, args) => {
    expect(run(['acquire', '--lane=1', '--session=first', '--no-reset']).code).toBe(0);
    writeFileSync(join(one, 'file.txt'), 'edited\n');
    writeFileSync(join(one, 'new.txt'), 'only here\n');
    git(['config', 'core.worktree', one], two);
    const head = git(['rev-parse', 'HEAD'], two);
    const next = commit(referenceDir, 'next.txt');
    git(['push', '--quiet', 'origin', 'main'], referenceDir);
    const r = run(args);
    expect(readFileSync(join(one, 'file.txt'), 'utf8')).toBe('edited\n');
    expect(existsSync(join(one, 'new.txt'))).toBe(true);
    expect(git(['config', '--file', join(two, '.git', 'config'), 'core.worktree'], base)).toBe(one);
    expect(git(['rev-parse', 'HEAD'], two), r.text).toBe(head);
    expect(head).not.toBe(next);
  });
});

/** Origin moves on, lane 2 is refreshed: did the lane follow? */
const refreshed = () => {
  const next = commit(referenceDir, 'next.txt');
  git(['push', '--quiet', 'origin', 'main'], referenceDir);
  const r = run(['refresh', '--lane=2']);
  return { ...r, followed: git(['--git-dir', join(two, '.git'), 'rev-parse', 'HEAD'], base) === next };
};
const settings = () => git(['config', '--file', join(two, '.git', 'config'), '--list'], base);

describe('a lane whose settings steer its fetch', () => {
  it('refreshes an ordinary lane and leaves what belongs there', () => {
    git(['config', 'user.name', 'agent'], two);
    git(['config', 'branch.main.merge', 'refs/heads/main'], two);
    expect(refreshed().followed).toBe(true);
    expect(settings()).toContain('user.name=agent');
  });

  it('removes a setting that sends a fetch into submodules', () => {
    git(['config', 'fetch.recurseSubmodules', 'true'], two);
    expect(refreshed().followed).toBe(true);
    expect(settings()).not.toMatch(/recursesubmodules/i);
  });

  it.each([
    ['http.proxy', 'http://127.0.0.1:9'],
    ['http.https://example.invalid/.proxy', 'http://127.0.0.1:9'],
    ['remote.origin.proxy', 'http://127.0.0.1:9'],
    ['remote.origin.proxyAuthMethod', 'basic'],
    ['remote.origin.vcs', 'made-up'],
    ['remote.origin.serverOption', 'made-up'],
    ['http.curloptResolve', 'example.invalid:443:127.0.0.1'],
    ['http.extraHeader', 'made-up: value'],
    ['http.sslVerify', 'false'],
    ['fetch.bundleURI', 'http://127.0.0.1:9/made-up'],
    ['core.askPass', 'false'],
    ['core.alternateRefsCommand', 'false'],
    ['protocol.ext.allow', 'always'],
    ['include.path', 'made-up-file'],
    ['core.sshCommand', 'false'],
    ['core.gitProxy', 'false'],
    ['credential.helper', 'false'],
    ['url.https://example.invalid/.insteadOf', 'nothing:'],
    ['url.https://example.invalid/.pushInsteadOf', 'nothing:'],
    ['fetch.recurseSubmodules', 'true'],
  ])('does not fetch while %s cannot be removed', (key, value) => {
    git(['config', key, value], two);
    writeFileSync(join(two, '.git', 'config.lock'), '');
    const r = refreshed();
    expect(r.followed).toBe(false);
    expect(r.text).toMatch(/SKIPPED/);
  });

});

const STANDARD_LINES = `${LANE_DEFAULT_FETCH}\n${LANE_OPS_NEGATIVE_FETCH}`;
const own = (key) => git(['config', '--file', join(two, '.git', 'config'), '--get-all', key], base);
const at = (dir, ref = 'HEAD') => git(['--git-dir', join(dir, '.git'), 'rev-parse', ref], base);
/** A commit made in lane 2 that origin never had, put where origin/main is remembered; the lane stays clean. */
const unpushedAsOriginMain = () => {
  const start = git(['rev-parse', 'HEAD'], two);
  const made = commit(two, 'made-here.txt');
  git(['update-ref', 'refs/remotes/origin/main', made], two);
  git(['reset', '--quiet', '--hard', start], two);
  return made;
};
const moveOrigin = () => {
  const next = commit(referenceDir, 'next.txt');
  git(['push', '--quiet', 'origin', 'main'], referenceDir);
  return next;
};
const otherAddress = () => {
  const other = join(base, 'other.git');
  git(['clone', '--quiet', '--bare', originDir, other]);
  git(['config', 'remote.origin.url', other], two);
  return other;
};

describe('the pool writes its own origin back before a fetch', () => {
  it.each([
    ['another address', () => { otherAddress(); }],
    ['an address that starts with a blank, with a folder of that name in the lane', () => {
      const inside = join(two, ` ${originDir}`);
      mkdirSync(join(inside, '..'), { recursive: true });
      git(['clone', '--quiet', '--bare', originDir, inside]);
      writeFileSync(join(two, '.git', 'info', 'exclude'), ' /\n');
      git(['config', 'remote.origin.url', ` ${originDir}`], two);
    }],
    ['an address whose folder name has one blank more', () => {
      git(['clone', '--quiet', '--bare', originDir, `${originDir} `]);
      git(['config', 'remote.origin.url', `${originDir} `], two);
    }],
    ['another mapping', () => {
      git(['push', '--quiet', 'origin', 'HEAD:refs/heads/side'], referenceDir);
      git(['config', '--replace-all', 'remote.origin.fetch', '+refs/heads/side:refs/remotes/origin/main'], two);
    }],
    ['main left out', () => { git(['config', '--add', 'remote.origin.fetch', '^refs/heads/main'], two); }],
    ['only another branch mapped', () => {
      git(['push', '--quiet', 'origin', 'HEAD:refs/heads/side'], referenceDir);
      git(['config', '--replace-all', 'remote.origin.fetch', '+refs/heads/side:refs/remotes/origin/side'], two);
    }],
    ['no address, and an old-style remote file', () => {
      git(['config', '--unset-all', 'remote.origin.url'], two);
      mkdirSync(join(two, '.git', 'remotes'), { recursive: true });
      writeFileSync(join(two, '.git', 'remotes', 'origin'), `URL: ${join(base, 'other.git')}\nPull: +refs/heads/*:refs/remotes/origin/*\n`);
    }],
    ['no address, and a folder of that name', () => {
      git(['config', '--unset-all', 'remote.origin.url'], two);
      git(['clone', '--quiet', '--bare', originDir, join(two, 'origin')]);
      writeFileSync(join(two, '.git', 'info', 'exclude'), 'origin/\n');
    }],
    ['extra pull-request and tag lines', () => {
      git(['config', '--add', 'remote.origin.fetch', '+refs/pull/*/head:refs/remotes/origin/pr/*'], two);
      git(['config', '--add', 'remote.origin.fetch', '+refs/tags/*:refs/tags/*'], two);
    }],
  ])('follows the pool with %s', (_name, change) => {
    change();
    unpushedAsOriginMain();
    const next = moveOrigin();
    const r = run(['refresh', '--lane=2']);
    expect(at(two), r.text).toBe(next);
    expect(own('remote.origin.url')).toBe(originDir);
    expect(own('remote.origin.fetch')).toBe(STANDARD_LINES);
  });

  it('does not use a ref that this fetch did not bring', () => {
    env.GIT_CONFIG_GLOBAL = join(base, 'gitconfig');
    writeFileSync(env.GIT_CONFIG_GLOBAL, '[remote "origin"]\n\tfetch = ^refs/heads/main\n');
    const made = unpushedAsOriginMain();
    const head = at(two);
    moveOrigin();
    const r = run(['refresh', '--lane=2']);
    expect(r.text).toMatch(/is not what this fetch brought/);
    expect(at(two)).toBe(head);
    expect(at(two)).not.toBe(made);
  });

  it.each([
    ['acquire', ['acquire', '--lane=2', '--session=second']],
    ['reclaim', ['reclaim', '--lane=2']],
  ])('%s writes the address back too', (_name, args) => {
    env.WE_LANE_SALVAGE_QUIET_MIN = '0';
    otherAddress();
    const next = moveOrigin();
    const r = run(args);
    expect(own('remote.origin.url'), r.text).toBe(originDir);
    expect(readFileSync(join(two, '.git', 'FETCH_HEAD'), 'utf8')).toContain(next);
  });

  it('reclaim does not reset to a remembered origin/main that origin never had', () => {
    env.WE_LANE_SALVAGE_QUIET_MIN = '0';
    const made = unpushedAsOriginMain();
    const head = at(two);
    moveOrigin();
    const r = run(['reclaim', '--lane=2']);
    expect(at(two), r.text).toBe(head);
    expect(at(two)).not.toBe(made);
  });

  it('reclaim does not take a graft of the lane for proof that origin had a commit', () => {
    env.WE_LANE_SALVAGE_QUIET_MIN = '0';
    const made = unpushedAsOriginMain();
    const head = at(two);
    const next = moveOrigin();
    mkdirSync(join(two, '.git', 'info'), { recursive: true });
    writeFileSync(join(two, '.git', 'info', 'grafts'), `${next} ${made}\n`);
    const r = run(['reclaim', '--lane=2']);
    expect(at(two), r.text).toBe(head);
    expect(r.text).toContain('is not what this fetch brought');
  });

  it('reclaim looks once more, right before the reset, that origin/main is what its fetch brought', () => {
    env.WE_LANE_SALVAGE_QUIET_MIN = '0';
    const made = unpushedAsOriginMain();
    const head = at(two);
    git(['update-ref', 'refs/remotes/origin/main', head], two);
    moveOrigin();
    // The remembered origin/main is moved right after the first look, which passes.
    const real = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
    const flag = join(base, 'looked');
    mkdirSync(join(base, 'late-bin'));
    writeFileSync(join(base, 'late-bin', 'git'),
      `#!/bin/sh\ncase " $* " in *" merge-base --is-ancestor refs/remotes/origin/main FETCH_HEAD "*) if [ ! -e '${flag}' ]; then : > '${flag}'; '${real}' "$@"; code=$?; '${real}' --git-dir='${join(two, '.git')}' update-ref refs/remotes/origin/main ${made}; exit $code; fi;; esac\nexec '${real}' "$@"\n`, { mode: 0o755 });
    env.PATH = `${join(base, 'late-bin')}:${env.PATH}`;
    const r = run(['reclaim', '--lane=2']);
    expect(existsSync(flag), r.text).toBe(true);
    expect(r.text).toContain('is not what this fetch brought');
    expect(at(two)).toBe(head);
  });

  /** A `git` that writes a file into lane 2 while the pool's own fetch before a reset is running. */
  const writeDuringFetch = (file) => {
    const real = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
    mkdirSync(join(base, 'late-bin'));
    writeFileSync(join(base, 'late-bin', 'git'),
      `#!/bin/sh\nfor a in "$@"; do [ "$a" = "--refmap=" ] && echo saved-late > "${file}"; done\nexec "${real}" "$@"\n`, { mode: 0o755 });
    env.PATH = `${join(base, 'late-bin')}:${env.PATH}`;
    env.WE_LANE_SALVAGE_QUIET_MIN = '0';
  };

  it.each([
    ['reclaim', []],
    ['reclaim --override', ['--override', '--reason=test']],
  ])('%s keeps a file saved while origin is asked', (_name, more) => {
    const late = join(two, 'late.txt');
    moveOrigin();
    writeDuringFetch(late);
    const r = run(['reclaim', '--lane=2', ...more]);
    expect(existsSync(late), r.text).toBe(true);
  });

  it('reclaim --salvage saves a file saved while origin is asked', () => {
    env.WE_LANE_SALVAGE_DIR = join(base, 'salvage');
    commit(two, 'made-here.txt');
    moveOrigin();
    writeDuringFetch(join(two, 'late.txt'));
    const r = run(['reclaim', '--lane=2', '--salvage']);
    const saved = existsSync(env.WE_LANE_SALVAGE_DIR)
      ? readdirSync(env.WE_LANE_SALVAGE_DIR, { recursive: true }).filter((name) => String(name).endsWith('.uncommitted.patch'))
        .map((name) => readFileSync(join(env.WE_LANE_SALVAGE_DIR, String(name)), 'utf8')).join('')
      : '';
    expect(existsSync(join(two, 'late.txt')) || saved.includes('saved-late'), r.text).toBe(true);
  });

  it.each([
    ['reclaim', []],
    ['reclaim --override', ['--override', '--reason=test']],
  ])('%s keeps a file saved while origin is listed', (_name, more) => {
    // A commit that origin has on another branch: the lane is ahead, so origin is listed, twice.
    commit(two, 'pushed-aside.txt');
    git(['push', '--quiet', 'origin', 'HEAD:refs/heads/aside'], two);
    const late = join(two, 'late.txt');
    const real = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
    mkdirSync(join(base, 'late-bin'));
    writeFileSync(join(base, 'late-bin', 'git'), `#!/bin/sh
case " $* " in *" ls-remote "*)
  case " $* " in *" --get-url "*) ;; *)
    if [ -e "${join(base, 'listed')}" ]; then echo saved-late > "${late}"; else : > "${join(base, 'listed')}"; fi ;;
  esac ;;
esac
exec "${real}" "$@"
`, { mode: 0o755 });
    env.PATH = `${join(base, 'late-bin')}:${env.PATH}`;
    env.WE_LANE_SALVAGE_QUIET_MIN = '0';
    const r = run(['reclaim', '--lane=2', ...more]);
    expect(existsSync(late), r.text).toBe(true);
  });

  it.each([
    ['refresh', ['refresh', '--lane=2']],
    ['acquire', ['acquire', '--lane=2', '--session=second']],
  ])('%s goes to the commit its fetch brought, also when the remembered ref is moved after the check', (_name, args) => {
    const next = moveOrigin();
    // Right before the checkout or reset, origin/main is moved to a commit that origin never had.
    const real = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
    const flag = join(base, 'moved');
    mkdirSync(join(base, 'late-bin'));
    writeFileSync(join(base, 'late-bin', 'git'),
      `#!/bin/sh\ncase " $* " in *" -B main "*|*" reset --hard "*) : > '${flag}'; made=$('${real}' -c user.email=t@t.com -c user.name=t commit-tree 'HEAD^{tree}' -p HEAD -m moved); '${real}' update-ref refs/remotes/origin/main "$made";; esac\nexec '${real}' "$@"\n`, { mode: 0o755 });
    env.PATH = `${join(base, 'late-bin')}:${env.PATH}`;
    const r = run(args);
    expect(existsSync(flag), r.text).toBe(true);
    expect(at(two), r.text).toBe(next);
    expect(git(['rev-parse', '--abbrev-ref', 'main@{upstream}'], two)).toBe('origin/main');
  });

  const trackingSetup = (exitCode) => {
    git(['branch', '--unset-upstream', 'main'], two);
    const real = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
    const attempted = join(base, 'tracking-attempted');
    const cleaned = join(base, 'cleaned-after-tracking');
    mkdirSync(join(base, 'late-bin'));
    writeFileSync(join(base, 'late-bin', 'git'), `#!/bin/sh
case " $* " in
  *" branch --quiet --set-upstream-to=origin/main main "*)
    : > '${attempted}'
    [ '${exitCode}' = '0' ] || exit '${exitCode}'
    '${real}' "$@" >/dev/null
    exit $? ;;
  *" clean -fd --quiet "*) [ ! -e '${attempted}' ] || : > '${cleaned}' ;;
esac
exec '${real}' "$@"
`, { mode: 0o755 });
    env.PATH = `${join(base, 'late-bin')}:${env.PATH}`;
    return { attempted, cleaned };
  };

  it.each([
    ['default base', []],
    ['forced reset', ['--force']],
  ])('acquire refuses hand-out when origin tracking cannot be restored (%s)', (_name, more) => {
    const { attempted, cleaned } = trackingSetup(1);
    const r = run(['acquire', '--lane=2', '--session=second', ...more]);
    expect(existsSync(attempted), r.text).toBe(true);
    expect(r.code, r.text).not.toBe(0);
    expect(r.text).toContain('origin tracking');
    expect(r.text.split('\n')).not.toContain(two);
    expect(existsSync(cleaned), r.text).toBe(false);
    expect(existsSync(join(two, '.git', '.lane-lease')), r.text).toBe(false);
  });

  it('acquire accepts empty stdout when origin tracking is restored', () => {
    const { attempted, cleaned } = trackingSetup(0);
    const r = run(['acquire', '--lane=2', '--session=second']);
    expect(existsSync(attempted), r.text).toBe(true);
    expect(r.code, r.text).toBe(0);
    expect(r.text.split('\n')).toContain(two);
    expect(existsSync(cleaned), r.text).toBe(true);
    expect(git(['rev-parse', '--abbrev-ref', 'main@{upstream}'], two)).toBe('origin/main');
    expect(existsSync(join(two, '.git', '.lane-lease')), r.text).toBe(true);
  });

  it('reclaim does not reset when origin cannot be reached', () => {
    env.WE_LANE_SALVAGE_QUIET_MIN = '0';
    const head = at(two);
    // The lane remembers a newer origin/main than it stands on, so a reset would show.
    const next = moveOrigin();
    git(['fetch', '--quiet', 'origin'], two);
    expect(at(two, 'refs/remotes/origin/main')).toBe(next);
    renameSync(originDir, join(base, 'gone.git'));
    const r = run(['reclaim', '--lane=2']);
    expect(r.text).toMatch(/NOT reclaimed — origin cannot be fetched/);
    expect(at(two), r.text).toBe(head);
  });

  describe('a pool address that the global settings rewrite', () => {
    const ALIAS = 'made-up:pool';
    let direct;
    beforeEach(() => {
      direct = originDir;
      env.GIT_CONFIG_GLOBAL = join(base, 'gitconfig');
      writeFileSync(env.GIT_CONFIG_GLOBAL, `[url "${direct}"]\n\tinsteadOf = ${ALIAS}\n`);
      // Only the address given to the pool: the made-up repositories stay where they are.
      originDir = ALIAS;
    });
    afterEach(() => { originDir = direct; });
    const follows = () => {
      const next = commit(referenceDir, 'next.txt');
      git(['push', '--quiet', direct, 'main'], referenceDir);
      const r = run(['refresh', '--lane=2']);
      expect(at(two), r.text).toBe(next);
    };

    it('leaves a lane that names the repository itself', () => {
      follows();
      expect(own('remote.origin.url')).toBe(direct);
    });

    it('writes the pool\'s own address into a lane that names another', () => {
      originDir = direct; // the made-up other repository is a clone of the real one
      otherAddress();
      originDir = ALIAS;
      follows();
      expect(own('remote.origin.url')).toBe(ALIAS);
    });
  });

  it('reclaim --salvage saves but does not reset when origin cannot be reached', () => {
    env.WE_LANE_SALVAGE_QUIET_MIN = '0';
    env.WE_LANE_SALVAGE_DIR = join(base, 'salvage');
    const made = commit(two, 'made-here.txt');
    renameSync(originDir, join(base, 'gone.git'));
    const r = run(['reclaim', '--lane=2', '--salvage']);
    expect(r.text).toMatch(/saved, NOT reset — origin cannot be fetched/);
    expect(at(two)).toBe(made);
    expect(existsSync(env.WE_LANE_SALVAGE_DIR)).toBe(true);
  });

  it('acquire does not use a ref that this fetch did not bring', () => {
    env.GIT_CONFIG_GLOBAL = join(base, 'gitconfig');
    writeFileSync(env.GIT_CONFIG_GLOBAL, '[remote "origin"]\n\tfetch = ^refs/heads/main\n');
    const made = unpushedAsOriginMain();
    moveOrigin();
    const r = run(['acquire', '--lane=2', '--session=second']);
    expect(at(two), r.text).not.toBe(made);
  });

  it('reports a failed run when the address cannot be written back', () => {
    otherAddress();
    writeFileSync(join(two, '.git', 'config.lock'), '');
    const tracked = at(two, 'refs/remotes/origin/main');
    moveOrigin();
    const r = run(['refresh', '--lane=2']);
    expect(r.code).not.toBe(0);
    expect(r.text).toContain('lane-2: FAILED (');
    expect(at(two, 'refs/remotes/origin/main')).toBe(tracked);
  });

  it('removes one setting of origin that the pool does not write, and keeps origin', () => {
    git(['config', 'remote.origin.mirror', 'true'], two);
    expect(refreshed().followed).toBe(true);
    expect(settings()).not.toContain('remote.origin.mirror');
    expect(own('remote.origin.url')).toBe(originDir);
  });

  it('tells every fetch not to go into submodules', () => {
    const trace = join(base, 'trace.log');
    env.GIT_TRACE = trace;
    expect(run(['refresh', '--lane=2']).code).toBe(0);
    const fetches = readFileSync(trace, 'utf8').split('\n').filter((line) => /built-in: git fetch /.test(line));
    expect(fetches.length).toBeGreaterThan(0);
    for (const line of fetches) expect(line).toContain('--no-recurse-submodules');
  });

  it('leaves the settings of a lane somebody holds', () => {
    expect(run(['acquire', '--lane=2', '--session=first', '--no-reset']).code).toBe(0);
    git(['config', 'merge.conflictStyle', 'diff3'], two);
    git(['config', 'remote.origin.pushurl', 'no-pushes-from-here'], two);
    const r = run(['refresh', '--lane=2', '--force']);
    expect(r.text).toMatch(/SKIPPED/);
    expect(settings()).toContain('merge.conflictstyle=diff3');
    expect(settings()).toContain('remote.origin.pushurl=no-pushes-from-here');
  });
});

describe('a lane whose git folder is not its own', () => {
  const roads = [
    ['refresh', ['refresh', '--lane=2']],
    ['refresh --force', ['refresh', '--lane=2', '--force']],
    ['acquire --force', ['acquire', '--lane=2', '--force', '--session=second']],
    ['reclaim --override', ['reclaim', '--lane=2', '--override', '--reason=test']],
  ];
  /** Lane 1 is held and has a commit on main that was not pushed. */
  const heldWithWork = () => {
    expect(run(['acquire', '--lane=1', '--session=first', '--no-reset']).code).toBe(0);
    return commit(one, 'only-in-one.txt');
  };

  it.each(roads)('%s does nothing through a commondir file', (_name, args) => {
    const work = heldWithWork();
    writeFileSync(join(two, '.git', 'commondir'), `${join(one, '.git')}\n`);
    moveOrigin();
    const r = run(args);
    expect(at(one, 'refs/heads/main'), r.text).toBe(work);
  });

  it('sees a commondir file also when the pool root is given with a slash at its end', () => {
    const work = heldWithWork();
    writeFileSync(join(two, '.git', 'commondir'), `${join(one, '.git')}\n`);
    moveOrigin();
    env.LANE_POOL_ROOT = `${env.LANE_POOL_ROOT}/`;
    const r = run(['refresh', '--lane=2', '--force']);
    expect(at(one, 'refs/heads/main'), r.text).toBe(work);
  });

  it.each(['config', 'config.worktree', 'index', 'HEAD', 'refs', 'objects', 'packed-refs', 'logs'])(
    'does not use a lane whose .git/%s is a link', (name) => {
      const entry = join(two, '.git', name);
      const elsewhere = join(base, 'elsewhere');
      // The link leads to the lane's own content, so nothing but the link tells it apart.
      if (existsSync(entry)) renameSync(entry, elsewhere);
      else if (name === 'logs') mkdirSync(elsewhere);
      else writeFileSync(elsewhere, '');
      symlinkSync(elsewhere, entry);
      moveOrigin();
      const r = run(['refresh', '--lane=2', '--force']);
      expect(r.text).toContain('its .git is not a folder of its own');
      // Looked for in the work tree: git cannot read a repository through every one of these links.
      expect(existsSync(join(two, 'next.txt')), r.text).toBe(false);
    });

  it.each(roads.flatMap(([name, args]) => ['refs', 'refs/heads'].map((inside) => [name, inside, args])))('%s does nothing through a linked .git/%s', (_name, inside, args) => {
    const work = heldWithWork();
    rmSync(join(two, '.git', inside), { recursive: true, force: true });
    symlinkSync(join(one, '.git', inside), join(two, '.git', inside));
    moveOrigin();
    const r = run(args);
    expect(at(one, 'refs/heads/main'), r.text).toBe(work);
    expect(r.text).toContain('its .git is not a folder of its own');
  });

  it('does nothing in a lane with a folder of refs that can be entered but not listed', () => {
    const work = heldWithWork();
    const shut = join(two, '.git', 'refs', 'heads');
    symlinkSync(join(one, '.git', 'refs', 'heads'), join(shut, 'other'));
    chmodSync(shut, 0o300);
    try {
      moveOrigin();
      expect(run(roads[0][1]).text).toContain('its .git is not a folder of its own');
      expect(at(one, 'refs/heads/main')).toBe(work);
    } finally { chmodSync(shut, 0o700); }
  });

  it.each(roads)('%s does nothing through a linked .git', (_name, args) => {
    const work = commit(referenceDir, 'only-in-reference.txt');
    rmSync(join(two, '.git'), { recursive: true, force: true });
    symlinkSync(join(referenceDir, '.git'), join(two, '.git'));
    const r = run(args);
    expect(git(['rev-parse', 'refs/heads/main'], referenceDir), r.text).toBe(work);
  });

  /** `.git/<name>` is moved out of the lane and reached through a link, or gets a second name outside. */
  const share = (kind, name) => {
    const entry = join(two, '.git', name);
    const elsewhere = join(base, 'elsewhere');
    mkdirSync(dirname(entry), { recursive: true });
    if (!existsSync(entry)) writeFileSync(entry, `${at(two)}\n`);
    if (kind === 'second name') linkSync(entry, elsewhere);
    else { renameSync(entry, elsewhere); symlinkSync(elsewhere, entry); }
    return elsewhere;
  };

  it.each([
    ['link', 'logs/HEAD'], ['link', 'logs/refs/heads/main'], ['link', 'logs/refs/remotes/origin/main'],
    ['link', 'FETCH_HEAD'], ['link', 'refs/heads'], ['link', 'refs/remotes/origin'],
    ['second name', 'logs/HEAD'], ['second name', 'FETCH_HEAD'], ['second name', 'ORIG_HEAD'],
    ['second name', 'config'], ['second name', 'refs/heads/kept'],
  ])('does not use a lane with a %s at .git/%s', (kind, name) => {
    const elsewhere = share(kind, name);
    const read = () => (statSync(elsewhere).isFile() ? readFileSync(elsewhere, 'utf8') : readdirSync(elsewhere).join());
    const before = read();
    moveOrigin();
    for (const args of [['refresh', '--lane=2', '--force'], ['acquire', '--lane=2', '--force', '--session=second']]) {
      const r = run(args);
      expect(r.text).toContain('its .git is not a folder of its own');
      expect(existsSync(join(two, 'next.txt')), r.text).toBe(false);
      expect(read(), r.text).toBe(before);
    }
  });

  it('does not use a lane with a part of its git folder that cannot be read', () => {
    const closed = join(two, '.git', 'logs', 'refs');
    chmodSync(closed, 0o000);
    try {
      moveOrigin();
      const r = run(['refresh', '--lane=2', '--force']);
      expect(r.text).toContain('its .git is not a folder of its own');
      expect(existsSync(join(two, 'next.txt')), r.text).toBe(false);
    } finally { chmodSync(closed, 0o755); }
  });

  it('uses a lane whose own object has a second name, as a local clone makes them', () => {
    writeFileSync(join(base, 'blob.txt'), 'made up\n');
    const id = git(['hash-object', '-w', join(base, 'blob.txt')], two);
    linkSync(join(two, '.git', 'objects', id.slice(0, 2), id.slice(2)), join(base, 'elsewhere'));
    expect(refreshed().followed).toBe(true);
  });

  it('repairs nothing through such a lane when it is asked for by number', () => {
    const work = heldWithWork();
    git(['branch', 'kept'], one);
    rmSync(join(two, '.git', 'refs'), { recursive: true, force: true });
    symlinkSync(join(one, '.git', 'refs'), join(two, '.git', 'refs'));
    const r = run(['acquire', '--lane=2', '--force', '--session=second']);
    expect(r.text).toContain('its .git is not a folder of its own');
    expect(r.text).not.toContain('QUARANTINED');
    expect(at(one, 'refs/heads/kept'), r.text).toBe(work);
    expect(at(one, 'refs/heads/main'), r.text).toBe(work);
  });

  it('passes such a lane over by name and hands out another', () => {
    const entry = join(one, '.git', 'logs', 'HEAD');
    renameSync(entry, join(base, 'elsewhere'));
    symlinkSync(join(base, 'elsewhere'), entry);
    moveOrigin();
    const r = run(['acquire', '--session=second']);
    expect(r.code, r.text).toBe(0);
    expect(r.text).toMatch(/lane-1\b.*its \.git is not a folder of its own/);
    expect(existsSync(join(two, 'next.txt')), r.text).toBe(true);
    expect(existsSync(join(one, 'next.txt')), r.text).toBe(false);
    expect(run(['status', '--json']).code).toBe(0);
  });
});

describe('a lane that holds a nested repository', () => {
  let marker;
  it('pins submodule.recurse=false and diff.ignoreSubmodules=dirty independently of the pin list', () => {
    const hardened = laneGitHardeningEnv({});
    const values = new Map(Array.from({ length: Number(hardened.GIT_CONFIG_COUNT) }, (_, i) =>
      [hardened[`GIT_CONFIG_KEY_${i}`], hardened[`GIT_CONFIG_VALUE_${i}`]]));
    expect(values.get('submodule.recurse')).toBe('false');
    expect(values.get('diff.ignoreSubmodules')).toBe('dirty');
  });

  it('a direct hardened reset leaves an active submodule alone despite submodule.recurse=true', () => {
    const source = join(base, 'sub-origin');
    git(['init', '--quiet', source], base);
    const oldSub = commit(source, 'old.txt');
    git(['-c', 'protocol.file.allow=always', 'submodule', 'add', '--quiet', source, 'sub'], two);
    git([...who, 'commit', '--quiet', '-am', 'old submodule'], two);
    const oldParent = git(['rev-parse', 'HEAD'], two);
    const sub = join(two, 'sub');
    const newSub = commit(sub, 'new.txt');
    git(['add', 'sub'], two);
    git([...who, 'commit', '--quiet', '-m', 'new submodule'], two);
    const newParent = git(['rev-parse', 'HEAD'], two);
    git(['config', 'submodule.recurse', 'true'], two);
    expect(git(['config', '--get', 'submodule.sub.active'], two)).toBe('true');
    execFileSync('git', ['reset', '--hard', oldParent], { cwd: two, env: laneGitHardeningEnv(process.env), stdio: 'pipe' });
    expect(git(['rev-parse', 'HEAD'], two)).toBe(oldParent);
    expect(git(['rev-parse', 'HEAD:sub'], two)).toBe(oldSub);
    expect(git(['rev-parse', 'HEAD'], sub)).toBe(newSub);
    expect(readFileSync(join(sub, 'new.txt'), 'utf8')).toBe('new.txt\n');
    // Positive control: this fixture really recurses without the hardening environment.
    git(['reset', '--hard', newParent], two);
    git(['reset', '--hard', oldParent], two);
    expect(git(['rev-parse', 'HEAD'], sub)).toBe(oldSub);
    expect(existsSync(join(sub, 'new.txt'))).toBe(false);
  });

  /** A repository inside lane 2 that the lane's index holds as a submodule, with a filter and a file watcher of its
   *  own, and a file that is nowhere else. `pushed` leaves the lane itself clean and up to date. */
  const nest = ({ programs = true, pushed = false } = {}) => {
    const sub = join(two, 'sub');
    git(['init', '--quiet', sub], two);
    writeFileSync(join(sub, 'file.txt'), 'one\n');
    git(['add', 'file.txt'], sub);
    git([...who, 'commit', '--quiet', '-m', 'inner'], sub);
    git(['add', 'sub'], two);
    if (pushed) {
      git([...who, 'commit', '--quiet', '-m', 'holds a repository'], two);
      git(['push', '--quiet', 'origin', 'HEAD:main'], two);
      git(['pull', '--quiet', 'origin', 'main'], referenceDir);
    }
    writeFileSync(join(sub, 'only-here.txt'), 'only here\n');
    if (programs) {
      marker = join(base, 'ran');
      const program = join(base, 'mark.sh');
      writeFileSync(program, `#!/bin/sh\ntouch '${marker}'\ncat\n`, { mode: 0o755 });
      git(['config', 'filter.made.clean', program], sub);
      writeFileSync(join(sub, '.git', 'info', 'attributes'), '* filter=made\n');
      git(['config', 'core.fsmonitor', program], sub);
    }
    utimesSync(join(sub, 'file.txt'), new Date(0), new Date(0)); // git has to read the file again
    return sub;
  };

  it('is made so that git itself runs those programs', () => {
    nest();
    git(['status', '--porcelain'], two);
    expect(existsSync(marker)).toBe(true);
  });

  it.each([
    ['refresh', ['refresh', '--lane=2']],
    ['refresh --force', ['refresh', '--lane=2', '--force']],
    ['acquire', ['acquire', '--lane=2', '--session=second']],
    ['acquire --force', ['acquire', '--lane=2', '--force', '--session=second']],
    ['reclaim', ['reclaim', '--lane=2']],
    ['reclaim --override', ['reclaim', '--lane=2', '--override', '--reason=test']],
    ['reclaim --salvage', ['reclaim', '--lane=2', '--salvage']],
    ['remove', ['remove', '--lane=2']],
    ['remove --force', ['remove', '--lane=2', '--force']],
    ['trim', ['trim', '--max=1']],
    ['status', ['status']],
  ])('%s leaves it where it is and runs nothing of it', (_name, args) => {
    const sub = nest({ pushed: true });
    env.WE_LANE_SALVAGE_QUIET_MIN = '0';
    env.WE_LANE_SALVAGE_DIR = join(base, 'salvage');
    const head = at(two);
    moveOrigin();
    const r = run(args);
    expect(existsSync(join(sub, 'only-here.txt')), r.text).toBe(true);
    expect(at(two), r.text).toBe(head);
    expect(existsSync(marker), r.text).toBe(false);
  });

  it('names the reason', () => {
    nest({ pushed: true });
    expect(run(['refresh', '--lane=2', '--force']).text).toMatch(/a nested repository is held as a gitlink/);
    expect(run(['remove', '--lane=2']).text).toMatch(/kept — a nested repository is held as a gitlink/);
  });

  it('is not saved, and no program of it runs on the way', () => {
    nest();
    expect(() => snapshotWorkTree(two, { branchRef: 'origin/main' })).toThrow(/a nested repository is held as a gitlink, which a save does not carry/);
    expect(existsSync(marker)).toBe(false);
  });

  it('is told apart from an index entry whose folder holds nothing', () => {
    const sub = nest({ programs: false });
    rmSync(sub, { recursive: true, force: true });
    mkdirSync(sub);
    expect(nestedRepositoryState(two, env)).toBe(null);
  });

  it('is seen under a path that is not text', () => {
    nest({ programs: false });
    const name = Buffer.concat([Buffer.from(`${two}/`), Buffer.from([0x73, 0xff])]);
    try { mkdirSync(name); } catch { return; } // a file system that takes only text has no such path
    writeFileSync(Buffer.concat([name, Buffer.from('/file.txt')]), 'x\n');
    const sha = git(['rev-parse', 'HEAD'], join(two, 'sub'));
    git(['rm', '--cached', '--force', '--quiet', 'sub'], two);
    execFileSync('git', ['update-index', '-z', '--index-info'],
      { cwd: two, input: Buffer.concat([Buffer.from(`160000 ${sha}\t`), Buffer.from([0x73, 0xff, 0x00])]) });
    expect(nestedRepositoryState(two, env)).toBe('nested');
  });

  it('runs nothing of a repository that was taken out of the index but is still committed', () => {
    nest({ pushed: true });
    git(['rm', '--cached', '--quiet', 'sub'], two);
    try { snapshotWorkTree(two, { branchRef: 'origin/main' }); } catch { /* refusing is allowed */ }
    expect(existsSync(marker)).toBe(false);
  });

  it('counts a nested repository that is not in the index as unsaved work', () => {
    const sub = join(two, 'loose');
    git(['init', '--quiet', sub], two);
    writeFileSync(join(sub, 'only-here.txt'), 'only here\n');
    moveOrigin();
    const r = run(['refresh', '--lane=2']);
    expect(existsSync(join(sub, 'only-here.txt')), r.text).toBe(true);
    expect(nestedRepositoryState(two, env)).toBe(null);
  });

  it('is told apart from a plain lane, a folded folder, a damaged one and an index that is not a file', () => {
    expect(nestedRepositoryState(two, env)).toBe(null);
    // A file of exactly 57344 bytes has the four bytes of a nested entry in its size.
    writeFileSync(join(two, 'sized.bin'), 'a'.repeat(57344));
    git(['add', 'sized.bin'], two);
    expect(nestedRepositoryState(two, env)).toBe(null);
    mkdirSync(join(two, 'folder'));
    writeFileSync(join(two, 'folder', 'file.txt'), 'x\n');
    git(['add', 'folder'], two);
    git([...who, 'commit', '--quiet', '-m', 'folders'], two);
    git(['sparse-checkout', 'set', '--cone', '--sparse-index'], two);
    expect(nestedRepositoryState(two, env)).toBe('unreadable');
    git(['sparse-checkout', 'disable'], two);
    writeFileSync(join(two, '.git', 'index'), 'not an index');
    expect(nestedRepositoryState(two, env)).toBe('broken');
    rmSync(join(two, '.git', 'index'));
    execFileSync('mkfifo', [join(two, '.git', 'index')]);
    expect(nestedRepositoryState(two, env)).toBe('unreadable');
  });

  describe('the look at the bytes of the index', () => {
    const index = () => join(two, '.git', 'index');

    it('says "none" for a plain lane', () => {
      expect(surelyHoldsNoRepository(two)).toBe(true);
    });

    it('reads the entries, so the bytes of a nested mode in a size field do not count', () => {
      writeFileSync(join(two, 'sized.bin'), 'a'.repeat(57344));
      git(['add', 'sized.bin'], two);
      expect(surelyHoldsNoRepository(two)).toBe(true);
    });

    it.each([0o160000, 0o160644, 0o1760000])('leaves an entry of mode %i to git, which reads it as a repository', (mode) => {
      nest({ programs: false });
      setMode(mode);
      expect(surelyHoldsNoRepository(two)).toBe(false);
      expect(nestedRepositoryState(two, env)).toBe('nested');
    });

    it('leaves a folder mark of any length to git', () => {
      craft((body) => Buffer.concat([body, Buffer.from([0x73, 0x64, 0x69, 0x72, 0, 0, 0, 4, 1, 1, 1, 1])]));
      expect(surelyHoldsNoRepository(two)).toBe(false);
    });

    it('leaves a split index to git, also with its other file gone', () => {
      git(['update-index', '--split-index'], two);
      expect(surelyHoldsNoRepository(two)).toBe(false);
      for (const name of readdirSync(join(two, '.git'))) if (name.startsWith('sharedindex.')) rmSync(join(two, '.git', name));
      expect(surelyHoldsNoRepository(two)).toBe(false);
      expect(nestedRepositoryState(two, env)).not.toBe(null);
    });

    it('leaves a sparse index to git', () => {
      mkdirSync(join(two, 'folder'));
      writeFileSync(join(two, 'folder', 'file.txt'), 'x\n');
      git(['add', 'folder'], two);
      git([...who, 'commit', '--quiet', '-m', 'folders'], two);
      git(['sparse-checkout', 'set', '--cone', '--sparse-index'], two);
      expect(surelyHoldsNoRepository(two)).toBe(false);
    });

    it.each([
      ['no index', () => rmSync(index())],
      ['a pipe', () => { rmSync(index()); execFileSync('mkfifo', [index()]); }],
      ['too short', () => writeFileSync(index(), 'DIRC')],
      ['an unknown version', () => { const bytes = readFileSync(index()); bytes.writeUInt32BE(9, 4); writeFileSync(index(), bytes); }],
      ['another file', () => writeFileSync(index(), 'x'.repeat(100))],
    ])('leaves %s to git', (_name, change) => {
      change();
      expect(surelyHoldsNoRepository(two)).toBe(false);
    });

    it('leaves an index that changes while it is read to git', () => {
      const read = (fd) => { const bytes = readFileSync(fd); appendFileSync(index(), 'x'); return bytes; };
      expect(surelyHoldsNoRepository(two, { read })).toBe(false);
    });

    it('does not read an index over 64 MiB, and leaves it to git', () => {
      truncateSync(index(), 64 * 1024 * 1024 + 1);
      let reads = 0;
      expect(surelyHoldsNoRepository(two, { read: (fd) => { reads += 1; return readFileSync(fd); } })).toBe(false);
      expect(reads).toBe(0);
    });
  });

  it.each([
    ['diff', ['diff', '--no-ext-diff', '--no-textconv', '--ignore-submodules=dirty', 'HEAD']],
    ['stash show', ['stash', 'show', '--no-ext-diff', '--no-textconv', '-p', 'stash@{0}']],
  ])('%s shows a moved entry without a second diff inside it', (name, args) => {
    const sub = nest({ programs: false, pushed: true });
    commit(sub, 'second.txt');
    if (name === 'stash show') {
      // A moved entry alone is not stashed, and a stash takes it from the index only: an edited file goes with it.
      writeFileSync(join(two, 'file.txt'), 'edited\n');
      git(['add', 'sub', 'file.txt'], two);
      git([...who, 'stash', 'push', '--quiet'], two);
    }
    marker = join(base, 'ran');
    const program = join(base, 'differ.sh');
    writeFileSync(program, `#!/bin/sh\ntouch '${marker}'\n`, { mode: 0o755 });
    git(['config', 'diff.external', program], sub);
    git(['config', 'diff.submodule', 'diff'], two);
    const out = execFileSync('git', args, { cwd: two, env: laneGitHardeningEnv(env), encoding: 'utf8' });
    expect(existsSync(marker)).toBe(false);
    expect(out).toMatch(/Subproject commit/);
  });

  /** `git` that changes the folder of the nested entry just before the save adds the work tree. */
  const beforeTheAdd = (change) => {
    const real = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
    writeFileSync(join(base, 'bin', 'git'), `#!/bin/sh\ncase " $* " in *" add -A "*) ${change} ;; esac\nexec "${real}" "$@"\n`, { mode: 0o755 });
    const path = process.env.PATH;
    process.env.PATH = `${join(base, 'bin')}:${path}`;
    return () => { process.env.PATH = path; };
  };

  it('adds nothing of a folder that is filled again after the look at it', () => {
    const sub = nest({ pushed: true });
    const aside = join(base, 'aside');
    renameSync(sub, aside);
    mkdirSync(sub);
    writeFileSync(join(two, 'extra.txt'), 'x\n');
    const restore = beforeTheAdd(`rmdir '${sub}' && mv '${aside}' '${sub}'`);
    try {
      expect(() => snapshotWorkTree(two, { branchRef: 'origin/main' })).toThrow(/a nested repository is held as a gitlink/);
    } finally { restore(); }
    expect(existsSync(join(sub, 'only-here.txt'))).toBe(true);
    expect(existsSync(marker)).toBe(false);
  });

  it.each([['a changed file', true], ['a new file', false]])('runs nothing when a repository takes the place of %s during the save', (_name, tracked) => {
    const path = join(two, 'plain.txt');
    writeFileSync(path, 'one\n');
    if (tracked) {
      git(['add', 'plain.txt'], two);
      git([...who, 'commit', '--quiet', '-m', 'plain'], two);
      writeFileSync(path, 'two\n');
    }
    const made = nest({ pushed: true });
    const aside = join(base, 'aside');
    renameSync(made, aside);
    git(['rm', '--cached', '--quiet', 'sub'], two);
    git([...who, 'commit', '--quiet', '-m', 'without it'], two);
    const real = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
    writeFileSync(join(base, 'bin', 'git'), `#!/bin/sh\ncase " $* " in *" add --sparse "*) rm '${path}' && mv '${aside}' '${path}' ;; esac\nexec "${real}" "$@"\n`, { mode: 0o755 });
    const before = process.env.PATH;
    process.env.PATH = `${join(base, 'bin')}:${before}`;
    try {
      expect(() => snapshotWorkTree(two, { branchRef: 'origin/main' })).toThrow(/took the place of a file/);
    } finally { process.env.PATH = before; }
    expect(existsSync(join(path, 'only-here.txt'))).toBe(true);
    expect(existsSync(marker)).toBe(false);
  });

  it.each([
    ['is gone', (sub) => rmSync(sub, { recursive: true, force: true })],
    ['is a file now', (sub) => { rmSync(sub, { recursive: true, force: true }); writeFileSync(sub, 'x\n'); }],
  ])('keeps a lane whose committed entry %s', (_name, change) => {
    const sub = nest({ programs: false, pushed: true });
    change(sub);
    writeFileSync(join(two, 'extra.txt'), 'x\n');
    expect(() => snapshotWorkTree(two, { branchRef: 'origin/main' })).toThrow(/nested repository/);
  });

  it('keeps a lane whose entry has moved to another commit', () => {
    const sub = nest({ programs: false, pushed: true });
    commit(sub, 'second.txt');
    expect(() => snapshotWorkTree(two, { branchRef: 'origin/main' })).toThrow(/nested repository/);
  });

  it('saves a lane whose entry holds nothing', () => {
    const sub = nest({ programs: false, pushed: true });
    rmSync(sub, { recursive: true, force: true });
    mkdirSync(sub);
    writeFileSync(join(two, 'extra.txt'), 'x\n');
    expect(snapshotWorkTree(two, { branchRef: 'origin/main' }).wipSha).toMatch(/^[0-9a-f]{40}$/);
  });

  it.each([
    ['the health watch', (dir) => defaultReadPorcelain(dir)],
    ['the lease reaper', (dir) => laneQuietSincePr(dir, { prMergeSha: 'HEAD', prMergedAt: '2026-01-01T00:00:00Z', leaseAcquiredAt: '2026-01-01T00:00:00Z', nowMs: Date.now() })],
    ['the card save', (dir) => salvageLaneCards({ dir, lane: 2, salvageRoot: join(base, 'store'), isLeaseCurrent: () => true })],
  ])('the status read of %s runs no program that the lane names', (_name, read) => {
    marker = join(base, 'ran');
    const program = join(base, 'mark.sh');
    writeFileSync(program, `#!/bin/sh\ntouch '${marker}'\ncat\n`, { mode: 0o755 });
    git(['config', 'filter.made.clean', program], two);
    writeFileSync(join(two, '.git', 'info', 'attributes'), '* filter=made\n');
    git(['config', 'core.fsmonitor', program], two);
    utimesSync(join(two, 'file.txt'), new Date(0), new Date(0));
    read(two);
    expect(existsSync(marker)).toBe(false);
  });

  it('keeps a lane whose index gives no answer in time', () => {
    nest({ programs: false });
    expect(nestedRepositoryState(two, env, { timeoutMs: 1 })).toBe('unreadable');
  });

  /** Rewrites the lane's index by hand, with a right checksum: an agent can write these bytes too. */
  const craft = (edit) => {
    const file = join(two, '.git', 'index');
    const body = edit(readFileSync(file).subarray(0, -20));
    writeFileSync(file, Buffer.concat([body, createHash('sha1').update(body).digest()]));
  };
  const setMode = (mode) => craft((body) => {
    const at = body.indexOf(Buffer.from([0, 0, 0xe0, 0]));
    expect(at).toBeGreaterThan(0);
    body.writeUInt32BE(mode, at);
    return body;
  });

  it.each([
    ['refresh --force', ['refresh', '--lane=2', '--force']],
    ['acquire --force', ['acquire', '--lane=2', '--force', '--session=second']],
    ['reclaim --override', ['reclaim', '--lane=2', '--override', '--reason=test']],
    ['status', ['status']],
  ])('%s runs nothing when the entry has an unusual mode', (_name, args) => {
    const sub = nest({ pushed: true });
    setMode(0o160644);
    const r = run(args);
    expect(existsSync(marker), r.text).toBe(false);
    expect(existsSync(join(sub, 'only-here.txt')), r.text).toBe(true);
  });

  describe('the switch that every status and diff in a lane carries', () => {
    it('runs nothing, and still tells of an entry taken out of the index', () => {
      nest({ pushed: true });
      const status = () => git(laneReadArgs(['status', '--porcelain']), two);
      const diff = () => git(laneReadArgs(['diff', '--name-only', 'HEAD']), two);
      status();
      diff();
      git(['rm', '--cached', '--quiet', '-f', 'sub'], two);
      expect(status()).toMatch(/^D {2}sub$/m);
      expect(diff()).toMatch(/^sub$/m);
      expect(existsSync(marker)).toBe(false);
    });

    it('is put among the options, once, ahead of any revision or path', () => {
      const flag = '--ignore-submodules=dirty';
      expect(laneReadArgs(['status', '--porcelain'])).toEqual(['status', '--porcelain', flag]);
      expect(laneReadArgs(['-c', 'core.fileMode=true', 'diff', '--ignore-submodules=none', 'HEAD', '--', 'status']))
        .toEqual(['-c', 'core.fileMode=true', 'diff', flag, 'HEAD', '--', 'status']);
      expect(laneReadArgs(laneReadArgs(['diff-index', '--cached', 'HEAD']))).toEqual(['diff-index', '--cached', flag, 'HEAD']);
      expect(laneReadArgs(['log', '--', 'diff'])).toEqual(['log', '--', 'diff']);
      // The value of an option is no switch; behind a value the switch is one again.
      expect(laneReadArgs(['diff', '-G', '--ignore-submodules=none', 'HEAD'])).toEqual(['diff', flag, '-G', '--ignore-submodules=none', 'HEAD']);
      expect(laneReadArgs(['diff', '-S', '-G', '--ignore-submodules=none', 'HEAD'])).toEqual(['diff', flag, '-S', '-G', 'HEAD']);
      expect(laneReadArgs(['diff', '-G', '--', '--ignore-submodules=none', 'HEAD'])).toEqual(['diff', flag, '-G', '--', 'HEAD']);
    });

    const LANE_CODE = ['lane-pool', 'lane-whois', 'verify-lane', 'lib/lane-git-hardening', 'lib/lane-salvage', 'lib/lane-litter',
      'lib/lane-card-salvage', 'lib/lane-pool-recover', 'lib/lane-history', 'lib/lane-repair', 'lib/verify-lane-gate'];
    const source = (name) => readFileSync(resolve(process.cwd(), 'scripts', `${name}.mjs`), 'utf8').split('\n');
    const bareRead = /\[(?:'-c', '[^']*', )?'(?:status|diff|diff-index|diff-files)',(?![^\]]*--ignore-submodules=dirty)/;

    it.each(LANE_CODE)('%s hands git no status or diff without it', (name) => {
      const lines = source(name);
      // A call whose arguments are built elsewhere passes them through the one function.
      expect(lines.filter((line) => /('git', |readGit\()(?!\[)/.test(line) && !/^\s*(\/\/|\*)/.test(line)
        && !/laneReadArgs\(|hardenLaneGitArgs\(/.test(line))).toEqual([]);
      // A call written out at the place carries the switch there.
      expect(lines.filter((line) => /('git', |readGit\()\[/.test(line) && bareRead.test(line))).toEqual([]);
    });

    it.each(['lane-drain', 'conveyor/lane-pool-health-watch', 'conveyor/lease-reaper', 'readiness/scope-lease-collect'])(
      '%s writes it at each status it reads in a lane', (name) => {
        expect(source(name).filter((line) => /\['(status|diff-index)', '/.test(line) && bareRead.test(line))).toEqual([]);
      });
  });

  describe('and whose work tree is set elsewhere', () => {
    const elsewhere = (kind) => {
      const tree = kind === 'beside' ? join(base, 'tree') : join(base, 'pool', 'steerpool');
      mkdirSync(tree, { recursive: true });
      const inside = nest({ pushed: true });
      renameSync(inside, join(tree, 'sub'));
      git(['config', 'core.worktree', tree], two);
      return join(tree, 'sub', 'only-here.txt');
    };

    it.each(['beside', 'above'].flatMap((kind) => [
      ['status'], ['list', '--acquirable'], ['refresh', '--lane=2'], ['refresh', '--lane=2', '--force'], ['acquire', '--session=second'],
      ['reclaim', '--lane=2', '--override', '--reason=test'], ['remove', '--lane=2'], ['remove', '--lane=2', '--force'], ['trim', '--max=1'], ['gc'],
    ].map((args) => [kind, args.join(' '), args])))('%s the lane, %s runs nothing there', (kind, _name, args) => {
      const file = elsewhere(kind);
      const r = run(args);
      expect(existsSync(marker), r.text).toBe(false);
      expect(existsSync(file), r.text).toBe(true);
      expect(existsSync(join(two, '.git')), r.text).toBe(true);
    });
  });

  it.each([
    ['release of a held lane', () => run(['release', '--lane=2', '--session=second'])],
    ['the litter clean-up', () => cleanLaneLitter(two)],
    ['the tree hash of the check', () => {
      const laneEnv = laneGitHardeningEnv(env);
      const read = (args) => execFileSync('git', hardenLaneGitArgs(args), { cwd: two, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: laneEnv }).trim();
      return computeWorkingTreeHash({ runGit: read, fileMode: (f) => lstatSync(join(two, f)).mode });
    }],
  ])('runs nothing of it at %s', (name, act) => {
    if (name.startsWith('release')) expect(run(['acquire', '--lane=2', '--session=second']).code).toBe(0);
    nest();
    try { act(); } catch { /* refusing is allowed */ }
    expect(existsSync(marker)).toBe(false);
  });

  it.each([
    ['damaged', () => writeFileSync(join(two, '.git', 'index'), 'not an index')],
    ['missing', () => rmSync(join(two, '.git', 'index'))],
  ])('remove keeps a lane whose index is %s, with any switch', (_name, change) => {
    const sub = nest({ programs: false });
    change();
    for (const args of [['remove', '--lane=2'], ['remove', '--lane=2', '--force']]) {
      const r = run(args);
      expect(r.text).toMatch(/kept — its index is damaged or missing/);
      expect(existsSync(join(sub, 'only-here.txt')), r.text).toBe(true);
    }
  });

  it.each([['with a work tree', []], ['bare', ['--bare']]])('remove keeps a lane that holds a repository unknown to its index, %s, with any switch', (_name, kind) => {
    const loose = join(two, 'deep', 'loose');
    mkdirSync(loose, { recursive: true });
    git(['init', '--quiet', ...kind], loose);
    writeFileSync(join(loose, 'only-here.txt'), 'work\n');
    for (const args of [['remove', '--lane=2'], ['remove', '--lane=2', '--force'], ['remove', '--all']]) {
      const r = run(args);
      expect(r.text).toMatch(/lane-2: kept — it holds another repository \(deep\/loose\)/);
      expect(existsSync(join(loose, 'only-here.txt')), r.text).toBe(true);
    }
  });

  it('remove still deletes a lane that holds only a linked worktree of its own', () => {
    git(['worktree', 'add', '--quiet', '--detach', join(two, '.claude', 'worktrees', 'made-up')], two);
    const r = run(['remove', '--lane=2']);
    expect(r.code, r.text).toBe(0);
    expect(existsSync(two), r.text).toBe(false);
  });

  it.each([
    ['a file of its own', (at) => writeFileSync(join(at, 'only-here.txt'), 'work\n')],
    ['a commit of its own', (at) => git([...who, 'commit', '--quiet', '--allow-empty', '-m', 'only here'], at)],
    ['a file beside it', (at) => writeFileSync(join(at, '..', 'only-here.txt'), 'work\n')],
    ['a file elsewhere in the lane', () => writeFileSync(join(two, 'only-here.txt'), 'work\n')],
  ])('remove keeps a lane whose own linked worktree comes with %s', (_name, change) => {
    const at = join(two, '.claude', 'worktrees', 'made-up');
    git(['worktree', 'add', '--quiet', '--detach', at], two);
    change(at);
    const r = run(['remove', '--lane=2']);
    expect(r.text).toMatch(/lane-2: kept/);
    expect(existsSync(at), r.text).toBe(true);
  });

  it.each([
    ['refresh --force', ['refresh', '--lane=2', '--force']],
    ['provision --force', ['provision', '--count=2', '--force']],
    ['acquire --force', ['acquire', '--lane=2', '--force', '--session=second']],
    ['reclaim --override', ['reclaim', '--lane=2', '--override', '--reason=test']],
    ['remove', ['remove', '--lane=2']],
  ])('%s changes nothing in the clone that a linked lane folder leads to', (_name, args) => {
    const other = join(base, 'other');
    renameSync(two, other);
    symlinkSync(other, two);
    const head = commit(other, 'unpushed.txt');
    writeFileSync(join(other, 'only-here.txt'), 'work\n');
    moveOrigin();
    const r = run(args);
    expect(at(other), r.text).toBe(head);
    expect(readFileSync(join(other, 'only-here.txt'), 'utf8'), r.text).toBe('work\n');
  });
});

describe('the two judgements', () => {
  const listing = (...entries) => entries.map(([key, value]) => `local\0${key}\n${value}\0`).join('');
  const fetchLines = STANDARD_LINES.split('\n');
  const drift = (url, origin) => originDrift(listing(['remote.origin.url', url], ...fetchLines.map((l) => ['remote.origin.fetch', l])),
    { dir: '/made-up/lane', origin, fetchLines });

  it('takes two spellings of one repository on github.com as one', () => {
    expect(drift('git@github.com:team/tool.git', 'https://github.com/team/tool')).toEqual({ address: false, mapping: false });
    expect(drift('ssh://git@github.com/team/tool.git', 'git@github.com:team/tool').address).toBe(false);
    expect(drift('http://github.com/team/tool', 'https://github.com/team/tool').address).toBe(true);
    expect(drift('https://github.com/team/other', 'https://github.com/team/tool').address).toBe(true);
  });

  it.each([
    ['git@example.invalid:team/tool.git', 'ssh://git@example.invalid/team/tool.git'],
    ['ssh://git@example.invalid/team/tool.git', 'https://example.invalid/team/tool.git'],
    ['git@example.invalid:/team/tool.git', 'git@example.invalid:team/tool.git'],
    ['other@example.invalid:team/tool.git', 'git@example.invalid:team/tool.git'],
    ['https://example.invalid/team/tool.git', 'https://example.invalid/team/tool'],
  ])('on another host %s is not %s', (url, origin) => {
    expect(drift(url, origin).address).toBe(true);
    expect(drift(origin, url).address).toBe(true);
    expect(drift(url, url).address).toBe(false);
  });

  it('does not take the settings of a remote named ORIGIN for origin', () => {
    const upper = [['remote.ORIGIN.url', '/made-up/pool'], ...fetchLines.map((l) => ['remote.ORIGIN.fetch', l])];
    expect(originDrift(listing(...upper), { dir: '/made-up/lane', origin: '/made-up/pool', fetchLines })).toEqual({ address: true, mapping: true });
  });

  it.each([
    ' https://github.com/team/tool',
    'https://other.invalid?@github.com/team/tool',
    'https://other.invalid#@github.com/team/tool',
    'https://other.invalid\\@github.com/team/tool',
    'https://other.invalid @github.com/team/tool',
    'ssh://other.invalid?@github.com/team/tool',
  ])('does not take %j for the pool', (url) => {
    expect(drift(url, 'https://github.com/team/tool').address).toBe(true);
  });

  it('takes a blank at either end of a folder name as part of the name', () => {
    expect(drift('/made-up/pool ', '/made-up/pool').address).toBe(true);
    expect(drift('/made-up/pool', '/made-up/pool ').address).toBe(true);
    expect(drift('/made-up/pool ', '/made-up/pool ').address).toBe(false);
  });

  it('takes a file:// address for a folder only where git reads it as that folder', () => {
    expect(drift('file:///made-up/pool', '/made-up/pool').address).toBe(false);
    // With a host, or a `%`, git reads the address its own way.
    expect(drift('file://host/pool', '/made-up/lane/host/pool').address).toBe(true);
    expect(drift('file://../../made-up/pool', '/made-up/pool').address).toBe(true);
    expect(drift('file:///made-up/l%78', '/made-up/l%78').address).toBe(true);
    expect(drift('file://host/pool', 'file://host/pool').address).toBe(false);
  });

  it('asks for what must be there', () => {
    expect(originDrift(listing(), { dir: '/made-up/lane', origin: 'https://example.invalid/team/tool', fetchLines })).toEqual({ address: true, mapping: true });
  });

  it('knows what belongs in a lane, and ignores the account settings', () => {
    expect(namesLanePrograms(listing(['core.bare', 'false'], ['remote.upstream.url', 'x'], ['core.excludesfile', 'x']))).toBe(false);
    expect(namesLanePrograms(listing(['core.sshcommand', 'x']))).toBe(true);
    expect(namesLanePrograms('global\0core.sshcommand\nx\0')).toBe(false);
  });

  it('uses no lane whose refs a setting that stayed behind keeps elsewhere', () => {
    const ordinary = ['core.bare', 'false'];
    for (const format of ['files', 'reftable']) expect(namesLanePrograms(listing(ordinary, ['extensions.refstorage', format]))).toBe(false);
    for (const format of ['files:///other/.git', 'reftable://../x', 'other', '']) expect(namesLanePrograms(listing(ordinary, ['extensions.refstorage', format]))).toBe(true);
  });
});
