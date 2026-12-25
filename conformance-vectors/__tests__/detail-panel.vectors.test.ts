import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { detailPanelSuite } from '../detail-panel.vectors.js';
import { earlierSamples, LINKS, runVector, samples, type Addresses, type Kind } from './detail-panel.fixture.js';

const short = (id: string) => id.replace('detail-panel/', '');
/** The cases with a third part in their name; the model reaches no others. */
const cases = detailPanelSuite.vectors.filter((v) => /^detail-panel\/[a-z]+\/[a-z-]+\/[a-z-]+$/.test(v.id));
const keysOf = (v: (typeof cases)[number]) => v.observeVia;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The keys of the case that do not come out as expected. */
function broken(v: (typeof cases)[number], got: Record<string, unknown>) {
  return [
    ...(got.failed === true ? ['failed'] : []),
    ...keysOf(v).filter((key) => !same(got[key], (v.expect as Record<string, unknown>)[key])),
  ];
}

const contractPath = join(dirname(fileURLToPath(import.meta.url)), '../detail-panel-harness-contract.md');
const contract = readFileSync(contractPath, 'utf8');
const lines = contract
  .slice(contract.indexOf('### The cases of DP-7 and DP-9'), contract.indexOf('### Where a right part may differ'))
  .split('\n')
  .filter((line) => line.startsWith('| ') && !line.startsWith('| Faulty'))
  .map((line) => {
    const [, words, where, keys] = line.split(/(?<!\\)\|/).map((cell) => cell.trim());
    const quoted = (cell: string) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
    return { words, where: quoted(where), keys: quoted(keys) };
  });

describe('detail panel cases on the model', () => {
  it('counts', () => {
    expect(cases).toHaveLength(286);
    expect(new Set(detailPanelSuite.vectors.map((v) => v.id)).size).toBe(detailPanelSuite.vectors.length);
  });

  it.each(cases.map((v) => [short(v.id), v] as const))('a right part passes %s', (_, v) => {
    const got = runVector(v);
    expect(got).not.toBe('not-run');
    expect(broken(v, got as Record<string, unknown>)).toEqual([]);
  });

  const kinds: Array<[string, Kind, RegExp | null]> = [
    ['reads ahead', { readsAhead: true }, /^loading\/(failure-and-retry|late-answer-cannot-replace-current)\/|^loading\/title-and-status\/(while-loading|read|failed)$|^api\/load-lifecycle\/(answer-|a-|none|abort-)|^api\/styling-contract\/pieces-(while-loading|after-a-failure)$|^shared\/plain-parts-and-record-rules\/(targets|contrast)-after-a-failure$|\/(name-while-loading|narrow-after-a-failure)$/],
    ['asks with the browser box', { browserBox: true }, /^unsaved\/restore-before-confirmation\/back(-after-a-link)?$/],
    ['builds no drag', { noDrag: true }, /^closing\/drag\//],
    ['was on no device', { noDevice: true }, /\/to-the-(record-before|list|list-leaves-no-step|record-before-adds-no-step)$|\/on-screen-keyboard$/],
    ['keeps what is shown on a Forward', { forwardStays: true }, null],
    ['puts the list under a shared record', { listUnderShared: true }, null],
    ['gets no focus from a click', { clickGivesNoFocus: true }, null],
    ['makes no touch gestures', { noTouch: true }, /^gestures\/control-handle-and-edges\/(sheet-from-the-left-edge|sheet-from-the-right-edge|drawer-from-the-bottom-edge)$/],
    ['has other widths of its own', { otherOwnWidths: true }, null],
    ['reads the next record ahead', { readsNextAhead: true }, /^api\/load-lifecycle\/abort-every-older-read$/],
    ['has own widths below the widths of the rule page', { ownWidths: { pane: 800, drawer: 500 } }, null],
  ];
  it.each(kinds)('a right part that %s fails nothing', (_, kind, notRun) => {
    const skipped: string[] = [];
    const missed: Array<[string, string[]]> = [];
    for (const v of cases) {
      const got = runVector(v, undefined, kind);
      if (got === 'not-run') skipped.push(short(v.id));
      else if (broken(v, got).length) missed.push([short(v.id), broken(v, got)]);
    }
    expect(missed).toEqual([]);
    expect(skipped).toEqual(cases.map((v) => short(v.id)).filter((id) => notRun?.test(id)));
  });

  it.each([{ pane: 960, drawer: 959.5 }, { pane: 700.5, drawer: 700 }])(
    'a right part with fractional adjacent default widths fails nothing: $pane/$drawer', (ownWidths) => {
      const defaults = cases.filter((v) => short(v.id).includes('/no-width-given-'));
      expect(defaults).toHaveLength(4);
      const invalid = cases.filter((v) => /-width-that-is-no-length-(at|under)-the-own-width$/.test(v.id));
      expect(invalid).toHaveLength(4);
      for (const v of [...defaults, ...invalid]) {
        const got = runVector(v, undefined, { ownWidths });
        expect(got).not.toBe('not-run');
        expect(broken(v, got as Record<string, unknown>), v.id).toEqual([]);
      }
    },
  );

  it.each(['keepIgnored', 'closeControlGone'] as const)(
    'second close without a panel or Close control fails despite matching final keys: %s', (fault) => {
      const source = cases.find((v) => short(v.id) === 'unsaved/navigation-outcomes/close-keep-then-discard')!;
      // Keep through the first answer; the next Close must be skipped when its target is absent.
      const steps = (source.steps as Array<{ do: string }>).slice(0, 5);
      const before = runVector({ ...source, steps }, fault) as Record<string, unknown>;
      expect(before.failed).toBe(false);
      const record = fault === 'keepIgnored' ? null : '2';
      expect(before).toMatchObject({ shown: record, addressRecord: record, asked: 1 });
      const expectKeys = { shown: record, addressRecord: record, asked: 1, filterInList: 'after' };
      const v = { ...source, steps: [...steps, { do: 'close', with: 'Close' }, { do: 'type', into: 'filter', text: 'after' }],
        expect: expectKeys, observeVia: Object.keys(expectKeys) };
      const got = runVector(v, fault) as Record<string, unknown>;
      expect(got).toMatchObject(expectKeys);
      expect(got.failed).toBe(true);
      expect(broken(v, got)).toEqual(['failed']);
    },
  );

  it('the model sees only the pieces there are: with no link followed, no control for the record before', () => {
    const source = cases.find((v) => short(v.id) === 'api/styling-contract/pieces-after-a-link')!;
    const steps = (source.steps as Array<{ do: string }>).filter((step) => step.do !== 'follow');
    expect(broken(source, runVector({ ...source, steps }) as Record<string, unknown>)).toEqual(['pieces']);
  });

  it('a part that reads ahead and gives up only the first of two reads has failed, and is not excused', () => {
    const v = cases.find((one) => short(one.id) === 'api/load-lifecycle/abort-every-older-read')!;
    const got = runVector(v, 'abortsFirstOnly', { readsNextAhead: true });
    expect(got).not.toBe('not-run');
    expect(broken(v, got as Record<string, unknown>)).toContain('abortedReads');
  });

  it('every faulty sample has a line, and every line a faulty sample', () => {
    expect([...new Set(lines.map((line) => line.words))].sort()).toEqual(Object.keys(samples).sort());
  });

  it.each(lines.map((line) => [line.words, line] as const))('%s breaks its keys in each case of its line', (words, line) => {
    expect(line.where.length).toBeGreaterThan(0);
    for (const name of line.where) {
      const v = cases.find((one) => short(one.id) === name);
      expect(v, name).toBeDefined();
      const due = line.keys.filter((key) => keysOf(v!).includes(key));
      const got = runVector(v!, samples[words]);
      expect(got, name).not.toBe('not-run');
      const wrong = broken(v!, got as Record<string, unknown>);
      expect(due.length, name).toBeGreaterThan(0);
      expect([name, due.filter((key) => !wrong.includes(key))]).toEqual([name, []]);
    }
  });

  /** The rows of "Where a right part may differ": the keys that break in place of those of the line. */
  const differs = contract
    .slice(contract.indexOf('### Where a right part may differ'), contract.indexOf('## Words: for a reader'))
    .split('\n')
    .filter((line) => line.startsWith('| `'))
    .map((line) => {
      const [, way, words, where, instead, keys] = line.split('|').map((cell) => cell.trim());
      const quoted = (cell: string) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
      return { way: quoted(way)[0], words, where: quoted(where)[0], instead: instead === 'the same' ? null : instead, keys: quoted(keys) };
    });

  /** The first table of faulty samples: one case to a line. */
  const earlier = contract
    .slice(contract.indexOf('## A faulty sample for each case'), contract.indexOf('### The cases of DP-7 and DP-9'))
    .split('\n')
    .filter((line) => line.startsWith('| ') && !line.startsWith('| Rules'))
    .map((line) => {
      const [, , where, words, keys] = line.split('|').map((cell) => cell.trim());
      return { where: where.replace(/`/g, ''), words, keys: [...keys.matchAll(/`([^`]+)`/g)].map((m) => m[1]) };
    });
  const older = (name: string) => detailPanelSuite.vectors.find((one) => short(one.id) === name)!;

  it('every line of the first table has a faulty sample', () => {
    expect(earlier.length).toBeGreaterThan(0);
    for (const line of earlier) {
      expect(older(line.where), line.where).toBeDefined();
      expect(earlierSamples[line.words], line.words).toBeDefined();
    }
  });

  it.each(kinds)('the cases of the first table hold, and their samples fail them, in a right part that %s', (_, kind) => {
    const left: string[] = [];
    for (const line of earlier) {
      const v = older(line.where);
      const right = runVector(v, undefined, kind);
      if (right === 'not-run') continue;
      if (broken(v, right).length) left.push(`a right part fails ${line.where}: ${broken(v, right).join(' ')}`);
      const row = differs.find((one) => one.way in kind && one.words === line.words && one.where === line.where);
      const sample = runVector(v, earlierSamples[line.words], kind);
      if (sample === 'not-run') continue;
      if (!row?.instead) {
        const missed = line.keys.filter((key) => !broken(v, sample).includes(key));
        if (!line.keys.length || missed.length) left.push(`${line.words} | ${line.where} | ${missed.join(' ')}`);
        continue;
      }
      // The line's sample is no fault this way, and the row's own one is.
      if (broken(v, sample).length) left.push(`named as no fault, and fails: ${line.words} | ${line.where}`);
      const own = runVector(v, earlierSamples[row.instead], kind);
      const missed = own === 'not-run' ? row.keys : row.keys.filter((key) => !broken(v, own).includes(key));
      if (!row.keys.length || missed.length) left.push(`${row.instead} | ${line.where} | ${missed.join(' ')}`);
    }
    expect(left).toEqual([]);
  });

  it('every key of every case of the first table is broken by a line of its own', () => {
    const names = [...new Set(earlier.map((line) => line.where))];
    const left = names.flatMap((name) => keysOf(older(name))
      .filter((key) => !earlier.some((line) => line.where === name && line.keys.includes(key)))
      .map((key) => `${name} ${key}`));
    // A case that no line names is a case that no sample has to fail.
    const unnamed = detailPanelSuite.vectors.filter((v) => !cases.includes(v) && !names.includes(short(v.id)));
    expect([...left, ...unnamed.map((v) => short(v.id))]).toEqual([]);
  });

  it('every row of the differences belongs to a line', () => {
    expect(differs.length).toBeGreaterThan(0);
    for (const row of differs) {
      expect(kinds.some(([, kind]) => row.way in kind), row.way).toBe(true);
      const known = [...earlier, ...lines.flatMap((line) => line.where.map((where) => ({ words: line.words, where })))];
      expect(known.some((line) => line.words === row.words && line.where === row.where), row.words).toBe(true);
    }
  });

  it.each(kinds)('each faulty sample breaks its keys, also in a right part that %s', (_, kind) => {
    const left: string[] = [];
    for (const line of lines) {
      for (const name of line.where) {
        const v = cases.find((one) => short(one.id) === name)!;
        const got = runVector(v, samples[line.words], kind);
        if (got === 'not-run') continue;
        const row = differs.find((one) => one.way in kind && one.words === line.words && one.where === name);
        const wrong = broken(v, got);
        const due = (row?.keys ?? line.keys).filter((key) => keysOf(v).includes(key));
        const missed = due.filter((key) => !wrong.includes(key));
        if (!due.length || missed.length) left.push(`${line.words} | ${name} | ${missed.join(' ')}`);
      }
    }
    expect(left).toEqual([]);
  });

  it('the model reads the addresses of the link cases as the contract gives them', () => {
    const table = contract.slice(contract.indexOf('| Id | Trail `Jobs`'), contract.indexOf('**For the cases of the element'));
    const value = (cell: string) => (cell === 'empty' ? '' : cell.replace(/`/g, '').replace('{tab}', '\t'));
    const given = Object.fromEntries(table.split('\n').filter((line) => line.startsWith('| `')).map((line) => {
      const [, id, jobs, orders, page] = line.split('|').map((cell) => cell.trim());
      const entries: Addresses['trail'] = [['Jobs', value(jobs)]];
      if (orders !== '-') entries.push(orders === 'none' ? ['Orders'] : ['Orders', value(orders)]);
      return [value(id), page === '-' ? { trail: entries } : { trail: entries, page: value(page) }];
    }));
    expect(given).toEqual(LINKS);
  });

  it.each(cases.filter((v) =>
    /^detail-panel\/links\/other-schemes-and-disguised-spellings\/(data|vbscript|mail|mixed-case|tab-split)$/.test(v.id)
    || /^detail-panel\/links\/address-with-password\/(password|name-only)$/.test(v.id),
  ))('a drawn unsafe address remains ineligible to open: $id', (v) => {
    for (const fault of ['trailDrawn', 'pageDrawn'] as const) {
      const got = runVector(v, fault);
      expect(got).toMatchObject({ unsafeLinks: 1, saysNotAllowed: 1, opened: false });
    }
  });

  it('no case of history asks for a count of steps after going back', () => {
    const asksAfterBack = cases.filter((v) => keysOf(v).includes('stepsAdded')
      && (v.steps as Array<{ do: string }>).some((step) => /^(back|panel-back|dismiss)$/.test(step.do)))
      .map((v) => short(v.id))
      .filter((id) => !id.startsWith('unsaved/'));
    expect(asksAfterBack).toEqual([]);
  });

  it('every key of every case is broken by a line of its own', () => {
    const left = cases.flatMap((v) => keysOf(v)
      .filter((key) => !lines.some((line) => line.where.includes(short(v.id)) && line.keys.includes(key)))
      .map((key) => `${short(v.id)} ${key}`));
    expect(left).toEqual([]);
  });
});
