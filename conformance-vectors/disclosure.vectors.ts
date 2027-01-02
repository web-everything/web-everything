/**
 * Behavioral conformance vectors for the Disclosure block. Steps and keys: `plain-parts-harness-contract.md`.
 */
import type { ConformanceStep, ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/disclosure';
const body = [{ element: 'p', text: 'Inside' }];
const render = (attributes: Record<string, string>, children: ReadonlyArray<Record<string, string | boolean>> = body) =>
  ({ do: 'render', attributes, children });

/** An element of the page's own for the summary. The driver gives it to the tag in the slot `summary`. */
const el = (id: string, more: Record<string, string>) => ({ id, slot: 'summary', element: 'span', ...more });
const set = (what: Record<string, unknown>) => ({ do: 'set', ...what });
const vector = (id: string, steps: ConformanceStep[], expect: Record<string, unknown>) => {
  const lists = Object.keys(expect).filter((key) => Array.isArray(expect[key]) || key === 'heading');
  return {
    id: `disclosure/${id}`, contract, steps,
    expect: { ...expect, matchers: Object.fromEntries(lists.map((key) => [key, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

export const disclosureSuite: ConformanceVectorSuite = {
  standard: 'disclosure',
  contract,
  vectors: [
    {
      id: 'disclosure/state/starts-closed', contract,
      steps: [render({ summary: 'Jobs', count: '12' })],
      expect: { expanded: false, expandedState: false, nameInOrder: ['Jobs', '12'], pieces: ['disclosure', 'control', 'count', 'body'], matchers: { nameInOrder: 'deep-equal', pieces: 'deep-equal' } },
      observeVia: ['expanded', 'expandedState', 'nameInOrder', 'pieces'],
    },
    {
      id: 'disclosure/state/open-attribute', contract,
      steps: [render({ summary: 'Jobs', open: '' })],
      expect: { expanded: true, expandedState: true, text: ['Jobs', 'Inside'], matchers: { text: 'deep-equal' } },
      observeVia: ['expanded', 'expandedState', 'text'],
    },
    {
      id: 'disclosure/activate/click-opens', contract,
      steps: [render({ summary: 'Jobs' }), { do: 'activate', with: 'click' }],
      expect: { expanded: true, expandedState: true },
      observeVia: ['expanded', 'expandedState'],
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
      expect: { expanded: false, expandedState: false, focused: 'control' },
      observeVia: ['expanded', 'expandedState', 'focused'],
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
      expect: { nameHas: ['3 of 12'], nameInOrder: ['Jobs', '3', '12'], nameLacks: ['312', '3 12'], matchers: { nameHas: 'deep-equal', nameInOrder: 'deep-equal', nameLacks: 'deep-equal' } },
      observeVia: ['nameHas', 'nameInOrder', 'nameLacks'],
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
      expect: { named: true, controlWords: true },
      observeVia: ['named', 'controlWords'],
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

    // A count of 0, a `shown` that is left out, and counts that are no whole number of 0 or more (DC-3).
    vector('count/zero', [render({ summary: 'Jobs', count: '0' })], { missing: null, nameInOrder: ['Jobs', '0'] }),
    vector('count/shown-none', [render({ summary: 'Jobs', count: '12', shown: '0' })], {
      missing: null, nameHas: ['0 of 12'], nameInOrder: ['Jobs', '0', '12'], nameLacks: ['012', '0 12'],
    }),
    vector('count/shown-equal', [render({ summary: 'Jobs', count: '12', shown: '12' })], {
      nameInOrder: ['Jobs', '12'], nameLacks: ['of 12', '12 12', '1212'],
    }),
    vector('count/shown-unreadable', [render({ summary: 'Jobs', count: '12', shown: 'few' })], {
      missing: null, nameInOrder: ['Jobs', '12'], nameLacks: ['few', 'of 12'],
    }),
    vector('count/negative', [render({ summary: 'Jobs', count: '-3' })], {
      missing: 'unreadable', missingWords: ['-3'],
    }),
    vector('count/fraction', [render({ summary: 'Jobs', count: '2.5' })], {
      missing: 'unreadable', missingWords: ['2.5'],
    }),
    vector('count/with-a-unit', [render({ summary: 'Jobs', count: '3 GiB' })], {
      missing: 'unreadable', missingWords: ['3 GiB'],
    }),

    // A section of another `name` is no part of the group (DC-1), and spaces are no content (DC-4).
    vector('group/another-name-stays-open', [
      render({ summary: 'Open jobs', name: 'jobs', open: '' }), render({ summary: 'Teams', name: 'teams' }),
      { do: 'activate', with: 'click' },
    ], { expandedEach: [true, true] }),
    vector('empty/spaces-say-so', [render({ summary: 'Jobs', open: '' }, [{ text: '   ' }])], {
      pieces: ['empty'], pieceWords: ['empty'],
    }),

    // Tab reaches each control and passes over what is closed (DC-5): the second stop is the second section's control.
    vector('keyboard/tab-passes-closed-content', [
      render({ summary: 'Jobs' }, [{ element: 'button', text: 'Copy' }]), render({ summary: 'Teams' }),
      { do: 'key', key: 'Tab' }, { do: 'key', key: 'Tab' },
    ], { focused: 'control' }),

    // The page's own element in the summary (DC-8).
    vector('summary/element-instead-of-the-text', [
      render({ summary: 'Old name', count: '12' }, [...body, el('e', { text: 'Waiting' })]),
    ], {
      textInOrder: ['Waiting', '12'], noText: ['Old name'], nameInOrder: ['Waiting', '12'], nameLacks: ['Old name'],
      elementsKept: ['e'], warned: false,
    }),
    vector('summary/two-in-their-order', [
      render({ count: '12' }, [el('a', { text: 'Reviews' }), ...body, el('b', { text: 'Late' })]),
    ], { textInOrder: ['Reviews', 'Late', '12'], nameInOrder: ['Reviews', 'Late', '12'] }),
    vector('summary/a-heading-stays-one', [render({}, [el('e', { element: 'h3', text: 'Reviews' }), ...body])], {
      heading: { level: 3, text: 'Reviews' },
    }),
    vector('summary/a-drawing-with-a-name', [render({}, [el('e', { name: 'Late' }), ...body])], {
      nameHas: ['Late'], warned: false,
    }),
    vector('summary/nothing-to-say', [render({}, [el('e', { text: '' }), ...body])], {
      named: true, controlWords: true, warned: true,
    }),
    vector('summary/a-decoration-alone-says-nothing', [
      render({}, [{ ...el('e', { text: '' }), decoration: true }, ...body]),
    ], { named: true, controlWords: true, warned: true }),
    vector('summary/a-button-in-it-warns', [
      render({}, [el('e', { element: 'button', text: 'Copy' }), ...body]),
    ], { warned: true }),
    vector('summary/is-no-content', [render({ open: '' }, [el('e', { text: 'Reviews' })])], {
      pieces: ['empty'], pieceWords: ['empty'],
    }),

    // What the page changes later (DC-6, DC-9).
    vector('later/words-of-the-element', [
      render({ count: '12' }, [el('e', { text: 'Waiting' }), ...body]), { do: 'reword', element: 'e', words: 'Done' },
    ], { textInOrder: ['Done', '12'], nameInOrder: ['Done', '12'], nameLacks: ['Waiting'] }),
    vector('later/element-taken-out', [
      render({ summary: 'Jobs', count: '12' }, [el('e', { text: 'Waiting' }), ...body]), { do: 'take-out', element: 'e' },
    ], { textInOrder: ['Jobs', '12'], nameInOrder: ['Jobs', '12'], nameLacks: ['Waiting'] }),
    vector('later/element-given', [
      render({ summary: 'Jobs', count: '12' }), { do: 'give', element: el('e', { text: 'Waiting' }) },
    ], { textInOrder: ['Waiting', '12'], noText: ['Jobs'], nameLacks: ['Jobs'], elementsKept: ['e'] }),
    vector('later/name-and-count-while-open', [
      render({ summary: 'Jobs', count: '12', shown: '3' }), { do: 'activate', with: 'Enter' },
      set({ attributes: { summary: 'Tasks', count: '45', shown: null } }),
    ], {
      nameInOrder: ['Tasks', '45'], nameLacks: ['Jobs', '12', '3'], expanded: true, focused: 'control', contentText: 'Inside',
    }),
    vector('later/count-turns-unreadable', [
      render({ summary: 'Jobs', count: '12' }), set({ attributes: { count: 'many' } }),
    ], { missing: 'unreadable', missingWords: ['many'] }),
    vector('later/open-attribute-set', [render({ summary: 'Jobs' }), set({ attributes: { open: '' } })], {
      expanded: true, openSaid: [true, true],
    }),
    vector('later/open-attribute-taken-away', [
      render({ summary: 'Jobs', open: '' }), set({ attributes: { open: null } }),
    ], { expanded: false, openSaid: [false, false] }),
    vector('later/open-property-set', [render({ summary: 'Jobs' }), set({ properties: { open: true } })], {
      expanded: true, openSaid: [true, true],
    }),
    vector('later/open-set-on-the-piece', [
      render({ summary: 'Jobs' }), set({ piece: 'disclosure', properties: { open: true } }),
    ], { expanded: true, openSaid: [true, true] }),
    vector('later/open-follows-the-reader', [
      render({ summary: 'Jobs', open: '' }), { do: 'activate', with: 'click' },
    ], { expanded: false, openSaid: [false, false] }),
    vector('later/opened-again-after-the-reader', [
      render({ summary: 'Jobs', open: '' }), { do: 'activate', with: 'click' }, set({ properties: { open: true } }),
    ], { expanded: true, openSaid: [true, true] }),
    vector('later/open-follows-the-group', [
      render({ summary: 'Open jobs', name: 'jobs' }), render({ summary: 'Done jobs', name: 'jobs', open: '' }),
      set({ at: 0, properties: { open: true } }),
    ], { expandedEach: [true, false], openSaid: [false, false] }),
    vector('later/joins-a-group', [
      render({ summary: 'Open jobs', name: 'jobs', open: '' }), render({ summary: 'Done jobs' }),
      set({ attributes: { name: 'jobs' } }), { do: 'activate', with: 'click' },
    ], { expandedEach: [false, true] }),
  ],
};
