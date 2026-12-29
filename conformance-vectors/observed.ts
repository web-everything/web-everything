/**
 * How a published judge takes over what a driver observed. A judge reads each key once and copies what it got before it
 * reads the next one, so nothing that the driver does later, and no second answer of a getter, changes what is judged.
 * The case itself is copied before the first read (`structuredClone`), since a driver holds the same object. After the last
 * read a judge looks at its copies only. What a driver does to the language itself, such as a changed `Array.prototype`, is
 * out of reach here.
 */

const own = (value: object, key: string | number) => Object.prototype.hasOwnProperty.call(value, key);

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
    try { value = orInherited.includes(key) || own(observed, key) ? copyOf(observed[key], []) : undefined; } catch { /* it cannot be read or copied, and that is what is judged */ }
    taken.set(key, value);
  }
  return taken;
}

/** A copy of plain data: texts, numbers, booleans, `null`, `undefined`, and lists and objects of these. Else it throws. */
function copyOf(value: unknown, around: readonly object[]): unknown {
  if (value === null || ['undefined', 'string', 'number', 'boolean'].includes(typeof value)) return value;
  if (typeof value !== 'object' || around.includes(value)) throw new TypeError('not plain data');
  const inside = [...around, value];
  if (Array.isArray(value)) {
    const { length } = value;
    const list: unknown[] = [];
    for (let i = 0; i < length; i += 1) {
      // An empty place is no value, and it ends the copy of a list that is long and empty.
      if (!own(value, i)) throw new TypeError('a list with an empty place');
      list.push(copyOf(value[i], inside));
    }
    return list;
  }
  // A plain object, also one of another window, has nothing above it but the one object where every chain ends.
  const above = Object.getPrototypeOf(value) as object | null;
  if ((above !== null && Object.getPrototypeOf(above) !== null) || Object.prototype.toString.call(value) !== '[object Object]') {
    throw new TypeError('not plain data');
  }
  const copy = Object.create(null) as Record<string, unknown>;
  for (const key of Object.keys(value)) {
    if (!own(value, key)) throw new TypeError('an object that changes while it is read');
    copy[key] = copyOf((value as Record<string, unknown>)[key], inside);
  }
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
