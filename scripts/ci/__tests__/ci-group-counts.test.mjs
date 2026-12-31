// @vitest-environment node
// ci.yml repeats the number of unit and soak groups as literals (a matrix cannot do arithmetic). The scripts read the
// numbers from mq-result-reuse.mjs. This pins every copy in the workflow to them, so one that is left behind turns red.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import yaml from 'js-yaml';
import { UNIT_COVERED_GROUPS, UNIT_GROUPS, SOAK_GROUPS, EXPECTED_MATRIX_JOBS } from '../mq-result-reuse.mjs';
import { MQ_FREEZE_SUMMARY_NEEDS } from '../../lib/drain-queue-safety.mjs';

const text = readFileSync(new URL('../../../.github/workflows/ci.yml', import.meta.url), 'utf8');
const { jobs } = yaml.load(text);
const upTo = (n) => Array.from({ length: n }, (_, i) => i + 1);
const all = (source, pattern) => [...source.matchAll(pattern)].map((m) => m[1]);
const runs = (job) => jobs[job].steps.map((s) => `${s.name ?? ''}\n${s.if ?? ''}\n${s.run ?? ''}\n${s.with?.script ?? ''}`).join('\n');

describe('the unit groups', () => {
  it('the matrix is every covered group plus the no-coverage group', () => {
    expect(UNIT_GROUPS).toBe(UNIT_COVERED_GROUPS + 1);
    expect(jobs['test-shard'].strategy.matrix.shard).toEqual(upTo(UNIT_GROUPS));
  });

  it('every divisor, the no-coverage number, the coverage merge and the timing check agree', () => {
    const unit = runs('test-shard');
    const divisors = all(unit, /\$\{\{ matrix\.shard \}\}\/(\d+)/g);
    expect(divisors).toHaveLength(3);
    expect(new Set(divisors)).toEqual(new Set([String(UNIT_COVERED_GROUPS)]));
    const nocov = all(unit, /matrix\.shard [!=]= (\d+)/g);
    expect(nocov).toHaveLength(3);
    expect(new Set(nocov)).toEqual(new Set([String(UNIT_GROUPS)]));
    expect(all(runs('coverage-merge'), /--expect=(\d+)/g)).toEqual([String(UNIT_COVERED_GROUPS)]);
    expect(all(runs('test'), /length: (\d+)/g)).toEqual([String(UNIT_GROUPS)]);
  });

  it('the flake proof accepts a run with every unit group', () => {
    // Its cap on timing jobs once was a literal below the new count, which would have refused every proof.
    const source = readFileSync(new URL('../../lib/drain-queue-safety.mjs', import.meta.url), 'utf8');
    expect(source).toContain('jobs.length > UNIT_GROUPS ||');
  });

  it('the queue freeze proof wants every unit group', () => {
    const want = upTo(UNIT_GROUPS).map(String);
    expect(MQ_FREEZE_SUMMARY_NEEDS.test.needs['test-shard'].members).toEqual(want);
    expect(MQ_FREEZE_SUMMARY_NEEDS['coverage-merge'].needs['test-shard'].members).toEqual(want);
  });
});

describe('the soak groups', () => {
  const full = `[${upTo(SOAK_GROUPS).join(',')}]`;

  it('every full list the scope job can write holds every group', () => {
    const lists = all(runs('daemon-soak-scope'), /shards=(\[[\d,]+\])/g);
    expect(lists.filter((l) => l !== '[1]')).toEqual([full, full, full, full]);
    expect(lists.filter((l) => l === '[1]')).toHaveLength(1);
  });

  it('the required check accepts only that full list for a full run', () => {
    expect(all(runs('daemon-soak'), /true\/\\\[([\d,]+)\\\]\|false/g)).toEqual([upTo(SOAK_GROUPS).join(',')]);
  });

  it('every divisor agrees', () => {
    const divisors = all(runs('soak-shard'), /\$\{\{ matrix\.shard \}\}\/(\d+)/g);
    expect(divisors).toEqual([String(SOAK_GROUPS), String(SOAK_GROUPS)]);
  });

  it('a queue result is reusable only with every unit and soak group', () => {
    for (const [prefix, count] of [['test-shard', UNIT_GROUPS], ['soak-shard', SOAK_GROUPS]]) {
      expect(EXPECTED_MATRIX_JOBS.filter((n) => n.startsWith(prefix))).toEqual(upTo(count).map((i) => `${prefix} (${i})`));
    }
  });
});
