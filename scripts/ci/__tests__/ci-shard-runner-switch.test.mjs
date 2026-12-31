// @vitest-environment node
// #5027 — the Arm-runner experiment switch is gone (WE-CI-RUNNER-GUARD.S1): `test-shard` holds a repo secret,
// so it runs on literal `ubuntu-latest` and nothing in ci.yml may name WE_SHARD_RUNNER. Every other job keeps
// its fixed label, and the matrix stays single-axis so the coverage divisor remains matrix length minus the
// no-coverage group.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import yaml from 'js-yaml';

const raw = readFileSync(new URL('../../../.github/workflows/ci.yml', import.meta.url), 'utf8');
const jobs = yaml.load(raw).jobs;

describe('ci.yml test-shard runner switch (#5027)', () => {
  it('test-shard runs on literal ubuntu-latest', () => {
    expect(jobs['test-shard']['runs-on']).toBe('ubuntu-latest');
  });

  // The whole file text, comments included; variable names are case-insensitive on GitHub.
  it('no job reads WE_SHARD_RUNNER', () => {
    expect(raw).not.toMatch(/WE_SHARD_RUNNER/i);
  });

  it('every other job stays on ubuntu-latest (the switch must not widen); smoke alone is pinned to ubuntu-24.04', () => {
    for (const [name, j] of Object.entries(jobs)) {
      if (name === 'test-shard') continue;
      // smoke runs `playwright install --with-deps`, which rejects ubuntu-latest (26.04); see ci-smoke-runner-pin.test.mjs.
      const expected = name === 'smoke' ? 'ubuntu-24.04' : 'ubuntu-latest';
      expect(j['runs-on'], `${name} must not follow the Arm switch`).toBe(expected);
    }
    for (const name of ['test', 'changes', 'daemon-soak-scope', 'soak-shard']) expect(jobs[name]).toBeDefined();
  });

  it('keeps seventeen shards on a single matrix axis, with sixteen coverage shards', () => {
    const matrix = jobs['test-shard'].strategy.matrix;
    expect(Object.keys(matrix)).toEqual(['shard']);
    expect(matrix.shard).toEqual(Array.from({ length: 17 }, (_, i) => i + 1));
  });
});
