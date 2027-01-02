import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { recordChartSuite } from '../record-chart.vectors.js';
import { assertConformanceSuite } from '../schema.js';
import { holds, identifiers, limits, onlyNumber, rightKinds, runVector, samples, type Sample } from './record-chart.fixture.js';

const short = (id: string) => id.replace('record-chart/split/', '').replace('record-chart/', '');
const cases = recordChartSuite.vectors;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The keys of the case that do not come out as expected. */
function broken(v: (typeof cases)[number], got: Record<string, unknown>) {
  return v.observeVia.filter((key) => !same(got[key], (v.expect as Record<string, unknown>)[key]));
}

const contractPath = join(dirname(fileURLToPath(import.meta.url)), '../record-chart-harness-contract.md');
const contract = readFileSync(contractPath, 'utf8');
describe('hidden numbers do not reserve drawing space', () => {
  const prefixes = ['a-hidden-number-keeps-its-partial-count-back', 'a-hidden-item-keeps-the-partial-count-back',
    'a-value-hidden-later-takes-its-partial-count-along'];
  it.each(['bars', 'columns', 'parts', 'line'])('%s checks the scale or whole for every hidden-count entry shape', (form) => {
    for (const prefix of prefixes) {
      const v = cases.find((one) => short(one.id) === `${prefix}-${form}`)!;
      const key = form === 'parts' ? 'wholeKept' : 'scaleKept';
      expect(v.observeVia, short(v.id)).toContain(key);
      expect((v.expect as Record<string, unknown>)[key], short(v.id)).toBe(true);
    }
  });

  it('every case giving a hidden number checks its scale or whole', () => {
    type Absence = { reason?: string; hidden?: boolean } | null;
    type Props = { values?: unknown[]; absences?: (Absence | Absence[])[]; partLabels?: string[] };
    const hidden = (one: Absence | undefined) => one?.hidden === true || one?.reason === 'hidden';
    const number = (one: unknown) => typeof one === 'number' && Number.isFinite(one);
    const missed: string[] = [];
    for (const v of cases) {
      const steps = v.steps as unknown as { attributes?: { form?: string }; properties?: Props }[];
      const p = Object.assign({}, ...steps.map((step) => step.properties)) as Props;
      const { form } = Object.assign({}, ...steps.map((step) => step.attributes));
      const split = (form === 'bars' || form === 'columns') && Boolean(p.partLabels?.length);
      const hasNumber = p.values?.some((value, i) => {
        const entry = p.absences?.[i];
        if (split && Array.isArray(value)) return value.some((part, n) => number(part) && hidden(Array.isArray(entry) ? entry[n] : entry));
        return number(value) && (Array.isArray(entry) ? entry.some(hidden) : hidden(entry));
      });
      if (!hasNumber) continue;
      // A line with fewer than two points at different heights tells nothing of its scale.
      const seen = p.values!.filter((value, i) => number(value) && !(Array.isArray(p.absences?.[i])
        ? (p.absences[i] as Absence[]).some(hidden) : hidden(p.absences?.[i] as Absence)));
      if (form === 'line' && new Set(seen).size < 2) continue;
      const key = form === 'parts' ? 'wholeKept' : 'scaleKept';
      if (!v.observeVia.includes(key) || (v.expect as Record<string, unknown>)[key] !== true) missed.push(short(v.id));
    }
    expect(missed).toEqual([]);
  });

  it.each(['bars', 'columns', 'parts', 'line'])('%s rejects reserved space even when normalized ratios and text pass', (form) => {
    for (const prefix of prefixes) {
      const v = cases.find((one) => short(one.id) === `${prefix}-${form}`)!;
      const key = form === 'parts' ? 'wholeKept' : 'scaleKept';
      const without = structuredClone(v);
      (without.steps[0] as unknown as { properties: { values: unknown[] } }).properties.values[1] = null;
      for (const plot of [30, 100.3, 400]) {
        for (const kind of [undefined, 'marks on whole pixels'] as const) {
          expect(broken(v, runVector(v, undefined, kind, { plot })), short(v.id)).toEqual([]);
          expect(broken(v, runVector(v, 'keeps room on the scale for a hidden number', kind, { plot })), short(v.id)).toEqual([key]);
          expect(broken(without, runVector(without, 'keeps room on the scale for a hidden number', kind, { plot })), short(v.id)).toEqual([]);
        }
      }
    }
  });

  it('parts cannot pass without layout and compare occupied length with a one-pixel tolerance', () => {
    const parts = cases.filter((v) => v.observeVia.includes('wholeKept'));
    expect(parts.length).toBeGreaterThan(0);
    for (const v of parts) {
      expect(runVector(v, undefined, undefined, { plot: 0 }).wholeKept, short(v.id)).toBeNull();
      expect(broken(v, runVector(v, undefined, undefined, { plot: 0 })), short(v.id)).toContain('wholeKept');
      for (const shorter of [0.99, 1, 1.004]) {
        expect(runVector(v, undefined, undefined, { shorter }).wholeKept, short(v.id)).toBe(true);
      }
      for (const shorter of [1.006, 1.02]) {
        expect(runVector(v, undefined, undefined, { shorter }).wholeKept, short(v.id)).toBe(false);
      }
    }
  });
});
const lines = contract
  .slice(contract.indexOf('## Faulty samples'), contract.indexOf('## Not graded'))
  .split('\n')
  .filter((line) => line.startsWith('| ') && !line.startsWith('| Faulty'))
  .map((line) => {
    const [, words, where, keys] = line.split('|').map((cell) => cell.trim());
    const quoted = (cell: string) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
    return { words: words as Sample, where: quoted(where), keys: quoted(keys) };
  });

describe('split bars, columns and records that open of record chart on the model', () => {
  it('is a well-formed suite', () => {
    expect(() => assertConformanceSuite(recordChartSuite)).not.toThrow();
    expect(cases).toHaveLength(223);
  });

  it('no list or object of one case is shared with its expected values or with another case', () => {
    const seen = new Map<object, string>();
    const shared: string[] = [];
    const visit = (value: unknown, where: string) => {
      if (typeof value !== 'object' || value === null) return;
      if (seen.has(value)) shared.push(`${seen.get(value)} and ${where}`);
      seen.set(value, where);
      for (const [key, inner] of Object.entries(value)) visit(inner, `${where}.${key}`);
    };
    for (const v of cases) {
      visit((v.steps[0] as unknown as { properties: unknown }).properties, `${short(v.id)} properties`);
      visit(v.expect, `${short(v.id)} expect`);
    }
    expect(shared).toEqual([]);
  });

  it.each([
    ['before <b>bold</b> after', 'before bold after'],
    ['<img src=x><b>two</b>', 'two'],
    ['<scr<script>ipt>', 'ipt'],
    ['<script', ''],
    ['a > b < c', 'a  b '],
  ])('the markup fault models leave no tag delimiters from %s', (text, plain) => {
    const original = cases.find((v) => short(v.id) === 'markup-in-host-text-is-text')!;
    const v = structuredClone(original);
    const step = v.steps[0] as unknown as { properties: { partLabels: string[]; texts: string[][] } };
    step.properties.partLabels[0] = text;
    step.properties.texts[0][0] = text;

    const partFault = runVector(v, 'reads a part name as markup');
    expect((partFault.key as string[])[0]).toBe(plain);
    expect((partFault.partOrder as string[])[0]).toBe(plain);
    const wordingFault = runVector(v, 'reads a host wording as markup');
    expect((wordingFault.rows as unknown[][])[0][1]).toBe(plain);

    const right = runVector(v);
    expect((right.key as string[])[0]).toBe(text);
    expect((right.rows as unknown[][])[0][1]).toBe(text);
  });

  // 40095 in thousands with two decimals is 40.10, and 40.09 where a program has divided it first.
  const thousands = (n: number, digits: number) => [(n / 1000).toFixed(digits),
    new Intl.NumberFormat('en-US', { notation: 'compact', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n).replace('K', '')];

  it('every text that must be nowhere stands in the inputs of its case and in no other expected value', () => {
    for (const v of cases) {
      const { nowhere = [], matchers: _, ...others } = v.expect as { nowhere?: string[]; matchers?: unknown };
      const step = v.steps[0] as unknown as { properties: unknown };
      for (const text of nowhere) {
        // The inputs give a number whole and without grouping; a chart may write it with, or in thousands.
        // A partial count may be written as a share too, of what is there or of what is missing.
        const given = JSON.stringify(step.properties);
        const inShort = /^([\d.]+)(?:k| thousand)$/i.exec(text)?.[1];
        const inShare = /^([\d.]+)(?: ?%| percent)$/.exec(text)?.[1];
        const counts = [...given.matchAll(/"used":(\d+),"of":(\d+)/g)].map(([, used, of]) => (Number(used) / Number(of)) * 100);
        const places = /^0\.(\d+)$/.exec(text)?.[1]?.length;
        // A fraction may be cut or rounded, of what is there or of what is missing.
        const fraction = places !== undefined && counts.flatMap((share) => [share / 100, 1 - share / 100])
          .some((one) => one.toFixed(places) === text || (Math.floor(one * 10 ** places) / 10 ** places).toFixed(places) === text);
        const stands = fraction || given.includes(text) || given.includes(text.replaceAll(',', ''))
          || counts.flatMap((share) => [share, 100 - share]).some((share) => share.toFixed(inShare?.split('.')[1]?.length ?? 0) === inShare)
          || (given.match(/\d{4,}/g) ?? []).some((n) => thousands(Number(n), inShort?.split('.')[1]?.length ?? 0).includes(inShort ?? ''));
        expect(stands, `${short(v.id)} ${text}`).toBe(true);
        expect(JSON.stringify(others), `${short(v.id)} ${text}`).not.toContain(text);
      }
    }
  });

  it.each([
    ['57%', '57%', true], ['57% of them', '57%', true], ['(57%)', '57%', true], ['157%', '57%', false], ['3.57%', '57%', false],
    ['3,57%', '57%', false], ['157% and 57%', '57%', true], ['57.2%', '57%', false], ['57 percent', '57 percent', true],
    ['157 percent', '57 percent', false], ['140095', '40095', true],
    ['25%,57%', '57%', true],
  ])('"%s" holds "%s": %s', (words, text, due) => {
    expect(holds(words, text)).toBe(due);
  });

  it.each([
    ['207', true], ['77,777', true], ['57.15%', true], ['-4', true], ['Tue', false], ['zed-5521', false], ['/days/extra', false],
    ['40K', false], ['40.1 thousand', false], ['57 percent', false], ['Zed clinic', false], ['', false],
  ])('"%s" is only a number: %s', (text, due) => {
    expect(onlyNumber(text)).toBe(due);
  });

  it('a number that must be nowhere comes from a value, a part, a partial count or a wording, never from a name, a key or a link', () => {
    const found = cases.flatMap((v) => ((v.expect.nowhere ?? []) as string[]).filter(onlyNumber).flatMap((text) => {
      const others = (v.steps as unknown as { properties?: Record<string, unknown> }[]).map(({ properties = {} }) =>
        ['labels', 'links', 'keys', 'notes', 'partLabels', 'tones'].map((name) => properties[name]));
      return JSON.stringify(others).includes(text) ? [`${short(v.id)}: ${text}`] : [];
    }));
    expect(found).toEqual([]);
  });

  it('a case that keeps a count back looks for it whole, in short and as a share', () => {
    const written = (n: number, options: Intl.NumberFormatOptions) => new Intl.NumberFormat('en-US', options).format(n);
    const decimals = (most: number) => Array.from({ length: most + 1 }, (_, n) => ({ minimumFractionDigits: n, maximumFractionDigits: n }));
    const due = [
      ...[40095, 70154, 30059].flatMap((n) => [String(n), written(n, {}), ...decimals(3).flatMap((digits) => {
        const inShort = written(n, { notation: 'compact', ...digits });
        return [inShort, inShort.replace('K', 'k'), written(n, { notation: 'compact', compactDisplay: 'long', ...digits })];
      })]),
      ...[40095 / 70154, 30059 / 70154].flatMap((n) => decimals(3).flatMap((digits) => {
        const share = written(n, { style: 'percent', ...digits });
        return [share, share.replaceAll('%', ' %'), share.replaceAll('%', ' percent')];
      })),
      ...[40095 / 70154, 30059 / 70154].flatMap((n) => [2, 3, 4].map((digits) => n.toFixed(digits))),
    ];
    const keeping = cases.filter((v) => (v.expect as { nowhere?: string[] }).nowhere?.includes('40095'));
    expect(keeping.length).toBeGreaterThan(20);
    for (const v of keeping) {
      expect(due.filter((text) => !(v.expect as { nowhere: string[] }).nowhere.includes(text)), short(v.id)).toEqual([]);
    }
  });

  const otherHeights = ['a plot of another height after a change', 'a plot of another height with margins that stay',
    'a plot of another height with room below alone'] as const;
  it.each(otherHeights)(
    'a line that is not drawn from zero fails also on %s', (kind) => {
      const line = cases.find((v) => short(v.id) === 'a-line-is-drawn-from-zero')!;
      // On a plot of a few dozen pixels one pixel, which the contract allows, is as much as such a fault makes.
      for (const plot of [100, 400, 1600]) {
        // Higher and lower than before.
        for (const grown of [1.5, 3, 0.9, 0.5]) {
          expect(broken(line, runVector(line, undefined, kind, { plot, grown })), `${plot} ${grown}`).toEqual([]);
          for (const fault of ['starts the scale at the lowest value', 'scales each record to the full length',
            'keeps its first drawing when a value is set later'] as const) {
            expect(broken(line, runVector(line, fault, kind, { plot, grown })), `${fault} ${plot} ${grown}`).toContain('heightsBefore');
          }
        }
      }
    });

  it('zero before a change is found by what is measured, never by what is expected', () => {
    // The same room for the points before and after, more, and less.
    expect(limits.zeroBelow(30, 70, 40, 40)).toBe(40);
    expect(limits.zeroBelow(45, 105, 40, 60)).toBe(40);
    expect(limits.zeroBelow(30, 70, 90, 40)).toBe(90);
    // No room above the points, and room below that grows with the plot.
    expect(limits.zeroBelow(0, 90, 60, 90)).toBe(60);
    // A highest point that stands below the top of its scale.
    expect(limits.zeroBelow(10, 90, 60, 90)).toBeCloseTo(53.33, 2);
    // The point of the value zero stands as high as the highest one.
    expect(limits.zeroBelow(5.4, 5.4, 28, 25)).toBeNull();
    // A first drawing whose points take the upper half of their room only: they would fit a zero in its middle.
    const shares = [4.545, 0, 2.273].map((below) => Math.round((1 - below / limits.zeroBelow(0, 150, 100, 150)!) * 100) / 100);
    expect(shares).toEqual([0.95, 1, 0.98]);
  });

  it('every host wording in thousands states the number it stands for (RC-11)', () => {
    const off = cases.flatMap((v) => {
      const p = (v.steps[0] as unknown as { properties: { values: unknown[]; texts?: unknown[] } }).properties;
      return (p.texts ?? []).flatMap((row, i) => {
        const values = p.values[i];
        if (!Array.isArray(row) || !Array.isArray(values) || !values.every((n) => typeof n === 'number')) return [];
        // The entry past the last part is the wording of the total.
        const numbers = [...(values as number[]), (values as number[]).reduce((a, b) => a + b, 0)];
        return row.flatMap((text, part) => (/^[\d.]+k$/.test(text) && Math.round(parseFloat(text) * 1000) !== numbers[part]
          ? [`${short(v.id)} ${text} for ${numbers[part]}`] : []));
      });
    });
    expect(off).toEqual([]);
  });

  it('the table of rules names every rule from RC-12 to RC-20, and only cases that exist', () => {
    const table = contract.slice(contract.indexOf('## Rules and cases'), contract.indexOf('## Running them'));
    const rows = table.split('\n').filter((line) => /^\| RC-\d+ /.test(line))
      .map((line) => line.split('|').map((cell) => cell.trim()));
    expect([...new Set(rows.map((row) => row[1]))]).toEqual([12, 13, 14, 15, 16, 17, 18, 19, 20].map((n) => `RC-${n}`));
    for (const [, rule, clause, where] of rows) {
      const named = [...where.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
      expect(named.length > 0 || where.startsWith('Not graded: '), `${rule} ${clause}`).toBe(true);
      expect(named.filter((name) => !cases.some((v) => short(v.id) === name)), `${rule} ${clause}`).toEqual([]);
    }
    const both = contract.slice(contract.indexOf('## The rules before RC-12'), contract.indexOf('## Running them'));
    expect(cases.map((v) => short(v.id)).filter((name) => !both.includes(`\`${name}\``))).toEqual([]);
  });

  it('the table of the rules before RC-12 names every one of them, and only cases that exist', () => {
    const table = contract.slice(contract.indexOf('## The rules before RC-12'), contract.indexOf('## Rules and cases'));
    const rows = table.split('\n').filter((line) => /^\| RC-\d+ /.test(line))
      .map((line) => line.split('|').map((cell) => cell.trim()));
    expect([...new Set(rows.map((row) => row[1]))]).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((n) => `RC-${n}`));
    for (const [, rule, clause, where = ''] of rows) {
      if (where.startsWith('Not graded: ')) continue;
      const named = [...where.matchAll(/`([^`]+)`/g)].map((m) => m[1]!);
      expect(named.length, `${rule} ${clause}`).toBeGreaterThan(0);
      expect(named.filter((name) => !cases.some((v) => short(v.id) === name)), `${rule} ${clause}`).toEqual([]);
    }
  });

  it.each(rightKinds)('a right part built another way passes every case: %s', (kind) => {
    expect(cases.flatMap((v) => broken(v, runVector(v, undefined, kind)).map((key) => `${short(v.id)} ${key}`))).toEqual([]);
  });

  it('an identifier that differs between two builds counts where it holds the count in both, not in one by chance', () => {
    const count = { used: 40095, of: 70154 };
    const [first, second] = identifiers(count, 'joins the hidden partial count to an end that changes')!;
    expect(first).not.toBe(second);
    expect([holds(first, '70154'), holds(second, '70154')]).toEqual([true, true]);
    const [by, then] = identifiers(count, undefined, 'an identifier drawn at random that holds a count by chance in one build')!;
    expect([holds(by, '70154'), holds(then, '70154'), holds(by, '40095'), holds(then, '40095')]).toEqual([true, false, true, false]);
  });

  const lengthCases = cases.filter((v) => v.observeVia.includes('partLengths'));

  it('a notice on a stack longer by less than a pixel passes', () => {
    const v = cases.find((one) => short(one.id) === 'a-record-too-short-for-its-marks')!;
    expect(broken(v, runVector(v, undefined, undefined, { plot: 170000 }))).not.toContain('longerSaid');
  });

  it.each([100, 1600, 1750, 4000, 10000])('a record drawn longer without a word fails on a plot of %i px', (plot) => {
    const v = cases.find((one) => short(one.id) === 'a-record-too-short-for-its-marks')!;
    expect(broken(v, runVector(v, undefined, undefined, { plot }))).not.toContain('longerSaid');
    expect(broken(v, runVector(v, 'does not say that a record is drawn longer', undefined, { plot }))).toContain('longerSaid');
  });

  it.each([30, 40, 60, 100, 200, 400])('a right part passes every length on a plot of %i px', (plot) => {
    const got = cases.filter((v) => v.observeVia.includes('lengths'))
      .flatMap((v) => broken(v, runVector(v, undefined, undefined, { plot })).filter((key) => key === 'lengths')
        .map(() => short(v.id)));
    expect(got).toEqual([]);
  });

  const scaleCases = cases.filter((v) => v.observeVia.includes('scaleKept'));
  const scaleFaults = [
    'takes the longest record from the raw lists', 'counts a wholly hidden record in the sums and scale',
    'keeps room on the scale for a hidden number', 'draws no stack beside a hidden record',
  ] as const;

  it('the drawn longest stack is kept by a right part and not by a wrong scale, on every plot from 30 to 400 px', () => {
    const off: string[] = [];
    for (let plot = 30; plot <= 400; plot += 1) {
      for (const kind of [undefined, 'marks on whole pixels'] as const) {
        for (const v of scaleCases) {
          if (runVector(v, undefined, kind, { plot }).scaleKept !== true) off.push(`right ${short(v.id)} ${plot} ${kind}`);
          for (const words of scaleFaults) {
            const line = lines.find((one) => one.words === words)!;
            if (!line.where.includes(short(v.id))) continue;
            if (runVector(v, words, kind, { plot }).scaleKept !== false) off.push(`${words} ${short(v.id)} ${plot} ${kind}`);
          }
        }
      }
    }
    expect(scaleCases.length).toBeGreaterThan(0);
    expect(off).toEqual([]);
  });

  // A plot of 100.3 px and 1.0000076 px are what a browser's own rounding gives for "exactly one pixel".
  it.each([100, 100.3])('one CSS pixel between the longest stacks is kept and more is not, on a plot of %s px', (plot) => {
    const kept = (shorter: number) => scaleCases.map((v) => runVector(v, undefined, undefined, { plot, shorter }).scaleKept);
    for (const near of [0.98, 1, 1.0000076, -0.98, -1, -1.0000076]) {
      expect(kept(near), String(near)).toEqual(scaleCases.map(() => true));
    }
    for (const near of [1.004, -1.004]) expect(kept(near), String(near)).toEqual(scaleCases.map(() => true));
    for (const far of [1.006, -1.006, 1.02, -1.02]) expect(kept(far), String(far)).toEqual(scaleCases.map(() => false));
  });

  // Each limit of the contract: just below it, at it and just above it, so a narrower and a wider one both fail here.
  const tried = (values: number[], grade: (value: number) => boolean) => values.map(grade);

  it('two stacks differ by half a hundredth over one pixel or less to be as long', () => {
    expect(tried([0.99, 1, 1.004, 1.006, 1.01], (px) => limits.asLong(100, 100 - px))).toEqual([true, true, true, false, false]);
  });

  it('a length is as expected within 0.015 of the longest', () => {
    // A plot so tall that a pixel is nothing beside 0.015.
    const near = (off: number) => limits.lengthAsDue(0.5 + off, 0.5, 100000);
    expect(tried([0.0149, 0.015, -0.015, 0.0151, -0.0151], near)).toEqual([true, true, true, false, false]);
    // Rounded to a millionth and no coarser.
    expect(tried([0.0150004, 0.0150006], near)).toEqual([true, false]);
  });

  it('a mark drawn to scale is too small to be seen on every plot under 900 px', () => {
    const line = lines.find((one) => one.words === 'draws marks to scale however small')!;
    expect(line.where.length).toBeGreaterThan(0);
    const seen: string[] = [];
    for (const name of line.where) {
      const v = cases.find((one) => short(one.id) === name)!;
      for (let plot = 30; plot < 900; plot += 1) {
        if (runVector(v, 'draws marks to scale however small', undefined, { plot }).marksSeen !== false) seen.push(`${name} ${plot}`);
      }
    }
    expect(seen).toEqual([]);
  });

  it.each([30, 100, 400])('a hole that takes a small mark below 2 CSS pixels is seen, on a plot of %i px', (plot) => {
    const v = cases.find((one) => short(one.id) === 'a-very-small-part-is-seen-and-signed-or-named')!;
    expect(runVector(v, undefined, undefined, { plot }).marksSeen).toBe(true);
    expect(runVector(v, undefined, undefined, { plot, hole: 10 }).marksSeen).toBe(false);
  });

  it('a hole comes out of no first mark: a small mark that stands alone keeps its length', () => {
    const v = cases.find((one) => short(one.id) === 'a-very-small-part-is-seen-and-signed-or-named')!;
    const step = v.steps[0] as unknown as { attributes: object };
    // Two records of one mark each, the second a very small one.
    const properties = { labels: ['large', 'small'], partLabels: ['one', 'two'], values: [[1000, 0], [0, 1]] };
    const alone = { ...v, steps: [{ ...v.steps[0], attributes: step.attributes, properties }], expect: {} } as typeof v;
    const drawn = runVector(alone, undefined, undefined, { plot: 100, hole: 10 });
    expect(drawn.marks).toEqual([[0], [1]]);
    expect(drawn.marksSeen).toBe(true);
  });

  it('a very small later mark is as long in `partLengths` as `marksSeen` takes it to be', () => {
    const v = cases.find((one) => short(one.id) === 'a-very-small-part-is-seen-and-signed-or-named')!;
    const properties = { labels: ['one'], partLabels: ['large', 'small'], values: [[999, 1]] };
    const pair = { ...v, steps: [{ ...v.steps[0], properties }], expect: {} } as typeof v;
    // On a plot of 100 px the small mark is 2 px long, not the 0.1 px of its value, and the large one gives up that room:
    // the marks together are as long as the stack.
    expect(runVector(pair, undefined, undefined, { plot: 100 }).partLengths).toEqual([[0.98, 0.02]]);
    expect(runVector(pair, 'draws marks to scale however small', undefined, { plot: 100 }).partLengths).toEqual([[1, 0]]);
  });

  it('a length is as expected less than one CSS pixel from it', () => {
    // A plot so low that 0.015 is a third of a pixel.
    const near = (px: number) => limits.lengthAsDue(0.5 + px / 20, 0.5, 20);
    expect(tried([0.99, 0.994, -0.99, 0.996, 1, -1, 1.02], near)).toEqual([true, true, true, false, false, false, false]);
  });

  it.each([100, 1000])('a part length may be off by 0.005 and one CSS pixel together, on a plot of %i px', (plot) => {
    const near = (over: number) => limits.partAsDue(0.3 + (0.005 * plot + 1 + over) / plot, 0.3, plot);
    expect(tried([-0.01, 0, 0.004, 0.006, 0.02], near)).toEqual([true, true, true, false, false]);
  });

  it('a gap counts half with each mark up to 2 CSS pixels and no more', () => {
    expect([1.99, 2, 2.01, 5].map(limits.halfGap)).toEqual([0.995, 1, 1, 1]);
  });

  it('a mark is seen from 2 CSS pixels', () => {
    expect(tried([1.98, 1.994, 1.996, 2, 2.01], limits.markSeen)).toEqual([false, false, true, true, true]);
  });

  it('a record drawn longer by more than one CSS pixel must be said so, and one that is not longer must not be', () => {
    const unsaid = (px: number) => limits.longerRight(50 + px, 50, false);
    expect(tried([0.99, 1, 1.004, 1.006, 1.02], unsaid)).toEqual([true, true, true, false, false]);
    const said = (px: number) => limits.longerRight(50 + px, 50, true);
    expect(tried([-1, 0, 0.004, 0.006, 0.01, 1.02], said)).toEqual([false, false, false, true, true, true]);
  });

  it('a page with no layout cannot tell whether the scale is kept, and does not pass', () => {
    for (const v of scaleCases) {
      expect(runVector(v, undefined, undefined, { plot: 0 }).scaleKept, short(v.id)).toBeNull();
      expect(broken(v, runVector(v, undefined, undefined, { plot: 0 })), short(v.id)).toContain('scaleKept');
    }
  });

  it.each(['heightsBefore', 'shares'])('a page with no layout cannot tell %s, and does not pass', (key) => {
    const asked = cases.filter((v) => v.observeVia.includes(key));
    expect(asked.length).toBeGreaterThan(0);
    for (const v of asked) {
      const got = runVector(v, undefined, undefined, { plot: 0 });
      expect(got[key], short(v.id)).toBeNull();
      expect(broken(v, got), short(v.id)).toContain(key);
    }
  });

  it.each([30, 60, 100, 118])('a right part with a gap between marks passes the part lengths on a plot of %i px', (plot) => {
    expect(lengthCases.length).toBeGreaterThan(0);
    expect(lengthCases.flatMap((v) => broken(v, runVector(v, undefined, 'a gap between marks', { plot })))).toEqual([]);
  });

  it.each([30, 60, 100, 118])('a hole of 10 px before a later mark fails the part lengths on a plot of %i px', (plot) => {
    for (const v of lengthCases) {
      expect(broken(v, runVector(v, undefined, undefined, { plot, hole: 10 })), short(v.id)).toContain('partLengths');
    }
  });

  it.each(cases.map((v) => [short(v.id), v] as const))('running %s twice gives the same result and leaves the case as it was', (_, v) => {
    const before = JSON.stringify(v);
    const first = runVector(v);
    expect(runVector(v)).toEqual(first);
    expect(JSON.stringify(v)).toBe(before);
  });

  it.each(cases.map((v) => [short(v.id), v] as const))('a right part passes %s', (_, v) => {
    expect(broken(v, runVector(v))).toEqual([]);
  });

  it('every faulty sample has a line, and every line a faulty sample', () => {
    expect([...new Set(lines.map((line) => line.words))].sort()).toEqual([...samples].sort());
  });

  // On records that open, a sample has one line for each case that it fails, with exactly the keys that it fails there.
  const linkCases = cases.filter((v) => v.id.startsWith('record-chart/link/'));

  it.each(samples)('fails on records that open exactly the cases and keys of its lines: %s', (words) => {
    const due = lines.filter((line) => line.words === words && line.where.some((name) => name?.includes('link/')))
      .map((line) => [line.where.join(' '), [...line.keys].sort()]);
    const got = linkCases.flatMap((v) => {
      const keys = broken(v, runVector(v, words));
      return keys.length ? [[short(v.id), keys.sort()]] : [];
    });
    expect(got.sort()).toEqual(due.sort());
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
