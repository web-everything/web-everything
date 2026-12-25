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

/** A case of the limit rules (MT-7 to MT-12). `before` is a part built first, for keys that compare two. */
const limited = (
  id: string,
  attributes: Record<string, string>,
  expect: Record<string, unknown>,
  { before, forcedColors }: { before?: Record<string, string>; forcedColors?: boolean } = {},
) => {
  const render = (given: Record<string, string>) => ({ do: 'render', attributes: given, ...(forcedColors ? { forcedColors } : {}) });
  const lists = Object.keys(expect).filter((key) => Array.isArray(expect[key]));
  return {
    id: `meter/limit/${id}`,
    contract,
    steps: before ? [render(before), render(attributes)] : [render(attributes)],
    expect: { ...expect, matchers: Object.fromEntries(lists.map((key) => [key, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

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
      meters: 1, valueNow: 256, valueText: '256 GiB free', limitAt: 0.3, limitPast: true, limitSilent: true,
      text: [floor], pieces: ['limit', 'limit-text'], saidOnce: [floor], nextAfterMeter: [floor],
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
    limited('below-zero-is-not-drawn', disk('256', '-5'), { limitAt: null, text: ['New work is refused under -5'] }),
    limited('unreadable-is-said', { ...disk(), limit: 'full' }, {
      limitAt: null, missing: 'unreadable', pieceWords: ['limit-note'], valueNow: 256,
      text: [floor], piecesInOrder: ['bar', 'limit-text', 'limit-note'],
    }),
    limited('empty-is-no-limit', { ...disk(), limit: '' }, { limitAt: null, missing: null, text: [floor] }),
    limited('no-limit-no-line', without(disk(), 'limit', 'limit-text'), { limitAt: null, missing: null, meters: 1 }),
    limited('no-words-no-line', without(disk(), 'limit-text', 'valuetext'), {
      limitAt: null, missing: null, noText: ['150'], valueNow: 256,
    }),
    limited('no-value-keeps-the-words', without(disk(), 'value', 'valuetext'), {
      noRole: 'meter', limitAt: null, missing: 'none', text: [floor], piecesInOrder: ['name', 'value', 'limit-text'],
    }),
    limited('words-written-as-text', { ...disk(), 'limit-text': '<img src=x>' }, { text: ['<img src=x>'], noElement: ['img'] }),
    limited('said-beside-hides-the-bar', { ...without(disk(), 'limit-text'), 'said-beside': '' }, {
      limitAt: 0.3, metersHeard: 0, notSaid: ['256 GiB free'], exposedToAt: ['name'],
    }),
    limited('said-beside-keeps-the-sentence', { ...disk(), 'label-hidden': '', 'said-beside': '' }, {
      limitAt: 0.3, metersHeard: 0, notSaid: ['Free disk', '256 GiB free'], exposedToAt: ['limit-text'],
      text: [floor], saidOnce: [floor],
    }),
    limited('said-beside-keeps-no-value', { ...without(disk(), 'value', 'valuetext'), 'label-hidden': '', 'said-beside': '' }, {
      exposedToAt: ['value'], saidOnce: ['Free disk'],
    }),
    limited('said-beside-keeps-out-of-range', { ...disk('600'), 'said-beside': '' }, { exposedToAt: ['value'] }),
  ],
};
