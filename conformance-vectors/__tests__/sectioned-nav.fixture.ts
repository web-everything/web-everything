/**
 * A logic model of the sectioned navigation. It draws nothing: it works out, from the steps of a case, what a driver
 * would read from a part that keeps the rules, or from one with a single fault. Every case takes the one path below, and
 * every fault is at work in every case.
 */
import type { ConformanceVector } from '../schema.js';

export const samples = [
  // SN-1: the landmark
  'gives no landmark', 'does not name the landmark', 'names the landmark in its own words',
  'makes a landmark of each section', 'does not warn about a missing label', 'warns about a label that is there',
  // SN-2: content
  'draws the sections in reverse order', 'puts the sections without a head first', 'draws a head for a section without a label',
  'draws no head at all', 'does not tell a head as a button', 'does not tell whether a section is open', 'says nothing about a section being closed',
  'stops telling the state of a head that a key closed',
  'draws a section without links', 'keeps the links of a section that lost them', 'starts a section without open as open',
  'does not take open', 'draws both sections of one id', 'takes the last of two sections with one id',
  'does not warn about one id twice', 'cuts an id at a blank', 'drops the notes', 'does not tell the notes',
  'reads the name as markup', 'reads a section label as markup', 'reads a link label as markup', 'reads a note as markup',
  'shares what is open between two navigations', 'opens in the first navigation whatever is pressed',
  // SN-3: links
  'cancels the click of a link', 'sends an event for a press on a link', 'follows a link that the page cancelled',
  'ignores the held key of a press', 'does not follow a link at Enter', 'links an address of any scheme',
  'links an address with a user name', 'links an address with a password', 'refuses a relative address',
  'drops the words of a refused link', 'does not warn about a refused address', 'writes the refused address into the warning',
  'writes the login of a refused address into the warning', 'makes a link of a link without an address',
  'warns about a link without an address', 'makes a Tab stop of words without a link', 'takes a press on words without a link',
  // SN-4: heads
  'cannot open a section', 'cannot close a section', 'takes only one press of a head', 'ignores Enter on a head',
  'ignores Space on a head', 'turns over twice at Space', 'sends no event', 'sends the event twice',
  'sends the event before it turns over', 'leaves the id out of the event', 'tells the old state in the event',
  'does not let the event bubble', 'lets the event be cancelled', 'closes the others when one opens',
  'keeps the links of a closed section in sight', 'keeps the links of a closed section told',
  'keeps the links of a closed section in the Tab order', 'hides the links of a section without a head that is not open',
  'keeps the links of a section that a key closed',
  'makes one Tab stop of all links', 'skips the heads with Tab', 'closes at Escape in a link', 'closes at Escape on a head',
  'holds Escape back', 'keeps Escape from the page', 'takes the focus away at Escape',
  // SN-5: the present page
  'does not tell the present page', 'tells every marked link as present', 'marks the present page by colour alone',
  'takes the last of two present pages', 'does not warn about two present pages', 'warns about one present page',
  'does not open the section of the present page at the start', 'does not open a section that the present page moves into',
  'does not open a section that the reader closed when the present page moves in',
  'does not open when the present page comes from nowhere', 'opens a closed section at every move within it',
  'opens the section of the present page at every set anew', 'sends an event when it opens a section itself',
  'does not say that the present page is inside', 'says that the present page is inside on an open head',
  'goes on saying that the present page is inside after it has left',
  // SN-6: set anew
  'does not follow sections set anew', 'forgets what the reader opened', 'takes the open of the page again',
  'keeps what is open by the place of the section', 'puts a new section at the end', 'builds everything anew',
  'keeps elements by their place', 'sends events when sections are set anew', 'loses the focus when sections are set anew',
  'keeps the focus by its place', 'takes only a link with the same address', 'takes a link with the same words first',
  'takes the first of two links with one address', 'goes to the first thing when a focused link goes',
  'leaves the focus nowhere when a link or head goes', 'keeps the focus by the address in any section',
  'goes to the first link rather than the first thing', 'moves the focus to the head at every set anew',
  'goes to the head that took the place of a gone head',
  // SN-7: look, and the parts taken over
  'lets a long word push the page sideways', 'lets a long word leave its place', 'cuts a long word off',
  'draws small heads', 'draws small links', 'draws the links in a colour of its own', 'draws the heads in a colour of its own',
  // one branch of a rule
  'links only https addresses', 'fetches an address ahead of a press', 'checks addresses only at the first drawing',
  'reads words without a link as markup', 'holds Escape back in a section without a head',
  'leaves the mark of the present page where it was',
  'leaves a closed section shut when the present page comes from nowhere', 'takes open only at the first drawing',
  'knows a head by its words', 'keeps the first name when the label changes', 'cuts a long note off',
  'holds the focus when Tab is pressed', 'writes the decoded password into the warning',
  'leaves the links hidden when a key opens a section',
] as const;
export type Sample = (typeof samples)[number];

type Link = { label: string; href?: string; current?: boolean; note?: string };
type Section = { id: string; label?: string; open?: boolean; links: Link[] };
type Nav = { attributes: Record<string, string>; sections: Section[] };
type Spec = Nav & {
  second?: Nav; cancels?: boolean; around?: 'cancels' | 'listens'; inside?: 'dialog'; room?: 'narrow'; theme?: boolean;
};
type Step = { do: string; sections?: Section[]; on?: string; nav?: number; held?: string; key?: string; of?: string[] };

type Item = {
  name: string; section: string; place: number; words: string; note?: string; noteKey?: string; marked: boolean;
  address: string | null; element: number; thing: string;
};
type Block = {
  id: string; key: string; headed: boolean; headName: string; headWords: string; items: Item[]; element: number;
};
type Drawn = { landmark: string; blocks: Block[]; present: string | null; presentItem: Item | null; told: Sample | null };
type Part = {
  attributes: Record<string, string>; sections: Section[]; drawn: Drawn; started: boolean; lost: Set<string>;
  firstMark?: string;
};
type Focus = null | 'before' | 'after' | { id: string; item?: Item };

const page = 'https://site.example/app/page';
const unmarked = (text: string) => text.split('<').map((piece, i) => (i ? piece.slice(piece.indexOf('>') + 1) : piece)).join('');

export function runVector(vector: ConformanceVector, fault?: Sample): Record<string, unknown> {
  const is = (sample: Sample) => fault === sample;
  const steps = vector.steps as unknown as Step[];
  const spec = steps[0] as unknown as Spec;
  const open = new Map<string, boolean>();
  const touched = new Set<string>();
  const said = new Set<string>();
  const warnings: string[] = [];
  const addresses: string[] = [];
  const events: { id?: string; open: boolean }[] = [];
  const openAtEvent: boolean[] = [];
  const aroundEvents: { id?: string; open: boolean }[] = [];
  const cancelTook: boolean[] = [];
  const clicks: string[] = [];
  const cancelledBefore: string[] = [];
  const followed: string[] = [];
  const keysLeft: boolean[] = [];
  const pageHeard: string[] = [];
  const readings: Record<string, unknown>[] = [];
  let focused: Focus = 'before';
  let outerOpen = spec.inside === 'dialog';
  let reached: string[] = [];
  let elements = 0;
  let marked = new Map<string, number>();

  let redrawing = false;
  const warn = (words: string) => warnings.push(words);
  const makePart = (nav: Nav): Part => ({
    attributes: { ...nav.attributes }, sections: nav.sections, started: false, lost: new Set(),
    drawn: { landmark: '', blocks: [], present: null, presentItem: null, told: null },
  });
  const parts = [makePart(spec), ...(spec.second ? [makePart(spec.second)] : [])];

  /** The address that a link gets, or none; a refused one warns. */
  const address = (link: Link): string | null => {
    if (link.href === undefined || link.href === '') {
      if (is('warns about a link without an address')) warn('a link has no address');
      return is('makes a link of a link without an address') ? page : null;
    }
    addresses.push(link.href);
    const url = new URL(link.href, page);
    const relative = !link.href.includes(':');
    let refused = false;
    if (redrawing && is('checks addresses only at the first drawing')) return url.href;
    if (url.protocol === 'http:' && is('links only https addresses')) refused = true;
    if (url.protocol !== 'http:' && url.protocol !== 'https:') refused = !is('links an address of any scheme');
    if (url.username && !is('links an address with a user name')) refused = true;
    if (url.password && !is('links an address with a password')) refused = true;
    if (relative && is('refuses a relative address')) refused = true;
    if (!refused) return url.href;
    if (url.password && is('writes the decoded password into the warning')) warn(`refused ${decodeURIComponent(url.password)}`);
    if (!is('does not warn about a refused address')) {
      const login = `${url.username}:${url.password}`;
      if (is('writes the refused address into the warning')) warn(`refused address ${link.href}`);
      else if (is('writes the login of a refused address into the warning') && login !== ':') warn(`refused login ${login}`);
      else warn('a link address is not allowed');
    }
    return null;
  };

  const openKey = (nav: number, section: Section, place: number) => {
    const own = is('shares what is open between two navigations') ? 0 : nav;
    if (is('keeps what is open by the place of the section')) return `${own} #${place}`;
    return `${own} ${is('cuts an id at a blank') ? section.id.split(' ')[0] : section.id}`;
  };
  const initial = (section: Section) => {
    if (is('does not take open')) return false;
    return is('starts a section without open as open') ? section.open !== false : section.open === true;
  };

  const emit = (block: Block, state: boolean, before: boolean) => {
    const cancelable = is('lets the event be cancelled');
    const event = { ...(is('leaves the id out of the event') ? {} : { id: block.id }), open: is('tells the old state in the event') ? before : state };
    const times = is('sends the event twice') ? 2 : 1;
    if (is('sends no event')) return;
    for (let i = 0; i < times; i += 1) {
      events.push(event);
      openAtEvent.push(open.get(block.key) === true);
      if (spec.around && !is('does not let the event bubble')) {
        aroundEvents.push(event);
        cancelTook.push(spec.around === 'cancels' && cancelable);
      }
    }
  };

  /** Draws one navigation from its sections, and keeps what a rule keeps. */
  const draw = (index: number) => {
    const part = parts[index];
    const before = part.drawn;
    const first = !part.started;
    if (!first && is('does not follow sections set anew')) return;
    part.started = true;
    redrawing = !first;

    let list = part.sections.map((section, place) => ({ section, place }));
    if (is('draws the sections in reverse order')) list = list.reverse();
    if (is('puts the sections without a head first')) {
      list = [...list.filter((one) => one.section.label === undefined), ...list.filter((one) => one.section.label !== undefined)];
    }
    if (!first && is('puts a new section at the end')) {
      const old = before.blocks.map((b) => b.id);
      list = [...list.filter((one) => old.includes(one.section.id)), ...list.filter((one) => !old.includes(one.section.id))];
    }
    const idOf = (section: Section) => (is('cuts an id at a blank') ? section.id.split(' ')[0] : section.id);
    const twice = new Set(list.map((one) => idOf(one.section))).size < list.length;
    if (twice) {
      if (!is('does not warn about one id twice')) warn('two sections have one id');
      if (is('takes the last of two sections with one id')) {
        list = list.filter((one, i) => !list.slice(i + 1).some((later) => idOf(later.section) === idOf(one.section)));
      } else if (!is('draws both sections of one id')) {
        list = list.filter((one, i) => !list.slice(0, i).some((earlier) => idOf(earlier.section) === idOf(one.section)));
      }
    }
    list = list.filter(({ section }) => section.links.length > 0 || is('draws a section without links')
      || (is('keeps the links of a section that lost them') && before.blocks.some((b) => b.id === section.id)));

    const oldElements = new Map<string, number>();
    const oldOrder: number[] = [];
    before.blocks.forEach((b) => {
      if (b.headed) { oldElements.set(`head:${b.id}`, b.element); oldOrder.push(b.element); }
      b.items.forEach((item) => { oldElements.set(item.thing, item.element); oldOrder.push(item.element); });
    });
    let position = 0;
    const element = (thing: string) => {
      const old = is('keeps elements by their place') ? oldOrder[position] : oldElements.get(thing);
      position += 1;
      return !first && !is('builds everything anew') && old !== undefined ? old : ++elements;
    };

    const blocks: Block[] = list.map(({ section, place }) => {
      const key = openKey(index, section, place);
      if (!open.has(key)) open.set(key, !first && is('takes open only at the first drawing') ? false : initial(section));
      else if (!first) {
        if (is('forgets what the reader opened')) open.set(key, initial(section));
        else if (is('takes the open of the page again') && section.open !== undefined) open.set(key, section.open);
      }
      const headed = (section.label !== undefined || is('draws a head for a section without a label')) && !is('draws no head at all');
      let headWords = section.label ?? '';
      if (is('reads a section label as markup')) headWords = unmarked(headWords);
      const headName = headWords === (section.label ?? '') ? `head:${section.id}` : 'head:?';
      const headElement = headed ? element(`head:${section.id}`) : 0;
      const lostKept = section.links.length === 0 && is('keeps the links of a section that lost them');
      if (lostKept) {
        const old = before.blocks.find((b) => b.id === section.id);
        if (old) return { ...old, key, element: headElement };
      }
      const items: Item[] = section.links.map((link, at) => {
        let words = link.label;
        if (is('reads a link label as markup')) words = unmarked(words);
        let note = is('drops the notes') ? undefined : link.note;
        if (note !== undefined && is('reads a note as markup')) note = unmarked(note);
        const resolved = address(link);
        if (resolved === null && is('reads words without a link as markup')) words = unmarked(words);
        const thing = `${section.id} ${link.href ?? ''} ${link.label}`;
        return {
          name: `${section.id}/${at + 1}:${words}`, section: section.id, place: at + 1, words, note,
          marked: link.current === true, address: resolved, element: element(thing), thing,
        };
      });
      return { id: section.id, key, headed, headName, headWords, items, element: headElement };
    });

    const markedItems = blocks.flatMap((b) => b.items.filter((i) => i.marked).map((item) => ({ item, block: b })));
    const present = is('takes the last of two present pages') ? markedItems[markedItems.length - 1] : markedItems[0];
    if (markedItems.length > 1 && !is('does not warn about two present pages')) warn('two links are the present page');
    if (markedItems.length === 1 && is('warns about one present page')) warn('a link is the present page');

    let landmark = part.attributes.label ?? '';
    if (is('reads the name as markup')) landmark = unmarked(landmark);
    part.drawn = {
      landmark, blocks, present: present ? present.block.key : null, presentItem: present ? present.item : null, told: null,
    };
    if (first) part.firstMark = present?.item.name;
    if (!present) return;
    const key = present.block.key;
    const changedSection = key !== before.present;
    const emitOwn = (was: boolean) => {
      if (!was && is('sends an event when it opens a section itself')) emit(present.block, true, was);
    };
    const openIt = () => {
      const was = open.get(key) === true;
      open.set(key, true);
      emitOwn(was);
    };
    if (first) {
      if (!is('does not open the section of the present page at the start')) openIt();
    } else if (changedSection) {
      if (before.present === null && is('does not open when the present page comes from nowhere')) return;
      if (before.present === null && touched.has(key) && !open.get(key)
        && is('leaves a closed section shut when the present page comes from nowhere')) return;
      if (touched.has(key) && !open.get(key) && is('does not open a section that the reader closed when the present page moves in')) return;
      if (!is('does not open a section that the present page moves into')) openIt();
    } else {
      if (before.presentItem && before.presentItem.name !== present.item.name && is('opens a closed section at every move within it')) openIt();
      if (is('opens the section of the present page at every set anew')) openIt();
    }
  };

  const isOpen = (block: Block) => open.get(block.key) === true;
  /* The sections that a key closed, for the sample that keeps their links. */
  const keyClosed = new Set<Block['key']>();
  const keptByKey = (block: Block) => keyClosed.has(block.key) && is('keeps the links of a section that a key closed');
  /* The sections that a key opened, for the sample that leaves their links hidden. */
  const hiddenByKey = new Set<Block['key']>();
  const linksSeen = (block: Block) => {
    if (hiddenByKey.has(block.key)) return false;
    if (!block.headed) return !is('hides the links of a section without a head that is not open') || isOpen(block);
    return isOpen(block) || keptByKey(block) || is('keeps the links of a closed section in sight');
  };
  const linksTold = (block: Block) => {
    if (hiddenByKey.has(block.key)) return false;
    if (!block.headed) return !is('hides the links of a section without a head that is not open') || isOpen(block);
    return isOpen(block) || keptByKey(block) || is('keeps the links of a closed section told');
  };
  const linksStop = (block: Block) => {
    if (hiddenByKey.has(block.key)) return false;
    if (!block.headed) return !is('hides the links of a section without a head that is not open') || isOpen(block);
    return isOpen(block) || keptByKey(block) || is('keeps the links of a closed section in the Tab order');
  };
  const kept = (block: Block) => block.items.filter((i) => i.address !== null || !is('drops the words of a refused link'));

  const outline = (part: Part, seen: (block: Block) => boolean) => part.drawn.blocks.flatMap((block) => [
    ...(block.headed ? [block.headName] : []), ...(seen(block) ? kept(block).map((i) => i.name) : []),
  ]);
  const seenItems = (part: Part) => part.drawn.blocks.flatMap((b) => (linksSeen(b) ? kept(b) : []));
  const toldItems = (part: Part) => part.drawn.blocks.flatMap((b) => (linksTold(b) ? kept(b) : []));

  type Stop = { name: string; block: Block; item?: Item };
  const tabStops = (part: Part): Stop[] => {
    let links = 0;
    return part.drawn.blocks.flatMap((block) => {
      const stops: Stop[] = [];
      if (block.headed && !is('skips the heads with Tab')) stops.push({ name: block.headName, block });
      if (!linksStop(block)) return stops;
      kept(block).forEach((item) => {
        if (item.address === null && !is('makes a Tab stop of words without a link')) return;
        links += 1;
        if (links > 1 && is('makes one Tab stop of all links')) return;
        stops.push({ name: item.name, block, item });
      });
      return stops;
    });
  };
  const focusOfStop = (stop: Stop | undefined): Focus => (stop ? { id: stop.block.id, item: stop.item } : null);
  const headFocus = (block: Block): Focus => ({ id: block.id });

  /** Where the focus goes once the first navigation has been set anew. */
  const refocus = (old: Drawn, was: Focus) => {
    const part = parts[0];
    if (was === null || typeof was !== 'object') return;
    if (is('loses the focus when sections are set anew')) { focused = null; return; }
    const block = part.drawn.blocks.find((b) => b.id === was.id);
    const firstThing = () => {
      const stops = tabStops(part);
      focused = focusOfStop(is('goes to the first link rather than the first thing') ? stops.find((s) => s.item) : stops[0]);
    };
    if (!was.item) {
      const reworded = old.blocks.find((b) => b.id === was.id)?.headWords !== block?.headWords;
      if (block?.headed && !(reworded && is('knows a head by its words'))) { focused = headFocus(block); return; }
      if (is('leaves the focus nowhere when a link or head goes')) { focused = null; return; }
      const oldPlace = old.blocks.filter((b) => b.headed).findIndex((b) => b.id === was.id);
      const taker = part.drawn.blocks.filter((b) => b.headed)[oldPlace];
      if (is('goes to the head that took the place of a gone head') && taker) { focused = headFocus(taker); return; }
      firstThing();
      return;
    }
    const link = was.item;
    if (is('moves the focus to the head at every set anew') && block?.headed) { focused = headFocus(block); return; }
    const oldBlock = old.blocks.find((b) => b.id === was.id)!;
    const scope = is('keeps the focus by the address in any section') ? part.drawn.blocks : block ? [block] : [];
    const linked = scope.flatMap((b) => b.items.filter((i) => i.address !== null).map((item) => ({ block: b, item })));
    const nth = oldBlock.items.filter((i) => i.address === link.address).findIndex((i) => i.element === link.element);
    const sameAddress = linked.filter((one) => one.item.address === link.address);
    const byAddress = sameAddress[is('takes the first of two links with one address') ? 0 : nth] ?? sameAddress[0];
    const byWords = linked.find((one) => one.item.words === link.words);
    let found: typeof byWords = byAddress ?? byWords;
    if (is('takes only a link with the same address')) found = byAddress;
    if (is('takes a link with the same words first')) found = byWords ?? byAddress;
    if (is('keeps the focus by its place')) {
      const item = block?.items[link.place - 1];
      found = item && item.address !== null ? { block: block!, item } : undefined;
    }
    if (found) { focused = { id: found.block.id, item: found.item }; return; }
    if (is('leaves the focus nowhere when a link or head goes')) { focused = null; return; }
    if (block?.headed && !is('goes to the first thing when a focused link goes')) { focused = headFocus(block); return; }
    firstThing();
  };

  /* The heads that a key closed, for the sample that stops telling their state. */
  const closedByKey = new Set<Block['key']>();

  const toggle = (part: Part, block: Block) => {
    const before = isOpen(block);
    const next = !before;
    if (next && is('cannot open a section')) return;
    if (!next && is('cannot close a section')) return;
    if (is('takes only one press of a head') && touched.has(block.key)) return;
    touched.add(block.key);
    if (is('sends the event before it turns over')) { emit(block, next, before); open.set(block.key, next); }
    else { open.set(block.key, next); emit(block, next, before); }
    if (next && is('closes the others when one opens')) {
      part.drawn.blocks.filter((b) => b !== block && b.headed).forEach((b) => open.set(b.key, false));
    }
  };

  const follow = (item: Item, held?: string) => {
    const cancelled = is('cancels the click of a link');
    clicks.push(item.name);
    if (cancelled) cancelledBefore.push(item.name);
    if (cancelled) return;
    if (spec.cancels && !is('follows a link that the page cancelled')) return;
    followed.push(held && !is('ignores the held key of a press') ? `${item.name} in a new tab` : item.name);
  };

  const press = (on: string, nav: number, held?: string) => {
    const part = parts[is('opens in the first navigation whatever is pressed') ? 0 : nav];
    for (const block of part.drawn.blocks) {
      if (block.headed && `head:${block.id}` === on) { toggle(part, block); return; }
      const item = linksSeen(block) ? kept(block).find((i) => i.name === on) : undefined;
      if (!item) continue;
      if (item.address === null) {
        if (is('takes a press on words without a link')) follow(item, held);
        return;
      }
      if (is('sends an event for a press on a link')) emit(block, isOpen(block), isOpen(block));
      follow(item, held);
      return;
    }
  };

  const pressKey = (name: string) => {
    const part = parts[0];
    const was = focused;
    const at = was !== null && typeof was === 'object' ? was : undefined;
    const block = at ? part.drawn.blocks.find((b) => b.id === at.id) : undefined;
    if (name === 'Escape') {
      const inOpen = block && block.headed && isOpen(block);
      const closes = inOpen && (at!.item ? is('closes at Escape in a link') : is('closes at Escape on a head'));
      if (closes) { toggle(part, block); focused = headFocus(block); }
      const held = is('holds Escape back') || closes
        || (!!block && !block.headed && is('holds Escape back in a section without a head'));
      keysLeft.push(!held);
      const stopped = is('keeps Escape from the page');
      if (!stopped) pageHeard.push('Escape');
      if (!held && !stopped) outerOpen = false;
      if (is('takes the focus away at Escape')) focused = null;
      return;
    }
    if (!at || !block) return;
    if (at.item) {
      if (name === 'Enter' && !is('does not follow a link at Enter')) follow(at.item);
      return;
    }
    if (name === 'Enter' && is('ignores Enter on a head')) return;
    if (name === 'Space' && is('ignores Space on a head')) return;
    toggle(part, block);
    if (name === 'Space' && is('turns over twice at Space')) toggle(part, block);
    if (!isOpen(block) && is('stops telling the state of a head that a key closed')) closedByKey.add(block.key);
    if (!isOpen(block)) keyClosed.add(block.key);
    if (isOpen(block) && is('leaves the links hidden when a key opens a section')) hiddenByKey.add(block.key);
  };

  const names = (items: Item[]) => items.map((i) => i.name);
  const notes = (items: Item[]) => Object.fromEntries(items.filter((i) => i.note !== undefined).map((i) => [i.name, i.note]));
  const headedBlocks = (part: Part) => part.drawn.blocks.filter((b) => b.headed);
  const stateOfPart = (part: Part) => ({
    expanded: is('does not tell whether a section is open') ? [] : headedBlocks(part).filter(isOpen).map((b) => b.id),
    shown: outline(part, linksSeen),
  });
  const longWords = () => {
    if (spec.room !== 'narrow') return [] as string[];
    const part = parts[0];
    return [...headedBlocks(part).map((b) => b.headWords), ...seenItems(part).flatMap((i) => [i.words, i.note ?? ''])]
      .filter((words) => words.split(' ').some((word) => word.length > 40));
  };

  const observe = (key: string): unknown => {
    const part = parts[0];
    const { drawn } = part;
    const presentName = drawn.presentItem?.name;
    const current = (items: Item[]) => names(items.filter(
      (i) => (is('tells every marked link as present') ? i.marked : i.name === presentName),
    ));
    switch (key) {
      case 'landmark':
        if (is('gives no landmark')) return null;
        if (is('does not name the landmark')) return '';
        return is('names the landmark in its own words') ? 'Navigation' : drawn.landmark;
      case 'landmarkCount':
        if (is('gives no landmark')) return 0;
        return is('makes a landmark of each section') ? drawn.blocks.length : 1;
      case 'warned': return warnings.length > 0;
      case 'inWarnings': {
        const secrets = addresses.flatMap((href) => {
          const url = new URL(href, page);
          const login = [url.username, url.password];
          return [...new Set([href, ...login, ...login.map((part_) => decodeURIComponent(part_))])].filter(Boolean);
        });
        return secrets.filter((secret) => warnings.some((words) => words.includes(secret)));
      }
      case 'shown': return outline(part, linksSeen);
      case 'told': return outline(part, linksTold);
      case 'linked': return Object.fromEntries(seenItems(part).filter((i) => i.address !== null).map((i) => [i.name, i.address]));
      case 'buttonsTold': return is('does not tell a head as a button') ? [] : headedBlocks(part).map((b) => b.id);
      case 'expanded': return stateOfPart(part).expanded;
      case 'toldClosed':
        if (is('does not tell whether a section is open') || is('says nothing about a section being closed')) return [];
        return headedBlocks(part).filter((b) => !isOpen(b) && !closedByKey.has(b.key)).map((b) => b.id);
      case 'headWords': return headedBlocks(part).map((b) => b.headWords);
      case 'headSays': {
        const present = drawn.blocks.find((b) => b.key === drawn.present);
        if (is('does not say that the present page is inside')) return [];
        const says = headedBlocks(part).filter((b) => b === present && (!isOpen(b) || is('says that the present page is inside on an open head')));
        says.forEach((b) => said.add(b.key));
        if (is('goes on saying that the present page is inside after it has left')) {
          return headedBlocks(part).filter((b) => said.has(b.key)).map((b) => b.id);
        }
        return says.map((b) => b.id);
      }
      case 'notesSeen': return notes(seenItems(part));
      case 'notesTold': return is('does not tell the notes') ? {} : notes(toldItems(part));
      case 'currentTold': return is('does not tell the present page') ? [] : current(toldItems(part));
      case 'currentMarked':
        if (is('leaves the mark of the present page where it was')) return names(seenItems(part).filter((i) => i.name === part.firstMark));
        return is('marks the present page by colour alone') ? [] : current(seenItems(part));
      case 'fetched': return is('fetches an address ahead of a press') ? [...addresses] : [];
      case 'events': return [...events];
      case 'openAtEvent': return [...openAtEvent];
      case 'aroundEvents': return [...aroundEvents];
      case 'cancelTook': return [...cancelTook];
      case 'clicks': return [...clicks];
      case 'cancelledBefore': return [...cancelledBefore];
      case 'followed': return [...followed];
      case 'focused':
        if (focused === null || typeof focused !== 'object') return focused;
        return focused.item ? focused.item.name : `head:${focused.id}`;
      case 'reached': return [...reached];
      case 'keysLeft': return [...keysLeft];
      case 'pageHeard': return [...pageHeard];
      case 'outerOpen': return outerOpen;
      case 'stillThere': return drawn.blocks.flatMap((block) => [
        ...(block.headed && marked.get(`head:${block.id}`) === block.element ? [block.headName] : []),
        ...(linksSeen(block) ? kept(block).filter((i) => marked.get(i.thing) === i.element).map((i) => i.name) : []),
      ]);
      case 'second': return stateOfPart(parts[1]);
      case 'sideways': return longWords().length > 0 && is('lets a long word push the page sideways');
      case 'inPlace': return !(longWords().length > 0 && is('lets a long word leave its place'));
      case 'cutOff':
        if (is('cuts a long note off')) return seenItems(part).map((i) => i.note ?? '').filter((note) => longWords().includes(note));
        return is('cuts a long word off') ? longWords() : [];
      case 'smallTargets':
        if (is('draws small heads')) return headedBlocks(part).map((b) => b.headName);
        return is('draws small links') ? names(seenItems(part)) : [];
      case 'ownColours':
        if (is('draws the heads in a colour of its own')) return headedBlocks(part).map((b) => b.headName);
        return is('draws the links in a colour of its own') ? names(seenItems(part)) : [];
      case 'readings': return [...readings];
      default: throw new Error(`the model does not know the key ${key}`);
    }
  };

  const perform = (step: Step) => {
    const part = parts[0];
    switch (step.do) {
      case 'render':
        parts.forEach((one, i) => {
          if (!('label' in one.attributes) && !is('does not warn about a missing label')) warn('a navigation has no label');
          if ('label' in one.attributes && is('warns about a label that is there')) warn('a label');
          draw(i);
        });
        break;
      case 'set': {
        const old = part.drawn;
        const was = focused;
        part.sections = step.sections!;
        draw(0);
        if (is('sends events when sections are set anew')) part.drawn.blocks.filter((b) => b.headed).forEach((b) => emit(b, isOpen(b), isOpen(b)));
        refocus(old, was);
        break;
      }
      case 'setLabel':
        part.attributes.label = (step as unknown as { to: string }).to;
        if (!is('keeps the first name when the label changes')) part.drawn.landmark = part.attributes.label;
        break;
      case 'press': press(step.on!, step.nav ?? 0, step.held); break;
      case 'focusOn': {
        const stop = tabStops(part).find((s) => s.name === step.on);
        const block = part.drawn.blocks.find((b) => b.headed && `head:${b.id}` === step.on);
        if (stop) focused = focusOfStop(stop);
        else if (block) focused = headFocus(block);
        break;
      }
      case 'key': pressKey(step.key!); break;
      case 'tabThrough': {
        const stops = tabStops(part);
        reached = stops.map((s) => s.name);
        if (is('holds the focus when Tab is pressed') && stops.length) {
          reached = [...reached, 'stuck'];
          focused = focusOfStop(stops[0]);
        } else focused = 'after';
        break;
      }
      case 'mark': {
        marked = new Map();
        part.drawn.blocks.forEach((b) => {
          if (b.headed) marked.set(`head:${b.id}`, b.element);
          b.items.forEach((i) => marked.set(i.thing, i.element));
        });
        break;
      }
      case 'read': readings.push(Object.fromEntries(step.of!.map((name) => [name, observe(name)]))); break;
      default: throw new Error(`the model does not know the step ${step.do}`);
    }
  };

  steps.forEach(perform);
  return Object.fromEntries(vector.observeVia.map((key) => [key, observe(key)]));
}
