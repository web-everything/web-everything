/**
 * Behavioral conformance vectors for the Meter block. Steps and keys: `plain-parts-harness-contract.md`.
 */
import type { ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/meter';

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
  ],
};
