import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * An example shows a part with data that a reader knows from work: a title, one sentence, and a tree of parts, arranged
 * elements, plain elements and text. It is data: whoever shows a library draws it with the build that stands there.
 */
type Tree = string | { part?: string; element?: string; arrange?: string; set?: Record<string, unknown>; in?: Record<string, Tree[]> };
type Example = { id: string; title: string; shows: string; view: Tree; state?: string };
type Named = { name: string; on?: string[]; type?: string };
type Block = { id: string; tagName?: unknown; attributes?: Named[]; properties?: Named[]; examples?: Example[] };

const folder = join(__dirname, '../blocks');
const blocks = readdirSync(folder).filter((file) => file.endsWith('.json'))
  .map((file) => JSON.parse(readFileSync(join(folder, file), 'utf8')) as Block);
const tags = (block: Block): string[] => (Array.isArray(block.tagName) ? block.tagName as { tag: string }[] : [])
  .map((one) => one.tag);
const STATES = ['empty', 'loading', 'hidden', 'error', 'disabled'];
const ROLES = ['stack', 'cluster', 'grid', 'switcher', 'sidebar'];
const ELEMENTS = ['a', 'button', 'dd', 'div', 'dl', 'dt', 'h2', 'h3', 'hr', 'li', 'p', 'span', 'strong', 'ul'];
/** What a plain element may be given besides its content. */
const ON_ELEMENT = ['aria-current', 'aria-hidden', 'aria-label', 'href', 'role'];
/** Would run a script or write markup, or belongs to the page that shows the example. */
const refused = (name: string) => /^on/i.test(name) || ['style', 'srcdoc', 'innerhtml', 'outerhtml', 'is'].includes(name.toLowerCase());

/** The names that a part takes, by the block's id or by its tag. */
function namesOf(part: string): Set<string> | null {
  const block = blocks.find((one) => one.id === part || tags(one).includes(part));
  if (!block) return null;
  const tag = part === block.id ? tags(block)[0] : part;
  return new Set([...block.attributes ?? [], ...block.properties ?? []]
    .filter((one) => !one.on || tag === undefined || one.on.includes(tag)).map((one) => one.name));
}

/** The words that a setting of the arranged layouts takes; null where it takes others too. */
function wordsOf(name: string): string[] | null {
  const type = blocks.find((one) => one.id === 'arrange')!.attributes!.find((one) => one.name === `data-${name}`)?.type;
  return type && /^'[^']*'( \| '[^']*')*$/.test(type) ? type.split(' | ').map((one) => one.slice(1, -1)) : null;
}

/** Parts that are seen while they are closed: each draws the control that opens it, or is that control. */
const SEEN_CLOSED = ['button', 'disclosure', 'master-detail', 'menu', 'popover', 'view-switcher'];

/** The parts in a tree that show nothing until the page opens them, such as a dialog: each that has `open` and isn't named above. */
function unseen(tree: Tree): { part: string; set?: Record<string, unknown> }[] {
  if (typeof tree === 'string') return [];
  const block = blocks.find((one) => one.id === tree.part || tags(one).includes(tree.part ?? ''));
  const waits = block && !SEEN_CLOSED.includes(block.id) && namesOf(tree.part!)!.has('open');
  return [...(waits ? [{ part: tree.part!, set: tree.set }] : []), ...Object.values(tree.in ?? {}).flat().flatMap(unseen)];
}

/** Each standalone preview exposes its surface through documented settings, without renderer-specific opener wiring. */
function visibilityFaults({ view }: Pick<Example, 'view'>): string[] {
  return unseen(view).filter((one) => one.set?.open !== true).map((one) => `${one.part} is hidden`);
}

/** What is wrong in a tree, in words. */
function faults(tree: Tree): string[] {
  if (typeof tree === 'string') return [];
  const found: string[] = [];
  const kinds = [tree.part, tree.element, tree.arrange].filter((one) => one !== undefined);
  if (kinds.length !== 1) found.push('a node is one of part, element and arrange');
  const names = Object.keys(tree.set ?? {});
  found.push(...names.filter(refused).map((name) => `refused: ${name}`));
  if (tree.part !== undefined) {
    const known = namesOf(tree.part);
    if (!known) found.push(`unknown part: ${tree.part}`);
    else found.push(...names.filter((name) => !known.has(name)).map((name) => `${tree.part} has no ${name}`));
    if (['pagination', 'we-pagination'].includes(tree.part) && names.includes('param')) {
      found.push('pagination examples cannot use param');
    }
  }
  if (tree.element !== undefined) {
    if (!ELEMENTS.includes(tree.element)) found.push(`element not allowed: ${tree.element}`);
    found.push(...names.filter((name) => !ON_ELEMENT.includes(name)).map((name) => `${tree.element} takes no ${name}`));
  }
  if (tree.arrange !== undefined) {
    const known = namesOf('arrange')!;
    if (!ROLES.includes(tree.arrange)) found.push(`unknown role: ${tree.arrange}`);
    found.push(...names.filter((name) => !known.has(`data-${name}`)).map((name) => `arrange has no ${name}`));
    found.push(...Object.entries(tree.set ?? {}).filter(([name, value]) => wordsOf(name)?.includes(String(value)) === false)
      .map(([name, value]) => `${name} takes no ${String(value)}`));
  }
  found.push(...written(tree.set), ...addresses(tree.set), ...linksOut(tree.set));
  return [...found, ...Object.values(tree.in ?? {}).flat().flatMap(faults)];
}

/** Lists and objects stand as data, never as text that a part would read: what such text holds is checked by nobody. */
function written(value: unknown): string[] {
  if (typeof value === 'string') return /^\s*[[{]/.test(value) ? [`data written as text: ${value}`] : [];
  return value && typeof value === 'object' ? Object.values(value).flatMap(written) : [];
}

/** An address leads to a place on the same page: an example never takes its reader away or loads anything. */
function addresses(value: unknown): string[] {
  if (typeof value === 'string') return /^\s*([a-z][a-z0-9+.-]*:\S|\/\S)/i.test(value) ? [`an address out of the page: ${value}`] : [];
  if (Array.isArray(value)) return value.flatMap(addresses);
  return value && typeof value === 'object' ? Object.values(value).flatMap(addresses) : [];
}

/** A setting or a key that holds links: `href`, `action-href`, `link`, `links`, `laneLinks`, `src`, `logoSrc`. */
const isLink = (name: string) => /(href|links?|src)$/i.test(name);

/** Links may be null, fragments, or lists/objects of those values; navigation entries also carry label/note/current metadata. */
function linksOut(value: unknown, link = false): string[] {
  if (value === null) return [];
  if (typeof value === 'string') return link && (!value.startsWith('#') || value.length < 2 || /\s/.test(value))
    ? [`a link out of the page: ${value}`] : [];
  if (Array.isArray(value)) return value.flatMap((one) => linksOut(one, link));
  if (typeof value !== 'object') return link ? [`a link out of the page: ${String(value)}`] : [];
  const entry = link && Object.hasOwn(value, 'href');
  return Object.entries(value).flatMap(([name, one]) => linksOut(one,
    isLink(name) || (link && !(entry && ['label', 'note', 'current'].includes(name)))));
}

describe('the examples of the parts', () => {
  const all = blocks.flatMap((block) => (block.examples ?? []).map((example) => ({ block, example })));

  it('stand in the data', () => {
    expect(all.length).toBeGreaterThan(0);
  });

  it('exposes every dialog and drawer using the supplied view settings alone', () => {
    const overlays = all.flatMap(({ block, example }) => unseen(example.view)
      .map((node) => ({ id: `${block.id}/${example.id}`, open: node.set?.open })));
    expect(overlays.map(({ id }) => id)).toEqual([
      'dialog/cancel-order', 'dialog/read-and-close',
      'drawer/order-details', 'drawer/section-menu', 'drawer/order-filters',
    ]);
    expect(overlays.filter(({ open }) => open !== true)).toEqual([]);
  });

  it('rejects relative brand logo files in structured app-shell configuration', () => {
    for (const logoSrc of ['logo.png', './logo.png', '../logo.png', '?logo=1', true, 1]) {
      expect(faults({ part: 'app-shell', set: { config: { brand: { logoSrc } } } }))
        .toContain(`a link out of the page: ${String(logoSrc)}`);
    }
  });

  it('have an id of their own, a title and one short sentence', () => {
    for (const block of blocks) {
      const ids = (block.examples ?? []).map((one) => one.id);
      expect(new Set(ids).size, block.id).toBe(ids.length);
    }
    const wrong = all.filter(({ example }) => !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(example.id)
      || !example.title || example.title.length > 60 || !example.shows || example.shows.length > 140
      || (example.state !== undefined && !STATES.includes(example.state)));
    expect(wrong.map(({ block, example }) => `${block.id}/${example.id}`)).toEqual([]);
  });

  it('use only names that the parts have, and nothing that runs or leads away', () => {
    expect(all.flatMap(({ block, example }) => faults(example.view).map((fault) => `${block.id}/${example.id}: ${fault}`)))
      .toEqual([]);
  });

  it('can be seen without an undocumented auto-open override', () => {
    expect(all.flatMap(({ block, example }) => visibilityFaults(example).map((fault) => `${block.id}/${example.id}: ${fault}`)))
      .toEqual([]);
    const opened = all.filter(({ example }) => unseen(example.view).length).map(({ block }) => block.id);
    expect(opened).toEqual(expect.arrayContaining(['dialog', 'drawer']));
  });

  it.each([
    [{ view: { part: 'dialog' } }, 'dialog is hidden'],
    [{ view: { part: 'we-drawer' } }, 'we-drawer is hidden'],
    [{ view: { element: 'div', in: { '': [{ part: 'dialog' }] } } }, 'dialog is hidden'],
    [{ view: { part: 'dialog', set: { open: false } } }, 'dialog is hidden'],
    [{ view: { part: 'we-dialog', set: { open: 'true' } } }, 'we-dialog is hidden'],
    [{ view: { element: 'div', in: { '': [{ part: 'dialog', set: { open: true } }, { part: 'drawer' }] } } }, 'drawer is hidden'],
  ] as [Pick<Example, 'view'>, string][])('an example that can\'t be seen as meant is found: %j', (example, fault) => {
    expect(visibilityFaults(example)).toContain(fault);
  });

  it('accepts explicit open surfaces and parts with their own opening controls', () => {
    for (const part of ['dialog', 'we-dialog', 'drawer', 'we-drawer']) {
      expect(visibilityFaults({ view: { part, set: { open: true } } })).toEqual([]);
    }
    expect(visibilityFaults({ view: { part: 'button' } })).toEqual([]);
  });

  it('show the part that they belong to', () => {
    const uses = (tree: Tree, block: Block): boolean => typeof tree !== 'string' && (tree.part === block.id
      || tags(block).includes(tree.part ?? '') || (block.id === 'arrange' && tree.arrange !== undefined)
      || Object.values(tree.in ?? {}).flat().some((one) => uses(one, block)));
    expect(all.filter(({ block, example }) => !uses(example.view, block)).map(({ block, example }) => `${block.id}/${example.id}`))
      .toEqual([]);
  });

  it.each([
    [{ part: 'button', set: { lable: 'Save' } }, 'button has no lable'],
    [{ part: 'buton' }, 'unknown part: buton'],
    [{ part: 'button', set: { onclick: 'go()' } }, 'refused: onclick'],
    [{ element: 'script' }, 'element not allowed: script'],
    [{ element: 'p', set: { style: 'color: red' } }, 'refused: style'],
    [{ element: 'a', set: { href: 'https://example.com/' } }, 'an address out of the page: https://example.com/'],
    [{ part: 'record-list', set: { items: [{ href: '/tasks' }] } }, 'an address out of the page: /tasks'],
    [{ element: 'a', set: { href: 'orders' } }, 'a link out of the page: orders'],
    [{ part: 'button', set: { href: '?page=2' } }, 'a link out of the page: ?page=2'],
    [{ part: 'button', set: { href: 1042 } }, 'a link out of the page: 1042'],
    [{ part: 'button', set: { href: true } }, 'a link out of the page: true'],
    [{ part: 'pagination', set: { param: 'page' } }, 'pagination examples cannot use param'],
    [{ part: 'we-pagination', set: { param: 'page' } }, 'pagination examples cannot use param'],
    [{ part: 'pagination', set: { param: null } }, 'pagination examples cannot use param'],
    [{ element: 'div', in: { '': [{ part: 'pagination', set: { param: 'page' } }] } }, 'pagination examples cannot use param'],
    [{ part: 'we-record-column', set: { links: ['#first', { href: '../tasks' }] } }, 'a link out of the page: ../tasks'],
    [{ part: 'we-record-column', set: { links: ['orders'] } }, 'a link out of the page: orders'],
    [{ part: 'we-record-row', set: { link: 'orders' } }, 'a link out of the page: orders'],
    [{ part: 'record-lanes', set: { laneLinks: ['orders'] } }, 'a link out of the page: orders'],
    [{ part: 'we-record-row', set: { 'action-href': 'orders' } }, 'a link out of the page: orders'],
    [{ part: 'app-shell', set: { config: { brand: { logoSrc: 'logo.svg' } } } }, 'a link out of the page: logo.svg'],
    [{ part: 'app-shell', set: { config: { brand: { 'logo-src': 'logo.svg' } } } }, 'a link out of the page: logo.svg'],
    [{ part: 'app-shell', set: { config: { brand: { LOGOSRC: 'logo.svg' } } } }, 'a link out of the page: logo.svg'],
    [{ part: 'breadcrumb', set: { items: '[{"href":"https://example.com/"}]' } },
      'data written as text: [{"href":"https://example.com/"}]'],
    [{ part: 'app-shell', set: { config: { nav: ' {"href":"orders"}' } } }, 'data written as text:  {"href":"orders"}'],
    [{ arrange: 'sidebar', set: { 'side-width': '14rem' } }, 'side-width takes no 14rem'],
    [{ arrange: 'grid', set: { 'min-cell': '14rem' } }, 'min-cell takes no 14rem'],
    [{ arrange: 'row' }, 'unknown role: row'],
    [{ element: 'p', in: { '': [{ element: 'iframe' }] } }, 'element not allowed: iframe'],
  ] as [Tree, string][])('a wrong example is found: %j', (tree, fault) => {
    expect(faults(tree)).toContain(fault);
  });

  it.each([
    0, 1042, true, false, undefined, '', '#', '#order\n', '#order\u2028', '#order details',
    ['#first', false],
    { destination: 1042 },
    { destination: 'orders' },
    { href: 1042, label: 'Order' },
    { href: '#order', label: 'Order', destination: true },
    [{ destination: ['#first', { nested: true }] }],
  ].map((value) => [value]))('refuses invalid values anywhere inside a link setting: %j', (value) => {
    expect(linksOut({ href: value }).length).toBeGreaterThan(0);
  });

  it.each([
    null, '#order-1042', ['#first', null, '#last'],
    { first: '#first', last: ['#last', null] },
    [{ href: '#order', label: 'Order', note: '2', current: true }],
  ].map((value) => [value]))('accepts null and fragment values inside a link setting: %j', (value) => {
    expect(linksOut({ href: value })).toEqual([]);
  });
});
