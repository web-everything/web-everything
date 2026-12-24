/**
 * The self-refreshing page suite (QR-1 to QR-4): it is well formed, a sample page that keeps the rules passes every
 * case, and each case fails on its own faulty sample. No real implementation is graded here.
 */
import { describe, it, expect } from 'vitest';
import { assertConformanceSuite } from '../schema.js';
import { queryRefreshSuite } from '../query-refresh.vectors.js';
import { faultsFor, runVector, type SampleOptions } from './query-refresh.fixture.js';

const short = (id: string) => id.replace('query-refresh/', '');
const expected = (expectation: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(expectation).filter(([key]) => key !== 'matchers'));

/** Pages that keep the rules in different ways, at both ends of the declared time and between. */
const rightPages: SampleOptions[] = [
  { saidWithin: 0 },
  { saidWithin: 60 },
  { saidWithin: 7, retryFor: 7 },
  { saidWithin: 25, retryFor: 25 },
  { saidWithin: 60, retryFor: 60 },
  { saidWithin: 0, serverFilter: true },
  { saidWithin: 0, readsWhilePaused: true },
  { saidWithin: 0, readsOnReturn: true },
  { saidWithin: 0, readsOnChoose: true },
  { saidWithin: 7, retryFor: 7, serverFilter: true, readsWhilePaused: true, readsOnReturn: true, readsOnChoose: true },
];

describe('query-refresh conformance vectors', () => {
  it('the suite is well-formed', () => {
    expect(() => assertConformanceSuite(queryRefreshSuite)).not.toThrow();
  });

  it('every case has a faulty sample and every faulty sample has a case', () => {
    expect(Object.keys(faultsFor).sort()).toEqual(queryRefreshSuite.vectors.map((v) => short(v.id)).sort());
    for (const faults of Object.values(faultsFor)) expect(faults.length).toBeGreaterThan(0);
  });

  it('every rule has a case', () => {
    for (const rule of ['QR-1', 'QR-2', 'QR-3', 'QR-4']) {
      expect(queryRefreshSuite.vectors.some((v) => v.description?.includes(rule)), rule).toBe(true);
    }
  });

  for (const vector of queryRefreshSuite.vectors) {
    it(`${short(vector.id)}: passes on every sample page that keeps the rules`, () => {
      for (const page of rightPages) {
        expect(runVector(vector, undefined, page), JSON.stringify(page)).toEqual(expected(vector.expect));
      }
    });

    it(`${short(vector.id)}: fails on its faulty samples at both ends of the declared time`, () => {
      for (const fault of faultsFor[short(vector.id)]) {
        for (const saidWithin of [0, 60]) {
          expect(runVector(vector, fault, { saidWithin }), `${fault} ${saidWithin}`).not.toEqual(expected(vector.expect));
        }
      }
    });
  }

  it('a page that goes on retrying beyond the longest declared time does not pass', () => {
    const vector = queryRefreshSuite.vectors.find((v) => short(v.id) === 'said/failure-keeps-data-and-time')!;
    expect(runVector(vector, undefined, { retryFor: 120 })).not.toEqual(expected(vector.expect));
  });
});
