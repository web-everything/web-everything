/**
 * Behavioral conformance vectors for the Disclosure block. Steps and keys: `plain-parts-harness-contract.md`.
 */
import type { ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/disclosure';
const body = [{ element: 'p', text: 'Inside' }];
const render = (attributes: Record<string, string>, children: ReadonlyArray<Record<string, string>> = body) =>
  ({ do: 'render', attributes, children });

export const disclosureSuite: ConformanceVectorSuite = {
  standard: 'disclosure',
  contract,
  vectors: [
    {
      id: 'disclosure/state/starts-closed', contract,
      steps: [render({ summary: 'Jobs', count: '12' })],
      expect: { expanded: false, nameInOrder: ['Jobs', '12'], pieces: ['disclosure', 'control', 'count', 'body'], matchers: { nameInOrder: 'deep-equal', pieces: 'deep-equal' } },
      observeVia: ['expanded', 'nameInOrder', 'pieces'],
    },
    {
      id: 'disclosure/state/open-attribute', contract,
      steps: [render({ summary: 'Jobs', open: '' })],
      expect: { expanded: true, text: ['Jobs', 'Inside'], matchers: { text: 'deep-equal' } },
      observeVia: ['expanded', 'text'],
    },
    {
      id: 'disclosure/activate/click-opens', contract,
      steps: [render({ summary: 'Jobs' }), { do: 'activate', with: 'click' }],
      expect: { expanded: true },
      observeVia: ['expanded'],
    },
    {
      id: 'disclosure/activate/enter-opens-and-keeps-focus', contract,
      steps: [render({ summary: 'Jobs' }), { do: 'activate', with: 'Enter' }],
      expect: { expanded: true, focused: 'control' },
      observeVia: ['expanded', 'focused'],
    },
    {
      id: 'disclosure/activate/space-closes-and-keeps-focus', contract,
      steps: [render({ summary: 'Jobs', open: '' }), { do: 'activate', with: 'Space' }],
      expect: { expanded: false, focused: 'control' },
      observeVia: ['expanded', 'focused'],
    },
    {
      id: 'disclosure/group/starts-as-set', contract,
      steps: [
        render({ summary: 'Open jobs', name: 'jobs', open: '' }),
        render({ summary: 'Done jobs', name: 'jobs' }),
      ],
      expect: { expandedEach: [true, false], matchers: { expandedEach: 'deep-equal' } },
      observeVia: ['expandedEach'],
    },
    {
      id: 'disclosure/group/opening-one-closes-the-other', contract,
      steps: [
        render({ summary: 'Open jobs', name: 'jobs', open: '' }),
        render({ summary: 'Done jobs', name: 'jobs' }),
        { do: 'activate', with: 'click' },
      ],
      expect: { expandedEach: [false, true], matchers: { expandedEach: 'deep-equal' } },
      observeVia: ['expandedEach'],
    },
    {
      id: 'disclosure/count/shown-of', contract,
      steps: [render({ summary: 'Jobs', count: '12', shown: '3' })],
      expect: { nameInOrder: ['Jobs', '3', '12'], nameLacks: ['312', '3 12'], matchers: { nameInOrder: 'deep-equal', nameLacks: 'deep-equal' } },
      observeVia: ['nameInOrder', 'nameLacks'],
    },
    {
      id: 'disclosure/count/shown-not-smaller', contract,
      steps: [render({ summary: 'Jobs', count: '12', shown: '13' })],
      expect: { nameInOrder: ['Jobs', '12'], nameLacks: ['13'], matchers: { nameInOrder: 'deep-equal', nameLacks: 'deep-equal' } },
      observeVia: ['nameInOrder', 'nameLacks'],
    },
    {
      id: 'disclosure/count/empty-is-no-count', contract,
      steps: [render({ summary: 'Jobs', count: '' })],
      expect: { missing: null, name: 'Jobs' },
      observeVia: ['missing', 'name'],
    },
    {
      id: 'disclosure/count/unreadable', contract,
      steps: [render({ summary: 'Jobs', count: 'many' })],
      expect: { missing: 'unreadable', missingWords: ['many'], matchers: { missingWords: 'deep-equal' } },
      observeVia: ['missing', 'missingWords'],
    },
    {
      id: 'disclosure/name/no-summary-still-named', contract,
      steps: [render({})],
      expect: { named: true },
      observeVia: ['named'],
    },
    {
      id: 'disclosure/empty/says-so', contract,
      steps: [render({ summary: 'Jobs', open: '' }, [])],
      expect: { pieces: ['empty'], pieceWords: ['empty'], matchers: { pieces: 'deep-equal', pieceWords: 'deep-equal' } },
      observeVia: ['pieces', 'pieceWords'],
    },
    {
      id: 'disclosure/empty/text-alone-is-content', contract,
      steps: [render({ summary: 'Jobs', open: '' }, [{ text: 'Only words' }])],
      expect: { contentText: 'Only words' },
      observeVia: ['contentText'],
    },
    {
      id: 'disclosure/text/summary-written-as-text', contract,
      steps: [render({ summary: '<img src=x>' })],
      expect: { nameHas: ['<img src=x>'], noElement: ['img'], matchers: { nameHas: 'deep-equal', noElement: 'deep-equal' } },
      observeVia: ['nameHas', 'noElement'],
    },
  ],
};
