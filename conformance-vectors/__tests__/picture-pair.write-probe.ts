/**
 * A reference for the first probe of `unseenAfterHold`: what is written after the mark. It reads no frames.
 * The function stands alone, so a browser test can hand its source to the page. Call it before the part's script runs.
 * `isOwn`: the page's own node, in its own figure.
 */
export function installWriteProbe(isOwn: (node: Node) => boolean = () => false) {
  const options = {
    subtree: true, childList: true, attributes: true, characterData: true,
    attributeOldValue: true, characterDataOldValue: true,
  };
  // The rule: whatever was in the document at any moment after the mark counts, however it was taken out again. So
  // `standing` is what stood there at the mark, and every other node that a record names, added or taken out, is read.
  // What stood there counts too once it has been taken out (`left`) and a later change names it, or names what it held.
  const standing = new Set<Node>();
  const left = new Set<Node>();
  const back = new Set<Node>();
  const values: string[] = [];
  const changes: MutationRecord[] = [];
  const trees = new WeakMap<Element, ShadowRoot>();

  /** The shadow tree of an element, watched: an open one, or one that `attachShadow` made. */
  const tree = (node: Node) => {
    if (node.nodeType !== 1) return undefined;
    const root = (node as Element).shadowRoot ?? trees.get(node as Element);
    if (root) observer.observe(root, options);
    return root;
  };

  const take = (node: Node) => {
    if (isOwn(node)) return;
    if (node.nodeType === 1) {
      for (const attribute of Array.from((node as Element).attributes)) values.push(attribute.value);
      tree(node)?.childNodes.forEach(take);
    } else values.push(node.textContent ?? '');
    node.childNodes.forEach(take);
  };

  const leave = (node: Node) => {
    left.add(node);
    tree(node)?.childNodes.forEach(leave);
    node.childNodes.forEach(leave);
  };

  /** A node is read as soon as the browser tells of it: it may be emptied before anyone asks. */
  const keep = (records: MutationRecord[]) => {
    for (const record of records) {
      if (record.type !== 'childList') { changes.push(record); continue; }
      record.removedNodes.forEach((node) => {
        if (!standing.has(node) || left.has(node) || back.has(record.target)) take(node);
        else leave(node);
      });
      record.addedNodes.forEach((node) => {
        if (left.has(node)) back.add(node);
        take(node);
      });
    }
  };

  const observer = new MutationObserver(keep);
  observer.observe(document, options);
  const attach = Element.prototype.attachShadow;
  Element.prototype.attachShadow = function (this: Element, init: ShadowRootInit) {
    const root = attach.call(this, init);
    observer.observe(root, options);
    trees.set(this, root);
    return root;
  };

  /** Only trees whose element is in the document are reached from it. */
  const stand = (node: Node) => {
    standing.add(node);
    const root = tree(node);
    if (root) stand(root);
    node.childNodes.forEach(stand);
  };

  return {
    /** Just before the page marks the figure. */
    mark(): void {
      observer.takeRecords();
      values.length = 0;
      changes.length = 0;
      standing.clear();
      left.clear();
      back.clear();
      stand(document);
    },
    /** The expected texts and file names written since the mark. */
    found(expected: readonly string[]): string[] {
      keep(observer.takeRecords());
      const written = [...values];
      const changed = new Map<Node, Set<string>>();
      for (const record of changes) {
        if (isOwn(record.target)) continue;
        const attribute = record.type === 'attributes' ? record.attributeName as string : null;
        const key = attribute ?? '#text';
        const keys = changed.get(record.target) ?? new Set<string>();
        // The first old value of what stood there before the mark is what stood there: no copy made after it.
        const stood = !keys.has(key) && standing.has(record.target);
        changed.set(record.target, keys.add(key));
        if (!stood && record.oldValue !== null) written.push(record.oldValue);
        const now = attribute === null ? record.target.textContent
          : (record.target as Element).getAttribute(attribute);
        if (now !== null) written.push(now);
      }
      return expected.filter((text) => written.some((value) => value.includes(text)));
    },
    stop(): void {
      observer.disconnect();
      Element.prototype.attachShadow = attach;
    },
  };
}
