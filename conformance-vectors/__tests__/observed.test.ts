import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { detailPanelSuite, judgeDetailPanel } from '../detail-panel.vectors.js';
import { DEEPEST, MOST_VALUES, same, takeOver } from '../observed.js';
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

  it('finds nothing wrong in a right answer, and reads each key exactly once, but for `failed`', () => {
    const reads: Record<string, number> = {};
    const counted: Observed = {};
    for (const [key, value] of Object.entries({ ...right(), ...Object.fromEntries(also.map((one) => [one, false])) })) {
      Object.defineProperty(counted, key, { enumerable: true, get: () => { reads[key] = (reads[key] ?? 0) + 1; return value; } });
    }
    expect(judge(v, counted).wrong).toEqual([]);
    expect(reads).toEqual(Object.fromEntries([...v.observeVia.map((key) => [key, 1]), ...also.map((key) => [key, v.observeVia.length + 1])]));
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

  it('takes a key as not given that is no longer the observation\'s own when it is read', () => {
    const [first, later] = v.observeVia;
    const full = right();
    const { [later]: inherited, ...rest } = full;
    const got: Observed = Object.assign(Object.create({ [later]: inherited }) as Observed, rest, { [later]: inherited });
    Object.defineProperty(got, first, { enumerable: true, get: () => { delete got[later]; return full[first]; } });
    expect(judge(v, got)).toMatchObject({ passed: false, wrong: [later] });
    expect(got[later]).toEqual(inherited); // it could still be read, but it is inherited
  });

  it('judges by the case as it was given, whatever a key does to it', () => {
    const mine = structuredClone(v);
    const got = right();
    const held = got[list];
    Object.defineProperty(got, list, { enumerable: true, get: () => {
      (mine.expect as Observed)[list] = ['wrong'];
      return ['wrong'];
    } });
    expect(judge(mine, got)).toMatchObject({ passed: false, wrong: [list] });
    const less = structuredClone(v);
    const short = right();
    delete short[v.observeVia.at(-1)!];
    Object.defineProperty(short, list, { enumerable: true, get: () => { (less.observeVia as string[]).length = 1; return held; } });
    expect(judge(less, short).passed).toBe(false);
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

  /** The right answer, with a getter for one key that first does something to the answer itself. */
  const doing = (one: typeof graded, key: string, act: (got: Observed) => void, more: Observed = {}) => {
    const got: Observed = { ...asExpected(one.v), ...structuredClone(one.right), ...more };
    const value = got[key];
    return Object.defineProperty(got, key, { enumerable: true, get: () => { act(got); return value; } });
  };

  it('counts also where it is inherited', () => {
    const got = Object.assign(Object.create({ failed: true }) as Observed, asExpected(graded.v), structuredClone(graded.right));
    expect(graded.judge(graded.v, got)).toMatchObject({ passed: false, wrong: ['failed'] });
  });

  it('is heard whenever it is given: set by any key, taken back by any key, or both', () => {
    for (const one of [graded, notGraded]) {
      const keys = one.v.observeVia;
      const wrong = { passed: false, wrong: ['failed'], notGraded: false };
      for (const key of keys) {
        expect(one.judge(one.v, doing(one, key, (got) => { got.failed = true; })), `${key} sets it`).toMatchObject(wrong);
        expect(one.judge(one.v, doing(one, key, (got) => { delete got.failed; }, { failed: true })), `${key} deletes it`).toMatchObject(wrong);
      }
      const both = doing(one, keys[0], (got) => { got.failed = true; });
      const value = both[keys[1]];
      Object.defineProperty(both, keys[1], { enumerable: true, get: () => { both.failed = false; return value; } });
      expect(one.judge(one.v, both)).toMatchObject(wrong);
    }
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

  it('keeps an own key named __proto__ apart, and takes no date, set, map or object of a class for an empty one', () => {
    const odd = JSON.parse('{ "__proto__": 1 }') as unknown;
    const like = (value: unknown, expected: unknown) => same(takeOver({ value }, ['value']).get('value'), expected);
    expect(like(odd, { x: 1 })).toBe(false);
    expect(like(odd, {})).toBe(false);
    expect(like({}, {})).toBe(true);
    for (const value of [new Date(0), new Set(), new Map(), new (class Empty {})()]) expect(like(value, {})).toBe(false);
  });

  it('tells an own key named __proto__ that holds an object from another key', () => {
    const odd = takeOver({ value: JSON.parse('{ "__proto__": {} }') as unknown }, ['value']).get('value');
    for (const other of [{ x: 1 }, { x: {} }, {}]) expect(same(odd, other)).toBe(false);
    expect(same(odd, JSON.parse('{ "__proto__": {} }'))).toBe(true);
  });

  it('reads an object that stands in several places once, and gives it one copy', () => {
    const ids = ['9', '5', '6'];
    let reads = 0;
    const row = { get id() { reads += 1; return ids[reads - 1]; } };
    const list = takeOver({ list: [row, row, { inside: row }] }, ['list']).get('list');
    expect(reads).toBe(1);
    expect(same(list, [{ id: '9' }, { id: '9' }, { inside: { id: '9' } }])).toBe(true);
  });

  it('reads a list once however often it is shared, and reads it again under another key', () => {
    let reads = 0;
    let shared: unknown[] = [];
    Object.defineProperty(shared, 0, { enumerable: true, get: () => { reads += 1; return reads; } });
    const leaf = shared;
    for (let level = 0; level < 40; level += 1) shared = [shared, shared];
    expect(takeOver({ shared }, ['shared']).get('shared')).toBeInstanceOf(Array);
    expect(reads).toBe(1);
    const both = takeOver({ one: leaf, two: leaf }, ['one', 'two']);
    expect([both.get('one'), both.get('two')]).toEqual([[2], [3]]);
  });

  it('takes a list of a class for no plain data, and one of another window for a list', () => {
    class More extends Array<unknown> {}
    const bare = Object.setPrototypeOf([true, false], null) as unknown;
    const likeList = (value: unknown) => same(takeOver({ value }, ['value']).get('value'), [true, false]);
    for (const value of [More.from([true, false]), bare]) expect(likeList(value)).toBe(false);
    expect(likeList([true, false])).toBe(true);
    expect(likeList(runInNewContext('[true, false]'))).toBe(true);
  });

  it('stops at more values, or deeper ones, than a case can hold', () => {
    const copied = (value: unknown) => typeof takeOver({ value }, ['value']).get('value') !== 'symbol';
    const nested = (levels: number) => { let one: unknown = 0; for (let i = 0; i < levels; i += 1) one = [one]; return one; };
    expect([copied(nested(DEEPEST)), copied(nested(DEEPEST + 1))]).toEqual([true, false]);
    // The list itself counts as one of the values.
    expect([copied(Array(MOST_VALUES - 1).fill(0)), copied(Array(MOST_VALUES).fill(0))]).toEqual([true, false]);
    const endless: object = new Proxy({}, { get: () => endless, ownKeys: () => ['a', 'b'],
      getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true, value: 1 }) });
    const fresh = (): object => new Proxy({}, { get: (_, key) => (typeof key === 'symbol' ? undefined : fresh()), ownKeys: () => ['a', 'b'],
      getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true, value: 1 }) });
    expect([copied(endless), copied(fresh())]).toEqual([false, false]);
  });

  it('counts the depth of a shared part at every place where it stands', () => {
    const copied = (value: unknown) => typeof takeOver({ value }, ['value']).get('value') !== 'symbol';
    const around = (one: unknown, levels: number) => { for (let i = 0; i < levels; i += 1) one = i % 2 ? [one] : { one }; return one; };
    const shared = around([0], 59); // 60 levels deep
    // The second place lies 1 + `levels` below the value, and the shared part goes 60 deeper from there.
    for (const [levels, fits] of [[DEEPEST - 61, true], [DEEPEST - 60, false]] as const) {
      expect([copied([shared, around(shared, levels)]), copied([around(shared, levels), shared])]).toEqual([fits, fits]);
    }
  });

  it('counts own keys before it looks at them, also those that are not enumerable and those of one list shared', () => {
    let looked = 0;
    const keys = Array.from({ length: 1000 }, (_, i) => `k${i}`);
    const hollow = () => new Proxy({}, {
      ownKeys: () => keys,
      getOwnPropertyDescriptor: () => { looked += 1; return { enumerable: false, configurable: true, value: 1 }; },
    });
    const copied = (objects: number) => typeof takeOver({ value: Array.from({ length: objects }, hollow) }, ['value']).get('value') !== 'symbol';
    expect(copied(MOST_VALUES / keys.length)).toBe(true);
    looked = 0;
    expect(copied(MOST_VALUES / keys.length + 1)).toBe(false);
    expect(looked).toBe(MOST_VALUES);
  });

  it('takes no key inside a value that is inherited by the time it is read', () => {
    const inner = Object.create(null) as Observed;
    Object.setPrototypeOf(inner, Object.assign(Object.create(null) as Observed, { later: 1 }));
    Object.defineProperty(inner, 'first', { enumerable: true, get: () => { delete inner.later; return 1; } });
    Object.defineProperty(inner, 'later', { enumerable: true, configurable: true, value: 1 });
    expect(same(takeOver({ inner }, ['inner']).get('inner'), { first: 1, later: 1 })).toBe(false);
  });

  it('is like the expected value only when it is the same data', () => {
    for (const [a, b] of [[[null], [undefined]], [[1], [1, 2]], [{ a: 1 }, { b: 1 }], [{}, []], [NaN, null], [{ toString: 1 }, { a: 1 }]]) {
      expect(same(a, b)).toBe(false);
    }
    expect(same({ a: [1], b: null }, { b: null, a: [1] })).toBe(true);
  });
});
