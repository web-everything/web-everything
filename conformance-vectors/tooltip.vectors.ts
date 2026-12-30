/**
 * Behavioral conformance vectors for the tooltip (TT-1 to TT-9). Steps and keys: `tooltip-harness-contract.md`.
 */
import type { ConformanceStep, ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/tooltip';

type Control = { id: string; name: string; description?: string };
type Tip = { for?: string; words: string; placement?: 'top' | 'bottom' | 'start' | 'end'; button?: string };
type Page = {
  around?: 'closes-on-escape'; box?: 'cuts-off'; edge?: 'top'; dir?: 'rtl'; width?: 'narrow'; textSize?: 'large';
  pointer?: 'touch'; room?: 'none-beside';
};

const save: Control = { id: 'save', name: 'Save' };
const send: Control = { id: 'send', name: 'Send' };
const saves: Tip = { for: 'save', words: 'Saves the draft' };
const sends: Tip = { for: 'send', words: 'Sends it to the team' };
const long = 'Saves the draft on this device, so that you can go on with it later, also after you closed the page';
/** More than a window of that width shows at once, however high it is on a real device. */
const endless = Array.from({ length: 60 }, () => long).join('. ');

const render = (tooltips: Tip[] = [saves], controls: Control[] = [save], page: Page = {}): ConformanceStep => ({
  do: 'render', part: 'tooltip', controls, tooltips, ...page,
});
const hover: (on: string) => ConformanceStep = (on) => ({ do: 'hover', on });
const rest: ConformanceStep = { do: 'wait', for: 'rest' };
const wait: ConformanceStep = { do: 'wait', for: 'long' };
const travel: ConformanceStep = { do: 'travel' };
const away: ConformanceStep = { do: 'away' };
const tab: ConformanceStep = { do: 'tab' };
const press = (on: string): ConformanceStep => ({ do: 'press', on });
const longPress = (on: string): ConformanceStep => ({ do: 'long-press', on });
const escape: ConformanceStep = { do: 'key', key: 'Escape' };
const words = (of: string, to: string): ConformanceStep => ({ do: 'words', of, to });
const add = (control: Control): ConformanceStep => ({ do: 'add', control });
const remove = (id: string): ConformanceStep => ({ do: 'remove', id });
const removeTooltip = (of: string): ConformanceStep => ({ do: 'remove-tooltip', of });
const read = (...of: string[]): ConformanceStep => ({ do: 'read', of });
const backTab: ConformanceStep = { do: 'back-tab' };

const one = (id: string, steps: ConformanceStep[], expect: Record<string, unknown>) => {
  const deep = Object.keys(expect).filter((k) => typeof expect[k] === 'object' && expect[k] !== null);
  return {
    id: `tooltip/hint/${id}`,
    contract,
    steps,
    expect: { ...expect, matchers: Object.fromEntries(deep.map((k) => [k, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

export const tooltipSuite: ConformanceVectorSuite = {
  standard: 'tooltip',
  contract,
  vectors: [
    one('told-also-while-not-seen', [render()], {
      names: { save: 'Save' }, described: { save: ['Saves the draft'] }, seen: [], warned: false,
    }),
    one('beside-a-description-of-the-page', [render([saves], [{ ...save, description: 'Only you see drafts' }])], {
      names: { save: 'Save' }, described: { save: ['Only you see drafts', 'Saves the draft'] },
    }),
    one('no-for-warns', [render([{ words: 'Saves the draft' }])], { warned: true, described: { save: [] } }),
    one('an-unknown-for-warns', [render([{ for: 'keep', words: 'Saves the draft' }])], {
      warned: true, described: { save: [] },
    }),
    one('a-control-that-comes-later', [render([saves], []), add(save), read('described'), tab], {
      readings: [{ described: { save: ['Saves the draft'] } }], seen: ['Saves the draft'],
    }),
    one('the-pointer-rests', [
      render(), hover('save'), away, rest, read('seen'), hover('save'), read('seen'), rest, read('seen'),
    ], { readings: [{ seen: [] }, { seen: [] }, { seen: ['Saves the draft'] }] }),
    one('the-keyboard-opens-at-once', [render(), tab], {
      seen: ['Saves the draft'], focused: 'save', placed: 'top', covers: false,
    }),
    one('focus-from-a-press-does-not-open', [render(), press('save'), rest], { focused: 'save', seen: [] }),
    one('a-press-on-the-control-closes', [render(), hover('save'), rest, read('seen'), press('save'), rest], {
      readings: [{ seen: ['Saves the draft'] }], seen: [],
    }),
    one('the-pointer-moves-over-to-the-tooltip', [render(), hover('save'), rest, read('seen'), travel, wait], {
      readings: [{ seen: ['Saves the draft'] }], seen: ['Saves the draft'],
    }),
    one('stays-while-the-control-has-the-focus', [render(), tab, hover('save'), rest, away, wait], {
      seen: ['Saves the draft'], focused: 'save',
    }),
    one('stays-while-the-pointer-is-there', [render(), tab, hover('save'), rest, tab, read('seen'), wait], {
      readings: [{ seen: ['Saves the draft'] }], seen: ['Saves the draft'], focused: 'after',
    }),
    one('closes-when-both-have-left', [
      render(), hover('save'), rest, read('seen'), away, wait, read('seen'), tab, read('seen'), tab, wait,
    ], { readings: [{ seen: ['Saves the draft'] }, { seen: [] }, { seen: ['Saves the draft'] }], seen: [] }),
    one('escape-closes-only-the-tooltip', [
      render([saves], [save], { around: 'closes-on-escape' }), tab, read('seen', 'aroundOpen'), escape,
      read('seen', 'aroundOpen', 'focused'), escape,
    ], {
      readings: [
        { seen: ['Saves the draft'], aroundOpen: true },
        { seen: [], aroundOpen: true, focused: 'save' },
      ],
      aroundOpen: false,
    }),
    one('closed-until-the-reader-comes-back', [
      render(), hover('save'), rest, read('seen'), escape, rest, read('seen'), away, hover('save'), rest,
    ], {
      readings: [{ seen: ['Saves the draft'] }, { seen: [] }], seen: ['Saves the draft'],
    }),
    one('escape-with-the-focus-elsewhere', [
      render([saves], [save, send], { around: 'closes-on-escape' }), tab, tab, hover('save'), rest, read('seen'), escape,
    ], {
      readings: [{ seen: ['Saves the draft'] }], seen: [], focused: 'send', aroundOpen: true,
    }),
    one('one-tooltip-at-a-time', [render([saves, sends], [save, send]), tab, read('seen'), hover('send'), rest], {
      readings: [{ seen: ['Saves the draft'] }], seen: ['Sends it to the team'], focused: 'save',
    }),
    one('the-tooltip-takes-no-focus', [
      render([saves], [save, send]), hover('save'), rest, travel, press('tooltip'), read('focused'), away, tab, tab,
    ], { readings: [{ focused: null }], focused: 'send' }),
    one('something-to-press-warns', [render([{ ...saves, button: 'More' }])], { warned: true }),
    one('at-the-edge-it-turns', [render([saves], [save], { edge: 'top' }), tab], {
      placed: 'bottom', whole: true, covers: false,
    }),
    one('the-side-asked-for', [render([{ ...saves, placement: 'bottom' }]), tab], { placed: 'bottom', covers: false }),
    one('start-in-a-right-to-left-page', [render([{ ...saves, placement: 'start' }], [save], { dir: 'rtl' }), tab], {
      placed: 'start', covers: false,
    }),
    one('start-with-room-on-neither-side', [
      render([{ ...saves, placement: 'start' }], [save], { room: 'none-beside' }), tab,
    ], { aboveOrBelow: true, whole: true, covers: false }),
    one('a-box-that-cuts-off', [render([saves], [save], { box: 'cuts-off' }), tab], {
      seen: ['Saves the draft'], whole: true,
    }),
    one('large-text-wraps', [
      render([{ for: 'save', words: long }], [save], { width: 'narrow', textSize: 'large' }), tab,
    ], { seen: [long], whole: true, covers: false }),
    one('words-longer-than-the-window', [
      render([{ for: 'save', words: endless }], [save], { width: 'narrow', textSize: 'large' }),
      hover('save'), rest, read('seen', 'focused'), tab, read('seen', 'focused'), tab,
    ], {
      readings: [{ seen: [endless], focused: null }, { seen: [endless], focused: 'save' }],
      seen: [endless], focused: 'after',
    }),
    one('changed-words-are-told-and-seen', [
      render(), tab, read('seen', 'described'), words('save', 'Keeps the draft'),
    ], {
      readings: [{ seen: ['Saves the draft'], described: { save: ['Saves the draft'] } }],
      seen: ['Keeps the draft'], described: { save: ['Keeps the draft'] },
    }),
    one('the-control-removed', [render(), tab, read('seen'), remove('save')], {
      readings: [{ seen: ['Saves the draft'] }], seen: [],
    }),
    one('the-tooltip-removed', [
      render([saves], [{ ...save, description: 'Only you see drafts' }]), tab, read('seen', 'described'), removeTooltip('save'),
    ], {
      readings: [{ seen: ['Saves the draft'], described: { save: ['Only you see drafts', 'Saves the draft'] } }],
      seen: [], described: { save: ['Only you see drafts'] } }),
    one('a-long-press-is-the-browsers', [render([saves], [save], { pointer: 'touch' }), longPress('save')], {
      longPressLeft: [true], described: { save: ['Saves the draft'] },
    }),
    one('the-part-name-for-styling', [render(), tab], { seen: ['Saves the draft'], parts: ['panel'] }),

    one('closed-while-the-focus-stays', [
      render(), tab, read('seen'), escape, read('seen'), hover('save'), rest, away, hover('save'), rest,
      read('seen', 'focused'), away, tab, hover('save'), rest,
    ], {
      readings: [{ seen: ['Saves the draft'] }, { seen: [] }, { seen: [], focused: 'save' }],
      seen: ['Saves the draft'], focused: 'after',
    }),
    one('closed-while-the-pointer-stays', [
      render(), hover('save'), rest, read('seen'), escape, read('seen'), tab, read('seen', 'focused'), tab, backTab,
      read('seen', 'focused'), away, tab, backTab,
    ], {
      readings: [
        { seen: ['Saves the draft'] }, { seen: [] }, { seen: [], focused: 'save' }, { seen: [], focused: 'save' },
      ],
      seen: ['Saves the draft'], focused: 'save',
    }),
    one('pressed-while-the-focus-stays', [
      render(), tab, read('seen'), press('save'), read('seen'), away, hover('save'), rest, read('seen', 'focused'),
      away, tab, hover('save'), rest,
    ], {
      readings: [{ seen: ['Saves the draft'] }, { seen: [] }, { seen: [], focused: 'save' }],
      seen: ['Saves the draft'], focused: 'after',
    }),
    one('pressed-while-the-pointer-stays', [
      render(), hover('save'), rest, read('seen'), press('save'), read('seen'), tab, read('seen', 'focused'), backTab,
      read('seen', 'focused'), away, tab, backTab,
    ], {
      readings: [
        { seen: ['Saves the draft'] }, { seen: [] }, { seen: [], focused: 'after' }, { seen: [], focused: 'save' },
      ],
      seen: ['Saves the draft'], focused: 'save',
    }),
    one('the-description-leaves-with-the-control', [
      render([saves], [{ ...save, description: 'Only you see drafts' }]), tab, read('seen', 'described'), remove('save'),
    ], {
      readings: [{ seen: ['Saves the draft'], described: { save: ['Only you see drafts', 'Saves the draft'] } }],
      seen: [], described: { save: ['Only you see drafts'] },
    }),
  ],
};
