/**
 * A logic model of Picture Pair. It draws nothing: it works out, from the inputs of a case, what a right part
 * would let a driver observe, or what a part with one named fault would. It proves no driver.
 */
import type { ConformanceVector } from '../schema.js';
import type { Picture } from '../picture-pair.vectors.js';

/** The faulty samples, by the words of their line in the harness contract. */
export const samples = [
  'stacks the pictures', 'writes no words', 'writes Before and After by place', 'puts Before first by its word',
  'swaps the pictures under their words', 'leaves a picture out', 'offers no press',
  'shows no sign that a picture opens', 'hides the difference text', 'puts the difference after the pictures',
  'is wider than the screen', 'cuts words off at large text', 'crops the pictures to one shape',
  'keeps an empty second place', 'takes no room until a picture arrives', 'reads its figures only once',
  'names a control by the word alone', 'names a control by the description alone', 'does not open',
  'leaves the page usable behind the large view', 'always opens the first picture', 'opens already enlarged',
  'crops the picture in the large view', 'leaves the words out of the large view', 'has no switch',
  'closes on a switch', 'moves the mark but keeps the picture', 'keeps the old mark', 'keeps the old words',
  'offers a switch with one picture', 'ignores Escape', 'has no close control',
  'sends the focus to the picture last shown', 'loses the focus', 'has no control to enlarge', 'enlarges too little',
  'stops at twice the width of the whole picture', 'cannot go back to the whole picture',
  'moves the picture by dragging only', 'lets the whole large view scroll sideways', 'blocks pinch zoom',
  'shows the next picture whole again', 'goes to the top corner on a switch', 'leaves a failed picture without words',
  'says that both failed', 'takes the word away with the picture', 'offers a press on a failed picture',
  'takes both away when one fails', 'notices only failures after it started', 'says nothing in the large view',
  'drops the place of a held picture', 'hides the held-back words', 'draws an empty picture for a held one',
  'offers a press on a held picture', 'shows a picture marked held back', 'shows the held picture after a switch',
  'shows a held picture before it has started', 'gives the description of a held picture',
  'opens only by a small button beside the picture', 'draws a small picture larger than it is',
  'starts the enlarged picture in its middle', 'keeps a picture that is marked as held back while open',
  'reads out the description of a held picture', 'keeps the address of a held picture in what it adds',
  'gives a picture two controls', 'names each control with both pictures', 'draws a third picture',
  'opens a second view on top', 'draws both pictures in the large view', 'gives both descriptions in the large view',
  'marks the choices without words', 'drops a picture whose size it cannot read',
  'does not enlarge without a readable width', 'stretches a picture whose size it cannot read',
  'offers to enlarge a held picture', 'gives one picture the wider column', 'filters the pictures',
  'moves the pictures on a switch', 'stays enlarged after closing',
  'opens the light file in dark', 'dims the pictures in dark',
  'opens and enlarges with a movement', 'sets the pictures side by side only once it has started',
  'hides the page until it has drawn', 'writes the words only by script',
  'enlarges to 195% of the whole width', 'keeps a held picture for at least two frames after the mark',
  'lets the focus fall back to the page after a hold', 'makes the part a stop of the Tab key to give it the focus',
  'gives the part that takes the focus no role', 'gives the part that takes the focus no name',
  'has an enlarge control that does not turn back', 'offers a one-way enlarge control on a held picture',
  'puts a held picture back and takes it out again within one frame',
  'hides a held picture and takes it away at least two frames later',
  'writes a held address on an image that is there and takes it back at once',
  'reports a held picture as not settled and calls the case passed',
] as const;
export type Sample = (typeof samples)[number];

interface Render {
  width: number;
  pictures: readonly Picture[];
  difference?: string;
  textScale?: number;
  colorScheme?: 'dark';
  motion?: 'reduce';
  script?: false;
}

interface Step {
  do: string;
  picture: number | Picture;
  difference?: string;
  to?: number[];
  on?: 'picture';
  heldBack?: string;
}

export function runVector(vector: ConformanceVector, fault?: Sample): Record<string, unknown> {
  const page = vector.steps[0] as unknown as Render;
  const later = vector.steps.slice(1) as unknown as Step[];
  const is = (sample: Sample) => fault === sample;
  const script = page.script !== false;
  const added = later.filter((step) => step.do === 'add');
  const given = [...page.pictures, ...added.map((step) => step.picture as Picture)];
  const difference = page.difference ?? added[0]?.difference;
  const narrow = page.width <= 320;
  /** How many figures the part knows of. */
  const read = is('reads its figures only once') ? page.pictures.length : given.length;

  let pictures = [...given];
  if (is('puts Before first by its word')) pictures.sort((a) => (a.word === 'Before' || a.word === 'Ancien' ? -1 : 1));
  const failsNow = (p: Picture) =>
    p.load === 'later' || (p.load === 'early' && !is('notices only failures after it started'));
  const anyFailed = pictures.some(failsNow);
  const isHeld = (p: Picture) => p.heldBack !== undefined;
  if (is('drops the place of a held picture')) pictures = pictures.filter((p) => !isHeld(p));
  const hidden = !script && is('hides the page until it has drawn');

  /** Whether the image has a width and a height that are numbers above zero. */
  const sized = (p: Picture) => !!p.size && p.size.every((n) => Number.isFinite(n) && (n as number) > 0);
  const lost = (p: Picture) => !!p.size && !sized(p) && is('drops a picture whose size it cannot read');
  const drawnNow = () => pictures.map((p, i) => {
    if (hidden || lost(p) || (is('leaves a picture out') && i === 1)) return false;
    if (!isHeld(p)) return true;
    return is('draws an empty picture for a held one')
      || (!!p.src && is('shows a picture marked held back'))
      || (!!p.src && !script && is('shows a held picture before it has started'));
  });
  const words = hidden || is('writes no words') || (!script && is('writes the words only by script'))
    ? []
    : pictures
      .filter((p) => !(failsNow(p) && is('takes the word away with the picture')))
      .map((p, i) => (is('writes Before and After by place') ? ['Before', 'After'][i] : p.word));

  const pressable = (p: Picture) => {
    // With three or more figures the part adds nothing.
    if (!script || given.length > 2 || lost(p) || is('offers no press') || pictures.indexOf(p) >= read) return false;
    if (isHeld(p)) return is('offers a press on a held picture') || (!!p.src && is('shows a picture marked held back'));
    if (anyFailed && is('takes both away when one fails')) return false;
    return !failsNow(p) || is('offers a press on a failed picture');
  };
  // The large view.
  let open = false;
  let shown: number | null = null;
  let marked: number | null = null;
  let worded: number | null = null;
  let enlarged = false;
  let at = [0, 0];
  let pressed: number | null = null;
  let focus = 'page';
  for (const step of later) {
    const picture = step.picture as number;
    if (step.do === 'press') {
      const target = pictures[picture];
      if (is('does not open') || !target || !pressable(target)) continue;
      if (step.on === 'picture' && is('opens only by a small button beside the picture')) continue;
      open = true;
      pressed = picture;
      shown = is('always opens the first picture') ? 0 : picture;
      marked = worded = shown;
      enlarged = is('opens already enlarged') || (is('stays enlarged after closing') && enlarged);
      focus = 'large';
    } else if (step.do === 'switch' && open) {
      if (is('closes on a switch')) { open = false; shown = marked = worded = null; continue; }
      if (!is('moves the mark but keeps the picture')) shown = picture;
      if (!is('keeps the old mark')) marked = picture;
      if (!is('keeps the old words')) worded = picture;
      if (is('shows the next picture whole again')) { enlarged = false; at = [0, 0]; }
      if (is('goes to the top corner on a switch')) at = [0, 0];
    } else if (step.do === 'enlarge' && open) {
      if (is('has no control to enlarge')) continue;
      if (enlarged && is('cannot go back to the whole picture')) continue;
      if (!sized(pictures[shown as number]) && is('does not enlarge without a readable width')) continue;
      enlarged = !enlarged;
    } else if (step.do === 'hold' && !is('keeps a picture that is marked as held back while open')) {
      pictures = pictures.map((p, i) => (i === picture ? { ...p, heldBack: step.heldBack } : p));
    } else if (step.do === 'scroll' && open && enlarged) {
      at = step.to as number[];
    } else if ((step.do === 'key' || step.do === 'close') && open) {
      if (step.do === 'key' && is('ignores Escape')) continue;
      if (step.do === 'close' && is('has no close control')) continue;
      open = false;
      const back = is('sends the focus to the picture last shown') ? shown : pressed;
      focus = is('loses the focus') ? 'page' : `picture:${back}`;
      // The picture that was pressed is held back by now, so it has no control to go back to.
      if (back !== null && isHeld(pictures[back])) {
        const other = pictures.findIndex((p, i) => i !== back && pressable(p));
        focus = is('lets the focus fall back to the page after a hold') ? 'page' : other < 0 ? 'part' : `picture:${other}`;
      }
      shown = marked = worded = null;
    }
  }

  const drawn = drawnNow();
  const files = pictures.map((p, i) => {
    const source = is('swaps the pictures under their words') ? pictures[pictures.length - 1 - i] : p;
    return drawn[i] ? source.src ?? null : null;
  });
  const controls = pictures.filter(pressable);

  const switchThere = open && !is('has no switch') && (read === 2 || is('offers a switch with one picture'));
  const largeWords: string[] = [];
  // The marked choice of the switch counts as the word.
  if (switchThere && marked !== null) largeWords.push(pictures[marked].word);
  if (open && worded !== null && !is('leaves the words out of the large view')) {
    const p = pictures[worded];
    largeWords.push(p.word, p.alt && !isHeld(p) ? p.alt : '', difference ?? '');
    if (!is('hides the held-back words')) largeWords.push(p.heldBack ?? '');
  }
  if (worded !== null && isHeld(pictures[worded]) && is('gives the description of a held picture')) {
    largeWords.push(pictures[worded].alt ?? '');
  }
  const largeShownFails = shown !== null && !!pictures[shown] && failsNow(pictures[shown]);

  const text: string[] = [];
  if (!hidden && !is('hides the difference text')) text.push(difference ?? '');
  if (!is('hides the held-back words')) text.push(...pictures.map((p) => p.heldBack ?? ''));

  const failed = pictures.map((p) => script &&
    (failsNow(p) && !is('leaves a failed picture without words')) || (anyFailed && is('says that both failed')));

  const shape = (p: Picture) => {
    if (p.load === 'pending' && is('takes no room until a picture arrives')) return 0;
    if (is('crops the pictures to one shape')) return 1.2;
    // Without a readable size the box takes the file's own proportions: 390 by 320 in these cases.
    const [w, h] = sized(p) ? p.size as [number, number]
      : is('stretches a picture whose size it cannot read') ? [1, 1] : [390, 320];
    return Math.round((w / h) * 10) / 10;
  };

  const large = shown === null ? undefined : pictures[shown];
  const leaked = !!large && isHeld(large) && is('shows the held picture after a switch');
  const file = !large || (isHeld(large) && !leaked) ? null
    : page.colorScheme === 'dark' && large.darkSrc && !is('opens the light file in dark') ? large.darkSrc
      : large.src;

  // What a reader can see or hear of a held picture, and what the part adds to the page.
  const heldOnes = pictures.filter(isHeld);
  const found = [
    ...largeWords,
    ...(is('reads out the description of a held picture') ? heldOnes.map((p) => p.alt ?? '') : []),
    ...(is('keeps the address of a held picture in what it adds') ? heldOnes.map((p) => p.src ?? '') : []),
    ...files.map((name) => name ?? ''),
    file ?? '',
  ];
  if (is('shows a held picture before it has started') && !script) found.push(...heldOnes.map((p) => p.alt ?? ''));

  // What was still there, or was there again, after the mark, and is gone by the end.
  const whole = is('keeps a held picture for at least two frames after the mark')
    || is('puts a held picture back and takes it out again within one frame')
    || is('hides a held picture and takes it away at least two frames later');
  const addressOnly = is('writes a held address on an image that is there and takes it back at once');
  const lingered = (whole || addressOnly) && later.some((step) => step.do === 'hold')
    ? heldOnes.flatMap((p) => [whole ? p.alt ?? '' : '', p.src ?? '']) : [];

  const expected = vector.expect as Record<string, unknown>;
  const list = (key: string) => (expected[key] as string[] | undefined) ?? [];
  const sideBySide = !is('stacks the pictures') && !is('gives one picture the wider column')
    && !(!script && is('sets the pictures side by side only once it has started'));

  return {
    arranged: sideBySide ? 'row' : 'column',
    words,
    files,
    drawn,
    places: pictures.length + (is('keeps an empty second place') && given.length === 1 ? 1 : 0)
      + (is('draws a third picture') ? 1 : 0),
    controls: controls.length * (is('gives a picture two controls') ? 2 : 1)
      + (focus === 'part' && is('makes the part a stop of the Tab key to give it the focus') ? 1 : 0),
    signs: pictures.map((p) => pressable(p) && !is('shows no sign that a picture opens')),
    text: list('text').filter((part) => text.includes(part)),
    differenceFirst: !is('puts the difference after the pictures'),
    sideways: is('is wider than the screen') || (open && is('lets the whole large view scroll sideways') && enlarged),
    cut: (page.textScale ?? 1) > 1 && narrow && is('cuts words off at large text'),
    shapes: pictures.map(shape),
    names: controls.map((p) => [
      ...(is('names a control by the description alone') ? [] : [p.word]),
      ...(is('names a control by the word alone') ? [] : [p.alt]),
      ...(is('names each control with both pictures')
        ? pictures.filter((o) => o !== p).flatMap((o) => [o.word, o.alt]) : []),
    ]),
    open,
    modal: open && !is('leaves the page usable behind the large view'),
    // Read from the file drawn, so no file means no picture shown.
    shown: file ? shown : null,
    views: open ? (is('opens a second view on top') ? 2 : 1) : 0,
    largePictures: file ? (is('draws both pictures in the large view') ? 2 : 1) : 0,
    unseen: list('unseen').filter((part) => !found.includes(part)),
    // This fault is the driver's: it could not settle the key. No word of its own on the case changes the judgement.
    unseenAfterHold: is('reports a held picture as not settled and calls the case passed') && later.some((step) => step.do === 'hold')
      ? 'not settled' : list('unseenAfterHold').filter((part) => !found.includes(part) && !lingered.includes(part)),
    whole: open && !enlarged && !is('crops the picture in the large view'),
    largeText: list('largeText').filter((part) => largeWords.includes(part)),
    largeLacks: list('largeLacks').filter((part) =>
      !largeWords.includes(part) && !(open && is('gives both descriptions in the large view'))),
    choices: switchThere && !is('marks the choices without words') ? pictures.map((p) => p.word) : [],
    chosen: switchThere && marked !== null ? pictures[marked].word : null,
    focus,
    // Named as the large view is: the text of the difference, or with one picture its word.
    focusRole: focus !== 'part' ? null : is('gives the part that takes the focus no role') ? 'generic' : 'group',
    focusName: focus !== 'part' || is('gives the part that takes the focus no name') ? ''
      : pictures.length > 1 ? difference : pictures[0].word,
    // A held picture has nothing to press.
    enlargeControl: open && !is('has no control to enlarge')
      && (!(worded !== null && isHeld(pictures[worded])) || is('offers to enlarge a held picture')
        || is('offers a one-way enlarge control on a held picture')),
    enlargeTurns: open && !is('has no control to enlarge') && !(worded !== null && isHeld(pictures[worded]))
      && !is('has an enlarge control that does not turn back') && !is('cannot go back to the whole picture'),
    enlarged: enlarged && !is('enlarges too little') && !is('enlarges to 195% of the whole width'),
    ownSize: enlarged && !is('enlarges too little') && !is('stops at twice the width of the whole picture'),
    movable: enlarged && !is('moves the picture by dragging only'),
    pinch: !is('blocks pinch zoom'),
    at,
    atTop: enlarged && !is('starts the enlarged picture in its middle'),
    drawnLarger: open && !enlarged && is('draws a small picture larger than it is'),
    failed,
    largeFailed: open && largeShownFails && !is('says nothing in the large view'),
    file,
    filtered: is('filters the pictures') || (page.colorScheme === 'dark' && is('dims the pictures in dark')),
    moves: is('opens and enlarges with a movement')
      || (is('moves the pictures on a switch') && later.some((step) => step.do === 'switch')),
  };
}
