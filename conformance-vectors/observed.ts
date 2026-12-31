/**
 * How a published judge takes over what a driver observed. A judge reads each key once and copies what it got before it
 * reads the next one, so nothing that the driver does later, and no second answer of a getter, changes what is judged.
 * The case itself is copied before the first read (`structuredClone`), since a driver holds the same object. After the last
 * read a judge looks at its copies only. What a driver does to the language itself, such as a changed `Array.prototype`, is
 * out of reach here.
 */

const own = (value: object, key: string | number) => Object.prototype.hasOwnProperty.call(value, key);

/**
 * The most values that one key may hold in all, and how deep they may lie in each other, at every place where a shared
 * part stands. The own keys of all the objects under one key may be as many again. No case comes near any of these.
 */
export const MOST_VALUES = 100_000;
export const DEEPEST = 100;

/** Stands in for an observation that could not be copied. It is like nothing that a case expects. */
const NOT_COPIED = Symbol('an observation that could not be copied');

/**
 * The keys, each read once, in their order, with a copy of its value. `undefined` stands for a key without a value. A key
 * that is not the observation's own at the moment of its read is not given, but for those in `orInherited`.
 */
export function takeOver(
  observed: Readonly<Record<string, unknown>>,
  keys: readonly string[],
  orInherited: readonly string[] = [],
): ReadonlyMap<string, unknown> {
  const taken = new Map<string, unknown>();
  for (const key of keys) {
    if (taken.has(key)) continue;
    let value: unknown = NOT_COPIED;
    try { value = orInherited.includes(key) || own(observed, key)
      ? copyOf(observed[key], { seen: new Map(), left: MOST_VALUES, keysLeft: MOST_VALUES }, 0) : undefined; } catch { /* it cannot be read or copied, and that is what is judged */ }
    taken.set(key, value);
  }
  return taken;
}

/** A copied list or object, and how many levels of values lie in it: 0 for an empty one. */
interface Copied { readonly copy: unknown; readonly height: number }

/**
 * The copy of each object met under one key (`null` while it is being copied), how many more values may be read, and how
 * many more own keys of objects may be looked at.
 */
interface Copying { readonly seen: Map<object, Copied | null>; left: number; keysLeft: number }

/** Whether it is a list of the language itself, also one of another window, and none of a class that extends it. */
function isPlainList(value: object): value is unknown[] {
  if (!Array.isArray(value)) return false;
  const above = Object.getPrototypeOf(value) as object | null;
  const top = Array.isArray(above) ? Object.getPrototypeOf(above) as object | null : null;
  return top !== null && Object.getPrototypeOf(top) === null;
}

/**
 * A copy of plain data: texts, numbers, booleans, `null`, `undefined`, and lists and objects of these. Else it throws. An
 * object that stands in several places is read once and has one copy, so it cannot say something else in each place.
 */
function copyOf(value: unknown, copying: Copying, depth: number): unknown {
  copying.left -= 1;
  if (copying.left < 0 || depth > DEEPEST) throw new RangeError('more than a case can hold');
  if (value === null || ['undefined', 'string', 'number', 'boolean'].includes(typeof value)) return value;
  if (typeof value !== 'object') throw new TypeError('not plain data');
  const { seen } = copying;
  const before = seen.get(value);
  if (before === null) throw new TypeError('an object inside itself');
  if (before !== undefined) {
    // What lies in a shared part lies as deep below this place as below the first, so the limit is asked again.
    if (depth + before.height > DEEPEST) throw new RangeError('more than a case can hold');
    return before.copy;
  }
  seen.set(value, null);
  let height = 0;
  const inner = (one: unknown): unknown => {
    const copy = copyOf(one, copying, depth + 1);
    height = Math.max(height, 1 + (typeof one === 'object' && one !== null ? seen.get(one)!.height : 0));
    return copy;
  };
  if (Array.isArray(value)) {
    if (!isPlainList(value)) throw new TypeError('not plain data');
    const { length } = value;
    const list: unknown[] = [];
    for (let i = 0; i < length; i += 1) {
      // An empty place is no value, and it ends the copy of a list that is long and empty.
      if (!own(value, i)) throw new TypeError('a list with an empty place');
      list.push(inner(value[i]));
    }
    seen.set(value, { copy: list, height });
    return list;
  }
  // A plain object, also one of another window, has nothing above it but the one object where every chain ends.
  const above = Object.getPrototypeOf(value) as object | null;
  if ((above !== null && Object.getPrototypeOf(above) !== null) || Object.prototype.toString.call(value) !== '[object Object]') {
    throw new TypeError('not plain data');
  }
  const copy = Object.create(null) as Record<string, unknown>;
  // All own keys count, also those that are not enumerable, and before any descriptor of them is asked for.
  const all = Reflect.ownKeys(value);
  copying.keysLeft -= all.length;
  if (copying.keysLeft < 0) throw new RangeError('more than a case can hold');
  const keys = all.filter((key): key is string => typeof key === 'string'
    && Object.getOwnPropertyDescriptor(value, key)?.enumerable === true);
  for (const key of keys) {
    if (!own(value, key)) throw new TypeError('an object that changes while it is read');
    copy[key] = inner((value as Record<string, unknown>)[key]);
  }
  seen.set(value, { copy, height });
  return copy;
}

/** Equality of plain data that tells a missing value from `null`, which `JSON.stringify` does not inside a list. */
export function same(a: unknown, b: unknown): boolean {
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return a === b;
  // A list is gone through by its places, up to the first that differs.
  if (Array.isArray(a) && Array.isArray(b)) {
    const { length } = a;
    if (length !== b.length) return false;
    for (let i = 0; i < length; i += 1) if ((i in a) !== (i in b) || !same(a[i], b[i])) return false;
    return true;
  }
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const [left, right] = [a as Record<string, unknown>, b as Record<string, unknown>];
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length
    && keys.every((key) => own(right, key) && same(left[key], right[key]));
}
