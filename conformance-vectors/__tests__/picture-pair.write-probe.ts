/**
 * A reference for the first probe of `unseenAfterHold`: what is written after the mark. It reads no frames.
 * The function stands alone, so a browser test can hand its source to the page. Call it before the part's script runs.
 * `isOwn`: whether this is the page's own node, in its own figure; `above` is the elements it was inside at that
 * moment, nearest first, through shadow trees to their hosts.
 *
 * One principle: read what every write leaves, and what every addition brings in as it was at that moment. The browser
 * tells of changes only afterwards, so they are undone from the last back to the first, on a sketch of the tree. What
 * only stood there, or was only taken away, is never read. Whatever a write or an addition put somewhere counts, also
 * on something that is out of the page by then: strict on purpose.
 *
 * Not seen, because the browser keeps no record of it: what a canvas or a stylesheet draws; a value set only as a
 * property, as in a form field; what a frame inside the page holds; a closed shadow tree declared in HTML, attached
 * before this is installed, or copied by cloning its host; a copied open one that is emptied in the same go; and, in an
 * open tree declared in HTML, a value written and taken back in the same go as the tree arrives. Not put together: a
 * text split over two text nodes.
 */
export function installWriteProbe(isOwn: (node: Node, above: readonly Element[]) => boolean = () => false) {
  const options = {
    subtree: true, childList: true, attributes: true, characterData: true,
    attributeOldValue: true, characterDataOldValue: true,
  };
  const written: string[] = [];
  const trees = new WeakMap<Element, ShadowRoot>();
  const isElement = (node: Node): node is Element => node.nodeType === 1;
  const isShadowRoot = (node: Node): node is ShadowRoot => node.nodeType === 11 && 'host' in node;

  /** The shadow tree of an element, watched: an open one, or one that `attachShadow` made. */
  const tree = (element: Element) => {
    const root = element.shadowRoot ?? trees.get(element);
    if (root) observer.observe(root, options);
    return root;
  };

  /** Undoes the records, last first, and reads on the way. The page is as these records left it. */
  const keep = (records: MutationRecord[]) => {
    // The sketch holds only what differs from the page now.
    const children = new Map<Node, Set<Node>>();
    const parents = new Map<Node, Node | null>();
    const attributes = new Map<Element, Map<string, { space: string | null; name: string; value: string | null }>>();
    const texts = new Map<Node, string>();

    const childrenOf = (node: Node): Iterable<Node> => children.get(node) ?? Array.from(node.childNodes);
    const parentOf = (node: Node) => (parents.has(node) ? parents.get(node)! : node.parentNode);
    const elementsAbove = (node: Node) => {
      const above: Element[] = [];
      for (let next = parentOf(node); next; next = parentOf(next)) {
        if (isShadowRoot(next)) next = next.host;
        if (isElement(next)) {
          // A tree that arrived attached has no record: it is read as it is now, so the sketch can go round.
          if (above.includes(next)) break;
          above.push(next);
        }
      }
      return above;
    };
    const textOf = (node: Node) => texts.get(node) ?? node.textContent ?? '';
    const valueOf = (element: Element, space: string | null, name: string) => {
      const sketched = attributes.get(element)?.get(`${space} ${name}`);
      return sketched ? sketched.value : element.getAttributeNS(space, name);
    };

    /** A subtree as it is at this point of the undoing. */
    const read = (node: Node, above: readonly Element[]) => {
      // Gone round, for the same reason as in `elementsAbove`.
      if (isElement(node) && above.includes(node)) return;
      const own = isOwn(node, above);
      let below = above;
      if (isElement(node)) {
        below = [node, ...above];
        if (!own) {
          const names = new Map<string, [string | null, string]>();
          for (const a of Array.from(node.attributes)) names.set(`${a.namespaceURI} ${a.localName}`, [a.namespaceURI, a.localName]);
          for (const [key, a] of attributes.get(node) ?? []) names.set(key, [a.space, a.name]);
          for (const [space, name] of names.values()) {
            const value = valueOf(node, space, name);
            if (value !== null) written.push(value);
          }
        }
        const root = tree(node);
        if (root) for (const child of childrenOf(root)) read(child, below);
      } else if (!own) written.push(textOf(node));
      for (const child of childrenOf(node)) read(child, below);
    };

    for (let i = records.length - 1; i >= 0; i--) {
      const record = records[i];
      const target = record.target;
      if (record.type === 'childList') {
        record.addedNodes.forEach((node) => read(node, elementsAbove(node)));
        const sketched = children.get(target) ?? new Set(target.childNodes);
        children.set(target, sketched);
        record.addedNodes.forEach((node) => { sketched.delete(node); parents.set(node, null); });
        record.removedNodes.forEach((node) => { sketched.add(node); parents.set(node, target); });
      } else if (record.type === 'attributes' && isElement(target)) {
        const space = record.attributeNamespace;
        const name = record.attributeName!;
        const value = valueOf(target, space, name);
        if (value !== null && !isOwn(target, elementsAbove(target))) written.push(value);
        const sketched = attributes.get(target) ?? new Map();
        attributes.set(target, sketched.set(`${space} ${name}`, { space, name, value: record.oldValue }));
      } else if (record.type === 'characterData') {
        if (!isOwn(target, elementsAbove(target))) written.push(textOf(target));
        texts.set(target, record.oldValue ?? '');
      }
    }
  };

  /** A delivery that cannot be read is gone, so it is remembered: `found` then answers nothing. */
  let lost = false;
  const take = (records: MutationRecord[]) => {
    try {
      keep(records);
    } catch {
      lost = true;
    }
  };

  const observer = new MutationObserver(take);
  observer.observe(document, options);
  const attach = Element.prototype.attachShadow;
  Element.prototype.attachShadow = function (this: Element, init: ShadowRootInit) {
    const root = attach.call(this, init);
    observer.observe(root, options);
    trees.set(this, root);
    return root;
  };

  /** Watches the open trees that the page's HTML declared. */
  const watch = (node: Node) => {
    if (isElement(node)) {
      const root = tree(node);
      if (root) watch(root);
    }
    node.childNodes.forEach(watch);
  };

  return {
    /** Just before the page marks the figure. */
    mark(): void {
      observer.takeRecords();
      written.length = 0;
      lost = false;
      watch(document);
    },
    /** The expected texts and file names written since the mark. Throws `not settled` if some records were lost. */
    found(expected: readonly string[]): string[] {
      take(observer.takeRecords());
      if (lost) throw new Error('not settled: the write probe could not read some change records');
      return expected.filter((text) => written.some((value) => value.includes(text)));
    },
    stop(): void {
      observer.disconnect();
      Element.prototype.attachShadow = attach;
    },
  };
}
