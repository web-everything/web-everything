/**
 * A logic model of the drawer: the dialog's model with what DW-2 to DW-5 add. It draws nothing: it works out, from the
 * steps of a case, what a right part would let a driver observe, or what a part with one named fault would. It proves no
 * driver. Every case, of this suite or of the dialog's, goes the same way: the steps the drawer shares with the dialog
 * are handed to the dialog's model, and what the drawer adds is worked out around it.
 */
import type { ConformanceVector } from '../schema.js';
import { runVector as runDialog, samples as dialogSamples, type Sample as DialogSample } from './dialog.fixture.js';

/** The faulty samples, by the words of their lines in the harness contract. */
export const samples = [
  'sends no dialog-cancel at the end edge', 'closes a sheet although the page stopped it',
  'does not close on a press above a sheet', 'closes on a swipe towards its edge',
  'stands at the end without a side', 'does not follow the direction of writing', 'does not read side end',
  'does not read side bottom', 'takes an unknown word for the end', 'does not warn about an unknown side',
  'warns about a side it knows', 'does not reach over the full height', 'does not reach over the full width',
  'keeps the edge when the side changes', 'moves the focus when the side changes',
  'loses the scroll place when the side changes', 'loses what was typed when the side changes',
  'closes and opens again when the side changes',
  'leaves no strip on a narrow window', 'leaves no strip on a wide window', 'covers a narrow window from side to side',
  'takes a press on the strip for a press inside', 'grows past a window narrower than 320',
  'shows no Close control below 320', 'gives a sheet a fixed height that short content fits into',
  'lets a sheet fill the window', 'lets long content push the actions out of a sheet', 'cuts off long content of a sheet',
  'stays open when a link is followed', 'stays open when Enter follows a link', 'stays open when a link in a sheet is followed',
  'closes after the page has heard the click', 'gives the focus back after the page has heard the click',
  'calls a closing by a link explicit', 'asks before a link closes it', 'sends no dialog-closed for a link',
  'says it is open after a link closed it', 'keeps the page locked after a link closed it',
  'stays open when the page cancels the click', 'stays open for a link to a place in the same page',
  'closes for a link with a modifier key', 'closes for a link that opens a new tab', 'closes on every press inside',
  'cancels the click of a link it closes for', 'clicks the link a second time',
  'slides in although the reader asks for less', 'takes the focus only when it has slid in',
  'does not hear Escape until it has slid in', 'does not take a press on Close until it has slid in',
  'does not hear a press beside until it has slid in', 'does not close for a link until it has slid in',
  'does not take the side from the property', 'does not put a side set by the page on the attribute',
  'reads back the side it started with', 'keeps the edge when the side is taken away',
  'keeps the width of a sheet when it turns to a side', 'keeps the height of a side when it turns into a sheet',
  'does not close for a link among the actions', 'does not close for a link that was added later',
  'loses what was typed when a link closes it', 'lets only the closing by a link bubble',
  'does not warn about an unknown side set by the property', 'gives no side word without the attribute',
  'reads an unknown side back as it was written', 'loses what was ticked when a link closes it',
  'draws a tick that it does not tell',
] as const;
export type Sample = (typeof samples)[number];

type Item = { id: string; kind: string; opens?: string; takesFocus?: boolean; cancels?: boolean };
type Step = {
  do: string;
  attributes?: Record<string, string | boolean | null>;
  content?: Item[];
  actions?: Item[];
  item?: Item;
  window?: number;
  direction?: string;
  motion?: string;
  on?: string;
  held?: string;
  key?: string;
  to?: boolean | string;
  toward?: string;
  wait?: boolean;
  of?: string | string[];
  property?: string;
};
type Seen = Record<string, unknown>;

/** A fault of one side only is the dialog's own fault, at that side. */
const atOneSide: Partial<Record<Sample, [string, DialogSample]>> = {
  'sends no dialog-cancel at the end edge': ['end', 'sends no dialog-cancel'],
  'closes a sheet although the page stopped it': ['bottom', 'closes although the page stopped it'],
  'does not close on a press above a sheet': ['bottom', 'does not close on a press beside'],
};

/** `whileMoving`, when given, collects the steps that were taken while the drawer was still moving. */
export function runVector(
  vector: ConformanceVector, fault?: Sample | DialogSample, whileMoving?: string[],
): Record<string, unknown> {
  const steps = vector.steps as unknown as Step[];
  const is = (sample: Sample) => fault === sample;
  const page = steps[0]!;
  const window = page.window ?? 1024;
  const rtl = page.direction === 'rtl';

  let word = page.attributes!.side as string | undefined;
  const known = (w: string | undefined) => w === undefined || ['start', 'end', 'bottom'].includes(w);
  let unknownSeen = !known(word);
  let knownGiven = word !== undefined && known(word);

  const oneSide = atOneSide[fault as Sample];
  const dialogFault: DialogSample | undefined = oneSide
    ? (oneSide[0] === word ? oneSide[1] : undefined)
    : (dialogSamples as readonly string[]).includes(fault ?? '') ? fault as DialogSample : undefined;

  const items = new Map<string, Item>();
  const note = (list: Item[] = []) => { for (const item of list) items.set(item.id, item); };

  /** What the dialog's model is told, so far. */
  const told: Step[] = [];
  const dialog = (): Seen => runDialog({ ...vector, steps: told as unknown as ConformanceVector['steps'] }, dialogFault);
  const isShown = () => (dialog().shown as string[]).length > 0;

  let stopping = false;
  let moving = false;
  /** The side as the page gave it last, by the attribute or the property. */
  let given = page.attributes!.side as string | undefined;
  const actionIds = new Set((page.actions ?? []).map((item) => item.id));
  const addedIds = new Set<string>();
  let turnedFrom: 'sheet' | 'side' | undefined;
  let scrollPlace = '';
  let lostTyped = false;
  let ticked = false;
  let lostTicked = false;
  let reopened = false;
  let linkClosed = false;
  const clicks: string[] = [];
  const followed: string[] = [];
  const focusAtClick: unknown[] = [];
  const shownAtClick: unknown[] = [];
  /** The places in the events, and in the reasons, of what a link brought about. */
  const linkEvents: number[] = [];
  const linkReasons: number[] = [];
  let askedForLink: number | undefined;
  const readings: Seen[] = [];

  /** What a read of the property `side` gives: the word that counts. */
  const sideWord = (): string | null => {
    const w = is('reads back the side it started with') ? page.attributes!.side as string | undefined : given;
    if (w === undefined) return is('gives no side word without the attribute') ? null : 'start';
    return known(w) || is('reads an unknown side back as it was written') ? w : 'start';
  };

  const side = (): string => {
    if (word === 'end') return is('does not read side end') ? 'start' : 'end';
    if (word === 'bottom') return is('does not read side bottom') ? 'start' : 'bottom';
    if (word === undefined) return is('stands at the end without a side') ? 'end' : 'start';
    return !known(word) && is('takes an unknown word for the end') ? 'end' : 'start';
  };

  const touches = (): string[] => {
    const at = side();
    if (at === 'bottom') {
      if (is('lets a sheet fill the window')
        || (turnedFrom === 'side' && is('keeps the height of a side when it turns into a sheet'))) {
        return ['left', 'top', 'right', 'bottom'];
      }
      return is('does not reach over the full width') ? ['left', 'bottom'] : ['left', 'right', 'bottom'];
    }
    if (window <= 320 && is('covers a narrow window from side to side')) return ['left', 'top', 'right', 'bottom'];
    // A side as wide as the window, or a sheet as high as it, lies on all four edges.
    if (turnedFrom === 'sheet' && is('keeps the width of a sheet when it turns to a side')) {
      return ['left', 'top', 'right', 'bottom'];
    }
    const onLeft = (at === 'start') !== (rtl && !is('does not follow the direction of writing'));
    const full = onLeft ? ['left', 'top', 'bottom'] : ['top', 'right', 'bottom'];
    return is('does not reach over the full height') ? full.filter((edge) => edge !== 'bottom') : full;
  };

  const strip = (): boolean => {
    if (window <= 320) return !is('leaves no strip on a narrow window') && !is('covers a narrow window from side to side');
    return !is('leaves no strip on a wide window');
  };

  const observe = (): Seen => {
    const base = dialog();
    const up = (base.shown as string[]).length > 0;
    const events = [...base.events as string[]];
    const reasons = [...base.reasons as (string | null)[]];
    const cancelReasons = [...base.cancelReasons as (string | null)[]];
    for (const n of linkReasons) {
      if (reasons[n] !== null) reasons[n] = is('calls a closing by a link explicit') ? 'explicit' : 'link';
    }
    if (is('sends no dialog-closed for a link')) {
      for (const n of [...linkEvents].reverse()) events.splice(n, 1);
      for (const n of [...linkReasons].reverse()) reasons.splice(n, 1);
    }
    if (askedForLink !== undefined) {
      events.splice(askedForLink, 0, 'dialog-cancel');
      cancelReasons.push('link');
    }
    if (reopened) events.push('dialog-closed', 'dialog-opened');
    const long = [...items.values()].some((i) => i.kind === 'text');
    const sheet = up && side() === 'bottom';
    const inSight = base.inSight as string[] | null;
    const reachable = base.reachable as string[] | null;
    const low = !is('lets a sheet fill the window')
      && !(turnedFrom === 'side' && is('keeps the height of a side when it turns into a sheet'));
    return {
      ...base,
      events, reasons, cancelReasons,
      openProperty: linkClosed && is('says it is open after a link closed it') ? true : base.openProperty,
      pageScrolls: linkClosed && is('keeps the page locked after a link closed it') ? false : base.pageScrolls,
      warned: base.warned
        || (unknownSeen && !is('does not warn about an unknown side'))
        || (knownGiven && is('warns about a side it knows')),
      touches: up ? touches() : null,
      strip: up ? strip() && !(turnedFrom === 'sheet' && is('keeps the width of a sheet when it turns to a side')) : null,
      heightFollowsContent: sheet ? low && !is('gives a sheet a fixed height that short content fits into') : null,
      withinNineTenths: sheet ? low : null,
      // What is drawn, and what is told: where the two differ, neither of them is the answer.
      ticked: ticked && !lostTicked && is('draws a tick that it does not tell') ? 'drawn and told differ' : ticked && !lostTicked,
      sideProperty: sideWord(),
      bubbled: is('lets only the closing by a link bubble') ? linkEvents.map((n) => events[n]) : base.bubbled,
      sideAttribute: (is('does not put a side set by the page on the attribute')
        ? page.attributes!.side as string | undefined : given) ?? null,
      inSight: sheet && long && inSight && is('lets long content push the actions out of a sheet')
        ? inSight.filter((name) => name === 'title' || name === 'close') : inSight,
      reachable: sheet && long && reachable && is('cuts off long content of a sheet') ? reachable.slice(0, 1) : reachable,
      inWindow: up && window < 320 && is('grows past a window narrower than 320') ? false : base.inWindow,
      closeSeen: up && window < 320 && is('shows no Close control below 320') ? false : base.closeSeen,
      typed: lostTyped ? '' : base.typed,
      scrollPlace: up ? scrollPlace : '',
      moved: base.moved || (page.motion === 'reduced' && is('slides in although the reader asks for less')),
      clicks: [...clicks], followed: [...followed], focusAtClick: [...focusAtClick], shownAtClick: [...shownAtClick],
    };
  };

  /** Closes the drawer for a link, as the page closing it would, and notes what that brought about. */
  const closeForLink = () => {
    const before = dialog();
    told.push({ do: 'set', to: false });
    if (is('loses what was typed when a link closes it')) lostTyped = true;
    if (is('loses what was ticked when a link closes it')) lostTicked = true;
    const after = dialog();
    for (let n = (before.events as string[]).length; n < (after.events as string[]).length; n++) linkEvents.push(n);
    for (let n = (before.reasons as unknown[]).length; n < (after.reasons as unknown[]).length; n++) linkReasons.push(n);
    linkClosed = true;
  };

  /** A link inside, pressed or followed by `Enter`, while the drawer is shown. */
  const link = (item: Item, held: string | undefined, byKey: boolean) => {
    const away = held !== undefined || item.opens === 'new-tab';
    const stays = (away && !(held !== undefined && is('closes for a link with a modifier key'))
      && !(item.opens === 'new-tab' && is('closes for a link that opens a new tab')))
      || is('stays open when a link is followed')
      || (byKey && is('stays open when Enter follows a link'))
      || (side() === 'bottom' && is('stays open when a link in a sheet is followed'))
      || (Boolean(item.cancels) && is('stays open when the page cancels the click'))
      || (item.opens === 'same-page' && is('stays open for a link to a place in the same page'))
      || (moving && is('does not close for a link until it has slid in'))
      || (actionIds.has(item.id) && is('does not close for a link among the actions'))
      || (addedIds.has(item.id) && is('does not close for a link that was added later'));
    const late = !stays && is('closes after the page has heard the click');
    const unfocused = !stays && is('gives the focus back after the page has heard the click');
    let closing = !stays;
    if (closing && is('asks before a link closes it')) {
      askedForLink = (dialog().events as string[]).length;
      if (stopping) closing = false;
    }

    if (closing && !late) {
      closeForLink();
      if (unfocused) told.push({ do: 'focus', on: undefined });
    }
    const atClick = dialog();
    clicks.push(item.id);
    shownAtClick.push(atClick.shown);
    focusAtClick.push(atClick.focused ?? null);
    // The page can move the focus out only when the drawer no longer holds it in.
    if (item.takesFocus && !isShown()) told.push({ do: 'focus', on: 'field' });
    const held_back = closing && is('cancels the click of a link it closes for');
    if (!item.cancels && !held_back) followed.push(away ? `${item.id} in a new tab` : item.id);
    if (closing && is('clicks the link a second time')) {
      clicks.push(item.id);
      shownAtClick.push(atClick.shown);
      focusAtClick.push(atClick.focused ?? null);
    }
    if (closing && late) closeForLink();
    if (closing && unfocused) told.push({ do: 'focus', on: 'opener' });
  };

  const inside = (s: Step) => {
    const item = s.on === undefined ? undefined : items.get(s.on);
    if (!isShown()) {
      told.push(s);
      return;
    }
    if (s.on === 'close' && moving && is('does not take a press on Close until it has slid in')) return;
    if (is('closes on every press inside') && item && item.kind !== 'link') {
      told.push({ do: 'set', to: false });
      return;
    }
    if (item?.kind === 'text') return;
    told.push(s);
    if (item?.kind === 'tick') ticked = !ticked;
    if (item?.kind === 'link') link(item, s.held, false);
  };

  /** The edge of the window the drawer stands at. */
  const ownEdge = (): string => (side() === 'bottom' ? 'bottom' : (side() === 'start') !== rtl ? 'left' : 'right');

  for (const s of steps) {
    // The first step after one that did not wait is taken during the movement, and so is a read before it.
    const during = moving && s.wait !== false;
    if (during) whileMoving?.push(s.do);
    note(s.content);
    note(s.actions);
    if (s.item) { note([s.item]); addedIds.add(s.item.id); }

    if (s.do === 'read') {
      const now = observe();
      if (moving && is('takes the focus only when it has slid in')) now.focused = 'opener';
      readings.push(Object.fromEntries((s.of as string[]).map((k) => [k, now[k]])));
    } else if (s.do === 'press') inside(s);
    else if (s.do === 'key' && s.key === 'Enter') {
      const item = items.get(String(dialog().focused));
      if (item?.kind === 'link' && isShown()) link(item, s.held, true);
    } else if (s.do === 'key') {
      if (!(moving && is('does not hear Escape until it has slid in'))) told.push(s);
    } else if (s.do === 'press-beside') {
      if (moving && is('does not hear a press beside until it has slid in')) continue;
      if (!(side() !== 'bottom' && is('takes a press on the strip for a press inside'))) told.push(s);
    } else if (s.do === 'scroll') {
      if (s.on === undefined) throw new Error('a scroll step has no `on`');
      if (isShown()) scrollPlace = s.on;
    } else if (s.do === 'swipe') {
      if (is('closes on a swipe towards its edge') && isShown() && items.has(s.on!) && s.toward === ownEdge()) {
        told.push({ do: 'press-beside' });
      }
    } else if ((s.do === 'change' && s.attributes && 'side' in s.attributes) || (s.do === 'set' && s.property === 'side')) {
      const byProperty = s.do === 'set';
      const next = ((byProperty ? s.to : s.attributes!.side) ?? undefined) as string | undefined;
      unknownSeen ||= !known(next) && !(byProperty && is('does not warn about an unknown side set by the property'));
      knownGiven ||= !byProperty && next !== undefined && known(next);
      given = next;
      const was = side();
      if (!is('keeps the edge when the side changes')
        && !(next === undefined && is('keeps the edge when the side is taken away'))
        && !(byProperty && is('does not take the side from the property'))) word = next;
      if (was === 'bottom' && side() !== 'bottom') turnedFrom = 'sheet';
      if (was !== 'bottom' && side() === 'bottom') turnedFrom = 'side';
      if (isShown()) {
        if (is('moves the focus when the side changes')) told.push({ do: 'focus', on: 'title' });
        if (is('loses the scroll place when the side changes')) scrollPlace = '';
        if (is('loses what was typed when the side changes')) lostTyped = true;
        if (is('closes and opens again when the side changes')) reopened = true;
      }
      if (!byProperty) told.push(s);
    } else {
      if (s.do === 'stop') stopping = true;
      if (s.wait === false) moving = page.motion !== 'reduced';
      told.push(s);
    }
    // The first step that waits ends the movement.
    if (during && s.do !== 'read') moving = false;
  }

  return { ...observe(), readings };
}
