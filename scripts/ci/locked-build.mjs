#!/usr/bin/env node
// The page build of the deploy and of the visual baselines, in a locked container: it runs without keys, and only
// the package fetch has the network. Plain Node, no dependencies.
//
//   node scripts/ci/locked-build.mjs site|visual <web-everything> <frontierui> <output-folder> [--show-output]
//
// Only the files git tracks in the two repositories are packed; when git can't list them, nothing starts. They are
// piped into a Docker volume of this run; no folder of the runner is mounted but the output folder. The packages are
// fetched with install scripts off, in a container that holds the package.json and lock files only. The sources come
// in after that, and the install scripts and the build run without network. Nothing a container prints is shown: a
// page template or a package could print private code, or lines the runner reads as commands. Copy the output with
// copy-build-output.mjs.
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { chmodSync, lstatSync, mkdirSync, realpathSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// The official image of the Node version in .nvmrc, named by the digest of its tag (docker-library/repo-info and
// Docker Hub give the same one). To raise it, change tag and digest together.
export const NODE_IMAGE = 'node:22-bookworm@sha256:9e8b1147e80ab337b0f2f41bfac690fea276ca07260da6131096cee403152d63';
const IMAGE_BY_DIGEST = /^[\w./-]+(?::[\w.-]+)?@sha256:[0-9a-f]{64}$/;

/** The start of each run's volume name, and the key of its containers' label. The run's own id completes both. */
export const PREFIX = 'we-locked-build';
export const volumeOf = run => `${PREFIX}-${run}`;
export const labelOf = run => `${PREFIX}=${run}`;
/** The home folder of the image's own user. */
export const HOME = ['', 'home', 'node'].join('/');
const SNAPSHOTS = 'tests/visual/rendered-site-visual.spec.ts-snapshots';
const PACKAGE_FILES = ['package.json', 'package-lock.json'];

const FETCH = `set -e
cd ${HOME}/frontierui
npm ci --ignore-scripts
cd ${HOME}/web-everything
npm ci --ignore-scripts`;

// The static server of the visual run; fetched with the packages, as the screenshots have no network.
const FETCH_SERVE = `
npm install --no-save --ignore-scripts --prefix ${HOME}/serve serve@14.2.4`;

// Rebuild handles dependencies and the root preinstall/install/postinstall hooks. Replay the remaining
// npm ci root hooks explicitly; ignore-scripts prevents npm run from adding pre/post hooks a second time.
const INSTALL_SCRIPTS = `npm rebuild
npm run --if-present --ignore-scripts prepublish
npm run --if-present --ignore-scripts preprepare
npm run --if-present --ignore-scripts prepare
npm run --if-present --ignore-scripts postprepare`;

// What the packages do at install time, now that the sources are there and the network is not.
const SCRIPTS = `set -e
cd ${HOME}/frontierui
${INSTALL_SCRIPTS}
cd ${HOME}/web-everything
${INSTALL_SCRIPTS}`;

const BUILD = `set -e
cd ${HOME}/frontierui
npm run build:tools
cd ${HOME}/web-everything
npm run build:docs`;

const HAND_OUT = `
cp -R _site/. /out/`;

const SCREENSHOTS = `set -e
cd ${HOME}/web-everything
${HOME}/serve/node_modules/.bin/serve _site --listen 8080 --single &
node -e 'const wait = n => fetch("http://localhost:8080/").catch(() => n ? setTimeout(wait, 1000, n - 1) : process.exit(1)); wait(30)'
npx --no-install playwright test --project=chromium tests/visual --update-snapshots
cp -R ${SNAPSHOTS}/. /out/`;

/** `docker run` with what every container of this build gets. Only what is named with `-e` reaches it. */
function dockerRun({ run, network, sha, args = [], image, script }) {
  return [
    'run', '--rm', '--label', labelOf(run),
    '--network', network,
    '--user', '1000:1000',
    '--cap-drop', 'ALL',
    '--security-opt', 'no-new-privileges',
    '-e', `HOME=${HOME}`,'-e', 'CI=true', '-e', 'NPM_CONFIG_UPDATE_NOTIFIER=false', '-e', `WE_BUILD_SHA=${sha}`,
    '-v', `${volumeOf(run)}:${HOME}`,
    ...args,
    image, 'sh', '-c', script,
  ];
}

/**
 * The containers of one run, in order. `source` names the tree that is piped into the step; with `packagesOnly`, only
 * its package.json and lock files are.
 */
export function plan({ mode, we, fui, out, sha, playwrightImage, run }) {
  const step = (name, rest) => ({
    name, source: rest.source, packagesOnly: rest.packagesOnly, argv: dockerRun({ run, sha, image: NODE_IMAGE, ...rest }),
  });
  const load = (name, source, packagesOnly = false) => step(`copy in ${name}${packagesOnly ? ' package files' : ''}`, {
    source, packagesOnly, network: 'none', args: ['-i'], script: `mkdir -p ${HOME}/${name} && tar -C ${HOME}/${name} -xf -`,
  });
  const output = ['-v', `${out}:/out`];
  const visual = mode === 'visual';
  if (mode !== 'site' && !IMAGE_BY_DIGEST.test(playwrightImage ?? '')) {
    throw new Error('PLAYWRIGHT_IMAGE must name an image by its digest');
  }
  return [
    load('web-everything', we, true),
    load('frontierui', fui, true),
    step('fetch packages', { network: 'bridge', script: visual ? FETCH + FETCH_SERVE : FETCH }),
    load('web-everything', we),
    load('frontierui', fui),
    step('install scripts', { network: 'none', script: SCRIPTS }),
    ...(visual
      ? [
        step('page build', { network: 'none', script: BUILD }),
        step('screenshots', {
          network: 'none', image: playwrightImage, script: SCREENSHOTS,
          args: [...output, '--shm-size', '1g', '-e', 'WE_PREBUILT_SITE=1', '-e', 'WE_ELEVENTY_PORT=8080'],
        }),
      ]
      : [step('page build', { network: 'none', args: output, script: BUILD + HAND_OUT })]),
  ];
}

const there = path => {
  try {
    lstatSync(path);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return false;
    throw error;
  }
};

/** The files git tracks in `source` that are in its folder now. Throws when git gives no list, or one with node_modules. */
export function trackedFiles(source) {
  const listed = spawnSync('git', ['ls-files', '-z'], {
    cwd: source, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'],
  });
  const files = listed.status === 0 ? listed.stdout.split('\0').filter(Boolean) : [];
  if (!files.length) throw new Error('git gave no list of tracked files');
  // The sources come in after the packages: such a file would lie over what the lock file installed.
  if (files.some(file => file.split('/').some(part => part.toLowerCase() === 'node_modules'))) throw new Error('a tracked file lies in node_modules');
  return files.filter(file => there(join(source, file)));
}

const ended = child => new Promise(done => {
  child.on('error', () => done(127));
  // `exit`, not `close`: the pipe handed from tar to docker is never read here, so it never "closes" for tar.
  child.on('exit', code => done(code ?? 128));
});

async function runStep({ source, argv }, files, show, running) {
  const shown = show ? 'inherit' : 'ignore';
  const start = (command, args, options) => {
    const child = spawn(command, args, options);
    running.add(child);
    child.on('exit', () => running.delete(child));
    return child;
  };
  if (!source) return ended(start('docker', argv, { stdio: ['ignore', shown, shown] }));
  // The names go in on tar's input, and a folder among them brings none of its content.
  const tar = start('tar', ['-C', source, '--null', '--no-recursion', '-cf', '-', '-T', '-'], {
    stdio: ['pipe', 'pipe', shown], env: { ...process.env, COPYFILE_DISABLE: '1' },
  });
  tar.stdin.on('error', () => {}); // a tar that ended early shows in its exit code
  tar.stdin.end(files.map(file => `${file}\0`).join(''));
  const docker = start('docker', argv, { stdio: [tar.stdout, shown, shown] });
  const packing = ended(tar);
  const loaded = await ended(docker);
  // A container that never started reads nothing: tar would wait for ever on its full pipe.
  if (loaded !== 0) tar.kill();
  return loaded || await packing;
}

/** Removes what this run made, and nothing of another run. Returns 1 when something was left or could not go. */
function cleanUp(run, say) {
  let result = 0;
  // No container may live on into the steps that follow.
  const left = spawnSync('docker', ['ps', '--all', '--quiet', '--filter', `label=${labelOf(run)}`], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
  });
  const ids = left.status === 0 ? left.stdout.split(/\s+/).filter(Boolean) : [];
  if (left.status !== 0 || ids.length) {
    say('locked build: a container of the build is still there, or Docker did not answer');
    result = 1;
    if (ids.length) spawnSync('docker', ['rm', '--force', ...ids], { stdio: 'ignore' });
  }
  const removed = spawnSync('docker', ['volume', 'rm', '--force', volumeOf(run)], { stdio: 'ignore' });
  if (removed.status !== 0) {
    say('locked build: the volume of the build could not be removed');
    result = 1;
  }
  return result;
}

const HOW_TO_FIND = 'What the containers print is not shown here. The same page build (npm run build:docs) runs in the ci '
  + 'workflow, job `smoke`. To see the output of this locked build, run scripts/ci/locked-build.mjs on your own machine '
  + 'with --show-output.';

const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];

export async function main(argv = process.argv.slice(2), env = process.env, say = line => console.log(line)) {
  const show = argv.includes('--show-output');
  const [mode, we, fui, out, ...extra] = argv.filter(arg => arg !== '--show-output');
  if (!['site', 'visual'].includes(mode) || !we || !fui || !out || extra.length) {
    say('usage: locked-build.mjs site|visual <web-everything> <frontierui> <output-folder> [--show-output]');
    return 2;
  }
  if (show && env.GITHUB_ACTIONS) {
    say('locked build: --show-output is refused on a GitHub runner, whose log is public');
    return 2;
  }
  const head = spawnSync('git', ['rev-parse', 'HEAD'], {
    cwd: we,
    encoding: 'utf8', maxBuffer: 4096, stdio: ['ignore', 'pipe', 'ignore'],
  });
  const sha = /^[0-9a-f]{40}/.exec(head.stdout ?? '')?.[0].slice(0, 9) ?? 'nogit';
  const sources = [resolve(we), resolve(fui)];
  const tracked = new Map();
  try {
    for (const source of sources) tracked.set(source, trackedFiles(source));
  } catch {
    say('locked build: could not start (git could not list the tracked files of both repositories, or one lies in node_modules)');
    return 2;
  }
  const run = randomUUID();
  let steps;
  try {
    steps = plan({ mode, we: sources[0], fui: sources[1], out: resolve(out), sha, playwrightImage: env.PLAYWRIGHT_IMAGE, run });
    mkdirSync(resolve(out)); // a new folder: nothing that was there before is taken for output
    chmodSync(resolve(out), 0o777); // the container's plain user is not the runner's user
  } catch {
    say('locked build: could not start (the output folder must be new; visual needs PLAYWRIGHT_IMAGE by digest)');
    return 2;
  }
  const running = new Set();
  let stopped = false;
  // An interrupted run ends its step and still removes what it made.
  const stop = () => {
    stopped = true;
    for (const child of running) child.kill('SIGKILL');
  };
  for (const signal of SIGNALS) process.on(signal, stop);
  let result = 0;
  try {
    for (const step of steps) {
      if (stopped) break;
      say(`locked build: ${step.name} started`);
      const files = step.source
        ? tracked.get(step.source).filter(file => !step.packagesOnly || PACKAGE_FILES.includes(basename(file)))
        : [];
      const code = await runStep(step, files, show, running);
      if (code !== 0) {
        say(`locked build: ${step.name} failed (exit ${Number(code)})`);
        say(HOW_TO_FIND);
        result = 1;
        break;
      }
      say(`locked build: ${step.name} ok`);
    }
  } finally {
    result = cleanUp(run, say) || result;
    for (const signal of SIGNALS) process.off(signal, stop);
  }
  return stopped ? 1 : result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  process.exitCode = await main();
}
