import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { detailPanelSuite, judgeDetailPanel } from '../detail-panel.vectors.js';
import { earlierSamples, kindOf, LINKS, runVector, samples, type Addresses, type Kind } from './detail-panel.fixture.js';

const short = (id: string) => id.replace('detail-panel/', '');
/** The cases with a third part in their name; the model reaches no others. */
const cases = detailPanelSuite.vectors.filter((v) => /^detail-panel\/[a-z]+\/[a-z-]+\/[a-z-]+$/.test(v.id));
const keysOf = (v: (typeof cases)[number]) => v.observeVia;
/** The judgement of the case by `judgeDetailPanel`, told only what the part had read when the page opened. */
const judged = (v: (typeof cases)[number], got: Record<string, unknown> | 'not-run', kind: Kind = {}) =>
  judgeDetailPanel(v, got, { readEveryRowAtOpen: !!(kind.readsAllRows || kind.readsAhead) });
/** The keys of the case that do not come out as expected. */
const broken = (v: (typeof cases)[number], got: Record<string, unknown>, kind: Kind = {}) => judged(v, got, kind).wrong;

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
    expect(cases).toHaveLength(342);
    expect(new Set(detailPanelSuite.vectors.map((v) => v.id)).size).toBe(detailPanelSuite.vectors.length);
  });

  it.each(cases.map((v) => [short(v.id), v] as const))('a right part passes %s', (_, v) => {
    const got = runVector(v);
    expect(got).not.toBe('not-run');
    expect(broken(v, got as Record<string, unknown>)).toEqual([]);
  });

  const kinds: Array<[string, Kind, RegExp | null]> = [
    ['reads ahead', { readsAhead: true }, /^loading\/(failure-and-retry|late-answer-cannot-replace-current)\/|^loading\/title-and-status\/(while-loading|read|failed)$|^api\/load-lifecycle\/(answer-|a-|none|abort-)|^api\/styling-contract\/pieces-(while-loading|after-a-failure)$|^shared\/plain-parts-and-record-rules\/(targets|contrast)-after-a-failure$|\/(name-while-loading(-in-a-pane)?|narrow-after-a-failure)$/],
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
      /^api\/load-lifecycle\/(abort-back-and-forth|abort-on-the-row-before)$/],
    ['has own widths below the widths of the rule page', { ownWidths: { pane: 800, drawer: 500 } }, null],
    ['reads five on each side', { window: 5 },
      /^api\/load-lifecycle\/(abort-back-and-forth|abort-on-the-row-before)$/],
    ...[3, 5].map((n): [string, Kind, RegExp] => [`reads ${n} ahead and none behind`, { forward: n },
      /^api\/load-lifecycle\/abort-on-the-row-before$/]),
    ...[3, 5].map((n): [string, Kind, RegExp] => [`reads ${n} ahead the way the reader goes`, { direction: n },
      /^api\/load-lifecycle\/abort-(back-and-forth|on-the-row-before)$/]),
    ['reads the row before and the two after', { distances: [-1, 1, 2] },
      /^api\/load-lifecycle\/abort-(back-and-forth|on-the-row-before)$/],
    ['reads the fifth and second row before and the third after', { distances: [-5, -2, 3] }, null],
  ];
  const name = (id: string) => id.replace('api/load-lifecycle/', '');
  /** The cases that are not graded for a right part, by the way it reads. Any other such case fails the test. */
  const CLOSE = ['abort-back-and-forth', 'abort-on-the-row-before'];
  const NOT_GRADED: Array<[keyof Kind, unknown, string[]]> = [
    ['readsAllRows', true, CLOSE],
    ['readsAhead', true, CLOSE],
  ];
  it.each(kinds)('a right part that %s fails nothing', (_, kind, notRun) => {
    const skipped: string[] = [];
    const ungraded: string[] = [];
    const missed: Array<[string, string[]]> = [];
    for (const v of cases) {
      const got = runVector(v, undefined, kind);
      // "Not graded" goes before "not run".
      const grade = judged(v, got, kind);
      if (grade.notGraded) ungraded.push(name(short(v.id)));
      else if (got === 'not-run') skipped.push(short(v.id));
      else if (grade.wrong.length) missed.push([short(v.id), grade.wrong]);
    }
    expect(missed).toEqual([]);
    const due = NOT_GRADED.filter(([way, value]) => kind[way] === value).flatMap((row) => row[2]);
    expect(ungraded.sort()).toEqual(due.sort());
    expect(skipped).toEqual(cases.map((v) => short(v.id)).filter((id) => notRun?.test(id) && !due.includes(name(id))));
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
      expect(broken(v, runVector(v, 'keepsMiddleReads', kind) as Record<string, unknown>)).toEqual(['abortedReads', 'readsBegun']);
    });

  it('does not pass a part that read every row at page open on the two cases that cannot grade it', () => {
    const kind = { readsAllRows: true };
    for (const name of ['abort-back-and-forth', 'abort-on-the-row-before']) {
      const v = cases.find((one) => short(one.id) === `api/load-lifecycle/${name}`)!;
      const got = runVector(v, undefined, kind) as Record<string, unknown>;
      // The observations are as expected, and that does not pass the cases.
      expect(judged(v, got, kind)).toEqual({ id: v.id, passed: false, wrong: [], notGraded: true });
      expect(judged(v, got).passed).toBe(true);
    }
  });

  it('compares the walk as one list, and reports a wrong key where another cannot be asked', () => {
    const walkCase = cases.find((one) => short(one.id) === 'api/load-lifecycle/abort-after-a-row-beside')!;
    const rows = (to: number) => Array.from({ length: to }, (_, i) => String(i + 1));
    const walked = rows(24).map((id) => ({ id, shown: id, running: false }));
    const got = (abortedReads: string[]) => ({ abortedReads, liveReads: ['24'], readsBegun: walked });
    expect(judged(walkCase, got(rows(18))).passed).toBe(true);
    expect(judged(walkCase, got(rows(17)))).toMatchObject({ wrong: ['abortedReads'], message: expect.stringContaining('five') });
    // A row that the case does not list, and a list with a place that holds nothing, are wrong.
    expect(broken(walkCase, got(rows(19)))).toEqual(['abortedReads']);
    const holed = got(rows(18));
    holed.liveReads.length = 2;
    expect(broken(walkCase, holed)).toEqual(['liveReads']);
    const close = cases.find((one) => short(one.id) === 'api/load-lifecycle/abort-back-and-forth')!;
    const every = { readsAllRows: true };
    const readsBegun = ['9', '5', '6'].map((id) => ({ id, shown: id, running: false }));
    const two = { abortedReads: [] as string[], liveReads: ['6'], readsBegun };
    expect(judged(close, two, every)).toMatchObject({ notGraded: true, wrong: [] });
    expect(judged(close, { ...two, liveReads: [] }, every)).toMatchObject({ notGraded: false, wrong: ['liveReads'] });
    expect(judged(close, { ...two, abortedReads: ['7'] }, every)).toMatchObject({ notGraded: false, wrong: ['abortedReads'] });
    expect(judged(close, { ...two, failed: true }, every)).toMatchObject({ notGraded: false, wrong: ['failed'] });
  });

  /** Parts that read farther ahead than the rule allows. */
  it.each([
    ...[6, 8, 18].flatMap((n): Array<[string, Kind]> => [[`${n} on each side`, { window: n }],
      [`${n} after and none before`, { forward: n }], [`${n} the way the reader goes`, { direction: n }]]),
    ['its neighbours and the row 18 before', { distances: [-18, -1, 1] }],
    ['the row six after', { distances: [6] }],
    ['the first eight rows when the page opens', { atOpen: 8 }],
    ['all rows but one when the page opens', { atOpen: 23 }],
  ])('fails a part that reads %s, and names the rule', (_, kind) => {
    const failed = cases.filter((v) => /\/read-ahead-walking-(down|up)$/.test(v.id))
      .map((v) => judged(v, runVector(v, undefined, kind), kind))
      .filter((grade) => grade.wrong.includes('readsBegun'));
    expect(failed.length).toBeGreaterThan(0);
    for (const grade of failed) expect(grade).toMatchObject({ passed: false, message: expect.stringContaining('five rows') });
  });

  const lifecycle = (name: string) => cases.find((one) => short(one.id) === `api/load-lifecycle/${name}`)!;

  it('names the rule on reading ahead when a read is left running after a sort', () => {
    const got = { abortedReads: [] as string[], liveReads: ['3'] };
    expect(judged(lifecycle('abort-after-a-sort'), got)).toMatchObject({
      passed: false, wrong: ['abortedReads'], message: expect.stringContaining('five rows'),
    });
  });

  it('fails a part that reads farther only after a jump, on the case that jumps into the middle', () => {
    const kind = { window: 3, afterAJump: 8 };
    const v = lifecycle('read-ahead-after-a-jump');
    expect(broken(v, runVector(v, undefined, kind) as Record<string, unknown>, kind)).toEqual(['readsBegun']);
    const walkCase = lifecycle('read-ahead-walking-down');
    expect(broken(walkCase, runVector(walkCase, undefined, kind) as Record<string, unknown>, kind)).toEqual([]);
  });

  it.each([{ direction: 5 }, { direction: 3 }, { forward: 5 }])(
    'fails a part that stops only the read of the row left, and jumps: %o', (way) => {
      const kind = { ...way, stopsOnlyTheRowLeft: true };
      const v = lifecycle('abort-on-another-row');
      expect(broken(v, runVector(v, undefined, kind) as Record<string, unknown>, kind)).toEqual(['readsBegun']);
    });

  it('counts the reads itself, and takes no list that cannot be all of them', () => {
    const v = lifecycle('read-ahead-after-a-jump');
    const read = (id: string, shown: string | null) => ({ id, shown, running: false });
    const own = ['1', '13', '24', '12'].map((id) => read(id, id));
    const judgedBy = (readsBegun: unknown) => broken(v, { readsBegun });
    expect(judgedBy(own)).toEqual([]);
    expect(judgedBy([...own, read('17', '12')])).toEqual([]);
    for (const wrong of [undefined, [], 'within-the-limit', own.slice(1), [...own, read('18', '12')], [...own, read('13', null)],
      [read('2', null), ...own], [...own, { id: '12', shown: '12' }], [...own, null]]) {
      expect(judgedBy(wrong), JSON.stringify(wrong)).toEqual(['readsBegun']);
    }
    const drawn = Array.from({ length: 24 }, (_, i) => read(String(i + 1), null));
    expect(judgedBy([...drawn, ...own])).toEqual([]);
    // A record that has no row in the list, however near its number is: `0` beside row 1, `25` beside row 24, and
    // `25` in a reading of all the rows.
    for (const unlisted of [[own[0], read('0', '1'), ...own.slice(1)], [...own.slice(0, 3), read('25', '24'), own[3]],
      [...drawn, read('25', null), ...own]]) {
      expect(judgedBy(unlisted), JSON.stringify(unlisted)).toEqual(['readsBegun']);
    }
    const closing = lifecycle('abort-on-close');
    const left = { abortedReads: ['1'], readsBegun: [read('1', '1'), { id: '2', shown: '1', running: true }] };
    expect(broken(closing, left)).toEqual(['readsBegun']);
  });

  it('reports a list with an empty place as wrong, and does not break on it', () => {
    const v = lifecycle('read-ahead-after-a-jump');
    const holed: unknown[] = ['1', '13', '24', '12'].map((id) => ({ id, shown: id, running: false }));
    holed.length = 6;
    expect(broken(v, { readsBegun: holed })).toEqual(['readsBegun']);
    const beside = lifecycle('abort-back-and-forth');
    const readsBegun = ['9', '5', '6'].map((id) => ({ id, shown: id, running: false }));
    expect(judged(beside, { abortedReads: new Array(1), liveReads: ['6'], readsBegun }, { readsAllRows: true }).wrong).toEqual(['abortedReads']);
  });

  it('reads a list by its places, whatever its own iterator gives', () => {
    const v = lifecycle('read-ahead-after-a-jump');
    const own = (list: unknown[], shown: unknown[]) => Object.defineProperty(list, Symbol.iterator, { value: () => shown[Symbol.iterator]() });
    const right = ['1', '13', '24', '12'].map((id) => ({ id, shown: id, running: false }));
    const wrong = [...right, { id: 'not a row', shown: '12', running: false }];
    expect(broken(v, { readsBegun: own(wrong, right) })).toEqual(['readsBegun']);
    const beside = lifecycle('abort-back-and-forth');
    const readsBegun = ['9', '5', '6'].map((id) => ({ id, shown: id, running: false }));
    expect(judged(beside, { abortedReads: own(['not a row'], []), liveReads: ['6'], readsBegun }, { readsAllRows: true }).wrong).toEqual(['abortedReads']);
  });

  it('judges the reads by a list of its own, whatever the methods and the second answers of the given one say', () => {
    const v = lifecycle('read-ahead-after-a-jump');
    const right = ['1', '13', '24', '12'].map((id) => ({ id, shown: id, running: false }));
    const far = { id: '20', shown: '12', running: false };
    expect(broken(v, { readsBegun: [...right, far] })).toEqual(['readsBegun']);
    const lying = Object.assign([...right, far], { filter: () => [], every: () => true, slice: () => [], findIndex: () => -1 });
    expect(broken(v, { readsBegun: lying })).toEqual(['readsBegun']);
    let asked = 0;
    const turning = { shown: '12', running: false, get id() { asked += 1; return asked === 1 ? '20' : '12'; } };
    expect(broken(v, { readsBegun: [...right, turning] })).toEqual(['readsBegun']);
    expect(asked).toBe(1);
  });

  it('names what differs in a case that is not graded', () => {
    const v = lifecycle('abort-back-and-forth');
    const readsBegun = ['9', '5', '6'].map((id) => ({ id, shown: id, running: false }));
    const judge = (abortedReads: string[]) => judged(v, { abortedReads, liveReads: ['6'], readsBegun }, { readsAllRows: true });
    expect(judge([])).toEqual({ id: v.id, passed: false, wrong: [], notGraded: true, unlike: ['abortedReads'] });
    expect(judge(['5'])).toEqual({ id: v.id, passed: false, wrong: [], notGraded: true });
  });

  const reading = (ids: string[], shown: string | null) => ids.map((id) => ({ id, shown, running: false }));
  const ids = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => String(from + i));

  it('takes all the rows of a list loaded by pages to be those of its first drawing', () => {
    const v = lifecycle('read-ahead-in-a-list-loaded-by-pages');
    const chosen = reading(['8'], '8');
    expect(broken(v, { readsBegun: [...reading(ids(1, 10), null), ...chosen] })).toEqual([]);
    for (const before of [ids(1, 9), ids(1, 24), ids(11, 24)]) {
      expect(broken(v, { readsBegun: [...reading(before, null), ...chosen] })).toEqual(['readsBegun']);
    }
  });

  it('takes a reading of all the rows that is named with the row of the address, and nothing between', () => {
    const v = lifecycle('read-ahead-on-a-record-address');
    expect(broken(v, { readsBegun: reading(ids(1, 24), '12') })).toEqual([]);
    expect(broken(v, { readsBegun: reading(ids(7, 17), '12') })).toEqual([]);
    expect(broken(v, { readsBegun: reading(ids(1, 20), '12') })).toEqual(['readsBegun']);
    expect(broken(v, { readsBegun: reading(['11', '12'], null) })).toEqual(['readsBegun']);
    // After all the rows the limit holds again, and the record of the address is always read.
    const again = (id: string, running: boolean) => ({ readsBegun: [...reading(ids(1, 24), '12'), { id, shown: '12', running }] });
    expect(broken(v, again('1', true))).toEqual(['readsBegun']);
    expect(broken(v, again('1', false))).toEqual(['readsBegun']);
    expect(broken(v, again('12', true))).toEqual([]);
    expect(broken(v, { readsBegun: reading(['11'], '12') })).toEqual(['readsBegun']);
  });

  it('takes all the rows once before a row is shown, and no read after them', () => {
    const v = lifecycle('read-ahead-after-a-jump');
    const own = ['1', '13', '24', '12'].flatMap((id) => reading([id], id));
    expect(broken(v, { readsBegun: [...reading(ids(1, 24), null), ...own] })).toEqual([]);
    expect(broken(v, { readsBegun: [...reading([...ids(1, 24), '7'], null), ...own] })).toEqual(['readsBegun']);
  });

  it.each(['under-the-focus', 'with-the-row-shown-filtered-out', 'in-a-list-loaded-by-pages', 'with-load-given-late',
    'for-a-record-not-in-the-list', 'on-a-record-address'])(
    'a right part that reads its neighbours does read ahead on the way: read-ahead-%s', (name) => {
      const v = lifecycle(`read-ahead-${name}`);
      const got = runVector(v, undefined, { readsNeighbours: true }) as { readsBegun: Array<{ id: string; shown: string }> };
      expect(got.readsBegun.some((read) => read.id !== read.shown && read.id !== 'plain')).toBe(true);
    });

  it('takes the rows named as shown only in the order of the steps', () => {
    const v = lifecycle('read-ahead-after-a-jump');
    const read = (id: string, shown: string | null) => ({ id, shown, running: false });
    const own = ['1', '13', '24', '12'].map((id) => read(id, id));
    // A row that no step chooses, and a row named as shown after a later one.
    expect(broken(v, { readsBegun: [...own, read('14', '14')] })).toEqual(['readsBegun']);
    expect(broken(v, { readsBegun: [...own, read('2', '1')] })).toEqual(['readsBegun']);
  });

  it('sees a read after closing only in a driver that names no row then, so its faulty sample has to be run', () => {
    const v = lifecycle('abort-on-close');
    const got = (shown: string | null) => ({ abortedReads: ['1'], readsBegun: [
      { id: '1', shown: '1', running: false }, { id: '2', shown, running: false }] });
    expect(broken(v, got(null))).toEqual(['readsBegun']);
    expect(broken(v, got('1'))).toEqual([]);
    expect(broken(v, runVector(v, 'readsAfterClose') as Record<string, unknown>)).toEqual(['readsBegun']);
  });

  it('holds every row of the upward walk', () => {
    const v = lifecycle('abort-after-a-row-beside-upward');
    const rows = Array.from({ length: 18 }, (_, i) => String(24 - i));
    const readsBegun = Array.from({ length: 24 }, (_, i) => String(24 - i)).map((id) => ({ id, shown: id, running: false }));
    expect(broken(v, { abortedReads: rows, liveReads: ['1'], readsBegun })).toEqual([]);
    expect(broken(v, { abortedReads: rows.slice(0, -1), liveReads: ['1'], readsBegun })).toEqual(['abortedReads']);
  });

  /** Parts that leave running a read that they have no cause to keep. */
  it.each([
    ['nothing ahead, and keeps every read', {}, 'neverAborts'],
    ['the next one, and keeps the reads of rows 3 to 7', { readsNextAhead: true }, 'keepsMiddleReads'],
    ['five on each side, and keeps the reads of rows 3 to 7', { window: 5 }, 'keepsMiddleReads'],
    ['five the way the reader goes, and keeps the reads of rows 3 to 7', { direction: 5 }, 'keepsMiddleReads'],
  ] as const)('fails the walk for a part that reads %s', (_, kind, fault) => {
    const v = cases.find((one) => short(one.id) === 'api/load-lifecycle/abort-after-a-row-beside')!;
    expect(broken(v, runVector(v, fault, kind) as Record<string, unknown>, kind)).toEqual(['abortedReads', 'readsBegun']);
  });

  it('does not pass a case that has not been run', () => {
    for (const v of cases) {
      expect(judged(v, 'not-run'), v.id).toEqual({ id: v.id, passed: false, wrong: [], notGraded: false });
    }
  });

  it('tells a change told with no id from one told with null', () => {
    const v = cases.find((one) => short(one.id) === 'api/change-event/closed')!;
    expect(broken(v, { changes: ['2', null] })).toEqual([]);
    expect(broken(v, { changes: ['2', undefined] })).toEqual(['changes']);
  });

  it('takes a list with an empty place at its end as another list', () => {
    const v = cases.find((one) => short(one.id) === 'api/change-event/closed')!;
    const changes = ['2', null];
    changes.length = 3;
    expect(broken(v, { changes })).toEqual(['changes']);
  });

  /** A case of the test's own, on the page of the case on `reload()`. */
  const own = (steps: Array<{ do: string; [key: string]: unknown }>, expectKeys: Record<string, unknown>) => {
    const source = cases.find((one) => short(one.id) === 'api/methods-and-row-refresh/reload')!;
    return { ...source, steps: [source.steps![0], ...steps] as (typeof source)['steps'], expect: expectKeys,
      observeVia: Object.keys(expectKeys) };
  };
  const pick = (row: string) => ({ do: 'choose', row, with: 'click' });

  it('an answer to one read does not answer the other reads of that record', () => {
    const v = own([{ do: 'reading', with: 'held' }, pick('2'), { do: 'reading', with: 'normal' },
      { do: 'call', call: 'reload' } as { do: string }], { abortedReads: ['2'] });
    expect(broken(v, runVector(v) as Record<string, unknown>)).toEqual([]);
    expect(broken(v, runVector(v, 'neverAborts') as Record<string, unknown>)).toEqual(['abortedReads']);
  });

  it('a shared read counts for the choice that shared it, though a later choice rightly stops it', () => {
    const v = own([{ do: 'reading', with: 'held' }, pick('1'), pick('2'), pick('1'), pick('5')],
      { readAnew: ['1'], abortedReads: ['1'] });
    const kind = { readsNeighbours: true };
    expect(broken(v, runVector(v, undefined, kind) as Record<string, unknown>, kind)).toEqual([]);
    expect(broken(v, runVector(v, 'takenGivenUp', kind) as Record<string, unknown>, kind)).toEqual(['readAnew']);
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

  /**
   * In these two cases a right part is excused by what it did, not by the steps. These are all the faulty samples
   * that such an excuse may cover. A new name here is an excuse that has grown.
   */
  const BY_BEHAVIOUR = /\/(abort-back-and-forth|abort-on-the-row-before)$/;
  const EXCUSED = [
    'abort-back-and-forth: every signal is aborted',
    'abort-back-and-forth: on a move to the row beside, the read of the row left keeps running',
    'abort-on-the-row-before: on a move to the row before, the read of the chosen record is stopped too',
  ];

  it.each(kinds)('each faulty sample breaks its keys, also in a right part that %s', (_, kind, notRun) => {
    const left: string[] = [];
    const excused: string[] = [];
    for (const line of lines) {
      for (const name of line.where) {
        const v = cases.find((one) => short(one.id) === name)!;
        const sample = samples[line.words];
        const got = runVector(v, sample, kind);
        const way = kindOf(sample, kind);
        // A sample is left ungraded or not run only where the right part that reads the same way is too.
        const right = runVector(v, undefined, way);
        if (judged(v, got, way).notGraded) {
          if (!judged(v, right, way).notGraded) left.push(`not graded: ${line.words} | ${name}`);
          continue;
        }
        if (got === 'not-run') {
          if (!notRun?.test(name) || right !== 'not-run') left.push(`not run: ${line.words} | ${name}`);
          else if (BY_BEHAVIOUR.test(name)) excused.push(`${name.replace(/^.*\//, '')}: ${line.words}`);
          continue;
        }
        const row = differs.find((one) => one.way in kind && one.words === line.words && one.where === name);
        const wrong = broken(v, got, way);
        const due = (row?.keys ?? line.keys).filter((key) => keysOf(v).includes(key));
        const missed = due.filter((key) => !wrong.includes(key));
        if (!due.length || missed.length) left.push(`${line.words} | ${name} | ${missed.join(' ')}`);
      }
    }
    expect(left).toEqual([]);
    // Each of them is covered wherever the right part is excused on its case, and only there.
    expect(excused.sort()).toEqual(EXCUSED.filter((entry) => {
      const v = cases.find((one) => short(one.id) === `api/load-lifecycle/${entry.split(':')[0]}`)!;
      return runVector(v, undefined, kind) === 'not-run' && !judged(v, 'not-run', kind).notGraded;
    }));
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
