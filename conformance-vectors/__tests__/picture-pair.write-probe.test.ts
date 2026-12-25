// @vitest-environment happy-dom
/**
 * The part of the write probe that needs no browser: which values count, given the change records.
 * That a browser hands out such records is tried by `tests/interaction/picture-pair-held-write.spec.ts`.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installWriteProbe } from './picture-pair.write-probe.js';

const held = 'private.png';
let queue: unknown[] = [];

function probe(isOwn?: (node: Node) => boolean) {
  vi.stubGlobal('MutationObserver', class {
    observe() {}
    disconnect() {}
    takeRecords() { return queue.splice(0); }
  });
  const made = installWriteProbe(isOwn);
  made.mark();
  return made;
}

const image = (src: string | null) => {
  const node = document.createElement('img');
  if (src !== null) node.setAttribute('src', src);
  return node;
};
const changed = (target: Node, oldValue: string | null) =>
  ({ type: 'attributes', attributeName: 'src', target, oldValue });
const children = (target: Node, addedNodes: Node[], removedNodes: Node[] = []) =>
  ({ type: 'childList', target, addedNodes, removedNodes });

describe('picture pair write probe', () => {
  afterEach(() => { queue = []; document.body.replaceChildren(); vi.unstubAllGlobals(); });

  it('finds an address written on an image that is there and taken back at once', () => {
    const p = probe();
    const node = image('b.png');
    queue.push(changed(node, 'b.png'), changed(node, held));
    expect(p.found([held])).toEqual([held]);
    p.stop();
  });

  it('does not count what stood there before the mark, when it is taken away', () => {
    const node = document.body.appendChild(image(null));
    const p = probe();
    queue.push(changed(node, held), children(document.body, [], [node]));
    expect(p.found([held])).toEqual([]);
    p.stop();
  });

  it.each([null, 'b.png'])('finds a standing image reinserted before its address becomes %s', (src) => {
    const node = document.body.appendChild(image(held));
    const p = probe();
    node.remove();
    document.body.appendChild(node);
    if (src === null) node.removeAttribute('src');
    else node.setAttribute('src', src);
    queue.push(children(document.body, [], [node]), children(document.body, [node]), changed(node, held));
    expect(p.found([held])).toEqual([held]);
    p.stop();
  });

  describe.each([false, true])('removal delivered before reinsertion: %s', (delivered) => {
    it.each(['subtree', 'closed shadow', 'text'])('finds a cleared value in a reinserted %s emptied before delivery', (shape) => {
      const p = probe();
      const host = document.body.appendChild(document.createElement('div'));
      const parent = shape === 'closed shadow' ? host.attachShadow({ mode: 'closed' }) : host;
      const node = parent.appendChild(shape === 'text' ? document.createTextNode(held) : image(held));
      p.mark();
      host.remove();
      queue.push(children(document.body, [], [host]));
      if (delivered) expect(p.found([held])).toEqual([]);
      document.body.appendChild(host);
      if (node instanceof Element) node.removeAttribute('src');
      else node.textContent = '';
      parent.removeChild(node);
      queue.push(children(document.body, [host]),
        shape === 'text' ? { type: 'characterData', target: node, oldValue: held } : changed(node, held),
        children(parent, [], [node]));
      expect(p.found([held])).toEqual([held]);
      p.stop();
    });
  });

  it('does not count an address cleared before removal and reinsertion in the same batch', () => {
    const node = document.body.appendChild(image(held));
    const p = probe();
    node.removeAttribute('src');
    node.remove();
    document.body.appendChild(node);
    queue.push(changed(node, held), children(document.body, [], [node]), children(document.body, [node]));
    expect(p.found([held])).toEqual([]);
    p.stop();
  });

  it('does not count an address cleared in a standing subtree that is only removed', () => {
    const host = document.body.appendChild(document.createElement('div'));
    const node = host.appendChild(image(held));
    const p = probe();
    node.removeAttribute('src');
    host.remove();
    host.replaceChildren();
    queue.push(changed(node, held), children(document.body, [], [host]), children(host, [], [node]));
    expect(p.found([held])).toEqual([]);
    p.stop();
  });

  it('forgets earlier removals when marking again', () => {
    const node = document.body.appendChild(image(held));
    const p = probe();
    node.remove();
    document.body.appendChild(node);
    queue.push(children(document.body, [], [node]), children(document.body, [node]));
    expect(p.found([held])).toEqual([held]);
    p.mark();
    node.removeAttribute('src');
    queue.push(changed(node, held));
    expect(p.found([held])).toEqual([]);
    p.stop();
  });

  it('finds what was in a box that was added and then emptied', () => {
    const p = probe();
    const box = document.createElement('div');
    const node = image(held);
    // The box is empty by the time it is read: only the record of the removal shows the image.
    queue.push(children(document.body, [box]), children(box, [], [node]));
    expect(p.found([held])).toEqual([held]);
    p.stop();
  });

  it('finds what was taken out of something added, in whatever order it was taken apart', () => {
    const p = probe();
    const box = document.createElement('div');
    const paragraph = document.createElement('p');
    const node = image(held);
    // The image is told of before anything says that its paragraph was added.
    queue.push(children(document.body, [box]), children(paragraph, [], [node]), children(box, [], [paragraph]));
    expect(p.found([held])).toEqual([held]);
    p.stop();
  });

  it('counts an added image, and leaves out the page\'s own where the caller says so', () => {
    const node = image(held);
    let own = false;
    const p = probe((one) => own && one === node);
    queue.push(children(document.body, [node]));
    expect(p.found([held])).toEqual([held]);
    p.mark();
    own = true;
    queue.push(children(document.body, [node]));
    expect(p.found([held])).toEqual([]);
    p.stop();
  });
});
