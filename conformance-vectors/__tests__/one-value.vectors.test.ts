/**
 * The `one-value` cases: a right reference model passes each one, each faulty sample fails the cases that the
 * contract lists for it, and each rule has a faulty sample. No build of Web Expressions is loaded here.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { conformanceSuites } from '../index.js';
import { oneValueSuite } from '../one-value.vectors.js';
import { FAULTS, failedKeys, run } from './one-value.fixture.js';

const contract = readFileSync('conformance-vectors/one-value-harness-contract.md', 'utf8');
const RULES = ['list', 'combine', 'refuse', 'words'];
const short = (id: string) => id.replace('one-value/', '');

/** `| faulty sample | rule | cases |`, one line each. */
const table = contract
  .split('\n## Faulty samples\n')[1]
  .split('\n')
  .filter((line) => line.startsWith('| ') && !line.startsWith('| Faulty sample'))
  .map((line) => {
    const [name, rule, cases] = line.split('|').slice(1, -1).map((cell) => cell.trim());
    return { name, rule, cases: [...cases.matchAll(/`([^`]+)`/g)].map((m) => m[1]) };
  });

describe('one-value conformance vectors', () => {
  it('is a registered suite of 56 cases', () => {
    expect(conformanceSuites).toContain(oneValueSuite);
    expect(oneValueSuite.vectors).toHaveLength(56);
  });

  it.each(oneValueSuite.vectors.map((v) => [short(v.id), v] as const))('the reference model passes %s', (_id, vector) => {
    expect(failedKeys(vector, run(vector))).toEqual([]);
  });

  it('the contract has one line for each faulty sample', () => {
    expect(table.map((row) => row.name)).toEqual([...FAULTS]);
  });

  it.each(FAULTS)('the faulty sample "%s" fails the cases of its line, and no other', (fault) => {
    const failed = oneValueSuite.vectors.filter((v) => failedKeys(v, run(v, fault)).length > 0).map((v) => short(v.id));
    expect(failed.length).toBeGreaterThan(0);
    expect(failed).toEqual(table.find((row) => row.name === fault)!.cases);
  });

  it('each rule has a faulty sample, and each case is failed by one', () => {
    expect([...new Set(table.map((row) => row.rule))].sort()).toEqual([...RULES].sort());
    expect([...new Set(table.flatMap((row) => row.cases))].sort()).toEqual(oneValueSuite.vectors.map((v) => short(v.id)).sort());
  });
});
