// @vitest-environment node
// @repo-scanning-test scope=files
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { scopedScanFiles } from '../lib/repo-scan-tests.mjs';

// Only versioned source inputs enter the fixture. No host configuration, Git, or live clones are read.
// Read YAML as source data: importing it as a Vite module breaks `vitest related`'s JS dependency analysis.
const sourceDirectory = fileURLToPath(new URL('../../.github/workflows/', import.meta.url));
const workflowSources = Object.fromEntries(readdirSync(sourceDirectory).filter(name => /\.ya?ml$/.test(name))
  .map(name => [name, readFileSync(join(sourceDirectory, name), 'utf8')]));
const workflowSource = workflowSources['privacy-fulltree.yml'];
const group = 'privacy-fulltree-${{ github.event.pull_request.number || github.event.merge_group.head_sha || github.run_id }}';
const cancel = "${{ github.ref != 'refs/heads/main' }}";
const run = [
  'set -euo pipefail',
  'git fetch --no-tags origin "$GITHUB_REF"',
  'test "$(git rev-parse FETCH_HEAD)" = "$GITHUB_SHA"',
  'T="$(git merge-base "$GITHUB_SHA" origin/main)"',
  'ENTRY="$RUNNER_TEMP/privacy-fulltree-entry.mjs"',
  'ENTRY_TREE="$(git ls-tree "$T" -- scripts/ci/privacy-fulltree-entry.mjs)"',
  'if [ -n "$ENTRY_TREE" ]; then',
  '  git show "$T:scripts/ci/privacy-fulltree-entry.mjs" > "$ENTRY"',
  'else',
  '  git show "$GITHUB_SHA:scripts/ci/privacy-fulltree-entry.mjs" > "$ENTRY"',
  'fi',
  'node "$ENTRY" --commit "$GITHUB_SHA" --trusted "$T"',
  '',
].join('\n');

function assertContract(text) {
  const w = yaml.safeLoad(text);
  expect(w.on).toEqual({ pull_request: { branches: ['main'] }, merge_group: null,
    push: { branches: ['main'] }, schedule: [{ cron: '17 9 * * *' }] });
  expect(w.concurrency).toEqual({ group, 'cancel-in-progress': cancel });
  expect(w.permissions).toEqual({ contents: 'read' });
  expect(Object.keys(w.jobs)).toEqual(['privacy-fulltree']);
  const job = w.jobs['privacy-fulltree'];
  expect(job).toEqual({ name: 'privacy-fulltree', 'runs-on': 'ubuntu-latest', 'timeout-minutes': 60,
    steps: [
      { uses: 'actions/checkout@v4', with: { ref: 'main', 'fetch-depth': 0, 'persist-credentials': false } },
      { name: 'scan', run },
    ] });
  expect(text).not.toMatch(/secrets\.|\bnpm\b|\bnpx\b|node_modules|upload-artifact/);
}

describe('privacy-fulltree workflow contract', () => {
  let root;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'privacy-workflows-'));
    mkdirSync(join(root, '.github/workflows'), { recursive: true });
    for (const [name, source] of Object.entries(workflowSources)) writeFileSync(join(root, '.github/workflows', name), source);
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));
  it('pins all triggers, the daily schedule, main concurrency exception, trusted checkout and scan command', () => {
    assertContract(workflowSource);
  });
  it('no other workflow defines a privacy-fulltree job id or name', () => {
    const files = readdirSync(join(root, '.github/workflows')).map(name => '.github/workflows/' + name);
    for (const path of scopedScanFiles(files)) {
      const w = yaml.safeLoad(readFileSync(join(root, path), 'utf8'));
      if (path.endsWith('/privacy-fulltree.yml')) continue;
      for (const [id, job] of Object.entries(w.jobs ?? {})) {
        expect(id, path).not.toBe('privacy-fulltree'); expect(job.name, path).not.toBe('privacy-fulltree');
      }
    }
  });
  it.each([
    ['job if', w => { w.jobs['privacy-fulltree'].if = 'always()'; }],
    ['step if', w => { w.jobs['privacy-fulltree'].steps[1].if = 'always()'; }],
    ['paths', w => { w.on.pull_request.paths = ['scripts/**']; }],
    ['continue-on-error', w => { w.jobs['privacy-fulltree']['continue-on-error'] = true; }],
    ['secrets reference', w => { w.jobs['privacy-fulltree'].steps[1].run += 'echo ${{ secrets.TOKEN }}\n'; }],
    ['workflow_dispatch', w => { w.on.workflow_dispatch = null; }],
    ['upload step', w => { w.jobs['privacy-fulltree'].steps.push({ uses: 'actions/upload-artifact@v4' }); }],
    ['unconditional cancellation', w => { w.concurrency['cancel-in-progress'] = true; }],
  ])('rejects mutation: %s', (_name, mutate) => {
    const w = yaml.safeLoad(workflowSource); mutate(w);
    expect(() => assertContract(yaml.safeDump(w))).toThrow();
  });
});
