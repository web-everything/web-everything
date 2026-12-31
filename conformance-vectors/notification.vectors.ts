/**
 * Behavioral conformance vectors for Notification (NT-1 to NT-12). Steps and keys:
 * `notification-harness-contract.md`.
 */
import type { ConformanceStep, ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/notification';

const render = (attributes: Record<string, string> = {}): ConformanceStep => ({ do: 'render', attributes });
const stack = (limit: number) => render({ 'stack-limit': String(limit) });
const show = (message: string, more: Record<string, unknown> = {}): ConformanceStep => ({ do: 'show', message, ...more });
/** A notification of kind `info` with an id, that stays. */
const stays = (id: string, message: string, more: Record<string, unknown> = {}) =>
  show(message, { id, severity: 'info', duration: 'indefinite', ...more });
const wait = (time: 'short' | 'long', part?: 'half' | 'three-quarters'): ConformanceStep => ({
  do: 'wait', time, ...(part ? { part } : {}),
});
const look: ConformanceStep = { do: 'look' };
const point = (on: 'region' | 'page'): ConformanceStep => ({ do: 'point', on });
const focus = (on: string): ConformanceStep => ({ do: 'focus', on });
const activate = (on: string): ConformanceStep => ({ do: 'activate', on });
const escape: ConformanceStep = { do: 'key', key: 'Escape' };
const pageHidden = (hidden: boolean): ConformanceStep => ({ do: 'visibility', hidden });
const dismiss = (id: string): ConformanceStep => ({ do: 'dismiss', id });
const cover: ConformanceStep = { do: 'cover' };

const undo = { label: 'Undo', id: 'undo' };
const four = (more: Record<string, unknown> = {}) => [
  show('Saved', { severity: 'info', ...more }),
  show('Sent', { severity: 'success', ...more }),
  show('Low space', { severity: 'warning', ...more }),
  show('Failed', { severity: 'error', ...more }),
];

const region = (id: string, steps: ConformanceStep[], expect: Record<string, unknown>) => {
  const deep = Object.keys(expect).filter((k) => typeof expect[k] === 'object' && expect[k] !== null);
  return {
    id: `notification/region/${id}`,
    contract,
    steps,
    expect: { ...expect, matchers: Object.fromEntries(deep.map((k) => [k, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

export const notificationSuite: ConformanceVectorSuite = {
  standard: 'notification',
  contract,
  vectors: [
    region('empty-region', [render()], { drawn: false, pressThrough: true, landmark: true, named: true }),
    region('label-changed-later', [
      render({ label: 'Updates' }), show('Saved'), { do: 'change', attributes: { label: 'News' } },
    ], { name: 'News' }),
    region('showing-takes-no-focus', [
      render(), focus('page:button'), show('Failed', { severity: 'error', action: { label: 'Retry', id: 'retry' } }),
    ], { focused: 'page:button' }),
    region('ids', [stack(3), show('One'), show('Two', { id: 'two' }), show('Three'), { do: 'dismiss', of: 1 }], {
      returned: ['new', 'two', 'new'], shown: ['Two', 'Three'],
    }),
    // The page's own ids may look like the ones that a part makes up. No made-up one may take such a one over.
    region('an-id-of-the-page-is-never-made-up', [
      stack(5), show('One', { id: 'made-2' }), show('Two'), show('Three'), show('Four'),
    ], { returned: ['made-2', 'new', 'new', 'new'], shown: ['One', 'Two', 'Three', 'Four'] }),
    region('markup-is-text', [render(), show('<b>Bold</b> <img src=x>')], {
      shown: ['<b>Bold</b> <img src=x>'], noElement: ['b', 'img'],
    }),
    region('unknown-severity', [render(), show('Odd', { id: 'a', severity: 'fatal' }), wait('short')], {
      events: ['shown a info', 'dismissed a timeout'], said: ['politely: Odd'],
    }),
    region('danger-is-error', [render(), stays('a', 'Failed', { severity: 'danger' })], {
      events: ['shown a error'], said: ['at once: Failed'],
    }),
    region('danger-stays-as-long-as-an-error', [
      render(), show('Failed', { severity: 'danger' }), wait('short'), look, wait('long'),
    ], { shownEach: [['Failed']], shown: [] }),
    region('unknown-duration', [
      render(), show('Low space', { severity: 'warning', duration: 'forever' }), wait('short'), look, wait('long'),
    ], { shownEach: [['Low space']], shown: [] }),
    region('same-id-while-shown', [
      stack(2), show('Saving', { id: 's', severity: 'info' }), wait('short', 'three-quarters'),
      show('Saved', { id: 's', severity: 'info' }), wait('short', 'half'), look,
      show('Saved', { id: 's', severity: 'info' }),
    ], {
      shown: ['Saved'], shownEach: [['Saved']], said: ['politely: Saving', 'politely: Saved'],
      events: ['shown s info'], returned: ['s', 's', 's'],
    }),
    region('same-id-while-waiting', [
      stack(2), stays('a', 'One'), stays('b', 'Two'), stays('c', 'Three'), stays('d', 'Four'),
      stays('c', 'Three, changed'), dismiss('a'),
    ], {
      shown: ['Two', 'Three, changed'], said: ['politely: One', 'politely: Two', 'politely: Three, changed'],
    }),
    region('said-politely-or-at-once', [
      stack(4), ...four({ duration: 'indefinite' }).slice(0, 3),
      show('Failed', { severity: 'error', action: { label: 'Retry', id: 'retry' } }),
    ], { said: ['politely: Saved', 'politely: Sent', 'at once: Low space', 'at once: Failed Retry'] }),
    region('first-one-after-loading', [render(), show('Saved', { id: 'a', atLoad: true })], {
      said: ['politely: Saved'], events: ['shown a info'],
    }),
    region('kind-without-colour', [stack(4), ...four({ duration: 'indefinite' })], {
      marked: true, kindTold: ['Low space', 'Failed'],
    }),
    region('replaced-at-one', [render(), stays('a', 'One'), stays('b', 'Two')], {
      shown: ['Two'], events: ['shown a info', 'dismissed a replaced', 'shown b info'],
    }),
    region('stack-and-waiting', [
      stack(2), stays('a', 'One'), stays('b', 'Two'), stays('c', 'Three'), stays('d', 'Four'), look, dismiss('a'),
    ], {
      shownEach: [['One', 'Two']], shown: ['Two', 'Three'],
      events: ['shown a info', 'shown b info', 'dismissed a programmatic', 'shown c info'],
    }),
    region('limit-not-a-whole-number', [render({ 'stack-limit': '2.5' }), stays('a', 'One'), stays('b', 'Two')], {
      shown: ['Two'], events: ['shown a info', 'dismissed a replaced', 'shown b info'],
    }),
    region('limit-of-zero', [render({ 'stack-limit': '0' }), stays('a', 'One'), stays('b', 'Two')], {
      shown: ['Two'], events: ['shown a info', 'dismissed a replaced', 'shown b info'],
    }),
    region('limit-below-zero', [render({ 'stack-limit': '-2' }), stays('a', 'One'), stays('b', 'Two')], {
      shown: ['Two'], events: ['shown a info', 'dismissed a replaced', 'shown b info'],
    }),
    region('times-without-a-duration', [stack(4), ...four(), wait('short'), look, wait('long')], {
      shownEach: [['Low space', 'Failed']], shown: [],
    }),
    region('times-as-given', [
      stack(3), show('Slow', { severity: 'info', duration: 'long' }),
      show('Quick', { severity: 'error', duration: 'short' }),
      show('Stays', { severity: 'info', duration: 'indefinite' }), wait('short'), look, wait('long'),
    ], { shownEach: [['Slow', 'Stays']], shown: ['Stays'] }),
    region('with-an-action-it-stays', [
      render(), show('Deleted', { severity: 'info', duration: 'short', action: undo }), wait('long'),
    ], { shown: ['Deleted'] }),
    region('time-stands-still-under-the-pointer', [
      render(), show('Saved'), wait('short', 'three-quarters'), point('region'), wait('long'), look, point('page'), look,
      wait('short', 'half'),
    ], { shownEach: [['Saved'], ['Saved']], shown: [] }),
    region('time-stands-still-with-the-focus', [
      render(), show('Saved'), focus('page:button'), wait('short', 'three-quarters'), focus('close:Saved'),
      wait('long'), look, focus('page:button'), look, wait('short', 'half'),
    ], { shownEach: [['Saved'], ['Saved']], shown: [] }),
    region('time-stands-still-on-a-hidden-page', [
      render(), show('Saved'), wait('short', 'three-quarters'), pageHidden(true), wait('long'), look,
      pageHidden(false), look, wait('short', 'half'),
    ], { shownEach: [['Saved'], ['Saved']], shown: [] }),
    region('focused-one-closed-and-time-runs', [
      stack(2), show('One'), show('Two'), wait('short', 'three-quarters'), focus('page:button'), focus('close:Two'),
      activate('close:Two'), wait('short', 'half'),
    ], { shown: [] }),
    region('close-button', [stack(2), stays('a', 'One'), stays('b', 'Two'), activate('close:One')], {
      shown: ['Two'], closeNamed: ['Two'], events: ['shown a info', 'shown b info', 'dismissed a user'],
    }),
    region('escape-in-and-outside-the-region', [
      stack(2), stays('a', 'One'), stays('b', 'Two'), focus('page:button'), escape, focus('close:One'), escape,
    ], { shown: ['Two'], leftToPage: [true, false] }),
    region('focus-goes-to-the-next-one', [
      stack(3), stays('a', 'One'), stays('b', 'Two'), stays('c', 'Three'), focus('page:button'), focus('close:Two'),
      activate('close:Two'),
    ], { focused: 'note:Three', shown: ['One', 'Three'] }),
    region('focus-goes-back', [
      render(), stays('a', 'One'), focus('page:button'), focus('close:One'), dismiss('a'),
    ], { focused: 'page:button', shown: [] }),
    region('events-after-an-action', [
      render(), show('Deleted', { id: 'a', severity: 'info', action: undo }), activate('action:Deleted'),
    ], {
      events: ['shown a info', 'action a undo', 'dismissed a user'], eventBubbles: true, eventCancelable: false,
      shown: [],
    }),
    region('dismiss-from-the-page', [
      stack(2), stays('a', 'One'), stays('b', 'Two'), stays('c', 'Three'), dismiss('c'), dismiss('z'), dismiss('a'),
    ], {
      shown: ['Two'],
      events: ['shown a info', 'shown b info', 'dismissed c programmatic', 'dismissed a programmatic'],
    }),
    region('clear-with-some-waiting', [
      stack(2), stays('a', 'One'), stays('b', 'Two'), stays('c', 'Three'), { do: 'clear' },
    ], {
      shown: [], said: ['politely: One', 'politely: Two'],
      events: [
        'shown a info', 'shown b info', 'dismissed a programmatic', 'dismissed b programmatic',
        'dismissed c programmatic',
      ],
    }),
    region('region-moved', [
      stack(2), show('One', { duration: 'short' }), stays('b', 'Two'), stays('c', 'Three'), cover,
      wait('short', 'half'), { do: 'move' }, look, wait('short', 'three-quarters'),
    ], {
      shownEach: [['One', 'Two']], shown: ['Two', 'Three'], above: true,
      said: ['politely: One', 'politely: Two', 'politely: Three'],
    }),
  ],
};
