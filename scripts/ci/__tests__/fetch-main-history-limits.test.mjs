// @vitest-environment node
/**
 * @repo-scanning-test scope=full — reads every workflow to find the callers of the main history fetch.
 *
 * A second full attempt of the fetch has to fit in the step limit of every workflow step that calls it, or the
 * script's retry can never run when the first attempt is slow.
 */
import { describe, expect, it } from 'vitest';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import yaml from 'js-yaml';

const scriptPath = fileURLToPath(new URL('../fetch-main-history.sh', import.meta.url));
const script = readFileSync(scriptPath, 'utf8');
const root = fileURLToPath(new URL('../../..', import.meta.url));

function number(pattern, what) {
  const match = pattern.exec(script);
  if (!match) throw new Error(`fetch-main-history.sh: cannot read ${what}`);
  return Number(match[1]);
}
const cap = number(/MAIN_FETCH_TIMEOUT_SECONDS:-(\d+)/, 'the attempt limit');
const grace = number(/timeout -k (\d+) /, 'the kill grace');
const pause = number(/delay=\$\(\(attempt \* (\d+)\)\)/, 'the pause');
const attempts = number(/for attempt in (?:\d+ )*(\d+); do/, 'the attempt count');
const reserved = number(/attempt_cap \+ (\d+)\)\)/, 'the grace reserved for a retry');
const budget = number(/MAIN_FETCH_BUDGET_SECONDS:-(\d+)/, 'the overall deadline');
const twoAttempts = 2 * (cap + grace) + pause;

/** The smallest number of minutes a `timeout-minutes` value can mean; NaN when there is none. */
function minutes(value, job) {
  if (typeof value === 'number') return value;
  if (value === '${{ matrix.timeout }}') return Math.min(...job.strategy.matrix.include.map((row) => row.timeout));
  return Number.NaN;
}

function callers(file, doc) {
  return Object.entries(doc.jobs).flatMap(([name, job]) => (job.steps ?? [])
    .filter((step) => step.run?.includes('fetch-main-history.sh'))
    .map((step) => ({
      at: `${file} ${name} "${step.name}"`,
      step: minutes(step['timeout-minutes'], job),
      job: job['timeout-minutes'] === undefined ? 360 : minutes(job['timeout-minutes'], job),
    })));
}

function problems({ at, step, job }) {
  if (Number.isNaN(step)) return [`${at}: the step that fetches main history has no timeout-minutes`];
  const found = [];
  if (step * 60 < budget) found.push(`${at}: the step limit of ${step} min is below the script's ${budget}s`);
  if (!(job > step)) found.push(`${at}: the job limit of ${job} min does not hold the ${step} min step`);
  return found;
}

const all = readdirSync(join(root, '.github/workflows')).filter((file) => /\.ya?ml$/.test(file))
  .flatMap((file) => callers(file, yaml.load(readFileSync(join(root, '.github/workflows', file), 'utf8'))));

describe('the time limits around the main history fetch', () => {
  it('lets a second full attempt fit inside the script deadline', () => {
    expect(attempts).toBeGreaterThanOrEqual(2);
    expect(reserved).toBe(grace);
    expect(budget).toBeGreaterThanOrEqual(twoAttempts);
  });

  it('gives every workflow step that calls the script room for that deadline, inside its job', () => {
    expect(all.length).toBeGreaterThanOrEqual(9); // one in release-please.yml less: it packs nothing now
    expect(all.flatMap(problems)).toEqual([]);
  });

  it('leaves the card-only step room for its own git commands around the fetch', () => {
    const step = yaml.load(readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8')).jobs.changes.steps
      .find((each) => each.id === 'detect');
    // The inline 240s fetch is the merge-queue branch, which does not run the script.
    const own = [...step.run.matchAll(/timeout (\d+) git diff/g)].reduce((sum, match) => sum + Number(match[1]), 0);
    expect(own).toBeGreaterThan(0);
    expect(step['timeout-minutes'] * 60).toBeGreaterThanOrEqual(budget + own);
  });

  it.each([
    ['no step limit', {}, 'has no timeout-minutes'],
    ['a step limit of four minutes', { 'timeout-minutes': 4 }, "below the script's"],
  ])('reports a new workflow with %s', (_, limit, message) => {
    const planted = yaml.load('jobs:\n  new:\n    steps:\n      - run: sh scripts/ci/fetch-main-history.sh\n');
    Object.assign(planted.jobs.new.steps[0], limit);
    const found = callers('planted.yml', planted).flatMap(problems);
    expect(found).toHaveLength(1);
    expect(found[0]).toContain(message);
  });
});

// The production shell with a made-up clock: every failing fetch takes `seconds`, and sleeping moves the clock too.
function runSlow(seconds) {
  const dir = mkdtempSync(join(tmpdir(), 'ci-fetch-limits-'));
  try {
    const clock = join(dir, 'clock');
    writeFileSync(clock, '1000\n');
    writeFileSync(join(dir, 'calls'), '');
    const advance = (by) => `read -r now < "$FAKE_CLOCK"\necho $((now + ${by})) > "$FAKE_CLOCK"\n`;
    writeFileSync(join(dir, 'date'), '#!/bin/sh\nread -r now < "$FAKE_CLOCK"\necho "$now"\n', { mode: 0o755 });
    writeFileSync(join(dir, 'git'), `#!/bin/sh\necho call >> "$FAKE_CALLS"\n${advance(seconds)}exit 128\n`, { mode: 0o755 });
    writeFileSync(join(dir, 'sleep'), `#!/bin/sh\n${advance('$1')}`, { mode: 0o755 });
    const env = { ...process.env, PATH: `${dir}:${process.env.PATH}`, FAKE_CLOCK: clock, FAKE_CALLS: join(dir, 'calls') };
    for (const name of ['MAIN_HISTORY_CACHE_DIR', 'MAIN_FETCH_TIMEOUT_SECONDS', 'MAIN_FETCH_BUDGET_SECONDS']) delete env[name];
    const result = spawnSync('sh', [scriptPath], { cwd: dir, env, encoding: 'utf8', timeout: 10_000 });
    if (result.error) throw result.error;
    return { ...result, calls: readFileSync(join(dir, 'calls'), 'utf8').split('\n').filter(Boolean).length };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('the retry deadline of the main history fetch', () => {
  it.each([[1, 3], [199, 2], [cap, 2], [cap + grace + 30, 1]])('with attempts of %i seconds starts %i', (seconds, started) => {
    const result = runSlow(seconds);
    expect(result.status, result.stderr).toBe(128);
    expect(result.calls).toBe(started);
    expect(result.stderr).toContain('refusing unavailable history');
    expect(result.stderr.includes('no time left for another attempt')).toBe(started < attempts);
  });
});
