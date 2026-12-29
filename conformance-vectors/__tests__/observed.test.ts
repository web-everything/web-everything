import { describe, expect, it } from 'vitest';
import { detailPanelSuite, judgeDetailPanel } from '../detail-panel.vectors.js';
import { same, takeOver } from '../observed.js';
import { judgePicturePair, picturePairSuite } from '../picture-pair.vectors.js';
import type { ConformanceVector } from '../schema.js';

type Observed = Record<string, unknown>;
const rows = (...ids: string[]) => ids.map((id) => ({ id, shown: id, running: false }));
const every = Array.from({ length: 24 }, (_, i) => ({ id: String(i + 1), shown: null, running: false }));
const panel = (name: string) => detailPanelSuite.vectors.find((v) => v.id.endsWith(`/${name}`))!;
const asExpected = (v: ConformanceVector): Observed => Object.fromEntries(v.observeVia.map((key) => [key, structuredClone(v.expect[key])]));

/** Each published judge with a case, a right answer to it, and a key of it that holds a list. */
const judges = [
  { name: 'picture pair', v: picturePairSuite.vectors.find((v) => v.id.endsWith('look/two-side-by-side'))!, list: 'drawn',
    judge: judgePicturePair, right: {}, also: [] as string[] },
  { name: 'detail panel', v: panel('abort-back-and-forth'), list: 'abortedReads', also: ['failed'],
    judge: (v: ConformanceVector, got: Observed) => judgeDetailPanel(v, got, { readEveryRowAtOpen: false }),
    right: { readsBegun: rows('9', '5', '6') } },
  { name: 'detail panel, a case that is not graded', v: panel('abort-back-and-forth'), list: 'liveReads', also: ['failed'],
    judge: (v: ConformanceVector, got: Observed) => judgeDetailPanel(v, got, { readEveryRowAtOpen: true }),
    right: { readsBegun: [...every, ...rows('9', '5', '6')] } },
];

describe.each(judges)('the judge of $name', ({ v, judge, right: more, list, also }) => {
  const right = (): Observed => ({ ...asExpected(v), ...structuredClone(more) });

  it('finds nothing wrong in a right answer, and reads each key exactly once', () => {
    const reads: Record<string, number> = {};
    const counted: Observed = {};
    for (const [key, value] of Object.entries({ ...right(), ...Object.fromEntries(also.map((one) => [one, false])) })) {
      Object.defineProperty(counted, key, { enumerable: true, get: () => { reads[key] = (reads[key] ?? 0) + 1; return value; } });
    }
    expect(judge(v, counted).wrong).toEqual([]);
    expect(reads).toEqual(Object.fromEntries([...v.observeVia, ...also].map((key) => [key, 1])));
  });

  it('judges a list as it was when it was read, whatever a later key does to it', () => {
    const got = right();
    const good = got[list] as unknown[];
    const held: unknown[] = [...good.slice(0, -1), 'wrong'];
    const later = v.observeVia.slice(v.observeVia.indexOf(list) + 1);
    const key = later[0] ?? also[0];
    expect(key).toBeDefined();
    const value = got[key];
    got[list] = held;
    Object.defineProperty(got, key, { enumerable: true, get: () => { held.splice(0, held.length, ...good); return value; } });
    expect(judge(v, got)).toMatchObject({ passed: false, wrong: [list] });
    expect(held).toEqual(good); // the later key did mend it
  });

  it('takes a value that cannot be copied as wrong', () => {
    const good = right()[list] as unknown[];
    const circle: unknown[] = [...good];
    circle[0] = circle;
    const long: unknown[] = [];
    long.length = 2 ** 32 - 1;
    for (const bad of [circle, long, () => good, new Set(good), new Date(0), [...good.slice(0, -1), () => good.at(-1)]]) {
      expect(judge(v, { ...right(), [list]: bad })).toMatchObject({ passed: false, wrong: [list] });
    }
    const thrown = Object.defineProperty(right(), list, { enumerable: true, get: () => { throw new Error('gone'); } });
    expect(judge(v, thrown)).toMatchObject({ passed: false, wrong: [list] });
  });
});

describe('the word of a driver that a case of the detail panel has failed', () => {
  const [, graded, notGraded] = judges;
  const answer = (one: typeof graded, failed: PropertyDescriptor | null) => {
    const got: Observed = { ...asExpected(one.v), ...structuredClone(one.right) };
    return one.judge(one.v, failed ? Object.defineProperty(got, 'failed', { enumerable: true, ...failed }) : got);
  };

  it.each([['left out', null], ['undefined', { value: undefined }], ['false', { value: false }]])('counts for nothing when it is %s', (_, failed) => {
    expect(answer(graded, failed)).toMatchObject({ passed: true, wrong: [] });
    expect(answer(notGraded, failed)).toMatchObject({ passed: false, wrong: [], notGraded: true });
  });

  it.each<[string, PropertyDescriptor]>([
    ['true', { value: true }], ['a text', { value: 'yes' }], ['1', { value: 1 }], ['null', { value: null }],
    ['a function', { value: () => false }], ['one that throws', { get: () => { throw new Error('gone'); } }],
  ])('makes the case wrong when it is %s', (_, failed) => {
    for (const one of [graded, notGraded]) {
      expect(answer(one, failed)).toMatchObject({ passed: false, wrong: ['failed'], notGraded: false });
    }
  });
});

describe('what a judge takes over', () => {
  it('is a copy of plain data', () => {
    const given = { one: [1, { a: null, b: undefined }], two: 'text' };
    const taken = takeOver(given, ['one', 'two', 'three']);
    expect(taken.get('one')).not.toBe(given.one);
    expect(same(taken.get('one'), given.one)).toBe(true);
    expect([taken.get('two'), taken.get('three')]).toEqual(['text', undefined]);
  });

  it('copies nested lists and objects before a later observation mutates them', () => {
    const nested = { state: 'wrong' };
    const given = {
      one: [{ nested: [nested] }],
      get two() { nested.state = 'right'; return true; },
    };
    const taken = takeOver(given, ['one', 'two']);
    expect(taken.get('one')).toEqual([{ nested: [{ state: 'wrong' }] }]);
    expect(given.one).toEqual([{ nested: [{ state: 'right' }] }]);
    expect(taken.get('two')).toBe(true);
  });

  it('is like the expected value only when it is the same data', () => {
    for (const [a, b] of [[[null], [undefined]], [[1], [1, 2]], [{ a: 1 }, { b: 1 }], [{}, []], [NaN, null], [{ toString: 1 }, { a: 1 }]]) {
      expect(same(a, b)).toBe(false);
    }
    expect(same({ a: [1], b: null }, { b: null, a: [1] })).toBe(true);
  });
});
