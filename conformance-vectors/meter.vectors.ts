/**
 * Behavioral conformance vectors for the Meter block. Steps and keys: `plain-parts-harness-contract.md`.
 */
import type { ConformanceVectorSuite } from './schema.js';
import { fillCases } from './progress.vectors.js';

const contract = '@webeverything/meter';

const floor = 'New work is refused under 150';

/** A part with a limit: a disk of 500 GiB with a floor. */
const disk = (value = '256', limit = '150'): Record<string, string> => ({
  label: 'Free disk', value, max: '500', valuetext: `${value} GiB free`, limit, 'limit-text': `New work is refused under ${limit}`,
});

/** The words that the page writes beside the part, for `said-beside`. */
const words = 'Free disk: 256 GiB free. New work is refused under 150';
const beside = { do: 'page', id: 'words', text: words };

/**
 * A case of the limit rules (MT-7 to MT-13). `before` is a part built first, for keys that compare two. `page` puts
 * the named element on the page before the part; `after` is what happens once the part is drawn.
 */
const limited = (
  id: string,
  attributes: Record<string, string>,
  expect: Record<string, unknown>,
  { before, forcedColors, direction, page, after }: {
    before?: Record<string, string>;
    forcedColors?: boolean;
    direction?: 'rtl';
    page?: Record<string, unknown> & { do: string };
    after?: Record<string, unknown> & { do: string };
  } = {},
) => {
  const render = (given: Record<string, string>) =>
    ({ do: 'render', attributes: given, barWidth: 300, ...(forcedColors ? { forcedColors } : {}), ...(direction ? { direction } : {}) });
  const lists = Object.keys(expect).filter((key) => Array.isArray(expect[key]));
  return {
    id: `meter/limit/${id}`,
    contract,
    steps: [...(page ? [page] : []), ...(before ? [render(before)] : []), render(attributes), ...(after ? [after] : [])],
    expect: { ...expect, matchers: Object.fromEntries(lists.map((key) => [key, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

/** `said-beside` with a hidden name, pointing at the element `words`. */
const pointing = { ...disk(), 'label-hidden': '', 'said-beside': 'words' };

/** A case where the words are not there for every reader: the bar stays a meter with its name. */
const kept = (
  id: string,
  options: { page?: Record<string, unknown> & { do: string }; after?: Record<string, unknown> & { do: string } },
) => limited(id, pointing, { metersHeard: 1, name: 'Free disk', limitAt: 0.3 }, options);

/** The attributes without the named ones. */
const without = (attributes: Record<string, string>, ...names: string[]): Record<string, string> =>
  Object.fromEntries(Object.entries(attributes).filter(([name]) => !names.includes(name)));

type Step = Record<string, unknown> & { do: string };

/** The words of one part, cut into the runs that the cases of lost words hide one by one. */
export interface Say {
  full: string;
  /** Two signs without a letter or a digit stand between these. */
  signs: [string, string];
  /** A run with letters and no digit, between these. */
  letters: [string, string, string];
  /** A run of words, between these, that is made invisible. */
  unshown: [string, string, string];
  /** A run with digits and no letter, between these. */
  digits: [string, string, string];
  /** A number written for the eye and then for the ear, between these. */
  twice: [string, string, string, string];
}

/** Whether the part speaks, and whom all of the words reach. */
export type State = [speaks: boolean, reach: 'both' | 'seen' | 'heard' | 'neither'];
export interface LostCase {
  id: string;
  page: Step;
  /** The dialog that the part is built in. */
  dialog?: 'modal' | 'open';
  /** What happens once the part is drawn; a `read` notes the state. */
  then?: Step[];
  readings?: State[];
  end: State;
}

/** For the eye only is not enough, and for the ear only is not: the style that hides from sight and keeps the words read. */
const unseen = 'position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)';
const atHidden = { 'aria-hidden': 'true' };
const invisible = { style: 'visibility:hidden' };

/** The situations in which nobody gets the words that `said-beside` names, and their neighbours in which all of them do. */
export const lostWords = (say: Say): LostCase[] => {
  const page = (more: Record<string, unknown> = {}): Step => ({ do: 'page', id: 'words', text: say.full, ...more });
  const runs = (...of: (string | [string, Record<string, string>])[]): Step => ({
    do: 'page', id: 'words',
    runs: of.filter((one) => one !== '').map((one) => (typeof one === 'string' ? { text: one } : { text: one[0], attributes: one[1] })),
  });
  const read = { do: 'read' };
  const both: State = [false, 'both'];
  const none: State = [true, 'neither'];
  const fold = (open: boolean) => ({ box: { kind: 'fold', open } });
  const checkbox = (checked: boolean) => ({ box: { kind: 'checkbox', checked } });
  const press = { do: 'press', id: 'box' };
  return [
    { id: 'words-in-a-closed-fold', page: page(fold(false)), end: none },
    {
      id: 'words-in-a-fold-closed-later', page: page(fold(true)),
      then: [read, { do: 'change', id: 'words', box: { open: false } }], readings: [both], end: none,
    },
    {
      id: 'words-in-a-fold-opened-later', page: page(fold(false)),
      then: [read, { do: 'change', id: 'words', box: { open: true } }], readings: [none], end: both,
    },
    { id: 'words-hidden-until-found', page: page({ attributes: { hidden: 'until-found' } }), end: none },
    { id: 'words-under-content-visibility-hidden', page: page({ within: { style: 'content-visibility:hidden' } }), end: none },
    { id: 'words-under-content-visibility-auto', page: page({ within: { style: 'content-visibility:auto' } }), end: both },
    {
      id: 'words-that-fade-out', page: page(),
      then: [read, { do: 'fade', id: 'words', to: 'out', seconds: 3 }, { do: 'wait', seconds: 1 }, read, { do: 'wait', seconds: 3 }],
      readings: [both, both], end: [true, 'heard'],
    },
    {
      id: 'words-that-fade-in', page: page({ attributes: { style: 'opacity:0' } }),
      then: [read, { do: 'fade', id: 'words', to: 'in', seconds: 3 }, { do: 'wait', seconds: 4 }],
      readings: [[true, 'heard']], end: both,
    },
    {
      id: 'words-with-a-piece-hidden-from-at',
      page: runs(say.letters[0], [say.letters[1], atHidden], say.letters[2]), end: [true, 'seen'],
    },
    {
      id: 'words-with-a-piece-made-invisible',
      page: runs(say.unshown[0], [say.unshown[1], invisible], say.unshown[2]), end: none,
    },
    {
      id: 'words-with-a-bare-number-hidden',
      page: runs(say.digits[0], [say.digits[1], atHidden], say.digits[2]), end: [true, 'seen'],
    },
    {
      id: 'words-with-hidden-signs-alone',
      page: runs(say.signs[0], ['→', atHidden], ['·', invisible], say.signs[1]), end: both,
    },
    {
      id: 'words-with-a-number-written-twice',
      page: runs(say.twice[0], [say.twice[1], atHidden], [say.twice[2], { style: unseen }], say.twice[3]), end: none,
    },
    {
      id: 'words-on-a-tab-that-is-left', page: page({ box: { kind: 'tabs' } }),
      then: [read, { do: 'tab', number: 2 }], readings: [both], end: none,
    },
    {
      id: 'words-hidden-by-a-checked-box', page: page(checkbox(false)),
      then: [read, press], readings: [both], end: none,
    },
    {
      id: 'words-shown-by-an-unchecked-box', page: page(checkbox(true)),
      then: [read, press], readings: [none], end: both,
    },
    {
      id: 'words-hidden-by-a-later-style-sheet', page: page(),
      then: [read, { do: 'style', id: 'words' }], readings: [both], end: none,
    },
    { id: 'words-behind-a-modal-dialog', page: page(), dialog: 'modal', end: [true, 'seen'] },
    {
      id: 'words-behind-a-dialog-made-modal', page: page(), dialog: 'open',
      then: [read, { do: 'dialog', as: 'modal' }], readings: [both], end: [true, 'seen'],
    },
    {
      id: 'words-after-the-modal-dialog-is-closed', page: page(), dialog: 'modal',
      then: [read, { do: 'dialog', as: 'open' }], readings: [[true, 'seen']], end: both,
    },
    { id: 'words-and-part-in-one-modal-dialog', page: page({ dialog: true }), dialog: 'modal', end: both },
  ];
};

const meterSay: Say = {
  full: words,
  signs: ['Free disk: 256 GiB free ', ' New work is refused under 150'],
  letters: ['Free disk: 256 GiB free. ', 'New work is refused', ' under 150'],
  unshown: ['Free disk: 256 GiB free. ', 'New work is refused under 150', ''],
  digits: ['Free disk: 256 GiB free. New work is refused under ', '150', ''],
  twice: ['Free disk: ', '256 GiB', '256 gibibytes', ' free. New work is refused under 150'],
};

const lost = lostWords(meterSay).map(({ id, page, dialog, then = [], readings, end }) => {
  // Wherever the meter must speak, it is heard with its name; where it is silent, no name is asked.
  const state = ([speaks, reach]: State) => ({ metersHeard: speaks ? 1 : 0, ...(speaks ? { name: 'Free disk' } : {}), reach });
  const expect = { ...(readings ? { readings: readings.map(state) } : {}), ...state(end) };
  const asked = (readings ?? []).map((one) => Object.keys(state(one)));
  let next = 0;
  return {
    id: `meter/limit/said-beside-${id}`,
    contract,
    steps: [
      page,
      { do: 'render', attributes: pointing, barWidth: 300, ...(dialog ? { dialog } : {}) },
      ...then.map((step) => (step.do === 'read' ? { do: 'read', of: asked[next++] } : step)),
    ],
    expect: { ...expect, matchers: Object.fromEntries(readings ? [['readings', 'deep-equal' as const]] : []) },
    observeVia: Object.keys(expect),
  };
});

export const meterSuite: ConformanceVectorSuite = {
  standard: 'meter',
  contract,
  vectors: [
    {
      id: 'meter/value/named-with-words', contract,
      steps: [{ do: 'render', attributes: { label: 'Disk', value: '0.82', valuetext: '82% used' } }],
      expect: { role: 'meter', name: 'Disk', valueNow: 0.82, valueMax: 1, valueText: '82% used', text: ['Disk'], pieces: ['meter', 'name', 'bar'], matchers: { text: 'deep-equal', pieces: 'deep-equal' } },
      observeVia: ['role', 'name', 'valueNow', 'valueMax', 'valueText', 'text', 'pieces'],
    },
    {
      id: 'meter/range/above-max-keeps-the-words', contract,
      steps: [{ do: 'render', attributes: { label: 'Seats', value: '7', max: '4' } }],
      expect: { role: 'meter', valueNow: 4, valueMax: 4, valueTextHas: ['7'], text: ['Seats', '7'], matchers: { valueTextHas: 'deep-equal', text: 'deep-equal' } },
      observeVia: ['role', 'valueNow', 'valueMax', 'valueTextHas', 'text'],
    },
    {
      id: 'meter/range/below-zero-keeps-the-words', contract,
      steps: [{ do: 'render', attributes: { label: 'Seats', value: '-1', max: '4' } }],
      expect: { role: 'meter', valueNow: 0, valueMax: 4, valueTextHas: ['-1'], text: ['Seats', '-1'], matchers: { valueTextHas: 'deep-equal', text: 'deep-equal' } },
      observeVia: ['role', 'valueNow', 'valueMax', 'valueTextHas', 'text'],
    },
    {
      id: 'meter/missing/no-value-is-not-zero', contract,
      steps: [{ do: 'render', attributes: { label: 'Disk' } }],
      expect: { noRole: 'meter', missing: 'none', text: ['Disk'], noText: ['0'], partWords: true, matchers: { text: 'deep-equal', noText: 'deep-equal' } },
      observeVia: ['noRole', 'missing', 'text', 'noText', 'partWords'],
    },
    {
      id: 'meter/missing/empty-value', contract,
      steps: [{ do: 'render', attributes: { label: 'Disk', value: '' } }],
      expect: { noRole: 'meter', missing: 'none', text: ['Disk'], noText: ['0'], partWords: true, matchers: { text: 'deep-equal', noText: 'deep-equal' } },
      observeVia: ['noRole', 'missing', 'text', 'noText', 'partWords'],
    },
    {
      id: 'meter/missing/name-hidden-from-sight', contract,
      description: 'Faulty samples: a part that leaves the label out where there is no bar, one that shows it, and one that hides its words with it.',
      steps: [{ do: 'render', attributes: { label: 'Archive disk', 'label-hidden': '' } }],
      expect: { noRole: 'meter', missing: 'none', saidOnce: ['Archive disk'], noText: ['Archive disk'], partWords: true, exposedToAt: ['value'], matchers: { saidOnce: 'deep-equal', noText: 'deep-equal', exposedToAt: 'deep-equal' } },
      observeVia: ['noRole', 'missing', 'saidOnce', 'noText', 'partWords', 'exposedToAt'],
    },
    {
      id: 'meter/unreadable/name-hidden-from-sight', contract,
      description: 'Faulty samples: as for meter/missing/name-hidden-from-sight.',
      steps: [{ do: 'render', attributes: { label: 'Archive disk', 'label-hidden': '', value: 'full' } }],
      expect: { noRole: 'meter', missing: 'unreadable', saidOnce: ['Archive disk'], noText: ['Archive disk'], partWords: true, exposedToAt: ['value'], matchers: { saidOnce: 'deep-equal', noText: 'deep-equal', exposedToAt: 'deep-equal' } },
      observeVia: ['noRole', 'missing', 'saidOnce', 'noText', 'partWords', 'exposedToAt'],
    },
    {
      id: 'meter/unreadable/value', contract,
      steps: [{ do: 'render', attributes: { label: 'Disk', value: 'full' } }],
      expect: { noRole: 'meter', missing: 'unreadable', text: ['Disk'], partWords: true, matchers: { text: 'deep-equal' } },
      observeVia: ['noRole', 'missing', 'text', 'partWords'],
    },
    {
      id: 'meter/unreadable/max', contract,
      steps: [{ do: 'render', attributes: { label: 'Disk', value: '3', max: '-5' } }],
      expect: { noRole: 'meter', missing: 'unreadable', text: ['Disk'], partWords: true, matchers: { text: 'deep-equal' } },
      observeVia: ['noRole', 'missing', 'text', 'partWords'],
    },
    {
      id: 'meter/unreadable/value-with-a-unit', contract,
      steps: [{ do: 'render', attributes: { label: 'Disk', value: '3 GiB', max: '8' } }],
      expect: { noRole: 'meter', missing: 'unreadable', text: ['Disk'], partWords: true, matchers: { text: 'deep-equal' } },
      observeVia: ['noRole', 'missing', 'text', 'partWords'],
    },
    {
      id: 'meter/unreadable/infinite-value', contract,
      steps: [{ do: 'render', attributes: { label: 'Disk', value: 'Infinity', max: '8' } }],
      expect: { noRole: 'meter', missing: 'unreadable', text: ['Disk'], partWords: true, matchers: { text: 'deep-equal' } },
      observeVia: ['noRole', 'missing', 'text', 'partWords'],
    },
    {
      id: 'meter/unreadable/max-zero', contract,
      steps: [{ do: 'render', attributes: { label: 'Disk', value: '3', max: '0' } }],
      expect: { noRole: 'meter', missing: 'unreadable', text: ['Disk'], partWords: true, matchers: { text: 'deep-equal' } },
      observeVia: ['noRole', 'missing', 'text', 'partWords'],
    },
    {
      id: 'meter/unreadable/goes-before-missing', contract,
      steps: [{ do: 'render', attributes: { label: 'Disk', max: 'all' } }],
      expect: { noRole: 'meter', missing: 'unreadable', text: ['Disk'], partWords: true, matchers: { text: 'deep-equal' } },
      observeVia: ['noRole', 'missing', 'text', 'partWords'],
    },
    {
      id: 'meter/name/none-is-still-drawn', contract,
      steps: [{ do: 'render', attributes: { value: '0.5' } }],
      expect: { role: 'meter', valueNow: 0.5, named: false, partWords: false, warned: true },
      observeVia: ['role', 'valueNow', 'named', 'partWords', 'warned'],
    },
    {
      id: 'meter/name/written-as-text', contract,
      steps: [{ do: 'render', attributes: { label: '<img src=x>', value: '0.5' } }],
      expect: { role: 'meter', name: '<img src=x>', noElement: ['img'], matchers: { noElement: 'deep-equal' } },
      observeVia: ['role', 'name', 'noElement'],
    },
    {
      id: 'meter/name/hidden-from-sight', contract,
      description: 'Faulty samples: a part that ignores label-hidden, one that leaves the name out, and one that hides its words with the name.',
      steps: [{ do: 'render', attributes: { label: 'Disk', 'label-hidden': '', value: '7', max: '4' } }],
      expect: { role: 'meter', name: 'Disk', text: ['7'], noText: ['Disk'], matchers: { text: 'deep-equal', noText: 'deep-equal' } },
      observeVia: ['role', 'name', 'text', 'noText'],
    },
    limited('floor-is-drawn-and-said', disk(), {
      meters: 1, valueNow: 256, valueText: '256 GiB free', limitAt: 0.3, limitPast: true, limitSilent: true, limitLines: 1,
      text: [floor], pieces: ['limit', 'limit-text'], saidOnce: [floor, '256 GiB free'], nextAfterMeter: [floor],
      nameLacks: ['refused'], valueTextLacks: ['refused'], exposedToAt: ['bar', 'name', 'limit-text'],
      descriptionLacks: [floor], limitPastSides: ['above', 'below'],
    }),
    limited('ceiling-is-drawn', {
      label: 'Processor', value: '71.4', max: '100', valuetext: '71.4% busy', limit: '85', 'limit-text': 'Work waits from 85%',
    }, { limitAt: 0.85, valueNow: 71.4, text: ['Work waits from 85%'] }),
    limited('seen-on-the-filled-part', disk('400'), { limitContrast: true, limitPast: true }),
    limited('seen-on-the-empty-part', disk('50'), { limitContrast: true, limitPast: true }),
    limited('seen-at-the-end-of-the-fill', disk('150'), { limitContrast: true, limitPast: true, limitAt: 0.3 }),
    limited('seen-in-forced-colours', disk('400'), { limitAt: 0.3, limitContrast: true, limitPast: true }, { forcedColors: true }),
    limited('no-colour-below-it', disk('100'), { sameFill: true, noNativeZones: true, meters: 1 },
      { before: without(disk('100'), 'limit', 'limit-text') }),
    limited('no-colour-above-it', disk('400'), { sameFill: true, noNativeZones: true },
      { before: without(disk('400'), 'limit', 'limit-text') }),
    limited('zero-is-drawn', disk('256', '0'), { limitAt: 0 }),
    limited('max-is-drawn', { ...disk('256', '500'), 'limit-text': 'Work waits from 500' }, { limitAt: 1 }),
    limited('above-max-is-not-drawn', disk('256', '600'), { limitAt: null, text: ['New work is refused under 600'] }),
    limited('below-zero-is-not-drawn', disk('256', '-5'), { limitAt: null, missing: null, text: ['New work is refused under -5'] }),
    limited('unreadable-is-said', { ...disk(), limit: 'full' }, {
      limitAt: null, missing: 'unreadable', pieceWords: ['limit-note'], valueNow: 256,
      text: [floor], piecesInOrder: ['bar', 'limit-text', 'limit-note'],
    }),
    limited('infinite-is-unreadable', { ...without(disk(), 'limit-text'), limit: 'Infinity' },{ limitAt: null, missing: 'unreadable' }),
    limited('number-with-unit-is-unreadable', { ...disk(), limit: '150 GiB' }, { limitAt: null, missing: 'unreadable' }),
    limited('empty-is-no-limit',{ ...disk(), limit: '' }, { limitAt: null, missing: null, text: [floor] }),
    limited('no-limit-no-line', without(disk(), 'limit', 'limit-text'), { limitAt: null, missing: null, meters: 1 }),
    limited('no-words-no-line', without(disk(), 'limit-text', 'valuetext'), {
      limitAt: null, missing: null, noText: ['150'], valueNow: 256,
    }),
    limited('blank-words-no-line', { ...disk(), 'limit-text': '  ' }, { limitAt: null }),
    limited('blank-is-no-limit', { ...disk(), limit: '  ' }, { limitAt: null }),
    limited('no-value-keeps-the-words',without(disk(), 'value', 'valuetext'), {
      noRole: 'meter', limitAt: null, missing: 'none', text: [floor], piecesInOrder: ['value', 'limit-text'],
    }),
    limited('unreadable-is-said-with-no-value', { ...without(disk(), 'value', 'valuetext'), limit: 'full' }, {
      pieceWords: ['value', 'limit-note'], text: [floor],
    }),
    limited('unreadable-max-has-no-line', { ...disk(), max: '-5' }, {
      noRole: 'meter', limitAt: null, text: [floor], piecesInOrder: ['value', 'limit-text'],
    }),
    limited('unreadable-value-keeps-the-words', without(disk('full'), 'valuetext'), {
      noRole: 'meter', limitAt: null, missing: 'unreadable', text: [floor], piecesInOrder: ['value', 'limit-text'],
    }),
    // A right-to-left page: the fill starts at the right, and the line is measured from there (MT-9).
    limited('from-the-right', disk(), { fillSide: 'right', limitAt: 0.3 }, { direction: 'rtl' }),
    limited('max-is-one-by-default', { label: 'Share', value: '0.5', limit: '0.8', 'limit-text': 'Work waits from 0.8' },
      { limitAt: 0.8 }),
    limited('words-written-as-text',{ ...disk(), 'limit-text': '<img src=x>' }, { text: ['<img src=x>'], noElement: ['img'] }),
    limited('said-beside-hides-the-bar', { ...without(disk(), 'limit-text'), 'said-beside': 'words' }, {
      limitAt: 0.3, metersHeard: 0, notSaid: ['256 GiB free'], exposedToAt: ['name'], wordsHeard: true,
      hiddenFromAt: ['bar'],
    }, { page: beside }),
    limited('said-beside-keeps-the-sentence', pointing, {
      limitAt: 0.3, metersHeard: 0, notSaid: ['Free disk', '256 GiB free'], exposedToAt: ['limit-text'],
      text: [floor], saidOnce: [floor],
    }, { page: beside }),
    limited('said-beside-keeps-no-value', { ...without(pointing, 'value', 'valuetext') }, {
      exposedToAt: ['value'], saidOnce: ['Free disk'],
    }, { page: beside }),
    limited('said-beside-keeps-out-of-range', { ...disk('600'), 'said-beside': 'words' }, {
      exposedToAt: ['value'], metersHeard: 0,
    }, { page: beside }),
    limited('said-beside-nothing-there', without(pointing, 'limit-text'), {
      metersHeard: 1, name: 'Free disk', limitAt: null,
    }),
    limited('said-beside-another-id', without(pointing, 'limit-text'), {
      metersHeard: 1, name: 'Free disk', limitAt: null,
    }, { page: { ...beside, id: 'other' } }),
    kept('said-beside-words-empty', { page: { ...beside, text: '  ' } }),
    kept('said-beside-words-hidden-from-at', { page: { ...beside, attributes: { 'aria-hidden': 'true' } } }),
    kept('said-beside-words-inside-hidden', { page: { ...beside, within: { 'aria-hidden': 'true' } } }),
    kept('said-beside-words-not-seen', {
      page: { ...beside, attributes: { style: 'position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)' } },
    }),
    limited('said-beside-words-arrive-later', pointing, { metersHeard: 0 }, { after: beside }),
    kept('said-beside-words-removed-later', { page: beside, after: { do: 'change', id: 'words', remove: true } }),
    kept('said-beside-words-hidden-later', {
      page: beside, after: { do: 'change', id: 'words', attributes: { 'aria-hidden': 'true' } },
    }),
    kept('said-beside-words-emptied-later', { page: beside, after: { do: 'change', id: 'words', text: '' } }),
    kept('said-beside-words-not-displayed', { page: { ...beside, attributes: { hidden: '' } } }),
    kept('said-beside-words-inside-not-displayed', { page: { ...beside, within: { style: 'display:none' } } }),
    kept('said-beside-words-around-the-part', { page: { ...beside, around: true } }),
    kept('said-beside-words-hidden-around-later', {
      page: { ...beside, within: {} }, after: { do: 'change', id: 'words', within: { 'aria-hidden': 'true' } },
    }),
    limited('said-beside-line-goes-with-the-words', without(pointing, 'limit-text'),
      { limitAt: null, metersHeard: 1, name: 'Free disk' },
      { page: beside, after: { do: 'change', id: 'words', remove: true } }),
    limited('said-beside-keeps-the-note', { ...pointing, limit: 'full' }, { exposedToAt: ['limit-note'], metersHeard: 0 },
      { page: beside }),
    ...lost,
    ...fillCases('meter'),
  ],
};
