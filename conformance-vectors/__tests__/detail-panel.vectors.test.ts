import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { detailPanelSuite, judgeDetailPanel } from '../detail-panel.vectors.js';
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
    expect(cases).toHaveLength(293);
    expect(new Set(detailPanelSuite.vectors.map((v) => v.id)).size).toBe(detailPanelSuite.vectors.length);
  });

  it.each(cases.map((v) => [short(v.id), v] as const))('a right part passes %s', (_, v) => {
    const got = runVector(v);
    expect(got).not.toBe('not-run');
    expect(broken(v, got as Record<string, unknown>)).toEqual([]);
  });

  const kinds: Array<[string, Kind, RegExp | null]> = [
    ['reads ahead', { readsAhead: true }, /^loading\/(failure-and-retry|late-answer-cannot-replace-current)\/|^loading\/title-and-status\/(while-loading|read|failed)$|^api\/load-lifecycle\/(answer-|a-|none|abort-)|^api\/styling-contract\/pieces-(while-loading|after-a-failure)$|^shared\/plain-parts-and-record-rules\/(targets|contrast)-after-a-failure$|\/(name-while-loading(-in-a-pane)?|narrow-after-a-failure|chosen-again-is-read-again)$/],
    ['reads every row when the page opens, and again when chosen', { readsAllRows: true }, null],
    ['asks with the browser box', { browserBox: true }, /^unsaved\/restore-before-confirmation\/back(-after-a-link)?$/],
    ['builds no drag', { noDrag: true }, /^closing\/drag\//],
    ['was on no device', { noDevice: true }, /\/to-the-(record-before|list|list-leaves-no-step|record-before-adds-no-step)$|\/on-screen-keyboard$/],
    ['keeps what is shown on a Forward', { forwardStays: true }, null],
    ['puts the list under a shared record', { listUnderShared: true }, null],
    ['gets no focus from a click', { clickGivesNoFocus: true }, null],
    ['makes no touch gestures', { noTouch: true }, /^gestures\/control-handle-and-edges\/(sheet-from-the-left-edge|sheet-from-the-right-edge|drawer-from-the-bottom-edge)$/],
    ['has other widths of its own', { otherOwnWidths: true }, null],
    ['reads the next record ahead', { readsNextAhead: true }, /^api\/load-lifecycle\/abort-on-the-row-before$/],
    ['reads the records on both sides ahead', { readsNeighbours: true },
      /^api\/load-lifecycle\/abort-(back-and-forth|on-the-row-before)$/],
    ['reads the next record once the shown one has come', { readsNextAhead: true, aheadOnceCome: true },
      /^api\/load-lifecycle\/abort-on-the-row-before$/],
    ['reads both sides once the shown one has come', { readsNeighbours: true, aheadOnceCome: true },
      /^api\/load-lifecycle\/abort-(back-and-forth|on-the-row-before)$/],
    ['reads three on each side and shows each answer once', { readsThreeBeside: true },
      /^api\/load-lifecycle\/(chosen-again-is-read-again|abort-back-and-forth|abort-on-the-row-before)$/],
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

  it('a part that reads ahead and never reads another record again has failed, and is not excused', () => {
    const v = cases.find((one) => short(one.id) === 'api/load-lifecycle/abort-every-older-read')!;
    const got = runVector(v, 'readsOnce', { readsNextAhead: true });
    expect(got).not.toBe('not-run');
    expect(broken(v, got as Record<string, unknown>)).toContain('readAnew');
  });

  it.each([
    ['one that reading ahead began', { readsNextAhead: true }, ['1', '2'], '2'],
    ['one that the record\'s own choice began', { readsNeighbours: true }, ['1', '2', '1'], '1'],
  ] as const)('a read still under way that the part shares counts, and one it gives up does not: %s', (_, kind, rows, last) => {
    const source = cases.find((one) => short(one.id) === 'api/load-lifecycle/abort-every-older-read')!;
    const steps = [...(source.steps as Array<{ do: string }>).slice(0, 2), ...rows.map((row) => ({ do: 'choose', row, with: 'click' }))];
    const expectKeys = { readAnew: [last], liveReads: [last] };
    const v = { ...source, steps, expect: expectKeys, observeVia: Object.keys(expectKeys) };
    expect(broken(v, runVector(v, undefined, kind) as Record<string, unknown>)).toEqual([]);
    expect(broken(v, runVector(v, 'takenGivenUp', kind) as Record<string, unknown>)).toEqual(['readAnew', 'liveReads']);
  });

  it('a read made before reload() is not the read it asks for', () => {
    const v = cases.find((one) => short(one.id) === 'api/methods-and-row-refresh/reload')!;
    for (const kind of [{}, { readsAhead: true }, { readsAllRows: true }]) {
      expect(broken(v, runVector(v, undefined, kind) as Record<string, unknown>)).toEqual([]);
      expect(broken(v, runVector(v, 'reloadDead', kind) as Record<string, unknown>)).toEqual(['readAnew', 'saysFailed']);
    }
  });

  it.each([['reads nothing ahead', {}], ['reads both neighbours ahead', { readsNeighbours: true }]] as const)(
    'a read under way before reload() does not serve it, in a part that %s', (_, kind) => {
      const source = cases.find((one) => short(one.id) === 'api/methods-and-row-refresh/reload')!;
      const [render, choose] = source.steps as Array<{ do: string }>;
      const steps = [render, { do: 'reading', with: 'held' }, choose, { do: 'call', call: 'reload' }];
      const expectKeys = { readAnew: ['2'], liveReads: ['2'] };
      const v = { ...source, steps, expect: expectKeys, observeVia: Object.keys(expectKeys) };
      expect(broken(v, runVector(v, undefined, kind) as Record<string, unknown>)).toEqual([]);
      expect(broken(v, runVector(v, 'reloadShares', kind) as Record<string, unknown>)).toEqual(['readAnew']);
    });

  it.each([['nothing ahead', {}], ['the next one', { readsNextAhead: true }], ['both neighbours', { readsNeighbours: true }],
    ['three on each side', { readsThreeBeside: true }]] as const)(
    'reads left running in the middle of the walk are seen, in a part that reads %s', (_, kind) => {
      const v = cases.find((one) => short(one.id) === 'api/load-lifecycle/abort-after-a-row-beside')!;
      expect(broken(v, runVector(v, 'keepsMiddleReads', kind) as Record<string, unknown>)).toEqual(['abortedReads']);
    });

  it('does not pass a part that read every row at page open on the two cases that cannot grade it', () => {
    const kind = { readsAllRows: true };
    for (const name of ['abort-back-and-forth', 'abort-on-the-row-before', 'abort-after-a-row-beside']) {
      const v = cases.find((one) => short(one.id) === `api/load-lifecycle/${name}`)!;
      const got = runVector(v, undefined, kind) as Record<string, unknown>;
      const notGraded = name !== 'abort-after-a-row-beside';
      // The observations are as expected, and that does not pass the two cases.
      expect(judgeDetailPanel(v, got, { readEveryRowAtOpen: true }))
        .toEqual({ id: v.id, passed: !notGraded, wrong: [], notGraded });
      expect(judgeDetailPanel(v, got, { readEveryRowAtOpen: false }).passed).toBe(true);
    }
  });

  it('a right part asks about unsaved text when the platform closes, and does not lose it', () => {
    const source = cases.find((one) => short(one.id) === 'closing/platform-back-versus-escape/to-the-list')!;
    const steps = [...(source.steps as Array<{ do: string }>).slice(0, 2), { do: 'type', into: 'note', text: 'new words' },
      { do: 'dismiss', by: 'platform-back' }];
    expect(runVector({ ...source, steps })).toMatchObject({ asked: 1, asking: true, shown: '2', noteText: 'new words' });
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
      // A sample is never excused where the right part is run.
      if (sample === 'not-run') { left.push(`not run: ${line.words} | ${line.where}`); continue; }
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

  it.each(kinds)('each faulty sample breaks its keys, also in a right part that %s', (_, kind, notRun) => {
    const left: string[] = [];
    for (const line of lines) {
      for (const name of line.where) {
        const v = cases.find((one) => short(one.id) === name)!;
        const got = runVector(v, samples[line.words], kind);
        if (got === 'not-run') {
          if (!notRun?.test(name)) left.push(`not run: ${line.words} | ${name}`);
          continue;
        }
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

  describe('coverage of the rule page', () => {
    type Promised = { text?: string; rule?: string; cases?: string[]; notTested?: string; notAPromise?: string;
      see?: string[]; notGraded?: string; needs?: string };
    const here = dirname(fileURLToPath(import.meta.url));
    const map: { page: Array<{ block: string; promises: Promised[] }>; shared: Promised[] } =
      JSON.parse(readFileSync(join(here, '../detail-panel.coverage.json'), 'utf8'));
    const rulePage = readFileSync(join(here, '../../src/_includes/block-descriptions/master-detail.njk'), 'utf8');
    /** The numbers of the record value rules, from the page that states them. */
    const recordRules = new Set([...readFileSync(join(here, '../../src/_includes/block-descriptions/record-table.njk'), 'utf8')
      .matchAll(/<li id="rv-(\d+)">/g)].map((match) => Number(match[1])));
    /** Every rule of each `RV-a to RV-b` in the words. Both ends are known rules before anything is listed. */
    const inRanges = (words: string) => [...words.matchAll(/RV-(\d+) to RV-(\d+)/g)].flatMap(([range, first, last]) => {
      const [from, to] = [Number(first), Number(last)];
      if (!(recordRules.has(from) && recordRules.has(to) && from <= to)) throw new Error(`not a range of known rules: ${range}`);
      return Array.from({ length: to - from + 1 }, (_, i) => `RV-${from + i}`);
    });
    const section = rulePage.slice(rulePage.indexOf('<h3 id="detail-panel-promise">'),
      rulePage.indexOf('<h3 id="master-detail-coordinator">'));
    const BLOCK = /<(li|p)\b[^>]*>([\s\S]*?)<\/\1>/g;
    const plain = (html: string) => {
      // Template content stays inert; the extracted text is only used in comparisons.
      const template = document.createElement('template');
      template.innerHTML = html;
      return (template.content.textContent ?? '').replace(/\s+/g, ' ').trim();
    };
    const promises = [...map.page.flatMap((block) => block.promises), ...map.shared];
    const named = (entries: Promised[]) => entries.flatMap((entry) => entry.cases ?? []);
    const all = detailPanelSuite.vectors.map((v) => short(v.id));
    /** Where to go when a check fails. */
    const at = (entry: string) => `detail-panel.coverage.json, ${entry}`;

    it.each([
      ['nested markup and whitespace', '<p> Reader <strong>always</strong>\n gets words. </p>', 'Reader always gets words.'],
      ['a quoted greater-than sign', '<span title="one > zero">Reader</span>', 'Reader'],
      ['an unfinished tag', '<span>Reader</span><span', 'Reader'],
      ['a comment containing a greater-than sign', '<!-- omitted > words -->Reader', 'Reader'],
      ['character references', '<p>Reader &amp; writer &#60;example&#62;</p>', 'Reader & writer <example>'],
    ])('extracts the rule page text with %s', (_, html, text) => {
      expect(plain(html)).toBe(text);
    });

    it('lists the words of the page, all of them and no others', () => {
      const blocks = [...section.matchAll(BLOCK)].map((match) => plain(match[2]));
      for (let i = 0; i < Math.max(blocks.length, map.page.length); i += 1) {
        const block = map.page[i];
        expect(block?.promises.map((entry) => entry.text).join(' '),
          at(`${block?.block ?? `no block ${i + 1}`}: the page's words differ`)).toBe(blocks[i]);
      }
      // Words outside a paragraph, a list item or these headings would be listed nowhere.
      expect([...section.matchAll(/<h3[^>]*>([\s\S]*?)<\/h3>/g)].map((match) => plain(match[1])), at('headings')).toEqual(
        ['What a reader always gets', 'On the web', 'Detail panel rules', 'Pieces, attributes, events', 'How it relates']);
      expect(plain(section.replace(BLOCK, '').replace(/<h3[\s\S]*?<\/h3>/g, '')), at('words outside the blocks')).toBe('');
    });

    it('holds no field but those the contract names', () => {
      const only = (value: object, fields: string[], where: string) =>
        expect(Object.keys(value).filter((field) => !fields.includes(field)), at(where)).toEqual([]);
      const common = ['cases', 'notTested', 'notAPromise', 'see', 'notGraded', 'needs'];
      only(map, ['about', 'page', 'shared'], 'the file');
      for (const block of map.page) {
        only(block, ['block', 'promises'], block.block);
        for (const entry of block.promises) only(entry, ['text', ...common], `${block.block}: ${entry.text}`);
      }
      for (const entry of map.shared) only(entry, ['rule', ...common], `shared: ${entry.rule}`);
    });

    it('says for each promise what tests it, or why nothing does', () => {
      const ids = [...map.page.map((block) => block.block), 'shared'];
      for (const [id, entries] of [...map.page.map((block) => [block.block, block.promises] as const),
        ['shared', map.shared] as const]) {
        for (const entry of entries) {
          const name = at(`${id}: ${entry.text ?? entry.rule}`);
          const kinds = [entry.cases, entry.notTested, entry.notAPromise, entry.see].filter((value) => value !== undefined);
          expect(kinds.length, name).toBe(1);
          expect(kinds[0]!.length, name).toBeGreaterThan(0);
          for (const other of entry.see ?? []) expect(ids.filter((one) => one !== id), name).toContain(other);
          if (entry.needs !== undefined) expect(['device', 'screen reader', 'reader'], name).toContain(entry.needs);
        }
      }
    });

    it.each(['RV-6 to RV-999999999999', 'RV-0 to RV-8', 'RV-8 to RV-6', 'RV-6 to RV-99999999999999999999'])(
      'does not expand %s', (words) => {
        expect(() => inRanges(words)).toThrow('not a range of known rules');
      });

    it('has an entry for every shared rule the page names', () => {
      const words = plain(section);
      const ranges = inRanges(words);
      expect(ranges, at('the range of rules')).not.toEqual([]);
      const shared = map.page.find((block) => block.block === 'web-2')!.promises.map((entry) => entry.text).join(' ');
      const due = [...new Set([...(shared.match(/(PP|RV)-\d+/g) ?? []), ...ranges])];
      expect(due.filter((rule) => !map.shared.some((entry) => entry.rule === rule)), at('shared: rules with no entry')).toEqual([]);
    });

    it('names only cases that exist, and every case under a promise', () => {
      expect(named(promises).filter((name) => !all.includes(name)), at('cases that do not exist')).toEqual([]);
      expect(all.filter((name) => !named(promises).includes(name)), at('cases under no promise')).toEqual([]);
    });

    it('has each case under every DP rule that the case names', () => {
      const missed = detailPanelSuite.vectors.flatMap((v) => (v.description?.match(/DP-\d+/g) ?? [])
        .filter((rule) => !named(map.page.find((block) => block.block === rule.toLowerCase())!.promises).includes(short(v.id)))
        .map((rule) => `${short(v.id)} ${rule}`));
      expect(missed, at('cases missing under a rule they name')).toEqual([]);
    });

    it('has each case under every shared rule that the case names and the list holds', () => {
      const missed = detailPanelSuite.vectors.flatMap((v) => (v.description?.match(/(PP|RV)-\d+/g) ?? [])
        .filter((rule) => map.shared.some((entry) => entry.rule === rule
          && !(entry.cases ?? []).includes(short(v.id))))
        .map((rule) => `${short(v.id)} ${rule}`));
      expect(missed, at('cases missing under a shared rule they name')).toEqual([]);
    });

    it('holds every group of the contract that is not graded', () => {
      const listed = contract.slice(contract.indexOf('## Not graded'), contract.indexOf('## Coverage'));
      const groups = [...listed.matchAll(/^- \*\*([^*]+):\*\*/gm)].map((match) => match[1]);
      expect(groups.length).toBeGreaterThan(0);
      expect([...new Set(promises.flatMap((entry) => entry.notGraded ?? []))].sort(), at('notGraded groups'))
        .toEqual([...groups].sort());
    });

    it('has a faulty sample that fails each case', () => {
      const fails = (v: (typeof cases)[number], sample: Parameters<typeof runVector>[1]) => {
        const got = runVector(v, sample);
        return got !== 'not-run' && broken(v, got).length > 0;
      };
      const without = detailPanelSuite.vectors.filter((v) => !(cases.includes(v)
        ? lines.some((line) => line.where.includes(short(v.id)) && fails(v, samples[line.words]))
        : earlier.some((line) => line.where === short(v.id) && fails(v, earlierSamples[line.words]))));
      expect(without.map((v) => short(v.id))).toEqual([]);
    });
  });
});
