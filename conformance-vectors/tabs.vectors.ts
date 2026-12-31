/**
 * Behavioral conformance vectors for Tabs (TB-1 to TB-13). Steps and keys: `tabs-harness-contract.md`.
 */
import type { ConformanceStep, ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/tabs';

/** One tab and its panel. `panel: false` is a tab with no panel; `group` puts a second group inside the panel. */
type Tab = {
  name: string;
  words: string;
  off?: 'disabled' | 'aria-disabled';
  panel?: 'text' | 'button' | 'field' | false;
  group?: Tab[];
};

const a: Tab = { name: 'a', words: 'Alpha' };
const b: Tab = { name: 'b', words: 'Beta' };
const c: Tab = { name: 'c', words: 'Gamma' };
const d: Tab = { name: 'd', words: 'Delta' };
const three = [a, b, c];

const render = (more: Record<string, unknown> = {}): ConformanceStep => ({
  do: 'render', label: 'Views', attributes: {}, tabs: three, ...more,
});
const focus = (on: string): ConformanceStep => ({ do: 'focus', on });
const key = (name: string, held?: 'Alt' | 'Control' | 'Meta'): ConformanceStep => ({ do: 'key', key: name, ...(held ? { held } : {}) });
const activate = (tab: string): ConformanceStep => ({ do: 'activate', tab });
const set = (name: string): ConformanceStep => ({ do: 'set', name });

const group = (id: string, steps: ConformanceStep[], expect: Record<string, unknown>) => {
  const deep = Object.keys(expect).filter((k) => typeof expect[k] === 'object' && expect[k] !== null);
  return {
    id: `tabs/group/${id}`,
    contract,
    steps,
    expect: { ...expect, matchers: Object.fromEntries(deep.map((k) => [k, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

/** Eight tabs with long names: much wider, together, than the 320 pixels that the narrow cases give them. */
const many: Tab[] = [
  'Overview', 'Open reviews', 'Recent changes', 'Release notes', 'Team members', 'Permissions', 'Integrations', 'Audit history',
].map((words, i) => ({ name: `t${i + 1}`, words }));
const narrow = (): ConformanceStep => render({ tabs: many, width: 320, attributes: { activation: 'manual' } });
const scrollList = (to: 'start' | 'middle' | 'end'): ConformanceStep => ({ do: 'scroll-list', to });
const scrollPagePast: ConformanceStep = { do: 'scroll-page' };

export const tabsSuite: ConformanceVectorSuite = {
  standard: 'tabs',
  contract,
  vectors: [
    group('first-tab-without-a-panel', [
      render({ tabs: [{ ...a, panel: false }, b, { ...c, panel: false }, d] }), focus('tab:b'), key('ArrowRight'),
    ], { selected: ['d'], shown: ['d'], events: ['b>d'], warned: true }),
    group('panel-without-a-tab', [render({ extraPanels: ['z'] })], { selected: ['a'], shown: ['a'], warned: true }),
    group('default-starts', [render({ attributes: { default: 'b' } })], { selected: ['b'], shown: ['b'], events: [] }),
    group('default-unknown-name', [render({ attributes: { default: 'z' } })], { selected: ['a'], shown: ['a'] }),
    group('default-names-a-disabled-tab', [
      render({ attributes: { default: 'b' }, tabs: [a, { ...b, off: 'disabled' }, c] }),
    ], { selected: ['a'], shown: ['a'] }),
    group('roles-and-names', [render()], {
      listRole: 'tablist', listName: 'Views', listVertical: false, tabRoles: ['a', 'b', 'c'], panelRoles: ['a', 'b', 'c'],
      selected: ['a'], controls: { a: 'a', b: 'b', c: 'c' }, panelNames: { a: 'Alpha', b: 'Beta', c: 'Gamma' },
    }),
    group('vertical-list-says-so', [render({ attributes: { orientation: 'vertical' } })], { listVertical: true }),
    group('list-without-a-name', [render({ label: null })], { warned: true }),
    group('chosen-and-focus-are-seen', [render(), focus('tab:a'), key('ArrowRight')], {
      marked: true, focusSeen: true,
    }),
    group('panel-with-a-button', [render({ tabs: [a, { ...b, panel: 'button' }, c] }), activate('b')], {
      tabStops: ['tab:b', 'control:b'],
    }),
    group('panel-with-only-text', [render(), activate('b')], { tabStops: ['tab:b', 'panel:b'] }),
    group('arrows-go-round', [render(), focus('tab:a'), key('ArrowLeft'), key('ArrowRight')], {
      events: ['a>c', 'c>a'], selected: ['a'], focused: 'tab:a',
    }),
    group('home-and-end', [render(), activate('b'), focus('tab:b'), key('End'), key('Home')], {
      events: ['a>b', 'b>c', 'c>a'], selected: ['a'], focused: 'tab:a',
    }),
    group('horizontal-list-leaves-up-and-down', [render(), focus('tab:a'), key('ArrowDown'), key('ArrowUp')], {
      selected: ['a'], focused: 'tab:a', leftToPage: [true, true],
    }),
    group('vertical-list-leaves-left-and-right', [
      render({ attributes: { orientation: 'vertical' } }), focus('tab:a'), key('ArrowDown'), key('ArrowRight'),
      key('ArrowLeft'),
    ], { events: ['a>b'], selected: ['b'], focused: 'tab:b', leftToPage: [false, true, true] }),
    group('right-to-left', [render({ dir: 'rtl' }), focus('tab:a'), key('ArrowLeft'), key('ArrowLeft'), key('ArrowRight')], {
      events: ['a>b', 'b>c', 'c>b'], selected: ['b'],
    }),
    group('key-with-a-modifier', [
      render(), focus('tab:a'), key('ArrowRight', 'Alt'), key('ArrowRight', 'Control'), key('ArrowRight', 'Meta'),
    ], { selected: ['a'], focused: 'tab:a', leftToPage: [true, true, true] }),
    group('key-in-a-text-field-in-the-list', [
      render({ listField: true }), focus('list-field'), key('ArrowRight'), key('End'), key('Home'),
    ], { selected: ['a'], focused: 'list-field', leftToPage: [true, true, true] }),
    group('manual-arrow-moves-the-focus-only', [
      render({ attributes: { activation: 'manual' } }), focus('tab:a'), key('ArrowRight'),
    ], { selected: ['a'], shown: ['a'], focused: 'tab:b', events: [] }),
    group('manual-enter-and-space-choose', [
      render({ attributes: { activation: 'manual' } }), focus('tab:a'), key('ArrowRight'), key('Enter'),
      key('ArrowRight'), key(' '),
    ], { selected: ['c'], shown: ['c'], events: ['a>b', 'b>c'] }),
    group('unknown-activation-is-automatic', [
      render({ attributes: { activation: 'sometimes' } }), focus('tab:a'), key('ArrowRight'),
    ], { selected: ['b'], shown: ['b'] }),
    group('setting-changed-or-group-moved', [
      render(), activate('b'), { do: 'change', attributes: { activation: 'manual' } },
      { do: 'change', attributes: { orientation: 'vertical' } }, { do: 'move' },
    ], { selected: ['b'], shown: ['b'], events: ['a>b'] }),
    group('arrows-pass-over-a-disabled-tab', [
      render({ tabs: [a, { ...b, off: 'disabled' }, { ...c, off: 'aria-disabled' }, d] }), focus('tab:a'),
      key('ArrowRight'), key('ArrowLeft'),
    ], { events: ['a>d', 'd>a'], selected: ['a'], focused: 'tab:a' }),
    group('disabled-tab-by-press-and-by-the-page', [
      render({ tabs: [a, { ...b, off: 'disabled' }, { ...c, off: 'aria-disabled' }] }), activate('b'), activate('c'),
      set('b'), set('c'),
    ], { selected: ['a'], shown: ['a'], events: [] }),
    group('typed-text-is-still-there', [
      render({ tabs: [{ ...a, panel: 'field' }, b, c] }), { do: 'type', panel: 'a', text: 'half a sentence' },
      activate('b'), activate('a'),
    ], { typed: 'half a sentence' }),
    group('event-comes-before-the-change', [render(), activate('b')], {
      events: ['a>b'], atEvent: { selected: ['a'], shown: ['a'], trigger: 'b' }, eventBubbles: true,
      eventCancelable: true, selected: ['b'],
    }),
    group('event-cancelled-in-automatic', [render({ cancel: true }), focus('tab:a'), key('ArrowRight')], {
      events: ['a>b'], selected: ['a'], shown: ['a'], focused: 'tab:a',
    }),
    group('event-cancelled-in-manual', [
      render({ cancel: true, attributes: { activation: 'manual' } }), focus('tab:b'), key('Enter'),
    ], { events: ['a>b'], selected: ['a'], shown: ['a'], focused: 'tab:b' }),
    group('event-cancelled-on-a-press', [render({ cancel: true }), focus('tab:a'), activate('b')], {
      events: ['a>b'], selected: ['a'], shown: ['a'], focused: 'tab:a',
    }),
    group('chosen-tab-pressed-again', [render(), activate('a')], { events: [], selected: ['a'] }),
    group('set-by-the-page', [render(), set('c'), set('z')], { selected: ['c'], shown: ['c'], events: [] }),
    group('group-in-a-panel', [
      render({ tabs: [{ ...a, group: [{ name: 'x', words: 'Xi' }, { name: 'y', words: 'Psi' }] }, b] }), focus('tab:x'),
      key('ArrowRight'),
    ], { selected: ['a', 'y'], shown: ['a', 'y'], focused: 'tab:y', events: ['x>y'] }),
    group('tab-added-later', [render(), { do: 'add', tab: d }, activate('d')], {
      selected: ['d'], shown: ['d'], events: ['a>d'],
    }),
    group('chosen-tab-removed', [
      render(), activate('b'), focus('tab:b'), { do: 'remove', tab: 'b' }, { do: 'remove', tab: 'c' },
    ], { selectedEach: [['c'], ['a']], shown: ['a'], focused: 'tab:a' }),
    group('narrow-list-scrolls-inside-itself', [narrow()], { sideScroll: false, listScrolls: true, tabRows: 1 }),
    group('narrow-list-shows-where-more-follows', [
      narrow(), scrollList('start'), scrollList('middle'), scrollList('end'),
    ], { moreEach: [['end'], ['start', 'end'], ['start']] }),
    group('tab-that-starts-comes-into-view', [
      render({ tabs: many, width: 320, below: true, attributes: { activation: 'manual', default: 't8' } }),
    ], { selected: ['t8'], chosenInView: true, pageMoved: false }),
    group('tab-chosen-by-the-page-comes-into-view', [narrow(), scrollPagePast, set('t8')], {
      selected: ['t8'], chosenInView: true, pageMoved: false,
    }),
    group('tab-with-the-focus-comes-into-view', [
      narrow(), focus('tab:t1'), key('End'),
    ], { focused: 'tab:t8', focusedInView: true }),
  ],
};
