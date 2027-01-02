// @vitest-environment node
// @repo-scanning-test scope=full
// The locked page build of deploy.yml and update-visual-baselines.yml: what its containers get, that it says nothing
// they print, and what the copy of its output refuses. Docker is a stand-in here; nothing is started.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync,
  symlinkSync, writeFileSync,
} from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { deflateSync } from 'node:zlib';
import yaml from 'js-yaml';
import { HOME, NODE_IMAGE, labelOf, plan, volumeOf } from '../locked-build.mjs';
import { LIMITS, STEERING_NAMES, copyOutput, isWholePng, refusedName, screenshotNames } from '../copy-build-output.mjs';
import { GUARD_FLOOR } from '../../lib/protected-path-floor.mjs';
import { keepAliveScript } from '../../lib/test-keepalive.mjs';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const BUILD = join(ROOT, 'scripts/ci/locked-build.mjs');
const COPY = join(ROOT, 'scripts/ci/copy-build-output.mjs');
const workflow = name => yaml.load(readFileSync(join(ROOT, '.github/workflows', name), 'utf8'));
const DEPLOY = workflow('deploy.yml').jobs.deploy;
const VISUAL = workflow('update-visual-baselines.yml').jobs['update-baselines'];
const PLAYWRIGHT = VISUAL.steps.find(step => step.env?.PLAYWRIGHT_IMAGE).env.PLAYWRIGHT_IMAGE;
const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
// The chunk checksum, bit by bit: a second way to the value the program takes from its table. Not zlib's, which an
// older Node 22 lacks.
const crc32 = data => {
  let value = 0xffffffff;
  for (const byte of data) {
    value ^= byte;
    for (let bit = 0; bit < 8; bit += 1) value = (value >>> 1) ^ (0xedb88320 & -(value & 1));
  }
  return (value ^ 0xffffffff) >>> 0;
};
const chunk = (type, body = Buffer.alloc(0)) => {
  const inner = Buffer.concat([Buffer.from(type, 'latin1'), body]);
  const length = Buffer.alloc(4);
  const check = Buffer.alloc(4);
  length.writeUInt32BE(body.length);
  check.writeUInt32BE(crc32(inner));
  return Buffer.concat([length, inner, check]);
};
// One red pixel, eight bits RGB: the header, the packed row (filter byte and three colour bytes) and the end mark.
const header = ({ width = 1, height = 1, depth = 8, colour = 2, compression = 0, filter = 0, interlace = 0 } = {}) => {
  const body = Buffer.from([0, 0, 0, 0, 0, 0, 0, 0, depth, colour, compression, filter, interlace]);
  body.writeUInt32BE(width, 0);
  body.writeUInt32BE(height, 4);
  return chunk('IHDR', body);
};
const IHDR = header();
const PACKED = deflateSync(Buffer.from([0, 255, 0, 0]));
const IDAT = chunk('IDAT', PACKED);
// The end mark as every PNG has it, written out with its known checksum, ae426082.
const IEND = Buffer.from('0000000049454e44ae426082', 'hex');
const png = (...chunks) => Buffer.concat([SIGNATURE, ...chunks]);
const PNG = png(IHDR, IDAT, IEND);
const SHOT = 'home-chromium-linux.png';

let dir;
// The real path: on a Mac the temporary folder is reached through a link, which the copy of screenshots refuses.
beforeEach(() => { dir = realpathSync(mkdtempSync(join(tmpdir(), 'locked-build-'))); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const planOf = (mode, run = 'r1') => plan({ mode, we: '/w/web-everything', fui: '/w/frontierui', out: '/w/out', sha: 'abc123def', playwrightImage: PLAYWRIGHT, run });
const stepNames = mode => planOf(mode).map(step => step.name);
/** The values that follow each `flag` in a docker call. */
const after = (argv, flag) => argv.flatMap((arg, n) => (arg === flag ? [argv[n + 1]] : []));
const imageAt = argv => argv.length - 4;

describe('the locked build: what each container gets', () => {
  const BEFORE_BUILD = [
    'copy in web-everything package files', 'copy in frontierui package files', 'fetch packages',
    'copy in web-everything', 'copy in frontierui', 'install scripts',
  ];
  it('fetches the packages before the sources come in, builds, and for the baselines takes the screenshots', () => {
    expect(stepNames('site')).toEqual([...BEFORE_BUILD, 'page build']);
    expect(stepNames('visual')).toEqual([...BEFORE_BUILD, 'page build', 'screenshots']);
  });

  it('pipes the package files only before the fetch, and the sources after it', () => {
    for (const mode of ['site', 'visual']) {
      expect(planOf(mode).filter(step => step.source).map(step => [step.source, step.packagesOnly])).toEqual([
        ['/w/web-everything', true], ['/w/frontierui', true], ['/w/web-everything', false], ['/w/frontierui', false],
      ]);
    }
  });

  it('gives each run its own volume and label', () => {
    for (const run of ['r1', 'r2']) {
      for (const { argv } of planOf('site', run)) {
        expect(after(argv, '--label')).toEqual([labelOf(run)]);
        expect(after(argv, '-v')[0]).toBe(`${volumeOf(run)}:${HOME}`);
      }
    }
    expect(volumeOf('r1')).not.toBe(volumeOf('r2'));
    expect(labelOf('r1')).not.toBe(labelOf('r2'));
  });

  const every = check => {
    for (const mode of ['site', 'visual']) for (const { argv } of planOf(mode)) check(argv);
  };
  it.each([
    ['is removed when it ends', argv => expect(argv.slice(0, 2)).toEqual(['run', '--rm'])],
    ['drops every capability', argv => expect(after(argv, '--cap-drop')).toEqual(['ALL'])],
    ['cannot gain new privileges', argv => expect(after(argv, '--security-opt')).toEqual(['no-new-privileges'])],
    ['runs as a plain user', argv => expect(after(argv, '--user')).toEqual(['1000:1000'])],
    ['carries the label it is looked for by', argv => expect(after(argv, '--label')).toEqual([labelOf('r1')])],
    ['is an image named by digest', argv => {
      expect(argv[imageAt(argv)]).toMatch(/@sha256:[0-9a-f]{64}$/);
      expect([NODE_IMAGE, PLAYWRIGHT]).toContain(argv[imageAt(argv)]);
    }],
    ['gets nothing that widens what it may do', argv => expect(argv
      .filter(arg => /^--(privileged|cap-add|pid|ipc|userns|device|volumes-from|env-file|mount|group-add)\b/.test(arg))).toEqual([])],
  ])('every container %s', (_label, check) => every(check));

  it.each(['site', 'visual'])('%s: only the package fetch has the network', mode => {
    expect(planOf(mode).map(step => [step.name, after(step.argv, '--network')]))
      .toEqual(stepNames(mode).map(name => [name, [name === 'fetch packages' ? 'bridge' : 'none']]));
  });

  it.each(['site', 'visual'])('%s: the volume and, only at the end, the one output folder are mounted', mode => {
    const steps = planOf(mode);
    const last = steps.length - 1;
    steps.forEach(({ argv }, n) => {
      const volume = `${volumeOf('r1')}:${HOME}`;
      expect(after(argv, '-v')).toEqual(n === last ? [volume, '/w/out:/out'] : [volume]);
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

  it('fetches from the lock file with install scripts off, runs them later, and builds in another container', () => {
    const script = name => planOf('site').find(step => step.name === name).argv.at(-1);
    // Whole and exact: `set -e` first, and nothing that swallows a failure.
    expect(script('fetch packages')).toBe(`set -e\ncd ${HOME}/frontierui\nnpm ci --ignore-scripts\n`
      + `cd ${HOME}/web-everything\nnpm ci --ignore-scripts`);
    const install = 'npm ci --offline';
    for (const mode of ['site', 'visual']) {
      expect(planOf(mode).find(step => step.name === 'install scripts').argv.at(-1))
        .toBe(`set -e\ncd ${HOME}/frontierui\n${install}\ncd ${HOME}/web-everything\n${install}`);
    }
    expect(planOf('visual').find(step => step.name === 'fetch packages').argv.at(-1))
      .toContain(`npm install --no-save --ignore-scripts --prefix ${HOME}/serve serve@14.2.4`);
    expect(script('page build')).toBe(`set -e\ncd ${HOME}/frontierui\nnpm run build:tools\n`
      + `cd ${HOME}/web-everything\nnpm run build:docs\ncp -R _site/. /out/`);
  });

  const PROBE = { probe: 'file:probe.tgz' };
  const rootLifecycle = (hooks, failIn, optional) => {
    const repositories = ['frontierui', 'web-everything'];
    const env = {
      ...process.env, HOME: dir, npm_config_cache: join(dir, 'cache'), npm_config_offline: 'true',
      npm_config_audit: 'false', npm_config_fund: 'false', npm_config_ignore_scripts: 'false',
    };
    const execute = (step, expectedStatus = 0) => {
      const script = planOf('site').find(item => item.name === step).argv.at(-1);
      const done = spawnSync('sh', ['-c', script.replaceAll(HOME, `'${dir.replaceAll("'", "'\\''")}'`)], {
        cwd: dir, env, encoding: 'utf8', timeout: 30_000,
      });
      expect(done.status, done.stderr || done.stdout).toBe(expectedStatus);
    };
    for (const name of repositories) {
      const root = join(dir, name);
      mkdirSync(root);
      writeFileSync(join(root, 'package.json'), JSON.stringify({
        name, version: '1.0.0',
        scripts: Object.fromEntries(hooks.map(hook => [hook, 'node lifecycle.cjs'])),
        ...(optional && { [optional]: PROBE }),
      }));
      writeFileSync(join(root, 'package-lock.json'), JSON.stringify({
        name, version: '1.0.0', lockfileVersion: 3, requires: true,
        packages: {
          '': { name, version: '1.0.0', hasInstallScript: true, ...(optional && { [optional]: PROBE }) },
          ...(optional && { 'node_modules/probe': {
            version: '1.0.0', resolved: PROBE.probe, hasInstallScript: true, optional: optional === 'optionalDependencies',
          } }),
        },
      }));
    }
    if (optional) {
      mkdirSync(join(dir, 'package'));
      writeFileSync(join(dir, 'package', 'package.json'), JSON.stringify({ name: 'probe', version: '1.0.0', scripts: { install: 'exit 7' } }));
      for (const name of repositories) expect(spawnSync('tar', ['-C', dir, '-czf', join(dir, name, 'probe.tgz'), 'package']).status).toBe(0);
    }
    execute('fetch packages');
    for (const name of repositories) {
      expect(existsSync(join(dir, name, 'hooks.log'))).toBe(false);
      // Only now do the sources arrive; every hook needs this file to run.
      writeFileSync(join(dir, name, 'lifecycle.cjs'), `
require('node:fs').appendFileSync('hooks.log', process.env.npm_lifecycle_event + '\\n');
if (${JSON.stringify(name === failIn)} && process.env.npm_lifecycle_event === 'prepare') process.exit(7);
`);
    }
    const logged = name => existsSync(join(dir, name, 'hooks.log'))
      ? readFileSync(join(dir, name, 'hooks.log'), 'utf8').trim().split('\n') : [];
    return { execute, logged, repositories };
  };

  const ROOT_HOOKS = ['preinstall', 'install', 'postinstall', 'prepublish', 'preprepare', 'prepare', 'postprepare'];
  it('replays the root install lifecycle after sources arrive', () => {
    const { execute, logged, repositories } = rootLifecycle(ROOT_HOOKS);
    execute('install scripts');
    for (const name of repositories) {
      expect(logged(name), name).toEqual(ROOT_HOOKS);
    }
  }, 60_000);

  it.each([
    ['no root hooks', []],
    ['prepare companions without prepare', ['prepublish', 'preprepare', 'postprepare']],
  ])('replays the offline install with %s', (_label, hooks) => {
    const { execute, logged, repositories } = rootLifecycle(hooks);
    execute('install scripts');
    for (const name of repositories) expect(logged(name), name).toEqual(hooks);
  }, 60_000);

  it('an optional package whose install script fails is left out, as npm ci does it', () => {
    const { execute, repositories } = rootLifecycle([], undefined, 'optionalDependencies');
    for (const name of repositories) expect(existsSync(join(dir, name, 'node_modules', 'probe'))).toBe(true);
    execute('install scripts');
    for (const name of repositories) expect(existsSync(join(dir, name, 'node_modules', 'probe'))).toBe(false);
  }, 60_000);

  it('a needed package whose install script fails ends the offline phase', () => {
    rootLifecycle([], undefined, 'dependencies').execute('install scripts', 7);
  }, 60_000);

  it.each(['frontierui', 'web-everything'])('stops the offline phase when %s prepare fails', failIn => {
    const { execute, logged } = rootLifecycle(ROOT_HOOKS, failIn);
    execute('install scripts', 7);
    expect(logged(failIn)).toEqual(ROOT_HOOKS.slice(0, -1));
    if (failIn === 'frontierui') expect(logged('web-everything')).toEqual([]);
    else expect(logged('frontierui')).toEqual(ROOT_HOOKS);
  }, 60_000);

  it('visual: takes the screenshots anew, in the pinned Playwright image, and hands them out', () => {
    const { argv } = planOf('visual').at(-1);
    expect(argv[imageAt(argv)]).toBe(PLAYWRIGHT);
    expect(argv.at(-1)).toContain('--update-snapshots');
    expect(argv.at(-1)).toMatch(/rendered-site-visual\.spec\.ts-snapshots[^\n]* \/out\//);
    expect(after(argv, '-e')).toEqual(expect.arrayContaining(['WE_PREBUILT_SITE=1', 'WE_ELEVENTY_PORT=8080']));
  });

  it.each([undefined, 'mcr.microsoft.com/playwright:v1.58.1-jammy', 'made-up@sha256:PLACEHOLDER'])(
    'refuses a screenshot image that is not named by its digest: %s', image => {
      expect(() => plan({ mode: 'visual', we: '/a', fui: '/b', out: '/c', sha: 'x', playwrightImage: image, run: 'r' }))
        .toThrow(/digest/);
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
const { spawnSync } = require('node:child_process');
const argv = process.argv.slice(2);
if (process.env.NEVER_READS && argv.includes('-i')) process.exit(125);
let piped = '';
let files = [];
if (argv.includes('-i')) {
  const input = readFileSync(0);
  piped = input.toString('latin1');
  files = spawnSync('tar', ['-tf', '-'], { input, encoding: 'utf8' }).stdout.split('\\n').filter(Boolean);
}
const has = text => piped.includes(text);
appendFileSync(process.env.CALLS, JSON.stringify({
  argv, files, git: has('made-up-git-config'), source: has('made-up-page'), manifest: has('made-up-manifest'),
  untracked: has('made-up-local'),
}) + '\\n');
if (argv[0] === 'run') {
  console.log('::add-mask::made_up_password=hunter-made-up');
  console.error('"made up value"\\nmade up line two');
  if (argv.at(-1).includes(process.env.FAIL_AT || '\\0')) process.exit(3);
  if (process.env.HANG_AT && argv.at(-1).includes(process.env.HANG_AT)) {
    process.kill(process.ppid, process.env.HANG_SIGNAL || 'SIGTERM');
    ${keepAliveScript({ maxLifetimeMs: 20_000 })}
  }
}
if (argv[0] === 'ps') process.stdout.write(process.env.LEFT || '');
`;
  const git = (tree, ...args) => expect(spawnSync('git', args, {
    cwd: join(dir, tree), env: { PATH: process.env.PATH, HOME: dir },
  }).status).toBe(0);
  const LOCAL = ['.env', '.env.test', '.cloudflare.env', 'notes.txt'];
  const repository = tree => {
    mkdirSync(join(dir, tree), { recursive: true });
    if (existsSync(join(dir, tree, '.git'))) return;
    writeFileSync(join(dir, tree, 'page.njk'), 'made-up-page');
    if (!existsSync(join(dir, tree, 'package.json'))) writeFileSync(join(dir, tree, 'package.json'), 'made-up-manifest');
    writeFileSync(join(dir, tree, 'removed'), 'x');
    git(tree, 'init', '-q');
    git(tree, 'add', '.');
    rmSync(join(dir, tree, 'removed')); // tracked and no longer there: left out, not an error
    writeFileSync(join(dir, tree, '.git', 'made-up'), 'made-up-git-config');
    for (const name of LOCAL) writeFileSync(join(dir, tree, name), 'made-up-local');
  };
  const run = (extra = {}, args = [], trees = ['web-everything', 'frontierui'], program) => {
    writeFileSync(join(dir, 'docker'), DOCKER);
    chmodSync(join(dir, 'docker'), 0o755);
    for (const tree of trees) repository(tree);
    const done = spawnSync(process.execPath, program ?? [BUILD, 'site', 'web-everything', 'frontierui', 'out', ...args], {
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
    expect(calls.map(call => call.argv[0])).toEqual([...Array(7).fill('run'), 'ps', 'volume']);
    expect(statSync(join(dir, 'out')).mode & 0o777).toBe(0o777);
  });

  it('packs only tracked files, so local files stay out', () => {
    const { exit, said, calls } = run();
    expect(exit, said).toBe(0);
    expect(calls.filter(call => call.untracked)).toHaveLength(0);
    expect(calls.filter(call => call.manifest)).toHaveLength(4);
  });

  it('gives the package fetch the package files only', () => {
    const { calls } = run();
    expect(calls.slice(0, 2).map(call => [call.manifest, call.source])).toEqual([[true, false], [true, false]]);
  });

  it('pipes exactly the package and lock files before the one step that has the network', () => {
    for (const tree of ['web-everything', 'frontierui']) {
      mkdirSync(join(dir, tree), { recursive: true });
      writeFileSync(join(dir, tree, 'package-lock.json'), 'made-up-manifest');
    }
    const { exit, said, calls } = run();
    expect(exit, said).toBe(0);
    const networked = calls.findIndex(call => after(call.argv, '--network')[0] === 'bridge');
    expect(calls.slice(0, networked).map(call => call.files.sort()))
      .toEqual(Array(2).fill(['package-lock.json', 'package.json']));
  });

  it('starts nothing when a tracked name has a backslash', () => {
    mkdirSync(join(dir, 'frontierui'), { recursive: true });
    writeFileSync(join(dir, 'frontierui', 'made\\nup'), 'made-up-code');
    const { exit, said, calls } = run();
    expect(exit).toBe(2);
    expect(said).toContain('has a backslash in its name');
    expect(calls).toEqual([]);
  });

  it.each(['web-everything', 'frontierui'])('starts nothing when git cannot list the files of %s', broken => {
    mkdirSync(join(dir, broken), { recursive: true });
    writeFileSync(join(dir, broken, '.git'), 'gitdir: made-up-nowhere');
    const { exit, said, calls } = run({}, [], ['web-everything', 'frontierui'].filter(tree => tree !== broken));
    expect(exit).toBe(2);
    expect(said).toContain('git could not list the tracked files');
    expect(calls).toEqual([]);
  });

  it.each(['node_modules/made-up/index.js', 'parts/Node_Modules/index.js', 'parts/node_modules'])(
    'starts nothing when a tracked file lies in node_modules: %s', file => {
      mkdirSync(dirname(join(dir, 'frontierui', file)), { recursive: true });
      writeFileSync(join(dir, 'frontierui', file), 'made-up-code');
      const { exit, said, calls } = run();
      expect(exit).toBe(2);
      expect(said).toContain('one lies in node_modules');
      expect(calls).toEqual([]);
    });

  it('removes its own volume and containers only, under a name no other run has', () => {
    const first = run({ LEFT: 'abc\n' }).calls;
    rmSync(join(dir, 'calls'));
    rmSync(join(dir, 'out'), { recursive: true });
    const second = run().calls;
    const volume = calls => calls.find(call => call.argv[0] === 'volume').argv.at(-1);
    const label = calls => after(calls[0].argv, '--label')[0];
    for (const calls of [first, second]) {
      expect(after(calls.find(call => call.argv[0] === 'ps').argv, '--filter')).toEqual([`label=${label(calls)}`]);
      expect(after(calls[0].argv, '-v')[0]).toBe(`${volume(calls)}:${HOME}`);
    }
    expect(first.find(call => call.argv[0] === 'rm').argv).toEqual(['rm', '--force', 'abc']);
    expect(volume(first)).not.toBe(volume(second));
    expect(label(first)).not.toBe(label(second));
  });

  it.each(['SIGTERM', 'SIGINT', 'SIGHUP'])('on %s it ends its step at once and removes what it made', signal => {
    const from = Date.now();
    const { exit, calls } = run({ HANG_AT: 'build:docs', HANG_SIGNAL: signal });
    expect(exit).toBe(1);
    // The stand-in would end by itself only after 20 seconds.
    expect(Date.now() - from).toBeLessThan(12_000);
    expect(calls.slice(-2).map(call => call.argv[0])).toEqual(['ps', 'volume']);
  });

  it.each([['fetch packages', 3], ['page build', 7]])(
    'a stop after "%s ok", between steps, starts no further step and ends with exit 1', (name, started) => {
      for (const tree of ['web-everything', 'frontierui']) repository(tree);
      // The signal is handed to the program while it says that the step ended, when no container runs.
      writeFileSync(join(dir, 'between.mjs'), `
const { main } = await import(${JSON.stringify(pathToFileURL(BUILD).href)});
process.exitCode = await main(['site', 'web-everything', 'frontierui', 'out'], {}, line => {
  if (line === ${JSON.stringify(`locked build: ${name} ok`)}) process.emit('SIGTERM');
});
`);
      const { exit, calls } = run({}, [], undefined, [join(dir, 'between.mjs')]);
      expect(exit).toBe(1);
      expect(calls.map(call => call.argv[0])).toEqual([...Array(started).fill('run'), 'ps', 'volume']);
    });

  it('pipes nothing from a folder that took the place of a tracked file', () => {
    for (const tree of ['web-everything', 'frontierui']) repository(tree);
    const swapped = join(dir, 'web-everything', 'page.njk');
    rmSync(swapped);
    mkdirSync(swapped);
    writeFileSync(join(swapped, 'untracked'), 'made-up-local');
    const { exit, said, calls } = run();
    expect(exit, said).toBe(0);
    expect(calls.filter(call => call.untracked)).toHaveLength(0);
  });

  it.each(['npm ci --ignore-scripts', 'npm ci --offline', 'build:docs'])('a failure at %s ends it, says how to find the cause, and shows nothing else', at => {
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
    writeFileSync(join(dir, 'web-everything', 'package.json'), Buffer.alloc(4 * 1024 * 1024));
    const { exit, said, calls } = run({ NEVER_READS: '1' });
    expect(exit, said).toBe(1);
    expect(said).toContain('copy in web-everything package files failed (exit 125)');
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
    put(SHOT, PNG);
    mkdirSync(join(dir, 'to'));
    writeFileSync(join(dir, 'to', SHOT), 'old');
    writeFileSync(join(dir, 'to/other.png'), 'kept');
    copy('images');
    expect(readFileSync(join(dir, 'to', SHOT))).toEqual(PNG);
    expect(readdirSync(join(dir, 'to')).sort()).toEqual([SHOT, 'other.png']);
  });

  it('knows one screenshot name for each listed page', () => {
    const { pages } = JSON.parse(readFileSync(join(ROOT, 'tests/visual/pages.json'), 'utf8'));
    expect([...screenshotNames()]).toEqual(pages.map(page => `${page.name}-chromium-linux.png`));
  });

  const PHYS = chunk('pHYs', Buffer.alloc(9));
  it('takes the picture chunks, and picture data in more than one piece', () => {
    expect(isWholePng(PNG)).toBe(true);
    expect(isWholePng(png(IHDR, chunk('sBIT', Buffer.from([8, 8, 8])), PHYS,
      chunk('IDAT', PACKED.subarray(0, 3)), chunk('IDAT', PACKED.subarray(3)), IEND))).toBe(true);
  });

  const TEXT = chunk('tEXt', Buffer.from('made up\0private'));
  const tail = Buffer.from('made up private');
  const wrongCheck = Buffer.from(PNG);
  wrongCheck[wrongCheck.length - 20] ^= 1;
  it.each([
    ['the signature alone', SIGNATURE],
    ['a signature and other bytes', Buffer.concat([SIGNATURE, tail])],
    ['a picture cut in its last chunk', PNG.subarray(0, -1)],
    ['a picture with no end mark', png(IHDR, IDAT)],
    ['a picture with no picture data', png(IHDR, IEND)],
    ['bytes behind the end mark', Buffer.concat([PNG, tail])],
    ['a chunk behind the end mark', png(IHDR, IDAT, IEND, TEXT)],
    ['a text chunk', png(IHDR, TEXT, IDAT, IEND)],
    ['a chunk it does not know', png(IHDR, chunk('prVt', tail), IDAT, IEND)],
    ['a known chunk of another length', png(IHDR, chunk('pHYs', tail), IDAT, IEND)],
    ['a chunk that comes twice', png(IHDR, PHYS, PHYS, IDAT, IEND)],
    ['bytes in the end mark', png(IHDR, IDAT, chunk('IEND', tail))],
    ['bytes behind the packed picture', png(IHDR, chunk('IDAT', Buffer.concat([PACKED, tail])), IEND)],
    ['more picture than the size says', png(IHDR, chunk('IDAT', deflateSync(Buffer.alloc(40))), IEND)],
    ['a checksum that does not fit', wrongCheck],
  ])('refuses %s', (_label, data) => {
    put(SHOT, data);
    expect(() => copy('images')).toThrow('not a screenshot');
    expect(readdirSync(join(dir, 'to'))).toEqual([]);
  });

  it.each([
    ['a 16-bit header', png(header({ depth: 16 }), IDAT, IEND)],
    ['a wrong compression method', png(header({ compression: 1 }), IDAT, IEND)],
    ['a wrong filter method', png(header({ filter: 1 }), IDAT, IEND)],
    ['an interlaced picture', png(header({ interlace: 1 }), IDAT, IEND)],
    ['a row filter byte of 5', png(IHDR, chunk('IDAT', deflateSync(Buffer.from([5, 255, 0, 0]))), IEND)],
    ['less picture data than the size says', png(IHDR, chunk('IDAT', deflateSync(Buffer.from([0, 255]))), IEND)],
  ])('refuses, with all checksums right, %s', (_label, data) => {
    put(SHOT, data);
    expect(() => copy('images')).toThrow('not a screenshot');
    expect(readdirSync(join(dir, 'to'))).toEqual([]);
  });

  it('refuses a picture of more than 64 million pixels, though its data fills the size', () => {
    const [width, height] = [8001, 8000];
    put(SHOT, png(header({ width, height }), chunk('IDAT', deflateSync(Buffer.alloc((1 + width * 3) * height))), IEND));
    expect(() => copy('images')).toThrow('not a screenshot');
    expect(readdirSync(join(dir, 'to'))).toEqual([]);
  }, 30_000);

  it('needs no checksum function from zlib, which Node has only from 22.2 on', () => {
    writeFileSync(join(dir, 'older.mjs'), `
import zlib from 'node:zlib';
import { syncBuiltinESMExports } from 'node:module';
zlib.crc32 = undefined;
syncBuiltinESMExports();
const { isWholePng } = await import(${JSON.stringify(pathToFileURL(COPY).href)});
console.log(isWholePng(Buffer.from(process.argv[2], 'base64')));
`);
    const done = spawnSync(process.execPath, [join(dir, 'older.mjs'), PNG.toString('base64')], { encoding: 'utf8' });
    expect(done.stdout, done.stderr).toBe('true\n');
  });

  // As the baselines job lays it out: the program's own checkout beside the one the pictures go into, the whole
  // reached through a link.
  const workspace = () => {
    for (const file of ['scripts/ci/copy-build-output.mjs', 'tests/visual/pages.json']) {
      mkdirSync(join(dir, 'ws/trusted', file, '..'), { recursive: true });
      copyFileSync(join(ROOT, file), join(dir, 'ws/trusted', file));
    }
    mkdirSync(join(dir, 'ws/web-everything/tests'), { recursive: true });
    mkdirSync(join(dir, 'ws/locked-out'));
    writeFileSync(join(dir, 'ws/locked-out', SHOT), PNG);
    symlinkSync(join(dir, 'ws'), join(dir, 'linked'));
    return to => spawnSync(process.execPath, [
      join(dir, 'linked/trusted/scripts/ci/copy-build-output.mjs'), 'images', join(dir, 'linked/locked-out'),
      join(dir, 'linked', to),
    ], { encoding: 'utf8' });
  };

  it.each(['web-everything/tests/shots', 'trusted/tests/shots'])(
    'copies into %s when the checkout itself is reached through a link', to => {
      const done = workspace()(to);
      expect(done.status, done.stdout).toBe(0);
      expect(readFileSync(join(dir, 'ws', to, SHOT))).toEqual(PNG);
    });

  it('takes the page list of its own checkout, not the one of the folder it copies into', () => {
    const into = workspace();
    mkdirSync(join(dir, 'ws/web-everything/tests/visual'), { recursive: true });
    writeFileSync(join(dir, 'ws/web-everything/tests/visual/pages.json'), JSON.stringify({ pages: [{ name: 'made-up' }] }));
    const own = into('web-everything/tests/shots');
    expect(own.status, own.stdout).toBe(0);
    writeFileSync(join(dir, 'ws/locked-out/made-up-chromium-linux.png'), PNG);
    expect(into('web-everything/tests/shots').status).toBe(1);
    expect(existsSync(join(dir, 'ws/web-everything/tests/shots/made-up-chromium-linux.png'))).toBe(false);
  });

  it.each([
    ['the parent folder', 'web-everything/tests/visual', '../../elsewhere', 'web-everything/tests/visual/shots'],
    ['a folder further up', 'web-everything/tests/visual', '../../elsewhere', 'web-everything/tests/visual/deeper/shots'],
    ['into the program\'s own checkout', 'web-everything/tests/visual', '../../trusted/tests', 'web-everything/tests/visual/shots'],
    ['back to the folder it stands in', 'back', '.', 'back/shots'],
  ])('refuses a link as %s on the way to the screenshot folder', (_label, at, leadsTo, to) => {
    const into = workspace();
    mkdirSync(join(dir, 'ws/elsewhere/deeper'), { recursive: true });
    symlinkSync(leadsTo, join(dir, 'ws', at));
    const done = into(to);
    expect(done.stdout).toBe('copy refused: a link on the way to the screenshot folder\n');
    expect(done.status).toBe(1);
    expect(existsSync(join(dir, 'ws', to, SHOT))).toBe(false);
  });

  it('stops listing a folder as soon as there are too many entries', () => {
    for (let n = 0; n < 200; n += 1) put(`file-${n}`);
    // In its own process: it counts the names read and refuses a listing of a whole folder.
    writeFileSync(join(dir, 'count.mjs'), `
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
let reads = 0;
const read = fs.Dir.prototype.readSync;
fs.Dir.prototype.readSync = function (...args) { reads += 1; return read.apply(this, args); };
fs.readdirSync = () => { throw new Error('a whole listing'); };
syncBuiltinESMExports();
const { copyOutput, LIMITS } = await import(${JSON.stringify(pathToFileURL(COPY).href)});
let why;
try { copyOutput('site', process.argv[2], process.argv[3], { ...LIMITS, entries: 5 }); } catch (error) { why = error.message; }
console.log(JSON.stringify({ why, reads }));
`);
    const done = spawnSync(process.execPath, [join(dir, 'count.mjs'), out(), join(dir, 'to')], { encoding: 'utf8' });
    expect(JSON.parse(done.stdout || 'null'), done.stderr).toEqual({ why: 'too many files and folders', reads: 6 });
  });

  it.each([
    ['a folder', () => put(`a/${SHOT}`, PNG), 'a folder among the screenshots'],
    ['another kind of file', () => put('run.mjs', PNG), 'not a screenshot'],
    ['a picture of no listed page', () => put('other-chromium-linux.png', PNG), 'not a screenshot'],
    ['a hidden name', () => put(`.${SHOT}`, PNG), 'not a screenshot'],
    ['a text named like a picture', () => put(SHOT, 'made up'), 'not a screenshot'],
    ['a link', () => symlinkSync('/etc/hosts', join(out(), SHOT)), 'a link or a special file'],
  ])('refuses among the screenshots %s', (_label, make, why) => {
    make();
    expect(() => copy('images')).toThrow(why);
  });

  it('does not write through a link that stands where a screenshot goes', () => {
    put(SHOT, PNG);
    mkdirSync(join(dir, 'to'));
    writeFileSync(join(dir, 'kept'), 'kept');
    symlinkSync(join(dir, 'kept'), join(dir, 'to', SHOT));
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

  it('the baselines run their own programs from the default branch, never from the named branch', () => {
    const helpers = VISUAL.steps.find(step => step.with?.path === 'trusted');
    expect(helpers?.with).toEqual({
      ref: '${{ github.event.repository.default_branch }}', path: 'trusted', 'persist-credentials': false,
    });
    const scripts = VISUAL.steps.flatMap(step => [...(step.run ?? '').matchAll(/[\w./-]*scripts\/[\w./-]+\.mjs/g)]
      .map(match => match[0]));
    expect(scripts).toEqual([
      'trusted/scripts/ci/locked-build.mjs', 'trusted/scripts/ci/copy-build-output.mjs',
      '../trusted/scripts/operations/machine-pr-title.mjs',
    ]);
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
    expect(list[build].run).toBe('node trusted/scripts/ci/locked-build.mjs visual web-everything frontierui locked-out');
    expect(list[build + 1].run).toBe('node trusted/scripts/ci/copy-build-output.mjs images locked-out '
      + 'web-everything/tests/visual/rendered-site-visual.spec.ts-snapshots');
  });
});
