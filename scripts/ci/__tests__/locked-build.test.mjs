// @vitest-environment node
// @repo-scanning-test scope=full
// The locked page build of deploy.yml and update-visual-baselines.yml: what its containers get, that it says nothing
// they print, and what the copy of its output refuses. Docker is a stand-in here; nothing is started.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { HOME, LABEL, NODE_IMAGE, VOLUME, plan } from '../locked-build.mjs';
import { LIMITS, STEERING_NAMES, copyOutput, refusedName } from '../copy-build-output.mjs';
import { GUARD_FLOOR } from '../../lib/protected-path-floor.mjs';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const BUILD = join(ROOT, 'scripts/ci/locked-build.mjs');
const COPY = join(ROOT, 'scripts/ci/copy-build-output.mjs');
const workflow = name => yaml.load(readFileSync(join(ROOT, '.github/workflows', name), 'utf8'));
const DEPLOY = workflow('deploy.yml').jobs.deploy;
const VISUAL = workflow('update-visual-baselines.yml').jobs['update-baselines'];
const PLAYWRIGHT = VISUAL.steps.find(step => step.env?.PLAYWRIGHT_IMAGE).env.PLAYWRIGHT_IMAGE;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]);

let dir;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'locked-build-')); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const planOf = mode => plan({ mode, we: '/w/web-everything', fui: '/w/frontierui', out: '/w/out', sha: 'abc123def', playwrightImage: PLAYWRIGHT });
const stepNames = mode => planOf(mode).map(step => step.name);
/** The values that follow each `flag` in a docker call. */
const after = (argv, flag) => argv.flatMap((arg, n) => (arg === flag ? [argv[n + 1]] : []));
const imageAt = argv => argv.length - 4;

describe('the locked build: what each container gets', () => {
  it('copies in, installs, builds, and for the baselines takes the screenshots', () => {
    expect(stepNames('site')).toEqual(['copy in web-everything', 'copy in frontierui', 'install', 'page build']);
    expect(stepNames('visual'))
      .toEqual(['copy in web-everything', 'copy in frontierui', 'install', 'page build', 'screenshots']);
  });

  const every = check => {
    for (const mode of ['site', 'visual']) for (const { argv } of planOf(mode)) check(argv);
  };
  it.each([
    ['is removed when it ends', argv => expect(argv.slice(0, 2)).toEqual(['run', '--rm'])],
    ['drops every capability', argv => expect(after(argv, '--cap-drop')).toEqual(['ALL'])],
    ['cannot gain new privileges', argv => expect(after(argv, '--security-opt')).toEqual(['no-new-privileges'])],
    ['runs as a plain user', argv => expect(after(argv, '--user')).toEqual(['1000:1000'])],
    ['carries the label it is looked for by', argv => expect(after(argv, '--label')).toEqual([LABEL])],
    ['is an image named by digest', argv => {
      expect(argv[imageAt(argv)]).toMatch(/@sha256:[0-9a-f]{64}$/);
      expect([NODE_IMAGE, PLAYWRIGHT]).toContain(argv[imageAt(argv)]);
    }],
    ['gets nothing that widens what it may do', argv => expect(argv
      .filter(arg => /^--(privileged|cap-add|pid|ipc|userns|device|volumes-from|env-file|mount|group-add)\b/.test(arg))).toEqual([])],
  ])('every container %s', (_label, check) => every(check));

  it.each(['site', 'visual'])('%s: only the install has the network', mode => {
    expect(planOf(mode).map(step => [step.name, after(step.argv, '--network')]))
      .toEqual(stepNames(mode).map(name => [name, [name === 'install' ? 'bridge' : 'none']]));
  });

  it.each(['site', 'visual'])('%s: the volume and, only at the end, the one output folder are mounted', mode => {
    const steps = planOf(mode);
    const last = steps.length - 1;
    steps.forEach(({ argv }, n) => {
      expect(after(argv, '-v')).toEqual(n === last ? [`${VOLUME}:${HOME}`, '/w/out:/out'] : [`${VOLUME}:${HOME}`]);
      expect(argv.filter(arg => /docker\.sock|GITHUB|RUNNER|\.git\b|--volume|--tmpfs/.test(arg))).toEqual([]);
    });
  });

  it('gives a container no variable but the listed ones, none with a secret or a token', () => {
    for (const mode of ['site', 'visual']) {
      for (const { argv } of planOf(mode)) {
        for (const value of after(argv, '-e')) {
          // `-e NAME` alone would hand on the runner's own value.
          expect(value).toMatch(/^(HOME|CI|NPM_CONFIG_UPDATE_NOTIFIER|WE_BUILD_SHA|WE_PREBUILT_SITE|WE_ELEVENTY_PORT)=/);
        }
        expect(argv.filter(arg => arg === '--env')).toEqual([]);
      }
    }
  });

  it('installs from the lock file, and builds in another container than it installs in', () => {
    const script = name => planOf('site').find(step => step.name === name).argv.at(-1);
    // Whole and exact: `set -e` first, and nothing that swallows a failure.
    expect(script('install')).toBe(`set -e\ncd ${HOME}/frontierui\nnpm ci\ncd ${HOME}/web-everything\nnpm ci`);
    expect(script('page build')).toBe(`set -e\ncd ${HOME}/frontierui\nnpm run build:tools\n`
      + `cd ${HOME}/web-everything\nnpm run build:docs\ncp -R _site/. /out/`);
  });

  it('visual: takes the screenshots anew, in the pinned Playwright image, and hands them out', () => {
    const { argv } = planOf('visual').at(-1);
    expect(argv[imageAt(argv)]).toBe(PLAYWRIGHT);
    expect(argv.at(-1)).toContain('--update-snapshots');
    expect(argv.at(-1)).toMatch(/rendered-site-visual\.spec\.ts-snapshots[^\n]* \/out\//);
    expect(after(argv, '-e')).toEqual(expect.arrayContaining(['WE_PREBUILT_SITE=1', 'WE_ELEVENTY_PORT=8080']));
  });

  it.each([undefined, 'mcr.microsoft.com/playwright:v1.58.1-jammy', 'made-up@sha256:PLACEHOLDER'])(
    'refuses a screenshot image that is not named by its digest: %s', image => {
      expect(() => plan({ mode: 'visual', we: '/a', fui: '/b', out: '/c', sha: 'x', playwrightImage: image })).toThrow(/digest/);
    });

  it('uses the official image of the Node version in .nvmrc', () => {
    const major = readFileSync(join(ROOT, '.nvmrc'), 'utf8').trim();
    expect(NODE_IMAGE).toMatch(new RegExp(`^node:${major}-bookworm@sha256:[0-9a-f]{64}$`));
  });
});

describe('the commit the built pages name', () => {
  const COMMIT = 'b'.repeat(40);
  // Run in an empty folder, with a stand-in for git that answers, or fails as it does where there is no .git.
  const named = (git, sha) => {
    writeFileSync(join(dir, 'git'), `#!/bin/sh\n${git}\n`);
    chmodSync(join(dir, 'git'), 0o755);
    const done = spawnSync(process.execPath, ['-p', 'require(process.argv[1])().sha', join(ROOT, 'src/_data/buildId.js')], {
      cwd: dir, encoding: 'utf8', timeout: 30_000, env: { PATH: `${dir}:/usr/bin:/bin`, ...(sha === undefined ? {} : { WE_BUILD_SHA: sha }) },
    });
    return done.stdout.trim();
  };

  it('is what git says, whatever the variable holds', () => {
    expect(named('echo abc1234', COMMIT)).toBe('abc1234');
  });

  it.each([[COMMIT, COMMIT], [undefined, 'nogit'], ['', 'nogit'], ['<made up>', 'nogit'], [`${COMMIT} x`, 'nogit']])(
    'without git: %s gives %s', (sha, said) => {
      expect(named('exit 128', sha)).toBe(said);
    });
});

describe('the locked build, run with a stand-in for docker', () => {
  // It writes down each call, takes what is piped in, and prints made-up private text on both streams.
  const DOCKER = `#!/usr/bin/env node
const { appendFileSync, readFileSync } = require('node:fs');
const argv = process.argv.slice(2);
if (process.env.NEVER_READS && argv.includes('-i')) process.exit(125);
let piped = '';
if (argv.includes('-i')) piped = readFileSync(0).toString('latin1');
appendFileSync(process.env.CALLS, JSON.stringify({ argv, git: piped.includes('made-up-git-config'), source: piped.includes('made-up-page') }) + '\\n');
if (argv[0] === 'run') {
  console.log('::add-mask::made_up_password=hunter-made-up');
  console.error('"made up value"\\nmade up line two');
  if (argv.at(-1).includes(process.env.FAIL_AT || '\\0')) process.exit(3);
}
if (argv[0] === 'ps') process.stdout.write(process.env.LEFT || '');
`;
  const run = (extra = {}, args = []) => {
    writeFileSync(join(dir, 'docker'), DOCKER);
    chmodSync(join(dir, 'docker'), 0o755);
    for (const tree of ['web-everything', 'frontierui']) {
      mkdirSync(join(dir, tree, '.git'), { recursive: true });
      writeFileSync(join(dir, tree, '.git', 'config'), 'made-up-git-config');
      writeFileSync(join(dir, tree, 'page.njk'), 'made-up-page');
    }
    const done = spawnSync(process.execPath, [BUILD, 'site', 'web-everything', 'frontierui', 'out', ...args], {
      cwd: dir, encoding: 'utf8', timeout: 30_000,
      env: { PATH: `${dir}:${process.env.PATH}`, HOME: dir, CALLS: join(dir, 'calls'), ...extra },
    });
    const calls = existsSync(join(dir, 'calls'))
      ? readFileSync(join(dir, 'calls'), 'utf8').trim().split('\n').map(line => JSON.parse(line)) : [];
    return { exit: done.status, said: `${done.stdout}${done.stderr}`, calls };
  };
  const PRIVATE = /made[ _-]?up[ _-]?(value|password|line|tok|secret)|hunter|add-mask/i;

  it('shows its own lines only, pipes the sources in without .git, and removes the volume', () => {
    const { exit, said, calls } = run();
    expect(exit, said).toBe(0);
    expect(said).not.toMatch(PRIVATE);
    expect(said).toContain('locked build: page build ok');
    expect(calls.filter(call => call.source)).toHaveLength(2);
    expect(calls.filter(call => call.git)).toHaveLength(0);
    expect(calls.map(call => call.argv[0])).toEqual(['run', 'run', 'run', 'run', 'ps', 'volume']);
    expect(statSync(join(dir, 'out')).mode & 0o777).toBe(0o777);
  });

  it.each(['npm ci', 'build:docs'])('a failure at %s ends it, says how to find the cause, and shows nothing else', at => {
    const { exit, said, calls } = run({ FAIL_AT: at });
    expect(exit).toBe(1);
    expect(said).toContain('failed (exit 3)');
    expect(said).toContain('job `smoke`');
    expect(said).not.toMatch(PRIVATE);
    expect(calls.at(-1).argv.slice(0, 2)).toEqual(['volume', 'rm']);
  });

  it('ends when a container never starts and so never reads the sources', () => {
    // More than a pipe holds, so tar waits for a reader that isn't there.
    mkdirSync(join(dir, 'web-everything'));
    writeFileSync(join(dir, 'web-everything', 'large'), Buffer.alloc(4 * 1024 * 1024));
    const { exit, said, calls } = run({ NEVER_READS: '1' });
    expect(exit, said).toBe(1);
    expect(said).toContain('copy in web-everything failed (exit 125)');
    expect(calls.at(-1).argv.slice(0, 2)).toEqual(['volume', 'rm']);
  });

  it('fails when a container of the build is still there', () => {
    const { exit, said } = run({ LEFT: 'abc\n' });
    expect(exit).toBe(1);
    expect(said).toContain('still there');
  });

  it('takes no output folder that is there already', () => {
    mkdirSync(join(dir, 'out'));
    const { exit, calls } = run();
    expect(exit).toBe(2);
    expect(calls).toEqual([]);
  });

  it('refuses --show-output on a GitHub runner', () => {
    const { exit, said, calls } = run({ GITHUB_ACTIONS: 'true' }, ['--show-output']);
    expect(exit).toBe(2);
    expect(said).not.toMatch(PRIVATE);
    expect(calls).toEqual([]);
  });
});

describe('the copy of the build output', () => {
  const out = () => join(dir, 'out');
  const put = (path, content = 'x') => {
    mkdirSync(join(out(), path, '..'), { recursive: true });
    writeFileSync(join(out(), path), content);
  };
  beforeEach(() => mkdirSync(out()));
  const copy = (mode = 'site', limits) => copyOutput(mode, out(), join(dir, 'to'), limits);
  const cli = (mode = 'site') => spawnSync(process.execPath, [COPY, mode, out(), join(dir, 'to')], { encoding: 'utf8' });

  it('copies folders and regular files', () => {
    put('index.html', 'home');
    put('a/b/page.html', 'deep');
    expect(copy()).toEqual({ entries: 4, bytes: 8 });
    expect(readFileSync(join(dir, 'to/a/b/page.html'), 'utf8')).toBe('deep');
  });

  it.each([
    ['a link to a file', () => symlinkSync('/etc/hosts', join(out(), 'a'))],
    ['a link to a folder', () => symlinkSync(tmpdir(), join(out(), 'a'))],
    ['a link that leads nowhere', () => symlinkSync('../made-up-nowhere', join(out(), 'a'))],
    ['a named pipe', () => expect(spawnSync('mkfifo', [join(out(), 'a')]).status).toBe(0)],
  ])('refuses %s', (_label, make) => {
    make();
    expect(copy).toThrow('a link or a special file');
  });

  it('refuses an output folder that is itself a link, and a target that is there already', () => {
    symlinkSync(out(), join(dir, 'link'));
    expect(() => copyOutput('site', join(dir, 'link'), join(dir, 'to'))).toThrow('not a folder');
    mkdirSync(join(dir, 'to'));
    expect(copy).toThrow('there already');
  });

  const ODD = name => [...name].map((letter, n) => (n % 2 ? letter.toUpperCase() : letter)).join('');
  const STEERING = [...STEERING_NAMES, 'wrangler.toml', 'wrangler.json', 'wrangler.jsonc'];
  it('knows every name the ruling lists', () => {
    expect(STEERING_NAMES).toEqual(['_headers', '_redirects', '_worker.js', '_routes.json', '.assetsignore', '.wrangler']);
  });
  it.each(STEERING.flatMap(name => [name, name.toUpperCase(), ODD(name)]))('refuses %s, also deep down and as a folder', name => {
    put(`a/b/${name}`);
    expect(copy).toThrow('steers Cloudflare');
    rmSync(join(dir, 'to'), { recursive: true });
    rmSync(out(), { recursive: true });
    put(`${name}/inside`);
    expect(copy).toThrow('steers Cloudflare');
  });

  it.each(['..', '.', '', '../x', 'a/b', 'a\\b', 'a\nb'])('refuses the name %j, which could lead out of the folder', name => {
    expect(refusedName(name)).toBe('a name that is not a plain file name');
  });

  it.each([
    ['too many files and folders', { entries: 2 }],
    ['a file that is too large', { fileBytes: 3 }],
    ['too many bytes in all', { totalBytes: 9 }],
    ['folders too deep', { depth: 1 }],
  ])('refuses %s', (why, limit) => {
    put('a/b/one', 'four');
    put('two', 'four');
    put('three', 'four');
    expect(() => copy('site', { ...LIMITS, ...limit })).toThrow(why);
  });

  it('tells no name and no content of a refused output', () => {
    put('made_up_password=hunter-made-up/wrangler.made up value\nmade up line two', 'made-up-tok');
    const done = cli();
    expect(done.status).toBe(1);
    expect(done.stdout).toMatch(/^copy refused: [a-zA-Z ]+\n$/);
    expect(done.stderr).toBe('');
  });

  it('tells only the code of a system error', () => {
    const done = spawnSync(process.execPath, [COPY, 'site', join(dir, 'made_up_password=hunter'), join(dir, 'to')], { encoding: 'utf8' });
    expect(done.status).toBe(1);
    expect(done.stdout).toBe('copy failed: ENOENT\n');
  });

  it('takes screenshots over the ones that are there, and keeps the others', () => {
    put('page-chromium-linux.png', PNG);
    mkdirSync(join(dir, 'to'));
    writeFileSync(join(dir, 'to/page-chromium-linux.png'), 'old');
    writeFileSync(join(dir, 'to/other.png'), 'kept');
    copy('images');
    expect(readFileSync(join(dir, 'to/page-chromium-linux.png'))).toEqual(PNG);
    expect(readdirSync(join(dir, 'to')).sort()).toEqual(['other.png', 'page-chromium-linux.png']);
  });

  it.each([
    ['a folder', () => put('a/page.png', PNG), 'a folder among the screenshots'],
    ['another kind of file', () => put('run.mjs', PNG), 'not a screenshot'],
    ['a hidden name', () => put('.page.png', PNG), 'not a screenshot'],
    ['a text named like a picture', () => put('page.png', 'made up'), 'not a screenshot'],
    ['a link', () => symlinkSync('/etc/hosts', join(out(), 'page.png')), 'a link or a special file'],
  ])('refuses among the screenshots %s', (_label, make, why) => {
    make();
    expect(() => copy('images')).toThrow(why);
  });

  it('does not write through a link that stands where a screenshot goes', () => {
    put('page.png', PNG);
    mkdirSync(join(dir, 'to'));
    writeFileSync(join(dir, 'kept'), 'kept');
    symlinkSync(join(dir, 'kept'), join(dir, 'to/page.png'));
    expect(() => copy('images')).toThrow('where a screenshot goes');
    expect(readFileSync(join(dir, 'kept'), 'utf8')).toBe('kept');
  });
});

describe('the workflows use it so', () => {
  const steps = DEPLOY.steps;
  const at = name => steps.findIndex(step => step.name === name);
  const text = step => JSON.stringify(step);
  const secretSteps = list => list.filter(step => /secrets\.|github\.token/.test(text(step))).map(step => step.name);

  it('every scripts/ci program these two jobs run is on the floor of guarded files', () => {
    const run = [...steps, ...VISUAL.steps].flatMap(step => [...(step.run ?? '').matchAll(/\bscripts\/ci\/[\w.-]+\.mjs/g)].map(match => match[0]));
    expect([...new Set(run)].sort()).toEqual(['scripts/ci/copy-build-output.mjs', 'scripts/ci/locked-build.mjs']);
    for (const path of run) expect(GUARD_FLOOR).toContain(path);
  });

  it('no checkout of the deploy or of the baselines keeps its token', () => {
    for (const list of [steps, VISUAL.steps]) {
      const checkouts = list.filter(step => String(step.uses).startsWith('actions/checkout@'));
      expect(checkouts.length).toBeGreaterThanOrEqual(2);
      for (const step of checkouts) expect(step.with['persist-credentials'], step.name).toBe(false);
    }
  });

  it('the key is at the last working step only, and no step around the build holds a secret', () => {
    expect(secretSteps(steps)).toEqual(['Refuse an unverified SHA', 'Checkout FUI (sibling)', 'Deploy Worker + assets']);
    expect(at('Deploy Worker + assets')).toBe(steps.length - 2);
    expect(at('Build WE site')).toBeLessThan(at('Deploy Worker + assets'));
    expect(secretSteps(VISUAL.steps)).toEqual(['Checkout WE', 'Checkout FUI (sibling)', 'Open baseline-refresh PR']);
    expect(text(DEPLOY.env)).not.toMatch(/secrets|token/i);
    expect(VISUAL.env).toBeUndefined();
  });

  it('nothing builds on the runner itself, and the one install there runs no install script', () => {
    const onRunner = list => list.filter(step => /npm ci|npm install|npm run|npx |eleventy|playwright test/.test(step.run ?? ''))
      .map(step => [step.name, step['working-directory'], step.run]);
    expect(onRunner(steps)).toEqual([['Install Wrangler', 'publish', 'npm ci --ignore-scripts']]);
    expect(onRunner(VISUAL.steps)).toEqual([]);
  });

  it('keeps no cache and no artifact, and shares no npm cache', () => {
    for (const list of [steps, VISUAL.steps]) {
      expect(list.filter(step => /actions\/(cache|upload-artifact|upload-pages)/.test(step.uses ?? ''))).toEqual([]);
      expect(list.filter(step => step.with?.cache !== undefined)).toEqual([]);
    }
  });

  it('runs the build driver and the copy from a checkout the build never saw, and deploys from it', () => {
    const clean = steps[at('Checkout WE (clean)')];
    expect(clean.with).toMatchObject({ path: 'clean', ref: '${{ env.DEPLOY_SHA }}' });
    expect(steps[at('Build WE site')].run).toBe('node clean/scripts/ci/locked-build.mjs site web-everything frontierui locked-out');
    expect(steps[at('Copy the built site')].run).toBe('node clean/scripts/ci/copy-build-output.mjs site locked-out clean/_site');
    expect(at('Copy the built site')).toBe(at('Build WE site') + 1);
    expect(steps[at('Guard asset sizes')]['working-directory']).toBe('clean');
    expect(steps[at('Guard asset sizes')].run).toMatch(/ --no-names$/); // the names come from the build, the log is public
    expect(steps[at('Prepare the deploy folder')].run).not.toContain('web-everything');
    expect(steps[at('Deploy Worker + assets')].with).toMatchObject({ workingDirectory: 'publish', wranglerVersion: '4.106.0' });
    expect(steps[at('Install Wrangler')].run).toBe('npm ci --ignore-scripts');
    // The action takes this install over only when the lock file has the version it asks for.
    expect(JSON.parse(readFileSync(join(ROOT, 'package-lock.json'), 'utf8')).packages['node_modules/wrangler'].version).toBe('4.106.0');
    expect(DEPLOY['runs-on']).toBe('ubuntu-latest');
    expect(VISUAL['runs-on']).toBe('ubuntu-latest');
    expect(VISUAL.container).toBeUndefined();
  });

  it('no workflow builds pages on the runner in a job with a write right or a secret beyond the sibling read token', () => {
    const found = readdirSync(join(ROOT, '.github/workflows')).filter(file => /\.ya?ml$/.test(file)).flatMap(file => {
      const doc = workflow(file);
      return Object.entries(doc.jobs).filter(([, job]) => {
        const rights = job.permissions ?? doc.permissions;
        const writes = rights === undefined || rights === 'write-all' || Object.values(rights).includes('write');
        const secrets = [...JSON.stringify([doc.env, job]).matchAll(/secrets(?:\.|\[')(\w+)/g)].map(match => match[1]);
        const builds = (job.steps ?? []).some(step => /build:docs|eleventy|\bp?npm (run )?(build|dev)\b|check:visual|playwright test/.test(step.run ?? ''));
        return builds && (writes || secrets.some(name => name !== 'FUI_READ_TOKEN'));
      }).map(([id]) => `${file} ${id}`);
    });
    expect(found).toEqual([]);
  });

  it('copies the screenshots right after the build, and nothing else from it', () => {
    const list = VISUAL.steps;
    const build = list.findIndex(step => step.env?.PLAYWRIGHT_IMAGE);
    expect(list[build].run).toBe('node web-everything/scripts/ci/locked-build.mjs visual web-everything frontierui locked-out');
    expect(list[build + 1].run).toBe('node web-everything/scripts/ci/copy-build-output.mjs images locked-out '
      + 'web-everything/tests/visual/rendered-site-visual.spec.ts-snapshots');
  });
});
