/**
 * Behavioral conformance vectors for the Card block (card and section card; a section card is built with the
 * `part` argument). Steps and keys: `plain-parts-harness-contract.md`.
 */
import type { ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/card';
const body = [{ element: 'p', text: 'Twelve jobs' }];
/** Several children, each with an id by which a driver knows its own element again. */
const three = [
  { id: 'first', element: 'p', text: 'Twelve jobs' },
  { id: 'second', element: 'p', text: 'Two late' },
  { id: 'third', element: 'p', text: 'None failed' },
];
const inOrder = ['Twelve jobs', 'Two late', 'None failed'];
const ids = ['first', 'second', 'third'];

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
      expect: { noHeading: true, noPieces: ['header', 'name'], text: ['Twelve jobs'], matchers: { noPieces: 'deep-equal', text: 'deep-equal' } },
      observeVia: ['noHeading', 'noPieces', 'text'],
    },
    {
      id: 'card/heading/no-title-gives-none', contract,
      steps: [{ do: 'render', part: 'card', attributes: {}, children: body }],
      expect: { role: 'article', noHeading: true, noPieces: ['header', 'name'], text: ['Twelve jobs'], matchers: { noPieces: 'deep-equal', text: 'deep-equal' } },
      observeVia: ['role', 'noHeading', 'noPieces', 'text'],
    },
    {
      id: 'card/body/children-in-order-and-kept', contract,
      steps: [{ do: 'render', part: 'card', attributes: { title: 'Queue' }, children: three }],
      expect: { textInOrder: inOrder, elementsKept: ids, matchers: { textInOrder: 'deep-equal', elementsKept: 'deep-equal' } },
      observeVia: ['textInOrder', 'elementsKept'],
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
    {
      id: 'card/section/named-by-another-element', contract,
      steps: [
        { do: 'page', id: 'heading', text: 'Ready' },
        { do: 'render', part: 'section-card', attributes: { 'aria-labelledby': 'heading' }, children: three },
      ],
      expect: { role: 'region', name: 'Ready', textInOrder: inOrder, elementsKept: ids, matchers: { textInOrder: 'deep-equal', elementsKept: 'deep-equal' } },
      observeVia: ['role', 'name', 'textInOrder', 'elementsKept'],
    },
  ],
};
