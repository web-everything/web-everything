/**
 * Behavioral conformance vectors for the Meter block. Steps and keys: `plain-parts-harness-contract.md`.
 */
import type { ConformanceVectorSuite } from './schema.js';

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
  { before, forcedColors, page, after }: {
    before?: Record<string, string>;
    forcedColors?: boolean;
    page?: Record<string, unknown> & { do: string };
    after?: Record<string, unknown> & { do: string };
  } = {},
) => {
  const render = (given: Record<string, string>) =>
    ({ do: 'render', attributes: given, barWidth: 300, ...(forcedColors ? { forcedColors } : {}) });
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
      id: 'meter/unreadable/goes-before-missing', contract,
      steps: [{ do: 'render', attributes: { label: 'Disk', max: 'all' } }],
      expect: { noRole: 'meter', missing: 'unreadable', text: ['Disk'], partWords: true, matchers: { text: 'deep-equal' } },
      observeVia: ['noRole', 'missing', 'text', 'partWords'],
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
    limited('unreadable-max-has-no-line', { ...disk(), max: '-5' }, { noRole: 'meter', limitAt: null, text: [floor] }),
    limited('max-is-one-by-default', { label: 'Share', value: '0.5', limit: '0.8', 'limit-text': 'Work waits from 0.8' },
      { limitAt: 0.8 }),
    limited('words-written-as-text',{ ...disk(), 'limit-text': '<img src=x>' }, { text: ['<img src=x>'], noElement: ['img'] }),
    limited('said-beside-hides-the-bar', { ...without(disk(), 'limit-text'), 'said-beside': 'words' }, {
      limitAt: 0.3, metersHeard: 0, notSaid: ['256 GiB free'], exposedToAt: ['name'], wordsHeard: true,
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
    limited('said-beside-line-goes-with-the-words', without(pointing, 'limit-text'), { limitAt: null, metersHeard: 1 },
      { page: beside, after: { do: 'change', id: 'words', remove: true } }),
    limited('said-beside-keeps-the-note', { ...pointing, limit: 'full' }, { exposedToAt: ['limit-note'], metersHeard: 0 },
      { page: beside }),
  ],
};
