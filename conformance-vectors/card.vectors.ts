/**
 * Behavioral conformance vectors for the Card block (card and section card; a section card is built with the
 * `part` argument). Steps and keys: `plain-parts-harness-contract.md`.
 */
import type { ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/card';
const body = [{ element: 'p', text: 'Twelve jobs' }];

export const cardSuite: ConformanceVectorSuite = {
  standard: 'card',
  contract,
  vectors: [
    {
      id: 'card/heading/level-and-article', contract,
      steps: [{ do: 'render', part: 'card', attributes: { title: 'Queue', 'heading-level': '2' }, children: body }],
      expect: { role: 'article', heading: { level: 2, text: 'Queue' }, textInOrder: ['Queue', 'Twelve jobs'], pieces: ['card', 'header', 'name', 'body'], matchers: { heading: 'deep-equal', textInOrder: 'deep-equal', pieces: 'deep-equal' } },
      observeVia: ['role', 'heading', 'textInOrder', 'pieces'],
    },
    {
      id: 'card/heading/broken-level-is-3', contract,
      steps: [{ do: 'render', part: 'card', attributes: { title: 'Queue', 'heading-level': '2.5' }, children: body }],
      expect: { heading: { level: 3, text: 'Queue' }, matchers: { heading: 'deep-equal' } },
      observeVia: ['heading'],
    },
    {
      id: 'card/heading/empty-title-gives-none', contract,
      steps: [{ do: 'render', part: 'card', attributes: { title: '' }, children: body }],
      expect: { noHeading: true, text: ['Twelve jobs'], matchers: { text: 'deep-equal' } },
      observeVia: ['noHeading', 'text'],
    },
    {
      id: 'card/heading/no-tooltip', contract,
      steps: [{ do: 'render', part: 'card', attributes: { title: 'Queue' }, children: body }],
      expect: { noTooltip: true },
      observeVia: ['noTooltip'],
    },
    {
      id: 'card/heading/title-written-as-text', contract,
      steps: [{ do: 'render', part: 'card', attributes: { title: '<img src=x>' }, children: body }],
      expect: { text: ['<img src=x>'], noElement: ['img'], matchers: { text: 'deep-equal', noElement: 'deep-equal' } },
      observeVia: ['text', 'noElement'],
    },
    {
      id: 'card/section/named-is-a-region', contract,
      steps: [{ do: 'render', part: 'section-card', attributes: { 'aria-label': 'Ready' }, children: body }],
      expect: { role: 'region', name: 'Ready', text: ['Twelve jobs'], pieces: ['section-card'], matchers: { text: 'deep-equal', pieces: 'deep-equal' } },
      observeVia: ['role', 'name', 'text', 'pieces'],
    },
    {
      id: 'card/section/unnamed-is-no-region', contract,
      steps: [{ do: 'render', part: 'section-card', attributes: {}, children: body }],
      expect: { noRole: 'region', text: ['Twelve jobs'], matchers: { text: 'deep-equal' } },
      observeVia: ['noRole', 'text'],
    },
  ],
};
