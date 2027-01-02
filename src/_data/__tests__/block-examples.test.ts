import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * An example shows a part with data that a reader knows from work: a title, one sentence, and a tree of parts, arranged
 * elements, plain elements and text. It is data: whoever shows a library draws it with the build that stands there.
 */
type Tree = string | { part?: string; element?: string; arrange?: string; set?: Record<string, unknown>; in?: Record<string, Tree[]> };
type Example = { id: string; title: string; shows: string; view: Tree; state?: string };
type Named = { name: string; on?: string[] };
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
    if (['pagination', 'we-pagination'].includes(tree.part) && names.includes('param')) found.push('refused: pagination param');
  }
  if (tree.element !== undefined) {
    if (!ELEMENTS.includes(tree.element)) found.push(`element not allowed: ${tree.element}`);
    found.push(...names.filter((name) => !ON_ELEMENT.includes(name)).map((name) => `${tree.element} takes no ${name}`));
  }
  if (tree.arrange !== undefined) {
    const known = namesOf('arrange')!;
    if (!ROLES.includes(tree.arrange)) found.push(`unknown role: ${tree.arrange}`);
    found.push(...names.filter((name) => !known.has(`data-${name}`)).map((name) => `arrange has no ${name}`));
  }
  found.push(...addresses(tree.set), ...linksOut(tree.set));
  return [...found, ...Object.values(tree.in ?? {}).flat().flatMap(faults)];
}

/** An address leads to a place on the same page: an example never takes its reader away or loads anything. */
function addresses(value: unknown): string[] {
  if (typeof value === 'string') return /^\s*([a-z][a-z0-9+.-]*:\S|\/\S)/i.test(value) ? [`an address out of the page: ${value}`] : [];
  if (Array.isArray(value)) return value.flatMap(addresses);
  return value && typeof value === 'object' ? Object.values(value).flatMap(addresses) : [];
}

/** A setting or a key that holds links: `href`, `action-href`, `link`, `links`, `laneLinks`. */
const isLink = (name: string) => /(^|-)href$|links?$/i.test(name);

/** What a link may be given: a place on the same page, written with `#` first. Anything else would load another page. */
function linksOut(value: unknown, link = false): string[] {
  if (typeof value === 'string') return link && !/^#[^\s]+$/.test(value) ? [`a link out of the page: ${value}`] : [];
  if (Array.isArray(value)) return value.flatMap((one) => linksOut(one, link));
  if (value === null) return [];
  if (typeof value !== 'object') return link ? [`a link out of the page: ${String(value)}`] : [];
  // A record with named links can also hold labels and state; other objects hold only link values.
  const namedLinks = Object.keys(value).some(isLink);
  return Object.entries(value).flatMap(([name, one]) => linksOut(one, isLink(name) || (link && !namedLinks)));
}

describe('the examples of the parts', () => {
  const all = blocks.flatMap((block) => (block.examples ?? []).map((example) => ({ block, example })));

  it('stand in the data', () => {
    expect(all.length).toBeGreaterThan(0);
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
    [{ part: 'button', set: { href: false } }, 'a link out of the page: false'],
    [{ part: 'button', set: { href: 0 } }, 'a link out of the page: 0'],
    [{ part: 'we-record-column', set: { links: ['#first', 1042] } }, 'a link out of the page: 1042'],
    [{ part: 'we-record-column', set: { links: { next: true } } }, 'a link out of the page: true'],
    [{ part: 'we-record-column', set: { links: { next: 'tasks' } } }, 'a link out of the page: tasks'],
    [{ part: 'pagination', set: { param: 'page' } }, 'refused: pagination param'],
    [{ part: 'we-pagination', set: { param: 'page' } }, 'refused: pagination param'],
    [{ element: 'div', in: { '': [{ part: 'pagination', set: { param: 'page' } }] } }, 'refused: pagination param'],
    [{ part: 'we-record-column', set: { links: ['#first', { href: '../tasks' }] } }, 'a link out of the page: ../tasks'],
    [{ arrange: 'row' }, 'unknown role: row'],
    [{ element: 'p', in: { '': [{ element: 'iframe' }] } }, 'element not allowed: iframe'],
  ] as [Tree, string][])('a wrong example is found: %j', (tree, fault) => {
    expect(faults(tree)).toContain(fault);
  });

  it.each([
    { part: 'button', set: { href: null } },
    { part: 'button', set: { href: '#order-1042' } },
    { part: 'we-record-column', set: { links: ['#first', null, { next: '#last' }] } },
    { part: 'breadcrumb', set: { items: [{ label: 'Orders', href: '#orders', current: true }] } },
    { part: 'pagination', set: { page: 2 } },
  ] as Tree[])('allows an example with page-local links or buttons: %j', (tree) => {
    expect(faults(tree)).toEqual([]);
  });
});
