// @vitest-environment node
// @repo-scanning-test scope=full
// How the workflows install web-everything: with the pnpm that scripts/ci/setup-pnpm.mjs checked, from the lock file.
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import yaml from 'js-yaml';
import { workflowCommands } from '../workflow-commands.mjs';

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
  const commands = (step) => workflowCommands(step.run);
  const handsOut = ({ steps: list = [] }) => list
    .some((step) => ACTIONS.test(step.uses ?? '') || commands(step).some((line) => HANDS_OUT.some((form) => form.test(line))));
  /** What in this job could bring code of a page into it. */
  const nodeOptions = owner => Object.hasOwn(owner.env ?? {}, 'NODE_OPTIONS') ? ['NODE_OPTIONS'] : [];
  const SCRIPT_CALL = /(?:^|[\s;&|(`])((?:[\w.-]*\/)*(?:node|sh|bash|source|\.))(?=\s|$)(?:\s+([^\s;&|)]+))?/g;
  const faults = (job, workflow = {}) => [
    ...(job.uses ? ['a workflow that is not read here'] : []),
    ...nodeOptions(workflow), ...nodeOptions(job),
    ...(job.steps ?? []).flatMap((step) => [
      ...nodeOptions(step),
      ...(step.uses?.startsWith('./') ? ['a local action'] : []),
      ...(/^actions\/cache\b/.test(step.uses ?? '') || ![undefined, '', false].includes(step.with?.cache) ? ['a cache'] : []),
      ...commands(step).flatMap((line) => [
        ...(/\bNODE_OPTIONS\s*=/.test(line) ? ['NODE_OPTIONS'] : []),
        ...(/\b(?:npm|pnpm|yarn)\b(?![^;&|]*\s(?:pack|publish)(?![\w-]))(?=\s)/.test(line) && !INSTALL_ONLY.includes(line) ? ['an npm command'] : []),
        ...(/\b(?:npm|pnpm|yarn)\b[^;&|]*\spack(?![\w-])/.test(line) && !/\s--ignore-scripts\b/.test(line) ? ['a pack with scripts'] : []),
        ...(/(?:^|[\s;&|(])(?:npx|pnpx|corepack|tsx|eleventy|vite|vitest|playwright)(?=\s|$)/.test(line) ? ['a tool of the repository'] : []),
        // The first argument must be the listed file: flags can load code before it.
        ...[...line.matchAll(SCRIPT_CALL)]
          .filter((found) => found[1] !== 'node' || !SCRIPTS.includes(found[2]) || /\$\(|`/.test(line.slice(found.index)))
          .map(() => 'a script that is not listed'),
        ...(/(?:^|[\s;&|(])\.{0,2}\/?(?:[\w-]+\/)*[\w.-]+\.(?:sh|mjs|cjs|js|ts)(?=\s|$)/.test(line.replace(/(?:^|[\s;&|(`])(?:[\w.-]*\/)*(?:node|sh|bash|source|\.)\s+[^;&|]*/g, ' ').replace(/^cp .*/, '')) ? ['a script run by itself'] : []),
      ]),
    ]),
  ];
  const all = workflows.flatMap(([file, workflow]) => Object.entries(workflow.jobs).map(([id, job]) => [`${file} ${id}`, job, workflow]));
  const found = all.filter(([, job]) => handsOut(job));

  it('are these', () => {
    expect(found.map(([name]) => name).sort()).toEqual(['deploy.yml deploy', 'publish-contracts.yml pack', 'publish-contracts.yml publish']);
  });

  it.each(found)('%s runs no code of a page', (_, job, workflow) => {
    expect(faults(job, workflow)).toEqual([]);
  });

  it.each([
    ['comments and echo text', '# npm publish\r\n echo "npm publish"\r\n', []],
    ['a continued echo chain', 'echo x \\\r\n && npm publish', ['npm publish']],
    ['a multiline echo chain', 'echo x\r\n npm publish', ['npm publish']],
    ['a comment that ends in a backslash', '# note \\\nnpm publish', ['npm publish']],
    ['a comment that ends in a backslash, with \\r', '# note \\\r\nnpm publish\r\n', ['npm publish']],
    ['a comment behind an echo that ends in a backslash', 'echo x # note \\\nnpm publish', ['npm publish']],
    ['an echo that ends in an escaped backslash', 'echo x \\\\\nnpm publish', ['npm publish']],
    ['an echo that ends in three backslashes', 'echo x \\\\\\\nnpm publish', []],
    ['a comment inside a continued line', 'echo x \\\n# note \\\nnpm publish', ['npm publish']],
    ['a # in quotes before a continued line', 'npm --tag "x #y" \\\npublish', ['npm --tag "x #y"', 'publish', 'npm --tag "x #y" publish']],
    ['a word cut by a continued line', 'npm pub\\\nlish', ['npm publish']],
    ['a last line that goes on', 'npm publish \\', ['npm publish']],
    ['an echo that ends in a backslash and \r', 'echo x \\\r\nnpm publish', ['npm publish']],
    ['an echo substitution', 'echo "$(npm publish)"', ['echo "$(npm publish)"']],
    ['a quoted command', 'echo x && "n"pm publish', ['npm publish']],
  ])('splits commands before ignoring %s', (_, run, expected) => {
    expect(workflowCommands(run)).toEqual(expected);
  });

  it('refuses a line with more readings than it follows, and takes a long one without comments', () => {
    const joined = (line, times) => `${line} \\\n`.repeat(times);
    expect(() => workflowCommands(`${joined('x #', 200)}npm publish`)).toThrow('more than 32 readings');
    expect(workflowCommands(`${joined('x #', 20)}npm publish`)).toContain('npm publish');
    expect(workflowCommands(`npm \\\n${joined('--flag', 200)}publish`)).toHaveLength(1);
  });

  it('permits listed node files with plain arguments and harmless echo text', () => {
    expect(faults({ steps: [
      { run: `${SETUP}\nnode scripts/ci/check-packed-package.mjs "$out/unpacked/package"` },
      { run: 'echo "npm run check:standards"' },
      { run: `jq -e -s '. == [{error:"Not found"}]' registry.json` },
    ] })).toEqual([]);
    expect(handsOut({ steps: [{ run: '# npm publish\necho "npm publish"' }] })).toBe(false);
  });

  it.each([
    ['the check of the repository', { run: 'npm run check:standards' }, 'an npm command'],
    ...['&&', '||', ';', '|', '&'].map(separator => [
      `the check after echo and ${separator}`, { run: `echo x ${separator} npm run check:standards` }, 'an npm command',
    ]),
    ['the same by its file', { run: 'node scripts/check-standards.mjs' }, 'a script that is not listed'],
    ...['--import=./scripts/check-standards.mjs', '--import ./scripts/check-standards.mjs',
      '--require=./scripts/check-standards.mjs', '-r ./scripts/check-standards.mjs', '--eval "process.exit()"', '--inspect', '--',
    ].map(flag => [
      `node with ${flag}`, { run: `node ${flag} scripts/ci/setup-pnpm.mjs` }, 'a script that is not listed',
    ]),
    ...['"node"', "n'o'de", 'n\\ode', '/usr/bin/node'].map(node => [
      `a preload through ${node}`, { run: `${node} --import=./scripts/check-standards.mjs scripts/ci/setup-pnpm.mjs` }, 'a script that is not listed',
    ]),
    ['a quoted preload flag', { run: `node '--import=./scripts/check-standards.mjs' scripts/ci/setup-pnpm.mjs` }, 'a script that is not listed'],
    ...['sh', 'bash', 'source', '.'].map(shell => [
      `a listed file through ${shell}`, { run: `${shell} scripts/ci/setup-pnpm.mjs` }, 'a script that is not listed',
    ]),
    ['a shell with flags', { run: 'bash -eu scripts/ci/setup-pnpm.mjs' }, 'a script that is not listed'],
    ['a computed argument', { run: `${SETUP} "$(printf x)"` }, 'a script that is not listed'],
    ['NODE_OPTIONS on a step', { run: SETUP, env: { NODE_OPTIONS: '--import=./scripts/check-standards.mjs' } }, 'NODE_OPTIONS'],
    ['NODE_OPTIONS on a command', { run: `NODE_OPTIONS=--require=./scripts/check-standards.mjs ${SETUP}` }, 'NODE_OPTIONS'],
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

  it.each(['job', 'workflow'])('NODE_OPTIONS on the %s is a fault even when the step clears it', scope => {
    const env = { NODE_OPTIONS: '--import=./scripts/check-standards.mjs' };
    const job = { steps: [{ run: SETUP, env: { NODE_OPTIONS: '' } }] };
    expect(faults({ ...job, ...(scope === 'job' ? { env } : {}) }, scope === 'workflow' ? { env } : {}))
      .toEqual(['NODE_OPTIONS', 'NODE_OPTIONS']);
  });

  it.each([
    ['a pack', { run: 'cd contracts && npm pack' }], ['a publish', { run: 'pnpm -r publish' }],
    ...['&&', '||', ';', '|', '&'].map(separator => [
      `a publish after echo and ${separator}`, { run: `echo x ${separator} npm publish` },
    ]),
    ['a grouped echo chain', { run: '(echo x && npm publish)' }],
    ['a publish substituted into echo', { run: 'echo "$(npm publish)"' }],
    ['a quoted publish after echo', { run: 'echo x && "n"pm publish' }],
    ['a deploy', { run: 'npx wrangler deploy' }], ['a deploy by its action', { uses: 'cloudflare/wrangler-action@made-up' }],
  ])('%s in another job makes it one of them', (_, step) => {
    const [, job] = all.find(([name]) => name === 'publish-contracts.yml check');
    expect([handsOut(job), handsOut({ ...job, steps: [...job.steps, step] })]).toEqual([false, true]);
  });
});
