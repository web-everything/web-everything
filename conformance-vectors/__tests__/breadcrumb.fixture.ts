/**
 * A logic model of the breadcrumb. It draws nothing: it works out, from the steps of a case, what a right part would let
 * a driver observe, or what a part with one named fault would. Widths are counted in letters. It proves no driver.
 */
import type { ConformanceVector } from '../schema.js';

/** The faulty samples, by the words of their line in the harness contract. */
export const samples = [
  'gives the part no landmark', 'does not name the landmark', 'takes a label of blanks for a name',
  'keeps its own word although a label is given', 'does not tell an ordered list', 'draws a trail of one item',
  'keeps a landmark when nothing is drawn', 'draws an empty trail', 'does not read items from the attribute',
  'draws a text in place of the list', 'draws items without words', 'leaves out an entry that is wrong',
  'does not warn about wrong items', 'warns although all is well', 'links the current item',
  'does not mark the current item', 'leaves items without an address out', 'links every item with any text as address',
  'links an empty address', 'follows nothing', 'cancels the click and leads itself', 'leads there although the page cancels',
  'sends an event when a link is followed', 'opens a new tab for every press', 'links every address',
  'links a user name in the address', 'follows a refused address on a press', 'follows a refused address on the second press',
  'hides the words of a refused address', 'does not warn about a refused address', 'puts the address in the warning',
  'puts the user name in the warning', 'refuses every full address', 'reads the words as markup', 'reads the label as markup',
  'draws no separator', 'draws a separator before the first', 'draws a separator after the last', 'draws none beside the button',
  'tells the separators', 'wraps instead of folding', 'does not fold', 'folds everything that may fold at once',
  'folds the first item first', 'folds from the side of the current item', 'never folds the first item',
  'folds the item before the current one too', 'puts the button at the start', 'puts the button at the end',
  'folds a trail that just fits', 'hides folded items from sight only', 'leaves folded items in the Tab order',
  'leaves the links out of the Tab order', 'does not cut the current item', 'lets the trail scroll instead of cutting',
  'cuts the item before the current one', 'cuts without a sign', 'tells only what is seen of a cut item',
  'shows nothing on hover', 'does not let the trail be scrolled', 'lets the trail widen the page',
  'does not measure anew when the room changes', 'does not measure anew when the text grows',
  'does not measure anew when the typeface changes', 'does not measure anew when the items change',
  'does not tell the button as a button', 'gives the button no name', 'does not say that it is open',
  'keeps saying open after it has folded', 'does not open on a press', 'does not open on Enter', 'does not open on Space',
  'leaves the focus on the button when it opens', 'moves the focus to the last item that came',
  'moves the focus to the first link that came', 'makes the first item that came a Tab stop', 'does not fold on a second press',
  'loses the focus on a second press', 'does not fold on Escape', 'does not fold on Escape from the button',
  'loses the focus on Escape', 'lets Escape close what the part stands in', 'folds on Escape from anywhere',
  'folds on a press beside it', 'folds when the focus leaves', 'folds when the room changes',
  'folds when the items change', 'keeps the item cut when it is open', 'keeps the items on one line when it is open',
  'keeps the button when everything fits', 'remembers that it was open', 'loses the focus when the button goes',
  'gives the focus to the first item when the button goes', 'takes the focus from a link when the button goes',
  'loses the focus of a link on any change of the items', 'keeps the focus by place', 'takes the same words for the same item',
  'takes the same address for the same item', 'gives the focus to the first link when a link goes',
  'takes the focus from the button when the items change', 'sends the focus to the trail when no link is left',
  'takes the focus when the items change', 'does not draw items set anew', 'does not read the attribute set anew',
  'does not take up a new label', 'keeps the old name when the label is taken away', 'does not take the trail away',
  'draws what is pressed smaller than a control', 'gives the trail no part name', 'names the current item as an item',
  'gives the separator no part name', 'gives the button no part name', 'keeps the link styles of the page out',
  'refuses relative addresses', 'looks only at how the text of an address begins',
  'takes the login of the page for one of the link',
  'lets every login through on a page with a login',
  'stays open when the items are taken away', 'loses the focus of a link that folds away',
  'says nothing about being closed', 'gives the focus to the last link on every change',
  'holds the focus when Tab is pressed',
  'keeps the focus on a link that larger text folds away', 'keeps the focus on a link that a typeface folds away',
  'moves the focus to the button only when the button is new', 'leaves the focus on a last link that is folded',
] as const;
export type Sample = (typeof samples)[number];

type Item = { id: string; words?: string; href?: string };
type Step = {
  do: string; attributes?: { label?: string }; items?: unknown; to?: unknown; as?: 'attribute'; on?: string;
  key?: string; held?: string; of?: string[]; room?: string; inside?: 'dialog'; opened?: 'login'; cancels?: boolean; linkStyle?: boolean;
};

const WIDE = 100000;
const OWN_WORD = 'Breadcrumb';

export function runVector(vector: ConformanceVector, fault?: Sample): Record<string, unknown> {
  const steps = vector.steps as unknown as Step[];
  const is = (sample: Sample) => fault === sample;
  const first = steps[0];

  let label: string | null = first.attributes!.label ?? null;
  let textScale = 1;
  let faceScale = 1;
  let open = false;
  let saidOpen = false;
  let remembered = false;
  let focused: string | null = 'before';
  let outerOpen = true;
  let cameAsText: string | null = null;
  let tabbed: string[] = [];
  const clicks: string[] = [];
  const followed: string[] = [];
  const cancelledBefore: string[] = [];
  const events: string[] = [];
  const warnings: string[] = [];
  const refusedSeen: string[] = [];
  const readings: Record<string, unknown>[] = [];
  /** The labels that the page gave earlier. */
  const oldLabels: string[] = [];
  /** What the page gives as `label` now; `label` is what the part draws from. */
  let given: string | null = first.attributes!.label ?? null;

  // What the page gives, and what the part makes of it.

  const hasWords = (e: unknown) => typeof e === 'object' && e !== null && !!(e as Item).words?.trim();
  const scheme = (href: string) => /^([a-z][a-z0-9+.-]*):/i.exec(href)?.[1].toLowerCase();
  const base = first.opened === 'login' && is('takes the login of the page for one of the link')
    ? 'https://sam:word@shop.example/tools/saws/' : 'https://shop.example/tools/saws/';
  /** The address that the browser makes of it on the page of the cases; none where it can't read it. */
  const resolved = (href: string) => {
    try { return new URL(href, base); } catch { return null; }
  };
  const userOf = (href: string) => {
    const url = resolved(href);
    if (!url || (!url.username && !url.password)) return undefined;
    return url.username + (url.password ? `:${url.password}` : '');
  };
  /** Whether RV-6 and BC-3 let a part link the address. */
  const allowed = (href: string) => {
    const s = scheme(href);
    if (is('refuses relative addresses') && !s) return false;
    if (is('refuses every full address') && s) return false;
    if (!s && is('looks only at how the text of an address begins')) return true;
    const url = resolved(href);
    return !!url && (url.protocol === 'http:' || url.protocol === 'https:') && userOf(href) === undefined;
  };
  const mayLink = (href: string) => allowed(href)
    || (first.opened === 'login' && userOf(href) !== undefined && is('lets every login through on a page with a login')) || is('links every address')
    || (is('links a user name in the address') && userOf(href) !== undefined);

  /** The items of a given value: none where the value is wrong. */
  const take = (given: unknown, as?: 'attribute'): Item[] => {
    if (as === 'attribute' && is('does not read items from the attribute')) return [];
    const warn = () => { if (!is('does not warn about wrong items')) warnings.push('the items are wrong'); };
    if (!Array.isArray(given)) {
      warn();
      return is('draws a text in place of the list') && typeof given === 'string'
        ? given.split(',').map((words, at) => ({ id: `text-${at}`, words })) : [];
    }
    let list = given as Item[];
    if (!list.every(hasWords)) {
      warn();
      const objects = list.filter((e) => typeof e === 'object');
      if (is('draws items without words') && objects.length === list.length) return list;
      if (is('leaves out an entry that is wrong')) list = list.filter(hasWords);
      else return [];
    }
    for (const e of list.slice(0, -1)) {
      if (e.href && !allowed(e.href)) {
        refusedSeen.push(e.href);
        if (!is('does not warn about a refused address')) warnings.push('an address is refused');
        if (is('puts the address in the warning')) warnings.push(`refused ${e.href}`);
        const user = userOf(e.href)?.split(':')[0];
        if (user && is('puts the user name in the warning')) warnings.push(`refused for ${user}`);
      }
    }
    return list;
  };

  let entries: Item[] = take(first.items, first.as);

  /** The items that the trail is made of. */
  const list = (): Item[] => {
    let all = entries;
    if (is('leaves items without an address out')) all = all.filter((e, at) => e.href || at === all.length - 1);
    if (is('hides the words of a refused address')) all = all.filter((e) => !(e.href && !allowed(e.href)));
    if (all.length >= 2) return all;
    if (all.length === 1 && is('draws a trail of one item')) return all;
    return [];
  };
  const idOf = (e: Item) => e.id;
  const current = () => list()[list().length - 1];
  const parent = () => list()[list().length - 2];
  const isLink = (e: Item) => {
    if (e === current() && !is('links the current item')) return false;
    if (e.href === undefined) return is('links every item with any text as address');
    if (e.href === '') return is('links an empty address') || is('links every item with any text as address');
    return mayLink(e.href);
  };

  // Widths, in letters.

  const scale = () => textScale * faceScale;
  const width = (e: Item) => ((e.words?.length ?? 0) + 3) * scale();
  const buttonWidth = () => 6 * scale();
  /** The order in which a right part folds, as places in the list. */
  const rightOrder = (n: number) => (n < 3 ? [] : [...Array.from({ length: n - 3 }, (_, at) => at + 1), 0]);
  const order = (n: number) => {
    const right = rightOrder(n);
    if (!right.length) return right;
    if (is('folds the first item first')) return [...right].sort((a, b) => a - b);
    if (is('folds from the side of the current item')) return [...right.slice(0, -1).reverse(), 0];
    if (is('never folds the first item')) return right.slice(0, -1);
    if (is('folds the item before the current one too')) return [...right, n - 2];
    return right;
  };
  const widthWith = (all: Item[], folds: number[]) => all.reduce((sum, e, at) => sum + (folds.includes(at) ? 0 : width(e)), 0)
    + (folds.length ? buttonWidth() : 0);
  /** The widths of the places of a case are measured on the items of `render`, at the usual text. */
  const measured = Array.isArray(first.items) ? (first.items as Item[]) : [];
  const sized = (name: string) => {
    const n = measured.length;
    const folds = rightOrder(n);
    const w = (k: number) => measured.reduce((sum, e, at) => sum + (folds.slice(0, k).includes(at) ? 0 : (e.words?.length ?? 0) + 3), 0)
      + (k ? 6 : 0);
    if (name === 'wide') return WIDE;
    if (name === 'just') return w(0) + 1;
    if (name === 'one') return w(1) + 1;
    if (name === 'two') return w(2) + 1;
    if (name === 'most') return w(folds.length) + 1;
    if (name === 'cut') return w(folds.length) - Math.floor(measured[n - 1].words!.length / 2);
    return (measured[n - 2].words!.length) - 4;
  };
  let room = sized(first.room ?? 'wide');

  type Layout = { folds: number[]; cut: boolean; scroll: boolean };
  const measure = (): Layout => {
    const all = list();
    const may = order(all.length);
    let k = 0;
    const limit = is('folds a trail that just fits') ? room - 2 : room;
    if (!is('does not fold') && !is('wraps instead of folding')) {
      while (k < may.length && widthWith(all, may.slice(0, k)) > limit) k += 1;
      if (k > 0 && is('folds everything that may fold at once')) k = may.length;
    }
    const folds = may.slice(0, k);
    const over = all.length > 0 && widthWith(all, folds) > room;
    const tooNarrow = over && widthWith(all, folds) - width(current()) > room;
    return { folds, cut: over, scroll: tooNarrow };
  };
  let lay = measure();
  let keptButton = false;
  const hasButton = () => (lay.folds.length > 0 || keptButton) && list().length > 0;

  const foldedPlaces = () => (open ? [] : lay.folds);
  const drawnItems = () => list().filter((_, at) => !foldedPlaces().includes(at));
  const drawn = (): string[] => {
    const all = drawnItems().map(idOf);
    if (!hasButton() || open) return all;
    let at = lay.folds.length ? Math.min(...lay.folds) : 0;
    if (is('puts the button at the start')) at = 0;
    if (is('puts the button at the end')) at = all.length;
    return [...all.slice(0, at), 'button', ...all.slice(at)];
  };
  const cutIds = (): string[] => {
    if (!list().length) return [];
    if (open) return is('keeps the item cut when it is open') && lay.cut ? [current().id] : [];
    if (!lay.cut || is('does not cut the current item') || is('lets the trail scroll instead of cutting')) return [];
    return is('cuts the item before the current one') ? [parent().id, current().id] : [current().id];
  };

  const firstLink = () => (is('gives the focus to the first item when the button goes') ? list()[0] : list().find(isLink))?.id ?? null;

  /** `had`: whether the button was there before the change that the part now measures. */
  const refit = (had = hasButton()) => {
    lay = measure();
    if (had && !lay.folds.length && list().length && is('keeps the button when everything fits')) keptButton = true;
    if (had && !hasButton()) {
      const wasOpen = open;
      if (open) { remembered = is('remembers that it was open'); open = false; }
      if (focused === 'button') focused = is('loses the focus when the button goes') || !list().length ? null : firstLink();
      else if (wasOpen && is('takes the focus from a link when the button goes') && list().some((e) => e.id === focused)) {
        focused = firstLink();
      }
    } else if (!had && hasButton() && remembered) {
      open = true;
    } else if (!open && lay.folds.some((at) => list()[at]?.id === focused) && !staysOnFolded(had)) {
      focused = is('loses the focus of a link that folds away') ? null : 'button';
    }
  };
  /** What made the part measure, and whether the focus fell back to the last link. */
  let cause = '';
  let fellBack = false;
  const staysOnFolded = (had: boolean) => (cause === 'text' && is('keeps the focus on a link that larger text folds away'))
    || (cause === 'typeface' && is('keeps the focus on a link that a typeface folds away'))
    || (had && is('moves the focus to the button only when the button is new'))
    || (fellBack && is('leaves the focus on a last link that is folded'));

  /** The page gives new items. */
  const setItems = (given: unknown, as?: 'attribute') => {
    if (is('does not draw items set anew')) return;
    if (as && is('does not read the attribute set anew')) return;
    const before = list();
    const at = before.findIndex((e) => e.id === focused);
    const old = before[at];
    const next = take(given, as);
    if (is('does not take the trail away') && next.length < 2) return;
    const had = hasButton();
    entries = next;
    if (old) {
      const linked = list().filter(isLink);
      const same = linked.find((e) => {
        if (is('takes the same words for the same item')) return e.words === old.words;
        if (is('takes the same address for the same item')) return e.href === old.href;
        return e.words === old.words && e.href === old.href;
      });
      const last = is('gives the focus to the first link when a link goes') ? linked[0] : linked[linked.length - 1];
      if (is('loses the focus of a link on any change of the items')) focused = null;
      else if (is('keeps the focus by place')) focused = list()[at]?.id ?? null;
      else focused = (same ?? last)?.id ?? (is('sends the focus to the trail when no link is left') ? 'trail' : null);
      fellBack = !same;
      if (is('gives the focus to the last link on every change')) focused = linked[linked.length - 1]?.id ?? null;
    } else if (focused === 'button' && is('takes the focus from the button when the items change')) {
      focused = list().find(isLink)?.id ?? null;
    } else if (focused !== 'button' && is('takes the focus when the items change')) {
      focused = list().find(isLink)?.id ?? null;
    }
    if (open && is('folds when the items change')) open = false;
    // A faulty part may ask for the button only after the new items stand, and then misses that it went.
    if (!is('does not measure anew when the items change')) {
      refit(is('stays open when the items are taken away') ? undefined : had);
    } else if (!list().length && focused === 'button') focused = null;
  };

  const follow = (id: string, held?: string) => {
    const e = list().find((one) => one.id === id)!;
    if (!isLink(e)) {
      const bad = !!e.href && !allowed(e.href);
      const again = is('follows a refused address on the second press') && clicks.includes(`refused:${id}`);
      if (bad && (is('follows a refused address on a press') || again)) followed.push(e.href!);
      if (bad && is('follows a refused address on the second press')) clicks.push(`refused:${id}`);
      return;
    }
    focused = id;
    clicks.push(id);
    const stopped = is('cancels the click and leads itself');
    if (stopped) cancelledBefore.push(id);
    const cancelled = first.cancels && !is('leads there although the page cancels');
    const newTab = held === 'Control' || is('opens a new tab for every press');
    if (!cancelled && !is('follows nothing')) followed.push((e.href ?? '') + (newTab ? ' in a new tab' : ''));
    if (is('sends an event when a link is followed')) events.push('followed');
  };

  const openIt = () => {
    const came = lay.folds.map((at) => at).sort((a, b) => a - b).map((at) => list()[at]);
    open = true;
    saidOpen = true;
    if (is('leaves the focus on the button when it opens')) return;
    let to = came[0];
    if (is('moves the focus to the last item that came')) to = came[came.length - 1];
    if (is('moves the focus to the first link that came')) to = came.find(isLink) ?? came[0];
    focused = to?.id ?? focused;
    cameAsText = to && !isLink(to) ? to.id : null;
  };
  const press = () => {
    if (!hasButton()) return;
    focused = 'button';
    if (!open) return openIt();
    if (is('does not fold on a second press')) return;
    open = false;
    remembered = false;
    if (is('loses the focus on a second press')) focused = null;
  };
  const inTrail = () => focused === 'button' || list().some((e) => e.id === focused);
  const escape = () => {
    if (!open || is('does not fold on Escape')) return;
    if (!inTrail() && !is('folds on Escape from anywhere')) return;
    if (focused === 'button' && is('does not fold on Escape from the button')) return;
    const inside = inTrail();
    open = false;
    if (inside) focused = is('loses the focus on Escape') ? null : 'button';
    if (first.inside === 'dialog' && is('lets Escape close what the part stands in')) outerOpen = false;
  };

  /** Of the element names that the case asks about, those of which no element was made from a given text. */
  const noElement = () => {
    const asked = ((vector.expect as Record<string, unknown>).noElement as string[] | undefined) ?? [];
    return asked.filter((tag) => !(
      (is('reads the words as markup') && drawnItems().some((e) => e.words!.includes(`<${tag}>`)))
      || (is('reads the label as markup') && !!label?.includes(`<${tag}>`))
    ));
  };
  /** What is left of a text that is read as markup. */
  const unmarked = (text: string) => text.split('<').map((part, at) => (at ? part.slice(part.indexOf('>') + 1) : part)).join('');
  const written = (text: string, sample: Sample) => (is(sample) ? unmarked(text) : text);

  const landmark = () => {
    if (is('gives the part no landmark')) return null;
    if (!list().length && !is('keeps a landmark when nothing is drawn') && !is('draws an empty trail')) return null;
    if (is('does not name the landmark')) return '';
    if (is('keeps its own word although a label is given')) return OWN_WORD;
    if (label !== null && is('takes a label of blanks for a name')) return label;
    return label?.trim() ? written(label, 'reads the label as markup') : OWN_WORD;
  };

  const tabItems = () => {
    if (is('leaves the links out of the Tab order')) return [];
    const reach = is('leaves folded items in the Tab order') ? list() : drawnItems();
    return reach.filter((e) => isLink(e) || (open && e.id === cameAsText && is('makes the first item that came a Tab stop'))).map(idOf);
  };

  const separators = () => {
    const all = drawn();
    if (is('draws no separator')) return [];
    let pairs = all.slice(1).map((one, at) => `${all[at]}+${one}`);
    if (is('draws none beside the button')) pairs = pairs.filter((pair) => !pair.includes('button'));
    if (all.length && is('draws a separator before the first')) pairs = [`+${all[0]}`, ...pairs];
    if (all.length && is('draws a separator after the last')) pairs = [...pairs, `${all[all.length - 1]}+`];
    return pairs;
  };

  const observe = (): Record<string, () => unknown> => ({
    landmark,
    namedBy: () => {
      const name = landmark();
      if (name === null) return null;
      if (!name.trim()) return 'empty';
      if (name === given) return 'label';
      return oldLabels.includes(name) ? 'old' : 'own';
    },
    listTold: () => {
      if (is('does not tell an ordered list')) return null;
      return list().length || is('draws an empty trail') ? 'ordered' : null;
    },
    drawn,
    toldNames: () => {
      const told = is('hides folded items from sight only') ? list() : drawnItems();
      return told.map((e) => {
        const name = written(e.words ?? '', 'reads the words as markup');
        return cutIds().includes(e.id) && is('tells only what is seen of a cut item') ? `${name.slice(0, 5)}…` : name;
      });
    },
    shownWords: () => drawnItems().map((e) => written(e.words ?? '', 'reads the words as markup')),
    links: () => drawnItems().filter(isLink).map(idOf),
    currentTold: () => (!list().length || is('does not mark the current item') ? [] : drawnItems().filter((e) => e === current()).map(idOf)),
    warned: () => warnings.length > 0 || is('warns although all is well'),
    inWarning: () => refusedSeen.filter((href) => {
      const secrets = [href, ...(userOf(href)?.split(':') ?? [])];
      return warnings.some((text) => secrets.some((secret) => text.includes(secret)));
    }),
    noElement,
    button: hasButton,
    buttonTold: () => hasButton() && !is('does not tell the button as a button'),
    buttonNamed: () => hasButton() && !is('gives the button no name'),
    expanded: () => {
      if (!hasButton()) return null;
      if (is('does not say that it is open')) return false;
      if (is('says nothing about being closed') && !open) return 'not told';
      return is('keeps saying open after it has folded') ? saidOpen : open;
    },
    rows: () => {
      if (!list().length) return null;
      const long = widthWith(list(), []) > room;
      if (open) return is('keeps the items on one line when it is open') || !long ? 'one' : 'more';
      return is('wraps instead of folding') && long ? 'more' : 'one';
    },
    cut: cutIds,
    cutSign: () => (is('cuts without a sign') ? [] : cutIds()),
    hoverShows: () => (is('shows nothing on hover') ? [] : cutIds()),
    parentCut: () => list().length > 1 && cutIds().includes(parent().id),
    parentReached: () => !(lay.scroll && is('does not let the trail be scrolled')),
    scrolls: () => {
      if (open || !lay.cut) return false;
      if (is('lets the trail scroll instead of cutting')) return true;
      return lay.scroll && !is('does not let the trail be scrolled');
    },
    inPlace: () => !((lay.cut || widthWith(list(), []) > room) && is('lets the trail widen the page')),
    separators,
    toldExtra: () => (is('tells the separators') ? separators().map(() => '›') : []),
    focused: () => focused,
    tabItems: () => tabbed,
    outerOpen: () => outerOpen,
    clicks: () => clicks.filter((id) => !id.startsWith('refused:')),
    followed: () => [...followed],
    cancelledBefore: () => [...cancelledBefore],
    events: () => [...events],
    parts: () => {
      if (!list().length) return [];
      return [
        ...(is('gives the trail no part name') ? [] : ['breadcrumb']),
        'item',
        ...(is('names the current item as an item') ? [] : ['current']),
        ...(is('gives the separator no part name') || !separators().length ? [] : ['separator']),
        ...(hasButton() && !is('gives the button no part name') ? ['button'] : []),
      ];
    },
    smallTargets: () => {
      if (!is('draws what is pressed smaller than a control')) return [];
      return drawn().filter((id) => id === 'button' || drawnItems().some((e) => e.id === id && isLink(e)));
    },
    styledLinks: () => (!first.linkStyle || is('keeps the link styles of the page out') ? [] : drawnItems().filter(isLink).map(idOf)),
  });

  for (const s of steps.slice(1)) {
    if (s.do === 'press') {
      if (s.on === 'button') {
        if (!is('does not open on a press') || open) press();
        else focused = 'button';
      } else if (s.on === 'beside') {
        focused = 'beside';
        if (is('folds on a press beside it')) open = false;
      } else if (drawnItems().some((e) => e.id === s.on)) follow(s.on!, s.held);
    } else if (s.do === 'focus') {
      if (s.on === 'button' ? hasButton() : drawnItems().some((e) => e.id === s.on)) focused = s.on!;
    } else if (s.do === 'key') {
      if (s.key === 'Escape') escape();
      else if (focused === 'button') {
        if (!is(s.key === 'Enter' ? 'does not open on Enter' : 'does not open on Space')) press();
      }
    } else if (s.do === 'walk') {
      tabbed = tabItems();
      const firstStop = drawn().find((id) => id === 'button' || tabbed.includes(id));
      if (is('holds the focus when Tab is pressed') && firstStop) {
        tabbed = [...tabbed, 'stuck'];
        focused = firstStop;
      } else {
        focused = 'after';
        if (is('folds when the focus leaves')) open = false;
      }
    } else if (s.do === 'room') {
      room = sized(s.to as string);
      if (open && is('folds when the room changes')) open = false;
      if (!is('does not measure anew when the room changes')) refit();
    } else if (s.do === 'text') {
      textScale = 2;
      cause = 'text';
      if (!is('does not measure anew when the text grows')) refit();
    } else if (s.do === 'typeface') {
      faceScale = 1.3;
      cause = 'typeface';
      if (!is('does not measure anew when the typeface changes')) refit();
    } else if (s.do === 'items') {
      setItems(s.to, s.as);
    } else if (s.do === 'label') {
      const to = s.to as string | null;
      if (label !== null) oldLabels.push(label);
      given = to;
      if (to === null ? !is('keeps the old name when the label is taken away') : !is('does not take up a new label')) label = to;
    } else if (s.do === 'read') {
      const now = observe();
      readings.push(Object.fromEntries(s.of!.map((k) => [k, now[k]()])));
    }
  }

  return { ...Object.fromEntries(Object.entries(observe()).map(([k, f]) => [k, f()])), readings };
}
