/**
 * A logic model of the page frame. It draws nothing: it works out, from the steps of a case, what a driver would read
 * from a part that keeps the rules, or from one with a single fault. Every case takes the one path below, and every
 * fault is at work in every case.
 */
import type { ConformanceVector } from '../schema.js';

export const samples = [
  // AS-1: regions
  'tells the header as no region', 'draws a footer although the page gave none', 'keeps a footer that was taken away',
  'keeps the column without a navigation', 'keeps the button without a navigation',
  'keeps the drawn navigation when it is taken away', 'draws no header without a brand', 'draws no controls without a brand',
  'puts a second navigation round the navigation', 'ignores the config', 'lets the config win over the slots',
  'does not warn about config beside slots', 'takes the content of the page for slots', 'warns about every config',
  'drops the slotted footer beside config', 'reads config words as markup', 'follows any config address', 'follows a config address with a login',
  'focuses a thing scrolled out of sight', 'scrolls the navigation back for the focus', 'links an empty config address', 'warns about an empty config address', 'refuses relative config addresses', 'looks only for a user name in a config address',
  'links no config brand',
  // AS-2: skip
  'makes no skip link', 'shows the skip link always', 'keeps the skip link in sight after the focus left',
  'puts the skip link last', 'leaves the focus on the skip link', 'adds the skip to the address',
  'adds a history entry at the skip', 'lets a router see the skip', 'makes the content region a stop for Tab',
  'does not go on into the content after the skip', 'says its words in English everywhere',
  'gives the button and the skip link no words',
  // AS-3: two forms
  'is narrow at the width itself', 'is narrow just above the default', 'ignores narrow-below', 'takes a width with a unit',
  'does not warn about a width that is no number', 'does not follow a changed narrow-below',
  'keeps a navigation in sight when narrow', 'does not tell the button', 'lets the navigation scroll with the page',
  'does not scroll the navigation by itself', 'ignores nav-place', 'keeps a column beside a navigation in the header',
  'takes the word side for header', 'takes an unknown nav-place for header', 'does not warn about an unknown nav-place', 'does not follow a changed nav-place',
  'keeps the button when the navigation is in the header', 'ignores nav-label', 'names the landmark by nav-label',
  'hides the controls when narrow', 'always tells the button as closed', 'says nothing about the drawer being closed', 'does not put the focus back on the button',
  'leaves the page behind in reach', 'lets the page behind scroll', 'opens the drawer at the end',
  'keeps the drawer open at a link', 'focuses nothing before the page hears a link',
  // AS-4: changing form
  'makes the navigation anew', 'moves the navigation into the drawer', 'forgets what was opened',
  'forgets the typed words', 'forgets the scroll place', 'keeps the drawer open when it becomes wide',
  'frees the page behind a turn later', 'asks before the drawer closes for width', 'loses the focus when it becomes wide',
  'keeps the drawer told as open after wide', 'leaves the focus in the hidden navigation',
  'moves every focus to the button when narrow', 'moves the focus to the start when wide',
  'leaves the focus nowhere when what had it is gone', 'sends the focus of what is gone to the skip link',
  'sends the focus of what is gone to the content region', 'thinks of the button only when it becomes wide',
  'thinks of the column only when it becomes wide',
  // AS-5: header
  'does not keep the header', 'ignores scroll-header', 'does not follow scroll-header when added',
  'does not follow scroll-header when taken away', 'lets the header cover the focus', 'lets the header cover a link target',
  'keeps its scroll padding when it goes', 'takes away the scroll padding of the page',
  'sets scroll padding although the header scrolls',
  // AS-6 and AS-7
  'hides the navigation until the script runs', 'draws the navigation after the content without script',
  'breaks no long word', 'hides a long word', 'keeps a tall header', 'scrolls a low header away',
  'does not measure when the header changes', 'does not measure when the header shrinks', 'flickers between the two',
  'draws a small button', 'draws the button in its own colour', 'gives no part names',
  // what comes later or is set again, each slot beside config, other ways to close, and given text
  'does not draw a footer that comes later', 'gives a navigation that comes later no button',
  'lets the config win over a brand slot', 'lets the config win over a controls slot',
  'lets the config win over a navigation slot', 'does not redraw when config is set again',
  'refuses only script addresses', 'links only https addresses', 'reads nav-label as markup', 'keeps the first nav-label',
  'does not warn about an unknown nav-place set later', 'keeps a width that was taken away',
  'tells the button as open after Escape', 'tells the button as open after a link',
  'leaves the focus out of sight when nothing else is in sight', 'leaves the focus nowhere when nothing is in sight',
  'keeps its scroll padding when the header starts to scroll',
  'lets the header cover the focus when it stays again', 'lets the header cover the focus once a link was followed',
  'lets the header cover a link target when it stays again', 'lets the header cover a link target when it comes later',
  'lets the header cover a link target where the page has a padding',
  'lets the header cover a link target when it stays again beside a padding of the page',
  'lets the header cover a link target when it comes later beside a padding of the page',
  'lets the header cover the focus when it stays again beside a padding of the page',
  'lets the header cover the focus when it comes later beside a padding of the page',
  'lets the header cover the focus when it comes later', 'lets the header cover the focus where the page has a padding',
  'takes the last thing in sight for the focus',
  'does not measure when the window grows',
  'keeps its scroll padding when the window shrinks',
] as const;
export type Sample = (typeof samples)[number];

type Attributes = Record<string, string | boolean | null>;
type Config = { title: string; href: string; slotMain?: boolean };
type Spec = {
  attributes: Attributes; slots: string[]; config?: Config; lang?: string; width?: number; height?: number;
  controls?: 'many'; words?: 'long'; theme?: true; scrollPadding?: string; partLater?: true; script?: 'not run';
};
type Step = {
  do: string; attributes?: Attributes; on?: string; held?: string; words?: string; key?: string; width?: number;
  height?: number; item?: string; of?: string[]; config?: Config;
};

const unmarked = (text: string) => text.split('<').map((piece, i) => (i ? piece.slice(piece.indexOf('>') + 1) : piece)).join('');
const navItems = ['nav-head', 'nav-link', 'nav-field'];
const contentItems = ['content', 'to-part', 'upper'];

export function runVector(vector: ConformanceVector, fault?: Sample): Record<string, unknown> {
  const is = (sample: Sample) => fault === sample;
  const steps = vector.steps as unknown as Step[];
  const spec = steps[0] as unknown as Spec;
  const attributes: Attributes = { ...spec.attributes };
  const slots = new Set<string>(spec.slots);
  const lang = spec.lang ?? 'en';
  const scripted = spec.script !== 'not run';
  let width = spec.width ?? 1200;
  let height = spec.height ?? 900;
  let manyControls = spec.controls === 'many';
  let attached = !spec.partLater;
  let focused: string | null = 'start';
  let open = false;
  let expandedKept = false;
  let opened = false;
  let typed = '';
  let scrolled = false;
  let targetUnder = false;
  let focusUnder = false;
  let followed = false;
  let skipWasSeen = false;
  let historyAdded = 0;
  let visits = 0;
  let address = 'https://site.example/app/page';
  let cancels = 0;
  let footerKept = false;
  let navKept = false;
  let madeAnew = false;
  let taken: string[] = [];
  let marked = false;
  let switches = 0;
  let focusedAtClick: string | null = null;
  let atFirstFrame: Record<string, unknown> | null = null;
  const readings: Record<string, unknown>[] = [];

  const attr = (name: string) => {
    const got = attributes[name];
    return typeof got === 'string' ? got : undefined;
  };
  const has = (name: string) => attributes[name] !== undefined && attributes[name] !== null && attributes[name] !== false;
  /* What the part took at the start, for the faults that do not follow a change. */
  const first = {
    narrow: attr('narrow-below'), place: attr('nav-place'), scroll: has('scroll-header'), label: attr('nav-label'),
  };
  let config = spec.config;
  let pastEnd = false;
  let scrolledAway = false;
  let everStayed = false;
  let lateFooter = false;
  let lateNav = false;

  const given = () => (is('does not follow a changed narrow-below') ? first.narrow
    : is('keeps a width that was taken away') ? attr('narrow-below') ?? first.narrow : attr('narrow-below'));
  const narrowBelow = () => {
    const text = given();
    if (text === undefined || is('ignores narrow-below')) return 800;
    const number = is('takes a width with a unit') ? parseFloat(text) : Number(text);
    return Number.isFinite(number) ? number : 800;
  };
  const narrow = () => {
    const below = narrowBelow();
    if (is('is narrow at the width itself')) return width <= below;
    if (is('is narrow just above the default') && given() === undefined) return width < below + 2;
    return width < below;
  };
  const placeText = () => (is('does not follow a changed nav-place') ? first.place : attr('nav-place'));
  const place = (): 'side' | 'header' => {
    const text = placeText();
    if (is('ignores nav-place')) return 'side';
    if (text === 'side' && is('takes the word side for header')) return 'header';
    if (text === 'header') return 'header';
    return text !== undefined && text !== 'side' && is('takes an unknown nav-place for header') ? 'header' : 'side';
  };

  const unseenSlot = is('lets the config win over a brand slot') ? 'brand'
    : is('lets the config win over a controls slot') ? 'controls'
      : is('lets the config win over a navigation slot') ? 'nav' : '';
  const slotted = () => ['brand', 'controls', 'nav', 'footer'].some((name) => slots.has(name) && name !== unseenSlot)
    || (is('takes the content of the page for slots') && slots.has('content'));
  const usesConfig = () => {
    if (!config || is('ignores the config')) return false;
    return is('lets the config win over the slots') || !slotted();
  };
  const hasNav = () => (usesConfig() ? true : slots.has('nav') || navKept);
  const narrowNow = () => attached && scripted && narrow();
  const menuThere = () => scripted && attached && narrow()
    && !(lateNav && is('gives a navigation that comes later no button'))
    && (hasNav() || is('keeps the button without a navigation'));
  const word = (english: string) => {
    if (is('gives the button and the skip link no words')) return '';
    return lang === 'en' || is('says its words in English everywhere') ? english : lang === 'de'
      ? (english === 'Menu' ? 'Menü' : 'Zum Inhalt springen') : english;
  };
  const label = () => (is('ignores nav-label') ? undefined
    : is('keeps the first nav-label') && first.label === undefined && attr('nav-label') !== undefined ? undefined
      : attr('nav-label'));
  const name = () => {
    const own = label();
    return own !== undefined && is('reads nav-label as markup') ? unmarked(own) : own ?? word('Menu');
  };

  const skipThere = () => attached && scripted && !is('makes no skip link');
  const scrollHeader = () => {
    if (is('ignores scroll-header')) return false;
    if (is('does not follow scroll-header when added') && !first.scroll) return false;
    if (is('does not follow scroll-header when taken away') && first.scroll) return true;
    return has('scroll-header');
  };
  const tall = () => width <= 320 && height <= 256 && manyControls;
  const measure = () => {
    let isTall = tall();
    if (is('keeps a tall header')) isTall = false;
    if (is('scrolls a low header away') && width <= 320) isTall = true;
    return !scrollHeader() && !isTall && !is('does not keep the header');
  };
  let lastMeasure = measure();
  if (!lastMeasure) scrolledAway = true;
  const stays = () => attached && scripted && lastMeasure;
  const remeasure = (why: 'window' | 'header' | 'setting', shrunk = false) => {
    if (why === 'header' && is('does not measure when the header changes')) return;
    if (why === 'header' && shrunk && is('does not measure when the header shrinks')) return;
    const before = lastMeasure;
    if (before) everStayed = true;
    lastMeasure = measure();
    if (!lastMeasure) scrolledAway = true;
    if (before !== lastMeasure) switches += is('flickers between the two') && why === 'window' ? 5 : 1;
  };

  const padding = () => {
    const page = spec.scrollPadding;
    if (is('keeps its scroll padding when the header starts to scroll') && everStayed && tall()) return 'header';
    if (stays() || (is('sets scroll padding although the header scrolls') && attached && scripted)) return 'header';
    if (removed && is('keeps its scroll padding when it goes')) return 'header';
    if (shrunkWhileStaying && is('keeps its scroll padding when the window shrinks')) return 'header';
    if (!page) return 'none';
    return removed && is('takes away the scroll padding of the page') ? 'none' : 'page';
  };
  let removed = false;
  /** Whether the window has been made smaller while the header stayed, for the part that leaves its padding then. */
  let shrunkWhileStaying = false;

  const navAt = (): 'side' | 'header' | null => {
    if (!hasNav() && !navKept) return null;
    if (open) return null;
    if (!scripted) return is('hides the navigation until the script runs') ? null : 'side';
    if (narrow()) return is('keeps a navigation in sight when narrow') ? 'side' : null;
    return place();
  };
  const menuShown = () => {
    if (!menuThere()) return null;
    if (place() === 'header' && is('keeps a navigation in sight when narrow')) return null;
    const told = is('always tells the button as closed') ? false : open || expandedKept;
    const expanded = !told && is('says nothing about the drawer being closed') ? 'not told' : told;
    return { name: is('does not tell the button') ? '' : name(), expanded };
  };
  const menuValue = () => {
    const shown = menuShown();
    if (shown) return shown;
    if (scripted && attached && hasNav() && !narrow() && place() === 'header'
      && is('keeps the button when the navigation is in the header')) return { name: name(), expanded: false };
    return null;
  };
  const drawerValue = () => (open ? {
    title: name(), edge: is('opens the drawer at the end') ? 'end' : 'start',
  } : null);
  const reach = () => (open && !is('leaves the page behind in reach') ? [] : ['brand', 'content']);
  const scrolls = () => !open || is('lets the page behind scroll');
  const landmarks = () => {
    const there = (navAt() !== null || open) && (hasNav() || navKept);
    if (!there) return [];
    const own = is('names the landmark by nav-label') && label() ? label() as string : 'Main';
    return is('puts a second navigation round the navigation') ? [name(), own] : [own];
  };
  const columnBeside = () => {
    if (!attached) return false;
    if (!hasNav() && !is('keeps the column without a navigation')) return false;
    if (!hasNav()) return !narrow();
    if (narrow()) return false;
    return place() === 'side' || is('keeps a column beside a navigation in the header');
  };

  /** The elements of the page that are drawn in a region and seen. */
  const holds = () => {
    const c = usesConfig();
    const beside = !c && config !== undefined && is('drops the slotted footer beside config');
    const brandless = !slots.has('brand');
    const header = c ? ['c-brand', 'c-control'] : ['brand', 'controls'].filter((n) => slots.has(n))
      .filter((n) => !(n === 'controls' && brandless && is('draws no controls without a brand')))
      .filter((n) => !(n === 'controls' && narrowNow() && is('hides the controls when narrow')));
    const main = c ? (config?.slotMain && slots.has('content') ? ['content'] : ['c-main'])
      : slots.has('content') ? ['content'] : [];
    const footer = c ? ['c-footer'] : (slots.has('footer') || footerKept) && !beside
      && !(lateFooter && is('does not draw a footer that comes later')) ? ['footer'] : [];
    return { header, main, footer };
  };
  const regions = () => {
    const list: string[] = [];
    const headerThere = usesConfig() || slots.has('brand') || !is('draws no header without a brand');
    if (headerThere && !is('tells the header as no region')) list.push('banner');
    list.push('main');
    if (holds().footer.length || usesConfig() || is('draws a footer although the page gave none')) list.push('contentinfo');
    return list;
  };

  const tabOrder = () => {
    const h = holds();
    const nav = hasNav() && (navAt() !== null || open) ? navItems : [];
    const main = h.main.includes('content') ? contentItems : h.main;
    const region = is('makes the content region a stop for Tab') ? ['main'] : [];
    const list = [...h.header, ...nav, ...region, ...main, ...h.footer];
    if (!skipThere()) return list;
    return is('puts the skip link last') ? [...list, 'skip'] : ['skip', ...list];
  };
  const order = () => {
    const list = ['brand', 'controls'].filter((n) => slots.has(n));
    const nav = hasNav() && !(is('hides the navigation until the script runs') && !scripted) ? ['nav'] : [];
    const after = is('draws the navigation after the content without script') && !scripted;
    const content = slots.has('content') ? ['content'] : [];
    const footer = slots.has('footer') ? ['footer'] : [];
    return after ? [...list, ...content, ...nav, ...footer] : [...list, ...nav, ...content, ...footer];
  };

  /** Whether RV-6 lets the brand link the address: a web address without a user name or a password. */
  const mayLink = (href: string) => {
    if (is('follows any config address')) return true;
    if (!href.trim()) return is('links an empty config address');
    let url: URL;
    try { url = new URL(href, address); } catch { return false; }
    if (is('refuses only script addresses')) { if (['javascript:', 'data:', 'vbscript:'].includes(url.protocol)) return false; }
    else if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
    if (url.protocol === 'http:' && is('links only https addresses')) return false;
    if (is('refuses relative config addresses') && !/^(\/|https?:)/.test(href)) return false;
    if (is('looks only for a user name in a config address')) return !url.username;
    return (!url.username && !url.password) || is('follows a config address with a login');
  };
  const warned = () => {
    let out = false;
    const text = attr('narrow-below');
    if (text !== undefined && !Number.isFinite(Number(text)) && !is('does not warn about a width that is no number')) out = true;
    const at = attr('nav-place');
    if (at !== undefined && at !== 'side' && at !== 'header' && !is('does not warn about an unknown nav-place')
      && !(at !== first.place && is('does not warn about an unknown nav-place set later'))) out = true;
    if (config && slotted() && !is('does not warn about config beside slots')) out = true;
    if (config && is('warns about every config')) out = true;
    if (usesConfig() && !mayLink(config!.href) && (config!.href.trim() || is('warns about an empty config address'))) out = true;
    return out;
  };
  const brandWords = () => (usesConfig() ? (is('reads config words as markup') ? unmarked(config!.title) : config!.title) : null);
  const brandLink = () => {
    if (!usesConfig() || is('links no config brand')) return null;
    const href = config!.href;
    return mayLink(href) ? new URL(href, address).href : null;
  };
  const navState = () => ({
    opened: opened && !is('forgets what was opened'), typed: is('forgets the typed words') ? '' : typed,
    scrolled: scrolled && !is('forgets the scroll place'),
  });
  const everything = () => {
    const h = holds();
    return [...['brand', 'controls'].filter((n) => h.header.includes(n)), ...(hasNav() ? ['nav'] : []),
      ...h.main.filter((n) => n === 'content'), ...h.footer.filter((n) => n === 'footer')];
  };

  const skipSeen = () => skipThere() && (focused === 'skip' || is('shows the skip link always')
    || (skipWasSeen && is('keeps the skip link in sight after the focus left')));
  const value = (key: string): unknown => {
    switch (key) {
      case 'regions': return regions();
      case 'holds': return holds();
      case 'navAt': return navAt();
      case 'navLandmarks': return landmarks();
      case 'menu': return menuValue();
      case 'drawer': return drawerValue();
      case 'columnBeside': return columnBeside();
      case 'warned': return warned();
      case 'brandWords': return brandWords();
      case 'brandLink': return brandLink();
      case 'focused': return focused;
      case 'navFocusSeen': return focused !== null && navItems.includes(focused) && navAt() !== null && !(focused === 'nav-head' && scrolled);
      case 'skipSeen': return skipSeen();
      case 'address': return address;
      case 'historyAdded': return historyAdded;
      case 'visits': return visits;
      case 'cancels': return cancels;
      case 'englishWords': {
        const words = [skipThere() ? word('Skip to content') : '', menuValue() ? name() : ''];
        return words.filter((w) => w === 'Skip to content' || w === 'Menu');
      }
      case 'unnamed': return [
        ...(skipThere() && !word('Skip to content') ? ['skip'] : []),
        ...(menuValue() && !menuValue()!.name ? ['menu'] : []),
      ];
      case 'pointerReaches': case 'readerReaches': return reach();
      case 'pageScrolls': return scrolls();
      case 'focusedAtClick': return focusedAtClick;
      case 'navStays': return navAt() === 'side' && !is('lets the navigation scroll with the page');
      case 'navScrolls': return navAt() === 'side' && !is('does not scroll the navigation by itself');
      case 'navState': return navState();
      case 'stillThere': return marked && madeAnew ? everything().filter((n) => n !== 'nav') : everything();
      case 'taken': return taken;
      case 'atFirstFrame': return atFirstFrame;
      case 'headerStays': return stays();
      case 'underHeader': return stays() && ((focusUnder && is('lets the header cover the focus'))
        || (targetUnder && is('lets the header cover a link target'))
        || (targetUnder && scrolledAway && is('lets the header cover a link target when it stays again'))
        || (targetUnder && spec.partLater && is('lets the header cover a link target when it comes later'))
        || (targetUnder && spec.scrollPadding && is('lets the header cover a link target where the page has a padding'))
        || (targetUnder && spec.scrollPadding && scrolledAway
          && is('lets the header cover a link target when it stays again beside a padding of the page'))
        || (targetUnder && spec.scrollPadding && spec.partLater
          && is('lets the header cover a link target when it comes later beside a padding of the page'))
        || (focusUnder && spec.scrollPadding && scrolledAway
          && is('lets the header cover the focus when it stays again beside a padding of the page'))
        || (focusUnder && spec.scrollPadding && spec.partLater
          && is('lets the header cover the focus when it comes later beside a padding of the page'))
        || (followed && is('lets the header cover the focus once a link was followed'))
        || (focusUnder && spec.partLater && is('lets the header cover the focus when it comes later'))
        || (focusUnder && spec.scrollPadding && is('lets the header cover the focus where the page has a padding'))
        || (focusUnder && scrolledAway && is('lets the header cover the focus when it stays again')));
      case 'rootPadding': return padding();
      case 'switches': return switches;
      case 'reached': return tabOrder().filter((n) => !(n === 'skip' && !scripted));
      case 'order': return order();
      case 'sideways': return spec.words === 'long' && is('breaks no long word');
      case 'cutOff': return spec.words === 'long' && is('hides a long word') ? ['brand'] : [];
      case 'smallTargets': return menuValue() && is('draws a small button') ? ['menu'] : [];
      case 'ownColours': return spec.theme && menuValue() && is('draws the button in its own colour') ? ['menu'] : [];
      case 'partNames': return is('gives no part names')
        ? [] : ['skip', 'header', 'brand', 'controls', 'menu', 'nav', 'main', 'footer'];
      case 'readings': return readings;
      default: return `no such key: ${key}`;
    }
  };

  const closeDrawer = (to: string | null) => {
    open = false;
    focused = to;
  };
  const move = (next: string) => {
    if (focused === 'skip' && next !== 'skip') skipWasSeen = true;
    focused = next;
  };

  const resize = (step: Step) => {
    const wasNarrow = narrowNow();
    const grows = (step.width ?? width) > width && (step.height ?? height) > height;
    if (!grows && lastMeasure) shrunkWhileStaying = true;
    width = step.width ?? width;
    height = step.height ?? height;
    if (!(grows && is('does not measure when the window grows'))) remeasure('window');
    const isNarrow = narrowNow();
    if (wasNarrow === isNarrow) return;
    if (is('makes the navigation anew')) madeAnew = true;
    if (is('moves the navigation into the drawer') && isNarrow !== wasNarrow) taken = ['nav'];
    if (wasNarrow && !isNarrow) {
      const was = open;
      if (was && is('asks before the drawer closes for width')) cancels += 1;
      if (!(was && is('keeps the drawer open when it becomes wide'))) {
        open = false;
        if (was && is('keeps the drawer told as open after wide')) expandedKept = true;
      }
      const inNav = focused !== null && navItems.includes(focused);
      if (was && inNav && is('loses the focus when it becomes wide')) focused = null;
      /* What is only there when narrow goes: its focus goes to the first thing in the navigation. */
      if (focused === 'menu' || focused === 'title' || focused === 'close') {
        let to: string | null = navItems[0] ?? null;
        /* A scrolled navigation has its head out of sight: the first thing in sight takes the focus. */
        if (scrolled && is('scrolls the navigation back for the focus')) scrolled = false;
        if (scrolled && !is('focuses a thing scrolled out of sight')) to = 'nav-link';
        if (is('takes the last thing in sight for the focus')) to = 'nav-field';
        if (is('leaves the focus nowhere when what had it is gone')) to = null;
        if (is('sends the focus of what is gone to the skip link')) to = 'skip';
        if (is('sends the focus of what is gone to the content region')) to = 'main';
        if (is('thinks of the button only when it becomes wide') && focused !== 'menu') to = null;
        if (is('thinks of the column only when it becomes wide') && place() === 'header') to = null;
        if (pastEnd && to !== null && navItems.includes(to)) {
          /* Nothing that can take the focus is in sight: the first such thing takes it, and is scrolled to. */
          to = 'nav-head';
          if (!is('leaves the focus out of sight when nothing else is in sight')
            && !is('focuses a thing scrolled out of sight')) scrolled = false;
          if (is('leaves the focus nowhere when nothing is in sight')) to = null;
        }
        focused = to;
      }
      if (is('moves the focus to the start when wide')) focused = 'start';
      const late = is('frees the page behind a turn later');
      atFirstFrame = { drawer: drawerValue(), pageScrolls: late && was ? false : scrolls(), pointerReaches: late && was ? [] : reach() };
    } else if (focused !== null && (navItems.includes(focused) || is('moves every focus to the button when narrow'))) {
      if (!is('leaves the focus in the hidden navigation')) focused = 'menu';
    }
  };

  const perform = (step: Step) => {
    switch (step.do) {
      case 'render': break;
      case 'resize': resize(step); break;
      case 'change': Object.assign(attributes, step.attributes); remeasure('setting'); break;
      case 'tab': {
        const list = tabOrder();
        const at = focused === null || focused === 'start' ? -1 : list.indexOf(focused);
        /* The content region is no stop: from it, the next stop is the first thing inside it. */
        const next = focused === 'main' && !list.includes('main')
          ? (is('does not go on into the content after the skip') ? 'footer' : holds().main.includes('content') ? 'content' : list[0])
          : list[at + 1];
        if (next !== undefined) move(next);
        break;
      }
      case 'tabThrough': focused = 'start'; break;
      case 'key': {
        if (step.key === 'Escape' && open) {
          closeDrawer(is('does not put the focus back on the button') ? 'start' : 'menu');
          if (is('tells the button as open after Escape')) expandedKept = true;
          break;
        }
        if (step.key !== 'Enter' || focused !== 'skip') break;
        if (!is('leaves the focus on the skip link')) move('main');
        if (is('adds the skip to the address')) address += '#main';
        if (is('adds a history entry at the skip')) historyAdded += 1;
        if (is('lets a router see the skip')) visits += 1;
        break;
      }
      case 'press': {
        const on = step.on as string;
        if (on === 'menu') {
          if (menuValue()) { open = true; focused = 'title'; }
        } else if (on === 'close') {
          if (open) closeDrawer(is('does not put the focus back on the button') ? 'start' : 'menu');
        } else if (on === 'nav-head') {
          opened = true;
        } else if (on === 'nav-link') {
          if (!open) break;
          if (is('keeps the drawer open at a link')) { focusedAtClick = 'nav-link'; break; }
          closeDrawer(is('focuses nothing before the page hears a link') ? null : 'menu');
          focusedAtClick = focused;
          if (is('tells the button as open after a link')) expandedKept = true;
        } else if (on === 'to-part') {
          focused = 'to-part';
          targetUnder = true;
          followed = true;
        }
        break;
      }
      case 'focusOn': {
        move(step.on as string);
        focusUnder = true;
        targetUnder = false; // the thing looked at is now the one with the focus
        break;
      }
      case 'type': typed = step.words as string; break;
      case 'scrollNav': scrolled = true; break;
      case 'scrollPage': break;
      case 'mark': marked = true; switches = 0; break;
      case 'add':
        if (step.item === 'controls') { manyControls = true; remeasure('header'); }
        if (step.item === 'footer') { slots.add('footer'); lateFooter = true; }
        if (step.item === 'nav') { slots.add('nav'); lateNav = true; }
        break;
      case 'setConfig': if (!is('does not redraw when config is set again')) config = step.config; break;
      case 'scrollNavToEnd': scrolled = true; pastEnd = true; break;
      case 'remove': {
        if (step.item === 'footer') {
          slots.delete('footer');
          if (is('keeps a footer that was taken away')) footerKept = true;
        } else if (step.item === 'nav') {
          slots.delete('nav');
          if (is('keeps the drawn navigation when it is taken away')) navKept = true;
        } else if (step.item === 'controls') {
          manyControls = false;
          remeasure('header', true);
        }
        break;
      }
      case 'add-part': attached = true; remeasure('setting'); break;
      case 'remove-part': attached = false; removed = true; break;
      case 'read': readings.push(Object.fromEntries((step.of as string[]).map((key) => [key, structuredClone(value(key))]))); break;
      default: throw new Error(`no such step: ${step.do}`);
    }
  };
  steps.forEach(perform);

  return Object.fromEntries(vector.observeVia.map((key) => [key, value(key)]));
}
