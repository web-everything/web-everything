/**
 * @file scripts/__tests__/lane-pool-siblings.test.mjs
 * @description Proof of the #2349 generalization of `ensureFuiSibling` (#2166) into a per-repo
 *   pushable+built sibling-clone provisioner, ratified in #2282
 *   (docs/agent/platform-decisions.md#pool-siblings-real-built-clones). These tests spawn the real CLI
 *   against throwaway local origins + reference checkouts (no network, no shared pool root) and assert:
 *   the WE pool provisions REAL git clones (not symlinks) for its constellation siblings; each sibling is
 *   rebuilt via its own `build:tools` where it has one; a legacy pre-#2282 symlink is replaced with a real
 *   clone; a dirty/ahead sibling clone is left untouched on refresh (the #2267 data-loss guard, now
 *   load-bearing for a real pushable clone too); and a non-WE pool provisions no siblings at all.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawnSync, execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync, existsSync, symlinkSync, lstatSync, realpathSync, linkSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import foreignGitDirBreak from '../conveyor/soak/breaks/pool-clone-foreign-git-dir.mjs';

const SCRIPT = resolve(process.cwd(), 'scripts/lane-pool.mjs');

function git(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

function runPool(args, extraEnv = {}) {
  const r = spawnSync('node', [SCRIPT, ...args], { encoding: 'utf8', env: { ...process.env, ...extraEnv } });
  return { code: r.status ?? 1, out: String(r.stdout || ''), err: String(r.stderr || '') };
}

let base, originDir, referenceDir, poolRoot;

// A tiny dependency-free package published at a `file:` path under `base`, so `npm ci`/`npm install`
// resolves it fully OFFLINE (no registry). A `requiresDeps` build:tools `require`s it, so the build can
// ONLY succeed if the provisioner installed the clone's node_modules first — the regression this guards.
function makeLocalDep() {
  const dir = join(base, 'localdep');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'localdep', version: '1.0.0', main: 'index.js' }) + '\n');
  writeFileSync(join(dir, 'index.js'), 'module.exports = 42;\n');
  return dir;
}

// Creates a bare origin + a checkout SIBLING of `referenceDir` (i.e. under `base`, matching
// `primarySiblingPath`'s `dirname(repo.referencePath)` resolution), with an optional `build:tools` script.
// `requiresDeps` (only meaningful with `withBuildTools`) makes the build depend on an installed module, so
// it fails on a fresh clone unless the provisioner ran `npm ci`/`install` on the clone first (#2349).
function makeSiblingPrimary(name, { withBuildTools, requiresDeps } = {}) {
  const originBare = join(base, `${name}-origin.git`);
  const checkout = join(base, name); // sibling of referenceDir (both live directly under base)
  git(['init', '--quiet', '--bare', '--initial-branch=main', originBare]);
  git(['clone', '--quiet', originBare, checkout]);
  const pkg = { name, version: '0.0.0', scripts: {} };
  if (withBuildTools && requiresDeps) {
    // `require('localdep')` resolves ONLY if node_modules was installed on the fresh clone — a build with
    // no deps throws ERR_MODULE_NOT_FOUND (mirrors FUI's static `import esbuild` / `npx tsc`), so the
    // dist/ marker never appears and the build-produces-dist assertion fails if npm ci was skipped.
    pkg.dependencies = { localdep: `file:${makeLocalDep()}` };
    pkg.scripts['build:tools'] =
      'node -e "require(\'localdep\');require(\'fs\').mkdirSync(\'dist\',{recursive:true});require(\'fs\').writeFileSync(\'dist/marker.txt\',\'built\\n\')"';
  } else if (withBuildTools) {
    // Pure-node script — no deps needed, so `npm run build:tools` works with no node_modules.
    pkg.scripts['build:tools'] =
      'node -e "require(\'fs\').mkdirSync(\'dist\',{recursive:true});require(\'fs\').writeFileSync(\'dist/marker.txt\',\'built\\n\')"';
  } else {
    pkg.scripts.build = 'echo not-a-build-tools-repo';
  }
  writeFileSync(join(checkout, 'package.json'), JSON.stringify(pkg, null, 2) + '\n');
  writeFileSync(join(checkout, 'file.txt'), 'v1\n');
  git(['add', '.'], checkout);
  git(['-c', 'user.email=t@t.com', '-c', 'user.name=t', 'commit', '--quiet', '-m', 'v1'], checkout);
  git(['push', '--quiet', 'origin', 'main'], checkout);
  return { originBare, checkout };
}

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'lane-pool-siblings-'));
  originDir = join(base, 'origin.git');
  referenceDir = join(base, 'reference');
  poolRoot = join(base, 'pool');

  git(['init', '--quiet', '--bare', '--initial-branch=main', originDir]);
  git(['clone', '--quiet', originDir, referenceDir]);
  writeFileSync(join(referenceDir, 'file.txt'), 'v1\n');
  git(['add', 'file.txt'], referenceDir);
  git(['-c', 'user.email=t@t.com', '-c', 'user.name=t', 'commit', '--quiet', '-m', 'v1'], referenceDir);
  git(['push', '--quiet', 'origin', 'main'], referenceDir);
});

afterEach(() => {
  rmSync(base, { recursive: true, force: true });
});

function provisionWePool() {
  makeSiblingPrimary('frontierui', { withBuildTools: true });
  makeSiblingPrimary('plateau-app', { withBuildTools: false });
  return runPool(
    ['provision', '--count=1', `--origin=${originDir}`, `--reference=${referenceDir}`, '--name=web-everything', '--branch=main', '--no-install'],
    { LANE_POOL_ROOT: poolRoot },
  );
}

describe('lane-pool constellation sibling clones (#2166 → #2282 → #2349)', () => {
  it('checks foreign Git directories by pool position for present and future clone names', async () => {
    expect(foreignGitDirBreak.judge(await foreignGitDirBreak.run())).toEqual([]);
  });

  it('provisions REAL pushable clones (not symlinks) for frontierui + plateau-app on the WE pool', () => {
    const r = provisionWePool();
    expect(r.code).toBe(0);
    const fuiDir = join(poolRoot, 'web-everything', 'frontierui');
    const plateauDir = join(poolRoot, 'web-everything', 'plateau-app');
    expect(existsSync(join(fuiDir, '.git'))).toBe(true);
    expect(lstatSync(fuiDir).isSymbolicLink()).toBe(false);
    expect(existsSync(join(plateauDir, '.git'))).toBe(true);
    expect(lstatSync(plateauDir).isSymbolicLink()).toBe(false);
    // A real pushable clone: its own origin remote points at the primary sibling's bare origin, not a
    // symlink pointing at the primary checkout itself.
    expect(git(['remote', 'get-url', 'origin'], fuiDir)).toBe(join(base, 'frontierui-origin.git'));
  });

  it('installs the clone deps then rebuilds a sibling via its own build:tools (skips where it has none)', () => {
    // frontierui's build:tools `require`s a dep that exists ONLY after the provisioner installs the fresh
    // clone's node_modules — so this asserts the #2349 `ensureDeps`-before-build:tools step really runs
    // (`--reference` shares git objects, NOT node_modules), not just that some build:tools was invoked.
    makeSiblingPrimary('frontierui', { withBuildTools: true, requiresDeps: true });
    makeSiblingPrimary('plateau-app', { withBuildTools: false });
    const r = runPool(
      ['provision', '--count=1', `--origin=${originDir}`, `--reference=${referenceDir}`, '--name=web-everything', '--branch=main', '--no-install'],
      { LANE_POOL_ROOT: poolRoot },
    );
    expect(r.code).toBe(0);
    const fuiDir = join(poolRoot, 'web-everything', 'frontierui');
    // Deps were installed on the clone (the direct proof the provisioner didn't skip npm ci/install).
    expect(existsSync(join(fuiDir, 'node_modules', 'localdep'))).toBe(true);
    // And the build — which imports that dep — produced its dist/ artifact (fails if deps were skipped).
    const fuiMarker = join(fuiDir, 'dist', 'marker.txt');
    expect(existsSync(fuiMarker)).toBe(true);
    expect(readFileSync(fuiMarker, 'utf8')).toBe('built\n');
    // plateau-app has no build:tools script — no dist/ (and no deps install) from this provisioner.
    expect(existsSync(join(poolRoot, 'web-everything', 'plateau-app', 'dist'))).toBe(false);
  });

  it.each([['before the first clone', false], ['after it', true]])(
    'reads a relative address of the primary checkout from that checkout, set %s', (_name, cloneFirst) => {
      // Without build tools: their output would leave the clone dirty, and a dirty clone is not reset.
      const { checkout, originBare } = makeSiblingPrimary('frontierui', { withBuildTools: false });
      makeSiblingPrimary('plateau-app', { withBuildTools: false });
      const provision = () => runPool(
        ['provision', '--count=1', `--origin=${originDir}`, `--reference=${referenceDir}`, '--name=web-everything', '--branch=main', '--no-install'],
        { LANE_POOL_ROOT: poolRoot },
      );
      const fuiDir = join(poolRoot, 'web-everything', 'frontierui');
      if (cloneFirst) expect(provision().code).toBe(0);
      writeFileSync(join(checkout, 'file.txt'), 'v2\n');
      git(['-c', 'user.email=t@t.com', '-c', 'user.name=t', 'commit', '--quiet', '-am', 'v2'], checkout);
      git(['push', '--quiet', 'origin', 'main'], checkout);
      git(['remote', 'set-url', 'origin', '../frontierui-origin.git'], checkout);
      const r = provision();
      expect(r.code, r.err).toBe(0);
      expect(realpathSync(git(['remote', 'get-url', 'origin'], fuiDir)), r.err).toBe(realpathSync(originBare));
      expect(git(['rev-parse', 'HEAD'], fuiDir), r.err).toBe(git(['rev-parse', 'HEAD'], checkout));
    });

  it('resets a sibling to the commit its fetch brought, also when the remembered ref is moved after the check', () => {
    const { checkout } = makeSiblingPrimary('frontierui', { withBuildTools: false });
    makeSiblingPrimary('plateau-app', { withBuildTools: false });
    const provision = (extra = {}) => runPool(
      ['provision', '--count=1', `--origin=${originDir}`, `--reference=${referenceDir}`, '--name=web-everything', '--branch=main', '--no-install'],
      { LANE_POOL_ROOT: poolRoot, ...extra },
    );
    expect(provision().code).toBe(0);
    writeFileSync(join(checkout, 'file.txt'), 'v2\n');
    git(['-c', 'user.email=t@t.com', '-c', 'user.name=t', 'commit', '--quiet', '-am', 'v2'], checkout);
    git(['push', '--quiet', 'origin', 'main'], checkout);
    // Right before the checkout and the reset, origin/main is moved to a commit that origin never had.
    const real = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
    const flag = join(base, 'moved');
    mkdirSync(join(base, 'late-bin'));
    writeFileSync(join(base, 'late-bin', 'git'),
      `#!/bin/sh\ncase "$PWD" in */frontierui) case " $* " in *" -B main "*|*" reset --hard "*) : > '${flag}'; made=$('${real}' -c user.email=t@t.com -c user.name=t commit-tree 'HEAD^{tree}' -p HEAD -m moved); '${real}' update-ref refs/remotes/origin/main "$made";; esac;; esac\nexec '${real}' "$@"\n`, { mode: 0o755 });
    const r = provision({ PATH: `${join(base, 'late-bin')}:${process.env.PATH}` });
    expect(r.code, r.err).toBe(0);
    expect(existsSync(flag), r.err).toBe(true);
    const fuiDir = join(poolRoot, 'web-everything', 'frontierui');
    expect(git(['rev-parse', 'HEAD'], fuiDir), r.err).toBe(git(['rev-parse', 'HEAD'], checkout));
    expect(git(['rev-parse', '--abbrev-ref', 'main@{upstream}'], fuiDir)).toBe('origin/main');
  });

  it('replaces a legacy pre-#2282 symlink sibling with a real clone', () => {
    makeSiblingPrimary('frontierui', { withBuildTools: true });
    makeSiblingPrimary('plateau-app', { withBuildTools: false });
    // Pre-seed the pool dir with the OLD #2166 symlink before provisioning.
    const poolDir = join(poolRoot, 'web-everything');
    execFileSync('mkdir', ['-p', poolDir]);
    symlinkSync(join(base, 'frontierui'), join(poolDir, 'frontierui'));
    expect(lstatSync(join(poolDir, 'frontierui')).isSymbolicLink()).toBe(true);

    const r = runPool(
      ['provision', '--count=1', `--origin=${originDir}`, `--reference=${referenceDir}`, '--name=web-everything', '--branch=main', '--no-install'],
      { LANE_POOL_ROOT: poolRoot },
    );
    expect(r.code).toBe(0);
    const fuiDir = join(poolDir, 'frontierui');
    expect(lstatSync(fuiDir).isSymbolicLink()).toBe(false);
    expect(existsSync(join(fuiDir, '.git'))).toBe(true);
  });

  it('leaves a DIRTY sibling clone untouched on refresh (data-loss guard, now load-bearing for a real clone)', () => {
    expect(provisionWePool().code).toBe(0);
    const fuiDir = join(poolRoot, 'web-everything', 'frontierui');
    writeFileSync(join(fuiDir, 'file.txt'), 'v1\nUNCOMMITTED EDIT\n');

    const r = runPool(
      ['refresh', `--reference=${referenceDir}`, '--name=web-everything', '--branch=main', '--no-install'],
      { LANE_POOL_ROOT: poolRoot },
    );
    expect(r.code).toBe(0);
    expect(readFileSync(join(fuiDir, 'file.txt'), 'utf8')).toBe('v1\nUNCOMMITTED EDIT\n');
  });

  it('WARNS (not crashes) when a sibling clone fails — the WE lanes still provision + status still prints', () => {
    const fui = makeSiblingPrimary('frontierui', { withBuildTools: true });
    makeSiblingPrimary('plateau-app', { withBuildTools: false });
    // Break the frontierui origin AFTER its primary checkout has it configured, so `git remote get-url
    // origin` still resolves a URL but the actual `git clone <url>` fails (simulates a network blip / moved
    // remote / auth failure — the primary's own checkout is otherwise perfectly healthy).
    rmSync(fui.originBare, { recursive: true, force: true });

    const r = runPool(
      ['provision', '--count=1', `--origin=${originDir}`, `--reference=${referenceDir}`, '--name=web-everything', '--branch=main', '--no-install'],
      { LANE_POOL_ROOT: poolRoot },
    );
    expect(r.code).toBe(0); // must not crash the whole command
    expect(r.err).toMatch(/frontierui sibling clone failed/);
    // The WE lane itself must still have been provisioned despite the sibling clone failure.
    expect(existsSync(join(poolRoot, 'web-everything', 'lane-1', '.git'))).toBe(true);
    // No partial/broken clone left behind.
    expect(existsSync(join(poolRoot, 'web-everything', 'frontierui'))).toBe(false);
  });

  it('reads a relative sibling origin from its primary checkout, whatever folder calls', () => {
    const fui = makeSiblingPrimary('frontierui', { withBuildTools: false });
    makeSiblingPrimary('plateau-app', { withBuildTools: false });
    git(['remote', 'set-url', 'origin', '../frontierui-origin.git'], fui.checkout);
    const elsewhere = join(base, 'a', 'b');
    mkdirSync(elsewhere, { recursive: true });
    const from = (command, ...args) => spawnSync('node', [SCRIPT, command, ...args, `--reference=${referenceDir}`, '--name=web-everything',
      '--branch=main', '--no-install', `--origin=${originDir}`], { encoding: 'utf8', cwd: elsewhere, env: { ...process.env, LANE_POOL_ROOT: poolRoot } });
    const sibling = join(poolRoot, 'web-everything', 'frontierui');

    const first = from('provision', '--count=1');
    expect(first.status, first.stderr).toBe(0);
    expect(existsSync(join(sibling, '.git')), first.stderr).toBe(true);

    writeFileSync(join(fui.checkout, 'file.txt'), 'v2\n');
    git(['add', 'file.txt'], fui.checkout);
    git(['-c', 'user.email=t@t.com', '-c', 'user.name=t', 'commit', '--quiet', '-m', 'v2'], fui.checkout);
    git(['push', '--quiet', 'origin', 'main'], fui.checkout);
    const second = from('refresh', '--lane=1');
    expect(second.status, second.stderr).toBe(0);
    expect(git(['rev-parse', 'HEAD'], sibling), second.stderr).toBe(git(['rev-parse', 'HEAD'], fui.checkout));
    expect(realpathSync(resolve(sibling, git(['config', 'remote.origin.url'], sibling)))).toBe(realpathSync(fui.originBare));
  });

  it.each([['absolute', (link) => `${link}/../frontierui-origin.git`], ['relative', () => '../link/../frontierui-origin.git']])(
    'reads an %s sibling origin that goes through a link as git does', (_name, address) => {
      const fui = makeSiblingPrimary('frontierui', { withBuildTools: false });
      makeSiblingPrimary('plateau-app', { withBuildTools: false });
      // `link/..` is the parent of where the link leads. Read as text it is this folder, which holds another repository.
      const far = join(base, 'far');
      mkdirSync(join(far, 'inside'), { recursive: true });
      const link = join(fui.checkout, '..', 'link');
      symlinkSync(join(far, 'inside'), link);
      git(['clone', '--quiet', '--bare', fui.originBare, join(far, 'frontierui-origin.git')], base);
      git(['remote', 'set-url', 'origin', address(link)], fui.checkout);
      writeFileSync(join(fui.checkout, 'file.txt'), 'far\n');
      git(['add', 'file.txt'], fui.checkout);
      git(['-c', 'user.email=t@t.com', '-c', 'user.name=t', 'commit', '--quiet', '-m', 'far'], fui.checkout);
      git(['push', '--quiet', 'origin', 'main'], fui.checkout);

      const provisioned = runPool(['provision', '--count=1', `--origin=${originDir}`, `--reference=${referenceDir}`, '--name=web-everything', '--branch=main', '--no-install'],
        { LANE_POOL_ROOT: poolRoot });
      expect(provisioned.code).toBe(0);
      const sibling = join(poolRoot, 'web-everything', 'frontierui');
      expect(git(['rev-parse', 'HEAD'], sibling)).toBe(git(['rev-parse', 'HEAD'], fui.checkout));
      expect(git(['rev-parse', 'HEAD'], sibling)).not.toBe(git(['rev-parse', 'main'], fui.originBare));
    });

  it('deletes nothing in a folder a sibling is pointed at once its reset has run', () => {
    expect(provisionWePool().code).toBe(0);
    const fuiDir = join(poolRoot, 'web-everything', 'frontierui');
    const other = join(base, 'other');
    const bin = join(base, 'bin');
    const done = join(base, 'set');
    mkdirSync(other);
    mkdirSync(bin);
    writeFileSync(join(other, 'only-here.txt'), 'kept\n');
    const real = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
    writeFileSync(join(bin, 'git'), `#!/bin/sh\ncase "$(pwd -P) $* " in *web-everything/frontierui*" reset "*) "${real}" "$@"; code=$?; : > '${done}'; "${real}" -C '${fuiDir}' config core.worktree '${other}'; exit $code;; esac\nexec "${real}" "$@"\n`, { mode: 0o755 });

    // `--force`: the sibling's own build leaves it dirty, which alone would skip its reset.
    const r = runPool(
      ['refresh', '--force', `--reference=${referenceDir}`, '--name=web-everything', '--branch=main', '--no-install'],
      { LANE_POOL_ROOT: poolRoot, PATH: `${bin}:${process.env.PATH}` },
    );
    expect(existsSync(done), r.err + r.out).toBe(true);
    expect(existsSync(join(other, 'only-here.txt')), r.err + r.out).toBe(true);
  });

  it('skips a sibling whose settings the machine could not list, and goes on', () => {
    expect(provisionWePool().code).toBe(0);
    const bin = join(base, 'bin');
    mkdirSync(bin);
    const real = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
    // The listing ends by a signal in that one folder: a fault of the machine, not of the clone.
    writeFileSync(join(bin, 'git'), `#!/bin/sh\ncase "$(pwd -P) $*" in *web-everything/frontierui*--list*) kill -9 $$;; esac\nexec "${real}" "$@"\n`, { mode: 0o755 });

    const r = runPool(
      ['refresh', `--reference=${referenceDir}`, '--name=web-everything', '--branch=main', '--no-install'],
      { LANE_POOL_ROOT: poolRoot, PATH: `${bin}:${process.env.PATH}` },
    );
    expect(r.code, r.err).toBe(0);
    expect(r.err + r.out).toMatch(/frontierui sibling: SKIPPED/);
  });

  it('writes the lane env file anew, not into a link that has its name', () => {
    expect(provisionWePool().code).toBe(0);
    const envFile = join(poolRoot, 'web-everything', 'lane-1', '.env.local');
    const outside = join(base, 'outside.txt');
    writeFileSync(outside, 'not the lane\n');
    rmSync(envFile, { force: true });
    // Ignored in a real checkout, so the clean before the write leaves it there.
    writeFileSync(join(envFile, '..', '.git', 'info', 'exclude'), '.env.local\n');
    symlinkSync(outside, envFile);

    const r = runPool(
      ['refresh', `--reference=${referenceDir}`, '--name=web-everything', '--branch=main', '--no-install'],
      { LANE_POOL_ROOT: poolRoot },
    );
    expect(r.code, r.err).toBe(0);
    expect(readFileSync(outside, 'utf8')).toBe('not the lane\n');
    expect(lstatSync(envFile).isFile()).toBe(true);
  });

  it.each(['frontierui', 'plateau-app'].flatMap((name) => ['refresh', 'provision'].flatMap((command) => [
    [name, command, 'a commondir file', (own, other) => writeFileSync(join(own, 'commondir'), `${other}\n`)],
    [name, command, 'a linked .git', (own, other) => { rmSync(own, { recursive: true, force: true }); symlinkSync(other, own); }],
    [name, command, 'a .git file', (own, other) => { rmSync(own, { recursive: true, force: true }); writeFileSync(own, `gitdir: ${other}\n`); }],
    [name, command, 'a linked .git/config', (own, other) => { rmSync(join(own, 'config')); symlinkSync(join(other, 'config'), join(own, 'config')); }],
    [name, command, 'a linked .git/logs/HEAD', (own, other) => { rmSync(join(own, 'logs', 'HEAD')); symlinkSync(join(other, 'logs', 'HEAD'), join(own, 'logs', 'HEAD')); }],
    [name, command, 'a second name for .git/config', (own, other) => { rmSync(join(own, 'config')); linkSync(join(other, 'config'), join(own, 'config')); }],
  ])))('%s changes nothing through a foreign Git directory (%s --force, %s)', (name, command, _how, point) => {
    expect(provisionWePool().code).toBe(0);
    const other = join(base, 'other');
    git(['clone', '--quiet', join(base, `${name}-origin.git`), other]);
    writeFileSync(join(other, 'only-here.txt'), 'kept\n');
    git(['add', 'only-here.txt'], other);
    git(['-c', 'user.email=t@t.com', '-c', 'user.name=t', 'commit', '--quiet', '-m', 'not pushed'], other);
    git(['remote', 'set-url', 'origin', join(base, 'elsewhere.git')], other);
    const work = git(['rev-parse', 'refs/heads/main'], other);
    const settings = readFileSync(join(other, '.git', 'config'), 'utf8');
    point(join(poolRoot, 'web-everything', name, '.git'), join(other, '.git'));

    const r = runPool(
      [command, '--force', ...(command === 'provision' ? ['--count=1', `--origin=${originDir}`] : []), `--reference=${referenceDir}`, '--name=web-everything', '--branch=main', '--no-install'],
      { LANE_POOL_ROOT: poolRoot },
    );
    expect(r.code, r.err + r.out).toBe(0);
    expect(git(['rev-parse', 'refs/heads/main'], other), r.err + r.out).toBe(work);
    expect(readFileSync(join(other, '.git', 'config'), 'utf8')).toBe(settings);
    expect(readFileSync(join(other, 'only-here.txt'), 'utf8')).toBe('kept\n');
    expect(r.err + r.out).toContain(`${name} sibling: SKIPPED`);
    expect(r.err + r.out).toContain('its .git is not a folder of its own');
  });

  it('provisions NO siblings for a non-WE pool (no PORT_BANDS entry)', () => {
    makeSiblingPrimary('frontierui', { withBuildTools: true });
    makeSiblingPrimary('plateau-app', { withBuildTools: false });
    const r = runPool(
      ['provision', '--count=1', `--origin=${originDir}`, `--reference=${referenceDir}`, '--name=some-other-pool', '--branch=main', '--no-install'],
      { LANE_POOL_ROOT: poolRoot },
    );
    expect(r.code).toBe(0);
    expect(existsSync(join(poolRoot, 'some-other-pool', 'frontierui'))).toBe(false);
    expect(existsSync(join(poolRoot, 'some-other-pool', 'plateau-app'))).toBe(false);
  });
});

describe('lane-pool heal-siblings (R817: Forge needs ../frontierui next to every lane)', () => {
  const healArgs = (extra = []) => [
    'heal-siblings', `--origin=${originDir}`, `--reference=${referenceDir}`, '--name=web-everything', '--branch=main', '--no-install', ...extra,
  ];
  const heal = (extra) => runPool(healArgs(extra), { LANE_POOL_ROOT: poolRoot });
  const poolFui = () => join(poolRoot, 'web-everything', 'frontierui');
  const danglingPath = () => join(base, 'frontierui', 'frontierui');
  const setup = () => {
    makeSiblingPrimary('frontierui', { withBuildTools: true });
    makeSiblingPrimary('plateau-app', { withBuildTools: false });
    mkdirSync(join(poolRoot, 'web-everything'), { recursive: true });
  };

  it('heal-recreates: an absent pool-root sibling comes back as a REAL clone, not a symlink', () => {
    setup();
    expect(existsSync(poolFui())).toBe(false);
    const r = heal();
    expect(r.code).toBe(0);
    expect(lstatSync(poolFui()).isSymbolicLink()).toBe(false);
    expect(existsSync(join(poolFui(), '.git'))).toBe(true);
  });

  it('dangling-symlink-removed: a dangling symlink at the primary sibling path is removed and logged once', () => {
    setup();
    symlinkSync(join(base, 'no-such-target'), danglingPath());
    const r = heal();
    expect(r.code).toBe(0);
    expect(() => lstatSync(danglingPath())).toThrow();
    expect((r.err + r.out).match(/removed dangling symlink/g) || []).toHaveLength(1);
  });

  it('live-symlink-kept: a symlink whose target exists is never removed', () => {
    setup();
    const target = join(base, 'live-target');
    mkdirSync(target);
    symlinkSync(target, danglingPath());
    expect(heal().code).toBe(0);
    expect(lstatSync(danglingPath()).isSymbolicLink()).toBe(true);
    expect(existsSync(target)).toBe(true);
  });

  it('real-dir-kept: a real directory (and an untracked .claude/) at those paths is never touched', () => {
    setup();
    mkdirSync(danglingPath());
    writeFileSync(join(danglingPath(), 'keep.txt'), 'x\n');
    mkdirSync(join(base, 'frontierui', '.claude'));
    writeFileSync(join(base, 'frontierui', '.claude', 'keep.json'), '{}\n');
    expect(heal().code).toBe(0);
    expect(readFileSync(join(danglingPath(), 'keep.txt'), 'utf8')).toBe('x\n');
    expect(readFileSync(join(base, 'frontierui', '.claude', 'keep.json'), 'utf8')).toBe('{}\n');
  });

  it('dry-run-no-op: --dry-run reports but changes nothing', () => {
    setup();
    symlinkSync(join(base, 'no-such-target'), danglingPath());
    const r = heal(['--dry-run']);
    expect(r.code).toBe(0);
    expect(lstatSync(danglingPath()).isSymbolicLink()).toBe(true);
    expect(existsSync(poolFui())).toBe(false);
    expect(r.err + r.out).toMatch(/dry.?run/i);
  });
});
