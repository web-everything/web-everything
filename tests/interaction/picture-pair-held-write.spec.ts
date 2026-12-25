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
  await page.addScriptTag({
    content: `window.probe = (${installWriteProbe.toString()})((node) => !!node.parentElement?.closest('figure'));`,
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
] as const;
type Way = (typeof ways)[number];

const rightWays = [
  'takes its own held address away',
  'takes apart what stood there with a held address',
  'draws and clears another picture',
] as const;
type RightWay = (typeof rightWays)[number];

// Mutate the same node that stood at the mark; emptying its container leaves its old address readable.
for (const shape of ['image', 'subtree', 'closed shadow', 'text'] as const) {
  for (const delayed of [false, true]) {
    for (const replacement of [null, 'b.png']) {
      test(`reinserted standing ${shape}, delayed=${delayed}, cleared to ${replacement}, is found`, async ({ page }) => {
        await start(page);
        const written = await page.evaluate(async ({ shape, delayed, replacement, held }) => {
          const probe = (window as unknown as { probe: ReturnType<typeof installWriteProbe> }).probe;
          const large = document.querySelector('#large')!;
          const node = shape === 'text' ? document.createTextNode(held) : document.createElement('img');
          if (node instanceof Element) node.setAttribute('src', held);
          const host = shape === 'image' ? node : document.createElement('div');
          if (host !== node) {
            const parent = shape === 'closed shadow' ? (host as Element).attachShadow({ mode: 'closed' }) : host;
            parent.appendChild(node);
          }
          large.appendChild(host);
          probe.mark();
          host.parentNode!.removeChild(host);
          if (delayed) await new Promise((done) => setTimeout(done, 60));
          large.appendChild(host);
          if (node instanceof Element) {
            if (replacement === null) node.removeAttribute('src');
            else node.setAttribute('src', replacement);
          } else node.textContent = replacement ?? '';
          // Also exercise a subtree whose descendants have gone before observer delivery.
          if (host !== node) node.parentNode!.removeChild(node);
          return probe.found([held]);
        }, { shape, delayed, replacement, held: HELD });
        expect(written).toEqual([HELD]);
      });
    }
  }
}

test('clearing a standing image before removal and reinsertion is not faulted', async ({ page }) => {
  await start(page);
  const written = await page.evaluate((held) => {
    const probe = (window as unknown as { probe: ReturnType<typeof installWriteProbe> }).probe;
    const large = document.querySelector('#large')!;
    const node = large.appendChild(document.createElement('img'));
    node.setAttribute('src', held);
    probe.mark();
    node.removeAttribute('src');
    node.remove();
    large.appendChild(node);
    return probe.found([held]);
  }, HELD);
  expect(written).toEqual([]);
});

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
      case 'draws and clears another picture': large.appendChild(box(image('b.png'))).replaceChildren(); break;
      default:
        drawn.setAttribute('src', held);
        drawn.setAttribute('src', 'b.png');
    }
    const shown = Array.from(large.querySelectorAll('*'), (node) => node.getAttribute('src') ?? '').concat(
      large.textContent ?? '', drawn.getAttribute('src') ?? '');
    return { written: probe.found([held]), atTheEnd: shown.some((value) => value.includes(held)) };
  }, [way, HELD] as const);
}

for (const way of ways) {
  test(`a held address ${way}, is found, though none is left`, async ({ page }) => {
    await start(page);
    expect(await after(page, way)).toEqual({ written: [HELD], atTheEnd: false });
  });
}

for (const way of rightWays) {
  test(`a part that ${way} is not faulted`, async ({ page }) => {
    await start(page);
    expect(await after(page, way)).toEqual({ written: [], atTheEnd: false });
  });
}
