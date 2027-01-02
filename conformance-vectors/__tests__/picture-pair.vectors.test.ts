import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { judgePicturePair, picturePairSuite } from '../picture-pair.vectors.js';
import { assertConformanceSuite } from '../schema.js';
import { runVector, samples, type Sample } from './picture-pair.fixture.js';

const short = (id: string) => id.replace('picture-pair/', '');
const cases = picturePairSuite.vectors;

/** The keys of the case that do not come out as expected. */
const broken = (v: (typeof cases)[number], got: Record<string, unknown>) => judgePicturePair(v, got).wrong;

const contractPath = join(dirname(fileURLToPath(import.meta.url)), '../picture-pair-harness-contract.md');
const contract = readFileSync(contractPath, 'utf8');
const lines = contract
  .slice(contract.indexOf('## Faulty samples'), contract.indexOf('## Not graded'))
  .split('\n')
  .filter((line) => line.startsWith('| ') && !line.startsWith('| Faulty'))
  .map((line) => {
    const [, words, where, keys] = line.split('|').map((cell) => cell.trim());
    const quoted = (cell: string) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
    return { words: words as Sample, where: quoted(where), keys: quoted(keys) };
  });

describe('picture pair on the model', () => {
  it('is a well-formed suite', () => {
    expect(() => assertConformanceSuite(picturePairSuite)).not.toThrow();
    expect(cases).toHaveLength(49);
  });

  it.each(cases.map((v) => [short(v.id), v] as const))('a right part passes %s', (_, v) => {
    expect(broken(v, runVector(v))).toEqual([]);
  });

  it('does not pass a case with a key that is not settled, and names it', () => {
    const v = cases.find((one) => short(one.id) === 'held/marked-while-open')!;
    const got = runVector(v, 'reports a held picture as not settled and calls the case passed');
    // Whatever the driver says of the case itself is not read.
    expect(judgePicturePair(v, { ...got, passed: true })).toEqual({
      id: 'picture-pair/held/marked-while-open', passed: false, wrong: ['unseenAfterHold'], notSettled: ['unseenAfterHold'],
      takenOut: [],
    });
    expect(judgePicturePair(v, runVector(v)).passed).toBe(true);
  });

  it('reads each observation once, so a second answer changes nothing', () => {
    const v = cases.find((one) => short(one.id) === 'held/marked-while-open')!;
    const right = runVector(v);
    const answers = (...given: unknown[]) => Object.defineProperty({ ...right }, 'unseenAfterHold', {
      enumerable: true, get: () => (given.length > 1 ? given.shift() : given[0]),
    });
    for (const first of [undefined, 'not settled', 'wrong']) {
      expect(judgePicturePair(v, answers(first, 'not settled', right.unseenAfterHold))).toMatchObject({ passed: false, wrong: ['unseenAfterHold'] });
      expect(judgePicturePair(v, answers(first, right.unseenAfterHold)).passed).toBe(false);
    }
  });

  it('rejects a wrong drawn array even when controls repairs the returned array', () => {
    const v = cases.find((one) => short(one.id) === 'held/marked-while-open')!;
    const got = runVector(v);
    let drawn: boolean[] | undefined;
    let reads = 0;
    let repaired = false;
    Object.defineProperty(got, 'drawn', {
      enumerable: true, get: () => { reads += 1; drawn = [false, false]; return drawn; },
    });
    Object.defineProperty(got, 'controls', {
      enumerable: true, get: () => {
        if (drawn) { drawn[0] = true; repaired = true; }
        return 1;
      },
    });

    expect(judgePicturePair(v, got)).toMatchObject({ passed: false, wrong: ['drawn'] });
    expect(reads).toBe(1);
    expect(repaired).toBe(true);
    expect(drawn).toEqual([true, false]);
  });

  it('rejects not settled also where the case expects just that', () => {
    const v = cases.find((one) => short(one.id) === 'held/marked-while-open')!;
    const asks = { ...v, expect: { ...v.expect, unseenAfterHold: 'not settled' } };
    expect(judgePicturePair(asks, { ...runVector(v), unseenAfterHold: 'not settled' }))
      .toMatchObject({ passed: false, wrong: ['unseenAfterHold'], notSettled: ['unseenAfterHold'] });
  });

  it('ends at the first place of a long empty list of keys to take out', () => {
    const v = cases.find((one) => short(one.id) === 'held/marked-while-open')!;
    const long: 'modal'[] = [];
    long.length = 2 ** 32 - 1;
    expect(() => judgePicturePair(v, runVector(v), long)).toThrow('undefined is not a web-only key');
    expect(judgePicturePair(v, runVector(v), ['modal', 'modal']).takenOut).toEqual(['modal']);
  });

  it('takes out the web-only keys and no other', () => {
    const v = cases.find((one) => short(one.id) === 'held/marked-while-open')!;
    expect(() => judgePicturePair(v, runVector(v), ['pinch', 'modal'])).not.toThrow();
    expect(() => judgePicturePair(v, runVector(v), ['unseenAfterHold' as 'modal']))
      .toThrow('unseenAfterHold is not a web-only key');
  });

  it('says in the result which keys were taken out', () => {
    const v = cases.find((one) => short(one.id) === 'press/opens-the-one-pressed')!;
    const { modal: _, ...got } = runVector(v);
    expect(judgePicturePair(v, got, ['modal'])).toMatchObject({ passed: true, wrong: [], takenOut: ['modal'] });
    expect(judgePicturePair(v, runVector(v)).takenOut).toEqual([]);
  });

  it('every faulty sample has a line, and every line a faulty sample', () => {
    expect([...new Set(lines.map((line) => line.words))].sort()).toEqual([...samples].sort());
  });

  it.each(samples)('%s fails exactly the cases and keys of its lines', (words) => {
    const due = lines.filter((line) => line.words === words).map((line) => [line.where.join(' '), line.keys]);
    const got = cases.flatMap((v) => {
      const wrong = broken(v, runVector(v, words));
      return wrong.length ? [[short(v.id), wrong]] : [];
    });
    expect([...due].sort()).toEqual([...got].sort());
  });

  it.each(lines.map((line) => [line.words, line] as const))('%s breaks its keys in each case of its line', (words, line) => {
    expect(line.where.length).toBeGreaterThan(0);
    for (const name of line.where) {
      const v = cases.find((one) => short(one.id) === name);
      expect(v, name).toBeDefined();
      const due = line.keys.filter((key) => v!.observeVia.includes(key));
      expect(due.length, name).toBeGreaterThan(0);
      const wrong = broken(v!, runVector(v!, words));
      expect([name, due.filter((key) => !wrong.includes(key))]).toEqual([name, []]);
    }
  });

  it('every key of every case is broken by a line of its own', () => {
    const left = cases.flatMap((v) => v.observeVia
      .filter((key) => !lines.some((line) => line.where.includes(short(v.id)) && line.keys.includes(key)))
      .map((key) => `${short(v.id)} ${key}`));
    expect(left).toEqual([]);
  });
});
