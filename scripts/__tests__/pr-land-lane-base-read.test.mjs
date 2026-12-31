/**
 * How pr-land reads the base of a lane: the lane is checked first, and the fetch runs under the settings of a push.
 * The CLI with real git on a made-up lane; the forge and the unrelated admissions are stood in for.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';
import { CONSTELLATION_REPOS } from '../lib/constellation-repos.mjs';

let root;
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'pr-land-base-read-')); });
afterEach(() => { rmSync(root, { recursive: true, force: true }); });

const BASE_REFSPEC = '+refs/heads/main:refs/remotes/origin/main';

/** A made-up lane of the web-everything pool, on a branch of its own. */
function lane(address) {
  const dir = join(root, '.lanes', CONSTELLATION_REPOS.we.dirs[0], 'lane-1');
  mkdirSync(dir, { recursive: true });
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { stdio: 'pipe', encoding: 'utf8' });
  execFileSync('git', ['init', '-q', '-b', 'main', dir]);
  const commit = (message) => git('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false',
    'commit', '-qm', message);
  writeFileSync(join(dir, 'a.txt'), 'one\n');
  git('add', 'a.txt');
  commit('one');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  git('checkout', '-qb', 'lane/x');
  writeFileSync(join(dir, 'a.txt'), 'two\n');
  git('add', 'a.txt');
  commit('two');
  git('remote', 'add', 'origin', address);
  return { dir, git };
}

function check(dir, path = process.env.PATH, { args = ['--check'], provider = 'listOpenByHead: () => [], viewPr: () => ({ labels: [], comments: [], body: "" })', env = {} } = {}) {
  // No request is open: a `gh` that says so, so nothing asks GitHub.
  const forge = join(root, 'forge');
  mkdirSync(forge, { recursive: true });
  writeFileSync(join(forge, 'gh'), '#!/bin/sh\necho \'[]\'\n', { mode: 0o755 });
  const scripts = pathToFileURL(resolve('scripts') + '/').href;
  const stubs = {
    './operations/canonical-audit-gate.mjs': 'export const checkCanonicalAuditForOpen = () => ({ ok: true });',
    './lib/lane-verify.mjs': 'export const readVerifyMarker = () => null; export const verifyGateDecision = () => ({ ok: true });',
    './conveyor/fix-procedure.mjs': 'export const pushRefusal = () => null; export const repoKeyForCheckout = () => "we";',
    './lib/pr-size-admission.mjs': 'export const createSizeAdmissionRunner = () => async request => ({ body: request.body, status: "small" });',
    './lib/forge-land-provider.mjs': `export const createGhLandProvider = () => ({ ${provider} });`,
  };
  const loader = join(root, 'loader.mjs');
  const preload = join(root, 'preload.mjs');
  writeFileSync(loader, `const stubs = ${JSON.stringify(stubs)};
    export async function resolve(specifier, context, next) {
      if (context.parentURL === ${JSON.stringify(`${scripts}pr-land.mjs`)} && stubs[specifier]) {
        const original = new URL(specifier, context.parentURL).href;
        return { url: 'data:text/javascript,' + encodeURIComponent('export * from ' + JSON.stringify(original) + ';' + stubs[specifier]), shortCircuit: true };
      }
      return next(specifier, context);
    }`);
  writeFileSync(preload, `import { register } from 'node:module';
    register(${JSON.stringify(pathToFileURL(loader).href)});`);
  return spawnSync(process.execPath, ['--import', preload, resolve('scripts/pr-land.mjs'), `--repo=${dir}`,
    '--ref=lane/x', ...args, '--json', '--body=Update a leaf card.'], {
    cwd: dir, encoding: 'utf8', timeout: 60_000, maxBuffer: 2 * 1024 * 1024,
    env: { ...process.env, TMPDIR: root, WE_COORDINATION_ROOT: root, WE_POLICY_CASCADE_LOG: '0', WE_REVIEW_LEDGER_MODE: 'off', ...env, PATH: `${forge}:${path}` },
  });
}

describe('pr-land reading the base of a lane', () => {
  it('starts no receiving program that the lane names', () => {
    const origin = join(root, 'origin.git');
    execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin]);
    const { dir, git } = lane(origin);
    git('push', '-q', 'origin', 'main');
    const mark = join(root, 'program-ran');
    const program = join(root, 'program.sh');
    writeFileSync(program, `#!/bin/sh\n: > '${mark}'\nexec git-upload-pack "$@"\n`, { mode: 0o755 });
    git('config', 'remote.origin.uploadpack', program);
    const child = check(dir);
    expect(child.stdout, child.stderr).toContain('{');
    expect(existsSync(mark)).toBe(false);
    // The same lane, fetched without the check, does start it.
    git('fetch', '-q', 'origin');
    expect(existsSync(mark)).toBe(true);
  }, 90_000);

  it('fetches a plain lane\'s base with the hooks and the monitor off', () => {
    const { dir } = lane(`https://github.com/${CONSTELLATION_REPOS.we.slug}.git`);
    const bin = join(root, 'bin');
    const log = join(root, 'fetch-env');
    mkdirSync(bin, { recursive: true });
    // Takes the fetch of the base, so nothing leaves the host.
    writeFileSync(join(bin, 'git'), `#!/bin/sh\ncase " $* " in *' ${BASE_REFSPEC} '*) env -0 > '${log}'; exit 0;; *' fetch '*) exit 0;; esac\nPATH='${process.env.PATH}' exec git "$@"\n`, { mode: 0o755 });
    const child = check(dir, `${bin}:${process.env.PATH}`);
    expect(existsSync(log), child.stderr + child.stdout).toBe(true);
    const env = Object.fromEntries(readFileSync(log, 'utf8').split('\0').filter(Boolean)
      .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]));
    const settings = new Map(Array.from({ length: Number(env.GIT_CONFIG_COUNT ?? 0) },
      (_, i) => [env[`GIT_CONFIG_KEY_${i}`], env[`GIT_CONFIG_VALUE_${i}`]]));
    expect(settings.get('core.hooksPath')).toBe('/dev/null');
    expect(settings.get('core.fsmonitor')).toBe('false');
    expect(settings.has('credential.helper')).toBe(false);
  }, 90_000);
});

describe('pr-land pushing main from a lane in the git fallback', () => {
  /** The create names no request, so the fallback merges and pushes main. `git` takes everything that would leave the host. */
  function fallback({ afterMerge = null } = {}) {
    const { dir, git } = lane(`https://github.com/${CONSTELLATION_REPOS.we.slug}.git`);
    git('config', 'user.name', 't');
    git('config', 'user.email', 't@example.invalid');
    git('config', 'commit.gpgsign', 'false');
    git('update-ref', 'refs/remotes/origin/lane/x', 'HEAD');
    const real = execFileSync('/bin/sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
    const bin = join(root, 'bin');
    const log = join(root, 'push-env');
    mkdirSync(bin, { recursive: true });
    const changed = afterMerge ? `*' merge --no-ff '*) '${real}' "$@"; s=$?; '${real}' -C '${dir}' config ${afterMerge}; exit $s;; ` : '';
    writeFileSync(join(bin, 'git'), `#!/bin/sh\ncase " $* " in *' push origin main:main '*) env -0 > '${log}'; exit 0;; *' push '*|*' fetch '*|*' ls-remote '*) exit 0;; ${changed}esac\nexec '${real}' "$@"\n`, { mode: 0o755 });
    const child = check(dir, `${bin}:${process.env.PATH}`, {
      args: ['--fallback-git', '--no-heal', '--no-regen', '--no-sync-primary'],
      provider: 'listOpenByHead: () => [], create: () => "no address", viewPr: () => ({ labels: [], comments: [], body: "" })',
      env: { WE_MERGE_BREAK_GLASS: '1' },
    });
    return { child, log };
  }

  it('pushes under the launcher\'s own settings', () => {
    const { child, log } = fallback();
    expect(existsSync(log), child.stderr + child.stdout).toBe(true);
    const env = Object.fromEntries(readFileSync(log, 'utf8').split('\0').filter(Boolean)
      .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]));
    const settings = new Map(Array.from({ length: Number(env.GIT_CONFIG_COUNT ?? 0) },
      (_, i) => [env[`GIT_CONFIG_KEY_${i}`], env[`GIT_CONFIG_VALUE_${i}`]]));
    expect(settings.get('core.hooksPath')).toBe('/dev/null');
    expect(env.MAIN_PUSH_OK).toBe('1');
  }, 90_000);

  it('does not push from a lane whose settings the check refuses', () => {
    const { child, log } = fallback({ afterMerge: 'diff.external made' });
    expect(child.stdout, child.stderr).toMatch(/fallback-failed/);
    expect(child.stdout).toMatch(/git settings/);
    expect(existsSync(log)).toBe(false);
  }, 90_000);
});
