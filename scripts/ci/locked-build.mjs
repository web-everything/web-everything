#!/usr/bin/env node
// The page build of the deploy and of the visual baselines, in a locked container: it runs without keys and
// without network. Plain Node, no dependencies.
//
//   node scripts/ci/locked-build.mjs site|visual <web-everything> <frontierui> <output-folder> [--show-output]
//
// The sources are piped in (without .git) to a Docker volume; no folder of the runner is mounted but the output
// folder. Only the install has the network. Nothing a container prints is shown: a page template or a package could
// print private code, or lines the runner reads as commands. Copy the output with copy-build-output.mjs.
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// The official image of the Node version in .nvmrc, named by the digest of its tag (docker-library/repo-info and
// Docker Hub give the same one). To raise it, change tag and digest together.
export const NODE_IMAGE = 'node:22-bookworm@sha256:9e8b1147e80ab337b0f2f41bfac690fea276ca07260da6131096cee403152d63';
const IMAGE_BY_DIGEST = /^[\w./-]+(?::[\w.-]+)?@sha256:[0-9a-f]{64}$/;

export const VOLUME = 'we-locked-build';
export const LABEL = 'we-locked-build';
/** The home folder of the image's own user. */
export const HOME = ['', 'home', 'node'].join('/');
const SNAPSHOTS = 'tests/visual/rendered-site-visual.spec.ts-snapshots';

const INSTALL = `set -e
cd ${HOME}/frontierui
npm ci
cd ${HOME}/web-everything
npm ci`;

// The static server of the visual run; fetched at install time, as the screenshots have no network.
const INSTALL_SERVE = `
npm install --no-save --prefix ${HOME}/serve serve@14.2.4`;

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
function dockerRun({ network, sha, args = [], image, script }) {
  return [
    'run', '--rm', '--label', LABEL,
    '--network', network,
    '--user', '1000:1000',
    '--cap-drop', 'ALL',
    '--security-opt', 'no-new-privileges',
    '-e', `HOME=${HOME}`,'-e', 'CI=true', '-e', 'NPM_CONFIG_UPDATE_NOTIFIER=false', '-e', `WE_BUILD_SHA=${sha}`,
    '-v', `${VOLUME}:${HOME}`,
    ...args,
    image, 'sh', '-c', script,
  ];
}

/** The containers of one run, in order. `source` names the tree that is piped into the step. */
export function plan({ mode, we, fui, out, sha, playwrightImage }) {
  const step = (name, rest) => ({ name, source: rest.source, argv: dockerRun({ sha, image: NODE_IMAGE, ...rest }) });
  const load = (name, source) => step(`copy in ${name}`, {
    source, network: 'none', args: ['-i'], script: `mkdir -p ${HOME}/${name} && tar -C ${HOME}/${name} -xf -`,
  });
  const output = ['-v', `${out}:/out`];
  const first = [load('web-everything', we), load('frontierui', fui)];
  if (mode === 'site') {
    return [
      ...first,
      step('install', { network: 'bridge', script: INSTALL }),
      step('page build', { network: 'none', args: output, script: BUILD + HAND_OUT }),
    ];
  }
  if (!IMAGE_BY_DIGEST.test(playwrightImage ?? '')) throw new Error('PLAYWRIGHT_IMAGE must name an image by its digest');
  return [
    ...first,
    step('install', { network: 'bridge', script: INSTALL + INSTALL_SERVE }),
    step('page build', { network: 'none', script: BUILD }),
    step('screenshots', {
      network: 'none', image: playwrightImage, script: SCREENSHOTS,
      args: [...output, '--shm-size', '1g', '-e', 'WE_PREBUILT_SITE=1', '-e', 'WE_ELEVENTY_PORT=8080'],
    }),
  ];
}

const ended = child => new Promise(done => {
  child.on('error', () => done(127));
  // `exit`, not `close`: the pipe handed from tar to docker is never read here, so it never "closes" for tar.
  child.on('exit', code => done(code ?? 128));
});

async function runStep({ source, argv }, show) {
  const shown = show ? 'inherit' : 'ignore';
  if (!source) return ended(spawn('docker', argv, { stdio: ['ignore', shown, shown] }));
  const tar = spawn('tar', ['-C', source, '--exclude=.git', '-cf', '-', '.'], { stdio: ['ignore', 'pipe', shown] });
  const docker = spawn('docker', argv, { stdio: [tar.stdout, shown, shown] });
  const packing = ended(tar);
  const loaded = await ended(docker);
  // A container that never started reads nothing: tar would wait for ever on its full pipe.
  if (loaded !== 0) tar.kill();
  return loaded || await packing;
}

const HOW_TO_FIND = 'What the containers print is not shown here. The same page build (npm run build:docs) runs in the ci '
  + 'workflow, job `smoke`. To see the output of this locked build, run scripts/ci/locked-build.mjs on your own machine '
  + 'with --show-output.';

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
  let steps;
  try {
    steps = plan({ mode, we: resolve(we), fui: resolve(fui), out: resolve(out), sha, playwrightImage: env.PLAYWRIGHT_IMAGE });
    mkdirSync(resolve(out)); // a new folder: nothing that was there before is taken for output
    chmodSync(resolve(out), 0o777); // the container's plain user is not the runner's user
  } catch {
    say('locked build: could not start (the output folder must be new; visual needs PLAYWRIGHT_IMAGE by digest)');
    return 2;
  }
  let result = 0;
  for (const step of steps) {
    say(`locked build: ${step.name} started`);
    const code = await runStep(step, show);
    if (code !== 0) {
      say(`locked build: ${step.name} failed (exit ${Number(code)})`);
      say(HOW_TO_FIND);
      result = 1;
      break;
    }
    say(`locked build: ${step.name} ok`);
  }
  // No container may live on into the steps that follow.
  const left = spawnSync('docker', ['ps', '--all', '--quiet', '--filter', `label=${LABEL}`], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
  });
  if (left.status !== 0 || left.stdout.trim() !== '') {
    say('locked build: a container of the build is still there, or Docker did not answer');
    result = 1;
  }
  const removed = spawnSync('docker', ['volume', 'rm', '--force', VOLUME], { stdio: 'ignore' });
  if (removed.status !== 0) {
    say('locked build: the volume of the build could not be removed');
    result = 1;
  }
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  process.exitCode = await main();
}
