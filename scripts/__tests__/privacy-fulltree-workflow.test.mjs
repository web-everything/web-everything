// @vitest-environment node
// @repo-scanning-test scope=files
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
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
  it.each(['trusted', 'bootstrap', 'tree-failure', 'trusted-show-failure', 'candidate-show-failure'])(
    'executes the actual shell selection with bounded Git responses: %s', mode => {
      const bin = join(root, 'bin'), runner = join(root, 'runner');
      mkdirSync(bin); mkdirSync(runner);
      symlinkSync(process.execPath, join(bin, 'node'));
      // A process-level Git seam keeps this shell regression independent of .git writes/network.
      // Success cases prove the script reaches a runnable launcher; errors must never run one.
      writeFileSync(join(bin, 'git'), `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2), mode = process.env.FIXTURE_MODE;
fs.appendFileSync(process.env.CALLS, JSON.stringify(args) + '\\n');
switch (args[0]) {
  case 'fetch': break;
  case 'rev-parse': console.log(process.env.GITHUB_SHA); break;
  case 'merge-base': console.log(process.env.TRUSTED); break;
  case 'ls-tree':
    if (mode === 'tree-failure') process.exit(128);
    if (mode === 'trusted' || mode === 'trusted-show-failure')
      console.log('100644 blob ' + 'c'.repeat(40) + '\\tscripts/ci/privacy-fulltree-entry.mjs');
    break;
  case 'show':
    if (mode.endsWith('show-failure')) process.exit(128);
    console.log('import { writeFileSync } from "node:fs"; writeFileSync(process.env.RAN, JSON.stringify({ source: '
      + JSON.stringify(args[1]) + ', argv: process.argv.slice(2) }));');
    break;
  default: process.exit(99);
}
`, { mode: 0o755 });
      const C = 'b'.repeat(40), T = 'a'.repeat(40);
      const callsPath = join(root, 'calls'), ran = join(root, 'ran');
      const script = yaml.safeLoad(workflowSource).jobs['privacy-fulltree'].steps.find(step => step.name === 'scan').run;
      const result = spawnSync('/bin/bash', ['-c', script], { cwd: root, timeout: 10000, maxBuffer: 4096,
        env: { PATH: bin, HOME: root, RUNNER_TEMP: runner, GITHUB_REF: 'refs/pull/1/merge',
          GITHUB_SHA: C, TRUSTED: T, FIXTURE_MODE: mode, CALLS: callsPath, RAN: ran } });
      expect(result.error).toBeUndefined();
      expect(result.signal).toBeNull();
      const calls = readFileSync(callsPath, 'utf8').trim().split('\n').map(line => JSON.parse(line));
      const shows = calls.filter(args => args[0] === 'show');
      if (mode.endsWith('failure')) {
        expect(result.status).not.toBe(0);
        expect(existsSync(ran)).toBe(false);
        expect(shows).toEqual(mode === 'tree-failure' ? [] : [
          ['show', (mode === 'trusted-show-failure' ? T : C) + ':scripts/ci/privacy-fulltree-entry.mjs'],
        ]);
      } else {
        expect(result.status).toBe(0);
        const selected = mode === 'trusted' ? T : C;
        expect(shows).toEqual([['show', selected + ':scripts/ci/privacy-fulltree-entry.mjs']]);
        expect(JSON.parse(readFileSync(ran, 'utf8'))).toEqual({
          source: selected + ':scripts/ci/privacy-fulltree-entry.mjs', argv: ['--commit', C, '--trusted', T],
        });
      }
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
