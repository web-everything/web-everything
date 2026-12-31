/**
 * Behavioral conformance vectors for the Progress block. Steps and keys: `plain-parts-harness-contract.md`.
 */
import type { ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/progress';

/**
 * The cases of PG-7, a small and an almost full share, for a bar of either part: the Meter keeps the same rule.
 * `value` is of a `max` of 100.
 */
export const fillCases = (part: 'meter' | 'progress'): ConformanceVectorSuite['vectors'] => {
  const of = (
    id: string,
    value: string,
    expect: Record<string, unknown>,
    { barWidth = 300, rtl = false, dark = false }: { barWidth?: number; rtl?: boolean; dark?: boolean } = {},
  ) => ({
    id: `${part}/fill/${id}`,
    contract: `@webeverything/${part}`,
    steps: [{
      do: 'render', barWidth, ...(rtl ? { direction: 'rtl' } : {}), ...(dark ? { scheme: 'dark' } : {}),
      attributes: { label: 'Disk', value, max: '100', valuetext: `${value}% used` },
    }],
    expect,
    observeVia: Object.keys(expect),
  });
  const words = (value: string) => ({ valueNow: Number(value), valueText: `${value}% used` });
  return [
    of('zero-draws-none', '0', { filled: 'none', unfilled: 'seen', ...words('0') }),
    of('far-below-one-percent-is-seen', '0.001', { filled: 'seen', unfilled: 'seen', fillSide: 'left', ...words('0.001') }),
    of('just-below-max-is-not-full', '99.999', { filled: 'seen', unfilled: 'seen', ...words('99.999') }),
    of('empty-on-a-dark-page', '0', { filled: 'none', unfilled: 'seen', emptyUnlikeFull: true, ...words('0') }, { dark: true }),
    of('max-is-full', '100', { filled: 'seen', unfilled: 'none', ...words('100') }),
    of('small-from-the-right', '0.001', { filled: 'seen', fillSide: 'right' }, { rtl: true }),
    of('almost-full-from-the-right', '99.999', { unfilled: 'seen', fillSide: 'right' }, { rtl: true }),
    of('small-on-a-very-narrow-bar', '0.001', { filled: 'seen' }, { barWidth: 3 }),
    of('almost-full-on-a-very-narrow-bar', '99.999', { filled: 'seen' }, { barWidth: 3 }),
  ];
};

export const progressSuite: ConformanceVectorSuite = {
  standard: 'progress',
  contract,
  vectors: [
    {
      id: 'progress/value/named-with-words', contract,
      description: 'The words beside the bar are the host\'s duty (PG-3) and are not graded here.',
      steps: [{ do: 'render', attributes: { label: 'Plan', value: '3', max: '4', valuetext: '3 of 4 steps' } }],
      expect: { role: 'progressbar', name: 'Plan', valueNow: 3, valueMax: 4, valueText: '3 of 4 steps', text: ['Plan'], pieces: ['progress', 'name', 'bar'], matchers: { text: 'deep-equal', pieces: 'deep-equal' } },
      observeVia: ['role', 'name', 'valueNow', 'valueMax', 'valueText', 'text', 'pieces'],
    },
    {
      id: 'progress/value/none-is-under-way', contract,
      steps: [{ do: 'render', attributes: { label: 'Upload' } }],
      expect: { role: 'progressbar', name: 'Upload', valueNow: null, noNativeValue: true },
      observeVia: ['role', 'name', 'valueNow', 'noNativeValue'],
    },
    {
      id: 'progress/value/empty-is-under-way', contract,
      steps: [{ do: 'render', attributes: { label: 'Upload', value: '' } }],
      expect: { role: 'progressbar', name: 'Upload', valueNow: null, noNativeValue: true },
      observeVia: ['role', 'name', 'valueNow', 'noNativeValue'],
    },
    {
      id: 'progress/range/above-max-keeps-the-words', contract,
      steps: [{ do: 'render', attributes: { label: 'Plan', value: '5', max: '4' } }],
      expect: { role: 'progressbar', valueNow: 4, valueMax: 4, valueTextHas: ['5'], text: ['Plan', '5'], matchers: { valueTextHas: 'deep-equal', text: 'deep-equal' } },
      observeVia: ['role', 'valueNow', 'valueMax', 'valueTextHas', 'text'],
    },
    {
      id: 'progress/range/below-zero-keeps-the-words', contract,
      steps: [{ do: 'render', attributes: { label: 'Plan', value: '-1', max: '4' } }],
      expect: { role: 'progressbar', valueNow: 0, valueTextHas: ['-1'], text: ['Plan', '-1'], matchers: { valueTextHas: 'deep-equal', text: 'deep-equal' } },
      observeVia: ['role', 'valueNow', 'valueTextHas', 'text'],
    },
    {
      id: 'progress/unreadable/value', contract,
      steps: [{ do: 'render', attributes: { label: 'Plan', value: 'half', max: '4' } }],
      expect: { noRole: 'progressbar', missing: 'unreadable', text: ['Plan'], partWords: true, matchers: { text: 'deep-equal' } },
      observeVia: ['noRole', 'missing', 'text', 'partWords'],
    },
    {
      id: 'progress/unreadable/name-hidden-from-sight', contract,
      description: 'Faulty samples: a part that leaves the label out where there is no bar, one that shows it, and one that hides its words with it.',
      steps: [{ do: 'render', attributes: { label: 'Yearly plan', 'label-hidden': '', value: 'half', max: '4' } }],
      expect: { noRole: 'progressbar', missing: 'unreadable', saidOnce: ['Yearly plan'], noText: ['Yearly plan'], partWords: true, exposedToAt: ['value'], matchers: { saidOnce: 'deep-equal', noText: 'deep-equal', exposedToAt: 'deep-equal' } },
      observeVia: ['noRole', 'missing', 'saidOnce', 'noText', 'partWords', 'exposedToAt'],
    },
    {
      id: 'progress/unreadable/max-zero', contract,
      steps: [{ do: 'render', attributes: { label: 'Plan', value: '3', max: '0' } }],
      expect: { noRole: 'progressbar', missing: 'unreadable', text: ['Plan'], partWords: true, matchers: { text: 'deep-equal' } },
      observeVia: ['noRole', 'missing', 'text', 'partWords'],
    },
    {
      id: 'progress/name/written-as-text', contract,
      steps: [{ do: 'render', attributes: { label: '<img src=x>', value: '0.5' } }],
      expect: { role: 'progressbar', name: '<img src=x>', noElement: ['img'], matchers: { noElement: 'deep-equal' } },
      observeVia: ['role', 'name', 'noElement'],
    },
    {
      id: 'progress/name/hidden-from-sight', contract,
      description: 'Faulty samples: a part that ignores label-hidden, one that leaves the name out, and one that hides its words with the name.',
      steps: [{ do: 'render', attributes: { label: 'Plan', 'label-hidden': '', value: '7', max: '4' } }],
      expect: { role: 'progressbar', name: 'Plan', text: ['7'], noText: ['Plan'], matchers: { text: 'deep-equal', noText: 'deep-equal' } },
      observeVia: ['role', 'name', 'text', 'noText'],
    },
    ...fillCases('progress'),
  ],
};
