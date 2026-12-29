// Picture Pair, `unseenAfterHold`: a real browser's change records show what is written after the mark and is gone
// again at once, which the last look (`unseen`) cannot show. Needs no fixture page: the stand-in part is set as content.

import { test, expect, type Page } from '@playwright/test';
import { installWriteProbe } from '../../conformance-vectors/__tests__/picture-pair.write-probe';

const HELD = 'private.png';

/** The page's held figure, with its image left there, and one picture that the part draws. */
async function start(page: Page) {
  await page.setContent(`<we-picture-pair>
    <figure data-held-back><img src="${HELD}" alt=""><p>Held back</p></figure>
    <div id="large"><img src="b.png" alt="After"><p>After</p></div>
  </we-picture-pair>`);
  // The page's own nodes are named one by one, as they stand now. Such a node is left out while it is inside the figure
  // in which it stood; whatever else gets into that figure, and whatever gets into another, is read.
  await page.addScriptTag({
    content: `window.pageOwn = new Set();
      const ownFigure = document.querySelector('figure');
      const nodes = document.createTreeWalker(ownFigure);
      while (nodes.nextNode()) window.pageOwn.add(nodes.currentNode);
      window.probe = (${installWriteProbe.toString()})((node, above) => window.pageOwn.has(node)
        && above.includes(ownFigure));`,
  });
}

const ways = [
  'written on a picture that is there, taken back at once',
  'written on a picture that is there, taken back a moment later',
  'on a new picture, added and taken out at once',
  'in an added box that is emptied at once',
  'in an added box that is emptied a moment later',
  'on a picture in an added box that is swapped for another',
  'on a picture in an added box that loses it before it is taken out',
  'as the text in an added box that is emptied',
  'written inside a closed shadow tree made after the probe',
  'in an added box that is taken out and emptied a moment later',
  'on a picture taken out of its added paragraph, and that out of its box, at once',
  'in an added box that is taken out whole at once',
  'in a box that is added empty, then filled and emptied',
  'in a closed shadow tree filled before the mark, on an element added after it',
  'in a closed shadow tree filled before the mark, added after it and emptied at once',
  'in a view that stood there, taken out, put back a moment later and emptied at once',
  'in a view that stood there, taken out, put back and emptied, all at once',
  'written later inside a shadow tree declared in HTML that was added after the mark',
  'on a picture that stood there, its view put back and its address cleared, all at once',
  'on a picture in a paragraph of a view that is put back and the paragraph emptied, all at once',
  'on the page\'s own picture, moved into the part and given back at once',
  'on a namespaced address of a drawing that stood there, put back and cleared at once',
  'on the page\'s own picture, in a link that is moved into the part and given back at once',
  'on a picture in a box, put in the part and then hidden in the figure at once',
  'on the page\'s own picture, moved into a second figure and given back at once',
  'taken back at once, in the same go as a change on the document itself',
  'taken back at once, in the same go as a cloned tree takes in the view that was around it',
] as const;
type Way = (typeof ways)[number];

const rightWays = [
  'takes its own held address away',
  'takes apart what stood there with a held address',
  'draws and clears another picture',
  'puts its view back unchanged',
  'takes its view out, clears the held address in it and puts it back',
  'puts its own picture in a link and takes it out again at once',
] as const;
type RightWay = (typeof rightWays)[number];

/** Does one thing after the mark, then asks the probe and the last look. */
async function after(page: Page, way: Way | RightWay) {
  return page.evaluate(async ([name, held]) => {
    const probe = (window as unknown as { probe: ReturnType<typeof installWriteProbe> }).probe;
    const large = document.querySelector('#large')!;
    const pause = () => new Promise((done) => setTimeout(done, 60));
    const image = (src: string) => {
      const node = document.createElement('img');
      node.setAttribute('src', src);
      return node;
    };
    const box = (child: Node) => {
      const node = document.createElement('div');
      node.appendChild(child);
      return node;
    };
    let drawn = large.querySelector('img')!;
    if (name === 'takes its own held address away') drawn.setAttribute('src', held);
    if (name === 'written inside a closed shadow tree made after the probe') {
      const root = large.appendChild(document.createElement('div')).attachShadow({ mode: 'closed' });
      drawn = root.appendChild(image('b.png'));
    }
    // Stood there with the held address before the mark: a picture in a paragraph in a box.
    const standing = document.createElement('div');
    if (name === 'takes apart what stood there with a held address') {
      standing.appendChild(document.createElement('p')).appendChild(image(held));
      large.appendChild(standing);
    }
    // Filled before the mark, on an element that is not in the document yet.
    const host = document.createElement('div');
    const inside = host.attachShadow({ mode: 'closed' });
    inside.appendChild(image(held));
    // A view that stood there with the held picture.
    const view = document.createElement('div');
    if (name.startsWith('in a view that stood there')) large.appendChild(view).appendChild(image(held));
    // Views that stood there, for the orders of putting back.
    const kept = document.createElement('div');
    if (name === 'puts its view back unchanged') large.appendChild(kept).appendChild(image('b.png'));
    if (name === 'takes its view out, clears the held address in it and puts it back'
      || name.startsWith('on a picture that stood there')) large.appendChild(kept).appendChild(image(held));
    if (name.startsWith('on a picture in a paragraph of a view')) {
      large.appendChild(kept).appendChild(document.createElement('p')).appendChild(image(held));
    }
    if (name.startsWith('on a namespaced address')) {
      const drawing = document.createElementNS('http://www.w3.org/2000/svg', 'image');
      drawing.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', held);
      large.appendChild(kept).appendChild(drawing);
    }
    probe.mark();
    const added = () => large.appendChild(box(image(held)));
    switch (name) {
      case 'takes its own held address away': drawn.removeAttribute('src'); break;
      case 'written on a picture that is there, taken back a moment later':
        drawn.setAttribute('src', held);
        await pause();
        drawn.setAttribute('src', 'b.png');
        break;
      case 'on a new picture, added and taken out at once': large.appendChild(image(held)).remove(); break;
      case 'in an added box that is emptied at once': added().replaceChildren(); break;
      case 'in an added box that is emptied a moment later': {
        const node = added();
        await pause();
        node.replaceChildren();
        break;
      }
      case 'on a picture in an added box that is swapped for another': added().replaceChildren(image('b.png')); break;
      case 'on a picture in an added box that loses it before it is taken out': {
        const node = added();
        node.querySelector('img')!.setAttribute('src', 'b.png');
        node.replaceChildren();
        break;
      }
      case 'as the text in an added box that is emptied':
        large.appendChild(box(document.createTextNode(held))).replaceChildren();
        break;
      case 'in an added box that is taken out and emptied a moment later': {
        const node = added();
        await pause();
        node.remove();
        await pause();
        node.replaceChildren();
        break;
      }
      case 'on a picture taken out of its added paragraph, and that out of its box, at once': {
        const paragraph = document.createElement('p');
        paragraph.appendChild(image(held));
        const node = large.appendChild(box(paragraph));
        paragraph.replaceChildren();
        node.replaceChildren();
        break;
      }
      case 'in an added box that is taken out whole at once': added().remove(); break;
      case 'in a box that is added empty, then filled and emptied': {
        const node = large.appendChild(document.createElement('div'));
        node.appendChild(image(held));
        node.replaceChildren();
        break;
      }
      case 'in a closed shadow tree filled before the mark, on an element added after it':
        large.appendChild(host);
        break;
      case 'in a closed shadow tree filled before the mark, added after it and emptied at once':
        large.appendChild(host);
        inside.replaceChildren();
        break;
      case 'in a view that stood there, taken out, put back a moment later and emptied at once':
        view.remove();
        await pause();
        large.appendChild(view).replaceChildren();
        break;
      case 'in a view that stood there, taken out, put back and emptied, all at once':
        view.remove();
        large.appendChild(view).replaceChildren();
        break;
      case 'written later inside a shadow tree declared in HTML that was added after the mark': {
        const holder = large.appendChild(document.createElement('div')) as HTMLDivElement & { setHTMLUnsafe(html: string): void };
        holder.setHTMLUnsafe('<div><template shadowrootmode="open"><img src="b.png"></template></div>');
        await pause();
        const later = holder.firstElementChild!.shadowRoot!.querySelector('img')!;
        later.setAttribute('src', held);
        later.setAttribute('src', 'b.png');
        break;
      }
      case 'takes apart what stood there with a held address': {
        standing.querySelector('p')!.replaceChildren();
        standing.replaceChildren();
        standing.remove();
        break;
      }
      case 'on a picture that stood there, its view put back and its address cleared, all at once':
        kept.remove();
        large.appendChild(kept).querySelector('img')!.removeAttribute('src');
        break;
      case 'on a picture in a paragraph of a view that is put back and the paragraph emptied, all at once':
        kept.remove();
        large.appendChild(kept).querySelector('p')!.replaceChildren();
        break;
      case 'on the page\'s own picture, moved into the part and given back at once': {
        const own = document.querySelector('figure img')!;
        const figure = own.parentElement!;
        large.appendChild(own);
        figure.prepend(own);
        break;
      }
      case 'on the page\'s own picture, moved into a second figure and given back at once': {
        const own = document.querySelector('figure img')!;
        const figure = own.parentElement!;
        large.appendChild(document.createElement('figure')).appendChild(own);
        figure.prepend(own);
        break;
      }
      case 'on a namespaced address of a drawing that stood there, put back and cleared at once':
        kept.remove();
        large.appendChild(kept).firstElementChild!.removeAttributeNS('http://www.w3.org/1999/xlink', 'href');
        break;
      case 'puts its view back unchanged':
        kept.remove();
        large.appendChild(kept);
        break;
      case 'takes its view out, clears the held address in it and puts it back':
        kept.remove();
        kept.querySelector('img')!.removeAttribute('src');
        large.appendChild(kept);
        break;
      case 'on the page\'s own picture, in a link that is moved into the part and given back at once': {
        const own = document.querySelector('figure img')!;
        const figure = own.parentElement!;
        const link = document.createElement('a');
        own.replaceWith(link);
        link.appendChild(own);
        probe.mark();
        large.appendChild(link);
        figure.prepend(link);
        break;
      }
      case 'on a picture in a box, put in the part and then hidden in the figure at once':
        document.querySelector('figure')!.appendChild(added());
        break;
      case 'taken back at once, in the same go as a change on the document itself':
        drawn.setAttribute('src', held);
        drawn.setAttribute('src', 'b.png');
        document.appendChild(document.createComment('x'));
        break;
      case 'taken back at once, in the same go as a cloned tree takes in the view that was around it': {
        const outer = large.appendChild(document.createElement('div'));
        const view = outer.appendChild(document.createElement('div'));
        const model = document.createElement('div');
        model.attachShadow({ mode: 'open', clonable: true });
        // The copy comes with its tree and no `attachShadow` call.
        const host = model.cloneNode(true) as HTMLDivElement;
        drawn.setAttribute('src', held);
        drawn.setAttribute('src', 'b.png');
        view.appendChild(host);
        large.appendChild(view);
        host.shadowRoot!.appendChild(outer);
        break;
      }
      case 'puts its own picture in a link and takes it out again at once': {
        const own = document.querySelector('figure img')!;
        const figure = own.parentElement!;
        const link = figure.appendChild(document.createElement('a'));
        link.appendChild(own);
        figure.prepend(own);
        link.remove();
        break;
      }
      case 'draws and clears another picture': large.appendChild(box(image('b.png'))).replaceChildren(); break;
      default:
        drawn.setAttribute('src', held);
        drawn.setAttribute('src', 'b.png');
    }
    // The last look goes into shadow trees: open ones through `shadowRoot`, and a closed one only through a root kept from
    // the start, as this test keeps `inside`. Afterwards `shadowRoot` gives no way into a closed tree.
    const trees: (Element | ShadowRoot)[] = [large];
    for (const tree of trees) {
      for (const element of Array.from(tree.querySelectorAll('*'))) {
        const root = element === host ? inside : element.shadowRoot;
        if (root) trees.push(root);
      }
    }
    const shown = trees.flatMap((tree) => Array.from(tree.querySelectorAll('*'), (node) => node.getAttribute('src') ?? '')
      .concat(tree.textContent ?? '')).concat(drawn.getAttribute('src') ?? '');
    return { written: probe.found([held]), atTheEnd: shown.some((value) => value.includes(held)) };
  }, [way, HELD] as const);
}

/** The one way that leaves its picture there, inside the closed tree. */
const stays: Way = 'in a closed shadow tree filled before the mark, on an element added after it';

for (const way of ways) {
  test(`a held address ${way}, is found, ${way === stays ? 'and is still there' : 'though none is left'}`, async ({ page }) => {
    await start(page);
    expect(await after(page, way)).toEqual({ written: [HELD], atTheEnd: way === stays });
  });
}

for (const way of rightWays) {
  test(`a part that ${way} is not faulted`, async ({ page }) => {
    await start(page);
    expect(await after(page, way)).toEqual({ written: [], atTheEnd: false });
  });
}

// Every order of one change against one taking out and putting back of a node that stood there.
const orders = (['address', 'text', 'child nodes'] as const).flatMap((what) =>
  (['itself', 'nested'] as const).flatMap((where) =>
    (['taken away', 'written and taken back'] as const).flatMap((change) =>
      (['before', 'between', 'after'] as const).flatMap((when) =>
        (['at once', 'apart'] as const).map((go) => ({ what, where, change, when, go }))))));

/** What counts: held content that was there after the mark, or written after it. */
function counts({ change, when, go }: (typeof orders)[number]) {
  // Taken away before the node is back, it was never added again with it.
  if (change === 'taken away') return when === 'after';
  // Written out of the page: the records show it only in the same go, and reporting it is strict on purpose.
  return when !== 'between' || go === 'at once';
}

async function order(page: Page, row: (typeof orders)[number]) {
  return page.evaluate(async ([{ what, where, change, when, go }, held]) => {
    const probe = (window as unknown as { probe: ReturnType<typeof installWriteProbe> }).probe;
    const large = document.querySelector('#large')!;
    const taken = change === 'taken away';
    const image = () => {
      const node = document.createElement('img');
      node.setAttribute('src', held);
      return node;
    };
    // `target` is what changes; `moved` is what is taken out and put back: the target, or a view two levels above it.
    let target: Node;
    if (what === 'address') {
      target = image();
      if (!taken) (target as Element).setAttribute('src', 'b.png');
    } else if (what === 'text') {
      target = document.createTextNode(taken ? held : 'After');
    } else {
      target = document.createElement('div');
      if (taken) target.appendChild(image());
    }
    let moved = target;
    if (where === 'nested') {
      moved = document.createElement('div');
      moved.appendChild(document.createElement('p')).appendChild(target);
    }
    large.appendChild(moved);
    const act = () => {
      if (what === 'address') {
        const node = target as Element;
        if (taken) node.removeAttribute('src');
        else { node.setAttribute('src', held); node.setAttribute('src', 'b.png'); }
      } else if (what === 'text') {
        if (taken) (target as Text).data = '';
        else { (target as Text).data = held; (target as Text).data = 'After'; }
      } else {
        const node = target as Element;
        if (!taken) node.appendChild(image());
        node.replaceChildren();
      }
    };
    // In one go there is no `await` at all: even a settled one lets the observer be told in between.
    const pause = () => new Promise((done) => setTimeout(done, 20));
    const apart = go === 'apart';
    probe.mark();
    if (when === 'before') { act(); if (apart) await pause(); }
    large.removeChild(moved);
    if (apart) await pause();
    if (when === 'between') { act(); if (apart) await pause(); }
    large.appendChild(moved);
    if (when === 'after') { if (apart) await pause(); act(); }
    return probe.found([held]).length > 0;
  }, [row, HELD] as const);
}

for (const row of orders) {
  const name = `${row.what} of ${row.where === 'itself' ? 'the node' : 'a nested node'}, ${row.change} ${row.when} it is back, ${row.go}`;
  test(`order: ${name}: ${counts(row) ? 'found' : 'not found'}`, async ({ page }) => {
    await start(page);
    expect(await order(page, row)).toBe(counts(row));
  });
}

// Orders that no list names: seeded runs of writes, moves and removals. The eager answer, taken right after each step,
// is compared with what the probe works out afterwards from the records.
test('seeded runs of writes, moves and removals: all that was in the page is found, nothing that only stood there', async ({ page }) => {
  await start(page);
  const wrong = await page.evaluate(async () => {
    const probe = (window as unknown as { probe: ReturnType<typeof installWriteProbe> }).probe;
    const large = document.querySelector('#large')!;
    const failures: string[] = [];
    for (let seed = 1; seed <= 400; seed++) {
      let state = seed;
      const pick = (n: number) => { state = (state * 48271) % 2147483647; return state % n; };
      let count = 0;
      const all: string[] = [];
      // `must`: was in the page. `may`: written or added out of the page, which is allowed to be reported.
      const must = new Set<string>();
      const may = new Set<string>();
      const fresh = () => { const value = `[${seed}.${count++}]`; all.push(value); return value; };
      const elements: HTMLElement[] = [];
      const texts: Text[] = [];
      const element = () => {
        const node = document.createElement(pick(2) ? 'div' : 'p');
        node.setAttribute('title', fresh());
        elements.push(node);
        return node;
      };
      const text = () => { const node = document.createTextNode(fresh()); texts.push(node); return node; };
      const top = element();
      for (let i = 0; i < 3; i++) elements[pick(elements.length)].appendChild(element());
      elements[pick(elements.length)].appendChild(text());
      large.replaceChildren(top);
      // The page's own: a link with a picture in the figure. Runs move them out of it, into it and about.
      const figure = document.querySelector('figure')!;
      const own = document.createElement('a');
      own.setAttribute('title', fresh());
      own.appendChild(document.createElement('span')).setAttribute('title', fresh());
      figure.replaceChildren(own);
      elements.push(own, own.firstChild as HTMLElement);
      probe.mark();
      // These two are named as the page's own too. They count as such inside the figure, here as in the probe's `isOwn`.
      const pageOwn = (window as unknown as { pageOwn: Set<Node> }).pageOwn;
      pageOwn.add(own).add(own.firstChild!);
      const isOwn = (node: Node) => pageOwn.has(node) && node !== figure && figure.contains(node);
      const inside = (node: Node) => {
        const values: string[] = [];
        const read = (one: Node) => {
          if (!isOwn(one)) {
            if (one.nodeType === 1) for (const a of Array.from((one as Element).attributes)) values.push(a.value);
            else values.push(one.textContent ?? '');
          }
          one.childNodes.forEach(read);
        };
        read(node);
        return values.filter(Boolean);
      };
      const written = (node: Node, value: string) => { if (!isOwn(node)) (node.isConnected ? must : may).add(value); };
      const done: string[] = [];
      for (let step = 0; step < 12; step++) {
        const kind = pick(9);
        const on = elements[pick(elements.length)];
        if (kind === 0) { const value = fresh(); on.setAttribute(pick(2) ? 'title' : 'data-a', value); written(on, value); }
        else if (kind === 1) on.removeAttribute(pick(2) ? 'title' : 'data-a');
        else if (kind === 2 && texts.length) { const node = texts[pick(texts.length)]; const value = fresh(); node.data = value; written(node, value); }
        else if (kind === 3 && texts.length) texts[pick(texts.length)].data = '';
        else if (kind === 4) on.remove();
        else if (kind === 5) on.replaceChildren();
        else if (kind === 8) await new Promise((next) => setTimeout(next, 0));
        else {
          // Puts a node somewhere: one that is there, one that was taken out, or a new one.
          const node: Node = pick(3) === 0 ? (pick(2) ? element() : text())
            : pick(3) === 0 && texts.length ? texts[pick(texts.length)] : elements[pick(elements.length)];
          const into = pick(3) === 0 ? large : pick(5) === 0 ? figure : on;
          if (node === into || node.contains(into)) continue;
          into.appendChild(node);
          for (const value of inside(node)) written(node, value);
        }
        done.push(`${step}:${kind}`);
      }
      const found = new Set(probe.found(all));
      const missed = [...must].filter((value) => !found.has(value));
      const extra = [...found].filter((value) => !must.has(value) && !may.has(value));
      if (missed.length || extra.length) failures.push(`seed ${seed}: missed ${missed} extra ${extra} steps ${done}`);
    }
    return { count: failures.length, first: failures.slice(0, 3) };
  });
  expect(wrong).toEqual({ count: 0, first: [] });
});
