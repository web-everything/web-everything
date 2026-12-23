// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import yaml from 'js-yaml';

// With `fetch-depth: 0` the checkout of this repository takes about 20 minutes. The scheduled live suite was
// cancelled in it at the job's limit from 2026-11-30 on, and a cancelled job skips the step that reports.
const dir = new URL('../../../.github/workflows/', import.meta.url);
const job = (file, name) => yaml.load(readFileSync(new URL(file, dir), 'utf8')).jobs[name];
const report = job('live-tests.yml', 'live').steps.at(-1);
const roots = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

describe('live-tests.yml', () => {
  it('checks out only the commit under test', () => {
    const [checkout] = job('live-tests.yml', 'live').steps;
    expect(checkout.uses).toBe('actions/checkout@v4');
    expect(checkout.with).toBeUndefined(); // the default is one commit
  });

  it('gives every step a limit of its own, together below the limit of the job', () => {
    const { steps, 'timeout-minutes': limit } = job('live-tests.yml', 'live');
    const own = steps.map((s) => s['timeout-minutes']);
    expect(own).toEqual([3, 1, 3, 8, 2]);
    expect(own.reduce((a, b) => a + b)).toBeLessThan(limit);
  });

  it('reports a failure of the suite and of every step before it', () => {
    expect(report.if).toBe("failure() || steps.live.outcome == 'failure'");
  });

  const runReport = (log) => {
    const root = mkdtempSync(join(tmpdir(), 'live-report-'));
    roots.push(root);
    const calls = join(root, 'calls.txt');
    writeFileSync(join(root, 'gh'), `#!/bin/sh\nprintf '%s\\n' "$*" >> "${calls}"\n`);
    chmodSync(join(root, 'gh'), 0o755);
    if (log) writeFileSync(join(root, 'live-tests.log'), log);
    const r = spawnSync('bash', ['-e', '-c', report.run], {
      cwd: root, encoding: 'utf8', env: { PATH: `${root}:/usr/bin:/bin`, GITHUB_REPOSITORY: 'o/r', RUN_URL: 'https://example.test/run/1' },
    });
    return { status: r.status, calls: existsSync(calls) ? readFileSync(calls, 'utf8') : '' };
  };

  it('opens the issue without a log too, and says that the suite never ran', () => {
    const { status, calls } = runReport();
    expect(status).toBe(0);
    expect(calls).toContain('issue create --repo o/r --title health-smell: scheduled live test suite failing');
    expect(calls).toContain('https://example.test/run/1');
    expect(calls).toContain('No test output: a step before the suite failed or reached its time limit.');
  });

  it('shows the end of the log when there is one', () => {
    const { status, calls } = runReport('a red test\n');
    expect(status).toBe(0);
    expect(calls).toContain('a red test');
    expect(calls).not.toContain('No test output');
  });
});

describe.each([['publish-contracts.yml'], ['release-please.yml']])('the publish job of %s', (file) => {
  it("fetches 50 commits and main's history without old files, each with a limit, before anything else", () => {
    const [checkout, history, ...rest] = job(file, 'publish').steps;
    expect(checkout).toEqual({ uses: 'actions/checkout@v4', 'timeout-minutes': 3, with: { 'fetch-depth': 50 } });
    expect(history).toEqual({
      name: 'Fetch main history (blobless)', 'timeout-minutes': 4, run: 'sh scripts/ci/fetch-main-history.sh',
    });
    // The step that publishes has no limit: it must never be cut off half way.
    expect(rest.at(-1).name).toBe('Publish');
    expect(rest.at(-1)['timeout-minutes']).toBeUndefined();
    expect(rest.some((s) => s.run === 'npm run check:standards')).toBe(true);
  });
});
