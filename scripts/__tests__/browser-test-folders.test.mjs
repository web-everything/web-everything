// @repo-scanning-test scope=full — the list of spec folders is a fact about the whole tree.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import yaml from 'js-yaml';
import { describe, expect, it } from 'vitest';

// Every folder holding Playwright specs is either run by a switched-on CI job, or listed here as
// `manual` (run by hand, no CI job) or `switched off` (a CI job exists but is off), with why.
const RUN_BY_CI = {
  'tests/content': '--config=tests/content/playwright.config.ts',
  'tests/interaction': 'npm run test:interaction',
};
const NOT_RUN = {
  'blocks/__tests__/e2e': { status: 'manual', reason: '`npm run test:e2e` against the demo dev server; no CI job runs these demo specs', command: 'test:e2e' },
  'tests/a11y': { status: 'manual', reason: '`npm run test:a11y` against a running site; no CI job runs it yet (#800)', command: 'test:a11y' },
  'tests/smoke': { status: 'manual', reason: '`npm run test:smoke` against a running site; no CI job runs it yet (#800)', command: 'test:smoke' },
  'tests/visual': { status: 'switched off', reason: 'the CI `visual` job has `if: false`; no Linux baselines are committed (#2232, #2240)', command: 'check:visual' },
};

const specFolders = (root) => readdirSync(resolve(root), { recursive: true })
  .filter((file) => file.endsWith('.spec.ts') && !file.includes('node_modules'))
  .map((file) => dirname(join(root, file)));

const off = (node) => /^(\$\{\{\s*)?false(\s*\}\})?$/.test(String(node.if ?? '').trim());

const enabledCommands = (workflow) => Object.values(workflow.jobs)
  .filter((job) => !off(job))
  .flatMap((job) => job.steps ?? [])
  .filter((step) => step.run && !off(step))
  .map((step) => step.run)
  .join('\n');

const commands = enabledCommands(yaml.load(readFileSync(resolve('.github/workflows/ci.yml'), 'utf8')));

const listed = [...Object.keys(RUN_BY_CI), ...Object.keys(NOT_RUN)];
const unlisted = (found) => found.filter((folder) => !listed.includes(folder));
const notRunBy = (workflow, runByCi) => Object.keys(runByCi)
  .filter((folder) => !enabledCommands(workflow).includes(runByCi[folder]));

const found = [...new Set([...specFolders('tests'), ...specFolders('blocks')])].sort();

describe('browser test folders', () => {
  it('lists every spec folder exactly once', () => {
    expect(unlisted(found)).toEqual([]);
    expect([...listed].sort()).toEqual(found);
  });

  it('fails for an unlisted folder', () => {
    expect(unlisted([...found, 'tests/new-folder'])).toEqual(['tests/new-folder']);
  });

  it.each(Object.entries(RUN_BY_CI))('%s is run by a switched-on CI job', (_folder, command) => {
    expect(commands).toContain(command);
  });

  it('fails for a folder run only by a switched-off job', () => {
    const runByCi = { 'tests/content': 'run-content' };
    const job = { steps: [{ run: 'run-content' }] };
    expect(notRunBy({ jobs: { a: job } }, runByCi)).toEqual([]);
    expect(notRunBy({ jobs: { a: { ...job, if: '${{ false }}' } } }, runByCi)).toEqual(['tests/content']);
  });

  it.each(Object.entries(NOT_RUN))('%s is still not run, and says why', (_folder, { status, reason, command }) => {
    expect(['manual', 'switched off']).toContain(status);
    expect(reason).not.toBe('');
    expect(commands).not.toContain(command);
  });

  it('does not count a switched-off job or step', () => {
    const workflow = { jobs: {
      a: { if: '${{ false }}', steps: [{ run: 'one' }] },
      b: { if: false, steps: [{ run: 'two' }] },
      c: { steps: [{ if: '${{ false }}', run: 'three' }, { run: 'four' }] },
    } };
    expect(enabledCommands(workflow)).toBe('four');
  });
});
