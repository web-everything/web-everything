// @vitest-environment happy-dom
/**
 * The part of the write probe that needs no browser: which values count, given the change records.
 * That a browser hands out such records is tried by `tests/interaction/picture-pair-held-write.spec.ts`.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installWriteProbe } from './picture-pair.write-probe.js';

const held = 'private.png';
let queue: unknown[] = [];
/** Hands the queue to the observer's callback, as a browser does between two tasks. */
let deliver = () => {};

function probe(isOwn?: (node: Node, above: readonly Element[]) => boolean) {
  vi.stubGlobal('MutationObserver', class {
    constructor(callback: (records: unknown[]) => void) { deliver = () => callback(queue.splice(0)); }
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
  ({ type: 'attributes', attributeName: 'src', attributeNamespace: null, target, oldValue });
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
    const node = image(null);
    const p = probe();
    queue.push(changed(node, held), children(document.body, [], [node]));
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

  it('reads an addition as it was then: an address cleared after the view is back counts, cleared before it does not', () => {
    const view = document.createElement('div');
    const node = view.appendChild(image(null));
    const out = children(document.body, [], [view]);
    const back = children(document.body, [view]);
    const p = probe();
    queue.push(out, back, changed(node, held));
    expect(p.found([held])).toEqual([held]);
    p.mark();
    queue.push(out, changed(node, held), back);
    expect(p.found([held])).toEqual([]);
    p.stop();
  });

  it.each([null, '', 'b.png'])('finds a standing image reinserted before its address becomes %j', (replacement) => {
    const node = document.body.appendChild(image(held));
    const p = probe();
    node.remove();
    queue.push(children(document.body, [], [node]));
    document.body.appendChild(node);
    queue.push(children(document.body, [node]));
    if (replacement === null) node.removeAttribute('src');
    else node.setAttribute('src', replacement);
    queue.push(changed(node, held));
    expect(p.found([held])).toEqual([held]);
    p.stop();
  });

  it('finds a standing image reinserted and cleared after its removal was delivered', () => {
    const node = document.body.appendChild(image(held));
    const p = probe();
    node.remove();
    queue.push(children(document.body, [], [node]));
    deliver();
    expect(p.found([held])).toEqual([]);
    document.body.appendChild(node);
    node.removeAttribute('src');
    queue.push(children(document.body, [node]), changed(node, held));
    deliver();
    expect(p.found([held])).toEqual([held]);
    p.stop();
  });

  it('keeps the other records of a delivery that has a change on the document itself', () => {
    const p = probe((_node, above) => above.some((element) => element.localName === 'figure'));
    const node = image('b.png');
    const comment = document.appendChild(document.createComment('x'));
    queue.push(changed(node, 'b.png'), changed(node, held), children(document, [comment]));
    expect(p.found([held])).toEqual([held]);
    comment.remove();
    p.stop();
  });

  it('tells `isOwn` what the node was inside at that moment, not what it is inside at the end', () => {
    const p = probe((_node, above) => above.some((element) => element.localName === 'figure'));
    const figure = document.body.appendChild(document.createElement('figure'));
    const large = document.body.appendChild(document.createElement('div'));
    const box = document.createElement('div');
    box.appendChild(image(held));
    // Added to the part, and moved into the figure in the same go.
    figure.appendChild(box);
    queue.push(children(large, [box]), children(large, [], [box]), children(figure, [box]));
    expect(p.found([held])).toEqual([held]);
    p.stop();
  });

  it('ends, and keeps the other records, when a tree that arrived attached makes the sketch go round', () => {
    const p = probe();
    const large = document.body.appendChild(document.createElement('div'));
    const outer = large.appendChild(document.createElement('div'));
    const view = outer.appendChild(document.createElement('div'));
    const host = document.createElement('div');
    const root = host.attachShadow({ mode: 'open' });
    // The host goes into the view, the view out of the outer one, and the outer one into the host's tree.
    view.appendChild(host);
    large.appendChild(view);
    root.appendChild(outer);
    const node = image('b.png');
    queue.push(changed(node, 'b.png'), changed(node, held), children(view, [host]),
      children(outer, [], [view]), children(large, [view]), children(large, [], [outer]));
    expect(p.found([held])).toEqual([held]);
    p.stop();
  });

  it('answers `not settled`, and repeats nothing of the failure, when records could not be read', () => {
    // Made-up values: in quotes with blanks, a lowercase name, over several lines, cut short.
    const failure = 'token = "made up value" api_key=madeup\nfirst line\nsecond line password="cut sho';
    let fail = true;
    const p = probe(() => { if (fail) throw new Error(failure); return false; });
    queue.push(children(document.body, [image(held)]));
    deliver();
    fail = false;
    expect(() => p.found([held])).toThrowError(/^not settled: the write probe could not read some change records$/);
    p.mark();
    expect(p.found([held])).toEqual([]);
    p.stop();
  });

  it('keeps an attribute of no namespace apart from one of a namespace named `null`', () => {
    const p = probe();
    const node = image(held);
    node.setAttributeNS('null', 'x:src', 'c.png');
    // The address was written first, then the other attribute: undoing that one must not change what was written.
    queue.push(changed(node, 'b.png'), { ...changed(node, 'b.png'), attributeNamespace: 'null' });
    expect(p.found([held])).toEqual([held]);
    p.stop();
  });

  it.each([[0, 1], [1, 0]])('leaves `attachShadow` as it was once all probes are stopped: %i first', (first, last) => {
    const before = Element.prototype.attachShadow;
    const probes = [probe(), probe()];
    const wrapped = Element.prototype.attachShadow;
    expect(wrapped).not.toBe(before);
    probes[first].stop();
    expect(Element.prototype.attachShadow).toBe(wrapped);
    probes[last].stop();
    expect(Element.prototype.attachShadow).toBe(before);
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
