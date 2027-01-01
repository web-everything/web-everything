// @vitest-environment node
// @repo-scanning-test scope=full
// How the workflows install web-everything: with the pnpm that scripts/ci/setup-pnpm.mjs checked, from the lock file.
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import yaml from 'js-yaml';

const root = process.cwd();
const dir = '.github/workflows';
const SETUP = 'node scripts/ci/setup-pnpm.mjs';
const PNPM = 'pnpm install --frozen-lockfile';
const NO_SCRIPTS = `${PNPM} --ignore-scripts --ignore-pnpmfile`;
// ci-self.yml rehearses both lines through its matrix; its own test pins the two values.
const INSTALLS = [PNPM, NO_SCRIPTS, `${PNPM} \${{ matrix.flags }}`];
const FUI = 'npm ci\nnpm run build:tools\n';
const CODEX = ['codex-sandbox-proof.yml', 'npm install --global "@openai/codex@${CODEX_VERSION}"'];
// Still on npm; each leaves this list in the PR that moves it.
const STILL_NPM = ['ci.yml', 'deploy.yml', 'drain-verdict.yml', 'merge-gate.yml', 'review-gate.yml', 'soak-replay-gate.yml'];

const workflows = readdirSync(join(root, dir)).filter((file) => /\.ya?ml$/.test(file))
  .map((file) => [file, yaml.load(readFileSync(join(root, dir, file), 'utf8'))]);
/** Every step with its workflow, job, place in the job and folder. */
const steps = workflows.flatMap(([file, workflow]) => Object.entries(workflow.jobs)
  .flatMap(([job, { steps: list = [], defaults }]) => list.map((step, at) => ({
    ...step, file, job, at, list,
    folder: step['working-directory'] ?? defaults?.run?.['working-directory'] ?? workflow.defaults?.run?.['working-directory'] ?? '.',
  }))));
const lines = (step) => String(step.run ?? '').split('\n').map((line) => line.trim()).filter((line) => line && !line.startsWith('#'));
const where = ({ file, job, at }) => `${file} ${job} step ${at + 1}`;
// `npm run`, `npm publish` and `npm pack` install nothing here; every other npm call has to be one of the known lines.
const npmCalls = (step) => lines(step).filter((line) => /\bnpm\b(?!\s+(?:run|publish|pack)\b)(?=\s+[\w-])/.test(line));
const npmInstalls = (step) => (step.folder === 'frontierui' && step.run === FUI ? []
  : npmCalls(step).filter((line) => !(step.file === CODEX[0] && line === CODEX[1])));

describe('pnpm in the workflows', () => {
  it('no workflow installs web-everything with npm', () => {
    const files = [...new Set(steps.filter((step) => npmInstalls(step).length).map((step) => step.file))].sort();
    expect(files).toEqual(STILL_NPM);
    const moved = steps.filter((step) => !STILL_NPM.includes(step.file));
    // Nor does one keep a cache for it: the only one serves frontierui, and none holds pnpm's store.
    for (const step of moved.filter((s) => s.with?.cache)) {
      expect([step.with.cache, step.with['cache-dependency-path']], where(step)).toEqual(['npm', 'frontierui/package-lock.json']);
    }
    const installing = new Set(moved.filter((s) => INSTALLS.includes(s.run)).map((s) => `${s.file} ${s.job}`));
    expect(moved.filter((s) => installing.has(`${s.file} ${s.job}`) && /^actions\/cache\b/.test(s.uses ?? '')).map(where)).toEqual([]);
  });

  it('the setup step has the same if and folder as its install and stands directly before it', () => {
    // Every pnpm line is an install that is known here: no rebuild, no dlx, no add.
    const installs = steps.filter((step) => lines(step).some((line) => /\bpnpm\s/.test(line)));
    expect(installs.length).toBeGreaterThanOrEqual(9);
    for (const install of installs) {
      expect(INSTALLS, where(install)).toContain(install.run);
      const setup = install.list[install.at - 1];
      expect(setup?.run, where(install)).toBe(SETUP);
      const { run: _setup, name: _setupName, ...setupRest } = setup;
      const { run: _run, name: _name, file: _file, job: _job, at: _at, list: _list, folder: _folder, ...installRest } = install;
      expect(setupRest, where(install)).toEqual(installRest);
      expect(installRest['continue-on-error'], where(install)).toBeUndefined();
    }
    expect(steps.filter((step) => step.run?.includes('setup-pnpm.mjs')).length).toBe(installs.length);
    // A variable would change pnpm's settings past pnpm-workspace.yaml.
    for (const [file, workflow] of workflows) expect(JSON.stringify(workflow), file).not.toMatch(/p?npm_config_/i);
  });

  it.each([
    ['apply-review-request.yml', 'apply'], ['stage-pr-view.yml', 'stage'], ['drain-verdict.yml', 'classify'],
    ['merge-gate.yml', 'merge-gate'], ['review-gate.yml', 'review-gate'], ['soak-replay-gate.yml', 'soak-replay-gate'],
  ])('the six jobs keep --ignore-scripts and --ignore-pnpmfile: %s %s', (file, job) => {
    const installs = steps.filter((step) => step.file === file && step.job === job)
      .flatMap(lines).filter((line) => /\bp?npm (?:ci|install)\b/.test(line));
    expect(installs).toHaveLength(1);
    // npm has no pnpmfile.
    if (STILL_NPM.includes(file)) expect(installs[0]).toMatch(/^npm ci --ignore-scripts(?: |$)/);
    else expect(installs[0]).toBe(NO_SCRIPTS);
  });
});

// Any page can run its own code when the site or its data is loaded. So a job that packs, publishes or deploys loads none:
// it runs the listed scripts of the repository only, installs without install scripts, and takes over no cache.
describe('jobs that pack, publish or deploy', () => {
  const HANDS_OUT = [
    /\b(?:npm|pnpm|yarn)\b[^;&|\n]*?\s(?:pack|publish)(?![\w-])/, /\bwrangler\b[^;&|\n]*?\s(?:deploy|publish|versions|pages)(?![\w-])/,
  ];
  const ACTIONS = /^(?:cloudflare\/(?:wrangler|pages)-action|actions\/(?:deploy-pages|upload-pages-artifact))@/;
  /** They load no page on the machine of the job: locked-build.mjs builds the site in a container without network. */
  const SCRIPTS = [
    'clean/scripts/ci/locked-build.mjs', 'clean/scripts/ci/copy-build-output.mjs', 'scripts/check-site-asset-size.mjs',
    'scripts/ci/setup-pnpm.mjs', 'scripts/ci/check-packed-package.mjs',
  ];
  const INSTALL_ONLY = [NO_SCRIPTS, 'npm ci --ignore-scripts'];
  const commands = (step) => lines(step).filter((line) => !/^echo\b/.test(line));
  const handsOut = ({ steps: list = [] }) => list
    .some((step) => ACTIONS.test(step.uses ?? '') || commands(step).some((line) => HANDS_OUT.some((form) => form.test(line))));
  /** What in this job could bring code of a page into it. */
  const faults = (job) => [
    ...(job.uses ? ['a workflow that is not read here'] : []),
    ...(job.steps ?? []).flatMap((step) => [
      ...(step.uses?.startsWith('./') ? ['a local action'] : []),
      ...(/^actions\/cache\b/.test(step.uses ?? '') || ![undefined, '', false].includes(step.with?.cache) ? ['a cache'] : []),
      ...commands(step).flatMap((line) => [
        ...(/\b(?:npm|pnpm|yarn)\b(?![^;&|]*\s(?:pack|publish)(?![\w-]))(?=\s)/.test(line) && !INSTALL_ONLY.includes(line) ? ['an npm command'] : []),
        ...(/\b(?:npm|pnpm|yarn)\b[^;&|]*\spack(?![\w-])/.test(line) && !/\s--ignore-scripts\b/.test(line) ? ['a pack with scripts'] : []),
        ...(/(?:^|[\s;&|(])(?:npx|pnpx|corepack|tsx|eleventy|vite|vitest|playwright)(?=\s|$)/.test(line) ? ['a tool of the repository'] : []),
        ...[...line.matchAll(/(?:^|[\s;&|(])(?:node|sh|bash|source|\.)\s+(?:-\S+\s+)*([^\s;&|)]+)/g)].map((found) => found[1])
          .filter((script) => !SCRIPTS.includes(script)).map(() => 'a script that is not listed'),
        ...(/(?:^|[\s;&|(])\.{0,2}\/?(?:[\w-]+\/)*[\w.-]+\.(?:sh|mjs|cjs|js|ts)(?=\s|$)/.test(line.replace(/(?:^|[\s;&|(])(?:node|sh|bash|source|\.)\s+(?:-\S+\s+)*\S+/g, ' ').replace(/^cp .*/, '')) ? ['a script run by itself'] : []),
      ]),
    ]),
  ];
  const all = workflows.flatMap(([file, workflow]) => Object.entries(workflow.jobs).map(([id, job]) => [`${file} ${id}`, job]));
  const found = all.filter(([, job]) => handsOut(job));

  it('are these', () => {
    expect(found.map(([name]) => name).sort()).toEqual(['deploy.yml deploy', 'publish-contracts.yml pack', 'publish-contracts.yml publish']);
  });

  it.each(found)('%s runs no code of a page', (_, job) => {
    expect(faults(job)).toEqual([]);
  });

  it.each([
    ['the check of the repository', { run: 'npm run check:standards' }, 'an npm command'],
    ['the same by its file', { run: 'node scripts/check-standards.mjs' }, 'a script that is not listed'],
    ['a build of the site', { run: 'npx @11ty/eleventy' }, 'a tool of the repository'],
    ['a script of the repository', { run: 'set -e\nsh scripts/ci/fetch-main-history.sh' }, 'a script that is not listed'],
    ['a script run by itself', { run: './scripts/made-up.sh' }, 'a script run by itself'],
    ['an install with scripts', { run: PNPM }, 'an npm command'],
    ['an npm install with scripts', { run: 'npm ci' }, 'an npm command'],
    ['an install that leaves the pnpmfile on', { run: `${PNPM} --ignore-scripts` }, 'an npm command'],
    ['a pack with scripts', { run: '(cd contracts && npm pack)' }, 'a pack with scripts'],
    ['a cache', { uses: 'actions/cache@made-up', with: { path: 'x' } }, 'a cache'],
    ['a restored cache', { uses: 'actions/cache/restore@made-up', with: { path: 'x' } }, 'a cache'],
    ['the cache of the setup step', { uses: 'actions/setup-node@made-up', with: { cache: 'npm' } }, 'a cache'],
    ['a local action', { uses: './.github/actions/made-up' }, 'a local action'],
  ])('%s in one of them is a fault', (_, step, fault) => {
    for (const [name, job] of found) expect(faults({ ...job, steps: [step, ...job.steps] }), name).toEqual([fault]);
  });

  it.each([
    ['a pack', { run: 'cd contracts && npm pack' }], ['a publish', { run: 'pnpm -r publish' }],
    ['a deploy', { run: 'npx wrangler deploy' }], ['a deploy by its action', { uses: 'cloudflare/wrangler-action@made-up' }],
  ])('%s in another job makes it one of them', (_, step) => {
    const [, job] = all.find(([name]) => name === 'publish-contracts.yml check');
    expect([handsOut(job), handsOut({ ...job, steps: [...job.steps, step] })]).toEqual([false, true]);
  });
});
