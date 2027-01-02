/**
 * Behavioral conformance vectors for Picture Pair. Steps and keys: `picture-pair-harness-contract.md`.
 */
import { same, takeOver } from './observed.js';
import type { ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/picture-pair';

export interface Picture {
  readonly word: string;
  readonly alt?: string;
  readonly src?: string;
  /** A second file that the page offers to a reader who prefers dark. */
  readonly darkSrc?: string;
  /** Width and height, as written on the image. */
  readonly size?: readonly [number | string, number | string];
  /** `later` = fails after the part started, `early` = failed before it, `pending` = not arrived. */
  readonly load?: 'later' | 'early' | 'pending';
  /** The page's words for a picture held back. */
  readonly heldBack?: string;
}

const difference = 'A line of help now stands under the button.';
const oldForm = 'A form with two fields and a button';
const newForm = 'The same form, with a line of help under its button';

const before: Picture = { word: 'Before', alt: oldForm, src: 'a.png', size: [390, 320] };
const after: Picture = { word: 'After', alt: newForm, src: 'b.png', size: [390, 320] };
const pair = [before, after];
const heldFirst: Picture = { word: 'Before', heldBack: 'Held back for privacy' };
const third: Picture = { word: 'Now', alt: 'The form after it was sent', src: 'c.png', size: [390, 320] };
const { size: _, ...noSize } = before;
const now: Picture = { word: 'Now', alt: newForm, src: 'b.png', size: [390, 320] };
/** One phone screen each: enlarged, they can move across and down. */
const screens = pair.map((p) => ({ ...p, size: [390, 844] as const }));
const held = 'Held back for privacy';
/** Held back: these words and this address must be found nowhere. */
const secretWords = 'A private page with a name on it';
const secretFile = 'private.png';
const secret: Picture = { word: 'Before', alt: secretWords, src: secretFile, size: [390, 320] };
const sentByMistake = [{ ...secret, heldBack: held }, after];
const unseen = [secretWords, secretFile];

const press = (picture: number) => ({ do: 'press', picture });
const choose = (picture: number) => ({ do: 'switch', picture });
const enlarge = { do: 'enlarge' };

const one = (
  id: string,
  pictures: readonly Picture[],
  then: readonly { do: string; [arg: string]: unknown }[],
  expect: Record<string, unknown>,
  page: { width?: number; textScale?: number; colorScheme?: 'dark'; motion?: 'reduce'; script?: false } = {},
) => {
  const lists = Object.keys(expect).filter((key) => Array.isArray(expect[key]));
  return {
    id: `picture-pair/${id}`,
    contract,
    steps: [
      {
        do: 'render', width: 390, height: page.width === 320 ? 568 : 700, pictures,
        ...(pictures.length > 1 ? { difference } : {}), ...page,
      },
      ...then,
    ],
    expect: { ...expect, matchers: Object.fromEntries(lists.map((key) => [key, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

/**
 * The judgement of one case from what a driver observed. A key passes only when it is as expected: `not settled` is
 * never a pass. `takenOut`: the web-only keys that a driver on another platform reports and does not grade.
 */
export function judgePicturePair(
  given: ConformanceVectorSuite['vectors'][number],
  observed: Readonly<Record<string, unknown>>,
  takenOut: readonly ('pinch' | 'modal')[] = [],
) {
  const vector = structuredClone(given); // before anything of the driver's is asked
  // The list is read once, by its places, and ends at the first wrong one; what is checked here is what is left out and
  // what is reported.
  const omitted: ('pinch' | 'modal')[] = [];
  const { length } = takenOut;
  for (let i = 0; i < length; i += 1) {
    const key = takenOut[i];
    if (key !== 'pinch' && key !== 'modal') throw new Error(`${String(key)} is not a web-only key`);
    if (!omitted.includes(key)) omitted.push(key);
  }
  const expected = vector.expect as Readonly<Record<string, unknown>>;
  const keys = vector.observeVia.filter((key) => !(omitted as readonly string[]).includes(key));
  /** Each observation, read once and copied before the next; every check below looks at these. */
  const got = takeOver(observed, keys);
  /** Keys that the observation does not give itself: left out, `undefined`, or only inherited. */
  const incomplete = keys.filter((key) => got.get(key) === undefined);
  const notSettled = keys.filter((key) => got.get(key) === 'not settled');
  const wrong = keys.filter((key) => incomplete.includes(key) || notSettled.includes(key)
    || !same(got.get(key), expected[key]));
  return {
    id: vector.id, passed: wrong.length === 0, wrong, notSettled, takenOut: omitted,
    ...(incomplete.length ? { incomplete } : {}),
  };
}

export const picturePairSuite: ConformanceVectorSuite = {
  standard: 'picture-pair',
  contract,
  vectors: [
    one('look/two-side-by-side', pair, [], {
      arranged: 'row', words: ['Before', 'After'], files: ['a.png', 'b.png'], drawn: [true, true], controls: 2,
      places: 2, signs: [true, true], text: [difference], differenceFirst: true, sideways: false, wordsWith: [true, true],
    }),
    one('look/narrow-screen', pair, [], { arranged: 'row', sideways: false }, { width: 320 }),
    one('look/large-text', pair, [], { words: ['Before', 'After'], cut: false, sideways: false }, { width: 320, textScale: 2 }),
    one('look/different-sizes', [{ ...before, size: [1200, 600] }, { ...after, size: [390, 1300] }], [], {
      arranged: 'row', shapes: [2, 0.3], wordsWith: [true, true],
    }),
    one('look/one-picture', [now], [], { places: 1, words: ['Now'], controls: 1 }),
    one('look/words-and-order-as-written', [{ ...after, word: 'Nouveau' }, { ...before, word: 'Ancien' }], [], {
      words: ['Nouveau', 'Ancien'], files: ['b.png', 'a.png'],
    }),
    one('look/three-figures', [before, after, third], [], {
      words: ['Before', 'After', 'Now'], files: ['a.png', 'b.png', 'c.png'], drawn: [true, true, true], controls: 0,
      places: 3, signs: [false, false, false], text: [difference], differenceFirst: true,
    }),
    one('zoom/size-not-readable', pair.map((p) => ({ ...p, size: ['wide', 0] as const })), [press(0), enlarge], {
      drawn: [true, true], shapes: [1.2, 1.2], controls: 2, enlarged: true,
    }),
    one('zoom/size-missing-or-below-zero', [noSize, { ...after, size: [-390, 320] }], [press(0), enlarge], {
      drawn: [true, true], shapes: [1.2, 1.2], controls: 2, enlarged: true,
    }),
    one('loading/room-is-kept', pair.map((p) => ({ ...p, load: 'pending' as const })), [], { shapes: [1.2, 1.2] }),
    one('loading/second-picture-comes-later', [before], [{ do: 'add', picture: after, difference }, press(1)], {
      controls: 2, open: true, choices: ['Before', 'After'],
    }),
    one('loading/change-waits-while-open', [before], [press(0), { do: 'add', picture: after, difference }], {
      places: 2, open: true, choices: [], controls: 1, signs: [true, false],
    }),
    one('loading/change-shows-on-close', [before], [press(0), { do: 'add', picture: after, difference }, { do: 'close' }], {
      open: false, places: 2, controls: 2, signs: [true, true], focus: 'picture:0',
    }),
    one('loading/press-before-it-arrives', [{ ...before, load: 'pending' }, after], [press(0)], {
      failed: [false, false], controls: 2, open: true, chosen: 'Before',
    }),
    one('press/names', pair, [], { names: [['Before', oldForm], ['After', newForm]], heard: [1, 1] }),
    one('press/opens-the-one-pressed', pair, [press(1)], {
      open: true, modal: true, shown: 1, whole: true, largeText: ['After', newForm, difference],
      largeLacks: [oldForm], views: 1, largePictures: 1, filtered: false, choices: ['Before', 'After'], chosen: 'After',
      viewName: difference, largeHeard: 1,
    }),
    one('press/switch', pair, [press(1), choose(0)], {
      open: true, shown: 0, chosen: 'Before', largeText: ['Before', oldForm, difference], largeLacks: [newForm],
      views: 1, largePictures: 1, largeHeard: 1, descriptionFollows: true,
    }),
    one('press/one-picture-has-no-switch', [now], [{ ...press(0), on: 'picture' }], {
      open: true, shown: 0, choices: [], largeText: ['Now', newForm], viewName: 'Now', largeHeard: 1,
    }),
    one('close/escape-back-to-the-pressed', pair, [press(1), choose(0), { do: 'key', key: 'Escape' }], {
      open: false, focus: 'picture:1',
    }),
    one('close/control', pair, [press(0), { do: 'close' }], { open: false, focus: 'picture:0' }),
    one('close/control-after-a-switch', pair, [press(1), choose(0), { do: 'close' }], { open: false, focus: 'picture:1' }),
    one('close/after-the-file-fails', pair, [press(1), { do: 'break', picture: 1 }, { do: 'close' }], {
      open: false, failed: [false, true], focus: 'picture:0',
    }),
    one('close/after-the-picture-is-taken-away', pair, [press(1), { do: 'remove', picture: 1 }, { do: 'close' }], {
      open: false, places: 1, focus: 'picture:0',
    }),
    one('close/to-the-part-of-a-pair', [heldFirst, after], [press(1), { do: 'break', picture: 1 }, { do: 'close' }], {
      open: false, failed: [false, true], focus: 'part', focusRole: 'group', focusName: difference, controls: 0,
    }),
    one('zoom/enlarge', screens, [press(0), enlarge], {
      enlargeControl: true, enlargeTurns: true, enlarged: true, movable: true, sideways: false, pinch: true,
    }, { width: 320 }),
    one('zoom/back-to-whole', screens, [press(0), enlarge, enlarge], { enlarged: false, whole: true }),
    one('zoom/opens-whole-again', screens, [press(0), enlarge, { do: 'close' }, press(1)], { whole: true, enlarged: false }),
    one('zoom/switch-keeps-size-and-place', screens, [press(1), enlarge, { do: 'scroll', to: [0.5, 0.5] }, choose(0)], {
      shown: 0, enlarged: true, at: [0.5, 0.5],
    }, { width: 320 }),
    one('zoom/tall-page', pair.map((p) => ({ ...p, size: [390, 3000] as const })), [press(1), enlarge], {
      enlarged: true, ownSize: true, atTop: true,
    }, { width: 320 }),
    one('press/small-picture-stays-small', [{ ...now, size: [40, 40] }], [press(0)], { open: true, drawnLarger: false }),
    one('fail/one-cannot-load', [{ ...before, load: 'later' }, after], [], {
      failed: [true, false], words: ['Before', 'After'], controls: 1, signs: [false, true], heard: [1, 1],
    }),
    one('fail/failed-before-the-part-started', [before, { ...after, load: 'early' }], [], {
      failed: [false, true], controls: 1,
    }),
    one('fail/loads-after-all', [{ ...before, load: 'later' }, after], [{ do: 'arrive', picture: 0 }], {
      failed: [false, false], drawn: [true, true], controls: 2, signs: [true, true],
    }),
    one('fail/opens-once-it-has-loaded', [{ ...before, load: 'later' }, after], [{ do: 'arrive', picture: 0 }, press(0)], {
      open: true, shown: 0, file: 'a.png', largeFailed: false,
    }),
    one('fail/the-other-still-opens', [{ ...before, load: 'later' }, after], [press(1)], { open: true, shown: 1 }),
    one('fail/switch-to-the-failed-one', [{ ...before, load: 'later' }, after], [press(1), choose(0)], {
      open: true, largeFailed: true, largeText: ['Before', oldForm, difference], enlargeControl: false,
    }),
    one('held/held-back', [{ word: 'Before', heldBack: held }, after], [], {
      words: ['Before', 'After'], drawn: [false, true], text: [held], controls: 1,
    }),
    one('held/marked-but-sent', sentByMistake, [], { drawn: [false, true], files: [null, 'b.png'], controls: 1, unseen }),
    one('held/in-the-large-view', sentByMistake, [press(1), choose(0)], {
      file: null, largeText: [held], unseen, enlargeControl: false, choices: ['Before', 'After'],
    }),
    one('held/without-script', sentByMistake, [], { drawn: [false, true], unseen }, { script: false }),
    one('held/marked-while-open', [after, { ...secret, word: 'Before' }], [press(1), { do: 'hold', picture: 1, heldBack: held }], {
      file: null, drawn: [true, false], controls: 1, enlargeControl: false, largeText: [held], unseen,
      unseenAfterHold: unseen,
    }),
    one('held/marked-while-out-of-view', [after, { ...secret, word: 'Before' }],
      [press(1), choose(0), { do: 'hold', picture: 1, heldBack: held }, choose(1)], {
        open: true, chosen: 'Before', choices: ['After', 'Before'], file: null, drawn: [true, false], controls: 1,
        enlargeControl: false, largeText: [held], unseen, unseenAfterHold: unseen,
      }),
    // The mark is on a figure that was never pressed or shown.
    one('held/marked-before-it-was-shown', [after, { ...secret, word: 'Before' }],
      [press(0), { do: 'hold', picture: 1, heldBack: held }, choose(1)], {
        open: true, chosen: 'Before', choices: ['After', 'Before'], file: null, drawn: [true, false], controls: 1,
        enlargeControl: false, largeText: [held], unseen, unseenAfterHold: unseen,
      }),
    one('held/close-goes-to-the-other', [after, { ...secret, word: 'Before' }],
      [press(1), { do: 'hold', picture: 1, heldBack: held }, { do: 'close' }], { open: false, focus: 'picture:0', unseen, unseenAfterHold: unseen }),
    one('held/close-goes-to-the-part', [{ ...secret, word: 'Now' }],
      [press(0), { do: 'hold', picture: 0, heldBack: held }, { do: 'close' }], { open: false, focus: 'part', focusRole: 'group', focusName: 'Now', controls: 0,
        unseen, unseenAfterHold: unseen }),
    one('theme/dark-file', [{ ...before, darkSrc: 'a-dark.png' }, after], [press(0)], {
      file: 'a-dark.png', filtered: false,
    }, { colorScheme: 'dark' }),
    one('motion/reduced', screens, [press(0), enlarge, choose(1)], { open: true, enlarged: true, moves: false }, { motion: 'reduce' }),
    one('motion/closing-reduced', screens, [press(0), enlarge, { do: 'close' }], { open: false, moves: false }, { motion: 'reduce' }),
    one('plain/without-script', pair, [], {
      arranged: 'row', words: ['Before', 'After'], drawn: [true, true], text: [difference], wordsWith: [true, true],
    }, { script: false }),
  ],
};
