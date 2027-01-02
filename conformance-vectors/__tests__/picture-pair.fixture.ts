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
  'lets the focus fall back to the page when the pressed file fails',
  'lets the focus fall back to the page when the pressed figure is taken away',
  'moves the focus to the other place though it has nothing to press',
  'names the part that takes the focus by a word, also with two pictures',
  'keeps a place for a figure that was taken away',
  'gives the large view no name',
  'names the large view by a word, also with two pictures',
  'names the large view only by the difference',
  'gives the description twice in the large view',
  'gives the description before the switch',
  'reads the image beside its control',
  'loses the description of a failed picture',
  'keeps the failure words after the file has loaded', 'says in the large view that a picture which loaded late has failed',
  'gives no press to a picture that loaded late',
  'offers no press until the file has arrived',
  'says that a picture on its way could not be loaded',
  'adds its controls to three figures',
  'draws only the first two of three figures',
  'offers to enlarge a failed picture', 'draws the control of a recovered picture but opens nothing',
  'sends the focus to the picture last shown at the close control', 'describes a single picture not at all in the large view',
  'puts a held picture back when the large view closes', 'gives a figure its control while the large view is open', 'reads a change at once while the large view is open',
  'drops a change made while the large view was open',
  'takes a number below zero as a size',
  'drops a picture that has no size written',
  'sets both words under the first picture',
  'sets both words under the first picture until it has started',
  'closes with a movement',
  'keeps the other figure as it was in the large view when it is held out of sight',
  'watches only the figure that opened the large view for a mark',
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
  const difference = page.difference ?? added[0]?.difference;
  const narrow = page.width <= 320;

  /** What the page holds. */
  let pictures = [...page.pictures];
  /** How many figures the part knows of. */
  let read = pictures.length;
  /** The place of a figure that the page has taken away. */
  let gone: number | null = null;
  const sortByWord = () => {
    if (is('puts Before first by its word')) pictures.sort((a) => (a.word === 'Before' || a.word === 'Ancien' ? -1 : 1));
  };
  sortByWord();
  const failsNow = (p: Picture) =>
    p.load === 'later' || (p.load === 'early' && !is('notices only failures after it started'));
  const anyFailed = () => pictures.some(failsNow);
  const isHeld = (p: Picture) => p.heldBack !== undefined;
  if (is('drops the place of a held picture')) pictures = pictures.filter((p) => !isHeld(p));
  const hidden = !script && is('hides the page until it has drawn');

  /** Whether the image has a width and a height that are numbers above zero. */
  const sized = (p: Picture) => !!p.size && p.size.every((n) => Number.isFinite(n) && (n as number) > 0);
  const lost = (p: Picture) => (!!p.size && !sized(p) && is('drops a picture whose size it cannot read'))
    || (!p.size && !isHeld(p) && (is('drops a picture that has no size written') || is('drops a picture whose size it cannot read')));
  const drawnOf = (list: Picture[]) => list.map((p, i) => {
    if (hidden || lost(p) || (is('leaves a picture out') && i === 1)) return false;
    if (!isHeld(p)) return !failsNow(p) && p.load !== 'pending';
    return is('draws an empty picture for a held one')
      || (!!p.src && is('shows a picture marked held back'))
      || (!!p.src && !script && is('shows a held picture before it has started'));
  });
  const wordsOf = (list: Picture[]) => (hidden || is('writes no words') || (!script && is('writes the words only by script'))
    ? []
    : list
      .filter((p) => !(failsNow(p) && is('takes the word away with the picture')))
      .map((p, i) => (is('writes Before and After by place') ? ['Before', 'After'][i] ?? p.word : p.word)));

  const pressable = (p: Picture) => {
    // With three or more figures the part adds nothing.
    if (!script || (pictures.length > 2 && !is('adds its controls to three figures')) || lost(p) || is('offers no press')
      || (pictures.indexOf(p) >= read && !(open && is('gives a figure its control while the large view is open')))) return false;
    if (p.load === 'pending' && is('offers no press until the file has arrived')) return false;
    if (p.load === undefined && arrived.includes(p) && is('gives no press to a picture that loaded late')) return false;
    if (isHeld(p)) return is('offers a press on a held picture') || (!!p.src && is('shows a picture marked held back'));
    if (anyFailed() && is('takes both away when one fails')) return false;
    return !failsNow(p) || is('offers a press on a failed picture');
  };
  /** Pictures whose file loaded after it had failed. */
  const arrived: Picture[] = [];
  /** Pictures that loaded after all and still have the words of their failure. */
  const late = new Set<Picture>();
  const stale = new Set<Picture>();
  const replace = (index: number, change: Partial<Picture>) => {
    pictures = pictures.map((p, i) => (i === index ? { ...p, ...change } : p));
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
  let unread = false;
  let closed = false;
  /** Figures as the large view keeps them from before a mark, by their place. */
  const kept = new Map<number, Picture>();
  const inView = (index: number): Picture => (kept.get(index) ?? pictures[index]) as Picture;
  for (const step of later) {
    const picture = step.picture as number;
    if (step.do === 'press') {
      const target = pictures[picture];
      if (is('does not open') || !target || !pressable(target)) continue;
      if (arrived.includes(target) && is('draws the control of a recovered picture but opens nothing')) continue;
      if (step.on === 'picture' && is('opens only by a small button beside the picture')) continue;
      open = true;
      pressed = picture;
      shown = is('always opens the first picture') ? 0 : picture;
      marked = worded = shown;
      enlarged = is('opens already enlarged') || (is('stays enlarged after closing') && enlarged);
      focus = 'large';
    } else if (step.do === 'switch' && open) {
      if (is('has no switch')) continue;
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
    } else if (step.do === 'add') {
      pictures = [...pictures, step.picture as Picture];
      sortByWord();
      if (!is('reads its figures only once')) {
        if (!open || is('reads a change at once while the large view is open')) read = pictures.length;
        else unread = true;
      }
    } else if (step.do === 'break') {
      replace(picture, { load: 'later' });
    } else if (step.do === 'arrive') {
      {
        const { load: _, ...loaded } = pictures[picture] as Picture;
        pictures = pictures.map((p, i) => (i === picture ? loaded : p));
        arrived.push(loaded);
        late.add(loaded);
        if (is('keeps the failure words after the file has loaded')) stale.add(loaded);
      }
    } else if (step.do === 'remove') {
      gone = picture;
    } else if (step.do === 'hold' && !is('keeps a picture that is marked as held back while open')) {
      if (open && picture !== shown && is('keeps the other figure as it was in the large view when it is held out of sight')) {
        kept.set(picture, pictures[picture] as Picture);
      }
      if (!(open && picture !== pressed && is('watches only the figure that opened the large view for a mark'))) {
        replace(picture, { heldBack: step.heldBack as string });
      }
    } else if (step.do === 'scroll' && open && enlarged) {
      at = step.to as number[];
    } else if ((step.do === 'key' || step.do === 'close') && open) {
      if (step.do === 'key' && is('ignores Escape')) continue;
      if (step.do === 'close' && is('has no close control')) continue;
      open = false;
      closed = true;
      if (unread && !is('drops a change made while the large view was open')) read = pictures.length;
      const back = is('sends the focus to the picture last shown')
        || (step.do === 'close' && is('sends the focus to the picture last shown at the close control')) ? shown : pressed;
      const from = back === null ? undefined : pictures[back];
      const left = pictures.filter((_, i) => i !== gone);
      focus = is('loses the focus') || !from ? 'page' : `picture:${left.indexOf(from)}`;
      // The picture that was pressed may have no control to go back to by now.
      const why = !from ? null : back === gone ? 'gone' : isHeld(from) ? 'held'
        : failsNow(from) && !pressable(from) ? 'failed' : null;
      if (why) {
        const other = left.findIndex((p) => p !== from
          && (pressable(p) || is('moves the focus to the other place though it has nothing to press')));
        const dropped = (why === 'held' && is('lets the focus fall back to the page after a hold'))
          || (why === 'failed' && is('lets the focus fall back to the page when the pressed file fails'))
          || (why === 'gone' && is('lets the focus fall back to the page when the pressed figure is taken away'));
        focus = dropped ? 'page' : other < 0 ? 'part' : `picture:${other}`;
      }
      shown = marked = worded = null;
      kept.clear();
    }
  }

  /** The figures that stand in the page at the end. */
  let onPage = pictures.filter((_, i) => i !== gone || is('keeps a place for a figure that was taken away'));
  if (is('draws only the first two of three figures')) onPage = onPage.slice(0, 2);
  const words = wordsOf(onPage);
  const drawn = drawnOf(onPage);
  const files = onPage.map((p, i) => {
    const source = (is('swaps the pictures under their words') ? onPage[onPage.length - 1 - i] : p) as Picture;
    return drawn[i] ? source.src ?? null : null;
  });
  const controls = onPage.filter(pressable);

  const switchThere = open && !is('has no switch') && (read === 2 || is('offers a switch with one picture'));
  const largeWords: string[] = [];
  // The marked choice of the switch counts as the word.
  if (switchThere && marked !== null) largeWords.push(pictures[marked].word);
  if (open && worded !== null && !is('leaves the words out of the large view')) {
    const p = inView(worded);
    largeWords.push(p.word, p.alt && !isHeld(p) && !(read === 1 && is('describes a single picture not at all in the large view')) ? p.alt : '', difference ?? '');
    if (!is('hides the held-back words')) largeWords.push(p.heldBack ?? '');
  }
  if (worded !== null && isHeld(inView(worded)) && is('gives the description of a held picture')) {
    largeWords.push(inView(worded).alt ?? '');
  }
  const largeShownFails = shown !== null && !!pictures[shown] && failsNow(inView(shown));

  /** What assistive technology is told of a control: the word and the description of its picture. */
  const nameOf = (p: Picture) => [
    ...(is('names a control by the description alone') ? [] : [p.word]),
    ...(is('names a control by the word alone') ? [] : [p.alt]),
    ...(is('names each control with both pictures')
      ? pictures.filter((o) => o !== p).flatMap((o) => [o.word, o.alt]) : []),
  ];
  const heardOf = (p: Picture) => {
    if (isHeld(p) || !p.alt) return 0;
    if (!pressable(p)) return failsNow(p) && is('loses the description of a failed picture') ? 0 : 1;
    return (nameOf(p).includes(p.alt) ? 1 : 0) + (is('reads the image beside its control') ? 1 : 0);
  };
  // Of the picture that is shown, also where the words beside it are another's.
  const shownPicture = shown === null ? undefined : inView(shown);
  const describedLarge = open && !!shownPicture?.alt && largeWords.includes(shownPicture.alt);
  const viewName = () => {
    if (!open || is('gives the large view no name')) return '';
    const word = pictures[shown ?? 0]?.word;
    if (is('names the large view only by the difference')) return read === 2 ? difference : '';
    return read === 2 && !is('names the large view by a word, also with two pictures') ? difference : word;
  };

  const text: string[] = [];
  if (!hidden && !is('hides the difference text')) text.push(difference ?? '');
  if (!is('hides the held-back words')) text.push(...onPage.map((p) => p.heldBack ?? ''));

  const failed = onPage.map((p) => (script && failsNow(p) && !is('leaves a failed picture without words'))
    || stale.has(p)
    || (anyFailed() && is('says that both failed'))
    || (p.load === 'pending' && is('says that a picture on its way could not be loaded')));

  const shape = (p: Picture) => {
    if (p.load === 'pending' && is('takes no room until a picture arrives')) return 0;
    if (is('crops the pictures to one shape')) return 1.2;
    // Without a readable size the box takes the file's own proportions: 390 by 320 in these cases.
    if (p.size?.some((n) => (n as number) < 0) && is('takes a number below zero as a size')) return 0;
    const [w, h] = sized(p) ? p.size as [number, number]
      : is('stretches a picture whose size it cannot read') ? [1, 1] : [390, 320];
    return Math.round((w / h) * 10) / 10;
  };

  const large = shown === null ? undefined : inView(shown);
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

  if (closed && later.some((step) => step.do === 'hold') && is('puts a held picture back when the large view closes')) {
    found.push(...heldOnes.flatMap((p) => [p.alt ?? '', p.src ?? '']));
  }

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
    places: onPage.length + (is('keeps an empty second place') && onPage.length === 1 && gone === null ? 1 : 0)
      + (is('draws a third picture') ? 1 : 0),
    controls: controls.length * (is('gives a picture two controls') ? 2 : 1)
      + (focus === 'part' && is('makes the part a stop of the Tab key to give it the focus') ? 1 : 0),
    signs: onPage.map((p) => pressable(p) && !is('shows no sign that a picture opens')),
    text: list('text').filter((part) => text.includes(part)),
    differenceFirst: !is('puts the difference after the pictures'),
    sideways: is('is wider than the screen') || (open && is('lets the whole large view scroll sideways') && enlarged),
    cut: (page.textScale ?? 1) > 1 && narrow && is('cuts words off at large text'),
    shapes: onPage.map(shape),
    names: controls.flatMap((p) => (is('gives a picture two controls') ? [nameOf(p), nameOf(p)] : [nameOf(p)])),
    heard: onPage.map(heardOf),
    // Both words under the first picture leave the second one without its own.
    wordsWith: onPage.map((_, i) => words.length > 0 && !(i > 0 && (is('sets both words under the first picture')
      || (!script && is('sets both words under the first picture until it has started'))))),
    viewName: viewName(),
    largeHeard: describedLarge ? (is('gives the description twice in the large view') ? 2 : 1) : 0,
    descriptionFollows: describedLarge && switchThere && !is('gives the description before the switch'),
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
      : onPage.length > 1 && !is('names the part that takes the focus by a word, also with two pictures')
        ? difference : onPage[onPage.length - 1]?.word,
    // A held picture has nothing to press.
    enlargeControl: open && !is('has no control to enlarge') && (!largeShownFails || is('offers to enlarge a failed picture'))
      && (!(worded !== null && isHeld(inView(worded))) || is('offers to enlarge a held picture')
        || is('offers a one-way enlarge control on a held picture')),
    enlargeTurns: open && !is('has no control to enlarge') && !(worded !== null && isHeld(inView(worded)))
      && !is('has an enlarge control that does not turn back') && !is('cannot go back to the whole picture'),
    enlarged: enlarged && !is('enlarges too little') && !is('enlarges to 195% of the whole width'),
    ownSize: enlarged && !is('enlarges too little') && !is('stops at twice the width of the whole picture'),
    movable: enlarged && !is('moves the picture by dragging only'),
    pinch: !is('blocks pinch zoom'),
    at,
    atTop: enlarged && !is('starts the enlarged picture in its middle'),
    drawnLarger: open && !enlarged && is('draws a small picture larger than it is'),
    failed,
    largeFailed: open && (largeShownFails || (shown !== null && late.has(pictures[shown]!) && is('says in the large view that a picture which loaded late has failed'))) && !is('says nothing in the large view'),
    file,
    filtered: is('filters the pictures') || (page.colorScheme === 'dark' && is('dims the pictures in dark')),
    moves: is('opens and enlarges with a movement') || (closed && is('closes with a movement'))
      || (is('moves the pictures on a switch') && later.some((step) => step.do === 'switch')),
  };
}
