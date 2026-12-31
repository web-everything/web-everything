/**
 * A logic model of Tabs. It draws nothing: it works out, from the steps of a case, what a right part would let a driver
 * observe, or what a part with one named fault would. It proves no driver.
 */
import type { ConformanceVector } from '../schema.js';

/** The faulty samples, by the words of their line in the harness contract. */
export const samples = [
  'takes a tab without a panel', 'does not warn about a tab without a panel', 'shows a panel that has no tab',
  'ignores default', 'chooses nothing for an unknown default', 'lets default name a tab that cannot be chosen',
  'leaves the list without its role', 'leaves the list without its name', 'gives the tabs no role',
  'gives the panels no role', 'points every tab at the first panel', 'names the panels by their place',
  'does not say that a list is vertical', 'does not warn about a list with no name',
  'marks the chosen tab by colour only', 'draws no focus mark', 'gives a panel with a button the focus too',
  'leaves a text panel out of the Tab order', 'stops at the ends', 'does not take Home and End',
  'moves on Up and Down in a horizontal list', 'moves on Left and Right in a vertical list',
  'takes Right as the next tab in a page that reads right to left', 'takes a key with Alt', 'takes a key with Control',
  'takes a key with Meta', 'takes the keys of a text field in the list', 'chooses on an arrow in manual',
  'does not choose with Space', 'reads an unknown activation word as manual',
  'goes back to the start when a setting changes', 'goes back to the start when the group is moved',
  'lets the arrows stop on a disabled tab', 'lets a press choose a disabled tab',
  'lets the page choose a disabled tab', 'builds a panel anew on return', 'sends the event after the change',
  'sends the tab that is left as the trigger', 'sends an event that does not bubble',
  'says that the event cannot be cancelled', 'leaves the focus on the other tab after a cancel',
  'takes the focus back after a cancel in manual', 'sends an event for the chosen tab pressed again',
  'sends an event when the page chooses', 'chooses nothing for an unknown name from the page',
  'lets the outer group take the keys of the inner one', 'does not know a tab added later',
  'takes the first tab when the chosen one is removed', 'loses the focus with the removed tab',
  'lets the page scroll sideways with a narrow list', 'wraps a narrow list onto more rows',
  'shows no mark where more tabs follow', 'marks more tabs on the far side only',
  'leaves a tab chosen by the page out of view', 'scrolls the page to show the tab chosen by the page',
  'leaves the tab with the focus out of view',
  'leaves the tab that starts out of view', 'scrolls the page to show the tab that starts',
  'takes no notice of a cancel when a tab is pressed',
] as const;
export type Sample = (typeof samples)[number];

type Tab = {
  name: string;
  words: string;
  off?: 'disabled' | 'aria-disabled';
  panel?: 'text' | 'button' | 'field' | false;
  group?: Tab[];
};
type Group = { tabs: Tab[]; chosen: string | null; parent?: string };
type Step = {
  do: string;
  label?: string | null;
  dir?: 'rtl';
  attributes?: Record<string, string>;
  tabs?: Tab[];
  extraPanels?: string[];
  listField?: boolean;
  cancel?: boolean;
  on?: string;
  key?: string;
  held?: 'Alt' | 'Control' | 'Meta';
  tab?: string | Tab;
  name?: string;
  panel?: string;
  text?: string;
  width?: number;
  /** The group starts below what the window shows. */
  below?: boolean;
  to?: 'start' | 'middle' | 'end';
};

export function runVector(vector: ConformanceVector, fault?: Sample): Record<string, unknown> {
  const steps = vector.steps as unknown as Step[];
  const first = steps[0];
  const is = (sample: Sample) => fault === sample;
  let attributes = { ...first.attributes };
  const outer: Group = { tabs: [...first.tabs!], chosen: null };
  const groups: Group[] = [outer];
  for (const tab of outer.tabs) {
    if (tab.group) groups.push({ tabs: tab.group, chosen: null, parent: tab.name });
  }

  const hasPanel = (tab: Tab) => tab.panel !== false || is('takes a tab without a panel');
  const usable = (tab: Tab) => hasPanel(tab) && !tab.off;
  const groupOf = (name: string) => groups.find((g) => g.tabs.some((t) => t.name === name));
  const allTabs = () => groups.flatMap((g) => g.tabs);
  const selected = () => groups.map((g) => g.chosen).filter((n): n is string => n !== null);
  const shown = () => {
    const open: string[] = [];
    for (const g of groups) {
      if (g.parent && !open.includes(g.parent)) continue;
      const tab = g.tabs.find((t) => t.name === g.chosen);
      if (tab && tab.panel !== false) open.push(tab.name);
    }
    if (is('shows a panel that has no tab')) open.push(...(first.extraPanels ?? []));
    return open;
  };

  const start = (g: Group) => {
    const wanted = g === outer && !is('ignores default') ? attributes.default : undefined;
    const named = g.tabs.find((t) => t.name === wanted);
    if (named && (usable(named) || is('lets default name a tab that cannot be chosen'))) return named.name;
    if (wanted && !named && is('chooses nothing for an unknown default')) return null;
    return g.tabs.find(usable)?.name ?? null;
  };
  for (const g of groups) g.chosen = start(g);

  let focused: string | null = null;
  const events: string[] = [];
  let atEvent: unknown = null;
  const leftToPage: boolean[] = [];
  const selectedEach: string[][] = [];
  let typed = '';
  const added: string[] = [];

  /** A choice by the reader: the event first, then the change. `false`: the page cancelled it. */
  const choose = (g: Group, name: string, again = false): boolean => {
    if (g.chosen === name && !again) return true;
    const from = g.chosen;
    if (is('sends the event after the change') && !first.cancel) g.chosen = name;
    events.push(`${from}>${name}`);
    atEvent ??= { selected: selected(), shown: shown(), trigger: is('sends the tab that is left as the trigger') ? from : name };
    if (first.cancel) return false;
    g.chosen = name;
    return true;
  };

  const press = (name: string) => {
    const g = groupOf(name)!;
    const tab = g.tabs.find((t) => t.name === name)!;
    if (!usable(tab) && !is('lets a press choose a disabled tab')) return;
    if (added.includes(name) && is('does not know a tab added later')) return;
    focused = `tab:${name}`;
    if (choose(g, name, is('sends an event for the chosen tab pressed again') && g.chosen === name)) return;
    if (is('takes no notice of a cancel when a tab is pressed')) g.chosen = name;
    // Cancelled: in automatic the focus goes back to the chosen tab, in manual it stays (TB-9).
    else if (attributes.activation !== 'manual') {
      if (!is('leaves the focus on the other tab after a cancel')) focused = `tab:${g.chosen}`;
    } else if (is('takes the focus back after a cancel in manual')) focused = `tab:${g.chosen}`;
  };

  const onKey = (step: Step) => {
    const name = step.key!;
    const vertical = attributes.orientation === 'vertical';
    const manual = attributes.activation === 'manual'
      || (is('reads an unknown activation word as manual') && attributes.activation === 'sometimes');
    const inField = focused === 'list-field';
    if (inField && !is('takes the keys of a text field in the list')) return true;
    const at = inField ? outer.chosen! : focused!.replace('tab:', '');
    let g = groupOf(at)!;
    let from = at;
    if (g.parent && is('lets the outer group take the keys of the inner one')) {
      from = g.parent;
      g = outer;
    }
    if (step.held && !is(`takes a key with ${step.held}` as Sample)) return true;
    if (name === 'Enter' || name === ' ') {
      if (name === ' ' && is('does not choose with Space')) return true;
      const ok = choose(g, from);
      if (!ok && manual && is('takes the focus back after a cancel in manual')) focused = `tab:${g.chosen}`;
      return false;
    }
    const rtl = first.dir === 'rtl' && !is('takes Right as the next tab in a page that reads right to left');
    const forward = vertical ? ['ArrowDown'] : [rtl ? 'ArrowLeft' : 'ArrowRight'];
    const back = vertical ? ['ArrowUp'] : [rtl ? 'ArrowRight' : 'ArrowLeft'];
    if (!vertical && is('moves on Up and Down in a horizontal list')) {
      forward.push('ArrowDown');
      back.push('ArrowUp');
    }
    if (vertical && is('moves on Left and Right in a vertical list')) {
      forward.push('ArrowRight');
      back.push('ArrowLeft');
    }
    const passed = (tab: Tab) => usable(tab) || (tab.off !== undefined && is('lets the arrows stop on a disabled tab'));
    const order = g.tabs.filter((t) => passed(t) || t.name === from);
    const i = order.findIndex((t) => t.name === from);
    const along = (by: number) => is('stops at the ends')
      ? order[Math.min(order.length - 1, Math.max(0, i + by))]
      : order[(i + by + order.length) % order.length];
    const ends = name === 'Home' || name === 'End';
    let target: Tab;
    if (forward.includes(name)) target = along(1);
    else if (back.includes(name)) target = along(-1);
    else if (ends && !is('does not take Home and End')) target = name === 'Home' ? order[0] : order[order.length - 1];
    else return true;
    focused = `tab:${target.name}`;
    const chooses = !manual || is('chooses on an arrow in manual');
    if (chooses && usable(target)) {
      if (!choose(g, target.name) && !is('leaves the focus on the other tab after a cancel')) focused = `tab:${g.chosen}`;
    }
    return false;
  };

  for (const step of steps.slice(1)) {
    if (step.do === 'focus') focused = step.on!;
    else if (step.do === 'activate') press(step.tab as string);
    else if (step.do === 'key') leftToPage.push(onKey(step));
    else if (step.do === 'set') {
      const g = groupOf(step.name!);
      const tab = g?.tabs.find((t) => t.name === step.name);
      if (g && tab && (usable(tab) || is('lets the page choose a disabled tab'))) {
        if (g.chosen !== tab.name && is('sends an event when the page chooses')) events.push(`${g.chosen}>${tab.name}`);
        g.chosen = tab.name;
      } else if (!g && is('chooses nothing for an unknown name from the page')) outer.chosen = null;
    } else if (step.do === 'change') {
      attributes = { ...attributes, ...step.attributes };
      if (is('goes back to the start when a setting changes')) outer.chosen = start(outer);
    } else if (step.do === 'move') {
      if (is('goes back to the start when the group is moved')) outer.chosen = start(outer);
    } else if (step.do === 'type') typed = step.text!;
    else if (step.do === 'add') {
      const tab = step.tab as Tab;
      outer.tabs.push(tab);
      added.push(tab.name);
    } else if (step.do === 'remove') {
      const name = step.tab as string;
      const i = outer.tabs.findIndex((t) => t.name === name);
      outer.tabs.splice(i, 1);
      if (outer.chosen === name) {
        const next = is('takes the first tab when the chosen one is removed')
          ? outer.tabs.find(usable)
          : outer.tabs.slice(i).find(usable) ?? outer.tabs.slice(0, i).reverse().find(usable);
        outer.chosen = next?.name ?? null;
      }
      if (focused === `tab:${name}`) {
        focused = is('loses the focus with the removed tab') ? null : `tab:${outer.chosen}`;
      }
      selectedEach.push(selected());
    }
  }

  const chosenTab = allTabs().find((t) => t.name === outer.chosen);
  const content = chosenTab?.panel ?? 'text';
  const tabStops = [`tab:${outer.chosen}`];
  if (content === 'text') {
    if (!is('leaves a text panel out of the Tab order')) tabStops.push(`panel:${outer.chosen}`);
  } else {
    if (is('gives a panel with a button the focus too') && content === 'button') tabStops.push(`panel:${outer.chosen}`);
    tabStops.push(`control:${outer.chosen}`);
  }
  const paired = allTabs().filter((t) => t.panel !== false);
  const unpaired = outer.tabs.some((t) => t.panel === false) && !is('does not warn about a tab without a panel')
    && !is('takes a tab without a panel');
  const orphan = (first.extraPanels?.length ?? 0) > 0 && !is('shows a panel that has no tab');
  const unnamed = first.label === null && !is('does not warn about a list with no name');

  // A list that is wider than its space (TB-13).
  const wide = first.width !== undefined;
  const byPage = steps.some((step) => step.do === 'set');
  const byKey = steps.some((step) => step.do === 'key');
  // The tab that starts is out of view when the list is wide and that tab does not stand at its start.
  const startsOut = wide && outer.chosen === start(outer) && outer.chosen !== outer.tabs[0].name;
  const last = steps[steps.length - 1];
  const pageMoved = last.do === 'render'
    ? first.below === true && is('scrolls the page to show the tab that starts')
    : byPage && is('scrolls the page to show the tab chosen by the page');
  const moreEach = steps.filter((step) => step.do === 'scroll-list').map((step) => {
    if (is('shows no mark where more tabs follow')) return [];
    const sides = step.to === 'start' ? ['end'] : step.to === 'end' ? ['start'] : ['start', 'end'];
    return is('marks more tabs on the far side only') ? sides.filter((side) => side === 'end') : sides;
  });

  return {
    sideScroll: wide && is('lets the page scroll sideways with a narrow list'),
    listScrolls: wide && !is('wraps a narrow list onto more rows'),
    tabRows: wide && is('wraps a narrow list onto more rows') ? 3 : 1,
    moreEach,
    chosenInView: !(byPage && is('leaves a tab chosen by the page out of view'))
      && !(startsOut && is('leaves the tab that starts out of view')),
    focusedInView: !(byKey && is('leaves the tab with the focus out of view')),
    pageMoved,
    selected: selected(),
    shown: shown(),
    events,
    atEvent,
    eventBubbles: !is('sends an event that does not bubble'),
    eventCancelable: !is('says that the event cannot be cancelled'),
    warned: unpaired || orphan || unnamed,
    listRole: is('leaves the list without its role') ? null : 'tablist',
    listName: is('leaves the list without its name') ? null : first.label,
    listVertical: attributes.orientation === 'vertical' && !is('does not say that a list is vertical'),
    tabRoles: is('gives the tabs no role') ? [] : allTabs().map((t) => t.name),
    panelRoles: is('gives the panels no role') ? [] : paired.map((t) => t.name),
    controls: Object.fromEntries(paired.map((t) => [t.name, is('points every tab at the first panel') ? paired[0].name : t.name])),
    panelNames: Object.fromEntries(paired.map((t, i) => [t.name, is('names the panels by their place') ? `Panel ${i + 1}` : t.words])),
    marked: !is('marks the chosen tab by colour only'),
    focusSeen: !is('draws no focus mark'),
    tabStops,
    focused,
    leftToPage,
    typed: is('builds a panel anew on return') ? '' : typed,
    selectedEach,
  };
}
