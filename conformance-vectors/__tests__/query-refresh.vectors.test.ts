/**
 * The self-refreshing page suite (QR-1 to QR-4): it is well formed, a sample page that keeps the rules passes every
 * case, and each case fails on its own faulty sample. No real implementation is graded here.
 */
import { describe, it, expect } from 'vitest';
import { assertConformanceSuite } from '../schema.js';
import { queryRefreshSuite } from '../query-refresh.vectors.js';
import { faultsFor, runVector, type Fault, type SampleOptions } from './query-refresh.fixture.js';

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
  { saidWithin: 0, slowestEvery: 120 },
  { saidWithin: 60, slowestEvery: 3600 },
  { saidWithin: 0, lostNoticedAfter: 30 },
  { saidWithin: 0, announceDelay: 1, lostNoticedAfter: 30, answersAfter: 5 },
  { saidWithin: 7, retryFor: 6, announceDelay: 1, answersAfter: 4 },
  { saidWithin: 0, handWithin: 0 },
  { saidWithin: 0, holdsWhileFiltering: true },
  { saidWithin: 0, serverFilter: true, filterAfter: 2 },
  { saidWithin: 60, serverFilter: true, filterAfter: 5 },
  { saidWithin: 0, showsMinutes: true },
  { saidWithin: 60, retryFor: 60, showsMinutes: true },
  { saidWithin: 0, clockStartsAt: 55 },
  {
    saidWithin: 7, retryFor: 7, slowestEvery: 120, lostNoticedAfter: 30, announceDelay: 1, answersAfter: 5,
    serverFilter: true, readsWhilePaused: true, readsOnReturn: true, readsOnChoose: true,
    filterAfter: 2, showsMinutes: true,
  },
];

/** The faulty samples are made from these pages: the plain one, times in minutes, and a slow filter. */
const faultyFrom: SampleOptions[] = [{}, { showsMinutes: true }, { serverFilter: true, filterAfter: 5 }];

/** Where an age in whole minutes reads the same for the wrong time and the right one, at 0 s and 60 s declared. */
const showsTheSameMinute = (id: string, saidWithin: number) =>
  id === 'push/pushed-change-is-drawn' || id === 'push/lost-connection-is-a-failure'
  || (id === 'said/failure-keeps-data-and-time' && saidWithin === 0);

describe('query-refresh conformance vectors', () => {
  it('the suite is well-formed', () => {
    expect(() => assertConformanceSuite(queryRefreshSuite)).not.toThrow();
  });

  it('every case has faulty samples, and every key of every case is broken by one of its own', () => {
    expect(Object.keys(faultsFor).sort()).toEqual(queryRefreshSuite.vectors.map((v) => short(v.id)).sort());
    for (const vector of queryRefreshSuite.vectors) {
      const broken = new Set(Object.values(faultsFor[short(vector.id)]).flat());
      expect([...broken].sort(), vector.id).toEqual([...vector.observeVia].sort());
    }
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

    it(`${short(vector.id)}: each faulty sample breaks its own keys, at both ends of the declared time`, () => {
      for (const [fault, keys] of Object.entries(faultsFor[short(vector.id)])) {
        for (const page of faultyFrom) {
          for (const saidWithin of [0, 60]) {
            const got = runVector(vector, fault as Fault, { ...page, saidWithin });
            // Only where both times show the same is the key left out; the cases that look 120 s later prove it.
            const judged = (key: string) =>
              !(page.showsMinutes && key === 'readTimeTrue' && showsTheSameMinute(short(vector.id), saidWithin));
            const broken = vector.observeVia.filter(
              (key) => judged(key) && JSON.stringify(got[key]) !== JSON.stringify(vector.expect[key]),
            );
            expect(broken.sort(), `${fault} ${saidWithin} ${JSON.stringify(page)}`)
              .toEqual(keys!.filter(judged).sort());
            // A key that is left out reads as in the case, so leaving out more than that goes red.
            for (const key of vector.observeVia.filter((k) => !judged(k))) {
              expect(got[key], `${fault} ${saidWithin} ${key}`).toEqual(vector.expect[key]);
            }
          }
        }
      }
    });
  }

  const caseOf = (id: string) => queryRefreshSuite.vectors.find((v) => short(v.id) === id)!;

  it('a refresh by hand that only draws late shows the answer it got when it was sent', () => {
    const paused = caseOf('pause/stays-paused-after-a-refresh-by-hand');
    expect(runVector(paused, 'hand-ends-late')).toEqual(expected(paused.expect));
    expect(runVector(caseOf('pause/refresh-by-hand'), 'hand-ends-late').amount).toBe(100);
  });

  it('a refresh by hand that only draws late does not lose the answer', () => {
    // The amount changes to 120 before the refresh, and the case waits on past the time of the late drawing.
    const byHand = caseOf('pause/refresh-by-hand');
    const waited = { ...byHand, steps: [...byHand.steps, { do: 'wait', seconds: 5 }] };
    expect(runVector(waited).amount).toBe(120);
    expect(runVector(waited, 'hand-ends-late').amount).toBe(120);
  });

  it('a clock time to the minute can tell a wrong time from the right one in under a minute', () => {
    const lost = caseOf('push/lost-connection-is-a-failure');
    expect(runVector(lost, 'lost-connection-unnoticed', { clockStartsAt: 0 }).readTimeTrue).toBe(false);
    // Both times in one minute: a model that compared seconds would say false here.
    expect(runVector(lost, 'lost-connection-unnoticed', { clockStartsAt: 55 }).readTimeTrue).toBe(true);
    const pushed = caseOf('push/pushed-change-is-drawn');
    expect(runVector(pushed, 'push-shows-last-change', { clockStartsAt: 50 }).readTimeTrue).toBe(false);
  });

  it('a page that says a failure 2 s after the time it declares does not pass, by itself or by hand', () => {
    for (const id of ['said/failure-keeps-data-and-time', 'quiet/failing-said-in-time', 'quiet/failing-again-by-hand']) {
      const vector = queryRefreshSuite.vectors.find((v) => short(v.id) === id)!;
      for (const saidWithin of [0, 7, 58]) {
        const late = runVector(vector, undefined, { saidWithin, retryFor: saidWithin + 2 });
        expect(late, `${id} ${saidWithin}`).not.toEqual(expected(vector.expect));
      }
    }
  });
});
