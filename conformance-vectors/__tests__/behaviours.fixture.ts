/**
 * A logic model of behaviours on a page. It draws nothing: it works out, from the steps of a case, what a driver would
 * read from a build that keeps the rules, or from one with a single fault. Every case takes the one path below, and
 * every fault is at work in every case.
 *
 * A right build may do its work when the script waits (`batched`) or at every single change (`eager`), and it may tell a
 * change made while an element is away only when the element is back (`late`); all three must pass.
 */
import type { ConformanceVector } from '../schema.js';

export const samples = [
  // BH-1
  'makes a new object at each change', 'makes one object for all elements of a name',
  'gives an element one behaviour only',
  // BH-2
  'misses what was there before the definition', 'misses what comes after the definition',
  'does not look inside an element that comes', 'does not notice an attribute set later',
  'looks only at the children of the page',
  // BH-3
  'reads the value from the first time', 'cannot read its element while it is away',
  'gives no element in the first call', 'gives no name',
  // BH-4
  'never disconnects when an element leaves', 'disconnects the element taken out but nothing inside it', 'does not connect again', 'connects an element that is not in the page',
  'connects again at each change', 'connects before it tells the first value', 'hears only the leaving of one go',
  // BH-5
  'makes a new object when an element returns', 'makes a new object at a move',
  'forgets what the object kept at a move', 'leaves a moved behaviour disconnected',
  'leaves a behaviour disconnected after move before', 'keeps the object when the attribute is set again',
  'sees only whether the attribute is there when it does its work',
  // BH-6
  'tells no first value', 'tells the value as the old one at the start', 'tells no change',
  'tells only the first change', 'swaps old and new', 'tells an empty value as null',
  'tells nothing that changed while away', 'tells a change made while away after connected',
  'tells a change made while away twice', 'tells the value before the last as the old one',
  'tells one go with its first value',
  // BH-7
  'tells nothing at a removal', 'disconnects twice at a removal', 'keeps calling a removed behaviour',
  'tells of a removal after it disconnected',
  // BH-8
  'does its work at the next frame', 'makes objects only at the next frame', 'disconnects only at the next frame',
  // BH-9
  'skips the others on an element that comes when a constructor throws',
  'stops all work after a throw', 'skips the others on an element after a throw', 'swallows what a behaviour throws',
  'reports a throw twice', 'tries a failed constructor again', 'calls a behaviour whose constructor threw',
  'stops calling a behaviour that threw', 'skips the next attribute when one is removed',
  'does not see what a behaviour adds', 'does not notice that a behaviour took its element out',
  // BH-10
  'takes a name with neither hyphen nor colon', 'takes capital letters', 'takes an empty name', 'refuses a colon',
  'replaces a name given twice', 'takes a class under a second name', 'throws one kind of error for every refusal',
  'takes no definition after a refusal', 'refuses a class where a loader stands',
  // BH-11
  'loads at the definition', 'loads for a name on an element that is away', 'loads once for each element',
  'gives what was loaded to the first element only', 'misses an element that comes after the load',
  'tries a failed load again', 'tells nothing of a failed load', 'tells of a failed load at each element',
  'starts a loaded behaviour a frame late', 'stops the neighbours at a failed load', 'lets a late loader take the place of a class',
  'gives the name to a late answer and keeps the objects', 'asks only for what is in the page when the loader is given',
  'gives what was loaded only to the elements that were there when it asked',
  'gives up a name when a late load fails though a class has taken its place',
] as const;
export type Sample = (typeof samples)[number];
export type Build = 'batched' | 'eager' | 'late';

type Pair = [string, string];
type Element = { element: string; attributes?: Pair[]; children?: Element[] };
type Act = { throws?: true; set?: Pair; remove?: string; takeOut?: true };
type Behaviour = Partial<Record<string, Act[]>>;
type Step = {
  do: string; page?: Element; away?: Element[]; behaviours?: Record<string, Behaviour>; name?: string; as?: string;
  given?: string; with?: string; ends?: string; element?: string; into?: string; value?: string; steps?: Step[];
};
type Node = { element: string; attributes: Pair[]; children: Node[]; parent: Node | null };
type Entry = { loader: boolean; as: string; asked: Set<string>; failed: boolean };
type Obj = {
  as: string; node: Node; name: string; first: string; told: string | null; changes: number; connected: boolean;
  was: boolean; dead: boolean; stuck: boolean; removed: boolean; forgot: boolean; held: boolean; again: boolean; cut: boolean;
};
type Call = {
  obj: Obj; cb: 'changed' | 'connected' | 'disconnected'; before?: string | null; after?: string | null;
  reads: (string | null)[] | null; go: number; kept: boolean;
};

export function runVector(vector: ConformanceVector, sample?: Sample, build: Build = 'batched'): Record<string, unknown> {
  const is = (words: Sample) => sample === words;
  const nodes = new Map<string, Node>();
  const registry = new Map<string, Entry>();
  const objects: Obj[] = [];
  const calls: Call[] = [];
  const behaviours: Record<string, Behaviour> = {};
  const made: Record<string, number> = {};
  const reported: Record<string, number> = {};
  const asked: Record<string, number> = {};
  const told: Record<string, number> = {};
  const threw: (string | null)[] = [];
  const ignored = new Set<string>();
  const history = new Map<string, string[]>();
  let root: Node = { element: 'page', attributes: [], children: [], parent: null };
  let stopped = false;
  let broken = false;
  let coming = false;
  const nextFrame = new Set<string>();
  let goNow = 0;
  let inGo = false;
  /** The names whose attribute stood in the page when their loader was given, and the elements there at each asking. */
  const thereAtDefinition = new Set<string>();
  const thereAtAsking = new Map<string, Node[]>();

  const key = (node: Node, name: string) => `${node.element}|${name}`;
  const valueOf = (node: Node, name: string) => node.attributes.find((pair) => pair[0] === name)?.[1];
  const inPage = (node: Node): boolean => node === root || (node.parent !== null && inPage(node.parent));
  const subtree = (node: Node): Node[] => [node, ...node.children.flatMap(subtree)];
  const depth = (node: Node): number => (node.parent ? depth(node.parent) + 1 : 0);
  const found = (element: string): Node => {
    const node = nodes.get(element);
    if (!node) throw new Error(`no element ${element}`);
    return node;
  };
  const read = (given: Element, parent: Node | null): Node => {
    const node: Node = { element: given.element, attributes: (given.attributes ?? []).map(([n, v]) => [n, v]), children: [], parent };
    nodes.set(node.element, node);
    node.children = (given.children ?? []).map((child) => read(child, node));
    return node;
  };
  const objectOf = (node: Node, name: string) => objects.find((o) => o.node === node && o.name === name && !o.removed);
  const forget = (obj: Obj) => { objects.splice(objects.indexOf(obj), 1); };

  const put = (node: Node, name: string, value: string) => {
    const pair = node.attributes.find((one) => one[0] === name);
    history.set(key(node, name), [...(history.get(key(node, name)) ?? []), value]);
    if (pair) pair[1] = value; else node.attributes.push([name, value]);
  };
  const cut = (node: Node, name: string) => {
    // A removal ends the object, also when the attribute is set again before the build does its work.
    for (const obj of objects) if (obj.node === node && obj.name === name) obj.cut = true;
    node.attributes = node.attributes.filter((pair) => pair[0] !== name);
    history.delete(key(node, name));
  };
  const unhook = (node: Node) => {
    if (node.parent) node.parent.children = node.parent.children.filter((child) => child !== node);
    node.parent = null;
  };
  const hook = (node: Node, into: Node) => { node.parent = into; into.children.push(node); };

  const report = (obj: Obj) => {
    if (is('stops all work after a throw')) stopped = true;
    if (is('skips the others on an element after a throw')) {
      for (const [name] of obj.node.attributes) if (name !== obj.name) ignored.add(key(obj.node, name));
    }
    if (is('stops calling a behaviour that threw')) obj.dead = true;
    if (is('swallows what a behaviour throws')) return;
    reported[obj.as] = (reported[obj.as] ?? 0) + (is('reports a throw twice') ? 2 : 1);
  };

  const act = (obj: Obj, callback: string): boolean => {
    for (const one of behaviours[obj.as]?.[callback] ?? []) {
      if (one.set) {
        const [name, value] = one.set;
        if (is('does not see what a behaviour adds') && valueOf(obj.node, name) === undefined) ignored.add(key(obj.node, name));
        put(obj.node, name, value);
      }
      if (one.remove !== undefined) cut(obj.node, one.remove);
      if (one.takeOut) {
        if (is('does not notice that a behaviour took its element out')) {
          for (const other of objects) if (other.node === obj.node) other.held = true;
        }
        unhook(obj.node);
      }
      if (one.throws) { report(obj); return false; }
    }
    return true;
  };

  const call = (obj: Obj, cb: Call['cb'], before?: string | null, after?: string | null, gone = false) => {
    const value = is('reads the value from the first time') ? obj.first : valueOf(obj.node, obj.name) ?? null;
    let element: string | null = obj.node.element;
    if (is('cannot read its element while it is away') && !inPage(obj.node)) element = null;
    if (is('gives no element in the first call') && !calls.some((c) => c.obj === obj)) element = null;
    const name = is('gives no name') ? null : obj.name;
    const blank = (one?: string | null) => (is('tells an empty value as null') && one === '' ? null : one);
    calls.push({
      obj, cb, before: blank(before), after: blank(after), reads: gone ? null : [element, name, value], go: goNow,
      kept: !obj.forgot,
    });
    const first = cb === 'changed' && before === null;
    act(obj, cb === 'changed' ? (first ? 'changed-first' : 'changed-later') : cb);
  };

  const connect = (obj: Obj) => {
    if (obj.connected || obj.stuck || obj.dead || (obj.was && is('does not connect again'))) return false;
    if (!inPage(obj.node) && !is('connects an element that is not in the page')) return false;
    if (!obj.removed && valueOf(obj.node, obj.name) === undefined) return false;
    obj.connected = true;
    obj.was = true;
    call(obj, 'connected');
    return true;
  };

  const disconnect = (obj: Obj, gone: boolean) => {
    if (!obj.connected || obj.held || obj.dead) return false;
    obj.connected = false;
    call(obj, 'disconnected', undefined, undefined, gone);
    return true;
  };

  const tell = (obj: Obj, value: string) => {
    const seen = history.get(key(obj.node, obj.name)) ?? [];
    let before = obj.told;
    let after = value;
    if (is('tells the value before the last as the old one') && seen.length > 1) before = seen[seen.length - 2] ?? before;
    if (is('tells one go with its first value')) after = seen[0] ?? value;
    obj.told = value;
    history.delete(key(obj.node, obj.name));
    obj.changes += 1;
    if (is('tells no change') || (is('tells only the first change') && obj.changes > 1)) return;
    if (is('tells nothing that changed while away') && !inPage(obj.node)) return;
    if (is('swaps old and new')) call(obj, 'changed', after, before);
    else call(obj, 'changed', before, after);
    if (is('tells a change made while away twice') && !inPage(obj.node)) obj.again = true;
    if (is('connects again at each change') && obj.connected) call(obj, 'connected');
  };

  const create = (node: Node, name: string, entry: Entry, atFrame: boolean): boolean => {
    if (is('makes objects only at the next frame') && !atFrame) return false;
    if (is('makes one object for all elements of a name') && objects.some((o) => o.name === name)) return false;
    if (is('gives an element one behaviour only') && objects.some((o) => o.node === node)) return false;
    const value = valueOf(node, name);
    if (value === undefined) return false;
    const obj: Obj = {
      as: entry.as, node, name, first: value, told: null, changes: 0, connected: false, was: false, dead: false,
      stuck: false, removed: false, forgot: false, held: false, again: false, cut: false,
    };
    objects.push(obj);
    history.delete(key(node, name));
    made[obj.as] = (made[obj.as] ?? 0) + 1;
    if (!act(obj, 'construction')) {
      if (coming && is('skips the others on an element that comes when a constructor throws')) {
        for (const [other] of node.attributes) if (other !== name) ignored.add(key(node, other));
      }
      if (!is('calls a behaviour whose constructor threw')) { obj.dead = true; return true; }
    }
    obj.told = value;
    if (is('connects before it tells the first value')) connect(obj);
    if (!is('tells no first value')) {
      call(obj, 'changed', is('tells the value as the old one at the start') ? value : null, value);
    }
    connect(obj);
    return true;
  };

  const update = (obj: Obj, atFrame: boolean): boolean => {
    if (obj.dead) return false;
    let did = false;
    const value = obj.removed ? undefined : valueOf(obj.node, obj.name);
    const away = !inPage(obj.node);
    const held = (is('tells a change made while away after connected') || build === 'late') && away;
    if (value !== undefined && value !== obj.told && !held) {
      if (is('makes a new object at each change')) {
        forget(obj);
        return true;
      }
      if (is('tells a change made while away after connected') && !obj.connected) connect(obj);
      tell(obj, value);
      did = true;
    }
    if (!inPage(obj.node)) {
      if (is('never disconnects when an element leaves') || (is('disconnects only at the next frame') && !atFrame)) return did;
      if (obj.connected && is('connects an element that is not in the page') && !obj.was) return did;
      if (!is('connects an element that is not in the page')) did = disconnect(obj, false) || did;
      return did;
    }
    if (connect(obj)) {
      did = true;
      if (obj.again) { obj.again = false; call(obj, 'changed', obj.told, obj.told); }
    }
    return did;
  };

  const removals = (atFrame: boolean): boolean => {
    let did = false;
    for (const obj of [...objects]) {
      const final = is('sees only whether the attribute is there when it does its work')
        || is('keeps the object when the attribute is set again');
      if (obj.removed || (valueOf(obj.node, obj.name) !== undefined && (final || !obj.cut))) continue;
      if (is('disconnects only at the next frame') && !atFrame) continue;
      if (is('keeps the object when the attribute is set again')) {
        did = disconnect(obj, true) || did;
        continue;
      }
      did = true;
      if (is('tells nothing at a removal')) { forget(obj); continue; }
      const told = obj.told;
      disconnect(obj, true);
      if (is('disconnects twice at a removal')) call(obj, 'disconnected', undefined, undefined, true);
      if (is('tells of a removal after it disconnected') && inPage(obj.node)) call(obj, 'changed', told, null, true);
      if (is('keeps calling a removed behaviour')) obj.removed = true;
      else forget(obj);
    }
    return did;
  };

  const ask = (node: Node, name: string, entry: Entry) => {
    const who = is('loads once for each element') ? node.element : '';
    if (entry.failed || entry.asked.has(who)) return false;
    if (is('asks only for what is in the page when the loader is given') && !thereAtDefinition.has(name)) return false;
    entry.asked.add(who);
    thereAtAsking.set(name, subtree(root).filter((one) => valueOf(one, name) !== undefined));
    asked[name] = (asked[name] ?? 0) + 1;
    return true;
  };

  const visit = (node: Node, name: string, atFrame: boolean): boolean => {
    const entry = registry.get(name);
    if (!entry || ignored.has(key(node, name)) || nextFrame.has(name)) return false;
    if (entry.loader) return ask(node, name, entry);
    const obj = objectOf(node, name);
    if (obj) return update(obj, atFrame);
    return create(node, name, entry, atFrame);
  };

  /** The work of a build: everything that the page and the definitions ask for, until nothing more changes. */
  const work = (atFrame = false) => {
    if (is('does its work at the next frame') && !atFrame) return;
    for (let round = 0; round < 20 && !stopped; round += 1) {
      let did = removals(atFrame);
      const shown = subtree(root);
      if (is('connects an element that is not in the page')) {
        shown.push(...[...nodes.values()].filter((node) => !node.parent && node !== root).flatMap(subtree));
      }
      for (const node of shown) {
        const names = node.attributes.map((pair) => pair[0]);
        for (let i = 0; i < names.length && !stopped; i += 1) {
          const before = node.attributes.length;
          did = visit(node, names[i] ?? '', atFrame) || did;
          if (is('skips the next attribute when one is removed') && node.attributes.length < before) {
            ignored.add(key(node, names[i + 1] ?? ''));
          }
        }
      }
      for (const obj of [...objects]) {
        // Objects that no attribute of a shown element leads to: their element is away, or their attribute is gone.
        if (!stopped && (obj.removed || !shown.includes(obj.node))) did = update(obj, atFrame) || did;
      }
      if (!did) return;
    }
  };

  const changedPage = () => { if (build === 'eager') work(); };

  const define = (step: Step) => {
    const name = step.name ?? '';
    const as = step.as ?? '';
    const loader = step.given === 'loader';
    const old = registry.get(name);
    let refusal: string | null = null;
    const noMark = !name.includes('-') && !name.includes(':');
    if (name === '' ? !is('takes an empty name') : noMark && !is('takes a name with neither hyphen nor colon')) {
      refusal = 'SyntaxError';
    }
    if (name.toLowerCase() !== name && !is('takes capital letters')) refusal = 'SyntaxError';
    if (name.includes(':') && is('refuses a colon')) refusal = 'SyntaxError';
    const replaces = old && old.loader && !loader && !is('refuses a class where a loader stands');
    if (!refusal && old && !replaces && !is('replaces a name given twice')) refusal = 'NotSupportedError';
    const classTaken = [...registry].some(([other, entry]) => other !== name && entry.as === as);
    if (!refusal && classTaken && !is('takes a class under a second name')) refusal = 'NotSupportedError';
    if (broken) refusal = 'NotSupportedError';
    if (refusal) {
      if (is('takes no definition after a refusal')) broken = true;
      threw.push(is('throws one kind of error for every refusal') ? 'TypeError' : refusal);
      return;
    }
    threw.push(null);
    const entry: Entry = { loader, as, asked: old?.asked ?? new Set(), failed: false };
    registry.set(name, entry);
    if (loader && subtree(root).some((node) => valueOf(node, name) !== undefined)) thereAtDefinition.add(name);
    if (is('misses what was there before the definition')) {
      for (const node of subtree(root)) if (valueOf(node, name) !== undefined) ignored.add(key(node, name));
    }
    if (is('looks only at the children of the page')) {
      for (const node of subtree(root)) if (depth(node) > 1 && valueOf(node, name) !== undefined) ignored.add(key(node, name));
    }
    if (loader && is('loads at the definition')) ask(root, name, entry);
    if (loader && is('loads for a name on an element that is away')) {
      for (const node of nodes.values()) if (valueOf(node, name) !== undefined) ask(node, name, entry);
    }
  };

  const answer = (step: Step) => {
    const name = step.name ?? '';
    const entry = registry.get(name);
    const late = is('lets a late loader take the place of a class');
    const stale = is('gives the name to a late answer and keeps the objects');
    if (entry && !entry.loader && step.with === 'failure' && is('gives up a name when a late load fails though a class has taken its place')) {
      registry.delete(name);
      return;
    }
    if (!entry || (!entry.loader && !late && !stale)) return;
    // A loader that was never asked has nothing to answer.
    if (is('asks only for what is in the page when the loader is given') && entry.asked.size === 0) return;
    if (step.with === 'failure') {
      entry.failed = true;
      if (!is('tells nothing of a failed load')) {
        const carriers = subtree(root).filter((node) => valueOf(node, name) !== undefined);
        told[name] = is('tells of a failed load at each element') ? carriers.length : 1;
        if (is('stops the neighbours at a failed load')) {
          for (const obj of objects) if (carriers.includes(obj.node)) obj.dead = true;
        }
      }
      return;
    }
    const loaded = loaders.get(name) ?? entry.as;
    if (late && !entry.loader) {
      for (const obj of [...objects]) if (obj.name === name) forget(obj);
    }
    registry.set(name, { loader: false, as: loaded, asked: entry.asked, failed: false });
    const carriers = subtree(root).filter((node) => valueOf(node, name) !== undefined);
    if (is('gives what was loaded only to the elements that were there when it asked')) {
      for (const node of carriers) if (!thereAtAsking.get(name)?.includes(node)) ignored.add(key(node, name));
    }
    if (is('gives what was loaded to the first element only')) {
      for (const node of carriers.slice(1)) ignored.add(key(node, name));
    }
    if (is('misses an element that comes after the load')) {
      for (const node of nodes.values()) if (!inPage(node)) ignored.add(key(node, name));
    }
  };
  /** What each loader gives when it answers. */
  const loaders = new Map<string, string>();

  const failedAgain = (name: string) => {
    if (registry.get(name)?.failed && is('tries a failed load again')) asked[name] = (asked[name] ?? 0) + 1;
  };
  const retry = (node: Node) => {
    if (!is('tries a failed constructor again')) return;
    for (const obj of [...objects]) if (obj.node === node && obj.dead) forget(obj);
  };

  const apply = (step: Step) => {
    const name = step.name ?? '';
    if (step.do === 'page') {
      Object.assign(behaviours, step.behaviours);
      root = read(step.page as Element, null);
      for (const given of step.away ?? []) read(given, null);
    } else if (step.do === 'define') {
      if (step.given === 'loader') loaders.set(name, step.as ?? '');
      define(step);
      changedPage();
    } else if (step.do === 'answer') {
      answer(step);
      // Without a frame in the step, a build that starts at the next frame has not started when the keys are read.
      if (step.ends === 'next-task' && is('starts a loaded behaviour a frame late')) nextFrame.add(name);
      work(step.ends !== 'next-task');
    } else if (step.do === 'wait') {
      work();
      coming = false;
    } else if (step.do === 'go') {
      goNow += 1;
      inGo = true;
      for (const inner of step.steps ?? []) apply(inner);
      inGo = false;
    } else if (step.do === 'set-attribute') {
      const node = found(step.element ?? '');
      if (is('does not notice an attribute set later') && valueOf(node, name) === undefined) ignored.add(key(node, name));
      put(node, name, step.value ?? '');
      failedAgain(name);
      retry(node);
      changedPage();
    } else if (step.do === 'remove-attribute') {
      cut(found(step.element ?? ''), name);
      changedPage();
    } else if (step.do === 'take-out') {
      const node = found(step.element ?? '');
      unhook(node);
      if (is('disconnects the element taken out but nothing inside it')) {
        for (const obj of objects) if (obj.node !== node && subtree(node).includes(obj.node)) obj.held = true;
      }
      if (inGo && is('hears only the leaving of one go')) {
        for (const obj of objects.filter((o) => subtree(node).includes(o.node))) { disconnect(obj, false); obj.stuck = true; }
      }
      changedPage();
    } else if (step.do === 'insert' || step.do === 'put-back') {
      const node = found(step.element ?? '');
      hook(node, found(step.into ?? 'page'));
      if (step.do === 'insert') {
        const skipped = is('misses what comes after the definition') ? subtree(node)
          : is('does not look inside an element that comes') ? subtree(node).slice(1) : [];
        for (const one of skipped) for (const [attribute] of one.attributes) ignored.add(key(one, attribute));
        for (const one of subtree(node)) for (const [attribute] of one.attributes) failedAgain(attribute);
      } else {
        for (const one of subtree(node)) retry(one);
        if (is('makes a new object when an element returns')) {
          for (const obj of [...objects]) if (subtree(node).includes(obj.node)) forget(obj);
        }
      }
      coming = step.do === 'insert';
      changedPage();
    } else if (step.do === 'move' || step.do === 'move-before') {
      const node = found(step.element ?? '');
      const mine = objects.filter((o) => subtree(node).includes(o.node));
      unhook(node);
      changedPage();
      if (is('makes a new object at a move')) for (const obj of mine) forget(obj);
      if (is('forgets what the object kept at a move')) for (const obj of mine) obj.forgot = true;
      if (is('leaves a moved behaviour disconnected')
        || (step.do === 'move-before' && is('leaves a behaviour disconnected after move before'))) {
        for (const obj of mine) { disconnect(obj, false); obj.stuck = true; }
      }
      hook(node, found(step.into ?? 'page'));
      changedPage();
    } else {
      throw new Error(`unknown step ${step.do}`);
    }
  };

  for (const step of vector.steps) apply(step as Step);

  // Objects are named by what they are for, and counted in the order of their first call.
  const names = new Map<Obj, string>();
  const counts = new Map<string, number>();
  for (const one of calls) {
    if (names.has(one.obj)) continue;
    const base = `${one.obj.as}@${one.reads?.[0] ?? 'none'}`;
    counts.set(base, (counts.get(base) ?? 0) + 1);
    names.set(one.obj, `${base}/${counts.get(base)}`);
  }
  const per = <T>(of: (own: Call[]) => T | undefined) => Object.fromEntries([...names].flatMap(([obj, name]) => {
    const value = of(calls.filter((one) => one.obj === obj));
    return value === undefined ? [] : [[name, value]];
  }));
  const turnsOf = (own: Call[]) => own.filter((one) => one.cb !== 'changed').map((one) => one.cb);

  const all: Record<string, () => unknown> = {
    calls: () => per((own) => own.map((one) => (one.cb === 'changed'
      ? [one.cb, one.before, one.after, one.reads] : [one.cb, one.reads]))),
    comings: () => per((own) => (turnsOf(own).length ? turnsOf(own) : undefined)),
    state: () => per((own) => {
      const turns = turnsOf(own);
      return turns.length
        ? [turns[turns.length - 1], turns.every((cb, i) => cb === (i % 2 ? 'disconnected' : 'connected'))]
        : undefined;
    }),
    net: () => per((own) => {
      const inLast = own.filter((one) => one.cb === 'changed' && one.go === goNow);
      const [first] = inLast;
      if (!first) return undefined;
      const chained = inLast.every((one, i) => i === 0 || one.before === inLast[i - 1]?.after);
      return [first.before, inLast[inLast.length - 1]?.after, chained];
    }),
    toldAtReturn: () => per((own) => {
      const back = own.map((one) => one.cb).lastIndexOf('connected');
      const before = own.slice(0, Math.max(back, 0));
      if (!before.some((one) => one.cb === 'disconnected')) return undefined;
      return before.filter((one) => one.cb === 'changed').at(-1)?.after ?? null;
    }),
    kept: () => per((own) => (own.length > 1 ? own.every((one) => one.kept) : undefined)),
    made: () => made,
    reported: () => reported,
    asked: () => asked,
    told: () => told,
    threw: () => threw,
  };
  return Object.fromEntries(vector.observeVia.map((asks) => [asks, all[asks]?.()]));
}
