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
const STILL_NPM = ['ci.yml', 'deploy.yml', 'drain-verdict.yml', 'merge-gate.yml', 'review-gate.yml', 'soak-replay-gate.yml',
  'update-visual-baselines.yml'];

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
