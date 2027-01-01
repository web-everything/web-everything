/**
 * What the probation runners push from a lane: the lane is checked first, and signing in is as `launcherPush` hands
 * it out. Real git on made-up lanes; a `git` in front of the real one takes the push, so nothing leaves the host.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { realIo as buildIo } from '../probation-build-run.mjs';
import { realIo as healIo } from '../probation-heal-run.mjs';
import { CONSTELLATION_REPOS } from '../../lib/constellation-repos.mjs';

let root;
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'runner-push-')); });
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); rmSync(root, { recursive: true, force: true }); });

const marked = () => join(root, 'ran');
/** A program that leaves a mark when anything starts it. */
const program = () => {
  const path = join(root, 'program.sh');
  writeFileSync(path, `#!/bin/sh\n: > '${marked()}'\n`, { mode: 0o755 });
  return path;
};
const readEnv = (file) => Object.fromEntries(readFileSync(file, 'utf8').split('\0').filter(Boolean)
  .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]));
const settings = (env) => new Map(Array.from({ length: Number(env.GIT_CONFIG_COUNT ?? 0) },
  (_, i) => [env[`GIT_CONFIG_KEY_${i}`], env[`GIT_CONFIG_VALUE_${i}`]]));
/** Signing in as `launcherPush` hands it out: the hooks and the monitor off, and no reset of the account's helper. */
const expectPushEnv = (env) => {
  expect(settings(env).get('core.hooksPath')).toBe('/dev/null');
  expect(settings(env).get('core.fsmonitor')).toBe('false');
  expect(settings(env).has('credential.helper')).toBe(false);
};

/** A made-up lane of the web-everything pool, and the environment whose `git` records a push instead of making it. */
function lane() {
  const dir = join(root, '.lanes', CONSTELLATION_REPOS.we.dirs[0], 'lane-1');
  mkdirSync(join(dir, 'scripts', 'operations'), { recursive: true });
  mkdirSync(join(dir, 'backlog'), { recursive: true });
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { stdio: 'pipe', encoding: 'utf8' });
  execFileSync('git', ['init', '-q', dir]);
  git('config', 'user.name', 'Lane Writer');
  git('config', 'user.email', 'writer@example.invalid');
  git('remote', 'add', 'origin', `https://github.com/${CONSTELLATION_REPOS.we.slug}.git`);
  // Stands in for the lane's operations: each call writes down what it was given.
  writeFileSync(join(dir, 'scripts', 'operations', 'run.mjs'), `import { writeFileSync } from 'node:fs';
writeFileSync(${JSON.stringify(root)} + '/child-' + process.argv[2], Object.entries(process.env).map(([k, v]) => k + '=' + v).join('\\0'));
console.log('{}');
`);
  writeFileSync(join(dir, 'backlog', '1-made-up.md'), '---\nstatus: open\nscope: [a.txt]\n---\n\n# Made up\n');
  writeFileSync(join(dir, 'a.txt'), 'one\n');
  git('add', '-A');
  git('-c', 'commit.gpgsign=false', 'commit', '-qm', 'one');
  const bin = join(root, 'bin');
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, 'git'), `#!/bin/sh\ncase " $* " in *' push '*) printf '%s\\n' "$*" > '${root}/pushed'; env -0 > '${root}/push-env'; exit 0;; esac\nPATH='${process.env.PATH}' exec git "$@"\n`, { mode: 0o755 });
  vi.stubEnv('PATH', `${bin}:${process.env.PATH}`);
  return { dir, git };
}
const env = () => ({ ...process.env });
const pushed = () => existsSync(join(root, 'pushed'));

/** Settings of a lane that a push must not run under. */
const PLANTED = [
  ['a sign-in program', (git) => git('config', 'credential.helper', program())],
  ['a separate push address', (git) => git('config', 'remote.origin.pushurl', join(root, 'elsewhere.git'))],
];

describe('the heal runner\'s push', () => {
  it('pushes from a plain lane, keeping the lease on the examined head, and may sign in', () => {
    const { dir } = lane();
    expect(healIo({ session: 's', env: env() }).push(dir, 'lane/x', 'abc')).toBe(true);
    expect(readFileSync(join(root, 'pushed'), 'utf8')).toContain('--force-with-lease=refs/heads/lane/x:abc');
    expectPushEnv(readEnv(join(root, 'push-env')));
  });

  it.each(PLANTED)('does not push from a lane that names %s', (_name, plant) => {
    const { dir, git } = lane();
    plant(git);
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(healIo({ session: 's', env: env() }).push(dir, 'lane/x', 'abc')).toBe(false);
    expect(pushed()).toBe(false);
    expect(said.mock.calls.join('\n')).toMatch(/push-refused/);
  });
});

describe('the build runner\'s open-pr child', () => {
  const openPr = (dir) => buildIo({ session: 's', env: env() }).openPr({ lanePath: dir, num: '1', slug: 'made-up', attemptTag: '', taskType: 'bugfix' });

  it('starts from a plain lane and may sign in', () => {
    const { dir } = lane();
    openPr(dir);
    expectPushEnv(readEnv(join(root, 'child-open-pr')));
  });

  it.each(PLANTED)('does not start in a lane that names %s', (_name, plant) => {
    const { dir, git } = lane();
    plant(git);
    expect(openPr(dir)).toMatchObject({ ok: false, blockedOnInfra: false, reason: expect.stringMatching(/^push-refused:/) });
    expect(existsSync(join(root, 'child-open-pr'))).toBe(false);
  });
});

describe('the build runner landing what is already done', () => {
  const land = (dir) => buildIo({ session: 's', env: env() }).landAlreadyDone({ num: '1', route: 'out-of-scope', reason: 'made up' }, dir);

  it('pushes and opens the request with signing in, and nothing else signs in', () => {
    const { dir } = lane();
    expect(land(dir)).toMatchObject({ status: 'landed' });
    expect(pushed()).toBe(true);
    expectPushEnv(readEnv(join(root, 'push-env')));
    expectPushEnv(readEnv(join(root, 'child-open-pr')));
    expect(settings(readEnv(join(root, 'child-verify'))).get('credential.helper')).toBe('');
  });

  it.each(PLANTED)('does not push from a lane that names %s', (_name, plant) => {
    const { dir, git } = lane();
    plant(git);
    expect(land(dir)).toMatchObject({ status: 'failed', error: expect.stringMatching(/^push-refused:/) });
    expect(pushed()).toBe(false);
    expect(existsSync(join(root, 'child-open-pr'))).toBe(false);
  });
});

describe.each([['build', buildIo], ['heal', healIo]])('the %s runner reading a lane\'s diff', (_name, realIo) => {
  it.each(['diffText', 'diffNumstat'])('starts no outside diff program that the lane names (%s)', (read) => {
    const { dir, git } = lane();
    writeFileSync(join(dir, 'a.txt'), 'two\n');
    git('config', 'diff.external', program());
    git('config', 'diff.made.textconv', program());
    writeFileSync(join(dir, '.gitattributes'), '*.txt diff=made\n');
    realIo({ session: 's', env: env() })[read](dir, 'HEAD');
    expect(existsSync(marked())).toBe(false);
  });
});
