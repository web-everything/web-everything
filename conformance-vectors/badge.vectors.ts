/**
 * Behavioral conformance vectors for the Badge block. Steps and keys: `plain-parts-harness-contract.md`.
 */
import type { ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/badge';

export const badgeSuite: ConformanceVectorSuite = {
  standard: 'badge',
  contract,
  vectors: [
    {
      id: 'badge/label/words-and-tone', contract,
      steps: [{ do: 'render', attributes: { tone: 'error' }, text: 'Broken' }],
      expect: { text: ['Broken'], tone: 'error', pieces: ['badge'], noRole: 'status', matchers: { text: 'deep-equal', pieces: 'deep-equal' } },
      observeVia: ['text', 'tone', 'pieces', 'noRole'],
    },
    {
      id: 'badge/tone/unknown-word-is-neutral', contract,
      steps: [{ do: 'render', attributes: { tone: 'danger' }, text: 'Stale' }],
      expect: { text: ['Stale'], tone: 'neutral', matchers: { text: 'deep-equal' } },
      observeVia: ['text', 'tone'],
    },
    {
      id: 'badge/icon/mark-before-the-words', contract,
      steps: [{ do: 'render', attributes: { tone: 'success', icon: '✓' }, text: 'Done' }],
      expect: { textInOrder: ['✓', 'Done'], pieces: ['marker', 'value'], hiddenFromAt: ['marker'], matchers: { textInOrder: 'deep-equal', pieces: 'deep-equal', hiddenFromAt: 'deep-equal' } },
      observeVia: ['textInOrder', 'pieces', 'hiddenFromAt'],
    },
    {
      id: 'badge/icon/written-as-text', contract,
      steps: [{ do: 'render', attributes: { icon: '<img src=x>' }, text: 'Open' }],
      expect: { textInOrder: ['<img src=x>', 'Open'], noElement: ['img'], matchers: { textInOrder: 'deep-equal', noElement: 'deep-equal' } },
      observeVia: ['textInOrder', 'noElement'],
    },
    {
      id: 'badge/label/written-as-text', contract,
      steps: [{ do: 'render', attributes: {}, text: '<b>x</b>' }],
      expect: { text: ['<b>x</b>'], noElement: ['b'], matchers: { text: 'deep-equal', noElement: 'deep-equal' } },
      observeVia: ['text', 'noElement'],
    },
    {
      id: 'badge/label/empty-draws-nothing', contract,
      steps: [{ do: 'render', attributes: { tone: 'error', icon: '!' }, text: '' }],
      expect: { drawn: false },
      observeVia: ['drawn'],
    },
  ],
};
